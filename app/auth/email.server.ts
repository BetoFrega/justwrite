import { joinUsers, userWith } from "./join.server";

/** Users without a confirmed address have a synthetic, undeliverable one here (RFC 2606). */
export const NO_ADDRESS = "@justwrite.invalid";

/**
 * On 2026-12-23 rows held this keyed hash of the address. The first sign-in with either provider puts the
 * address in its place, so that person is still recognized.
 */
export async function replaceHash(d1: D1Database, secret: string, email: string) {
  const bytes = new TextEncoder();
  const algorithm = { name: "HMAC", hash: "SHA-256" };
  const key = await crypto.subtle.importKey("raw", bytes.encode(`email:${secret}`), algorithm, false, ["sign"]);
  const hash = Buffer.from(await crypto.subtle.sign("HMAC", key, bytes.encode(email))).toString("hex");
  await d1.prepare("UPDATE OR IGNORE user SET email = ?2 WHERE email = ?1").bind(hash + NO_ADDRESS, email).run();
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
