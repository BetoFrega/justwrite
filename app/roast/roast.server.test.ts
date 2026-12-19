import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { startPlatform } from "~/testing/platform";
import { sendVersion } from "~/texts/texts.server";
import { gemmaOnWorkersAi, type RoastModel } from "./gemma";
import { listRoasts, runFreeRoast, TRY_AGAIN } from "./roast.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;

const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-12-21T12:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * HOUR);
const SECRET_BODY = "Eu achei uma chave no casaco e guardei.";
const ANSWER = JSON.stringify({
  nivel: "infantil",
  comentario: "Boa tentativa.",
  restricoes: [
    { cumprida: false, motivo: "Primeira pessoa.", trecho: "Eu achei uma chave" },
    ...Array(3).fill({ cumprida: false, motivo: "Falta.", trecho: "" }),
  ],
  sugestoes: [1, 2, 3].map((n) => ({ texto: `Sugestão ${n}.`, trecho: "" })),
  fecho: "Continue!",
});

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
  for (const id of ["ana", "bia"]) {
    await db
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
         VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, 0, 0)`,
      )
      .bind(id)
      .run();
  }
});
afterAll(() => proxy?.dispose());

let textId: number;
beforeEach(async () => {
  await db.batch([db.prepare("DELETE FROM text"), db.prepare("DELETE FROM prompt")]);
  const prompt = await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
       VALUES ('Um objeto num casaco.', '[{"kind":"word_range","min":1,"max":400}]',
               '["Em segunda pessoa.", "No presente.", "Com um diálogo.", "Com um cheiro."]', 'generated', 'queued', 0)`,
    )
    .run();
  const sent = await sendVersion(
    db,
    "ana",
    prompt.meta.last_row_id,
    { title: "Bolso", body: SECRET_BODY },
    T0,
  );
  textId = "sent" in sent ? sent.sent.textId : NaN;
});

const answering =
  (raw: string): RoastModel =>
  async () =>
    raw;
const roast = (model: RoastModel, now = at(1), userId = "ana", versionNumber = 1) =>
  runFreeRoast(db, model, userId, { textId, versionNumber }, now);

test("three free roasts per text, even when requests race", async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow: RoastModel = async () => (await gate, ANSWER);
  const racing = Array.from({ length: 5 }, () => roast(slow));
  setTimeout(release, 50);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const outcomes = await Promise.all(racing);
  log.mockRestore();

  expect(outcomes.filter((o) => o && "roasted" in o)).toHaveLength(3);
  expect(outcomes.filter((o) => o && "error" in o)).toEqual(
    Array(2).fill({ error: "Não há mais roasts grátis para este texto." }),
  );
  expect(await listRoasts(db, "ana", textId, at(1))).toMatchObject({ freeLeft: 0, roasts: { length: 3 } });
});

test("a rejected answer gives the slot back and logs why, never the text; six attempts at most", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const rejected = answering(ANSWER.replace('"nivel":"infantil"', '"nivel":"genio"'));
  const outcomes = [];
  for (let i = 0; i < 7; i++) outcomes.push(await roast(rejected));

  expect(outcomes).toEqual([
    ...Array(6).fill({ error: TRY_AGAIN }),
    { error: "Não há mais roasts grátis para este texto." },
  ]);
  const events = log.mock.calls.map(([line]) => JSON.parse(line));
  expect(events[0]).toEqual({ event: "roast_rejected", roastId: expect.any(Number), reason: "nivel" });
  expect(log.mock.calls.join("\n")).not.toContain("chave");
  expect(await listRoasts(db, "ana", textId, at(1))).toEqual({ roasts: [], freeLeft: 0 });
  log.mockRestore();
});

test("a roast left pending by a dead Worker holds its slot for two minutes, then counts as failed", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const died = at(1);
  const pending = db
    .prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, created_at)
       SELECT id, 'm', 'free', 'pending', ?2 FROM text_version WHERE text_id = ?1`,
    )
    .bind(textId, died.getTime());
  await db.batch([pending, pending, pending]);
  const later = (ms: number) => new Date(died.getTime() + ms);

  expect(await roast(answering(ANSWER), later(119_000))).toEqual({
    error: "Não há mais roasts grátis para este texto.",
  });
  expect(await listRoasts(db, "ana", textId, later(119_000))).toEqual({ roasts: [], freeLeft: 0 });
  expect(await listRoasts(db, "ana", textId, later(121_000))).toEqual({ roasts: [], freeLeft: 3 });
  expect(await roast(answering(ANSWER), later(121_000))).toMatchObject({ roasted: { roast: JSON.parse(ANSWER) } });
  // Three stale attempts and one done: the six-attempt cap now allows two more.
  expect(await listRoasts(db, "ana", textId, later(121_000))).toMatchObject({ freeLeft: 2 });
  log.mockRestore();
});

test("a roast that finishes after its slot went stale is discarded, so done roasts stay at three", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ["Date"] });
  const slow: RoastModel = async () => (vi.advanceTimersByTime(121_000), ANSWER);

  expect(await roast(slow)).toEqual({ error: TRY_AGAIN });
  vi.useRealTimers();
  expect(JSON.parse(log.mock.calls.at(-1)![0])).toEqual({ event: "roast_stale", roastId: expect.any(Number) });
  expect(await listRoasts(db, "ana", textId, at(2))).toEqual({ roasts: [], freeLeft: 3 });
  log.mockRestore();
});

test("only the author's sent versions, and only before the text locks", async () => {
  const model = vi.fn(answering(ANSWER));
  const log = vi.spyOn(console, "log").mockImplementation(() => {});

  expect(await roast(model, at(1), "bia")).toBeUndefined();
  expect(await roast(model, at(1), "ana", 2)).toBeUndefined();
  expect(await roast(model, at(24))).toEqual({
    error: "Este texto já travou: passaram 24h do primeiro envio.",
  });
  expect(model).not.toHaveBeenCalled();
  const done = await roast(model, at(23));
  expect(done).toEqual({ roasted: { id: expect.any(Number), roast: JSON.parse(ANSWER) } });
  expect(await listRoasts(db, "ana", textId, at(1))).toMatchObject({
    freeLeft: 2,
    roasts: [{ versionNumber: 1, roast: JSON.parse(ANSWER) }],
  });
  expect(await listRoasts(db, "bia", textId, at(1))).toEqual({ roasts: [], freeLeft: 3 });
  log.mockRestore();
});

test("Gemma gets the messages, a schema, max_tokens and thinking off; a cut-off answer throws", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const calls: unknown[][] = [];
  const reply = (finish_reason: string) =>
    ({
      run: async (...args: unknown[]) => (
        calls.push(args),
        {
          choices: [{ message: { content: ANSWER }, finish_reason }],
          usage: { prompt_tokens: 900, completion_tokens: 400 },
        }
      ),
    }) as unknown as Ai;
  const request = { system: "S", user: "U", schema: { type: "object" }, maxTokens: 2000 };

  expect(await gemmaOnWorkersAi(reply("stop"))(request)).toBe(ANSWER);
  await expect(gemmaOnWorkersAi(reply("length"))(request)).rejects.toThrow("finish_reason length");
  expect(calls[0]).toEqual([
    "@cf/google/gemma-4-26b-a4b-it",
    {
      messages: [
        { role: "system", content: "S" },
        { role: "user", content: "U" },
      ],
      max_tokens: 2000,
      chat_template_kwargs: { enable_thinking: false },
      response_format: {
        type: "json_schema",
        json_schema: { name: "roast", schema: { type: "object" }, strict: true },
      },
    },
  ]);
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    event: "llm_usage",
    purpose: "roast",
    model: "@cf/google/gemma-4-26b-a4b-it",
    input_tokens: 900,
    output_tokens: 400,
    finish_reason: "stop",
  });
  log.mockRestore();
});
