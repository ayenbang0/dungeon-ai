import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { MaskedCells, perceives, scanCells, visibleCells } from "../../src/engine/environment.js";
import { floorField, markExplored, partyViewers, visibleNow } from "../../src/game/explore.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { rowAnsi } from "../../src/ui/MapView.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const game = newGame(data, {
  seed: "fast", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});

describe("fast fog of war", () => {
  // If this fails: the allocation-free scan disagrees with the reference `perceives` rules (cells wrongly shown or hidden).
  it("matches perceives() for every cell in range", () => {
    const env = game.floor.layout.env;
    const field = floorField(data, game);
    for (const weather of ["clear", "fog"] as const) {
      env.weather = weather;
      env.revision += 1;
      const viewers = partyViewers(data, game);
      const fast = visibleCells(env, field, viewers);
      const slow = new Set<string>();
      const r = scanCells(env);
      for (const v of viewers) for (let y = Math.max(0, v.pos.y - r); y <= Math.min(env.height - 1, v.pos.y + r); y++) for (let x = Math.max(0, v.pos.x - r); x <= Math.min(env.width - 1, v.pos.x + r); x++) {
        if (perceives(env, field, v, { pos: { x, y }, invisible: false, flying: false }).sight !== "unseen") slow.add(`${x},${y}`);
      }
      expect([...fast].sort()).toEqual([...slow].sort());
    }
  });

  // If this fails: markExplored forgets cells in sight, so the fog of war never lifts.
  it("marks exactly the visible cells explored", () => {
    markExplored(data, game);
    const w = game.floor.layout.env.width;
    for (const k of visibleNow(data, game)) {
      const [x, y] = k.split(",").map(Number) as [number, number];
      expect(game.floor.explored[y * w + x]).toBe("1");
    }
  });

  // If this fails: the lazy key set answers membership wrongly for malformed or out-of-grid keys.
  it("MaskedCells only contains in-grid keys that are set", () => {
    const mask = new Uint8Array(6);
    mask[4] = 1; // (1,1) on a 3-wide grid
    const set = new MaskedCells(3, mask);
    expect([set.has("1,1"), set.has("0,0"), set.has("3,0"), set.has("-1,1"), set.has("nope"), set.has("1,9")]).toEqual([true, false, false, false, false, false]);
    expect([...set]).toEqual(["1,1"]);
    expect(set.size).toBe(1);
  });
});

describe("map row ANSI", () => {
  // If this fails: the single-string row loses a colour or run, so the map draws wrong colours.
  it("encodes truecolor foreground and background per segment", () => {
    expect(rowAnsi([{ text: "▀", color: "#102030", bg: "#405060" }, { text: "  ", color: "#000000" }])).toBe(
      "\u001b[38;2;16;32;48;48;2;64;80;96m▀\u001b[38;2;0;0;0m  \u001b[0m",
    );
  });

  // If this fails: a styled or named-colour row is flattened to raw ANSI and loses styling Ink must apply.
  it("falls back for rows needing Ink styling", () => {
    expect(rowAnsi([{ text: "x", color: "white" }])).toBeNull();
    expect(rowAnsi([{ text: "x", color: "#ffffff", bold: true }])).toBeNull();
  });
});
