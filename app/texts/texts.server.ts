import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { dailyOf, getPlan } from "~/credits/plan.server";
import { prompt, textVersion, userText } from "~/db/schema";
import { type CheckResult, runChecks } from "~/domain/checks";
import { countCodePoints, type ForbiddenChar, normalizeText, validateBody, validateTitle } from "~/domain/text";
import { MAX_BODY_CODE_POINTS, MAX_TITLE_CODE_POINTS, MAX_VERSIONS } from "~/domain/limits";
import type { ErrorCode } from "~/ui/strings";
import { hasWaived, type Moderation, type PublishedAs, visible } from "./public.server";
import type { Language } from "~/domain/language";
import { getPrompt, getTodaysPrompt, type Prompt } from "~/prompts/queue.server";

const LOCKS_AFTER_MS = 24 * 60 * 60 * 1000;

/** draft: never sent; closesAt is null while its prompt is queued, and, once it has passed, for a subscriber or a draft started as one. closed: a draft whose prompt stopped taking texts, for anyone else. waived: a draft whose writer gave the prompt up. open: sent, accepts versions until locksAt. locked: read-only. */
export type TextState =
  | { status: "draft"; closesAt: Date | null }
  | { status: "closed"; closesAt: Date }
  | { status: "waived" }
  | { status: "open" | "locked"; firstSentAt: Date; locksAt: Date };
export type TextVersion = {
  number: number;
  title: string;
  body: string;
  checks: CheckResult[];
  createdAt: Date;
};
export type MyText = {
  id: number;
  prompt: Prompt;
  title: string;
  body: string;
  state: TextState;
  published: PublishedAs | null;
  moderation: Moderation | null;
  /** The author already asked for the takedown to be reviewed. */
  appealed: boolean;
  versions: TextVersion[];
};
export type TextSummary = {
  id: number;
  title: string;
  theme: string;
  state: TextState;
  /** Others can read it: published, and not taken down. */
  published: boolean;
  versionCount: number;
  /** Finished roasts of any version; a duel's two count as two. */
  roastCount: number;
};

export type Draft = { title: string; body: string };
export type Refusal =
  | { error: ErrorCode; field: "title" | "body"; forbidden: ForbiddenChar[] }
  | { error: ErrorCode; field?: undefined };
type Mismatch = { mismatch: Prompt };
export type SaveResult = { saved: { textId: number } } | Mismatch | Refusal;
export type SendResult = { sent: { textId: number; number: number } } | Mismatch | Refusal;

type Row = typeof userText.$inferSelect;

function stateOf(
  row: Pick<Row, "firstSentAt" | "locksAt" | "startedSubscribed">,
  closesAt: Date | null,
  waived: boolean,
  subscribed: boolean,
  now: Date,
): TextState {
  if (!row.firstSentAt || !row.locksAt) {
    if (waived) return { status: "waived" };
    if (!closesAt || closesAt > now) return { status: "draft", closesAt };
    return subscribed || row.startedSubscribed ? { status: "draft", closesAt: null } : { status: "closed", closesAt };
  }
  const status = now < row.locksAt ? "open" : "locked";
  return { status, firstSentAt: row.firstSentAt, locksAt: row.locksAt };
}

/** A draft is kept as typed, up to the size caps: the rules for a version wait for the send. */
function draftOf(input: Draft): { ok: true; draft: Draft } | Refusal {
  const [title, body] = [input.title, input.body].map((raw) => normalizeText(raw).trim());
  if (countCodePoints(title) > MAX_TITLE_CODE_POINTS) return { error: "title_too_long" };
  if (countCodePoints(body) > MAX_BODY_CODE_POINTS) return { error: "body_too_long" };
  return { ok: true, draft: { title, body } };
}

function validate(input: Draft): { ok: true; draft: Draft } | Refusal {
  const title = validateTitle(input.title);
  if (!title.ok) return { error: title.error, field: "title", forbidden: title.forbidden };
  const body = validateBody(input.body);
  if (!body.ok) return { error: body.error, field: "body", forbidden: body.forbidden };
  return { ok: true, draft: { title: title.title, body: body.body } };
}

const findRow = (d1: D1Database, userId: string, promptId: number) =>
  drizzle(d1)
    .select()
    .from(userText)
    .where(and(eq(userText.userId, userId), eq(userText.promptId, promptId)))
    .get();

/**
 * A prompt takes new texts for 72h from when its day spent it, and from subscribers for good; a draft started as a
 * subscriber, or a text already sent, keeps its prompt.
 * A queued prompt is open only if it is today's, so far unspent: callers check that.
 */
async function openPrompt(d1: D1Database, userId: string, promptId: number, row: Row | undefined, now: Date) {
  const found = await getPrompt(d1, promptId);
  const kept = Boolean(row?.firstSentAt || row?.startedSubscribed);
  const open = found?.status === "queued" || (found && (kept || found.closesAt > now || (await getPlan(d1, userId, now)) !== null));
  return open ? found : undefined;
}

// Writes are guarded in SQL by locks_at and by the waiver, so a send racing the lock or another
// tab can't slip past a check made in code. Drafts: last write wins.
const NOT_WAIVED = "NOT EXISTS (SELECT 1 FROM prompt_waiver WHERE user_id = ?1 AND prompt_id = ?2)";
const upsertDraft = (d1: D1Database, userId: string, promptId: number, draft: Draft, now: Date) =>
  d1
    .prepare(
      `INSERT INTO text (user_id, prompt_id, title, body, updated_at, started_subscribed)
       SELECT ?1, ?2, ?3, ?4, ?5, ${dailyOf("?1", "?5")} > 0 WHERE ${NOT_WAIVED}
       ON CONFLICT (user_id, prompt_id) DO UPDATE SET title = ?3, body = ?4, updated_at = ?5
       WHERE locks_at IS NULL OR locks_at > ?5`,
    )
    .bind(userId, promptId, draft.title, draft.body, now.getTime());

/** Saves the autosaved draft of the user's text for a prompt, creating the text if needed. */
export async function saveDraft(
  d1: D1Database,
  userId: string,
  promptId: number,
  input: Draft,
  now: Date,
): Promise<SaveResult> {
  const valid = draftOf(input);
  if (!("ok" in valid)) return valid;
  const row = await findRow(d1, userId, promptId);
  const open = await openPrompt(d1, userId, promptId, row, now);
  if (!open) return { error: "prompt_closed" };
  // Who already started on this prompt keeps writing it, even if another one took its day.
  if (open.status === "queued" && !row) {
    const todays = await getTodaysPrompt(d1, open.language, now);
    if (todays.id !== open.id) return { mismatch: todays };
  }
  const result = await upsertDraft(d1, userId, promptId, valid.draft, now).run();
  if (result.meta.changes === 0) return { error: row?.firstSentAt && !row.erasedAt ? "text_locked" : "prompt_waived" };
  return { saved: { textId: (await findRow(d1, userId, promptId))!.id } };
}

/** The id of the user's text for a theme already open, started empty if they have none; undefined when it takes none from them. */
export async function startText(d1: D1Database, userId: string, promptId: number, now: Date): Promise<number | undefined> {
  const open = await openPrompt(d1, userId, promptId, await findRow(d1, userId, promptId), now);
  if (open?.status !== "spent") return undefined;
  await d1
    .prepare(
      `INSERT INTO text (user_id, prompt_id, title, body, updated_at, started_subscribed)
       SELECT ?1, ?2, '', '', ?3, ${dailyOf("?1", "?3")} > 0 WHERE ${NOT_WAIVED}
       ON CONFLICT DO NOTHING`,
    )
    .bind(userId, promptId, now.getTime())
    .run();
  return (await getText(d1, userId, { promptId }, now))?.id;
}

/**
 * Freezes the title and body as the next version. The first one starts the text's 24h window. Sending the same
 * title and body as the latest version (a double click) returns that version.
 */
export async function sendVersion(
  d1: D1Database,
  userId: string,
  promptId: number,
  input: Draft,
  now: Date,
): Promise<SendResult> {
  const valid = validate(input);
  if (!("ok" in valid)) return valid;
  const { title, body } = valid.draft;
  const row = await findRow(d1, userId, promptId);
  let target = await openPrompt(d1, userId, promptId, row, now);
  if (!target) return { error: "prompt_closed" };
  if (target.status === "queued") {
    const todays = await getTodaysPrompt(d1, target.language, now);
    if (todays.id !== promptId) return { mismatch: todays };
    target = todays;
  }
  const checks = JSON.stringify(runChecks(title, body, target.checks, target.language));
  const ms = now.getTime();
  const textId = `(SELECT id FROM text WHERE user_id = ?1 AND prompt_id = ?2)`;
  const [, inserted] = await d1.batch<{ textId: number; number: number }>([
    upsertDraft(d1, userId, promptId, valid.draft, now),
    d1
      .prepare(
        `INSERT INTO text_version (text_id, number, title, body, checks, created_at)
         SELECT t.id, (SELECT count(*) + 1 FROM text_version WHERE text_id = t.id), ?3, ?4, ?5, ?6
         FROM text t WHERE t.id = ${textId} AND (t.locks_at IS NULL OR t.locks_at > ?6)
           AND ${NOT_WAIVED}
           AND (SELECT count(*) FROM text_version WHERE text_id = t.id) < ?7
           AND NOT EXISTS (SELECT 1 FROM text_version v WHERE v.text_id = t.id
             AND v.number = (SELECT max(number) FROM text_version WHERE text_id = t.id)
             AND v.title = ?3 AND v.body = ?4)
         RETURNING text_id AS textId, number`,
      )
      .bind(userId, promptId, title, body, checks, ms, MAX_VERSIONS),
    d1
      .prepare(
        `UPDATE text SET first_sent_at = ?3, locks_at = ?4
         WHERE id = ${textId} AND first_sent_at IS NULL AND ${NOT_WAIVED}`,
      )
      .bind(userId, promptId, ms, ms + LOCKS_AFTER_MS),
  ]);
  const [frozen] = inserted.results;
  if (frozen) return { sent: frozen };
  // Nothing frozen: a repeat of the latest version, a locked text, the version cap, or a waiver.
  const latest = await drizzle(d1)
    .select({
      textId: textVersion.textId,
      number: textVersion.number,
      title: textVersion.title,
      body: textVersion.body,
    })
    .from(textVersion)
    .innerJoin(userText, eq(userText.id, textVersion.textId))
    .where(and(eq(userText.userId, userId), eq(userText.promptId, promptId), isNull(userText.erasedAt)))
    .orderBy(desc(textVersion.number))
    .get();
  if (!latest) return { error: "prompt_waived" };
  if (latest.title === title && latest.body === body) {
    return { sent: { textId: latest.textId, number: latest.number } };
  }
  return { error: latest.number >= MAX_VERSIONS ? "too_many_versions" : "text_locked" };
}

/** The user's own text, by id or by prompt; undefined for anyone else's. */
export async function getText(
  d1: D1Database,
  userId: string,
  ref: { textId: number } | { promptId: number },
  now: Date,
): Promise<MyText | undefined> {
  const db = drizzle(d1);
  const match = "textId" in ref ? eq(userText.id, ref.textId) : eq(userText.promptId, ref.promptId);
  const row = await db
    .select()
    .from(userText)
    .where(and(eq(userText.userId, userId), match, isNull(userText.erasedAt)))
    .get();
  const textPrompt = row && (await getPrompt(d1, row.promptId));
  if (!row || !textPrompt) return undefined;
  const versions = await db
    .select({
      number: textVersion.number,
      title: textVersion.title,
      body: textVersion.body,
      checks: textVersion.checks,
      createdAt: textVersion.createdAt,
    })
    .from(textVersion)
    .where(eq(textVersion.textId, row.id))
    .orderBy(asc(textVersion.number))
    .all();
  const { id, title, body } = row;
  const [waived, plan] = row.firstSentAt ? [false, null] : await Promise.all([hasWaived(d1, userId, row.promptId), getPlan(d1, userId, now)]);
  const state = stateOf(row, textPrompt.closesAt, waived, plan !== null, now);
  return { id, prompt: textPrompt, title, body, state, published: row.publishedAs, moderation: row.moderation, appealed: row.appeal !== null, versions };
}

/** The user's texts, newest activity first. A locked text goes by its last version's title, not the draft's. */
export async function listMyTexts(d1: D1Database, userId: string, now: Date): Promise<TextSummary[]> {
  const plan = await getPlan(d1, userId, now);
  const rows = await drizzle(d1)
    .select({
      id: userText.id,
      title: userText.title,
      theme: prompt.theme,
      firstSentAt: userText.firstSentAt,
      locksAt: userText.locksAt,
      closesAt: prompt.closesAt,
      startedSubscribed: userText.startedSubscribed,
      published: sql<boolean>`(${visible})`.mapWith(Boolean),
      waived: sql<number>`EXISTS (SELECT 1 FROM prompt_waiver w WHERE w.user_id = ${userText.userId} AND w.prompt_id = ${userText.promptId})`,
      sentTitle: sql<string | null>`(SELECT title FROM text_version WHERE text_id = ${userText.id} ORDER BY number DESC LIMIT 1)`,
      versionCount: sql<number>`(SELECT count(*) FROM text_version WHERE text_id = ${userText.id})`,
      roastCount: sql<number>`(SELECT count(*) FROM roast r JOIN text_version v ON v.id = r.text_version_id
        WHERE v.text_id = ${userText.id} AND r.status = 'done')`,
    })
    .from(userText)
    .innerJoin(prompt, eq(prompt.id, userText.promptId))
    .where(and(eq(userText.userId, userId), isNull(userText.erasedAt)))
    .orderBy(desc(userText.updatedAt), desc(userText.id))
    .all();
  return rows.map(({ firstSentAt, locksAt, closesAt, startedSubscribed, waived, sentTitle, ...summary }) => {
    const state = stateOf({ firstSentAt, locksAt, startedSubscribed }, closesAt, Boolean(waived), plan !== null, now);
    const title = state.status === "locked" ? (sentTitle ?? summary.title) : summary.title;
    return { ...summary, title, state };
  });
}

/** The text for another theme that can still be worked on, by the soonest deadline: sent and open, or a draft that can still be sent, with no deadline when its theme is still queued or past its 72h. */
export async function getUnfinishedText(d1: D1Database, userId: string, exceptPromptId: number, now: Date) {
  const row = await d1
    .prepare(
      `SELECT t.id, t.title, p.language, t.first_sent_at IS NOT NULL AS sent,
         coalesce(t.locks_at, CASE WHEN p.closes_at > ?3 THEN p.closes_at END) AS until
       FROM text t JOIN prompt p ON p.id = t.prompt_id
       WHERE t.user_id = ?1 AND t.prompt_id <> ?2 AND t.erased_at IS NULL AND (p.closes_at IS NULL OR coalesce(t.locks_at, p.closes_at) > ?3
           OR (t.locks_at IS NULL AND (t.started_subscribed OR ${dailyOf("?1", "?3")} > 0)))
         AND (t.first_sent_at IS NOT NULL OR (t.title || t.body <> ''
           AND NOT EXISTS (SELECT 1 FROM prompt_waiver w WHERE w.user_id = ?1 AND w.prompt_id = t.prompt_id)))
       ORDER BY until IS NULL, until LIMIT 1`,
    )
    .bind(userId, exceptPromptId, now.getTime())
    .first<{ id: number; title: string; language: Language; sent: number; until: number | null }>();
  return row && { ...row, sent: Boolean(row.sent), until: row.until === null ? null : new Date(row.until) };
}
