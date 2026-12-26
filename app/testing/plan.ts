import { PLANS, type Plan } from "~/credits/plans";

/** Gives a user a plan paid for until an instant, with no payment behind it. */
export const addPlan = (d1: D1Database, userId: string, plan: Plan, until: Date) =>
  d1
    .prepare(
      `INSERT INTO subscription (user_id, stripe_id, plan, daily, status, paid_from, paid_until, active_until, created_at)
       VALUES (?1, 'sub_' || ?1, ?2, ?3, 'ends', 0, ?4, ?4, 0)`,
    )
    .bind(userId, plan, PLANS[plan].daily, until.getTime())
    .run();
