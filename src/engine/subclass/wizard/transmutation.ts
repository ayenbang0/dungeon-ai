/**
 * School of Transmutation (PHB p.119-120).
 * - Master Transmuter (14th), Panacea: an action that destroys the transmuter's stone to touch a creature, ending its poisons (the
 *   poisoned condition; curses and diseases are not modelled) and restoring all its hit points. A new stone takes a long rest, so it
 *   is once per long rest; the wizard is assumed to carry the stone (Transmuter's Stone makes one from 6th level on). The other
 *   three options (Major Transformation, Restore Life, Restore Youth) take minutes or hours, or are outside a fight.
 * Transmutation Savant and Minor Alchemy are outside a fight. Transmuter's Stone grants its bearer one benefit the wizard picks
 * (darkvision, speed, Constitution saves, or a resistance) and Shapechanger casts polymorph on the wizard: the character does not
 * record a stone's benefit or bearer, and polymorph is not a transformation the engine applies, so neither is wired.
 */
import { type Combatant, type CombatState, alive, healCombatant, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { feet, fx, hasPool, left, spend } from "../kit.js";
import { subHas } from "./shared.js";

const MT = "Master Transmuter";

/** Creatures within reach of a touch (the wizard included) that Panacea would help. */
const panaceaTargets = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.side === h.side && alive(o) && feet(h, o) <= 5 && (o.hp < o.maxHp || o.conditions.some((c) => c.name === "poisoned")));

export const transmutation: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subHas(data, ch, MT) ? { [MT]: { max: 1, per: "long" } } : {}; },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasPool(h, MT)) return [];
    return [{ id: "sub-panacea", name: "Master Transmuter: Panacea", cost: "action", target: "ally", detail: "destroy your stone: a touched creature is cured of poison and regains all its hit points",
      blocked: why([h.turn.action, "no action left"], [left(h, MT) > 0, "your stone is spent; make another after a long rest"]) }];
  },

  targets(s, h, id) { return id === "sub-panacea" ? panaceaTargets(s, h) : []; },

  use(_ctx, s, h, id, target) {
    if (id !== "sub-panacea") throw new Error(`unknown feature ${id}`);
    if (!h.turn.action) throw new Error("no action left");
    if (left(h, MT) < 1) throw new Error("your stone is spent");
    if (!target || !panaceaTargets(s, h).some((t) => t.id === target.id)) throw new Error("Panacea needs a creature within reach to touch");
    spend(h, MT); h.turn.action = false;
    target.conditions = target.conditions.filter((c) => c.name !== "poisoned");
    log(s, `${h.name} shatters the transmuter's stone over ${target.name} (Panacea).`, "heal");
    healCombatant(s, target, target.maxHp - Math.max(0, target.hp));
    fx(s, h, "Panacea", "heal", { target, outcome: "healed" });
  },

  // A companion saves the stone for a creature in reach that is down or nearly so.
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-panacea")) return false;
    const t = panaceaTargets(s, h).filter((o) => o.hp <= 0 || o.hp <= o.maxHp / 4).sort((a, b) => a.hp - b.hp)[0];
    return t !== undefined && tryUse("sub-panacea", { targetId: t.id });
  },
};
