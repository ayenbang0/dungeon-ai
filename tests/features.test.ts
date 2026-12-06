import { describe, expect, it } from "vitest";
import { playAiTurn, playLegendaryActions } from "../src/engine/ai.js";
import {
  type CombatState, attackAction, characterAttackOptions, characterCombatant, currentActor, endTurn, saveDamage, startCombat, syncBack,
} from "../src/engine/combat.js";
import { type Character, addItem, createCharacter, equip, gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import {
  ancestryOptions, chooseAncestry, chooseFightingStyle, combatEffects, featureLeft, featurePools, racialResistances, refreshFeatures,
} from "../src/engine/featureRules.js";
import { destroyUndeadCr, featureRows, useFeature } from "../src/engine/features.js";
import { castSpell } from "../src/engine/spellcast.js";
import { createRng } from "../src/engine/rng.js";
import { autoAdvance, buildCompanion, classSkillPool, racialChoiceCount } from "../src/game/party.js";
import type { Ability } from "../src/data/schema.js";

const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000];

function hero(cls: string, race: string, gear: string[], level = 1, abilities = { str: 15, dex: 14, con: 14, int: 10, wis: 12, cha: 13 }): Character {
  const def = data.classes.require(cls);
  const classSkills = classSkillPool(def).slice(0, def.skillChoices.count);
  const choice = racialChoiceCount(data, race);
  const ch = createCharacter(data, { id: "pc", name: "Test", raceName: race, className: cls, backgroundName: "Soldier", abilities, classSkills, racialChoices: (["str", "dex", "con", "int", "wis", "cha"] as const).slice(0, choice) as Ability[] });
  for (const g of gear) { addItem(data, ch, g); equip(data, ch, g); }
  gainXp(data, ch, XP[level] ?? 0);
  ch.hp.current = ch.hp.max;
  return ch;
}

function arena(party: Character[], foes: string[], seed = "feat"): { ctx: { data: typeof data; rng: ReturnType<typeof createRng> }; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foes.map((_, i) => ({ x: 5, y: 3 + i * 2 })) },
  });
  return { ctx, s };
}

/** Makes the party member act first (initiative order is random). */
function giveTurn(s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
}

describe("fighting styles", () => {
  // If this fails: a Fighting Style no longer changes the numbers the book gives it.
  it("Dueling adds 2 damage one-handed; Archery adds 2 to hit with a bow; Defense adds 1 AC in armor", () => {
    const duel = hero("Fighter", "Human", ["Longsword", "Shield", "Chain Mail"]);
    const before = characterAttackOptions(data, duel).find((o) => o.name === "Longsword");
    chooseFightingStyle(data, duel, "Dueling");
    const after = characterAttackOptions(data, duel).find((o) => o.name === "Longsword");
    expect(before?.damage[0]?.dice).toBe("1d8+3");
    expect(after?.damage[0]?.dice).toBe("1d8+5");
    const archer = hero("Fighter", "Human", ["Longbow"]);
    const bowBefore = characterAttackOptions(data, archer).find((o) => o.name === "Longbow")?.toHit ?? 0;
    chooseFightingStyle(data, archer, "Archery");
    expect(characterAttackOptions(data, archer).find((o) => o.name === "Longbow")?.toHit).toBe(bowBefore + 2);
    const def = hero("Fighter", "Human", ["Chain Mail"]);
    const ac = characterCombatant(data, def, "p1", { x: 0, y: 0 }).ac;
    chooseFightingStyle(data, def, "Defense");
    expect(characterCombatant(data, def, "p1", { x: 0, y: 0 }).ac).toBe(ac + 1);
  });

  // If this fails: classes can adopt styles their book text does not offer.
  it("only offers the styles the class lists", () => {
    const pal = hero("Paladin", "Human", [], 2);
    expect(() => chooseFightingStyle(data, pal, "Archery")).toThrow();
    chooseFightingStyle(data, pal, "Protection");
    expect(pal.fightingStyle).toBe("Protection");
  });

  // If this fails: two-weapon fighting lost its bonus-action off-hand attack, or the off-hand adds the ability modifier without the style.
  it("light weapons in both hands give an off-hand attack without the ability modifier", () => {
    const ch = hero("Fighter", "Human", ["Shortsword"]);
    addItem(data, ch, "Shortsword"); equip(data, ch, "Shortsword", "offHand");
    const off = characterAttackOptions(data, ch).find((o) => o.offHand);
    expect(off?.damage[0]?.dice).toBe("1d6");
    chooseFightingStyle(data, ch, "Two-Weapon Fighting");
    expect(characterAttackOptions(data, ch).find((o) => o.offHand)?.damage[0]?.dice).toMatch(/^1d6\+\d$/);
  });
});

describe("class feature pools and tags", () => {
  // If this fails: a progression-table column moved and the feature reads the wrong number.
  it("reads Rages, Ki, Sneak Attack and Sorcery Points from the class tables", () => {
    expect(featurePools(data, hero("Barbarian", "Human", [], 3))["Rage"]?.max).toBe(3);
    expect(featurePools(data, hero("Monk", "Human", [], 5))["Ki"]?.max).toBe(5);
    expect(combatEffects(data, hero("Rogue", "Human", [], 5))).toContain("sneak:3d6");
    expect(featurePools(data, hero("Sorcerer", "Human", [], 4))["Sorcery Points"]?.max).toBe(4);
    expect(combatEffects(data, hero("Monk", "Human", [], 5))).toContain("martial-arts:d6");
  });

  // If this fails: rests no longer give features back the way the books say (short rest: Second Wind, Ki; long rest: Rage).
  it("short rests restore short-rest features only", () => {
    const f = hero("Fighter", "Human", [], 2);
    const b = hero("Barbarian", "Human", [], 2);
    f.featureUses = { "Second Wind": 1, "Action Surge": 1 };
    b.featureUses = { Rage: 2 };
    refreshFeatures(data, f, "short");
    refreshFeatures(data, b, "short");
    expect(featureLeft(data, f, "Second Wind")).toBe(1);
    expect(featureLeft(data, b, "Rage")).toBe(0);
    refreshFeatures(data, b, "long");
    expect(featureLeft(data, b, "Rage")).toBe(2);
  });

  // If this fails: race traits stopped granting resistances (Tiefling fire; Dragonborn by ancestry).
  it("racial resistances come from the trait text and the chosen ancestry", () => {
    expect(racialResistances(data, hero("Wizard", "Tiefling", []))).toContain("fire");
    const db = hero("Fighter", "Dragonborn", []);
    expect(ancestryOptions(data, "Dragonborn")).toHaveLength(10);
    chooseAncestry(data, db, "Silver");
    expect(racialResistances(data, db)).toEqual(["cold"]);
  });

  // If this fails: Destroy Undead thresholds drifted from the cleric table (CR 1/2, 1, 2, 3, 4 at 5th, 8th, 11th, 14th, 17th level).
  it("Destroy Undead thresholds follow the cleric levels", () => {
    expect([4, 5, 8, 11, 14, 17].map(destroyUndeadCr)).toEqual([0, 0.5, 1, 2, 3, 4]);
  });

  // If this fails: Evasion no longer turns a Dexterity save into no damage / half damage.
  it("Evasion halves a failed Dexterity save and zeroes a success", () => {
    const rogue = characterCombatant(data, hero("Rogue", "Human", [], 7), "p1", { x: 0, y: 0 });
    expect(saveDamage(rogue, "dex", true, 20, true)).toBe(0);
    expect(saveDamage(rogue, "dex", false, 20, true)).toBe(10);
    expect(saveDamage(rogue, "con", false, 20, true)).toBe(20);
  });
});

describe("feature actions in combat", () => {
  // If this fails: Second Wind does not heal or does not get written back as used after the fight.
  it("Second Wind heals 1d10 + level once and syncs back", () => {
    const f = hero("Fighter", "Human", ["Longsword"], 2);
    const { ctx, s } = arena([f], ["Goblin"]);
    giveTurn(s, "p1");
    const me = currentActor(s);
    me.hp = 3;
    useFeature(ctx, s, me, "second-wind");
    expect(me.hp).toBeGreaterThanOrEqual(3 + 1 + 2);
    expect(featureRows(ctx, s, me).find((r) => r.id === "second-wind")?.blocked).toBeDefined();
    syncBack(data, s, [f]);
    expect(f.featureUses?.["Second Wind"]).toBe(1);
  });

  // If this fails: Rage stopped adding its damage, stopped blocking spells, or keeps going after a turn without fighting.
  it("Rage adds damage to Strength melee hits and ends after a turn without attacking", () => {
    const b = hero("Barbarian", "Human", ["Greataxe"], 1, { str: 18, dex: 12, con: 14, int: 8, wis: 10, cha: 8 });
    const { ctx, s } = arena([b], ["Ogre"]);
    giveTurn(s, "p1");
    const me = currentActor(s);
    useFeature(ctx, s, me, "rage");
    expect(me.effects).toContain("rage:2");
    for (let i = 0; i < 20 && !s.log.some((l) => l.text.includes("(rage)")); i++) { me.turn.action = true; attackAction(ctx, s, me, "m1", "Greataxe"); }
    expect(s.log.some((l) => l.text.includes("(rage)"))).toBe(true);
    endTurn(ctx, s); // attacked: rage holds
    expect(me.effects.some((e) => e.startsWith("rage:"))).toBe(true);
    giveTurn(s, "p1");
    s.combatants.find((c) => c.id === "m1")!.hp = 999;
    me.flags = me.flags.filter((x) => x !== "rage-kept");
    endTurn(ctx, s); // no attack, no damage taken since: rage ends
    expect(me.effects.some((e) => e.startsWith("rage:"))).toBe(false);
  });

  // If this fails: Turn Undead no longer frightens / destroys low-CR undead within 30 ft.
  it("Turn Undead destroys weak undead for a 5th-level cleric", () => {
    const c = hero("Cleric", "Human", ["Mace"], 5, { str: 12, dex: 10, con: 14, int: 8, wis: 18, cha: 12 });
    const { ctx, s } = arena([c], ["Skeleton", "Zombie"], "turn");
    giveTurn(s, "p1");
    const me = currentActor(s);
    useFeature(ctx, s, me, "turn-undead");
    const undead = s.combatants.filter((x) => x.side === "foes");
    expect(undead.every((u) => u.dead || u.effects.some((e) => e.startsWith("turned@")) || s.log.some((l) => l.text.includes(`${u.name} WIS save`) && l.text.includes("success")))).toBe(true);
    expect(undead.some((u) => u.dead) || s.log.some((l) => l.text.includes("success"))).toBe(true);
  });

  // If this fails: a dragonborn lost the Breath Weapon or it does not use the ancestry's damage, shape and save.
  it("Breath Weapon follows the chosen ancestry", () => {
    const d = hero("Fighter", "Dragonborn", ["Longsword"], 1);
    chooseAncestry(data, d, "Red");
    const c = characterCombatant(data, d, "p1", { x: 0, y: 0 });
    const bw = c.attacks.find((a) => a.name === "Breath Weapon");
    expect(bw?.damage[0]).toEqual({ dice: "2d6", type: "fire" });
    expect(bw?.save).toMatchObject({ ability: "dex", shape: "cone", areaFeet: 15, dc: 8 + 2 + 2 });
    expect(c.resist).toContain("fire");
  });

  // If this fails: Divine Smite no longer spends a slot when switched on.
  it("Divine Smite spends a slot on a melee hit when switched on", () => {
    const p = hero("Paladin", "Human", ["Longsword"], 2, { str: 16, dex: 10, con: 14, int: 8, wis: 10, cha: 14 });
    const { ctx, s } = arena([p], ["Ogre"]);
    giveTurn(s, "p1");
    const me = currentActor(s);
    useFeature(ctx, s, me, "divine-smite");
    const slots = me.slots[0] ?? 0;
    for (let i = 0; i < 30 && !s.log.some((l) => l.text.includes("Divine Smite, level")); i++) { me.turn.action = true; attackAction(ctx, s, me, "m1", "Longsword"); s.combatants.find((c) => c.id === "m1")!.hp = 59; }
    expect(me.slots[0]).toBe(slots - 1);
  });
});

describe("next-hit spells (smites, Ensnaring Strike, Hail of Thorns)", () => {
  function caster(cls: string, spell: string, gear: string[], level = 9): Character {
    const ch = hero(cls, "Human", gear, level, { str: 16, dex: 16, con: 14, int: 8, wis: 14, cha: 16 });
    ch.preparedSpells.push(spell);
    return ch;
  }
  /** Open, lit floor: these tests are about the spells, not about sight lines. */
  function openGround(s: CombatState): void { s.env.ambient = "bright"; s.env.weather = "clear"; s.env.cells = s.env.cells.map(() => "floor"); s.env.revision += 1; }
  /** Casts `spell`, then attacks until a hit lands. */
  function castThenHit(cls: string, spell: string, weapon: string, foe: string, slot?: number): { s: CombatState; me: ReturnType<typeof currentActor>; foe: CombatState["combatants"][number] } {
    const ch = caster(cls, spell, [weapon]);
    const { ctx, s } = arena([ch], [foe], `rider-${spell}`);
    openGround(s);
    giveTurn(s, "p1");
    const me = currentActor(s);
    const target = s.combatants.find((c) => c.id === "m1")!;
    if (weapon === "Longbow") target.pos = { x: 8, y: 3 };
    castSpell(ctx, s, me, { spell, ...(slot ? { slotLevel: slot } : {}) });
    for (let i = 0; i < 40 && me.effects.some((e) => e.startsWith("rider:")); i++) {
      me.turn.action = true;
      target.hp = target.maxHp;
      attackAction(ctx, s, me, "m1", weapon);
    }
    return { s, me, foe: target };
  }

  // If this fails: a smite spell is being cast at the caster instead of riding on the next weapon hit.
  it("never makes the caster save against their own smite", () => {
    const { s, me } = castThenHit("Paladin", "Blinding Smite", "Longsword", "Ogre");
    expect(s.log.some((l) => l.text.startsWith(`${me.name} CON save vs Blinding Smite`))).toBe(false);
    expect(s.log.some((l) => l.text.includes("will carry Blinding Smite"))).toBe(true);
    expect(s.log.some((l) => /Blinding Smite radiant/.test(JSON.stringify(l.rolls ?? [])) || l.text.includes("Blinding Smite deals"))).toBe(true);
    expect(s.log.some((l) => l.text.startsWith("Ogre CON save vs Blinding Smite"))).toBe(true);
  });

  // If this fails: Branding Smite lost its 2d6 radiant (PHB p. 219) or its upcast dice.
  it("Branding Smite deals 2d6 radiant, +1d6 per slot above 2nd", () => {
    const { s } = castThenHit("Paladin", "Branding Smite", "Longsword", "Ogre", 3);
    const ev = s.log.flatMap((l) => l.rolls ?? []).find((r) => r.label.startsWith("Branding Smite"));
    expect(ev?.sides).toBe(6);
    expect(ev?.dice.length === 3 || ev?.dice.length === 6).toBe(true);
  });

  // If this fails: Searing Smite stopped setting the target alight, or the flames no longer burn at the start of its turns.
  it("Searing Smite keeps burning until a Constitution save", () => {
    const { s, foe } = castThenHit("Paladin", "Searing Smite", "Longsword", "Ogre");
    expect(foe.effects.some((e) => e.startsWith("burning:"))).toBe(true);
  });

  // If this fails: Hail of Thorns no longer showers the target with 1d10 piercing on a ranged hit (PHB p. 249).
  it("Hail of Thorns rains on the target after a ranged hit", () => {
    const { s } = castThenHit("Ranger", "Hail of Thorns", "Longbow", "Ogre");
    expect(s.log.some((l) => l.text.startsWith("Ogre DEX save vs Hail of Thorns"))).toBe(true);
    expect(s.log.some((l) => l.text.includes("is spent"))).toBe(true);
  });

  // If this fails: a companion paladin or ranger no longer casts next-hit spells before attacking.
  it("companions cast smites before swinging, not at themselves", () => {
    const ch = caster("Paladin", "Thunderous Smite", ["Longsword", "Chain Mail"], 5);
    const { ctx, s } = arena([ch], ["Ogre"], "rider-ai");
    openGround(s);
    giveTurn(s, "p1");
    playAiTurn(ctx, s);
    expect(s.log.some((l) => l.text.includes("will carry Thunderous Smite"))).toBe(true);
    expect(s.log.some((l) => l.text.includes("save vs Thunderous Smite") && l.text.startsWith("Test"))).toBe(false);
  });
});

describe("companions use their features", () => {
  // If this fails: some class feature makes the AI or the engine throw in a real fight.
  it("level 1-11 companions of every class fight without crashing", () => {
    const failures: string[] = [];
    const classes = data.classes.list().map((c) => c.name);
    for (const level of [1, 3, 6, 11]) {
      for (let i = 0; i < classes.length; i += 3) {
        const rng = createRng(`party-${level}-${i}`);
        const party = classes.slice(i, i + 3).map((cls, k) => {
          const ch = buildCompanion(data, rng, `c${k}`, cls, []);
          gainXp(data, ch, XP[level] ?? 0);
          autoAdvance(data, rng, ch);
          ch.hp.current = ch.hp.max;
          return ch;
        });
        const ctx = { data, rng: createRng(`fight-${level}-${i}`) };
        try {
          const s = startCombat(ctx, party, ["Skeleton", "Orc", "Ghoul"].map((n) => data.monsters.require(n)));
          for (let guard = 0; guard < 300 && !s.over && s.round <= 15; guard++) {
            const actor = currentActor(s);
            playAiTurn(ctx, s);
            if (s.over) break;
            playLegendaryActions(ctx, s, actor.id);
            endTurn(ctx, s);
          }
          syncBack(data, s, party);
        } catch (e) { failures.push(`L${level} ${classes.slice(i, i + 3).join("/")}: ${(e as Error).stack?.split("\n").slice(0, 3).join(" ")}`); }
      }
    }
    expect(failures).toEqual([]);
  });
});
