import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/d1";
import { redirect } from "react-router";

import * as schema from "~/db/schema";
import { type Language, LANGUAGES } from "~/domain/language";
import { signInUrl } from "./back";
import type { Provider } from "./connect.server";
import { replaceHash, storeEmail } from "./email.server";
import { fetchGithubProfile, githubProfileToUser } from "./github-profile";
import { googleProfileToUser } from "./google-profile";

/** Where a failed sign-in lands; home shows a message for it. */
export const LOGIN_ERROR_URL = "/?erro=login";

// We never call GitHub or Google on the user's behalf, so provider tokens are not stored.
const withoutTokens = <T extends object>(account: T) => ({
  data: { ...account, accessToken: null, refreshToken: null, idToken: null },
});

export const hasGoogle = (env: Env) => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

/** `onIdentity` hears which provider account a callback came back with, before anything is written; throwing refuses it. */
export function createAuth(env: Env, onIdentity?: (provider: Provider, accountId: string) => Promise<void>) {
  if ((env.BETTER_AUTH_SECRET ?? "").length < 32) {
    throw new Error("BETTER_AUTH_SECRET must have at least 32 characters.");
  }
  const origin = new URL(env.BETTER_AUTH_URL).origin;
  // Runs before Better Auth looks for the user, so a confirmed address finds who already has it.
  const withEmail = async <T extends object>(provider: Provider, id: string, fields: T, confirmed?: string) => {
    await onIdentity?.(provider, id);
    if (!confirmed) return fields;
    const email = confirmed.trim().toLowerCase();
    await replaceHash(env.DB, env.BETTER_AUTH_SECRET, email);
    await storeEmail(env.DB, provider, id, email);
    return { ...fields, email };
  };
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
        scope: ["read:user", "user:email"],
        getUserInfo: async ({ accessToken }) => {
          const github = await fetchGithubProfile(accessToken);
          if (!github) return null;
          const { profile, email } = github;
          const fields = githubProfileToUser(profile as unknown as Record<string, unknown>);
          return { user: await withEmail("github", String(profile.id), fields, email), data: profile };
        },
      },
      ...(hasGoogle(env) && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID!,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          disableDefaultScope: true,
          scope: ["openid", "email", "profile"],
          includeGrantedScopes: false,
          mapProfileToUser: (profile) =>
            withEmail("google", profile.sub, googleProfileToUser(profile), profile.email_verified ? profile.email : undefined),
        },
      }),
    },
    user: {
      // Set from the GitHub profile on sign-up. They stay input fields because Better
      // Auth drops `input: false` fields from mapProfileToUser; clients cannot set
      // them only because routes/api.auth.ts does not expose /update-user.
      additionalFields: {
        githubLogin: { type: "string", required: true },
        githubCreatedAt: { type: "date", required: false },
        language: { type: "string", required: false, input: false },
        dailyReminder: { type: "boolean", required: false, input: false },
        remindersUnseen: { type: "number", required: false, input: false },
      },
    },
    account: {
      // OAuth state lives in an encrypted cookie: starting a sign-in writes nothing to D1.
      storeStateStrategy: "cookie",
      // A sign-in whose email matches a user joins them: the same person with the other provider, or a
      // row a partial sign-up left without its account. Safe only because the email is either an
      // address the provider confirmed or synthetic, keyed by the provider and its id.
      // allowDifferentEmails is for a signed-in user connecting a provider where they use another address.
      accountLinking: { trustedProviders: ["github", "google"], requireLocalEmailVerified: false, allowDifferentEmails: true },
    },
    databaseHooks: {
      account: {
        create: { before: async (account) => withoutTokens(account) },
        update: { before: async (account) => withoutTokens(account) },
      },
      // IP address and user agent are personal data we never use, so we do not keep them.
      session: { create: { before: async (s) => ({ data: { ...s, ipAddress: null, userAgent: null } }) } },
    },
    // Rate limiting is the AUTH_RATE_LIMITER binding in routes/api.auth.ts: no D1 writes.
    rateLimit: { enabled: false },
    onAPIError: { errorURL: LOGIN_ERROR_URL },
    advanced: {
      // Better Auth skips origin checks when it detects a test environment; never skip.
      disableOriginCheck: false,
      // __Host- cookies (Secure, Path=/, no Domain) cannot be planted by a sibling
      // *.frega.dev site. useSecureCookies would add a second, __Secure- prefix.
      useSecureCookies: false,
      cookiePrefix: "__Host-better-auth",
      defaultCookieAttributes: { secure: true },
    },
    telemetry: { enabled: false },
  });
}

// githubLogin is display-only: GitHub logins can be renamed and reused, so never
// authorize with it. Per-GitHub-account rules (such as the signup bonus) must key on
// the account row's account_id, the stable GitHub id.
export type AppUser = { id: string; name: string; githubLogin: string; language?: Language; createdAt: Date };

export async function getUser(request: Request, env: Env): Promise<AppUser | null> {
  const session = await createAuth(env).api.getSession({ headers: request.headers });
  if (!session) return null;
  const { id, name, githubLogin, language, createdAt, dailyReminder, remindersUnseen } = session.user;
  if (dailyReminder && remindersUnseen) {
    // A visit restarts the count that pauses the reminder. A paused one keeps it: the pages offer it again.
    await env.DB.prepare("UPDATE user SET reminders_unseen = 0 WHERE id = ?1 AND daily_reminder = 1").bind(id).run();
  }
  return { id, name, githubLogin, language: LANGUAGES.find((l) => l === language), createdAt };
}

/** For loaders and actions: the signed-in user, or a redirect to home. */
export async function requireUser(request: Request, env: Env): Promise<AppUser> {
  const user = await getUser(request, env);
  if (!user) throw redirect(signInUrl(request));
  return user;
}
