import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

import Home from "./home";
import type { Route } from "./+types/home";

type LoaderData = Route.ComponentProps["loaderData"];
type ActionData = Route.ComponentProps["actionData"];

function render(loaderData: LoaderData, actionData?: ActionData) {
  const Stub = createRoutesStub([{ id: "home", path: "/", Component: Home as never }]);
  const hydrationData = { loaderData: { home: loaderData }, actionData: actionData && { home: actionData } };
  return renderToStaticMarkup(<Stub hydrationData={hydrationData} />);
}
const signedOut = (loginFailed = false) => render({ user: null, loginFailed, today: null });

const TODAY = {
  prompt: { id: 7, theme: "Um guarda-chuva esquecido.", constraints: ["Entre 100 e 200 palavras."] },
  text: { id: 3, title: "Chuva", body: "Rascunho salvo.", state: { status: "draft" as const } },
};
const signedIn = (actionData?: ActionData) =>
  render({ user: { name: "Ana <b>", credits: 3 }, loginFailed: false, today: TODAY }, actionData);

test("signed out, home shows the app name and the GitHub sign-in button", () => {
  const html = signedOut();

  expect(html).toMatch(/<h1[^>]*>justwrite<\/h1>/);
  expect(html).toContain("Treino diário de escrita criativa.");
  expect(html).toContain("Entrar com GitHub");
  expect(html).not.toContain("Sair");
  expect(html).not.toContain("Não deu para entrar");
});

test("after a failed sign-in, home shows a message to try again", () => {
  expect(signedOut(true)).toContain("Não deu para entrar com o GitHub. Tente de novo.");
});

test("signed in, home shows today's prompt and the editor with the saved draft", () => {
  const html = signedIn();

  expect(html).toContain("Ana &lt;b&gt; · 3 créditos");
  expect(html).toContain("Sair");
  expect(html).not.toContain("Entrar com GitHub");
  expect(html).toContain('<a href="/textos" data-discover="true">Meus textos</a>');
  expect(html).toContain("<h2>Um guarda-chuva esquecido.</h2><ul><li>Entre 100 e 200 palavras.</li></ul>");
  expect(html).toContain('href="/textos/3" data-discover="true">Rascunho, ainda não enviado</a>');
  expect(html).toContain('<input type="hidden" name="promptId" value="7"/>');
  expect(html).toContain('<input name="title" value="Chuva"/>');
  expect(html).toContain(">Rascunho salvo.</textarea>");
  expect(html).toContain('<button type="submit" value="enviar" name="intent">Enviar versão</button>');
});

test("when today's prompt changed, home says so and keeps what the user typed", () => {
  const mismatch = { mismatch: {} } as Extract<NonNullable<ActionData>["result"], { mismatch: unknown }>;
  const html = signedIn({ intent: "enviar", draft: { title: "Novo", body: "Digitado agora." }, result: mismatch });

  expect(html).toContain('<p role="alert">O prompt do dia mudou. Confira as restrições antes de enviar.</p>');
  expect(html).toContain('<input name="title" value="Novo"/>');
  expect(html).toContain(">Digitado agora.</textarea>");
});

test("a refused send marks each forbidden character", () => {
  const forbidden = [{ index: 2, codePoint: "U+200B", reason: "caractere invisível" }];
  const result = { error: "Há caracteres invisíveis ou de controle.", field: "title" as const, forbidden };
  const html = signedIn({ intent: "enviar", draft: { title: "Oi\u200B", body: "" }, result });

  expect(html).toContain("<p>Há caracteres invisíveis ou de controle.</p>");
  expect(html).toContain("<li>Título, posição 3: caractere invisível (U+200B)</li>");
});
