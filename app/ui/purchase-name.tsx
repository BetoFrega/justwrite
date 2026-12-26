import type { Purchase } from "~/credits/purchases.server";
import { useStrings } from "./use-strings";

/** What was bought, for how much, how it was paid and when: enough to tell two purchases apart. */
export function PurchaseName({ purchase }: { purchase: Purchase }) {
  const { credits, plans, buying: t } = useStrings();
  const method = t.methods[purchase.method ?? ""]?.name;
  return (
    <>
      <b>{[purchase.plan ? plans.names[purchase.plan] : credits(purchase.credits), t.price(purchase), method].filter(Boolean).join(", ")}</b>
      <p>{t.on(purchase.paidAt)}</p>
    </>
  );
}
