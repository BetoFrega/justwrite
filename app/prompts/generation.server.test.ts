import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { startPlatform } from "~/testing/platform";
import type { TextModel } from "./ai.server";
import { refillQueueInBackground, runGenerationCycle } from "./generation.server";
import { getTodaysPrompt, spendTodaysPrompt } from "./queue.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
});
afterAll(() => proxy?.dispose());
beforeEach(async () => {
  await db.prepare("DELETE FROM prompt WHERE source = 'generated'").run();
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

test("a round enqueues what the judge approves, at low and medium effort with capped tokens", async () => {
  const { model, requests } = fakeModel(
    generated(candidate("A"), candidate("B"), candidate("C")),
    judged(true, false, true),
  );

  await runGenerationCycle(db, model, NOW);

  expect(await generatedThemes()).toEqual(["A", "C"]);
  expect(await getTodaysPrompt(db, NOW)).toMatchObject({ theme: "A", source: "generated", status: "queued" });
  expect(requests.map(({ purpose, effort, maxTokens }) => [purpose, effort, maxTokens])).toEqual([
    ["generate", "low", 6000],
    ["judge", "medium", 3000],
  ]);
  // Recent themes go in so the model does not repeat them; the judge reads rendered constraints.
  expect(requests[0].user).toContain("- Dois estranhos dividem um guarda-chuva");
  expect(requests[1].user).toContain(
    "Candidato 3\nTema: C\nRestrições:\n- Entre 100 e 200 palavras, sem contar o título.\n" +
      "- A última frase deve ser uma pergunta.\n- Narrado em terceira pessoa.",
  );

  const again = fakeModel();
  await runGenerationCycle(db, again.model, NOW);
  expect(again.requests).toEqual([]); // a generated prompt is still queued
});

test("candidates that fail validation never reach the judge", async () => {
  const { model, requests } = fakeModel(
    generated(
      candidate("x".repeat(301)),
      candidate("Invisível", { livres: ["Sem\u200B diálogo.", "Um mente.", "Outro também."] }),
      candidate("Longo", { verificaveis: [{ kind: "word_range", min: 100, max: 500 }] }),
      candidate("Válido"),
    ),
    judged(true),
  );

  await runGenerationCycle(db, model, NOW);

  expect(requests[1].user).toContain("Candidato 1\nTema: Válido");
  expect(requests[1].user).not.toContain("Candidato 2");
  expect(await generatedThemes()).toEqual(["Válido"]);
});

const TWO = generated(candidate("A"), candidate("B"));
test.each<[string, Array<string | Error>]>([
  ["text that is not JSON", ["Aqui está: {"]],
  ["an unknown top-level key", [JSON.stringify({ candidatos: [candidate("A")], nota: "x" })]],
  ["an unknown candidate key", [generated(candidate("A", { nota: "x" }))]],
  ["too many candidates", [generated(...Array.from({ length: 11 }, (_, i) => candidate(`T${i}`)))]],
  ["a failed model call", [new Error("generate: stop_reason max_tokens")]],
  ["a verdict count mismatch", [TWO, judged(true)]],
  ["an invisible char in a verdict", [TWO, judged(true, true).replace('"ok"', '"o\\u202Ek"')]],
  ["a judge that rejects every candidate", [TWO, judged(false, false)]],
])("on %s, both rounds of the cycle enqueue nothing and the reserve stays up", async (_name, round) => {
  const { model, requests } = fakeModel(...round, ...round);

  await runGenerationCycle(db, model, NOW);

  expect(requests).toHaveLength(round.length * 2);
  expect(await generatedThemes()).toEqual([]);
  expect((await getTodaysPrompt(db, NOW)).source).toBe("reserve");
});

test("the daily round cap holds until the São Paulo day turns", async () => {
  const failing = () => fakeModel("x", "x", "x");
  const calls = async (now: Date) => {
    const { model, requests } = failing();
    await runGenerationCycle(db, model, now);
    return requests.length;
  };

  expect(await calls(NOW)).toBe(2);
  expect(await calls(new Date("2026-12-22T02:59:59Z"))).toBe(0);
  expect(await calls(new Date("2026-12-22T03:00:00Z"))).toBe(2);
});

test("spending the last generated prompt starts a background cycle", async () => {
  await runGenerationCycle(db, fakeModel(generated(candidate("A")), judged(true)).model, NOW);
  const started: string[] = [];
  const env = {
    DB: db,
    PROMPT_GENERATOR: { getByName: (name: string) => ({ generate: async () => void started.push(name) }) },
  } as unknown as Env;
  const refill = async () => {
    const pending: Array<Promise<unknown>> = [];
    refillQueueInBackground(env, { waitUntil: (p) => void pending.push(p) });
    await Promise.all(pending);
  };

  await refill();
  expect(started).toEqual([]);
  await spendTodaysPrompt(db, NOW, (await getTodaysPrompt(db, NOW)).id);
  await refill();
  expect(started).toEqual(["global"]);
});
