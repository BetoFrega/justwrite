import { afterEach, expect, test, vi } from "vitest";

import { ModelRefusal, ModelUnavailable, SONNET, textModel, workersAiModel } from "./model";

function fakeAi(choice: object, usage?: object) {
  const calls: unknown[][] = [];
  const ai = { run: async (...args: unknown[]) => (calls.push(args), { choices: [choice], usage }) } as unknown as Ai;
  return { ai, calls };
}
const answer = (content: string | null, finish_reason = "stop", refusal: string | null = null) => ({
  message: { role: "assistant", content, refusal },
  finish_reason,
});
const REQUEST = { purpose: "judge", system: "S", user: "U", maxTokens: 3000 } as const;
const GLM = "@cf/zai-org/glm-5.3";

afterEach(() => vi.restoreAllMocks());

test("sends the given model the messages, the token cap and its reasoning effort; returns the content and logs usage", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { ai, calls } = fakeAi(answer('{"vereditos":[]}'), {
    prompt_tokens: 812,
    completion_tokens: 240,
    completion_tokens_details: { reasoning_tokens: 100 },
  });
  const signal = new AbortController().signal;

  expect(await workersAiModel(ai, GLM)(REQUEST)).toBe('{"vereditos":[]}');
  expect(
    await workersAiModel(ai, "@cf/deepseek-ai/deepseek-v4.1-flash-1214")({ ...REQUEST, purpose: "roast", schema: { type: "object" }, signal }),
  ).toBe('{"vereditos":[]}');
  const messages = [
    { role: "system", content: "S" },
    { role: "user", content: "U" },
  ];
  expect(calls).toEqual([
    [GLM, { messages, max_completion_tokens: 3000, reasoning_effort: "high" }, { signal: undefined }],
    [
      "@cf/deepseek-ai/deepseek-v4.1-flash-1214",
      {
        messages,
        max_completion_tokens: 3000,
        reasoning_effort: "low",
        response_format: { type: "json_schema", json_schema: { name: "roast", schema: { type: "object" }, strict: true } },
      },
      { signal },
    ],
  ]);
  expect(JSON.parse(log.mock.calls[1][0])).toMatchObject({ model: "@cf/deepseek-ai/deepseek-v4.1-flash-1214" });
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    event: "llm_usage",
    purpose: "judge",
    model: GLM,
    input_tokens: 812,
    output_tokens: 240,
    reasoning_tokens: 100,
    finish_reason: "stop",
  });
});

test("a follow-up adds the model's answer and the new request as two more turns", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const { ai, calls } = fakeAi(answer("{}"));

  await workersAiModel(ai, GLM)({ ...REQUEST, followUp: { answer: '{"a":1}', request: "Corrija." } });
  expect((calls[0][1] as { messages: unknown }).messages).toEqual([
    { role: "system", content: "S" },
    { role: "user", content: "U" },
    { role: "assistant", content: '{"a":1}' },
    { role: "user", content: "Corrija." },
  ]);
});

test("an answer cut off by the token cap, or empty, throws", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});

  await expect(workersAiModel(fakeAi(answer('{"veredi', "length")).ai, GLM)(REQUEST)).rejects.toThrow(
    "judge: finish_reason length",
  );
  await expect(workersAiModel(fakeAi(answer(null)).ai, GLM)(REQUEST)).rejects.toThrow("judge: no content in the response");
});

test("a refusal or a content filter is a ModelRefusal, not a service failure", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});

  for (const choice of [answer(null, "stop", "Não posso avaliar isto."), answer("{}", "content_filter")]) {
    await expect(workersAiModel(fakeAi(choice).ai, GLM)(REQUEST)).rejects.toBeInstanceOf(ModelRefusal);
  }
});

/** An AI binding whose gateway gives this response, and what the gateway was sent. */
function fakeGateway(body: object, status = 200) {
  const calls: unknown[][] = [];
  const run = async (...args: unknown[]) => (calls.push(args), Response.json(body, { status }));
  return { ai: { gateway: (id: string) => ({ run: (...args: unknown[]) => run(id, ...args) }) } as unknown as Ai, calls };
}
const message = (text: string, stop_reason = "end_turn") => ({
  content: [{ type: "thinking", thinking: "" }, ...(text ? [{ type: "text", text }] : [])],
  stop_reason,
  usage: { input_tokens: 2741, output_tokens: 1250, output_tokens_details: { thinking_tokens: 309 } },
});

test("Sonnet goes through the gateway on the stored key only, limits as descriptions, unlogged there; usage logged here", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { ai, calls } = fakeGateway(message('{"fecho":"Continue!"}'));
  const signal = new AbortController().signal;
  const schema = {
    type: "object",
    required: ["fecho", "itens"],
    properties: {
      fecho: { type: "string", minLength: 1, maxLength: 200 },
      itens: { type: "array", minItems: 3, maxItems: 6, items: { type: "string", enum: ["a"] } },
    },
  };
  const followUp = { answer: '{"a":1}', request: "Corrija." };

  expect(await textModel(ai, SONNET)({ ...REQUEST, purpose: "roast", schema, followUp, signal })).toBe('{"fecho":"Continue!"}');
  expect(calls).toEqual([
    [
      "default",
      {
        provider: "anthropic",
        endpoint: "v1/messages",
        headers: {
          "Content-Type": "application/json",
          "anthropic-version": "2023-06-01",
          "cf-aig-no-wholesale": "true",
          "cf-aig-collect-log": "false",
        },
        query: {
          model: "claude-sonnet-5-6",
          max_tokens: 3000,
          system: "S",
          messages: [
            { role: "user", content: "U" },
            { role: "assistant", content: '{"a":1}' },
            { role: "user", content: "Corrija." },
          ],
          output_config: {
            effort: "medium",
            format: {
              type: "json_schema",
              schema: {
                type: "object",
                required: ["fecho", "itens"],
                properties: {
                  fecho: { type: "string", description: "minLength: 1, maxLength: 200" },
                  itens: { type: "array", items: { type: "string", enum: ["a"] }, description: "minItems: 3, maxItems: 6" },
                },
              },
            },
          },
        },
      },
      { signal },
    ],
  ]);
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    event: "llm_usage",
    purpose: "roast",
    model: "claude-sonnet-5-6",
    input_tokens: 2741,
    output_tokens: 1250,
    reasoning_tokens: 309,
    finish_reason: "end_turn",
  });
});

test("Sonnet's failures: a turned-down call is ModelUnavailable, a refusal ModelRefusal, a cut or empty answer an error", async () => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  const ask = (body: object, status?: number) => textModel(fakeGateway(body, status).ai, SONNET)(REQUEST);

  const noCredit = { error: { message: "Your credit balance is too low to access the Anthropic API." } };
  for (const status of [400, 401, 429, 529]) await expect(ask(noCredit, status)).rejects.toBeInstanceOf(ModelUnavailable);
  await expect(ask(noCredit, 400)).rejects.toThrow("judge: HTTP 400");
  await expect(ask(noCredit, 400)).rejects.toThrow("credit balance is too low");
  await expect(ask(message("", "refusal"))).rejects.toBeInstanceOf(ModelRefusal);
  await expect(ask(message('{"a', "max_tokens"))).rejects.toThrow("judge: finish_reason max_tokens");
  await expect(ask(message(""))).rejects.toThrow("judge: no content in the response");
});
