/**
 * Treasure generation. One job: roll coins and items for a defeated encounter or a treasure room from the loaded item catalog,
 * by tier of play (levels 1-4, 5-10, 11-16, 17-20) with the DMG rarity ladder. Deterministic per rng.
 */
import type { Item } from "../data/schema.js";
import type { GameData } from "./data.js";
import type { Rng } from "./rng.js";
import { crValue } from "./tables.js";

export type Rarity = NonNullable<Item["rarity"]>;
export interface Treasure { cp: number; items: Item[] }

export const tierOfLevel = (level: number): 0 | 1 | 2 | 3 => (level <= 4 ? 0 : level <= 10 ? 1 : level <= 16 ? 2 : 3);

/** Rarity weights (percent) for a magic item at each tier of play. */
const RARITY_BY_TIER: readonly (readonly [Rarity, number][])[] = [
  [["common", 60], ["uncommon", 35], ["rare", 5]],
  [["common", 20], ["uncommon", 50], ["rare", 27], ["very rare", 3]],
  [["uncommon", 20], ["rare", 50], ["very rare", 27], ["legendary", 3]],
  [["rare", 25], ["very rare", 50], ["legendary", 25]],
];

/** Individual-treasure coin value in copper by monster CR band (in the spirit of the DMG table: ~ CR-scaled gp). */
export function coinsForCr(rng: Rng, cr: string): number {
  const v = crValue(cr);
  if (v <= 4) return rng.int(1, 6) * 10 + rng.int(0, 30) * 10 + rng.int(0, 5) * 100;
  if (v <= 10) return rng.int(2, 12) * 100 + rng.int(0, 6) * 1000;
  if (v <= 16) return rng.int(4, 24) * 1000 + rng.int(0, 6) * 10_000;
  return rng.int(2, 12) * 10_000 + rng.int(1, 6) * 100_000;
}

function weightedRarity(rng: Rng, tier: 0 | 1 | 2 | 3): Rarity {
  const table = RARITY_BY_TIER[tier] as readonly [Rarity, number][];
  let roll = rng.int(1, 100);
  for (const [r, w] of table) { if (roll <= w) return r; roll -= w; }
  return (table[table.length - 1] as [Rarity, number])[0];
}

/** One random magic item of the rolled rarity; falls back to the nearest rarity below that has stock. Null when the catalog has no rarity-tagged items. */
export function rollMagicItem(data: GameData, rng: Rng, tier: 0 | 1 | 2 | 3): Item | null {
  const ladder: Rarity[] = ["common", "uncommon", "rare", "very rare", "legendary"];
  const magic = data.items.list().filter((i) => i.rarity && ladder.includes(i.rarity));
  if (magic.length === 0) return null;
  for (let idx = ladder.indexOf(weightedRarity(rng, tier)); idx >= 0; idx--) {
    const pool = magic.filter((i) => i.rarity === ladder[idx]);
    if (pool.length > 0) return rng.pick(pool);
  }
  return rng.pick(magic);
}

/** Loot dropped by a defeated group: coins per monster, plus a magic item with 10% chance per monster at/above CR 1 (capped at one). */
export function lootForMonsters(data: GameData, rng: Rng, crs: readonly string[], partyLevel: number): Treasure {
  let cp = 0;
  for (const cr of crs) cp += coinsForCr(rng, cr);
  const items: Item[] = [];
  const strong = crs.some((cr) => crValue(cr) >= 1);
  if (strong && rng.next() < 0.1 * Math.min(3, crs.length)) { const it = rollMagicItem(data, rng, tierOfLevel(partyLevel)); if (it) items.push(it); }
  return { cp, items };
}

/** A treasure room's hoard: scaled coins, 1-3 magic items, and a couple of mundane goods. */
export function hoard(data: GameData, rng: Rng, partyLevel: number, depth: number): Treasure {
  const tier = tierOfLevel(partyLevel);
  const cp = (rng.int(2, 8) * 100 + depth * 150) * (tier + 1) * (tier + 1) * 10;
  const items: Item[] = [];
  for (let i = rng.int(1, 3); i > 0; i--) { const it = rollMagicItem(data, rng, tier); if (it) items.push(it); }
  const mundane = data.items.list().filter((i) => !i.rarity && i.cost && i.cost.amount > 0 && i.kind !== "service" && i.kind !== "food-lodging" && i.kind !== "mount" && i.kind !== "vehicle");
  for (let i = rng.int(1, 2); i > 0 && mundane.length > 0; i--) items.push(rng.pick(mundane));
  return { cp, items };
}
