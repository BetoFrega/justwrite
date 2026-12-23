import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { account } from "~/db/schema";
import { hasGoogle } from "./auth.server";

export type Provider = "github" | "google";

/** The sign-ins the site offers, and which of them open this account. */
export async function signInsOf(env: Env, userId: string): Promise<{ provider: Provider; connected: boolean }[]> {
  const rows = await drizzle(env.DB).select({ id: account.providerId }).from(account).where(eq(account.userId, userId)).all();
  const offered: Provider[] = hasGoogle(env) ? ["github", "google"] : ["github"];
  return offered.map((provider) => ({ provider, connected: rows.some((row) => row.id === provider) }));
}
