import { useEffect, useRef, useState } from "react";
import {
  data,
  Form,
  Link,
  redirect,
  type ShouldRevalidateFunctionArgs,
  useLocation,
  useNavigate,
  useNavigation,
  useRevalidator,
} from "react-router";

import { getUser, requireUser } from "~/auth/auth.server";
import { countryContext, envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { PACK } from "~/credits/pack";
import { PLANS, type Plan } from "~/credits/plans";
import { currentPlan, sellsPlans } from "~/credits/subscriptions.server";
import { sellsCredits } from "~/credits/purchases.server";
import { MAX_REASON, PAID_MAX_BODY } from "~/domain/limits";
import type { CheckResult } from "~/domain/checks";
import { type ShownPrompt, shownPrompt } from "~/domain/prompt";
import { countCodePoints, normalizeText } from "~/domain/text";
import { saoPauloDay, saoPauloMidnight } from "~/prompts/queue.server";
import { ReminderOffer } from "~/reminder/offer";
import { mailSettings } from "~/reminder/reminder.server";
import { dislikeIntent, isRoastIntent, listRoasts, roastIntent, type ShownRoast, voteIntent } from "~/roast/roast.server";
import { capitalized, RoastView, singleRoasts, verdictsOf } from "~/roast/roast-view";
import { reloadOnReopening } from "~/roast/reopening";
import { RoastWait } from "~/roast/roast-wait";
import { Constraints, PromptPlane, SavedNote, stateLabel, Terms, TitleField, useDesk, WritingDesk } from "~/texts/editor";
import { keepsPage, orKeepEditor } from "~/texts/editor.client-action";
import { parseEditorForm, readForm, requireFields, requireSameOrigin, runEditorForm, signedOut } from "~/texts/editor.server";
import { appealTakedown, countPublic, type PublishedAs, publicVersion, setPublished } from "~/texts/public.server";
import { type Draft, getText } from "~/texts/texts.server";
import { sameDraft } from "~/texts/use-draft";
import { ContinueFrom, DRAFT, here, type Shown, type Stop, Tabs, Trail, Work } from "~/texts/versions";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/textos.$id";

export const meta = ({ matches, loaderData }: Route.MetaArgs) => {
  const t = stringsOf(matches);
  if (!loaderData) return [{ title: t.title.text }];
  const { state, versions, title } = loaderData;
  return [{ title: `${(state.status === "locked" ? versions.at(-1)!.title : title) || t.untitled} · justwrite` }];
};

const DAY_MS = 24 * 60 * 60 * 1000;

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  // A malformed id (NaN) matches no row; someone else's text is a 404 too, so ids reveal nothing.
  const now = new Date();
  const text = await getText(env.DB, user.id, { textId: Number(params.id) }, now);
  if (!text) throw data("Texto não encontrado.", { status: 404 });
  const { prompt, ...rest } = text;
  const held = sellsPlans(env) ? await currentPlan(env.DB, user.id, now) : null;
  const nextMidnight = saoPauloMidnight(saoPauloDay(now)) + DAY_MS;
  return {
    ...rest,
    now,
    userId: user.id,
    author: user.name,
    publicVersion: await publicVersion(env.DB, text.id),
    ...(await listRoasts(env.DB, user.id, text.id, now)),
    credits: await settleCredits(env.DB, user.id, now),
    // As on the credits page, only Brazil can buy.
    sells: sellsCredits(env) && (context.get(countryContext) ?? "BR") === "BR",
    sellsPlans: sellsPlans(env),
    plan: held && { name: held.plan, daily: held.daily, unpaid: held.unpaid, tomorrow: held.paidUntil.getTime() > nextMidnight },
    mail: await mailSettings(env.DB, user.id, now),
    // Set when the text closes before the next free roast comes.
    locksFirst: text.state.status === "open" && text.state.locksAt.getTime() <= nextMidnight ? text.state.locksAt : undefined,
    publicCount: await countPublic(env.DB, prompt.id),
    prompt: shownPrompt(prompt),
  };
}

/** What each publishing button makes of the text. */
const PUBLISHING: Record<string, PublishedAs | null> = {
  "publicar-com-nome": "name",
  "publicar-anonimo": "anonymous",
  recolher: null,
};

export async function action({ request, context, params }: Route.ActionArgs) {
  const env = context.get(envContext);
  requireSameOrigin(request, env);
  const user = await getUser(request, env);
  const fields = await readForm(request);
  if (!user) {
    if (fields.intent === "enviar" || fields.intent === "salvar") return signedOut(parseEditorForm(fields));
    throw redirect("/");
  }
  if (fields.intent === "votar") {
    const outcome = await voteIntent(context, user.id, params.id, fields);
    if (!outcome) throw data("Texto não encontrado.", { status: 404 });
    return { intent: "votar" as const, outcome };
  }
  if (fields.intent === "nao-ajudou") {
    const outcome = await dislikeIntent(context, user.id, params.id, fields);
    if (!outcome) throw data("Texto não encontrado.", { status: 404 });
    return { intent: "nao-ajudou" as const, outcome };
  }
  if (Object.hasOwn(PUBLISHING, fields.intent)) {
    requireFields(fields, ["intent"]);
    const done = await setPublished(env.DB, user.id, Number(params.id), PUBLISHING[fields.intent], new Date());
    if (!done) throw data("Texto não encontrado.", { status: 404 });
    return null;
  }
  if (fields.intent === "contestar") {
    requireFields(fields, ["intent", "motivo"]);
    const reason = normalizeText(fields.motivo).trim();
    if (countCodePoints(reason) > MAX_REASON) throw data("Pedido inválido.", { status: 400 });
    // False on a second click: the page then shows that the request is already in.
    await appealTakedown(env.DB, user.id, Number(params.id), reason);
    return null;
  }
  if (!isRoastIntent(fields.intent)) {
    const saved = await runEditorForm(context, user.id, parseEditorForm(fields));
    // The new version has its own address, where its roast can be asked for.
    if ("sent" in saved.result) throw redirect(`/textos/${saved.result.sent.textId}${here(saved.result.sent.number)}`);
    return saved;
  }
  const outcome = await roastIntent(context, user.id, params.id, fields);
  if (!outcome) throw data("Texto não encontrado.", { status: 404 });
  return { intent: "roast" as const, outcome };
}

export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  const intent = form.get("intent");
  return orKeepEditor(serverAction, () => {
    if (intent === "contestar" || Object.hasOwn(PUBLISHING, String(intent))) {
      return { intent: "publicar" as const, outcome: { error: "not_saved" as const } };
    }
    if (intent !== "enviar" && intent !== "salvar") {
      const error = String(intent).startsWith("roast") ? ("roast_unknown" as const) : ("not_sent" as const);
      return { intent: "roast" as const, outcome: { error } };
    }
    const draft = { title: String(form.get("title")), body: String(form.get("body")) };
    return { intent: "enviar" as const, draft, result: { error: "not_sent" as const } };
  });
}

/** Offline, another version is still on the page: asking the server for it would only bring the error page. */
const movesOffline = ({ currentUrl, nextUrl, formMethod }: ShouldRevalidateFunctionArgs) =>
  !formMethod && !navigator.onLine && currentUrl.pathname === nextUrl.pathname;

export const shouldRevalidate = (args: ShouldRevalidateFunctionArgs) =>
  !keepsPage(args) && !movesOffline(args) && args.defaultShouldRevalidate;

const READING_POLL_MS = 4000;

/** The version a roast is reading now: asked for on this page, or before it was loaded. */
function useReading(onLoad: number | undefined): { reading?: number; asked?: number } {
  const { formData } = useNavigation();
  const { revalidate } = useRevalidator();
  const asked = String(formData?.get("intent")).startsWith("roast") ? Number(formData?.get("version")) : undefined;
  const waiting = onLoad !== undefined && asked === undefined;
  useEffect(() => {
    if (!waiting) return;
    // Offline, a reload of the data would put the error page in place of the editor.
    const timer = setInterval(() => navigator.onLine && revalidate(), READING_POLL_MS);
    return () => clearInterval(timer);
  }, [waiting, revalidate]);
  return { reading: asked ?? onLoad, asked };
}

/** Past the hourly cap, the button for a paid roast comes back by itself. Timed from the server's clock, not the reader's. */
function useReopening(at: Date | undefined, now: Date) {
  const { revalidate } = useRevalidator();
  useEffect(() => (at ? reloadOnReopening(at.getTime() - now.getTime(), revalidate) : undefined), [at, now, revalidate]);
}

/**
 * An action's outcome, also after the data reloads, which drops it (as the wait for a roast does every
 * few seconds). It lasts until the writer goes elsewhere or sends something: both change the address's key.
 */
function useKept<Outcome>(outcome: Outcome | undefined): Outcome | undefined {
  const { key } = useLocation();
  const [kept, setKept] = useState<{ outcome: Outcome; key: string }>();
  if (outcome && (kept?.outcome !== outcome || kept.key !== key)) setKept({ outcome, key });
  return outcome ?? (kept?.key === key ? kept.outcome : undefined);
}

// Returns nothing: scrollIntoView gives a promise in newer browsers, and an effect must not.
const reveal = (element: Element | null): void => {
  element?.scrollIntoView({ block: "nearest" });
};

/** Asking for a roast shows the wait, where the roast will be; if it fails, the error comes into view instead. */
function useShowWait(asked: number | undefined, failure: object | undefined) {
  useEffect(() => {
    if (asked !== undefined) reveal(document.querySelector(".espera"));
  }, [asked]);
  useEffect(() => {
    // The failure arrives while the wait is still up; its message only once the request is over.
    if (failure && asked === undefined) reveal(document.querySelector(".lado [role=alert], .recusa"));
  }, [failure, asked]);
}

/**
 * A roast that arrives while its version is on screen takes the wait's place and the focus. Anywhere
 * else the writer is left alone: this returns its version until they go there, for a notice.
 */
function useArrival(newest: ShownRoast | undefined, shown: Shown): number | undefined {
  const seen = useRef(newest?.id);
  const [arrived, setArrived] = useState<number>();
  useEffect(() => {
    if (!newest || newest.id === seen.current) return;
    seen.current = newest.id;
    if (newest.versionNumber !== shown) return setArrived(newest.versionNumber);
    const roast = document.getElementById(`roast-${newest.id}`);
    roast?.scrollIntoView();
    roast?.focus({ preventScroll: true });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    roast?.querySelectorAll(".vereditos li").forEach((square, i) => {
      square.animate({ transform: ["scale(0)", "none"] }, { duration: 300, delay: i * 90, fill: "backwards", easing: "ease-out" });
    });
  }, [newest, shown]);
  useEffect(() => {
    if (arrived === shown) setArrived(undefined);
  }, [arrived, shown]);
  return arrived === shown ? undefined : arrived;
}

/** The address, already the next one while its data loads: moving between versions needs nothing from the server. */
function useAddress(): URLSearchParams {
  const { search, pathname } = useLocation();
  const { location: next, formData } = useNavigation();
  return new URLSearchParams(next?.pathname === pathname && !formData ? next.search : search);
}

/** The plan the user holds. unpaid: its month is not confirmed. tomorrow: it still covers roasts after midnight. */
type Held = { name: Plan; daily: number; unpaid: boolean; tomorrow: boolean };

/**
 * Out of roasts: what another would settle about this version, the price of more, and when the next free one comes.
 * roasted: the version has a roast already, so what is left is to rewrite it. locksFirst: waiting does not help,
 * because the text closes then. plans: given while they are for sale, with the one the user has; the offer then
 * lists those above it beside the pack.
 */
type OfferProps = { shop: string; version: number; roasted: boolean; locksFirst?: Date; plans?: { current: Held | null } };

function Offer({ shop, version, roasted, locksFirst, plans }: OfferProps) {
  const { buying: t } = useStrings();
  const heading = roasted ? t.rewrite : version === 1 ? t.isItGood : t.isItBetter;
  if (plans) return <Choices {...{ shop, heading, roasted, locksFirst }} current={plans.current} />;
  return (
    <div className="pedir oferta-creditos">
      <h3>{heading}</h3>
      <p>
        {roasted ? t.freeUsed : t.answers} {t.pitch(PACK.credits, t.price(PACK))}
      </p>
      <Link to={shop} className="btn">
        {t.buyRoasts(PACK.credits)}
      </Link>
      <p>{locksFirst ? t.waitTooLong(locksFirst) : t.orWait}</p>
    </div>
  );
}

/** The plans above the user's and the pack, each with what it brings and what it costs. */
function Choices({ shop, current, heading, roasted, locksFirst }: Omit<OfferProps, "version" | "plans"> & { current: Held | null; heading: string }) {
  const { buying: t, plans: p } = useStrings();
  const names = Object.keys(PLANS) as Plan[];
  const higher = names.slice(current ? names.indexOf(current.name) + 1 : 0);
  // The free one and the plan's.
  const daily = current ? 1 + current.daily : 1;
  const price = (amount: number) => <b>{t.price({ ...PACK, amount }).replace(/,00$|\.00$/, "")}</b>;
  return (
    <div className="pedir oferta-creditos">
      <h3>{heading}</h3>
      <p>{!current ? p.outFree(roasted) : current.unpaid ? `${roasted ? t.freeUsed : t.answers} ${p.unpaid}` : p.outAll(roasted, daily)}</p>
      <ul className="niveis">
        {higher.map((name) => (
          <li key={name}>
            <div>
              <h4>{p.names[name]}</h4>
              <p>
                {p.what(PLANS[name].daily)}
                {current && `. ${p.replaces(p.names[current.name])}`}
              </p>
            </div>
            <p className="preco">
              {price(PLANS[name].amount)} {p.aMonth}
            </p>
            <Link to={shop} className="btn" aria-label={p.to(current ? p.change : p.subscribe, p.names[name])}>
              {current ? p.change : p.subscribe}
            </Link>
          </li>
        ))}
        <li>
          <div>
            <h4>{p.pack}</h4>
            <p>{p.packWhat(PACK.credits)}</p>
          </div>
          <p className="preco">
            {price(PACK.amount)} {p.once}
          </p>
          <Link to={shop} className={higher.length ? "btn vazado" : "btn"} aria-label={t.buyRoasts(PACK.credits)}>
            {p.buy}
          </Link>
        </li>
      </ul>
      <p>{locksFirst ? t.waitTooLong(locksFirst) : current?.tomorrow ? p.wait(daily, p.names[current.name]) : t.orWait}</p>
    </div>
  );
}

/** The way to a version's roast: one button for that version, what it costs, and why not when it can't be asked for. */
function AskForRoast(props: {
  version: number;
  latest: number;
  open: boolean;
  reading?: number;
  freeLeft: number;
  /** Roasts today that their plan still covers. */
  planLeft: number;
  /** When the hourly cap on paid roasts allows another; undefined while it does. */
  paidAgainAt?: Date;
  /** The refusal on the page already gives that time. */
  told: boolean;
  /** The refusal on the page already says there are no credits. */
  broke: boolean;
  balance: number;
  again: boolean;
  /** Where to buy credits, when they are for sale and would pay for this version. */
  shop?: string;
  plans?: { current: Held | null };
  locksFirst?: Date;
}) {
  const { version, latest, reading, freeLeft, planLeft, paidAgainAt, balance } = props;
  const t = useStrings();
  if (!props.open) return props.again ? null : <p>{t.versions.askingClosed}</p>;
  if (reading !== undefined) return <p>{t.versions.readingOther(reading)}</p>;
  if (freeLeft === 0 && paidAgainAt) {
    return (
      <p>
        {t.errors.no_free_left} {!props.told && `${t.errors.no_paid_left} ${t.versions.paidAgain(paidAgainAt)} `}
        {balance < 1 && planLeft < 1 && !props.broke && t.errors.no_credits}
      </p>
    );
  }
  if (freeLeft === 0 && planLeft === 0 && balance < 1) {
    if (props.shop) return <Offer shop={props.shop} version={version} roasted={props.again} locksFirst={props.locksFirst} plans={props.plans} />;
    return (
      <p>
        {t.errors.no_free_left} {!props.broke && t.errors.no_credits}
      </p>
    );
  }
  const free = freeLeft > 0;
  const label = (props.again ? t.versions.askAnother : t.versions.ask)(version);
  const cost = free ? t.versions.usesFree : planLeft > 0 ? t.versions.usesPlan(planLeft) : balance === 1 ? t.versions.usesLastCredit : t.versions.usesCredit(balance);
  return (
    <Form method="post" action={here(version, { ver: "critica" })} replace preventScrollReset className="pedir">
      <input type="hidden" name="version" value={version} />
      <button type="submit" name="intent" value={free ? "roast" : "roast-pago"} className={props.again ? "btn vazado" : "btn"}>
        {free || planLeft > 0 ? label : t.versions.askPaid(label)}
      </button>
      <p>
        {cost} {version < latest && t.versions.newer(latest)}
      </p>
    </Form>
  );
}

/** The buttons that share a text, behind a toggle: first what others will see, then how to sign it. */
function Publish({ version, author, failed }: { version: number; author: string; failed: boolean }) {
  const t = useStrings();
  const { search } = useLocation();
  return (
    <details>
      <summary className="lk">{t.publishing.publish}</summary>
      <Form method="post" action={search} replace preventScrollReset>
        <p>{t.publishing.what(version)}</p>
        <div className="acoes">
          <button type="submit" name="intent" value="publicar-com-nome" className="btn">
            {t.publishing.signAs(author)}
          </button>
          <button type="submit" name="intent" value="publicar-anonimo" className="btn vazado">
            {t.publishing.anonymously}
          </button>
        </div>
      </Form>
      {failed && <p role="alert">{t.errors.not_saved}</p>}
    </details>
  );
}

/** Who reads the text, and the way to change it. Publishing says what others will see, and asks how to sign it. */
function Publishing({ text, failed }: { text: Route.ComponentProps["loaderData"]; failed: boolean }) {
  // version: the one others read; null when none met every constraint.
  const { id, prompt, author, state, reading, published, publicVersion: version, moderation, appealed } = text;
  const t = useStrings();
  const { search } = useLocation();
  const problem = failed && <p role="alert">{t.errors.not_saved}</p>;
  // A report the AI did not act on changes nothing for the author.
  if (moderation && moderation !== "pending") {
    if (appealed) return <p>{moderation === "hidden" ? t.publishing.appealed : t.publishing.appealDenied}</p>;
    return (
      <div className="publicacao">
        <p>{t.publishing[moderation]}</p>
        <details className="nao-ajudou">
          <summary>{t.publishing.appeal}</summary>
          <Form method="post" action={search} replace preventScrollReset>
            <label htmlFor="motivo">{t.publishing.appealWhy}</label>
            <textarea id="motivo" name="motivo" rows={3} maxLength={MAX_REASON} />
            <p>{t.publishing.appealOnce}</p>
            <button type="submit" name="intent" value="contestar" className="btn vazado">
              {t.publishing.sendAppeal}
            </button>
          </Form>
        </details>
        {problem}
      </div>
    );
  }
  // A roast asked for before the lock may still find a version that qualifies.
  const late = state.status === "locked" && reading === undefined;
  if (version === null) return <p>{late ? t.publishing.tooLate : t.publishing.notYet}</p>;
  if (published) {
    return (
      <Form method="post" action={search} replace preventScrollReset className="publicacao">
        <p>
          {published === "name" ? t.publishing.public(author) : t.publishing.publicAnonymous} {t.publishing.showing(version)} <Link to={`/temas/${prompt.id}/${id}`}>{t.publishing.see}</Link>
        </p>
        <button type="submit" name="intent" value="recolher" className="lk">
          {t.publishing.withdraw}
        </button>
        {problem}
      </Form>
    );
  }
  return (
    <div className="publicacao">
      <p>{t.publishing.private}</p>
      <Publish version={version} author={author} failed={failed} />
    </div>
  );
}

/** What to do with a roast just read: rewrite and, when the version met everything, let others read it. */
function AfterRoast({ text, version, failed }: { text: Route.ComponentProps["loaderData"]; version: number; failed: boolean }) {
  const t = useStrings();
  const open = text.state.status !== "locked";
  const qualifies = version === text.publicVersion && (!text.moderation || text.moderation === "pending");
  if (!open && !qualifies) return null;
  return (
    <div className="seguir">
      {open && (
        <Link to={here(DRAFT)} className="btn">
          {t.versions.rewrite}
        </Link>
      )}
      {qualifies && (
        <div className="publicacao">
          <p>{text.published ? (text.published === "name" ? t.publishing.public(text.author) : t.publishing.publicAnonymous) : t.publishing.canPublish(version)}</p>
          {text.published ? (
            <Link to={`/temas/${text.prompt.id}/${text.id}`}>{t.publishing.see}</Link>
          ) : (
            <Publish version={version} author={text.author} failed={failed} />
          )}
        </div>
      )}
    </div>
  );
}

/** A version no roast has read: what code already knows of it, so a slip can be fixed before the day's roast is used. */
function Unread(props: { version: { number: number; checks: CheckResult[] }; justSent: boolean; open: boolean; prompt: ShownPrompt }) {
  const { version, open, prompt } = props;
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  const { checks } = version;
  const missed = checks.flatMap((check, i) => (check.passed ? [] : [{ i, detail: check.detail }]));
  return (
    <>
      <h2>{(props.justSent ? t.versions.sent : t.versions.noRoastYet)(version.number)}</h2>
      <p>{t.versions.checked(checks.length - missed.length, checks.length, prompt.constraints.length - checks.length)}</p>
      {missed.length > 0 && (
        <>
          <ul className="checks" lang={lang}>
            {missed.map(({ i, detail }) => (
              <li key={i}>
                <p className="r">
                  {i + 1}. {prompt.constraints[i]}
                </p>
                <p className="ev">{capitalized(detail)}.</p>
              </li>
            ))}
          </ul>
          {open && (
            <p>
              <Link to={here(DRAFT)} className="lk">
                {t.versions.fixFirst}
              </Link>
            </p>
          )}
        </>
      )}
    </>
  );
}

/** A draft that can't be sent any more: kept to read and copy, no editor. */
function KeptDraft({ loaderData }: Route.ComponentProps) {
  const { prompt, state, userId, now } = loaderData;
  const t = useStrings();
  // What was typed after the last save is only in this browser.
  const { title, body } = useDesk({ userId, promptId: prompt.id, draft: loaderData, outcome: undefined }).draft;
  const lang = useLangOf(prompt.language);
  return (
    <>
      <SiteHeader />
      <main>
        <PromptPlane prompt={prompt} compact>
          <p className="titulo" lang={lang}>
            {title || t.untitled}
          </p>
          <div className="estado">
            <p>{stateLabel(state, t, now)}</p>
            <p>
              <Link to={`/temas/${prompt.id}`}>{t.reading.all}</Link>
            </p>
            <p>
              <Link to={`/textos/${loaderData.id}/excluir`}>{t.erasing.link}</Link>
            </p>
          </div>
        </PromptPlane>
        <div className="leitura">
          <section className="lado">
            <Constraints prompt={prompt} />
          </section>
          <div className="borda" aria-hidden="true" />
          <section className="obra" aria-label={t.versions.draft}>
            <Work text={{ title, body }} lang={lang} />
          </section>
        </div>
      </main>
    </>
  );
}

/** Keeps nothing from one text to the next. */
export default function TextPage(props: Route.ComponentProps) {
  const { id, state } = props.loaderData;
  if (state.status === "waived" || state.status === "closed") return <KeptDraft key={id} {...props} />;
  return <TextDesk key={id} {...props} />;
}

function TextDesk({ loaderData, actionData }: Route.ComponentProps) {
  const { id, prompt, state, versions, roasts, now, credits: balance } = loaderData;
  const { reading, asked } = useReading(loaderData.reading);
  const { paidAgainAt } = loaderData;
  useReopening(paidAgainAt, now);
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  const navigate = useNavigate();
  const address = useAddress();
  // Roast, vote and thumbs-down outcomes show beside the version; the editor's go to the editor.
  const notPublished = actionData?.intent === "publicar";
  const beside = actionData && "outcome" in actionData && !notPublished ? actionData : undefined;
  const kept = useKept(beside);
  // Past the hourly cap, a failed request stays on screen with the time of the next, up to date, until it
  // comes. A dropped connection's does not: the reload is what tells whether the roast arrived.
  const lasts = kept?.intent === "roast" && !!paidAgainAt && "error" in kept.outcome && kept.outcome.error !== "roast_unknown";
  const outcome = (beside ?? (lasts ? kept : undefined))?.outcome;
  const failure = outcome && "error" in outcome ? outcome : undefined;
  const editorOutcome = actionData && !("outcome" in actionData) ? actionData : undefined;
  const desk = useDesk({ userId: loaderData.userId, promptId: prompt.id, draft: loaderData, outcome: editorOutcome });
  const [undo, setUndo] = useState<{ version: number; draft: Draft }>();
  const [pointed, setPointed] = useState<{ at: Shown; suggestion: number; quote: string }>();

  const open = state.status !== "locked";
  const latest = versions.at(-1);
  const changed = !!latest && !sameDraft(latest, desk.draft);
  // A locked text opens on what was sent last; its draft is a stop only if part of it was never sent.
  const hasDraft = open || changed;
  const asksFor = versions.find((v) => String(v.number) === address.get("versao"));
  const shown: Shown = asksFor?.number ?? (hasDraft && (open || address.get("versao") === DRAFT) ? DRAFT : latest!.number);
  const version = versions.find((v) => v.number === shown);
  const side = address.get("ver") === "critica" ? "critica" : "texto";

  const roastsOf = (n: number) => singleRoasts(roasts.filter((r) => r.versionNumber === n));
  // Beside the draft, the roast of the latest version that has one.
  const roasted = version ?? [...versions].reverse().find((v) => roastsOf(v.number).length > 0);
  const choices = roasted ? roastsOf(roasted.number) : [];
  const roast = choices.find((r) => String(r.id) === address.get("critica")) ?? choices[0];

  const arrived = useArrival(roasts[0], shown);
  useShowWait(asked, failure);
  const followed = useRef(pointed);
  // Every render: the text may only come on screen after the address changes.
  useEffect(() => {
    if (!pointed || pointed === followed.current) return;
    const target = document.querySelector<HTMLElement>(pointed.at === DRAFT ? "textarea.texto" : "mark.apontado");
    if (!target?.offsetParent) return;
    followed.current = pointed;
    if (!(target instanceof HTMLTextAreaElement)) return reveal(target);
    const from = target.value.indexOf(pointed.quote);
    target.setSelectionRange(from, from + pointed.quote.length);
    target.focus();
  });

  const point = (suggestion: number, quote: string) => {
    // The comparison and, on phones, the roast hide the text the quote is in.
    if (address.has("mudou") || side === "critica") {
      navigate(here(shown, address.has("critica") ? { critica: address.get("critica")! } : {}), { replace: true, preventScrollReset: true });
    }
    setPointed({ at: shown, suggestion, quote });
  };
  const continueFrom = (from: Draft & { number: number }) => {
    if (!sameDraft(from, desk.draft)) {
      setUndo({ version: from.number, draft: desk.draft });
      desk.type({ title: from.title, body: from.body });
    }
    navigate(here(DRAFT));
  };
  // Typing on is the answer to "undo?".
  const undoable = undo && sameDraft(versions[undo.version - 1], desk.draft) ? undo : undefined;

  const roastSummary = (n: number) => {
    const all = roastsOf(n);
    if (reading === n) return t.versions.beingRead;
    if (all.length !== 1) return all.length === 0 ? t.versions.noRoast : t.versions.roasts(all.length);
    const verdicts = verdictsOf(all[0].roast, versions[n - 1].checks);
    return t.versions.score(verdicts.filter((v) => v.met).length, verdicts.length);
  };
  const stops: Stop[] = versions.map((v) => ({
    shown: v.number,
    about: roastSummary(v.number),
    when: t.moment(v.createdAt, now),
  }));
  if (latest && hasDraft) {
    stops.push({
      shown: DRAFT,
      about: open ? t.versions.draft : t.versions.unsent,
      when: changed ? t.versions.changedSince(latest.number) : t.versions.sameAs(latest.number),
    });
  }

  const roastPanel = roasted && roast && (
    <>
      {choices.length > 1 && (
        <Tabs
          label={t.versions.roastOf(roasted.number)}
          items={choices.map((r) => ({
            to: here(shown, { critica: r.id, ver: "critica" }),
            name: r.duel ? t.duel.heading(r.duel.side) : t.versions.roastFrom(t.moment(r.createdAt, now)),
            current: r.id === roast.id,
          }))}
        />
      )}
      {roast.duel && version && (
        <p className="duelo-intro">
          <strong>{t.duel.title}</strong> {roast.duel.chosen ? t.duel.voted(roast.duel.chosen) : t.duel.intro}
        </p>
      )}
      <RoastView
        key={roast.id}
        shown={roast}
        lang={lang}
        constraints={prompt.constraints}
        checks={roasted.checks}
        draft={version ? undefined : desk.draft.body}
        onPoint={point}
      />
    </>
  );
  // Past the hourly cap, a paid request refused says when to ask again, and so does any other that failed
  // while there is no free one. The cap's own refusal is only that, so it goes away once the time comes.
  const capped = failure?.error === "no_paid_left";
  const noneLeft = kept?.intent === "roast" && open && loaderData.freeLeft === 0;
  const tellsWhen = !!failure && !!paidAgainAt && (capped || failure.error === "no_credits" || noneLeft);
  // A roast that failed meanwhile gives back its credit, or the free one, and then the reason no longer holds.
  const broke = failure?.error === "no_credits" && balance < 1 && loaderData.planLeft < 1;
  const over = failure?.error === "no_credits" ? !broke : failure?.error === "no_free_left" && loaderData.freeLeft > 0;
  const refusal = [
    failure && !capped && !over && t.errors[failure.error],
    tellsWhen && `${t.errors.no_paid_left} ${t.versions.paidAgain(paidAgainAt)}`,
  ]
    .filter(Boolean)
    .join(" ");
  const ask = version && latest && (
    <AskForRoast
      version={version.number}
      latest={latest.number}
      open={open}
      reading={reading}
      freeLeft={loaderData.freeLeft}
      planLeft={loaderData.planLeft}
      paidAgainAt={paidAgainAt}
      told={tellsWhen}
      broke={broke}
      balance={balance}
      again={!!roast}
      plans={loaderData.sellsPlans ? { current: loaderData.plan } : undefined}
      locksFirst={loaderData.locksFirst}
      shop={loaderData.sells && countCodePoints(version.body) <= PAID_MAX_BODY ? `/creditos?${new URLSearchParams({ volta: `/textos/${id}?versao=${version.number}` })}` : undefined}
    />
  );
  const phoneTabs = (roastName: string) => (
    <Tabs
      label={t.versions.show}
      className="so-celular"
      items={[
        { to: here(shown), name: t.versions.text, current: side === "texto" },
        { to: here(shown, { ver: "critica" }), name: roastName, current: side === "critica" },
      ]}
    />
  );
  const comparing = (first: string, before: number) => (
    <Tabs
      label={t.versions.show}
      items={[
        { to: here(shown), name: first, current: !address.has("mudou") },
        { to: here(shown, { mudou: "1" }), name: t.versions.whatChanged(before), current: address.has("mudou") },
      ]}
    />
  );

  const showing = () => {
    if (version && reading === version.number) {
      return (
        <>
          {refusal && asked === undefined && (
            <p role="alert" className="recusa">
              {refusal}
            </p>
          )}
          <RoastWait title={version.title} body={version.body} seed={id * 100 + version.number} canWrite={open} />
        </>
      );
    }
    if (version) {
      const before = versions[version.number - 2];
      return (
        <>
          {roast && phoneTabs(t.versions.roast)}
          <div className="leitura" data-ver={roast && side}>
            <section className={roast ? "lado critico" : "lado"} aria-label={t.versions.roastOf(version.number)}>
              {refusal && <p role="alert">{refusal}</p>}
              {roastPanel || <Unread version={version} justSent={open && version === latest} open={open} prompt={prompt} />}
              {roast && <AfterRoast text={loaderData} version={version.number} failed={notPublished} />}
              {ask}
              {!roast && <Constraints prompt={prompt} />}
            </section>
            <div className="borda" aria-hidden="true" />
            <section className="obra" aria-label={t.versions.name(version.number)}>
              <div className="barra">
                {before ? comparing(t.versions.name(version.number), before.number) : <strong>{t.versions.name(version.number)}</strong>}
                {open && <ContinueFrom promptId={prompt.id} version={version} onContinue={() => continueFrom(version)} />}
              </div>
              <Work
                text={version}
                lang={lang}
                before={address.has("mudou") ? before : undefined}
                quotes={roast?.roast.sugestoes.map((s) => s.trecho)}
                pointed={pointed?.at === shown ? pointed.suggestion : undefined}
              />
            </section>
          </div>
        </>
      );
    }
    if (!open) {
      return (
        <div className="leitura">
          <section className="lado">
            <h2>{t.versions.unsentHeading}</h2>
            <p>{t.versions.unsentWhy}</p>
          </section>
          <div className="borda" aria-hidden="true" />
          <section className="obra" aria-label={t.versions.unsent}>
            <div className="barra">{comparing(t.versions.unsent, latest!.number)}</div>
            <Work text={desk.draft} lang={lang} before={address.has("mudou") ? latest : undefined} />
          </section>
        </div>
      );
    }
    const rules = address.get("apoio") === "restricoes" || !roastPanel;
    return (
      <>
        {roastPanel && phoneTabs(t.versions.roastAndRules)}
        <WritingDesk
          desk={desk}
          prompt={prompt}
          next={(latest?.number ?? 0) + 1}
          unchanged={!!latest && !changed}
          view={roastPanel ? side : undefined}
          notice={
            latest && (
              <>
                <p>{(changed ? t.versions.draftChanged : t.versions.draftSame)(latest.number)}</p>
                {!changed && reading === undefined && roastsOf(latest.number).length === 0 && (
                  <Link to={here(latest.number)}>{t.versions.ask(latest.number)}</Link>
                )}
              </>
            )
          }
          aside={
            roastPanel && roasted ? (
              <section className={rules ? "lado" : "lado critico"} aria-label={t.versions.roastAndRules}>
                <Tabs
                  label={t.versions.show}
                  items={[
                    { to: here(DRAFT, { ver: "critica" }), name: t.versions.roastOf(roasted.number), current: !rules },
                    { to: here(DRAFT, { apoio: "restricoes", ver: "critica" }), name: t.editor.constraints, current: rules },
                  ]}
                />
                {rules ? <Constraints prompt={prompt} draft={desk.draft} /> : roastPanel}
              </section>
            ) : (
              <Constraints prompt={prompt} draft={desk.draft} />
            )
          }
        />
      </>
    );
  };

  return (
    <>
      <SiteHeader />
      <main>
        {latest && <ReminderOffer mail={loaderData.mail} />}
        <PromptPlane prompt={prompt} compact={versions.length > 0}>
          {shown === DRAFT && open ? (
            <TitleField desk={desk} language={prompt.language} />
          ) : (
            <p className="titulo" lang={lang}>
              {(open ? desk.draft.title : latest!.title) || t.untitled}
            </p>
          )}
          <div className="estado">
            <p>{stateLabel(state, t, now)}</p>
            {!latest && <Terms sent={false} freeLeft={loaderData.freeLeft} planLeft={loaderData.planLeft} credits={balance} now={now} />}
            {open && <SavedNote desk={desk} />}
            {latest && <Publishing text={loaderData} failed={notPublished} />}
            {latest && loaderData.publicCount > 0 && (
              <p>
                <Link to={`/temas/${prompt.id}`}>{t.reading.toTheme(loaderData.publicCount)}</Link>
              </p>
            )}
            <p>
              <Link to={`/textos/${id}/excluir`}>{t.erasing.link}</Link>
            </p>
          </div>
        </PromptPlane>
        <div className="versoes">
          {stops.length > 0 && <Trail stops={stops} shown={shown} />}
          <div className="recado" role="status">
            {reading !== undefined && reading !== shown && <p>{t.versions.readingVersion(reading)}</p>}
            {arrived !== undefined && (
              <p>
                {t.versions.ready(arrived)} <Link to={here(arrived, { ver: "critica" })}>{t.versions.seeRoast}</Link>
              </p>
            )}
            {shown === DRAFT && open && undoable && (
              <p>
                {t.versions.continued(undoable.version)}{" "}
                <button
                  type="button"
                  className="lk"
                  onClick={() => {
                    desk.type(undoable.draft);
                    setUndo(undefined);
                  }}
                >
                  {t.versions.undo}
                </button>
              </p>
            )}
          </div>
          {showing()}
        </div>
      </main>
    </>
  );
}
