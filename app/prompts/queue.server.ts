import { and, asc, desc, eq, gt, max, or, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt } from "~/db/schema";
import type { Language } from "~/domain/language";
import { parsePromptContent, type PromptContent } from "~/domain/prompt";

type Base = PromptContent & { id: number; language: Language; source: "generated" | "reserve" };
/** closesAt: unknown until the first submission. */
export type QueuedPrompt = Base & { status: "queued"; closesAt: null };
/** Spent for `day`: accepts new texts from its first submission until `closesAt`. */
export type SpentPrompt = Base & {
  status: "spent";
  day: string;
  firstSubmissionAt: Date;
  closesAt: Date;
};
export type Prompt = QueuedPrompt | SpentPrompt;
/** A mismatch means the submitter saw another prompt (it changed since, e.g. at midnight). */
export type SpendResult = { spent: SpentPrompt } | { mismatch: Prompt };

const OPEN_FOR_MS = 72 * 60 * 60 * 1000;

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** The day turns at 00:00 in São Paulo for everyone. YYYY-MM-DD. */
export const saoPauloDay = (now: Date): string => dayFormat.format(now);
/** The instant a São Paulo day (YYYY-MM-DD) starts. Brazil has kept UTC−3 all year since 2019. */
export const saoPauloMidnight = (day: string): number => Date.parse(`${day}T00:00:00-03:00`);

type Row = typeof prompt.$inferSelect;

/** Rows are re-validated on read; an invalid one is logged and skipped, never shown. */
function toPrompt(row: Row): Prompt | undefined {
  const parsed = parsePromptContent(row);
  if (!parsed.ok) {
    console.error(JSON.stringify({ event: "prompt_row_invalid", id: row.id, error: parsed.error }));
    return undefined;
  }
  const base: Base = { id: row.id, language: row.language, source: row.source, ...parsed.content };
  // The prompt_state CHECK constraint guarantees these are set when spent.
  if (row.status === "queued") return { ...base, status: "queued", closesAt: null };
  return {
    ...base,
    status: "spent",
    day: row.spentDay!,
    firstSubmissionAt: row.firstSubmissionAt!,
    closesAt: row.closesAt!,
  };
}

const firstValid = (rows: Row[]) => rows.map(toPrompt).find((p) => p !== undefined);

// One statement, so a concurrent spend can't land between reading today's row and the queue.
// Today's spent prompt first; then queued ones, "generated" before "reserve", so the reserve
// bank is used only when no generated prompt is queued.
const todaysCandidates = (db: ReturnType<typeof drizzle>, language: Language, day: string) =>
  db
    .select()
    .from(prompt)
    .where(and(eq(prompt.language, language), or(eq(prompt.spentDay, day), eq(prompt.status, "queued"))))
    .orderBy(sql`${prompt.spentDay} IS NULL`, asc(prompt.source), asc(prompt.id));

const queued = (db: ReturnType<typeof drizzle>, language: Language) =>
  db
    .select()
    .from(prompt)
    .where(and(eq(prompt.language, language), eq(prompt.status, "queued")))
    .orderBy(asc(prompt.source), asc(prompt.id));

/** Queues the reserve theme spent longest ago again; concurrent calls still add one copy. */
async function recycleReserve(db: ReturnType<typeof drizzle>, language: Language, now: Date): Promise<void> {
  const latestSpendPerTheme = await db
    .select()
    .from(prompt)
    .where(and(eq(prompt.language, language), eq(prompt.source, "reserve"), eq(prompt.status, "spent")))
    .groupBy(prompt.theme)
    .orderBy(max(prompt.firstSubmissionAt));
  const oldest = firstValid(latestSpendPerTheme);
  console.error(JSON.stringify({ event: "prompt_bank_exhausted", language, recycled: oldest?.id ?? null }));
  if (!oldest) throw new Error("No queued prompt left, and no reserve prompt to queue again.");
  const [checks, free] = [JSON.stringify(oldest.checks), JSON.stringify(oldest.freeConstraints)];
  await db.run(sql`
    INSERT INTO prompt (language, theme, checks, free_constraints, source, status, created_at)
    SELECT ${language}, ${oldest.theme}, ${checks}, ${free}, 'reserve', 'queued', ${now.getTime()}
    WHERE NOT EXISTS (SELECT 1 FROM prompt WHERE language = ${language} AND status = 'queued'
      AND theme = ${oldest.theme} AND checks = ${checks} AND free_constraints = ${free})`);
}

/** The next valid queued prompt, generated before reserve; undefined when none is queued. */
export const nextQueued = async (d1: D1Database, language: Language) =>
  firstValid(await queued(drizzle(d1), language));

/**
 * Today's prompt in a language: the one spent today, else the next queued one. Showing it spends nothing.
 * With nothing queued, it queues the reserve prompt spent longest ago again.
 */
export async function getTodaysPrompt(d1: D1Database, language: Language, now: Date): Promise<Prompt> {
  const db = drizzle(d1);
  const day = saoPauloDay(now);
  const todays = firstValid(await todaysCandidates(db, language, day));
  if (todays) return todays;
  await recycleReserve(db, language, now);
  // The recycled copy, an identical one a concurrent call queued first, or what a concurrent
  // first submission just spent it as.
  return firstValid(await todaysCandidates(db, language, day))!;
}

/**
 * Call on every submission, with the prompt id the submitter saw. The first submission of the
 * day spends today's prompt; later and concurrent ones get the same prompt. The UPDATE is one
 * statement, so D1 applies it atomically, and the unique (language, spent_day) backs it up.
 */
export async function spendTodaysPrompt(
  d1: D1Database,
  language: Language,
  now: Date,
  expectedPromptId: number,
): Promise<SpendResult> {
  const day = saoPauloDay(now);
  let todays = await getTodaysPrompt(d1, language, now);
  if (todays.status === "queued" && todays.id === expectedPromptId) {
    await drizzle(d1).run(sql`
      UPDATE prompt
      SET status = 'spent', spent_day = ${day}, first_submission_at = ${now.getTime()},
          closes_at = ${now.getTime() + OPEN_FOR_MS}
      WHERE id = ${todays.id} AND status = 'queued'
        AND NOT EXISTS (SELECT 1 FROM prompt WHERE language = ${language} AND spent_day = ${day})`);
    todays = await getTodaysPrompt(d1, language, now);
  }
  return todays.status === "spent" && todays.id === expectedPromptId
    ? { spent: todays }
    : { mismatch: todays };
}

/** Any prompt by id, queued or spent; undefined when missing or invalid. */
export async function getPrompt(d1: D1Database, id: number): Promise<Prompt | undefined> {
  const row = await drizzle(d1).select().from(prompt).where(eq(prompt.id, id)).get();
  return row && toPrompt(row);
}

/** Prompts still accepting new texts, newest first. */
export async function listOpenPrompts(d1: D1Database, now: Date): Promise<SpentPrompt[]> {
  const rows = await drizzle(d1)
    .select()
    .from(prompt)
    .where(and(eq(prompt.status, "spent"), gt(prompt.closesAt, now)))
    .orderBy(desc(prompt.firstSubmissionAt))
    .all();
  return rows.flatMap((row) => toPrompt(row) ?? []) as SpentPrompt[];
}
