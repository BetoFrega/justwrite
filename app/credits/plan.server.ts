import type { Plan } from "./plans";

/** The roasts a day that a user's plan brings at an instant; 0 without one (positional parameters `user` and `now`). */
export const dailyOf = (user: string, now: string) =>
  `(SELECT coalesce(max(daily), 0) FROM subscription WHERE user_id = ${user} AND active_until > ${now})`;

/** The user's plan at `now`; null without one. */
export const getPlan = (d1: D1Database, userId: string, now: Date) =>
  d1
    .prepare("SELECT plan, daily FROM subscription WHERE user_id = ?1 AND active_until > ?2 ORDER BY daily DESC LIMIT 1")
    .bind(userId, now.getTime())
    .first<{ plan: Plan; daily: number }>();
