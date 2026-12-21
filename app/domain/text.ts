import type { ErrorCode, ForbiddenReason } from "~/ui/strings";
import { MAX_BODY_CODE_POINTS, MAX_TITLE_GRAPHEMES } from "./limits";

export type ForbiddenChar = { index: number; codePoint: string; reason: ForbiddenReason };

type Invalid = { ok: false; error: ErrorCode; forbidden: ForbiddenChar[] };
export type TitleValidation = { ok: true; title: string } | Invalid;
export type BodyValidation = { ok: true; body: string } | Invalid;

// One grapheme can hide an unbounded ZWJ chain, so the title also has a code point cap.
const MAX_TITLE_CODE_POINTS = 1000;

export function normalizeText(raw: string): string {
  return raw.replace(/\r\n?/g, "\n").normalize("NFC");
}

// Checked in order; the first match gives the reason. Every \p{Cf} is denied.
const RULES: Array<[RegExp, ForbiddenReason]> = [
  [/\p{Cc}/u, "control"],
  [/\p{Cs}/u, "surrogate"],
  [/\p{Co}/u, "private_use"],
  [/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/u, "direction"],
  [/[\u{E0000}-\u{E007F}]/u, "tag"],
  [/[\u180B-\u180D\u180F\uFE00-\uFE0F\u{E0100}-\u{E01EF}]/u, "variation"],
  [/\p{Cn}/u, "unassigned"],
  [/[\p{Zl}\p{Zp}]/u, "line_break"],
  [/[\p{Cf}\u034F\u115F\u1160\u2800\u3164\uFFA0]/u, "invisible"],
];

const BEFORE_ZWJ = /^[\p{Extended_Pictographic}\u{1F3FB}-\u{1F3FF}\uFE0F]$/u;
const PICTOGRAPHIC = /^\p{Extended_Pictographic}$/u;
const EMOJI = /^\p{Emoji}$/u;
const KEYCAP_BASE = /^[0-9#*]$/;

const toTags = (letters: string) =>
  Array.from(letters, (c) => String.fromCodePoint(0xe0000 + c.charCodeAt(0))).join("");
// Only the three RGI subdivision flags: free tag runs would smuggle hidden ASCII.
const SUBDIVISION_FLAG = new RegExp(
  `\u{1F3F4}(?:${["gbeng", "gbsct", "gbwls"].map(toTags).join("|")})\u{E007F}`,
  "gu",
);

function subdivisionFlagTagIndexes(text: string): Set<number> {
  const indexes = new Set<number>();
  for (const match of text.matchAll(SUBDIVISION_FLAG)) {
    for (let i = match.index + 2; i < match.index + match[0].length; i += 2) indexes.add(i);
  }
  return indexes;
}

function isAllowedInEmoji(char: string, prev: string, next: string): boolean {
  if (char === "\u200D") return BEFORE_ZWJ.test(prev) && PICTOGRAPHIC.test(next);
  if (char === "\uFE0F") return KEYCAP_BASE.test(prev) ? next === "\u20E3" : EMOJI.test(prev);
  return false;
}

/** Indexes are UTF-16 offsets into `text`; pass it through normalizeText first. */
export function findForbiddenChars(text: string): ForbiddenChar[] {
  const flagTags = subdivisionFlagTagIndexes(text);
  const chars = Array.from(text);
  const found: ForbiddenChar[] = [];
  let index = 0;
  chars.forEach((char, i) => {
    const allowed =
      char === "\n" ||
      flagTags.has(index) ||
      isAllowedInEmoji(char, chars[i - 1] ?? "", chars[i + 1] ?? "");
    const reason = allowed ? undefined : RULES.find(([rule]) => rule.test(char))?.[1];
    if (reason) {
      const hex = char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
      found.push({ index, codePoint: `U+${hex}`, reason });
    }
    index += char.length;
  });
  return found;
}

const invalid = (error: ErrorCode, forbidden: ForbiddenChar[] = []): Invalid => ({
  ok: false,
  error,
  forbidden,
});

export const countCodePoints = (text: string) => Array.from(text).length;
const countGraphemes = (text: string) =>
  Array.from(new Intl.Segmenter("pt-BR", { granularity: "grapheme" }).segment(text)).length;

// Forbidden-char indexes refer to normalizeText(raw), before trimming, so the UI can mark them.
function cleanText(raw: string, missing: ErrorCode, tooLong: (text: string) => ErrorCode | undefined) {
  const normalized = normalizeText(raw);
  const text = normalized.trim();
  if (!text) return invalid(missing);
  const lengthError = tooLong(text);
  if (lengthError) return invalid(lengthError);
  const forbidden = findForbiddenChars(normalized);
  if (forbidden.length > 0) return invalid("forbidden_chars", forbidden);
  return { ok: true as const, text };
}

export function validateTitle(raw: string): TitleValidation {
  const result = cleanText(raw, "title_missing", (title) => {
    if (title.includes("\n")) return "title_multiline";
    const tooLong =
      countCodePoints(title) > MAX_TITLE_CODE_POINTS || countGraphemes(title) > MAX_TITLE_GRAPHEMES;
    return tooLong ? "title_too_long" : undefined;
  });
  return result.ok ? { ok: true, title: result.text } : result;
}

export function validateBody(raw: string): BodyValidation {
  const result = cleanText(raw, "body_missing", (body) =>
    countCodePoints(body) > MAX_BODY_CODE_POINTS
      ? "body_too_long"
      : undefined,
  );
  return result.ok ? { ok: true, body: result.text } : result;
}

const WORD = /[\p{L}\p{M}\p{N}]+(?:['’‐-][\p{L}\p{M}\p{N}]+)*/gu;

export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

/** Each non-empty line is a paragraph: dialogue lines count as their own paragraphs. */
export function paragraphs(text: string): string[] {
  return text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

const DIALOGUE_DASH = /^[—–-]\s*/;
const SENTENCE = /[^.!?…]+(?:[.!?…]+["'”’»)]*|$)/g;

/** Heuristic: splits on . ! ? … and line ends; abbreviations like "Sr." also split. */
export function sentences(text: string): string[] {
  return paragraphs(text).flatMap((paragraph) =>
    (paragraph.replace(DIALOGUE_DASH, "").match(SENTENCE) ?? [])
      .map((sentence) => sentence.trim())
      .filter((sentence) => countWords(sentence) > 0),
  );
}

export const firstSentence = (text: string): string | undefined => sentences(text)[0];
export const lastSentence = (text: string): string | undefined => sentences(text).at(-1);
