/**
 * Path of the Battlerager (SCAG p.121-122). "Spiked armor" is the Spiked Armor item worn as armor ("bb-spiked").
 *
 * - Battlerager Armor: while raging in spiked armor, a bonus action makes one melee weapon attack with the spikes against a target
 *   within 5 ft: Strength to hit (proficient) and to damage, 1d4 piercing (rage damage applies, as to any Strength melee weapon
 *   attack). The 3 piercing damage on a grapple made with the Attack action is not wired: the engine has no grapple action.
 * - Reckless Abandon: using Reckless Attack while raging gives temporary hit points equal to the Constitution modifier (minimum
 *   1); those left when the rage ends vanish. Granted at the first attack of a turn with Reckless Attack on.
 * - Battlerager Charge: the Dash action as a bonus action while raging.
 * - Spiked Retribution: while raging, not incapacitated and in spiked armor, a creature within 5 ft that hits the barbarian with a
 *   melee attack takes 3 piercing damage.
 */
import { type AttackOption, type Combatant, type CombatState, attackBlockedReason, conscious, effectiveSpeed, enemiesOf, isIncapacitated, log, resolveAttack } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, dropTags, feet, fx, hasF, mod, tag } from "../kit.js";
import { giveTemp, need, pay, raging, withMod } from "./common.js";

const spiked = (h: Combatant): boolean => h.effects.includes("bb-spiked");
/** The armor spikes as a weapon (SCAG p.121). */
function spikes(h: Combatant): AttackOption {
  const str = mod(h, "str");
  return { name: "Armor Spikes", kind: "attack", melee: true, ranged: false, reach: 5, rangeNormal: 0, rangeLong: 0, toHit: str + h.proficiency, damage: [{ dice: withMod("1d4", str), type: "piercing" }], magical: false, weapon: true, ability: "str" };
}
const spikeTargets = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => feet(h, e) <= 5 && attackBlockedReason(s, h, e, spikes(h)) === null);

export const battlerager: SubclassHooks = {
  tags(data, ch) { return ch.equipment.armor && /^spiked armor\b/i.test(data.items.find(ch.equipment.armor)?.name ?? ch.equipment.armor) ? ["bb-spiked"] : []; },

  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Battlerager Armor")) rows.push({ id: "sub-armor-spikes", name: "Armor spikes", cost: "bonus", target: "foe", detail: "one melee attack with your armor spikes: 1d4 piercing", blocked: why([h.turn.bonus, "no bonus action left"], [raging(h), "only while raging"], [spiked(h), "wear spiked armor"], [spikeTargets(s, h).length > 0, "no foe within 5 ft"]) });
    if (hasF(h, "Battlerager Charge")) rows.push({ id: "sub-battlerager-charge", name: "Battlerager Charge", cost: "bonus", target: "none", detail: "Dash as a bonus action while raging", blocked: why([h.turn.bonus, "no bonus action left"], [raging(h), "only while raging"]) });
    return rows;
  },
  targets(s, h, id) { return id === "sub-armor-spikes" ? spikeTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id === "sub-armor-spikes") {
      const t = target as Combatant;
      need(spiked(h), "wear spiked armor");
      pay(h, "bonus");
      resolveAttack(ctx, s, h, t, spikes(h));
      return;
    }
    if (id === "sub-battlerager-charge") {
      pay(h, "bonus");
      h.turn.movement += effectiveSpeed(h);
      log(s, `${h.name} charges (Battlerager Charge).`, "move");
      fx(s, h, "Battlerager Charge", "move");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  // Reckless Abandon: temporary hit points when Reckless Attack is used while raging (once per turn, at the first attack).
  beforeRoll(_ctx, s, h, attacker) {
    if (attacker.id !== h.id || !hasF(h, "Reckless Abandon") || !raging(h) || !h.effects.includes("reckless") || h.flags.includes("turn:bb-abandon")) return;
    h.flags.push("turn:bb-abandon");
    const n = Math.max(1, mod(h, "con"));
    if (giveTemp(s, h, n, "Reckless Abandon")) { dropTags(h, (e) => e.startsWith("bb-abandon:")); h.effects.push(`bb-abandon:${n}`); }
  },
  rageEnd(s, h) {
    const n = tag(h, "bb-abandon:");
    if (n === undefined) return;
    dropTags(h, (e) => e.startsWith("bb-abandon:"));
    // What is left of them vanishes; a larger amount from elsewhere that replaced them stays.
    if (h.temp > 0 && h.temp <= Number(n)) { h.temp = 0; log(s, `${h.name}'s reckless vigor fades.`, "info"); }
  },

  // Spiked Retribution.
  whenHit(ctx, s, h, attacker, target, opt) {
    if (target.id !== h.id || attacker.id === h.id || !hasF(h, "Spiked Retribution") || !raging(h) || !spiked(h) || isIncapacitated(h)) return;
    if (!opt.melee || feet(attacker, h) > 5 || feet(attacker, h) > opt.reach || attacker.dead) return;
    dealDamage(ctx, s, h, attacker, "3", "piercing", "Spiked Retribution", { magical: false });
  },

  aiBefore(_ctx, s, h, usable, tryUse) {
    // Charge when no foe is within reach of a normal move.
    if (usable("sub-battlerager-charge") && !enemiesOf(s, h).some((e) => conscious(e) && feet(h, e) <= h.turn.movement + 5)) tryUse("sub-battlerager-charge");
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-armor-spikes")) return;
    const t = spikeTargets(s, h).filter(conscious).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-armor-spikes", { targetId: t.id });
  },
};
