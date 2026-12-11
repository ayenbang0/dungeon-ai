/**
 * Way of the Drunken Master (XGtE p.33-34): Drunken Technique, Tipsy Sway (Leap to Your Feet, Redirect Attack), Drunkard's Luck,
 * Intoxicated Frenzy. Bonus Proficiencies is not combat. Drunkard's Luck covers attack rolls only: the save hooks can add disadvantage
 * but cannot see or cancel it (see the report).
 */
import { type Combatant, alive, attackBlockedReason, canSee, conscious, distance, enemiesOf, hasCondition, isIncapacitated, log, resolveAttack, rollAndApplyDamage } from "../../combat.js";
import { fx, hasF, hostile, reacts, spend } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { companionReady, ki, optedIn, switchRow, toggleFlag, unarmedOpt } from "./common.js";

/** A creature that the monk could make an unarmed strike against now. */
const strikeable = (s: Parameters<NonNullable<SubclassHooks["flurry"]>>[1], h: Combatant): Combatant[] => {
  const u = unarmedOpt(h);
  return u ? enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && attackBlockedReason(s, h, e, u) === null) : [];
};

export const drunken: SubclassHooks = {
  flurry: (ctx, s, h, target) => {
    // Drunken Technique (XGtE p.33): the benefit of the Disengage action and +10 ft of walking speed until the end of the turn.
    if (hasF(h, "Drunken Technique")) {
      h.turn.disengaged = true;
      h.turn.movement += 10;
      log(s, `${h.name} sways out of reach (Drunken Technique: Disengage, +10 ft).`, "move");
    }
    // Intoxicated Frenzy (XGtE p.34): up to three more Flurry of Blows attacks (five in all), each against a different creature.
    if (!hasF(h, "Intoxicated Frenzy")) return false;
    const u = unarmedOpt(h);
    const foes = strikeable(s, h);
    if (!u || foes.length < 3) return false;
    const order = target && foes.some((f) => f.id === target.id) ? [target, ...foes.filter((f) => f.id !== target.id)] : foes;
    log(s, `${h.name} lurches from foe to foe (Intoxicated Frenzy).`, "info");
    for (const t of order.slice(0, 5)) {
      if (s.over || !alive(h) || isIncapacitated(h)) break;
      if (alive(t) && attackBlockedReason(s, h, t, u) === null) resolveAttack(ctx, s, h, t, u);
    }
    return true;
  },

  rows: (_ctx, _s, h, why) => {
    const rows = [];
    if (hasF(h, "Tipsy Sway")) {
      // Leap to Your Feet (XGtE p.34): stand up from prone for 5 ft of movement instead of half your speed.
      rows.push({ id: "sub-leap", name: "Leap to Your Feet", cost: "free" as const, target: "none" as const, detail: "stand up for 5 ft of movement", blocked: why([hasCondition(h, "prone"), "not prone"], [h.turn.movement >= 5, "not enough movement"]) });
      rows.push(switchRow("sub-redirect", "Redirect Attack", optedIn(h, "redirect"), "reaction, 1 ki: a melee attack that misses you hits a creature of your choice within 5 ft", why));
    }
    if (hasF(h, "Drunkard's Luck")) rows.push(switchRow("sub-drunk-luck", "Drunkard's Luck", optedIn(h, "drunk-luck"), "2 ki: cancel disadvantage on your attack rolls", why));
    return rows;
  },

  use: (_ctx, s, h, id) => {
    switch (id) {
      case "sub-leap": {
        if (!hasCondition(h, "prone")) throw new Error("not prone");
        if (h.turn.movement < 5) throw new Error("not enough movement");
        h.turn.movement -= 5;
        h.conditions = h.conditions.filter((x) => x.name !== "prone");
        log(s, `${h.name} leaps to their feet (Leap to Your Feet).`, "move");
        return;
      }
      case "sub-redirect": { const on = toggleFlag(h, "on:redirect"); log(s, `Redirect Attack ${on ? "on" : "off"}.`, "system"); return; }
      case "sub-drunk-luck": { const on = toggleFlag(h, "on:drunk-luck"); log(s, `Drunkard's Luck ${on ? "on" : "off"}.`, "system"); return; }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  // A companion leaps up at the start of its turn (before the usual stand-up for half its speed).
  turnStart: (_ctx, s, h) => {
    if (!hasF(h, "Tipsy Sway") || h.kind !== "companion" || !hasCondition(h, "prone") || !conscious(h) || isIncapacitated(h) || h.turn.movement < 5) return;
    h.turn.movement -= 5;
    h.conditions = h.conditions.filter((x) => x.name !== "prone");
    log(s, `${h.name} leaps to their feet (Leap to Your Feet).`, "move");
  },

  // Drunkard's Luck (XGtE p.34): 2 ki to cancel disadvantage on an attack roll. When advantage and disadvantage cancelled each other,
  // removing the disadvantage leaves the advantage.
  beforeRoll: (_ctx, s, h, attacker, _t, _opt, m) => {
    if (attacker.id !== h.id || !hasF(h, "Drunkard's Luck") || ki(h) < 2) return;
    const plus = m.reasons.some((r) => r.startsWith("+"));
    const minus = m.reasons.some((r) => r.startsWith("-"));
    const elusive = m.reasons.some((r) => r.startsWith("~elusive"));
    const hasDis = m.disadvantage || (minus && plus && !m.advantage && !elusive);
    if (!hasDis || m.advantage) return;
    if (!(h.kind === "pc" ? optedIn(h, "drunk-luck") : h.kind === "companion" && ki(h) >= 3)) return;
    spend(h, "Ki", 2);
    m.disadvantage = false;
    if (plus && !elusive) m.advantage = true;
    m.reasons.push("+Drunkard's Luck");
    log(s, `${h.name} stumbles into a lucky opening (Drunkard's Luck, 2 ki).`, "info");
  },

  // Redirect Attack (XGtE p.34): a creature misses the monk with a melee attack; 1 ki and the reaction make the attack hit another
  // creature of the monk's choice that it can see within 5 ft (never the attacker; the monk picks a foe).
  onMiss: (ctx, s, h, attacker, target, opt) => {
    if (target.id !== h.id || !opt.melee || !hasF(h, "Tipsy Sway") || !hostile(h, attacker) || !reacts(h) || ki(h) < 1) return;
    if (!(h.kind === "pc" ? optedIn(h, "redirect") : h.kind === "companion")) return;
    if (distance(attacker.pos, h.pos) > opt.reach) return;
    const other = s.combatants.filter((o) => o.id !== attacker.id && o.id !== h.id && hostile(h, o) && alive(o) && o.hp > 0 && distance(h.pos, o.pos) <= 5 && canSee(s, h, o))
      .sort((a, b) => a.hp - b.hp)[0];
    if (!other) return;
    h.turn.reaction = false;
    spend(h, "Ki", 1);
    log(s, `${h.name} sways aside and sends ${attacker.name}'s ${opt.name} into ${other.name} (Redirect Attack, 1 ki).`, "info");
    fx(s, h, "Redirect Attack", "defend", { target: other, outcome: "hit" });
    rollAndApplyDamage(ctx, s, attacker, other, opt.damage, false, opt.magical, opt.name);
  },
};
