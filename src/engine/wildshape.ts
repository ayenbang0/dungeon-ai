/**
 * The druid's Wild Shape and the circle features built on it. One job: say which forms a druid may take right now, swap a
 * combatant's game statistics for a beast's (and back), and carry out the circle features that spend Wild Shape uses.
 *
 * Rules, from the books:
 * - Wild Shape (PHB p.66-67): an action, twice per short or long rest, for hours equal to half the druid level (rounded down).
 *   Beast Shapes table: CR 1/4 with no flying or swimming speed at 2nd level, CR 1/2 with no flying speed at 4th, CR 1 at 8th.
 *   Game statistics are replaced by the beast's, but Intelligence, Wisdom and Charisma stay, and you keep your skill and saving
 *   throw proficiencies, using the beast's bonus where it has the same proficiency with a higher bonus. You take the beast's hit
 *   points; on reverting you return to the hit points you had. Reverting because the form dropped to 0 hit points carries the excess
 *   damage over to the normal form, which is not knocked out unless that damage reduces it to 0. You revert automatically when you
 *   fall unconscious, drop to 0 hit points or die, and can revert early as a bonus action. You can't cast spells. Special senses
 *   (darkvision) work only if the new form has them. Class and race features stay.
 * - Beast Spells (PHB p.67, 18th level): cast druid spells in any Wild Shape form, but no material components.
 *   Archdruid (PHB p.68, 20th level): Wild Shape without limit; ignore material components that have no cost and aren't consumed.
 * - Circle of the Moon (PHB p.69): Combat Wild Shape (Wild Shape as a bonus action; while transformed, a bonus action and a spell
 *   slot restore 1d8 hit points per slot level), Circle Forms (CR 1 at 2nd level, CR = druid level / 3 rounded down from 6th, other
 *   limits still apply), Primal Strike (6th: beast-form attacks count as magical), Elemental Wild Shape (10th: two uses at once for
 *   an air, earth, fire or water elemental).
 * - Circle of Spores, Symbiotic Entity (TCE p.37; GGR p.27 deals poison instead of necrotic): an action and a Wild Shape use give
 *   4 temporary hit points per druid level and an extra 1d6 damage on melee weapon hits for 10 minutes, until those temporary hit
 *   points are gone or Wild Shape is used again. Halo of Spores (a reaction) is not modelled, so its doubled die isn't either.
 * - Circle of Stars, Starry Form (TCE p.38-39): a bonus action and a Wild Shape use; 10 minutes; bright light 10 ft, dim 10 ft more;
 *   ends when incapacitated. Archer: on activation and as a bonus action later, a ranged spell attack within 60 ft for 1d8 + Wisdom
 *   radiant. Chalice: a slot spell that restores hit points also heals you or a creature within 30 ft for 1d8 + Wisdom. Dragon:
 *   Constitution saves to keep concentration treat a d20 of 9 or lower as 10. Twinkling Constellations (10th): 2d8, Dragon gives a
 *   20 ft fly speed, switch constellation each turn. Full of Stars (14th): resistance to bludgeoning, piercing and slashing.
 *
 * Not modelled (narrative or outside this engine): "a beast you have seen before" (every legal beast in the bestiary is offered),
 * equipment choices (gear always merges into the form, so a carried light goes out), speech and hand use, Halo of Spores,
 * Summon Wildfire Spirit, Wild Companion (find familiar) and the Dragon constellation's Intelligence/Wisdom checks.
 */
import type { Ability, Monster, Spell } from "../data/schema.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, alive, attackBlockedReason, effectiveSpeed, enemiesOf, healCombatant, isIncapacitated,
  isRechargeRoll, log, monsterAttackOptions, perDayCount, resolveAttack,
} from "./combat.js";
import { averageDice, roll } from "./dice.js";
import { type LightKind, distanceFeet, parseSenses } from "./environment.js";
import type { FeatureRow } from "./features.js";
import { SKILLS, abilityMod, crValue } from "./tables.js";

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };
const ABILITIES: readonly Ability[] = ["str", "dex", "con", "int", "wis", "cha"];
/** Combat rounds in an hour (6-second rounds) and in 10 minutes. */
const ROUNDS_PER_HOUR = 600;
const TEN_MINUTES = 100;
/** The four elementals of Elemental Wild Shape (PHB p.69). */
export const WILD_SHAPE_ELEMENTALS = ["Air Elemental", "Earth Elemental", "Fire Elemental", "Water Elemental"] as const;
export const CONSTELLATIONS = ["archer", "chalice", "dragon"] as const;
export type Constellation = (typeof CONSTELLATIONS)[number];

const tagValue = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
const usesLeft = (c: Combatant): number => c.uses["feat:Wild Shape"] ?? 0;
export const isShaped = (c: Combatant): boolean => c.wildShape !== undefined;
export const isMoonDruid = (c: Combatant): boolean => c.effects.includes("combat-wild-shape");

// ---------------------------------------------------------------- which forms

export interface ShapeLimits { maxCr: number; noFly: boolean; noSwim: boolean; elementals: boolean }

/** Beast Shapes table (PHB p.66) and Circle Forms (PHB p.69): the highest CR and movement limits at the combatant's druid level. */
export function shapeLimits(c: Combatant): ShapeLimits {
  const L = c.level;
  const noFly = L < 8;
  const noSwim = L < 4;
  const baseCr = L >= 8 ? 1 : L >= 4 ? 0.5 : 0.25;
  const maxCr = c.effects.includes("circle-forms") ? (L >= 6 ? Math.floor(L / 3) : 1) : baseCr;
  return { maxCr, noFly, noSwim, elementals: c.effects.includes("elemental-wild-shape") };
}

/** Stat blocks Wild Shape can never copy: swarms, Tasha's level-scaled summon blocks and the PHB appendix reprints of MM beasts. */
function isShapeCandidate(data: Ctx["data"], m: Monster): boolean {
  if (m.type.toLowerCase() !== "beast" || /^swarm of\b/i.test(m.name) || /^(beast of the|bestial spirit)/i.test(m.name)) return false;
  const reprint = /^(.*) \(player's handbook\)$/i.exec(m.name);
  return !(reprint && data.monsters.find(reprint[1] as string));
}

export interface BeastOption {
  name: string;
  cr: string;
  elemental: boolean;
  /** Wild Shape uses it costs (2 for an elemental). */
  cost: number;
  hp: number;
  ac: number;
  speed: string;
  /** Rough worth in a fight: expected damage per round against AC 13 plus staying power. */
  score: number;
}

const hitVs13 = (toHit: number): number => Math.min(0.95, Math.max(0.05, (21 - (13 - toHit)) / 20));
/** Expected damage per round of a stat block against AC 13 (its multiattack, or its best single attack). */
function roundDamage(opts: readonly AttackOption[]): number {
  const single = (o: AttackOption): number => (o.kind === "attack" ? hitVs13(o.toHit) * o.damage.reduce((s, d) => s + averageDice(d.dice), 0) : 0);
  const multi = opts.filter((o) => o.kind === "multiattack").map((o) => (o.plan ?? []).reduce((s, p) => s + p.count * single(opts.find((x) => x.name === p.option) as AttackOption), 0));
  return Math.max(0, ...multi, ...opts.map(single));
}

function speedText(m: Monster): string {
  return Object.entries(m.speed).filter(([k, v]) => k !== "hover" && v > 0).map(([k, v]) => (k === "walk" ? `${v} ft` : `${k} ${v}`)).join(", ");
}

function optionOf(m: Monster, elemental: boolean): BeastOption {
  const dpr = roundDamage(monsterAttackOptions(m));
  return { name: m.name, cr: m.cr, elemental, cost: elemental ? 2 : 1, hp: m.hp.average, ac: m.ac.value, speed: speedText(m), score: dpr * 3 + m.hp.average / 3 + (m.ac.value - 12) * 1.5 };
}

/**
 * Forms the druid may take now, best first (by `score`). `all` lists every legal form sorted by CR (highest first) then name;
 * otherwise a short list of the 8 most useful. Elementals appear only with Elemental Wild Shape and two uses left.
 */
export function beastOptions(ctx: Ctx, c: Combatant, all = false): BeastOption[] {
  const lim = shapeLimits(c);
  const out: BeastOption[] = [];
  for (const m of ctx.data.monsters.list()) {
    if (!isShapeCandidate(ctx.data, m)) continue;
    if (crValue(m.cr) > lim.maxCr) continue;
    if (lim.noFly && (m.speed["fly"] ?? 0) > 0) continue;
    if (lim.noSwim && (m.speed["swim"] ?? 0) > 0) continue;
    out.push(optionOf(m, false));
  }
  if (lim.elementals && (usesLeft(c) >= 2)) for (const n of WILD_SHAPE_ELEMENTALS) { const m = ctx.data.monsters.find(n); if (m) out.push(optionOf(m, true)); }
  if (all) return out.sort((a, b) => crValue(b.cr) - crValue(a.cr) || a.name.localeCompare(b.name));
  return out.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, 8);
}

/** Why `c` can't take form `name` (undefined when it can). Checks the table limits, not the action economy. */
export function shapeBlock(ctx: Ctx, c: Combatant, name: string): string | undefined {
  const m = ctx.data.monsters.find(name);
  if (!m) return `no stat block for ${name}`;
  const elemental = (WILD_SHAPE_ELEMENTALS as readonly string[]).includes(m.name);
  const lim = shapeLimits(c);
  if (elemental) {
    if (!lim.elementals) return "elementals need Elemental Wild Shape (Circle of the Moon, 10th level)";
    if (usesLeft(c) < 2) return "an elemental costs two uses of Wild Shape";
    return undefined;
  }
  if (!isShapeCandidate(ctx.data, m)) return `${m.name} is not a beast you can become`;
  if (crValue(m.cr) > lim.maxCr) return `${m.name} is CR ${m.cr}; your limit is CR ${crLabel(lim.maxCr)}`;
  if (lim.noFly && (m.speed["fly"] ?? 0) > 0) return `no flying forms before 8th level`;
  if (lim.noSwim && (m.speed["swim"] ?? 0) > 0) return `no swimming forms before 4th level`;
  return undefined;
}

export const crLabel = (cr: number): string => (cr === 0.25 ? "1/4" : cr === 0.5 ? "1/2" : cr === 0.125 ? "1/8" : String(cr));

// ---------------------------------------------------------------- transform and revert

function monsterSave(m: Monster, a: Ability): number | undefined {
  return m.saves[a] ?? m.saves[a.toUpperCase()] ?? m.saves[a[0]!.toUpperCase() + a.slice(1)];
}

/**
 * Replaces `c`'s game statistics with `beast`'s and keeps its own to restore (PHB p.67). Spends nothing and checks nothing: callers
 * (useWildShape) do. Ends Starry Form and Symbiotic Entity, which end when Wild Shape is used again.
 */
export function applyBeastForm(ctx: Ctx, s: CombatState, c: Combatant, m: Monster): void {
  endStarryForm(s, c, "");
  endSymbiotic(s, c, "");
  const elemental = (WILD_SHAPE_ELEMENTALS as readonly string[]).includes(m.name);
  c.wildShape = {
    form: m.name, elemental, untilRound: s.round + Math.floor(c.level / 2) * ROUNDS_PER_HOUR, addedUses: [],
    normal: {
      size: c.size, ac: c.ac, hp: c.hp, maxHp: c.maxHp, abilities: { ...c.abilities }, saves: { ...c.saves }, skills: { ...c.skills }, senses: { ...c.senses },
      speed: c.speed, flySpeed: c.flySpeed, swimSpeed: c.swimSpeed, flying: c.flying, attacks: c.attacks, resist: [...c.resist], vuln: [...c.vuln],
      immune: [...c.immune], conditionImmune: [...c.conditionImmune], ...(c.light ? { light: { ...c.light } } : {}),
    },
  };
  const normal = c.wildShape.normal;
  // Strength, Dexterity and Constitution become the beast's; Intelligence, Wisdom and Charisma stay.
  const abilities = { ...c.abilities, str: m.abilities.str, dex: m.abilities.dex, con: m.abilities.con };
  // Keep your save/skill proficiencies (your proficiency part over the ability modifier), gain the beast's, use the higher bonus.
  const saves = {} as Record<Ability, number>;
  for (const a of ABILITIES) {
    const own = abilityMod(abilities[a]) + ((normal.saves[a] ?? 0) - abilityMod(normal.abilities[a]));
    const theirs = monsterSave(m, a);
    saves[a] = theirs === undefined ? own : Math.max(own, theirs);
  }
  const given = new Map(Object.entries(m.skills).map(([k, v]) => [k.toLowerCase(), v]));
  const skills: Record<string, number> = {};
  for (const [k, ab] of Object.entries(SKILLS)) {
    const own = abilityMod(abilities[ab]) + ((normal.skills[k] ?? 0) - abilityMod(normal.abilities[ab]));
    const theirs = given.get(k);
    skills[k] = theirs === undefined ? own : Math.max(own, theirs);
  }
  const primal = c.effects.includes("primal-strike");
  const fly = m.speed["fly"] ?? 0;
  const walk = m.speed["walk"] ?? 0;
  const lower = (l: readonly string[]): string[] => l.map((x) => x.toLowerCase());
  c.size = String(m.size).toLowerCase();
  c.ac = m.ac.value;
  c.hp = m.hp.average;
  c.maxHp = m.hp.average;
  c.abilities = abilities;
  c.saves = saves;
  c.skills = skills;
  c.senses = parseSenses(m.senses);
  // A flying beast moves by air (the engine keeps one movement pool); a walker with a weak fly speed still walks.
  c.speed = walk > 0 ? walk : fly;
  c.flySpeed = fly;
  c.swimSpeed = m.speed["swim"] ?? 0;
  c.flying = fly > 0 && fly > walk;
  c.attacks = monsterAttackOptions(m).map((o) => (primal ? { ...o, magical: true } : o));
  // Racial resistances and immunities are features you keep; the beast's own are added.
  c.resist = [...new Set([...normal.resist, ...lower(m.resistances)])];
  c.vuln = lower(m.vulnerabilities);
  c.immune = [...new Set([...normal.immune, ...lower(m.immunities)])];
  c.conditionImmune = [...new Set([...normal.conditionImmune, ...lower(m.conditionImmunities)])];
  // Gear merges into the form and has no effect until you leave it: a carried light goes out.
  delete c.light;
  for (const a of c.attacks) {
    const key = isRechargeRoll(a.recharge) ? `recharge:${a.name}` : a.recharge ? `limited:${a.name}` : undefined;
    if (!key || c.uses[key] !== undefined) continue;
    c.uses[key] = isRechargeRoll(a.recharge) ? 1 : perDayCount(String(a.recharge));
    c.wildShape.addedUses.push(key);
  }
  c.turn.movement = Math.min(c.turn.movement, effectiveSpeed(c));
}

/**
 * Returns `c` to its normal form with the hit points it had before transforming (PHB p.67). `s` may be omitted when no battle log is
 * at hand (an unconscious condition applied from outside a turn). No-op when `c` is not transformed.
 */
export function revertWildShape(s: CombatState | undefined, c: Combatant, why: string): void {
  const ws = c.wildShape;
  if (!ws) return;
  const n = ws.normal;
  c.size = n.size; c.ac = n.ac; c.hp = n.hp; c.maxHp = n.maxHp; c.abilities = { ...n.abilities }; c.saves = { ...n.saves }; c.skills = { ...n.skills };
  c.senses = { ...n.senses }; c.speed = n.speed; c.flySpeed = n.flySpeed; c.swimSpeed = n.swimSpeed; c.flying = n.flying; c.attacks = n.attacks;
  c.resist = [...n.resist]; c.vuln = [...n.vuln]; c.immune = [...n.immune]; c.conditionImmune = [...n.conditionImmune];
  if (n.light) c.light = { ...n.light }; else delete c.light;
  for (const k of ws.addedUses) delete c.uses[k];
  delete c.wildShape;
  c.turn.movement = Math.min(c.turn.movement, Math.max(0, effectiveSpeed(c)));
  if (s) log(s, `${c.name} returns to their normal form${why ? ` (${why})` : ""} (${c.hp}/${c.maxHp} HP).`, "condition");
}

/** Why `c` can't cast `spell` because of its form (PHB p.67 Beast Spells, p.68 Archdruid), or undefined when the form allows it. */
export function formSpellBlock(c: Combatant, spell: Spell): string | undefined {
  if (!c.wildShape) return undefined;
  if (!c.effects.includes("beast-spells")) return "can't cast spells in beast form";
  const mat = spell.components.m;
  if (!mat) return undefined;
  if (c.effects.includes("archdruid") && !/\bgp\b|worth|consume/i.test(mat)) return undefined;
  return "no material components in beast form";
}

// ---------------------------------------------------------------- Symbiotic Entity, Starry Form

/** Ends Symbiotic Entity (its temporary hit points stay until lost). */
export function endSymbiotic(s: CombatState | undefined, c: Combatant, why: string): void {
  if (!c.effects.some((e) => e.startsWith("symbiotic:"))) return;
  c.effects = c.effects.filter((e) => !e.startsWith("symbiotic:") && !e.startsWith("symbiotic-until:"));
  if (s && why) log(s, `${c.name}'s Symbiotic Entity fades (${why}).`, "condition");
}

/** Damage type of Symbiotic Entity's extra melee damage while it is active, if it is. */
export const symbioticType = (c: Combatant): string | undefined => tagValue(c, "symbiotic:");

export const starryConstellation = (c: Combatant): Constellation | undefined => tagValue(c, "starry:") as Constellation | undefined;

const STARRY_RESIST = ["bludgeoning (full of stars)", "piercing (full of stars)", "slashing (full of stars)"];
/** Starry Form's light: bright 10 ft and dim 10 ft more, the same radii as the "lava-glow" light kind (10 bright / 20 dim). */
const STARRY_LIGHT: LightKind = "lava-glow";

/** Ends Starry Form: its light, resistances and constellation go. */
export function endStarryForm(s: CombatState | undefined, c: Combatant, why: string): void {
  if (!starryConstellation(c)) return;
  const prev = tagValue(c, "starry-light:");
  if (prev === "none" || prev === undefined) delete c.light;
  else { const [kind, lit] = prev.split("|"); c.light = { kind: kind as LightKind, lit: lit === "1" }; }
  const fly = tagValue(c, "starry-fly:");
  if (fly !== undefined) c.flySpeed = Number(fly);
  c.resist = c.resist.filter((r) => !STARRY_RESIST.includes(r));
  c.effects = c.effects.filter((e) => !e.startsWith("starry:") && !e.startsWith("starry-until:") && !e.startsWith("starry-light:") && !e.startsWith("starry-fly:"));
  if (s && why) log(s, `${c.name}'s starry form fades (${why}).`, "condition");
}

function setConstellation(c: Combatant, k: Constellation): void {
  c.effects = c.effects.filter((e) => !e.startsWith("starry:"));
  c.effects.push(`starry:${k}`);
  // Twinkling Constellations (TCE p.39): the Dragon gives a 20 ft flying speed (hover). Movement in this engine stays one pool.
  const base = tagValue(c, "starry-fly:");
  if (base !== undefined) c.flySpeed = k === "dragon" && c.effects.includes("twinkling-constellations") ? Math.max(Number(base), 20) : Number(base);
}

function startStarryForm(s: CombatState, c: Combatant, k: Constellation): void {
  endStarryForm(s, c, "");
  c.effects.push(`starry-until:${s.round + TEN_MINUTES}`, `starry-light:${c.light ? `${c.light.kind}|${c.light.lit ? 1 : 0}` : "none"}`, `starry-fly:${c.flySpeed}`);
  c.light = { kind: STARRY_LIGHT, lit: true };
  if (c.effects.includes("full-of-stars")) c.resist.push(...STARRY_RESIST);
  setConstellation(c, k);
}

const starDice = (c: Combatant): string => (c.effects.includes("twinkling-constellations") ? "2d8" : "1d8");

/** The Archer's luminous arrow as an attack option: ranged spell attack, 60 ft, 1d8 (2d8 from 10th) + Wisdom radiant. */
export function luminousArrow(c: Combatant): AttackOption {
  const wis = abilityMod(c.abilities.wis);
  return {
    name: "Luminous Arrow", kind: "attack", melee: false, ranged: true, reach: 0, rangeNormal: 60, rangeLong: 60,
    toHit: c.spellAttack ?? c.proficiency + wis, damage: [{ dice: `${starDice(c)}${wis === 0 ? "" : wis > 0 ? `+${wis}` : `${wis}`}`, type: "radiant" }], magical: true,
  };
}

/** Chalice: after a slot spell restores hit points, the caster or a creature within 30 ft regains 1d8 (2d8) + Wisdom. */
export function chaliceHeal(ctx: Ctx, s: CombatState, caster: Combatant): void {
  if (starryConstellation(caster) !== "chalice" || isIncapacitated(caster)) return;
  const who = s.combatants.filter((x) => x.side === caster.side && alive(x) && x.hp < x.maxHp && distanceFeet(x.pos, caster.pos) <= 30)
    .sort((a, b) => (a.hp / a.maxHp) - (b.hp / b.maxHp))[0] ?? caster;
  const r = roll(starDice(caster), ctx.rng);
  const wis = abilityMod(caster.abilities.wis);
  log(s, `The chalice on ${caster.name} spills over onto ${who.name}.`, "heal", [{ kind: "damage", label: "Chalice healing", sides: 8, dice: [...r.rolls], kept: [...r.rolls], modifier: wis, total: r.total + wis, outcome: "info" }]);
  healCombatant(s, who, Math.max(0, r.total + wis));
}

// ---------------------------------------------------------------- turn start

/** Durations (Wild Shape hours, 10-minute Starry Form and Symbiotic Entity) and Starry Form's end on incapacitation. */
export function formsTurnStart(s: CombatState, c: Combatant): void {
  if (c.wildShape && s.round > c.wildShape.untilRound) revertWildShape(s, c, "the hours run out");
  const until = (p: string): number => Number(tagValue(c, p) ?? Infinity);
  if (starryConstellation(c) && (s.round > until("starry-until:") || isIncapacitated(c))) endStarryForm(s, c, isIncapacitated(c) ? "incapacitated" : "ten minutes pass");
  if (symbioticType(c) && s.round > until("symbiotic-until:")) endSymbiotic(s, c, "ten minutes pass");
}

/** Hooks for a condition being applied: unconsciousness ends Wild Shape; any incapacitation ends Starry Form. */
export function formsOnCondition(c: Combatant, name: string): void {
  if (name === "unconscious") revertWildShape(undefined, c, "");
  if (["incapacitated", "paralyzed", "stunned", "unconscious", "petrified"].includes(name)) endStarryForm(undefined, c, "");
}

// ---------------------------------------------------------------- feature rows

type Why = (...checks: [boolean, string][]) => string | undefined;

/** Feature menu rows for Wild Shape and the circle features that spend it. */
export function wildShapeRows(ctx: Ctx, s: CombatState, c: Combatant, why: Why): FeatureRow[] {
  if (c.uses["feat:Wild Shape"] === undefined) return [];
  const rows: FeatureRow[] = [];
  const t = c.turn;
  const n = usesLeft(c);
  const moon = isMoonDruid(c);
  const cost = moon ? "bonus" : "action";
  const econ: [boolean, string] = moon ? [t.bonus, "no bonus action left"] : [t.action, "no action left"];
  const left = c.effects.includes("archdruid") ? "unlimited" : `${n} left`;
  const lim = shapeLimits(c);
  if (c.wildShape) {
    rows.push({ id: "revert", name: `Revert from ${c.wildShape.form} form`, cost: "bonus", target: "none", detail: `back to ${c.wildShape.normal.hp}/${c.wildShape.normal.maxHp} HP`, blocked: why([t.bonus, "no bonus action left"]) });
    if (moon) c.slots.forEach((k, i) => {
      if (k <= 0) return;
      rows.push({ id: `moon-heal-${i + 1}`, name: `Combat Wild Shape: level ${i + 1} slot`, cost: "bonus", target: "none", detail: `regain ${i + 1}d8 HP (${k} slot${k > 1 ? "s" : ""})`, blocked: why([t.bonus, "no bonus action left"], [c.hp < c.maxHp, "already at full HP"]) });
    });
    for (const a of c.attacks.filter((o) => o.kind === "save" && o.save)) {
      const block = isRechargeRoll(a.recharge) ? ((c.uses[`recharge:${a.name}`] ?? 1) > 0 ? undefined : "not recharged") : a.recharge && (c.uses[`limited:${a.name}`] ?? 1) <= 0 ? "no uses left" : undefined;
      rows.push({ id: `form-ability:${a.name}`, name: a.name, cost: "action", target: "point", detail: `${a.damage.map((d) => `${d.dice} ${d.type}`).join(" + ") || "no damage"}, DC ${a.save?.dc} ${a.save?.ability.toUpperCase()}`, blocked: why([t.action, "no action left"], [block === undefined, block ?? ""]) });
    }
  } else {
    rows.push({
      id: "wild-shape", name: "Wild Shape", cost, target: "beast",
      detail: `beast up to CR ${crLabel(lim.maxCr)}${lim.noSwim ? ", no fly/swim" : lim.noFly ? ", no fly" : ""}${lim.elementals ? ", or an elemental for 2 uses" : ""} (${left})`,
      blocked: why(econ, [n > 0, "no uses left; they return on a short or long rest"]),
    });
  }
  if (c.effects.some((e) => e.startsWith("symbiotic-entity:"))) {
    const active = symbioticType(c) !== undefined;
    rows.push({ id: "symbiotic-entity", name: "Symbiotic Entity", cost: "action", target: "none", detail: `${4 * c.level} temp HP, melee weapon hits +1d6 ${tagValue(c, "symbiotic-entity:")} (${left})`, blocked: why([t.action, "no action left"], [n > 0, "no Wild Shape uses left"], [!active, "already active"], [!c.wildShape, "not while in beast form"]) });
  }
  if (c.effects.includes("starry-form")) {
    const k = starryConstellation(c);
    if (!k) {
      for (const x of CONSTELLATIONS) rows.push({ id: `starry-${x}`, name: `Starry Form: ${x[0]!.toUpperCase()}${x.slice(1)}`, cost: "bonus", target: "none", detail: STARRY_TEXT[x](c), blocked: why([t.bonus, "no bonus action left"], [n > 0, "no Wild Shape uses left"], [!c.wildShape, "not while in beast form"]) });
    } else {
      if (k === "archer") {
        const free = c.flags.includes("turn:starry-arrow");
        rows.push({ id: "starry-arrow", name: "Luminous Arrow", cost: free ? "free" : "bonus", target: "foe", detail: `ranged spell attack, ${starDice(c)}+Wis radiant, 60 ft`, blocked: why(free ? [true, ""] : [t.bonus, "no bonus action left"], [featureTargetsArrow(s, c).length > 0, "no foe within 60 ft"]) });
      }
      if (c.effects.includes("twinkling-constellations")) for (const x of CONSTELLATIONS) if (x !== k) {
        rows.push({ id: `starry-switch-${x}`, name: `Starry Form: switch to ${x[0]!.toUpperCase()}${x.slice(1)}`, cost: "free", target: "none", detail: STARRY_TEXT[x](c), blocked: why([!c.flags.includes("turn:starry-switched"), "once per turn"]) });
      }
      rows.push({ id: "starry-dismiss", name: "Dismiss Starry Form", cost: "free", target: "none", detail: `${k} constellation`, blocked: why() });
    }
  }
  return rows;
}

const STARRY_TEXT: Record<Constellation, (c: Combatant) => string> = {
  archer: (c) => `shine; bonus-action arrow ${starDice(c)}+Wis radiant at 60 ft`,
  chalice: (c) => `shine; slot healing spells also heal ${starDice(c)}+Wis within 30 ft`,
  dragon: (c) => `shine; concentration saves treat 9 or lower as 10${c.effects.includes("twinkling-constellations") ? ", fly 20 ft" : ""}`,
};

/** Foes the Luminous Arrow can hit right now. */
export function featureTargetsArrow(s: CombatState, c: Combatant): Combatant[] {
  const o = luminousArrow(c);
  return enemiesOf(s, c).filter((e) => alive(e) && attackBlockedReason(s, c, e, o) === null);
}

/** Carries out a row of wildShapeRows (the row has been checked usable). Returns false when `id` is not one of these features. */
export function useWildShapeFeature(ctx: Ctx, s: CombatState, c: Combatant, id: string, row: FeatureRow, aim: { targetId?: string; beast?: string }): boolean {
  const pay = (): void => { if (row.cost === "action") c.turn.action = false; else if (row.cost === "bonus") c.turn.bonus = false; };
  const spendUses = (k: number): void => {
    if (c.effects.includes("archdruid")) return;
    need(usesLeft(c) >= k, `${c.name} has no Wild Shape uses left`);
    c.uses["feat:Wild Shape"] = usesLeft(c) - k;
  };
  if (id === "wild-shape") {
    need(aim.beast !== undefined, "Wild Shape needs a form");
    const m = ctx.data.monsters.find(aim.beast as string);
    const block = shapeBlock(ctx, c, aim.beast as string);
    need(block === undefined && m !== undefined, `Wild Shape: ${block ?? "unknown form"}`);
    const beast = m as Monster;
    spendUses((WILD_SHAPE_ELEMENTALS as readonly string[]).includes(beast.name) ? 2 : 1);
    pay();
    applyBeastForm(ctx, s, c, beast);
    log(s, `${c.name} shifts into the shape of ${/^[aeiou]/i.test(beast.name) ? "an" : "a"} ${beast.name.toLowerCase()} (Wild Shape, ${c.hp} HP).`, "spell");
    return true;
  }
  if (id === "revert") { pay(); revertWildShape(s, c, "by choice"); return true; }
  const heal = /^moon-heal-(\d)$/.exec(id);
  if (heal) {
    const lvl = Number(heal[1]);
    need((c.slots[lvl - 1] ?? 0) > 0, `no level ${lvl} slot left`);
    pay();
    c.slots[lvl - 1] = (c.slots[lvl - 1] as number) - 1;
    const r = roll(`${lvl}d8`, ctx.rng);
    log(s, `${c.name} burns a level ${lvl} slot to knit the beast's wounds (Combat Wild Shape).`, "heal", [{ kind: "damage", label: "Combat Wild Shape", sides: 8, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
    healCombatant(s, c, r.total);
    return true;
  }
  if (id === "symbiotic-entity") {
    spendUses(1); pay();
    const type = tagValue(c, "symbiotic-entity:") ?? "necrotic";
    c.effects.push(`symbiotic:${type}`, `symbiotic-until:${s.round + TEN_MINUTES}`);
    // Temporary hit points don't stack: keep the higher.
    c.temp = Math.max(c.temp, 4 * c.level);
    log(s, `${c.name} awakens the spores within (Symbiotic Entity, ${c.temp} temporary HP).`, "spell");
    return true;
  }
  const starry = /^starry-(archer|chalice|dragon)$/.exec(id);
  if (starry) {
    spendUses(1); pay();
    const k = starry[1] as Constellation;
    startStarryForm(s, c, k);
    if (k === "archer") c.flags.push("turn:starry-arrow");
    log(s, `${c.name} takes on a starry form: the ${k} glimmers.`, "spell");
    return true;
  }
  if (id === "starry-arrow") {
    const target = enemiesOf(s, c).find((e) => e.id === aim.targetId);
    need(target !== undefined && featureTargetsArrow(s, c).some((x) => x.id === target.id), "Luminous Arrow needs a foe within 60 ft");
    if (c.flags.includes("turn:starry-arrow")) c.flags = c.flags.filter((f) => f !== "turn:starry-arrow"); else pay();
    resolveAttack(ctx, s, c, target as Combatant, luminousArrow(c));
    return true;
  }
  const sw = /^starry-switch-(archer|chalice|dragon)$/.exec(id);
  if (sw) {
    setConstellation(c, sw[1] as Constellation);
    c.flags.push("turn:starry-switched");
    log(s, `The ${sw[1]} now glimmers on ${c.name}.`, "spell");
    return true;
  }
  if (id === "starry-dismiss") { endStarryForm(s, c, "dismissed"); return true; }
  if (id.startsWith("form-ability:")) return false;
  return false;
}

// ---------------------------------------------------------------- companion tactics

const feetTo = (a: Combatant, b: Combatant): number => distanceFeet(a.pos, b.pos);

/** The best form for a fight: the highest-scoring legal form (an elemental counts its two uses). */
export function bestForm(ctx: Ctx, c: Combatant): BeastOption | undefined {
  return beastOptions(ctx, c)[0];
}

/**
 * Companion use of Wild Shape before acting. Moon druids heal the beast with a slot when it is badly hurt, and shape into the best
 * legal form (a bonus action) once foes are within 120 ft or they are bloodied; other druids keep to their spells and shape only when out of
 * slots and hurt with a foe close. Spores druids awaken Symbiotic Entity, Stars druids take the Archer, when foes draw near.
 * Returns true when the action was spent.
 */
export function aiWildShapeBefore(ctx: Ctx, s: CombatState, c: Combatant, usable: (id: string) => boolean, use: (id: string, aim?: { beast?: string; targetId?: string }) => boolean): boolean {
  if (c.uses["feat:Wild Shape"] === undefined) return false;
  const foes = enemiesOf(s, c).filter((e) => e.hp > 0);
  const near = (feet: number): boolean => foes.some((e) => feetTo(c, e) <= feet);
  if (c.wildShape) {
    if (c.hp <= c.maxHp * 0.4 && isMoonDruid(c)) {
      const missing = c.maxHp - c.hp;
      const levels = c.slots.map((k, i) => (k > 0 ? i + 1 : 0)).filter((l) => l > 0 && usable(`moon-heal-${l}`));
      const pick = levels.find((l) => l * 4.5 >= missing * 0.5) ?? levels[levels.length - 1];
      if (pick) use(`moon-heal-${pick}`);
    }
    return false;
  }
  if (foes.length === 0) return false;
  const reach = c.turn.movement + 30;
  if (usable("wild-shape")) {
    const outOfSlots = c.slots.every((k) => k <= 0);
    const want = isMoonDruid(c) ? near(Math.max(120, reach + 30)) || c.hp <= c.maxHp / 2 : outOfSlots && c.hp <= c.maxHp / 2 && near(30) && !c.effects.some((e) => e.startsWith("starry:") || e.startsWith("symbiotic:"));
    const form = want ? bestForm(ctx, c) : undefined;
    if (form && use("wild-shape", { beast: form.name })) return !isMoonDruid(c);
  }
  if (usable("symbiotic-entity") && (near(reach + 30) || (c.hp <= c.maxHp / 2 && near(120))) && c.temp < 4 * c.level) { if (use("symbiotic-entity")) return true; }
  if (usable("starry-archer") && near(120)) use("starry-archer");
  return false;
}

/** Companion bonus-action use after acting: the Archer's Luminous Arrow at the weakest foe in range. */
export function aiWildShapeAfter(ctx: Ctx, s: CombatState, c: Combatant, usable: (id: string) => boolean, use: (id: string, aim?: { targetId?: string }) => boolean): void {
  void ctx;
  if (!usable("starry-arrow")) return;
  const t = featureTargetsArrow(s, c).sort((a, b) => a.hp - b.hp)[0];
  if (t) use("starry-arrow", { targetId: t.id });
}
