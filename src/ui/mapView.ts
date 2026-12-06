/**
 * Terminal map rendering as pure data.
 *
 * One job: turn game state (a run exploring, or a fight in an arena) into a grid of `{ch, tone}` cells that a component
 * paints. Nothing here touches Ink or the terminal, so it is unit-testable and the same data serves unicode and ascii modes.
 * Colour is never the only signal: every tone also has a distinct glyph (or label in the legend the screens print).
 */
import { type Combatant, type CombatState, canSee } from "../engine/combat.js";
import { type Environment, type Pos, inBounds, posKey, propsAt, type TerrainKind } from "../engine/environment.js";
import { type Run, isVisible } from "../game/run.js";

export type Tone =
  | "blank" | "remembered" | "floor" | "wall" | "door" | "hazard" | "water" | "treasure" | "stairs"
  | "hero" | "ally" | "foe" | "dead" | "cursor" | "reach";

export interface Cell { readonly ch: string; readonly tone: Tone }

/** Rectangle of map cells shown on screen. */
export interface Viewport { readonly x0: number; readonly y0: number; readonly w: number; readonly h: number }

/**
 * A `w` x `h` window centred on `center`, clamped inside the map; shrinks to the map when the map is smaller.
 * Pre: w, h >= 1. Post: 0 <= x0, x0 + w <= env.width (same for y) unless the map is smaller than the window.
 */
export function viewportAround(env: Pick<Environment, "width" | "height">, center: Pos, w: number, h: number): Viewport {
  if (w < 1 || h < 1) throw new RangeError("viewport must be at least 1x1");
  const vw = Math.min(w, env.width);
  const vh = Math.min(h, env.height);
  const x0 = Math.max(0, Math.min(env.width - vw, center.x - Math.floor(vw / 2)));
  const y0 = Math.max(0, Math.min(env.height - vh, center.y - Math.floor(vh / 2)));
  return { x0, y0, w: vw, h: vh };
}

const HAZARD: ReadonlySet<TerrainKind> = new Set<TerrainKind>(["pit", "lava", "fire", "web", "ice"]);
const WATER: ReadonlySet<TerrainKind> = new Set<TerrainKind>(["shallow-water", "deep-water", "mud"]);

/** Tone of a terrain kind. */
export function terrainTone(kind: TerrainKind): Tone {
  if (kind === "door-closed" || kind === "door-open") return "door";
  if (HAZARD.has(kind)) return "hazard";
  if (WATER.has(kind)) return "water";
  if (kind === "floor") return "floor";
  return "wall";
}

function terrainCell(env: Environment, p: Pos, ascii: boolean): Cell {
  const props = propsAt(env, p);
  const kind = env.cells[p.y * env.width + p.x] as TerrainKind;
  return { ch: ascii ? props.ascii : props.unicode, tone: terrainTone(kind) };
}

/** Glyph per tone for markers that are not terrain. */
const MARK = {
  hero: { unicode: "@", ascii: "@" },
  treasure: { unicode: "$", ascii: "$" },
  stairs: { unicode: ">", ascii: ">" },
  dead: { unicode: "%", ascii: "%" },
  reach: { unicode: "·", ascii: "." },
} as const;

/**
 * Exploration view: fog of war. Unseen cells are blank, remembered cells show terrain dimmed, visible cells show terrain plus
 * unclaimed treasure and the stairs; the hero is drawn on top. Rows are `vp.h` long, columns `vp.w`.
 */
export function exploreView(run: Run, vp: Viewport, ascii: boolean): Cell[][] {
  const env = run.layout.env;
  const mode = ascii ? "ascii" : "unicode";
  const loot = new Set(run.population.treasures.filter((t) => !t.taken).map((t) => posKey(t.pos)));
  const rows: Cell[][] = [];
  for (let y = vp.y0; y < vp.y0 + vp.h; y++) {
    const row: Cell[] = [];
    for (let x = vp.x0; x < vp.x0 + vp.w; x++) {
      const p = { x, y };
      if (x === run.pos.x && y === run.pos.y) { row.push({ ch: MARK.hero[mode], tone: "hero" }); continue; }
      if (!run.seen.has(posKey(p))) { row.push({ ch: " ", tone: "blank" }); continue; }
      const live = isVisible(env, run.pos, p);
      if (live && loot.has(posKey(p))) { row.push({ ch: MARK.treasure[mode], tone: "treasure" }); continue; }
      if (x === run.layout.exit.x && y === run.layout.exit.y) { row.push({ ch: MARK.stairs[mode], tone: "stairs" }); continue; }
      const cell = terrainCell(env, p, ascii);
      row.push(live ? cell : { ch: cell.ch, tone: "remembered" });
    }
    rows.push(row);
  }
  return rows;
}

/** Label drawn for each combatant: the hero is `@`, companions `1`..`9`, foes `A`..`Z`. Stable for the fight. */
export function combatLabels(s: CombatState): Map<string, string> {
  const out = new Map<string, string>();
  let ally = 0;
  let foe = 0;
  for (const c of s.combatants) {
    if (c.kind === "pc") out.set(c.id, "@");
    else if (c.side === "party") out.set(c.id, String(Math.min(9, ++ally)));
    else out.set(c.id, String.fromCharCode(65 + (foe++ % 26)));
  }
  return out;
}

export interface ArenaOverlay {
  /** Cell highlighted by the movement/targeting cursor. */
  readonly cursor?: Pos;
  /** Cells the mover can reach this turn (`posKey`s). */
  readonly reach?: ReadonlySet<string>;
}

/**
 * Arena view for a fight. Foes the hero cannot see are not drawn; the dead are drawn as `%`. The cursor and reachable cells
 * are overlays on top of terrain. `viewer` is the combatant whose eyes count (normally the hero).
 */
export function arenaView(s: CombatState, viewer: Combatant, vp: Viewport, ascii: boolean, overlay: ArenaOverlay = {}): Cell[][] {
  const labels = combatLabels(s);
  const mode = ascii ? "ascii" : "unicode";
  const byPos = new Map<string, Combatant>();
  for (const c of s.combatants) if (c.dead || c.hp > 0 || c.side === "party") byPos.set(posKey(c.pos), c);
  const rows: Cell[][] = [];
  for (let y = vp.y0; y < vp.y0 + vp.h; y++) {
    const row: Cell[] = [];
    for (let x = vp.x0; x < vp.x0 + vp.w; x++) {
      const p = { x, y };
      if (!inBounds(s.env, p)) { row.push({ ch: " ", tone: "blank" }); continue; }
      const key = posKey(p);
      const who = byPos.get(key);
      let cell: Cell;
      if (who && who.dead) cell = { ch: MARK.dead[mode], tone: "dead" };
      else if (who && (who.side === "party" || canSee(s, viewer, who))) {
        cell = { ch: labels.get(who.id) ?? "?", tone: who.id === viewer.id ? "hero" : who.side === "party" ? "ally" : "foe" };
      } else if (overlay.reach?.has(key)) cell = { ch: MARK.reach[mode], tone: "reach" };
      else cell = terrainCell(s.env, p, ascii);
      if (overlay.cursor && overlay.cursor.x === x && overlay.cursor.y === y) cell = { ch: cell.ch === " " ? "+" : cell.ch, tone: "cursor" };
      row.push(cell);
    }
    rows.push(row);
  }
  return rows;
}

/** Fixed-width text bar for hit points: `#` and `-` in ascii mode, blocks otherwise. Pre: max >= 1, width >= 1. */
export function hpBar(current: number, max: number, width: number, ascii: boolean): string {
  if (max < 1 || width < 1) throw new RangeError("hpBar needs max >= 1 and width >= 1");
  const filled = Math.max(0, Math.min(width, Math.round((Math.max(0, current) / max) * width)));
  // A living creature never shows an empty bar, so low HP is distinguishable from death.
  const shown = current > 0 && filled === 0 ? 1 : filled;
  const [on, off] = ascii ? ["#", "-"] : ["█", "░"];
  return (on as string).repeat(shown) + (off as string).repeat(width - shown);
}
