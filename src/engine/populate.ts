/**
 * Fills a generated floor with encounters and treasure. One job: given a `Layout`, party levels and depth, decide which rooms
 * hold which monsters (by name, so saves stay small) and which hold loot. Deterministic per rng; reads `data` only.
 */
import type { Layout, Room, RoomRole } from "./dungeon.js";
import { roomCenter } from "./dungeon.js";
import { buildEncounter } from "./encounters.js";
import type { GameData } from "./data.js";
import { type Treasure, hoard } from "./loot.js";
import type { Rng } from "./rng.js";
import type { Pos } from "./environment.js";
import type { Difficulty } from "./tables.js";

export interface PlacedEncounter { roomId: number; pos: Pos; monsterNames: string[]; difficulty: string; cleared: boolean }
export interface PlacedTreasure { roomId: number; pos: Pos; cp: number; itemNames: string[]; taken: boolean }
export interface Population { encounters: PlacedEncounter[]; treasures: PlacedTreasure[] }

/** Difficulty by dungeon depth: early floors easy/medium, deeper floors harder; boss-like deadly rooms appear below depth 3. */
export function difficultyFor(depth: number, role: RoomRole, rng: Rng): Difficulty {
  if (role === "exit") return depth >= 3 ? "deadly" : "hard";
  const r = rng.next() + depth * 0.08;
  return r < 0.4 ? "easy" : r < 0.8 ? "medium" : r < 1.15 ? "hard" : "deadly";
}

const treasureToNames = (t: Treasure): string[] => t.items.map((i) => i.name);

/**
 * Populates `layout`. Lairs and the exit room get encounters; shrines/trapped/empty rooms get an encounter 25% of the time;
 * treasure rooms get a hoard. The entrance room is always safe. Throws only if the monster catalog is empty.
 */
export function populate(data: GameData, rng: Rng, layout: Layout, levels: readonly number[], depth: number): Population {
  const level = Math.max(...levels);
  const encounters: PlacedEncounter[] = [];
  const treasures: PlacedTreasure[] = [];
  for (const room of layout.rooms as Room[]) {
    const wantsFight = room.role === "lair" || room.role === "exit" || ((room.role === "shrine" || room.role === "trapped" || room.role === "empty" || room.role === "flooded") && rng.next() < 0.25);
    if (wantsFight) {
      const difficulty = difficultyFor(depth, room.role, rng);
      const enc = buildEncounter(data, rng, levels, difficulty, { environments: room.role === "flooded" ? ["swamp", "coastal", "underwater"] : ["underdark", "dungeon", "urban", "any"] });
      encounters.push({ roomId: room.id, pos: roomCenter(room), monsterNames: enc.monsters.map((m) => m.name), difficulty: enc.difficulty, cleared: false });
    }
    if (room.role === "treasure") {
      const t = hoard(data, rng, level, depth);
      treasures.push({ roomId: room.id, pos: roomCenter(room), cp: t.cp, itemNames: treasureToNames(t), taken: false });
    }
  }
  return { encounters, treasures };
}
