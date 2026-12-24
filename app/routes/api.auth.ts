import { getOAuthState } from "better-auth/api";
import { redirect } from "react-router";

import { createAuth, hasGoogle, LOGIN_ERROR_URL } from "~/auth/auth.server";
import { backPath } from "~/auth/back";
import type { Provider } from "~/auth/connect.server";
import { joinUsers, usesAnother, userWith } from "~/auth/join.server";
import { envContext } from "~/context";
import type { Route } from "./+types/api.auth";

const SIGN_IN = "/api/auth/sign-in/social";
// Adds a provider to the signed-in user.
const CONNECT = "/api/auth/link-social";
const CONNECTED_URL = "/conta?conectada";
const CALLBACKS = ["/api/auth/callback/github", "/api/auth/callback/google"];
// Only these Better Auth endpoints are reachable over HTTP; everything else is 404.
const PUBLIC_AUTH_PATHS = new Set([SIGN_IN, CONNECT, ...CALLBACKS, "/api/auth/sign-out"]);

/** Only the provider and one of our own pages to return to are read from the client: it cannot add scopes, parameters or redirect targets. */
async function startBody(request: Request, env: Env, connect: boolean): Promise<string> {
  const body = (await request.json().catch(() => null)) as { provider?: unknown; confirmEmail?: unknown; back?: unknown } | null;
  const google = hasGoogle(env) && body?.provider === "google";
  const provider = google ? "google" : "github";
  const back = backPath(body?.back);
  return JSON.stringify(
    connect
      ? { provider, callbackURL: body?.confirmEmail === true ? "/conta" : CONNECTED_URL, errorCallbackURL: "/conta?erro=conexao" }
      : {
          provider,
          callbackURL: back ?? "/",
          errorCallbackURL: back ? `${LOGIN_ERROR_URL}&${new URLSearchParams({ volta: back })}` : LOGIN_ERROR_URL,
        },
  );
}

async function handle({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
  const { pathname } = new URL(request.url);
  if (!PUBLIC_AUTH_PATHS.has(pathname)) return new Response("Not Found", { status: 404 });
  const env = context.get(envContext);
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.AUTH_RATE_LIMITER.limit({ key: rateLimitKey(ip) })).success) {
    return new Response("Too Many Requests", { status: 429 });
  }
  let identity: [Provider, string] | undefined;
  let refused = false;
  const auth = createAuth(env, async (...from) => {
    identity = from;
    // Someone signed in came to connect or confirm. A second account of the same provider would open
    // theirs too, with nothing on /conta to show it: it may be another person's, left open in the browser.
    const link = (await getOAuthState())?.link;
    if (!link || !(await usesAnother(env.DB, link.userId, ...from))) return;
    refused = true;
    throw new Error("Outra conta do mesmo provedor.");
  });
  if ((pathname === SIGN_IN || pathname === CONNECT) && request.method === "POST") {
    const headers = new Headers(request.headers);
    headers.set("Content-Type", "application/json");
    headers.delete("Content-Length");
    const body = await startBody(request, env, pathname === CONNECT);
    return auth.handler(new Request(request.url, { method: "POST", headers, body }));
  }
  const response = await auth.handler(request);
  if (refused) return redirect("/conta?erro=outra");
  // Only connecting ends in this error: the provider account already opens another account.
  if (identity && response.headers.get("Location")?.includes("error=account_already_linked_to_different_user")) {
    const session = await auth.api.getSession({ headers: request.headers });
    const owner = await userWith(env.DB, ...identity);
    // The same user when storeEmail has just joined the two.
    if (session && owner && (session.user.id === owner || (await joinUsers(env.DB, session.user.id, owner)))) {
      const headers = new Headers(response.headers);
      headers.set("Location", CONNECTED_URL);
      return new Response(null, { status: response.status, headers });
    }
  }
  // Better Auth logs, then answers a bare 500, when the callback throws (for example,
  // on a profile that githubProfileToUser rejects).
  return CALLBACKS.includes(pathname) && response.status >= 500 ? redirect(LOGIN_ERROR_URL) : response;
}

/** One bucket per IPv4 address or IPv6 /64, which one client usually holds whole. */
function rateLimitKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head, tail = ""] = ip.toLowerCase().split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}

export const loader = handle;
export const action = handle;
