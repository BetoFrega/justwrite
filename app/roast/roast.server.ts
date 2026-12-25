import { type ActionFunctionArgs, data } from "react-router";

import { envContext, executionContext } from "~/context";
import { ACCOUNT_KEY, settleCredits } from "~/credits/credits.server";
import { dailyOf } from "~/credits/plan.server";
import { MAX_REASON, PAID_MAX_BODY, PAID_ROASTS_PER_HOUR } from "~/domain/limits";
import { countCodePoints } from "~/domain/text";
import { type ModelId, ModelRefusal, ModelUnavailable, ROAST_MODELS, SONNET } from "~/ai/model";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { requireFields } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import type { ErrorCode } from "~/ui/strings";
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
/**
 * The first call may take the whole 60 s; a repair or a fallback gets what is left, and is skipped below this
 * (roasts took 4 to 31 s in the bake-off), since a call cut by the deadline is paid for in vain.
 */
const SECOND_CALL_MIN_MS = 15_000;

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

type Roasted = { id: number; roast: Roast };
export type RoastOutcome = { roasted: Roasted } | { error: ErrorCode };

const log = (event: string, data: object) => console.log(JSON.stringify({ event, ...data }));

/** The user's attempts in a tier since an instant, across all their texts (positional parameters `user` and `since`). */
const attemptsSince = (tier: Tier, user: string, since: string) => `FROM roast r
  JOIN text_version rv ON rv.id = r.text_version_id JOIN text rt ON rt.id = rv.text_id
  WHERE rt.user_id = ${user} AND r.tier = '${tier}' AND r.duel_of IS NULL AND r.created_at >= ${since}`;
/** Whether the user deleted an account since a São Paulo midnight, with the same login, after a free roast. */
const usedBeforeDeleting = (user: string, since: string) => `EXISTS (SELECT 1 FROM deleted_account d
  JOIN account a ON d.account_key = ${ACCOUNT_KEY}
  WHERE a.user_id = ${user} AND d.deleted_at >= ${since} AND d.free_roasts > 0)`;
/** The free roasts since a São Paulo midnight, across all users. Deleted accounts count once per login they had. */
const freeRoastsSince = (since: string) =>
  `(SELECT count(*) FROM roast WHERE tier = 'free' AND duel_of IS NULL AND created_at >= ${since})
    + (SELECT coalesce(sum(free_roasts), 0) FROM deleted_account WHERE deleted_at >= ${since})`;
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
         AND (SELECT count(*) ${attemptsSince("free", "?1", "?9")} AND (${used("?5", "?8")})) < ?6
         AND (SELECT count(*) ${attemptsSince("free", "?1", "?9")}) < ?7
         AND NOT ${usedBeforeDeleting("?1", "?9")}
         AND ${freeRoastsSince("?9")} < ?10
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

const freeRoastsToday = (d1: D1Database, now: Date) =>
  d1
    .prepare(`SELECT ${freeRoastsSince("?1")} AS n`)
    .bind(saoPauloMidnight(saoPauloDay(now)))
    .first<{ n: number }>()
    .then((row) => row!.n);

/** The first instant that still counts for the hourly cap: an attempt made exactly an hour ago does not. */
const lastHour = (now: Date) => now.getTime() - HOUR_MS + 1;

/**
 * The paid roasts a user's plan has covered since a São Paulo midnight: those that took no credit. One that
 * failed is given back; one the text's fault spoiled is not, as with a credit.
 */
const plannedSince = (user: string, since: string, now: string, stale: string) => `(SELECT count(*) ${attemptsSince("paid", user, since)}
  AND r.status <> 'failed' AND (r.status <> 'pending' OR r.created_at > ${now} - ${stale})
  AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.roast_id = r.id AND e.reason = 'roast'))`;

/**
 * Atomic (a D1 batch is a transaction): inserts a pending paid roast only for the author's sent
 * version, while the text is unlocked, under the hourly cap, with a roast left in the user's plan
 * today or a balance of 1. It debits 1 credit when the new roast goes over what the plan brings.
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
           AND (SELECT count(*) ${attemptsSince("paid", "?1", "?7")}) < ?6
           AND (${plannedSince("?1", "?8", "?5", "?9")} < ${dailyOf("?1", "?5")}
             OR (SELECT coalesce(sum(delta), 0) FROM credit_entry WHERE user_id = ?1) >= 1)
         RETURNING id`,
      )
      .bind(
        userId,
        textId,
        versionNumber,
        model,
        now.getTime(),
        PAID_ROASTS_PER_HOUR,
        lastHour(now),
        saoPauloMidnight(saoPauloDay(now)),
        STALE_PENDING_MS,
      ),
    // Of the row just inserted, if any: an older one without a debit was within the plan of its time.
    d1
      .prepare(
        `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at)
         SELECT ?1, -1, 'roast', r.id, ?2
         FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
         WHERE r.id = (SELECT max(id) FROM roast) AND r.tier = 'paid' AND t.user_id = ?1 AND r.created_at = ?2
           AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.roast_id = r.id AND e.reason = 'roast')
           AND ${plannedSince("?1", "?3", "?2", "?4")} > ${dailyOf("?1", "?2")}`,
      )
      .bind(userId, now.getTime(), saoPauloMidnight(saoPauloDay(now)), STALE_PENDING_MS),
  ]);
  return reserved.results[0]?.id;
}

const TIERS = {
  free: {
    reserve: reserveFreeRoast,
    refusal: async (d1: D1Database, _userId: string, now: Date): Promise<ErrorCode> =>
      (await freeRoastsToday(d1, now)) >= FREE_ROASTS_GLOBAL_PER_DAY ? "no_free_today" : "no_free_left",
    afterFailure: async () => {},
    textFault: "try_again" as ErrorCode,
    clamp: false,
    maxBody: Infinity,
  },
  paid: {
    reserve: reservePaidRoast,
    refusal: async (d1: D1Database, userId: string, now: Date): Promise<ErrorCode> =>
      (await settleCredits(d1, userId, now)) < 1 && (await planRoastsLeft(d1, userId, now)) < 1 ? "no_credits" : "no_paid_left",
    // Refunds the credit: a failed or stale paid roast gets its refund entry (refused ones do not).
    afterFailure: (d1: D1Database, userId: string, at: Date) => settleCredits(d1, userId, at),
    textFault: "model_refused" as ErrorCode,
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

/**
 * Roasts one sent version of the author's text in a tier: free (one a day per user) or paid
 * (within the user's plan, or 1 credit, given back on a failure the text did not cause). Undefined when the text or version is not theirs or does
 * not exist. Logs carry ids, model ids and reasons, never the user's text.
 * The first of ROAST_MODELS writes it; the others are its fallbacks, in order, in the same attempt.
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
  if (countCodePoints(version.body) > tier.maxBody) return { error: "too_long_to_pay" };
  const id = await tier.reserve(d1, userId, text.id, version.number, now, ROAST_MODELS[0]);
  // The insert is the guard; the state, read with the same `now`, only picks the message.
  if (id === undefined) {
    return { error: text.state.status === "open" ? await tier.refusal(d1, userId, now) : "text_locked" };
  }

  // The reservation used `now`; the finish adds the real time the call took.
  const started = Date.now();
  const finishedAt = () => now.getTime() + Date.now() - started;
  // The text's fault (the model refused it, or it steered the verdicts) spends a paid credit.
  const fail = async (status: "failed" | "refused") => {
    if (status === "failed") await tier.afterFailure(d1, userId, new Date(finishedAt()));
    return { error: status === "refused" ? tier.textFault : "try_again" };
  };
  const left = () => ROAST_TIMEOUT_MS - (Date.now() - started);
  const roastWith = async (
    modelId: ModelId,
    fallbacks: readonly ModelId[],
    timeoutMs = ROAST_TIMEOUT_MS,
  ): Promise<Version> => {
    // Sonnet's schema carries no limits, so an answer slightly over one is cut, not lost.
    const clamp = tier.clamp || modelId === SONNET;
    const request = roastRequest(text.prompt, version, modelId);
    const parse = (answer: string) =>
      parseRoast(answer, version, text.prompt.freeConstraints.length, { ...request, clamp });
    const ref = { roastId: id, model: modelId };
    let raw: string;
    try {
      raw = await model(request, timeoutMs);
    } catch (error) {
      log("roast_failed", { ...ref, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" });
      if (error instanceof ModelRefusal) return { modelId, outcome: "refused" };
      // Sonnet hands over only a call its API turned down; an open model, any call that failed.
      const handsOver = modelId !== SONNET || error instanceof ModelUnavailable;
      const [next, ...rest] = fallbacks;
      if (next && handsOver && left() >= SECOND_CALL_MIN_MS) return roastWith(next, rest, left());
      return { modelId, outcome: "failed" };
    }
    let parsed = parse(raw);
    // One repair turn, in the same attempt, within what is left of the roast's 60 s.
    const defects = parsed.defects ?? [];
    if (defects.length > 0 && left() >= SECOND_CALL_MIN_MS) {
      let repaired: ParsedRoast | undefined;
      try {
        repaired = parse(await model(repairRequest(request, raw, defects), left()));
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
  const [first, ...fallbacks] = ROAST_MODELS;
  const answered = await roastWith(first, fallbacks);
  const settled = await finish(d1, id, answered, finishedAt());
  if (typeof answered.outcome === "string") return fail(answered.outcome);
  if (!settled) {
    log("roast_stale", { roastId: id });
    return fail("failed");
  }
  const { roast, droppedQuotes, droppedSuggestions, strippedLinks, clamped } = answered.outcome;
  log("roast_done", { roastId: id, model: answered.modelId, droppedQuotes, droppedSuggestions, strippedLinks, clamped });
  return { roasted: { id, roast } };
}

/**
 * duel: the second version of a duel, two models' blind roasts of one version. No new ones since
 * 2026-12-22; the old ones stay on their texts and can be voted on. chosen: the id of the version
 * the writer preferred. disliked: the ids of the roast's versions the writer gave a thumbs-down.
 */
export type ShownRoast = Roasted & {
  duel?: Roasted;
  versionNumber: number;
  tier: Tier;
  createdAt: Date;
  chosen?: number;
  disliked?: number[];
};

/** The free roasts the user can still ask for on the São Paulo day of `now`. */
export async function freeRoastsLeft(d1: D1Database, userId: string, now: Date): Promise<number> {
  const today = await d1
    .prepare(
      `SELECT coalesce(sum(${used("?2", "?3")}), 0) AS done, count(*) AS attempts,
         ${usedBeforeDeleting("?1", "?4")} AS usedBefore
       ${attemptsSince("free", "?1", "?4")}`,
    )
    .bind(userId, now.getTime(), STALE_PENDING_MS, saoPauloMidnight(saoPauloDay(now)))
    .first<{ done: number; attempts: number; usedBefore: number }>();
  if (today!.usedBefore) return 0;
  return Math.max(0, Math.min(FREE_ROASTS_PER_DAY - today!.done, FREE_ATTEMPTS_PER_DAY - today!.attempts));
}

/** The roasts the user's plan still covers on the São Paulo day of `now`; 0 without a plan. */
export async function planRoastsLeft(d1: D1Database, userId: string, now: Date): Promise<number> {
  const left = await d1
    .prepare(`SELECT max(0, ${dailyOf("?1", "?2")} - ${plannedSince("?1", "?3", "?2", "?4")}) AS n`)
    .bind(userId, now.getTime(), saoPauloMidnight(saoPauloDay(now)), STALE_PENDING_MS)
    .first<number>("n");
  return left!;
}

/**
 * When the user may ask for a paid roast again, to the minute it is safe to try; undefined while
 * they are under the hourly cap. It is an hour after the oldest of the attempts that fill the cap.
 */
async function paidAgainAt(d1: D1Database, userId: string, now: Date): Promise<Date | undefined> {
  const filling = await d1
    .prepare(`SELECT r.created_at AS at ${attemptsSince("paid", "?1", "?2")} ORDER BY r.created_at DESC LIMIT 1 OFFSET ?3`)
    .bind(userId, lastHour(now), PAID_ROASTS_PER_HOUR - 1)
    .first<{ at: number }>();
  return filling ? new Date(Math.ceil((filling.at + HOUR_MS) / MINUTE_MS) * MINUTE_MS) : undefined;
}

/**
 * The text's finished roasts, newest first, a duel with both versions in row order (random per
 * duel, since its models are drawn in random order); the version a roast still running is reading,
 * if any; the user's free roasts left today, those their plan still covers and, past the hourly cap, when they can ask for a paid
 * one, at `now`. Never the model ids: the writer votes blind.
 */
export async function listRoasts(d1: D1Database, userId: string, textId: number, now: Date) {
  const [freeLeft, planLeft] = await Promise.all([freeRoastsLeft(d1, userId, now), planRoastsLeft(d1, userId, now)]);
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
  const running = attempts.find((r) => r.status === "pending" && r.createdAt > now.getTime() - STALE_PENDING_MS);
  return { roasts, freeLeft, planLeft, paidAgainAt: await paidAgainAt(d1, userId, now), reading: running?.versionNumber };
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

export type VoteOutcome = { voted: true } | { error: ErrorCode };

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
  return theirs ? { error: "already_voted" } : undefined;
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

export type FeedbackOutcome = { recorded: true } | { error: ErrorCode };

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
  if (!reason) return { error: "no_reason" };
  if (countCodePoints(reason) > MAX_REASON) return { error: "reason_too_long" };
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
  return theirs ? { error: "already_disliked" } : undefined;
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
