/**
 * Continuous atmosphere layer. One job: draw, for a single tick, the weather, light flicker, animated terrain, time-of-day
 * wash and theme motes that loop forever on the map, as a pure function of (input, tick).
 *
 * Cost: one pass over the view cells; only animated terrain kinds, weather and motes do any per-cell drawing. A frame with
 * nothing to show is empty. Each cell overlay has ONE alpha, so overlapping layers follow a fixed policy: lights are drawn
 * first and own their cells; later layers create cells at their own alpha but never raise an existing cell's alpha, and the
 * fog fill is skipped on cells that already carry an overlay.
 */
import { type PixelBuf, type Rgb, mix, shade } from "../pixel.js";
import { CELL, FrameBuilder, lerp, noise } from "./kit.js";
import type { AmbientInput, FxFrame } from "./types.js";

type View = AmbientInput["view"];

// --- palette (matches the cool/warm tones of the terrain sprites)
const RAIN_HEAD: Rgb = 0xcfe6ff;
const RAIN_TAIL: Rgb = 0x7fa6d8;
const SPLASH: Rgb = 0xb8d4f0;
const SNOW: Rgb = 0xf4f8ff;
const SNOW_SHADE: Rgb = 0xc4d4ec;
const FOG: Rgb = 0xc8ccd4;
const FOG_LIGHT: Rgb = 0xf0f2f6;
const DUST: Rgb = 0xc9b48a;
const LEAF: Rgb = 0x6fae3e;
const LEAF_LIGHT: Rgb = 0x9fd45a;
const BOLT: Rgb = 0xdce8ff;
const DUSK: Rgb = 0xff9040;
const NIGHT: Rgb = 0x1a2a5a;
const GLINT: Rgb = 0xe2f2ff;
const GLINT_DEEP: Rgb = 0x8fb8e8;
const FLAME_RED: Rgb = 0xd8381a;
const FLAME_ORANGE: Rgb = 0xff8a1f;
const FLAME_YELLOW: Rgb = 0xffe066;
const LAVA: Rgb = 0xff5a10;
const LAVA_HOT: Rgb = 0xffd23a;
const EMBER_HOT: Rgb = 0xffc65a;
const EMBER_COOL: Rgb = 0xc2401c;
const DRIP: Rgb = 0x9cc8f0;
const POLLEN: Rgb = 0xf2e48a;
const FIREFLY: Rgb = 0xd8f26a;
const WEB: Rgb = 0xe8e8f0;

// --- seeds (arbitrary distinct constants)
const S_RAIN = 101, S_SPLASH = 102, S_SNOW = 103, S_WIND = 104, S_FOG = 105, S_BOLT = 106, S_BOLT_OFF = 107;
const S_LIGHT = 108, S_EMBER = 109, S_TERRAIN = 110, S_TERRAIN_B = 111, S_MOTE = 112, S_LEAF = 113, S_PX = 114;

/** Per-tick noise: same (seed, tick, x, y) => same value in [0, 1). */
const tickNoise = (seed: number, tick: number, x: number, y: number): number => noise(seed ^ Math.imul(tick + 1, 0x9e3779b1), x, y);

const inView = (v: View, x: number, y: number): boolean => x >= v.x0 && y >= v.y0 && x < v.x0 + v.w && y < v.y0 + v.h;

/** Paints one pixel of cell (x, y); creates the cell at `alpha` but never raises an existing cell's alpha. */
function put(fb: FrameBuilder, x: number, y: number, px: number, py: number, color: Rgb, alpha: number): void {
  fb.dot({ x, y }, px, py, color, alpha);
}

/** Tints a whole cell; skipped when the cell already carries an overlay. */
function glow(fb: FrameBuilder, x: number, y: number, color: Rgb, alpha: number): void {
  if (fb.cells.has(`${x},${y}`)) return;
  fb.buf({ x, y }, alpha).px.fill(color);
}

/** Stamps an ASCII sprite ('.' = transparent) into a cell, creating it at `alpha`. */
function stamp(fb: FrameBuilder, x: number, y: number, rows: readonly string[], colors: Readonly<Record<string, Rgb>>, alpha: number): void {
  const b: PixelBuf = fb.buf({ x, y }, alpha);
  for (let r = 0; r < rows.length; r++) {
    const row = rows[r] as string;
    for (let c = 0; c < row.length; c++) {
      const col = colors[row[c] as string];
      if (col !== undefined) b.px[r * CELL + c] = col;
    }
  }
}

const FLAME_COLORS = { r: FLAME_RED, o: FLAME_ORANGE, y: FLAME_YELLOW } as const;
const FIRE_A = ["........", "...r....", "..ror...", "..roy...", ".rooyr..", ".royyor.", ".rooyor.", "..rrrr.."] as const;
const FIRE_B = ["........", "....r...", "...ror..", "...yor..", "..roor..", ".royyor.", ".rooyor.", "..rrrr.."] as const;
const BRAZIER_A = ["........", "........", "...r....", "..roy...", "..royr..", "...yo...", "........", "........"] as const;
const BRAZIER_B = ["........", "........", "....r...", "...yor..", "..royr..", "...oy...", "........", "........"] as const;

const EMBER_KINDS: ReadonlySet<string> = new Set(["torch", "campfire", "brazier"]);
const LIGHT_COLOR: Readonly<Record<string, Rgb>> = {
  candle: 0xffd27a, torch: 0xffb347, lantern: 0xffc866, campfire: 0xff8a2a, brazier: 0xff7a22,
  "light-spell": 0xfff4b8, "lava-glow": 0xff4a14, bioluminescence: 0x30e0d0,
};
const LIGHT_STRENGTH: Readonly<Record<string, number>> = {
  candle: 0.7, torch: 1, lantern: 0.9, campfire: 1.1, brazier: 1, "light-spell": 0.8, "lava-glow": 1, bioluminescence: 0.6,
};

/** True when a lightning flash covers `tick` (a flash lasts 2 ticks and never follows a flash in the previous second). */
function flashAlpha(tick: number): number {
  const s = Math.floor(tick / 10);
  const rolls = (n: number): boolean => noise(S_BOLT, n, 0) < 0.36;
  if (!rolls(s) || rolls(s - 1)) return 0;
  const off = Math.floor(noise(S_BOLT_OFF, s, 0) * 9);
  const t = tick - s * 10 - off;
  return t === 0 ? 0.42 : t === 1 ? 0.24 : 0;
}

function drawLights(fb: FrameBuilder, input: AmbientInput, tick: number): void {
  const v = input.view;
  for (const light of input.lights) {
    const color = LIGHT_COLOR[light.kind];
    if (color === undefined) continue; // "daylight" and unknown kinds draw nothing
    const { x, y } = light.pos;
    if (x < v.x0 - 1 || y < v.y0 - 2 || x > v.x0 + v.w || y > v.y0 + v.h) continue;
    const strength = LIGHT_STRENGTH[light.kind] ?? 1;
    const slow = light.kind === "lava-glow" || light.kind === "bioluminescence";
    const f = slow
      ? 0.5 + 0.5 * Math.sin(tick * 0.35 + noise(S_LIGHT, x, y) * 6.28)
      : lerp(tickNoise(S_LIGHT, tick, x, y), tickNoise(S_LIGHT, tick - 1, x, y), 0.3);
    if (EMBER_KINDS.has(light.kind)) {
      // Ember rises through the cell above the flame: age 0..4 => pixel row 7, 5, 3, 1 (then gone).
      for (let slot = 0; slot < 2; slot++) {
        const age = (tick + slot * 3 + Math.floor(noise(S_EMBER, x, y + slot) * 6)) % 6;
        if (age > 3 || !inView(v, x, y - 1)) continue;
        const col = 2 + Math.floor(tickNoise(S_EMBER, Math.floor(tick / 6) + slot, x, y) * 4);
        put(fb, x, y - 1, col, 7 - age * 2, mix(EMBER_HOT, EMBER_COOL, age / 3), 0.8);
      }
    }
    const centre = (slow ? 0.1 : 0.2) + 0.22 * f * strength;
    const halo = (slow ? 0.04 : 0.07) + 0.1 * f * strength;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (!inView(v, x + dx, y + dy)) continue;
        const isCentre = dx === 0 && dy === 0;
        glow(fb, x + dx, y + dy, isCentre ? color : shade(color, 0.9), isCentre ? centre : halo);
      }
    }
  }
}

function drawTerrain(fb: FrameBuilder, kind: string, x: number, y: number, tick: number, windy: boolean): void {
  const h = noise(S_TERRAIN, x, y);
  switch (kind) {
    case "shallow-water":
    case "deep-water": {
      const phase = (tick + Math.floor(h * 12)) % 12;
      if (phase > 2) return;
      const gx = Math.floor(noise(S_TERRAIN_B, x, y) * 5) + phase * 2; // the glint travels right as it ages
      const gy = 1 + Math.floor(noise(S_TERRAIN_B, y, x) * 6);
      const deep = kind === "deep-water";
      put(fb, x, y, gx, gy, deep ? GLINT_DEEP : GLINT, 0.7);
      put(fb, x, y, gx + 1, gy, deep ? GLINT_DEEP : GLINT, 0.7);
      return;
    }
    case "lava": {
      const pulse = 0.5 + 0.5 * Math.sin(tick * 0.3 + h * 6.28);
      const phase = (tick + Math.floor(h * 10)) % 10;
      const pop = phase < 3;
      const b = fb.buf({ x, y }, pop ? 0.5 : 0.18 + 0.1 * pulse);
      b.px.fill(LAVA);
      if (pop) {
        const cx = 2 + Math.floor(noise(S_TERRAIN_B, x, y) * 3);
        const cy = 2 + Math.floor(noise(S_TERRAIN_B, y, x) * 3);
        const r = phase; // ring grows 0 -> 2
        for (let dy = 0; dy <= 1 + (r > 0 ? 1 : 0); dy++) for (let dx = 0; dx <= 1 + (r > 0 ? 1 : 0); dx++) b.px[(cy + dy) * CELL + cx + dx] = r === 2 ? LAVA_HOT : FLAME_YELLOW;
        if (r === 1) b.px[cy * CELL + cx] = LAVA_HOT;
      }
      return;
    }
    case "fire":
      stamp(fb, x, y, ((tick + Math.floor(h * 2)) & 1) === 0 ? FIRE_A : FIRE_B, FLAME_COLORS, 0.9);
      return;
    case "brazier":
      stamp(fb, x, y, ((tick + Math.floor(h * 2)) & 1) === 0 ? BRAZIER_A : BRAZIER_B, FLAME_COLORS, 0.9);
      return;
    case "fog": {
      const b = fb.buf({ x, y }, 0.3 + 0.1 * Math.sin(tick * 0.12 + h * 6.28));
      b.px.fill(FOG);
      for (let i = 0; i < 3; i++) {
        const a = tick / 5 + h * 6.28 + i * 2.1;
        const px = Math.round(3.5 + 3 * Math.cos(a)), py = Math.round(3.5 + 3 * Math.sin(a));
        b.px[py * CELL + px] = FOG_LIGHT;
      }
      return;
    }
    case "web": {
      const phase = (tick + Math.floor(h * 10)) % 10;
      if (phase > 2) return;
      const sway = phase - 1; // -1, 0, 1 sway across the strands
      put(fb, x, y, 3 + sway, 3, WEB, 0.55);
      put(fb, x, y, 4 + sway, 4, WEB, 0.55);
      put(fb, x, y, 2 + sway, 2, WEB, 0.55);
      return;
    }
    case "foliage":
    case "tree": {
      if (!windy) return;
      if (tickNoise(S_LEAF, tick, x, y) > 0.5) return;
      const px = (tick * 2 + Math.floor(h * 8)) & 7;
      const py = Math.floor(noise(S_TERRAIN_B, x, y + 7) * 6);
      put(fb, x, y, px, py, LEAF_LIGHT, 0.8);
      put(fb, x, y, (px + 1) & 7, py + 1, LEAF, 0.8);
      return;
    }
    default:
  }
}

/**
 * The continuous atmosphere for one tick.
 *
 * Pre: `tick` is an integer >= 0; `input.view` has w, h >= 0; `terrainAt` is cheap and total over the view.
 * Post: pure and deterministic. Every key in `cells` lies inside `input.view`; fog overlay alpha <= 0.45; clear weather +
 * bright light + no lights + no animated terrain gives no cells and no wash (themes only add motes when not bright, except
 * the underground drip while it rains).
 * Throws: never for finite input.
 */
export function ambientFrame(input: AmbientInput, tick: number): FxFrame {
  const fb = new FrameBuilder();
  const { weather, ambient, theme, outdoors, view: v } = input;
  const raining = weather === "rain" || weather === "storm";
  const windy = weather === "wind" || weather === "storm";
  const dim = ambient !== "bright";

  if (outdoors && ambient === "dim") fb.setWash(DUSK, 0.12);
  else if (outdoors && ambient === "dark") fb.setWash(NIGHT, 0.22);
  if (weather === "storm" && outdoors) {
    const a = flashAlpha(tick);
    if (a > 0) fb.setWash(BOLT, a);
  }

  if (input.lights.length > 0) drawLights(fb, input, tick);

  const motes = dim || (!outdoors && raining);
  const rainP = weather === "storm" ? 0.18 : 0.1;
  const fogDrift = tick / 40;
  const fogK = Math.floor(fogDrift), fogT = fogDrift - fogK;
  const dungeon = theme === "dungeon", cave = theme === "cave", forest = theme === "forest", tavern = theme === "tavern";

  for (let y = v.y0; y < v.y0 + v.h; y++) {
    for (let x = v.x0; x < v.x0 + v.w; x++) {
      const kind = input.terrainAt({ x, y });
      if (kind !== "floor" && kind !== "wall") drawTerrain(fb, kind, x, y, tick, windy);

      if (outdoors) {
        if (raining) {
          const n = tickNoise(S_RAIN, tick, x, y);
          if (n < rainP) {
            const px = 2 + Math.floor(tickNoise(S_PX, tick, x, y) * 6), py = Math.floor(tickNoise(S_PX, tick + 977, y, x) * 5);
            put(fb, x, y, px, py, RAIN_HEAD, 0.8);
            put(fb, x, y, px - 1, py + 1, RAIN_TAIL, 0.8);
            put(fb, x, y, px - 2, py + 2, RAIN_TAIL, 0.8);
            if (weather === "storm") put(fb, x, y, px - 3, py + 3, RAIN_TAIL, 0.8);
          } else if (tickNoise(S_SPLASH, tick, x, y) < 0.04) {
            const px = 1 + Math.floor(tickNoise(S_PX, tick + 31, x, y) * 6);
            put(fb, x, y, px, 7, SPLASH, 0.7);
            put(fb, x, y, px - 1, 6, SPLASH, 0.7);
            put(fb, x, y, px + 1, 6, SPLASH, 0.7);
          }
        } else if (weather === "snow") {
          const n = noise(S_SNOW, x, y);
          if (n < 0.1) {
            const u = n * 10; // stable per-cell phase in [0, 1)
            const px = (Math.floor(u * 8) + Math.floor(tick / 2) + Math.round(Math.sin(tick * 0.4 + u * 6) * 1)) & 7;
            const py = (Math.floor(noise(S_SNOW, y, x) * 8) + tick) & 7;
            put(fb, x, y, px, py, SNOW, 0.9);
            put(fb, x, y, (px + 1) & 7, py, SNOW_SHADE, 0.9);
            put(fb, x, y, px, (py + 1) & 7, SNOW_SHADE, 0.9);
          }
        }
        if (windy) {
          if (tickNoise(S_WIND, tick, x, y) < 0.08) {
            const py = 1 + Math.floor(tickNoise(S_PX, tick + 55, x, y) * 6);
            const px = Math.floor(tickNoise(S_PX, tick + 91, y, x) * 4);
            const leaf = tickNoise(S_WIND, tick + 3, y, x) < 0.3;
            put(fb, x, y, px, py, leaf ? LEAF : DUST, 0.75);
            put(fb, x, y, px + 1, py, leaf ? LEAF_LIGHT : DUST, 0.75);
            put(fb, x, y, px + 2, py, leaf ? LEAF : shade(DUST, 0.8), 0.75);
          }
        }
      } else if (cave && motes && tickNoise(S_MOTE, Math.floor(tick / 6), x, y) < 0.006) {
        // A drip falls from the ceiling over 6 ticks: 1 pixel per tick down the cell, then a splash dot.
        const step = tick % 6;
        put(fb, x, y, 3 + (x & 1), Math.min(7, step * 2 + 1), DRIP, 0.8);
      }

      if (weather === "fog") {
        if (!fb.cells.has(`${x},${y}`)) {
          const d = lerp(noise(S_FOG ^ fogK, x, y), noise(S_FOG ^ (fogK + 1), x, y), fogT);
          fb.buf({ x, y }, Math.min(0.45, 0.14 + 0.3 * d)).px.fill(FOG);
        }
      }

      if (dim && !raining) {
        // Sparse, slow theme motes: stable per-cell phase, slow drift.
        const n = noise(S_MOTE, x, y);
        if (dungeon && n < 0.02) {
          put(fb, x, y, (Math.floor(n * 400) + (tick >> 2)) & 7, (Math.floor(n * 4000) + (tick >> 3)) & 7, DUST, 0.5);
        } else if (forest && n < 0.02) {
          const px = (Math.floor(n * 400) + (tick >> 2)) & 7, py = (Math.floor(n * 4000) - (tick >> 2)) & 7;
          if (ambient === "dark") {
            if (((tick + Math.floor(n * 300)) % 8) < 4) put(fb, x, y, px, py, FIREFLY, 0.85);
          } else put(fb, x, y, px, py, POLLEN, 0.6);
        } else if (tavern && n < 0.012) {
          const age = (tick + Math.floor(n * 800)) % 8;
          put(fb, x, y, 3 + (Math.floor(n * 1000) & 3), 7 - age, mix(EMBER_HOT, EMBER_COOL, age / 7), 0.8);
        }
      }
    }
  }
  return fb.build();
}

