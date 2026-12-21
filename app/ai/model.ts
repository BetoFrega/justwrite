/** One LLM call. Code that calls the model depends on this, so tests pass a fake and never hit the network. */
export type TextModel = (request: {
  purpose: "generate" | "judge" | "roast";
  system: string;
  user: string;
  /** Reasoning tokens count toward it and are billed as output. */
  maxTokens: number;
  reasoning: boolean;
  /** Structured output: the answer follows this JSON schema. */
  schema?: Record<string, unknown>;
  /** A second turn: the model's own answer, then a request about it. */
  followUp?: FollowUp;
  signal?: AbortSignal;
}) => Promise<string>;
export type FollowUp = { answer: string; request: string };

// The only model the app calls: prompts, judging and every roast. A blind bake-off of open
// models in pt-BR prose (kimi-k2.6, glm-5.3, DeepSeek V4 Pro, gpt-oss-120b) decides it; until
// then, kimi-k2.6. Another model may take other reasoning options: check its page first.
export const MODEL = "@cf/moonshotai/kimi-k2.6";

/** The model declined the request (a refusal or a content filter): the input caused it, not the service. */
export class ModelRefusal extends Error {}

/** The model on Workers AI, through the AI binding. Every call has a token cap and logs its usage. */
export function workersAiModel(ai: Ai): TextModel {
  return async ({ purpose, system, user, maxTokens, reasoning, schema, followUp, signal }) => {
    const response = await ai.run(
      MODEL,
      {
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
          ...(followUp
            ? ([
                { role: "assistant", content: followUp.answer },
                { role: "user", content: followUp.request },
              ] as const)
            : []),
        ],
        max_completion_tokens: maxTokens,
        reasoning_effort: reasoning ? "high" : "none",
        ...(schema && { response_format: { type: "json_schema", json_schema: { name: purpose, schema, strict: true } } }),
      },
      { signal },
    );
    const choice = response.choices[0];
    const usage = response.usage;
    console.log(
      JSON.stringify({
        event: "llm_usage",
        purpose,
        model: MODEL,
        input_tokens: usage?.prompt_tokens,
        output_tokens: usage?.completion_tokens,
        reasoning_tokens: usage?.completion_tokens_details?.reasoning_tokens,
        finish_reason: choice?.finish_reason,
      }),
    );
    if (choice?.finish_reason === "content_filter" || choice?.message.refusal) {
      throw new ModelRefusal(`${purpose}: refused`);
    }
    // "length": cut off by the token cap, not worth parsing.
    if (choice?.finish_reason !== "stop") throw new Error(`${purpose}: finish_reason ${choice?.finish_reason}`);
    const content = choice.message.content;
    if (!content) throw new Error(`${purpose}: no content in the response`);
    return content;
  };
}
