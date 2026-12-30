import type { Language } from "~/domain/language";
import { STRINGS } from "~/ui/strings";
import { PACK } from "./pack";
import { PLANS, type Plan } from "./plans";
import { refundableSince, sellsCredits, sendRefund } from "./purchases.server";
import { stripe } from "./stripe.server";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Plans are for sale only where credits are and SELLS_PLANS is set. Those already sold keep going without it. */
export const sellsPlans = (env: Env): boolean => sellsCredits(env) && env.SELLS_PLANS === "1";

const LIVE = "status IN ('renews', 'ends')";

/** Opens a Stripe page to subscribe to a plan and returns its address. `back`: the page of ours the buyer came from. */
export async function startSubscription(env: Env, userId: string, plan: Plan, language: Language, back?: string): Promise<string> {
  const name = STRINGS[language].plans.product(plan);
  const amount = String(PLANS[plan].amount);
  const page = `${env.BETTER_AUTH_URL}/creditos`;
  const volta = back ? `volta=${encodeURIComponent(back)}` : "";
  const { url } = await stripe<{ url: string }>(env, "/checkout/sessions", {
    mode: "subscription",
    locale: language,
    // Left to choose, Stripe leaves Pix out of subscriptions.
    "allowed_payment_method_types[0]": "card",
    "allowed_payment_method_types[1]": "pix",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": PACK.currency,
    "line_items[0][price_data][unit_amount]": amount,
    "line_items[0][price_data][recurring][interval]": "month",
    "line_items[0][price_data][product_data][name]": name,
    // Without it, the buyer's bank would ask them to authorize up to R$ 400 a month.
    "payment_method_options[pix][mandate_options][amount]": amount,
    "payment_method_options[pix][mandate_options][payment_schedule]": "monthly",
    "adaptive_pricing[enabled]": "false",
    "subscription_data[description]": name,
    "subscription_data[metadata][justwrite_user]": userId,
    "subscription_data[metadata][justwrite_plan]": plan,
    // Stripe fills in the id.
    success_url: `${page}?assinatura={CHECKOUT_SESSION_ID}${volta && `&${volta}`}`,
    cancel_url: `${page}${volta && `?${volta}`}`,
  });
  return url;
}

/** The parts of a Stripe subscription that matter here. Another product on the same Stripe account has no such metadata. */
interface StripeSubscription {
  status: string;
  created: number;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  metadata: { justwrite_user?: string; justwrite_plan?: string };
  latest_invoice: {
    amount_paid: number;
    currency: string;
    lines: { data: { period: { start: number; end: number } }[] };
    payments: { data: { status: string; payment: { payment_intent?: string } }[] };
  } | null;
}

/** São Paulo's day number of an instant (UTC−3 all year, as in saoPauloMidnight). */
// D1 binds numbers as reals: without the cast, days and centavos would come out in fractions.
const dayOf = (instant: string) => `(CAST(${instant} - 10800000 AS INTEGER) / 86400000)`;
/** What a plan `s` stopped at an instant gives back of its last payment `p`: the days of the month from `first` on, a day number. */
const unused = (first: string) =>
  `(p.amount * max(${dayOf("s.paid_until")} - max(${first}, ${dayOf("s.paid_from")}), 0) / (${dayOf("s.paid_until")} - ${dayOf("s.paid_from")}))`;
const LAST_PAYMENT = "p.id = (SELECT max(id) FROM purchase WHERE subscription_id = s.id) AND p.status = 'paid'";

/**
 * Ends live plans here at once, those that `which` picks (SQL on subscription, with ?2 as `value`): stopOwed then
 * cancels them at Stripe. Gives back the days not used, today's among them or not; null gives nothing back.
 */
const stopPlans = (d1: D1Database, which: string, value: string | number, giveBack: "with today" | "from tomorrow" | null, now: Date) => {
  const first = `${dayOf("?1")} + ${giveBack === "from tomorrow" ? 1 : 0}`;
  const picked = `SELECT id FROM subscription WHERE ${LIVE} AND ${which}`;
  const refund = d1
    .prepare(
      `UPDATE purchase SET status = 'refund_requested', refund_requested_at = ?1, refund_amount = owed.amount
       FROM (SELECT p.id, ${unused(first)} AS amount FROM subscription s JOIN purchase p ON ${LAST_PAYMENT} WHERE s.id IN (${picked})) owed
       WHERE purchase.id = owed.id AND owed.amount > 0`,
    )
    .bind(now.getTime(), value);
  const stop = d1
    .prepare(`UPDATE subscription SET status = 'stopping', active_until = min(active_until, ?1) WHERE id IN (${picked})`)
    .bind(now.getTime(), value);
  return giveBack ? [refund, stop] : [stop];
};

/**
 * Brings a plan here up to date with Stripe, whatever happened there: its news may come late, twice or out of order.
 * Records each month paid for, once. A newer plan of the same user ends the older one, whose unused days go back. The
 * money goes back in full if the buyer's account is gone, or if a charge under way went through after the plan ended.
 */
export async function syncSubscription(env: Env, id: string, now: Date): Promise<void> {
  const { metadata, latest_invoice: invoice, ...at } = await stripe<StripeSubscription>(env, `/subscriptions/${id}?expand[]=latest_invoice.payments`);
  const { justwrite_user: user, justwrite_plan: plan } = metadata;
  if (!user || !plan || !Object.hasOwn(PLANS, plan)) return;
  const over = at.status === "canceled" || at.status === "incomplete_expired";
  const status = over ? "ended" : at.cancel_at_period_end || at.cancel_at ? "ends" : "renews";
  const payment = invoice?.payments.data.find((p) => p.status === "paid")?.payment.payment_intent;
  const statements: D1PreparedStatement[] = [];
  if (invoice && payment) {
    const { start, end } = invoice.lines.data[0].period;
    statements.push(
      env.DB.prepare(
        `INSERT INTO subscription (user_id, stripe_id, plan, daily, status, paid_from, paid_until, active_until, created_at)
         SELECT u.id, ?2, ?3, ?4, iif(u.id IS NULL, 'stopping', 'renews'), ?5, ?6, 0, ?7
         FROM (SELECT 1) LEFT JOIN user u ON u.id = ?1
         WHERE true ON CONFLICT (stripe_id) DO UPDATE SET paid_from = excluded.paid_from, paid_until = excluded.paid_until
         WHERE excluded.paid_until > paid_until`,
      ).bind(user, id, plan, PLANS[plan as Plan].daily, start * 1000, end * 1000, at.created * 1000),
    );
  }
  statements.push(
    env.DB.prepare(`UPDATE subscription SET status = ?2 WHERE stripe_id = ?1 AND (${LIVE} OR ?2 = 'ended')`).bind(id, status),
    env.DB.prepare(
      // No day without its month paid for: the next one counts once Stripe confirms the charge.
      `UPDATE subscription SET active_until = iif(${LIVE}, paid_until, min(active_until, ?2)) WHERE stripe_id = ?1`,
    ).bind(id, now.getTime()),
  );
  if (invoice && payment) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO purchase (user_id, payment_intent, credits, amount, currency, status, paid_at, refund_requested_at, refund_amount, subscription_id)
         SELECT user_id, ?2, 0, ?3, ?4, iif(${LIVE}, 'paid', 'refund_requested'), ?5, iif(${LIVE}, NULL, ?5), iif(${LIVE}, NULL, ?3), id
         FROM subscription WHERE stripe_id = ?1 ON CONFLICT DO NOTHING`,
      ).bind(id, payment, invoice.amount_paid, invoice.currency, now.getTime()),
      // The newest by Stripe's clock, whichever news came first.
      ...stopPlans(
        env.DB,
        `user_id = ?2 AND (created_at, id) < (SELECT created_at, id FROM subscription WHERE user_id = ?2 AND ${LIVE} ORDER BY created_at DESC, id DESC LIMIT 1)`,
        user,
        "with today",
        now,
      ),
    );
  }
  await env.DB.batch(statements);
  await stopOwed(env);
  if (payment) {
    const owed = await env.DB.prepare("SELECT 1 FROM purchase WHERE payment_intent = ?1 AND status = 'refund_requested'").bind(payment).first();
    if (owed) await sendRefund(env, payment);
  }
}

/** Cancels at Stripe the plans that ended here first, then sends what they give back. What fails is tried again daily. */
export async function stopOwed(env: Env): Promise<void> {
  const { results } = await env.DB.prepare(
    `SELECT s.id, s.stripe_id AS stripeId, p.payment_intent AS payment
     FROM subscription s LEFT JOIN purchase p ON p.subscription_id = s.id AND p.status = 'refund_requested' WHERE s.status = 'stopping'`,
  ).all<{ id: number; stripeId: string; payment: string | null }>();
  for (const { id, stripeId, payment } of results) {
    try {
      await cancelNow(env, stripeId);
      await env.DB.prepare("UPDATE subscription SET status = 'ended' WHERE id = ?1").bind(id).run();
    } catch (error) {
      console.error(JSON.stringify({ event: "subscription_stop_failed", subscription: stripeId, error: String(error) }));
    }
    if (payment) await sendRefund(env, payment);
  }
}

async function cancelNow(env: Env, id: string): Promise<void> {
  try {
    await stripe(env, `/subscriptions/${id}`, undefined, undefined, undefined, "DELETE");
  } catch (error) {
    // Stripe refuses to cancel one twice.
    if ((await stripe<StripeSubscription>(env, `/subscriptions/${id}`)).status !== "canceled") throw error;
  }
}

/** A payment went back to the buyer through their bank or by the seller's hand: the plan it paid for ends. */
export async function stopPlanOf(env: Env, payment: string, now: Date): Promise<void> {
  await env.DB.batch(stopPlans(env.DB, "id = (SELECT subscription_id FROM purchase WHERE payment_intent = ?2)", payment, null, now));
  await stopOwed(env);
}

/** The statement that ends a user's plan along with their account, giving nothing back. stopOwed must follow. */
export const stopPlansOf = (d1: D1Database, userId: string, now: Date) => stopPlans(d1, "user_id = ?2", userId, null, now);

/** Stops the next charges: the plan holds until the end of the month paid for, or ends now when that is past. */
export async function cancelPlan(env: Env, userId: string, now: Date): Promise<void> {
  const plan = await env.DB.prepare("SELECT id, stripe_id AS stripeId, paid_until AS paidUntil FROM subscription WHERE user_id = ?1 AND status = 'renews'")
    .bind(userId)
    .first<{ id: number; stripeId: string; paidUntil: number }>();
  if (!plan) return;
  if (plan.paidUntil <= now.getTime()) {
    await env.DB.batch(stopPlans(env.DB, "id = ?2", plan.id, null, now));
    return stopOwed(env);
  }
  await stripe(env, `/subscriptions/${plan.stripeId}`, { cancel_at_period_end: "true" });
  await syncSubscription(env, plan.stripeId, now);
}

/** Ends the plan now and gives back its days from tomorrow on, while there is time to. */
export async function refundPlan(env: Env, userId: string, now: Date): Promise<void> {
  await env.DB.batch(stopPlans(env.DB, `user_id = ?2 AND created_at >= ${refundableSince(now)}`, userId, "from tomorrow", now));
  await stopOwed(env);
}

export interface CurrentPlan {
  plan: Plan;
  daily: number;
  renews: boolean;
  /** The end of the last month paid for. */
  paidUntil: Date;
  /** Off until the renewal is paid: its charge is under way or was refused. */
  unpaid: boolean;
  amount: number;
  /** What refundPlan would give back now; null when it is too late for that. */
  refund: number | null;
}

/** The user's plan with its terms; null without one. */
export async function currentPlan(d1: D1Database, userId: string, now: Date): Promise<CurrentPlan | null> {
  const row = await d1
    .prepare(
      `SELECT s.plan, s.daily, s.status = 'renews' AS renews, s.paid_until AS paidUntil, s.paid_until <= ?2 AS unpaid, p.amount,
         iif(s.created_at >= ?3, ${unused(`${dayOf("?2")} + 1`)}, NULL) AS refund
       FROM subscription s JOIN purchase p ON ${LAST_PAYMENT}
       WHERE s.user_id = ?1 AND (s.active_until > ?2 OR (s.status = 'renews' AND s.paid_until <= ?2)) AND s.${LIVE}
       ORDER BY s.id DESC LIMIT 1`,
    )
    .bind(userId, now.getTime(), refundableSince(now))
    .first<Omit<CurrentPlan, "renews" | "unpaid" | "paidUntil"> & { renews: number; unpaid: number; paidUntil: number }>();
  return row && { ...row, renews: row.renews === 1, unpaid: row.unpaid === 1, paidUntil: new Date(row.paidUntil), refund: row.refund || null };
}
