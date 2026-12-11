/**
 * School of Abjuration (PHB p.115-116).
 * - Arcane Ward (2nd): casting an abjuration spell of 1st level or higher raises a ward with hit points equal to twice the wizard
 *   level + Intelligence modifier, once per long rest; it takes the wizard's damage first and later abjuration spells restore twice
 *   their level. The ward lasts until a long rest, so its hit points travel between fights as a pool ("Arcane Ward HP"); the
 *   "Arcane Ward" pool (1 per long rest) records that it was created.
 * - Projected Ward (6th): a reaction when a creature the wizard can see within 30 feet takes damage: the ward absorbs it.
 * - Spell Resistance (14th): advantage on saves against spells and resistance to the damage of spells.
 * Abjuration Savant is outside a fight; Improved Abjuration adds to the ability checks of counterspell and dispel magic, which the
 * engine does not roll.
 */
import { type Combatant, type CombatState, canSee, log } from "../../combat.js";
import { abilityMod } from "../../tables.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { feet, fx, hasF, hasPool, left, lvl, mod, reacts, spend } from "../kit.js";
import { school, spellSource, subHas } from "./shared.js";

const WARD = "Arcane Ward";
const WARD_HP = "Arcane Ward HP";

/** Arcane Ward (PHB p.115): hit points equal to twice the wizard level + Intelligence modifier. */
const wardMax = (c: Combatant): number => Math.max(0, 2 * lvl(c) + mod(c, "int"));
/** The ward has been created since the last long rest (it may be at 0 hit points and still be recharged). */
const wardUp = (c: Combatant): boolean => hasF(c, "Arcane Ward") && hasPool(c, WARD) && left(c, WARD) === 0;
const wardHp = (c: Combatant): number => left(c, WARD_HP);

/** The ward soaks `amount` damage meant for `who`; returns what gets through. */
function soak(s: CombatState, h: Combatant, who: Combatant, amount: number, how: string): number {
  const take = Math.min(wardHp(h), amount);
  h.uses[`feat:${WARD_HP}`] = wardHp(h) - take;
  log(s, `${h.name}'s Arcane Ward${how} absorbs ${take} damage${who.id !== h.id ? ` meant for ${who.name}` : ""} (ward ${wardHp(h)}/${wardMax(h)}).`, "info");
  fx(s, h, "Arcane Ward", "defend", { target: who, outcome: "buffed" });
  return amount - take;
}

export const abjuration: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    if (!subHas(data, ch, "Arcane Ward")) return {};
    return { [WARD]: { max: 1, per: "long" }, [WARD_HP]: { max: Math.max(0, 2 * ch.level + abilityMod(ch.abilities.int)), per: "long" } };
  },

  afterCast(_ctx, s, h, caster, spell, info) {
    if (caster.id !== h.id || !hasF(h, "Arcane Ward") || school(spell) !== "abjuration" || spell.level < 1) return;
    if (!wardUp(h)) {
      if (left(h, WARD) < 1) return;
      // Arcane Ward (PHB p.115): created at full hit points, once per long rest.
      spend(h, WARD);
      h.uses[`feat:${WARD_HP}`] = wardMax(h);
      log(s, `${h.name} weaves an Arcane Ward from ${spell.name} (${wardMax(h)} HP).`, "spell");
      fx(s, h, "Arcane Ward", "buff", { target: h, outcome: "buffed" });
      return;
    }
    // Recharged by twice the spell's level (the slot level when upcast, PHB p.201), up to its maximum.
    const before = wardHp(h);
    h.uses[`feat:${WARD_HP}`] = Math.min(wardMax(h), before + 2 * info.slotLevel);
    if (wardHp(h) > before) log(s, `${spell.name} restores ${wardHp(h) - before} hit points to ${h.name}'s Arcane Ward (${wardHp(h)}/${wardMax(h)}).`, "spell");
  },

  damageTaken(_ctx, s, h, target, amount) {
    if (!wardUp(h) || wardHp(h) <= 0 || amount <= 0) return amount;
    if (target.id === h.id) return soak(s, h, h, amount, "");
    // Projected Ward (PHB p.116): a reaction for a creature the wizard can see within 30 feet. Spent on allies only, and only on a
    // blow worth a reaction (5 or more damage, or enough to drop them).
    if (!hasF(h, "Projected Ward") || target.side !== h.side || !reacts(h) || feet(h, target) > 30 || !canSee(s, h, target)) return amount;
    if (amount < 5 && amount < target.hp + target.temp) return amount;
    h.turn.reaction = false;
    return soak(s, h, target, amount, " (Projected Ward)");
  },

  // Spell Resistance (PHB p.116): advantage on saving throws against spells. A spell's save is magical and labelled "... save vs
  // <spell>" with a spell some combatant casts (magical monster actions that are not spells do not count)...
  saveAdvantage(s, h, c, _ability, info) {
    if (c.id !== h.id || !hasF(h, "Spell Resistance") || !info.magic) return false;
    const name = / save vs (.+)$/.exec(info.label)?.[1]?.toLowerCase();
    return name !== undefined && s.combatants.some((x) => x.spells.some((n) => n.toLowerCase() === name));
  },
  // ...and resistance against the damage of spells.
  resists(_s, h, target, _type, info) { return target.id === h.id && hasF(h, "Spell Resistance") && spellSource(info) !== undefined; },
};
