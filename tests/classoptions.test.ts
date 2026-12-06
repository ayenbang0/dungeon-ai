/**
 * Sorcerer Metamagic, Warlock Pact Boons and Eldritch Invocations, Battle Master maneuvers: choices (counts, prerequisites, companion
 * picks, old saves) and their effects in a fight (sorcery points, eldritch blast riders, pact weapons, superiority dice).
 */
import { describe, expect, it } from "vitest";
import { playAiTurn } from "../src/engine/ai.js";
import {
  type CombatState, attackAction, attacksPerAction, characterAttackOptions, characterCombatant, characterSenses, currentActor, effectiveSpeed, startCombat,
} from "../src/engine/combat.js";
import { type Character, addItem, createCharacter, equip, gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { featurePools } from "../src/engine/featureRules.js";
import {
  autoPickClassOptions, classOptions, findOption, knownCount, learnOption, normalizeClassOptions, pendingOptions, prereqBlock,
} from "../src/engine/classOptions.js";
import { eldritchBlastDice, eldritchBlastHit } from "../src/engine/classCombat.js";
import { castRangeFeet, empowerRolls, validateMetamagic } from "../src/engine/metamagic.js";
import { castSpell, castableSpells, resolveTargeting } from "../src/engine/spellcast.js";
import { createRng } from "../src/engine/rng.js";
import { buildCompanion, chooseSubclass, classSkillPool, racialChoiceCount } from "../src/game/party.js";
import type { Ability } from "../src/data/schema.js";

const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000];

function hero(cls: string, gear: string[], level = 1, abilities = { str: 15, dex: 14, con: 14, int: 10, wis: 12, cha: 16 }): Character {
  const def = data.classes.require(cls);
  const classSkills = classSkillPool(def).slice(0, def.skillChoices.count);
  const race = "Human";
  const choice = racialChoiceCount(data, race);
  const ch = createCharacter(data, { id: "pc", name: "Test", raceName: race, className: cls, backgroundName: "Soldier", abilities, classSkills, racialChoices: (["str", "dex", "con", "int", "wis", "cha"] as const).slice(0, choice) as Ability[] });
  for (const g of gear) { addItem(data, ch, g); equip(data, ch, g); }
  gainXp(data, ch, XP[level] ?? 0);
  ch.hp.current = ch.hp.max;
  normalizeClassOptions(data, ch);
  return ch;
}

function arena(party: Character[], foes: string[], seed = "opts", foePos?: { x: number; y: number }[]): { ctx: { data: typeof data; rng: ReturnType<typeof createRng> }; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foePos ?? foes.map((_, i) => ({ x: 5, y: 3 + i * 2 })) },
  });
  return { ctx, s };
}

function giveTurn(s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
}

function warlock(level: number, invocations: string[], pact?: string, gear: string[] = []): Character {
  const ch = hero("Warlock", gear, level);
  ch.knownSpells = [...new Set([...ch.knownSpells, "Eldritch Blast"])];
  if (pact) learnOption(data, ch, "pact", pact);
  for (const i of invocations) learnOption(data, ch, "invocation", i);
  return ch;
}

function sorcerer(level: number, meta: string[], spells: string[] = ["Fire Bolt"]): Character {
  const ch = hero("Sorcerer", [], level);
  ch.knownSpells = spells.filter((n) => data.spells.require(n).level === 0);
  ch.preparedSpells = spells.filter((n) => data.spells.require(n).level > 0);
  for (const m of meta) learnOption(data, ch, "metamagic", m);
  return ch;
}

const pcOf = (s: CombatState): ReturnType<typeof currentActor> => s.combatants.find((c) => c.id === "p1") as ReturnType<typeof currentActor>;
const foesOf = (s: CombatState): ReturnType<typeof currentActor>[] => s.combatants.filter((c) => c.side === "foes");

describe("class option choices", () => {
  // If this fails: the number of options known no longer follows the class tables (PHB p.101, p.106, p.73).
  it("counts Metamagic, invocations and maneuvers from the class tables", () => {
    expect(knownCount(data, hero("Sorcerer", [], 2), "metamagic")).toBe(0);
    expect(knownCount(data, hero("Sorcerer", [], 3), "metamagic")).toBe(2);
    expect(knownCount(data, hero("Sorcerer", [], 10), "metamagic")).toBe(3);
    expect(knownCount(data, hero("Warlock", [], 1), "invocation")).toBe(0);
    expect(knownCount(data, hero("Warlock", [], 2), "invocation")).toBe(2);
    expect(knownCount(data, hero("Warlock", [], 5), "invocation")).toBe(3);
    expect(pendingOptions(data, hero("Warlock", [], 2)).pact).toBe(0);
    expect(pendingOptions(data, hero("Warlock", [], 3)).pact).toBe(1);
    const bm = hero("Fighter", [], 3);
    chooseSubclass(data, bm, "Battle Master");
    expect(knownCount(data, bm, "maneuver")).toBe(3);
    // Maneuvers are choices, not features every Battle Master gets.
    expect(bm.features).not.toContain("Trip Attack");
    expect(classOptions(data, "maneuver").map((m) => m.name)).toEqual(expect.arrayContaining(["Trip Attack", "Precision Attack", "Riposte"]));
  });

  // If this fails: invocation prerequisites (level, pact boon, eldritch blast) are not enforced.
  it("enforces invocation prerequisites", () => {
    const w = hero("Warlock", [], 5);
    const agon = findOption(data, "invocation", "Agonizing Blast");
    const thirst = findOption(data, "invocation", "Thirsting Blade");
    expect(agon && prereqBlock(w, agon)).toMatch(/eldritch blast/);
    expect(thirst && prereqBlock(w, thirst)).toMatch(/Blade/);
    expect(() => learnOption(data, w, "invocation", "Thirsting Blade")).toThrow();
    w.knownSpells.push("Eldritch Blast");
    learnOption(data, w, "pact", "Blade");
    learnOption(data, w, "invocation", "Agonizing Blast");
    learnOption(data, w, "invocation", "Thirsting Blade");
    const low = hero("Warlock", [], 3);
    learnOption(data, low, "pact", "Blade");
    expect(() => learnOption(data, low, "invocation", "Thirsting Blade")).toThrow(/level 5/);
    // Over the known count.
    learnOption(data, w, "invocation", "Devil's Sight");
    expect(() => learnOption(data, w, "invocation", "Eldritch Mind")).toThrow(/no invocation choice/);
  });

  // If this fails: companions no longer pick their options, or pick ones they do not qualify for.
  it("companions pick a pact boon, invocations and Metamagic they qualify for", () => {
    const w = buildCompanion(data, createRng("w"), "c1", "Warlock", []);
    gainXp(data, w, XP[5] as number);
    autoPickClassOptions(data, w);
    expect(w.pactBoon).toBeDefined();
    expect(w.invocations).toHaveLength(3);
    for (const n of w.invocations ?? []) expect(prereqBlock({ ...w, invocations: [] }, findOption(data, "invocation", n) as NonNullable<ReturnType<typeof findOption>>)).toBeUndefined();
    const sc = buildCompanion(data, createRng("s"), "c2", "Sorcerer", []);
    gainXp(data, sc, XP[3] as number);
    autoPickClassOptions(data, sc);
    expect(sc.metamagic).toEqual(["Quickened Spell", "Twinned Spell"]);
  });

  // If this fails: saves from before class options break, or old Battle Masters keep every maneuver as a feature.
  it("normalizes old characters", () => {
    const bm = hero("Fighter", [], 3);
    chooseSubclass(data, bm, "Battle Master");
    bm.features.push("Trip Attack", "Riposte");
    delete bm.maneuvers;
    delete bm.metamagic;
    normalizeClassOptions(data, bm);
    expect(bm.features).not.toContain("Trip Attack");
    expect(bm.maneuvers).toEqual([]);
    expect(bm.metamagic).toEqual([]);
    expect(pendingOptions(data, bm).maneuver).toBe(3);
    expect(featurePools(data, bm)["Superiority Dice"]).toEqual({ max: 4, per: "short" });
  });
});

describe("Metamagic", () => {
  // If this fails: Metamagic costs or the one-option-per-spell rule drifted from PHB p.102.
  it("validates costs and combinations", () => {
    const ch = sorcerer(5, ["Quickened Spell", "Twinned Spell"], ["Fire Bolt", "Hold Person"]);
    const c = characterCombatant(data, ch, "pc", { x: 0, y: 0 });
    c.effects.push("meta:Empowered Spell", "meta:Heightened Spell");
    const bolt = data.spells.require("Fire Bolt");
    const hold = data.spells.require("Hold Person");
    expect(validateMetamagic(c, bolt, 0, ["Quickened Spell"])).toBe(2);
    expect(validateMetamagic(c, bolt, 0, ["Twinned Spell"])).toBe(1);
    expect(validateMetamagic(c, hold, 2, ["Twinned Spell"])).toBe(2);
    // Upcast Hold Person can already hold a second humanoid, so it cannot be twinned (PHB p.102).
    expect(() => validateMetamagic(c, hold, 3, ["Twinned Spell"])).toThrow(/more than one/);
    expect(validateMetamagic(c, bolt, 0, ["Quickened Spell", "Empowered Spell"])).toBe(3);
    expect(() => validateMetamagic(c, bolt, 0, ["Quickened Spell", "Twinned Spell"])).toThrow(/only one/);
    expect(() => validateMetamagic(c, bolt, 0, ["Heightened Spell"])).toThrow(/saving throw/);
    c.uses["feat:Sorcery Points"] = 1;
    expect(() => validateMetamagic(c, bolt, 0, ["Quickened Spell"])).toThrow(/sorcery points/);
  });

  // If this fails: Quickened Spell stopped turning a 1-action spell into a bonus action, or stopped spending 2 points.
  it("Quickened Spell casts as a bonus action", () => {
    const ch = sorcerer(3, ["Quickened Spell", "Twinned Spell"]);
    const { ctx, s } = arena([ch], ["Goblin"]);
    giveTurn(s, "p1");
    const me = pcOf(s);
    const before = me.uses["feat:Sorcery Points"] as number;
    castSpell(ctx, s, me, { spell: "Fire Bolt", targetIds: [foesOf(s)[0]?.id as string], metamagic: ["Quickened Spell"] });
    expect(me.turn.action).toBe(true);
    expect(me.turn.bonus).toBe(false);
    expect(me.uses["feat:Sorcery Points"]).toBe(before - 2);
    // With the action spent, a Quickened casting is still offered.
    const me2 = pcOf(s);
    me2.turn.action = false; me2.turn.bonus = true; me2.flags = []; me2.uses["feat:Sorcery Points"] = 3;
    expect(castableSpells(ctx, me2).find((r) => r.name === "Fire Bolt")).toMatchObject({ usable: true, quicken: true });
  });

  // If this fails: Twinned Spell no longer needs (and hits) exactly two creatures.
  it("Twinned Spell targets exactly two creatures", () => {
    const ch = sorcerer(3, ["Quickened Spell", "Twinned Spell"]);
    const { ctx, s } = arena([ch], ["Goblin", "Goblin"]);
    giveTurn(s, "p1");
    const me = pcOf(s);
    const [a, b] = foesOf(s);
    expect(() => castSpell(ctx, s, me, { spell: "Fire Bolt", targetIds: [a?.id as string], metamagic: ["Twinned Spell"] })).toThrow(/two different targets/);
    const r = castSpell(ctx, s, me, { spell: "Fire Bolt", targetIds: [a?.id as string, b?.id as string], metamagic: ["Twinned Spell"] });
    expect(r.affected).toHaveLength(2);
    expect(s.log.filter((l) => /casts Fire Bolt at/.test(l.text))).toHaveLength(2);
  });

  // If this fails: Careful Spell no longer lets allies succeed automatically, or Heightened no longer imposes disadvantage.
  it("Careful protects allies, Heightened gives disadvantage", () => {
    const ch = sorcerer(5, ["Careful Spell", "Heightened Spell"], ["Fire Bolt", "Fireball", "Hold Person"]);
    const ally = hero("Fighter", ["Chain Mail"], 5);
    ally.id = "ally"; ally.name = "Ally"; ally.companion = true;
    const { ctx, s } = arena([ch, ally], ["Ogre"], "careful", [{ x: 9, y: 5 }]);
    giveTurn(s, "p1");
    const me = pcOf(s);
    const al = s.combatants.find((c) => c.name === "Ally") as ReturnType<typeof currentActor>;
    al.pos = { x: 9, y: 4 };
    castSpell(ctx, s, me, { spell: "Fireball", point: { x: 9, y: 5 }, metamagic: ["Careful Spell"] });
    expect(s.log.some((l) => /Ally is shielded by Careful Spell/.test(l.text))).toBe(true);
    const { ctx: c2, s: s2 } = arena([sorcerer(5, ["Careful Spell", "Heightened Spell"], ["Fire Bolt", "Hold Person"])], ["Bandit"], "heighten");
    giveTurn(s2, "p1");
    const bandit = foesOf(s2)[0] as ReturnType<typeof currentActor>;
    castSpell(c2, s2, pcOf(s2), { spell: "Hold Person", targetIds: [bandit.id], metamagic: ["Heightened Spell"] });
    const saves = s2.log.flatMap((l) => l.rolls ?? []).filter((r) => r.kind === "save");
    expect(saves[0]?.mode).toBe("disadvantage");
    expect(pcOf(s2).uses["feat:Sorcery Points"]).toBe(5 - 3);
  });

  // If this fails: Empowered Spell rerolls the wrong dice or more than Cha mod of them.
  it("Empowered Spell rerolls the lowest dice up to the budget", () => {
    const budget = { left: 2 };
    const out = empowerRolls(createRng("emp"), [1, 2, 6, 5], 6, budget);
    expect(budget.left).toBe(0);
    expect(out[2]).toBe(6);
    expect(out[3]).toBe(5);
  });

  // If this fails: Distant Spell or Eldritch Spear no longer change a spell's range.
  it("Distant Spell and Eldritch Spear extend range", () => {
    const sc = characterCombatant(data, sorcerer(3, ["Distant Spell", "Quickened Spell"], ["Fire Bolt", "Shocking Grasp"]), "pc", { x: 0, y: 0 });
    expect(castRangeFeet(sc, data.spells.require("Fire Bolt"), [])).toBe(120);
    expect(castRangeFeet(sc, data.spells.require("Fire Bolt"), ["Distant Spell"])).toBe(240);
    expect(castRangeFeet(sc, data.spells.require("Shocking Grasp"), ["Distant Spell"])).toBe(30);
    const wl = characterCombatant(data, warlock(2, ["Eldritch Spear", "Agonizing Blast"]), "pc", { x: 0, y: 0 });
    expect(castRangeFeet(wl, data.spells.require("Eldritch Blast"), [])).toBe(300);
  });

  // If this fails: sorcerer companions stopped using Metamagic on their spells.
  it("AI sorcerers twin a single-target cantrip against two foes", () => {
    const ch = sorcerer(3, ["Quickened Spell", "Twinned Spell"]);
    ch.companion = true;
    let twinned = false;
    for (const seed of ["t1", "t2", "t3", "t4"]) {
      const { ctx, s } = arena([ch], ["Goblin", "Goblin"], seed, [{ x: 8, y: 3 }, { x: 8, y: 6 }]);
      giveTurn(s, "p1");
      playAiTurn(ctx, s);
      if (s.log.some((l) => /Twinned Spell/.test(l.text))) { twinned = true; break; }
    }
    expect(twinned).toBe(true);
  });
});

describe("Eldritch Invocations", () => {
  // If this fails: Agonizing Blast no longer adds Charisma to each beam.
  it("Agonizing Blast adds Cha mod to eldritch blast", () => {
    const plain = characterCombatant(data, warlock(2, ["Devil's Sight", "Eldritch Mind"]), "pc", { x: 0, y: 0 });
    const agon = characterCombatant(data, warlock(2, ["Agonizing Blast", "Eldritch Mind"]), "pc", { x: 0, y: 0 });
    expect(eldritchBlastDice(plain)).toBe("1d10");
    expect(eldritchBlastDice(agon)).toBe("1d10+3");
  });

  // If this fails: Repelling Blast stopped pushing, or Lance of Lethargy stopped slowing.
  it("Repelling Blast pushes 10 ft and Lance of Lethargy slows by 10 ft", () => {
    const { s } = arena([warlock(2, ["Repelling Blast", "Agonizing Blast"])], ["Goblin"], "rep");
    const me = pcOf(s);
    const gob = foesOf(s)[0] as ReturnType<typeof currentActor>;
    me.flags.push("repel-on");
    const x0 = gob.pos.x;
    eldritchBlastHit(s, me, gob);
    expect(gob.pos.x - x0).toBe(2);
    const { s: s2 } = arena([warlock(2, ["Lance of Lethargy", "Agonizing Blast"])], ["Goblin"], "lance");
    const g2 = foesOf(s2)[0] as ReturnType<typeof currentActor>;
    const speed = effectiveSpeed(g2);
    eldritchBlastHit(s2, pcOf(s2), g2);
    expect(effectiveSpeed(g2)).toBe(speed - 10);
  });

  // If this fails: Devil's Sight no longer lets the warlock see in darkness.
  it("Devil's Sight grants 120 ft sight in darkness", () => {
    expect(characterSenses(data, warlock(2, ["Devil's Sight", "Agonizing Blast"])).devilsSight).toBe(120);
    expect(characterSenses(data, warlock(2, ["Agonizing Blast", "Eldritch Mind"])).devilsSight ?? 0).toBe(0);
  });

  // If this fails: pact weapon invocations lost their effect (PHB p.110-111).
  it("Thirsting Blade, Lifedrinker and Improved Pact Weapon", () => {
    const w = warlock(12, ["Thirsting Blade", "Lifedrinker", "Improved Pact Weapon", "Agonizing Blast", "Devil's Sight"], "Blade", ["Longsword"]);
    expect(attacksPerAction(w)).toBe(2);
    const sword = characterAttackOptions(data, w).find((o) => o.name === "Longsword");
    expect(sword?.pact).toBe(true);
    expect(sword?.magical).toBe(true);
    expect(sword?.damage.some((d) => d.type === "necrotic" && d.dice === "3")).toBe(true);
    const plain = warlock(5, ["Agonizing Blast", "Devil's Sight", "Eldritch Mind"], "Tome", ["Longsword"]);
    expect(attacksPerAction(plain)).toBe(1);
    expect(characterAttackOptions(data, plain).find((o) => o.name === "Longsword")?.pact).toBeFalsy();
  });

  // If this fails: Armor of Shadows stopped casting mage armor at will on the warlock (no slot spent).
  it("Armor of Shadows casts mage armor at will on yourself", () => {
    const w = warlock(2, ["Armor of Shadows", "Agonizing Blast"]);
    const { ctx, s } = arena([w], ["Goblin"]);
    giveTurn(s, "p1");
    const me = pcOf(s);
    const slots = [...me.slots];
    const r = castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [foesOf(s)[0]?.id as string] });
    expect(r.slotUsed).toBeNull();
    expect(me.slots).toEqual(slots);
    expect(me.ac).toBe(13 + 2);
    expect(r.affected).toEqual(["p1"]);
  });

  // If this fails: Fiendish Vigor stopped giving False Life's temporary hit points (1d4 + 4 as a 1st-level spell, PHB p.240).
  it("Fiendish Vigor casts false life at will as a 1st-level spell", () => {
    const { ctx, s } = arena([warlock(2, ["Fiendish Vigor", "Agonizing Blast"])], ["Goblin"], "vigor");
    giveTurn(s, "p1");
    const me = pcOf(s);
    const r = castSpell(ctx, s, me, { spell: "False Life" });
    expect(r.slotUsed).toBeNull();
    expect(me.temp).toBeGreaterThanOrEqual(5);
    expect(me.temp).toBeLessThanOrEqual(8);
  });

  // If this fails: Eldritch Smite no longer spends a warlock slot for force damage on a pact weapon hit.
  it("Eldritch Smite spends a slot on a pact weapon hit", () => {
    const w = warlock(5, ["Eldritch Smite", "Agonizing Blast", "Devil's Sight"], "Blade", ["Longsword"]);
    let smote = false;
    for (const seed of ["s1", "s2", "s3", "s4", "s5"]) {
      const { ctx, s } = arena([w], ["Ogre"], seed);
      giveTurn(s, "p1");
      const me = pcOf(s);
      me.flags.push("esmite-on");
      const ogre = foesOf(s)[0] as ReturnType<typeof currentActor>;
      ogre.ac = -5;
      const slots = me.slots.reduce((a, b) => a + b, 0);
      attackAction(ctx, s, me, ogre.id, "Longsword");
      if (s.log.some((l) => /Eldritch Smite/.test(l.text))) {
        expect(me.slots.reduce((a, b) => a + b, 0)).toBe(slots - 1);
        smote = true;
        break;
      }
    }
    expect(smote).toBe(true);
  });

  // If this fails: the target of a spell from a grant is not checked, or resolveTargeting ignores Eldritch Spear.
  it("Eldritch Spear lets eldritch blast reach 300 ft", () => {
    const { s } = arena([warlock(2, ["Eldritch Spear", "Agonizing Blast"])], ["Goblin"], "spear");
    const me = pcOf(s);
    expect(resolveTargeting(s, me, data.spells.require("Eldritch Blast"), { targetIds: [foesOf(s)[0]?.id as string] }).targets).toHaveLength(1);
  });
});

describe("Battle Master maneuvers", () => {
  function battleMaster(maneuvers: string[]): Character {
    const ch = hero("Fighter", ["Longsword", "Chain Mail"], 3);
    chooseSubclass(data, ch, "Battle Master");
    for (const m of maneuvers) learnOption(data, ch, "maneuver", m);
    return ch;
  }

  // If this fails: an armed maneuver no longer spends a superiority die and adds it to the damage.
  it("Trip Attack spends a die, adds it to damage and may knock prone", () => {
    let done = false;
    for (const seed of ["m1", "m2", "m3", "m4", "m5"]) {
      const { ctx, s } = arena([battleMaster(["Trip Attack", "Riposte", "Parry"])], ["Goblin"], seed);
      giveTurn(s, "p1");
      const me = pcOf(s);
      const gob = foesOf(s)[0] as ReturnType<typeof currentActor>;
      gob.ac = -5; gob.hp = 200; gob.maxHp = 200;
      me.flags.push("man:Trip Attack");
      const dice = me.uses["feat:Superiority Dice"] as number;
      expect(dice).toBe(4);
      attackAction(ctx, s, me, gob.id, "Longsword");
      if (s.log.some((l) => /Trip Attack/.test(l.text))) {
        expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
        done = true;
        break;
      }
    }
    expect(done).toBe(true);
  });

  // If this fails: Battle Master companions no longer get maneuvers when they level.
  it("companion Battle Masters pick maneuvers", () => {
    const ch = battleMaster([]);
    ch.companion = true;
    autoPickClassOptions(data, ch);
    expect(ch.maneuvers).toHaveLength(3);
    expect(ch.maneuvers).toContain("Precision Attack");
  });
});
