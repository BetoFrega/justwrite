import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { stateLabel } from "~/texts/editor";
import { listMyTexts } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import type { Route } from "./+types/textos";

export const meta = () => [{ title: "Meus textos · justwrite" }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  return { texts: await listMyTexts(env.DB, user.id, new Date()) };
}

export default function Texts({ loaderData }: Route.ComponentProps) {
  const { texts } = loaderData;
  return (
    <>
      <SiteHeader nav />
      <main className="pagina">
        <h1>Meus textos</h1>
        {texts.length === 0 ? (
          <p className="vazio">Você ainda não escreveu nenhum texto.</p>
        ) : (
          <ul className="lista">
            {texts.map((text) => (
              <li key={text.id}>
                <div>
                  <Link to={`/textos/${text.id}`}>{text.title || "Sem título"}</Link>
                  <p className="sub">{text.theme}</p>
                </div>
                <p className="estado">
                  {stateLabel(text.state)}. Versões: {text.versionCount}.
                </p>
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
