/** One LLM call. Generation code depends on this, so tests pass a fake and never hit the network. */
export type TextModel = (request: {
  purpose: "generate" | "judge" | "roast";
  system: string;
  user: string;
  maxTokens: number;
  effort: "low" | "medium";
  /** Structured output: the answer follows this JSON schema (no length or count keywords). */
  schema?: Record<string, unknown>;
  signal?: AbortSignal;
}) => Promise<string>;

// Cloudflare's catalog id (Anthropic's own is claude-opus-5-5). Third-party models need a
// gateway; "default" is created on first use and bills through Unified Billing.
export const OPUS = "anthropic/claude-opus-5.5";
const GATEWAY_ID = "default";

/** The model declined the request (stop_reason "refusal"): the input caused it, not the service. */
export class ModelRefusal extends Error {}

const field = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? (value as Record<string, unknown>)[key] : undefined;

/** Claude Opus through the AI binding. Every call has max_tokens and logs its token usage. */
export function opusThroughGateway(ai: Ai): TextModel {
  return async ({ purpose, system, user, maxTokens, effort, schema, signal }) => {
    // Anthropic Messages format. Opus 5.5 always thinks; effort sets how much.
    const response = await ai.run(
      OPUS,
      {
        max_tokens: maxTokens,
        system,
        messages: [{ role: "user", content: user }],
        output_config: { effort, ...(schema && { format: { type: "json_schema", schema } }) },
      },
      // A roast carries the writer's private text: the gateway keeps no log of its bodies.
      { gateway: { id: GATEWAY_ID, collectLog: purpose !== "roast" }, signal },
    );
    const usage = field(response, "usage");
    const stopReason = field(response, "stop_reason");
    const tokens = { input_tokens: field(usage, "input_tokens"), output_tokens: field(usage, "output_tokens") };
    console.log(JSON.stringify({ event: "llm_usage", purpose, model: OPUS, ...tokens, stop_reason: stopReason }));
    if (stopReason === "refusal") throw new ModelRefusal(`${purpose}: stop_reason refusal`);
    // max_tokens: a cut-off answer is not worth parsing.
    if (stopReason !== "end_turn") throw new Error(`${purpose}: stop_reason ${String(stopReason)}`);
    const content = field(response, "content");
    const text = (Array.isArray(content) ? content : [])
      .filter((block) => field(block, "type") === "text")
      .map((block) => field(block, "text"))
      .join("");
    if (!text) throw new Error(`${purpose}: no text in the response`);
    return text;
  };
}
