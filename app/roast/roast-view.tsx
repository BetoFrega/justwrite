import type { CheckResult } from "~/domain/checks";
import type { Level, Roast } from "./roast";

const LEVEL: Record<Level, string> = {
  infantil: "infantil",
  intermediario: "intermediário",
  avancado: "avançado",
  profissional: "profissional",
};
const verdict = (met: boolean) => (met ? "cumprida" : "não cumprida");

/**
 * Plain text only: React escapes every string and nothing is parsed as markdown or linked.
 * Verdicts on checked constraints come from code (checks); the model judges only the rest.
 */
export function RoastView(props: { roast: Roast; constraints: string[]; checks: CheckResult[] }) {
  const { roast, constraints, checks } = props;
  return (
    <section>
      <p>Nível estimado: {LEVEL[roast.nivel]}</p>
      <p className="whitespace-pre-wrap">{roast.comentario}</p>
      <ul>
        {checks.map((check, i) => (
          <li key={i}>
            {constraints[i]} {verdict(check.passed)}: {check.detail}.
          </li>
        ))}
        {roast.restricoes.map((v, i) => (
          <li key={checks.length + i}>
            {constraints[checks.length + i]} {verdict(v.cumprida)}: {v.motivo}
            {v.trecho && <q>{v.trecho}</q>}
          </li>
        ))}
      </ul>
      <ol>
        {roast.sugestoes.map((s, i) => (
          <li key={i}>
            {s.texto}
            {s.trecho && <q>{s.trecho}</q>}
          </li>
        ))}
      </ol>
      <p>{roast.fecho}</p>
    </section>
  );
}
