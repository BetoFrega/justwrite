import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, Outlet } from "react-router";
import { expect, test } from "vitest";

import type { Language } from "~/domain/language";
import { LegalPage } from "./page";

function render(language: Language, name: "Privacy" | "Terms") {
  const Page = () => <LegalPage name={name} />;
  const Stub = createRoutesStub([{ id: "root", path: "/", Component: Outlet, children: [{ index: true, Component: Page }] }]);
  return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { root: { language } } }} />);
}
const count = (html: string, tag: string) => html.split(`<${tag}>`).length;

test("each document opens in the reader's language, with the contact address", () => {
  expect(render("pt-BR", "Privacy")).toContain("<h1>Política de privacidade</h1>");
  expect(render("en", "Privacy")).toContain("<h1>Privacy policy</h1>");
  expect(render("pt-BR", "Terms")).toContain("<h1>Termos de uso</h1>");
  expect(render("en", "Terms")).toContain("<h1>Terms of use</h1>");
  expect(render("en", "Terms")).toContain('href="mailto:contato@frega.dev"');
});

test.each(["Privacy", "Terms"] as const)("%s has the same sections, paragraphs and list items in both languages", (name) => {
  const pt = render("pt-BR", name);
  const en = render("en", name);

  for (const tag of ["h2", "p", "li"]) expect(count(en, tag), tag).toBe(count(pt, tag));
});
