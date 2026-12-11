import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, addCondition, applyDamage, attackAction, attackModifiers, byId, currentActor, endTurn, hasCondition, resolveAttack, rollSave } from "../src/engine/combat.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { featurePools } from "../src/engine/featureRules.js";
import { subToHit } from "../src/engine/subclass/index.js";
import { barbarianChoice, chooseBarbarianOption } from "../src/engine/subclass/barbarian.js";
import { arena, data, giveTurn, hero } from "./subclass-helpers.js";

const STATS = { str: 18, dex: 14, con: 16, int: 8, wis: 12, cha: 14 };

/** Runs turns until it is `id`'s turn again (no AI: each creature just passes). */
function untilTurnOf(ctx: Parameters<typeof endTurn>[0], s: CombatState, id: string): void {
  for (let i = 0; i < 20; i++) { endTurn(ctx, s); if (currentActor(s).id === id) return; }
  throw new Error(`never got to ${id}`);
}
/** Makes every attack land (bar a natural 1) and every save of `t` fail. */
const helpless = (t: Combatant): void => { t.ac = -50; for (const k of Object.keys(t.saves) as (keyof Combatant["saves"])[]) t.saves[k] = -50; };
const row = (ctx: Parameters<typeof featureRows>[0], s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
const logged = (s: CombatState, re: RegExp): string[] => s.log.map((l) => l.text).filter((t) => re.test(t));
/** Attacks until one hits (a natural 1 misses). */
function hitOnce(ctx: Parameters<typeof resolveAttack>[0], s: CombatState, a: Combatant, t: Combatant, name?: string): void {
  const opt = a.attacks.find((o) => o.kind === "attack" && (name ? o.name === name : o.melee)) as Combatant["attacks"][number];
  for (let i = 0; i < 20; i++) if (resolveAttack(ctx, s, a, t, opt).hit) return;
  throw new Error("never hit");
}

describe("Path of the Berserker", () => {
  // If this fails: Frenzy (PHB p.49) no longer gives a bonus-action melee attack from the turn after the rage starts, or no longer
  // costs one level of exhaustion when the rage ends.
  it("Frenzy: bonus attack on later turns, exhaustion when the rage ends", () => {
    const b = hero("Barbarian", "Path of the Berserker", 3, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "frenzy");
    giveTurn(s, "p1");
    const me = byId(s, "p1");
    useFeature(ctx, s, me, "sub-frenzy-toggle");
    useFeature(ctx, s, me, "rage");
    expect(me.effects).toContain("bb-frenzy");
    me.turn.bonus = true;
    expect(row(ctx, s, me, "sub-frenzy-attack")?.blocked).toBe("from your next turn on");
    me.flags.push("rage-kept"); // as if it had attacked this turn, so the rage goes on
    untilTurnOf(ctx, s, "p1");
    expect(row(ctx, s, me, "sub-frenzy-attack")?.blocked).toBeUndefined();
    const before = s.log.length;
    useFeature(ctx, s, me, "sub-frenzy-attack", { targetId: "m1" });
    expect(me.turn.bonus).toBe(false);
    expect(s.log.slice(before).some((l) => /attacks Ogre with Greataxe/.test(l.text))).toBe(true);
    me.turn.bonus = true;
    expect(me.exhaustion).toBe(0);
    useFeature(ctx, s, me, "end-rage");
    expect(me.exhaustion).toBe(1);
    expect(me.effects).not.toContain("bb-frenzy");
    // A rage without the toggle is no frenzy.
    useFeature(ctx, s, me, "sub-frenzy-toggle");
    me.turn.bonus = true;
    useFeature(ctx, s, me, "rage");
    expect(me.effects).not.toContain("bb-frenzy");
  });

  // If this fails: Mindless Rage (PHB p.50) stopped blocking charm and fright while raging, or lost track of the fear it suspended.
  it("Mindless Rage: no charm or fright while raging; suspended fear comes back", () => {
    const b = hero("Barbarian", "Path of the Berserker", 6, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "mindless");
    giveTurn(s, "p1");
    const me = byId(s, "p1");
    addCondition(me, { name: "frightened", sourceId: "m1", expiresRound: s.round + 10 });
    useFeature(ctx, s, me, "rage");
    expect(hasCondition(me, "frightened")).toBe(false);
    expect(addCondition(me, { name: "charmed", sourceId: "m1" })).toBe(false);
    expect(hasCondition(me, "charmed")).toBe(false);
    me.turn.bonus = true;
    useFeature(ctx, s, me, "end-rage");
    expect(hasCondition(me, "frightened")).toBe(true);
    expect(me.conditionImmune).not.toContain("charmed");
  });

  // If this fails: Intimidating Presence (PHB p.50) no longer frightens until the end of the barbarian's next turn, or the save DC
  // is not 8 + proficiency + Charisma.
  it("Intimidating Presence: frightened until the end of the next turn, DC 8 + prof + Cha", () => {
    const b = hero("Barbarian", "Path of the Berserker", 10, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "menace");
    giveTurn(s, "p1");
    const me = byId(s, "p1");
    const ogre = byId(s, "m1");
    helpless(ogre);
    expect(row(ctx, s, me, "sub-intimidate")?.detail).toContain("DC 14"); // 8 + 4 + 2
    useFeature(ctx, s, me, "sub-intimidate", { targetId: "m1" });
    expect(logged(s, /WIS save vs Intimidating Presence: .* vs DC 14/).length).toBe(1);
    expect(ogre.conditions.some((c) => c.name === "frightened" && c.sourceId === "p1")).toBe(true);
    untilTurnOf(ctx, s, "p1"); // end of the turn it was used on: still frightened
    expect(hasCondition(ogre, "frightened")).toBe(true);
    untilTurnOf(ctx, s, "p1"); // end of the next turn: over
    expect(hasCondition(ogre, "frightened")).toBe(false);
  });

  // If this fails: Retaliation (PHB p.50) no longer answers damage from an adjacent creature with a reaction melee attack.
  it("Retaliation: a reaction melee attack after taking damage from an adjacent creature", () => {
    const b = hero("Barbarian", "Path of the Berserker", 14, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "retaliate");
    const me = byId(s, "p1");
    applyDamage(ctx, s, me, 5, "bludgeoning", { by: byId(s, "m1") });
    expect(me.turn.reaction).toBe(false);
    expect(logged(s, /Hero retaliates against Ogre/).length).toBe(1);
    expect(logged(s, /Hero attacks Ogre with Greataxe/).length).toBe(1);
  });
});

/** A fighter ally (party id p2) for the aura and ally features. */
function friend(level = 5) {
  const f = hero("Fighter", undefined, level, ["Longsword"], { str: 16, dex: 14, con: 14, int: 10, wis: 10, cha: 10 });
  f.id = "ally"; f.name = "Ally";
  return f;
}

describe("Path of the Totem Warrior", () => {
  // If this fails: the bear Totem Spirit (PHB p.50) no longer gives resistance to every damage type but psychic while raging.
  it("Bear spirit: resists all damage but psychic while raging", () => {
    const b = hero("Barbarian", "Path of the Totem Warrior", 3, ["Greataxe"], STATS);
    expect(barbarianChoice(b, "Totem Spirit")).toBe("Bear");
    const { ctx, s } = arena([b], ["Ogre"], "bear");
    giveTurn(s, "p1");
    const me = byId(s, "p1");
    const hp = me.hp;
    applyDamage(ctx, s, me, 10, "fire");
    expect(me.hp).toBe(hp - 10);
    useFeature(ctx, s, me, "rage");
    applyDamage(ctx, s, me, 10, "fire");
    expect(me.hp).toBe(hp - 15);
    applyDamage(ctx, s, me, 4, "psychic");
    expect(me.hp).toBe(hp - 19);
  });

  // If this fails: the wolf Totem Spirit (PHB p.50) no longer gives friends advantage on melee attacks against a foe next to the
  // raging barbarian, or the eagle spirit no longer hampers opportunity attacks against it.
  it("Wolf and eagle spirits", () => {
    const b = hero("Barbarian", "Path of the Totem Warrior", 3, ["Greataxe"], STATS);
    chooseBarbarianOption(b, "Totem Spirit", "Wolf");
    const { ctx, s } = arena([b, friend()], ["Ogre", "Ogre"], "wolf");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    ally.pos = { x: 5, y: 4 }; // next to the first ogre too
    const sword = ally.attacks.find((o) => o.name === "Longsword") as Combatant["attacks"][number];
    expect(attackModifiers(s, ally, ogre, sword).reasons).not.toContain("+Hero's wolf totem");
    useFeature(ctx, s, me, "rage");
    expect(attackModifiers(s, ally, ogre, sword).reasons).toContain("+Hero's wolf totem");
    me.pos = { x: 2, y: 3 }; // more than 5 ft from the ogre
    expect(attackModifiers(s, ally, ogre, sword).reasons).not.toContain("+Hero's wolf totem");

    const e = hero("Barbarian", "Path of the Totem Warrior", 3, ["Greataxe"], STATS);
    chooseBarbarianOption(e, "Totem Spirit", "Eagle");
    const f = arena([e], ["Ogre"], "eagle");
    giveTurn(f.s, "p1");
    const eagle = byId(f.s, "p1"), o = byId(f.s, "m1");
    useFeature(f.ctx, f.s, eagle, "rage");
    o.flags.push("opportunity");
    expect(attackModifiers(f.s, o, eagle, o.attacks.find((a) => a.kind === "attack") as Combatant["attacks"][number]).reasons).toContain("-eagle totem");
    eagle.turn.bonus = true;
    const mv = eagle.turn.movement;
    useFeature(f.ctx, f.s, eagle, "sub-eagle-dash");
    expect(eagle.turn.movement).toBe(mv + 30);
  });

  // If this fails: the bear Totemic Attunement (PHB p.50) no longer hampers adjacent foes attacking someone else, or the wolf
  // attunement no longer knocks a creature prone with the bonus action.
  it("Totemic Attunement: bear and wolf", () => {
    const b = hero("Barbarian", "Path of the Totem Warrior", 14, ["Greataxe"], STATS);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "attune");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    ally.pos = { x: 5, y: 4 };
    const club = ogre.attacks.find((a) => a.kind === "attack") as Combatant["attacks"][number];
    useFeature(ctx, s, me, "rage");
    expect(attackModifiers(s, ogre, ally, club).reasons).toContain("-Hero's bear spirit");
    expect(attackModifiers(s, ogre, me, club).reasons).not.toContain("-Hero's bear spirit");

    const w = hero("Barbarian", "Path of the Totem Warrior", 14, ["Greataxe"], STATS);
    chooseBarbarianOption(w, "Totemic Attunement", "Wolf");
    const f = arena([w], ["Ogre"], "wolf-attune");
    giveTurn(f.s, "p1");
    const wolf = byId(f.s, "p1"), o = byId(f.s, "m1");
    useFeature(f.ctx, f.s, wolf, "rage");
    wolf.turn.bonus = true;
    helpless(o); o.hp = 500;
    hitOnce(f.ctx, f.s, wolf, o, "Greataxe");
    expect(hasCondition(o, "prone")).toBe(true);
    expect(wolf.turn.bonus).toBe(false);
  });
});

describe("Path of the Ancestral Guardian", () => {
  // If this fails: Ancestral Protectors (XGtE p.10) no longer marks the first creature hit while raging, or the mark no longer
  // gives it disadvantage against others and resistance to its hits for them.
  it("Ancestral Protectors: the first creature hit is hindered against everyone else", () => {
    const b = hero("Barbarian", "Path of the Ancestral Guardian", 3, ["Greataxe"], STATS);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "ancestors");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    ally.pos = { x: 5, y: 4 };
    useFeature(ctx, s, me, "rage");
    ogre.hp = 500; ogre.ac = -50;
    hitOnce(ctx, s, me, ogre, "Greataxe");
    expect(ogre.effects).toContain("bb-ancestral@p1");
    const club = ogre.attacks.find((a) => a.kind === "attack") as Combatant["attacks"][number];
    expect(attackModifiers(s, ogre, ally, club).reasons).toContain("-Hero's ancestral protectors");
    expect(attackModifiers(s, ogre, me, club).reasons).not.toContain("-Hero's ancestral protectors");
    // Its hit on the ally is resisted: compare the logged damage roll with what the ally lost.
    ally.ac = -50; ally.hp = 200; ally.maxHp = 200;
    hitOnce(ctx, s, ogre, ally);
    const rolled = Number(/Ogre's Greatclub deals (\d+) bludgeoning/.exec(logged(s, /Ogre's Greatclub deals/).at(-1) as string)?.[1]);
    expect(ally.hp).toBe(200 - Math.floor(rolled / 2));
    // The mark ends at the start of the barbarian's next turn.
    me.flags.push("rage-kept");
    untilTurnOf(ctx, s, "p1");
    expect(ogre.effects).not.toContain("bb-ancestral@p1");
  });

  // If this fails: Spirit Shield (XGtE p.10) no longer cuts an ally's damage by 4d6 at 14th level, or Vengeful Ancestors (p.10)
  // no longer sends the prevented damage back to the attacker as force damage.
  it("Spirit Shield and Vengeful Ancestors", () => {
    const b = hero("Barbarian", "Path of the Ancestral Guardian", 14, ["Greataxe"], STATS);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "shield");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    ally.pos = { x: 5, y: 4 }; ally.ac = -50; ally.hp = 200; ally.maxHp = 200;
    useFeature(ctx, s, me, "rage");
    const ogreHp = ogre.hp;
    hitOnce(ctx, s, ogre, ally);
    expect(me.turn.reaction).toBe(false);
    const shield = s.log.find((l) => /ancestral spirits shield Ally/.test(l.text));
    expect(shield?.rolls?.[0]?.dice).toHaveLength(4);
    const rolled = Number(/Ogre's Greatclub deals (\d+) bludgeoning/.exec(logged(s, /Ogre's Greatclub deals/).at(-1) as string)?.[1]);
    const prevented = Math.min(rolled, shield?.rolls?.[0]?.total ?? 0);
    expect(ally.hp).toBe(200 - (rolled - prevented));
    expect(ogre.hp).toBe(ogreHp - prevented);
    expect(logged(s, new RegExp(`Vengeful Ancestors deals ${prevented} force to Ogre`)).length).toBe(1);
  });
});

describe("Path of the Storm Herald", () => {
  // If this fails: the Sea Storm Aura (XGtE p.10) no longer strikes on raging with 2d6 lightning at 10th level, Storm Soul no longer
  // gives lightning resistance and a swimming speed, or Shielding Storm no longer shares the resistance in the aura.
  it("Sea: aura lightning, Storm Soul, Shielding Storm, Raging Storm", () => {
    const b = hero("Barbarian", "Path of the Storm Herald", 14, ["Greataxe"], STATS);
    expect(barbarianChoice(b, "Storm Aura")).toBe("Sea");
    const { ctx, s } = arena([b, friend()], ["Ogre"], "sea");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    expect(me.resist).toContain("lightning");
    expect(me.swimSpeed).toBe(30);
    helpless(ogre); ogre.hp = 500;
    useFeature(ctx, s, me, "rage");
    const bolt = s.log.find((l) => /Storm Aura deals \d+ lightning to Ogre/.test(l.text));
    expect(bolt?.rolls?.[0]?.dice).toHaveLength(2);
    expect(logged(s, /DEX save vs Storm Aura: .* vs DC 16/).length).toBe(1); // 8 + 5 + 3
    // Shielding Storm: the ally within 10 ft resists lightning; farther away it does not.
    const hp = ally.hp;
    applyDamage(ctx, s, ally, 10, "lightning");
    expect(ally.hp).toBe(hp - 5);
    ally.pos = { x: 0, y: 12 };
    applyDamage(ctx, s, ally, 4, "lightning");
    expect(ally.hp).toBe(hp - 9);
    // Raging Storm (sea): the reaction knocks a creature it hits in the aura prone.
    hitOnce(ctx, s, me, ogre, "Greataxe");
    expect(hasCondition(ogre, "prone")).toBe(true);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: the Desert aura no longer burns every other creature in it for 4 fire at 10th level (allies resist it with
  // Shielding Storm), or the Tundra aura no
  // longer gives 4 temporary hit points and freezes a foe's speed until the barbarian's next turn.
  it("Desert and Tundra", () => {
    const d = hero("Barbarian", "Path of the Storm Herald", 10, ["Greataxe"], STATS);
    chooseBarbarianOption(d, "Storm Aura", "Desert");
    const a = arena([d, friend()], ["Ogre"], "desert");
    giveTurn(a.s, "p1");
    const ally = byId(a.s, "p2"), ogre = byId(a.s, "m1");
    const [ah, oh] = [ally.hp, ogre.hp];
    useFeature(a.ctx, a.s, byId(a.s, "p1"), "rage");
    expect(ogre.hp).toBe(oh - 4);
    expect(ally.hp).toBe(ah - 2); // allies burn too, but Shielding Storm halves it
    expect(byId(a.s, "p1").resist).toContain("fire");

    const t = hero("Barbarian", "Path of the Storm Herald", 14, ["Greataxe"], STATS);
    chooseBarbarianOption(t, "Storm Aura", "Tundra");
    const b = arena([t, friend()], ["Ogre"], "tundra");
    b.s.env.ambient = "bright"; // Raging Storm picks "one creature you can see"
    giveTurn(b.s, "p1");
    const me = byId(b.s, "p1"), o = byId(b.s, "m1");
    helpless(o);
    useFeature(b.ctx, b.s, me, "rage");
    expect(me.temp).toBe(4);
    expect(byId(b.s, "p2").temp).toBe(4);
    expect(o.speed).toBe(0);
    me.flags.push("rage-kept");
    untilTurnOf(b.ctx, b.s, "p1");
    expect(o.speed).toBe(40);
  });
});

describe("Path of the Zealot", () => {
  // If this fails: Divine Fury (XGtE p.11) no longer adds 1d6 + half the barbarian level radiant damage to the first creature hit on
  // each of its turns while raging, or now adds it to every hit.
  it("Divine Fury: 1d6 + 3 radiant on the first hit of the turn at 6th level", () => {
    const b = hero("Barbarian", "Path of the Zealot", 6, ["Greataxe"], STATS);
    expect(barbarianChoice(b, "Divine Fury")).toBe("Radiant");
    const { ctx, s } = arena([b], ["Ogre"], "fury");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    helpless(ogre); ogre.hp = 500; ogre.maxHp = 500;
    hitOnce(ctx, s, me, ogre, "Greataxe"); // not raging yet
    expect(logged(s, /Divine Fury/).length).toBe(0);
    useFeature(ctx, s, me, "rage");
    hitOnce(ctx, s, me, ogre, "Greataxe");
    hitOnce(ctx, s, me, ogre, "Greataxe");
    const fury = s.log.filter((l) => /Divine Fury deals \d+ radiant to Ogre/.test(l.text));
    expect(fury).toHaveLength(1);
    const r = fury[0]?.rolls?.[0];
    expect(r?.dice).toHaveLength(1);
    expect(r?.modifier).toBe(3);
    me.flags.push("rage-kept");
    untilTurnOf(ctx, s, "p1");
    hitOnce(ctx, s, me, ogre, "Greataxe");
    expect(logged(s, /Divine Fury deals \d+ radiant to Ogre/)).toHaveLength(2);
  });

  // If this fails: Fanatical Focus (XGtE p.11) no longer rerolls one failed save per rage, or Zealous Presence (p.12) no longer gives
  // allies within 60 ft advantage on attacks and saves until the start of the barbarian's next turn.
  it("Fanatical Focus and Zealous Presence", () => {
    const b = hero("Barbarian", "Path of the Zealot", 10, ["Greataxe"], STATS);
    expect(featurePools(data, b)["Zealous Presence"]?.max).toBe(1);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "zeal");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    helpless(me); // every save fails, reroll included
    me.hp = 500; me.maxHp = 500;
    rollSave(ctx, s, me, "wis", 30); // not raging: no reroll
    expect(logged(s, /Fanatical Focus/)).toHaveLength(0);
    useFeature(ctx, s, me, "rage");
    rollSave(ctx, s, me, "wis", 30);
    rollSave(ctx, s, me, "wis", 30);
    expect(logged(s, /Fanatical Focus\)/)).toHaveLength(1); // once per rage
    // Zealous Presence: a bonus action, once per long rest.
    me.turn.bonus = true;
    useFeature(ctx, s, me, "sub-zealous-presence");
    const sword = ally.attacks.find((a) => a.name === "Longsword") as Combatant["attacks"][number];
    expect(attackModifiers(s, ally, ogre, sword).reasons).toContain("+zealous presence");
    expect(row(ctx, s, me, "sub-zealous-presence")?.blocked).toBe("no bonus action left");
    me.turn.bonus = true;
    expect(row(ctx, s, me, "sub-zealous-presence")?.blocked).toBe("used; returns on a long rest");
    me.flags.push("rage-kept");
    untilTurnOf(ctx, s, "p1");
    expect(attackModifiers(s, ally, ogre, sword).reasons).not.toContain("+zealous presence");
  });
});

describe("Path of the Beast", () => {
  // If this fails: Form of the Beast (TCE p.24) no longer grows the chosen natural weapon on raging (claws: one more claw attack
  // with the Attack action), no longer takes it away when the rage ends, or the bite no longer heals the proficiency bonus.
  it("Form of the Beast: claws and bite", () => {
    const b = hero("Barbarian", "Path of the Beast", 6, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "beast");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    useFeature(ctx, s, me, "sub-beast-claws");
    useFeature(ctx, s, me, "rage");
    const claw = me.attacks.find((a) => a.name === "Claw (beast)");
    expect(claw?.damage[0]).toMatchObject({ dice: "1d6+4", type: "slashing" });
    expect(claw?.toHit).toBe(4 + 3);
    expect(me.attacks.find((a) => a.name === "Claws (beast)")?.plan).toEqual([{ option: "Claw (beast)", count: 3 }]); // Extra Attack + 1
    me.turn.bonus = true;
    useFeature(ctx, s, me, "end-rage");
    expect(me.attacks.some((a) => a.name.includes("(beast)"))).toBe(false);
    // Bite: heals 3 (proficiency at 6th level) on a damaging bite while under half hit points.
    useFeature(ctx, s, me, "sub-beast-bite");
    me.turn.bonus = true;
    useFeature(ctx, s, me, "rage");
    expect(me.attacks.find((a) => a.name === "Bite (beast)")?.damage[0]).toMatchObject({ dice: "1d8+4", type: "piercing" });
    helpless(ogre); ogre.hp = 500; ogre.maxHp = 500;
    me.hp = 10;
    hitOnce(ctx, s, me, ogre, "Bite (beast)");
    expect(me.hp).toBe(13);
    hitOnce(ctx, s, me, ogre, "Bite (beast)"); // once per turn
    expect(me.hp).toBe(13);
  });

  // If this fails: Infectious Fury (TCE p.25) no longer makes a creature hit by a natural weapon save (Wisdom, DC 8 + Con +
  // proficiency) or take 2d12 psychic, or Call the Hunt (p.25) no longer gives 5 temporary hit points per ally and a d6 on one
  // ally hit per turn.
  it("Infectious Fury and Call the Hunt", () => {
    const b = hero("Barbarian", "Path of the Beast", 14, ["Greataxe"], STATS);
    expect(featurePools(data, b)["Infectious Fury"]?.max).toBe(5);
    expect(featurePools(data, b)["Call the Hunt"]?.max).toBe(5);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "hunt");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    helpless(ogre); ogre.hp = 500; ogre.maxHp = 500;
    useFeature(ctx, s, me, "sub-beast-bite");
    useFeature(ctx, s, me, "sub-call-the-hunt");
    useFeature(ctx, s, me, "rage");
    expect(me.temp).toBe(5);
    expect(ally.effects).toContain("bb-hunt@p1");
    hitOnce(ctx, s, me, ogre, "Bite (beast)");
    expect(logged(s, /WIS save vs Infectious Fury: .* vs DC 16/)).toHaveLength(1); // 8 + 3 + 5
    expect(s.log.find((l) => /Infectious Fury deals \d+ psychic to Ogre/.test(l.text))?.rolls?.[0]?.dice).toHaveLength(2);
    expect(row(ctx, s, me, "sub-infectious-fury")?.detail).toContain("(4 left)");
    hitOnce(ctx, s, me, ogre, "Greataxe"); // not a natural weapon
    expect(logged(s, /Infectious Fury deals/)).toHaveLength(1);
    // The ally's d6, once on each of its own turns.
    giveTurn(s, "p2");
    ally.pos = { x: 5, y: 4 };
    hitOnce(ctx, s, ally, ogre, "Longsword");
    hitOnce(ctx, s, ally, ogre, "Longsword");
    const hunt = logged(s, /Call the Hunt deals (\d) slashing to Ogre/);
    expect(hunt).toHaveLength(1);
    // The rage ends: the hunt ends.
    giveTurn(s, "p1");
    useFeature(ctx, s, me, "end-rage");
    expect(ally.effects).not.toContain("bb-hunt@p1");
  });

  // If this fails: the tail (TCE p.24) no longer has 10 ft reach, or its reaction no longer adds a d8 to AC against a hit.
  it("Form of the Beast: tail reach and the AC reaction", () => {
    const b = hero("Barbarian", "Path of the Beast", 3, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "tail");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    useFeature(ctx, s, me, "sub-beast-tail");
    useFeature(ctx, s, me, "rage");
    expect(me.attacks.find((a) => a.name === "Tail (beast)")?.reach).toBe(10);
    const club = ogre.attacks.find((a) => a.kind === "attack" && a.melee) as Combatant["attacks"][number];
    me.ac = club.toHit + 5; // hits on 5+; the d8 can turn most hits into misses
    me.hp = 500; me.maxHp = 500;
    for (let i = 0; i < 40 && logged(s, /lashes its tail/).length === 0; i++) { me.turn.reaction = true; resolveAttack(ctx, s, ogre, me, club); }
    expect(logged(s, /lashes its tail into the way/)).toHaveLength(1);
    expect(me.turn.reaction).toBe(false);
  });
});

describe("Path of Wild Magic", () => {
  // If this fails: Wild Surge (TCE p.25) no longer rolls on the table when the rage starts, or Controlled Surge (p.26) no longer
  // rolls twice.
  it("Wild Surge on raging; Controlled Surge rolls twice", () => {
    const b = hero("Barbarian", "Path of Wild Magic", 3, ["Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "surge");
    giveTurn(s, "p1");
    const me = byId(s, "p1");
    useFeature(ctx, s, me, "rage");
    expect(me.effects.filter((e) => /^bb-wm:[1-8]$/.test(e))).toHaveLength(1);
    expect(logged(s, /Wild magic surges from Hero: [1-8]/)).toHaveLength(1);
    me.turn.bonus = true;
    useFeature(ctx, s, me, "end-rage");
    expect(me.effects.some((e) => e.startsWith("bb-wm:"))).toBe(false);

    const c = hero("Barbarian", "Path of Wild Magic", 14, ["Greataxe"], STATS);
    const f = arena([c], ["Ogre"], "controlled");
    giveTurn(f.s, "p1");
    useFeature(f.ctx, f.s, byId(f.s, "p1"), "rage");
    expect(logged(f.s, /wild magic rolls [1-8] and [1-8]; .*\(Controlled Surge\)/)).toHaveLength(1);
  });

  // If this fails: the surge effects 4, 6 and 8 (TCE p.26) changed: the force weapon with 20/60 thrown range, +1 AC for the
  // barbarian and allies within 10 ft, the bolt's 1d6 radiant and blindness until the start of the barbarian's next turn.
  it("Surge effects: force weapon, protective lights, bolt of light", () => {
    const b = hero("Barbarian", "Path of Wild Magic", 3, ["Greataxe"], STATS);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "effects");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    useFeature(ctx, s, me, "rage");
    me.flags.push("rage-kept");
    const club = ogre.attacks.find((a) => a.kind === "attack" && a.melee) as Combatant["attacks"][number];
    // 6: protective lights.
    me.effects = me.effects.filter((e) => !e.startsWith("bb-wm:")).concat("bb-wm:6");
    expect(subToHit(ctx, s, ogre, me, club)).toBe(-1);
    expect(subToHit(ctx, s, ogre, ally, club)).toBe(-1); // 10 ft away
    ally.pos = { x: 4, y: 7 };
    expect(subToHit(ctx, s, ogre, ally, club)).toBe(0);
    // 8: the bolt, again as a bonus action.
    me.effects = me.effects.filter((e) => !e.startsWith("bb-wm:")).concat("bb-wm:8");
    helpless(ogre); ogre.hp = 500; ogre.maxHp = 500;
    me.turn.bonus = true;
    useFeature(ctx, s, me, "sub-wm-bolt", { targetId: "m1" });
    expect(s.log.find((l) => /Wild Surge deals \d+ radiant to Ogre/.test(l.text))?.rolls?.[0]?.dice).toHaveLength(1);
    expect(hasCondition(ogre, "blinded")).toBe(true);
    untilTurnOf(ctx, s, "p1");
    expect(hasCondition(ogre, "blinded")).toBe(false);
  });

  // If this fails: Bolstering Magic (TCE p.26) no longer adds a d3 to the touched creature's attack rolls, or Unstable Backlash
  // (p.26) no longer rerolls the surge with the reaction after the barbarian takes damage while raging.
  it("Bolstering Magic and Unstable Backlash", () => {
    const b = hero("Barbarian", "Path of Wild Magic", 10, ["Greataxe"], STATS);
    expect(featurePools(data, b)["Bolstering Magic"]?.max).toBe(4);
    const { ctx, s } = arena([b, friend()], ["Ogre"], "bolster");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    ally.pos = { x: 4, y: 4 };
    useFeature(ctx, s, me, "sub-bolster", { targetId: "p2" });
    const sword = ally.attacks.find((a) => a.name === "Longsword") as Combatant["attacks"][number];
    const bonus = subToHit(ctx, s, ally, ogre, sword);
    expect(bonus).toBeGreaterThanOrEqual(1);
    expect(bonus).toBeLessThanOrEqual(3);
    // Once per creature: the ally can't take it again.
    me.turn.action = true;
    expect(() => useFeature(ctx, s, me, "sub-bolster", { targetId: "p2" })).toThrow();
    // Unstable Backlash: while raging with no lasting effect (7), damage rerolls the surge.
    me.turn.bonus = true;
    useFeature(ctx, s, me, "rage");
    me.effects = me.effects.filter((e) => !e.startsWith("bb-wm:")).concat("bb-wm:7");
    me.hp = 500; me.maxHp = 500;
    applyDamage(ctx, s, me, 5, "bludgeoning");
    expect(logged(s, /Unstable Backlash/)).toHaveLength(1);
    expect(me.turn.reaction).toBe(false);
    expect(me.effects.filter((e) => e.startsWith("bb-wm:"))).toHaveLength(1);
  });
});

describe("Path of the Battlerager", () => {
  // If this fails: Battlerager Armor (SCAG p.121) no longer gives a bonus-action 1d4 piercing spike attack while raging in spiked
  // armor, or Battlerager Charge (p.121) no longer dashes as a bonus action.
  it("Armor spikes and Battlerager Charge", () => {
    const b = hero("Barbarian", "Path of the Battlerager", 10, ["Spiked Armor", "Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "spikes");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    expect(me.effects).toContain("bb-spiked");
    expect(row(ctx, s, me, "sub-armor-spikes")?.blocked).toBe("only while raging");
    useFeature(ctx, s, me, "rage");
    me.turn.bonus = true;
    helpless(ogre); ogre.hp = 500; ogre.maxHp = 500;
    useFeature(ctx, s, me, "sub-armor-spikes", { targetId: "m1" });
    expect(me.turn.bonus).toBe(false);
    const hit = logged(s, /Hero attacks Ogre with Armor Spikes/);
    expect(hit).toHaveLength(1);
    me.turn.bonus = true;
    const move = me.turn.movement;
    useFeature(ctx, s, me, "sub-battlerager-charge");
    expect(me.turn.movement).toBe(move + me.speed);
    // Without spiked armor there are no spikes.
    const plain = hero("Barbarian", "Path of the Battlerager", 3, ["Greataxe"], STATS);
    const p = arena([plain], ["Ogre"], "plain");
    giveTurn(p.s, "p1");
    const pm = byId(p.s, "p1");
    useFeature(p.ctx, p.s, pm, "rage");
    pm.turn.bonus = true;
    expect(row(p.ctx, p.s, pm, "sub-armor-spikes")?.blocked).toBe("wear spiked armor");
  });

  // If this fails: Reckless Abandon (SCAG p.121) no longer gives Constitution-modifier temporary hit points when attacking
  // recklessly while raging (gone when the rage ends), or Spiked Retribution (p.121) no longer deals 3 piercing to a melee attacker.
  it("Reckless Abandon and Spiked Retribution", () => {
    const b = hero("Barbarian", "Path of the Battlerager", 14, ["Spiked Armor", "Greataxe"], STATS);
    const { ctx, s } = arena([b], ["Ogre"], "abandon");
    giveTurn(s, "p1");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    useFeature(ctx, s, me, "rage");
    useFeature(ctx, s, me, "reckless");
    ogre.hp = 500; ogre.maxHp = 500;
    const axe = me.attacks.find((a) => a.name === "Greataxe") as Combatant["attacks"][number];
    resolveAttack(ctx, s, me, ogre, axe);
    expect(me.temp).toBe(3);
    // Spiked Retribution: 3 piercing to the ogre for each melee hit.
    me.ac = -50; me.hp = 500; me.maxHp = 500;
    const before = ogre.hp;
    hitOnce(ctx, s, ogre, me);
    expect(logged(s, /Spiked Retribution deals 3 piercing to Ogre/)).toHaveLength(1);
    expect(ogre.hp).toBe(before - 3);
    // The rage ends: leftover Reckless Abandon hit points vanish.
    me.temp = 2;
    me.turn.bonus = true;
    useFeature(ctx, s, me, "end-rage");
    expect(me.temp).toBe(0);
  });
});
