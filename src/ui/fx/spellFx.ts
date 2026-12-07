/**
 * Spell animations. One job: turn a resolved `SpellFxEvent` into a pure, deterministic `Effect` (shape-specific travel/burst
 * choreography, colour and particles chosen by damage type or school, then per-creature impact feedback).
 *
 * Every pixel is a function of (event, tick): randomness comes only from `noise(seed, ...)`.
 */
import { type Pos, lineBetween, posKey } from "../../engine/environment.js";
import type { SpellFxEvent } from "../../engine/fx.js";
import { type Rgb, mix } from "../pixel.js";
import { CELL, FrameBuilder, clamp01, noise, smooth } from "./kit.js";
import { EMPTY_FRAME, type Effect, type FxFrame } from "./types.js";

// ------------------------------------------------------------------ closed data tables

/** Particle styles; each names the drawing routine used for it. */
export type Motif =
  | "embers" | "shards" | "fork" | "bubbles" | "puffs" | "wisps" | "rays" | "rings" | "pulses" | "ripples"
  | "sparks" | "hex" | "swirl" | "sparkle" | "plus" | "flare" | "shimmer";

/** Colours of one effect: bright `core`, body `mid`, dark `rim`; `glow` = share of the cell tinted with `mid`; `wash` = screen flash alpha. */
export interface SpellStyle { readonly motif: Motif; readonly core: Rgb; readonly mid: Rgb; readonly rim: Rgb; readonly glow: number; readonly wash: number }

/** Damage type -> look. Closed set: unknown damage types fall through to the school table. */
export const DAMAGE_STYLES: Readonly<Record<string, SpellStyle>> = {
  fire: { motif: "embers", core: 0xfff3a8, mid: 0xf2a65a, rim: 0xd04648, glow: 0.5, wash: 0.1 },
  cold: { motif: "shards", core: 0xffffff, mid: 0xb8e0f0, rim: 0x597dce, glow: 0.3, wash: 0 },
  lightning: { motif: "fork", core: 0xffffe0, mid: 0xfff3a8, rim: 0xdad45e, glow: 0.12, wash: 0.14 },
  acid: { motif: "bubbles", core: 0xd8ff7a, mid: 0x8fd14f, rim: 0x3f7f22, glow: 0.35, wash: 0 },
  poison: { motif: "puffs", core: 0xb8c850, mid: 0x7a9a30, rim: 0x4a6a28, glow: 0.5, wash: 0 },
  necrotic: { motif: "wisps", core: 0xa060d0, mid: 0x4a2a64, rim: 0x1c1030, glow: 0.35, wash: 0 },
  radiant: { motif: "rays", core: 0xffffff, mid: 0xfff3a8, rim: 0xf2c14e, glow: 0.3, wash: 0.14 },
  thunder: { motif: "rings", core: 0xffffff, mid: 0xdeeed6, rim: 0xa3a7b2, glow: 0.2, wash: 0.08 },
  force: { motif: "pulses", core: 0xffa0ff, mid: 0xe040c0, rim: 0x8a2a8a, glow: 0.3, wash: 0 },
  psychic: { motif: "ripples", core: 0xffc0f0, mid: 0xe070d0, rim: 0x7a40c0, glow: 0.3, wash: 0 },
  bludgeoning: { motif: "sparks", core: 0xffffff, mid: 0xc0c4cc, rim: 0x6a6e78, glow: 0.1, wash: 0 },
  piercing: { motif: "sparks", core: 0xffffff, mid: 0xc0c4cc, rim: 0x6a6e78, glow: 0.1, wash: 0 },
  slashing: { motif: "sparks", core: 0xffffff, mid: 0xc0c4cc, rim: 0x6a6e78, glow: 0.1, wash: 0 },
};

/** School of magic -> look, used when the spell has no damage type. */
export const SCHOOL_STYLES: Readonly<Record<string, SpellStyle>> = {
  abjuration: { motif: "hex", core: 0xb8e0f0, mid: 0x597dce, rim: 0x1d2e5c, glow: 0.2, wash: 0 },
  conjuration: { motif: "swirl", core: 0xc0fff0, mid: 0x2fb5a8, rim: 0x14685f, glow: 0.25, wash: 0 },
  divination: { motif: "sparkle", core: 0xffffff, mid: 0xd0d6e0, rim: 0x8595a1, glow: 0.15, wash: 0 },
  enchantment: { motif: "sparkle", core: 0xffe0f4, mid: 0xf080c8, rim: 0xa03a86, glow: 0.2, wash: 0 },
  evocation: { motif: "flare", core: 0xffffff, mid: 0xffe680, rim: 0xe0a830, glow: 0.3, wash: 0.14 },
  illusion: { motif: "shimmer", core: 0xe0d0ff, mid: 0x9a7cff, rim: 0x5a3fb0, glow: 0.25, wash: 0 },
  necromancy: { motif: "wisps", core: 0x7ad060, mid: 0x2a4a2a, rim: 0x0c140c, glow: 0.35, wash: 0 },
  transmutation: { motif: "shimmer", core: 0xfff0b0, mid: 0xf08a2c, rim: 0x4fb040, glow: 0.3, wash: 0 },
};

/** Neutral arcane purple for an unknown or empty school. */
export const UNKNOWN_SCHOOL_STYLE: SpellStyle = { motif: "sparkle", core: 0xd8a8e8, mid: 0x8b4fa8, rim: 0x4a2a64, glow: 0.2, wash: 0 };

/** Healing look: rising green-gold plus-shaped sparkles. Every colour is green-dominant. */
export const HEAL_STYLE: SpellStyle = { motif: "plus", core: 0xf0ffb0, mid: 0x8fd14f, rim: 0x3f9a3a, glow: 0.25, wash: 0 };

/** Impact feedback looks (fixed colours, independent of the spell). */
const HIT_FLASH: Rgb = 0xffffff;
const MISS_STYLE: SpellStyle = { motif: "puffs", core: 0xdcdcdc, mid: 0xa3a7b2, rim: 0x6a6e78, glow: 0, wash: 0 };
const SAVED = { core: 0xffffff, mid: 0xb8e0f0, rim: 0x597dce } as const;
const FAILED = { core: 0xe0e878, mid: 0xa8b83a, rim: 0x5c7228 } as const;
const KILLED = { core: 0xff8080, mid: 0xd04648, rim: 0x6a1a2a } as const;
const BUFFED = { core: 0xfff3a8, mid: 0xf2c14e, rim: 0xb07a20 } as const;

/**
 * Per-shape timing. `reveal`: share of the burst the front takes to cross the area (by distance); `hold`: life fraction a cell
 * stays at full strength before fading; `flash`: dither-flash the first cells as the burst starts.
 */
const SHAPE_TIMING: Readonly<Record<SpellFxEvent["shape"], { reveal: number; hold: number; flash: boolean }>> = {
  self: { reveal: 0.4, hold: 0.3, flash: false },
  touch: { reveal: 0, hold: 0.3, flash: true },
  ray: { reveal: 0, hold: 0.3, flash: true },
  sphere: { reveal: 0.4, hold: 0.2, flash: true },
  cone: { reveal: 0.5, hold: 0.45, flash: false },
  line: { reveal: 0.6, hold: 0.6, flash: false },
  cube: { reveal: 0, hold: 0.35, flash: true },
};

const ALPHA = 0.92;
const MIN_TICKS = 8;
const MAX_TICKS = 18;
/** Share of the burst after which impact feedback starts. */
const IMPACT_START = 0.4;

// ------------------------------------------------------------------ pen: one cell's pixels

interface Pen { readonly fb: FrameBuilder; readonly p: Pos; readonly seed: number; readonly cid: number; readonly tick: number }

const makePen = (fb: FrameBuilder, p: Pos, seed: number, tick: number): Pen => ({ fb, p, seed, cid: (p.x * 977 + p.y * 131) | 0, tick });
const put = (pen: Pen, x: number, y: number, c: Rgb): void => pen.fb.dot(pen.p, Math.floor(x), Math.floor(y), c, ALPHA);
const mod = (n: number, m: number): number => ((Math.floor(n) % m) + m) % m;
/** Per-particle random in [0,1): particle `i`, variant `salt`. */
const rnd = (pen: Pen, i: number, salt = 0): number => noise(pen.seed, pen.cid, i * 64 + salt);
/** Dissolve mask: true for a deterministic `d` share of the cell's pixels. */
const keep = (pen: Pen, x: number, y: number, d: number, salt = 0): boolean => noise(pen.seed, pen.cid, 4096 + salt * 64 + y * 8 + x) < d;
const pick3 = (s: { core: Rgb; mid: Rgb; rim: Rgb }, t: number): Rgb => (t < 0.34 ? s.rim : t < 0.67 ? s.mid : s.core);
const ceilN = (d: number, n: number): number => Math.max(1, Math.ceil(d * n));

/** Dithered fill of a share `amt` of the cell's pixels. */
function dither(pen: Pen, c: Rgb, amt: number): void {
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) if (keep(pen, x, y, amt, 1)) put(pen, x, y, c);
}

function glow(pen: Pen, st: SpellStyle, d: number): void {
  const amt = d * st.glow * 1.6;
  if (amt <= 0) return;
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) if (((x + y) & 1) === 0 && keep(pen, x, y, amt, 2)) put(pen, x, y, st.mid);
}

const RING_OFFSETS: ReadonlyArray<readonly [number, number]> = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, -1], [-1, 1], [1, 1]];
const OCTAGON = ["..####..", ".#....#.", "#......#", "#......#", "#......#", "#......#", ".#....#.", "..####.."];
const OCTAGON_EDGE: ReadonlyArray<readonly [number, number]> = OCTAGON.flatMap((row, y) => [...row].flatMap((ch, x) => (ch === "#" ? [[x, y] as const] : [])));
const SHIELD = ["..####..", "..#..#..", "..#..#..", "..#..#..", "...##..."];

function rings(pen: Pen, st: { core: Rgb; mid: Rgb; rim: Rgb }, d: number, aspectY: number): void {
  const r = 1 + ((pen.tick * 0.7) % 3.2);
  const rs: Array<[number, Rgb]> = [[r, st.core]];
  if (r - 1.6 > 0.8) rs.push([r - 1.6, st.mid]);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const dd = Math.hypot(x - 3.5, (y - 3.5) * aspectY);
    for (const [rad, c] of rs) if (Math.abs(dd - rad) < 0.65 && keep(pen, x, y, d * 1.4, 3)) { put(pen, x, y, Math.abs(dd - rad) < 0.3 ? c : st.rim); break; }
  }
}

function sparkle(pen: Pen, st: { core: Rgb; mid: Rgb; rim: Rgb }, d: number, rise: boolean): void {
  const n = ceilN(d, rise ? 2 : 3);
  for (let i = 0; i < n; i++) {
    const x = 1 + Math.floor(rnd(pen, i, 0) * 6);
    const y = rise ? 1 + mod(Math.floor(rnd(pen, i, 1) * 6) - Math.floor(pen.tick * 0.8), 6) : 1 + Math.floor(rnd(pen, i, 2) * 6);
    put(pen, x, y, st.core);
    if (rise || ((pen.tick + i) & 1) === 0) {
      put(pen, x - 1, y, st.mid); put(pen, x + 1, y, st.mid); put(pen, x, y - 1, st.mid); put(pen, x, y + 1, st.mid);
    }
  }
  if (rise) for (let i = 0; i < n; i++) put(pen, rnd(pen, i + 9, 0) * 8, mod(rnd(pen, i + 9, 1) * 8 - pen.tick, 8), st.rim);
}

/** Paints one cell's worth of a style at strength `d` (0..1) and life fraction `u`. Pre: d >= 0. Post: paints nothing when d < 0.06. */
function paintMotif(pen: Pen, st: SpellStyle, d: number, u: number): void {
  if (d < 0.06) return;
  glow(pen, st, d);
  const { tick } = pen;
  switch (st.motif) {
    case "embers": {
      const n = ceilN(d, 9);
      for (let i = 0; i < n; i++) {
        const x = Math.floor(rnd(pen, i, 0) * 8);
        const y = mod(rnd(pen, i, 2) * 8 - tick * (0.6 + rnd(pen, i, 1) * 0.9), 8);
        put(pen, x, y, pick3(st, rnd(pen, i, 3)));
        if (rnd(pen, i, 4) > 0.4) put(pen, x, y + 1, st.rim);
      }
      return;
    }
    case "shards": {
      const n = ceilN(d, 5);
      for (let i = 0; i < n; i++) {
        const x = Math.floor(rnd(pen, i, tick % 16) * 6);
        const y = Math.floor(rnd(pen, i, 16 + (tick % 16)) * 6);
        put(pen, x, y, st.core); put(pen, x + 1, y + 1, st.mid);
        if (i % 2 === 0) put(pen, x + 2, y + 2, st.rim);
      }
      return;
    }
    case "fork": {
      for (let br = 0; br < 2; br++) {
        if (br === 1 && d < 0.5) break;
        const rows = br === 0 ? 8 : 4;
        const y0 = br === 0 ? 0 : 2 + Math.floor(rnd(pen, 5, tick % 8) * 3);
        let x = 2 + Math.floor(rnd(pen, br, tick % 16) * 4);
        const side = (tick & 1) === 0 ? 1 : -1;
        const drawn = Math.ceil(d * rows);
        for (let k = 0; k < drawn; k++) {
          const y = y0 + k;
          x = Math.max(0, Math.min(7, x + Math.floor(rnd(pen, br + 2, k + 8 * (tick % 3)) * 3) - 1));
          put(pen, x, y, st.core); put(pen, x + side, y, st.mid);
          if (rnd(pen, br + 4, k + 8 * (tick % 3)) > 0.7) { put(pen, x - side, y, st.rim); put(pen, x - 2 * side, y, st.rim); }
        }
      }
      return;
    }
    case "bubbles": {
      const n = ceilN(d, 3);
      for (let i = 0; i < n; i++) {
        const bx = 1 + Math.floor(rnd(pen, i, 0) * 5);
        const by = mod(Math.floor(rnd(pen, i, 1) * 6) - tick * (0.4 + rnd(pen, i, 2) * 0.3), 6);
        for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 3; dx++) {
          if (dx === 1 && dy === 1) continue;
          put(pen, bx + dx, by + dy, dx === 0 && dy === 0 ? st.core : dx === 2 && dy === 2 ? st.rim : st.mid);
        }
      }
      return;
    }
    case "puffs": {
      const n = ceilN(d, 4);
      for (let i = 0; i < n; i++) {
        const x = Math.floor(rnd(pen, i, 0) * 7);
        const y = mod(rnd(pen, i, 1) * 7 - tick * 0.5, 7);
        put(pen, x, y, st.core); put(pen, x + 1, y, st.mid); put(pen, x, y + 1, st.mid); put(pen, x + 1, y + 1, st.rim);
        if (rnd(pen, i, 2) > 0.5) put(pen, x + 2, y - 1, st.rim);
      }
      return;
    }
    case "wisps": {
      const n = ceilN(d, 3);
      for (let i = 0; i < n; i++) {
        const y0 = Math.floor(rnd(pen, i, 0) * 8);
        const phase = rnd(pen, i, 1) * 6.28;
        const x0 = Math.floor(rnd(pen, i, 2) * 8);
        for (let k = 0; k < 4; k++) {
          put(pen, mod(x0 + k + tick, 8), mod(y0 + Math.round(Math.sin(phase + (k + tick) * 0.9) * 1.2), 8), k === 0 ? st.core : k < 3 ? st.mid : st.rim);
        }
      }
      return;
    }
    case "rays": {
      const n = ceilN(d, 8);
      const len = 1 + Math.round(2 * (0.4 + 0.6 * Math.min(1, u * 3)));
      if (d > 0.5) for (let y = 3; y <= 4; y++) for (let x = 3; x <= 4; x++) put(pen, x, y, st.core);
      for (let i = 0; i < n; i++) {
        const [dx, dy] = RING_OFFSETS[(i * 3 + tick) % 8] as readonly [number, number];
        for (let k = 0; k <= len; k++) put(pen, 3.5 + dx * (k + 0.5), 3.5 + dy * (k + 0.5), k === 0 ? st.core : k === 1 ? st.mid : st.rim);
      }
      return;
    }
    case "rings": rings(pen, st, d, 1); return;
    case "ripples": rings(pen, st, d, 1.5); return;
    case "pulses": {
      const h = tick % 4;
      for (let g = 0; g < 3; g++) {
        const hh = h - g;
        if (hh < 0) continue;
        const lo = 3 - hh, hi = 4 + hh;
        const c = g === 0 ? st.core : g === 1 ? st.mid : st.rim;
        for (let y = lo; y <= hi; y++) for (let x = lo; x <= hi; x++) {
          if (x !== lo && x !== hi && y !== lo && y !== hi) continue;
          if (keep(pen, x, y, d * 1.3, 4)) put(pen, x, y, c);
        }
      }
      return;
    }
    case "sparks": {
      const n = ceilN(d, 6);
      for (let i = 0; i < n; i++) {
        const ang = rnd(pen, i, 0) * Math.PI * 2;
        const rad = 1 + (0.3 + u * 3.2) * (0.6 + rnd(pen, i, 1) * 0.6);
        put(pen, 3.5 + Math.cos(ang) * rad, 3.5 + Math.sin(ang) * rad, st.core);
        put(pen, 3.5 + Math.cos(ang) * (rad - 1), 3.5 + Math.sin(ang) * (rad - 1), st.mid);
      }
      return;
    }
    case "hex": {
      OCTAGON.forEach((row, y) => [...row].forEach((ch, x) => {
        if (ch === "#" && keep(pen, x, y, d * 1.2, 5)) put(pen, x, y, x + y <= 5 ? st.core : x + y >= 9 ? st.rim : st.mid);
      }));
      const g = OCTAGON_EDGE[(tick * 2 + pen.cid + OCTAGON_EDGE.length * 4) % OCTAGON_EDGE.length] as readonly [number, number];
      put(pen, g[0], g[1], 0xffffff);
      return;
    }
    case "swirl": {
      const m = ceilN(d, 12);
      const a0 = tick * 0.7 + rnd(pen, 0, 0) * 6.28;
      for (let k = 0; k < m; k++) {
        const ang = a0 + k * 0.55, r = 0.6 + k * 0.27;
        put(pen, 3.5 + Math.cos(ang) * r, 3.5 + Math.sin(ang) * r, pick3(st, 1 - k / 12));
      }
      return;
    }
    case "sparkle": sparkle(pen, st, d, false); return;
    case "plus": sparkle(pen, st, d, true); return;
    case "flare": {
      let a = 1 + Math.round(d * 3);
      if ((tick & 1) === 1) a = Math.max(1, a - 1);
      for (let y = 3; y <= 4; y++) for (let x = 3; x <= 4; x++) put(pen, x, y, st.core);
      for (let k = 1; k <= a; k++) {
        const c = k === a ? st.rim : st.mid;
        put(pen, 4 + k, 3, c); put(pen, 3 - k, 4, c); put(pen, 3, 3 - k, c); put(pen, 4, 4 + k, c);
      }
      if (d > 0.5) { put(pen, 2, 2, st.rim); put(pen, 5, 2, st.rim); put(pen, 2, 5, st.rim); put(pen, 5, 5, st.rim); }
      return;
    }
    case "shimmer": {
      for (let y = 0; y < CELL; y++) {
        const band = (y + tick) % 4;
        if (band >= 2) continue;
        for (let x = 0; x < CELL; x++) {
          if (!keep(pen, x, y, d * 0.8, 6)) continue;
          put(pen, x, y, band === 0 ? ((x + tick) & 1 ? st.core : st.mid) : (x + y) & 1 ? st.rim : st.mid);
        }
      }
      return;
    }
  }
}

/** The travelling bolt/orb: bright 2x2 core with a rim that flickers. */
function projectile(pen: Pen, st: SpellStyle): void {
  for (let y = 3; y <= 4; y++) for (let x = 3; x <= 4; x++) put(pen, x, y, st.core);
  for (const [x, y] of [[2, 3], [2, 4], [5, 3], [5, 4], [3, 2], [4, 2], [3, 5], [4, 5]] as const) put(pen, x, y, st.mid);
  if ((pen.tick & 1) === 0) for (const [x, y] of [[2, 2], [5, 2], [2, 5], [5, 5]] as const) put(pen, x, y, st.rim);
}

/** Small plus-shaped glint (touch spells, buffs). */
function glint(pen: Pen, core: Rgb, rim: Rgb, big: boolean): void {
  for (let y = 3; y <= 4; y++) for (let x = 3; x <= 4; x++) put(pen, x, y, core);
  if (big) for (const [x, y] of [[2, 3], [2, 4], [5, 3], [5, 4], [3, 2], [4, 2], [3, 5], [4, 5]] as const) put(pen, x, y, rim);
}

// ------------------------------------------------------------------ impacts

type Outcome = SpellFxEvent["impacts"][number]["outcome"];

/** Per-creature feedback at strength `d`, life fraction `u`. */
function paintImpact(pen: Pen, outcome: Outcome, d: number, u: number, style: SpellStyle): void {
  if (d < 0.06) return;
  const early = u < 0.25;
  switch (outcome) {
    case "hit": {
      if (early) { dither(pen, mix(style.core, HIT_FLASH, 0.5), 0.9); return; }
      const r = 1 + u * 3;
      for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
        if (!keep(pen, dx + 2, dy + 2, d * 1.3, 7)) continue;
        put(pen, 3.5 + dx * r, 3.5 + dy * r, mix(style.core, HIT_FLASH, 0.5));
        put(pen, 3.5 + dx * (r + 1), 3.5 + dy * (r + 1), style.mid);
      }
      return;
    }
    case "miss": paintMotif(pen, MISS_STYLE, d, u); return;
    case "saved": {
      SHIELD.forEach((row, k) => [...row].forEach((ch, x) => {
        if (ch === "#" && keep(pen, x, k, d * 1.3, 8)) put(pen, x, k + 1, k < 2 ? SAVED.core : k < 4 ? SAVED.mid : SAVED.rim);
      }));
      put(pen, 3 + (pen.tick & 1), 2, 0xffffff);
      return;
    }
    case "failed-save": {
      if (early) { dither(pen, FAILED.core, 0.8); return; }
      for (const x of [1, 4, 6]) {
        const y = Math.floor(2 + u * 5) - (x === 4 ? 1 : 0);
        if (keep(pen, x, 0, d * 1.3, 9)) { put(pen, x, y, FAILED.core); put(pen, x, y - 1, FAILED.mid); put(pen, x, y - 2, FAILED.rim); }
      }
      return;
    }
    case "healed": sparkle(pen, HEAL_STYLE, d, true); return;
    case "killed": {
      if (early) { dither(pen, KILLED.mid, 0.85); return; }
      for (let k = 1; k <= 6; k++) for (const x of [k, 7 - k]) {
        if (keep(pen, x, k, d * 1.2, 10)) put(pen, x, k, k === 3 || k === 4 ? KILLED.core : k === 1 || k === 6 ? KILLED.rim : KILLED.mid);
      }
      return;
    }
    case "buffed": {
      for (let g = 0; g < 2; g++) {
        const y = mod(6 - Math.floor(pen.tick * 0.9) - g * 3, 8);
        for (let k = 0; k < 5; k++) {
          const x = 1 + k, yy = y + (k < 3 ? 2 - k : k - 2);
          if (keep(pen, x, k, d * 1.3, 11 + g)) put(pen, x, yy, g === 0 ? BUFFED.core : BUFFED.mid);
        }
      }
      return;
    }
  }
}

// ------------------------------------------------------------------ the effect

/** Strength over a cell's life `u` in 0..1: quick rise, hold until `hold`, then smooth fade to exactly 0 at u = 1. */
function profile(u: number, hold: number): number {
  if (u <= 0) return 0;
  if (u < 0.15) return u / 0.15;
  if (u < hold) return 1;
  return 1 - smooth((u - hold) / (1 - hold));
}

/** Chooses the look: heals, then damage type, then school, then neutral arcane. */
function styleOf(ev: SpellFxEvent): SpellStyle {
  if (ev.heals) return HEAL_STYLE;
  return DAMAGE_STYLES[ev.damageType] ?? SCHOOL_STYLES[ev.school] ?? UNKNOWN_SCHOOL_STYLE;
}

interface AreaCell { readonly pos: Pos; readonly rr: number }

/** Unique cells ordered by distance from `origin`, each with its distance as a 0..1 share of the farthest. */
function orderByDistance(cells: readonly Pos[], origin: Pos): AreaCell[] {
  const seen = new Set<string>();
  const uniq = cells.filter((c) => !seen.has(posKey(c)) && seen.add(posKey(c)));
  const dist = (c: Pos): number => Math.hypot(c.x - origin.x, c.y - origin.y);
  const dmax = Math.max(1, ...uniq.map(dist));
  return uniq.map((pos) => ({ pos, rr: dist(pos) / dmax })).sort((a, b) => a.rr - b.rr);
}

/**
 * Builds the animation of a resolved spell.
 * Pre: `ev.from`/`ev.to`/`ev.cells` are integer map cells.
 * Post: `ticks` = 8 + slot level capped at 18; `frame(t)` is pure; the final tick draws nothing; cells touched are limited to the
 * origin, the from->to path, `ev.cells`, `ev.to`, impact cells and (self spells) the aura ring around `ev.from`.
 * Throws: never. `frame` outside 0..ticks-1 returns the empty frame.
 */
export function spellEffect(ev: SpellFxEvent): Effect {
  const T = Math.min(MAX_TICKS, MIN_TICKS + Math.max(0, Math.floor(ev.level)));
  const style = styleOf(ev);
  const timing = SHAPE_TIMING[ev.shape];
  const path: Pos[] = [...lineBetween(ev.from, ev.to), ev.to];
  const travel = ev.shape === "touch" ? 2 : ev.shape === "ray" || ev.shape === "sphere" ? Math.min(Math.floor(T / 2), Math.max(2, path.length + 1)) : 0;
  const burstTicks = T - travel;

  const centre = ev.shape === "cone" || ev.shape === "line" || ev.shape === "self" ? ev.from : ev.to;
  const areaSource: Pos[] =
    ev.shape === "touch" || ev.shape === "ray" ? [ev.to, ...ev.cells]
    : ev.shape === "cone" || ev.shape === "line" ? (ev.cells.length > 0 ? ev.cells : path)
    : ev.shape === "self" ? ev.cells
    : ev.cells.length > 0 ? ev.cells : [ev.to];
  const area = orderByDistance(areaSource, centre);

  return {
    id: `spell:${ev.spell}`,
    ticks: T,
    frame(tick: number): FxFrame {
      if (tick < 0 || tick >= T) return EMPTY_FRAME;
      const fb = new FrameBuilder();
      const pen = (p: Pos): Pen => makePen(fb, p, ev.seed, tick);
      const bp = tick < travel ? -1 : (tick - travel) / (burstTicks - 1);

      if (ev.shape === "self") {
        const prog = tick / (T - 1);
        const fade = 1 - smooth((prog - 0.5) / 0.5);
        const r = 1 + prog * 2.6;
        for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
          const dist = Math.hypot(dx, dy);
          if (dist < 0.5) continue;
          const off = Math.min(Math.abs(dist - r), Math.abs(dist - (r - 1.3)) + (r - 1.3 >= 1 ? 0 : 9));
          if (off < 0.7) paintMotif(pen({ x: ev.from.x + dx, y: ev.from.y + dy }), style, fade * (1 - 0.4 * (off / 0.7)), prog);
        }
      }

      if (ev.shape === "touch" && tick < travel) glint(pen(ev.to), style.core, style.mid, tick > 0);

      if ((ev.shape === "ray" || ev.shape === "sphere") && path.length > 0) {
        const L = path.length;
        const headF = tick < travel ? Math.min(L - 1, (tick * L) / travel) : L - 1;
        const ray = ev.shape === "ray";
        const after = tick < travel ? 1 : ray ? 1 - bp : clamp01(1 - bp * 2.5);
        for (let i = 0; i < L; i++) {
          const behind = headF - i;
          if (behind < 0) continue;
          const trail = ray ? 0.35 + 0.65 * clamp01(1 - behind / 5) : 0.6 * clamp01(1 - behind / 3);
          const cellPen = pen(path[i] as Pos);
          if (tick < travel && Math.floor(headF) === i) projectile(cellPen, style);
          else paintMotif(cellPen, style, trail * after, tick / (T - 1));
        }
      }

      if (bp >= 0) {
        if (tick === travel && style.wash > 0) fb.setWash(style.core, style.wash);
        for (const { pos, rr } of area) {
          const start = rr * timing.reveal;
          const u = clamp01((bp - start) / (1 - start));
          const d = profile(u, timing.hold);
          if (d < 0.06) continue;
          const cellPen = pen(pos);
          if (timing.flash && (ev.shape === "cube" || rr < 0.01) && u < 0.25) dither(cellPen, style.core, 0.55 * (1 - u / 0.25));
          paintMotif(cellPen, style, d, u);
        }
        const iu = clamp01((bp - IMPACT_START) / (1 - IMPACT_START));
        const id = profile(iu, 0.35);
        if (id >= 0.06) for (const im of ev.impacts) paintImpact(pen(im.pos), im.outcome, id, iu, style);
      }
      return fb.build();
    },
  };
}
