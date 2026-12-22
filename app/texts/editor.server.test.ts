import { RouterContextProvider } from "react-router";
import { afterAll, beforeAll, expect, test, vi } from "vitest";

import { envContext, executionContext } from "~/context";
import { startPlatform } from "~/testing/platform";
import { editorAction, parseEditorForm, readForm, requireSameOrigin } from "./editor.server";

vi.mock("~/auth/auth.server", () => ({
  getUser: async (request: Request) =>
    request.headers.get("Cookie") === "nobody" ? null : { id: "ana", name: "Ana", githubLogin: "ana" },
}));

const ORIGIN = "https://justwrite.frega.dev";
const FIELDS = { intent: "salvar", promptId: "7", title: "Chuva", body: "Choveu." };

function post(fields: Record<string, string | Blob> = FIELDS, origin: string | null = ORIGIN) {
  const form = new FormData();
  for (const [name, value] of Object.entries(fields)) form.append(name, value);
  const headers: Record<string, string> = origin === null ? {} : { Origin: origin };
  return new Request(`${ORIGIN}/?index`, { method: "POST", headers, body: form });
}

const readEditorForm = async (request: Request) => parseEditorForm(await readForm(request));

/** The HTTP status a refusal throws (react-router `data`), or "ok" when nothing is thrown. */
async function statusOf(run: () => unknown) {
  try {
    await run();
    return "ok";
  } catch (thrown) {
    return (thrown as { init: ResponseInit }).init.status;
  }
}

test("mutations need our exact Origin: SameSite=Lax cookies still ride on sibling-site POSTs", async () => {
  const env = { BETTER_AUTH_URL: `${ORIGIN}/` } as unknown as Env;
  const statuses = await Promise.all(
    [ORIGIN, "https://outro.frega.dev", "null", null].map((origin) =>
      statusOf(() => requireSameOrigin(post(FIELDS, origin), env)),
    ),
  );
  expect(statuses).toEqual(["ok", 403, 403, 403]);
});

test("the form is refused past 100 KB, before parsing", async () => {
  const big = { ...FIELDS, body: "a".repeat(100_000) };
  expect(await statusOf(() => readEditorForm(post(big)))).toBe(413);
});

test("the form must hold exactly the editor's fields, once each, as strings", async () => {
  const { body: _omitted, ...missing } = FIELDS;
  const malformed = [
    missing,
    { ...FIELDS, extra: "x" },
    { ...FIELDS, body: new Blob(["arquivo"]) },
    { ...FIELDS, intent: "apagar" },
    { ...FIELDS, promptId: "07" },
    { ...FIELDS, promptId: "12345678901" },
  ];
  for (const fields of malformed) expect(await statusOf(() => readEditorForm(post(fields)))).toBe(400);
  const doubled = new FormData();
  for (const [name, value] of [...Object.entries(FIELDS), ["title", "Outro"]]) doubled.append(name, value);
  const duplicate = new Request(ORIGIN, { method: "POST", headers: { Origin: ORIGIN }, body: doubled });
  expect(await statusOf(() => readEditorForm(duplicate))).toBe(400);
  const json = new Request(ORIGIN, { method: "POST", body: JSON.stringify(FIELDS) });
  expect(await statusOf(() => readEditorForm(json))).toBe(400);

  expect(await readEditorForm(post({ ...FIELDS, title: " Chuva\u200B " }))).toEqual({
    intent: "salvar",
    promptId: 7,
    draft: { title: " Chuva\u200B ", body: "Choveu." },
  });
});

let proxy: Awaited<ReturnType<typeof startPlatform>>;
beforeAll(async () => {
  proxy = await startPlatform();
});
afterAll(() => proxy?.dispose());

test("the action saves and sends as the signed-in user; only the first send refills the queue", async () => {
  const db = proxy.env.DB;
  await db.batch([
    db.prepare(
      `INSERT INTO user (id, name, email, email_verified, github_login, created_at, updated_at)
       VALUES ('ana', 'Ana', 'ana@x.invalid', 0, 'ana', 0, 0)`,
    ),
    db.prepare("UPDATE prompt SET source = 'generated'"),
  ]);
  const promptId = String((await db.prepare("SELECT min(id) AS id FROM prompt").first<{ id: number }>())!.id);
  const waitUntil = vi.fn();
  const context = new RouterContextProvider();
  context.set(envContext, { ...proxy.env, BETTER_AUTH_URL: ORIGIN } as Env);
  context.set(executionContext, { waitUntil } as unknown as ExecutionContext);
  const act = (fields: Record<string, string>) =>
    editorAction({ request: post({ ...FIELDS, promptId, ...fields }), context, params: {} } as never);

  expect(await act({ intent: "salvar", title: "" })).toMatchObject({ result: { saved: {} } });
  expect(await act({ intent: "enviar" })).toMatchObject({ result: { sent: { number: 1 } } });
  expect(waitUntil).toHaveBeenCalledTimes(1);
  await waitUntil.mock.calls[0][0];
  expect(await act({ intent: "enviar", body: "Choveu mais." })).toMatchObject({
    intent: "enviar",
    draft: { title: "Chuva", body: "Choveu mais." },
    result: { sent: { number: 2 } },
  });
  expect(waitUntil).toHaveBeenCalledTimes(1);
});

test("without a session, the action hands the text back instead of redirecting", async () => {
  const context = new RouterContextProvider();
  context.set(envContext, { BETTER_AUTH_URL: ORIGIN } as unknown as Env);
  const request = post();
  request.headers.set("Cookie", "nobody");

  expect(await editorAction({ request, context, params: {} } as never)).toEqual({
    intent: "salvar",
    draft: { title: "Chuva", body: "Choveu." },
    result: { error: "signed_out" },
  });
});
