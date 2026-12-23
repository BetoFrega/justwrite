import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { STALE_PENDING_MS } from "~/roast/roast";

export const BONUS_CREDITS = 3;
/** Total bonuses per calendar month in São Paulo, across all users: bounds what the owner pays. */
export const BONUSES_PER_MONTH = 50;
/** A GitHub account must be this old when its user signs up here to earn the bonus. */
export const MIN_GITHUB_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The stable id of a login (account row `a`), as the bonus and deleted_account record it. */
export const ACCOUNT_KEY = "iif(a.provider_id = 'google', 'google:', '') || a.account_id";

/**
 * Grants the signup bonus once per user and per GitHub or Google account (account.account_id, the
 * stable id; never the login), only while the month's bonuses are under the cap. A GitHub account
 * must have been older than MIN_GITHUB_AGE_MS at signup; Google does not say how old its accounts
 * are. One statement: the cap and the unique id hold under concurrency. Only in the São Paulo month
 * of signup: a user over that month's cap never gets it, so no backlog of eligible accounts waits
 * to drain later months.
 */
const grantBonus = (d1: D1Database, userId: string, now: Date) => {
  const month = saoPauloDay(now).slice(0, 7);
  return d1
    .prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, github_account_id, bonus_month, created_at)
       SELECT u.id, ?2, 'bonus', ${ACCOUNT_KEY}, ?3, ?4
       FROM user u JOIN account a ON a.user_id = u.id
       WHERE u.id = ?1 AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.user_id = u.id AND e.reason = 'bonus')
         AND (a.provider_id = 'google' OR u.github_created_at <= u.created_at - ?5) AND u.created_at >= ?7
         AND NOT EXISTS (SELECT 1 FROM deleted_account WHERE account_key = ${ACCOUNT_KEY} AND bonus_month IS NOT NULL)
         AND (SELECT count(*) FROM credit_entry WHERE bonus_month = ?3)
           + (SELECT count(*) FROM deleted_account WHERE bonus_month = ?3) < ?6
       ORDER BY a.provider_id LIMIT 1
       ON CONFLICT DO NOTHING`,
    )
    .bind(
      userId,
      BONUS_CREDITS,
      month,
      now.getTime(),
      MIN_GITHUB_AGE_MS,
      BONUSES_PER_MONTH,
      saoPauloMidnight(`${month}-01`),
    );
};

/**
/** Refunds a user gets in any 24 hours: a text that keeps failing cannot replay one credit. */
export const REFUNDS_PER_DAY = 2;
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Refunds the user's oldest debited paid roast that failed, or stayed pending past
 * STALE_PENDING_MS (its Worker died; finish will not settle it). Idempotent: one refund per roast.
 * Only while the user has fewer than REFUNDS_PER_DAY refunds dated from 24h before that roast on,
 * so a failure past the cap stays spent for good. One row per call keeps the cap exact.
 */
const refundFailedRoasts = (d1: D1Database, userId: string, now: Date) =>
  d1
    .prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at)
       SELECT t.user_id, 1, 'refund', r.id, ?2
       FROM roast r JOIN text_version v ON v.id = r.text_version_id JOIN text t ON t.id = v.text_id
       WHERE t.user_id = ?1 AND r.tier = 'paid'
         AND (r.status = 'failed' OR (r.status = 'pending' AND r.created_at <= ?2 - ?3))
         AND EXISTS (SELECT 1 FROM credit_entry d WHERE d.roast_id = r.id AND d.reason = 'roast')
         AND NOT EXISTS (SELECT 1 FROM credit_entry e WHERE e.roast_id = r.id AND e.reason = 'refund')
         AND (SELECT count(*) FROM credit_entry e
              WHERE e.user_id = ?1 AND e.reason = 'refund' AND e.created_at > r.created_at - ?4) < ?5
       ORDER BY r.id LIMIT 1`,
    )
    .bind(userId, now.getTime(), STALE_PENDING_MS, DAY_MS, REFUNDS_PER_DAY);

const balance = (d1: D1Database, userId: string) =>
  d1.prepare(`SELECT coalesce(sum(delta), 0) AS credits FROM credit_entry WHERE user_id = ?1`).bind(userId);

/** Brings the user's ledger up to date (the bonus if due, refunds) and returns their balance. */
export async function settleCredits(d1: D1Database, userId: string, now: Date): Promise<number> {
  const [, , read] = await d1.batch<{ credits: number }>([
    grantBonus(d1, userId, now),
    refundFailedRoasts(d1, userId, now),
    balance(d1, userId),
  ]);
  return read.results[0].credits;
}
