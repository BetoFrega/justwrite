import { Fragment, useEffect, useState } from "react";
import { Form } from "react-router";

import { metSoFar } from "~/domain/checks";
import type { Language } from "~/domain/language";
import type { ShownPrompt } from "~/domain/prompt";
import { countWords } from "~/domain/text";
import type { Strings } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { editorAction } from "./editor.server";
import type { Draft, Refusal, TextState } from "./texts.server";
import { type SaveState, useDraft } from "./use-draft";

export type Outcome = Pick<Awaited<ReturnType<typeof editorAction>>, "draft" | "result">;

export function stateLabel(state: TextState, t: Strings, now: Date): string {
  if (state.status === "waived") return t.state.waived;
  if (state.status === "draft") return t.state.draft(state.closesAt && t.deadline(state.closesAt, now));
  return t.state[state.status](t.deadline(state.status === "closed" ? state.closesAt : state.locksAt, now));
}

/** The roasts the writer has. Before the first send, the deadlines and prices wait behind a toggle. */
export function Terms(props: { sent: boolean; freeLeft: number; planLeft: number; credits: number; now: Date; startBy?: Date | null }) {
  const { sent, freeLeft, planLeft, credits, now, startBy } = props;
  const { deadline, terms: t } = useStrings();
  const more = planLeft > 0 ? t.plan(planLeft) : credits > 0 ? t.extra(credits) : t.tomorrow;
  return (
    <>
      <p>
        {freeLeft > 0 ? t.free : t.freeUsed} {sent && more}
      </p>
      {!sent && (
        <details>
          <summary>{t.details}</summary>
          {startBy && <p>{t.startBy(deadline(startBy, now))}</p>}
          <p>{t.window}</p>
          <p>{more}</p>
        </details>
      )}
    </>
  );
}

/** The yellow plane with the theme, its cobalt edge, and the writer's side beside it. compact: the text's page, where the versions come first. */
export function PromptPlane(props: { prompt: ShownPrompt; compact?: boolean; children: React.ReactNode }) {
  const { prompt, compact, children } = props;
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  return (
    <section className={compact ? "faixa cabecalho" : "faixa"}>
      <div className="plano">
        <h1 className="tema" lang={lang}>{prompt.theme}</h1>
        {prompt.day && (
          <p className="data">
            <b>{t.day(prompt.day)}</b>
            {prompt.todays && <span>{t.landing.todaysTheme}</span>}
          </p>
        )}
      </div>
      <div className="borda" aria-hidden="true" />
      <div className="papel cabeca">{children}</div>
    </section>
  );
}

/**
 * Always shown beside the text on wide screens; folded under a summary on phones.
 * draft: the text being written, to mark the constraints it already meets among those code checks.
 */
export function Constraints({ prompt, draft }: { prompt: ShownPrompt; draft?: Draft }) {
  const t = useStrings().editor;
  const lang = useLangOf(prompt.language);
  const { constraints, checks } = prompt;
  const met = draft ? metSoFar(draft, checks, prompt.language) : [];
  const metCount = met.filter(Boolean).length;
  return (
    <details className="restricoes">
      <summary data-show={t.show} data-hide={t.hide}>
        {t.constraintCount(constraints.length)}
        {metCount > 0 && t.metSoFar(metCount)}
      </summary>
      <ol className="regras" aria-label={t.constraints}>
        {constraints.map((constraint, i) => (
          <li key={constraint}>
            <span lang={lang}>{constraint}</span>
            {met[i] && <span className="ok" role="img" aria-label={t.met} />}
          </li>
        ))}
      </ol>
      {draft && <p className="nota">{t.siteChecks(checks.length, constraints.length - checks.length)}</p>}
    </details>
  );
}

/** The plane's bottom edge: a scale up to 1.6x the maximum, the asked range in yellow, the count in cobalt. */
function Ruler(props: { words: number; range: ShownPrompt["wordRange"]; notice: React.ReactNode; children: React.ReactNode }) {
  const { words, range, notice, children } = props;
  const t = useStrings().editor;
  const { min, max } = range;
  const end = Math.ceil((max * 1.6) / 50) * 50;
  const at = (n: number) => `${(Math.min(n, end) / end) * 100}%`;
  const where = t.range[words < min ? "below" : words > max ? "above" : "within"];
  return (
    <div className="regua">
      <div className="escala" aria-hidden="true">
        <div className="faixa-ok" style={{ left: at(min), width: `calc(${at(max)} - ${at(min)})` }} />
        {[1, 2, 3, 4, 5, 6, 7].map((i) => (
          <span key={i} className="tick" style={{ left: `${i * 12.5}%` }} />
        ))}
        {[min, max].map((n) => (
          <Fragment key={n}>
            <span className="tick maior" style={{ left: at(n) }} />
            <span className="rot" style={{ left: at(n) }}>
              {n}
            </span>
          </Fragment>
        ))}
        <span className="rot fim">{end}</span>
        <div className="marcador" style={{ left: at(words) }} />
        <span className="agora" style={{ left: `clamp(3.5em, ${at(words)}, calc(100% - 3.5em))` }}>
          {t.words(words)}
        </span>
      </div>
      <p className="sr-only">{t.inRange(t.words(words), where, min, max)}</p>
      <div className="acoes">{children}</div>
      {notice}
    </div>
  );
}

/** What went wrong with a send or a save, beside the buttons: the ruler stays on screen. */
function Problem({ result }: { result: Refusal | { mismatch: unknown } | "offline" }) {
  const t = useStrings();
  if (result === "offline") return <p role="alert">{t.editor.offline}</p>;
  if ("mismatch" in result) return <p role="alert">{t.editor.promptChanged}</p>;
  return (
    <div role="alert">
      <p>
        {t.errors[result.error]}{" "}
        {result.error === "signed_out" && (
          <a href="/" target="_blank" rel="noreferrer">
            {t.editor.signInAgain}
          </a>
        )}
      </p>
      {result.field && (
        <ul>
          {result.forbidden.map((char) => (
            <li key={char.index}>
              {t.editor.forbiddenChar(t.editor.field[result.field], char.index + 1, t.forbidden[char.reason], char.codePoint)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const problemOf = (state: Outcome["result"] | SaveState) =>
  state && state !== "saved" && (state === "offline" || "error" in state || "mismatch" in state) ? state : undefined;

/**
 * The draft being written, for the fields below and whoever else shows it. It saves itself
 * (useDraft); a refused send keeps what the user typed.
 */
export function useDesk(props: { userId: string; promptId: number; draft: Draft; outcome: Outcome | undefined }) {
  const { outcome } = props;
  // A refused send stops applying once the text changes; a lost session, once a save goes through.
  const [settled, setSettled] = useState<Outcome>();
  const signedOut = outcome && "error" in outcome.result && outcome.result.error === "signed_out";
  const typed = outcome?.draft ?? props.draft;
  const { draft, edit, saveNow, saveState } = useDraft(props.userId, props.promptId, typed, props.draft, () => {
    if (signedOut) setSettled(outcome);
  });
  const type = (change: Partial<Draft>) => {
    edit(change);
    setSettled(outcome);
  };
  const problem = (outcome !== settled && problemOf(outcome?.result)) || problemOf(saveState);
  const saved = !problem && (saveState === "saved" || !!(outcome && "saved" in outcome.result));
  return { draft, type, saveNow, saved, problem };
}
type Desk = ReturnType<typeof useDesk>;

/** The title and the body sit in different parts of the page; this id ties them to one plain form post. */
const FORM = "rascunho";

export function TitleField({ desk, language }: { desk: Desk; language: Language }) {
  const t = useStrings().editor;
  return (
    <label>
      <span className="sr-only">{t.field.title}</span>
      <input
        className="titulo"
        form={FORM}
        name="title"
        lang={useLangOf(language)}
        placeholder={t.field.title}
        value={desk.draft.title}
        onChange={(e) => desk.type({ title: e.target.value })}
      />
    </label>
  );
}

export function SavedNote({ desk }: { desk: Desk }) {
  const t = useStrings().editor;
  return <div role="status">{desk.saved && <p className="feito">{t.saved}</p>}</div>;
}

/**
 * The ruler with its buttons and the body, `aside` beside it. Sending works without JavaScript too.
 * `unchanged`: the text still is the latest version, so there is nothing to send. The ruler counts
 * words with the server's countWords, so it agrees with the check.
 */
export function WritingDesk(props: {
  desk: Desk;
  prompt: ShownPrompt;
  /** The number the next version gets. */
  next: number;
  unchanged?: boolean;
  notice?: React.ReactNode;
  aside: React.ReactNode;
  /** On phones, whether the text is what shows; the aside shows otherwise. */
  view?: "texto" | "critica";
}) {
  const { desk, prompt, unchanged } = props;
  const t = useStrings().editor;
  const lang = useLangOf(prompt.language);
  // A send refused for a missing field leads to it: on phones the title is off screen.
  const missing = desk.problem && desk.problem !== "offline" && "error" in desk.problem ? desk.problem.error : undefined;
  useEffect(() => {
    const field = missing === "title_missing" ? "title" : missing === "body_missing" ? "body" : undefined;
    if (field) document.querySelector<HTMLElement>(`[form="${FORM}"][name="${field}"]`)?.focus();
  }, [missing]);
  return (
    <>
      <Form method="post" encType="multipart/form-data" id={FORM}>
        <input type="hidden" name="promptId" value={prompt.id} />
      </Form>
      <Ruler
        words={countWords(desk.draft.body)}
        range={prompt.wordRange}
        notice={
          <div className="aviso">
            {desk.problem && <Problem result={desk.problem} />}
            <div role="status">{!desk.problem && props.notice}</div>
          </div>
        }
      >
        <button
          type="submit"
          form={FORM}
          name="intent"
          value="salvar"
          className="btn vazado"
          onClick={(e) => {
            e.preventDefault();
            desk.saveNow();
          }}
        >
          {t.save}
          <span className="so-largo">{t.saveWhat}</span>
        </button>
        {/* Not `disabled`: without JavaScript the page cannot tell that the text has changed. */}
        <button
          type="submit"
          form={FORM}
          name="intent"
          value="enviar"
          className="btn"
          aria-disabled={unchanged || undefined}
          onClick={(e) => unchanged && e.preventDefault()}
        >
          {t.send(props.next)}
        </button>
      </Ruler>
      <div className="mesa" data-ver={props.view}>
        {props.aside}
        <label className="escrita">
          <span className="rotulo">{t.yourText}</span>
          <textarea
            className="texto"
            form={FORM}
            lang={lang}
            name="body"
            rows={16}
            placeholder={t.placeholder}
            value={desk.draft.body}
            onChange={(e) => desk.type({ body: e.target.value })}
          />
        </label>
      </div>
    </>
  );
}

/** A prompt with its editor: the theme beside the title, the constraints beside the text. */
export function Editor(props: {
  userId: string;
  prompt: ShownPrompt;
  draft: Draft;
  outcome: Outcome | undefined;
  status: React.ReactNode;
  next: number;
}) {
  const { prompt } = props;
  const desk = useDesk({ userId: props.userId, promptId: prompt.id, draft: props.draft, outcome: props.outcome });
  return (
    <>
      <PromptPlane prompt={prompt}>
        <TitleField desk={desk} language={prompt.language} />
        <div className="estado">
          {props.status}
          <SavedNote desk={desk} />
        </div>
      </PromptPlane>
      <WritingDesk desk={desk} prompt={prompt} next={props.next} aside={<Constraints prompt={prompt} draft={desk.draft} />} />
    </>
  );
}
