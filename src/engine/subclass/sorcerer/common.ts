/**
 * Helpers shared by the sorcerer subclasses: sorcery points, one-minute durations, flight toggles, teleports, spells cast with
 * sorcery points instead of a slot, and the creatures whose turn comes next.
 */
import {
  type Combatant, type CombatState, type Ctx, alive, applyEnterEffects, effectiveSpeed, hasCondition, isIncapacitated, lightField, log,
} from "../../combat.js";
import type { castSpell } from "../../spellcast.js";
import { late } from "./late.js";
import { type Pos, distanceFeet, inBounds, lightAt, perceives, propsAt, samePos } from "../../environment.js";
import { left, spend } from "../kit.js";

export const SP = "Sorcery Points";
export const points = (c: Combatant): number => left(c, SP);
export function spendPoints(c: Combatant, n: number): void { spend(c, SP, n); }

/** Value of the first effect tag starting with `prefix`. */
export const tagOf = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
export function dropTag(c: Combatant, prefix: string): void { c.effects = c.effects.filter((e) => !e.startsWith(prefix)); }
export function setTag(c: Combatant, prefix: string, value: string | number): void { dropTag(c, prefix); c.effects.push(`${prefix}${value}`); }

/** One minute from now, as the last round of the effect (ends at the holder's turn start when the round is past it, like Rage). */
export const oneMinute = (s: CombatState): number => s.round + 9;
/** The effect `prefix` ("until:<round>") has run out at the start of its holder's turn. */
export function expired(s: CombatState, c: Combatant, prefix: string): boolean {
  const v = tagOf(c, prefix);
  return v !== undefined && s.round > Number(v);
}

/** Round of `c`'s next turn, counted from the current moment (the round after this one when it is `c`'s turn now). */
export function nextTurnRound(s: CombatState, c: Combatant): number {
  const idx = s.order.indexOf(c.id);
  return idx > s.turnIndex ? s.round : s.round + 1;
}

// ---------------------------------------------------------------- flight

/**
 * Gives `c` a flying speed (its own wings or magic) and has it take to the air. Remembers the speed it had before so landing restores
 * it. In this engine a flying creature ignores ground terrain, pits and lava (environment.ts); there is no altitude.
 */
export function startFlying(c: Combatant, key: string, speed: number): void {
  if (tagOf(c, `fly-${key}:`) !== undefined) return;
  c.effects.push(`fly-${key}:${c.flySpeed}|${c.flying ? 1 : 0}`);
  c.flySpeed = Math.max(c.flySpeed, speed);
  c.flying = true;
}
/** Ends a flight started by `startFlying`; a creature over a pit or lava then suffers it (applyEnterEffects). */
export function stopFlying(ctx: Ctx, s: CombatState, c: Combatant, key: string): boolean {
  const v = tagOf(c, `fly-${key}:`);
  if (v === undefined) return false;
  dropTag(c, `fly-${key}:`);
  const [fly, was] = v.split("|");
  // Another flight still running keeps the creature aloft.
  const other = c.effects.some((e) => e.startsWith("fly-"));
  c.flySpeed = other ? c.flySpeed : Number(fly);
  if (!other) {
    c.flying = was === "1";
    if (!c.flying && !c.dead) applyEnterEffects(ctx, s, c);
  }
  return true;
}
export const isFlyingBy = (c: Combatant, key: string): boolean => tagOf(c, `fly-${key}:`) !== undefined;

// ---------------------------------------------------------------- places

/** A cell `c` could stand in: on the map, passable, nobody alive there. */
export function freeCell(s: CombatState, p: Pos, who?: Combatant): boolean {
  return inBounds(s.env, p) && propsAt(s.env, p).passable && !s.combatants.some((o) => o.id !== who?.id && alive(o) && samePos(o.pos, p));
}

/** `c` can see the spot `p` (line of sight, light, obscurement; tremorsense does not count as seeing). */
export function seesSpot(s: CombatState, c: Combatant, p: Pos): boolean {
  if (samePos(c.pos, p)) return true;
  const r = perceives(s.env, lightField(s), { pos: c.pos, senses: { ...c.senses, tremorsense: 0 }, blinded: hasCondition(c, "blinded") || isIncapacitated(c), seesInvisible: false },
    { pos: p, invisible: false, flying: false });
  return r.sight !== "unseen";
}

/** Light level at a cell ("bright", "dim", "dark"). */
export const lightLevel = (s: CombatState, p: Pos): string => lightAt(lightField(s), p);

/** Teleports `c` to `dest` (no opportunity attacks); ground effects at the destination apply. */
export function teleport(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos, why: string): void {
  const from = c.pos;
  c.pos = { ...dest };
  delete c.hiddenStealth;
  log(s, `${c.name} teleports ${distanceFeet(from, dest)} ft (${why}).`, "move");
  applyEnterEffects(ctx, s, c);
}

/** Why a teleport of `c` to `dest` within `feet` is not possible right now, or undefined. */
export function teleportBlock(s: CombatState, c: Combatant, dest: Pos | undefined, feet: number): string | undefined {
  if (!dest) return "choose a destination";
  if (!inBounds(s.env, dest)) return "destination outside the battlefield";
  if (distanceFeet(c.pos, dest) > feet) return `destination more than ${feet} ft away`;
  if (samePos(c.pos, dest)) return "already there";
  if (!freeCell(s, dest, c)) return "destination is not an unoccupied space";
  if (!seesSpot(s, c, dest)) return "you cannot see the destination";
  return undefined;
}

/** True when `c` can move at all (not grappled, restrained, incapacitated or at speed 0). */
export const canMove = (c: Combatant): boolean => effectiveSpeed(c) > 0;

// ---------------------------------------------------------------- spells cast with sorcery points

/**
 * Casts `spell` at its own level paying `cost` sorcery points instead of a spell slot (Eyes of the Dark, Psionic Sorcery). The cast
 * runs through the normal casting rules (action economy, range, targets, concentration); the points stand in for the slot it would
 * spend. Nothing is spent when the cast is refused. Returns the cast's result.
 */
export function castWithPoints(ctx: Ctx, s: CombatState, c: Combatant, spellName: string, cost: number, aim: { targetId?: string; point?: Pos }, o: { silent?: boolean } = {}): ReturnType<typeof castSpell> {
  const spell = ctx.data.spells.require(spellName);
  if (points(c) < cost) throw new Error(`not enough sorcery points (${points(c)}, need ${cost})`);
  const i = spell.level - 1;
  const hidden = c.hiddenStealth;
  c.slots[i] = (c.slots[i] ?? 0) + 1;
  let r: ReturnType<typeof castSpell>;
  try {
    const cast = late.castSpell as typeof castSpell | undefined;
    if (!cast) throw new Error("spellcasting is not loaded");
    r = cast(ctx, s, c, { spell: spell.name, slotLevel: spell.level, ...(aim.targetId ? { targetIds: [aim.targetId] } : {}), ...(aim.point ? { point: aim.point } : {}) });
  } catch (e) {
    c.slots[i] = (c.slots[i] as number) - 1;
    throw e;
  }
  spendPoints(c, cost);
  log(s, `${c.name} pays ${cost} sorcery point${cost > 1 ? "s" : ""} instead of a spell slot.`, "spell");
  // Psionic Sorcery (TCE p.67) needs no verbal or somatic component, so speaking does not give a hidden caster away; a spell attack
  // still does (spellcast.ts).
  if (o.silent && hidden !== undefined && !spell.mechanics.attack && c.hiddenStealth === undefined) c.hiddenStealth = hidden;
  return r;
}
