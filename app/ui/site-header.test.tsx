import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test, vi } from "vitest";

import { shouldRevalidate } from "~/root";
import { SiteHeader } from "./site-header";

const ME = { credits: 3, freeLeft: 1, planLeft: 0, sells: true, owner: false, toReview: 0 };

function header(me: typeof ME | null, path = "/") {
  const Stub = createRoutesStub([{ id: "root", path: "*", Component: SiteHeader }]);
  return renderToStaticMarkup(<Stub initialEntries={[path]} hydrationData={{ loaderData: { root: { language: "pt-BR", me } } }} />);
}

test("signed in, every page leads to the places of the site and says what is left for roasts", () => {
  const html = header(ME, "/privacidade");

  for (const place of ["/", "/textos", "/temas", "/conta"]) expect(html).toContain(`href="${place}"`);
  expect(html).toContain('<a href="/creditos" data-discover="true">1 grátis · 3 créditos</a>');
  expect(html).not.toContain("denúncias");
});

test("the balance leaves out a used free roast, and leads nowhere while credits are not for sale (JW-141 v1)", () => {
  expect(header({ ...ME, freeLeft: 0, sells: false })).toContain("<span>3 créditos</span>");
  expect(header({ ...ME, planLeft: 2, sells: false })).toContain("<span>1 grátis · 2 da assinatura · 3 créditos</span>");
});

test("the credits pages are part of the account", () => {
  expect(header(ME, "/creditos/reembolso/1")).toMatch(/<a[^>]*aria-current="page"[^>]*>conta<\/a>/);
  expect(header(ME, "/textos")).not.toMatch(/<a[^>]*aria-current="page"[^>]*>conta<\/a>/);
});

test("the owner reaches the reports even with none waiting, and sees how many wait", () => {
  expect(header({ ...ME, owner: true })).toContain(">denúncias</a>");
  expect(header({ ...ME, owner: true, toReview: 2 })).toContain(">denúncias (2)</a>");
});

test("signed out, pages other than the entrance lead to it", () => {
  expect(header(null, "/termos")).toContain('<a href="/" data-discover="true">Entrar</a>');
  expect(header(null)).not.toContain("Entrar");
  expect(header(null)).not.toContain("<nav");
});

test("the balance loads again after a form, on another page or when a page refreshes, never at the editor's risk", () => {
  const url = (search: string) => new URL(`https://x/textos/1${search}`);
  const loads = (args: object, onLine = true) => {
    vi.stubGlobal("navigator", { onLine });
    const at = { currentUrl: url("?versao=1"), nextUrl: url("?versao=1"), defaultShouldRevalidate: true };
    return shouldRevalidate({ ...at, ...args } as never);
  };

  expect(loads({ formMethod: "POST" })).toBe(true);
  expect(loads({})).toBe(true);
  expect(loads({ nextUrl: new URL("https://x/") })).toBe(true);
  expect(loads({ nextUrl: url("?versao=2") })).toBe(false);
  expect(loads({}, false)).toBe(false);
  expect(loads({ formMethod: "POST", actionResult: { outcome: { error: "roast_unknown" } } })).toBe(false);
  expect(loads({ formMethod: "POST", actionResult: { result: { error: "title_missing" } } })).toBe(false);
  vi.unstubAllGlobals();
});
