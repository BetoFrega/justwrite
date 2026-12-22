import { type CSSProperties, useEffect, useState } from "react";

import { useLanguage, useStrings } from "~/ui/use-strings";
import { type Pose, SCENE_MS, waitingScenes } from "./waiting-scenes";

/**
 * The wait for a roast, laid out like the roast that takes its place: the teacher at work on the
 * plane, and a square for each constraint. The jokes are hidden from screen readers, which get
 * "reading your piece" from the notice beside the send button.
 */
export function RoastWait({ seed, constraints, canWrite }: { seed: number; constraints: number; canWrite: boolean }) {
  const t = useStrings().versions;
  const scenes = waitingScenes(useLanguage(), seed);
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setShown((n) => n + 1), SCENE_MS);
    return () => clearInterval(timer);
  }, []);
  const [phrase, pose] = scenes[shown % scenes.length];
  return (
    <section className="espera faixa">
      <div className="plano" aria-hidden="true">
        <p key={shown} className="frase">
          {phrase}
        </p>
        <Teacher pose={pose} />
      </div>
      <div className="borda" aria-hidden="true" />
      <div className="papel placar">
        <h4>{t.reading}</h4>
        <ol className="vereditos" aria-hidden="true" style={{ "--n": constraints } as CSSProperties}>
          {Array.from({ length: constraints }, (_, i) => (
            <li key={i} style={{ "--i": i } as CSSProperties}>
              {i + 1}
            </li>
          ))}
        </ol>
        <p>
          {t.wait} {canWrite && t.keepWriting}
        </p>
      </div>
    </section>
  );
}

const INK = "var(--tinta)";
const PAPER = "var(--papel)";
const BLUE = "var(--azul)";

/** Flat blocks in the page's colors. Each part moves by the pose class, in app.css. */
function Teacher({ pose }: { pose: Pose }) {
  return (
    <svg className={`professor pose-${pose}`} viewBox="0 0 520 350" preserveAspectRatio="xMidYMax meet">
      <g className="pessoa">
        <path d="M130 350V262q0-42 42-42h136q42 0 42 42v88z" fill={INK} />
        <path d="M214 220h52l-26 40z" fill={PAPER} />
        <g className="cabeca-prof">
          <path d="M176 72h128v134h-44v22h-40v-22h-44z" fill={PAPER} />
          <path d="M164 60h162v52h-22V94H196v38h-32z" fill={INK} />
          <rect className="sobrancelha-1" x="200" y="114" width="32" height="8" fill={INK} />
          <rect className="sobrancelha-2" x="250" y="114" width="32" height="8" fill={INK} />
          <path className="olhos" d="M205 140h12v16h-12zM265 140h12v16h-12z" fill={INK} />
          <path className="palpebras" d="M191 130h40v34h-40zM251 130h40v34h-40z" fill="var(--fio)" />
          <path d="M190 129h42v36h-42zM250 129h42v36h-42zM232 142h18" fill="none" stroke={BLUE} strokeWidth="7" />
          <rect x="226" y="184" width="30" height="6" fill={INK} />
        </g>
        <text className="ronco" x="330" y="70">
          z
        </text>
      </g>
      <g className="folha">
        <path d="M150 226h180v130H150z" fill="#fff" stroke={INK} strokeWidth="4" />
        <path d="M170 250h140M170 268h124M170 286h136M170 304h90" stroke="var(--cinza)" strokeWidth="5" />
      </g>
      <g className="lapis">
        <path d="M322 292l54-54 14 14-54 54-20 6z" fill={BLUE} />
        <path d="M316 312l6-20 14 14z" fill={INK} />
      </g>
      <g className="caneca">
        <path className="vapor" d="M422 226q-8-10 0-20t0-20" fill="none" stroke={INK} strokeWidth="4" />
        <path d="M400 240h52v62h-52z" fill={PAPER} stroke={INK} strokeWidth="5" />
        <path d="M452 254h18v28h-18" fill="none" stroke={INK} strokeWidth="6" />
      </g>
      <rect y="334" width="520" height="16" fill={INK} />
    </svg>
  );
}
