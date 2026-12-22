import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, beforeEach, expect, test, vi } from "vitest";

import { envContext } from "~/context";
import { action, loader as loadTheme } from "~/routes/temas.$id";
import { loader as loadPublicText } from "~/routes/temas.$id.$texto";
import { getPrompt } from "~/prompts/queue.server";
import { startPlatform } from "~/testing/platform";
import { countPublic, getPublicText, getTheme, listPublicThemes, setPublished, waivePrompt } from "./public.server";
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
});

const publish = () => setPublished(db, "ana", anas, true, NOW);
const read = async (userId: string) => (await getTheme(db, userId, theme))!.reading;

test("a text is private until its author publishes it, and again once they take it back", async () => {
  expect(await countPublic(db, theme)).toBe(0);
  expect(await getPublicText(db, theme, anas)).toBeUndefined();

  expect(await publish()).toBe(true);
  expect(await getPublicText(db, theme, anas)).toEqual({ ...POEM, author: "ana" });
  expect(await getPublicText(db, next, anas)).toBeUndefined();

  expect(await setPublished(db, "ana", anas, false, NOW)).toBe(true);
  expect(await getPublicText(db, theme, anas)).toBeUndefined();
});

test("only the author publishes a text, and only once it was sent", async () => {
  expect(await setPublished(db, "bia", anas, true, NOW)).toBe(false);
  const draft = await saveDraft(db, "bia", theme, POEM, NOW);
  expect(await setPublished(db, "bia", "saved" in draft ? draft.saved.textId : 0, true, NOW)).toBe(false);
  expect(await countPublic(db, theme)).toBe(0);
});

test("others read the latest version sent, not the draft after it", async () => {
  await publish();
  await sendVersion(db, "ana", theme, { title: "Chuva 2", body: "Segunda." }, NOW);
  await saveDraft(db, "ana", theme, { title: "Rascunho", body: "Ainda não." }, NOW);

  expect(await getPublicText(db, theme, anas)).toEqual({ title: "Chuva 2", body: "Segunda.", author: "ana" });
});

test("a reader needs their own sent text; a draft is not enough", async () => {
  await publish();
  await saveDraft(db, "bia", theme, POEM, NOW);
  expect(await getTheme(db, "bia", theme)).toMatchObject({ count: 1, reading: null });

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
  // The waiver lands after the send's own check, right before its writes.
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

  const expected = { id: theme, theme: "Um guarda-chuva esquecido.", language: "pt-BR", firstSubmissionAt: NOW, count: 1 };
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
