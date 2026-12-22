import { expect, test } from "vitest";

import { markPassages } from "./passages";

test("quotes are numbered where they sit, overlapping ones included", () => {
  expect(markPassages("O bilhete rasgado em quatro.", ["rasgado em quatro", "", "não está aqui", "bilhete rasgado"])).toEqual([
    { text: "O ", marks: [], ends: [] },
    { text: "bilhete ", marks: [4], ends: [] },
    { text: "rasgado", marks: [1, 4], ends: [4] },
    { text: " em quatro", marks: [1], ends: [1] },
    { text: ".", marks: [], ends: [] },
  ]);
});

test("a text with nothing quoted is one passage", () => {
  expect(markPassages("Choveu.", [])).toEqual([{ text: "Choveu.", marks: [], ends: [] }]);
});
