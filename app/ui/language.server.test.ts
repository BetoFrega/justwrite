import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import type { AppUser } from "~/auth/auth.server";
import { envContext, executionContext } from "~/context";
import { loader as rootLoader } from "~/root";
import { loader as home } from "~/routes/home";
import { action } from "~/routes/idioma";
import { startPlatform } from "~/testing/platform";
import { requestLanguage } from "./language.server";

let user: AppUser | null = null;
vi.mock("~/auth/auth.server", () => ({ getUser: async () => user, requireUser: async () => user, hasGoogle: () => false }));

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let env: Env;
const generating: string[] = [];
beforeAll(async () => {
  proxy = await startPlatform();
  const generator = { getByName: (name: string) => ({ generate: async () => void generating.push(name) }) };
  env = { ...proxy.env, PROMPT_GENERATOR: generator } as unknown as Env;
  await env.DB.prepare(
    `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
     VALUES ('ana', 'Ana', 'ana@x.invalid', 0, 'ana', 0, 0)`,
  ).run();
});
afterAll(() => proxy?.dispose());
beforeEach(() => {
  user = null;
  generating.length = 0;
});

const ANA: AppUser = { id: "ana", name: "Ana", githubLogin: "ana", createdAt: new Date(0) };
const request = (headers: Record<string, string>) => new Request("https://x/", { headers });
async function run<T>(route: (args: never) => T, req: Request): Promise<Awaited<T>> {
  const pending: Array<Promise<unknown>> = [];
  const context = new RouterContextProvider();
  context.set(envContext, env);
  context.set(executionContext, { waitUntil: (p: Promise<unknown>) => void pending.push(p) } as never);
  const result = await route({ request: req, context, params: {} } as never);
  await Promise.all(pending);
  return result;
}
const saved = async () =>
  (await env.DB.prepare("SELECT language FROM user WHERE id = 'ana'").first<{ language: string | null }>())!.language;

test.each([
  ["pt-BR,pt;q=0.9,en;q=0.8", "pt-BR"],
  ["pt-PT", "pt-BR"],
  ["en-GB,en;q=0.9,pt;q=0.5", "en"],
  ["fr-FR,fr;q=0.9,pt;q=0.4,en;q=0.7", "en"],
  ["fr-FR", "en"],
  ["en;q=0,pt", "pt-BR"],
  ["*", "pt-BR"],
  ["", "pt-BR"],
])("a browser asking for %j opens in %s", (header, language) => {
  expect(requestLanguage(request(header ? { "Accept-Language": header } : {}), null)).toBe(language);
});

test("the account's choice wins over the browser's cookie, which wins over its header", () => {
  const headers = { "Accept-Language": "pt-BR", Cookie: "a=b; __Host-idioma=en" };

  expect(requestLanguage(request(headers), null)).toBe("en");
  expect(requestLanguage(request(headers), { language: "pt-BR" })).toBe("pt-BR");
  expect(requestLanguage(request({ ...headers, Cookie: "__Host-idioma=xx" }), null)).toBe("pt-BR");
});

const choose = (fields: Record<string, string>, origin = new URL(env.BETTER_AUTH_URL).origin) =>
  run(action, new Request("https://x/idioma", { method: "POST", body: new URLSearchParams(fields), headers: { Origin: origin } })).catch(
    (thrown: { init: ResponseInit }) => thrown.init.status,
  );

test("a choice is kept in a cookie and, signed in, on the account, then goes back to the page", async () => {
  const signedOut = (await choose({ idioma: "en", volta: "/?erro=login" })) as Response;
  expect([signedOut.status, signedOut.headers.get("Location")]).toEqual([303, "/?erro=login"]);
  expect(signedOut.headers.get("Set-Cookie")).toBe(
    "__Host-idioma=en; Max-Age=31536000; Path=/; HttpOnly; Secure; SameSite=Lax",
  );
  expect(await saved()).toBeNull();

  // Picked before signing in: the first page after it moves the choice to the account.
  user = ANA;
  expect(await run(rootLoader as never, request({ Cookie: "__Host-idioma=en" }))).toMatchObject({ language: "en", me: { owner: false } });
  expect(await saved()).toBe("en");

  await choose({ idioma: "pt-BR", volta: "/textos/5" });
  expect(await saved()).toBe("pt-BR");
});

test("a choice refuses other sites and unknown languages, and never leaves this site", async () => {
  expect(await choose({ idioma: "en", volta: "/" }, "https://evil.example")).toBe(403);
  expect(await choose({ idioma: "fr", volta: "/" })).toBe(400);
  for (const volta of ["https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example"]) {
    expect(((await choose({ idioma: "en", volta })) as Response).headers.get("Location")).toBe("/");
  }
});

test("home shows and refills the reader's own queue", async () => {
  const english = await run(home, request({ "Accept-Language": "en" }));
  const portuguese = await run(home, request({ "Accept-Language": "pt-BR" }));

  expect(english.today.prompt).toMatchObject({ language: "en", theme: expect.stringContaining("The house next door") });
  expect(english.today.prompt.constraints[0]).toBe("150 to 250 words, not counting the title.");
  expect(portuguese.today.prompt.language).toBe("pt-BR");
  expect(generating).toEqual(["en", "pt-BR"]);
});
