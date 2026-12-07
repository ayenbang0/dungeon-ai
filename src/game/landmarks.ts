/**
 * Named places from the campaign books made real on the map. One job: classify a book location by where it lies (overland,
 * underground, sky, sea) and turn a campaign chapter's locations into `Landmark`s for the surface town or a dungeon floor.
 * Pure and deterministic: no randomness, same inputs give the same landmarks.
 */
import { type GameData, campaignById } from "../engine/data.js";
import { type LandmarkDomain, type Layout, roomCenter } from "../engine/dungeon.js";
import { type Pos, TERRAIN, type TerrainKind } from "../engine/environment.js";
import type { Landmark } from "./state.js";

/** Most surface landmarks placed on the overland map. */
export const MAX_SURFACE_LANDMARKS = 12;

const SKY_NAME = /\b(sky|skies|clouds?|floating|airship|skyship|flying|aerie|eyrie)\b/i;
const UNDERGROUND_NAME = /\b(caverns?|caves?|mines?|tombs?|crypts?|dungeons?|vaults?|warrens?|sewers?|undercity|catacombs?|barrows?|cellars?|underdark|depths|lair)\b/i;
const SEA_NAME = /\b(sea|oceans?|ships?|island|isle|harbou?r|reef|coast|lighthouse|shipwreck|pirates?|lake|docks?|wharf)\b/i;
const SKY_TEXT = /\b(in the sky|floating|airship|skyship|cloud giant|among the clouds)\b/i;
const UNDERGROUND_TEXT = /\b(caverns?|caves?|mines?|tombs?|crypts?|dungeons?|vaults?|warrens?|sewers?|undercity|underground|catacombs?)\b/i;

const firstSentence = (text: string): string => text.split(/(?<=[.!?])\s/)[0] ?? text;

/**
 * Where a book location lies. The name decides first (sky, then underground, then sea); a name with no hint falls back to the first
 * sentence of the summary (underground or sky only); everything else is overland.
 */
export function classifyDomain(name: string, summary: string): LandmarkDomain {
  if (SKY_NAME.test(name)) return "sky";
  if (UNDERGROUND_NAME.test(name)) return "underground";
  if (SEA_NAME.test(name)) return "sea";
  const lead = firstSentence(summary);
  if (SKY_TEXT.test(lead)) return "sky";
  if (UNDERGROUND_TEXT.test(lead)) return "underground";
  return "overland";
}

/** The first sentences of a book summary, at most about 500 characters. */
export function condense(summary: string): string {
  const sentences = summary.split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of sentences) {
    if (out.length > 0 && out.length + s.length + 1 > 500) break;
    out = out.length > 0 ? `${out} ${s}` : s;
  }
  return out.length > 520 ? `${out.slice(0, 517)}...` : out;
}

/** Index of the campaign chapter floor `depth` stands for (chapters spread evenly over the floors). Pre: chapterCount > 0, depth >= 1. */
export function chapterIndex(chapterCount: number, depth: number, finalDepth: number): number {
  if (chapterCount <= 0 || depth < 1) throw new RangeError(`no chapter for depth ${depth} of ${chapterCount} chapters`);
  return Math.min(chapterCount - 1, Math.floor(((depth - 1) * chapterCount) / finalDepth));
}

export interface LocationRef { name: string; summary: string; page: number; domain: LandmarkDomain }

/**
 * The book locations of the whole campaign that are not underground (overland, sea, sky), in chapter order without duplicate names,
 * at most MAX_SURFACE_LANDMARKS. Empty without a campaign.
 */
export function surfaceLocations(data: GameData, campaignId: string | undefined): LocationRef[] {
  const campaign = campaignId ? campaignById(data, campaignId) : undefined;
  const out: LocationRef[] = [];
  for (const chapter of campaign?.chapters ?? []) {
    for (const loc of chapter.locations) {
      const domain = classifyDomain(loc.name, loc.summary);
      if (domain === "underground" || out.some((o) => o.name === loc.name)) continue;
      out.push({ name: loc.name, summary: condense(loc.summary), page: loc.page, domain });
      if (out.length >= MAX_SURFACE_LANDMARKS) return out;
    }
  }
  return out;
}

/** The underground book locations of the chapter that floor `depth` (>= 1) stands for, in book order. Empty without a campaign. */
export function undergroundLocations(data: GameData, campaignId: string | undefined, depth: number, finalDepth: number): LocationRef[] {
  const campaign = campaignId ? campaignById(data, campaignId) : undefined;
  if (!campaign || campaign.chapters.length === 0) return [];
  const chapter = campaign.chapters[chapterIndex(campaign.chapters.length, depth, finalDepth)];
  return (chapter?.locations ?? []).flatMap((loc) => (classifyDomain(loc.name, loc.summary) === "underground" ? [{ name: loc.name, summary: condense(loc.summary), page: loc.page, domain: "underground" as const }] : []));
}

/** The standable cell of a room closest to its centre (pillars and the like are skipped). Pre: the room has a passable cell. */
function standInRoom(layout: Layout, roomId: number): Pos {
  const room = layout.rooms[roomId];
  if (!room) throw new RangeError(`no room ${roomId}`);
  const c = roomCenter(room);
  let best: Pos | undefined;
  let bestD = Infinity;
  for (let y = room.y; y < room.y + room.h; y++) for (let x = room.x; x < room.x + room.w; x++) {
    const t = TERRAIN[layout.env.cells[y * layout.env.width + x] as TerrainKind];
    if (!t.passable || t.onEnter || t.swim) continue;
    const d = Math.max(Math.abs(x - c.x), Math.abs(y - c.y));
    if (d < bestD) { bestD = d; best = { x, y }; }
  }
  if (!best) throw new RangeError(`room ${roomId} has no standable cell`);
  return best;
}

/**
 * The landmarks of a floor. Depth 0 (the surface): the town itself (already discovered) plus every `surfaceLocations` entry at its
 * site in `layout.sites` (sea and sky ones are distant). Depth >= 1: the chapter's underground locations, each in its own room,
 * skipping the entrance room and the last (exit/boss) room; locations beyond the available rooms are left out.
 * Throws when a surface location has no site (the layout was not generated from these locations).
 */
export function landmarksFor(data: GameData, ctx: { campaignId?: string; finalDepth: number }, depth: number, layout: Layout): Landmark[] {
  if (depth === 0) {
    const locs = surfaceLocations(data, ctx.campaignId);
    const out: Landmark[] = [{ name: "The town", summary: "A surface town with a tavern, a market, a temple and houses. A stone ruin at its edge holds the stairs down into the dungeon.", domain: "overland", pos: layout.start, distant: false, discovered: true }];
    for (const loc of locs) {
      const site = (layout.sites ?? []).find((s) => s.name === loc.name);
      if (!site) throw new Error(`surface layout has no site for landmark ${loc.name}`);
      out.push({ name: loc.name, summary: loc.summary, domain: loc.domain, pos: site.pos, ...(site.roomId !== undefined ? { roomId: site.roomId } : {}), page: loc.page, distant: loc.domain !== "overland", discovered: false });
    }
    return out;
  }
  const locs = undergroundLocations(data, ctx.campaignId, depth, ctx.finalDepth);
  const candidates = layout.rooms.filter((r) => r.id !== 0 && r.id !== layout.rooms.length - 1);
  return locs.slice(0, candidates.length).map((loc, i) => {
    const room = candidates[i] as (typeof candidates)[number];
    return { name: loc.name, summary: loc.summary, domain: "underground", pos: standInRoom(layout, room.id), roomId: room.id, page: loc.page, distant: false, discovered: false };
  });
}
