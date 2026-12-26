import { type ReactNode, useState } from "react";
import { Link, redirect, type ShouldRevalidateFunctionArgs } from "react-router";

import { getUser, hasGoogle } from "~/auth/auth.server";
import { backPath } from "~/auth/back";
import { signInsOf } from "~/auth/connect.server";
import { countryContext, envContext, executionContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { PACK } from "~/credits/pack";
import { sellsCredits } from "~/credits/purchases.server";
import { shownPrompt } from "~/domain/prompt";
import { refillQueueInBackground } from "~/prompts/generation.server";
import { getTodaysPrompt } from "~/prompts/queue.server";
import { ReminderOffer } from "~/reminder/offer";
import { mailSettings } from "~/reminder/reminder.server";
import { freeRoastsLeft, listRoasts, planRoastsLeft } from "~/roast/roast.server";
import { verdictsOf } from "~/roast/roast-view";
import { orKeepEditor } from "~/texts/editor.client-action";
import { countPublic, hasWaived } from "~/texts/public.server";
import { Constraints, Editor, PromptPlane, stateLabel, Terms } from "~/texts/editor";
import { editorAction } from "~/texts/editor.server";
import { getText, getUnfinishedText } from "~/texts/texts.server";
import { sameDraft } from "~/texts/use-draft";
import { DRAFT, here } from "~/texts/versions";
import { requestLanguage } from "~/ui/language.server";
import { PROVIDER_NAMES, useProvider } from "~/ui/providers";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/home";

// Link previews need absolute addresses.
const SITE = "https://justwrite.frega.dev";

const NEW_ACCOUNT_MS = 24 * 60 * 60 * 1000;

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
  const { searchParams } = new URL(request.url);
  const failed = searchParams.has("erro");
  const back = backPath(searchParams.get("volta"));
  if (user && back) throw redirect(back);
  const now = new Date();
  const prompt = await getTodaysPrompt(env.DB, language, now);
  refillQueueInBackground(env, context.get(executionContext), language);
  const shown = { ...shownPrompt(prompt), day: now, todays: true, closesAt: prompt.closesAt };
  if (!user) {
    // As on the credits page, only Brazil can buy.
    const sells = sellsCredits(env) && (context.get(countryContext) ?? "BR") === "BR";
    return { user: null, google: hasGoogle(env), sells, failed, back, today: { prompt: shown, text: null, publicCount: 0, waived: false } };
  }
  const [text, unfinished, credits, freeLeft, planLeft, publicCount, waived, signIns, mail] = await Promise.all([
    getText(env.DB, user.id, { promptId: prompt.id }, now),
    getUnfinishedText(env.DB, user.id, prompt.id, now),
    settleCredits(env.DB, user.id, now),
    freeRoastsLeft(env.DB, user.id, now),
    planRoastsLeft(env.DB, user.id, now),
    countPublic(env.DB, prompt.id),
    hasWaived(env.DB, user.id, prompt.id),
    signInsOf(env, user.id),
    mailSettings(env.DB, user.id, now),
  ]);
  return {
    user: { id: user.id, credits, freeLeft, planLeft },
    unfinished,
    mail,
    // Until the first text, a new account may be the second one of someone who signed in the other way.
    otherSignIn:
      !text && now.getTime() - user.createdAt.getTime() < NEW_ACCOUNT_MS ? (signIns.find((s) => !s.connected)?.provider ?? null) : null,
    today: {
      prompt: shown,
      publicCount,
      waived,
      text: text && {
        id: text.id,
        title: text.title,
        body: text.body,
        state: text.state,
        latest: await latestOf(env.DB, user.id, text, now),
      },
    },
  };
}

/** The last version sent: whether the draft moved on from it, and how its newest roast scored it. */
async function latestOf(d1: D1Database, userId: string, text: NonNullable<Awaited<ReturnType<typeof getText>>>, now: Date) {
  const latest = text.versions.at(-1);
  if (!latest) return undefined;
  const { roasts, reading } = await listRoasts(d1, userId, text.id, now);
  const roast = roasts.find((r) => r.versionNumber === latest.number);
  const verdicts = roast && verdictsOf(roast.roast, latest.checks);
  return {
    number: latest.number,
    title: latest.title,
    changed: !sameDraft(latest, text),
    reading: reading === latest.number,
    score: verdicts && { met: verdicts.filter((v) => v.met).length, total: verdicts.length },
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

export default function Home({ loaderData, actionData }: Route.ComponentProps) {
  const t = useStrings();
  if (!loaderData.user) return <Landing {...loaderData} prompt={loaderData.today.prompt} />;
  const { user, unfinished, mail, otherSignIn, today } = loaderData;
  return (
    <>
      <SiteHeader />
      <main>
        <ReminderOffer mail={mail} />
        {otherSignIn && (
          <div className="pendente">
            <p>{t.connect.isNew(PROVIDER_NAMES[otherSignIn])}</p>
            <Link to="/conta">{t.connect.join}</Link>
          </div>
        )}
        {unfinished && <Unfinished text={unfinished} now={today.prompt.day} free={user.freeLeft > 0} />}
        <TodaysPrompt {...today} user={user} outcome={actionData} />
      </main>
    </>
  );
}

type Today = Route.ComponentProps["loaderData"]["today"];

/** Signed out: today's theme as the plane, what the practice is, and the way in. */
function Landing({ google, sells, failed, back, prompt }: { google: boolean; sells: boolean; failed: boolean; back?: string; prompt: Today["prompt"] }) {
  const t = useStrings();
  const provider = useProvider();
  // The error of a sign-in that failed goes beside the buttons that started it.
  const [pressed, setPressed] = useState<"top" | "end">("top");
  const lang = useLangOf(prompt.language);
  const go = (spot: typeof pressed, name: "google" | "github") => {
    setPressed(spot);
    provider.go("sign-in/social", name, back);
  };
  const signIn = (spot: typeof pressed) => (
    <>
      {pressed === spot && (failed || provider.failed) && !provider.busy && <p role="alert">{t.landing.loginFailed}</p>}
      <div className="acoes">
        {google && (
          <button type="button" className="btn" disabled={provider.busy} onClick={() => go(spot, "google")}>
            {t.landing.signIn("Google")}
          </button>
        )}
        <button type="button" className={google ? "btn vazado" : "btn"} disabled={provider.busy} onClick={() => go(spot, "github")}>
          {t.landing.signIn("GitHub")}
        </button>
      </div>
      <p className="privado">
        {t.landing.agree} <Link to="/termos">{t.legal.Terms}</Link>.
      </p>
    </>
  );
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
            {back && <p role="status">{t.landing.signInFirst}</p>}
            {signIn("top")}
            {google && <p className="privado">{t.landing.sameWay}</p>}
            <p className="privado">{t.landing.private}</p>
          </div>
        </div>
        <Moment {...t.landing.machine} />
        <Moment {...t.landing.start} />
        <Moment {...t.landing.nerve} />
        <section className="hoje" aria-labelledby="niveis">
          <div className="faixa exemplo">
            <h2 id="niveis">{t.landing.levelsHeading}</h2>
            <div className="borda" aria-hidden="true" />
            <div className="plano">
              <p>{t.landing.levels}</p>
            </div>
          </div>
          {t.landing.samples.map((sample) => (
            <div key={sample.level} className="faixa exemplo">
              <div>
                <h3>{sample.level}</h3>
                <blockquote>
                  {sample.before}
                  <mark>{sample.quote}</mark>
                  {sample.after}
                </blockquote>
              </div>
              <div className="borda" aria-hidden="true" />
              <div className="plano">
                <h4>{t.landing.fromRoast}</h4>
                <p className="fala">{sample.roast}</p>
                <p>{sample.suggestion}</p>
              </div>
            </div>
          ))}
        </section>
        <Moment {...t.landing.rewrite}>
          <blockquote>
            {t.landing.rewrite.before}
            <del>{t.landing.rewrite.cut}</del>
            {t.landing.rewrite.after}
          </blockquote>
        </Moment>
        <Moment {...t.landing.care} />
        <section className="faixa hoje" aria-labelledby="preco">
          <h2 id="preco">{t.landing.priceHeading}</h2>
          <dl className="papel precos">
            <dt>{t.landing.freeName}</dt>
            <dd>{t.landing.freeWhat}</dd>
            {sells && (
              <>
                <dt>{t.buying.offer(PACK.credits, t.buying.price(PACK))}</dt>
                <dd>{t.landing.packWhat}</dd>
              </>
            )}
          </dl>
        </section>
        <section className="faixa hoje comece" aria-labelledby="comece">
          <div className="convite">
            <h2 id="comece">{t.landing.startHeading}</h2>
            <p className="tema" lang={lang}>{prompt.theme}</p>
            {signIn("end")}
          </div>
          <div className="papel">
            <h3>{t.landing.todaysConstraints}</h3>
            <ol className="regras">
              {prompt.constraints.map((constraint) => (
                <li key={constraint} lang={lang}>{constraint}</li>
              ))}
            </ol>
          </div>
        </section>
      </main>
    </>
  );
}

/** One thing the writer feels, then what happens here. */
function Moment({ heading, text, children }: { heading: string; text: string; children?: ReactNode }) {
  return (
    <section className="faixa hoje momento">
      <h2>{heading}</h2>
      <div className="papel">
        {children}
        <p>{text}</p>
      </div>
    </section>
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
        {text.until ? (text.sent ? t.sent : t.draft)(deadline(text.until, now)) : t.noDeadline} {text.sent && free && t.free}
      </p>
      <Link to={`/textos/${text.id}`}>{t.go}</Link>
    </div>
  );
}

/** How the last version did, and the one thing to do next. */
function NextStep({ textId, latest }: { textId: number; latest: NonNullable<NonNullable<SignedIn["today"]["text"]>["latest"]> }) {
  const t = useStrings();
  const { number, score, changed, reading } = latest;
  const [to, label] = reading
    ? [here(number, { ver: "critica" }), t.versions.seeRoast]
    : changed
      ? [here(DRAFT), t.texts.continueDraft]
      : score
        ? [here(number, { ver: "critica" }), t.texts.toRoast]
        : [here(number), t.versions.ask(number)];
  return (
    <div className="seguir">
      <p>
        <strong>{t.versions.name(number)}</strong>:{" "}
        {reading ? t.versions.beingRead : score ? t.roast.score(score.met, score.total) : t.versions.noRoast}.{" "}
        {changed && t.versions.draftChanged(number)}
      </p>
      <Link to={`/textos/${textId}${to}`} className="btn">
        {label}
      </Link>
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
      {text && <p>{stateLabel(text.state, t, prompt.day)}</p>}
      {!waived && !locked && (
        <Terms sent={!!text?.latest} freeLeft={user.freeLeft} planLeft={user.planLeft} credits={user.credits} now={prompt.day} startBy={text ? null : prompt.closesAt} />
      )}
      {locked && text.latest && (
        <p>
          <Link to={`/textos/${text.id}?versao=${text.latest.number}`}>{t.texts.toLocked}</Link>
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
  // Once sent, the text goes on at its own page, beside its roast. A refused send keeps the editor, with what was typed.
  if (locked || (text?.latest && !outcome)) {
    return (
      <PromptPlane prompt={prompt}>
        <h2 className="titulo">{text.latest?.title || t.untitled}</h2>
        {!locked && text.latest && <NextStep textId={text.id} latest={text.latest} />}
        <div className="estado">{status}</div>
        <Constraints prompt={prompt} />
      </PromptPlane>
    );
  }
  const draft = text ?? { title: "", body: "" };
  const next = (text?.latest?.number ?? 0) + 1;
  return <Editor key={prompt.id} userId={user.id} prompt={prompt} draft={draft} outcome={outcome} status={status} next={next} />;
}
