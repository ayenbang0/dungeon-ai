import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import type { Pos } from "../../src/engine/environment.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { type GameState, siteLandmark } from "../../src/game/state.js";
import { finishCombat, startFloorCombat } from "../../src/game/battle.js";
import { ascend, descend, usePortal } from "../../src/game/travel.js";
import { dungeonAt } from "../../src/game/world.js";

const data = loadGameData("data");

function fresh(seed: string): GameState {
  const cls = data.classes.require("Fighter");
  return newGame(data, {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 0,
  });
}

const sideEntrance = (g: GameState) => (g.floor.landmarks ?? []).find((l) => l.dungeon && !l.dungeon.main && !l.portal);

describe("travel between surface and dungeons", () => {
  // If this fails: a free run no longer starts on the open surface.
  it("a free run starts on the surface with a main dungeon and a story", () => {
    const g = fresh("t-start");
    expect(g.depth).toBe(0);
    expect((g.floor.landmarks ?? []).filter((l) => l.dungeon?.main)).toHaveLength(1);
    expect(g.story?.acts.length).toBeGreaterThanOrEqual(3);
  });

  // If this fails: descending works anywhere on the surface, or a side dungeon takes the main dungeon's depth and boss.
  it("descends only from an entrance and uses that dungeon's floors and boss", () => {
    const g = fresh("t-side");
    const side = sideEntrance(g);
    expect(side).toBeDefined();
    if (!side?.dungeon) return;
    expect(descend(data, g)).toMatch(/entrance/);
    g.floor.positions[0] = { ...side.pos };
    expect(dungeonAt(g, side.pos)).toBe(side);
    expect(descend(data, g)).toBeNull();
    expect(g.depth).toBe(1);
    expect(g.site).toBe(side.name);
    expect(g.finalDepth).toBe(side.dungeon.floors);
    expect(g.bossName).toBe(side.dungeon.bossName);
    expect(siteLandmark(g)).toBe(side);
  });

  // If this fails: climbing out leaves the party in the dungeon, or loses the surface map and the main boss.
  it("ascends from the arrival stairs back to the entrance on the surface", () => {
    const g = fresh("t-asc");
    const side = sideEntrance(g);
    expect(side).toBeDefined();
    if (!side) return;
    const mainBoss = g.bossName;
    g.floor.positions[0] = { ...side.pos };
    descend(data, g);
    expect(ascend(data, g)).toBeNull();
    expect(g.depth).toBe(0);
    expect(g.site).toBeUndefined();
    expect(g.surface).toBeUndefined();
    expect(g.bossName).toBe(mainBoss);
    const p = g.floor.positions[0] as Pos;
    expect(Math.max(Math.abs(p.x - side.pos.x), Math.abs(p.y - side.pos.y))).toBeLessThanOrEqual(3);
  });

  // If this fails: the party can climb from the middle of a floor, or from the surface.
  it("refuses to ascend away from the arrival stairs and on the surface", () => {
    const g = fresh("t-asc2");
    expect(ascend(data, g)).toMatch(/surface/);
    const side = sideEntrance(g);
    expect(side).toBeDefined();
    if (!side) return;
    g.floor.positions[0] = { ...side.pos };
    descend(data, g);
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(ascend(data, g)).toMatch(/arrival/);
  });

  // If this fails: a circle does not carry the party to its partner, or works from anywhere.
  it("use_portal moves the party from a circle to its partner", () => {
    const g = fresh("t-portal");
    expect(usePortal(data, g)).toMatch(/circle|gate/);
    const circle = (g.floor.landmarks ?? []).find((l) => l.portal?.kind === "circle");
    expect(circle).toBeDefined();
    if (!circle) return;
    g.floor.positions[0] = { ...circle.pos };
    expect(usePortal(data, g)).toBeNull();
    const p = g.floor.positions[0] as Pos;
    const partner = (g.floor.landmarks ?? []).find((l) => l !== circle && l.portal?.pairId === circle.portal?.pairId);
    expect(partner).toBeDefined();
    if (partner) expect(Math.max(Math.abs(p.x - partner.pos.x), Math.abs(p.y - partner.pos.y))).toBeLessThanOrEqual(3);
  });
});

describe("boss victory", () => {
  // If this fails: slaying a side dungeon's boss wins the whole run, or the main dungeon's boss does not.
  it.each([false, true])("main=%s lair boss decides whether the run is won", (main) => {
    const g = fresh(`t-boss-${main}`);
    const entrance = (g.floor.landmarks ?? []).find((l) => l.dungeon && l.dungeon.main === main && !l.portal);
    expect(entrance?.dungeon).toBeDefined();
    if (!entrance?.dungeon) return;
    g.floor.positions[0] = { ...entrance.pos };
    expect(descend(data, g)).toBeNull();
    const enc = g.floor.encounters[0];
    expect(enc).toBeDefined();
    if (!enc) return;
    enc.boss = true;
    startFloorCombat(data, g, 0);
    const s = g.combat;
    expect(s).toBeDefined();
    if (!s) return;
    for (const c of s.combatants) if (c.side === "foes") c.hp = 0;
    s.over = "victory";
    const report = finishCombat(data, g);
    expect(report.bossSlain).toBe(true);
    expect(entrance.dungeon.cleared).toBe(true);
    expect(g.bossDefeated).toBe(main);
    expect(g.phase).toBe(main ? "won" : "explore");
  });
});
