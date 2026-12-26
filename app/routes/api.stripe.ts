import { envContext } from "~/context";
import { type Checkout, recordPurchase, sellsCredits, settlePayment } from "~/credits/purchases.server";
import { isSignedByStripe } from "~/credits/stripe.server";
import { stopPlanOf, syncSubscription } from "~/credits/subscriptions.server";
import { readBounded } from "~/texts/editor.server";
import type { Route } from "./+types/api.stripe";

type Event =
  | { type: "checkout.session.completed" | "checkout.session.async_payment_succeeded"; data: { object: Checkout } }
  | { type: "invoice.paid"; data: { object: { parent: { subscription_details: { subscription: string } | null } | null } } }
  | { type: "customer.subscription.updated" | "customer.subscription.deleted"; data: { object: { id: string } } }
  | { type: "charge.refunded"; data: { object: { payment_intent: string | null; refunded: boolean } } }
  | { type: "refund.failed" | "charge.dispute.created"; data: { object: { payment_intent: string | null } } };

/** Stripe's events, sent again for up to 3 days until this answers 200. No origin check: the signature proves who sent them. */
export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  if (!sellsCredits(env)) return new Response("Not Found", { status: 404 });
  const now = new Date();
  const body = new TextDecoder().decode(await readBounded(request));
  if (!(await isSignedByStripe(body, request.headers.get("Stripe-Signature") ?? "", env.STRIPE_WEBHOOK_SECRET!, now))) {
    return new Response("Bad signature", { status: 400 });
  }
  const { type, data } = JSON.parse(body) as Event;
  switch (type) {
    // A Pix or a boleto may be paid after its checkout completes.
    case "checkout.session.completed":
    case "checkout.session.async_payment_succeeded":
      await recordPurchase(env, data.object, now);
      break;
    case "invoice.paid": {
      const subscription = data.object.parent?.subscription_details?.subscription;
      if (subscription) await syncSubscription(env, subscription, now);
      break;
    }
    case "customer.subscription.updated":
    case "customer.subscription.deleted":
      await syncSubscription(env, data.object.id, now);
      break;
    case "charge.refunded":
      // False for a partial refund, by the seller's hand or for a plan's unused days: credits and plans stay as they are.
      if (data.object.refunded && data.object.payment_intent) {
        await settlePayment(env.DB, data.object.payment_intent, "refunded", now);
        await stopPlanOf(env, data.object.payment_intent, now);
      }
      break;
    case "refund.failed":
      if (data.object.payment_intent) await settlePayment(env.DB, data.object.payment_intent, "refund_failed", now);
      break;
    case "charge.dispute.created":
      if (data.object.payment_intent) await settlePayment(env.DB, data.object.payment_intent, "disputed", now);
      if (data.object.payment_intent) await stopPlanOf(env, data.object.payment_intent, now);
  }
  return new Response(null, { status: 200 });
}
