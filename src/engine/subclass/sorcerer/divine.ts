/**
 * Divine Soul (XGtE p.50-51).
 * - Divine Magic (p.50): cleric spells on the sorcerer's list and an affinity spell; spell choice, not a combat rule.
 * - Favored by the Gods (p.51): after a failed saving throw or a missed attack roll, 2d4 added to the total; once per short rest.
 * - Empowered Healing (p.51): when the sorcerer or an ally within 5 feet rolls a spell's healing dice, 1 sorcery point rerolls any of
 *   those dice once; once per turn, not while incapacitated.
 * - Otherworldly Wings (p.51): a bonus action gives a flying speed of 30 feet until dismissed (bonus action), incapacitated or dead.
 * - Unearthly Recovery (p.51): a bonus action below half the hit point maximum regains half the maximum; once per long rest.
 */
import { type Combatant, type CombatState, type Ctx, alive, distance, healCombatant, isIncapacitated, log } from "../../combat.js";
import { roll } from "../../dice.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { fx, hasF, hostile, left, oncePerTurn, spend, usedThisTurn } from "../kit.js";
import { SP, isFlyingBy, points, startFlying, stopFlying } from "./common.js";

const FAVORED = "Favored by the Gods";
const RECOVERY = "Unearthly Recovery";
const WINGS = "otherworldly-wings";

function favored(ctx: Ctx, s: CombatState, h: Combatant, what: string): number {
  spend(h, FAVORED);
  const r = roll("2d4", ctx.rng);
  log(s, `${h.name} is Favored by the Gods: +${r.total} on the ${what}.`, "info", [{ kind: "check", label: FAVORED, sides: 4, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  return r.total;
}

function foldWings(ctx: Ctx, s: CombatState, h: Combatant, why: string): void {
  if (stopFlying(ctx, s, h, WINGS)) log(s, `${h.name}'s spectral wings vanish (${why}).`, "move");
}

export const divine: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, FAVORED)) p[FAVORED] = { max: 1, per: "short" };
    if (hasSubFeature(data, ch, RECOVERY)) p[RECOVERY] = { max: 1, per: "long" };
    return p;
  },

  // Favored by the Gods: used when 2d4 turns the miss or failure into a success more often than not (a shortfall of 5 or less).
  afterRoll(ctx, s, h, attacker, _target, _opt, r) {
    if (attacker.id !== h.id || r.hit || r.d20 === 1 || left(h, FAVORED) < 1 || r.ac - r.total > 5) return;
    return { add: favored(ctx, s, h, "attack roll") };
  },
  saveFail(ctx, s, h, c, _ability, info) {
    if (c.id !== h.id || left(h, FAVORED) < 1 || info.dc - info.total > 5) return;
    const n = favored(ctx, s, h, "saving throw");
    return { add: n, note: `${FAVORED} +${n}` };
  },

  // Empowered Healing: rerolls the healing dice below the die's average when that is worth a sorcery point (2 or more hit points
  // expected) and the target still needs them.
  spellDice(ctx, s, h, caster, spell, r) {
    if (r.kind !== "healing" || !hasF(h, "Empowered Healing") || points(h) < 1 || isIncapacitated(h) || usedThisTurn(s, h, "empowered-healing")) return;
    if (caster.id !== h.id && (hostile(h, caster) || distance(caster.pos, h.pos) > 5)) return;
    const avg = (r.sides + 1) / 2;
    const gain = r.rolls.reduce((a, v) => a + (v < avg ? avg - v : 0), 0);
    const missing = r.target ? r.target.maxHp - Math.max(0, r.target.hp) : Infinity;
    if (gain < 2 || missing <= r.rolls.reduce((a, b) => a + b, 0)) return;
    oncePerTurn(s, h, "empowered-healing");
    spend(h, SP, 1);
    const rolls = r.rolls.map((v) => (v < avg ? ctx.rng.int(1, r.sides) : v));
    log(s, `${h.name}'s Empowered Healing rerolls ${spell.name}'s low dice (1 sorcery point): ${r.rolls.join(", ")} → ${rolls.join(", ")}.`, "heal");
    return rolls;
  },

  afterDamage(ctx, s, h, target) { if (target.id === h.id && isIncapacitated(h)) foldWings(ctx, s, h, "incapacitated"); },
  anyTurnStart(ctx, s, h) { if (isFlyingBy(h, WINGS) && (h.dead || isIncapacitated(h))) foldWings(ctx, s, h, h.dead ? "dead" : "incapacitated"); },
  anyTurnEnd(ctx, s, h) { if (isFlyingBy(h, WINGS) && (h.dead || isIncapacitated(h))) foldWings(ctx, s, h, h.dead ? "dead" : "incapacitated"); },

  rows(_ctx, _s, h, why) {
    const rows = [];
    if (hasF(h, "Otherworldly Wings")) {
      const up = isFlyingBy(h, WINGS);
      rows.push({ id: "sub-otherworldly-wings", name: up ? "Otherworldly Wings: dismiss" : "Otherworldly Wings", cost: "bonus" as const, target: "none" as const, toggle: true, on: up,
        detail: up ? "dismiss your spectral wings" : "spectral wings: fly 30 ft", blocked: why([h.turn.bonus, "no bonus action left"]) });
    }
    if (hasF(h, RECOVERY)) rows.push({ id: "sub-unearthly-recovery", name: RECOVERY, cost: "bonus" as const, target: "none" as const,
      detail: `regain ${Math.floor(h.maxHp / 2)} HP (${left(h, RECOVERY)} left)`,
      blocked: why([h.turn.bonus, "no bonus action left"], [left(h, RECOVERY) > 0, "used; returns on a long rest"], [h.hp < h.maxHp / 2, "only below half your hit points"]) });
    return rows;
  },
  use(ctx, s, h, id) {
    if (!h.turn.bonus) throw new Error("no bonus action left");
    if (id === "sub-otherworldly-wings") {
      h.turn.bonus = false;
      if (isFlyingBy(h, WINGS)) { foldWings(ctx, s, h, "dismissed"); return; }
      startFlying(h, WINGS, 30);
      log(s, `${h.name} manifests spectral wings (fly 30 ft).`, "move");
      fx(s, h, "Otherworldly Wings", "move");
      return;
    }
    if (id === "sub-unearthly-recovery") {
      if (left(h, RECOVERY) < 1) throw new Error("used; returns on a long rest");
      if (!(h.hp < h.maxHp / 2)) throw new Error("only below half your hit points");
      spend(h, RECOVERY);
      h.turn.bonus = false;
      log(s, `${h.name} draws on Unearthly Recovery.`, "heal");
      healCombatant(s, h, Math.floor(h.maxHp / 2));
      fx(s, h, RECOVERY, "heal", { target: h, outcome: "healed", damageType: "radiant" });
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (usable("sub-unearthly-recovery") && alive(h)) tryUse("sub-unearthly-recovery");
    void s;
  },
};
