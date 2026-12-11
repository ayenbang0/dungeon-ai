/**
 * War Magic (XGtE p.59-60).
 * - Arcane Deflection (2nd): a reaction when hit by an attack or failing a saving throw: +2 AC against that attack or +4 to that
 *   save. Afterwards the wizard can cast only cantrips until the end of its next turn (its spells of 1st level or higher are set
 *   aside until then). Used whenever it turns the hit into a miss or the failure into a success; a +2 cannot stop a critical hit.
 * - Tactical Wit (2nd): + Intelligence modifier to initiative.
 * - Power Surge (6th): once per turn, when the wizard deals damage to a creature with a wizard spell, a surge deals extra force
 *   damage equal to half the wizard level. The wizard has one after a long rest and gains one on a short rest with none; the other
 *   ways to gain surges (ending a spell with dispel magic or counterspell) are not rolled by the engine, so the pool is one per short
 *   rest. Spent on the first damage of a spell of 1st level or higher, or on a cantrip's when the surge finishes the creature; a
 *   player can switch the automatic use off.
 * - Durable Magic (10th): +2 AC and +2 to all saving throws while concentrating on a spell. The AC bonus is applied as -2 to attack
 *   rolls against the wizard (the same hits and misses; the log shows the attack total 2 lower instead of the AC 2 higher).
 * - Deflecting Shroud (14th): using Arcane Deflection deals force damage equal to half the wizard level to up to three creatures
 *   the wizard can see within 60 feet (its foes, those closest to dropping first).
 */
import { type Combatant, type CombatState, type Ctx, alive, canSee, enemiesOf, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, feet, fx, hasF, hasPool, isTurnOf, left, lvl, mod, oncePerTurn, reacts, spend, tag, usedThisTurn } from "../kit.js";
import { castOf, isWizardSpell, spellOfDamage, subHas } from "./shared.js";

const SURGE = "Power Surge";
const LOCK = "deflect-lock:";
const HIDDEN = "deflect-hidden:";

/** Arcane Deflection's price: spells of 1st level or higher are set aside until the end of the wizard's next turn. */
function lockSpells(ctx: Ctx, s: CombatState, h: Combatant): void {
  // The wizard's next turn: later this round if it has not acted yet, else next round (or next round when it is its own turn now).
  const mine = s.order.indexOf(h.id);
  const until = !isTurnOf(s, h) && mine > s.turnIndex ? s.round : s.round + 1;
  const prior = Number(tag(h, LOCK) ?? 0);
  h.effects = h.effects.filter((e) => !e.startsWith(LOCK));
  h.effects.push(`${LOCK}${Math.max(prior, until)}`);
  const keep: string[] = [];
  for (const n of h.spells) {
    if ((ctx.data.spells.find(n)?.level ?? 0) > 0) h.effects.push(`${HIDDEN}${n}`); else keep.push(n);
  }
  h.spells = keep;
}

function unlockSpells(s: CombatState, h: Combatant): void {
  const back = h.effects.filter((e) => e.startsWith(HIDDEN)).map((e) => e.slice(HIDDEN.length));
  h.effects = h.effects.filter((e) => !e.startsWith(HIDDEN) && !e.startsWith(LOCK));
  h.spells = [...h.spells, ...back.filter((n) => !h.spells.includes(n))];
  log(s, `${h.name} can cast spells of 1st level or higher again.`, "spell");
}

function deflect(ctx: Ctx, s: CombatState, h: Combatant, what: string): void {
  h.turn.reaction = false;
  log(s, `${h.name} uses Arcane Deflection (${what}); only cantrips until the end of their next turn.`, "info");
  fx(s, h, "Arcane Deflection", "defend", { target: h, outcome: "buffed" });
  lockSpells(ctx, s, h);
  if (!hasF(h, "Deflecting Shroud")) return;
  // Deflecting Shroud (XGtE p.60): up to three creatures of the wizard's choice it can see within 60 feet.
  const n = Math.floor(lvl(h) / 2);
  const hit = enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && feet(h, e) <= 60 && canSee(s, h, e)).sort((a, b) => a.hp - b.hp).slice(0, 3);
  for (const t of hit) dealDamage(ctx, s, h, t, String(n), "force", "Deflecting Shroud");
}

export const warMagic: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subHas(data, ch, SURGE) ? { [SURGE]: { max: 1, per: "short" } } : {}; },

  // Tactical Wit (XGtE p.60).
  initiative(_ctx, _s, h) { return hasF(h, "Tactical Wit") ? mod(h, "int") : 0; },

  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    // Arcane Deflection: +2 AC against the attack that hit, when that makes it miss.
    if (target.id !== h.id || !hasF(h, "Arcane Deflection") || !reacts(h) || attacker.side === h.side) return undefined;
    if (!r.hit || r.crit || r.total - 2 >= r.ac) return undefined;
    deflect(ctx, s, h, "+2 AC");
    return { add: -2 };
  },

  saveFail(ctx, s, h, c, _ability, info) {
    // Arcane Deflection: +4 to a failed save, when that makes it succeed.
    if (c.id !== h.id || !hasF(h, "Arcane Deflection") || !reacts(h) || info.total + 4 < info.dc) return undefined;
    deflect(ctx, s, h, "+4 to the save");
    return { add: 4, note: "Arcane Deflection +4" };
  },

  turnEnd(_ctx, s, h) {
    const until = tag(h, LOCK);
    if (until !== undefined && s.round >= Number(until)) unlockSpells(s, h);
  },

  afterDamage(ctx, s, h, target, dealt, _type, info) {
    // Power Surge (XGtE p.60): once per turn, extra force damage when a wizard spell damages a creature.
    if (dealt <= 0 || info.by?.id !== h.id || !hasF(h, SURGE) || left(h, SURGE) < 1 || h.flags.includes("power-surge-off")) return;
    if (target.side === h.side || !alive(target) || target.hp <= 0 || usedThisTurn(s, h, "power-surge")) return;
    const spell = spellOfDamage(ctx, info);
    if (!spell || !isWizardSpell(spell)) return;
    const n = Math.floor(lvl(h) / 2);
    if (castOf(s, h, spell).level < 1 && target.hp > n) return;
    oncePerTurn(s, h, "power-surge");
    spend(h, SURGE);
    dealDamage(ctx, s, h, target, String(n), "force", SURGE);
  },

  // Durable Magic (XGtE p.60): +2 AC and +2 to saving throws while concentrating.
  toHit(_ctx, _s, h, _attacker, target) { return target.id === h.id && hasF(h, "Durable Magic") && h.concentration ? -2 : 0; },
  saveMod(_ctx, _s, h, c) { return c.id === h.id && hasF(h, "Durable Magic") && h.concentration ? 2 : 0; },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasPool(h, SURGE)) return [];
    return [{ id: "sub-power-surge", name: SURGE, cost: "free", target: "none", toggle: true, on: !h.flags.includes("power-surge-off"),
      detail: `+${Math.floor(lvl(h) / 2)} force once per turn when a wizard spell deals damage (${left(h, SURGE)} left)`, blocked: why() }];
  },

  use(_ctx, s, h, id) {
    if (id !== "sub-power-surge") throw new Error(`unknown feature ${id}`);
    if (h.flags.includes("power-surge-off")) h.flags = h.flags.filter((f) => f !== "power-surge-off"); else h.flags.push("power-surge-off");
    log(s, `Power Surge ${h.flags.includes("power-surge-off") ? "held" : "on"}.`, "system");
  },
};
