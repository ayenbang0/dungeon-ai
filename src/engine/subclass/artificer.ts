/**
 * Artificer subclass features in a fight (Tasha's Cauldron of Everything pp.14-20). Each entry maps a subclass name (as in
 * data/subclasses) to its hooks (hooks.ts).
 *
 * - Alchemist: Experimental Elixir (drink or administer; brew more with a slot), Alchemical Savant, Restorative Reagents' temporary
 *   hit points, Chemical Mastery's resistances and its free Heal.
 * - Armorer: the Armor Model weapons (Thunder Gauntlets with their distracting pulse and Defensive Field; Lightning Launcher with its
 *   extra 1d6 and Powered Steps) and Perfected Armor (Guardian's pull, Infiltrator's glimmer).
 * - Artillerist: Arcane Firearm. The Eldritch Cannon (and so Explosive Cannon and Fortified Position) is an object on the map that
 *   can be attacked and fires from its own square; the engine has no such object, so it is not modeled.
 * - Battle Smith: Battle Ready (martial weapons, Intelligence with magic weapons) and Arcane Jolt. The Steel Defender is a creature
 *   on the map and is not modeled.
 *
 * Extra Attack (Armorer, Battle Smith) is in the character's feature list and counted by combat.ts attacksPerAction; specialist
 * spells are granted centrally (subclass/index.ts subclassSpells).
 */
import type { Character } from "../character.js";
import type { AttackOption, Combatant, CombatState, Ctx } from "../combat.js";
import type { GameData } from "../data.js";
import type { Spell } from "../../data/schema.js";
import type { FeatureRow } from "../features.js";
import type { Pool } from "../featureRules.js";
import type { SubclassHooks, SubclassModule, Why } from "./hooks.js";
import { proficiency } from "../character.js";
import { alive, canSee, creatureType, distance, hasCondition, healCombatant, isIncapacitated, log, removeCondition } from "../combat.js";
import { parseDice, roll } from "../dice.js";
import { propsAt, samePos } from "../environment.js";
import { abilityMod } from "../tables.js";
import { hasSubFeature } from "./index.js";
import {
  addTag, dcOf, dealDamage, dropTags, featureSave, feet, fx, hasF, hasPool, hostile, isTurnOf, left, lvl, mod, oncePerTurn, reacts, spend, weaponAttack,
  weaponOptions,
} from "./kit.js";

// ---------------------------------------------------------------- shared helpers

const intMod = (c: Combatant): number => mod(c, "int");
const fmt = (dice: string, n: number): string => (n === 0 ? dice : `${dice}${n > 0 ? "+" : ""}${n}`);
const lc = (s: string): string => s.trim().toLowerCase();
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** Adds `n` to the flat part of a damage expression ("1d8+2" -> "1d8+5"; a dice-less "1+3" -> "7"). */
function addFlat(expr: string, n: number): string {
  const m = /^(\d+d\d+)?(.*)$/.exec(expr.replace(/\s+/g, "")) as RegExpExecArray;
  const flat = (m[2]?.match(/[+-]?\d+/g) ?? []).map(Number).reduce((a, b) => a + b, 0) + n;
  return m[1] ? fmt(m[1], flat) : String(flat);
}

/**
 * An artificer spell: on the artificer spell list (TCE p.11) or one of the holder's specialist spells, which "count as artificer
 * spells for you". Only these are cast through artisan's tools or an Arcane Firearm (TCE p.10, Spellcasting: the focus is
 * thieves' tools or artisan's tools for any spell of this Spellcasting feature).
 */
function isArtificerSpell(data: GameData, h: Combatant, spell: Spell): boolean {
  const key = Object.keys(data.classSpellLists).find((k) => lc(k) === "artificer");
  const lists = key ? data.classSpellLists[key] : undefined;
  if (lists && Object.values(lists).some((names) => names.some((n) => lc(n) === lc(spell.name)))) return true;
  const sub = h.sub ? data.subclasses.find(h.sub.name) : undefined;
  return Boolean(sub?.grantedSpells.some((g) => g.level <= lvl(h) && g.spells.some((n) => lc(n) === lc(spell.name))));
}

/** A spell whose damage is rolled once and shared by every target (a save spell), as opposed to one roll per attack or ray. */
const sharedRoll = (spell: Spell): boolean => Boolean(spell.mechanics.save) && !spell.mechanics.attack;
/** The spell rolls dice for damage of `type` (not a flat number). */
const rollsDamage = (spell: Spell, type: string): boolean => (spell.mechanics.damage ?? []).some((p) => lc(p.type) === type && parseDice(p.dice).sides > 0);

/** Forgets the once-per-casting bookkeeping of Alchemical Savant and Arcane Firearm. */
const clearCast = (h: Combatant): void => { h.flags = h.flags.filter((f) => !f.startsWith("cast:")); };
const castFlag = (h: Combatant, prefix: string): string | undefined => h.flags.find((f) => f.startsWith(`cast:${prefix}`));

const wearsArmor = (data: GameData, ch: Character): boolean => {
  const a = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
  return Boolean(a?.armor && a.armor.category !== "shield");
};

// ---------------------------------------------------------------- Alchemist

/** Experimental Elixir table (TCE p.15), in d6 order. */
const ELIXIRS = ["healing", "swiftness", "resilience", "boldness", "flight", "transformation"] as const;
type Elixir = (typeof ELIXIRS)[number];
/** Elixirs worth brewing with a spell slot in a fight (Transformation is Alter Self, which has no combat form here). */
const BREWABLE: readonly Elixir[] = ["healing", "swiftness", "resilience", "boldness", "flight"];
const ELIXIR_TEXT: Record<Elixir, string> = {
  healing: "regain 2d4 + Int HP", swiftness: "+10 ft walking speed for 1 hour", resilience: "+1 AC for 10 minutes",
  boldness: "+1d4 to attack rolls and saves for 1 minute", flight: "10 ft flying speed for 10 minutes", transformation: "Alter Self for 10 minutes",
};
/** Elixirs brewed with a slot during this fight ("sub-elixir:healing"); they are not kept past the fight. */
const brewedKey = (e: Elixir): string => `sub-elixir:${e}`;
const brewed = (h: Combatant, e: Elixir): number => h.uses[brewedKey(e)] ?? 0;
const lowestSlot = (c: Combatant): number => c.slots.findIndex((n) => n > 0) + 1;

/** Boldness tag "elixir-bold:<round>:<turnIndex>@<alchemist id>": it ends at that point of the round, a minute (10 rounds) on. */
const boldTag = (t: Combatant, h: Combatant): string | undefined => t.effects.find((e) => e.startsWith("elixir-bold:") && e.endsWith(`@${h.id}`));

/** Who can be given an elixir with this action: the alchemist itself, or an incapacitated creature within reach (TCE p.15). */
function elixirTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => !o.dead && (o.id === h.id || (o.side === h.side && isIncapacitated(o) && feet(h, o) <= 5)));
}

/** Applies one elixir's effect to `t` (TCE p.15), then Restorative Reagents' temporary hit points (TCE p.16). */
function drinkElixir(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, e: Elixir): void {
  log(s, `${t.name} ${t.id === h.id ? "drinks" : "is given"} an experimental elixir: ${cap(e)} (${ELIXIR_TEXT[e]}).`, "info");
  switch (e) {
    case "healing": {
      // Healing: the drinker regains 2d4 + the alchemist's Intelligence modifier.
      const r = roll("2d4", ctx.rng);
      const amount = Math.max(0, r.total + intMod(h));
      log(s, `The elixir restores ${amount} HP.`, "heal", [{ kind: "damage", label: "Elixir of Healing", sides: 4, dice: [...r.rolls], kept: [...r.rolls], modifier: intMod(h), total: amount, outcome: "info" }]);
      healCombatant(s, t, amount);
      break;
    }
    case "swiftness":
      // Swiftness: +10 ft walking speed for 1 hour. Two of one kind do not stack (PHB p.205, combining magical effects).
      if (!t.effects.includes("elixir:swiftness")) { t.effects.push("elixir:swiftness"); t.speed += 10; if (isTurnOf(s, t)) t.turn.movement += 10; }
      break;
    case "resilience":
      // Resilience: +1 AC for 10 minutes.
      if (!t.effects.includes("ac+1:elixir-resilience")) { t.effects.push("ac+1:elixir-resilience"); t.ac += 1; }
      break;
    case "boldness":
      // Boldness: a d4 added to every attack roll and saving throw for 1 minute (toHit and saveMod below).
      dropTags(t, (x) => x.startsWith("elixir-bold:"));
      t.effects.push(`elixir-bold:${s.round + 10}:${s.turnIndex}@${h.id}`);
      break;
    case "flight":
      // Flight: a 10 ft flying speed for 10 minutes (the engine flies a creature only when its fly speed beats its walking speed).
      if (!t.effects.includes("elixir:flight")) { t.effects.push("elixir:flight"); t.flySpeed = Math.max(t.flySpeed, 10); }
      break;
    case "transformation":
      log(s, `${t.name}'s body shifts (Alter Self), with no change to how it fights.`, "info");
      break;
  }
  if (hasF(h, "Restorative Reagents")) {
    // Restorative Reagents (TCE p.16): 2d6 + Int modifier temporary hit points, minimum 1. Temporary hit points do not stack.
    const r = roll("2d6", ctx.rng);
    const temp = Math.max(1, r.total + intMod(h));
    log(s, `${t.name} gains ${temp} temporary hit points (Restorative Reagents).`, "heal", [{ kind: "damage", label: "Restorative Reagents", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: intMod(h), total: temp, outcome: "info" }]);
    if (temp > t.temp) t.temp = temp;
  }
  fx(s, h, "Experimental Elixir", "heal", { target: t, outcome: e === "healing" ? "healed" : "buffed" });
}

/**
 * Chemical Mastery's heal (TCE p.16; heal, PHB p.250): cast without a slot, preparation or material components, as an action at a
 * creature within 60 ft that the alchemist can see: it regains 70 hit points and is no longer blinded or deafened; no effect on
 * constructs or undead. Like any levelled spell, not after a bonus-action spell this turn (PHB p.202), and its verbal component
 * gives a hidden caster away. (castSpell cannot be called from a subclass module: spellcast.ts must load after combat.ts.)
 */
function chemicalHeal(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  if (h.flags.includes("bonus-spell")) throw new Error("after a bonus-action spell only an action cantrip can be cast this turn");
  h.turn.action = false;
  h.flags.push("levelled-spell");
  delete h.hiddenStealth;
  log(s, `${h.name} casts Heal on ${t.name} with alchemist's supplies (Chemical Mastery).`, "spell");
  if (/construct|undead/.test(creatureType(ctx, t))) { log(s, `Heal has no effect on ${t.name}.`, "spell"); return; }
  healCombatant(s, t, 70);
  for (const n of ["blinded", "deafened"] as const) if (hasCondition(t, n)) { removeCondition(t, n); log(s, `${t.name} is no longer ${n}.`, "condition"); }
  fx(s, h, "Heal", "heal", { target: t, outcome: "healed" });
}

const alchemist: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    // Experimental Elixir (TCE p.15): one at 3rd level, two at 6th, three at 15th, made at the end of each long rest.
    if (hasSubFeature(data, ch, "Experimental Elixir")) p["Experimental Elixir"] = { max: ch.level >= 15 ? 3 : ch.level >= 6 ? 2 : 1, per: "long" };
    // Chemical Mastery (TCE p.16): heal without a slot, once per long rest. (Greater restoration has no effect in the engine.)
    if (hasSubFeature(data, ch, "Chemical Mastery")) p["Chemical Mastery: Heal"] = { max: 1, per: "long" };
    return p;
  },
  build(data, ch, c) {
    // Chemical Mastery (TCE p.16): resistance to acid and poison damage, immunity to the poisoned condition.
    if (!hasSubFeature(data, ch, "Chemical Mastery")) return;
    for (const t of ["acid", "poison"]) if (!c.resist.includes(t)) c.resist.push(t);
    if (!c.conditionImmune.includes("poisoned")) c.conditionImmune.push("poisoned");
  },
  turnStart(_ctx, _s, h) { clearCast(h); },
  anyTurnStart(_ctx, s, h) {
    for (const t of s.combatants) {
      const tag = boldTag(t, h);
      if (!tag) continue;
      const [r, i] = tag.slice("elixir-bold:".length, tag.indexOf("@")).split(":").map(Number) as [number, number];
      if (s.round > r || (s.round === r && s.turnIndex >= i)) { dropTags(t, (x) => x === tag); log(s, `${t.name}'s Boldness elixir wears off.`, "condition"); }
    }
  },
  toHit(ctx, _s, h, attacker) { return boldTag(attacker, h) ? roll("1d4", ctx.rng).total : 0; },
  saveMod(ctx, _s, h, c) { return boldTag(c, h) ? roll("1d4", ctx.rng).total : 0; },
  spellDamage(ctx, s, h, caster, spell, _target, type) {
    // Alchemical Savant (TCE p.16): +Int modifier (minimum +1) to one damage roll of acid, fire, necrotic or poison damage of a
    // spell cast with alchemist's supplies as the focus, once per casting. A save spell's single roll is shared by all its targets;
    // a spell with an attack roll per target or ray gets the bonus on one of them.
    if (h.id !== caster.id || !hasF(h, "Alchemical Savant") || !["acid", "fire", "necrotic", "poison"].includes(type)) return 0;
    if (!rollsDamage(spell, type) || !isArtificerSpell(ctx.data, h, spell)) return 0;
    const bonus = Math.max(1, intMod(h));
    const used = castFlag(h, "savant") !== undefined;
    if (used && !sharedRoll(spell)) return 0;
    if (!used) { h.flags.push("cast:savant"); log(s, `Alchemical Savant adds ${bonus} to the ${spell.name} damage roll.`, "info"); }
    return bonus;
  },
  healing(ctx, s, h, caster, spell) {
    // Alchemical Savant: or one roll that restores hit points (Heal's flat 70 is no roll). Each target's healing is its own roll.
    if (h.id !== caster.id || !hasF(h, "Alchemical Savant") || castFlag(h, "savant") || !isArtificerSpell(ctx.data, h, spell)) return;
    if (parseDice(spell.mechanics.healing ?? "0").sides === 0) return;
    h.flags.push("cast:savant");
    const bonus = Math.max(1, intMod(h));
    log(s, `Alchemical Savant adds ${bonus} to the ${spell.name} healing roll.`, "info");
    return { add: bonus };
  },
  afterCast(_ctx, _s, h, caster) { if (h.id === caster.id) clearCast(h); },
  rows(_ctx, _s, h, why: Why) {
    const rows: FeatureRow[] = [];
    if (!hasF(h, "Experimental Elixir")) return rows;
    const act: [boolean, string] = [h.turn.action, "no action left"];
    if (hasPool(h, "Experimental Elixir")) {
      rows.push({ id: "sub-elixir", name: "Experimental Elixir", cost: "action", target: "ally", detail: `drink one, or give it to an incapacitated ally next to you; random effect (d6)${hasF(h, "Restorative Reagents") ? ", plus 2d6 + Int temp HP" : ""} (${left(h, "Experimental Elixir")} left)`, blocked: why(act, [left(h, "Experimental Elixir") > 0, "none left; new ones after a long rest"]) });
    }
    for (const e of BREWABLE) if (brewed(h, e) > 0) rows.push({ id: `sub-elixir-${e}`, name: `Elixir of ${cap(e)}`, cost: "action", target: "ally", detail: `drink or administer: ${ELIXIR_TEXT[e]} (${brewed(h, e)} held)`, blocked: why(act) });
    const slot = lowestSlot(h);
    for (const e of BREWABLE) rows.push({ id: `sub-brew-${e}`, name: `Brew Elixir of ${cap(e)}`, cost: "action", target: "none", detail: `spend a spell slot (level ${slot > 0 ? slot : 1}) to make one: ${ELIXIR_TEXT[e]}`, blocked: why(act, [slot > 0, "no spell slot left"]) });
    if (hasPool(h, "Chemical Mastery: Heal")) rows.push({ id: "sub-chem-heal", name: "Chemical Mastery: Heal", cost: "action", target: "ally", detail: `cast heal without a slot: 70 HP to a creature within 60 ft (${left(h, "Chemical Mastery: Heal")} left)`, blocked: why(act, [left(h, "Chemical Mastery: Heal") > 0, "used; returns on a long rest"]) });
    return rows;
  },
  targets(s, h, id) {
    if (id === "sub-elixir" || id.startsWith("sub-elixir-")) return elixirTargets(s, h);
    if (id === "sub-chem-heal") return s.combatants.filter((o) => !o.dead && o.side === h.side && feet(h, o) <= 60 && (o.id === h.id || canSee(s, h, o)));
    return [];
  },
  use(ctx, s, h, id, target) {
    if (!h.turn.action) throw new Error("no action left");
    if (id === "sub-chem-heal") {
      spend(h, "Chemical Mastery: Heal");
      chemicalHeal(ctx, s, h, target ?? h);
      return;
    }
    const brew = /^sub-brew-(\w+)$/.exec(id)?.[1] as Elixir | undefined;
    if (brew) {
      // More elixirs (TCE p.15): an action and a spell slot of 1st level or higher for each, its effect chosen.
      if (!BREWABLE.includes(brew)) throw new Error(`unknown feature ${id}`);
      const slot = lowestSlot(h);
      if (slot < 1) throw new Error("no spell slot left");
      h.slots[slot - 1] = (h.slots[slot - 1] as number) - 1;
      h.turn.action = false;
      h.uses[brewedKey(brew)] = brewed(h, brew) + 1;
      log(s, `${h.name} spends a level ${slot} slot to brew an Elixir of ${cap(brew)}.`, "spell");
      fx(s, h, "Experimental Elixir", "buff");
      return;
    }
    const t = target ?? h;
    if (!elixirTargets(s, h).some((o) => o.id === t.id)) throw new Error(`${t.name} cannot be given an elixir now`);
    if (id === "sub-elixir") {
      spend(h, "Experimental Elixir");
      h.turn.action = false;
      // The free elixirs' effects come from the d6 table (TCE p.15); the game rolls the d6 when the elixir is used.
      drinkElixir(ctx, s, h, t, ELIXIRS[roll("1d6", ctx.rng).total - 1] as Elixir);
      return;
    }
    const e = /^sub-elixir-(\w+)$/.exec(id)?.[1] as Elixir | undefined;
    if (!e || !BREWABLE.includes(e) || brewed(h, e) < 1) throw new Error("no such elixir held");
    h.uses[brewedKey(e)] = brewed(h, e) - 1;
    h.turn.action = false;
    drinkElixir(ctx, s, h, t, e);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    const down = elixirTargets(s, h).filter((o) => o.id !== h.id && o.hp <= 0)[0];
    if (down && usable("sub-elixir-healing") && tryUse("sub-elixir-healing", { targetId: down.id })) return true;
    if (usable("sub-chem-heal")) {
      const hurt = s.combatants.filter((o) => !o.dead && o.side === h.side && feet(h, o) <= 60 && (o.id === h.id || canSee(s, h, o)) && (o.hp <= 0 || o.hp <= o.maxHp / 4)).sort((a, b) => a.hp - b.hp)[0];
      if (hurt && tryUse("sub-chem-heal", { targetId: hurt.id })) return true;
    }
    if (h.hp <= h.maxHp / 2 && usable("sub-elixir-healing") && tryUse("sub-elixir-healing", { targetId: h.id })) return true;
    // A free elixir when badly hurt, once it is sure to give temporary hit points (Restorative Reagents).
    if (hasF(h, "Restorative Reagents") && h.hp <= h.maxHp / 2 && usable("sub-elixir") && tryUse("sub-elixir", { targetId: h.id })) return true;
    return false;
  },
};

// ---------------------------------------------------------------- Armorer

type Model = "guardian" | "infiltrator";

/**
 * The armor model an Armorer fights with (TCE p.17), chosen at each rest. The game has no rest-time choice yet, so it follows the
 * gear: a ranged weapon in the main hand, or no hand free for a Thunder Gauntlet, means Infiltrator; otherwise Guardian. Only
 * while wearing armor (the Arcane Armor).
 */
export function armorModel(data: GameData, ch: Character): Model | undefined {
  if (!hasSubFeature(data, ch, "Armor Model") || !wearsArmor(data, ch)) return undefined;
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const ranged = Boolean(main?.weapon && !main.weapon.melee);
  const freeHand = !ch.equipment.mainHand || !ch.equipment.offHand;
  return ranged || !freeHand ? "infiltrator" : "guardian";
}
const modelOf = (c: Combatant): Model | undefined => (c.effects.includes("armor-model:guardian") ? "guardian" : c.effects.includes("armor-model:infiltrator") ? "infiltrator" : undefined);
const GAUNTLETS = "Thunder Gauntlets";
const LAUNCHER = "Lightning Launcher";
const SIZES_TO_HUGE = ["tiny", "small", "medium", "large", "huge"];

/** Pulls `t` up to `ft` feet straight toward `to`, through unoccupied passable spaces, stopping 5 ft away. Returns feet moved. */
function pullToward(s: CombatState, to: Combatant, t: Combatant, ft: number): number {
  let moved = 0;
  for (let i = 0; i < Math.floor(ft / 5) && distance(t.pos, to.pos) > 5; i++) {
    const next = { x: t.pos.x + Math.sign(to.pos.x - t.pos.x), y: t.pos.y + Math.sign(to.pos.y - t.pos.y) };
    if (next.x < 0 || next.y < 0 || next.x >= s.env.width || next.y >= s.env.height || !propsAt(s.env, next).passable || s.combatants.some((o) => o.id !== t.id && alive(o) && samePos(o.pos, next))) break;
    t.pos = next;
    moved += 5;
  }
  return moved;
}

const armorer: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    // Defensive Field (TCE p.17) and Perfected Armor's Guardian reaction (TCE p.18): proficiency bonus uses per long rest.
    if (hasSubFeature(data, ch, "Armor Model")) p["Defensive Field"] = { max: proficiency(ch), per: "long" };
    if (hasSubFeature(data, ch, "Perfected Armor")) p["Perfected Armor"] = { max: proficiency(ch), per: "long" };
    return p;
  },
  tags(data, ch) {
    const m = armorModel(data, ch);
    return m ? [`armor-model:${m}`] : [];
  },
  attackOptions(data, ch, out) {
    // Armor Model (TCE p.17): the model's weapon is a simple weapon (artificers are proficient) that may use Intelligence for its
    // attack and damage rolls. Thunder Gauntlets: melee, 1d8 thunder, with a hand that holds nothing. Lightning Launcher: ranged
    // 90/300, 1d6 lightning.
    const m = armorModel(data, ch);
    if (!m) return;
    const pb = proficiency(ch);
    const im = abilityMod(ch.abilities.int);
    const other = m === "guardian" ? abilityMod(ch.abilities.str) : abilityMod(ch.abilities.dex);
    const best = Math.max(im, other);
    const ability = im >= other ? "int" : m === "guardian" ? "str" : "dex";
    const opt: AttackOption = m === "guardian"
      ? { name: GAUNTLETS, kind: "attack", melee: true, ranged: false, reach: 5, rangeNormal: 0, rangeLong: 0, toHit: best + pb, damage: [{ dice: fmt("1d8", best), type: "thunder" }], magical: true, weapon: true, ability }
      : { name: LAUNCHER, kind: "attack", melee: false, ranged: true, reach: 0, rangeNormal: 90, rangeLong: 300, toHit: best + pb, damage: [{ dice: fmt("1d6", best), type: "lightning" }], magical: true, weapon: true, ability };
    // First in the list when at least as accurate as the held weapon, so Extra Attack's Multiattack uses it.
    const lead = out.find((o) => o.name !== "Unarmed Strike" && !o.offHand);
    if (!lead || opt.toHit >= lead.toHit) out.unshift(opt); else out.push(opt);
  },
  speedBonus(data, ch) {
    // Powered Steps (TCE p.17): the Infiltrator's walking speed increases by 5 feet.
    return armorModel(data, ch) === "infiltrator" ? 5 : 0;
  },
  turnStart(_ctx, s, h) {
    // The gauntlets' pulse and the Infiltrator's glimmer last until the start of the armorer's next turn.
    for (const c of s.combatants) {
      dropTags(c, (t) => t === `thunder-pulse@${h.id}` || t === `glimmer@${h.id}` || t === `glimmer-adv@${h.id}`);
      c.flags = c.flags.filter((f) => !f.startsWith(`glimmer-pending@${h.id}>`));
    }
  },
  attackMods(_s, h, attacker, target) {
    if (h.dead) return;
    const adv: string[] = [], dis: string[] = [];
    // Thunder Gauntlets (TCE p.17): a creature they hit has disadvantage on attack rolls against targets other than the armorer.
    if (attacker.effects.includes(`thunder-pulse@${h.id}`) && target.id !== h.id) dis.push(`${h.name}'s thunder pulse`);
    // Perfected Armor, Infiltrator (TCE p.18): a glimmering creature has disadvantage on attack rolls against the armorer, and the
    // next attack roll against it has advantage.
    if (attacker.effects.includes(`glimmer@${h.id}`) && target.id === h.id) dis.push("glimmering");
    if (target.effects.includes(`glimmer-adv@${h.id}`)) adv.push("target glimmers");
    return { adv, dis };
  },
  afterRoll(_ctx, _s, h, attacker, target) {
    // The glimmer's advantage is spent on the next attack roll against the creature, hit or miss.
    target.flags = target.flags.filter((f) => !f.startsWith(`glimmer-pending@${h.id}>`));
    if (!target.effects.includes(`glimmer-adv@${h.id}`)) return;
    dropTags(target, (t) => t === `glimmer-adv@${h.id}`);
    target.flags.push(`glimmer-pending@${h.id}>${attacker.id}`);
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    let dealt = 0;
    // Perfected Armor, Infiltrator: the attack that had the glimmer's advantage deals an extra 1d6 lightning if it hits.
    const pending = `glimmer-pending@${h.id}>${attacker.id}`;
    if (target.flags.includes(pending)) {
      target.flags = target.flags.filter((f) => f !== pending);
      dealt += dealDamage(ctx, s, h, target, "1d6", "lightning", "Perfected Armor", { crit: info.crit, halve: info.halve });
    }
    // Lightning Launcher (TCE p.17): once on each of the armorer's turns, a hit deals an extra 1d6 lightning.
    if (attacker.id === h.id && opt.name === LAUNCHER && modelOf(h) === "infiltrator" && !target.dead && isTurnOf(s, h) && oncePerTurn(s, h, "launcher")) {
      dealt += dealDamage(ctx, s, h, target, "1d6", "lightning", LAUNCHER, { crit: info.crit, halve: info.halve });
    }
    return dealt;
  },
  onMiss(_ctx, _s, h, _attacker, target) {
    target.flags = target.flags.filter((f) => !f.startsWith(`glimmer-pending@${h.id}>`));
  },
  whenHit(_ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || target.dead) return;
    if (opt.name === GAUNTLETS && modelOf(h) === "guardian") {
      addTag(target, `thunder-pulse@${h.id}`);
      log(s, `${target.name} is marked by ${h.name}'s thunder pulse (disadvantage on attacks against anyone else).`, "condition");
    }
    // Perfected Armor, Infiltrator: a creature that takes lightning damage from the launcher glimmers until the armorer's next turn.
    if (opt.name === LAUNCHER && modelOf(h) === "infiltrator" && hasF(h, "Perfected Armor") && (info.damage ?? 0) > 0 && !target.immune.some((e) => e.includes("lightning"))) {
      addTag(target, `glimmer@${h.id}`);
      addTag(target, `glimmer-adv@${h.id}`);
      log(s, `${target.name} glimmers with lightning: the next attack against it has advantage.`, "condition");
    }
  },
  anyTurnEnd(ctx, s, h, actor) {
    // Perfected Armor, Guardian (TCE p.18): when a Huge or smaller creature the armorer can see ends its turn within 30 ft, a
    // reaction forces a Strength save against the spell save DC; on a failure it is pulled up to 25 ft straight toward the
    // armorer, and if it ends within 5 ft the armorer makes a melee weapon attack against it as part of the reaction. Used on foes
    // farther than 5 ft away while uses remain (proficiency bonus per long rest).
    if (modelOf(h) !== "guardian" || !hasF(h, "Perfected Armor") || !hostile(h, actor) || !alive(actor) || actor.hp <= 0) return;
    if (!reacts(h) || left(h, "Perfected Armor") < 1 || !SIZES_TO_HUGE.includes(actor.size)) return;
    const d = feet(h, actor);
    if (d <= 5 || d > 30 || !canSee(s, h, actor)) return;
    h.turn.reaction = false;
    spend(h, "Perfected Armor");
    log(s, `${h.name}'s armor reaches for ${actor.name} (Perfected Armor).`, "info");
    fx(s, h, "Perfected Armor", "other", { target: actor });
    if (featureSave(ctx, s, actor, "str", h.spellDc ?? dcOf(h, "int"), "Perfected Armor")) return;
    const moved = pullToward(s, h, actor, 25);
    log(s, `${actor.name} is pulled ${moved} ft toward ${h.name}.`, "move");
    if (feet(h, actor) <= 5 && weaponOptions(s, h, actor, (o) => o.melee).length > 0) weaponAttack(ctx, s, h, actor, (o) => o.melee);
  },
  rows(_ctx, _s, h, why) {
    if (modelOf(h) !== "guardian" || !hasPool(h, "Defensive Field")) return [];
    const n = left(h, "Defensive Field");
    return [{ id: "sub-defensive-field", name: "Defensive Field", cost: "bonus", target: "none", detail: `gain ${lvl(h)} temporary HP, replacing any you have (${n} left)`, blocked: why([h.turn.bonus, "no bonus action left"], [n > 0, "none left; they return on a long rest"]) }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-defensive-field") throw new Error(`unknown feature ${id}`);
    if (!h.turn.bonus) throw new Error("no bonus action left");
    // Defensive Field (TCE p.17): temporary hit points equal to the artificer level, replacing any the armorer has.
    spend(h, "Defensive Field");
    h.turn.bonus = false;
    h.temp = lvl(h);
    log(s, `${h.name}'s armor hums: ${h.temp} temporary hit points (Defensive Field).`, "heal");
    fx(s, h, "Defensive Field", "defend", { target: h, outcome: "buffed" });
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    const threatened = s.combatants.some((o) => hostile(h, o) && alive(o) && o.hp > 0 && feet(h, o) <= 30);
    if (threatened && h.temp < lvl(h) && usable("sub-defensive-field")) tryUse("sub-defensive-field");
  },
};

// ---------------------------------------------------------------- Artillerist

const artillerist: SubclassHooks = {
  turnStart(_ctx, _s, h) { clearCast(h); },
  spellDamage(ctx, s, h, caster, spell) {
    // Arcane Firearm (TCE p.19): an artificer spell cast through the firearm adds a d8 to one of its damage rolls. A save spell's
    // single damage roll is shared by its targets; a spell with an attack roll per target or ray gets it once.
    if (h.id !== caster.id || !hasF(h, "Arcane Firearm") || !isArtificerSpell(ctx.data, h, spell)) return 0;
    const done = castFlag(h, "firearm:");
    if (done) return sharedRoll(spell) ? Number(done.slice("cast:firearm:".length)) : 0;
    const r = roll("1d8", ctx.rng);
    h.flags.push(`cast:firearm:${r.total}`);
    log(s, `${h.name}'s Arcane Firearm adds ${r.total} to the ${spell.name} damage.`, "info", [{ kind: "damage", label: "Arcane Firearm", sides: 8, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
    return r.total;
  },
  afterCast(_ctx, _s, h, caster) { if (h.id === caster.id) clearCast(h); },
};

// ---------------------------------------------------------------- Battle Smith

/** A magic weapon (an item that is a magic weapon or carries a +N bonus). */
function magicWeapon(data: GameData, name: string): boolean {
  const item = data.items.find(name.replace(/ \(off hand\)$/, ""));
  return Boolean(item?.weapon && (item.kind === "magic-weapon" || (item.magic?.bonus ?? 0) > 0));
}

const battleSmith: SubclassHooks = {
  pools(data, ch) {
    // Arcane Jolt (TCE p.20): Intelligence modifier uses (minimum 1) per long rest.
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, "Arcane Jolt")) p["Arcane Jolt"] = { max: Math.max(1, abilityMod(ch.abilities.int)), per: "long" };
    return p;
  },
  attackOptions(data, ch, out) {
    if (!hasSubFeature(data, ch, "Battle Ready")) return;
    const pb = proficiency(ch);
    const im = abilityMod(ch.abilities.int);
    const profs = (data.classes.find(ch.className)?.weaponProficiencies ?? []).map(lc);
    for (const o of out) {
      if (!o.weapon || o.monk || o.pact || o.name === "Unarmed Strike") continue;
      const item = data.items.find(o.name.replace(/ \(off hand\)$/, ""));
      if (!item?.weapon) continue;
      // Battle Ready (TCE p.19): proficiency with martial weapons, which the class table alone does not give.
      const classProf = profs.some((p) => p.includes(item.weapon?.category ?? "-") || p.includes(lc(item.name)) || lc(item.name).includes(p.replace(/s$/, "")));
      if (item.weapon.category === "martial" && !classProf) o.toHit += pb;
      // Battle Ready: with a magic weapon, Intelligence instead of Strength or Dexterity for attack and damage, when it is better.
      if (!magicWeapon(data, o.name)) continue;
      const used = abilityMod(ch.abilities[o.ability ?? "str"]);
      if (im <= used) continue;
      o.toHit += im - used;
      // An off-hand attack adds its ability modifier to damage only when negative (PHB p.195), unless Two-Weapon Fighting.
      const dmgDelta = o.offHand && ch.fightingStyle !== "Two-Weapon Fighting" ? Math.min(0, im) - Math.min(0, used) : im - used;
      const first = o.damage[0];
      if (first && dmgDelta !== 0) o.damage[0] = { ...first, dice: addFlat(first.dice, dmgDelta) };
      o.ability = "int";
    }
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    // Arcane Jolt (TCE p.20): on a hit with a magic weapon attack, 2d6 force to the target (4d6 with Improved Defender, TCE p.20),
    // or as much healing to a creature the artificer can see within 30 ft of the target; Int-mod uses per long rest, at most once
    // a turn. Healing goes to a dying or badly hurt (a quarter of its hit points or less) ally; otherwise force damage. Players
    // switch it on with the Arcane Jolt toggle; companions always use it.
    if (attacker.id !== h.id || !hasF(h, "Arcane Jolt") || !opt.weapon || !magicWeapon(ctx.data, opt.name) || target.dead) return 0;
    if (h.kind !== "companion" && !h.flags.includes("jolt-on")) return 0;
    if (left(h, "Arcane Jolt") < 1 || !oncePerTurn(s, h, "arcane-jolt")) return 0;
    spend(h, "Arcane Jolt");
    const dice = hasF(h, "Improved Defender") ? "4d6" : "2d6";
    const ward = s.combatants.filter((o) => !o.dead && o.side === h.side && distance(o.pos, target.pos) <= 30 && (o.id === h.id || canSee(s, h, o)) && (o.hp <= 0 || o.hp <= o.maxHp / 4))
      .sort((a, b) => a.hp - b.hp)[0];
    if (ward) {
      const r = roll(dice, ctx.rng);
      log(s, `${h.name}'s Arcane Jolt mends ${ward.name}.`, "heal", [{ kind: "damage", label: "Arcane Jolt healing", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
      healCombatant(s, ward, r.total);
      fx(s, h, "Arcane Jolt", "heal", { target: ward, outcome: "healed" });
      return 0;
    }
    return dealDamage(ctx, s, h, target, dice, "force", "Arcane Jolt", { crit: info.crit, halve: info.halve });
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Arcane Jolt") || h.kind === "companion") return [];
    return [{ id: "sub-arcane-jolt", name: "Arcane Jolt", cost: "free", target: "none", toggle: true, on: h.flags.includes("jolt-on"), detail: `on a magic weapon hit: ${hasF(h, "Improved Defender") ? "4d6" : "2d6"} force, or heal a badly hurt ally near the target (${left(h, "Arcane Jolt")} left)`, blocked: why() }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-arcane-jolt") throw new Error(`unknown feature ${id}`);
    if (h.flags.includes("jolt-on")) h.flags = h.flags.filter((f) => f !== "jolt-on"); else h.flags.push("jolt-on");
    log(s, `Arcane Jolt ${h.flags.includes("jolt-on") ? "on" : "off"}.`, "system");
  },
};

export const artificer: SubclassModule = {
  Alchemist: alchemist,
  Armorer: armorer,
  Artillerist: artillerist,
  "Battle Smith": battleSmith,
};
