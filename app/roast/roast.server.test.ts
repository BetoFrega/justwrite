import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { settleCredits } from "~/credits/credits.server";
import { startPlatform } from "~/testing/platform";
import { sendVersion } from "~/texts/texts.server";
import { gemmaOnWorkersAi, type RoastModel } from "./gemma";
import { OPUS_ROAST_TIMEOUT_MS, opusRoast } from "./opus";
import { CANARY, roastSchema } from "./roast";
import { listRoasts, runRoast, TRY_AGAIN } from "./roast.server";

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
  await db.batch([
    db.prepare("DELETE FROM credit_entry"),
    db.prepare("DELETE FROM text"),
    db.prepare("DELETE FROM prompt"),
  ]);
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
  runRoast(db, model, "free", userId, { textId, versionNumber }, now);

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
  expect(await listRoasts(db, "ana", textId, at(1))).toMatchObject({ roasts: [], freeLeft: 0 });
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
  expect(await listRoasts(db, "ana", textId, later(119_000))).toMatchObject({ roasts: [], freeLeft: 0 });
  expect(await listRoasts(db, "ana", textId, later(121_000))).toMatchObject({ roasts: [], freeLeft: 3 });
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
  expect(await listRoasts(db, "ana", textId, at(2))).toMatchObject({ roasts: [], freeLeft: 3 });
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
  expect(await listRoasts(db, "bia", textId, at(1))).toMatchObject({ roasts: [], freeLeft: 3 });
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

const paid = (model: RoastModel, now = at(1), userId = "ana") =>
  runRoast(db, model, "paid", userId, { textId, versionNumber: 1 }, now);
/** Credits outside the signup rules: a bonus row under a made-up GitHub id. */
const give = (userId: string, credits: number) =>
  db
    .prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, github_account_id, bonus_month, created_at)
       VALUES (?1, ?2, 'bonus', ?1 || '-' || hex(randomblob(8)), '2026-12', 0)`,
    )
    .bind(userId, credits)
    .run();
const ledger = async (userId: string) =>
  (
    await db
      .prepare("SELECT reason, delta FROM credit_entry WHERE user_id = ?1 AND reason != 'bonus' ORDER BY id")
      .bind(userId)
      .all()
  ).results;

test("a double click spends one credit for one Opus roast; only the author's text", async () => {
  await give("ana", 1);
  await give("bia", 1);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const slow: RoastModel = async () => (await gate, ANSWER);
  const racing = [paid(slow), paid(slow), paid(slow)];
  setTimeout(release, 50);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const outcomes = await Promise.all(racing);
  log.mockRestore();

  expect(outcomes.filter((o) => o && "roasted" in o)).toHaveLength(1);
  expect(outcomes.filter((o) => o && "error" in o)).toEqual(
    Array(2).fill({ error: "Você não tem créditos para o roast com Opus." }),
  );
  expect(await ledger("ana")).toEqual([{ reason: "roast", delta: -1 }]);
  expect(await settleCredits(db, "ana", at(1))).toBe(0);
  expect(await listRoasts(db, "ana", textId, at(1))).toMatchObject({ paidLeft: 4, roasts: [{ tier: "paid" }] });
  expect(await paid(slow, at(1), "bia")).toBeUndefined();
  expect(await settleCredits(db, "bia", at(1))).toBe(1);
});

test("a failed or rejected Opus call refunds the credit, twice per 24h; five paid attempts per text", async () => {
  await give("ana", 1);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const down: RoastModel = async () => {
    throw new Error("roast: stop_reason max_tokens");
  };
  const rejected = answering(ANSWER.replace('"nivel":"infantil"', '"nivel":"genio"'));
  const debit = { reason: "roast", delta: -1 };
  const refund = { reason: "refund", delta: 1 };
  const outcomes = [];
  for (const model of [down, rejected, rejected, rejected]) outcomes.push(await paid(model));

  expect(outcomes).toEqual([...Array(3).fill({ error: TRY_AGAIN }), { error: "Você não tem créditos para o roast com Opus." }]);
  expect(await ledger("ana")).toEqual([debit, refund, debit, refund, debit]);
  // A day later the cap has room again, but the third failure stays spent.
  await db.prepare("UPDATE text SET locks_at = ?1").bind(at(48).getTime()).run();
  await give("ana", 1);
  expect([await paid(rejected, at(26)), await paid(rejected, at(26)), await paid(rejected, at(26))]).toEqual([
    { error: TRY_AGAIN },
    { error: TRY_AGAIN },
    { error: "Este texto já teve todos os roasts com Opus possíveis." },
  ]);
  expect(await settleCredits(db, "ana", at(30))).toBe(1);
  const spent = await db
    .prepare(
      `SELECT created_at AS at FROM roast r WHERE r.tier = 'paid'
         AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.roast_id = r.id AND e.reason = 'refund')`,
    )
    .all();
  expect(spent.results).toEqual([{ at: at(1).getTime() }]);
  expect(log.mock.calls.join("\n")).not.toContain("chave");
  log.mockRestore();
});

test("three failures settled together still get two refunds", async () => {
  const failed = await db
    .prepare(
      `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3)
       INSERT INTO roast (text_version_id, model, tier, status, created_at)
       SELECT v.id, 'm', 'paid', 'failed', ?2 FROM n, text_version v WHERE v.text_id = ?1 RETURNING id`,
    )
    .bind(textId, at(1).getTime())
    .all<{ id: number }>();
  const debit = db.prepare(
    `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at) VALUES ('ana', -1, 'roast', ?1, 0)`,
  );
  await db.batch(failed.results.map(({ id }) => debit.bind(id)));

  const balances = [];
  for (let i = 0; i < 4; i++) balances.push(await settleCredits(db, "ana", at(1)));
  expect(balances).toEqual([-2, -1, -1, -1]);
});

test("an Opus answer over a count cap is cut to it, so the credit buys a roast", async () => {
  await give("ana", 1);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const seven = JSON.parse(ANSWER);
  seven.sugestoes = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ texto: `Sugestão ${n}.`, trecho: "" }));

  const outcome = await paid(answering(JSON.stringify(seven)));
  expect(outcome && "roasted" in outcome && outcome.roasted.roast.sugestoes.map((s) => s.texto)).toEqual(
    [1, 2, 3, 4, 5, 6].map((n) => `Sugestão ${n}.`),
  );
  expect(JSON.parse(log.mock.calls.at(-1)![0])).toMatchObject({ event: "roast_done", clamped: true });
  expect(await settleCredits(db, "ana", at(1))).toBe(0);
  log.mockRestore();
});

test("a roast the text causes spends the credit: Opus refusing it, or a leaked prompt", async () => {
  await give("ana", 3);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const refusing = opusRoast({
    run: async () => ({ content: [], stop_reason: "refusal", usage: {} }),
  } as unknown as Ai);
  const leaked = answering(ANSWER.replace("Boa tentativa.", `Boa tentativa. ${CANARY}`));
  const outcomes = [];
  for (const model of [refusing, leaked, refusing, refusing]) outcomes.push(await paid(model));

  expect(outcomes).toEqual([
    ...Array(3).fill({ error: "O Opus recusou este texto, e o crédito foi gasto." }),
    { error: "Você não tem créditos para o roast com Opus." },
  ]);
  expect(await settleCredits(db, "ana", at(2))).toBe(0);
  expect(await ledger("ana")).toEqual(Array(3).fill({ reason: "roast", delta: -1 }));
  log.mockRestore();
});

test("a hundred paid roasts per São Paulo day across all users, then Opus waits for tomorrow", async () => {
  await give("ana", 2);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { promptId } = (await db
    .prepare("SELECT prompt_id AS promptId FROM text WHERE id = ?1")
    .bind(textId)
    .first<{ promptId: number }>())!;
  await sendVersion(db, "bia", promptId, { title: "Outro", body: "Um texto de outra pessoa." }, T0);
  const others = (createdAt: Date, count: number) =>
    db
      .prepare(
        `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < ?2)
         INSERT INTO roast (text_version_id, model, tier, status, created_at)
         SELECT v.id, 'm', 'paid', 'failed', ?1 FROM n, text_version v JOIN text t ON t.id = v.text_id
         WHERE t.user_id = 'bia'`,
      )
      .bind(createdAt.getTime(), count)
      .run();
  // 02:59 UTC is still yesterday in São Paulo: those do not count today.
  await others(new Date("2026-12-21T02:59:59Z"), 100);
  expect(await paid(answering(ANSWER))).toMatchObject({ roasted: { roast: { nivel: "infantil" } } });
  await others(T0, 99);
  const model = vi.fn(answering(ANSWER));

  expect(await paid(model)).toEqual({ error: "O roast com Opus chegou ao limite de hoje. Tente de novo amanhã." });
  expect(model).not.toHaveBeenCalled();
  expect(await settleCredits(db, "ana", at(1))).toBe(1);
  log.mockRestore();
});

test("a paid roast pending past two minutes is refunded once, and its late answer is discarded", async () => {
  await give("ana", 1);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const balances: number[] = [];
  // Another request settles the ledger while this call still runs.
  const slow: RoastModel = async () => {
    balances.push(await settleCredits(db, "ana", new Date(at(1).getTime() + 119_000)));
    balances.push(await settleCredits(db, "ana", new Date(at(1).getTime() + 121_000)));
    return ANSWER;
  };

  expect(await paid(slow)).toEqual({ error: TRY_AGAIN });
  expect(balances).toEqual([0, 1]);
  expect(await settleCredits(db, "ana", at(2))).toBe(1);
  expect(await ledger("ana")).toEqual([
    { reason: "roast", delta: -1 },
    { reason: "refund", delta: 1 },
  ]);
  expect(await listRoasts(db, "ana", textId, at(2))).toMatchObject({ roasts: [] });
  log.mockRestore();
});

test("Opus gets the roast prompt with a schema it accepts, low effort and a 4,000-token bound", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const calls: unknown[][] = [];
  const ai = {
    run: async (...args: unknown[]) => (
      calls.push(args),
      { content: [{ type: "text", text: ANSWER }], stop_reason: "end_turn", usage: {} }
    ),
  } as unknown as Ai;
  const schema = roastSchema(1);

  expect(await opusRoast(ai)({ system: "S", user: "U", schema, maxTokens: 1500 })).toBe(ANSWER);
  const [model, body, options] = calls[0] as [string, { max_tokens: number; output_config: object }, object];
  expect([model, body.max_tokens]).toEqual(["anthropic/claude-opus-5.5", 4000]);
  // The writer's text stays out of the gateway's logs.
  expect(options).toEqual({ gateway: { id: "default", collectLog: false }, signal: expect.any(AbortSignal) });
  const sent = JSON.stringify(body.output_config);
  expect(body.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
  expect(sent).toContain('"enum":["infantil","intermediario","avancado","profissional"]');
  expect(sent).not.toMatch(/minLength|maxLength|minItems|maxItems/);
  const { content } = (body as unknown as { messages: [{ content: string }] }).messages[0];
  expect(content).toMatch(/^U\n\nLimites exatos do JSON:\n- comentario: até 600 caracteres\n/);
  expect(content).toContain("\n- restricoes: exatamente 1 itens\n- restricoes[].motivo: até 200 caracteres\n");
  expect(content).toContain("\n- sugestoes: de 3 a 6 itens\n");
  expect(JSON.stringify(schema)).toMatch(/maxLength/);
  log.mockRestore();
});

test("an Opus call still open after 60 seconds is aborted and fails", async () => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  let signal!: AbortSignal;
  const hanging = {
    run: (_model: string, _body: object, options: { signal: AbortSignal }) => (
      (signal = options.signal), new Promise(() => {})
    ),
  } as unknown as Ai;
  const call = opusRoast(hanging)({ system: "S", user: "U", schema: roastSchema(1), maxTokens: 1500 });
  const failed = expect(call).rejects.toThrow("roast: timed out");

  await vi.advanceTimersByTimeAsync(OPUS_ROAST_TIMEOUT_MS - 1);
  expect(signal.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(1);
  await failed;
  expect(signal.aborted).toBe(true);
  vi.useRealTimers();
});

test("Opus takes texts up to 6,000 code points, refused above before any debit", async () => {
  await give("ana", 2);
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const model = vi.fn(answering(ANSWER));
  const { promptId } = (await db
    .prepare("SELECT prompt_id AS promptId FROM text WHERE id = ?1")
    .bind(textId)
    .first<{ promptId: number }>())!;
  // Emoji are two UTF-16 units each: the cap counts code points.
  for (const body of ["😀".repeat(6_000), "😀".repeat(6_001)]) {
    await sendVersion(db, "ana", promptId, { title: "Bolso", body }, at(1));
  }
  const opus = (versionNumber: number) => runRoast(db, model, "paid", "ana", { textId, versionNumber }, at(1));

  expect(await opus(3)).toEqual({ error: "O roast com Opus aceita textos de até 6.000 caracteres." });
  expect(model).not.toHaveBeenCalled();
  expect(await settleCredits(db, "ana", at(1))).toBe(2);
  expect(await opus(2)).toMatchObject({ roasted: { roast: { nivel: "infantil" } } });
  expect(await settleCredits(db, "ana", at(1))).toBe(1);
  log.mockRestore();
});

test("a failed paid roast with no debit is not refunded", async () => {
  await db
    .prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, created_at)
       SELECT id, 'm', 'paid', 'failed', 0 FROM text_version WHERE text_id = ?1`,
    )
    .bind(textId)
    .run();

  expect(await settleCredits(db, "ana", at(1))).toBe(0);
});
