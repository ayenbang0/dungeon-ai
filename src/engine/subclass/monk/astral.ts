/**
 * Way of the Astral Self (TCoE p.50-51): Arms, Visage, Body and Awakened Astral Self. Each lasts 10 minutes (the whole fight) and ends
 * early when the monk is incapacitated or dies. Visage's Insight, Intimidation and speech benefits are not combat.
 */
import { type AttackOption, type Combatant, type CombatState, alive, distance, isIncapacitated, log } from "../../combat.js";
import { parseDice, roll } from "../../dice.js";
import { dealDamage, fx, hasF, hostile, isTurnOf, mod, oncePerTurn, reacts, spend } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { bonusOk, companionReady, foesWithin, ki, kiOk, kiSaveDamage, maDie, need, optedOut, payBonus, switchRow, toggleFlag, unarmedOpt, withModifier } from "./common.js";

const ARMS = "astral:arms", VISAGE = "astral:visage", AWAKE = "astral:awake";
const has = (h: Combatant, t: string): boolean => h.effects.includes(t);
/** The body appears whenever arms and visage are both present (TCoE p.51). */
const body = (h: Combatant): boolean => hasF(h, "Body of the Astral Self") && has(h, ARMS) && has(h, VISAGE);
const ENERGY = ["acid", "cold", "fire", "force", "lightning", "thunder"];
const BARRAGE = "Astral Barrage";

/** Arms of the Astral Self (TCoE p.50): unarmed strikes through the arms use Wisdom if it is better, and deal force damage. */
function manifestArms(h: Combatant): void {
  const u = unarmedOpt(h);
  if (!u) return;
  const d = u.damage[0];
  h.effects.push(`astral-orig:${u.toHit}:${d?.dice ?? ""}:${d?.type ?? "bludgeoning"}:${u.ability ?? "str"}`);
  const cur = u.ability === "dex" ? mod(h, "dex") : mod(h, "str");
  const wis = mod(h, "wis");
  if (wis > cur) {
    u.toHit += wis - cur;
    if (d) d.dice = withModifier(d.dice, parseDice(d.dice).modifier + wis - cur);
    u.ability = "wis";
  }
  if (d) d.type = "force";
}
function dismissArms(h: Combatant): void {
  const t = h.effects.find((e) => e.startsWith("astral-orig:"));
  const u = unarmedOpt(h);
  if (t && u) {
    const [, toHit, dice, type, ability] = t.split(":") as [string, string, string, string, string];
    u.toHit = Number(toHit);
    const d = u.damage[0];
    if (d) { d.dice = dice; d.type = type; }
    u.ability = ability as AttackOption["ability"];
    u.reach = 5;
  }
  h.effects = h.effects.filter((e) => !e.startsWith("astral-orig:"));
}
/**
 * Summons the arms. `burst`: the Arms feature's own activation, whose creatures of the monk's choice that it can see within 10 ft make a
 * Dexterity save or take two rolls of the Martial Arts die of force damage (Awakened Astral Self summons them without it).
 */
function summonArms(ctx: Parameters<NonNullable<SubclassHooks["use"]>>[0], s: CombatState, h: Combatant, burst: boolean): void {
  if (has(h, ARMS)) return;
  h.effects.push(ARMS);
  manifestArms(h);
  const u = unarmedOpt(h);
  if (u && isTurnOf(s, h)) u.reach = 10;
  log(s, `${h.name}'s astral arms unfurl (Arms of the Astral Self).`, "info");
  fx(s, h, "Arms of the Astral Self", "aura");
  if (burst) for (const t of foesWithin(s, h, 10)) kiSaveDamage(ctx, s, h, t, `2${maDie(h)}`, "force", "Arms of the Astral Self", "dex", false);
}
function summonVisage(s: CombatState, h: Combatant): void {
  if (has(h, VISAGE)) return;
  h.effects.push(VISAGE, `astral-sight:${h.senses.devilsSight ?? 0}`);
  // Astral Sight (TCoE p.51): see normally in darkness, magical or nonmagical, to 120 ft.
  h.senses.devilsSight = Math.max(h.senses.devilsSight ?? 0, 120);
  log(s, `${h.name}'s astral visage settles over their face (Visage of the Astral Self).`, "info");
  fx(s, h, "Visage of the Astral Self", "buff", { target: h, outcome: "buffed" });
}

/** The astral self vanishes (incapacitated or dead). */
function dismissAll(s: CombatState, h: Combatant, why: string): void {
  if (!has(h, ARMS) && !has(h, VISAGE) && !has(h, AWAKE)) return;
  if (has(h, ARMS)) dismissArms(h);
  const sight = h.effects.find((e) => e.startsWith("astral-sight:"));
  if (sight) { const v = Number(sight.slice("astral-sight:".length)); if (v > 0) h.senses.devilsSight = v; else delete h.senses.devilsSight; }
  if (has(h, AWAKE)) { h.ac -= 2; h.attacks = h.attacks.filter((a) => a.name !== BARRAGE); }
  h.effects = h.effects.filter((e) => e !== ARMS && e !== VISAGE && e !== AWAKE && !e.startsWith("astral-sight:"));
  log(s, `${h.name}'s astral self fades (${why}).`, "condition");
}
const checkEnd = (s: CombatState, h: Combatant): void => { if (h.dead || h.hp <= 0 || isIncapacitated(h)) dismissAll(s, h, h.dead || h.hp <= 0 ? "fallen" : "incapacitated"); };

export const astral: SubclassHooks = {
  rows: (_ctx, _s, h, why) => {
    const rows = [];
    if (hasF(h, "Arms of the Astral Self")) rows.push({ id: "sub-astral-arms", name: "Arms of the Astral Self", cost: "bonus" as const, target: "none" as const, detail: `1 ki: foes within 10 ft make a Dex save or take 2${maDie(h)} force; unarmed strikes use Wisdom, deal force, +5 ft reach on your turn`, blocked: why(bonusOk(h), kiOk(h, 1), [!has(h, ARMS), "already summoned"]) });
    if (hasF(h, "Visage of the Astral Self")) {
      rows.push({ id: "sub-astral-visage", name: "Visage of the Astral Self", cost: "bonus" as const, target: "none" as const, detail: "1 ki: see through darkness, magical or not, to 120 ft", blocked: why(bonusOk(h), kiOk(h, 1), [!has(h, VISAGE), "already summoned"]) });
      rows.push({ id: "sub-astral-both", name: "Arms and Visage of the Astral Self", cost: "bonus" as const, target: "none" as const, detail: "2 ki: summon the arms and the visage together", blocked: why(bonusOk(h), kiOk(h, 2), [!has(h, ARMS) && !has(h, VISAGE), "one of them is already summoned"]) });
    }
    if (hasF(h, "Body of the Astral Self")) rows.push(switchRow("sub-deflect-energy", "Deflect Energy", !optedOut(h, "deflect-energy"), "with arms and visage: reaction to cut acid, cold, fire, force, lightning or thunder damage by 1d10 + Wis", why));
    if (hasF(h, "Awakened Astral Self")) rows.push({ id: "sub-astral-awaken", name: "Awakened Astral Self", cost: "bonus" as const, target: "none" as const, detail: "5 ki: arms, visage and body; +2 AC; Attack action with three astral strikes", blocked: why(bonusOk(h), kiOk(h, 5), [!has(h, AWAKE), "already awakened"]) });
    return rows;
  },

  use: (ctx, s, h, id) => {
    switch (id) {
      case "sub-astral-arms": need(!has(h, ARMS), "already summoned"); payBonus(h); spend(h, "Ki", 1); summonArms(ctx, s, h, true); return;
      case "sub-astral-visage": need(!has(h, VISAGE), "already summoned"); payBonus(h); spend(h, "Ki", 1); summonVisage(s, h); return;
      case "sub-astral-both": need(!has(h, ARMS) && !has(h, VISAGE), "one of them is already summoned"); payBonus(h); spend(h, "Ki", 2); summonArms(ctx, s, h, true); summonVisage(s, h); return;
      case "sub-deflect-energy": { const off = toggleFlag(h, "off:deflect-energy"); log(s, `Deflect Energy ${off ? "off" : "on"}.`, "system"); return; }
      case "sub-astral-awaken": {
        need(!has(h, AWAKE), "already awakened");
        payBonus(h);
        spend(h, "Ki", 5);
        // Awakened Astral Self (TCoE p.51): arms, visage and body, +2 AC, three astral strikes. The arms' burst belongs to the Arms
        // feature's own bonus action, so awakening does not set it off.
        summonArms(ctx, s, h, false);
        summonVisage(s, h);
        h.effects.push(AWAKE);
        h.ac += 2;
        h.attacks.push({ name: BARRAGE, kind: "multiattack", melee: true, ranged: false, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan: [{ option: "Unarmed Strike", count: 3 }] });
        log(s, `${h.name}'s astral self awakens (+2 AC; Astral Barrage).`, "info");
        fx(s, h, "Awakened Astral Self", "buff", { target: h, outcome: "buffed" });
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  // The arms' extra reach works on the monk's own turn only.
  turnStart: (_ctx, s, h) => {
    const u = unarmedOpt(h);
    if (u && has(h, ARMS)) u.reach = 10;
    checkEnd(s, h);
  },
  turnEnd: (_ctx, _s, h) => {
    const u = unarmedOpt(h);
    if (u && has(h, ARMS)) u.reach = 5;
  },
  anyTurnStart: (_ctx, s, h) => checkEnd(s, h),
  anyTurnEnd: (_ctx, s, h) => checkEnd(s, h),
  afterDamage: (_ctx, s, h, target) => { if (target.id === h.id) checkEnd(s, h); },

  // Arms: Wisdom for Strength saving throws.
  saveMod: (_ctx, _s, h, c, ability) => (c.id === h.id && ability === "str" && has(h, ARMS) && !isIncapacitated(h) ? Math.max(0, mod(h, "wis") - mod(h, "str")) : 0),

  // Empowered Arms (TCoE p.51): once on each of the monk's turns, a hit with the astral arms deals an extra Martial Arts die.
  onHit: (ctx, s, h, attacker, target, opt, info) => {
    if (attacker.id !== h.id || opt.name !== "Unarmed Strike" || !body(h) || !isTurnOf(s, h) || !oncePerTurn(s, h, "empowered-arms")) return 0;
    return dealDamage(ctx, s, h, target, `1${maDie(h)}`, "force", "Empowered Arms", { crit: info.crit, halve: info.halve, magical: true });
  },

  // Deflect Energy (TCoE p.51): reaction, the damage is reduced by 1d10 + Wisdom modifier (at least 1). The engine applies this after
  // resistance (its hook comes after it), not before as PHB p.197 orders reductions.
  damageTaken: (ctx, s, h, target, amount, type) => {
    if (target.id !== h.id || !body(h) || !ENERGY.includes(type) || !reacts(h) || optedOut(h, "deflect-energy") || amount <= 0) return amount;
    h.turn.reaction = false;
    const r = roll("1d10", ctx.rng);
    const cut = Math.max(1, r.total + mod(h, "wis"));
    log(s, `${h.name}'s astral body deflects the ${type} (Deflect Energy, −${cut}).`, "info", [{ kind: "check", label: "Deflect Energy", sides: 10, dice: [...r.rolls], kept: [...r.rolls], modifier: mod(h, "wis"), total: cut, outcome: "info" }]);
    return Math.max(0, amount - cut);
  },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h) || !s.combatants.some((o) => hostile(h, o) && alive(o) && o.hp > 0 && distance(h.pos, o.pos) <= 30)) return false;
    // Summon the astral self once a fight starts: awakened when 5 ki leaves 2 for Flurry of Blows, else arms (and visage for the body).
    if (usable("sub-astral-awaken") && ki(h) >= 7) { tryUse("sub-astral-awaken"); return false; }
    if (!has(h, ARMS) && !has(h, VISAGE) && hasF(h, "Body of the Astral Self") && usable("sub-astral-both") && ki(h) >= 4) { tryUse("sub-astral-both"); return false; }
    if (!has(h, ARMS) && usable("sub-astral-arms") && ki(h) >= 3) tryUse("sub-astral-arms");
    return false;
  },
};
