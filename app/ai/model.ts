/** One LLM call, reasoning on. Code that calls the model depends on this, so tests pass a fake and never hit the network. */
export type TextModel = (request: {
  purpose: "generate" | "judge" | "roast";
  system: string;
  user: string;
  /** Reasoning tokens count toward it and are billed as output. */
  maxTokens: number;
  /** Structured output: the answer follows this JSON schema. */
  schema?: Record<string, unknown>;
  /** A second turn: the model's own answer, then a request about it. */
  followUp?: FollowUp;
  signal?: AbortSignal;
}) => Promise<string>;
export type FollowUp = { answer: string; request: string };

// Open models on Workers AI. Each takes the chat format, a strict JSON schema and reasoning_effort
// "high" (checked live on 2026-12-21). None can switch reasoning off: glm-5.3 maps "none" to max
// and gpt-oss-120b rejects it. Check a model's page before adding it.
/** Prompts and judging: the best pt-BR prose in a blind bake-off. */
export const GENERATION_MODEL = "@cf/zai-org/glm-5.3";
/** Each roast picks one at random, so real use shows which one writers prefer. */
export const ROAST_MODELS = [
  "@cf/zai-org/glm-5.3",
  "@cf/deepseek-ai/deepseek-v4.1-flash-1214",
  "@cf/openai/gpt-oss-120b",
] as const;
export type ModelId = typeof GENERATION_MODEL | (typeof ROAST_MODELS)[number];

// The generated binding types predate deepseek-v4.1-flash-1214 and give each model its own input type.
type ChatRun = (model: ModelId, inputs: object, options: { signal?: AbortSignal }) => Promise<ChatCompletionsOutput>;

/** The model declined the request (a refusal or a content filter): the input caused it, not the service. */
export class ModelRefusal extends Error {}

/** A model on Workers AI, through the AI binding. Every call has a token cap and logs its usage. */
export function workersAiModel(ai: Ai, model: ModelId): TextModel {
  return async ({ purpose, system, user, maxTokens, schema, followUp, signal }) => {
    const response = await (ai as unknown as { run: ChatRun }).run(
      model,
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
        reasoning_effort: "high",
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
        model,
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
