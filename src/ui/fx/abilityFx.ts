/**
 * Ability animations. One job: turn an `AbilityFxEvent` (a class feature, maneuver or monster action that already resolved)
 * into a pure, deterministic `Effect` that draws on the map by `category`, tinted by damage type or ability name.
 *
 * Everything is drawn in "pixel offsets from the centre of an anchor cell" (`plot`), so shapes may spill into neighbouring
 * cells without any per-cell bookkeeping. Randomness only comes from `noise(ev.seed, ...)`.
 */
import { type Pos, lineBetween } from "../../engine/environment.js";
import type { AbilityFxCategory, AbilityFxEvent, FxImpact } from "../../engine/fx.js";
import { PALETTE, type Rgb, mix } from "../pixel.js";
import { CELL, FrameBuilder, clamp01, lerp, noise, ramp, smooth } from "./kit.js";
import { EMPTY_FRAME, type Effect, type FxFrame } from "./types.js";

// ---------------------------------------------------------------- colour tables (closed data)

/** A bright core, a body colour and a dark rim: the three-step ramp every effect shades with. */
interface Tint { readonly core: Rgb; readonly mid: Rgb; readonly rim: Rgb }

const pal = (key: string): Rgb => {
  const c = PALETTE[key];
  if (c === undefined) throw new Error(`abilityFx: unknown palette key "${key}"`);
  return c;
};
const tint = (core: Rgb, mid: Rgb, rim: Rgb): Tint => ({ core, mid, rim });

/** Default colours per category. */
const CATEGORY_TINT: Readonly<Record<AbilityFxCategory, Tint>> = {
  strike: tint(pal("w"), pal("h"), pal("S")),
  smite: tint(pal("w"), pal("q"), pal("P")),
  buff: tint(pal("Y"), pal("y"), pal("o")),
  heal: tint(pal("Y"), pal("G"), pal("l")),
  breath: tint(pal("Y"), pal("o"), pal("R")),
  rage: tint(pal("y"), pal("o"), pal("R")),
  shape: tint(pal("i"), pal("q"), pal("P")),
  aura: tint(pal("w"), pal("c"), pal("B")),
  defend: tint(pal("i"), pal("B"), pal("b")),
  move: tint(0xe6d8b8, pal("E"), pal("e")),
  other: tint(pal("w"), pal("h"), pal("S")),
};

/** Ability-name keyword (lower case, substring match) -> colours; first match wins. */
const NAME_TINTS: readonly { readonly match: string; readonly tint: Tint }[] = [
  { match: "action surge", tint: tint(pal("w"), pal("Y"), pal("x")) },
  { match: "second wind", tint: tint(0xd8f8c0, pal("G"), pal("f")) },
  { match: "divine smite", tint: tint(pal("Y"), pal("y"), pal("o")) },
  { match: "sneak attack", tint: tint(pal("R"), 0x8a2430, pal("n")) },
  { match: "lay on hands", tint: tint(pal("w"), 0xb8f0d0, pal("c")) },
  { match: "channel divinity", tint: tint(pal("w"), pal("i"), pal("B")) },
  { match: "wild shape", tint: tint(pal("G"), pal("l"), pal("f")) },
  { match: "aura of protection", tint: tint(pal("Y"), pal("y"), pal("o")) },
  { match: "misty step", tint: tint(pal("w"), pal("c"), pal("B")) },
];

/** Breath colours by lower-case damage type. */
const DAMAGE_TINTS: ReadonlyMap<string, Tint> = new Map<string, Tint>([
  ["fire", tint(pal("Y"), pal("o"), pal("R"))],
  ["cold", tint(pal("w"), pal("i"), pal("B"))],
  ["lightning", tint(pal("w"), pal("y"), pal("B"))],
  ["acid", tint(pal("G"), pal("l"), pal("f"))],
  ["poison", tint(pal("G"), pal("v"), pal("j"))],
  ["necrotic", tint(pal("q"), pal("P"), pal("k"))],
  ["radiant", tint(pal("w"), pal("Y"), pal("y"))],
  ["thunder", tint(pal("w"), pal("h"), pal("S"))],
  ["force", tint(pal("i"), pal("B"), pal("a"))],
  ["psychic", tint(pal("p"), pal("q"), pal("P"))],
]);

/** Brief outcome flash colour. */
const IMPACT_TINT: Readonly<Record<FxImpact["outcome"], Rgb>> = {
  hit: pal("w"),
  miss: pal("S"),
  saved: pal("B"),
  "failed-save": pal("q"),
  healed: pal("G"),
  killed: pal("R"),
  buffed: pal("Y"),
};

/** Colours for one event: breath damage type, then ability name keyword, then the category default. */
function tintFor(ev: AbilityFxEvent): Tint {
  if (ev.category === "breath") {
    const d = DAMAGE_TINTS.get(ev.damageType.toLowerCase());
    if (d) return d;
  }
  const name = ev.name.toLowerCase();
  return NAME_TINTS.find((n) => name.includes(n.match))?.tint ?? CATEGORY_TINT[ev.category];
}

// ---------------------------------------------------------------- drawing context and primitives

const TAU = Math.PI * 2;
const MIN_ALPHA = 0.03;

interface Ctx {
  readonly b: FrameBuilder;
  readonly ev: AbilityFxEvent;
  readonly tick: number;
  readonly n: number;
  /** tick / (n - 1): 0 at the first tick, 1 at the last. */
  readonly p: number;
  /** Fade envelope: 1 until two ticks from the end, 0 on the last tick. */
  readonly env: number;
  readonly tint: Tint;
  /** Unit vector from `from` toward `to` (seeded random direction when they coincide). */
  readonly face: { readonly x: number; readonly y: number };
}

/** Paints one pixel `dx, dy` pixels from the centre of `origin` (may land in a neighbour cell). */
function plot(b: FrameBuilder, origin: Pos, dx: number, dy: number, color: Rgb, alpha = 1): void {
  if (alpha <= MIN_ALPHA) return;
  const ax = origin.x * CELL + CELL / 2 + Math.round(dx);
  const ay = origin.y * CELL + CELL / 2 + Math.round(dy);
  const cell = { x: Math.floor(ax / CELL), y: Math.floor(ay / CELL) };
  b.dot(cell, ax - cell.x * CELL, ay - cell.y * CELL, color, alpha);
  b.alpha(cell, alpha);
}

function facing(ev: AbilityFxEvent): { x: number; y: number } {
  const vx = ev.to.x - ev.from.x, vy = ev.to.y - ev.from.y;
  const len = Math.hypot(vx, vy);
  if (len === 0) { const a = noise(ev.seed, 77) * TAU; return { x: Math.cos(a), y: Math.sin(a) }; }
  return { x: vx / len, y: vy / len };
}

/** Distance-from-origin order with a total tie-break, so input order never changes the picture. */
function byDistanceFrom(origin: Pos, cells: readonly Pos[]): Pos[] {
  const d = (p: Pos): number => (p.x - origin.x) ** 2 + (p.y - origin.y) ** 2;
  return [...cells].sort((a, b) => d(a) - d(b) || a.x - b.x || a.y - b.y);
}

// ---------------------------------------------------------------- painters

function paintStrike(c: Ctx): void {
  const { b, ev, tick, p, env, tint: t, face } = c;
  const at = ev.to;
  const perp = { x: -face.y, y: face.x };
  if (ev.damageType === "piercing") {
    const head = smooth(tick / 3) * 16;
    const tail = tick >= 3 ? ((tick - 3) / 3) * 16 : 0;
    for (let u = Math.floor(tail); u <= head; u++) {
      const col = u > head - 3 ? t.core : u > head - 8 ? t.mid : t.rim;
      const x = face.x * (u - 10), y = face.y * (u - 10);
      plot(b, at, x, y, col, env);
      if (u < head - 5) plot(b, at, x + perp.x, y + perp.y, t.rim, env);
    }
  } else {
    const trail = 0.55;
    const head = clamp01(p * 1.7);
    for (let s = Math.max(0, head - trail); s <= head; s += 0.04) {
      const age = (s - (head - trail)) / trail;
      const col = age > 0.8 ? t.core : age > 0.4 ? t.mid : t.rim;
      const theta = (s - 0.5) * 2.4;
      const along = Math.cos(theta) * 8 - 5, side = Math.sin(theta) * 8;
      const x = face.x * along + perp.x * side, y = face.y * along + perp.y * side;
      plot(b, at, x, y, col, env);
      plot(b, at, x + face.x, y + face.y, col, env);
    }
  }
  if (tick >= 2) {
    for (let k = 0; k < 6; k++) {
      const dist = (tick - 2) * 2.2 + 3;
      const a = noise(ev.seed, k) * TAU;
      plot(b, at, Math.cos(a) * dist, Math.sin(a) * dist, k % 2 === 0 ? t.core : t.mid, env);
    }
  }
}

function paintSmite(c: Ctx): void {
  const { b, ev, tick, tint: t } = c;
  const at = ev.to;
  if (tick <= 4) {
    const headY = lerp(-26, 4, smooth(tick / 3));
    const flicker = tick === 4 ? 0.7 : 1;
    for (let y = -26; y <= headY; y++) {
      plot(b, at, -2, y, t.mid, flicker);
      plot(b, at, 1, y, t.mid, flicker);
      plot(b, at, -1, y, t.core, flicker);
      plot(b, at, 0, y, t.core, flicker);
      if (y === Math.floor(headY)) { plot(b, at, -3, y, t.rim, flicker); plot(b, at, 2, y, t.rim, flicker); }
    }
  }
  if (tick >= 3) {
    const rt = tick - 3;
    const radius = 3 + rt * 3;
    const alpha = clamp01(1 - rt / 5);
    const col = rt < 2 ? t.core : rt < 4 ? t.mid : t.rim;
    const start = noise(ev.seed, 5) * TAU;
    for (let k = 0; k < 24; k++) {
      const a = start + (TAU * k) / 24;
      plot(b, at, Math.cos(a) * radius, Math.sin(a) * radius, k % 3 === 0 ? t.core : col, alpha);
    }
  }
  if (tick === 3) b.setWash(t.core, 0.2);
}

function paintBuff(c: Ctx): void {
  const { b, ev, tick, env, tint: t } = c;
  for (let k = 0; k < 5; k++) {
    const x = (k - 2) * 5 + (noise(ev.seed, k) - 0.5) * 3;
    const y = 8 - ((tick * 1.8 + k * 3) % 16);
    const a = env * (1 - (8 - y) / 20);
    plot(b, ev.from, x, y, t.core, a);
    plot(b, ev.from, x - 1, y + 1, t.mid, a);
    plot(b, ev.from, x + 1, y + 1, t.mid, a);
    plot(b, ev.from, x - 2, y + 2, t.rim, a);
    plot(b, ev.from, x + 2, y + 2, t.rim, a);
  }
}

function paintHeal(c: Ctx): void {
  const { b, ev, tick, env, tint: t } = c;
  const anchors = [ev.from, ...ev.impacts.filter((i) => i.outcome === "healed" || i.outcome === "buffed").map((i) => i.pos)].slice(0, 6);
  anchors.forEach((anchor, ai) => {
    for (let k = 0; k < 4; k++) {
      const x = (noise(ev.seed + ai * 7, k) - 0.5) * 12;
      const y = 6 - ((tick * 1.7 + k * 2.3 + ai) % 14);
      const a = env * (1 - (6 - y) / 16);
      plot(b, anchor, x, y, t.core, a);
      for (const [ax, ay] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) plot(b, anchor, x + ax, y + ay, t.mid, a);
      if ((tick + k) % 2 === 0) {
        for (const [ax, ay] of [[2, 0], [-2, 0], [0, 2], [0, -2]] as const) plot(b, anchor, x + ax, y + ay, t.rim, a);
      }
    }
  });
}

function paintBreath(c: Ctx): void {
  const { b, ev, tick, n, env, tint: t } = c;
  const path = ev.cells.length > 0 ? ev.cells : [...lineBetween(ev.from, ev.to), ev.to];
  const cells = byDistanceFrom(ev.from, path);
  const len = cells.length;
  const front = Math.floor(smooth(tick / 5) * len);
  const back = tick > 6 ? Math.floor(smooth((tick - 6) / (n - 7)) * len) : 0;
  cells.forEach((cell, idx) => {
    if (idx > front || idx < back) return;
    if (cell.x === ev.from.x && cell.y === ev.from.y) return;
    const strength = env * (1 - (0.35 * idx) / len);
    for (let k = 0; k < 18; k++) {
      const px = Math.floor(noise(ev.seed, idx * 32 + k, tick * 3) * CELL);
      const py = Math.floor(noise(ev.seed, idx * 32 + k + 16, tick * 3 + 1) * CELL);
      const r = noise(ev.seed, idx * 32 + k, tick * 3 + 2) + (1 - idx / len) * 0.3;
      b.dot(cell, px, py, r > 0.75 ? t.core : r > 0.35 ? t.mid : t.rim, 0.55 + 0.35 * strength);
    }
  });
  if (tick <= 3) {
    const r = 1 + tick * 0.7; // <= 3.1 px: stays inside the origin cell
    for (let k = 0; k < 12; k++) {
      const a = (TAU * k) / 12 + noise(ev.seed, 40 + k) * 0.3;
      plot(b, ev.from, Math.cos(a) * r, Math.sin(a) * r, k % 2 === 0 ? t.core : t.mid, 1 - tick / 5);
    }
  }
}

function paintRage(c: Ctx): void {
  const { b, ev, tick, env, tint: t } = c;
  const pulse = 0.5 + 0.5 * Math.sin(tick * 1.3);
  for (let i = 0; i < CELL; i++) {
    for (const [x, y] of [[i, 0], [i, CELL - 1], [0, i], [CELL - 1, i]] as const) {
      if (noise(ev.seed, y * CELL + x, tick) < 0.3 + 0.4 * pulse) {
        b.dot(ev.from, x, y, noise(ev.seed, x + 9, y * 7 + tick) > 0.5 ? t.mid : t.rim, env);
        b.alpha(ev.from, env);
      }
    }
  }
  for (const side of [-1, 1]) {
    for (let j = 0; j < 3; j++) {
      const x = side * (5 + j);
      const height = 2 + Math.floor(noise(ev.seed, j + (side + 1) * 5, tick) * 4);
      for (let h = 0; h < height; h++) {
        const col = ramp([t.rim, t.mid, t.core], h / Math.max(1, height - 1));
        plot(b, ev.from, x, 3 - h, col, env);
      }
    }
  }
  if (tick < 3) b.setWash(pal("R"), 0.2 * (1 - tick / 3));
}

function paintShape(c: Ctx): void {
  const { b, ev, p, tick, env, tint: t } = c;
  const radius = 1 + 10 * Math.abs(1 - 2 * p);
  const spin = noise(ev.seed, 3) * TAU + p * 7;
  const cols = [t.core, t.mid, t.rim] as const;
  for (let k = 0; k < 12; k++) {
    const a = spin + (TAU * k) / 12;
    plot(b, ev.from, Math.cos(a) * radius, Math.sin(a) * radius * 0.9, cols[k % 3] ?? t.mid, env);
    const a2 = -spin * 0.7 + (TAU * k) / 12;
    if (k % 2 === 0) plot(b, ev.from, Math.cos(a2) * radius * 0.6, Math.sin(a2) * radius * 0.55, t.core, env);
  }
  if (Math.abs(p - 0.5) < 0.12) {
    for (const [x, y] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) plot(b, ev.from, x, y, t.core, env);
  }
  if (tick === 0) b.setWash(t.rim, 0.08);
}

function paintAura(c: Ctx): void {
  const { b, ev, tick, env, tint: t } = c;
  const rings = [{ r: 8, n: 32, dir: 1 }, { r: 16, n: 64, dir: -1 }] as const;
  rings.forEach((ring, ri) => {
    const a = env * (0.65 + 0.35 * Math.sin(tick * 1.1 + ri * 2));
    for (let k = 0; k < ring.n; k++) {
      const phase = k % 8;
      if (phase >= 5) continue;
      const ang = (TAU * k) / ring.n + ring.dir * tick * 0.25;
      plot(b, ev.from, Math.cos(ang) * ring.r, Math.sin(ang) * ring.r, phase === 2 || phase === 3 ? t.core : t.mid, a);
    }
  });
}

function paintDefend(c: Ctx): void {
  const { b, ev, tick, env, tint: t, face } = c;
  const centre = Math.atan2(face.y, face.x);
  const a = env * (tick % 2 === 0 ? 1 : 0.7) * (tick === 0 ? 0.6 : 1);
  for (let k = 0; k <= 14; k++) {
    const ang = centre + (k / 14 - 0.5) * 2;
    plot(b, ev.from, Math.cos(ang) * 7, Math.sin(ang) * 7, k % 4 === 0 ? t.core : t.mid, a);
    if (tick >= 1 && tick <= 3) plot(b, ev.from, Math.cos(ang) * 6, Math.sin(ang) * 6, t.core, a);
    plot(b, ev.from, Math.cos(ang) * 8, Math.sin(ang) * 8, t.rim, a);
  }
}

function paintMove(c: Ctx): void {
  const { b, ev, tick, env, tint: t, face } = c;
  const same = ev.from.x === ev.to.x && ev.from.y === ev.to.y;
  const path = same ? [ev.from] : [ev.from, ...lineBetween(ev.from, ev.to), ev.to];
  const len = path.length;
  const head = smooth(tick / 4) * (len - 1);
  const perp = { x: -face.y, y: face.x };
  path.forEach((cell, i) => {
    if (i > head + 0.5) return;
    const age = (head - i) / len;
    const col = age < 0.2 ? t.core : age < 0.5 ? t.mid : t.rim;
    for (let row = -1; row <= 1; row++) {
      for (let u = -4; u <= 3; u++) {
        if (noise(ev.seed, i * 64 + (row + 1) * 16 + u + 4, tick) > 0.75 - 0.25 * (1 - age)) continue;
        plot(b, cell, face.x * u + perp.x * row * 2, face.y * u + perp.y * row * 2, col, env);
      }
    }
    if (age > 0.3) {
      for (let k = 0; k < 3; k++) {
        plot(b, cell, (noise(ev.seed, i * 8 + k, tick) - 0.5) * 8, (noise(ev.seed, i * 8 + k + 4, tick) - 0.5) * 8 - tick * 0.4, t.rim, env);
      }
    }
  });
  for (let g = 0; g < 3; g++) {
    const gi = Math.round(head - g * 1.2);
    const cell = path[gi];
    if (gi < 0 || !cell) continue;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -2; dy <= 2; dy++) plot(b, cell, dx, dy, g === 0 ? t.core : t.mid, env * (0.7 - g * 0.15));
  }
}

function paintOther(c: Ctx): void {
  const { b, ev, p, env, tint: t, tick } = c;
  const arm = Math.round(Math.sin(p * Math.PI) * 4);
  const at = ev.to;
  plot(b, at, 0, 0, t.core, env);
  for (let k = 1; k <= arm; k++) {
    const col = k <= arm / 2 ? t.core : t.mid;
    for (const [x, y] of [[k, 0], [-k, 0], [0, k], [0, -k]] as const) plot(b, at, x, y, col, env);
  }
  for (let k = 1; k <= Math.floor(arm / 2); k++) {
    for (const [x, y] of [[k, k], [-k, k], [k, -k], [-k, -k]] as const) plot(b, at, x, y, t.rim, env);
  }
  for (let k = 0; k < 3; k++) {
    plot(b, at, (noise(ev.seed, k, tick) - 0.5) * 12, (noise(ev.seed, k + 8, tick) - 0.5) * 12, t.mid, env);
  }
}

/** Tick at which `impacts` flash, per category (the moment the effect "lands"). */
const IMPACT_AT: Readonly<Record<AbilityFxCategory, number>> = {
  strike: 2, smite: 3, buff: 2, heal: 3, breath: 4, rage: 2, shape: 5, aura: 3, defend: 2, move: 5, other: 2,
};

function paintImpact(b: FrameBuilder, imp: FxImpact, dt: number): void {
  const col = IMPACT_TINT[imp.outcome];
  const alpha = 1 - dt * 0.35;
  if (imp.outcome === "miss") {
    for (let x = -2; x <= 2; x++) plot(b, imp.pos, x, dt, col, alpha);
    return;
  }
  const r = Math.min(3, 1 + dt * 1.5 + (imp.outcome === "killed" ? 1 : 0)); // stays inside the impact's own cell
  if (dt === 0) plot(b, imp.pos, 0, 0, col, alpha);
  const healing = imp.outcome === "healed" || imp.outcome === "buffed";
  const offsets = healing ? ([[r, 0], [-r, 0], [0, r], [0, -r]] as const) : ([[r, r], [-r, r], [r, -r], [-r, -r]] as const);
  for (const [x, y] of offsets) { plot(b, imp.pos, x, y, col, alpha); plot(b, imp.pos, x * 0.5, y * 0.5, mix(col, 0xffffff, 0.4), alpha); }
}

// ---------------------------------------------------------------- category table

const PAINTERS: Readonly<Record<AbilityFxCategory, { readonly ticks: number; readonly paint: (c: Ctx) => void }>> = {
  strike: { ticks: 6, paint: paintStrike },
  smite: { ticks: 9, paint: paintSmite },
  buff: { ticks: 10, paint: paintBuff },
  heal: { ticks: 10, paint: paintHeal },
  breath: { ticks: 12, paint: paintBreath },
  rage: { ticks: 10, paint: paintRage },
  shape: { ticks: 12, paint: paintShape },
  aura: { ticks: 12, paint: paintAura },
  defend: { ticks: 7, paint: paintDefend },
  move: { ticks: 8, paint: paintMove },
  other: { ticks: 6, paint: paintOther },
};

/**
 * Builds the animation of one resolved ability.
 * Pre: `ev` is a well-formed event (positions are integer cells). Post: id is `ability:${name}`; ticks is 6..12 by category;
 * `frame(t)` is a pure function of t, the last tick draws nothing, and breath only paints `ev.cells` (or the origin).
 * Throws: RangeError from `frame` when tick is outside 0..ticks-1.
 */
export function abilityEffect(ev: AbilityFxEvent): Effect {
  const { ticks, paint } = PAINTERS[ev.category];
  const t = tintFor(ev);
  const face = facing(ev);
  return {
    id: `ability:${ev.name}`,
    ticks,
    frame(tick: number): FxFrame {
      if (!Number.isInteger(tick) || tick < 0 || tick >= ticks) throw new RangeError(`ability effect tick ${tick} outside 0..${ticks - 1}`);
      if (tick === ticks - 1) return EMPTY_FRAME; // the last tick draws nothing: no residue stays on the map
      const b = new FrameBuilder();
      const env = clamp01((ticks - tick - 1) / 2);
      paint({ b, ev, tick, n: ticks, p: tick / (ticks - 1), env, tint: t, face });
      const dt = tick - IMPACT_AT[ev.category];
      if (dt >= 0 && dt <= 2 && tick < ticks - 1) for (const imp of ev.impacts) paintImpact(b, imp, dt);
      return b.build();
    },
  };
}
