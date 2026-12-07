/**
 * The whole run as one plain-JSON document: party, current floor, light, clock, an optional fight in progress and the message log.
 * One job: define that shape and save/load it (versioned, atomic) in the user data dir. Permadeath deletes the save.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Character } from "../engine/character.js";
import { autoPickClassOptions, normalizeClassOptions } from "../engine/classOptions.js";
import type { GameData } from "../engine/data.js";
import type { CombatState, RollEvent } from "../engine/combat.js";
import type { LandmarkDomain, Layout } from "../engine/dungeon.js";
import type { LightKind, Pos } from "../engine/environment.js";
import type { PlacedTreasure } from "../engine/populate.js";
import { resolveDataDir } from "../memory/store.js";

export const SAVE_VERSION = 1;
export const SAVE_FILE = "save.json";

export type Phase = "explore" | "combat" | "dead" | "won";

export interface Msg { turn: number; text: string; kind: "info" | "good" | "bad" | "gm" | "loot" | "combat" | "warn" }

/** A monster waiting somewhere on the floor (by catalog name, so saves stay small). */
export interface Sleeper { name: string; pos: Pos }

export interface FloorEncounter {
  roomId: number;
  difficulty: string;
  foes: Sleeper[];
  cleared: boolean;
  /** The campaign villain's lair. */
  boss: boolean;
  /** The party has seen these monsters. */
  spotted: boolean;
  /** Campaign encounter this group comes from (adventure book), if any. */
  title?: string;
}

/**
 * A hidden trap (DMG "Traps"): spotted by passive Wisdom (Perception) against `dc`, avoided with a DEX save against `saveDc`.
 * Pits drop the victim `fallFeet` (falling rule); darts make an attack roll for the "Damage Severity by Level" dice.
 */
export interface Trap { pos: Pos; kind: "pit" | "darts"; dc: number; saveDc: number; attackBonus: number; damage: string; fallFeet: number; found: boolean; sprung: boolean }

export type { LandmarkDomain };

/** A named place from the campaign book that exists on the map. */
export interface Landmark {
  /** Verbatim book name, e.g. "Cragmaw Hideout". */
  name: string;
  /** Condensed book text of the location. */
  summary: string;
  domain: LandmarkDomain;
  kind?: LandmarkKind;
  dungeon?: DungeonInfo;
  portal?: PortalInfo;
  /** Cell on the current floor (sky/sea: the cell it is viewed from, its shore or dock). */
  pos: Pos;
  /** Underground landmarks: the room that is this place. */
  roomId?: number;
  page?: number;
  /** Not walkable: sighted far off in the sky or across the water. */
  distant: boolean;
  /** The party has seen or reached it (the GM may name it; unknown ones are only hinted). */
  discovered: boolean;
}

/** What a landmark is, beyond where it lies. Absent on campaign-book landmarks from before the open world. */
export type LandmarkKind = "town" | "dungeon" | "portal" | "site";

/** A dungeon whose entrance is a landmark of the surface. Floors are generated on entry and are not kept when the party leaves. */
export interface DungeonInfo {
  /** Stable id, unique on the surface (used to remember what was cleared). */
  id: string;
  /** Floors from the entrance down to the lair. */
  floors: number;
  theme: "dungeon" | "cave";
  /** The monster (catalog name) that lairs on the last floor. */
  bossName: string;
  /** The campaign's/story's final dungeon: clearing it wins the run. Exactly one landmark of the surface has this. */
  main: boolean;
  /** One line on what the place is (history/purpose), from the DMG tables or the book. */
  purpose: string;
  /** The lair's boss is dead. A cleared dungeon can still be entered but its boss is gone. */
  cleared: boolean;
}

/** A portal on the surface: a teleportation circle linked to its partner, or a gate into a demiplane (which carries `dungeon`). */
export interface PortalInfo {
  kind: "circle" | "gate";
  /** Circles: the other end shares this id; gates: unused. */
  pairId: string;
  /** What lies beyond, in one line (a place name for a circle, the plane for a gate). */
  destination: string;
}

/** The GM's high-level plan of the run, made at the start and used to steer it toward the ending. */
export interface StoryAct {
  /** Short act title, e.g. "The missing caravan". */
  name: string;
  /** What the party must learn or do in this act. */
  goal: string;
  /** Landmark name or region the act points at (a place that exists on the surface), if any. */
  where?: string;
  done: boolean;
}

export interface Story {
  title: string;
  /** Two or three sentences shown to the player: the situation and the hook. */
  premise: string;
  /** Who/what is behind it (the main dungeon's boss, by name or title). */
  villain: string;
  /** What happens if the party fails. */
  stakes: string;
  /** Ordered acts leading to the ending (3 to 5). */
  acts: StoryAct[];
  /** Rumours and hooks the GM can seed in the first scenes. */
  hooks: string[];
  /** How it ends when the party wins (one or two sentences, hidden from the player until the end). */
  ending: string;
  /** Who wrote the plan: the AI game master or the offline tables. */
  source: "gm" | "tables";
}

/** What an NPC does for a living; also picks the NPC's pixel sprite. */
export const NPC_ROLES = [
  "innkeeper", "smith", "merchant", "guard", "priest", "farmer", "noble", "scholar",
  "hunter", "child", "hermit", "bard", "thief", "captive", "traveler", "elder",
] as const;
export type NpcRole = (typeof NPC_ROLES)[number];

/**
 * A non-player person on a floor (DMG "Designing NPCs": appearance, talent, mannerism, interaction trait, ideal, bond, flaw or
 * secret). Plain JSON so it saves with the floor. `pos` is a cell of that floor.
 */
export interface Npc {
  id: string;
  name: string;
  raceName: string;
  role: NpcRole;
  /** Short label shown to the player, e.g. "innkeeper of the Gilded Stag". */
  title: string;
  pos: Pos;
  appearance: string;
  talent: string;
  mannerism: string;
  interaction: string;
  ideal: string;
  bond: string;
  flaw: string;
  attitude: "friendly" | "indifferent" | "hostile";
  /** Rumour or request this NPC can offer; hidden until talked to. */
  hook?: string;
  /** From the campaign book (a named NPC), not generated. */
  campaign?: boolean;
  /** The party has spoken with this NPC. */
  met: boolean;
}

export interface FloorState {
  depth: number;
  layout: Layout;
  encounters: FloorEncounter[];
  treasures: PlacedTreasure[];
  /** One char per cell, row-major: "1" when the party has ever seen the cell. */
  explored: string;
  /** Party member positions, index-aligned with GameState.party. */
  positions: Pos[];
  /** Rooms whose arrival has been narrated. */
  visitedRooms: number[];
  traps: Trap[];
  /** Named places from the campaign book that exist on this floor (absent in saves from before landmarks and in free dungeons). */
  landmarks?: Landmark[];
  /** People on this floor (absent in saves from before NPCs). */
  npcs?: Npc[];
  /** People who left the map (killed or fled) and what became of them; the GM remembers them, the map does not draw them. */
  fallen?: FallenNpc[];
}

/** A person removed from the map by the story: dead or gone from this floor. */
export interface FallenNpc {
  name: string;
  title: string;
  fate: "dead" | "fled";
  /** What happened, in the GM's words. */
  reason: string;
}

export interface LightState {
  /** A carried light is burning. */
  lit: boolean;
  kind?: LightKind;
  /** Burn time left on the current torch or flask, in seconds. */
  secondsLeft: number;
}

export interface CampaignInfo { id: string; title: string; premise: string; villain?: string }

export interface GameState {
  version: number;
  runId: string;
  seed: string;
  rngState: number;
  /** Exploration steps and combat rounds taken (memory turn counter). */
  turn: number;
  /** In-world clock in seconds since the descent began. */
  seconds: number;
  /** Clock time of the last finished long rest (one per 24 hours). */
  lastLongRest: number;
  depth: number;
  finalDepth: number;
  campaign?: CampaignInfo;
  bossName: string;
  bossDefeated: boolean;
  /** party[0] is the player character; the rest are companions. */
  party: Character[];
  floor: FloorState;
  light: LightState;
  combat: CombatState | null;
  /** Index of the floor encounter being fought, -1 for wandering monsters. */
  combatEncounter: number | null;
  messages: Msg[];
  /** Dice rolled outside the combat log, waiting to be animated. */
  rollQueue: RollEvent[];
  /** Combat log entries already copied into `messages`. */
  combatLogSeen: number;
  deeds: string[];
  kills: number;
  phase: Phase;
  deathCause?: string;
  /** The surface map while the party is in a dungeon (depth > 0); `floor` is the dungeon floor then. Absent in older saves. */
  surface?: FloorState;
  /** Name of the surface landmark whose dungeon the party is in (depth > 0). */
  site?: string;
  /** The GM's plan of the run (absent in older saves). */
  story?: Story;
  /** Ids of the latest random surface events (so the same event does not repeat at once). Absent in older saves. */
  recentEvents?: string[];
}

export const MAX_MESSAGES = 200;

/** Appends a message (keeps the last MAX_MESSAGES). */
export function say(g: GameState, text: string, kind: Msg["kind"] = "info"): void {
  g.messages.push({ turn: g.turn, text, kind });
  if (g.messages.length > MAX_MESSAGES) g.messages.splice(0, g.messages.length - MAX_MESSAGES);
}

export const pc = (g: GameState): Character => g.party[0] as Character;

/** The surface landmark whose dungeon the party is in (depth > 0), if any. Absent at the surface and in saves from before the open world. */
export function siteLandmark(g: GameState): Landmark | undefined {
  return g.site ? g.surface?.landmarks?.find((l) => l.name === g.site) : undefined;
}

/** Where the party is, for titles: "the surface", or the dungeon's name with its floor ("Hollow Barrow, floor 2"). */
export function placeName(g: GameState): string {
  return g.depth === 0 ? "the surface" : `${g.site ?? "Dungeon"}, floor ${g.depth}`;
}

export function savePath(dir: string = resolveDataDir()): string { return join(dir, SAVE_FILE); }

/** Writes the save atomically (temp file + rename). A fight in progress is saved too. */
export function saveGame(g: GameState, dir: string = resolveDataDir()): string {
  mkdirSync(dir, { recursive: true });
  const path = savePath(dir);
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(g), "utf8");
  renameSync(tmp, path);
  return path;
}

export class SaveError extends Error {
  constructor(message: string) { super(message); this.name = "SaveError"; }
}

/**
 * Loads the save, or null when there is none. Throws SaveError for an unreadable or incompatible file (never silently discards it).
 * Post: a fight in progress shares the floor's Environment object again (combat mutates the floor it is fought on).
 */
export function loadGame(dir: string = resolveDataDir(), data?: GameData): GameState | null {
  const path = savePath(dir);
  if (!existsSync(path)) return null;
  let g: GameState;
  try { g = JSON.parse(readFileSync(path, "utf8")) as GameState; } catch (e) { throw new SaveError(`save file is not valid JSON: ${(e as Error).message}`); }
  if (typeof g !== "object" || g === null || g.version !== SAVE_VERSION) throw new SaveError(`save file version ${(g as { version?: unknown })?.version} is not ${SAVE_VERSION}`);
  if (!Array.isArray(g.party) || g.party.length === 0 || !g.floor?.layout?.env) throw new SaveError("save file is missing the party or the floor");
  if (g.combat) g.combat.env = g.floor.layout.env;
  // Saves from before class options: empty Metamagic/invocation/maneuver lists, and Battle Master maneuvers moved out of the features.
  if (data) for (const ch of g.party) { normalizeClassOptions(data, ch); if (ch.companion) autoPickClassOptions(data, ch); }
  return g;
}

/** Permadeath: the run is over and its save is removed. */
export function deleteSave(dir: string = resolveDataDir()): void {
  const path = savePath(dir);
  if (existsSync(path)) rmSync(path);
}

export const hasSave = (dir: string = resolveDataDir()): boolean => existsSync(savePath(dir));
