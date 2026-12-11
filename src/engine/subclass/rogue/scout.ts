/**
 * Scout (XGtE p.47). In a fight:
 * - Skirmisher (3rd): when an enemy ends its turn within 5 ft of the scout, the scout's reaction moves it up to half its speed
 *   without provoking opportunity attacks. A companion uses it when it fights at range or is down to half its hit points; the player
 *   turns it on or off (it then steps to the reachable cell farthest from its enemies).
 * - Superior Mobility (9th): +10 ft walking speed, and swimming speed when it has one (climbing is not modelled).
 * - Ambush Master (13th): advantage on initiative; the first creature the scout hits in the first round is easier to strike:
 *   attack rolls against it have advantage until the start of the scout's next turn.
 * - Sudden Strike (17th): after taking the Attack action, one more attack as a bonus action. It can deal Sneak Attack even if the
 *   scout already did this turn, but never to a creature that already took the scout's Sneak Attack this turn.
 */
import { type Combatant, type CombatState, alive, conscious, effectiveSpeed, enemiesOf, hasCondition, isIncapacitated, log, pathOptions, reactionMove } from "../../combat.js";
import { type Pos, distanceFeet, reachableCells } from "../../environment.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, hostile, reacts, weaponAttack, weaponOptions, weaponTargets } from "../kit.js";
import { dropFlags, ft, subF, toggleFlag } from "./common.js";

const nearestFoe = (s: CombatState, h: Combatant, p: Pos): number => Math.min(...enemiesOf(s, h).filter((e) => conscious(e)).map((e) => distanceFeet(e.pos, p)), Infinity);

/** The reachable free cell, within `budget` feet of movement, farthest from the scout's conscious enemies (cheapest on a tie). */
function retreatCell(s: CombatState, h: Combatant, budget: number): Pos | undefined {
  const mult = hasCondition(h, "prone") ? 2 : 1;
  const cells = reachableCells(s.env, h.pos, pathOptions(s, h, Math.floor(budget / mult)));
  let best: { pos: Pos; d: number; cost: number } | undefined;
  for (const [k, cost] of cells) {
    const [x, y] = k.split(",").map(Number) as [number, number];
    const pos = { x, y };
    if (s.combatants.some((o) => alive(o) && o.id !== h.id && o.pos.x === x && o.pos.y === y)) continue;
    const d = nearestFoe(s, h, pos);
    if (!best || d > best.d || (d === best.d && cost < best.cost)) best = { pos, d, cost };
  }
  return best && best.d > nearestFoe(s, h, h.pos) ? best.pos : undefined;
}

/** A companion steps away when it fights at range or is hurt; the player decides with the toggle. */
function wantsToSkirmish(h: Combatant): boolean {
  if (h.kind !== "companion") return h.flags.includes("skirmisher-on");
  const ranged = h.attacks.filter((a) => a.kind === "attack" && a.weapon && a.ranged && !a.melee).sort((a, b) => b.toHit - a.toHit)[0];
  const melee = h.attacks.filter((a) => a.kind === "attack" && a.weapon && a.melee && a.name !== "Unarmed Strike").sort((a, b) => b.toHit - a.toHit)[0];
  return h.hp <= h.maxHp / 2 || (ranged !== undefined && (melee === undefined || ranged.toHit >= melee.toHit));
}

export const scout: SubclassHooks = {
  speedBonus(data, ch) { return subF(data, ch, "Superior Mobility") ? 10 : 0; },
  build(data, ch, c) { if (subF(data, ch, "Superior Mobility") && c.swimSpeed > 0) c.swimSpeed += 10; },
  initiativeAdvantage(h) { return hasF(h, "Ambush Master"); },

  // ---------------------------------------------------------------- Skirmisher
  anyTurnEnd(ctx, s, h, actor) {
    if (!hasF(h, "Skirmisher") || actor.id === h.id || !hostile(actor, h) || !alive(actor) || ft(actor, h) > 5) return;
    if (!reacts(h) || isIncapacitated(h) || !wantsToSkirmish(h)) return;
    const budget = Math.floor(effectiveSpeed(h) / 2);
    if (budget < 5) return;
    const dest = retreatCell(s, h, budget);
    if (!dest) return;
    h.turn.reaction = false;
    log(s, `${h.name} slips away from ${actor.name} (Skirmisher).`, "move");
    reactionMove(ctx, s, h, dest, budget, () => false);
    fx(s, h, "Skirmisher", "move");
  },

  // ---------------------------------------------------------------- Ambush Master
  whenHit(_ctx, s, h, attacker, target) {
    if (attacker.id !== h.id || !hasF(h, "Ambush Master") || s.round !== 1 || h.flags.includes("ambush-done") || target.id === h.id) return;
    h.flags.push("ambush-done", `turn:ambush:${target.id}`);
    log(s, `${h.name} marks ${target.name} for the ambush: attacks against it have advantage until ${h.name}'s next turn (Ambush Master).`, "info");
  },
  attackMods(_s, h, _attacker, target) {
    if (h.flags.includes(`turn:ambush:${target.id}`)) return { adv: ["Ambush Master"] };
    return undefined;
  },

  // ---------------------------------------------------------------- Sudden Strike
  afterSneakAttack(_ctx, _s, h, target) { if (hasF(h, "Sudden Strike") && !h.flags.includes(`turn:sneaked:${target.id}`)) h.flags.push(`turn:sneaked:${target.id}`); },
  turnEnd(_ctx, _s, h) { dropFlags(h, (f) => f.startsWith("turn:sneaked:")); },
  rows(_ctx, s, h, why) {
    const out = [];
    if (hasF(h, "Skirmisher") && h.kind !== "companion") out.push({ id: "sub-skirmisher", name: "Skirmisher", cost: "free" as const, target: "none" as const, toggle: true, on: h.flags.includes("skirmisher-on"), detail: "when an enemy ends its turn next to you, use your reaction to move half your speed away without opportunity attacks", blocked: why() });
    if (hasF(h, "Sudden Strike")) out.push({ id: "sub-sudden-strike", name: "Sudden Strike", cost: "bonus" as const, target: "foe" as const, detail: "one more weapon attack; it can Sneak Attack a creature you have not Sneak Attacked this turn", blocked: why([h.turn.bonus, "no bonus action left"], [h.flags.includes("turn:attacked"), "take the Attack action first"], [weaponTargets(s, h).length > 0, "no foe in reach"]) });
    return out;
  },
  targets(s, h, id) { return id === "sub-sudden-strike" ? weaponTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id === "sub-skirmisher") { log(s, `Skirmisher ${toggleFlag(h, "skirmisher-on") ? "on" : "off"}.`, "system"); return; }
    if (id !== "sub-sudden-strike") throw new Error(`unknown feature ${id}`);
    const t = target as Combatant;
    if (weaponOptions(s, h, t).length === 0) throw new Error(`${h.name} cannot reach ${t.name} with a weapon`);
    h.turn.bonus = false;
    log(s, `${h.name} strikes again (Sudden Strike).`, "info");
    // Sneak Attack is open again for a creature that has not taken it this turn (XGtE p.47).
    const used = h.flags.includes("sneak-used");
    if (used && !h.flags.includes(`turn:sneaked:${t.id}`)) h.flags = h.flags.filter((f) => f !== "sneak-used");
    try { weaponAttack(ctx, s, h, t); } finally { if (used && !h.flags.includes("sneak-used")) h.flags.push("sneak-used"); }
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-sudden-strike")) return;
    // Prefer a foe that has not taken this turn's Sneak Attack, then the most wounded.
    const t = weaponTargets(s, h).sort((a, b) => Number(h.flags.includes(`turn:sneaked:${a.id}`)) - Number(h.flags.includes(`turn:sneaked:${b.id}`)) || a.hp - b.hp)[0];
    if (t) tryUse("sub-sudden-strike", { targetId: t.id });
  },
};
