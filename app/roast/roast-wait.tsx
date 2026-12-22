import { useEffect, useRef } from "react";

import { useLanguage, useStrings } from "~/ui/use-strings";
import { waitBeats } from "./wait/beats";
import { Stage } from "./wait/stage";

/**
 * The wait for a roast, in the roast's place: a teacher reads and pencils the piece while a caption
 * tells on him. The scene is hidden from screen readers, which get "reading your piece" from the
 * notice beside the send button.
 */
export function RoastWait({ title, body, seed, canWrite }: { title: string; body: string; seed: number; canWrite: boolean }) {
  const t = useStrings().versions;
  const language = useLanguage();
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const find = <E extends Element>(selector: string) => root.current!.querySelector<E>(selector)!;
    const parts = {
      teacher: find<SVGSVGElement>(".professor"),
      caption: find<HTMLElement>(".legenda"),
      frame: find<HTMLElement>(".janela"),
      sheet: find<HTMLElement>(".folha"),
      title: find<HTMLElement>(".folha-titulo"),
      body: find<HTMLElement>(".folha-corpo"),
      marks: find<SVGSVGElement>(".marcas"),
      pencil: find<SVGSVGElement>(".lapis"),
    };
    let stop: (() => void) | undefined;
    let width = 0;
    // The marks sit on the words, so a new width starts the scene again.
    const observer = new ResizeObserver(() => {
      if (parts.frame.clientWidth === width) return;
      width = parts.frame.clientWidth;
      stop?.();
      const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
      stop = new Stage(parts, seed, reduced).play(waitBeats(title, parts.body.textContent ?? "", language, seed));
    });
    let gone = false;
    const fonts = ["21px 'Homemade Apple'", "400 20px 'Source Serif 4'", "600 34px 'Source Serif 4'"];
    Promise.allSettled(fonts.map((font) => document.fonts.load(font))).then(() => gone || observer.observe(parts.frame));
    return () => {
      gone = true;
      observer.disconnect();
      stop?.();
    };
  }, [title, body, language, seed]);
  return (
    <section className="espera faixa" ref={root}>
      <div className="palco" aria-hidden="true">
        <svg className="professor" viewBox="0 0 640 520" preserveAspectRatio="xMidYMax slice" />
        <p className="legenda" />
      </div>
      <div className="borda" aria-hidden="true" />
      <div className="mesa-professor">
        <div className="janela" aria-hidden="true">
          <div className="folha">
            <p className="folha-titulo">{title}</p>
            <p className="folha-corpo">{body}</p>
            <svg className="marcas" />
          </div>
          <svg className="lapis" viewBox="0 0 10 10" />
        </div>
        <p className="lendo-aviso">
          <b>{t.reading}</b> {t.wait} {canWrite && t.keepWriting}
        </p>
      </div>
    </section>
  );
}
