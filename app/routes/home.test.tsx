import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import Home from "./home";
import type { Route } from "./+types/home";

const render = (user: { name: string } | null, loginFailed = false) =>
  renderToStaticMarkup(<Home {...({ loaderData: { user, loginFailed } } as Route.ComponentProps)} />);

test("signed out, home shows the app name and the GitHub sign-in button", () => {
  const html = render(null);

  expect(html).toMatch(/<h1[^>]*>justwrite<\/h1>/);
  expect(html).toContain("Treino diário de escrita criativa.");
  expect(html).toContain("Entrar com GitHub");
  expect(html).not.toContain("Sair");
  expect(html).not.toContain("Não deu para entrar");
});

test("after a failed sign-in, home shows a message to try again", () => {
  expect(render(null, true)).toContain("Não deu para entrar com o GitHub. Tente de novo.");
});

test("signed in, home shows the user's name and a sign-out button instead", () => {
  const html = render({ name: "Ana <b>" });

  expect(html).toContain("Ana &lt;b&gt;");
  expect(html).toContain("Sair");
  expect(html).not.toContain("Entrar com GitHub");
});
