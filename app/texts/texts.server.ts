import { and, asc, desc, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt, textVersion, userText } from "~/db/schema";
import { type CheckResult, runChecks } from "~/domain/checks";
import { type ForbiddenChar, validateBody, validateTitle } from "~/domain/text";
import { getPrompt, getTodaysPrompt, type Prompt, spendTodaysPrompt } from "~/prompts/queue.server";

const LOCKS_AFTER_MS = 24 * 60 * 60 * 1000;
/** Versions per text; a cost and storage guard (each version may get roasted). */
export const MAX_VERSIONS = 20;

/** draft: never sent. open: sent, accepts versions until locksAt. locked: read-only. */
export type TextState =
  | { status: "draft" }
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
  versions: TextVersion[];
};
export type TextSummary = {
  id: number;
  title: string;
  theme: string;
  state: TextState;
  versionCount: number;
};

export type Draft = { title: string; body: string };
export type Refusal =
  | { error: string; field: "title" | "body"; forbidden: ForbiddenChar[] }
  | { error: string; field?: undefined };
type Mismatch = { mismatch: Prompt };
export type SaveResult = { saved: { textId: number } } | Mismatch | Refusal;
export type SendResult = { sent: { textId: number; number: number } } | Mismatch | Refusal;

const PROMPT_CLOSED = "Este prompt não aceita mais textos.";
const LOCKED = "Este texto já travou: passaram 24h do primeiro envio.";
const TOO_MANY = `Este texto já tem ${MAX_VERSIONS} versões, o máximo.`;

type Row = typeof userText.$inferSelect;

function stateOf(row: Pick<Row, "firstSentAt" | "locksAt"> | undefined, now: Date): TextState {
  if (!row?.firstSentAt || !row.locksAt) return { status: "draft" };
  const status = now < row.locksAt ? "open" : "locked";
  return { status, firstSentAt: row.firstSentAt, locksAt: row.locksAt };
}

/** Strict for sends. Drafts may leave title and body empty while the writer is starting. */
function validate(input: Draft, allowEmpty: boolean): { ok: true; draft: Draft } | Refusal {
  const empty = (raw: string) => allowEmpty && raw.trim() === "";
  const title = empty(input.title) ? { ok: true as const, title: "" } : validateTitle(input.title);
  if (!title.ok) return { error: title.error, field: "title", forbidden: title.forbidden };
  const body = empty(input.body) ? { ok: true as const, body: "" } : validateBody(input.body);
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
 * A prompt takes new texts while it is today's, or for 72h after its first submission; a text
 * already sent keeps its prompt. A queued prompt is open only if it is still today's: callers
 * check that (saveDraft directly, sendVersion by spending it).
 */
async function openPrompt(d1: D1Database, promptId: number, sent: boolean, now: Date) {
  const found = await getPrompt(d1, promptId);
  const open = found?.status === "queued" || (found && (sent || found.closesAt > now));
  return open ? found : undefined;
}

// Writes are guarded in SQL by locks_at, so a send racing the lock or another tab can't slip
// past a check made in code. Drafts: last write wins.
const upsertDraft = (d1: D1Database, userId: string, promptId: number, draft: Draft, now: Date) =>
  d1
    .prepare(
      `INSERT INTO text (user_id, prompt_id, title, body, updated_at) VALUES (?1, ?2, ?3, ?4, ?5)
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
  const valid = validate(input, true);
  if (!("ok" in valid)) return valid;
  const row = await findRow(d1, userId, promptId);
  const open = await openPrompt(d1, promptId, Boolean(row?.firstSentAt), now);
  if (!open) return { error: PROMPT_CLOSED };
  if (open.status === "queued") {
    const todays = await getTodaysPrompt(d1, open.language, now);
    if (todays.id !== open.id) return { mismatch: todays };
  }
  const result = await upsertDraft(d1, userId, promptId, valid.draft, now).run();
  if (result.meta.changes === 0) return { error: LOCKED };
  return { saved: { textId: (await findRow(d1, userId, promptId))!.id } };
}

/**
 * Freezes the title and body as the next version. The first one is the submission: on today's
 * queued prompt it spends the prompt, and it starts the text's 24h window. Sending the same
 * title and body as the latest version (a double click) returns that version.
 */
export async function sendVersion(
  d1: D1Database,
  userId: string,
  promptId: number,
  input: Draft,
  now: Date,
): Promise<SendResult> {
  const valid = validate(input, false);
  if (!("ok" in valid)) return valid;
  const { title, body } = valid.draft;
  const row = await findRow(d1, userId, promptId);
  let target = await openPrompt(d1, promptId, Boolean(row?.firstSentAt), now);
  if (!target) return { error: PROMPT_CLOSED };
  if (target.status === "queued") {
    const spend = await spendTodaysPrompt(d1, target.language, now, promptId);
    if ("mismatch" in spend) return spend;
    target = spend.spent;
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
         WHERE id = ${textId} AND first_sent_at IS NULL`,
      )
      .bind(userId, promptId, ms, ms + LOCKS_AFTER_MS),
  ]);
  const [frozen] = inserted.results;
  if (frozen) return { sent: frozen };
  // Nothing frozen: a repeat of the latest version, a locked text, or the version cap.
  const latest = await drizzle(d1)
    .select({
      textId: textVersion.textId,
      number: textVersion.number,
      title: textVersion.title,
      body: textVersion.body,
    })
    .from(textVersion)
    .innerJoin(userText, eq(userText.id, textVersion.textId))
    .where(and(eq(userText.userId, userId), eq(userText.promptId, promptId)))
    .orderBy(desc(textVersion.number))
    .get();
  if (latest?.title === title && latest.body === body) {
    return { sent: { textId: latest.textId, number: latest.number } };
  }
  return { error: (latest?.number ?? 0) >= MAX_VERSIONS ? TOO_MANY : LOCKED };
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
    .where(and(eq(userText.userId, userId), match))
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
  return { id, prompt: textPrompt, title, body, state: stateOf(row, now), versions };
}

/** The user's texts, newest activity first. */
export async function listMyTexts(d1: D1Database, userId: string, now: Date): Promise<TextSummary[]> {
  const rows = await drizzle(d1)
    .select({
      id: userText.id,
      title: userText.title,
      theme: prompt.theme,
      firstSentAt: userText.firstSentAt,
      locksAt: userText.locksAt,
      versionCount: sql<number>`(SELECT count(*) FROM text_version WHERE text_id = ${userText.id})`,
    })
    .from(userText)
    .innerJoin(prompt, eq(prompt.id, userText.promptId))
    .where(eq(userText.userId, userId))
    .orderBy(desc(userText.updatedAt), desc(userText.id))
    .all();
  return rows.map(({ firstSentAt, locksAt, ...summary }) => ({
    ...summary,
    state: stateOf({ firstSentAt, locksAt }, now),
  }));
}
