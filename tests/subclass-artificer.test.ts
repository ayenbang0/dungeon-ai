/** Artificer subclass features in a fight (TCE pp.14-20): src/engine/subclass/artificer.ts. */
import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, attackAction, attackModifiers, byId, endTurn, syncBack } from "../src/engine/combat.js";
import { playAiTurn } from "../src/engine/ai.js";
import { featurePools } from "../src/engine/featureRules.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { castSpell } from "../src/engine/spellcast.js";
import { setTerrain } from "../src/engine/environment.js";
import { abilityMod } from "../src/engine/tables.js";
import { artificer } from "../src/engine/subclass/artificer.js";
import { arena, characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

const SMART = { str: 10, dex: 14, con: 14, int: 17, wis: 12, cha: 10 };

/** A foe that cannot dodge a blow: AC 0 and plenty of hit points. */
function dummy(c: Combatant, hp = 500): void { c.ac = 0; c.hp = hp; c.maxHp = hp; }
const lines = (s: CombatState, re: RegExp): string[] => s.log.map((l) => l.text).filter((t) => re.test(t));
/** Lights the field so sight never decides a test. */
function bright(s: CombatState): void { s.env.ambient = "bright"; s.env.revision += 1; }

describe("Armorer", () => {
  // If this fails: the Guardian's Thunder Gauntlets (TCE p.17) lost their numbers, Int, or their place in Extra Attack.
  it("Guardian: Thunder Gauntlets use Int for 1d8 thunder, lead the Multiattack, and pulse disadvantage on attacks at others", () => {
    const ch = hero("Artificer", "Armorer", 5, ["Chain Mail"], SMART);
    const im = abilityMod(ch.abilities.int);
    const c = characterCombatant(data, ch, "p1", { x: 0, y: 0 });
    const g = c.attacks.find((o) => o.name === "Thunder Gauntlets");
    expect(g).toMatchObject({ melee: true, reach: 5, toHit: im + 3, damage: [{ dice: `1d8+${im}`, type: "thunder" }], ability: "int" });
    expect(c.attacks.find((o) => o.kind === "multiattack")?.plan).toEqual([{ option: "Thunder Gauntlets", count: 2 }]);
    expect(c.effects).toContain("armor-model:guardian");
    expect(featurePools(data, ch)["Defensive Field"]).toEqual({ max: 3, per: "long" });
    const ally = hero("Fighter", undefined, 5, ["Longsword"]);
    ally.id = "ally"; ally.name = "Ally";
    const { ctx, s } = arena([ch, ally], ["Ogre"], "guardian");
    bright(s);
    const me = byId(s, "p1"), friend = byId(s, "p2"), ogre = byId(s, "m1");
    dummy(ogre);
    friend.pos = { x: 5, y: 4 };
    giveTurn(s, "p1");
    const hits = attackAction(ctx, s, me, "m1", "Multiattack").filter((r) => r.hit);
    expect(hits.length).toBeGreaterThan(0);
    expect(ogre.effects).toContain("thunder-pulse@p1");
    expect(attackModifiers(s, ogre, friend, ogre.attacks[0]!).reasons).toContain("-Hero's thunder pulse");
    expect(attackModifiers(s, ogre, me, ogre.attacks[0]!).reasons).not.toContain("-Hero's thunder pulse");
    // Defensive Field: a bonus action for temporary hit points equal to the artificer level, replacing any.
    me.temp = 2;
    useFeature(ctx, s, me, "sub-defensive-field");
    expect(me.temp).toBe(5);
    expect(me.turn.bonus).toBe(false);
    expect(me.uses["feat:Defensive Field"]).toBe(2);
    // The pulse lasts until the start of the armorer's next turn.
    giveTurn(s, "m1"); endTurn(ctx, s);
    giveTurn(s, "p2"); endTurn(ctx, s);
    expect(ogre.effects).not.toContain("thunder-pulse@p1");
  });

  // If this fails: the Infiltrator's Lightning Launcher (TCE p.17) or Powered Steps changed.
  it("Infiltrator: a 90/300 ft launcher, 1d6 + Int lightning, an extra 1d6 once per turn, and +5 ft speed", () => {
    const ch = hero("Artificer", "Armorer", 5, ["Chain Mail", "Light Crossbow"], SMART);
    const im = abilityMod(ch.abilities.int);
    const c = characterCombatant(data, ch, "p1", { x: 0, y: 0 });
    expect(c.attacks.find((o) => o.name === "Lightning Launcher")).toMatchObject({ ranged: true, rangeNormal: 90, rangeLong: 300, toHit: im + 3, damage: [{ dice: `1d6+${im}`, type: "lightning" }] });
    expect(c.speed).toBe(35);
    // The model follows the gear: no armor, no model; both hands full leaves no gauntlet, so Infiltrator.
    expect(characterCombatant(data, hero("Artificer", "Armorer", 5, [], SMART), "p1", { x: 0, y: 0 }).attacks.some((o) => /Gauntlets|Launcher/.test(o.name))).toBe(false);
    expect(characterCombatant(data, hero("Artificer", "Armorer", 5, ["Chain Mail", "Mace", "Shield"], SMART), "p1", { x: 0, y: 0 }).effects).toContain("armor-model:infiltrator");
    const { ctx, s } = arena([ch], ["Ogre"], "launcher");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    expect(featureRows(ctx, s, me).some((r) => r.id === "sub-defensive-field")).toBe(false);
    dummy(ogre);
    ogre.pos = { x: 8, y: 3 };
    giveTurn(s, "p1");
    const hits = attackAction(ctx, s, me, "m1", "Multiattack").filter((r) => r.hit);
    expect(hits.length).toBe(2);
    expect(lines(s, /Lightning Launcher deals \d+ lightning to Ogre/)).toHaveLength(1);
    // No glimmer before Perfected Armor (15th level).
    expect(ogre.effects.some((e) => e.startsWith("glimmer"))).toBe(false);
  });

  // If this fails: Perfected Armor's Infiltrator glimmer (TCE p.18) no longer marks, hinders and exposes the target.
  it("Infiltrator 15: a launcher hit makes the target glimmer: disadvantage against the armorer, advantage and +1d6 on the next attack", () => {
    const ch = hero("Artificer", "Armorer", 15, ["Chain Mail", "Light Crossbow"], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "glimmer");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    dummy(ogre);
    ogre.pos = { x: 8, y: 3 };
    giveTurn(s, "p1");
    const results = attackAction(ctx, s, me, "m1", "Multiattack");
    expect(results.map((r) => r.hit)).toEqual([true, true]);
    // The second shot had the glimmer's advantage and its extra 1d6.
    expect(lines(s, /attacks Ogre with Lightning Launcher \(adv\)/)).toHaveLength(1);
    expect(lines(s, /Perfected Armor deals \d+ lightning to Ogre/)).toHaveLength(1);
    // Glimmering again from the second hit: disadvantage attacking the armorer, and the next attack against it has advantage.
    expect(ogre.effects).toEqual(expect.arrayContaining(["glimmer@p1", "glimmer-adv@p1"]));
    expect(attackModifiers(s, ogre, me, ogre.attacks[0]!).reasons).toContain("-glimmering");
    expect(attackModifiers(s, me, ogre, me.attacks[1]!).reasons).toContain("+target glimmers");
  });

  // If this fails: Perfected Armor's Guardian pull (TCE p.18) stopped pulling 25 ft or attacking as part of the reaction.
  it("Guardian 15: a foe ending its turn 20 ft away fails a Strength save, is pulled next to the armorer and struck", () => {
    const ch = hero("Artificer", "Armorer", 15, ["Chain Mail"], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "pull");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    dummy(ogre);
    ogre.saves.str = -30;
    me.pos = { x: 4, y: 3 };
    ogre.pos = { x: 8, y: 3 };
    for (let x = 3; x <= 9; x++) setTerrain(s.env, { x, y: 3 }, "floor");
    expect(me.uses["feat:Perfected Armor"]).toBe(5);
    giveTurn(s, "m1");
    endTurn(ctx, s);
    expect(ogre.pos).toEqual({ x: 5, y: 3 });
    expect(me.uses["feat:Perfected Armor"]).toBe(4);
    expect(lines(s, /Hero attacks Ogre with Thunder Gauntlets/)).toHaveLength(1);
    expect(lines(s, /pulled 15 ft toward Hero/)).toHaveLength(1);
  });
});

describe("Alchemist", () => {
  // If this fails: Experimental Elixir (TCE p.15) or Restorative Reagents (TCE p.16) changed.
  it("drinks a free elixir (with Restorative Reagents' 2d6 + Int temporary HP), brews one with a slot, and drinks it", () => {
    const ch = hero("Artificer", "Alchemist", 9, [], SMART);
    const im = abilityMod(ch.abilities.int);
    expect(featurePools(data, ch)["Experimental Elixir"]).toEqual({ max: 2, per: "long" });
    const { ctx, s } = arena([ch], ["Ogre"], "elixir");
    const me = byId(s, "p1");
    giveTurn(s, "p1");
    useFeature(ctx, s, me, "sub-elixir", { targetId: "p1" });
    expect(me.uses["feat:Experimental Elixir"]).toBe(1);
    expect(me.turn.action).toBe(false);
    expect(me.temp).toBeGreaterThanOrEqual(2 + im);
    expect(me.temp).toBeLessThanOrEqual(12 + im);
    giveTurn(s, "p1");
    const slots = [...me.slots];
    useFeature(ctx, s, me, "sub-brew-healing");
    expect(me.slots[0]).toBe((slots[0] as number) - 1);
    expect(me.uses["sub-elixir:healing"]).toBe(1);
    giveTurn(s, "p1");
    me.hp = 10;
    useFeature(ctx, s, me, "sub-elixir-healing", { targetId: "p1" });
    expect(me.hp).toBeGreaterThanOrEqual(10 + 2 + im);
    expect(me.hp).toBeLessThanOrEqual(10 + 8 + im);
    expect(me.uses["sub-elixir:healing"]).toBe(0);
    // An elixir can be given only to oneself or to an incapacitated creature within reach.
    const ally = hero("Fighter", undefined, 3);
    const { s: s2 } = arena([ch, ally], ["Ogre"], "elixir2");
    const a = byId(s2, "p1"), b = byId(s2, "p2");
    b.pos = { x: 4, y: 4 };
    expect(artificer.Alchemist!.targets!(s2, a, "sub-elixir").map((x) => x.id)).toEqual(["p1"]);
    b.hp = 0;
    expect(artificer.Alchemist!.targets!(s2, a, "sub-elixir").map((x) => x.id)).toEqual(["p1", "p2"]);
  });

  // If this fails: the Boldness elixir no longer adds a d4 to attack rolls and saves, or never wears off after a minute.
  it("Boldness adds a d4 to attacks and saves for 10 rounds", () => {
    const ch = hero("Artificer", "Alchemist", 3, [], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "bold");
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    giveTurn(s, "p1");
    useFeature(ctx, s, me, "sub-brew-boldness");
    giveTurn(s, "p1");
    useFeature(ctx, s, me, "sub-elixir-boldness", { targetId: "p1" });
    const hooks = artificer.Alchemist!;
    for (let i = 0; i < 20; i++) {
      const n = hooks.toHit!(ctx, s, me, me, ogre, me.attacks[0]!);
      expect(n).toBeGreaterThanOrEqual(1); expect(n).toBeLessThanOrEqual(4);
      const m = hooks.saveMod!(ctx, s, me, me, "wis", { dc: 10, against: [], label: "x" });
      expect(m).toBeGreaterThanOrEqual(1); expect(m).toBeLessThanOrEqual(4);
    }
    expect(hooks.toHit!(ctx, s, me, ogre, me, ogre.attacks[0]!)).toBe(0);
    s.round += 10;
    hooks.anyTurnStart!(ctx, s, me, me);
    expect(hooks.toHit!(ctx, s, me, me, ogre, me.attacks[0]!)).toBe(0);
  });

  // If this fails: Alchemical Savant (TCE p.16) adds to the wrong rolls or more than once per casting.
  it("Alchemical Savant adds Int to one fire/acid/necrotic/poison damage roll or one healing roll per casting", () => {
    const ch = hero("Artificer", "Alchemist", 5, [], SMART);
    const im = Math.max(1, abilityMod(ch.abilities.int));
    const { ctx, s } = arena([ch], ["Ogre"], "savant");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    dummy(ogre);
    me.spells.push("Fire Bolt", "Healing Word");
    giveTurn(s, "p1");
    castSpell(ctx, s, me, { spell: "Fire Bolt", targetIds: ["m1"] });
    expect(lines(s, new RegExp(`Alchemical Savant adds ${im} to the Fire Bolt damage roll`))).toHaveLength(1);
    expect(me.flags.some((f) => f.startsWith("cast:"))).toBe(false);
    me.hp = 5;
    castSpell(ctx, s, me, { spell: "Healing Word", targetIds: ["p1"] });
    expect(lines(s, new RegExp(`Alchemical Savant adds ${im} to the Healing Word healing roll`))).toHaveLength(1);
    // Thunder is not one of the four damage types; a save spell's single roll gets it for every target.
    const hooks = artificer.Alchemist!;
    const thunderwave = data.spells.require("Thunderwave"), acid = data.spells.require("Acid Splash"), bolt = data.spells.require("Fire Bolt");
    expect(hooks.spellDamage!(ctx, s, me, me, thunderwave, ogre, "thunder")).toBe(0);
    expect(hooks.spellDamage!(ctx, s, me, me, acid, ogre, "acid")).toBe(im);
    expect(hooks.spellDamage!(ctx, s, me, me, acid, ogre, "acid")).toBe(im);
    hooks.afterCast!(ctx, s, me, me, acid, { slotLevel: 0, targets: [], kind: "action", slotUsed: null });
    expect(hooks.spellDamage!(ctx, s, me, me, bolt, ogre, "fire")).toBe(im);
    expect(hooks.spellDamage!(ctx, s, me, me, bolt, ogre, "fire")).toBe(0);
  });

  // If this fails: Chemical Mastery (TCE p.16) lost its resistances, poison immunity or its free, slotless Heal.
  it("Chemical Mastery: resists acid and poison, can't be poisoned, and casts heal once without a slot", () => {
    const ch = hero("Artificer", "Alchemist", 15, [], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "mastery");
    const me = byId(s, "p1");
    expect(me.resist).toEqual(expect.arrayContaining(["acid", "poison"]));
    expect(me.conditionImmune).toContain("poisoned");
    giveTurn(s, "p1");
    const slots = [...me.slots], spells = [...me.spells];
    me.hp = 10;
    useFeature(ctx, s, me, "sub-chem-heal", { targetId: "p1" });
    // Heal restores a flat 70 (no roll for Alchemical Savant to add to).
    expect(me.hp).toBe(Math.min(me.maxHp, 80));
    expect(me.slots).toEqual(slots);
    expect(me.spells).toEqual(spells);
    expect(me.uses["feat:Chemical Mastery: Heal"]).toBe(0);
    giveTurn(s, "p1");
    expect(() => useFeature(ctx, s, me, "sub-chem-heal", { targetId: "p1" })).toThrow();
  });
});

describe("Artillerist", () => {
  // If this fails: Arcane Firearm (TCE p.19) stopped adding a d8 once per artificer spell, or adds it to other spells.
  it("Arcane Firearm adds one d8 to an artificer spell's damage: once per casting, shared by a save spell's targets", () => {
    const ch = hero("Artificer", "Artillerist", 5, [], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "firearm");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    dummy(ogre);
    me.spells.push("Fire Bolt");
    giveTurn(s, "p1");
    castSpell(ctx, s, me, { spell: "Fire Bolt", targetIds: ["m1"] });
    expect(lines(s, /Arcane Firearm adds [1-8] to the Fire Bolt damage/)).toHaveLength(1);
    const hooks = artificer.Artillerist!;
    const thunderwave = data.spells.require("Thunderwave"), ray = data.spells.require("Scorching Ray"), hands = data.spells.require("Burning Hands");
    const first = hooks.spellDamage!(ctx, s, me, me, thunderwave, ogre, "thunder");
    expect(first).toBeGreaterThanOrEqual(1); expect(first).toBeLessThanOrEqual(8);
    expect(hooks.spellDamage!(ctx, s, me, me, thunderwave, ogre, "thunder")).toBe(first);
    hooks.afterCast!(ctx, s, me, me, thunderwave, { slotLevel: 1, targets: [], kind: "action", slotUsed: 1 });
    expect(hooks.spellDamage!(ctx, s, me, me, ray, ogre, "fire")).toBeGreaterThan(0);
    expect(hooks.spellDamage!(ctx, s, me, me, ray, ogre, "fire")).toBe(0);
    hooks.afterCast!(ctx, s, me, me, ray, { slotLevel: 2, targets: [], kind: "action", slotUsed: 2 });
    // Burning Hands is not an artificer spell.
    expect(hooks.spellDamage!(ctx, s, me, me, hands, ogre, "fire")).toBe(0);
  });
});

describe("Battle Smith", () => {
  // If this fails: Battle Ready (TCE p.19) no longer grants martial weapons or Intelligence with a magic weapon.
  it("Battle Ready: proficiency with martial weapons, Intelligence for attack and damage with a magic weapon", () => {
    const plain = hero("Artificer", "Battle Smith", 5, ["Longsword"], SMART);
    const lc = characterCombatant(data, plain, "p1", { x: 0, y: 0 }).attacks.find((o) => o.name === "Longsword");
    expect(lc?.toHit).toBe(abilityMod(plain.abilities.str) + 3);
    const ch = hero("Artificer", "Battle Smith", 5, ["Silver Sword"], SMART);
    const im = abilityMod(ch.abilities.int);
    const sword = characterCombatant(data, ch, "p1", { x: 0, y: 0 }).attacks.find((o) => o.name === "Silver Sword");
    expect(sword).toMatchObject({ toHit: im + 3 + 3, ability: "int" });
    expect(sword?.damage[0]?.dice).toBe(String(1 + 3 + im));
    const before = hero("Artificer", "Alchemist", 5, ["Silver Sword"], SMART);
    expect(characterCombatant(data, before, "p1", { x: 0, y: 0 }).attacks.find((o) => o.name === "Silver Sword")?.toHit).toBe(abilityMod(before.abilities.str) + 3);
  });

  // If this fails: Arcane Jolt (TCE p.20) no longer adds 2d6 force once per turn on a magic weapon hit, or never heals.
  it("Arcane Jolt: 2d6 force once a turn on a magic weapon hit (companion), or 2d6 healing for a downed ally near the target", () => {
    const ch = hero("Artificer", "Battle Smith", 9, ["Silver Sword"], SMART);
    ch.companion = true;
    const uses = Math.max(1, abilityMod(ch.abilities.int));
    expect(featurePools(data, ch)["Arcane Jolt"]).toEqual({ max: uses, per: "long" });
    const ally = hero("Fighter", undefined, 3);
    ally.id = "ally"; ally.name = "Ally";
    const { ctx, s } = arena([ch, ally], ["Ogre"], "jolt");
    bright(s);
    const me = byId(s, "p1"), friend = byId(s, "p2"), ogre = byId(s, "m1");
    dummy(ogre);
    giveTurn(s, "p1");
    const hits = attackAction(ctx, s, me, "m1", "Multiattack").filter((r) => r.hit);
    expect(hits.length).toBe(2);
    expect(lines(s, /Arcane Jolt deals \d+ force to Ogre/)).toHaveLength(1);
    expect(me.uses["feat:Arcane Jolt"]).toBe(uses - 1);
    friend.hp = 0;
    friend.pos = { x: 5, y: 4 };
    giveTurn(s, "p1");
    s.turnIndex = s.order.indexOf("p1"); s.round += 1;
    expect(attackAction(ctx, s, me, "m1", "Silver Sword")[0]?.hit).toBe(true);
    expect(lines(s, /Arcane Jolt mends Ally/)).toHaveLength(1);
    expect(friend.hp).toBeGreaterThanOrEqual(2);
    expect(friend.hp).toBeLessThanOrEqual(12);
    expect(me.uses["feat:Arcane Jolt"]).toBe(uses - 2);
  });

  // If this fails: a player's Arcane Jolt fires without being switched on, or the toggle does nothing.
  it("a player's Arcane Jolt waits for its toggle", () => {
    const ch = hero("Artificer", "Battle Smith", 9, ["Silver Sword"], SMART);
    const { ctx, s } = arena([ch], ["Ogre"], "toggle");
    bright(s);
    const me = byId(s, "p1"), ogre = byId(s, "m1");
    dummy(ogre);
    giveTurn(s, "p1");
    attackAction(ctx, s, me, "m1", "Multiattack");
    expect(lines(s, /Arcane Jolt/)).toHaveLength(0);
    giveTurn(s, "p1");
    s.round += 1;
    useFeature(ctx, s, me, "sub-arcane-jolt");
    attackAction(ctx, s, me, "m1", "Multiattack");
    expect(lines(s, /Arcane Jolt deals/)).toHaveLength(1);
  });
});

describe("artificer companions", () => {
  // If this fails: an artificer specialist's hooks make the AI or the engine throw in a real fight.
  it("companions of every specialist fight AI battles at 3rd, 9th and 15th level without crashing, spending their features", () => {
    const failures: string[] = [];
    const used = new Set<string>();
    // A dice-less magic weapon (Silver Sword) breaks the engine's own damage rolls for anyone but a Battle Smith, whose
    // Intelligence swap rewrites the damage as a plain number; the others carry a Longsword.
    for (const sub of ["Alchemist", "Armorer", "Artillerist", "Battle Smith"]) for (const level of [3, 9, 15]) for (const gear of [["Chain Mail"], ["Scale Mail", "Light Crossbow"], [sub === "Battle Smith" ? "Silver Sword" : "Longsword", "Shield", "Scale Mail"]]) {
      const ch = hero("Artificer", sub, level, gear, SMART);
      ch.companion = true;
      ch.knownSpells.push("Fire Bolt");
      try {
        const { ctx, s } = arena([ch], ["Ogre", "Orc"], `ai-${sub}-${level}-${gear.length}`);
        for (let guard = 0; guard < 200 && !s.over && s.round <= 12; guard++) {
          playAiTurn(ctx, s);
          if (s.over) break;
          endTurn(ctx, s);
        }
        for (const l of s.log) for (const k of ["Arcane Jolt", "Defensive Field", "Thunder Gauntlets", "Lightning Launcher", "experimental elixir"]) if (l.text.includes(k)) used.add(k);
        syncBack(data, s, [ch]);
      } catch (e) { failures.push(`${sub} ${level} ${gear.join("+")}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" ")}`); }
    }
    expect(failures).toEqual([]);
    expect([...used]).toEqual(expect.arrayContaining(["Arcane Jolt", "Thunder Gauntlets", "Lightning Launcher"]));
  });
});
