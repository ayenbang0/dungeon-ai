/**
 * Helpers shared by the monastic traditions (subclass/monk/*.ts): the ki save DC and Martial Arts die, light around a monk, spells
 * cast with ki, save-for-damage features, PC switches, and effects that last "until the end of your next turn".
 */
import type { Ability } from "../../../data/schema.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, addFlag, alive, applyDamage, canSee, conscious, distance, enemiesOf, isIncapacitated,
  lightField, log, removeCondition, rollSave, saveDamage,
} from "../../combat.js";
import { parseDice, roll } from "../../dice.js";
import { type Pos, hasLineOfSight, inBounds, lightAt, magicalDarkAt, propsAt, samePos } from "../../environment.js";
import { castSpell, type CastResult } from "../../spellcast.js";
import type { AbilityFxCategory, FxImpact } from "../../fx.js";
import { fx, isTurnOf, left, mod, spend, tag } from "../kit.js";
import type { Why } from "../hooks.js";

/** Ki save DC (PHB p.76): 8 + proficiency + Wisdom modifier, carried as the "ki-dc:N" tag. */
export const kiDc = (c: Combatant): number => Number(tag(c, "ki-dc:") ?? 8 + c.proficiency + mod(c, "wis"));
/** The Martial Arts die ("d6"), from the Monk table. */
export const maDie = (c: Combatant): string => tag(c, "martial-arts:") ?? "d4";
export const ki = (c: Combatant): number => left(c, "Ki");
export const unarmedOpt = (c: Combatant): AttackOption | undefined => c.attacks.find((a) => a.name === "Unarmed Strike");
/** `n` dice of the Martial Arts die plus a flat modifier: "1d6+3". */
export function maDice(c: Combatant, n: number, flat = 0): string {
  return `${n}${maDie(c)}${flat === 0 ? "" : flat > 0 ? `+${flat}` : `${flat}`}`;
}
/** A dice expression with its flat modifier replaced ("1d6+3" with 4 -> "1d6+4"; a flat "2" stays a flat number). */
export function withModifier(expr: string, flat: number): string {
  const p = parseDice(expr);
  if (p.sides === 0) return String(flat);
  return `${p.count}d${p.sides}${flat === 0 ? "" : flat > 0 ? `+${flat}` : `${flat}`}`;
}
/** Adds `n` to the flat modifier of a dice expression. */
export const addModifier = (expr: string, n: number): string => withModifier(expr, parseDice(expr).modifier + n);

// ---------------------------------------------------------------- switches the player sets (companions decide for themselves)

/** A player's opt-in switch for a feature that spends ki on its own ("on:<key>"). */
export const optedIn = (c: Combatant, key: string): boolean => c.flags.includes(`on:${key}`);
/** A player's opt-out switch for a free feature ("off:<key>"). */
export const optedOut = (c: Combatant, key: string): boolean => c.flags.includes(`off:${key}`);
export function toggleFlag(c: Combatant, f: string): boolean {
  if (c.flags.includes(f)) { c.flags = c.flags.filter((x) => x !== f); return false; }
  c.flags.push(f);
  return true;
}
/** Feature row of a player switch. */
export function switchRow(id: string, name: string, onNow: boolean, detail: string, why: Why, ...checks: [boolean, string][]): { id: string; name: string; cost: "free"; target: "none"; toggle: true; on: boolean; detail: string; blocked?: string } {
  return { id, name, cost: "free", target: "none", toggle: true, on: onNow, detail, blocked: why(...checks) };
}

export const actionOk = (c: Combatant): [boolean, string] => [c.turn.action, "no action left"];
export const bonusOk = (c: Combatant): [boolean, string] => [c.turn.bonus, "no bonus action left"];
export const kiOk = (c: Combatant, n: number): [boolean, string] => [ki(c) >= n, n === 1 ? "no ki left" : `needs ${n} ki`];
export function payAction(c: Combatant): void { if (!c.turn.action) throw new Error("no action left"); c.turn.action = false; }
export function payBonus(c: Combatant): void { if (!c.turn.bonus) throw new Error("no bonus action left"); c.turn.bonus = false; }
export function need(ok: boolean, msg: string): void { if (!ok) throw new Error(msg); }

// ---------------------------------------------------------------- light

/** Light at a cell: "bright", "dim" or "dark". */
export const lightLevel = (s: CombatState, p: Pos): "bright" | "dim" | "dark" => lightAt(lightField(s), p);
/** In dim light or darkness (Shadow Step, Cloak of Shadows). */
export const inShadow = (s: CombatState, p: Pos): boolean => lightLevel(s, p) !== "bright";
/** `c` can see the space `p`: a clear line to it, and light or a sense that works there. */
export function seesSpace(s: CombatState, c: Combatant, p: Pos): boolean {
  if (!inBounds(s.env, p) || !hasLineOfSight(s.env, c.pos, p)) return false;
  const d = distance(c.pos, p);
  const f = lightField(s);
  if (magicalDarkAt(f, p)) return (c.senses.devilsSight ?? 0) >= d || c.senses.truesight >= d || c.senses.blindsight >= d;
  if (lightAt(f, p) !== "dark") return true;
  return c.senses.darkvision >= d || (c.senses.devilsSight ?? 0) >= d || c.senses.truesight >= d || c.senses.blindsight >= d;
}
/** A space a creature could stand in: on the map, passable and empty. */
export const freeSpace = (s: CombatState, p: Pos): boolean =>
  inBounds(s.env, p) && propsAt(s.env, p).passable && !s.combatants.some((o) => alive(o) && samePos(o.pos, p));

/** Moves `t` up to `feet` straight toward `to`, stopping next to it or at walls and creatures. Returns the feet moved. */
export function pullToward(s: CombatState, to: Pos, t: Combatant, feet: number): number {
  let moved = 0;
  for (let i = 0; i < Math.floor(feet / 5); i++) {
    if (distance(t.pos, to) <= 5) break;
    const next = { x: t.pos.x + Math.sign(to.x - t.pos.x), y: t.pos.y + Math.sign(to.y - t.pos.y) };
    if (!freeSpace(s, next)) break;
    t.pos = next;
    moved += 5;
  }
  return moved;
}

// ---------------------------------------------------------------- damage with a save

/**
 * A feature that deals `dice` of `type` unless `t` succeeds on an `ability` save against the ki DC (half on a success when `half`).
 * Evasion applies to Dexterity saves for half. Returns whether the save succeeded.
 */
export function kiSaveDamage(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, dice: string, type: string, source: string, ability: Ability, half: boolean, rolled?: number): { saved: boolean; dealt: number } {
  const saved = rollSave(ctx, s, t, ability, kiDc(h), { label: `${t.name} ${ability.toUpperCase()} save vs ${source}`, against: [type] }).success;
  const r = rolled === undefined ? roll(dice, ctx.rng) : undefined;
  const full = rolled ?? (r as ReturnType<typeof roll>).total;
  const amount = saveDamage(t, ability, saved, full, half);
  const p = parseDice(dice);
  if (amount > 0) {
    log(s, `${h.name}'s ${source} deals ${amount} ${type} to ${t.name}.`, "damage", r && p.sides > 0 ? [{ kind: "damage", label: `${source} ${type}`, sides: p.sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" }] : undefined);
    return { saved, dealt: applyDamage(ctx, s, t, amount, type, { magical: true, source, by: h }) };
  }
  if (!saved) log(s, `${h.name}'s ${source} deals no damage to ${t.name}.`, "damage");
  return { saved, dealt: 0 };
}

// ---------------------------------------------------------------- spells cast with ki

/**
 * Casts `spellName` at `level` by spending `cost` ki instead of a spell slot (Shadow Arts, the Elemental Disciplines, Searing Arc
 * Strike), with the ki save DC as its save DC (PHB p.80: "uses your ki save DC"). The cast follows every rule of castSpell (action
 * economy, range, line of sight, concentration, the bonus-action spell rule). The ki is spent only when the cast goes through.
 * `bonus`: cast as a bonus action (Searing Arc Strike; the module's castKind hook reads the "ki-bonus-cast" flag).
 */
export function castWithKi(ctx: Ctx, s: CombatState, h: Combatant, spellName: string, level: number, cost: number, source: string, req: { targetIds?: string[]; point?: Pos }, o: { bonus?: boolean } = {}): CastResult {
  need(ki(h) >= cost, `${source} needs ${cost} ki`);
  const sp = ctx.data.spells.require(spellName);
  const before = { slots: [...h.slots], spells: h.spells, dc: h.spellDc, ab: h.spellAbility, atk: h.spellAttack };
  h.slots[level - 1] = (h.slots[level - 1] ?? 0) + 1;
  if (!h.spells.includes(sp.name)) h.spells = [...h.spells, sp.name];
  h.spellDc = kiDc(h);
  h.spellAbility = "wis";
  h.spellAttack = h.proficiency + mod(h, "wis");
  if (o.bonus) addFlag(h, "ki-bonus-cast");
  try {
    log(s, `${h.name} channels ${cost} ki (${source}).`, "spell");
    const r = castSpell(ctx, s, h, { spell: sp.name, slotLevel: level, ...req });
    spend(h, "Ki", cost);
    return r;
  } finally {
    h.slots = before.slots;
    h.spells = before.spells;
    if (before.dc === undefined) delete h.spellDc; else h.spellDc = before.dc;
    if (before.ab === undefined) delete h.spellAbility; else h.spellAbility = before.ab;
    if (before.atk === undefined) delete h.spellAttack; else h.spellAttack = before.atk;
    h.flags = h.flags.filter((f) => f !== "ki-bonus-cast");
  }
}

// ---------------------------------------------------------------- "until the end of your next turn"

/**
 * Effects a monk puts on a creature that last until the end of the monk's next turn (Open Hand Technique's lost reactions, Physician's
 * Touch poison, Hour of Reaping fear). Kept on the monk as "eot:<kind>:<targetId>:<turns>": `turns` is how many of the monk's turn ends
 * still pass before the effect ends (1 when it started on the monk's own turn, so that turn's end does not count).
 */
export function untilNextTurnEnd(s: CombatState, h: Combatant, kind: string, t: Combatant): void {
  h.effects = h.effects.filter((e) => !e.startsWith(`eot:${kind}:${t.id}:`));
  h.effects.push(`eot:${kind}:${t.id}:${isTurnOf(s, h) ? 1 : 0}`);
}
export const eotTargets = (h: Combatant, kind: string): string[] =>
  h.effects.filter((e) => e.startsWith(`eot:${kind}:`)).map((e) => e.split(":")[2] as string);

/** Ends the effects whose time is up at the end of the monk's turn (call from turnEnd); `end` undoes one. */
export function expireAtTurnEnd(s: CombatState, h: Combatant, end: (kind: string, t: Combatant | undefined) => void, all = false): void {
  const keep: string[] = [];
  for (const e of h.effects) {
    if (!e.startsWith("eot:")) { keep.push(e); continue; }
    const [, kind, id, n] = e.split(":") as [string, string, string, string];
    if (!all && Number(n) > 0) { keep.push(`eot:${kind}:${id}:${Number(n) - 1}`); continue; }
    end(kind, s.combatants.find((c) => c.id === id));
  }
  h.effects = keep;
}

/** Ends a condition this monk's feature put on `t` (sourceId as given). */
export function endCondition(s: CombatState, t: Combatant | undefined, name: "poisoned" | "frightened", sourceId: string, why: string): void {
  if (!t || !t.conditions.some((x) => x.name === name && x.sourceId === sourceId)) return;
  t.conditions = t.conditions.filter((x) => !(x.name === name && x.sourceId === sourceId));
  if (!t.dead) log(s, `${t.name} is no longer ${name} (${why}).`, "condition");
}

// ---------------------------------------------------------------- targets and companions

/** Hostile creatures within `ft` of `c` that `c` can see and has a clear line to. */
export function foesWithin(s: CombatState, c: Combatant, ft: number): Combatant[] {
  return enemiesOf(s, c).filter((e) => alive(e) && e.hp > 0 && distance(c.pos, e.pos) <= ft && canSee(s, c, e) && hasLineOfSight(s.env, c.pos, e.pos));
}
/** Creatures on `c`'s side (itself included) within `ft` that are not dead. */
export function friendsWithin(s: CombatState, c: Combatant, ft: number): Combatant[] {
  return s.combatants.filter((o) => o.side === c.side && !o.dead && distance(c.pos, o.pos) <= ft);
}
/** A companion able to make choices for itself right now. */
export const companionReady = (c: Combatant): boolean => c.kind === "companion" && conscious(c) && !isIncapacitated(c);

/** Logs a feature use with its visual effect. */
export function announce(s: CombatState, c: Combatant, text: string, name: string, category: AbilityFxCategory, target?: Combatant, outcome?: FxImpact["outcome"]): void {
  log(s, text, "info");
  fx(s, c, name, category, target ? { target, ...(outcome ? { outcome } : {}) } : {});
}

export { removeCondition };
