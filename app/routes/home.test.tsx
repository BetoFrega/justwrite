import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, Outlet } from "react-router";
import { expect, test } from "vitest";

import type { TextState } from "~/texts/texts.server";
import Home, { shouldRevalidate } from "./home";
import type { Route } from "./+types/home";

type LoaderData = Route.ComponentProps["loaderData"];
type SignedIn = Extract<LoaderData, { user: object }>;
type Today = SignedIn["today"];
type Unfinished = SignedIn["unfinished"];
type ActionData = Route.ComponentProps["actionData"];

function render(loaderData: LoaderData, actionData?: ActionData) {
  const Stub = createRoutesStub([{ id: "home", path: "/", Component: Home as never }]);
  const hydrationData = { loaderData: { home: loaderData }, actionData: actionData && { home: actionData } };
  return renderToStaticMarkup(<Stub hydrationData={hydrationData} />);
}
const ANSWERED = { address: "ana@x.com", provider: "github" as const, reminder: false, answered: true, paused: false };
const PROMPT = {
  id: 7,
  language: "pt-BR" as const,
  theme: "Um guarda-chuva esquecido.",
  constraints: ["Entre 100 e 200 palavras."],
  checks: [{ kind: "word_range" as const, min: 100, max: 200 }],
  wordRange: { min: 100, max: 200 },
  day: new Date("2026-12-19T15:00:00Z"),
  closesAt: new Date("2026-12-22T11:00:00Z"),
};
const signedOut = (failed = false, google = false, back?: string) =>
  render({ user: null, google, failed, back, today: { prompt: PROMPT, text: null, publicCount: 0, waived: false } });

const TODAY = {
  prompt: PROMPT,
  publicCount: 0,
  waived: false,
  text: { id: 3, title: "Chuva", body: "Choveu ontem.", state: { status: "draft" as const, closesAt: null }, latest: undefined },
};
/** What home knows of the last version sent, by default with no roast yet. */
const LATEST = { number: 1, title: "Chuva", changed: false, reading: false, score: undefined };
const signedIn = (actionData?: ActionData) =>
  render({ user: { id: "ana", name: "Ana <b>", credits: 3, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today: TODAY }, actionData);

test("signed out, home shows today's prompt, what the practice is and the GitHub sign-in button", () => {
  const html = signedOut();

  expect(html).toContain('aria-label="justwrite"');
  expect(html).toContain("<h1>Escreva um texto curto por dia.</h1>");
  expect(html).toContain('<p class="tema">Um guarda-chuva esquecido.</p>');
  expect(html).toContain("<b>sáb, 19 dez</b>");
  expect(html).toContain('Restrições de hoje</h2><ol class="regras papel"><li>Entre 100 e 200 palavras.</li></ol>');
  expect(html).toContain('<button type="button" class="btn">Entrar com GitHub</button>');
  expect(html).not.toContain("Google");
  expect(html).toContain("Seu texto é privado até você decidir publicar.");
  expect(html).toContain('concorda com os <a href="/termos" data-discover="true">Termos de uso</a>');
  expect(html).toContain("<mark>como quem guarda um segredo que ainda não entendeu</mark>");
  expect(html).not.toContain("Sair");
  expect(html).not.toContain("Não deu para entrar");
});

test("with Google configured, it is offered first", () => {
  const html = signedOut(false, true);

  expect(html).toContain('class="btn">Entrar com Google</button><button type="button" class="btn vazado">Entrar com GitHub</button>');
});

test("after a failed sign-in, home shows a message to try again", () => {
  expect(signedOut(true)).toContain("Não deu para entrar. Tente de novo.");
});

test("signed in, home shows today's prompt and the editor with the saved draft", () => {
  const html = signedIn();

  expect(html).toContain('<span class="nome">Ana &lt;b&gt;</span><span>3 créditos</span>');
  expect(html).toContain("Sair");
  expect(html).not.toContain("Entrar com GitHub");
  expect(html).toContain('href="/textos" data-discover="true">meus textos</a>');
  expect(html).toContain('<h1 class="tema">Um guarda-chuva esquecido.</h1>');
  expect(html).toContain('<ol class="regras" aria-label="Restrições"><li><span>Entre 100 e 200 palavras.</span></li></ol>');
  expect(html).toContain("<p>Rascunho, ainda não enviado</p>");
  expect(html).not.toContain('href="/textos/3');
  expect(html).toContain('<input type="hidden" name="promptId" value="7"/>');
  expect(html).toContain('<input class="titulo" form="rascunho" placeholder="Título" name="title" value="Chuva"/>');
  expect(html).toContain(">Choveu ontem.</textarea>");
  expect(html).toContain('<button type="submit" form="rascunho" value="enviar" class="btn" name="intent">Enviar versão</button>');
  expect(html).toContain('<p class="sr-only">2 palavras, abaixo da faixa de 100 a 200.</p>');
});

test("the editor marks the constraints the draft already meets, and says which ones wait for the roast", () => {
  const prompt = {
    ...PROMPT,
    constraints: ["Entre 2 e 9 palavras.", "Palavras proibidas: \"ontem\".", "Sem diálogo."],
    checks: [{ kind: "word_range" as const, min: 2, max: 9 }, { kind: "forbidden_words" as const, words: ["ontem"] }],
  };
  const html = render({ user: { id: "ana", name: "Ana", credits: 3, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today: { ...TODAY, prompt } });

  expect(html).toContain('3 restrições, 1 já cumprida</summary>');
  expect(html).toContain('<li><span>Entre 2 e 9 palavras.</span><span class="ok" role="img" aria-label="Já cumprida"></span></li>');
  expect(html).toContain("ontem&quot;.</span></li><li><span>Sem diálogo.</span></li>");
  expect(html).toContain("As 2 primeiras são marcadas enquanto você escreve. A última depende da crítica.");
});

test("when today's prompt changed, home says so and keeps what the user typed", () => {
  const mismatch = { mismatch: {} } as Extract<NonNullable<ActionData>["result"], { mismatch: unknown }>;
  const html = signedIn({ intent: "enviar", draft: { title: "Novo", body: "Digitado agora." }, result: mismatch });

  expect(html).toContain('<p role="alert">O tema do dia mudou. Confira as restrições antes de enviar.</p>');
  expect(html).toContain('<input class="titulo" form="rascunho" placeholder="Título" name="title" value="Novo"/>');
  expect(html).toContain(">Digitado agora.</textarea>");
});

test("a refused send marks each forbidden character", () => {
  const forbidden = [{ index: 2, codePoint: "U+200B", reason: "invisible" as const }];
  const result = { error: "forbidden_chars" as const, field: "title" as const, forbidden };
  const html = signedIn({ intent: "enviar", draft: { title: "Oi\u200B", body: "" }, result });

  expect(html).toContain('<div role="alert"><p>Há caracteres invisíveis ou de controle. </p>');
  expect(html).toContain("<li>Título, posição 3: caractere invisível (U+200B)</li>");
});

test("with the page in English, a Portuguese prompt is marked as such and dates name their time zone", () => {
  const Stub = createRoutesStub([
    { id: "root", path: "/", Component: Outlet, children: [{ id: "home", index: true, Component: Home as never }] },
  ]);
  const page = (language: "en" | "pt-BR", state: TextState) => {
    const today = { ...TODAY, prompt: { ...PROMPT, language }, text: { ...TODAY.text, state } };
    const home: LoaderData = { user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today };
    return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { root: { language: "en" }, home } }} />);
  };
  const locksAt = new Date("2026-12-22T15:00:00Z");
  const portuguese = page("pt-BR", { status: "locked", firstSentAt: locksAt, locksAt });
  const english = page("en", { status: "draft", closesAt: null });

  expect(portuguese).toContain('<h1 class="tema" lang="pt-BR">');
  expect(portuguese).toContain("<b>Sat, Dec 19</b>");
  expect(portuguese).toContain("Locked since Dec 22, 12:00 PM GMT-3");
  expect(portuguese).toContain("<span>1 credit</span>");
  expect(english).toContain('<h1 class="tema">');
  expect(english).toContain('<p class="sr-only">2 words, below the 100 to 200 range.</p>');
  expect(english).toContain('name="intent">Submit version</button>');
});

test("a text already sent shows no editor: it leads to its latest version, by that version's title", () => {
  const page = (state: TextState) => {
    const text = { ...TODAY.text, title: "Mexido depois", state, latest: { ...LATEST, number: 2 } };
    return render({ user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today: { ...TODAY, text } });
  };
  const times = { firstSentAt: PROMPT.day, locksAt: PROMPT.day };
  const open = page({ status: "open", ...times });
  const locked = page({ status: "locked", ...times });

  expect(open).toContain('<h2 class="titulo">Chuva</h2>');
  expect(open).toContain('href="/textos/3?versao=2" data-discover="true">Pedir a crítica da versão 2</a>');
  expect(open).not.toContain("<textarea");
  expect(locked).toContain('href="/textos/3?versao=2" data-discover="true">Ler o texto e as críticas</a>');
  expect(locked).toContain('<h2 class="titulo">Chuva</h2>');
  expect(locked).not.toContain("Mexido depois");
});

test("a text already sent has one next step, by what its last version still lacks", () => {
  const page = (latest: Partial<NonNullable<NonNullable<Today["text"]>["latest"]>>) => {
    const state = { status: "open" as const, firstSentAt: PROMPT.day, locksAt: PROMPT.day };
    const text = { ...TODAY.text, state, latest: { ...LATEST, ...latest } };
    return render({ user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today: { ...TODAY, text } }).match(/<div class="seguir">.*?<\/div>/s)![0];
  };
  const score = { met: 1, total: 2 };

  expect(page({ score })).toContain("1 de 2 restrições cumpridas");
  expect(page({ score })).toContain('<a class="btn" href="/textos/3?versao=1&amp;ver=critica" data-discover="true">Ver a crítica e reescrever</a>');
  expect(page({ score, changed: true })).toContain(">Continuar o rascunho</a>");
  expect(page({ reading: true, changed: true })).toContain("ver=critica");
});

test("before the first send, home says until when, what follows and what a roast costs", () => {
  const closesAt = new Date("2026-12-22T15:00:00Z");
  const page = (today: Partial<Today>, balance = { credits: 3, freeLeft: 1 }) =>
    render({
      user: { id: "ana", name: "Ana", toReview: 0, ...balance },
      unfinished: null,
      mail: ANSWERED,
      emailNotice: false,
      otherSignIn: null,
      today: { ...TODAY, prompt: { ...PROMPT, closesAt }, ...today },
    });
  const state = (status: "open" | "locked") => ({ ...TODAY.text, state: { status, firstSentAt: closesAt, locksAt: closesAt }, latest: LATEST });
  const nothing = page({ text: undefined });
  const draft = page({ text: { ...TODAY.text, state: { status: "draft", closesAt } } });
  const open = page({ text: state("open") }, { credits: 2, freeLeft: 0 });

  expect(nothing).toContain("<p>Você tem 1 crítica grátis hoje. </p><details><summary>Prazos e créditos</summary>");
  expect(nothing).toContain("<p>Comece hoje e envie até 22 dez, 12:00</p>");
  expect(nothing).toContain("Depois do primeiro envio, você tem 24 horas");
  expect(nothing).toContain("Cada crítica a mais custa 1 crédito, e você tem 3.");
  expect(draft).toContain("<p>Rascunho, ainda não enviado. Envie até 22 dez, 12:00</p>");
  expect(draft).not.toContain("Comece hoje");
  expect(open).toContain("Aceita novas versões e críticas até 22 dez, 12:00");
  expect(open).not.toContain("Depois do primeiro envio");
  expect(open).toContain("Você já usou a crítica grátis de hoje. Cada crítica a mais custa 1 crédito, e você tem 2.");
  expect(page({ text: undefined }, { credits: 0, freeLeft: 0 })).toContain("<p>Amanhã tem outra.</p>");
  expect(page({ text: state("locked") })).not.toContain("crítica grátis");
});

test("a link that needs an account is explained at the sign-in", () => {
  expect(signedOut(false, false, "/textos")).toContain("Entre para abrir a página deste link.");
  expect(signedOut()).not.toContain("página deste link");
});

test("a refused send keeps the page's prompt; a changed prompt loads the new one", () => {
  const reloads = (result?: object) =>
    shouldRevalidate({ actionResult: result && { result }, defaultShouldRevalidate: true } as never);

  expect(reloads({ error: "title_missing" })).toBe(false);
  expect(reloads({ error: "not_sent" })).toBe(false);
  expect(reloads({ mismatch: {} })).toBe(true);
  expect(reloads()).toBe(true);
});

test("signed out during a send, the editor keeps the text and offers to sign in on another tab", () => {
  const html = signedIn({ intent: "enviar", draft: { title: "Chuva", body: "Mais." }, result: { error: "signed_out" } });

  expect(html).toContain(">Mais.</textarea>");
  expect(html).toContain('<a href="/" target="_blank" rel="noreferrer">Entrar em outra aba</a>');
});

test("a text for an earlier theme that still takes work leads the page, until its deadline", () => {
  const page = (unfinished: Partial<NonNullable<Unfinished>>, freeLeft = 1) =>
    render({
      user: { id: "ana", name: "Ana", credits: 1, freeLeft, toReview: 0 },
      mail: ANSWERED,
      emailNotice: false,
      otherSignIn: null,
      unfinished: { id: 2, title: "Bilhete", language: "pt-BR", sent: true, until: new Date("2026-12-20T12:12:00Z"), ...unfinished },
      today: TODAY,
    });
  const sent = page({});
  const draft = page({ sent: false, title: "" });

  expect(sent).toContain("Bilhete</strong> aceita novas versões até amanhã, 09:12. A crítica grátis de hoje serve para ele.");
  expect(sent).toContain('href="/textos/2" data-discover="true">Continuar este texto</a>');
  expect(page({}, 0)).not.toContain("serve para ele");
  expect(draft).toContain("ainda não foi enviado. Envie até amanhã, 09:12.");
  expect(draft).not.toContain("serve para ele");
  expect(page({ sent: false, until: null })).toContain("Bilhete</strong> ainda não foi enviado.");
});

test("a new account learns it may be a second one, with the way to join them", () => {
  const page = (otherSignIn: SignedIn["otherSignIn"]) =>
    render({ user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn, today: TODAY });

  expect(page("github")).toContain('Já escrevia aqui pelo GitHub?</p><a href="/conta" data-discover="true">Juntar as contas</a>');
  expect(page(null)).not.toContain("Esta conta é nova");
});

test("others' texts are offered only after the writer sent theirs", () => {
  const page = (latest?: typeof LATEST) =>
    render({
      user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 },
      unfinished: null,
      mail: ANSWERED,
      emailNotice: false,
      otherSignIn: null,
      today: { ...TODAY, publicCount: 2, text: { ...TODAY.text, latest } },
    });

  expect(page()).not.toContain('href="/temas/7"');
  expect(page(LATEST)).toContain('href="/temas/7"');
});

test("who gave today's theme up gets no editor, and a way to what others wrote", () => {
  const today = { ...TODAY, text: undefined, publicCount: 2, waived: true };
  const html = render({ user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 }, unfinished: null, mail: ANSWERED, emailNotice: false, otherSignIn: null, today });

  expect(html).toContain("Você não escreve mais para este tema.");
  expect(html).toContain('href="/temas/7" data-discover="true">Ler os 2 textos públicos deste tema</a>');
  expect(html).not.toContain("<textarea");
  expect(html).not.toContain("crítica grátis");
});

test("the reminder is offered until answered, and says where it goes or who confirms the address", () => {
  const home = (mail: Partial<SignedIn["mail"]>, emailNotice = false) =>
    render({
      user: { id: "ana", name: "Ana", credits: 1, freeLeft: 1, toReview: 0 },
      unfinished: null,
      mail: { ...ANSWERED, ...mail },
      emailNotice,
      otherSignIn: null,
      today: TODAY,
    });
  expect(home({ answered: false })).toContain("Ele chega às 8h de Brasília em ana@x.com");
  expect(home({ answered: false, address: null })).toContain("o GitHub confirma o seu endereço");
  expect(home({})).not.toContain("Quer receber");
  expect(home({ answered: false, paused: true })).toContain("está pausado");
  // The offer also tells older accounts that the site keeps the address. Answering it settles both, even if the reminder pauses later.
  expect(home({ answered: false }, true)).toContain('<a href="/privacidade" data-discover="true">O site passou a guardar o seu e-mail.</a>');
  expect(home({ answered: false, address: null }, true)).toContain("No próximo login, o site passa a guardar o seu e-mail.</a>");
  expect(home({}, true)).not.toContain('class="pendente');
  expect(home({ answered: false, paused: true }, true)).not.toContain('href="/privacidade"');
});
