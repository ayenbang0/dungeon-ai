/**
 * Assassin (PHB p.97). In a fight:
 * - Assassinate (3rd): advantage on attack rolls against a creature that has not taken a turn in the combat yet, and any hit
 *   against a surprised creature is a critical hit.
 * - Death Strike (17th): a hit on a surprised creature forces a Constitution save (DC 8 + Dexterity modifier + proficiency bonus);
 *   on a failure the attack's damage against it is doubled.
 * Who has taken a turn is recorded as each turn starts ("acted:<id>" on the assassin); a surprised creature's lost turn counts.
 */
import { alive, log } from "../../combat.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, featureSave, fx, hasF } from "../kit.js";
import { dropFlags } from "./common.js";

const DS = "death-strike:";
const dsMark = (targetId: string, round: number, turn: number): string => `${DS}${targetId}:${round}:${turn}`;

export const assassin: SubclassHooks = {
  anyTurnStart(_ctx, _s, h, actor) {
    if (hasF(h, "Assassinate") && !h.flags.includes(`acted:${actor.id}`)) h.flags.push(`acted:${actor.id}`);
  },
  attackMods(_s, h, attacker, target) {
    if (attacker.id !== h.id || target.id === h.id || !hasF(h, "Assassinate")) return undefined;
    if (!h.flags.includes(`acted:${target.id}`)) return { adv: ["Assassinate: has not acted yet"] };
    return undefined;
  },
  beforeRoll(_ctx, _s, h, attacker, target, _opt, m) {
    if (attacker.id === h.id && hasF(h, "Assassinate") && target.flags.includes("surprised")) { m.autoCrit = true; m.reasons.push("+Assassinate: surprised"); }
  },
  defend(ctx, s, h, attacker, target) {
    // Death Strike (PHB p.97): the save comes with the hit, before its damage is rolled.
    if (attacker.id !== h.id || !hasF(h, "Death Strike") || !target.flags.includes("surprised") || !alive(target)) return undefined;
    const saved = featureSave(ctx, s, target, "con", dcOf(h, "dex"), "Death Strike");
    fx(s, h, "Death Strike", "strike", { target, outcome: saved ? "saved" : "failed-save" });
    if (!saved) { h.flags.push(dsMark(target.id, s.round, s.turnIndex)); log(s, `${h.name}'s Death Strike doubles the damage of this attack against ${target.name}!`, "hit"); }
    return undefined;
  },
  damageTaken(_ctx, s, h, target, amount, _type, info) {
    // Every part of the attack's damage (weapon dice, Sneak Attack, riders) is doubled while the attack resolves.
    if (info.by?.id === h.id && h.flags.includes(dsMark(target.id, s.round, s.turnIndex))) return amount * 2;
    return amount;
  },
  whenHit(_ctx, _s, h, attacker) { if (attacker.id === h.id) dropFlags(h, (f) => f.startsWith(DS)); },
  anyTurnEnd(_ctx, _s, h) { dropFlags(h, (f) => f.startsWith(DS)); },
};
