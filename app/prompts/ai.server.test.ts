import { expect, test, vi } from "vitest";

import { opusThroughGateway } from "./ai.server";

function fakeAi(response: object) {
  const calls: unknown[][] = [];
  const ai = { run: async (...args: unknown[]) => (calls.push(args), response) } as unknown as Ai;
  return { ai, calls };
}
const REQUEST = { purpose: "judge", system: "S", user: "U", maxTokens: 3000, effort: "medium" } as const;

test("calls Opus through the gateway, returns only the text and logs token usage", async () => {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  const { ai, calls } = fakeAi({
    content: [
      { type: "thinking", thinking: "" },
      { type: "text", text: '{"vereditos":[]}' },
    ],
    stop_reason: "end_turn",
    usage: { input_tokens: 812, output_tokens: 240 },
  });

  expect(await opusThroughGateway(ai)(REQUEST)).toBe('{"vereditos":[]}');
  expect(calls).toEqual([
    [
      "anthropic/claude-opus-5.5",
      {
        max_tokens: 3000,
        system: "S",
        messages: [{ role: "user", content: "U" }],
        output_config: { effort: "medium" },
      },
      { gateway: { id: "default", collectLog: true } },
    ],
  ]);
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    event: "llm_usage",
    purpose: "judge",
    model: "anthropic/claude-opus-5.5",
    input_tokens: 812,
    output_tokens: 240,
    stop_reason: "end_turn",
  });
  log.mockRestore();
});

test("rejects an answer cut off by max_tokens", async () => {
  vi.spyOn(console, "log").mockImplementationOnce(() => {});
  const { ai } = fakeAi({ content: [{ type: "text", text: '{"veredi' }], stop_reason: "max_tokens" });

  await expect(opusThroughGateway(ai)(REQUEST)).rejects.toThrow("judge: stop_reason max_tokens");
});
