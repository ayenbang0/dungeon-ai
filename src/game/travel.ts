/**
 * Moving between the surface and the dungeons beneath it: stairs down at a dungeon entrance (and between floors), the way back up
 * to the surface, and teleportation circles. One job: change which floor the party is on. Dungeon floors are built on entry and are
 * not kept when the party climbs out.
 */
import { characterSenses } from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import type { Environment, Pos } from "../engine/environment.js";
import { emitFx } from "../engine/fx.js";
import { cellsAround, npcCells } from "./cells.js";
import { makeFloor } from "./floor.js";
import { chapterFor, discoverLandmarks, markExplored, passTime, toggleLight, withRng } from "./explore.js";
import { type GameState, type Landmark, pc, say, siteLandmark } from "./state.js";
import { dungeonAt, portalPartner } from "./world.js";


/** Emits weather/ambient FxEvents for what differs between two floors' environments. Post: 0-2 events. */
function emitEnvChange(from: Environment, to: Environment): void {
  if (from.weather !== to.weather) emitFx({ kind: "weather", from: from.weather, to: to.weather });
  if (from.ambient !== to.ambient) emitFx({ kind: "ambient", from: from.ambient, to: to.ambient });
}
const sameCell = (a: Pos, b: Pos): boolean => a.x === b.x && a.y === b.y;

/** Distinct free cells for the whole party around `center` on the current floor. */
function partyCellsAround(g: GameState, center: Pos): Pos[] {
  const cells = cellsAround(g.floor.layout.env, center, g.party.length, npcCells(g.floor));
  while (cells.length < g.party.length) cells.push({ ...center });
  return cells;
}

/** The run's main dungeon on the surface map, if the surface has one. */
const mainDungeon = (surface: GameState["floor"]): Landmark | undefined => surface.landmarks?.find((l) => l.dungeon?.main);

/**
 * Takes the stairs down: at the surface from the dungeon entrance the leader stands on into floor 1 of that dungeon, or inside a
 * dungeon from the stairs (`layout.exit`) to the next floor.
 * Pre: exploring. Post: returns null and the party stands on the new floor (entering sets `site`, `surface`, `finalDepth` and
 * `bossName` of that dungeon); otherwise the reason it failed and nothing changed.
 */
export function descend(data: GameData, g: GameState): string | null {
  if (g.phase !== "explore") return "Not now.";
  const leader = g.floor.positions[0] as Pos;
  const entering = g.depth === 0;
  const site = entering ? dungeonAt(g, leader) : siteLandmark(g);
  if (entering) {
    if (!site?.dungeon) return "You need to stand on a dungeon entrance.";
  } else if (!sameCell(leader, g.floor.layout.exit)) return "You need to stand on the stairs (>).";
  else if (g.depth >= g.finalDepth) return "There is no way further down.";
  const info = site?.dungeon;
  if (entering && site && info) {
    g.surface = g.floor;
    g.site = site.name;
    g.finalDepth = info.floors;
    g.bossName = info.bossName;
  }
  const prevEnv = g.floor.layout.env;
  g.depth += 1;
  const lair = g.depth === g.finalDepth && !(info?.cleared ?? false);
  const main = info?.main ?? true;
  const chapter = main ? chapterFor(data, g, g.depth) : undefined;
  const theme = info?.theme;
  g.floor = withRng(g, (rng) => makeFloor(data, rng, g.party, g.depth, {
    final: lair, bossName: g.bossName, campaignEncounters: chapter?.encounters,
    ...(theme ? { theme } : {}),
    ...(main && g.campaign ? { campaignId: g.campaign.id, finalDepth: g.finalDepth } : {}),
  }));
  emitEnvChange(prevEnv, g.floor.layout.env);
  passTime(data, g, 60);
  g.turn += 1;
  const where = site?.name ?? g.site ?? "the dungeon";
  say(g, `${entering ? `You leave the open sky and descend into ${where}: floor` : "You descend to floor"} ${g.depth} of ${g.finalDepth}${chapter ? `: ${chapter.title}` : ""}.`, "info");
  if (lair) say(g, `The air is heavy here. ${g.bossName} waits somewhere on this floor.`, "warn");
  if (entering && !g.light.lit && characterSenses(data, pc(g)).darkvision === 0) toggleLight(data, g);
  markExplored(data, g);
  discoverLandmarks(g);
  return null;
}

/**
 * Climbs from any dungeon floor straight back to the surface entrance (10 minutes per floor climbed). The floors are forgotten.
 * Pre: exploring, in a dungeon, the leader on this floor's arrival stairs (`layout.start`). Post: returns null, depth is 0, the
 * party stands around the entrance and `finalDepth`/`bossName` describe the main dungeon again; otherwise the reason it failed.
 */
export function ascend(data: GameData, g: GameState): string | null {
  if (g.phase !== "explore") return "Not now.";
  if (g.depth < 1) return "You are already on the surface.";
  const site = siteLandmark(g);
  const surface = g.surface;
  if (!site || !surface) return "There is no way up from here.";
  if (!sameCell(g.floor.positions[0] as Pos, g.floor.layout.start)) return "You need to stand on the arrival stairs (<).";
  const climbed = g.depth;
  const prevEnv = g.floor.layout.env;
  g.floor = surface;
  delete g.surface;
  delete g.site;
  g.depth = 0;
  const main = mainDungeon(surface)?.dungeon;
  if (main) { g.finalDepth = main.floors; g.bossName = main.bossName; }
  g.floor.positions = partyCellsAround(g, site.pos);
  emitEnvChange(prevEnv, g.floor.layout.env);
  passTime(data, g, climbed * 600);
  g.turn += 1;
  say(g, `You climb out of ${site.name} into the open air.`, "info");
  markExplored(data, g);
  discoverLandmarks(g);
  return null;
}

/**
 * Steps through the teleportation circle the leader stands on to its partner circle (one round passes).
 * Pre: exploring on the surface. Post: returns null and the party stands around the partner circle (now discovered); otherwise
 * the reason it failed and nothing changed.
 */
export function usePortal(data: GameData, g: GameState): string | null {
  if (g.phase !== "explore") return "Not now.";
  if (g.depth !== 0) return "There is no portal here; portals stand on the surface.";
  const leader = g.floor.positions[0] as Pos;
  const here = g.floor.landmarks?.find((l) => l.portal && sameCell(l.pos, leader));
  if (!here?.portal) return "You need to stand on a teleportation circle or planar gate.";
  if (here.portal.kind === "gate") return `${here.name} is a planar gate: enter it with descend.`;
  const there = portalPartner(g, here);
  if (!there) return `${here.name} does not answer: its partner circle is gone.`;
  g.floor.positions = partyCellsAround(g, there.pos);
  there.discovered = true;
  passTime(data, g, 6);
  g.turn += 1;
  say(g, `The circle flares and the world folds: you step out at ${there.name}${here.portal.destination ? ` (${here.portal.destination})` : ""}.`, "info");
  markExplored(data, g);
  discoverLandmarks(g);
  return null;
}
