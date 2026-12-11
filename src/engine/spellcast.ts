/**
 * Spell casting on the battlefield, driven by the extracted spell entries.
 * One job: turn "caster casts spell X (at level N) on these targets / at this point" into resource spending, range/line-of-sight/area
 * validation, attack/save/damage/healing/condition resolution, and the lighting and terrain changes spells make.
 *
 * Mechanics come from `Spell.mechanics` (attack, save, damage, healing, area, scaling, conditions). Where a spell has effects the data
 * cannot express (summons, charms with long clauses, etc.) the cast still spends its resources and is flagged `narrativeOnly` so the
 * GM narrates the rest. A small set of well-known spells have dedicated handlers (see SPECIAL_SPELLS).
 */
import type { Ability, Spell } from "../data/schema.js";
import {
  type ActiveCondition, type AttackOption, type Combatant, type CombatState, type ConditionName, type Ctx, CONDITIONS, type DamagePart,
  addCondition, alive, applyDamage, attackModifiers, byId, canSee, coverFor, distance, endConcentration, healCombatant, isIncapacitated,
  log, parseRangeFeet, rollAndApplyDamage, rollSave, saveDamage, assertTurn, isRaging, type RollEvent, creatureType,
} from "./combat.js";
import { type AreaShape, FEET_PER_CELL, type Pos, addLight, areaCells, hasLineOfSight, lightOf, paintArea, posKey, samePos, type TerrainKind, inBounds, setTerrain, terrainAt, COVER_AC } from "./environment.js";
import { type FxImpact, type SpellFxEvent, emitFx } from "./fx.js";
import { hashSeed } from "./rng.js";
import { parseDice, roll, rollD20 } from "./dice.js";
import { riderSpec, riderTag } from "./riders.js";
import { abilityMod } from "./tables.js";
import { chaliceHeal, formSpellBlock } from "./wildshape.js";
import { castRangeFeet, carefulCount, empowerBudget, empowerRolls, extendedRounds, grantFor, knownMetamagic, sorceryPoints, validateMetamagic } from "./metamagic.js";
import { INVOCATION_SPELLS, TRANSMUTE_TYPES } from "./classOptions.js";
import { breakShadows, consumeAttackTags, curseOn, eldritchBlastDice, eldritchBlastHit, optionCurseDamage, optionWhenHit } from "./classCombat.js";
import { strokeOfLuck } from "./classFeatureCombat.js";
import { subAfterCast, subAfterRoll, subAttackWasted, subCastKind, subHealing, subOnHit, subSpellDamage, subSpellMaxDamage, subSpellSave, subToHit, subWhenHit, subSpellFails, subBeforeRoll, subPresetD20, subRedirectAttack, subCritRange } from "./subclass/index.js";
// Added for the Sorcerer (subclass/sorcerer.ts): reactions before a spell attack roll and hooks on a spell's dice.
import { subAttackMinD20, subSpellDice } from "./subclass/index.js";
import { late as sorcererLate } from "./subclass/sorcerer/late.js";
import type { DamageOptions } from "./combat.js";

/** Sorcerer: lets the subclass spellDice hooks see (and change) a spell's damage dice after any earlier reroll (Empowered Spell). */
function withSpellDice(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, target: Combatant, parts: readonly DamagePart[], o: DamageOptions): DamageOptions {
  const prev = o.rerollDice;
  return { ...o, rerollDice: (rolls, sides, i) => subSpellDice(ctx, s, caster, spell, { kind: "damage", rolls: prev ? prev(rolls, sides, i) : rolls, sides, target, type: parts[i]?.type }) };
}

export interface CastRequest {
  spell: string;
  /** Slot level to spend (upcasting). Defaults to the spell's own level. Ignored for cantrips and innate casting. */
  slotLevel?: number;
  /** Chosen creature targets (combatant ids). */
  targetIds?: readonly string[];
  /** Chosen point (area origin, or aim direction for cones and lines). */
  point?: Pos;
  /** Sorcerer Metamagic options to apply ("Quickened Spell"); see metamagic.ts. */
  metamagic?: readonly string[];
  /** New damage type for Transmuted Spell. */
  transmute?: string;
}

export interface CastResult {
  spell: string;
  /** Slot level spent, or null when no slot was spent (cantrip / at-will / per-day). */
  slotUsed: number | null;
  /** Ids of creatures the spell was applied to. */
  affected: string[];
  /** True when the spell has effects beyond what was resolved here; the GM should narrate them. */
  narrativeOnly: boolean;
  /** Spell summary for the GM when narrativeOnly. */
  note?: string;
}

type CastKind = "action" | "bonus" | "reaction";

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };

/** Casting kind from the casting-time text. Throws for times longer than a turn (combat cannot fit them). */
export function castKind(spell: Spell): CastKind {
  const t = spell.castingTime.toLowerCase();
  if (t.startsWith("1 bonus")) return "bonus";
  if (t.startsWith("1 reaction")) return "reaction";
  if (t.startsWith("1 action")) return "action";
  throw new Error(`${spell.name} takes ${spell.castingTime} to cast; it cannot be cast in combat`);
}

export interface ParsedArea { shape: AreaShape; size: number; width: number; /** Area emanates from the caster rather than a chosen point. */ fromSelf: boolean }

/** Area of effect from the spell's mechanics.area text, or the parenthetical in its range ("Self (15-foot cone)"). Null when it has none. */
export function parseArea(spell: Spell): ParsedArea | null {
  const text = `${spell.mechanics.area ?? ""} ${spell.range}`.toLowerCase();
  const m = /(\d+)[- ]?(?:foot|feet|ft\.?)[- ](radius|sphere|cone|cube|line|square|emanation)/.exec(text) ?? /(radius|sphere|cone|cube|line)\s+(?:of\s+)?(\d+)[- ]?(?:foot|feet|ft)/.exec(text);
  if (!m) return null;
  const rawShape = (/^\d/.test(m[1] as string) ? m[2] : m[1]) as string;
  const size = Number(/^\d/.test(m[1] as string) ? m[1] : m[2]);
  const shape: AreaShape = rawShape === "cone" ? "cone" : rawShape === "line" ? "line" : rawShape === "cube" || rawShape === "square" ? "cube" : "sphere";
  const wm = /(\d+)[- ](?:foot|feet|ft)[- ]wide/.exec(text);
  const fromSelf = shape === "cone" || shape === "line" || spell.range.toLowerCase().startsWith("self");
  return { shape, size, width: wm ? Number(wm[1]) : FEET_PER_CELL, fromSelf };
}

/** Centre of a cube that originates from the caster: its near face touches the caster's cell, in the 8-way direction of `toward`. */
export function selfCubeCenter(from: Pos, toward: Pos, sizeFeet: number): Pos {
  const half = Math.max(0, Math.floor(sizeFeet / FEET_PER_CELL / 2));
  const dx = Math.sign(toward.x - from.x), dy = Math.sign(toward.y - from.y);
  return { x: from.x + dx * (half + 1), y: from.y + dy * (half + 1) };
}

/** Cantrip tier or upcast: the damage parts a cast of `spell` deals. Cantrip tiers are totals; slot dice are added to the first part. */
export function scaledDamage(spell: Spell, slotLevel: number, casterLevel: number): DamagePart[] {
  const base = (spell.mechanics.damage ?? []).map((d) => ({ dice: d.dice, type: String(d.type).toLowerCase() }));
  if (base.length === 0) return base;
  const sc = spell.mechanics.scaling;
  if (spell.level === 0 && sc?.cantripTiers) {
    const idx = casterLevel >= 17 ? 2 : casterLevel >= 11 ? 1 : casterLevel >= 5 ? 0 : -1;
    const tier = idx >= 0 ? sc.cantripTiers[idx] : undefined;
    if (tier) base[0] = { dice: tier, type: (base[0] as DamagePart).type };
  } else if (sc?.perSlotLevelDice && slotLevel > spell.level) {
    const extra = parseDice(sc.perSlotLevelDice);
    const n = slotLevel - spell.level;
    const first = parseDice((base[0] as DamagePart).dice);
    if (first.sides === extra.sides) base[0] = { dice: `${first.count + extra.count * n}d${first.sides}${first.modifier ? (first.modifier > 0 ? "+" : "") + first.modifier : ""}`, type: (base[0] as DamagePart).type };
    else base.push({ dice: `${extra.count * n}d${extra.sides}`, type: (base[0] as DamagePart).type });
  }
  return base;
}

/** Rounds a duration lasts, or undefined for instantaneous / until-dispelled. */
export function durationRounds(duration: string): number | undefined {
  const m = /(\d+)\s*(round|minute|hour|day)/i.exec(duration);
  if (!m) return undefined;
  const n = Number(m[1]);
  const unit = (m[2] as string).toLowerCase();
  return unit === "round" ? n : unit === "minute" ? n * 10 : unit === "hour" ? n * 600 : n * 14400;
}

// Read when called, not at load: subclass/monk casts spells with ki, so this module can load while combat.ts is still loading.
const isHarmful = (c: string): c is ConditionName => c !== "invisible" && (CONDITIONS as readonly string[]).includes(c);

/** The condition a failed save imposes: the first listed harmful one (spells list the alternatives their text offers). */
function imposedCondition(spell: Spell): ConditionName | undefined {
  return (spell.mechanics.conditions ?? []).map((c) => c.toLowerCase()).find(isHarmful);
}

function spellSaveEnds(spell: Spell): boolean {
  return /(end of each of (?:its|their|the target'?s) turns|repeat(?:s)? the (?:saving throw|save)|at the end of each)/i.test(`${spell.summary} ${spell.mechanics.saveEffect ?? ""}`);
}

// ---------------------------------------------------------------- resource checks

/** Where a cast's resource comes from. */
type Resource = { kind: "free"; level?: number } | { kind: "slot"; level: number; pool?: string } | { kind: "day"; key: string } | { kind: "pool"; pool: string };

/**
 * Resource for a cast, invocation grants first (PHB p.110-111): at will with no slot (cast at the level the invocation names), once
 * per long rest with a warlock slot, or once per long rest with no slot. Otherwise the normal slot / per-day rules.
 */
function resourceFor(caster: Combatant, spell: Spell, requestedSlot: number | undefined): Resource {
  const g = spell.level > 0 ? grantFor(caster, spell) : undefined;
  if (!g) return chooseResource(caster, spell, requestedSlot);
  if (g.mode === "atwill") return { kind: "free", level: g.level };
  const pool = g.pool as string;
  need((caster.uses[`feat:${pool}`] ?? 0) > 0, `${pool} is spent until a long rest`);
  if (g.mode === "free-once") return { kind: "pool", pool };
  const level = requestedSlot ?? caster.slots.findIndex((n, i) => n > 0 && i + 1 >= spell.level) + 1;
  need(level >= spell.level && (caster.slots[level - 1] ?? 0) > 0, `${caster.name} has no warlock slot left for ${spell.name}`);
  return { kind: "slot", level, pool };
}

function chooseResource(caster: Combatant, spell: Spell, requestedSlot: number | undefined): Resource {
  if (spell.level === 0) return { kind: "free" };
  const dayKey = `day:${spell.name}`;
  const dayKeyCi = Object.keys(caster.uses).find((k) => k.toLowerCase() === dayKey.toLowerCase());
  if (caster.kind === "monster" && dayKeyCi && requestedSlot === undefined) {
    need((caster.uses[dayKeyCi] as number) > 0, `${caster.name} has no uses of ${spell.name} left today`);
    return { kind: "day", key: dayKeyCi };
  }
  const hasAnySlots = caster.slots.some((n) => n > 0) || caster.kind !== "monster";
  if (caster.kind === "monster" && !hasAnySlots) return { kind: "free" }; // innate at-will
  // With no slot named, the lowest slot that can hold the spell: a warlock's pact slots are all of one higher level (PHB p.107), and
  // anyone whose slots of the spell's own level are spent casts it with a higher one (PHB p.201).
  const lowest = caster.slots.findIndex((n, i) => n > 0 && i + 1 >= spell.level) + 1;
  const level = requestedSlot ?? (lowest > 0 ? lowest : spell.level);
  need(Number.isInteger(level) && level >= spell.level && level <= 9, `${spell.name} needs a slot of level ${spell.level} or higher`);
  need((caster.slots[level - 1] ?? 0) > 0, `${caster.name} has no level ${level} spell slot left`);
  return { kind: "slot", level };
}

/** True when `caster` could pay for `spell` right now (same rules `castSpell` enforces); spends nothing. */
export function canPayCast(caster: Combatant, spell: Spell, requestedSlot?: number): boolean {
  try { chooseResource(caster, spell, requestedSlot); return true; } catch (e) { if (e instanceof Error) return false; throw e; }
}

function spend(caster: Combatant, r: Resource): number | null {
  if ((r.kind === "slot" || r.kind === "pool") && r.pool) caster.uses[`feat:${r.pool}`] = (caster.uses[`feat:${r.pool}`] ?? 1) - 1;
  if (r.kind === "slot") { caster.slots[r.level - 1] = (caster.slots[r.level - 1] as number) - 1; return r.level; }
  if (r.kind === "day") caster.uses[r.key] = (caster.uses[r.key] as number) - 1;
  return null;
}

// ---------------------------------------------------------------- targeting

export interface Targeting { origin: Pos; cells: Pos[]; targets: Combatant[]; area: ParsedArea | null }

/**
 * Resolves who a cast would affect without spending anything. Validates range, line of sight, total cover and visibility.
 * Throws a descriptive Error when the request is illegal. Also used by the UI to preview areas.
 */
export function resolveTargeting(s: CombatState, caster: Combatant, spell: Spell, req: Pick<CastRequest, "targetIds" | "point">, opts: { metamagic?: readonly string[] } = {}): Targeting {
  // Distant Spell and Eldritch Spear change the range (metamagic.ts).
  const rangeFeet = castRangeFeet(caster, spell, opts.metamagic ?? []);
  const area = parseArea(spell);
  const ids = req.targetIds ?? [];
  if (area) {
    const aim = req.point ?? (ids[0] ? byId(s, ids[0]).pos : undefined);
    need(aim !== undefined, `${spell.name} needs a target point`);
    const p = aim as Pos;
    need(inBounds(s.env, p), "target point outside the battlefield");
    let origin = caster.pos;
    if (!area.fromSelf) {
      origin = p;
      need(distance(caster.pos, p) <= rangeFeet, `target point is out of range (${distance(caster.pos, p)} ft; range ${rangeFeet} ft)`);
      need(hasLineOfSight(s.env, caster.pos, p) || samePos(caster.pos, p), "no line of sight to the target point");
    } else need(!samePos(caster.pos, p) || area.shape === "sphere", "pick a direction for the area");
    // A cube from Self (Thunderwave) sits against the caster, facing the chosen point, not centred on it.
    const center = area.fromSelf && area.shape === "cube" ? selfCubeCenter(caster.pos, p, area.size) : p;
    const cells = areaCells(s.env, area.shape, origin, center, area.size, area.width);
    const keys = new Set(cells.map(posKey));
    const targets = s.combatants.filter((c) => alive(c) && keys.has(posKey(c.pos)) && !(area.fromSelf && c.id === caster.id) && hasLineOfSight(s.env, origin, c.pos));
    return { origin, cells, targets, area };
  }
  if (rangeFeet === 0) return { origin: caster.pos, cells: [caster.pos], targets: [caster], area: null };
  need(ids.length > 0 || req.point !== undefined, `${spell.name} needs a target`);
  const targets = ids.map((id) => byId(s, id));
  for (const t of targets) {
    need(alive(t), `${t.name} is already dead`);
    if (t.id === caster.id) continue;
    const d = distance(caster.pos, t.pos);
    need(d <= rangeFeet, `${t.name} is out of range (${d} ft; range ${rangeFeet} ft)`);
    need(hasLineOfSight(s.env, caster.pos, t.pos), `no line of sight to ${t.name}`);
    need(coverFor(s, caster.pos, t) !== "total", `${t.name} has total cover`);
    need(canSee(s, caster, t), `${caster.name} cannot see ${t.name}`);
  }
  return { origin: caster.pos, cells: targets.map((t) => t.pos), targets, area: null };
}

// ---------------------------------------------------------------- special spells

const SPELL_TERRAIN: Record<string, TerrainKind> = {
  "fog cloud": "fog", "sleet storm": "ice", "grease": "ice", "web": "web", "entangle": "foliage", "create bonfire": "fire", "wall of fire": "fire", "stinking cloud": "fog",
  "darkness-terrain": "fog", "plant growth": "foliage", "wall of stone": "wall", "wall of ice": "wall", "wall of force": "wall", "wall of thorns": "foliage",
};

/** Lights/darkness cast on points or creatures. Returns true when handled. */
function castLightSpell(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, t: Targeting, req: CastRequest): boolean {
  const name = spell.name.toLowerCase();
  const id = `${name.replace(/\s+/g, "-")}-${caster.id}-${s.round}-${s.env.lights.length}`;
  if (name === "light") {
    const target = t.targets[0] ?? caster;
    if (target.side !== caster.side) {
      const r = rollSave(ctx, s, target, "dex", caster.spellDc ?? 10, { magic: true, label: `${target.name} DEX save vs Light` });
      if (r.success) return true;
    }
    target.light = { kind: "light-spell", lit: true };
    emitFx({ kind: "light", pos: { ...target.pos }, lightKind: "light-spell", on: true });
    log(s, `${target.name} glows with bright light.`, "spell");
    return true;
  }
  const point = req.point ?? t.targets[0]?.pos ?? caster.pos;
  if (name === "daylight") { addLight(s.env, lightOf("daylight", id, point)); emitFx({ kind: "light", pos: { ...point }, lightKind: "daylight", on: true }); log(s, `A sphere of daylight blazes at ${posKey(point)}.`, "spell"); return true; }
  if (name === "dancing lights" || name === "continual flame") {
    const kind = name === "continual flame" ? "torch" : "light-spell";
    addLight(s.env, lightOf(kind, id, point));
    emitFx({ kind: "light", pos: { ...point }, lightKind: kind, on: true });
    if (spell.concentration) caster.concentration = { spell: spell.name, targets: [], lights: [id] };
    log(s, `${spell.name}: light kindles at ${posKey(point)}.`, "spell");
    return true;
  }
  if (name === "darkness") {
    addLight(s.env, { id, pos: point, brightFeet: 15, dimFeet: 15, magicalDarkness: true });
    caster.concentration = { spell: spell.name, targets: [], lights: [id] };
    log(s, `Magical darkness fills the area at ${posKey(point)}.`, "spell");
    return true;
  }
  return false;
}

/** Multi-projectile spells that the generic mechanics cannot express: [count at base slot, extra per slot above, damage per hit, hits automatically]. */
const MULTI_PROJECTILE: Record<string, { base: number; perSlot: number; dice: string; type: string; autoHit: boolean }> = {
  "magic missile": { base: 3, perSlot: 1, dice: "1d4+1", type: "force", autoHit: true },
  "scorching ray": { base: 3, perSlot: 1, dice: "2d6", type: "fire", autoHit: false },
};

function castMultiProjectile(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, targets: Combatant[], slotLevel: number, mc: MetaCast = NO_META): boolean {
  const spec = MULTI_PROJECTILE[spell.name.toLowerCase()];
  if (!spec) return false;
  const count = spec.base + spec.perSlot * Math.max(0, slotLevel - spell.level);
  const type = mc.transmute && spec.type !== "force" ? mc.transmute : spec.type;
  for (let i = 0; i < count; i++) {
    const t = targets[i % targets.length] as Combatant;
    if (!alive(t)) continue;
    if (spec.autoHit) {
      log(s, `${caster.name}'s dart strikes ${t.name}.`, "spell");
      rollAndApplyDamage(ctx, s, caster, t, [{ dice: spec.dice, type }], false, true, spell.name, withSpellDice(ctx, s, caster, spell, t, [{ dice: spec.dice, type }], empowerOpt(ctx, mc)));
    } else castAttackRoll(ctx, s, caster, t, spell, [{ dice: spec.dice, type }], mc);
  }
  return true;
}

/**
 * Eldritch blast: beams scale with level (two at 5th, three at 11th, four at 17th), each a ranged spell attack of 1d10 force.
 * Agonizing Blast adds Cha mod to each beam; Repelling Blast, Grasp of Hadar and Lance of Lethargy ride on hits (classCombat.ts).
 */
function castEldritchBlast(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, targets: Combatant[], mc: MetaCast = NO_META): boolean {
  if (spell.name.toLowerCase() !== "eldritch blast") return false;
  const beams = caster.level >= 17 ? 4 : caster.level >= 11 ? 3 : caster.level >= 5 ? 2 : 1;
  for (let i = 0; i < beams; i++) {
    const t = targets[i % targets.length] as Combatant;
    if (alive(t) && castAttackRoll(ctx, s, caster, t, spell, [{ dice: eldritchBlastDice(caster), type: "force" }], mc)) eldritchBlastHit(s, caster, t);
  }
  return true;
}

// ---------------------------------------------------------------- metamagic on a casting

/** What the chosen Metamagic does to this casting while it resolves. */
interface MetaCast {
  chosen: readonly string[];
  /** Empowered Spell: dice left to reroll for the whole casting. */
  empower?: { left: number };
  /** Seeking Spell armed and not yet used. */
  seeking: boolean;
  transmute?: string;
  /** Careful Spell: creatures that automatically succeed. */
  careful: Set<string>;
  /** Heightened Spell: the creature with disadvantage on its first save. */
  heightened?: string;
  /** Range of the casting after Distant Spell / Eldritch Spear. */
  rangeFeet?: number;
}
const NO_META: MetaCast = { chosen: [], seeking: false, careful: new Set() };

const empowerOpt = (ctx: Ctx, mc: MetaCast): { rerollDice?: (rolls: number[], sides: number) => number[] } =>
  mc.empower ? { rerollDice: (rolls, sides) => empowerRolls(ctx.rng, rolls, sides, mc.empower as { left: number }) } : {};

/** Name of the invocation that grants `spell` to `caster` ("Chains of Carceri"), or "" when none. */
function grantSource(caster: Combatant, spell: Spell): string {
  const slugs = new Set(caster.effects.filter((e) => e.startsWith("inv:")).map((e) => e.slice(4)));
  const name = Object.entries(INVOCATION_SPELLS).find(([inv, g]) => g.spell.toLowerCase() === spell.name.toLowerCase() && slugs.has(inv.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")))?.[0];
  // A subclass grant (Star Map's free Guiding Bolt, subclass/druid.ts) names its pool.
  return name ?? grantFor(caster, spell)?.pool ?? "";
}

const TRANSMUTABLE = new Set<string>(TRANSMUTE_TYPES);

/**
 * Builds the per-casting Metamagic state. Careful Spell protects up to Cha mod (min 1) creatures on the caster's side among the
 * targets; Heightened Spell picks the hostile target with the most hit points (the one worth landing the spell on).
 */
function metaCastFor(s: CombatState, caster: Combatant, spell: Spell, chosen: readonly string[], transmute: string | undefined, t: Targeting): MetaCast {
  const mc: MetaCast = { chosen, seeking: chosen.includes("Seeking Spell"), careful: new Set(), rangeFeet: castRangeFeet(caster, spell, chosen) };
  if (chosen.includes("Empowered Spell")) mc.empower = { left: empowerBudget(caster) };
  if (chosen.includes("Transmuted Spell") && transmute) mc.transmute = transmute;
  if (chosen.includes("Careful Spell")) {
    const friends = t.targets.filter((x) => x.side === caster.side).sort((a, b) => (a.id === caster.id ? -1 : 0) - (b.id === caster.id ? -1 : 0) || a.hp - b.hp);
    for (const f of friends.slice(0, carefulCount(caster))) mc.careful.add(f.id);
  }
  if (chosen.includes("Heightened Spell")) {
    const foe = [...t.targets].filter((x) => x.side !== caster.side).sort((a, b) => b.hp - a.hp)[0] ?? t.targets[0];
    if (foe) mc.heightened = foe.id;
  }
  void s;
  return mc;
}

/** Empowered Spell on a pre-rolled damage expression (save spells roll once for every target). */
function empowerRoll(ctx: Ctx, mc: MetaCast, r: ReturnType<typeof roll>, dice: string): ReturnType<typeof roll> {
  const sides = parseDice(dice).sides;
  if (!mc.empower || sides <= 0) return r;
  const rolls = empowerRolls(ctx.rng, r.rolls, sides, mc.empower);
  return { ...r, rolls, total: rolls.reduce((a, b) => a + b, 0) + r.modifier };
}

// ---------------------------------------------------------------- generic resolution

/** One spell attack roll against `target`; damages on hit. Returns whether it hit. Seeking Spell rerolls a miss (2 sorcery points). */
function castAttackRoll(ctx: Ctx, s: CombatState, caster: Combatant, aimed: Combatant, spell: Spell, parts: readonly DamagePart[], mc: MetaCast = NO_META): boolean {
  const melee = spell.mechanics.attack === "melee";
  const range = mc.rangeFeet ?? castRangeFeet(caster, spell, []);
  const opt: AttackOption = {
    name: spell.name, kind: "attack", melee, ranged: !melee, reach: melee ? Math.max(5, mc.rangeFeet ?? 5) : 0, rangeNormal: melee ? 0 : range, rangeLong: melee ? 0 : range,
    toHit: caster.spellAttack ?? caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "int"]), damage: [...parts], magical: true,
  };
  // Instinctive Charm (PHB p.118) may divert the attack to another creature (subclass/wizard.ts).
  const target = subRedirectAttack(ctx, s, caster, aimed, opt);
  // Subclass effects that stop an attack before it is rolled (Unbreakable Majesty): the attack is wasted.
  const wasted = subAttackWasted(ctx, s, caster, target, opt);
  if (wasted) { log(s, `${caster.name}'s ${spell.name} attack on ${target.name} is wasted (${wasted}).`, "miss"); return false; }
  const m = attackModifiers(s, caster, target, opt);
  consumeAttackTags(caster, target);
  // Subclass reactions before the roll apply to spell attacks too (Warding Flare, Restore Balance, Trance of Order).
  subBeforeRoll(ctx, s, caster, target, opt, m);
  // Subclass bonuses to the attack roll (Sacred Weapon, Emboldening Bond...).
  opt.toHit += subToHit(ctx, s, caster, target, opt);
  // Hexblade's Curse (XGtE p.55): any attack roll against the cursed creature crits on a 19 or 20 (subclass critRange).
  const critMin = subCritRange(s, caster, target, opt);
  const mode = m.advantage && !m.disadvantage ? "advantage" : m.disadvantage && !m.advantage ? "disadvantage" : "normal";
  // Added for the Sorcerer: a d20 of 9 or lower counts as a 10 (Trance of Order).
  const floorD20 = (r: { kept: number; dice: readonly number[] }): { kept: number; dice: readonly number[] } => { const min = subAttackMinD20(s, caster, target, opt); return min > 0 && r.kept < min ? { ...r, kept: min } : r; };
  // Portent and Illusory Self (PHB p.116, p.118): a d20 set before the roll (subclass/wizard.ts).
  const preset = subPresetD20(ctx, s, caster, { kind: "attack", target, opt, mod: opt.toHit });
  let d: { kept: number; dice: readonly number[] } = floorD20(preset !== undefined ? { kept: preset, dice: [preset] } : rollD20(ctx.rng, mode));
  let total = d.kept + opt.toHit;
  const ac = target.ac + COVER_AC[m.cover];
  let hit = d.kept >= critMin || (d.kept !== 1 && total >= ac);
  let critCancelled = false;
  const afterRoll = (): void => {
    const rc = subAfterRoll(ctx, s, caster, target, opt, { d20: d.kept, total, ac, hit, crit: d.kept >= critMin });
    // Runic Shield (Fighter): the attacker rerolls the d20 and uses the new roll.
    if (rc.d20 !== undefined) { d = { kept: rc.d20, dice: [...d.dice, rc.d20] }; total = d.kept + opt.toHit; hit = d.kept >= critMin || (d.kept !== 1 && total >= ac); }
    if (rc.add) { total += rc.add; hit = d.kept >= critMin || (d.kept !== 1 && total >= ac); }
    if (rc.cancelCrit) critCancelled = true;
  };
  afterRoll();
  const evOf = (): RollEvent => ({
    kind: "attack", label: `${caster.name} → ${target.name} (${spell.name})`, sides: 20, dice: [...d.dice], kept: [d.kept], modifier: opt.toHit, total,
    against: { label: "AC", value: ac }, outcome: d.kept >= critMin ? "crit" : d.kept === 1 ? "fumble" : hit ? "hit" : "miss", ...(mode !== "normal" ? { mode } : {}),
  });
  if (!hit && mc.seeking && sorceryPoints(caster) >= 2) {
    // Seeking Spell (Tasha's p.66): after a miss, spend 2 sorcery points to reroll the d20 and use the new roll; once per casting.
    log(s, `${caster.name} casts ${spell.name} at ${target.name}: ${total} vs AC ${ac} — miss. Seeking Spell rerolls (2 sorcery points).`, "miss", [evOf()]);
    caster.uses["feat:Sorcery Points"] = sorceryPoints(caster) - 2;
    mc.seeking = false;
    d = floorD20(rollD20(ctx.rng));
    total = d.kept + opt.toHit;
    hit = d.kept >= critMin || (d.kept !== 1 && total >= ac);
    afterRoll();
  }
  // Stroke of Luck (PHB p.96): a miss becomes a hit, once per short rest.
  const lucky = !hit && strokeOfLuck(s, caster, target);
  if (lucky) hit = true;
  const crit = !critCancelled && (d.kept >= critMin || (hit && m.autoCrit));
  delete caster.hiddenStealth;
  log(s, `${caster.name} casts ${spell.name} at ${target.name}: ${total} vs AC ${ac} — ${hit ? (crit ? "CRITICAL HIT" : "hit") : "miss"}${lucky ? " (Stroke of Luck)" : ""}.`, hit ? "hit" : "miss", [evOf()]);
  let damage = 0;
  if (hit && parts.length > 0) {
    // Subclass additions to spell damage (Empowered Evocation, Potent Spellcasting...) and maximized dice (Destructive Wrath).
    const bonus = subSpellDamage(ctx, s, caster, spell, target, parts[0]?.type ?? "");
    const dealt = bonus > 0 ? parts.map((p, i) => (i === 0 ? { ...p, dice: `${p.dice}+${bonus}` } : p)) : parts;
    const o = empowerOpt(ctx, mc);
    if (subSpellMaxDamage(ctx, s, caster, spell, parts[0]?.type ?? "")) o.rerollDice = (rolls, sides) => rolls.map(() => sides);
    damage = rollAndApplyDamage(ctx, s, caster, target, dealt, crit, true, spell.name, withSpellDice(ctx, s, caster, spell, target, dealt, o));
  }
  // Hex (PHB p.251) adds to any attack that hits; Rebuke of the Talisman (XGtE p.57) answers any attack that hits its wearer.
  if (hit && alive(target)) optionCurseDamage(ctx, s, caster, target, opt, crit);
  // Subclass riders on a spell attack hit (Grave Domain's Path to the Grave, Hexblade's Curse...).
  if (hit && alive(target)) damage += subOnHit(ctx, s, caster, target, opt, { crit, total, meleeWeapon: false, halve: false, spell });
  if (hit) optionWhenHit(ctx, s, target, caster);
  if (hit) subWhenHit(ctx, s, caster, target, opt, { crit, total, meleeWeapon: false, halve: false, spell, damage });
  return hit;
}

function buffEffect(caster: Combatant, target: Combatant, spell: Spell): boolean {
  const name = spell.name.toLowerCase();
  const tag = (e: string): string => (spell.concentration ? `${e}@${caster.id}` : e);
  if (name === "bless") { target.effects.push(tag("bless")); return true; }
  if (name === "shield") { target.ac += 5; target.effects.push("ac+5:shield:until-turn"); return true; }
  if (name === "shield of faith") { target.ac += 2; target.effects.push(`ac+2:shield-of-faith@${caster.id}`); return true; }
  if (name === "mage armor") { const ac = 13 + abilityMod(target.abilities.dex); if (ac > target.ac) target.ac = ac; target.effects.push("mage-armor"); return true; }
  if (name === "faerie fire") { target.effects.push(tag("faerie-fire")); return true; }
  // Hex and Hunter's Mark (PHB p.251): the curse adds 1d6 to the caster's hits on the creature (combat.ts, classCombat.ts).
  if ((name === "hex" || name === "hunter's mark") && target.side !== caster.side) { curseOn(caster, target, name === "hex" ? "hex" : "mark"); return true; }
  return false;
}

/**
 * Queues the SpellFxEvent for a resolved cast. Pre: the cast has fully resolved. Post: one event; consumes no randomness.
 * Outcome per creature: the recorded one, else inferred from hit points (dead => killed, lost hp => hit, otherwise miss when it had a damage type, buffed when not).
 */
function emitSpellFx(
  s: CombatState, caster: Combatant, spell: Spell, t: Targeting, req: CastRequest,
  r: { slotLevel: number; damageType: string; heals: boolean; hpBefore: ReadonlyMap<string, number>; outcomes: ReadonlyMap<string, FxImpact["outcome"]> },
): void {
  const range = spell.range.toLowerCase();
  const shape: SpellFxEvent["shape"] = t.area ? t.area.shape : range.startsWith("touch") ? "touch" : t.targets.length === 0 || t.targets.every((x) => x.id === caster.id) ? "self" : "ray";
  const to = shape === "self" ? caster.pos : req.point ?? t.targets[0]?.pos ?? caster.pos;
  const impacts: FxImpact[] = t.targets.map((x) => {
    const recorded = r.outcomes.get(x.id);
    const down = x.dead || x.hp <= 0;
    const outcome: FxImpact["outcome"] = down && !r.heals ? "killed"
      : recorded ?? (r.damageType === "" ? "buffed" : x.hp < (r.hpBefore.get(x.id) ?? x.hp) ? "hit" : "miss");
    return { pos: { ...x.pos }, outcome };
  });
  emitFx({
    kind: "spell", spell: spell.name, school: spell.school.toLowerCase(), level: r.slotLevel, from: { ...caster.pos }, to: { ...to }, shape,
    cells: t.area ? t.cells.map((c) => ({ ...c })) : [], impacts, damageType: r.damageType.toLowerCase(), heals: r.heals,
    seed: hashSeed(`${spell.name}|${s.round}|${caster.id}|${t.targets.length}`),
  });
}

/**
 * Casts a spell in combat. Pre: it is the caster's turn (or the spell is a reaction), the spell is on the caster's spell list,
 * resources are available, and targets are legal; otherwise throws an Error describing why, spending nothing.
 * Post: action/bonus/reaction and slot (or per-day use) spent; effects applied; concentration tracked (a new concentration spell ends the old).
 */
export function castSpell(ctx: Ctx, s: CombatState, caster: Combatant, req: CastRequest): CastResult {
  const spell = ctx.data.spells.require(req.spell);
  const chosen = req.metamagic ?? [];
  // Quickened Spell (PHB p.102): a spell with a casting time of 1 action is cast as a bonus action.
  const kind: CastKind = chosen.includes("Quickened Spell") ? "bonus" : subCastKind(s, caster, spell, castKind(spell));
  if (kind !== "reaction") assertTurn(s, caster);
  need(!s.over, "combat is over");
  need(alive(caster), `${caster.name} is dead`);
  need(!isIncapacitated(caster), `${caster.name} cannot cast spells`);
  need(!isRaging(caster), `${caster.name} cannot cast spells while raging`);
  const formBlock = formSpellBlock(caster, spell);
  need(formBlock === undefined, `${caster.name} ${formBlock}`);
  need(caster.spells.some((n) => ctx.data.spells.find(n)?.name === spell.name), `${caster.name} does not know ${spell.name}`);
  if (kind === "action") need(caster.turn.action, "no action left");
  else if (kind === "bonus") need(caster.turn.bonus, "no bonus action left");
  else need(caster.turn.reaction, "no reaction left");
  if (caster.flags.includes("bonus-spell")) need(kind === "action" && spell.level === 0, "after a bonus-action spell only an action cantrip can be cast this turn");
  if (kind === "bonus") need(!caster.flags.includes("levelled-spell"), "cannot cast a bonus-action spell after casting a levelled spell this turn");
  const resource = resourceFor(caster, spell, req.slotLevel);
  const grant = spell.level > 0 ? grantFor(caster, spell) : undefined;
  const slotLevel = resource.kind === "slot" ? resource.level : resource.kind === "free" && resource.level ? resource.level : spell.level;
  const points = validateMetamagic(caster, spell, slotLevel, chosen, req.transmute);
  // Self-only invocation grants (Armor of Shadows, Fiendish Vigor...: "on yourself", PHB p.110-111) ignore any chosen target.
  const targeting: Targeting = grant?.self ? { origin: caster.pos, cells: [caster.pos], targets: [caster], area: null } : resolveTargeting(s, caster, spell, req, { metamagic: chosen });
  if (chosen.includes("Twinned Spell")) {
    // Twinned Spell (PHB p.102): the spell targets a second creature in range.
    need(new Set(targeting.targets.map((t) => t.id)).size === 2 && targeting.targets.length === 2, "Twinned Spell needs exactly two different targets");
  }
  if (grant && /chains of carceri/i.test(grantSource(caster, spell))) {
    // Chains of Carceri (PHB p.110): only a celestial, fiend or elemental, and never one already freed from it.
    for (const t of targeting.targets) {
      need(/celestial|fiend|elemental/.test(creatureType(ctx, t)), `Chains of Carceri only holds celestials, fiends or elementals`);
      need(!caster.effects.includes(`carceri:${t.id}`), `${t.name} has already been freed from Chains of Carceri`);
    }
  }

  // ---- commit
  if (kind === "action") caster.turn.action = false; else if (kind === "bonus") { caster.turn.bonus = false; caster.flags.push("bonus-spell"); } else caster.turn.reaction = false;
  if (kind === "action" && spell.level > 0) caster.flags.push("levelled-spell");
  const slotUsed = spend(caster, resource);
  if (points > 0) caster.uses["feat:Sorcery Points"] = sorceryPoints(caster) - points;
  // Speaking a verbal component gives a hidden caster away; Subtle Spell (PHB p.102) casts without it. A spell attack still reveals
  // the caster (castAttackRoll). One with Shadows ends on an action or a reaction, not a bonus action (XGtE p.57).
  if (spell.components.v && !chosen.includes("Subtle Spell")) delete caster.hiddenStealth;
  if (kind !== "bonus") breakShadows(s, caster, "casts a spell");
  if (spell.concentration && caster.concentration) endConcentration(s, caster);
  const upcast = slotUsed !== null && slotUsed > spell.level ? ` at level ${slotUsed}` : "";
  const metaNote = chosen.length > 0 ? ` (${chosen.map((n) => n === "Transmuted Spell" && req.transmute ? `${n}: ${req.transmute}` : n).join(", ")}${points > 0 ? `; ${points} sorcery point${points > 1 ? "s" : ""}` : ""})` : "";
  // A subclass grant has no invocation behind it (Grasping Tentacles, warlock.ts): its pool names it.
  const grantNote = grant ? ` via ${grantSource(caster, spell) || grant.pool || "a feature"}` : "";
  log(s, `${caster.name} casts ${spell.name}${upcast}${grantNote}${metaNote}.`, "spell");
  // A reaction that foils the spell once cast (Monster Slayer's Magic-User's Nemesis, subclass/ranger.ts): action and slot are wasted.
  if (subSpellFails(ctx, s, caster, spell)) return { spell: spell.name, slotUsed, affected: [], narrativeOnly: false };
  if (grant && /chains of carceri/i.test(grantSource(caster, spell))) for (const t of targeting.targets) caster.effects.push(`carceri:${t.id}`);
  const mc = metaCastFor(s, caster, spell, chosen, req.transmute, targeting);
  if (spell.concentration) caster.concentration = { spell: spell.name, targets: [] };
  if (riderSpec(spell.name)) {
    // A "next weapon hit" spell: nothing happens to anyone yet; the caster's next qualifying weapon attack carries it.
    const dc = caster.spellDc ?? 8 + caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "cha"]);
    caster.effects = caster.effects.filter((e) => !e.startsWith("rider:"));
    caster.effects.push(riderTag(spell.name, slotLevel, dc));
    if (spell.name.toLowerCase() === "zephyr strike") caster.turn.disengaged = true;
    log(s, `${caster.name}'s next ${riderSpec(spell.name)?.weapon === "ranged" ? "ranged " : riderSpec(spell.name)?.weapon === "melee" ? "melee " : ""}weapon hit will carry ${spell.name}.`, "spell");
    emitSpellFx(s, caster, spell, targeting, req, { slotLevel, damageType: "", heals: false, hpBefore: new Map(), outcomes: new Map() });
    return { spell: spell.name, slotUsed, affected: [], narrativeOnly: false };
  }
  const hostileTargets = targeting.targets;
  const affected: string[] = [];
  const m = spell.mechanics;
  const parts = scaledDamage(spell, slotLevel, caster.level).map((p) => (mc.transmute && TRANSMUTABLE.has(p.type) ? { ...p, type: mc.transmute } : p));
  const rounds = extendedRounds(durationRounds(spell.duration), chosen);
  let narrativeOnly = false;
  let heals = false;
  const outcomes = new Map<string, FxImpact["outcome"]>();
  const hpBefore = new Map(hostileTargets.map((t) => [t.id, t.hp] as const));

  const handledLight = castLightSpell(ctx, s, caster, spell, targeting, req);
  const terrain = SPELL_TERRAIN[spell.name.toLowerCase()];
  if (handledLight) { affected.push(...hostileTargets.map((t) => t.id)); }
  else if (castMultiProjectile(ctx, s, caster, spell, hostileTargets, slotLevel, mc) || castEldritchBlast(ctx, s, caster, spell, hostileTargets, mc)) { affected.push(...hostileTargets.map((t) => t.id)); }
  else if (spell.name.toLowerCase() === "false life") {
    // False Life (PHB p.240 per data): 1d4 + 4 temporary hit points, 5 more per slot level above 1st. Temporary HP do not stack.
    const r = roll("1d4", ctx.rng);
    const amount = r.total + 4 + 5 * Math.max(0, slotLevel - 1);
    const t = hostileTargets[0] ?? caster;
    log(s, `${t.name} gains ${amount} temporary hit points.`, "heal", [{ kind: "damage", label: "False Life", sides: 4, dice: [...r.rolls], kept: [...r.rolls], modifier: 4 + 5 * Math.max(0, slotLevel - 1), total: amount, outcome: "info" }]);
    if (amount > t.temp) t.temp = amount;
    affected.push(t.id);
  }
  else if (terrain && targeting.area) {
    const changed: Pos[] = [];
    const priors = new Set<TerrainKind>();
    for (const c of targeting.cells) if (terrain !== "wall" || !s.combatants.some((x) => alive(x) && samePos(x.pos, c))) {
      const prior = terrainAt(s.env, c);
      if (prior !== "wall") { setTerrain(s.env, c, terrain); changed.push({ ...c }); priors.add(prior); }
    }
    log(s, `The ground changes: ${spell.name} covers ${targeting.cells.length} cells.`, "spell");
    if (changed.length > 0) emitFx({ kind: "terrain", cells: changed, from: priors.size === 1 ? ([...priors][0] as TerrainKind) : "mixed", to: terrain, cause: `spell:${spell.name}`, seed: hashSeed(`${spell.name}|${s.round}|${caster.id}|terrain`) });
  } else if (m.attack) {
    for (const t of hostileTargets) { outcomes.set(t.id, castAttackRoll(ctx, s, caster, t, spell, parts, mc) ? "hit" : "miss"); affected.push(t.id); }
    if (parts.length === 0) narrativeOnly = true;
  } else if (m.save) {
    const dc = caster.spellDc ?? 8 + caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "int"]);
    const half = /half/i.test(m.saveEffect ?? "");
    const cond = imposedCondition(spell);
    if (parts.length === 0 && !cond) narrativeOnly = true;
    // Damage is rolled once per cast and shared by every target (5e: one roll for an area).
    const rolled = parts.map((p) => {
      const r = empowerRoll(ctx, mc, roll(p.dice, ctx.rng), p.dice);
      // Destructive Wrath (PHB p.62) and the like: maximum damage instead of rolling.
      if (subSpellMaxDamage(ctx, s, caster, spell, p.type) && r.rolls.length > 0) {
        const sides = parseDice(p.dice).sides;
        const rolls = subSpellDice(ctx, s, caster, spell, { kind: "damage", rolls: r.rolls.map(() => sides), sides, type: p.type });
        return { type: p.type, total: { ...r, rolls, total: rolls.reduce((a, b) => a + b, 0) + r.modifier } };
      }
      // Subclass dice hooks (Spell Bombardment: added for the Sorcerer).
      const sides = parseDice(p.dice).sides;
      if (sides > 0 && r.rolls.length > 0) {
        const rolls = subSpellDice(ctx, s, caster, spell, { kind: "damage", rolls: r.rolls, sides, type: p.type });
        return { type: p.type, total: { ...r, rolls, total: rolls.reduce((a, b) => a + b, 0) + r.modifier } };
      }
      return { type: p.type, total: r };
    });
    for (const t of hostileTargets) {
      let r: { success: boolean };
      // Subclass changes to this target's save (Sculpt Spells, Potent Cantrip, Magical Ambush...).
      const sc = subSpellSave(ctx, s, caster, spell, t);
      if (mc.careful.has(t.id) || sc.autoSuccess) {
        // Careful Spell (PHB p.102) and Sculpt Spells (PHB p.117): the chosen creature automatically succeeds on its saving throw.
        log(s, `${t.name} is shielded by ${mc.careful.has(t.id) ? "Careful Spell" : sc.note ?? "the caster's sculpting"} and automatically succeeds on the save.`, "spell");
        r = { success: true };
      } else r = rollSave(ctx, s, t, m.save as Ability, dc, { magic: true, coverFrom: targeting.area ? targeting.origin : undefined, label: `${t.name} ${(m.save as string).toUpperCase()} save vs ${spell.name}`, against: [...(cond ? [cond] : []), ...rolled.map((d) => d.type)], ...(mc.heightened === t.id || sc.disadvantage ? { disadvantage: true } : {}) });
      affected.push(t.id);
      outcomes.set(t.id, r.success ? "saved" : "failed-save");
      for (const d of rolled) {
        const first = rolled.indexOf(d) === 0;
        const base = d.total.total + (first ? subSpellDamage(ctx, s, caster, spell, t, d.type) : 0);
        const amount = r.success && sc.noneOnSuccess ? 0 : saveDamage(t, m.save as Ability, r.success, base, half || Boolean(sc.halfOnSuccess));
        if (amount > 0) {
          const sides = parseDice(parts[rolled.indexOf(d)]?.dice ?? "1d1").sides;
          log(s, `${spell.name} deals ${amount} ${d.type} to ${t.name}.`, "damage", sides > 0 ? [{ kind: "damage", label: `${spell.name} ${d.type}`, sides, dice: [...d.total.rolls], kept: [...d.total.rolls], modifier: d.total.modifier, total: d.total.total, outcome: "info" }] : undefined);
          applyDamage(ctx, s, t, amount, d.type, { magical: true, source: spell.name, by: caster });
        }
      }
      if (!r.success && cond && alive(t)) {
        const c: ActiveCondition = { name: cond, sourceId: caster.id };
        if (rounds !== undefined) c.expiresRound = s.round + rounds;
        if (spellSaveEnds(spell)) c.saveEnd = { ability: m.save as Ability, dc };
        if (addCondition(t, c)) { log(s, `${t.name} is ${cond}.`, "condition"); caster.concentration?.targets.push(t.id); }
      }
    }
  } else if (m.healing) {
    const healDice = scaleHealing(spell, slotLevel, m.healing);
    const mod = spell.level > 0 && parseDice(healDice).sides > 0 ? abilityMod(caster.abilities[caster.spellAbility ?? "wis"]) : 0;
    heals = true;
    for (const t of hostileTargets) {
      // Disciple of Life adds to the healing; Supreme Healing uses the dice's maximum (PHB p.60).
      const sh = subHealing(ctx, s, caster, spell, t, slotLevel);
      const rolled = roll(healDice, ctx.rng);
      const maxRolls = sh.max ? rolled.rolls.map(() => parseDice(healDice).sides) : undefined;
      const r0 = maxRolls ? { ...rolled, rolls: maxRolls, total: maxRolls.reduce((a, b) => a + b, 0) + rolled.modifier } : rolled;
      // Subclass dice hooks on healing (Empowered Healing: added for the Sorcerer).
      const hSides = parseDice(healDice).sides;
      const hRolls = hSides > 0 && r0.rolls.length > 0 ? subSpellDice(ctx, s, caster, spell, { kind: "healing", rolls: r0.rolls, sides: hSides, target: t }) : r0.rolls;
      const r = { ...r0, rolls: hRolls, total: hRolls.reduce((a, b) => a + b, 0) + r0.modifier };
      const amount = r.total + mod + sh.add;
      const sides = parseDice(healDice).sides;
      log(s, `${spell.name} restores ${amount} HP to ${t.name}.`, "heal", sides > 0 ? [{ kind: "damage", label: `${spell.name} healing`, sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier + mod, total: amount, outcome: "info" }] : undefined);
      healCombatant(s, t, amount);
      outcomes.set(t.id, "healed");
      affected.push(t.id);
    }
    if (slotUsed !== null && hostileTargets.length > 0) chaliceHeal(ctx, s, caster);
  } else {
    const buffed = hostileTargets.filter((t) => buffEffect(caster, t, spell));
    if (buffed.length > 0) {
      for (const t of buffed) { affected.push(t.id); outcomes.set(t.id, "buffed"); caster.concentration?.targets.push(t.id); }
      log(s, `${spell.name} takes hold on ${buffed.map((t) => t.name).join(", ")}.`, "spell");
    } else if (/invisib/i.test(spell.name)) {
      for (const t of hostileTargets) { addCondition(t, { name: "invisible", sourceId: caster.id, ...(rounds !== undefined ? { expiresRound: s.round + rounds } : {}) }); affected.push(t.id); caster.concentration?.targets.push(t.id); }
    } else narrativeOnly = true;
  }
  for (const id of affected) if (spell.concentration && caster.concentration && !caster.concentration.targets.includes(id) && id !== caster.id) caster.concentration.targets.push(id);
  const fxDamage = parts[0]?.type ?? MULTI_PROJECTILE[spell.name.toLowerCase()]?.type ?? (spell.name.toLowerCase() === "eldritch blast" ? "force" : "");
  emitSpellFx(s, caster, spell, targeting, req, { slotLevel: slotUsed ?? spell.level, damageType: fxDamage, heals, hpBefore, outcomes });
  // Subclass reactions to a finished cast (Arcane Deflection's limit, War Magic, Blessed Healer, Inspiring Smite...).
  subAfterCast(ctx, s, caster, spell, { slotLevel, targets: hostileTargets, kind, slotUsed });
  return { spell: spell.name, slotUsed, affected: [...new Set(affected)], narrativeOnly, ...(narrativeOnly ? { note: spell.summary } : {}) };
}

function scaleHealing(spell: Spell, slotLevel: number, base: string): string {
  const per = spell.mechanics.scaling?.perSlotLevelDice;
  if (!per || slotLevel <= spell.level) return base;
  const b = parseDice(base);
  const e = parseDice(per);
  if (b.sides !== e.sides) return base;
  const n = slotLevel - spell.level;
  return `${b.count + e.count * n}d${b.sides}${b.modifier ? (b.modifier > 0 ? "+" : "") + b.modifier : ""}`;
}

/** Spells `caster` can cast right now (resources and action economy permitting), for menus. */
export function castableSpells(ctx: Ctx, caster: Combatant): { name: string; level: number; usable: boolean; reason?: string; quicken?: boolean }[] {
  const out: { name: string; level: number; usable: boolean; reason?: string; quicken?: boolean }[] = [];
  // Quickened Spell (PHB p.102, 2 sorcery points) turns a 1-action spell into a bonus action once the action is gone.
  const canQuicken = knownMetamagic(caster).includes("Quickened Spell") && sorceryPoints(caster) >= 2 && caster.turn.bonus && !caster.flags.includes("bonus-spell") && !caster.flags.includes("levelled-spell");
  for (const n of caster.spells) {
    const sp = ctx.data.spells.find(n);
    if (!sp) continue;
    let reason: string | undefined;
    let quicken = false;
    try {
      const kind = castKind(sp);
      if (isRaging(caster)) reason = "raging";
      else if (formSpellBlock(caster, sp)) reason = "beast form";
      else if (kind === "action" && !caster.turn.action && !(canQuicken && sp.castingTime.trim().toLowerCase() === "1 action")) reason = "no action";
      else if (kind === "bonus" && !caster.turn.bonus) reason = "no bonus action";
      else if (kind === "reaction" && !caster.turn.reaction) reason = "no reaction";
      else resourceFor(caster, sp, undefined);
      if (reason === undefined && kind === "action" && !caster.turn.action) quicken = true;
    } catch (e) { reason = (e as Error).message; }
    out.push({ name: sp.name, level: sp.level, usable: reason === undefined, ...(reason ? { reason } : {}), ...(quicken ? { quicken: true } : {}) });
  }
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

// Added for the Sorcerer: hooks that cast spells (Psionic Sorcery, Eyes of the Dark) reach castSpell through this (subclass/sorcerer/late.ts).
sorcererLate.castSpell = castSpell as (...args: never[]) => unknown;
