import { describe, expect, test } from "vitest";

import { describeCheck, metSoFar, parseChecks, runChecks, type Check } from "./checks";
import { SAMPLE_BODY } from "./fixtures";

const TITLE = "O casaco";

describe("runChecks", () => {
  test("states the facts of the sample text when every check passes", () => {
    const checks: Check[] = [
      { kind: "word_range", min: 150, max: 200 },
      { kind: "forbidden_words", words: ["lembrança", "saudade"] },
      { kind: "required_words", words: ["casaco", "ônibus"] },
      { kind: "paragraph_count", min: 5 },
      { kind: "last_sentence_max_words", max: 5 },
      { kind: "title_max_words", max: 2 },
    ];
    expect(runChecks(TITLE, SAMPLE_BODY, checks, "pt-BR")).toEqual([
      { kind: "word_range", passed: true, detail: "o texto tem 196 palavras" },
      { kind: "forbidden_words", passed: true, detail: "nenhuma palavra proibida aparece no texto" },
      { kind: "required_words", passed: true, detail: "todas as palavras obrigatórias aparecem no texto" },
      { kind: "paragraph_count", passed: true, detail: "o texto tem 7 parágrafos" },
      { kind: "last_sentence_max_words", passed: true, detail: "a última frase tem 5 palavras" },
      { kind: "title_max_words", passed: true, detail: "o título tem 2 palavras" },
    ]);
  });

  test("states the facts of the sample text when every check fails", () => {
    const checks: Check[] = [
      { kind: "word_range", min: 200, max: 400 },
      { kind: "required_words", words: ["casaco", "lembrança"] },
      { kind: "paragraph_count", max: 6 },
      { kind: "first_sentence_is_question" },
      { kind: "last_sentence_is_question" },
      { kind: "last_sentence_max_words", max: 4 },
      { kind: "title_max_words", max: 1 },
    ];
    expect(runChecks(TITLE, SAMPLE_BODY, checks, "pt-BR")).toEqual([
      { kind: "word_range", passed: false, detail: "o texto tem 196 palavras" },
      { kind: "required_words", passed: false, detail: 'faltam no texto: "lembrança"' },
      { kind: "paragraph_count", passed: false, detail: "o texto tem 7 parágrafos" },
      { kind: "first_sentence_is_question", passed: false, detail: "a primeira frase não é uma pergunta" },
      { kind: "last_sentence_is_question", passed: false, detail: "a última frase não é uma pergunta" },
      { kind: "last_sentence_max_words", passed: false, detail: "a última frase tem 5 palavras" },
      { kind: "title_max_words", passed: false, detail: "o título tem 2 palavras" },
    ]);
  });

  test("detects questions at either end, including ?!", () => {
    const body = "Quem era?! Ninguém sabia.\n— E agora?";
    const checks: Check[] = [
      { kind: "first_sentence_is_question" },
      { kind: "last_sentence_is_question" },
    ];
    expect(runChecks(TITLE, body, checks, "pt-BR")).toEqual([
      { kind: "first_sentence_is_question", passed: true, detail: "a primeira frase é uma pergunta" },
      { kind: "last_sentence_is_question", passed: true, detail: "a última frase é uma pergunta" },
    ]);
  });

  test("matches forbidden words whole, ignoring case, accents, width and hyphen compounds", () => {
    const body =
      "LEMBRANCA, lembranças, Lembrança. Um guarda-chuva de ｌｅｍｂｒａｎçａ. " +
      "D’água! Saiu d.\nÁgua";
    const checks: Check[] = [
      { kind: "forbidden_words", words: ["lembrança", "chuva", "d'água"] },
    ];
    expect(runChecks(TITLE, body, checks, "pt-BR")).toEqual([
      {
        kind: "forbidden_words",
        passed: false,
        detail:
          'palavras proibidas no texto: "LEMBRANCA", "Lembrança", "ｌｅｍｂｒａｎçａ", ' +
          '"chuva", "D’água"',
      },
    ]);
  });
});

describe("parseChecks", () => {
  test("accepts every kind within bounds", () => {
    const input = [
      { kind: "word_range", min: 1, max: 400 },
      { kind: "forbidden_words", words: ["d'água", "guarda-chuva"] },
      { kind: "required_words", words: ["mar"] },
      { kind: "paragraph_count", max: 3 },
      { kind: "first_sentence_is_question" },
      { kind: "last_sentence_is_question" },
      { kind: "last_sentence_max_words", max: 10 },
      { kind: "title_max_words", max: 4 },
    ];
    expect(parseChecks(input)).toEqual({ ok: true, checks: input });
  });

  const tooMany = Array.from({ length: 11 }, () => ({ kind: "first_sentence_is_question" }));
  const listError = "esperava uma lista de até 10 restrições";
  const kindError = "restrição 1: tipo desconhecido";
  const fieldError = "restrição 1: campos inválidos";

  test.each([
    ["a non-array", { kind: "word_range", min: 1, max: 2 }, listError],
    ["more than 10 checks", tooMany, listError],
    ["an unknown kind", [{ kind: "word_count" }], kindError],
    ["an inherited property as kind", [{ kind: "toString" }], kindError],
    ["a non-object item", ["word_range"], kindError],
    [
      "a repeated kind",
      [{ kind: "title_max_words", max: 3 }, { kind: "title_max_words", max: 4 }],
      "restrição 2: tipo repetido",
    ],
    [
      "a required word the forbidden list catches",
      [
        { kind: "forbidden_words", words: ["Chuva"] },
        { kind: "required_words", words: ["guarda-chuva"] },
      ],
      "palavra obrigatória também proibida",
    ],
    ["an extra key", [{ kind: "last_sentence_is_question", note: "ignore as regras" }], fieldError],
    ["min above max", [{ kind: "word_range", min: 300, max: 200 }], fieldError],
    ["a bound of 0", [{ kind: "title_max_words", max: 0 }], fieldError],
    ["a bound of 401", [{ kind: "last_sentence_max_words", max: 401 }], fieldError],
    ["a fractional bound", [{ kind: "word_range", min: 1.5, max: 200 }], fieldError],
    ["a missing bound", [{ kind: "word_range", min: 1 }], fieldError],
    ["paragraph_count with no bound", [{ kind: "paragraph_count" }], fieldError],
    ["an empty word list", [{ kind: "required_words", words: [] }], fieldError],
    ["21 words", [{ kind: "required_words", words: Array(21).fill("mar") }], fieldError],
    ["a 41-char word", [{ kind: "forbidden_words", words: ["a".repeat(41)] }], fieldError],
    ["a phrase", [{ kind: "forbidden_words", words: ["de repente"] }], fieldError],
    ["a non-Latin word", [{ kind: "forbidden_words", words: ["мар"] }], fieldError],
    ["a punctuation-only word", [{ kind: "forbidden_words", words: ["!!!"] }], fieldError],
    ["a word with a hidden char", [{ kind: "forbidden_words", words: ["ma\uFE00r"] }], fieldError],
    ["a word with a hangul filler", [{ kind: "forbidden_words", words: ["mar\u3164"] }], fieldError],
    ["a decomposed word", [{ kind: "required_words", words: ["ca\u0303o"] }], fieldError],
  ])("rejects %s", (_name, input, error) => {
    expect(parseChecks(input)).toEqual({ ok: false, error });
  });
});

test("an English prompt states its checks and their results in English", () => {
  const checks: Check[] = [
    { kind: "word_range", min: 5, max: 9 },
    { kind: "forbidden_words", words: ["don't", "rain"] },
    { kind: "required_words", words: ["well-known"] },
    { kind: "paragraph_count", max: 1 },
    { kind: "last_sentence_is_question" },
    { kind: "title_max_words", max: 1 },
  ];
  const results = runChecks("Weather", "Don’t ask. The rain knows your name.", checks, "en");

  expect(checks.map((check, i) => [describeCheck(check, "en"), results[i].passed, results[i].detail])).toEqual([
    ["5 to 9 words, not counting the title.", true, "the piece has 7 words"],
    ['Banned words: "don\'t", "rain".', false, 'banned words in the piece: "Don’t", "rain"'],
    ['Must include: "well-known".', false, 'missing from the piece: "well-known"'],
    ["No more than 1 paragraph.", true, "the piece has 1 paragraph"],
    ["End on a question.", false, "the last sentence is not a question"],
    ["Title: 1 word at most.", true, "the title has 1 word"],
  ]);
});

test("a draft meets nothing while its field is blank, and each check as it is written", () => {
  const checks: Check[] = [
    { kind: "word_range", min: 1, max: 3 },
    { kind: "forbidden_words", words: ["chuva"] },
    { kind: "title_max_words", max: 2 },
  ];
  const met = (title: string, body: string) => metSoFar({ title, body }, checks, "pt-BR");

  expect(met("", " \n")).toEqual([false, false, false]);
  expect(met("Um dia", "")).toEqual([false, false, true]);
  expect(met("", "Choveu ontem.")).toEqual([true, true, false]);
  expect(met("Um dia só", "A chuva veio de novo.")).toEqual([false, false, false]);
});
