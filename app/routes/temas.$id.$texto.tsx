import { data, Form, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext, executionContext } from "~/context";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { MAX_REASON } from "~/domain/limits";
import { countCodePoints, normalizeText } from "~/domain/text";
import { reviewModel, reviewReported } from "~/moderation/review.server";
import { Constraints, PromptPlane } from "~/texts/editor";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { getPublicText, getTheme, reportText } from "~/texts/public.server";
import { Work } from "~/texts/versions";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/temas.$id.$texto";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.read }];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  const theme = await getTheme(env.DB, user.id, Number(params.id));
  if (!theme) throw data("Tema não encontrado.", { status: 404 });
  const { prompt } = theme;
  // A shared link leads to the choice between writing and reading; it never shows the text first.
  if (!theme.reading) throw redirect(`/temas/${prompt.id}`);
  const text = await getPublicText(env.DB, user.id, prompt.id, Number(params.texto));
  if (!text) throw data("Texto não encontrado.", { status: 404 });
  return {
    text,
    prompt: {
      id: prompt.id,
      language: prompt.language,
      theme: prompt.theme,
      constraints: constraintTexts(prompt, prompt.language),
      wordRange: wordRange(prompt),
      day: prompt.firstSubmissionAt,
    },
  };
}

/** Reports the text, which an AI then reads in the background: the reader does not wait for it. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["intent", "motivo"]);
  if (fields.intent !== "denunciar") throw data("Pedido inválido.", { status: 400 });
  const reason = normalizeText(fields.motivo).trim();
  if (!reason) return { error: "no_report_reason" as const };
  if (countCodePoints(reason) > MAX_REASON) return { error: "reason_too_long" as const };
  const ref = { promptId: Number(params.id), textId: Number(params.texto) };
  const theme = await getTheme(env.DB, user.id, ref.promptId);
  const now = new Date();
  const version = theme?.reading ? await reportText(env.DB, user.id, ref, reason, now) : undefined;
  if (version === undefined) throw data("Texto não encontrado.", { status: 404 });
  const review = reviewReported(env.DB, reviewModel(env.AI), { textId: ref.textId, version }, now);
  context.get(executionContext).waitUntil(review);
  throw redirect(`/temas/${ref.promptId}?denunciado=1`);
}

export default function PublicTextPage({ loaderData: { text, prompt }, actionData }: Route.ComponentProps) {
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  return (
    <>
      <SiteHeader nav />
      <main>
        <PromptPlane prompt={prompt} compact>
          <p className="titulo">{text.author === null ? t.reading.anonymous : t.reading.by(text.author)}</p>
          <div className="estado">
            <p>
              <Link to={`/temas/${prompt.id}`}>{t.reading.all}</Link>
            </p>
          </div>
        </PromptPlane>
        <div className="leitura">
          <section className="lado">
            <Constraints prompt={prompt} />
          </section>
          <div className="borda" aria-hidden="true" />
          <article className="obra">
            <Work text={text} lang={lang} />
            {!text.mine && (
              <details className="nao-ajudou" open={!!actionData || undefined}>
                <summary>{t.reports.report}</summary>
                <Form method="post">
                  <label htmlFor="motivo">{t.reports.why}</label>
                  <textarea id="motivo" name="motivo" required rows={3} />
                  {actionData && <p role="alert">{t.errors[actionData.error]}</p>}
                  <p>{t.reports.discreet}</p>
                  <button type="submit" name="intent" value="denunciar" className="btn vazado">
                    {t.reports.send}
                  </button>
                </Form>
              </details>
            )}
          </article>
        </div>
      </main>
    </>
  );
}
