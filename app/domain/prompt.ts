import { type Check, describeCheck, parseChecks } from "./checks";
import { findForbiddenChars, normalizeText, sentences } from "./text";

/** A daily challenge: a theme plus 5 to 10 constraints, some checked by code, some by the roast. */
export type PromptContent = { theme: string; checks: Check[]; freeConstraints: string[] };

const MAX_THEME_LENGTH = 300;
const MAX_FREE_CONSTRAINT_LENGTH = 200;
const MIN_CONSTRAINTS = 5;
const MAX_CONSTRAINTS = 10;

const isLine = (v: unknown, maxLength: number): v is string =>
  typeof v === "string" &&
  v.length <= maxLength &&
  v.trim() === v &&
  v !== "" &&
  !v.includes("\n") &&
  v === normalizeText(v) &&
  findForbiddenChars(v).length === 0;

type Parsed = { ok: true; content: PromptContent } | { ok: false; error: string };

/** Parses untrusted content (LLM output) field by field; never trust a cast. */
export function parsePromptContent(input: {
  theme: unknown;
  checks: unknown;
  freeConstraints: unknown;
}): Parsed {
  const { theme, freeConstraints } = input;
  if (!isLine(theme, MAX_THEME_LENGTH) || sentences(theme).length > 2) {
    return { ok: false, error: "tema inválido" };
  }
  const checks = parseChecks(input.checks);
  if (!checks.ok) return checks;
  if (checks.checks.filter((c) => c.kind === "word_range").length !== 1) {
    return { ok: false, error: "precisa de exatamente uma faixa de palavras" };
  }
  if (
    !Array.isArray(freeConstraints) ||
    !freeConstraints.every((c) => isLine(c, MAX_FREE_CONSTRAINT_LENGTH))
  ) {
    return { ok: false, error: "restrições livres inválidas" };
  }
  const total = checks.checks.length + freeConstraints.length;
  if (total < MIN_CONSTRAINTS || total > MAX_CONSTRAINTS) {
    return { ok: false, error: `esperava de ${MIN_CONSTRAINTS} a ${MAX_CONSTRAINTS} restrições` };
  }
  return { ok: true, content: { theme, checks: checks.checks, freeConstraints } };
}

/** Every constraint as the text users read: checked ones first, in a stable order. */
export const constraintTexts = (content: PromptContent): string[] => [
  ...content.checks.map(describeCheck),
  ...content.freeConstraints,
];
