/**
 * Class and race features as rules on a character: which limited-use pools a character has (Rage, Ki, Second Wind...), how many
 * uses are left, what refreshes them on a rest, the passive combat tags a character carries into a fight (Sneak Attack dice,
 * Fighting Style, Evasion, Lucky...), extra speed and damage resistances. Every number comes from the class progression tables
 * or the feature/trait text in the book data; the few fixed numbers here are the ones the books state in prose (Lay on Hands 5 x
 * level, Second Wind 1d10 + level, breath weapon 2d6 rising at 6th/11th/16th level).
 *
 * Pure functions over plain character state. Combat actions that spend these pools live in features.ts.
 */
import type { Ability } from "../data/schema.js";
import type { Character } from "./character.js";
import type { GameData } from "./data.js";
import { abilityMod, proficiencyBonus } from "./tables.js";
import { optionPools } from "./classOptions.js";
import { subPools, subSpeedBonus, subTags } from "./subclass/index.js";

export const FIGHTING_STYLES = ["Archery", "Defense", "Dueling", "Great Weapon Fighting", "Protection", "Two-Weapon Fighting"] as const;
export type FightingStyle = (typeof FIGHTING_STYLES)[number];
/** Effect tag for each style ("style:archery"). */
export const STYLE_TAG: Record<FightingStyle, string> = {
  Archery: "archery", Defense: "defense", Dueling: "dueling", "Great Weapon Fighting": "gwf", Protection: "protection", "Two-Weapon Fighting": "twf",
};

/** What each style does, in a line (PHB chapter 3, Fighting Style). */
export const STYLE_TEXT: Record<FightingStyle, string> = {
  Archery: "+2 to attack rolls with ranged weapons.",
  Defense: "+1 AC while you wear armor.",
  Dueling: "+2 damage with a melee weapon held in one hand and no other weapon.",
  "Great Weapon Fighting": "Reroll 1s and 2s on the damage dice of a melee weapon you swing with both hands.",
  Protection: "With a shield, use your reaction to give disadvantage to an attack on an ally next to you.",
  "Two-Weapon Fighting": "Add your ability modifier to the damage of your off-hand attack.",
};

/** True when the character has the class/subclass feature `name` (also "Name (d8)" style variants). */
export function hasFeature(ch: Character, name: string): boolean {
  const n = name.toLowerCase();
  return ch.features.some((f) => { const x = f.toLowerCase(); return x === n || x.startsWith(`${n} (`); });
}

/** The trait names of the character's race and its parent race. */
export function raceTraits(data: GameData, ch: Character): { name: string; text: string }[] {
  const race = data.races.find(ch.raceName);
  const parent = race?.parent ? data.races.find(race.parent) : undefined;
  return [...(race?.traits ?? []), ...(parent?.traits ?? [])];
}
export const hasTrait = (data: GameData, ch: Character, name: string): boolean => raceTraits(data, ch).some((t) => t.name.toLowerCase() === name.toLowerCase());

/** A cell of the class progression table at the character's level ("Rages" → "3"), or undefined when the class has no such column. */
export function tableValue(data: GameData, ch: Character, column: string): string | undefined {
  const t = data.classes.find(ch.className)?.progressionTable;
  if (!t) return undefined;
  const i = t.columns.findIndex((c) => c.toLowerCase() === column.toLowerCase());
  if (i < 0) return undefined;
  const v = t.rows[ch.level - 1]?.[i];
  return v === undefined || v === "" || v === "—" ? undefined : v;
}

// ---------------------------------------------------------------- fighting style, draconic ancestry

/** Fighting styles a class may adopt, as its Fighting Style feature lists them; a class without one may get it from its subclass
 * (College of Swords, XGtE p.15: Dueling or Two-Weapon Fighting). */
export function fightingStyleOptions(data: GameData, className: string, subclassName?: string): FightingStyle[] {
  const f = data.classes.find(className)?.features.find((x) => x.name === "Fighting Style")
    ?? (subclassName ? data.subclasses.find(subclassName)?.features.find((x) => x.name === "Fighting Style") : undefined);
  return f ? FIGHTING_STYLES.filter((s) => f.text.includes(s)) : [];
}

/** True when the character has the Fighting Style feature but has not adopted a style yet. */
export function needsFightingStyle(ch: Character): boolean { return hasFeature(ch, "Fighting Style") && !ch.fightingStyle; }

/** Adopts a fighting style. Throws when the class does not offer it or the character has no Fighting Style feature. */
export function chooseFightingStyle(data: GameData, ch: Character, style: string): void {
  if (!hasFeature(ch, "Fighting Style")) throw new Error(`${ch.name} has no Fighting Style feature`);
  const opts = fightingStyleOptions(data, ch.className, ch.subclassName);
  const pick = opts.find((o) => o.toLowerCase() === style.toLowerCase());
  if (!pick) throw new Error(`${ch.className}s cannot adopt ${style} (choose from ${opts.join(", ")})`);
  ch.fightingStyle = pick;
}

/** The style that suits the character's equipped weapons (companions choose this way). */
export function suggestedFightingStyle(data: GameData, ch: Character): FightingStyle | undefined {
  const opts = fightingStyleOptions(data, ch.className, ch.subclassName);
  if (opts.length === 0) return undefined;
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const off = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  const props = (main?.weapon?.properties ?? []).map((p) => p.toLowerCase());
  const pref: FightingStyle[] = [];
  if (main?.weapon && !main.weapon.melee) pref.push("Archery");
  if (off?.weapon) pref.push("Two-Weapon Fighting");
  if (main?.weapon?.melee && (props.some((p) => p.includes("two-handed")) || (props.some((p) => p.includes("versatile")) && !off))) pref.push("Great Weapon Fighting");
  if (main?.weapon?.melee && !off?.weapon) pref.push("Dueling");
  pref.push("Defense", "Archery");
  return pref.find((p) => opts.includes(p)) ?? opts[0];
}

export interface Ancestry { dragon: string; damage: string; shape: "line" | "cone"; save: Ability }

/** Dragon types from the race's Draconic Ancestry trait ("Black: acid line, Dex."). Empty for races without one. */
export function ancestryOptions(data: GameData, raceName: string): Ancestry[] {
  const race = data.races.find(raceName);
  const parent = race?.parent ? data.races.find(race.parent) : undefined;
  const t = [...(race?.traits ?? []), ...(parent?.traits ?? [])].find((x) => /^draconic ancestry$/i.test(x.name));
  if (!t) return [];
  return [...t.text.matchAll(/([A-Z][a-z]+):\s*([a-z]+)\s+(line|cone),\s*(Dex|Con|Str|Wis|Int|Cha)/g)].map((m) => ({
    dragon: m[1] as string, damage: m[2] as string, shape: m[3] as "line" | "cone", save: (m[4] as string).toLowerCase() as Ability,
  }));
}

export function chooseAncestry(data: GameData, ch: Character, dragon: string): void {
  const a = ancestryOptions(data, ch.raceName).find((x) => x.dragon.toLowerCase() === dragon.toLowerCase());
  if (!a) throw new Error(`${ch.raceName} has no ${dragon} ancestry`);
  ch.ancestry = a.dragon;
}

export function characterAncestry(data: GameData, ch: Character): Ancestry | undefined {
  return ch.ancestry ? ancestryOptions(data, ch.raceName).find((x) => x.dragon === ch.ancestry) : undefined;
}

// ---------------------------------------------------------------- limited-use pools

export interface Pool { max: number; per: "short" | "long" }

/** Limited-use features the character has, with their maximum uses and what rest refreshes them. */
export function featurePools(data: GameData, ch: Character): Record<string, Pool> {
  const p: Record<string, Pool> = {};
  const L = ch.level;
  if (hasFeature(ch, "Second Wind")) p["Second Wind"] = { max: 1, per: "short" };
  if (hasFeature(ch, "Action Surge")) p["Action Surge"] = { max: L >= 17 ? 2 : 1, per: "short" };
  if (hasFeature(ch, "Indomitable")) p["Indomitable"] = { max: L >= 17 ? 3 : L >= 13 ? 2 : 1, per: "long" };
  if (hasFeature(ch, "Rage")) {
    const v = tableValue(data, ch, "Rages");
    p["Rage"] = { max: v && /unlimited/i.test(v) ? 99 : Number(v) || 2, per: "long" };
  }
  if (hasFeature(ch, "Ki")) p["Ki"] = { max: Number(tableValue(data, ch, "Ki Points")) || L, per: "short" };
  if (hasFeature(ch, "Lay on Hands")) p["Lay on Hands"] = { max: 5 * L, per: "long" };
  if (ch.className === "Cleric" && hasFeature(ch, "Channel Divinity")) p["Channel Divinity"] = { max: L >= 18 ? 3 : L >= 6 ? 2 : 1, per: "short" };
  // Sacred Oath (PHB p.85): a paladin's oath grants Channel Divinity at 3rd level, once per short or long rest.
  if (ch.className === "Paladin" && ch.subclassName && L >= 3) p["Channel Divinity"] = { max: 1, per: "short" };
  if (hasFeature(ch, "Bardic Inspiration")) p["Bardic Inspiration"] = { max: Math.max(1, abilityMod(ch.abilities.cha)), per: hasFeature(ch, "Font of Inspiration") ? "short" : "long" };
  if (hasFeature(ch, "Arcane Recovery")) p["Arcane Recovery"] = { max: 1, per: "long" };
  if (hasFeature(ch, "Font of Magic")) p["Sorcery Points"] = { max: Number(tableValue(data, ch, "Sorcery Points")) || L, per: "long" };
  if (hasTrait(data, ch, "Relentless Endurance")) p["Relentless Endurance"] = { max: 1, per: "long" };
  if (characterAncestry(data, ch)) p["Breath Weapon"] = { max: 1, per: "short" };
  // Wild Shape (PHB p.66): twice per short or long rest; Archdruid (PHB p.68) makes it unlimited.
  if (ch.className === "Druid" && hasFeature(ch, "Wild Shape")) p["Wild Shape"] = { max: hasFeature(ch, "Archdruid") ? 99 : 2, per: "short" };
  if (hasFeature(ch, "Stroke of Luck")) p["Stroke of Luck"] = { max: 1, per: "short" };
  if (hasFeature(ch, "Cleansing Touch")) p["Cleansing Touch"] = { max: Math.max(1, abilityMod(ch.abilities.cha)), per: "long" };
  if (hasFeature(ch, "Flash of Genius")) p["Flash of Genius"] = { max: Math.max(1, abilityMod(ch.abilities.int)), per: "long" };
  // Superiority dice and once-per-long-rest invocation spells (classOptions.ts).
  Object.assign(p, optionPools(ch));
  // Subclass pools (Psionic Energy dice, Wrath of the Storm, Hand of Healing...): subclass/*.ts.
  Object.assign(p, subPools(data, ch));
  return p;
}

/** Breath weapon of a dragonborn: damage dice by level (2d6, 3d6 at 6th, 4d6 at 11th, 5d6 at 16th), DC 8 + Con mod + proficiency. */
export function breathWeapon(data: GameData, ch: Character): { ancestry: Ancestry; dice: string; dc: number } | undefined {
  const a = characterAncestry(data, ch);
  if (!a) return undefined;
  const n = ch.level >= 16 ? 5 : ch.level >= 11 ? 4 : ch.level >= 6 ? 3 : 2;
  return { ancestry: a, dice: `${n}d6`, dc: 8 + abilityMod(ch.abilities.con) + proficiencyBonus(ch.level) };
}

/** Uses left of a pool (0 when the character lacks it). */
export function featureLeft(data: GameData, ch: Character, name: string): number {
  const pool = featurePools(data, ch)[name];
  return pool ? Math.max(0, pool.max - (ch.featureUses?.[name] ?? 0)) : 0;
}

/** Spends `n` uses of a pool. Throws when not enough are left. */
export function spendFeature(data: GameData, ch: Character, name: string, n = 1): void {
  if (featureLeft(data, ch, name) < n) throw new Error(`${ch.name} has no ${name} left`);
  ch.featureUses = { ...(ch.featureUses ?? {}), [name]: (ch.featureUses?.[name] ?? 0) + n };
}

/** Refreshes the pools a rest restores (a long rest restores everything). Relentless Rage's DC also resets on any rest. */
export function refreshFeatures(data: GameData, ch: Character, rest: "short" | "long"): void {
  if (!ch.featureUses) return;
  const pools = featurePools(data, ch);
  for (const name of Object.keys(ch.featureUses)) {
    const pool = pools[name];
    if (rest === "long" || !pool || pool.per === "short" || name === "Relentless Rage") delete ch.featureUses[name];
  }
  // Sorcerous Restoration (PHB p.102): a short rest restores 4 expended sorcery points.
  const sp = ch.featureUses["Sorcery Points"];
  if (rest === "short" && sp !== undefined && hasFeature(ch, "Sorcerous Restoration")) {
    if (sp <= 4) delete ch.featureUses["Sorcery Points"]; else ch.featureUses["Sorcery Points"] = sp - 4;
  }
}

// ---------------------------------------------------------------- passive combat tags

const DAMAGE_TYPES = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];

/** Damage resistances the character's race grants ("resistance to fire damage", "resist necrotic damage and radiant damage"). */
export function racialResistances(data: GameData, ch: Character): string[] {
  const out = new Set<string>();
  for (const t of raceTraits(data, ch)) {
    const text = t.text.toLowerCase();
    const at = text.search(/\bresist/);
    if (at < 0) continue;
    const clause = text.slice(at).split(/[.;]/)[0] as string;
    for (const d of DAMAGE_TYPES) if (new RegExp(`\\b${d}\\b(?:\\s+damage|\\s+and\\b)`).test(clause)) out.add(d);
    if (/damage type of your draconic ancestry/.test(clause)) { const a = characterAncestry(data, ch); if (a) out.add(a.damage); }
  }
  return [...out];
}

const heavyArmor = (data: GameData, ch: Character): boolean => (ch.equipment.armor ? data.items.find(ch.equipment.armor)?.armor?.category === "heavy" : false);
const wearsArmor = (data: GameData, ch: Character): boolean => Boolean(ch.equipment.armor && data.items.find(ch.equipment.armor)?.armor);
const holdsShield = (data: GameData, ch: Character): boolean => {
  const off = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  return Boolean(off && (off.armor?.category === "shield" || off.kind === "shield"));
};

/** Walking speed bonus from Fast Movement (Barbarian, no heavy armor) and Unarmored Movement (Monk, no armor or shield). */
export function featureSpeedBonus(data: GameData, ch: Character): number {
  let bonus = 0;
  if (hasFeature(ch, "Fast Movement") && !heavyArmor(data, ch)) bonus += 10;
  if (hasFeature(ch, "Unarmored Movement") && !wearsArmor(data, ch) && !holdsShield(data, ch)) bonus += Number(/(\d+)/.exec(tableValue(data, ch, "Unarmored Movement") ?? "")?.[1] ?? 0);
  // Subclass speed (Roving, Elk Totem, Fleet of Step...).
  bonus += subSpeedBonus(data, ch);
  return bonus;
}

/** Improved Critical / Superior Critical (Champion): the lowest natural roll that crits. */
function critRange(ch: Character): number {
  if (hasFeature(ch, "Superior Critical")) return 18;
  if (hasFeature(ch, "Improved Critical")) return 19;
  return 20;
}

/**
 * Passive tags the character carries into combat (see Combatant.effects): Sneak Attack and its dice, Martial Arts die, Fighting
 * Style, crit range, Brutal Critical, Uncanny Dodge, Evasion, Danger Sense, Divine Smite, Aura of Protection, Lucky, Savage Attacks...
 */
export function combatEffects(data: GameData, ch: Character): string[] {
  const e: string[] = [];
  const L = ch.level;
  const prof = proficiencyBonus(L);
  if (ch.fightingStyle) e.push(`style:${STYLE_TAG[ch.fightingStyle as FightingStyle] ?? ch.fightingStyle.toLowerCase()}`);
  if (hasFeature(ch, "Rage")) e.push(`rage-dmg:${Number(/(\d+)/.exec(tableValue(data, ch, "Rage Damage") ?? "")?.[1] ?? 2)}`);
  if (hasFeature(ch, "Sneak Attack")) e.push("sneak-attack", `sneak:${tableValue(data, ch, "Sneak Attack") ?? `${Math.ceil(L / 2)}d6`}`);
  if (hasFeature(ch, "Martial Arts")) e.push(`martial-arts:${tableValue(data, ch, "Martial Arts") ?? "d4"}`);
  if (hasFeature(ch, "Ki")) e.push(`ki-dc:${8 + prof + abilityMod(ch.abilities.wis)}`);
  const crit = critRange(ch);
  if (crit < 20) e.push(`crit:${crit}`);
  if (hasFeature(ch, "Brutal Critical")) e.push(`brutal:${L >= 17 ? 3 : L >= 13 ? 2 : 1}`);
  if (hasTrait(data, ch, "Savage Attacks")) e.push("savage-attacks");
  if (hasTrait(data, ch, "Lucky")) e.push("lucky");
  if (hasTrait(data, ch, "Brave")) e.push("brave");
  if (hasTrait(data, ch, "Fey Ancestry")) e.push("fey-ancestry");
  if (["Dwarven Resilience", "Stout Resilience", "Duergar Resilience", "Warforged Resilience"].some((n) => hasTrait(data, ch, n))) e.push("poison-resilience");
  for (const [feat, tag] of [
    ["Uncanny Dodge", "uncanny-dodge"], ["Evasion", "evasion"], ["Danger Sense", "danger-sense"], ["Deflect Missiles", "deflect-missiles"],
    ["Divine Smite", "divine-smite"], ["Improved Divine Smite", "improved-smite"], ["Stunning Strike", "stunning-strike"], ["Relentless Rage", "relentless-rage"],
    ["Feral Instinct", "feral-instinct"], ["Reckless Attack", "can-reckless"], ["Ki-Empowered Strikes", "ki-strikes"], ["Cunning Action", "cunning-action"],
  ] as const) if (hasFeature(ch, feat)) e.push(tag);
  if (hasFeature(ch, "Aura of Protection")) e.push(`aura-protection:${Math.max(1, abilityMod(ch.abilities.cha))}:${L >= 18 ? 30 : 10}`);
  if (hasFeature(ch, "Bardic Inspiration")) {
    const die = L >= 15 ? "d12" : L >= 10 ? "d10" : L >= 5 ? "d8" : "d6";
    e.push(`inspire:${die}`);
  }
  if (ch.className === "Cleric" && hasFeature(ch, "Channel Divinity")) e.push("turn-undead");
  // Wild Shape and the circle features that change it (wildshape.ts). Symbiotic Entity deals necrotic in TCE, poison in GGR.
  for (const [feat, tag] of [
    ["Combat Wild Shape", "combat-wild-shape"], ["Circle Forms", "circle-forms"], ["Primal Strike", "primal-strike"], ["Elemental Wild Shape", "elemental-wild-shape"],
    ["Beast Spells", "beast-spells"], ["Archdruid", "archdruid"], ["Starry Form", "starry-form"], ["Twinkling Constellations", "twinkling-constellations"], ["Full of Stars", "full-of-stars"],
  ] as const) if (ch.className === "Druid" && hasFeature(ch, feat)) e.push(tag);
  if (ch.className === "Druid" && hasFeature(ch, "Symbiotic Entity")) {
    const book = ch.subclassName ? data.subclasses.find(ch.subclassName)?.source.book : undefined;
    e.push(`symbiotic-entity:${book === "guildmasters-guide-to-ravnica" ? "poison" : "necrotic"}`);
  }
  if (holdsShield(data, ch)) e.push("shield");
  if (heavyArmor(data, ch)) e.push("heavy-armor");
  // A hand free to grapple with (Grappling Strike): nothing in the off hand and no two-handed weapon in the main hand.
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  if (!ch.equipment.offHand && !main?.weapon?.properties.some((p) => /two-handed/i.test(p))) e.push("free-hand");
  // Core features handled in a fight by classFeatureCombat.ts, classCombat.ts and combat.ts.
  for (const [feat, tag] of [
    ["Persistent Rage", "persistent-rage"], ["Indomitable Might", "indomitable-might"], ["Superior Inspiration", "superior-inspiration"], ["Countercharm", "countercharm"],
    ["Slow Fall", "slow-fall"], ["Stillness of Mind", "stillness-of-mind"], ["Purity of Body", "purity-of-body"], ["Diamond Soul", "diamond-soul"], ["Empty Body", "empty-body"],
    ["Perfect Self", "perfect-self"], ["Land's Stride", "lands-stride"], ["Feral Senses", "feral-senses"], ["Blindsense", "blindsense"], ["Elusive", "elusive"],
    ["Flash of Genius", "flash-of-genius"],
  ] as const) if (hasFeature(ch, feat)) e.push(tag);
  // Jack of All Trades (PHB p.54) also covers initiative, a Dexterity check the bard is not proficient in.
  if (hasFeature(ch, "Jack of All Trades")) e.push(`jack:${Math.floor(prof / 2)}`);
  if (hasFeature(ch, "Aura of Courage")) e.push(`aura-courage:${L >= 18 ? 30 : 10}`);
  if (hasFeature(ch, "Reliable Talent")) e.push(`reliable:${ch.skillProficiencies.join(",")}`);
  // Subclass passives that reuse the engine's tags (subclass/*.ts).
  e.push(...subTags(data, ch));
  return e;
}

// ---------------------------------------------------------------- rest features

/**
 * Arcane Recovery: once per long rest on a short rest, regain expended slots whose levels total up to half the wizard level
 * (rounded up), none of 6th level or higher. Takes the highest expended slots first. Returns the slot levels regained.
 */
export function arcaneRecovery(data: GameData, ch: Character): number[] {
  if (featureLeft(data, ch, "Arcane Recovery") < 1) return [];
  let budget = Math.ceil(ch.level / 2);
  const got: number[] = [];
  for (let lvl = 5; lvl >= 1 && budget > 0; lvl--) {
    while ((ch.slotsUsed[lvl - 1] ?? 0) > 0 && lvl <= budget) {
      ch.slotsUsed[lvl - 1] = (ch.slotsUsed[lvl - 1] as number) - 1;
      budget -= lvl;
      got.push(lvl);
    }
  }
  if (got.length > 0) spendFeature(data, ch, "Arcane Recovery");
  return got;
}

/** Song of Rest die of a bard in the party who can perform (undefined when none). */
export function songOfRestDie(party: readonly Character[]): string | undefined {
  const bard = party.filter((c) => c.hp.current > 0 && hasFeature(c, "Song of Rest")).sort((a, b) => b.level - a.level)[0];
  if (!bard) return undefined;
  return bard.level >= 17 ? "1d12" : bard.level >= 13 ? "1d10" : bard.level >= 9 ? "1d8" : "1d6";
}
