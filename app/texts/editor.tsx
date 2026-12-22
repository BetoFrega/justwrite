import { Fragment, useState } from "react";
import { Form } from "react-router";

import type { Language } from "~/domain/language";
import { countWords } from "~/domain/text";
import type { Strings } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { editorAction } from "./editor.server";
import type { Draft, Refusal, TextState } from "./texts.server";
import { sameDraft, type SaveState, useDraft } from "./use-draft";

type Outcome = Pick<Awaited<ReturnType<typeof editorAction>>, "draft" | "result">;

export function stateLabel(state: TextState, t: Strings): string {
  return state.status === "draft" ? t.state.draft : t.state[state.status](t.dateTime(state.locksAt));
}

type ShownPrompt = {
  id: number;
  language: Language;
  theme: string;
  constraints: string[];
  wordRange: { min: number; max: number };
  day?: Date;
};

/** The yellow plane with the theme, its cobalt edge, and the writer's side beside it. */
export function PromptPlane({ prompt, children }: { prompt: ShownPrompt; children: React.ReactNode }) {
  const t = useStrings();
  const lang = useLangOf(prompt.language);
  return (
    <section className="faixa">
      <div className="plano">
        <h1 className="tema" lang={lang}>{prompt.theme}</h1>
        <p className="data">
          {prompt.day && <b>{t.day(prompt.day)}</b>}
          <span>{t.editor.prompt(prompt.id)}</span>
        </p>
      </div>
      <div className="borda" aria-hidden="true" />
      <div className="papel cabeca">{children}</div>
    </section>
  );
}

/** Always shown beside the text on wide screens; folded under a summary on phones. */
export function Constraints({ prompt }: { prompt: Pick<ShownPrompt, "constraints" | "language"> }) {
  const t = useStrings().editor;
  const lang = useLangOf(prompt.language);
  return (
    <details className="restricoes">
      <summary data-show={t.show} data-hide={t.hide}>
        {t.constraintCount(prompt.constraints.length)}
      </summary>
      <ol className="regras" aria-label={t.constraints}>
        {prompt.constraints.map((constraint) => (
          <li key={constraint} lang={lang}>{constraint}</li>
        ))}
      </ol>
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
 * Title and body with a save and a send button. The draft saves itself (useDraft); a send is a
 * plain form post, also without JavaScript, and a refused one keeps what the user typed. `notice`
 * tells what comes next for the version `of`, and shows while the text still is that version. The
 * ruler counts words with the server's countWords, so it agrees with the check.
 */
export function Editor(props: {
  userId: string;
  prompt: ShownPrompt;
  draft: Draft;
  outcome: Outcome | undefined;
  status: React.ReactNode;
  notice?: { of: Draft; node: React.ReactNode };
}) {
  const { prompt, outcome, notice } = props;
  const t = useStrings().editor;
  const lang = useLangOf(prompt.language);
  // A refused send stops applying once the text changes; a lost session, once a save goes through.
  const [settled, setSettled] = useState<Outcome>();
  const signedOut = outcome && "error" in outcome.result && outcome.result.error === "signed_out";
  const typed = outcome?.draft ?? props.draft;
  const { draft, edit, saveNow, saveState } = useDraft(props.userId, prompt.id, typed, props.draft, () => {
    if (signedOut) setSettled(outcome);
  });
  const type = (change: Partial<Draft>) => {
    edit(change);
    setSettled(outcome);
  };
  const saved = saveState === "saved" || (outcome && "saved" in outcome.result);
  const problem = (outcome !== settled && problemOf(outcome?.result)) || problemOf(saveState);

  return (
    <Form method="post" encType="multipart/form-data">
      <input type="hidden" name="promptId" value={prompt.id} />
      <PromptPlane prompt={prompt}>
        <label>
          <span className="sr-only">{t.field.title}</span>
          <input
            className="titulo"
            name="title"
            lang={lang}
            placeholder={t.field.title}
            value={draft.title}
            onChange={(e) => type({ title: e.target.value })}
          />
        </label>
        <div className="estado">
          {props.status}
          <div role="status">{saved && !problem && <p className="feito">{t.saved}</p>}</div>
        </div>
      </PromptPlane>
      <Ruler
        words={countWords(draft.body)}
        range={prompt.wordRange}
        notice={
          <div className="aviso">
            {problem && <Problem result={problem} />}
            <div role="status">{!problem && notice && sameDraft(notice.of, draft) && notice.node}</div>
          </div>
        }
      >
        <button
          type="submit"
          name="intent"
          value="salvar"
          className="btn vazado"
          onClick={(e) => {
            e.preventDefault();
            saveNow();
          }}
        >
          {t.save}
          <span className="so-largo">{t.saveWhat}</span>
        </button>
        <button type="submit" name="intent" value="enviar" className="btn">
          {t.send}
        </button>
      </Ruler>
      <div className="mesa">
        <Constraints prompt={prompt} />
        <label className="escrita">
          <span className="rotulo">{t.yourText}</span>
          <textarea
            className="texto"
            lang={lang}
            name="body"
            rows={16}
            placeholder={t.placeholder}
            value={draft.body}
            onChange={(e) => type({ body: e.target.value })}
          />
        </label>
      </div>
    </Form>
  );
}
