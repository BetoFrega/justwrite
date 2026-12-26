import type { Language } from "~/domain/language";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { STRINGS } from "~/ui/strings";
import { PACK, REFUND_DAYS } from "./pack";
import type { Plan } from "./plans";
import { stripe } from "./stripe.server";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Credits are for sale only with Stripe set up and the seller identified. */
export const sellsCredits = (env: Env): boolean => !!(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET && env.SELLER);

/** The parts of a Checkout Session that matter here. Another product on the same Stripe account has no such metadata. */
export interface Checkout {
  payment_status: string;
  payment_intent: string | null;
  amount_total: number | null;
  currency: string | null;
  metadata: { justwrite_user?: string; justwrite_credits?: string } | null;
}

/** Opens a Stripe page to pay for one pack and returns its address. `back`: the page of ours the buyer came from. */
export async function startCheckout(env: Env, userId: string, language: Language, back?: string): Promise<string> {
  const name = STRINGS[language].buying.product(PACK.credits);
  const page = `${env.BETTER_AUTH_URL}/creditos`;
  const volta = back ? `volta=${encodeURIComponent(back)}` : "";
  const { url } = await stripe<{ url: string }>(env, "/checkout/sessions", {
    mode: "payment",
    locale: language,
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": PACK.currency,
    "line_items[0][price_data][unit_amount]": String(PACK.amount),
    "line_items[0][price_data][product_data][name]": name,
    "payment_intent_data[description]": name,
    // Otherwise Stripe may charge in the buyer's currency, and our refunds are in this one.
    "adaptive_pricing[enabled]": "false",
    "metadata[justwrite_user]": userId,
    "metadata[justwrite_credits]": String(PACK.credits),
    // Stripe fills in the id.
    success_url: `${page}?sessao={CHECKOUT_SESSION_ID}${volta && `&${volta}`}`,
    cancel_url: `${page}${volta && `?${volta}`}`,
  });
  return url;
}

/**
 * Records a paid checkout and grants its credits, once however many times it is called. Returns the purchase
 * and where it stands; null while unpaid, or when it is not a sale of ours. If the buyer's account is gone, the money goes back.
 */
export async function recordPurchase(env: Env, checkout: Checkout, now: Date): Promise<Pick<Purchase, "id" | "status"> | null> {
  const { payment_intent: payment, metadata } = checkout;
  if (checkout.payment_status !== "paid" || !payment || !metadata?.justwrite_user) return null;
  const [, , recorded] = await env.DB.batch<{ id: number; status: Purchase["status"]; user: string | null }>([
    env.DB.prepare(
      `INSERT INTO purchase (user_id, payment_intent, credits, amount, currency, status, paid_at, refund_requested_at, refund_amount)
       SELECT u.id, ?2, ?3, ?4, ?6, iif(u.id IS NULL, 'refund_requested', 'paid'), ?5, iif(u.id IS NULL, ?5, NULL),
         iif(u.id IS NULL, ?4, NULL)
       FROM (SELECT 1) LEFT JOIN user u ON u.id = ?1
       WHERE true ON CONFLICT DO NOTHING`,
    ).bind(metadata.justwrite_user, payment, Number(metadata.justwrite_credits), checkout.amount_total, now.getTime(), checkout.currency),
    env.DB.prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, purchase_id, created_at)
       SELECT user_id, credits, 'purchase', id, paid_at FROM purchase
       WHERE payment_intent = ?1 AND user_id IS NOT NULL
       ON CONFLICT DO NOTHING`,
    ).bind(payment),
    env.DB.prepare("SELECT id, status, user_id AS user FROM purchase WHERE payment_intent = ?1").bind(payment),
  ]);
  const { id, status, user } = recorded.results[0];
  if (status === "refund_requested" && !user) await sendRefund(env, payment);
  return { id, status };
}

/** Takes back a purchase's credits, or as many as the buyer still has: those count as unspent whatever brought them. */
const reverseCredits = (d1: D1Database, payment: string, now: Date) =>
  d1
    .prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, purchase_id, created_at)
       SELECT p.user_id, -min(p.credits, b.balance), 'reversal', p.id, ?2
       FROM purchase p JOIN (SELECT user_id, sum(delta) AS balance FROM credit_entry GROUP BY user_id) b ON b.user_id = p.user_id
       WHERE p.payment_intent = ?1 AND p.status = 'paid' AND p.credits > 0 AND b.balance > 0
       ON CONFLICT DO NOTHING`,
    )
    .bind(payment, now.getTime());

/** Payments from this instant on can still be refunded. */
export const refundableSince = (now: Date) => saoPauloMidnight(saoPauloDay(new Date(now.getTime() - REFUND_DAYS * DAY_MS)));

/**
 * The buyer wants their money back: the price of the credits they have not spent. False when there are none, the
 * purchase is not theirs or its time is up. A refund Stripe does not accept now stays owed, and retryRefunds sends it.
 */
export async function requestRefund(env: Env, userId: string, purchaseId: number, now: Date): Promise<boolean> {
  const payment = await env.DB.prepare(
    "SELECT payment_intent FROM purchase WHERE id = ?1 AND user_id = ?2 AND status = 'paid' AND paid_at >= ?3",
  )
    .bind(purchaseId, userId, refundableSince(now))
    .first<string>("payment_intent");
  if (!payment) return false;
  // One transaction: a credit is either spent or refunded.
  const [, requested] = await env.DB.batch([
    reverseCredits(env.DB, payment, now),
    env.DB.prepare(
      `UPDATE purchase SET status = 'refund_requested', refund_requested_at = ?2, refund_amount = amount * -e.delta / credits
       FROM (SELECT purchase_id, delta FROM credit_entry WHERE reason = 'reversal') e
       WHERE payment_intent = ?1 AND status = 'paid' AND e.purchase_id = purchase.id`,
    ).bind(payment, now.getTime()),
  ]);
  if (requested.meta.changes === 0) return false;
  await sendRefund(env, payment);
  return true;
}

interface Refund {
  amount: number;
  status: string;
}
const failed = ({ status }: Refund) => status === "failed" || status === "canceled";

/**
 * Asks Stripe to send the money of an owed refund, taken from the balance already available there, which may not
 * cover it days after a sale. What Stripe already returned counts, by an earlier try whose answer got lost or by hand
 * in its dashboard, so nothing is sent twice.
 */
export async function sendRefund(env: Env, payment: string): Promise<void> {
  try {
    const { data } = await stripe<{ data: Refund[] }>(env, `/refunds?payment_intent=${payment}&limit=100`);
    const returned = data.reduce((sum, refund) => sum + (failed(refund) ? 0 : refund.amount), 0);
    const owed = (await env.DB.prepare("SELECT refund_amount FROM purchase WHERE payment_intent = ?1").bind(payment).first<number>("refund_amount"))!;
    if (returned < owed) {
      const refund = await stripe<Refund>(
        env,
        "/refunds",
        { payment_intent: payment, amount: String(owed - returned) },
        // Stripe repeats its answer to a key for a day or so, refusals included.
        `${payment}-${data.length}-${saoPauloDay(new Date())}`,
      );
      if (failed(refund)) throw new Error(`Refund ${refund.status}`);
    }
  } catch (error) {
    return console.error(JSON.stringify({ event: "refund_failed", payment, error: String(error) }));
  }
  await env.DB.prepare("UPDATE purchase SET status = 'refunded' WHERE payment_intent = ?1 AND status = 'refund_requested'")
    .bind(payment)
    .run();
}

/** Sends the refunds still owed. */
export async function retryRefunds(env: Env): Promise<void> {
  const { results } = await env.DB.prepare("SELECT payment_intent AS payment FROM purchase WHERE status = 'refund_requested'").all<{
    payment: string;
  }>();
  for (const { payment } of results) await sendRefund(env, payment);
}

/**
 * What Stripe tells about a payment after the sale, in any order. Payments that are not ours match no row. A refund
 * asked for here is settled by sendRefund alone: this news of it may be older than its failure.
 */
export async function settlePayment(d1: D1Database, payment: string, news: "refunded" | "refund_failed" | "disputed", now: Date) {
  if (news === "refund_failed") {
    await d1.prepare("UPDATE purchase SET status = 'refund_requested' WHERE payment_intent = ?1 AND status = 'refunded'").bind(payment).run();
    return;
  }
  await d1.batch([
    reverseCredits(d1, payment, now),
    news === "disputed"
      ? d1.prepare("UPDATE purchase SET status = 'disputed' WHERE payment_intent = ?1").bind(payment)
      : d1
          .prepare(
            `UPDATE purchase SET status = 'refunded', refund_requested_at = ?2, refund_amount = amount
             WHERE payment_intent = ?1 AND status = 'paid'`,
          )
          .bind(payment, now.getTime()),
  ]);
}

export interface Purchase {
  id: number;
  credits: number;
  /** The plan it paid a month of, which has its own page to cancel; null for a pack of credits. */
  plan: Plan | null;
  amount: number;
  currency: string;
  status: "paid" | "refund_requested" | "refunded" | "disputed";
  paidAt: Date;
  /** Stripe's name for how it was paid, such as pix or card; null while unknown. */
  method: string | null;
  /** What went back to the buyer, or would if they asked now. */
  refundAmount: number;
  /** Last day to ask for a refund; null when that is no longer possible. */
  refundUntil: Date | null;
}

/** The credits page waits for the answer, which it can do without. */
const METHOD_TIMEOUT_MS = 2000;

/** Asks Stripe how the user's purchases were paid, once each: its news of a sale does not say. */
export async function learnMethods(env: Env, userId: string): Promise<void> {
  const { results } = await env.DB.prepare(
    "SELECT payment_intent AS payment FROM purchase WHERE user_id = ?1 AND payment_method IS NULL ORDER BY id DESC LIMIT 5",
  )
    .bind(userId)
    .all<{ payment: string }>();
  await Promise.all(
    results.map(async ({ payment }) => {
      try {
        type Charge = { paid: boolean; payment_method_details: { type: string } | null };
        const { data } = await stripe<{ data: Charge[] }>(env, `/charges?payment_intent=${payment}`, undefined, undefined, METHOD_TIMEOUT_MS);
        // A card may have been refused before the one that paid.
        const method = data.find((charge) => charge.paid)?.payment_method_details?.type;
        if (method) await env.DB.prepare("UPDATE purchase SET payment_method = ?2 WHERE payment_intent = ?1").bind(payment, method).run();
      } catch (error) {
        console.error(JSON.stringify({ event: "payment_method_unknown", payment, error: String(error) }));
      }
    }),
  );
}

/** A user's purchases, newest first. `balance`: the credits they have. */
export async function listPurchases(d1: D1Database, userId: string, balance: number, now: Date): Promise<Purchase[]> {
  const { results } = await d1
    .prepare(
      `SELECT p.id, credits, plan, amount, currency, p.status, paid_at AS paidAt, payment_method AS method, refund_amount AS refunded
       FROM purchase p LEFT JOIN subscription s ON s.id = p.subscription_id WHERE p.user_id = ?1 ORDER BY p.id DESC`,
    )
    .bind(userId)
    .all<Omit<Purchase, "paidAt" | "refundUntil" | "refundAmount"> & { paidAt: number; refunded: number | null }>();
  return results.map(({ refunded, paidAt, ...p }) => ({
    ...p,
    paidAt: new Date(paidAt),
    refundAmount: refunded ?? (p.plan ? 0 : Math.floor((p.amount * Math.min(p.credits, Math.max(balance, 0))) / p.credits)),
    refundUntil: p.status === "paid" && !p.plan && paidAt >= refundableSince(now) ? new Date(paidAt + REFUND_DAYS * DAY_MS) : null,
  }));
}
