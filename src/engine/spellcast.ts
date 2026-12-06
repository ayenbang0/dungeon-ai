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
  log, parseRangeFeet, rollAndApplyDamage, rollSave, saveDamage, assertTurn, isRaging, type RollEvent,
} from "./combat.js";
import { type AreaShape, FEET_PER_CELL, type Pos, addLight, areaCells, hasLineOfSight, lightOf, paintArea, posKey, samePos, type TerrainKind, inBounds, setTerrain, terrainAt, COVER_AC } from "./environment.js";
import { parseDice, roll, rollD20 } from "./dice.js";
import { riderSpec, riderTag } from "./riders.js";
import { abilityMod } from "./tables.js";

export interface CastRequest {
  spell: string;
  /** Slot level to spend (upcasting). Defaults to the spell's own level. Ignored for cantrips and innate casting. */
  slotLevel?: number;
  /** Chosen creature targets (combatant ids). */
  targetIds?: readonly string[];
  /** Chosen point (area origin, or aim direction for cones and lines). */
  point?: Pos;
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

const HARMFUL: readonly ConditionName[] = CONDITIONS.filter((c) => c !== "invisible");

/** The condition a failed save imposes: the first listed harmful one (spells list the alternatives their text offers). */
function imposedCondition(spell: Spell): ConditionName | undefined {
  return (spell.mechanics.conditions ?? []).map((c) => c.toLowerCase()).find((c): c is ConditionName => (HARMFUL as readonly string[]).includes(c));
}

function spellSaveEnds(spell: Spell): boolean {
  return /(end of each of (?:its|their|the target'?s) turns|repeat(?:s)? the (?:saving throw|save)|at the end of each)/i.test(`${spell.summary} ${spell.mechanics.saveEffect ?? ""}`);
}

// ---------------------------------------------------------------- resource checks

/** Where a cast's resource comes from. */
type Resource = { kind: "free" } | { kind: "slot"; level: number } | { kind: "day"; key: string };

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
  const level = requestedSlot ?? spell.level;
  need(Number.isInteger(level) && level >= spell.level && level <= 9, `${spell.name} needs a slot of level ${spell.level} or higher`);
  need((caster.slots[level - 1] ?? 0) > 0, `${caster.name} has no level ${level} spell slot left`);
  return { kind: "slot", level };
}

function spend(caster: Combatant, r: Resource): number | null {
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
export function resolveTargeting(s: CombatState, caster: Combatant, spell: Spell, req: Pick<CastRequest, "targetIds" | "point">): Targeting {
  const rangeFeet = parseRangeFeet(spell.range);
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
    const cells = areaCells(s.env, area.shape, origin, p, area.size, area.width);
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
    log(s, `${target.name} glows with bright light.`, "spell");
    return true;
  }
  const point = req.point ?? t.targets[0]?.pos ?? caster.pos;
  if (name === "daylight") { addLight(s.env, lightOf("daylight", id, point)); log(s, `A sphere of daylight blazes at ${posKey(point)}.`, "spell"); return true; }
  if (name === "dancing lights" || name === "continual flame") {
    addLight(s.env, lightOf(name === "continual flame" ? "torch" : "light-spell", id, point));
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

function castMultiProjectile(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, targets: Combatant[], slotLevel: number): boolean {
  const spec = MULTI_PROJECTILE[spell.name.toLowerCase()];
  if (!spec) return false;
  const count = spec.base + spec.perSlot * Math.max(0, slotLevel - spell.level);
  for (let i = 0; i < count; i++) {
    const t = targets[i % targets.length] as Combatant;
    if (!alive(t)) continue;
    if (spec.autoHit) {
      log(s, `${caster.name}'s dart strikes ${t.name}.`, "spell");
      rollAndApplyDamage(ctx, s, caster, t, [{ dice: spec.dice, type: spec.type }], false, true, spell.name);
    } else castAttackRoll(ctx, s, caster, t, spell, [{ dice: spec.dice, type: spec.type }]);
  }
  return true;
}

/** Eldritch blast: beams scale with level, each a ranged spell attack of 1d10 force. */
function castEldritchBlast(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, targets: Combatant[]): boolean {
  if (spell.name.toLowerCase() !== "eldritch blast") return false;
  const beams = caster.level >= 17 ? 4 : caster.level >= 11 ? 3 : caster.level >= 5 ? 2 : 1;
  for (let i = 0; i < beams; i++) {
    const t = targets[i % targets.length] as Combatant;
    if (alive(t)) castAttackRoll(ctx, s, caster, t, spell, [{ dice: "1d10", type: "force" }]);
  }
  return true;
}

// ---------------------------------------------------------------- generic resolution

/** One spell attack roll against `target`; damages on hit. Returns whether it hit. */
function castAttackRoll(ctx: Ctx, s: CombatState, caster: Combatant, target: Combatant, spell: Spell, parts: readonly DamagePart[]): boolean {
  const melee = spell.mechanics.attack === "melee";
  const opt: AttackOption = {
    name: spell.name, kind: "attack", melee, ranged: !melee, reach: melee ? 5 : 0, rangeNormal: melee ? 0 : parseRangeFeet(spell.range), rangeLong: melee ? 0 : parseRangeFeet(spell.range),
    toHit: caster.spellAttack ?? caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "int"]), damage: [...parts], magical: true,
  };
  const m = attackModifiers(s, caster, target, opt);
  const mode = m.advantage && !m.disadvantage ? "advantage" : m.disadvantage && !m.advantage ? "disadvantage" : "normal";
  const d = rollD20(ctx.rng, mode);
  const total = d.kept + opt.toHit;
  const ac = target.ac + COVER_AC[m.cover];
  const hit = d.kept === 20 || (d.kept !== 1 && total >= ac);
  const crit = d.kept === 20 || (hit && m.autoCrit);
  const ev: RollEvent = {
    kind: "attack", label: `${caster.name} → ${target.name} (${spell.name})`, sides: 20, dice: [...d.dice], kept: [d.kept], modifier: opt.toHit, total,
    against: { label: "AC", value: ac }, outcome: d.kept === 20 ? "crit" : d.kept === 1 ? "fumble" : hit ? "hit" : "miss", ...(mode !== "normal" ? { mode } : {}),
  };
  delete caster.hiddenStealth;
  log(s, `${caster.name} casts ${spell.name} at ${target.name}: ${total} vs AC ${ac} — ${hit ? (crit ? "CRITICAL HIT" : "hit") : "miss"}.`, hit ? "hit" : "miss", [ev]);
  if (hit && parts.length > 0) rollAndApplyDamage(ctx, s, caster, target, parts, crit, true, spell.name);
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
  return false;
}

/**
 * Casts a spell in combat. Pre: it is the caster's turn (or the spell is a reaction), the spell is on the caster's spell list,
 * resources are available, and targets are legal; otherwise throws an Error describing why, spending nothing.
 * Post: action/bonus/reaction and slot (or per-day use) spent; effects applied; concentration tracked (a new concentration spell ends the old).
 */
export function castSpell(ctx: Ctx, s: CombatState, caster: Combatant, req: CastRequest): CastResult {
  const spell = ctx.data.spells.require(req.spell);
  const kind = castKind(spell);
  if (kind !== "reaction") assertTurn(s, caster);
  need(!s.over, "combat is over");
  need(alive(caster), `${caster.name} is dead`);
  need(!isIncapacitated(caster), `${caster.name} cannot cast spells`);
  need(!isRaging(caster), `${caster.name} cannot cast spells while raging`);
  need(caster.spells.some((n) => ctx.data.spells.find(n)?.name === spell.name), `${caster.name} does not know ${spell.name}`);
  if (kind === "action") need(caster.turn.action, "no action left");
  else if (kind === "bonus") need(caster.turn.bonus, "no bonus action left");
  else need(caster.turn.reaction, "no reaction left");
  if (caster.flags.includes("bonus-spell")) need(kind === "action" && spell.level === 0, "after a bonus-action spell only an action cantrip can be cast this turn");
  if (kind === "bonus") need(!caster.flags.includes("levelled-spell"), "cannot cast a bonus-action spell after casting a levelled spell this turn");
  const resource = chooseResource(caster, spell, req.slotLevel);
  const slotLevel = resource.kind === "slot" ? resource.level : spell.level;
  const targeting = resolveTargeting(s, caster, spell, req);

  // ---- commit
  if (kind === "action") caster.turn.action = false; else if (kind === "bonus") { caster.turn.bonus = false; caster.flags.push("bonus-spell"); } else caster.turn.reaction = false;
  if (kind === "action" && spell.level > 0) caster.flags.push("levelled-spell");
  const slotUsed = spend(caster, resource);
  delete caster.hiddenStealth;
  if (spell.concentration && caster.concentration) endConcentration(s, caster);
  const upcast = slotUsed !== null && slotUsed > spell.level ? ` at level ${slotUsed}` : "";
  log(s, `${caster.name} casts ${spell.name}${upcast}.`, "spell");
  if (spell.concentration) caster.concentration = { spell: spell.name, targets: [] };
  if (riderSpec(spell.name)) {
    // A "next weapon hit" spell: nothing happens to anyone yet; the caster's next qualifying weapon attack carries it.
    const dc = caster.spellDc ?? 8 + caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "cha"]);
    caster.effects = caster.effects.filter((e) => !e.startsWith("rider:"));
    caster.effects.push(riderTag(spell.name, slotLevel, dc));
    if (spell.name.toLowerCase() === "zephyr strike") caster.turn.disengaged = true;
    log(s, `${caster.name}'s next ${riderSpec(spell.name)?.weapon === "ranged" ? "ranged " : riderSpec(spell.name)?.weapon === "melee" ? "melee " : ""}weapon hit will carry ${spell.name}.`, "spell");
    return { spell: spell.name, slotUsed, affected: [], narrativeOnly: false };
  }
  const hostileTargets = targeting.targets;
  const affected: string[] = [];
  const m = spell.mechanics;
  const parts = scaledDamage(spell, slotLevel, caster.level);
  const rounds = durationRounds(spell.duration);
  let narrativeOnly = false;

  const handledLight = castLightSpell(ctx, s, caster, spell, targeting, req);
  const terrain = SPELL_TERRAIN[spell.name.toLowerCase()];
  if (handledLight) { affected.push(...hostileTargets.map((t) => t.id)); }
  else if (castMultiProjectile(ctx, s, caster, spell, hostileTargets, slotLevel) || castEldritchBlast(ctx, s, caster, spell, hostileTargets)) { affected.push(...hostileTargets.map((t) => t.id)); }
  else if (terrain && targeting.area) {
    for (const c of targeting.cells) if (terrain !== "wall" || !s.combatants.some((x) => alive(x) && samePos(x.pos, c))) { if (terrainAt(s.env, c) !== "wall") setTerrain(s.env, c, terrain); }
    log(s, `The ground changes: ${spell.name} covers ${targeting.cells.length} cells.`, "spell");
  } else if (m.attack) {
    for (const t of hostileTargets) { castAttackRoll(ctx, s, caster, t, spell, parts); affected.push(t.id); }
    if (parts.length === 0) narrativeOnly = true;
  } else if (m.save) {
    const dc = caster.spellDc ?? 8 + caster.proficiency + abilityMod(caster.abilities[caster.spellAbility ?? "int"]);
    const half = /half/i.test(m.saveEffect ?? "");
    const cond = imposedCondition(spell);
    if (parts.length === 0 && !cond) narrativeOnly = true;
    // Damage is rolled once per cast and shared by every target (5e: one roll for an area).
    const rolled = parts.map((p) => ({ type: p.type, total: roll(p.dice, ctx.rng) }));
    for (const t of hostileTargets) {
      const r = rollSave(ctx, s, t, m.save as Ability, dc, { magic: true, coverFrom: targeting.area ? targeting.origin : undefined, label: `${t.name} ${(m.save as string).toUpperCase()} save vs ${spell.name}`, against: [...(cond ? [cond] : []), ...rolled.map((d) => d.type)] });
      affected.push(t.id);
      for (const d of rolled) {
        const amount = saveDamage(t, m.save as Ability, r.success, d.total.total, half);
        if (amount > 0) {
          const sides = parseDice(parts[rolled.indexOf(d)]?.dice ?? "1d1").sides;
          log(s, `${spell.name} deals ${amount} ${d.type} to ${t.name}.`, "damage", sides > 0 ? [{ kind: "damage", label: `${spell.name} ${d.type}`, sides, dice: [...d.total.rolls], kept: [...d.total.rolls], modifier: d.total.modifier, total: d.total.total, outcome: "info" }] : undefined);
          applyDamage(ctx, s, t, amount, d.type, { magical: true, source: spell.name });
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
    for (const t of hostileTargets) {
      const r = roll(healDice, ctx.rng);
      const amount = r.total + mod;
      const sides = parseDice(healDice).sides;
      log(s, `${spell.name} restores ${amount} HP to ${t.name}.`, "heal", sides > 0 ? [{ kind: "damage", label: `${spell.name} healing`, sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier + mod, total: amount, outcome: "info" }] : undefined);
      healCombatant(s, t, amount);
      affected.push(t.id);
    }
  } else {
    const buffed = hostileTargets.filter((t) => buffEffect(caster, t, spell));
    if (buffed.length > 0) {
      for (const t of buffed) { affected.push(t.id); caster.concentration?.targets.push(t.id); }
      log(s, `${spell.name} takes hold on ${buffed.map((t) => t.name).join(", ")}.`, "spell");
    } else if (/invisib/i.test(spell.name)) {
      for (const t of hostileTargets) { addCondition(t, { name: "invisible", sourceId: caster.id, ...(rounds !== undefined ? { expiresRound: s.round + rounds } : {}) }); affected.push(t.id); caster.concentration?.targets.push(t.id); }
    } else narrativeOnly = true;
  }
  for (const id of affected) if (spell.concentration && caster.concentration && !caster.concentration.targets.includes(id) && id !== caster.id) caster.concentration.targets.push(id);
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
export function castableSpells(ctx: Ctx, caster: Combatant): { name: string; level: number; usable: boolean; reason?: string }[] {
  const out: { name: string; level: number; usable: boolean; reason?: string }[] = [];
  for (const n of caster.spells) {
    const sp = ctx.data.spells.find(n);
    if (!sp) continue;
    let reason: string | undefined;
    try {
      const kind = castKind(sp);
      if (isRaging(caster)) reason = "raging";
      else if (kind === "action" && !caster.turn.action) reason = "no action";
      else if (kind === "bonus" && !caster.turn.bonus) reason = "no bonus action";
      else if (kind === "reaction" && !caster.turn.reaction) reason = "no reaction";
      else chooseResource(caster, sp, undefined);
    } catch (e) { reason = (e as Error).message; }
    out.push({ name: sp.name, level: sp.level, usable: reason === undefined, ...(reason ? { reason } : {}) });
  }
  return out.sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
}

