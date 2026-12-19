import { opusThroughGateway } from "~/prompts/ai.server";
import type { RoastModel } from "./gemma";
import type { Schema } from "./roast";

/**
 * Thinking is always on in Opus 5.5 and counts toward max_tokens, billed as output. A roast is
 * about 700 output tokens; low effort keeps thinking short. 4,000 leaves room for both.
 */
export const OPUS_ROAST_MAX_TOKENS = 4_000;

// Claude's structured outputs reject these keywords: the user message states them instead, and
// parseRoast clamps an answer that goes over.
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

const items = ({ minItems = 0, maxItems }: Schema) =>
  minItems === maxItems ? `exatamente ${maxItems} itens` : `de ${minItems} a ${maxItems} itens`;
/** One line per length or count limit in the schema, e.g. "sugestoes: de 3 a 6 itens". */
const limits = (schema: Schema, path = ""): string[] => [
  ...(schema.maxItems === undefined ? [] : [`${path}: ${items(schema)}`]),
  ...(schema.maxLength === undefined ? [] : [`${path}: até ${schema.maxLength} caracteres`]),
  ...(schema.items ? limits(schema.items, `${path}[]`) : []),
  ...Object.entries(schema.properties ?? {}).flatMap(([key, field]) => limits(field, path ? `${path}.${key}` : key)),
];

/** A roast takes seconds; a call still open after this is abandoned and counts as failed. */
export const OPUS_ROAST_TIMEOUT_MS = 60_000;

/** The paid roast: same prompt as the free one, on Claude Opus through the AI Gateway. */
export const opusRoast =
  (ai: Ai): RoastModel =>
  async ({ system, user, schema }) => {
    const stated = `${user}\n\nLimites exatos do JSON:\n${limits(schema).map((line) => `- ${line}`).join("\n")}`;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Raced as well as aborted: the call fails at the deadline even if the binding ignores the signal.
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        const timeout = new Error("roast: timed out");
        controller.abort(timeout);
        reject(timeout);
      }, OPUS_ROAST_TIMEOUT_MS);
    });
    const call = opusThroughGateway(ai)({
      purpose: "roast",
      system,
      user: stated,
      schema: supported(schema) as Record<string, unknown>,
      maxTokens: OPUS_ROAST_MAX_TOKENS,
      effort: "low",
      signal: controller.signal,
    });
    try {
      return await Promise.race([call, deadline]);
    } finally {
      clearTimeout(timer);
    }
  };
