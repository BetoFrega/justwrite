import { expect, test } from "vitest";

import { LANGUAGES } from "~/domain/language";
import { type BeatName, waitOrder } from "./beats";
import { LINES, observe } from "./lines";

const orders = (can: (name: BeatName) => boolean) =>
  LANGUAGES.flatMap((language) => Array.from({ length: 50 }, (_, seed) => waitOrder(can, language, seed)));

test("a usual wait shows the title, something from the piece and a glance; jokes about the delay come last", () => {
  for (const order of orders(() => true)) {
    expect(order[0]).toBe("title");
    expect(["repeated", "long", "commas", "adverb"]).toContain(order[1]);
    expect(["brows", "look", "peek", "lost"]).toContain(order[2]);
    expect(order.slice(-3)).toEqual(["last", "note", "minute"]);
    expect(new Set(order).size).toBe(21);
  }
});

test("a wait shows only the beats its piece allows, even when it has no words", () => {
  for (const order of orders((name) => name === "look" || name === "minute")) expect(order).toEqual(["look", "minute"]);
  for (const order of orders((name) => name !== "title" && name !== "commas")) {
    expect(order[0]).toBe("look");
    expect(order).not.toContain("commas");
    expect(new Set(order).size).toBe(order.length);
  }
});

test("the same wait keeps its order and waits differ", () => {
  expect(waitOrder(() => true, "en", 501)).toEqual(waitOrder(() => true, "en", 501));
  expect(new Set(orders(() => true).map((order) => order.slice(1, 3).join())).size).toBeGreaterThan(8);
});

test("a repeated word counts whatever its case or apostrophe, and common words do not", () => {
  const seen = observe("", "A Coisa caiu. Essa coisa, você disse, é uma coisa para você. Você viu?", "pt-BR");
  expect(seen.repeated?.map(({ at }) => at)).toEqual([2, 19, 44]);
  expect(observe("", "I don't. You don’t. We don't.", "en").repeated).toBeUndefined();
  expect(observe("", "Gosto do gato. O gato dorme.", "pt-BR").repeated).toBeUndefined();
});

test("a word that only looks like an adverb is not one", () => {
  expect(observe("", "Experimente. Clemente. Virou lentamente.", "pt-BR").adverb?.text).toBe("lentamente");
  expect(observe("", "Kimberly met a friendly bully, slowly.", "en").adverb?.text).toBe("slowly");
});

test("a list with dashes is not dialogue", () => {
  expect(observe("", "- leite\n- pão", "pt-BR").speech).toBeUndefined();
  expect(observe("", "Ela parou.\n— Você vem comigo?", "pt-BR").speech).toEqual({ at: 11, length: 18 });
});

test.each(["", " ", "Sem título", "untitled"])("title %j is not worth liking", (title) => {
  expect(observe(title, "Oi.", "pt-BR").title).toBe(false);
});

test("lines count the commas again, one more, in words or in digits", () => {
  expect(LINES["pt-BR"].commas(7)).toEqual(["Contou sete vírgulas.", "Recontou, deu oito.", "Elas se mexem."]);
  expect(LINES.en.commas(12)).toEqual(["He counted 12 commas.", "Then 13.", "They’re moving."]);
});
