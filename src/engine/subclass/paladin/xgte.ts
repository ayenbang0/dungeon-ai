/**
 * Xanathar's Guide oaths in a fight: Conquest (XGtE p.37) and Redemption (XGtE p.38).
 */
import { type Combatant, type CombatState, addCondition, alive, canSee, distance, hasCondition, healCombatant, isIncapacitated, log } from "../../combat.js";
import { roll } from "../../dice.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, fx, hasF, hostile, left, lvl, reacts, spend } from "../kit.js";
import {
  auraFeet, cd, cdRow, cdSave, cha1, dcPal, dropTag, expired, flipToggle, foesWithin, inAura, interpose, need, pay, payCd, poolRow, setTag, tagged,
  toggleRow, until, wants,
} from "./common.js";
import { foeNear, hardFight } from "./phb.js";

/** `c` is frightened of `h`. */
const frightenedOf = (c: Combatant, h: Combatant): boolean => c.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id);

// ================================================================ Oath of Conquest (XGtE p.37)

/** Creatures Conquering Presence can reach: hostile, within 30 ft, seen by the paladin. */
const presenceTargets = (s: CombatState, h: Combatant): Combatant[] => foesWithin(s, h, 30).filter((e) => canSee(s, h, e));

/**
 * Invincible Conqueror (XGtE p.38): for 1 minute, resistance to all damage, one additional attack as part of the Attack action (the
 * Multiattack plan grows by one), and melee weapon attacks score a critical hit on a roll of 19 or 20.
 */
function endConqueror(s: CombatState, h: Combatant): void {
  if (tagged(h, "conqueror") === undefined) return;
  dropTag(h, "conqueror");
  const multi = h.attacks.find((a) => a.kind === "multiattack" && a.plan?.length);
  if (multi?.plan?.[0] && h.effects.includes("conqueror-extra")) multi.plan[0].count -= 1;
  h.effects = h.effects.filter((e) => e !== "conqueror-extra");
  log(s, `${h.name} is no longer an Invincible Conqueror.`, "condition");
}

export const conquest: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Invincible Conqueror": { max: 1, per: "long" } } : {}),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Conquering Presence")) rows.push(cdRow(h, why, "sub-conquering-presence", "Conquering Presence", "action", "none", "creatures you choose within 30 ft: Wis save or frightened of you for 1 minute"));
    if (hasF(h, "Guided Strike")) rows.push(toggleRow(h, "guided-strike", `Guided Strike (auto, ${cd(h)} Channel Divinity left)`, "spend Channel Divinity for +10 when it turns your miss into a hit", false));
    if (hasF(h, "Invincible Conqueror")) rows.push(poolRow(h, why, "sub-invincible-conqueror", "Invincible Conqueror", "Invincible Conqueror", "action", "1 minute: resist all damage, one more attack, melee crits on 19-20", false, [tagged(h, "conqueror") === undefined, "already active"]));
    void s;
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-auto-guided-strike") { flipToggle(s, h, "guided-strike", false, "Guided Strike"); return; }
    if (id === "sub-conquering-presence") {
      payCd(h, "action");
      // Conquering Presence (XGtE p.37): each creature of the paladin's choice it can see within 30 ft (its foes here) makes a Wisdom
      // save or is frightened of it for 1 minute, repeating the save at the end of each of its turns.
      const foes = presenceTargets(s, h);
      log(s, `${h.name} exudes a terrifying presence (Conquering Presence).`, "spell");
      const impacts = [];
      for (const e of foes) {
        if (e.conditionImmune.some((x) => x.includes("frightened"))) { log(s, `${e.name} cannot be frightened.`, "info"); continue; }
        const ok = cdSave(ctx, s, h, e, "wis", "Conquering Presence", ["frightened"]);
        if (!ok && addCondition(e, { name: "frightened", sourceId: h.id, expiresRound: s.round + 10, saveEnd: { ability: "wis", dc: dcPal(h) } })) log(s, `${e.name} is frightened of ${h.name}.`, "condition");
        impacts.push({ pos: { ...e.pos }, outcome: ok ? ("saved" as const) : ("failed-save" as const) });
      }
      fx(s, h, "Conquering Presence", "aura", { impacts });
    } else if (id === "sub-invincible-conqueror") {
      need(left(h, "Invincible Conqueror") > 0, "Invincible Conqueror is used; it returns on a long rest");
      need(tagged(h, "conqueror") === undefined, "Invincible Conqueror is already active");
      pay(h, "action");
      spend(h, "Invincible Conqueror");
      setTag(h, "conqueror", until(s));
      const multi = h.attacks.find((a) => a.kind === "multiattack" && a.plan?.length);
      if (multi?.plan?.[0]) { multi.plan[0].count += 1; h.effects.push("conqueror-extra"); }
      log(s, `${h.name} becomes an Invincible Conqueror!`, "spell");
      fx(s, h, "Invincible Conqueror", "buff", { target: h, outcome: "buffed" });
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) { if (expired(s, h, "conqueror")) endConqueror(s, h); },
  // Aura of Conquest (XGtE p.38): while the paladin is not incapacitated, a creature frightened of it that starts its turn within
  // 10 ft (30 ft at 18th) takes psychic damage equal to half the paladin level.
  anyTurnStart(ctx, s, h, actor) {
    if (!hasF(h, "Aura of Conquest") || h.dead || isIncapacitated(h) || !alive(actor) || !frightenedOf(actor, h)) return;
    if (!inAura(s, h, actor, auraFeet(h))) return;
    dealDamage(ctx, s, h, actor, String(Math.floor(lvl(h) / 2)), "psychic", "Aura of Conquest");
  },
  // ... and its speed is 0 while in the aura: it can't take a step that starts inside it.
  moveBlocked(s, h, c, from) {
    if (!hasF(h, "Aura of Conquest") || h.dead || isIncapacitated(h) || !frightenedOf(c, h)) return;
    if (distance(h.pos, from) > auraFeet(h) || !inAura(s, h, c, auraFeet(h))) return;
    return `${c.name} is held fast by ${h.name}'s Aura of Conquest (speed 0)`;
  },
  // Guided Strike (XGtE p.37): +10 to the paladin's own attack roll, chosen after seeing the d20. Played only when it turns a miss into
  // a hit (a natural 1 still misses).
  afterRoll(_ctx, s, h, attacker, target, _opt, r) {
    // The Invincible Conqueror crit tag is taken off once the engine has read the crit range for this roll.
    if (attacker.id === h.id && h.effects.includes("conqueror-crit")) h.effects = h.effects.filter((e) => e !== "conqueror-crit" && e !== "crit:19");
    if (attacker.id !== h.id || !hasF(h, "Guided Strike") || cd(h) < 1 || r.hit || r.d20 === 1 || r.total + 10 < r.ac) return;
    if (!wants(h, "guided-strike", false, () => target.hp >= 10)) return;
    spend(h, "Channel Divinity");
    log(s, `${h.name} channels divinity to guide the strike (+10, Guided Strike).`, "info");
    return { add: 10 };
  },
  beforeRoll(_ctx, _s, h, attacker, target, opt) {
    // Invincible Conqueror: crit on 19-20 with melee weapon attacks (the engine reads a "crit:N" tag for weapon attacks).
    if (attacker.id !== h.id || tagged(h, "conqueror") === undefined || !opt.weapon || !opt.melee || distance(h.pos, target.pos) > opt.reach) return;
    if (!h.effects.some((e) => e.startsWith("crit:"))) h.effects.unshift("crit:19", "conqueror-crit");
  },
  resists(_s, h, target) { return target.id === h.id && tagged(h, "conqueror") !== undefined; },
  // Scornful Rebuke (XGtE p.38): a creature that hits the paladin with an attack takes psychic damage equal to its Charisma modifier
  // (minimum 1), if the paladin is not incapacitated.
  whenHit(ctx, s, h, attacker, target) {
    if (target.id !== h.id || !hasF(h, "Scornful Rebuke") || h.dead || isIncapacitated(h) || !alive(attacker) || attacker.id === h.id) return;
    dealDamage(ctx, s, h, attacker, String(cha1(h)), "psychic", "Scornful Rebuke");
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-invincible-conqueror") && hardFight(s, h) && foeNear(s, h, 5) && tryUse("sub-invincible-conqueror")) return true;
    if (usable("sub-conquering-presence")) {
      const n = presenceTargets(s, h).filter((e) => !hasCondition(e, "frightened") && !e.conditionImmune.some((x) => x.includes("frightened")));
      if ((n.length >= 2 || (n.length === 1 && (n[0] as Combatant).hp >= 30)) && tryUse("sub-conquering-presence")) return true;
    }
    return false;
  },
};
// ================================================================ Oath of Redemption (XGtE p.38)

/** Emissary of Redemption (XGtE p.39): the creatures it no longer protects the paladin against ("emissary-off:<id>" flags). */
const emissaryOff = (h: Combatant, c: Combatant): boolean => h.flags.includes(`emissary-off:${c.id}`);
function markEmissary(s: CombatState, h: Combatant, c: Combatant): void {
  if (!hasF(h, "Emissary of Redemption") || c.id === h.id || emissaryOff(h, c)) return;
  h.flags.push(`emissary-off:${c.id}`);
  log(s, `${h.name}'s Emissary of Redemption no longer shields against ${c.name}.`, "condition");
}

export const redemption: SubclassHooks = {
  rows(_ctx, _s, h) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Rebuke the Violent")) rows.push(toggleRow(h, "rebuke-violent", `Rebuke the Violent (auto, ${cd(h)} Channel Divinity left)`, "reaction: an attacker within 30 ft that hurts someone else makes a Wis save or takes that much radiant damage", false));
    if (hasF(h, "Aura of the Guardian")) rows.push(toggleRow(h, "guardian", "Aura of the Guardian (auto)", `reaction: take the damage that would drop an ally within ${auraFeet(h)} ft`, true));
    return rows;
  },
  use(_ctx, s, h, id) {
    if (id === "sub-auto-rebuke-violent") flipToggle(s, h, "rebuke-violent", false, "Rebuke the Violent");
    else if (id === "sub-auto-guardian") flipToggle(s, h, "guardian", true, "Aura of the Guardian");
    else throw new Error(`unknown feature ${id}`);
  },
  whenHit(ctx, s, h, attacker, target, _opt, info) {
    const dealt = info.damage ?? 0;
    // Emissary of Redemption: a creature that hits the paladin takes radiant damage equal to half the damage the paladin took.
    if (target.id === h.id && hasF(h, "Emissary of Redemption") && attacker.id !== h.id && !emissaryOff(h, attacker) && alive(attacker) && Math.floor(dealt / 2) > 0) {
      dealDamage(ctx, s, h, attacker, String(Math.floor(dealt / 2)), "radiant", "Emissary of Redemption");
    }
    // Rebuke the Violent (XGtE p.39): immediately after an attacker within 30 ft deals damage with an attack against a creature other
    // than the paladin, its reaction and Channel Divinity force a Wisdom save: radiant damage equal to the damage dealt, half on a success.
    if (!hasF(h, "Rebuke the Violent") || target.id === h.id || attacker.id === h.id || !hostile(h, attacker) || dealt <= 0) return;
    if (cd(h) < 1 || !reacts(h) || !alive(attacker) || distance(h.pos, attacker.pos) > 30) return;
    if (!wants(h, "rebuke-violent", false, () => dealt >= 8)) return;
    h.turn.reaction = false;
    spend(h, "Channel Divinity");
    log(s, `${h.name} rebukes ${attacker.name} for its violence (Rebuke the Violent).`, "spell");
    const ok = cdSave(ctx, s, h, attacker, "wis", "Rebuke the Violent", []);
    const amount = ok ? Math.floor(dealt / 2) : dealt;
    if (amount > 0) dealDamage(ctx, s, h, attacker, String(amount), "radiant", "Rebuke the Violent");
  },
  // Aura of the Guardian (XGtE p.39): the paladin's reaction takes the damage a creature within 10 ft (30 ft at 18th) takes; that damage
  // can't be reduced (see pierces). Played for allies, when the damage would drop them.
  damageTaken(ctx, s, h, target, amount, type, info) {
    if (!hasF(h, "Aura of the Guardian") || h.dead) return amount;
    return interpose(ctx, s, h, target, amount, type, info, auraFeet(h), "Aura of the Guardian", "guardian");
  },
  pierces(_s, h, target, _type, info) { return target.id === h.id && info.source === "Aura of the Guardian"; },
  // Emissary of Redemption: resistance to all damage other creatures deal, except creatures the paladin has turned on.
  resists(_s, h, target, _type, info) {
    return target.id === h.id && hasF(h, "Emissary of Redemption") && info.by !== undefined && info.by.id !== h.id && !emissaryOff(h, info.by);
  },
  // ... which ends against a creature the paladin attacks, casts a spell on, or damages (except by this feature).
  beforeRoll(_ctx, s, h, attacker, target) { if (attacker.id === h.id) markEmissary(s, h, target); },
  afterCast(_ctx, s, h, caster, _spell, info) { if (caster.id === h.id) for (const t of info.targets) markEmissary(s, h, t); },
  afterDamage(_ctx, s, h, target, _dealt, _type, info) { if (info.by?.id === h.id && info.source !== "Emissary of Redemption") markEmissary(s, h, target); },
  // Protective Spirit (XGtE p.39): ending its turn below half its hit points and not incapacitated, the paladin regains 1d6 + half its
  // paladin level.
  turnEnd(ctx, s, h) {
    if (!hasF(h, "Protective Spirit") || h.dead || h.hp <= 0 || isIncapacitated(h) || h.hp >= h.maxHp / 2) return;
    const r = roll(`1d6+${Math.floor(lvl(h) / 2)}`, ctx.rng);
    log(s, `${h.name}'s Protective Spirit mends ${r.total} HP.`, "heal");
    healCombatant(s, h, r.total);
  },
};
