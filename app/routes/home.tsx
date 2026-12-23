import { Link, redirect, type ShouldRevalidateFunctionArgs } from "react-router";

import { getUser } from "~/auth/auth.server";
import { isOwner } from "~/auth/owner.server";
import { envContext, executionContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { shownPrompt } from "~/domain/prompt";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { freeRoastsLeft } from "~/roast/roast.server";
import { orKeepEditor } from "~/texts/editor.client-action";
import { countPending, countPublic, hasWaived } from "~/texts/public.server";
import { Constraints, Editor, PromptPlane, stateLabel, Terms } from "~/texts/editor";
import { editorAction } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { requestLanguage } from "~/ui/language.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/home";

export function meta({ matches }: Route.MetaArgs) {
  return [
    { title: "justwrite" },
    { name: "description", content: stringsOf(matches).description },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await getUser(request, env);
  const language = requestLanguage(request, user);
  refillQueueInBackground(env, context.get(executionContext), language);
  const loginFailed = new URL(request.url).searchParams.get("erro") === "login";
  const now = new Date();
  const prompt = await getTodaysPrompt(env.DB, language, now);
  const shown = { ...shownPrompt(prompt), day: now, closesAt: prompt.closesAt };
  if (!user) return { user: null, loginFailed, today: { prompt: shown, text: null, publicCount: 0, waived: false } };
  const [text, credits, freeLeft, toReview, publicCount, waived] = await Promise.all([
    getText(env.DB, user.id, { promptId: prompt.id }, now),
    settleCredits(env.DB, user.id, now),
    freeRoastsLeft(env.DB, user.id, now),
    isOwner(env, user.id).then((owner) => (owner ? countPending(env.DB) : 0)),
    countPublic(env.DB, prompt.id),
    hasWaived(env.DB, user.id, prompt.id),
  ]);
  return {
    user: { id: user.id, name: user.name, credits, freeLeft, toReview },
    loginFailed,
    today: {
      prompt: shown,
      publicCount,
      waived,
      text: text && {
        id: text.id,
        title: text.title,
        body: text.body,
        state: text.state,
        latest: text.versions.at(-1) && { number: text.versions.at(-1)!.number, title: text.versions.at(-1)!.title },
      },
    },
  };
}

/** A sent text goes on at its own page, where the roast is. */
export async function action(args: Route.ActionArgs) {
  const { result, ...form } = await editorAction(args);
  if ("sent" in result) throw redirect(`/textos/${result.sent.textId}?versao=${result.sent.number}`);
  return { ...form, result };
}

export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  const draft = { title: String(form.get("title")), body: String(form.get("body")) };
  return orKeepEditor(serverAction, () => ({ intent: "enviar" as const, draft, result: { error: "not_sent" as const } }));
}

/** A refused send keeps the prompt on screen, even past midnight; only a changed prompt loads the new one. */
export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  !(actionResult?.result && "error" in actionResult.result) && defaultShouldRevalidate;

async function postAuth(path: string, body: object) {
  const response = await fetch(`/api/auth/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Falha na autenticação (${response.status}).`);
  return response.json() as Promise<{ url?: string }>;
}

async function signIn() {
  const { url } = await postAuth("sign-in/social", {});
  if (url) window.location.assign(url);
}

async function signOut() {
  await postAuth("sign-out", {});
  window.location.assign("/");
}

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const t = useStrings();
  const { user, loginFailed, today } = loaderData;
  if (!user) return <Landing loginFailed={loginFailed} prompt={today.prompt} />;
  return (
    <>
      <SiteHeader nav>
        <span className="nome">{user.name}</span>
        <span>{t.credits(user.credits)}</span>
        {user.toReview > 0 && <Link to="/denuncias">{t.reports.toReview(user.toReview)}</Link>}
        <button type="button" onClick={signOut}>
          {t.nav.signOut}
        </button>
      </SiteHeader>
      <main>
        <TodaysPrompt {...today} user={user} outcome={actionData} />
      </main>
    </>
  );
}

type Today = Route.ComponentProps["loaderData"]["today"];

/** Signed out: today's theme as the plane, what the practice is, and the way in. */
function Landing({ loginFailed, prompt }: { loginFailed: boolean; prompt: Today["prompt"] }) {
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  return (
    <>
      <SiteHeader />
      <main>
        <div className="faixa">
          <div className="plano">
            <p className="tema" lang={lang}>{prompt.theme}</p>
            <p className="data">
              <b>{t.day(prompt.day)}</b>
              <span>{t.landing.todaysTheme}</span>
            </p>
          </div>
          <div className="borda" aria-hidden="true" />
          <div className="papel convite">
            <h1>{t.landing.heading}</h1>
            <p>{t.landing.pitch}</p>
            {loginFailed && <p role="alert">{t.landing.loginFailed}</p>}
            <button type="button" className="btn" onClick={signIn}>
              {t.landing.signIn}
            </button>
          </div>
        </div>
        <section className="faixa hoje" aria-labelledby="restricoes">
          <h2 id="restricoes">{t.landing.todaysConstraints}</h2>
          <ol className="regras papel">
            {prompt.constraints.map((constraint) => (
              <li key={constraint} lang={lang}>{constraint}</li>
            ))}
          </ol>
        </section>
      </main>
    </>
  );
}

function TodaysPrompt(
  props: Today & { user: NonNullable<Route.ComponentProps["loaderData"]["user"]>; outcome: Route.ComponentProps["actionData"] },
) {
  const { prompt, text, publicCount, waived, user, outcome } = props;
  const t = useStrings();
  const locked = text?.state.status === "locked";
  const status = (
    <>
      {text && <p>{stateLabel(text.state, t)}</p>}
      {!text && !waived && prompt.closesAt && <p>{t.terms.startBy(t.dateTime(prompt.closesAt))}</p>}
      {!waived && !locked && <Terms sent={!!text?.latest} freeLeft={user.freeLeft} credits={user.credits} />}
      {text?.latest && (
        <p>
          <Link to={`/textos/${text.id}?versao=${text.latest.number}`}>{locked ? t.texts.toLocked : t.texts.toVersions}</Link>
        </p>
      )}
      {publicCount > 0 && (
        <p>
          <Link to={`/temas/${prompt.id}`}>{t.reading.toTheme(publicCount)}</Link>
        </p>
      )}
    </>
  );
  if (waived) {
    return (
      <PromptPlane prompt={prompt}>
        <h2 className="titulo">{t.reading.waivedHeading}</h2>
        <div className="estado">
          <p>{t.reading.waivedWhy}</p>
          {status}
          {text && (
            <p>
              <Link to={`/textos/${text.id}`}>{t.reading.seeDraft}</Link>
            </p>
          )}
        </div>
        <Constraints prompt={prompt} />
      </PromptPlane>
    );
  }
  if (locked) {
    return (
      <PromptPlane prompt={prompt}>
        <h2 className="titulo">{text.latest?.title || t.untitled}</h2>
        <div className="estado">{status}</div>
        <Constraints prompt={prompt} />
      </PromptPlane>
    );
  }
  const draft = text ?? { title: "", body: "" };
  const next = (text?.latest?.number ?? 0) + 1;
  return <Editor key={prompt.id} userId={user.id} prompt={prompt} draft={draft} outcome={outcome} status={status} next={next} />;
}
