import { describe, expect, it } from "vitest";
import { playAiTurn } from "../src/engine/ai.js";
import { type CombatState, addCondition, applyDamage, currentActor, endTurn, startCombat, syncBack } from "../src/engine/combat.js";
import { type Character, createCharacter, gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { featureLeft, featurePools, refreshFeatures } from "../src/engine/featureRules.js";
import { featureRows, featureTargets, useFeature } from "../src/engine/features.js";
import { createRng } from "../src/engine/rng.js";
import { castSpell, castableSpells } from "../src/engine/spellcast.js";
import { XP_FOR_LEVEL, abilityMod } from "../src/engine/tables.js";
import { beastOptions, formSpellBlock, shapeLimits } from "../src/engine/wildshape.js";
import { chooseSubclass, classSkillPool } from "../src/game/party.js";

const data = loadGameData("data");

function druid(level: number, circle?: string, companion = false): Character {
  const def = data.classes.require("Druid");
  const ch = createCharacter(data, {
    id: companion ? "comp" : "pc", name: companion ? "Bryn" : "Test", raceName: "Human", className: "Druid", backgroundName: "Soldier",
    abilities: { str: 10, dex: 12, con: 14, int: 10, wis: 16, cha: 8 }, classSkills: classSkillPool(def).slice(0, def.skillChoices.count),
    racialChoices: [], companion,
  });
  gainXp(data, ch, XP_FOR_LEVEL[level - 1] ?? 0);
  if (circle) chooseSubclass(data, ch, circle);
  ch.hp.current = ch.hp.max;
  ch.preparedSpells = ["Cure Wounds", "Thunderwave"];
  ch.knownSpells = ["Produce Flame", "Cure Wounds", "Thunderwave"];
  return ch;
}

function fight(party: Character[], foes: string[], seed = "ws", gap = 1): { ctx: { data: typeof data; rng: ReturnType<typeof createRng> }; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foes.map((_, i) => ({ x: 4 + gap, y: 3 + i * 2 })) },
  });
  return { ctx, s };
}

function giveTurn(s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
}

const names = (l: readonly { name: string }[]): string[] => l.map((x) => x.name);

describe("Wild Shape limits (PHB p.66 Beast Shapes, p.69 Circle Forms)", () => {
  // If this fails: the Wild Shape pool lost its 2 uses per short rest, or Archdruid no longer lifts the limit.
  it("gives two uses that a short rest restores; Archdruid is unlimited", () => {
    const ch = druid(2);
    expect(featurePools(data, ch)["Wild Shape"]).toEqual({ max: 2, per: "short" });
    ch.featureUses = { "Wild Shape": 2 };
    expect(featureLeft(data, ch, "Wild Shape")).toBe(0);
    refreshFeatures(data, ch, "short");
    expect(featureLeft(data, ch, "Wild Shape")).toBe(2);
    expect(featurePools(data, druid(20))["Wild Shape"]?.max).toBe(99);
    expect(featurePools(data, druid(1))["Wild Shape"]).toBeUndefined();
  });

  // If this fails: the max CR or the flying/swimming limits of the Beast Shapes table or Circle Forms changed.
  it("follows the Beast Shapes table and Circle Forms", () => {
    const at = (level: number, circle?: string) => { const { s } = fight([druid(level, circle)], ["Wolf"]); return shapeLimits(s.combatants[0]!); };
    expect(at(2)).toMatchObject({ maxCr: 0.25, noFly: true, noSwim: true });
    expect(at(4)).toMatchObject({ maxCr: 0.5, noFly: true, noSwim: false });
    expect(at(8)).toMatchObject({ maxCr: 1, noFly: false, noSwim: false });
    expect(at(2, "Circle of the Moon")).toMatchObject({ maxCr: 1, noFly: true, noSwim: true });
    expect(at(6, "Circle of the Moon").maxCr).toBe(2);
    expect(at(9, "Circle of the Moon").maxCr).toBe(3);
    expect(at(10, "Circle of the Moon").elementals).toBe(true);
  });

  // If this fails: the beast picker offers forms the table forbids, or swarms / summon blocks.
  it("offers only legal beasts", () => {
    const { ctx, s } = fight([druid(2)], ["Wolf"]);
    const all = names(beastOptions(ctx, s.combatants[0]!, true));
    expect(all).toContain("Wolf");
    expect(all).not.toContain("Crocodile"); // CR 1/2, and swims
    expect(all).not.toContain("Giant Bat"); // flies
    expect(all).not.toContain("Constrictor Snake"); // swims
    expect(all.some((n) => /^swarm of/i.test(n))).toBe(false);
    expect(all.some((n) => /player's handbook/i.test(n))).toBe(false);
    const moon = fight([druid(2, "Circle of the Moon")], ["Wolf"]);
    const m = names(beastOptions(moon.ctx, moon.s.combatants[0]!, true));
    expect(m).toContain("Brown Bear");
    expect(m).not.toContain("Giant Eagle");
    expect(m).not.toContain("Giant Toad");
    expect(beastOptions(moon.ctx, moon.s.combatants[0]!).length).toBeLessThanOrEqual(8);
  });
});

describe("transforming and reverting (PHB p.67)", () => {
  // If this fails: the form no longer swaps in the beast's statistics while keeping the druid's mind and proficiencies.
  it("takes the beast's body and keeps Int/Wis/Cha and proficiencies", () => {
    const ch = druid(2, "Circle of the Moon");
    const { ctx, s } = fight([ch], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    const normalWisSave = c.saves.wis;
    useFeature(ctx, s, c, "wild-shape", { beast: "Brown Bear" });
    expect(c.turn.bonus).toBe(false); // Combat Wild Shape: a bonus action
    expect(c.turn.action).toBe(true);
    expect(c.wildShape?.form).toBe("Brown Bear");
    expect(c.hp).toBe(34);
    expect(c.maxHp).toBe(34);
    expect(c.ac).toBe(11);
    expect(c.abilities).toEqual({ str: 19, dex: 10, con: 16, int: ch.abilities.int, wis: ch.abilities.wis, cha: ch.abilities.cha });
    expect(c.saves.wis).toBe(normalWisSave); // proficient Wisdom save kept
    expect(c.saves.str).toBe(abilityMod(19)); // no proficiency on either side
    expect(c.skills["perception"]).toBeGreaterThanOrEqual(3); // the bear's +3, or the druid's own if higher
    expect(c.attacks.map((a) => a.name)).toEqual(expect.arrayContaining(["Bite", "Claws"]));
    expect(c.speed).toBe(40);
    expect(c.uses["feat:Wild Shape"]).toBe(1);
    expect(featureRows(ctx, s, c).find((r) => r.id === "wild-shape")).toBeUndefined();
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "revert");
    expect(c.turn.bonus).toBe(false);
    expect(c.wildShape).toBeUndefined();
    expect(c.hp).toBe(ch.hp.max);
    expect(c.abilities.str).toBe(ch.abilities.str);
  });

  // If this fails: a druid outside the Circle of the Moon shifts with a bonus action instead of an action.
  it("costs an action for other druids", () => {
    const { ctx, s } = fight([druid(2, "Circle of the Land")], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    expect(() => useFeature(ctx, s, c, "wild-shape", { beast: "Brown Bear" })).toThrow(/CR/);
    useFeature(ctx, s, c, "wild-shape", { beast: "Wolf" });
    expect(c.turn.action).toBe(false);
    expect(c.turn.bonus).toBe(true);
  });

  // If this fails: the excess damage no longer carries over when the form drops to 0, or it knocks the druid out wrongly.
  it("carries excess damage to the normal form", () => {
    const ch = druid(4, "Circle of the Moon");
    const { ctx, s } = fight([ch], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "wild-shape", { beast: "Brown Bear" });
    c.hp = 1;
    applyDamage(ctx, s, c, 10, "slashing");
    expect(c.wildShape).toBeUndefined();
    expect(c.hp).toBe(ch.hp.max - 9);
    expect(c.conditions.some((x) => x.name === "unconscious")).toBe(false);
    // Excess that reaches 0 in normal form knocks the druid out.
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "wild-shape", { beast: "Brown Bear" });
    c.hp = 2;
    applyDamage(ctx, s, c, ch.hp.max + 2, "slashing");
    expect(c.hp).toBe(0);
    expect(c.dead).toBe(false);
    expect(c.conditions.some((x) => x.name === "unconscious")).toBe(true);
  });

  // If this fails: falling unconscious no longer ends the form.
  it("reverts on falling unconscious", () => {
    const { ctx, s } = fight([druid(2, "Circle of the Moon")], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "wild-shape", { beast: "Wolf" });
    addCondition(c, { name: "unconscious" });
    expect(c.wildShape).toBeUndefined();
  });

  // If this fails: a shaped druid can cast, or Beast Spells / Archdruid lost their exceptions.
  it("blocks spells in beast form except as Beast Spells allows", () => {
    const { ctx, s } = fight([druid(2, "Circle of the Moon")], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "wild-shape", { beast: "Wolf" });
    expect(() => castSpell(ctx, s, c, { spell: "Produce Flame", targetIds: [s.combatants[1]!.id] })).toThrow(/beast form/);
    expect(castableSpells(ctx, c).every((x) => !x.usable)).toBe(true);
    const thunder = data.spells.require("Thunderwave"); // V, S
    const cure = data.spells.require("Cure Wounds"); // V, S
    const barkskin = data.spells.require("Barkskin"); // V, S, M (a handful of oak bark)
    const revive = data.spells.require("Reincarnate"); // M worth 1,000 gp, consumed
    const at = (level: number) => { const f = fight([druid(level, "Circle of the Moon")], ["Wolf"], "ws", 6); const d = f.s.combatants[0]!; giveTurn(f.s, d.id); useFeature(f.ctx, f.s, d, "wild-shape", { beast: "Wolf" }); return d; };
    const d18 = at(18);
    expect(formSpellBlock(d18, thunder)).toBeUndefined();
    expect(formSpellBlock(d18, cure)).toBeUndefined();
    expect(formSpellBlock(d18, barkskin)).toMatch(/material/);
    const d20 = at(20);
    expect(formSpellBlock(d20, barkskin)).toBeUndefined();
    expect(formSpellBlock(d20, revive)).toMatch(/material/);
  });

  // If this fails: Combat Wild Shape's slot healing or Primal Strike's magical attacks are gone.
  it("Moon druids heal the form with slots and strike as magic from 6th level", () => {
    const { ctx, s } = fight([druid(6, "Circle of the Moon")], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "wild-shape", { beast: "Brown Bear" });
    expect(c.attacks.every((a) => a.kind === "multiattack" || a.magical)).toBe(true);
    c.hp = 5;
    c.turn.bonus = true;
    const slots = c.slots[1];
    useFeature(ctx, s, c, "moon-heal-2");
    expect(c.slots[1]).toBe((slots ?? 0) - 1);
    expect(c.hp).toBeGreaterThanOrEqual(7);
    expect(c.hp).toBeLessThanOrEqual(21);
  });

  // If this fails: Elemental Wild Shape no longer spends two uses for a CR 5 elemental.
  it("Elemental Wild Shape spends two uses", () => {
    const { ctx, s } = fight([druid(10, "Circle of the Moon")], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    expect(names(beastOptions(ctx, c, true))).toContain("Earth Elemental");
    useFeature(ctx, s, c, "wild-shape", { beast: "Earth Elemental" });
    expect(c.uses["feat:Wild Shape"]).toBe(0);
    expect(c.hp).toBe(data.monsters.require("Earth Elemental").hp.average);
  });

  // If this fails: the druid leaves a fight still in beast form, or spent uses are not written back.
  it("ends the battle in normal form and records uses", () => {
    const ch = druid(2, "Circle of the Moon");
    const { ctx, s } = fight([ch], ["Wolf"], "ws", 6);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    c.hp -= 3;
    useFeature(ctx, s, c, "wild-shape", { beast: "Wolf" });
    c.hp = 4;
    syncBack(data, s, [ch]);
    expect(ch.hp.current).toBe(ch.hp.max - 3);
    expect(ch.featureUses?.["Wild Shape"]).toBe(1);
  });
});

describe("circles that spend Wild Shape (TCE)", () => {
  // If this fails: Symbiotic Entity's temporary hit points or extra melee damage changed.
  it("Symbiotic Entity grants 4 temp HP per level and adds a d6 to melee weapon hits", () => {
    const ch = druid(3, "Circle of Spores");
    const { ctx, s } = fight([ch], ["Wolf"], "spores", 1);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "symbiotic-entity");
    expect(c.temp).toBe(12);
    expect(c.turn.action).toBe(false);
    expect(c.effects.some((e) => /^symbiotic:(necrotic|poison)$/.test(e))).toBe(true);
    applyDamage(ctx, s, c, 12, "piercing");
    expect(c.effects.some((e) => e.startsWith("symbiotic:"))).toBe(false);
  });

  // If this fails: Starry Form's Archer no longer shoots on activation and as a bonus action.
  it("Starry Form: the Archer shoots a luminous arrow", () => {
    const ch = druid(2, "Circle of Stars");
    const { ctx, s } = fight([ch], ["Ogre"], "stars", 3);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "starry-archer");
    expect(c.light?.lit).toBe(true);
    const row = featureRows(ctx, s, c).find((r) => r.id === "starry-arrow");
    expect(row?.cost).toBe("free");
    const ogre = s.combatants[1]!;
    expect(featureTargets(s, c, "starry-arrow").map((t) => t.id)).toContain(ogre.id);
    useFeature(ctx, s, c, "starry-arrow", { targetId: ogre.id });
    expect(featureRows(ctx, s, c).find((r) => r.id === "starry-arrow")?.blocked).toMatch(/bonus/);
    useFeature(ctx, s, c, "starry-dismiss");
    expect(c.effects.some((e) => e.startsWith("starry:"))).toBe(false);
  });
});

describe("companion druids", () => {
  // If this fails: a Moon druid companion no longer shifts when foes close in, or fights badly in beast form.
  it("a Moon companion takes its best form when foes are near and fights in it", () => {
    const ch = druid(4, "Circle of the Moon", true);
    const { ctx, s } = fight([ch], ["Ogre"], "moon-ai", 4);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    playAiTurn(ctx, s);
    expect(c.wildShape).toBeDefined();
    expect(c.uses["feat:Wild Shape"]).toBe(1);
    expect(s.log.some((l) => /attacks Ogre with (Bite|Claws)/.test(l.text)) || c.pos.x !== 4).toBe(true);
    for (let i = 0; i < 40 && !s.over; i++) { endTurn(ctx, s); playAiTurn(ctx, s); }
    expect(s.over).not.toBeNull();
  });

  // If this fails: a Land druid companion with slots throws away its spells to become a beast.
  it("a Land companion with spell slots keeps casting", () => {
    const ch = druid(4, "Circle of the Land", true);
    const { ctx, s } = fight([ch], ["Ogre"], "land-ai", 4);
    const c = s.combatants[0]!;
    giveTurn(s, c.id);
    playAiTurn(ctx, s);
    expect(c.wildShape).toBeUndefined();
  });
});
