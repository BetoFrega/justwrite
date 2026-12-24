import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { parsePromptContent } from "~/domain/prompt";
import { startPlatform } from "~/testing/platform";
import { getTodaysPrompt, listOpenPrompts } from "./queue.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;
let reserveRows: Array<{ language: string; theme: string; checks: string; free_constraints: string }>;

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
  reserveRows = (await db.prepare("SELECT * FROM prompt WHERE source = 'reserve'").all<never>())
    .results;
});
afterAll(() => proxy?.dispose());

const CHECKS = JSON.stringify([{ kind: "word_range", min: 100, max: 200 }]);
const FREE = JSON.stringify(["Em primeira pessoa.", "No presente.", "Sem diálogo.", "Com um cheiro."]);
async function insert(theme: string, source: "generated" | "reserve", checks = CHECKS, language = "pt-BR") {
  await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, language, status, created_at)
       VALUES (?, ?, ?, ?, ?, 'queued', 0)`,
    )
    .bind(theme, checks, FREE, source, language)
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
const spend = (now: Date) => getTodaysPrompt(db, "pt-BR", now);

test("every seeded reserve prompt passes the same validation as generated ones", () => {
  const inLanguage = (language: string) => reserveRows.filter((row) => row.language === language);
  expect([inLanguage("pt-BR").length, inLanguage("en").length]).toEqual([5, 5]);
  for (const row of reserveRows) {
    const content = {
      theme: row.theme,
      checks: JSON.parse(row.checks),
      freeConstraints: JSON.parse(row.free_constraints),
    };
    expect(parsePromptContent(content)).toEqual({ ok: true, content });
  }
});

test("each day has its own theme, for the whole São Paulo day, even when nobody sends a text", async () => {
  const first = new Date("2026-12-21T12:00:00Z");
  const monday = await spend(first);

  expect(monday).toMatchObject({
    theme: "primeiro",
    status: "spent",
    day: "2026-12-21",
    firstSubmissionAt: first,
    closesAt: new Date("2026-12-24T12:00:00Z"),
  });
  expect(await spend(new Date("2026-12-22T02:59:59Z"))).toEqual(monday);
  expect(await spend(new Date("2026-12-22T12:00:00Z"))).toMatchObject({ theme: "segundo", day: "2026-12-22" });
});

test("concurrent first looks spend a single prompt", async () => {
  const now = new Date("2026-12-21T12:00:00Z");
  const [a, b] = await Promise.all([spend(now), spend(now)]);

  expect(a.id).toBe(b.id);
  expect(await spentCount()).toBe(1);
});

test("the day turns at 03:00 UTC, while UTC already shows the next date at 00:00", async () => {
  // 2026-12-22T01:00Z is still the 21st in São Paulo (UTC-3).
  const late = await spend(new Date("2026-12-22T01:00:00Z"));
  const midnight = await spend(new Date("2026-12-22T03:00:00Z"));

  expect([late.day, late.theme]).toEqual(["2026-12-21", "primeiro"]);
  expect([midnight.day, midnight.theme]).toEqual(["2026-12-22", "segundo"]);
});

test("a prompt generated during the day waits for the next one", async () => {
  await db.prepare("DELETE FROM prompt WHERE source = 'generated'").run();
  const shown = await spend(new Date("2026-12-21T12:00:00Z"));
  await insert("gerado em segundo plano", "generated");

  expect(shown.theme).toBe("reserva");
  expect((await spend(new Date("2026-12-21T13:00:00Z"))).id).toBe(shown.id);
  expect((await spend(new Date("2026-12-22T13:00:00Z"))).theme).toBe("gerado em segundo plano");
});

test("once the reserve bank runs out, the theme spent longest ago is queued again", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await insert("reserva B", "reserve");
  const themes = [];
  for (let day = 21; day <= 26; day++) {
    themes.push((await spend(new Date(`2026-12-${day}T12:00:00Z`))).theme);
  }

  expect(themes).toEqual(["primeiro", "segundo", "reserva", "reserva B", "reserva", "reserva B"]);
  expect(await spentCount()).toBe(6);
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ event: "prompt_bank_exhausted" });
  log.mockRestore();
});

test("an invalid queued row is logged and skipped, so the queue moves on", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db.prepare("DELETE FROM prompt WHERE source = 'generated'").run();
  const tampered = JSON.stringify([{ kind: "word_range", min: 1, max: 9999 }]);
  await insert("adulterado", "generated", tampered);
  const now = new Date("2026-12-21T12:00:00Z");

  expect((await spend(now)).theme).toBe("reserva");
  expect(JSON.parse(log.mock.calls[0][0])).toMatchObject({ event: "prompt_row_invalid" });
  log.mockRestore();
});

test("open prompts are the ones within 72h of being spent, newest first", async () => {
  const start = new Date("2026-12-21T12:00:00Z").getTime();
  await spend(new Date(start));
  await spend(new Date(start + 24 * HOUR));
  const themes = async (ms: number) =>
    (await listOpenPrompts(db, new Date(ms))).map((p) => p.theme);

  expect(await themes(start + 72 * HOUR - 1)).toEqual(["segundo", "primeiro"]);
  expect(await themes(start + 72 * HOUR)).toEqual(["segundo"]);
});

test("each language spends and recycles its own queue, even on the same day", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await insert("english reserve", "reserve", CHECKS, "en");
  const day21 = new Date("2026-12-21T12:00:00Z");
  const day22 = new Date("2026-12-22T12:00:00Z");
  const english = await getTodaysPrompt(db, "en", day21);

  const portuguese = await spend(day21);
  const recycled = await getTodaysPrompt(db, "en", day22);

  expect(english).toMatchObject({ theme: "english reserve", language: "en" });
  expect(portuguese).toMatchObject({ theme: "primeiro", language: "pt-BR", day: "2026-12-21" });
  expect(await getTodaysPrompt(db, "en", day21)).toMatchObject({ id: english.id, status: "spent" });
  expect(recycled).toMatchObject({ theme: "english reserve", language: "en", day: "2026-12-22" });
  log.mockRestore();
});
