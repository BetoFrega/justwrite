import type { ReactNode } from "react";
import { Form } from "react-router";

import type { CheckResult } from "~/domain/checks";
import type { Level, Roast } from "./roast";
import type { ShownRoast } from "./roast.server";

const LEVEL: Record<Level, string> = {
  infantil: "infantil",
  intermediario: "intermediário",
  avancado: "avançado",
  profissional: "profissional",
};
// The personas the roast prompt assigns to each level.
const PERSONA: Record<Level, string> = {
  infantil: "Professor do fundamental",
  intermediario: "Professor de oficina literária",
  avancado: "Editor literário",
  profissional: "Editor literário",
};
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
  constraints: string[];
  checks: CheckResult[];
  /** Under the score: a duel's vote. */
  children?: ReactNode;
}) {
  const { roast, constraints, checks } = props;
  const verdicts = [
    ...checks.map((c) => ({ met: c.passed, evidence: `${capitalized(c.detail)}.`, quote: "" })),
    ...roast.restricoes.map((v) => ({ met: v.cumprida, evidence: v.motivo, quote: v.trecho })),
  ];
  const met = verdicts.filter((v) => v.met).length;
  return (
    <section className="roast">
      <div className="faixa">
        <div className="plano">
          <p className="prof">
            <strong>{PERSONA[roast.nivel]}</strong>
            <span>Nível estimado: {LEVEL[roast.nivel]}</span>
          </p>
          <p className="fala">{roast.comentario}</p>
        </div>
        <div className="borda" aria-hidden="true" />
        <div className="papel placar">
          <h4>{props.heading}</h4>
          <ol className="vereditos">
            {verdicts.map((v, i) => (
              <li key={i} className={v.met ? "sim" : "nao"}>
                {i + 1}
                <span className="sr-only">{v.met ? ", cumprida" : ", não cumprida"}</span>
              </li>
            ))}
          </ol>
          <p>
            <strong>
              {met} de {verdicts.length} cumpridas.
            </strong>
          </p>
          {props.children}
        </div>
      </div>
      <div className="mesa">
        <ol className="checks" aria-label="Restrições">
          {verdicts.map((v, i) => (
            <li key={i} className={v.met ? "sim" : "nao"}>
              <p className="r">
                {constraints[i]}{" "}
                {v.met ? <span className="sr-only">cumprida</span> : <span className="st">não cumprida</span>}
              </p>
              <p className="ev">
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
          <h5>Sugestões</h5>
          <ol className="sugestoes">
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
          <p className="fecho">{roast.fecho}</p>
          {props.disliked ? (
            <p className="nao-ajudou">Obrigado, anotado.</p>
          ) : (
            <details className="nao-ajudou">
              <summary>
                <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                  <path d="M17 14V2M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
                </svg>
                Este roast não ajudou
              </summary>
              <Form method="post">
                <input type="hidden" name="roast" value={props.id} />
                <label htmlFor={`motivo-${props.id}`}>O que faltou ou o que estava errado?</label>
                <textarea id={`motivo-${props.id}`} name="motivo" required rows={3} />
                <button type="submit" name="intent" value="nao-ajudou" className="btn vazado">
                  Enviar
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
  constraints: string[];
  checks: CheckResult[];
}) {
  const { duel, constraints, checks } = props;
  const sides = [{ id: duel.id, roast: duel.roast }, duel.duel!];
  const chosen = sides.findIndex((side) => side.id === duel.chosen);
  return (
    <div className="duelo">
      <p className="duelo-intro">
        <strong>Duelo às cegas.</strong>{" "}
        {chosen === -1
          ? "Dois modelos de IA diferentes fizeram estes roasts, sem dizer qual é qual. Vote no que mais ajudou: os votos ajudam a escolher o modelo do justwrite."
          : `Você preferiu o roast ${SIDES[chosen]}. Obrigado pelo voto.`}
      </p>
      {sides.map((side, i) => (
        <RoastView
          key={side.id}
          id={side.id}
          heading={`Roast ${SIDES[i]}`}
          roast={side.roast}
          disliked={!!duel.disliked?.includes(side.id)}
          constraints={constraints}
          checks={checks}
        >
          {chosen === -1 ? (
            <Form method="post" className="voto">
              <input type="hidden" name="duel" value={duel.id} />
              <input type="hidden" name="escolha" value={side.id} />
              <button type="submit" name="intent" value="votar" className="btn">
                Prefiro o roast {SIDES[i]}
              </button>
            </Form>
          ) : (
            chosen === i && <p className="escolha">Sua escolha</p>
          )}
        </RoastView>
      ))}
    </div>
  );
}
