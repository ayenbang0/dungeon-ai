/**
 * Arcane Trickster (PHB p.97-98). Spellcasting and its slots are handled centrally (character.ts castingClass). In a fight:
 * - Magical Ambush (9th): a creature the rogue is hidden from when the spell is cast saves against it with disadvantage.
 * - Versatile Trickster (13th): a bonus action designates a creature within 5 ft of the Mage Hand for advantage on the rogue's
 *   attacks against it until the end of the turn. The hand appears where the rogue stands when Mage Hand is cast, lasts 1 minute,
 *   vanishes beyond 30 ft of the rogue, and moves up to 30 ft with an action (the spell) or, by Mage Hand Legerdemain, with the
 *   bonus action of Cunning Action.
 * - Spell Thief (17th): the reaction to a hostile spell that calls for the rogue's saving throw; the caster saves against the rogue's
 *   spell save DC with its spellcasting ability, and on a failure the spell has no effect on the rogue, who learns it (1st level and
 *   up, of a level the rogue can cast) while the caster loses it. Spells that make an attack roll or need no save are not covered.
 */
import {
  type Combatant, type CombatState, alive, canSee, hasCondition, isIncapacitated, log, rollSave,
} from "../../combat.js";
import { type Pos, distanceFeet, inBounds, propsAt } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dropTags, fx, hasF, hostile, left, lvl, reacts, spend, tag, weaponTargets } from "../kit.js";
import { dropFlags, subF } from "./common.js";

const HAND = "mage-hand:";
const AMBUSH = "ambush-cast:";

/** Where the rogue's Mage Hand floats, if it is out (it vanishes after 1 minute or beyond 30 ft of the rogue). */
function handOf(s: CombatState, h: Combatant): Pos | undefined {
  const t = tag(h, HAND);
  if (!t) return undefined;
  const [xy, until] = t.split(":") as [string, string];
  const [x, y] = xy.split(",").map(Number) as [number, number];
  const p = { x, y };
  if (s.round > Number(until) || distanceFeet(p, h.pos) > 30 || h.dead) {
    dropTags(h, (e) => e.startsWith(HAND));
    log(s, `${h.name}'s Mage Hand vanishes.`, "spell");
    return undefined;
  }
  return p;
}
const setHand = (h: Combatant, p: Pos, until: number): void => { dropTags(h, (e) => e.startsWith(HAND)); h.effects.push(`${HAND}${p.x},${p.y}:${until}`); };

/** Highest spell level an Arcane Trickster can cast (PHB p.98, Arcane Trickster Spellcasting table). */
const maxSpellLevel = (h: Combatant): number => (lvl(h) >= 19 ? 4 : lvl(h) >= 13 ? 3 : lvl(h) >= 7 ? 2 : 1);

/** Creatures near the hand the rogue may designate with Versatile Trickster. */
function vtTargets(s: CombatState, h: Combatant): Combatant[] {
  const p = handOf(s, h);
  if (!p) return [];
  return s.combatants.filter((o) => alive(o) && o.id !== h.id && hostile(h, o) && distanceFeet(o.pos, p) <= 5);
}

export const arcaneTrickster: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    // Spell Thief: once per long rest (PHB p.98).
    return subF(data, ch, "Spell Thief") ? { "Spell Thief": { max: 1, per: "long" } } : {};
  },

  turnStart(_ctx, s, h) {
    const t = tag(h, HAND);
    if (t && s.round >= Number(t.split(":")[1])) { dropTags(h, (e) => e.startsWith(HAND)); log(s, `${h.name}'s Mage Hand fades (1 minute).`, "spell"); }
  },
  turnEnd(_ctx, s, h) {
    dropFlags(h, (f) => f.startsWith("turn:vt:"));
    handOf(s, h);
  },
  anyTurnEnd(_ctx, s, h) { if (tag(h, HAND)) handOf(s, h); },

  // ---------------------------------------------------------------- Magical Ambush
  castKind(s, h, _spell, kind) {
    // Remember who cannot see the hidden caster as the spell is cast: speaking its verbal component gives the caster away right after.
    dropTags(h, (e) => e.startsWith(AMBUSH));
    if (hasF(h, "Magical Ambush") && h.hiddenStealth !== undefined) {
      const unseen = s.combatants.filter((o) => o.id !== h.id && alive(o) && !canSee(s, o, h)).map((o) => o.id);
      if (unseen.length > 0) h.effects.push(`${AMBUSH}${unseen.join(",")}`);
    }
    return kind;
  },
  spellSave(ctx, s, h, caster, spell, target) {
    // Spell Thief (PHB p.98): the targeted rogue turns a hostile spell of 1st level or higher back on its caster.
    if (target.id === h.id && caster.id !== h.id && hostile(caster, h) && spell.level >= 1 && hasF(h, "Spell Thief") && left(h, "Spell Thief") > 0 && reacts(h) && !isIncapacitated(h)) {
      spend(h, "Spell Thief");
      h.turn.reaction = false;
      const dc = h.spellDc ?? 8 + h.proficiency;
      log(s, `${h.name} reaches for ${caster.name}'s ${spell.name} (Spell Thief).`, "spell");
      const saved = rollSave(ctx, s, caster, caster.spellAbility ?? "int", dc, { label: `${caster.name} ${(caster.spellAbility ?? "int").toUpperCase()} save vs Spell Thief` }).success;
      fx(s, h, "Spell Thief", "other", { target: caster, outcome: saved ? "saved" : "failed-save" });
      if (!saved) {
        if (spell.level <= maxSpellLevel(h)) {
          if (!h.spells.includes(spell.name)) h.spells.push(spell.name);
          caster.spells = caster.spells.filter((n) => n.toLowerCase() !== spell.name.toLowerCase());
          log(s, `${h.name} steals ${spell.name}: ${caster.name} cannot cast it for 8 hours, and ${h.name} can cast it with their own slots.`, "spell");
        } else log(s, `${spell.name} has no effect on ${h.name} (Spell Thief), but it is beyond the spells ${h.name} can cast.`, "spell");
        return { autoSuccess: true, noneOnSuccess: true, note: "Spell Thief" };
      }
    }
    if (caster.id !== h.id) return undefined;
    const ids = tag(h, AMBUSH)?.split(",") ?? [];
    if (!ids.includes(target.id)) return undefined;
    log(s, `${target.name} never saw ${h.name} coming: disadvantage on the save (Magical Ambush).`, "spell");
    return { disadvantage: true };
  },
  afterCast(_ctx, s, h, caster, spell) {
    if (caster.id !== h.id) return;
    dropTags(h, (e) => e.startsWith(AMBUSH));
    // Mage Hand (PHB p.256): a spectral hand for 1 minute; recasting the spell replaces it. It appears in the caster's space.
    if (spell.name.toLowerCase() === "mage hand") { setHand(h, h.pos, s.round + 10); log(s, `A spectral hand appears beside ${h.name}.`, "spell"); }
  },

  // ---------------------------------------------------------------- Versatile Trickster
  attackMods(_s, h, attacker, target) {
    if (attacker.id === h.id && h.flags.includes(`turn:vt:${target.id}`)) return { adv: ["Versatile Trickster"] };
    return undefined;
  },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Versatile Trickster")) return [];
    const p = handOf(s, h);
    const noHand: [boolean, string] = [p !== undefined, "no Mage Hand out (cast Mage Hand first)"];
    return [
      { id: "sub-versatile-trickster", name: "Versatile Trickster", cost: "bonus", target: "foe", detail: "advantage on your attacks against a creature within 5 ft of your Mage Hand this turn", blocked: why([h.turn.bonus, "no bonus action left"], noHand, [vtTargets(s, h).length > 0, "no creature within 5 ft of the hand"]) },
      { id: "sub-hand-bonus", name: "Mage Hand: move (Legerdemain)", cost: "bonus", target: "point", detail: "move the hand up to 30 ft with Cunning Action", blocked: why([h.turn.bonus, "no bonus action left"], noHand) },
      { id: "sub-hand-action", name: "Mage Hand: move", cost: "action", target: "point", detail: "move the hand up to 30 ft", blocked: why([h.turn.action, "no action left"], noHand) },
    ];
  },
  targets(s, h, id) { return id === "sub-versatile-trickster" ? vtTargets(s, h) : []; },
  use(_ctx, s, h, id, target, aim) {
    if (id === "sub-versatile-trickster") {
      const t = target as Combatant;
      if (!vtTargets(s, h).some((o) => o.id === t.id)) throw new Error(`${t.name} is not within 5 ft of the Mage Hand`);
      h.turn.bonus = false;
      h.flags.push(`turn:vt:${t.id}`);
      log(s, `${h.name}'s spectral hand distracts ${t.name} (Versatile Trickster).`, "spell");
      fx(s, h, "Versatile Trickster", "other", { target: t, outcome: "hit" });
      return;
    }
    if (id === "sub-hand-bonus" || id === "sub-hand-action") {
      const from = handOf(s, h);
      if (!from) throw new Error("no Mage Hand out");
      const p = aim.point;
      if (!p || !inBounds(s.env, p) || !propsAt(s.env, p).passable) throw new Error("the hand needs an open spot on the battlefield");
      if (distanceFeet(from, p) > 30) throw new Error("the hand moves at most 30 ft");
      if (distanceFeet(h.pos, p) > 30) throw new Error("the hand would vanish more than 30 ft from you");
      if (id === "sub-hand-bonus") h.turn.bonus = false; else h.turn.action = false;
      setHand(h, p, Number(tag(h, HAND)?.split(":")[1] ?? s.round));
      log(s, `${h.name} moves the spectral hand.`, "spell");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Designate a foe next to the hand that the rogue can strike this turn (advantage turns on Sneak Attack).
    if (!usable("sub-versatile-trickster") || hasCondition(h, "incapacitated")) return false;
    const strikable = new Set(weaponTargets(s, h).map((t) => t.id));
    const t = vtTargets(s, h).filter((o) => strikable.has(o.id)).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-versatile-trickster", { targetId: t.id });
    return false;
  },
};
