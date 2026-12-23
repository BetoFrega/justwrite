/**
 * What the user row keeps of an address the provider confirmed: a keyed hash, never the address. It
 * lets a sign-in with the other provider find the same person. The domain is undeliverable (RFC 2606).
 */
export async function hashedEmail(secret: string, address: string): Promise<string> {
  const bytes = new TextEncoder();
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes.encode(`email:${secret}`), algorithm, false, ["sign"]);
  const hash = await crypto.subtle.sign("HMAC", key, bytes.encode(address.trim().toLowerCase()));
  return `${Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("")}@justwrite.invalid`;
}

/** Better Auth does not update the email of a returning user. Ignored when another user already has it. */
export async function storeEmail(d1: D1Database, provider: string, accountId: string, email: string) {
  await d1
    .prepare("UPDATE OR IGNORE user SET email = ?3 WHERE id = (SELECT user_id FROM account WHERE provider_id = ?1 AND account_id = ?2)")
    .bind(provider, accountId, email)
    .run();
}
