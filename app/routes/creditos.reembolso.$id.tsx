import { data, Form, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { listPurchases, requestRefund, sellsCredits } from "~/credits/purchases.server";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { PurchaseName } from "~/ui/purchase-name";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/creditos.reembolso.$id";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).buying.askRefund} · justwrite` }];

/** What a refund asked for now would do. The credits page says why, when there is nothing to refund. */
async function offer(env: Env, userId: string, id: string, now: Date) {
  // Without Stripe the credits would go and the money would not come back.
  if (!sellsCredits(env)) throw data("Página não encontrada.", { status: 404 });
  const balance = await settleCredits(env.DB, userId, now);
  const purchase = (await listPurchases(env.DB, userId, balance, now)).find((p) => p.id === Number(id));
  if (!purchase?.refundUntil || purchase.refundAmount === 0) throw redirect("/creditos", 303);
  return { purchase, balance, leaving: Math.min(purchase.credits, balance) };
}

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  return offer(env, user.id, params.id, new Date());
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["valor"]);
  const now = new Date();
  const { purchase } = await offer(env, user.id, params.id, now);
  // Credits spent in another tab: the page shows the new amount, and asks again.
  if (Number(fields.valor) !== purchase.refundAmount) return { changed: true };
  await requestRefund(env, user.id, purchase.id, now);
  return redirect(`/creditos?reembolso=${purchase.id}`, 303);
}

export default function AskRefund({ loaderData: { purchase, balance, leaving }, actionData }: Route.ComponentProps) {
  const strings = useStrings();
  const t = strings.buying;
  const refund = t.price({ ...purchase, amount: purchase.refundAmount });
  return (
    <>
      <SiteHeader nav />
      <main className="pagina legal">
        <h1>{t.askRefund}</h1>
        {actionData?.changed && <p role="alert">{t.refundChanged}</p>}
        <div className="compra">
          <PurchaseName purchase={purchase} />
        </div>
        <p>{t.refundWhat(refund, t.methods[purchase.method ?? ""]?.back)}</p>
        <p>{t.refundCredits(strings.credits(leaving), leaving, strings.credits(balance - leaving))}</p>
        <Form method="post" className="ajuste">
          <button type="submit" name="valor" value={purchase.refundAmount} className="btn">
            {t.confirmRefund(refund)}
          </button>
        </Form>
        <p>
          <Link to="/creditos">{t.keepCredits}</Link>
        </p>
      </main>
    </>
  );
}
