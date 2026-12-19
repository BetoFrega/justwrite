import { describe, expect, test } from "vitest";

import { SAMPLE_BODY } from "./fixtures";
import {
  countWords,
  findForbiddenChars,
  firstSentence,
  lastSentence,
  normalizeText,
  paragraphs,
  sentences,
  validateBody,
  validateTitle,
} from "./text";

test("normalizeText turns CRLF and CR into LF and composes accents", () => {
  expect(normalizeText("a\r\nb\rc\u0327a\u0303o")).toBe("a\nb\nção");
});

describe("findForbiddenChars", () => {
  const CONTROL = "caractere de controle";
  const INVISIBLE = "caractere invisível";
  const BIDI = "controle de direção do texto";
  const TAG = "caractere de tag";
  const SELECTOR = "seletor de variação";

  // Each row puts one forbidden char right after "a", so it sits at index 1.
  test.each([
    ["tab", "a\tb", "U+0009", CONTROL],
    ["NUL", "a\u0000", "U+0000", CONTROL],
    ["C1 next line", "a\u0085", "U+0085", CONTROL],
    ["zero width space", "a\u200Bb", "U+200B", INVISIBLE],
    ["zero width non-joiner", "a\u200Cb", "U+200C", INVISIBLE],
    ["word joiner", "a\u2060b", "U+2060", INVISIBLE],
    ["invisible plus", "a\u2064b", "U+2064", INVISIBLE],
    ["byte order mark", "a\uFEFF", "U+FEFF", INVISIBLE],
    ["mongolian vowel separator", "a\u180E", "U+180E", INVISIBLE],
    ["soft hyphen", "a\u00ADb", "U+00AD", INVISIBLE],
    ["combining grapheme joiner", "a\u034F", "U+034F", INVISIBLE],
    ["hangul choseong filler", "a\u115F", "U+115F", INVISIBLE],
    ["hangul jungseong filler", "a\u1160", "U+1160", INVISIBLE],
    ["hangul filler", "a\u3164", "U+3164", INVISIBLE],
    ["halfwidth hangul filler", "a\uFFA0", "U+FFA0", INVISIBLE],
    ["braille blank", "a\u2800", "U+2800", INVISIBLE],
    ["interlinear annotation", "a\uFFF9", "U+FFF9", INVISIBLE],
    ["ZWJ between letters", "a\u200Db", "U+200D", INVISIBLE],
    ["ZWJ from emoji to letter", "☺\u200Db", "U+200D", INVISIBLE],
    ["left-to-right mark", "a\u200E", "U+200E", BIDI],
    ["right-to-left mark", "a\u200F", "U+200F", BIDI],
    ["arabic letter mark", "a\u061C", "U+061C", BIDI],
    ["right-to-left override", "a\u202Eb", "U+202E", BIDI],
    ["right-to-left isolate", "a\u2067b", "U+2067", BIDI],
    ["pop directional isolate", "a\u2069", "U+2069", BIDI],
    ["tag letter", "a\u{E0041}", "U+E0041", TAG],
    ["cancel tag", "a\u{E007F}", "U+E007F", TAG],
    ["variation selector 1", "a\uFE00", "U+FE00", SELECTOR],
    ["text presentation selector", "a\uFE0E", "U+FE0E", SELECTOR],
    ["supplement selector", "a\u{E0100}", "U+E0100", SELECTOR],
    ["emoji selector after a letter", "a\uFE0F", "U+FE0F", SELECTOR],
    ["mongolian selector", "a\u180B", "U+180B", SELECTOR],
    ["private use", "a\uE000", "U+E000", "caractere de uso privado"],
    ["plane 16 private use", "a\u{10FFFD}", "U+10FFFD", "caractere de uso privado"],
    ["noncharacter", "a\uFDD0", "U+FDD0", "caractere não atribuído"],
    ["plane end noncharacter", "a\uFFFE", "U+FFFE", "caractere não atribuído"],
    ["lone high surrogate", "a\uD800b", "U+D800", "surrogate isolado"],
    ["lone low surrogate", "a\uDC00", "U+DC00", "surrogate isolado"],
    ["line separator", "a\u2028b", "U+2028", "quebra de linha fora do padrão"],
  ])("blocks %s", (_name, text, codePoint, reason) => {
    expect(findForbiddenChars(text)).toEqual([{ index: 1, codePoint, reason }]);
  });

  test("reports every hit at its UTF-16 index, past astral chars", () => {
    expect(findForbiddenChars("😀\u200B\n\u200B")).toEqual([
      { index: 2, codePoint: "U+200B", reason: INVISIBLE },
      { index: 4, codePoint: "U+200B", reason: INVISIBLE },
    ]);
  });

  test("blocks a tag run after a black flag unless it spells an RGI subdivision", () => {
    const smuggled = "🏴\u{E0068}\u{E0069}\u{E007F}";
    expect(findForbiddenChars(smuggled).map((hit) => hit.codePoint)).toEqual([
      "U+E0068",
      "U+E0069",
      "U+E007F",
    ]);
  });

  test("blocks a keycap selector on a digit with no keycap after it", () => {
    expect(findForbiddenChars("1\uFE0F")).toEqual([
      { index: 1, codePoint: "U+FE0F", reason: SELECTOR },
    ]);
  });

  test("allows accents, combining marks, line breaks and emoji sequences", () => {
    const text = [
      "ação q\u0301",
      "👨‍👩‍👧 👍🏽 ❤️ 🇧🇷 1️⃣ ❤️‍🔥 🏳️‍⚧️ 👩🏽‍🦰",
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}",
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}",
      "\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}",
    ].join("\n");
    expect(findForbiddenChars(text)).toEqual([]);
  });
});

describe("validateTitle", () => {
  test("returns the normalized, trimmed title", () => {
    expect(validateTitle("  A cac\u0327a\u0303o \r\n")).toEqual({ ok: true, title: "A cação" });
  });

  const TOO_LONG = "O título pode ter até 100 caracteres.";
  test.each([
    ["blank", " \n ", "O título é obrigatório."],
    ["multi-line", "Linha um\r\nLinha dois", "O título deve ter uma linha só."],
    ["101 graphemes", "👍🏽".repeat(101), TOO_LONG],
    ["one huge ZWJ grapheme", `😀${"\u200D😀".repeat(500)}`, TOO_LONG],
  ])("rejects a %s title", (_name, raw, error) => {
    expect(validateTitle(raw)).toEqual({ ok: false, error, forbidden: [] });
  });

  test("counts 100 emoji with skin tone as 100 characters", () => {
    const title = "👍🏽".repeat(100);
    expect(validateTitle(title)).toEqual({ ok: true, title });
  });

  test("marks forbidden chars at their index in the untrimmed text", () => {
    expect(validateTitle(" Oi\u202E")).toEqual({
      ok: false,
      error: "Há caracteres invisíveis ou de controle.",
      forbidden: [{ index: 3, codePoint: "U+202E", reason: "controle de direção do texto" }],
    });
  });
});

describe("validateBody", () => {
  test("returns the normalized, trimmed body", () => {
    expect(validateBody("\r\nUm.\r\n\r\nDois.\r\n")).toEqual({ ok: true, body: "Um.\n\nDois." });
  });

  test("accepts 20,000 code points and rejects 20,001", () => {
    const body = "a".repeat(20_000);
    expect(validateBody(body)).toEqual({ ok: true, body });
    expect(validateBody("a".repeat(20_001))).toEqual({
      ok: false,
      error: "O texto pode ter até 20.000 caracteres.",
      forbidden: [],
    });
  });

  test("rejects an empty body", () => {
    expect(validateBody(" \n ")).toEqual({
      ok: false,
      error: "O texto é obrigatório.",
      forbidden: [],
    });
  });
});

describe("countWords", () => {
  test("counts the sample text", () => {
    expect(countWords(SAMPLE_BODY)).toBe(196);
  });

  test.each([
    ["hyphen and apostrophe compounds", "soltá-lo guarda-chuva d'água d’água", 4],
    ["dialogue dashes and spaced hyphens", "— Oi – tudo - bem?\n-Sim.", 4],
    ["emoji and punctuation", "Oi 😀 !!! ... 👨‍👩‍👧", 1],
  ])("handles %s", (_name, text, count) => {
    expect(countWords(text)).toBe(count);
  });
});

describe("paragraphs and sentences", () => {
  test("split the sample text", () => {
    expect(paragraphs(SAMPLE_BODY)).toHaveLength(7);
    expect(sentences(SAMPLE_BODY)).toHaveLength(18);
    expect(firstSentence(SAMPLE_BODY)).toBe(
      "Você não usava aquele casaco desde o inverno em que a sua irmã foi embora para Lisboa.",
    );
    expect(lastSentence(SAMPLE_BODY)).toBe("Talvez fosse hora de procurar.");
  });

  test("split on ?!, ellipsis and line ends, dropping dialogue dashes", () => {
    expect(sentences("— Sério?! Não sei… Talvez\n– “Vamos?” Ela foi.")).toEqual([
      "Sério?!",
      "Não sei…",
      "Talvez",
      "“Vamos?”",
      "Ela foi.",
    ]);
  });
});
