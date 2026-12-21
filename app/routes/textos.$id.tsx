import { data, Form } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { dislikeIntent, isRoastIntent, listRoasts, roastIntent, voteIntent } from "~/roast/roast.server";
import { DuelView, RoastView } from "~/roast/roast-view";
import { Constraints, credits, Editor, formatDate, PromptPlane, stateLabel } from "~/texts/editor";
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
      constraints: constraintTexts(prompt, prompt.language),
      wordRange: wordRange(prompt),
    },
  };
}

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  if (fields.intent === "votar") {
    const outcome = await voteIntent(context, user.id, params.id, fields);
    if (!outcome) throw data("Texto não encontrado.", { status: 404 });
    return { intent: "votar" as const, outcome };
  }
  if (fields.intent === "nao-ajudou") {
    const outcome = await dislikeIntent(context, user.id, params.id, fields);
    if (!outcome) throw data("Texto não encontrado.", { status: 404 });
    return { intent: "nao-ajudou" as const, outcome };
  }
  if (!isRoastIntent(fields.intent)) return runEditorForm(context, user.id, parseEditorForm(fields));
  const outcome = await roastIntent(context, user.id, params.id, fields);
  if (!outcome) throw data("Texto não encontrado.", { status: 404 });
  return { intent: "roast" as const, outcome };
}

export default function TextPage({ loaderData, actionData }: Route.ComponentProps) {
  const { prompt, state, versions, roasts, freeLeft, paidLeft, credits: balance } = loaderData;
  // Roast, vote and thumbs-down outcomes show above the versions; the editor's go to the editor.
  const roastOutcome = actionData && "outcome" in actionData ? actionData.outcome : undefined;
  const editorOutcome = actionData && !("outcome" in actionData) ? actionData : undefined;
  return (
    <>
      <SiteHeader nav>
        <span>{credits(balance)}</span>
      </SiteHeader>
      <main>
        {state.status === "locked" ? (
          <PromptPlane prompt={prompt}>
            <h2 className="titulo">{loaderData.title || "Sem título"}</h2>
            <div className="estado">
              <p>{stateLabel(state)}</p>
            </div>
            <Constraints constraints={prompt.constraints} />
          </PromptPlane>
        ) : (
          <Editor
            key={loaderData.id}
            prompt={prompt}
            draft={loaderData}
            outcome={editorOutcome}
            status={<p>{stateLabel(state)}</p>}
          />
        )}
        <section className="versoes" aria-labelledby="versoes">
          <h2 id="versoes">Versões</h2>
          {roastOutcome && "error" in roastOutcome && <p role="alert">{roastOutcome.error}</p>}
          {versions.length === 0 && <p>Nenhuma versão enviada.</p>}
          {versions.map((version) => (
            <article key={version.number}>
              <div className="versao">
                <div>
                  <h3>
                    Versão {version.number}: {version.title}
                  </h3>
                  <p>Enviada em {formatDate(version.createdAt)}</p>
                  <details>
                    <summary>Ler a versão enviada</summary>
                    <p className="corpo">{version.body}</p>
                  </details>
                </div>
                <div className="acoes">
                  {state.status === "open" && freeLeft > 0 && (
                    <Form method="post">
                      <input type="hidden" name="version" value={version.number} />
                      <button type="submit" name="intent" value="roast" className="btn vazado">
                        Pedir o roast grátis de hoje
                      </button>
                    </Form>
                  )}
                  {state.status === "open" && freeLeft === 0 && paidLeft > 0 && (
                    <Form method="post">
                      <input type="hidden" name="version" value={version.number} />
                      <button type="submit" name="intent" value="roast-pago" disabled={balance < 1} className="btn">
                        {balance < 1 ? "Sem créditos" : "Roast extra · 1 crédito"}
                      </button>
                    </Form>
                  )}
                </div>
              </div>
              {roasts
                .filter((r) => r.versionNumber === version.number)
                .map((r) =>
                  r.duel ? (
                    <DuelView key={r.id} duel={r} constraints={prompt.constraints} checks={version.checks} />
                  ) : (
                    <RoastView
                      key={r.id}
                      id={r.id}
                      heading={`Roast de ${formatDate(r.createdAt)}`}
                      roast={r.roast}
                      disliked={!!r.disliked}
                      constraints={prompt.constraints}
                      checks={version.checks}
                    />
                  ),
                )}
            </article>
          ))}
        </section>
      </main>
    </>
  );
}
