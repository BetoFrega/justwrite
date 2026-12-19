import { useEffect, useRef, useState } from "react";
import { Form, useFetcher } from "react-router";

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

export function PromptDetails({ theme, constraints }: { theme: string; constraints: string[] }) {
  return (
    <section>
      <h2>{theme}</h2>
      <ul>
        {constraints.map((constraint) => (
          <li key={constraint}>{constraint}</li>
        ))}
      </ul>
    </section>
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
 * page keeps what the user typed, also without JavaScript.
 */
export function Editor(props: { promptId: number; draft: Draft; outcome: Outcome | undefined }) {
  const { promptId, outcome } = props;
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
      <p>
        <label>
          Título <input name="title" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </p>
      <p>
        <label>
          Texto
          <textarea name="body" rows={16} value={body} onChange={(e) => setBody(e.target.value)} />
        </label>
      </p>
      <button type="submit" name="intent" value="salvar">
        Salvar rascunho
      </button>
      <button type="submit" name="intent" value="enviar">
        Enviar versão
      </button>
      <OutcomeMessage outcome={outcome} />
      <OutcomeMessage outcome={autosave.data} />
    </Form>
  );
}
