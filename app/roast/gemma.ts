import type { RoastRequest } from "./roast";

export const GEMMA = "@cf/google/gemma-4-26b-a4b-it";

/** One roast call. Tests pass a fake. */
export type RoastModel = (request: RoastRequest) => Promise<string>;

/** The Workers AI input; the live injection suite sends this same body over the REST API. */
export const gemmaInputs = ({ system, user, schema, maxTokens }: RoastRequest) => ({
  messages: [
    { role: "system" as const, content: system },
    { role: "user" as const, content: user },
  ],
  max_tokens: maxTokens,
  // With thinking on, Gemma spends the whole budget thinking and returns no content.
  chat_template_kwargs: { enable_thinking: false },
  response_format: { type: "json_schema" as const, json_schema: { name: "roast", schema, strict: true } },
});

/** Gemma 4 on Workers AI (free daily quota). Every call has max_tokens and logs its usage. */
export function gemmaOnWorkersAi(ai: Ai): RoastModel {
  return async (request) => {
    const response = await ai.run(GEMMA, gemmaInputs(request));
    if (!("choices" in response)) throw new Error("roast: not a chat completion");
    const choice = response.choices[0];
    const usage = response.usage;
    console.log(
      JSON.stringify({
        event: "llm_usage",
        purpose: "roast",
        model: GEMMA,
        input_tokens: usage?.prompt_tokens,
        output_tokens: usage?.completion_tokens,
        finish_reason: choice?.finish_reason,
      }),
    );
    // "length": cut off by max_tokens, not worth parsing.
    if (choice?.finish_reason !== "stop") throw new Error(`roast: finish_reason ${choice?.finish_reason}`);
    const content = choice.message.content;
    if (!content) throw new Error("roast: no content in the response");
    return content;
  };
}
