import { describe, expect, it } from "vitest";
import type { ToolCall } from "../../src/ai/types.js";
import { loadGameData } from "../../src/engine/data.js";
import { distanceFeet, type Pos } from "../../src/engine/environment.js";
import { runActionTool } from "../../src/game/actions.js";
import { awaitingPlayer, startFloorCombat } from "../../src/game/battle.js";
import { descend } from "../../src/game/travel.js";
import { dungeonAt } from "../../src/game/world.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { type GameState } from "../../src/game/state.js";

const data = loadGameData("data");

function hero(seed: string): GameState {
  const cls = data.classes.require("Fighter");
  return newGame(data, {
    seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 0,
  });
}

const call = (name: string, args: Record<string, unknown>): ToolCall => ({ id: "t", name, arguments: args });
const run = (g: GameState, name: string, args: Record<string, unknown> = {}): { ok?: boolean; text?: string; error?: string } => {
  const out = runActionTool(data, g, call(name, args));
  expect(out).not.toBeNull();
  return JSON.parse(out as string) as { ok?: boolean; text?: string; error?: string };
};

/** A floor-1 run in combat with the hero's turn not yet reached or reached, whichever initiative gave. */
function fightingGame(seed: string): GameState {
  const g = hero(seed);
  if (g.depth === 0) {
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(descend(data, g)).toBeNull();
  }
  startFloorCombat(data, g, 0);
  return g;
}

describe("action tools", () => {
  // If this fails: unrelated tool names get swallowed by the action layer instead of reaching the other dispatchers.
  it("returns null for names that are not action tools", () => {
    expect(runActionTool(data, hero("a0"), call("roll_check", {}))).toBeNull();
  });

  // If this fails: a move east walks through walls or reports the requested rather than the actual distance.
  it("explore move east reports the distance actually moved and stops at obstacles", () => {
    const g = hero("a1");
    const from = { ...(g.floor.positions[0] as Pos) };
    const r = run(g, "move", { direction: "east", feet: 120 });
    expect(r.ok).toBe(true);
    const to = g.floor.positions[0] as Pos;
    expect(to.y).toBe(from.y);
    expect(to.x).toBeGreaterThanOrEqual(from.x);
    expect(distanceFeet(from, to)).toBeLessThanOrEqual(120);
    if (g.phase === "explore") expect(r.text).toContain(`${distanceFeet(from, to)}`);
  });

  // If this fails: "go to the stairs" never brings the party to the dungeon entrance.
  it("move toward the dungeon entrance reaches it from the town", () => {
    const cls = data.classes.require("Fighter");
    const g = newGame(data, {
      seed: "a2", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
      classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 0, campaignId: "lost-mine-of-phandelver",
    });
    expect(g.depth).toBe(0);
    for (const l of g.floor.landmarks ?? []) if (l.dungeon) l.discovered = true;
    for (let i = 0; i < 400 && g.phase === "explore"; i++) {
      run(g, "move", { toward: "stairs", confirm: true });
      const p = g.floor.positions[0] as Pos;
      if (dungeonAt(g, p)) break;
    }
    expect(g.phase).toBe("explore");
    expect(dungeonAt(g, g.floor.positions[0] as Pos)).toBeDefined();
  });

  // If this fails: a combat action is accepted when it is not the hero's turn, breaking turn order.
  it("attack is refused when it is not the hero's turn", () => {
    const g = fightingGame("a3");
    expect(g.combat).not.toBeNull();
    if (awaitingPlayer(g)) {
      run(g, "end_turn");
    }
    // Either the enemies still hold the turn or we are back at the hero: only the first case must refuse.
    if (!awaitingPlayer(g)) {
      const r = run(g, "attack", { target: "x" });
      expect(r.ok === false || r.error !== undefined).toBe(true);
    }
  });

  // If this fails: end_turn does not pass the turn, so the player is stuck on their own turn.
  it("end_turn gives up the hero's turn", () => {
    const g = fightingGame("a4");
    if (!awaitingPlayer(g)) return;
    const r = run(g, "end_turn");
    expect(r.ok).toBe(true);
    expect(awaitingPlayer(g)).toBe(false);
  });
});
