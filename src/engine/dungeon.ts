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
  /** Surface maps only: where each requested landmark stands (see `generateTown`). */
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

/** Where a named place from `TownOptions.landmarks` ended up on the generated surface map. */
export interface LandmarkSite {
  name: string;
  domain: LandmarkDomain;
  /** Standing cell: the clearing's centre (overland), the shore cell (sea) or the viewpoint (sky). */
  pos: Pos;
  /** Overland clearings: the index in `Layout.rooms`. */
  roomId?: number;
}

export interface TownOptions { width?: number; height?: number; landmarks?: readonly { name: string; domain: LandmarkDomain }[] }

/**
 * Generates the overland surface map (default 96x48), deterministic per seed. A bright, clear "street" map: a town in the middle
 * (central plaza with a statue and lantern, a tavern, a market, a temple and houses, each walled with one open door facing the plaza)
 * inside open wilderness (single trees, hills as boulders, foliage, a stream, a pond, roads). The last room is a small stone ruin at
 * the town edge whose centre is `exit` (the dungeon stairs). Each `opts.landmarks` entry gets a site in `Layout.sites`: overland
 * ones a small ruined clearing (role "landmark", after the town buildings and before the ruin), sea ones a shore cell on a coast along
 * the east edge (water beyond), sky ones a clear viewpoint cell. `start` is a plaza cell.
 * Post: every door, site and `exit` are reachable from `start` (floodReach); `start` and `exit` are plain floor; at least 3 rooms.
 * Throws RangeError for a map under 32x16, a wish that is not a surface domain, or a map too cramped for the town and the landmarks.
 */
export function generateTown(rng: Rng, opts: TownOptions = {}): Layout {
  const width = opts.width ?? 96;
  const height = opts.height ?? 48;
  if (width < 32 || height < 16) throw new RangeError("town must be at least 32x16");
  const wishes = opts.landmarks ?? [];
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

  // The town sits in a region at most 64x32 in the middle of the land.
  const regionW = Math.min(land, 64), regionH = Math.min(height, 32);
  const regionX = Math.floor((land - regionW) / 2), regionY = Math.floor((height - regionH) / 2);
  const region: Room = { id: -1, x: regionX, y: regionY, w: regionW, h: regionH, role: "empty" };
  const centre: Pos = { x: regionX + Math.floor(regionW / 2), y: regionY + Math.floor(regionH / 2) };
  const plazaW = regionW >= 48 ? 9 : 5, plazaH = regionH >= 24 ? 5 : 3;
  const plaza: Room = { id: -1, x: centre.x - Math.floor(plazaW / 2), y: centre.y - Math.floor(plazaH / 2), w: plazaW, h: plazaH, role: "empty" };

  // The ruin goes first, on the east or west edge of the town.
  let ruin: Room | undefined;
  for (let attempt = 0; attempt < 80 && !ruin; attempt++) {
    const x = rng.next() < 0.5 ? rng.int(regionX + regionW - 9, regionX + regionW - 6) : rng.int(regionX + 3, regionX + 6);
    const cand: Room = { id: 0, x, y: rng.int(regionY + 3, regionY + regionH - 6), w: 3, h: 3, role: "ruin" };
    if (!overlaps(cand, plaza, 3)) ruin = cand;
  }
  if (!ruin) throw new RangeError("could not fit the ruin; enlarge the town");

  const wanted = rng.int(5, 8);
  const maxW = regionW >= 48 ? 9 : 6, maxH = regionH >= 24 ? 6 : 4;
  const buildings: Room[] = [];
  for (let attempt = 0; attempt < wanted * 60 && buildings.length < wanted; attempt++) {
    const w = rng.int(5, maxW), h = rng.int(4, maxH);
    const cand: Room = { id: 0, x: rng.int(regionX + 3, regionX + regionW - w - 4), y: rng.int(regionY + 3, regionY + regionH - h - 4), w, h, role: "house" };
    if (overlaps(cand, plaza, 3) || overlaps(cand, ruin, 4) || buildings.some((b) => overlaps(cand, b, 4))) continue;
    buildings.push(cand);
  }
  if (buildings.length < 3) throw new RangeError("could not fit a tavern, market and temple; enlarge the town");
  buildings.sort((a, b) => a.x - b.x || a.y - b.y);
  const pool: RoomRole[] = ["tavern", "market", "temple", ...new Array<RoomRole>(buildings.length - 3).fill("house")];
  for (const b of buildings) b.role = pool.splice(rng.int(0, pool.length - 1), 1)[0] as RoomRole;

  // Overland landmarks: small ruined clearings in the wilderness outside the town region.
  const wild: Room[] = [];
  const landmarkRoom: (Room | undefined)[] = [];
  for (const wish of wishes) {
    if (wish.domain !== "overland") { landmarkRoom.push(undefined); continue; }
    const fits = (c: Room): boolean => !overlaps(c, region, 2) && !overlaps(c, ruin, 4) && !buildings.some((b) => overlaps(c, b, 4)) && !wild.some((b) => overlaps(c, b, 4));
    let spot: Room | undefined;
    for (let attempt = 0; attempt < 120 && !spot; attempt++) {
      const cand: Room = { id: 0, x: rng.int(3, land - 6), y: rng.int(3, height - 6), w: 3, h: 3, role: "landmark" };
      if (fits(cand)) spot = cand;
    }
    for (let y = 3; y <= height - 6 && !spot; y++) for (let x = 3; x <= land - 6 && !spot; x++) {
      const cand: Room = { id: 0, x, y, w: 3, h: 3, role: "landmark" };
      if (fits(cand)) spot = cand;
    }
    if (!spot) throw new RangeError(`could not fit the landmark ${wish.name}; enlarge the town`);
    wild.push(spot);
    landmarkRoom.push(spot);
  }
  const rooms: Room[] = [...buildings, ...wild, ruin];
  rooms.forEach((r, i) => { r.id = i; });

  const lights: Environment["lights"] = [];
  const doors: Pos[] = [];
  const fronts: Pos[] = [];
  for (const r of rooms) {
    for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
      set(x, y, x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h ? "wall" : "floor");
    }
    // One open door in the wall side that faces the plaza.
    const dx = centre.x - (r.x + r.w / 2), dy = centre.y - (r.y + r.h / 2);
    const horizontal = Math.abs(dx) > Math.abs(dy);
    const door: Pos = horizontal
      ? { x: dx > 0 ? r.x + r.w : r.x - 1, y: rng.int(r.y, r.y + r.h - 1) }
      : { x: rng.int(r.x, r.x + r.w - 1), y: dy > 0 ? r.y + r.h : r.y - 1 };
    const doorIn: Pos = { x: Math.min(r.x + r.w - 1, Math.max(r.x, door.x)), y: Math.min(r.y + r.h - 1, Math.max(r.y, door.y)) };
    set(door.x, door.y, "door-open");
    doors.push(door);
    fronts.push(horizontal ? { x: door.x + Math.sign(dx), y: door.y } : { x: door.x, y: door.y + Math.sign(dy) });

    const innerCells: Pos[] = [];
    for (let y = r.y + 1; y < r.y + r.h - 1; y++) for (let x = r.x + 1; x < r.x + r.w - 1; x++) innerCells.push({ x, y });
    const scatter = (from: Pos[], kind: TerrainKind, count: number): void => { for (let i = 0; i < count && from.length > 0; i++) { const p = rng.pick(from); set(p.x, p.y, kind); } };
    const brokenWalls = (): void => {
      const ring: Pos[] = [];
      for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
        if ((x < r.x || x >= r.x + r.w || y < r.y || y >= r.y + r.h) && !(x === door.x && y === door.y)) ring.push({ x, y });
      }
      scatter(ring, "rubble", 2);
    };
    switch (r.role) {
      case "tavern": scatter(innerCells, "furniture", rng.int(4, 6)); break;
      case "market": scatter(innerCells, "furniture", rng.int(3, 5)); break;
      case "temple": {
        const c = { x: r.x + Math.floor(r.w / 2), y: r.y + Math.floor(r.h / 2) };
        if (innerCells.some((p) => p.x === c.x && p.y === c.y)) { set(c.x, c.y, "brazier"); lights.push(lightOf("brazier", `brazier-${r.id}`, c)); }
        break;
      }
      case "house": scatter(innerCells, "furniture", rng.int(1, 3)); break;
      case "ruin":
        // Broken walls and fallen stone around the stairs; the centre (the stairs) stays clear floor.
        brokenWalls();
        scatter([{ x: r.x, y: r.y }, { x: r.x + r.w - 1, y: r.y + r.h - 1 }], "rubble", 1);
        break;
      case "landmark": {
        // A ruined clearing with a brazier in a corner away from the door; the centre stays clear floor.
        brokenWalls();
        const corners = [{ x: r.x, y: r.y }, { x: r.x + r.w - 1, y: r.y }, { x: r.x, y: r.y + r.h - 1 }, { x: r.x + r.w - 1, y: r.y + r.h - 1 }];
        const corner = corners.find((p) => !(p.x === doorIn.x && p.y === doorIn.y)) as Pos;
        set(corner.x, corner.y, "brazier");
        break;
      }
      default: break;
    }
  }
  const start: Pos = { x: centre.x, y: centre.y + 1 };
  const exit = roomCenter(ruin);
  set(exit.x, exit.y, "floor");
  set(centre.x, centre.y, "statue");

  const nearBuilding = (p: Pos): boolean => inside(plaza, p, 1) || rooms.some((r) => inside(r, p, 2));
  const reserved = new Set<string>();

  // Sites for every wish, in wish order.
  const sites: LandmarkSite[] = [];
  let seaIndex = 0;
  for (const [i, wish] of wishes.entries()) {
    if (wish.domain === "overland") {
      const room = landmarkRoom[i] as Room;
      sites.push({ name: wish.name, domain: "overland", pos: roomCenter(room), roomId: room.id });
    } else if (wish.domain === "sea") {
      const pos: Pos = { x: land, y: Math.round((height * (seaIndex + 1)) / (seaWishes.length + 1)) };
      seaIndex++;
      set(pos.x, pos.y, "floor");
      reserved.add(posKey(pos));
      sites.push({ name: wish.name, domain: "sea", pos });
    } else if (wish.domain === "sky") {
      // A clear viewpoint in the open north of the town where the sky is visible.
      let pos: Pos | undefined;
      for (let attempt = 0; attempt < 300 && !pos; attempt++) {
        const p = { x: rng.int(3, land - 4), y: rng.int(2, Math.max(3, centre.y - 2)) };
        if (!nearBuilding(p) && !reserved.has(posKey(p)) && at(p.x, p.y) !== "wall") pos = p;
      }
      if (!pos) throw new RangeError(`could not fit a viewpoint for ${wish.name}; enlarge the town`);
      set(pos.x, pos.y, "floor");
      reserved.add(posKey(pos));
      sites.push({ name: wish.name, domain: "sky", pos });
    } else throw new RangeError(`landmark ${wish.name} cannot stand on the surface (${wish.domain})`);
  }

  const blocks = (k: TerrainKind): boolean => k === "tree" || k === "boulder";
  // Single trees and boulders (hills), never touching one another or a building, so no pocket of open ground can be sealed off.
  for (let i = 0, placed = 0, target = Math.floor(land * height * 0.05); i < target * 6 && placed < target; i++) {
    const x = rng.int(2, land - 3), y = rng.int(2, height - 3);
    const kind: TerrainKind = rng.next() < 0.7 ? "tree" : "boulder";
    if (at(x, y) !== "floor" || nearBuilding({ x, y }) || reserved.has(posKey({ x, y }))) continue;
    let touching = false;
    for (let ny = y - 1; ny <= y + 1; ny++) for (let nx = x - 1; nx <= x + 1; nx++) if (blocks(at(nx, ny))) touching = true;
    if (touching) continue;
    set(x, y, kind);
    placed++;
  }
  for (let i = 0, target = Math.floor(land * height * 0.04); i < target; i++) {
    const x = rng.int(2, land - 3), y = rng.int(2, height - 3);
    if (at(x, y) === "floor" && !nearBuilding({ x, y }) && !reserved.has(posKey({ x, y }))) set(x, y, "foliage");
  }
  // A meandering stream top to bottom and a shallow pond (both passable, slow).
  for (let y = 1, x = rng.int(6, land - 7); y < height - 1; y++) {
    x = Math.min(land - 4, Math.max(4, x + rng.int(-1, 1)));
    if (at(x, y) === "floor" && !nearBuilding({ x, y }) && !reserved.has(posKey({ x, y }))) set(x, y, "shallow-water");
  }
  for (let attempt = 0; attempt < 40; attempt++) {
    const px = rng.int(6, land - 7), py = rng.int(4, height - 5);
    if (nearBuilding({ x: px, y: py })) continue;
    for (let y = py - 1; y <= py + 1; y++) for (let x = px - 2; x <= px + 2; x++) {
      if (at(x, y) === "floor" && !nearBuilding({ x, y }) && !reserved.has(posKey({ x, y })) && rng.next() < 0.85) set(x, y, "shallow-water");
    }
    break;
  }

  // Roads: from the plaza to every clearing's door and to every shore, clearing whatever natural growth lies on the way.
  const roadable = new Set<TerrainKind>(["tree", "boulder", "foliage", "shallow-water"]);
  const road = (to: Pos): void => {
    let { x, y } = start;
    const clearCell = (): void => { if (roadable.has(at(x, y)) && x < land) set(x, y, "floor"); };
    while (y !== to.y) { y += Math.sign(to.y - y); clearCell(); }
    while (x !== to.x) { x += Math.sign(to.x - x); clearCell(); }
  };
  for (const r of wild) road(fronts[r.id] as Pos);
  for (const s of sites) if (s.domain === "sea") road(s.pos);

  for (const [i, d] of [...doors.slice(0, 3), doors[doors.length - 1] as Pos].entries()) lights.push(lightOf("lantern", `lantern-door-${i}`, d));
  lights.push(lightOf("lantern", "lantern-plaza", { x: centre.x - 2, y: centre.y }));
  const env: Environment = { width, height, cells, theme: "street", ambient: "bright", weather: "clear", lights, revision: 0 };

  const reach = floodReach(env, start);
  for (const p of [...doors, exit, ...sites.map((s) => s.pos)]) if (!reach.has(posKey(p))) throw new Error(`town generator left ${posKey(p)} unreachable from the plaza`);
  return { env, rooms, start, exit, sites };
}
