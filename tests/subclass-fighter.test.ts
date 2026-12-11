import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, applyDamage, attackAction, endTurn, moveTo, resolveAttack } from "../src/engine/combat.js";
import type { Character } from "../src/engine/character.js";
import { characterAttackOptions } from "../src/engine/combat.js";
import { chooseFightingStyle, featurePools } from "../src/engine/featureRules.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import type { Rng } from "../src/engine/rng.js";
import { fighter } from "../src/engine/subclass/fighter.js";
import { secondStyle } from "../src/engine/subclass/fighter/champion.js";
import { subAttackMods, subSpellSave, subTurnEnd, subTurnStart } from "../src/engine/subclass/index.js";
import { type Ctx, arena, characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

/**
 * A die roller for exact numbers: every die shows `v` (capped at its size), after the `first` values in order.
 * fixed(15): a d20 shows 15, a d6 shows 6, a d8 shows 8, a d12 shows 12.
 */
function fixed(v: number, first: number[] = []): Rng {
  const q = [...first];
  const rng: Rng = {
    next: () => 0.5,
    int: (min, max) => Math.min(max, Math.max(min, q.length ? (q.shift() as number) : v)),
    pick: (items) => items[0] as never,
    get state() { return 0; },
  };
  return rng;
}

const by = (s: CombatState, id: string): Combatant => s.combatants.find((c) => c.id === id) as Combatant;
const rowOf = (ctx: Ctx, s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
const opt = (c: Combatant, name: string) => c.attacks.find((a) => a.name === name) as Combatant["attacks"][number];
function ally(ch: Character, id: string, name: string): Character { ch.id = id; ch.name = name; return ch; }
const logText = (s: CombatState): string => s.log.map((l) => l.text).join("\n");

describe("Champion and Battle Master", () => {
  // If this fails: Remarkable Athlete (PHB p.72) no longer adds half the proficiency bonus, rounded up, to initiative.
  it("adds half proficiency (rounded up) to initiative from 7th level", () => {
    const { ctx, s } = arena([hero("Fighter", "Champion", 7)], ["Goblin"]);
    expect(fighter["Champion"]?.initiative?.(ctx, s, by(s, "p1"))).toBe(2);
    const low = arena([hero("Fighter", "Champion", 6)], ["Goblin"]);
    expect(fighter["Champion"]?.initiative?.(low.ctx, low.s, by(low.s, "p1"))).toBe(0);
  });

  // If this fails: Survivor (PHB p.73) no longer heals 5 + Con modifier at the start of the turn at half HP or less (and not at 0).
  it("Survivor heals 5 + Con at the start of a turn at half HP or less, not at 0 HP or above half", () => {
    const { ctx, s } = arena([hero("Fighter", "Champion", 18)], ["Goblin"]);
    const h = by(s, "p1");
    h.hp = Math.floor(h.maxHp / 2);
    const start = h.hp;
    fighter["Champion"]?.turnStart?.(ctx, s, h);
    expect(h.hp).toBe(start + 5 + 2);
    h.hp = Math.floor(h.maxHp / 2) + 1;
    fighter["Champion"]?.turnStart?.(ctx, s, h);
    expect(h.hp).toBe(Math.floor(h.maxHp / 2) + 1);
    h.hp = 0;
    fighter["Champion"]?.turnStart?.(ctx, s, h);
    expect(h.hp).toBe(0);
  });

  // If this fails: Additional Fighting Style (PHB p.73) no longer gives a second style at 10th level.
  it("gives a 10th-level Champion a second style (Defense in armor beside Dueling: +1 AC)", () => {
    const at9 = hero("Fighter", "Champion", 9, ["Longsword", "Shield", "Chain Mail"]);
    const at10 = hero("Fighter", "Champion", 10, ["Longsword", "Shield", "Chain Mail"]);
    chooseFightingStyle(data, at9, "Dueling"); chooseFightingStyle(data, at10, "Dueling");
    expect(secondStyle(data, at9)).toBeUndefined();
    expect(secondStyle(data, at10)).toBe("Defense");
    expect(characterCombatant(data, at10, "p1", { x: 0, y: 0 }).ac).toBe(characterCombatant(data, at9, "p1", { x: 0, y: 0 }).ac + 1);
  });

  // If this fails: Relentless (PHB p.74) no longer returns a superiority die when initiative is rolled with none left.
  it("Relentless gives back one superiority die at initiative when none are left", () => {
    const { ctx, s } = arena([hero("Fighter", "Battle Master", 15)], ["Goblin"]);
    const h = by(s, "p1");
    h.uses["feat:Superiority Dice"] = 0;
    fighter["Battle Master"]?.initiative?.(ctx, s, h);
    expect(h.uses["feat:Superiority Dice"]).toBe(1);
    fighter["Battle Master"]?.initiative?.(ctx, s, h);
    expect(h.uses["feat:Superiority Dice"]).toBe(1);
  });
});

describe("Eldritch Knight", () => {
  // If this fails: Eldritch Strike (PHB p.75) no longer gives disadvantage on the next save against the knight's spell, or the mark
  // outlasts the end of the knight's next turn.
  it("Eldritch Strike: a weapon hit gives disadvantage on the next save against the knight's spell until its next turn ends", () => {
    const { ctx, s } = arena([hero("Fighter", "Eldritch Knight", 10, ["Longsword"])], ["Ogre"]);
    const h = by(s, "p1"), ogre = by(s, "m1");
    giveTurn(s, "p1");
    const hooks = fighter["Eldritch Knight"];
    hooks?.onHit?.(ctx, s, h, h, ogre, opt(h, "Longsword"), { crit: false, total: 20, meleeWeapon: true, halve: false });
    const spell = data.spells.require("Fire Bolt");
    hooks?.turnEnd?.(ctx, s, h);
    expect(subSpellSave(ctx, s, h, spell, ogre).disadvantage).toBe(true);
    expect(subSpellSave(ctx, s, h, spell, ogre).disadvantage).toBeFalsy();
    hooks?.onHit?.(ctx, s, h, h, ogre, opt(h, "Longsword"), { crit: false, total: 20, meleeWeapon: true, halve: false });
    hooks?.turnEnd?.(ctx, s, h);
    hooks?.turnEnd?.(ctx, s, h);
    expect(subSpellSave(ctx, s, h, spell, ogre).disadvantage).toBeFalsy();
  });

  // If this fails: War Magic (PHB p.75) is usable without a cantrip cast with the action, or no longer makes a bonus weapon attack.
  it("War Magic: a bonus-action weapon attack after casting a cantrip with the action", () => {
    const { ctx, s } = arena([hero("Fighter", "Eldritch Knight", 7, ["Longsword"])], ["Ogre"], "ek");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    giveTurn(s, "p1");
    expect(rowOf(ctx, s, h, "sub-war-magic")?.blocked).toBeDefined();
    h.turn.action = false;
    fighter["Eldritch Knight"]?.afterCast?.(ctx, s, h, h, data.spells.require("Fire Bolt"), { slotLevel: 0, targets: [ogre], kind: "action", slotUsed: null });
    expect(rowOf(ctx, s, h, "sub-war-magic")?.blocked).toBeUndefined();
    useFeature(ctx, s, h, "sub-war-magic", { targetId: "m1" });
    expect(h.turn.bonus).toBe(false);
    // Longsword two-handed (versatile 1d10) 10 + 3.
    expect(ogre.hp).toBe(59 - 13);
  });

  // If this fails: Arcane Charge (PHB p.75) no longer teleports up to 30 ft after Action Surge, or allows more.
  it("Arcane Charge teleports up to 30 ft once Action Surge is used, not farther", () => {
    const { ctx, s } = arena([hero("Fighter", "Eldritch Knight", 15, ["Longsword"])], ["Ogre"], "ek");
    const h = by(s, "p1");
    giveTurn(s, "p1");
    expect(rowOf(ctx, s, h, "sub-arcane-charge")?.blocked).toBeDefined();
    h.flags.push("turn:surged");
    expect(() => useFeature(ctx, s, h, "sub-arcane-charge", { point: { x: 4, y: 10 } })).toThrow();
    useFeature(ctx, s, h, "sub-arcane-charge", { point: { x: 4, y: 9 } });
    expect(h.pos).toEqual({ x: 4, y: 9 });
    expect(rowOf(ctx, s, h, "sub-arcane-charge")?.blocked).toBeDefined();
  });
});

describe("Arcane Archer", () => {
  // If this fails: Magic Arrow (XGtE p.29) no longer makes bow arrows magical from 7th level.
  it("Magic Arrow makes a longbow's attacks magical at 7th level, not before", () => {
    const at3 = characterAttackOptions(data, hero("Fighter", "Arcane Archer", 3, ["Longbow"])).find((o) => o.name === "Longbow");
    const at7 = characterAttackOptions(data, hero("Fighter", "Arcane Archer", 7, ["Longbow"])).find((o) => o.name === "Longbow");
    expect(at3?.magical).toBe(false);
    expect(at7?.magical).toBe(true);
  });

  // If this fails: Arcane Shot (XGtE p.29) lost its two uses per short rest, or Bursting Arrow no longer deals 2d6 force to the
  // target and every creature within 10 ft of it.
  it("Bursting Arrow: 2d6 force to the target and each creature within 10 ft, from two uses per short rest", () => {
    const archer = hero("Fighter", "Arcane Archer", 3, ["Longbow"]);
    expect(featurePools(data, archer)["Arcane Shot"]).toEqual({ max: 2, per: "short" });
    const { ctx, s } = arena([archer], ["Ogre", "Orc"], "aa");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1"), orc = by(s, "m2");
    h.pos = { x: 1, y: 3 };
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-shot-bursting");
    attackAction(ctx, s, h, "m1", "Longbow");
    // Longbow 1d8 + 2 Dex = 10, then 2d6 = 12 force to the ogre and to the orc 10 ft from it.
    expect(ogre.hp).toBe(59 - 10 - 12);
    expect(orc.hp).toBe(15 - 12);
    expect(h.uses["feat:Arcane Shot"]).toBe(1);
  });
});

describe("Cavalier", () => {
  // If this fails: Unwavering Mark (XGtE p.31) no longer gives a marked creature disadvantage on attacks against others while
  // within 5 ft of the cavalier, or the bonus-action strike lost its advantage and half-level extra damage.
  it("Unwavering Mark: disadvantage against others, then a bonus-action strike with +half level damage", () => {
    const cav = hero("Fighter", "Cavalier", 4, ["Longsword"]);
    const friend = ally(hero("Fighter", undefined, 4, ["Longsword", "Chain Mail"]), "pc2", "Friend");
    const { ctx, s } = arena([cav, friend], ["Ogre"], "cav");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), f = by(s, "p2"), ogre = by(s, "m1");
    expect(h.uses["feat:Unwavering Mark"]).toBe(3);
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, ogre, opt(h, "Longsword"));
    // Longsword two-handed (versatile 1d10) 10 + 3.
    expect(ogre.hp).toBe(59 - 13);
    expect(subAttackMods(s, ogre, f, opt(ogre, "Greatclub")).dis).toContain("marked by Hero");
    expect(subAttackMods(s, ogre, h, opt(ogre, "Greatclub")).dis).toEqual([]);
    // The marked ogre hurts the friend; on the cavalier's next turn the strike is ready.
    endTurn(ctx, s);
    applyDamage(ctx, s, f, 5, "bludgeoning", { by: ogre });
    giveTurn(s, "p1");
    subTurnStart(ctx, s, h);
    expect(rowOf(ctx, s, h, "sub-cav-strike")?.blocked).toBeUndefined();
    useFeature(ctx, s, h, "sub-cav-strike", { targetId: "m1" });
    expect(ogre.hp).toBe(59 - 13 - 13 - 2);
    expect(h.uses["feat:Unwavering Mark"]).toBe(2);
    expect(logText(s)).toMatch(/Unwavering Mark strike/);
  });

  // If this fails: Warding Maneuver (XGtE p.31) no longer adds 1d8 to an adjacent ally's AC with the cavalier's reaction.
  it("Warding Maneuver adds 1d8 to an adjacent ally's AC against the attack", () => {
    const cav = hero("Fighter", "Cavalier", 7, ["Longsword", "Shield"]);
    const friend = ally(hero("Fighter", undefined, 7, ["Longsword", "Chain Mail"]), "pc2", "Friend");
    const { ctx, s } = arena([cav, friend], ["Ogre"], "cav");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), f = by(s, "p2"), ogre = by(s, "m1");
    f.pos = { x: 4, y: 4 };
    const hp = f.hp;
    giveTurn(s, "m1");
    // 15 + 6 = 21 hits AC 16; with +8 (1d8) it is AC 24 and misses.
    const r = resolveAttack(ctx, s, ogre, f, opt(ogre, "Greatclub"));
    expect(r.hit).toBe(false);
    expect(f.hp).toBe(hp);
    expect(h.turn.reaction).toBe(false);
    expect(h.uses["feat:Warding Maneuver"]).toBe(1);
  });

  // If this fails: Hold the Line (XGtE p.31) no longer provokes an opportunity attack for moving within reach, or a hit no longer
  // stops the creature for the rest of the turn.
  it("Hold the Line: moving within reach provokes, and the hit drops its speed to 0 for the turn", () => {
    const { ctx, s } = arena([hero("Fighter", "Cavalier", 10, ["Longsword"])], ["Ogre"], "cav");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    giveTurn(s, "m1");
    const res = moveTo(ctx, s, ogre, { x: 5, y: 4 });
    expect(h.turn.reaction).toBe(false);
    expect(ogre.hp).toBe(59 - 13);
    expect(res.feet).toBe(0);
    expect(ogre.pos).toEqual({ x: 5, y: 3 });
    expect(ogre.speed).toBe(0);
    endTurn(ctx, s);
    expect(ogre.speed).toBe(40);
  });

  // If this fails: Ferocious Charger (XGtE p.31) no longer knocks a creature prone after a 10-ft straight run and a hit.
  it("Ferocious Charger: a hit right after a 10-ft straight run forces a Strength save or prone", () => {
    const { ctx, s } = arena([hero("Fighter", "Cavalier", 15, ["Longsword"])], ["Ogre"], "cav");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    h.pos = { x: 2, y: 3 };
    ogre.saves.str = -20;
    giveTurn(s, "p1");
    moveTo(ctx, s, h, { x: 4, y: 3 });
    resolveAttack(ctx, s, h, ogre, opt(h, "Longsword"));
    expect(ogre.conditions.some((c) => c.name === "prone")).toBe(true);
  });
});

describe("Samurai", () => {
  // If this fails: Fighting Spirit (XGtE p.31) lost its advantage on weapon attacks this turn or its 5/10/15 temporary HP.
  it("Fighting Spirit: advantage on weapon attacks this turn and 5, 10 or 15 temporary HP by level", () => {
    for (const [level, temp] of [[3, 5], [10, 10], [15, 15]] as const) {
      const { ctx, s } = arena([hero("Fighter", "Samurai", level, ["Longsword"])], ["Ogre"]);
      const h = by(s, "p1"), ogre = by(s, "m1");
      expect(h.uses["feat:Fighting Spirit"]).toBe(3);
      giveTurn(s, "p1");
      useFeature(ctx, s, h, "sub-fighting-spirit");
      expect(h.temp).toBe(temp);
      expect(h.uses["feat:Fighting Spirit"]).toBe(2);
      expect(subAttackMods(s, h, ogre, opt(h, "Longsword")).adv).toContain("Fighting Spirit");
      fighter["Samurai"]?.turnEnd?.(ctx, s, h);
      expect(subAttackMods(s, h, ogre, opt(h, "Longsword")).adv).not.toContain("Fighting Spirit");
    }
  });

  // If this fails: Tireless Spirit (XGtE p.32) no longer returns a Fighting Spirit use at initiative when none are left.
  it("Tireless Spirit returns one use at initiative when none are left", () => {
    const { ctx, s } = arena([hero("Fighter", "Samurai", 10)], ["Goblin"]);
    const h = by(s, "p1");
    h.uses["feat:Fighting Spirit"] = 0;
    fighter["Samurai"]?.initiative?.(ctx, s, h);
    expect(h.uses["feat:Fighting Spirit"]).toBe(1);
  });

  // If this fails: Rapid Strike (XGtE p.32) no longer trades advantage for one more attack in the Attack action.
  it("Rapid Strike: advantage given up for one more attack against the same target, once per turn", () => {
    const run = (off: boolean): number => {
      const { ctx, s } = arena([hero("Fighter", "Samurai", 15, ["Longsword"])], ["Ogre"], "sam");
      ctx.rng = fixed(15);
      const h = by(s, "p1"), ogre = by(s, "m1");
      giveTurn(s, "p1");
      if (off) h.flags.push("rapid-off");
      useFeature(ctx, s, h, "sub-fighting-spirit");
      attackAction(ctx, s, h, "m1", "Multiattack");
      return ogre.hp;
    };
    // Longsword two-handed 1d10 + 3 = 13 each: three attacks from Extra Attack (11th level), a fourth from Rapid Strike.
    expect(run(true)).toBe(59 - 39);
    expect(run(false)).toBe(59 - 52);
  });

  // If this fails: Elegant Courtier (XGtE p.31) no longer adds Wisdom save proficiency at 7th level.
  it("Elegant Courtier adds proficiency to Wisdom saves", () => {
    const at6 = characterCombatant(data, hero("Fighter", "Samurai", 6), "p1", { x: 0, y: 0 });
    const at7 = characterCombatant(data, hero("Fighter", "Samurai", 7), "p1", { x: 0, y: 0 });
    expect(at6.saves.wis).toBe(2);
    expect(at7.saves.wis).toBe(2 + 3);
  });
});

describe("Psi Warrior", () => {
  // If this fails: Protective Field (TCE p.43) no longer reduces an ally's damage by the Psionic Energy die + Int with the reaction.
  it("Protective Field cuts an ally's damage by die + Int, spending a die and the reaction", () => {
    const psi = hero("Fighter", "Psi Warrior", 3, ["Longsword"]);
    expect(featurePools(data, psi)["Psionic Energy"]).toEqual({ max: 4, per: "long" });
    const friend = ally(hero("Fighter", undefined, 3, ["Longsword"]), "pc2", "Friend");
    const { ctx, s } = arena([psi, friend], ["Ogre"], "psi");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), f = by(s, "p2");
    const hp = f.hp;
    applyDamage(ctx, s, f, 12, "bludgeoning", { by: by(s, "m1") });
    // d6 shows 6, Intelligence +2: 8 less.
    expect(f.hp).toBe(hp - 4);
    expect(h.uses["feat:Psionic Energy"]).toBe(3);
    expect(h.turn.reaction).toBe(false);
  });

  // If this fails: Psionic Strike (TCE p.43) no longer adds die + Int force damage after a weapon hit, or Telekinetic Thrust lost
  // its prone rider.
  it("Psionic Strike adds die + Int force once per turn; Telekinetic Thrust knocks a failed save prone", () => {
    const { ctx, s } = arena([hero("Fighter", "Psi Warrior", 7, ["Longsword"])], ["Ogre"], "psi");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    ogre.saves.str = -20;
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, ogre, opt(h, "Longsword"));
    // Longsword two-handed 10 + 3 = 13; d8 (5th level) 8 + Int 2 = 10 force.
    expect(ogre.hp).toBe(59 - 13 - 10);
    expect(ogre.conditions.some((c) => c.name === "prone")).toBe(true);
    resolveAttack(ctx, s, h, ogre, opt(h, "Longsword"));
    expect(ogre.hp).toBe(59 - 13 - 10 - 13);
    expect(h.uses["feat:Psionic Energy"]).toBe(5);
  });

  // If this fails: Guarded Mind (TCE p.43) lost psychic resistance or no longer spends a die to end charm and fright.
  it("Guarded Mind resists psychic and ends charmed and frightened at turn start for a die", () => {
    const { ctx, s } = arena([hero("Fighter", "Psi Warrior", 10)], ["Goblin"]);
    const h = by(s, "p1");
    expect(h.resist).toContain("psychic");
    h.conditions.push({ name: "charmed" }, { name: "frightened" });
    fighter["Psi Warrior"]?.turnStart?.(ctx, s, h);
    expect(h.conditions).toEqual([]);
    expect(h.uses["feat:Psionic Energy"]).toBe(7);
  });

  // If this fails: Bulwark of Force (TCE p.43) no longer gives half cover (+2 AC, +2 Dexterity saves) to Int-modifier creatures.
  it("Bulwark of Force gives the warrior and Int-modifier - 1 allies half cover", () => {
    const psi = hero("Fighter", "Psi Warrior", 15);
    const a = ally(hero("Fighter", undefined, 15), "pc2", "A");
    const b = ally(hero("Fighter", undefined, 15), "pc3", "B");
    const { ctx, s } = arena([psi, a, b], ["Goblin"], "psi");
    const h = by(s, "p1"), gob = by(s, "m1");
    by(s, "p2").hp -= 20;
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-bulwark-force");
    const hooks = fighter["Psi Warrior"];
    expect(hooks?.toHit?.(ctx, s, h, gob, h, opt(gob, "Scimitar"))).toBe(-2);
    expect(hooks?.toHit?.(ctx, s, h, gob, by(s, "p2"), opt(gob, "Scimitar"))).toBe(-2);
    expect(hooks?.toHit?.(ctx, s, h, gob, by(s, "p3"), opt(gob, "Scimitar"))).toBe(0);
    expect(hooks?.saveMod?.(ctx, s, h, h, "dex", { dc: 13, against: [], label: "x", coverFrom: gob.pos })).toBe(2);
    expect(hooks?.saveMod?.(ctx, s, h, h, "dex", { dc: 13, against: [], label: "x" })).toBe(0);
    expect(h.uses["feat:Bulwark of Force"]).toBe(0);
  });
});

describe("Rune Knight", () => {
  // If this fails: Giant's Might (TCE p.45) no longer makes the knight Large with +1d6 once per turn on a weapon hit.
  it("Giant's Might: Large, advantage on Strength saves, +1d6 on one hit each turn", () => {
    const knight = hero("Fighter", "Rune Knight", 3, ["Greataxe"]);
    expect(featurePools(data, knight)["Giant's Might"]).toEqual({ max: 2, per: "long" });
    const { ctx, s } = arena([knight], ["Ogre"], "rk");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-giants-might");
    expect(h.size).toBe("large");
    expect(fighter["Rune Knight"]?.saveAdvantage?.(s, h, h, "str", { dc: 10, against: [], label: "x" })).toBe(true);
    resolveAttack(ctx, s, h, ogre, opt(h, "Greataxe"));
    expect(ogre.hp).toBe(59 - 15 - 6);
    resolveAttack(ctx, s, h, ogre, opt(h, "Greataxe"));
    expect(ogre.hp).toBe(59 - 15 - 6 - 15);
  });

  // If this fails: the Fire Rune (TCE p.45) lost its 2d6 fire, its restraining shackles or their 2d6 fire at the start of each turn.
  it("Fire Rune: +2d6 fire, restrained on a failed Strength save, 2d6 fire at the start of its turns", () => {
    const { ctx, s } = arena([hero("Fighter", "Rune Knight", 3, ["Greataxe"])], ["Ogre"], "rk");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), ogre = by(s, "m1");
    ogre.saves.str = -20;
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-rune-fire");
    resolveAttack(ctx, s, h, ogre, opt(h, "Greataxe"));
    expect(ogre.hp).toBe(59 - 15 - 12);
    expect(ogre.conditions.find((c) => c.name === "restrained")?.saveEnd).toEqual({ ability: "str", dc: 8 + 2 + 2 });
    expect(h.uses["feat:Fire Rune"]).toBe(0);
    subTurnStart(ctx, s, ogre);
    expect(ogre.hp).toBe(59 - 15 - 12 - 12);
  });

  // If this fails: Runic Shield (TCE p.45) no longer makes the attacker reroll the d20 against an ally and use the new roll.
  it("Runic Shield: the attacker rerolls against an ally within 60 ft and uses the new roll", () => {
    const knight = hero("Fighter", "Rune Knight", 7, ["Greataxe"]);
    const friend = ally(hero("Fighter", undefined, 7, ["Longsword", "Chain Mail"]), "pc2", "Friend");
    const { ctx, s } = arena([knight, friend], ["Ogre"], "rk");
    ctx.rng = fixed(15, [15, 2]);
    const h = by(s, "p1"), f = by(s, "p2"), ogre = by(s, "m1");
    f.pos = { x: 4, y: 4 };
    const hp = f.hp;
    giveTurn(s, "m1");
    const r = resolveAttack(ctx, s, ogre, f, opt(ogre, "Greatclub"));
    expect(r.hit).toBe(false);
    expect(r.roll).toBe(2);
    expect(f.hp).toBe(hp);
    expect(h.uses["feat:Runic Shield"]).toBe(2);
  });

  // If this fails: the Stone Rune (TCE p.45) no longer charms and incapacitates a creature ending its turn within 30 ft, with speed 0,
  // or the stupor no longer ends on a later save.
  it("Stone Rune: charmed, incapacitated and speed 0 until a later Wisdom save", () => {
    const { ctx, s } = arena([hero("Fighter", "Rune Knight", 3, ["Greataxe"])], ["Ogre"], "rk");
    const h = by(s, "p1"), ogre = by(s, "m1");
    expect(h.senses.darkvision).toBe(120);
    ogre.saves.wis = -20;
    giveTurn(s, "m1");
    subTurnEnd(ctx, s, ogre);
    expect(ogre.conditions.map((c) => c.name).sort()).toEqual(["charmed", "incapacitated"]);
    expect(ogre.speed).toBe(0);
    expect(h.uses["feat:Stone Rune"]).toBe(0);
    s.round += 1;
    ogre.saves.wis = 40;
    subTurnEnd(ctx, s, ogre);
    expect(ogre.conditions).toEqual([]);
    expect(ogre.speed).toBe(40);
  });

  // If this fails: the Hill Rune (TCE p.46) lost poison resistance or its bonus-action resistance to weapon damage.
  it("Hill Rune: resists poison, and on invoking resists bludgeoning, piercing and slashing", () => {
    const { ctx, s } = arena([hero("Fighter", "Rune Knight", 7, ["Greataxe"])], ["Ogre"], "rk");
    const h = by(s, "p1");
    expect(h.resist).toContain("poison");
    giveTurn(s, "p1");
    const hp = h.hp;
    useFeature(ctx, s, h, "sub-rune-hill");
    applyDamage(ctx, s, h, 10, "bludgeoning", { by: by(s, "m1") });
    expect(h.hp).toBe(hp - 5);
  });
});

describe("Purple Dragon Knight", () => {
  // If this fails: Rallying Cry (SCAG p.128) no longer heals up to three allies by the fighter level when Second Wind is used.
  it("Rallying Cry heals up to three hurt allies by the fighter level after Second Wind", () => {
    const party = [hero("Fighter", "Purple Dragon Knight", 3), ...["pc2", "pc3", "pc4", "pc5"].map((id, i) => ally(hero("Fighter", undefined, 3), id, `A${i}`))];
    const { ctx, s } = arena(party, ["Goblin"], "pdk");
    const h = by(s, "p1");
    const hurt = ["p2", "p3", "p4", "p5"].map((id) => by(s, id));
    hurt.forEach((a, i) => { a.hp = 10 + i; });
    h.hp -= 5;
    giveTurn(s, "p1");
    subTurnStart(ctx, s, h);
    expect(rowOf(ctx, s, h, "sub-rallying-cry")?.blocked).toBeDefined();
    useFeature(ctx, s, h, "second-wind");
    useFeature(ctx, s, h, "sub-rallying-cry");
    expect(hurt.map((a) => a.hp)).toEqual([13, 14, 15, 13]);
  });

  // If this fails: Inspiring Surge (SCAG p.128) no longer lets an ally attack with its reaction when Action Surge is used.
  it("Inspiring Surge: after Action Surge an ally makes a weapon attack with its reaction", () => {
    const knight = hero("Fighter", "Purple Dragon Knight", 10, ["Longsword"]);
    const friend = ally(hero("Fighter", undefined, 10, ["Longsword"]), "pc2", "Friend");
    const { ctx, s } = arena([knight, friend], ["Ogre"], "pdk");
    ctx.rng = fixed(15);
    const h = by(s, "p1"), f = by(s, "p2"), ogre = by(s, "m1");
    f.pos = { x: 5, y: 4 };
    giveTurn(s, "p1");
    expect(rowOf(ctx, s, h, "sub-inspiring-surge")?.blocked).toBeDefined();
    h.turn.action = false;
    useFeature(ctx, s, h, "action-surge");
    useFeature(ctx, s, h, "sub-inspiring-surge", { targetId: "p2" });
    expect(f.turn.reaction).toBe(false);
    expect(ogre.hp).toBe(59 - 13);
    expect(rowOf(ctx, s, h, "sub-inspiring-surge")?.blocked).toBeDefined();
  });
});
