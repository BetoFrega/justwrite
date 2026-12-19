import { expect, test } from "vitest";

import { withSecurityHeaders } from "./security-headers";

test("every response forbids framing and sniffing, keeps its own status, headers and body", async () => {
  const original = new Response("oi", { status: 404, headers: { "Content-Type": "text/plain" } });
  const response = withSecurityHeaders(original);

  expect(response.status).toBe(404);
  expect(await response.text()).toBe("oi");
  expect(Object.fromEntries(response.headers)).toEqual({
    "content-security-policy": "frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
    "content-type": "text/plain",
    "referrer-policy": "strict-origin-when-cross-origin",
    "x-content-type-options": "nosniff",
  });
});
