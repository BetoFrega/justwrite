import { type ActionFunctionArgs, data } from "react-router";

import { envContext, executionContext } from "~/context";
import { requireFields } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { GEMMA, gemmaOnWorkersAi, type RoastModel } from "./gemma";
import { parseRoast, type Roast, roastRequest } from "./roast";

export const FREE_ROASTS_PER_TEXT = 3;
/** Failed attempts give the slot back, so this caps what a text that always fails can spend. */
export const FREE_ATTEMPTS_PER_TEXT = 6;
/** A pending roast older than this lost its Worker mid-call: it counts as failed. */
export const STALE_PENDING_MS = 2 * 60 * 1000;

export type RoastOutcome = { roasted: { id: number; roast: Roast } } | { error: string };

const LOCKED = "Este texto já travou: passaram 24h do primeiro envio.";
const NO_FREE_LEFT = "Não há mais roasts grátis para este texto.";
export const TRY_AGAIN = "Não deu para gerar o roast agora. Tente de novo.";

const log = (event: string, data: object) => console.log(JSON.stringify({ event, ...data }));

const textAttempts = `FROM roast r JOIN text_version rv ON rv.id = r.text_version_id
  WHERE rv.text_id = t.id AND r.tier = 'free'`;

/**
 * Atomic: inserts a pending free roast only for the author's sent version, while the text is
 * unlocked and under both caps. One statement, so concurrent requests cannot exceed them.
 */
async function reserveFreeRoast(
  d1: D1Database,
  userId: string,
  textId: number,
  versionNumber: number,
  now: Date,
): Promise<number | undefined> {
  const row = await d1
    .prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, created_at)
       SELECT v.id, ?4, 'free', 'pending', ?5
       FROM text_version v JOIN text t ON t.id = v.text_id
       WHERE t.id = ?2 AND t.user_id = ?1 AND v.number = ?3 AND t.locks_at > ?5
         AND (SELECT count(*) ${textAttempts}
              AND (r.status = 'done' OR (r.status = 'pending' AND r.created_at > ?5 - ?8))) < ?6
         AND (SELECT count(*) ${textAttempts}) < ?7
       RETURNING id`,
    )
    .bind(
      userId,
      textId,
      versionNumber,
      GEMMA,
      now.getTime(),
      FREE_ROASTS_PER_TEXT,
      FREE_ATTEMPTS_PER_TEXT,
      STALE_PENDING_MS,
    )
    .first<{ id: number }>();
  return row?.id;
}

/**
 * Settles a pending roast. A roast pending longer than STALE_PENDING_MS already counts as failed
 * and its slot may be taken again, so it is not settled: false when no row changed.
 */
async function finish(d1: D1Database, id: number, roast: Roast | null, at: number) {
  const { meta } = await d1
    .prepare(
      `UPDATE roast SET status = ?2, result = ?3
       WHERE id = ?1 AND status = 'pending' AND created_at > ?4 - ?5`,
    )
    .bind(id, roast ? "done" : "failed", roast && JSON.stringify(roast), at, STALE_PENDING_MS)
    .run();
  return meta.changes === 1;
}

/**
 * Roasts one sent version of the author's text with the free model. Undefined when the text or
 * version is not theirs or does not exist. Logs carry ids and reasons, never the user's text.
 */
export async function runFreeRoast(
  d1: D1Database,
  model: RoastModel,
  userId: string,
  ref: { textId: number; versionNumber: number },
  now: Date,
): Promise<RoastOutcome | undefined> {
  const text = await getText(d1, userId, { textId: ref.textId }, now);
  const version = text?.versions.find((v) => v.number === ref.versionNumber);
  if (!text || !version) return undefined;
  const id = await reserveFreeRoast(d1, userId, text.id, version.number, now);
  // The insert is the guard; the state, read with the same `now`, only picks the message.
  if (id === undefined) return { error: text.state.status === "open" ? NO_FREE_LEFT : LOCKED };

  // The reservation used `now`; the finish adds the real time the call took.
  const started = Date.now();
  const finishedAt = () => now.getTime() + Date.now() - started;
  let raw: string;
  try {
    raw = await model(roastRequest(text.prompt, version));
  } catch (error) {
    await finish(d1, id, null, finishedAt());
    log("roast_failed", {
      roastId: id,
      error: error instanceof Error ? error.message.slice(0, 200) : "unknown",
    });
    return { error: TRY_AGAIN };
  }
  const parsed = parseRoast(raw, version, text.prompt.freeConstraints.length);
  if (!parsed.ok) {
    await finish(d1, id, null, finishedAt());
    log("roast_rejected", { roastId: id, reason: parsed.reason });
    return { error: TRY_AGAIN };
  }
  if (!(await finish(d1, id, parsed.roast, finishedAt()))) {
    log("roast_stale", { roastId: id });
    return { error: TRY_AGAIN };
  }
  const { droppedQuotes, droppedSuggestions, strippedLinks } = parsed;
  log("roast_done", { roastId: id, droppedQuotes, droppedSuggestions, strippedLinks });
  return { roasted: { id, roast: parsed.roast } };
}

export type ShownRoast = { id: number; versionNumber: number; roast: Roast; createdAt: Date };

/** The text's finished roasts, newest first, and how many free roasts it has left at `now`. */
export async function listRoasts(d1: D1Database, userId: string, textId: number, now: Date) {
  const { results } = await d1
    .prepare(
      `SELECT r.id, v.number AS versionNumber, r.tier, r.status, r.result, r.created_at AS createdAt
       FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
       WHERE t.id = ?1 AND t.user_id = ?2 ORDER BY r.id DESC`,
    )
    .bind(textId, userId)
    .all<{
      id: number;
      versionNumber: number;
      tier: string;
      status: string;
      result: string | null;
      createdAt: number;
    }>();
  const free = results.filter((r) => r.tier === "free");
  const fresh = now.getTime() - STALE_PENDING_MS;
  const used = free.filter((r) => r.status === "done" || (r.status === "pending" && r.createdAt > fresh)).length;
  const freeLeft = Math.max(0, Math.min(FREE_ROASTS_PER_TEXT - used, FREE_ATTEMPTS_PER_TEXT - free.length));
  const roasts: ShownRoast[] = results
    .filter((r) => r.status === "done")
    .map((r) => ({
      id: r.id,
      versionNumber: r.versionNumber,
      roast: JSON.parse(r.result!) as Roast,
      createdAt: new Date(r.createdAt),
    }));
  return { roasts, freeLeft };
}

const VERSION_NUMBER = /^[1-9]\d?$/;
const TEXT_ID = /^[1-9]\d{0,9}$/;

/**
 * The "roast" intent on /textos/:id. The call runs under waitUntil, so a closed tab does not
 * leave the reserved roast pending. Undefined when the text or version is not the user's.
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
  const running = runFreeRoast(env.DB, gemmaOnWorkersAi(env.AI), userId, ref, new Date());
  context.get(executionContext).waitUntil(running);
  return running;
}
