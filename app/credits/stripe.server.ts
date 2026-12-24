const API = "https://api.stripe.com/v1";
const VERSION = "2026-12-16.endive";
const TIMEOUT_MS = 10_000;
/** How old a signed event may be, as in Stripe's own libraries. */
const TOLERANCE_S = 5 * 60;

export class StripeError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | undefined,
  ) {
    super(`Stripe HTTP ${status}${code ? ` ${code}` : ""}`);
  }
}

/** Calls the Stripe API: a POST when there are parameters, a GET otherwise. */
export async function stripe<T>(env: Env, path: string, params?: Record<string, string>): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: params ? "POST" : "GET",
    headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, "Stripe-Version": VERSION },
    body: params && new URLSearchParams(params),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = (await response.json().catch(() => null)) as (T & { error?: { code?: string } }) | null;
  if (!response.ok || !body) throw new StripeError(response.status, body?.error?.code);
  return body;
}

const bytes = (text: string) => new TextEncoder().encode(text);
const fromHex = (hex: string) => Uint8Array.from(hex.match(/../g) ?? [], (pair) => parseInt(pair, 16));

/** Whether Stripe signed this exact body just now. https://docs.stripe.com/webhooks?verify=verify-manually */
export async function isSignedByStripe(body: string, header: string, secret: string, now: Date): Promise<boolean> {
  const entries = header.split(",").map((entry) => entry.split("="));
  const timestamp = entries.find(([name]) => name === "t")?.[1];
  if (!timestamp || !(Math.abs(now.getTime() / 1000 - Number(timestamp)) <= TOLERANCE_S)) return false;
  const key = await crypto.subtle.importKey("raw", bytes(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const signed = bytes(`${timestamp}.${body}`);
  // More than one while the secret is being rolled.
  const signatures = entries.filter(([name]) => name === "v1").map(([, value]) => fromHex(value));
  const valid = await Promise.all(signatures.map((signature) => crypto.subtle.verify("HMAC", key, signature, signed)));
  return valid.includes(true);
}
