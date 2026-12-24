import { Link } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { stateLabel } from "~/texts/editor";
import { listMyTexts, type TextSummary } from "~/texts/texts.server";
import { Group } from "~/ui/group";
import { WriteToday } from "~/ui/write-today";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/textos";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.texts }];

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  const now = new Date();
  const erased = new URL(request.url).searchParams.has("excluido");
  return { texts: await listMyTexts(env.DB, user.id, now), now, erased };
}

/** Takes new versions, or can still be sent. */
const isOpen = ({ state }: TextSummary) => state.status === "draft" || state.status === "open";

export default function Texts({ loaderData }: Route.ComponentProps) {
  const t = useStrings();
  const { texts, now, erased } = loaderData;
  const row = (text: (typeof texts)[number]) => (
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
        <span>{stateLabel(text.state, t, now)}</span>
        {text.published && <span>{t.texts.public}</span>}
      </p>
    </li>
  );
  return (
    <>
      <SiteHeader />
      <main className="pagina">
        <h1>{t.texts.heading}</h1>
        {erased && <p className="vazio" role="status">{t.texts.erased}</p>}
        {texts.length === 0 ? (
          <WriteToday why={t.texts.empty} />
        ) : (
          <>
            <Group name={t.texts.open} items={texts.filter(isOpen)}>
              {row}
            </Group>
            <Group name={t.texts.done} items={texts.filter((text) => !isOpen(text))}>
              {row}
            </Group>
          </>
        )}
      </main>
    </>
  );
}
