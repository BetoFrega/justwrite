import { useEffect, useRef } from "react";
import { Form, Link, type To } from "react-router";

import type { Language } from "~/domain/language";
import { useStrings } from "~/ui/use-strings";
import { type Change, diffTexts } from "./diff";
import { markPassages } from "./passages";
import type { Draft } from "./texts.server";

/** The page's own address: which version it shows, or the draft, and how. */
export const DRAFT = "rascunho";
export type Shown = number | typeof DRAFT;
export const here = (shown: Shown, how: Record<string, string | number> = {}) =>
  `?${new URLSearchParams({ versao: String(shown), ...how })}`;

/** Two or three ways to see the same place, one at a time. They replace the address, so Back leaves the page's place. */
export function Tabs(props: { label: string; className?: string; items: Array<{ to: To; name: string; current: boolean }> }) {
  return (
    <div className={`abas ${props.className ?? ""}`} role="group" aria-label={props.label}>
      {props.items.map(({ to, name, current }) => (
        <Link key={name} to={to} replace preventScrollReset aria-current={current || undefined}>
          {name}
        </Link>
      ))}
    </div>
  );
}

export type Stop = { shown: Shown; about: string; when: string };

/** One stop per version, then the draft; always on screen, with the one shown scrolled into view. */
export function Trail({ stops, shown }: { stops: Stop[]; shown: Shown }) {
  const t = useStrings().versions;
  const nav = useRef<HTMLElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    const trail = nav.current!;
    const current = trail.querySelector<HTMLElement>("[aria-current]");
    if (current) trail.scrollLeft = current.offsetLeft - (trail.clientWidth - current.offsetWidth) / 2;
    // Read down to the end of a long version, the next one starts at its own beginning.
    const top = trail.parentElement!.getBoundingClientRect().top + scrollY;
    if (moved.current && scrollY > top) scrollTo(0, top);
    moved.current = false;
  }, [shown]);
  return (
    <nav className="trilha" aria-label={t.heading} ref={nav}>
      {stops.map((stop) => (
        <Link
          key={stop.shown}
          to={here(stop.shown)}
          preventScrollReset
          aria-current={stop.shown === shown ? "page" : undefined}
          onClick={() => {
            moved.current = true;
          }}
        >
          {stop.shown === DRAFT ? (
            <strong>{stop.about}</strong>
          ) : (
            <>
              <b>
                <span className="sr-only">{t.name(stop.shown)}</span>
                <span aria-hidden="true">{stop.shown}</span>
              </b>
              <strong>{stop.about}</strong>
            </>
          )}
          <small>{stop.when}</small>
        </Link>
      ))}
    </nav>
  );
}

function Changes({ changes }: { changes: Change[] }) {
  const t = useStrings().versions;
  return changes.map(({ kind, text }, i) => {
    if (kind === "same") return text;
    const Tag = kind === "added" ? "ins" : "del";
    return (
      <Tag key={i}>
        <span className="sr-only">{` ${kind === "added" ? t.added : t.removed} `}</span>
        {text}
      </Tag>
    );
  });
}

/**
 * The text of a version, whole, always on the same side of the page: with the roast's quotes
 * numbered in it, or, given `before`, with what changed since that version.
 */
export function Work(props: {
  text: Draft;
  lang?: Language;
  before?: Draft;
  quotes?: string[];
  /** The number of the quote being pointed at. */
  pointed?: number;
}) {
  const { text, lang, before, pointed } = props;
  const t = useStrings();
  if (before) {
    const [title, body] = [diffTexts(before.title, text.title), diffTexts(before.body, text.body)];
    const same = [...title, ...body].every((c) => c.kind === "same");
    return (
      <>
        {same && <p className="nada">{t.versions.noChange}</p>}
        <h2 lang={lang}>
          <Changes changes={title} />
        </h2>
        <p className="corpo" lang={lang}>
          <Changes changes={body} />
        </p>
      </>
    );
  }
  return (
    <>
      <h2 lang={lang}>{text.title || t.untitled}</h2>
      <p className="corpo" lang={lang}>
        {markPassages(text.body, props.quotes ?? []).map(({ text, marks, ends }, i) =>
          marks.length === 0 ? (
            text
          ) : (
            <mark key={i} className={pointed && marks.includes(pointed) ? "apontado" : undefined}>
              {text}
              {ends.map((n) => (
                <sup key={n}>{n}</sup>
              ))}
            </mark>
          ),
        )}
      </p>
    </>
  );
}

/** Brings an earlier version back as the draft. Without JavaScript it is a save like any other. */
export function ContinueFrom(props: { promptId: number; version: Draft; onContinue: () => void }) {
  return (
    <Form
      method="post"
      encType="multipart/form-data"
      action={here(DRAFT)}
      className="continuar"
      onSubmit={(e) => {
        e.preventDefault();
        props.onContinue();
      }}
    >
      <input type="hidden" name="promptId" value={props.promptId} />
      <input type="hidden" name="title" value={props.version.title} />
      <textarea hidden readOnly name="body" value={props.version.body} />
      <button type="submit" name="intent" value="salvar" className="lk">
        {useStrings().versions.continueFrom}
      </button>
    </Form>
  );
}
