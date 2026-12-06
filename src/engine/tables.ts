/**
 * Fixed 5e numeric tables (PHB/DMG) used by the engine: ability modifiers, proficiency bonus, XP thresholds, CR→XP,
 * encounter-difficulty thresholds and multipliers, coin conversion.
 */
import type { Ability } from "../data/schema.js";

/** Ability modifier = floor((score-10)/2). Pre: score integer 1..30. Throws RangeError otherwise. */
export function abilityMod(score: number): number {
  if (!Number.isInteger(score) || score < 1 || score > 30) throw new RangeError(`ability score out of range: ${score}`);
  return Math.floor((score - 10) / 2);
}

/** Proficiency bonus for total character level 1..20 (or monster CR-derived level). */
export function proficiencyBonus(level: number): number {
  if (!Number.isInteger(level) || level < 1 || level > 20) throw new RangeError(`level out of range: ${level}`);
  return 2 + Math.floor((level - 1) / 4);
}

/** XP needed to reach each level (index 0 = level 1). PHB "Character Advancement". */
export const XP_FOR_LEVEL: readonly number[] = [0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

/** Level (1..20) for an XP total. Pre: xp >= 0. */
export function levelForXp(xp: number): number {
  if (xp < 0 || !Number.isFinite(xp)) throw new RangeError(`bad xp: ${xp}`);
  let lvl = 1;
  for (let i = 0; i < XP_FOR_LEVEL.length; i++) if (xp >= (XP_FOR_LEVEL[i] as number)) lvl = i + 1;
  return lvl;
}

/** Challenge rating string → numeric value (1/8 → 0.125). Throws on unknown CR. */
export function crValue(cr: string): number {
  if (/^\d+$/.test(cr)) return Number(cr);
  const m = /^1\/(2|4|8)$/.exec(cr);
  if (!m) throw new Error(`invalid CR "${cr}"`);
  return 1 / Number(m[1]);
}

/** CR → XP (DMG/MM table). */
export const XP_BY_CR: Readonly<Record<string, number>> = {
  "0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900,
  "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000, "16": 15000,
  "17": 18000, "18": 20000, "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000, "24": 62000,
  "25": 75000, "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000,
};

export type Difficulty = "easy" | "medium" | "hard" | "deadly";
export const DIFFICULTIES: readonly Difficulty[] = ["easy", "medium", "hard", "deadly"];

/** DMG "XP Thresholds by Character Level": [easy, medium, hard, deadly], index 0 = level 1. */
export const XP_THRESHOLDS: readonly (readonly [number, number, number, number])[] = [
  [25, 50, 75, 100], [50, 100, 150, 200], [75, 150, 225, 400], [125, 250, 375, 500], [250, 500, 750, 1100],
  [300, 600, 900, 1400], [350, 750, 1100, 1700], [450, 900, 1400, 2100], [550, 1100, 1600, 2400], [600, 1200, 1900, 2800],
  [800, 1600, 2400, 3600], [1000, 2000, 3000, 4500], [1100, 2200, 3400, 5100], [1250, 2500, 3800, 5700], [1400, 2800, 4300, 6400],
  [1600, 3200, 4800, 7200], [2000, 3900, 5900, 8800], [2100, 4200, 6300, 9500], [2400, 4900, 7300, 10900], [2800, 5700, 8500, 12700],
];

/** DMG encounter multiplier by number of monsters, shifted for party size (<3 members: next higher; ≥6: next lower). */
export function encounterMultiplier(monsterCount: number, partySize: number): number {
  if (monsterCount < 1) throw new RangeError("monsterCount must be >= 1");
  const steps = [1, 1.5, 2, 2.5, 3, 4];
  let idx = monsterCount === 1 ? 0 : monsterCount === 2 ? 1 : monsterCount <= 6 ? 2 : monsterCount <= 10 ? 3 : monsterCount <= 14 ? 4 : 5;
  if (partySize < 3) idx = Math.min(steps.length - 1, idx + 1);
  else if (partySize >= 6) idx = Math.max(0, idx - 1);
  return steps[idx] as number;
}

/** Sum of party thresholds for a difficulty. Pre: levels non-empty, each 1..20. */
export function partyThreshold(levels: readonly number[], difficulty: Difficulty): number {
  if (levels.length === 0) throw new RangeError("party must not be empty");
  const col = DIFFICULTIES.indexOf(difficulty);
  return levels.reduce((sum, l) => {
    const row = XP_THRESHOLDS[l - 1];
    if (!row) throw new RangeError(`level out of range: ${l}`);
    return sum + (row[col] as number);
  }, 0);
}

/** Classifies an encounter given adjusted XP; returns "trivial" below easy. */
export function classifyEncounter(adjustedXp: number, levels: readonly number[]): Difficulty | "trivial" {
  let result: Difficulty | "trivial" = "trivial";
  for (const d of DIFFICULTIES) if (adjustedXp >= partyThreshold(levels, d)) result = d;
  return result;
}

export const COIN_CP = { cp: 1, sp: 10, ep: 50, gp: 100, pp: 1000 } as const;
export type Coin = keyof typeof COIN_CP;

/** Converts an amount in a coin unit to copper pieces (rounded up when fractional). */
export function toCopper(amount: number, unit: Coin): number {
  return Math.ceil(amount * COIN_CP[unit] - 1e-9);
}

/** Formats copper as "12 gp 5 sp 3 cp" (omitting zero parts; "0 cp" when empty). */
export function formatCopper(cp: number): string {
  if (!Number.isInteger(cp) || cp < 0) throw new RangeError(`bad copper: ${cp}`);
  if (cp === 0) return "0 cp";
  const parts: string[] = [];
  let rest = cp;
  for (const u of ["pp", "gp", "sp", "cp"] as const) {
    const n = Math.floor(rest / COIN_CP[u]);
    if (n > 0) parts.push(`${n} ${u}`);
    rest -= n * COIN_CP[u];
  }
  return parts.join(" ");
}

export const ABILITY_ORDER: readonly Ability[] = ["str", "dex", "con", "int", "wis", "cha"];
export const STANDARD_ARRAY: readonly number[] = [15, 14, 13, 12, 10, 8];

/** PHB point-buy cost of one score (8..15). Throws outside the range. */
export function pointBuyCost(score: number): number {
  const costs: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
  const c = costs[score];
  if (c === undefined) throw new RangeError(`point buy score out of range: ${score}`);
  return c;
}

/** The 18 skills with their governing ability (PHB). */
export const SKILLS: Readonly<Record<string, Ability>> = {
  "acrobatics": "dex", "animal handling": "wis", "arcana": "int", "athletics": "str", "deception": "cha", "history": "int",
  "insight": "wis", "intimidation": "cha", "investigation": "int", "medicine": "wis", "nature": "int", "perception": "wis",
  "performance": "cha", "persuasion": "cha", "religion": "int", "sleight of hand": "dex", "stealth": "dex", "survival": "wis",
};
