/**
 * Path of the Ancestral Guardian (XGtE p.9-10).
 *
 * - Ancestral Protectors: while raging, the first creature the barbarian hits with an attack on its turn is hindered until the
 *   start of the barbarian's next turn: disadvantage on attack rolls against anyone but the barbarian, and a creature other than
 *   the barbarian that it hits with an attack resists that attack's damage. It ends early when the rage ends.
 * - Spirit Shield: while raging, when another creature it can see within 30 ft takes damage, its reaction reduces that damage by
 *   2d6 (3d6 at 10th level, 4d6 at 14th). Used for allies only, automatically.
 * - Vengeful Ancestors: when Spirit Shield reduces the damage of an attack, the attacker takes force damage equal to the damage
 *   prevented.
 * - Consult the Spirits: augury and clairvoyance, outside a fight.
 *
 * Which damage comes from an attack: while a creature's attack is resolving it carries the flag "bb-atk:<target id>" (set when its
 * attack roll is made, cleared when the attack has resolved, after a spell, and at the end of the turn).
 */
import { type Combatant, canSee, log } from "../../combat.js";
import { roll } from "../../dice.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, dropTags, feet, hasF, hostile, isTurnOf, lvl, oncePerTurn, reacts } from "../kit.js";
import { raging } from "./common.js";

const MARK = (h: Combatant): string => `bb-ancestral@${h.id}`;
const attacking = (a: Combatant, t: Combatant): boolean => a.flags.includes(`bb-atk:${t.id}`);
const clearAttack = (a: Combatant): void => { a.flags = a.flags.filter((f) => !f.startsWith("bb-atk:")); };

export const ancestralGuardian: SubclassHooks = {
  // Notes which creature an attack is aimed at, so the damage hooks know it is an attack's damage.
  toHit(_ctx, _s, h, attacker, target) {
    if (hasF(h, "Ancestral Protectors")) { clearAttack(attacker); attacker.flags.push(`bb-atk:${target.id}`); }
    return 0;
  },
  onMiss(_ctx, _s, _h, attacker) { clearAttack(attacker); },
  afterCast(_ctx, _s, _h, caster) { clearAttack(caster); },
  anyTurnEnd(_ctx, _s, _h, actor) { clearAttack(actor); },

  whenHit(_ctx, s, h, attacker, target) {
    clearAttack(attacker);
    // Ancestral Protectors: the first creature hit with an attack on the barbarian's turn.
    if (attacker.id !== h.id || !hasF(h, "Ancestral Protectors") || !raging(h) || !isTurnOf(s, h) || target.id === h.id) return;
    if (!oncePerTurn(s, h, "bb-ancestral")) return;
    if (target.dead) return;
    target.effects.push(MARK(h));
    log(s, `Spectral warriors hinder ${target.name} (Ancestral Protectors).`, "condition");
  },

  attackMods(_s, h, attacker, target) {
    if (attacker.effects.includes(MARK(h)) && raging(h) && target.id !== h.id) return { dis: [`${h.name}'s ancestral protectors`] };
  },

  resists(_s, h, target, _type, info) {
    const by = info.by;
    return Boolean(by && target.id !== h.id && raging(h) && by.effects.includes(MARK(h)) && attacking(by, target));
  },

  // Spirit Shield, and Vengeful Ancestors on the attacker.
  damageTaken(ctx, s, h, target, amount, _type, info) {
    if (!hasF(h, "Spirit Shield") || !raging(h) || target.id === h.id || target.side !== h.side || amount <= 0) return amount;
    if (feet(h, target) > 30 || !canSee(s, h, target) || !reacts(h)) return amount;
    h.turn.reaction = false;
    const n = lvl(h) >= 14 ? 4 : lvl(h) >= 10 ? 3 : 2;
    const r = roll(`${n}d6`, ctx.rng);
    const prevented = Math.min(amount, r.total);
    log(s, `${h.name}'s ancestral spirits shield ${target.name} (−${r.total}).`, "info", [{ kind: "damage", label: "Spirit Shield", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
    const by = info.by;
    if (hasF(h, "Vengeful Ancestors") && by && prevented > 0 && hostile(h, by) && !by.dead && attacking(by, target)) dealDamage(ctx, s, h, by, String(prevented), "force", "Vengeful Ancestors");
    return amount - prevented;
  },

  turnStart(_ctx, s, h) { for (const c of s.combatants) dropTags(c, (e) => e === MARK(h)); },
  rageEnd(s, h) { for (const c of s.combatants) dropTags(c, (e) => e === MARK(h)); },
};
