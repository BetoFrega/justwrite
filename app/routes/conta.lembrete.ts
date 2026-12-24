import { data, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { turnReminderOff, turnReminderOn } from "~/reminder/reminder.server";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { requestLanguage } from "~/ui/language.server";
import type { Route } from "./+types/conta.lembrete";

export const loader = () => redirect("/conta");

/** Yes or no to the daily reminder, for the pages' own fetch: some have an editor open, which must stay. */
export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["quer"]);
  if (fields.quer === "sim") await turnReminderOn(env.DB, user.id, requestLanguage(request, user));
  else if (fields.quer === "nao") await turnReminderOff(env.DB, user.id);
  else throw data("Pedido inválido.", { status: 400 });
  return new Response(null, { status: 204 });
}
