/**
 * Procedural dungeon floors. One job: turn a seed into a connected floor layout (rooms, corridors, doors, decor, lights, stairs)
 * as a plain `Environment` plus room metadata. No game data is needed here; `populate.ts` fills the rooms with monsters and loot.
 * Everything is deterministic per seed and serializable.
 */
import { type Environment, type Pos, type TerrainKind, TERRAIN, lightOf, posKey } from "./environment.js";
import type { Rng } from "./rng.js";

export type RoomRole = "entrance" | "exit" | "lair" | "treasure" | "shrine" | "flooded" | "trapped" | "empty";

export interface Room {
  id: number;
  /** Interior rectangle (all floor at generation, before decor). */
  x: number; y: number; w: number; h: number;
  role: RoomRole;
}

export interface Layout {
  env: Environment;
  rooms: Room[];
  /** Where the party arrives. */
  start: Pos;
  /** Stairs down (not a terrain kind: a feature the game checks by position). */
  exit: Pos;
}

export interface LayoutOptions { width?: number; height?: number; rooms?: number; theme?: "dungeon" | "cave" }

export const roomCenter = (r: Room): Pos => ({ x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) });
const inside = (r: Room, p: Pos, margin = 0): boolean => p.x >= r.x - margin && p.x < r.x + r.w + margin && p.y >= r.y - margin && p.y < r.y + r.h + margin;

/** True when two rooms are closer than `gap` cells (walls need at least 1 between rooms). */
const overlaps = (a: Room, b: Room, gap: number): boolean => a.x - gap < b.x + b.w && b.x - gap < a.x + a.w && a.y - gap < b.y + b.h && b.y - gap < a.y + a.h;

/**
 * Generates a floor. Post: every room is reachable from `start` through passable cells (closed doors count as passable);
 * `start` and `exit` are floor cells in different rooms; at least 3 rooms exist. Throws RangeError for a map too small to fit 3 rooms.
 */
export function generateLayout(rng: Rng, opts: LayoutOptions = {}): Layout {
  const width = opts.width ?? 64;
  const height = opts.height ?? 32;
  if (width < 24 || height < 16) throw new RangeError("dungeon floor must be at least 24x16");
  const wanted = opts.rooms ?? 9;
  const cells = new Array<TerrainKind>(width * height).fill("wall");
  const at = (x: number, y: number): TerrainKind => cells[y * width + x] as TerrainKind;
  const set = (x: number, y: number, k: TerrainKind): void => { cells[y * width + x] = k; };

  const rooms: Room[] = [];
  for (let attempt = 0; attempt < wanted * 40 && rooms.length < wanted; attempt++) {
    const w = rng.int(4, 11), h = rng.int(4, 8);
    const room: Room = { id: rooms.length, x: rng.int(2, width - w - 3), y: rng.int(2, height - h - 3), w, h, role: "empty" };
    if (rooms.some((r) => overlaps(room, r, 2))) continue;
    rooms.push(room);
  }
  if (rooms.length < 3) throw new RangeError("could not fit three rooms; enlarge the floor");
  rooms.sort((a, b) => a.x - b.x || a.y - b.y).forEach((r, i) => { r.id = i; });

  const carve = (r: Room): void => { for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) set(x, y, "floor"); };
  rooms.forEach(carve);
  const dig = (a: Pos, b: Pos): void => {
    let { x, y } = a;
    const horizontalFirst = rng.next() < 0.5;
    const stepX = (): void => { while (x !== b.x) { x += Math.sign(b.x - x); if (at(x, y) === "wall") set(x, y, "floor"); } };
    const stepY = (): void => { while (y !== b.y) { y += Math.sign(b.y - y); if (at(x, y) === "wall") set(x, y, "floor"); } };
    if (horizontalFirst) { stepX(); stepY(); } else { stepY(); stepX(); }
  };
  for (let i = 1; i < rooms.length; i++) dig(roomCenter(rooms[i - 1] as Room), roomCenter(rooms[i] as Room));
  const extra = Math.max(1, Math.floor(rooms.length / 4));
  for (let i = 0; i < extra; i++) dig(roomCenter(rng.pick(rooms)), roomCenter(rng.pick(rooms)));

  // Doors: a corridor cell directly outside a room, with walls on both sides, becomes a door.
  const isWall = (x: number, y: number): boolean => x < 0 || y < 0 || x >= width || y >= height || at(x, y) === "wall";
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    if (at(x, y) !== "floor" || rooms.some((r) => inside(r, { x, y }))) continue;
    const nearRoom = rooms.some((r) => inside(r, { x, y }, 1));
    const corridorH = isWall(x, y - 1) && isWall(x, y + 1) && !isWall(x - 1, y) && !isWall(x + 1, y);
    const corridorV = isWall(x - 1, y) && isWall(x + 1, y) && !isWall(x, y - 1) && !isWall(x, y + 1);
    if (nearRoom && (corridorH || corridorV) && rng.next() < 0.7) set(x, y, rng.next() < 0.75 ? "door-closed" : "door-open");
  }

  // Roles: first room is the entrance, last the exit; the rest are drawn from a weighted bag.
  const first = rooms[0] as Room, last = rooms[rooms.length - 1] as Room;
  first.role = "entrance";
  last.role = "exit";
  const bag: RoomRole[] = ["lair", "lair", "lair", "treasure", "shrine", "flooded", "trapped", "empty", "empty"];
  for (const r of rooms.slice(1, -1)) r.role = rng.pick(bag);
  // A floor always has at least one treasure room when it has room for one.
  if (rooms.length > 3 && !rooms.some((r) => r.role === "treasure")) (rooms[1 + rng.int(0, rooms.length - 3)] as Room).role = "treasure";

  const lights: Environment["lights"] = [];
  for (const r of rooms) decorate(rng, r, { set, at }, lights);

  const start = roomCenter(first);
  const exit = roomCenter(last);
  // The centre of a room may have been decorated; stairs and arrival need a standable cell.
  for (const p of [start, exit]) set(p.x, p.y, "floor");
  const env: Environment = { width, height, cells, theme: opts.theme ?? "dungeon", ambient: "dark", weather: "clear", lights, revision: 0 };
  return { env, rooms, start, exit };
}

interface Grid { set(x: number, y: number, k: TerrainKind): void; at(x: number, y: number): TerrainKind }

/** Fills a room's interior according to its role. Blockers are only placed off the outer ring so every door stays connected. */
function decorate(rng: Rng, r: Room, g: Grid, lights: Environment["lights"]): void {
  const innerCells: Pos[] = [];
  for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) innerCells.push({ x, y });
  const anyCells: Pos[] = [];
  for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) anyCells.push({ x, y });
  const scatter = (pool: Pos[], kind: TerrainKind, count: number): void => { for (let i = 0; i < count && pool.length > 0; i++) { const p = rng.pick(pool); g.set(p.x, p.y, kind); } };
  const torch = (p: Pos): void => { lights.push(lightOf("torch", `torch-${r.id}-${lights.length}`, p)); };
  switch (r.role) {
    case "entrance": torch({ x: r.x, y: r.y }); break;
    case "exit": torch({ x: r.x + r.w - 1, y: r.y }); scatter(innerCells, "rubble", 2); break;
    case "lair": scatter(innerCells, "pillar", rng.int(0, 2)); scatter(innerCells, "boulder", rng.int(0, 2)); scatter(anyCells, "rubble", rng.int(1, 4)); break;
    case "treasure": scatter(innerCells, "statue", 1); scatter(anyCells, "furniture", rng.int(1, 2)); if (rng.next() < 0.6) { const p = rng.pick(innerCells.length ? innerCells : anyCells); g.set(p.x, p.y, "brazier"); lights.push(lightOf("brazier", `brazier-${r.id}`, p)); } break;
    case "shrine": { const c = { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) }; g.set(c.x, c.y, "brazier"); lights.push(lightOf("brazier", `brazier-${r.id}`, c)); scatter(innerCells, "statue", rng.int(1, 3)); break; }
    case "flooded": scatter(anyCells, "shallow-water", Math.floor(anyCells.length / 2)); scatter(innerCells, "deep-water", Math.floor(innerCells.length / 4)); break;
    case "trapped": scatter(innerCells, "pit", rng.int(1, 3)); scatter(anyCells, "web", rng.int(0, 3)); break;
    case "empty": scatter(anyCells, "rubble", rng.int(0, 2)); if (rng.next() < 0.3) torch({ x: r.x, y: r.y + r.h - 1 }); break;
  }
}

/** Cells reachable from `from` over passable terrain (doors count, deep water counts as passable for swimmers). */
export function floodReach(env: Environment, from: Pos): Set<string> {
  const seen = new Set<string>([posKey(from)]);
  const queue: Pos[] = [from];
  while (queue.length > 0) {
    const p = queue.pop() as Pos;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const n = { x: p.x + dx, y: p.y + dy };
      if (n.x < 0 || n.y < 0 || n.x >= env.width || n.y >= env.height) continue;
      const k = posKey(n);
      if (seen.has(k) || !TERRAIN[env.cells[n.y * env.width + n.x] as TerrainKind].passable) continue;
      seen.add(k);
      queue.push(n);
    }
  }
  return seen;
}
