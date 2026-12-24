import type { Provider } from "~/auth/connect.server";
import { NO_ADDRESS } from "~/auth/email.server";
import { DEFAULT_LANGUAGE, type Language, LANGUAGES } from "~/domain/language";
import { EMAIL as CONTACT } from "~/legal/contact";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { STRINGS } from "~/ui/strings";

/** Across all users: bounds what the owner pays (3,000 emails a month are free, then US$ 0.35 per 1,000). */
export const MAX_REMINDERS_PER_DAY = 300;
const BATCH = 10;
const FROM = { email: "lembrete@justwrite.frega.dev", name: "justwrite" };

/**
 * Where the site can write to the user, if anywhere, whether they want the daily reminder, and whether
 * that is settled: a yes with no address yet is not. `provider` is a sign-in of theirs, which can confirm a missing address.
 */
export async function mailSettings(d1: D1Database, userId: string) {
  const row = await d1
    .prepare(
      `SELECT email, daily_reminder AS reminder, daily_reminder OR reminder_answered AS answered,
         (SELECT min(provider_id) FROM account WHERE user_id = ?1) AS provider
       FROM user WHERE id = ?1`,
    )
    .bind(userId)
    .first<{ email: string; reminder: number; answered: number; provider: Provider | null }>();
  const address = row && !row.email.endsWith(NO_ADDRESS) ? row.email : null;
  const reminder = row?.reminder === 1;
  return { address, provider: row?.provider ?? "github", reminder, answered: row?.answered === 1 && (!reminder || address !== null) };
}
export type MailSettings = Awaited<ReturnType<typeof mailSettings>>;

/** `language` is the page's: the reminder comes in it when the user never picked one. */
export const turnReminderOn = (d1: D1Database, userId: string, language: Language) =>
  d1.prepare("UPDATE user SET daily_reminder = 1, reminder_answered = 1, language = coalesce(language, ?2) WHERE id = ?1").bind(userId, language).run();

export const turnReminderOff = (d1: D1Database, userId: string) =>
  d1.prepare("UPDATE user SET daily_reminder = 0, reminder_answered = 1 WHERE id = ?1").bind(userId).run();

const encoder = new TextEncoder();
const linkKey = (env: Env) =>
  crypto.subtle.importKey("raw", encoder.encode(`reminder:${env.BETTER_AUTH_SECRET}`), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
    "verify",
  ]);

/** Turns the reminder off without signing in, and does nothing else. */
export async function offLink(env: Env, userId: string): Promise<string> {
  const signature = await crypto.subtle.sign("HMAC", await linkKey(env), encoder.encode(userId));
  const url = new URL("/lembrete", env.BETTER_AUTH_URL);
  url.search = new URLSearchParams({ u: userId, k: Buffer.from(signature).toString("base64url") }).toString();
  return url.href;
}

/** The user an offLink was made for. */
export async function offLinkUser(env: Env, params: URLSearchParams): Promise<string | undefined> {
  const user = params.get("u") ?? "";
  const signature = Buffer.from(params.get("k") ?? "", "base64url");
  return (await crypto.subtle.verify("HMAC", await linkKey(env), signature, encoder.encode(user))) ? user : undefined;
}

const escapeHtml = (text: string) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

async function send(env: Env, to: { id: string; email: string }, language: Language, theme: string) {
  const t = STRINGS[language].reminder;
  const off = await offLink(env, to.id);
  const site = env.BETTER_AUTH_URL;
  try {
    await env.EMAIL.send({
      from: FROM,
      to: to.email,
      replyTo: CONTACT,
      subject: t.subject(theme),
      text: `${theme}\n\n${t.write}: ${site}\n\n${t.why} ${t.off}: ${off}\n`,
      html:
        `<p style="font-size:22px;font-weight:bold">${escapeHtml(theme)}</p><p><a href="${site}">${t.write}</a></p>` +
        `<p style="font-size:13px;color:#666">${t.why} <a href="${escapeHtml(off)}">${t.off}</a></p>`,
      headers: { "List-Unsubscribe": `<${off}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" },
    });
    return true;
  } catch (error) {
    const code = (error as { code?: string }).code ?? "unknown";
    // The address bounced or its owner marked us as spam: Cloudflare will not deliver there again.
    if (code === "E_RECIPIENT_SUPPRESSED") await turnReminderOff(env.DB, to.id);
    console.error(JSON.stringify({ event: "reminder_failed", userId: to.id, code }));
    return false;
  }
}

/** Sends today's theme to who asked for it and has neither sent a text for it nor given it up. */
export async function sendReminders(env: Env, now: Date): Promise<void> {
  let left = MAX_REMINDERS_PER_DAY;
  for (const language of LANGUAGES) {
    const prompt = await getTodaysPrompt(env.DB, language, now);
    const { results } = await env.DB.prepare(
      `SELECT u.id, u.email FROM user u
       WHERE u.daily_reminder = 1 AND u.email NOT LIKE '%' || ?1 AND coalesce(u.language, ?2) = ?3
         AND NOT EXISTS (SELECT 1 FROM text t WHERE t.user_id = u.id AND t.prompt_id = ?4 AND t.first_sent_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM prompt_waiver w WHERE w.user_id = u.id AND w.prompt_id = ?4)
       ORDER BY random() LIMIT ?5`,
    )
      .bind(NO_ADDRESS, DEFAULT_LANGUAGE, language, prompt.id, left)
      .all<{ id: string; email: string }>();
    left -= results.length;
    let sent = 0;
    for (let i = 0; i < results.length; i += BATCH) {
      const batch = results.slice(i, i + BATCH).map((user) => send(env, user, language, prompt.theme));
      sent += (await Promise.all(batch)).filter(Boolean).length;
    }
    console.log(JSON.stringify({ event: "reminders_sent", language, sent, failed: results.length - sent, capped: left === 0 }));
  }
}
