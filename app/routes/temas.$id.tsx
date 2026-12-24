import { data, Form, Link, redirect, useSearchParams } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { shownPrompt } from "~/domain/prompt";
import { saoPauloDay } from "~/prompts/queue.server";
import { Constraints, PromptPlane } from "~/texts/editor";
import { readForm, requireFields, requireSameOrigin } from "~/texts/editor.server";
import { countPublic, getTheme, listPublicTexts, waivePrompt } from "~/texts/public.server";
import { getText } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/temas.$id";

export const meta = ({ matches, loaderData }: Route.MetaArgs) => [{ title: loaderData ? `${loaderData.prompt.theme} · justwrite` : stringsOf(matches).title.read }];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  const now = new Date();
  // A malformed id (NaN) matches no row.
  const theme = await getTheme(env.DB, user.id, Number(params.id));
  if (!theme) throw data("Tema não encontrado.", { status: 404 });
  const { prompt, access } = theme;
  const [count, texts] = await Promise.all([
    countPublic(env.DB, prompt.id),
    access ? listPublicTexts(env.DB, user.id, prompt.id) : [],
  ]);
  // Without access: no title or author, only the choice between writing and giving up.
  const reading = access && { access, texts };
  const mine = await getText(env.DB, user.id, { promptId: prompt.id }, now);
  const draft = !reading && mine;
  // Home starts today's prompt only; a draft of an older one goes on at its own page until the prompt closes.
  const todays = prompt.day === saoPauloDay(now);
  const writeAt = reading ? undefined : todays ? "/" : draft && prompt.closesAt > now ? `/textos/${draft.id}` : undefined;
  return {
    prompt: { ...shownPrompt(prompt, prompt.firstSubmissionAt), todays },
    count,
    reading,
    mineId: mine?.id,
    hasDraft: !!draft && (draft.title !== "" || draft.body !== ""),
    writeAt,
  };
}

/** Gives the theme up. The page then loads again with what the user may read. */
export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await requireUser(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["intent"]);
  if (fields.intent !== "abrir-mao") throw data("Pedido inválido.", { status: 400 });
  const promptId = Number(params.id);
  await waivePrompt(env.DB, user.id, promptId, new Date());
  throw redirect(`/temas/${promptId}`);
}

export default function ThemePage({ loaderData }: Route.ComponentProps) {
  const { prompt, count, reading, mineId, writeAt } = loaderData;
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  const reported = useSearchParams()[0].has("denunciado");
  return (
    <>
      <SiteHeader />
      <main>
        <PromptPlane prompt={prompt}>
          {reading || count === 0 ? (
            <>
              <h2 className="titulo">{t.reading.count(count)}</h2>
              <div className="estado">
                {reading && <p>{t.reading.access[reading.access]}</p>}
                {mineId && (
                  <p>
                    <Link to={`/textos/${mineId}`}>{t.reading.openMine}</Link>
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="porta">
              <h2 className="titulo">{writeAt ? t.reading.gateHeading : t.reading.lateHeading}</h2>
              <p>{writeAt ? t.reading.gateWhy : t.reading.lateWhy}</p>
              {loaderData.hasDraft && <p>{t.reading.gateDraft}</p>}
              <p>
                <strong>{t.reading.forGood}</strong> {t.reading.count(count)}.
              </p>
              <div className="acoes">
                {writeAt && (
                  <Link to={writeAt} className="btn">
                    {t.reading.write}
                  </Link>
                )}
                <Form method="post" replace>
                  <button type="submit" name="intent" value="abrir-mao" className="btn vazado">
                    {t.reading.giveUp}
                  </button>
                </Form>
              </div>
            </div>
          )}
          <Constraints prompt={prompt} />
        </PromptPlane>
        {reading && (
          <div className="pagina">
            {reported && <p className="vazio" role="status">{t.reports.sent}</p>}
            {reading.texts.length === 0 && <p className="vazio">{t.reading.noTexts}</p>}
            <ul className="lista">
              {reading.texts.map((text) => (
                <li key={text.id}>
                  <Link to={`/temas/${prompt.id}/${text.id}`} lang={lang}>
                    {text.title}
                  </Link>
                  <p className="estado">
                    <strong>{text.author === null ? t.reading.anonymous : t.reading.by(text.author)}</strong>
                    {text.mine && <span>{t.reading.yours}</span>}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </main>
    </>
  );
}
