/** Warlock subclass features in a fight (src/engine/subclass/warlock.ts). */
import { describe, expect, it } from "vitest";
import {
  type AttackOption, type Combatant, type CombatState, applyDamage, attackModifiers, beginTurn, currentActor, endTurn, effectiveSpeed, hasCondition, resolveAttack, rollSave,
} from "../src/engine/combat.js";
import { playAiTurn } from "../src/engine/ai.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import type { Rng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { type Ctx, arena, characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

const WARLOCK = { str: 10, dex: 14, con: 14, int: 10, wis: 12, cha: 16 };

/** Open, lit floor: these tests are about the features, not about sight lines. */
function openGround(s: CombatState): void { s.env.ambient = "bright"; s.env.weather = "clear"; s.env.cells = s.env.cells.map(() => "floor"); s.env.revision += 1; }
/** The next dice come out as `values` (each die rolled takes the next one); after that the seeded stream goes on. */
function script(ctx: Ctx, values: number[]): void {
  const base = ctx.rng;
  const queue = [...values];
  const rng: Rng = {
    next: () => base.next(),
    int(min, max) {
      if (queue.length === 0) return base.int(min, max);
      const v = queue.shift() as number;
      if (v < min || v > max) throw new Error(`scripted ${v} outside ${min}..${max}`);
      return v;
    },
    pick: (items) => base.pick(items),
    get state() { return base.state; },
  };
  ctx.rng = rng;
}
function fight(subclass: string, level: number, foes: string[], seed: string, gear: string[] = []): { ctx: Ctx; s: CombatState; me: Combatant; foes: Combatant[] } {
  const { ctx, s } = arena([hero("Warlock", subclass, level, gear, WARLOCK)], foes, seed);
  openGround(s);
  giveTurn(s, "p1");
  const me = currentActor(s);
  return { ctx, s, me, foes: s.combatants.filter((c) => c.side === "foes") };
}
const by = (s: CombatState, id: string): Combatant => s.combatants.find((c) => c.id === id) as Combatant;
/** A plain monster weapon attack for driving reactions. */
const claw = (toHit: number): AttackOption => ({ name: "Claw", kind: "attack", melee: true, ranged: false, reach: 5, rangeNormal: 0, rangeLong: 0, toHit, damage: [{ dice: "1d6", type: "slashing" }], magical: false });

describe("The Fiend (PHB p.109-110)", () => {
  // If this fails: Dark One's Blessing no longer grants Cha modifier + warlock level temporary hit points on a kill.
  it("grants Cha + warlock level temporary hit points when the warlock drops a foe", () => {
    const { ctx, s, me, foes } = fight("The Fiend", 5, ["Goblin"], "fiend-bless");
    applyDamage(ctx, s, foes[0] as Combatant, 50, "fire", { by: me });
    expect(me.temp).toBe(3 + 5);
  });

  // If this fails: Dark One's Own Luck stopped adding a d10 to a failed save, or stopped being once per short rest.
  it("adds a d10 to a failed saving throw once per short rest", () => {
    const { ctx, s, me } = fight("The Fiend", 6, ["Goblin"], "fiend-luck");
    script(ctx, [8, 4]); // d20 8 + Wis 1 + proficiency 3 = 12 vs DC 14; the d10 adds 4
    const r = rollSave(ctx, s, me, "wis", 14);
    expect(r.success).toBe(true);
    expect(r.total).toBe(16);
    expect(me.uses["feat:Dark One's Own Luck"]).toBe(0);
    script(ctx, [8]);
    expect(rollSave(ctx, s, me, "wis", 14).success).toBe(false);
  });

  // If this fails: Hurl Through Hell no longer banishes until the end of the warlock's next turn and then deals 10d10 psychic.
  it("hurls a hit creature away until the end of the warlock's next turn, then deals 10d10 psychic", () => {
    const { ctx, s, me, foes } = fight("The Fiend", 14, ["Ogre", "Goblin"], "fiend-hurl", ["Dagger"]);
    const ogre = foes[0] as Combatant;
    useFeature(ctx, s, me, "sub-hurl-through-hell");
    script(ctx, [15, 3]);
    expect(resolveAttack(ctx, s, me, ogre, me.attacks.find((a) => a.name === "Dagger") as AttackOption).hit).toBe(true);
    expect(ogre.flags).toContain("banished");
    expect(hasCondition(ogre, "incapacitated")).toBe(true);
    expect(me.uses["feat:Hurl Through Hell"]).toBe(0);
    const hp = ogre.hp;
    endTurn(ctx, s); // the turn it was hurled: it stays away
    expect(ogre.flags).toContain("banished");
    s.round += 1;
    giveTurn(s, "p1");
    script(ctx, [5, 5, 5, 5, 5, 5, 5, 5, 5, 5]);
    endTurn(ctx, s);
    expect(ogre.flags).not.toContain("banished");
    expect(hasCondition(ogre, "incapacitated")).toBe(false);
    expect(ogre.hp).toBe(hp - 50);
    expect(ogre.pos).toEqual({ x: 5, y: 3 });
  });

  // If this fails: a companion fiend warlock hurls the last foe away, which would end the fight before it returns.
  it("never hurls the last foe standing", () => {
    const { ctx, s, me, foes } = fight("The Fiend", 14, ["Ogre"], "fiend-last", ["Dagger"]);
    useFeature(ctx, s, me, "sub-hurl-through-hell");
    script(ctx, [15, 3]);
    resolveAttack(ctx, s, me, foes[0] as Combatant, me.attacks.find((a) => a.name === "Dagger") as AttackOption);
    expect(foes[0]?.flags).not.toContain("banished");
    expect(me.uses["feat:Hurl Through Hell"]).toBe(1);
  });
});

describe("The Hexblade (XGtE p.55-56)", () => {
  // If this fails: Hex Warrior no longer gives martial proficiency and Charisma attacks with the main-hand weapon.
  it("attacks with Charisma and proficiency with a martial main-hand weapon", () => {
    const ch = hero("Warlock", "The Hexblade", 1, ["Longsword"], WARLOCK);
    const c = characterCombatant(data, ch, "p1", { x: 0, y: 0 });
    const sword = c.attacks.find((a) => a.name === "Longsword") as AttackOption;
    expect(sword.toHit).toBe(3 + 2);
    expect(sword.damage[0]?.dice).toBe("1d10+3"); // versatile, both hands free
    expect(sword.ability).toBe("cha");
    const plain = characterCombatant(data, hero("Warlock", "The Fiend", 1, ["Longsword"], WARLOCK), "p1", { x: 0, y: 0 }).attacks.find((a) => a.name === "Longsword") as AttackOption;
    expect(plain.toHit).toBe(0);
  });

  // If this fails: Hexblade's Curse lost its +proficiency damage, its 19-20 critical range or its heal on the target's death.
  it("curses a foe: +PB damage, crits on 19, and heals level + Cha when it dies", () => {
    const { ctx, s, me, foes } = fight("The Hexblade", 5, ["Ogre"], "hex-curse", ["Longsword"]);
    const ogre = foes[0] as Combatant;
    useFeature(ctx, s, me, "sub-hexblade-curse", { targetId: ogre.id });
    expect(me.turn.bonus).toBe(false);
    expect(me.uses["feat:Hexblade's Curse"]).toBe(0);
    const sword = me.attacks.find((a) => a.name === "Longsword") as AttackOption;
    script(ctx, [19, 6, 6]); // a 19 crits: 2d10+3, then +3 for the curse
    const r = resolveAttack(ctx, s, me, ogre, sword);
    expect(r.crit).toBe(true);
    expect(ogre.maxHp - ogre.hp).toBe(6 + 6 + 3 + 3);
    me.hp = 10;
    applyDamage(ctx, s, ogre, 500, "force", { by: me });
    expect(me.hp).toBe(10 + 5 + 3);
  });

  // If this fails: Armor of Hexes no longer turns a cursed creature's hit into a miss on a d6 of 4 or more.
  it("makes the cursed creature's hit miss on a 4+ (Armor of Hexes)", () => {
    const { ctx, s, me, foes } = fight("The Hexblade", 10, ["Ogre"], "hex-armor");
    const ogre = foes[0] as Combatant;
    useFeature(ctx, s, me, "sub-hexblade-curse", { targetId: ogre.id });
    const hp = me.hp;
    script(ctx, [15, 4]);
    expect(resolveAttack(ctx, s, ogre, me, claw(5)).hit).toBe(false);
    expect(me.hp).toBe(hp);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Master of Hexes no longer moves the curse to a new creature when the cursed one dies.
  it("moves the curse to another creature within 30 ft (Master of Hexes)", () => {
    const { ctx, s, me, foes } = fight("The Hexblade", 14, ["Goblin", "Ogre"], "hex-master");
    const [goblin, ogre] = foes as [Combatant, Combatant];
    useFeature(ctx, s, me, "sub-hexblade-curse", { targetId: goblin.id });
    applyDamage(ctx, s, goblin, 100, "force", { by: me });
    expect(ogre.effects.some((e) => e.startsWith(`hexblade-curse@${me.id}:`))).toBe(true);
    expect(me.hp).toBe(me.maxHp);
  });
});

describe("Hexblade's Curse on spells and companions", () => {
  // If this fails: a cursed creature no longer takes a critical hit from the hexblade's spell attack on a 19, or +PB spell damage.
  it("makes a spell attack crit on 19 and adds the proficiency bonus to its damage", () => {
    const { ctx, s, me, foes } = fight("The Hexblade", 1, ["Ogre"], "hex-blast");
    const ogre = foes[0] as Combatant;
    ogre.pos = { x: 9, y: 3 }; // out of reach: no disadvantage on the ranged attack
    me.spells.push("Eldritch Blast");
    useFeature(ctx, s, me, "sub-hexblade-curse", { targetId: ogre.id });
    script(ctx, [19, 4, 5]);
    castSpell(ctx, s, me, { spell: "Eldritch Blast", targetIds: [ogre.id] });
    expect(ogre.maxHp - ogre.hp).toBe(4 + 5 + 2);
  });

  // If this fails: a hexblade companion no longer lays its curse on the toughest foe before attacking.
  it("has a companion hexblade curse the foe with the most hit points", () => {
    const { ctx, s, me, foes } = fight("The Hexblade", 5, ["Goblin", "Ogre"], "hex-ai", ["Longsword"]);
    me.kind = "companion";
    playAiTurn(ctx, s);
    expect((foes[1] as Combatant).effects.some((e) => e.startsWith(`hexblade-curse@${me.id}:`))).toBe(true);
    expect(me.uses["feat:Hexblade's Curse"]).toBe(0);
  });
});

describe("The Archfey (PHB p.109)", () => {
  // If this fails: Fey Presence no longer frightens the creatures in the cube until the end of the warlock's next turn.
  it("frightens creatures in a 10-foot cube until the end of the warlock's next turn", () => {
    const { ctx, s, me, foes } = fight("The Archfey", 1, ["Goblin", "Goblin"], "fey-presence");
    const [a, b] = foes as [Combatant, Combatant];
    a.pos = { x: 5, y: 3 }; b.pos = { x: 5, y: 4 };
    script(ctx, [1, 1]);
    useFeature(ctx, s, me, "sub-fey-presence", { point: { x: 6, y: 4 } });
    expect(hasCondition(a, "frightened") && hasCondition(b, "frightened")).toBe(true);
    expect(me.turn.action).toBe(false);
    endTurn(ctx, s);
    expect(hasCondition(a, "frightened")).toBe(true);
    s.round += 1;
    giveTurn(s, "p1");
    endTurn(ctx, s);
    expect(hasCondition(a, "frightened") || hasCondition(b, "frightened")).toBe(false);
  });

  // If this fails: Misty Escape no longer teleports the bloodied warlock away, invisible, with its reaction.
  it("teleports away invisible when hurt below half (Misty Escape)", () => {
    const { ctx, s, me, foes } = fight("The Archfey", 10, ["Ogre"], "fey-misty");
    const from = { ...me.pos };
    applyDamage(ctx, s, me, me.hp - 5, "slashing", { by: foes[0] });
    expect(me.pos).not.toEqual(from);
    expect(hasCondition(me, "invisible")).toBe(true);
    expect(me.turn.reaction).toBe(false);
    expect(me.uses["feat:Misty Escape"]).toBe(0);
    expect(me.conditionImmune).toContain("charmed"); // Beguiling Defenses
  });

  // If this fails: Dark Delirium no longer holds the creature with the warlock's concentration, or no longer ends when it is hurt.
  it("frightens one creature on the warlock's concentration until it takes damage (Dark Delirium)", () => {
    const { ctx, s, me, foes } = fight("The Archfey", 14, ["Ogre"], "fey-delirium");
    const ogre = foes[0] as Combatant;
    script(ctx, [2]);
    useFeature(ctx, s, me, "sub-dark-delirium", { targetId: ogre.id });
    expect(hasCondition(ogre, "frightened")).toBe(true);
    expect(me.concentration?.spell).toBe("Dark Delirium");
    applyDamage(ctx, s, ogre, 3, "fire", { by: me });
    expect(hasCondition(ogre, "frightened")).toBe(false);
    expect(me.concentration).toBeUndefined();
  });
});

describe("The Great Old One (PHB p.110)", () => {
  // If this fails: Entropic Ward no longer imposes disadvantage, or a warded miss no longer grants advantage on the next attack.
  it("imposes disadvantage and, on a miss, grants advantage on the warlock's next attack (Entropic Ward)", () => {
    const { ctx, s, me, foes } = fight("The Great Old One", 6, ["Ogre"], "goo-ward");
    const ogre = foes[0] as Combatant;
    script(ctx, [18, 2]);
    expect(resolveAttack(ctx, s, ogre, me, claw(6)).hit).toBe(false);
    expect(me.uses["feat:Entropic Ward"]).toBe(0);
    expect(me.turn.reaction).toBe(false);
    expect(attackModifiers(s, me, ogre, claw(5)).advantage).toBe(true);
  });

  // If this fails: Thought Shield no longer halves psychic damage and deals the same damage back to the source.
  it("resists psychic damage and turns it back on the source (Thought Shield)", () => {
    const { ctx, s, me, foes } = fight("The Great Old One", 10, ["Ogre"], "goo-shield");
    const ogre = foes[0] as Combatant;
    applyDamage(ctx, s, me, 11, "psychic", { by: ogre });
    expect(me.maxHp - me.hp).toBe(5);
    expect(ogre.maxHp - ogre.hp).toBe(5);
  });
});

describe("The Celestial (XGtE p.55)", () => {
  // If this fails: Healing Light no longer spends up to Cha modifier d6s from its 1 + level pool.
  it("heals with up to Cha modifier d6 from the pool (Healing Light)", () => {
    const { ctx, s, me } = fight("The Celestial", 6, ["Ogre"], "cel-light");
    expect(me.uses["feat:Healing Light"]).toBe(7);
    me.hp = 5;
    expect(featureRows(ctx, s, me).filter((r) => r.id.startsWith("sub-healing-light-")).map((r) => r.id)).toEqual(["sub-healing-light-1", "sub-healing-light-2", "sub-healing-light-3"]);
    script(ctx, [4, 5, 6]);
    useFeature(ctx, s, me, "sub-healing-light-3", { targetId: me.id });
    expect(me.hp).toBe(20);
    expect(me.uses["feat:Healing Light"]).toBe(4);
    expect(me.turn.bonus).toBe(false);
    expect(me.spells).toEqual(expect.arrayContaining(["Light", "Sacred Flame"]));
  });

  // If this fails: Radiant Soul no longer adds the Cha modifier to a radiant spell's damage, or lost its radiant resistance.
  it("adds Cha to radiant spell damage and resists radiant (Radiant Soul)", () => {
    const { ctx, s, me, foes } = fight("The Celestial", 6, ["Ogre"], "cel-soul");
    const ogre = foes[0] as Combatant;
    const hp = ogre.hp;
    script(ctx, [7, 2, 1]); // Sacred Flame is 2d8 from 5th level; the Ogre's Dex save: 1
    castSpell(ctx, s, me, { spell: "Sacred Flame", targetIds: [ogre.id] });
    expect(hp - ogre.hp).toBe(7 + 2 + 3);
    expect(me.resist).toContain("radiant");
  });

  // If this fails: Searing Vengeance no longer brings the dying warlock back at half HP with a radiant, blinding burst.
  it("springs back at half HP instead of a death save and sears nearby foes (Searing Vengeance)", () => {
    const { ctx, s, me, foes } = fight("The Celestial", 14, ["Ogre"], "cel-vengeance");
    const ogre = foes[0] as Combatant;
    endTurn(ctx, s);
    me.hp = 0;
    me.conditions.push({ name: "unconscious" }, { name: "prone" });
    s.turnIndex = (s.order.indexOf("p1") - 1 + s.order.length) % s.order.length;
    script(ctx, [5, 6]);
    endTurnInto(ctx, s, "p1");
    expect(me.hp).toBe(Math.floor(me.maxHp / 2));
    expect(hasCondition(me, "prone")).toBe(false);
    expect(ogre.maxHp - ogre.hp).toBe(5 + 6 + 3);
    expect(hasCondition(ogre, "blinded")).toBe(true);
    expect(me.turn.movement).toBe(effectiveSpeed(me));
    endTurn(ctx, s);
    expect(hasCondition(ogre, "blinded")).toBe(false);
  });
});

describe("Healing Light for companions", () => {
  // If this fails: a celestial companion no longer spends Healing Light on a downed ally.
  it("has a companion celestial heal a downed ally with its bonus action", () => {
    const { ctx, s } = arena([hero("Warlock", "The Celestial", 3, [], WARLOCK), hero("Fighter", undefined, 3)], ["Ogre"], "cel-ai");
    openGround(s);
    giveTurn(s, "p1");
    const me = by(s, "p1"), friend = by(s, "p2");
    me.kind = "companion";
    friend.hp = 0;
    friend.conditions.push({ name: "unconscious" });
    playAiTurn(ctx, s);
    expect(friend.hp).toBeGreaterThan(0);
    expect(me.uses["feat:Healing Light"]).toBeLessThan(4);
  });
});

describe("The Fathomless (TCE p.72-73)", () => {
  // If this fails: Tentacle of the Deeps lost its melee spell attack, its cold damage or its 10-ft speed penalty.
  it("summons a tentacle that strikes for cold damage and slows the target", () => {
    const { ctx, s, me, foes } = fight("The Fathomless", 10, ["Ogre"], "fath-tentacle");
    const ogre = foes[0] as Combatant;
    ogre.pos = { x: 12, y: 3 };
    const speed = effectiveSpeed(ogre);
    script(ctx, [15, 3, 4]);
    useFeature(ctx, s, me, "sub-tentacle", { targetId: ogre.id });
    expect(ogre.maxHp - ogre.hp).toBe(3 + 4);
    expect(effectiveSpeed(ogre)).toBe(speed - 10);
    expect(me.uses["feat:Tentacle of the Deeps"]).toBe(3);
    expect(me.swimSpeed).toBe(40);
    expect(me.resist).toContain("cold");
  });

  // If this fails: Guardian Coil no longer reduces damage near the tentacle by 2d8 at 10th level.
  it("reduces damage to the warlock near the tentacle (Guardian Coil)", () => {
    const { ctx, s, me, foes } = fight("The Fathomless", 10, ["Ogre"], "fath-coil");
    const ogre = foes[0] as Combatant;
    script(ctx, [1]); // the summoning attack misses
    useFeature(ctx, s, me, "sub-tentacle", { targetId: ogre.id });
    const hp = me.hp;
    script(ctx, [2, 3]);
    applyDamage(ctx, s, me, 12, "bludgeoning", { by: ogre });
    expect(hp - me.hp).toBe(12 - 5);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Grasping Tentacles no longer casts Evard's black tentacles without a slot, with temporary HP and unbreakable concentration.
  it("casts Evard's black tentacles free, with temporary HP, and damage can't break it (Grasping Tentacles)", () => {
    const { ctx, s, me, foes } = fight("The Fathomless", 10, ["Ogre"], "fath-grasp");
    const ogre = foes[0] as Combatant;
    ogre.pos = { x: 9, y: 3 };
    const slots = [...me.slots];
    castSpell(ctx, s, me, { spell: "Evard's Black Tentacles", point: { ...ogre.pos } });
    expect(me.slots).toEqual(slots);
    expect(me.uses["feat:Grasping Tentacles"]).toBe(0);
    expect(s.log.some((l) => l.text.includes("via Grasping Tentacles"))).toBe(true);
    expect(me.concentration?.spell).toBe("Evard's Black Tentacles");
    expect(me.temp).toBe(10);
    applyDamage(ctx, s, me, 40, "slashing", { by: ogre });
    expect(me.concentration?.spell).toBe("Evard's Black Tentacles");
    // The free casting is spent: the next one takes a spell slot.
    giveTurn(s, "p1");
    castSpell(ctx, s, me, { spell: "Evard's Black Tentacles", point: { ...ogre.pos } });
    expect(me.slots.reduce((a, b) => a + b, 0)).toBe(slots.reduce((a, b) => a + b, 0) - 1);
  });
});

describe("The Genie (TCE p.74)", () => {
  // If this fails: Elemental Gift no longer gives a 30-ft flying speed as a bonus action, proficiency bonus times per long rest.
  it("takes to the air with a 30-ft flying speed (Elemental Gift)", () => {
    const { ctx, s, me } = fight("The Genie", 6, ["Ogre"], "genie-fly");
    expect(me.uses["feat:Elemental Gift"]).toBe(3);
    useFeature(ctx, s, me, "sub-elemental-gift");
    expect(me.flying).toBe(true);
    expect(me.flySpeed).toBe(30);
    expect(me.uses["feat:Elemental Gift"]).toBe(2);
    expect(me.turn.bonus).toBe(false);
  });
});

describe("The Undying (SCAG p.139-140)", () => {
  // If this fails: Defy Death no longer heals 1d8 + Con on a successful death save.
  it("regains 1d8 + Con hit points on a successful death save (Defy Death)", () => {
    const { ctx, s, me } = fight("The Undying", 6, ["Ogre"], "undying-defy");
    expect(me.spells).toContain("Spare the Dying");
    endTurn(ctx, s);
    me.hp = 0;
    me.conditions.push({ name: "unconscious" });
    s.turnIndex = (s.order.indexOf("p1") - 1 + s.order.length) % s.order.length;
    script(ctx, [12, 5]);
    endTurnInto(ctx, s, "p1");
    expect(me.hp).toBe(5 + 2);
    expect(hasCondition(me, "unconscious")).toBe(false);
    expect(me.uses["feat:Defy Death"]).toBe(0);
  });

  // If this fails: Indestructible Life no longer heals 1d8 + warlock level as a bonus action.
  it("heals 1d8 + warlock level as a bonus action (Indestructible Life)", () => {
    const { ctx, s, me } = fight("The Undying", 14, ["Ogre"], "undying-life");
    me.hp = 10;
    script(ctx, [6]);
    useFeature(ctx, s, me, "sub-indestructible-life");
    expect(me.hp).toBe(10 + 6 + 14);
    expect(me.uses["feat:Indestructible Life"]).toBe(0);
  });
});

/** Begins `id`'s turn by hand, without the turns of whoever stands between. */
function endTurnInto(ctx: Ctx, s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  beginTurn(ctx, s);
}
