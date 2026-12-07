import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { TERRAIN, terrainAt, type TerrainKind } from "../../src/engine/environment.js";
import { runAction } from "../../src/game/actions.js";
import { npcAt } from "../../src/game/cells.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import type { GameState, Npc } from "../../src/game/state.js";
import { gmKnowledge } from "../../src/gm/knowledge.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const fresh = (seed: string): GameState => newGame(data, {
  seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});

/** The first townsperson, with the hero standing beside them so they are in sight. */
function withNeighbour(seed: string): { g: GameState; n: Npc } {
  const g = fresh(seed);
  const n = (g.floor.npcs ?? [])[0] as Npc;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const p = { x: n.pos.x + dx, y: n.pos.y + dy };
    if (TERRAIN[terrainAt(g.floor.layout.env, p) as TerrainKind].passable && !npcAt(g.floor, p)) { g.floor.positions[0] = p; return { g, n }; }
  }
  throw new Error("no free cell beside the NPC");
}

describe("npc_change", () => {
  // If this fails: a betrayal is only narrated, so the person's recorded attitude (and the GM's briefing) stays friendly.
  it("changes a person's attitude and logs a deed", () => {
    const { g, n } = withNeighbour("nc-att");
    const r = runAction(data, g, "npc_change", { npc: n.name, attitude: "hostile", reason: "sold the party out to the guard" });
    expect(r?.ok).toBe(true);
    expect(n.attitude).toBe("hostile");
    expect(g.deeds.some((d) => d.includes(n.name) && d.includes("sold the party out"))).toBe(true);
  });

  // If this fails: a killed person keeps standing on the map and talking, or the GM forgets they died.
  it("removes a dead person from the map and remembers them as fallen", () => {
    const { g, n } = withNeighbour("nc-dead");
    const before = g.floor.npcs?.length ?? 0;
    expect(runAction(data, g, "npc_change", { npc: n.name, fate: "dead", reason: "throat cut in the alley" })?.ok).toBe(true);
    expect(g.floor.npcs?.length).toBe(before - 1);
    expect(g.floor.fallen).toEqual([{ name: n.name, title: n.title, fate: "dead", reason: "throat cut in the alley" }]);
    expect(gmKnowledge(data, g)).toContain(`${n.name}, ${n.title}: dead (throat cut in the alley)`);
  });

  // If this fails: a typo from the model silently does nothing, or kills the wrong person.
  it("refuses an unknown fate, an unknown attitude and an empty change without touching the person", () => {
    const { g, n } = withNeighbour("nc-bad");
    const was = n.attitude;
    expect(runAction(data, g, "npc_change", { npc: n.name, fate: "vanished", reason: "x" })?.ok).toBe(false);
    expect(runAction(data, g, "npc_change", { npc: n.name, attitude: "murderous", reason: "x" })?.ok).toBe(false);
    expect(runAction(data, g, "npc_change", { npc: n.name, reason: "x" })?.ok).toBe(false);
    expect(runAction(data, g, "npc_change", { npc: "nobody-here", attitude: "hostile", reason: "x" })?.ok).toBe(false);
    expect(n.attitude).toBe(was);
    expect(g.floor.fallen).toBeUndefined();
  });
});
