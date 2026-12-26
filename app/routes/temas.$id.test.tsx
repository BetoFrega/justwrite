import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

import ThemePage, { meta } from "./temas.$id";
import type { Route } from "./+types/temas.$id";

type LoaderData = Route.ComponentProps["loaderData"];

const theme = (todays: boolean): LoaderData => ({
  prompt: {
    id: 7,
    language: "pt-BR",
    theme: "Um guarda-chuva esquecido.",
    constraints: ["Entre 100 e 200 palavras."],
    checks: [{ kind: "word_range", min: 100, max: 200 }],
    wordRange: { min: 100, max: 200 },
    day: new Date("2026-12-19T15:00:00Z"),
    todays,
  },
  count: 0,
  reading: null,
  mineId: undefined,
  hasDraft: false,
  writeAt: undefined,
  canStart: false,
});

function render(loaderData: LoaderData) {
  const Stub = createRoutesStub([{ id: "tema", path: "/", Component: ThemePage as never }]);
  return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { tema: loaderData } }} />);
}

test("only today's theme is labelled as today's; an earlier one shows its day", () => {
  expect(render(theme(true))).toContain("<b>sáb, 19 dez</b><span>tema de hoje</span>");
  expect(render(theme(false))).toContain("<b>sáb, 19 dez</b></p>");
});

test("the page is titled with its theme, so tabs and history tell themes apart", () => {
  expect(meta({ matches: [], loaderData: theme(false) } as unknown as Route.MetaArgs)).toEqual([{ title: "Um guarda-chuva esquecido. · justwrite" }]);
});

test("a subscriber can start a past theme, with or without public texts in it (JW-007 v2)", () => {
  const starts = (changes: Partial<LoaderData>) => render({ ...theme(false), ...changes }).includes('value="escrever"');
  expect(starts({ canStart: true })).toBe(true);
  expect(starts({ canStart: true, count: 2 })).toBe(true);
  expect(render({ ...theme(false), canStart: true, count: 2 })).toContain("Ler agora ou escrever antes?");
  expect(starts({ count: 2 })).toBe(false);
});

test("a theme the reader wrote for leads back to their text", () => {
  expect(render({ ...theme(false), mineId: 5 })).toContain('href="/textos/5"');
});
