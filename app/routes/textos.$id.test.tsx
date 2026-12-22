import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { envContext, executionContext } from "~/context";
import { startPlatform } from "~/testing/platform";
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

test("a locked text shows its versions and no editor", () => {
  const locksAt = new Date("2026-12-22T15:00:00Z");
  const loaderData = {
    id: 5,
    title: "Chuva",
    body: "Choveu.",
    state: { status: "locked", firstSentAt: new Date("2026-12-21T15:00:00Z"), locksAt },
    prompt: {
      id: 1,
      language: "pt-BR" as const,
      theme: "Um guarda-chuva.",
      constraints: ["Entre 1 e 9 palavras.", "Sem diálogo."],
      wordRange: { min: 1, max: 9 },
    },
    versions: [
      {
        number: 1,
        title: "Chuva",
        body: "Choveu.\nMuito.",
        checks: [{ kind: "word_range", passed: true, detail: "o texto tem 2 palavras" }],
        createdAt: locksAt,
      },
    ],
    freeLeft: 1,
    paidLeft: 5,
    credits: 1,
    roasts: [
      {
        id: 1,
        versionNumber: 1,
        tier: "free",
        createdAt: locksAt,
        roast: {
          nivel: "infantil",
          comentario: "<script>alert(1)</script>",
          restricoes: [{ cumprida: false, motivo: "Tem fala.", trecho: "Choveu." }],
          sugestoes: [{ texto: "Corte.", trecho: "" }],
          fecho: "Siga!",
        },
      },
    ],
  } as Route.ComponentProps["loaderData"];
  const Stub = createRoutesStub([{ id: "text", path: "/", Component: TextPage as never }]);
  const html = renderToStaticMarkup(<Stub hydrationData={{ loaderData: { text: loaderData } }} />);

  expect(html).toContain('<div class="quem"><span>1 crédito</span></div>');
  expect(html).toContain("<p>Travado desde 22/12/2026, 12:00</p>");
  expect(html).toContain("<h3>Versão 1: Chuva</h3>");
  expect(html).toContain('<p class="corpo">Choveu.\nMuito.</p>');
  // No editor and no roast to ask for; the roast's thumbs-down stays open after the lock.
  expect(html.match(/<form(?! class="idioma")[^>]*>/g)).toEqual(['<form data-discover="true" action="/" method="post">']);
  expect(html).toContain('<input type="hidden" name="roast" value="1"/>');
  expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  expect(html).toContain('<li class="sim">1<span class="sr-only">, cumprida</span></li>');
  expect(html).toContain('<li class="nao">2<span class="sr-only">, não cumprida</span></li>');
  expect(html).toContain("<strong>1 de 2 cumpridas.</strong>");
  expect(html).toContain('<p class="ev">O texto tem 2 palavras.</p>');
  expect(html).toContain('Sem diálogo. <span class="st">não cumprida</span></p><p class="ev">Tem fala. <q>Choveu.</q></p>');
});

test("an open text offers today's free roast, then the paid one per version, disabled without credits", () => {
  const locksAt = new Date("2026-12-22T15:00:00Z");
  const page = (credits: number, freeLeft = 0, reading?: number) => {
    const loaderData = {
      id: 5,
      userId: "bia",
      reading,
      title: "Chuva",
      body: "Choveu.",
      state: { status: "open", firstSentAt: new Date("2026-12-21T15:00:00Z"), locksAt },
      prompt: { id: 1, language: "pt-BR", theme: "Um guarda-chuva.", constraints: ["Sem diálogo.", "Sem adjetivos."], wordRange: { min: 1, max: 9 } },
      versions: [{ number: 1, title: "Chuva", body: "Choveu.", checks: [], createdAt: locksAt }],
      freeLeft,
      paidLeft: 5,
      credits,
      roasts: [],
    } as Route.ComponentProps["loaderData"];
    const Stub = createRoutesStub([{ id: "text", path: "/", Component: TextPage as never }]);
    return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { text: loaderData } }} />);
  };

  expect(page(2)).toContain('<button type="submit" value="roast-pago" class="btn" name="intent">Roast extra · 1 crédito</button>');
  expect(page(0)).toContain('<button type="submit" value="roast-pago" disabled="" class="btn" name="intent">Sem créditos</button>');
  expect(page(2, 1)).toContain('<button type="submit" value="roast" class="btn vazado" name="intent">Pedir o roast grátis de hoje</button>');
  expect(page(2, 1)).not.toContain('value="roast-pago"');
  // Beside the send button too, for the version just sent.
  expect(page(2, 1)).toContain(
    '<p>Versão 1 enviada.</p><button type="submit" form="roast-gratis-1" value="roast" class="btn destaque" name="intent">Pedir o roast grátis de hoje</button>',
  );

  // While a roast runs, the free one counts as used: neither tier can be asked for.
  const reading = page(2, 0, 1);
  expect(reading).toContain('<p class="lendo"><b>Lendo seu texto…</b> Pode levar até um minuto.</p>');
  expect(reading).toContain('<button type="submit" value="roast-pago" disabled="" class="btn" name="intent">Lendo seu texto…</button>');
  // The wait stands where the roast will be, with a square per constraint.
  expect(reading).toMatch(/<article[^>]* id="versao-1".*<section class="espera faixa">.*<h4>Lendo seu texto…<\/h4>.*<\/article>/s);
  expect(reading).toMatch(/<li style="--i:0">1<\/li><li style="--i:1">2<\/li><\/ol><p>Pode levar até um minuto\. Enquanto isso, dá para/);
  expect(page(2, 1)).not.toContain('class="espera');
});

test("a duel shows roasts A and B, each with a vote form, then marks the writer's pick", () => {
  const locksAt = new Date("2026-12-22T15:00:00Z");
  const roast = (comentario: string) => ({
    nivel: "infantil" as const,
    comentario,
    restricoes: [],
    sugestoes: [{ texto: "Corte.", trecho: "" }],
    fecho: "Siga!",
  });
  const page = (chosen?: number, disliked?: number[]) => {
    const loaderData = {
      id: 5,
      userId: "bia",
      reading: undefined,
      title: "Chuva",
      body: "Choveu.",
      state: { status: "locked", firstSentAt: new Date("2026-12-21T15:00:00Z"), locksAt },
      prompt: { id: 1, language: "pt-BR", theme: "Um guarda-chuva.", constraints: [], wordRange: { min: 1, max: 9 } },
      versions: [{ number: 1, title: "Chuva", body: "Choveu.", checks: [], createdAt: locksAt }],
      freeLeft: 0,
      paidLeft: 5,
      credits: 0,
      roasts: [
        {
          id: 7,
          versionNumber: 1,
          tier: "free",
          createdAt: locksAt,
          roast: roast("Primeiro."),
          duel: { id: 8, roast: roast("Segundo.") },
          chosen,
          disliked,
        },
      ],
    } as Route.ComponentProps["loaderData"];
    const Stub = createRoutesStub([{ id: "text", path: "/", Component: TextPage as never }]);
    return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { text: loaderData } }} />);
  };

  const open = page();
  expect(open).toMatch(/Primeiro\..*<h4>Roast A<\/h4>.*Segundo\..*<h4>Roast B<\/h4>/s);
  for (const [side, id] of [["A", 7], ["B", 8]]) {
    expect(open).toContain(
      `<input type="hidden" name="duel" value="7"/><input type="hidden" name="escolha" value="${id}"/>` +
        `<button type="submit" value="votar" class="btn" name="intent">Prefiro o roast ${side}</button>`,
    );
  }
  const voted = page(8);
  expect(voted).not.toContain('value="votar"');
  expect(voted).toContain("Você preferiu o roast B.");
  expect(voted).toMatch(/<h4>Roast B<\/h4>.*<p class="escolha">Sua escolha<\/p>/s);
  expect(voted.match(/Sua escolha/g)).toHaveLength(1);

  // Each version offers its own thumbs-down until the writer gives it one.
  for (const id of [7, 8]) {
    expect(open).toContain(
      `<input type="hidden" name="roast" value="${id}"/><label for="motivo-${id}">O que faltou ou o que estava errado?</label>` +
        `<textarea id="motivo-${id}" name="motivo" required="" rows="3"></textarea>` +
        `<button type="submit" value="nao-ajudou" class="btn vazado" name="intent">Enviar</button>`,
    );
  }
  const disliked = page(undefined, [8]);
  expect(disliked).toMatch(/Primeiro\..*Este roast não ajudou.*Segundo\..*<p class="nao-ajudou">Obrigado, anotado\.<\/p>/s);
  expect(disliked).not.toContain('name="roast" value="8"');
  expect(disliked.match(/Obrigado, anotado/g)).toHaveLength(1);
});
