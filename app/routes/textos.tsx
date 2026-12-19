import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { stateLabel } from "~/texts/editor";
import { listMyTexts } from "~/texts/texts.server";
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
    <main>
      <p>
        <Link to="/">Prompt do dia</Link>
      </p>
      <h1>Meus textos</h1>
      {texts.length === 0 ? (
        <p>Você ainda não escreveu nenhum texto.</p>
      ) : (
        <ul>
          {texts.map((text) => (
            <li key={text.id}>
              <Link to={`/textos/${text.id}`}>{text.title || "Sem título"}</Link>
              <p>{text.theme}</p>
              <p>
                {stateLabel(text.state)}. Versões: {text.versionCount}.
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
