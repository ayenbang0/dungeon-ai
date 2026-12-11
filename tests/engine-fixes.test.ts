import { describe, expect, it } from "vitest";
import { playAiTurn } from "../src/engine/ai.js";
import { startCombat } from "../src/engine/combat.js";
import { averageDice } from "../src/engine/dice.js";
import { createRng } from "../src/engine/rng.js";
import { characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

describe("engine fixes found by the subclass fight simulation", () => {
  // If this fails: magic weapons whose data names only a base weapon (Silver Sword) hit for 1 damage, or crash the fight AI.
  it("gives a magic weapon without its own dice the damage of its base weapon", () => {
    const c = characterCombatant(data, hero("Fighter", undefined, 5, ["Silver Sword"]), "pc", { x: 0, y: 0 });
    const a = c.attacks.find((o) => o.name === "Silver Sword");
    expect(a?.damage[0]?.dice).toMatch(/^2d6\+/);
    expect(() => c.attacks.forEach((o) => o.damage.forEach((p) => averageDice(p.dice)))).not.toThrow();
  });

  // If this fails: a Net (no damage dice) builds an invalid damage expression and any fight with it crashes.
  it("lets a Net hit for no damage without crashing", () => {
    const c = characterCombatant(data, hero("Fighter", undefined, 3, ["Net"]), "pc", { x: 0, y: 0 });
    const net = c.attacks.find((o) => o.name === "Net");
    expect(net?.damage[0]?.dice).toBe("0");
    expect(averageDice(net?.damage[0]?.dice ?? "x")).toBe(0);
  });

  // If this fails: an AI caster tries Bless on allies out of range and the whole turn throws.
  it("keeps the AI from casting Bless on allies it cannot reach", () => {
    const cleric = hero("Cleric", "Life Domain", 1, [], { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 10 });
    const far = hero("Fighter", undefined, 1);
    far.id = "far";
    const ctx = { data, rng: createRng("bless-range") };
    const s = startCombat(ctx, [cleric, far], [data.monsters.require("Goblin")], {
      placement: { party: [{ x: 2, y: 2 }, { x: 13, y: 12 }], foes: [{ x: 3, y: 2 }] },
    });
    const c = s.combatants.find((x) => x.id === "p1");
    if (!c) throw new Error("no cleric");
    c.spells = ["Bless"];
    giveTurn(s, c.id);
    expect(() => playAiTurn(ctx, s)).not.toThrow();
  });
});
