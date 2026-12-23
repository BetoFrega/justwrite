import { afterAll, beforeAll, beforeEach, expect, test } from "vitest";

import { MAX_VERSIONS } from "~/domain/limits";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { startPlatform } from "~/testing/platform";
import { getText, getUnfinishedText, listMyTexts, saveDraft, sendVersion } from "./texts.server";

let proxy: Awaited<ReturnType<typeof startPlatform>>;
let db: D1Database;

const HOUR = 60 * 60 * 1000;
const T0 = new Date("2026-12-21T12:00:00Z");
const at = (hours: number, ms = 0) => new Date(T0.getTime() + hours * HOUR + ms);
const CHECKS = JSON.stringify([{ kind: "word_range", min: 1, max: 400 }]);
const FREE = JSON.stringify(["Em primeira pessoa.", "No presente.", "Sem diálogo.", "Com um cheiro."]);
const POEM = { title: "Chuva", body: "Choveu a noite inteira." };

async function insertPrompt(theme: string, source: "generated" | "reserve") {
  const result = await db
    .prepare(
      `INSERT INTO prompt (theme, checks, free_constraints, source, status, created_at)
       VALUES (?, ?, ?, ?, 'queued', 0)`,
    )
    .bind(theme, CHECKS, FREE, source)
    .run();
  return result.meta.last_row_id;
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

let today: number;
beforeEach(async () => {
  await db.batch([db.prepare("DELETE FROM text"), db.prepare("DELETE FROM prompt")]);
  today = await insertPrompt("Um guarda-chuva esquecido.", "generated");
  await insertPrompt("Uma carta sem remetente.", "generated");
});

const send = (userId: string, now: Date, draft = POEM, promptId = today) =>
  sendVersion(db, userId, promptId, draft, now);
const versionNumbers = async () =>
  (await db.prepare("SELECT number FROM text_version ORDER BY number").all<{ number: number }>())
    .results.map((r) => r.number);

test("a draft autosaves on today's prompt without a title and spends nothing", async () => {
  const saved = await saveDraft(db, "ana", today, { title: " ", body: "Comecei\r\nassim" }, T0);
  const again = await saveDraft(db, "ana", today, { title: "", body: "Comecei de novo" }, at(1));

  expect(again).toEqual(saved);
  const text = await getText(db, "ana", { promptId: today }, at(1));
  expect(text).toMatchObject({ title: "", body: "Comecei de novo", state: { status: "draft", closesAt: null }, versions: [] });
  expect((await getTodaysPrompt(db, "pt-BR", at(1))).status).toBe("queued");
});

test("a new draft on a queued prompt that isn't today's gets today's; one already started goes on", async () => {
  expect(await saveDraft(db, "ana", today + 1, POEM, T0)).toMatchObject({ mismatch: { id: today } });
  await saveDraft(db, "ana", today, POEM, T0);
  await insertPrompt("Outro tema.", "generated");
  await db.prepare("UPDATE prompt SET source = 'reserve' WHERE id = ?1").bind(today).run();
  expect((await getTodaysPrompt(db, "pt-BR", T0)).id).not.toBe(today);
  expect(await saveDraft(db, "ana", today, { ...POEM, body: "Mais." }, T0)).toMatchObject({ saved: {} });
});

test("a draft keeps invisible characters; the send refuses and marks them", async () => {
  const pasted = { title: "Oi\u200B", body: "Colado." };
  expect(await saveDraft(db, "ana", today, pasted, T0)).toMatchObject({ saved: {} });
  expect(await getText(db, "ana", { promptId: today }, T0)).toMatchObject(pasted);
  expect(await sendVersion(db, "ana", today, pasted, T0)).toEqual({
    error: "forbidden_chars",
    field: "title",
    forbidden: [{ index: 2, codePoint: "U+200B", reason: "invisible" }],
  });
});

test("the first send spends today's prompt, freezes version 1 and opens a 24h window", async () => {
  await saveDraft(db, "ana", today, { title: "", body: "rascunho velho" }, T0);
  const first = await send("ana", at(1));
  const second = await send("ana", at(2), { title: "Chuva", body: "Choveu a noite toda, outra vez." });

  const text = (await getText(db, "ana", { promptId: today }, at(2)))!;
  expect(first).toEqual({ sent: { textId: text.id, number: 1 } });
  expect(second).toEqual({ sent: { textId: text.id, number: 2 } });
  expect(text.prompt).toMatchObject({ id: today, status: "spent", firstSubmissionAt: at(1) });
  expect(text.state).toEqual({ status: "open", firstSentAt: at(1), locksAt: at(25) });
  expect(text.body).toBe("Choveu a noite toda, outra vez.");
  expect(text.versions[0]).toEqual({
    number: 1,
    ...POEM,
    checks: [{ kind: "word_range", passed: true, detail: "o texto tem 4 palavras" }],
    createdAt: at(1),
  });
});

test("a send requires a title", async () => {
  expect(await send("ana", T0, { title: "", body: "Sem título" })).toEqual({
    error: "title_missing",
    field: "title",
    forbidden: [],
  });
  expect(await versionNumbers()).toEqual([]);
});

test("a send against a prompt that is no longer today's returns the new one and writes nothing", async () => {
  await db.prepare("DELETE FROM prompt").run();
  const reserve = await insertPrompt("Reserva.", "reserve");
  const seen = (await getTodaysPrompt(db, "pt-BR", T0)).id;
  const generated = await insertPrompt("Gerado depois.", "generated");

  const result = await send("ana", T0, POEM, seen);

  expect(seen).toBe(reserve);
  expect(result).toMatchObject({ mismatch: { id: generated, status: "queued" } });
  expect(await getText(db, "ana", { promptId: reserve }, T0)).toBeUndefined();
});

test("a double click freezes one version; two tabs sending different texts get distinct numbers", async () => {
  const clicks = await Promise.all([send("ana", T0), send("ana", T0)]);
  expect(clicks).toEqual([clicks[0], clicks[0]]);
  expect(await versionNumbers()).toEqual([1]);

  const other = { title: "Chuva", body: "Outra versão." };
  const tabs = await Promise.all([send("ana", at(1), other), send("ana", at(1), { ...other, body: "E mais." })]);
  expect(tabs.map((r) => ("sent" in r ? r.sent.number : r)).sort()).toEqual([2, 3]);
  expect((await getText(db, "ana", { promptId: today }, at(1)))!.state).toMatchObject({ firstSentAt: T0 });
});

test("the text locks 24h after the first send but stays readable", async () => {
  await send("ana", T0);
  const v2 = { title: "Chuva", body: "Quase no limite." };

  expect(await send("ana", at(24, -1), v2)).toMatchObject({ sent: { number: 2 } });
  const locked = { error: "text_locked" };
  expect(await send("ana", at(24), { ...v2, body: "Tarde demais." })).toEqual(locked);
  expect(await saveDraft(db, "ana", today, v2, at(24))).toEqual(locked);
  const text = (await getText(db, "ana", { promptId: today }, at(24)))!;
  expect(text.state.status).toBe("locked");
  expect(text.versions.map((v) => v.body)).toEqual([POEM.body, "Quase no limite."]);
});

test("a prompt takes first sends for 72h after its first submission; sent texts keep their 24h", async () => {
  await send("bia", T0);
  await saveDraft(db, "ana", today, POEM, at(1));

  expect(await send("ana", at(71))).toMatchObject({ sent: { number: 1 } });
  expect(await send("ana", at(80), { ...POEM, body: "Depois do fechamento." })).toMatchObject({
    sent: { number: 2 },
  });
  await db.prepare("DELETE FROM text WHERE user_id = 'ana'").run();
  const closed = { error: "prompt_closed" };
  expect(await saveDraft(db, "ana", today, POEM, at(72))).toEqual(closed);
  expect(await send("ana", at(72))).toEqual(closed);
});

test(`a text takes at most ${MAX_VERSIONS} versions`, async () => {
  for (let i = 1; i <= MAX_VERSIONS; i++) await send("ana", T0, { title: "Chuva", body: `Versão ${i}.` });

  expect(await send("ana", T0, { title: "Chuva", body: "Mais uma." })).toEqual({
    error: "too_many_versions",
  });
  expect((await versionNumbers()).at(-1)).toBe(MAX_VERSIONS);
});

test("users only ever see and change their own texts", async () => {
  await send("ana", T0);
  const anas = (await getText(db, "ana", { promptId: today }, T0))!;

  expect(await getText(db, "bia", { textId: anas.id }, T0)).toBeUndefined();
  expect(await listMyTexts(db, "bia", T0)).toEqual([]);
  await saveDraft(db, "bia", today, { title: "Meu", body: "Texto da Bia." }, T0);
  await send("bia", T0, { title: "Meu", body: "Texto da Bia." });

  expect(await getText(db, "ana", { textId: anas.id }, T0)).toEqual(anas);
  expect(await listMyTexts(db, "ana", at(30))).toEqual([
    {
      id: anas.id,
      title: "Chuva",
      theme: "Um guarda-chuva esquecido.",
      versionCount: 1,
      roastCount: 0,
      state: { status: "locked", firstSentAt: T0, locksAt: at(24) },
      published: false,
    },
  ]);
});

test("a draft carries its theme's deadline, set by anyone's first send, and closes with it", async () => {
  await saveDraft(db, "ana", today, POEM, T0);
  const states = async (now: Date) => [
    (await getText(db, "ana", { promptId: today }, now))!.state,
    ...(await listMyTexts(db, "ana", now)).map((text) => text.state),
  ];
  const twice = (state: object) => [state, state];

  expect(await states(at(1))).toEqual(twice({ status: "draft", closesAt: null }));
  await send("bia", at(1));
  expect(await states(at(73, -1))).toEqual(twice({ status: "draft", closesAt: at(73) }));
  expect(await states(at(73))).toEqual(twice({ status: "closed", closesAt: at(73) }));
  expect(await saveDraft(db, "ana", today, { ...POEM, body: "Tarde." }, at(73))).toEqual({ error: "prompt_closed" });
});

test("the text of another theme that still takes work is found until its deadline, the soonest first", async () => {
  const [monday, tuesday] = [today, today + 1];
  const unfinished = (now: Date, promptId = tuesday) => getUnfinishedText(db, "ana", promptId, now);
  await send("bia", T0);
  await saveDraft(db, "ana", monday, { title: "", body: "Comecei." }, at(1));

  expect(await unfinished(at(1), monday)).toBeNull();
  expect(await unfinished(at(30))).toMatchObject({ sent: false, title: "", until: at(72) });
  expect(await unfinished(at(72))).toBeNull();
  await send("ana", at(40));
  expect(await unfinished(at(41))).toMatchObject({ sent: true, title: "Chuva", until: at(64) });
  expect(await getUnfinishedText(db, "bia", tuesday, at(23))).toMatchObject({ until: at(24) });
  await send("ana", at(41), POEM, tuesday);
  expect(await unfinished(at(42), 0)).toMatchObject({ until: at(64) });
  expect(await unfinished(at(64))).toBeNull();
});

test("an emptied draft, or one whose theme was given up, is not work to finish", async () => {
  await send("bia", T0);
  await saveDraft(db, "ana", today, { title: "", body: "" }, at(1));
  expect(await getUnfinishedText(db, "ana", 0, at(2))).toBeNull();

  await saveDraft(db, "ana", today, POEM, at(2));
  expect(await getUnfinishedText(db, "ana", 0, at(3))).not.toBeNull();
  await db.prepare("INSERT INTO prompt_waiver (user_id, prompt_id, created_at) VALUES ('ana', ?, 0)").bind(today).run();
  expect(await getUnfinishedText(db, "ana", 0, at(3))).toBeNull();
  await db.prepare("DELETE FROM prompt_waiver").run();
});
