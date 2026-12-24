import type { ReactNode } from "react";
import { Form } from "react-router";

import type { CheckResult } from "~/domain/checks";
import type { Language } from "~/domain/language";
import { useLanguage, useStrings } from "~/ui/use-strings";
import type { Roast } from "./roast";
import type { ShownRoast } from "./roast.server";

export const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** One per constraint, in the prompt's order: code judges the checked ones, the model only the rest. */
export function verdictsOf(roast: Roast, checks: CheckResult[]) {
  return [
    ...checks.map((c) => ({ met: c.passed, evidence: `${capitalized(c.detail)}.`, quote: "" })),
    ...roast.restricoes.map((v) => ({ met: v.cumprida, evidence: v.motivo, quote: v.trecho })),
  ];
}

const SIDES = ["A", "B"];

/** A roast to show by itself. duel: it is one of two blind roasts, A or B, of the duel with that id. */
export type SingleRoast = {
  id: number;
  roast: Roast;
  createdAt: Date;
  disliked: boolean;
  duel?: { id: number; side: string; chosen?: string };
};

/** Every roast on its own, a duel's two in the order given and never with their models' names. */
export function singleRoasts(roasts: ShownRoast[]): SingleRoast[] {
  return roasts.flatMap((r) => {
    const pair = r.duel ? [{ id: r.id, roast: r.roast }, r.duel] : [{ id: r.id, roast: r.roast }];
    const chosen = pair.findIndex((side) => side.id === r.chosen);
    return pair.map(({ id, roast }, i) => ({
      id,
      roast,
      createdAt: r.createdAt,
      disliked: !!r.disliked?.includes(id),
      duel: r.duel && { id: r.id, side: SIDES[i], chosen: SIDES[chosen] },
    }));
  });
}

/**
 * The teacher's side of the page. Plain text only: React escapes every string and nothing is parsed
 * as markdown or linked. Each verdict square carries its verdict as text, never only as fill or stroke.
 */
export function RoastView(props: {
  shown: SingleRoast;
  /** The roast's language, when it is not the page's. */
  lang?: Language;
  constraints: string[];
  checks: CheckResult[];
  /** Points at the quote of a suggestion in the text beside it. */
  onPoint: (suggestion: number, quote: string) => void;
  /** Beside the draft: the text the suggestions are read against. The forms stay with the version. */
  draft?: string;
  children?: ReactNode;
}) {
  const strings = useStrings();
  const language = useLanguage();
  const t = strings.roast;
  const { constraints, lang, draft } = props;
  const { id, roast, duel, disliked } = props.shown;
  const verdicts = verdictsOf(roast, props.checks);
  const met = verdicts.filter((v) => v.met).length;
  const list = (which: boolean) => (
    <ul className="checks">
      {verdicts.map(
        (v, i) =>
          v.met === which && (
            <li key={i}>
              <p className="r">
                {i + 1}. {lang ? <span lang={lang}>{constraints[i]}</span> : constraints[i]}
              </p>
              <p className="ev" lang={lang}>
                {v.evidence}
                {v.quote && (
                  <>
                    {" "}
                    <q>{v.quote}</q>
                  </>
                )}
              </p>
            </li>
          ),
      )}
    </ul>
  );
  return (
    <section className="roast" id={`roast-${id}`} tabIndex={-1} aria-labelledby={`professor-${id}`}>
      <div className="prof">
        <h2 id={`professor-${id}`}>{t.persona[roast.nivel]}</h2>
        <p>{t.estimated(t.level[roast.nivel])}</p>
      </div>
      <p className="fala" lang={lang}>{roast.comentario}</p>
      {roast.sugestoes.length > 0 && <h3>{t.suggestions}</h3>}
      <ol className="sugestoes" lang={lang}>
        {roast.sugestoes.map((s, i) => {
          const gone = draft !== undefined && !!s.trecho && !draft.includes(s.trecho);
          return (
            <li key={i}>
              <span className="numero" aria-hidden="true">
                {i + 1}
              </span>
              <div>
                {s.trecho && !gone ? (
                  <button type="button" onClick={() => props.onPoint(i + 1, s.trecho)}>
                    {s.texto}
                  </button>
                ) : (
                  <p>{s.texto}</p>
                )}
                {gone && (
                  <p className="ja" lang={lang && language}>
                    {strings.versions.alreadyChanged}
                  </p>
                )}
                {s.trecho && (
                  <p className="citado">
                    <q>{s.trecho}</q>
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <div className="placar">
        <h3>{t.score(met, verdicts.length)}</h3>
        <ol className="vereditos">
          {verdicts.map((v, i) => (
            <li key={i} className={v.met ? "sim" : "nao"}>
              {i + 1}
              <span className="sr-only">{`, ${v.met ? t.met : t.notMet}`}</span>
            </li>
          ))}
        </ol>
        {list(false)}
        {met > 0 && (
          <details>
            <summary>{t.metConstraints(met)}</summary>
            {list(true)}
          </details>
        )}
      </div>
      <p className="fecho" lang={lang}>{roast.fecho}</p>
      {draft === undefined && (
        <>
          {duel && <Vote duel={duel} id={id} />}
          <Unhelpful id={id} disliked={disliked} />
        </>
      )}
      {props.children}
    </section>
  );
}

/** A duel's vote, after the reading; once voted, the pick is marked. */
function Vote({ duel, id }: { duel: NonNullable<SingleRoast["duel"]>; id: number }) {
  const t = useStrings().duel;
  if (duel.chosen) return duel.chosen === duel.side ? <p className="escolha">{t.yourPick}</p> : null;
  return (
    <Form method="post" className="voto" preventScrollReset>
      <input type="hidden" name="duel" value={duel.id} />
      <input type="hidden" name="escolha" value={id} />
      <button type="submit" name="intent" value="votar" className="btn">
        {t.pick(duel.side)}
      </button>
    </Form>
  );
}

function Unhelpful({ id, disliked }: { id: number; disliked: boolean }) {
  const t = useStrings().roast;
  if (disliked) return <p className="nao-ajudou">{t.thanks}</p>;
  return (
    <details className="nao-ajudou">
      <summary>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
        </svg>
        {t.unhelpful}
      </summary>
      <Form method="post" preventScrollReset>
        <input type="hidden" name="roast" value={id} />
        <label htmlFor={`motivo-${id}`}>{t.whatWasMissing}</label>
        <textarea id={`motivo-${id}`} name="motivo" required rows={3} />
        <button type="submit" name="intent" value="nao-ajudou" className="btn vazado">
          {t.sendReason}
        </button>
      </Form>
    </details>
  );
}
