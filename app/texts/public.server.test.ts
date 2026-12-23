import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { envContext, executionContext } from "~/context";
import { action as reviewAction, loader as loadReports } from "~/routes/denuncias";
import { action, loader as loadTheme } from "~/routes/temas.$id";
import { action as reportAction, loader as loadPublicText } from "~/routes/temas.$id.$texto";
import { REVIEWS_PER_DAY, reviewReported } from "~/moderation/review.server";
import { exportData } from "~/auth/export.server";
import { getPrompt } from "~/prompts/queue.server";
import { startPlatform } from "~/testing/platform";
import { appealTakedown, countPending, countPublic, getPublicText, getTheme, listPublicTexts, listPublicThemes, listReported, moderateText, publicVersion, reportText, setPublished, waivePrompt } from "./public.server";
import { eraseText } from "./erase.server";
import { getText, listMyTexts, saveDraft, sendVersion } from "./texts.server";

const signedIn = vi.hoisted(() => ({ id: "bia" }));
vi.mock("~/auth/auth.server", () => ({ requireUser: async () => signedIn, getUser: async () => signedIn }));

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;
let theme: number;
let next: number;
let anas: number;
const NOW = new Date();
const CHECKS = JSON.stringify([{ kind: "word_range", min: 1, max: 400 }]);
const FREE = JSON.stringify(["Em primeira pessoa.", "No presente.", "Sem diálogo.", "Com um cheiro."]);
const POEM = { title: "Chuva", body: "Choveu a noite inteira." };
const WAIVED = { error: "prompt_waived" };

async function insertPrompt(text: string) {
  const { meta } = await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
       VALUES (?, ?, ?, 'generated', 'queued', 0)`,
    )
    .bind(text, CHECKS, FREE)
    .run();
  return meta.last_row_id;
}

beforeAll(async () => {
  proxy = await startPlatform();
  db = proxy.env.DB;
  for (const id of ["ana", "bia"]) {
    await db
      .prepare(
        `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
         VALUES (?1, ?1, ?1 || '@x.invalid', 0, ?1, 0, 0)`,
      )
      .bind(id)
      .run();
  }
});
afterAll(() => proxy?.dispose());

beforeEach(async () => {
  await db.batch(["prompt_waiver", "text", "prompt"].map((table) => db.prepare(`DELETE FROM ${table}`)));
  theme = await insertPrompt("Um guarda-chuva esquecido.");
  next = await insertPrompt("Uma carta sem remetente.");
  const sent = await sendVersion(db, "ana", theme, POEM, NOW);
  anas = "sent" in sent ? sent.sent.textId : 0;
  await roasted(1);
});

/** Ana's version gets a roast that finds its free constraints met, or the last one not. */
const roasted = (version: number, allMet = true) => {
  const restricoes = [true, true, true, allMet].map((cumprida) => ({ cumprida, motivo: "Sim.", trecho: "" }));
  return db
    .prepare(
      `INSERT INTO roast (text_version_id, model, tier, status, result, created_at)
       SELECT id, 'm', 'free', 'done', ?3, 0 FROM text_version WHERE text_id = ?1 AND number = ?2`,
    )
    .bind(anas, version, JSON.stringify({ restricoes }))
    .run();
};

const publish = () => setPublished(db, "ana", anas, "name", NOW);
const read = async (userId: string) => {
  const { access } = (await getTheme(db, userId, theme))!;
  return access && { access, texts: await listPublicTexts(db, userId, theme) };
};

test("a text is private until its author publishes it, and again once they take it back", async () => {
  expect(await countPublic(db, theme)).toBe(0);
  expect(await getPublicText(db, "bia", theme, anas)).toBeUndefined();

  expect(await publish()).toBe(true);
  expect(await getPublicText(db, "bia", theme, anas)).toEqual({ ...POEM, author: "ana", mine: false });
  expect(await getPublicText(db, "bia", next, anas)).toBeUndefined();

  expect(await setPublished(db, "ana", anas, null, NOW)).toBe(true);
  expect(await getPublicText(db, "bia", theme, anas)).toBeUndefined();
});

test("only the author publishes a text, and only once it was sent", async () => {
  expect(await setPublished(db, "bia", anas, "name", NOW)).toBe(false);
  const draft = await saveDraft(db, "bia", theme, POEM, NOW);
  expect(await setPublished(db, "bia", "saved" in draft ? draft.saved.textId : 0, "name", NOW)).toBe(false);
  expect(await countPublic(db, theme)).toBe(0);
});

test("an anonymous text is read without its author's name; the author still knows it is theirs", async () => {
  await setPublished(db, "ana", anas, "anonymous", NOW);
  await sendVersion(db, "bia", theme, { title: "Meu", body: "Da Bia." }, NOW);

  expect(await getPublicText(db, "bia", theme, anas)).toEqual({ ...POEM, author: null, mine: false });
  expect(await read("bia")).toMatchObject({ texts: [{ id: anas, author: null, mine: false }] });
  expect(await read("ana")).toMatchObject({ texts: [{ id: anas, author: null, mine: true }] });
  expect(await getText(db, "ana", { textId: anas }, NOW)).toMatchObject({ published: "anonymous" });
});

test("only a version that met every constraint can be public", async () => {
  const send = (body: string) => sendVersion(db, "ana", theme, { title: "Chuva", body }, NOW);
  await db.prepare("DELETE FROM roast").run();
  expect(await publicVersion(db, anas)).toBeNull();
  expect(await publish()).toBe(false);
  await roasted(1, false);
  expect(await publish()).toBe(false);

  // All the free constraints met, but over the word limit the code checks.
  await send("palavra ".repeat(401));
  await roasted(2);
  expect(await publish()).toBe(false);

  await send("Agora vai.");
  await roasted(3);
  expect(await publicVersion(db, anas)).toBe(3);
  expect(await publish()).toBe(true);
});

test("others read the latest version that met every constraint, never the draft", async () => {
  await publish();
  await sendVersion(db, "ana", theme, { title: "Chuva 2", body: "Segunda." }, NOW);
  await roasted(2, false);
  expect(await getPublicText(db, "bia", theme, anas)).toMatchObject(POEM);
  await roasted(2);
  await saveDraft(db, "ana", theme, { title: "Rascunho", body: "Ainda não." }, NOW);

  expect(await getPublicText(db, "bia", theme, anas)).toEqual({ title: "Chuva 2", body: "Segunda.", author: "ana", mine: false });
});

test("a reader needs their own sent text; a draft is not enough", async () => {
  await publish();
  await saveDraft(db, "bia", theme, POEM, NOW);
  expect(await getTheme(db, "bia", theme)).toMatchObject({ access: null });

  await sendVersion(db, "bia", theme, { title: "Meu", body: "Da Bia." }, NOW);
  expect(await read("bia")).toEqual({
    access: "sent",
    texts: [{ id: anas, title: "Chuva", author: "ana", mine: false }],
  });
  // Who wrote first keeps the usual 24h for new versions.
  expect(await sendVersion(db, "bia", theme, { title: "Meu", body: "Outra." }, NOW)).toMatchObject({ sent: { number: 2 } });
});

test("who gives the theme up reads it and can no longer write for it", async () => {
  await publish();
  await saveDraft(db, "bia", theme, { title: "Meu", body: "Começo." }, NOW);
  await waivePrompt(db, "bia", theme, NOW);

  expect(await read("bia")).toMatchObject({ access: "waived", texts: [{ id: anas }] });
  expect(await saveDraft(db, "bia", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await sendVersion(db, "bia", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await getText(db, "bia", { promptId: theme }, NOW)).toMatchObject({
    body: "Começo.",
    state: { status: "waived" },
    versions: [],
  });
  expect(await listMyTexts(db, "bia", NOW)).toMatchObject([{ state: { status: "waived" } }]);
});

test("who gave up without a draft can't start one", async () => {
  await publish();
  await waivePrompt(db, "bia", theme, NOW);

  expect(await saveDraft(db, "bia", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await sendVersion(db, "bia", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await listMyTexts(db, "bia", NOW)).toEqual([]);
});

test("a send and a waiver at the same time never both count", async () => {
  await publish();
  await saveDraft(db, "bia", theme, { title: "Meu", body: "Começo." }, NOW);
  // The waiver lands right before the send's writes.
  const racing = {
    prepare: (query: string) => db.prepare(query),
    batch: async (statements: D1PreparedStatement[]) => {
      await waivePrompt(db, "bia", theme, NOW);
      return db.batch(statements);
    },
  } as D1Database;

  expect(await sendVersion(racing, "bia", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await getText(db, "bia", { promptId: theme }, NOW)).toMatchObject({ body: "Começo.", state: { status: "waived" }, versions: [] });
});

test("giving up does nothing without a public text, or after sending", async () => {
  await waivePrompt(db, "bia", theme, NOW);
  expect(await read("bia")).toBeNull();

  await publish();
  await sendVersion(db, "bia", theme, POEM, NOW);
  await waivePrompt(db, "bia", theme, NOW);
  expect(await read("bia")).toMatchObject({ access: "sent" });
});

test("the list of themes says how many public texts each has and what the reader may do", async () => {
  expect(await listPublicThemes(db, "bia", "pt-BR")).toEqual([]);
  await publish();

  const expected = { id: theme, theme: "Um guarda-chuva esquecido.", firstSubmissionAt: NOW, count: 1 };
  expect(await listPublicThemes(db, "bia", "pt-BR")).toEqual([{ ...expected, access: null }]);
  expect(await listPublicThemes(db, "ana", "pt-BR")).toEqual([{ ...expected, access: "sent" }]);
  expect(await listPublicThemes(db, "bia", "en")).toEqual([]);
});

test("a queued prompt stays a secret", async () => {
  expect(await getPrompt(db, next)).toMatchObject({ status: "queued" });
  expect(await getTheme(db, "bia", next)).toBeUndefined();
});

test("the pages show no title, author or body before the reader chooses", async () => {
  await publish();
  const context = new RouterContextProvider();
  context.set(envContext, proxy.env);
  const origin = new URL(proxy.env.BETTER_AUTH_URL).origin;
  const args = (from?: string) => {
    const init = from && { method: "POST", body: new URLSearchParams({ intent: "abrir-mao" }), headers: { Origin: from } };
    const request = new Request("https://x/", init || {});
    return { request, context, params: { id: String(theme), texto: String(anas) } } as never;
  };
  const thrown = (error: unknown) => error;

  expect(await loadTheme(args())).toMatchObject({ count: 1, reading: null, writeAt: "/" });
  const away = (await loadPublicText(args()).catch(thrown)) as Response;
  expect(away.headers.get("Location")).toBe(`/temas/${theme}`);

  expect(await action(args("https://evil.example")).catch(thrown)).toMatchObject({ init: { status: 403 } });
  expect(await read("bia")).toBeNull();

  await action(args(origin)).catch(thrown);
  expect(await loadPublicText(args())).toMatchObject({ text: { ...POEM, author: "ana" } });
});

const report = (reason = "Ofensivo.", userId = "bia") => reportText(db, userId, { promptId: theme, textId: anas }, reason, NOW);
/** The AI review, with a model that gives this answer. */
const review = (answer: object | Error, version = 1) => {
  const run = vi.fn(async (_request: { user: string }) => {
    if (answer instanceof Error) throw answer;
    return JSON.stringify(answer);
  });
  return reviewReported(db, run, { textId: anas, version }, NOW).then(() => run);
};
const ABUSE = { verdict: "abuse", category: "threat", quote: "Choveu a noite" };

test("a reported text stays up, on the owner's list, until the owner decides", async () => {
  await publish();
  expect(await report()).toBe(1);

  expect(await countPublic(db, theme)).toBe(1);
  expect(await countPending(db)).toBe(1);
  expect(await listReported(db)).toEqual([
    {
      id: anas,
      theme: "Um guarda-chuva esquecido.",
      language: "pt-BR",
      ...POEM,
      version: 1,
      moderation: "pending",
      appeal: null,
      reports: [{ version: 1, reason: "Ofensivo.", createdAt: NOW }],
    },
  ]);
  await moderateText(db, anas, "remove");
  expect(await countPublic(db, theme)).toBe(0);
  expect(await countPending(db)).toBe(0);
  expect(await listMyTexts(db, "ana", NOW)).toMatchObject([{ published: false }]);
  // Taking it back and publishing again is no way around the decision.
  await setPublished(db, "ana", anas, null, NOW);
  await publish();
  expect(await countPublic(db, theme)).toBe(0);
});

test("the AI hides clear abuse, and the owner can put it back", async () => {
  await publish();
  await report("Motivo secreto.");
  const run = await review(ABUSE);

  expect(run.mock.calls[0][0].user).toContain(POEM.body);
  expect(run.mock.calls[0][0].user).not.toContain("Motivo secreto.");
  expect(await countPublic(db, theme)).toBe(0);
  expect(await getText(db, "ana", { textId: anas }, NOW)).toMatchObject({ moderation: "hidden" });
  expect(await countPending(db)).toBe(1);
  expect(await listReported(db)).toMatchObject([{ moderation: "hidden", review: ABUSE }]);

  await moderateText(db, anas, { keep: 1 });
  expect(await countPublic(db, theme)).toBe(1);
});

test("the author asks once for a takedown to be reviewed, and only the owner decides", async () => {
  await publish();
  expect(await appealTakedown(db, "ana", anas, "Cedo demais.")).toBe(false);
  await report();
  await moderateText(db, anas, "remove");
  expect(await countPending(db)).toBe(0);

  expect(await appealTakedown(db, "bia", anas, "Não é meu.")).toBe(false);
  expect(await appealTakedown(db, "ana", anas, "É só chuva.")).toBe(true);
  expect(await countPublic(db, theme)).toBe(0);
  expect(await countPending(db)).toBe(1);
  expect(await listReported(db)).toMatchObject([{ moderation: "hidden", appeal: "É só chuva." }]);

  await moderateText(db, anas, "remove");
  expect(await appealTakedown(db, "ana", anas, "De novo.")).toBe(false);
  await moderateText(db, anas, { keep: 1 });
  expect(await countPublic(db, theme)).toBe(1);
  expect(await getText(db, "ana", { textId: anas }, NOW)).toMatchObject({ moderation: null, appealed: false });
});

test.each([
  ["it is unsure", { ...ABUSE, verdict: "unclear" }],
  ["it finds nothing", { verdict: "fine", category: "none", quote: "" }],
  ["its quote is not in the text", { ...ABUSE, quote: "Vou te achar." }],
  ["its answer is malformed", { verdict: "apague" }],
  ["the call fails", new Error("fora do ar")],
])("the text stays up for the owner when %s", async (_, answer) => {
  await publish();
  await report();
  await review(answer);

  expect(await countPublic(db, theme)).toBe(1);
  expect(await countPending(db)).toBe(1);
});

test("the AI reads a version once, under the daily cap, and never after the owner decided", async () => {
  await publish();
  await report();
  expect(await review({ verdict: "fine", category: "none", quote: "" })).toHaveBeenCalledTimes(1);
  expect(await review(ABUSE)).not.toHaveBeenCalled();

  await db.prepare("DELETE FROM text_review").run();
  await moderateText(db, anas, { keep: 1 });
  expect(await review(ABUSE)).not.toHaveBeenCalled();

  await db.prepare("UPDATE text SET moderation = 'pending', kept_version = NULL").run();
  for (let version = 101; version <= 100 + REVIEWS_PER_DAY; version++) {
    await db.prepare("INSERT INTO text_review (text_id, version, created_at) VALUES (?1, ?2, ?3)").bind(anas, version, NOW.getTime()).run();
  }
  expect(await review(ABUSE)).not.toHaveBeenCalled();
});

test("a version the owner kept leaves the list for good; a new version can come back to it", async () => {
  await publish();
  await report();
  await moderateText(db, anas, { keep: 1 });
  await report("De novo.");
  expect(await countPending(db)).toBe(0);

  await sendVersion(db, "ana", theme, { title: "Chuva", body: "Trocado." }, NOW);
  await roasted(2);
  expect(await report("Agora sim.")).toBe(2);
  expect(await listReported(db)).toMatchObject([{ version: 2, reports: [{}, {}] }]);
});

test("nobody reports their own text, a private one, or one of another theme", async () => {
  expect(await report()).toBeUndefined();
  await publish();
  expect(await report("Meu.", "ana")).toBeUndefined();
  expect(await reportText(db, "bia", { promptId: next, textId: anas }, "Outro tema.", NOW)).toBeUndefined();
  expect(await countPending(db)).toBe(0);
});

test("only a reader with access reports, and only the owner opens and decides the reports", async () => {
  await publish();
  const context = new RouterContextProvider();
  const answer = { content: [{ type: "text", text: JSON.stringify(ABUSE) }], stop_reason: "end_turn", usage: {} };
  const AI = { gateway: () => ({ run: async () => Response.json(answer) }) };
  context.set(envContext, { ...proxy.env, AI, OWNER_GITHUB_ID: "42" } as unknown as Env);
  const background: Promise<unknown>[] = [];
  context.set(executionContext, { waitUntil: (p: Promise<unknown>) => background.push(p) } as never);
  const Origin = new URL(proxy.env.BETTER_AUTH_URL).origin;
  const args = (fields?: Record<string, string>) =>
    ({
      request: new Request("https://x/", fields && { method: "POST", body: new URLSearchParams(fields), headers: { Origin } }),
      context,
      params: { id: String(theme), texto: String(anas) },
    }) as never;
  const status = (thrown: { init: ResponseInit }) => thrown.init.status;
  const complaint = { intent: "denunciar", motivo: "Ofensivo." };

  expect(await reportAction(args(complaint)).catch(status)).toBe(404);
  await waivePrompt(db, "bia", theme, NOW);
  expect(await reportAction(args({ ...complaint, motivo: "  " }))).toEqual({ error: "no_report_reason" });
  expect(await reportAction(args({ ...complaint, motivo: "a".repeat(501) }))).toEqual({ error: "reason_too_long" });
  const sent = (await reportAction(args(complaint)).catch((thrown) => thrown)) as Response;
  expect(sent.headers.get("Location")).toBe(`/temas/${theme}?denunciado=1`);

  await Promise.all(background);
  expect(await countPublic(db, theme)).toBe(0);

  const keep = { intent: "devolver", texto: String(anas), versao: "1" };
  expect(await loadReports(args()).catch(status)).toBe(404);
  expect(await reviewAction(args(keep)).catch(status)).toBe(404);
  await db
    .prepare(
      `INSERT INTO account (id, account_id, provider_id, user_id, created_at, updated_at)
       VALUES ('gh', '42', 'github', 'bia', 0, 0)`,
    )
    .run();
  expect(await loadReports(args())).toMatchObject({ texts: [{ id: anas }] });
  await reviewAction(args(keep));
  expect(await countPublic(db, theme)).toBe(1);
});

test("erasing a sent text removes all that was written, keeps the quotas and closes the theme", async () => {
  await publish();
  await report("Motivo.");
  await review(ABUSE);
  const other = await sendVersion(db, "bia", theme, { title: "Sol", body: "Fez sol." }, NOW);
  expect(await eraseText(db, "bia", anas, NOW)).toBe(false);
  const roasts = () => db.prepare("SELECT count(*) AS n FROM roast").first("n");
  const before = await roasts();

  expect(await eraseText(db, "ana", anas, NOW)).toBe(true);

  expect(await roasts()).toBe(before);
  const left = await Promise.all(
    ["text", "text_version", "roast", "text_report", "text_review"].map((table) => db.prepare(`SELECT * FROM ${table}`).all()),
  );
  const stored = JSON.stringify(left.map((r) => r.results));
  for (const written of ["Chuva", "Choveu", "Motivo.", "cumprida", "abuse"]) expect(stored).not.toContain(written);
  expect(stored).toContain("Fez sol.");
  expect(other).toHaveProperty("sent");
  expect(await getText(db, "ana", { textId: anas }, NOW)).toBeUndefined();
  expect(await listMyTexts(db, "ana", NOW)).toEqual([]);
  expect(await countPublic(db, theme)).toBe(0);
  expect(await countPending(db)).toBe(0);
  expect(await setPublished(db, "ana", anas, "name", NOW)).toBe(false);
  expect(await sendVersion(db, "ana", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await saveDraft(db, "ana", theme, POEM, NOW)).toEqual(WAIVED);
  expect(await eraseText(db, "ana", anas, NOW)).toBe(false);
});

test("a draft never sent goes whole, and the theme stays open", async () => {
  await saveDraft(db, "bia", theme, POEM, NOW);
  const draft = await getText(db, "bia", { promptId: theme }, NOW);
  expect(await eraseText(db, "bia", draft!.id, NOW)).toBe(true);
  expect(await sendVersion(db, "bia", theme, POEM, NOW)).toHaveProperty("sent");
});

test("the download holds the user's own writing and no one else's", async () => {
  await publish();
  await report("Só da bia.");
  const anasFile = await exportData(db, "ana");
  expect(anasFile).toMatchObject({
    account: { name: "ana" },
    texts: [{ title: "Chuva", publishedAs: "name" }],
    versions: [{ body: POEM.body, checks: [{ passed: true }] }],
    reportsSent: [],
  });
  expect(anasFile.roasts[0].result).toHaveProperty("restricoes");
  expect(JSON.stringify(anasFile)).not.toContain("Só da bia.");
  expect(await exportData(db, "bia")).toMatchObject({ texts: [], reportsSent: [{ textId: anas, reason: "Só da bia." }] });
});
