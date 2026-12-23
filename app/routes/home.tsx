import { Link, redirect, type ShouldRevalidateFunctionArgs } from "react-router";

import { getUser, hasGoogle } from "~/auth/auth.server";
import { type Provider, providerToConnect } from "~/auth/connect.server";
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
import { getText, getUnfinishedText } from "~/texts/texts.server";
import { requestLanguage } from "~/ui/language.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/home";

// Link previews need absolute addresses.
const SITE = "https://justwrite.frega.dev";

export function meta({ matches }: Route.MetaArgs) {
  const t = stringsOf(matches);
  return [
    { title: "justwrite" },
    { name: "description", content: t.description },
    { property: "og:title", content: `justwrite: ${t.landing.heading}` },
    { property: "og:description", content: t.landing.pitch },
    { property: "og:type", content: "website" },
    { property: "og:url", content: SITE },
    { property: "og:image", content: `${SITE}/og.png` },
    { name: "twitter:card", content: "summary_large_image" },
  ];
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await getUser(request, env);
  const language = requestLanguage(request, user);
  refillQueueInBackground(env, context.get(executionContext), language);
  const { searchParams } = new URL(request.url);
  const failed = searchParams.has("erro");
  const now = new Date();
  const prompt = await getTodaysPrompt(env.DB, language, now);
  const shown = { ...shownPrompt(prompt), day: now, closesAt: prompt.closesAt };
  if (!user) return { user: null, google: hasGoogle(env), failed, today: { prompt: shown, text: null, publicCount: 0, waived: false } };
  const [text, unfinished, credits, freeLeft, toReview, publicCount, waived, provider] = await Promise.all([
    getText(env.DB, user.id, { promptId: prompt.id }, now),
    getUnfinishedText(env.DB, user.id, prompt.id, now),
    settleCredits(env.DB, user.id, now),
    freeRoastsLeft(env.DB, user.id, now),
    isOwner(env, user.id).then((owner) => (owner ? countPending(env.DB) : 0)),
    countPublic(env.DB, prompt.id),
    hasWaived(env.DB, user.id, prompt.id),
    providerToConnect(env, user.id),
  ]);
  return {
    user: { id: user.id, name: user.name, credits, freeLeft, toReview },
    unfinished,
    connect: { provider, notice: connectNotice(searchParams) },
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

/** What came of connecting a second provider, from where api.auth.ts and Better Auth send the user back. */
function connectNotice(params: URLSearchParams): "done" | "taken" | "failed" | null {
  if (params.has("conectada")) return "done";
  if (!params.has("erro")) return null;
  return params.get("error") === "account_already_linked_to_different_user" ? "taken" : "failed";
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

async function goToProvider(path: "sign-in/social" | "link-social", provider: Provider) {
  const { url } = await postAuth(path, { provider });
  if (url) window.location.assign(url);
}

async function signOut() {
  await postAuth("sign-out", {});
  window.location.assign("/");
}

const PROVIDER_NAMES = { github: "GitHub", google: "Google" };

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const t = useStrings();
  if (!loaderData.user) return <Landing {...loaderData} prompt={loaderData.today.prompt} />;
  const { user, unfinished, connect, today } = loaderData;
  const provider = connect.provider && PROVIDER_NAMES[connect.provider];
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
        {connect.notice && (
          <p className="pendente" role={connect.notice === "done" ? "status" : "alert"}>
            {t.connect[connect.notice]}
          </p>
        )}
        {unfinished && <Unfinished text={unfinished} now={today.prompt.day} free={user.freeLeft > 0} />}
        <TodaysPrompt {...today} user={user} outcome={actionData} />
        {connect.provider && provider && (
          <div className="pendente conectar">
            <p>{t.connect.offer(provider)}</p>
            <button type="button" className="btn vazado" onClick={() => goToProvider("link-social", connect.provider!)}>
              {t.connect.go(provider)}
            </button>
          </div>
        )}
      </main>
    </>
  );
}

type Today = Route.ComponentProps["loaderData"]["today"];

/** Signed out: today's theme as the plane, what the practice is, and the way in. */
function Landing({ google, failed, prompt }: { google: boolean; failed: boolean; prompt: Today["prompt"] }) {
  const t = useStrings();
  const { sample } = t.landing;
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
              <span>{t.editor.constraintCount(prompt.constraints.length)}</span>
            </p>
          </div>
          <div className="borda" aria-hidden="true" />
          <div className="papel convite">
            <h1>{t.landing.heading}</h1>
            <p>{t.landing.pitch}</p>
            {failed && <p role="alert">{t.landing.loginFailed}</p>}
            <div className="acoes">
              {google && (
                <button type="button" className="btn" onClick={() => goToProvider("sign-in/social", "google")}>
                  {t.landing.signIn("Google")}
                </button>
              )}
              <button type="button" className={google ? "btn vazado" : "btn"} onClick={() => goToProvider("sign-in/social", "github")}>
                {t.landing.signIn("GitHub")}
              </button>
            </div>
            {google && <p className="privado">{t.landing.sameWay}</p>}
            <p className="privado">{t.landing.private}</p>
            <p className="privado">
              {t.landing.agree} <Link to="/termos">{t.legal.Terms}</Link>.
            </p>
          </div>
        </div>
        <section className="faixa hoje exemplo" aria-labelledby="exemplo">
          <div>
            <h2 id="exemplo">{t.landing.sampleHeading}</h2>
            <blockquote>
              {sample.before}
              <mark>{sample.quote}</mark>
              {sample.after}
            </blockquote>
          </div>
          <div className="borda" aria-hidden="true" />
          <div className="papel">
            <p className="fala">{sample.roast}</p>
            <p>{sample.suggestion}</p>
          </div>
        </section>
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

type SignedIn = Extract<Route.ComponentProps["loaderData"], { user: object }>;

function Unfinished({ text, now, free }: { text: NonNullable<SignedIn["unfinished"]>; now: Date; free: boolean }) {
  const { untitled, deadline, unfinished: t } = useStrings();
  const lang = useLangOf(text.language);
  return (
    <div className="pendente">
      <p>
        <strong lang={text.title ? lang : undefined}>{text.title || untitled}</strong>{" "}
        {(text.sent ? t.sent : t.draft)(deadline(text.until, now))} {text.sent && free && t.free}
      </p>
      <Link to={`/textos/${text.id}`}>{t.go}</Link>
    </div>
  );
}

function TodaysPrompt(
  props: Today & { user: SignedIn["user"]; outcome: Route.ComponentProps["actionData"] },
) {
  const { prompt, text, publicCount, waived, user, outcome } = props;
  const t = useStrings();
  const locked = text?.state.status === "locked";
  const status = (
    <>
      {text && <p>{stateLabel(text.state, t)}</p>}
      {!waived && !locked && (
        <Terms sent={!!text?.latest} freeLeft={user.freeLeft} credits={user.credits} startBy={text ? null : prompt.closesAt} />
      )}
      {text?.latest && (
        <p>
          <Link to={`/textos/${text.id}?versao=${text.latest.number}`}>{locked ? t.texts.toLocked : t.texts.toVersions}</Link>
        </p>
      )}
      {publicCount > 0 && (waived || text?.latest) && (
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
