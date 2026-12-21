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

// GLM and DeepSeek are open models on Workers AI: chat format, a strict JSON schema and
// reasoning_effort (checked live on 2026-12-21). Check a model's page before adding it.
const GLM = "@cf/zai-org/glm-5.3";
const DEEPSEEK = "@cf/deepseek-ai/deepseek-v4.1-flash-1214";
/** Billed to the owner's Anthropic key, stored on the AI Gateway, not to the Cloudflare account. */
export const SONNET = "claude-sonnet-5-6";
/** Prompts and judging: the best pt-BR prose in a blind bake-off. */
export const GENERATION_MODEL = GLM;
/** Each roast picks one at random, so real use shows which one writers prefer. */
export const ROAST_MODELS = [GLM, DEEPSEEK, SONNET] as const;
/** Take over a roast when Sonnet's API turns the call down. Cheapest first; both are on Workers AI. */
export const FALLBACK_MODELS = [DEEPSEEK, GLM] as const;
export type ModelId = (typeof ROAST_MODELS)[number];
type WorkersAiModelId = Exclude<ModelId, typeof SONNET>;

/** "low" for DeepSeek: at "medium" and "high" some roasts reasoned past the 4,000-token cap (seen live). */
const REASONING: Record<WorkersAiModelId, "low" | "high"> = { [GLM]: "high", [DEEPSEEK]: "low" };

// The generated binding types predate deepseek-v4.1-flash-1214 and give each model its own input type.
type ChatRun = (model: WorkersAiModelId, inputs: object, options: { signal?: AbortSignal }) => Promise<ChatCompletionsOutput>;

/** The model declined the request (a refusal or a content filter): the input caused it, not the service. */
export class ModelRefusal extends Error {}
/** The provider turned the call down before the model answered: no credit left, rate limit, outage. */
export class ModelUnavailable extends Error {}

const logUsage = (usage: object) => console.log(JSON.stringify({ event: "llm_usage", ...usage }));

export const textModel = (ai: Ai, model: ModelId): TextModel =>
  model === SONNET ? sonnetModel(ai) : workersAiModel(ai, model);

/** A model on Workers AI, through the AI binding. Every call has a token cap and logs its usage. */
export function workersAiModel(ai: Ai, model: WorkersAiModelId): TextModel {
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
        reasoning_effort: REASONING[model],
        ...(schema && { response_format: { type: "json_schema", json_schema: { name: purpose, schema, strict: true } } }),
      },
      { signal },
    );
    const choice = response.choices[0];
    const usage = response.usage;
    logUsage({
      purpose,
      model,
      input_tokens: usage?.prompt_tokens,
      output_tokens: usage?.completion_tokens,
      reasoning_tokens: usage?.completion_tokens_details?.reasoning_tokens,
      finish_reason: choice?.finish_reason,
    });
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

/** The gateway that holds the Anthropic key, under the "default" alias (docs/deploy.md, step 5). */
const GATEWAY = "default";
const SCHEMA_LIMITS = ["minLength", "maxLength", "minItems", "maxItems"];

/** Anthropic's structured outputs refuse length and count limits: each becomes a description the model reads. */
function describeLimits(schema: unknown): unknown {
  if (Array.isArray(schema)) return schema.map(describeLimits);
  if (typeof schema !== "object" || schema === null) return schema;
  const isLimit = ([key, value]: [string, unknown]) => SCHEMA_LIMITS.includes(key) && typeof value === "number";
  const entries = Object.entries(schema);
  const limits = entries.filter(isLimit).map(([key, value]) => `${key}: ${value}`);
  return {
    ...Object.fromEntries(entries.filter((entry) => !isLimit(entry)).map(([key, value]) => [key, describeLimits(value)])),
    ...(limits.length > 0 && { description: limits.join(", ") }),
  };
}

/** The fields we read of Anthropic's Messages API response. */
type AnthropicMessage = {
  content: Array<{ type: string; text?: string }>;
  stop_reason: string;
  usage: { input_tokens: number; output_tokens: number; output_tokens_details?: { thinking_tokens?: number } };
};

/** Claude Sonnet through AI Gateway. Its reasoning cannot be switched off; effort sets how much it does. */
function sonnetModel(ai: Ai): TextModel {
  return async ({ purpose, system, user, maxTokens, schema, followUp, signal }) => {
    const response = await ai.gateway(GATEWAY).run(
      {
        provider: "anthropic",
        endpoint: "v1/messages",
        headers: {
          "Content-Type": "application/json",
          "anthropic-version": "2023-06-01",
          // Without the stored key the call fails, instead of going on the Cloudflare bill.
          "cf-aig-no-wholesale": "true",
          // The gateway would keep the writer's text in its logs.
          "cf-aig-collect-log": "false",
        },
        query: {
          model: SONNET,
          max_tokens: maxTokens,
          system,
          messages: [
            { role: "user", content: user },
            ...(followUp
              ? [
                  { role: "assistant", content: followUp.answer },
                  { role: "user", content: followUp.request },
                ]
              : []),
          ],
          output_config: {
            effort: "medium",
            ...(schema && { format: { type: "json_schema", schema: describeLimits(schema) } }),
          },
        },
      },
      { signal },
    );
    if (!response.ok) {
      throw new ModelUnavailable(`${purpose}: HTTP ${response.status} ${(await response.text()).slice(0, 160)}`);
    }
    const { content, stop_reason, usage } = await response.json<AnthropicMessage>();
    logUsage({
      purpose,
      model: SONNET,
      input_tokens: usage.input_tokens,
      output_tokens: usage.output_tokens,
      reasoning_tokens: usage.output_tokens_details?.thinking_tokens,
      finish_reason: stop_reason,
    });
    if (stop_reason === "refusal") throw new ModelRefusal(`${purpose}: refused`);
    if (stop_reason !== "end_turn") throw new Error(`${purpose}: finish_reason ${stop_reason}`);
    const answer = content.map((block) => (block.type === "text" ? block.text : "")).join("");
    if (!answer) throw new Error(`${purpose}: no content in the response`);
    return answer;
  };
}
