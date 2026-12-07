/**
 * Free standing cells on a floor. One job: find walkable, hazard-free cells near a point (for the party, monsters and people).
 */
import type { Npc } from "./state.js";
import type { FloorState } from "./state.js";
import type { Room } from "../engine/dungeon.js";
import { type Environment, type Pos, TERRAIN, type TerrainKind, posKey } from "../engine/environment.js";

/** True when `p` is on the map and plain walkable floor (no hazard, water, difficult ground or sight blocker). */
export const standable = (env: Environment, p: Pos): boolean => {
  if (p.x < 0 || p.y < 0 || p.x >= env.width || p.y >= env.height) return false;
  const t = TERRAIN[env.cells[p.y * env.width + p.x] as TerrainKind];
  return t.passable && !t.onEnter && !t.swim && t.moveCost === 1 && !t.opaque;
};

/**
 * Up to `n` free standable cells closest to `center` (breadth-first over passable cells), skipping `taken`. May return fewer
 * when the area is cramped.
 */
export function cellsAround(env: Environment, center: Pos, n: number, taken: ReadonlySet<string>, within?: Room): Pos[] {
  const out: Pos[] = [];
  const seen = new Set<string>([posKey(center)]);
  const queue: Pos[] = [center];
  const inRoom = (p: Pos): boolean => !within || (p.x >= within.x && p.x < within.x + within.w && p.y >= within.y && p.y < within.y + within.h);
  while (queue.length > 0 && out.length < n) {
    const p = queue.shift() as Pos;
    if (standable(env, p) && !taken.has(posKey(p)) && inRoom(p)) out.push(p);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]] as const) {
      const q = { x: p.x + dx, y: p.y + dy };
      const k = posKey(q);
      if (seen.has(k) || q.x < 0 || q.y < 0 || q.x >= env.width || q.y >= env.height) continue;
      if (!TERRAIN[env.cells[q.y * env.width + q.x] as TerrainKind].passable) continue;
      seen.add(k);
      queue.push(q);
    }
  }
  return out;
}

/** The people on a floor (saves from before NPCs have none). */
export const npcsOf = (f: FloorState): readonly Npc[] => f.npcs ?? [];

/** The person standing on `p` of the floor, if any. */
export const npcAt = (f: FloorState, p: Pos): Npc | undefined => f.npcs?.find((n) => n.pos.x === p.x && n.pos.y === p.y);

/** "x,y" keys of the cells people stand on. */
export const npcCells = (f: FloorState): Set<string> => new Set(npcsOf(f).map((n) => posKey(n.pos)));
