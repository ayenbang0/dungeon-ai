/**
 * Psi Warrior (TCE p.42-43).
 *
 * - Psionic Power (3rd): Psionic Energy dice equal to twice the proficiency bonus (d6; d8 at 5th, d10 at 11th, d12 at 17th), all
 *   back on a long rest; a bonus action regains one, once per short or long rest (Psionic Recovery).
 *   Protective Field: when the warrior or another creature it can see within 30 ft takes damage, its reaction and a die reduce the
 *   damage by the roll + Intelligence modifier (minimum 1). Used when the damage would drop the creature or is 10 or more.
 *   Psionic Strike: once on each of its turns, right after hitting a target within 30 ft and dealing damage to it with a weapon, a
 *   die deals roll + Intelligence modifier force damage to it (a separate effect after the hit: not doubled on a critical hit).
 *   Telekinetic Movement (moving an object or a willing creature 30 ft) is left undone: choosing both a creature and its
 *   destination is not something a feature row can ask for, and objects are not modelled.
 * - Telekinetic Adept (7th): Psi-Powered Leap: bonus action, a flying speed of twice the walking speed until the end of the turn;
 *   once per short rest, then a die each further time. Telekinetic Thrust: when Psionic Strike deals damage, Strength save (DC 8 +
 *   proficiency + Intelligence) or knocked prone or moved up to 10 ft horizontally (prone when the warrior stands next to it,
 *   otherwise pushed 10 ft away).
 * - Guarded Mind (10th): resistance to psychic damage; starting its turn charmed or frightened, a die ends both.
 * - Bulwark of Force (15th): bonus action, up to Intelligence modifier (minimum 1) creatures it can see within 30 ft, itself
 *   included, have half cover for 1 minute or until it is incapacitated; once per long rest, then a die each further time. Half
 *   cover is +2 AC and +2 Dexterity saves against effects from a point, and does not add to cover the battlefield already gives.
 * - Telekinetic Master (18th) is left undone: the telekinesis spell has no tactical model in the game.
 */
import {
  type Combatant, type CombatState, type Ctx, addCondition, alive, applyEnterEffects, canSee, conscious, coverFor, distance, effectiveSpeed,
  enemiesOf, hasCondition, isIncapacitated, log, pushAway, removeCondition,
} from "../../combat.js";
import { hasFeature } from "../../featureRules.js";
import { roll } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import { proficiencyBonus } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { withWeapon } from "./common.js";
import { dcOf, dealDamage, featureSave, fx, hasF, isTurnOf, left, lvl, mod, oncePerTurn, reacts, spend, tag, usedThisTurn } from "../kit.js";

const DICE = "Psionic Energy";
const RECOVERY = "Psionic Recovery";
const LEAP = "Psi-Powered Leap";
const BULWARK = "Bulwark of Force";

const dieOf = (h: Combatant): number => { const l = lvl(h); return l >= 17 ? 12 : l >= 11 ? 10 : l >= 5 ? 8 : 6; };
const maxDice = (h: Combatant): number => 2 * h.proficiency;

/** Pays for a once-per-rest use: the free use when there, otherwise one Psionic Energy die. */
function payFreeOrDie(h: Combatant, free: string): string {
  if (left(h, free) > 0) { spend(h, free); return "free use"; }
  spend(h, DICE);
  return "1 psionic die";
}
const canPay = (h: Combatant, free: string): boolean => left(h, free) > 0 || left(h, DICE) > 0;

/** A Bulwark of Force from `h` still protects `c`. */
function bulwarked(s: CombatState, h: Combatant, c: Combatant): boolean {
  const until = tag(c, `bulwark@${h.id}:`);
  return until !== undefined && s.round <= Number(until) && alive(h) && !isIncapacitated(h);
}
function bulwarkTargets(s: CombatState, h: Combatant): Combatant[] {
  const n = Math.max(1, mod(h, "int"));
  const allies = s.combatants.filter((c) => c.side === h.side && c.id !== h.id && alive(c) && conscious(c) && distance(h.pos, c.pos) <= 30 && canSee(s, h, c))
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  return [h, ...allies].slice(0, n);
}

export const psiWarrior: SubclassHooks = {
  pools(data, ch) {
    void data;
    const p: Record<string, { max: number; per: "short" | "long" }> = {};
    if (!hasFeature(ch, "Psionic Power")) return p;
    p[DICE] = { max: 2 * proficiencyBonus(ch.level), per: "long" };
    p[RECOVERY] = { max: 1, per: "short" };
    if (hasFeature(ch, "Telekinetic Adept")) p[LEAP] = { max: 1, per: "short" };
    if (hasFeature(ch, "Bulwark of Force")) p[BULWARK] = { max: 1, per: "long" };
    return p;
  },
  build(data, ch, c) {
    void data;
    if (hasFeature(ch, "Guarded Mind") && !c.resist.includes("psychic")) c.resist.push("psychic");
  },

  // ------------------------------------------------ Protective Field
  damageTaken(ctx, s, h, target, amount, type, info) {
    void type; void info;
    if (!hasF(h, "Psionic Power") || amount <= 0 || left(h, DICE) < 1 || !reacts(h)) return amount;
    if (target.side !== h.side || !alive(target) || target.hp <= 0) return amount;
    if (target.id !== h.id && (distance(h.pos, target.pos) > 30 || !canSee(s, h, target))) return amount;
    if (amount < target.hp + target.temp && amount < 10) return amount;
    spend(h, DICE);
    h.turn.reaction = false;
    const d = roll(`1d${dieOf(h)}`, ctx.rng);
    const cut = Math.max(1, d.total + mod(h, "int"));
    log(s, `${h.name} raises a protective field around ${target.id === h.id ? "itself" : target.name}: ${cut} less damage (Protective Field).`, "info",
      [{ kind: "check", label: "Protective Field", sides: dieOf(h), dice: [...d.rolls], kept: [...d.rolls], modifier: mod(h, "int"), total: d.total + mod(h, "int"), outcome: "info" }]);
    fx(s, h, "Protective Field", "defend", { target, outcome: "buffed" });
    return Math.max(0, amount - cut);
  },

  // ------------------------------------------------ Psionic Strike and Telekinetic Thrust
  whenHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !hasF(h, "Psionic Power") || !isTurnOf(s, h) || !withWeapon(opt) || (info.damage ?? 0) <= 0) return;
    if (!alive(target) || target.dead || distance(h.pos, target.pos) > 30 || left(h, DICE) < 1 || usedThisTurn(s, h, "psionic-strike")) return;
    if (h.kind === "pc" ? h.flags.includes("psi-strike-off") : left(h, DICE) < 2 && target.hp > dieOf(h) + mod(h, "int")) return;
    oncePerTurn(s, h, "psionic-strike");
    spend(h, DICE);
    const n = mod(h, "int");
    const dealt = dealDamage(ctx, s, h, target, `1d${dieOf(h)}${n >= 0 ? "+" : ""}${n}`, "force", "Psionic Strike");
    if (dealt <= 0 || !hasF(h, "Telekinetic Adept") || target.dead || !alive(target) || target.hp <= 0) return;
    if (!rollSaveStr(ctx, s, h, target)) {
      if (distance(h.pos, target.pos) <= 5) {
        if (addCondition(target, { name: "prone" })) log(s, `${target.name} is knocked prone (Telekinetic Thrust).`, "condition");
      } else {
        const moved = pushAway(s, h.pos, target, 10);
        if (moved > 0) { log(s, `${target.name} is thrust ${moved} ft away (Telekinetic Thrust).`, "move"); applyEnterEffects(ctx, s, target); }
      }
    }
  },

  // ------------------------------------------------ Guarded Mind, Psi-Powered Leap
  turnStart(ctx, s, h) {
    void ctx;
    if (!hasF(h, "Guarded Mind") || left(h, DICE) < 1 || !(hasCondition(h, "charmed") || hasCondition(h, "frightened"))) return;
    spend(h, DICE);
    removeCondition(h, "charmed");
    removeCondition(h, "frightened");
    log(s, `${h.name} clears its mind of charm and fear (Guarded Mind).`, "condition");
    fx(s, h, "Guarded Mind", "buff", { target: h, outcome: "buffed" });
  },
  turnEnd(ctx, s, h) {
    const leap = tag(h, "psi-leap:");
    if (leap === undefined) return;
    const [fly, flying] = leap.split(":");
    h.flySpeed = Number(fly);
    h.flying = flying === "1";
    h.effects = h.effects.filter((e) => !e.startsWith("psi-leap:"));
    log(s, `${h.name} lands (Psi-Powered Leap ends).`, "move");
    applyEnterEffects(ctx, s, h);
  },

  // ------------------------------------------------ Bulwark of Force
  toHit(ctx, s, h, attacker, target) {
    void ctx;
    return bulwarked(s, h, target) && coverFor(s, attacker.pos, target) === "none" ? -2 : 0;
  },
  saveMod(ctx, s, h, c, ability, info) {
    void ctx;
    return ability === "dex" && info.coverFrom && bulwarked(s, h, c) && coverFor(s, info.coverFrom, c) === "none" ? 2 : 0;
  },

  rows(ctx, s, h, why) {
    void ctx;
    if (!hasF(h, "Psionic Power")) return [];
    const rows: FeatureRow[] = [];
    const bonus: [boolean, string] = [h.turn.bonus, "no bonus action left"];
    rows.push({
      id: "sub-psionic-recovery", name: "Psionic Recovery", cost: "bonus", target: "none", detail: `regain one psionic die (${left(h, DICE)}/${maxDice(h)} d${dieOf(h)})`,
      blocked: why(bonus, [left(h, RECOVERY) > 0, "used; returns on a short rest"], [left(h, DICE) < maxDice(h), "all dice left"]),
    });
    if (h.kind === "pc") rows.push({ id: "sub-psionic-strike", name: "Psionic Strike", cost: "free", target: "none", toggle: true, on: !h.flags.includes("psi-strike-off"), detail: `after a weapon hit: 1d${dieOf(h)}+Int force (once per turn, 1 die)` });
    if (hasF(h, "Telekinetic Adept")) {
      rows.push({
        id: "sub-psi-leap", name: "Psi-Powered Leap", cost: "bonus", target: "none", detail: `fly ${2 * h.speed} ft this turn (${left(h, LEAP) > 0 ? "free use" : "1 psionic die"})`,
        blocked: why(bonus, [canPay(h, LEAP), "no free use or psionic die left"], [!h.effects.some((e) => e.startsWith("psi-leap:")), "already leaping"]),
      });
    }
    if (hasF(h, "Bulwark of Force")) {
      rows.push({
        id: "sub-bulwark-force", name: "Bulwark of Force", cost: "bonus", target: "none", detail: `half cover for ${Math.max(1, mod(h, "int"))} creature(s) within 30 ft, 1 minute (${left(h, BULWARK) > 0 ? "free use" : "1 psionic die"})`,
        blocked: why(bonus, [canPay(h, BULWARK), "no free use or psionic die left"]),
      });
    }
    return rows;
  },
  use(ctx, s, h, id) {
    void ctx;
    switch (id) {
      case "sub-psionic-strike":
        if (h.flags.includes("psi-strike-off")) h.flags = h.flags.filter((f) => f !== "psi-strike-off"); else h.flags.push("psi-strike-off");
        return;
      case "sub-psionic-recovery":
        spend(h, RECOVERY); h.turn.bonus = false;
        h.uses[`feat:${DICE}`] = Math.min(maxDice(h), left(h, DICE) + 1);
        log(s, `${h.name} gathers its psionic power (Psionic Recovery: ${left(h, DICE)} dice).`, "info");
        fx(s, h, "Psionic Recovery", "buff", { target: h, outcome: "buffed" });
        return;
      case "sub-psi-leap": {
        const paid = payFreeOrDie(h, LEAP);
        h.turn.bonus = false;
        const walk = effectiveSpeed(h);
        h.effects.push(`psi-leap:${h.flySpeed}:${h.flying ? 1 : 0}`);
        // Switching to the new speed: what is left is the new speed minus the distance already moved (PHB p.190).
        h.flySpeed = Math.max(h.flySpeed, 2 * h.speed);
        h.flying = true;
        h.turn.movement += Math.max(0, 2 * walk - walk);
        log(s, `${h.name} leaps into the air (Psi-Powered Leap, ${paid}: fly ${h.flySpeed} ft this turn).`, "move");
        fx(s, h, "Psi-Powered Leap", "move", { target: h });
        return;
      }
      case "sub-bulwark-force": {
        const paid = payFreeOrDie(h, BULWARK);
        h.turn.bonus = false;
        const until = s.round + 9;
        const who = bulwarkTargets(s, h);
        for (const c of who) { c.effects = c.effects.filter((e) => !e.startsWith(`bulwark@${h.id}:`)); c.effects.push(`bulwark@${h.id}:${until}`); }
        log(s, `${h.name} raises a bulwark of force around ${who.map((c) => c.name).join(", ")} (half cover for 1 minute, ${paid}).`, "info");
        fx(s, h, "Bulwark of Force", "defend", { target: h, outcome: "buffed" });
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    void ctx;
    const foes = enemiesOf(s, h).filter((e) => conscious(e));
    if (usable("sub-bulwark-force") && left(h, BULWARK) > 0 && foes.length >= 2 && !s.combatants.some((c) => bulwarked(s, h, c))) tryUse("sub-bulwark-force");
    return false;
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    void ctx; void s;
    if (usable("sub-psionic-recovery")) tryUse("sub-psionic-recovery");
  },
};

/** Telekinetic Thrust's Strength save. True on a success. */
function rollSaveStr(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): boolean {
  return featureSave(ctx, s, t, "str", dcOf(h, "int"), "Telekinetic Thrust");
}
