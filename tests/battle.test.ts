import { describe, expect, it } from "vitest";
import { playAiTurn, playLegendaryActions } from "../src/engine/ai.js";
import { type CombatState, endTurn, startCombat, currentActor, victoryXp } from "../src/engine/combat.js";
import { addItem, createCharacter, equip, gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { createRng } from "../src/engine/rng.js";

const data = loadGameData("data");

function fighter(id: string, level: number) {
  const ch = createCharacter(data, {
    id, name: `Fighter ${id}`, raceName: "Human", className: "Fighter", backgroundName: "Soldier",
    abilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 }, classSkills: ["Athletics", "Perception"], racialChoices: [],
  });
  for (const item of ["Chain Mail", "Longsword", "Shield"]) addItem(data, ch, item);
  for (const item of ["Chain Mail", "Longsword", "Shield"]) equip(data, ch, item);
  gainXp(data, ch, [0, 0, 300, 900, 2700, 6500][level] ?? 0);
  return ch;
}

/** Plays AI-vs-AI until the fight ends or the round cap hits. */
function simulate(seed: string, foeNames: string[], level = 5): CombatState {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, [fighter("a", level), fighter("b", level)], foeNames.map((n) => data.monsters.require(n)));
  for (let guard = 0; guard < 400 && !s.over && s.round <= 30; guard++) {
    const actor = currentActor(s);
    playAiTurn(ctx, s);
    if (s.over) break;
    playLegendaryActions(ctx, s, actor.id);
    endTurn(ctx, s);
  }
  return s;
}

describe("AI battles", () => {
  // If this fails: same seed no longer replays the same fight (saves, replays and tests become unreliable).
  it("is deterministic per seed", () => {
    const a = simulate("det", ["Goblin", "Goblin", "Wolf"]);
    const b = simulate("det", ["Goblin", "Goblin", "Wolf"]);
    expect(a.log.map((l) => l.text)).toEqual(b.log.map((l) => l.text));
    expect(a.over).toBe(b.over);
  });

  // If this fails: an overmatched monster pack no longer loses to a party, or the party is not rewarded.
  it("a level-5 pair beats goblins and earns XP", () => {
    const s = simulate("goblins", ["Goblin", "Goblin", "Goblin"]);
    expect(s.over).toBe("victory");
    expect(victoryXp(data, s)).toBe(150);
  });

  // If this fails: a boss crushes a party of heroes, or heroes cannot be killed (permadeath broken).
  it("an Ancient Red Dragon can kill a level-3 pair", () => {
    const outcomes = new Set<string | null>();
    for (let i = 0; i < 6; i++) outcomes.add(simulate(`dragon${i}`, ["Ancient Red Dragon"], 3).over);
    expect(outcomes.has("defeat")).toBe(true);
  });

  // If this fails: some monster's data makes the engine or the AI throw (breath weapon, spell list, legendary action, parse gap).
  it("every extracted monster can fight a party without crashing", () => {
    const failures: string[] = [];
    for (const m of data.monsters.list()) {
      try { simulate(`fuzz:${m.name}`, [m.name], 8); } catch (e) { failures.push(`${m.name}: ${(e as Error).message}`); }
    }
    expect(failures).toEqual([]);
  }, 300_000);
});

describe("AI in darkness", () => {
  // If this fails: combatants that cannot see each other both Dodge forever, so a fight in a dark room never ends.
  it("adjacent sightless enemies still fight to a finish", () => {
    for (let i = 0; i < 12; i++) {
      const ctx = { data, rng: createRng(`dark${i}`) };
      const s = startCombat(ctx, [fighter("a", 1)], [data.monsters.require("Eagle"), data.monsters.require("Eagle")], { theme: "dungeon" });
      for (let guard = 0; guard < 200 && !s.over; guard++) { playAiTurn(ctx, s); if (s.over) break; endTurn(ctx, s); }
      expect(s.over, `seed dark${i} stalemated`).toBeTruthy();
    }
  });
});
