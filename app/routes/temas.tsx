import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { listPublicThemes } from "~/texts/public.server";
import { requestLanguage } from "~/ui/language.server";
import { SiteHeader } from "~/ui/site-header";
import { WriteToday } from "~/ui/write-today";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/temas";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.read }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  const language = requestLanguage(request, user);
  return { language, themes: await listPublicThemes(env.DB, user.id, language) };
}

export default function Themes({ loaderData: { language, themes } }: Route.ComponentProps) {
  const t = useStrings();
  const lang = useLangOf(language);
  return (
    <>
      <SiteHeader nav />
      <main className="pagina">
        <h1>{t.reading.heading}</h1>
        {themes.length === 0 ? <WriteToday why={t.reading.noThemes} /> : <p className="vazio">{t.reading.intro}</p>}
        <ul className="lista">
          {themes.map((theme) => (
            <li key={theme.id}>
              <div>
                <Link to={`/temas/${theme.id}`} lang={lang}>
                  {theme.theme}
                </Link>
                <p className="sub">{t.day(theme.firstSubmissionAt)}</p>
              </div>
              <p className="estado">
                <strong>{t.reading.count(theme.count)}</strong>
                <span>{t.reading.access[theme.access ?? "none"]}</span>
              </p>
            </li>
          ))}
        </ul>
      </main>
    </>
  );
}
