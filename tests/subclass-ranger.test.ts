import { describe, expect, it } from "vitest";
import { type AttackOption, type Combatant, type CombatState, resolveAttack, rollSave } from "../src/engine/combat.js";
import { featureRows, featureTargets, useFeature } from "../src/engine/features.js";
import { playAiTurn } from "../src/engine/ai.js";
import { castSpell } from "../src/engine/spellcast.js";
import { subToHit, subTurnEnd, subTurnStart } from "../src/engine/subclass/index.js";
import { chooseHunterOption, hunterChoice, ranger } from "../src/engine/subclass/ranger.js";
import { arena, characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

/** Flat, bright ground so sight, cover and terrain do not get in the way. */
function openGround(s: CombatState): void { s.env.ambient = "bright"; s.env.weather = "clear"; s.env.cells = s.env.cells.map(() => "floor"); s.env.revision += 1; }
const who = (s: CombatState, id: string): Combatant => s.combatants.find((c) => c.id === id) as Combatant;
const weapon = (c: Combatant, name: string): AttackOption => c.attacks.find((o) => o.name === name) as AttackOption;
/** Every logged dice roll whose label starts with `label`. */
const rolls = (s: CombatState, label: string) => s.log.flatMap((e) => e.rolls ?? []).filter((r) => r.label.startsWith(label));
/** Attack rolls `by` made against `at`. */
const swings = (s: CombatState, by: Combatant, at?: Combatant) => rolls(s, `${by.name} → ${at ? at.name : ""}`);
const said = (s: CombatState, text: string): boolean => s.log.some((e) => e.text.includes(text));
/** Makes this the Gloom Stalker's first turn of the fight, undoing a first turn the fight may already have started for it. */
function firstTurn(ctx: Parameters<typeof subTurnStart>[0], s: CombatState, h: Combatant): void {
  if (h.flags.includes("dread-speed")) subTurnEnd(ctx, s, h);
  giveTurn(s, h.id);
  h.flags = h.flags.filter((f) => !f.startsWith("turn:") && f !== "dread-ambusher-done");
  subTurnStart(ctx, s, h);
}

describe("Ranger subclasses", () => {
  // ================================================================ Hunter
  // If this fails: the Hunter's stored choices (PHB p.93) or their defaults changed; companions rely on the defaults.
  it("gives a Hunter default choices and lets the player change them", () => {
    const sword = hero("Ranger", "Hunter", 11, ["Longsword"]);
    expect(hunterChoice(data, sword, "Hunter's Prey")).toBe("Colossus Slayer");
    expect(hunterChoice(data, sword, "Defensive Tactics")).toBe("Multiattack Defense");
    expect(hunterChoice(data, sword, "Multiattack")).toBe("Whirlwind Attack");
    expect(hunterChoice(data, sword, "Superior Hunter's Defense")).toBeUndefined(); // 15th level
    expect(hunterChoice(data, hero("Ranger", "Hunter", 11, ["Longbow"]), "Multiattack")).toBe("Volley");
    chooseHunterOption(data, sword, "Horde Breaker");
    chooseHunterOption(data, sword, "Giant Killer");
    expect(sword.features.filter((f) => f === "Horde Breaker" || f === "Giant Killer")).toEqual(["Giant Killer"]);
    expect(() => chooseHunterOption(data, sword, "Evasion")).toThrow(/Superior Hunter's Defense/);
    expect(() => chooseHunterOption(data, sword, "Sneak Attack")).toThrow();
    const c = characterCombatant(data, sword, "p1", { x: 0, y: 0 });
    expect(c.effects).toEqual(expect.arrayContaining(["hunter:giant-killer", "hunter:multiattack-defense", "hunter:whirlwind-attack"]));
    const old = characterCombatant(data, hero("Ranger", "Hunter", 15, ["Longsword"]), "p1", { x: 0, y: 0 });
    expect(old.effects).toEqual(expect.arrayContaining(["hunter:uncanny-dodge", "uncanny-dodge"]));
  });

  // If this fails: Colossus Slayer (PHB p.93) no longer adds 1d8 once per turn, only against a creature already below its maximum.
  it("adds Colossus Slayer's 1d8 once per turn to a wounded target", () => {
    const { ctx, s } = arena([hero("Ranger", "Hunter", 5, ["Longsword"])], ["Ogre"], "colossus");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    giveTurn(s, "p1");
    ogre.ac = 1;
    const sword = weapon(h, "Longsword");
    expect(resolveAttack(ctx, s, h, ogre, sword).hit).toBe(true);
    expect(rolls(s, "Colossus Slayer")).toHaveLength(0); // the ogre was unhurt before this hit
    expect(resolveAttack(ctx, s, h, ogre, sword).hit).toBe(true);
    const cs = rolls(s, "Colossus Slayer slashing damage");
    expect(cs).toHaveLength(1);
    expect(cs[0]?.sides).toBe(8);
    resolveAttack(ctx, s, h, ogre, sword);
    expect(rolls(s, "Colossus Slayer")).toHaveLength(1); // once per turn
  });

  // If this fails: Multiattack Defense (PHB p.93) stopped giving +4 AC against the creature that hit, for the rest of that turn.
  it("gives +4 AC against a creature's later attacks after it hits", () => {
    const { ctx, s } = arena([hero("Ranger", "Hunter", 7, ["Longsword"])], ["Ogre", "Ogre"], "mad");
    openGround(s);
    const h = who(s, "p1"), a = who(s, "m1"), b = who(s, "m2");
    giveTurn(s, "m1");
    h.ac = 1; h.hp = 500; h.maxHp = 500;
    const club = weapon(a, "Greatclub");
    expect(subToHit(ctx, s, a, h, club)).toBe(0);
    expect(resolveAttack(ctx, s, a, h, club).hit).toBe(true);
    expect(subToHit(ctx, s, a, h, club)).toBe(-4);
    expect(subToHit(ctx, s, b, h, weapon(b, "Greatclub"))).toBe(0);
    giveTurn(s, "m2");
    expect(subToHit(ctx, s, a, h, club)).toBe(0); // only for the rest of that turn
  });

  // If this fails: Whirlwind Attack (PHB p.93) no longer attacks every creature within 5 ft for one action.
  it("attacks each adjacent foe once with Whirlwind Attack", () => {
    const { ctx, s } = arena([hero("Ranger", "Hunter", 11, ["Longsword"])], ["Goblin", "Goblin", "Goblin"], "whirl");
    openGround(s);
    const h = who(s, "p1");
    const [g1, g2, g3] = ["m1", "m2", "m3"].map((id) => who(s, id)) as [Combatant, Combatant, Combatant];
    g2.pos = { x: 3, y: 4 };
    g3.pos = { x: 9, y: 9 };
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-whirlwind");
    expect(h.turn.action).toBe(false);
    expect(swings(s, h, g1)).toHaveLength(1);
    expect(swings(s, h, g2)).toHaveLength(1);
    expect(swings(s, h, g3)).toHaveLength(0);
    expect(() => useFeature(ctx, s, h, "sub-whirlwind")).toThrow(/no action/);
  });

  // If this fails: Volley (PHB p.93) no longer shoots every foe within 10 ft of the chosen point, or shoots past the bow's range.
  it("shoots every foe within 10 ft of a point with Volley", () => {
    const { ctx, s } = arena([hero("Ranger", "Hunter", 11, ["Longbow"])], ["Goblin", "Goblin", "Goblin"], "volley");
    openGround(s);
    const h = who(s, "p1");
    const [g1, g2, g3] = ["m1", "m2", "m3"].map((id) => who(s, id)) as [Combatant, Combatant, Combatant];
    g1.pos = { x: 14, y: 3 }; g2.pos = { x: 16, y: 3 }; g3.pos = { x: 18, y: 3 };
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-volley", { point: { x: 14, y: 3 } });
    expect(swings(s, h, g1)).toHaveLength(1);
    expect(swings(s, h, g2)).toHaveLength(1);
    expect(swings(s, h, g3)).toHaveLength(0); // 20 ft from the point
    expect(h.turn.action).toBe(false);
  });

  // If this fails: Horde Breaker or Giant Killer (PHB p.93) stopped making their extra attacks.
  it("makes the Horde Breaker and Giant Killer attacks", () => {
    const ch = hero("Ranger", "Hunter", 5, ["Longsword"]);
    chooseHunterOption(data, ch, "Horde Breaker");
    const { ctx, s } = arena([ch], ["Goblin", "Goblin"], "horde");
    openGround(s);
    const h = who(s, "p1"), g1 = who(s, "m1"), g2 = who(s, "m2");
    g2.pos = { x: 5, y: 4 };
    g1.hp = g1.maxHp = 200; g2.hp = g2.maxHp = 200;
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, g1, weapon(h, "Longsword"));
    expect(swings(s, h, g2)).toHaveLength(1);
    resolveAttack(ctx, s, h, g1, weapon(h, "Longsword"));
    expect(swings(s, h)).toHaveLength(3); // once per turn

    const giant = hero("Ranger", "Hunter", 3, ["Longsword"]);
    chooseHunterOption(data, giant, "Giant Killer");
    const b = arena([giant], ["Ogre", "Goblin"], "giant");
    openGround(b.s);
    const gh = who(b.s, "p1"), ogre = who(b.s, "m1"), gob = who(b.s, "m2");
    gob.pos = { x: 3, y: 3 };
    gh.hp = gh.maxHp = 500;
    giveTurn(b.s, "m2");
    resolveAttack(b.ctx, b.s, gob, gh, weapon(gob, "Scimitar"));
    expect(swings(b.s, gh)).toHaveLength(0); // a Small goblin
    giveTurn(b.s, "m1");
    resolveAttack(b.ctx, b.s, ogre, gh, weapon(ogre, "Greatclub"));
    expect(swings(b.s, gh, ogre)).toHaveLength(1);
    expect(gh.turn.reaction).toBe(false);
  });

  // ================================================================ Gloom Stalker
  // If this fails: Umbral Sight's darkvision, Iron Mind's Wisdom save or Dread Ambusher's initiative bonus (XGtE p.42) went missing.
  it("builds the Gloom Stalker's darkvision, Wisdom save and initiative bonus", () => {
    const ch = hero("Ranger", "Gloom Stalker", 7, ["Longsword"]);
    const c = characterCombatant(data, ch, "p1", { x: 0, y: 0 });
    expect(c.senses.darkvision).toBe(60);
    expect(c.saves.wis).toBe(2 + 3); // Wis 14 (+2) and proficiency +3
    const elf = characterCombatant(data, hero("Ranger", "Gloom Stalker", 3, [], undefined, "Elf"), "p1", { x: 0, y: 0 });
    expect(elf.senses.darkvision).toBe(60 + 30);
    const { ctx, s } = arena([ch], ["Goblin"], "gloom-init");
    expect(ranger["Gloom Stalker"]?.initiative?.(ctx, s, who(s, "p1"))).toBe(2);
  });

  // If this fails: Dread Ambusher (XGtE p.42) no longer gives +10 ft and one extra 1d8 attack on the first turn only.
  it("adds the Dread Ambusher attack and speed on the first turn only", () => {
    const { ctx, s } = arena([hero("Ranger", "Gloom Stalker", 3, ["Longsword"])], ["Ogre"], "dread");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1;
    firstTurn(ctx, s, h);
    expect(h.speed).toBe(40);
    expect(h.turn.movement).toBe(40);
    const row = () => featureRows(ctx, s, h).find((r) => r.id === "sub-dread-attack");
    expect(row()?.blocked).toMatch(/Attack action/);
    expect(() => useFeature(ctx, s, h, "sub-dread-attack", { targetId: ogre.id })).toThrow(/Attack action/);
    expect(swings(s, h)).toHaveLength(0);
  });

  // If this fails: the Dread Ambusher extra attack is missing or deals no 1d8 extra (XGtE p.42).
  it("makes the Dread Ambusher attack after the Attack action", () => {
    const { ctx, s } = arena([hero("Ranger", "Gloom Stalker", 3, ["Longsword"])], ["Ogre"], "dread2");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1;
    firstTurn(ctx, s, h);
    h.turn.action = false; h.flags.push("turn:attacked");
    useFeature(ctx, s, h, "sub-dread-attack", { targetId: ogre.id });
    expect(swings(s, h, ogre)).toHaveLength(1);
    const extra = rolls(s, "Dread Ambusher slashing damage");
    expect(extra).toHaveLength(1);
    expect(extra[0]?.sides).toBe(8);
    expect(() => useFeature(ctx, s, h, "sub-dread-attack", { targetId: ogre.id })).toThrow();
    subTurnEnd(ctx, s, h);
    expect(h.speed).toBe(30);
    giveTurn(s, "p1");
    h.flags = h.flags.filter((f) => !f.startsWith("turn:"));
    subTurnStart(ctx, s, h);
    expect(h.speed).toBe(30);
    expect(featureRows(ctx, s, h).some((r) => r.id === "sub-dread-attack")).toBe(false);
  });

  // If this fails: Stalker's Flurry (XGtE p.42) no longer follows a missed weapon attack with one more, once per turn.
  it("follows a miss with a Stalker's Flurry attack once per turn", () => {
    const { ctx, s } = arena([hero("Ranger", "Gloom Stalker", 11, ["Longsword"])], ["Ogre"], "flurry");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 99;
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    expect(swings(s, h, ogre)).toHaveLength(2);
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    expect(swings(s, h, ogre)).toHaveLength(3);
  });

  // If this fails: Umbral Sight's invisibility to darkvision (XGtE p.42) or Shadowy Dodge (XGtE p.42) changed.
  it("hides in darkness from darkvision and dodges with Shadowy Dodge", () => {
    const { s } = arena([hero("Ranger", "Gloom Stalker", 15, ["Longsword"])], ["Orc"], "umbral");
    openGround(s);
    s.env.ambient = "dark"; s.env.lights = []; s.env.revision += 1;
    const h = who(s, "p1"), orc = who(s, "m1");
    h.light = undefined;
    const mods = ranger["Gloom Stalker"]?.attackMods?.(s, h, orc, h, weapon(orc, "Greataxe"));
    expect(mods?.dis).toHaveLength(1);
    expect(ranger["Gloom Stalker"]?.attackMods?.(s, h, h, orc, weapon(h, "Longsword"))?.adv).toHaveLength(1);
    s.env.ambient = "bright"; s.env.revision += 1;
    expect(ranger["Gloom Stalker"]?.attackMods?.(s, h, orc, h, weapon(orc, "Greataxe"))).toBeUndefined();
    const b = arena([hero("Ranger", "Gloom Stalker", 15, ["Longsword"])], ["Orc"], "dodge");
    openGround(b.s);
    const bh = who(b.s, "p1"), borc = who(b.s, "m1");
    giveTurn(b.s, "m1");
    resolveAttack(b.ctx, b.s, borc, bh, weapon(borc, "Greataxe"));
    expect(bh.turn.reaction).toBe(false);
    expect(said(b.s, "Shadowy Dodge")).toBe(true);
  });

  // ================================================================ Horizon Walker
  // If this fails: Planar Warrior (XGtE p.43) no longer turns the hit to force damage and adds 1d8 (2d8 from 11th level) force.
  it("turns the marked hit to force with Planar Warrior", () => {
    const { ctx, s } = arena([hero("Ranger", "Horizon Walker", 11, ["Longsword"])], ["Ogre"], "planar");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1; ogre.hp = ogre.maxHp = 300;
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-planar-warrior", { targetId: ogre.id });
    expect(h.turn.bonus).toBe(false);
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    expect(rolls(s, "Longsword").map((r) => r.label)).toEqual([expect.stringMatching(/force/)]);
    const extra = rolls(s, "Planar Warrior force damage");
    expect(extra).toHaveLength(1);
    expect(extra[0]?.sides).toBe(8);
    expect(extra[0]?.dice.length).toBeGreaterThanOrEqual(2);
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    expect(rolls(s, "Planar Warrior")).toHaveLength(1); // only the next hit
  });

  // If this fails: Distant Strike (XGtE p.43) no longer teleports up to 10 ft before each attack or grants the third-creature attack.
  it("teleports before each attack and earns a third attack with Distant Strike", () => {
    const { ctx, s } = arena([hero("Ranger", "Horizon Walker", 11, ["Longsword"])], ["Goblin", "Goblin", "Goblin"], "distant");
    openGround(s);
    const h = who(s, "p1");
    const [g1, g2, g3] = ["m1", "m2", "m3"].map((id) => who(s, id)) as [Combatant, Combatant, Combatant];
    for (const g of [g1, g2, g3]) { g.hp = g.maxHp = 200; }
    h.pos = { x: 4, y: 3 };
    g1.pos = { x: 7, y: 3 }; // 15 ft away
    g2.pos = { x: 4, y: 5 }; // 10 ft away
    g3.pos = { x: 6, y: 7 };
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-distant-strike", { targetId: g1.id });
    expect(h.turn.action).toBe(false);
    expect(Math.max(Math.abs(h.pos.x - g1.pos.x), Math.abs(h.pos.y - g1.pos.y))).toBe(1);
    useFeature(ctx, s, h, "sub-distant-strike", { targetId: g2.id });
    expect(featureTargets(s, h, "sub-distant-strike").map((c) => c.id)).toEqual([g3.id]); // the extra attack needs a third creature
    expect(() => useFeature(ctx, s, h, "sub-distant-strike", { targetId: g1.id })).toThrow();
    useFeature(ctx, s, h, "sub-distant-strike", { targetId: g3.id });
    expect(() => useFeature(ctx, s, h, "sub-distant-strike", { targetId: g3.id })).toThrow(/no attacks left/);
    expect([swings(s, h, g1).length, swings(s, h, g2).length, swings(s, h, g3).length]).toEqual([1, 1, 1]);
  });

  // If this fails: Spectral Defense (XGtE p.43) no longer gives resistance to a hit's damage for the reaction.
  it("halves a hit's damage with Spectral Defense", () => {
    const { ctx, s } = arena([hero("Ranger", "Horizon Walker", 15, ["Longsword"])], ["Ogre"], "spectral");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    h.ac = 1; h.hp = h.maxHp = 500;
    giveTurn(s, "m1");
    const r = resolveAttack(ctx, s, ogre, h, weapon(ogre, "Greatclub"));
    expect(r.hit).toBe(true);
    const rolled = rolls(s, "Greatclub")[0]?.total as number;
    expect(500 - h.hp).toBe(Math.floor(rolled / 2));
    expect(h.turn.reaction).toBe(false);
    expect(h.flags.some((f) => f.startsWith("sd:"))).toBe(false);
  });

  // ================================================================ Monster Slayer
  // If this fails: Slayer's Prey (XGtE p.43) no longer adds 1d6 to the first weapon hit each turn, or Hunter's Sense lost its uses.
  it("marks Slayer's Prey and adds 1d6 once per turn", () => {
    const { ctx, s } = arena([hero("Ranger", "Monster Slayer", 3, ["Longsword"])], ["Ogre", "Ogre"], "prey");
    openGround(s);
    const h = who(s, "p1"), a = who(s, "m1"), b = who(s, "m2");
    a.ac = 1; b.ac = 1; a.hp = a.maxHp = b.hp = b.maxHp = 300;
    b.pos = { x: 3, y: 4 };
    expect(h.uses["feat:Hunter's Sense"]).toBe(2);
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-hunters-sense", { targetId: a.id });
    expect(h.uses["feat:Hunter's Sense"]).toBe(1);
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-slayers-prey", { targetId: a.id });
    resolveAttack(ctx, s, h, b, weapon(h, "Longsword"));
    expect(rolls(s, "Slayer's Prey")).toHaveLength(0);
    resolveAttack(ctx, s, h, a, weapon(h, "Longsword"));
    resolveAttack(ctx, s, h, a, weapon(h, "Longsword"));
    const extra = rolls(s, "Slayer's Prey slashing damage");
    expect(extra).toHaveLength(1);
    expect(extra[0]?.sides).toBe(6);
  });

  // If this fails: Supernatural Defense (XGtE p.44) no longer adds 1d6 to saves the prey forces, or adds it to other saves.
  it("adds 1d6 to saves the prey forces", () => {
    const { ctx, s } = arena([hero("Ranger", "Monster Slayer", 7, ["Longsword"])], ["Ogre", "Ogre"], "supernatural");
    openGround(s);
    const h = who(s, "p1"), a = who(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-slayers-prey", { targetId: a.id });
    giveTurn(s, "m2");
    rollSave(ctx, s, h, "con", 15);
    expect(rolls(s, "Supernatural Defense")).toHaveLength(0);
    giveTurn(s, "m1");
    rollSave(ctx, s, h, "con", 15);
    const bonus = rolls(s, "Supernatural Defense");
    expect(bonus).toHaveLength(1);
    expect(bonus[0]?.sides).toBe(6);
  });

  // If this fails: Magic-User's Nemesis (XGtE p.44) no longer lets the ranger foil a spell with a Wisdom save, once per short rest.
  it("foils a spell with Magic-User's Nemesis", () => {
    const { ctx, s } = arena([hero("Ranger", "Monster Slayer", 11, ["Longsword"])], ["Mage"], "nemesis");
    openGround(s);
    const h = who(s, "p1"), mage = who(s, "m1");
    h.hp = h.maxHp = 500;
    mage.saves.wis = -20; // fails unless it rolls a natural 20
    giveTurn(s, "m1");
    const slots = mage.slots[0];
    castSpell(ctx, s, mage, { spell: "Magic Missile", targetIds: [h.id] });
    expect(h.hp).toBe(500);
    expect(mage.slots[0]).toBe((slots as number) - 1); // the slot is wasted
    expect(h.uses["feat:Magic-User's Nemesis"]).toBe(0);
    expect(rolls(s, "Mage WIS save vs Magic-User's Nemesis")[0]?.against?.value).toBe(14); // 8 + prof 4 + Wis 2
    giveTurn(s, "m1");
    h.turn.reaction = true;
    castSpell(ctx, s, mage, { spell: "Magic Missile", targetIds: [h.id] });
    expect(h.hp).toBeLessThan(500); // no use left
  });

  // If this fails: Slayer's Counter (XGtE p.44) no longer attacks the prey first and turns a hit into a successful save.
  it("counters the prey's save with an attack", () => {
    const { ctx, s } = arena([hero("Ranger", "Monster Slayer", 15, ["Longsword"])], ["Ogre"], "counter");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1; ogre.hp = ogre.maxHp = 300;
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-slayers-prey", { targetId: ogre.id });
    giveTurn(s, "m1");
    const r = rollSave(ctx, s, h, "con", 40);
    expect(swings(s, h, ogre)).toHaveLength(1);
    expect(r.success).toBe(true);
    expect(h.turn.reaction).toBe(false);
  });

  // ================================================================ Fey Wanderer
  // If this fails: Dreadful Strikes (TCE p.59) no longer adds 1d4 psychic (1d6 at 11th) once per creature per turn.
  it("adds Dreadful Strikes psychic damage once per creature each turn", () => {
    const { ctx, s } = arena([hero("Ranger", "Fey Wanderer", 3, ["Longsword"])], ["Ogre"], "dreadful");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1; ogre.hp = ogre.maxHp = 300;
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    const d = rolls(s, "Dreadful Strikes psychic damage");
    expect(d).toHaveLength(1);
    expect(d[0]?.sides).toBe(4);
    const b = arena([hero("Ranger", "Fey Wanderer", 11, ["Longsword"])], ["Ogre"], "dreadful11");
    openGround(b.s);
    who(b.s, "m1").ac = 1;
    giveTurn(b.s, "p1");
    resolveAttack(b.ctx, b.s, who(b.s, "p1"), who(b.s, "m1"), weapon(who(b.s, "p1"), "Longsword"));
    expect(rolls(b.s, "Dreadful Strikes psychic damage")[0]?.sides).toBe(6);
  });

  // If this fails: Beguiling Twist (TCE p.59) no longer gives advantage against fear and turns a saved fear onto another creature.
  it("turns a resisted fear onto another foe with Beguiling Twist", () => {
    const { ctx, s } = arena([hero("Ranger", "Fey Wanderer", 7, ["Longsword"])], ["Goblin", "Ogre"], "twist");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m2");
    ogre.saves.wis = -20;
    giveTurn(s, "m1");
    const r = rollSave(ctx, s, h, "wis", 1, { against: ["frightened"] });
    expect(r.success).toBe(true);
    expect(rolls(s, "Ogre WIS save vs Beguiling Twist")[0]?.against?.value).toBe(13); // 8 + prof 3 + Wis 2
    const fear = ogre.conditions.find((c) => c.name === "frightened");
    expect(fear?.sourceId).toBe(h.id);
    expect(fear?.expiresRound).toBe(s.round + 10);
    expect(h.turn.reaction).toBe(false);
    expect(ranger["Fey Wanderer"]?.saveAdvantage?.(s, h, h, "wis", { dc: 10, against: ["charmed"], label: "x" })).toBe(true);
  });

  // ================================================================ Swarmkeeper
  // If this fails: Gathered Swarm (TCE p.60) no longer adds 1d6 piercing once per turn, or Mighty Swarm (TCE p.61) its 1d8.
  it("adds Gathered Swarm damage once per turn", () => {
    const { ctx, s } = arena([hero("Ranger", "Swarmkeeper", 3, ["Longsword"])], ["Ogre"], "swarm");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    ogre.ac = 1; ogre.hp = ogre.maxHp = 300;
    giveTurn(s, "p1");
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    resolveAttack(ctx, s, h, ogre, weapon(h, "Longsword"));
    const d = rolls(s, "Gathered Swarm piercing damage");
    expect(d).toHaveLength(1);
    expect(d[0]?.sides).toBe(6);
    expect(d[0]?.dice).toHaveLength(1);
    giveTurn(s, "m1");
    h.turn.reaction = true;
    const b = arena([hero("Ranger", "Swarmkeeper", 11, ["Longsword"])], ["Ogre"], "swarm11");
    openGround(b.s);
    who(b.s, "m1").ac = 1;
    giveTurn(b.s, "p1");
    resolveAttack(b.ctx, b.s, who(b.s, "p1"), who(b.s, "m1"), weapon(who(b.s, "p1"), "Longsword"));
    expect(rolls(b.s, "Gathered Swarm piercing damage")[0]?.sides).toBe(8);
  });

  // If this fails: the Gathered Swarm push (TCE p.60: Str save or moved 15 ft; prone too with Mighty Swarm) stopped working.
  it("pushes the target 15 ft with the swarm", () => {
    const { ctx, s } = arena([hero("Ranger", "Swarmkeeper", 11, ["Longsword"])], ["Goblin"], "push");
    openGround(s);
    const h = who(s, "p1"), gob = who(s, "m1");
    gob.ac = 1; gob.hp = gob.maxHp = 300; gob.saves.str = -20;
    giveTurn(s, "p1");
    useFeature(ctx, s, h, "sub-swarm-push");
    expect(featureRows(ctx, s, h).find((r) => r.id === "sub-swarm-push")?.on).toBe(true);
    const from = { ...gob.pos };
    expect(resolveAttack(ctx, s, h, gob, weapon(h, "Longsword")).hit).toBe(true);
    expect(gob.pos.x - from.x).toBe(3);
    expect(gob.conditions.some((c) => c.name === "prone")).toBe(true);
    expect(rolls(s, "Gathered Swarm")).toHaveLength(0);
    expect(rolls(s, "Goblin STR save vs Gathered Swarm")[0]?.against?.value).toBe(8 + 4 + 2);
  });

  // If this fails: Swarming Dispersal (TCE p.61) no longer halves the damage and moves the ranger, proficiency bonus times per long rest.
  it("halves a heavy blow and teleports with Swarming Dispersal", () => {
    const { ctx, s } = arena([hero("Ranger", "Swarmkeeper", 15, ["Longsword"])], ["Ogre"], "dispersal");
    openGround(s);
    const h = who(s, "p1"), ogre = who(s, "m1");
    expect(h.uses["feat:Swarming Dispersal"]).toBe(5);
    h.ac = 1;
    const before = h.hp, at = { ...h.pos };
    giveTurn(s, "m1");
    // A blow of a quarter of the ranger's hit points or more.
    h.hp = before;
    const club = { ...weapon(ogre, "Greatclub"), damage: [{ dice: "60", type: "bludgeoning" }] };
    expect(resolveAttack(ctx, s, ogre, h, club).hit).toBe(true);
    expect(before - h.hp).toBe(30);
    expect(h.uses["feat:Swarming Dispersal"]).toBe(4);
    expect(h.pos).not.toEqual(at);
    expect(h.turn.reaction).toBe(false);
  });
  // ================================================================ companions
  // If this fails: a companion ranger stopped using its subclass actions (Whirlwind Attack, Dread Ambusher, Planar Warrior, Slayer's Prey).
  it("lets companion rangers use their subclass actions", () => {
    const a = arena([hero("Ranger", "Hunter", 11, ["Longsword"])], ["Goblin", "Goblin", "Goblin"], "ai-hunter");
    openGround(a.s);
    const ah = who(a.s, "p1");
    who(a.s, "m2").pos = { x: 5, y: 4 }; who(a.s, "m3").pos = { x: 5, y: 2 };
    for (const id of ["m1", "m2", "m3"]) { const g = who(a.s, id); g.hp = g.maxHp = 200; }
    who(a.s, "p1").kind = "companion";
    giveTurn(a.s, "p1");
    playAiTurn(a.ctx, a.s);
    expect(said(a.s, "whirlwind attack (3 targets)")).toBe(true);
    expect(["m1", "m2", "m3"].map((id) => swings(a.s, ah, who(a.s, id)).length)).toEqual([1, 1, 1]);

    const g = arena([hero("Ranger", "Gloom Stalker", 5, ["Longsword"])], ["Ogre"], "ai-gloom");
    openGround(g.s);
    const gh = who(g.s, "p1"), ogre = who(g.s, "m1");
    ogre.hp = ogre.maxHp = 300;
    who(g.s, "p1").kind = "companion";
    firstTurn(g.ctx, g.s, gh);
    playAiTurn(g.ctx, g.s);
    expect(gh.flags).toContain("turn:dread-used");

    const w = arena([hero("Ranger", "Horizon Walker", 3, ["Longsword"])], ["Ogre"], "ai-walker");
    openGround(w.s);
    who(w.s, "m1").hp = who(w.s, "m1").maxHp = 300;
    who(w.s, "p1").kind = "companion";
    giveTurn(w.s, "p1");
    playAiTurn(w.ctx, w.s);
    expect(said(w.s, "Planar Warrior")).toBe(true);

    const m = arena([hero("Ranger", "Monster Slayer", 3, ["Longsword"])], ["Goblin", "Ogre"], "ai-slayer");
    openGround(m.s);
    who(m.s, "p1").kind = "companion";
    giveTurn(m.s, "p1");
    playAiTurn(m.ctx, m.s);
    expect(who(m.s, "m2").effects).toContain("prey@p1");
  });
});
