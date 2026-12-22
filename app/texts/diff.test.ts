import { expect, test } from "vitest";

import { type Change, diffTexts } from "./diff";

const without = (kind: Change["kind"], changes: Change[]) =>
  changes.filter((c) => c.kind !== kind).map((c) => c.text).join("");

test("a rewritten sentence comes out as one phrase removed and one added", () => {
  expect(diffTexts("Ele pergunta. Digo que não sei. No balcão, 210.", "Ele pergunta. Invento um filho. No balcão, 210.")).toEqual([
    { kind: "same", text: "Ele pergunta. " },
    { kind: "removed", text: "Digo que não sei." },
    { kind: "added", text: "Invento um filho." },
    { kind: "same", text: " No balcão, 210." },
  ]);
});

test("equal texts have no change, and a new paragraph is only added", () => {
  expect(diffTexts("Choveu.", "Choveu.")).toEqual([{ kind: "same", text: "Choveu." }]);
  expect(diffTexts("Choveu.", "Choveu.\n\nMuito.")).toEqual([
    { kind: "same", text: "Choveu." },
    { kind: "added", text: "\n\nMuito." },
  ]);
  expect(diffTexts("", "Oi.")).toEqual([{ kind: "added", text: "Oi." }]);
});

test("the pieces always join back into both texts, also when long texts are compared by line", () => {
  const long = (word: string) => Array.from({ length: 2_500 }, (_, i) => `${word}${i}`).join(" ");
  const pairs = [
    ["a b c\n\nd e", "a x c\nd  e f"],
    ["um dois três", "três dois um"],
    [`Igual.\n${long("a")}`, `Igual.\n${long("b")}`],
  ];
  for (const [before, after] of pairs) {
    const changes = diffTexts(before, after);
    expect(without("added", changes)).toBe(before);
    expect(without("removed", changes)).toBe(after);
  }
});
