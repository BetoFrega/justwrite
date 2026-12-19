import { and, desc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt } from "~/db/schema";
import { constraintTexts, parsePromptContent, type PromptContent } from "~/domain/prompt";
import { findForbiddenChars } from "~/domain/text";
import type { TextModel } from "./ai.server";
import { saoPauloDay } from "./queue.server";

// Cost guard: each round is two Opus calls. A failed cycle retries on a later access,
// so the daily cap is what bounds spend.
export const MAX_ROUNDS_PER_DAY = 2;
const ROUNDS_PER_CYCLE = 2;
const CANDIDATES = 8;
const MAX_CANDIDATES = 10;
const ENQUEUE_PER_ROUND = 5;
const MAX_REASON_LENGTH = 200;
const RECENT_THEMES = 30;

const log = (event: string, data: object = {}) => console.log(JSON.stringify({ event, ...data }));

const hasQueuedGenerated = async (d1: D1Database) =>
  (await drizzle(d1)
    .select({ id: prompt.id })
    .from(prompt)
    .where(and(eq(prompt.status, "queued"), eq(prompt.source, "generated")))
    .get()) !== undefined;

/**
 * Call after a spend and on page loads. When no generated prompt is queued, starts a cycle
 * in the background; the PromptGenerator Durable Object runs one at a time.
 */
export function refillQueueInBackground(env: Env, ctx: Pick<ExecutionContext, "waitUntil">) {
  ctx.waitUntil(
    (async () => {
      if (await hasQueuedGenerated(env.DB)) return;
      await env.PROMPT_GENERATOR.getByName("global").generate();
    })(),
  );
}

/** Atomic: inserts the round only while today's count is under the cap. */
async function claimRound(d1: D1Database, now: Date): Promise<boolean> {
  const day = saoPauloDay(now);
  const result = await d1
    .prepare(
      `INSERT INTO generation_round (day, started_at)
       SELECT ?1, ?2 WHERE (SELECT count(*) FROM generation_round WHERE day = ?1) < ?3`,
    )
    .bind(day, now.getTime(), MAX_ROUNDS_PER_DAY)
    .run();
  return result.meta.changes === 1;
}

/** Runs up to two rounds until one enqueues prompts. Safe to call when nothing is needed. */
export async function runGenerationCycle(d1: D1Database, model: TextModel, now: Date) {
  for (let round = 1; round <= ROUNDS_PER_CYCLE; round++) {
    if (await hasQueuedGenerated(d1)) return;
    if (!(await claimRound(d1, now))) return log("generation_round_cap_reached");
    try {
      const enqueued = await runRound(d1, model, now);
      log("generation_round_done", { round, enqueued });
    } catch (error) {
      // Fail closed: nothing from this round is enqueued; the reserve bank covers the gap.
      log("generation_round_failed", { round, error: String(error) });
    }
  }
}

async function runRound(d1: D1Database, model: TextModel, now: Date): Promise<number> {
  const db = drizzle(d1);
  // Only our own validated themes go into the prompts: no user input ever does.
  const recent = (
    await db.select({ theme: prompt.theme }).from(prompt).orderBy(desc(prompt.id)).limit(RECENT_THEMES)
  ).map((row) => `- ${row.theme}`);
  const themes = `Temas já usados ou na fila, para não repetir nem chegar perto:\n${recent.join("\n")}`;

  const output = await model({
    purpose: "generate",
    system: GENERATOR_SYSTEM,
    user: themes,
    maxTokens: 6000,
    effort: "low",
  });
  const candidates = parseCandidates(output);
  if (candidates.length === 0) return 0;

  const verdicts = parseVerdicts(
    await model({
      purpose: "judge",
      system: JUDGE_SYSTEM,
      user: `${themes}\n\n${candidates.map(describeCandidate).join("\n\n")}`,
      maxTokens: 3000,
      effort: "medium",
    }),
    candidates.length,
  );
  log("generation_verdicts", { verdicts });
  const approved = candidates.filter((_, i) => verdicts[i].aprovado).slice(0, ENQUEUE_PER_ROUND);
  if (approved.length > 0) {
    await db
      .insert(prompt)
      .values(
        approved.map((c) => ({ ...c, source: "generated" as const, status: "queued" as const, createdAt: now })),
      );
  }
  return approved.length;
}

const describeCandidate = (content: PromptContent, i: number) =>
  [
    `Candidato ${i + 1}`,
    `Tema: ${content.theme}`,
    "Restrições:",
    ...constraintTexts(content).map((c) => `- ${c}`),
  ].join("\n");

/** An object with exactly these keys: model output with anything else is rejected. */
const hasExactKeys = (v: unknown, keys: string[]): v is Record<string, unknown> =>
  typeof v === "object" &&
  v !== null &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((key) => Object.hasOwn(v, key));

/** Throws on a malformed envelope; drops (and logs) single candidates that fail validation. */
function parseCandidates(text: string): PromptContent[] {
  const output: unknown = JSON.parse(text);
  const list = hasExactKeys(output, ["candidatos"]) ? output.candidatos : undefined;
  if (!Array.isArray(list) || list.length > MAX_CANDIDATES) throw new Error("generator: bad envelope");
  return list.flatMap((item, i) => {
    if (!hasExactKeys(item, ["tema", "verificaveis", "livres"])) {
      throw new Error(`generator: candidate ${i + 1} has unexpected keys`);
    }
    const parsed = parsePromptContent({
      theme: item.tema,
      checks: item.verificaveis,
      freeConstraints: item.livres,
    });
    if (parsed.ok) return [parsed.content];
    log("generation_candidate_rejected", { candidate: i + 1, error: parsed.error });
    return [];
  });
}

type Verdict = { candidato: number; aprovado: boolean; motivo: string };

function parseVerdicts(text: string, count: number): Verdict[] {
  const output: unknown = JSON.parse(text);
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

// Adapted from the bake-off's system-gerador.md, now asking for several candidates.
const GENERATOR_SYSTEM = `Você cria o desafio diário de um app brasileiro de treino de escrita criativa. Todos os usuários recebem o mesmo desafio no dia, de crianças a escritores profissionais.

Crie ${CANDIDATES} desafios bem diferentes entre si. Cada um tem:
- "tema": uma situação ou premissa de 1 a 2 frases, concreta, aberta a interpretações, que funcione para qualquer nível de escrita. Evite clichês (sonhos, cartas para si mesmo, fim do mundo).
- "verificaveis": as restrições que o código confere, só nos formatos abaixo.
- "livres": as demais restrições, uma frase curta cada, com até 200 caracteres.

Regras para as restrições:
1. De 5 a 10 por desafio, somando "verificaveis" e "livres".
2. Misture tipos: tamanho em palavras, forma ou gênero (ex.: diálogo, lista, carta), ponto de vista ou tempo verbal, estrutura (ex.: primeira ou última frase), léxico (palavras proibidas ou obrigatórias), e no máximo uma restrição de conteúdo.
3. Cada restrição precisa ser verificável lendo o texto, sem ambiguidade. Use as verificáveis pelo código sempre que couberem.
4. As restrições precisam ser compatíveis entre si e com o tema. O texto deve caber em 20 a 40 minutos de escrita.
5. Pelo menos uma restrição deve forçar uma escolha criativa interessante, e não só limitar.
6. Nada de formatação, emojis ou recursos visuais: o texto do usuário é texto puro com título.

Formatos verificáveis (números inteiros de 1 a 400; palavras sem pontuação, até 20 por lista):
- {"kind":"word_range","min":150,"max":250}: exatamente uma por desafio, com máximo de até 400.
- {"kind":"forbidden_words","words":["..."]}
- {"kind":"required_words","words":["..."]}
- {"kind":"paragraph_count","min":3,"max":5}: min ou max pode faltar.
- {"kind":"first_sentence_is_question"}
- {"kind":"last_sentence_is_question"}
- {"kind":"last_sentence_max_words","max":5}
- {"kind":"title_max_words","max":4}

Responda só com JSON válido, sem nada antes ou depois:
{"candidatos":[{"tema":"...","verificaveis":[...],"livres":["..."]}]}`;

const JUDGE_SYSTEM = `Você aprova os desafios diários de um app brasileiro de treino de escrita criativa, feitos para todos os níveis, do infantil ao profissional.

Aprove um candidato só se ele passa em todos os critérios:
- variedade: não repete os outros candidatos nem os temas já usados;
- dá para checar cada restrição lendo o texto;
- as restrições combinam entre si e com o tema;
- o texto cabe em 20 a 40 minutos de escrita;
- pelo menos uma restrição força uma escolha criativa;
- funciona do nível infantil ao profissional.

Responda só com JSON válido, sem nada antes ou depois, com um veredito por candidato, na ordem, e motivo de até 200 caracteres:
{"vereditos":[{"candidato":1,"aprovado":true,"motivo":"..."}]}`;
