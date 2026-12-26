import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { getPlan } from "~/credits/plan.server";
import { saoPauloDay } from "~/prompts/queue.server";
import { listPublicThemes, listThemesToWrite } from "~/texts/public.server";
import { Group } from "~/ui/group";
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
  const now = new Date();
  const [themes, plan] = await Promise.all([listPublicThemes(env.DB, user.id, language), getPlan(env.DB, user.id, now)]);
  // Any past theme takes a subscriber's text.
  return { language, themes, toWrite: plan ? await listThemesToWrite(env.DB, user.id, language, saoPauloDay(now)) : [] };
}

export default function Themes({ loaderData: { language, themes, toWrite } }: Route.ComponentProps) {
  const t = useStrings();
  const lang = useLangOf(language);
  const row = (theme: (typeof themes)[number]) => (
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
  );
  return (
    <>
      <SiteHeader />
      <main className="pagina">
        <h1>{t.reading.heading}</h1>
        {themes.length === 0 && <WriteToday why={t.reading.noThemes} />}
        <Group name={t.reading.canRead} items={themes.filter((theme) => theme.access)}>
          {row}
        </Group>
        <Group name={t.reading.mustChoose} why={t.reading.intro} items={themes.filter((theme) => !theme.access)}>
          {row}
        </Group>
        <Group name={t.reading.toWrite} why={t.reading.toWriteWhy} items={toWrite}>
          {(theme) => (
            <li key={theme.id}>
              <Link to={`/temas/${theme.id}`} lang={lang}>
                {theme.theme}
              </Link>
              <p className="estado">{t.day(theme.firstSubmissionAt)}</p>
            </li>
          )}
        </Group>
      </main>
    </>
  );
}
