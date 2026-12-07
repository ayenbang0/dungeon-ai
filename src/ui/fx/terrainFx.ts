/**
 * One-shot transition effects for things that CHANGE on the map: terrain transformations, lights switching on/off, weather
 * changes and ambient-brightness shifts. One job: turn those four FxEvents into pure, deterministic `Effect`s (the continuous
 * atmosphere is drawn by another module). All randomness comes from `noise`, seeded by the event.
 */
import type { AmbientFxEvent, LightFxEvent, TerrainFxEvent, WeatherFxEvent } from "../../engine/fx.js";
import type { Brightness, LightKind, Pos, TerrainKind, Weather } from "../../engine/environment.js";
import { PALETTE, type Rgb, hash2, hashString, mix, shade } from "../pixel.js";
import { CELL, FrameBuilder, clamp01, noise, smooth } from "./kit.js";
import type { Effect, FxFrame } from "./types.js";

const C = (key: string): Rgb => {
  const v = PALETTE[key];
  if (v === undefined) throw new Error(`unknown palette key ${key}`);
  return v;
};
const WHITE = C("w"), GOLD = C("Y"), YELLOW = C("y"), ORANGE = C("o"), SOFT_ORANGE = C("x"), RED = C("R"), BLACK = C("k");
const STONE_HI = C("h"), STONE_MID = C("m"), STONE_DARK = C("d"), BROWN = C("e"), BROWN_LT = C("E"), BROWN_DK = C("t");
const WATER = C("B"), WATER_LT = C("c"), WATER_DK = C("a"), ICE_LT = C("i"), GREEN = C("l"), GREEN_DK = C("f"), GREEN_LT = C("G");

// ------------------------------------------------------------------ terrain

/** Ticks a terrain transformation plays. */
const TERRAIN_TICKS = 12;
/** Ticks one cell animates for; the front starts cells over the first 5 ticks so the last cell ends exactly at TERRAIN_TICKS-1. */
const CELL_LIFE = 6;
const FRONT_SPAN = 5;

type Style =
  | "fire" | "brazier" | "lava" | "ice" | "shallow" | "deep" | "mud" | "rubble" | "stone" | "door-open" | "door-closed"
  | "web" | "growth" | "fog" | "pit" | "shards" | "shimmer" | "darkness" | "flare" | "acid" | "grease" | "burn";

const KIND_STYLE: Readonly<Record<TerrainKind, Style>> = {
  floor: "shimmer", wall: "stone", pillar: "stone", boulder: "stone", tree: "growth", statue: "stone", "door-closed": "door-closed",
  "door-open": "door-open", rubble: "rubble", mud: "mud", "shallow-water": "shallow", "deep-water": "deep", pit: "pit", lava: "lava",
  fire: "fire", fog: "fog", foliage: "growth", ice: "ice", furniture: "shards", brazier: "brazier", web: "web",
};

/** Cause keywords override the kind's own look. */
function styleFor(to: TerrainKind, cause: string): Style {
  const c = cause.toLowerCase();
  if (c.includes("darkness")) return "darkness";
  if (c.includes("light")) return "flare";
  if (c.includes("acid")) return "acid";
  if (c.includes("grease")) return "grease";
  if (c.includes("entangle") || c.includes("vine")) return "growth";
  if (c.includes("burn")) return "burn";
  return KIND_STYLE[to];
}

/** Everything a painter needs for one cell at one moment. Coordinates are pixels 0..7 inside the cell; out-of-range puts are ignored. */
interface Ctx {
  fb: FrameBuilder;
  p: Pos;
  /** Per-cell noise seed. */
  k: number;
  /** Ticks since this cell's front arrived (0..CELL_LIFE). */
  age: number;
  /** age / CELL_LIFE. */
  t: number;
  /** Intensity envelope 0..1: grows in, holds, fades out. */
  env: number;
  put(x: number, y: number, c: Rgb): void;
}

const flames = (c: Ctx, tip: Rgb, mid: Rgb, core: Rgb): void => {
  const tickI = Math.floor(c.age);
  for (let x = 0; x < CELL; x++) {
    const base = 2 + 5 * noise(c.k, x);
    const flick = 0.7 + 0.3 * noise(c.k, x + 16, tickI);
    const h = Math.max(1, Math.round(base * flick * c.env));
    for (let i = 0; i < h; i++) {
      const f = h === 1 ? 0 : i / (h - 1);
      c.put(x, 7 - i, f < 0.35 ? core : f < 0.75 ? mid : tip);
    }
  }
  for (let e = 0; e < 2; e++) {
    const ex = Math.floor(noise(c.k, 40 + e) * CELL);
    const ey = 7 - ((Math.floor(c.age * 1.6) + Math.floor(noise(c.k, 50 + e) * CELL)) % CELL);
    c.put(ex, ey, GOLD);
  }
};

const seep = (c: Ctx, rim: Rgb, body: Rgb, glow: Rgb, popRate: number): void => {
  const r = c.env * 5.6;
  const tickI = Math.floor(c.age);
  const inside = (x: number, y: number): number => Math.hypot(x - 3.5 + (noise(c.k, x, y) - 0.5) * 1.2, y - 3.5 + (noise(c.k, y + 8, x) - 0.5) * 1.2);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const d = inside(x, y);
    if (d < r) c.put(x, y, d > r - 1.2 ? rim : body);
  }
  for (let j = 0; j < 3; j++) {
    if (noise(c.k, 70 + j, tickI) >= popRate) continue;
    const x = Math.floor(noise(c.k, 60 + j, tickI) * CELL), y = Math.floor(noise(c.k, 64 + j, tickI) * CELL);
    if (inside(x, y) < r - 1) c.put(x, y, glow);
  }
};

const crystals = (c: Ctx): void => {
  const arm = Math.max(1, Math.floor(c.env * 3));
  for (let j = 0; j < 3; j++) {
    const cx = 1 + Math.floor(noise(c.k, 100 + j) * 6), cy = 1 + Math.floor(noise(c.k, 110 + j) * 6);
    for (let i = 1; i <= arm; i++) for (const [dx, dy] of [[i, 0], [-i, 0], [0, i], [0, -i]] as const) c.put(cx + dx, cy + dy, i === arm ? ICE_LT : WATER_LT);
    c.put(cx + 1, cy + 1, WATER); c.put(cx - 1, cy - 1, WATER);
    c.put(cx, cy, WHITE);
  }
  if (Math.floor(c.age) % 2 === 1) c.put(Math.floor(noise(c.k, 120, Math.floor(c.age)) * CELL), Math.floor(noise(c.k, 121, Math.floor(c.age)) * CELL), WHITE);
};

const web = (c: Ctx): void => {
  const len = Math.max(2, Math.ceil(c.env * CELL));
  for (let i = 0; i < len; i++) {
    c.put(i, i, WHITE); c.put(7 - i, i, WHITE);
    c.put(i, 3, STONE_HI); c.put(3, i, STONE_HI);
  }
  if (c.env > 0.6) for (const [x, y] of [[2, 2], [5, 2], [2, 5], [5, 5]] as const) c.put(x, y, WHITE);
};

const ripple = (c: Ctx, crest: Rgb, mid: Rgb, rim: Rgb): void => {
  for (const r of [c.age * 1.1 + 0.5, c.age * 1.1 - 1.9]) {
    if (r <= 0) continue;
    for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
      if (Math.abs(Math.hypot(x - 3.5, y - 3.5) - r) < 0.65) c.put(x, y, x + y < 7 ? crest : r > 3 ? rim : mid);
    }
  }
  for (let j = 0; j < 3; j++) c.put(Math.floor(noise(c.k, 130 + j) * CELL), 6 - Math.floor(c.env * 4 * noise(c.k, 140 + j)), crest);
};

const dust = (c: Ctx, count: number, colA: Rgb, colB: Rgb): void => {
  const tickI = Math.floor(c.age);
  for (let j = 0; j < count; j++) {
    c.put(Math.floor(noise(c.k, 80 + j, tickI) * CELL), Math.floor(noise(c.k, 90 + j, tickI) * CELL), noise(c.k, 95 + j) < 0.5 ? colA : colB);
  }
};

const stone = (c: Ctx): void => {
  const h = Math.max(1, Math.round(c.env * CELL));
  for (let y = CELL - h; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    c.put(x, y, y === CELL - h ? STONE_HI : x === 0 ? STONE_HI : x === 7 || y === 7 ? STONE_DARK : STONE_MID);
  }
  dust(c, 6, C("s"), STONE_HI);
};

const rubble = (c: Ctx): void => {
  dust(c, 10, C("s"), C("p"));
  for (let j = 0; j < 4; j++) {
    c.put(Math.floor(noise(c.k, 150 + j) * CELL), (Math.floor(c.age * 2) + Math.floor(noise(c.k, 160 + j) * CELL)) % CELL, j % 2 ? STONE_DARK : BROWN_DK);
  }
  for (let x = 0; x < CELL; x++) if (noise(c.k, 170, x) < c.env) c.put(x, 7, x % 2 ? C("g") : STONE_MID);
  c.put(3, 6, STONE_HI); c.put(4, 6, STONE_MID);
};

const door = (c: Ctx, flip: boolean): void => {
  const x = Math.round(c.t * 7), at = (v: number): number => (flip ? 7 - v : v);
  for (let y = 0; y < CELL; y++) {
    c.put(at(x), y, GOLD);
    c.put(at(x - 1), y, WHITE);
    c.put(at(x - 2), y, BROWN);
    c.put(at(x - 3), y, BROWN_DK);
  }
  for (let j = 0; j < 6; j++) c.put(Math.floor(noise(c.k, 180 + j, Math.floor(c.age)) * CELL), 5 + Math.floor(noise(c.k, 190 + j) * 3), noise(c.k, 195 + j) < 0.5 ? C("p") : STONE_HI);
};

const growth = (c: Ctx): void => {
  for (const x0 of [1, 3, 5, 6] as const) {
    const len = Math.max(1, Math.round(c.env * (3 + 4 * noise(c.k, x0))));
    const phase = noise(c.k, 200 + x0) * 6;
    for (let i = 0; i < len; i++) {
      const x = x0 + Math.round(Math.sin(i * 0.9 + phase));
      c.put(x, 7 - i, i === len - 1 ? GREEN_LT : i % 2 ? GREEN : GREEN_DK);
      if (i === len - 2) c.put(x + 1, 7 - i, GREEN_LT);
    }
  }
};

const vapour = (c: Ctx, lo: Rgb, hi: Rgb, cover: number): void => {
  const drift = Math.floor(c.age * 0.7);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    if (noise(c.k, (x + drift) & 7, y) < c.env * cover) c.put(x, y, noise(c.k, x + 8, y) > 0.5 ? hi : lo);
  }
};

const pit = (c: Ctx): void => {
  const r = Math.max(1.8, c.env * 4.6);
  for (let y = 0; y < CELL; y++) for (let x = 0; x < CELL; x++) {
    const d = Math.hypot(x - 3.5, y - 3.5);
    if (d < r) c.put(x, y, d > r - 1 ? C("n") : BLACK);
  }
  for (let j = 0; j < 4; j++) {
    const x = 2 + Math.floor(noise(c.k, 210 + j) * 4), y = 1 + ((Math.floor(c.age * 2) + j * 2) % 6);
    if (Math.hypot(x - 3.5, y - 3.5) < r - 0.5) c.put(x, y, j % 2 ? C("s") : STONE_HI);
  }
};

const shards = (c: Ctx): void => {
  for (let j = 0; j < 6; j++) {
    const ang = noise(c.k, 220 + j) * Math.PI * 2, r = 0.5 + c.age * 0.6;
    const x = Math.round(3.5 + Math.cos(ang) * r), y = Math.round(3.5 + Math.sin(ang) * r);
    const col = j % 3 === 0 ? BROWN_LT : j % 3 === 1 ? BROWN : BROWN_DK;
    c.put(x, y, col);
    if (j % 2 === 0) c.put(x + 1, y, shade(col, 0.8));
  }
  c.put(3, 3, BROWN_LT); c.put(4, 4, BROWN);
};

const shimmer = (c: Ctx): void => {
  const tickI = Math.floor(c.age);
  const cx = 1 + Math.floor(noise(c.k, 230, tickI) * 6), cy = 1 + Math.floor(noise(c.k, 231, tickI) * 6);
  c.put(cx, cy, WHITE); c.put(cx + 1, cy, ICE_LT); c.put(cx - 1, cy, ICE_LT); c.put(cx, cy + 1, ICE_LT); c.put(cx, cy - 1, ICE_LT);
  for (let j = 0; j < 2; j++) {
    if (noise(c.k, 240 + j, tickI) < c.env) c.put(Math.floor(noise(c.k, 250 + j, tickI) * CELL), Math.floor(noise(c.k, 260 + j, tickI) * CELL), ICE_LT);
  }
};

const flare = (c: Ctx): void => {
  c.fb.fill(c.p, GOLD, 0.15 + 0.6 * c.env);
  for (let i = 1; i < 7; i++) { c.put(i, 3, WHITE); c.put(i, 4, WHITE); c.put(3, i, WHITE); c.put(4, i, WHITE); }
};

/** Paints one style for a cell. */
function paint(style: Style, c: Ctx, from: TerrainFxEvent["from"]): void {
  switch (style) {
    case "fire": return flames(c, RED, ORANGE, YELLOW);
    case "brazier": return flames(c, ORANGE, SOFT_ORANGE, GOLD);
    case "lava": return seep(c, RED, ORANGE, GOLD, 0.7);
    case "ice": return crystals(c);
    case "shallow": return ripple(c, WHITE, WATER_LT, WATER);
    case "deep": return ripple(c, ICE_LT, WATER, WATER_DK);
    case "mud": return seep(c, BROWN_DK, C("r"), BROWN, 0.3);
    case "rubble": return rubble(c);
    case "stone": return stone(c);
    case "door-open": return door(c, false);
    case "door-closed": return door(c, true);
    case "web": return web(c);
    case "growth": return growth(c);
    case "fog": return vapour(c, C("S"), mix(C("S"), WHITE, 0.5), 0.8);
    case "pit": return pit(c);
    case "shards": return shards(c);
    case "darkness": return vapour(c, C("k"), C("b"), 1.1);
    case "flare": return flare(c);
    case "acid": {
      seep(c, GREEN_DK, GREEN, GREEN_LT, 0.9);
      return;
    }
    case "grease": {
      seep(c, mix(YELLOW, BROWN_DK, 0.4), YELLOW, GOLD, 0.2);
      if (c.env > 0.5) { c.put(1, 1, WHITE); c.put(2, 1, WHITE); c.put(1, 2, WHITE); }
      return;
    }
    case "burn": {
      if (c.t < 0.4) return seep(c, BLACK, STONE_DARK, RED, 0.6);
      return flames(c, RED, ORANGE, YELLOW);
    }
    case "shimmer": {
      // Reverting to floor: the previous hazard fades out under a neutral shimmer.
      if (from !== "mixed" && from !== "floor") {
        const prev = KIND_STYLE[from];
        if (prev !== "shimmer") paint(prev, { ...c, env: c.env * (1 - smooth(c.t)) }, "floor");
      }
      return shimmer(c);
    }
  }
}

/**
 * Terrain transformation: a styled front spreads from the centroid of `ev.cells` outward over TERRAIN_TICKS ticks.
 * Pre: `ev.cells` may be empty (then every frame is empty). Post: frames paint only cells of `ev.cells`; deterministic in
 * (ev, tick); the last tick is empty. Throws: never.
 */
export function terrainEffect(ev: TerrainFxEvent): Effect {
  const n = ev.cells.length;
  const cx = n ? ev.cells.reduce((s, p) => s + p.x, 0) / n : 0;
  const cy = n ? ev.cells.reduce((s, p) => s + p.y, 0) / n : 0;
  const maxD = ev.cells.reduce((m, p) => Math.max(m, Math.hypot(p.x - cx, p.y - cy)), 0);
  const style = styleFor(ev.to, ev.cause);
  return {
    id: `terrain:${ev.to}:${ev.cause}`,
    ticks: TERRAIN_TICKS,
    frame(tick: number): FxFrame {
      const fb = new FrameBuilder();
      for (const p of ev.cells) {
        const dn = maxD > 0 ? Math.hypot(p.x - cx, p.y - cy) / maxD : 0;
        const start = Math.min(FRONT_SPAN, dn * (FRONT_SPAN - 0.6) + noise(ev.seed, p.x, p.y) * 0.6);
        const age = tick - start;
        if (age <= 0 || age >= CELL_LIFE) continue;
        const env = clamp01(Math.min(age / 1.5, (CELL_LIFE - age) / 2));
        const alpha = clamp01(0.5 + 0.5 * env);
        paint(style, {
          fb, p, k: hash2(ev.seed, p.x, p.y), age, t: age / CELL_LIFE, env,
          put: (x, y, col) => fb.dot(p, x, y, col, alpha),
        }, ev.from);
      }
      return fb.build();
    },
  };
}

// ------------------------------------------------------------------ light

const LIGHT_TICKS = 8;
const LIGHT_REACH_CELLS = 4;
const WARM = { dark: ORANGE, core: GOLD } as const;
const LIGHT_PAL: Readonly<Record<LightKind, { dark: Rgb; core: Rgb }>> = {
  candle: WARM, torch: WARM, lantern: WARM, campfire: WARM, brazier: WARM,
  "light-spell": { dark: GOLD, core: WHITE },
  bioluminescence: { dark: C("B"), core: WATER_LT },
  "lava-glow": { dark: RED, core: ORANGE },
  daylight: { dark: C("w"), core: WHITE },
};

/**
 * Light switching on (a bloom ring expanding from `pos`) or off (the glow collapsing inward, a smoke wisp rising).
 * Pre: none. Post: deterministic; cells painted lie within LIGHT_REACH_CELLS of `ev.pos`; a `wash` is set mid-effect. Throws: never.
 */
export function lightEffect(ev: LightFxEvent): Effect {
  const pal = LIGHT_PAL[ev.lightKind];
  const seed = hashString(ev.lightKind) ^ hash2(ev.pos.x, ev.pos.y, ev.on ? 1 : 0);
  const reach = LIGHT_REACH_CELLS * CELL - 2;
  return {
    id: `light:${ev.lightKind}:${ev.on ? "on" : "off"}`,
    ticks: LIGHT_TICKS,
    frame(tick: number): FxFrame {
      const fb = new FrameBuilder();
      const t = (tick + 0.5) / LIGHT_TICKS;
      const r = (ev.on ? smooth(t) : 1 - smooth(t)) * reach;
      const amp = ev.on ? 1 - 0.85 * smooth((t - 0.5) / 0.5) : 1 - 0.7 * t;
      const ox = ev.pos.x * CELL + 3.5, oy = ev.pos.y * CELL + 3.5;
      for (let cy = ev.pos.y - LIGHT_REACH_CELLS; cy <= ev.pos.y + LIGHT_REACH_CELLS; cy++) {
        for (let cx = ev.pos.x - LIGHT_REACH_CELLS; cx <= ev.pos.x + LIGHT_REACH_CELLS; cx++) {
          for (let py = 0; py < CELL; py++) for (let px = 0; px < CELL; px++) {
            const wx = cx * CELL + px, wy = cy * CELL + py;
            const d = Math.hypot(wx - ox, wy - oy);
            const delta = Math.abs(d - r);
            const core = ev.on && t < 0.5 && d < 3;
            if (delta >= 2.4 && !core) continue;
            const inten = core ? 1 : 1 - delta / 2.4;
            if (!core && inten * amp <= 0.3 + 0.35 * noise(seed, wx, wy)) continue;
            fb.dot({ x: cx, y: cy }, px, py, mix(pal.dark, pal.core, inten), 0.85);
          }
        }
      }
      const bell = Math.sin(Math.PI * t);
      if (ev.on) fb.setWash(pal.core, 0.16 * bell);
      else {
        fb.setWash(BLACK, 0.14 * bell);
        for (let j = 0; j < 6; j++) {
          const age = tick - j * 0.8;
          if (age < 0 || age > 6) continue;
          const wx = Math.floor(ox + Math.sin(tick * 0.7 + j * 0.9) * 1.5);
          const wy = Math.floor(oy - 1 - age * 1.8);
          const cx = Math.floor(wx / CELL), cy = Math.floor(wy / CELL);
          fb.dot({ x: cx, y: cy }, wx - cx * CELL, wy - cy * CELL, age > 4 ? C("S") : STONE_MID, 0.8);
        }
      }
      return fb.build();
    },
  };
}

// ------------------------------------------------------------------ weather

const WEATHER_TICKS = 16;
const WEATHER_WASH: Readonly<Record<Weather, { color: Rgb; alpha: number }>> = {
  rain: { color: 0x2a3550, alpha: 0.3 },
  storm: { color: 0x1c2238, alpha: 0.4 },
  snow: { color: 0xdfe9f2, alpha: 0.22 },
  fog: { color: 0x8a929c, alpha: 0.36 },
  wind: { color: 0xc9d3c0, alpha: 0.14 },
  clear: { color: GOLD, alpha: 0.3 },
};
/** Lightning flashes of a storm onset: tick -> wash alpha. */
const STORM_FLASHES: Readonly<Record<number, number>> = { 4: 0.55, 5: 0.3, 10: 0.5, 11: 0.25 };
const FLASH_COLOR: Rgb = 0xcfd8ff;

/**
 * Weather change `from` -> `to`: a viewport `wash` only (no per-cell overlays).
 * Pre: none. Post: deterministic; cells map always empty; alpha near 0 at the last tick. Throws: never.
 */
export function weatherEffect(ev: WeatherFxEvent): Effect {
  const seed = hashString(`${ev.from}->${ev.to}`);
  const target = WEATHER_WASH[ev.to];
  return {
    id: `weather:${ev.from}->${ev.to}`,
    ticks: WEATHER_TICKS,
    frame(tick: number): FxFrame {
      const fb = new FrameBuilder();
      const t = (tick + 0.5) / WEATHER_TICKS;
      let env = Math.sin(Math.PI * t);
      switch (ev.to) {
        case "rain": case "storm": env *= 0.8 + 0.2 * noise(seed, tick); break; // drops pelting: flickering density
        case "snow": env = smooth(Math.min(1, t / 0.7)) * (1 - smooth((t - 0.8) / 0.2)); break; // flakes thickening
        case "fog": env *= 0.8 + 0.2 * Math.sin(tick * 0.6); break; // rolling banks
        case "wind": env *= 0.5 + 0.5 * Math.sin(tick * 1.3) ** 2; break; // gusts
        case "clear": env = env * env; break; // the glint sweeps over
      }
      fb.setWash(target.color, target.alpha * env);
      if (ev.to === "storm") {
        const flash = STORM_FLASHES[tick];
        if (flash !== undefined) fb.setWash(FLASH_COLOR, flash);
      }
      return fb.build();
    },
  };
}

// ------------------------------------------------------------------ ambient

const AMBIENT_TICKS = 20;
const AMBIENT_TINT: Readonly<Record<Brightness, { color: Rgb; alpha: number }>> = {
  dark: { color: 0x080a1c, alpha: 0.55 }, // blue-black
  dim: { color: 0xc8691e, alpha: 0.3 }, // amber dusk
  bright: { color: 0xffd27a, alpha: 0.34 }, // warm gold dawn
};

/**
 * Ambient brightness shift `from` -> `to`: a wash cross-fade tinted by the destination (blue-black, amber, gold), no cells.
 * Pre: none. Post: deterministic; alpha near 0 at the last tick. Throws: never.
 */
export function ambientShiftEffect(ev: AmbientFxEvent): Effect {
  const tint = AMBIENT_TINT[ev.to];
  return {
    id: `ambient:${ev.from}->${ev.to}`,
    ticks: AMBIENT_TICKS,
    frame(tick: number): FxFrame {
      const fb = new FrameBuilder();
      const t = (tick + 0.5) / AMBIENT_TICKS;
      // dawn flares early then clears; dusk and dark build to a later peak.
      const env = ev.to === "bright" ? Math.min(t / 0.3, (1 - t) / 0.7) : ev.to === "dark" ? Math.min(t / 0.6, (1 - t) / 0.4) : Math.sin(Math.PI * t);
      fb.setWash(tint.color, tint.alpha * clamp01(env));
      return fb.build();
    },
  };
}
