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

/** A user who signed up at `signup` with a GitHub account `ageDays` old (null: unknown, as from Google). */
async function signUp(id: string, accountId: string, ageDays: number | null, signup = SIGNUP, provider = "github") {
  await db.batch([
    db
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, github_login, github_created_at, created_at, updated_at)
         VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, ?2, ?3, ?3)`,
      )
      .bind(id, ageDays === null ? null : signup - ageDays * DAY, signup),
    db
      .prepare(
        `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
         VALUES (?1 || '-gh', ?2, ?4, ?1, ?3, ?3)`,
      )
      .bind(id, accountId, signup, provider),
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

test("a Google account gets the bonus once too, apart from a GitHub account with the same id", async () => {
  await signUp("gh", "150", 31);
  await signUp("goo", "150", null, SIGNUP, "google");
  expect(await settleCredits(db, "gh", NOW)).toBe(3);
  expect(await settleCredits(db, "goo", NOW)).toBe(3);

  await db.prepare("DELETE FROM account WHERE user_id = 'goo'").run();
  await signUp("goo2", "150", null, SIGNUP, "google");
  expect(await settleCredits(db, "goo2", NOW)).toBe(0);
});

test("connecting a second provider brings no second bonus", async () => {
  const connect = (id: string, provider: string, accountId: string) =>
    db
      .prepare("INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?1 || ?2, ?3, ?2, ?1, ?4, ?4)")
      .bind(id, provider, accountId, SIGNUP)
      .run();
  await signUp("one", "160", 31);
  expect(await settleCredits(db, "one", NOW)).toBe(3);
  await connect("one", "google", "161");
  expect(await settleCredits(db, "one", NOW)).toBe(3);

  await signUp("both", "162", 31);
  await connect("both", "google", "163");
  expect(await settleCredits(db, "both", NOW)).toBe(3);
});

test("a new user row for the same GitHub account gets no second bonus", async () => {
  await signUp("first", "201", 400);
  expect(await settleCredits(db, "first", NOW)).toBe(3);
  // Delete and re-sign-up: the account row moves to a new user, keyed by the same GitHub id.
  await db.prepare("DELETE FROM account WHERE user_id = 'first'").run();
  await signUp("again", "201", 400);

  expect(await settleCredits(db, "again", NOW)).toBe(0);
});

test("fifty bonuses per São Paulo month, only in the month of signup there", async () => {
  // 02:59 UTC on Jan 1st is still Dec 31st, 23:59 in São Paulo.
  const lastDecember = new Date("2027-01-01T02:59:59Z");
  const firstJanuary = new Date("2027-01-01T03:00:00Z");
  await signUp("filler", "300", 400);
  await signUp("late", "301", 400, lastDecember.getTime());
  await signUp("early", "302", 400, firstJanuary.getTime());
  const fill = db.prepare(
    `INSERT INTO credit_entry (user_id, delta, reason, github_account_id, bonus_month, created_at)
     VALUES ('filler', 3, 'bonus', ?1, '2026-12', 0)`,
  );
  await db.batch(Array.from({ length: 50 }, (_, i) => fill.bind(`fill-${i}`)));

  expect(await settleCredits(db, "late", lastDecember)).toBe(0);
  // January has room, but "late" signed up in December: that eligibility expired with the month.
  expect(await settleCredits(db, "late", firstJanuary)).toBe(0);
  expect(await settleCredits(db, "early", firstJanuary)).toBe(3);
});

test("a debit or refund must name an existing roast", async () => {
  await signUp("ghost", "401", 400);
  const entry = db.prepare(
    `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at) VALUES ('ghost', 1, 'refund', 999999, 0)`,
  );
  await expect(entry.run()).rejects.toThrow(/FOREIGN KEY/);
});
