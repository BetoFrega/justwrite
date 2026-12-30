import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi, onTestFinished } from "vitest";

import { envContext, executionContext } from "~/context";
import type { Plan } from "~/credits/plans";
import { startPlatform } from "~/testing/platform";
import type { ErrorCode } from "~/ui/strings";
import TextPage, { action, loader } from "./textos.$id";
import type { Route } from "./+types/textos.$id";

vi.mock("~/auth/auth.server", () => ({
  requireUser: async () => ({ id: "bia", name: "Bia", githubLogin: "bia" }),
  getUser: async () => ({ id: "bia", name: "Bia", githubLogin: "bia" }),
}));

let proxy: Awaited<ReturnType<typeof startPlatform>>;
beforeAll(async () => {
  proxy = await startPlatform();
});
afterAll(() => proxy?.dispose());

test("another user's text, or a malformed id, is not found", async () => {
  const db = proxy.env.DB;
  await db.batch([
    db.prepare(
      `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
       VALUES ('ana', 'Ana', 'ana@x.invalid', 0, 'ana', 0, 0)`,
    ),
    db.prepare(
      `INSERT INTO text (id, user_id, prompt_id, title, body, updated_at)
       VALUES (5, 'ana', (SELECT min(id) FROM prompt), 'Da Ana', 'Privado.', 0)`,
    ),
  ]);
  const context = new RouterContextProvider();
  context.set(envContext, proxy.env);
  const load = (id: string) =>
    loader({ request: new Request("https://x/"), context, params: { id } } as never).catch(
      (thrown: { init: ResponseInit }) => thrown.init.status,
    );

  expect(await Promise.all(["5", "abc"].map(load))).toEqual([404, 404]);

  context.set(executionContext, { waitUntil: () => {} } as never);
  const ours = new URL(proxy.env.BETTER_AUTH_URL).origin;
  const roast = (id: string, extra: Record<string, string> = {}, origin = ours) => {
    const body = new URLSearchParams({ intent: "roast", version: "1", ...extra });
    const request = new Request("https://x/", { method: "POST", body, headers: { Origin: origin } });
    return action({ request, context, params: { id } } as never).catch(
      (thrown: { init: ResponseInit }) => thrown.init.status,
    );
  };
  const attempts = [
    roast("5"),
    roast("5", { intent: "roast-pago" }),
    roast("abc"),
    roast("5", { admin: "1" }),
    roast("5", {}, "https://evil.example"),
  ];
  expect(await Promise.all(attempts)).toEqual([404, 404, 404, 400, 403]);

  // A vote names the duel and the pick, both roast ids; Ana's text is not Bia's to vote on.
  const vote = (id: string, fields: Record<string, string>) => {
    const body = new URLSearchParams({ intent: "votar", ...fields });
    const request = new Request("https://x/", { method: "POST", body, headers: { Origin: ours } });
    return action({ request, context, params: { id } } as never).catch(
      (thrown: { init: ResponseInit }) => thrown.init.status,
    );
  };
  const votes = [
    vote("5", { duel: "1", escolha: "2" }),
    vote("5", { duel: "1", escolha: "0" }),
    vote("5", { duel: "1" }),
    vote("5", { duel: "1", escolha: "2", version: "1" }),
  ];
  expect(await Promise.all(votes)).toEqual([404, 400, 400, 400]);

  // A thumbs-down names one roast id and its reason; Ana's roasts are not Bia's to judge.
  const dislike = (fields: Record<string, string>) => vote("5", { intent: "nao-ajudou", ...fields });
  const dislikes = [
    dislike({ roast: "1", motivo: "Genérico." }),
    dislike({ roast: "01", motivo: "Genérico." }),
    dislike({ roast: "1" }),
    dislike({ roast: "1", motivo: "Genérico.", duel: "1" }),
  ];
  expect(await Promise.all(dislikes)).toEqual([404, 400, 400, 400]);
});

test("a text that closes before São Paulo's next midnight is told apart from one that closes later (JW-134 v1)", async () => {
  const db = proxy.env.DB;
  const context = new RouterContextProvider();
  context.set(envContext, proxy.env);
  const HOUR = 60 * 60 * 1000;
  await db.batch([
    db.prepare("INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at) VALUES ('bia', 'Bia', 'bia@x.invalid', 0, 'bia', 0, 0)"),
    db.prepare("INSERT INTO text (id, user_id, prompt_id, title, body, first_sent_at, locks_at, updated_at) VALUES (6, 'bia', (SELECT min(id) FROM prompt), 'T', 'B', 0, 0, 0)"),
  ]);
  const locksFirst = async (locksAt: number) => {
    await db.prepare("UPDATE text SET locks_at = ?1 WHERE id = 6").bind(locksAt).run();
    return (await loader({ request: new Request("https://x/"), context, params: { id: "6" } } as never)).locksFirst?.getTime();
  };

  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-22T14:00:00Z") });
  onTestFinished(() => void vi.useRealTimers());
  const soon = Date.now() + 5000;
  expect(await locksFirst(soon)).toBe(soon);
  expect(await locksFirst(Date.now() + 25 * HOUR)).toBeUndefined();
});

type LoaderData = Route.ComponentProps["loaderData"];
const NOW = new Date("2026-12-22T14:00:00Z");
const sent = (number: number, body: string, title = "Chuva") => ({
  number,
  title,
  body,
  checks: [{ kind: "word_range" as const, passed: true, detail: "o texto tem 2 palavras" }],
  createdAt: new Date(NOW.getTime() - (4 - number) * 6 * 60 * 60 * 1000),
});
const roast = (comentario: string, trecho = "") => ({
  nivel: "infantil" as const,
  comentario,
  restricoes: [{ cumprida: false, motivo: "Tem fala.", trecho: "Choveu." }],
  sugestoes: [{ texto: "Corte.", trecho }],
  fecho: "Siga!",
});
const roasted = (id: number, versionNumber: number, trecho = "") => ({
  id,
  versionNumber,
  tier: "free" as const,
  createdAt: NOW,
  roast: roast(`Crítica ${id}.`, trecho),
});
const OPEN = { status: "open" as const, firstSentAt: NOW, locksAt: new Date("2026-12-22T15:00:00Z") };
const LOCKED = { ...OPEN, status: "locked" as const };

/** The page of a text at an address, as the server renders it: without any script. */
function page(address: string, changes: Partial<LoaderData> = {}, error?: ErrorCode) {
  const loaderData: LoaderData = {
    id: 5,
    userId: "bia",
    author: "Bia",
    published: null,
    appealed: false,
    publicVersion: 1,
    moderation: null,
    now: NOW,
    reading: undefined,
    title: "Chuva",
    body: "Choveu.",
    state: OPEN,
    prompt: {
      id: 1,
      language: "pt-BR",
      theme: "Um guarda-chuva.",
      constraints: ["Entre 1 e 9 palavras.", "Sem diálogo."],
      checks: [{ kind: "word_range" as const, min: 1, max: 9 }],
      wordRange: { min: 1, max: 9 },
    },
    versions: [sent(1, "Choveu.")],
    freeLeft: 1,
    planLeft: 0,
    paidAgainAt: undefined,
    credits: 2,
    sells: false,
    sellsPlans: false,
    plan: null,
    publicCount: 0,
    locksFirst: undefined,
    mail: { address: "bia@x.com", provider: "github", reminder: false, answered: true, paused: false, news: false },
    roasts: [],
    ...changes,
  };
  const Stub = createRoutesStub([{ id: "text", path: "/", Component: TextPage as never }]);
  return renderToStaticMarkup(
    <Stub initialEntries={[`/${address}`]} hydrationData={{ loaderData: { text: loaderData }, actionData: error && { text: { intent: "roast", outcome: { error } } } }} />,
  );
}
const stops = (html: string) =>
  [...html.match(/<nav class="trilha".*?<\/nav>/s)![0].matchAll(/<a (.*?)<\/a>/gs)].map(([, a]) => ({
    to: a.match(/href="([^"]*)"/)![1],
    text: a.replace(/^[^>]*>/, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(),
    current: a.includes("aria-current"),
  }));

test("a sent text offers the reminder until answered; a draft does not", () => {
  const mail = { address: "bia@x.com", provider: "github" as const, reminder: false, answered: false, paused: false, news: true };
  expect(page("", { mail })).toContain("Quer receber o tema do dia por e-mail?");
  expect(page("", { mail })).toContain("O site passou a guardar o seu e-mail.</a>");
  expect(page("")).not.toContain("Quer receber");
  expect(page("", { mail, versions: [], state: { status: "draft", closesAt: null } })).not.toContain("Quer receber");
});

test("a locked text opens on its last version, whole, with its roast and no editor", () => {
  const html = page("", {
    state: LOCKED,
    title: "Mexido depois",
    roasts: [{ ...roasted(1, 1), roast: { ...roast("<script>alert(1)</script>") } }],
  });

  expect(html).toContain("<p>Travado desde hoje, 12:00</p>");
  expect(html).toContain('<p class="titulo">Chuva</p>');
  expect(html).toContain('<p class="corpo">Choveu.</p>');
  // Only the roast's thumbs-down and publishing, at the top and under the roast, stay open after the lock.
  expect(html.match(/<form(?! class="idioma")[^>]*>/g)).toHaveLength(3);
  expect(html).toContain('<input type="hidden" name="roast" value="1"/>');
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain('<li class="sim">1<span class="sr-only">, cumprida</span></li>');
  expect(html).toContain('<li class="nao">2<span class="sr-only">, não cumprida</span></li>');
  expect(html).toContain("<h3>1 de 2 restrições cumpridas</h3>");
  expect(html).toContain('<p class="r">2. Sem diálogo.</p><p class="ev">Tem fala. <q>Choveu.</q></p>');
  expect(html).toContain('<p class="r">1. Entre 1 e 9 palavras.</p><p class="ev">O texto tem 2 palavras.</p>');
});

test("what was not sent before the lock can still be read, beside what changed", () => {
  const late = { state: LOCKED, body: "Choveu. Parou." };

  expect(stops(page("", late))).toEqual([
    { to: "/?versao=1", text: "Versão 1 1 sem crítica ontem, 17:00", current: true },
    { to: "/?versao=rascunho", text: "Não enviado mudou desde a 1", current: false },
  ]);
  expect(page("?versao=rascunho", late)).toContain('<p class="corpo">Choveu. Parou.</p>');
  expect(page("?versao=rascunho&mudou=1", late)).toContain('Choveu.<ins><span class="sr-only"> novo: </span> Parou.</ins>');
  expect(stops(page("?versao=rascunho", { state: LOCKED }))).toHaveLength(1);
});

test("the trail leads to each version by its own address; the draft comes last", () => {
  const changes = {
    versions: [sent(1, "Choveu."), sent(2, "Choveu muito."), sent(3, "Choveu demais.")],
    body: "Choveu demais.",
    roasts: [roasted(3, 2), roasted(2, 2), roasted(1, 1)],
  };
  const html = page("?versao=2", changes);

  expect(stops(html)).toEqual([
    { to: "/?versao=1", text: "Versão 1 1 1 de 2 ontem, 17:00", current: false },
    { to: "/?versao=2", text: "Versão 2 2 2 críticas ontem, 23:00", current: true },
    { to: "/?versao=3", text: "Versão 3 3 sem crítica hoje, 05:00", current: false },
    { to: "/?versao=rascunho", text: "Rascunho igual à 3", current: false },
  ]);
  expect(html).toContain('<p class="corpo">Choveu muito.</p>');
  expect(html).not.toContain("Choveu demais.</p>");
  // Several roasts, one at a time, the newest first.
  expect(html).toContain("Crítica 3.");
  expect(html).not.toContain("Crítica 2.");
  expect(page("?versao=2&critica=2", changes)).toContain("Crítica 2.");
  expect(page("?versao=2&mudou=1", changes)).toMatch(/<del>.*Choveu\.<\/del><ins>.*Choveu muito\.<\/ins>/);
  // No such version: the draft, as at the bare address.
  expect(page("?versao=9", changes)).toContain("Choveu demais.</textarea>");
});

test("a version just sent says what code already checked, and the way to fix a slip", () => {
  const slipped = { ...sent(1, "Choveu."), checks: [{ kind: "word_range" as const, passed: false, detail: "o texto tem 1 palavra" }] };
  const html = page("?versao=1", { versions: [slipped] });

  expect(html).toContain("Versão 1 enviada.");
  expect(html).toContain("O site já conferiu 1 restrição: não cumprida.");
  expect(html).toContain("O texto tem 1 palavra.");
  expect(html).toContain('href="/?versao=rascunho" data-discover="true">Corrigir antes de pedir a crítica</a>');
  expect(page("?versao=1")).not.toContain("Corrigir antes");
  expect(page("?versao=1", { versions: [slipped], state: LOCKED })).not.toContain("Corrigir antes");
});

test("a roast leads to the rewrite, and to publishing when its version met everything", () => {
  const after = (changes: Partial<LoaderData>) =>
    page("?versao=1", { roasts: [roasted(1, 1)], ...changes }).split('<div class="seguir">')[1]?.split('<div class="pedir')[0];

  expect(after({})).toContain('<a class="btn" href="/?versao=rascunho" data-discover="true">Reescrever</a>');
  expect(after({})).toContain("A versão 1 cumpriu todas as restrições.");
  expect(after({ publicVersion: null })).not.toContain("cumpriu todas");
  expect(after({ published: "name" })).toContain('href="/temas/1/5"');
  expect(after({ state: LOCKED })).not.toContain("Reescrever");
  expect(after({ state: LOCKED, publicVersion: null })).toBeUndefined();
});

test("a version without a roast has one button, for that version, that says what it costs", () => {
  const ask = (changes: Partial<LoaderData>) =>
    page("?versao=1", changes).match(/dependem? da crítica\.<\/p>(.*?)<details class="restricoes/s)![1];

  expect(ask({})).toContain('<button type="submit" value="roast" class="btn" name="intent">Pedir a crítica da versão 1</button>');
  expect(ask({})).toContain("Usa a crítica grátis de hoje.");
  expect(ask({ freeLeft: 0 })).toContain('value="roast-pago" class="btn" name="intent">Pedir a crítica da versão 1 · 1 crédito<');
  expect(ask({ freeLeft: 0 })).toContain("Esta gasta 1 dos seus 2 créditos.");
  expect(ask({ freeLeft: 0, credits: 1 })).toContain("Esta gasta o seu último crédito.");
  expect(ask({ freeLeft: 0, credits: 0 })).toBe(
    "<p>Você já usou a crítica grátis de hoje. Amanhã tem outra. Você não tem créditos para mais uma crítica.</p>",
  );
  expect(ask({ state: LOCKED })).toBe("<p>O prazo para pedir a crítica deste texto terminou.</p>");
  expect(ask({ versions: [sent(1, "Choveu."), sent(2, "Mais.")] })).toContain("A versão 2 é a mais nova.");
  expect(ask({ versions: [sent(1, "Choveu."), sent(2, "Mais.")], reading: 2 })).toBe(
    "<p>O professor está lendo a versão 2. Dá para pedir outra crítica depois.</p>",
  );
});

test("who has no roast left is offered the pack, and told when the next free one comes (JW-119 v1) (JW-121 v1)", () => {
  const out = { freeLeft: 0, credits: 0, sells: true };
  const offer = page("?versao=1", out);
  expect(offer).toMatch(/Mais 10 custam R\$\s10,00 e não vencem\./);
  expect(offer).toMatch(/href="\/creditos\?volta=%2Ftextos%2F5%3Fversao%3D1"[^>]*>Comprar 10 críticas<\/a>/);
  expect(offer).toContain("a próxima crítica grátis chega à meia-noite de Brasília");

  // A version with no roast is asked about; one that has it is not.
  expect(offer).toContain("Ficou bom ou só ficou pronto?");
  expect(page("?versao=2", { ...out, versions: [sent(1, "Choveu."), sent(2, "Garoou.")] })).toContain("Ficou melhor ou só ficou diferente?");

  const noOffer = [
    { ...out, freeLeft: 1 },
    { ...out, credits: 1 },
    { ...out, sells: false },
    // Buying would not get them a roast now.
    { ...out, paidAgainAt: new Date("2026-12-21T18:00:00Z") },
    { ...out, state: LOCKED },
    // Too long for a paid roast.
    { ...out, versions: [sent(1, "a".repeat(6001))] },
  ];
  for (const changes of noOffer) expect(page("?versao=1", changes)).not.toContain("Comprar 10 críticas");
});

test("with plans for sale, the offer lists those above the user's and the pack (JW-120 v1)", () => {
  const out = { freeLeft: 0, credits: 0, sells: true, sellsPlans: true };
  const held = (name: Plan, daily: number) => ({ name, daily, unpaid: false, tomorrow: true });
  const offered = (plan: ReturnType<typeof held> | null) => {
    const html = page("?versao=1", { ...out, plan });
    return [...html.matchAll(/<h4>([^<]*)<\/h4>/g)].map((m) => m[1]);
  };
  expect(offered(null)).toEqual(["Reescrita", "Oficina", "Maratona", "Pacote avulso"]);
  expect(offered(held("oficina", 3))).toEqual(["Maratona", "Pacote avulso"]);
  expect(offered(held("maratona", 6))).toEqual(["Pacote avulso"]);
  const oficina = page("?versao=1", { ...out, plan: held("oficina", 3) });
  expect(oficina).toContain("você já usou as 4 de hoje");
  expect(oficina).toContain("Substitui a Oficina.");
  expect(oficina).toContain("a grátis e as 3 da Oficina.");
  expect(oficina).toContain('aria-label="Mudar: Maratona"');
  expect(page("?versao=1", { ...out, plan: held("reescrita", 1) })).toContain("a grátis e a da Reescrita.");
  expect(page("?versao=1", out)).toMatch(/<b>R\$\s10<\/b>/);
});

test("the offer promises no plan roasts that will not come (JW-133 v2)", () => {
  const out = { freeLeft: 0, credits: 0, sells: true, sellsPlans: true };
  const oficina = { name: "oficina" as const, daily: 3, unpaid: false, tomorrow: true };
  const ending = page("?versao=1", { ...out, plan: { ...oficina, tomorrow: false } });
  expect(ending).toContain("Se preferir esperar, a próxima crítica grátis");
  expect(ending).not.toContain("da Oficina.");
  const unpaid = page("?versao=1", { ...out, plan: { ...oficina, unpaid: true, tomorrow: false } });
  expect(unpaid).toContain("O pagamento deste mês ainda não foi confirmado");
  expect(unpaid).not.toContain("você já usou as");
  expect(unpaid).not.toContain("da Oficina.");
});

test("a subscriber's roasts cost no credit, and the pack is offered once they run out (JW-059 v2)", () => {
  const plan = { freeLeft: 0, credits: 0, sells: true, planLeft: 3 };
  const html = page("?versao=1", plan);
  expect(html).toContain('value="roast-pago"');
  expect(html).toContain("Usa 1 das 3 críticas que a sua assinatura ainda cobre hoje.");
  expect(html).not.toContain("1 crédito");
  expect(html).not.toContain("Comprar 10 críticas");
  expect(page("?versao=1", { ...plan, freeLeft: 1 })).toContain("Usa a crítica grátis de hoje.");
  expect(page("?versao=1", { ...plan, planLeft: 0 })).toContain("Comprar 10 críticas");
});

test("who cannot wait for the free roast is told that the text closes first (JW-121 v1) (JW-134 v1)", () => {
  const html = page("?versao=1", { freeLeft: 0, credits: 0, sells: true, locksFirst: new Date("2026-12-21T23:19:00Z") });
  expect(html).toContain("só chega à meia-noite de Brasília, e este texto fecha antes, às 20:19.");
  expect(html).not.toContain("Se preferir esperar");
});

test("a subscriber's roasts cost no credit, and the pack is offered once they run out (JW-059 v2)", () => {
  const plan = { freeLeft: 0, credits: 0, sells: true, planLeft: 3 };
  const html = page("?versao=1", plan);
  expect(html).toContain('value="roast-pago"');
  expect(html).toContain("Usa 1 das 3 críticas que a sua assinatura ainda cobre hoje.");
  expect(html).not.toContain("1 crédito");
  expect(html).not.toContain("Comprar 10 críticas");
  expect(page("?versao=1", { ...plan, freeLeft: 1 })).toContain("Usa a crítica grátis de hoje.");
  expect(page("?versao=1", { ...plan, planLeft: 0 })).toContain("Comprar 10 críticas");
});

test("past the hourly cap, the page says when a paid roast can be asked for again; the free one still can (JW-037 v2)", () => {
  const capped = { paidAgainAt: new Date("2026-12-21T18:00:00Z") };
  const html = page("?versao=1", { ...capped, freeLeft: 0, sells: true });

  expect(html).toContain("Você já fez 5 pedidos de crítica paga na última hora, o máximo. O próximo pedido fica liberado às 15:00, no horário de Brasília.");
  expect(html).not.toContain('value="roast-pago"');
  // Buying would not get them a roast before then.
  const broke = page("?versao=1", { ...capped, freeLeft: 0, credits: 0, sells: true });
  expect(broke).not.toContain("Comprar 10 críticas");
  expect(broke).toContain("no horário de Brasília. Você não tem créditos para mais uma crítica.");
  expect(page("?versao=1", capped)).toContain('value="roast"');
});

test("a paid roast refused by the hourly cap says when to ask again, also while a roast is written (JW-037 v2)", () => {
  const capped = { freeLeft: 0, versions: [sent(1, "Choveu."), sent(2, "Garoou.")], paidAgainAt: new Date("2026-12-21T18:00:00Z") };
  const refused = (reading?: number, changes = {}) => page("?versao=1", { ...capped, reading, ...changes }, "no_paid_left");
  const alert = /<p role="alert"[^>]*>Você já fez 5 pedidos de crítica paga na última hora, o máximo\. O próximo pedido fica liberado às 15:00, no horário de Brasília\.<\/p>/;

  expect(refused()).toMatch(alert);
  // Another version being read, then this one, whose wait takes the page.
  expect(refused(2)).toMatch(alert);
  expect(refused(1)).toMatch(alert);
  expect(refused(1)).toContain('class="espera');
  // The fifth request spent the last credit, or failed: both reasons, in either wait.
  for (const reading of [1, 2]) {
    const both = (error: ErrorCode, credits: number) => page("?versao=1", { ...capped, reading, credits }, error);
    const cap = "Você já fez 5 pedidos de crítica paga na última hora, o máximo. O próximo pedido fica liberado às 15:00, no horário de Brasília.</p>";
    expect(both("no_credits", 0)).toContain(`>Você não tem créditos para mais uma crítica. ${cap}`);
    expect(both("try_again", 1)).toContain(`>Não deu para gerar a crítica agora. Tente de novo. ${cap}`);
  }
  // With no roast being read, the time is given once, and the rest of the notice stays.
  for (const [error, credits] of [["no_paid_left", 1], ["no_credits", 0]] as const) {
    const html = page("?versao=1", { ...capped, credits }, error);
    expect(html.match(/às 15:00/g)).toHaveLength(1);
    expect(html).toContain("Você já usou a crítica grátis de hoje.");
    expect(html.match(/Você não tem créditos/g) ?? []).toHaveLength(credits ? 0 : 1);
  }
  const buy = page("?versao=1", { freeLeft: 0, credits: 0, sells: true }, "no_credits");
  expect(buy.match(/Você não tem créditos/g)).toHaveLength(1);
  expect(buy).toContain("Comprar 10 críticas");
  // The roast being written failed and gave its credit back, but still counts for the hour.
  for (const reading of [1, 2, undefined]) {
    const refunded = page("?versao=1", { ...capped, reading, credits: 1 }, "no_credits");
    expect(refunded).toMatch(alert);
    expect(refunded).not.toContain("Você não tem créditos");
  }
  expect(page("?versao=1", { ...capped, freeLeft: 1 }, "no_free_left")).not.toContain('role="alert"');
  // Midnight brought the free roast back: it can be asked for, and the paid refusal still gives the time.
  const midnight = page("?versao=1", { ...capped, freeLeft: 1, credits: 0 }, "no_credits");
  expect(midnight).toMatch(/<p role="alert">Você não tem créditos para mais uma crítica\. [^<]*às 15:00, no horário de Brasília\.<\/p>/);
  expect(midnight).toContain('value="roast"');
  // Once the time comes, the button is back and the refusal is over.
  const reopened = refused(undefined, { paidAgainAt: undefined });
  expect(reopened).toContain('value="roast-pago"');
  expect(reopened).not.toContain('role="alert"');
});

test("while a version is read, the wait stands where its roast will be", () => {
  const reading = { reading: 1, freeLeft: 0 };
  const html = page("?versao=1", reading);

  expect(html).toMatch(/<section class="espera faixa">.*<p class="folha-corpo">Choveu\.<\/p>/s);
  expect(html).not.toContain('value="roast');
  expect(stops(html)[0].text).toBe("Versão 1 1 sendo lida ontem, 17:00");
  // Elsewhere, the page only says so.
  expect(page("", reading)).toContain("<p>O professor está lendo a versão 1.</p>");
  expect(page("", reading)).not.toContain('class="espera');
});

test("beside the draft, the latest roast says which of its passages have already changed", () => {
  const changes = { roasts: [roasted(1, 1, "Choveu.")] };
  const same = page("", changes);
  const changed = page("", { ...changes, body: "Garoou." });

  expect(same).toContain(">Choveu.</textarea>");
  expect(same).toContain("Crítica 1.");
  expect(same).not.toContain("Você já mudou este trecho.");
  expect(same).toContain("O rascunho está igual à versão 1.");
  expect(same).toMatch(/<button[^>]* value="enviar"[^>]* aria-disabled="true"[^>]*>Enviar versão 2</);
  expect(changed).toContain("Você já mudou este trecho.");
  expect(changed).toContain("O rascunho mudou desde a versão 1.");
  expect(changed).not.toContain("aria-disabled");
  // On the version itself, the passage is numbered in the text.
  expect(page("?versao=1", changes)).toContain("<mark>Choveu.<sup>1</sup></mark>");
  expect(page("?apoio=restricoes", changes)).not.toContain("Crítica 1.");
});

test("a text never sent is only its editor", () => {
  const html = page("", { versions: [], state: { status: "draft", closesAt: null } });

  expect(html).not.toContain('class="trilha"');
  expect(html).toContain(">Enviar versão</button>");
  expect(html).toContain("<li><span>Sem diálogo.</span></li>");
  expect(html).toContain("Cada crítica a mais custa 1 crédito, e você tem 2.");
});

test("an old duel shows A and B one at a time, each with its vote, then marks the writer's pick", () => {
  const duel = (address: string, chosen?: number, disliked?: number[]) => {
    const roasts = [{ ...roasted(7, 1), duel: { id: 8, roast: roast("Crítica 8.") }, chosen, disliked }];
    return page(`?versao=1${address}`, { state: LOCKED, roasts });
  };

  for (const [side, id] of [["A", 7], ["B", 8]]) {
    const html = duel(`&critica=${id}`);
    expect(html).toContain(`Crítica ${id}.`);
    expect(html).toContain(
      `<input type="hidden" name="duel" value="7"/><input type="hidden" name="escolha" value="${id}"/>` +
        `<button type="submit" value="votar" class="btn" name="intent">Prefiro a crítica ${side}</button>`,
    );
    expect(html).toContain(`<input type="hidden" name="roast" value="${id}"/>`);
  }
  expect(duel("&critica=7", 8)).not.toContain('value="votar"');
  expect(duel("&critica=7", 8)).toContain("Você preferiu a crítica B.");
  expect(duel("&critica=7", 8)).not.toContain("Sua escolha");
  expect(duel("&critica=8", 8)).toContain('<p class="escolha">Sua escolha</p>');
  expect(duel("&critica=8", undefined, [8])).toContain('<p class="nao-ajudou">Obrigado, anotado.</p>');
  expect(duel("&critica=7", undefined, [8])).not.toContain("Obrigado, anotado.");
});

test("a sent text says who reads it; publishing asks whether to sign it", () => {
  const mine = page("");
  const shared = page("", { published: "name" });
  const anonymous = page("", { published: "anonymous" });

  expect(mine).toContain("Só você lê este texto.");
  expect(mine).toMatch(/value="publicar-com-nome"[^>]*>Publicar como Bia</);
  expect(mine).toMatch(/value="publicar-anonimo"[^>]*>Publicar como anônimo</);
  expect(anonymous).toContain("Público, como anônimo.");
  expect(anonymous).not.toContain("Bia");
  const failing = page("", { publicVersion: null });
  expect(failing).toContain("uma versão precisa cumprir todas as restrições na crítica dentro desse prazo.");
  expect(failing).not.toContain('value="publicar');
  const late = { publicVersion: null, state: LOCKED };
  expect(page("", late)).toContain("ele não pode mais ser publicado");
  expect(page("", { ...late, reading: 1 })).not.toContain("não pode mais ser publicado");
  expect(shared).toContain("Público, assinado por Bia.");
  expect(shared).toContain('href="/temas/1/5"');
  expect(shared).toContain('value="recolher"');
  expect(shared).not.toContain('value="publicar');
});

test("a draft whose theme closed can be read, not edited", () => {
  const html = page("", { state: { status: "closed", closesAt: NOW }, versions: [] });

  expect(html).toContain("Choveu.</p>");
  expect(html).toContain("Rascunho não enviado. O prazo do tema foi hoje, 11:00");
  expect(html).not.toContain("<textarea");
});

test("the draft of a theme the writer gave up can be read, not edited", () => {
  const html = page("", { state: { status: "waived" }, versions: [] });

  expect(html).toContain("Choveu.</p>");
  expect(html).toContain("você abriu mão deste tema");
  expect(html).not.toContain("<textarea");
});

test("a sent text leads to the public texts of its theme, when there are any", () => {
  expect(page("", { publicCount: 2 })).toContain('href="/temas/1"');
  expect(page("")).not.toContain('href="/temas/1"');
  expect(page("", { publicCount: 2, versions: [], state: { status: "draft" } as LoaderData["state"] })).not.toContain('href="/temas/1"');
});
