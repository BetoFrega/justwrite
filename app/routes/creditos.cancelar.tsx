import { data, Form, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { PACK } from "~/credits/pack";
import { sellsCredits } from "~/credits/purchases.server";
import { cancelPlan, currentPlan, refundPlan } from "~/credits/subscriptions.server";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/creditos.cancelar";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).plans.cancel} · justwrite` }];

/** The plan there is to cancel, or to be refunded for. The credits page says where it stands when there is neither. */
async function planToCancel(env: Env, userId: string, now: Date) {
  if (!sellsCredits(env)) throw data("Página não encontrada.", { status: 404 });
  const plan = await currentPlan(env.DB, userId, now);
  if (!plan || (!plan.renews && plan.refund === null)) throw redirect("/creditos", 303);
  return { ...plan, paid: plan.paidUntil > now };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  return planToCancel(env, user.id, new Date());
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  const now = new Date();
  const plan = await planToCancel(env, user.id, now);
  if (fields.valor !== undefined) {
    requireFields(fields, ["valor"]);
    // Another day began, or the plan changed in another tab: the page shows the new amount, and asks again.
    if (Number(fields.valor) !== plan.refund) return { changed: true };
    await refundPlan(env, user.id, now);
  } else {
    requireFields(fields, ["intent"]);
    if (fields.intent !== "cancelar") throw data("Pedido inválido.", { status: 400 });
    try {
      await cancelPlan(env, user.id, now);
    } catch (error) {
      console.error(JSON.stringify({ event: "subscription_cancel_failed", error: String(error) }));
      return { failed: true };
    }
  }
  return redirect("/creditos?cancelada", 303);
}

export default function CancelPlan({ loaderData: plan, actionData }: Route.ComponentProps) {
  const { plans: t, buying } = useStrings();
  const refund = plan.refund !== null && buying.price({ ...PACK, amount: plan.refund });
  return (
    <>
      <SiteHeader />
      <main className="pagina legal">
        <h1>{t.cancel}</h1>
        {actionData && "changed" in actionData && <p role="alert">{t.refundChanged}</p>}
        {actionData && "failed" in actionData && <p role="alert">{t.cancelFailed}</p>}
        {plan.renews && (
          <>
            {refund && <h2>{t.keepUntilEnd}</h2>}
            <p>{plan.paid ? t.cancelWhat(t.names[plan.plan], plan.paidUntil) : t.cancelUnpaid(t.names[plan.plan])}</p>
            <Form method="post" className="ajuste">
              <button type="submit" name="intent" value="cancelar" className="btn">
                {t.confirmCancel}
              </button>
            </Form>
          </>
        )}
        {refund && (
          <>
            <h2>{t.leaveNow}</h2>
            <p>{t.refundWhat(t.names[plan.plan], refund)}</p>
            <Form method="post" className="ajuste">
              <button type="submit" name="valor" value={plan.refund!} className="btn">
                {t.confirmRefund(refund)}
              </button>
            </Form>
          </>
        )}
        <p>
          <Link to="/creditos">{t.keep}</Link>
        </p>
      </main>
    </>
  );
}
