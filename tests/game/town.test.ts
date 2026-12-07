import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { posKey } from "../../src/engine/environment.js";
import { step } from "../../src/game/explore.js";
import { FINAL_DEPTH, newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { descend } from "../../src/game/travel.js";

const data = loadGameData("data");

function options(seed: string, campaignId?: string) {
  const cls = data.classes.require("Fighter");
  return {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], ...(campaignId ? { campaignId } : {}),
  };
}

describe("surface start", () => {
  const campaign = data.campaigns.list()[0] as { id: string };

  // If this fails: a campaign run still begins underground or mid-fight instead of on the surface.
  it("a campaign starts at depth 0 in explore with no encounters, traps or treasure", () => {
    const g = newGame(data, options("camp", campaign.id));
    expect(g.depth).toBe(0);
    expect(g.phase).toBe("explore");
    expect(g.combat).toBeNull();
    expect(g.floor.depth).toBe(0);
    expect(g.floor.encounters).toEqual([]);
    expect(g.floor.treasures).toEqual([]);
    expect(g.floor.traps).toEqual([]);
    expect(new Set(g.floor.positions.map(posKey)).size).toBe(g.party.length);
    expect(g.floor.explored.includes("1")).toBe(true);
    expect(g.light.lit).toBe(false);
  });

  // If this fails: a free run no longer starts on the open surface (or has no story), the old dungeon-first start returns.
  it("a free run starts on the surface too", () => {
    const g = newGame(data, options("free"));
    expect(g.depth).toBe(0);
    expect(g.floor.encounters).toEqual([]);
    expect(g.story).toBeDefined();
    expect(FINAL_DEPTH).toBeGreaterThan(1);
  });

  // If this fails: the main dungeon's entrance does not lead to a populated floor 1 of the campaign dungeon.
  it("descends from the main entrance to floor 1 with encounters", () => {
    const g = newGame(data, options("camp2", campaign.id));
    expect(descend(data, g)).toMatch(/entrance/);
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(descend(data, g)).toBeNull();
    expect(g.depth).toBe(1);
    expect(g.floor.encounters.length).toBeGreaterThan(0);
    expect(g.messages.some((m) => m.text.includes("descend into"))).toBe(true);
  });

  // If this fails: stepping on the encounter-free start of the surface throws or starts a fight.
  it("lets the party take a few steps without combat", () => {
    const g = newGame(data, options("camp3", campaign.id));
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const res = step(data, g, dx, dy);
      expect(res.events.some((e) => e.kind === "combat")).toBe(false);
    }
    expect(g.phase).toBe("explore");
  });
});
