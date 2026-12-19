import { data, Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { constraintTexts } from "~/domain/prompt";
import { Editor, formatDate, PromptDetails, stateLabel } from "~/texts/editor";
import { editorAction } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import type { Route } from "./+types/textos.$id";

export const meta = () => [{ title: "Texto · justwrite" }];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  // A malformed id (NaN) matches no row; someone else's text is a 404 too, so ids reveal nothing.
  const text = await getText(env.DB, user.id, { textId: Number(params.id) }, new Date());
  if (!text) throw data("Texto não encontrado.", { status: 404 });
  const { prompt, ...rest } = text;
  return { ...rest, prompt: { id: prompt.id, theme: prompt.theme, constraints: constraintTexts(prompt) } };
}

export const action = editorAction;

export default function TextPage({ loaderData, actionData }: Route.ComponentProps) {
  const { prompt, state, versions } = loaderData;
  return (
    <main>
      <p>
        <Link to="/textos">Meus textos</Link>
      </p>
      <h1>{loaderData.title || "Sem título"}</h1>
      <p>{stateLabel(state)}</p>
      <PromptDetails {...prompt} />
      {state.status !== "locked" && (
        <Editor key={loaderData.id} promptId={prompt.id} draft={loaderData} outcome={actionData} />
      )}
      <h2>Versões</h2>
      {versions.length === 0 && <p>Nenhuma versão enviada.</p>}
      {versions.map((version) => (
        <article key={version.number}>
          <h3>
            Versão {version.number}: {version.title}
          </h3>
          <p>Enviada em {formatDate(version.createdAt)}</p>
          <p className="whitespace-pre-wrap">{version.body}</p>
        </article>
      ))}
    </main>
  );
}
