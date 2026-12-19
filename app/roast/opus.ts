import { opusThroughGateway } from "~/prompts/ai.server";
import type { RoastModel } from "./gemma";

/**
 * Thinking is always on in Opus 5.5 and counts toward max_tokens, billed as output. A roast is
 * about 700 output tokens; low effort keeps thinking short. 4,000 leaves room for both.
 */
export const OPUS_ROAST_MAX_TOKENS = 4_000;

// Claude's structured outputs reject these keywords; parseRoast enforces the same limits.
const UNSUPPORTED = new Set(["minLength", "maxLength", "minItems", "maxItems"]);
const supported = (schema: unknown): unknown =>
  Array.isArray(schema)
    ? schema.map(supported)
    : typeof schema === "object" && schema !== null
      ? Object.fromEntries(
          Object.entries(schema)
            .filter(([key]) => !UNSUPPORTED.has(key))
            .map(([key, value]) => [key, supported(value)]),
        )
      : schema;

/** The paid roast: same prompt as the free one, on Claude Opus through the AI Gateway. */
export const opusRoast =
  (ai: Ai): RoastModel =>
  ({ system, user, schema }) =>
    opusThroughGateway(ai)({
      purpose: "roast",
      system,
      user,
      schema: supported(schema) as Record<string, unknown>,
      maxTokens: OPUS_ROAST_MAX_TOKENS,
      effort: "low",
    });
