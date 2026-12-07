/**
 * The player's actions as engine-authoritative functions, and the tool layer that lets the game master call them.
 *
 * One job: turn "I move 20 feet right", "attack the goblin", "end my turn", "rest" and the like into the real exploring
 * (`step`) and combat (`playerAct`) mechanics and report the facts back as `{ ok, text }`. Nothing here narrates or invents
 * numbers; errors come back as `ok: false` (never thrown). Combat start/finish, enemy turns and saving stay with the screen: these
 * functions only mutate the shared GameState in place and queue dice through the run's roll queue and `drainLog`.
 */
import type { ToolCall, ToolSpec } from "../ai/types.js";
import {
  type Combatant, type CombatState, type Ctx, type MoveResult, alive, attackAction, dash, disengage, dodge, help as helpAction, hide,
  reachable, moveTo, toggleLight as toggleCombatLight,
} from "../engine/combat.js";
import { type GameData, campaignById } from "../engine/data.js";
import { roomCenter } from "../engine/dungeon.js";
import { placeFrom } from "../engine/compass.js";
import { type Pos, distanceFeet, inBounds, posKey, terrainAt, TERRAIN, findPath } from "../engine/environment.js";
import { ascend, descend, usePortal } from "./travel.js";
import { awaitingPlayer, combatPotion, drainLog, endPlayerTurn, pcCombatant, playerAct, startFloorCombat, startWanderingCombat } from "./battle.js";
import {
  ambushRoll, describeFoes, drinkPotion, isExplored, longRest, passTime, runOver, shortRest, step, toggleLight, unawareSpotted,
  visibleNow,
} from "./explore.js";
import { npcCells } from "./cells.js";
import { npcGmNotes, npcSpeech, resolveNpc } from "./npcs.js";
import { describeScene, directionVector, insightCheck, landmarksOf, partySight, perceptionCheck, sceneSummary } from "./scene.js";
import { type GameState, type Landmark, type Msg, type Npc } from "./state.js";

/** The outcome of one player action: `text` holds facts for the GM (or the player), `ok` false means nothing (more) happened. */
export interface ActionResult { ok: boolean; text: string }

/** Raw arguments of an action (model tool arguments or parsed slash-command words). */
export type ActionArgs = Record<string, unknown>;

const fail = (text: string): ActionResult => ({ ok: false, text });
const done = (text: string): ActionResult => ({ ok: true, text });

const str = (a: ActionArgs, k: string): string | undefined => {
  const v = a[k];
  return typeof v === "string" && v.trim() ? v.trim() : undefined;
};
const MAX_MOVE_FEET = 120;

/** Messages added to the run log after `last` (the newest message before an action), oldest first. */
function messagesSince(g: GameState, last: Msg | undefined): string[] {
  const i = last ? g.messages.lastIndexOf(last) : -1;
  return g.messages.slice(i + 1).map((m) => m.text);
}

/** Combat log lines written after index `from`. */
const logSince = (s: CombatState, from: number): string[] => s.log.slice(from).map((e) => e.text);

/**
 * Finds a living foe by name (case-insensitive unique prefix; an exact combatant id also matches).
 * Pre: none. Post: the combatant, or an error message when none/ambiguous match. Throws: never.
 */
export function resolveFoe(s: CombatState, raw: unknown): Combatant | string {
  if (typeof raw !== "string" || !raw.trim()) return "target is required";
  const q = raw.trim().toLowerCase();
  const foes = s.combatants.filter((c) => c.side === "foes" && alive(c));
  const byIdMatch = foes.find((c) => c.id.toLowerCase() === q);
  if (byIdMatch) return byIdMatch;
  const exact = foes.filter((c) => c.name.toLowerCase() === q);
  if (exact.length === 1) return exact[0] as Combatant;
  const found = exact.length > 1 ? exact : foes.filter((c) => c.name.toLowerCase().startsWith(q));
  if (found.length === 0) return `no living foe matches "${raw.trim()}"`;
  if (found.length === 1) return found[0] as Combatant;
  return `ambiguous target "${raw.trim()}": ${found.map((c) => `${c.name} (${c.id})`).join(", ")}`;
}

/** A living foe the party can actually see, by name; foes nobody sees are reported as unknown (no leak). */
function resolveVisibleFoe(s: CombatState, raw: unknown): Combatant | string {
  const f = resolveFoe(s, raw);
  if (typeof f === "string") return f;
  return partySight(s, f) ? f : `no visible foe matches "${String(raw).trim()}"`;
}

/** A living party combatant other than the hero ("self" -> the hero), by name prefix or id. */
function resolveAlly(s: CombatState, raw: string | undefined, allowSelf: boolean): Combatant | string {
  const me = pcCombatant(s);
  const q = (raw ?? "").trim().toLowerCase();
  if (!q) return "ally is required";
  if (q === "self" || q === "me" || q === "myself") return allowSelf ? me : "you cannot choose yourself";
  const mates = s.combatants.filter((c) => c.side === "party" && alive(c) && (allowSelf || c.id !== me.id));
  const found = mates.filter((c) => c.id.toLowerCase() === q || c.name.toLowerCase() === q);
  const list = found.length > 0 ? found : mates.filter((c) => c.name.toLowerCase().startsWith(q));
  if (list.length === 1) return list[0] as Combatant;
  return list.length === 0 ? `no ally matches "${raw}"` : `ambiguous ally "${raw}": ${list.map((c) => c.name).join(", ")}`;
}

/** The running fight when it is the hero's turn, else an error message. */
function heroTurnState(g: GameState): CombatState | string {
  const s = g.combat;
  if (!s || s.over) return "There is no fight going on.";
  if (!awaitingPlayer(g)) return "It is not your turn yet; the enemies and allies are acting.";
  return s;
}

/**
 * Runs one hero combat action through the engine and reports the combat log lines it produced.
 * Pre: none. Post: ok false with the reason when it is not the hero's turn or the engine refuses (nothing changes);
 * otherwise the dice are queued and the log lines are the text. Throws: never.
 */
function combatAct(data: GameData, g: GameState, f: (ctx: Ctx, s: CombatState, me: Combatant) => void): ActionResult {
  const s = heroTurnState(g);
  if (typeof s === "string") return fail(s);
  const mark = s.log.length;
  const error = playerAct(data, g, f);
  if (error) return fail(error);
  const lines = logSince(s, mark);
  if (s.over) lines.push(s.over === "victory" ? "The fight is over: victory." : "The fight is over: the party has fallen.");
  return done(lines.join("\n") || "Done.");
}

// ------------------------------------------------------------------ destinations

interface Destination { pos: Pos; label: string; /** Stop this close (feet) instead of on the cell. */ within: number; note?: string }

const ROLE_WORDS: readonly (readonly [string, readonly string[]])[] = [
  ["tavern", ["tavern", "inn", "pub", "alehouse"]],
  ["market", ["market", "shop", "store", "stall", "bazaar"]],
  ["temple", ["temple", "church", "chapel", "shrine"]],
  ["house", ["house", "home", "cottage"]],
  ["ruin", ["ruin", "ruins", "dungeon", "entrance"]],
  ["entrance", ["entrance", "start"]],
  ["exit", ["exit"]],
  ["lair", ["lair"]],
  ["treasure", ["treasure room", "vault"]],
  ["shrine", ["shrine"]],
];

const cleanTarget = (raw: string): string => raw.trim().toLowerCase().replace(/^(?:to|the|a|an|towards?)\s+/g, "").replace(/^(?:the|a|an)\s+/g, "").trim();

/** Names of the campaign book's places on this floor's campaign (so rumoured landmarks can be named before they are seen). */
function bookLocationNames(data: GameData, g: GameState): Set<string> {
  const c = g.campaign ? campaignById(data, g.campaign.id) : undefined;
  return new Set((c?.chapters ?? []).flatMap((ch) => ch.locations.map((l) => l.name.toLowerCase())));
}

/** A landmark by (unique prefix/substring) name: discovered ones, or undiscovered ones the book names (rumour). */
function findLandmark(data: GameData, g: GameState, q: string): Landmark | string | null {
  const book = bookLocationNames(data, g);
  const usable = landmarksOf(g).filter((l) => l.discovered || book.has(l.name.toLowerCase()));
  const exact = usable.filter((l) => l.name.toLowerCase() === q);
  const pool = exact.length > 0 ? exact : usable.filter((l) => l.name.toLowerCase().startsWith(q));
  const list = pool.length > 0 ? pool : usable.filter((l) => l.name.toLowerCase().includes(q));
  if (list.length === 0) return null;
  if (list.length > 1) return `ambiguous place "${q}": ${list.map((l) => l.name).join(", ")}`;
  return list[0] as Landmark;
}

/**
 * Resolves where the player wants to go in exploration: stairs, a building/room role or id, a landmark, a companion, a spotted
 * foe, visible treasure or "x,y". Pre: exploring. Post: the destination, or an error message (unknown places never leak). Throws: never.
 */
function resolveExploreDestination(data: GameData, g: GameState, raw: string): Destination | string {
  const q = cleanTarget(raw);
  const leader = g.floor.positions[0] as Pos;
  const env = g.floor.layout.env;
  const xy = /^\(?\s*(\d+)\s*,\s*(\d+)\s*\)?$/.exec(q);
  if (xy) {
    const p = { x: Number(xy[1]), y: Number(xy[2]) };
    if (!inBounds(env, p)) return `(${p.x},${p.y}) is off the map`;
    return { pos: p, label: `(${p.x},${p.y})`, within: 0 };
  }
  if (g.depth > 0 && /^(up|upstairs|stairs up|way up|arrival stairs|back up|surface)$/.test(q)) return { pos: g.floor.layout.start, label: "the arrival stairs (up)", within: 0 };
  if (/^(stairs|stair|stairway|exit|dungeon|dungeon entrance|entrance|stairs down|way down|down)$/.test(q)) {
    if (g.depth === 0) {
      const found = (g.floor.landmarks ?? []).filter((l) => l.dungeon && l.discovered && !l.distant).sort((a, b) => distanceFeet(leader, a.pos) - distanceFeet(leader, b.pos))[0];
      return found ? { pos: found.pos, label: found.name, within: 0 } : "you know of no dungeon entrance yet; explore the surface or ask about rumours";
    }
    if (g.depth >= g.finalDepth) return "there are no stairs down from here";
    const e = g.floor.layout.exit;
    if (!isExplored(g, e)) return "you do not know where the stairs are yet; look around or explore";
    return { pos: e, label: "the stairs down", within: 0 };
  }
  const lm = findLandmark(data, g, q);
  if (typeof lm === "string") return lm;
  if (lm) {
    const note = lm.distant ? `${lm.name} lies far off ${lm.domain === "sky" ? "in the sky" : lm.domain === "sea" ? "across the water" : "on the horizon"}; you head for the nearest shore or viewpoint.` : lm.discovered ? undefined : `${lm.name} is known only from rumour; you set out for it.`;
    return { pos: lm.pos, label: lm.name, within: 0, ...(note ? { note } : {}) };
  }
  const person = resolveNpc(data, g, q);
  if (typeof person !== "string") return { pos: person.pos, label: person.name, within: 5 };
  if (person.startsWith("ambiguous")) return person;
  const roomNum = /^room\s*#?(\d+)$/.exec(q);
  const rooms = g.floor.layout.rooms;
  if (roomNum) {
    const r = rooms.find((x) => x.id === Number(roomNum[1]));
    if (!r) return `no room ${roomNum[1]}`;
    if (g.depth > 0 && !isExplored(g, roomCenter(r))) return `you have not found room ${r.id} yet`;
    return { pos: roomCenter(r), label: `room ${r.id}`, within: 0 };
  }
  const roleEntry = ROLE_WORDS.find(([, words]) => words.some((w) => q === w || q.endsWith(` ${w}`) || q.startsWith(`${w} `)));
  if (roleEntry) {
    const cand = rooms.filter((r) => (r.role as string) === roleEntry[0] && (g.depth === 0 || isExplored(g, roomCenter(r))));
    if (cand.length > 0) {
      const best = cand.reduce((a, b) => (distanceFeet(leader, roomCenter(a)) <= distanceFeet(leader, roomCenter(b)) ? a : b));
      return { pos: roomCenter(best), label: `the ${roleEntry[0]}`, within: 0 };
    }
  }
  const mate = g.party.findIndex((c, i) => i > 0 && (c.name.toLowerCase() === q || c.name.toLowerCase().startsWith(q)));
  const mateChar = g.party[mate];
  if (mateChar) return { pos: g.floor.positions[mate] as Pos, label: mateChar.name, within: 5 };
  if (/^(treasure|gold|loot|chest|the glint)$/.test(q)) {
    const vis = visibleNow(data, g);
    const loot = g.floor.treasures.filter((t) => !t.taken && vis.has(posKey(t.pos))).sort((a, b) => distanceFeet(leader, a.pos) - distanceFeet(leader, b.pos))[0];
    return loot ? { pos: loot.pos, label: "the treasure", within: 0 } : "no treasure in view";
  }
  for (const enc of g.floor.encounters) {
    if (enc.cleared || !enc.spotted) continue;
    const f = enc.foes.find((x) => x.name.toLowerCase() === q || x.name.toLowerCase().startsWith(q));
    if (f) return { pos: f.pos, label: f.name, within: 5 };
  }
  return `you do not know where "${raw.trim()}" is`;
}

// ------------------------------------------------------------------ move

/** Describes one step event for the report (generic so new event kinds from other changes still read sensibly). */
function describeEvent(g: GameState, e: { kind: string }): string {
  const ev = e as { kind: string; role?: string; items?: string[]; cp?: number; name?: string; index?: number; text?: string };
  switch (ev.kind) {
    case "room": return `You enter a new area (${ev.role ?? "room"}).`;
    case "treasure": return `You pick up treasure: ${[...(ev.cp ? [`${ev.cp} cp`] : []), ...(ev.items ?? [])].join(", ") || "something"}.`;
    case "stairs": return g.depth === 0 ? `You stand at ${ev.name ?? "a dungeon entrance"} (the way down).` : "You stand on the stairs down.";
    case "upstairs": return "You stand on the arrival stairs (the way up).";
    case "portal": return `You stand on ${ev.name ?? "a teleportation circle"}.`;
    case "event": return ev.text ?? "Something happens.";
    case "spotted": {
      const enc = ev.index === undefined ? undefined : g.floor.encounters[ev.index];
      return enc ? `You spot ${describeFoes(enc)} ahead; they have not noticed you.` : "You spot enemies ahead.";
    }
    case "landmark": return `You reach or sight ${ev.name ?? "a landmark"}.`;
    default: return "";
  }
}

/**
 * Walks the hero in exploration along `deltas`, stopping early for walls, hazards needing confirmation, a fight, a new room,
 * treasure, a spotted group, a landmark or the stairs.
 * Pre: exploring. Post: the leader (and followers) moved; combat started when a step triggered one. Throws: never.
 */
function walk(data: GameData, g: GameState, deltas: readonly (readonly [number, number])[], confirm: boolean, label: string, preface?: string): ActionResult {
  const start = { ...(g.floor.positions[0] as Pos) };
  const last = g.messages[g.messages.length - 1];
  let walked = 0;
  let i = 0;
  let guard = 0;
  let stop = "";
  let stoppedBy: "blocked" | "confirm" | "event" | "end" = "end";
  while (i < deltas.length && guard++ < deltas.length * 3 + 3) {
    const [dx, dy] = deltas[i] as readonly [number, number];
    const r = step(data, g, dx, dy, { confirm });
    if (r.moved) { walked++; i++; }
    if (runOver(g)) { stop = "The hero has fallen."; stoppedBy = "event"; break; }
    const combatEv = r.events.find((e) => e.kind === "combat");
    if (combatEv && combatEv.kind === "combat") {
      startFloorCombat(data, g, combatEv.index, combatEv.surprised);
      stop = combatEv.surprised === "party" ? "An ambush! The party is surprised and combat begins." : combatEv.surprised === "foes" ? "You catch the enemy unaware and combat begins." : "Combat begins!";
      stoppedBy = "event";
      break;
    }
    if (r.events.length > 0) { stop = r.events.map((e) => describeEvent(g, e)).filter(Boolean).join(" "); stoppedBy = "event"; break; }
    if (!r.moved && r.blocked) { stop = `Blocked: ${r.blocked}.`; stoppedBy = "blocked"; break; }
    if (!r.moved && r.confirm) { stop = `The next cell is hazardous (${r.confirm}). Ask the player, then repeat the move with confirm=true to go ahead.`; stoppedBy = "confirm"; break; }
    // A closed door swung open without the hero moving: try the same cell again.
  }
  const here = g.floor.positions[0] as Pos;
  const parts: string[] = [];
  if (preface) parts.push(preface);
  parts.push(walked === 0 ? `You did not move toward ${label}.` : `You moved ${walked * 5} ft toward ${label}, from (${start.x},${start.y}) to (${here.x},${here.y}).`);
  if (stop) parts.push(stop);
  else if (walked < deltas.length) parts.push("You could go no further.");
  const msgs = messagesSince(g, last);
  if (msgs.length > 0) parts.push(`Events: ${msgs.join(" ")}`);
  parts.push(sceneSummary(data, g));
  return { ok: walked > 0 || stoppedBy === "event", text: parts.join("\n") };
}

const clampFeet = (raw: unknown): number => {
  const n = typeof raw === "number" && Number.isFinite(raw) ? raw : 5;
  return Math.max(5, Math.min(MAX_MOVE_FEET, Math.round(n)));
};

/** Cells on the cheapest hazard-avoiding path (falling back to any path) from `from` to `dest`, truncated where the hero is within `within` feet. */
function pathTo(g: GameState, from: Pos, d: Destination): Pos[] | null {
  const env = g.floor.layout.env;
  const known = g.floor.encounters.filter((e) => !e.cleared && e.spotted).flatMap((e) => e.foes.map((f) => f.pos));
  const people = [...npcCells(g.floor)].map((k) => { const [x, y] = k.split(",").map(Number) as [number, number]; return { x, y }; });
  const base = { flying: false, swims: false, blocked: [...people, ...known].filter((p) => !(p.x === d.pos.x && p.y === d.pos.y)), allies: [] as Pos[], maxFeet: 2000 };
  const target = (d.within > 0 ? [...adjacentTo(d.pos)].filter((p) => inBounds(env, p) && TERRAIN[terrainAt(env, p)].passable) : [d.pos]);
  let best: Pos[] | null = null;
  for (const t of target.sort((a, b) => distanceFeet(from, a) - distanceFeet(from, b))) {
    for (const avoidHazards of [true, false]) {
      const r = findPath(env, from, t, { ...base, avoidHazards });
      if (r && (best === null || r.cells.length < best.length)) { best = r.cells; break; }
    }
  }
  return best;
}

function* adjacentTo(p: Pos): Generator<Pos> {
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (dx !== 0 || dy !== 0) yield { x: p.x + dx, y: p.y + dy };
}

/** Explore-mode move by direction/feet or toward a destination. */
function exploreMove(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const confirm = args["confirm"] === true;
  const toward = str(args, "toward");
  if (toward) {
    const d = resolveExploreDestination(data, g, toward);
    if (typeof d === "string") return fail(d);
    const from = g.floor.positions[0] as Pos;
    if (distanceFeet(from, d.pos) <= d.within || (d.within === 0 && from.x === d.pos.x && from.y === d.pos.y)) return done(`You are already at ${d.label}.\n${sceneSummary(data, g)}`);
    const cells = pathTo(g, from, d);
    if (!cells) return fail(`There is no way on foot from here to ${d.label}.`);
    const deltas: [number, number][] = [];
    let cur = from;
    for (const c of cells) {
      deltas.push([c.x - cur.x, c.y - cur.y]);
      cur = c;
      if (d.within > 0 && distanceFeet(c, d.pos) <= d.within) break;
    }
    return walk(data, g, deltas.slice(0, MAX_MOVE_FEET * 5), confirm, d.label, d.note);
  }
  const word = str(args, "direction");
  if (!word) return fail("Say where to move: a direction (with feet) or a place to go toward.");
  const v = directionVector(word);
  if (!v) return fail(`"${word}" is not a direction (try right, left, up, down, north-east...).`);
  const cells = Math.floor(clampFeet(args["feet"]) / 5);
  return walk(data, g, Array.from({ length: cells }, () => v), confirm, `the ${word}`);
}

/** Combat-mode move: spends movement through the engine's moveTo (opportunity attacks included). */
function combatMove(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const s = heroTurnState(g);
  if (typeof s === "string") return fail(s);
  const toward = str(args, "toward");
  const word = str(args, "direction");
  const out: { r?: MoveResult; pos?: Pos; left?: number } = {};
  let target: { pos: Pos; label: string } | null = null;
  if (toward) {
    const q = cleanTarget(toward);
    const xy = /^\(?\s*(\d+)\s*,\s*(\d+)\s*\)?$/.exec(q);
    if (xy) target = { pos: { x: Number(xy[1]), y: Number(xy[2]) }, label: `(${xy[1]},${xy[2]})` };
    else {
      const foe = resolveVisibleFoe(s, q);
      if (typeof foe !== "string") target = { pos: foe.pos, label: foe.name };
      else {
        const ally = resolveAlly(s, q, false);
        if (typeof ally === "string") return fail(`In a fight you can move toward an ally, a visible foe or "x,y"; "${toward}" is none of these.`);
        target = { pos: ally.pos, label: ally.name };
      }
    }
  } else if (!word) return fail("Say where to move: a direction (with feet) or a target to go toward.");
  const vec = word ? directionVector(word) : null;
  if (word && !vec) return fail(`"${word}" is not a direction (try right, left, up, down, north-east...).`);
  const cellsWanted = Math.floor(clampFeet(args["feet"]) / 5);
  const mark = s.log.length;
  const error = playerAct(data, g, (ctx, st, me) => {
    const reach = reachable(st, me);
    let dest: Pos | null = null;
    if (vec) {
      for (let k = cellsWanted; k >= 1; k--) {
        const p = { x: me.pos.x + vec[0] * k, y: me.pos.y + vec[1] * k };
        if (inBounds(st.env, p) && reach.has(posKey(p))) { dest = p; break; }
      }
      if (!dest) throw new Error(`cannot move that way: blocked or out of movement (${me.turn.movement} ft left)`);
    } else if (target) {
      const t = target;
      const now = distanceFeet(me.pos, t.pos);
      let bestCost = Infinity;
      let bestDist = now;
      for (const [k, cost] of reach) {
        const [x, y] = k.split(",").map(Number) as [number, number];
        const dd = distanceFeet({ x, y }, t.pos);
        if (dd === 0) continue;
        if (dd < bestDist || (dd === bestDist && dest !== null && cost < bestCost)) { dest = { x, y }; bestDist = dd; bestCost = cost; }
      }
      if (!dest) throw new Error(`cannot get any closer to ${t.label} (${me.turn.movement} ft of movement left)`);
    }
    if (!dest) throw new Error("no destination");
    out.r = moveTo(ctx, st, me, dest);
    out.pos = { ...me.pos };
    out.left = me.turn.movement;
  });
  if (error) return fail(error);
  const r = out.r as MoveResult;
  const pos = out.pos as Pos;
  const lines = [`Moved ${r.feet} ft to (${pos.x},${pos.y})${r.stoppedBecause ? `, stopped: ${r.stoppedBecause}` : ""}; ${out.left} ft of movement left.`, ...logSince(s, mark)];
  if (s.over) lines.push(s.over === "victory" ? "The fight is over: victory." : "The fight is over: the party has fallen.");
  return done(lines.join("\n"));
}

/** Moves the hero: by direction and feet, or toward a place/creature; in combat through the engine's movement rules. */
export function actMove(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.phase === "dead") return fail("The hero is dead.");
  if (g.phase === "won") return fail("The adventure is over.");
  if (g.combat && !g.combat.over) return combatMove(data, g, args);
  return exploreMove(data, g, args);
}

// ------------------------------------------------------------------ combat actions

/** Attack action against a visible foe with the named (or first) weapon option. */
export function actAttack(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const s = heroTurnState(g);
  if (typeof s === "string") return fail(s);
  const foe = resolveVisibleFoe(s, args["target"]);
  if (typeof foe === "string") return fail(foe);
  const weapon = str(args, "weapon")?.toLowerCase();
  return combatAct(data, g, (ctx, st, me) => {
    const options = [...me.attacks.filter((a) => a.kind === "multiattack"), ...me.attacks.filter((a) => a.kind === "attack" && !a.offHand)];
    const opt = weapon ? options.find((a) => a.name.toLowerCase() === weapon) ?? options.find((a) => a.name.toLowerCase().includes(weapon)) : options[0];
    if (!opt) throw new Error(weapon ? `no attack named "${weapon}" (options: ${options.map((a) => a.name).join(", ")})` : "no attack available");
    attackAction(ctx, st, me, foe.id, opt.name);
  });
}

/** Dodge, Dash, Disengage actions. */
export function actSimple(data: GameData, g: GameState, which: "dodge" | "dash" | "disengage"): ActionResult {
  return combatAct(data, g, (_ctx, s, me) => { (which === "dodge" ? dodge : which === "dash" ? dash : disengage)(s, me); });
}

/** Hide action (Stealth check against foes' passive Perception). */
export function actHide(data: GameData, g: GameState): ActionResult {
  return combatAct(data, g, (ctx, s, me) => { hide(ctx, s, me); });
}

/** Help action: the ally's next attack or check has advantage. */
export function actHelp(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const s = heroTurnState(g);
  if (typeof s === "string") return fail(s);
  const ally = resolveAlly(s, str(args, "ally") ?? str(args, "target"), false);
  if (typeof ally === "string") return fail(ally);
  return combatAct(data, g, (_ctx, st, me) => { helpAction(st, me, ally.id); });
}

/** Ends the hero's turn; the engine then runs the enemies' and allies' turns. */
export function actEndTurn(data: GameData, g: GameState): ActionResult {
  const s = heroTurnState(g);
  if (typeof s === "string") return fail(s);
  const mark = s.log.length;
  endPlayerTurn(data, g);
  const lines = logSince(s, mark);
  return done(["Your turn ends. The enemies and allies now take their turns (the engine plays them; the player will see the results).", ...lines].join("\n"));
}

/** Healing potion from the pack: in combat an action on the hero's turn, outside combat free. */
export function actPotion(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const item = str(args, "item");
  if (!item) return fail("item is required");
  const name = data.items.find(item)?.name ?? item;
  const targetRaw = str(args, "target") ?? "self";
  const s = g.combat;
  if (s && !s.over) {
    const st = heroTurnState(g);
    if (typeof st === "string") return fail(st);
    const ally = resolveAlly(st, targetRaw, true);
    if (typeof ally === "string") return fail(ally);
    const mark = st.log.length;
    const error = combatPotion(data, g, name, ally.id);
    return error ? fail(error) : done(logSince(st, mark).join("\n") || "Potion drunk.");
  }
  const q = targetRaw.toLowerCase();
  const idx = q === "self" || q === "me" || q === "myself" ? 0 : g.party.findIndex((c) => c.name.toLowerCase().startsWith(q));
  if (idx < 0) return fail(`no party member matches "${targetRaw}"`);
  const msg = drinkPotion(data, g, name, idx);
  return /drinks/.test(msg) ? done(msg) : fail(msg);
}

/** Short or long rest (exploration only); a wandering monster can interrupt it and start a fight. */
export function actRest(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.combat && !g.combat.over) return fail("You cannot rest during a fight.");
  if (g.phase !== "explore") return fail("You cannot rest now.");
  const kind = (str(args, "kind") ?? "short").toLowerCase();
  if (kind !== "short" && kind !== "long") return fail('kind must be "short" or "long"');
  const last = g.messages[g.messages.length - 1];
  const r = kind === "long" ? longRest(data, g) : shortRest(data, g);
  if (!r.ok) return fail(r.reason ?? "You cannot rest now.");
  const lines = messagesSince(g, last);
  if (r.interrupted) {
    startWanderingCombat(data, g, r.interrupted.foes, r.interrupted.positions);
    return done([...lines, `The rest is interrupted: ${r.interrupted.foes.join(", ")} attack! Combat begins.`].join("\n"));
  }
  return done([`You finish a ${kind} rest.`, ...lines].join("\n"));
}

/** Lights or snuffs the carried light (a free object interaction in combat). */
export function actLight(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const on = args["on"];
  const s = g.combat;
  if (s && !s.over) {
    const me = pcCombatant(s);
    const lit = me.light?.lit ?? g.light.lit;
    if (typeof on === "boolean" && on === lit) return done(`The light is already ${lit ? "lit" : "out"}.`);
    return combatAct(data, g, (_ctx, st, c) => { toggleCombatLight(st, c); g.light.lit = c.light?.lit ?? g.light.lit; });
  }
  if (typeof on === "boolean" && on === g.light.lit) return done(`The light is already ${on ? "lit" : "out"}.`);
  const last = g.messages[g.messages.length - 1];
  const r = toggleLight(data, g);
  const lines = messagesSince(g, last).join(" ");
  return r === "none" ? fail(lines || "Nothing to light.") : done(lines || (r === "lit" ? "The light is lit." : "The light is out."));
}

/** Takes the stairs down (the hero must stand on a dungeon entrance or the stairs). */
export function actDescend(data: GameData, g: GameState): ActionResult {
  if (g.combat && !g.combat.over) return fail("You cannot take the stairs during a fight.");
  const last = g.messages[g.messages.length - 1];
  const err = descend(data, g);
  if (err) return fail(`${err} (move toward "stairs" or a dungeon entrance first)`);
  return done(`${messagesSince(g, last).join(" ")}\n${sceneSummary(data, g)}`);
}

/** Climbs from the dungeon floor's arrival stairs back to the surface. */
export function actAscend(data: GameData, g: GameState): ActionResult {
  if (g.combat && !g.combat.over) return fail("You cannot take the stairs during a fight.");
  const last = g.messages[g.messages.length - 1];
  const err = ascend(data, g);
  if (err) return fail(`${err} (move toward "up" first)`);
  return done(`${messagesSince(g, last).join(" ")}\n${sceneSummary(data, g)}`);
}

/** Steps through the teleportation circle the hero stands on. */
export function actUsePortal(data: GameData, g: GameState): ActionResult {
  if (g.combat && !g.combat.over) return fail("You cannot use a portal during a fight.");
  const last = g.messages[g.messages.length - 1];
  const err = usePortal(data, g);
  if (err) return fail(err);
  return done(`${messagesSince(g, last).join(" ")}\n${sceneSummary(data, g)}`);
}

/** Sneak attack on a spotted, unaware group: a group Stealth check decides whether the foes are surprised, then combat begins. */
export function actAmbush(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.combat && !g.combat.over) return fail("A fight is already going on.");
  if (g.phase !== "explore") return fail("You cannot ambush now.");
  const list = unawareSpotted(data, g);
  if (list.length === 0) return fail("No unaware enemies in sight to ambush.");
  const leader = g.floor.positions[0] as Pos;
  const q = str(args, "target")?.toLowerCase();
  const matches = list.filter((i) => {
    const enc = g.floor.encounters[i];
    return !q || (enc?.foes.some((f) => f.name.toLowerCase().includes(q)) ?? false);
  });
  if (matches.length === 0) return fail(`no unaware group matches "${q}"`);
  const near = matches.reduce((a, b) => {
    const da = Math.min(...(g.floor.encounters[a]?.foes ?? []).map((f) => distanceFeet(leader, f.pos)));
    const db = Math.min(...(g.floor.encounters[b]?.foes ?? []).map((f) => distanceFeet(leader, f.pos)));
    return da <= db ? a : b;
  });
  const surprised = ambushRoll(data, g, near);
  const enc = g.floor.encounters[near];
  startFloorCombat(data, g, near, surprised);
  return done(`${surprised ? "The ambush works: the enemy is surprised." : "The ambush fails: the enemy notices you."} Combat begins against ${enc ? describeFoes(enc) : "the enemy"}.`);
}

/** Lets time pass in exploration (default 6 seconds). */
export function actWait(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.combat && !g.combat.over) return fail("In a fight, end your turn instead of waiting.");
  if (g.phase !== "explore") return fail("You cannot wait now.");
  const raw = args["seconds"];
  const seconds = typeof raw === "number" && Number.isFinite(raw) ? Math.max(1, Math.min(600, Math.round(raw))) : 6;
  passTime(data, g, seconds);
  g.turn += 1;
  return done(`${seconds} seconds pass.\n${sceneSummary(data, g)}`);
}

/** Refreshes the scene description. */
export function actScene(data: GameData, g: GameState): ActionResult {
  return done(describeScene(data, g));
}

/** Perception check (also search/listen): reveals what the roll finds. */
export function actPerception(data: GameData, g: GameState): ActionResult {
  if (g.phase === "dead") return fail("The hero is dead.");
  const r = perceptionCheck(data, g);
  if (g.combat && !g.combat.over) drainLog(g);
  return done(r.text);
}

/** Cells of walking range (6 = 30 ft) within which the hero will walk up to someone to speak. */
const TALK_RANGE_FEET = 30;

/**
 * Talks to a person in sight (or met on this floor): walks up to them when within 30 ft, marks them met and reports their profile
 * and what they offer so the game master can roleplay them (the profile's secret parts are for the GM, not to be quoted). With
 * `forPlayer: true` (the /talk command) the GM notes are left out.
 * Pre: exploring. Post: `met` is true on success; ok false with the reason when no such person, out of reach, or in a fight.
 */
export function actTalk(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.phase === "dead") return fail("The hero is dead.");
  if (g.combat && !g.combat.over) return fail("You cannot hold a conversation during a fight.");
  const person = resolveNpc(data, g, args["npc"]);
  if (typeof person === "string") return fail(person);
  const from = g.floor.positions[0] as Pos;
  const parts: string[] = [];
  if (distanceFeet(from, person.pos) > 5) {
    if (distanceFeet(from, person.pos) > TALK_RANGE_FEET) return fail(`${person.name} is ${placeFrom(from, person.pos)}: too far to talk; move closer first.`);
    const walked = exploreMove(data, g, { toward: person.name });
    parts.push(walked.text);
    if (distanceFeet(g.floor.positions[0] as Pos, person.pos) > 5) return fail(walked.text);
  }
  const said = str(args, "say");
  person.met = true;
  parts.push(`You speak with ${person.name}, ${person.raceName} ${person.title}.${said ? ` The hero says: "${said}".` : ""}`);
  parts.push(npcSpeech(person));
  if (args["forPlayer"] !== true) parts.push(npcGmNotes(person));
  return done(parts.join("\n"));
}

/** Insight check on a person the hero stands next to (or within 30 ft in sight): reveals ideal, bond, flaw or secret by the roll. */
export function actInsight(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  if (g.phase === "dead") return fail("The hero is dead.");
  const person = resolveNpc(data, g, args["npc"]);
  if (typeof person === "string") return fail(person);
  if (distanceFeet(g.floor.positions[0] as Pos, person.pos) > TALK_RANGE_FEET) return fail(`${person.name} is too far away to read; get closer.`);
  return done(insightCheck(g, person).text);
}

/** The attitudes a person can hold; a betrayal or a bribe moves a person between them. */
const ATTITUDES = ["friendly", "indifferent", "hostile"] as const;

/**
 * Records what the story did to a person: a changed attitude (betrayal, bribe, fear, gratitude), and/or their death or flight
 * (they leave the map and are remembered as fallen). Pre: exploring or fighting, the person is in sight or met. Post: the person's
 * `attitude` is updated, or they are removed from the floor into `floor.fallen`; a deed is logged. Never invents outcomes: it only
 * records what the narration already established. ok false with the reason when no such person or nothing to change.
 */
export function actNpcChange(data: GameData, g: GameState, args: ActionArgs): ActionResult {
  const person = resolveNpc(data, g, args["npc"]);
  if (typeof person === "string") return fail(person);
  const reason = str(args, "reason") ?? "no reason given";
  const fate = str(args, "fate");
  const attitude = str(args, "attitude");
  if (fate !== undefined && fate !== "dead" && fate !== "fled") return fail(`fate must be "dead" or "fled", got "${fate}"`);
  if (attitude !== undefined && !(ATTITUDES as readonly string[]).includes(attitude)) return fail(`attitude must be one of ${ATTITUDES.join(", ")}`);
  if (fate === undefined && attitude === undefined) return fail("give an attitude and/or a fate");
  if (attitude !== undefined) person.attitude = attitude as Npc["attitude"];
  if (fate === "dead" || fate === "fled") {
    const f = g.floor;
    f.npcs = (f.npcs ?? []).filter((n) => n !== person);
    (f.fallen ??= []).push({ name: person.name, title: person.title, fate, reason });
    g.deeds.push(fate === "dead" ? `${person.name}, ${person.title}, died: ${reason}.` : `${person.name}, ${person.title}, fled: ${reason}.`);
    return done(`${person.name} ${fate === "dead" ? "is dead" : "has fled the area"}.`);
  }
  g.deeds.push(`${person.name}, ${person.title}, turned ${person.attitude}: ${reason}.`);
  return done(`${person.name} is now ${person.attitude}.`);
}

/** Runs a named action with arguments; null when the name is no action. Throws: never. */
export function runAction(data: GameData, g: GameState, name: string, args: ActionArgs): ActionResult | null {
  try {
    switch (name) {
      case "scene": return actScene(data, g);
      case "perception_check": return actPerception(data, g);
      case "talk_to_npc": return actTalk(data, g, args);
      case "insight_check": return actInsight(data, g, args);
      case "npc_change": return actNpcChange(data, g, args);
      case "move": return actMove(data, g, args);
      case "attack": return actAttack(data, g, args);
      case "dodge": return actSimple(data, g, "dodge");
      case "dash": return actSimple(data, g, "dash");
      case "disengage": return actSimple(data, g, "disengage");
      case "hide": return actHide(data, g);
      case "help": return actHelp(data, g, args);
      case "end_turn": return actEndTurn(data, g);
      case "use_potion": return actPotion(data, g, args);
      case "rest": return actRest(data, g, args);
      case "light": return actLight(data, g, args);
      case "descend": return actDescend(data, g);
      case "ascend": return actAscend(data, g);
      case "use_portal": return actUsePortal(data, g);
      case "ambush": return actAmbush(data, g, args);
      case "wait": return actWait(data, g, args);
      default: return null;
    }
  } catch (e) {
    return fail((e as Error).message);
  }
}

// ------------------------------------------------------------------ tool layer

const obj = (properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> => ({ type: "object", properties, required });

/** GM tools for the player's actions. The player speaks in chat; the GM MUST call these to make anything happen. */
export const ACTION_TOOLS: readonly ToolSpec[] = [
  { name: "scene", description: "Free. The current scene as the engine knows it: hero position, terrain, light, companions, spotted enemies, and in combat the round, turn, initiative, foes with distance and bearing. Call it whenever you need facts before narrating.", parameters: obj({}) },
  { name: "perception_check", description: "Roll the hero's Perception (use when the player looks around, searches or listens). Reveals only what the roll finds: hidden traps, lurking enemies, glints of treasure, stairs, landmarks, room details; describe exactly that.", parameters: obj({}) },
  { name: "talk_to_npc", description: "Exploration only: speak with a person in sight (name, id or role like 'innkeeper'); the hero walks up to them when they are within 30 ft. Marks them met and returns their profile (looks, talent, mannerism, manner, attitude, ideal, bond, flaw) and what they offer. Roleplay them from it; the ideal, bond and flaw are secret until the hero reads them. Use say for what the hero says.", parameters: obj({ npc: { type: "string" }, say: { type: "string" } }, ["npc"]) },
  { name: "insight_check", description: "Roll the hero's Wisdom (Insight) to read a person in sight (within 30 ft): reveals their ideal (total 10+), bond (14+) and flaw or secret (18+). Use when the player studies someone or doubts their honesty.", parameters: obj({ npc: { type: "string" } }, ["npc"]) },
  { name: "npc_change", description: "Record what the story did to a person: a new attitude (friendly, indifferent, hostile) after a betrayal, bribe, threat or kindness, and/or their fate: 'dead' when the hero (or anyone) kills them, 'fled' when they run off. Dead and fled people leave the map and are remembered. Use it AFTER you have narrated it, so the world stays consistent; people can lie, steal, ambush and turn on the hero, and the hero can murder, torture or rob them. Needs a reason.", parameters: obj({ npc: { type: "string" }, attitude: { type: "string", enum: [...ATTITUDES] }, fate: { type: "string", enum: ["dead", "fled"] }, reason: { type: "string" } }, ["npc", "reason"]) },
  {
    name: "move",
    description: "Move the hero (and the party follows). Use for ANY described movement, short or long: direction+feet ('20 feet right'), or toward a place/creature ('stairs', 'tavern', 'market', 'temple', 'ruin', a room id, a companion, a spotted foe, a landmark name, 'x,y'). Exploration stops early at walls, hazards (repeat with confirm=true after asking the player), new rooms, treasure, spotted enemies and combat. In combat on the hero's turn it spends movement (opportunity attacks apply).",
    parameters: obj({ direction: { type: "string" }, feet: { type: "number" }, toward: { type: "string" }, confirm: { type: "boolean" } }),
  },
  { name: "attack", description: "Combat, hero's turn: the Attack action against a visible foe (name or id), with an optional weapon/attack name (default: the first option, multiattack first). Hits, misses and damage are rolled by the engine.", parameters: obj({ target: { type: "string" }, weapon: { type: "string" } }, ["target"]) },
  { name: "dodge", description: "Combat, hero's turn: the Dodge action.", parameters: obj({}) },
  { name: "dash", description: "Combat, hero's turn: the Dash action (extra movement this turn).", parameters: obj({}) },
  { name: "disengage", description: "Combat, hero's turn: the Disengage action (no opportunity attacks when moving away).", parameters: obj({}) },
  { name: "hide", description: "Combat, hero's turn: the Hide action (Stealth against the foes' passive Perception).", parameters: obj({}) },
  { name: "help", description: "Combat, hero's turn: the Help action; the named ally's next attack has advantage.", parameters: obj({ ally: { type: "string" } }, ["ally"]) },
  { name: "end_turn", description: "Combat, hero's turn: end the hero's turn. The engine then runs the enemies' and allies' turns; tell the player they respond and to read the result.", parameters: obj({}) },
  { name: "use_potion", description: "Drink or give a healing potion from the pack (in combat an action; the target must be within 5 ft). target defaults to the hero.", parameters: obj({ item: { type: "string" }, target: { type: "string" } }, ["item"]) },
  { name: "rest", description: "Exploration only: a short (1 hour) or long (8 hours) rest. A wandering monster may interrupt it and start a fight.", parameters: obj({ kind: { type: "string", enum: ["short", "long"] } }, ["kind"]) },
  { name: "light", description: "Light or snuff the party's carried light (on=true/false; omit to toggle). Free in combat.", parameters: obj({ on: { type: "boolean" } }) },
  { name: "descend", description: "Exploration only: go down into a dungeon (the hero must stand on a dungeon entrance or planar gate on the surface, or on the stairs down inside a dungeon; use move toward the entrance's name or 'stairs' first).", parameters: obj({}) },
  { name: "ascend", description: "Exploration only: climb from a dungeon floor's arrival stairs straight back up to the surface entrance (use move toward 'up' first). The floors are forgotten.", parameters: obj({}) },
  { name: "use_portal", description: "Exploration only: step through the teleportation circle the hero stands on to its partner circle elsewhere on the surface (use move toward the circle's name first).", parameters: obj({}) },
  { name: "ambush", description: "Exploration only: sneak attack a spotted group that has not noticed the party (group Stealth check; success surprises them). Starts combat.", parameters: obj({ target: { type: "string" } }) },
  { name: "wait", description: "Exploration only: let time pass (default 6 seconds).", parameters: obj({ seconds: { type: "number" } }) },
];

/** Names of the action tools. */
export const ACTION_TOOL_NAMES: ReadonlySet<string> = new Set(ACTION_TOOLS.map((t) => t.name));

/**
 * Runs one action tool call.
 * Pre: `call.arguments` is a JSON object. Post: a JSON string `{"ok":true,"text":...}` or `{"ok":false,"error":...}`; null when the
 * name is not an action tool. Throws: never.
 */
export function runActionTool(data: GameData, g: GameState, call: ToolCall): string | null {
  if (!ACTION_TOOL_NAMES.has(call.name)) return null;
  const args = (call.arguments ?? {}) as ActionArgs;
  const r = runAction(data, g, call.name, args);
  if (!r) return null;
  return r.ok ? JSON.stringify({ ok: true, text: r.text }) : JSON.stringify({ ok: false, error: r.text });
}

