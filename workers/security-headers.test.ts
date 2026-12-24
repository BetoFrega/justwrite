import { expect, test } from "vitest";

import { newNonce, withSecurityHeaders } from "./security-headers";

test("every response gets the CSP with its nonce and the other security headers, keeping its own status, headers and body", async () => {
  const original = new Response("oi", { status: 404, headers: { "Content-Type": "text/plain" } });
  const response = withSecurityHeaders(original, "abc123", { dev: false });

  expect(response.status).toBe(404);
  expect(await response.text()).toBe("oi");
  expect(Object.fromEntries(response.headers)).toEqual({
    "content-security-policy":
      "default-src 'self'; script-src 'self' 'nonce-abc123'; style-src 'self'; style-src-attr 'unsafe-inline'; " +
      "img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self' https://github.com https://checkout.stripe.com; " +
      "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    "content-type": "text/plain",
    "referrer-policy": "strict-origin-when-cross-origin",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-content-type-options": "nosniff",
  });
});

test("only dev allows inline <style> elements, which Vite injects for CSS", () => {
  const csp = (dev: boolean) => withSecurityHeaders(new Response(), "n", { dev }).headers.get("Content-Security-Policy");

  expect(csp(true)).toContain("; style-src 'self' 'unsafe-inline'; style-src-attr 'unsafe-inline'; ");
  expect(csp(false)).toContain("; style-src 'self'; style-src-attr 'unsafe-inline'; ");
});

test("each nonce is 128 random bits in base64, never repeated", () => {
  const nonces = Array.from({ length: 1000 }, newNonce);

  expect(nonces[0]).toMatch(/^[A-Za-z0-9+/]{22}==$/);
  expect(new Set(nonces).size).toBe(1000);
});
