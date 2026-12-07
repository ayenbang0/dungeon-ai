import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { floodReach } from "../../src/engine/dungeon.js";
import { characterSenses } from "../../src/engine/combat.js";
import { computeLightField, posKey, visibleCells } from "../../src/engine/environment.js";
import { createRng } from "../../src/engine/rng.js";
import { makeSurface } from "../../src/game/floor.js";
import { buildHero, standardArrayFor } from "../../src/game/party.js";
import { MAIN_DUNGEON_FLOORS, portalPartner } from "../../src/game/world.js";
import type { GameState, Landmark } from "../../src/game/state.js";

const data = loadGameData("data");
const SEEDS = Array.from({ length: 12 }, (_, i) => `world-${i}`);
const cls = data.classes.require("Fighter");
const hero = buildHero(data, createRng("hero"), {
  id: "pc", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});
const campaignId = (data.campaigns.list()[0] as { id: string }).id;
const surface = (seed: string, campaign?: string) => makeSurface(data, createRng(seed), [hero], { mainBoss: "Goblin", ...(campaign ? { campaignId: campaign } : {}) });
const dungeons = (lms: readonly Landmark[]) => lms.filter((l) => l.dungeon);

describe("makeSurface", () => {
  // If this fails: the same seed gives a different world, so saves and replays diverge.
  it("is deterministic per seed and differs between seeds", () => {
    expect(surface("same")).toEqual(surface("same"));
    expect(surface("a").layout.env.cells).not.toEqual(surface("b").layout.env.cells);
  });

  // If this fails: the world is not 128x64 or the town is not in its middle.
  it("is 128x64 with the party in the middle town", () => {
    const f = surface("size");
    expect(f.layout.env.width).toBe(128);
    expect(f.layout.env.height).toBe(64);
    expect(f.depth).toBe(0);
    expect(Math.abs(f.layout.start.x - 64)).toBeLessThan(12);
    expect(Math.abs(f.layout.start.y - 32)).toBeLessThan(8);
    expect(f.encounters).toEqual([]);
    expect(f.traps).toEqual([]);
    expect((f.landmarks ?? [])[0]?.kind).toBe("town");
  });

  // If this fails: a run has no main dungeon (no ending), two of them, or a world with too few/many dungeons.
  it("has exactly one 5-floor main dungeon and 3-5 dungeons in total, free and campaign", () => {
    for (const seed of SEEDS) for (const c of [undefined, campaignId]) {
      const f = surface(seed, c);
      const ds = dungeons((f.landmarks ?? []));
      const mains = ds.filter((l) => l.dungeon?.main);
      expect(mains).toHaveLength(1);
      expect(mains[0]?.dungeon?.floors).toBe(MAIN_DUNGEON_FLOORS);
      expect(mains[0]?.dungeon?.bossName).toBe("Goblin");
      expect(mains[0]?.pos).toEqual(f.layout.exit);
      expect(ds.length).toBeGreaterThanOrEqual(3);
      expect(ds.length).toBeLessThanOrEqual(6); // 3-5 on the map plus at most one gate demiplane
      expect(new Set(ds.map((l) => l.dungeon?.id)).size).toBe(ds.length);
    }
  });

  // If this fails: a dungeon, portal, sea or sky place is walled off, so the party can never reach it.
  it("lets the party reach every landmark from the start", () => {
    for (const seed of SEEDS) for (const c of [undefined, campaignId]) {
      const f = surface(seed, c);
      const reach = floodReach(f.layout.env, f.layout.start);
      for (const l of (f.landmarks ?? [])) if (!l.distant) expect(reach.has(posKey(l.pos)), `${seed} ${l.name}`).toBe(true);
    }
  });

  // If this fails: circle pairs are not linked, or both ends sit next to each other so the portal is pointless.
  it("pairs teleportation circles by pairId, far apart", () => {
    for (const seed of SEEDS) {
      const f = surface(seed);
      const circles = (f.landmarks ?? []).filter((l) => l.portal?.kind === "circle");
      expect(circles.length).toBeGreaterThanOrEqual(2);
      const g = { depth: 0, floor: f } as unknown as GameState;
      for (const c of circles) {
        const other = portalPartner(g, c);
        expect(other, `${seed} ${c.name}`).toBeDefined();
        expect(other?.portal?.pairId).toBe(c.portal?.pairId);
        expect(portalPartner(g, other as Landmark)).toBe(c);
        expect(Math.abs(c.pos.x - (other as Landmark).pos.x) + Math.abs(c.pos.y - (other as Landmark).pos.y)).toBeGreaterThanOrEqual(30);
      }
    }
  });

  // If this fails: a campaign world drops the book's places (or a free world invents campaign ones).
  it("adds the book's landmarks in a campaign only", () => {
    const free = (surface("camp").landmarks ?? []).length;
    const camp = (surface("camp", campaignId).landmarks ?? []).length;
    expect(camp).toBeGreaterThan(free);
  });

  // Measures (does not bound tightly) the cost of one exploration step on the 128x64 map; a blow-up here freezes every step.
  it("computes sight for one viewer within a generous budget", () => {
    const f = surface("perf");
    const v = [{ pos: f.positions[0] as { x: number; y: number }, senses: characterSenses(data, hero), blinded: false, seesInvisible: false }];
    const t = performance.now();
    visibleCells(f.layout.env, computeLightField(f.layout.env, []), v);
    expect(performance.now() - t).toBeLessThan(2000);
  });
});
