/**
 * Helpers shared by the Rogue subclass modules (rogue/*.ts): Sneak Attack dice, toggles, the end of a one-minute effect and the
 * row builders. Everything here is a function: nothing imported from the engine is used at module load (ESM cycle safety).
 */
import type { Character } from "../../character.js";
import { type Combatant, type CombatState, distance } from "../../combat.js";
import type { GameData } from "../../data.js";
import { hasSubFeature } from "../index.js";

/** The character's own subclass grants `feature` at its level (character-level hooks). */
export const subF = (data: GameData, ch: Character, feature: string): boolean => hasSubFeature(data, ch, feature);

/** Number of Sneak Attack dice from the rogue table ("sneak:5d6" gives 5); 0 without Sneak Attack. */
export const sneakDice = (c: Combatant): number => Number(/^sneak:(\d+)d/.exec(c.effects.find((e) => e.startsWith("sneak:")) ?? "")?.[1] ?? 0);

export function toggleFlag(c: Combatant, f: string): boolean {
  if (c.flags.includes(f)) { c.flags = c.flags.filter((x) => x !== f); return false; }
  c.flags.push(f);
  return true;
}
export function dropFlags(c: Combatant, pred: (f: string) => boolean): void { c.flags = c.flags.filter((f) => !pred(f)); }

/**
 * The last round (inclusive, as ActiveCondition.expiresRound reads it at the end of `t`'s turn) of a one-minute effect that `h`
 * starts now on its own turn: ten rounds, ending when `h`'s turn comes round again. A creature that acts after `h` in the order
 * has its tenth turn in the ninth round from now.
 */
export function minuteEnd(s: CombatState, h: Combatant, t: Combatant): number {
  const ti = s.order.indexOf(t.id), hi = s.order.indexOf(h.id);
  return s.round + (ti > hi ? 9 : 10);
}

/** Feet between two combatants (5-ft grid, diagonals count 5 ft). */
export const ft = (a: Combatant, b: Combatant): number => distance(a.pos, b.pos);
