/**
 * Player and companion characters: creation from class/race/background data, derived stats (AC, spell slots, save and skill
 * bonuses), inventory/equipment/gold, XP and level-up. Pure functions over plain-JSON state so saves are trivial.
 */
import type { Ability, ClassDef, Item } from "../data/schema.js";
import { ABILITIES } from "../data/schema.js";
import { type GameData } from "./data.js";
import type { Rng } from "./rng.js";
import { SKILLS, abilityMod, levelForXp, proficiencyBonus, toCopper } from "./tables.js";
import { hasSubFeature, subArmorClass } from "./subclass/index.js";

export interface InventoryEntry { name: string; qty: number }
export interface Equipment { mainHand?: string; offHand?: string; armor?: string }

/** Who the hero is beyond the numbers, as the Player's Handbook's "Details" step records it. Every field is free text. */
export interface CharacterProfile {
  alignment?: string;
  age?: string;
  height?: string;
  weight?: string;
  eyes?: string;
  hair?: string;
  skin?: string;
  appearance?: string;
  backstory?: string;
  trait?: string;
  ideal?: string;
  bond?: string;
  flaw?: string;
}

export interface Character {
  id: string;
  name: string;
  raceName: string;
  className: string;
  subclassName?: string;
  backgroundName: string;
  /** True for AI-run party members. */
  companion: boolean;
  level: number;
  xp: number;
  abilities: Record<Ability, number>;
  skillProficiencies: string[];
  expertise: string[];
  saveProficiencies: Ability[];
  hp: { max: number; current: number; temp: number };
  hitDiceLeft: number;
  features: string[];
  /** Unspent Ability Score Improvements / feats earned at level-up. */
  pendingAsi: number;
  feats: string[];
  knownSpells: string[];
  preparedSpells: string[];
  /** Expended slots per spell level 1..9 (index 0 = level 1). */
  slotsUsed: number[];
  cp: number;
  inventory: InventoryEntry[];
  equipment: Equipment;
  attuned: string[];
  /** Background mementos with no game rules (an insignia, a letter from a dead colleague), as the book lists them. */
  keepsakes?: string[];
  /** Fighting style adopted with the Fighting Style feature ("Defense", "Great Weapon Fighting"...). */
  fightingStyle?: string;
  /** Dragon type chosen for a Draconic Ancestry trait ("Red"). */
  ancestry?: string;
  /** Uses spent of limited-use features since their last refresh ("Rage": 1, "Ki": 3). */
  featureUses?: Record<string, number>;
  /** Sorcerer Metamagic options known ("Quickened Spell"); absent in saves from before options existed. */
  metamagic?: string[];
  /** Warlock Pact Boon ("Blade", "Chain", "Tome", "Talisman"). */
  pactBoon?: string;
  /** Warlock Eldritch Invocations known ("Agonizing Blast"). */
  invocations?: string[];
  /** Battle Master maneuvers known ("Trip Attack"). */
  maneuvers?: string[];
  /** Languages the hero speaks (race, background and the player's picks); absent in older saves and for companions. */
  languages?: string[];
  /** The hero's description from character creation; absent for companions and older saves. */
  profile?: CharacterProfile;
}

export interface CreationChoices {
  id: string;
  name: string;
  raceName: string;
  className: string;
  backgroundName: string;
  /** Already-assigned base scores (before racial bonuses). */
  abilities: Record<Ability, number>;
  /** Skills chosen from the class list; must have exactly classDef.skillChoices.count entries. */
  classSkills: string[];
  /** Abilities receiving +1 for each "choice" ASI the race grants (e.g. Half-Elf: 2 picks, not CHA). */
  racialChoices?: Ability[];
  companion?: boolean;
}

const hasKey = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

/** Race entry chain: [subrace?, parent?] with ASI merged. Throws NotFoundError for unknown races. */
export function resolveRaceBonuses(data: GameData, raceName: string): { asi: Record<string, number>; speed: number; languages: string[]; traits: string[]; proficiencies: string[] } {
  const race = data.races.require(raceName);
  const chain = [race];
  if (race.parent) { const p = data.races.find(race.parent); if (p) chain.push(p); }
  const asi: Record<string, number> = {};
  const traits: string[] = [];
  const languages = new Set<string>();
  const proficiencies = new Set<string>();
  // A subrace either adds to its parent's increases (Hill Dwarf: +1 WIS on top of +2 CON) or restates them as a replacement
  // (Tiefling variants, Volo's Aasimar, Shadar-kai, Variant Human). A replacement repeats one of the parent's increases with the
  // same value, or is a "Variant" of the parent; then only the subrace's increases apply.
  const parentAsi = chain[1]?.abilityScoreIncrease ?? {};
  const replaces = chain.length > 1 && (/^variant\b/i.test(race.name) || Object.entries(race.abilityScoreIncrease).some(([k, v]) => k !== "choice" && parentAsi[k] === v));
  for (const r of replaces ? [race] : chain) {
    for (const [k, v] of Object.entries(r.abilityScoreIncrease)) asi[k] = (asi[k] ?? 0) + v;
  }
  for (const r of chain) {
    for (const t of r.traits) traits.push(t.name);
    for (const l of r.languages) languages.add(l);
    for (const p of r.proficiencies) proficiencies.add(p);
  }
  return { asi, speed: race.speed, languages: [...languages], traits, proficiencies: [...proficiencies] };
}

/** Spell-slot row for a class level as an array of 9 counts (spell levels 1..9). Warlock pact rows are [slots, slotLevel]. */
export function slotRow(cls: ClassDef, level: number): number[] {
  const sc = cls.spellcasting;
  const row = sc?.slotsByLevel?.[level - 1];
  const out = new Array<number>(9).fill(0);
  if (!sc || !row) return out;
  if (sc.kind === "pact") {
    const [count = 0, slotLevel = 1] = row;
    if (slotLevel >= 1 && slotLevel <= 9) out[slotLevel - 1] = count;
    return out;
  }
  for (let i = 0; i < 9; i++) out[i] = row[i] ?? 0;
  return out;
}

/**
 * Builds a level-1 character. Pre: names exist in data; classSkills count/membership valid; racialChoices count matches the race's
 * "choice" ASI. Throws Error on violation. Post: HP = hit die + CON mod; starting gear NOT added (see grantStartingEquipment).
 */
export function createCharacter(data: GameData, c: CreationChoices): Character {
  const cls = data.classes.require(c.className);
  const bg = data.backgrounds.require(c.backgroundName);
  const race = resolveRaceBonuses(data, c.raceName);
  if (c.classSkills.length !== cls.skillChoices.count) throw new Error(`${cls.name} needs exactly ${cls.skillChoices.count} class skills, got ${c.classSkills.length}`);
  const allowed = new Set(cls.skillChoices.from.map((s) => s.toLowerCase()));
  const any = cls.skillChoices.from.some((s) => /^any\b/i.test(s));
  for (const s of c.classSkills) if (!allowed.has(s.toLowerCase()) && !any) throw new Error(`skill "${s}" is not a ${cls.name} choice`);
  const abilities = { ...c.abilities };
  const choicesWanted = race.asi["choice"] ?? 0;
  const picks = c.racialChoices ?? [];
  if (picks.length !== choicesWanted) throw new Error(`race grants ${choicesWanted} free ability picks, got ${picks.length}`);
  if (new Set(picks).size !== picks.length) throw new Error("racial ability picks must be distinct");
  for (const a of ABILITIES) if (hasKey(race.asi, a)) abilities[a] += race.asi[a] as number;
  for (const a of picks) abilities[a] += 1;
  for (const a of ABILITIES) { abilities[a] = Math.min(20, abilities[a]); abilityMod(abilities[a]); }
  const skills = new Set([...c.classSkills.map((s) => s.toLowerCase()), ...bg.skills.map((s) => s.toLowerCase())]);
  const hp = cls.hitDie + abilityMod(abilities.con);
  const ch: Character = {
    id: c.id, name: c.name, raceName: c.raceName, className: cls.name, backgroundName: bg.name, companion: c.companion ?? false,
    level: 1, xp: 0, abilities, skillProficiencies: [...skills], expertise: [], saveProficiencies: [...cls.savingThrows],
    hp: { max: Math.max(1, hp), current: Math.max(1, hp), temp: 0 }, hitDiceLeft: 1,
    features: cls.features.filter((f) => f.level === 1).map((f) => f.name), pendingAsi: 0, feats: [],
    knownSpells: [], preparedSpells: [], slotsUsed: new Array<number>(9).fill(0), cp: 0, inventory: [], equipment: {}, attuned: [],
  };
  return ch;
}

export function proficiency(ch: Character): number { return proficiencyBonus(ch.level); }

/** Skill check bonus, including proficiency/expertise. Pre: skill is one of the 18 PHB skills (case-insensitive). */
export function skillBonus(ch: Character, skill: string): number {
  const key = skill.toLowerCase();
  const ab = SKILLS[key];
  if (!ab) throw new Error(`unknown skill "${skill}"`);
  const pb = proficiency(ch);
  // Jack of All Trades (PHB p.54): half the proficiency bonus, rounded down, on checks with skills the bard is not proficient in.
  const prof = ch.expertise.includes(key) ? 2 * pb : ch.skillProficiencies.includes(key) ? pb : ch.features.includes("Jack of All Trades") ? Math.floor(pb / 2) : 0;
  return abilityMod(ch.abilities[ab]) + prof;
}

/** Saving throw bonus. Diamond Soul (PHB p.79) adds proficiency to every save; Slippery Mind (PHB p.96) to Wisdom saves. */
export function saveBonus(ch: Character, ability: Ability): number {
  const proficient = ch.saveProficiencies.includes(ability) || ch.features.includes("Diamond Soul") || (ability === "wis" && ch.features.includes("Slippery Mind"));
  return abilityMod(ch.abilities[ability]) + (proficient ? proficiency(ch) : 0);
}

export function maxSlots(data: GameData, ch: Character): number[] {
  return slotRow(castingClass(data, ch), ch.level);
}

/** Eldritch Knight (PHB p.74) and Arcane Trickster (PHB p.97): Intelligence third casters from the wizard spell list, mostly from two schools. */
export interface ThirdCaster { subclass: string; schools: readonly string[]; cantrips: (level: number) => number; required: readonly string[] }
const THIRD_CASTERS: Record<string, { cls: string; spec: ThirdCaster }> = {
  "eldritch knight": { cls: "fighter", spec: { subclass: "Eldritch Knight", schools: ["abjuration", "evocation"], cantrips: (l) => (l >= 10 ? 3 : 2), required: [] } },
  "arcane trickster": { cls: "rogue", spec: { subclass: "Arcane Trickster", schools: ["enchantment", "illusion"], cantrips: (l) => (l >= 10 ? 4 : 3), required: ["Mage Hand"] } },
};
// The Eldritch Knight and Arcane Trickster tables (PHB p.75, p.98), class levels 1..20.
const THIRD_SLOTS: number[][] = [
  [], [], [2], [3], [3], [3], [4, 2], [4, 2], [4, 2], [4, 3], [4, 3], [4, 3], [4, 3, 2], [4, 3, 2], [4, 3, 2], [4, 3, 3], [4, 3, 3], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 1],
];
const THIRD_KNOWN = [0, 0, 3, 4, 4, 4, 5, 6, 6, 7, 8, 8, 9, 10, 10, 11, 11, 11, 12, 13];

/** The character's third-caster spellcasting (Eldritch Knight, Arcane Trickster) once it has it at 3rd level. */
export function thirdCaster(ch: Character): ThirdCaster | undefined {
  const t = ch.subclassName ? THIRD_CASTERS[ch.subclassName.trim().toLowerCase()] : undefined;
  return t && t.cls === ch.className.toLowerCase() && ch.level >= 3 ? t.spec : undefined;
}

/** Spells of the third caster's list it may learn freely beyond its two schools: one at 3rd, 8th, 14th and 20th level. */
export function thirdCasterFreePicks(level: number): number {
  return level < 3 ? 0 : 1 + Number(level >= 8) + Number(level >= 14) + Number(level >= 20);
}

/** The character's class with the spellcasting it casts with: the class's own, or an Eldritch Knight's or Arcane Trickster's. */
export function castingClass(data: GameData, ch: Character): ClassDef {
  const cls = data.classes.require(ch.className);
  if (cls.spellcasting && cls.spellcasting.kind !== "none") return cls;
  const t = thirdCaster(ch);
  if (!t) return cls;
  const levels = Array.from({ length: 20 }, (_, i) => i + 1);
  return {
    ...cls,
    spellcasting: {
      ability: "int", kind: "third", prepared: false,
      cantripsKnown: levels.map((l) => (l >= 3 ? t.cantrips(l) : 0)), spellsKnown: [...THIRD_KNOWN], slotsByLevel: THIRD_SLOTS.map((r) => [...r]),
    },
  };
}

/** Remaining slots per level (9 entries). */
export function slotsRemaining(data: GameData, ch: Character): number[] {
  const max = maxSlots(data, ch);
  return max.map((m, i) => Math.max(0, m - (ch.slotsUsed[i] ?? 0)));
}

export function spellSaveDc(data: GameData, ch: Character): number {
  const sc = castingClass(data, ch).spellcasting;
  if (!sc || sc.kind === "none") throw new Error(`${ch.className} is not a spellcaster`);
  return 8 + proficiency(ch) + abilityMod(ch.abilities[sc.ability]);
}
export function spellAttackBonus(data: GameData, ch: Character): number { return spellSaveDc(data, ch) - 8; }

// ------------------------------------------------------------------ inventory

/** Adds qty of an item. Pre: item exists in data.items and qty >= 1. */
export function addItem(data: GameData, ch: Character, name: string, qty = 1): void {
  if (!Number.isInteger(qty) || qty < 1) throw new RangeError(`bad quantity ${qty}`);
  const item = data.items.require(name);
  const e = ch.inventory.find((x) => x.name === item.name);
  if (e) e.qty += qty; else ch.inventory.push({ name: item.name, qty });
}

/** Removes qty; throws when the character does not have enough. Also unequips when the last copy goes. */
export function removeItem(ch: Character, name: string, qty = 1): void {
  const e = ch.inventory.find((x) => x.name === name);
  if (!e || e.qty < qty) throw new Error(`${ch.name} does not have ${qty} x ${name}`);
  e.qty -= qty;
  if (e.qty === 0) {
    ch.inventory = ch.inventory.filter((x) => x !== e);
    for (const slot of ["mainHand", "offHand", "armor"] as const) if (ch.equipment[slot] === name) delete ch.equipment[slot];
    ch.attuned = ch.attuned.filter((a) => a !== name);
  }
}

/**
 * Moves qty of an item from one character's pack to another's (equipped copies are unequipped by `removeItem`).
 * Pre: qty >= 1 integer; `from` holds at least qty; from !== to. Throws: RangeError on bad qty, Error when from === to or from lacks the stock.
 * Post: from lost qty, to gained qty; nothing changes when it throws.
 */
export function transferItem(from: Character, to: Character, name: string, qty = 1): void {
  if (!Number.isInteger(qty) || qty < 1) throw new RangeError(`bad quantity ${qty}`);
  if (from === to) throw new Error(`${from.name} cannot give to themselves`);
  removeItem(from, name, qty);
  const e = to.inventory.find((x) => x.name === name);
  if (e) e.qty += qty; else to.inventory.push({ name, qty });
}

/**
 * Moves copper pieces between characters.
 * Pre: cp is a positive integer the giver has; from !== to. Throws: RangeError/Error otherwise, changing nothing.
 */
export function transferCoin(from: Character, to: Character, cp: number): void {
  if (!Number.isInteger(cp) || cp < 1) throw new RangeError(`bad amount ${cp}`);
  if (from === to) throw new Error(`${from.name} cannot give to themselves`);
  spendCopper(from, cp);
  to.cp += cp;
}

/** Carrying capacity in pounds (15 × STR). */
export function carryCapacity(ch: Character): number { return 15 * ch.abilities.str; }

export function carriedWeight(data: GameData, ch: Character): number {
  return ch.inventory.reduce((w, e) => w + (data.items.find(e.name)?.weight ?? 0) * e.qty, 0);
}

export type Slot = "mainHand" | "offHand" | "armor";

/**
 * Equips an owned item into the right slot. Armor→armor, shield→offHand, weapon→mainHand (or offHand when `slot` says so).
 * Throws when not owned, not equippable, wrong slot, or a two-handed/heavy conflict (two-handed weapon needs a free offHand).
 */
export function equip(data: GameData, ch: Character, name: string, slot?: Slot): void {
  const item = data.items.require(name);
  if (!ch.inventory.some((e) => e.name === item.name)) throw new Error(`${ch.name} does not own ${item.name}`);
  const target: Slot | undefined = item.armor ? (item.armor.category === "shield" || item.kind === "shield" ? "offHand" : "armor") : item.weapon ? slot ?? "mainHand" : item.kind === "magic-armor" ? "armor" : undefined;
  if (!target) throw new Error(`${item.name} cannot be equipped`);
  if (slot && slot !== target && !(item.weapon && slot === "offHand")) throw new Error(`${item.name} does not fit ${slot}`);
  if (item.weapon?.properties.some((p) => /two-handed/i.test(p)) && target === "mainHand" && ch.equipment.offHand) throw new Error("two-handed weapon needs a free off hand");
  if (target === "offHand" && ch.equipment.mainHand && data.items.find(ch.equipment.mainHand)?.weapon?.properties.some((p) => /two-handed/i.test(p))) throw new Error("main hand holds a two-handed weapon");
  ch.equipment[target] = item.name;
  if (item.attunement?.required && !ch.attuned.includes(item.name)) {
    if (ch.attuned.length >= 3) throw new Error("already attuned to 3 items");
    ch.attuned.push(item.name);
  }
}

/** Armor Class. Uses worn armor (+ magic bonus), shield, then class unarmored defense (Barbarian/Monk) else 10 + DEX. */
export function armorClass(data: GameData, ch: Character): number {
  const dex = abilityMod(ch.abilities.dex);
  const armor: Item | undefined = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
  const shield: Item | undefined = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  const shieldBonus = shield && (shield.armor?.category === "shield" || shield.kind === "shield") ? (shield.armor?.baseAc ?? 2) + (shield.magic?.bonus ?? 0) : 0;
  let ac: number;
  if (armor?.armor) {
    const cap = armor.armor.dexCap !== undefined && armor.armor.dexCap !== null ? armor.armor.dexCap : armor.armor.category === "medium" ? 2 : armor.armor.category === "heavy" ? 0 : 99;
    ac = armor.armor.baseAc + Math.min(dex, cap) + (armor.magic?.bonus ?? 0);
  } else if (ch.className === "Barbarian") ac = 10 + dex + abilityMod(ch.abilities.con);
  else if (ch.className === "Monk" && shieldBonus === 0) ac = 10 + dex + abilityMod(ch.abilities.wis);
  else ac = 10 + dex;
  // Fighting Style: Defense, +1 AC while wearing armor.
  const defense = ch.fightingStyle === "Defense" && armor?.armor ? 1 : 0;
  // Subclass armor (Draconic Resilience, Bladesong is in combat...): subclass/*.ts.
  return subArmorClass(data, ch, ac + shieldBonus + defense);
}

/** Money helpers. Throws when funds are insufficient. */
export function spendCopper(ch: Character, cp: number): void {
  if (!Number.isInteger(cp) || cp < 0) throw new RangeError(`bad amount ${cp}`);
  if (ch.cp < cp) throw new Error(`${ch.name} has only ${ch.cp} cp, needs ${cp}`);
  ch.cp -= cp;
}

export function itemPriceCopper(item: Item): number { return item.cost ? toCopper(item.cost.amount, item.cost.unit) : 0; }

// ------------------------------------------------------------------ advancement

export interface LevelUpResult { newLevel: number; hpGained: number; newFeatures: string[]; asiEarned: boolean }

/** Grants XP and applies every level-up it triggers (average hit die). Returns one result per level gained. */
export function gainXp(data: GameData, ch: Character, amount: number): LevelUpResult[] {
  if (!Number.isInteger(amount) || amount < 0) throw new RangeError(`bad xp ${amount}`);
  ch.xp += amount;
  const out: LevelUpResult[] = [];
  const target = levelForXp(ch.xp);
  while (ch.level < target) out.push(levelUp(data, ch));
  return out;
}

/** Raises level by one: HP by average die + CON (min 1), new class features, ASI credit. Throws at level 20. */
export function levelUp(data: GameData, ch: Character): LevelUpResult {
  if (ch.level >= 20) throw new Error("already level 20");
  const cls = data.classes.require(ch.className);
  ch.level += 1;
  const hpGained = Math.max(1, Math.floor(cls.hitDie / 2) + 1 + abilityMod(ch.abilities.con));
  ch.hp.max += hpGained;
  ch.hp.current += hpGained;
  ch.hitDiceLeft += 1;
  const feats = cls.features.filter((f) => f.level === ch.level);
  for (const f of feats) ch.features.push(f.name);
  // Draconic Resilience (PHB p.102): the hit point maximum rises by 1 more for every sorcerer level.
  const resilience = hasSubFeature(data, ch, "Draconic Resilience") ? 1 : 0;
  ch.hp.max += resilience; ch.hp.current += resilience;
  const asi = feats.some((f) => /ability score improvement/i.test(f.name));
  if (asi) ch.pendingAsi += 1;
  // Primal Champion (PHB p.49): Strength and Constitution +4, maximum 24.
  if (feats.some((f) => f.name === "Primal Champion")) raiseAbilities(ch, { str: 4, con: 4 }, 24);
  return { newLevel: ch.level, hpGained: hpGained + resilience, newFeatures: feats.map((f) => f.name), asiEarned: asi };
}

/**
 * Raises ability scores up to `cap`. A higher Constitution modifier raises the hit point maximum by the change for every level
 * (PHB p.15, "your hit point maximum increases" retroactively).
 */
export function raiseAbilities(ch: Character, inc: Partial<Record<Ability, number>>, cap: number): void {
  const conBefore = abilityMod(ch.abilities.con);
  // Only the raised scores move; a score already above `cap` (Primal Champion's 24) is never lowered.
  for (const a of ABILITIES) if (inc[a]) ch.abilities[a] = Math.max(ch.abilities[a], Math.min(cap, ch.abilities[a] + (inc[a] as number)));
  const gain = (abilityMod(ch.abilities.con) - conBefore) * ch.level;
  if (gain > 0) { ch.hp.max += gain; ch.hp.current += gain; }
}

/** Spends one pending ASI as +2 / +1+1 (max 20 each). Throws if none pending or the result would exceed 20. */
export function applyAsi(ch: Character, increases: Partial<Record<Ability, number>>): void {
  if (ch.pendingAsi < 1) throw new Error("no Ability Score Improvement pending");
  const total = Object.values(increases).reduce((a, b) => a + (b ?? 0), 0);
  if (total !== 2) throw new Error("an Ability Score Improvement totals +2");
  for (const a of ABILITIES) if ((increases[a] ?? 0) > 0 && (ch.abilities[a] + (increases[a] ?? 0)) > 20) throw new Error(`${a} would exceed 20`);
  raiseAbilities(ch, increases, 20);
  ch.pendingAsi -= 1;
}

/** Short rest: spend hit dice (rolled) up to `dice`. Returns HP healed. */
export function shortRestHeal(ch: Character, dice: number, hitDie: number, rng: Rng): number {
  const n = Math.min(dice, ch.hitDiceLeft);
  let healed = 0;
  for (let i = 0; i < n; i++) healed += Math.max(0, rng.int(1, hitDie) + abilityMod(ch.abilities.con));
  const before = ch.hp.current;
  ch.hp.current = Math.min(ch.hp.max, ch.hp.current + healed);
  ch.hitDiceLeft -= n;
  return ch.hp.current - before;
}

/** Long rest: full HP, regain half (min 1) of max hit dice, all slots and all feature uses. */
export function longRest(ch: Character): void {
  ch.hp.current = ch.hp.max;
  ch.hp.temp = 0;
  ch.hitDiceLeft = Math.min(ch.level, ch.hitDiceLeft + Math.max(1, Math.floor(ch.level / 2)));
  ch.slotsUsed = new Array<number>(9).fill(0);
  // Every limited-use class/race feature returns on a long rest.
  delete ch.featureUses;
}
