import { describe, expect, it } from "vitest";
import {
  type Combatant, type CombatState, addCondition, applyDamage, beginTurn, byId, endTurn, moveTo, resolveAttack, rollSave, startCombat, syncBack,
} from "../src/engine/combat.js";
import type { Character } from "../src/engine/character.js";
import type { Environment, Pos } from "../src/engine/environment.js";
import { featurePools } from "../src/engine/featureRules.js";
import { aiFeaturesAfter, aiFeaturesBefore, featureRows, useFeature } from "../src/engine/features.js";
import { createRng, type Rng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { cosmicOmenOf } from "../src/engine/subclass/druid.js";
import { data, giveTurn, hero } from "./subclass-helpers.js";

/** Every die comes up at its highest (d20s are 20s) or at its lowest (d20s are 1s). */
const fixedRng = (high: boolean): Rng => ({ next: () => (high ? 0.999999 : 0), int: (a, b) => (high ? b : a), pick: (xs) => xs[high ? xs.length - 1 : 0] as never, state: 0 });

/** A bright, open 20x14 field; party and foes where given. */
function field(party: Character[], foes: string[], at: { party: Pos[]; foes: Pos[] }): { ctx: { data: typeof data; rng: Rng }; s: CombatState } {
  const env: Environment = { width: 20, height: 14, cells: new Array(20 * 14).fill("floor"), theme: "open", ambient: "bright", weather: "clear", lights: [], revision: 0 };
  const ctx = { data, rng: createRng("druid") as Rng };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), { env, placement: at });
  return { ctx, s };
}
const lastLog = (s: CombatState, re: RegExp) => [...s.log].reverse().find((l) => re.test(l.text));

describe("Circle of the Land", () => {
  // If this fails: Nature's Ward (PHB p.69) no longer makes the druid immune to poison or lets fey and elementals charm it.
  it("Nature's Ward: poison immunity, and no charm or fear from fey", () => {
    const d = hero("Druid", "Circle of the Land", 10);
    const { ctx, s } = field([d], ["Dryad", "Goblin"], { party: [{ x: 4, y: 3 }], foes: [{ x: 5, y: 3 }, { x: 5, y: 5 }] });
    const c = byId(s, "p1"), dryad = byId(s, "m1"), goblin = byId(s, "m2");
    expect(c.immune).toContain("poison");
    expect(c.conditionImmune).toContain("poisoned");
    expect(addCondition(c, { name: "poisoned" })).toBe(false);
    giveTurn(s, dryad.id);
    addCondition(c, { name: "charmed", sourceId: dryad.id });
    addCondition(c, { name: "frightened", sourceId: goblin.id });
    endTurn(ctx, s);
    expect(c.conditions.map((x) => x.name)).toEqual(["frightened"]);
    expect(hero("Druid", "Circle of the Land", 9).features).not.toContain("Nature's Ward");
  });

  // If this fails: Nature's Sanctuary (PHB p.69) no longer turns a beast's attack aside on a failed Wisdom save, or a beast that
  // saved is not immune afterwards.
  it("Nature's Sanctuary: a beast that fails the Wisdom save misses; one that saves is immune", () => {
    const d = hero("Druid", "Circle of the Land", 14);
    const { ctx, s } = field([d], ["Wolf", "Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 5, y: 3 }, { x: 5, y: 4 }] });
    const c = byId(s, "p1"), wolf = byId(s, "m1"), ogre = byId(s, "m2");
    const bite = wolf.attacks.find((a) => a.kind === "attack") as NonNullable<Combatant["attacks"][number]>;
    ctx.rng = fixedRng(true);
    wolf.saves.wis = -30;
    const hp = c.hp;
    const miss = resolveAttack(ctx, s, wolf, c, bite);
    expect(miss.hit).toBe(false);
    expect(miss.roll).toBe(0);
    expect(c.hp).toBe(hp);
    expect(lastLog(s, /WIS save vs Nature's Sanctuary/)?.text).toContain(`DC ${8 + 5 + 2}`);
    wolf.saves.wis = 0;
    expect(resolveAttack(ctx, s, wolf, c, bite).hit).toBe(true);
    expect(wolf.effects).toContain(`sanctuary-immune:${c.id}`);
    const saves = s.log.filter((l) => /Nature's Sanctuary/.test(l.text)).length;
    resolveAttack(ctx, s, wolf, c, bite);
    expect(s.log.filter((l) => /Nature's Sanctuary/.test(l.text)).length).toBe(saves);
    // An ogre is a giant, not a beast or plant.
    resolveAttack(ctx, s, ogre, c, ogre.attacks.find((a) => a.kind === "attack") as NonNullable<Combatant["attacks"][number]>);
    expect(s.log.filter((l) => /Nature's Sanctuary/.test(l.text)).length).toBe(saves);
  });
});

describe("Circle of Dreams", () => {
  // If this fails: Balm of the Summer Court (XGtE p.23) lost its pool of d6s, its half-level cap, or its temporary hit points.
  it("Balm of the Summer Court heals the dice spent and gives 1 temp HP per die", () => {
    const d = hero("Druid", "Circle of Dreams", 6), f = hero("Fighter", undefined, 6);
    f.id = "f";
    expect(featurePools(data, d)["Balm of the Summer Court"]).toEqual({ max: 6, per: "long" });
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 10, y: 3 }], foes: [{ x: 15, y: 9 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2");
    ally.hp = 1;
    giveTurn(s, c.id);
    const ids = featureRows(ctx, s, c).map((r) => r.id).filter((id) => id.startsWith("sub-balm-"));
    expect(ids).toEqual(["sub-balm-1", "sub-balm-2", "sub-balm-3"]);
    ctx.rng = fixedRng(true);
    useFeature(ctx, s, c, "sub-balm-3", { targetId: ally.id });
    expect(ally.hp).toBe(1 + 18);
    expect(ally.temp).toBe(3);
    expect(c.uses["feat:Balm of the Summer Court"]).toBe(3);
    expect(c.turn.bonus).toBe(false);
    expect(() => useFeature(ctx, s, c, "sub-balm-1", { targetId: ally.id })).toThrow(/bonus action/);
  });

  // If this fails: Hidden Paths (XGtE p.23) no longer teleports 60 ft as a bonus action, Wisdom modifier times per long rest.
  it("Hidden Paths teleports up to 60 ft to a space the druid sees", () => {
    const d = hero("Druid", "Circle of Dreams", 10);
    expect(featurePools(data, d)["Hidden Paths"]).toEqual({ max: 2, per: "long" });
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 5, y: 3 }] });
    const c = byId(s, "p1");
    giveTurn(s, c.id);
    expect(() => useFeature(ctx, s, c, "sub-hidden-path", { point: { x: 17, y: 3 } })).toThrow(/60 ft/);
    useFeature(ctx, s, c, "sub-hidden-path", { point: { x: 16, y: 3 } });
    expect(c.pos).toEqual({ x: 16, y: 3 });
    expect(c.turn.bonus).toBe(false);
    expect(c.turn.movement).toBe(c.speed);
    expect(c.uses["feat:Hidden Paths"]).toBe(1);
  });

  // If this fails: a companion Dreams druid stopped spending Balm of the Summer Court on a downed ally.
  it("a companion spends Balm on a downed ally", () => {
    const d = hero("Druid", "Circle of Dreams", 4), f = hero("Fighter", undefined, 4);
    f.id = "f";
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 6, y: 3 }], foes: [{ x: 15, y: 9 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2");
    c.kind = "companion";
    ally.hp = 0;
    giveTurn(s, c.id);
    aiFeaturesAfter(ctx, s, c, () => undefined);
    expect(ally.hp).toBeGreaterThan(0);
    expect(c.uses["feat:Balm of the Summer Court"]).toBe(2);
  });
});

describe("Circle of the Shepherd", () => {
  // If this fails: the bear spirit (XGtE p.25) stopped giving 5 + druid level temporary HP or advantage on Strength saves in its aura.
  it("Spirit Totem, bear: temp HP to the party in the aura and advantage on Strength saves", () => {
    const d = hero("Druid", "Circle of the Shepherd", 2), f = hero("Fighter", undefined, 2), far = hero("Fighter", undefined, 2);
    f.id = "f"; far.id = "g";
    const { ctx, s } = field([d, f, far], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 8, y: 3 }, { x: 4, y: 12 }], foes: [{ x: 15, y: 3 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2"), out = byId(s, "p3");
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "sub-totem-bear", { point: { x: 6, y: 3 } });
    expect([c.temp, ally.temp, out.temp]).toEqual([7, 7, 0]);
    expect(c.uses["feat:Spirit Totem"]).toBe(0);
    rollSave(ctx, s, ally, "str", 15);
    expect(s.log[s.log.length - 1]?.rolls?.[0]?.dice).toHaveLength(2);
    rollSave(ctx, s, out, "str", 15);
    expect(s.log[s.log.length - 1]?.rolls?.[0]?.dice).toHaveLength(1);
    // The spirit lasts 1 minute: gone when the same turn comes round ten rounds later.
    s.round += 10;
    beginTurn(ctx, s);
    expect(c.effects.some((e) => e.startsWith("totem:"))).toBe(false);
  });

  // If this fails: the hawk spirit (XGtE p.25) no longer spends the druid's reaction to give an ally's attack advantage.
  it("Spirit Totem, hawk: the druid's reaction gives advantage on an attack against a foe in the aura", () => {
    const d = hero("Druid", "Circle of the Shepherd", 2), f = hero("Fighter", undefined, 2, ["Longsword"]);
    f.id = "f";
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 9, y: 3 }], foes: [{ x: 10, y: 3 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m1");
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "sub-totem-hawk", { point: { x: 10, y: 4 } });
    resolveAttack(ctx, s, ally, ogre, ally.attacks.find((a) => a.name === "Longsword") as NonNullable<Combatant["attacks"][number]>);
    expect(lastLog(s, /attacks Ogre with Longsword/)?.text).toMatch(/\(adv\).*hawk spirit/);
    expect(c.turn.reaction).toBe(false);
  });

  // If this fails: the unicorn spirit (XGtE p.25) no longer heals the druid's side in the aura by the druid level after a slot heal.
  it("Spirit Totem, unicorn: a slot healing spell also heals each hurt ally in the aura by the druid level", () => {
    const d = hero("Druid", "Circle of the Shepherd", 4), f = hero("Fighter", undefined, 4);
    f.id = "f";
    d.preparedSpells.push("Cure Wounds");
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 5, y: 3 }], foes: [{ x: 15, y: 9 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2");
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "sub-totem-unicorn", { point: { x: 4, y: 4 } });
    ally.hp = ally.maxHp - 20;
    c.hp = c.maxHp - 10;
    ctx.rng = fixedRng(true);
    castSpell(ctx, s, c, { spell: "Cure Wounds", targetIds: [ally.id] });
    // Cure Wounds: 1d8 + Wisdom (8 + 2), then the unicorn: 4 each.
    expect(ally.hp).toBe(ally.maxHp - 20 + 10 + 4);
    expect(c.hp).toBe(c.maxHp - 10 + 4);
  });
});

describe("Circle of Spores", () => {
  // If this fails: Halo of Spores (TCE p.37) no longer answers a foe moving within 10 ft or starting its turn there, or its die
  // stopped growing with level / doubling under Symbiotic Entity.
  it("Halo of Spores: a reaction for 1d4 necrotic (Con save), doubled by Symbiotic Entity", () => {
    const d = hero("Druid", "Circle of Spores", 2);
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 9, y: 3 }] });
    const c = byId(s, "p1"), ogre = byId(s, "m1");
    ogre.saves.con = -30;
    ctx.rng = fixedRng(true);
    giveTurn(s, ogre.id);
    moveTo(ctx, s, ogre, { x: 7, y: 3 });
    expect(ogre.hp).toBe(ogre.maxHp);
    moveTo(ctx, s, ogre, { x: 6, y: 3 });
    expect(ogre.hp).toBe(ogre.maxHp - 4);
    expect(c.turn.reaction).toBe(false);
    expect(lastLog(s, /CON save vs Halo of Spores/)?.text).toContain(`DC ${8 + 2 + 2}`);
    // Symbiotic Entity: the die is rolled twice; the ogre starts its turn within 10 ft.
    giveTurn(s, c.id);
    useFeature(ctx, s, c, "symbiotic-entity");
    const before = ogre.hp;
    s.turnIndex = s.order.indexOf(ogre.id);
    beginTurn(ctx, s);
    expect(ogre.hp).toBe(before - 8);
  });

  // If this fails: Spreading Spores (TCE p.37) stopped dealing the Halo damage in its cube, or the Halo reaction still works
  // while the cube is up.
  it("Spreading Spores: a 10 ft cube of Halo damage that suppresses the Halo reaction", () => {
    const d = hero("Druid", "Circle of Spores", 10);
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 12, y: 3 }] });
    const c = byId(s, "p1"), ogre = byId(s, "m1");
    giveTurn(s, c.id);
    expect(featureRows(ctx, s, c).find((r) => r.id === "sub-spreading-spores")?.blocked).toMatch(/Symbiotic/);
    useFeature(ctx, s, c, "symbiotic-entity");
    useFeature(ctx, s, c, "sub-spreading-spores", { point: { x: 6, y: 3 } });
    ogre.saves.con = -30;
    ctx.rng = fixedRng(true);
    giveTurn(s, ogre.id);
    moveTo(ctx, s, ogre, { x: 7, y: 3 });
    // 2d8 (10th level, doubled by Symbiotic Entity), once per turn.
    expect(ogre.hp).toBe(ogre.maxHp - 16);
    moveTo(ctx, s, ogre, { x: 5, y: 3 });
    expect(ogre.hp).toBe(ogre.maxHp - 16);
    expect(c.turn.reaction).toBe(true);
  });

  // If this fails: Fungal Body (TCE p.37) stopped turning critical hits into normal hits or granting its condition immunities.
  it("Fungal Body: no crits against the druid unless incapacitated; condition immunities", () => {
    const d = hero("Druid", "Circle of Spores", 14);
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 5, y: 3 }] });
    const c = byId(s, "p1"), ogre = byId(s, "m1");
    expect(c.conditionImmune).toEqual(expect.arrayContaining(["blinded", "deafened", "frightened", "poisoned"]));
    ctx.rng = fixedRng(true);
    const club = ogre.attacks.find((a) => a.kind === "attack") as NonNullable<Combatant["attacks"][number]>;
    c.hp = c.maxHp = 500;
    const r = resolveAttack(ctx, s, ogre, c, club);
    expect(r.hit).toBe(true);
    expect(r.crit).toBe(false);
    addCondition(c, { name: "stunned" });
    expect(resolveAttack(ctx, s, ogre, c, club).crit).toBe(true);
  });
});

describe("Circle of Stars", () => {
  // If this fails: Star Map (TCE p.38) no longer casts guiding bolt without a slot proficiency-bonus times, or then blocks slot casts.
  it("Star Map: guiding bolt without a slot, proficiency bonus times, then with slots", () => {
    const d = hero("Druid", "Circle of Stars", 2);
    expect(featurePools(data, d)["Star Map"]).toEqual({ max: 2, per: "long" });
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 8, y: 3 }] });
    const c = byId(s, "p1"), ogre = byId(s, "m1");
    const slots = c.slots[0];
    for (let i = 0; i < 2; i++) { giveTurn(s, c.id); castSpell(ctx, s, c, { spell: "Guiding Bolt", targetIds: [ogre.id] }); }
    expect(c.slots[0]).toBe(slots);
    expect(c.uses["feat:Star Map"]).toBe(0);
    expect(s.log.filter((l) => l.text === "Hero casts Guiding Bolt via Star Map.")).toHaveLength(2);
    giveTurn(s, c.id);
    castSpell(ctx, s, c, { spell: "Guiding Bolt", targetIds: [ogre.id] });
    expect(c.slots[0]).toBe((slots as number) - 1);
    expect(s.log.filter((l) => l.text === "Hero casts Guiding Bolt.")).toHaveLength(1);
  });

  // If this fails: Cosmic Omen (TCE p.39) no longer rolls Weal or Woe once per long rest, keeps it between fights, or adds/subtracts
  // its d6 with the druid's reaction.
  it("Cosmic Omen: Weal adds a d6 to an ally's save; the omen holds until a long rest", () => {
    const d = hero("Druid", "Circle of Stars", 6), f = hero("Fighter", undefined, 6);
    f.id = "f";
    const pools = featurePools(data, d);
    expect(pools["Cosmic Omen"]).toEqual({ max: 3, per: "long" });
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 6, y: 3 }], foes: [{ x: 15, y: 9 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2");
    ctx.rng = fixedRng(true);
    s.turnIndex = s.order.indexOf(c.id);
    beginTurn(ctx, s);
    expect(lastLog(s, /reads the stars/)?.text).toContain("Weal");
    rollSave(ctx, s, ally, "wis", 8 + ally.saves.wis + 10);
    expect(lastLog(s, /WIS save/)?.text).toContain("+6");
    expect(c.turn.reaction).toBe(false);
    expect(c.uses["feat:Cosmic Omen"]).toBe(2);
    syncBack(data, s, [d, f]);
    expect(cosmicOmenOf(d)).toBe("weal");
    const again = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 6, y: 3 }], foes: [{ x: 15, y: 9 }] });
    const c2 = byId(again.s, "p1");
    again.s.turnIndex = again.s.order.indexOf(c2.id);
    beginTurn(again.ctx, again.s);
    expect(again.s.log.some((l) => /reads the stars/.test(l.text))).toBe(false);
    expect(c2.uses["feat:Cosmic Omen"]).toBe(2);
  });

  // If this fails: the Woe omen (TCE p.39) no longer subtracts its d6 from a foe's save.
  it("Cosmic Omen: Woe subtracts a d6 from a foe's save", () => {
    const d = hero("Druid", "Circle of Stars", 6);
    const { ctx, s } = field([d], ["Ogre"], { party: [{ x: 4, y: 3 }], foes: [{ x: 6, y: 3 }] });
    const c = byId(s, "p1"), ogre = byId(s, "m1");
    ctx.rng = fixedRng(false);
    s.turnIndex = s.order.indexOf(c.id);
    beginTurn(ctx, s);
    expect(lastLog(s, /reads the stars/)?.text).toContain("Woe");
    rollSave(ctx, s, ogre, "dex", ogre.saves.dex + 10);
    expect(lastLog(s, /DEX save/)?.text).toContain("-1");
    expect(c.uses["feat:Cosmic Omen"]).toBe(2);
  });
});

describe("Circle of Wildfire", () => {
  // If this fails: Cauterizing Flames (TCE p.40) no longer leaves a flame where a creature died, or the druid's reaction no longer
  // burns a foe / heals an ally that enters it for 2d10 + Wisdom.
  it("Cauterizing Flames: a death leaves a flame that burns foes and heals allies for 2d10 + Wisdom", () => {
    const d = hero("Druid", "Circle of Wildfire", 10), f = hero("Fighter", undefined, 10);
    f.id = "f";
    expect(featurePools(data, d)["Cauterizing Flames"]).toEqual({ max: 4, per: "long" });
    const { ctx, s } = field([d, f], ["Goblin", "Ogre", "Goblin"], { party: [{ x: 4, y: 3 }, { x: 4, y: 6 }], foes: [{ x: 6, y: 3 }, { x: 9, y: 3 }, { x: 5, y: 6 }] });
    const c = byId(s, "p1"), ally = byId(s, "p2"), ogre = byId(s, "m2");
    applyDamage(ctx, s, byId(s, "m1"), 100, "fire", { by: c });
    expect(c.effects).toContain(`cflame:6,3:${s.round}:${s.turnIndex}`);
    ctx.rng = fixedRng(true);
    giveTurn(s, ogre.id);
    moveTo(ctx, s, ogre, { x: 6, y: 3 });
    expect(ogre.hp).toBe(ogre.maxHp - 22);
    expect(c.uses["feat:Cauterizing Flames"]).toBe(3);
    c.turn.reaction = true;
    applyDamage(ctx, s, byId(s, "m3"), 100, "fire", { by: c });
    ally.hp = 10;
    giveTurn(s, ally.id);
    moveTo(ctx, s, ally, { x: 5, y: 6 });
    expect(ally.hp).toBe(32);
    expect(c.effects.some((e) => e.startsWith("cflame:"))).toBe(false);
  });
});

describe("druid circle companions", () => {
  // If this fails: a companion Shepherd druid no longer calls its spirit totem when a fight starts.
  it("a companion Shepherd calls the bear over the party", () => {
    const d = hero("Druid", "Circle of the Shepherd", 3), f = hero("Fighter", undefined, 3);
    f.id = "f";
    const { ctx, s } = field([d, f], ["Ogre"], { party: [{ x: 4, y: 3 }, { x: 5, y: 3 }], foes: [{ x: 14, y: 3 }] });
    const c = byId(s, "p1");
    c.kind = "companion";
    giveTurn(s, c.id);
    aiFeaturesBefore(ctx, s, c);
    expect(c.effects.some((e) => e.startsWith("totem:bear:"))).toBe(true);
    expect(byId(s, "p2").temp).toBe(8);
  });
});
