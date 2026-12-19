import { data, Form } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { isRoastIntent, listRoasts, roastIntent } from "~/roast/roast.server";
import { RoastView } from "~/roast/roast-view";
import { Constraints, credits, Editor, formatDate, stateLabel } from "~/texts/editor";
import { parseEditorForm, readForm, requireSameOrigin, runEditorForm } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import type { Route } from "./+types/textos.$id";

export const meta = () => [{ title: "Texto · justwrite" }];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  // A malformed id (NaN) matches no row; someone else's text is a 404 too, so ids reveal nothing.
  const now = new Date();
  const text = await getText(env.DB, user.id, { textId: Number(params.id) }, now);
  if (!text) throw data("Texto não encontrado.", { status: 404 });
  const { prompt, ...rest } = text;
  return {
    ...rest,
    ...(await listRoasts(env.DB, user.id, text.id, now)),
    credits: await settleCredits(env.DB, user.id, now),
    prompt: {
      id: prompt.id,
      theme: prompt.theme,
      constraints: constraintTexts(prompt),
      wordRange: wordRange(prompt),
    },
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  if (!isRoastIntent(fields.intent)) return runEditorForm(context, user.id, parseEditorForm(fields));
  const outcome = await roastIntent(context, user.id, params.id, fields);
  if (!outcome) throw data("Texto não encontrado.", { status: 404 });
  return { intent: "roast" as const, outcome };
}

export default function TextPage({ loaderData, actionData }: Route.ComponentProps) {
  const { prompt, state, versions, roasts, freeLeft, paidLeft, credits: balance } = loaderData;
  const editorOutcome = actionData?.intent === "roast" ? undefined : actionData;
  return (
    <>
      <SiteHeader nav>{credits(balance)}</SiteHeader>
      <main>
      {state.status === "locked" ? (
        <>
          <h1>{loaderData.title || "Sem título"}</h1>
          <p>{stateLabel(state)}</p>
          <Constraints constraints={prompt.constraints} />
        </>
      ) : (
        <Editor
          key={loaderData.id}
          prompt={prompt}
          draft={loaderData}
          outcome={editorOutcome}
          status={<p>{stateLabel(state)}</p>}
        />
      )}
      {actionData?.intent === "roast" && "error" in actionData.outcome && (
        <p role="alert">{actionData.outcome.error}</p>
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
          {state.status === "open" && freeLeft > 0 && (
            <Form method="post">
              <input type="hidden" name="version" value={version.number} />
              <button type="submit" name="intent" value="roast">
                Pedir roast grátis ({freeLeft} restantes)
              </button>
            </Form>
          )}
          {state.status === "open" && paidLeft > 0 && (
            <Form method="post">
              <input type="hidden" name="version" value={version.number} />
              <button type="submit" name="intent" value="roast-opus" disabled={balance < 1}>
                {balance < 1 ? "Sem créditos" : "Roast com Opus · 1 crédito"}
              </button>
            </Form>
          )}
          {roasts
            .filter((r) => r.versionNumber === version.number)
            .map((r) => (
              <article key={r.id}>
                <h4>
                  Roast {r.tier === "paid" ? "com Opus " : ""}de {formatDate(r.createdAt)}
                </h4>
                <RoastView roast={r.roast} constraints={prompt.constraints} checks={version.checks} />
              </article>
            ))}
        </article>
      ))}
      </main>
    </>
  );
}
