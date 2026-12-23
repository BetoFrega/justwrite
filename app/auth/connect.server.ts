import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { account } from "~/db/schema";
import { hasGoogle } from "./auth.server";

export type Provider = "github" | "google";

/** The sign-in the user could still add to their account, if any. */
export async function providerToConnect(env: Env, userId: string): Promise<Provider | undefined> {
  const rows = await drizzle(env.DB).select({ id: account.providerId }).from(account).where(eq(account.userId, userId)).all();
  const offered: Provider[] = hasGoogle(env) ? ["github", "google"] : ["github"];
  return offered.find((provider) => !rows.some((row) => row.id === provider));
}
