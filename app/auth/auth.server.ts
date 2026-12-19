import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { redirect } from "react-router";

import * as schema from "~/db/schema";
import { githubProfileToUser } from "./github-profile";

// Only these Better Auth endpoints are reachable over HTTP; everything else is 404.
const PUBLIC_AUTH_PATHS = new Set([
  "/api/auth/sign-in/social",
  "/api/auth/callback/github",
  "/api/auth/sign-out",
]);

export function isPublicAuthPath(pathname: string): boolean {
  return PUBLIC_AUTH_PATHS.has(pathname);
}

// We never call GitHub on the user's behalf, so provider tokens are not stored.
const withoutTokens = <T extends object>(account: T) => ({
  data: { ...account, accessToken: null, refreshToken: null, idToken: null },
});

export function createAuth(env: Env) {
  if ((env.BETTER_AUTH_SECRET ?? "").length < 32) {
    throw new Error("BETTER_AUTH_SECRET must have at least 32 characters.");
  }
  const origin = new URL(env.BETTER_AUTH_URL).origin;
  return betterAuth({
    baseURL: origin,
    basePath: "/api/auth",
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [origin],
    database: drizzleAdapter(drizzle(env.DB, { schema }), { provider: "sqlite", schema }),
    emailAndPassword: { enabled: false },
    socialProviders: {
      github: {
        clientId: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        disableDefaultScope: true,
        scope: ["read:user"],
        mapProfileToUser: (profile) => githubProfileToUser(profile as unknown as Record<string, unknown>),
      },
    },
    user: {
      // Set from the GitHub profile on sign-up. They stay input fields because Better
      // Auth drops `input: false` fields from mapProfileToUser; clients cannot set
      // them only because /update-user is not in PUBLIC_AUTH_PATHS.
      additionalFields: {
        githubLogin: { type: "string", required: true },
        githubCreatedAt: { type: "date", required: false },
      },
    },
    databaseHooks: {
      account: {
        create: { before: async (account) => withoutTokens(account) },
        update: { before: async (account) => withoutTokens(account) },
      },
    },
    rateLimit: { enabled: true, storage: "database" },
    advanced: {
      // Better Auth skips origin checks when it detects a test environment; never skip.
      disableOriginCheck: false,
      useSecureCookies: true,
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
    },
    telemetry: { enabled: false },
  });
}

export type AppUser = { id: string; name: string; githubLogin: string };

export async function getUser(request: Request, env: Env): Promise<AppUser | null> {
  const session = await createAuth(env).api.getSession({ headers: request.headers });
  if (!session) return null;
  const { id, name, githubLogin } = session.user;
  return { id, name, githubLogin };
}

/** For loaders and actions: the signed-in user, or a redirect to home. */
export async function requireUser(request: Request, env: Env): Promise<AppUser> {
  const user = await getUser(request, env);
  if (!user) throw redirect("/");
  return user;
}
