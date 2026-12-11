/**
 * Turns the floor into pixel-art rows for the map viewport. One job: decide, per cell, what the party knows about it and compose its
 * 8x8 picture (the theme's floor with the terrain drawn over it, shaded by light and memory, then stairs, loot, corpses, traps,
 * creatures, NPCs and landmarks on top with a 1px outline), then convert the composited scene to half-block text runs.
 * Pure: the screens memoize the result so dice animation never redraws the map.
 */
import type { CombatState, Combatant } from "../engine/combat.js";
import { alive, canSee, hasCondition, lightField } from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import { type Environment, type LightField, type Pos, type Viewer, posKey, terrainAt, visibleCells, lightAt } from "../engine/environment.js";
import { floorField, isExplored, noticeBetween, visibleNow } from "../game/explore.js";
import type { GameState } from "../game/state.js";
import {
  type PixelBuf, TRANSPARENT, blit, colorDistance, desaturateBuf, darkenBuf, downsample2x, downsampleDetailed, mapBuf, mix, newBuf, shade, toSegments,
  type Segment,
} from "./pixel.js";
import {
  BIG_SIZES, corpseSprite, cursorSprite, heroSprite, landmarkSprite, monsterSprite, npcSprite, reticleSprite,
  stairsDownSprite, stairsUpSprite, terrainBuf, trapSprite, treasureSprite,
} from "./sprites.js";

export type { Segment };

/**
 * Pixels per map cell, side by side and stacked: normal 8x8 (8 terminal columns x 4 rows), compact 4x4, far 2x2 (2 columns x 1 row,
 * a wide landscape), wide 1x1 (1 column x half a row; every cell is one dot, actors a bright one).
 */
export type Zoom = "normal" | "compact" | "far" | "wide";

/** Zoom levels from the closest to the widest. */
export const ZOOMS: readonly Zoom[] = ["normal", "compact", "far", "wide"];
/** What the map shows unless the player zooms: the whole neighbourhood, as far as the eye reaches. */
export const DEFAULT_ZOOM: Zoom = "wide";

/** Pixels (hence terminal columns) one cell occupies per side. */
export const zoomPx = (z: Zoom): number => (z === "normal" ? 8 : z === "compact" ? 4 : z === "far" ? 2 : 1);
/** Terminal columns one cell occupies. */
export const zoomCols = zoomPx;
/** Terminal rows one cell occupies (half a row for "wide": two cell rows share a terminal row, so the view height must be even). */
export const zoomRows = (z: Zoom): number => zoomPx(z) / 2;

/** One step closer (dir -1) or wider (dir +1) than `z`, stopping at the ends. */
export function stepZoom(z: Zoom, dir: -1 | 1): Zoom {
  return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, ZOOMS.indexOf(z) + dir))] as Zoom;
}

/** Something drawn over terrain: a sprite, dimmed when the party barely perceives it. */
export interface ActorMark { sprite: PixelBuf; dim?: boolean }

export interface SceneInput {
  env: Environment;
  field: LightField;
  visible: ReadonlySet<string>;
  explored: (p: Pos) => boolean;
  /** Drawn only on visible cells (creatures, NPCs, loot). */
  live: ReadonlyMap<string, ActorMark>;
  /** Drawn on explored cells even out of sight (stairs, found traps, landmarks), greyed when not visible. */
  remembered: ReadonlyMap<string, ActorMark>;
  /** Background tint per cell, as "#rrggbb" (move/area highlights). */
  highlight?: ReadonlyMap<string, string>;
  /** The current combatant's cell gets a gold reticle. */
  mark?: Pos;
  cursor?: Pos;
  zoom: Zoom;
}

export interface Viewport { x0: number; y0: number; w: number; h: number }

/** Viewport of `w`x`h` cells centred on `focus`, clamped to the map. */
export function viewportAround(env: Environment, focus: Pos, w: number, h: number): Viewport {
  const vw = Math.max(1, w);
  const vh = Math.max(1, h);
  const clampAxis = (c: number, size: number, view: number): number => (size <= view ? 0 : Math.max(0, Math.min(size - view, c - Math.floor(view / 2))));
  return { x0: clampAxis(focus.x, env.width, vw), y0: clampAxis(focus.y, env.height, vh), w: vw, h: vh };
}

const dimmed = (m: ActorMark): PixelBuf => (m.dim ? darkenBuf(m.sprite, 0.6) : m.sprite);

/** Parses "#rrggbb" (throws on anything else: a highlight colour typo must crash, not silently vanish). */
function parseHex(h: string): number {
  if (!/^#[0-9a-fA-F]{6}$/.test(h)) throw new Error(`bad highlight colour ${h}`);
  return parseInt(h.slice(1), 16);
}

/** The 8x8 picture of one cell: terrain shaded by light and memory, then remembered and live marks, highlight, reticle, cursor. */
export function composeCell(s: SceneInput, x: number, y: number, withMarks = true): PixelBuf {
  const b = newBuf(8, 8, TRANSPARENT);
  const p = { x, y };
  const k = posKey(p);
  const seen = s.visible.has(k);
  if (seen || s.explored(p)) {
    blit(b, terrainBuf(terrainAt(s.env, p), s.env.theme, x, y), 0, 0);
    if (!seen) {
      // Remembered cells read as memory: desaturated and dark.
      const mem = desaturateBuf(darkenBuf(b, 0.5), 0.6);
      blit(b, mem, 0, 0);
    } else {
      const light = lightAt(s.field, p);
      if (light === "dim") {
        const dim = mapBuf(b, (c) => mix(c, 0x1d2e5c, 0.38));
        blit(b, dim, 0, 0);
      } else if (light === "dark") {
        // No light on the cell: darkvision greys (the party still sees shapes, not colour).
        const grey = desaturateBuf(darkenBuf(b, 0.55), 0.85);
        blit(b, grey, 0, 0);
      }
    }
    const hl = s.highlight?.get(k);
    if (hl !== undefined) {
      const tint = mapBuf(b, (c) => mix(c, parseHex(hl), 0.35));
      blit(b, tint, 0, 0);
    }
    const rem = withMarks ? s.remembered.get(k) : undefined;
    // A remembered mark out of sight is memory too: grey it before drawing.
    if (rem) blit(b, seen ? dimmed(rem) : desaturateBuf(darkenBuf(dimmed(rem), 0.5), 0.6), 0, 0);
    if (seen && withMarks) {
      const live = s.live.get(k);
      if (live) blit(b, dimmed(live), 0, 0);
    }
  }
  if (withMarks && s.mark && s.mark.x === x && s.mark.y === y) blit(b, reticleSprite(1, 0xffe080), 0, 0);
  if (withMarks && s.cursor && s.cursor.x === x && s.cursor.y === y) blit(b, cursorSprite(), 0, 0);
  // Unknown cells stay transparent here; the renderer paints them black.
  return b;
}

const BLACK = 0x000000;

const luma = (c: number): number => 0.299 * ((c >> 16) & 255) + 0.587 * ((c >> 8) & 255) + 0.114 * (c & 255);

const ALWAYS = (): boolean => true;

/** Mean colour of the `pick`ed pixels of an 8x8 cell block (x0..x0+n, y0..y0+n); black when none. */
function meanBlock(b: PixelBuf, x0: number, y0: number, n: number, pick: (i: number) => boolean): number {
  let r = 0, g = 0, bl = 0, count = 0;
  for (let y = y0; y < y0 + n; y++) for (let x = x0; x < x0 + n; x++) {
    const i = y * b.w + x;
    const c = b.px[i] as number;
    if (c === TRANSPARENT || !pick(i)) continue;
    r += (c >> 16) & 255; g += (c >> 8) & 255; bl += c & 255; count++;
  }
  return count === 0 ? BLACK : (Math.round(r / count) << 16) | (Math.round(g / count) << 8) | Math.round(bl / count);
}

/** Shrunk bare-terrain cells by terrain sprite, indexed by light state, size and texture variant (see `shrinkCell`). */
const PLAIN_SHRUNK = new WeakMap<PixelBuf, (PixelBuf | undefined)[]>();

/** Size of a shrunk cell side: 4 (compact), 2 (far) or 1 (wide). */
type SmallPx = 1 | 2 | 4;

/**
 * Texture variant of a cell when shrunk: which of its blocks (far) or whether its single dot (wide) carries the cell's accent colour.
 * Stable per cell, so the speckle never flickers as the party moves.
 */
const textureVariant = (x: number, y: number, px: SmallPx): number => (px === 4 ? 0 : px === 2 ? hashCell(x, y) % 4 : hashCell(x, y) % 3 === 0 ? 1 : 0);
const hashCell = (x: number, y: number): number => (Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca6b) ^ 0x2c1b3c6d) >>> 0;

/**
 * A cell shrunk to `px` x `px`. Bare terrain keeps its texture (see `plainSmall`); what stands on it (creatures, loot, stairs...) is
 * shrunk on its own, so a hero stays a bright dot or a readable token instead of dissolving into the grass. Unknown cells are black.
 */
function shrinkCell(s: SceneInput, x: number, y: number, px: SmallPx): PixelBuf {
  const k = posKey({ x, y });
  const marked = s.remembered.has(k) || s.live.has(k) || (s.mark?.x === x && s.mark.y === y) || (s.cursor?.x === x && s.cursor.y === y);
  const variant = textureVariant(x, y, px);
  if (marked) return markedSmall(s, x, y, px, variant);
  if (s.highlight?.get(k) !== undefined) return plainSmall(composeCell(s, x, y), px, variant);
  // Bare terrain: the result depends only on the terrain sprite, how it is lit, the size and the variant, so it is computed once each.
  const seen = s.visible.has(k);
  if (!seen && !s.explored({ x, y })) return newBuf(px, px, BLACK);
  const light = seen ? lightAt(s.field, { x, y }) : "memory";
  const state = light === "memory" ? 1 : light === "dim" ? 2 : light === "dark" ? 3 : 0;
  const sprite = terrainBuf(terrainAt(s.env, { x, y }), s.env.theme, x, y);
  let slots = PLAIN_SHRUNK.get(sprite);
  if (!slots) { slots = []; PLAIN_SHRUNK.set(sprite, slots); }
  const slot = state * 16 + (px === 4 ? 2 : px - 1) * 4 + variant;
  return (slots[slot] ??= plainSmall(composeCell(s, x, y), px, variant));
}

/** The pixel of `cell` that best stands for its texture: the rare colour (at most 8 of 64 pixels) farthest from `from`, or null. */
function accentOf(cell: PixelBuf, from: number): number | null {
  const counts = new Map<number, number>();
  for (const c of cell.px) counts.set(c, (counts.get(c) ?? 0) + 1);
  let best: number | null = null, bestD = 39;
  for (const [c, n] of counts) {
    if (c === TRANSPARENT || n > 8) continue;
    const d = colorDistance(c, from);
    if (d > bestD) { best = c; bestD = d; }
  }
  return best;
}

/**
 * Bare terrain shrunk without going flat. Compact keeps its specks (`downsampleDetailed`). Far and wide average each block, as a plain
 * average would, then let the cell's accent colour (a flower, a pebble, a ripple) tint one block (far) or shade a third of the dots (wide),
 * so open ground reads as grass or stone instead of one smooth colour. Wide dots only get lighter or darker, never a new hue,
 * so creatures stay the only coloured dots. Unknown pixels count as black.
 */
function plainSmall(cell: PixelBuf, px: SmallPx, variant: number): PixelBuf {
  const opaque = { w: 8, h: 8, px: cell.px.map((c) => (c === TRANSPARENT ? BLACK : c)) };
  if (px === 4) return downsampleDetailed(opaque);
  const out = newBuf(px, px, BLACK);
  const m = 8 / px;
  for (let by = 0; by < px; by++) for (let bx = 0; bx < px; bx++) out.px[by * px + bx] = meanBlock(opaque, bx * m, by * m, m, ALWAYS);
  const whole = meanBlock(opaque, 0, 0, 8, ALWAYS);
  const accent = accentOf(opaque, whole);
  if (accent !== null) {
    if (px === 2) out.px[variant] = mix(out.px[variant] as number, accent, 0.4);
    // A wide dot only takes the accent's brightness, not its hue: a coloured speck one cell wide would look like a creature.
    else if (variant === 1) out.px[0] = shade(out.px[0] as number, luma(accent) >= luma(whole) ? 1.12 : 0.88);
  }
  return out;
}

/** A cell with something on it, shrunk: the bare ground as `plainSmall` gives it, with the marks shrunk on their own on top. */
function markedSmall(s: SceneInput, x: number, y: number, px: SmallPx, variant: number): PixelBuf {
  const cell = composeCell(s, x, y);
  const base = composeCell(s, x, y, false);
  const ground = plainSmall(base, px, variant);
  if (px === 4) {
    // Blocks the marks touch take the majority vote of the full cell (outline included, so tokens stay crisp); the rest is ground.
    const marks = downsample2x({ w: 8, h: 8, px: cell.px.map((c) => (c === TRANSPARENT ? BLACK : c)) });
    for (let by = 0; by < 4; by++) for (let bx = 0; bx < 4; bx++) {
      const i = 2 * by * 8 + 2 * bx;
      if ([i, i + 1, i + 8, i + 9].some((j) => cell.px[j] !== base.px[j])) ground.px[by * 4 + bx] = marks.px[by * 4 + bx] as number;
    }
    return ground;
  }
  const n = 8 / px;
  // Marks are the pixels that differ from the bare terrain; the brightest ones are the sprite's body, not its outline.
  let top = 0;
  for (let i = 0; i < 64; i++) if (cell.px[i] !== base.px[i] && cell.px[i] !== TRANSPARENT) top = Math.max(top, luma(cell.px[i] as number));
  const isMark = (i: number): boolean => cell.px[i] !== base.px[i] && luma(cell.px[i] as number) >= top * 0.45;
  for (let by = 0; by < px; by++) for (let bx = 0; bx < px; bx++) {
    let marks = 0;
    for (let yy = by * n; yy < (by + 1) * n; yy++) for (let xx = bx * n; xx < (bx + 1) * n; xx++) if (isMark(yy * 8 + xx) && cell.px[yy * 8 + xx] !== TRANSPARENT) marks++;
    // A sprite counts for a block once it covers a few pixels of it (one for 1x1 would let outlines win).
    const needed = px === 1 ? 4 : 2;
    if (marks >= needed) ground.px[by * px + bx] = meanBlock(cell, bx * n, by * n, n, isMark);
    else if (marks > 0 || [...Array(n * n).keys()].some((j) => { const yy = by * n + Math.floor(j / n), xx = bx * n + (j % n); return cell.px[yy * 8 + xx] !== base.px[yy * 8 + xx]; })) {
      ground.px[by * px + bx] = meanBlock(cell, bx * n, by * n, n, () => true);
    }
  }
  return ground;
}

/** The whole viewport as pixels, each cell `zoomPx` pixels square. Pre: for "wide", `v.h` is even (half-block rows). */
export function renderScene(s: SceneInput, v: Viewport): PixelBuf {
  const cs = zoomPx(s.zoom);
  const out = newBuf(Math.max(1, v.w) * cs, Math.max(1, v.h) * cs, BLACK);
  for (let vy = 0; vy < v.h; vy++) {
    for (let vx = 0; vx < v.w; vx++) {
      const x = v.x0 + vx, y = v.y0 + vy;
      let cell: PixelBuf;
      if (x >= s.env.width || y >= s.env.height) cell = newBuf(cs, cs, BLACK);
      else if (cs === 8) cell = composeCell(s, x, y);
      else cell = shrinkCell(s, x, y, cs as SmallPx);
      blit(out, cell, vx * cs, vy * cs);
    }
  }
  return out;
}

/** Half-block text rows for the viewport (cells past the map edge are black). Runs of same-coloured cells merge. */
export function sceneRows(s: SceneInput, v: Viewport): Segment[][] {
  return toSegments(renderScene(s, v));
}

/** Cells any conscious party combatant can see. */
export function partyVisibleInCombat(s: CombatState): Set<string> {
  const viewers: Viewer[] = s.combatants.filter((c) => c.side === "party" && alive(c) && c.hp > 0).map((c) => ({ pos: c.pos, senses: c.senses, blinded: hasCondition(c, "blinded"), seesInvisible: c.senses.truesight > 0 }));
  return visibleCells(s.env, lightField(s), viewers);
}

/** True when some conscious party member perceives `t`. */
export function partySees(s: CombatState, t: Combatant): boolean {
  if (t.side === "party") return true;
  return s.combatants.some((c) => c.side === "party" && alive(c) && c.hp > 0 && canSee(s, c, t));
}

function foeSprite(data: GameData, name: string, boss: boolean): PixelBuf {
  const m = data.monsters.find(name);
  const sprite = monsterSprite(m?.type ?? "monstrosity", name, m?.size ?? "medium");
  if (!boss) return sprite;
  // The boss wears a red reticle so it reads at a glance.
  const out = { w: 8, h: 8, px: sprite.px.slice() };
  blit(out, reticleSprite(1, 0xd04648), 0, 0);
  return out;
}

/** Scene for exploration: the party, NPCs, waiting monsters in sight, treasure, stairs and found traps, landmarks. */
export function exploreScene(data: GameData, gs: GameState, zoom: Zoom): SceneInput {
  const env = gs.floor.layout.env;
  const visible = visibleNow(data, gs);
  const live = new Map<string, ActorMark>();
  const remembered = new Map<string, ActorMark>();
  if (gs.depth > 0) remembered.set(posKey(gs.floor.layout.start), { sprite: stairsUpSprite() });
  if (gs.depth < gs.finalDepth) remembered.set(posKey(gs.floor.layout.exit), { sprite: stairsDownSprite() });
  for (const l of gs.floor.landmarks ?? []) {
    if (!l.discovered) continue;
    remembered.set(posKey(l.pos), { sprite: landmarkSprite(l.kind, l.domain, l.name) });
  }
  for (const t of gs.floor.traps) if (t.found && !t.sprung) remembered.set(posKey(t.pos), { sprite: trapSprite(t.kind) });
  for (const t of gs.floor.treasures) if (!t.taken) live.set(posKey(t.pos), { sprite: treasureSprite() });
  gs.floor.encounters.forEach((e, i) => {
    if (e.cleared) return;
    const aware = noticeBetween(data, gs, i).foesSee;
    for (const f of e.foes) live.set(posKey(f.pos), { sprite: foeSprite(data, f.name, e.boss), dim: !aware && e.spotted });
  });
  for (const n of gs.floor.npcs ?? []) {
    if (!visible.has(posKey(n.pos))) continue;
    live.set(posKey(n.pos), { sprite: npcSprite(n.role, n.id) });
  }
  gs.party.forEach((ch, i) => {
    const p = gs.floor.positions[i];
    if (!p) return;
    const down = ch.hp.current <= 0;
    live.set(posKey(p), { sprite: heroSprite(ch.className, i > 0, ch.id), dim: down });
  });
  return { env, field: floorField(data, gs), visible, explored: (p) => isExplored(gs, p), live, remembered, zoom };
}

/** Scene for a fight: combatants (only foes someone in the party perceives), corpses, stairs and traps. */
export function combatScene(data: GameData, gs: GameState, current: string | undefined, zoom: Zoom): SceneInput {
  const s = gs.combat as CombatState;
  const env = s.env;
  const visible = partyVisibleInCombat(s);
  const live = new Map<string, ActorMark>();
  const remembered = new Map<string, ActorMark>();
  if (gs.depth < gs.finalDepth) remembered.set(posKey(gs.floor.layout.exit), { sprite: stairsDownSprite() });
  for (const t of gs.floor.traps) if (t.found && !t.sprung) remembered.set(posKey(t.pos), { sprite: trapSprite(t.kind) });
  for (const t of gs.floor.treasures) if (!t.taken) live.set(posKey(t.pos), { sprite: treasureSprite() });
  for (const c of s.combatants) if (!alive(c)) live.set(posKey(c.pos), { sprite: corpseSprite(c.side), dim: true });
  let mark: Pos | undefined;
  for (const c of s.combatants) {
    if (!alive(c)) continue;
    if (c.side === "foes" && !partySees(s, c)) continue;
    const down = c.hp <= 0;
    // A druid in Wild Shape shows the beast form's silhouette, tinted green.
    const sprite = c.wildShape && c.kind !== "monster"
      ? monsterSprite("beast", c.wildShape.form, data.monsters.find(c.wildShape.form)?.size ?? "medium")
      : c.kind === "pc" ? heroSprite(pcClassOf(gs, c.ref), false, c.ref)
      : c.kind === "companion" ? heroSprite(pcClassOf(gs, c.ref), true, c.ref)
      : foeSprite(data, c.ref, c.ref === gs.bossName);
    live.set(posKey(c.pos), { sprite, dim: down });
    if (c.id === current) mark = c.pos;
  }
  const explored = (p: Pos): boolean => isExplored(gs, p);
  return { env, field: lightField(s), visible, explored, live, remembered, ...(mark ? { mark } : {}), zoom };
}

/** The class of a party member combatant, looked up by character id (defaults to a leather-clad figure). */
function pcClassOf(gs: GameState, ref: string): string {
  return gs.party.find((c) => c.id === ref)?.className ?? "rogue";
}

/** True when the creature's token fills the cell (used by the contact-sheet tool's scale check). */
export function isBig(size: string): boolean {
  return BIG_SIZES.has(size.toLowerCase());
}
