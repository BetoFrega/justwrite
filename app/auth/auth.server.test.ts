import { createHmac } from "node:crypto";

import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { envContext } from "~/context";
import { action, loader } from "~/routes/api.auth";
import { startPlatform } from "~/testing/platform";
import { createAuth, requireUser } from "./auth.server";
import { signInsOf } from "./connect.server";

const ORIGIN = "http://localhost:5173";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let env: Env;

beforeAll(async () => {
  proxy = await startPlatform();
  env = {
    ...proxy.env,
    BETTER_AUTH_URL: ORIGIN,
    BETTER_AUTH_SECRET: "test-secret-with-at-least-32-characters",
    GITHUB_CLIENT_ID: "test-client-id",
    GITHUB_CLIENT_SECRET: "test-client-secret",
  } as unknown as Env;
});

afterAll(() => proxy?.dispose());

// Calls the /api/auth/* resource route the way React Router does.
function callAuthRoute(path: string, init: RequestInit & { ip: string }, routeEnv = env) {
  const headers = new Headers(init.headers);
  headers.set("cf-connecting-ip", init.ip);
  const request = new Request(`${ORIGIN}/api/auth/${path}`, { ...init, headers });
  const context = new RouterContextProvider();
  context.set(envContext, routeEnv);
  const args = { request, context, params: {} } as never;
  return request.method === "GET" ? loader(args) : action(args);
}

// The route must ignore this body, but for a provider it has: more scopes, a provider parameter, foreign redirects.
const HOSTILE_BODY = JSON.stringify({
  provider: "google",
  callbackURL: "https://evil.example/",
  errorCallbackURL: "https://evil.example/",
  scopes: ["repo", "delete_repo"],
  additionalParams: { login: "victim" },
});
const post = (path: string, ip: string, headers: HeadersInit, body?: string, routeEnv = env) =>
  callAuthRoute(path, { method: "POST", ip, headers: { Origin: ORIGIN, ...headers }, body }, routeEnv);
const signInSocial = (ip: string) =>
  post("sign-in/social", ip, { "Content-Type": "application/json" }, HOSTILE_BODY);
const cookieHeader = (response: Response) =>
  response.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const count = async (table: string) =>
  (await env.DB.prepare(`SELECT count(*) AS n FROM ${table}`).first<{ n: number }>())!.n;

// __Host- (so Secure, Path=/, no Domain): a sibling *.frega.dev site cannot plant them.
function expectHostCookies(response: Response, names: string[]) {
  const cookies = response.headers.getSetCookie();
  expect(cookies.map((c) => c.split("=")[0]).sort()).toEqual(names.map((n) => `__Host-better-auth.${n}`));
  for (const cookie of cookies) {
    expect(cookie).toMatch(/^[\w.-]+=[^;]*; Max-Age=\d+; Path=\/; HttpOnly; Secure; SameSite=Lax$/);
  }
}

const withGoogle = (): Env => ({ ...env, GOOGLE_CLIENT_ID: "google-id", GOOGLE_CLIENT_SECRET: "google-secret" });
/** Gives these users something to lose: each waives a theme. */
const use = (...ids: string[]) =>
  env.DB.batch(
    ids.map((id) =>
      env.DB.prepare("INSERT INTO prompt_waiver (user_id, prompt_id, created_at) VALUES (?, (SELECT min(id) FROM prompt), 1)").bind(id),
    ),
  );
const userOf = (response: Response) =>
  requireUser(new Request(ORIGIN, { headers: { Cookie: cookieHeader(response) } }), env);

const startGoogle = (path: "sign-in/social" | "link-social", ip: string, cookie = "") =>
  post(path, ip, { "Content-Type": "application/json", Cookie: cookie }, HOSTILE_BODY, withGoogle());

/** Google sends the user back, signed in there as the account `sub`. */
async function returnFromGoogle(start: Response, sub: string, ip: string, email = {}, session = "") {
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
  const claims = { iss: "https://accounts.google.com", aud: "google-id", sub, name: "Escritora", ...email };
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const idToken = `${part({ alg: "RS256" })}.${part(claims)}.x`;
  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input instanceof Request ? input.url : input) === "https://oauth2.googleapis.com/token"
      ? Response.json({ access_token: "ya29", id_token: idToken, token_type: "Bearer", expires_in: 3600 })
      : realFetch(input, init),
  );
  try {
    const headers = { Cookie: `${cookieHeader(start)}; ${session}` };
    return await callAuthRoute(`callback/google?code=abc&state=${state}`, { method: "GET", ip, headers }, withGoogle());
  } finally {
    vi.unstubAllGlobals();
  }
}

test("GitHub sign-in ignores the client body, asks only for the profile and the address and writes nothing to D1", async () => {
  const response = await signInSocial("10.0.0.1");

  expect(response.status).toBe(200);
  const url = new URL(((await response.json()) as { url: string }).url);
  expect(url.origin + url.pathname).toBe("https://github.com/login/oauth/authorize");
  expect(url.searchParams.get("scope")).toBe("read:user user:email");
  expect(url.searchParams.get("login")).toBeNull();
  expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/github`);
  expectHostCookies(response, ["oauth_state"]);
  expect(await count("verification")).toBe(0);
});

test("Google sign-in, once configured, ignores the client body and signs in one user per Google id", async () => {
  const start = await startGoogle("sign-in/social", "10.0.1.1");
  const url = new URL(((await start.clone().json()) as { url: string }).url);
  expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
  expect(url.searchParams.get("scope")).toBe("openid email profile");
  expect(url.searchParams.get("login")).toBeNull();
  expect(url.searchParams.get("redirect_uri")).toBe(`${ORIGIN}/api/auth/callback/google`);

  const back = await returnFromGoogle(start, "1234567890", "10.0.1.1");
  expect(back.headers.get("Location")).toBe("/");
  const user = await userOf(back);
  expect(user.name).toBe("Escritora");
  const row = await env.DB.prepare(
    "SELECT u.email, u.image, a.account_id, a.access_token, a.id_token FROM user u JOIN account a ON a.user_id = u.id WHERE u.id = ?",
  )
    .bind(user.id)
    .first();
  expect(row).toEqual({ email: "google-1234567890@justwrite.invalid", image: null, account_id: "1234567890", access_token: null, id_token: null });
  await env.DB.prepare("DELETE FROM user").run();
});

test("a signed-in user connects Google, and then either one opens the same account", async () => {
  const github = await signInWithGithub("10.0.2.1", 50, "ana");
  const ana = await userOf(github);
  expect(await signInsOf(withGoogle(), ana.id)).toEqual([{ provider: "github", connected: true }, { provider: "google", connected: false }]);
  expect(await signInsOf(env, ana.id)).toEqual([{ provider: "github", connected: true }]);

  const back = await returnFromGoogle(await startGoogle("link-social", "10.0.2.1", cookieHeader(github)), "777", "10.0.2.1");
  expect(back.headers.get("Location")).toBe("/conta?conectada");
  expect((await signInsOf(withGoogle(), ana.id)).every((s) => s.connected)).toBe(true);
  const later = await returnFromGoogle(await startGoogle("sign-in/social", "10.0.2.2"), "777", "10.0.2.2");
  expect(await userOf(later)).toEqual(ana);
  expect(await count("user")).toBe(1);

  // Two accounts already used stay apart.
  const bia = await signInWithGithub("10.0.2.3", 51, "bia");
  await use(ana.id, (await userOf(bia)).id);
  const taken = await returnFromGoogle(await startGoogle("link-social", "10.0.2.3", cookieHeader(bia)), "777", "10.0.2.3", {}, cookieHeader(bia));
  expect(taken.headers.get("Location")).toMatch(/^\/conta\?erro=conexao&error=account_already_linked_to_different_user/);
  expect((await userOf(await returnFromGoogle(await startGoogle("sign-in/social", "10.0.2.4"), "777", "10.0.2.4"))).id).toBe(ana.id);
  await env.DB.prepare("DELETE FROM user").run();
});

test("the same confirmed address opens the same account, whichever provider comes first", async () => {
  const ana = [{ email: "outra@x.com", primary: false, verified: true }, { email: "Ana@x.com", primary: true, verified: true }];
  // This account predates the address: her next GitHub sign-in stores it.
  const first = await userOf(await signInWithGithub("10.0.3.1", 60, "ana"));
  expect((await userOf(await signInWithGithub("10.0.3.1", 60, "ana", true, ana))).id).toBe(first.id);
  const google = async (sub: string, email: object) =>
    userOf(await returnFromGoogle(await startGoogle("sign-in/social", `10.0.3.${sub}`), sub, `10.0.3.${sub}`, email));

  expect(await google("901", { email: "ana@x.com", email_verified: true })).toEqual(first);
  expect((await google("902", { email: "ana@x.com", email_verified: false })).id).not.toBe(first.id);
  expect((await google("903", { email: "outra@x.com", email_verified: true })).id).not.toBe(first.id);

  const bia = await google("904", { email: "bia@x.com", email_verified: true });
  const unconfirmed = [{ email: "bia@x.com", primary: true, verified: false }];
  expect((await userOf(await signInWithGithub("10.0.3.2", 61, "falsa", true, unconfirmed))).id).not.toBe(bia.id);
  const confirmed = [{ email: "bia@x.com", primary: true, verified: true }];
  expect((await userOf(await signInWithGithub("10.0.3.3", 62, "bia", true, confirmed))).id).toBe(bia.id);

  const emails = await env.DB.prepare("SELECT email FROM user").all<{ email: string }>();
  const confirmedOnes = emails.results.map((u) => u.email).filter((email) => !email.endsWith("@justwrite.invalid"));
  expect(confirmedOnes.sort()).toEqual(["ana@x.com", "bia@x.com", "outra@x.com"]);
  await env.DB.prepare("DELETE FROM user").run();
});

test("a row that still holds the hash of the address is found by the other provider", async () => {
  const github = await userOf(await signInWithGithub("10.0.7.1", 95, "ana"));
  const key = createHmac("sha256", `email:${env.BETTER_AUTH_SECRET}`).update("ana@x.com").digest("hex");
  await env.DB.prepare("UPDATE user SET email = ?").bind(`${key}@justwrite.invalid`).run();
  const address = { email: "Ana@x.com", email_verified: true };
  const google = await userOf(await returnFromGoogle(await startGoogle("sign-in/social", "10.0.7.2"), "950", "10.0.7.2", address));
  expect(google.id).toBe(github.id);
  expect(await env.DB.prepare("SELECT email FROM user").first("email")).toBe("ana@x.com");
  await env.DB.prepare("DELETE FROM user").run();
});

test("a sign-in that began at a page of ours ends there, never at another site", async () => {
  const landing = async (back: string, ip: string) => {
    const start = await post("sign-in/social", ip, { "Content-Type": "application/json" }, JSON.stringify({ provider: "google", back }), withGoogle());
    return (await returnFromGoogle(start, "970", ip)).headers.get("Location");
  };
  expect(await landing("/textos/5?versao=2", "10.0.9.1")).toBe("/textos/5?versao=2");
  expect(await landing("https://evil.example/", "10.0.9.2")).toBe("/");
  // Refused at the provider, the page is still known for the next try.
  const start = await post("sign-in/social", "10.0.9.3", { "Content-Type": "application/json" }, JSON.stringify({ provider: "google", back: "/conta" }), withGoogle());
  const headers = { Cookie: cookieHeader(start) };
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state");
  const refused = await callAuthRoute(`callback/google?error=access_denied&state=${state}`, { method: "GET", ip: "10.0.9.3", headers }, withGoogle());
  expect(refused.headers.get("Location")).toBe("/?erro=login&volta=%2Fconta&error=access_denied");
  await env.DB.prepare("DELETE FROM user").run();
});

test("who is signed in can confirm a missing address with the login they already use", async () => {
  const signedIn = cookieHeader(await returnFromGoogle(await startGoogle("sign-in/social", "10.0.8.1"), "960", "10.0.8.1"));
  const body = JSON.stringify({ provider: "google", confirmEmail: true, callbackURL: "https://evil.example" });
  const start = await post("link-social", "10.0.8.2", { "Content-Type": "application/json", Cookie: signedIn }, body, withGoogle());
  const back = await returnFromGoogle(start, "960", "10.0.8.2", { email: "ana@x.com", email_verified: true }, signedIn);
  expect(back.headers.get("Location")).toBe("/conta");
  expect((await env.DB.prepare("SELECT email FROM user").all()).results).toEqual([{ email: "ana@x.com" }]);
  await env.DB.prepare("DELETE FROM user").run();
});

test("another account of a provider they already use is refused, and nothing changes", async () => {
  const signIn = async (sub: string, ip: string) => cookieHeader(await returnFromGoogle(await startGoogle("sign-in/social", ip), sub, ip));
  const mine = await signIn("970", "10.0.9.1");
  const accounts = () => env.DB.prepare("SELECT account_id, user_id FROM account ORDER BY account_id").all().then((r) => r.results);
  const comeBackAs = async (sub: string, ip: string) => {
    const start = await startGoogle("link-social", ip, mine);
    return (await returnFromGoogle(start, sub, ip, { email: "ana@x.com", email_verified: true }, mine)).headers.get("Location");
  };
  const before = await accounts();
  expect(await comeBackAs("971", "10.0.9.2")).toBe("/conta?erro=outra");
  expect(await accounts()).toEqual(before);

  // Nor does it join them when the other one already opens an account here.
  await signIn("972", "10.0.9.3");
  const both = await accounts();
  expect(await comeBackAs("972", "10.0.9.4")).toBe("/conta?erro=outra");
  expect(await accounts()).toEqual(both);
  expect(await env.DB.prepare("SELECT count(*) AS n FROM user WHERE email = 'ana@x.com'").first("n")).toBe(0);
  await env.DB.prepare("DELETE FROM user").run();
});

test("an address two used accounts already share changes neither", async () => {
  const address = { email: "ana@x.com", email_verified: true };
  const google = async (ip: string) => userOf(await returnFromGoogle(await startGoogle("sign-in/social", ip), "910", ip, address));
  const github = await userOf(await signInWithGithub("10.0.4.1", 70, "ana"));
  const other = await google("10.0.4.2");
  await use(github.id, other.id);
  const emails = [{ email: "ana@x.com", primary: true, verified: true }];

  expect((await userOf(await signInWithGithub("10.0.4.3", 70, "ana", true, emails))).id).toBe(github.id);
  expect((await google("10.0.4.4")).id).toBe(other.id);
  await env.DB.prepare("DELETE FROM user").run();
});

test("connecting a login that opens an unused account joins the two, whichever is open", async () => {
  for (const [n, used] of ["github", "google"].entries()) {
    const ip = `10.0.5.${n}`;
    const github = await signInWithGithub(ip, 80 + n, "ana");
    const google = await returnFromGoogle(await startGoogle("sign-in/social", ip), `80${n}`, ip);
    const kept = await userOf(used === "github" ? github : google);
    await use(kept.id);
    // A draft left empty, as a theme's page creates one, is not use.
    const spare = await userOf(used === "github" ? google : github);
    await env.DB.batch([
      env.DB.prepare("INSERT OR IGNORE INTO prompt (id, theme, checks, free_constraints, source, status, created_at, language) VALUES (900, 'T', '[]', '[]', 'generated', 'queued', 0, 'pt-BR')"),
      env.DB.prepare("INSERT INTO text (user_id, prompt_id, title, body, updated_at) VALUES (?, 900, '', '', 0)").bind(spare.id),
    ]);

    const back = await returnFromGoogle(await startGoogle("link-social", ip, cookieHeader(github)), `80${n}`, ip, {}, cookieHeader(github));
    expect(back.headers.get("Location")).toBe("/conta?conectada");
    // Both open sessions go on, in the account that was used.
    expect((await userOf(github)).id).toBe(kept.id);
    expect((await userOf(google)).id).toBe(kept.id);
    expect(await count("user")).toBe(1);
    expect(await count("account")).toBe(2);
    await env.DB.batch(["prompt_waiver", "user"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
  }
});

test("an old account and the unused one its owner opened with the other login join at the next sign-in", async () => {
  const address = { email: "ana@x.com", email_verified: true };
  const emails = [{ email: "ana@x.com", primary: true, verified: true }];
  // No address was stored for the old account, so Google opens a second one.
  const old = await userOf(await signInWithGithub("10.0.6.1", 90, "ana"));
  await use(old.id);
  const google = () => startGoogle("sign-in/social", "10.0.6.2").then((start) => returnFromGoogle(start, "990", "10.0.6.2", address));
  expect((await userOf(await google())).id).not.toBe(old.id);

  expect((await userOf(await signInWithGithub("10.0.6.3", 90, "ana", true, emails))).id).toBe(old.id);
  expect((await userOf(await google())).id).toBe(old.id);
  expect(await count("user")).toBe(1);
  await env.DB.batch(["prompt_waiver", "user"].map((table) => env.DB.prepare(`DELETE FROM ${table}`)));
});

test("connecting needs a session, from our own pages", async () => {
  expect((await startGoogle("link-social", "10.0.2.5")).status).toBe(401);
  const cookie = cookieHeader(await signInWithGithub("10.0.2.6", 52, "caio"));
  const crossSite = { Origin: "https://evil.example", Cookie: cookie };
  expect((await post("link-social", "10.0.2.6", crossSite, HOSTILE_BODY, withGoogle())).status).toBe(403);
  await env.DB.prepare("DELETE FROM user").run();
});

test("refuses email/password and cross-site sign-out", async () => {
  const crossSite = { Origin: "https://evil.example", Cookie: "__Host-better-auth.session_token=x" };
  expect((await post("sign-out", "10.0.0.3", crossSite)).status).toBe(403);
  const signUp = JSON.stringify({ email: "a@b.com", password: "12345678910", name: "a" });
  expect((await post("sign-up/email", "10.0.0.5", { "Content-Type": "application/json" }, signUp)).status).toBe(404);
});

test("rate limits auth requests per IPv6 /64", async () => {
  const statuses = [];
  for (let i = 1; i <= 11; i++) {
    statuses.push((await signInSocial(i % 2 ? `2001:db8:1:2::${i}` : `2001:db8:1:2:0:${i}:0:1`)).status);
  }
  expect(statuses).toEqual([...Array(10).fill(200), 429]);
  expect((await signInSocial("2001:db8:1:3::1")).status).toBe(200);
});

test("a visit restarts the count of reminders, unless they are paused", async () => {
  const cookie = cookieHeader(await returnFromGoogle(await startGoogle("sign-in/social", "10.0.10.1"), "980", "10.0.10.1"));
  const visit = async (reminder: number) => {
    await env.DB.prepare("UPDATE user SET daily_reminder = ?1, reminders_unseen = 5").bind(reminder).run();
    await requireUser(new Request(ORIGIN, { headers: { Cookie: cookie } }), env);
    return env.DB.prepare("SELECT reminders_unseen AS n FROM user").first("n");
  };
  expect([await visit(1), await visit(0)]).toEqual([0, 5]);
  await env.DB.prepare("DELETE FROM user").run();
});

test("requireUser redirects home without a valid session", async () => {
  const forged = new Request(ORIGIN, {
    headers: { Cookie: "__Host-better-auth.session_token=forged.signature" },
  });
  const thrown = await requireUser(forged, env).catch((e: unknown) => e);
  expect(thrown).toBeInstanceOf(Response);
  expect((thrown as Response).status).toBe(302);
  expect((thrown as Response).headers.get("Location")).toBe("/");
});

async function signInWithGithub(ip: string, id: number, login: string, withStateCookie = true, emails?: object[]) {
  const start = await signInSocial(ip);
  const state = new URL(((await start.json()) as { url: string }).url).searchParams.get("state")!;
  const profile = { id, login, name: "Escritora\u200B Teste", email: null, created_at: "2015-03-01T12:00:00Z" };

  const realFetch = globalThis.fetch;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://github.com/login/oauth/access_token") {
      return Response.json({ access_token: "gho_secret", token_type: "bearer", scope: "read:user" });
    }
    if (url === "https://api.github.com/user") return Response.json(profile);
    if (url === "https://api.github.com/user/emails" && emails) return Response.json(emails);
    if (url.startsWith("https://api.github.com/")) return new Response("Not Found", { status: 404 });
    return realFetch(input, init);
  });
  try {
    const cookie = withStateCookie ? cookieHeader(start) : "";
    return await callAuthRoute(`callback/github?code=abc&state=${state}`, {
      method: "GET",
      ip,
      headers: { Cookie: cookie, "User-Agent": "Navegador/1.0", "X-Forwarded-For": ip },
    });
  } finally {
    vi.unstubAllGlobals();
  }
}

test("a GitHub callback signs in one user per GitHub id, adopting an orphan user row", async () => {
  // A user left without its account by a sign-up interrupted between the two writes.
  await env.DB.prepare(
    "INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at) VALUES ('orphan', 'Órfã', 'github-42@justwrite.invalid', 0, 'orfa', 1, 1)",
  ).run();

  const adopted = await signInWithGithub("10.0.0.7", 42, "orfa");
  const created = await signInWithGithub("10.0.0.8", 43, "escritora");

  expect(created.status).toBe(302);
  expect(created.headers.get("Location")).toBe("/");
  expectHostCookies(created, ["oauth_state", "session_token"]);
  expect((await userOf(adopted)).id).toBe("orphan");
  const user = await userOf(created);
  expect(user).toEqual({ id: expect.any(String), name: "Escritora Teste", githubLogin: "escritora", createdAt: expect.any(Date) });

  const rows = await env.DB.prepare(
    "SELECT u.id, u.github_created_at, a.account_id, a.access_token, a.refresh_token FROM user u JOIN account a ON a.user_id = u.id ORDER BY a.account_id",
  ).all();
  const noTokens = { access_token: null, refresh_token: null };
  expect(rows.results).toEqual([
    { id: "orphan", account_id: "42", github_created_at: null, ...noTokens },
    { id: user.id, account_id: "43", github_created_at: Date.parse("2015-03-01T12:00:00Z"), ...noTokens },
  ]);
  const sessions = await env.DB.prepare("SELECT DISTINCT ip_address, user_agent FROM session").all();
  expect(sessions.results).toEqual([{ ip_address: null, user_agent: null }]);

  const signOut = await post("sign-out", "10.0.0.8", { Cookie: cookieHeader(created) });
  expect(signOut.status).toBe(200);
  expectHostCookies(signOut, ["dont_remember", "oauth_state", "session_data", "session_token"]);
});

test("a failed GitHub sign-in returns home with the error flag", async () => {
  const noStateCookie = await signInWithGithub("10.0.0.9", 44, "semcookie", false);
  expect(noStateCookie.headers.get("Location")).toBe("/?erro=login&error=state_mismatch");
  const badProfile = await signInWithGithub("10.0.0.10", 45, "not a login");
  expect(badProfile.headers.get("Location")).toBe("/?erro=login");
  expect(await count("user")).toBe(2);
});

test("refuses to start with a secret shorter than 32 characters", () => {
  expect(() => createAuth({ ...env, BETTER_AUTH_SECRET: "short" })).toThrow(
    "BETTER_AUTH_SECRET must have at least 32 characters.",
  );
});
