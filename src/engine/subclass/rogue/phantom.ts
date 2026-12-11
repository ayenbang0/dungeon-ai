/**
 * Phantom (TCE p.62-63). In a fight:
 * - Wails from the Grave (3rd): right after dealing Sneak Attack damage to a creature on its own turn, the phantom targets a second
 *   creature it can see within 30 ft of the first; it takes necrotic damage equal to a roll of half the Sneak Attack dice (rounded
 *   up). Proficiency bonus uses per long rest. The second creature is always a foe here; the player can switch the feature off.
 * - Ghost Walk (13th): a bonus action for 10 minutes of spectral form, once per long rest: attack rolls against the phantom have
 *   disadvantage. The 10-ft hovering flight and moving through creatures and objects are not modelled (the engine has no phasing).
 * - Death's Friend (17th): the Wails damage also hits the first creature (the same roll).
 * Tokens of the Departed and Death's Friend's soul trinket need a trinket count that lasts between fights and through long rests,
 * which the character has no field for: they are left undone. Whispers of the Dead is not a fight feature.
 */
import { type Combatant, type CombatState, alive, canSee, enemiesOf, isIncapacitated, log } from "../../combat.js";
import { roll } from "../../dice.js";
import type { Pool } from "../../featureRules.js";
import { proficiency } from "../../character.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, dropTags, fx, hasF, isTurnOf, left, spend, tag } from "../kit.js";
import { ft, sneakDice, subF, toggleFlag } from "./common.js";

/** The creatures Wails from the Grave can reach from `first`: foes the phantom sees within 30 ft of it. */
const wailTargets = (s: CombatState, h: Combatant, first: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => e.id !== first.id && alive(e) && e.hp > 0 && ft(e, first) <= 30 && canSee(s, h, e));

const ghostUntil = (h: Combatant): number | undefined => { const t = tag(h, "ghost-walk:"); return t === undefined ? undefined : Number(t); };

export const phantom: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    if (subF(data, ch, "Wails from the Grave")) p["Wails from the Grave"] = { max: proficiency(ch), per: "long" };
    if (subF(data, ch, "Ghost Walk")) p["Ghost Walk"] = { max: 1, per: "long" };
    return p;
  },

  afterSneakAttack(ctx, s, h, first) {
    if (!hasF(h, "Wails from the Grave") || h.flags.includes("wails-off") || !isTurnOf(s, h) || left(h, "Wails from the Grave") < 1) return;
    const second = wailTargets(s, h, first).sort((a, b) => a.hp - b.hp)[0];
    if (!second) return;
    spend(h, "Wails from the Grave");
    const n = Math.ceil(sneakDice(h) / 2);
    const r = roll(`${n}d6`, ctx.rng);
    log(s, `Wails of the dead sound around ${second.name} (Wails from the Grave, ${n}d6 = ${r.total}).`, "damage", [{ kind: "damage", label: "Wails from the Grave necrotic damage", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
    dealDamage(ctx, s, h, second, String(r.total), "necrotic", "Wails from the Grave");
    // Death's Friend (TCE p.63): the same necrotic damage to the first creature too.
    if (hasF(h, "Death's Friend") && alive(first) && first.hp > 0) dealDamage(ctx, s, h, first, String(r.total), "necrotic", "Wails from the Grave");
  },

  // ---------------------------------------------------------------- Ghost Walk
  attackMods(_s, h, _attacker, target) {
    return target.id === h.id && ghostUntil(h) !== undefined ? { dis: ["Ghost Walk"] } : undefined;
  },
  turnStart(_ctx, s, h) {
    const until = ghostUntil(h);
    if (until !== undefined && s.round >= until) { dropTags(h, (e) => e.startsWith("ghost-walk:")); log(s, `${h.name} is solid again (Ghost Walk ends).`, "condition"); }
  },

  rows(_ctx, _s, h, why) {
    const out = [];
    if (hasF(h, "Wails from the Grave") && h.kind !== "companion") out.push({ id: "sub-wails", name: "Wails from the Grave", cost: "free" as const, target: "none" as const, toggle: true, on: !h.flags.includes("wails-off"), detail: `after your Sneak Attack on your turn, ${Math.ceil(sneakDice(h) / 2)}d6 necrotic to a second foe within 30 ft of the first (${left(h, "Wails from the Grave")} left)`, blocked: why() });
    if (hasF(h, "Ghost Walk")) {
      const on = ghostUntil(h) !== undefined;
      out.push({ id: "sub-ghost-walk", name: on ? "End Ghost Walk" : "Ghost Walk", cost: "bonus" as const, target: "none" as const, detail: on ? "return to your normal form" : "spectral form for 10 minutes: attack rolls against you have disadvantage", blocked: why([h.turn.bonus, "no bonus action left"], [on || left(h, "Ghost Walk") > 0, "used; returns on a long rest"]) });
    }
    return out;
  },
  use(_ctx, s, h, id) {
    if (id === "sub-wails") { log(s, `Wails from the Grave ${toggleFlag(h, "wails-off") ? "off" : "on"}.`, "system"); return; }
    if (id !== "sub-ghost-walk") throw new Error(`unknown feature ${id}`);
    if (!h.turn.bonus) throw new Error("no bonus action left");
    h.turn.bonus = false;
    if (ghostUntil(h) !== undefined) { dropTags(h, (e) => e.startsWith("ghost-walk:")); log(s, `${h.name} returns to normal form.`, "condition"); return; }
    if (left(h, "Ghost Walk") < 1) throw new Error("Ghost Walk is used; it returns on a long rest");
    spend(h, "Ghost Walk");
    // Ten minutes: 100 rounds, ending when the phantom's turn comes round for the hundredth time.
    h.effects.push(`ghost-walk:${s.round + 100}`);
    log(s, `${h.name} turns spectral: attack rolls against it have disadvantage (Ghost Walk).`, "condition");
    fx(s, h, "Ghost Walk", "defend");
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (ghostUntil(h) !== undefined || !usable("sub-ghost-walk") || isIncapacitated(h)) return;
    const adjacent = enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e, h) <= 5).length;
    if (h.hp < h.maxHp * 0.6 || adjacent >= 2) tryUse("sub-ghost-walk");
  },
};
