import { afterEach, expect, test, vi } from "vitest";

import { ModelRefusal, workersAiModel } from "./model";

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

test("sends the given model the messages, the token cap and high reasoning; returns the content and logs usage", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { ai, calls } = fakeAi(answer('{"vereditos":[]}'), {
    prompt_tokens: 812,
    completion_tokens: 240,
    completion_tokens_details: { reasoning_tokens: 100 },
  });
  const signal = new AbortController().signal;

  expect(await workersAiModel(ai, GLM)(REQUEST)).toBe('{"vereditos":[]}');
  expect(
    await workersAiModel(ai, "@cf/openai/gpt-oss-120b")({ ...REQUEST, purpose: "roast", schema: { type: "object" }, signal }),
  ).toBe('{"vereditos":[]}');
  const messages = [
    { role: "system", content: "S" },
    { role: "user", content: "U" },
  ];
  expect(calls).toEqual([
    [GLM, { messages, max_completion_tokens: 3000, reasoning_effort: "high" }, { signal: undefined }],
    [
      "@cf/openai/gpt-oss-120b",
      {
        messages,
        max_completion_tokens: 3000,
        reasoning_effort: "high",
        response_format: { type: "json_schema", json_schema: { name: "roast", schema: { type: "object" }, strict: true } },
      },
      { signal },
    ],
  ]);
  expect(JSON.parse(log.mock.calls[1][0])).toMatchObject({ model: "@cf/openai/gpt-oss-120b" });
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
