import { data, Form, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { backPath } from "~/auth/back";
import { countryContext, envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { PACK } from "~/credits/pack";
import { type Checkout, learnMethods, listPurchases, type Purchase, recordPurchase, sellsCredits, startCheckout } from "~/credits/purchases.server";
import { freeRoastsLeft, planRoastsLeft } from "~/roast/roast.server";
import { stripe } from "~/credits/stripe.server";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { requestLanguage } from "~/ui/language.server";
import { AccountHeading } from "~/ui/account-heading";
import { PurchaseName } from "~/ui/purchase-name";
import { SiteHeader } from "~/ui/site-header";
import { type Strings, stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/creditos";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).buying.heading} · justwrite` }];

const notFound = () => data("Página não encontrada.", { status: 404 });

/** The text the buyer was reading when their credits ran out. */
const backToText = (path: unknown) => (backPath(path)?.startsWith("/textos/") ? (path as string) : undefined);

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  if (!sellsCredits(env)) throw notFound();
  const user = await requireUser(request, env);
  const { searchParams } = new URL(request.url);
  const now = new Date();
  const bought = await cameFromCheckout(env, user.id, searchParams.get("sessao"), now);
  if (typeof bought === "number") {
    // The header's balance is read alongside this loader: another request finds the credits already there.
    searchParams.delete("sessao");
    searchParams.set("compra", String(bought));
    throw redirect(`/creditos?${searchParams}`);
  }
  const credits = await settleCredits(env.DB, user.id, now);
  await learnMethods(env, user.id);
  const purchases = await listPurchases(env.DB, user.id, credits, now);
  return {
    /** Whether the credits just bought have arrived; null when nothing was, or its money went back. */
    paid: bought === "waiting" ? false : purchases.some((p) => p.id === Number(searchParams.get("compra")) && p.status === "paid") || null,
    /** The one whose refund the buyer has just confirmed. */
    refunded: purchases.find((p) => p.id === Number(searchParams.get("reembolso")) && p.status !== "paid"),
    back: backToText(searchParams.get("volta")),
    credits,
    freeLeft: await freeRoastsLeft(env.DB, user.id, now),
    planLeft: await planRoastsLeft(env.DB, user.id, now),
    seller: env.SELLER!,
    // Selling abroad brings that country's taxes from the first sale.
    inBrazil: (context.get(countryContext) ?? "BR") === "BR",
    purchases,
  };
}

/** The purchase of the checkout that sent the buyer here, recorded in case the webhook has not arrived; null when none did, or its money went back. */
async function cameFromCheckout(env: Env, userId: string, session: string | null, now: Date): Promise<number | "waiting" | null> {
  if (!session || !/^cs_\w+$/.test(session)) return null;
  try {
    const checkout = await stripe<Checkout>(env, `/checkout/sessions/${session}`);
    if (checkout.metadata?.justwrite_user !== userId) return null;
    const purchase = await recordPurchase(env, checkout, now);
    if (!purchase) return "waiting";
    return purchase.status === "paid" ? purchase.id : null;
  } catch (error) {
    console.error(JSON.stringify({ event: "checkout_check_failed", error: String(error) }));
    return "waiting";
  }
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  if (!sellsCredits(env)) throw notFound();
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["intent", "volta"]);
  if (fields.intent !== "comprar") throw data("Pedido inválido.", { status: 400 });
  if ((context.get(countryContext) ?? "BR") !== "BR") throw data("Compra indisponível.", { status: 403 });
  let checkout: string;
  try {
    checkout = await startCheckout(env, user.id, requestLanguage(request, user), backToText(fields.volta));
  } catch (error) {
    console.error(JSON.stringify({ event: "checkout_failed", error: String(error) }));
    return { failed: true };
  }
  return redirect(checkout, 303);
}

export default function Credits({ loaderData, actionData }: Route.ComponentProps) {
  const { paid, refunded, back, credits, freeLeft, planLeft, seller, inBrazil, purchases } = loaderData;
  const strings = useStrings();
  const t = strings.buying;
  const price = t.price(PACK);
  return (
    <>
      <SiteHeader />
      <main className="pagina conta">
        <AccountHeading sells />
        {paid !== null && (
          <p role="status">
            {paid ? t.paid : t.waiting} {back && <Link to={back}>{t.back}</Link>}
          </p>
        )}
        {refunded && <p role="status">{statusOf(t, refunded)}</p>}
        {actionData?.failed && <p role="alert">{t.failed}</p>}
        <section>
          <h2>{t.balance}</h2>
          <div>
            <dl className="saldo">
              <dt>{t.today}</dt>
              <dd>
                <b>{t.freeToday(freeLeft)}</b> {t.freeRenews}
              </dd>
              {planLeft > 0 && (
                <>
                  <dt>{t.plan}</dt>
                  <dd>
                    <b>{t.planToday(planLeft)}</b> {t.planExpires}
                  </dd>
                </>
              )}
              <dt>{t.kept}</dt>
              <dd>
                <b>{strings.credits(credits)}.</b> {t.keptWhat}
              </dd>
            </dl>
            <p>{t.use}</p>
          </div>
        </section>
        <section>
          <h2>{t.buy}</h2>
          <div>
            {!inBrazil ? (
              <p>{t.onlyBrazil}</p>
            ) : (
              <>
                <p>
                  <b>{t.offer(PACK.credits, price)}</b>
                </p>
                <p>{t.how}</p>
                <p>
                  {t.refunds} <Link to="/termos">{strings.legal.Terms}</Link>.
                </p>
                <Form method="post" className="ajuste">
                  <input type="hidden" name="volta" value={back ?? ""} />
                  <button type="submit" name="intent" value="comprar" className="btn">
                    {t.pay(price)}
                  </button>
                </Form>
              </>
            )}
            <p className="vendedor">{t.seller(seller)}</p>
          </div>
        </section>
        {purchases.length > 0 && (
          <section>
            <h2>{t.purchases}</h2>
            <ul className="logins">
              {purchases.map((purchase) => (
                <PurchaseItem key={purchase.id} purchase={purchase} />
              ))}
            </ul>
          </section>
        )}
      </main>
    </>
  );
}

const statusOf = (t: Strings["buying"], { status, currency, refundAmount: amount }: Purchase) =>
  status !== "paid" && t.status[status](t.price({ currency, amount }));

function PurchaseItem({ purchase }: { purchase: Purchase }) {
  const { buying: t } = useStrings();
  const { id, status, refundUntil, refundAmount } = purchase;
  return (
    <li>
      <div>
        <PurchaseName purchase={purchase} />
        {status !== "paid" && <p>{statusOf(t, purchase)}</p>}
        {refundUntil && refundAmount === 0 && <p>{t.allSpent}</p>}
        {refundUntil && refundAmount > 0 && (
          <p>
            <Link to={`/creditos/reembolso/${id}`}>{t.askRefund}</Link> {t.refundUntil(refundUntil)}
          </p>
        )}
      </div>
    </li>
  );
}
