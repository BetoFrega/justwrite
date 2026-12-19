import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";

import Home from "./home";

test("home page shows the app name and its pt-BR description", () => {
  const html = renderToStaticMarkup(<Home />);

  expect(html).toMatch(/<h1[^>]*>justwrite<\/h1>/);
  expect(html).toContain("Treino diário de escrita criativa.");
});
