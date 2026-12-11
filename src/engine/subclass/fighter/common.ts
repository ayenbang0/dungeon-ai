/**
 * Helpers shared by the Fighter subclass modules: marks that last "until the end of your next turn", bow attacks, the best melee
 * weapon of a combatant, free spaces to teleport or shove to, and the option sets a subclass "knows" (Arcane Shot options, runes).
 *
 * Choices: the game keeps no record of which Arcane Shot options or runes a fighter learned (its subclass data lists every option
 * as a feature), so a fighter knows the book's number of them at its level, taken in the fixed order below. Each order lists only
 * options the engine plays out exactly; the ones it cannot (Cloud Rune, Seeking Arrow, Shadow Arrow) are never picked.
 */
import { type AttackOption, type Combatant, type CombatState, type Pos, alive, distance } from "../../combat.js";
import { hasLineOfSight, inBounds, propsAt, samePos } from "../../environment.js";
import { isTurnOf, lvl } from "../kit.js";

/** A shortbow or longbow attack (Arcane Shot, Curving Shot, Magic Arrow). */
export const isBow = (o: AttackOption): boolean => o.kind === "attack" && Boolean(o.weapon) && !o.melee && /\b(short|long)bow\b/i.test(o.name);

/** The combatant's melee weapon attacks (not the unarmed strike), best to-hit first. */
export function meleeWeapons(c: Combatant): AttackOption[] {
  return c.attacks.filter((o) => o.kind === "attack" && o.weapon && o.melee && !o.offHand && o.name !== "Unarmed Strike").sort((a, b) => b.toHit - a.toHit);
}

/**
 * Marks that last until the end of `h`'s next turn (Eldritch Strike, Unwavering Mark). The tag is `key@h#now` when set during `h`'s
 * own turn (it survives that turn's end once) and `key@h#next` otherwise.
 */
export function markUntilNextTurnEnd(s: CombatState, h: Combatant, t: Combatant, key: string): void {
  t.effects = t.effects.filter((e) => !e.startsWith(`${key}@${h.id}#`));
  t.effects.push(`${key}@${h.id}#${isTurnOf(s, h) ? "now" : "next"}`);
}
export const hasMark = (t: Combatant, h: Combatant, key: string): boolean => t.effects.some((e) => e.startsWith(`${key}@${h.id}#`));
export function dropMark(t: Combatant, h: Combatant, key: string): void { t.effects = t.effects.filter((e) => !e.startsWith(`${key}@${h.id}#`)); }
/** End of `h`'s own turn: marks set before this turn end; marks set during it now end at its next turn's end. */
export function ageMarks(s: CombatState, h: Combatant, key: string): void {
  for (const c of s.combatants) {
    c.effects = c.effects.filter((e) => e !== `${key}@${h.id}#next`).map((e) => (e === `${key}@${h.id}#now` ? `${key}@${h.id}#next` : e));
  }
}

/** A space a creature can be put in: on the map, passable and not occupied by another creature on the battlefield. */
export function freeCell(s: CombatState, p: Pos, except?: Combatant): boolean {
  return inBounds(s.env, p) && propsAt(s.env, p).passable && !s.combatants.some((o) => o !== except && alive(o) && samePos(o.pos, p));
}

/** A space `c` can see within `feet` of `from` that is free (teleports and telekinetic moves). */
export function visibleFreeCell(s: CombatState, c: Combatant, from: Pos, p: Pos, feet: number, mover?: Combatant): boolean {
  return freeCell(s, p, mover) && distance(from, p) <= feet && hasLineOfSight(s.env, c.pos, p);
}

/** The nearest free space to `p` (itself when free), searching outward ring by ring. */
export function nearestFree(s: CombatState, p: Pos, who: Combatant): Pos {
  if (freeCell(s, p, who)) return p;
  for (let r = 1; r < Math.max(s.env.width, s.env.height); r++) {
    const ring: Pos[] = [];
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) ring.push({ x: p.x + dx, y: p.y + dy });
    const hit = ring.find((q) => freeCell(s, q, who));
    if (hit) return hit;
  }
  return p;
}

/** Arcane Shot options a fighter knows, in learning order (XGtE p.29: two at 3rd, one more at 7th, 10th, 15th and 18th). */
export const ARCANE_SHOT_ORDER = ["Bursting Arrow", "Enfeebling Arrow", "Grasping Arrow", "Beguiling Arrow", "Banishing Arrow", "Piercing Arrow"] as const;
export function arcaneShotsKnown(level: number): string[] {
  const n = level >= 18 ? 6 : level >= 15 ? 5 : level >= 10 ? 4 : level >= 7 ? 3 : level >= 3 ? 2 : 0;
  return ARCANE_SHOT_ORDER.slice(0, n);
}

/** Runes a Rune Knight knows (TCE p.44: two at 3rd, three at 7th, four at 10th, five at 15th; Hill and Storm need 7th level). */
export const RUNE_ORDER = ["Fire Rune", "Stone Rune", "Hill Rune", "Frost Rune", "Storm Rune"] as const;
export function runesKnown(level: number): string[] {
  const n = level >= 15 ? 5 : level >= 10 ? 4 : level >= 7 ? 3 : level >= 3 ? 2 : 0;
  return RUNE_ORDER.slice(0, n);
}
export const knowsRune = (c: Combatant, rune: string): boolean => c.sub?.name === "Rune Knight" && runesKnown(lvl(c)).includes(rune);

/** An attack made with a weapon (an unarmed strike is a weapon attack but not a weapon: Fire Rune, Psionic Strike). */
export const withWeapon = (o: AttackOption): boolean => Boolean(o.weapon) && !/unarmed/i.test(o.name);
