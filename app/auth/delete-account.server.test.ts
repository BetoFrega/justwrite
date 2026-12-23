import { afterAll, beforeAll, expect, test } from "vitest";

import { settleCredits } from "~/credits/credits.server";
import { freeRoastsLeft, runRoast } from "~/roast/roast.server";
import { startPlatform } from "~/testing/platform";
import { sendVersion } from "~/texts/texts.server";
import { deleteAccount } from "./delete-account.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;
let prompt: number;
beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
  const { meta } = await run(
    `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
     VALUES ('Um casaco.', '[{"kind":"word_range","min":1,"max":400}]', '["Em segunda pessoa.", "No passado.", "Sem diálogo.", "Com um cheiro."]',
       'generated', 'queued', 0)`,
  );
  prompt = meta.last_row_id;
});
afterAll(() => proxy?.dispose());

const HOUR = 60 * 60 * 1000;
const NOW = new Date("2026-12-21T12:00:00Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const run = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values).run();

/** Someone who signs up at NOW with the GitHub account 42 and the Google account 42. */
async function signUp(id: string) {
  await run(
    `INSERT INTO user (id, name, email, email_verified, github_login, github_created_at, created_at, updated_at)
     VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, 0, ?2, ?2)`,
    id,
    NOW.getTime(),
  );
  for (const provider of ["github", "google"]) {
    await run(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at) VALUES (?1 || ?2, '42', ?2, ?1, 0, 0)`,
      id,
      provider,
    );
  }
  await run(
    `INSERT INTO session (id, expires_at, token, user_id, created_at, updated_at) VALUES (?1, ?2, ?1, ?1, 0, 0)`,
    id,
    later(99).getTime(),
  );
}

/** A user with no login, who only reports. */
const addReader = (id: string) =>
  run(
    `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
     VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, 0, 0)`,
    id,
  );

/** Sends a text for the day's prompt and asks for a roast the model fails to write, which still counts as an attempt. */
async function roastOnce(userId: string) {
  const sent = await sendVersion(db, userId, prompt, { title: "Bolso", body: "Uma chave." }, NOW);
  if (!("sent" in sent)) throw new Error(JSON.stringify(sent));
  const failing = () => Promise.reject(new Error("down"));
  await runRoast(db, failing, "free", userId, { textId: sent.sent.textId, versionNumber: 1 }, NOW);
}

test("deleting an account erases it all, and signing up again brings no second bonus nor free roast that day", async () => {
  await signUp("ana");
  await addReader("bia");
  expect(await settleCredits(db, "ana", NOW)).toBeGreaterThan(0);
  await roastOnce("ana");
  await db.batch([
    db.prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, created_at) SELECT max(id), 'x', 'paid', 'refused', ${NOW.getTime()} FROM text_version`,
    ),
    db.prepare(
      `INSERT INTO credit_entry (user_id, delta, reason, roast_id, created_at) SELECT 'ana', -1, 'roast', max(id), 0 FROM roast`,
    ),
    db.prepare(
      `INSERT INTO text_report (text_id, user_id, version, reason, created_at) SELECT max(id), 'bia', 1, 'x', 0 FROM text`,
    ),
  ]);

  await deleteAccount(db, "ana", NOW);

  for (const table of ["session", "account", "text", "text_version", "roast", "credit_entry", "text_report"]) {
    expect(await db.prepare(`SELECT count(*) AS n FROM ${table}`).first("n"), table).toBe(0);
  }
  expect((await db.prepare("SELECT id FROM user").all()).results).toEqual([{ id: "bia" }]);
  expect((await db.prepare("SELECT account_key, bonus_month, free_roasts FROM deleted_account ORDER BY 1").all()).results).toEqual([
    { account_key: "42", bonus_month: "2026-12", free_roasts: 1 },
    { account_key: "google:42", bonus_month: "2026-12", free_roasts: 1 },
  ]);

  await signUp("again");
  expect(await settleCredits(db, "again", NOW)).toBe(0);
  expect(await freeRoastsLeft(db, "again", NOW)).toBe(0);
  await roastOnce("again");
  expect(await db.prepare("SELECT count(*) AS n FROM roast").first("n")).toBe(0);
  expect(await freeRoastsLeft(db, "again", later(24))).toBe(1);

  // Deleting twice keeps what the first deletion recorded.
  await deleteAccount(db, "again", later(1));
  expect((await db.prepare("SELECT bonus_month, free_roasts FROM deleted_account").all()).results).toEqual(
    Array(2).fill({ bonus_month: "2026-12", free_roasts: 1 }),
  );
});
