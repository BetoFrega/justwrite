import type { Span } from "./lines";
import { drawTeacher, type Pose, REST, svg } from "./teacher";

/** The parts of the wait on the page, as RoastWait renders them. */
export type Parts = {
  teacher: SVGSVGElement;
  caption: HTMLElement;
  /** The window onto the sheet, the sheet that scrolls in it, and what is written on the sheet. */
  frame: HTMLElement;
  sheet: HTMLElement;
  title: HTMLElement;
  body: HTMLElement;
  marks: SVGSVGElement;
  pencil: SVGSVGElement;
};
/** How long a beat lasts and the moment that tells it in a single still, in seconds. */
export type Beat = (stage: Stage) => readonly [length: number, still: number];
type Rect = { x: number; y: number; w: number; h: number };
/** `follow`: the eyes and the head go after the pencil instead of the pose. */
type Acting = Partial<Pose> & { follow?: boolean };
type Job = { pause: number; time: number } & ({ path: string } | { text: string; at: Rect; size: number });
type Running = {
  job: Job;
  elapsed: number;
  from: { x: number; y: number; z: number };
  start: { x: number; y: number };
  draw: (share: number) => { x: number; y: number };
};

const STEP = 1 / 120;
const STILL_MS = 4600;
const HAND = "Homemade Apple";
/** Stiffness and damping of each part: the eyes lead, the head follows, the glasses settle last. */
const SPRINGS: Record<keyof Pose, readonly [number, number]> = {
  yaw: [80, 10.5],
  pitch: [80, 14],
  roll: [55, 11],
  x: [60, 13],
  y: [90, 14],
  browL: [260, 20],
  browR: [260, 20],
  knit: [200, 22],
  tiltL: [220, 22],
  tiltR: [220, 22],
  lid: [420, 38],
  low: [240, 26],
  gx: [520, 42],
  gy: [520, 42],
  glasses: [120, 15],
  mou: [190, 15],
  mouTilt: [170, 15],
  mouth: [170, 20],
  open: [300, 24],
  shoulder: [90, 12],
  phone: [70, 14],
  cup: [70, 14],
};
const PARTS = Object.keys(SPRINGS) as (keyof Pose)[];
const FACE: Acting = {
  browL: 0,
  browR: 0,
  knit: 0,
  tiltL: 0,
  tiltR: 0,
  mou: 0,
  mouTilt: 0,
  mouth: 0,
  open: 0,
  low: 0,
  lid: 0.12,
};
const NEUTRAL: Acting = { ...FACE, glasses: 0, shoulder: 0, phone: 0, cup: 0, roll: 0, x: 0, y: 0, follow: true };

const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(high, n));
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Same seed, same numbers from 0 to 1. */
export function randomFrom(seed: number) {
  let state = seed * 7919 + 17;
  return () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** Everything a beat can ask for. Times are seconds from the start of the beat. */
export class Stage {
  private time = 0;
  private cues: { at: number; run: () => void }[] = [];
  private readonly pose: Pose = { ...REST };
  private readonly target: Pose = { ...REST };
  private readonly speed: Pose = { ...REST, lid: 0 };
  private readonly hair = { x: 0, y: 0, vx: 0, vy: 0 };
  private follow = true;
  private blinking = 0;
  private nextBlink = 1.7;
  private laughedAt = -9;
  private hidden: HTMLElement[][] = [];

  private scroll = 0;
  private scrollTo = 0;
  private scrollSpeed = 0;
  private notes: number[] = [];

  private jobs: Job[] = [];
  private running?: Running;
  private readonly pen: { x: number; y: number; z: number; angle: number; lean: number; idle: number };
  private readonly penBody: SVGGElement;
  private readonly penShadow: SVGPathElement;
  private readonly draw: ReturnType<typeof drawTeacher>;
  private readonly text: Text;
  private readonly random: () => number;

  constructor(
    private readonly parts: Parts,
    seed: number,
    private readonly reduced: boolean,
  ) {
    this.random = randomFrom(seed);
    this.text = parts.body.firstChild as Text;
    parts.teacher.replaceChildren();
    parts.marks.replaceChildren();
    parts.pencil.replaceChildren();
    this.draw = drawTeacher(parts.teacher);
    this.penShadow = svg(
      "path",
      { d: "M0 0L9 -22L85 -112L98 -122L108 -112L98 -101L22 -11Z", fill: "var(--tinta)", opacity: 0.14 },
      parts.pencil,
    );
    this.penBody = svg("g", {}, parts.pencil);
    for (const [d, fill] of [
      ["M0 0L9 -22L22 -11Z", "#ead9b0"],
      ["M0 0L3.6 -8.8L8.8 -4.4Z", "var(--tinta)"],
      ["M9 -22L85 -112L98 -101L22 -11Z", "var(--azul)"],
      ["M13.3 -18.3L89.3 -108.3L93.5 -104.7L17.5 -14.7Z", "#5b74dc"],
      ["M85 -112L92 -120L105 -109L98 -101Z", "var(--fio)"],
      ["M92 -120Q100 -132 108 -125Q115 -118 105 -109Z", "var(--tinta)"],
    ])
      svg("path", { d, fill }, this.penBody);
    this.pen = { x: parts.frame.clientWidth * 0.72, y: parts.frame.clientHeight + 90, z: 1.6, angle: -3, lean: 0, idle: 0 };
  }

  // Acting

  cue(after: number, run: () => void) {
    this.cues.push({ at: this.time + after, run });
  }
  act(after: number, acting: Acting) {
    this.cue(after, () => this.set(acting));
  }
  /** A turn of the head: a small move the other way first, with a blink. It leaves the page. */
  turn(after: number, acting: Acting) {
    this.cue(after, () => {
      const back: Acting = { follow: false };
      for (const part of ["yaw", "pitch", "roll"] as const) {
        const to = acting[part];
        if (to !== undefined) back[part] = this.pose[part] - (to - this.pose[part]) * 0.16;
      }
      this.set(back);
      if ((acting.lid ?? 0) < 0.5) this.blink();
    });
    this.act(after + 0.14, { ...acting, follow: false });
  }
  /** Back to reading, for the next beat. */
  rest(after: number) {
    this.act(after, NEUTRAL);
  }
  relax(after: number, acting: Acting) {
    this.act(after, { ...FACE, ...acting });
  }
  blink() {
    this.blinking = 0.001;
  }
  laugh(after: number) {
    this.cue(after, () => (this.laughedAt = this.time));
  }
  private set({ follow, ...pose }: Acting) {
    Object.assign(this.target, pose);
    if (follow !== undefined) this.follow = follow;
  }

  /** The whole line takes its place at once; its first part shows now and each other part on its cue. */
  say(parts: readonly string[], ...cues: number[]) {
    const line = document.createElement("span");
    this.hidden = parts.map((part, i) => {
      const row = document.createElement("span");
      line.appendChild(row);
      return part.split(" ").map((word, k) => {
        const e = document.createElement("i");
        e.textContent = word;
        if (i) e.style.opacity = "0";
        if (k) row.appendChild(document.createTextNode(" "));
        row.appendChild(e);
        return e;
      });
    });
    this.parts.caption.replaceChildren(line);
    this.reveal(this.hidden[0]);
    cues.forEach((after, i) => this.cue(after, () => this.reveal(this.hidden[i + 1])));
  }
  private reveal(words: HTMLElement[]) {
    words.forEach((word, i) => {
      word.style.opacity = "";
      if (this.reduced) return;
      const rise = [
        { transform: "translateY(.7em)", opacity: 0 },
        { transform: "none", opacity: 1 },
      ];
      word.animate(rise, { duration: 420, delay: i * 28, easing: "cubic-bezier(.16,1,.3,1)", fill: "backwards" });
    });
  }

  // The page

  /** Where a stretch of the piece is on the sheet, one box per line of text. */
  boxes(span: Span): Rect[] {
    const range = document.createRange();
    range.setStart(this.text, Math.min(this.text.length, span.at));
    range.setEnd(this.text, Math.min(this.text.length, span.at + span.length));
    const lines: Rect[] = [];
    for (const box of this.onSheet(range)) {
      const last = lines.at(-1);
      if (last && Math.abs(last.y - box.y) < 4) last.w = box.x + box.w - last.x;
      else if (box.w > 1) lines.push(box);
    }
    return lines.length ? lines : [{ x: this.parts.body.offsetLeft, y: this.parts.body.offsetTop, w: 20, h: 24 }];
  }
  /** The last line of the title. */
  titleBox(): Rect {
    const range = document.createRange();
    range.selectNodeContents(this.parts.title);
    return this.onSheet(range).at(-1)!;
  }
  private onSheet(range: Range): Rect[] {
    const sheet = this.parts.sheet.getBoundingClientRect();
    return Array.from(range.getClientRects(), (r) => ({ x: r.left - sheet.left, y: r.top - sheet.top, w: r.width, h: r.height }));
  }
  show(y: number) {
    const { sheet, frame } = this.parts;
    this.scrollTo = clamp(y - frame.clientHeight * 0.42, -8, Math.max(0, sheet.offsetHeight - frame.clientHeight + 20));
  }
  /** Whether y would be too low on the page to mark. */
  isLow(y: number) {
    return y - this.scrollTo > this.parts.frame.clientHeight * 0.72;
  }
  get height() {
    return this.parts.frame.clientHeight;
  }
  private get margin() {
    return this.parts.body.offsetLeft + this.parts.body.offsetWidth + 22;
  }
  private get narrow() {
    return this.parts.frame.clientWidth < 420;
  }

  // The pencil: each mark waits for the one before it

  private jitter(size: number) {
    return (this.random() - 0.5) * size;
  }
  private ink(path: string, time: number, pause = 0.24) {
    this.jobs.push({ path, time, pause });
  }
  underline(r: Rect, time = 0.4, pause = 0.25) {
    const j = (n: number) => this.jitter(n);
    const y = r.y + r.h;
    this.ink(
      `M${r.x - 3} ${y - 1 + j(2)}C${r.x + r.w * 0.3} ${y - 4 + j(3)} ${r.x + r.w * 0.6} ${y + 3 + j(3)} ${r.x + r.w + 5} ${y - 2 + j(4)}`,
      time,
      pause,
    );
  }
  circle(r: Rect, time = 0.5, pause = 0.24) {
    const size = 1 + this.jitter(0.1);
    const [a, b] = [(r.w / 2 + 6) * size, (r.h / 2 + 1.5) * (2 - size)];
    const [tilt, start, turn] = [this.jitter(0.12), -2.3 + this.jitter(0.7), 6.6 + this.random() * 0.9];
    const points = Array.from({ length: 18 }, (_, k) => {
      const angle = start + (k / 17) * turn;
      const grow = 1 + k * 0.005;
      const x = Math.cos(angle) * a * grow + this.jitter(1.4);
      const y = Math.sin(angle) * b * grow + this.jitter(1.2);
      return [r.x + r.w / 2 + x - y * tilt, r.y + r.h / 2 + y + x * tilt * 0.35];
    });
    let path = `M${points[0]}`;
    points.slice(1).forEach((end, k) => {
      const [before, from, after] = [points[Math.max(0, k - 1)], points[k], points[Math.min(17, k + 2)]];
      const lead = (i: number) => from[i] + (end[i] - before[i]) / 6;
      const tail = (i: number) => end[i] - (after[i] - from[i]) / 6;
      path += `C${lead(0)} ${lead(1)} ${tail(0)} ${tail(1)} ${end}`;
    });
    this.ink(path, time, pause);
  }
  scribble(r: Rect, time = 0.6, pause = 0.26) {
    const turns = Math.max(4, Math.round(r.w / 17));
    let path = `M${r.x - 4} ${r.y + r.h + 1}`;
    for (let k = 1; k <= turns; k++)
      path += `L${r.x + (r.w * k) / turns + this.jitter(4)} ${r.y + r.h + (k % 2 ? 8 : -3) + this.jitter(2)}`;
    this.ink(path, time, pause);
  }
  strikeOut(r: Rect) {
    this.ink(
      `M${r.x - 3} ${r.y + r.h * 0.62}C${r.x + r.w * 0.3} ${r.y + r.h * 0.5} ${r.x + r.w * 0.7} ${r.y + r.h * 0.7} ${r.x + r.w + 5} ${r.y + r.h * 0.46}`,
      0.22,
    );
  }
  tick(r: Rect, pause: number) {
    this.ink(`M${r.x - 1} ${r.y + r.h - 3}l4 6l8 -15`, 0.08, pause);
  }
  dash(x: number, y: number) {
    this.ink(`M${x} ${y}q22 -4 46 -1`, 0.3, 0.2);
  }
  /** A brace in the margin, from one line of text to another. */
  brace(top: Rect, bottom: Rect) {
    const x = this.margin - 16;
    const [from, to] = [top.y, bottom.y + bottom.h];
    const middle = (from + to) / 2;
    this.ink(
      `M${x - 9} ${from + 2}C${x + 3} ${from} ${x} ${from + 8} ${x} ${middle - 8}Q${x} ${middle} ${x + 8} ${middle}Q${x} ${middle} ${x} ${middle + 8}C${x} ${to - 6} ${x + 3} ${to} ${x - 9} ${to}`,
      0.45,
    );
  }
  /** Writes in the margin beside y, below any note already there, and returns the note's box. */
  write(text: string, y: number): Rect {
    const [size, x] = [this.narrow ? 15 : 21, this.margin];
    for (const taken of [...this.notes].sort((a, b) => a - b)) if (Math.abs(taken - y) < size * 1.75) y = taken + size * 1.85;
    this.notes.push(y);
    const room = Math.max(40, this.parts.sheet.offsetWidth - x - 6);
    const probe = svg("text", { "font-family": HAND, "font-size": size }, this.parts.marks);
    probe.textContent = text;
    const width = probe.getComputedTextLength();
    probe.remove();
    const at = { x, y, w: Math.min(width, room), h: size };
    this.jobs.push({ text, at, size: size * clamp(room / width, 0.62, 1), time: 0.07 * text.length + 0.12, pause: 0.26 });
    return { ...at, y: y - size * 0.75 };
  }
  noteBelow(note: Rect, text: string) {
    return this.write(text, note.y + note.h * 2.5);
  }
  dropPencil() {
    this.jobs = [];
  }

  private begin(job: Job): Running {
    const { marks } = this.parts;
    const from = { x: this.pen.x, y: this.pen.y, z: this.pen.z };
    if ("path" in job) {
      const mark = svg("path", { d: job.path, class: "risco" }, marks);
      const length = mark.getTotalLength();
      mark.style.strokeDasharray = `${length + 1}`;
      const draw = (share: number) => {
        const drawn = easeInOut(share) * 0.5 + share * 0.5;
        mark.style.strokeDashoffset = `${(length + 1) * (1 - drawn)}`;
        return mark.getPointAtLength(length * drawn);
      };
      return { job, elapsed: 0, from, start: draw(0), draw };
    }
    const { x, y, w } = job.at;
    const id = `nota-${marks.childElementCount}`;
    const cover = svg("rect", { x: x - 4, y: y - 40, width: 0, height: 70 }, svg("clipPath", { id }, marks));
    svg(
      "text",
      { x, y, class: "nota", "font-family": HAND, "font-size": job.size, "clip-path": `url(#${id})` },
      marks,
    ).textContent = job.text;
    const draw = (share: number) => {
      cover.setAttribute("width", `${share < 1 ? (w + 12) * share : w + 30}`);
      const loop = share * job.text.length * 2 * Math.PI;
      return { x: x + w * share + Math.cos(loop) * 1.6, y: y - 6 + Math.sin(loop) * 5.5 };
    };
    return { job, elapsed: 0, from, start: { x, y: y - 4 }, draw };
  }
  private movePencil(dt: number) {
    const { pen } = this;
    const before = pen.x;
    const next = this.running ? undefined : this.jobs.shift();
    if (next) this.running = this.begin(next);
    let writing = false;
    if (this.running) {
      const { job, from, start, draw } = this.running;
      const elapsed = (this.running.elapsed += dt);
      pen.idle = 0;
      if (elapsed < job.pause) {
        const share = easeInOut(elapsed / job.pause);
        pen.x = from.x + (start.x - from.x) * share;
        pen.y = from.y + (start.y - this.scroll - from.y) * share;
        pen.z = from.z * (1 - share) + Math.sin((Math.PI * elapsed) / job.pause) * 0.55;
      } else {
        const share = Math.min(1, (elapsed - job.pause) / job.time);
        const tip = draw(share);
        Object.assign(pen, { x: tip.x, y: tip.y - this.scroll, z: 0 });
        writing = "text" in job;
        if (share === 1) this.running = undefined;
      }
    } else pen.idle += dt;
    // With nothing to mark, the pencil lies down under the last note.
    const down = pen.idle > 0.4;
    if (pen.idle) pen.z += ((down ? 0 : 0.6) - pen.z) * Math.min(1, dt * 7);
    if (down) {
      const last = this.notes.at(-1);
      const y = clamp(last === undefined ? this.height * 0.6 : last - this.scroll + 26, 60, this.height - 34);
      pen.x += (this.margin - 4 - pen.x) * dt * 5;
      pen.y += (y - pen.y) * dt * 5;
    }
    const pull = this.running ? clamp((pen.x - before) / dt / 420, -1, 1) * 6 : 0;
    pen.lean += (pull - pen.lean) * Math.min(1, dt * 12);
    const angle = down ? 82 : pen.z * 7 - 3 + pen.lean + (writing ? Math.sin(this.time * 26) * 3 : 0);
    pen.angle += (angle - pen.angle) * Math.min(1, dt * (down || pen.angle > 20 ? 9 : 30));
    const [size, lift] = [this.narrow ? 0.72 : 1, pen.z * 13];
    const place = (x: number, y: number, turn: number) =>
      `translate(${x.toFixed(2)} ${y.toFixed(2)}) rotate(${turn.toFixed(2)}) scale(${size})`;
    this.penBody.setAttribute("transform", place(pen.x, pen.y - lift, pen.angle));
    this.penShadow.setAttribute(
      "transform",
      place(pen.x + 2 + lift * 1.1, pen.y + 3 + lift * 0.5, pen.angle + 7 * (1 - Math.min(1, pen.angle / 82))),
    );
  }

  // Time

  private step(dt: number) {
    this.time += dt;
    const due = this.cues.filter((cue) => cue.at <= this.time);
    this.cues = this.cues.filter((cue) => cue.at > this.time);
    for (const cue of due) cue.run();
    this.scrollSpeed += ((this.scrollTo - this.scroll) * 46 - this.scrollSpeed * 12.5) * dt;
    this.scroll += this.scrollSpeed * dt;
    this.movePencil(dt);
    if (this.follow) this.lookAtPage();
    this.nextBlink -= dt;
    if (this.pose.lid > 0.45) this.nextBlink = Math.max(this.nextBlink, 0.4);
    if (this.nextBlink < 0) {
      this.blink();
      this.nextBlink = 2.2 + this.random() * 2.6;
    }
    if (this.blinking) this.blinking = this.blinking + dt < 0.2 ? this.blinking + dt : 0;
    const { pose, target, speed, hair } = this;
    for (const part of PARTS) {
      const [stiffness, damping] = SPRINGS[part];
      speed[part] += ((target[part] - pose[part]) * stiffness - speed[part] * damping) * dt;
      pose[part] += speed[part] * dt;
    }
    hair.vx += ((-speed.yaw * 4 - speed.roll * 0.35 - hair.x) * 150 - hair.vx * 11) * dt;
    hair.x += hair.vx * dt;
    hair.vy += ((-speed.pitch * 3 - speed.y * 0.05 - hair.y) * 150 - hair.vy * 11) * dt;
    hair.y += hair.vy * dt;
  }
  /** The eyes follow the pencil; when it rests, they read along the line. */
  private lookAtPage() {
    const nx = clamp((this.pen.x / this.parts.frame.clientWidth) * 2 - 1, -1, 1);
    const ny = clamp((this.pen.y / this.height) * 2 - 1, -1, 1);
    const line = (this.time * 0.62) % 1;
    const word = line > 0.86 ? 0 : Math.floor((line / 0.86) * 5);
    this.set({
      gx: this.running ? 0.45 + nx * 0.4 : 0.25 + word * 0.1,
      gy: 0.38 + ny * 0.35,
      yaw: 0.32 + nx * 0.22,
      pitch: 0.22 + ny * 0.2,
    });
  }
  private render() {
    const { pose, hair, time } = this;
    this.parts.sheet.style.transform = `translateY(${(-this.scroll).toFixed(2)}px)`;
    const breath = Math.sin(time * 1.7);
    const since = time - this.laughedAt;
    const bounce = since < 1.15 ? -Math.max(0, Math.sin(since * Math.PI * 7.2)) * Math.exp(-since * 1.5) * 9 : 0;
    const lid = Math.max(pose.lid, Math.sin((Math.PI * this.blinking) / 0.2) * 1.05);
    const shoulder = pose.shoulder + breath * 0.12 - bounce * 0.14;
    this.draw({ ...pose, lid, shoulder, y: pose.y + breath * 1.1 + bounce }, { x: hair.x * 1.3, y: hair.y * 1.3 - bounce * 0.5 });
  }
  /** The beat's telling moment, with its marks and its line complete. */
  private finish() {
    this.blinking = 0;
    this.pose.lid = this.target.lid;
    while (this.running || this.jobs.length) this.movePencil(STEP);
    for (let i = 0; i < 200; i++) this.movePencil(STEP);
    this.reveal(this.hidden.flat());
    this.scroll = this.scrollTo;
    this.scrollSpeed = 0;
    this.movePencil(STEP);
    this.render();
  }

  /** Plays the beats in a loop until the returned function is called. Out of sight, it waits. */
  play(beats: Beat[]): () => void {
    let index = 0;
    let end = 0;
    let still = 0;
    const next = () => {
      if (index && index % beats.length === 0) {
        this.parts.marks.replaceChildren();
        this.notes = [];
        this.running = undefined;
      }
      this.jobs = [];
      const [length, moment] = beats[index++ % beats.length](this);
      end = this.time + length;
      still = this.time + moment;
    };
    if (this.reduced) {
      const showStill = () => {
        while (this.time < end) this.step(STEP);
        next();
        while (this.time < still) this.step(STEP);
        this.finish();
      };
      showStill();
      const timer = setInterval(showStill, STILL_MS);
      return () => clearInterval(timer);
    }
    let frame = 0;
    let last = 0;
    const tick = (now: number) => {
      for (let left = Math.min(0.05, (now - last) / 1000); left > 0; left -= STEP) {
        if (this.time >= end) next();
        this.step(Math.min(left, STEP));
      }
      last = now;
      this.render();
      frame = requestAnimationFrame(tick);
    };
    const observer = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(frame);
      last = performance.now();
      if (entry.isIntersecting) frame = requestAnimationFrame(tick);
    });
    this.render();
    observer.observe(this.parts.teacher);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }
}
