import { data, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { eraseText } from "~/texts/erase.server";
import { getText } from "~/texts/texts.server";
import { ConfirmDelete } from "~/ui/confirm-delete";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/textos.$id.excluir";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).erasing.link} · justwrite` }];

const notFound = () => data("Texto não encontrado.", { status: 404 });

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  const text = await getText(env.DB, user.id, { textId: Number(params.id) }, new Date());
  if (!text) throw notFound();
  return { id: text.id, title: text.title, language: text.prompt.language, sent: text.versions.length > 0 };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  requireFields(await readForm(request), ["intent"]);
  if (!(await eraseText(env.DB, user.id, Number(params.id), new Date()))) throw notFound();
  return redirect("/textos?excluido", 303);
}

/** A page of its own, not a button on the text's: the editor there would save the draft back on the way out. */
export default function EraseText({ loaderData: text }: Route.ComponentProps) {
  const t = useStrings();
  return (
    <>
      <SiteHeader nav />
      <main className="pagina legal">
        <h1>{t.erasing.link}</h1>
        <p>
          <strong lang={useLangOf(text.language)}>{text.title || t.untitled}</strong>
        </p>
        <p>{text.sent ? t.erasing.sent : t.erasing.draft}</p>
        <ConfirmDelete button={t.erasing.go} />
        <p>
          <Link to={`/textos/${text.id}`}>{t.erasing.back}</Link>
        </p>
      </main>
    </>
  );
}
