/**
 * Dice expressions ("2d6+3", "1d20-1", "7") parsed and rolled deterministically from an Rng.
 */
import type { Rng } from "./rng.js";

export interface ParsedDice {
  readonly count: number;
  readonly sides: number; // 0 when the expression is a flat number
  readonly modifier: number;
}

export interface RollResult {
  readonly expression: string;
  readonly rolls: readonly number[];
  readonly modifier: number;
  readonly total: number;
}

const DICE_RE = /^(\d+)(?:d(\d+))?([+-]\d+)?$/;

/**
 * Parses "NdS[+/-M]" or a flat number. Throws Error for anything else, for N=0 with sides,
 * and for sides=0 ("2d0") or counts above 1000.
 */
export function parseDice(expression: string): ParsedDice {
  const m = DICE_RE.exec(expression.trim());
  if (!m) throw new Error(`invalid dice expression: "${expression}"`);
  const [, first, sides, mod] = m;
  if (sides === undefined) {
    if (mod !== undefined) throw new Error(`invalid dice expression: "${expression}"`);
    return { count: 0, sides: 0, modifier: Number(first) };
  }
  const count = Number(first);
  const s = Number(sides);
  if (count < 1 || count > 1000) throw new Error(`dice count out of range in "${expression}"`);
  if (s < 1) throw new Error(`dice sides out of range in "${expression}"`);
  return { count, sides: s, modifier: mod === undefined ? 0 : Number(mod) };
}

/** Rolls an expression. Pre: valid per parseDice (throws otherwise). Post: total = sum(rolls)+modifier. */
export function roll(expression: string, rng: Rng): RollResult {
  const p = parseDice(expression);
  const rolls: number[] = [];
  for (let i = 0; i < p.count; i++) rolls.push(rng.int(1, p.sides));
  return { expression, rolls, modifier: p.modifier, total: rolls.reduce((a, b) => a + b, 0) + p.modifier };
}

/** Rolls a d20 with advantage state: returns the kept die and both dice. */
export function rollD20(rng: Rng, mode: "normal" | "advantage" | "disadvantage" = "normal"): { kept: number; dice: readonly number[] } {
  const a = rng.int(1, 20);
  if (mode === "normal") return { kept: a, dice: [a] };
  const b = rng.int(1, 20);
  return { kept: mode === "advantage" ? Math.max(a, b) : Math.min(a, b), dice: [a, b] };
}

/** Doubles dice counts for a critical hit ("2d6+3" -> "4d6+3"); flat modifier is not doubled. */
export function critDice(expression: string): string {
  const p = parseDice(expression);
  if (p.sides === 0) return expression;
  const mod = p.modifier === 0 ? "" : p.modifier > 0 ? `+${p.modifier}` : `${p.modifier}`;
  return `${p.count * 2}d${p.sides}${mod}`;
}

/** Average of an expression (floor), as printed in stat blocks. */
export function averageDice(expression: string): number {
  const p = parseDice(expression);
  return Math.floor((p.count * (p.sides + 1)) / 2 + p.modifier);
}
