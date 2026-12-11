/**
 * School of Conjuration (PHB p.116).
 * - Benign Transposition (6th): an action to teleport up to 30 feet to an unoccupied space the wizard can see, or to swap places with
 *   a willing Small or Medium creature within 30 feet. Once used, it returns after a long rest or when the wizard casts a conjuration
 *   spell of 1st level or higher.
 * - Focused Conjuration (10th): while concentrating on a conjuration spell, damage cannot break the concentration.
 * Conjuration Savant and Minor Conjuration are outside a fight; Durable Summons gives summoned creatures temporary hit points, and
 * the engine puts no summoned creatures on the map.
 */
import {
  type Combatant, type CombatState, type Ctx, alive, applyEnterEffects, canSee, conscious, enemiesOf, isIncapacitated, lightField, log,
} from "../../combat.js";
import { type Pos, inBounds, perceives, propsAt, samePos } from "../../environment.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { feet, fx, hasF, hasPool, left, spend } from "../kit.js";
import { school, subHas } from "./shared.js";

const BT = "Benign Transposition";
const RANGE = 30;

const dist = (a: Pos, b: Pos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 5;

/** Why `h` cannot teleport to `p`, or undefined: within 30 feet, inside the map, standable, unoccupied and seen by the wizard. */
function pointProblem(s: CombatState, h: Combatant, p: Pos): string | undefined {
  if (!inBounds(s.env, p)) return "that space is outside the battlefield";
  if (samePos(p, h.pos)) return "pick another space";
  if (dist(h.pos, p) > RANGE) return "that space is more than 30 feet away";
  if (!propsAt(s.env, p).passable) return "nobody can stand there";
  if (s.combatants.some((c) => alive(c) && samePos(c.pos, p))) return "that space is occupied";
  const seen = perceives(s.env, lightField(s), { pos: h.pos, senses: h.senses, blinded: h.hp <= 0 || h.conditions.some((c) => c.name === "blinded"), seesInvisible: false }, { pos: p, invisible: false, flying: false });
  if (seen.sight === "unseen") return `${h.name} cannot see that space`;
  return undefined;
}

/** Willing Small or Medium creatures to swap with: conscious allies within 30 feet the wizard can see. */
const swapTargets = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.id !== h.id && o.side === h.side && alive(o) && conscious(o) && !isIncapacitated(o)
    && ["small", "medium"].includes(o.size.toLowerCase()) && feet(h, o) <= RANGE && canSee(s, h, o));

function teleport(ctx: Ctx, s: CombatState, c: Combatant, to: Pos): void {
  c.pos = { ...to };
  // Arriving in a hazard (fire, a pit...) has its usual effect.
  applyEnterEffects(ctx, s, c);
}

export const conjuration: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subHas(data, ch, BT) ? { [BT]: { max: 1, per: "long" } } : {}; },

  afterCast(_ctx, s, h, caster, spell) {
    // Benign Transposition recharges when the wizard casts a conjuration spell of 1st level or higher (PHB p.116).
    if (caster.id !== h.id || !hasPool(h, BT) || left(h, BT) > 0 || school(spell) !== "conjuration" || spell.level < 1) return;
    h.uses[`feat:${BT}`] = 1;
    log(s, `${spell.name} renews ${h.name}'s Benign Transposition.`, "spell");
  },

  // Focused Conjuration (PHB p.116): concentration on a conjuration spell cannot be broken by damage.
  keepConcentration(ctx, s, h) {
    if (!hasF(h, "Focused Conjuration") || !h.concentration) return false;
    const sp = ctx.data.spells.find(h.concentration.spell);
    if (!sp || school(sp) !== "conjuration") return false;
    log(s, `${h.name}'s concentration on ${sp.name} holds (Focused Conjuration).`, "spell");
    return true;
  },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasPool(h, BT)) return [];
    const ready: [boolean, string] = [left(h, BT) > 0, "used; returns on a long rest or with a conjuration spell of 1st level or higher"];
    return [
      { id: "sub-transposition", name: BT, cost: "action", target: "point", detail: "teleport up to 30 ft to an unoccupied space you can see", blocked: why([h.turn.action, "no action left"], ready) },
      { id: "sub-transposition-swap", name: `${BT}: swap`, cost: "action", target: "ally", detail: "swap places with a willing Small or Medium ally within 30 ft", blocked: why([h.turn.action, "no action left"], ready) },
    ];
  },

  targets(s, h, id) { return id === "sub-transposition-swap" ? swapTargets(s, h) : []; },

  use(ctx, s, h, id, target, aim) {
    if (id !== "sub-transposition" && id !== "sub-transposition-swap") throw new Error(`unknown feature ${id}`);
    if (!h.turn.action) throw new Error("no action left");
    if (left(h, BT) < 1) throw new Error(`${BT} is used; it returns on a long rest or with a conjuration spell`);
    if (id === "sub-transposition") {
      if (!aim.point) throw new Error(`${BT} needs a space`);
      const problem = pointProblem(s, h, aim.point);
      if (problem) throw new Error(problem);
      spend(h, BT); h.turn.action = false;
      const from = { ...h.pos };
      teleport(ctx, s, h, aim.point);
      log(s, `${h.name} teleports from ${from.x},${from.y} to ${h.pos.x},${h.pos.y} (${BT}).`, "move");
      fx(s, h, BT, "move");
      return;
    }
    if (!target || !swapTargets(s, h).some((o) => o.id === target.id)) throw new Error(`${BT} needs a willing Small or Medium ally within 30 ft`);
    spend(h, BT); h.turn.action = false;
    const mine = { ...h.pos };
    h.pos = { ...target.pos };
    target.pos = mine;
    log(s, `${h.name} and ${target.name} swap places (${BT}).`, "move");
    applyEnterEffects(ctx, s, h);
    applyEnterEffects(ctx, s, target);
    fx(s, h, BT, "move", { target, outcome: "buffed" });
  },

  // A hurt companion in melee teleports out of reach: to the seen, safe space within 30 feet farthest from the nearest foe.
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-transposition") || h.hp > h.maxHp / 2) return false;
    const foes = enemiesOf(s, h).filter((e) => conscious(e) && !isIncapacitated(e));
    if (!foes.some((e) => feet(h, e) <= 5)) return false;
    let best: { p: Pos; d: number } | undefined;
    for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) {
      const p = { x: h.pos.x + dx, y: h.pos.y + dy };
      if (pointProblem(s, h, p) || propsAt(s.env, p).onEnter) continue;
      const d = Math.min(...foes.map((e) => dist(e.pos, p)));
      if (!best || d > best.d) best = { p, d };
    }
    return best !== undefined && best.d >= 15 && tryUse("sub-transposition", { point: best.p });
  },
};
