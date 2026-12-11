/**
 * Building heroes from the book data: ability arrays, point buy, race/class/background lookups, starting kit, spells,
 * and AI companions whose classes round out the player's. One job: turn choices into ready-to-play Characters.
 */
import { ancestryOptions, chooseAncestry, chooseFightingStyle, needsFightingStyle, suggestedFightingStyle } from "../engine/featureRules.js";
import type { Ability, ClassDef, Race } from "../data/schema.js";
import { ABILITIES } from "../data/schema.js";
import { type Character, type CharacterProfile, createCharacter, raiseAbilities, resolveRaceBonuses } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import { applySpellPicks, autoEquip, autoSpells, grantStartingEquipment, type SpellPicks } from "../engine/loadout.js";
import { resolveLanguages, languagePlan } from "../engine/languages.js";
import type { Rng } from "../engine/rng.js";
import { openPacks } from "./packs.js";
import { autoPickClassOptions, isManeuverName, normalizeClassOptions } from "../engine/classOptions.js";
import { SKILLS, STANDARD_ARRAY } from "../engine/tables.js";

/** PHB point-buy costs for scores 8..15. */
export const POINT_BUY_COST: Readonly<Record<number, number>> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
export const POINT_BUY_BUDGET = 27;

export function pointBuySpent(scores: Record<Ability, number>): number {
  let total = 0;
  for (const a of ABILITIES) {
    const c = POINT_BUY_COST[scores[a]];
    if (c === undefined) throw new RangeError(`point buy scores must be 8..15 (got ${scores[a]})`);
    total += c;
  }
  return total;
}

/** Order in which a class wants its abilities: primaries, then CON and DEX, then the rest (casting stat first). */
export function abilityPriority(cls: ClassDef): Ability[] {
  const order: Ability[] = [...cls.primaryAbilities];
  if (cls.spellcasting && cls.spellcasting.kind !== "none") order.push(cls.spellcasting.ability);
  order.push("con", "dex", "wis", "str", "cha", "int");
  return [...new Set(order)];
}

/** The PHB standard array (15, 14, 13, 12, 10, 8) placed in the class's priority order. */
export function standardArrayFor(cls: ClassDef): Record<Ability, number> {
  const out = {} as Record<Ability, number>;
  abilityPriority(cls).forEach((a, i) => { out[a] = STANDARD_ARRAY[i] as number; });
  return out;
}

/** Rolls one score the PHB way: 4d6, drop the lowest die. Result is 3..18. */
export function rollScore(rng: Rng): number {
  const dice = [rng.int(1, 6), rng.int(1, 6), rng.int(1, 6), rng.int(1, 6)].sort((a, b) => a - b);
  return (dice[1] as number) + (dice[2] as number) + (dice[3] as number);
}

/** Six rolled scores (4d6 drop lowest each), highest first. */
export function rollAbilityValues(rng: Rng): number[] {
  return Array.from({ length: 6 }, () => rollScore(rng)).sort((a, b) => b - a);
}

/** Places six score values (highest first) in the class's priority order. Pre: values.length === 6. */
export function placeScores(cls: ClassDef, values: readonly number[]): Record<Ability, number> {
  if (values.length !== 6) throw new RangeError(`need 6 scores, got ${values.length}`);
  const out = {} as Record<Ability, number>;
  abilityPriority(cls).forEach((a, i) => { out[a] = values[i] as number; });
  return out;
}

/** Races grouped for menus: every race in the catalog, subraces right after their parent. */
export function raceMenu(data: GameData): Race[] {
  const all = [...data.races.list()];
  const parents = all.filter((r) => !r.parent || !data.races.find(r.parent)).sort((a, b) => a.name.localeCompare(b.name));
  const out: Race[] = [];
  for (const p of parents) {
    out.push(p);
    for (const c of all.filter((r) => r.parent && data.races.find(r.parent) === p).sort((a, b) => a.name.localeCompare(b.name))) out.push(c);
  }
  return out;
}

/** Number of free +1 picks the race grants ("choice" in its increases). */
export const racialChoiceCount = (data: GameData, raceName: string): number => resolveRaceBonuses(data, raceName).asi["choice"] ?? 0;

/** Final scores after racial increases (for previews). */
export function withRacialBonuses(data: GameData, raceName: string, base: Record<Ability, number>, picks: readonly Ability[] = []): Record<Ability, number> {
  const asi = resolveRaceBonuses(data, raceName).asi;
  const out = { ...base };
  for (const a of ABILITIES) out[a] = Math.min(20, out[a] + (asi[a] ?? 0));
  for (const a of picks) out[a] = Math.min(20, out[a] + 1);
  return out;
}

export interface HeroChoices {
  id: string;
  name: string;
  raceName: string;
  className: string;
  backgroundName: string;
  abilities: Record<Ability, number>;
  classSkills: string[];
  racialChoices?: Ability[];
  companion?: boolean;
  /** Fighting Style (classes with one at 1st level); suggested from the equipped weapons when omitted. */
  fightingStyle?: string;
  /** Draconic ancestry (dragonborn); random when omitted. */
  ancestry?: string;
  /** Index of the option taken on each starting-equipment line that offers one (see `equipmentChoices`); first usable option when omitted. */
  equipmentChoices?: Record<number, number>;
  /** Cantrip/spell picks for a caster; chosen automatically when omitted. */
  spellPicks?: SpellPicks;
  /** Picks for each free-language group of `languagePlan`, in order; first available languages when omitted. */
  languagePicks?: readonly (readonly string[])[];
  /** The hero's description from the "Details" step of character creation. */
  profile?: CharacterProfile;
}

/**
 * Creates a level-1 hero with class and background gear equipped and spells chosen from the class list.
 * Throws: Error when equipment, spell or language picks are invalid for the class/race/background.
 */
export function buildHero(data: GameData, rng: Rng, c: HeroChoices): Character {
  const ch = createCharacter(data, c);
  grantStartingEquipment(data, rng, ch, c.equipmentChoices);
  openPacks(data, ch);
  autoEquip(data, ch);
  if (c.spellPicks) applySpellPicks(data, ch, c.spellPicks);
  autoSpells(data, rng, ch);
  if (needsFightingStyle(ch)) chooseFightingStyle(data, ch, c.fightingStyle ?? (suggestedFightingStyle(data, ch) as string));
  const ancestries = ancestryOptions(data, ch.raceName);
  if (ancestries.length > 0) chooseAncestry(data, ch, c.ancestry ?? rng.pick(ancestries).dragon);
  normalizeClassOptions(data, ch);
  if (ch.companion) autoPickClassOptions(data, ch);
  if (!ch.companion) {
    ch.languages = resolveLanguages(languagePlan(data, ch.raceName, ch.backgroundName), c.languagePicks);
    if (c.profile) ch.profile = c.profile;
  }
  return ch;
}

const ROLE: Record<string, "healer" | "front" | "arcane" | "skirmisher"> = {
  Cleric: "healer", Druid: "healer", Bard: "healer", Paladin: "front", Fighter: "front", Barbarian: "front",
  Wizard: "arcane", Sorcerer: "arcane", Warlock: "arcane", Artificer: "arcane", Rogue: "skirmisher", Ranger: "skirmisher", Monk: "skirmisher",
};
const ROLE_PICKS: Record<string, readonly string[]> = {
  healer: ["Cleric", "Druid", "Bard"], front: ["Fighter", "Paladin", "Barbarian"], arcane: ["Wizard", "Sorcerer", "Warlock"], skirmisher: ["Rogue", "Ranger", "Monk"],
};

/** Classes for `count` companions that cover the roles the party lacks (healer, front line, arcane, skirmisher in that order). */
export function complementaryClasses(data: GameData, rng: Rng, taken: readonly string[], count: number): string[] {
  const roles = new Set(taken.map((t) => ROLE[t]).filter(Boolean));
  const out: string[] = [];
  for (const role of ["healer", "front", "arcane", "skirmisher"] as const) {
    if (out.length >= count) break;
    if (roles.has(role)) continue;
    const options = (ROLE_PICKS[role] as readonly string[]).filter((n) => data.classes.find(n) && !taken.includes(n) && !out.includes(n));
    if (options.length === 0) continue;
    out.push(rng.pick(options));
    roles.add(role);
  }
  const rest = data.classes.list().map((c) => c.name).filter((n) => !taken.includes(n) && !out.includes(n));
  while (out.length < count && rest.length > 0) out.push(rest.splice(rng.int(0, rest.length - 1), 1)[0] as string);
  return out;
}

const SYLLABLES = {
  start: ["Ar", "Bel", "Cor", "Dal", "El", "Fen", "Gar", "Hal", "Is", "Jor", "Kel", "Lir", "Mor", "Nym", "Or", "Per", "Quin", "Ros", "Sel", "Tor", "Ul", "Vel", "Wyn", "Yor", "Zan"],
  mid: ["a", "e", "i", "o", "ae", "ia", "en", "or", "ul", "ar"],
  end: ["dric", "wen", "thas", "mir", "ra", "nor", "lis", "garde", "vyn", "dor", "sa", "ric", "nia", "mund", "eth"],
};

/** A generated given name (the books' name tables are not part of the extracted data). */
export function companionName(rng: Rng, taken: readonly string[]): string {
  for (let i = 0; i < 50; i++) {
    const n = rng.pick(SYLLABLES.start) + (rng.next() < 0.5 ? rng.pick(SYLLABLES.mid) : "") + rng.pick(SYLLABLES.end);
    if (!taken.includes(n)) return n;
  }
  return `Companion ${taken.length + 1}`;
}

/** Races a companion can take without extra choices (no free ability picks), preferring the Player's Handbook ones. */
function companionRaces(data: GameData): Race[] {
  const ok = data.races.list().filter((r) => (resolveRaceBonuses(data, r.name).asi["choice"] ?? 0) === 0 && !data.races.list().some((x) => x.parent === r.name));
  const phb = ok.filter((r) => r.source.book === "player-s-handbook");
  return phb.length >= 4 ? phb : ok;
}

/** An AI-run companion of `className` at level 1. */
export function buildCompanion(data: GameData, rng: Rng, id: string, className: string, takenNames: readonly string[]): Character {
  const cls = data.classes.require(className);
  const race = rng.pick(companionRaces(data));
  const bg = rng.pick(data.backgrounds.list());
  const pool = classSkillPool(cls);
  const skills: string[] = [];
  const bgSkills = new Set(bg.skills.map((s) => s.toLowerCase()));
  const fresh = pool.filter((s) => !bgSkills.has(s.toLowerCase()));
  const source = fresh.length >= cls.skillChoices.count ? fresh : pool;
  while (skills.length < cls.skillChoices.count && source.length > 0) skills.push(source.splice(rng.int(0, source.length - 1), 1)[0] as string);
  return buildHero(data, rng, {
    id, name: companionName(rng, takenNames), raceName: race.name, className: cls.name, backgroundName: bg.name,
    abilities: standardArrayFor(cls), classSkills: skills, companion: true,
  });
}

/** Skills a class may choose from ("Any" means every skill). */
export function classSkillPool(cls: ClassDef): string[] {
  if (cls.skillChoices.from.some((s) => /^any\b/i.test(s))) return Object.keys(SKILLS).map((k) => k.replace(/\b\w/g, (m) => m.toUpperCase()));
  return [...cls.skillChoices.from];
}

/** Companion level-up choices: ASI into the first priority ability below 20, subclass picked at random. */
export function autoAdvance(data: GameData, rng: Rng, ch: Character): void {
  const cls = data.classes.require(ch.className);
  while (ch.pendingAsi > 0) {
    const order = abilityPriority(cls);
    const a = order.find((x) => ch.abilities[x] <= 18) ?? order.find((x) => ch.abilities[x] <= 19);
    if (!a) { ch.pendingAsi = 0; break; }
    raiseAbilities(ch, { [a]: ch.abilities[a] <= 18 ? 2 : 1 }, 20);
    ch.pendingAsi -= 1;
  }
  if (!ch.subclassName && ch.level >= cls.subclassLevel) {
    const subs = data.subclasses.list().filter((s) => s.className.toLowerCase() === cls.name.toLowerCase());
    if (subs.length > 0) chooseSubclass(data, ch, rng.pick(subs).name);
  }
  autoSpells(data, rng, ch);
  autoEquip(data, ch);
  if (needsFightingStyle(ch)) { const st = suggestedFightingStyle(data, ch); if (st) chooseFightingStyle(data, ch, st); }
  // Metamagic, pact boon, invocations and maneuvers (classOptions.ts).
  autoPickClassOptions(data, ch);
}

/** Records a subclass and adds its features up to the character's level. Throws for a subclass of another class. */
export function chooseSubclass(data: GameData, ch: Character, subclassName: string): void {
  const sub = data.subclasses.require(subclassName);
  if (sub.className.toLowerCase() !== ch.className.toLowerCase()) throw new Error(`${sub.name} is not a ${ch.className} subclass`);
  ch.subclassName = sub.name;
  // Battle Master maneuvers are listed as subclass features but are choices (learnOption), not features every Battle Master has.
  for (const f of sub.features) if (f.level <= ch.level && !ch.features.includes(f.name) && !isManeuverName(data, f.name)) {
    ch.features.push(f.name);
    // Draconic Resilience (PHB p.102): 1 more hit point for every sorcerer level so far (levelUp adds 1 for each later level).
    if (f.name === "Draconic Resilience") { ch.hp.max += ch.level; ch.hp.current += ch.level; }
  }
}

/** Adds the subclass features the character has reached but not yet gained. Returns their names. */
export function subclassFeaturesAt(data: GameData, ch: Character): string[] {
  if (!ch.subclassName) return [];
  const sub = data.subclasses.find(ch.subclassName);
  const out: string[] = [];
  for (const f of sub?.features ?? []) if (f.level <= ch.level && !ch.features.includes(f.name) && !isManeuverName(data, f.name)) { ch.features.push(f.name); out.push(f.name); }
  return out;
}
