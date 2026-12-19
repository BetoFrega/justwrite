import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { startPlatform } from "~/testing/platform";
import { settleCredits } from "./credits.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;
beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
});
afterAll(() => proxy?.dispose());

const DAY = 24 * 60 * 60 * 1000;
const SIGNUP = Date.parse("2026-12-10T12:00:00Z");
const NOW = new Date("2026-12-21T12:00:00Z");

/** A GitHub user who signed up at SIGNUP with a GitHub account `ageDays` old (null: unknown). */
async function signUp(id: string, githubId: string, ageDays: number | null) {
  await db.batch([
    db
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, github_login, github_created_at, created_at, updated_at)
         VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, ?2, ?3, ?3)`,
      )
      .bind(id, ageDays === null ? null : SIGNUP - ageDays * DAY, SIGNUP),
    db
      .prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
         VALUES (?1 || '-gh', ?2, 'github', ?1, ?3, ?3)`,
      )
      .bind(id, githubId, SIGNUP),
  ]);
}

beforeEach(async () => {
  await db.batch([db.prepare("DELETE FROM credit_entry"), db.prepare("DELETE FROM account"), db.prepare("DELETE FROM user")]);
});

test("the bonus is three credits once, for GitHub accounts over 30 days old at signup", async () => {
  await signUp("old", "101", 31);
  await signUp("young", "102", 29);
  await signUp("unknown", "103", null);

  const racing = await Promise.all(Array.from({ length: 5 }, () => settleCredits(db, "old", NOW)));
  expect(racing).toEqual([3, 3, 3, 3, 3]);
  // Thirty days later the young account is old enough, but it was not at signup.
  const later = new Date(NOW.getTime() + 30 * DAY);
  expect(await Promise.all(["young", "unknown"].map((id) => settleCredits(db, id, later)))).toEqual([0, 0]);
});

test("a new user row for the same GitHub account gets no second bonus", async () => {
  await signUp("first", "201", 400);
  expect(await settleCredits(db, "first", NOW)).toBe(3);
  // Delete and re-sign-up: the account row moves to a new user, keyed by the same GitHub id.
  await db.prepare("DELETE FROM account WHERE user_id = 'first'").run();
  await signUp("again", "201", 400);

  expect(await settleCredits(db, "again", NOW)).toBe(0);
});

test("fifty bonuses per São Paulo month; the next month opens at midnight there", async () => {
  await signUp("filler", "300", 400);
  await signUp("late", "301", 400);
  const fill = db.prepare(
    `INSERT INTO credit_entry (user_id, delta, reason, github_account_id, bonus_month, created_at)
     VALUES ('filler', 3, 'bonus', ?1, '2026-12', 0)`,
  );
  await db.batch(Array.from({ length: 50 }, (_, i) => fill.bind(`fill-${i}`)));

  // 02:59 UTC on Jan 1st is still Dec 31st, 23:59 in São Paulo.
  expect(await settleCredits(db, "late", new Date("2027-01-01T02:59:59Z"))).toBe(0);
  expect(await settleCredits(db, "late", new Date("2027-01-01T03:00:00Z"))).toBe(3);
});
