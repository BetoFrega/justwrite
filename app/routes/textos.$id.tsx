import { useEffect, useRef } from "react";
import { data, Form, redirect, type ShouldRevalidateFunctionArgs, useNavigation, useRevalidator } from "react-router";

import { getUser, requireUser } from "~/auth/auth.server";
import { envContext } from "~/context";
import { settleCredits } from "~/credits/credits.server";
import { constraintTexts, wordRange } from "~/domain/prompt";
import { dislikeIntent, isRoastIntent, listRoasts, roastIntent, voteIntent } from "~/roast/roast.server";
import { DuelView, RoastView } from "~/roast/roast-view";
import { RoastWait } from "~/roast/roast-wait";
import { Constraints, Editor, PromptPlane, stateLabel } from "~/texts/editor";
import { keepsPage, orKeepEditor } from "~/texts/editor.client-action";
import { parseEditorForm, readForm, requireSameOrigin, runEditorForm, signedOut } from "~/texts/editor.server";
import { getText } from "~/texts/texts.server";
import { SiteHeader } from "~/ui/site-header";
import { stringsOf } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { Route } from "./+types/textos.$id";

export const meta = ({ matches }: Route.MetaArgs) => [{ title: stringsOf(matches).title.text }];

export async function loader({ request, context, params }: Route.LoaderArgs) {
  const env = context.get(envContext);
  const user = await requireUser(request, env);
  // A malformed id (NaN) matches no row; someone else's text is a 404 too, so ids reveal nothing.
  const now = new Date();
  const text = await getText(env.DB, user.id, { textId: Number(params.id) }, now);
  if (!text) throw data("Texto não encontrado.", { status: 404 });
  const { prompt, ...rest } = text;
  return {
    ...rest,
    userId: user.id,
    ...(await listRoasts(env.DB, user.id, text.id, now)),
    credits: await settleCredits(env.DB, user.id, now),
    prompt: {
      id: prompt.id,
      language: prompt.language,
      theme: prompt.theme,
      constraints: constraintTexts(prompt, prompt.language),
      wordRange: wordRange(prompt),
    },
  };
}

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
  if (!isRoastIntent(fields.intent)) return runEditorForm(context, user.id, parseEditorForm(fields));
  const outcome = await roastIntent(context, user.id, params.id, fields);
  if (!outcome) throw data("Texto não encontrado.", { status: 404 });
  return { intent: "roast" as const, outcome };
}

export async function clientAction({ request, serverAction }: Route.ClientActionArgs) {
  const form = await request.clone().formData();
  const intent = form.get("intent");
  return orKeepEditor(serverAction, () => {
    if (intent !== "enviar" && intent !== "salvar") {
      const error = String(intent).startsWith("roast") ? ("roast_unknown" as const) : ("not_sent" as const);
      return { intent: "roast" as const, outcome: { error } };
    }
    const draft = { title: String(form.get("title")), body: String(form.get("body")) };
    return { intent: "enviar" as const, draft, result: { error: "not_sent" as const } };
  });
}

export const shouldRevalidate = ({ actionResult, defaultShouldRevalidate }: ShouldRevalidateFunctionArgs) =>
  !keepsPage({ actionResult }) && defaultShouldRevalidate;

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

const typing = () => !!document.activeElement?.matches(".titulo, .texto");

/** Asking for a roast shows the wait, where the roast will be; if it fails, the error comes into view instead. */
function useShowWait(asked: number | undefined, failure: object | undefined) {
  useEffect(() => {
    if (asked !== undefined && !typing()) document.querySelector(".espera")?.scrollIntoView();
  }, [asked]);
  useEffect(() => {
    if (failure && !typing()) document.getElementById("versoes")?.scrollIntoView();
  }, [failure]);
}

/** Brings a roast that just arrived into view, unless the writer is typing: then the notice says it is ready. */
function useShowNewRoast(newest: number | undefined) {
  const shown = useRef(newest);
  useEffect(() => {
    if (newest === undefined || newest === shown.current) return;
    shown.current = newest;
    if (typing()) return;
    const roast = document.getElementById(`roast-${newest}`);
    // A duel starts at its introduction, above the first of its two roasts.
    (roast?.closest(".duelo") ?? roast)?.scrollIntoView();
    roast?.focus({ preventScroll: true });
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    roast?.querySelectorAll(".vereditos li").forEach((square, i) => {
      square.animate({ transform: ["scale(0)", "none"] }, { duration: 300, delay: i * 90, fill: "backwards", easing: "ease-out" });
    });
  }, [newest]);
}

const freeFormId = (version: number) => `roast-gratis-${version}`;

/** Beside the send button, what comes after the latest version: ask for its roast, wait for it, or read it. */
function NextStep(props: { version: number; reading: boolean; roastId?: number; free: boolean; problem?: string }) {
  const t = useStrings().versions;
  const { version, roastId } = props;
  if (props.reading) {
    return (
      <p className="lendo">
        <b>{t.reading}</b> {t.wait}
      </p>
    );
  }
  if (roastId !== undefined && !props.problem) {
    return (
      <p>
        {t.ready(version)} <a href={`#roast-${roastId}`}>{t.seeRoast}</a>
      </p>
    );
  }
  return (
    <>
      <p>{props.problem ?? t.sent(version)}</p>
      {props.free ? (
        <button type="submit" form={freeFormId(version)} name="intent" value="roast" className="btn destaque">
          {t.freeRoast}
        </button>
      ) : (
        <a href={`#versao-${version}`}>{t.see}</a>
      )}
    </>
  );
}

export default function TextPage({ loaderData, actionData }: Route.ComponentProps) {
  const { prompt, state, versions, roasts, freeLeft, paidLeft, credits: balance } = loaderData;
  const { reading, asked } = useReading(loaderData.reading);
  // Newest first, as listRoasts gives them.
  useShowNewRoast(roasts[0]?.id);
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  // Roast, vote and thumbs-down outcomes show above the versions; the editor's go to the editor.
  const roastOutcome = actionData && "outcome" in actionData ? actionData.outcome : undefined;
  const editorOutcome = actionData && !("outcome" in actionData) ? actionData : undefined;
  useShowWait(asked, roastOutcome && "error" in roastOutcome ? roastOutcome : undefined);
  const latest = versions.at(-1);
  const roastOfLatest = roasts.find((r) => r.versionNumber === latest?.number);
  const nextStep = latest && (
    <NextStep
      version={latest.number}
      reading={reading !== undefined}
      roastId={roastOfLatest?.id}
      free={freeLeft > 0}
      problem={roastOutcome && "error" in roastOutcome ? t.errors[roastOutcome.error] : undefined}
    />
  );
  return (
    <>
      <SiteHeader nav>
        <span>{t.credits(balance)}</span>
      </SiteHeader>
      <main>
        {state.status === "locked" ? (
          <PromptPlane prompt={prompt}>
            <h2 className="titulo">{loaderData.title || t.untitled}</h2>
            <div className="estado">
              <p>{stateLabel(state, t)}</p>
            </div>
            <Constraints prompt={prompt} />
          </PromptPlane>
        ) : (
          <Editor
            key={loaderData.id}
            userId={loaderData.userId}
            prompt={prompt}
            draft={loaderData}
            outcome={editorOutcome}
            status={<p>{stateLabel(state, t)}</p>}
            notice={latest && { of: latest, node: nextStep }}
          />
        )}
        <section className="versoes" aria-labelledby="versoes">
          <h2 id="versoes">{t.versions.heading}</h2>
          {roastOutcome && "error" in roastOutcome && <p role="alert">{t.errors[roastOutcome.error]}</p>}
          {versions.length === 0 && <p>{t.versions.none}</p>}
          {versions.map((version) => (
            <article key={version.number} id={`versao-${version.number}`}>
              <div className="versao">
                <div>
                  <h3>{t.versions.name(version.number, version.title)}</h3>
                  <p>{t.versions.sentAt(t.dateTime(version.createdAt))}</p>
                  <details>
                    <summary>{t.versions.read}</summary>
                    <p className="corpo" lang={lang}>{version.body}</p>
                  </details>
                </div>
                <div className="acoes">
                  {state.status === "open" && freeLeft > 0 && (
                    <Form method="post" id={freeFormId(version.number)} preventScrollReset>
                      <input type="hidden" name="version" value={version.number} />
                      <button type="submit" name="intent" value="roast" disabled={reading !== undefined} className="btn vazado">
                        {reading === version.number ? t.versions.reading : t.versions.freeRoast}
                      </button>
                    </Form>
                  )}
                  {state.status === "open" && freeLeft === 0 && paidLeft > 0 && (
                    <Form method="post" preventScrollReset>
                      <input type="hidden" name="version" value={version.number} />
                      <button type="submit" name="intent" value="roast-pago" disabled={balance < 1 || reading !== undefined} className="btn">
                        {reading === version.number
                          ? t.versions.reading
                          : balance < 1
                            ? t.versions.noCredits
                            : t.versions.paidRoast}
                      </button>
                    </Form>
                  )}
                </div>
              </div>
              {reading === version.number && (
                <RoastWait
                  title={version.title}
                  body={version.body}
                  seed={loaderData.id * 100 + version.number}
                  canWrite={state.status === "open"}
                />
              )}
              {roasts
                .filter((r) => r.versionNumber === version.number)
                .map((r) =>
                  r.duel ? (
                    <DuelView key={r.id} duel={r} lang={lang} constraints={prompt.constraints} checks={version.checks} />
                  ) : (
                    <RoastView
                      key={r.id}
                      id={r.id}
                      heading={t.versions.roastFrom(t.dateTime(r.createdAt))}
                      roast={r.roast}
                      disliked={!!r.disliked}
                      lang={lang}
                      constraints={prompt.constraints}
                      checks={version.checks}
                    />
                  ),
                )}
            </article>
          ))}
        </section>
      </main>
    </>
  );
}
