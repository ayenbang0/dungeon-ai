/**
 * Purple Dragon Knight, the Banneret (SCAG p.128). Royal Envoy is not a fight matter.
 *
 * - Rallying Cry (3rd): when the knight uses Second Wind, up to three allies within 60 ft that can see or hear it regain hit
 *   points equal to its fighter level. Offered right after Second Wind in the same turn; it picks the most hurt conscious allies
 *   (an unconscious creature can neither see nor hear the knight).
 * - Inspiring Surge (10th): when the knight uses Action Surge, one ally within 60 ft that can see or hear it makes one weapon
 *   attack with its reaction (two allies from 17th level). Offered in the same turn after Action Surge; the ally attacks the
 *   weakest foe its weapon can reach.
 * - Bulwark (15th) is left undone: it needs Indomitable's reroll to find an ally that failed a save against the same effect,
 *   and saves are resolved one creature at a time with no record of which effect they belong to.
 */
import { type AttackOption, type Combatant, type CombatState, type Ctx, alive, attackBlockedReason, canSee, conscious, distance, enemiesOf, hasCondition, healCombatant, isIncapacitated, log, resolveAttack } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, left, lvl, reacts, tag } from "../kit.js";

/** An ally that can perceive the knight: it sees it, or it is not deafened (and so hears it). */
const perceives = (s: CombatState, a: Combatant, h: Combatant): boolean => canSee(s, a, h) || !hasCondition(a, "deafened");

function rallyTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants
    .filter((a) => a.side === h.side && a.id !== h.id && alive(a) && conscious(a) && a.hp < a.maxHp && distance(h.pos, a.pos) <= 60 && perceives(s, a, h))
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)
    .slice(0, 3);
}
/** Second Wind was used this turn: fewer uses than when the turn began. */
const usedSecondWind = (h: Combatant): boolean => {
  const before = tag(h, "pdk-sw:");
  return before !== undefined && left(h, "Second Wind") < Number(before);
};

/** The weapon attack an inspired ally can make now: its weakest reachable foe. */
function surgeAttack(s: CombatState, a: Combatant): { opt: AttackOption; t: Combatant } | undefined {
  const opts = a.attacks.filter((o) => o.kind === "attack" && o.weapon && !o.offHand);
  let best: { opt: AttackOption; t: Combatant } | undefined;
  for (const t of enemiesOf(s, a).filter((e) => conscious(e))) {
    const opt = opts.find((o) => attackBlockedReason(s, a, t, o) === null);
    if (opt && (!best || t.hp < best.t.hp)) best = { opt, t };
  }
  return best;
}
function surgeAllies(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((a) => a.side === h.side && a.id !== h.id && alive(a) && conscious(a) && reacts(a) && !isIncapacitated(a)
    && distance(h.pos, a.pos) <= 60 && perceives(s, a, h) && !h.flags.includes(`turn:inspired:${a.id}`) && surgeAttack(s, a) !== undefined);
}
const surgesLeft = (h: Combatant): number => (lvl(h) >= 17 ? 2 : 1) - h.flags.filter((f) => f.startsWith("turn:inspired:")).length;

export const purpleDragonKnight: SubclassHooks = {
  turnStart(ctx, s, h) {
    void ctx; void s;
    h.effects = h.effects.filter((e) => !e.startsWith("pdk-sw:"));
    if (hasF(h, "Rallying Cry")) h.effects.push(`pdk-sw:${left(h, "Second Wind")}`);
  },
  rows(ctx, s, h, why) {
    void ctx;
    const rows: FeatureRow[] = [];
    if (hasF(h, "Rallying Cry")) {
      rows.push({
        id: "sub-rallying-cry", name: "Rallying Cry", cost: "free", target: "none", detail: `with your Second Wind: up to three hurt allies within 60 ft regain ${lvl(h)} HP`,
        blocked: why([usedSecondWind(h), "use Second Wind first (this turn)"], [!h.flags.includes("turn:rallied"), "already rallied"], [rallyTargets(s, h).length > 0, "no hurt ally within 60 ft"]),
      });
    }
    if (hasF(h, "Inspiring Surge")) {
      rows.push({
        id: "sub-inspiring-surge", name: "Inspiring Surge", cost: "free", target: "ally", detail: "with your Action Surge: an ally makes a weapon attack with its reaction",
        blocked: why([h.flags.includes("turn:surged"), "use Action Surge first (this turn)"], [surgesLeft(h) > 0, "already inspired this surge"], [surgeAllies(s, h).length > 0, "no ally within 60 ft can attack"]),
      });
    }
    return rows;
  },
  targets(s, h, id) { return id === "sub-inspiring-surge" ? surgeAllies(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id === "sub-rallying-cry") {
      const who = rallyTargets(s, h);
      h.flags.push("turn:rallied");
      log(s, `${h.name} sounds a rallying cry (Rallying Cry).`, "heal");
      for (const a of who) healCombatant(s, a, lvl(h));
      fx(s, h, "Rallying Cry", "heal", { target: h, outcome: "healed", impacts: who.map((a) => ({ pos: { ...a.pos }, outcome: "healed" as const })) });
      return;
    }
    if (id !== "sub-inspiring-surge" || !target) throw new Error(`unknown feature ${id}`);
    inspire(ctx, s, h, target);
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    void ctx; void s;
    if (usable("sub-rallying-cry")) tryUse("sub-rallying-cry");
    return false;
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    void ctx;
    if (usable("sub-rallying-cry")) tryUse("sub-rallying-cry");
    while (usable("sub-inspiring-surge")) {
      const a = surgeAllies(s, h)[0];
      if (!a || !tryUse("sub-inspiring-surge", { targetId: a.id })) break;
    }
  },
};

function inspire(ctx: Ctx, s: CombatState, h: Combatant, a: Combatant): void {
  const atk = surgeAttack(s, a);
  if (!atk) throw new Error(`${a.name} has no foe to attack`);
  h.flags.push(`turn:inspired:${a.id}`);
  a.turn.reaction = false;
  log(s, `${h.name} inspires ${a.name} to strike (Inspiring Surge).`, "info");
  fx(s, h, "Inspiring Surge", "buff", { target: a, outcome: "buffed" });
  resolveAttack(ctx, s, a, atk.t, atk.opt);
}
