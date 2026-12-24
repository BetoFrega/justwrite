// The ruler's marks sit where the word count puts them (style="left: …"), so style
// attributes stay allowed; <style> and <link> still come only from our origin, except in
// dev, where Vite injects the CSS as <style> elements.
function contentSecurityPolicy(nonce: string, dev: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}'`,
    dev ? "style-src 'self' 'unsafe-inline'" : "style-src 'self'",
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'self' https://github.com https://checkout.stripe.com",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
  ].join("; ");
}

/** 128 random bits, base64: a fresh one for every request. */
export function newNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

/** `nonce` must be the one React Router rendered into this response's inline scripts. */
export function withSecurityHeaders(response: Response, nonce: string, { dev }: { dev: boolean }): Response {
  const secured = new Response(response.body, response);
  const headers = {
    "Content-Security-Policy": contentSecurityPolicy(nonce, dev),
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
  };
  for (const [name, value] of Object.entries(headers)) secured.headers.set(name, value);
  return secured;
}
