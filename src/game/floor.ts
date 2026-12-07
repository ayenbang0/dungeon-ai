/**
 * One dungeon floor for the run: layout from the generator, monsters waiting in their rooms (each at its own cell), treasure,
 * hidden traps from the DMG trap tables, and the campaign villain's lair on the last floor. One job: build a fresh FloorState.
 */
import type { Monster } from "../data/schema.js";
import type { Character } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import { type Layout, type Room, generateLayout, generateWorld, roomCenter } from "../engine/dungeon.js";
import { adjustedXp, monsterXp } from "../engine/encounters.js";
import { type Environment, type Pos, TERRAIN, type TerrainKind, posKey } from "../engine/environment.js";
import { populate } from "../engine/populate.js";
import type { Rng } from "../engine/rng.js";
import { classifyEncounter, crValue, partyThreshold } from "../engine/tables.js";
import type { FloorEncounter, FloorState, Trap } from "./state.js";
import { landmarksFor } from "./landmarks.js";
import { planSurface } from "./world.js";

export const FLOOR_WIDTH = 64;
export const FLOOR_HEIGHT = 32;

const standable = (env: Environment, p: Pos): boolean => {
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

/** Dice for a trap at `danger` for a party of `level`, read from the DMG "Damage Severity by Level" table in the rules data. */
export function trapDamage(data: GameData, danger: "Setback" | "Dangerous" | "Deadly", level: number): string | null {
  const table = data.rules.list().flatMap((r) => r.tables).find((t) => /damage severity by level/i.test(t.name));
  if (!table) return null;
  const col = table.columns.findIndex((c) => c.toLowerCase() === danger.toLowerCase());
  if (col < 0) return null;
  const row = table.rows.find((r) => {
    const m = /(\d+)\D+(\d+)/.exec(r[0] ?? "");
    return m ? level >= Number(m[1]) && level <= Number(m[2]) : false;
  });
  const dice = row?.[col]?.trim();
  return dice && /^\d+d\d+$/.test(dice) ? dice : null;
}

/** Save DC range for a trap danger level from the DMG "Trap Save DCs and Attack Bonuses" table ([min, max] DC, [min, max] attack). */
export function trapNumbers(data: GameData, danger: "Setback" | "Dangerous" | "Deadly"): { dc: [number, number]; attack: [number, number] } | null {
  const table = data.rules.list().flatMap((r) => r.tables).find((t) => /trap save dcs/i.test(t.name));
  const row = table?.rows.find((r) => (r[0] ?? "").toLowerCase() === danger.toLowerCase());
  if (!row) return null;
  const dc = /(\d+)\D+(\d+)/.exec(row[1] ?? "");
  const atk = /(\d+)\D+(\d+)/.exec(row[2] ?? "");
  if (!dc || !atk) return null;
  return { dc: [Number(dc[1]), Number(dc[2])], attack: [Number(atk[1]), Number(atk[2])] };
}

function placeTraps(data: GameData, rng: Rng, layout: Layout, level: number, depth: number, taken: Set<string>): Trap[] {
  const danger = depth <= 2 ? "Setback" : "Dangerous";
  const nums = trapNumbers(data, danger);
  if (!nums) return [];
  const dice = trapDamage(data, danger, level);
  const traps: Trap[] = [];
  const rooms = layout.rooms.filter((r) => r.role === "trapped" || (r.role !== "entrance" && rng.next() < 0.15));
  for (const room of rooms) {
    const cells: Pos[] = [];
    for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) if (standable(layout.env, { x, y }) && !taken.has(posKey({ x, y }))) cells.push({ x, y });
    for (let i = room.role === "trapped" ? rng.int(1, 2) : 1; i > 0 && cells.length > 0; i--) {
      const p = cells.splice(rng.int(0, cells.length - 1), 1)[0] as Pos;
      taken.add(posKey(p));
      const kind = dice && rng.next() < 0.5 ? "darts" : "pit";
      traps.push({
        pos: p, kind, dc: rng.int(nums.dc[0], nums.dc[1]), saveDc: rng.int(nums.dc[0], nums.dc[1]), attackBonus: rng.int(nums.attack[0], nums.attack[1]),
        damage: kind === "darts" ? (dice as string) : "", fallFeet: kind === "pit" ? (depth <= 2 ? 10 : 20) : 0, found: false, sprung: false,
      });
    }
  }
  return traps;
}

/**
 * The boss for a run, by preference: the campaign villain's own stat block; the strongest creature from the campaign's encounter
 * lists; an evil legendary creature; any evil creature. Each must suit the expected final party level (CR from level-2 to level+3).
 */
export function chooseBoss(data: GameData, rng: Rng, villains: readonly { name: string; monsterStatBlock?: string }[], finalLevel: number, campaignMonsters: readonly string[] = []): { monster: Monster; villain?: string } {
  const maxCr = finalLevel + 3;
  const fits = (m: Monster): boolean => crValue(m.cr) <= maxCr && crValue(m.cr) >= Math.max(1, finalLevel - 2);
  const evil = (m: Monster): boolean => /evil/i.test(m.alignment);
  const byCr = (a: Monster, b: Monster): number => crValue(b.cr) - crValue(a.cr);
  const named = villains
    .map((v) => ({ v, m: data.monsters.find(v.monsterStatBlock ?? v.name) ?? data.monsters.find(v.name) }))
    .filter((x): x is { v: typeof x.v; m: Monster } => x.m !== undefined && fits(x.m))
    .sort((a, b) => byCr(a.m, b.m));
  if (named[0]) return { monster: named[0].m, villain: named[0].v.name };
  const fromCampaign = [...new Set(campaignMonsters)].map((n) => data.monsters.find(n)).filter((m): m is Monster => m !== undefined && fits(m) && !/beast/i.test(m.type)).sort(byCr);
  if (fromCampaign[0]) return { monster: fromCampaign[0] };
  const pool = data.monsters.list().filter(fits);
  for (const tier of [pool.filter((m) => m.legendary && evil(m)), pool.filter(evil), pool]) {
    if (tier.length === 0) continue;
    const top = [...tier].sort(byCr);
    const best = crValue((top[0] as Monster).cr);
    return { monster: rng.pick(top.filter((m) => crValue(m.cr) === best)) };
  }
  const any = [...data.monsters.list()].sort(byCr);
  const m = any.find((x) => crValue(x.cr) <= maxCr) ?? any[any.length - 1];
  if (!m) throw new Error("the monster catalog is empty");
  return { monster: m };
}

export interface CampaignEncounterRef { title: string; monsters: readonly { name: string; count: number }[] }
export interface FloorOptions {
  final: boolean;
  bossName?: string;
  /** Encounters from the campaign chapter this floor stands for; used in place of random groups when they fit the party's XP budget. */
  campaignEncounters?: readonly CampaignEncounterRef[];
  /** The campaign whose underground book locations become landmarks of this floor (none for a free dungeon). */
  campaignId?: string;
  /** The run's last floor, used to pick the campaign chapter for this floor. */
  finalDepth?: number;
  /** The dungeon's look (a side dungeon's or gate's own theme); alternates with depth when omitted. */
  theme?: "dungeon" | "cave";
}

/**
 * Builds floor `depth` for `party`. Post: the party stands on distinct free cells around `layout.start`; every encounter has one
 * standable cell per monster inside or near its room; the final floor's exit room is the boss lair (no stairs lead further).
 */
export function makeFloor(data: GameData, rng: Rng, party: readonly Character[], depth: number, opts: FloorOptions): FloorState {
  const layout = generateLayout(rng, { width: FLOOR_WIDTH, height: FLOOR_HEIGHT, rooms: 8 + Math.min(4, depth), theme: opts.theme ?? (depth % 2 === 0 ? "cave" : "dungeon") });
  const levels = party.map((c) => c.level);
  const pop = populate(data, rng, layout, levels, depth);
  const taken = new Set<string>([posKey(layout.start), posKey(layout.exit)]);
  const positions = cellsAround(layout.env, layout.start, party.length, new Set(), layout.rooms[0]);
  while (positions.length < party.length) positions.push(...cellsAround(layout.env, layout.start, party.length - positions.length, new Set(positions.map(posKey))));
  for (const p of positions) taken.add(posKey(p));
  for (const t of pop.treasures) taken.add(posKey(t.pos));

  const encounters: FloorEncounter[] = [];
  const addEncounter = (roomId: number, names: string[], difficulty: string, boss: boolean, title?: string): void => {
    const room = layout.rooms[roomId] as Room;
    const cells = cellsAround(layout.env, roomCenter(room), names.length, taken, room);
    if (cells.length < names.length) cells.push(...cellsAround(layout.env, roomCenter(room), names.length - cells.length, new Set([...taken, ...cells.map(posKey)])));
    const foes = names.slice(0, cells.length).map((name, i) => ({ name, pos: cells[i] as Pos }));
    for (const f of foes) taken.add(posKey(f.pos));
    if (foes.length > 0) encounters.push({ roomId, difficulty, foes, cleared: false, boss, spotted: false, ...(title ? { title } : {}) });
  };
  const exitRoom = (layout.rooms[layout.rooms.length - 1] as Room).id;
  const usable = (opts.campaignEncounters ?? []).map((ce) => {
    const monsters = ce.monsters.flatMap((m) => { const mm = data.monsters.find(m.name); return mm ? Array.from({ length: Math.min(m.count, 8) }, () => mm) : []; });
    const complete = ce.monsters.every((m) => data.monsters.find(m.name));
    return { ce, monsters, xp: complete && monsters.length > 0 ? adjustedXp(monsters, levels.length) : Infinity };
  }).filter((x) => x.xp >= partyThreshold(levels, "easy") && x.xp <= partyThreshold(levels, "deadly"));
  for (const e of pop.encounters) {
    if (opts.final && e.roomId === exitRoom) continue;
    if (usable.length > 0 && rng.next() < 0.5) {
      const pick = usable.splice(rng.int(0, usable.length - 1), 1)[0] as (typeof usable)[number];
      addEncounter(e.roomId, pick.monsters.map((m) => m.name), classifyEncounter(pick.xp, levels), false, pick.ce.title);
      continue;
    }
    addEncounter(e.roomId, e.monsterNames, e.difficulty, false);
  }
  if (opts.final && opts.bossName) {
    const boss = data.monsters.require(opts.bossName);
    const names = [boss.name];
    // Guards when the boss alone is below a deadly fight for this party (DMG budget), drawn from the exit room's own encounter.
    const deadly = partyThreshold(levels, "deadly");
    const guards = pop.encounters.find((e) => e.roomId === exitRoom)?.monsterNames ?? [];
    let xp = monsterXp(boss);
    for (const g of guards) {
      const m = data.monsters.find(g);
      if (!m || names.length >= 3 || xp + monsterXp(m) > deadly) continue;
      names.push(m.name);
      xp += monsterXp(m);
    }
    addEncounter(exitRoom, names, "deadly", true);
  }
  const traps = placeTraps(data, rng, layout, Math.max(...levels), depth, taken);
  const landmarks = opts.campaignId ? landmarksFor(data, { campaignId: opts.campaignId, finalDepth: opts.finalDepth ?? depth }, depth, layout) : [];
  return {
    depth, layout, encounters, treasures: pop.treasures, explored: "0".repeat(layout.env.width * layout.env.height),
    positions, visitedRooms: [], traps, ...(landmarks.length > 0 ? { landmarks } : {}),
  };
}

/**
 * Builds the surface world (depth 0) for `party`: a 128x64 open, bright overland map with a town in the middle, biomes, roads and
 * the planned places (see `planSurface`): dungeon entrances (exactly one main, whose boss is `o.mainBoss`), teleportation circle
 * pairs, an optional gate, sea and sky places and, in a campaign, the book's places. No monsters, treasure or traps.
 * Post: the party stands on distinct free plaza cells around `layout.start`; `layout.exit` is the main dungeon's entrance cell;
 * `landmarks` holds the town first and then every planned place. Throws RangeError when the map cannot fit the places.
 */
export function makeSurface(data: GameData, rng: Rng, party: readonly Character[], o: { campaignId?: string; mainBoss: string }): FloorState {
  const plan = planSurface(data, rng, { ...(o.campaignId ? { campaignId: o.campaignId } : {}), party, mainBoss: o.mainBoss });
  const layout = generateWorld(rng, { sites: plan.wishes });
  const positions = cellsAround(layout.env, layout.start, party.length, new Set());
  if (positions.length < party.length) throw new Error("the town plaza has no room for the party");
  return {
    depth: 0, layout, encounters: [], treasures: [], explored: "0".repeat(layout.env.width * layout.env.height),
    positions, visitedRooms: [], traps: [], landmarks: plan.landmarks(layout),
  };
}

/** The room containing `p`, if any. */
export function roomAt(layout: Layout, p: Pos): Room | undefined {
  return layout.rooms.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);
}
