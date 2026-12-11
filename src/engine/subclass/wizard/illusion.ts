/**
 * School of Illusion (PHB p.118-119).
 * - Improved Minor Illusion (2nd): the wizard knows minor illusion (the engine resolves it as a narrated spell).
 * - Illusory Self (10th): a reaction when a creature makes an attack roll against the wizard: an illusory duplicate takes the
 *   attack, which automatically misses. Once per short or long rest. The reaction is chosen before the roll, so it is spent on an
 *   attack that could hurt: one whose average damage is at least 8 or a third of the wizard's remaining hit points, or any attack
 *   while the wizard concentrates; never on one that can only hit with a natural 20.
 * Illusion Savant, Malleable Illusions and Illusory Reality act on illusions the engine does not model (outside a fight, or no
 * mechanical effect in one). Improved Minor Illusion's alternative cantrip, for a wizard who already knows minor illusion, is a
 * choice the character does not record.
 */
import { averageDice } from "../../dice.js";
import { log } from "../../combat.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, left, reacts, spend } from "../kit.js";
import { subHas } from "./shared.js";

const SELF = "Illusory Self";

export const illusion: SubclassHooks = {
  spells(data, ch) { return subHas(data, ch, "Improved Minor Illusion") ? ["Minor Illusion"] : []; },

  pools(data, ch): Record<string, Pool> { return subHas(data, ch, SELF) ? { [SELF]: { max: 1, per: "short" } } : {}; },

  presetD20(_ctx, s, h, roller, r) {
    if (r.kind !== "attack" || r.target.id !== h.id || !hasF(h, SELF) || left(h, SELF) < 1 || !reacts(h) || roller.side === h.side) return undefined;
    if (r.mod + 19 < h.ac) return undefined;
    const avg = r.opt.damage.reduce((n, p) => { try { return n + averageDice(p.dice); } catch { return n; } }, 0);
    if (!(avg >= 8 || avg * 3 >= h.hp + h.temp || h.concentration)) return undefined;
    spend(h, SELF);
    h.turn.reaction = false;
    log(s, `${h.name} interposes an illusory duplicate: ${roller.name}'s attack automatically misses (Illusory Self).`, "info");
    fx(s, h, SELF, "defend", { target: h, outcome: "miss" });
    // A natural 1 is an automatic miss in the engine; the duplicate makes the roll one.
    return 1;
  },
};
