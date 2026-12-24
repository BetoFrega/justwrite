import { RouterContextProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { deleteAccount } from "~/auth/delete-account.server";
import { joinUsers } from "~/auth/join.server";
import { countryContext, envContext } from "~/context";
import { action as webhook } from "~/routes/api.stripe";
import { action, loader } from "~/routes/creditos";
import { action as askRefund, loader as refundPage } from "~/routes/creditos.reembolso.$id";
import { startPlatform } from "~/testing/platform";
import { settleCredits } from "./credits.server";
import { listPurchases, recordPurchase, requestRefund, retryRefunds } from "./purchases.server";

vi.mock("~/auth/auth.server", () => ({ requireUser: async () => ({ id: "ana", name: "Ana" }) }));

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let env: Env;
let db: D1Database;
beforeAll(async () => {
  proxy = await startPlatform();
  env = { ...proxy.env, STRIPE_SECRET_KEY: "rk_test_x", STRIPE_WEBHOOK_SECRET: "whsec_x", SELLER: "Fulano, CPF 000" };
  db = env.DB;
});
afterAll(() => proxy?.dispose());

const PAID_AT = new Date("2026-12-10T15:00:00-03:00");

/** What the fake Stripe received, and how it answers. */
let calls: { path: string; params: Record<string, string> }[];
let answer: (path: string) => Response;
/** The refunds of any payment that Stripe already knows. */
let sent: object[];
/** How Stripe says a payment was tried, newest first. */
let charges: object[];
beforeEach(async () => {
  await db.batch(["credit_entry", "purchase", "user"].map((table) => db.prepare(`DELETE FROM ${table}`)));
  await addUser("ana");
  calls = [];
  answer = () => Response.json({ status: "succeeded", url: "https://checkout.stripe.com/c/pay/cs_test_1" });
  sent = [];
  charges = [{ paid: true, payment_method_details: { type: "pix" } }];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.stripe.com/v1", "");
    if (path.startsWith("/refunds?")) return Response.json({ data: sent });
    if (path.startsWith("/charges?")) return Response.json({ data: charges });
    calls.push({ path, params: Object.fromEntries((init.body as URLSearchParams | undefined) ?? []) });
    return answer(path);
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const addUser = (id: string) =>
  db
    .prepare("INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at) VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, 0, 0)")
    .bind(id)
    .run();
const paid = (payment = "pi_1", user = "ana") => ({
  payment_status: "paid",
  payment_intent: payment,
  amount_total: 1000,
  currency: "brl",
  metadata: { justwrite_user: user, justwrite_credits: "10" },
});
const buy = (payment?: string, at = PAID_AT) => recordPurchase(env, paid(payment), at);
/** Spends credits as paid roasts would. */
const spend = async (credits: number) => {
  for (let i = 0; i < credits; i++) {
    await db
      .prepare("INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at) VALUES ('ana', -1, 'roast', ?1, 0)")
      .bind(await addRoast())
      .run();
  }
};
async function addRoast() {
  await db.batch([
    db.prepare("INSERT OR IGNORE INTO text (id, user_id, prompt_id, title, body, updated_at) VALUES (1, 'ana', (SELECT min(id) FROM prompt), 'T', 'B', 0)"),
    db.prepare("INSERT OR IGNORE INTO text_version (id, text_id, number, title, body, checks, created_at) VALUES (1, 1, 1, 'T', 'B', '[]', 0)"),
  ]);
  const { meta } = await db.prepare("INSERT INTO roast (text_version_id, model, tier, status, created_at) VALUES (1, 'x', 'paid', 'refused', 0)").run();
  return meta.last_row_id;
}
const balance = (now = PAID_AT) => settleCredits(db, "ana", now);
const purchases = async (now = PAID_AT) => listPurchases(db, "ana", await balance(now), now);

function context(country?: string, bindings = env) {
  const provider = new RouterContextProvider();
  provider.set(envContext, bindings);
  if (country) provider.set(countryContext, country);
  return provider;
}
const status = (thrown: { init?: ResponseInit; status?: number }) => thrown.init?.status ?? thrown.status;
const submit = (fields: Record<string, string>, country?: string) =>
  action({
    request: new Request("https://x/creditos", {
      method: "POST",
      body: new URLSearchParams(fields),
      headers: { Origin: new URL(env.BETTER_AUTH_URL).origin },
    }),
    context: context(country),
  } as never).catch(status);

/** Presses the button on the page that asks to confirm a refund, which showed this amount. */
const confirmRefund = (id: number, amount: number, bindings = env) =>
  askRefund({
    request: new Request("https://x", {
      method: "POST",
      body: new URLSearchParams({ valor: String(amount) }),
      headers: { Origin: new URL(env.BETTER_AUTH_URL).origin },
    }),
    context: context(undefined, bindings),
    params: { id: String(id) },
  } as never);

/** An event as Stripe signs and sends it. */
async function send(type: string, object: object, { secret = "whsec_x", at = Date.now() } = {}) {
  const body = JSON.stringify({ type, data: { object } });
  const t = Math.floor(at / 1000);
  const text = (s: string) => new TextEncoder().encode(s);
  const key = await crypto.subtle.importKey("raw", text(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = Buffer.from(await crypto.subtle.sign("HMAC", key, text(`${t}.${body}`))).toString("hex");
  const headers = { "Stripe-Signature": `t=${t},v1=${"0".repeat(64)},v1=${mac},v0=ff,payload=ab` };
  const response = await webhook({ request: new Request("https://x/api/stripe", { method: "POST", body, headers }), context: context() } as never);
  return response.status;
}

test("a paid checkout brings its credits once, however many times Stripe says so", async () => {
  expect(await recordPurchase(env, { ...paid(), payment_status: "unpaid" }, PAID_AT)).toBeNull();
  expect(await balance()).toBe(0);

  expect(await Promise.all([buy(), buy(), buy()])).toEqual(Array(3).fill({ id: 1, status: "paid" }));
  expect(await balance()).toBe(10);
  expect(await purchases()).toMatchObject([{ credits: 10, amount: 1000, currency: "brl", status: "paid", paidAt: PAID_AT }]);
});

test("the webhook takes only events Stripe signed just now, and leaves other products' sales alone", async () => {
  expect(await send("checkout.session.completed", paid(), { secret: "whsec_other" })).toBe(400);
  expect(await send("checkout.session.completed", paid(), { at: Date.now() - 6 * 60 * 1000 })).toBe(400);
  expect(await send("checkout.session.completed", { ...paid(), metadata: {} })).toBe(200);
  expect(await balance()).toBe(0);

  // A Pix paid after its checkout completed.
  expect(await send("checkout.session.completed", { ...paid(), payment_status: "unpaid" })).toBe(200);
  expect(await balance()).toBe(0);
  expect(await send("checkout.session.async_payment_succeeded", paid())).toBe(200);
  expect(await balance()).toBe(10);
});

test("a refund returns the price of the credits left and takes them", async () => {
  await buy();
  await spend(4);
  const [{ id, refundAmount }] = await purchases();
  expect(refundAmount).toBe(600);

  expect(await requestRefund(env, "bia", id, PAID_AT)).toBe(false);
  expect(await requestRefund(env, "ana", id, PAID_AT)).toBe(true);
  expect(await requestRefund(env, "ana", id, PAID_AT)).toBe(false);

  expect(calls).toEqual([{ path: "/refunds", params: { payment_intent: "pi_1", amount: "600" } }]);
  expect(await balance()).toBe(0);
  expect((await purchases())[0]).toMatchObject({ status: "refunded", refundAmount: 600 });
});

test("spent credits are never refunded, over one purchase or two", async () => {
  await buy("pi_1");
  await spend(10);
  const [{ id, refundAmount }] = await purchases();
  expect(refundAmount).toBe(0);
  expect(await requestRefund(env, "ana", id, PAID_AT)).toBe(false);
  expect((await purchases())[0].status).toBe("paid");

  await buy("pi_2");
  await spend(3);
  for (const purchase of await purchases()) await requestRefund(env, "ana", purchase.id, PAID_AT);
  expect(calls.map(({ params }) => params.amount)).toEqual(["700"]);
});

test("the refund is open until the end of the 7th day in São Paulo", async () => {
  await buy();
  const [{ id, refundUntil }] = await purchases();
  expect(refundUntil).toEqual(new Date("2026-12-17T15:00:00-03:00"));

  expect(await requestRefund(env, "ana", id, new Date("2026-12-18T00:00:00-03:00"))).toBe(false);
  expect(await requestRefund(env, "ana", id, new Date("2026-12-17T23:59:00-03:00"))).toBe(true);
});

test("a refund Stripe refuses or later fails stays owed, and is sent again", async () => {
  await buy();
  answer = () => Response.json({ error: { code: "balance_insufficient" } }, { status: 400 });
  await requestRefund(env, "ana", (await purchases())[0].id, PAID_AT);
  expect((await purchases())[0].status).toBe("refund_requested");
  expect(await balance()).toBe(0);

  answer = () => Response.json({ status: "pending" });
  await retryRefunds(env);
  expect((await purchases())[0].status).toBe("refunded");
  expect(await send("refund.failed", { payment_intent: "pi_1" })).toBe(200);
  expect((await purchases())[0].status).toBe("refund_requested");

  sent = [{ amount: 1000, status: "failed" }];
  // Stripe delivers events in any order: this one is of the refund that failed.
  expect(await send("charge.refunded", { payment_intent: "pi_1", refunded: true })).toBe(200);
  expect((await purchases())[0].status).toBe("refund_requested");
  await retryRefunds(env);
  expect(calls).toHaveLength(3);
  expect((await purchases())[0].status).toBe("refunded");
});

test("a refund whose answer got lost is not sent twice", async () => {
  await buy();
  answer = () => Response.json(null, { status: 500 });
  await requestRefund(env, "ana", (await purchases())[0].id, PAID_AT);
  sent = [{ amount: 1000, status: "succeeded" }];
  await retryRefunds(env);
  expect(calls).toHaveLength(1);
  expect((await purchases())[0].status).toBe("refunded");
});

test("an owed refund counts what was returned by hand in Stripe's dashboard", async () => {
  await buy();
  answer = () => Response.json({ error: { code: "balance_insufficient" } }, { status: 400 });
  await requestRefund(env, "ana", (await purchases())[0].id, PAID_AT);
  sent = [{ amount: 300, status: "succeeded" }];
  answer = () => Response.json({ status: "succeeded" });
  await retryRefunds(env);
  expect(calls.map(({ params }) => params.amount)).toEqual(["1000", "700"]);
  expect((await purchases())[0].status).toBe("refunded");
});

test("a refund made in the dashboard or a dispute takes the credits too; a partial refund does not", async () => {
  await buy("pi_1");
  await buy("pi_2");
  await send("charge.refunded", { payment_intent: "pi_1", refunded: false });
  expect(await balance()).toBe(20);
  await send("charge.refunded", { payment_intent: "pi_1", refunded: true });
  expect(await balance()).toBe(10);
  await send("charge.dispute.created", { payment_intent: "pi_2" });
  expect(await balance()).toBe(0);
  expect((await purchases()).map((p) => p.status)).toEqual(["disputed", "refunded"]);
});

test("the purchase outlives the account, and a payment that arrives after it goes back", async () => {
  await buy();
  await deleteAccount(db, "ana", PAID_AT);
  expect(await db.prepare("SELECT user_id, payment_intent, credits, amount FROM purchase").first()).toEqual({
    user_id: null,
    payment_intent: "pi_1",
    credits: 10,
    amount: 1000,
  });

  await buy("pi_2");
  expect(calls).toEqual([{ path: "/refunds", params: { payment_intent: "pi_2", amount: "1000" } }]);
});

test("an account with a purchase counts as used when joining two", async () => {
  await addUser("bia");
  await buy();
  expect(await joinUsers(db, "ana", "bia")).toBe(false);
});

test("buying opens Stripe's page and comes back to the text", async () => {
  const response = (await submit({ intent: "comprar", volta: "/textos/5?versao=2" }, "BR")) as Response;

  expect(response.headers.get("Location")).toBe("https://checkout.stripe.com/c/pay/cs_test_1");
  expect(calls[0].params).toMatchObject({
    "line_items[0][price_data][currency]": "brl",
    "line_items[0][price_data][unit_amount]": "1000",
    "adaptive_pricing[enabled]": "false",
    "metadata[justwrite_user]": "ana",
    "metadata[justwrite_credits]": "10",
    success_url: `${env.BETTER_AUTH_URL}/creditos?sessao={CHECKOUT_SESSION_ID}&volta=%2Ftextos%2F5%3Fversao%3D2`,
  });

  answer = () => Response.json(paid());
  const back = new Request("https://x/creditos?sessao=cs_test_1&volta=%2Ftextos%2F5%3Fversao%3D2");
  const open = (request: Request) => loader({ request, context: context("BR") } as never);
  // Recorded first, then shown by another request, so the header's balance counts it too.
  const recorded: Response = await open(back).then(() => expect.fail("no redirect"), (response) => response);
  const bought = new Request(new URL(recorded.headers.get("Location")!, "https://x"));
  expect(bought.url).not.toContain("sessao");
  expect(await balance()).toBe(10);
  expect(await open(bought)).toMatchObject({ paid: true, credits: 10, back: "/textos/5?versao=2" });
  // Reloaded after the money went back.
  await send("charge.refunded", { payment_intent: "pi_1", refunded: true });
  expect(await open(back)).toMatchObject({ paid: null, credits: 0 });
  expect(await open(bought)).toMatchObject({ paid: null, credits: 0 });
  // Someone else's checkout.
  answer = () => Response.json(paid("pi_9", "bia"));
  expect(await open(back)).toMatchObject({ paid: null, credits: 0 });
  // Not paid yet, as a Pix may be.
  answer = () => Response.json({ ...paid("pi_2"), payment_status: "unpaid" });
  expect(await open(back)).toMatchObject({ paid: false, credits: 0 });
});

test("the page tells purchases apart by how they were paid, also when Stripe only answers later", async () => {
  const methods = async () => {
    const page = await loader({ request: new Request("https://x/creditos"), context: context("BR") } as never);
    return page.purchases.map((p) => p.method);
  };
  await buy("pi_1");
  charges = [];
  expect(await methods()).toEqual([null]);
  charges = [{ paid: false, payment_method_details: { type: "link" } }, { paid: true, payment_method_details: { type: "card" } }];
  expect(await methods()).toEqual(["card"]);

  await buy("pi_2");
  charges = [{ paid: true, payment_method_details: { type: "pix" } }];
  expect(await methods()).toEqual(["pix", "card"]);
});

test("a refund takes a confirmation of the amount shown, and then says it went through", async () => {
  await buy("pi_1", new Date());
  const [{ id }] = await purchases(new Date());
  const open = (id: number) => refundPage({ request: new Request("https://x"), context: context(), params: { id: String(id) } } as never);
  expect(await open(id)).toMatchObject({ purchase: { id, refundAmount: 1000 }, balance: 10, leaving: 10 });

  // The seller turned Stripe off since: the credits stay.
  await expect(confirmRefund(id, 1000, { ...env, STRIPE_SECRET_KEY: "" })).rejects.toMatchObject({ init: { status: 404 } });
  expect(await balance()).toBe(10);

  // Spent in another tab since.
  await spend(4);
  expect(await confirmRefund(id, 1000)).toEqual({ changed: true });
  expect(await balance()).toBe(6);

  const confirmed = (await confirmRefund(id, 600)) as Response;
  expect(confirmed.headers.get("Location")).toBe(`/creditos?reembolso=${id}`);
  const page = await loader({ request: new Request(`https://x/creditos?reembolso=${id}`), context: context("BR") } as never);
  expect(page).toMatchObject({ refunded: { id, status: "refunded", refundAmount: 600 }, credits: 0 });

  // Nothing left to ask for, or not theirs.
  for (const gone of [id, 999]) await expect(open(gone)).rejects.toMatchObject({ status: 303 });
});

test("a refund leaves the buyer free to buy again; no sale abroad or before Stripe and the seller are set up", async () => {
  expect(await submit({ intent: "comprar", volta: "" }, "PT")).toBe(403);

  await buy("pi_1", new Date());
  const [{ id }] = await purchases(new Date());
  await confirmRefund(id, 1000);
  expect(await submit({ intent: "comprar", volta: "" }, "BR")).toBeInstanceOf(Response);

  const page = new Request("https://x/creditos");
  const unidentified = { ...env, SELLER: "" };
  expect(await loader({ request: page, context: context("BR", unidentified) } as never).catch(status)).toBe(404);
});
