/**
 * The setting-book oaths in a fight: the Oath of the Crown (SCAG p.132) and the Oathbreaker (DMG p.97).
 */
import {
  type AttackOption, type Combatant, type CombatState, addCondition, alive, canSee, conscious, distance, healCombatant, isIncapacitated, log, resolveAttack,
} from "../../combat.js";
import { roll } from "../../dice.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, fx, hasF, hostile, left, lvl, mod, spend } from "../kit.js";
import {
  auraFeet, cdRow, cdSave, cha1, dropTag, expired, flipToggle, foesWithin, friendsWithin, gameData, hears, interpose, isType, need, nonmagicalWeapon, pay, payCd,
  poolRow, setTag, tagged, toggleRow, until,
} from "./common.js";
import { hardFight } from "./phb.js";

const frightenedOf = (c: Combatant, h: Combatant): boolean => c.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id);

// ================================================================ Oath of the Crown (SCAG p.132)

/** Champion Challenge's creatures: "challenged:1@<paladin>". */
const challengeTargets = (s: CombatState, h: Combatant): Combatant[] => foesWithin(s, h, 30).filter((e) => canSee(s, h, e));
function endChallenges(s: CombatState, h: Combatant, only?: Combatant): void {
  for (const o of only ? [only] : s.combatants) if (tagged(o, "challenged", h) !== undefined) { dropTag(o, "challenged", h); log(s, `${o.name} is released from ${h.name}'s challenge.`, "condition"); }
}
/** Champion Challenge ends on a creature when the paladin is incapacitated or dies, or the creature is more than 30 ft from it. */
function challengeUpkeep(s: CombatState, h: Combatant): void {
  if (h.dead || isIncapacitated(h)) { endChallenges(s, h); return; }
  for (const o of s.combatants) if (tagged(o, "challenged", h) !== undefined && (!alive(o) || distance(h.pos, o.pos) > 30)) endChallenges(s, h, o);
}

/** Exalted Champion (SCAG p.133) is in effect: 1 hour, ending early if the paladin is incapacitated or dies. */
const exalted = (h: Combatant): boolean => tagged(h, "exalted") !== undefined && !h.dead && !isIncapacitated(h);
function exaltedUpkeep(s: CombatState, h: Combatant): void {
  if (tagged(h, "exalted") !== undefined && (h.dead || isIncapacitated(h) || expired(s, h, "exalted"))) { dropTag(h, "exalted"); log(s, `${h.name}'s Exalted Champion ends.`, "condition"); }
}

export const crown: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Exalted Champion": { max: 1, per: "long" } } : {}),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Champion Challenge")) rows.push(cdRow(h, why, "sub-champion-challenge", "Champion Challenge", "bonus", "none", "creatures you see within 30 ft: Wis save or can't willingly move more than 30 ft from you"));
    if (hasF(h, "Channel Divinity: Turn the Tide")) rows.push(cdRow(h, why, "sub-turn-the-tide", "Turn the Tide", "bonus", "none", `allies within 30 ft at half HP or less regain 1d6+${cha1(h)}`));
    if (hasF(h, "Divine Allegiance")) rows.push(toggleRow(h, "allegiance", "Divine Allegiance (auto)", "reaction: take the damage that would drop an ally within 5 ft", true));
    if (hasF(h, "Exalted Champion")) rows.push(poolRow(h, why, "sub-exalted-champion", "Exalted Champion", "Exalted Champion", "action", "1 hour: resist nonmagical weapons, advantage on Wis saves for you and allies within 30 ft", false, [tagged(h, "exalted") === undefined, "already active"]));
    void s;
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-auto-allegiance") { flipToggle(s, h, "allegiance", true, "Divine Allegiance"); return; }
    if (id === "sub-champion-challenge") {
      payCd(h, "bonus");
      log(s, `${h.name} issues a Champion Challenge!`, "spell");
      const impacts = [];
      for (const e of challengeTargets(s, h)) {
        const ok = cdSave(ctx, s, h, e, "wis", "Champion Challenge", []);
        if (!ok) { setTag(e, "challenged", 1, h); log(s, `${e.name} is compelled to fight ${h.name}.`, "condition"); }
        impacts.push({ pos: { ...e.pos }, outcome: ok ? ("saved" as const) : ("failed-save" as const) });
      }
      fx(s, h, "Champion Challenge", "aura", { impacts });
    } else if (id === "sub-turn-the-tide") {
      payCd(h, "bonus");
      // Turn the Tide (SCAG p.132): each creature of the paladin's choice (its allies; the paladin itself is not counted) within 30 ft
      // that can hear it and has no more than half its hit points regains 1d6 + Charisma modifier (minimum 1), rolled once.
      const who = friendsWithin(s, h, 30).filter((o) => o.id !== h.id && hears(o) && o.hp > 0 && o.hp <= o.maxHp / 2);
      const r = roll(`1d6+${cha1(h)}`, ctx.rng);
      log(s, `${h.name} rallies the wounded (Turn the Tide, ${r.total} HP)${who.length === 0 ? ", but none are near" : ""}.`, "heal");
      for (const o of who) healCombatant(s, o, r.total);
      fx(s, h, "Turn the Tide", "aura", { impacts: who.map((o) => ({ pos: { ...o.pos }, outcome: "buffed" as const })) });
    } else if (id === "sub-exalted-champion") {
      need(left(h, "Exalted Champion") > 0, "Exalted Champion is used; it returns on a long rest");
      need(tagged(h, "exalted") === undefined, "Exalted Champion is already active");
      pay(h, "action");
      spend(h, "Exalted Champion");
      setTag(h, "exalted", until(s, 600));
      log(s, `${h.name} takes on the presence of royalty (Exalted Champion)!`, "spell");
      fx(s, h, "Exalted Champion", "buff", { target: h, outcome: "buffed" });
    } else throw new Error(`unknown feature ${id}`);
  },
  anyTurnStart(_ctx, s, h) { challengeUpkeep(s, h); exaltedUpkeep(s, h); },
  anyTurnEnd(_ctx, s, h) { challengeUpkeep(s, h); exaltedUpkeep(s, h); },
  onDrop(_ctx, s, h, victim) { if (victim.id === h.id) { challengeUpkeep(s, h); exaltedUpkeep(s, h); } },
  // Champion Challenge: a challenged creature can't willingly move more than 30 feet away from the paladin.
  moveBlocked(s, h, c, from, to) {
    if (tagged(c, "challenged", h) === undefined) return;
    if (h.dead || isIncapacitated(h) || distance(h.pos, from) > 30) { endChallenges(s, h, c); return; }
    return distance(h.pos, to) > 30 ? `${c.name} can't move more than 30 ft from ${h.name} (Champion Challenge)` : undefined;
  },
  // Divine Allegiance (SCAG p.133): the reaction takes the damage of a creature within 5 ft instead; it can't be reduced (pierces).
  damageTaken(ctx, s, h, target, amount, type, info) {
    if (!hasF(h, "Divine Allegiance") || h.dead) return amount;
    return interpose(ctx, s, h, target, amount, type, info, 5, "Divine Allegiance", "allegiance");
  },
  pierces(_s, h, target, _type, info) { return target.id === h.id && info.source === "Divine Allegiance"; },
  // Exalted Champion (SCAG p.133): resistance to bludgeoning, piercing and slashing damage from nonmagical weapons.
  resists(_s, h, target, type, info) { return target.id === h.id && exalted(h) && nonmagicalWeapon(type, info); },
  // ... and the paladin's allies within 30 ft have advantage on death saving throws.
  deathSaveAdvantage(_s, h, c) { return exalted(h) && c.id !== h.id && c.side === h.side && distance(h.pos, c.pos) <= 30; },
  saveAdvantage(_s, h, c, ab, info) {
    // Unyielding Spirit (SCAG p.133): advantage on saves to avoid becoming paralyzed or stunned.
    if (c.id === h.id && hasF(h, "Unyielding Spirit") && info.against.some((x) => x === "paralyzed" || x === "stunned")) return true;
    // Exalted Champion: advantage on Wisdom saves for the paladin and its allies within 30 ft.
    return ab === "wis" && exalted(h) && c.side === h.side && distance(h.pos, c.pos) <= 30;
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-exalted-champion") && hardFight(s, h) && foesWithin(s, h, 60).length > 0 && tryUse("sub-exalted-champion")) return true;
    if (usable("sub-turn-the-tide")) {
      const hurt = friendsWithin(s, h, 30).filter((o) => o.id !== h.id && hears(o) && o.hp > 0 && o.hp <= o.maxHp / 2);
      if (hurt.length >= 2 || hurt.some((o) => o.hp <= o.maxHp / 4)) tryUse("sub-turn-the-tide");
    }
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    // Champion Challenge keeps strong foes near the paladin, away from the back line.
    if (usable("sub-champion-challenge") && challengeTargets(s, h).filter((e) => tagged(e, "challenged", h) === undefined).length >= 2) tryUse("sub-champion-challenge");
  },
};

// ================================================================ Oathbreaker (DMG p.97)

/** Challenge rating as a number ("1/4" is 0.25). */
function crOf(c: Combatant): number {
  const cr = gameData()?.monsters.find(c.ref)?.cr ?? "0";
  const [a, b] = cr.split("/").map(Number);
  return b ? (a as number) / b : (a as number);
}
/** Undead Control Undead can target: within 30 ft, seen, not already under this paladin's command. */
const controlTargets = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.kind === "monster" && o.side !== h.side && alive(o) && o.hp > 0 && isType(o, ["undead"]) && distance(h.pos, o.pos) <= 30 && canSee(s, h, o));

/** The Dread Lord's shadow lash: a melee spell attack against a creature in the 30-ft aura, 3d10 + Charisma modifier necrotic. */
const shadowLash = (h: Combatant): AttackOption => ({
  name: "Dread Lord shadows", kind: "attack", melee: true, ranged: false, reach: 30, rangeNormal: 0, rangeLong: 0,
  toHit: h.spellAttack ?? h.proficiency + mod(h, "cha"), damage: [{ dice: `3d10${mod(h, "cha") >= 0 ? "+" : ""}${mod(h, "cha")}`, type: "necrotic" }], magical: true,
});

/**
 * Aura of Hate (DMG p.97): the paladin, and fiends and undead within 10 ft (30 ft at 18th), add its Charisma modifier (minimum 1) to
 * melee weapon damage. A creature benefits from one paladin only: the one with the best bonus.
 */
function hateFor(s: CombatState, attacker: Combatant): Combatant | undefined {
  const ok = (p: Combatant): boolean => hasF(p, "Aura of Hate") && !p.dead && (p.id === attacker.id || (isType(attacker, ["fiend", "undead"]) && distance(p.pos, attacker.pos) <= auraFeet(p)));
  return s.combatants.filter(ok).sort((a, b) => cha1(b) - cha1(a))[0];
}

function endDreadLord(s: CombatState, h: Combatant): void {
  if (tagged(h, "dread-lord") === undefined) return;
  dropTag(h, "dread-lord");
  log(s, `${h.name}'s aura of gloom lifts (Dread Lord ends).`, "condition");
}

export const oathbreaker: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Dread Lord": { max: 1, per: "long" } } : {}),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Control Undead")) rows.push(cdRow(h, why, "sub-control-undead", "Control Undead", "action", "foe", "an undead within 30 ft: Wis save or it obeys you", [controlTargets(s, h).length > 0, "no undead you can see within 30 ft"]));
    if (hasF(h, "Channel Divinity: Dreadful Aspect")) rows.push(cdRow(h, why, "sub-dreadful-aspect", "Dreadful Aspect", "action", "none", "creatures within 30 ft that see you: Wis save or frightened for 1 minute"));
    if (hasF(h, "Dread Lord")) {
      rows.push(poolRow(h, why, "sub-dread-lord", "Dread Lord", "Dread Lord", "action", "1 minute: 30-ft aura of gloom, 4d10 psychic to frightened foes, shadows hamper sighted attackers", false, [tagged(h, "dread-lord") === undefined, "already active"]));
      if (tagged(h, "dread-lord") !== undefined) rows.push({ id: "sub-dread-shadows", name: "Dread Lord: shadow lash", cost: "bonus", target: "foe", detail: `melee spell attack against a creature in the aura, 3d10+${mod(h, "cha")} necrotic`, blocked: why([h.turn.bonus, "no bonus action left"], [(oathbreaker.targets?.(s, h, "sub-dread-shadows").length ?? 0) > 0, "no creature in the aura"]) });
    }
    return rows;
  },
  targets(s, h, id) {
    if (id === "sub-control-undead") return controlTargets(s, h);
    if (id === "sub-dread-shadows") return s.combatants.filter((o) => o.id !== h.id && hostile(o, h) && alive(o) && o.hp > 0 && distance(h.pos, o.pos) <= 30);
    return [];
  },
  use(ctx, s, h, id, target) {
    if (id === "sub-control-undead") {
      const t = target as Combatant;
      payCd(h, "action");
      log(s, `${h.name} bends ${t.name} to its will (Control Undead).`, "spell");
      // Using it again ends the earlier control (DMG p.97).
      for (const o of s.combatants) if (o.effects.includes(`controlled@${h.id}`)) { o.effects = o.effects.filter((e) => e !== `controlled@${h.id}`); o.side = h.side === "party" ? "foes" : "party"; log(s, `${o.name} is free of ${h.name}'s command.`, "condition"); }
      // An undead whose challenge rating is equal to or greater than the paladin level is immune.
      if (crOf(t) >= lvl(h)) { log(s, `${t.name} is too mighty to be commanded.`, "info"); return; }
      const ok = cdSave(ctx, s, h, t, "wis", "Control Undead", []);
      fx(s, h, "Control Undead", "other", { target: t, outcome: ok ? "saved" : "failed-save" });
      if (ok) return;
      // For 24 hours it obeys: it fights on the paladin's side (played by the AI).
      t.side = h.side;
      t.effects.push(`controlled@${h.id}`);
      log(s, `${t.name} now obeys ${h.name}.`, "condition");
    } else if (id === "sub-dreadful-aspect") {
      payCd(h, "action");
      // Dreadful Aspect (DMG p.97): each creature of the paladin's choice within 30 ft that can see it saves (Wisdom) or is frightened of
      // it for 1 minute; one ending its turn more than 30 ft away repeats the save.
      log(s, `${h.name} takes on a Dreadful Aspect!`, "spell");
      const impacts = [];
      for (const e of foesWithin(s, h, 30).filter((o) => canSee(s, o, h))) {
        if (e.conditionImmune.some((x) => x.includes("frightened"))) { log(s, `${e.name} cannot be frightened.`, "info"); continue; }
        const ok = cdSave(ctx, s, h, e, "wis", "Dreadful Aspect", ["frightened"]);
        if (!ok && addCondition(e, { name: "frightened", sourceId: h.id, expiresRound: s.round + 10 })) { setTag(e, "dread", 1, h); log(s, `${e.name} is frightened of ${h.name}.`, "condition"); }
        impacts.push({ pos: { ...e.pos }, outcome: ok ? ("saved" as const) : ("failed-save" as const) });
      }
      fx(s, h, "Dreadful Aspect", "aura", { impacts });
    } else if (id === "sub-dread-lord") {
      need(left(h, "Dread Lord") > 0, "Dread Lord is used; it returns on a long rest");
      need(tagged(h, "dread-lord") === undefined, "Dread Lord is already active");
      pay(h, "action");
      spend(h, "Dread Lord");
      setTag(h, "dread-lord", until(s));
      log(s, `${h.name} is wreathed in an aura of gloom (Dread Lord)!`, "spell");
      fx(s, h, "Dread Lord", "aura", { damageType: "psychic" });
    } else if (id === "sub-dread-shadows") {
      const t = target as Combatant;
      need(tagged(h, "dread-lord") !== undefined, "Dread Lord is not active");
      need(distance(h.pos, t.pos) <= 30, `${t.name} is not in the aura`);
      pay(h, "bonus");
      log(s, `The shadows around ${h.name} lash at ${t.name}.`, "spell");
      resolveAttack(ctx, s, h, t, shadowLash(h));
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) { if (expired(s, h, "dread-lord")) endDreadLord(s, h); },
  anyTurnStart(ctx, s, h, actor) {
    if (tagged(actor, "dread", h) !== undefined && !frightenedOf(actor, h)) dropTag(actor, "dread", h);
    // Dread Lord: an enemy frightened of the paladin that starts its turn in the aura takes 4d10 psychic damage.
    if (tagged(h, "dread-lord") !== undefined && hostile(h, actor) && alive(actor) && frightenedOf(actor, h) && distance(h.pos, actor.pos) <= 30) dealDamage(ctx, s, h, actor, "4d10", "psychic", "Dread Lord");
  },
  anyTurnEnd(ctx, s, h, actor) {
    // Dreadful Aspect: a creature frightened by it that ends its turn more than 30 ft away repeats the Wisdom save.
    if (tagged(actor, "dread", h) === undefined || !frightenedOf(actor, h) || distance(h.pos, actor.pos) <= 30 || !conscious(actor)) return;
    if (!cdSave(ctx, s, h, actor, "wis", "Dreadful Aspect", ["frightened"])) return;
    actor.conditions = actor.conditions.filter((x) => !(x.name === "frightened" && x.sourceId === h.id));
    dropTag(actor, "dread", h);
    log(s, `${actor.name} shakes off its dread of ${h.name}.`, "condition");
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (hateFor(s, attacker)?.id !== h.id) return 0;
    // Melee weapon attacks: a character's weapon; a monster's melee attack (natural weapons are weapons) within reach.
    const melee = attacker.kind === "monster" ? opt.kind === "attack" && opt.melee && distance(attacker.pos, target.pos) <= opt.reach : info.meleeWeapon;
    const type = opt.damage[0]?.type;
    if (!melee || !type) return 0;
    return dealDamage(ctx, s, attacker, target, String(cha1(h)), type, "Aura of Hate", { magical: opt.magical, halve: info.halve });
  },
  // Supernatural Resistance (DMG p.97): resistance to bludgeoning, piercing and slashing damage from nonmagical weapons.
  resists(_s, h, target, type, info) { return target.id === h.id && hasF(h, "Supernatural Resistance") && nonmagicalWeapon(type, info); },
  // Dread Lord: the paladin and its allies in the aura are draped in shadow; attackers that rely on sight (no blindsight, tremorsense or
  // truesight) have disadvantage against them.
  attackMods(_s, h, attacker, target) {
    if (tagged(h, "dread-lord") === undefined || h.dead || target.side !== h.side || distance(h.pos, target.pos) > 30 || !hostile(h, attacker)) return;
    const sn = attacker.senses;
    if (sn.blindsight > 0 || sn.tremorsense > 0 || sn.truesight > 0) return;
    return { dis: ["draped in the Dread Lord's shadow"] };
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-dread-lord") && hardFight(s, h) && foesWithin(s, h, 30).length > 0 && tryUse("sub-dread-lord")) return true;
    if (usable("sub-control-undead")) {
      const t = controlTargets(s, h).filter((e) => crOf(e) < lvl(h)).sort((a, b) => b.hp - a.hp)[0];
      if (t && t.hp >= 20 && tryUse("sub-control-undead", { targetId: t.id })) return true;
    }
    if (usable("sub-dreadful-aspect")) {
      const n = foesWithin(s, h, 30).filter((e) => canSee(s, e, h) && !frightenedOf(e, h) && !e.conditionImmune.some((x) => x.includes("frightened")));
      if (n.length >= 2 && tryUse("sub-dreadful-aspect")) return true;
    }
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-dread-shadows")) return;
    const t = (oathbreaker.targets?.(s, h, "sub-dread-shadows") ?? []).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-dread-shadows", { targetId: t.id });
  },
};
