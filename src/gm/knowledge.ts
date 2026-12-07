/**
 * Everything the game master is told about the run, in two labelled halves.
 *
 * One job: assemble the GM's full knowledge as plain text: first what the player's party knows (the complete sheets the player
 * can open with /me, /inventory, /spells, /skills and /features, the places and people met, the story shown to the player, the
 * recent log), then what only the GM knows (undiscovered places, secrets of people, unspotted monsters, hidden traps, loot and
 * the story's ending). The scene (positions, foes in sight, the battlefield) comes from `describeScene`, not from here.
 */
import { roomCenter } from "../engine/dungeon.js";
import { placeFrom } from "../engine/compass.js";
import type { Character } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import { npcsOf } from "../game/cells.js";
import { npcLabel } from "../game/npcs.js";
import { type FloorState, type GameState, type Landmark, type Npc, pc } from "../game/state.js";
import { featuresLines, inventoryLines, meLines, skillsLines, spellsLines } from "./dmCommands.js";
import { storyForPlayer, storyForPrompt } from "./story.js";

/** Recent log lines the GM is shown (the player sees the same log on screen). */
export const RECENT_LOG_LINES = 30;

const clockText = (seconds: number): string => {
  const day = Math.floor(seconds / 86_400) + 1;
  const hh = Math.floor((seconds % 86_400) / 3_600) + 8;
  const mm = Math.floor((seconds % 3_600) / 60);
  return `day ${day + Math.floor(hh / 24)}, ${String(hh % 24).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
};

/** The surface map at any depth (the stored one while inside a dungeon). */
const surfaceFloor = (g: GameState): FloorState | undefined => (g.depth === 0 ? g.floor : g.surface);

/** Every landmark of the surface and of the floor the party stands on. */
function allLandmarks(g: GameState): Landmark[] {
  const surface = surfaceFloor(g);
  const lm = [...(surface?.landmarks ?? [])];
  if (g.depth > 0) lm.push(...(g.floor.landmarks ?? []));
  return lm;
}

function landmarkDetail(l: Landmark): string {
  const bits: string[] = [`${l.name} [${l.domain}${l.kind ? `, ${l.kind}` : ""}] at (${l.pos.x},${l.pos.y})${l.distant ? ", far off" : ""}: ${l.summary}`];
  if (l.dungeon) bits.push(`dungeon ${l.dungeon.floors} floor(s), ${l.dungeon.theme}, lair boss ${l.dungeon.bossName}${l.dungeon.main ? " (THE MAIN DUNGEON)" : ""}${l.dungeon.cleared ? ", cleared" : ""}; ${l.dungeon.purpose}`);
  if (l.portal) bits.push(`${l.portal.kind} (${l.portal.pairId}) leads to ${l.portal.destination}`);
  return `- ${bits.join("; ")}`;
}

/** What a person looks and acts like to anyone who watches them. */
const npcPublic = (n: Npc): string => `${npcLabel(n)}, ${n.raceName}, ${n.attitude}: ${n.appearance}; mannerism ${n.mannerism}`;

function partyKnowledge(data: GameData, g: GameState): string[] {
  const out: string[] = ["=== PLAYER KNOWLEDGE (the hero and the player know all of this; speak of it freely) ==="];
  const hero = pc(g);
  out.push(`THE PLAYER'S HERO (full sheet):`, ...meLines(data, g, hero), ...skillsLines(data, g, hero), ...featuresLines(data, g, hero), ...spellsLines(data, g, hero), ...inventoryLines(data, g, hero));
  for (const c of g.party.slice(1) as Character[]) {
    out.push("", `COMPANION ${c.name}:`, ...meLines(data, g, c), ...spellsLines(data, g, c), ...inventoryLines(data, g, c));
  }
  const fighters = g.combat?.combatants.filter((c) => c.side === "party") ?? [];
  const afflicted = fighters.filter((c) => c.conditions.length > 0 || c.exhaustion > 0);
  if (afflicted.length > 0) out.push("", `Conditions: ${afflicted.map((c) => `${c.name} ${c.conditions.map((x) => x.name).join("/") || "none"}${c.exhaustion > 0 ? ` exhaustion ${c.exhaustion}` : ""}`).join("; ")}`);
  out.push("", `Clock: ${clockText(g.seconds)}; light ${g.light.lit ? `${g.light.kind ?? "light"} burning, ${Math.round(g.light.secondsLeft / 60)} min left` : "none lit"}; last long rest ${g.lastLongRest > 0 ? clockText(g.lastLongRest) : "never"}; ${g.kills} kills.`);
  if (g.deeds.length > 0) out.push(`Deeds: ${g.deeds.join("; ")}`);

  const known = allLandmarks(g).filter((l) => l.discovered);
  out.push("", `Places the party has discovered (${known.length}):`, ...(known.length > 0 ? known.map((l) => `- ${l.name} [${l.domain}${l.kind ? `, ${l.kind}` : ""}]: ${l.summary}`) : ["- none yet"]));
  const met = [surfaceFloor(g), g.depth > 0 ? g.floor : undefined].flatMap((f) => (f ? [...npcsOf(f)] : [])).filter((n) => n.met);
  out.push(`People the party has spoken with (${met.length}):`, ...(met.length > 0 ? met.map((n) => `- ${npcPublic(n)}${n.hook ? `; told the party: ${n.hook}` : ""}`) : ["- no one yet"]));
  if (g.story) out.push("", "Story as the player has been shown it:", storyForPlayer(g.story));
  else if (g.campaign) out.push("", `Campaign as the player knows it: ${g.campaign.title}. ${g.campaign.premise}`);
  const recent = g.messages.slice(-RECENT_LOG_LINES).map((m) => m.text);
  out.push("", "Recent log the player has read:", ...(recent.length > 0 ? recent.map((t) => `- ${t}`) : ["- (nothing yet)"]));
  return out;
}

function gmSecrets(g: GameState): string[] {
  const out: string[] = ["=== GM-ONLY KNOWLEDGE (the player does NOT know this; use it to steer, foreshadow, adjudicate; never reveal it outright before the party discovers it) ==="];
  out.push(`Final enemy: ${g.campaign?.villain ?? g.bossName} (${g.bossName})${g.bossDefeated ? ", already defeated" : ""}. Run seed ${g.seed}.`);
  if (g.story) out.push(storyForPrompt(g.story, g));
  const hidden = allLandmarks(g).filter((l) => !l.discovered);
  out.push(`Undiscovered places (${hidden.length}):`, ...(hidden.length > 0 ? hidden.map(landmarkDetail) : ["- none"]));
  const hiddenDetail = allLandmarks(g).filter((l) => l.discovered && (l.dungeon || l.portal));
  if (hiddenDetail.length > 0) out.push("Hidden facts of discovered places:", ...hiddenDetail.map(landmarkDetail));
  const floors: Array<[string, FloorState]> = [];
  const surface = surfaceFloor(g);
  if (surface) floors.push([g.depth === 0 ? "the surface" : "the surface (the party is below)", surface]);
  if (g.depth > 0) floors.push([`${g.site ?? "dungeon"} floor ${g.depth}`, g.floor]);
  const from = g.floor.positions[0];
  for (const [label, f] of floors) {
    const people = npcsOf(f);
    if (people.length > 0) out.push(`People on ${label} (secrets):`, ...people.map((n) => `- ${npcPublic(n)}; talent ${n.talent}; interaction ${n.interaction}; ideal ${n.ideal}; bond ${n.bond}; flaw/secret ${n.flaw}${n.hook ? `; hook ${n.hook}` : ""}${n.met ? "; met" : "; not yet met"}; at (${n.pos.x},${n.pos.y})${f === g.floor && from ? `, ${placeFrom(from, n.pos)}` : ""}`));
  }
  for (const [label, fl] of floors) {
    if (fl.fallen && fl.fallen.length > 0) out.push(`People who are gone from ${label}:`, ...fl.fallen.map((n) => `- ${n.name}, ${n.title}: ${n.fate} (${n.reason})`));
  }
  const f = g.floor;
  const unseen = f.encounters.filter((e) => !e.spotted && !e.cleared);
  const roomOf = (id: number): string => { const r = f.layout.rooms.find((x) => x.id === id); if (!r) return `room ${id}`; const c = roomCenter(r); return `${r.role} room ${id} near (${c.x},${c.y})`; };
  if (unseen.length > 0) out.push(`Unspotted monsters on this floor:`, ...unseen.map((e) => `- ${roomOf(e.roomId)}: ${e.foes.map((x) => x.name).join(", ")} (${e.difficulty}${e.boss ? ", BOSS LAIR" : ""}${e.title ? `, book encounter "${e.title}"` : ""})`));
  const traps = f.traps.filter((t) => !t.found);
  if (traps.length > 0) out.push(`Hidden traps on this floor:`, ...traps.map((t) => `- ${t.kind} at (${t.pos.x},${t.pos.y}) DC ${t.dc} to spot, save DC ${t.saveDc}${t.sprung ? " (sprung)" : ""}`));
  const loot = f.treasures.filter((t) => !t.taken);
  if (loot.length > 0) out.push(`Untaken treasure on this floor:`, ...loot.map((t) => `- ${roomOf(t.roomId)}: ${t.cp} cp${t.itemNames.length > 0 ? `, ${t.itemNames.join(", ")}` : ""}`));
  out.push(`Rooms on this floor: ${f.layout.rooms.map((r) => `${r.id}:${r.role}`).join(", ")}.`);
  return out;
}

/**
 * The full GM briefing: PLAYER KNOWLEDGE then GM-ONLY KNOWLEDGE.
 * Pre: party[0] is the hero; the run state is consistent. Post: pure plain text, no mutation. Throws: never for a consistent run.
 */
export function gmKnowledge(data: GameData, g: GameState): string {
  return [...partyKnowledge(data, g), "", ...gmSecrets(g)].join("\n");
}
