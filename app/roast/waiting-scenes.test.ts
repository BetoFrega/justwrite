import { expect, test } from "vitest";

import { LANGUAGES } from "~/domain/language";
import { FIRST_LATE_SCENE, OPENING_SCENES, WAITING_SCENES, waitingScenes } from "./waiting-scenes";

test.each(LANGUAGES)("a wait in %s shows every scene once, the late ones in order and only after a usual roast", (language) => {
  const { any, late } = WAITING_SCENES[language];
  for (const seed of Array.from({ length: 50 }, (_, i) => i)) {
    const scenes = waitingScenes(language, seed);
    expect(new Set(scenes.map(([phrase]) => phrase)).size).toBe(any.length + late.length);
    expect(scenes.filter((scene) => late.includes(scene))).toEqual(late);
    expect(scenes.findIndex((scene) => late.includes(scene))).toBe(FIRST_LATE_SCENE);
    const opening = scenes.slice(0, OPENING_SCENES).map(([, pose]) => pose);
    expect(new Set(opening).size).toBe(OPENING_SCENES);
    expect(opening).not.toContain("reading");
    expect(opening[0]).not.toBe("away");
  }
});

test("the same wait gives the same scenes on the server and in the browser, and waits start differently", () => {
  expect(waitingScenes("pt-BR", 501)).toEqual(waitingScenes("pt-BR", 501));
  const openings = Array.from({ length: 30 }, (_, text) => waitingScenes("pt-BR", text * 100 + 1)[0][0]);
  expect(new Set(openings).size).toBeGreaterThan(10);
});
