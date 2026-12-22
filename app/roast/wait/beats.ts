import type { Language } from "~/domain/language";
import { LINES, observe } from "./lines";
import { type Beat, randomFrom } from "./stage";

export type BeatName =
  | "title"
  | "repeated"
  | "long"
  | "commas"
  | "adverb"
  | "look"
  | "brows"
  | "peek"
  | "lost"
  | "laugh"
  | "two"
  | "call"
  | "speech"
  | "quiet"
  | "imagine"
  | "between"
  | "doubt"
  | "lawyer"
  | "last"
  | "note"
  | "minute";

/**
 * The beats of one wait, in order, none repeated. A usual roast takes 10 to 14 s, which fits three:
 * the title, something found in this very piece, and a glance at the person waiting. The late ones
 * joke about the delay itself.
 */
export function waitOrder(can: (name: BeatName) => boolean, language: Language, seed: number): BeatName[] {
  const random = randomFrom(seed);
  const shuffle = (names: BeatName[]) => {
    for (let i = names.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [names[i], names[j]] = [names[j], names[i]];
    }
    return names;
  };
  const found = shuffle(["repeated", "long", "commas", "adverb"]).filter(can);
  const glances = shuffle(["brows", "look", "peek", "lost"]);
  const open: BeatName = can("title") ? "title" : "look";
  const second = found[0] ?? (language === "pt-BR" ? "call" : "quiet");
  const third = glances.find((name) => name !== open && can(name)) ?? "look";
  const rest = shuffle([
    ...found,
    ...glances,
    "two",
    "laugh",
    "call",
    "quiet",
    "imagine",
    "between",
    "doubt",
    "lawyer",
    "speech",
  ]);
  return [...new Set<BeatName>([open, second, third, ...rest, "last", "note", "minute"])].filter(can);
}

/** The beats this piece allows, in the order of one wait. */
export function waitBeats(title: string, body: string, language: Language, seed: number): Beat[] {
  const beats = makeBeats(title, body, language);
  return waitOrder((name) => !!beats[name], language, seed).map((name) => beats[name]!);
}

/** What the teacher and the pencil do in each beat, timed to the parts of its line. */
function makeBeats(title: string, body: string, language: Language): Partial<Record<BeatName, Beat>> {
  const lines = LINES[language];
  const { margin } = lines;
  const seen = observe(title, body, language);
  const { repeated, long, commas, adverb, speech, first, early, middle, lastWord } = seen;
  const beats: Partial<Record<BeatName, Beat>> = {
    look: (s) => {
      s.say(lines.look);
      s.act(0.1, { follow: true, lid: 0.16 });
      s.cue(0.8, () => s.dropPencil());
      s.act(0.8, { follow: false, gx: -0.75, gy: -0.05, lid: 0.1 });
      s.turn(1.3, { yaw: -1, pitch: -0.05, gx: -0.55, lid: 0.1 });
      s.act(2.2, { browL: 1, tiltL: -0.25, browR: -0.3, roll: -4 });
      s.cue(2.8, () => s.blink());
      s.act(3.1, { mou: 0.9, low: 0.7 });
      s.rest(3.9);
      return [4.2, 3.6];
    },
    minute: (s) => {
      s.say(lines.minute, 2.2);
      s.turn(0.3, { gx: -0.7, gy: 0, yaw: -0.85, pitch: 0.1, browL: 0.6, browR: 0.6, tiltL: -0.6, tiltR: 0.6 });
      s.act(1.3, { low: 0.5, mou: 0.5, lid: 0.1, pitch: 0.35, y: 6 });
      s.act(2.2, { mou: 1.1, low: 0.8, browL: 0.9, browR: 0.9 });
      s.rest(3.4);
      return [4.1, 2.8];
    },
  };
  // Without a single word there is nothing to mark.
  if (!first || !early || !middle || !lastWord) return beats;

  if (seen.title)
    beats.title = (s) => {
      s.show(0);
      const box = s.titleBox();
      s.say(lines.title, 2.5);
      s.act(0.3, { browL: 0.35, browR: 0.3 });
      s.cue(0.3, () => {
        s.underline(box, 0.42, 0.3);
        s.underline({ ...box, y: box.y + 5, w: box.w * 0.7 }, 0.26, 0.12);
      });
      s.act(1.2, { mou: 1.1, browL: 0.85, browR: 0.75, low: 0.7, roll: -4 });
      s.turn(2.1, { gx: -0.75, gy: -0.08, yaw: -0.7, lid: 0, low: 0.2 });
      s.act(2.6, { mou: 0, low: 0, browL: -0.4, browR: -0.4, knit: 0.9, roll: 0, lid: 0.24 });
      s.act(3.35, { follow: true });
      s.cue(3.35, () => s.scribble(box));
      s.act(4.3, { gx: -0.7, gy: 0, follow: false, knit: 0.2 });
      return [4.8, 3.1];
    };

  if (repeated)
    beats.repeated = (s) => {
      const marked = repeated.length > 5 ? [...repeated.slice(0, 4), repeated.at(-1)!] : repeated;
      const boxes = marked.map((word) => s.boxes(word)[0]);
      const end = boxes.at(-1)!;
      const t = 0.55 + marked.length * 0.4;
      s.show(boxes[0].y);
      s.say(lines.repeated(repeated[0].word, repeated.length), t + 0.55);
      boxes.forEach((box, k) => {
        s.cue(0.25 + k * 0.4, () => {
          if (s.isLow(box.y)) s.show(box.y);
          s.circle(box, k ? 0.26 : 0.34, k ? 0.13 : 0.24);
        });
        s.act(0.25 + k * 0.4, { browL: 0.1 + k * 0.18, knit: k * 0.12 });
      });
      s.cue(t, () => s.write(margin.repeated, end.y + end.h * 0.8));
      s.relax(t, { browL: 0.4, lid: 0.16 });
      s.turn(t + 0.42, {
        glasses: 1,
        pitch: 0.3,
        gx: -0.5,
        gy: -0.2,
        yaw: -0.55,
        lid: -0.06,
        knit: 0,
        browL: 1,
        browR: 0.85,
        y: 5,
      });
      s.cue(t + 1.75, () => s.blink());
      s.act(t + 2.2, { mou: 0.8, low: 0.4, roll: -3 });
      s.rest(t + 2.9);
      return [t + 3.2, t + 1.5];
    };

  if (long)
    beats.long = (s) => {
      const boxes = s.boxes(long);
      const [top, bottom] = [boxes[0], boxes.at(-1)!];
      s.show((top.y + bottom.y) / 2);
      s.say(lines.long(long.words), 2.3);
      s.cue(0.3, () => boxes.slice(0, 4).forEach((box, k) => s.underline(box, 0.4, k ? 0.1 : 0.3)));
      s.act(1.4, { lid: 0.42, browL: 0.2, tiltL: -0.5, tiltR: 0.5 });
      s.cue(2.1, () => s.brace(top, bottom));
      s.act(2.35, { shoulder: 1.2, y: -9, mou: 0.5, lid: 0.5, pitch: -0.2, follow: false, gx: 0.3, gy: -0.2 });
      s.act(3.1, { shoulder: -0.8, y: 12, mou: -0.6, lid: 0.8, pitch: 0.4, open: 0.35 });
      s.cue(3.2, () => s.write(margin.long, (top.y + bottom.y + top.h) / 2 + 5));
      s.act(3.9, { open: 0, lid: 0.2, follow: true });
      s.rest(4.4);
      return [4.8, 3.4];
    };

  if (commas)
    beats.commas = (s) => {
      const boxes = commas.map((comma) => s.boxes(comma)[0]);
      const top = boxes[0].y;
      const near = boxes.filter((box) => box.y - top < s.height * 0.55).slice(0, 7);
      const t = 0.6 + near.length * 0.18;
      s.show(top + 40);
      s.say(lines.commas(commas.length), t + 0.55, t + 1.5);
      s.cue(0.25, () => near.forEach((box, k) => s.tick(box, k ? 0.09 : 0.26)));
      s.act(0.4, { knit: 0.4, lid: 0.2 });
      s.act(t, { pitch: 0.6, x: 14, y: 8, knit: 0.9, lid: 0.34, gx: -0.3 });
      s.act(t + 0.9, { knit: 0, lid: -0.05, browL: 0.9, browR: 0.8, x: -6, y: -2, pitch: 0, follow: false, gx: 0.6, gy: 0.5 });
      s.turn(t + 1.7, { yaw: -0.7, gx: -0.7, gy: 0, lid: 0.02, browL: 0.8 });
      s.rest(t + 2.7);
      return [t + 3, t + 2.2];
    };

  if (adverb)
    beats.adverb = (s) => {
      const [box] = s.boxes(adverb);
      s.show(box.y);
      s.say(lines.adverb(adverb.text), 2.3);
      s.cue(0.25, () => s.circle(box));
      s.act(1, { pitch: 0.7, yaw: 0.6, x: 22, y: 12, knit: 0.8, lid: 0.4, browL: -0.3, follow: false, gx: 0.75, gy: 0.45 });
      s.act(3.1, { lid: 0.7, knit: 1 });
      s.cue(3.4, () => s.blink());
      s.act(3.4, { lid: 0.1, knit: 0, browL: 0.7, browR: 0.7, x: 0, y: 0, pitch: 0 });
      s.rest(4);
      return [4.3, 2.8];
    };

  beats.brows = (s) => {
    const [box] = s.boxes(early);
    s.show(box.y);
    s.say(lines.brows, 2);
    s.cue(0.2, () => s.underline(box));
    s.act(0.75, { browL: -0.3, browR: -0.3 });
    s.act(0.9, { browL: 1.35, browR: 1.5, lid: -0.08, y: -4, mou: -0.3 });
    s.act(2, { browR: -0.45, knit: 0.15, tiltR: 0.4, lid: 0.06, y: 0 });
    s.turn(2.75, { yaw: -0.8, gx: -0.7, gy: -0.05, lid: 0.1 });
    s.act(3.3, { mou: 0.6, low: 0.3 });
    s.rest(3.95);
    return [4.2, 3.2];
  };

  beats.peek = (s) => {
    const [top] = s.boxes(first);
    const [end] = s.boxes(lastWord);
    const surprise = { browL: 1.3, browR: 1.2, lid: -0.1, open: 1, y: -5 };
    s.show(top.y);
    s.say(lines.peek, 2.35);
    s.cue(0.3, () => s.show(end.y));
    s.act(0.3, { follow: false, gx: 0.75, gy: 0.8, pitch: 0.6, yaw: 0.6, x: 14, browL: 0.4, lid: 0.05 });
    s.act(1.15, { browL: 0.8, browR: 0.8, mou: 0.4 });
    s.cue(1.6, () => s.show(top.y));
    s.act(1.6, { x: 0, pitch: 0, browL: 0, browR: 0, mou: 0, lid: 0.2 });
    s.turn(2.1, { yaw: -0.75, gx: -0.6, gy: 0, lid: 0.12 });
    s.act(2.7, surprise);
    s.act(3.35, { browL: 0, browR: 0, open: 0, lid: 0.3, y: 0, mou: -0.3 });
    s.act(3.7, { ...surprise, open: 0.8 });
    s.rest(4.3);
    return [4.6, 2.95];
  };

  beats.lost = (s) => {
    const [box] = s.boxes(middle);
    const [end] = s.boxes(lastWord);
    s.show(box.y);
    s.say(lines.lost, 2.5);
    s.cue(0.2, () => s.underline(box));
    s.cue(0.95, () => s.show(end.y));
    s.act(0.95, { follow: false, gx: 0.5, gy: 0.7, pitch: 0.5, knit: 0.5 });
    s.act(1.4, { gx: -0.1, gy: 0.2, knit: 1, browL: 0.4 });
    s.cue(1.75, () => s.show(box.y));
    s.act(1.75, { gx: 0.8, gy: -0.1, pitch: 0.1 });
    s.relax(2.35, { follow: true, browL: 0.4, browR: 0.4 });
    s.cue(2.35, () => s.underline({ ...box, y: box.y + 4 }, 0.45, 0.2));
    s.turn(3.15, { yaw: -0.75, gx: -0.75, gy: -0.05, lid: 0.18 });
    s.act(3.5, { mou: 0.7, low: 0.4 });
    s.rest(4.1);
    return [4.4, 3.8];
  };

  beats.laugh = (s) => {
    const [box] = s.boxes(early);
    s.show(box.y);
    s.say(lines.laugh, 2.55);
    s.cue(0.2, () => s.write(margin.joke, box.y + box.h * 0.8));
    s.act(0.75, { pitch: 0.4, y: 7, lid: 0.5, follow: false, gx: 0.5, gy: 0.3 });
    s.act(0.95, { low: 1, lid: 0.42, browL: 0.8, browR: 0.8, mou: 1.1, open: 1, pitch: -0.6, roll: -10, y: -7 });
    s.laugh(0.95);
    s.act(2.15, { gx: -0.75, gy: 0, yaw: -0.7, low: 0, lid: -0.05, browL: 1, browR: 1, pitch: -0.1, roll: -3 });
    s.act(2.75, { browL: -0.3, browR: -0.3, knit: 0.8, mou: -0.2, open: 0, roll: 0, pitch: 0.1, lid: 0.2 });
    s.act(3.6, { follow: true });
    s.rest(4.2);
    return [4.6, 1.5];
  };

  beats.two = (s) => {
    const [box] = s.boxes(middle);
    s.show(box.y);
    s.say(lines.two, 2.3);
    s.act(0.25, { browL: 0.3, mou: 0.5 });
    s.cue(0.25, () => {
      const note = s.write(margin.struck, box.y + box.h * 0.8);
      s.cue(2, () => s.strikeOut(note));
      s.cue(2.5, () => s.noteBelow(note, margin.kept));
    });
    s.act(1.35, {
      follow: false,
      gx: 0.2,
      gy: -0.7,
      pitch: -0.3,
      yaw: -0.2,
      browL: 0.8,
      tiltL: -0.3,
      browR: 0,
      knit: 0.2,
      mouTilt: -0.9,
    });
    s.act(2.25, { follow: true, browL: -0.1, knit: 0.5, mouTilt: 0, mou: 0 });
    s.act(3.7, { knit: 0, browL: 0.5, browR: 0.5, low: 0.6, mou: 0.9 });
    s.rest(4.3);
    return [4.6, 3.9];
  };

  beats.call = (s) => {
    const [box] = s.boxes(middle);
    s.show(box.y);
    s.say(lines.call, 2.35);
    s.cue(0.25, () => {
      const note = s.write(margin.call, box.y + box.h * 0.8);
      // Dickinson answers in the margin; Machado's phone is answered by his character.
      if (language === "en") s.cue(2.05, () => s.dash(note.x, note.y + note.h * 1.85));
    });
    if (language === "en") {
      s.act(1.2, { follow: false, gx: 0.2, gy: -0.7, pitch: -0.25, browL: 0.6, browR: 0.6 });
      s.act(2.3, { follow: true, pitch: 0, browL: 0.1 });
      s.act(2.9, { knit: 0.8, lid: 0.3, x: 10 });
      s.turn(3.5, { yaw: -0.6, gx: -0.7, gy: 0, lid: 0.02, knit: 0, browL: 1 });
      s.rest(4.3);
      return [4.6, 3.9];
    }
    s.act(0.9, { follow: false, phone: 1, roll: -6, yaw: -0.15, gx: 0.1, gy: -0.6, browL: 0.4, browR: 0.4 });
    s.act(1.6, { mou: 0.4 });
    s.act(2.4, { lid: -0.1, browL: 1.2, browR: 1.2, gx: -0.1, gy: -0.05, mou: -0.4, open: 0.5, y: -4 });
    s.turn(3.1, { yaw: -0.6, gx: -0.7, gy: 0, lid: -0.04 });
    s.rest(3.9);
    return [4.6, 2.9];
  };

  if (speech)
    beats.speech = (s) => {
      const [box] = s.boxes(speech);
      s.show(box.y);
      s.say(lines.speech, 2.2);
      s.cue(0.25, () => s.underline(box));
      s.act(0.7, { browL: 0.6, browR: 0.6, pitch: -0.2 });
      [0.8, 0.15, 0.95, 0.15, 0.7, 0.15, 0.85].forEach((open, k) => s.act(0.8 + k * 0.17, { open, mou: k % 2 ? 0 : 0.4 }));
      s.turn(2.15, { yaw: -0.8, gx: -0.95, gy: -0.5, open: 0, mou: 0, lid: -0.08, browL: 1.1, browR: 1.1 });
      s.act(3, { gx: 0.95 });
      s.cue(3, () => s.blink());
      s.rest(3.7);
      return [4, 2.7];
    };

  beats.quiet = (s) => {
    s.show(s.boxes(middle)[0].y);
    s.say(lines.quiet, 2.4);
    s.act(0.35, { follow: false, cup: 1, yaw: 0.1, gx: 0.3, gy: -0.4, roll: 7, x: 14, y: 6, browL: 0.5, browR: 0.5 });
    s.act(1.2, { lid: 1.05, browL: 0.7, browR: 0.7 });
    s.act(2.35, { lid: -0.1, browL: 1.1, browR: 1.1, gx: 0.6, gy: 0.2, y: -3 });
    s.turn(2.95, { yaw: -0.6, gx: -0.7, gy: 0, lid: 0, roll: 2 });
    s.rest(3.7);
    return [4.4, 2.8];
  };

  beats.imagine = (s) => {
    s.show(s.boxes(early)[0].y);
    s.say(lines.imagine, 2.4);
    s.act(0.4, { follow: false, gx: 0.2, gy: -0.6, pitch: -0.35, yaw: 0 });
    s.act(0.9, { lid: 1.05, browL: 0.7, browR: 0.7, mou: 0.5 });
    s.act(2.3, { roll: -9, yaw: -0.35, browR: 0, knit: 0.3 });
    s.act(3, { roll: 7, yaw: 0.45, browL: 0, browR: 0.8 });
    s.act(3.7, { roll: -3, yaw: 0, browL: 0.8, knit: 0, mou: 1, low: 0.4 });
    s.rest(4.3);
    return [4.7, 2.8];
  };

  beats.between = (s) => {
    const [box] = s.boxes(middle);
    s.show(box.y);
    s.say(lines.between, 2.3);
    s.act(0.4, { pitch: 0.75, yaw: 0.65, x: 26, y: 14, knit: 0.7, lid: 0.4, follow: false, gx: 0.7, gy: 0.4 });
    s.act(1.5, { knit: 1, lid: 0.5, shoulder: 1 });
    s.cue(1.5, () => s.underline({ ...box, y: box.y + 7 }, 0.4, 0.3));
    s.act(2.3, { shoulder: 1.8, x: 20, lid: 0.55, mouTilt: -0.8 });
    s.relax(3.1, { lid: 0.6, mou: -0.5, open: 0.3, x: -6, y: 4, shoulder: -0.7, pitch: -0.1, yaw: 0 });
    s.rest(3.9);
    return [4.3, 2.7];
  };

  beats.doubt = (s) => {
    const [box] = s.boxes(middle);
    s.show(box.y);
    s.say(lines.doubt, 2.6);
    s.act(0.25, { knit: 0.8, lid: 0.25 });
    s.cue(0.25, () => {
      const note = s.write(margin.doubt, box.y + box.h * 0.8);
      s.cue(2.5, () => s.scribble({ ...note, y: note.y - note.h * 0.3, h: note.h * 0.7 }, 0.5, 0.3));
    });
    s.act(1.4, { follow: false, gx: 0.3, gy: -0.75, pitch: -0.3, browL: 0.6, knit: 0.3, mouTilt: -0.8 });
    s.turn(2.2, { yaw: -0.85, gx: -0.75, gy: 0, lid: 0.2, browL: 0, browR: 0, pitch: 0, mouTilt: 0 });
    s.act(3.2, { browL: 0.7, mou: 0.7 });
    s.rest(4.1);
    return [4.5, 3.4];
  };

  beats.lawyer = (s) => {
    const boxes = s.boxes(first);
    s.show(boxes[0].y);
    s.say(lines.lawyer, 2.3);
    s.cue(0.3, () => s.brace(boxes[0], boxes.at(-1)!));
    s.act(1, { knit: 1, lid: 0.32, pitch: 0.4, browL: -0.3, browR: -0.3 });
    s.act(2.2, { follow: false, gx: 0.95, gy: -0.2, knit: 0, browL: 1, browR: 0.4, lid: -0.04, y: -4 });
    s.act(2.8, { gy: 0.5 });
    s.act(3.5, { lid: 0.6, mou: -0.5, shoulder: -0.7, y: 6 });
    s.rest(4.1);
    return [4.5, 2.7];
  };

  beats.last = (s) => {
    const [end] = s.boxes(lastWord);
    const [top] = s.boxes(first);
    s.show(end.y);
    s.say(lines.last(lastWord.text), 2.15);
    s.cue(0.5, () => s.circle(end, 0.45));
    s.act(1.2, { browL: 0.7, browR: 0.7, mou: 0.5 });
    s.cue(1.9, () => s.show(0));
    s.act(1.9, { follow: false, gx: 0.7, gy: -0.6, pitch: -0.3, browL: 0, browR: 0, mou: 0 });
    s.act(2.7, { follow: true, knit: 0.7, lid: 0.32, browL: -0.2, x: 12 });
    s.cue(2.7, () => s.underline(top, 0.4, 0.3));
    s.act(3.7, { browL: 0.7, knit: 0.1 });
    s.rest(4.3);
    return [4.7, 3.6];
  };

  beats.note = (s) => {
    const [box] = s.boxes(early);
    s.show(box.y);
    s.say(lines.note, 2.3);
    s.act(0.25, { mou: 0.9, low: 0.6, browL: 0.4, browR: 0.4 });
    s.cue(0.25, () => {
      const note = s.write(margin.note, box.y + box.h * 0.8);
      s.cue(2.35, () => s.noteBelow(note, margin.noteLater));
    });
    s.act(1.4, { low: 0, mou: 0, lid: -0.02, browL: 0.9, browR: 0.9 });
    s.act(2.1, { knit: 0.9, browL: -0.3, browR: 0.4, lid: 0.28, x: 10 });
    s.turn(3.8, { yaw: -0.6, gx: -0.7, gy: 0, lid: 0.05, knit: 0, browL: 0.3 });
    s.rest(4.5);
    return [4.8, 4.2];
  };

  return beats;
}
