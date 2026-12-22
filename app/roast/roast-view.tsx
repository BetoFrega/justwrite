import type { ReactNode } from "react";
import { Form } from "react-router";

import type { CheckResult } from "~/domain/checks";
import type { Language } from "~/domain/language";
import { useStrings } from "~/ui/use-strings";
import type { Roast } from "./roast";
import type { ShownRoast } from "./roast.server";

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Plain text only: React escapes every string and nothing is parsed as markdown or linked.
 * Verdicts on checked constraints come from code (checks); the model judges only the rest.
 * Each verdict square carries its verdict as text, never only as fill or stroke.
 */
export function RoastView(props: {
  id: number;
  heading: string;
  roast: Roast;
  /** The writer already gave this roast a thumbs-down. */
  disliked: boolean;
  /** The roast's language, when it is not the page's. */
  lang?: Language;
  constraints: string[];
  checks: CheckResult[];
  /** Under the score: a duel's vote. */
  children?: ReactNode;
}) {
  const strings = useStrings();
  const t = strings.roast;
  const { roast, constraints, checks, lang } = props;
  const verdicts = [
    ...checks.map((c) => ({ met: c.passed, evidence: `${capitalized(c.detail)}.`, quote: "" })),
    ...roast.restricoes.map((v) => ({ met: v.cumprida, evidence: v.motivo, quote: v.trecho })),
  ];
  const met = verdicts.filter((v) => v.met).length;
  return (
    <section className="roast" id={`roast-${props.id}`} tabIndex={-1}>
      <div className="faixa">
        <div className="plano">
          <p className="prof">
            <strong>{t.persona[roast.nivel]}</strong>
            <span>{t.estimated(t.level[roast.nivel])}</span>
          </p>
          <p className="fala" lang={lang}>{roast.comentario}</p>
        </div>
        <div className="borda" aria-hidden="true" />
        <div className="papel placar">
          <h4>{props.heading}</h4>
          <ol className="vereditos">
            {verdicts.map((v, i) => (
              <li key={i} className={v.met ? "sim" : "nao"}>
                {i + 1}
                <span className="sr-only">{`, ${v.met ? t.met : t.notMet}`}</span>
              </li>
            ))}
          </ol>
          <p>
            <strong>{t.score(met, verdicts.length)}</strong>
          </p>
          {props.children}
        </div>
      </div>
      <div className="mesa">
        <ol className="checks" aria-label={strings.editor.constraints}>
          {verdicts.map((v, i) => (
            <li key={i} className={v.met ? "sim" : "nao"}>
              <p className="r">
                {lang ? <span lang={lang}>{constraints[i]}</span> : constraints[i]}{" "}
                {v.met ? <span className="sr-only">{t.met}</span> : <span className="st">{t.notMet}</span>}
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
          ))}
        </ol>
        <div className="critica">
          <h5>{t.suggestions}</h5>
          <ol className="sugestoes" lang={lang}>
            {roast.sugestoes.map((s, i) => (
              <li key={i}>
                <p>{s.texto}</p>
                {s.trecho && (
                  <p>
                    <q>{s.trecho}</q>
                  </p>
                )}
              </li>
            ))}
          </ol>
          <p className="fecho" lang={lang}>{roast.fecho}</p>
          {props.disliked ? (
            <p className="nao-ajudou">{t.thanks}</p>
          ) : (
            <details className="nao-ajudou">
              <summary>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
                </svg>
                {t.unhelpful}
              </summary>
              <Form method="post">
                <input type="hidden" name="roast" value={props.id} />
                <label htmlFor={`motivo-${props.id}`}>{t.whatWasMissing}</label>
                <textarea id={`motivo-${props.id}`} name="motivo" required rows={3} />
                <button type="submit" name="intent" value="nao-ajudou" className="btn vazado">
                  {t.sendReason}
                </button>
              </Form>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}

const SIDES = ["A", "B"];

/**
 * A blind duel: two roasts of the same version by two models, never named, as A and B in the
 * order given. Until the writer votes, each offers a plain form post; then the pick is marked.
 */
export function DuelView(props: {
  duel: Pick<ShownRoast, "id" | "roast" | "duel" | "chosen" | "disliked">;
  lang?: Language;
  constraints: string[];
  checks: CheckResult[];
}) {
  const t = useStrings().duel;
  const { duel, lang, constraints, checks } = props;
  const sides = [{ id: duel.id, roast: duel.roast }, duel.duel!];
  const chosen = sides.findIndex((side) => side.id === duel.chosen);
  return (
    <div className="duelo">
      <p className="duelo-intro">
        <strong>{t.title}</strong>{" "}
        {chosen === -1
          ? t.intro
          : t.voted(SIDES[chosen])}
      </p>
      {sides.map((side, i) => (
        <RoastView
          key={side.id}
          id={side.id}
          heading={t.heading(SIDES[i])}
          roast={side.roast}
          disliked={!!duel.disliked?.includes(side.id)}
          lang={lang}
          constraints={constraints}
          checks={checks}
        >
          {chosen === -1 ? (
            <Form method="post" className="voto">
              <input type="hidden" name="duel" value={duel.id} />
              <input type="hidden" name="escolha" value={side.id} />
              <button type="submit" name="intent" value="votar" className="btn">
                {t.pick(SIDES[i])}
              </button>
            </Form>
          ) : (
            chosen === i && <p className="escolha">{t.yourPick}</p>
          )}
        </RoastView>
      ))}
    </div>
  );
}
