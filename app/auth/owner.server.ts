import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";

import { account } from "~/db/schema";

/** Whether the user is who runs the site: matched by the GitHub account id, never by the login. */
export async function isOwner(env: Env, userId: string): Promise<boolean> {
  const row = await drizzle(env.DB)
    .select({ id: account.id })
    .from(account)
    .where(
      and(eq(account.userId, userId), eq(account.providerId, "github"), eq(account.accountId, env.OWNER_GITHUB_ID)),
    )
    .get();
  return row !== undefined;
}
