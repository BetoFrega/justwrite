import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub, RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { envContext } from "~/context";
import { startPlatform } from "~/testing/platform";
import TextPage, { loader } from "./textos.$id";
import type { Route } from "./+types/textos.$id";

vi.mock("~/auth/auth.server", () => ({
  requireUser: async () => ({ id: "bia", name: "Bia", githubLogin: "bia" }),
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
});

test("a locked text shows its versions and no editor", () => {
  const locksAt = new Date("2026-12-22T15:00:00Z");
  const loaderData = {
    id: 5,
    title: "Chuva",
    body: "Choveu.",
    state: { status: "locked", firstSentAt: new Date("2026-12-21T15:00:00Z"), locksAt },
    prompt: { id: 1, theme: "Um guarda-chuva.", constraints: ["Sem diálogo."] },
    versions: [{ number: 1, title: "Chuva", body: "Choveu.\nMuito.", checks: [], createdAt: locksAt }],
  } as Route.ComponentProps["loaderData"];
  const Stub = createRoutesStub([{ id: "text", path: "/", Component: TextPage as never }]);
  const html = renderToStaticMarkup(<Stub hydrationData={{ loaderData: { text: loaderData } }} />);

  expect(html).toContain("<p>Travado desde 22/12/2026, 12:00</p>");
  expect(html).toContain("<h3>Versão 1: Chuva</h3>");
  expect(html).toContain('<p class="whitespace-pre-wrap">Choveu.\nMuito.</p>');
  expect(html).not.toContain("<form");
});
