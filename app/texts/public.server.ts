import { and, count, desc, eq, isNotNull, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt, promptWaiver, textVersion, user, userText } from "~/db/schema";
import type { Language } from "~/domain/language";
import { getPrompt, type SpentPrompt } from "~/prompts/queue.server";

const MAX_THEMES = 60;
const MAX_TEXTS = 100;

/** What lets a user read a prompt's public texts: having sent their own, or having given the prompt up. */
export type Access = "sent" | "waived";
export type PublicTheme = {
  id: number;
  theme: string;
  language: Language;
  firstSubmissionAt: Date;
  count: number;
  access: Access | null;
};
export type PublicSummary = { id: number; title: string; author: string; mine: boolean };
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
    .where(and(eq(userText.promptId, promptId), isNotNull(userText.publishedAt)))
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
       WHERE EXISTS (SELECT 1 FROM text WHERE prompt_id = ?2 AND published_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM text WHERE user_id = ?1 AND prompt_id = ?2 AND first_sent_at IS NOT NULL)
       ON CONFLICT DO NOTHING`,
    )
    .bind(userId, promptId, now.getTime())
    .run();
}

/** Shares the user's own sent text, or takes it back; false when they have no such text. */
export async function setPublished(
  d1: D1Database,
  userId: string,
  textId: number,
  published: boolean,
  now: Date,
): Promise<boolean> {
  const result = await drizzle(d1)
    .update(userText)
    .set({ publishedAt: published ? sql`coalesce(${userText.publishedAt}, ${now.getTime()})` : null })
    .where(and(eq(userText.id, textId), eq(userText.userId, userId), isNotNull(userText.firstSentAt)))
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
    .innerJoin(userText, and(eq(userText.promptId, prompt.id), isNotNull(userText.publishedAt)))
    .where(eq(prompt.language, language))
    .groupBy(prompt.id)
    .orderBy(desc(prompt.firstSubmissionAt))
    .limit(MAX_THEMES)
    .all();
}

// Others read the latest version sent, never the draft.
const latestVersion = and(
  eq(textVersion.textId, userText.id),
  sql`${textVersion.number} = (SELECT max(v.number) FROM text_version v WHERE v.text_id = ${userText.id})`,
);

/** A theme and, for who may read them, its public texts. A queued prompt is undefined: its theme is still a secret. */
export async function getTheme(d1: D1Database, userId: string, promptId: number): Promise<Theme | undefined> {
  const found = await getPrompt(d1, promptId);
  if (found?.status !== "spent") return undefined;
  const db = drizzle(d1);
  const { access } = (await db.select({ access: accessOf(userId) }).from(prompt).where(eq(prompt.id, promptId)).get())!;
  const total = await countPublic(d1, promptId);
  if (!access) return { prompt: found, count: total, reading: null };
  const rows = await db
    .select({ id: userText.id, title: textVersion.title, author: user.name, authorId: user.id })
    .from(userText)
    .innerJoin(textVersion, latestVersion)
    .innerJoin(user, eq(user.id, userText.userId))
    .where(and(eq(userText.promptId, promptId), isNotNull(userText.publishedAt)))
    .orderBy(desc(userText.publishedAt), desc(userText.id))
    .limit(MAX_TEXTS)
    .all();
  const texts = rows.map(({ authorId, ...text }) => ({ ...text, mine: authorId === userId }));
  return { prompt: found, count: total, reading: { access, texts } };
}

/** The latest version of one public text of a prompt. Callers check the reader's access first. */
export async function getPublicText(d1: D1Database, promptId: number, textId: number) {
  return drizzle(d1)
    .select({ title: textVersion.title, body: textVersion.body, author: user.name })
    .from(userText)
    .innerJoin(textVersion, latestVersion)
    .innerJoin(user, eq(user.id, userText.userId))
    .where(and(eq(userText.id, textId), eq(userText.promptId, promptId), isNotNull(userText.publishedAt)))
    .get();
}
