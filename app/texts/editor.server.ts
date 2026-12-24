import { type ActionFunctionArgs, data } from "react-router";

import { getUser } from "~/auth/auth.server";
import { envContext, executionContext } from "~/context";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { getPrompt } from "~/prompts/queue.server";
import { type Draft, type Refusal, saveDraft, sendVersion } from "./texts.server";

// A body at the 20,000 code point cap is at most 80 KB of UTF-8, plus the title.
const MAX_FORM_BYTES = 100_000;
const FIELDS = ["intent", "promptId", "title", "body"];
export const ROW_ID = /^[1-9]\d{0,9}$/;

export type EditorForm = { intent: "salvar" | "enviar"; promptId: number; draft: Draft };

const refuse = (status: number, message: string) => data(message, { status });
const invalid = () => refuse(400, "Pedido inválido.");

/**
 * SameSite=Lax session cookies still ride on POSTs from sibling *.frega.dev sites (same
 * site, other origin), so mutations also require our exact Origin. Browsers always send it
 * on POST; a request without one is refused.
 */
export function requireSameOrigin(request: Request, env: Env) {
  if (request.headers.get("Origin") !== new URL(env.BETTER_AUTH_URL).origin) {
    throw refuse(403, "Origem não permitida.");
  }
}

/** Reads at most MAX_FORM_BYTES before any parsing; Content-Length is not trusted. */
export async function readBounded(request: Request): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = refuse(413, "Pedido grande demais.");
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let chunk = await reader?.read(); chunk && !chunk.done; chunk = await reader!.read()) {
    size += chunk.value.byteLength;
    if (size > MAX_FORM_BYTES) {
      await reader!.cancel();
      throw tooLarge;
    }
    chunks.push(chunk.value);
  }
  const bytes = new Uint8Array(size);
  chunks.reduce((offset, chunk) => (bytes.set(chunk, offset), offset + chunk.byteLength), 0);
  return bytes;
}

/** Each field once, as a string; anything else is a 400. Callers check which fields came. */
export async function readForm(request: Request): Promise<Record<string, string>> {
  const bytes = await readBounded(request);
  const contentType = request.headers.get("Content-Type") ?? "";
  const form = await new Response(bytes, { headers: { "Content-Type": contentType } })
    .formData()
    .catch(() => {
      throw invalid();
    });
  const entries = [...form.entries()];
  const fields = Object.fromEntries(entries);
  const once = new Set(entries.map(([name]) => name)).size === entries.length;
  if (!once || entries.some(([, value]) => typeof value !== "string")) throw invalid();
  return fields as Record<string, string>;
}

/** Exactly these fields, each once: an extra or missing one is a 400. */
export function requireFields(fields: Record<string, string>, names: string[]) {
  const keys = Object.keys(fields);
  if (keys.length !== names.length || !names.every((name) => keys.includes(name))) throw invalid();
}

/** Exactly the editor's four fields. */
export function parseEditorForm(fields: Record<string, string>): EditorForm {
  requireFields(fields, FIELDS);
  const { intent, promptId, title, body } = fields;
  if ((intent !== "salvar" && intent !== "enviar") || !ROW_ID.test(promptId)) throw invalid();
  return { intent, promptId: Number(promptId), draft: { title, body } };
}

/** An answer, not a redirect: the page keeps the editor, with what the writer typed. */
export const signedOut = ({ intent, draft }: EditorForm) => ({
  intent,
  draft,
  result: { error: "signed_out" } as Refusal,
});

/** The editor's action, shared by every page that shows the editor. */
export async function editorAction({ request, context }: ActionFunctionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await getUser(request, env);
  const form = parseEditorForm(await readForm(request));
  return user ? runEditorForm(context, user.id, form) : signedOut(form);
}

/** Saves or sends, for routes that also take other intents. */
export async function runEditorForm(
  context: ActionFunctionArgs["context"],
  userId: string,
  { intent, promptId, draft }: EditorForm,
) {
  const env = context.get(envContext);
  const now = new Date();
  if (intent === "salvar") {
    return { intent, draft, result: await saveDraft(env.DB, userId, promptId, draft, now) };
  }
  const result = await sendVersion(env.DB, userId, promptId, draft, now);
  if ("sent" in result && result.sent.number === 1) {
    const { language } = (await getPrompt(env.DB, promptId))!;
    refillQueueInBackground(env, context.get(executionContext), language);
  }
  return { intent, draft, result };
}
