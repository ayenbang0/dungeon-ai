import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, addCondition, applyDamage, currentActor, endTurn, resolveAttack, rollSave } from "../src/engine/combat.js";
import { playAiTurn } from "../src/engine/ai.js";
import { armorClass } from "../src/engine/character.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import type { Rng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { SURGE_TABLE, chooseDragonAncestor } from "../src/engine/subclass/sorcerer.js";
import { teleportBlock } from "../src/engine/subclass/sorcerer/common.js";
import { arena, data, giveTurn, hero } from "./subclass-helpers.js";

const SORC = { str: 8, dex: 14, con: 14, int: 10, wis: 12, cha: 16 };

/** Every die shows `v` (clamped to the die): a d20 roll of `v`, a d8 of min(v, 8)... */
function fixedRng(v: number): Rng {
  const rng: Rng = {
    next: () => 0.5,
    int: (min, max) => Math.min(max, Math.max(min, v)),
    pick: (items) => items[0] as never,
    get state() { return 0; },
  };
  return rng;
}
/** Dice show the queued numbers in order (clamped to the die), then `rest`. */
function seqRng(queue: number[], rest: number): Rng {
  const q = [...queue];
  return { ...fixedRng(rest), int: (min, max) => Math.min(max, Math.max(min, q.length ? (q.shift() as number) : rest)) };
}
const byId = (s: CombatState, id: string): Combatant => s.combatants.find((c) => c.id === id) as Combatant;
/** A sorcerer of `sub` at `level` against `foes`, with its turn. */
function fight(sub: string, level: number, foes: string[] = ["Ogre"], gear: string[] = []): { ctx: ReturnType<typeof arena>["ctx"]; s: CombatState; me: Combatant; foe: Combatant } {
  const ch = hero("Sorcerer", sub, level, gear, SORC);
  if (sub === "Draconic Bloodline") chooseDragonAncestor(data, ch, "Red");
  const { ctx, s } = arena([ch], foes, `sorc-${sub}-${level}`);
  giveTurn(s, "p1");
  const me = currentActor(s);
  return { ctx, s, me, foe: byId(s, "m1") };
}
const learn = (c: Combatant, ...spells: string[]): void => { for (const n of spells) if (!c.spells.includes(n)) c.spells.push(n); };

describe("Draconic Bloodline", () => {
  // If this fails: Draconic Resilience's unarmored AC (PHB p.102: 13 + Dex, shield still adds, not with armor) is wrong.
  it("gives an unarmored AC of 13 + Dex, plus a shield, but not over armor", () => {
    const bare = hero("Sorcerer", "Draconic Bloodline", 1, [], SORC);
    expect(armorClass(data, bare)).toBe(13 + 2);
    const shield = hero("Sorcerer", "Draconic Bloodline", 1, ["Shield"], SORC);
    expect(armorClass(data, shield)).toBe(13 + 2 + 2);
    const leather = hero("Sorcerer", "Draconic Bloodline", 1, ["Leather Armor"], SORC);
    expect(armorClass(data, leather)).toBe(11 + 2);
    expect(armorClass(data, hero("Sorcerer", "Wild Magic", 1, [], SORC))).toBe(10 + 2);
  });

  // If this fails: Elemental Affinity (PHB p.102) no longer adds the Charisma modifier to a spell of the ancestor's damage type.
  it("adds Charisma to a fire spell's damage for a red-dragon sorcerer and offers fire resistance for 1 point", () => {
    const { ctx, s, me, foe } = fight("Draconic Bloodline", 6);
    ctx.rng = fixedRng(3);
    learn(me, "Burning Hands");
    foe.hp = foe.maxHp = 200;
    castSpell(ctx, s, me, { spell: "Burning Hands", point: foe.pos });
    // 3d6 all 3s = 9, failed save, + Cha 3 (17).
    expect(200 - foe.hp).toBe(12);
    const row = featureRows(ctx, s, me).find((r) => r.id === "sub-elemental-resist");
    expect(row?.blocked).toBeUndefined();
    const before = me.uses["feat:Sorcery Points"] as number;
    useFeature(ctx, s, me, "sub-elemental-resist");
    expect(me.resist).toContain("fire");
    expect(me.uses["feat:Sorcery Points"]).toBe(before - 1);
  });

  // If this fails: Dragon Wings (PHB p.103) stopped giving a flying speed equal to the walking speed, or works in armor.
  it("sprouts wings for a flying speed equal to the walking speed", () => {
    const { ctx, s, me } = fight("Draconic Bloodline", 14);
    useFeature(ctx, s, me, "sub-dragon-wings");
    expect(me.flying).toBe(true);
    expect(me.flySpeed).toBe(me.speed);
    const armored = fight("Draconic Bloodline", 14, ["Ogre"], ["Leather Armor"]);
    expect(featureRows(armored.ctx, armored.s, armored.me).find((r) => r.id === "sub-dragon-wings")?.blocked).toBeDefined();
  });

  // If this fails: Draconic Presence (PHB p.103) no longer frightens a hostile creature that fails its Wisdom save at its turn start.
  it("frightens a foe that starts its turn in the 60-ft aura and fails its save", () => {
    const { ctx, s, me, foe } = fight("Draconic Bloodline", 18);
    useFeature(ctx, s, me, "sub-draconic-presence-fear");
    expect(me.concentration?.spell).toBe("Draconic Presence");
    ctx.rng = fixedRng(2);
    endTurn(ctx, s);
    while (currentActor(s).id !== foe.id) endTurn(ctx, s);
    expect(foe.conditions.some((c) => c.name === "frightened" && c.sourceId === me.id)).toBe(true);
  });
});

describe("Wild Magic", () => {
  // If this fails: the Wild Magic Surge table (PHB p.104) lost or gained entries: 50 two-number bands from 01 to 00.
  it("has the full surge table, each band two numbers wide", () => {
    expect(SURGE_TABLE).toHaveLength(50);
    expect(SURGE_TABLE.map((e) => e.at)).toEqual(Array.from({ length: 50 }, (_, i) => i * 2 + 1));
    // Fireball, regain sorcery points, 2d10 healing and the extra action are among the rolls the engine plays out.
    for (const at of [7, 39, 81, 99]) expect(SURGE_TABLE.find((e) => e.at === at)?.applied).toBe(true);
  });

  // If this fails: Tides of Chaos (PHB p.103) no longer gives advantage, or a later 1st-level spell no longer surges and returns it.
  it("Tides of Chaos gives advantage once, and the next leveled spell surges and restores it", () => {
    const { ctx, s, me, foe } = fight("Wild Magic", 3, ["Ogre"], ["Dagger"]);
    foe.hp = foe.maxHp = 300;
    useFeature(ctx, s, me, "sub-tides");
    const dagger = me.attacks.find((a) => a.name === "Dagger");
    expect(dagger).toBeDefined();
    resolveAttack(ctx, s, me, foe, dagger as NonNullable<typeof dagger>);
    expect(me.uses["feat:Tides of Chaos"]).toBe(0);
    expect(s.log.some((l) => /Tides of Chaos/.test(l.text))).toBe(true);
    learn(me, "Magic Missile");
    me.turn.action = true;
    castSpell(ctx, s, me, { spell: "Magic Missile", targetIds: [foe.id] });
    expect(s.log.some((l) => /Wild Magic Surge/i.test(l.text))).toBe(true);
    expect(me.uses["feat:Tides of Chaos"]).toBe(1);
  });

  // If this fails: Bend Luck (PHB p.103) stopped turning an ally's near miss into a hit for 2 sorcery points and the reaction.
  it("Bend Luck adds a d4 to an ally's attack that missed by 3 or less", () => {
    const ch = hero("Sorcerer", "Wild Magic", 6, [], SORC);
    const ally = hero("Fighter", "Champion", 6, ["Longsword"]);
    ally.id = "f";
    const { ctx, s } = arena([ally, ch], ["Ogre"], "bend");
    const fighter = byId(s, "p1"), me = byId(s, "p2"), foe = byId(s, "m1");
    giveTurn(s, "p1");
    const sword = fighter.attacks.find((a) => a.name === "Longsword") as NonNullable<Combatant["attacks"][number]>;
    // d20 of 4 (d4 of 4): misses by 2 against AC (4 + to-hit + 2), and Bend Luck's 4 makes it.
    ctx.rng = fixedRng(4);
    foe.ac = 4 + sword.toHit + 2;
    foe.hp = foe.maxHp = 300;
    const points = me.uses["feat:Sorcery Points"] as number;
    const r = resolveAttack(ctx, s, fighter, foe, sword);
    expect(r.hit).toBe(true);
    expect(me.uses["feat:Sorcery Points"]).toBe(points - 2);
    expect(me.turn.reaction).toBe(false);
  });
});

describe("Divine Soul", () => {
  // If this fails: Favored by the Gods (XGtE p.50) stopped adding 2d4 to a failed attack roll, or can be used twice per rest.
  it("Favored by the Gods turns a miss by 5 or less into a hit once", () => {
    const { ctx, s, me, foe } = fight("Divine Soul", 1, ["Ogre"], ["Dagger"]);
    const dagger = me.attacks.find((a) => a.name === "Dagger") as NonNullable<Combatant["attacks"][number]>;
    ctx.rng = fixedRng(5);
    // d20 of 5 misses by 4; 2d4 (4 + 4) makes it.
    foe.ac = 5 + dagger.toHit + 4;
    foe.hp = foe.maxHp = 300;
    expect(resolveAttack(ctx, s, me, foe, dagger).hit).toBe(true);
    expect(me.uses["feat:Favored by the Gods"]).toBe(0);
    me.turn.action = true;
    expect(resolveAttack(ctx, s, me, foe, dagger).hit).toBe(false);
  });

  // If this fails: Empowered Healing (XGtE p.51) stopped rerolling low healing dice for 1 sorcery point.
  it("Empowered Healing rerolls a low healing die for 1 sorcery point", () => {
    const { ctx, s, me } = fight("Divine Soul", 6);
    learn(me, "Cure Wounds");
    me.hp = 1;
    const before = me.uses["feat:Sorcery Points"] as number;
    // Cure Wounds 1d8 + Cha 3: the die shows 1, rerolled to 8.
    ctx.rng = seqRng([1, 8], 4);
    castSpell(ctx, s, me, { spell: "Cure Wounds", targetIds: [me.id] });
    expect(me.hp).toBe(1 + 8 + 3);
    expect(me.uses["feat:Sorcery Points"]).toBe(before - 1);
  });

  // If this fails: Unearthly Recovery (XGtE p.50) no longer heals half the maximum hit points when below half.
  it("Unearthly Recovery heals half the hit point maximum below half", () => {
    const { ctx, s, me } = fight("Divine Soul", 18);
    me.hp = 10;
    useFeature(ctx, s, me, "sub-unearthly-recovery");
    expect(me.hp).toBe(10 + Math.floor(me.maxHp / 2));
    expect(me.uses["feat:Unearthly Recovery"]).toBe(0);
  });
});

describe("Shadow Magic", () => {
  // If this fails: Strength of the Grave (XGtE p.51: Cha save DC 5 + damage, not radiant or a critical hit) is wrong.
  it("Strength of the Grave keeps the sorcerer at 1 HP on a Charisma save, not against radiant damage", () => {
    const { ctx, s, me } = fight("Shadow Magic", 3);
    expect(me.senses.darkvision).toBe(120);
    ctx.rng = fixedRng(20);
    me.hp = 4;
    applyDamage(ctx, s, me, 10, "slashing");
    expect(me.hp).toBe(1);
    expect(me.uses["feat:Strength of the Grave"]).toBe(0);
    const again = fight("Shadow Magic", 3);
    again.ctx.rng = fixedRng(20);
    again.me.hp = 4;
    applyDamage(again.ctx, again.s, again.me, 10, "radiant");
    expect(again.me.hp).toBe(0);
  });

  // If this fails: Umbral Form (XGtE p.51) stopped costing 6 points or stopped halving all damage but force and radiant.
  it("Umbral Form resists all damage except force and radiant", () => {
    const { ctx, s, me } = fight("Shadow Magic", 18);
    me.hp = me.maxHp = 100;
    const before = me.uses["feat:Sorcery Points"] as number;
    useFeature(ctx, s, me, "sub-umbral-form");
    expect(me.uses["feat:Sorcery Points"]).toBe(before - 6);
    applyDamage(ctx, s, me, 10, "fire");
    expect(me.hp).toBe(95);
    applyDamage(ctx, s, me, 10, "force");
    expect(me.hp).toBe(85);
  });
});

describe("Storm Sorcery", () => {
  // If this fails: Heart of the Storm (XGtE p.52: half the sorcerer level to foes within 10 ft) or its resistances are wrong.
  it("Heart of the Storm strikes nearby foes when a thunder spell is cast and resists lightning and thunder", () => {
    const { ctx, s, me, foe } = fight("Storm Sorcery", 6);
    expect(me.resist).toEqual(expect.arrayContaining(["lightning", "thunder"]));
    learn(me, "Thunderwave");
    foe.hp = foe.maxHp = 300;
    ctx.rng = fixedRng(20);
    castSpell(ctx, s, me, { spell: "Thunderwave", point: foe.pos });
    // Thunderwave: the Ogre saves (d20 of 20), so half of 2d8 (8 + 8) = 8; then 3 lightning from Heart of the Storm.
    expect(300 - foe.hp).toBe(8 + 3);
    expect(featureRows(ctx, s, me).find((r) => r.id === "sub-tempest")?.blocked).toBeUndefined();
  });

  // If this fails: Tempestuous Magic (XGtE p.52) no longer lets the sorcerer fly 10 ft after a spell without provoking.
  it("Tempestuous Magic flies 10 ft after a 1st-level spell without an opportunity attack", () => {
    const { ctx, s, me, foe } = fight("Storm Sorcery", 1);
    learn(me, "Thunderwave");
    foe.hp = foe.maxHp = 300;
    // The Ogre saves (d20 of 20), so it stays next to the sorcerer.
    ctx.rng = fixedRng(20);
    castSpell(ctx, s, me, { spell: "Thunderwave", point: foe.pos });
    const dest = [{ x: me.pos.x - 2, y: me.pos.y }, { x: me.pos.x - 2, y: me.pos.y + 1 }, { x: me.pos.x - 2, y: me.pos.y - 1 }, { x: me.pos.x, y: me.pos.y + 2 }]
      .find((p) => teleportBlock(s, me, p, 10) === undefined) as { x: number; y: number };
    expect(dest).toBeDefined();
    expect(Math.max(Math.abs(foe.pos.x - me.pos.x), Math.abs(foe.pos.y - me.pos.y))).toBe(1);
    useFeature(ctx, s, me, "sub-tempest", { point: dest });
    expect(me.pos).toEqual(dest);
    expect(foe.turn.reaction).toBe(true);
    expect(me.turn.bonus).toBe(false);
    expect(featureRows(ctx, s, me).some((r) => r.id === "sub-tempest")).toBe(false);
  });

  // If this fails: Storm's Fury (XGtE p.53: lightning equal to the sorcerer level, Str save or pushed 20 ft) is wrong.
  it("Storm's Fury shocks a melee attacker and hurls it 20 ft on a failed save", () => {
    const { ctx, s, me, foe } = fight("Storm Sorcery", 14);
    giveTurn(s, foe.id);
    me.hp = me.maxHp = 300;
    foe.hp = foe.maxHp = 300;
    ctx.rng = fixedRng(19);
    const club = foe.attacks.find((a) => a.kind === "attack" && a.melee) as NonNullable<Combatant["attacks"][number]>;
    me.ac = 5;
    const start = { ...foe.pos };
    // A d20 of 19 hits; the Ogre's Strength save (19 + 4) beats the DC, so try again with a low save.
    resolveAttack(ctx, s, foe, me, club);
    expect(300 - foe.hp).toBe(14);
    expect(foe.pos).toEqual(start);
    me.turn.reaction = true;
    ctx.rng = fixedRng(2);
    foe.ac = 30;
    me.ac = 1;
    resolveAttack(ctx, s, foe, me, club);
    expect(300 - foe.hp).toBe(28);
    expect(Math.max(Math.abs(foe.pos.x - me.pos.x), Math.abs(foe.pos.y - me.pos.y)) * 5).toBe(5 + 20);
  });

  // If this fails: Wind Soul (XGtE p.53) stopped giving immunity to lightning and thunder and a 60 ft flying speed.
  it("Wind Soul makes the sorcerer immune to lightning and thunder with a 60 ft fly speed", () => {
    const { me } = fight("Storm Sorcery", 18);
    expect(me.immune).toEqual(expect.arrayContaining(["lightning", "thunder"]));
    expect(me.flySpeed).toBe(60);
    expect(me.flying).toBe(true);
  });
});

describe("Aberrant Mind", () => {
  // If this fails: an Aberrant Mind companion stopped using Warping Implosion when foes crowd it and no ally would be caught.
  it("a crowded companion uses Warping Implosion", () => {
    const { ctx, s, me } = fight("Aberrant Mind", 18, ["Ogre", "Ogre"]);
    for (const c of s.combatants) if (c.id !== me.id) c.hp = c.maxHp = 300;
    me.kind = "companion";
    const from = { ...me.pos };
    playAiTurn(ctx, s);
    expect(me.uses["feat:Warping Implosion"]).toBe(0);
    expect(me.pos).not.toEqual(from);
  });

  // If this fails: Psychic Defenses (TCE p.67) lost the psychic resistance or the advantage on saves against fear and charm.
  it("Psychic Defenses resist psychic damage and give advantage against being frightened", () => {
    const { ctx, s, me } = fight("Aberrant Mind", 6);
    expect(me.resist).toContain("psychic");
    ctx.rng = { ...fixedRng(1), int: (() => { let n = 0; return (min: number, max: number) => Math.min(max, Math.max(min, n++ === 0 ? 1 : 18)); })() };
    const r = rollSave(ctx, s, me, "wis", 15, { against: ["frightened"] });
    expect(r.success).toBe(true);
  });

  // If this fails: Psionic Sorcery (TCE p.67) stopped paying sorcery points equal to the spell's level instead of a slot.
  it("Psionic Sorcery casts Dissonant Whispers for 1 sorcery point and no slot", () => {
    const { ctx, s, me, foe } = fight("Aberrant Mind", 6);
    const slots = [...me.slots];
    const before = me.uses["feat:Sorcery Points"] as number;
    useFeature(ctx, s, me, "sub-psionic:Dissonant Whispers", { targetId: foe.id });
    expect(me.slots).toEqual(slots);
    expect(me.uses["feat:Sorcery Points"]).toBe(before - 1);
    expect(me.turn.action).toBe(false);
  });

  // If this fails: Warping Implosion (TCE p.67: 120 ft teleport, Str save, 3d10 force and pulled in) is wrong.
  it("Warping Implosion teleports and drags a foe that fails its save toward the space left", () => {
    const { ctx, s, me, foe } = fight("Aberrant Mind", 18);
    foe.hp = foe.maxHp = 300;
    const from = { ...me.pos };
    let dest: { x: number; y: number } | undefined;
    for (let y = 0; y < s.env.height && !dest; y++) for (let x = 0; x < s.env.width && !dest; x++) {
      if (Math.max(Math.abs(x - from.x), Math.abs(y - from.y)) === 8 && !teleportBlock(s, me, { x, y }, 120)) dest = { x, y };
    }
    ctx.rng = fixedRng(5);
    useFeature(ctx, s, me, "sub-warping-implosion", { point: dest });
    expect(me.pos).toEqual(dest);
    // 3d10 of 5s = 15 force on a failed save (d20 of 5).
    expect(300 - foe.hp).toBe(15);
    expect(foe.pos).toEqual(from);
    expect(me.uses["feat:Warping Implosion"]).toBe(0);
  });
});

describe("Clockwork Soul", () => {
  // If this fails: a Clockwork Soul companion no longer wards someone with Bastion of Law or enters its Trance of Order in a fight.
  it("a companion wards itself and enters the trance on its own", () => {
    const { ctx, s, me } = fight("Clockwork Soul", 14);
    me.kind = "companion";
    playAiTurn(ctx, s);
    expect(me.effects).toContain(`bastion:5@${me.id}`);
    expect(me.effects.some((e) => e.startsWith("trance-until:"))).toBe(true);
  });

  // If this fails: Restore Balance (TCE p.68) no longer cancels a foe's advantage with the sorcerer's reaction.
  it("Restore Balance cancels a foe's advantage on an attack", () => {
    const { ctx, s, me, foe } = fight("Clockwork Soul", 1);
    giveTurn(s, foe.id);
    addCondition(me, { name: "prone", sourceId: foe.id });
    const club = foe.attacks.find((a) => a.kind === "attack" && a.melee) as NonNullable<Combatant["attacks"][number]>;
    const uses = me.uses["feat:Restore Balance"] as number;
    expect(uses).toBe(2);
    resolveAttack(ctx, s, foe, me, club);
    expect(me.uses["feat:Restore Balance"]).toBe(1);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Bastion of Law (TCE p.68) stopped soaking damage with its d8s.
  it("Bastion of Law wards an ally with d8s that absorb damage", () => {
    const { ctx, s, me } = fight("Clockwork Soul", 6);
    me.hp = me.maxHp = 100;
    useFeature(ctx, s, me, "sub-bastion:3", { targetId: me.id });
    ctx.rng = fixedRng(6);
    // 10 damage spends ceil(10 / 4.5) = 3 dice of 6 each: all of it absorbed.
    applyDamage(ctx, s, me, 10, "slashing");
    expect(me.hp).toBe(100);
    expect(me.effects.some((e) => e.startsWith("bastion:"))).toBe(false);
  });

  // If this fails: Trance of Order (TCE p.69) no longer treats a d20 of 9 or lower as a 10 on saves and attacks.
  it("Trance of Order counts a low d20 as a 10", () => {
    const { ctx, s, me, foe } = fight("Clockwork Soul", 14, ["Ogre"], ["Dagger"]);
    useFeature(ctx, s, me, "sub-trance");
    ctx.rng = fixedRng(1);
    // A natural 1 counts as 10: Con save +7 (Con 15, proficiency 5) makes DC 17 but not DC 18.
    expect(rollSave(ctx, s, me, "con", 17).success).toBe(true);
    expect(rollSave(ctx, s, me, "con", 18).success).toBe(false);
    const dagger = me.attacks.find((a) => a.name === "Dagger") as NonNullable<Combatant["attacks"][number]>;
    foe.ac = 10 + dagger.toHit;
    foe.hp = foe.maxHp = 300;
    expect(resolveAttack(ctx, s, me, foe, dagger).hit).toBe(true);
  });

  // If this fails: Clockwork Cavalcade (TCE p.69) stopped restoring up to 100 hit points among allies in the cube.
  it("Clockwork Cavalcade restores up to 100 hit points among allies", () => {
    const { ctx, s, me } = fight("Clockwork Soul", 18);
    me.maxHp = 150;
    me.hp = 20;
    useFeature(ctx, s, me, "sub-cavalcade", { point: { x: me.pos.x - 3, y: me.pos.y } });
    expect(me.hp).toBe(120);
    expect(me.uses["feat:Clockwork Cavalcade"]).toBe(0);
  });
});
