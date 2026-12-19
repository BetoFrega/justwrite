import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";

export const BONUS_CREDITS = 3;
/** Total bonuses per calendar month in São Paulo, across all users: bounds what the owner pays. */
export const BONUSES_PER_MONTH = 50;
/** A GitHub account must be this old when its user signs up here to earn the bonus. */
export const MIN_GITHUB_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Grants the signup bonus once per GitHub account (account.account_id, the stable id; never the
 * login), only if the GitHub account was older than MIN_GITHUB_AGE_MS at signup and the month's
 * bonuses are under the cap. One statement: the cap and the unique id hold under concurrency.
 * Only in the São Paulo month of signup: a user over that month's cap never gets it, so no backlog
 * of eligible accounts waits to drain later months.
 */
const grantBonus = (d1: D1Database, userId: string, now: Date) => {
  const month = saoPauloDay(now).slice(0, 7);
  return d1
    .prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, github_account_id, bonus_month, created_at)
       SELECT u.id, ?2, 'bonus', a.account_id, ?3, ?4
       FROM user u JOIN account a ON a.user_id = u.id AND a.provider_id = 'github'
       WHERE u.id = ?1 AND u.github_created_at <= u.created_at - ?5 AND u.created_at >= ?7
         AND (SELECT count(*) FROM credit_entry WHERE bonus_month = ?3) < ?6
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

const balance = (d1: D1Database, userId: string) =>
  d1.prepare(`SELECT coalesce(sum(delta), 0) AS credits FROM credit_entry WHERE user_id = ?1`).bind(userId);

/** Brings the user's ledger up to date (the bonus, if due) and returns their balance. */
export async function settleCredits(d1: D1Database, userId: string, now: Date): Promise<number> {
  const [, read] = await d1.batch<{ credits: number }>([grantBonus(d1, userId, now), balance(d1, userId)]);
  return read.results[0].credits;
}
