/** Cleric domain features in a fight (src/engine/subclass/cleric/). Rule references are in the module's comments. */
import { describe, expect, it } from "vitest";
import type { Character } from "../src/engine/character.js";
import { type Combatant, type CombatState, applyDamage, attackModifiers, lightField, resolveAttack, startCombat } from "../src/engine/combat.js";
import { lightAt } from "../src/engine/environment.js";
import { createRng } from "../src/engine/rng.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { castSpell } from "../src/engine/spellcast.js";
import { abilityMod } from "../src/engine/tables.js";
import {
  subAfterCast, subAfterRoll, subCastKind, subSpellDamage, subSpellMaxDamage, subSpellSave, subToHit, subTurnEnd, subTurnStart,
} from "../src/engine/subclass/index.js";
import { type Ctx, arena, characterCombatant, data, giveTurn, hero } from "./subclass-helpers.js";

const WIS16 = { str: 16, dex: 14, con: 14, int: 10, wis: 16, cha: 10 };

/** A cleric of `domain` at `level` (Wisdom 16, mace and chain mail), optionally with a fighter ally, against `foes`. */
function fight(domain: string, level: number, foes: string[], o: { ally?: boolean; seed?: string; gear?: string[] } = {}): { ctx: Ctx; s: CombatState; me: Combatant; ally: Combatant; foes: Combatant[] } {
  const party: Character[] = [hero("Cleric", domain, level, o.gear ?? ["Mace", "Chain Mail"], WIS16)];
  if (o.ally) { const f = hero("Fighter", undefined, level, ["Longsword"]); f.id = "ally"; f.name = "Ally"; party.push(f); }
  const { ctx, s } = arena(party, foes, o.seed ?? "cleric");
  const me = s.combatants.find((c) => c.side === "party" && c.sub?.cls === "Cleric") as Combatant;
  const ally = s.combatants.find((c) => c.side === "party" && c.id !== me.id) as Combatant;
  return { ctx, s, me, ally, foes: s.combatants.filter((c) => c.side === "foes") };
}
const opt = (c: Combatant, name: string) => c.attacks.find((a) => a.name === name) as Combatant["attacks"][number];
const logText = (s: CombatState): string => s.log.map((l) => l.text).join("\n");
const cd = (c: Combatant): number => c.uses["feat:Channel Divinity"] ?? 0;
const row = (ctx: Ctx, s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
const sureHit = (t: Combatant): void => { t.ac = -30; };
const failSaves = (t: Combatant): void => { for (const k of Object.keys(t.saves) as (keyof Combatant["saves"])[]) t.saves[k] = -30; };
const roll = (d20: number, total: number, ac: number) => ({ d20, total, ac, hit: d20 === 20 || (d20 !== 1 && total >= ac), crit: d20 === 20 });

describe("Cleric: Knowledge Domain", () => {
  // If this fails: Potent Spellcasting (PHB p.60) no longer adds the Wisdom modifier to cleric cantrip damage from 8th level.
  it("adds Wisdom to cleric cantrip damage from 8th level", () => {
    const { ctx, s, me, foes } = fight("Knowledge Domain", 8, ["Ogre"]);
    const flame = data.spells.require("Sacred Flame");
    expect(subSpellDamage(ctx, s, me, flame, foes[0] as Combatant, "radiant")).toBe(abilityMod(me.abilities.wis));
    expect(subSpellDamage(ctx, s, me, data.spells.require("Guiding Bolt"), foes[0] as Combatant, "radiant")).toBe(0);
    const low = fight("Knowledge Domain", 7, ["Ogre"]);
    expect(subSpellDamage(low.ctx, low.s, low.me, flame, low.foes[0] as Combatant, "radiant")).toBe(0);
  });
});

describe("Cleric: Life Domain", () => {
  // If this fails: Disciple of Life, Supreme Healing or Blessed Healer (PHB p.60) changed: Cure Wounds should heal 8 + Wis + 3 and the cleric 3.
  it("maximizes and boosts a healing spell and heals the cleric too", () => {
    const { ctx, s, me, ally } = fight("Life Domain", 17, ["Ogre"], { ally: true });
    ally.pos = { x: 3, y: 3 };
    ally.hp = 1; me.hp = 10;
    giveTurn(s, me.id);
    castSpell(ctx, s, me, { spell: "Cure Wounds", slotLevel: 1, targetIds: [ally.id] });
    expect(ally.hp).toBe(Math.min(ally.maxHp, 1 + 8 + abilityMod(me.abilities.wis) + 3));
    expect(me.hp).toBe(13);
  });

  // If this fails: Preserve Life (PHB p.60) no longer shares 5 x cleric level hit points, up to half each creature's maximum.
  it("shares Preserve Life up to half a creature's hit points", () => {
    const { ctx, s, me, ally } = fight("Life Domain", 2, ["Ogre"], { ally: true });
    giveTurn(s, me.id);
    expect(row(ctx, s, me, "sub-preserve-life")?.blocked).toBe("no one within 30 ft is below half their hit points");
    ally.hp = 1;
    useFeature(ctx, s, me, "sub-preserve-life");
    expect(ally.hp).toBe(1 + Math.min(10, Math.floor(ally.maxHp / 2) - 1));
    expect(cd(me)).toBe(0);
    expect(me.turn.action).toBe(false);
  });

  // If this fails: Divine Strike (PHB p.60) no longer adds 1d8 radiant once per turn to a weapon hit.
  it("adds Divine Strike once per turn", () => {
    const { ctx, s, me, foes } = fight("Life Domain", 8, ["Ogre"], { seed: "ds-life" });
    const ogre = foes[0] as Combatant;
    sureHit(ogre);
    giveTurn(s, me.id);
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    const strikes = s.log.filter((l) => /Divine Strike deals \d+ radiant/.test(l.text));
    expect(strikes).toHaveLength(1);
  });

  // If this fails: a companion Life cleric no longer spends Preserve Life on a downed ally.
  it("has a companion use Preserve Life for a downed ally", async () => {
    const { ctx, s, me, ally } = fight("Life Domain", 4, ["Ogre"], { ally: true });
    me.kind = "companion";
    ally.hp = 0;
    giveTurn(s, me.id);
    const { subAiBefore } = await import("../src/engine/subclass/index.js");
    const usable = (id: string): boolean => { const r = row(ctx, s, me, id); return r !== undefined && r.blocked === undefined; };
    const acted = subAiBefore(ctx, s, me, usable, (id, aim) => { useFeature(ctx, s, me, id, aim ?? {}); return true; });
    expect(acted).toBe(true);
    expect(ally.hp).toBe(Math.min(20, Math.floor(ally.maxHp / 2)));
  });
});

describe("Cleric: Light Domain", () => {
  // If this fails: Warding Flare (PHB p.61) no longer imposes disadvantage on an attack against the cleric with its reaction.
  it("flares against an attacker", () => {
    const { ctx, s, me, foes } = fight("Light Domain", 1, ["Goblin"]);
    const before = me.uses["feat:Warding Flare"] as number;
    expect(before).toBe(abilityMod(me.abilities.wis));
    resolveAttack(ctx, s, foes[0] as Combatant, me, opt(foes[0] as Combatant, "Scimitar"));
    expect(me.uses["feat:Warding Flare"]).toBe(before - 1);
    expect(me.turn.reaction).toBe(false);
    expect(logText(s)).toContain("Warding Flare");
  });

  // If this fails: Improved Flare (PHB p.61) no longer protects an ally, or spends flares on allies that are not hurt.
  it("flares for a bloodied ally from 6th level", () => {
    const { ctx, s, me, ally, foes } = fight("Light Domain", 6, ["Goblin"], { ally: true });
    const gob = foes[0] as Combatant;
    ally.pos = { x: 5, y: 4 };
    resolveAttack(ctx, s, gob, ally, opt(gob, "Scimitar"));
    expect(me.turn.reaction).toBe(true);
    ally.hp = Math.floor(ally.maxHp / 2);
    resolveAttack(ctx, s, gob, ally, opt(gob, "Scimitar"));
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Radiance of the Dawn (PHB p.61) no longer deals 2d10 + cleric level radiant to foes within 30 ft or dispels magical darkness.
  it("burns foes and dispels magical darkness with Radiance of the Dawn", () => {
    const { ctx, s, me, foes } = fight("Light Domain", 2, ["Ogre", "Ogre"]);
    for (const f of foes) failSaves(f);
    s.env.lights.push({ id: "dark", pos: { x: 6, y: 4 }, brightFeet: 0, dimFeet: 15, magicalDarkness: true });
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-radiance-of-the-dawn");
    const lost = foes.map((f) => f.maxHp - f.hp);
    expect(lost[0]).toBe(lost[1]);
    expect(lost[0]).toBeGreaterThanOrEqual(4);
    expect(lost[0]).toBeLessThanOrEqual(22);
    expect(s.env.lights.some((l) => l.id === "dark")).toBe(false);
    expect(cd(me)).toBe(0);
  });

  // If this fails: Corona of Light (PHB p.61) no longer gives foes disadvantage on saves against fire and radiant spells.
  it("makes foes in its light save at disadvantage against radiant spells", () => {
    const { ctx, s, me, foes } = fight("Light Domain", 17, ["Ogre"]);
    giveTurn(s, me.id);
    expect(me.spells).toContain("Light");
    useFeature(ctx, s, me, "sub-corona-on");
    expect(s.env.lights.some((l) => l.id === `corona-of-light:${me.id}` && l.brightFeet === 60 && l.dimFeet === 90)).toBe(true);
    expect(subSpellSave(ctx, s, me, data.spells.require("Sacred Flame"), foes[0] as Combatant).disadvantage).toBe(true);
    expect(subSpellSave(ctx, s, me, data.spells.require("Toll the Dead"), foes[0] as Combatant).disadvantage).toBeFalsy();
  });
});

describe("Cleric: Nature Domain", () => {
  // If this fails: Dampen Elements (PHB p.62) no longer gives an ally resistance to elemental damage with the cleric's reaction.
  it("dampens fire damage on an ally once per round", () => {
    const { ctx, s, me, ally, foes } = fight("Nature Domain", 6, ["Goblin"], { ally: true });
    const hp = ally.hp;
    applyDamage(ctx, s, ally, 10, "fire", { by: foes[0] as Combatant, magical: true });
    expect(ally.hp).toBe(hp - 5);
    expect(me.turn.reaction).toBe(false);
    applyDamage(ctx, s, ally, 10, "fire", { by: foes[0] as Combatant, magical: true });
    expect(ally.hp).toBe(hp - 15);
  });

  // If this fails: Charm Animals and Plants (PHB p.62) no longer charms a beast that fails, or the charm survives damage.
  it("charms a beast that fails its save until it is hurt", () => {
    const { ctx, s, me, foes } = fight("Nature Domain", 2, ["Mastiff"]);
    const dog = foes[0] as Combatant;
    failSaves(dog);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-charm-animals");
    expect(dog.conditions.some((c) => c.name === "charmed")).toBe(true);
    applyDamage(ctx, s, dog, 1, "piercing", { by: me });
    expect(dog.conditions.some((c) => c.name === "charmed")).toBe(false);
  });
});

describe("Cleric: Tempest Domain", () => {
  // If this fails: Wrath of the Storm (PHB p.62) no longer answers a melee hit with 2d8 lightning or thunder on a Dex save.
  it("strikes back with Wrath of the Storm", () => {
    const { ctx, s, me, foes } = fight("Tempest Domain", 1, ["Ogre"], { seed: "wrath" });
    const ogre = foes[0] as Combatant;
    sureHit(me);
    me.hp = me.maxHp = 100;
    resolveAttack(ctx, s, ogre, me, opt(ogre, "Greatclub"));
    expect(me.uses["feat:Wrath of the Storm"]).toBe(abilityMod(me.abilities.wis) - 1);
    expect(logText(s)).toMatch(/Wrath of the Storm deals \d+ (lightning|thunder)/);
    expect(ogre.hp).toBeLessThan(ogre.maxHp);
  });

  // If this fails: Destructive Wrath (PHB p.62) no longer maximizes thunder damage, or spends Channel Divinity more than once per spell.
  it("maximizes thunder with Destructive Wrath", () => {
    const { ctx, s, me, foes } = fight("Tempest Domain", 8, ["Ogre"], { seed: "dw" });
    const ogre = foes[0] as Combatant;
    sureHit(ogre);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-destructive-wrath");
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    expect(logText(s)).toMatch(/Divine Strike deals (8|16) thunder/);
    expect(cd(me)).toBe(1);
    expect(me.flags).not.toContain("dw-on");
    // A companion spends it once for a whole spell.
    me.kind = "companion";
    const wave = data.spells.require("Thunderwave");
    expect(subSpellMaxDamage(ctx, s, me, wave, "thunder")).toBe(true);
    expect(subSpellMaxDamage(ctx, s, me, wave, "thunder")).toBe(true);
    expect(cd(me)).toBe(0);
    subAfterCast(ctx, s, me, wave, { slotLevel: 1, targets: [ogre], kind: "action", slotUsed: 1 });
    expect(subSpellMaxDamage(ctx, s, me, wave, "thunder")).toBe(false);
  });

  // If this fails: Thunderbolt Strike (PHB p.62) no longer pushes a Large creature 10 ft when the cleric deals it lightning damage.
  it("pushes a creature hit by its lightning", () => {
    const { ctx, s, me, foes } = fight("Tempest Domain", 6, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    const far = (): number => Math.max(Math.abs(ogre.pos.x - me.pos.x), Math.abs(ogre.pos.y - me.pos.y)) * 5;
    const d0 = far();
    applyDamage(ctx, s, ogre, 1, "lightning", { by: me, magical: true });
    expect(far()).toBe(d0 + 10);
  });

  // If this fails: Stormborn (PHB p.62) no longer gives a flying speed outdoors.
  it("flies outdoors with Stormborn", () => {
    const { ctx, s, me } = fight("Tempest Domain", 17, ["Ogre"]);
    s.env.theme = "open";
    subTurnStart(ctx, s, me);
    expect(me.flying).toBe(true);
    expect(me.flySpeed).toBe(me.speed);
  });
});

describe("Cleric: Trickery Domain", () => {
  // If this fails: Invoke Duplicity (PHB p.63) no longer gives advantage when the cleric and its illusion flank a creature.
  it("gains advantage beside its illusory duplicate", () => {
    const { ctx, s, me, foes } = fight("Trickery Domain", 2, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    giveTurn(s, me.id);
    expect(attackModifiers(s, me, ogre, opt(me, "Mace")).advantage).toBe(false);
    useFeature(ctx, s, me, "sub-duplicity", { point: { x: 6, y: 3 } });
    expect(me.concentration?.spell).toBe("Invoke Duplicity");
    expect(attackModifiers(s, me, ogre, opt(me, "Mace")).advantage).toBe(true);
    expect(cd(me)).toBe(0);
  });

  // If this fails: Cloak of Shadows (PHB p.63) no longer makes the cleric invisible until it attacks.
  it("turns invisible with Cloak of Shadows until it attacks", () => {
    const { ctx, s, me, foes } = fight("Trickery Domain", 6, ["Ogre"]);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-cloak-of-shadows");
    expect(me.conditions.some((c) => c.name === "invisible")).toBe(true);
    resolveAttack(ctx, s, me, foes[0] as Combatant, opt(me, "Mace"));
    expect(me.conditions.some((c) => c.name === "invisible")).toBe(false);
  });
});

describe("Cleric: War Domain", () => {
  // If this fails: War Priest (PHB p.63) no longer grants a bonus-action weapon attack after the Attack action.
  it("makes a War Priest attack after attacking", () => {
    const { ctx, s, me, foes } = fight("War Domain", 1, ["Ogre"]);
    giveTurn(s, me.id);
    expect(row(ctx, s, me, "sub-war-priest")?.blocked).toBe("take the Attack action first");
    me.flags.push("turn:attacked");
    useFeature(ctx, s, me, "sub-war-priest", { targetId: (foes[0] as Combatant).id });
    expect(me.uses["feat:War Priest"]).toBe(abilityMod(me.abilities.wis) - 1);
    expect(me.turn.bonus).toBe(false);
  });

  // If this fails: Guided Strike or War God's Blessing (PHB p.63) no longer add +10 when that turns a miss into a hit.
  it("adds +10 with Guided Strike and War God's Blessing only when it hits", () => {
    const { ctx, s, me, ally, foes } = fight("War Domain", 6, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    giveTurn(s, me.id);
    expect(subAfterRoll(ctx, s, me, ogre, opt(me, "Mace"), roll(8, 12, 20)).add ?? 0).toBe(0);
    useFeature(ctx, s, me, "sub-guided-strike");
    expect(subAfterRoll(ctx, s, me, ogre, opt(me, "Mace"), roll(3, 7, 20)).add ?? 0).toBe(0);
    expect(subAfterRoll(ctx, s, me, ogre, opt(me, "Mace"), roll(8, 12, 20)).add).toBe(10);
    expect(cd(me)).toBe(1);
    useFeature(ctx, s, me, "sub-war-gods-blessing");
    expect(subAfterRoll(ctx, s, ally, ogre, opt(ally, "Longsword"), roll(8, 15, 20)).add).toBe(10);
    expect(cd(me)).toBe(0);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: War clerics lost martial weapon proficiency (PHB p.63) or Avatar of Battle (PHB p.63) its resistance.
  it("is proficient with martial weapons and resists nonmagical weapons at 17th", () => {
    const war = characterCombatant(data, hero("Cleric", "War Domain", 1, ["Longsword"], WIS16), "p1", { x: 0, y: 0 });
    const life = characterCombatant(data, hero("Cleric", "Life Domain", 1, ["Longsword"], WIS16), "p1", { x: 0, y: 0 });
    expect(opt(war, "Longsword").toHit).toBe(opt(life, "Longsword").toHit + 2);
    const { ctx, s, me, foes } = fight("War Domain", 17, ["Ogre"]);
    const ogre = foes[0] as Combatant;
    const hp = me.hp;
    applyDamage(ctx, s, me, 10, "bludgeoning", { by: ogre, source: "Greatclub", magical: false });
    expect(me.hp).toBe(hp - 5);
    applyDamage(ctx, s, me, 10, "bludgeoning", { by: ogre, source: "Greatclub", magical: true });
    expect(me.hp).toBe(hp - 15);
  });
});

describe("Cleric: Forge Domain", () => {
  // If this fails: Soul of the Forge (XGtE p.19) no longer gives +1 AC in heavy armor and fire resistance.
  it("gains +1 AC in heavy armor and fire resistance at 6th", () => {
    const five = characterCombatant(data, hero("Cleric", "Forge Domain", 5, ["Chain Mail"], WIS16), "p1", { x: 0, y: 0 });
    const six = characterCombatant(data, hero("Cleric", "Forge Domain", 6, ["Chain Mail"], WIS16), "p1", { x: 0, y: 0 });
    expect(six.ac).toBe(five.ac + 1);
    expect(six.resist).toContain("fire");
    expect(five.resist).not.toContain("fire");
  });

  // If this fails: Saint of Forge and Fire (XGtE p.19) no longer gives fire immunity and resistance to nonmagical attacks in heavy armor.
  it("is immune to fire and shrugs off nonmagical blows at 17th", () => {
    const { ctx, s, me, foes } = fight("Forge Domain", 17, ["Ogre"]);
    const hp = me.hp;
    applyDamage(ctx, s, me, 20, "fire", { magical: true });
    expect(me.hp).toBe(hp);
    applyDamage(ctx, s, me, 10, "slashing", { by: foes[0] as Combatant, source: "Greatclub", magical: false });
    expect(me.hp).toBe(hp - 5);
  });
});

describe("Cleric: Grave Domain", () => {
  // If this fails: Circle of Mortality (XGtE p.20) no longer maximizes healing dice for a creature at 0 hit points.
  it("maximizes healing for a creature at 0 hit points", () => {
    const { ctx, s, me, ally } = fight("Grave Domain", 1, ["Ogre"], { ally: true });
    ally.pos = { x: 3, y: 3 };
    ally.hp = 0;
    me.spells.push("Cure Wounds");
    giveTurn(s, me.id);
    castSpell(ctx, s, me, { spell: "Cure Wounds", slotLevel: 1, targetIds: [ally.id] });
    expect(ally.hp).toBe(8 + abilityMod(me.abilities.wis));
  });

  // If this fails: Path to the Grave (XGtE p.20) no longer doubles the damage of the next hit on the cursed creature.
  it("doubles the next hit on a creature marked by Path to the Grave", () => {
    const { ctx, s, me, foes } = fight("Grave Domain", 2, ["Ogre"], { seed: "grave" });
    const ogre = foes[0] as Combatant;
    sureHit(ogre);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-path-to-the-grave", { targetId: ogre.id });
    me.turn.action = true;
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    const dealt = Number(/Hero's Mace deals (\d+) bludgeoning/.exec(logText(s))?.[1]);
    expect(ogre.maxHp - ogre.hp).toBe(2 * dealt);
    expect(ogre.vuln).toEqual([]);
    const hp = ogre.hp;
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    const second = [...logText(s).matchAll(/Hero's Mace deals (\d+) bludgeoning/g)].map((m) => Number(m[1]));
    expect(hp - ogre.hp).toBe(second[1]);
  });

  // If this fails: Sentinel at Death's Door (XGtE p.20) no longer turns a critical hit on an ally into a normal hit.
  it("cancels a critical hit on an ally", () => {
    const { ctx, s, me, ally, foes } = fight("Grave Domain", 6, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    expect(subAfterRoll(ctx, s, ogre, ally, opt(ogre, "Greatclub"), roll(20, 26, 15)).cancelCrit).toBe(true);
    expect(me.uses["feat:Sentinel at Death's Door"]).toBe(abilityMod(me.abilities.wis) - 1);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Keeper of Souls (XGtE p.20) no longer heals by the dead enemy's Hit Dice, once per round.
  it("heals by a slain enemy's Hit Dice once per round", () => {
    const { ctx, s, me, ally, foes } = fight("Grave Domain", 17, ["Goblin", "Goblin"], { ally: true });
    ally.hp = 10;
    applyDamage(ctx, s, foes[0] as Combatant, 50, "radiant", { by: me, magical: true });
    expect(ally.hp).toBe(12);
    applyDamage(ctx, s, foes[1] as Combatant, 50, "radiant", { by: me, magical: true });
    expect(ally.hp).toBe(12);
    subTurnStart(ctx, s, me);
  });
});

describe("Cleric: Order Domain", () => {
  // If this fails: Voice of Authority (TCE p.32) no longer lets an ally targeted by a levelled spell attack with its reaction.
  it("lets a spell's ally target attack with Voice of Authority", () => {
    const { ctx, s, me, ally, foes } = fight("Order Domain", 1, ["Ogre"], { ally: true });
    ally.pos = { x: 4, y: 4 };
    (foes[0] as Combatant).pos = { x: 5, y: 4 };
    giveTurn(s, me.id);
    castSpell(ctx, s, me, { spell: "Heroism", slotLevel: 1, targetIds: [ally.id] });
    expect(ally.turn.reaction).toBe(false);
    expect(logText(s)).toContain("Voice of Authority");
  });

  // If this fails: Order's Demand (TCE p.32) no longer charms foes until the end of the cleric's next turn or damage.
  it("charms foes with Order's Demand until damage or its next turn ends", () => {
    const { ctx, s, me, foes } = fight("Order Domain", 2, ["Goblin", "Goblin"]);
    for (const f of foes) failSaves(f);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-orders-demand");
    expect(foes.every((f) => f.conditions.some((c) => c.name === "charmed"))).toBe(true);
    applyDamage(ctx, s, foes[0] as Combatant, 1, "fire", { by: me, magical: true });
    expect((foes[0] as Combatant).conditions.some((c) => c.name === "charmed")).toBe(false);
    subTurnEnd(ctx, s, me);
    expect((foes[1] as Combatant).conditions.some((c) => c.name === "charmed")).toBe(true);
    s.round += 1;
    subTurnEnd(ctx, s, me);
    expect((foes[1] as Combatant).conditions.some((c) => c.name === "charmed")).toBe(false);
  });

  // If this fails: Embodiment of the Law (TCE p.33) no longer casts a 1-action enchantment spell as a bonus action.
  it("casts Command as a bonus action with Embodiment of the Law", () => {
    const { ctx, s, me, foes } = fight("Order Domain", 6, ["Goblin"]);
    giveTurn(s, me.id);
    const command = data.spells.require("Command");
    expect(subCastKind(s, me, command, "action")).toBe("action");
    useFeature(ctx, s, me, "sub-embodiment");
    castSpell(ctx, s, me, { spell: "Command", slotLevel: 1, targetIds: [(foes[0] as Combatant).id] });
    expect(me.turn.action).toBe(true);
    expect(me.turn.bonus).toBe(false);
    expect(me.uses["feat:Embodiment of the Law"]).toBe(abilityMod(me.abilities.wis) - 1);
    expect(subCastKind(s, me, data.spells.require("Guiding Bolt"), "action")).toBe("action");
  });

  // If this fails: Order's Wrath (TCE p.33) no longer adds 2d8 psychic to an ally's next hit after the cleric's Divine Strike.
  it("curses a Divine Strike target for an ally's 2d8 psychic", () => {
    const { ctx, s, me, ally, foes } = fight("Order Domain", 17, ["Ogre"], { ally: true, seed: "wrath2" });
    const ogre = foes[0] as Combatant;
    sureHit(ogre);
    ally.pos = { x: 5, y: 4 };
    giveTurn(s, me.id);
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    expect(logText(s)).toMatch(/Divine Strike deals \d+ psychic/);
    resolveAttack(ctx, s, ally, ogre, opt(ally, "Longsword"));
    expect(logText(s)).toMatch(/Order's Wrath deals \d+ psychic/);
    expect(ogre.effects).not.toContain(`orders-wrath@${me.id}`);
  });
});

describe("Cleric: Peace Domain", () => {
  // If this fails: Emboldening Bond (TCE p.33) no longer adds a d4, once per turn, to a bonded creature's missed attack.
  it("adds a d4 to a bonded ally's near miss once per turn", () => {
    const { ctx, s, me, ally, foes } = fight("Peace Domain", 1, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-emboldening-bond");
    expect(ally.effects).toContain(`bond@${me.id}`);
    expect(subAfterRoll(ctx, s, ally, ogre, opt(ally, "Longsword"), roll(5, 10, 16)).add ?? 0).toBe(0);
    const add = subAfterRoll(ctx, s, ally, ogre, opt(ally, "Longsword"), roll(10, 15, 16)).add as number;
    expect(add).toBeGreaterThanOrEqual(1);
    expect(add).toBeLessThanOrEqual(4);
    expect(subAfterRoll(ctx, s, ally, ogre, opt(ally, "Longsword"), roll(10, 15, 16)).add ?? 0).toBe(0);
  });

  // If this fails: Protective Bond (TCE p.33) no longer has a bonded creature teleport in and take a blow that would drop its ally.
  it("takes a lethal blow for a bonded ally", () => {
    const { ctx, s, me, ally, foes } = fight("Peace Domain", 6, ["Ogre"], { ally: true });
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-emboldening-bond");
    me.pos = { x: 1, y: 1 };
    ally.hp = 5;
    const hp = me.hp;
    applyDamage(ctx, s, ally, 12, "bludgeoning", { by: foes[0] as Combatant, source: "Greatclub" });
    expect(ally.hp).toBe(5);
    expect(me.hp).toBe(hp - 12);
    expect(Math.max(Math.abs(me.pos.x - ally.pos.x), Math.abs(me.pos.y - ally.pos.y))).toBe(1);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Balm of Peace (TCE p.33) no longer heals 2d6 + Wis to allies the cleric passes on its move.
  it("heals allies it passes with Balm of Peace", () => {
    const { ctx, s, me, ally } = fight("Peace Domain", 2, ["Ogre"], { ally: true });
    ally.pos = { x: 2, y: 8 };
    ally.hp = 1;
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-balm-of-peace", { point: { x: 2, y: 7 } });
    expect(me.pos).toEqual({ x: 2, y: 7 });
    const healed = ally.hp - 1;
    expect(healed).toBeGreaterThanOrEqual(2 + abilityMod(me.abilities.wis));
    expect(healed).toBeLessThanOrEqual(12 + abilityMod(me.abilities.wis));
    expect(me.turn.movement).toBe(me.speed);
  });
});

describe("Cleric: Twilight Domain", () => {
  // If this fails: Twilight Sanctuary (TCE p.34) no longer grants 1d6 + level temporary hit points or ends fear at a turn's end.
  it("grants temporary hit points or ends fear at the end of a turn in the sanctuary", () => {
    const { ctx, s, me, ally, foes } = fight("Twilight Domain", 2, ["Ogre"], { ally: true });
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-twilight-sanctuary");
    subTurnEnd(ctx, s, ally);
    expect(ally.temp).toBeGreaterThanOrEqual(3);
    expect(ally.temp).toBeLessThanOrEqual(8);
    ally.conditions.push({ name: "frightened", sourceId: (foes[0] as Combatant).id });
    const temp = ally.temp;
    subTurnEnd(ctx, s, ally);
    expect(ally.conditions.some((c) => c.name === "frightened")).toBe(false);
    expect(ally.temp).toBe(temp);
  });

  // If this fails: Eyes of Night (TCE p.34) or Twilight Shroud (TCE p.35) changed: darkvision 300 ft and half cover in the sanctuary.
  it("sees 300 ft in the dark and shrouds allies in half cover at 17th", () => {
    const { ctx, s, me, ally, foes } = fight("Twilight Domain", 17, ["Ogre"], { ally: true });
    expect(me.senses.darkvision).toBe(300);
    const ogre = foes[0] as Combatant;
    expect(subToHit(ctx, s, ogre, ally, opt(ogre, "Greatclub"))).toBe(0);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-twilight-sanctuary");
    expect(subToHit(ctx, s, ogre, ally, opt(ogre, "Greatclub"))).toBe(-2);
  });
});

describe("Cleric: Twilight Domain (Steps of Night)", () => {
  // If this fails: Steps of Night (TCE p.35) no longer gives a flying speed for a minute in dim light or darkness.
  it("flies in the dark with Steps of Night", () => {
    const ch = hero("Cleric", "Twilight Domain", 6, ["Mace", "Chain Mail"], WIS16);
    const ctx = { data, rng: createRng("steps") };
    const s = startCombat(ctx, [ch], [data.monsters.require("Ogre")], { theme: "cave", night: true, placement: { party: [{ x: 4, y: 3 }], foes: [{ x: 5, y: 3 }] } });
    const me = s.combatants[0] as Combatant;
    expect(lightAt(lightField(s), me.pos)).not.toBe("bright");
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-steps-of-night");
    expect(me.flying).toBe(true);
    expect(me.flySpeed).toBe(me.speed);
    expect(me.uses["feat:Steps of Night"]).toBe(me.proficiency - 1);
    s.round += 10;
    subTurnStart(ctx, s, me);
    expect(me.flying).toBe(false);
    expect(me.flySpeed).toBe(0);
  });
});

describe("Cleric: Arcana Domain", () => {
  // If this fails: Arcane Abjuration (SCAG p.125) no longer turns a fiend, or banishes a weak one from 5th level.
  it("turns a fiend, and banishes a weak one from 5th level", () => {
    const two = fight("Arcana Domain", 2, ["Dretch"]);
    const lem = two.foes[0] as Combatant;
    failSaves(lem);
    giveTurn(two.s, two.me.id);
    useFeature(two.ctx, two.s, two.me, "sub-arcane-abjuration", { targetId: lem.id });
    expect(lem.conditions.some((c) => c.name === "frightened" && c.sourceId === two.me.id)).toBe(true);
    const five = fight("Arcana Domain", 5, ["Dretch", "Ogre"]);
    const l5 = five.foes[0] as Combatant;
    failSaves(l5);
    giveTurn(five.s, five.me.id);
    expect(() => useFeature(five.ctx, five.s, five.me, "sub-arcane-abjuration", { targetId: (five.foes[1] as Combatant).id })).toThrow();
    useFeature(five.ctx, five.s, five.me, "sub-arcane-abjuration", { targetId: l5.id });
    expect(l5.flags).toContain("banished");
  });

  // If this fails: Spell Breaker (SCAG p.126) no longer ends a foe's spell of the healing slot's level or lower on the healed ally.
  it("breaks a foe's spell on an ally it heals with a slot high enough", () => {
    const { ctx, s, me, ally, foes } = fight("Arcana Domain", 6, ["Ogre"], { ally: true });
    const ogre = foes[0] as Combatant;
    ally.pos = { x: 3, y: 3 };
    ally.hp -= 5;
    ogre.concentration = { spell: "Hold Person", targets: [ally.id] };
    ogre.effects.push("conc-slot:Hold Person:2");
    ally.conditions.push({ name: "paralyzed", sourceId: ogre.id });
    me.spells.push("Cure Wounds");
    giveTurn(s, me.id);
    castSpell(ctx, s, me, { spell: "Cure Wounds", slotLevel: 1, targetIds: [ally.id] });
    expect(ally.conditions.some((c) => c.name === "paralyzed")).toBe(true);
    me.turn.action = true;
    me.flags = [];
    castSpell(ctx, s, me, { spell: "Cure Wounds", slotLevel: 2, targetIds: [ally.id] });
    expect(ally.conditions.some((c) => c.name === "paralyzed")).toBe(false);
    expect(ogre.concentration).toBeUndefined();
  });
});

describe("Cleric: Death Domain", () => {
  // If this fails: Touch of Death (DMG p.97) no longer adds 5 + 2 x cleric level necrotic to a melee hit, ignoring resistance from 6th.
  it("adds Touch of Death's necrotic damage, through resistance", () => {
    const { ctx, s, me, foes } = fight("Death Domain", 8, ["Ogre"], { seed: "tod" });
    const ogre = foes[0] as Combatant;
    sureHit(ogre);
    ogre.resist.push("necrotic");
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-touch-of-death");
    resolveAttack(ctx, s, me, ogre, opt(me, "Mace"));
    expect(logText(s)).toContain("Touch of Death deals 21 necrotic");
    expect(logText(s)).toContain("Ogre takes 21 necrotic damage");
    expect(logText(s)).toMatch(/Divine Strike deals \d+ necrotic/);
    expect(cd(me)).toBe(1);
    expect(me.flags).not.toContain("tod-on");
  });
});
