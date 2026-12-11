/**
 * Thief (PHB p.97). In a fight:
 * - Supreme Sneak (9th): advantage on the Stealth check to Hide when the thief has spent no more than half its speed on movement
 *   this turn (Combatant.turn.moved, counted in feet of movement spent).
 * - Thief's Reflexes (17th): two turns in the first round of a combat, the second at initiative minus 10; not when surprised. The
 *   second turn is an extra entry in the turn order, added as the first turn of the combat starts and removed once it has passed.
 */
import { type Combatant, type CombatState, alive, byId, effectiveSpeed, log } from "../../combat.js";
import type { SubclassHooks } from "../hooks.js";
import { hasF } from "../kit.js";

/** Inserts the thief's second turn of the first round at initiative - 10, after everyone who goes before that in the order. */
function insertSecondTurn(s: CombatState, h: Combatant): void {
  const init = h.initiative - 10;
  // The order's own tie-break (combat.ts startCombat): higher initiative, then higher Dexterity, then id.
  const ahead = (o: Combatant): boolean => o.initiative > init || (o.initiative === init && (o.abilities.dex > h.abilities.dex || (o.abilities.dex === h.abilities.dex && o.id.localeCompare(h.id) < 0)));
  let j = s.order.indexOf(h.id) + 1;
  while (j < s.order.length && ahead(byId(s, s.order[j] as string))) j++;
  j = Math.max(j, s.turnIndex + 1);
  s.order.splice(j, 0, h.id);
  log(s, `${h.name} will take a second turn this round at initiative ${init} (Thief's Reflexes).`, "info");
}

export const thief: SubclassHooks = {
  stealthAdvantage(_s, h) {
    return hasF(h, "Supreme Sneak") && (h.turn.moved ?? 0) <= Math.floor(effectiveSpeed(h) / 2);
  },
  anyTurnStart(_ctx, s, h) {
    if (!hasF(h, "Thief's Reflexes")) return;
    if (!h.flags.includes("reflexes-done")) {
      h.flags.push("reflexes-done");
      if (s.round === 1 && alive(h) && !h.flags.includes("surprised")) insertSecondTurn(s, h);
      return;
    }
    // Once the second turn has passed (or the first round is over), the extra entry leaves the order; the actor stays the same.
    const first = s.order.indexOf(h.id);
    const second = first < 0 ? -1 : s.order.indexOf(h.id, first + 1);
    if (second >= 0 && second !== s.turnIndex && (s.round >= 2 || second < s.turnIndex)) {
      s.order.splice(second, 1);
      if (second < s.turnIndex) s.turnIndex -= 1;
    }
  },
};
