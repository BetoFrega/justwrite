import type { Language } from "~/domain/language";

/** What the teacher does while a phrase shows; app.css has one .pose-* rule set for each. */
export type Pose = "reading" | "staring" | "striking" | "scratching" | "coffee" | "sighing" | "napping" | "away";
export type Scene = readonly [phrase: string, pose: Pose];

/** Written for each language, not translated. The late ones joke about the delay itself, in this order. */
export const WAITING_SCENES: Record<Language, { any: Scene[]; late: Scene[] }> = {
  "pt-BR": {
    any: [
      ["Alimentando as vírgulas", "reading"],
      ["Desentortando o itálico", "striking"],
      ["Levando o gerúndio para passear", "away"],
      ["Pesando os advérbios, um a um", "staring"],
      ["Passando a ferro uma frase amarrotada", "striking"],
      ["Separando o sujeito do predicado. Eles brigaram", "staring"],
      ["Procurando o clímax embaixo do sofá", "scratching"],
      ["Interrogando o narrador, que mudou a versão", "staring"],
      ["Pedindo silêncio às onomatopeias", "staring"],
      ["Regando o subtexto", "coffee"],
      ["Negociando a saída de um adjetivo", "striking"],
      ["Perguntando ao protagonista se ele está bem", "scratching"],
      ["Consultando Machado, que mandou dizer que não está", "coffee"],
      ["Medindo com uma vareta a profundidade da metáfora", "staring"],
      ["Devolvendo um clichê ao dono", "striking"],
      ["Convencendo a crase a aparecer", "scratching"],
      ["Servindo café ao leitor imaginário", "coffee"],
      ["Contando sílabas nos dedos. Faltaram dedos", "scratching"],
      ["Promovendo uma acareação entre título e texto", "staring"],
      ["Trocando a água do ponto e vírgula", "coffee"],
      ["Ensaiando cara de quem não chorou", "sighing"],
      ["Conferindo se a última frase trancou a porta", "reading"],
      ["Tirando o pó do segundo parágrafo", "scratching"],
      ["Acalmando um ponto de exclamação", "sighing"],
    ],
    late: [
      ["Relendo, agora de óculos", "reading"],
      ["Mandando buscar mais tinta vermelha", "striking"],
      ["Perdendo uma discussão com o terceiro parágrafo", "sighing"],
      ["Descansando os olhos só um minutinho", "napping"],
      ["O professor foi esticar as pernas. Volta já", "away"],
    ],
  },
  en: {
    any: [
      ["Feeding the commas", "reading"],
      ["Straightening the italics", "striking"],
      ["Walking the dangling participles", "away"],
      ["Weighing the adverbs. Gravely", "staring"],
      ["Ironing a wrinkled paragraph", "striking"],
      ["Splitting an infinitive to see what’s inside", "striking"],
      ["Looking for the climax behind the couch", "scratching"],
      ["Asking the narrator to repeat that under oath", "staring"],
      ["Shushing the onomatopoeia", "staring"],
      ["Watering the subtext", "coffee"],
      ["Killing a darling. It was quick", "striking"],
      ["Asking your protagonist how they’re really doing", "scratching"],
      ["Refereeing an Oxford comma dispute", "sighing"],
      ["Testing the metaphors for load", "staring"],
      ["Returning a cliché to its rightful owner", "striking"],
      ["Coaxing the apostrophe out from under the porch", "scratching"],
      ["Pouring coffee for the imaginary reader", "coffee"],
      ["Counting syllables. Running out of fingers", "scratching"],
      ["Seating the subject next to the verb", "staring"],
      ["Giving the semicolon a pep talk; it needed one", "sighing"],
      ["Practicing a straight face for the good bits", "staring"],
      ["Checking that the last line locked the door", "reading"],
      ["Dusting the passive voice for fingerprints", "scratching"],
      ["Talking an exclamation point down", "sighing"],
    ],
    late: [
      ["Reading it again, with glasses this time", "reading"],
      ["Sending out for more red ink", "striking"],
      ["Losing an argument with your third paragraph", "sighing"],
      ["Just resting the eyes", "napping"],
      ["The teacher went to stretch their legs. Back soon", "away"],
    ],
  },
};

export const SCENE_MS = 3400;
/** A usual roast takes 10 to 14 s: this many scenes, each with a different pose and none just reading. */
export const OPENING_SCENES = 4;
/** By the eighth scene, 24 s in, the wait is a long one. */
export const FIRST_LATE_SCENE = 7;

/**
 * The scenes of one wait, none repeated: shuffled by the seed, so the server and the browser agree,
 * with the liveliest variety first and a late scene in every other place from FIRST_LATE_SCENE on.
 */
export function waitingScenes(language: Language, seed: number): Scene[] {
  const { any, late } = WAITING_SCENES[language];
  const shuffled = [...any];
  let random = seed;
  for (let i = shuffled.length - 1; i > 0; i--) {
    random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((random / 2 ** 32) * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const opening = shuffled
    .filter(([, pose], i) => pose !== "reading" && shuffled.findIndex((scene) => scene[1] === pose) === i)
    .slice(0, OPENING_SCENES);
  // An empty desk is funny only once the teacher has been seen there.
  if (opening[0][1] === "away") opening.push(opening.shift()!);
  const scenes = [...opening, ...shuffled.filter((scene) => !opening.includes(scene))];
  late.forEach((scene, i) => scenes.splice(FIRST_LATE_SCENE + 2 * i, 0, scene));
  return scenes;
}
