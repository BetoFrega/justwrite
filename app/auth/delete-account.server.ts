import { ACCOUNT_KEY } from "~/credits/credits.server";
import { stopPlansOf } from "~/credits/subscriptions.server";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";

/**
 * Deletes a user and everything they wrote, for good. What stays is one deleted_account row per connected
 * login, so that signing up again brings neither a second bonus nor a second free roast on the same day.
 * Their plan ends too, and the caller has stopOwed cancel it at Stripe. A D1 batch is a transaction: all of it happens or none.
 */
export async function deleteAccount(d1: D1Database, userId: string, now: Date): Promise<void> {
  await d1.batch([
    d1
      .prepare(
        `INSERT INTO deleted_account (account_key, bonus_month, free_roasts, deleted_at)
         SELECT ${ACCOUNT_KEY},
           (SELECT bonus_month FROM credit_entry WHERE user_id = ?1 AND reason = 'bonus'),
           (SELECT count(*) FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
            WHERE t.user_id = ?1 AND r.tier = 'free' AND r.duel_of IS NULL AND r.created_at >= ?3),
           ?2
         FROM account a WHERE a.user_id = ?1
         ON CONFLICT (account_key) DO UPDATE SET
           bonus_month = coalesce(bonus_month, excluded.bonus_month),
           free_roasts = excluded.free_roasts + iif(deleted_at >= ?3, free_roasts, 0),
           deleted_at = excluded.deleted_at`,
      )
      .bind(userId, now.getTime(), saoPauloMidnight(saoPauloDay(now))),
    ...stopPlansOf(d1, userId, now),
    // The ledger does not cascade; everything else hangs from the user row.
    d1.prepare("DELETE FROM credit_entry WHERE user_id = ?1").bind(userId),
    d1.prepare("DELETE FROM user WHERE id = ?1").bind(userId),
  ]);
}
