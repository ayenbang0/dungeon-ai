/**
 * Hero creation for the terminal game: from four menu choices to a ready-to-play level-1 character.
 *
 * One job: turn (name, race, class, background) into a fully equipped `Character` with sensible automatic choices
 * (standard-array scores by class priority, class skills not already covered by the background, free racial picks
 * on the class's best abilities). No UI and no randomness beyond starting-equipment resolution.
 */
import { ABILITIES, type Ability } from "../data/schema.js";
import { type Character, createCharacter, resolveRaceBonuses } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import { autoSpells, grantStartingEquipment } from "../engine/loadout.js";
import type { Rng } from "../engine/rng.js";
import { SKILLS } from "../engine/tables.js";

/** The 5e standard array, highest first. */
export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;

export interface HeroChoices {
  readonly name: string;
  readonly raceName: string;
  readonly className: string;
  readonly backgroundName: string;
}

/**
 * Races a player can pick directly: every race except the generic parent of a subrace list (e.g. "Dwarf" when "Hill Dwarf"
 * exists), because those need a subrace choice. Sorted by name.
 */
export function playableRaces(data: GameData): string[] {
  const parents = new Set(data.races.list().flatMap((r) => (r.parent ? [r.parent] : [])));
  return data.races.list().map((r) => r.name).filter((n) => !parents.has(n)).sort((a, b) => a.localeCompare(b));
}

/** Class names sorted alphabetically. */
export function playableClasses(data: GameData): string[] {
  return data.classes.list().map((c) => c.name).sort((a, b) => a.localeCompare(b));
}

/** Background names sorted alphabetically (variants included). */
export function playableBackgrounds(data: GameData): string[] {
  return data.backgrounds.list().map((b) => b.name).sort((a, b) => a.localeCompare(b));
}

/**
 * Ability priority for a class: its primary abilities, then CON, DEX, WIS, then the rest in canonical order. Each ability once.
 * Pure. Post: a permutation of ABILITIES.
 */
export function abilityPriority(primary: readonly Ability[]): Ability[] {
  const order: Ability[] = [...primary, "con", "dex", "wis", ...ABILITIES];
  return [...new Set(order)];
}

/**
 * Builds and equips a level-1 hero. Pre: all four names exist in `data` (NotFoundError otherwise); `name` non-blank.
 * Post: character with standard-array scores in class priority order, skills chosen, starting gear equipped, spells prepared.
 * Throws: Error on a blank name; NotFoundError on unknown race/class/background.
 */
export function buildHero(data: GameData, rng: Rng, c: HeroChoices): Character {
  const name = c.name.trim();
  if (name === "") throw new Error("a hero needs a name");
  const cls = data.classes.require(c.className);
  const bg = data.backgrounds.require(c.backgroundName);
  const race = resolveRaceBonuses(data, c.raceName);
  const priority = abilityPriority(cls.primaryAbilities);
  const abilities = {} as Record<Ability, number>;
  priority.forEach((a, i) => { abilities[a] = STANDARD_ARRAY[i] as number; });

  const covered = new Set(bg.skills.map((s) => s.toLowerCase()));
  // "any" (Bard) means every skill; prefer the ones keyed to the abilities the class scores highest in.
  const from = cls.skillChoices.from.some((s) => s.toLowerCase() === "any")
    ? Object.keys(SKILLS).sort((a, b) => priority.indexOf(SKILLS[a] as Ability) - priority.indexOf(SKILLS[b] as Ability))
    : cls.skillChoices.from;
  const fresh = from.filter((s) => !covered.has(s.toLowerCase()));
  const classSkills = [...fresh, ...from.filter((s) => !fresh.includes(s))].slice(0, cls.skillChoices.count);

  const freePicks = race.asi["choice"] ?? 0;
  const racialChoices = priority.filter((a) => a !== "cha" || cls.primaryAbilities.includes("cha")).slice(0, freePicks);

  const hero = createCharacter(data, {
    id: `hero-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, name, raceName: c.raceName, className: cls.name,
    backgroundName: bg.name, abilities, classSkills, racialChoices,
  });
  grantStartingEquipment(data, rng, hero);
  autoSpells(data, rng, hero);
  return hero;
}
