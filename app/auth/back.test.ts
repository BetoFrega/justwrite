import { expect, test } from "vitest";

import { backPath, signInUrl } from "./back";

test("only pages of this site that need an account are a place to go back to", () => {
  for (const path of ["/textos", "/textos/5?versao=2&ver=critica", "/temas/7/3", "/conta", "/creditos"]) expect(backPath(path)).toBe(path);
  for (const path of ["https://evil.example/", "//evil.example", "/textos//evil.example", "/api/auth/x", "/textos/../api", "/", null, 5])
    expect(backPath(path)).toBeUndefined();
});

test("a page opened signed out returns after the sign-in; a refused form goes home", () => {
  expect(signInUrl(new Request("https://x/textos/5?versao=2"))).toBe("/?volta=%2Ftextos%2F5%3Fversao%3D2");
  expect(signInUrl(new Request("https://x/conta.data"))).toBe("/?volta=%2Fconta");
  expect(signInUrl(new Request("https://x/textos/5.data?versao=2&_routes=root%2Croutes%2Ftextos.%24id"))).toBe("/?volta=%2Ftextos%2F5%3Fversao%3D2");
  expect(signInUrl(new Request("https://x/textos/5", { method: "POST" }))).toBe("/");
});
