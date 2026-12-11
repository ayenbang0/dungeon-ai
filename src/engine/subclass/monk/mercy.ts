/**
 * Way of Mercy (TCoE p.49-50): Hand of Healing, Hand of Harm, Physician's Touch, Flurry of Healing and Harm, Hand of Ultimate Mercy.
 * Implements of Mercy is not combat (skill and tool proficiencies, a mask).
 */
import { type Combatant, type CombatState, type Ctx, addCondition, alive, attackBlockedReason, conscious, distance, enemiesOf, healCombatant, log, resolveAttack } from "../../combat.js";
import { roll } from "../../dice.js";
import type { ConditionName } from "../../combat.js";
import type { Pool } from "../../featureRules.js";
import { dealDamage, fx, hasF, hostile, mod, oncePerTurn, spend, usedThisTurn } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import {
  actionOk, bonusOk, companionReady, endCondition, expireAtTurnEnd, ki, kiOk, maDie, need, optedIn, payAction, payBonus, switchRow, toggleFlag,
  unarmedOpt, untilNextTurnEnd,
} from "./common.js";

/** Physician's Touch (TCoE p.50): Hand of Healing also ends one of these conditions (the worst first). */
const CURABLE: ConditionName[] = ["paralyzed", "stunned", "blinded", "poisoned", "deafened"];
const curable = (t: Combatant): ConditionName | undefined => CURABLE.find((n) => t.conditions.some((x) => x.name === n));

/** Creatures the monk can touch for Hand of Healing: itself and living creatures within 5 ft (friends only: healing a foe is never wanted). */
const touchable = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((o) => o.side === h.side && !o.dead && distance(h.pos, o.pos) <= 5);
const wantsHealing = (t: Combatant): boolean => t.hp < t.maxHp || curable(t) !== undefined;

/** Hand of Healing (TCoE p.50): a Martial Arts die + Wisdom modifier hit points; with Physician's Touch it also ends one condition. */
function handOfHealing(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, how: string): void {
  const r = roll(`1${maDie(h)}`, ctx.rng);
  const amount = Math.max(0, r.total + mod(h, "wis"));
  log(s, `${h.name} lays a healing hand on ${t.name} (Hand of Healing${how}).`, "heal", [{ kind: "damage", label: "Hand of Healing", sides: Number(maDie(h).slice(1)), dice: [...r.rolls], kept: [...r.rolls], modifier: mod(h, "wis"), total: amount, outcome: "info" }]);
  healCombatant(s, t, amount);
  if (hasF(h, "Physician's Touch")) {
    const c = curable(t);
    if (c) { t.conditions = t.conditions.filter((x) => x.name !== c); log(s, `${t.name} is no longer ${c} (Physician's Touch).`, "condition"); }
  }
  fx(s, h, "Hand of Healing", "heal", { target: t, outcome: "healed" });
}

/** Flurry of Blows with strikes replaced by Hand of Healing on `t` (no ki for the healing); the rest are unarmed strikes. */
function mercyFlurry(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, heals: number): void {
  spend(h, "Ki", 1);
  payBonus(h);
  log(s, `${h.name} unleashes a Flurry of Blows (1 ki), weaving in healing.`, "info");
  h.flags.push("flurry");
  try {
    for (let i = 0; i < heals; i++) if (!t.dead) handOfHealing(ctx, s, h, t, ", in the flurry");
    const u = unarmedOpt(h);
    for (let i = heals; i < 2 && u; i++) {
      const foe = enemiesOf(s, h).find((e) => alive(e) && attackBlockedReason(s, h, e, u) === null);
      if (!foe || s.over) break;
      resolveAttack(ctx, s, h, foe, u);
    }
  } finally { h.flags = h.flags.filter((f) => f !== "flurry"); }
}

const ultimateTargets = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((o) => o.side === h.side && o.dead && o.kind !== "monster" && distance(h.pos, o.pos) <= 5);

export const mercy: SubclassHooks = {
  // Hand of Ultimate Mercy (TCoE p.50): once per long rest.
  pools: (data, ch): Record<string, Pool> => (hasSubFeature(data, ch, "Hand of Ultimate Mercy") ? { "Hand of Ultimate Mercy": { max: 1, per: "long" } } : {}),

  rows: (_ctx, s, h, why) => {
    const rows = [];
    const near = touchable(s, h).filter(wantsHealing).length > 0;
    if (hasF(h, "Hand of Healing")) {
      rows.push({ id: "sub-hand-healing", name: "Hand of Healing", cost: "action" as const, target: "ally" as const, detail: `1 ki: heal ${"1" + maDie(h)}+${mod(h, "wis")} by touch${hasF(h, "Physician's Touch") ? " and end blinded, deafened, paralyzed, poisoned or stunned" : ""}`, blocked: why(actionOk(h), kiOk(h, 1), [near, "no one within reach needs healing"]) });
      const flurryOk: [boolean, string][] = [bonusOk(h), [h.flags.includes("turn:attacked"), "take the Attack action first"], kiOk(h, 1), [near, "no one within reach needs healing"]];
      rows.push({ id: "sub-mercy-flurry", name: "Flurry of Blows: heal and strike", cost: "bonus" as const, target: "ally" as const, detail: "1 ki: one strike becomes a free Hand of Healing, the other an unarmed strike", blocked: why(...flurryOk) });
      if (hasF(h, "Flurry of Healing and Harm")) rows.push({ id: "sub-mercy-flurry-2", name: "Flurry of Blows: heal twice", cost: "bonus" as const, target: "ally" as const, detail: "1 ki: both strikes become free Hands of Healing", blocked: why(...flurryOk) });
    }
    if (hasF(h, "Hand of Harm")) rows.push(switchRow("sub-hand-harm", "Hand of Harm", optedIn(h, "harm"), `on an unarmed hit, once per turn, 1 ki: +1${maDie(h)}+${mod(h, "wis")} necrotic${hasF(h, "Physician's Touch") ? " and poisoned until the end of your next turn" : ""}${hasF(h, "Flurry of Healing and Harm") ? " (free during Flurry of Blows)" : ""}`, why));
    if (hasF(h, "Hand of Ultimate Mercy")) rows.push({ id: "sub-ultimate-mercy", name: "Hand of Ultimate Mercy", cost: "action" as const, target: "ally" as const, detail: "5 ki: bring back a creature that died within 24 hours (4d10 + Wis HP)", blocked: why(actionOk(h), kiOk(h, 5), [(h.uses["feat:Hand of Ultimate Mercy"] ?? 0) > 0, "used; returns on a long rest"], [ultimateTargets(s, h).length > 0, "no fallen ally within reach"]) });
    return rows;
  },

  targets: (s, h, id) => {
    if (id === "sub-ultimate-mercy") return ultimateTargets(s, h);
    if (id === "sub-hand-healing" || id === "sub-mercy-flurry" || id === "sub-mercy-flurry-2") return touchable(s, h).filter(wantsHealing);
    return [];
  },

  use: (ctx, s, h, id, target) => {
    switch (id) {
      case "sub-hand-healing": {
        spend(h, "Ki", 1);
        payAction(h);
        handOfHealing(ctx, s, h, target as Combatant, ", 1 ki");
        return;
      }
      case "sub-mercy-flurry": case "sub-mercy-flurry-2": {
        need(h.flags.includes("turn:attacked"), "take the Attack action first");
        mercyFlurry(ctx, s, h, target as Combatant, id === "sub-mercy-flurry" ? 1 : 2);
        return;
      }
      case "sub-hand-harm": { const on = toggleFlag(h, "on:harm"); log(s, `Hand of Harm ${on ? "on" : "off"}.`, "system"); return; }
      case "sub-ultimate-mercy": {
        const t = target as Combatant;
        need(t.dead, `${t.name} is not dead`);
        spend(h, "Ki", 5);
        spend(h, "Hand of Ultimate Mercy");
        payAction(h);
        // Hand of Ultimate Mercy (TCoE p.50): the creature returns to life with 4d10 + Wisdom modifier hit points, and is no longer
        // blinded, deafened, paralyzed, poisoned or stunned.
        const r = roll("4d10", ctx.rng);
        const hp = Math.max(1, Math.min(t.maxHp, r.total + mod(h, "wis")));
        t.dead = false;
        t.stable = false;
        t.hp = hp;
        t.deathSaves = { success: 0, failure: 0 };
        t.conditions = t.conditions.filter((x) => !(["unconscious", ...CURABLE] as string[]).includes(x.name));
        log(s, `${h.name} calls ${t.name} back to life with ${hp} HP (Hand of Ultimate Mercy, 5 ki).`, "heal", [{ kind: "damage", label: "Hand of Ultimate Mercy", sides: 10, dice: [...r.rolls], kept: [...r.rolls], modifier: mod(h, "wis"), total: hp, outcome: "info" }]);
        fx(s, h, "Hand of Ultimate Mercy", "heal", { target: t, outcome: "healed" });
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  // Hand of Harm (TCoE p.50): once per turn on an unarmed hit, 1 ki (none during Flurry of Blows at 11th): Martial Arts die + Wisdom
  // modifier necrotic. Its die is part of the hit's damage and is doubled on a critical hit, like Sneak Attack and Divine Smite.
  onHit: (ctx, s, h, attacker, target, opt, info) => {
    if (attacker.id !== h.id || opt.name !== "Unarmed Strike" || !hasF(h, "Hand of Harm") || !hostile(h, target) || usedThisTurn(s, h, "hand-of-harm")) return 0;
    const free = hasF(h, "Flurry of Healing and Harm") && h.flags.includes("flurry");
    const want = free || (h.kind === "pc" ? optedIn(h, "harm") : h.kind === "companion" && ki(h) >= 3);
    if (!want || (!free && ki(h) < 1)) return 0;
    oncePerTurn(s, h, "hand-of-harm");
    if (!free) spend(h, "Ki", 1);
    log(s, `${h.name} channels a harmful touch into ${target.name} (Hand of Harm${free ? ", in the flurry" : ", 1 ki"}).`, "info");
    const dealt = dealDamage(ctx, s, h, target, `1${maDie(h)}+${mod(h, "wis")}`, "necrotic", "Hand of Harm", { crit: info.crit, halve: info.halve, magical: true });
    // Physician's Touch (TCoE p.50): the creature is also poisoned until the end of the monk's next turn.
    if (hasF(h, "Physician's Touch") && alive(target) && target.hp > 0 && addCondition(target, { name: "poisoned", sourceId: `${h.id}:harm` })) {
      untilNextTurnEnd(s, h, "harm", target);
      log(s, `${target.name} is poisoned (Physician's Touch).`, "condition");
    }
    return dealt;
  },

  turnEnd: (_ctx, s, h) => expireAtTurnEnd(s, h, (kind, t) => { if (kind === "harm") endCondition(s, t, "poisoned", `${h.id}:harm`, "Physician's Touch ends"); }),
  anyTurnEnd: (_ctx, s, h) => { if (h.dead) expireAtTurnEnd(s, h, (kind, t) => { if (kind === "harm") endCondition(s, t, "poisoned", `${h.id}:harm`, "Physician's Touch ends"); }, true); },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    const dead = ultimateTargets(s, h)[0];
    if (dead && usable("sub-ultimate-mercy") && tryUse("sub-ultimate-mercy", { targetId: dead.id })) return true;
    // A dying friend within reach comes first: an action and 1 ki for Hand of Healing.
    const dying = touchable(s, h).find((o) => o.hp <= 0 && !o.dead);
    if (dying && usable("sub-hand-healing") && tryUse("sub-hand-healing", { targetId: dying.id })) return true;
    return false;
  },
  aiAfter: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return;
    // Flurry of Blows that heals a hurt friend within reach (at half HP or less, or held by a condition Physician's Touch ends).
    const hurt = touchable(s, h).filter((o) => conscious(o) || o.hp <= 0).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
      .find((o) => o.hp <= o.maxHp / 2 || (hasF(h, "Physician's Touch") && curable(o) !== undefined));
    if (!hurt) return;
    const id = usable("sub-mercy-flurry-2") && hurt.hp <= hurt.maxHp / 4 ? "sub-mercy-flurry-2" : "sub-mercy-flurry";
    if (usable(id)) tryUse(id, { targetId: hurt.id });
  },
};
