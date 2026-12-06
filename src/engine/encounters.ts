/**
 * Encounter building with the DMG XP-budget method. One job: pick a monster group from the loaded catalog whose adjusted XP
 * lands in the requested difficulty band for a party. Deterministic per rng; reads only `data.monsters`.
 */
import type { Monster } from "../data/schema.js";
import type { GameData } from "./data.js";
import type { Rng } from "./rng.js";
import { type Difficulty, classifyEncounter, encounterMultiplier, partyThreshold, XP_BY_CR } from "./tables.js";

export interface Encounter { monsters: Monster[]; adjustedXp: number; difficulty: Difficulty | "trivial" }

export interface EncounterOptions {
  /** Only monsters whose `environments` include one of these (case-insensitive substring); monsters with no environments always qualify. */
  environments?: readonly string[];
  /** Only these creature types (e.g. "undead"). */
  types?: readonly string[];
}

export const monsterXp = (m: Monster): number => m.xp ?? XP_BY_CR[m.cr] ?? 0;

/** Adjusted XP of a group (raw XP times the DMG multiplier for group size and party size). */
export function adjustedXp(monsters: readonly Monster[], partySize: number): number {
  if (monsters.length === 0) return 0;
  return monsters.reduce((s, m) => s + monsterXp(m), 0) * encounterMultiplier(monsters.length, partySize);
}

function eligible(data: GameData, o: EncounterOptions): Monster[] {
  const envs = o.environments?.map((e) => e.toLowerCase());
  const types = o.types?.map((t) => t.toLowerCase());
  return data.monsters.list().filter((m) => {
    if (monsterXp(m) <= 0) return false;
    if (types && !types.some((t) => m.type.toLowerCase().includes(t))) return false;
    if (envs && m.environments.length > 0 && !m.environments.some((me) => envs.some((e) => me.toLowerCase().includes(e)))) return false;
    return true;
  });
}

/**
 * Builds an encounter for `levels` at `difficulty`. Strategy: try several random group shapes (one boss, a pack of one kind,
 * a leader with minions) and keep the one whose adjusted XP is closest to the band's target without exceeding the next band.
 * Throws Error when no monster qualifies. Post: at least one monster; `difficulty` is the real classification of the result.
 */
export function buildEncounter(data: GameData, rng: Rng, levels: readonly number[], difficulty: Difficulty, o: EncounterOptions = {}): Encounter {
  const pool = eligible(data, o);
  if (pool.length === 0) throw new Error("no monsters match the encounter filters");
  const target = partyThreshold(levels, difficulty);
  const size = levels.length;
  let best: Monster[] | null = null;
  let bestGap = Infinity;
  const consider = (group: Monster[]): void => {
    const gap = Math.abs(adjustedXp(group, size) - target);
    if (gap < bestGap) { bestGap = gap; best = group; }
  };
  for (let attempt = 0; attempt < 60; attempt++) {
    const m = rng.pick(pool);
    const each = monsterXp(m);
    const shape = rng.int(0, 2);
    if (shape === 0) consider([m]);
    else if (shape === 1) {
      // Pack of one kind sized to the budget.
      let n = 1;
      while (n < 12 && adjustedXp(Array<Monster>(n + 1).fill(m), size) <= target * 1.15) n++;
      consider(Array<Monster>(n).fill(m));
    } else {
      // Leader plus cheaper minions from the same pool.
      const minions = pool.filter((x) => monsterXp(x) > 0 && monsterXp(x) * 4 <= each);
      if (minions.length === 0) { consider([m]); continue; }
      const minion = rng.pick(minions);
      const group = [m];
      while (group.length < 10 && adjustedXp([...group, minion], size) <= target * 1.15) group.push(minion);
      consider(group);
    }
  }
  const monsters = best as Monster[] | null;
  if (!monsters) throw new Error("encounter builder produced nothing");
  const adj = adjustedXp(monsters, size);
  return { monsters, adjustedXp: adj, difficulty: classifyEncounter(adj, levels) };
}
