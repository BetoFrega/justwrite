import { data, Form } from "react-router";

import { requireUser } from "~/auth/auth.server";
import { isOwner } from "~/auth/owner.server";
import { envContext } from "~/context";
import { readForm, requireFields, requireSameOrigin, ROW_ID } from "~/texts/editor.server";
import { listReported, moderateText, type ReportedText } from "~/texts/public.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/denuncias";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.reports }];

/** Anyone else gets the same 404 as a page that does not exist. */
async function requireOwner(request: Request, env: Env) {
  const user = await requireUser(request, env);
  if (!(await isOwner(env, user.id))) throw data("Página não encontrada.", { status: 404 });
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  await requireOwner(request, env);
  return { texts: await listReported(env.DB), now: new Date() };
}

export async function action({ request, context }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  await requireOwner(request, env);
  const fields = await readForm(request);
  requireFields(fields, ["intent", "texto", "versao"]);
  const { intent, texto, versao } = fields;
  if (!["devolver", "remover"].includes(intent) || !ROW_ID.test(texto) || !ROW_ID.test(versao)) {
    throw data("Pedido inválido.", { status: 400 });
  }
  await moderateText(env.DB, Number(texto), intent === "devolver" ? { keep: Number(versao) } : "remove");
  return null;
}

function Reported({ text, now }: { text: ReportedText; now: Date }) {
  const t = useStrings();
  const lang = useLangOf(text.language);
  return (
    <li className="denuncia">
      <div>
        <h2 lang={lang}>{text.title}</h2>
        <p className="sub" lang={lang}>
          {text.theme}
        </p>
      </div>
      <p>
        <strong>{t.reports.state[text.moderation]}</strong>
      </p>
      <div>
        <p className="sub">{t.reports.aiReview}</p>
        <p>{text.review ? t.reports.verdict[text.review.verdict] : t.reports.noReview}</p>
        {text.review && text.review.category !== "none" && <p>{t.reports.category[text.review.category]}</p>}
        {text.review?.quote && <blockquote lang={lang}>{text.review.quote}</blockquote>}
      </div>
      {text.appeal !== null && (
        <div>
          <p className="sub">{t.reports.appeal}</p>
          {text.appeal ? <blockquote>{text.appeal}</blockquote> : <p>{t.reports.noAppealReason}</p>}
        </div>
      )}
      {text.reports.map((report, i) => (
        <div key={i}>
          <p className="sub">{t.reports.about(report.version, t.moment(report.createdAt, now))}</p>
          <blockquote>{report.reason}</blockquote>
        </div>
      ))}
      <p className="corpo" lang={lang}>
        {text.body}
      </p>
      <Form method="post" className="acoes" preventScrollReset>
        <input type="hidden" name="texto" value={text.id} />
        <input type="hidden" name="versao" value={text.version} />
        <button type="submit" name="intent" value="devolver" className="btn vazado">
          {text.moderation === "pending" ? t.reports.keep : t.reports.restore}
        </button>
        {text.moderation !== "removed" && (
          <button type="submit" name="intent" value="remover" className="btn">
            {text.moderation === "pending" ? t.reports.remove : t.reports.keepDown}
          </button>
        )}
      </Form>
    </li>
  );
}

export default function Reports({ loaderData: { texts, now } }: Route.ComponentProps) {
  const t = useStrings();
  return (
    <>
      <SiteHeader nav />
      <main className="pagina">
        <h1>{t.reports.heading}</h1>
        {texts.length === 0 && <p className="vazio">{t.reports.none}</p>}
        <ul>
          {texts.map((text) => (
            <Reported key={text.id} text={text} now={now} />
          ))}
        </ul>
      </main>
    </>
  );
}
