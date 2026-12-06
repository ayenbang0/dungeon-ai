/**
 * Deterministic 5e combat core on a real battlefield: initiative, action economy, attack/damage/save resolution, conditions,
 * resistances, death saves (permadeath), opportunity attacks, and the environment rules that matter in a fight — light and
 * darkvision, line of sight, obscurement, hiding, cover, weapon range and reach, terrain costs/hazards, weather.
 * All randomness comes from the injected Rng. Every die rolled is also recorded as a RollEvent so the UI can animate it.
 * Spells live in spellcast.ts and monster decisions in monsterAi.ts; both build on the primitives exported here.
 */
import type { Ability, Monster } from "../data/schema.js";
import { type Character, armorClass, maxSlots, proficiency, saveBonus, skillBonus } from "./character.js";
import type { GameData } from "./data.js";
import { critDice, parseDice, roll, rollD20 } from "./dice.js";
import {
  COVER_AC, type CoverLevel, type Environment, type LightField, type LightKind, type LightSource, LIGHT_RADII, type PathOptions, type Pos, type Senses,
  type SightResult, type TerrainKind, computeLightField, coverBetween, distanceFeet, enterFeet, findPath, generateArena, parseSenses, perceives, posKey,
  propsAt, reachableCells, removeLight, samePos, setTerrain, spawnCells, terrainAt, weatherHindersRanged,
} from "./environment.js";
import type { Rng } from "./rng.js";
import { SKILLS, XP_BY_CR, abilityMod, crValue } from "./tables.js";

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
  turn: { action: boolean; bonus: boolean; reaction: boolean; movement: number; dodging: boolean; disengaged: boolean; helpedBy?: string };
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
export const alive = (c: Combatant): boolean => !c.dead;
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

/** Weapon attack options for a character from equipped weapons; always includes an unarmed strike. */
export function characterAttackOptions(data: GameData, ch: Character): AttackOption[] {
  const out: AttackOption[] = [];
  const strMod = abilityMod(ch.abilities.str);
  const dexMod = abilityMod(ch.abilities.dex);
  for (const slot of ["mainHand", "offHand"] as const) {
    const name = ch.equipment[slot];
    if (!name) continue;
    const item = data.items.find(name);
    if (!item?.weapon) continue;
    const w = item.weapon;
    const props = w.properties.map((p) => p.toLowerCase());
    const finesse = props.some((p) => p.includes("finesse"));
    const thrown = props.some((p) => p.includes("thrown"));
    const [rn, rl] = rangePair(w.range);
    const ranged = !w.melee || thrown;
    const mod = !w.melee ? dexMod : finesse ? Math.max(strMod, dexMod) : strMod;
    const bonus = item.magic?.bonus ?? 0;
    const prof = weaponProficient(data, ch, item.name) ? proficiency(ch) : 0;
    const dmg = w.damage ?? { dice: "1", type: "bludgeoning" };
    const twoHanded = props.some((p) => p.includes("two-handed")) || (w.versatile !== undefined && !ch.equipment.offHand && slot === "mainHand");
    const dice = twoHanded && w.versatile ? w.versatile : dmg.dice;
    const flat = mod + bonus;
    const expr = flat === 0 ? dice : `${dice}${flat > 0 ? "+" : ""}${flat}`;
    out.push({
      name: item.name, kind: "attack", melee: w.melee, ranged, reach: w.melee ? (props.some((p) => p.includes("reach")) ? 10 : 5) : 0, rangeNormal: ranged ? (rn || 20) : 0, rangeLong: ranged ? (rl || 60) : 0,
      toHit: mod + prof + bonus, damage: [{ dice: expr, type: String(dmg.type).toLowerCase() }], magical: bonus > 0 || item.kind === "magic-weapon", finesse,
    });
  }
  out.push({ name: "Unarmed Strike", kind: "attack", melee: true, ranged: false, reach: 5, rangeNormal: 0, rangeLong: 0, toHit: strMod + proficiency(ch), damage: [{ dice: String(Math.max(1, 1 + strMod)), type: "bludgeoning" }], magical: false });
  return out;
}

/** Extra Attack count for a character (Fighter scales to 4). */
export function attacksPerAction(ch: Character): number {
  if (!ch.features.some((f) => /^extra attack/i.test(f))) return 1;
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
  const cls = data.classes.require(ch.className);
  const saves = {} as Record<Ability, number>;
  for (const a of ["str", "dex", "con", "int", "wis", "cha"] as const) saves[a] = saveBonus(ch, a);
  const skills: Record<string, number> = {};
  for (const k of SKILL_NAMES) skills[k] = skillBonus(ch, k);
  const sc = cls.spellcasting && cls.spellcasting.kind !== "none" ? cls.spellcasting : undefined;
  const attacks = characterAttackOptions(data, ch);
  const n = attacksPerAction(ch);
  if (n > 1) attacks.unshift({ name: "Multiattack", kind: "multiattack", melee: true, ranged: true, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan: [{ option: (attacks.find((a) => a.name !== "Unarmed Strike") ?? (attacks[0] as AttackOption)).name, count: n }] });
  const cantrips = ch.knownSpells.filter((sp) => data.spells.find(sp)?.level === 0);
  const dc = sc ? 8 + proficiency(ch) + abilityMod(ch.abilities[sc.ability]) : undefined;
  const lightKind = carriedLightKind(ch);
  const race = data.races.find(ch.raceName);
  return {
    id, name: ch.name, side: "party", kind: ch.companion ? "companion" : "pc", ref: ch.id, size: (race?.size ?? "medium").toLowerCase(), pos, ac: armorClass(data, ch), hp: ch.hp.current, maxHp: ch.hp.max, temp: ch.hp.temp,
    abilities: { ...ch.abilities }, saves, skills, senses: characterSenses(data, ch), speed: race?.speed ?? 30, flySpeed: 0, swimSpeed: race?.speedOther["swim"] ?? 0, flying: false,
    ...(lightKind ? { light: { kind: lightKind, lit: false } } : {}),
    resist: [], vuln: [], immune: [], conditionImmune: [], conditions: [], exhaustion: 0,
    deathSaves: { success: 0, failure: 0 }, dead: false, stable: false, initiative: 0,
    turn: { action: true, bonus: true, reaction: true, movement: 0, dodging: false, disengaged: false }, attacks, uses: {}, slots: maxSlots(data, ch).map((m, i) => Math.max(0, m - (ch.slotsUsed[i] ?? 0))),
    spells: [...new Set([...cantrips, ...ch.preparedSpells])], effects: [], level: ch.level, proficiency: proficiency(ch), spellAbility: sc?.ability, spellDc: dc, spellAttack: dc === undefined ? undefined : dc - 8, flags: [],
  };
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
    const r = rollD20(ctx.rng);
    const mod = abilityMod(c.abilities.dex);
    c.initiative = r.kept + mod;
    rolls.push(d20Event("initiative", `${c.name} initiative`, r, mod));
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
export function applyDamage(ctx: Ctx, s: CombatState, target: Combatant, amount: number, type: string, opts: { crit?: boolean; magical?: boolean; source?: string } = {}): number {
  if (target.dead) return 0;
  const t = type.toLowerCase();
  const magical = opts.magical ?? false;
  let dmg = Math.max(0, amount);
  if (target.immune.some((e) => damageMatches(e, t, magical))) dmg = 0;
  else {
    const physical = ["bludgeoning", "piercing", "slashing"].includes(t);
    const res = target.resist.some((e) => damageMatches(e, t, magical)) || (physical && target.effects.some((e) => e === "rage" || e.startsWith("rage:")));
    const vul = target.vuln.some((e) => damageMatches(e, t, magical));
    if (res && !vul) dmg = Math.floor(dmg / 2);
    else if (vul && !res) dmg *= 2;
  }
  if (dmg === 0) { log(s, `${target.name} takes no ${t} damage.`, "damage"); return 0; }
  const absorbed = Math.min(target.temp, dmg);
  target.temp -= absorbed;
  const real = dmg - absorbed;
  const hpBefore = target.hp;
  const src = opts.source ? ` from ${opts.source}` : "";
  if (hpBefore > 0) target.hp = Math.max(0, hpBefore - real);
  log(s, `${target.name} takes ${dmg} ${t} damage${absorbed ? ` (${absorbed} absorbed)` : ""}${src}${target.hp > 0 ? ` (${target.hp}/${target.maxHp} HP)` : ""}.`, "damage");
  if (target.hp > 0) { if (target.concentration) concentrationCheck(ctx, s, target, dmg); return real; }
  if (target.kind === "monster") { killCombatant(s, target, "is slain"); return real; }
  if (hpBefore > 0) {
    const overflow = real - hpBefore;
    if (overflow >= target.maxHp) { killCombatant(s, target, "is killed outright by massive damage"); return real; }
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

function dropToZero(s: CombatState, target: Combatant): void {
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

export function endConcentration(s: CombatState, c: Combatant): void {
  if (!c.concentration) return;
  log(s, `${c.name} loses concentration on ${c.concentration.spell}.`, "spell");
  for (const id of c.concentration.lights ?? []) removeLight(s.env, id);
  for (const id of c.concentration.targets) {
    const t = s.combatants.find((x) => x.id === id);
    if (t) {
      t.conditions = t.conditions.filter((x) => x.sourceId !== c.id);
      for (const e of t.effects) if (e.endsWith(`@${c.id}`)) t.ac -= acEffectBonus(e);
      t.effects = t.effects.filter((e) => !e.endsWith(`@${c.id}`));
    }
  }
  delete c.concentration;
}

function concentrationCheck(ctx: Ctx, s: CombatState, c: Combatant, dmg: number): void {
  const dc = Math.max(10, Math.floor(dmg / 2));
  const r = rollSave(ctx, s, c, "con", dc);
  if (!r.success) endConcentration(s, c);
}

// ---------------------------------------------------------------- conditions

export function addCondition(c: Combatant, cond: ActiveCondition): boolean {
  if (c.conditionImmune.some((e) => e.includes(cond.name))) return false;
  if (c.conditions.some((x) => x.name === cond.name && x.sourceId === cond.sourceId)) return true;
  c.conditions.push(cond);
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
}

/** Saving throw. Auto-fails STR/DEX when paralyzed/stunned/unconscious/petrified; honours Magic Resistance, Bless, cover and Legendary Resistance. */
export function rollSave(ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, dc: number, opts: SaveOptions = {}): SaveResult {
  const label = opts.label ?? `${c.name} ${ability.toUpperCase()} save`;
  if ((ability === "str" || ability === "dex") && ["paralyzed", "stunned", "unconscious", "petrified"].some((n) => hasCondition(c, n as ConditionName))) {
    log(s, `${c.name} automatically fails the ${ability.toUpperCase()} save.`, "condition");
    return { success: false, total: 0, natural: 0 };
  }
  let adv = Boolean(opts.advantage);
  if (opts.magic && c.kind === "monster" && ctx.data.monsters.find(c.ref)?.traits.some((t) => /magic resistance/i.test(t.name))) adv = true;
  const mode = adv && !opts.disadvantage ? "advantage" : opts.disadvantage && !adv ? "disadvantage" : "normal";
  const d = rollD20(ctx.rng, mode);
  const bless = c.effects.some((e) => e.startsWith("bless")) ? roll("1d4", ctx.rng).total : 0;
  const cover = ability === "dex" && opts.coverFrom ? COVER_AC[coverFor(s, opts.coverFrom, c)] : 0;
  const mod = c.saves[ability] + bless + cover;
  const total = d.kept + mod;
  let success = d.kept !== 1 && total >= dc;
  const ev = d20Event("save", label, d, mod, { against: { label: "DC", value: dc }, outcome: success ? "success" : "failure" });
  let text = `${label}: ${total} vs DC ${dc} — ${success ? "success" : "failure"}${cover ? ` (cover +${cover})` : ""}.`;
  if (!success && (c.uses["legendaryResistance"] ?? 0) > 0) {
    c.uses["legendaryResistance"] = (c.uses["legendaryResistance"] as number) - 1;
    success = true;
    text += ` ${c.name} uses Legendary Resistance and succeeds.`;
  }
  log(s, text, "info", [ev]);
  return { success, total, natural: d.kept };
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
  for (const n of ["blinded", "poisoned", "frightened", "prone", "restrained"] as const) if (hasCondition(attacker, n)) D(n);
  if (attacker.exhaustion >= 3) D("exhausted");
  for (const n of ["blinded", "restrained", "stunned", "paralyzed", "unconscious", "petrified"] as const) if (hasCondition(target, n)) A(`target ${n}`);
  if (hasCondition(target, "prone")) { if (dist <= 5) A("target prone"); else D("target prone at range"); }
  if (target.turn.dodging && canSee(s, target, attacker) && !isIncapacitated(target)) D("target dodging");
  if (attacker.effects.includes("reckless") || target.effects.includes("reckless")) A("reckless");
  if (target.effects.some((e) => e.startsWith("faerie-fire"))) A("target outlined by faerie fire");
  if (attacker.turn.helpedBy) A("helped");
  if (["paralyzed", "unconscious"].some((n) => hasCondition(target, n as ConditionName)) && dist <= 5) autoCrit = true;
  // Vision: an attacker who cannot see the target guesses (disadvantage); a target who cannot see the attacker is vulnerable (advantage).
  const aSees = canSee(s, attacker, target);
  const tSees = canSee(s, target, attacker);
  if (!aSees) D("cannot see target");
  if (!tSees) A("unseen by target");
  if (!meleeNow) {
    if (enemiesOf(s, attacker).some((e) => conscious(e) && !isIncapacitated(e) && distance(attacker.pos, e.pos) <= 5)) D("hostile within 5 ft");
    if (dist > opt.rangeNormal) D("long range");
    if (opt.ranged && !opt.magical && weatherHindersRanged(s.env.weather)) D(`${s.env.weather} hampers ranged attacks`);
  }
  const cover = coverFor(s, attacker.pos, target);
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

/** Rolls the damage of `parts` (doubling dice on crit) and applies each part. Returns total HP removed. */
export function rollAndApplyDamage(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, parts: readonly DamagePart[], crit: boolean, magical: boolean, source: string): number {
  let sum = 0;
  parts.forEach((p, i) => {
    const expr = crit ? critDice(p.dice) : p.dice;
    const r = roll(expr, ctx.rng);
    let amount = r.total;
    const raging = i === 0 && attacker.effects.some((e) => e === "rage" || e.startsWith("rage:")) && attacker.attacks.some((a) => a.melee);
    if (raging) amount += rageBonus(attacker);
    const sides = parseDice(expr).sides;
    const ev: RollEvent = { kind: "damage", label: `${source} ${p.type} damage`, sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier + (raging ? rageBonus(attacker) : 0), total: amount, outcome: crit ? "crit" : "info" };
    log(s, `${attacker.name}'s ${source} deals ${amount} ${p.type}${crit ? " (crit)" : ""}.`, "damage", sides > 0 ? [ev] : undefined);
    sum += applyDamage(ctx, s, target, amount, p.type, { crit, magical, source });
  });
  return sum;
}

/**
 * Executes one attack roll + damage. Pre: attack legal per attackBlockedReason (throws otherwise).
 * Nat 1 always misses; nat 20 always hits and crits. Cover raises AC; attacking from hiding grants advantage and reveals the attacker.
 */
export function resolveAttack(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): AttackResult {
  if (opt.kind !== "attack") throw new Error(`${opt.name} is not a single attack`);
  const blocked = attackBlockedReason(s, attacker, target, opt);
  if (blocked) throw new Error(blocked);
  const m = attackModifiers(s, attacker, target, opt);
  const mode = m.advantage && !m.disadvantage ? "advantage" : m.disadvantage && !m.advantage ? "disadvantage" : "normal";
  const d = rollD20(ctx.rng, mode);
  const bless = attacker.effects.some((e) => e.startsWith("bless")) ? roll("1d4", ctx.rng).total : 0;
  const mod = opt.toHit + bless;
  const total = d.kept + mod;
  const ac = target.ac + COVER_AC[m.cover];
  const hit = d.kept === 20 || (d.kept !== 1 && total >= ac);
  const crit = d.kept === 20 || (hit && m.autoCrit);
  delete attacker.turn.helpedBy;
  const wasHidden = attacker.hiddenStealth !== undefined;
  delete attacker.hiddenStealth;
  const outcome: RollEvent["outcome"] = d.kept === 20 ? "crit" : d.kept === 1 ? "fumble" : hit ? "hit" : "miss";
  const ev = d20Event("attack", `${attacker.name} → ${target.name} (${opt.name})`, d, mod, { against: { label: "AC", value: ac }, outcome });
  const notes = [m.cover !== "none" ? `${m.cover} cover +${COVER_AC[m.cover]} AC` : "", wasHidden ? "from hiding" : "", ...m.reasons].filter(Boolean).join(", ");
  const head = `${attacker.name} attacks ${target.name} with ${opt.name}${mode === "advantage" ? " (adv)" : mode === "disadvantage" ? " (dis)" : ""}: ${total} vs AC ${ac}`;
  if (!hit) { log(s, `${head} — miss.${notes ? ` [${notes}]` : ""}`, "miss", [ev]); return { hit, crit: false, roll: d.kept, total, damage: 0 }; }
  log(s, `${head} — ${crit ? "CRITICAL HIT" : "hit"}.${notes ? ` [${notes}]` : ""}`, "hit", [ev]);
  let damage = rollAndApplyDamage(ctx, s, attacker, target, opt.damage, crit, opt.magical, opt.name);
  damage += sneakAttack(ctx, s, attacker, target, opt, mode === "advantage", crit);
  if (opt.extra && !target.dead) applyExtra(ctx, s, attacker, target, opt);
  return { hit, crit, roll: d.kept, total, damage };
}

/** Rogue Sneak Attack: once per turn on a finesse/ranged hit with advantage, or with an able enemy of the target adjacent to it. */
function sneakAttack(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, advantage: boolean, crit: boolean): number {
  if (!attacker.effects.includes("sneak-attack") || attacker.flags.includes("sneak-used") || target.dead) return 0;
  if (!(opt.finesse || opt.ranged)) return 0;
  const ally = alliesOf(s, attacker).some((a) => conscious(a) && distance(a.pos, target.pos) <= 5 && !isIncapacitated(a));
  if (!(advantage || ally)) return 0;
  const dice = attacker.effects.find((e) => e.startsWith("sneak:"))?.split(":")[1] ?? "1d6";
  attacker.flags.push("sneak-used");
  const expr = crit ? critDice(dice) : dice;
  const r = roll(expr, ctx.rng);
  log(s, `${attacker.name} lands a Sneak Attack for ${r.total}!`, "hit", [{ kind: "damage", label: "Sneak Attack", sides: parseDice(expr).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "crit" }]);
  return applyDamage(ctx, s, target, r.total, opt.damage[0]?.type ?? "piercing", { crit, magical: opt.magical, source: "Sneak Attack" });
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
    const r = rollSave(ctx, s, target, ab, dc, { label: `${target.name} ${ab.toUpperCase()} save vs ${opt.name}` });
    if (r.success) return;
    for (const c of conds) if (addCondition(target, { name: c, sourceId: attacker.id, saveEnd: { ability: ab, dc } })) log(s, `${target.name} is ${c}.`, "condition");
  } else if (text.includes("grappled")) {
    if (addCondition(target, { name: "grappled", sourceId: attacker.id })) log(s, `${target.name} is grappled by ${attacker.name}.`, "condition");
  }
}

// ---------------------------------------------------------------- terrain effects & hazards

/** Falls from `feet`: 1d6 bludgeoning per 10 ft (max 20d6) and lands prone. */
export function applyFall(ctx: Ctx, s: CombatState, c: Combatant, feet: number): void {
  const dice = Math.min(20, Math.floor(feet / 10));
  if (dice < 1) return;
  const r = roll(`${dice}d6`, ctx.rng);
  log(s, `${c.name} falls ${feet} ft for ${r.total} bludgeoning damage!`, "damage", [{ kind: "fall", label: `${c.name} falls ${feet} ft`, sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  applyDamage(ctx, s, c, r.total, "bludgeoning", { source: "a fall" });
  if (!c.dead && c.hp > 0) addCondition(c, { name: "prone" });
}

/** Resolves what a creature suffers on entering a cell's terrain (fire, lava, falls, slippery ice, webs). Flyers ignore ground effects. */
function applyEnterEffects(ctx: Ctx, s: CombatState, c: Combatant): void {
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

const effectiveSpeed = (c: Combatant): number => {
  if (hasCondition(c, "grappled") || hasCondition(c, "restrained") || c.exhaustion >= 5 || isIncapacitated(c)) return 0;
  const base = c.flying ? Math.max(c.flySpeed, c.speed) : c.speed;
  return c.exhaustion >= 2 ? Math.floor(base / 2) : base;
};

/** Resets per-turn resources, handles surprise, death saves and recharge rolls. */
export function beginTurn(ctx: Ctx, s: CombatState): void {
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: effectiveSpeed(c), dodging: false, disengaged: false };
  c.flags = c.flags.filter((f) => f !== "sneak-used" && f !== "bonus-spell" && f !== "levelled-spell");
  for (const e of c.effects.filter((x) => x.startsWith("ac+") && x.includes(":until-turn"))) { c.ac -= acEffectBonus(e); c.effects.splice(c.effects.indexOf(e), 1); }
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
  const r = rollD20(ctx.rng);
  const v = r.kept;
  let outcome: RollEvent["outcome"];
  if (v === 20) {
    c.hp = 1; c.deathSaves = { success: 0, failure: 0 }; removeCondition(c, "unconscious");
    log(s, `${c.name} rolls a natural 20 and rises with 1 HP!`, "heal", [d20Event("death-save", `${c.name} death save`, r, 0, { outcome: "crit" })]);
    return;
  }
  if (v === 1) { c.deathSaves.failure += 2; outcome = "fumble"; } else if (v >= 10) { c.deathSaves.success += 1; outcome = "success"; } else { c.deathSaves.failure += 1; outcome = "failure"; }
  log(s, `${c.name} death save: ${v} (successes ${c.deathSaves.success}, failures ${c.deathSaves.failure}).`, "death", [d20Event("death-save", `${c.name} death save`, r, 0, { against: { label: "DC", value: 10 }, outcome })]);
  if (c.deathSaves.failure >= 3) killCombatant(s, c, "dies");
  else if (c.deathSaves.success >= 3) { c.stable = true; log(s, `${c.name} stabilizes.`, "death"); }
}

/** Ends the current turn: repeat saves and expiry for conditions, then advances to the next living combatant and begins its turn. */
export function endTurn(ctx: Ctx, s: CombatState): void {
  const c = currentActor(s);
  c.flags = c.flags.filter((f) => f !== "surprised");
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
  if (s.combatants.filter((c) => c.side === "foes").every((c) => c.dead)) s.over = "victory";
  else if (s.combatants.filter((c) => c.side === "party").every((c) => c.dead || (c.hp <= 0 && !conscious(c) && c.stable && false))) s.over = "defeat";
  else if (s.combatants.filter((c) => c.side === "party").every((c) => c.dead || c.hp <= 0)) {
    // Everyone left is down: the fight is lost unless an unstable member could still be revived by a conscious ally (none exist).
    s.over = "defeat";
  }
}

/** XP value of the defeated monsters (from stat blocks). */
export function victoryXp(data: GameData, s: CombatState): number {
  return s.combatants.filter((c) => c.kind === "monster" && c.dead).reduce((sum, c) => { const m = data.monsters.find(c.ref); return sum + (m?.xp ?? XP_BY_CR[m?.cr ?? "0"] ?? 0); }, 0);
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
    avoidHazards, maxFeet,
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
  const mult = hasCondition(c, "prone") ? 2 : 1;
  const po = pathOptions(s, c, Math.floor(c.turn.movement / mult), !opts.allowHazards);
  const path = findPath(s.env, c.pos, dest, po);
  need(path !== null, `${c.name} cannot reach ${posKey(dest)} with ${c.turn.movement} ft of movement`);
  let spent = 0;
  let steps = 0;
  let stopped: string | undefined;
  for (const cell of (path as { cells: Pos[] }).cells) {
    const prev = c.pos;
    if (!c.turn.disengaged) {
      for (const e of enemiesOf(s, c)) {
        const opt = e.attacks.find((a) => a.kind === "attack" && a.melee && a.reach > 0);
        if (!opt || !conscious(e) || !e.turn.reaction || isIncapacitated(e) || !canSee(s, e, c)) continue;
        if (distance(e.pos, prev) <= opt.reach && distance(e.pos, cell) > opt.reach) {
          e.turn.reaction = false;
          log(s, `${e.name} makes an opportunity attack!`, "info");
          resolveAttack(ctx, s, e, c, opt);
          if (c.hp <= 0 || c.dead) { stopped = "knocked down"; break; }
        }
      }
      if (stopped) break;
    }
    if (terrainAt(s.env, cell) === "door-closed") { setTerrain(s.env, cell, "door-open"); log(s, `${c.name} opens a door.`, "move"); }
    const feet = enterFeet(s.env, cell, { flying: c.flying, swims: c.swimSpeed > 0 || c.flying }) * mult;
    spent += feet;
    steps += 1;
    c.turn.movement -= feet;
    c.pos = { ...cell };
    applyEnterEffects(ctx, s, c);
    if (c.dead || c.hp <= 0) { stopped = "downed by terrain"; break; }
    if (hasCondition(c, "restrained") || hasCondition(c, "prone") && terrainAt(s.env, cell) === "ice") { stopped = hasCondition(c, "restrained") ? "restrained" : "slipped"; break; }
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
  const target = byId(s, targetId);
  need(alive(target), `${target.name} is already dead`);
  const steps = opt.kind === "multiattack" ? (opt.plan ?? []).flatMap((p) => Array.from({ length: p.count }, () => p.option)) : [opt.name];
  const first = c.attacks.find((a) => a.name === steps[0]) as AttackOption;
  const blocked = attackBlockedReason(s, c, target, first);
  if (blocked) throw new Error(blocked);
  c.turn.action = false;
  const results: AttackResult[] = [];
  for (const step of steps) {
    if (target.dead || (target.hp <= 0 && target.kind === "monster")) break;
    const o = c.attacks.find((a) => a.name === step) as AttackOption;
    if (attackBlockedReason(s, c, target, o)) break;
    results.push(resolveAttack(ctx, s, c, target, o));
  }
  evaluateOutcome(s);
  return results;
}

export function dodge(s: CombatState, c: Combatant): void { assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; c.turn.dodging = true; log(s, `${c.name} takes the Dodge action.`, "info"); }
export function dash(s: CombatState, c: Combatant): void { assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; c.turn.movement += effectiveSpeed(c); log(s, `${c.name} dashes.`, "move"); }
export function disengage(s: CombatState, c: Combatant): void { assertTurn(s, c); need(c.turn.action, "no action left"); c.turn.action = false; c.turn.disengaged = true; log(s, `${c.name} disengages.`, "move"); }
export function help(s: CombatState, c: Combatant, allyId: string): void { assertTurn(s, c); need(c.turn.action, "no action left"); const a = byId(s, allyId); c.turn.action = false; a.turn.helpedBy = c.id; log(s, `${c.name} helps ${a.name}.`, "info"); }
export function standUp(s: CombatState, c: Combatant): void { assertTurn(s, c); need(hasCondition(c, "prone"), "not prone"); const cost = Math.floor(c.speed / 2); need(c.turn.movement >= cost, "not enough movement"); c.turn.movement -= cost; removeCondition(c, "prone"); log(s, `${c.name} stands up.`, "move"); }

/** Lights or snuffs the creature's carried light (free object interaction, once per turn). Throws if there is no light to toggle. */
export function toggleLight(s: CombatState, c: Combatant): void {
  assertTurn(s, c);
  need(c.light !== undefined, `${c.name} carries no light`);
  const l = c.light as { kind: LightKind; lit: boolean };
  l.lit = !l.lit;
  log(s, `${c.name} ${l.lit ? "lights" : "snuffs"} a ${l.kind}.`, "info");
}

/**
 * Hide (Stealth vs the passive Perception of every enemy). Allowed only when no enemy sees the creature plainly: it needs total/three-quarters
 * cover from, darkness or obscurement against, every enemy that could otherwise see it. Rolls Stealth with disadvantage in heavy armor if given.
 * Pre: action available. Returns true when hidden.
 */
export function hide(ctx: Ctx, s: CombatState, c: Combatant, opts: { disadvantage?: boolean; bonusAction?: boolean } = {}): boolean {
  assertTurn(s, c);
  if (opts.bonusAction) { need(c.turn.bonus, "no bonus action left"); c.turn.bonus = false; } else { need(c.turn.action, "no action left"); c.turn.action = false; }
  delete c.hiddenStealth;
  const exposed = enemiesOf(s, c).filter((e) => conscious(e)).filter((e) => {
    const sight = sightOf(s, e, c).sight;
    if (sight === "unseen") return false;
    if (sight === "lightly-obscured") return false;
    const cover = coverFor(s, e.pos, c);
    return !(cover === "three-quarters" || cover === "total");
  });
  const mode = opts.disadvantage ? "disadvantage" : "normal";
  const d = rollD20(ctx.rng, mode);
  const mod = c.skills["stealth"] ?? 0;
  const total = d.kept + mod;
  if (exposed.length > 0) { log(s, `${c.name} tries to hide but ${exposed.map((e) => e.name).join(", ")} can plainly see them.`, "info"); return false; }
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
    ch.hp.current = c.dead ? 0 : c.hp;
    ch.hp.temp = c.temp;
    maxSlots(data, ch).forEach((m, i) => { ch.slotsUsed[i] = Math.max(0, m - (c.slots[i] ?? 0)); });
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
