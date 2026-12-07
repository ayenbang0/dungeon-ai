/**
 * Exploring a floor between fights: moving the party a cell at a time, what the party can see (carried and placed light, darkvision,
 * line of sight) and remembers, doors, terrain hazards, hidden traps, treasure, rests with wandering-monster checks, light fuel,
 * stairs, and noticing monsters (which hands over to the combat controller). Operates on GameState in place; all randomness
 * comes from the run's saved rng stream so a reload replays nothing.
 */
import type { Monster } from "../data/schema.js";
import { type Character, addItem, armorClass, longRest as restLong, removeItem, saveBonus, shortRestHeal, skillBonus } from "../engine/character.js";
import { type RollEvent, carriedLightKind, characterSenses, monsterCombatant, passivePerception } from "../engine/combat.js";
import { type GameData, campaignById } from "../engine/data.js";
import { emitFx } from "../engine/fx.js";
import { hashSeed } from "../engine/rng.js";
import { parseDice, roll, rollD20 } from "../engine/dice.js";
import { buildEncounter } from "../engine/encounters.js";
import { arcaneRecovery, refreshFeatures, songOfRestDie } from "../engine/featureRules.js";
import {
  type LightField, type LightKind, type LightSource, type Pos, type Viewer, LIGHT_RADII, MaskedCells, TERRAIN, type TerrainKind, computeLightField,
  distanceFeet, hasLineOfSight, parseSenses, perceives, posKey, setTerrain, terrainAt, visibleMask,
} from "../engine/environment.js";
import { type Rng, createRng } from "../engine/rng.js";
import { formatCopper } from "../engine/tables.js";
import { cellsAround, npcAt, npcCells } from "./cells.js";
import { wanderNpcs } from "./npcs.js";
import { roomAt } from "./floor.js";
import { type SurfaceEvent, rollSurfaceEvent, surfaceEncounter, travelCheck } from "./events.js";
import { chapterIndex } from "./landmarks.js";
import { type FloorEncounter, type GameState, pc, say } from "./state.js";
import { dungeonAt, portalPartner } from "./world.js";

// ------------------------------------------------------------------ rng

/** Runs `f` with the run's rng and stores the advanced stream back. */
export function withRng<T>(g: GameState, f: (rng: Rng) => T): T {
  const rng = createRng(g.rngState);
  try { return f(rng); } finally { g.rngState = rng.state; }
}

const d20Roll = (kind: RollEvent["kind"], label: string, r: { kept: number; dice: readonly number[] }, modifier: number, dc?: number): RollEvent => {
  const total = r.kept + modifier;
  return {
    kind, label, sides: 20, dice: [...r.dice], kept: [r.kept], modifier, total, ...(dc !== undefined ? { against: { label: "DC" as const, value: dc } } : {}),
    outcome: dc === undefined ? "info" : r.kept === 20 ? "crit" : r.kept === 1 ? "fumble" : total >= dc ? "success" : "failure",
  };
};

// ------------------------------------------------------------------ light and sight

/** Hours a light item burns, read from its catalog summary ("burning an hour", "6 hours on a pint of oil"). Lanterns burn 6 hours per flask (PHB). */
export function burnHours(data: GameData, itemName: string): number {
  const s = data.items.find(itemName)?.summary ?? "";
  const m = /(\d+|an?)\s+hours?/i.exec(s);
  if (m) return /^an?$/i.test(m[1] as string) ? 1 : Number(m[1]);
  return /lantern|lamp/i.test(itemName) ? 6 : 1;
}

/** The party member and item that can provide a light, PC first. */
function lightSupply(g: GameState): { owner: Character; item: string; kind: LightKind } | null {
  for (const ch of g.party) {
    const kind = carriedLightKind(ch);
    if (!kind) continue;
    const entry = ch.inventory.find((i) => i.qty > 0 && (kind === "torch" ? /^torch$/i.test(i.name) : kind === "candle" ? /^candle/i.test(i.name) : /^lantern|^lamp$/i.test(i.name)));
    if (entry) return { owner: ch, item: entry.name, kind };
  }
  return null;
}

/** Lights carried by the party: the leader's torch/lantern while lit. */
export function partyLights(g: GameState): LightSource[] {
  if (!g.light.lit || !g.light.kind) return [];
  const p = g.floor.positions[0] as Pos;
  return [{ id: "party-light", pos: p, ...LIGHT_RADII[g.light.kind] }];
}

interface SightCache { sig: string; field: LightField; mask: Uint8Array; visible: MaskedCells }
const SIGHT = new WeakMap<GameState, SightCache>();

function sightSig(g: GameState): string {
  return `${g.depth}|${g.floor.layout.env.revision}|${g.light.lit}|${g.light.kind}|${g.floor.positions.map(posKey).join(";")}|${g.party.map((c) => c.hp.current > 0).join("")}`;
}

/** Viewers for every conscious party member. */
export function partyViewers(data: GameData, g: GameState): Viewer[] {
  return g.party.flatMap((ch, i) => (ch.hp.current > 0 ? [{ pos: g.floor.positions[i] as Pos, senses: characterSenses(data, ch), blinded: false, seesInvisible: false }] : []));
}

function sight(data: GameData, g: GameState): SightCache {
  const sig = sightSig(g);
  const hit = SIGHT.get(g);
  if (hit && hit.sig === sig) return hit;
  const field = computeLightField(g.floor.layout.env, partyLights(g));
  const mask = visibleMask(g.floor.layout.env, field, partyViewers(data, g));
  const c = { sig, field, mask, visible: new MaskedCells(g.floor.layout.env.width, mask) };
  SIGHT.set(g, c);
  return c;
}

/** Light level of every cell on the floor right now. */
export const floorField = (data: GameData, g: GameState): LightField => sight(data, g).field;
/** Cells the party can see right now ("x,y" keys). */
export const visibleNow = (data: GameData, g: GameState): ReadonlySet<string> => sight(data, g).visible;

/** Records the cells in view as explored. Post: every cell of `visibleNow` is "1" in `g.floor.explored`. */
export function markExplored(data: GameData, g: GameState): void {
  const mask = sight(data, g).mask;
  const explored = g.floor.explored;
  let out: string[] | undefined;
  for (let i = 0; i < mask.length; i++) {
    if (mask[i] && explored.charCodeAt(i) !== 49) { out ??= explored.split(""); out[i] = "1"; }
  }
  if (out) g.floor.explored = out.join("");
}

export const isExplored = (g: GameState, p: Pos): boolean => g.floor.explored[p.y * g.floor.layout.env.width + p.x] === "1";

/** Lights the party's light (a fresh torch or flask if the last burned out) or puts it out. Returns what happened. */
export function toggleLight(data: GameData, g: GameState): string {
  const at = (on: boolean): void => { if (g.light.kind) emitFx({ kind: "light", pos: { ...(g.floor.positions[0] as Pos) }, lightKind: g.light.kind, on }); };
  if (g.light.lit) { g.light.lit = false; say(g, `You shield the ${g.light.kind}; darkness closes in.`, "info"); at(false); return "snuffed"; }
  if (g.light.secondsLeft > 0 && g.light.kind) { g.light.lit = true; say(g, `You relight the ${g.light.kind}.`, "info"); at(true); return "lit"; }
  const lit = lightFresh(data, g);
  if (lit) at(true);
  return lit ? "lit" : "none";
}

function lightFresh(data: GameData, g: GameState): boolean {
  const s = lightSupply(g);
  if (!s) { say(g, "No torches or lanterns left to light.", "warn"); return false; }
  if (s.kind === "lantern") {
    const oilOwner = g.party.find((c) => c.inventory.some((i) => i.qty > 0 && /^oil \(flask\)$/i.test(i.name)));
    if (!oilOwner && g.light.kind !== "lantern") { say(g, `${s.owner.name}'s ${s.item} has no oil.`, "warn"); }
    if (oilOwner) removeItem(oilOwner, "Oil (flask)", 1);
    else { say(g, "No oil for the lantern.", "warn"); return false; }
  } else removeItem(s.owner, s.item, 1);
  g.light = { lit: true, kind: s.kind, secondsLeft: Math.round(burnHours(data, s.kind === "lantern" ? s.item : s.item) * 3600) };
  say(g, `${s.owner.name} lights a ${s.item.toLowerCase()} (${Math.round(g.light.secondsLeft / 3600)} h).`, "info");
  return true;
}

/** Advances the clock; burning lights use up fuel and the next torch is lit when one burns out. */
export function passTime(data: GameData, g: GameState, seconds: number, opts: { lightBurns?: boolean } = {}): void {
  g.seconds += seconds;
  if (!g.light.lit || opts.lightBurns === false) return;
  g.light.secondsLeft -= seconds;
  if (g.light.secondsLeft <= 0) {
    g.light.secondsLeft = 0;
    g.light.lit = false;
    say(g, `The ${g.light.kind} gutters out.`, "warn");
    lightFresh(data, g);
  }
}

// ------------------------------------------------------------------ damage outside combat

/** Applies damage to a party member outside combat (0 HP: an ally may stabilize with DC 10 Medicine, else death saves). */
export function hurtMember(data: GameData, g: GameState, rng: Rng, idx: number, amount: number, cause: string): void {
  const ch = g.party[idx] as Character;
  let dmg = amount;
  if (ch.hp.temp > 0) { const t = Math.min(ch.hp.temp, dmg); ch.hp.temp -= t; dmg -= t; }
  const before = ch.hp.current;
  ch.hp.current = Math.max(0, ch.hp.current - dmg);
  say(g, `${ch.name} takes ${amount} damage from ${cause} (${ch.hp.current}/${ch.hp.max}).`, "bad");
  if (ch.hp.current > 0) return;
  if (dmg - before >= ch.hp.max) { killMember(data, g, idx, cause); return; }
  say(g, `${ch.name} falls unconscious!`, "bad");
  const helper = g.party.map((c, i) => ({ c, i })).filter(({ c, i }) => i !== idx && c.hp.current > 0).sort((a, b) => skillBonus(b.c, "medicine") - skillBonus(a.c, "medicine"))[0];
  if (helper) {
    const r = rollD20(rng);
    const bonus = skillBonus(helper.c, "medicine");
    g.rollQueue.push(d20Roll("check", `${helper.c.name} Medicine to stabilize`, r, bonus, 10));
    if (r.kept + bonus >= 10) { stabilized(g, rng, ch); return; }
    say(g, `${helper.c.name} fails to staunch the bleeding.`, "bad");
  }
  let ok = 0, bad = 0;
  while (ok < 3 && bad < 3) {
    const r = rollD20(rng);
    g.rollQueue.push(d20Roll("death-save", `${ch.name} death save`, r, 0, 10));
    if (r.kept === 20) { ch.hp.current = 1; say(g, `${ch.name} rallies with a natural 20!`, "good"); return; }
    if (r.kept === 1) bad += 2; else if (r.kept >= 10) ok += 1; else bad += 1;
  }
  if (bad >= 3) killMember(data, g, idx, cause); else stabilized(g, rng, ch);
}

function stabilized(g: GameState, rng: Rng, ch: Character): void {
  const hours = rng.int(1, 4);
  g.seconds += hours * 3600;
  ch.hp.current = 1;
  say(g, `${ch.name} is stable and comes to after ${hours} hour${hours > 1 ? "s" : ""} with 1 HP.`, "info");
}

/** Permadeath: a dead companion leaves the party; the player character's death ends the run. */
export function killMember(_data: GameData, g: GameState, idx: number, cause: string): void {
  const ch = g.party[idx] as Character;
  ch.hp.current = 0;
  if (idx === 0) {
    g.phase = "dead";
    g.deathCause = cause;
    say(g, `${ch.name} dies (${cause}).`, "bad");
    return;
  }
  g.party.splice(idx, 1);
  g.floor.positions.splice(idx, 1);
  g.deeds.push(`Lost ${ch.name} the ${ch.className} to ${cause} on floor ${g.depth}.`);
  say(g, `${ch.name} is dead. Permadeath: they will not return.`, "bad");
}

/** Out-of-combat effect of entering a hazardous cell (falls, burns, webs, ice). */
function enterTerrain(data: GameData, g: GameState, rng: Rng, idx: number, kind: TerrainKind): void {
  const t = TERRAIN[kind];
  const e = t.onEnter;
  const ch = g.party[idx];
  if (!e || !ch) return;
  if (e.fallFeet) fall(data, g, rng, idx, e.fallFeet, t.label);
  if (e.damage && g.party[idx] === ch) {
    const r = roll(e.damage.dice, rng);
    g.rollQueue.push({ kind: "damage", label: `${t.label} burns ${ch.name}`, sides: parseDice(e.damage.dice).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" });
    hurtMember(data, g, rng, idx, r.total, t.label);
  }
  if (e.condition?.save && g.party[idx] === ch && ch.hp.current > 0) {
    const b = saveBonus(ch, e.condition.save.ability);
    const r = rollD20(rng);
    g.rollQueue.push(d20Roll("save", `${ch.name} ${e.condition.save.ability.toUpperCase()} save vs ${t.label}`, r, b, e.condition.save.dc));
    if (r.kept + b < e.condition.save.dc) {
      if (e.condition.name === "restrained") { passTime(data, g, 60); say(g, `${ch.name} is caught in the ${t.label} and takes a minute to cut free.`, "warn"); }
      else say(g, `${ch.name} slips and falls prone on the ${t.label}.`, "warn");
    }
  }
}

function fall(data: GameData, g: GameState, rng: Rng, idx: number, feet: number, what: string): void {
  const ch = g.party[idx] as Character;
  const dice = Math.min(20, Math.floor(feet / 10));
  if (dice < 1) return;
  const r = roll(`${dice}d6`, rng);
  g.rollQueue.push({ kind: "fall", label: `${ch.name} falls ${feet} ft`, sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" });
  say(g, `${ch.name} plunges ${feet} ft into the ${what}!`, "bad");
  hurtMember(data, g, rng, idx, r.total, `a ${feet}-foot fall`);
  if (g.party[idx] === ch && ch.hp.current > 0) { passTime(data, g, 60); say(g, `${ch.name} climbs back out.`, "info"); }
}

function springTrap(data: GameData, g: GameState, rng: Rng, idx: number, ti: number): void {
  const trap = g.floor.traps[ti];
  const ch = g.party[idx];
  if (!trap || !ch) return;
  trap.sprung = true;
  trap.found = true;
  if (trap.kind === "pit") {
    say(g, `A hidden pit opens under ${ch.name}!`, "bad");
    setTerrain(g.floor.layout.env, trap.pos, "pit");
    emitFx({ kind: "terrain", cells: [{ ...trap.pos }], from: "mixed", to: "pit", cause: "trap springs", seed: hashSeed(`pit|${trap.pos.x},${trap.pos.y}`) });
    const b = saveBonus(ch, "dex");
    const r = rollD20(rng);
    g.rollQueue.push(d20Roll("save", `${ch.name} DEX save vs pit trap`, r, b, trap.saveDc));
    if (r.kept + b >= trap.saveDc) { say(g, `${ch.name} catches the edge and scrambles clear.`, "good"); return; }
    fall(data, g, rng, idx, trap.fallFeet, "pit");
    return;
  }
  say(g, `Click. Darts hiss from the walls at ${ch.name}!`, "bad");
  const r = rollD20(rng);
  const ac = armorOf(data, ch);
  const total = r.kept + trap.attackBonus;
  const hit = r.kept === 20 || (r.kept !== 1 && total >= ac);
  g.rollQueue.push({ kind: "attack", label: `Dart trap vs ${ch.name}`, sides: 20, dice: [...r.dice], kept: [r.kept], modifier: trap.attackBonus, total, against: { label: "AC", value: ac }, outcome: r.kept === 20 ? "crit" : r.kept === 1 ? "fumble" : hit ? "hit" : "miss" });
  if (!hit) { say(g, "The darts clatter harmlessly off the stone.", "good"); return; }
  const dmg = roll(trap.damage, rng);
  g.rollQueue.push({ kind: "damage", label: "Dart damage", sides: parseDice(trap.damage).sides, dice: [...dmg.rolls], kept: [...dmg.rolls], modifier: 0, total: dmg.total, outcome: "info" });
  hurtMember(data, g, rng, idx, dmg.total, "a dart trap");
}

const armorOf = (data: GameData, ch: Character): number => armorClass(data, ch);

/** Passive Perception notices hidden traps within 10 ft that the party can see. */
function spotTraps(data: GameData, g: GameState): void {
  const visible = visibleNow(data, g);
  for (const t of g.floor.traps) {
    if (t.found || !visible.has(posKey(t.pos))) continue;
    g.party.forEach((ch, i) => {
      if (t.found || ch.hp.current <= 0) return;
      const p = g.floor.positions[i] as Pos;
      if (distanceFeet(p, t.pos) > 10) return;
      if (10 + skillBonus(ch, "perception") >= t.dc) {
        t.found = true;
        if (t.kind === "pit") setTerrain(g.floor.layout.env, t.pos, "pit");
        say(g, `${ch.name} spots a hidden ${t.kind === "pit" ? "pit" : "dart trap"} (passive Perception ${10 + skillBonus(ch, "perception")} vs DC ${t.dc}).`, "warn");
      }
    });
  }
}

// ------------------------------------------------------------------ noticing monsters

export interface Notice { index: number; partySees: boolean; foesSee: boolean }

const monsterOf = (data: GameData, name: string): Monster | undefined => data.monsters.find(name);

/** Who perceives whom between the party and encounter `index` (monster senses from their stat blocks; within 10 ft, noise gives both sides away). */
export function noticeBetween(data: GameData, g: GameState, index: number): Notice {
  const enc = g.floor.encounters[index] as FloorEncounter;
  const env = g.floor.layout.env;
  const field = floorField(data, g);
  const viewers = partyViewers(data, g);
  let partySees = false, foesSee = false;
  for (const f of enc.foes) {
    const m = monsterOf(data, f.name);
    for (const v of viewers) {
      if (distanceFeet(v.pos, f.pos) <= 10) { partySees = true; foesSee = true; }
      if (!partySees && perceives(env, field, v, { pos: f.pos, invisible: false, flying: false }).sight !== "unseen") partySees = true;
      if (!foesSee && m) {
        const fv: Viewer = { pos: f.pos, senses: parseSenses(m.senses), blinded: false, seesInvisible: false };
        if (perceives(env, field, fv, { pos: v.pos, invisible: false, flying: false }).sight !== "unseen") foesSee = true;
      }
    }
  }
  return { index, partySees, foesSee };
}

// ------------------------------------------------------------------ moving

/** True once the player character has died (read through a function so earlier phase checks do not narrow it). */
export const runOver = (g: GameState): boolean => g.phase === "dead";

export type StepEvent =
  | { kind: "room"; roomId: number; role: string }
  | { kind: "spotted"; index: number }
  | { kind: "treasure"; items: string[]; cp: number }
  | { kind: "stairs"; name?: string }
  | { kind: "upstairs" }
  | { kind: "portal"; name: string }
  | { kind: "event"; id: string; title: string; text: string }
  | { kind: "landmark"; name: string }
  | { kind: "combat"; index: number; surprised?: "party" | "foes" };

export interface StepResult {
  moved: boolean;
  /** Why the step did not happen. */
  blocked?: string;
  /** The step enters a hazard: repeat with `confirm` to go ahead. */
  confirm?: string;
  events: StepEvent[];
}

/** Returns the encounter index and foe at `p`, if a waiting monster stands there. */
export function foeAt(g: GameState, p: Pos): { index: number; name: string } | undefined {
  for (let i = 0; i < g.floor.encounters.length; i++) {
    const e = g.floor.encounters[i] as FloorEncounter;
    if (e.cleared) continue;
    const f = e.foes.find((x) => x.pos.x === p.x && x.pos.y === p.y);
    if (f) return { index: i, name: f.name };
  }
  return undefined;
}

/**
 * Moves the party leader one cell (dx, dy in -1..1); companions follow in file. Opens closed doors (a step without moving),
 * asks before hazards and known traps, applies terrain and traps, picks up treasure, and reports rooms entered, monsters spotted
 * and fights that start (the caller hands those to the combat controller). No-op outside exploration.
 */
export function step(data: GameData, g: GameState, dx: number, dy: number, opts: { confirm?: boolean } = {}): StepResult {
  const res: StepResult = { moved: false, events: [] };
  if (g.phase !== "explore") return { ...res, blocked: "not exploring" };
  const env = g.floor.layout.env;
  const from = g.floor.positions[0] as Pos;
  const to = { x: from.x + dx, y: from.y + dy };
  if (to.x < 0 || to.y < 0 || to.x >= env.width || to.y >= env.height) return { ...res, blocked: "edge of the map" };
  const kind = terrainAt(env, to);
  const t = TERRAIN[kind];
  if (!t.passable) return { ...res, blocked: t.label };
  const person = npcAt(g.floor, to);
  if (person) return { ...res, blocked: `${person.name} (${person.title}) is in the way; talk to them instead` };
  const foe = foeAt(g, to);
  if (foe) {
    const n = noticeBetween(data, g, foe.index);
    const enc = g.floor.encounters[foe.index] as FloorEncounter;
    res.events.push({ kind: "combat", index: foe.index, ...(enc.spotted && !n.foesSee ? { surprised: "foes" as const } : {}) });
    return res;
  }
  if (kind === "door-closed") {
    setTerrain(env, to, "door-open");
    passTime(data, g, 1);
    say(g, "The door creaks open.", "info");
    g.turn += 1;
    markExplored(data, g);
    checkNotice(data, g, res);
    return res;
  }
  const trapIdx = g.floor.traps.findIndex((x) => x.pos.x === to.x && x.pos.y === to.y && x.found && !x.sprung);
  if ((t.onEnter || trapIdx >= 0) && !opts.confirm) return { ...res, confirm: trapIdx >= 0 ? `a ${g.floor.traps[trapIdx]?.kind === "pit" ? "pit trap" : "dart trap"}` : t.label };
  const mate = g.floor.positions.findIndex((p, i) => i > 0 && p.x === to.x && p.y === to.y);
  const old = g.floor.positions.map((p) => ({ ...p }));
  if (mate > 0) {
    g.floor.positions[mate] = { ...from };
    g.floor.positions[0] = to;
  } else {
    g.floor.positions[0] = to;
    for (let i = 1; i < g.floor.positions.length; i++) {
      const target = old[i - 1] as Pos;
      const here = old[i] as Pos;
      if (Math.max(Math.abs(here.x - (g.floor.positions[i - 1] as Pos).x), Math.abs(here.y - (g.floor.positions[i - 1] as Pos).y)) <= 1 && i > 1) continue;
      const tt = TERRAIN[terrainAt(env, target)];
      const trapped = g.floor.traps.some((x) => x.pos.x === target.x && x.pos.y === target.y && x.found && !x.sprung);
      if (tt.onEnter || trapped) continue;
      g.floor.positions[i] = { ...target };
    }
  }
  res.moved = true;
  g.turn += 1;
  wanderNpcs(g);
  passTime(data, g, t.moveCost);
  withRng(g, (rng) => {
    // Terrain and traps for everyone who changed cell (back to front so a death does not shift indexes still to visit).
    for (let i = g.floor.positions.length - 1; i >= 0; i--) {
      const p = g.floor.positions[i] as Pos;
      const o = old[i] as Pos;
      if (p.x === o.x && p.y === o.y) continue;
      enterTerrain(data, g, rng, i, terrainAt(env, p));
      if (runOver(g)) return;
      const ti = g.floor.traps.findIndex((x) => x.pos.x === p.x && x.pos.y === p.y && !x.sprung);
      if (ti >= 0 && g.party[i]) springTrap(data, g, rng, i, ti);
      if (runOver(g)) return;
    }
  });
  if (runOver(g)) return res;
  markExplored(data, g);
  spotTraps(data, g);
  const loot = g.floor.treasures.find((x) => !x.taken && x.pos.x === to.x && x.pos.y === to.y);
  if (loot) {
    loot.taken = true;
    const hero = pc(g);
    hero.cp += loot.cp;
    for (const n of loot.itemNames) addItem(data, hero, n, 1);
    say(g, `Treasure! ${[formatCopper(loot.cp), ...loot.itemNames].filter(Boolean).join(", ")}.`, "loot");
    res.events.push({ kind: "treasure", items: [...loot.itemNames], cp: loot.cp });
  }
  const room = roomAt(g.floor.layout, to);
  if (room && !g.floor.visitedRooms.includes(room.id)) {
    g.floor.visitedRooms.push(room.id);
    res.events.push({ kind: "room", roomId: room.id, role: room.role });
  }
  if (g.depth === 0) {
    const entrance = dungeonAt(g, to);
    if (entrance) {
      say(g, `${entrance.name}: a way down into the dark. Tell the GM you want to descend.`, "info");
      res.events.push({ kind: "stairs", name: entrance.name });
    }
    const circle = g.floor.landmarks?.find((l) => l.portal?.kind === "circle" && l.pos.x === to.x && l.pos.y === to.y);
    if (circle && portalPartner(g, circle)) {
      say(g, `${circle.name}: a circle of standing power hums under your feet. Tell the GM you want to use the portal.`, "info");
      res.events.push({ kind: "portal", name: circle.name });
    }
  } else {
    if (to.x === g.floor.layout.exit.x && to.y === g.floor.layout.exit.y && g.depth < g.finalDepth) {
      say(g, "Stairs lead down into the dark. Tell the GM you want to descend.", "info");
      res.events.push({ kind: "stairs" });
    }
    if (to.x === g.floor.layout.start.x && to.y === g.floor.layout.start.y) {
      say(g, "The arrival stairs lead back up to the surface. Tell the GM you want to ascend.", "info");
      res.events.push({ kind: "upstairs" });
    }
  }
  for (const name of discoverLandmarks(g)) res.events.push({ kind: "landmark", name });
  if (g.depth === 0) surfaceTravel(data, g, res, t.moveCost);
  checkNotice(data, g, res);
  return res;
}

// ------------------------------------------------------------------ surface events and encounters


/** The terrain kind most common within two cells of the leader (what the surface events and encounters are drawn for). */
function surfaceTerrain(g: GameState): TerrainKind {
  const env = g.floor.layout.env;
  const p = g.floor.positions[0] as Pos;
  const tally = new Map<TerrainKind, number>();
  for (let y = p.y - 2; y <= p.y + 2; y++) for (let x = p.x - 2; x <= p.x + 2; x++) {
    if (x < 0 || y < 0 || x >= env.width || y >= env.height) continue;
    const k = terrainAt(env, { x, y });
    tally.set(k, (tally.get(k) ?? 0) + 1);
  }
  return [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? terrainAt(env, p);
}

/**
 * Free cells for a group of `count` creatures 30-70 ft from the leader (any distance when the area is cramped), clear of the party and
 * of living foes. Post: at most `count` distinct standable cells, maybe none.
 */
function placeGroup(g: GameState, rng: Rng, count: number, minFt: number, maxFt: number): Pos[] {
  const env = g.floor.layout.env;
  const leader = g.floor.positions[0] as Pos;
  const taken = new Set<string>([...npcCells(g.floor), ...g.floor.positions.map(posKey), ...g.floor.encounters.flatMap((e) => (e.cleared ? [] : e.foes.map((f) => posKey(f.pos))))]);
  const all = cellsAround(env, leader, 500, taken);
  const ring = all.filter((p) => distanceFeet(p, leader) >= minFt && distanceFeet(p, leader) <= maxFt);
  const anchor = ring.length > 0 ? rng.pick(ring) : (all[all.length - 1] ?? leader);
  return cellsAround(env, anchor, count, taken);
}

/** Puts a group of surface monsters (catalog names) on the map as an unspotted encounter near the party; false when no cell fits. */
function addSurfaceEncounter(data: GameData, g: GameState, rng: Rng, names: readonly string[]): boolean {
  const known = names.filter((n) => data.monsters.find(n));
  const cells = placeGroup(g, rng, known.length, 30, 70);
  if (cells.length === 0) return false;
  g.floor.encounters = g.floor.encounters.filter((e) => !e.cleared);
  g.floor.encounters.push({ roomId: -1, difficulty: "wandering", foes: known.slice(0, cells.length).map((name, i) => ({ name, pos: cells[i] as Pos })), cleared: false, boss: false, spotted: false });
  return true;
}

/** Applies a random surface event's engine effect to the party. Pre: depth 0, exploring. Post: messages say what happened; the run may end if the hero dies. */
function applyEvent(data: GameData, g: GameState, rng: Rng, ev: SurfaceEvent): void {
  g.recentEvents = [...(g.recentEvents ?? []), ev.id].slice(-6);
  say(g, `${ev.title}. ${ev.text}`, "gm");
  const fx = ev.effect;
  if (!fx) return;
  const hero = pc(g);
  if (fx.gold) { hero.cp += fx.gold * 100; say(g, `You gain ${fx.gold} gp.`, "loot"); }
  if (fx.item && data.items.find(fx.item)) { addItem(data, hero, fx.item, 1); say(g, `You gain ${fx.item}.`, "loot"); }
  if (fx.heal) for (const ch of g.party) if (ch.hp.current > 0 && ch.hp.current < ch.hp.max) ch.hp.current = Math.min(ch.hp.max, ch.hp.current + fx.heal);
  if (fx.heal) say(g, `The party is soothed: up to ${fx.heal} HP restored each.`, "good");
  if (fx.rest === "short") recoverShort(data, g, rng);
  if (fx.damage) {
    const dmg = fx.damage;
    for (let i = g.party.length - 1; i >= 0; i--) {
      const ch = g.party[i] as Character;
      if (ch.hp.current <= 0) continue;
      const r = roll(dmg.dice, rng);
      g.rollQueue.push({ kind: "damage", label: `${ev.title}: ${dmg.type} on ${ch.name}`, sides: parseDice(dmg.dice).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" });
      let amount = r.total;
      if (dmg.save) {
        const b = saveBonus(ch, dmg.save.ability);
        const d = rollD20(rng);
        g.rollQueue.push(d20Roll("save", `${ch.name} ${dmg.save.ability.toUpperCase()} save vs ${ev.title}`, d, b, dmg.save.dc));
        if (d.kept + b >= dmg.save.dc) amount = Math.floor(amount / 2);
      }
      hurtMember(data, g, rng, i, amount, `${ev.title} (${dmg.type})`);
      if (runOver(g)) return;
    }
  }
  if (fx.condition) say(g, `The party is left ${fx.condition}.`, "warn");
  if (fx.hint) {
    const lm = g.floor.landmarks?.find((l) => l.name === fx.hint);
    if (lm && !lm.discovered) { lm.discovered = true; say(g, `You learn of ${lm.name}.`, "info"); }
  }
  if (fx.encounter && addSurfaceEncounter(data, g, rng, fx.encounter.monsters)) say(g, "Something is coming.", "warn");
}

/** Context a surface event or encounter is drawn for. */
function surfaceContext(g: GameState): { levels: number[]; terrain: TerrainKind; hour: number; weather: string } {
  return { levels: g.party.map((c) => c.level), terrain: surfaceTerrain(g), hour: Math.floor(g.seconds / 3600 + 8) % 24, weather: g.floor.layout.env.weather };
}

/** One roll for a random event on a surface event check; applies it and returns it. */
function rollEvent(data: GameData, g: GameState, rng: Rng): SurfaceEvent | null {
  const names = (g.floor.landmarks ?? []).filter((l) => l.kind !== "town" && !l.discovered).map((l) => l.name);
  const ev = rollSurfaceEvent(data, rng, { ...surfaceContext(g), landmarkNames: names, recent: g.recentEvents ?? [] });
  if (ev) applyEvent(data, g, rng, ev);
  return ev;
}

/** After a surface step: maybe a random event (applied, reported as a step event) or a wandering group that appears near the party. */
function surfaceTravel(data: GameData, g: GameState, res: StepResult, moveCost: number): void {
  withRng(g, (rng) => {
    const check = travelCheck(rng, 1, moveCost / 3600);
    if (check === "event") {
      const ev = rollEvent(data, g, rng);
      if (ev) res.events.push({ kind: "event", id: ev.id, title: ev.title, text: ev.text });
    } else if (check === "encounter") {
      const enc = surfaceEncounter(data, rng, { ...surfaceContext(g), difficulty: rng.next() < 0.6 ? "easy" : "medium" });
      if (addSurfaceEncounter(data, g, rng, enc.monsters)) say(g, enc.flavor, "warn");
    }
  });
}

/**
 * The check a rest rolls: in a dungeon one wandering-monster check (1 on d6); in the open the surface travel check over `hours`
 * (an event is applied and the rest goes on). Returns true when a wandering group interrupts.
 */
function restInterrupted(data: GameData, g: GameState, rng: Rng, label: string, hours: number): boolean {
  if (g.depth > 0) return wanderCheck(g, rng, label);
  const check = travelCheck(rng, 0, hours);
  if (check === "event") rollEvent(data, g, rng);
  return check === "encounter";
}

function checkNotice(data: GameData, g: GameState, res: StepResult): void {
  g.floor.encounters.forEach((enc, i) => {
    if (enc.cleared || res.events.some((e) => e.kind === "combat")) return;
    const n = noticeBetween(data, g, i);
    if (n.foesSee) {
      res.events.push({ kind: "combat", index: i, ...(n.partySees ? {} : { surprised: "party" as const }) });
      return;
    }
    if (n.partySees && !enc.spotted) {
      enc.spotted = true;
      say(g, `You spot ${describeFoes(enc)} ahead; they have not noticed you. Tell the GM if you want to ambush them or sneak around.`, "warn");
      res.events.push({ kind: "spotted", index: i });
    }
  });
}

export function describeFoes(enc: FloorEncounter): string {
  const counts = new Map<string, number>();
  for (const f of enc.foes) counts.set(f.name, (counts.get(f.name) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c > 1 ? `${c} ${n}s` : `a ${n}`)).join(" and ");
}

/** Spotted encounters whose monsters have not noticed the party. */
export function unawareSpotted(data: GameData, g: GameState): number[] {
  return g.floor.encounters.flatMap((e, i) => (!e.cleared && e.spotted && !noticeBetween(data, g, i).foesSee ? [i] : []));
}

/**
 * Sneak attack on a spotted group: group Dexterity (Stealth) check (half the party must succeed) against the highest passive
 * Perception among the monsters. Success: the monsters are surprised. Returns the surprise outcome for startFloorCombat.
 */
export function ambushRoll(data: GameData, g: GameState, index: number): "foes" | undefined {
  const enc = g.floor.encounters[index] as FloorEncounter;
  const best = Math.max(...enc.foes.map((f) => { const m = monsterOf(data, f.name); return m ? m.passivePerception || passivePerception(monsterCombatant(m, "x", f.pos)) : 10; }));
  return withRng(g, (rng) => {
    let ok = 0;
    const living = g.party.filter((c) => c.hp.current > 0);
    for (const ch of living) {
      const b = skillBonus(ch, "stealth");
      const r = rollD20(rng);
      g.rollQueue.push(d20Roll("check", `${ch.name} Stealth`, r, b, best));
      if (r.kept + b >= best) ok += 1;
    }
    const success = ok * 2 >= living.length;
    say(g, success ? "You creep up unseen. The enemy is surprised!" : "Someone kicks a stone; the enemy whirls around.", success ? "good" : "warn");
    return success ? "foes" : undefined;
  });
}

// ------------------------------------------------------------------ rests

export interface RestResult { ok: boolean; reason?: string; interrupted?: { foes: string[]; positions: Pos[] } }

/** A wandering group a few rooms' walk away out of the party's sight (dungeon) or in the open country 30-70 ft off (surface). */
function wanderers(data: GameData, g: GameState, rng: Rng): { foes: string[]; positions: Pos[] } {
  const levels = g.party.map((c) => c.level);
  const difficulty = rng.next() < 0.6 ? "easy" : "medium";
  if (g.depth === 0) {
    const names = surfaceEncounter(data, rng, { ...surfaceContext(g), difficulty }).monsters.filter((n) => data.monsters.find(n));
    const cells = placeGroup(g, rng, names.length, 30, 70);
    return { foes: names.slice(0, cells.length), positions: cells };
  }
  const enc = buildEncounter(data, rng, levels, difficulty, { environments: ["underdark", "dungeon", "any"] });
  const env = g.floor.layout.env;
  const visible = visibleNow(data, g);
  const leader = g.floor.positions[0] as Pos;
  const taken = new Set<string>([...npcCells(g.floor), ...g.floor.positions.map(posKey), ...g.floor.encounters.flatMap((e) => (e.cleared ? [] : e.foes.map((f) => posKey(f.pos))))]);
  const all = cellsAround(env, leader, 400, taken);
  const far = all.filter((p) => !visible.has(posKey(p)) && distanceFeet(p, leader) >= 30 && distanceFeet(p, leader) <= 80);
  const anchor = far.length > 0 ? rng.pick(far) : (all.filter((p) => !visible.has(posKey(p)))[0] ?? all[all.length - 1] ?? leader);
  const cells = cellsAround(env, anchor, enc.monsters.length, taken);
  return { foes: enc.monsters.slice(0, cells.length).map((m) => m.name), positions: cells };
}

/** One wandering-monster check (1 in 6). */
function wanderCheck(g: GameState, rng: Rng, label: string): boolean {
  const d = rng.int(1, 6);
  g.rollQueue.push({ kind: "check", label, sides: 6, dice: [d], kept: [d], modifier: 0, total: d, against: { label: "DC", value: 1 }, outcome: d === 1 ? "failure" : "success" });
  return d === 1;
}

/**
 * Short rest (1 hour): each member spends hit dice until healed or out (plus Song of Rest); warlock pact slots, short-rest
 * features (Second Wind, Action Surge, Ki, Channel Divinity...) and Arcane Recovery return. A 1-in-6 wandering check
 * can interrupt it (no benefit; the caller starts the fight from `interrupted`).
 */
export function shortRest(data: GameData, g: GameState): RestResult {
  if (g.phase !== "explore") return { ok: false, reason: "not now" };
  return withRng(g, (rng) => {
    if (restInterrupted(data, g, rng, "Wandering monster check (1 on d6)", 1)) {
      passTime(data, g, rng.int(5, 50) * 60, { lightBurns: false });
      const w = wanderers(data, g, rng);
      if (w.foes.length > 0) { say(g, "Footsteps! Something finds you before the rest is done.", "bad"); return { ok: false, interrupted: w }; }
    }
    passTime(data, g, 3600, { lightBurns: false });
    recoverShort(data, g, rng);
    return { ok: true };
  });
}

/** What a short rest gives (hit dice spent, Song of Rest, pact slots, short-rest features, Arcane Recovery); the hour itself is the caller's. */
function recoverShort(data: GameData, g: GameState, rng: Rng): void {
  const song = songOfRestDie(g.party);
  for (const ch of g.party) {
    const cls = data.classes.require(ch.className);
    let healed = 0;
    let spent = false;
    while (ch.hp.current < ch.hp.max && ch.hitDiceLeft > 0) {
      const before = ch.hp.current;
      healed += shortRestHeal(ch, 1, cls.hitDie, rng);
      spent = true;
      if (ch.hp.current === before && ch.hitDiceLeft === 0) break;
    }
    // Song of Rest: a creature that spends hit dice while the bard performs regains an extra die of hit points.
    if (song && spent && ch.hp.current < ch.hp.max) {
      const extra = roll(song, rng).total;
      const before = ch.hp.current;
      ch.hp.current = Math.min(ch.hp.max, ch.hp.current + extra);
      healed += ch.hp.current - before;
    }
    if (cls.spellcasting?.kind === "pact") ch.slotsUsed = new Array<number>(9).fill(0);
    refreshFeatures(data, ch, "short");
    const recovered = arcaneRecovery(data, ch);
    if (healed > 0) say(g, `${ch.name} recovers ${healed} HP (${ch.hp.current}/${ch.hp.max}, ${ch.hitDiceLeft} hit dice left).`, "good");
    if (recovered.length > 0) say(g, `${ch.name}'s Arcane Recovery restores spell slots: ${recovered.map((l) => `level ${l}`).join(", ")}.`, "good");
  }
  say(g, "You rest for an hour.", "info");
  g.turn += 1;
}

/** Long rest (8 hours, once per 24 h): full HP, half hit dice, all slots. Two wandering checks may interrupt it. */
export function longRest(data: GameData, g: GameState): RestResult {
  if (g.phase !== "explore") return { ok: false, reason: "not now" };
  const wait = g.lastLongRest + 24 * 3600 - g.seconds;
  if (g.lastLongRest >= 0 && wait > 0) return { ok: false, reason: `Only one long rest per 24 hours (${Math.ceil(wait / 3600)} h to go).` };
  return withRng(g, (rng) => {
    for (const half of [1, 2]) {
      if (restInterrupted(data, g, rng, `Wandering monster check ${half}/2 (1 on d6)`, 4)) {
        passTime(data, g, rng.int(1, 4) * 3600, { lightBurns: false });
        const w = wanderers(data, g, rng);
        if (w.foes.length > 0) { say(g, "Your watch shouts a warning: something approaches the camp!", "bad"); return { ok: false, interrupted: w }; }
      }
    }
    passTime(data, g, 8 * 3600, { lightBurns: false });
    for (const ch of g.party) restLong(ch);
    g.lastLongRest = g.seconds;
    say(g, "You sleep for eight hours and wake restored.", "good");
    g.turn += 1;
    return { ok: true };
  });
}

// ------------------------------------------------------------------ items

/** Healing dice from an item's catalog text ("Restores 2d4+2 hit points"), or null. */
export function healingDice(data: GameData, itemName: string): string | null {
  const it = data.items.find(itemName);
  if (!it || it.kind !== "potion") return null;
  const m = /(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+hit points/i.exec(it.summary);
  return m ? (m[1] as string).replace(/\s+/g, "") : null;
}

/** Drinks a healing potion from the PC's pack on party member `idx` outside combat. Returns a message for the log. */
export function drinkPotion(data: GameData, g: GameState, itemName: string, idx: number): string {
  const dice = healingDice(data, itemName);
  const hero = pc(g);
  const target = g.party[idx];
  if (!dice) return `${itemName} is not a healing potion.`;
  if (!target) return "No such party member.";
  if (!hero.inventory.some((i) => i.name === itemName && i.qty > 0)) return `No ${itemName} left.`;
  removeItem(hero, itemName, 1);
  return withRng(g, (rng) => {
    const r = roll(dice, rng);
    g.rollQueue.push({ kind: "damage", label: `${itemName} heals ${target.name}`, sides: parseDice(dice).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" });
    const before = target.hp.current;
    target.hp.current = Math.min(target.hp.max, target.hp.current + r.total);
    const msg = `${target.name} drinks ${itemName}: +${target.hp.current - before} HP (${target.hp.current}/${target.hp.max}).`;
    say(g, msg, "good");
    return msg;
  });
}

// ------------------------------------------------------------------ stairs

export interface ChapterRef { title: string; encounters: { title: string; monsters: { name: string; count: number }[] }[] }

/** The campaign chapter floor `depth` stands for (chapters spread evenly over the floors); none for the surface town (depth 0). */
export function chapterFor(data: GameData, g: GameState, depth: number): ChapterRef | undefined {
  if (depth < 1) return undefined;
  const c = g.campaign ? campaignById(data, g.campaign.id) : undefined;
  if (!c || c.chapters.length === 0) return undefined;
  const ch = c.chapters[chapterIndex(c.chapters.length, depth, g.finalDepth)];
  return ch ? { title: ch.title, encounters: ch.encounters } : undefined;
}


/**
 * Marks the landmarks the party has now reached (a non-distant one within 15 ft) or sighted (a distant one within 150 ft), each with
 * line of sight to its cell, says so, and returns the newly discovered names. Post: those landmarks are `discovered`.
 */
export function discoverLandmarks(g: GameState): string[] {
  const env = g.floor.layout.env;
  const found: string[] = [];
  for (const lm of g.floor.landmarks ?? []) {
    if (lm.discovered) continue;
    const seen = g.floor.positions.some((p) => (lm.distant ? distanceFeet(p, lm.pos) <= 150 : distanceFeet(p, lm.pos) <= 15) && hasLineOfSight(env, p, lm.pos));
    if (!seen) continue;
    lm.discovered = true;
    found.push(lm.name);
    say(g, lm.distant ? `You sight ${lm.name} in the distance.` : `You reach ${lm.name}.`, "info");
  }
  return found;
}

/** Can the leader see anything without light? (for a warning line). */
export function partyInDarkness(data: GameData, g: GameState): boolean {
  const leader = g.party[0] as Character;
  return !g.light.lit && characterSenses(data, leader).darkvision === 0 && visibleNow(data, g).size <= 9;
}
