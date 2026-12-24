import { RouterContextProvider } from "react-router";
import { afterAll, afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { envContext } from "~/context";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { action as answer } from "~/routes/conta.lembrete";
import * as offPage from "~/routes/lembrete";
import { startPlatform } from "~/testing/platform";
import { mailSettings, MAX_REMINDERS_PER_DAY, reminderLink, sendReminders, turnReminderOff, turnReminderOn } from "./reminder.server";
import { REMINDERS_BEFORE_PAUSE } from "./pause";

vi.mock("~/auth/auth.server", async (original) => ({
  ...(await original<typeof import("~/auth/auth.server")>()),
  requireUser: async () => ({ id: "ana", language: null }),
}));

type Mail = { to: string; subject: string; text: string; html: string; headers: Record<string, string> };

const NOW = new Date("2026-12-24T11:00:00Z");
let proxy: Awaited<ReturnType<typeof startPlatform>>;
let env: Env;
const send = vi.fn(async (_mail: Mail) => ({ messageId: "1" }));

beforeAll(async () => {
  proxy = await startPlatform();
  env = {
    ...proxy.env,
    BETTER_AUTH_SECRET: "s".repeat(32),
    EMAIL: { send } as unknown as SendEmail,
  };
});
beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(async () => {
  vi.restoreAllMocks();
  send.mockReset();
  await env.DB.prepare("DELETE FROM user").run();
});
afterAll(() => proxy?.dispose());

async function signUp(id: string, email = `${id}@x.com`) {
  await env.DB.prepare(
    `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at) VALUES (?1, ?1, ?2, 0, '', 1, 1)`,
  )
    .bind(id, email)
    .run();
}
const recipients = () => send.mock.calls.map(([mail]) => mail.to).sort();
const reminderOf = async (id: string) => (await mailSettings(env.DB, id, NOW)).reminder;

test("only who turned it on, has an address and has not dealt with today's theme gets it, in their language", async () => {
  const pt = await getTodaysPrompt(env.DB, "pt-BR", NOW);
  const en = await getTodaysPrompt(env.DB, "en", NOW);
  for (const id of ["ana", "bob", "enviou", "rascunho", "abriu-mao", "desligado"]) await signUp(id);
  await signUp("sem-endereco", "github-1@justwrite.invalid");
  for (const id of ["ana", "enviou", "rascunho", "abriu-mao", "sem-endereco"]) await turnReminderOn(env.DB, id, "pt-BR");
  await turnReminderOn(env.DB, "bob", "en");
  const text = "INSERT INTO text (user_id, prompt_id, title, body, updated_at, first_sent_at, locks_at) VALUES (?1, ?2, '', '', 1, ?3, ?3)";
  await env.DB.prepare(text).bind("enviou", pt.id, 1).run();
  await env.DB.prepare(text).bind("rascunho", pt.id, null).run();
  await env.DB.prepare("INSERT INTO prompt_waiver (user_id, prompt_id, created_at) VALUES ('abriu-mao', ?, 1)").bind(pt.id).run();

  await sendReminders(env, NOW);

  expect(recipients()).toEqual(["ana@x.com", "bob@x.com", "rascunho@x.com"]);
  const mailTo = (to: string) => send.mock.calls.find(([mail]) => mail.to === to)![0];
  expect(mailTo("ana@x.com").subject).toBe(`Tema de hoje: ${pt.theme}`);
  expect(mailTo("bob@x.com").subject).toBe(`Today’s theme: ${en.theme}`);
  expect(mailTo("ana@x.com").headers).toEqual({
    "List-Unsubscribe": `<${await reminderLink(env, "ana", "off")}>`,
    "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
  });
});

test("an address Cloudflare refuses for good turns the reminder off; another failure keeps it", async () => {
  for (const id of ["devolvido", "azar", "ok"]) {
    await signUp(id);
    await turnReminderOn(env.DB, id, "en");
  }
  send.mockImplementation(async ({ to }) => {
    if (to === "ok@x.com") return { messageId: "1" };
    throw Object.assign(new Error("no"), { code: to === "azar@x.com" ? "E_INTERNAL_SERVER_ERROR" : "E_RECIPIENT_SUPPRESSED" });
  });
  await sendReminders(env, NOW);
  expect(recipients()).toHaveLength(3);
  expect([await reminderOf("devolvido"), await reminderOf("azar"), await reminderOf("ok")]).toEqual([false, true, true]);
});

test("a reminder that cannot be counted is logged, and everyone else still gets theirs", async () => {
  const ids = Array.from({ length: 12 }, (_, i) => `p${i}`);
  for (const id of [...ids, "en"]) {
    await signUp(id);
    await turnReminderOn(env.DB, id, id === "en" ? "en" : "pt-BR");
  }
  await env.DB.prepare(
    "CREATE TRIGGER broken BEFORE UPDATE OF reminders_unseen ON user WHEN old.id = 'p0' BEGIN SELECT raise(ABORT, 'broken'); END",
  ).run();
  await sendReminders(env, NOW).finally(() => env.DB.prepare("DROP TRIGGER broken").run());
  expect(send).toHaveBeenCalledTimes(13);
  const { results } = await env.DB.prepare("SELECT id FROM user WHERE reminders_unseen = 0").all();
  expect(results).toEqual([{ id: "p0" }]);
  expect(vi.mocked(console.error).mock.calls.map(([line]) => JSON.parse(line))).toMatchObject([{ event: "reminder_not_counted", userId: "p0" }]);
});

test("a day never sends more than the cap", async () => {
  await env.DB.prepare(
    `WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i <= ?1)
     INSERT INTO user (id, name, email, email_verified, github_login, language, daily_reminder, created_at, updated_at)
     SELECT 'u' || i, '', 'u' || i || '@x.com', 0, '', iif(i % 2, 'en', 'pt-BR'), 1, 1, 1 FROM n`,
  )
    .bind(MAX_REMINDERS_PER_DAY)
    .run();
  await sendReminders(env, NOW);
  expect(send).toHaveBeenCalledTimes(MAX_REMINDERS_PER_DAY);
  // One local database write per reminder: about 3 s on CI, too close to the default limit of 5.
}, 20_000);

test("the link in the email turns the reminder off only when posted, and only for who it was made for", async () => {
  for (const id of ["ana", "bia"]) {
    await signUp(id);
    await turnReminderOn(env.DB, id, "pt-BR");
  }
  const context = new RouterContextProvider();
  context.set(envContext, env);
  const args = (url: string, method = "GET") =>
    ({ request: new Request(url, { method }), context, params: {} }) as unknown as Parameters<typeof offPage.action>[0];
  const link = await reminderLink(env, "ana", "off");

  await offPage.loader(args(link));
  expect(await reminderOf("ana")).toBe(true);
  const forged = link.replace("u=ana", "u=bia");
  await expect(offPage.action(args(forged, "POST"))).rejects.toMatchObject({ init: { status: 404 } });
  await expect(offPage.loader(args("https://justwrite.frega.dev/lembrete"))).rejects.toMatchObject({ init: { status: 404 } });

  await offPage.action(args(link, "POST"));
  expect([await reminderOf("ana"), await reminderOf("bia")]).toEqual([false, true]);
});

test("the reminder pauses after enough of them without a visit, and the last one offers to keep it", async () => {
  const context = new RouterContextProvider();
  context.set(envContext, env);
  const open = (url: string, method: string) =>
    offPage.action({ request: new Request(url, { method }), context, params: {} } as unknown as Parameters<typeof offPage.action>[0]);
  const unseen = (n: number) => env.DB.prepare("UPDATE user SET reminders_unseen = ?1 WHERE id = 'ana'").bind(n).run();
  const settings = async () => {
    const { reminder, answered, paused } = await mailSettings(env.DB, "ana", NOW);
    return { reminder, answered, paused };
  };
  await signUp("ana");
  await turnReminderOn(env.DB, "ana", "pt-BR");
  const keep = await reminderLink(env, "ana", "keep");

  for (let i = 1; i < REMINDERS_BEFORE_PAUSE; i++) await sendReminders(env, NOW);
  expect(send.mock.calls.some(([mail]) => mail.text.includes(keep))).toBe(false);
  // A failed one does not count.
  send.mockRejectedValueOnce(new Error("no"));
  await sendReminders(env, NOW);
  expect(await settings()).toEqual({ reminder: true, answered: true, paused: false });

  await sendReminders(env, NOW);
  expect(send.mock.lastCall![0].text).toContain(keep);
  expect(await settings()).toEqual({ reminder: false, answered: false, paused: true });
  send.mockClear();
  await sendReminders(env, NOW);
  expect(send).not.toHaveBeenCalled();

  // An off link cannot be made to turn it on.
  const off = await reminderLink(env, "ana", "off");
  await expect(open(`${off}&continuar=1`, "POST")).rejects.toMatchObject({ init: { status: 404 } });
  await open(keep, "POST");
  expect(await settings()).toEqual({ reminder: true, answered: true, paused: false });
  await sendReminders(env, NOW);
  expect(send.mock.lastCall![0].text).not.toContain(keep);

  // A no after a pause is a no: nothing is offered again.
  await unseen(REMINDERS_BEFORE_PAUSE - 1);
  await sendReminders(env, NOW);
  await turnReminderOff(env.DB, "ana");
  expect(await settings()).toEqual({ reminder: false, answered: true, paused: false });
});

test("a yes or a no is an answer, and only our own pages can give it", async () => {
  await signUp("ana");
  const context = new RouterContextProvider();
  context.set(envContext, env);
  const say = (quer: string, Origin: string = env.BETTER_AUTH_URL) =>
    answer({
      request: new Request("https://x/conta/lembrete", { method: "POST", body: new URLSearchParams({ quer }), headers: { Origin } }),
      context,
      params: {},
    } as unknown as Parameters<typeof answer>[0]);
  const settings = async () => {
    const { reminder, answered } = await mailSettings(env.DB, "ana", NOW);
    return { reminder, answered };
  };
  await expect(say("sim", "https://evil.example")).rejects.toMatchObject({ init: { status: 403 } });
  await expect(say("talvez")).rejects.toMatchObject({ init: { status: 400 } });
  expect(await settings()).toEqual({ reminder: false, answered: false });
  await say("nao");
  expect(await settings()).toEqual({ reminder: false, answered: true });
  await say("sim");
  expect(await settings()).toEqual({ reminder: true, answered: true });
  // Without an address, a yes is asked again until one is confirmed.
  await env.DB.prepare("UPDATE user SET email = 'google-1@justwrite.invalid'").run();
  expect(await settings()).toEqual({ reminder: true, answered: false });
});

test("who signed up before the site kept addresses is told so until any answer to the reminder, or the last day", async () => {
  await signUp("ana");
  const news = async (now = NOW) => (await mailSettings(env.DB, "ana", now)).news;
  expect(await news()).toBe(true);
  expect(await news(new Date("2027-01-26T03:00:00Z"))).toBe(false);

  await turnReminderOff(env.DB, "ana");
  expect(await news()).toBe(false);

  // A pause takes the answer back, but they were told.
  await turnReminderOn(env.DB, "ana", "pt-BR");
  for (let i = 0; i < REMINDERS_BEFORE_PAUSE; i++) await sendReminders(env, NOW);
  expect((await mailSettings(env.DB, "ana", NOW)).paused).toBe(true);
  expect(await news()).toBe(false);

  await env.DB.prepare("UPDATE user SET reminders_unseen = 0, created_at = ?").bind(Date.parse("2026-12-26T00:00:00-03:00")).run();
  expect(await news()).toBe(false);
});
