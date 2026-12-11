/**
 * Way of Shadow (PHB p.80-81): Shadow Arts (darkness and darkvision cast with ki), Shadow Step, Cloak of Shadows, Opportunist.
 * Pass without trace and silence are left undone: the engine resolves neither spell (no Stealth bonus aura, no zone of silence).
 */
import { type Combatant, type CombatState, addCondition, alive, applyEnterEffects, distance, hasCondition, isIncapacitated, log } from "../../combat.js";
import { breakShadows } from "../../classCombat.js";
import type { Pos } from "../../environment.js";
import { fx, hasF, hostile, reacts, weaponAttack, weaponOptions } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import {
  actionOk, bonusOk, castWithKi, companionReady, foesWithin, freeSpace, friendsWithin, inShadow, kiOk, need, optedOut, payAction, payBonus,
  seesSpace, switchRow, toggleFlag,
} from "./common.js";

const CLOAK = (h: Combatant): string => `${h.id}:cloak`;
const cloaked = (h: Combatant): boolean => h.conditions.some((x) => x.name === "invisible" && x.sourceId === CLOAK(h));

function endCloak(s: CombatState, h: Combatant, why: string): void {
  if (!cloaked(h)) return;
  h.conditions = h.conditions.filter((x) => !(x.name === "invisible" && x.sourceId === CLOAK(h)));
  log(s, `${h.name} steps out of the shadows (${why}).`, "condition");
}

/** Shadow Step (PHB p.80): a space within 60 ft in dim light or darkness that the monk can see, from dim light or darkness. */
function stepOk(s: CombatState, h: Combatant, p: Pos): string | undefined {
  if (!inShadow(s, h.pos)) return "you must be in dim light or darkness";
  if (distance(h.pos, p) > 60) return "more than 60 ft away";
  if (!freeSpace(s, p)) return "that space is not free";
  if (!inShadow(s, p)) return "that space is in bright light";
  if (!seesSpace(s, h, p)) return "you can't see that space";
  return undefined;
}

/** A shadowed free space next to the nearest foe the monk could step to (companions). */
function stepNextTo(s: CombatState, h: Combatant): Pos | undefined {
  const foes = s.combatants.filter((o) => alive(o) && o.hp > 0 && hostile(h, o)).sort((a, b) => distance(h.pos, a.pos) - distance(h.pos, b.pos));
  for (const t of foes) for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const p = { x: t.pos.x + dx, y: t.pos.y + dy };
    if ((dx || dy) && stepOk(s, h, p) === undefined) return p;
  }
  return undefined;
}

export const shadow: SubclassHooks = {
  rows: (_ctx, s, h, why) => {
    const rows = [];
    if (hasF(h, "Shadow Arts")) {
      // Shadow Arts (PHB p.80): 2 ki and an action to cast darkness or darkvision (the engine resolves these two; see the module note).
      rows.push({ id: "sub-shadow-darkness", name: "Shadow Arts: Darkness", cost: "action" as const, target: "point" as const, detail: "2 ki: cast darkness (15-ft sphere of magical darkness, concentration)", blocked: why(actionOk(h), kiOk(h, 2)) });
      rows.push({ id: "sub-shadow-darkvision", name: "Shadow Arts: Darkvision", cost: "action" as const, target: "ally" as const, detail: "2 ki: cast darkvision on a creature you touch (60 ft)", blocked: why(actionOk(h), kiOk(h, 2)) });
    }
    if (hasF(h, "Shadow Step")) rows.push({ id: "sub-shadow-step", name: "Shadow Step", cost: "bonus" as const, target: "point" as const, detail: "teleport up to 60 ft from shadow to shadow; advantage on your next melee attack this turn", blocked: why(bonusOk(h), [inShadow(s, h.pos), "you must be in dim light or darkness"]) });
    if (hasF(h, "Cloak of Shadows")) rows.push({ id: "sub-cloak", name: "Cloak of Shadows", cost: "action" as const, target: "none" as const, detail: "become invisible until you attack, cast a spell or are in bright light", blocked: why(actionOk(h), [inShadow(s, h.pos), "you must be in dim light or darkness"], [!cloaked(h), "already cloaked"]) });
    if (hasF(h, "Opportunist")) rows.push(switchRow("sub-opportunist", "Opportunist", !optedOut(h, "opportunist"), "reaction: melee attack a creature within 5 ft that someone else hits", why));
    return rows;
  },

  targets: (s, h, id) => (id === "sub-shadow-darkvision" ? friendsWithin(s, h, 5).filter((o) => alive(o)) : []),

  use: (ctx, s, h, id, target, aim) => {
    switch (id) {
      case "sub-shadow-darkness": {
        need(aim.point !== undefined, "choose a point");
        castWithKi(ctx, s, h, "Darkness", 2, 2, "Shadow Arts", { point: aim.point as Pos });
        return;
      }
      case "sub-shadow-darkvision": {
        const t = target as Combatant;
        castWithKi(ctx, s, h, "Darkvision", 2, 2, "Shadow Arts", { targetIds: [t.id] });
        // Darkvision (PHB p.230): the touched creature has darkvision out to 60 feet for 8 hours (the whole fight).
        t.senses.darkvision = Math.max(t.senses.darkvision, 60);
        log(s, `${t.name} can see in the dark out to 60 ft.`, "spell");
        return;
      }
      case "sub-shadow-step": {
        need(aim.point !== undefined, "choose a space");
        const p = aim.point as Pos;
        const bad = stepOk(s, h, p);
        need(bad === undefined, `Shadow Step: ${bad}`);
        payBonus(h);
        h.pos = { ...p };
        breakShadows(s, h, "moves");
        log(s, `${h.name} steps through the shadows (Shadow Step).`, "move");
        fx(s, h, "Shadow Step", "move", { target: h, outcome: "buffed" });
        applyEnterEffects(ctx, s, h);
        if (!h.flags.includes("turn:shadow-step")) h.flags.push("turn:shadow-step");
        return;
      }
      case "sub-cloak": {
        need(inShadow(s, h.pos), "you must be in dim light or darkness");
        payAction(h);
        addCondition(h, { name: "invisible", sourceId: CLOAK(h) });
        log(s, `${h.name} wraps the shadows around themself and vanishes (Cloak of Shadows).`, "condition");
        fx(s, h, "Cloak of Shadows", "buff", { target: h, outcome: "buffed" });
        return;
      }
      case "sub-opportunist": { const off = toggleFlag(h, "off:opportunist"); log(s, `Opportunist ${off ? "off" : "on"}.`, "system"); return; }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  // Shadow Step: advantage on the first melee attack made before the end of the turn.
  attackMods: (_s, h, attacker, _t, opt) => (attacker.id === h.id && opt.melee && h.flags.includes("turn:shadow-step") ? { adv: ["Shadow Step"] } : undefined),

  whenHit: (ctx, s, h, attacker, target, opt) => {
    if (attacker.id === h.id) {
      if (opt.melee) h.flags = h.flags.filter((f) => f !== "turn:shadow-step");
      endCloak(s, h, "attacked");
      return;
    }
    // Opportunist (PHB p.81): a creature within 5 ft of the monk is hit by someone else's attack: reaction, one melee attack against it.
    if (!hasF(h, "Opportunist") || !hostile(h, target) || !alive(target) || target.hp <= 0 || s.over) return;
    if (optedOut(h, "opportunist") || !reacts(h) || distance(h.pos, target.pos) > 5) return;
    if (weaponOptions(s, h, target, (o) => o.melee).length === 0) return;
    h.turn.reaction = false;
    log(s, `${h.name} seizes the opening (Opportunist).`, "info");
    weaponAttack(ctx, s, h, target, (o) => o.melee);
  },
  onMiss: (_ctx, s, h, attacker, _t, opt) => {
    if (attacker.id !== h.id) return;
    if (opt.melee) h.flags = h.flags.filter((f) => f !== "turn:shadow-step");
    endCloak(s, h, "attacked");
  },
  afterCast: (_ctx, s, h, caster) => { if (caster.id === h.id) endCloak(s, h, "cast a spell"); },

  // Cloak of Shadows ends in bright light: checked as each turn starts and ends (the engine has no hook for each step of movement).
  anyTurnStart: (_ctx, s, h) => { if (cloaked(h) && !inShadow(s, h.pos)) endCloak(s, h, "bright light"); },
  anyTurnEnd: (_ctx, s, h) => { if (cloaked(h) && (!inShadow(s, h.pos) || h.dead)) endCloak(s, h, "bright light"); },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h) || hasCondition(h, "grappled") || isIncapacitated(h)) return false;
    // Shadow Step next to a foe when none is in reach: the bonus action buys the approach and advantage.
    if (foesWithin(s, h, 5).length === 0 && usable("sub-shadow-step")) {
      const p = stepNextTo(s, h);
      if (p) tryUse("sub-shadow-step", { point: p });
    }
    return false;
  },
};
