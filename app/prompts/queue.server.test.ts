import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { parsePromptContent } from "~/domain/prompt";
import { startPlatform } from "~/testing/platform";
import { getTodaysPrompt, listOpenPrompts, spendTodaysPrompt } from "./queue.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;
let reserveRows: Array<{ theme: string; checks: string; free_constraints: string }>;

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
  reserveRows = (await db.prepare("SELECT * FROM prompt WHERE source = 'reserve'").all<never>())
    .results;
});
afterAll(() => proxy?.dispose());

const CHECKS = JSON.stringify([{ kind: "word_range", min: 100, max: 200 }]);
async function insert(theme: string, source: "generated" | "reserve") {
  await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
       VALUES (?, ?, '[]', ?, 'queued', 0)`,
    )
    .bind(theme, CHECKS, source)
    .run();
}

beforeEach(async () => {
  await db.prepare("DELETE FROM prompt").run();
  await insert("reserva", "reserve");
  await insert("primeiro", "generated");
  await insert("segundo", "generated");
});

const spentCount = async () =>
  (await db.prepare("SELECT count(*) AS n FROM prompt WHERE status = 'spent'").first<{ n: number }>())!
    .n;
const HOUR = 60 * 60 * 1000;

test("every seeded reserve prompt passes the same validation as generated ones", () => {
  expect(reserveRows).toHaveLength(5);
  for (const row of reserveRows) {
    const content = {
      theme: row.theme,
      checks: JSON.parse(row.checks),
      freeConstraints: JSON.parse(row.free_constraints),
    };
    expect(parsePromptContent(content)).toEqual({ ok: true, content });
  }
});

test("showing today's prompt spends nothing, so an idle day carries it over", async () => {
  const monday = await getTodaysPrompt(db, new Date("2026-12-21T12:00:00Z"));
  const wednesday = await getTodaysPrompt(db, new Date("2026-12-23T12:00:00Z"));

  expect(monday).toMatchObject({ theme: "primeiro", status: "queued", source: "generated" });
  expect(wednesday.id).toBe(monday.id);
  expect(await spentCount()).toBe(0);
});

test("the first submission spends the prompt for the whole São Paulo day", async () => {
  const first = new Date("2026-12-21T12:00:00Z");
  const spent = await spendTodaysPrompt(db, first);
  const later = await spendTodaysPrompt(db, new Date("2026-12-22T02:59:59Z"));

  expect(spent).toMatchObject({
    theme: "primeiro",
    status: "spent",
    day: "2026-12-21",
    firstSubmissionAt: first,
    closesAt: new Date("2026-12-24T12:00:00Z"),
  });
  expect(later).toEqual(spent);
  expect(await getTodaysPrompt(db, first)).toEqual(spent);
});

test("concurrent first submissions spend a single prompt", async () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const [a, b] = await Promise.all([spendTodaysPrompt(db, now), spendTodaysPrompt(db, now)]);

  expect(a.id).toBe(b.id);
  expect(await spentCount()).toBe(1);
});

test("the day turns at 03:00 UTC, while UTC already shows the next date at 00:00", async () => {
  // 2026-12-22T01:00Z is still the 21st in São Paulo (UTC-3).
  const late = await spendTodaysPrompt(db, new Date("2026-12-22T01:00:00Z"));
  const midnight = await spendTodaysPrompt(db, new Date("2026-12-22T03:00:00Z"));

  expect([late.day, late.theme]).toEqual(["2026-12-21", "primeiro"]);
  expect([midnight.day, midnight.theme]).toEqual(["2026-12-22", "segundo"]);
});

test("the reserve bank is spent only once no generated prompt is queued", async () => {
  await spendTodaysPrompt(db, new Date("2026-12-21T12:00:00Z"));
  await spendTodaysPrompt(db, new Date("2026-12-22T12:00:00Z"));
  const third = await spendTodaysPrompt(db, new Date("2026-12-23T12:00:00Z"));

  expect([third.theme, third.source]).toEqual(["reserva", "reserve"]);
  await expect(getTodaysPrompt(db, new Date("2026-12-24T12:00:00Z"))).rejects.toThrow(
    "No queued prompt left",
  );
});

test("open prompts are the ones within 72h of their first submission, newest first", async () => {
  const start = new Date("2026-12-21T12:00:00Z").getTime();
  await spendTodaysPrompt(db, new Date(start));
  await spendTodaysPrompt(db, new Date(start + 24 * HOUR));
  const themes = async (ms: number) =>
    (await listOpenPrompts(db, new Date(ms))).map((p) => p.theme);

  expect(await themes(start + 72 * HOUR - 1)).toEqual(["segundo", "primeiro"]);
  expect(await themes(start + 72 * HOUR)).toEqual(["segundo"]);
});
