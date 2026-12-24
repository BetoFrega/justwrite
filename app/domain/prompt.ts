import { type Check, describeCheck, LATIN_LETTERS, parseChecks } from "./checks";
import type { Language } from "./language";
import { sentences } from "./text";

/** A daily challenge: a theme plus 5 to 10 constraints, some checked by code, some by the roast. */
export type PromptContent = { theme: string; checks: Check[]; freeConstraints: string[] };

const MAX_THEME_LENGTH = 300;
const MAX_FREE_CONSTRAINT_LENGTH = 200;
const MIN_CONSTRAINTS = 5;
const MAX_CONSTRAINTS = 10;
const MAX_JSON_LENGTH = 1500;

// The roast model reads these next to user text: no markup, code, links or hidden characters.
const LINE = new RegExp(`^[${LATIN_LETTERS}0-9 .,;:!?()"'“”‘’—–…-]+$`);
const LOOKS_LIKE_A_DOMAIN = /\.[A-Za-z0-9]/;
const isLine = (v: unknown, maxLength: number): v is string =>
  typeof v === "string" &&
  v.length <= maxLength &&
  v.trim() === v &&
  LINE.test(v) &&
  !LOOKS_LIKE_A_DOMAIN.test(v);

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
  const content = { theme, checks: checks.checks, freeConstraints };
  if (JSON.stringify(content).length > MAX_JSON_LENGTH) {
    return { ok: false, error: "prompt longo demais" };
  }
  return { ok: true, content };
}

/** Every constraint as the text users read: checked ones first, in a stable order. */
export const constraintTexts = (content: PromptContent, language: Language): string[] => [
  ...content.checks.map((check) => describeCheck(check, language)),
  ...content.freeConstraints,
];

/** What the pages show of a prompt. day: when it was, or is, today's. */
export type ShownPrompt = {
  id: number;
  language: Language;
  theme: string;
  /** Every constraint: those of `checks` first, in the same order. */
  constraints: string[];
  checks: Check[];
  wordRange: { min: number; max: number };
  day?: Date;
  /** Whether it is the one to write for today. */
  todays?: boolean;
};

export const shownPrompt = (prompt: PromptContent & { id: number; language: Language }, day?: Date): ShownPrompt => ({
  id: prompt.id,
  language: prompt.language,
  theme: prompt.theme,
  constraints: constraintTexts(prompt, prompt.language),
  checks: prompt.checks,
  wordRange: wordRange(prompt),
  day,
});

/** parsePromptContent guarantees exactly one word range. */
export function wordRange(content: PromptContent): { min: number; max: number } {
  const range = content.checks.find((c) => c.kind === "word_range");
  if (!range) throw new Error("prompt sem faixa de palavras");
  return { min: range.min, max: range.max };
}
