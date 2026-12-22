import type { Language } from "~/domain/language";

/** Common words, which say nothing about a piece when they repeat. */
const COMMON: Record<Language, string[]> = {
  "pt-BR":
    "para como mais muito quando onde porque pela pelo pelos pelas esse essa este esta isso isto aquele aquela dele dela eles elas você vocês está estava estavam tinha tinham tenho havia seria uma umas uns com sem dos das nos nas que não mas por ele ela seu sua seus suas meu minha então ainda também depois antes entre sobre tudo todo toda cada foi era são ser ter tem fazer faz disse sido até mesmo assim numa num aqui agora nunca sempre nada".split(
      " ",
    ),
  en: "that this with from have were they them their there then than what when where which while would could should your you’re you’ll into over under about after before because been being just like only some such very don’t it’s didn’t wasn’t couldn’t doesn’t won’t can’t was had has her his him she for and the not but out are all its down back again through said says here will can one never always nothing".split(
    " ",
  ),
};
/** Words that end like an adverb and are not one. */
const NOT_ADVERBS: Record<Language, string[]> = {
  "pt-BR":
    "experimente cumprimente movimente inclemente aumente alimente lamente fermente atormente documente fundamente argumente regulamente ornamente semente veemente demente clemente complemente implemente incremente juramente sedimente apimente arrebente comente".split(
      " ",
    ),
  en: "family only early reply supply assembly butterfly belly friendly elderly lonely lovely ugly jelly bully rally silly curly daily weekly monthly multiply imply apply anomaly monopoly likely".split(
    " ",
  ),
};
const WORD = /\p{L}+(?:[’'-]\p{L}+)*/gu;
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** A stretch of the piece: where it starts and how long it is. */
export type Span = { at: number; length: number };

/**
 * What the lines can mention about a piece, found without judging it. A piece may lack any of it:
 * a scene shows only when what it needs is there.
 */
export function observe(title: string, body: string, language: Language) {
  const words = [...body.matchAll(WORD)].map((m) => ({
    word: m[0].toLowerCase().replaceAll("'", "’"),
    text: m[0],
    at: m.index,
    length: m[0].length,
  }));
  const by = new Map<string, typeof words>();
  for (const x of words) if (x.length > 3 && !COMMON[language].includes(x.word)) by.set(x.word, [...(by.get(x.word) ?? []), x]);
  const repeated = [...by.values()]
    .filter((v) => v.length > 2)
    .sort((a, b) => b.length - a.length)
    .at(0);
  const sentences = [...body.matchAll(/[^.!?…\n]+[.!?…]*/g)]
    .map((m) => ({ at: m.index + m[0].search(/\S/), length: m[0].trim().length, words: (m[0].match(WORD) ?? []).length }))
    .filter((s) => s.words);
  const longest = [...sentences].sort((a, b) => b.words - a.words).at(0);
  const commas = [...body.matchAll(/,/g)].map((m) => ({ at: m.index, length: 1 }));
  const adverb = words.find(
    (x) =>
      (language === "pt-BR" ? /.{4,}mente$/ : /.{4,}ly$/).test(x.word) &&
      !NOT_ADVERBS[language].includes(x.word) &&
      x.text[0] === x.text[0].toLowerCase(),
  );
  const speech = [...body.matchAll(/^\s*[–—-]\s*\S.*$|[“"][^”"\n]{4,}[”"]/gm)].find(
    (m) => (m[0].match(WORD) ?? []).length > 2 && /[.!?…,]/.test(m[0]),
  );
  const sentence = (share: number): Span | undefined => sentences[Math.floor(sentences.length * share)];
  return {
    title: !/^(sem t[ií]tulo|untitled|título|title)?$/i.test(title.trim()),
    repeated,
    long: longest && longest.words >= 28 ? longest : undefined,
    commas: commas.length > 5 ? commas : undefined,
    adverb,
    speech: speech && { at: speech.index + speech[0].search(/\S/), length: Math.min(60, speech[0].trim().length) },
    first: sentence(0),
    early: sentence(0.3),
    middle: sentence(0.55),
    lastWord: words.at(-1),
  };
}
export type Observed = ReturnType<typeof observe>;

const NUMBERS: Record<Language, string[]> = {
  "pt-BR": "zero um dois três quatro cinco seis sete oito nove dez onze doze".split(" "),
  en: "zero one two three four five six seven eight nine ten eleven twelve".split(" "),
};
const number = (l: Language, n: number) => NUMBERS[l][n] ?? n;
const andOneMore = (l: Language, n: number) => (n > 11 ? [n, n + 1] : [NUMBERS[l][n], NUMBERS[l][n + 1]]);
type Line = readonly string[];
type Lines = {
  title: Line;
  repeated: (word: string, times: number) => Line;
  long: (words: number) => Line;
  commas: (count: number) => Line;
  adverb: (word: string) => Line;
  last: (word: string) => Line;
  look: Line;
  laugh: Line;
  two: Line;
  call: Line;
  quiet: Line;
  speech: Line;
  lawyer: Line;
  note: Line;
  minute: Line;
  brows: Line;
  peek: Line;
  lost: Line;
  imagine: Line;
  between: Line;
  doubt: Line;
  /** What the pencil writes in the margin. */
  margin: Record<"repeated" | "long" | "kept" | "struck" | "call" | "note" | "noteLater" | "joke" | "doubt", string>;
};
/**
 * Written for each language, not translated. The parts of a line show one by one, each on its acting.
 * No line judges the piece or hints at the roast.
 */
export const LINES: Record<Language, Lines> = {
  "pt-BR": {
    title: ["Gostou do título.", "Se perguntarem, vai negar."],
    repeated: (w, n) => [`“${cap(w)}” apareceu ${number("pt-BR", n)} vezes.`, "Ele já cumprimenta."],
    long: (n) => [`Esta frase tem ${n} palavras.`, "Quando entrou, ele era jovem."],
    commas: (n) => {
      const [a, b] = andOneMore("pt-BR", n);
      return [`Contou ${a} vírgulas.`, `Recontou, deu ${b}.`, "Elas se mexem."];
    },
    look: ["Ele sabe que você está olhando."],
    laugh: ["Riu da própria piada.", "Viu que você viu."],
    two: ["Está entre duas palavras.", "Uma é gentil."],
    call: ["Ligou para Machado de Assis.", "Quem atendeu foi Brás Cubas."],
    adverb: (w) => [`Está encarando “${w}”.`, `“${cap(w)}” não piscou.`],
    quiet: ["Parou para escutar a página.", "Lá de dentro pediram silêncio."],
    speech: ["Leu a fala em voz alta.", "O vizinho respondeu."],
    last: (w) => [`Terminou em “${w}”.`, "Voltou para ver se a primeira frase já sabia."],
    lawyer: ["Chamou o narrador para uma conversa.", "O narrador levou advogado."],
    note: ["Deixou um lembrete na margem.", "Já não lembra do quê."],
    minute: ["Pediu mais um minuto emprestado.", "Jura que devolve."],
    brows: ["Levantou as sobrancelhas.", "Só uma voltou."],
    peek: ["Espiou o final.", "Agora está ensaiando surpresa."],
    lost: ["Perdeu a linha", "e chamou de releitura."],
    imagine: ["Fechou os olhos para imaginar a cena.", "Já está mudando os móveis."],
    between: ["Foi ler nas entrelinhas.", "É apertado lá dentro."],
    doubt: ["Teve uma dúvida de crase.", "Você não viu nada."],
    margin: {
      repeated: "oi de novo",
      long: "ufa",
      struck: "curioso",
      kept: "curiosíssimo",
      call: "Machado?",
      note: "isto!",
      noteLater: "isto o quê?",
      joke: "haha",
      doubt: "à? a?",
    },
  },
  en: {
    title: ["He likes the title.", "He will deny this."],
    repeated: (w, n) => [`“${cap(w)}” turns up ${number("en", n)} times.`, "He’s started saying hello."],
    long: (n) => [`This sentence is ${n} words long.`, "He was a younger man when he went in."],
    commas: (n) => {
      const [a, b] = andOneMore("en", n);
      return [`He counted ${a} commas.`, `Then ${b}.`, "They’re moving."];
    },
    look: ["He knows you’re watching."],
    laugh: ["He laughed at his own joke.", "Then he saw you."],
    two: ["He’s down to two words.", "One of them is kind."],
    call: ["He asked Emily Dickinson for notes.", "She sent a dash."],
    adverb: (w) => [`He’s staring down “${w}.”`, `“${cap(w)}” hasn’t blinked.`],
    quiet: ["He stopped to listen to the page.", "Somebody in there shushed him."],
    speech: ["He read the dialogue out loud.", "The neighbor answered."],
    last: (w) => [`It ends on “${w}.”`, "He’s gone back to ask the first line if it knew."],
    lawyer: ["He asked your narrator a few questions.", "The narrator brought a lawyer."],
    note: ["He left himself a note.", "He has no idea what it means."],
    minute: ["He’d like to borrow one more minute.", "He’s good for it."],
    brows: ["Both eyebrows went up.", "One came back down."],
    peek: ["He peeked at the ending.", "Now he’s rehearsing surprise."],
    lost: ["He lost his place", "and called it rereading."],
    imagine: ["He closed his eyes to picture it.", "He’s moving the furniture."],
    between: ["He’s reading between the lines.", "It’s tight in there."],
    doubt: ["He had to look up “lay” and “lie.”", "You saw nothing."],
    margin: {
      repeated: "hi again",
      long: "phew",
      struck: "interesting",
      kept: "very!",
      call: "Emily?",
      note: "this!",
      noteLater: "this what?",
      joke: "haha",
      doubt: "lay? lie?",
    },
  },
};
