import { RouterContextProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { deleteAccount } from "~/auth/delete-account.server";
import { envContext } from "~/context";
import { action } from "~/routes/creditos";
import { startPlatform } from "~/testing/platform";
import { settleCredits } from "./credits.server";
import { getPlan } from "./plan.server";
import { PLANS, type Plan } from "./plans";
import { listPurchases, settlePayment } from "./purchases.server";
import { cancelPlan, currentPlan, refundPlan, stopOwed, stopPlanOf, syncSubscription } from "./subscriptions.server";

vi.mock("~/auth/auth.server", () => ({ requireUser: async () => ({ id: "ana", name: "Ana" }) }));

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let env: Env;
let db: D1Database;
beforeAll(async () => {
  proxy = await startPlatform();
  env = { ...proxy.env, STRIPE_SECRET_KEY: "rk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", SELLER: "Fulano", SELLS_PLANS: "1" };
  db = env.DB;
});
afterAll(() => proxy?.dispose());

/** Noon of a day of the plan's first month, which has 30 days and starts on the 1st. */
const day = (n: number) => new Date(Date.UTC(2026, 10, n, 15));

/** A Stripe that keeps subscriptions, and what was sent back of each payment. */
type Subscription = { status: string; plan: string; user: string; month: number; paid: boolean; atEnd: boolean };
let stripe: Map<string, Subscription>;
let refunds: Record<string, number>;
/** Stripe answers a repeated key without acting again. */
let keys: Set<string>;
let checkout: Record<string, string> | undefined;
let down: boolean;
const paymentOf = (id: string) => `pi_${id}_${stripe.get(id)!.month}`;
beforeEach(async () => {
  await db.batch(["credit_entry", "purchase", "subscription", "user"].map((table) => db.prepare(`DELETE FROM ${table}`)));
  await db.prepare("INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at) VALUES ('ana', 'ana', 'a@x.invalid', 0, 'ana', 0, 0)").run();
  stripe = new Map();
  refunds = {};
  keys = new Set();
  checkout = undefined;
  down = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (down) return Response.json({ error: { code: "down" } }, { status: 500 });
    const { pathname, searchParams } = new URL(url);
    const params = Object.fromEntries((init.body as URLSearchParams | undefined) ?? []);
    if (pathname === "/v1/checkout/sessions") {
      checkout = params;
      return Response.json({ url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    }
    if (pathname === "/v1/refunds") {
      if (init.method === "GET") {
        const amount = refunds[searchParams.get("payment_intent")!];
        return Response.json({ data: amount ? [{ amount, status: "succeeded" }] : [] });
      }
      const key = new Headers(init.headers).get("Idempotency-Key")!;
      if (!keys.has(key)) refunds[params.payment_intent] = (refunds[params.payment_intent] ?? 0) + Number(params.amount);
      keys.add(key);
      return Response.json({ status: "succeeded", amount: Number(params.amount) });
    }
    const id = pathname.replace("/v1/subscriptions/", "");
    const sub = stripe.get(id)!;
    if (init.method === "DELETE") {
      if (sub.status === "canceled") return Response.json({ error: { code: "resource_missing" } }, { status: 404 });
      sub.status = "canceled";
    }
    if (params.cancel_at_period_end) sub.atEnd = true;
    const start = day(1 + 30 * sub.month).getTime() / 1000;
    return Response.json({
      status: sub.status,
      created: day(1).getTime() / 1000,
      cancel_at: null,
      cancel_at_period_end: sub.atEnd,
      metadata: sub.plan && { justwrite_user: sub.user, justwrite_plan: sub.plan },
      latest_invoice: {
        amount_paid: sub.paid ? PLANS[sub.plan as Plan]?.amount : 0,
        currency: "brl",
        lines: { data: [{ period: { start, end: start + 30 * 86400 } }] },
        payments: { data: [{ status: sub.paid ? "paid" : "open", payment: { payment_intent: paymentOf(id) } }] },
      },
    });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const subscribe = async (id: string, plan: string, now = day(1), changes: Partial<Subscription> = {}) => {
  stripe.set(id, { status: "active", plan, user: "ana", month: 0, paid: true, atEnd: false, ...changes });
  await syncSubscription(env, id, now);
};
const planAt = async (now: Date) => (await getPlan(db, "ana", now))?.plan;
const purchases = async (now: Date) => listPurchases(db, "ana", await settleCredits(db, "ana", now), now);

test.each([
  ["reescrita", 1, 1000],
  ["oficina", 3, 2000],
  ["maratona", 6, 4000],
] as const)("%s brings %i roasts a day for its price, by card or Pix (JW-117 v1) (JW-056 v2) (JW-118 v1)", async (plan, daily, amount) => {
  const request = new Request("https://x/creditos", {
    method: "POST",
    body: new URLSearchParams({ intent: plan, volta: "" }),
    headers: { Origin: new URL(env.BETTER_AUTH_URL).origin },
  });
  const context = new RouterContextProvider();
  context.set(envContext, env);
  expect(((await action({ request, context } as never)) as Response).headers.get("Location")).toContain("checkout.stripe.com");
  expect(checkout).toMatchObject({
    mode: "subscription",
    "allowed_payment_method_types[1]": "pix",
    "line_items[0][price_data][unit_amount]": String(amount),
    "payment_method_options[pix][mandate_options][amount]": String(amount),
    "subscription_data[metadata][justwrite_user]": "ana",
  });

  await subscribe("sub_1", plan);
  expect(await getPlan(db, "ana", day(2))).toMatchObject({ plan, daily });
  expect(await settleCredits(db, "ana", day(2))).toBe(0);
  expect(await purchases(day(2))).toMatchObject([{ plan, amount, status: "paid", refundUntil: null }]);
});

test("the same news twice changes nothing; an unpaid or foreign subscription brings nothing", async () => {
  await subscribe("sub_1", "oficina");
  await syncSubscription(env, "sub_1", day(3));
  expect(await purchases(day(3))).toHaveLength(1);
  await subscribe("sub_2", "maratona", day(3), { status: "incomplete", paid: false });
  await subscribe("sub_3", "", day(3));
  expect(await planAt(day(3))).toBe("oficina");
  expect(refunds).toEqual({});
});

test.each([
  ["under way", "active"],
  ["refused", "past_due"],
])("with the renewal %s, the plan stops at the end of the month paid for and comes back when paid (JW-133 v2)", async (_, status) => {
  await subscribe("sub_1", "oficina");
  Object.assign(stripe.get("sub_1")!, { month: 1, paid: false, status });
  await syncSubscription(env, "sub_1", day(31));
  expect(await planAt(day(30))).toBe("oficina");
  expect(await planAt(day(31))).toBeUndefined();
  expect(await currentPlan(db, "ana", day(31))).toMatchObject({ plan: "oficina", renews: true, unpaid: true, refund: null });
  Object.assign(stripe.get("sub_1")!, { paid: true, status: "active" });
  await syncSubscription(env, "sub_1", day(34));
  expect(await planAt(day(34))).toBe("oficina");
  // The new month still counts from its due date.
  expect(await planAt(day(61))).toBeUndefined();
  expect(await purchases(day(34))).toHaveLength(2);
});

test("a canceled plan holds to the end of the month paid for (JW-131 v1)", async () => {
  await subscribe("sub_1", "oficina");
  await cancelPlan(env, "ana", day(10));
  expect(await currentPlan(db, "ana", day(10))).toMatchObject({ renews: false, paidUntil: day(31), refund: null });
  expect(await planAt(day(30))).toBe("oficina");
  expect(await planAt(day(31))).toBeUndefined();
  stripe.get("sub_1")!.status = "canceled";
  await syncSubscription(env, "sub_1", day(31));
  expect(refunds).toEqual({});
});

test("canceled while a renewal is being charged, the plan ends now, and that charge goes back if it goes through (JW-131 v1)", async () => {
  await subscribe("sub_1", "oficina");
  Object.assign(stripe.get("sub_1")!, { month: 1, paid: false });
  await cancelPlan(env, "ana", day(32));
  expect(await planAt(day(32))).toBeUndefined();
  expect(stripe.get("sub_1")!.status).toBe("canceled");
  stripe.get("sub_1")!.paid = true;
  await syncSubscription(env, "sub_1", day(34));
  expect(refunds).toEqual({ pi_sub_1_1: 2000 });
  expect(await planAt(day(34))).toBeUndefined();
});

test("a refund within 7 days gives back the days from tomorrow on, once, and ends the plan (JW-130 v1)", async () => {
  await subscribe("sub_1", "oficina");
  expect((await currentPlan(db, "ana", day(3)))!.refund).toBe(1800);
  expect((await currentPlan(db, "ana", day(8)))!.refund).toBe(1466);
  expect((await currentPlan(db, "ana", day(9)))!.refund).toBeNull();
  await refundPlan(env, "ana", day(9));
  expect(await planAt(day(9))).toBe("oficina");

  await Promise.all([refundPlan(env, "ana", day(3)), refundPlan(env, "ana", day(3))]);
  await syncSubscription(env, "sub_1", day(3));
  expect(refunds).toEqual({ pi_sub_1_0: 1800 });
  expect(await planAt(day(3))).toBeUndefined();
  expect(await purchases(day(3))).toMatchObject([{ status: "refunded", refundAmount: 1800 }]);
});

test("a refund asked for while Stripe is down is owed, and so is the cancellation", async () => {
  await subscribe("sub_1", "oficina");
  down = true;
  await refundPlan(env, "ana", day(3));
  expect(await planAt(day(3))).toBeUndefined();
  down = false;
  expect(stripe.get("sub_1")!.status).toBe("active");
  await stopOwed(env);
  expect(stripe.get("sub_1")!.status).toBe("canceled");
  expect(refunds).toEqual({ pi_sub_1_0: 1800 });
});

test("switching plans ends the older one and gives back its days from today on (JW-132 v1)", async () => {
  await subscribe("sub_1", "oficina");
  await subscribe("sub_2", "maratona", day(16));
  // Late news of the older one does not bring it back.
  await syncSubscription(env, "sub_1", day(16));
  expect(await planAt(day(16))).toBe("maratona");
  expect(stripe.get("sub_1")!.status).toBe("canceled");
  expect(refunds).toEqual({ pi_sub_1_0: 1000 });
});

test("two plans on the same day cost only the last", async () => {
  await subscribe("sub_1", "reescrita");
  await subscribe("sub_2", "reescrita");
  expect(refunds).toEqual({ pi_sub_1_0: 1000 });
  expect(await planAt(day(1))).toBe("reescrita");
});

test("deleting the account cancels the plan and gives nothing back; a payment that arrives later goes back (JW-128 v2)", async () => {
  await subscribe("sub_1", "oficina");
  await deleteAccount(db, "ana", day(10));
  await stopOwed(env);
  expect(stripe.get("sub_1")!.status).toBe("canceled");
  expect(refunds).toEqual({});

  await subscribe("sub_2", "oficina", day(11));
  expect(stripe.get("sub_2")!.status).toBe("canceled");
  expect(refunds).toEqual({ pi_sub_2_0: 2000 });
});

test("a disputed payment ends the plan", async () => {
  await subscribe("sub_1", "oficina");
  await settlePayment(db, "pi_sub_1_0", "disputed", day(5));
  await stopPlanOf(env, "pi_sub_1_0", day(5));
  expect(await planAt(day(5))).toBeUndefined();
  expect(stripe.get("sub_1")!.status).toBe("canceled");
  expect(refunds).toEqual({});
});
