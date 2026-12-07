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
  type PixelBuf, TRANSPARENT, blit, desaturateBuf, darkenBuf, downsample2x, mapBuf, mix, newBuf, toSegments, type Segment,
} from "./pixel.js";
import {
  BIG_SIZES, corpseSprite, cursorSprite, heroSprite, landmarkSprite, monsterSprite, npcSprite, reticleSprite,
  stairsDownSprite, stairsUpSprite, terrainBuf, trapSprite, treasureSprite,
} from "./sprites.js";

export type { Segment };

/** Normal = 8x8 px per cell (8 columns x 4 rows); compact = 4x4 px per cell (4 columns x 2 rows). */
export type Zoom = "normal" | "compact";

/** Picks the zoom for `cols` x `rows` of terminal space: normal when at least 9x7 cells fit, compact otherwise. */
export function zoomFor(cols: number, rows: number): Zoom {
  return Math.floor(cols / 8) >= 9 && Math.floor(rows / 4) >= 7 ? "normal" : "compact";
}
/** Terminal columns one cell occupies. */
export const zoomCols = (z: Zoom): number => (z === "normal" ? 8 : 4);
/** Terminal rows one cell occupies. */
export const zoomRows = (z: Zoom): number => (z === "normal" ? 4 : 2);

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
export function composeCell(s: SceneInput, x: number, y: number): PixelBuf {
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
    const rem = s.remembered.get(k);
    // A remembered mark out of sight is memory too: grey it before drawing.
    if (rem) blit(b, seen ? dimmed(rem) : desaturateBuf(darkenBuf(dimmed(rem), 0.5), 0.6), 0, 0);
    if (seen) {
      const live = s.live.get(k);
      if (live) blit(b, dimmed(live), 0, 0);
    }
    const hl = s.highlight?.get(k);
    if (hl !== undefined) {
      const tint = mapBuf(b, (c) => mix(c, parseHex(hl), 0.35));
      blit(b, tint, 0, 0);
    }
  }
  if (s.mark && s.mark.x === x && s.mark.y === y) blit(b, reticleSprite(1, 0xffe080), 0, 0);
  if (s.cursor && s.cursor.x === x && s.cursor.y === y) blit(b, cursorSprite(), 0, 0);
  // Unknown cells stay transparent here; the renderer paints them black.
  return b;
}

const BLACK = 0x000000;

/** The whole viewport as pixels: each cell 8x8 (normal) or majority-downsampled to 4x4 (compact). */
export function renderScene(s: SceneInput, v: Viewport): PixelBuf {
  const cw = s.zoom === "normal" ? 8 : 4;
  const ch = s.zoom === "normal" ? 8 : 4;
  const out = newBuf(Math.max(1, v.w) * cw, Math.max(1, v.h) * ch, BLACK);
  for (let vy = 0; vy < v.h; vy++) {
    for (let vx = 0; vx < v.w; vx++) {
      const x = v.x0 + vx, y = v.y0 + vy;
      let cell = x < s.env.width && y < s.env.height ? composeCell(s, x, y) : newBuf(8, 8, BLACK);
      if (s.zoom === "compact") cell = downsample2x(cell);
      blit(out, cell, vx * cw, vy * ch);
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
