/**
 * Small helpers shared by the subclass modules: who has which feature, pools, reactions, once-per-turn bookkeeping, rolling and
 * applying feature damage with a log line and a roll event, saves against a feature DC, and the visual effect event.
 */
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, alive, applyDamage, attackBlockedReason, canSee, conscious, currentActor, distance,
  enemiesOf, isIncapacitated, log, resolveAttack, rollSave,
} from "../combat.js";
import type { Ability } from "../../data/schema.js";
import { critDice, parseDice, roll } from "../dice.js";
import { type AbilityFxCategory, type FxImpact, emitFx } from "../fx.js";
import { hashSeed } from "../rng.js";
import { abilityMod } from "../tables.js";

const norm = (s: string): string => s.trim().toLowerCase();

/** The combatant's subclass grants `feature` at its level. */
export const hasF = (c: Combatant, feature: string): boolean => c.sub?.features.some((f) => norm(f) === norm(feature)) ?? false;
/** Class level of the subclass holder (0 without a subclass). */
export const lvl = (c: Combatant): number => c.sub?.level ?? 0;

export const left = (c: Combatant, pool: string): number => c.uses[`feat:${pool}`] ?? 0;
export const hasPool = (c: Combatant, pool: string): boolean => c.uses[`feat:${pool}`] !== undefined;
export function spend(c: Combatant, pool: string, n = 1): void {
  if (left(c, pool) < n) throw new Error(`${c.name} has no ${pool} left`);
  c.uses[`feat:${pool}`] = left(c, pool) - n;
}

/** Can use a reaction right now. */
export const reacts = (c: Combatant): boolean => c.turn.reaction && alive(c) && conscious(c) && !isIncapacitated(c) && !c.effects.includes("staggered");
export const tag = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
export const mod = (c: Combatant, ab: Ability): number => abilityMod(c.abilities[ab]);
/** 8 + proficiency + ability modifier. */
export const dcOf = (c: Combatant, ab: Ability): number => 8 + c.proficiency + mod(c, ab);
export const feet = (a: Combatant, b: Combatant): number => distance(a.pos, b.pos);
export const isTurnOf = (s: CombatState, c: Combatant): boolean => currentActor(s).id === c.id;
export const hostile = (a: Combatant, b: Combatant): boolean => a.side !== b.side;

/**
 * Once-per-turn gate: true (and marks it used) the first time `key` is asked for in the current turn, whoever's turn it is.
 * Bookkeeping lives in `c.flags` as "once:key:round:turnIndex".
 */
export function oncePerTurn(s: CombatState, c: Combatant, key: string): boolean {
  const mark = `once:${key}:${s.round}:${s.turnIndex}`;
  if (c.flags.includes(mark)) return false;
  c.flags = c.flags.filter((f) => !f.startsWith(`once:${key}:`));
  c.flags.push(mark);
  return true;
}
/** Whether `key` was already used this turn (without marking it). */
export const usedThisTurn = (s: CombatState, c: Combatant, key: string): boolean => c.flags.includes(`once:${key}:${s.round}:${s.turnIndex}`);

/** Adds an effect tag once. */
export function addTag(c: Combatant, t: string): void { if (!c.effects.includes(t)) c.effects.push(t); }
export function dropTags(c: Combatant, pred: (t: string) => boolean): void { c.effects = c.effects.filter((t) => !pred(t)); }

/**
 * Rolls `dice` (doubled on a crit), halves when asked, logs it and applies it as `type` damage from `source`. Returns HP removed.
 * A plain number ("5") is applied as is.
 */
export function dealDamage(ctx: Ctx, s: CombatState, by: Combatant, target: Combatant, dice: string, type: string, source: string, o: { crit?: boolean; halve?: boolean; magical?: boolean; max?: boolean } = {}): number {
  if (target.dead) return 0;
  const expr = o.crit ? critDice(dice) : dice;
  const p = parseDice(expr);
  const r = o.max ? { rolls: Array.from({ length: p.count }, () => p.sides), total: p.count * p.sides + p.modifier, modifier: p.modifier } : roll(expr, ctx.rng);
  const amount = Math.max(0, o.halve ? Math.floor(r.total / 2) : r.total);
  log(s, `${by.name}'s ${source} deals ${amount} ${type} to ${target.name}${o.crit ? " (crit)" : ""}.`, "damage",
    p.sides > 0 ? [{ kind: "damage", label: `${source} ${type} damage`, sides: p.sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: o.crit ? "crit" : "info" }] : undefined);
  const dealt = amount > 0 ? applyDamage(ctx, s, target, amount, type, { crit: o.crit, magical: o.magical ?? true, source, by }) : 0;
  fx(s, by, source, "strike", { target, outcome: target.dead || (target.kind === "monster" && target.hp <= 0) ? "killed" : "hit", damageType: type });
  return dealt;
}

/** A saving throw against a feature: `t` saves with `ability` against `dc`. Returns true on a success. */
export function featureSave(ctx: Ctx, s: CombatState, t: Combatant, ability: Ability, dc: number, source: string, against: string[] = []): boolean {
  return rollSave(ctx, s, t, ability, dc, { label: `${t.name} ${ability.toUpperCase()} save vs ${source}`, against }).success;
}

/** Queues the visual effect of a class feature. */
export function fx(s: CombatState, c: Combatant, name: string, category: AbilityFxCategory, o: { target?: Combatant; outcome?: FxImpact["outcome"]; impacts?: FxImpact[]; damageType?: string } = {}): void {
  const to = o.target?.pos ?? c.pos;
  emitFx({
    kind: "ability", name, source: "class", category, from: { ...c.pos }, to: { ...to }, cells: [],
    impacts: o.impacts ?? (o.target && o.outcome ? [{ pos: { ...o.target.pos }, outcome: o.outcome }] : []), damageType: o.damageType ?? "", seed: hashSeed(`${name}|${s.round}|${c.id}|${o.target?.id ?? ""}`),
  });
}

/** The weapon attack options (not off-hand, not multiattack) a combatant can make against `t` right now. */
export function weaponOptions(s: CombatState, c: Combatant, t: Combatant, filter: (o: AttackOption) => boolean = () => true): AttackOption[] {
  return c.attacks.filter((o) => o.kind === "attack" && o.weapon && !o.offHand && filter(o) && attackBlockedReason(s, c, t, o) === null);
}
/** Foes `c` can hit with a weapon right now. */
export function weaponTargets(s: CombatState, c: Combatant, filter: (o: AttackOption) => boolean = () => true): Combatant[] {
  return enemiesOf(s, c).filter((e) => alive(e) && weaponOptions(s, c, e, filter).length > 0);
}
/** One weapon attack (the best option by to-hit) against `t`, e.g. a bonus-action attack. Returns whether it hit. */
export function weaponAttack(ctx: Ctx, s: CombatState, c: Combatant, t: Combatant, filter: (o: AttackOption) => boolean = () => true): boolean {
  const opt = weaponOptions(s, c, t, filter).sort((a, b) => b.toHit - a.toHit)[0];
  if (!opt) throw new Error(`${c.name} cannot reach ${t.name} with a weapon`);
  return resolveAttack(ctx, s, c, t, opt).hit;
}

/** Creatures within `ft` of `c` that `c` can see, matching `pred`. */
export function within(s: CombatState, c: Combatant, ft: number, pred: (o: Combatant) => boolean = () => true): Combatant[] {
  return s.combatants.filter((o) => alive(o) && distance(o.pos, c.pos) <= ft && (o.id === c.id || canSee(s, c, o)) && pred(o));
}
