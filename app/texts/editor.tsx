import { Fragment, useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";

import { countWords } from "~/domain/text";
import type { editorAction } from "./editor.server";
import type { Draft, TextState } from "./texts.server";

const AUTOSAVE_EVERY_MS = 3000;
type Outcome = Awaited<ReturnType<typeof editorAction>>;

const dateTime = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
  timeZone: "America/Sao_Paulo",
});
export const formatDate = (date: Date) => dateTime.format(date);
const weekday = new Intl.DateTimeFormat("pt-BR", {
  weekday: "short",
  day: "numeric",
  month: "short",
  timeZone: "America/Sao_Paulo",
});
/** "sáb, 19 dez": the parts without Intl's abbreviation dots and "de". */
export function formatDay(date: Date): string {
  const part = (type: string) => weekday.formatToParts(date).find((p) => p.type === type)!.value.replace(".", "");
  return `${part("weekday")}, ${part("day")} ${part("month")}`;
}
export const credits = (n: number) => (n === 1 ? "1 crédito" : `${n} créditos`);

export function stateLabel(state: TextState): string {
  if (state.status === "draft") return "Rascunho, ainda não enviado";
  if (state.status === "open") return `Aceita novas versões até ${formatDate(state.locksAt)}`;
  return `Travado desde ${formatDate(state.locksAt)}`;
}

type ShownPrompt = {
  id: number;
  theme: string;
  constraints: string[];
  wordRange: { min: number; max: number };
  day?: Date;
};

/** The yellow plane with the theme, its cobalt edge, and the writer's side beside it. */
export function PromptPlane({ prompt, children }: { prompt: ShownPrompt; children: React.ReactNode }) {
  return (
    <section className="faixa">
      <div className="plano">
        <h1 className="tema">{prompt.theme}</h1>
        <p className="data">
          {prompt.day && <b>{formatDay(prompt.day)}</b>}
          <span>prompt {prompt.id}</span>
        </p>
      </div>
      <div className="borda" aria-hidden="true" />
      <div className="papel cabeca">{children}</div>
    </section>
  );
}

/** Always shown beside the text on wide screens; folded under a summary on phones. */
export function Constraints({ constraints }: { constraints: string[] }) {
  return (
    <details className="restricoes">
      <summary>{constraints.length === 1 ? "1 restrição" : `${constraints.length} restrições`}</summary>
      <ol className="regras" aria-label="Restrições">
        {constraints.map((constraint) => (
          <li key={constraint}>{constraint}</li>
        ))}
      </ol>
    </details>
  );
}

/** The plane's bottom edge: a scale up to 1.6x the maximum, the asked range in yellow, the count in cobalt. */
function Ruler({ words, range, children }: { words: number; range: ShownPrompt["wordRange"]; children: React.ReactNode }) {
  const { min, max } = range;
  const end = Math.ceil((max * 1.6) / 50) * 50;
  const at = (n: number) => `${(Math.min(n, end) / end) * 100}%`;
  const where = words < min ? "abaixo da" : words > max ? "acima da" : "dentro da";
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
          {words} {words === 1 ? "palavra" : "palavras"}
        </span>
      </div>
      <p className="sr-only">
        {words} {words === 1 ? "palavra" : "palavras"}, {where} faixa de {min} a {max}.
      </p>
      <div className="acoes">{children}</div>
    </div>
  );
}

const FIELD_LABEL = { title: "Título", body: "Texto" };

function OutcomeMessage({ outcome }: { outcome: Outcome | undefined }) {
  if (!outcome) return null;
  const { result } = outcome;
  if ("mismatch" in result) {
    return <p role="alert">O prompt do dia mudou. Confira as restrições antes de enviar.</p>;
  }
  if ("error" in result) {
    return (
      <div role="alert">
        <p>{result.error}</p>
        {result.field && (
          <ul>
            {result.forbidden.map((char) => (
              <li key={char.index}>
                {FIELD_LABEL[result.field]}, posição {char.index + 1}: {char.reason} ({char.codePoint})
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }
  if ("sent" in result) return <p role="status">Versão {result.sent.number} enviada.</p>;
  return <p role="status">Rascunho salvo.</p>;
}

/**
 * Title and body with "Salvar rascunho" and "Enviar versão". While it changes, the draft
 * autosaves every few seconds; across tabs the last save wins. After a refused send the
 * page keeps what the user typed, also without JavaScript. The ruler counts words with the
 * server's countWords, so it agrees with the check.
 */
export function Editor(props: { prompt: ShownPrompt; draft: Draft; outcome: Outcome | undefined; status: React.ReactNode }) {
  const { prompt, outcome } = props;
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
          <span className="sr-only">Título</span>
          <input
            className="titulo"
            name="title"
            placeholder="Título"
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
          Salvar<span className="so-largo"> rascunho</span>
        </button>
        <button type="submit" name="intent" value="enviar" className="btn">
          Enviar versão
        </button>
      </Ruler>
      <div className="mesa">
        <Constraints constraints={prompt.constraints} />
        <label className="escrita">
          <span className="sr-only">Texto</span>
          <textarea className="texto" name="body" rows={16} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
      </div>
    </Form>
  );
}
