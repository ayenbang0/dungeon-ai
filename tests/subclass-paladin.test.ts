import { describe, expect, it } from "vitest";
import { playAiTurn } from "../src/engine/ai.js";
import {
  type AttackOption, type Combatant, type CombatState, addCondition, applyDamage, attackModifiers, currentActor, distance, endTurn, hasCondition, moveTo, reachable,
  resolveAttack, startCombat,
} from "../src/engine/combat.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { createRng } from "../src/engine/rng.js";
import {
  subAfterRoll, subCastKind, subCheckAdvantage, subDeathSaveAdvantage, subInitiativeAura, subOnHit, subOnMiss, subSaveAdvantage, subToHit, subTurnEnd, subTurnStart, subWhenHit,
} from "../src/engine/subclass/index.js";
import { type Ctx, arena, data, giveTurn, hero } from "./subclass-helpers.js";

/** Str 16, Cha 16: with the Human +1, Charisma 17 is +3. */
const STATS = { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 16 };
const GEAR = ["Longsword", "Chain Mail", "Shield"];

/** A fight with a paladin of `oath` at `level` (at 4,3), optionally a fighter ally (at 4,5), and the named foes (at 5,3 / 5,5 ...). */
function fight(oath: string, level: number, foes: string[], o: { ally?: boolean; seed?: string } = {}): { ctx: Ctx; s: CombatState; p: Combatant; ally: Combatant; foes: Combatant[] } {
  const party = [hero("Paladin", oath, level, GEAR, STATS)];
  if (o.ally) party.push(hero("Fighter", undefined, level, GEAR));
  const { ctx, s } = arena(party, foes, o.seed ?? "paladin");
  const mine = s.combatants.filter((c) => c.side === "party");
  return { ctx, s, p: mine[0] as Combatant, ally: mine[1] as Combatant, foes: s.combatants.filter((c) => c.side === "foes") };
}
/** The creature fails (or makes) every save it rolls. */
const failSaves = (c: Combatant): void => { for (const k of Object.keys(c.saves) as (keyof Combatant["saves"])[]) c.saves[k] = -40; };
const makeSaves = (c: Combatant): void => { for (const k of Object.keys(c.saves) as (keyof Combatant["saves"])[]) c.saves[k] = 40; };
const sword = (c: Combatant): AttackOption => c.attacks.find((a) => a.name === "Longsword") as AttackOption;
const first = (c: Combatant): AttackOption => c.attacks.find((a) => a.kind === "attack") as AttackOption;
const rowOf = (ctx: Ctx, s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
const at = (c: Combatant, x: number, y: number): void => { c.pos = { x, y }; };
/** A cell `c` could walk to this turn that lies at least `feet` from `from` (the farthest such cell). */
function farCell(s: CombatState, c: Combatant, from: Combatant, feet: number): { x: number; y: number } {
  const cells = [...reachable(s, c).keys()].map((k) => { const [x, y] = k.split(",").map(Number); return { x: x as number, y: y as number }; });
  const far = cells.filter((p) => distance(from.pos, p) >= feet).sort((a, b) => distance(from.pos, b) - distance(from.pos, a));
  expect(far.length).toBeGreaterThan(0);
  return far[0] as { x: number; y: number };
}
const hit = (damage = 0) => ({ crit: false, total: 20, meleeWeapon: true, halve: false, damage });

/** Plays AI turns until the fight ends (or 300 turns pass). */
function runFight(ctx: Ctx, s: CombatState): void {
  for (let i = 0; i < 300 && !s.over; i++) {
    if (!currentActor(s).dead) playAiTurn(ctx, s);
    if (!s.over) endTurn(ctx, s);
  }
}

describe("Oath of Devotion (PHB p.86)", () => {
  // If this fails: Sacred Weapon no longer adds Charisma to hit, makes the weapon magical and lights it, or does not end when the paladin drops.
  it("blesses the held weapon until the paladin falls", () => {
    const { ctx, s, p, foes } = fight("Oath of Devotion", 3, ["Goblin"]);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-sacred-weapon");
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
    expect(sword(p).magical).toBe(true);
    expect(p.light).toEqual({ kind: "torch", lit: true });
    expect(subToHit(ctx, s, p, foes[0] as Combatant, sword(p))).toBe(3);
    expect(rowOf(ctx, s, p, "sub-turn-unholy")?.blocked).toBeTruthy();
    applyDamage(ctx, s, p, p.hp + p.temp, "slashing");
    expect(sword(p).magical).toBe(false);
    expect(p.light).toBeUndefined();
    expect(subToHit(ctx, s, p, foes[0] as Combatant, sword(p))).toBe(0);
  });

  // If this fails: Turn the Unholy turns the wrong creatures (only fiends and undead, PHB p.86).
  it("turns fiends and undead but not humanoids", () => {
    const { ctx, s, p, foes } = fight("Oath of Devotion", 3, ["Zombie", "Goblin", "Imp"]);
    for (const f of foes) failSaves(f);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-turn-unholy");
    const [zombie, goblin, imp] = foes as [Combatant, Combatant, Combatant];
    expect(zombie.effects).toContain(`turned@${p.id}`);
    expect(imp.effects).toContain(`turned@${p.id}`);
    expect(goblin.effects).not.toContain(`turned@${p.id}`);
  });

  // If this fails: Aura of Devotion stopped protecting allies within 10 ft from being charmed, or still protects them further away.
  it("keeps allies in the aura from being charmed", () => {
    const { ctx, s, ally, foes } = fight("Oath of Devotion", 7, ["Goblin"], { ally: true });
    const by = (foes[0] as Combatant).id;
    addCondition(ally, { name: "charmed", sourceId: by });
    subTurnStart(ctx, s, ally);
    expect(hasCondition(ally, "charmed")).toBe(false);
    expect(addCondition(ally, { name: "charmed", sourceId: by })).toBe(false);
    at(ally, 4, 9);
    subTurnStart(ctx, s, ally);
    expect(addCondition(ally, { name: "charmed", sourceId: by })).toBe(true);
  });

  // If this fails: Holy Nimbus no longer deals exactly 10 radiant damage to an enemy starting its turn within 30 ft, or Purity of Spirit
  // no longer gives undead disadvantage against the paladin.
  it("burns enemies with Holy Nimbus and repels undead with Purity of Spirit", () => {
    const { ctx, s, p, foes } = fight("Oath of Devotion", 20, ["Zombie"]);
    const zombie = foes[0] as Combatant;
    expect(attackModifiers(s, zombie, p, first(zombie)).reasons).toContain("-Purity of Spirit");
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-holy-nimbus");
    expect(p.light).toEqual({ kind: "lantern", lit: true });
    const hp = zombie.hp;
    subTurnStart(ctx, s, zombie);
    expect(zombie.hp).toBe(hp - 10);
  });
});

describe("Oath of the Ancients (PHB p.87)", () => {
  // If this fails: Nature's Wrath no longer restrains on a failed save with a repeat save at the end of each turn.
  it("restrains a creature with Nature's Wrath", () => {
    const { ctx, s, p, foes } = fight("Oath of the Ancients", 3, ["Goblin"]);
    const goblin = foes[0] as Combatant;
    failSaves(goblin);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-natures-wrath", { targetId: goblin.id });
    const c = goblin.conditions.find((x) => x.name === "restrained");
    expect(c?.sourceId).toBe(p.id);
    expect(c?.saveEnd?.dc).toBe(p.spellDc);
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
  });

  // If this fails: Aura of Warding no longer halves spell damage to allies within 10 ft (and only spell damage).
  it("halves spell damage in the Aura of Warding", () => {
    const { ctx, s, ally, foes } = fight("Oath of the Ancients", 7, ["Goblin"], { ally: true });
    const hp = ally.hp;
    applyDamage(ctx, s, ally, 20, "fire", { magical: true, source: "Fire Bolt", by: foes[0] });
    expect(ally.hp).toBe(hp - 10);
    applyDamage(ctx, s, ally, 6, "slashing", { source: "Scimitar", by: foes[0] });
    expect(ally.hp).toBe(hp - 16);
  });

  // If this fails: Undying Sentinel no longer leaves the paladin at 1 hit point once per long rest.
  it("stays up at 1 HP once with Undying Sentinel", () => {
    const { ctx, s, p } = fight("Oath of the Ancients", 15, ["Goblin"]);
    applyDamage(ctx, s, p, p.hp + 10, "slashing");
    expect(p.hp).toBe(1);
    applyDamage(ctx, s, p, 5, "slashing");
    expect(p.hp).toBe(0);
  });
});

describe("Oath of the Ancients at 20th level", () => {
  // If this fails: Elder Champion no longer heals 10 HP at the start of the paladin's turns or casts paladin spells as bonus actions.
  it("becomes an Elder Champion", () => {
    const { ctx, s, p } = fight("Oath of the Ancients", 20, ["Ogre"]);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-elder-champion");
    p.hp = 50;
    subTurnStart(ctx, s, p);
    expect(p.hp).toBe(60);
    expect(subCastKind(s, p, data.spells.require("Bless"), "action")).toBe("bonus");
    expect(subCastKind(s, p, data.spells.require("Fireball"), "action")).toBe("action");
  });
});

describe("Oath of Vengeance (PHB p.88)", () => {
  // If this fails: Vow of Enmity no longer gives advantage on attacks against the vowed creature only.
  it("gives advantage against the vowed foe", () => {
    const { ctx, s, p, foes } = fight("Oath of Vengeance", 3, ["Goblin", "Goblin"]);
    const [a, b] = foes as [Combatant, Combatant];
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-vow-enmity", { targetId: a.id });
    expect(p.turn.bonus).toBe(false);
    expect(attackModifiers(s, p, a, sword(p)).reasons).toContain("+Vow of Enmity");
    expect(attackModifiers(s, p, b, sword(p)).reasons).not.toContain("+Vow of Enmity");
  });

  // If this fails: Abjure Enemy no longer roots a frightened creature (speed 0) until it takes damage.
  it("roots an abjured creature until it is hurt", () => {
    const { ctx, s, p, foes } = fight("Oath of Vengeance", 3, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    failSaves(ogre);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-abjure-enemy", { targetId: ogre.id });
    expect(hasCondition(ogre, "frightened")).toBe(true);
    expect(ogre.speed).toBe(0);
    applyDamage(ctx, s, ogre, 1, "slashing", { by: p });
    expect(ogre.speed).toBe(40);
    expect(hasCondition(ogre, "frightened")).toBe(false);
  });

  // If this fails: Abjure Enemy's successful save no longer halves the creature's speed.
  it("halves the speed of a creature that saves against Abjure Enemy", () => {
    const { ctx, s, p, foes } = fight("Oath of Vengeance", 3, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    makeSaves(ogre);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-abjure-enemy", { targetId: ogre.id });
    expect(hasCondition(ogre, "frightened")).toBe(false);
    expect(ogre.speed).toBe(20);
  });

  // If this fails: Soul of Vengeance no longer answers the vowed creature's attack with a reaction attack.
  it("strikes back at the vowed foe with Soul of Vengeance", () => {
    const { ctx, s, p, foes } = fight("Oath of Vengeance", 15, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    ogre.hp = ogre.maxHp = 500;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-vow-enmity", { targetId: ogre.id });
    giveTurn(s, ogre.id);
    resolveAttack(ctx, s, ogre, p, first(ogre));
    expect(p.turn.reaction).toBe(false);
    expect(s.log.some((l) => l.text.includes("Soul of Vengeance"))).toBe(true);
  });
});

describe("Oath of Vengeance at 20th level", () => {
  // If this fails: Avenging Angel no longer gives a 60-ft flying speed, or its aura no longer frightens an enemy that starts its turn in it
  // (with advantage on attacks against that enemy).
  it("menaces enemies as an Avenging Angel", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of Vengeance", 20, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    failSaves(ogre);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-avenging-angel");
    expect(p.flySpeed).toBe(60);
    expect(hasCondition(ogre, "frightened")).toBe(false);
    giveTurn(s, ogre.id);
    subTurnStart(ctx, s, ogre);
    expect(ogre.conditions.find((x) => x.name === "frightened")?.sourceId).toBe(p.id);
    expect(attackModifiers(s, ally, ogre, sword(ally)).reasons).toContain("+frightened by the Avenging Angel");
  });
});

describe("Oath of Conquest (XGtE p.37)", () => {
  // If this fails: Conquering Presence or the Aura of Conquest changed: frightened creatures in the aura take half the paladin level
  // (3 at 7th) psychic at the start of their turns and can't move out.
  it("frightens foes and pins them in the Aura of Conquest", () => {
    const { ctx, s, p, foes } = fight("Oath of Conquest", 7, ["Goblin"]);
    const goblin = foes[0] as Combatant;
    goblin.hp = goblin.maxHp = 50;
    failSaves(goblin);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-conquering-presence");
    const f = goblin.conditions.find((x) => x.name === "frightened");
    expect(f?.sourceId).toBe(p.id);
    expect(f?.saveEnd).toEqual({ ability: "wis", dc: p.spellDc });
    giveTurn(s, goblin.id);
    subTurnStart(ctx, s, goblin);
    expect(goblin.hp).toBe(47);
    p.turn.reaction = false;
    const r = moveTo(ctx, s, goblin, farCell(s, goblin, p, 20));
    expect(r.stoppedBecause).toContain("Aura of Conquest");
    expect(goblin.pos).toEqual({ x: 5, y: 3 });
  });

  // If this fails: Guided Strike no longer adds +10 after the roll, or spends Channel Divinity on rolls it can't turn into hits.
  it("adds +10 with Guided Strike only when it turns a miss into a hit", () => {
    const { ctx, s, p, foes } = fight("Oath of Conquest", 3, ["Goblin"]);
    const goblin = foes[0] as Combatant;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-auto-guided-strike");
    expect(subAfterRoll(ctx, s, p, goblin, sword(p), { d20: 2, total: 4, ac: 15, hit: false, crit: false }).add ?? 0).toBe(0);
    expect(p.uses["feat:Channel Divinity"]).toBe(1);
    expect(subAfterRoll(ctx, s, p, goblin, sword(p), { d20: 6, total: 11, ac: 15, hit: false, crit: false }).add).toBe(10);
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
  });

  // If this fails: Scornful Rebuke no longer deals the Charisma modifier (3) in psychic damage to a creature that hits the paladin.
  it("rebukes attackers with Scornful Rebuke", () => {
    const { ctx, s, p, foes } = fight("Oath of Conquest", 15, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    const hp = ogre.hp;
    subWhenHit(ctx, s, ogre, p, first(ogre), hit(8));
    expect(ogre.hp).toBe(hp - 3);
  });

  // If this fails: Invincible Conqueror no longer gives resistance to all damage and one more attack in the Attack action.
  it("becomes an Invincible Conqueror", () => {
    const { ctx, s, p } = fight("Oath of Conquest", 20, ["Ogre"]);
    const multi = p.attacks.find((a) => a.kind === "multiattack") as AttackOption;
    expect(multi.plan?.[0]?.count).toBe(2);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-invincible-conqueror");
    expect(multi.plan?.[0]?.count).toBe(3);
    const hp = p.hp;
    applyDamage(ctx, s, p, 11, "fire");
    expect(p.hp).toBe(hp - 5);
  });
});

describe("Oath of Redemption (XGtE p.38)", () => {
  // If this fails: Rebuke the Violent no longer deals radiant damage equal to the damage the attacker dealt to an ally (failed save).
  it("rebukes an attacker who hurts an ally", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of Redemption", 3, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    failSaves(ogre);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-auto-rebuke-violent");
    const hp = ogre.hp;
    subWhenHit(ctx, s, ogre, ally, first(ogre), hit(9));
    expect(ogre.hp).toBe(hp - 9);
    expect(p.turn.reaction).toBe(false);
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
  });

  // If this fails: Aura of the Guardian no longer takes the damage that would drop an ally within 10 ft, unreduced.
  it("takes an ally's blow with Aura of the Guardian", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of Redemption", 7, ["Ogre"], { ally: true });
    ally.hp = 5;
    const hp = p.hp;
    applyDamage(ctx, s, ally, 9, "bludgeoning", { source: "Greatclub", by: foes[0] });
    expect(ally.hp).toBe(5);
    expect(p.hp).toBe(hp - 9);
    expect(p.turn.reaction).toBe(false);
  });

  // If this fails: Protective Spirit no longer heals 1d6 + half the paladin level at the end of a turn below half HP.
  it("mends with Protective Spirit", () => {
    const { ctx, s, p } = fight("Oath of Redemption", 15, ["Ogre"]);
    p.hp = 20;
    subTurnEnd(ctx, s, p);
    expect(p.hp).toBeGreaterThanOrEqual(20 + 1 + 7);
    expect(p.hp).toBeLessThanOrEqual(20 + 6 + 7);
  });

  // If this fails: Emissary of Redemption no longer resists other creatures' damage and pays back half, or keeps protecting against a
  // creature the paladin attacked.
  it("resists and repays damage until the paladin attacks", () => {
    const { ctx, s, p, foes } = fight("Oath of Redemption", 20, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    ogre.hp = ogre.maxHp = 500;
    let hp = p.hp;
    applyDamage(ctx, s, p, 10, "bludgeoning", { source: "Greatclub", by: ogre });
    expect(p.hp).toBe(hp - 5);
    const ohp = ogre.hp;
    subWhenHit(ctx, s, ogre, p, first(ogre), hit(5));
    expect(ogre.hp).toBe(ohp - 2);
    giveTurn(s, p.id);
    resolveAttack(ctx, s, p, ogre, sword(p));
    hp = p.hp;
    applyDamage(ctx, s, p, 10, "bludgeoning", { source: "Greatclub", by: ogre });
    expect(p.hp).toBe(hp - 10);
  });
});

describe("Oath of Glory (TCE p.53)", () => {
  // If this fails: Aura of Alacrity no longer adds 10 ft to the paladin's speed and to an ally starting its turn within 5 ft.
  it("speeds the paladin and an adjacent ally", () => {
    const { ctx, s, p, ally } = fight("Oath of Glory", 7, ["Ogre"], { ally: true });
    expect(p.speed).toBe(40);
    at(ally, 4, 4);
    giveTurn(s, ally.id);
    subTurnStart(ctx, s, ally);
    expect(ally.turn.movement).toBe(40);
    subTurnEnd(ctx, s, ally);
    expect(ally.speed).toBe(30);
    at(ally, 4, 6);
    giveTurn(s, ally.id);
    subTurnStart(ctx, s, ally);
    expect(ally.turn.movement).toBe(30);
  });

  // If this fails: Glorious Defense no longer adds the Charisma modifier to AC when that turns a hit into a miss, or no longer strikes back.
  it("turns a hit aside with Glorious Defense and strikes back", () => {
    const { ctx, s, p, foes } = fight("Oath of Glory", 15, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    ogre.hp = ogre.maxHp = 500;
    expect(p.uses["feat:Glorious Defense"]).toBe(3);
    expect(subAfterRoll(ctx, s, ogre, p, first(ogre), { d20: 15, total: 21, ac: 20, hit: true, crit: false }).add).toBe(-3);
    expect(p.uses["feat:Glorious Defense"]).toBe(2);
    subOnMiss(ctx, s, ogre, p, first(ogre));
    expect(s.log.some((l) => l.text.startsWith(`${p.name} attacks ${ogre.name}`))).toBe(true);
    p.turn.reaction = true;
    expect(subAfterRoll(ctx, s, ogre, p, first(ogre), { d20: 18, total: 24, ac: 20, hit: true, crit: false }).add ?? 0).toBe(0);
  });

  // If this fails: Inspiring Smite no longer hands out 2d8 + paladin level temporary HP after a slot-fuelled Divine Smite.
  it("inspires allies after a Divine Smite", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of Glory", 3, ["Ogre"], { ally: true, seed: "glory-smite" });
    const ogre = foes[0] as Combatant;
    ogre.hp = ogre.maxHp = 500;
    ogre.ac = -50;
    ally.hp = 1;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-auto-inspiring-smite");
    p.flags.push("smite-on");
    const r = resolveAttack(ctx, s, p, ogre, sword(p));
    expect(r.hit).toBe(true);
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
    expect(p.turn.bonus).toBe(false);
    expect(ally.temp).toBeGreaterThanOrEqual(2 + 3);
    expect(ally.temp).toBeLessThanOrEqual(16 + 3);
  });

  // If this fails: Peerless Athlete no longer gives advantage on Athletics and Acrobatics checks (grapples, shoves, escapes).
  it("grapples with advantage as a Peerless Athlete", () => {
    const { ctx, s, p } = fight("Oath of Glory", 3, ["Ogre"]);
    expect(subCheckAdvantage(s, p, "athletics")).toBe(false);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-peerless-athlete");
    expect(subCheckAdvantage(s, p, "athletics")).toBe(true);
    expect(subCheckAdvantage(s, p, "acrobatics")).toBe(true);
    expect(p.uses["feat:Channel Divinity"]).toBe(0);
  });

  // If this fails: Living Legend no longer turns one missed weapon attack per turn into a hit.
  it("turns one miss per turn into a hit with Living Legend", () => {
    const { ctx, s, p, foes } = fight("Oath of Glory", 20, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-living-legend");
    expect(subAfterRoll(ctx, s, p, ogre, sword(p), { d20: 3, total: 12, ac: 15, hit: false, crit: false }).add).toBe(3);
    expect(subAfterRoll(ctx, s, p, ogre, sword(p), { d20: 3, total: 12, ac: 15, hit: false, crit: false }).add ?? 0).toBe(0);
  });
});

describe("Oath of the Watchers (TCE p.54)", () => {
  // If this fails: Aura of the Sentinel no longer adds the proficiency bonus to initiative within 10 ft.
  it("adds proficiency to initiative in the Aura of the Sentinel", () => {
    const { ctx, s, p, ally } = fight("Oath of the Watchers", 7, ["Ogre"], { ally: true });
    expect(subInitiativeAura(ctx, s, ally)).toBe(3);
    expect(subInitiativeAura(ctx, s, p)).toBe(3);
    at(ally, 4, 9);
    expect(subInitiativeAura(ctx, s, ally)).toBe(0);
  });

  // If this fails: Abjure the Extraplanar turns undead (it covers aberrations, celestials, elementals, fey and fiends only), or Watcher's
  // Will no longer gives advantage on mental saves.
  it("abjures fiends but not undead, and steels minds", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of the Watchers", 3, ["Imp", "Zombie"], { ally: true });
    for (const f of foes) failSaves(f);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-abjure-extraplanar");
    expect((foes[0] as Combatant).effects).toContain(`turned@${p.id}`);
    expect((foes[1] as Combatant).effects).not.toContain(`turned@${p.id}`);
    p.uses["feat:Channel Divinity"] = 1;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-watchers-will");
    const info = { dc: 15, against: [], label: "test" };
    expect(subSaveAdvantage(s, ally, "wis", info)).toBe(true);
    expect(subSaveAdvantage(s, p, "cha", info)).toBe(true);
    expect(subSaveAdvantage(s, ally, "dex", info)).toBe(false);
  });

  // If this fails: Mortal Bulwark no longer gives truesight 120 ft and advantage against extraplanar creatures.
  it("becomes a Mortal Bulwark", () => {
    const { ctx, s, p, foes } = fight("Oath of the Watchers", 20, ["Imp", "Goblin"]);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-mortal-bulwark");
    expect(p.senses.truesight).toBe(120);
    expect(attackModifiers(s, p, foes[0] as Combatant, sword(p)).reasons).toContain("+Mortal Bulwark");
    expect(attackModifiers(s, p, foes[1] as Combatant, sword(p)).reasons).not.toContain("+Mortal Bulwark");
  });
});

describe("Oath of the Crown (SCAG p.132)", () => {
  // If this fails: Champion Challenge no longer stops a challenged creature from moving more than 30 ft from the paladin.
  it("holds challenged foes within 30 ft", () => {
    const { ctx, s, p, foes } = fight("Oath of the Crown", 3, ["Goblin"]);
    const goblin = foes[0] as Combatant;
    failSaves(goblin);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-champion-challenge");
    expect(p.turn.bonus).toBe(false);
    giveTurn(s, goblin.id);
    p.turn.reaction = false;
    const r = moveTo(ctx, s, goblin, farCell(s, goblin, p, 35));
    expect(r.stoppedBecause).toContain("Champion Challenge");
    expect(distance(p.pos, goblin.pos)).toBe(30);
  });

  // If this fails: Turn the Tide no longer heals 1d6 + Charisma modifier to allies at half their hit points or less.
  it("heals bloodied allies with Turn the Tide", () => {
    const { ctx, s, p, ally } = fight("Oath of the Crown", 3, ["Goblin"], { ally: true });
    ally.hp = 5;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-turn-the-tide");
    expect(ally.hp).toBeGreaterThanOrEqual(5 + 1 + 3);
    expect(ally.hp).toBeLessThanOrEqual(5 + 6 + 3);
  });

  // If this fails: Divine Allegiance no longer takes an adjacent ally's damage, or reaches allies beyond 5 ft.
  it("takes an adjacent ally's damage with Divine Allegiance", () => {
    const { ctx, s, p, ally, foes } = fight("Oath of the Crown", 7, ["Ogre"], { ally: true });
    at(ally, 4, 4);
    ally.hp = 4;
    const hp = p.hp;
    applyDamage(ctx, s, ally, 8, "bludgeoning", { source: "Greatclub", by: foes[0] });
    expect(ally.hp).toBe(4);
    expect(p.hp).toBe(hp - 8);
    p.turn.reaction = true;
    at(ally, 4, 6);
    applyDamage(ctx, s, ally, 8, "bludgeoning", { source: "Greatclub", by: foes[0] });
    expect(ally.hp).toBe(0);
  });
});

describe("Oath of the Crown at 20th level", () => {
  // If this fails: Exalted Champion no longer gives allies within 30 ft advantage on death saves and Wisdom saves.
  it("rallies allies as an Exalted Champion", () => {
    const { ctx, s, p, ally } = fight("Oath of the Crown", 20, ["Ogre"], { ally: true });
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-exalted-champion");
    expect(subDeathSaveAdvantage(s, ally)).toBe(true);
    expect(subSaveAdvantage(s, ally, "wis", { dc: 15, against: [], label: "test" })).toBe(true);
    at(ally, 4, 13);
    expect(subDeathSaveAdvantage(s, ally)).toBe(false);
  });
});

describe("Oathbreaker (DMG p.97)", () => {
  // If this fails: Aura of Hate no longer adds the Charisma modifier (3) to melee weapon damage of the paladin and of undead nearby.
  it("adds Charisma to melee damage with the Aura of Hate", () => {
    const { ctx, s, p, foes } = fight("Oathbreaker", 7, ["Ogre", "Zombie", "Goblin"]);
    const [ogre, zombie, goblin] = foes as [Combatant, Combatant, Combatant];
    ogre.hp = 100;
    expect(subOnHit(ctx, s, p, ogre, sword(p), hit())).toBe(3);
    expect(ogre.hp).toBe(97);
    at(zombie, 5, 4);
    expect(subOnHit(ctx, s, zombie, p, first(zombie), hit())).toBe(3);
    at(goblin, 5, 4);
    at(zombie, 9, 9);
    expect(subOnHit(ctx, s, goblin, p, first(goblin), hit())).toBe(0);
  });

  // If this fails: Control Undead no longer turns a failed-save undead to the paladin's side, or commands undead of CR >= paladin level.
  it("commands undead below its level", () => {
    const { ctx, s, p, foes } = fight("Oathbreaker", 3, ["Zombie", "Wight"]);
    const [zombie, wight] = foes as [Combatant, Combatant];
    failSaves(zombie); failSaves(wight);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-control-undead", { targetId: wight.id });
    expect(wight.side).toBe("foes");
    p.uses["feat:Channel Divinity"] = 1;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-control-undead", { targetId: zombie.id });
    expect(zombie.side).toBe("party");
  });

  // If this fails: Supernatural Resistance no longer halves nonmagical weapon damage, or halves magical damage.
  it("resists nonmagical weapons with Supernatural Resistance", () => {
    const { ctx, s, p, foes } = fight("Oathbreaker", 15, ["Ogre"]);
    const hp = p.hp;
    applyDamage(ctx, s, p, 10, "bludgeoning", { source: "Greatclub", by: foes[0] });
    expect(p.hp).toBe(hp - 5);
    applyDamage(ctx, s, p, 10, "bludgeoning", { source: "Greatclub", magical: true, by: foes[0] });
    expect(p.hp).toBe(hp - 15);
  });
});

describe("Oathbreaker frightening", () => {
  // If this fails: Dreadful Aspect no longer frightens for 1 minute, or lets a creature repeat the save while within 30 ft.
  it("frightens with Dreadful Aspect, with a new save only beyond 30 ft", () => {
    const { ctx, s, p, foes } = fight("Oathbreaker", 3, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    failSaves(ogre);
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-dreadful-aspect");
    expect(ogre.conditions.find((x) => x.name === "frightened")?.expiresRound).toBe(s.round + 10);
    makeSaves(ogre);
    subTurnEnd(ctx, s, ogre);
    expect(hasCondition(ogre, "frightened")).toBe(true);
    at(ogre, 12, 3);
    subTurnEnd(ctx, s, ogre);
    expect(hasCondition(ogre, "frightened")).toBe(false);
  });

  // If this fails: Dread Lord no longer deals 4d10 psychic to a frightened enemy starting its turn in the aura, or no longer hampers sighted
  // attackers.
  it("torments the frightened as a Dread Lord", () => {
    const { ctx, s, p, ally, foes } = fight("Oathbreaker", 20, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    ogre.hp = ogre.maxHp = 500;
    giveTurn(s, p.id);
    useFeature(ctx, s, p, "sub-dread-lord");
    expect(attackModifiers(s, ogre, ally, first(ogre)).reasons).toContain("-draped in the Dread Lord's shadow");
    subTurnStart(ctx, s, ogre);
    expect(ogre.hp).toBe(500);
    addCondition(ogre, { name: "frightened", sourceId: p.id });
    subTurnStart(ctx, s, ogre);
    expect(ogre.hp).toBeLessThanOrEqual(496);
    expect(ogre.hp).toBeGreaterThanOrEqual(460);
  });
});

describe("paladin companions", () => {
  // If this fails: an oath companion's AI crashes or stalls a fight (every oath at 20th level fights a mixed group to the end).
  it("plays every oath through a fight", () => {
    for (const oath of ["Oath of Devotion", "Oath of the Ancients", "Oath of Vengeance", "Oath of Conquest", "Oath of Redemption", "Oath of Glory", "Oath of the Watchers", "Oath of the Crown", "Oathbreaker"]) {
      const pc = hero("Paladin", oath, 20, GEAR, STATS);
      pc.companion = true;
      const ctx = { data, rng: createRng(`ai-${oath}`) };
      const s = startCombat(ctx, [pc], ["Ogre Zombie", "Imp", "Ogre", "Ghoul"].map((m) => data.monsters.require(m)), {
        placement: { party: [{ x: 3, y: 3 }], foes: [{ x: 6, y: 3 }, { x: 6, y: 5 }, { x: 7, y: 2 }, { x: 8, y: 4 }] },
      });
      runFight(ctx, s);
      expect(s.over, oath).toBeTruthy();
    }
  });
});
