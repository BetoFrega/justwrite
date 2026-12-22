import { data, Link, redirect } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { Constraints, PromptPlane } from "~/texts/editor";
import { getPublicText, getTheme } from "~/texts/public.server";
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
  const text = await getPublicText(env.DB, prompt.id, Number(params.texto));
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

export default function PublicTextPage({ loaderData: { text, prompt } }: Route.ComponentProps) {
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  return (
    <>
      <SiteHeader nav />
      <main>
        <PromptPlane prompt={prompt} compact>
          <p className="titulo">{t.reading.by(text.author)}</p>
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
          </article>
        </div>
      </main>
    </>
  );
}
