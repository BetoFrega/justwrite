import { countWords, firstSentence, lastSentence, paragraphs } from "./text";

export type Check =
  | { kind: "word_range"; min: number; max: number }
  | { kind: "forbidden_words"; words: string[] }
  | { kind: "required_words"; words: string[] }
  | { kind: "paragraph_count"; min?: number; max?: number }
  | { kind: "first_sentence_is_question" }
  | { kind: "last_sentence_is_question" }
  | { kind: "last_sentence_max_words"; max: number }
  | { kind: "title_max_words"; max: number };

type Kind = Check["kind"];
type Outcome = { passed: boolean; detail: string };
export type CheckResult = { kind: Kind } & Outcome;
type Runner<K extends Kind> = (
  check: Extract<Check, { kind: K }>,
  title: string,
  body: string,
) => Outcome;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const quoted = (items: string[]) => items.map((item) => `"${item}"`).join(", ");

type Piece = { folded: string; start: number; end: number };
const PIECE = /[\p{L}\p{M}\p{N}]+/gu;
const JOINER = /^[ '’‐-]{1,3}$/;
// NFKD also folds fullwidth letters and ligatures, so "ｌｅｍｂｒａｎｃａ" still matches.
const fold = (text: string) =>
  text.normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("pt-BR");

const toPieces = (text: string): Piece[] =>
  Array.from(text.matchAll(PIECE), (m) => ({
    folded: fold(m[0]),
    start: m.index,
    end: m.index + m[0].length,
  }));

/** Whole-word, case- and accent-insensitive; "chuva" also matches inside "guarda-chuva". */
function findTerm(body: string, bodyPieces: Piece[], term: string): string[] {
  const target = toPieces(term).map((piece) => piece.folded);
  const hits: string[] = [];
  for (let i = 0; i + target.length <= bodyPieces.length; i++) {
    const run = bodyPieces.slice(i, i + target.length);
    const matches = run.every(
      (piece, j) =>
        piece.folded === target[j] &&
        (j === 0 || JOINER.test(body.slice(run[j - 1].end, piece.start))),
    );
    if (matches) hits.push(body.slice(run[0].start, run[run.length - 1].end));
  }
  return hits;
}

const isQuestion = (sentence: string) => /\?[!?]*["'”’»)]*$/.test(sentence);

function sentenceIsQuestion(position: string, sentence: string | undefined): Outcome {
  const passed = sentence !== undefined && isQuestion(sentence);
  return { passed, detail: `a ${position} frase ${passed ? "é" : "não é"} uma pergunta` };
}

const RUNNERS: { [K in Kind]: Runner<K> } = {
  word_range: ({ min, max }, _title, body) => {
    const n = countWords(body);
    return {
      passed: n >= min && n <= max,
      detail: `o texto tem ${plural(n, "palavra", "palavras")}`,
    };
  },
  forbidden_words: ({ words }, _title, body) => {
    const bodyPieces = toPieces(body);
    const hits = words.flatMap((word) => findTerm(body, bodyPieces, word));
    return hits.length === 0
      ? { passed: true, detail: "nenhuma palavra proibida aparece no texto" }
      : { passed: false, detail: `palavras proibidas no texto: ${quoted([...new Set(hits)])}` };
  },
  required_words: ({ words }, _title, body) => {
    const bodyPieces = toPieces(body);
    const missing = words.filter((word) => findTerm(body, bodyPieces, word).length === 0);
    return missing.length === 0
      ? { passed: true, detail: "todas as palavras obrigatórias aparecem no texto" }
      : { passed: false, detail: `faltam no texto: ${quoted(missing)}` };
  },
  paragraph_count: ({ min = 1, max = Infinity }, _title, body) => {
    const n = paragraphs(body).length;
    return {
      passed: n >= min && n <= max,
      detail: `o texto tem ${plural(n, "parágrafo", "parágrafos")}`,
    };
  },
  first_sentence_is_question: (_check, _title, body) =>
    sentenceIsQuestion("primeira", firstSentence(body)),
  last_sentence_is_question: (_check, _title, body) =>
    sentenceIsQuestion("última", lastSentence(body)),
  last_sentence_max_words: ({ max }, _title, body) => {
    const n = countWords(lastSentence(body) ?? "");
    return { passed: n <= max, detail: `a última frase tem ${plural(n, "palavra", "palavras")}` };
  },
  title_max_words: ({ max }, title) => {
    const n = countWords(title);
    return { passed: n <= max, detail: `o título tem ${plural(n, "palavra", "palavras")}` };
  },
};

const DESCRIPTIONS: { [K in Kind]: (check: Extract<Check, { kind: K }>) => string } = {
  word_range: ({ min, max }) => `Entre ${min} e ${max} palavras, sem contar o título.`,
  forbidden_words: ({ words }) => `Palavras proibidas: ${quoted(words)}.`,
  required_words: ({ words }) => `Palavras obrigatórias: ${quoted(words)}.`,
  paragraph_count: ({ min, max }) => {
    if (min !== undefined && min === max) return `Exatamente ${plural(min, "parágrafo", "parágrafos")}.`;
    if (min !== undefined && max !== undefined) return `Entre ${min} e ${max} parágrafos.`;
    if (min !== undefined) return `Pelo menos ${plural(min, "parágrafo", "parágrafos")}.`;
    return `No máximo ${plural(max!, "parágrafo", "parágrafos")}.`;
  },
  first_sentence_is_question: () => "A primeira frase deve ser uma pergunta.",
  last_sentence_is_question: () => "A última frase deve ser uma pergunta.",
  last_sentence_max_words: ({ max }) =>
    `A última frase deve ter no máximo ${plural(max, "palavra", "palavras")}.`,
  title_max_words: ({ max }) => `O título deve ter no máximo ${plural(max, "palavra", "palavras")}.`,
};

/** The pt-BR text users see for a check, so the text can never disagree with what runs. */
export function describeCheck(check: Check): string {
  return (DESCRIPTIONS[check.kind] as (check: Check) => string)(check);
}

/** Details never quote user text beyond matched words, since they reach the LLM as facts. */
export function runChecks(title: string, body: string, checks: Check[]): CheckResult[] {
  return checks.map((check) => {
    // TypeScript cannot correlate check.kind with its runner's parameter type.
    const run = RUNNERS[check.kind] as (check: Check, title: string, body: string) => Outcome;
    return { kind: check.kind, ...run(check, title, body) };
  });
}

const MAX_CHECKS = 10;
/** The letters prompt text may use: ASCII and Latin-1, which covers pt-BR. */
export const LATIN_LETTERS = "A-Za-zÀ-ÖØ-öø-ÿ";
const TERM = new RegExp(`^[${LATIN_LETTERS}]+(?:['’‐-][${LATIN_LETTERS}]+)*$`);

type Fields = Record<string, unknown>;
const isBound = (v: unknown): v is number =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 400;
const isTerm = (v: unknown) => typeof v === "string" && v.length <= 40 && TERM.test(v);
const isTermList = (v: unknown) =>
  Array.isArray(v) && v.length >= 1 && v.length <= 20 && v.every(isTerm);
const isOrdered = (min: unknown, max: unknown) =>
  min === undefined || max === undefined || (min as number) <= (max as number);

const SHAPES: Record<Kind, { keys: string[]; valid: (fields: Fields) => boolean }> = {
  word_range: {
    keys: ["min", "max"],
    valid: (f) => isBound(f.min) && isBound(f.max) && isOrdered(f.min, f.max),
  },
  forbidden_words: { keys: ["words"], valid: (f) => isTermList(f.words) },
  required_words: { keys: ["words"], valid: (f) => isTermList(f.words) },
  paragraph_count: {
    keys: ["min", "max"],
    valid: ({ min, max }) =>
      (min !== undefined || max !== undefined) &&
      (min === undefined || isBound(min)) &&
      (max === undefined || isBound(max)) &&
      isOrdered(min, max),
  },
  first_sentence_is_question: { keys: [], valid: () => true },
  last_sentence_is_question: { keys: [], valid: () => true },
  last_sentence_max_words: { keys: ["max"], valid: (f) => isBound(f.max) },
  title_max_words: { keys: ["max"], valid: (f) => isBound(f.max) },
};

const isFields = (v: unknown): v is Fields =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Parses untrusted JSON.parse output (from the LLM); rejects anything off-schema. */
export function parseChecks(
  input: unknown,
): { ok: true; checks: Check[] } | { ok: false; error: string } {
  if (!Array.isArray(input) || input.length > MAX_CHECKS) {
    return { ok: false, error: `esperava uma lista de até ${MAX_CHECKS} restrições` };
  }
  const seen = new Set<unknown>();
  for (const [i, item] of input.entries()) {
    if (!isFields(item) || typeof item.kind !== "string" || !Object.hasOwn(SHAPES, item.kind)) {
      return { ok: false, error: `restrição ${i + 1}: tipo desconhecido` };
    }
    if (seen.has(item.kind)) return { ok: false, error: `restrição ${i + 1}: tipo repetido` };
    seen.add(item.kind);
    const shape = SHAPES[item.kind as Kind];
    const hasUnknownKey = Object.keys(item).some(
      (key) => key !== "kind" && !shape.keys.includes(key),
    );
    if (hasUnknownKey || !shape.valid(item)) {
      return { ok: false, error: `restrição ${i + 1}: campos inválidos` };
    }
  }
  const checks = input as Check[];
  const forbidden = checks.find((c) => c.kind === "forbidden_words");
  const required = checks.find((c) => c.kind === "required_words");
  // Impossible to satisfy: the required words themselves would trip the forbidden check.
  const clash =
    forbidden && required && RUNNERS.forbidden_words(forbidden, "", required.words.join(" "));
  if (clash && !clash.passed) {
    return { ok: false, error: "palavra obrigatória também proibida" };
  }
  return { ok: true, checks };
}
