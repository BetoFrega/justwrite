import { data, redirect } from "react-router";

import { getUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { isLanguage, languageCookie, saveLanguage } from "~/ui/language.server";
import type { Route } from "./+types/idioma";

export const loader = () => redirect("/");

/** A path on this site; anything a browser could read as another host goes home. */
const safePath = (path: string) => (/^\/(?![/\\])[^\\\s]*$/.test(path) ? path : "/");

/** The PT/EN buttons: remembers the choice on this browser and, when signed in, on the account. */
export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["idioma", "volta"]);
  if (!isLanguage(fields.idioma)) throw data("Pedido inválido.", { status: 400 });
  const user = await getUser(request, env);
  if (user) await saveLanguage(env.DB, user.id, fields.idioma);
  return redirect(safePath(fields.volta), { status: 303, headers: { "Set-Cookie": languageCookie(fields.idioma) } });
}
