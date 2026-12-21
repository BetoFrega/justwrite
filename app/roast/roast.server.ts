import { type ActionFunctionArgs, data } from "react-router";

import { envContext, executionContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { countCodePoints } from "~/domain/text";
import { FALLBACK_MODELS, type ModelId, ModelRefusal, ModelUnavailable, ROAST_MODELS, SONNET } from "~/ai/model";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { requireFields } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { ROAST_TIMEOUT_MS, type RoastModel, roastModel } from "./model";
import {
  type ParsedRoast,
  parseRoast,
  repairRequest,
  type Roast,
  roastRequest,
  STALE_PENDING_MS,
  TEXT_FAULTS,
} from "./roast";

/** Free roasts per user per São Paulo day, across all their texts. Any further roast costs a credit. */
export const FREE_ROASTS_PER_DAY = 1;
/** Failed attempts give the free roast back, so this caps what a model that keeps failing can spend. */
export const FREE_ATTEMPTS_PER_DAY = 3;
/** Free attempts per São Paulo day, across all users: a kill switch on what the owner pays. */
export const FREE_ROASTS_GLOBAL_PER_DAY = 300;
/** Paid attempts per text, refunded ones included: bounds what a stolen session can spend. */
export const PAID_ROASTS_PER_TEXT = 5;
/** Paid roasts per São Paulo day, across all users: a kill switch on what the owner pays. */
export const PAID_ROASTS_PER_DAY = 100;
/** Code points of the body a paid roast accepts: bounds the input tokens the owner pays for. */
export const PAID_MAX_BODY = 6_000;
/**
 * The first call may take the whole 60 s; a repair or a fallback gets what is left, and is skipped below this
 * (roasts took 4 to 31 s in the bake-off), since a call cut by the deadline is paid for in vain.
 */
const SECOND_CALL_MIN_MS = 15_000;
/** One roast attempt in this many is a duel: two models, two versions, one vote. */
const DUEL_ODDS = 3;

/** duel: the duel's second version, when both models gave a valid roast. */
type Roasted = { id: number; roast: Roast; duel?: { id: number; roast: Roast } };
export type RoastOutcome = { roasted: Roasted } | { error: string };

const LOCKED = "Este texto já travou: passaram 24h do primeiro envio.";
const NO_FREE_LEFT = "Você já usou o roast grátis de hoje. Amanhã tem outro.";
const NO_FREE_TODAY = "Os roasts grátis chegaram ao limite de hoje. Amanhã tem mais.";
const NO_CREDITS = "Você não tem créditos para mais um roast.";
const NO_PAID_LEFT = "Este texto já teve todos os roasts pagos possíveis.";
const NO_PAID_TODAY = "Os roasts pagos chegaram ao limite de hoje. Tente de novo amanhã.";
const MODEL_REFUSED = "O modelo recusou este texto, e o crédito foi gasto.";
const TOO_LONG_TO_PAY = `O roast pago aceita textos de até ${PAID_MAX_BODY.toLocaleString("pt-BR")} caracteres.`;
export const TRY_AGAIN = "Não deu para gerar o roast agora. Tente de novo.";

const log = (event: string, data: object) => console.log(JSON.stringify({ event, ...data }));

/** The user's free attempts since a São Paulo midnight (positional parameters `user` and `since`). */
const freeAttemptsSince = (user: string, since: string) => `FROM roast r
  JOIN text_version rv ON rv.id = r.text_version_id JOIN text rt ON rt.id = rv.text_id
  WHERE rt.user_id = ${user} AND r.tier = 'free' AND r.duel_of IS NULL AND r.created_at >= ${since}`;
/** Done, or pending and not yet stale: the attempts that use up the day's free roast. */
const used = (now: string, stale: string) =>
  `r.status = 'done' OR (r.status = 'pending' AND r.created_at > ${now} - ${stale})`;

/**
 * Atomic: inserts a pending free roast only for the author's sent version, while the text is
 * unlocked and the user is under both daily caps. One statement, so concurrent requests cannot
 * exceed them. A roast counts on the São Paulo day it starts.
 */
async function reserveFreeRoast(
  d1: D1Database,
  userId: string,
  textId: number,
  versionNumber: number,
  now: Date,
  model: ModelId,
): Promise<number | undefined> {
  const row = await d1
    .prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, created_at)
       SELECT v.id, ?4, 'free', 'pending', ?5
       FROM text_version v JOIN text t ON t.id = v.text_id
       WHERE t.id = ?2 AND t.user_id = ?1 AND v.number = ?3 AND t.locks_at > ?5
         AND (SELECT count(*) ${freeAttemptsSince("?1", "?9")} AND (${used("?5", "?8")})) < ?6
         AND (SELECT count(*) ${freeAttemptsSince("?1", "?9")}) < ?7
         AND (SELECT count(*) FROM roast WHERE tier = 'free' AND duel_of IS NULL AND created_at >= ?9) < ?10
       RETURNING id`,
    )
    .bind(
      userId,
      textId,
      versionNumber,
      model,
      now.getTime(),
      FREE_ROASTS_PER_DAY,
      FREE_ATTEMPTS_PER_DAY,
      STALE_PENDING_MS,
      saoPauloMidnight(saoPauloDay(now)),
      FREE_ROASTS_GLOBAL_PER_DAY,
    )
    .first<{ id: number }>();
  return row?.id;
}

const roastsToday = (d1: D1Database, tier: "free" | "paid", now: Date) =>
  d1
    .prepare(`SELECT count(*) AS n FROM roast WHERE tier = ?1 AND duel_of IS NULL AND created_at >= ?2`)
    .bind(tier, saoPauloMidnight(saoPauloDay(now)))
    .first<{ n: number }>()
    .then((row) => row!.n);

/**
 * Atomic (a D1 batch is a transaction): inserts a pending paid roast only for the author's sent
 * version, while the text is unlocked, under the per-text and daily caps, with a balance of 1, and
 * debits 1 credit for it. Every paid roast gets its debit in the batch that creates it, so the
 * newest paid roast without one can only be the row just inserted.
 */
async function reservePaidRoast(
  d1: D1Database,
  userId: string,
  textId: number,
  versionNumber: number,
  now: Date,
  model: ModelId,
): Promise<number | undefined> {
  const [reserved] = await d1.batch<{ id: number }>([
    d1
      .prepare(
        `INSERT INTO roast (text_version_id, model, tier, status, created_at)
         SELECT v.id, ?4, 'paid', 'pending', ?5
         FROM text_version v JOIN text t ON t.id = v.text_id
         WHERE t.id = ?2 AND t.user_id = ?1 AND v.number = ?3 AND t.locks_at > ?5
           AND (SELECT count(*) FROM roast r JOIN text_version rv ON rv.id = r.text_version_id
                WHERE rv.text_id = t.id AND r.tier = 'paid' AND r.duel_of IS NULL) < ?6
           AND (SELECT coalesce(sum(delta), 0) FROM credit_entry WHERE user_id = ?1) >= 1
           AND (SELECT count(*) FROM roast WHERE tier = 'paid' AND duel_of IS NULL AND created_at >= ?7) < ?8
         RETURNING id`,
      )
      .bind(
        userId,
        textId,
        versionNumber,
        model,
        now.getTime(),
        PAID_ROASTS_PER_TEXT,
        saoPauloMidnight(saoPauloDay(now)),
        PAID_ROASTS_PER_DAY,
      ),
    d1
      .prepare(
        `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at)
         SELECT ?1, -1, 'roast', r.id, ?2
         FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
         WHERE r.id = (SELECT max(id) FROM roast) AND r.tier = 'paid' AND t.user_id = ?1
           AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.roast_id = r.id AND e.reason = 'roast')`,
      )
      .bind(userId, now.getTime()),
  ]);
  return reserved.results[0]?.id;
}

const TIERS = {
  free: {
    reserve: reserveFreeRoast,
    refusal: async (d1: D1Database, _userId: string, now: Date) =>
      (await roastsToday(d1, "free", now)) >= FREE_ROASTS_GLOBAL_PER_DAY ? NO_FREE_TODAY : NO_FREE_LEFT,
    afterFailure: async () => {},
    textFault: TRY_AGAIN,
    clamp: false,
    maxBody: Infinity,
  },
  paid: {
    reserve: reservePaidRoast,
    refusal: async (d1: D1Database, userId: string, now: Date) => {
      if ((await settleCredits(d1, userId, now)) < 1) return NO_CREDITS;
      return (await roastsToday(d1, "paid", now)) >= PAID_ROASTS_PER_DAY ? NO_PAID_TODAY : NO_PAID_LEFT;
    },
    // Refunds the credit: a failed or stale paid roast gets its refund entry (refused ones do not).
    afterFailure: (d1: D1Database, userId: string, at: Date) => settleCredits(d1, userId, at),
    textFault: MODEL_REFUSED,
    // An answer over a length or count cap is cut to it, not paid for in vain.
    clamp: true,
    maxBody: PAID_MAX_BODY,
  },
};
export type Tier = keyof typeof TIERS;

/**
 * Settles a pending roast. A roast pending longer than STALE_PENDING_MS already counts as failed
 * (its slot may be taken again, a paid one may be refunded), and a refunded one stays failed, so
 * neither is settled: false when no row changed.
 */
async function finish(d1: D1Database, id: number, { modelId, outcome }: Version, at: number) {
  const roast = typeof outcome === "string" ? null : outcome.roast;
  const { meta } = await d1
    .prepare(
      `UPDATE roast SET status = ?2, result = ?3, model = ?6
       WHERE id = ?1 AND status = 'pending' AND created_at > ?4 - ?5
         AND NOT EXISTS (SELECT 1 FROM credit_entry WHERE roast_id = ?1 AND reason = 'refund')`,
    )
    .bind(id, roast ? "done" : outcome, roast && JSON.stringify(roast), at, STALE_PENDING_MS, modelId)
    .run();
  return meta.changes === 1;
}

type Valid = Extract<ParsedRoast, { ok: true }>;
/** One model's version of the roast, under the model that answered: the parsed answer, or why there is none. */
type Version = { modelId: ModelId; outcome: Valid | "failed" | "refused" };

/** One pool model at random; in one attempt out of DUEL_ODDS, a second, different one for a duel. */
function drawModels(): ModelId[] {
  const pool: ModelId[] = [...ROAST_MODELS];
  const draw = () => pool.splice(Math.floor(Math.random() * pool.length), 1)[0];
  const first = draw();
  return Math.random() < 1 / DUEL_ODDS ? [first, draw()] : [first];
}

/** The duel's second row: pending, same version, tier and start as the attempt's row. */
const addDuel = (d1: D1Database, id: number, modelId: ModelId) =>
  d1
    .prepare(
      `INSERT INTO roast (text_version_id, duel_of, model, tier, status, created_at)
       SELECT text_version_id, id, ?2, tier, 'pending', created_at FROM roast WHERE id = ?1
       RETURNING id`,
    )
    .bind(id, modelId)
    .first<{ id: number }>()
    .then((row) => row!.id);

/**
 * Roasts one sent version of the author's text in a tier: free (one a day per user) or paid
 * (1 credit, refunded on a failure the text did not cause). Undefined when the text or version is not theirs or does
 * not exist. Logs carry ids, model ids and reasons, never the user's text.
 * A duel runs two models in parallel and costs one attempt: it counts as done when either version
 * is valid, and shows both only when both are.
 */
export async function runRoast(
  d1: D1Database,
  model: RoastModel,
  tierName: Tier,
  userId: string,
  ref: { textId: number; versionNumber: number },
  now: Date,
): Promise<RoastOutcome | undefined> {
  const text = await getText(d1, userId, { textId: ref.textId }, now);
  const version = text?.versions.find((v) => v.number === ref.versionNumber);
  if (!text || !version) return undefined;
  const tier = TIERS[tierName];
  if (countCodePoints(version.body) > tier.maxBody) return { error: TOO_LONG_TO_PAY };
  const modelIds = drawModels();
  const id = await tier.reserve(d1, userId, text.id, version.number, now, modelIds[0]);
  // The insert is the guard; the state, read with the same `now`, only picks the message.
  if (id === undefined) {
    return { error: text.state.status === "open" ? await tier.refusal(d1, userId, now) : LOCKED };
  }
  const ids = modelIds.length === 1 ? [id] : [id, await addDuel(d1, id, modelIds[1])];

  // The reservation used `now`; the finish adds the real time the call took.
  const started = Date.now();
  const finishedAt = () => now.getTime() + Date.now() - started;
  // The text's fault (the model refused it, or it steered the verdicts) spends a paid credit.
  const fail = async (status: "failed" | "refused") => {
    if (status === "failed") await tier.afterFailure(d1, userId, new Date(finishedAt()));
    return { error: status === "refused" ? tier.textFault : TRY_AGAIN };
  };
  const request = roastRequest(text.prompt, version, modelIds[0]);
  const left = () => ROAST_TIMEOUT_MS - (Date.now() - started);
  const roastWith = async (modelId: ModelId, timeoutMs = ROAST_TIMEOUT_MS): Promise<Version> => {
    // Sonnet's schema carries no limits, so an answer slightly over one is cut, not lost.
    const clamp = tier.clamp || modelId === SONNET;
    const parse = (answer: string) => parseRoast(answer, version, text.prompt.freeConstraints.length, {
        language: text.prompt.language,
        clamp,
      });
    const own = { ...request, model: modelId };
    const ref = { roastId: id, model: modelId };
    let raw: string;
    try {
      raw = await model(own, timeoutMs);
    } catch (error) {
      log("roast_failed", { ...ref, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
      if (modelId === SONNET && error instanceof ModelUnavailable && left() >= SECOND_CALL_MIN_MS) {
        // One this attempt did not draw, so a duel still compares two different models.
        const fallback = FALLBACK_MODELS.find((candidate) => !modelIds.includes(candidate));
        if (fallback) return roastWith(fallback, left());
      }
      return { modelId, outcome: error instanceof ModelRefusal ? "refused" : "failed" };
    }
    let parsed = parse(raw);
    // One repair turn, in the same attempt, within what is left of the roast's 60 s.
    const defects = parsed.defects ?? [];
    if (defects.length > 0 && left() >= SECOND_CALL_MIN_MS) {
      let repaired: ParsedRoast | undefined;
      try {
        repaired = parse(await model(repairRequest(own, raw, defects), left()));
      } catch {}
      // A failed or refused repair keeps the first outcome: the answer settled, or its refusal.
      if (repaired?.ok) parsed = repaired;
      log("roast_repair", {
        ...ref,
        defects: defects.map((d) => d.kind),
        result: !repaired ? "call_failed" : repaired.ok ? "ok" : repaired.reason,
        remaining: repaired?.defects?.map((d) => d.kind) ?? [],
      });
    }
    if (parsed.ok) return { modelId, outcome: parsed };
    log("roast_rejected", { ...ref, reason: parsed.reason });
    return { modelId, outcome: TEXT_FAULTS.has(parsed.reason) ? "refused" : "failed" };
  };
  // Valid versions first: the attempt's row takes the best one, so the attempt is done when any
  // version is, and is the text's fault only when every model refused it.
  const rank = ({ outcome }: Version) => (typeof outcome !== "string" ? 0 : outcome === "failed" ? 1 : 2);
  const versions = (await Promise.all(modelIds.map((modelId) => roastWith(modelId)))).sort((a, b) => rank(a) - rank(b));
  const settled = await Promise.all(ids.map((rowId, i) => finish(d1, rowId, versions[i], finishedAt())));
  const [best, second] = versions;
  if (typeof best.outcome === "string") return fail(best.outcome);
  if (!settled[0]) {
    log("roast_stale", { roastId: id });
    return fail("failed");
  }
  const done = (modelId: ModelId, { droppedQuotes, droppedSuggestions, strippedLinks, clamped }: Valid) =>
    log("roast_done", { roastId: id, model: modelId, droppedQuotes, droppedSuggestions, strippedLinks, clamped });
  done(best.modelId, best.outcome);
  const roasted: Roasted = { id, roast: best.outcome.roast };
  if (second && typeof second.outcome !== "string" && settled[1]) {
    done(second.modelId, second.outcome);
    roasted.duel = { id: ids[1], roast: second.outcome.roast };
  }
  return { roasted };
}

/**
 * chosen: in a duel the writer voted on, the id of the version they preferred. disliked: the ids
 * of its versions the writer gave a thumbs-down.
 */
export type ShownRoast = Roasted & {
  versionNumber: number;
  tier: Tier;
  createdAt: Date;
  chosen?: number;
  disliked?: number[];
};

/**
 * The text's finished roasts, newest first, a duel with both versions in row order (random per
 * duel, since its models are drawn in random order); the user's free roasts left today and the
 * text's paid roasts left, at `now`. Never the model ids: the writer votes blind.
 */
export async function listRoasts(d1: D1Database, userId: string, textId: number, now: Date) {
  const today = await d1
    .prepare(
      `SELECT coalesce(sum(${used("?2", "?3")}), 0) AS done, count(*) AS attempts
       ${freeAttemptsSince("?1", "?4")}`,
    )
    .bind(userId, now.getTime(), STALE_PENDING_MS, saoPauloMidnight(saoPauloDay(now)))
    .first<{ done: number; attempts: number }>();
  const freeLeft = Math.max(0, Math.min(FREE_ROASTS_PER_DAY - today!.done, FREE_ATTEMPTS_PER_DAY - today!.attempts));
  const { results } = await d1
    .prepare(
      `SELECT r.id, r.duel_of AS duelOf, v.number AS versionNumber, r.tier, r.status, r.result,
         r.created_at AS createdAt, dv.chosen_id AS chosen, f.roast_id IS NOT NULL AS disliked
       FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
         LEFT JOIN duel_vote dv ON dv.duel_id = r.id LEFT JOIN roast_feedback f ON f.roast_id = r.id
       WHERE t.id = ?1 AND t.user_id = ?2 ORDER BY r.id DESC`,
    )
    .bind(textId, userId)
    .all<{
      id: number;
      duelOf: number | null;
      chosen: number | null;
      disliked: number;
      versionNumber: number;
      tier: string;
      status: string;
      result: string | null;
      createdAt: number;
    }>();
  const attempts = results.filter((r) => r.duelOf === null);
  const paidLeft = Math.max(0, PAID_ROASTS_PER_TEXT - attempts.filter((r) => r.tier === "paid").length);
  const done = results.filter((r) => r.status === "done");
  const roasts: ShownRoast[] = attempts
    .filter((r) => r.status === "done")
    .map((r) => {
      const duel = done.find((d) => d.duelOf === r.id);
      const disliked = [r, duel].filter((v) => v?.disliked).map((v) => v!.id);
      return {
        id: r.id,
        versionNumber: r.versionNumber,
        tier: r.tier as Tier,
        roast: JSON.parse(r.result!) as Roast,
        createdAt: new Date(r.createdAt),
        ...(duel && { duel: { id: duel.id, roast: JSON.parse(duel.result!) as Roast } }),
        ...(r.chosen !== null && { chosen: r.chosen }),
        ...(disliked.length > 0 && { disliked }),
      };
    });
  return { roasts, freeLeft, paidLeft };
}

const VERSION_NUMBER = /^[1-9]\d?$/;
const TEXT_ID = /^[1-9]\d{0,9}$/;

const INTENT_TIERS: Record<string, Tier> = { roast: "free", "roast-pago": "paid" };
export const isRoastIntent = (intent: string) => Object.hasOwn(INTENT_TIERS, intent);

/**
 * The "roast" (free) and "roast-pago" (paid) intents on /textos/:id. The call runs under
 * waitUntil, so a closed tab does not leave the reserved roast pending. Undefined when the text
 * or version is not the user's.
 */
export async function roastIntent(
  context: ActionFunctionArgs["context"],
  userId: string,
  textId: string | undefined,
  fields: Record<string, string>,
) {
  requireFields(fields, ["intent", "version"]);
  if (!VERSION_NUMBER.test(fields.version)) throw data("Pedido inválido.", { status: 400 });
  if (!textId || !TEXT_ID.test(textId)) return undefined;
  const env = context.get(envContext);
  const ref = { textId: Number(textId), versionNumber: Number(fields.version) };
  const tier = INTENT_TIERS[fields.intent];
  const running = runRoast(env.DB, roastModel(env.AI), tier, userId, ref, new Date());
  context.get(executionContext).waitUntil(running);
  return running;
}

const ALREADY_VOTED = "Você já votou neste duelo.";
export type VoteOutcome = { voted: true } | { error: string };

/**
 * Records the author's pick in one of their text's duels: only a duel whose two versions are
 * done, only one of those two, and once (the duel id is the vote's key). Undefined when the text
 * or the duel is not the user's.
 */
export async function castVote(
  d1: D1Database,
  userId: string,
  ref: { textId: number; duelId: number; chosenId: number },
  now: Date,
): Promise<VoteOutcome | undefined> {
  const voted = await d1
    .prepare(
      `INSERT INTO duel_vote (duel_id, chosen_id, created_at)
       SELECT a.id, c.id, ?5
       FROM roast a JOIN roast b ON b.duel_of = a.id JOIN roast c ON c.id IN (a.id, b.id)
         JOIN text_version v ON v.id = a.text_version_id JOIN text t ON t.id = v.text_id
       WHERE a.id = ?3 AND c.id = ?4 AND t.id = ?2 AND t.user_id = ?1
         AND a.status = 'done' AND b.status = 'done'
       ON CONFLICT (duel_id) DO NOTHING
       RETURNING duel_id`,
    )
    .bind(userId, ref.textId, ref.duelId, ref.chosenId, now.getTime())
    .first();
  if (voted) return { voted: true };
  const theirs = await d1
    .prepare(
      `SELECT 1 FROM duel_vote dv JOIN roast a ON a.id = dv.duel_id
         JOIN text_version v ON v.id = a.text_version_id JOIN text t ON t.id = v.text_id
       WHERE dv.duel_id = ?3 AND t.id = ?2 AND t.user_id = ?1`,
    )
    .bind(userId, ref.textId, ref.duelId)
    .first();
  return theirs ? { error: ALREADY_VOTED } : undefined;
}

/** The "votar" intent on /textos/:id: fields duel and escolha, both roast ids. */
export async function voteIntent(
  context: ActionFunctionArgs["context"],
  userId: string,
  textId: string | undefined,
  fields: Record<string, string>,
) {
  requireFields(fields, ["intent", "duel", "escolha"]);
  if (!TEXT_ID.test(fields.duel) || !TEXT_ID.test(fields.escolha)) throw data("Pedido inválido.", { status: 400 });
  if (!textId || !TEXT_ID.test(textId)) return undefined;
  const ref = { textId: Number(textId), duelId: Number(fields.duel), chosenId: Number(fields.escolha) };
  return castVote(context.get(envContext).DB, userId, ref, new Date());
}

/** Code points a thumbs-down's reason may have, after trimming. */
const MAX_REASON = 500;
const NO_REASON = "Conte por que este roast não ajudou.";
const REASON_TOO_LONG = `Use até ${MAX_REASON} caracteres para contar por quê.`;
const ALREADY_DISLIKED = "Você já disse por que este roast não ajudou.";
export type FeedbackOutcome = { recorded: true } | { error: string };

/**
 * Records the author's thumbs-down on one finished roast of their text, a duel's version
 * included, once (the roast id is the feedback's key). The reason is stored as plain text and
 * never reaches a model. Undefined when the text or the roast is not the user's.
 */
export async function dislikeRoast(
  d1: D1Database,
  userId: string,
  ref: { textId: number; roastId: number; reason: string },
  now: Date,
): Promise<FeedbackOutcome | undefined> {
  const reason = ref.reason.trim();
  if (!reason) return { error: NO_REASON };
  if (countCodePoints(reason) > MAX_REASON) return { error: REASON_TOO_LONG };
  const recorded = await d1
    .prepare(
      `INSERT INTO roast_feedback (roast_id, reason, created_at)
       SELECT r.id, ?4, ?5
       FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
       WHERE r.id = ?3 AND t.id = ?2 AND t.user_id = ?1 AND r.status = 'done'
       ON CONFLICT (roast_id) DO NOTHING
       RETURNING roast_id`,
    )
    .bind(userId, ref.textId, ref.roastId, reason, now.getTime())
    .first();
  if (recorded) return { recorded: true };
  const theirs = await d1
    .prepare(
      `SELECT 1 FROM roast_feedback f JOIN roast r ON r.id = f.roast_id
         JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
       WHERE f.roast_id = ?3 AND t.id = ?2 AND t.user_id = ?1`,
    )
    .bind(userId, ref.textId, ref.roastId)
    .first();
  return theirs ? { error: ALREADY_DISLIKED } : undefined;
}

/** The "nao-ajudou" intent on /textos/:id: fields roast (its id) and motivo. */
export async function dislikeIntent(
  context: ActionFunctionArgs["context"],
  userId: string,
  textId: string | undefined,
  fields: Record<string, string>,
) {
  requireFields(fields, ["intent", "roast", "motivo"]);
  if (!TEXT_ID.test(fields.roast)) throw data("Pedido inválido.", { status: 400 });
  if (!textId || !TEXT_ID.test(textId)) return undefined;
  const ref = { textId: Number(textId), roastId: Number(fields.roast), reason: fields.motivo };
  return dislikeRoast(context.get(envContext).DB, userId, ref, new Date());
}
