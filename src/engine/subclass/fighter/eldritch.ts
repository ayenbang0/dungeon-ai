/**
 * Eldritch Knight (PHB p.74-75). Spellcasting is core (character.ts castingClass). Weapon Bond has nothing to do in a fight here:
 * the engine never disarms a character or leaves a weapon out of reach.
 *
 * - War Magic (7th, PHB p.75): after using the action to cast a cantrip, one weapon attack as a bonus action.
 * - Eldritch Strike (10th): a creature hit by the knight's weapon attack has disadvantage on the next saving throw it makes against
 *   a spell the knight casts before the end of the knight's next turn.
 * - Arcane Charge (15th): when using Action Surge, teleport up to 30 feet to an unoccupied space the knight can see, before or after
 *   the additional action (a free step any time in the turn the surge was used).
 * - Improved War Magic (18th): the bonus-action weapon attack follows any spell cast with the action.
 */
import { type Combatant, type CombatState, type Ctx, addFlag, applyEnterEffects, distance, enemiesOf, log } from "../../combat.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, isTurnOf, weaponAttack, weaponTargets } from "../kit.js";
import { ageMarks, dropMark, hasMark, markUntilNextTurnEnd, visibleFreeCell } from "./common.js";

const STRIKE = "eldritch-strike";

/** The free space a fleeing companion teleports to: farthest from the nearest foe, within 30 ft. */
function escapeCell(s: CombatState, h: Combatant): { x: number; y: number } | undefined {
  const foes = enemiesOf(s, h);
  let best: { x: number; y: number } | undefined, bestD = -1;
  for (let dx = -6; dx <= 6; dx++) for (let dy = -6; dy <= 6; dy++) {
    const p = { x: h.pos.x + dx, y: h.pos.y + dy };
    if (!visibleFreeCell(s, h, h.pos, p, 30, h)) continue;
    const d = Math.min(...foes.map((f) => distance(f.pos, p)));
    if (d > bestD) { bestD = d; best = p; }
  }
  return best;
}

export const eldritchKnight: SubclassHooks = {
  afterCast(ctx, s, h, caster, spell, info) {
    void ctx;
    if (caster.id !== h.id || info.kind !== "action") return;
    if (hasF(h, "Improved War Magic") || (spell.level === 0 && hasF(h, "War Magic"))) addFlag(h, "turn:war-magic");
  },
  onHit(ctx, s, h, attacker, target, opt) {
    void ctx;
    if (attacker.id === h.id && opt.weapon && hasF(h, "Eldritch Strike") && target.side !== h.side) markUntilNextTurnEnd(s, h, target, STRIKE);
    return 0;
  },
  spellSave(ctx, s, h, caster, spell, target) {
    void ctx; void spell;
    if (caster.id !== h.id || !hasMark(target, h, STRIKE)) return;
    dropMark(target, h, STRIKE);
    log(s, `${target.name} is unsettled by ${h.name}'s Eldritch Strike (disadvantage on the save).`, "spell");
    return { disadvantage: true };
  },
  turnEnd(ctx, s, h) { void ctx; ageMarks(s, h, STRIKE); },

  rows(ctx, s, h, why) {
    void ctx;
    const rows = [];
    if (hasF(h, "War Magic")) {
      rows.push({
        id: "sub-war-magic", name: hasF(h, "Improved War Magic") ? "Improved War Magic" : "War Magic", cost: "bonus" as const, target: "foe" as const,
        detail: hasF(h, "Improved War Magic") ? "one weapon attack after casting a spell with your action" : "one weapon attack after casting a cantrip with your action",
        blocked: why([h.turn.bonus, "no bonus action left"], [h.flags.includes("turn:war-magic"), hasF(h, "Improved War Magic") ? "cast a spell with your action first" : "cast a cantrip with your action first"], [weaponTargets(s, h).length > 0, "no foe within reach"]),
      });
    }
    if (hasF(h, "Arcane Charge")) {
      rows.push({
        id: "sub-arcane-charge", name: "Arcane Charge", cost: "free" as const, target: "point" as const, detail: "teleport up to 30 ft to a free space you can see",
        blocked: why([h.flags.includes("turn:surged"), "use Action Surge first"], [!h.flags.includes("turn:arcane-charge"), "already teleported this surge"]),
      });
    }
    return rows;
  },
  targets(s, h, id) { return id === "sub-war-magic" ? weaponTargets(s, h) : []; },
  use(ctx, s, h, id, target, aim) {
    if (id === "sub-war-magic") {
      if (!target) throw new Error("War Magic needs a target");
      h.turn.bonus = false;
      h.flags = h.flags.filter((f) => f !== "turn:war-magic");
      log(s, `${h.name} follows the spell with a weapon attack (War Magic).`, "info");
      weaponAttack(ctx, s, h, target);
      return;
    }
    if (id === "sub-arcane-charge") {
      const p = aim.point;
      if (!p) throw new Error("Arcane Charge needs a destination");
      if (!visibleFreeCell(s, h, h.pos, p, 30, h)) throw new Error("Arcane Charge needs a free space you can see within 30 ft");
      addFlag(h, "turn:arcane-charge");
      h.pos = { ...p };
      delete h.hiddenStealth;
      log(s, `${h.name} vanishes and reappears 30 ft away in a flash (Arcane Charge).`, "move");
      fx(s, h, "Arcane Charge", "move");
      applyEnterEffects(ctx, s, h);
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    void ctx;
    if (usable("sub-war-magic")) {
      const t = weaponTargets(s, h).sort((a, b) => a.hp - b.hp)[0];
      if (t) tryUse("sub-war-magic", { targetId: t.id });
    }
    // Arcane Charge after the surged action: a badly hurt knight next to a foe teleports away.
    if (isTurnOf(s, h) && usable("sub-arcane-charge") && h.hp <= h.maxHp / 3 && enemiesOf(s, h).some((e) => e.hp > 0 && distance(e.pos, h.pos) <= 5)) {
      const p = escapeCell(s, h);
      if (p) tryUse("sub-arcane-charge", { point: p });
    }
  },
};
