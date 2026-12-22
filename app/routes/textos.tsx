import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { stateLabel } from "~/texts/editor";
import { listMyTexts } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/textos";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.texts }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  return { texts: await listMyTexts(env.DB, user.id, new Date()) };
}

export default function Texts({ loaderData }: Route.ComponentProps) {
  const t = useStrings();
  const { texts } = loaderData;
  return (
    <>
      <SiteHeader nav />
      <main className="pagina">
        <h1>{t.texts.heading}</h1>
        {texts.length === 0 ? (
          <p className="vazio">{t.texts.empty}</p>
        ) : (
          <ul className="lista">
            {texts.map((text) => (
              <li key={text.id}>
                <div>
                  <Link to={`/textos/${text.id}`}>{text.title || t.untitled}</Link>
                  <p className="sub">{text.theme}</p>
                </div>
                <p className="estado">
                  {text.versionCount > 0 && (
                    <strong>
                      {t.texts.versions(text.versionCount)}, {t.texts.roasts(text.roastCount)}
                    </strong>
                  )}
                  <span>{stateLabel(text.state, t)}</span>
                  {text.published && <span>{t.texts.public}</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
