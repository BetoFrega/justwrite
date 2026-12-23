import { joinUsers, userWith } from "./join.server";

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

/**
 * Better Auth does not update the email of a returning user. When another user already has it, both
 * addresses were confirmed, so they are one person: their accounts are joined, unless both were used.
 */
export async function storeEmail(d1: D1Database, provider: string, accountId: string, email: string) {
  const returning = await userWith(d1, provider, accountId);
  if (!returning) return;
  const other = await d1.prepare("SELECT id FROM user WHERE email = ?1 AND id <> ?2").bind(email, returning).first<string>("id");
  if (other) await joinUsers(d1, other, returning);
  // The join may have deleted either one; ignored when both stay.
  await d1.prepare("UPDATE OR IGNORE user SET email = ?2 WHERE id = ?1").bind(returning, email).run();
}
