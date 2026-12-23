import { data, Form, redirect } from "react-router";

import { getUser, requireUser } from "~/auth/auth.server";
import { deleteAccount } from "~/auth/delete-account.server";
import { cleanName, MAX_NAME_CODE_POINTS } from "~/auth/github-profile";
import { envContext } from "~/context";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { ConfirmDelete } from "~/ui/confirm-delete";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/conta";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: `${stringsOf(matches).account.heading} · justwrite` }];

/** Signed out, the page only says goodbye to who just deleted their account. */
export async function loader({ request, context }: Route.LoaderArgs) {
  const user = await getUser(request, context.get(envContext));
  if (!user && !new URL(request.url).searchParams.has("excluida")) throw redirect("/");
  return { name: user?.name ?? null };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  if (fields.intent === "excluir") {
    requireFields(fields, ["intent"]);
    await deleteAccount(env.DB, user.id, new Date());
    // Drafts not saved yet wait in this browser's storage.
    return redirect("/conta?excluida", { status: 303, headers: { "Clear-Site-Data": '"storage"' } });
  }
  requireFields(fields, ["intent", "nome"]);
  const name = cleanName(fields.nome);
  if (fields.intent !== "nome" || !name) throw data("Pedido inválido.", { status: 400 });
  await env.DB.prepare("UPDATE user SET name = ?2 WHERE id = ?1").bind(user.id, name).run();
  return { saved: true };
}

export default function Account({ loaderData: { name }, actionData }: Route.ComponentProps) {
  const t = useStrings().account;
  if (name === null) {
    return (
      <>
        <SiteHeader />
        <main className="pagina legal">
          <h1>{t.gone}</h1>
          <p>{t.goneWhat}</p>
        </main>
      </>
    );
  }
  return (
    <>
      <SiteHeader nav />
      <main className="pagina legal">
        <h1>{t.heading}</h1>
        <h2>{t.name}</h2>
        <p>{t.nameWhy}</p>
        <Form method="post" className="ajuste">
          <input type="hidden" name="intent" value="nome" />
          <input name="nome" aria-label={t.name} defaultValue={name} maxLength={MAX_NAME_CODE_POINTS} pattern=".*\S.*" required />
          <button type="submit" className="btn vazado">
            {t.saveName}
          </button>
          <span role="status">{actionData && t.nameSaved}</span>
        </Form>
        <h2>{t.data}</h2>
        <p>{t.dataWhat}</p>
        <p>
          <a href="/conta/dados">{t.download}</a>
        </p>
        <h2>{t.deleting}</h2>
        <p>{t.what}</p>
        <p>{t.stays}</p>
        <ConfirmDelete button={t.delete} />
      </main>
    </>
  );
}
