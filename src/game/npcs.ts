/**
 * People on the map. One job: decide who stands where (the town, the overland, dungeon captives), keep them from blocking the
 * party's way, let townsfolk drift about, and read them back as text (who is in sight, what they say, what a read of them reveals).
 * Generation of one person lives in engine/npcs.ts; talking and checks are driven from actions.ts. Everything is deterministic
 * per seed; placement never uses the run's rng stream (it forks a private one) so adding people does not shift other rolls.
 */
import { bearing, placeFrom } from "../engine/compass.js";
import { type GameData, campaignById } from "../engine/data.js";
import type { Layout } from "../engine/dungeon.js";
import { roomCenter } from "../engine/dungeon.js";
import { type Environment, type Pos, TERRAIN, type TerrainKind, distanceFeet, posKey } from "../engine/environment.js";
import { type NpcSpec, generateNpc, guessRole, tavernName } from "../engine/npcs.js";
import { type Rng, createRng } from "../engine/rng.js";
import { cellsAround, npcCells, npcsOf, standable } from "./cells.js";
import { visibleNow } from "./explore.js";
import { condense } from "./landmarks.js";
import type { GameState, Landmark, Npc, NpcRole } from "./state.js";

/** Forks a private rng from `rng` without consuming it (same state gives the same fork). */
export const forkRng = (rng: Rng, label: string): Rng => createRng(`${rng.state}:${label}`);

// ---------------------------------------------------------------- lookups

/** People whose cell the party can see right now, nearest to `from` first. */
export function npcsInSight(data: GameData, g: GameState, from: Pos = g.floor.positions[0] as Pos): Npc[] {
  const vis = visibleNow(data, g);
  return npcsOf(g.floor).filter((n) => vis.has(posKey(n.pos))).sort((a, b) => distanceFeet(from, a.pos) - distanceFeet(from, b.pos));
}

/**
 * Finds a person the party can talk to by name: someone in sight or already met on this floor. Matches an id, an exact name, a name
 * or first-name prefix, then a role or title word ("the innkeeper"), case-insensitively.
 * Post: the person, or an error message (unknown or ambiguous); never reveals people out of sight.
 */
export function resolveNpc(data: GameData, g: GameState, raw: unknown): Npc | string {
  if (typeof raw !== "string" || !raw.trim()) return "npc is required";
  const q = raw.trim().toLowerCase().replace(/^(?:the|a|an)\s+/, "");
  const known = new Set<Npc>([...npcsInSight(data, g), ...npcsOf(g.floor).filter((n) => n.met)]);
  const pool = [...known];
  const stages: ((n: Npc) => boolean)[] = [
    (n) => n.id.toLowerCase() === q || n.name.toLowerCase() === q,
    (n) => n.name.toLowerCase().startsWith(q),
    (n) => n.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)),
    (n) => n.role === q || n.title.toLowerCase().includes(q),
  ];
  for (const ok of stages) {
    const hits = pool.filter(ok);
    if (hits.length === 1) return hits[0] as Npc;
    if (hits.length > 1) return `ambiguous person "${raw.trim()}": ${hits.map((n) => `${n.name} (${n.title})`).join(", ")}`;
  }
  return `no one called "${raw.trim()}" is in sight`;
}

// ---------------------------------------------------------------- placement

const key = (p: Pos): string => posKey(p);

/** Cells people must not stand on: doorways and the cells in front of them (so a building can always be entered). */
function doorZone(env: Environment): Set<string> {
  const out = new Set<string>();
  for (let y = 0; y < env.height; y++) {
    for (let x = 0; x < env.width; x++) {
      const k = env.cells[y * env.width + x] as TerrainKind;
      if (k !== "door-open" && k !== "door-closed") continue;
      for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) out.add(key({ x: x + dx, y: y + dy }));
    }
  }
  return out;
}

const OVERLAND_ROLES: readonly NpcRole[] = ["traveler", "hunter", "hermit", "thief"];
const OTHER_TOWN_ROLES: readonly NpcRole[] = ["innkeeper", "merchant", "farmer", "guard", "child", "priest", "smith", "bard"];

interface Slot { role: NpcRole; where: "tavern" | "market" | "temple" | "house" | "plaza" }
/** Town people in priority order: a town gets the first 8-14 of them. */
const TOWN_SLOTS: readonly Slot[] = [
  { role: "innkeeper", where: "tavern" }, { role: "merchant", where: "market" }, { role: "priest", where: "temple" }, { role: "smith", where: "house" },
  { role: "elder", where: "plaza" }, { role: "guard", where: "plaza" }, { role: "guard", where: "plaza" }, { role: "bard", where: "tavern" },
  { role: "farmer", where: "plaza" }, { role: "child", where: "plaza" }, { role: "scholar", where: "house" }, { role: "farmer", where: "house" },
  { role: "child", where: "plaza" }, { role: "noble", where: "house" },
];

const firstSentence = (text: string): string => (text.split(/(?<=[.!?])\s/)[0] ?? text).trim();

/** One rumour about a place of the surface the party has not found yet, or undefined when there is none to tell. */
function rumourAbout(rng: Rng, landmarks: readonly Landmark[]): string | undefined {
  const pool = landmarks.filter((l) => l.kind !== "town" && !l.dungeon?.main);
  if (pool.length === 0) return undefined;
  const l = rng.pick(pool);
  return `Folk talk about ${l.name}: ${firstSentence(l.summary)}`;
}

export interface SurfacePeopleInput {
  /** Party cells (kept free). */
  party: readonly Pos[];
  /** Landmarks of the surface, the town first. */
  landmarks: readonly Landmark[];
  campaignId?: string;
  mainBoss: string;
}

/**
 * Populates the surface: 8-14 townsfolk in and around the starting town (innkeeper in the tavern, merchant in the market, priest in
 * the temple, guards and an elder on the plaza with the main dungeon's rumour as the elder's hook...), the campaign chapter's book NPCs
 * (`campaign: true`, named as in the book), 3-6 people in every further settlement and a few travellers in the wilds.
 * Pre: `layout` is a surface from generateWorld. Post: distinct standable cells; never a doorway, the start, the exit, a landmark or
 * a party cell. Deterministic for the same `rng` state, which this does not advance.
 */
export function populateSurface(data: GameData, parent: Rng, layout: Layout, o: SurfacePeopleInput): Npc[] {
  const rng = forkRng(parent, "people");
  const env = layout.env;
  const taken = new Set<string>([...o.party, layout.start, layout.exit, ...o.landmarks.map((l) => l.pos)].map(key));
  for (const k of doorZone(env)) taken.add(k);
  const out: Npc[] = [];
  let serial = 0;
  const add = (pos: Pos, spec: Omit<NpcSpec, "id" | "pos">): Npc => {
    taken.add(key(pos));
    const n = generateNpc(data, rng, { ...spec, id: `s${serial++}`, pos });
    out.push(n);
    return n;
  };
  const main = o.landmarks.find((l) => l.dungeon?.main);
  const mainRumour = main?.dungeon
    ? `Folk whisper of ${main.name}, ${main.dungeon.floors} floor${main.dungeon.floors === 1 ? "" : "s"} deep. ${condense(main.summary)} ${o.mainBoss} is said to lair at the bottom.`
    : undefined;
  const plazaCell = (): Pos | undefined => {
    for (let attempt = 0; attempt < 6; attempt++) {
      const c = { x: layout.start.x + rng.int(-4, 4), y: layout.start.y + rng.int(-2, 2) };
      const hit = cellsAround(env, c, 1, taken)[0];
      if (hit) return hit;
    }
    return cellsAround(env, layout.start, 1, taken)[0];
  };
  const roomCell = (role: Slot["where"]): Pos | undefined => {
    if (role === "plaza") return plazaCell();
    const rooms = layout.rooms.filter((r) => r.role === role);
    if (rooms.length === 0) return plazaCell();
    const r = rng.pick(rooms);
    return cellsAround(env, roomCenter(r), 1, taken, r)[0] ?? plazaCell();
  };

  const inn = tavernName(rng);
  const count = rng.int(8, 14);
  for (const slot of TOWN_SLOTS.slice(0, count)) {
    const pos = roomCell(slot.where);
    if (!pos) continue;
    const talks = slot.role === "elder" || slot.role === "innkeeper" || slot.role === "bard" || slot.role === "guard";
    const hook = slot.role === "elder" ? (mainRumour ?? rumourAbout(rng, o.landmarks)) : talks ? rumourAbout(rng, o.landmarks) : undefined;
    add(pos, { role: slot.role, ...(slot.role === "innkeeper" ? { place: inn } : {}), ...(hook ? { hook } : {}) });
  }
  // Top up from the plaza when buildings were cramped (a town always has at least 8 people).
  while (out.length < 8) {
    const pos = plazaCell();
    if (!pos) break;
    add(pos, { role: rng.pick(["farmer", "child", "merchant", "guard"] as const) });
  }

  const book = (o.campaignId ? campaignById(data, o.campaignId)?.chapters[0]?.npcs : undefined) ?? [];
  const races = data.races.list().filter((r) => !r.parent).map((r) => r.name);
  for (const b of book.slice(0, 6)) {
    const pos = roomCell(rng.pick(["house", "plaza", "tavern", "market"] as const));
    if (!pos) continue;
    const text = `${b.role} ${b.summary}`;
    const lower = text.toLowerCase();
    const race = races.find((r) => lower.includes(r.toLowerCase()));
    add(pos, { name: b.name, role: guessRole(b.role, b.summary), title: b.role, hook: condense(b.summary), campaign: true, attitude: "indifferent", ...(race ? { raceName: race } : {}) });
  }

  for (const town of o.landmarks.filter((l) => l.kind === "town").slice(1)) {
    for (let i = rng.int(3, 6); i > 0; i--) {
      const pos = cellsAround(env, town.pos, 1, taken)[0];
      if (!pos) break;
      add(pos, { role: rng.pick(OTHER_TOWN_ROLES) });
    }
  }

  const places = o.landmarks.filter((l) => l.kind !== "town" && l.domain === "overland" && !l.distant);
  for (let i = rng.int(3, 5); i > 0 && places.length > 0; i--) {
    const near = cellsAround(env, rng.pick(places).pos, 8, taken);
    const pos = near.length > 2 ? near[rng.int(2, near.length - 1)] : near[0];
    if (!pos) continue;
    const role = rng.pick(OVERLAND_ROLES);
    const hook = role === "thief" ? undefined : rumourAbout(rng, o.landmarks);
    add(pos, { role, ...(hook ? { hook } : {}) });
  }
  return out;
}

export interface DungeonPeopleInput {
  depth: number;
  /** Cells already used on this floor (party, foes, treasure, traps); extended with the people's cells. */
  taken: Set<string>;
  bossName: string;
  /** The floor holds the boss lair (the last floor of an uncleared dungeon). */
  final: boolean;
}

/**
 * Populates a dungeon floor with 0-2 captives held in quiet rooms (empty, shrine or treasure rooms). A captive is friendly and
 * its hook is what it knows: where the stairs down lie, or where the boss lairs on the last floor.
 * Post: distinct standable cells not in `taken`, which now includes them. Deterministic for the same `rng` state, which this does
 * not advance.
 */
export function populateDungeon(data: GameData, parent: Rng, layout: Layout, o: DungeonPeopleInput): Npc[] {
  const rng = forkRng(parent, `captives-${o.depth}`);
  const roll = rng.int(0, 9);
  const count = roll < 4 ? 0 : roll < 8 ? 1 : 2;
  const rooms = layout.rooms.filter((r) => r.role === "empty" || r.role === "shrine" || r.role === "treasure");
  const out: Npc[] = [];
  for (let i = 0; i < count && rooms.length > 0; i++) {
    const room = rooms.splice(rng.int(0, rooms.length - 1), 1)[0] as (typeof rooms)[number];
    const pos = cellsAround(layout.env, roomCenter(room), 1, o.taken, room)[0];
    if (!pos) continue;
    o.taken.add(key(pos));
    const hook = o.final
      ? `Overheard the jailers speak of ${o.bossName}, who lairs on this floor, ${bearing(pos, layout.exit)} of where the captive is held.`
      : `Has watched the guards come and go: the stairs down lie ${bearing(pos, layout.exit)} of where the captive is held.`;
    out.push(generateNpc(data, rng, { id: `d${o.depth}-${i}`, role: "captive", pos, attitude: "friendly", hook }));
  }
  return out;
}

// ---------------------------------------------------------------- wandering

const WANDERS: ReadonlySet<NpcRole> = new Set<NpcRole>(["farmer", "child", "bard", "elder", "noble", "scholar", "traveler", "hunter", "thief"]);

const roomIdAt = (layout: Layout, p: Pos): number | undefined => layout.rooms.find((r) => p.x >= r.x && p.x < r.x + r.w && p.y >= r.y && p.y < r.y + r.h)?.id;

/**
 * Lets one person on the surface take a step, about one party step in five. A walker stays in the same room (or outside every
 * room), on plain floor, off doorways, landmarks and the party, and never on another person.
 * Pre: called once per party step. Post: at most one NPC moved one cell; the run's rng is untouched (the roll is forked from the
 * seed and the turn). Throws: never.
 */
export function wanderNpcs(g: GameState): void {
  if (g.depth !== 0 || !g.floor.npcs?.length) return;
  const rng = createRng(`${g.seed}:wander:${g.turn}`);
  if (rng.next() >= 0.2) return;
  const walkers = g.floor.npcs.filter((n) => WANDERS.has(n.role));
  if (walkers.length === 0) return;
  const n = rng.pick(walkers);
  const [dx, dy] = rng.pick([[1, 0], [-1, 0], [0, 1], [0, -1]] as const);
  const to = { x: n.pos.x + dx, y: n.pos.y + dy };
  const layout = g.floor.layout;
  if (!standable(layout.env, to) || roomIdAt(layout, to) !== roomIdAt(layout, n.pos)) return;
  const kind = layout.env.cells[to.y * layout.env.width + to.x] as TerrainKind;
  if (TERRAIN[kind].emits) return;
  const occupied = new Set<string>([...g.floor.positions, ...(g.floor.landmarks ?? []).map((l) => l.pos), ...g.floor.treasures.map((t) => t.pos)].map(key));
  if (occupied.has(key(to)) || npcCells(g.floor).has(key(to)) || doorZone(layout.env).has(key(to))) return;
  n.pos = to;
}

// ---------------------------------------------------------------- reading people

/** "Brandric Oakhand (innkeeper of the Gilded Stag)". */
export const npcLabel = (n: Npc): string => `${n.name} (${n.title})`;

/** Scene lines for people in sight (name, title, attitude, looks, place); at most `cap`, nearest first. Pure. */
export function sceneNpcLines(data: GameData, g: GameState, from: Pos, cap = 8): string[] {
  const seen = npcsInSight(data, g, from).slice(0, cap);
  return seen.map((n) => `Person ${npcLabel(n)}, ${n.raceName}, ${n.attitude}${n.met ? ", already spoken with" : ""}: ${n.appearance}. ${placeFrom(from, n.pos)}.`);
}

const GREETINGS: Readonly<Record<Npc["attitude"], readonly string[]>> = {
  friendly: ["Well met, friend!", "Welcome, welcome. What brings you here?", "Good to see a fresh face."],
  indifferent: ["Yes? What is it?", "Make it quick, I have work to do.", "Hm. Travellers."],
  hostile: ["Keep your distance.", "What do you want, stranger?", "I have no time for the likes of you."],
};

/** A short in-character line from the person's attitude, interaction trait and mannerism (stable for the same person). Pure. */
export function npcSpeech(n: Npc): string {
  const lines = GREETINGS[n.attitude];
  let h = 0;
  for (const c of n.id + n.name) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const lower = (s: string): string => s.charAt(0).toLowerCase() + s.slice(1);
  const hook = n.hook ? ` ${n.hook}` : "";
  return `${n.name} (${lower(n.interaction)}; ${lower(n.mannerism)}) says: "${lines[h % lines.length]}${hook}"`;
}

/** The profile the game master needs to roleplay `n` without inventing mechanics (secret parts included). */
export function npcGmNotes(n: Npc): string {
  return `GM notes (secret from the player; play ${n.name} from these, never quote them, never invent mechanics): ${n.raceName} ${n.role}, attitude ${n.attitude}; looks: ${n.appearance}; talent: ${n.talent}; mannerism: ${n.mannerism}; manner: ${n.interaction}; ideal: ${n.ideal}; bond: ${n.bond}; flaw or secret: ${n.flaw}.${n.hook ? ` Offers: ${n.hook}` : ""}${n.campaign ? " This person comes from the campaign book; stay true to the book." : ""} Record anything promised or learned with note_memory.`;
}

/** Lines for `/npcs`: people in sight (with place) and people met earlier on this floor that are out of sight. */
export function npcListLines(data: GameData, g: GameState): string[] {
  const from = g.floor.positions[0] as Pos;
  const inSight = npcsInSight(data, g, from);
  const ids = new Set(inSight.map((n) => n.id));
  const lines = inSight.map((n) => `- ${npcLabel(n)}, ${n.raceName}${n.met ? " (met)" : ""}: ${n.appearance}. ${placeFrom(from, n.pos)}.`);
  const known = npcsOf(g.floor).filter((n) => n.met && !ids.has(n.id));
  for (const n of known) lines.push(`- ${npcLabel(n)}, ${n.raceName} (met, out of sight; last at ${placeFrom(from, n.pos)})`);
  return lines.length > 0 ? ["People you can talk to (use /talk <name>):", ...lines] : ["No one is in sight, and you have met no one on this floor."];
}
