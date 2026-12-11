/**
 * School of Necromancy (PHB p.118-119).
 * - Grim Harvest (2nd): once per turn, when the wizard kills one or more creatures with a spell of 1st level or higher, it regains
 *   hit points equal to twice the spell's level, three times for a necromancy spell; not for constructs or undead. "Kills": the
 *   creature dies (a monster at 0 hit points, a character killed outright), not a character who only falls unconscious.
 * - Inured to Undeath (10th): resistance to necrotic damage. (Its immunity to hit point maximum reduction has nothing to act on:
 *   the engine never reduces a hit point maximum.)
 * - Command Undead (14th): an action against an undead within 60 feet the wizard can see: Charisma save against the wizard's spell
 *   save DC (with advantage if its Intelligence is 8 or higher) or it becomes friendly and obeys the wizard (it joins the wizard's
 *   side and fights for it) until the wizard uses the feature again. A creature that succeeds is immune for good.
 * Necromancy Savant is outside a fight. Undead Thralls raises and strengthens undead servants with animate dead: summoned
 * creatures are not put on the map, so it is not wired.
 */
import { type Combatant, type CombatState, alive, canSee, creatureType, enemiesOf, healCombatant, log, rollSave } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { feet, fx, hasF, oncePerTurn } from "../kit.js";
import { castOf, school, spellOfDamage, subHas } from "./shared.js";

const COMMANDED = (h: Combatant): string => `commanded:${h.id}:`;
const COMMAND_IMMUNE = (h: Combatant): string => `command-immune:${h.id}`;

const UNDEAD = "creature:undead";

/** Undead foes within 60 feet the wizard can see and that have not resisted it (undead are tagged when the fight begins). */
const commandTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.effects.includes(UNDEAD) && feet(h, e) <= 60 && canSee(s, h, e) && !e.effects.includes(COMMAND_IMMUNE(h)));

export const necromancy: SubclassHooks = {
  build(data, ch, c) {
    // Inured to Undeath (PHB p.119): resistance to necrotic damage.
    if (subHas(data, ch, "Inured to Undeath") && !c.resist.some((r) => r.includes("necrotic"))) c.resist.push("necrotic");
  },

  afterDamage(ctx, s, h, target, dealt, _type, info) {
    if (dealt <= 0 || info.by?.id !== h.id || !target.dead || h.dead || !hasF(h, "Grim Harvest")) return;
    const spell = spellOfDamage(ctx, info);
    if (!spell || spell.level < 1) return;
    const kind = creatureType(ctx, target);
    if (/construct|undead/.test(kind)) return;
    if (!oncePerTurn(s, h, "grim-harvest")) return;
    // Twice the spell's level (the slot level when upcast, PHB p.201), three times for a necromancy spell.
    const level = castOf(s, h, spell).level;
    const amount = (school(spell) === "necromancy" ? 3 : 2) * level;
    log(s, `${h.name} reaps the life of ${target.name} (Grim Harvest).`, "heal");
    healCombatant(s, h, amount);
    fx(s, h, "Grim Harvest", "heal", { target: h, outcome: "healed", damageType: "necrotic" });
  },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasF(h, "Command Undead")) return [];
    return [{ id: "sub-command-undead", name: "Command Undead", cost: "action", target: "foe", detail: `an undead within 60 ft: CHA save (DC ${h.spellDc ?? "?"}) or it obeys you`, blocked: why([h.turn.action, "no action left"]) }];
  },

  // Marks the undead on the battlefield as the fight begins, so the target list can show them.
  initiative(ctx, s, h) {
    if (hasF(h, "Command Undead")) for (const c of s.combatants) if (/undead/.test(creatureType(ctx, c)) && !c.effects.includes(UNDEAD)) c.effects.push(UNDEAD);
    return 0;
  },

  targets(s, h, id) { return id === "sub-command-undead" ? commandTargets(s, h) : []; },

  use(ctx, s, h, id, target) {
    if (id !== "sub-command-undead") throw new Error(`unknown feature ${id}`);
    if (!h.turn.action) throw new Error("no action left");
    if (target && /undead/.test(creatureType(ctx, target)) && !target.effects.includes(UNDEAD)) target.effects.push(UNDEAD);
    if (!target || !commandTargets(s, h).some((t) => t.id === target.id)) throw new Error("Command Undead needs an undead within 60 ft that you can see");
    h.turn.action = false;
    // Only one creature obeys at a time: the one commanded before goes back to its own side.
    for (const old of s.combatants) {
      const t = old.effects.find((e) => e.startsWith(COMMANDED(h)));
      if (!t) continue;
      old.side = t.slice(COMMANDED(h).length) as Combatant["side"];
      old.effects = old.effects.filter((e) => e !== t);
      log(s, `${old.name} is no longer bound to ${h.name}.`, "condition");
    }
    const smart = target.abilities.int >= 8;
    const dc = h.spellDc ?? 8 + h.proficiency + Math.floor((h.abilities.int - 10) / 2);
    const ok = rollSave(ctx, s, target, "cha", dc, { advantage: smart, label: `${target.name} CHA save vs Command Undead` }).success;
    if (ok) {
      target.effects.push(COMMAND_IMMUNE(h));
      fx(s, h, "Command Undead", "other", { target, outcome: "saved" });
      return;
    }
    target.effects.push(`${COMMANDED(h)}${target.side}`);
    target.side = h.side;
    log(s, `${target.name} bows to ${h.name}'s will (Command Undead).`, "condition");
    fx(s, h, "Command Undead", "other", { target, outcome: "failed-save" });
  },

  // A companion commands the strongest undead foe in reach worth an action (20 hit points or more).
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-command-undead")) return false;
    const t = commandTargets(s, h).filter((e) => e.hp >= 20).sort((a, b) => b.hp - a.hp)[0];
    return t !== undefined && tryUse("sub-command-undead", { targetId: t.id });
  },
};
