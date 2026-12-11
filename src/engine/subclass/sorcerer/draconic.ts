/**
 * Draconic Bloodline (PHB p.102-103).
 * - Dragon Ancestor (p.102): the dragon type decides the damage type of Elemental Affinity. The choice is kept in the character's
 *   `ancestry` field (the same field a dragonborn's Draconic Ancestry uses); `chooseDragonAncestor` sets it. Its languages and the
 *   doubled proficiency on Charisma checks with dragons are not combat features.
 * - Draconic Resilience (p.102): the hit points are added in character.ts / party.ts; the unarmored AC of 13 + Dexterity is here.
 * - Elemental Affinity (p.102): + Charisma modifier to one damage roll of a spell of the ancestry's type; 1 sorcery point for
 *   resistance to that type (1 hour).
 * - Dragon Wings (p.103): a bonus action sprouts wings (flying speed equal to the current speed), dismissed the same way; not while
 *   wearing armor.
 * - Draconic Presence (p.103): an action and 5 sorcery points, a 60-foot aura of awe (charmed) or fear (frightened) for 1 minute with
 *   concentration; hostile creatures starting their turn in it make a Wisdom save, immune for 24 hours on a success.
 */
import type { Character } from "../../character.js";
import type { GameData } from "../../data.js";
import { type Combatant, type CombatState, type Ctx, addCondition, alive, endConcentration, enemiesOf, isIncapacitated, log } from "../../combat.js";
import { ancestryOptions } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, featureSave, feet, fx, hasF, hostile, mod } from "../kit.js";
import { dropTag, isFlyingBy, oneMinute, points, setTag, spendPoints, startFlying, stopFlying, tagOf } from "./common.js";

/** Dragon Ancestor table (PHB p.102): dragon to damage type. */
export const DRAGON_ANCESTORS: Readonly<Record<string, string>> = {
  Black: "acid", Blue: "lightning", Brass: "fire", Bronze: "lightning", Copper: "acid", Gold: "fire", Green: "poison", Red: "fire", Silver: "cold", White: "cold",
};

/** The damage type of a Draconic Bloodline sorcerer's ancestor, or undefined while none is chosen. */
export function dragonAncestorType(ch: Character): string | undefined {
  const key = Object.keys(DRAGON_ANCESTORS).find((k) => k.toLowerCase() === (ch.ancestry ?? "").toLowerCase());
  return key ? DRAGON_ANCESTORS[key] : undefined;
}

/**
 * Chooses a Draconic Bloodline sorcerer's dragon ancestor (PHB p.102). A dragonborn already has one from its race in the same field;
 * changing it would change its breath weapon, so a dragonborn's sorcerous ancestor follows its Draconic Ancestry here.
 */
export function chooseDragonAncestor(data: GameData, ch: Character, dragon: string): void {
  const key = Object.keys(DRAGON_ANCESTORS).find((k) => k.toLowerCase() === dragon.trim().toLowerCase());
  if (!key) throw new Error(`no dragon ancestor called ${dragon}`);
  if (ancestryOptions(data, ch.raceName).length > 0 && ch.ancestry && ch.ancestry !== key) throw new Error(`${ch.name}'s dragon ancestor follows the ${ch.ancestry} ancestry of the race`);
  ch.ancestry = key;
}

const affinity = (c: Combatant): string | undefined => (hasF(c, "Elemental Affinity") ? tagOf(c, "sorc-ancestor:") : undefined);
const PRESENCE = "Draconic Presence";

function endPresenceIfOver(s: CombatState, h: Combatant): void {
  if (h.concentration?.spell !== PRESENCE) { dropTag(h, "dp-until:"); dropTag(h, "dp-mode:"); return; }
  const until = Number(tagOf(h, "dp-until:") ?? Infinity);
  if (s.round > until) endConcentration(s, h, `${h.name}'s Draconic Presence fades (a minute has passed).`);
  else if (isIncapacitated(h)) endConcentration(s, h, `${h.name}'s Draconic Presence ends (incapacitated).`);
  if (h.concentration?.spell !== PRESENCE) { dropTag(h, "dp-until:"); dropTag(h, "dp-mode:"); }
}

export const draconic: SubclassHooks = {
  armorClass(data, ch, ac) {
    // Draconic Resilience (PHB p.102): unarmored AC 13 + Dexterity modifier instead of 10 + Dexterity; a shield still adds.
    const armor = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
    return armor?.armor ? ac : ac + 3;
  },
  build(data, ch, c) {
    const t = dragonAncestorType(ch);
    if (t) setTag(c, "sorc-ancestor:", t);
    const armor = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
    if (armor?.armor) c.effects.push("sorc-armored");
  },

  spellDamage(_ctx, _s, h, caster, spell, _target, type) {
    // Elemental Affinity (PHB p.102): the Charisma modifier on one damage roll of a spell of the ancestry's type. A save spell rolls
    // its damage once for every target, so every target takes the bonus; an attack spell rolls per target, so only the first roll.
    if (caster.id !== h.id || type !== affinity(h)) return 0;
    const cha = mod(h, "cha");
    if (cha <= 0) return 0;
    if (spell.mechanics.attack) { if (h.flags.includes("ea-used")) return 0; h.flags.push("ea-used"); }
    return cha;
  },
  afterCast(_ctx, _s, h, caster, spell) {
    if (caster.id !== h.id) return;
    h.flags = h.flags.filter((f) => f !== "ea-used");
    const t = affinity(h);
    if (t && (spell.mechanics.damage ?? []).some((d) => String(d.type).toLowerCase() === t)) h.flags.push("turn:ea-resist");
  },

  turnStart(_ctx, s, h) { endPresenceIfOver(s, h); },
  anyTurnStart(ctx, s, h, actor) {
    if (h.concentration?.spell !== PRESENCE) return;
    endPresenceIfOver(s, h);
    if (h.concentration?.spell !== PRESENCE || !hostile(h, actor) || !alive(actor) || actor.hp <= 0 || feet(h, actor) > 60) return;
    const mode = tagOf(h, "dp-mode:") === "awe" ? "charmed" : "frightened";
    if (actor.effects.includes(`dp-immune@${h.id}`) || actor.conditions.some((x) => x.name === mode && x.sourceId === h.id)) return;
    if (featureSave(ctx, s, actor, "wis", h.spellDc ?? dcOf(h, "cha"), PRESENCE, [mode])) {
      actor.effects.push(`dp-immune@${h.id}`);
      log(s, `${actor.name} is immune to ${h.name}'s Draconic Presence for 24 hours.`, "condition");
      return;
    }
    if (addCondition(actor, { name: mode, sourceId: h.id })) {
      h.concentration.targets.push(actor.id);
      log(s, `${actor.name} is ${mode} by ${h.name}'s Draconic Presence.`, "condition");
    }
  },

  rows(_ctx, s, h, why) {
    const rows = [];
    const t = h.turn;
    if (hasF(h, "Elemental Affinity") && affinity(h) && h.flags.includes("turn:ea-resist")) {
      const type = affinity(h) as string;
      rows.push({ id: "sub-elemental-resist", name: `Elemental Affinity: resist ${type}`, cost: "free" as const, target: "none" as const, detail: `1 sorcery point: resistance to ${type} for 1 hour (${points(h)} left)`,
        blocked: why([points(h) >= 1, "no sorcery points left"], [!h.resist.includes(type), `already resistant to ${type}`]) });
    }
    if (hasF(h, "Dragon Wings")) {
      const up = isFlyingBy(h, "dragon-wings");
      rows.push({ id: "sub-dragon-wings", name: up ? "Dragon Wings: dismiss" : "Dragon Wings", cost: "bonus" as const, target: "none" as const, toggle: true, on: up,
        detail: up ? "fold your wings and land" : `sprout wings: fly at your speed (${h.speed} ft)`,
        blocked: why([t.bonus, "no bonus action left"], [up || !h.effects.includes("sorc-armored"), "your armor has no room for wings"]) });
    }
    if (hasF(h, PRESENCE)) {
      const on = h.concentration?.spell === PRESENCE;
      for (const mode of ["awe", "fear"] as const) rows.push({ id: `sub-draconic-presence-${mode}`, name: `Draconic Presence (${mode})`, cost: "action" as const, target: "none" as const,
        detail: `5 sorcery points: hostile creatures starting their turn within 60 ft save (Wis, DC ${h.spellDc ?? dcOf(h, "cha")}) or are ${mode === "awe" ? "charmed" : "frightened"}; concentration, 1 minute (${points(h)} left)`,
        blocked: why([t.action, "no action left"], [points(h) >= 5, "needs 5 sorcery points"], [!on, "already exuding it"]) });
    }
    void s;
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-elemental-resist") {
      const type = affinity(h);
      if (!type || !h.flags.includes("turn:ea-resist")) throw new Error("cast a spell of your ancestry's type first");
      if (h.resist.includes(type)) throw new Error(`already resistant to ${type}`);
      spendPoints(h, 1);
      h.resist.push(type);
      h.flags = h.flags.filter((f) => f !== "turn:ea-resist");
      log(s, `${h.name} takes on draconic resistance to ${type} (Elemental Affinity, 1 sorcery point).`, "spell");
      fx(s, h, "Elemental Affinity", "buff", { damageType: type });
      return;
    }
    if (id === "sub-dragon-wings") {
      if (!h.turn.bonus) throw new Error("no bonus action left");
      if (isFlyingBy(h, "dragon-wings")) {
        h.turn.bonus = false;
        log(s, `${h.name} folds the dragon wings away.`, "move");
        stopFlying(ctx, s, h, "dragon-wings");
        return;
      }
      if (h.effects.includes("sorc-armored")) throw new Error("your armor has no room for wings");
      h.turn.bonus = false;
      // Dragon Wings (PHB p.103): a flying speed equal to the current speed.
      startFlying(h, "dragon-wings", h.speed);
      log(s, `${h.name} sprouts dragon wings (fly ${h.flySpeed} ft).`, "move");
      fx(s, h, "Dragon Wings", "move");
      return;
    }
    const m = /^sub-draconic-presence-(awe|fear)$/.exec(id);
    if (m) {
      if (!h.turn.action) throw new Error("no action left");
      if (h.concentration?.spell === PRESENCE) throw new Error("already exuding it");
      if (points(h) < 5) throw new Error("needs 5 sorcery points");
      spendPoints(h, 5);
      h.turn.action = false;
      if (h.concentration) endConcentration(s, h);
      h.concentration = { spell: PRESENCE, targets: [] };
      setTag(h, "dp-mode:", m[1] as string);
      setTag(h, "dp-until:", oneMinute(s));
      log(s, `${h.name} exudes the ${m[1]} of a dragon (Draconic Presence, 5 sorcery points).`, "spell");
      fx(s, h, PRESENCE, "aura");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  aiBefore(_ctx, s, h, usable, tryUse) {
    // Fear (disadvantage on attacks while frightened) when at least two foes are within the aura and the points allow it.
    const near = enemiesOf(s, h).filter((e) => e.hp > 0 && feet(h, e) <= 60 && !e.effects.includes(`dp-immune@${h.id}`));
    if (near.length >= 2 && points(h) >= 7 && !h.concentration && usable("sub-draconic-presence-fear")) return tryUse("sub-draconic-presence-fear");
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    const type = affinity(h);
    if (type && usable("sub-elemental-resist") && enemiesOf(s, h).some((e) => e.attacks.some((a) => a.damage.some((d) => d.type.toLowerCase() === type)))) tryUse("sub-elemental-resist");
  },
};

