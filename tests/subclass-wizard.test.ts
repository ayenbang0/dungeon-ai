import { describe, expect, it } from "vitest";
import { playAiTurn, playLegendaryActions } from "../src/engine/ai.js";
import { type Combatant, type CombatState, applyDamage, attackAction, currentActor, endTurn, rollSave, startCombat, syncBack } from "../src/engine/combat.js";
import { useFeature } from "../src/engine/features.js";
import { autoSpells } from "../src/engine/loadout.js";
import { createRng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { subSaveMod } from "../src/engine/subclass/index.js";
import { type Ctx, arena, data, giveTurn, hero } from "./subclass-helpers.js";

const INT16 = { str: 8, dex: 14, con: 14, int: 16, wis: 12, cha: 10 };

/** Open, lit floor: these tests are about the features, not about sight lines. */
function openGround(s: CombatState): void { s.env.ambient = "bright"; s.env.weather = "clear"; s.env.cells = s.env.cells.map(() => "floor"); s.env.revision += 1; }

/** A wizard of `school` at `level` (Intelligence 16) against `foes`, with a Fighter ally when `ally` is set; the wizard's turn. */
function fight(school: string, level: number, foes: string[], seed: string, opts: { ally?: boolean; gear?: string[] } = {}): { ctx: Ctx; s: CombatState; me: Combatant; ally?: Combatant; foe: (i: number) => Combatant } {
  const wiz = hero("Wizard", school, level, opts.gear ?? [], INT16);
  wiz.name = "Wiz";
  const party = [wiz];
  if (opts.ally) { const f = hero("Fighter", undefined, 5, ["Longsword"]); f.name = "Ally"; party.push(f); }
  const { ctx, s } = arena(party, foes, seed);
  openGround(s);
  giveTurn(s, "p1");
  const me = s.combatants.find((c) => c.id === "p1") as Combatant;
  const ally = s.combatants.find((c) => c.id === "p2");
  return { ctx, s, me, ...(ally ? { ally } : {}), foe: (i: number) => s.combatants.find((c) => c.id === `m${i}`) as Combatant };
}

const logged = (s: CombatState, text: string): boolean => s.log.some((l) => l.text.includes(text));

describe("School of Abjuration", () => {
  // If this fails: Arcane Ward (PHB p.115) is not raised by an abjuration spell, has the wrong hit points, or stopped soaking damage.
  it("raises an Arcane Ward of 2 x level + Int that soaks the wizard's damage and recharges by 2 x the slot level", () => {
    const { ctx, s, me } = fight("School of Abjuration", 6, ["Ogre"], "abj-ward");
    me.spells.push("Mage Armor");
    castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [me.id] });
    expect(me.uses["feat:Arcane Ward HP"]).toBe(2 * 6 + 3);
    applyDamage(ctx, s, me, 10, "bludgeoning");
    expect(me.hp).toBe(me.maxHp);
    expect(me.uses["feat:Arcane Ward HP"]).toBe(5);
    applyDamage(ctx, s, me, 8, "bludgeoning");
    expect(me.hp).toBe(me.maxHp - 3);
    expect(me.uses["feat:Arcane Ward HP"]).toBe(0);
    giveTurn(s, "p1");
    castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [me.id], slotLevel: 2 });
    expect(me.uses["feat:Arcane Ward HP"]).toBe(4);
  });

  // If this fails: Projected Ward (PHB p.116) no longer shields an ally within 30 feet with the wizard's reaction.
  it("projects the ward onto an ally with its reaction", () => {
    const { ctx, s, me, ally } = fight("School of Abjuration", 6, ["Ogre"], "abj-proj", { ally: true });
    me.spells.push("Mage Armor");
    castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [me.id] });
    const a = ally as Combatant;
    applyDamage(ctx, s, a, 9, "slashing");
    expect(a.hp).toBe(a.maxHp);
    expect(me.uses["feat:Arcane Ward HP"]).toBe(15 - 9);
    expect(me.turn.reaction).toBe(false);
    applyDamage(ctx, s, a, 9, "slashing");
    expect(a.hp).toBe(a.maxHp - 9);
  });

  // If this fails: Spell Resistance (PHB p.116) lost its resistance to spell damage or its advantage on saves against spells.
  it("resists spell damage and saves against spells with advantage at 14th level", () => {
    const { ctx, s, me } = fight("School of Abjuration", 14, ["Mage"], "abj-res");
    const mage = s.combatants.find((c) => c.id === "m1") as Combatant;
    if (!mage.spells.includes("Fire Bolt")) mage.spells.push("Fire Bolt");
    applyDamage(ctx, s, me, 10, "fire", { by: mage, source: "Fire Bolt" });
    expect(me.hp).toBe(me.maxHp - 5);
    applyDamage(ctx, s, me, 10, "fire", { by: mage, source: "Burning oil" });
    expect(me.hp).toBe(me.maxHp - 15);
    rollSave(ctx, s, me, "wis", 15, { magic: true, label: "Wiz WIS save vs Fire Bolt" });
    const ev = s.log[s.log.length - 1]?.rolls?.[0];
    expect(ev?.dice).toHaveLength(2);
  });
});

describe("School of Conjuration", () => {
  // If this fails: Benign Transposition (PHB p.116) does not teleport 30 feet, or is not renewed by a conjuration spell.
  it("teleports up to 30 feet once, renewed by a conjuration spell of 1st level or higher", () => {
    const { ctx, s, me } = fight("School of Conjuration", 6, ["Goblin"], "conj-bt");
    expect(() => useFeature(ctx, s, me, "sub-transposition", { point: { x: 4, y: 10 } })).toThrow(/30 feet/);
    useFeature(ctx, s, me, "sub-transposition", { point: { x: 4, y: 9 } });
    expect(me.pos).toEqual({ x: 4, y: 9 });
    expect(me.uses["feat:Benign Transposition"]).toBe(0);
    giveTurn(s, "p1");
    expect(() => useFeature(ctx, s, me, "sub-transposition", { point: { x: 4, y: 8 } })).toThrow();
    me.spells.push("Fog Cloud");
    castSpell(ctx, s, me, { spell: "Fog Cloud", point: { x: 10, y: 9 } });
    expect(me.uses["feat:Benign Transposition"]).toBe(1);
  });

  // If this fails: Focused Conjuration (PHB p.116) no longer protects concentration on a conjuration spell from damage.
  it("keeps concentration on a conjuration spell whatever the damage at 10th level", () => {
    const { ctx, s, me } = fight("School of Conjuration", 10, ["Goblin"], "conj-focus");
    me.spells.push("Fog Cloud");
    castSpell(ctx, s, me, { spell: "Fog Cloud", point: { x: 10, y: 9 } });
    expect(me.concentration?.spell).toBe("Fog Cloud");
    for (let i = 0; i < 5; i++) applyDamage(ctx, s, me, 12, "slashing");
    expect(me.concentration?.spell).toBe("Fog Cloud");
    expect(s.log.some((l) => l.text.includes("CON save (concentration") || /CON save$/.test(l.text))).toBe(false);
  });
});

describe("School of Divination", () => {
  // If this fails: Portent (PHB p.116) no longer replaces a foe's attack roll with a foretold die that makes it miss.
  it("replaces a foe's likely hit with a low foretold die, once", () => {
    const { ctx, s, me, ally } = fight("School of Divination", 2, ["Ogre"], "div-portent", { ally: true });
    me.uses["feat:Portent die 1"] = 2;
    me.uses["feat:Portent die 2"] = 19;
    const ogre = s.combatants.find((c) => c.id === "m1") as Combatant;
    ogre.pos = { x: 5, y: 5 };
    giveTurn(s, "m1");
    const [r] = attackAction(ctx, s, ogre, (ally as Combatant).id, "Greatclub");
    expect(r?.roll).toBe(2);
    expect(r?.hit).toBe(false);
    expect(me.uses["feat:Portent die 1"]).toBe(0);
    expect(me.uses["feat:Portent die 2"]).toBe(19);
    expect(logged(s, "invokes Portent")).toBe(true);
  });

  // If this fails: the foretold dice are not rolled when a fight begins, or the count is wrong (two; three with Greater Portent).
  it("foretells two dice at 2nd level and three at 14th", () => {
    const two = fight("School of Divination", 2, ["Goblin"], "div-roll").me;
    const three = fight("School of Divination", 14, ["Goblin"], "div-roll").me;
    for (const c of [two, three]) for (let i = 1; i <= 3; i++) {
      const v = c.uses[`feat:Portent die ${i}`];
      if (i === 3 && c === two) expect(v).toBeUndefined();
      else { expect(v).toBeGreaterThanOrEqual(1); expect(v).toBeLessThanOrEqual(20); }
    }
  });

  // If this fails: Expert Divination (PHB p.117) no longer regains a lower slot after a divination spell of 2nd level or higher.
  it("regains a lower expended slot after casting a 2nd-level divination spell", () => {
    const { ctx, s, me } = fight("School of Divination", 6, ["Goblin"], "div-expert");
    me.spells.push("See Invisibility");
    me.slots[0] = 1;
    const second = me.slots[1] as number;
    castSpell(ctx, s, me, { spell: "See Invisibility", targetIds: [me.id] });
    expect(me.slots[1]).toBe(second - 1);
    expect(me.slots[0]).toBe(2);
    expect(logged(s, "regains a level 1 spell slot (Expert Divination)")).toBe(true);
  });
});

describe("School of Enchantment", () => {
  // If this fails: Hypnotic Gaze (PHB p.117) no longer charms and incapacitates on a failed save, or damage no longer ends it.
  it("dazes a creature within 5 feet until it takes damage", () => {
    const { ctx, s, me, foe } = fight("School of Enchantment", 2, ["Goblin"], "ench-gaze");
    me.spellDc = 30;
    useFeature(ctx, s, me, "sub-hypnotic-gaze", { targetId: "m1" });
    const g = foe(1);
    expect(g.conditions.map((c) => c.name)).toEqual(expect.arrayContaining(["charmed", "incapacitated"]));
    applyDamage(ctx, s, g, 1, "fire", { by: me });
    expect(g.conditions.some((c) => c.name === "incapacitated")).toBe(false);
    giveTurn(s, "p1");
    expect(() => useFeature(ctx, s, me, "sub-hypnotic-gaze", { targetId: "m1" })).toThrow();
  });

  // If this fails: Instinctive Charm (PHB p.117) no longer turns an attack on the wizard onto the creature closest to the attacker.
  it("turns a foe's attack onto its own ally when that ally is closest", () => {
    const { ctx, s, me, foe } = fight("School of Enchantment", 6, ["Goblin", "Goblin"], "ench-charm");
    me.spellDc = 30;
    foe(2).pos = { x: 6, y: 3 };
    giveTurn(s, "m1");
    const hp2 = foe(2).hp;
    attackAction(ctx, s, foe(1), me.id, "Scimitar");
    expect(logged(s, "Goblin A's attack turns on Goblin B.")).toBe(true);
    expect(me.turn.reaction).toBe(false);
    expect(me.hp).toBe(me.maxHp);
    const after = s.log.slice(s.log.findIndex((l) => l.text.includes("turns on Goblin B")));
    expect(after.some((l) => /Goblin A/.test(l.text) && /Goblin B/.test(l.text) && /hit|miss/i.test(l.text)) || foe(2).hp < hp2).toBe(true);
  });
});

describe("School of Evocation", () => {
  // If this fails: Sculpt Spells (PHB p.117) no longer spares the wizard's allies in an evocation spell's area.
  it("sculpts a fireball around an ally", () => {
    const { ctx, s, me, ally, foe } = fight("School of Evocation", 6, ["Ogre"], "evo-sculpt", { ally: true });
    const a = ally as Combatant;
    a.pos = { x: 12, y: 10 };
    foe(1).pos = { x: 13, y: 10 };
    me.spells.push("Fireball");
    castSpell(ctx, s, me, { spell: "Fireball", point: { x: 12, y: 10 } });
    expect(a.hp).toBe(a.maxHp);
    expect(foe(1).hp).toBeLessThan(foe(1).maxHp);
  });

  // If this fails: Empowered Evocation (PHB p.118) or Overchannel (PHB p.118) changed: 3d6 maximized is 18, + Int 3 = 21.
  it("overchannels Burning Hands to 18 + Int, free the first time and 2d12 necrotic per level the second", () => {
    const { ctx, s, me, foe } = fight("School of Evocation", 14, ["Ogre"], "evo-over");
    me.spellDc = 30;
    me.spells.push("Burning Hands");
    const ogre = foe(1);
    useFeature(ctx, s, me, "sub-overchannel");
    castSpell(ctx, s, me, { spell: "Burning Hands", point: ogre.pos });
    expect(ogre.hp).toBe(ogre.maxHp - 21);
    expect(me.hp).toBe(me.maxHp);
    expect(me.flags).not.toContain("overchannel-armed");
    ogre.hp = ogre.maxHp;
    giveTurn(s, "p1");
    useFeature(ctx, s, me, "sub-overchannel");
    castSpell(ctx, s, me, { spell: "Burning Hands", point: ogre.pos });
    expect(ogre.hp).toBe(ogre.maxHp - 21);
    const lost = me.maxHp - me.hp;
    expect(lost).toBeGreaterThanOrEqual(2);
    expect(lost).toBeLessThanOrEqual(24);
    expect(me.uses["feat:Overchannel"]).toBe(18);
  });

  // If this fails: Potent Cantrip (PHB p.117) no longer deals half damage to a creature that saves against the wizard's cantrip.
  it("deals half damage with a cantrip on a successful save", () => {
    const { ctx, s, me, foe } = fight("School of Evocation", 6, ["Ogre"], "evo-potent");
    me.spellDc = 1;
    me.spells.push("Acid Splash");
    castSpell(ctx, s, me, { spell: "Acid Splash", targetIds: ["m1"] });
    expect(foe(1).hp).toBeLessThan(foe(1).maxHp);
    const plain = fight("School of Evocation", 2, ["Ogre"], "evo-potent");
    plain.me.spellDc = 1;
    plain.me.spells.push("Acid Splash");
    castSpell(plain.ctx, plain.s, plain.me, { spell: "Acid Splash", targetIds: ["m1"] });
    expect(plain.foe(1).hp).toBe(plain.foe(1).maxHp);
  });
});

describe("School of Illusion", () => {
  // If this fails: Illusory Self (PHB p.119) no longer makes an attack against the wizard miss with its reaction.
  it("makes a dangerous attack miss once per rest, and knows Minor Illusion", () => {
    const { ctx, s, me, foe } = fight("School of Illusion", 10, ["Ogre"], "ill-self");
    expect(me.spells).toContain("Minor Illusion");
    giveTurn(s, "m1");
    const [r] = attackAction(ctx, s, foe(1), me.id, "Greatclub");
    expect(r?.hit).toBe(false);
    expect(me.hp).toBe(me.maxHp);
    expect(me.uses["feat:Illusory Self"]).toBe(0);
    expect(logged(s, "Illusory Self")).toBe(true);
  });
});

describe("School of Necromancy", () => {
  // If this fails: Grim Harvest (PHB p.118) no longer heals twice the slot level on a spell kill, or heals on an undead kill.
  it("reaps 2 x the slot level from a kill, but not from undead", () => {
    const { ctx, s, me, foe } = fight("School of Necromancy", 6, ["Goblin", "Zombie"], "necro-harvest");
    me.spellDc = 30;
    me.spells.push("Burning Hands");
    me.hp = 10;
    foe(1).hp = 1;
    foe(2).pos = { x: 20, y: 20 };
    castSpell(ctx, s, me, { spell: "Burning Hands", point: foe(1).pos, slotLevel: 2 });
    expect(foe(1).dead).toBe(true);
    expect(me.hp).toBe(14);
    giveTurn(s, "p1");
    s.round += 1;
    foe(2).pos = { x: 5, y: 3 };
    foe(2).hp = 1;
    castSpell(ctx, s, me, { spell: "Burning Hands", point: foe(2).pos });
    expect(foe(2).hp).toBeLessThanOrEqual(0);
    expect(me.hp).toBe(14);
  });

  // If this fails: Inured to Undeath (PHB p.119) lost its necrotic resistance, or Command Undead (PHB p.119) no longer turns an undead.
  it("resists necrotic damage and commands an undead at 14th level", () => {
    const { ctx, s, me, foe } = fight("School of Necromancy", 14, ["Zombie"], "necro-command");
    applyDamage(ctx, s, me, 10, "necrotic");
    expect(me.hp).toBe(me.maxHp - 5);
    me.spellDc = 30;
    useFeature(ctx, s, me, "sub-command-undead", { targetId: "m1" });
    expect(foe(1).side).toBe(me.side);
  });
});

describe("School of Transmutation", () => {
  // If this fails: Master Transmuter's Panacea (PHB p.120) no longer cures poison and restores all hit points.
  it("restores an ally with Panacea once", () => {
    const { ctx, s, me, ally } = fight("School of Transmutation", 14, ["Goblin"], "trans-panacea", { ally: true });
    const a = ally as Combatant;
    a.pos = { x: 4, y: 4 };
    a.hp = 3;
    a.conditions.push({ name: "poisoned" });
    useFeature(ctx, s, me, "sub-panacea", { targetId: a.id });
    expect(a.hp).toBe(a.maxHp);
    expect(a.conditions.some((c) => c.name === "poisoned")).toBe(false);
    expect(me.uses["feat:Master Transmuter"]).toBe(0);
  });
});

describe("War Magic", () => {
  // If this fails: Arcane Deflection (XGtE p.59) no longer adds 4 to a failed save, or no longer limits the wizard to cantrips.
  it("turns a failed save into a success and sets leveled spells aside until the end of the next turn", () => {
    const { ctx, s, me } = fight("War Magic", 2, ["Goblin"], "war-deflect");
    me.spells.push("Fire Bolt", "Magic Missile");
    let ok = false;
    for (let i = 0; i < 60 && !logged(s, "Arcane Deflection"); i++) { me.turn.reaction = true; ok = rollSave(ctx, s, me, "dex", me.saves.dex + 14).success; }
    expect(logged(s, "Arcane Deflection")).toBe(true);
    expect(ok).toBe(true);
    expect(me.spells).toContain("Fire Bolt");
    expect(me.spells).not.toContain("Magic Missile");
    endTurn(ctx, s);
    // Used on its own turn: the lock lasts until the end of its next turn.
    expect(me.spells).not.toContain("Magic Missile");
    s.round += 1;
    giveTurn(s, "p1");
    endTurn(ctx, s);
    expect(me.spells).toContain("Magic Missile");
  });

  // If this fails: Tactical Wit (XGtE p.60) no longer adds Intelligence to initiative.
  it("adds Intelligence to initiative", () => {
    const { s, me } = fight("War Magic", 2, ["Goblin"], "war-wit");
    const ev = s.log.flatMap((l) => l.rolls ?? []).find((r) => r.label === "Wiz initiative");
    expect(ev).toBeDefined();
    expect(me.initiative).toBe((ev?.total ?? NaN) + 3);
  });

  // If this fails: Power Surge (XGtE p.60) no longer adds half the wizard level as force damage to a wizard spell.
  it("adds a Power Surge of half the wizard level to a spell's damage", () => {
    const { ctx, s, me, foe } = fight("War Magic", 6, ["Ogre"], "war-surge");
    me.spellDc = 30;
    me.spells.push("Burning Hands");
    castSpell(ctx, s, me, { spell: "Burning Hands", point: foe(1).pos });
    expect(me.uses["feat:Power Surge"]).toBe(0);
    expect(s.log.some((l) => l.text.includes("Power Surge") && l.text.includes("3 force"))).toBe(true);
  });

  // If this fails: Durable Magic (XGtE p.60) no longer adds 2 to saves while concentrating.
  it("adds 2 to saves while concentrating", () => {
    const { ctx, s, me } = fight("War Magic", 10, ["Goblin"], "war-durable");
    const info = { dc: 10, against: [], label: "x" };
    expect(subSaveMod(ctx, s, me, "wis", info)).toBe(0);
    me.concentration = { spell: "Fog Cloud", targets: [] };
    expect(subSaveMod(ctx, s, me, "wis", info)).toBe(2);
  });
});

describe("Bladesinging", () => {
  // If this fails: Bladesong (TCoE p.76) lost its AC, speed or concentration bonus, or does not end on a two-handed attack.
  it("adds Int to AC and concentration saves and 10 ft of speed, ending on a two-handed attack", () => {
    const { ctx, s, me } = fight("Bladesinging", 2, ["Goblin"], "blade-song", { gear: ["Quarterstaff"] });
    const ac = me.ac;
    const speed = me.speed;
    useFeature(ctx, s, me, "sub-bladesong");
    expect(me.ac).toBe(ac + 3);
    expect(me.speed).toBe(speed + 10);
    expect(subSaveMod(ctx, s, me, "con", { dc: 10, against: ["concentration"], label: "c" })).toBe(3);
    expect(subSaveMod(ctx, s, me, "con", { dc: 10, against: [], label: "c" })).toBe(0);
    attackAction(ctx, s, me, "m1", "Quarterstaff");
    expect(me.ac).toBe(ac);
    expect(me.speed).toBe(speed);
    expect(logged(s, "two hands")).toBe(true);
  });

  // If this fails: Training in War and Song (TCoE p.76) no longer grants proficiency with the one-handed melee weapon wielded.
  it("is proficient with a longsword", () => {
    const blade = fight("Bladesinging", 2, ["Goblin"], "blade-prof", { gear: ["Longsword"] }).me;
    const plain = fight("School of Evocation", 2, ["Goblin"], "blade-prof", { gear: ["Longsword"] }).me;
    const hit = (c: Combatant): number => c.attacks.find((o) => o.name === "Longsword")?.toHit ?? NaN;
    expect(hit(blade)).toBe(hit(plain) + 2);
  });

  // If this fails: Song of Defense (TCoE p.77) no longer spends a slot to cut damage by 5 x its level, or Song of Victory lost its damage.
  it("cuts damage with Song of Defense and adds Int to melee damage with Song of Victory", () => {
    const { ctx, s, me, foe } = fight("Bladesinging", 14, ["Ogre"], "blade-defense", { gear: ["Rapier"] });
    useFeature(ctx, s, me, "sub-bladesong");
    const third = me.slots[2] as number;
    applyDamage(ctx, s, me, 12, "bludgeoning");
    expect(me.hp).toBe(me.maxHp);
    expect(me.slots[2]).toBe(third - 1);
    expect(me.turn.reaction).toBe(false);
    for (let i = 0; i < 20 && !logged(s, "Song of Victory"); i++) { me.turn.action = true; foe(1).hp = foe(1).maxHp; attackAction(ctx, s, me, "m1", "Rapier"); }
    expect(logged(s, "Song of Victory")).toBe(true);
  });
});

describe("wizard companions", () => {
  // If this fails: a wizard tradition's hooks make the AI or the engine throw in a real fight, or its pools do not survive syncBack.
  it("companions of every tradition fight two fights in a row without crashing", () => {
    const failures: string[] = [];
    const used = new Set<string>();
    const schools = data.subclasses.list().filter((x) => x.className === "Wizard").map((x) => x.name);
    expect(schools.length).toBeGreaterThanOrEqual(11);
    for (const school of schools) for (const level of [6, 14]) {
      const rng = createRng(`ai-${school}-${level}`);
      const w = hero("Wizard", school, level, school === "Bladesinging" ? ["Rapier"] : ["Quarterstaff"], INT16);
      w.name = "Wiz";
      autoSpells(data, rng, w);
      const f = hero("Fighter", undefined, level, ["Longsword", "Chain Mail"]);
      f.name = "Ally";
      f.id = "ally";
      const ctx = { data, rng };
      try {
        for (let fightNo = 0; fightNo < 2; fightNo++) {
          const s = startCombat(ctx, [w, f], ["Zombie", "Ogre", "Goblin", "Skeleton"].map((n) => data.monsters.require(n)));
          for (const c of s.combatants) if (c.side === "party") c.kind = "companion";
          for (let g = 0; g < 300 && !s.over && s.round <= 15; g++) {
            const a = currentActor(s);
            playAiTurn(ctx, s);
            if (s.over) break;
            playLegendaryActions(ctx, s, a.id);
            endTurn(ctx, s);
          }
          syncBack(data, s, [w, f]);
          for (const k of Object.keys(w.featureUses ?? {})) used.add(k);
          w.hp.current = w.hp.max;
          f.hp.current = f.hp.max;
        }
      } catch (e) { failures.push(`${school} L${level}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" ")}`); }
    }
    expect(failures).toEqual([]);
    // Pools written back after the fights (a sample that these seeds reach).
    expect([...used]).toEqual(expect.arrayContaining(["Bladesong", "Power Surge", "Illusory Self"]));
  });
});
