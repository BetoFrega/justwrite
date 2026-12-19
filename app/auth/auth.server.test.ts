import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { getPlatformProxy } from "wrangler";

import { envContext } from "~/context";
import { action, loader } from "~/routes/api.auth";
import { createAuth, requireUser } from "./auth.server";

const ORIGIN = "http://localhost:5173";
const migrations = import.meta.glob<string>("/migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
});

let proxy: Awaited<ReturnType<typeof getPlatformProxy<Env>>>;
let env: Env;

beforeAll(async () => {
  proxy = await getPlatformProxy<Env>({ persist: false });
  for (const sql of Object.values(migrations)) {
    for (const statement of sql.split("--> statement-breakpoint")) {
      await proxy.env.DB.prepare(statement).run();
    }
  }
  env = {
    DB: proxy.env.DB,
    BETTER_AUTH_URL: ORIGIN,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret",
  } as unknown as Env;
});

afterAll(() => proxy?.dispose());

// Calls the /api/auth/* resource route the way React Router does.
function callAuthRoute(path: string, init: RequestInit & { ip: string }) {
  const headers = new Headers(init.headers);
  headers.set("cf-connecting-ip", init.ip);
  const request = new Request(`${ORIGIN}/api/auth/${path}`, { ...init, headers });
  const context = new RouterContextProvider();
  context.set(envContext, env);
  const args = { request, context, params: {} } as never;
  return request.method === "GET" ? loader(args) : action(args);
}

const signInSocial = (ip: string, body: object) =>
  callAuthRoute("sign-in/social", {
    method: "POST",
    ip,
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify(body),
  });

test("GitHub sign-in asks only for read:user and sets secure, httpOnly, lax cookies", async () => {
  const response = await signInSocial("10.0.0.1", { provider: "github", callbackURL: "/" });

  expect(response.status).toBe(200);
  const url = new URL(((await response.json()) as { url: string }).url);
  expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
  expect(url.searchParams.get("scope")).toBe("read:user");
  expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/github`);
  const cookies = response.headers.getSetCookie();
  expect(cookies.length).toBeGreaterThan(0);
  for (const cookie of cookies) {
    expect(cookie).toMatch(/; Secure/i);
    expect(cookie).toMatch(/; HttpOnly/i);
    expect(cookie).toMatch(/; SameSite=Lax/i);
  }
});

test("refuses other providers, email/password, untrusted origins and foreign callback URLs", async () => {
  expect((await signInSocial("10.0.0.2", { provider: "google", callbackURL: "/" })).status).toBe(404);
  const crossSiteSignOut = await callAuthRoute("sign-out", {
    method: "POST",
    ip: "10.0.0.3",
    headers: { Origin: "https://evil.example", Cookie: "__Secure-better-auth.session_token=x" },
  });
  expect(crossSiteSignOut.status).toBe(403);
  expect(
    (await signInSocial("10.0.0.4", { provider: "github", callbackURL: "https://evil.example/" })).status,
  ).toBe(403);
  const signUp = await callAuthRoute("sign-up/email", {
    method: "POST",
    ip: "10.0.0.5",
    headers: { "Content-Type": "application/json", Origin: ORIGIN },
    body: JSON.stringify({ email: "a@b.com", password: "12345678910", name: "a" }),
  });
  expect(signUp.status).toBe(404);
});

test("rate limits sign-in per IP, with counters kept in D1", async () => {
  const statuses = [];
  for (let i = 0; i < 4; i++) {
    statuses.push((await signInSocial("10.0.0.6", { provider: "github", callbackURL: "/" })).status);
  }
  expect(statuses).toEqual([200, 200, 200, 429]);
  const row = await env.DB.prepare("SELECT count FROM rate_limit WHERE key LIKE ?")
    .bind("%10.0.0.6%")
    .first<{ count: number }>();
  expect(row?.count).toBe(3);
});

test("requireUser redirects home without a valid session", async () => {
  const forged = new Request(ORIGIN, {
    headers: { Cookie: "__Secure-better-auth.session_token=forged.signature" },
  });
  const thrown = await requireUser(forged, env).catch((e: unknown) => e);
  expect(thrown).toBeInstanceOf(Response);
  expect((thrown as Response).status).toBe(302);
  expect((thrown as Response).headers.get("Location")).toBe("/");
});

async function signInWithGithub(ip: string) {
  const start = await signInSocial(ip, { provider: "github", callbackURL: "/" });
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
  const stateCookies = start.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://github.com/login/oauth/access_token") {
      return Response.json({ access_token: "gho_secret", token_type: "bearer", scope: "read:user" });
    }
    if (url === "https://api.github.com/user") {
      return Response.json({
        id: 42,
        login: "escritora",
        name: "Escritora\u200B Teste",
        email: null,
        created_at: "2015-03-01T12:00:00Z",
      });
    }
    if (url.startsWith("https://api.github.com/")) return new Response("Not Found", { status: 404 });
    return realFetch(input, init);
  });
  try {
    return await callAuthRoute(`callback/github?code=abc&state=${state}`, {
      method: "GET",
      ip,
      headers: { Cookie: stateCookies },
    });
  } finally {
    vi.unstubAllGlobals();
  }
}

test("a GitHub callback creates the user from the profile, signs in, and never stores tokens", async () => {
  await signInWithGithub("10.0.0.7");
  const callback = await signInWithGithub("10.0.0.8");

  expect(callback.status).toBe(302);
  expect(callback.headers.get("Location")).toBe("/");
  const sessionCookie = callback.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const user = await requireUser(new Request(ORIGIN, { headers: { Cookie: sessionCookie } }), env);
  expect(user).toEqual({ id: expect.any(String), name: "Escritora Teste", githubLogin: "escritora" });

  const rows = await env.DB.prepare(
    "SELECT u.email, u.github_created_at, a.access_token, a.refresh_token FROM user u JOIN account a ON a.user_id = u.id",
  ).all();
  expect(rows.results).toEqual([
    {
      email: "github-42@justwrite.invalid",
      github_created_at: Date.parse("2015-03-01T12:00:00Z"),
      access_token: null,
      refresh_token: null,
    },
  ]);
});

test("refuses to start with a secret shorter than 32 characters", () => {
  expect(() => createAuth({ ...env, BETTER_AUTH_SECRET: "short" })).toThrow(
    "BETTER_AUTH_SECRET must have at least 32 characters.",
  );
});
