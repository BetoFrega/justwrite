import type { Provider } from "~/auth/connect.server";
import { NO_ADDRESS } from "~/auth/email.server";
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from "~/domain/language";
import { EMAIL as CONTACT } from "~/legal/contact";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { STRINGS } from "~/ui/strings";
import { REMINDERS_BEFORE_PAUSE } from "./pause";

/** Across all users: bounds what the owner pays (3,000 emails a month are free, then US$ 0.35 per 1,000). */
export const MAX_REMINDERS_PER_DAY = 300;
const BATCH = 10;
const FROM = { email: "lembrete@justwrite.frega.dev", name: "justwrite" };

/** Who signed up before the site kept email addresses is told so where the reminder is answered, until they answer it or the second date. */
const EMAIL_KEPT = { signedUpBefore: Date.parse("2026-12-26T00:00:00-03:00"), tellUntil: Date.parse("2027-01-26T00:00:00-03:00") };

/**
 * Where the site can write to the user, if anywhere, whether they want the daily reminder, and whether
 * that is settled: a yes with no address yet is not, nor is a reminder paused for lack of visits. `provider` is a sign-in of theirs, which can confirm a missing address.
 * `news` is whether they are still to be told that the site keeps the address: a paused reminder was answered before.
 */
export async function mailSettings(d1: D1Database, userId: string, now: Date) {
  const row = await d1
    .prepare(
      `SELECT email, created_at AS createdAt, daily_reminder AS reminder, daily_reminder OR reminder_answered AS answered,
         NOT daily_reminder AND NOT reminder_answered AND reminders_unseen > 0 AS paused,
         (SELECT min(provider_id) FROM account WHERE user_id = ?1) AS provider
       FROM user WHERE id = ?1`,
    )
    .bind(userId)
    .first<{ email: string; createdAt: number; reminder: number; answered: number; paused: number; provider: Provider | null }>();
  const address = row && !row.email.endsWith(NO_ADDRESS) ? row.email : null;
  const reminder = row?.reminder === 1;
  const answered = row?.answered === 1 && (!reminder || address !== null);
  const paused = row?.paused === 1;
  const news = !answered && !paused && row !== null && row.createdAt < EMAIL_KEPT.signedUpBefore && now.getTime() < EMAIL_KEPT.tellUntil;
  return { address, provider: row?.provider ?? "github", reminder, answered, paused, news };
}
export type MailSettings = Awaited<ReturnType<typeof mailSettings>>;

/** `language` is the page's: the reminder comes in it when the user never picked one. */
export const turnReminderOn = (d1: D1Database, userId: string, language: Language) =>
  d1
    .prepare("UPDATE user SET daily_reminder = 1, reminder_answered = 1, reminders_unseen = 0, language = coalesce(language, ?2) WHERE id = ?1")
    .bind(userId, language)
    .run();

export const turnReminderOff = (d1: D1Database, userId: string) =>
  d1.prepare("UPDATE user SET daily_reminder = 0, reminder_answered = 1, reminders_unseen = 0 WHERE id = ?1").bind(userId).run();

/** `last` pauses the reminder, which the pages then offer again. */
const countReminder = (d1: D1Database, userId: string, last: boolean) =>
  d1
    .prepare(
      `UPDATE user SET reminders_unseen = reminders_unseen + 1${last ? ", daily_reminder = 0, reminder_answered = 0" : ""}
       WHERE id = ?1 AND daily_reminder = 1`,
    )
    .bind(userId)
    .run();

const encoder = new TextEncoder();
const linkKey = (env: Env) =>
  crypto.subtle.importKey("raw", encoder.encode(`reminder:${env.BETTER_AUTH_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

type Wish = "off" | "keep";
// An off link signs the bare id: emails already sent carry it.
const signed = (userId: string, wish: Wish) => encoder.encode(wish === "off" ? userId : `keep:${userId}`);

/** Turns the reminder off, or keeps it coming, without signing in, and does nothing else. */
export async function reminderLink(env: Env, userId: string, wish: Wish): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await linkKey(env), signed(userId, wish));
  const url = new URL("/lembrete", env.BETTER_AUTH_URL);
  const params = { u: userId, k: Buffer.from(signature).toString("base64url"), ...(wish === "keep" && { continuar: "1" }) };
  url.search = new URLSearchParams(params).toString();
  return url.href;
}

/** Who a reminderLink was made for, and what it does. */
export async function readReminderLink(env: Env, params: URLSearchParams): Promise<{ userId: string; wish: Wish } | undefined> {
  const userId = params.get("u") ?? "";
  const wish = params.has("continuar") ? "keep" : "off";
  const signature = Buffer.from(params.get("k") ?? "", "base64url");
  return (await crypto.subtle.verify("HMAC", await linkKey(env), signature, signed(userId, wish))) ? { userId, wish } : undefined;
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

type Recipient = { id: string; email: string; unseen: number };

async function send(env: Env, to: Recipient, language: Language, theme: string) {
  const t = STRINGS[language].reminder;
  const off = await reminderLink(env, to.id, "off");
  const last = to.unseen + 1 >= REMINDERS_BEFORE_PAUSE;
  const keep = last && (await reminderLink(env, to.id, "keep"));
  const site = env.BETTER_AUTH_URL;
  try {
    await env.EMAIL.send({
      from: FROM,
      to: to.email,
      replyTo: CONTACT,
      subject: t.subject(theme),
      text: `${theme}\n\n${t.write}: ${site}\n\n${keep ? `${t.last} ${t.keep}: ${keep}\n\n` : ""}${t.why} ${t.off}: ${off}\n`,
      html:
        `<p style="font-size:22px;font-weight:bold">${escapeHtml(theme)}</p><p><a href="${site}">${t.write}</a></p>` +
        (keep ? `<p>${t.last}</p><p><a href="${escapeHtml(keep)}">${t.keep}</a></p>` : "") +
        `<p style="font-size:13px;color:#666">${t.why} <a href="${escapeHtml(off)}">${t.off}</a></p>`,
      headers: { "List-Unsubscribe": `<${off}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
  } catch (error) {
    const code = (error as { code?: string }).code ?? "unknown";
    // The address bounced or its owner marked us as spam: Cloudflare will not deliver there again.
    if (code === "E_RECIPIENT_SUPPRESSED") await turnReminderOff(env.DB, to.id);
    console.error(JSON.stringify({ event: "reminder_failed", userId: to.id, code }));
    return false;
  }
  // The email is out: a failed count must not stop the ones after it.
  await countReminder(env.DB, to.id, last).catch((error) =>
    console.error(JSON.stringify({ event: "reminder_not_counted", userId: to.id, message: String(error) })),
  );
  return true;
}

/** Sends today's theme to who asked for it and has neither sent a text for it nor given it up. */
export async function sendReminders(env: Env, now: Date): Promise<void> {
  let left = MAX_REMINDERS_PER_DAY;
  for (const language of LANGUAGES) {
    const prompt = await getTodaysPrompt(env.DB, language, now);
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.email, u.reminders_unseen AS unseen FROM user u
       WHERE u.daily_reminder = 1 AND u.email NOT LIKE '%' || ?1 AND coalesce(u.language, ?2) = ?3
         AND NOT EXISTS (SELECT 1 FROM text t WHERE t.user_id = u.id AND t.prompt_id = ?4 AND t.first_sent_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM prompt_waiver w WHERE w.user_id = u.id AND w.prompt_id = ?4)
       ORDER BY random() LIMIT ?5`,
    )
      .bind(NO_ADDRESS, DEFAULT_LANGUAGE, language, prompt.id, left)
      .all<Recipient>();
    left -= results.length;
    let sent = 0;
    for (let i = 0; i < results.length; i += BATCH) {
      const batch = results.slice(i, i + BATCH).map((user) => send(env, user, language, prompt.theme));
      sent += (await Promise.all(batch)).filter(Boolean).length;
    }
    console.log(JSON.stringify({ event: "reminders_sent", language, sent, failed: results.length - sent, capped: left === 0 }));
  }
}
