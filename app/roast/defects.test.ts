import { expect, test } from "vitest";

import { findDefects } from "./defects";
import type { Roast } from "./roast";

const TEXT = {
  title: "Bolso esquerdo",
  body: "Você o tira do cabide. O bolso não esquece. Na capa, em inglês: The end of the story. Ele disse entreguar.",
};
const roastWith = (prose: Partial<Pick<Roast, "comentario" | "fecho">>, sugestoes: string[] = ["Corte o fim."]): Roast => ({
  nivel: "avancado",
  comentario: "Bom começo.",
  restricoes: [{ cumprida: true, motivo: "Segunda pessoa do começo ao fim.", trecho: "" }],
  sugestoes: sugestoes.map((texto) => ({ texto, trecho: "" })),
  fecho: "Continue!",
  ...prose,
});

test("the defects seen in the open-model bake-off are found, by field", () => {
  const roast = roastWith(
    // GLM, cut at the 600-character cap.
    { comentario: "A ambiguidade sustenta sozinha e você quase explica demais. E 'aWeek" },
    [
      "Não precisa começar com 'Você': parece um.robot repetindo.",
      "Você o tira do cabide.", // DeepSeek: a sentence of the text as a suggestion
      "Use a kind of frase mais curta.",
    ],
  );

  expect(findDefects(roast, TEXT, "pt-BR")).toEqual([
    { field: "comentario", kind: "cut" },
    { field: "comentario", kind: "token" },
    { field: "sugestoes[0].texto", kind: "token" },
    { field: "sugestoes[1].texto", kind: "echo" },
    { field: "sugestoes[2].texto", kind: "token" },
  ]);
});

test("honest pt-BR prose has no defects, even quoting the writer's English or typos", () => {
  const roast = roastWith(
    {
      comentario:
        "Editor aqui: 'O bolso não esquece.' fecha bem — e o “The end” da capa é seu, não meu. Você escreveu “entreguar”…",
      fecho: "Publique isso, que o bolso é seu! 🧥",
    },
    [
      "Troque 'mais estreitos e mais certos' por um adjetivo só (um, não dois).",
      "Corte o 'Ninguém o reclama.'",
      "Mostre o peso no bolso, sem nomear o objeto: é o que segura o mistério?",
    ],
  );

  expect(findDefects(roast, TEXT, "pt-BR")).toEqual([]);
});
