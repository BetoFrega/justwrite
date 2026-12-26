import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

import Credits from "./creditos";

function render(planLeft: number) {
  const loaderData = { paid: null, refunded: undefined, back: undefined, credits: 2, freeLeft: 1, planLeft, seller: "Teste", inBrazil: true, purchases: [] };
  const Stub = createRoutesStub([{ id: "creditos", path: "/", Component: Credits as never }]);
  return renderToStaticMarkup(<Stub hydrationData={{ loaderData: { creditos: loaderData } }} />);
}

test("the balance shows what the plan still covers today, apart from the kept credits (JW-141 v1)", () => {
  expect(render(3)).toMatch(/<dt>Assinatura<\/dt><dd><b>3 críticas hoje\.<\/b> Valem só hoje\.<\/dd><dt>Guardados<\/dt>/);
  expect(render(0)).not.toContain("Assinatura");
});
