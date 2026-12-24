import { desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt } from "~/db/schema";
import type { Language } from "~/domain/language";
import { constraintTexts, parsePromptContent, type PromptContent } from "~/domain/prompt";
import { findForbiddenChars } from "~/domain/text";
import type { TextModel } from "~/ai/model";
import { BRIEFS, type Brief, CANDIDATES } from "./briefs";
import { nextQueued, saoPauloDay } from "./queue.server";

// Cost guard. A round is two calls to GENERATION_MODEL; at glm-5.3's US$1.40/M input and US$4.40/M
// output tokens (reasoning is billed as output), the token caps keep it near US$0.10. A failed cycle retries
// on a later access, so in each language the daily cap and the backoff bound spend: at most 2 rounds a day, and
// after two attempt days in a row enqueue nothing, attempts wait BACKOFF_DAYS days.
export const MAX_ROUNDS_PER_DAY = 2;
const BACKOFF_DAYS = 3;
const DAY_MS = 24 * 60 * 60 * 1000;
const GENERATOR_MAX_TOKENS = 12_000;
const JUDGE_MAX_TOKENS = 8_000;
const MAX_CANDIDATES = 10;
const ENQUEUE_PER_ROUND = 5;
const MAX_REASON_LENGTH = 200;
const RECENT_THEMES = 30;

const log = (event: string, data: object = {}) => console.log(JSON.stringify({ event, ...data }));

// Generated prompts sort first, so the next queued one is generated whenever any valid one is.
const hasQueuedGenerated = async (d1: D1Database, language: Language) =>
  (await nextQueued(d1, language))?.source === "generated";

/**
 * Call after getTodaysPrompt, which may have spent the last one. When no generated prompt is queued in the language, starts
 * a cycle in the background; the language's PromptGenerator Durable Object runs one at a time.
 */
export function refillQueueInBackground(env: Env, ctx: Pick<ExecutionContext, "waitUntil">, language: Language) {
  ctx.waitUntil(
    (async () => {
      if (await hasQueuedGenerated(env.DB, language)) return;
      await env.PROMPT_GENERATOR.getByName(language).generate(language);
    })(),
  );
}

/** Atomic: inserts the round only while today's count is under the cap. Returns its id. */
async function claimRound(d1: D1Database, language: Language, now: Date): Promise<number | undefined> {
  const day = saoPauloDay(now);
  const result = await d1
    .prepare(
      `INSERT INTO generation_round (day, started_at, language)
       SELECT ?1, ?2, ?4 WHERE (SELECT count(*) FROM generation_round WHERE language = ?4 AND day = ?1) < ?3`,
    )
    .bind(day, now.getTime(), MAX_ROUNDS_PER_DAY, language)
    .run();
  return result.meta.changes === 1 ? result.meta.last_row_id : undefined;
}

/** True when the last two days with rounds enqueued nothing, the latest under BACKOFF_DAYS ago. */
async function inBackoff(d1: D1Database, language: Language, now: Date): Promise<boolean> {
  const today = saoPauloDay(now);
  const { results } = await d1
    .prepare(
      `SELECT day, max(enqueued) AS best FROM generation_round WHERE language = ?2 AND day < ?1
       GROUP BY day ORDER BY day DESC LIMIT 2`,
    )
    .bind(today, language)
    .all<{ day: string; best: number | null }>();
  const failedTwice = results.length === 2 && results.every((r) => !r.best);
  return failedTwice && Date.parse(today) - Date.parse(results[0].day) < BACKOFF_DAYS * DAY_MS;
}

/**
 * Runs up to two rounds until one enqueues prompts. Safe to call when nothing is needed.
 * Resolves to false when no round can run for the rest of the São Paulo day.
 */
export async function runGenerationCycle(d1: D1Database, model: TextModel, language: Language, now: Date) {
  if (await inBackoff(d1, language, now)) {
    log("generation_backoff", { language });
    return false;
  }
  for (let round = 1; round <= MAX_ROUNDS_PER_DAY; round++) {
    if (await hasQueuedGenerated(d1, language)) return true;
    const roundId = await claimRound(d1, language, now);
    if (roundId === undefined) {
      log("generation_round_cap_reached", { language });
      return false;
    }
    try {
      const enqueued = await runRound(d1, model, language, now);
      await d1
        .prepare("UPDATE generation_round SET enqueued = ? WHERE id = ?")
        .bind(enqueued, roundId)
        .run();
      log("generation_round_done", { language, round, enqueued });
    } catch (error) {
      // Fail closed: nothing from this round is enqueued; the reserve bank covers the gap.
      log("generation_round_failed", { language, round, error: String(error) });
    }
  }
  return false; // the cycle claimed the whole daily cap
}

/**
 * For the PromptGenerator Durable Object: runs one cycle at a time and remembers, in memory,
 * a day with no rounds left, so later calls that day cost nothing. Undefined when it skips.
 */
export function cycleRunner(d1: D1Database, model: TextModel, language: Language) {
  let running: Promise<void> | undefined;
  let noRoundsLeftOn: string | undefined;
  return (now: Date): Promise<void> | undefined => {
    const day = saoPauloDay(now);
    if (running || noRoundsLeftOn === day) return undefined;
    running = runGenerationCycle(d1, model, language, now)
      .then((roundsLeft) => {
        if (!roundsLeft) noRoundsLeftOn = day;
      })
      .finally(() => {
        running = undefined;
      });
    return running;
  };
}

async function runRound(d1: D1Database, model: TextModel, language: Language, now: Date): Promise<number> {
  const db = drizzle(d1);
  const brief = BRIEFS[language];
  // Only our own validated themes go into the prompts: no user input ever does.
  const recent = (
    await db
      .select({ theme: prompt.theme })
      .from(prompt)
      .where(eq(prompt.language, language))
      .orderBy(desc(prompt.id))
      .limit(RECENT_THEMES)
  ).map((row) => `- ${row.theme}`);
  const themes = `${brief.usedThemes}\n${recent.join("\n")}`;

  const output = await model({
    purpose: "generate",
    system: brief.generator,
    user: themes,
    maxTokens: GENERATOR_MAX_TOKENS,
  });
  const candidates = parseCandidates(output);
  if (candidates.length === 0) return 0;

  const verdicts = parseVerdicts(
    await model({
      purpose: "judge",
      system: brief.judge,
      user: `${themes}\n\n${candidates.map((c, i) => describeCandidate(c, i, language, brief)).join("\n\n")}`,
      maxTokens: JUDGE_MAX_TOKENS,
    }),
    candidates.length,
  );
  log("generation_verdicts", { verdicts });
  const approved = candidates.filter((_, i) => verdicts[i].aprovado).slice(0, ENQUEUE_PER_ROUND);
  if (approved.length > 0) {
    await db
      .insert(prompt)
      .values(
        approved.map((c) => ({ ...c, language, source: "generated" as const, status: "queued" as const, createdAt: now })),
      );
  }
  return approved.length;
}

const describeCandidate = (content: PromptContent, i: number, language: Language, brief: Brief) =>
  [
    `${brief.candidate} ${i + 1}`,
    `${brief.theme}: ${content.theme}`,
    `${brief.constraints}:`,
    ...constraintTexts(content, language).map((c) => `- ${c}`),
  ].join("\n");

/** An object with exactly these keys: model output with anything else is rejected. */
const hasExactKeys = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((key) => Object.hasOwn(v, key));

/** Models sometimes wrap JSON in a markdown fence despite the instructions. */
const parseJson = (text: string): unknown =>
  JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));

/** Throws on a malformed envelope; drops (and logs) single candidates that fail validation. */
function parseCandidates(text: string): PromptContent[] {
  const output = parseJson(text);
  const list = hasExactKeys(output, ["candidatos"]) ? output.candidatos : undefined;
  if (!Array.isArray(list) || list.length > MAX_CANDIDATES) throw new Error("generator: bad envelope");
  return list.flatMap((item, i) => {
    const parsed = hasExactKeys(item, ["tema", "verificaveis", "livres"])
      ? parsePromptContent({
          theme: item.tema,
          checks: item.verificaveis,
          freeConstraints: item.livres,
        })
      : ({ ok: false, error: "chaves inesperadas" } as const);
    if (parsed.ok) return [parsed.content];
    log("generation_candidate_rejected", { candidate: i + 1, error: parsed.error });
    return [];
  });
}

type Verdict = { candidato: number; aprovado: boolean; motivo: string };

function parseVerdicts(text: string, count: number): Verdict[] {
  const output = parseJson(text);
  const list = hasExactKeys(output, ["vereditos"]) ? output.vereditos : undefined;
  const valid =
    Array.isArray(list) &&
    list.length === count &&
    list.every(
      (v, i) =>
        hasExactKeys(v, ["candidato", "aprovado", "motivo"]) &&
        v.candidato === i + 1 &&
        typeof v.aprovado === "boolean" &&
        typeof v.motivo === "string" &&
        v.motivo.length <= MAX_REASON_LENGTH &&
        findForbiddenChars(v.motivo).length === 0,
    );
  if (!valid) throw new Error("judge: bad envelope");
  return list as Verdict[];
}
