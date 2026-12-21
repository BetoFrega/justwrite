import { Fragment, useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";

import type { Language } from "~/domain/language";
import { countWords } from "~/domain/text";
import type { Strings } from "~/ui/strings";
import { useLangOf, useStrings } from "~/ui/use-strings";
import type { editorAction } from "./editor.server";
import type { Draft, TextState } from "./texts.server";

const AUTOSAVE_EVERY_MS = 3000;
type Outcome = Awaited<ReturnType<typeof editorAction>>;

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
function Ruler({ words, range, children }: { words: number; range: ShownPrompt["wordRange"]; children: React.ReactNode }) {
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
    </div>
  );
}

function OutcomeMessage({ outcome }: { outcome: Outcome | undefined }) {
  const t = useStrings();
  if (!outcome) return null;
  const { result } = outcome;
  if ("mismatch" in result) {
    return <p role="alert">{t.editor.promptChanged}</p>;
  }
  if ("error" in result) {
    return (
      <div role="alert">
        <p>{t.errors[result.error]}</p>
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
  if ("sent" in result) return <p role="status">{t.editor.sent(result.sent.number)}</p>;
  return <p role="status">{t.editor.saved}</p>;
}

/**
 * Title and body with a save and a send button. While it changes, the draft
 * autosaves every few seconds; across tabs the last save wins. After a refused send the
 * page keeps what the user typed, also without JavaScript. The ruler counts words with the
 * server's countWords, so it agrees with the check.
 */
export function Editor(props: { prompt: ShownPrompt; draft: Draft; outcome: Outcome | undefined; status: React.ReactNode }) {
  const { prompt, outcome } = props;
  const t = useStrings().editor;
  const lang = useLangOf(prompt.language);
  const promptId = prompt.id;
  const [title, setTitle] = useState(outcome?.draft.title ?? props.draft.title);
  const [body, setBody] = useState(outcome?.draft.body ?? props.draft.body);
  const autosave = useFetcher<typeof editorAction>();
  const current = useRef({ title, body });
  current.current = { title, body };
  const saved = useRef(current.current);

  const { submit } = autosave;
  useEffect(() => {
    const timer = setInterval(() => {
      const draft = current.current;
      if (draft.title === saved.current.title && draft.body === saved.current.body) return;
      saved.current = draft;
      const form = new FormData();
      Object.entries({ intent: "salvar", promptId: String(promptId), ...draft }).forEach(
        ([name, value]) => form.set(name, value),
      );
      submit(form, { method: "post", encType: "multipart/form-data" });
    }, AUTOSAVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [promptId, submit]);

  return (
    <Form method="post" encType="multipart/form-data">
      <input type="hidden" name="promptId" value={promptId} />
      <PromptPlane prompt={prompt}>
        <label>
          <span className="sr-only">{t.field.title}</span>
          <input
            className="titulo"
            name="title"
            lang={lang}
            placeholder={t.field.title}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="estado">
          {props.status}
          <OutcomeMessage outcome={outcome} />
          <OutcomeMessage outcome={autosave.data} />
        </div>
      </PromptPlane>
      <Ruler words={countWords(body)} range={prompt.wordRange}>
        <button type="submit" name="intent" value="salvar" className="btn vazado">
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
          <span className="sr-only">{t.field.body}</span>
          <textarea
            className="texto"
            lang={lang}
            name="body"
            rows={16}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
        </label>
      </div>
    </Form>
  );
}
