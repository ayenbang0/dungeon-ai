import { describe, expect, it } from "vitest";
import { generateTown, floodReach } from "../../src/engine/dungeon.js";
import { loadGameData } from "../../src/engine/data.js";
import { TERRAIN, type TerrainKind, posKey } from "../../src/engine/environment.js";
import { createRng } from "../../src/engine/rng.js";
import { descend, step } from "../../src/game/explore.js";
import { FINAL_DEPTH, newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";

const data = loadGameData("data");
const SEEDS = Array.from({ length: 20 }, (_, i) => `town-${i}`);

function options(seed: string, campaignId?: string) {
  const cls = data.classes.require("Fighter");
  return {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], ...(campaignId ? { campaignId } : {}),
  };
}

describe("generateTown", () => {
  // If this fails: a building door or the dungeon entrance is walled off, so the party can never leave the plaza or start the dungeon.
  it("keeps every door and the exit reachable from the plaza", () => {
    for (const seed of SEEDS) {
      const t = generateTown(createRng(seed));
      const reach = floodReach(t.env, t.start);
      expect(reach.has(posKey(t.exit))).toBe(true);
      for (const r of t.rooms) {
        const doors: string[] = [];
        for (let y = r.y - 1; y <= r.y + r.h; y++) for (let x = r.x - 1; x <= r.x + r.w; x++) {
          if (t.env.cells[y * t.env.width + x] === "door-open") doors.push(posKey({ x, y }));
        }
        expect(doors, `${seed} room ${r.id}`).toHaveLength(1);
        expect(reach.has(doors[0] as string), `${seed} room ${r.id} door`).toBe(true);
      }
    }
  });

  // If this fails: the party starts inside a wall, a tree or water, or in a building instead of the open plaza.
  it("starts the party on plain floor outside every building, with the exit on plain floor", () => {
    for (const seed of SEEDS) {
      const t = generateTown(createRng(seed));
      const kind = (p: { x: number; y: number }): TerrainKind => t.env.cells[p.y * t.env.width + p.x] as TerrainKind;
      expect(kind(t.start)).toBe("floor");
      expect(kind(t.exit)).toBe("floor");
      expect(TERRAIN[kind(t.start)].passable).toBe(true);
      expect(t.rooms.some((r) => t.start.x >= r.x - 1 && t.start.x <= r.x + r.w && t.start.y >= r.y - 1 && t.start.y <= r.y + r.h)).toBe(false);
    }
  });

  // If this fails: the same seed gives a different town, so saved games and reproducible runs drift.
  it("is deterministic per seed", () => {
    expect(generateTown(createRng("same"))).toEqual(generateTown(createRng("same")));
    expect(generateTown(createRng("a"))).not.toEqual(generateTown(createRng("b")));
  });

  // If this fails: the town loses its tavern/market/temple or the ruin is not the last room holding the dungeon stairs.
  it("has one tavern, one market, one temple, houses, and the ruin last around the exit", () => {
    for (const seed of SEEDS) {
      const t = generateTown(createRng(seed));
      const roles = t.rooms.map((r) => r.role);
      expect(roles.filter((r) => r === "tavern")).toHaveLength(1);
      expect(roles.filter((r) => r === "market")).toHaveLength(1);
      expect(roles.filter((r) => r === "temple")).toHaveLength(1);
      expect(roles.filter((r) => r === "ruin")).toHaveLength(1);
      expect(roles[roles.length - 1]).toBe("ruin");
      expect(t.rooms.length).toBeGreaterThanOrEqual(2);
      expect(t.rooms.map((r) => r.id)).toEqual(t.rooms.map((_, i) => i));
      const ruin = t.rooms[t.rooms.length - 1]!;
      expect(t.exit.x >= ruin.x && t.exit.x < ruin.x + ruin.w && t.exit.y >= ruin.y && t.exit.y < ruin.y + ruin.h).toBe(true);
    }
  });

  // If this fails: the town is dark or stormy, or buildings overlap and their walls merge into one blob.
  it("is a bright clear street map with separated buildings inside the bounds", () => {
    for (const seed of SEEDS) {
      const t = generateTown(createRng(seed));
      expect([t.env.theme, t.env.ambient, t.env.weather]).toEqual(["street", "bright", "clear"]);
      expect([t.env.width, t.env.height]).toEqual([96, 48]);
      for (const [i, a] of t.rooms.entries()) {
        expect(a.x).toBeGreaterThanOrEqual(2);
        expect(a.y).toBeGreaterThanOrEqual(2);
        expect(a.x + a.w).toBeLessThanOrEqual(t.env.width - 2);
        expect(a.y + a.h).toBeLessThanOrEqual(t.env.height - 2);
        for (const b of t.rooms.slice(i + 1)) {
          const gapX = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
          const gapY = Math.max(b.y - (a.y + a.h), a.y - (b.y + b.h));
          expect(Math.max(gapX, gapY), `${seed} rooms ${a.id}/${b.id}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });

  // If this fails: a tiny map silently produces a broken town instead of failing loudly.
  it("rejects maps under 32x16", () => {
    expect(() => generateTown(createRng(1), { width: 31, height: 32 })).toThrow(RangeError);
    expect(() => generateTown(createRng(1), { width: 64, height: 15 })).toThrow(RangeError);
  });
});

describe("campaign start in town", () => {
  const campaign = data.campaigns.list()[0] as { id: string };

  // If this fails: a campaign run still begins underground or mid-fight instead of in the surface town.
  it("starts at depth 0 in explore with no encounters, traps or treasure", () => {
    const g = newGame(data, options("camp", campaign.id));
    expect(g.depth).toBe(0);
    expect(g.phase).toBe("explore");
    expect(g.combat).toBeNull();
    expect(g.floor.depth).toBe(0);
    expect(g.floor.encounters).toEqual([]);
    expect(g.floor.treasures).toEqual([]);
    expect(g.floor.traps).toEqual([]);
    expect(g.floor.layout.env.theme).toBe("street");
    expect(new Set(g.floor.positions.map(posKey)).size).toBe(g.party.length);
    expect(g.floor.explored.includes("1")).toBe(true);
    expect(g.light.lit).toBe(false);
  });

  // If this fails: the stairs in the town ruin do not lead to a populated floor 1.
  it("descends from the ruin to floor 1 with encounters", () => {
    const g = newGame(data, options("camp2", campaign.id));
    expect(descend(data, g)).toMatch(/stairs/);
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(descend(data, g)).toBeNull();
    expect(g.depth).toBe(1);
    expect(g.floor.encounters.length).toBeGreaterThan(0);
    expect(g.messages.some((m) => m.text.includes("leave the sunlit town"))).toBe(true);
  });

  // If this fails: stepping in an encounter-free town throws or starts a fight.
  it("lets the party walk around town without combat", () => {
    const g = newGame(data, options("camp3", campaign.id));
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]] as const) {
      const res = step(data, g, dx, dy);
      expect(res.events.some((e) => e.kind === "combat")).toBe(false);
    }
    expect(g.phase).toBe("explore");
  });

  // If this fails: a free dungeon game no longer starts on floor 1 (the old behaviour must stay for non-campaign runs).
  it("keeps free dungeon games on floor 1", () => {
    const g = newGame(data, options("free"));
    expect(g.depth).toBe(1);
    expect(g.floor.encounters.length).toBeGreaterThan(0);
    expect(FINAL_DEPTH).toBeGreaterThan(1);
  });
});
