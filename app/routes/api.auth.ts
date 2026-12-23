import { redirect } from "react-router";

import { createAuth, hasGoogle, LOGIN_ERROR_URL } from "~/auth/auth.server";
import { envContext } from "~/context";
import type { Route } from "./+types/api.auth";

const SIGN_IN = "/api/auth/sign-in/social";
const CALLBACKS = ["/api/auth/callback/github", "/api/auth/callback/google"];
// Only these Better Auth endpoints are reachable over HTTP; everything else is 404.
const PUBLIC_AUTH_PATHS = new Set([SIGN_IN, ...CALLBACKS, "/api/auth/sign-out"]);

/** Only the choice of provider is read from the client: it cannot add scopes, parameters or redirect targets. */
async function signInBody(request: Request, env: Env): Promise<string> {
  const body: unknown = await request.json().catch(() => null);
  const google = hasGoogle(env) && (body as { provider?: unknown } | null)?.provider === "google";
  return JSON.stringify({ provider: google ? "google" : "github", callbackURL: "/" });
}

async function handle({ request, context }: Route.LoaderArgs | Route.ActionArgs) {
  const { pathname } = new URL(request.url);
  if (!PUBLIC_AUTH_PATHS.has(pathname)) return new Response("Not Found", { status: 404 });
  const env = context.get(envContext);
  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  if (!(await env.AUTH_RATE_LIMITER.limit({ key: rateLimitKey(ip) })).success) {
    return new Response("Too Many Requests", { status: 429 });
  }
  const auth = createAuth(env);
  if (pathname === SIGN_IN && request.method === "POST") {
    const headers = new Headers(request.headers);
    headers.set("Content-Type", "application/json");
    headers.delete("Content-Length");
    return auth.handler(new Request(request.url, { method: "POST", headers, body: await signInBody(request, env) }));
  }
  const response = await auth.handler(request);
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
