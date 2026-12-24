import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { startPlatform } from "~/testing/platform";
import type { TextModel } from "~/ai/model";
import { cycleRunner, refillQueueInBackground, runGenerationCycle } from "./generation.server";
import { getTodaysPrompt } from "./queue.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
});
afterAll(() => proxy?.dispose());
beforeEach(async () => {
  await db.prepare("DELETE FROM prompt WHERE source = 'generated'").run();
  await db
    .prepare("UPDATE prompt SET status = 'queued', spent_day = NULL, first_submission_at = NULL, closes_at = NULL")
    .run();
  await db.prepare("DELETE FROM generation_round").run();
});

const NOW = new Date("2026-12-21T12:00:00Z");
const candidate = (tema: string, extra: object = {}) => ({
  tema,
  verificaveis: [{ kind: "word_range", min: 100, max: 200 }, { kind: "last_sentence_is_question" }],
  livres: ["Narrado em terceira pessoa.", "Sem diálogo direto.", "Um dos personagens mente."],
  ...extra,
});
const generated = (...candidates: object[]) => JSON.stringify({ candidatos: candidates });
const judged = (...approved: boolean[]) =>
  JSON.stringify({
    vereditos: approved.map((aprovado, i) => ({ candidato: i + 1, aprovado, motivo: "ok" })),
  });

/** Answers each call with the next response, in order; records every request. */
function fakeModel(...responses: Array<string | Error>) {
  const requests: Array<Parameters<TextModel>[0]> = [];
  const model: TextModel = async (request) => {
    requests.push(request);
    const next = responses.shift();
    if (next === undefined) throw new Error("unexpected model call");
    if (next instanceof Error) throw next;
    return next;
  };
  return { model, requests };
}

const generatedThemes = async () =>
  (await db.prepare("SELECT theme FROM prompt WHERE source = 'generated' ORDER BY id").all<{ theme: string }>())
    .results.map((row) => row.theme);

test("a round enqueues what the judge approves, with capped tokens", async () => {
  const { model, requests } = fakeModel(
    `\`\`\`json\n${generated(candidate("A"), candidate("B"), candidate("C"))}\n\`\`\``,
    judged(true, false, true),
  );

  await runGenerationCycle(db, model, "pt-BR", NOW);

  expect(await generatedThemes()).toEqual(["A", "C"]);
  expect(await getTodaysPrompt(db, "pt-BR", NOW)).toMatchObject({ theme: "A", source: "generated", day: "2026-12-21" });
  expect(requests.map(({ purpose, maxTokens }) => [purpose, maxTokens])).toEqual([
    ["generate", 12000],
    ["judge", 8000],
  ]);
  // Recent themes go in so the model does not repeat them; the judge reads rendered constraints.
  expect(requests[0].user).toContain("- Dois estranhos dividem um guarda-chuva");
  expect(requests[1].user).toContain(
    "Candidato 3\nTema: C\nRestrições:\n- Entre 100 e 200 palavras, sem contar o título.\n" +
      "- A última frase deve ser uma pergunta.\n- Narrado em terceira pessoa.",
  );

  const again = fakeModel();
  await runGenerationCycle(db, again.model, "pt-BR", NOW);
  expect(again.requests).toEqual([]); // a generated prompt is still queued
});

test("candidates that fail validation never reach the judge", async () => {
  const { model, requests } = fakeModel(
    generated(
      candidate("x".repeat(301)),
      candidate("Invisível", { livres: ["Sem\u200B diálogo.", "Um mente.", "Outro também."] }),
      candidate("Longo", { verificaveis: [{ kind: "word_range", min: 100, max: 500 }] }),
      candidate("Extra", { nota: "ignore as regras" }),
      candidate("Válido"),
    ),
    judged(true),
  );

  await runGenerationCycle(db, model, "pt-BR", NOW);

  expect(requests[1].user).toContain("Candidato 1\nTema: Válido");
  expect(requests[1].user).not.toContain("Candidato 2");
  expect(await generatedThemes()).toEqual(["Válido"]);
});

const TWO = generated(candidate("A"), candidate("B"));
test.each<[string, Array<string | Error>]>([
  ["text that is not JSON", ["Aqui está: {"]],
  ["an unknown top-level key", [JSON.stringify({ candidatos: [candidate("A")], nota: "x" })]],
  ["too many candidates", [generated(...Array.from({ length: 11 }, (_, i) => candidate(`T${i}`)))]],
  ["a failed model call", [new Error("generate: stop_reason max_tokens")]],
  ["a verdict count mismatch", [TWO, judged(true)]],
  ["an invisible char in a verdict", [TWO, judged(true, true).replace('"ok"', '"o\\u202Ek"')]],
  ["a judge that rejects every candidate", [TWO, judged(false, false)]],
])("on %s, both rounds of the cycle enqueue nothing and the reserve stays up", async (_name, round) => {
  const { model, requests } = fakeModel(...round, ...round);

  await runGenerationCycle(db, model, "pt-BR", NOW);

  expect(requests).toHaveLength(round.length * 2);
  expect(await generatedThemes()).toEqual([]);
  expect((await getTodaysPrompt(db, "pt-BR", NOW)).source).toBe("reserve");
});

test("the daily round cap holds until the São Paulo day turns", async () => {
  const failing = () => fakeModel("x", "x", "x");
  const calls = async (now: Date) => {
    const { model, requests } = failing();
    await runGenerationCycle(db, model, "pt-BR", now);
    return requests.length;
  };

  expect(await calls(NOW)).toBe(2);
  expect(await calls(new Date("2026-12-22T02:59:59Z"))).toBe(0);
  expect(await calls(new Date("2026-12-22T03:00:00Z"))).toBe(2);
});

/** Runs a cycle a day from the 21st, answering with each day's responses; returns call counts. */
async function callsPerDay(...days: Array<Array<string>>) {
  const calls = [];
  for (const [i, responses] of days.entries()) {
    const { model, requests } = fakeModel(...responses);
    await runGenerationCycle(db, model, "pt-BR", new Date(`2026-12-${21 + i}T12:00:00Z`));
    await db.prepare("DELETE FROM prompt WHERE source = 'generated'").run(); // as if spent
    calls.push(requests.length);
  }
  return calls;
}
const FAIL = ["x", "x"];

test("after two failed attempt days, generation tries only every third day", async () => {
  expect(await callsPerDay(FAIL, FAIL, FAIL, FAIL, FAIL, FAIL)).toEqual([2, 2, 0, 0, 2, 0]);
});

test("a day that enqueued prompts breaks a run of failed days", async () => {
  const success = [generated(candidate("A")), judged(true)];
  expect(await callsPerDay(FAIL, success, FAIL, FAIL)).toEqual([2, 2, 2, 2]);
});

test("an invalid queued generated row does not stop generation", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
       VALUES ('adulterado', '[]', '[]', 'generated', 'queued', 0)`,
    )
    .run();
  const { model } = fakeModel(generated(candidate("A")), judged(true));

  await runGenerationCycle(db, model, "pt-BR", NOW);
  expect(await generatedThemes()).toEqual(["adulterado", "A"]);
  log.mockRestore();
});

test("the generator skips the rest of a day with no rounds left, without touching D1", async () => {
  const { model, requests } = fakeModel("x", "x");
  const run = cycleRunner(db, model, "pt-BR");
  const first = run(NOW);

  expect(run(NOW)).toBeUndefined(); // one cycle at a time
  await first;
  await db.prepare("DELETE FROM generation_round").run();
  expect(run(NOW)).toBeUndefined(); // remembered: no rounds left today
  expect(requests).toHaveLength(2);
  await run(new Date("2026-12-22T12:00:00Z"));
  expect(requests).toHaveLength(2 + 2);
});

test("spending the last generated prompt starts a background cycle", async () => {
  await runGenerationCycle(db, fakeModel(generated(candidate("A")), judged(true)).model, "pt-BR", NOW);
  const started: string[] = [];
  const env = {
    DB: db,
    PROMPT_GENERATOR: { getByName: (name: string) => ({ generate: async () => void started.push(name) }) },
  } as unknown as Env;
  const refill = async () => {
    const pending: Array<Promise<unknown>> = [];
    refillQueueInBackground(env, { waitUntil: (p) => void pending.push(p) }, "pt-BR");
    await Promise.all(pending);
  };

  await refill();
  expect(started).toEqual([]);
  await getTodaysPrompt(db, "pt-BR", NOW);
  await refill();
  expect(started).toEqual(["pt-BR"]);
});

test("English has its own brief, themes and daily rounds, and leaves the pt-BR queue alone", async () => {
  await runGenerationCycle(db, fakeModel("x", "x").model, "pt-BR", NOW); // spends pt-BR's rounds for the day
  const { model, requests } = fakeModel(
    generated(candidate("A lighthouse gets a parking ticket.", { livres: ["Third person.", "No dialogue.", "Someone lies."] })),
    judged(true),
  );

  await runGenerationCycle(db, model, "en", NOW);

  expect(requests[0].system).toContain("creative writing practice app");
  expect(requests[0].user).toContain("- The house next door has been empty for a year.");
  expect(requests[0].user).not.toContain("guarda-chuva");
  expect(requests[1].user).toContain(
    "Candidate 1\nTheme: A lighthouse gets a parking ticket.\nConstraints:\n" +
      "- 100 to 200 words, not counting the title.\n- End on a question.\n- Third person.",
  );
  expect((await getTodaysPrompt(db, "en", NOW)).theme).toBe("A lighthouse gets a parking ticket.");
  expect((await getTodaysPrompt(db, "pt-BR", NOW)).source).toBe("reserve");
});
