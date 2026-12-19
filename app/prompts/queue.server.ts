import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { prompt } from "~/db/schema";
import type { PromptContent } from "~/domain/prompt";

type Base = PromptContent & { id: number; source: "generated" | "reserve" };
export type QueuedPrompt = Base & { status: "queued" };
/** Spent for `day`: accepts new texts from its first submission until `closesAt`. */
export type SpentPrompt = Base & {
  status: "spent";
  day: string;
  firstSubmissionAt: Date;
  closesAt: Date;
};
export type Prompt = QueuedPrompt | SpentPrompt;

const OPEN_FOR_MS = 72 * 60 * 60 * 1000;

const dayFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** The day turns at 00:00 in São Paulo for everyone. YYYY-MM-DD. */
export const saoPauloDay = (now: Date): string => dayFormat.format(now);

type Row = typeof prompt.$inferSelect;

function toPrompt(row: Row): Prompt {
  const base: Base = {
    id: row.id,
    source: row.source,
    theme: row.theme,
    checks: row.checks,
    freeConstraints: row.freeConstraints,
  };
  // The prompt_state CHECK constraint guarantees these are set when spent.
  if (row.status === "queued") return { ...base, status: "queued" };
  return {
    ...base,
    status: "spent",
    day: row.spentDay!,
    firstSubmissionAt: row.firstSubmissionAt!,
    closesAt: row.closesAt!,
  };
}

const spentFor = (db: ReturnType<typeof drizzle>, day: string) =>
  db.select().from(prompt).where(eq(prompt.spentDay, day)).get();

// "generated" sorts before "reserve": the reserve bank is used only when no generated prompt is queued.
const nextQueued = (db: ReturnType<typeof drizzle>) =>
  db
    .select()
    .from(prompt)
    .where(eq(prompt.status, "queued"))
    .orderBy(asc(prompt.source), asc(prompt.id))
    .limit(1)
    .get();

function exhausted(): never {
  console.error(JSON.stringify({ event: "prompt_bank_exhausted" }));
  throw new Error("No queued prompt left, not even in the reserve bank.");
}

/** Today's prompt: the one spent today, else the next queued one. Showing it spends nothing. */
export async function getTodaysPrompt(d1: D1Database, now: Date): Promise<Prompt> {
  const db = drizzle(d1);
  const row = (await spentFor(db, saoPauloDay(now))) ?? (await nextQueued(db));
  return row ? toPrompt(row) : exhausted();
}

/**
 * Call on every submission. The first one of the day spends the next queued prompt; later
 * and concurrent ones get the same prompt. One statement, so D1 applies it atomically, and
 * the unique spent_day backs it up.
 */
export async function spendTodaysPrompt(d1: D1Database, now: Date): Promise<SpentPrompt> {
  const db = drizzle(d1);
  const day = saoPauloDay(now);
  await db.run(sql`
    UPDATE prompt
    SET status = 'spent', spent_day = ${day}, first_submission_at = ${now.getTime()},
        closes_at = ${now.getTime() + OPEN_FOR_MS}
    WHERE id = (SELECT id FROM prompt WHERE status = 'queued' ORDER BY source, id LIMIT 1)
      AND NOT EXISTS (SELECT 1 FROM prompt WHERE spent_day = ${day})`);
  const row = await spentFor(db, day);
  return row ? (toPrompt(row) as SpentPrompt) : exhausted();
}

/** Prompts still accepting new texts, newest first. */
export async function listOpenPrompts(d1: D1Database, now: Date): Promise<SpentPrompt[]> {
  const rows = await drizzle(d1)
    .select()
    .from(prompt)
    .where(and(eq(prompt.status, "spent"), gt(prompt.closesAt, now)))
    .orderBy(desc(prompt.firstSubmissionAt))
    .all();
  return rows.map((row) => toPrompt(row) as SpentPrompt);
}
