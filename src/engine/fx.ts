/**
 * Visual-effect events: what the engine tells the UI "just happened" so it can animate it. One job: a process-wide FIFO of
 * plain, serializable `FxEvent`s. The engine only ever pushes (`emitFx`); the UI drains (`drainFx`). Events never carry
 * rules state back: nothing here affects an outcome, and a game with no UI listening simply drops them at the cap.
 *
 * Pre (emitters): events describe a change that has ALREADY been resolved. Post: queue length <= MAX_PENDING_FX (oldest dropped).
 */
import type { LightKind, Pos, TerrainKind, Weather, Brightness } from "./environment.js";

export const MAX_PENDING_FX = 256;

/** A hit on one creature inside a spell/ability's area. */
export interface FxImpact { pos: Pos; outcome: "hit" | "miss" | "saved" | "failed-save" | "healed" | "killed" | "buffed" }

export interface SpellFxEvent {
  kind: "spell";
  spell: string;
  /** Spell school, lower case ("evocation"); "" when unknown. */
  school: string;
  /** Slot level spent (0 for cantrips). */
  level: number;
  /** Where it leaves from (the caster's cell). */
  from: Pos;
  /** Where it lands: the chosen point, target cell or direction end; equals `from` for self spells. */
  to: Pos;
  shape: "self" | "touch" | "ray" | "sphere" | "cone" | "line" | "cube";
  /** Every cell the area covers (empty for single-target spells). */
  cells: Pos[];
  impacts: FxImpact[];
  /** Lower-case damage type ("fire", "radiant"...) or "" for none. */
  damageType: string;
  heals: boolean;
  /** Cosmetic seed: same event => same animation. */
  seed: number;
}

export type AbilityFxCategory = "strike" | "smite" | "buff" | "heal" | "breath" | "rage" | "shape" | "aura" | "defend" | "move" | "other";

export interface AbilityFxEvent {
  kind: "ability";
  /** Feature / maneuver / monster action name ("Second Wind", "Fire Breath"). */
  name: string;
  source: "class" | "monster" | "racial" | "weapon";
  category: AbilityFxCategory;
  from: Pos;
  to: Pos;
  cells: Pos[];
  impacts: FxImpact[];
  damageType: string;
  seed: number;
}

export interface TerrainFxEvent {
  kind: "terrain";
  /** Cells whose terrain changed. */
  cells: Pos[];
  from: TerrainKind | "mixed";
  to: TerrainKind;
  /** Short cause for the animation to key on ("spell:Wall of Fire", "fire spreads", "door opens"). */
  cause: string;
  seed: number;
}

export interface LightFxEvent { kind: "light"; pos: Pos; lightKind: LightKind; on: boolean }
export interface WeatherFxEvent { kind: "weather"; from: Weather; to: Weather }
export interface AmbientFxEvent { kind: "ambient"; from: Brightness; to: Brightness }

export type FxEvent = SpellFxEvent | AbilityFxEvent | TerrainFxEvent | LightFxEvent | WeatherFxEvent | AmbientFxEvent;

let pending: FxEvent[] = [];

/** Queues an event for the UI. Post: queue holds at most MAX_PENDING_FX events (oldest dropped first). Throws: never. */
export function emitFx(e: FxEvent): void {
  pending.push(e);
  if (pending.length > MAX_PENDING_FX) pending = pending.slice(pending.length - MAX_PENDING_FX);
}

/** Removes and returns every queued event, oldest first. Post: queue empty. */
export function drainFx(): FxEvent[] {
  const out = pending;
  pending = [];
  return out;
}

/** Empties the queue without reading it (tests, new runs). */
export function clearFx(): void {
  pending = [];
}
