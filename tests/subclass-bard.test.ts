/** Bard subclass features in a fight (src/engine/subclass/bard.ts). Dice are scripted so each test checks the book's numbers. */
import { describe, expect, it } from "vitest";
import { type AttackOption, type Combatant, type CombatState, attackAction, beginTurn, byId, characterAttackOptions, resolveAttack, rollSave } from "../src/engine/combat.js";
import type { Character } from "../src/engine/character.js";
import { chooseFightingStyle, featurePools } from "../src/engine/featureRules.js";
import { aiFeaturesAfter, featureRows, useFeature } from "../src/engine/features.js";
import type { Rng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { arena, data, giveTurn, hero } from "./subclass-helpers.js";

/** An Rng that returns the scripted numbers in order (clamped to the asked range), then `fallback`. */
function script(values: number[], fallback = 1): Rng & { rest: () => number } {
  const q = [...values];
  return {
    next: () => 0.5,
    int: (min: number, max: number) => Math.max(min, Math.min(max, q.length > 0 ? (q.shift() as number) : fallback)),
    pick: <T,>(items: readonly T[]) => items[0] as T,
    state: 0,
    rest: () => q.length,
  };
}

/** A bright, open, windless arena (no cover, no disadvantage from darkness or weather). */
function fight(party: Character[], foes: string[]): { ctx: ReturnType<typeof arena>["ctx"]; s: CombatState } {
  const { ctx, s } = arena(party, foes);
  s.env.cells.fill("floor");
  s.env.ambient = "bright";
  s.env.weather = "clear";
  s.env.lights = [];
  return { ctx, s };
}
const opt = (c: Combatant, name: string): AttackOption => {
  const o = c.attacks.find((a) => a.name === name);
  if (!o) throw new Error(`${c.name} has no ${name}`);
  return o;
};
const bi = (c: Combatant): number => c.uses["feat:Bardic Inspiration"] ?? 0;
const logText = (s: CombatState): string => s.log.map((l) => l.text).join("\n");

describe("College of Lore", () => {
  // If this fails: Cutting Words (PHB p.54) no longer subtracts the bard's die from a foe's attack roll after seeing it.
  it("Cutting Words turns a foe's hit on an ally into a miss, for one Bardic Inspiration and the reaction", () => {
    const { ctx, s } = fight([hero("Bard", "College of Lore", 3, ["Rapier"]), hero("Fighter", undefined, 3, ["Chain Mail"])], ["Goblin", "Goblin"]);
    const bard = byId(s, "p1"), ally = byId(s, "p2"), gob = byId(s, "m2");
    expect(bi(bard)).toBe(2);
    giveTurn(s, "m2");
    const scim = opt(gob, "Scimitar");
    // d20 so the total exactly meets the ally's AC; the bard's d6 comes up 3.
    ctx.rng = script([ally.ac - scim.toHit, 3]);
    const r = resolveAttack(ctx, s, gob, ally, scim);
    expect(r.hit).toBe(false);
    expect(r.total).toBe(ally.ac - 3);
    expect(bi(bard)).toBe(1);
    expect(bard.turn.reaction).toBe(false);
    expect(logText(s)).toContain("Cutting Words, -3 to the attack roll");
  });

  // If this fails: Cutting Words is wasted on a roll its die can't turn, or used on a creature immune to being charmed.
  it("keeps the die when it can't change the outcome or the attacker is immune to being charmed", () => {
    const { ctx, s } = fight([hero("Bard", "College of Lore", 3, ["Rapier"]), hero("Fighter", undefined, 3, ["Chain Mail"])], ["Goblin", "Ghoul"]);
    const bard = byId(s, "p1"), ally = byId(s, "p2"), gob = byId(s, "m1"), ghoul = byId(s, "m2");
    giveTurn(s, "m1");
    gob.pos = { x: 5, y: 5 };
    ghoul.pos = { x: 3, y: 5 };
    // Beats AC by 6: a d6 can't take away 7.
    ctx.rng = script([ally.ac - opt(gob, "Scimitar").toHit + 6], 1);
    resolveAttack(ctx, s, gob, ally, opt(gob, "Scimitar"));
    expect(bi(bard)).toBe(2);
    giveTurn(s, "m2");
    const claws = opt(ghoul, "Claws");
    ctx.rng = script([ally.ac - claws.toHit, 1, 1, 20], 1);
    expect(resolveAttack(ctx, s, ghoul, ally, claws).hit).toBe(true);
    expect(bi(bard)).toBe(2);
    expect(bard.turn.reaction).toBe(true);
  });

  // If this fails: Cutting Words no longer cuts the damage roll of a hit that would drop an ally.
  it("cuts the damage of a hit that could drop an ally", () => {
    const { ctx, s } = fight([hero("Bard", "College of Lore", 3, ["Rapier"]), hero("Fighter", undefined, 3, ["Chain Mail"])], ["Goblin", "Goblin"]);
    const bard = byId(s, "p1"), ally = byId(s, "p2"), gob = byId(s, "m2");
    ally.hp = 3;
    giveTurn(s, "m2");
    // d20 19 hits by more than a d6 (no cut to the attack); the bard's die is 4; the scimitar's 1d6 shows 1: 1 + 2 - 4 = 0 damage.
    ctx.rng = script([19, 4, 1]);
    expect(resolveAttack(ctx, s, gob, ally, opt(gob, "Scimitar")).hit).toBe(true);
    expect(ally.hp).toBe(3);
    expect(bi(bard)).toBe(1);
    expect(logText(s)).toContain("-4 to the damage roll");
  });
});

describe("College of Valor", () => {
  // If this fails: Combat Inspiration (PHB p.55) no longer lets the holder add the Valor bard's die to its AC with its reaction.
  it("Combat Inspiration adds the die to the holder's AC against an attack", () => {
    const { ctx, s } = fight([hero("Bard", "College of Valor", 3, ["Rapier"]), hero("Fighter", undefined, 3, ["Chain Mail"])], ["Goblin", "Goblin"]);
    const ally = byId(s, "p2"), gob = byId(s, "m2");
    ally.effects.push("inspired:d6@p1");
    giveTurn(s, "m2");
    const scim = opt(gob, "Scimitar");
    ctx.rng = script([ally.ac - scim.toHit, 2]);
    const r = resolveAttack(ctx, s, gob, ally, scim);
    expect(r.hit).toBe(false);
    expect(ally.effects.some((e) => e.startsWith("inspired:"))).toBe(false);
    expect(ally.turn.reaction).toBe(false);
    expect(logText(s)).toContain("+2 AC against");
  });

  // If this fails: Combat Inspiration no longer adds the die to a weapon damage roll.
  it("Combat Inspiration adds the die to weapon damage to finish a foe", () => {
    const { ctx, s } = fight([hero("Bard", "College of Valor", 3, ["Rapier"]), hero("Fighter", undefined, 3, ["Longsword"])], ["Goblin", "Ogre"]);
    const ally = byId(s, "p2"), ogre = byId(s, "m2");
    ally.effects.push("inspired:d6@p1");
    ogre.hp = 9;
    giveTurn(s, "p2");
    const sword = opt(ally, "Longsword");
    const flat = Number(/[+-]\d+$/.exec(sword.damage[0]?.dice ?? "")?.[0] ?? 0);
    // Hit; the longsword's d8 shows 1 (1 + mod); the inspiration die shows 6.
    ctx.rng = script([15, 1, 6]);
    resolveAttack(ctx, s, ally, ogre, sword);
    expect(ogre.hp).toBe(Math.max(0, 9 - (1 + flat) - 6));
    expect(ally.effects.some((e) => e.startsWith("inspired:"))).toBe(false);
    expect(logText(s)).toContain("Combat Inspiration");
  });

  // If this fails: Battle Magic (PHB p.55) no longer gives a bonus-action weapon attack after casting a bard spell with the action.
  it("Battle Magic: a weapon attack as a bonus action after an action spell", () => {
    const { ctx, s } = fight([hero("Bard", "College of Valor", 14, ["Rapier"])], ["Ogre"]);
    const bard = byId(s, "p1");
    giveTurn(s, "p1");
    expect(featureRows(ctx, s, bard).find((r) => r.id === "sub-battle-magic")?.blocked).toBe("cast a bard spell with your action first");
    bard.spells.push("Vicious Mockery");
    castSpell(ctx, s, bard, { spell: "Vicious Mockery", targetIds: ["m1"] });
    expect(featureRows(ctx, s, bard).find((r) => r.id === "sub-battle-magic")?.blocked).toBeUndefined();
    const before = s.log.length;
    useFeature(ctx, s, bard, "sub-battle-magic", { targetId: "m1" });
    expect(bard.turn.bonus).toBe(false);
    expect(s.log.slice(before).some((l) => l.text.startsWith("Hero attacks Ogre with Rapier"))).toBe(true);
    expect(() => useFeature(ctx, s, bard, "sub-battle-magic", { targetId: "m1" })).toThrow();
  });

  // If this fails: a Valor bard companion forgot to use Battle Magic after casting.
  it("a companion uses Battle Magic after casting with its action", () => {
    const ch = hero("Bard", "College of Valor", 14, ["Rapier"]);
    ch.companion = true;
    const { ctx, s } = fight([ch], ["Ogre"]);
    const bard = byId(s, "p1");
    giveTurn(s, "p1");
    bard.spells.push("Vicious Mockery");
    castSpell(ctx, s, bard, { spell: "Vicious Mockery", targetIds: ["m1"] });
    aiFeaturesAfter(ctx, s, bard, () => undefined);
    expect(bard.turn.bonus).toBe(false);
    expect(logText(s)).toContain("Battle Magic");
  });
});

describe("College of Glamour", () => {
  // If this fails: Mantle of Inspiration (XGtE p.14) no longer gives Cha-mod creatures 5 temporary HP (8 at 5th level).
  it("Mantle of Inspiration gives up to Charisma-modifier allies the level's temporary hit points", () => {
    for (const [level, amount] of [[3, 5], [5, 8]] as const) {
      const { ctx, s } = fight([hero("Bard", "College of Glamour", level), hero("Fighter", undefined, 3), hero("Rogue", undefined, 3)], ["Goblin"]);
      const bard = byId(s, "p1");
      giveTurn(s, "p1");
      useFeature(ctx, s, bard, "sub-mantle-inspiration");
      expect([byId(s, "p2").temp, byId(s, "p3").temp, bard.temp]).toEqual([amount, amount, 0]);
      expect(bi(bard)).toBe(1);
      expect(bard.turn.bonus).toBe(false);
    }
  });

  // If this fails: Mantle of Majesty (XGtE p.15) no longer casts command (grovel) with concentration, once per long rest.
  it("Mantle of Majesty casts command: a failed save makes the target grovel on its turn", () => {
    const ch = hero("Bard", "College of Glamour", 6);
    expect(featurePools(data, ch)["Mantle of Majesty"]).toEqual({ max: 1, per: "long" });
    const { ctx, s } = fight([ch], ["Goblin", "Goblin"]);
    const bard = byId(s, "p1"), gob = byId(s, "m1");
    giveTurn(s, "p1");
    ctx.rng = script([1]);
    useFeature(ctx, s, bard, "sub-mantle-majesty", { targetId: "m1" });
    expect(bard.concentration?.spell).toBe("Mantle of Majesty");
    expect(bard.uses["feat:Mantle of Majesty"]).toBe(0);
    expect(bard.flags).toContain("bonus-spell");
    expect(logText(s)).toContain("vs DC 13");
    expect(gob.effects).toContain("grovel@p1");
    // The goblin's turn: it falls prone and its turn ends.
    s.turnIndex = s.order.indexOf("m1");
    beginTurn(ctx, s);
    expect(gob.conditions.some((c) => c.name === "prone")).toBe(true);
    expect([gob.turn.action, gob.turn.bonus, gob.turn.movement]).toEqual([false, false, 0]);
    // The bard's next turn: command again as a bonus action; a creature it has charmed fails without rolling.
    s.turnIndex = s.order.indexOf("p1");
    beginTurn(ctx, s);
    const other = byId(s, "m2");
    other.conditions.push({ name: "charmed", sourceId: "p1" });
    ctx.rng = script([], 20);
    useFeature(ctx, s, bard, "sub-majesty-command", { targetId: "m2" });
    expect(other.effects).toContain("grovel@p1");
    expect(logText(s)).toContain("automatically fails the save against Command");
  });

  // If this fails: command through Mantle of Majesty works on undead, which the spell never affects (PHB p.223).
  it("command does nothing to undead", () => {
    const { ctx, s } = fight([hero("Bard", "College of Glamour", 6)], ["Zombie"]);
    const bard = byId(s, "p1");
    giveTurn(s, "p1");
    ctx.rng = script([1]);
    useFeature(ctx, s, bard, "sub-mantle-majesty", { targetId: "m1" });
    expect(byId(s, "m1").effects).not.toContain("grovel@p1");
    expect(logText(s)).toContain("no effect on Zombie (undead)");
  });

  // If this fails: Unbreakable Majesty (XGtE p.15) no longer wastes the attacks of a creature that fails its Charisma save.
  it("Unbreakable Majesty: a failed Charisma save wastes the creature's attacks on the bard this turn", () => {
    const { ctx, s } = fight([hero("Bard", "College of Glamour", 14)], ["Goblin", "Goblin"]);
    const bard = byId(s, "p1"), gob = byId(s, "m1"), gob2 = byId(s, "m2");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-unbreakable-majesty");
    expect(bard.uses["feat:Unbreakable Majesty"]).toBe(0);
    giveTurn(s, "m1");
    ctx.rng = script([1]);
    const r = resolveAttack(ctx, s, gob, bard, opt(gob, "Scimitar"));
    expect(r).toEqual({ hit: false, crit: false, roll: 0, total: 0, damage: 0 });
    expect(logText(s)).toContain("CHA save vs Unbreakable Majesty");
    // The same goblin's next attack this turn is wasted without a new save.
    ctx.rng = script([], 20);
    expect(resolveAttack(ctx, s, gob, bard, opt(gob, "Scimitar")).roll).toBe(0);
    // Another creature that saves attacks normally, and has disadvantage on saves against the bard's spells on its next turn.
    gob2.pos = { x: 4, y: 4 };
    giveTurn(s, "m2");
    ctx.rng = script([20, 2, 3]);
    expect(resolveAttack(ctx, s, gob2, bard, opt(gob2, "Scimitar")).roll).toBe(2);
    const shaken = gob2.effects.find((e) => e.startsWith("majesty-shaken:"));
    expect(shaken).toBeDefined();
    // On the bard's next turn that goblin saves against the bard's spells (command, here) with disadvantage.
    s.round = Number(/^majesty-shaken:(\d+)@/.exec(shaken ?? "")?.[1]);
    giveTurn(s, "p1");
    ctx.rng = script([20, 1]);
    useFeature(ctx, s, bard, "sub-mantle-majesty", { targetId: "m2" });
    const save = s.log.find((l) => l.text.includes("WIS save vs Command"));
    expect(save?.rolls?.[0]?.dice).toEqual([20, 1]);
    expect(gob2.effects).toContain("grovel@p1");
  });
});

describe("College of Swords", () => {
  // If this fails: a College of Swords bard can't adopt its Fighting Style (XGtE p.15: Dueling or Two-Weapon Fighting).
  it("adopts Dueling or Two-Weapon Fighting, and no other style", () => {
    const ch = hero("Bard", "College of Swords", 3, ["Rapier"]);
    const before = characterAttackOptions(data, ch).find((o) => o.name === "Rapier")?.damage[0]?.dice;
    expect(() => chooseFightingStyle(data, ch, "Defense")).toThrow();
    chooseFightingStyle(data, ch, "Dueling");
    expect(before).toBe("1d8+3");
    expect(characterAttackOptions(data, ch).find((o) => o.name === "Rapier")?.damage[0]?.dice).toBe("1d8+5");
  });

  // If this fails: Blade Flourish (XGtE p.15) lost its +10 ft speed or Defensive Flourish's damage and AC.
  it("Defensive Flourish adds the die to damage and AC; the Attack action gives 10 ft more speed", () => {
    const { ctx, s } = fight([hero("Bard", "College of Swords", 3, ["Rapier"])], ["Ogre"]);
    const bard = byId(s, "p1"), ogre = byId(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-flourish-defensive");
    const ac = bard.ac, hp = ogre.hp;
    ctx.rng = script([15, 4, 5]);
    attackAction(ctx, s, bard, "m1", "Rapier");
    expect(ogre.hp).toBe(hp - (4 + 3) - 5);
    expect(bard.ac).toBe(ac + 5);
    expect(bard.turn.movement).toBe(bard.speed + 10);
    expect(bi(bard)).toBe(1);
    // AC returns at the start of the bard's next turn.
    s.turnIndex = s.order.indexOf("p1");
    beginTurn(ctx, s);
    expect(bard.ac).toBe(ac);
  });

  // If this fails: a hit that drops the target no longer allows a flourish (XGtE p.15: the flourish needs only a hit).
  it("a killing hit still gets Defensive Flourish's AC", () => {
    const { ctx, s } = fight([hero("Bard", "College of Swords", 3, ["Rapier"])], ["Goblin"]);
    const bard = byId(s, "p1");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-flourish-defensive");
    const ac = bard.ac;
    ctx.rng = script([15, 8, 4]);
    attackAction(ctx, s, bard, "m1", "Rapier");
    expect(byId(s, "m1").dead).toBe(true);
    expect(bard.ac).toBe(ac + 4);
  });

  // If this fails: Slashing Flourish no longer hits the other foes next to the bard.
  it("Slashing Flourish deals the die to the target and to another foe within 5 feet", () => {
    const { ctx, s } = fight([hero("Bard", "College of Swords", 3, ["Rapier"])], ["Ogre", "Ogre"]);
    const bard = byId(s, "p1"), a = byId(s, "m1"), b = byId(s, "m2");
    b.pos = { x: 3, y: 3 };
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-flourish-slashing");
    const ha = a.hp, hb = b.hp;
    ctx.rng = script([15, 4, 5], 10);
    attackAction(ctx, s, bard, "m1", "Rapier");
    expect([ha - a.hp, hb - b.hp]).toEqual([4 + 3 + 5, 5]);
  });

  // If this fails: Mobile Flourish no longer pushes 5 ft + the die and lets the bard follow with its reaction.
  it("Mobile Flourish pushes the target and the bard follows", () => {
    const { ctx, s } = fight([hero("Bard", "College of Swords", 3, ["Rapier"])], ["Ogre"]);
    const bard = byId(s, "p1"), ogre = byId(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-flourish-mobile");
    ctx.rng = script([15, 4, 5]);
    attackAction(ctx, s, bard, "m1", "Rapier");
    expect(ogre.pos).toEqual({ x: 7, y: 3 });
    expect(bard.pos).toEqual({ x: 6, y: 3 });
    expect(bard.turn.reaction).toBe(false);
  });

  // If this fails: Master's Flourish (XGtE p.16) no longer rolls a free d6 instead of spending Bardic Inspiration.
  it("Master's Flourish uses a d6 without spending Bardic Inspiration", () => {
    const { ctx, s } = fight([hero("Bard", "College of Swords", 14, ["Rapier"])], ["Ogre"]);
    const bard = byId(s, "p1");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-flourish-defensive");
    const ac = bard.ac, uses = bi(bard);
    ctx.rng = script([15, 4, 9, 1, 1]);
    attackAction(ctx, s, bard, "m1", "Rapier");
    expect(bard.ac).toBe(ac + 6);
    expect(bi(bard)).toBe(uses);
  });
});

describe("College of Whispers", () => {
  // If this fails: Psychic Blades (XGtE p.16) lost its dice by level, its crit doubling, or its once-per-round limit.
  it("Psychic Blades: 2d6 psychic at 3rd level, once per round, doubled on a crit; 3d6 at 5th", () => {
    const { ctx, s } = fight([hero("Bard", "College of Whispers", 3, ["Rapier"])], ["Ogre"]);
    const bard = byId(s, "p1"), ogre = byId(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, bard, "sub-psychic-blades");
    ctx.rng = script([15, 4, 3, 5, 15, 4]);
    resolveAttack(ctx, s, bard, ogre, opt(bard, "Rapier"));
    expect(logText(s)).toContain("Psychic Blades deals 8 psychic");
    expect(bi(bard)).toBe(1);
    resolveAttack(ctx, s, bard, ogre, opt(bard, "Rapier"));
    expect(bi(bard)).toBe(1);
    // Next round: a critical hit doubles the dice (4d6).
    s.round += 1;
    ctx.rng = script([20, 4, 4, 1, 1, 1, 1]);
    resolveAttack(ctx, s, bard, ogre, opt(bard, "Rapier"));
    expect(logText(s)).toContain("Psychic Blades deals 4 psychic to Ogre (crit)");
    expect(bi(bard)).toBe(0);
    const { ctx: c5, s: s5 } = fight([hero("Bard", "College of Whispers", 5, ["Rapier"])], ["Ogre"]);
    const b5 = byId(s5, "p1");
    giveTurn(s5, "p1");
    useFeature(c5, s5, b5, "sub-psychic-blades");
    c5.rng = script([15, 4, 1, 2, 3]);
    resolveAttack(c5, s5, b5, byId(s5, "m1"), opt(b5, "Rapier"));
    expect(logText(s5)).toContain("Psychic Blades deals 6 psychic");
  });
});

describe("College of Creation", () => {
  // If this fails: Mote of Potential (TCE p.29) no longer gives temporary HP (die + Cha mod) when the die goes on a save.
  it("a save with the bard's die gives the roll plus Charisma modifier in temporary hit points", () => {
    const { ctx, s } = fight([hero("Bard", "College of Creation", 3), hero("Fighter", undefined, 3)], ["Goblin"]);
    const ally = byId(s, "p2");
    ally.effects.push("inspired:d6@p1");
    ctx.rng = script([10, 4]);
    const r = rollSave(ctx, s, ally, "dex", 15);
    expect(r.success).toBe(true);
    expect(ally.temp).toBe(4 + 2);
  });

  // If this fails: the mote no longer bursts for thunder damage equal to the die when the die goes on an attack roll.
  it("an attack with the bard's die bursts the mote: Con save or thunder damage equal to the roll", () => {
    const { ctx, s } = fight([hero("Bard", "College of Creation", 3), hero("Fighter", undefined, 3, ["Longsword"])], ["Goblin", "Ogre"]);
    const ally = byId(s, "p2"), ogre = byId(s, "m2");
    ally.effects.push("inspired:d6@p1");
    giveTurn(s, "p2");
    const sword = opt(ally, "Longsword");
    const hp = ogre.hp;
    // d20 so the attack misses by 2; the die shows 3 (a hit); the ogre's Con save d20 is 2 (fails DC 12); the longsword's d8 is 5.
    ctx.rng = script([ogre.ac - sword.toHit - 2, 3, 2, 5]);
    expect(resolveAttack(ctx, s, ally, ogre, sword).hit).toBe(true);
    const flat = Number(/[+-]\d+$/.exec(sword.damage[0]?.dice ?? "")?.[0] ?? 0);
    expect(ogre.hp).toBe(hp - 3 - (5 + flat));
    expect(logText(s)).toContain("CON save vs Mote of Potential: 5 vs DC 12");
  });
});

describe("College of Eloquence", () => {
  // If this fails: Unsettling Words (TCE p.30) no longer subtracts the die from the target's next save, and only that one.
  it("Unsettling Words subtracts the die from the next save only", () => {
    const { ctx, s } = fight([hero("Bard", "College of Eloquence", 3)], ["Goblin"]);
    const bard = byId(s, "p1"), gob = byId(s, "m1");
    giveTurn(s, "p1");
    ctx.rng = script([4, 12, 12]);
    useFeature(ctx, s, bard, "sub-unsettling-words", { targetId: "m1" });
    expect(bi(bard)).toBe(1);
    expect(rollSave(ctx, s, gob, "wis", 10).total).toBe(12 + gob.saves.wis - 4);
    expect(rollSave(ctx, s, gob, "wis", 10).total).toBe(12 + gob.saves.wis);
    // Unused, it ends at the start of the bard's next turn.
    giveTurn(s, "p1");
    ctx.rng = script([3]);
    useFeature(ctx, s, bard, "sub-unsettling-words", { targetId: "m1" });
    expect(gob.effects).toContain("unsettled:3@p1");
    s.turnIndex = s.order.indexOf("p1");
    beginTurn(ctx, s);
    expect(gob.effects.some((e) => e.startsWith("unsettled:"))).toBe(false);
  });

  // If this fails: Unfailing Inspiration (TCE p.30) no longer lets a creature keep a die that didn't save it.
  it("Unfailing Inspiration: a failed roll keeps the die", () => {
    const { ctx, s } = fight([hero("Bard", "College of Eloquence", 6), hero("Fighter", undefined, 3)], ["Goblin"]);
    const ally = byId(s, "p2");
    ally.effects.push("inspired:d8@p1");
    ctx.rng = script([10, 2]);
    expect(rollSave(ctx, s, ally, "dex", 20).success).toBe(false);
    expect(ally.effects).toContain("inspired:d8@p1");
  });

  // If this fails: Infectious Inspiration (TCE p.30) no longer passes a free die to another ally with the bard's reaction.
  it("Infectious Inspiration: a successful roll passes a new die to another ally", () => {
    const ch = hero("Bard", "College of Eloquence", 14);
    expect(featurePools(data, ch)["Infectious Inspiration"]).toEqual({ max: 2, per: "long" });
    const { ctx, s } = fight([ch, hero("Fighter", undefined, 3), hero("Rogue", undefined, 3)], ["Goblin"]);
    const bard = byId(s, "p1"), ally = byId(s, "p2"), other = byId(s, "p3");
    ally.effects.push("inspired:d10@p1");
    const uses = bi(bard);
    ctx.rng = script([10, 5]);
    expect(rollSave(ctx, s, ally, "dex", 15).success).toBe(true);
    expect(ally.effects.some((e) => e.startsWith("inspired:"))).toBe(false);
    expect(other.effects).toContain("inspired:d10@p1");
    expect(bard.uses["feat:Infectious Inspiration"]).toBe(1);
    expect(bi(bard)).toBe(uses);
    expect(bard.turn.reaction).toBe(false);
  });
});

describe("Glamour companion", () => {
  // If this fails: a Glamour bard companion stopped using Mantle of Inspiration when its friends are hurt.
  it("uses Mantle of Inspiration on hurt allies after acting", () => {
    const ch = hero("Bard", "College of Glamour", 3);
    ch.companion = true;
    const { ctx, s } = fight([ch, hero("Fighter", undefined, 3), hero("Rogue", undefined, 3)], ["Goblin"]);
    const bard = byId(s, "p1");
    for (const id of ["p2", "p3"]) { const a = byId(s, id); a.hp = Math.floor(a.maxHp / 2); }
    giveTurn(s, "p1");
    bard.turn.action = false;
    aiFeaturesAfter(ctx, s, bard, () => undefined);
    expect([byId(s, "p2").temp, byId(s, "p3").temp]).toEqual([5, 5]);
  });
});
