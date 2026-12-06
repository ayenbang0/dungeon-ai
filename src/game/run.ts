/**
 * One run of the game: explore a generated floor, trigger fights, loot, descend, die for good.
 *
 * One job: own the mutable run state and the rules that connect the engine pieces (dungeon, populate, combat, loot, xp).
 * No rendering and no AI-provider calls live here; every public function returns plain text events for the log / GM.
 */
import type { GameData } from "../engine/data.js";
import type { Character } from "../engine/character.js";
import type { Environment } from "../engine/environment.js";
import { addItem, gainXp, longRest, shortRestHeal, slotsRemaining } from "../engine/character.js";
import { type CombatState, type Ctx, alive, byId, currentActor, endTurn, startCombat, syncBack, victoryXp } from "../engine/combat.js";
import { playAiTurn, playLegendaryActions } from "../engine/ai.js";
import { type Layout, generateLayout } from "../engine/dungeon.js";
import { type Pos, hasLineOfSight, posKey, propsAt, setTerrain, terrainAt } from "../engine/environment.js";
import { lootForMonsters } from "../engine/loot.js";
import { type Population, populate } from "../engine/populate.js";
import { type Rng, createRng } from "../engine/rng.js";
import { formatCopper } from "../engine/tables.js";

/** How far (in cells) the party's light shows the dungeon. */
export const SIGHT_RADIUS = 7;

export type Dir = "up" | "down" | "left" | "right";
const DELTA: Record<Dir, Pos> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** A finished run's epitaph. */
export interface Ending { readonly cause: string; readonly depth: number; readonly turn: number }

export interface Run {
  readonly runId: string;
  readonly seed: string;
  readonly data: GameData;
  rng: Rng;
  depth: number;
  /** Counts player actions; feeds memory recency. */
  turn: number;
  party: Character[];
  layout: Layout;
  population: Population;
  pos: Pos;
  /** `posKey`s the party has seen on this floor. */
  seen: Set<string>;
  combat: CombatState | null;
  ending: Ending | null;
  /** Deeds worth remembering in a legacy record. */
  deeds: string[];
}

/** What one explore/combat step produced: lines for the log and whether the GM should narrate it. */
export interface StepResult { readonly lines: readonly string[]; readonly beat?: string }

const ctxOf = (run: Run): Ctx => ({ data: run.data, rng: run.rng });

/** The hero the player controls (first party member). */
export const hero = (run: Run): Character => run.party[0] as Character;

/**
 * Starts a run on floor 1. Pre: party non-empty, all level-1 equipped characters. Post: party stands on the entrance with the
 * surrounding cells revealed. Throws Error on an empty party.
 */
export function newRun(data: GameData, seed: string, party: Character[]): Run {
  if (party.length === 0) throw new Error("a run needs at least one character");
  const rng = createRng(seed);
  const layout = generateLayout(rng, { theme: "dungeon" });
  const population = populate(data, rng, layout, party.map((c) => c.level), 1);
  const run: Run = {
    runId: `run-${seed.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}`, seed, data, rng, depth: 1, turn: 0, party, layout, population,
    pos: { ...layout.start }, seen: new Set(), combat: null, ending: null, deeds: [],
  };
  reveal(run);
  return run;
}

/** True when `cell` is within SIGHT_RADIUS of `from` with a clear line of sight (walls count when the cell in front of them is clear). */
export function isVisible(env: Environment, from: Pos, cell: Pos): boolean {
  const dx = cell.x - from.x;
  const dy = cell.y - from.y;
  if (dx * dx + dy * dy > SIGHT_RADIUS * SIGHT_RADIUS) return false;
  if (cell.x < 0 || cell.y < 0 || cell.x >= env.width || cell.y >= env.height) return false;
  const toward = { x: cell.x - Math.sign(dx), y: cell.y - Math.sign(dy) };
  return hasLineOfSight(env, from, cell) || hasLineOfSight(env, from, toward);
}

/** Marks every currently visible cell as seen. */
export function reveal(run: Run): void {
  const env = run.layout.env;
  for (let dy = -SIGHT_RADIUS; dy <= SIGHT_RADIUS; dy++) {
    for (let dx = -SIGHT_RADIUS; dx <= SIGHT_RADIUS; dx++) {
      const p = { x: run.pos.x + dx, y: run.pos.y + dy };
      if (isVisible(env, run.pos, p)) run.seen.add(posKey(p));
    }
  }
}

const roomAt = (run: Run, p: Pos) => run.layout.rooms.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h);

/** Why a step in `dir` is refused, or null when the cell can be entered. Closed doors count as enterable (they open). */
export function blockedReason(run: Run, to: Pos): string | null {
  const env = run.layout.env;
  if (to.x < 0 || to.y < 0 || to.x >= env.width || to.y >= env.height) return "The way is blocked.";
  const props = propsAt(env, to);
  if (!props.passable) return `A ${props.label} blocks the way.`;
  if (props.onEnter?.damage || props.onEnter?.fallFeet) return `You will not walk into the ${props.label}.`;
  if (props.swim) return "The water is too deep to wade.";
  return null;
}

/**
 * One exploration step. Post: bumps open closed doors (no movement), a move reveals new cells, picks up treasure underfoot, starts a
 * fight on entering an unsettled lair, and descends on the stairs. Throws Error when called during combat or after the run ended.
 */
export function step(run: Run, dir: Dir): StepResult {
  if (run.combat) throw new Error("cannot explore during combat");
  if (run.ending) throw new Error("the run is over");
  const d = DELTA[dir];
  const to = { x: run.pos.x + d.x, y: run.pos.y + d.y };
  const why = blockedReason(run, to);
  if (why) return { lines: [why] };
  run.turn += 1;
  if (terrainAt(run.layout.env, to) === "door-closed") {
    setTerrain(run.layout.env, to, "door-open");
    return { lines: ["You open the door."] };
  }
  run.pos = to;
  reveal(run);
  const lines: string[] = [];
  let beat: string | undefined;
  const treasure = run.population.treasures.find((t) => !t.taken && t.pos.x === to.x && t.pos.y === to.y);
  const guard = run.population.encounters.find((e) => !e.cleared && roomAt(run, to)?.id === e.roomId);
  if (treasure && !guard) {
    treasure.taken = true;
    const leader = hero(run);
    leader.cp += treasure.cp;
    for (const n of treasure.itemNames) addItem(run.data, leader, n);
    const found = [...(treasure.cp > 0 ? [formatCopper(treasure.cp)] : []), ...treasure.itemNames];
    lines.push(`You find: ${found.join(", ") || "nothing"}.`);
    beat = `The party looted a hoard: ${found.join(", ")}.`;
  }
  if (guard) {
    const foes = guard.monsterNames.map((n) => run.data.monsters.require(n));
    run.combat = startCombat(ctxOf(run), run.party, foes, { theme: "dungeon" });
    lines.push(`Ambush! ${foes.map((f) => f.name).join(", ")} attack.`);
    beat = `The party entered a ${roomAt(run, to)?.role ?? "room"} and fought ${foes.map((f) => f.name).join(", ")}.`;
    advanceAi(run);
  } else if (to.x === run.layout.exit.x && to.y === run.layout.exit.y) {
    lines.push(...descend(run));
    beat = `The party descended to depth ${run.depth}.`;
  }
  return { lines, ...(beat ? { beat } : {}) };
}

/** Takes the stairs: a fresh, deeper floor. Post: party on the new entrance; depth + 1. */
export function descend(run: Run): string[] {
  run.depth += 1;
  run.layout = generateLayout(run.rng, { theme: run.depth % 3 === 0 ? "cave" : "dungeon" });
  run.population = populate(run.data, run.rng, run.layout, run.party.map((c) => c.level), run.depth);
  run.pos = { ...run.layout.start };
  run.seen = new Set();
  reveal(run);
  return [`You descend to depth ${run.depth}.`];
}

/** Short rest outside combat: spends one hit die on the hero. Throws Error during combat. */
export function shortRest(run: Run): string[] {
  if (run.combat) throw new Error("cannot rest during combat");
  const ch = hero(run);
  if (ch.hitDiceLeft <= 0) return ["No hit dice left to spend."];
  const cls = run.data.classes.require(ch.className);
  const healed = shortRestHeal(ch, 1, cls.hitDie, run.rng);
  run.turn += 1;
  return [`You rest briefly and recover ${healed} HP (${ch.hp.current}/${ch.hp.max}).`];
}

/** Long rest, only at the floor's entrance (the one safe room). Throws Error during combat. */
export function longRestAtEntrance(run: Run): string[] {
  if (run.combat) throw new Error("cannot rest during combat");
  const room = roomAt(run, run.pos);
  if (room?.role !== "entrance") return ["You can only take a long rest in the entrance room."];
  for (const ch of run.party) longRest(ch);
  run.turn += 1;
  return ["You sleep deeply and wake fully restored."];
}

// ---------------------------------------------------------------- combat flow

/** True when the combatant whose turn it is belongs to the player (the hero, not an AI companion or foe). */
export function isPlayerTurn(run: Run): boolean {
  const s = run.combat;
  if (!s || s.over) return false;
  const actor = currentActor(s);
  // A downed hero rolls death saves in beginTurn and has no choices to make.
  return actor.kind === "pc" && actor.hp > 0;
}

/**
 * Plays every non-player turn until the player is up or the fight ends, resolving the outcome when it does.
 * Pre: a fight is running. Post: either `isPlayerTurn` or `run.combat` is null / over-and-resolved.
 */
export function advanceAi(run: Run): StepResult {
  const s = run.combat;
  if (!s) throw new Error("no combat to advance");
  const lines: string[] = [];
  let beat: string | undefined;
  for (let guard = 0; guard < 400 && !s.over && !isPlayerTurn(run); guard++) {
    const actor = currentActor(s);
    playAiTurn(ctxOf(run), s);
    if (s.over) break;
    playLegendaryActions(ctxOf(run), s, actor.id);
    if (s.over) break;
    endTurn(ctxOf(run), s);
  }
  if (s.over) {
    const r = resolveCombat(run);
    lines.push(...r.lines);
    beat = r.beat;
  }
  return { lines, ...(beat ? { beat } : {}) };
}

/** Ends the player's turn and lets everyone else act. Throws Error when it is not the player's turn. */
export function endPlayerTurn(run: Run): StepResult {
  const s = run.combat;
  if (!s || !isPlayerTurn(run)) throw new Error("it is not your turn");
  run.turn += 1;
  endTurn(ctxOf(run), s);
  if (s.over) return resolveCombat(run);
  return advanceAi(run);
}

/** After an action that may have ended the fight (a killing blow), resolves victory/defeat; otherwise no-op. */
export function settleIfOver(run: Run): StepResult {
  return run.combat?.over ? resolveCombat(run) : { lines: [] };
}

/** Applies a finished fight: sync HP/slots, award XP and loot on victory, end the run on defeat. */
function resolveCombat(run: Run): StepResult {
  const s = run.combat as CombatState;
  const data = run.data;
  const lines: string[] = [];
  const { dead } = syncBack(data, s, run.party);
  const outcome = s.over;
  run.combat = null;
  const heroFell = dead.some((c) => c.id === hero(run).id);
  if (outcome === "victory" && !heroFell) {
    const room = run.population.encounters.find((e) => !e.cleared && roomAt(run, run.pos)?.id === e.roomId);
    if (room) room.cleared = true;
    const xp = victoryXp(data, s);
    const living = run.party.filter((c) => c.hp.current > 0);
    const share = Math.floor(xp / Math.max(1, living.length));
    lines.push(`Victory! +${share} XP each.`);
    for (const ch of living) {
      for (const lv of gainXp(data, ch, share)) lines.push(`${ch.name} reaches level ${lv.newLevel} (+${lv.hpGained} HP${lv.newFeatures.length ? `, ${lv.newFeatures.join(", ")}` : ""}).`);
    }
    const crs = s.combatants.filter((c) => c.kind === "monster").map((c) => data.monsters.find(c.ref)?.cr ?? "0");
    const loot = lootForMonsters(data, run.rng, crs, Math.max(...run.party.map((c) => c.level)));
    const leader = hero(run);
    leader.cp += loot.cp;
    for (const it of loot.items) addItem(data, leader, it.name);
    if (loot.cp > 0 || loot.items.length > 0) lines.push(`Loot: ${[formatCopper(loot.cp), ...loot.items.map((i) => i.name)].filter(Boolean).join(", ")}.`);
    const foeNames = [...new Set(s.combatants.filter((c) => c.kind === "monster").map((c) => c.name.replace(/ [A-Z]$/, "")))];
    run.deeds.push(`defeated ${foeNames.join(", ")} on depth ${run.depth}`);
    return { lines, beat: `The party won the fight against ${foeNames.join(", ")}.` };
  }
  // Permadeath: a lost fight is the end of the run.
  const killer = s.combatants.filter((c) => c.kind === "monster" && alive(c)).map((c) => c.name)[0] ?? "unknown foes";
  run.ending = { cause: `slain by ${killer} on depth ${run.depth}`, depth: run.depth, turn: run.turn };
  lines.push(`${dead.map((c) => c.name).join(", ") || hero(run).name} falls. The run ends: ${run.ending.cause}.`);
  return { lines, beat: `The hero died, ${run.ending.cause}.` };
}

/** Hero's remaining spell slots per level, 1..9 (empty for non-casters). Convenience for HUDs. */
export function heroSlots(run: Run): number[] {
  return slotsRemaining(run.data, hero(run));
}

/** Foes still standing in the current fight (empty out of combat). */
export function livingFoes(run: Run): string[] {
  const s = run.combat;
  return s ? s.combatants.filter((c) => c.side === "foes" && alive(c)).map((c) => c.id) : [];
}

export { byId };
