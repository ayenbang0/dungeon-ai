/**
 * Deterministic 5e combat core on a real battlefield: initiative, action economy, attack/damage/save resolution, conditions,
 * resistances, death saves (permadeath), opportunity attacks, and the environment rules that matter in a fight — light and
 * darkvision, line of sight, obscurement, hiding, cover, weapon range and reach, terrain costs/hazards, weather.
 * All randomness comes from the injected Rng. Every die rolled is also recorded as a RollEvent so the UI can animate it.
 * Spells live in spellcast.ts and monster decisions in monsterAi.ts; both build on the primitives exported here.
 */
import type { Ability, Monster } from "../data/schema.js";
import { type Character, armorClass, castingClass, maxSlots, proficiency, saveBonus, skillBonus } from "./character.js";
import { breathWeapon, combatEffects, featurePools, featureSpeedBonus, racialResistances } from "./featureRules.js";
import { classOptionTags, devilsSightFeet, grantedSpells, pactWeapon, thirstingBlade } from "./classOptions.js";
import {
  optionAfterMiss, optionAttackMods, optionBrace, optionCommanderSteps, optionCommanderStrike, optionDefend, optionInitiative, optionLunge, optionLungeSpend, optionMoveEnd, optionMoveStart,
  optionOnHit, optionPrecision, optionSpeedPenalty, optionTurnEnd, optionTurnStart, optionWhenHit, breakShadows, optionDamageReaction, optionShrugOff, optionStealthBonus, optionConcentrationEnd, optionCurseDamage,
} from "./classCombat.js";
import {
  featureAuras, featureInitiative, featureSaveAdvantage, featureSaveBonus, featureSaveReroll, featureTurnEnd, featureTurnStart, reliableIn, slowFall, strokeOfLuck,
} from "./classFeatureCombat.js";
import type { GameData } from "./data.js";
import { critDice, parseDice, roll, rollD20 } from "./dice.js";
import { type RiderSpec, parseRiderTag, riderSpec, scaleRiderDice } from "./riders.js";
import {
  COVER_AC, type CoverLevel, type Environment, type LightField, type LightKind, type LightSource, LIGHT_RADII, type PathOptions, type Pos, type Senses,
  type SightResult, type TerrainKind, computeLightField, coverBetween, distanceFeet, enterFeet, findPath, generateArena, parseSenses, perceives, posKey,
  propsAt, reachableCells, removeLight, samePos, setTerrain, spawnCells, terrainAt, weatherHindersRanged,
} from "./environment.js";
import { emitFx } from "./fx.js";
import { hashSeed, type Rng } from "./rng.js";
import { SKILLS, XP_BY_CR, abilityMod, crValue } from "./tables.js";
import { endStarryForm, endSymbiotic, formsOnCondition, formsTurnStart, revertWildShape, symbioticType } from "./wildshape.js";
import {
  type SubInfo, subAfterDamage, subAfterRoll, subAttackMods, subBeforeRoll, subBuild, subDamageTaken, subDefend, subInitiative, subInitiativeAdvantage,
  subAttackOptions, subInfo, subOnDrop, subOnHit, subOnMiss, subPierces, subResists, subSaveAdvantage, subSaveDisadvantage, subSaveFail, subSaveMod, subShrugOff,
  subToHit, subTurnEnd, subTurnStart, subWhenHit, subclassSpells, subAttackWasted, subInspirationUsed, subAttackDamage, subAfterSave, subBeforeSave, subMoveStep, subInterceptDamage, subKeepConcentration, subPresetD20, subRedirectAttack, subAfterDeathSave, subCritRange,
} from "./subclass/index.js";
// Druid circles (subclass/druid.ts): movement triggers and attacks that miss before the roll.
import { subAutoMiss, subMoved } from "./subclass/index.js";
// Rage endings reach the Barbarian subclass module (subclass/barbarian.ts).
import { subRageEnd } from "./subclass/index.js";
// Added for the Sorcerer (subclass/sorcerer.ts).
import { subAttackMinD20, subSaveMinD20 } from "./subclass/index.js";
// Rogue subclass rules (subclass/rogue.ts): Sneak Attack, opportunity attacks, Misdirection, Supreme Sneak.
import { subAfterSneakAttack, subBlocksOpportunity, subSneakAttack, subStealthAdvantage } from "./subclass/index.js";
// Willing-move limits, initiative auras and death-save advantage of subclasses (added for the Paladin module).
import { subDeathSaveAdvantage, subInitiativeAura, subMoveBlocked } from "./subclass/index.js";

/** Catalogue kind whose bright and dim radii match `l` (falls back to a light spell). Pure. */
export function lightKindOf(l: LightSource): LightKind {
  return (Object.keys(LIGHT_RADII) as LightKind[]).find((k) => LIGHT_RADII[k].brightFeet === l.brightFeet && LIGHT_RADII[k].dimFeet === l.dimFeet) ?? "light-spell";
}

export type { Pos } from "./environment.js";
export const distance = distanceFeet;

export const CONDITIONS = [
  "blinded", "charmed", "deafened", "frightened", "grappled", "incapacitated", "invisible", "paralyzed", "petrified",
  "poisoned", "prone", "restrained", "stunned", "unconscious",
] as const;
export type ConditionName = (typeof CONDITIONS)[number];

export interface ActiveCondition {
  name: ConditionName;
  sourceId?: string;
  /** Round (inclusive) after which the condition ends on its own. */
  expiresRound?: number;
  /** Repeat the save at the end of the afflicted creature's turn to end it. */
  saveEnd?: { ability: Ability; dc: number };
}

export interface DamagePart { dice: string; type: string }

/** One thing a combatant can do with its Attack action (or a special action). Serializable. */
export interface AttackOption {
  name: string;
  kind: "attack" | "save" | "multiattack" | "other";
  melee: boolean;
  ranged: boolean;
  /** Reach in feet for melee attacks. */
  reach: number;
  rangeNormal: number;
  rangeLong: number;
  toHit: number;
  damage: DamagePart[];
  /** Condensed rider text (e.g. grapple, poison). */
  extra?: string;
  save?: { ability: Ability; dc: number; halfOnSave: boolean; areaFeet?: number; shape?: "cone" | "line" | "sphere" | "cube" };
  magical: boolean;
  recharge?: string;
  plan?: { option: string; count: number }[];
  finesse?: boolean;
  /** A character's weapon attack (Divine Smite, Stunning Strike, Sneak Attack and crit features need a weapon). */
  weapon?: boolean;
  /** Ability the attack uses (Rage damage and Reckless Attack need Strength). */
  ability?: Ability;
  /** Off-hand attack of two-weapon fighting: only as a bonus action after the Attack action. */
  offHand?: boolean;
  /** Great Weapon Fighting: reroll damage dice that come up 1 or 2. */
  rerollLow?: boolean;
  /** Monk weapon or unarmed strike (Martial Arts, Flurry of Blows). */
  monk?: boolean;
  /** Pact of the Blade weapon (Eldritch Smite, Lifedrinker, Thirsting Blade). */
  pact?: boolean;
}

export interface Combatant {
  id: string;
  name: string;
  side: "party" | "foes";
  kind: "pc" | "companion" | "monster";
  /** Character id for pc/companion, monster name for monsters. */
  ref: string;
  size: string;
  pos: Pos;
  ac: number;
  hp: number;
  maxHp: number;
  temp: number;
  abilities: Record<Ability, number>;
  saves: Record<Ability, number>;
  /** Skill bonuses by lowercase skill name (all 18 present). */
  skills: Record<string, number>;
  senses: Senses;
  speed: number;
  flySpeed: number;
  swimSpeed: number;
  /** True for creatures that currently fly (ignore ground terrain, pits, lava). */
  flying: boolean;
  /** A lit light the creature carries; it moves with them. */
  light?: { kind: LightKind; lit: boolean };
  /** Stealth total while hidden; observers with a lower passive Perception cannot see this creature. */
  hiddenStealth?: number;
  resist: string[];
  vuln: string[];
  immune: string[];
  conditionImmune: string[];
  conditions: ActiveCondition[];
  exhaustion: number;
  concentration?: { spell: string; targets: string[]; /** Environment light ids that end with the spell. */ lights?: string[] };
  deathSaves: { success: number; failure: number };
  dead: boolean;
  stable: boolean;
  initiative: number;
  turn: {
    action: boolean; bonus: boolean; reaction: boolean; movement: number; dodging: boolean; disengaged: boolean; helpedBy?: string;
    /** Feet of movement spent on this turn (Supreme Sneak). */
    moved?: number;
  };
  attacks: AttackOption[];
  /** Remaining uses of limited abilities ("recharge:<name>", "day:<spell>", "legendary", "legendaryResistance"). */
  uses: Record<string, number>;
  /** Remaining slots per spell level (index 0 = 1st). */
  slots: number[];
  /** Spells castable by this combatant (names). */
  spells: string[];
  /** Tags granting passive combat effects: "rage", "bless", "sneak-attack", "sneak:3d6", "reckless"... */
  effects: string[];
  proficiency: number;
  /** Character level, or caster level / CR for monsters (drives cantrip scaling). */
  level: number;
  spellAbility?: Ability;
  spellDc?: number;
  spellAttack?: number;
  /** Per-turn flags ("sneak-used", "surprised"). */
  flags: string[];
  /** A druid in a Wild Shape form, with the normal form's statistics to restore (wildshape.ts). */
  wildShape?: WildShapeState;
  /** The character's subclass and the subclass features it has reached (subclass/index.ts). */
  sub?: SubInfo;
}

/** Wild Shape in effect: the form taken and the druid's own statistics, restored on reverting (PHB p.67). */
export interface WildShapeState {
  form: string;
  elemental: boolean;
  /** Last round of the form's duration (hours equal to half the druid level). */
  untilRound: number;
  /** Recharge / limited-use keys of the form's own abilities, removed on reverting. */
  addedUses: string[];
  normal: {
    size: string; ac: number; hp: number; maxHp: number; abilities: Record<Ability, number>; saves: Record<Ability, number>; skills: Record<string, number>;
    senses: Senses; speed: number; flySpeed: number; swimSpeed: number; flying: boolean; attacks: AttackOption[]; resist: string[]; vuln: string[];
    immune: string[]; conditionImmune: string[]; light?: { kind: LightKind; lit: boolean };
  };
}

/** One animated roll: all dice physically rolled plus what they were compared against. */
export interface RollEvent {
  kind: "initiative" | "attack" | "damage" | "save" | "death-save" | "check" | "recharge" | "fall";
  label: string;
  /** Die size (0 for a flat number: nothing to animate). */
  sides: number;
  /** Every die rolled, in roll order (advantage/disadvantage rolls both). */
  dice: number[];
  /** The die/dice that count (equals dice unless advantage/disadvantage). */
  kept: number[];
  modifier: number;
  total: number;
  /** AC for attacks, DC for saves/checks. */
  against?: { label: "AC" | "DC"; value: number };
  outcome: "hit" | "miss" | "crit" | "fumble" | "success" | "failure" | "info";
  mode?: "advantage" | "disadvantage";
}

export interface LogEntry {
  round: number;
  text: string;
  tag: "info" | "hit" | "miss" | "damage" | "heal" | "death" | "spell" | "move" | "condition" | "system";
  rolls?: RollEvent[];
}

export interface CombatState {
  env: Environment;
  combatants: Combatant[];
  order: string[];
  turnIndex: number;
  round: number;
  log: LogEntry[];
  over: "victory" | "defeat" | null;
}

export interface Ctx { data: GameData; rng: Rng }

export function byId(s: CombatState, id: string): Combatant {
  const c = s.combatants.find((x) => x.id === id);
  if (!c) throw new Error(`no combatant ${id}`);
  return c;
}
/** On the battlefield: not dead and not banished (Banishing Smite) to another plane. */
export const alive = (c: Combatant): boolean => !c.dead && !c.flags.includes("banished");
export const conscious = (c: Combatant): boolean => !c.dead && c.hp > 0;
export const hasCondition = (c: Combatant, n: ConditionName): boolean => c.conditions.some((x) => x.name === n);
const DISABLING: readonly ConditionName[] = ["incapacitated", "paralyzed", "stunned", "unconscious", "petrified"];
export const isIncapacitated = (c: Combatant): boolean => c.hp <= 0 || DISABLING.some((n) => hasCondition(c, n));
export const enemiesOf = (s: CombatState, c: Combatant): Combatant[] => s.combatants.filter((x) => x.side !== c.side && alive(x));
export const alliesOf = (s: CombatState, c: Combatant): Combatant[] => s.combatants.filter((x) => x.side === c.side && x.id !== c.id && alive(x));

export function log(s: CombatState, text: string, tag: LogEntry["tag"] = "info", rolls?: RollEvent[]): void {
  s.log.push(rolls && rolls.length > 0 ? { round: s.round, text, tag, rolls } : { round: s.round, text, tag });
}

function d20Event(kind: RollEvent["kind"], label: string, r: { kept: number; dice: readonly number[] }, modifier: number, extra: Partial<RollEvent> = {}): RollEvent {
  const mode = r.dice.length === 1 ? undefined : (r.kept === Math.max(...r.dice) && r.kept !== Math.min(...r.dice) ? "advantage" : r.kept === Math.min(...r.dice) && r.kept !== Math.max(...r.dice) ? "disadvantage" : undefined);
  return { kind, label, sides: 20, dice: [...r.dice], kept: [r.kept], modifier, total: r.kept + modifier, outcome: "info", ...(mode ? { mode } : {}), ...extra };
}

// ---------------------------------------------------------------- building combatants

const NUM_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6 };
const SKILL_NAMES = Object.keys(SKILLS);

function firstFeet(text: string | undefined, fallback: number): number {
  const m = text ? /(\d+)/.exec(text) : null;
  return m ? Number(m[1]) : fallback;
}

/** Parses "80/320 ft." → [80, 320]; "5 ft." → [5, 5]. */
function rangePair(text: string | undefined): [number, number] {
  const m = text ? /(\d+)\s*\/\s*(\d+)/.exec(text) : null;
  if (m) return [Number(m[1]), Number(m[2])];
  const n = firstFeet(text, 0);
  return [n, n];
}

const DAMAGE_RE = /(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+([a-z]+)\s+damage/gi;
function damageFromText(text: string): DamagePart[] {
  const out: DamagePart[] = [];
  for (const m of text.matchAll(DAMAGE_RE)) out.push({ dice: (m[1] as string).replace(/\s+/g, ""), type: (m[2] as string).toLowerCase() });
  return out;
}

/** Converts a monster's actions into AttackOptions, resolving Multiattack into a plan over the other options. */
export function monsterAttackOptions(m: Monster): AttackOption[] {
  const opts: AttackOption[] = [];
  for (const a of m.actions) {
    if (/^multiattack$/i.test(a.name)) continue;
    if (a.attack) {
      const atk = a.attack;
      const melee = atk.kind !== "ranged";
      const ranged = atk.kind !== "melee";
      const [rn, rl] = rangePair(atk.range);
      opts.push({
        name: a.name, kind: "attack", melee, ranged, reach: melee ? firstFeet(atk.reach, 5) : 0, rangeNormal: ranged ? rn : 0, rangeLong: ranged ? rl : 0,
        toHit: atk.toHit, damage: atk.damage.map((d) => ({ dice: d.dice, type: String(d.type).toLowerCase() })), extra: atk.extra,
        magical: false, recharge: a.recharge,
      });
    } else if (a.save) {
      const dmg = damageFromText(a.text);
      const shape = /cone/i.test(a.text) ? "cone" : /line/i.test(a.text) ? "line" : /cube/i.test(a.text) ? "cube" : /radius|sphere/i.test(a.text) ? "sphere" : undefined;
      const areaM = /(\d+)[- ]?(?:foot|feet|ft\.?)/i.exec(a.text);
      const area = areaM ? Number(areaM[1]) : undefined;
      opts.push({
        name: a.name, kind: "save", melee: false, ranged: true, reach: 0, rangeNormal: area ?? 30, rangeLong: area ?? 30, toHit: 0, damage: dmg,
        extra: a.save.effect, save: { ability: a.save.ability, dc: a.save.dc, halfOnSave: /half/i.test(a.text), areaFeet: area, shape },
        magical: false, recharge: a.recharge,
      });
    }
  }
  const multi = m.actions.find((a) => /^multiattack$/i.test(a.name));
  const attackable = opts.filter((o) => o.kind === "attack");
  if (multi && attackable.length > 0) {
    const plan: { option: string; count: number }[] = [];
    const text = multi.text.toLowerCase();
    for (const o of attackable) {
      const nm = o.name.toLowerCase().replace(/\s*\(.*\)$/, "");
      const stem = nm.endsWith("s") ? nm.slice(0, -1) : nm;
      const re = new RegExp(`\\b(one|two|three|four|five|six|a|an)\\s+(?:[a-z]+\\s+){0,3}?(?:with\\s+(?:its|his|her|their|a|an)\\s+)?${stem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`);
      const hit = re.exec(text);
      if (hit) plan.push({ option: o.name, count: NUM_WORDS[hit[1] as string] as number });
    }
    if (plan.length === 0) {
      const gen = /makes?\s+(one|two|three|four|five|six)\s+(?:melee\s+|ranged\s+)?(?:weapon\s+)?attacks?/.exec(text);
      const n = gen ? (NUM_WORDS[gen[1] as string] as number) : 2;
      const prefer = /ranged/.test(text) ? attackable.find((o) => o.ranged) : attackable.find((o) => o.melee);
      plan.push({ option: (prefer ?? (attackable[0] as AttackOption)).name, count: n });
    }
    opts.unshift({ name: multi.name, kind: "multiattack", melee: true, ranged: true, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan });
  }
  return opts;
}

/** True for dice-recharge text like "6", "5-6", "5- 6" (as opposed to "1/day" or "short or long rest"). */
export const isRechargeRoll = (r: string | undefined): r is string => r !== undefined && /^\d\s*(-\s*\d)?$/.test(r.trim());
/** Uses granted by limited-use text: "3/day" → 3; anything else ("short or long rest") → 1. */
export const perDayCount = (r: string): number => Number(/^(\d+)\s*\/\s*day/i.exec(r.trim())?.[1] ?? 1);

const lowerAll = (list: readonly string[]): string[] => list.map((s) => s.toLowerCase());

function monsterSkills(m: Monster): Record<string, number> {
  const out: Record<string, number> = {};
  const given = new Map(Object.entries(m.skills).map(([k, v]) => [k.toLowerCase(), v]));
  for (const k of SKILL_NAMES) out[k] = given.get(k) ?? abilityMod(m.abilities[SKILLS[k] as Ability]);
  return out;
}

/** Creates a combatant from a monster entry. HP uses the stat-block average. */
export function monsterCombatant(m: Monster, id: string, pos: Pos): Combatant {
  const saves = {} as Record<Ability, number>;
  for (const a of ["str", "dex", "con", "int", "wis", "cha"] as const) saves[a] = m.saves[a] ?? m.saves[a.toUpperCase()] ?? m.saves[a[0]!.toUpperCase() + a.slice(1)] ?? abilityMod(m.abilities[a]);
  const lr = m.traits.find((t) => /legendary resistance/i.test(t.name));
  const lrN = lr ? Number(/(\d+)/.exec(lr.name)?.[1] ?? 3) : 0;
  const uses: Record<string, number> = {};
  if (lrN) uses["legendaryResistance"] = lrN;
  if (m.legendary) uses["legendary"] = m.legendary.perRound;
  const attacks = monsterAttackOptions(m);
  for (const a of attacks) {
    if (isRechargeRoll(a.recharge)) uses[`recharge:${a.name}`] = 1;
    else if (a.recharge) uses[`limited:${a.name}`] = perDayCount(a.recharge);
  }
  const sc = m.spellcasting;
  const spellNames = sc ? [...sc.atWill, ...Object.values(sc.perDay).flat(), ...Object.values(sc.bySlotLevel).flatMap((x) => x.spells)] : [];
  if (sc) for (const [k, list] of Object.entries(sc.perDay)) { const n = Number(/(\d+)/.exec(k)?.[1] ?? 1); for (const sp of list) uses[`day:${sp}`] = n; }
  const slots = new Array<number>(9).fill(0);
  if (sc) for (const [lvl, v] of Object.entries(sc.bySlotLevel)) { const l = Number(/(\d+)/.exec(lvl)?.[1]); if (l >= 1 && l <= 9) slots[l - 1] = v.slots; }
  const cr = crValue(m.cr);
  const fly = m.speed["fly"] ?? 0;
  const walk = m.speed["walk"] ?? 0;
  return {
    id, name: m.name, side: "foes", kind: "monster", ref: m.name, size: String(m.size).toLowerCase(), pos, ac: m.ac.value, hp: m.hp.average, maxHp: m.hp.average, temp: 0,
    abilities: { ...m.abilities }, saves, skills: monsterSkills(m), senses: parseSenses(m.senses),
    speed: walk > 0 ? walk : fly, flySpeed: fly, swimSpeed: m.speed["swim"] ?? 0, flying: fly > 0 && walk === 0,
    resist: lowerAll(m.resistances), vuln: lowerAll(m.vulnerabilities), immune: lowerAll(m.immunities), conditionImmune: lowerAll(m.conditionImmunities),
    conditions: [], exhaustion: 0, deathSaves: { success: 0, failure: 0 }, dead: false, stable: false, initiative: 0,
    turn: { action: true, bonus: true, reaction: true, movement: 0, dodging: false, disengaged: false }, attacks, uses, slots, spells: spellNames,
    effects: [], level: m.spellcasting?.casterLevel ?? Math.max(1, Math.ceil(cr)), proficiency: Math.max(2, 2 + Math.floor((Math.max(1, cr) - 1) / 4)), spellAbility: sc?.ability, spellDc: sc?.dc, spellAttack: sc?.attackBonus, flags: [],
  };
}

function weaponProficient(data: GameData, ch: Character, itemName: string): boolean {
  const cls = data.classes.require(ch.className);
  const item = data.items.require(itemName);
  const profs = cls.weaponProficiencies.map((p) => p.toLowerCase());
  const cat = item.weapon?.category;
  if (cat && profs.some((p) => p.includes(cat))) return true;
  return profs.some((p) => p.includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(p.replace(/s$/, "")));
}

/** Combat `uses` key of a feature pool. Breath Weapon is a "save" attack option and uses the limited-use key of its option. */
export const poolKey = (name: string): string => (name === "Breath Weapon" ? "limited:Breath Weapon" : `feat:${name}`);

const isMonkWeapon = (name: string, w: { category: string; melee: boolean }, props: readonly string[]): boolean =>
  /^shortsword$/i.test(name) || (w.category === "simple" && w.melee && !props.some((p) => p.includes("two-handed") || p.includes("heavy")));

/**
 * Weapon attack options for a character from equipped weapons; always includes an unarmed strike. Applies the character's Fighting
 * Style (Archery +2 to hit with ranged weapons, Dueling +2 damage one-handed, Great Weapon Fighting rerolls, Two-Weapon Fighting
 * off-hand damage), Martial Arts (Dexterity and the martial arts die for monk weapons and unarmed strikes) and adds an off-hand option
 * when both hands hold light melee weapons.
 */
export function characterAttackOptions(data: GameData, ch: Character): AttackOption[] {
  const out: AttackOption[] = [];
  const strMod = abilityMod(ch.abilities.str);
  const dexMod = abilityMod(ch.abilities.dex);
  const tags = combatEffects(data, ch);
  const style = (t: string): boolean => tags.includes(`style:${t}`);
  const maDie = tags.find((t) => t.startsWith("martial-arts:"))?.split(":")[1];
  const armorWorn = Boolean(ch.equipment.armor && data.items.find(ch.equipment.armor)?.armor);
  const martial = maDie !== undefined && !armorWorn && !tags.includes("shield");
  const mainItem = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const offItem = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  const isLight = (props: readonly string[]): boolean => props.some((p) => /^light\b/.test(p));
  const lowerProps = (w?: { properties: readonly string[] }): string[] => (w?.properties ?? []).map((p) => p.toLowerCase());
  for (const slot of ["mainHand", "offHand"] as const) {
    const name = ch.equipment[slot];
    if (!name) continue;
    const item = data.items.find(name);
    if (!item?.weapon) continue;
    // Some magic weapons give only their base weapon (Silver Sword: greatsword); they fight with its damage and properties.
    const baseW = !item.weapon.damage && item.magic?.baseItem ? data.items.find(item.magic.baseItem)?.weapon : undefined;
    const w = baseW
      ? { ...item.weapon, damage: baseW.damage, versatile: item.weapon.versatile ?? baseW.versatile, range: item.weapon.range ?? baseW.range,
        properties: item.weapon.properties.length > 0 ? item.weapon.properties : baseW.properties }
      : item.weapon;
    const props = lowerProps(w);
    const finesse = props.some((p) => p.includes("finesse"));
    const thrown = props.some((p) => p.includes("thrown"));
    const [rn, rl] = rangePair(w.range);
    const ranged = !w.melee || thrown;
    const monk = martial && isMonkWeapon(item.name, w, props);
    const useDex = !w.melee || ((finesse || monk) && dexMod > strMod);
    const mod = useDex ? dexMod : strMod;
    // Pact of the Blade / Improved Pact Weapon / Lifedrinker (classOptions.ts).
    const pact = pactWeapon(data, ch, slot, item.name);
    const bonus = (item.magic?.bonus ?? 0) + (pact?.plus ?? 0);
    const prof = weaponProficient(data, ch, item.name) || pact ? proficiency(ch) : 0;
    // A weapon without damage dice (a Net) deals no damage when it hits.
    const dmg = w.damage ?? { dice: "0", type: "bludgeoning" };
    const twoHanded = props.some((p) => p.includes("two-handed")) || (w.versatile !== undefined && !ch.equipment.offHand && slot === "mainHand");
    let dice = twoHanded && w.versatile ? w.versatile : dmg.dice;
    if (monk && maDie && parseDice(`1${maDie}`).sides > (parseDice(dice).sides || 0) && parseDice(dice).count <= 1) dice = `1${maDie}`;
    const otherIsWeapon = Boolean((slot === "mainHand" ? offItem : mainItem)?.weapon);
    const dueling = style("dueling") && w.melee && !twoHanded && !otherIsWeapon ? 2 : 0;
    const archery = style("archery") && !w.melee ? 2 : 0;
    const flat = mod + bonus + dueling;
    const noDamage = parseDice(dice).sides === 0;
    const expr = noDamage ? dice : flat === 0 ? dice : `${dice}${flat > 0 ? "+" : ""}${flat}`;
    const base: AttackOption = {
      name: item.name, kind: "attack", melee: w.melee, ranged, reach: w.melee ? (props.some((p) => p.includes("reach")) ? 10 : 5) : 0, rangeNormal: ranged ? (rn || 20) : 0, rangeLong: ranged ? (rl || 60) : 0,
      toHit: mod + prof + bonus + archery, damage: [{ dice: expr, type: String(dmg.type).toLowerCase() }, ...(pact?.lifedrinker ? [{ dice: String(pact.lifedrinker), type: "necrotic" }] : [])],
      magical: bonus > 0 || item.kind === "magic-weapon" || pact !== null, finesse, ...(pact ? { pact: true } : {}),
      weapon: true, ability: useDex ? "dex" : "str", ...(style("gwf") && w.melee && twoHanded ? { rerollLow: true } : {}), ...(monk ? { monk: true } : {}),
    };
    if (slot === "mainHand" || !out.some((o) => o.name === item.name)) out.push(base);
    // Two-weapon fighting: the off-hand light melee weapon attacks as a bonus action, adding no positive ability modifier unless the style says so.
    if (slot === "offHand" && w.melee && mainItem?.weapon?.melee && isLight(props) && isLight(lowerProps(mainItem.weapon))) {
      const offFlat = (style("twf") ? mod : Math.min(0, mod)) + bonus;
      out.push({ ...base, name: `${item.name} (off hand)`, offHand: true, damage: [{ dice: noDamage || offFlat === 0 ? dice : `${dice}${offFlat > 0 ? "+" : ""}${offFlat}`, type: String(dmg.type).toLowerCase() }] });
    }
  }
  const uMod = martial ? Math.max(strMod, dexMod) : strMod;
  const uDice = martial && maDie ? `1${maDie}${uMod === 0 ? "" : uMod > 0 ? `+${uMod}` : `${uMod}`}` : String(Math.max(1, 1 + strMod));
  out.push({ name: "Unarmed Strike", kind: "attack", melee: true, ranged: false, reach: 5, rangeNormal: 0, rangeLong: 0, toHit: uMod + proficiency(ch), damage: [{ dice: uDice, type: "bludgeoning" }], magical: tags.includes("ki-strikes"), weapon: true, ability: martial && dexMod > strMod ? "dex" : "str", ...(martial ? { monk: true } : {}) });
  // Subclass attacks (Psychic Blades, Shadow Blade-like weapons, Pact weapons...): subclass/*.ts.
  subAttackOptions(data, ch, out);
  return out;
}

/** Extra Attack count for a character (Fighter scales to 4). */
export function attacksPerAction(ch: Character): number {
  if (!ch.features.some((f) => /^extra attack/i.test(f))) return thirstingBlade(ch) ? 2 : 1;
  if (ch.className === "Fighter") return ch.level >= 20 ? 4 : ch.level >= 11 ? 3 : 2;
  return 2;
}

/** Darkvision (and superior darkvision) from the character's race and its parent race. */
export function characterSenses(data: GameData, ch: Character): Senses {
  const senses = parseSenses([]);
  const race = data.races.find(ch.raceName);
  const chain = [race, race?.parent ? data.races.find(race.parent) : undefined];
  for (const r of chain) for (const t of r?.traits ?? []) if (/darkvision/i.test(t.name)) {
    const n = Number(/(\d+)\s*(?:feet|ft)/i.exec(t.text)?.[1] ?? 60);
    senses.darkvision = Math.max(senses.darkvision, /superior/i.test(t.name) ? Math.max(n, 120) : n);
  }
  const ds = devilsSightFeet(ch);
  if (ds > 0) senses.devilsSight = ds;
  return senses;
}

const LIGHT_BY_ITEM: readonly [RegExp, LightKind][] = [[/^torch$/i, "torch"], [/^lantern|^lamp$/i, "lantern"], [/^candle/i, "candle"]];
/** The best portable light in the character's pack. */
export function carriedLightKind(ch: Character): LightKind | undefined {
  for (const [re, kind] of LIGHT_BY_ITEM) if (ch.inventory.some((i) => i.qty > 0 && re.test(i.name))) return kind;
  return undefined;
}

/** Creates a combatant from a character, translating equipment, prepared spells and slots. */
export function characterCombatant(data: GameData, ch: Character, id: string, pos: Pos): Combatant {
  // An Eldritch Knight or Arcane Trickster casts with a third-caster table its class lacks (character.ts castingClass).
  const cls = castingClass(data, ch);
  const saves = {} as Record<Ability, number>;
  for (const a of ["str", "dex", "con", "int", "wis", "cha"] as const) saves[a] = saveBonus(ch, a);
  const skills: Record<string, number> = {};
  for (const k of SKILL_NAMES) skills[k] = skillBonus(ch, k);
  const sc = cls.spellcasting && cls.spellcasting.kind !== "none" ? cls.spellcasting : undefined;
  const attacks = characterAttackOptions(data, ch);
  const n = attacksPerAction(ch);
  if (n > 1) attacks.unshift({ name: "Multiattack", kind: "multiattack", melee: true, ranged: true, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan: [{ option: (attacks.find((a) => a.name !== "Unarmed Strike" && !a.offHand) ?? (attacks[0] as AttackOption)).name, count: n }] });
  const cantrips = ch.knownSpells.filter((sp) => data.spells.find(sp)?.level === 0);
  const dc = sc ? 8 + proficiency(ch) + abilityMod(ch.abilities[sc.ability]) : undefined;
  const lightKind = carriedLightKind(ch);
  const race = data.races.find(ch.raceName);
  // Limited-use class/race features travel into the fight as uses ("feat:Rage") and come back out in syncBack.
  const uses: Record<string, number> = {};
  for (const [name, pool] of Object.entries(featurePools(data, ch))) uses[poolKey(name)] = Math.max(0, pool.max - (ch.featureUses?.[name] ?? 0));
  const breath = breathWeapon(data, ch);
  if (breath) attacks.push({
    name: "Breath Weapon", kind: "save", melee: false, ranged: true, reach: 0, rangeNormal: breath.ancestry.shape === "line" ? 30 : 15, rangeLong: breath.ancestry.shape === "line" ? 30 : 15, toHit: 0,
    damage: [{ dice: breath.dice, type: breath.ancestry.damage }], magical: false, recharge: "1/rest",
    save: { ability: breath.ancestry.save, dc: breath.dc, halfOnSave: true, areaFeet: breath.ancestry.shape === "line" ? 30 : 15, shape: breath.ancestry.shape },
  });
  if (ch.featureUses?.["Relentless Rage"]) uses["relentless-rage"] = ch.featureUses["Relentless Rage"];
  const purity = ch.features.includes("Purity of Body");
  const sub = subInfo(data, ch);
  const c: Combatant = {
    id, name: ch.name, side: "party", kind: ch.companion ? "companion" : "pc", ref: ch.id, size: (race?.size ?? "medium").toLowerCase(), pos, ac: armorClass(data, ch), hp: ch.hp.current, maxHp: ch.hp.max, temp: ch.hp.temp,
    abilities: { ...ch.abilities }, saves, skills, senses: characterSenses(data, ch), speed: (race?.speed ?? 30) + featureSpeedBonus(data, ch), flySpeed: 0, swimSpeed: race?.speedOther["swim"] ?? 0, flying: false,
    ...(lightKind ? { light: { kind: lightKind, lit: false } } : {}),
    // Purity of Body (PHB p.79): immune to disease and poison.
    resist: racialResistances(data, ch), vuln: [], immune: purity ? ["poison"] : [], conditionImmune: purity ? ["poisoned"] : [], conditions: [], exhaustion: 0,
    deathSaves: { success: 0, failure: 0 }, dead: false, stable: false, initiative: 0,
    turn: { action: true, bonus: true, reaction: true, movement: 0, dodging: false, disengaged: false }, attacks, uses, slots: maxSlots(data, ch).map((m, i) => Math.max(0, m - (ch.slotsUsed[i] ?? 0))),
    spells: [...new Set([...cantrips, ...ch.preparedSpells, ...grantedSpells(ch), ...subclassSpells(data, ch)])], effects: [...combatEffects(data, ch), ...classOptionTags(ch)], level: ch.level, proficiency: proficiency(ch), spellAbility: sc?.ability, spellDc: dc, spellAttack: dc === undefined ? undefined : dc - 8, flags: [],
    ...(sub ? { sub } : {}),
  };
  // Resistances, senses and other passive traits of the subclass (subclass/*.ts).
  subBuild(data, ch, c);
  return c;
}

// ---------------------------------------------------------------- vision, light, cover

interface FieldCache { sig: string; field: LightField }
const FIELD_CACHE = new WeakMap<CombatState, FieldCache>();

/** Lights carried by combatants (lit torches and lanterns), positioned where their bearer stands. */
export function carriedLights(s: CombatState): LightSource[] {
  return s.combatants.filter((c) => c.light?.lit).map((c) => ({ id: `carried-${c.id}`, pos: c.pos, ...LIGHT_RADII[(c.light as { kind: LightKind }).kind] }));
}

/** Light level of every cell right now (memoized per environment revision and carried-light positions). */
export function lightField(s: CombatState): LightField {
  const carried = carriedLights(s);
  const sig = `${s.env.revision}|${carried.map((l) => `${l.id}@${posKey(l.pos)}:${l.dimFeet}`).join(";")}`;
  const hit = FIELD_CACHE.get(s);
  if (hit && hit.sig === sig) return hit.field;
  const field = computeLightField(s.env, carried);
  FIELD_CACHE.set(s, { sig, field });
  return field;
}

/** Passive Perception, −5 when the observer is peering through light obscurement. */
export const passivePerception = (c: Combatant): number => 10 + (c.skills["perception"] ?? 0) + (c.effects.includes("advantage-perception") ? 5 : 0);

/** What `observer` can make out of `target`, including hiding (a hidden target is unseen to observers whose passive Perception is below its Stealth). */
export function sightOf(s: CombatState, observer: Combatant, target: Combatant): SightResult {
  if (observer.id === target.id) return { sight: "clear" };
  const r = perceives(s.env, lightField(s), {
    pos: observer.pos, senses: observer.senses, blinded: hasCondition(observer, "blinded") || hasCondition(observer, "unconscious") || observer.hp <= 0, seesInvisible: false,
  }, { pos: target.pos, invisible: hasCondition(target, "invisible"), flying: target.flying });
  if (r.sight !== "unseen" && target.hiddenStealth !== undefined && observer.side !== target.side) {
    const passive = passivePerception(observer) - (r.sight === "lightly-obscured" ? 5 : 0);
    if (passive < target.hiddenStealth && r.via !== "truesight" && r.via !== "blindsight") return { sight: "unseen", reason: "hidden" };
  }
  return r;
}
export const canSee = (s: CombatState, observer: Combatant, target: Combatant): boolean => sightOf(s, observer, target).sight !== "unseen";

/** Cover `target` has against an attack/effect originating at `from`; other living creatures in the line give half cover. */
export function coverFor(s: CombatState, from: Pos, target: Combatant): CoverLevel {
  const others = s.combatants.filter((c) => alive(c) && c.id !== target.id && !samePos(c.pos, from)).map((c) => c.pos);
  return coverBetween(s.env, from, target.pos, others);
}

// ---------------------------------------------------------------- setup

export interface StartOptions {
  /** Pre-built battlefield; otherwise one is generated from the combat seed. */
  env?: Environment;
  theme?: Environment["theme"];
  night?: boolean;
  weather?: Environment["weather"];
  /** This side is surprised: no action or movement on its first turn. */
  surprised?: "party" | "foes";
  /** Exact deployment cells (index-aligned with `party` / `foes`), e.g. when fighting on an explored floor instead of an arena. */
  placement?: { party: readonly Pos[]; foes: readonly Pos[] };
}

/** Starts a battle: party deploys on the left edge, foes on the right, initiative rolled (DEX mod; ties by DEX score then id). */
export function startCombat(ctx: Ctx, party: readonly Character[], foes: readonly Monster[], opts: StartOptions = {}): CombatState {
  if (party.length === 0 || foes.length === 0) throw new Error("combat needs at least one combatant per side");
  const env = opts.env ?? generateArena(ctx.rng, { theme: opts.theme, night: opts.night, weather: opts.weather, height: Math.max(14, Math.max(party.length, foes.length) * 2 + 2) });
  if (opts.placement && (opts.placement.party.length !== party.length || opts.placement.foes.length !== foes.length)) throw new Error("placement must give one cell per combatant");
  const pSpawn = opts.placement ? opts.placement.party : spawnCells(env, "party", party.length);
  const fSpawn = opts.placement ? opts.placement.foes : spawnCells(env, "foes", foes.length);
  const combatants: Combatant[] = [];
  party.forEach((ch, i) => combatants.push(characterCombatant(ctx.data, ch, `p${i + 1}`, { ...(pSpawn[i] as Pos) })));
  foes.forEach((m, i) => combatants.push(monsterCombatant(m, `m${i + 1}`, { ...(fSpawn[i] as Pos) })));
  const counts = new Map<string, number>();
  for (const c of combatants) if (c.kind === "monster") counts.set(c.name, (counts.get(c.name) ?? 0) + 1);
  for (const [name, n] of counts) if (n > 1) { let k = 0; for (const c of combatants) if (c.kind === "monster" && c.name === name) c.name = `${name} ${String.fromCharCode(65 + k++)}`; }
  const s: CombatState = { env, combatants, order: [], turnIndex: 0, round: 1, log: [], over: null };
  const rolls: RollEvent[] = [];
  for (const c of combatants) {
    const r = rollD20(ctx.rng, c.effects.includes("feral-instinct") || subInitiativeAdvantage(c) ? "advantage" : "normal");
    // Jack of All Trades (PHB p.54): half proficiency on initiative, a Dexterity check without proficiency.
    const mod = abilityMod(c.abilities.dex) + Number(c.effects.find((e) => e.startsWith("jack:"))?.slice(5) ?? 0);
    c.initiative = r.kept + mod;
    rolls.push(d20Event("initiative", `${c.name} initiative`, r, mod));
    // Ambush (Tasha's p.42): a superiority die on initiative; Superior Inspiration and Perfect Self refill an empty pool.
    c.initiative += optionInitiative(ctx, s, c);
    featureInitiative(s, c);
    // Subclass initiative bonuses (Gloom Stalker's Dread Ambusher, Swashbuckler's Rakish Audacity...).
    c.initiative += subInitiative(ctx, s, c);
    // Initiative auras of other holders (Aura of the Sentinel, TCE p.55).
    c.initiative += subInitiativeAura(ctx, s, c);
    if (opts.surprised === c.side) c.flags.push("surprised");
    // Anyone with a light source who is in the dark lights it before the fight starts.
    if (c.light && env.ambient !== "bright" && c.senses.darkvision < 60) c.light.lit = true;
  }
  s.order = [...combatants].sort((a, b) => b.initiative - a.initiative || b.abilities.dex - a.abilities.dex || a.id.localeCompare(b.id)).map((c) => c.id);
  log(s, `Combat begins on ${env.theme} ground (${env.ambient} light, ${env.weather}). Initiative: ${s.order.map((id) => `${byId(s, id).name} ${byId(s, id).initiative}`).join(", ")}.`, "system", rolls);
  beginTurn(ctx, s);
  return s;
}

export function currentActor(s: CombatState): Combatant { return byId(s, s.order[s.turnIndex] as string); }

// ---------------------------------------------------------------- damage

function damageMatches(entry: string, type: string, magical: boolean): boolean {
  if (!entry.includes(type)) return false;
  if (entry.includes("nonmagical") && magical) return false;
  return true;
}

/**
 * Applies one instance of damage with resistance/vulnerability/immunity, temp HP and the 0-HP rules:
 * a monster dies at 0; a PC/companion falls unconscious, or dies outright when the damage left over after reaching 0 equals or exceeds
 * their HP maximum; damage while already at 0 is a death-save failure (two on a crit, instant death on massive damage).
 * Returns HP actually removed.
 */
export function applyDamage(ctx: Ctx, s: CombatState, target: Combatant, amount: number, type: string, opts: DamageOpts = {}): number {
  if (target.dead) return 0;
  // Subclass features that have another creature take the damage instead (Protective Bond, Cleric).
  if (!opts.carried && amount > 0 && subInterceptDamage(ctx, s, target, amount, type.toLowerCase(), opts)) return 0;
  const before = target.hp;
  const dealt = applyDamageInner(ctx, s, target, amount, type, opts);
  if (!opts.carried) {
    // Subclass reactions to damage, then to a creature dropping (Retaliation, Dark One's Blessing, Keeper of Souls...).
    if (dealt > 0) subAfterDamage(ctx, s, target, dealt, type.toLowerCase(), opts);
    if (before > 0 && (target.hp <= 0 || target.dead)) subOnDrop(ctx, s, target, opts.by);
  }
  return dealt;
}

export interface DamageOpts {
  crit?: boolean; magical?: boolean; source?: string;
  /** Damage carried over from a Wild Shape form that dropped to 0. */
  carried?: boolean;
  /** Who dealt the damage, when a creature did. */
  by?: Combatant;
}

function applyDamageInner(ctx: Ctx, s: CombatState, target: Combatant, amount: number, type: string, opts: DamageOpts): number {
  const t = type.toLowerCase();
  const magical = opts.magical ?? false;
  let dmg = Math.max(0, amount);
  // `carried`: damage left over when a Wild Shape form dropped to 0 HP, already reduced by resistances (PHB p.67).
  if (opts.carried) { /* applied as is */ } else if (target.immune.some((e) => damageMatches(e, t, magical))) dmg = 0;
  else {
    const physical = ["bludgeoning", "piercing", "slashing"].includes(t);
    // Some subclass damage ignores resistance (Inescapable Destruction); some subclasses grant it (Bear Totem Spirit).
    const res = (target.resist.some((e) => damageMatches(e, t, magical)) || (physical && target.effects.some((e) => e === "rage" || e.startsWith("rage:"))) || subResists(s, target, t, opts))
      && !subPierces(s, target, t, opts);
    const vul = target.vuln.some((e) => damageMatches(e, t, magical));
    if (res && !vul) dmg = Math.floor(dmg / 2);
    else if (vul && !res) dmg *= 2;
    // Subclass reductions and absorptions (Spirit Shield, Arcane Ward) after resistance, before temporary hit points.
    if (dmg > 0) dmg = subDamageTaken(ctx, s, target, dmg, t, opts);
  }
  if (dmg === 0) { log(s, `${target.name} takes no ${t} damage.`, "damage"); return 0; }
  // Tomb of Levistus (XGtE p.57): a reaction that wraps the warlock in ice and temporary hit points before the damage lands.
  if (!opts.carried) optionDamageReaction(s, target, dmg);
  const absorbed = Math.min(target.temp, dmg);
  target.temp -= absorbed;
  // Symbiotic Entity ends once its temporary hit points are gone (TCE p.37).
  if (absorbed > 0 && target.temp === 0 && symbioticType(target)) endSymbiotic(s, target, "its temporary hit points are gone");
  const real = dmg - absorbed;
  const hpBefore = target.hp;
  const src = opts.source ? ` from ${opts.source}` : "";
  if (hpBefore > 0) target.hp = Math.max(0, hpBefore - real);
  if (isRaging(target)) addFlag(target, "rage-kept");
  // A turned undead stops fleeing once it takes damage.
  const turned = target.effects.find((e) => e.startsWith("turned@"));
  if (turned && real > 0) {
    const by = turned.slice("turned@".length);
    target.effects = target.effects.filter((e) => e !== turned);
    target.conditions = target.conditions.filter((x) => !(x.name === "frightened" && x.sourceId === by));
  }
  log(s, `${target.name} takes ${dmg} ${t} damage${absorbed ? ` (${absorbed} absorbed)` : ""}${src}${target.hp > 0 ? ` (${target.hp}/${target.maxHp} HP)` : ""}.`, "damage");
  if (target.hp <= 0 && hpBefore > 0 && target.wildShape) {
    // Wild Shape (PHB p.67): the form drops to 0, the druid reverts, and the excess damage carries over to the normal form, which is
    // knocked out only if that damage reduces it to 0. One concentration check covers the whole hit.
    const overflow = real - hpBefore;
    revertWildShape(s, target, `the ${target.wildShape.form.toLowerCase()} form drops to 0 HP`);
    const carried = overflow > 0 ? applyDamageInner(ctx, s, target, overflow, t, { ...opts, carried: true }) : 0;
    if (target.hp > 0 && target.concentration) concentrationCheck(ctx, s, target, dmg);
    return hpBefore + carried;
  }
  if (target.hp > 0) { if (target.concentration && !opts.carried) concentrationCheck(ctx, s, target, dmg); return real; }
  if (target.kind === "monster") { killCombatant(s, target, "is slain"); return real; }
  if (hpBefore > 0) {
    const overflow = real - hpBefore;
    if (overflow >= target.maxHp) { killCombatant(s, target, "is killed outright by massive damage"); return real; }
    if (shrugOffDeath(ctx, s, target)) return real;
    dropToZero(s, target);
    return real;
  }
  // Already down: each hit is a failed death save; massive damage kills.
  if (real >= target.maxHp) { killCombatant(s, target, "is killed outright by massive damage"); return real; }
  target.deathSaves.failure += opts.crit ? 2 : 1;
  target.stable = false;
  log(s, `${target.name} suffers a death save failure (${target.deathSaves.failure}/3).`, "death");
  if (target.deathSaves.failure >= 3) killCombatant(s, target, "dies");
  return real;
}

/** Relentless Rage (DC 10 Con save, +5 per use since the last rest) and Relentless Endurance: drop to 1 HP instead of 0. */
function shrugOffDeath(ctx: Ctx, s: CombatState, c: Combatant): boolean {
  if (c.effects.includes("relentless-rage") && isRaging(c)) {
    const used = c.uses["relentless-rage"] ?? 0;
    c.uses["relentless-rage"] = used + 1;
    if (rollSave(ctx, s, c, "con", 10 + 5 * used, { label: `${c.name} Relentless Rage (CON)` }).success) { c.hp = 1; log(s, `${c.name} refuses to fall (Relentless Rage)!`, "heal"); return true; }
  }
  if ((c.uses["feat:Relentless Endurance"] ?? 0) > 0) {
    c.uses["feat:Relentless Endurance"] = (c.uses["feat:Relentless Endurance"] as number) - 1;
    c.hp = 1;
    log(s, `${c.name} drops to 1 HP instead (Relentless Endurance)!`, "heal");
    return true;
  }
  // Subclass features that keep a creature up (Rage Beyond Death, Undying's Defy Death...).
  if (subShrugOff(ctx, s, c)) return true;
  // Gift of the Protectors (XGtE p.56): a name in the warlock's Book of Shadows drops to 1 HP instead, once per long rest. Checked
  // last so the creature's own once-per-rest features are used first.
  return optionShrugOff(s, c);
}

export const isRaging = (c: Combatant): boolean => c.effects.some((e) => e === "rage" || e.startsWith("rage:"));
export const addFlag = (c: Combatant, f: string): void => { if (!c.flags.includes(f)) c.flags.push(f); };

/** Ends a barbarian's rage. */
export function endRage(s: CombatState, c: Combatant, why: string): void {
  if (!isRaging(c)) return;
  c.effects = c.effects.filter((e) => !(e === "rage" || e.startsWith("rage:") || e.startsWith("rage-until:")));
  c.flags = c.flags.filter((f) => f !== "rage-kept");
  log(s, `${c.name}'s rage ends${why ? ` (${why})` : ""}.`, "condition");
  // What lasts until the rage ends (subclass/barbarian.ts).
  subRageEnd(s, c);
}

function dropToZero(s: CombatState, target: Combatant): void {
  endRage(s, target, "knocked out");
  endStarryForm(s, target, "knocked out");
  target.hp = 0;
  target.stable = false;
  target.deathSaves = { success: 0, failure: 0 };
  addCondition(target, { name: "unconscious" });
  addCondition(target, { name: "prone" });
  if (target.concentration) endConcentration(s, target);
  log(s, `${target.name} falls unconscious!`, "death");
}

export function killCombatant(s: CombatState, c: Combatant, verb: string): void {
  c.dead = true;
  c.hp = 0;
  if (c.concentration) endConcentration(s, c);
  log(s, `${c.name} ${verb}.`, "death");
}

/** AC bonus carried by an effect tag of the form "ac+2:shield-of-faith@caster" (0 for other tags). */
export function acEffectBonus(effect: string): number { return Number(/^ac([+-]\d+):/.exec(effect)?.[1] ?? 0); }

export function endConcentration(s: CombatState, c: Combatant, ended?: string): void {
  if (!c.concentration) return;
  log(s, ended ?? `${c.name} loses concentration on ${c.concentration.spell}.`, "spell");
  optionConcentrationEnd(c);
  c.effects = c.effects.filter((e) => !e.startsWith("rider:"));
  for (const id of c.concentration.lights ?? []) {
    const gone = s.env.lights.find((l) => l.id === id);
    if (gone && !gone.magicalDarkness) emitFx({ kind: "light", pos: { ...gone.pos }, lightKind: lightKindOf(gone), on: false });
    removeLight(s.env, id);
  }
  for (const id of c.concentration.targets) {
    const t = s.combatants.find((x) => x.id === id);
    if (t) {
      t.conditions = t.conditions.filter((x) => x.sourceId !== c.id);
      if (t.flags.includes("banished")) { t.flags = t.flags.filter((f) => f !== "banished"); if (!t.dead) log(s, `${t.name} reappears.`, "spell"); }
      for (const e of t.effects) if (e.endsWith(`@${c.id}`)) t.ac -= acEffectBonus(e);
      t.effects = t.effects.filter((e) => !e.endsWith(`@${c.id}`));
    }
  }
  delete c.concentration;
}

function concentrationCheck(ctx: Ctx, s: CombatState, c: Combatant, dmg: number): void {
  // Focused Conjuration (PHB p.116, subclass/wizard.ts) and Grasping Tentacles (TCE p.73, warlock.ts): damage cannot break the
  // holder's concentration right now. The hook logs why.
  if (subKeepConcentration(ctx, s, c, dmg)) return;
  const dc = Math.max(10, Math.floor(dmg / 2));
  // Starry Form, Dragon (TCE p.39): a d20 of 9 or lower on this save counts as 10.
  const dragon = c.effects.includes("starry:dragon") && !isIncapacitated(c);
  // Eldritch Mind (Tasha's p.71): advantage on Constitution saves to keep concentrating.
  const mind = c.effects.includes("inv:eldritch-mind") ? { advantage: true } : {};
  const r = rollSave(ctx, s, c, "con", dc, dragon ? { minD20: 10, label: `${c.name} CON save (concentration, Dragon)`, against: ["concentration"], ...mind } : { against: ["concentration"], ...mind });
  if (!r.success) endConcentration(s, c);
}

// ---------------------------------------------------------------- conditions

export function addCondition(c: Combatant, cond: ActiveCondition): boolean {
  if (c.conditionImmune.some((e) => e.includes(cond.name))) return false;
  if (c.conditions.some((x) => x.name === cond.name && x.sourceId === cond.sourceId)) return true;
  c.conditions.push(cond);
  formsOnCondition(c, cond.name);
  return true;
}
export function removeCondition(c: Combatant, name: ConditionName): void { c.conditions = c.conditions.filter((x) => x.name !== name); }

// ---------------------------------------------------------------- saves

export interface SaveResult { success: boolean; total: number; natural: number }

export interface SaveOptions {
  /** The effect is magical (Magic Resistance applies). */
  magic?: boolean;
  advantage?: boolean;
  disadvantage?: boolean;
  /** Origin of an area effect; DEX saves gain the target's cover bonus against it. */
  coverFrom?: Pos;
  label?: string;
  /** Conditions or damage the save is against ("frightened", "charmed", "poison"): Brave, Fey Ancestry and Dwarven Resilience grant advantage. */
  against?: readonly string[];
  /** A d20 below this counts as this (Starry Form's Dragon: 10 on concentration saves). */
  minD20?: number;
}

/** Bardic Inspiration die the creature holds ("inspired:d8@p2"), if any. */
const inspirationDie = (c: Combatant): string | undefined => c.effects.find((e) => e.startsWith("inspired:"));

/** Spends a held Bardic Inspiration die when adding it turns a failure into a success. Returns the amount added (0 if not used).
 * Bard subclasses hear of the roll (subInspirationUsed: Mote of Potential, Unfailing Inspiration...) and may let the creature keep it. */
function useInspiration(ctx: Ctx, s: CombatState, c: Combatant, shortBy: number, use: "attack" | "save", target?: Combatant): number {
  const tag = inspirationDie(c);
  if (!tag || shortBy <= 0) return 0;
  const die = (/^inspired:(d\d+)/.exec(tag)?.[1] ?? "d6");
  if (shortBy > parseDice(`1${die}`).sides) return 0;
  c.effects = c.effects.filter((e) => e !== tag);
  const r = roll(`1${die}`, ctx.rng);
  log(s, `${c.name} uses Bardic Inspiration (+${r.total}).`, "info", [{ kind: "check", label: "Bardic Inspiration", sides: parseDice(`1${die}`).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  const giver = /@(.+)$/.exec(tag)?.[1] ?? "";
  if (subInspirationUsed(ctx, s, c, { die, giver, rolled: r.total, success: r.total >= shortBy, roll: use, ...(target ? { target } : {}) }) && !c.effects.includes(tag)) c.effects.push(tag);
  return r.total;
}

/** Aura of Protection: the best Charisma bonus from a conscious paladin on the creature's side within aura range (self included). */
function auraBonus(s: CombatState, c: Combatant): number {
  let best = 0;
  for (const p of s.combatants) {
    if (p.side !== c.side || !conscious(p) || isIncapacitated(p)) continue;
    const tag = p.effects.find((e) => e.startsWith("aura-protection:"));
    if (!tag) continue;
    const [, bonus, range] = tag.split(":");
    if (distance(p.pos, c.pos) <= Number(range)) best = Math.max(best, Number(bonus));
  }
  return best;
}

/**
 * Saving throw. Auto-fails STR/DEX when paralyzed/stunned/unconscious/petrified; honours Magic Resistance, Bless, cover, Legendary
 * Resistance, Rage (Strength), Danger Sense (Dexterity), Aura of Protection, Brave / Fey Ancestry / Dwarven Resilience, Lucky,
 * Bardic Inspiration and Indomitable.
 */
export function rollSave(ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, dc: number, opts: SaveOptions = {}): SaveResult {
  const label = opts.label ?? `${c.name} ${ability.toUpperCase()} save`;
  if ((ability === "str" || ability === "dex") && ["paralyzed", "stunned", "unconscious", "petrified"].some((n) => hasCondition(c, n as ConditionName))) {
    log(s, `${c.name} automatically fails the ${ability.toUpperCase()} save.`, "condition");
    return { success: false, total: 0, natural: 0 };
  }
  // Subclass reactions just before the roll that make the save succeed (Monster Slayer's Slayer's Counter, ranger.ts).
  {
    const pre = { dc, magic: opts.magic, against: (opts.against ?? []).map((x) => x.toLowerCase()), label };
    if (subBeforeSave(ctx, s, c, ability, pre)) {
      log(s, `${label}: succeeds automatically.`, "info");
      subAfterSave(ctx, s, c, ability, { ...pre, success: true, total: dc });
      return { success: true, total: dc, natural: 0 };
    }
  }
  let adv = Boolean(opts.advantage);
  if (opts.magic && c.kind === "monster" && ctx.data.monsters.find(c.ref)?.traits.some((t) => /magic resistance/i.test(t.name))) adv = true;
  if (ability === "str" && isRaging(c)) adv = true;
  if (ability === "dex" && c.effects.includes("danger-sense") && !["blinded", "deafened"].some((n) => hasCondition(c, n as ConditionName)) && !isIncapacitated(c)) adv = true;
  const vs = (opts.against ?? []).map((x) => x.toLowerCase());
  if (vs.includes("frightened") && c.effects.includes("brave")) adv = true;
  if (vs.includes("charmed") && c.effects.includes("fey-ancestry")) adv = true;
  if (vs.includes("poison") || vs.includes("poisoned")) { if (c.effects.includes("poison-resilience")) adv = true; }
  // Countercharm (PHB p.54): a performing bard's allies within 30 ft have advantage against being charmed or frightened.
  if (featureSaveAdvantage(s, c, vs)) adv = true;
  const info = { dc, magic: opts.magic, against: vs, label, coverFrom: opts.coverFrom };
  if (subSaveAdvantage(s, c, ability, info)) adv = true;
  const disadv = Boolean(opts.disadvantage) || subSaveDisadvantage(s, c, ability, info);
  const mode = adv && !disadv ? "advantage" : disadv && !adv ? "disadvantage" : "normal";
  // Sorcerer (subclass/sorcerer.ts): Trance of Order (TCE p.69) counts a d20 of 9 or lower on the sorcerer's saves as 10.
  const minD20 = Math.max(opts.minD20 ?? 0, subSaveMinD20(s, c, ability, info));
  const once = (): { d: ReturnType<typeof rollD20>; lucky: boolean } => {
    let d = rollD20(ctx.rng, mode);
    let lucky = false;
    if (d.kept === 1 && c.effects.includes("lucky")) { const re = rollD20(ctx.rng); d = { kept: re.kept, dice: [...d.dice, ...re.dice] }; lucky = true; }
    if (minD20 > 0 && d.kept < minD20) d = { ...d, kept: minD20 };
    return { d, lucky };
  };
  const bless = c.effects.some((e) => e.startsWith("bless")) ? roll("1d4", ctx.rng).total : 0;
  const cover = ability === "dex" && opts.coverFrom ? COVER_AC[coverFor(s, opts.coverFrom, c)] : 0;
  const aura = auraBonus(s, c);
  const subMod = subSaveMod(ctx, s, c, ability, info);
  const mod = c.saves[ability] + bless + cover + aura + subMod;
  // Portent (PHB p.116): a d20 foretold before the roll replaces it (subclass/wizard.ts).
  const preset = subPresetD20(ctx, s, c, { kind: "save", ability, dc, mod, info });
  const presetKept = preset === undefined ? 0 : Math.max(preset, minD20);
  let { d, lucky } = preset !== undefined ? { d: { kept: presetKept, dice: [preset] as readonly number[] }, lucky: false } : once();
  let total = d.kept + mod;
  let success = d.kept !== 1 && total >= dc;
  const notes: string[] = [];
  if (preset !== undefined) notes.push(`foretold d20 ${preset}`);
  if (lucky) notes.push("Lucky reroll");
  if (aura) notes.push(`aura +${aura}`);
  if (cover) notes.push(`cover +${cover}`);
  if (subMod) notes.push(`${subMod > 0 ? "+" : ""}${subMod}`);
  if (!success && d.kept !== 1) { const add = useInspiration(ctx, s, c, dc - total, "save"); if (add) { total += add; success = total >= dc; notes.push(`inspired +${add}`); } }
  // Protection of the Talisman (XGtE p.57) and Flash of Genius (TCE p.13): a bonus added to a failed save.
  if (!success && d.kept !== 1) { const add = featureSaveBonus(ctx, s, c, dc - total); if (add) { total += add; success = total >= dc; notes.push(`+${add}`); } }
  // Subclass help with a failed save: a bonus (Emboldening Bond) or one reroll (Fanatical Focus).
  if (!success && d.kept !== 1) {
    const f = subSaveFail(ctx, s, c, ability, { ...info, total });
    if (f?.reroll) { ({ d } = once()); total = d.kept + mod; success = d.kept !== 1 && total >= dc; notes.push(f.note ?? "reroll"); }
    else if (f?.add) { total += f.add; success = total >= dc; notes.push(f.note ?? `+${f.add}`); }
  }
  // Diamond Soul (PHB p.79): 1 ki to reroll a failed save.
  if (!success && featureSaveReroll(s, c, label, total, dc)) {
    ({ d } = once());
    total = d.kept + mod;
    success = d.kept !== 1 && total >= dc;
    notes.push("Diamond Soul reroll");
  }
  if (!success && (c.uses["feat:Indomitable"] ?? 0) > 0) {
    c.uses["feat:Indomitable"] = (c.uses["feat:Indomitable"] as number) - 1;
    log(s, `${label}: ${total} vs DC ${dc} — failure. ${c.name} is Indomitable and rerolls.`, "info", [d20Event("save", label, d, mod, { against: { label: "DC", value: dc }, outcome: "failure" })]);
    ({ d } = once());
    total = d.kept + mod;
    success = d.kept !== 1 && total >= dc;
  }
  const ev = d20Event("save", label, d, mod, { against: { label: "DC", value: dc }, outcome: success ? "success" : "failure" });
  let text = `${label}: ${total} vs DC ${dc} — ${success ? "success" : "failure"}${notes.length ? ` (${notes.join(", ")})` : ""}.`;
  if (!success && (c.uses["legendaryResistance"] ?? 0) > 0) {
    c.uses["legendaryResistance"] = (c.uses["legendaryResistance"] as number) - 1;
    success = true;
    text += ` ${c.name} uses Legendary Resistance and succeeds.`;
  }
  log(s, text, "info", [ev]);
  // Subclass reactions to a save's outcome (Fey Wanderer's Beguiling Twist, ranger.ts).
  subAfterSave(ctx, s, c, ability, { ...info, success, total });
  return { success, total, natural: d.kept };
}

/**
 * Damage a creature takes from an effect that deals `full` damage, with `halfOnSave` for a successful save. Evasion (Dexterity
 * saves only): nothing on a success, half on a failure.
 */
export function saveDamage(c: Combatant, ability: Ability, success: boolean, full: number, halfOnSave: boolean): number {
  if (ability === "dex" && halfOnSave && c.effects.includes("evasion") && !isIncapacitated(c)) return success ? 0 : Math.floor(full / 2);
  return success ? (halfOnSave ? Math.floor(full / 2) : 0) : full;
}

// ---------------------------------------------------------------- attacks

export interface AttackContext { advantage: boolean; disadvantage: boolean; autoCrit: boolean; cover: CoverLevel; reasons: string[] }

/**
 * Advantage/disadvantage, cover and auto-crit for an attack, from conditions, who can see whom (light, darkness, obscurement, hiding),
 * range (long range, enemy within 5 ft of a ranged attack), reckless/dodge/help, and weather (wind/storms hamper ranged weapons).
 */
export function attackModifiers(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): AttackContext {
  let adv = false, dis = false, autoCrit = false;
  const reasons: string[] = [];
  const A = (why: string): void => { adv = true; reasons.push(`+${why}`); };
  const D = (why: string): void => { dis = true; reasons.push(`-${why}`); };
  const dist = distance(attacker.pos, target.pos);
  const meleeNow = opt.melee && dist <= opt.reach;
  featureAuras(s);
  for (const n of ["blinded", "poisoned", "frightened", "prone", "restrained"] as const) if (hasCondition(attacker, n)) D(n);
  if (attacker.exhaustion >= 3) D("exhausted");
  for (const n of ["blinded", "restrained", "stunned", "paralyzed", "unconscious", "petrified"] as const) if (hasCondition(target, n)) A(`target ${n}`);
  if (hasCondition(target, "prone")) { if (dist <= 5) A("target prone"); else D("target prone at range"); }
  if (target.turn.dodging && canSee(s, target, attacker) && !isIncapacitated(target)) D("target dodging");
  if (attacker.effects.includes("reckless") && opt.melee && opt.ability === "str") A("reckless");
  if (target.effects.includes("reckless")) A("target reckless");
  if (attacker.effects.includes("staggered")) D("staggered");
  if (opt.weapon && attacker.effects.some((e) => e.toLowerCase().startsWith("rider:zephyr strike:"))) A("zephyr strike");
  if (target.effects.some((e) => e.startsWith("faerie-fire"))) A("target outlined by faerie fire");
  if (attacker.turn.helpedBy) A("helped");
  // Distracting Strike, Goading Attack, Feinting Attack (classCombat.ts).
  const om = optionAttackMods(s, attacker, target);
  for (const r of om.adv) A(r);
  for (const r of om.dis) D(r);
  // Subclass auras and marks (Totemic Attunement, Ancestral Protectors, Vow of Enmity...).
  const sm = subAttackMods(s, attacker, target, opt);
  for (const r of sm.adv) A(r);
  for (const r of sm.dis) D(r);
  if (["paralyzed", "unconscious"].some((n) => hasCondition(target, n as ConditionName)) && dist <= 5) autoCrit = true;
  // Vision: an attacker who cannot see the target guesses (disadvantage); a target who cannot see the attacker is vulnerable (advantage).
  const aSees = canSee(s, attacker, target);
  const tSees = canSee(s, target, attacker);
  // Feral Senses (PHB p.92): not seeing the target imposes no disadvantage.
  if (!aSees && !(attacker.effects.includes("feral-senses") && !hasCondition(attacker, "blinded"))) D("cannot see target");
  if (!tSees) A("unseen by target");
  if (!meleeNow) {
    if (enemiesOf(s, attacker).some((e) => conscious(e) && !isIncapacitated(e) && distance(attacker.pos, e.pos) <= 5)) D("hostile within 5 ft");
    if (dist > opt.rangeNormal) D("long range");
    if (opt.ranged && !opt.magical && weatherHindersRanged(s.env.weather)) D(`${s.env.weather} hampers ranged attacks`);
  }
  const cover = coverFor(s, attacker.pos, target);
  // Elusive (PHB p.96): no attack roll has advantage against the rogue while it is not incapacitated.
  if (adv && target.effects.includes("elusive") && !isIncapacitated(target)) { adv = false; reasons.push("~elusive: no advantage"); }
  if (adv && dis) { adv = false; dis = false; }
  return { advantage: adv, disadvantage: dis, autoCrit, cover, reasons };
}

export interface AttackResult { hit: boolean; crit: boolean; roll: number; total: number; damage: number }

/** Why `attacker` cannot attack `target` with `opt` right now, or null if it can: out of range/reach or total cover. */
export function attackBlockedReason(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): string | null {
  const dist = distance(attacker.pos, target.pos);
  const inMelee = opt.melee && dist <= opt.reach;
  const inRange = opt.ranged && dist <= opt.rangeLong;
  if (!inMelee && !inRange) return `${target.name} is out of range of ${opt.name} (${dist} ft)`;
  if (coverFor(s, attacker.pos, target) === "total") return `${target.name} has total cover`;
  return null;
}

const rageBonus = (c: Combatant): number => Number(/^rage:(\d+)/.exec(c.effects.find((e) => e.startsWith("rage:")) ?? "")?.[1] ?? 2);

export interface DamageOptions {
  /** Add the attacker's Rage damage bonus to the first part (Strength melee weapon attack while raging). */
  rage?: boolean;
  /** Great Weapon Fighting: reroll each 1 or 2 once. */
  rerollLow?: boolean;
  /** Extra weapon dice on a critical hit (Brutal Critical, Savage Attacks), added to the first part. */
  extraDice?: number;
  /** Halve the damage (Uncanny Dodge). */
  halve?: boolean;
  /** Flat reduction of the total (Deflect Missiles). */
  reduce?: number;
  /** Rerolls some of the dice just rolled for part `i` (Empowered Spell); returns the dice to keep. */
  rerollDice?: (rolls: number[], sides: number, i: number) => number[];
}

/** Rolls `expr` die by die, rerolling 1s and 2s once when asked, adding `extraDice` more dice of the same size. */
function rollDamageExpr(rng: Rng, expr: string, rerollLow: boolean, extraDice: number): { rolls: number[]; modifier: number; total: number; sides: number } {
  const p = parseDice(expr);
  const rolls: number[] = [];
  const n = p.sides === 0 ? 0 : p.count + extraDice;
  for (let i = 0; i < n; i++) {
    let v = rng.int(1, p.sides);
    if (rerollLow && v <= 2) v = rng.int(1, p.sides);
    rolls.push(v);
  }
  return { rolls, modifier: p.modifier, total: rolls.reduce((a, b) => a + b, 0) + p.modifier, sides: p.sides };
}

/** Rolls the damage of `parts` (doubling dice on crit) and applies each part. Returns total HP removed. */
export function rollAndApplyDamage(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, parts: readonly DamagePart[], crit: boolean, magical: boolean, source: string, o: DamageOptions = {}): number {
  let sum = 0;
  let reduceLeft = o.reduce ?? 0;
  parts.forEach((p, i) => {
    const expr = crit ? critDice(p.dice) : p.dice;
    const r = rollDamageExpr(ctx.rng, expr, Boolean(o.rerollLow), i === 0 && crit ? (o.extraDice ?? 0) : 0);
    if (o.rerollDice && r.sides > 0) { r.rolls = o.rerollDice(r.rolls, r.sides, i); r.total = r.rolls.reduce((a, b) => a + b, 0) + r.modifier; }
    const rage = i === 0 && o.rage ? rageBonus(attacker) : 0;
    let amount = Math.max(0, r.total + rage);
    const notes: string[] = [];
    if (o.halve) { amount = Math.floor(amount / 2); notes.push("halved"); }
    if (reduceLeft > 0) { const cut = Math.min(amount, reduceLeft); amount -= cut; reduceLeft -= cut; notes.push(`-${cut} deflected`); }
    const ev: RollEvent = { kind: "damage", label: `${source} ${p.type} damage`, sides: r.sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier + rage, total: r.total + rage, outcome: crit ? "crit" : "info" };
    log(s, `${attacker.name}'s ${source} deals ${amount} ${p.type}${crit ? " (crit)" : ""}${rage ? " (rage)" : ""}${notes.length ? ` (${notes.join(", ")})` : ""}.`, "damage", r.sides > 0 ? [ev] : undefined);
    if (amount > 0) sum += applyDamage(ctx, s, target, amount, p.type, { crit, magical, source, by: attacker });
  });
  return sum;
}

/**
 * Executes one attack roll + damage. Pre: attack legal per attackBlockedReason (throws otherwise).
 * Nat 1 always misses; nat 20 always hits and crits. Cover raises AC; attacking from hiding grants advantage and reveals the attacker.
 */
export function resolveAttack(ctx: Ctx, s: CombatState, attacker: Combatant, aimed: Combatant, opt: AttackOption): AttackResult {
  // Instinctive Charm (PHB p.118, subclass/wizard.ts) and Misdirection (SCAG p.136, subclass/rogue.ts) may divert a legal attack to
  // another creature.
  const target = opt.kind === "attack" && attackBlockedReason(s, attacker, aimed, opt) === null ? subRedirectAttack(ctx, s, attacker, aimed, opt) : aimed;
  const result = resolveAttackRoll(ctx, s, attacker, target, opt);
  const down = target.dead || (target.kind === "monster" && target.hp <= 0);
  emitFx({
    kind: "ability", name: opt.name, source: "weapon", category: "strike", from: { ...attacker.pos }, to: { ...target.pos }, cells: [],
    impacts: [{ pos: { ...target.pos }, outcome: !result.hit ? "miss" : down ? "killed" : "hit" }],
    damageType: (opt.damage[0]?.type ?? "").toLowerCase(), seed: hashSeed(`${opt.name}|${s.round}|${attacker.id}|${target.id}`),
  });
  return result;
}

function resolveAttackRoll(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): AttackResult {
  if (opt.kind !== "attack") throw new Error(`${opt.name} is not a single attack`);
  const blocked = attackBlockedReason(s, attacker, target, opt);
  if (blocked) throw new Error(blocked);
  // Subclass effects that make the attack miss before any roll (Nature's Sanctuary, subclass/druid.ts).
  if (subAutoMiss(ctx, s, attacker, target, opt)) {
    breakShadows(s, attacker, "attacks");
    delete attacker.turn.helpedBy;
    delete attacker.hiddenStealth;
    if (isRaging(attacker) && target.side !== attacker.side) addFlag(attacker, "rage-kept");
    log(s, `${attacker.name} attacks ${target.name} with ${opt.name} — it automatically misses.`, "miss");
    optionAfterMiss(ctx, s, attacker, target, opt);
    subOnMiss(ctx, s, attacker, target, opt);
    return { hit: false, crit: false, roll: 0, total: 0, damage: 0 };
  }
  // Subclass effects that stop an attack before it is rolled (Unbreakable Majesty): the attack is wasted.
  const wasted = subAttackWasted(ctx, s, attacker, target, opt);
  if (wasted) { log(s, `${attacker.name}'s attack on ${target.name} is wasted (${wasted}).`, "miss"); return { hit: false, crit: false, roll: 0, total: 0, damage: 0 }; }
  const m = attackModifiers(s, attacker, target, opt);
  // Protection fighting style: an ally with a shield next to the target spends its reaction to impose disadvantage.
  const protector = s.combatants.find((p) => p.side === target.side && p.id !== target.id && p.effects.includes("style:protection") && p.effects.includes("shield")
    && p.turn.reaction && conscious(p) && !isIncapacitated(p) && distance(p.pos, target.pos) <= 5 && canSee(s, p, attacker));
  if (protector && !m.disadvantage) {
    protector.turn.reaction = false;
    m.disadvantage = true;
    m.reasons.push(`-${protector.name} protects`);
    if (m.advantage) { m.advantage = false; m.disadvantage = false; }
  }
  // Subclass reactions before the roll (Warding Flare).
  subBeforeRoll(ctx, s, attacker, target, opt, m);
  const mode = m.advantage && !m.disadvantage ? "advantage" : m.disadvantage && !m.advantage ? "disadvantage" : "normal";
  // Portent and Illusory Self (PHB p.116, p.118): a d20 set before the roll (subclass/wizard.ts).
  const preset = subPresetD20(ctx, s, attacker, { kind: "attack", target, opt, mod: opt.toHit });
  let d: { kept: number; dice: readonly number[] } = preset !== undefined ? { kept: preset, dice: [preset] } : rollD20(ctx.rng, mode);
  if (preset === undefined && d.kept === 1 && attacker.effects.includes("lucky")) { const re = rollD20(ctx.rng); d = { kept: re.kept, dice: [...d.dice, ...re.dice] }; m.reasons.push("+Lucky reroll"); }
  // Added for the Sorcerer: a d20 of 9 or lower counts as a 10 (Trance of Order).
  { const minA = subAttackMinD20(s, attacker, target, opt); if (minA > 0 && d.kept < minA) d = { ...d, kept: minA }; }
  const bless = attacker.effects.some((e) => e.startsWith("bless")) ? roll("1d4", ctx.rng).total : 0;
  // Subclass bonuses decided before the roll (Sacred Weapon, Emboldening Bond...).
  const subHit = subToHit(ctx, s, attacker, target, opt);
  let mod = opt.toHit + bless + subHit;
  let total = d.kept + mod;
  const ac = target.ac + COVER_AC[m.cover];
  // Improved Critical (crit:N tags) for weapon attacks; Hexblade's Curse (subclass critRange) for any attack against the cursed creature.
  const critMin = Math.min(opt.weapon ? Number(/^crit:(\d+)/.exec(attacker.effects.find((e) => e.startsWith("crit:")) ?? "")?.[1] ?? 20) : 20, subCritRange(s, attacker, target, opt));
  let hit = d.kept >= critMin || (d.kept !== 1 && total >= ac);
  // Subclass reactions once the d20 is known (Guided Strike, Cutting Words, Sentinel at Death's Door).
  let critCancelled = false;
  {
    const rc = subAfterRoll(ctx, s, attacker, target, opt, { d20: d.kept, total, ac, hit, crit: d.kept >= critMin });
    // Runic Shield (Fighter): the attacker rerolls the d20 and uses the new roll.
    if (rc.d20 !== undefined) { d = { kept: rc.d20, dice: [...d.dice, rc.d20] }; total = d.kept + mod; hit = d.kept >= critMin || (d.kept !== 1 && total >= ac); m.reasons.push("~d20 rerolled"); }
    if (rc.add) { mod += rc.add; total += rc.add; hit = d.kept >= critMin || (d.kept !== 1 && total >= ac); }
    if (rc.cancelCrit) critCancelled = true;
  }
  if (!hit && d.kept !== 1) { const add = useInspiration(ctx, s, attacker, ac - total, "attack", target); if (add) { mod += add; total += add; hit = total >= ac; } }
  if (!hit && d.kept !== 1) { const add = optionPrecision(ctx, s, attacker, target, opt, ac - total); if (add) { mod += add; total += add; hit = total >= ac; m.reasons.push(`+Precision Attack ${add}`); } }
  // Stroke of Luck (PHB p.96): a miss becomes a hit, once per short rest.
  if (!hit && strokeOfLuck(s, attacker, target)) { hit = true; m.reasons.push("+Stroke of Luck"); }
  breakShadows(s, attacker, "attacks");
  const crit = !critCancelled && (d.kept >= critMin || (hit && m.autoCrit));
  delete attacker.turn.helpedBy;
  const wasHidden = attacker.hiddenStealth !== undefined;
  delete attacker.hiddenStealth;
  if (isRaging(attacker) && target.side !== attacker.side) addFlag(attacker, "rage-kept");
  const outcome: RollEvent["outcome"] = crit ? "crit" : d.kept === 1 ? "fumble" : hit ? "hit" : "miss";
  const ev = d20Event("attack", `${attacker.name} → ${target.name} (${opt.name})`, d, mod, { against: { label: "AC", value: ac }, outcome });
  const notes = [m.cover !== "none" ? `${m.cover} cover +${COVER_AC[m.cover]} AC` : "", wasHidden ? "from hiding" : "", ...m.reasons].filter(Boolean).join(", ");
  const head = `${attacker.name} attacks ${target.name} with ${opt.name}${mode === "advantage" ? " (adv)" : mode === "disadvantage" ? " (dis)" : ""}: ${total} vs AC ${ac}`;
  const reachNow = Boolean(opt.melee && distance(attacker.pos, target.pos) <= opt.reach);
  const rider = armedRider(attacker, opt, reachNow);
  if (rider && (rider.spec.effect === "lightning" || rider.spec.effect === "zephyr")) {
    // These fire on the attack itself, hit or miss.
    attacker.effects = attacker.effects.filter((e) => e !== rider.tag);
    if (rider.spec.effect === "zephyr") { attacker.turn.movement += 30; log(s, `${attacker.name} moves like the wind (+30 ft this turn).`, "spell"); }
  }
  if (!hit) {
    log(s, `${head} — miss.${notes ? ` [${notes}]` : ""}`, "miss", [ev]);
    const dmg = rider?.spec.effect === "lightning" ? lightningArrow(ctx, s, attacker, target, rider, false, false) : 0;
    optionAfterMiss(ctx, s, attacker, target, opt);
    subOnMiss(ctx, s, attacker, target, opt);
    return { hit, crit: false, roll: d.kept, total, damage: dmg };
  }
  log(s, `${head} — ${crit ? "CRITICAL HIT" : "hit"}.${notes ? ` [${notes}]` : ""}`, "hit", [ev]);
  // Defensive reactions of the target: Uncanny Dodge halves an attack's damage; Deflect Missiles cuts a ranged weapon attack's damage.
  const canReact = target.turn.reaction && conscious(target) && !isIncapacitated(target) && !target.effects.includes("staggered");
  let halve = false;
  let reduce = 0;
  const missile = opt.ranged && !opt.melee && opt.damage.some((p) => ["piercing", "bludgeoning", "slashing"].includes(p.type));
  if (canReact && missile && target.effects.includes("deflect-missiles")) {
    target.turn.reaction = false;
    const r = roll("1d10", ctx.rng);
    reduce = r.total + abilityMod(target.abilities.dex) + target.level;
    log(s, `${target.name} deflects the missile (−${reduce}).`, "info", [{ kind: "check", label: "Deflect Missiles", sides: 10, dice: [...r.rolls], kept: [...r.rolls], modifier: reduce - r.total, total: reduce, outcome: "info" }]);
  } else if (canReact && target.effects.includes("uncanny-dodge") && canSee(s, target, attacker)) {
    target.turn.reaction = false;
    halve = true;
    log(s, `${target.name} uses Uncanny Dodge.`, "info");
  } else if (canReact) reduce += optionDefend(ctx, s, target, attacker, opt);
  // Subclass defenses against a hit (the target's own or an ally's reaction).
  { const sd = subDefend(ctx, s, attacker, target, opt); reduce += sd.reduce; if (sd.halve) halve = true; }
  const meleeWeapon = Boolean(opt.weapon && reachNow);
  if (rider?.spec.effect === "lightning") return { hit, crit, roll: d.kept, total, damage: lightningArrow(ctx, s, attacker, target, rider, true, crit) };
  const weaponDie = parseDice(opt.damage[0]?.dice ?? "1").sides;
  const brutal = meleeWeapon && weaponDie > 0 ? Number(/^brutal:(\d+)/.exec(attacker.effects.find((e) => e.startsWith("brutal:")) ?? "")?.[1] ?? 0) + (attacker.effects.includes("savage-attacks") ? 1 : 0) : 0;
  // Subclass change of the hit's damage type (Horizon Walker's Planar Warrior: force, ranger.ts).
  const dmgOpt = subAttackDamage(s, attacker, target, opt);
  let damage = rollAndApplyDamage(ctx, s, attacker, target, dmgOpt.damage, crit, opt.magical, opt.name, {
    rage: isRaging(attacker) && meleeWeapon && opt.ability === "str", rerollLow: opt.rerollLow, extraDice: brutal, halve, reduce,
  });
  damage += sneakAttack(ctx, s, attacker, target, opt, mode, crit, halve);
  if (meleeWeapon && !target.dead) damage += smite(ctx, s, attacker, target, crit, halve);
  // Symbiotic Entity (TCE p.37; poison in GGR p.27): melee weapon attacks deal an extra 1d6 on a hit.
  const spores = symbioticType(attacker);
  if (spores && meleeWeapon && !target.dead) damage += rollAndApplyDamage(ctx, s, attacker, target, [{ dice: "1d6", type: spores }], crit, true, "Symbiotic Entity", { halve });
  if (meleeWeapon && !target.dead && target.hp > 0) stunningStrike(ctx, s, attacker, target);
  if (rider && alive(target)) damage += fireRider(ctx, s, attacker, target, rider, crit);
  // Hex and Hunter's Mark (PHB p.251): 1d6 more on each hit against the cursed creature.
  if (!target.dead) damage += optionCurseDamage(ctx, s, attacker, target, dmgOpt, crit, halve);
  if (!target.dead) damage += optionOnHit(ctx, s, attacker, target, opt, crit, total);
  // Subclass on-hit damage and riders (Divine Strike, Divine Fury, Psychic Blades...).
  if (!target.dead) damage += subOnHit(ctx, s, attacker, target, opt, { crit, total, meleeWeapon, halve });
  if (opt.extra && !target.dead) applyExtra(ctx, s, attacker, target, opt);
  // Rebuke of the Talisman (XGtE p.57): the hit warlock lashes back with its reaction.
  optionWhenHit(ctx, s, target, attacker);
  subWhenHit(ctx, s, attacker, target, opt, { crit, total, meleeWeapon, halve, damage });
  return { hit, crit, roll: d.kept, total, damage };
}

// ---------------------------------------------------------------- weapon riders (smite spells and kin)

interface ArmedRider { tag: string; spell: string; slot: number; dc: number; level: number; spec: RiderSpec }

/** The rider spell `attacker` has armed that this weapon attack sets off, if any. */
function armedRider(attacker: Combatant, opt: AttackOption, reachNow: boolean): ArmedRider | null {
  if (!opt.weapon) return null;
  for (const tag of attacker.effects) {
    const r = parseRiderTag(tag);
    const spec = r && riderSpec(r.spell);
    if (!r || !spec) continue;
    const fits = spec.weapon === "any" || (spec.weapon === "melee" ? reachNow : opt.ranged && !reachNow);
    if (!fits) continue;
    const level = { "searing smite": 1, "thunderous smite": 1, "wrathful smite": 1, "branding smite": 2, "blinding smite": 3, "staggering smite": 4, "banishing smite": 5, "ensnaring strike": 1, "hail of thorns": 1, "lightning arrow": 3, "zephyr strike": 1 }[r.spell.toLowerCase()] ?? 1;
    return { tag, spell: r.spell, slot: r.slot, dc: r.dc, level, spec };
  }
  return null;
}

/** The rider spell is spent: either it keeps its lingering effect (and concentration) or it ends now. */
function finishRider(s: CombatState, attacker: Combatant, r: ArmedRider, linger: boolean): void {
  attacker.effects = attacker.effects.filter((e) => e !== r.tag);
  if (!linger && attacker.concentration?.spell === r.spell) endConcentration(s, attacker, `${attacker.name}'s ${r.spell} is spent.`);
}

function riderDamage(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, r: ArmedRider, dice: string, crit: boolean): number {
  return rollAndApplyDamage(ctx, s, attacker, target, [{ dice, type: r.spec.type ?? "force" }], crit, true, r.spell);
}

/** Moves `t` up to `feet` straight away from `from`, stopping at walls, other creatures and the map's edge. */
export function pushAway(s: CombatState, from: Pos, t: Combatant, feet: number): number {
  const dx = Math.sign(t.pos.x - from.x), dy = Math.sign(t.pos.y - from.y);
  if (dx === 0 && dy === 0) return 0;
  let moved = 0;
  for (let i = 0; i < Math.floor(feet / 5); i++) {
    const next = { x: t.pos.x + dx, y: t.pos.y + dy };
    if (next.x < 0 || next.y < 0 || next.x >= s.env.width || next.y >= s.env.height || !propsAt(s.env, next).passable || s.combatants.some((o) => o.id !== t.id && alive(o) && samePos(o.pos, next))) break;
    t.pos = next;
    moved += 5;
  }
  return moved;
}

/** Applies an armed rider after a weapon hit. Returns the extra damage dealt. */
function fireRider(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, r: ArmedRider, crit: boolean): number {
  const spec = r.spec;
  const big = ["large", "huge", "gargantuan"].includes(t.size);
  let dmg = 0;
  const dice = scaleRiderDice(spec.dice ?? "0d6", spec.perSlot, r.level, r.slot, spec.maxDice);
  const saveVs = (ability: Ability, against: string[], advantage = false): boolean =>
    rollSave(ctx, s, t, ability, r.dc, { magic: true, label: `${t.name} ${ability.toUpperCase()} save vs ${r.spell}`, against, advantage }).success;
  if (!["vines", "burst"].includes(spec.effect)) dmg += riderDamage(ctx, s, a, t, r, dice, crit);
  if (!alive(t)) { finishRider(s, a, r, false); return dmg; }
  const track = (): void => { if (a.concentration && !a.concentration.targets.includes(t.id)) a.concentration.targets.push(t.id); };
  switch (spec.effect) {
    case "burning":
      t.effects.push(`burning:${r.dc}@${a.id}`); track();
      log(s, `${t.name} bursts into flame.`, "spell");
      finishRider(s, a, r, true); break;
    case "push-prone": {
      if (!saveVs("str", ["prone"])) {
        const ft = pushAway(s, a.pos, t, 10);
        addCondition(t, { name: "prone" });
        log(s, `Thunder hurls ${t.name}${ft ? ` ${ft} ft` : ""} and knocks it prone.`, "condition");
      }
      finishRider(s, a, r, false); break;
    }
    case "frightened":
    case "blinded": {
      const cond = spec.effect;
      if (!saveVs(spec.save as Ability, [cond])) {
        // Wrathful Smite's "action to steel its resolve" is played as a Wisdom save at the end of each of its turns.
        if (addCondition(t, { name: cond, sourceId: a.id, saveEnd: { ability: spec.save as Ability, dc: r.dc } })) { log(s, `${t.name} is ${cond}.`, "condition"); track(); }
        finishRider(s, a, r, true);
      } else finishRider(s, a, r, false);
      break;
    }
    case "staggered":
      if (!saveVs("wis", [])) { if (!t.effects.includes("staggered")) t.effects.push("staggered"); t.turn.reaction = false; log(s, `${t.name} reels: disadvantage on attacks and no reactions until the end of its next turn.`, "condition"); }
      finishRider(s, a, r, false); break;
    case "visible":
      if (hasCondition(t, "invisible")) { removeCondition(t, "invisible"); log(s, `${t.name} is outlined in astral light.`, "spell"); }
      t.effects.push(`branded@${a.id}`); track();
      finishRider(s, a, r, true); break;
    case "banish":
      if (t.hp <= 50) { t.flags.push("banished"); track(); log(s, `${t.name} is banished while ${a.name} holds the spell!`, "spell"); finishRider(s, a, r, true); }
      else finishRider(s, a, r, false);
      break;
    case "vines":
      if (!saveVs("str", ["restrained"], big)) {
        addCondition(t, { name: "restrained", sourceId: a.id, saveEnd: { ability: "str", dc: r.dc } });
        t.effects.push(`vines:${dice}@${a.id}`); track();
        log(s, `Thorny vines restrain ${t.name}.`, "condition");
        finishRider(s, a, r, true);
      } else { log(s, `The vines shrivel away from ${t.name}.`, "spell"); finishRider(s, a, r, false); }
      break;
    case "burst": {
      const victims = s.combatants.filter((c) => alive(c) && (c.id === t.id || distance(c.pos, t.pos) <= (spec.radius ?? 5)));
      log(s, `Thorns rain around ${t.name}.`, "spell");
      finishRider(s, a, r, false);
      dmg += riderBurst(ctx, s, a, victims, r, dice);
      break;
    }
    case "zephyr":
      finishRider(s, a, r, true); break;
    default: finishRider(s, a, r, false);
  }
  return dmg;
}

/** Each victim makes the rider's save; full damage on a failure, half on a success. One roll is shared. */
function riderBurst(ctx: Ctx, s: CombatState, a: Combatant, victims: Combatant[], r: ArmedRider, dice: string): number {
  const rolled = roll(dice, ctx.rng);
  let sum = 0;
  for (const v of victims) {
    const ok = rollSave(ctx, s, v, "dex", r.dc, { magic: true, label: `${v.name} DEX save vs ${r.spell}`, against: [r.spec.type ?? ""] }).success;
    const amount = saveDamage(v, "dex", ok, rolled.total, true);
    if (amount > 0) { log(s, `${r.spell} deals ${amount} ${r.spec.type} to ${v.name}.`, "damage"); sum += applyDamage(ctx, s, v, amount, r.spec.type ?? "force", { magical: true, source: r.spell }); }
  }
  return sum;
}

/** Lightning Arrow: the shot deals lightning instead of its weapon damage (half on a miss), then a burst within 10 ft of the target. */
function lightningArrow(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, r: ArmedRider, hit: boolean, crit: boolean): number {
  const dice = scaleRiderDice("4d8", "1d8", 3, r.slot);
  let dmg = 0;
  finishRider(s, a, r, false);
  if (hit) dmg += riderDamage(ctx, s, a, t, r, dice, crit);
  else {
    const half = Math.floor(roll(dice, ctx.rng).total / 2);
    if (half > 0) { log(s, `The bolt still grazes ${t.name} for ${half} lightning.`, "damage"); dmg += applyDamage(ctx, s, t, half, "lightning", { magical: true, source: r.spell }); }
  }
  const area = scaleRiderDice("2d8", "1d8", 3, r.slot);
  const victims = s.combatants.filter((c) => alive(c) && c.id !== t.id && distance(c.pos, t.pos) <= 10);
  if (victims.length) dmg += riderBurst(ctx, s, a, victims, r, area);
  return dmg;
}

/** Start-of-turn harm from lingering riders: Searing Smite's flames and Ensnaring Strike's vines. */
function riderTurnStart(ctx: Ctx, s: CombatState, c: Combatant): void {
  for (const e of c.effects.filter((x) => x.startsWith("burning:") || x.startsWith("vines:"))) {
    const casterId = e.slice(e.indexOf("@") + 1);
    const caster = s.combatants.find((x) => x.id === casterId);
    if (e.startsWith("burning:")) {
      const dc = Number(/^burning:(\d+)/.exec(e)?.[1] ?? 10);
      if (rollSave(ctx, s, c, "con", dc, { magic: true, label: `${c.name} CON save vs Searing Smite`, against: ["fire"] }).success) {
        c.effects = c.effects.filter((x) => x !== e);
        log(s, `${c.name} beats out the flames.`, "spell");
        if (caster?.concentration?.spell === "Searing Smite") endConcentration(s, caster, `${caster.name}'s Searing Smite ends.`);
      } else {
        const r = roll("1d6", ctx.rng);
        log(s, `${c.name} burns for ${r.total} fire.`, "damage", [{ kind: "damage", label: "Searing Smite fire", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
        applyDamage(ctx, s, c, r.total, "fire", { magical: true, source: "Searing Smite" });
      }
    } else if (!c.conditions.some((x) => x.name === "restrained" && x.sourceId === casterId)) {
      c.effects = c.effects.filter((x) => x !== e);
    } else {
      const dice = /^vines:([^@]+)/.exec(e)?.[1] ?? "1d6";
      const r = roll(dice, ctx.rng);
      log(s, `Thorny vines tear ${c.name} for ${r.total} piercing.`, "damage");
      applyDamage(ctx, s, c, r.total, "piercing", { magical: true, source: "Ensnaring Strike" });
    }
    if (c.dead) return;
  }
}

/** Creature type of a combatant ("undead", "fiend"...) from its stat block; "humanoid" for characters. */
export function creatureType(ctx: Ctx, c: Combatant): string {
  if (c.wildShape) return (ctx.data.monsters.find(c.wildShape.form)?.type ?? "beast").toLowerCase();
  return c.kind === "monster" ? (ctx.data.monsters.find(c.ref)?.type ?? "").toLowerCase() : "humanoid";
}

/**
 * Divine Smite on a melee weapon hit: spend a spell slot for 2d8 radiant + 1d8 per slot level above 1st (max 5d8), +1d8 against
 * undead and fiends; dice double on a crit. Players switch it on ("smite-on" flag, lowest slot); companions smite on a crit, against
 * undead/fiends or a tough foe, with their highest slot up to 4th. Improved Divine Smite adds 1d8 radiant to every melee weapon hit.
 */
function smite(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, crit: boolean, halve: boolean): number {
  let dice = 0;
  const undead = /undead|fiend/.test(creatureType(ctx, target));
  if (attacker.effects.includes("improved-smite")) dice += 1;
  let note = "";
  if (attacker.effects.includes("divine-smite")) {
    const available = attacker.slots.map((n, i) => (n > 0 ? i + 1 : 0)).filter((l) => l > 0);
    let level = 0;
    if (attacker.kind === "pc") { if (attacker.flags.includes("smite-on")) level = available[0] ?? 0; }
    else if (attacker.kind === "companion" && available.length > 0) {
      const tough = target.hp >= 15 || target.maxHp >= 30;
      if (crit || undead || tough) level = crit ? Math.max(...available.filter((l) => l <= 4), available[0] as number) : (available[0] as number);
    }
    if (level > 0) {
      attacker.slots[level - 1] = (attacker.slots[level - 1] as number) - 1;
      dice += Math.min(5, 1 + level) + (undead ? 1 : 0);
      note = ` (Divine Smite, level ${level} slot)`;
    }
  }
  if (dice === 0) return 0;
  const expr = `${crit ? dice * 2 : dice}d8`;
  const r = roll(expr, ctx.rng);
  const amount = halve ? Math.floor(r.total / 2) : r.total;
  log(s, `${attacker.name}'s blade blazes with radiance for ${amount}${note}!`, "hit", [{ kind: "damage", label: note ? "Divine Smite" : "Improved Divine Smite", sides: 8, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: crit ? "crit" : "info" }]);
  const dealt = applyDamage(ctx, s, target, amount, "radiant", { crit, magical: true, source: "Divine Smite", by: attacker });
  emitClassHit(s, attacker, target, "Divine Smite", "smite", "radiant");
  return dealt;
}

/** Queues a class-source AbilityFxEvent for a damaging feature that just landed on `target`. Post: one event; no randomness consumed. */
function emitClassHit(s: CombatState, attacker: Combatant, target: Combatant, name: string, category: "strike" | "smite", damageType: string): void {
  emitFx({
    kind: "ability", name, source: "class", category, from: { ...attacker.pos }, to: { ...target.pos }, cells: [],
    impacts: [{ pos: { ...target.pos }, outcome: target.dead || (target.kind === "monster" && target.hp <= 0) ? "killed" : "hit" }],
    damageType: damageType.toLowerCase(), seed: hashSeed(`${name}|${s.round}|${attacker.id}|${target.id}`),
  });
}

/**
 * Stunning Strike: after a melee weapon hit, spend 1 ki; the target makes a Con save against the ki DC or is stunned until the end
 * of the monk's next turn. Players switch it on ("stun-on" flag); companions use it on a foe that is not yet stunned and is worth it.
 */
function stunningStrike(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant): void {
  if (!attacker.effects.includes("stunning-strike") || (attacker.uses["feat:Ki"] ?? 0) < 1 || hasCondition(target, "stunned")) return;
  const want = attacker.kind === "pc" ? attacker.flags.includes("stun-on") : attacker.kind === "companion" && target.hp >= 12 && (attacker.uses["feat:Ki"] ?? 0) >= 2;
  if (!want) return;
  attacker.uses["feat:Ki"] = (attacker.uses["feat:Ki"] as number) - 1;
  const dc = Number(/^ki-dc:(\d+)/.exec(attacker.effects.find((e) => e.startsWith("ki-dc:")) ?? "")?.[1] ?? 10);
  log(s, `${attacker.name} attempts a Stunning Strike (1 ki).`, "info");
  const saved = rollSave(ctx, s, target, "con", dc, { label: `${target.name} CON save vs Stunning Strike` }).success;
  if (!saved && addCondition(target, { name: "stunned", sourceId: attacker.id, expiresRound: s.round + 1 })) log(s, `${target.name} is stunned!`, "condition");
  emitFx({ kind: "ability", name: "Stunning Strike", source: "class", category: "other", from: { ...attacker.pos }, to: { ...target.pos }, cells: [], impacts: [{ pos: { ...target.pos }, outcome: saved ? "saved" : "failed-save" }], damageType: "", seed: hashSeed(`Stunning Strike|${s.round}|${attacker.id}|${target.id}`) });
}

/** Rogue Sneak Attack: once per turn on a finesse/ranged hit with advantage, or with an able enemy of the target adjacent to it. */
function sneakAttack(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, mode: "normal" | "advantage" | "disadvantage", crit: boolean, halve: boolean): number {
  if (!attacker.effects.includes("sneak-attack") || attacker.flags.includes("sneak-used") || target.dead) return 0;
  if (!(opt.finesse || (opt.ranged && !opt.melee) || (opt.ranged && opt.weapon))) return 0;
  if (mode === "disadvantage") return 0;
  const ally = alliesOf(s, attacker).some((a) => conscious(a) && distance(a.pos, target.pos) <= 5 && !isIncapacitated(a));
  // Subclass Sneak Attack rules (Rakish Audacity, Insightful Fighting, Eye for Weakness: subclass/rogue.ts).
  const sub = subSneakAttack(s, attacker, target, opt, mode);
  if (!(mode === "advantage" || ally || sub.allow)) return 0;
  const base = attacker.effects.find((e) => e.startsWith("sneak:"))?.split(":")[1] ?? "1d6";
  const dice = sub.dice > 0 ? `${parseDice(base).count + sub.dice}d${parseDice(base).sides}` : base;
  attacker.flags.push("sneak-used");
  const expr = crit ? critDice(dice) : dice;
  const r = roll(expr, ctx.rng);
  const amount = halve ? Math.floor(r.total / 2) : r.total;
  log(s, `${attacker.name} lands a Sneak Attack for ${amount}!`, "hit", [{ kind: "damage", label: "Sneak Attack", sides: parseDice(expr).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "crit" }]);
  const dealt = applyDamage(ctx, s, target, amount, opt.damage[0]?.type ?? "piercing", { crit, magical: opt.magical, source: "Sneak Attack", by: attacker });
  emitClassHit(s, attacker, target, "Sneak Attack", "strike", opt.damage[0]?.type ?? "piercing");
  subAfterSneakAttack(ctx, s, attacker, target, opt, { crit, dealt });
  return dealt;
}

/** Applies rider effects parsed from `extra` text: "DC 13 CON saving throw or poisoned", "grappled (escape DC 12)", etc. */
function applyExtra(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): void {
  const text = (opt.extra ?? "").toLowerCase();
  const saveM = /dc\s*(\d+)\s*(str|dex|con|int|wis|cha)[a-z]*\s+sav/.exec(text);
  const conds = CONDITIONS.filter((c) => text.includes(c));
  if (conds.length === 0) return;
  if (saveM) {
    const dc = Number(saveM[1]);
    const ab = saveM[2] as Ability;
    const r = rollSave(ctx, s, target, ab, dc, { label: `${target.name} ${ab.toUpperCase()} save vs ${opt.name}`, against: conds });
    if (r.success) return;
    for (const c of conds) if (addCondition(target, { name: c, sourceId: attacker.id, saveEnd: { ability: ab, dc } })) log(s, `${target.name} is ${c}.`, "condition");
  } else if (text.includes("grappled")) {
    if (addCondition(target, { name: "grappled", sourceId: attacker.id })) {
      log(s, `${target.name} is grappled by ${attacker.name}.`, "condition");
      const esc = /escape dc (\d+)/.exec(text)?.[1];
      if (esc) { target.effects = target.effects.filter((e) => !e.endsWith(`@${attacker.id}`) || !e.startsWith("escape-dc:")); target.effects.push(`escape-dc:${esc}@${attacker.id}`); }
    }
  }
}

// ---------------------------------------------------------------- terrain effects & hazards

/** Falls from `feet`: 1d6 bludgeoning per 10 ft (max 20d6) and lands prone. */
export function applyFall(ctx: Ctx, s: CombatState, c: Combatant, feet: number): void {
  const dice = Math.min(20, Math.floor(feet / 10));
  if (dice < 1) return;
  const r = roll(`${dice}d6`, ctx.rng);
  log(s, `${c.name} falls ${feet} ft for ${r.total} bludgeoning damage!`, "damage", [{ kind: "fall", label: `${c.name} falls ${feet} ft`, sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  // Slow Fall (PHB p.78): the monk's reaction cuts the damage by five times its level.
  const cut = slowFall(s, c, r.total);
  if (r.total - cut > 0) applyDamage(ctx, s, c, r.total - cut, "bludgeoning", { source: "a fall" });
  // A creature lands prone unless it avoids all the damage (PHB p.183).
  if (!c.dead && c.hp > 0 && r.total - cut > 0) addCondition(c, { name: "prone" });
}

/** Resolves what a creature suffers on entering a cell's terrain (fire, lava, falls, slippery ice, webs). Flyers ignore ground effects. */
export function applyEnterEffects(ctx: Ctx, s: CombatState, c: Combatant): void {
  if (c.flying) return;
  const t = propsAt(s.env, c.pos);
  const e = t.onEnter;
  if (!e) return;
  if (e.fallFeet) { log(s, `${c.name} plunges into the pit!`, "damage"); applyFall(ctx, s, c, e.fallFeet); }
  if (e.damage && !c.dead) {
    const r = roll(e.damage.dice, ctx.rng);
    log(s, `${c.name} is burned by ${t.label} for ${r.total} ${e.damage.type}.`, "damage", [{ kind: "damage", label: t.label, sides: parseDice(e.damage.dice).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" }]);
    applyDamage(ctx, s, c, r.total, e.damage.type, { source: t.label });
  }
  if (e.condition && !c.dead && c.hp > 0) {
    const ab = e.condition.save?.ability;
    const ok = ab ? rollSave(ctx, s, c, ab, e.condition.save?.dc ?? 10, { label: `${c.name} ${ab.toUpperCase()} save vs ${t.label}` }).success : false;
    if (!ok && addCondition(c, { name: e.condition.name, saveEnd: e.condition.name === "restrained" && ab ? { ability: ab, dc: e.condition.save?.dc ?? 10 } : undefined })) log(s, `${c.name} is ${e.condition.name} by the ${t.label}.`, "condition");
  }
}

// ---------------------------------------------------------------- turn flow

export const effectiveSpeed = (c: Combatant): number => {
  if (hasCondition(c, "grappled") || hasCondition(c, "restrained") || c.exhaustion >= 5 || isIncapacitated(c)) return 0;
  const base = Math.max(0, (c.flying ? Math.max(c.flySpeed, c.speed) : c.speed) - optionSpeedPenalty(c));
  return c.exhaustion >= 2 ? Math.floor(base / 2) : base;
};

/** Resets per-turn resources, handles surprise, death saves and recharge rolls. */
export function beginTurn(ctx: Ctx, s: CombatState): void {
  const c = currentActor(s);
  if (!c.dead) formsTurnStart(s, c);
  c.turn = { action: true, bonus: true, reaction: true, movement: effectiveSpeed(c), dodging: false, disengaged: false };
  c.flags = c.flags.filter((f) => f !== "sneak-used" && f !== "bonus-spell" && f !== "levelled-spell" && !f.startsWith("turn:"));
  c.effects = c.effects.filter((e) => e !== "reckless" && e !== "patient-defense");
  optionTurnStart(ctx, s, c);
  featureTurnStart(s, c);
  subTurnStart(ctx, s, c);
  const rageUntil = Number(/^rage-until:(\d+)/.exec(c.effects.find((e) => e.startsWith("rage-until:")) ?? "")?.[1] ?? Infinity);
  if (s.round > rageUntil) endRage(s, c, "a minute has passed");
  for (const e of c.effects.filter((x) => x.startsWith("ac+") && x.includes(":until-turn"))) { c.ac -= acEffectBonus(e); c.effects.splice(c.effects.indexOf(e), 1); }
  if (c.dead) return;
  if (c.effects.includes("staggered")) c.turn.reaction = false;
  if (c.concentration?.spell.toLowerCase() === "zephyr strike") c.turn.disengaged = true;
  riderTurnStart(ctx, s, c);
  if (c.dead) return;
  if (c.flags.includes("surprised")) { c.turn = { action: false, bonus: false, reaction: false, movement: 0, dodging: false, disengaged: false }; log(s, `${c.name} is surprised and loses the turn.`, "condition"); return; }
  if (c.hp <= 0 && c.kind !== "monster") { deathSave(ctx, s, c); return; }
  for (const a of c.attacks) if (isRechargeRoll(a.recharge) && (c.uses[`recharge:${a.name}`] ?? 1) === 0) {
    const min = Number(/^(\d)/.exec(a.recharge)?.[1] ?? 6);
    const r = rollD20(ctx.rng);
    const d6 = ((r.kept - 1) % 6) + 1;
    const ok = d6 >= min;
    if (ok) c.uses[`recharge:${a.name}`] = 1;
    log(s, `${c.name} tries to recharge ${a.name}: ${d6} (needs ${min}+) — ${ok ? "recharged!" : "no."}`, "info", [{ kind: "recharge", label: `${a.name} recharge`, sides: 6, dice: [d6], kept: [d6], modifier: 0, total: d6, against: { label: "DC", value: min }, outcome: ok ? "success" : "failure" }]);
  }
  const lr = ctx.data.monsters.find(c.ref)?.legendary?.perRound;
  if (c.kind === "monster" && lr !== undefined) c.uses["legendary"] = lr;
  if (isIncapacitated(c)) log(s, `${c.name} cannot act this turn.`, "condition");
}

function deathSave(ctx: Ctx, s: CombatState, c: Combatant): void {
  if (c.stable) { log(s, `${c.name} is stable but unconscious.`, "death"); return; }
  // Death saves with advantage from a subclass (Exalted Champion, SCAG p.133; added for the Paladin module).
  const r = rollD20(ctx.rng, subDeathSaveAdvantage(s, c) ? "advantage" : "normal");
  const v = r.kept;
  let outcome: RollEvent["outcome"];
  if (v === 20) {
    c.hp = 1; c.deathSaves = { success: 0, failure: 0 }; removeCondition(c, "unconscious");
    log(s, `${c.name} rolls a natural 20 and rises with 1 HP!`, "heal", [d20Event("death-save", `${c.name} death save`, r, 0, { outcome: "crit" })]);
    // Subclass reactions to a successful death save (Defy Death).
    subAfterDeathSave(ctx, s, c, true, v);
    return;
  }
  if (v === 1) { c.deathSaves.failure += 2; outcome = "fumble"; } else if (v >= 10) { c.deathSaves.success += 1; outcome = "success"; } else { c.deathSaves.failure += 1; outcome = "failure"; }
  log(s, `${c.name} death save: ${v} (successes ${c.deathSaves.success}, failures ${c.deathSaves.failure}).`, "death", [d20Event("death-save", `${c.name} death save`, r, 0, { against: { label: "DC", value: 10 }, outcome })]);
  if (c.deathSaves.failure >= 3) killCombatant(s, c, "dies");
  else if (c.deathSaves.success >= 3) { c.stable = true; log(s, `${c.name} stabilizes.`, "death"); }
  if (!c.dead) subAfterDeathSave(ctx, s, c, v >= 10, v);
}

/** Ends the current turn: repeat saves and expiry for conditions, then advances to the next living combatant and begins its turn. */
export function endTurn(ctx: Ctx, s: CombatState): void {
  const c = currentActor(s);
  c.flags = c.flags.filter((f) => f !== "surprised");
  optionTurnEnd(s, c);
  if (c.effects.includes("staggered")) { c.effects = c.effects.filter((e) => e !== "staggered"); log(s, `${c.name} steadies.`, "condition"); }
  // Persistent Rage (PHB p.49): rage ends early only by falling unconscious or by choice.
  if (isRaging(c)) { if (!c.flags.includes("rage-kept") && !c.effects.includes("persistent-rage")) endRage(s, c, "no attack or damage since last turn"); else c.flags = c.flags.filter((f) => f !== "rage-kept"); }
  featureTurnEnd(s, c);
  subTurnEnd(ctx, s, c);
  for (const cond of [...c.conditions]) {
    if (cond.expiresRound !== undefined && s.round >= cond.expiresRound) { removeCondition(c, cond.name); log(s, `${c.name} is no longer ${cond.name}.`, "condition"); continue; }
    if (cond.saveEnd) {
      const r = rollSave(ctx, s, c, cond.saveEnd.ability, cond.saveEnd.dc, { label: `${c.name} ${cond.saveEnd.ability.toUpperCase()} save to end ${cond.name}` });
      if (r.success) { c.conditions = c.conditions.filter((x) => x !== cond); log(s, `${c.name} shakes off ${cond.name}.`, "condition"); }
    }
  }
  evaluateOutcome(s);
  if (s.over) return;
  for (let guard = 0; ; guard++) {
    if (guard > s.order.length) { evaluateOutcome(s); return; }
    s.turnIndex = (s.turnIndex + 1) % s.order.length;
    if (s.turnIndex === 0) s.round += 1;
    if (!currentActor(s).dead) break;
  }
  beginTurn(ctx, s);
}

/** "victory" when every foe is dead; "defeat" when every party member is dead (permadeath: unconscious members may still be saved). */
export function evaluateOutcome(s: CombatState): void {
  // A foe banished for a short while (Banishing Arrow, Fighter) comes back, so it still counts as being in the fight.
  if (s.combatants.filter((c) => c.side === "foes").every((c) => !alive(c) && !(c.flags.includes("banished-returns") && !c.dead))) s.over = "victory";
  else if (s.combatants.filter((c) => c.side === "party").every((c) => c.dead || (c.hp <= 0 && !conscious(c) && c.stable && false))) s.over = "defeat";
  else if (s.combatants.filter((c) => c.side === "party").every((c) => c.dead || c.hp <= 0)) {
    // Everyone left is down: the fight is lost unless an unstable member could still be revived by a conscious ally (none exist).
    s.over = "defeat";
  }
}

/** XP value of the defeated monsters (from stat blocks). */
export function victoryXp(data: GameData, s: CombatState): number {
  return s.combatants.filter((c) => c.kind === "monster" && !alive(c)).reduce((sum, c) => { const m = data.monsters.find(c.ref); return sum + (m?.xp ?? XP_BY_CR[m?.cr ?? "0"] ?? 0); }, 0);
}

// ---------------------------------------------------------------- player actions

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };

/** Pre-condition shared by all actions: combat running, it is `c`'s turn, `c` alive. Throws otherwise. */
export function assertTurn(s: CombatState, c: Combatant): void {
  need(!s.over, "combat is over");
  need(currentActor(s).id === c.id, `it is not ${c.name}'s turn`);
  need(!c.dead, `${c.name} is dead`);
}

/** Pathing constraints for `c` given the creatures around it. */
export function pathOptions(s: CombatState, c: Combatant, maxFeet: number, avoidHazards = true): PathOptions {
  return {
    flying: c.flying, swims: c.swimSpeed > 0 || c.flying,
    blocked: s.combatants.filter((o) => o.id !== c.id && alive(o) && o.side !== c.side).map((o) => o.pos),
    allies: s.combatants.filter((o) => o.id !== c.id && alive(o) && o.side === c.side).map((o) => o.pos),
    avoidHazards, maxFeet, ...(c.effects.includes("lands-stride") ? { ignoreDifficult: true } : {}),
  };
}

/** Cells `c` can move to this turn with their cost in feet (prone creatures crawl at double cost). */
export function reachable(s: CombatState, c: Combatant): Map<string, number> {
  const mult = hasCondition(c, "prone") ? 2 : 1;
  const raw = reachableCells(s.env, c.pos, pathOptions(s, c, Math.floor(c.turn.movement / mult)));
  if (mult === 1) return raw;
  return new Map([...raw].map(([k, v]) => [k, v * mult]));
}

export interface MoveResult { feet: number; steps: number; stoppedBecause?: string }

/**
 * Moves along the cheapest path (walls, creatures and costly terrain respected; hazards avoided unless `allowHazards`).
 * Each step leaving an enemy's reach provokes an opportunity attack from enemies that can see the mover (unless Disengaged);
 * doors are opened by walking into them; terrain effects apply on entry. Throws if the destination is unreachable this turn.
 */
export function moveTo(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos, opts: { allowHazards?: boolean } = {}): MoveResult {
  assertTurn(s, c);
  need(!isIncapacitated(c), `${c.name} cannot move`);
  need(dest.x >= 0 && dest.y >= 0 && dest.x < s.env.width && dest.y < s.env.height, "destination outside the battlefield");
  // Evasive Footwork (PHB p.74): a superiority die added to AC while this move lasts.
  const reachable = findPath(s.env, c.pos, dest, pathOptions(s, c, Math.floor(c.turn.movement / (hasCondition(c, "prone") ? 2 : 1)), !opts.allowHazards)) !== null;
  const footwork = reachable ? optionMoveStart(ctx, s, c, dest) : 0;
  try {
    return walk(ctx, s, c, dest, { budget: c.turn.movement, spend: true, oa: c.turn.disengaged ? () => false : () => true, allowHazards: opts.allowHazards });
  } finally { optionMoveEnd(s, c, footwork); }
}

/**
 * A move a creature makes with its reaction outside its own turn (Maneuvering Attack): up to `feet` along the cheapest path,
 * provoking opportunity attacks only from enemies `oaFrom` accepts. Does not touch the mover's movement budget.
 * Pre: `c` alive, not incapacitated, `dest` on the battlefield. Throws when `dest` is out of reach within `feet`.
 */
export function reactionMove(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos, feet: number, oaFrom: (e: Combatant) => boolean): MoveResult {
  need(alive(c) && !isIncapacitated(c), `${c.name} cannot move`);
  return walk(ctx, s, c, dest, { budget: feet, spend: false, oa: oaFrom });
}

interface WalkOptions { budget: number; spend: boolean; oa: (e: Combatant) => boolean; allowHazards?: boolean }

/** Walks `c` to `dest` along the cheapest path within `budget` feet (shared by moveTo and reactionMove). */
function walk(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos, o: WalkOptions): MoveResult {
  const mult = hasCondition(c, "prone") ? 2 : 1;
  const po = pathOptions(s, c, Math.floor(o.budget / mult), !o.allowHazards);
  const path = findPath(s.env, c.pos, dest, po);
  need(path !== null, `${c.name} cannot reach ${posKey(dest)} with ${o.budget} ft of movement`);
  let spent = 0;
  let steps = 0;
  let stopped: string | undefined;
  for (const cell of (path as { cells: Pos[] }).cells) {
    const prev = c.pos;
    // A willing step a subclass forbids (Champion Challenge, Aura of Conquest): the creature stops before it.
    const held = subMoveBlocked(s, c, prev, cell);
    if (held) { stopped = held; break; }
    for (const e of enemiesOf(s, c)) {
      if (!o.oa(e)) continue;
      const opt = e.attacks.find((a) => a.kind === "attack" && a.melee && a.reach > 0);
      if (!opt || !conscious(e) || !e.turn.reaction || isIncapacitated(e) || !canSee(s, e, c)) continue;
      if (distance(e.pos, prev) <= opt.reach && distance(e.pos, cell) > opt.reach) {
        // Fancy Footwork and Panache (subclass/rogue.ts) keep some enemies from making this attack.
        if (subBlocksOpportunity(s, e, c)) continue;
        e.turn.reaction = false;
        log(s, `${e.name} makes an opportunity attack!`, "info");
        // "opportunity" marks the attack as an opportunity attack for the hooks that care (Eagle Totem Spirit, Sentinel-like features).
        e.flags.push("opportunity");
        try { resolveAttack(ctx, s, e, c, opt); } finally { e.flags = e.flags.filter((f) => f !== "opportunity"); }
        if (c.hp <= 0 || c.dead) { stopped = "knocked down"; break; }
      }
    }
    if (stopped) break;
    // Subclass reactions to the step (Fighter: Hold the Line, Vigilant Defender, Ferocious Charger, Grasping Arrow).
    if (subMoveStep(ctx, s, c, prev, cell, o.oa)) { stopped = c.dead || c.hp <= 0 ? "knocked down" : "held in place"; break; }
    if (terrainAt(s.env, cell) === "door-closed") { setTerrain(s.env, cell, "door-open"); log(s, `${c.name} opens a door.`, "move"); emitFx({ kind: "terrain", cells: [{ ...cell }], from: "door-closed", to: "door-open", cause: "door opens", seed: hashSeed(`door|${posKey(cell)}`) }); }
    const feet = enterFeet(s.env, cell, po) * mult;
    spent += feet;
    steps += 1;
    if (o.spend) { c.turn.movement -= feet; c.turn.moved = (c.turn.moved ?? 0) + feet; }
    c.pos = { ...cell };
    breakShadows(s, c, "moves");
    applyEnterEffects(ctx, s, c);
    if (c.dead || c.hp <= 0) { stopped = "downed by terrain"; break; }
    if (hasCondition(c, "restrained") || hasCondition(c, "prone") && terrainAt(s.env, cell) === "ice") { stopped = hasCondition(c, "restrained") ? "restrained" : "slipped"; break; }
    // Brace (PHB p.74 / Tasha's p.42): a creature stepping into a Battle Master's reach can be struck with its reaction.
    optionBrace(ctx, s, c, prev);
    if (c.dead || c.hp <= 0) { stopped = "knocked down"; break; }
    // Subclass reactions to a creature moving into a space (Halo of Spores, Spreading Spores, Cauterizing Flames).
    subMoved(ctx, s, c, prev);
    if (c.dead || c.hp <= 0) { stopped = "knocked down"; break; }
  }
  if (spent > 0) { delete c.hiddenStealth; log(s, `${c.name} moves ${spent} ft${stopped ? ` and stops (${stopped})` : ""}.`, "move"); }
  return { feet: spent, steps, stoppedBecause: stopped };
}

/**
 * Game-master relocation: walks `c` along the cheapest path toward `dest` within its full speed, ignoring turn order and its
 * movement budget and provoking no opportunity attacks (the GM orders a retreat, a charge or a creature stepping aside).
 * Terrain costs, walls, creatures, doors and entry effects still apply; hazards are avoided unless `allowHazards`.
 * Pre: `c` is alive and not incapacitated; `dest` is on the battlefield and free. Post: `c.pos` updated, the move logged.
 * Throws: Error when the creature cannot move or `dest` is unreachable within its speed.
 */
export function relocate(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos, opts: { allowHazards?: boolean } = {}): MoveResult {
  need(alive(c) && !isIncapacitated(c), `${c.name} cannot move`);
  need(dest.x >= 0 && dest.y >= 0 && dest.x < s.env.width && dest.y < s.env.height, "destination outside the battlefield");
  const mult = hasCondition(c, "prone") ? 2 : 1;
  const path = findPath(s.env, c.pos, dest, pathOptions(s, c, Math.floor(effectiveSpeed(c) / mult), !opts.allowHazards));
  need(path !== null, `${c.name} cannot reach ${posKey(dest)} within ${effectiveSpeed(c)} ft`);
  let spent = 0;
  let steps = 0;
  let stopped: string | undefined;
  for (const cell of (path as { cells: Pos[] }).cells) {
    if (terrainAt(s.env, cell) === "door-closed") { setTerrain(s.env, cell, "door-open"); log(s, `${c.name} opens a door.`, "move"); emitFx({ kind: "terrain", cells: [{ ...cell }], from: "door-closed", to: "door-open", cause: "door opens", seed: hashSeed(`door|${posKey(cell)}`) }); }
    spent += enterFeet(s.env, cell, { flying: c.flying, swims: c.swimSpeed > 0 || c.flying, ignoreDifficult: c.effects.includes("lands-stride") }) * mult;
    steps += 1;
    c.pos = { ...cell };
    applyEnterEffects(ctx, s, c);
    if (c.dead || c.hp <= 0) { stopped = "downed by terrain"; break; }
    if (hasCondition(c, "restrained")) { stopped = "restrained"; break; }
  }
  if (spent > 0) { delete c.hiddenStealth; log(s, `${c.name} moves ${spent} ft${stopped ? ` and stops (${stopped})` : ""}.`, "move"); }
  return { feet: spent, steps, stoppedBecause: stopped };
}

/** Attack action: resolves `optionName` (or its multiattack plan) against the target; spends the action. Throws if out of range or blocked. */
export function attackAction(ctx: Ctx, s: CombatState, c: Combatant, targetId: string, optionName: string): AttackResult[] {
  assertTurn(s, c);
  need(c.turn.action, "no action left");
  need(!isIncapacitated(c), `${c.name} cannot act`);
  const opt = c.attacks.find((a) => a.name === optionName);
  if (!opt) throw new Error(`${c.name} has no attack "${optionName}"`);
  need(!opt.offHand, `${opt.name} is a bonus-action attack after the Attack action`);
  const target = byId(s, targetId);
  need(alive(target), `${target.name} is already dead`);
  const steps = opt.kind === "multiattack" ? (opt.plan ?? []).flatMap((p) => Array.from({ length: p.count }, () => p.option)) : [opt.name];
  // Lunging Attack (PHB p.74): an armed lunge adds 5 ft of reach to the first melee weapon attack.
  const optionFor = (i: number): AttackOption => {
    const o = c.attacks.find((a) => a.name === steps[i]) as AttackOption;
    return i === 0 && distance(c.pos, target.pos) > o.reach ? optionLunge(c, o) : o;
  };
  const first = optionFor(0);
  const blocked = attackBlockedReason(s, c, target, first);
  if (blocked) throw new Error(blocked);
  // Commander's Strike (PHB p.74): one of these attacks is given up for an ally's reaction attack.
  const commander = optionCommanderSteps(s, c, target);
  if (commander) steps.pop();
  c.turn.action = false;
  addFlag(c, "turn:attacked");
  if (opt.monk || (opt.kind === "multiattack" && steps.some((x) => c.attacks.find((a) => a.name === x)?.monk))) addFlag(c, "turn:monk-attacked");
  if (steps.some((x) => c.attacks.find((a) => a.name === x)?.melee)) addFlag(c, "turn:melee-attacked");
  const results: AttackResult[] = [];
  for (let i = 0; i < steps.length; i++) {
    if (target.dead || (target.hp <= 0 && target.kind === "monster")) break;
    const o = optionFor(i);
    if (attackBlockedReason(s, c, target, o)) break;
    const lunge = i === 0 && o.reach > (c.attacks.find((a) => a.name === steps[0])?.reach ?? o.reach);
    if (lunge) optionLungeSpend(ctx, s, c);
    results.push(resolveAttack(ctx, s, c, target, o));
    // The lunge's die rides on this attack only, even when the hit kills and no on-hit step ran.
    if (lunge) c.effects = c.effects.filter((e) => !e.startsWith("sup-bonus:"));
  }
  if (commander && !s.over) optionCommanderStrike(ctx, s, c, commander, target);
  evaluateOutcome(s);
  return results;
}

export function dodge(s: CombatState, c: Combatant): void {
  assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; breakShadows(s, c, "acts"); c.turn.dodging = true; log(s, `${c.name} takes the Dodge action.`, "info");
  emitMoveFx(s, c, "Dodge", "defend");
}
export function dash(s: CombatState, c: Combatant): void {
  assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; breakShadows(s, c, "acts"); c.turn.movement += effectiveSpeed(c); log(s, `${c.name} dashes.`, "move");
  emitMoveFx(s, c, "Dash", "move");
}
export function disengage(s: CombatState, c: Combatant): void {
  assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; breakShadows(s, c, "acts"); c.turn.disengaged = true; log(s, `${c.name} disengages.`, "move");
  emitMoveFx(s, c, "Disengage", "move");
}

/** Emits the self-targeted ability event for dodge/dash/disengage. Pre: `c` just took the action. Post: one AbilityFxEvent queued. */
function emitMoveFx(s: CombatState, c: Combatant, name: string, category: "move" | "defend"): void {
  emitFx({ kind: "ability", name, source: c.kind === "monster" ? "monster" : "class", category, from: { ...c.pos }, to: { ...c.pos }, cells: [], impacts: [], damageType: "", seed: hashSeed(`${name}|${s.round}|${c.id}`) });
}
export function help(s: CombatState, c: Combatant, allyId: string): void { assertTurn(s, c); need(c.turn.action, "no action left"); const a = byId(s, allyId); c.turn.action = false; breakShadows(s, c, "acts"); a.turn.helpedBy = c.id; log(s, `${c.name} helps ${a.name}.`, "info"); }
export function standUp(s: CombatState, c: Combatant): void { assertTurn(s, c); need(hasCondition(c, "prone"), "not prone"); const cost = Math.floor(c.speed / 2); need(c.turn.movement >= cost, "not enough movement"); c.turn.movement -= cost; removeCondition(c, "prone"); log(s, `${c.name} stands up.`, "move"); }

/** Lights or snuffs the creature's carried light (free object interaction, once per turn). Throws if there is no light to toggle. */
export function toggleLight(s: CombatState, c: Combatant): void {
  assertTurn(s, c);
  need(c.light !== undefined, `${c.name} carries no light`);
  const l = c.light as { kind: LightKind; lit: boolean };
  l.lit = !l.lit;
  log(s, `${c.name} ${l.lit ? "lights" : "snuffs"} a ${l.kind}.`, "info");
  emitFx({ kind: "light", pos: { ...c.pos }, lightKind: l.kind, on: l.lit });
}

/**
 * Hide (Stealth vs the passive Perception of every enemy). Allowed only when no enemy sees the creature plainly: it needs total/three-quarters
 * cover from, darkness or obscurement against, every enemy that could otherwise see it. Rolls Stealth with disadvantage in heavy armor if given.
 * Pre: action available. Returns true when hidden.
 */
export function hide(ctx: Ctx, s: CombatState, c: Combatant, opts: { disadvantage?: boolean; bonusAction?: boolean } = {}): boolean {
  assertTurn(s, c);
  if (opts.bonusAction) { need(c.turn.bonus, "no bonus action left"); c.turn.bonus = false; } else { need(c.turn.action, "no action left"); c.turn.action = false; breakShadows(s, c, "acts"); }
  delete c.hiddenStealth;
  const exposed = enemiesOf(s, c).filter((e) => conscious(e)).filter((e) => {
    const sight = sightOf(s, e, c).sight;
    if (sight === "unseen") return false;
    if (sight === "lightly-obscured") return false;
    const cover = coverFor(s, e.pos, c);
    return !(cover === "three-quarters" || cover === "total");
  });
  // Supreme Sneak (PHB p.97): advantage on the Stealth check after moving no more than half speed (subclass/rogue.ts).
  const adv = subStealthAdvantage(s, c);
  const mode = adv && !opts.disadvantage ? "advantage" : opts.disadvantage && !adv ? "disadvantage" : "normal";
  let d = rollD20(ctx.rng, mode);
  // Reliable Talent (PHB p.96): a proficient check's d20 of 9 or lower counts as 10.
  if (d.kept < 10 && reliableIn(c, "stealth")) d = { ...d, kept: 10 };
  const mod = c.skills["stealth"] ?? 0;
  if (exposed.length > 0) { log(s, `${c.name} tries to hide but ${exposed.map((e) => e.name).join(", ")} can plainly see them.`, "info"); return false; }
  // Ambush (Tasha's p.42): a superiority die on the Stealth check.
  const total = d.kept + mod + optionStealthBonus(ctx, s, c);
  c.hiddenStealth = total;
  log(s, `${c.name} slips out of sight (Stealth ${total}).`, "info", [d20Event("check", `${c.name} Stealth`, d, mod, { outcome: "info" })]);
  return true;
}

/** Heals a combatant. Raising from 0 HP clears unconscious and death saves. */
export function healCombatant(s: CombatState, target: Combatant, amount: number): number {
  if (target.dead) return 0;
  const before = target.hp;
  target.hp = Math.min(target.maxHp, target.hp + Math.max(0, amount));
  if (before <= 0 && target.hp > 0) { target.deathSaves = { success: 0, failure: 0 }; target.stable = false; removeCondition(target, "unconscious"); }
  log(s, `${target.name} recovers ${target.hp - before} HP (${target.hp}/${target.maxHp}).`, "heal");
  return target.hp - before;
}

/** Writes combat HP/temp HP/expended slots back onto characters after a fight. Returns characters who died (permadeath: the caller ends their run). */
export function syncBack(data: GameData, s: CombatState, chars: readonly Character[]): { dead: Character[] } {
  const dead: Character[] = [];
  for (const c of s.combatants) {
    if (c.side !== "party") continue;
    const ch = chars.find((x) => x.id === c.ref);
    if (!ch) continue;
    // A druid leaves the battle in normal form, with the hit points that form had (PHB p.67).
    if (c.wildShape) revertWildShape(s, c, "the fight is over");
    ch.hp.current = c.dead ? 0 : c.hp;
    // Tomb of Levistus melts when the fight ends; its temporary hit points go with the ice (XGtE p.57).
    ch.hp.temp = c.effects.some((e) => e === "tomb:wait" || e === "tomb:melt") ? 0 : c.temp;
    maxSlots(data, ch).forEach((m, i) => { ch.slotsUsed[i] = Math.max(0, m - (c.slots[i] ?? 0)); });
    const used: Record<string, number> = {};
    for (const [name, pool] of Object.entries(featurePools(data, ch))) {
      const left = c.uses[poolKey(name)];
      if (left !== undefined && pool.max - left > 0) used[name] = pool.max - left;
    }
    if (c.uses["relentless-rage"]) used["Relentless Rage"] = c.uses["relentless-rage"];
    if (Object.keys(used).length > 0) ch.featureUses = used; else delete ch.featureUses;
    if (c.dead) dead.push(ch);
  }
  return { dead };
}

/** Parses the number of feet from a spell range string: "150 feet" → 150, "Touch" → 5, "Self" → 0, "1 mile" → 5280. */
export function parseRangeFeet(range: string): number {
  const r = range.toLowerCase();
  if (r.startsWith("self")) return 0;
  if (r.startsWith("touch")) return 5;
  const mile = /(\d+)\s*mile/.exec(r);
  if (mile) return Number(mile[1]) * 5280;
  const ft = /(\d+)/.exec(r);
  return ft ? Number(ft[1]) : 5;
}

export type { TerrainKind };
