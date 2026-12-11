import { describe, expect, it } from "vitest";
import { castingClass, gainXp, maxSlots, spellSaveDc } from "../src/engine/character.js";
import { featurePools } from "../src/engine/featureRules.js";
import { autoSpells } from "../src/engine/loadout.js";
import { createRng } from "../src/engine/rng.js";
import { subclassSpells, subInfo } from "../src/engine/subclass/index.js";
import { characterCombatant, data, hero } from "./subclass-helpers.js";

describe("subclass core", () => {
  // If this fails: a subclass's always-prepared spells (domain, oath, circle...) no longer reach the fight.
  it("grants a domain's spells at the right cleric levels", () => {
    const life = hero("Cleric", "Life Domain", 3);
    const names = subclassSpells(data, life);
    expect(names).toEqual(expect.arrayContaining(["Bless", "Cure Wounds", "Lesser Restoration", "Spiritual Weapon"]));
    expect(names).not.toContain("Beacon of Hope");
    const c = characterCombatant(data, life, "p1", { x: 0, y: 0 });
    expect(c.spells).toEqual(expect.arrayContaining(["Bless", "Spiritual Weapon"]));
    expect(c.sub?.name).toBe("Life Domain");
    expect(c.sub?.features).toContain("Disciple of Life");
  });

  // If this fails: a warlock's expanded spell list became always-known, which the book does not grant.
  it("does not grant a warlock's expanded list", () => {
    expect(subclassSpells(data, hero("Warlock", "The Fiend", 5))).toEqual([]);
  });

  // If this fails: subclass features a character has not reached show up early.
  it("lists only the subclass features the character has reached", () => {
    const ch = hero("Fighter", "Champion", 3);
    expect(subInfo(data, ch)?.features).toContain("Improved Critical");
    expect(subInfo(data, ch)?.features).not.toContain("Remarkable Athlete");
  });

  // If this fails: an Eldritch Knight or Arcane Trickster lost the third-caster table (PHB p.75, p.98).
  it("gives Eldritch Knights and Arcane Tricksters Intelligence spellcasting from 3rd level", () => {
    const ek = hero("Fighter", "Eldritch Knight", 7);
    expect(castingClass(data, ek).spellcasting?.kind).toBe("third");
    expect(maxSlots(data, ek).slice(0, 3)).toEqual([4, 2, 0]);
    expect(spellSaveDc(data, ek)).toBe(8 + 3 + 2);
    autoSpells(data, createRng("ek"), ek);
    const leveled = ek.knownSpells.map((n) => data.spells.require(n)).filter((s) => s.level > 0);
    const cantrips = ek.knownSpells.map((n) => data.spells.require(n)).filter((s) => s.level === 0);
    expect(leveled).toHaveLength(5);
    expect(cantrips).toHaveLength(2);
    expect(leveled.filter((s) => !["abjuration", "evocation"].includes(s.school.toLowerCase())).length).toBeLessThanOrEqual(1);
    const at = hero("Rogue", "Arcane Trickster", 3);
    autoSpells(data, createRng("at"), at);
    expect(at.knownSpells).toContain("Mage Hand");
    expect(maxSlots(data, at)[0]).toBe(2);
    const c = characterCombatant(data, at, "p1", { x: 0, y: 0 });
    expect(c.slots[0]).toBe(2);
    expect(c.spellDc).toBe(8 + 2 + 2);
    expect(castingClass(data, hero("Fighter", "Champion", 7)).spellcasting).toBeUndefined();
  });

  // If this fails: Draconic Resilience (PHB p.102) stopped adding 1 hit point per sorcerer level.
  it("adds a hit point per level with Draconic Resilience", () => {
    const plain = hero("Sorcerer", "Wild Magic", 1);
    const dragon = hero("Sorcerer", "Draconic Bloodline", 1);
    expect(dragon.hp.max).toBe(plain.hp.max + 1);
    gainXp(data, plain, 2700); gainXp(data, dragon, 2700);
    expect(dragon.hp.max).toBe(plain.hp.max + 4);
  });

  // If this fails: an oath paladin has no Channel Divinity to spend (PHB p.85).
  it("gives an oath paladin one Channel Divinity per short rest", () => {
    expect(featurePools(data, hero("Paladin", "Oath of Devotion", 3))["Channel Divinity"]).toEqual({ max: 1, per: "short" });
    expect(featurePools(data, hero("Paladin", undefined, 2))["Channel Divinity"]).toBeUndefined();
  });
});
