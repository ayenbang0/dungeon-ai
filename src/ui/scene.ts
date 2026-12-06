/**
 * Turns the floor into coloured text rows for the map viewport. One job: decide, per cell, what the party knows about it and
 * how it looks: lit cells in their terrain colour, dim light dimmed, darkness seen with darkvision in grey, remembered cells
 * greyed out, unknown cells blank, then creatures, treasure, stairs and found traps on top, then move/area highlights and the
 * targeting cursor. Pure: the screens memoize the result so dice animation never redraws the map.
 */
import type { CombatState, Combatant } from "../engine/combat.js";
import { alive, canSee, hasCondition, lightField } from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import { type Environment, type LightField, type Pos, type Viewer, TERRAIN, lightAt, posKey, terrainAt, visibleCells } from "../engine/environment.js";
import { floorField, isExplored, noticeBetween, visibleNow } from "../game/explore.js";
import type { GameState } from "../game/state.js";
import { type Color, type Glyphs, TERRAIN_COLOR } from "./theme.js";

export interface Segment { text: string; color: Color; bg?: Color; dim?: boolean; bold?: boolean; inverse?: boolean }

interface Style { color: Color; bg?: Color; dim?: boolean; bold?: boolean; inverse?: boolean }
export interface Mark extends Style { glyph: string }

export interface SceneInput {
  env: Environment;
  field: LightField;
  visible: ReadonlySet<string>;
  explored: (p: Pos) => boolean;
  /** Drawn only on visible cells (creatures, loot). */
  live: ReadonlyMap<string, Mark>;
  /** Drawn on explored cells even out of sight (stairs, found traps), greyed when not visible. */
  remembered: ReadonlyMap<string, Mark>;
  /** Background colour per cell (reachable squares, spell areas). */
  highlight?: ReadonlyMap<string, Color>;
  cursor?: Pos;
  g: Glyphs;
}

export interface Viewport { x0: number; y0: number; w: number; h: number }

/** Viewport of `w`x`h` cells centred on `focus`, clamped to the map. */
export function viewportAround(env: Environment, focus: Pos, w: number, h: number): Viewport {
  const vw = Math.max(1, w);
  const vh = Math.max(1, h);
  const clampAxis = (c: number, size: number, view: number): number => (size <= view ? 0 : Math.max(0, Math.min(size - view, c - Math.floor(view / 2))));
  return { x0: clampAxis(focus.x, env.width, vw), y0: clampAxis(focus.y, env.height, vh), w: vw, h: vh };
}

function cellLook(s: SceneInput, p: Pos): Mark {
  const k = posKey(p);
  const seen = s.visible.has(k);
  const known = seen || s.explored(p);
  let mark: Mark;
  if (!known) mark = { glyph: " ", color: "white" };
  else {
    const kind = terrainAt(s.env, p);
    const t = TERRAIN[kind];
    const glyph = s.g.ascii ? t.ascii : t.unicode;
    if (!seen) mark = { glyph, color: "gray", dim: true };
    else {
      const light = lightAt(s.field, p);
      if (light === "bright") mark = { glyph, color: TERRAIN_COLOR[kind] };
      else if (light === "dim") mark = { glyph, color: TERRAIN_COLOR[kind], dim: true };
      else mark = { glyph, color: "gray" };
    }
    const rem = s.remembered.get(k);
    if (rem) mark = seen ? { ...rem } : { glyph: rem.glyph, color: "gray", dim: true };
    const live = seen ? s.live.get(k) : undefined;
    if (live) mark = { ...live };
  }
  const bg = s.highlight?.get(k);
  if (bg && known) mark = { ...mark, bg };
  if (s.cursor && s.cursor.x === p.x && s.cursor.y === p.y) mark = { ...mark, inverse: true, ...(known ? {} : { glyph: s.g.cursor, color: "yellow" }) };
  return mark;
}

const sameStyle = (a: Style, b: Style): boolean => a.color === b.color && a.bg === b.bg && !!a.dim === !!b.dim && !!a.bold === !!b.bold && !!a.inverse === !!b.inverse;

/** Rows of runs of same-styled characters for the viewport (cells past the map edge are blank). */
export function sceneRows(s: SceneInput, v: Viewport): Segment[][] {
  const rows: Segment[][] = [];
  for (let vy = 0; vy < v.h; vy++) {
    const y = v.y0 + vy;
    const row: Segment[] = [];
    let cur: (Segment & Style) | null = null;
    for (let vx = 0; vx < v.w; vx++) {
      const x = v.x0 + vx;
      const m: Mark = x < s.env.width && y < s.env.height ? cellLook(s, { x, y }) : { glyph: " ", color: "white" };
      if (cur && sameStyle(cur, m)) cur.text += m.glyph;
      else {
        cur = { text: m.glyph, color: m.color, ...(m.bg ? { bg: m.bg } : {}), ...(m.dim ? { dim: true } : {}), ...(m.bold ? { bold: true } : {}), ...(m.inverse ? { inverse: true } : {}) };
        row.push(cur);
      }
    }
    rows.push(row);
  }
  return rows;
}

const BIG = new Set(["large", "huge", "gargantuan"]);

/** Letter for a monster: uppercase for Large and bigger, lowercase otherwise (roguelike convention). */
export function monsterLetter(data: GameData, name: string): string {
  const m = data.monsters.find(name);
  const ch = (name.match(/[A-Za-z]/)?.[0] ?? "m");
  return m && BIG.has(String(m.size).toLowerCase()) ? ch.toUpperCase() : ch.toLowerCase();
}

/** Scene for exploration: the party, waiting monsters in sight, treasure, stairs and found traps. */
export function exploreScene(data: GameData, gs: GameState, g: Glyphs): Omit<SceneInput, "highlight" | "cursor"> {
  const env = gs.floor.layout.env;
  const live = new Map<string, Mark>();
  const remembered = new Map<string, Mark>();
  if (gs.depth < gs.finalDepth) remembered.set(posKey(gs.floor.layout.exit), { glyph: g.stairs, color: "whiteBright", bold: true });
  for (const t of gs.floor.traps) if (t.found && !t.sprung) remembered.set(posKey(t.pos), { glyph: g.trap, color: "redBright", bold: true });
  for (const t of gs.floor.treasures) if (!t.taken) live.set(posKey(t.pos), { glyph: g.treasure, color: "yellowBright", bold: true });
  gs.floor.encounters.forEach((e, i) => {
    if (e.cleared) return;
    const aware = noticeBetween(data, gs, i).foesSee;
    for (const f of e.foes) live.set(posKey(f.pos), { glyph: monsterLetter(data, f.name), color: e.boss ? "magentaBright" : "redBright", bold: true, ...(aware || !e.spotted ? {} : { dim: true }) });
  });
  gs.party.forEach((ch, i) => {
    const p = gs.floor.positions[i];
    if (!p) return;
    const down = ch.hp.current <= 0;
    live.set(posKey(p), i === 0 ? { glyph: g.pc, color: "yellowBright", bold: true, ...(down ? { dim: true } : {}) } : { glyph: (ch.name[0] ?? "c").toUpperCase(), color: "cyanBright", bold: true, ...(down ? { dim: true } : {}) });
  });
  return { env, field: floorField(data, gs), visible: visibleNow(data, gs), explored: (p) => isExplored(gs, p), live, remembered, g };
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

/** Scene for a fight: combatants (only foes someone in the party perceives), corpses, stairs and traps. */
export function combatScene(data: GameData, gs: GameState, g: Glyphs, current: string | undefined, bossName: string): Omit<SceneInput, "highlight" | "cursor"> {
  const s = gs.combat as CombatState;
  const env = s.env;
  const visible = partyVisibleInCombat(s);
  const live = new Map<string, Mark>();
  const remembered = new Map<string, Mark>();
  if (gs.depth < gs.finalDepth) remembered.set(posKey(gs.floor.layout.exit), { glyph: g.stairs, color: "whiteBright", bold: true });
  for (const t of gs.floor.traps) if (t.found && !t.sprung) remembered.set(posKey(t.pos), { glyph: g.trap, color: "redBright", bold: true });
  for (const t of gs.floor.treasures) if (!t.taken) live.set(posKey(t.pos), { glyph: g.treasure, color: "yellowBright", bold: true });
  for (const c of s.combatants) if (!alive(c)) live.set(posKey(c.pos), { glyph: g.corpse, color: c.side === "party" ? "cyan" : "red", dim: true });
  for (const c of s.combatants) {
    if (!alive(c)) continue;
    if (c.side === "foes" && !partySees(s, c)) continue;
    const down = c.hp <= 0;
    // A druid in Wild Shape shows the form's letter, in green.
    const base: Mark = c.wildShape && c.kind !== "monster" ? { glyph: monsterLetter(data, c.wildShape.form), color: "greenBright", bold: true }
      : c.kind === "pc" ? { glyph: g.pc, color: "yellowBright", bold: true }
      : c.kind === "companion" ? { glyph: (c.name[0] ?? "c").toUpperCase(), color: "cyanBright", bold: true }
      : { glyph: monsterLetter(data, c.ref), color: c.ref === bossName ? "magentaBright" : "redBright", bold: true };
    live.set(posKey(c.pos), { ...base, ...(down ? { dim: true } : {}), ...(c.id === current ? { inverse: true } : {}) });
  }
  // Remember what the fight reveals.
  const explored = (p: Pos): boolean => isExplored(gs, p);
  return { env, field: lightField(s), visible, explored, live, remembered, g };
}
