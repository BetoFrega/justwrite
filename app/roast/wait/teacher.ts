/**
 * The teacher who reads during the wait: a three-quarter bust in the page's colors. Its points carry
 * depth, so turning the head shifts near features more than far ones.
 */
const INK = "var(--tinta)",
  PAPER = "var(--papel)",
  BLUE = "var(--azul)";
type Attributes = Record<string, string | number>;
/** x, y and, on a corner, 1: the curve does not round it. */
type Point = [x: number, y: number, corner?: number];

export function svg<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Attributes,
  parent?: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const k in attributes) e.setAttribute(k, String(attributes[k]));
  parent?.appendChild(e);
  return e;
}

/** A smooth path through the points, closed unless told otherwise. */
function spline(P: Point[], closed = true, t = 0.17) {
  const n = P.length,
    at = (i: number) => (closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]);
  let d = `M${P[0][0].toFixed(1)} ${P[0][1].toFixed(1)}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = at(i - 1),
      b = at(i),
      c = at(i + 1),
      e = at(i + 2);
    const k1 = b[2] ? 0 : t,
      k2 = c[2] ? 0 : t;
    d += `C${(b[0] + (c[0] - a[0]) * k1).toFixed(1)} ${(b[1] + (c[1] - a[1]) * k1).toFixed(1)} ${(c[0] - (e[0] - b[0]) * k2).toFixed(1)} ${(c[1] - (e[1] - b[1]) * k2).toFixed(1)} ${c[0].toFixed(1)} ${c[1].toFixed(1)}`;
  }
  return d + (closed ? "Z" : "");
}
/** Every part that moves, at rest. Lids: 0 open, 1 closed. Eyes: -1 to 1. The rest: about 1 at full play. */
export const REST = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  x: 0,
  y: 0,
  browL: 0,
  browR: 0,
  knit: 0,
  tiltL: 0,
  tiltR: 0,
  lid: 0.12,
  low: 0,
  gx: 0,
  gy: 0,
  glasses: 0,
  mou: 0,
  mouTilt: 0,
  mouth: 0,
  open: 0,
  shoulder: 0,
  phone: 0,
  cup: 0,
};
export type Pose = typeof REST;
/** The hair trails the head: how far behind it is, across and down. */
type Hair = { x: number; y: number };

/** Draws the teacher into an empty svg and returns the function that puts it in a pose. */
export function drawTeacher(root: SVGSVGElement): (s: Pose, hair: Hair) => void {
  const path = (p: Element, a: Attributes) => svg("path", a, p);
  const body = svg("g", { transform: "translate(15 -88)" }, root),
    head = svg("g", {}, root);
  const defs = svg("defs", {}, root);
  const clip = (id: string) => path(svg("clipPath", { id }, defs), {});
  const cFace = clip("professor-rosto"),
    cL = clip("professor-olho-1"),
    cR = clip("professor-olho-2");
  const B = {
    torso: path(body, { fill: INK }),
    lapel: path(body, { fill: "none", stroke: PAPER, "stroke-width": 2.5, "stroke-linecap": "round" }),
    neck: path(body, { fill: PAPER }),
    neckS: path(body, { fill: BLUE }),
    roll: path(body, { fill: BLUE }),
    rib: path(body, { fill: "none", stroke: INK, "stroke-width": 2.5, "stroke-linecap": "round" }),
  };
  const back = path(head, { fill: INK }),
    face = path(head, { fill: PAPER });
  const inF = svg("g", { "clip-path": "url(#professor-rosto)" }, head);
  const shade = path(inF, { fill: BLUE });
  const jaw = path(head, { fill: "none", stroke: INK, "stroke-width": 3, "stroke-linecap": "round" });
  const ear = path(head, { fill: PAPER });
  const earIn = path(head, { fill: "none", stroke: INK, "stroke-width": 3.5, "stroke-linecap": "round" });
  const mouth = path(head, { fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round" });
  const open = path(head, { fill: INK });
  const tongue = path(head, { fill: BLUE });
  const noseS = path(head, { fill: BLUE });
  const nose = path(head, { fill: PAPER });
  const noseL = path(head, {
    fill: "none",
    stroke: INK,
    "stroke-width": 4,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
  });
  const mou = path(head, { fill: INK });
  const mouHi = path(head, { fill: "none", stroke: PAPER, "stroke-width": 2.5, "stroke-linecap": "round" });
  const eyes = (
    [
      ["professor-olho-1", cL],
      ["professor-olho-2", cR],
    ] as const
  ).map(([id, c]) => {
    const gg = svg("g", { "clip-path": `url(#${id})` }, head);
    return {
      c,
      bg: path(gg, { fill: PAPER }),
      p: svg("ellipse", { fill: INK, ry: 10.5 }, gg),
      glint: svg("circle", { fill: "#fff", r: 2.4 }, gg),
      lid: path(gg, { fill: PAPER }),
      lash: path(gg, { fill: "none", stroke: INK, "stroke-width": 5, "stroke-linecap": "round" }),
      low: path(gg, { fill: PAPER }),
      lowL: path(gg, { fill: "none", stroke: INK, "stroke-width": 2.5 }),
    };
  });
  const temple = path(head, { fill: "none", stroke: INK, "stroke-width": 7, "stroke-linecap": "round" });
  const lensL = path(head, { fill: "none", stroke: INK, "stroke-width": 8 });
  const lensR = path(head, { fill: "none", stroke: INK, "stroke-width": 8 });
  const bridge = path(head, { fill: "none", stroke: INK, "stroke-width": 7, "stroke-linecap": "round" });
  const hair = path(head, { fill: INK });
  const st = [0, 1, 2].map(() => path(head, { fill: "none", stroke: PAPER, "stroke-width": 3, "stroke-linecap": "round" }));
  const bL = path(head, { fill: INK });
  const bR = path(head, { fill: INK });
  // one hand, two jobs: hold the receiver or cup the ear
  const line = (g: Element, d: string, w: number, c: string) =>
    path(g, { d, fill: "none", stroke: c, "stroke-width": w, "stroke-linecap": "round", "stroke-linejoin": "round" });
  const both = (g: Element, d: string, w: number, fill = PAPER, edge = INK, e = 4) => {
    line(g, d, w + e * 2, edge);
    line(g, d, w, fill);
  };
  const arm = (g: Element, d: string, cuff: string) => {
    line(g, d, 84, INK);
    path(g, { d: cuff, fill: "none", stroke: PAPER, "stroke-width": 9 });
  };
  const phone = svg("g", {}, head),
    cup = svg("g", {}, head);
  arm(phone, "M-142 128C-168 190 -186 250 -196 420", "M-181 112Q-146 136 -104 128");
  path(phone, {
    d: "M-150 34C-136 14 -98 12 -88 34C-78 62 -84 104 -108 122C-134 132 -160 118 -164 92C-166 70 -160 50 -150 34Z",
    fill: PAPER,
    stroke: INK,
    "stroke-width": 4,
  });
  both(phone, "M-108 -22C-126 24 -112 82 -64 118", 18, INK, PAPER, 3.5);
  both(phone, "M-116 -30L-96 -20", 30, INK, PAPER, 3.5);
  both(phone, "M-74 126L-56 110", 28, INK, PAPER, 3.5);
  line(phone, "M-108 -22C-126 24 -112 82 -64 118", 18, INK);
  ["M-140 40Q-116 26 -99 36", "M-146 60Q-118 46 -96 56", "M-146 81Q-116 68 -90 76", "M-138 101Q-112 90 -86 94"].forEach((d) =>
    both(phone, d, 13),
  );
  path(phone, { d: "M-152 48C-138 34 -134 40 -134 60C-134 86 -128 104 -120 114C-140 122 -156 108 -158 88Z", fill: PAPER });
  arm(cup, "M-160 118C-184 180 -198 250 -206 420", "M-196 96Q-162 122 -122 112");
  ["M-160 40C-172 6 -166 -30 -154 -54", "M-146 34C-154 -4 -146 -44 -132 -66", "M-132 34C-136 0 -128 -36 -114 -56"].forEach((d) =>
    both(cup, d, 15),
  );
  path(cup, {
    d: "M-172 32C-160 20 -124 18 -118 34C-110 60 -112 92 -124 108C-146 118 -174 106 -178 82C-180 62 -180 46 -172 32Z",
    fill: PAPER,
    stroke: INK,
    "stroke-width": 4,
  });
  path(cup, { d: "M-168 40C-156 30 -130 28 -124 38L-126 52L-166 52Z", fill: PAPER });
  both(cup, "M-128 78Q-108 74 -98 56", 14);
  line(cup, "M-134 72L-124 80", 13, PAPER);
  const set = (e: Element, d: string) => e.setAttribute("d", d);
  return (s, trail) => {
    const Y = s.yaw * 34,
      Pt = s.pitch * 26,
      f = Math.max(0, -s.yaw);
    const p = (x: number, y: number, d = 0, c = 0): Point => [x + Y * d, y + Pt * (d * 0.8 + 0.2), c];
    const hp = (x: number, y: number, d = 0, k = 0, c = 0): Point => [
      x + Y * d + trail.x * k,
      y + Pt * (d * 0.8 + 0.2) + trail.y * k,
      c,
    ];
    head.setAttribute(
      "transform",
      `translate(${(345 + s.x).toFixed(2)} ${(212 + s.y).toFixed(2)}) rotate(${s.roll.toFixed(2)} -10 130)`,
    );
    for (const [e, v] of [
      [phone, s.phone],
      [cup, s.cup],
    ] as const) {
      e.style.display = v > 0.01 ? "" : "none";
      e.setAttribute(
        "transform",
        `translate(${(-Y * 0.32 - (1 - v) * 70).toFixed(2)} ${(Pt * -0.05 + (1 - v) * 330).toFixed(2)}) rotate(${((1 - v) * -24).toFixed(2)} -140 200)`,
      );
    }
    // body
    const sh = s.shoulder * 10,
      nx = s.x * 0.45,
      ny = s.y * 0.4,
      ux = s.x + s.roll * 1.6;
    set(
      B.torso,
      spline([
        [-420, 900, 1],
        [-420, 640, 1],
        [-150, 528 - sh * 0.6],
        [60, 466 - sh],
        [156, 430 - sh],
        [236 + nx, 404 - sh * 0.5 + ny],
        [300 + nx, 396 + ny],
        [366 + nx, 402 - sh * 0.4 + ny],
        [452, 428 - sh],
        [560, 464 - sh],
        [760, 520 - sh * 0.6],
        [1000, 620, 1],
        [1000, 900, 1],
      ]),
    );
    set(B.lapel, `M${238 + nx} ${416 + ny}Q246 440 262 466M${372 + nx} ${414 + ny}Q378 440 366 464`);
    set(
      B.neck,
      spline([
        [272 + ux, 330 + ny, 1],
        [270 + nx, 420 + ny, 1],
        [374 + nx, 420 + ny, 1],
        [366 + ux, 350 + ny, 1],
      ]),
    );
    set(
      B.neckS,
      spline(
        [
          [262 + ux, 330 + ny, 1],
          [264 + nx, 424 + ny, 1],
          [338 + nx, 424 + ny, 1],
          [356 + nx, 404 + ny],
          [374 + nx, 386 + ny, 1],
          [374 + ux, 330 + ny, 1],
        ],
        true,
        0.1,
      ),
    );
    set(
      B.roll,
      spline([
        [256 + nx, 398 + ny],
        [318 + nx, 414 + ny],
        [380 + nx, 396 + ny],
        [388 + nx, 424 + ny],
        [374 + nx, 446 + ny],
        [318 + nx, 458 + ny],
        [258 + nx, 448 + ny],
        [248 + nx, 424 + ny],
      ]),
    );
    set(
      B.rib,
      [0, 1, 2, 3, 4, 5]
        .map((i) => `M${276 + i * 17 + nx} ${(412 + ny + Math.sin((i / 5) * 3.14) * 6).toFixed(1)}q-1 14 1 27`)
        .join(""),
    );
    // skull behind + face
    set(
      back,
      spline([
        hp(-60, -118, -0.3, 0.4),
        hp(-112, -70, -0.6, 0.3),
        hp(-122, 0, -0.6, 0.2),
        hp(-104, 52, -0.5, 0.1),
        hp(-72, 70, -0.3),
        hp(-40, 0),
        hp(20, -100, 0.2),
      ]),
    );
    const outline = [
      p(-70, -70, -0.1),
      p(-10, -96, 0.3),
      p(50, -90, 0.5),
      p(86 + f * 12, -50, 0.62),
      p(89 + f * 12, -20, 0.6),
      p(92 + f * 12, 16, 0.55),
      p(86 + f * 12, 52, 0.55),
      p(81 + f * 11, 88, 0.6),
      p(72 + f * 7, 116, 0.62),
      p(36, 130, 0.6),
      p(-18, 112, 0.3),
      p(-58, 78, 0),
      p(-76, 30, -0.15),
    ];
    const fd = spline(outline);
    set(face, fd);
    set(cFace, fd);
    set(
      shade,
      spline(
        [
          p(-100, -90, -0.2, 1),
          p(-46, -80, 0.1),
          p(-44, -30, 0.1),
          p(-34, 14, 0.2),
          p(-22, 50, 0.25),
          p(6, 86, 0.4),
          p(44, 106, 0.55),
          p(74, 104, 0.6),
          p(60, 150, 0.5, 1),
          p(-100, 150, -0.2, 1),
        ],
        true,
        0.2,
      ),
    );
    set(jaw, spline([p(72 + f * 7, 116, 0.62), p(36, 130, 0.6), p(-18, 112, 0.3), p(-58, 78, 0)], false));
    set(
      ear,
      spline([
        p(-74, -14, -0.25),
        p(-94, -26, -0.35),
        p(-108, -6, -0.4),
        p(-100, 26, -0.35),
        p(-82, 42, -0.28),
        p(-68, 24, -0.2),
      ]),
    );
    set(earIn, spline([p(-78, -6, -0.28), p(-92, -12, -0.35), p(-96, 4, -0.36), p(-84, 14, -0.3), p(-86, 28, -0.3)], false));
    // nose
    const n1 = p(40, -20, 0.72),
      n2 = p(62, -2, 0.95),
      n3 = p(98 - f * 18, 34, 1.25),
      n4 = p(92 - f * 18, 52, 1.2),
      n5 = p(66, 56, 1),
      n6 = p(44, 50, 0.85),
      n7 = p(38, 36, 0.8);
    set(nose, spline([n1, n2, n3, n4, n5, n6, n7]));
    set(noseS, spline([n6, [n5[0], n5[1] + 8], [n4[0] - 2, n4[1] + 10], n4, n5]));
    set(
      noseL,
      spline([[n2[0] + (n3[0] - n2[0]) * 0.45, n2[1] + (n3[1] - n2[1]) * 0.4], n3, n4, n5], false) +
        `M${n7[0]} ${n7[1] - 4}q-8 10 3 18`,
    );
    // moustache
    const mt = s.mouTilt * 9;
    const M = (x: number, y: number, d: number, k = 0): Point => {
      const q = p(x, y, d);
      const e = Math.min(1, Math.abs(k));
      return [q[0] - (k < -0.5 ? f * 8 : 0), q[1] - s.mou * (2 + 13 * e * e) + k * mt, 0];
    };
    set(
      mou,
      spline([
        M(66, 56, 1.0),
        M(90, 62, 1.02, -0.6),
        M(104, 78, 0.9, -1),
        M(98, 86, 0.88, -1),
        M(78, 82, 0.95, -0.4),
        M(62, 80, 0.95),
        M(38, 92, 0.75, 0.6),
        M(4, 96, 0.5, 1),
        M(-4, 88, 0.48, 1),
        M(14, 74, 0.6, 0.7),
        M(38, 58, 0.8, 0.3),
      ]),
    );
    set(
      mouHi,
      spline([M(58, 64, 0.95), M(40, 72, 0.8, 0.4), M(20, 84, 0.62, 0.8)], false) +
        spline([M(72, 66, 1), M(84, 72, 0.98, -0.6)], false),
    );
    const mc = s.mouth * 8;
    set(
      mouth,
      `M${p(34, 98, 0.7).slice(0, 2)}Q${p(54, 102 - mc * -1, 0.75).slice(0, 2)} ${p(74, 96 - mc * 0.6, 0.75).slice(0, 2)}`,
    );
    const op = Math.max(0, s.open),
      oc = p(52, 103, 0.72),
      oh = 4 + op * 17,
      ow = 11 + op * 9;
    open.style.display = op > 0.06 ? "" : "none";
    tongue.style.display = op > 0.35 ? "" : "none";
    set(
      open,
      `M${oc[0] - ow} ${oc[1] - 5}Q${oc[0]} ${oc[1] - 1} ${oc[0] + ow} ${oc[1] - 6}Q${oc[0] + ow * 0.8} ${oc[1] + oh} ${oc[0]} ${oc[1] + oh}Q${oc[0] - ow * 0.9} ${oc[1] + oh - 1} ${oc[0] - ow} ${oc[1] - 5}Z`,
    );
    set(
      tongue,
      `M${oc[0] - ow * 0.55} ${oc[1] + oh - 4}Q${oc[0]} ${oc[1] + oh - 11} ${oc[0] + ow * 0.6} ${oc[1] + oh - 4}Q${oc[0]} ${oc[1] + oh + 1} ${oc[0] - ow * 0.55} ${oc[1] + oh - 4}Z`,
    );
    // glasses
    const G = s.glasses * 37,
      gd = s.glasses * 7;
    const lens = (cx: number, cy: number, rx: number, ry: number, d: number) => {
      const c = p(cx, cy, d);
      const w = rx * (1 + (d > 0.7 ? -0.1 - (s.yaw < 0 ? 0.15 : 0) : 0.1) * s.yaw);
      return [c[0] + gd, c[1] + G, w, ry * (1 - 0.24 * s.glasses)];
    };
    const sq = ([x, y, w, h]: number[]) =>
      spline(
        [
          [x - w * 0.72, y - h],
          [x + w * 0.72, y - h],
          [x + w, y - h * 0.5],
          [x + w * 0.92, y + h * 0.4],
          [x + w * 0.5, y + h],
          [x - w * 0.5, y + h],
          [x - w * 0.96, y + h * 0.4],
          [x - w, y - h * 0.5],
        ],
        true,
        0.19,
      );
    const L = lens(2, -10, 36, 31, 0.52),
      R = lens(68 + f * 4, -12, 22, 30, 0.72);
    set(lensL, sq(L));
    set(lensR, sq(R));
    set(bridge, `M${L[0] + L[2] - 1} ${L[1] - 8}Q${(L[0] + L[2] + R[0] - R[2]) / 2} ${L[1] - 20} ${R[0] - R[2] + 1} ${R[1] - 8}`);
    set(temple, `M${L[0] - L[2]} ${L[1] - 10}L${p(-80, -16, -0.3).slice(0, 2)}`);
    // eyes (stay put when the glasses slide)
    [
      [2, -8, 31, 25, 0.52],
      [65 + f * 4, -10, 17, 24, 0.71],
    ].forEach(([x, y, w, h, d], i) => {
      const c = p(x, y, d),
        e = eyes[i],
        W = w * (1 + (i ? -0.1 - (s.yaw < 0 ? 0.15 : 0) : 0.1) * s.yaw);
      set(
        e.c,
        spline([
          [c[0] - W, c[1] + 4],
          [c[0] - W * 0.5, c[1] - h * 0.72],
          [c[0] + W * 0.45, c[1] - h * 0.74],
          [c[0] + W, c[1]],
          [c[0] + W * 0.5, c[1] + h * 0.6],
          [c[0] - W * 0.5, c[1] + h * 0.62],
        ]),
      );
      set(e.bg, `M${c[0] - 50} ${c[1] - 50}h100v100h-100z`);
      const px = c[0] + s.gx * W * 0.52 + 2,
        py = c[1] + s.gy * h * 0.42 - 1;
      e.p.setAttribute("cx", String(px));
      e.p.setAttribute("cy", String(py));
      e.p.setAttribute("rx", i ? "8" : "9.5");
      e.glint.setAttribute("cx", String(px + 3));
      e.glint.setAttribute("cy", String(py - 4));
      const ly = c[1] - h * 0.8 + Math.min(1, s.lid + Math.max(0, s.gy) * 0.22) * h * 1.3,
        k = (i ? -1 : 1) * s.knit * 3;
      set(e.lid, `M${c[0] - 60} ${c[1] - 60}H${c[0] + 60}V${ly + k}Q${c[0]} ${ly - 7} ${c[0] - 60} ${ly - k}z`);
      set(e.lash, `M${c[0] - W - 6} ${ly + 7 - k}Q${c[0]} ${ly - 9} ${c[0] + W + 6} ${ly + 7 + k}`);
      const lo = c[1] + h * 0.66 - s.low * h * 0.5;
      set(e.low, `M${c[0] - 60} ${c[1] + 60}H${c[0] + 60}V${lo + 3}Q${c[0]} ${lo + 3 - s.low * 18} ${c[0] - 60} ${lo + 3}z`);
      set(e.lowL, `M${c[0] - W} ${lo + 2}Q${c[0]} ${lo + 4 - s.low * 18} ${c[0] + W} ${lo + 2}`);
    });
    // brows
    const eyebrow = (cx: number, cy: number, w: number, d: number, up: number, tilt: number, flip: number) => {
      const c = p(cx, cy, d);
      const a = ((tilt * 16 + flip * s.knit * 14) * Math.PI) / 180,
        ca = Math.cos(a),
        sa = Math.sin(a);
      const q = (x: number, y: number): Point => [c[0] + x * ca - y * sa + flip * -s.knit * 4, c[1] - up * 20 + x * sa + y * ca];
      return spline([q(-w, 6), q(-w * 0.5, -8), q(w * 0.2, -11), q(w * 0.9, -5), q(w, 5), q(w * 0.3, 3), q(-w * 0.4, 5)]);
    };
    set(bL, eyebrow(0, -50, 33, 0.55, s.browL, s.tiltL, 1));
    set(bR, eyebrow(65 + f * 4, -52, 19, 0.72, s.browR > 0 ? s.browR * 0.7 : s.browR, s.tiltR, -1));
    // hair, swept back
    set(
      hair,
      spline([
        hp(66, -74, 0.55, 0),
        hp(78, -104, 0.5, 0.4),
        hp(66, -138, 0.35, 1),
        hp(16, -160, 0.15, 1.3),
        hp(-52, -154, -0.15, 1.3),
        hp(-106, -116, -0.4, 1),
        hp(-128, -56, -0.55, 0.7),
        hp(-122, -4, -0.55, 0.5),
        hp(-100, -22, -0.4, 0.2),
        hp(-84, -22, -0.3),
        hp(-72, -10, -0.2),
        hp(-66, -48, -0.05),
        hp(-40, -78, 0.15),
        hp(10, -92, 0.35),
      ]),
    );
    set(st[0], spline([hp(52, -92, 0.5, 0.2), hp(28, -122, 0.3, 0.8), hp(-26, -134, -0.05, 1.1), hp(-74, -112, -0.3, 1)], false));
    set(
      st[1],
      spline([hp(20, -104, 0.35, 0.4), hp(-18, -114, 0.05, 0.8), hp(-60, -92, -0.2, 0.8), hp(-88, -54, -0.35, 0.6)], false),
    );
    set(st[2], spline([hp(-74, -66, -0.2, 0.4), hp(-92, -38, -0.35, 0.4), hp(-98, -16, -0.4, 0.3)], false));
  };
}
