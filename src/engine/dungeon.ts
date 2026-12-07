/**
 * Procedural dungeon floors. One job: turn a seed into a connected floor layout (rooms, corridors, doors, decor, lights, stairs)
 * as a plain `Environment` plus room metadata. No game data is needed here; `populate.ts` fills the rooms with monsters and loot.
 * Everything is deterministic per seed and serializable.
 */
import { type Environment, type Pos, type TerrainKind, TERRAIN, lightOf, posKey } from "./environment.js";
import type { Rng } from "./rng.js";

export type RoomRole = "entrance" | "exit" | "lair" | "treasure" | "shrine" | "flooded" | "trapped" | "empty" | "tavern" | "market" | "temple" | "house" | "ruin" | "landmark";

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
  /** Surface maps only: where each requested landmark stands (see `generateWorld`). */
  sites?: LandmarkSite[];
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

export type LandmarkDomain = "overland" | "underground" | "sky" | "sea";

/** Where a named place from `WorldOptions.sites` ended up on the generated surface map. */
export interface LandmarkSite {
  name: string;
  domain: LandmarkDomain;
  /** Standing cell: the clearing's centre (overland), the shore cell (sea) or the viewpoint (sky). */
  pos: Pos;
  /** Overland clearings: the index in `Layout.rooms`. */
  roomId?: number;
}

/** A place the surface must hold. `shape` is a decor hint (see SITE_SHAPES; unknown shapes are drawn as "ruin"). */
export interface WorldSiteWish { name: string; domain: LandmarkDomain; kind: "site" | "dungeon" | "portal"; shape?: string }

export interface WorldOptions { width?: number; height?: number; sites: readonly WorldSiteWish[] }

interface SiteShape {
  /** Walls round the 3x3 clearing: all of it (one gap facing the town), only its four corners, or none. */
  ring: "full" | "corners" | "none";
  kind: TerrainKind;
  /** Rubble scattered on a full ring (broken walls). */
  rubble?: number;
  /** Terrain put on the clearing's inner corners (the centre stays clear floor); braziers also light the place. */
  inner: readonly { kind: TerrainKind; n: number }[];
}

const SITE_SHAPES: Readonly<Record<string, SiteShape>> = {
  ruin: { ring: "full", kind: "wall", rubble: 2, inner: [{ kind: "brazier", n: 1 }] },
  cave: { ring: "full", kind: "boulder", inner: [{ kind: "rubble", n: 2 }] },
  tower: { ring: "full", kind: "wall", inner: [{ kind: "brazier", n: 1 }] },
  circle: { ring: "corners", kind: "pillar", inner: [] },
  camp: { ring: "none", kind: "floor", inner: [{ kind: "furniture", n: 2 }, { kind: "brazier", n: 1 }] },
  shrine: { ring: "corners", kind: "statue", inner: [{ kind: "brazier", n: 1 }] },
  grove: { ring: "corners", kind: "tree", inner: [{ kind: "foliage", n: 3 }] },
  stones: { ring: "corners", kind: "boulder", inner: [] },
  farm: { ring: "full", kind: "wall", rubble: 1, inner: [{ kind: "furniture", n: 2 }] },
  graveyard: { ring: "none", kind: "floor", inner: [{ kind: "statue", n: 3 }] },
  wreck: { ring: "full", kind: "wall", rubble: 3, inner: [{ kind: "furniture", n: 2 }] },
  barrow: { ring: "full", kind: "rubble", inner: [{ kind: "rubble", n: 2 }] },
  mine: { ring: "full", kind: "wall", inner: [{ kind: "rubble", n: 3 }, { kind: "brazier", n: 1 }] },
  gate: { ring: "corners", kind: "pillar", inner: [{ kind: "brazier", n: 2 }] },
};

export const SITE_SHAPE_NAMES: readonly string[] = Object.keys(SITE_SHAPES);

type Biome = "grassland" | "forest" | "hills" | "marsh";
const BIOME_POOL: readonly Biome[] = ["grassland", "grassland", "grassland", "forest", "forest", "hills", "marsh"];

/**
 * Generates the overland surface map (default 128x64), deterministic per seed. A bright, clear "street" map: a town in the middle
 * (central plaza with a statue and lantern, a tavern, a market, a temple and houses, each walled with one open door facing the plaza),
 * biomes by region (grassland, forest, hills, marsh; every blocker - tree or boulder - stands alone, never touching another, so open
 * ground cannot be sealed off), roads cleared between the town and every site, and a coast along the east edge when a sea place is wished.
 * Each `opts.sites` entry gets a place in `Layout.sites` (same order): overland ones a 3x3 clearing drawn after its `shape`
 * (role "landmark" rooms after the town buildings), sea ones a shore cell, sky ones a clear viewpoint in the north. Placement rules:
 * circle-shaped wishes pair up in order (1st with 2nd, ...) with the pair on opposite sides of the map, at least 40% of the land
 * width apart; the first "dungeon" wish lies at least a quarter of the land width from the town. `exit` is the first dungeon wish's
 * cell (a plaza-side cell when there is none); `start` is a plaza cell.
 * Post: every door, site and `exit` are reachable from `start` (floodReach); `start` and `exit` are plain floor; at least 3 rooms.
 * Throws RangeError for a map under 64x32, a wish that cannot stand on the surface (underground), or a map too cramped for it all.
 */
export function generateWorld(rng: Rng, opts: WorldOptions): Layout {
  const width = opts.width ?? 128;
  const height = opts.height ?? 64;
  if (width < 64 || height < 32) throw new RangeError("world must be at least 64x32");
  const wishes = opts.sites;
  for (const w of wishes) if (w.domain === "underground") throw new RangeError(`landmark ${w.name} cannot stand on the surface (${w.domain})`);
  const seaWishes = wishes.filter((w) => w.domain === "sea");
  const coast = seaWishes.length > 0 ? 6 : 0;
  const land = width - coast;
  const cells = new Array<TerrainKind>(width * height).fill("floor");
  const at = (x: number, y: number): TerrainKind => cells[y * width + x] as TerrainKind;
  const set = (x: number, y: number, k: TerrainKind): void => { cells[y * width + x] = k; };

  for (let x = 0; x < land; x++) { set(x, 0, "tree"); set(x, height - 1, "tree"); }
  for (let y = 0; y < height; y++) set(0, y, "tree");
  if (coast === 0) for (let y = 0; y < height; y++) set(width - 1, y, "tree");
  // Coast: the shore column at x=land stays floor, then shallows, then deep water out to the map edge.
  for (let y = 0; y < height; y++) for (let x = land + 1; x < width && coast > 0; x++) set(x, y, x <= land + 2 ? "shallow-water" : "deep-water");

  // The town sits in a region in the middle of the land.
  const regionW = Math.min(land, 56), regionH = Math.min(height, 28);
  const regionX = Math.floor((land - regionW) / 2), regionY = Math.floor((height - regionH) / 2);
  const region: Room = { id: -1, x: regionX, y: regionY, w: regionW, h: regionH, role: "empty" };
  const centre: Pos = { x: regionX + Math.floor(regionW / 2), y: regionY + Math.floor(regionH / 2) };
  const plazaW = 9, plazaH = 5;
  const plaza: Room = { id: -1, x: centre.x - Math.floor(plazaW / 2), y: centre.y - Math.floor(plazaH / 2), w: plazaW, h: plazaH, role: "empty" };

  const wanted = rng.int(5, 8);
  const buildings: Room[] = [];
  for (let attempt = 0; attempt < wanted * 60 && buildings.length < wanted; attempt++) {
    const w = rng.int(5, 9), h = rng.int(4, 6);
    const cand: Room = { id: 0, x: rng.int(regionX + 3, regionX + regionW - w - 4), y: rng.int(regionY + 3, regionY + regionH - h - 4), w, h, role: "house" };
    if (overlaps(cand, plaza, 3) || buildings.some((b) => overlaps(cand, b, 4))) continue;
    buildings.push(cand);
  }
  if (buildings.length < 3) throw new RangeError("could not fit a tavern, market and temple; enlarge the world");
  buildings.sort((a, b) => a.x - b.x || a.y - b.y);
  const pool: RoomRole[] = ["tavern", "market", "temple", ...new Array<RoomRole>(buildings.length - 3).fill("house")];
  for (const b of buildings) b.role = pool.splice(rng.int(0, pool.length - 1), 1)[0] as RoomRole;

  // Overland places: 3x3 clearings outside the town region. Hardest constraints first (circles, then the main dungeon).
  const wild: Room[] = [];
  const siteRoom = new Map<number, Room>();
  const circleOrder = new Map<number, number>();
  wishes.forEach((w, i) => { if (w.domain === "overland" && w.shape === "circle") circleOrder.set(i, circleOrder.size); });
  const mainIndex = wishes.findIndex((w) => w.kind === "dungeon");
  const order = wishes.map((_, i) => i).filter((i) => wishes[i]?.domain === "overland").sort((a, b) => {
    const rank = (i: number): number => (circleOrder.has(i) ? 0 : i === mainIndex ? 1 : 2);
    return rank(a) - rank(b) || a - b;
  });
  const fits = (c: Room, gap: number): boolean => !overlaps(c, region, 3) && !wild.some((b) => overlaps(c, b, gap));
  const findSpot = (xr: readonly [number, number], extra: (c: Room) => boolean, what: string): Room => {
    const mk = (x: number, y: number): Room => ({ id: 0, x, y, w: 3, h: 3, role: "landmark" });
    for (let attempt = 0; attempt < 200; attempt++) {
      const c = mk(rng.int(xr[0], xr[1]), rng.int(3, height - 6));
      if (fits(c, 5) && extra(c)) return c;
    }
    for (const [lo, hi, gap] of [[xr[0], xr[1], 3], [3, land - 6, 3]] as const) {
      for (let y = 3; y <= height - 6; y++) for (let x = lo; x <= hi; x++) { const c = mk(x, y); if (fits(c, gap) && extra(c)) return c; }
    }
    throw new RangeError(`could not fit ${what}; enlarge the world`);
  };
  const farEnough = (a: Room, b: Pos | Room, feet: number): boolean => { const p = "w" in b ? roomCenter(b) : b; const c = roomCenter(a); return Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y)) >= feet; };
  for (const i of order) {
    const wish = wishes[i] as WorldSiteWish;
    const k = circleOrder.get(i);
    let spot: Room;
    if (k !== undefined) {
      const mate = k % 2 === 1 ? siteRoom.get([...circleOrder.entries()].find(([, v]) => v === k - 1)?.[0] as number) : undefined;
      const xr: [number, number] = k % 2 === 0 ? [3, Math.floor(land * 0.28)] : [Math.floor(land * 0.72), land - 6];
      spot = findSpot(xr, (c) => !mate || farEnough(c, mate, Math.floor(land * 0.4)), wish.name);
    } else if (i === mainIndex) {
      spot = findSpot([3, land - 6], (c) => farEnough(c, centre, Math.floor(land / 4)), wish.name);
    } else spot = findSpot([3, land - 6], () => true, wish.name);
    wild.push(spot);
    siteRoom.set(i, spot);
  }
  const rooms: Room[] = [...buildings, ...wild];
  rooms.forEach((r, i) => { r.id = i; });

  const lights: Environment["lights"] = [];
  const doors: Pos[] = [];
  const fronts = new Map<number, Pos>();
  for (const r of buildings) {
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      set(x, y, x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h ? "wall" : "floor");
    }
    // One open door in the wall side that faces the plaza.
    const dx = centre.x - (r.x + r.w / 2), dy = centre.y - (r.y + r.h / 2);
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const door: Pos = horizontal
      ? { x: dx > 0 ? r.x + r.w : r.x - 1, y: rng.int(r.y, r.y + r.h - 1) }
      : { x: rng.int(r.x, r.x + r.w - 1), y: dy > 0 ? r.y + r.h : r.y - 1 };
    set(door.x, door.y, "door-open");
    doors.push(door);
    const innerCells: Pos[] = [];
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) innerCells.push({ x, y });
    const scatter = (from: Pos[], kind: TerrainKind, count: number): void => { for (let i = 0; i < count && from.length > 0; i++) { const p = rng.pick(from); set(p.x, p.y, kind); } };
    switch (r.role) {
      case "tavern": scatter(innerCells, "furniture", rng.int(4, 6)); break;
      case "market": scatter(innerCells, "furniture", rng.int(3, 5)); break;
      case "temple": {
        const c = roomCenter(r);
        if (innerCells.some((p) => p.x === c.x && p.y === c.y)) { set(c.x, c.y, "brazier"); lights.push(lightOf("brazier", `brazier-${r.id}`, c)); }
        break;
      }
      default: scatter(innerCells, "furniture", rng.int(1, 3)); break;
    }
  }

  // Draws one clearing after its shape and returns the cell just outside its gap (where a road starts).
  const drawSite = (r: Room, shape: string): Pos => {
    const spec = SITE_SHAPES[shape] ?? (SITE_SHAPES.ruin as SiteShape);
    const dx = centre.x - (r.x + 1), dy = centre.y - (r.y + 1);
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const door: Pos = horizontal ? { x: dx > 0 ? r.x + r.w : r.x - 1, y: r.y + 1 } : { x: r.x + 1, y: dy > 0 ? r.y + r.h : r.y - 1 };
    const front: Pos = horizontal ? { x: door.x + (dx > 0 ? 1 : -1), y: door.y } : { x: door.x, y: door.y + (dy > 0 ? 1 : -1) };
    const ring: Pos[] = [];
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      const outX = x < r.x || x >= r.x + r.w, outY = y < r.y || y >= r.y + r.h;
      if (!outX && !outY) { set(x, y, "floor"); continue; }
      const corner = outX && outY;
      const isDoor = x === door.x && y === door.y;
      set(x, y, spec.ring === "full" && !isDoor ? spec.kind : spec.ring === "corners" && corner ? spec.kind : "floor");
      if (spec.ring === "full" && !corner && !isDoor) ring.push({ x, y });
    }
    if (spec.ring === "full" && spec.kind === "wall") set(door.x, door.y, "door-open");
    for (let i = 0; i < (spec.rubble ?? 0) && ring.length > 0; i++) { const p = ring.splice(rng.int(0, ring.length - 1), 1)[0] as Pos; set(p.x, p.y, "rubble"); }
    const corners: Pos[] = [{ x: r.x, y: r.y }, { x: r.x + r.w - 1, y: r.y }, { x: r.x, y: r.y + r.h - 1 }, { x: r.x + r.w - 1, y: r.y + r.h - 1 }];
    for (const part of spec.inner) {
      for (let i = 0; i < part.n && corners.length > 0; i++) {
        const p = corners.splice(rng.int(0, corners.length - 1), 1)[0] as Pos;
        set(p.x, p.y, part.kind);
        if (part.kind === "brazier") lights.push(lightOf("brazier", `brazier-${r.id}-${i}-${p.x}`, p));
      }
    }
    return front;
  };
  for (const [i, room] of siteRoom) fronts.set(i, drawSite(room, wishes[i]?.shape ?? "ruin"));

  const start: Pos = { x: centre.x, y: centre.y + 1 };
  set(centre.x, centre.y, "statue");

  // Sea and sky places.
  const reserved: Pos[] = [];
  const nearRoom = (p: Pos): boolean => inside(plaza, p, 1) || rooms.some((r) => inside(r, p, 3));
  const sites: LandmarkSite[] = [];
  let seaIndex = 0;
  for (const [i, wish] of wishes.entries()) {
    if (wish.domain === "overland") {
      const room = siteRoom.get(i) as Room;
      sites.push({ name: wish.name, domain: "overland", pos: roomCenter(room), roomId: room.id });
    } else if (wish.domain === "sea") {
      const pos: Pos = { x: land, y: Math.round((height * (seaIndex + 1)) / (seaWishes.length + 1)) };
      seaIndex++;
      set(pos.x, pos.y, "floor");
      reserved.push(pos);
      sites.push({ name: wish.name, domain: "sea", pos });
    } else {
      // A clear viewpoint in the open north of the town where the sky is visible.
      let pos: Pos | undefined;
      for (let attempt = 0; attempt < 400 && !pos; attempt++) {
        const p = { x: rng.int(3, land - 4), y: rng.int(2, Math.max(3, regionY - 3)) };
        if (!nearRoom(p) && !reserved.some((q) => Math.max(Math.abs(q.x - p.x), Math.abs(q.y - p.y)) < 6)) pos = p;
      }
      if (!pos) throw new RangeError(`could not fit a viewpoint for ${wish.name}; enlarge the world`);
      set(pos.x, pos.y, "floor");
      reserved.push(pos);
      sites.push({ name: wish.name, domain: "sky", pos });
    }
  }

  // Cells where no natural growth may stand: round every room (3 cells), the plaza (1) and every reserved viewpoint or shore (1).
  const keep = new Uint8Array(width * height);
  const mark = (x0: number, y0: number, x1: number, y1: number): void => {
    for (let y = Math.max(0, y0); y <= Math.min(height - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(width - 1, x1); x++) keep[y * width + x] = 1;
  };
  for (const r of rooms) mark(r.x - 4, r.y - 4, r.x + r.w + 3, r.y + r.h + 3);
  mark(plaza.x - 1, plaza.y - 1, plaza.x + plaza.w, plaza.y + plaza.h);
  for (const p of reserved) mark(p.x - 1, p.y - 1, p.x + 1, p.y + 1);

  // Biomes: the nearest of a few seeded points decides.
  const anchors = Array.from({ length: Math.max(6, Math.floor((land * height) / 450)) }, () => ({ x: rng.int(0, land - 1), y: rng.int(0, height - 1), biome: rng.pick(BIOME_POOL) }));
  const biomeAt = (x: number, y: number): Biome => {
    let best = anchors[0] as (typeof anchors)[number], bestD = Infinity;
    for (const a of anchors) { const d = (a.x - x) ** 2 + (a.y - y) ** 2; if (d < bestD) { bestD = d; best = a; } }
    return best.biome;
  };
  const blocks = (k: TerrainKind): boolean => k === "tree" || k === "boulder";
  const lone = (x: number, y: number): boolean => {
    for (let ny = y - 1; ny <= y + 1; ny++) for (let nx = x - 1; nx <= x + 1; nx++) if (blocks(at(nx, ny))) return false;
    return true;
  };
  for (let y = 2; y < height - 2; y++) for (let x = 2; x <= land - 3; x++) {
    if (keep[y * width + x] === 1 || at(x, y) !== "floor") continue;
    const r = rng.next();
    switch (biomeAt(x, y)) {
      case "grassland": if (r < 0.025) { if (lone(x, y)) set(x, y, "tree"); } else if (r < 0.07) set(x, y, "foliage"); break;
      case "forest": if (r < 0.3) { set(x, y, lone(x, y) ? "tree" : "foliage"); } else if (r < 0.55) set(x, y, "foliage"); break;
      case "hills": if (r < 0.12) { if (lone(x, y)) set(x, y, "boulder"); } else if (r < 0.15) { if (lone(x, y)) set(x, y, "tree"); } else if (r < 0.22) set(x, y, "rubble"); break;
      case "marsh": if (r < 0.3) set(x, y, "mud"); else if (r < 0.45) set(x, y, "shallow-water"); else if (r < 0.5) set(x, y, "foliage"); else if (r < 0.52 && lone(x, y)) set(x, y, "tree"); break;
    }
  }
  // A few shallow ponds (passable, slow).
  for (let n = rng.int(3, 6); n > 0; n--) {
    const px = rng.int(6, land - 7), py = rng.int(4, height - 5);
    for (let y = py - 1; y <= py + 1; y++) for (let x = px - 2; x <= px + 2; x++) {
      if (keep[y * width + x] !== 1 && !blocks(at(x, y)) && at(x, y) !== "wall" && rng.next() < 0.85) set(x, y, "shallow-water");
    }
  }

  // Roads: each place is joined to the nearest place already on the network (the plaza first), clearing natural growth on the way.
  const roadable = new Set<TerrainKind>(["tree", "boulder", "foliage", "shallow-water", "mud"]);
  const cut = (a: Pos, b: Pos): void => {
    let { x, y } = a;
    const clear = (): void => { if (roadable.has(at(x, y)) && x < land) set(x, y, "floor"); };
    const verticalFirst = rng.next() < 0.5;
    const vertical = (): void => { while (y !== b.y) { y += Math.sign(b.y - y); clear(); } };
    const horizontal = (): void => { while (x !== b.x) { x += Math.sign(b.x - x); clear(); } };
    if (verticalFirst) { vertical(); horizontal(); } else { horizontal(); vertical(); }
  };
  const targets: Pos[] = [];
  for (const [i, s] of sites.entries()) targets.push(s.domain === "overland" ? (fronts.get(i) as Pos) : s.pos);
  const linked = [start];
  const todo = [...targets];
  while (todo.length > 0) {
    let bi = 0, bj = 0, bd = Infinity;
    for (const [i, t] of todo.entries()) for (const [j, n] of linked.entries()) {
      const d = Math.abs(t.x - n.x) + Math.abs(t.y - n.y);
      if (d < bd) { bd = d; bi = i; bj = j; }
    }
    const t = todo.splice(bi, 1)[0] as Pos;
    cut(linked[bj] as Pos, t);
    linked.push(t);
  }

  for (const [i, d] of [...doors.slice(0, 3)].entries()) lights.push(lightOf("lantern", `lantern-door-${i}`, d));
  lights.push(lightOf("lantern", "lantern-plaza", { x: centre.x - 2, y: centre.y }));
  const env: Environment = { width, height, cells, theme: "street", ambient: "bright", weather: "clear", lights, revision: 0 };

  const exit: Pos = mainIndex >= 0 ? (sites[mainIndex] as LandmarkSite).pos : { x: centre.x + 2, y: centre.y + 1 };
  set(start.x, start.y, "floor");
  set(exit.x, exit.y, "floor");
  const reach = floodReach(env, start);
  for (const p of [...doors, exit, ...sites.map((s) => s.pos)]) if (!reach.has(posKey(p))) throw new Error(`world generator left ${posKey(p)} unreachable from the plaza`);
  return { env, rooms, start, exit, sites };
}
