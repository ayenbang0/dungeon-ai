/**
 * Battlefield environment: terrain, light, vision, cover, weather, pathing, and seeded arena generation.
 * Pure and serializable (plain JSON). One job: answer "what is where, who can see what, what does it cost to get there".
 * Distances use the PHB grid rule: 1 cell = 5 ft, diagonals count 5 ft (Chebyshev).
 */
import type { Rng } from "./rng.js";

export interface Pos { x: number; y: number }
export const FEET_PER_CELL = 5;
export const posKey = (p: Pos): string => `${p.x},${p.y}`;
export const samePos = (a: Pos, b: Pos): boolean => a.x === b.x && a.y === b.y;
/** Chebyshev distance in feet. */
export const distanceFeet = (a: Pos, b: Pos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * FEET_PER_CELL;

// ---------------------------------------------------------------- terrain

export const TERRAIN_KINDS = [
  "floor", "wall", "pillar", "boulder", "tree", "statue", "door-closed", "door-open", "rubble", "mud", "shallow-water", "deep-water",
  "pit", "lava", "fire", "fog", "foliage", "ice", "furniture", "brazier", "web",
] as const;
export type TerrainKind = (typeof TERRAIN_KINDS)[number];

export type CoverLevel = "none" | "half" | "three-quarters" | "total";
export type Obscurement = "none" | "light" | "heavy";
export const COVER_RANK: Record<CoverLevel, number> = { none: 0, half: 1, "three-quarters": 2, total: 3 };
export const COVER_AC: Record<CoverLevel, number> = { none: 0, half: 2, "three-quarters": 5, total: 0 };

/** Something that happens to a creature that enters (or is dropped into) a cell. */
export interface EnterEffect {
  damage?: { dice: string; type: string };
  /** Fall depth in feet: 1d6 bludgeoning per 10 ft and prone. */
  fallFeet?: number;
  condition?: { name: "prone" | "restrained"; save?: { ability: "str" | "dex"; dc: number } };
}

export interface TerrainProps {
  label: string;
  /** Creatures can stand here. */
  passable: boolean;
  /** Movement cost multiplier for walkers. */
  moveCost: 1 | 2;
  /** Blocks line of sight and light. */
  opaque: boolean;
  /** Cover granted to a creature standing in or behind this cell. */
  cover: CoverLevel;
  obscurement: Obscurement;
  onEnter?: EnterEffect;
  /** Deep water: walkers without a swim speed pay double. */
  swim?: boolean;
  /** Light this terrain gives off. */
  emits?: LightKind;
}

export const TERRAIN: Record<TerrainKind, TerrainProps> = {
  floor: { label: "floor", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "none" },
  wall: { label: "wall", passable: false, moveCost: 1, opaque: true, cover: "total", obscurement: "none" },
  pillar: { label: "pillar", passable: false, moveCost: 1, opaque: true, cover: "total", obscurement: "none" },
  boulder: { label: "boulder", passable: false, moveCost: 1, opaque: true, cover: "three-quarters", obscurement: "none" },
  tree: { label: "tree", passable: false, moveCost: 1, opaque: false, cover: "three-quarters", obscurement: "none" },
  statue: { label: "statue", passable: false, moveCost: 1, opaque: false, cover: "three-quarters", obscurement: "none" },
  "door-closed": { label: "closed door", passable: true, moveCost: 2, opaque: true, cover: "total", obscurement: "none" },
  "door-open": { label: "open door", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "none" },
  rubble: { label: "rubble (difficult)", passable: true, moveCost: 2, opaque: false, cover: "none", obscurement: "none" },
  mud: { label: "mud (difficult)", passable: true, moveCost: 2, opaque: false, cover: "none", obscurement: "none" },
  "shallow-water": { label: "shallow water (difficult)", passable: true, moveCost: 2, opaque: false, cover: "none", obscurement: "none" },
  "deep-water": { label: "deep water (swim)", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "none", swim: true },
  pit: { label: "pit", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "none", onEnter: { fallFeet: 20 } },
  lava: { label: "lava", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "light", onEnter: { damage: { dice: "10d10", type: "fire" } }, emits: "lava-glow" },
  fire: { label: "flames", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "light", onEnter: { damage: { dice: "1d10", type: "fire" } }, emits: "campfire" },
  fog: { label: "fog (heavily obscured)", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "heavy" },
  foliage: { label: "thick foliage (difficult)", passable: true, moveCost: 2, opaque: false, cover: "half", obscurement: "light" },
  ice: { label: "ice (slippery)", passable: true, moveCost: 1, opaque: false, cover: "none", obscurement: "none", onEnter: { condition: { name: "prone", save: { ability: "dex", dc: 10 } } } },
  furniture: { label: "furniture (difficult)", passable: true, moveCost: 2, opaque: false, cover: "half", obscurement: "none" },
  brazier: { label: "brazier", passable: false, moveCost: 1, opaque: false, cover: "half", obscurement: "none", emits: "brazier" },
  web: { label: "webbing (difficult)", passable: true, moveCost: 2, opaque: false, cover: "none", obscurement: "light", onEnter: { condition: { name: "restrained", save: { ability: "dex", dc: 12 } } } },
};

// ---------------------------------------------------------------- light

export type Brightness = "bright" | "dim" | "dark";
const BRIGHT_RANK: Record<Brightness, number> = { dark: 0, dim: 1, bright: 2 };

export const LIGHT_KINDS = ["candle", "torch", "lantern", "campfire", "brazier", "lava-glow", "bioluminescence", "light-spell", "daylight"] as const;
export type LightKind = (typeof LIGHT_KINDS)[number];

/** Radii in feet: bright light out to `brightFeet`, dim light out to `dimFeet` (total, as printed in the PHB/DMG). */
export const LIGHT_RADII: Record<LightKind, { brightFeet: number; dimFeet: number }> = {
  candle: { brightFeet: 5, dimFeet: 10 },
  torch: { brightFeet: 20, dimFeet: 40 },
  lantern: { brightFeet: 30, dimFeet: 60 },
  campfire: { brightFeet: 20, dimFeet: 40 },
  brazier: { brightFeet: 20, dimFeet: 40 },
  "lava-glow": { brightFeet: 10, dimFeet: 20 },
  bioluminescence: { brightFeet: 5, dimFeet: 15 },
  "light-spell": { brightFeet: 20, dimFeet: 40 },
  daylight: { brightFeet: 60, dimFeet: 120 },
};

export interface LightSource {
  id: string;
  pos: Pos;
  brightFeet: number;
  dimFeet: number;
  /** Magical darkness (e.g. the Darkness spell): the area is dark and darkvision cannot see into it. */
  magicalDarkness?: boolean;
}

export const WEATHERS = ["clear", "rain", "fog", "snow", "wind", "storm"] as const;
export type Weather = (typeof WEATHERS)[number];
export const THEMES = ["dungeon", "cave", "forest", "tavern", "street", "open"] as const;
export type Theme = (typeof THEMES)[number];

export interface Environment {
  width: number;
  height: number;
  /** Row-major, length width*height. */
  cells: TerrainKind[];
  theme: Theme;
  /** Light everywhere before any source is considered (day: bright, moonlit: dim, underground: dark). */
  ambient: Brightness;
  weather: Weather;
  /** Placed light sources (wall torches, spell lights...). Carried lights are supplied at query time. */
  lights: LightSource[];
  /** Incremented on every mutation so callers can cache derived data. */
  revision: number;
}

export function inBounds(env: Environment, p: Pos): boolean { return p.x >= 0 && p.y >= 0 && p.x < env.width && p.y < env.height; }

/** Terrain at p. Throws RangeError out of bounds. */
export function terrainAt(env: Environment, p: Pos): TerrainKind {
  if (!inBounds(env, p)) throw new RangeError(`cell ${posKey(p)} outside ${env.width}x${env.height}`);
  return env.cells[p.y * env.width + p.x] as TerrainKind;
}
export const propsAt = (env: Environment, p: Pos): TerrainProps => TERRAIN[terrainAt(env, p)];

export function setTerrain(env: Environment, p: Pos, kind: TerrainKind): void {
  if (!inBounds(env, p)) throw new RangeError(`cell ${posKey(p)} outside arena`);
  env.cells[p.y * env.width + p.x] = kind;
  env.revision += 1;
}

/** Paints terrain on every in-bounds cell within `radiusFeet` (Chebyshev) of `center`; walls are never overwritten. Returns painted count. */
export function paintArea(env: Environment, center: Pos, radiusFeet: number, kind: TerrainKind): number {
  const r = Math.floor(radiusFeet / FEET_PER_CELL);
  let n = 0;
  for (let y = center.y - r; y <= center.y + r; y++) for (let x = center.x - r; x <= center.x + r; x++) {
    const p = { x, y };
    if (!inBounds(env, p) || terrainAt(env, p) === "wall") continue;
    setTerrain(env, p, kind);
    n++;
  }
  return n;
}

export function addLight(env: Environment, light: LightSource): void {
  if (env.lights.some((l) => l.id === light.id)) throw new Error(`light ${light.id} already exists`);
  env.lights.push(light);
  env.revision += 1;
}
export function removeLight(env: Environment, id: string): void { env.lights = env.lights.filter((l) => l.id !== id); env.revision += 1; }

/** Makes a LightSource from a catalogue kind. */
export function lightOf(kind: LightKind, id: string, pos: Pos): LightSource { return { id, pos, ...LIGHT_RADII[kind] }; }

/** Cells strictly between a and b along a Bresenham line (endpoints excluded). */
export function lineBetween(a: Pos, b: Pos): Pos[] {
  const out: Pos[] = [];
  let x = a.x, y = a.y;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  const sx = a.x < b.x ? 1 : -1, sy = a.y < b.y ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (x === b.x && y === b.y) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === b.x && y === b.y) break;
    out.push({ x, y });
  }
  return out;
}

const clearOfOpaque = (env: Environment, line: readonly Pos[]): boolean => line.every((p) => inBounds(env, p) && !propsAt(env, p).opaque);

/** Per-grid opaque / heavy-obscurement flags, rebuilt when the environment mutates (so line walks need no allocation or props lookup). */
interface CellFlags { revision: number; cells: readonly TerrainKind[]; opaque: Uint8Array; heavy: Uint8Array; anyHeavy: boolean }
const FLAGS = new WeakMap<Environment, CellFlags>();

function flagsOf(env: Environment): CellFlags {
  const hit = FLAGS.get(env);
  if (hit && hit.revision === env.revision && hit.cells === env.cells) return hit;
  const opaque = new Uint8Array(env.cells.length);
  const heavy = new Uint8Array(env.cells.length);
  let anyHeavy = false;
  for (let i = 0; i < env.cells.length; i++) {
    const t = TERRAIN[env.cells[i] as TerrainKind];
    if (t.opaque) opaque[i] = 1;
    if (t.obscurement === "heavy") { heavy[i] = 1; anyHeavy = true; }
  }
  const f = { revision: env.revision, cells: env.cells, opaque, heavy, anyHeavy };
  FLAGS.set(env, f);
  return f;
}

const LINE_BLOCKED = 1;
const LINE_HEAVY = 2;

/** Walks the cells strictly between (ax,ay) and (bx,by) (same Bresenham as `lineBetween`) and reports LINE_BLOCKED / LINE_HEAVY flags. Pre: endpoints in bounds. */
function walkLine(f: CellFlags, w: number, ax: number, ay: number, bx: number, by: number, wantHeavy: boolean): number {
  let x = ax, y = ay, out = 0;
  const dx = Math.abs(bx - ax), dy = Math.abs(by - ay);
  const sx = ax < bx ? 1 : -1, sy = ay < by ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    if (x === bx && y === by) break;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
    if (x === bx && y === by) break;
    const i = y * w + x;
    if (f.opaque[i]) { out |= LINE_BLOCKED; if (!wantHeavy) return out; }
    if (wantHeavy && f.heavy[i]) out |= LINE_HEAVY;
  }
  return out;
}

/** Permissive line of sight: clear if either direction's line passes no opaque cell. Adjacent and identical cells are always clear. */
export function hasLineOfSight(env: Environment, a: Pos, b: Pos): boolean {
  if (!inBounds(env, a) || !inBounds(env, b)) return clearOfOpaque(env, lineBetween(a, b)) || clearOfOpaque(env, lineBetween(b, a));
  const f = flagsOf(env);
  return !(walkLine(f, env.width, a.x, a.y, b.x, b.y, false) & LINE_BLOCKED) || !(walkLine(f, env.width, b.x, b.y, a.x, a.y, false) & LINE_BLOCKED);
}

// ---------------------------------------------------------------- light field

export interface LightField {
  readonly width: number;
  readonly level: readonly Brightness[];
  readonly magicalDark: readonly boolean[];
}

export const lightAt = (f: LightField, p: Pos): Brightness => f.level[p.y * f.width + p.x] as Brightness;
export const magicalDarkAt = (f: LightField, p: Pos): boolean => f.magicalDark[p.y * f.width + p.x] as boolean;

/** All light sources active in the environment: placed lights plus terrain emitters plus `carried`. */
export function allLights(env: Environment, carried: readonly LightSource[]): LightSource[] {
  const out: LightSource[] = [...env.lights, ...carried];
  for (let i = 0; i < env.cells.length; i++) {
    const e = TERRAIN[env.cells[i] as TerrainKind].emits;
    if (e) out.push(lightOf(e, `terrain@${i}`, { x: i % env.width, y: Math.floor(i / env.width) }));
  }
  return out;
}

/**
 * Brightness of every cell. Ambient light, then each source illuminates cells within its radii that it has line of sight to.
 * Magical darkness overrides everything inside its radius. Pre: sources inside the grid.
 */
export function computeLightField(env: Environment, carried: readonly LightSource[]): LightField {
  const lights = allLights(env, carried);
  const level: Brightness[] = new Array<Brightness>(env.cells.length).fill(env.ambient);
  const magicalDark: boolean[] = new Array<boolean>(env.cells.length).fill(false);
  for (const l of lights) {
    const reach = Math.floor((l.magicalDarkness ? l.brightFeet : l.dimFeet) / FEET_PER_CELL);
    for (let y = Math.max(0, l.pos.y - reach); y <= Math.min(env.height - 1, l.pos.y + reach); y++) for (let x = Math.max(0, l.pos.x - reach); x <= Math.min(env.width - 1, l.pos.x + reach); x++) {
      const p = { x, y };
      const d = distanceFeet(l.pos, p);
      const i = y * env.width + x;
      if (l.magicalDarkness) { if (d <= l.brightFeet) { level[i] = "dark"; magicalDark[i] = true; } continue; }
      if (d > l.dimFeet || !hasLineOfSight(env, l.pos, p)) continue;
      const b: Brightness = d <= l.brightFeet ? "bright" : "dim";
      if (!magicalDark[i] && BRIGHT_RANK[b] > BRIGHT_RANK[level[i] as Brightness]) level[i] = b;
    }
  }
  return { width: env.width, level, magicalDark };
}

// ---------------------------------------------------------------- vision

export interface Senses { darkvision: number; blindsight: number; truesight: number; tremorsense: number; /** Devil's Sight: see normally in darkness, magical or not (PHB p.110). */ devilsSight?: number }
export const NO_SENSES: Senses = { darkvision: 0, blindsight: 0, truesight: 0, tremorsense: 0 };

/** Parses lists like ["darkvision 60 ft.", "blindsight 30 ft. (blind beyond this radius)"] and free text containing "Darkvision". */
export function parseSenses(texts: readonly string[]): Senses {
  const s = { ...NO_SENSES };
  for (const t of texts) for (const m of t.toLowerCase().matchAll(/(superior darkvision|darkvision|blindsight|truesight|tremorsense)[^0-9]{0,12}?(\d+)/g)) {
    const key = (m[1] === "superior darkvision" ? "darkvision" : m[1]) as "darkvision" | "blindsight" | "truesight" | "tremorsense";
    s[key] = Math.max(s[key], Number(m[2]));
  }
  return s;
}

export interface Viewer { pos: Pos; senses: Senses; blinded: boolean; seesInvisible: boolean }
export interface Viewee { pos: Pos; invisible: boolean; flying: boolean }

export type Sight = "clear" | "lightly-obscured" | "unseen";
export interface SightResult { sight: Sight; /** Non-visual sense that perceived the target, if any. */ via?: "blindsight" | "truesight" | "tremorsense"; /** Why it is not clear. */ reason?: string }

/** Distance beyond which weather hides targets (heavily obscured), or Infinity. */
export function weatherSightLimit(w: Weather): number { return w === "fog" ? 30 : w === "storm" ? 120 : w === "snow" ? 120 : Infinity; }
/** Weather that imposes disadvantage on ranged weapon attacks. */
export const weatherHindersRanged = (w: Weather): boolean => w === "wind" || w === "storm";

const worst = (a: Sight, b: Sight): Sight => (a === "unseen" || b === "unseen" ? "unseen" : a === "lightly-obscured" || b === "lightly-obscured" ? "lightly-obscured" : "clear");

/**
 * Can `viewer` perceive `target`? Applies line of sight, heavy/light obscurement (fog, foliage, smoke), light level at the target,
 * darkvision/blindsight/truesight/tremorsense, invisibility, blindness and weather. Never throws for in-bounds positions.
 */
export function perceives(env: Environment, field: LightField, v: Viewer, t: Viewee): SightResult {
  const dist = distanceFeet(v.pos, t.pos);
  const los = hasLineOfSight(env, v.pos, t.pos);
  if (dist === 0) return { sight: "clear" };
  if (v.senses.tremorsense >= dist && !t.flying) return { sight: "clear", via: "tremorsense" };
  if (!los) return { sight: "unseen", reason: "no line of sight" };
  if (v.senses.blindsight >= dist) return { sight: "clear", via: "blindsight" };
  const between = lineBetween(v.pos, t.pos);
  const fogged = [...between, t.pos].some((p) => propsAt(env, p).obscurement === "heavy");
  if (fogged) return { sight: "unseen", reason: "heavily obscured" };
  if (v.senses.truesight >= dist) return { sight: "clear", via: "truesight" };
  if (v.blinded) return { sight: "unseen", reason: "blinded" };
  if (t.invisible && !v.seesInvisible) return { sight: "unseen", reason: "invisible" };
  if (dist > weatherSightLimit(env.weather)) return { sight: "unseen", reason: `${env.weather} limits sight` };
  let sight: Sight = "clear";
  let reason: string | undefined;
  const light = lightAt(field, t.pos);
  const dv = v.senses.darkvision >= dist && !magicalDarkAt(field, t.pos);
  if (light === "dark" && (v.senses.devilsSight ?? 0) >= dist) { /* Devil's Sight: darkness, magical or not, is no obstacle */ }
  else if (light === "dim" && !dv) { sight = "lightly-obscured"; reason = "dim light"; }
  else if (light === "dark") {
    if (dv) { sight = "lightly-obscured"; reason = "darkness (darkvision)"; } else return { sight: "unseen", reason: "darkness" };
  }
  if ([...between, t.pos].some((p) => propsAt(env, p).obscurement === "light")) { sight = worst(sight, "lightly-obscured"); reason ??= "light obscurement"; }
  if (env.weather === "rain" || env.weather === "snow") { sight = worst(sight, "lightly-obscured"); reason ??= env.weather; }
  return { sight, via: undefined, reason };
}

/**
 * Cover that creatures/terrain between `from` and `to` give the target. Terrain in the target's own cell also counts (a creature
 * standing behind a boulder cell is modelled by the cell). Intermediate creatures give half cover. Total cover when no clear line exists.
 */
export function coverBetween(env: Environment, from: Pos, to: Pos, creatures: readonly Pos[]): CoverLevel {
  if (!hasLineOfSight(env, from, to)) return "total";
  const measure = (line: readonly Pos[]): CoverLevel => {
    let best: CoverLevel = "none";
    const bump = (c: CoverLevel): void => { if (COVER_RANK[c] > COVER_RANK[best]) best = c; };
    for (const p of line) {
      if (!inBounds(env, p)) continue;
      const c = propsAt(env, p).cover;
      if (c !== "total") bump(c);
      if (creatures.some((q) => samePos(q, p))) bump("half");
    }
    const own = propsAt(env, to).cover;
    if (own !== "total") bump(own);
    return best;
  };
  const a = measure(lineBetween(from, to));
  const b = measure(lineBetween(to, from));
  return COVER_RANK[a] <= COVER_RANK[b] ? a : b;
}

/**
 * Farthest a fog-of-war scan looks (cells): underground and in the dark 24 (120 ft, a torch never reaches that far anyway), at dusk
 * 40 and in open daylight 64 (320 ft: the horizon of a 128-cell map). Keeps big open maps affordable.
 */
export const scanCells = (env: Environment): number => (env.ambient === "bright" ? 64 : env.ambient === "dim" ? 40 : 24);

/**
 * Fog-of-war scan as a row-major mask (1 = in sight) of the whole grid; the same rules as `perceives(...).sight !== "unseen"` for a
 * visible, non-flying target, evaluated without allocating. Pre: viewers inside the grid. Post: length width*height.
 */
export function visibleMask(env: Environment, field: LightField, observers: readonly Viewer[]): Uint8Array {
  const w = env.width;
  const mask = new Uint8Array(w * env.height);
  const reach = scanCells(env);
  const f = flagsOf(env);
  const limitFeet = weatherSightLimit(env.weather);
  for (const v of observers) {
    const { tremorsense, blindsight, truesight, darkvision } = v.senses;
    const devils = v.senses.devilsSight ?? 0;
    const y0 = Math.max(0, v.pos.y - reach), y1 = Math.min(env.height - 1, v.pos.y + reach);
    const x0 = Math.max(0, v.pos.x - reach), x1 = Math.min(w - 1, v.pos.x + reach);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * w + x;
      if (mask[i]) continue;
      const dist = Math.max(Math.abs(x - v.pos.x), Math.abs(y - v.pos.y)) * FEET_PER_CELL;
      if (dist === 0 || tremorsense >= dist) { mask[i] = 1; continue; }
      const level = field.level[i];
      const darkBlock = level === "dark" && !(devils >= dist) && !(darkvision >= dist && !field.magicalDark[i]);
      const byLight = !v.blinded && dist <= limitFeet && !darkBlock;
      const byBlind = blindsight >= dist;
      if (!byBlind && truesight < dist && !byLight) continue;
      const fwd = walkLine(f, w, v.pos.x, v.pos.y, x, y, f.anyHeavy);
      if ((fwd & LINE_BLOCKED) && (walkLine(f, w, x, y, v.pos.x, v.pos.y, false) & LINE_BLOCKED)) continue;
      if (byBlind) { mask[i] = 1; continue; }
      if (f.anyHeavy && ((fwd & LINE_HEAVY) || f.heavy[i])) continue;
      mask[i] = 1;
    }
  }
  return mask;
}

/** The "x,y" keys of a `visibleMask` as a read-only set that parses keys on demand instead of allocating one string per cell. */
export class MaskedCells implements ReadonlySet<string> {
  private count = -1;
  constructor(private readonly width: number, private readonly mask: Uint8Array) {}

  private index(key: string): number {
    const c = key.indexOf(",");
    if (c < 0) return -1;
    const x = Number(key.slice(0, c)), y = Number(key.slice(c + 1));
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x >= this.width) return -1;
    return y * this.width + x;
  }

  /** Number of cells in sight. */
  get size(): number {
    if (this.count < 0) { let n = 0; for (let i = 0; i < this.mask.length; i++) n += this.mask[i] as number; this.count = n; }
    return this.count;
  }
  has(key: string): boolean { return this.mask[this.index(key)] === 1; }
  /** Every key as a plain Set (allocates one string per cell: only for callers that must iterate). */
  toSet(): Set<string> {
    const out = new Set<string>();
    for (let i = 0; i < this.mask.length; i++) if (this.mask[i]) out.add(`${i % this.width},${Math.floor(i / this.width)}`);
    return out;
  }
  keys(): SetIterator<string> { return this.toSet().keys(); }
  values(): SetIterator<string> { return this.toSet().values(); }
  entries(): SetIterator<[string, string]> { return this.toSet().entries(); }
  [Symbol.iterator](): SetIterator<string> { return this.toSet().values(); }
  forEach(cb: (value: string, key: string, set: ReadonlySet<string>) => void, thisArg?: unknown): void { for (const k of this.toSet()) cb.call(thisArg, k, k, this); }
}

/** Cells in `observers`' sight (clear or lightly obscured) within `scanCells`; used for fog of war. */
export function visibleCells(env: Environment, field: LightField, observers: readonly Viewer[]): Set<string> {
  return new MaskedCells(env.width, visibleMask(env, field, observers)).toSet();
}

// ---------------------------------------------------------------- pathing

export interface PathOptions {
  /** Flyers ignore terrain costs, pits, lava and fire. */
  flying: boolean;
  /** Has a swim speed (deep water costs the normal rate). */
  swims: boolean;
  /** Cells of creatures that block movement (hostile or unconscious-of-no-matter). */
  blocked: readonly Pos[];
  /** Cells of friendly creatures: can be passed through but not stopped on. */
  allies: readonly Pos[];
  /** Skip cells that deal damage or drop the mover (lava, fire, pit). The destination itself is exempt. */
  avoidHazards: boolean;
  /** Stop exploring beyond this many feet. */
  maxFeet: number;
  /** Nonmagical difficult terrain costs no extra movement (Land's Stride). */
  ignoreDifficult?: boolean;
}

export interface PathResult { cells: Pos[]; feet: number }

const isHazard = (t: TerrainProps): boolean => Boolean(t.onEnter?.damage || t.onEnter?.fallFeet);

/** Feet it costs to enter a cell. */
export function enterFeet(env: Environment, p: Pos, o: Pick<PathOptions, "flying" | "swims" | "ignoreDifficult">): number { return enterUnits(propsAt(env, p), o as PathOptions) * FEET_PER_CELL; }

function enterUnits(t: TerrainProps, o: PathOptions): number {
  if (o.flying) return 1;
  if (t.swim) return o.swims ? 1 : 2;
  // Land's Stride: difficult ground costs nothing extra; a closed door's cost is opening it, not difficult terrain.
  if (o.ignoreDifficult && t.moveCost > 1 && /\(difficult\)/.test(t.label)) return 1;
  return t.moveCost;
}

function walkable(env: Environment, p: Pos, o: PathOptions, isDest: boolean): boolean {
  if (!inBounds(env, p)) return false;
  const t = propsAt(env, p);
  if (!t.passable && !(o.flying && t.cover !== "total" && !t.opaque && t.label !== "brazier" && t.label !== "tree" && t.label !== "statue")) return false;
  if (o.blocked.some((q) => samePos(q, p))) return false;
  if (!o.flying && o.avoidHazards && !isDest && isHazard(t)) return false;
  return true;
}

class MinHeap {
  private a: { k: number; v: number }[] = [];
  get size(): number { return this.a.length; }
  push(k: number, v: number): void {
    const a = this.a; a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if ((a[p] as { k: number }).k <= (a[i] as { k: number }).k) break; [a[p], a[i]] = [a[i] as never, a[p] as never]; i = p; }
  }
  pop(): { k: number; v: number } {
    const a = this.a; const top = a[0] as { k: number; v: number }; const last = a.pop() as { k: number; v: number };
    if (a.length > 0) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && (a[l] as { k: number }).k < (a[m] as { k: number }).k) m = l;
        if (r < a.length && (a[r] as { k: number }).k < (a[m] as { k: number }).k) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i] as never, a[m] as never]; i = m;
      }
    }
    return top;
  }
}

const NEIGHBOURS: readonly Pos[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }, { x: 1, y: 1 }, { x: 1, y: -1 }, { x: -1, y: 1 }, { x: -1, y: -1 }];

/** Dijkstra over the grid. Returns cost in feet and predecessor map for every cell reachable within maxFeet. */
function explore(env: Environment, from: Pos, o: PathOptions, goal?: Pos): { dist: Map<number, number>; prev: Map<number, number> } {
  const idx = (p: Pos): number => p.y * env.width + p.x;
  const dist = new Map<number, number>([[idx(from), 0]]);
  const prev = new Map<number, number>();
  const heap = new MinHeap();
  heap.push(0, idx(from));
  while (heap.size > 0) {
    const { k, v } = heap.pop();
    if (k > (dist.get(v) ?? Infinity)) continue;
    const cur = { x: v % env.width, y: Math.floor(v / env.width) };
    if (goal && samePos(cur, goal)) break;
    for (const d of NEIGHBOURS) {
      const n = { x: cur.x + d.x, y: cur.y + d.y };
      if (!walkable(env, n, o, goal !== undefined && samePos(n, goal))) continue;
      // No squeezing diagonally between two impassable corners.
      if (d.x !== 0 && d.y !== 0 && !o.flying) {
        const a = { x: cur.x + d.x, y: cur.y }, b = { x: cur.x, y: cur.y + d.y };
        if (!propsAt(env, a).passable && !propsAt(env, b).passable) continue;
      }
      const cost = k + enterUnits(propsAt(env, n), o) * FEET_PER_CELL;
      if (cost > o.maxFeet) continue;
      const ni = idx(n);
      if (cost < (dist.get(ni) ?? Infinity)) { dist.set(ni, cost); prev.set(ni, v); heap.push(cost, ni); }
    }
  }
  return { dist, prev };
}

/** Cheapest path from `from` to `to` (excluding `from`, including `to`), or null if none within maxFeet or `to` is occupied/an ally cell. */
export function findPath(env: Environment, from: Pos, to: Pos, o: PathOptions): PathResult | null {
  if (!walkable(env, to, o, true) || o.allies.some((q) => samePos(q, to))) return null;
  const { dist, prev } = explore(env, from, o, to);
  const ti = to.y * env.width + to.x;
  const feet = dist.get(ti);
  if (feet === undefined) return null;
  const cells: Pos[] = [];
  for (let c = ti; c !== from.y * env.width + from.x; c = prev.get(c) as number) cells.push({ x: c % env.width, y: Math.floor(c / env.width) });
  return { cells: cells.reverse(), feet };
}

/** Every cell the mover can stop on within maxFeet, with its cost in feet. */
export function reachableCells(env: Environment, from: Pos, o: PathOptions): Map<string, number> {
  const { dist } = explore(env, from, o);
  const out = new Map<string, number>();
  for (const [i, feet] of dist) {
    const p = { x: i % env.width, y: Math.floor(i / env.width) };
    if (o.allies.some((q) => samePos(q, p)) && !samePos(p, from)) continue;
    out.set(posKey(p), feet);
  }
  return out;
}

// ---------------------------------------------------------------- generation

export interface ArenaOptions { width?: number; height?: number; theme?: Theme; night?: boolean; weather?: Weather }

function blankEnv(width: number, height: number, theme: Theme, ambient: Brightness, weather: Weather): Environment {
  return { width, height, cells: new Array<TerrainKind>(width * height).fill("floor"), theme, ambient, weather, lights: [], revision: 0 };
}

const spawnColumn = (env: Environment, side: "party" | "foes"): number[] => (side === "party" ? [1, 2, 3] : [env.width - 2, env.width - 3, env.width - 4]);

/** Free cells in a side's deployment zone, ordered from the middle row outward. Throws if fewer than `count` exist. */
export function spawnCells(env: Environment, side: "party" | "foes", count: number): Pos[] {
  const mid = Math.floor(env.height / 2);
  const out: Pos[] = [];
  for (const x of spawnColumn(env, side)) {
    const rows = Array.from({ length: env.height }, (_, y) => y).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid) || a - b);
    for (const y of rows) { const p = { x, y }; const t = propsAt(env, p); if (t.passable && !isHazard(t) && t.moveCost === 1 && !t.swim && t.obscurement !== "heavy") out.push(p); }
  }
  if (out.length < count) throw new Error(`only ${out.length} free spawn cells for ${count} ${side}`);
  // Spread: interleave columns so units are not stacked in one line.
  return out.slice(0, count);
}

/**
 * Generates a seeded battlefield. Guarantees the two deployment zones are connected by a hazard-free walkable path
 * (a corridor is carved if the random layout cut them off), and that the spawn columns are clear of obstacles.
 */
export function generateArena(rng: Rng, opts: ArenaOptions = {}): Environment {
  const width = opts.width ?? 28;
  const height = opts.height ?? 14;
  const theme = opts.theme ?? rng.pick(THEMES);
  const night = opts.night ?? false;
  const weather = opts.weather ?? "clear";
  const outdoors = theme === "forest" || theme === "street" || theme === "open";
  const ambient: Brightness = outdoors ? (night ? "dim" : "bright") : theme === "tavern" ? "dim" : "dark";
  const env = blankEnv(width, height, theme, ambient, weather);
  const set = (x: number, y: number, k: TerrainKind): void => { env.cells[y * width + x] = k; };
  const sprinkle = (kind: TerrainKind, count: number): void => { for (let i = 0; i < count; i++) set(rng.int(5, width - 6), rng.int(1, height - 2), kind); };
  const blob = (kind: TerrainKind, size: number): void => {
    const cx = rng.int(6, width - 7), cy = rng.int(1, height - 2);
    for (let i = 0; i < size; i++) { const x = Math.max(5, Math.min(width - 6, cx + rng.int(-2, 2))), y = Math.max(0, Math.min(height - 1, cy + rng.int(-2, 2))); set(x, y, kind); }
  };
  const torchAt = (x: number, y: number, id: string): void => { env.lights.push(lightOf("torch", id, { x, y })); };

  if (!outdoors) for (let x = 0; x < width; x++) { set(x, 0, "wall"); set(x, height - 1, "wall"); }
  if (!outdoors) for (let y = 0; y < height; y++) { set(0, y, "wall"); set(width - 1, y, "wall"); }
  switch (theme) {
    case "dungeon":
      for (let i = 0; i < 3; i++) { const x = 8 + i * 6 + rng.int(0, 1); set(x, 3, "pillar"); set(x, height - 4, "pillar"); }
      blob("rubble", 8); sprinkle("statue", 1); if (rng.next() < 0.4) blob("pit", 3); if (rng.next() < 0.3) blob("web", 4);
      torchAt(Math.floor(width / 2) - 4, 0, "wall-torch-a"); torchAt(Math.floor(width / 2) + 4, height - 1, "wall-torch-b");
      if (rng.next() < 0.6) torchAt(0, Math.floor(height / 2), "wall-torch-w");
      break;
    case "cave":
      for (let i = 0; i < 9; i++) blob(rng.next() < 0.5 ? "boulder" : "wall", 2);
      blob("shallow-water", 8); if (rng.next() < 0.5) blob("deep-water", 4); blob("mud", 5); if (rng.next() < 0.3) blob("lava", 3);
      for (let i = 0; i < 3; i++) env.lights.push({ id: `glow-${i}`, pos: { x: rng.int(5, width - 6), y: rng.int(1, height - 2) }, ...LIGHT_RADII.bioluminescence });
      break;
    case "forest":
      for (let i = 0; i < 12; i++) sprinkle("tree", 1);
      blob("foliage", 10); blob("foliage", 8); blob("mud", 4); if (rng.next() < 0.4) blob("shallow-water", 8); sprinkle("boulder", 2);
      break;
    case "tavern":
      for (let i = 0; i < 4; i++) sprinkle("furniture", 2);
      set(Math.floor(width / 2), Math.floor(height / 2), "brazier"); set(Math.floor(width / 2), 1, "furniture");
      env.lights.push(lightOf("lantern", "tavern-lantern", { x: 8, y: 1 }), lightOf("lantern", "tavern-lantern-2", { x: width - 9, y: height - 2 }));
      break;
    case "street":
      for (let i = 0; i < 5; i++) sprinkle("furniture", 2);
      sprinkle("boulder", 2); sprinkle("statue", 1); blob("mud", 5); blob("shallow-water", 5);
      env.lights.push(lightOf("lantern", "lamp-post-a", { x: 9, y: 2 }), lightOf("lantern", "lamp-post-b", { x: width - 10, y: height - 3 }));
      if (night) set(Math.floor(width / 2), Math.floor(height / 2), "brazier");
      break;
    case "open":
      sprinkle("boulder", 3); blob("rubble", 6); blob("shallow-water", 6); if (rng.next() < 0.3) blob("ice", 8);
      break;
  }
  // Clear deployment zones.
  for (const side of ["party", "foes"] as const) for (const x of spawnColumn(env, side)) for (let y = outdoors ? 0 : 1; y < (outdoors ? height : height - 1); y++) set(x, y, "floor");
  // Guarantee connectivity.
  const o: PathOptions = { flying: false, swims: false, blocked: [], allies: [], avoidHazards: true, maxFeet: width * height * 10 };
  const a = { x: 1, y: Math.floor(height / 2) }, b = { x: width - 2, y: Math.floor(height / 2) };
  if (!findPath(env, a, b, o)) for (let x = 1; x < width - 1; x++) if (!TERRAIN[env.cells[b.y * width + x] as TerrainKind].passable || isHazard(TERRAIN[env.cells[b.y * width + x] as TerrainKind])) set(x, b.y, "floor");
  env.revision = 1;
  return env;
}

// ---------------------------------------------------------------- areas of effect

export type AreaShape = "sphere" | "cube" | "cone" | "line";

/**
 * Cells covered by an area. `origin` is the point of origin (the caster for cones/lines, the burst centre for spheres/cubes),
 * `aim` the direction/centre target, `sizeFeet` radius (sphere), side (cube), length (cone/line), `widthFeet` line width.
 * Cones/lines never bend around corners; spheres/cubes do not pass through opaque cells (a wall shields what is behind it).
 * The origin cell is excluded for cones and lines. Pre: origin and aim in bounds.
 */
export function areaCells(env: Environment, shape: AreaShape, origin: Pos, aim: Pos, sizeFeet: number, widthFeet = 5): Pos[] {
  const out: Pos[] = [];
  const len = sizeFeet / FEET_PER_CELL;
  const ax = aim.x - origin.x, ay = aim.y - origin.y;
  const norm = Math.hypot(ax, ay) || 1;
  const ux = ax / norm, uy = ay / norm;
  for (let y = 0; y < env.height; y++) for (let x = 0; x < env.width; x++) {
    const p = { x, y };
    const vx = x - origin.x, vy = y - origin.y;
    let inside = false;
    if (shape === "sphere") inside = Math.hypot(vx, vy) <= len + 0.5;
    else if (shape === "cube") { const half = Math.max(0, Math.floor(len / 2)); inside = Math.abs(x - aim.x) <= half && Math.abs(y - aim.y) <= half; }
    else {
      const t = vx * ux + vy * uy;
      const perp = Math.abs(vx * uy - vy * ux);
      if (vx === 0 && vy === 0) inside = false;
      else if (shape === "cone") inside = t > 0 && t <= len + 0.5 && perp <= t / 2 + 0.25;
      else inside = t > 0 && t <= len + 0.5 && perp <= Math.max(0.5, widthFeet / FEET_PER_CELL / 2);
    }
    if (!inside) continue;
    if (shape === "sphere" || shape === "cube") { const c = shape === "cube" ? aim : origin; if (!samePos(c, p) && !hasLineOfSight(env, c, p)) continue; }
    else if (!clearOfOpaque(env, lineBetween(origin, p))) continue;
    out.push(p);
  }
  return out;
}
