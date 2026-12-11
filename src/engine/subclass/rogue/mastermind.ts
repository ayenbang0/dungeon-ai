/**
 * Mastermind (the game keeps the SCAG p.135-136 entry; XGtE p.46 has the same combat rules). In a fight:
 * - Master of Tactics (3rd): the Help action as a bonus action, aiding an ally's attack against a creature up to 30 ft away
 *   (instead of 5 ft) if that creature can see or hear the rogue. The ally's first attack roll against it before the rogue's next
 *   turn has advantage (PHB p.192, Help). The ally is the one standing on the aimed point, else the ally nearest the target.
 * - Misdirection (13th): when an attack targets the rogue while a creature within 5 ft of it gives the rogue cover against that
 *   attack, the rogue's reaction makes the attack target that creature instead. Used on its own only onto creatures hostile to the
 *   rogue. Weapon and natural attacks only (spell attacks are resolved elsewhere).
 */
import { type AttackOption, type Combatant, type CombatState, alive, attackBlockedReason, canSee, conscious, enemiesOf, hasCondition, isIncapacitated, log } from "../../combat.js";
import { COVER_RANK, coverBetween, samePos } from "../../environment.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, hostile, reacts, weaponOptions } from "../kit.js";
import { ft } from "./common.js";

const MOT = "turn:mot:";

/** Foes the rogue can help an ally against: within 30 ft and able to see or hear the rogue (a creature that is not deafened hears it). */
const tacticsTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(h, e) <= 30 && (!hasCondition(e, "deafened") || canSee(s, e, h)));

/** The creature within 5 ft of the rogue that gives it cover against an attack from `from`, if any (hostile to the rogue). */
function coverCreature(s: CombatState, h: Combatant, attacker: Combatant, opt: AttackOption): Combatant | undefined {
  const bare = coverBetween(s.env, attacker.pos, h.pos, []);
  return s.combatants.find((x) => alive(x) && x.id !== h.id && x.id !== attacker.id && hostile(x, h) && ft(x, h) <= 5 && !samePos(x.pos, attacker.pos)
    && COVER_RANK[coverBetween(s.env, attacker.pos, h.pos, [x.pos])] > COVER_RANK[bare] && attackBlockedReason(s, attacker, x, opt) === null);
}

export const mastermind: SubclassHooks = {
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Master of Tactics")) return [];
    return [{
      id: "sub-master-of-tactics", name: "Master of Tactics (Help)", cost: "bonus", target: "foe",
      detail: "an ally's first attack on a foe within 30 ft has advantage before your next turn (aim at the ally; default: the ally nearest the foe)",
      blocked: why([h.turn.bonus, "no bonus action left"], [tacticsTargets(s, h).length > 0, "no foe within 30 ft that can see or hear you"], [s.combatants.some((a) => a.side === h.side && a.id !== h.id && conscious(a)), "no ally to help"]),
    }];
  },
  targets(s, h, id) { return id === "sub-master-of-tactics" ? tacticsTargets(s, h) : []; },
  use(_ctx, s, h, id, target, aim) {
    if (id !== "sub-master-of-tactics") throw new Error(`unknown feature ${id}`);
    const t = target as Combatant;
    const allies = s.combatants.filter((a) => a.side === h.side && a.id !== h.id && conscious(a));
    const picked = aim.point ? allies.find((a) => samePos(a.pos, aim.point as { x: number; y: number })) : allies.sort((a, b) => ft(a, t) - ft(b, t))[0];
    if (!picked) throw new Error(aim.point ? "no ally stands there" : "no ally to help");
    h.turn.bonus = false;
    h.flags.push(`${MOT}${picked.id}:${t.id}`);
    log(s, `${h.name} directs ${picked.name} against ${t.name} (Master of Tactics).`, "info");
    fx(s, h, "Master of Tactics", "buff", { target: picked, outcome: "buffed" });
  },
  attackMods(_s, h, attacker, target) {
    if (h.flags.includes(`${MOT}${attacker.id}:${target.id}`)) return { adv: [`helped by ${h.name}`] };
    return undefined;
  },
  afterRoll(_ctx, _s, h, attacker, target) {
    // The help covers the first attack roll only.
    const f = `${MOT}${attacker.id}:${target.id}`;
    if (h.flags.includes(f)) h.flags = h.flags.filter((x) => x !== f);
    return undefined;
  },
  redirectAttack(_ctx, s, h, attacker, target, opt) {
    if (target.id !== h.id || !hasF(h, "Misdirection") || !reacts(h) || !hostile(attacker, h)) return undefined;
    const x = coverCreature(s, h, attacker, opt);
    if (!x) return undefined;
    h.turn.reaction = false;
    log(s, `${h.name} slips behind ${x.name}: the attack meant for ${h.name} strikes ${x.name} instead (Misdirection).`, "info");
    fx(s, h, "Misdirection", "defend", { target: x, outcome: "hit" });
    return x;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    // Help the ally whose turn comes next against a foe it can strike from where it stands.
    if (!usable("sub-master-of-tactics")) return;
    const foes = tacticsTargets(s, h);
    const i = s.order.indexOf(h.id);
    const next = [...s.order.slice(i + 1), ...s.order.slice(0, i)].map((id) => s.combatants.find((c) => c.id === id) as Combatant)
      .find((a) => a && a.side === h.side && a.id !== h.id && conscious(a) && !isIncapacitated(a));
    if (!next) return;
    const t = foes.filter((f) => weaponOptions(s, next, f).length > 0).sort((a, b) => a.hp - b.hp)[0] ?? foes.sort((a, b) => ft(a, next) - ft(b, next))[0];
    if (t) tryUse("sub-master-of-tactics", { targetId: t.id, point: { ...next.pos } });
  },
};
