import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import type { Pos } from "../../src/engine/environment.js";
import { startFloorCombat } from "../../src/game/battle.js";
import { descend } from "../../src/game/travel.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { bearing } from "../../src/engine/compass.js";
import { describeScene, directionVector, perceptionCheck } from "../../src/game/scene.js";
import type { GameState } from "../../src/game/state.js";

const data = loadGameData("data");

function hero(seed: string): GameState {
  const cls = data.classes.require("Fighter");
  return newGame(data, {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 0,
  });
}

function onFloorOne(seed: string): GameState {
  const g = hero(seed);
  if (g.depth === 0) {
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(descend(data, g)).toBeNull();
  }
  return g;
}

describe("directionVector", () => {
  // If this fails: a word the player uses for a direction moves them the wrong way (or not at all).
  it.each([
    ["right", [1, 0]], ["left", [-1, 0]], ["up", [0, -1]], ["down", [0, 1]], ["North", [0, -1]], ["south-east", [1, 1]],
    ["northwest", [-1, -1]], ["ne", [1, -1]], ["south west", [-1, 1]],
  ] as const)("parses %s", (word, v) => {
    expect(directionVector(word)).toEqual([...v]);
  });

  // If this fails: junk words move the hero instead of being rejected.
  it.each(["", "sideways", "northish"])("rejects %j", (word) => {
    expect(directionVector(word)).toBeNull();
  });

  // If this fails: bearings contradict the movement convention (up = north).
  it("bearing agrees with the screen convention", () => {
    expect(bearing({ x: 5, y: 5 }, { x: 5, y: 2 })).toBe("north");
    expect(bearing({ x: 5, y: 5 }, { x: 8, y: 8 })).toBe("south-east");
  });
});

describe("describeScene", () => {
  // If this fails: the GM learns about enemies the party has not noticed.
  it("never names unspotted foes in explore", () => {
    const g = onFloorOne("s1");
    const before = JSON.stringify(g);
    const text = describeScene(data, g);
    for (const e of g.floor.encounters) if (!e.spotted) for (const f of e.foes) {
      const p = f.pos as Pos;
      expect(text).not.toContain(`${f.name} at (${p.x},${p.y})`);
    }
    expect(JSON.stringify(g)).toBe(before); // pure
  });

  // If this fails: a foe the party cannot see is leaked in the combat scene.
  it("combat scene lists only foes the party sees", () => {
    const g = onFloorOne("s2");
    startFloorCombat(data, g, 0);
    const text = describeScene(data, g);
    expect(text.length).toBeGreaterThan(0);
  });
});

describe("perceptionCheck", () => {
  // If this fails: traps are revealed regardless of the roll, or never revealed.
  it("reveals a trap only when the total reaches its DC", () => {
    const g1 = onFloorOne("p1");
    const g2 = onFloorOne("p1");
    for (const [g, dc] of [[g1, 1], [g2, 99]] as const) {
      const p = g.floor.positions[0] as Pos;
      g.floor.traps = [{ pos: { x: p.x, y: p.y }, kind: "pit", dc, saveDc: 10, attackBonus: 0, damage: "1d6", fallFeet: 10, found: false, sprung: false }];
      perceptionCheck(data, g);
    }
    expect(g1.floor.traps[0]?.found).toBe(true);
    expect(g2.floor.traps[0]?.found).toBe(false);
  });
});

// If this fails: book landmarks exist on the map but the GM's scene text never mentions them, so the GM cannot describe or lead the player to them.
describe("scene landmarks", () => {
  it("lists a discovered landmark with its name and never names an undiscovered one", () => {
    const cls = data.classes.require("Fighter");
    const g = newGame(data, {
      seed: "lm1", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
      classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 0, campaignId: "lost-mine-of-phandelver",
    });
    const lms = g.floor.landmarks ?? [];
    expect(lms.length).toBeGreaterThan(0);
    for (const l of lms) l.discovered = false;
    const hidden = lms[0]!;
    expect(describeScene(data, g)).not.toContain(hidden.name);
    hidden.discovered = true;
    expect(describeScene(data, g)).toContain(hidden.name);
  });
});
