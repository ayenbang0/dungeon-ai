/**
 * "Next weapon hit" spells (the smites, Ensnaring Strike, Hail of Thorns, Lightning Arrow, Zephyr Strike).
 * Casting one arms a rider on the caster; the effect lands on the caster's next qualifying weapon attack, not on the caster.
 * Numbers follow the Player's Handbook (pp. 217-290) and Xanathar's Guide (p. 171), checked against the book text.
 */
import type { Ability } from "../data/schema.js";

export type RiderEffect =
  | "push-prone" // Thunderous Smite: pushed 10 ft away and knocked prone on a failed save
  | "frightened" // Wrathful Smite
  | "blinded" // Blinding Smite (repeat Con save at the end of each of its turns)
  | "staggered" // Staggering Smite: disadvantage on attacks and checks, no reactions, until the end of its next turn
  | "burning" // Searing Smite: Con save at the start of each of its turns or 1d6 fire; success ends the spell
  | "visible" // Branding Smite: can't be invisible while the spell lasts
  | "banish" // Banishing Smite: banished if the hit leaves it at 50 HP or fewer
  | "vines" // Ensnaring Strike: Str save or restrained, 1d6 piercing at the start of each of its turns
  | "burst" // Hail of Thorns: target and each creature within 5 ft make a Dex save, half on success
  | "lightning" // Lightning Arrow: replaces the weapon's damage; half on a miss; Dex save burst within 10 ft
  | "zephyr"; // Zephyr Strike: advantage on the attack, +30 ft speed this turn, no opportunity attacks while it lasts

export interface RiderSpec {
  /** Which weapon attacks set it off. */
  weapon: "melee" | "ranged" | "any";
  /** Extra damage the hit deals (dice doubled on a crit, like any attack damage). */
  dice?: string;
  type?: string;
  /** Dice added per slot level above the spell's level. */
  perSlot?: string;
  /** Most dice the extra damage can reach. */
  maxDice?: number;
  save?: Ability;
  effect: RiderEffect;
  /** Area dice for burst effects (Lightning Arrow's 2d8 around the target). */
  areaDice?: string;
  radius?: number;
  /** The spell keeps going (and keeps concentration) after the hit. */
  lingers: boolean;
}

export const RIDERS: Record<string, RiderSpec> = {
  "searing smite": { weapon: "melee", dice: "1d6", type: "fire", perSlot: "1d6", save: "con", effect: "burning", lingers: true },
  "thunderous smite": { weapon: "melee", dice: "2d6", type: "thunder", save: "str", effect: "push-prone", lingers: false },
  "wrathful smite": { weapon: "melee", dice: "1d6", type: "psychic", save: "wis", effect: "frightened", lingers: true },
  "branding smite": { weapon: "any", dice: "2d6", type: "radiant", perSlot: "1d6", effect: "visible", lingers: true },
  "blinding smite": { weapon: "melee", dice: "3d8", type: "radiant", save: "con", effect: "blinded", lingers: true },
  "staggering smite": { weapon: "melee", dice: "4d6", type: "psychic", save: "wis", effect: "staggered", lingers: false },
  "banishing smite": { weapon: "any", dice: "5d10", type: "force", effect: "banish", lingers: true },
  "ensnaring strike": { weapon: "any", dice: "1d6", type: "piercing", perSlot: "1d6", save: "str", effect: "vines", lingers: true },
  "hail of thorns": { weapon: "ranged", dice: "1d10", type: "piercing", perSlot: "1d10", maxDice: 6, save: "dex", effect: "burst", radius: 5, lingers: false },
  "lightning arrow": { weapon: "ranged", dice: "4d8", type: "lightning", perSlot: "1d8", save: "dex", effect: "lightning", areaDice: "2d8", radius: 10, lingers: false },
  "zephyr strike": { weapon: "any", dice: "1d8", type: "force", effect: "zephyr", lingers: true },
};

export const riderSpec = (spell: string): RiderSpec | undefined => RIDERS[spell.toLowerCase()];

/** Dice for `base` cast with a slot `slot` levels where the spell is `level`, adding `per` per level above, capped at `max` dice. */
export function scaleRiderDice(base: string, per: string | undefined, level: number, slot: number, max?: number): string {
  const m = /^(\d+)d(\d+)$/.exec(base);
  if (!m) return base;
  let n = Number(m[1]);
  const pm = per ? /^(\d+)d(\d+)$/.exec(per) : null;
  if (pm && pm[2] === m[2]) n += Number(pm[1]) * Math.max(0, slot - level);
  if (max !== undefined) n = Math.min(n, max);
  return `${n}d${m[2]}`;
}

/** The rider tag a cast leaves on the caster: "rider:<Spell>:<slot>:<dc>". */
export const riderTag = (spell: string, slot: number, dc: number): string => `rider:${spell}:${slot}:${dc}`;

export function parseRiderTag(tag: string): { spell: string; slot: number; dc: number } | null {
  const m = /^rider:([^:]+):(\d+):(\d+)$/.exec(tag);
  return m ? { spell: m[1] as string, slot: Number(m[2]), dc: Number(m[3]) } : null;
}
