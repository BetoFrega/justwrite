import { renderToStaticMarkup } from "react-dom/server";
import { createRoutesStub } from "react-router";
import { expect, test } from "vitest";

import Texts from "./textos";
import type { Route } from "./+types/textos";

type LoaderData = Route.ComponentProps["loaderData"];

const NOW = new Date("2026-12-24T15:00:00Z");
const text = (id: number, state: LoaderData["texts"][number]["state"]): LoaderData["texts"][number] => ({
  id,
  title: `Texto ${id}`,
  theme: "Um guarda-chuva.",
  state,
  versionCount: 1,
  roastCount: 0,
  published: false,
});

test("the texts that still take a version come before the finished ones, each under its heading", () => {
  const sent = { firstSentAt: NOW, locksAt: NOW };
  const loaderData: LoaderData = {
    texts: [text(1, { status: "locked", ...sent }), text(2, { status: "open", ...sent })],
    now: NOW,
    erased: false,
  };
  const Stub = createRoutesStub([{ id: "textos", path: "/", Component: Texts as never }]);
  const html = renderToStaticMarkup(<Stub hydrationData={{ loaderData: { textos: loaderData } }} />);

  expect(html).toMatch(/Em aberto.*Texto 2.*Encerrados.*Texto 1/);
});
