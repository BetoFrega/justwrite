import { and, count, desc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt, promptWaiver, textReport, textReview, textVersion, user, userText } from "~/db/schema";
import type { Language } from "~/domain/language";
import type { Review } from "~/moderation/review";
import { getPrompt, type SpentPrompt } from "~/prompts/queue.server";

const MAX_THEMES = 60;
const MAX_TEXTS = 100;

/** What lets a user read a prompt's public texts: having sent their own, or having given the prompt up. */
export type Access = "sent" | "waived";
/** How the author signs a public text, chosen each time they publish it. */
export type PublishedAs = "name" | "anonymous";
/** pending: reported, still public. hidden: by the AI, until the owner decides. removed: by the owner. */
export type Moderation = "pending" | "hidden" | "removed";
export type PublicTheme = {
  id: number;
  theme: string;
  language: Language;
  firstSubmissionAt: Date;
  count: number;
  access: Access | null;
};
/** author: null when the text is anonymous. */
export type PublicSummary = { id: number; title: string; author: string | null; mine: boolean };
export type Theme = {
  prompt: SpentPrompt;
  count: number;
  /** null: the reader has to write or give up first, and gets no title or author. */
  reading: { access: Access; texts: PublicSummary[] } | null;
};

// prompt.id is spelled out: with no join, drizzle would write a bare "id", which the subqueries take as theirs.
const accessOf = (userId: string) => sql<Access | null>`CASE
  WHEN EXISTS (SELECT 1 FROM text t WHERE t.user_id = ${userId} AND t.prompt_id = prompt.id
    AND t.first_sent_at IS NOT NULL) THEN 'sent'
  WHEN EXISTS (SELECT 1 FROM prompt_waiver w WHERE w.user_id = ${userId} AND w.prompt_id = prompt.id) THEN 'waived'
END`;

// What others may read: public, and neither hidden nor removed.
const visible = and(isNotNull(userText.publishedAt), or(isNull(userText.moderation), eq(userText.moderation, "pending")));
const VISIBLE = "published_at IS NOT NULL AND (moderation IS NULL OR moderation = 'pending')";

// The latest version of a text that met every constraint, null when none did: the code's checks all
// passed, and one of its roasts found all the free constraints met. Only such a version is public.
const PUBLIC_VERSION = `(SELECT max(v.number) FROM text_version v WHERE v.text_id = text.id
  AND NOT EXISTS (SELECT 1 FROM json_each(v.checks) c WHERE NOT json_extract(c.value, '$.passed'))
  AND EXISTS (SELECT 1 FROM roast r WHERE r.text_version_id = v.id AND r.status = 'done'
    AND NOT EXISTS (SELECT 1 FROM json_each(r.result, '$.restricoes') c WHERE NOT json_extract(c.value, '$.cumprida'))))`;

export async function hasWaived(d1: D1Database, userId: string, promptId: number): Promise<boolean> {
  const row = await drizzle(d1)
    .select({ promptId: promptWaiver.promptId })
    .from(promptWaiver)
    .where(and(eq(promptWaiver.userId, userId), eq(promptWaiver.promptId, promptId)))
    .get();
  return row !== undefined;
}

export async function countPublic(d1: D1Database, promptId: number): Promise<number> {
  const row = await drizzle(d1)
    .select({ n: count() })
    .from(userText)
    .where(and(eq(userText.promptId, promptId), visible))
    .get();
  return row!.n;
}

/**
 * Gives the prompt up, for good, to read what others published. Does nothing for who already sent a
 * text, or while there is nothing to read. One statement, so it can't land beside a send.
 */
export async function waivePrompt(d1: D1Database, userId: string, promptId: number, now: Date): Promise<void> {
  await d1
    .prepare(
      `INSERT INTO prompt_waiver (user_id, prompt_id, created_at)
       SELECT ?1, ?2, ?3
       WHERE EXISTS (SELECT 1 FROM text WHERE prompt_id = ?2 AND ${VISIBLE})
         AND NOT EXISTS (SELECT 1 FROM text WHERE user_id = ?1 AND prompt_id = ?2 AND first_sent_at IS NOT NULL)
       ON CONFLICT DO NOTHING`,
    )
    .bind(userId, promptId, now.getTime())
    .run();
}

/** The version of a text others would read; null when none met every constraint. */
export async function publicVersion(d1: D1Database, textId: number): Promise<number | null> {
  const row = await d1.prepare(`SELECT ${PUBLIC_VERSION} AS n FROM text WHERE id = ?1`).bind(textId).first<{ n: number | null }>();
  return row?.n ?? null;
}

/**
 * Shares the user's own text, signed or not, or takes it back (null); false when they have no such
 * text or, to share it, no version of it met every constraint.
 */
export async function setPublished(
  d1: D1Database,
  userId: string,
  textId: number,
  as: PublishedAs | null,
  now: Date,
): Promise<boolean> {
  const result = await drizzle(d1)
    .update(userText)
    .set({ publishedAs: as, publishedAt: as && sql`coalesce(${userText.publishedAt}, ${now.getTime()})` })
    .where(and(eq(userText.id, textId), eq(userText.userId, userId), as ? sql.raw(`${PUBLIC_VERSION} IS NOT NULL`) : undefined))
    .run();
  return result.meta.changes > 0;
}

/** Themes in a language that have public texts, newest first. */
export function listPublicThemes(d1: D1Database, userId: string, language: Language): Promise<PublicTheme[]> {
  return drizzle(d1)
    .select({
      id: prompt.id,
      theme: prompt.theme,
      language: prompt.language,
      // A prompt with texts was spent, so it has a first submission.
      firstSubmissionAt: sql<Date>`${prompt.firstSubmissionAt}`.mapWith(prompt.firstSubmissionAt),
      count: count(),
      access: accessOf(userId),
    })
    .from(prompt)
    .innerJoin(userText, and(eq(userText.promptId, prompt.id), visible))
    .where(eq(prompt.language, language))
    .groupBy(prompt.id)
    .orderBy(desc(prompt.firstSubmissionAt))
    .limit(MAX_THEMES)
    .all();
}

// The name of an anonymous author never leaves the database.
const shownAuthor = sql<string | null>`CASE ${userText.publishedAs} WHEN 'name' THEN ${user.name} END`;

const shownVersion = and(eq(textVersion.textId, userText.id), sql`${textVersion.number} = ${sql.raw(PUBLIC_VERSION)}`);

/** A theme and, for who may read them, its public texts. A queued prompt is undefined: its theme is still a secret. */
export async function getTheme(d1: D1Database, userId: string, promptId: number): Promise<Theme | undefined> {
  const found = await getPrompt(d1, promptId);
  if (found?.status !== "spent") return undefined;
  const db = drizzle(d1);
  const { access } = (await db.select({ access: accessOf(userId) }).from(prompt).where(eq(prompt.id, promptId)).get())!;
  const total = await countPublic(d1, promptId);
  if (!access) return { prompt: found, count: total, reading: null };
  const rows = await db
    .select({ id: userText.id, title: textVersion.title, author: shownAuthor, authorId: user.id })
    .from(userText)
    .innerJoin(textVersion, shownVersion)
    .innerJoin(user, eq(user.id, userText.userId))
    .where(and(eq(userText.promptId, promptId), visible))
    .orderBy(desc(userText.publishedAt), desc(userText.id))
    .limit(MAX_TEXTS)
    .all();
  const texts = rows.map(({ authorId, ...text }) => ({ ...text, mine: authorId === userId }));
  return { prompt: found, count: total, reading: { access, texts } };
}

/** The version others read of one public text of a prompt. Callers check the reader's access first. */
export async function getPublicText(d1: D1Database, userId: string, promptId: number, textId: number) {
  const row = await drizzle(d1)
    .select({ title: textVersion.title, body: textVersion.body, author: shownAuthor, authorId: user.id })
    .from(userText)
    .innerJoin(textVersion, shownVersion)
    .innerJoin(user, eq(user.id, userText.userId))
    .where(and(eq(userText.id, textId), eq(userText.promptId, promptId), visible))
    .get();
  if (!row) return undefined;
  const { authorId, ...text } = row;
  return { ...text, mine: authorId === userId };
}

/**
 * Records a reader's report of the version they read and puts the text on the owner's list, unless the
 * owner already kept that version. The text stays public. Returns the version, or undefined for the
 * reader's own text or one they can't see. Callers check the reader's access first.
 */
export async function reportText(
  d1: D1Database,
  userId: string,
  ref: { promptId: number; textId: number },
  reason: string,
  now: Date,
): Promise<number | undefined> {
  const target = `text.id = ?1 AND text.prompt_id = ?2 AND text.user_id <> ?3 AND ${VISIBLE}`;
  const [found] = await d1.batch<{ version: number }>([
    d1.prepare(`SELECT ${PUBLIC_VERSION} AS version FROM text WHERE ${target}`).bind(ref.textId, ref.promptId, userId),
    d1
      .prepare(
        `INSERT INTO text_report (text_id, user_id, version, reason, created_at)
         SELECT text.id, ?3, ${PUBLIC_VERSION}, ?4, ?5 FROM text WHERE ${target} ON CONFLICT DO NOTHING`,
      )
      .bind(ref.textId, ref.promptId, userId, reason, now.getTime()),
    d1
      .prepare(`UPDATE text SET moderation = 'pending' WHERE ${target} AND ${PUBLIC_VERSION} > coalesce(kept_version, 0)`)
      .bind(ref.textId, ref.promptId, userId),
  ]);
  return found.results[0]?.version;
}

export type ReportedText = {
  id: number;
  theme: string;
  language: Language;
  title: string;
  body: string;
  version: number;
  moderation: Moderation;
  /** The AI's reading of this version; undefined when there is none or it did not finish. */
  review?: Review;
  reports: Array<{ version: number; reason: string; createdAt: Date }>;
};

/** For the owner: reported texts with every report on them, those waiting for a decision first. */
export async function listReported(d1: D1Database): Promise<ReportedText[]> {
  const db = drizzle(d1);
  const texts = await db
    .select({
      id: userText.id,
      theme: prompt.theme,
      language: prompt.language,
      title: textVersion.title,
      body: textVersion.body,
      version: textVersion.number,
      moderation: sql<Moderation>`${userText.moderation}`,
      verdict: textReview.verdict,
      category: textReview.category,
      quote: textReview.quote,
    })
    .from(userText)
    .innerJoin(textVersion, shownVersion)
    .innerJoin(prompt, eq(prompt.id, userText.promptId))
    .leftJoin(textReview, and(eq(textReview.textId, userText.id), eq(textReview.version, textVersion.number)))
    .where(isNotNull(userText.moderation))
    .orderBy(sql`${userText.moderation} = 'removed'`, desc(userText.id))
    .limit(MAX_TEXTS)
    .all();
  const reports = await db
    .select({
      textId: textReport.textId,
      version: textReport.version,
      reason: textReport.reason,
      createdAt: textReport.createdAt,
    })
    .from(textReport)
    .innerJoin(userText, and(eq(userText.id, textReport.textId), isNotNull(userText.moderation)))
    .orderBy(desc(textReport.createdAt))
    .all();
  return texts.map(({ verdict, category, quote, ...text }) => ({
    ...text,
    ...(verdict && { review: { verdict, category: category!, quote: quote! } }),
    reports: reports.filter((r) => r.textId === text.id).map(({ textId, ...report }) => report),
  }));
}

export async function countPending(d1: D1Database): Promise<number> {
  const row = await drizzle(d1).select({ n: count() }).from(userText).where(or(eq(userText.moderation, "pending"), eq(userText.moderation, "hidden"))).get();
  return row!.n;
}

/** The owner's decision on a reported text: keep the version they read, public again if it was hidden, or remove the text. */
export async function moderateText(
  d1: D1Database,
  textId: number,
  decision: { keep: number } | "remove",
): Promise<boolean> {
  const result = await drizzle(d1)
    .update(userText)
    .set(decision === "remove" ? { moderation: "removed" } : { moderation: null, keptVersion: decision.keep })
    .where(and(eq(userText.id, textId), isNotNull(userText.moderation)))
    .run();
  return result.meta.changes > 0;
}
