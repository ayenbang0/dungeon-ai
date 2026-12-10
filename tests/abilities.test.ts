/**
 * The class abilities that used to have no effect in a fight: the Tasha's Battle Master maneuvers, Subtle Spell, the Xanathar's and
 * Tasha's invocations, Hex and Hunter's Mark, and the core class features (bard, barbarian, monk, paladin, rogue, sorcerer, artificer).
 * Each test names the rule it checks; the book pages are in the engine files.
 */
import { describe, expect, it } from "vitest";
import {
  type Combatant, type CombatState, applyDamage, applyFall, attackAction, characterCombatant, currentActor, endConcentration, moveTo, resolveAttack, rollSave,
  startCombat, syncBack,
} from "../src/engine/combat.js";
import { type Character, addItem, createCharacter, equip, gainXp, raiseAbilities, saveBonus, skillBonus } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { classOptions, learnOption, normalizeClassOptions } from "../src/engine/classOptions.js";
import { curseOn, escapeGrapple, optionTurnEnd, optionTurnStart } from "../src/engine/classCombat.js";
import { featureAuras, featureSaveBonus, reliableIn } from "../src/engine/classFeatureCombat.js";
import { featureLeft, featurePools, refreshFeatures } from "../src/engine/featureRules.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { castSpell } from "../src/engine/spellcast.js";
import { createRng } from "../src/engine/rng.js";
import { chooseSubclass, classSkillPool, racialChoiceCount } from "../src/game/party.js";
import type { Ability } from "../src/data/schema.js";

const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
type Ctx = { data: typeof data; rng: ReturnType<typeof createRng> };

function hero(cls: string, gear: string[], level = 1, abilities = { str: 15, dex: 14, con: 14, int: 12, wis: 12, cha: 16 }, id = "pc"): Character {
  const def = data.classes.require(cls);
  const classSkills = classSkillPool(def).slice(0, def.skillChoices.count);
  const choice = racialChoiceCount(data, "Human");
  const ch = createCharacter(data, { id, name: `${cls} ${id}`, raceName: "Human", className: cls, backgroundName: "Soldier", abilities, classSkills, racialChoices: (["str", "dex", "con", "int", "wis", "cha"] as const).slice(0, choice) as Ability[] });
  for (const g of gear) { addItem(data, ch, g); equip(data, ch, g); }
  gainXp(data, ch, XP[level] ?? 0);
  ch.hp.current = ch.hp.max;
  normalizeClassOptions(data, ch);
  return ch;
}

function arena(party: Character[], foes: string[], seed = "abil", foePos?: { x: number; y: number }[], partyPos?: { x: number; y: number }[]): { ctx: Ctx; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: partyPos ?? party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foePos ?? foes.map((_, i) => ({ x: 5, y: 3 + i * 2 })) },
  });
  // A flat, open, lit floor so positions and sight are the test's own.
  s.env.cells.fill("floor");
  s.env.ambient = "bright";
  s.env.revision++;
  return { ctx, s };
}

function giveTurn(s: CombatState, id: string): Combatant {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
  return c;
}

const pc = (s: CombatState, i = 1): Combatant => s.combatants.find((c) => c.id === `p${i}`) as Combatant;
const foes = (s: CombatState): Combatant[] => s.combatants.filter((c) => c.side === "foes");
const sturdy = (c: Combatant, hp = 300): void => { c.hp = hp; c.maxHp = hp; };
const logged = (s: CombatState, re: RegExp): boolean => s.log.some((l) => re.test(l.text));

function battleMaster(maneuvers: string[], gear = ["Longsword", "Chain Mail"]): Character {
  const ch = hero("Fighter", gear, 3);
  chooseSubclass(data, ch, "Battle Master");
  for (const m of maneuvers) learnOption(data, ch, "maneuver", m);
  return ch;
}

function warlock(level: number, invocations: string[], pact?: string, gear: string[] = []): Character {
  const ch = hero("Warlock", gear, level);
  ch.knownSpells = [...new Set([...ch.knownSpells, "Eldritch Blast", "Hex"])];
  ch.preparedSpells = [...new Set([...ch.preparedSpells, "Hex"])];
  if (pact) learnOption(data, ch, "pact", pact);
  for (const i of invocations) learnOption(data, ch, "invocation", i);
  return ch;
}

describe("scope of the abilities that now work", () => {
  // If this fails: one of these options was put back among the ones that do nothing in a fight.
  it("lists every new maneuver and invocation as usable in combat", () => {
    const combat = (kind: "maneuver" | "invocation" | "metamagic" | "pact", name: string): string | undefined => classOptions(data, kind).find((o) => o.name === name)?.scope;
    for (const m of ["Ambush", "Bait and Switch", "Brace", "Commander's Strike", "Evasive Footwork", "Grappling Strike", "Lunging Attack", "Maneuvering Attack"]) expect(combat("maneuver", m), m).toBe("combat");
    for (const i of ["Maddening Hex", "Relentless Hex", "Cloak of Flies", "Ghostly Gaze", "One with Shadows", "Tomb of Levistus", "Gift of the Protectors", "Rebuke of the Talisman", "Protection of the Talisman"]) expect(combat("invocation", i), i).toBe("combat");
    expect(combat("metamagic", "Subtle Spell")).toBe("combat");
    expect(combat("pact", "Talisman")).toBe("combat");
  });
});

describe("Battle Master maneuvers from Tasha's", () => {
  // If this fails: Lunging Attack no longer adds 5 ft of reach to one melee attack for a superiority die.
  it("Lunging Attack reaches a foe 10 ft away and spends a die", () => {
    const { ctx, s } = arena([battleMaster(["Lunging Attack"])], ["Goblin"], "lunge2", [{ x: 6, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; sturdy(gob);
    expect(() => attackAction(ctx, s, me, gob.id, "Longsword")).toThrow();
    me.flags.push("man:Lunging Attack");
    const dice = me.uses["feat:Superiority Dice"] as number;
    attackAction(ctx, s, me, gob.id, "Longsword");
    expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
    expect(gob.hp).toBeLessThan(300);
  });

  // If this fails: a lunge that kills leaves its die behind to add to a later hit.
  it("Lunging Attack's die rides on one attack only, even a killing one", () => {
    const { ctx, s } = arena([battleMaster(["Lunging Attack"])], ["Goblin"], "lunge2", [{ x: 6, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; gob.hp = 1;
    me.flags.push("man:Lunging Attack");
    attackAction(ctx, s, me, gob.id, "Longsword");
    expect(me.effects.some((e) => e.startsWith("sup-bonus:"))).toBe(false);
  });

  // If this fails: Commander's Strike no longer trades an attack and the bonus action for an ally's reaction attack.
  it("Commander's Strike gives up an attack so an ally strikes with its reaction", () => {
    const ally = hero("Rogue", ["Shortsword"], 3, undefined, "r");
    const { ctx, s } = arena([battleMaster(["Commander's Strike"]), ally], ["Goblin"], "cmd", [{ x: 5, y: 4 }]);
    const me = giveTurn(s, "p1");
    const rogue = pc(s, 2);
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; sturdy(gob);
    rogue.turn.reaction = true;
    useFeature(ctx, s, me, "opt-commander", { targetId: rogue.id });
    const dice = me.uses["feat:Superiority Dice"] as number;
    attackAction(ctx, s, me, gob.id, "Longsword");
    expect(me.turn.bonus).toBe(false);
    expect(rogue.turn.reaction).toBe(false);
    expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
    expect(logged(s, /directs .* to strike/)).toBe(true);
  });

  // If this fails: Bait and Switch no longer swaps places and lends AC until the Battle Master's next turn.
  it("Bait and Switch swaps places and the AC ends at the start of the Battle Master's next turn", () => {
    const ally = hero("Fighter", ["Longsword"], 3, undefined, "f");
    const { ctx, s } = arena([battleMaster(["Bait and Switch"]), ally], ["Goblin"], "bait", [{ x: 9, y: 9 }], [{ x: 4, y: 3 }, { x: 4, y: 4 }]);
    const me = giveTurn(s, "p1");
    const friend = pc(s, 2);
    const ac = friend.ac;
    useFeature(ctx, s, me, "opt-bait-ally", { targetId: friend.id });
    expect(me.pos).toEqual({ x: 4, y: 4 });
    expect(friend.pos).toEqual({ x: 4, y: 3 });
    expect(friend.ac).toBeGreaterThan(ac);
    expect(me.turn.movement).toBe(me.speed - 5);
    optionTurnStart(ctx, s, me);
    expect(friend.ac).toBe(ac);
  });

  // If this fails: a switcher who dies leaves the AC it lent in place for the rest of the fight.
  it("Bait and Switch AC ends if the Battle Master dies first", () => {
    const ally = hero("Fighter", ["Longsword"], 3, undefined, "f");
    const { ctx, s } = arena([battleMaster(["Bait and Switch"]), ally], ["Goblin"], "bait2", [{ x: 9, y: 9 }], [{ x: 4, y: 3 }, { x: 4, y: 4 }]);
    const me = giveTurn(s, "p1");
    const friend = pc(s, 2);
    const ac = friend.ac;
    useFeature(ctx, s, me, "opt-bait-ally", { targetId: friend.id });
    me.dead = true;
    optionTurnStart(ctx, s, friend);
    expect(friend.ac).toBe(ac);
  });

  // If this fails: Brace no longer lets the Battle Master attack a creature that moves into its reach.
  it("Brace attacks a foe that steps into reach", () => {
    const { ctx, s } = arena([battleMaster(["Brace"])], ["Goblin"], "brace", [{ x: 7, y: 3 }]);
    const me = pc(s);
    const gob = giveTurn(s, (foes(s)[0] as Combatant).id);
    me.turn.reaction = true;
    sturdy(gob);
    const dice = me.uses["feat:Superiority Dice"] as number;
    moveTo(ctx, s, gob, { x: 5, y: 3 });
    expect(me.turn.reaction).toBe(false);
    expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
    expect(logged(s, /Brace/)).toBe(true);
  });

  // If this fails: Evasive Footwork no longer adds a die to AC only while moving.
  it("Evasive Footwork spends a die for a move and the AC goes back after it", () => {
    const { ctx, s } = arena([battleMaster(["Evasive Footwork"])], ["Goblin"], "foot", [{ x: 12, y: 12 }]);
    const me = giveTurn(s, "p1");
    const ac = me.ac;
    me.flags.push("man:Evasive Footwork");
    const dice = me.uses["feat:Superiority Dice"] as number;
    moveTo(ctx, s, me, { x: 6, y: 3 });
    expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
    expect(me.ac).toBe(ac);
    expect(logged(s, /moves evasively/)).toBe(true);
  });

  // If this fails: a move that cannot be made still spends the Evasive Footwork die.
  it("Evasive Footwork keeps its die when the move is refused", () => {
    const { ctx, s } = arena([battleMaster(["Evasive Footwork"])], ["Goblin"], "foot2", [{ x: 12, y: 12 }]);
    const me = giveTurn(s, "p1");
    me.flags.push("man:Evasive Footwork");
    const dice = me.uses["feat:Superiority Dice"] as number;
    expect(s.env.width).toBeGreaterThan(18);
    expect(() => moveTo(ctx, s, me, { x: 18, y: 3 })).toThrow(/cannot reach/);
    expect(me.uses["feat:Superiority Dice"]).toBe(dice);
    expect(me.flags).toContain("man:Evasive Footwork");
  });

  // If this fails: Ambush no longer adds a superiority die to initiative.
  it("Ambush adds a die to initiative", () => {
    const { s } = arena([battleMaster(["Ambush"])], ["Goblin"], "amb");
    expect(pc(s).uses["feat:Superiority Dice"]).toBe(3);
    expect(logged(s, /Ambush/)).toBe(true);
  });

  // If this fails: Grappling Strike no longer turns a melee hit into a grapple attempt for a die and the bonus action.
  it("Grappling Strike grapples after a hit, and the grappled foe can try to escape", () => {
    let grappled = false;
    for (const seed of ["g1", "g2", "g3", "g4", "g5", "g6", "g7", "g8"]) {
      const { ctx, s } = arena([battleMaster(["Grappling Strike"], ["Longsword"])], ["Goblin"], seed);
      const me = giveTurn(s, "p1");
      const gob = foes(s)[0] as Combatant;
      gob.ac = -5; sturdy(gob);
      me.flags.push("man:Grappling Strike");
      const dice = me.uses["feat:Superiority Dice"] as number;
      attackAction(ctx, s, me, gob.id, "Longsword");
      expect(me.uses["feat:Superiority Dice"]).toBe(dice - 1);
      expect(me.turn.bonus).toBe(false);
      if (!gob.conditions.some((x) => x.name === "grappled")) continue;
      grappled = true;
      giveTurn(s, gob.id);
      for (let i = 0; i < 20 && gob.conditions.some((x) => x.name === "grappled"); i++) { gob.turn.action = true; escapeGrapple(ctx, s, gob); }
      expect(gob.conditions.some((x) => x.name === "grappled")).toBe(false);
      break;
    }
    expect(grappled).toBe(true);
  });

  // If this fails: Maneuvering Attack no longer lets an ally move away from the target with its reaction.
  it("Maneuvering Attack moves an ally out of the target's reach", () => {
    const ally = hero("Fighter", ["Longsword"], 3, undefined, "f");
    const { ctx, s } = arena([battleMaster(["Maneuvering Attack"]), ally], ["Goblin"], "mav", [{ x: 5, y: 4 }], [{ x: 4, y: 4 }, { x: 5, y: 5 }]);
    const me = giveTurn(s, "p1");
    const friend = pc(s, 2);
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; sturdy(gob);
    me.flags.push("man:Maneuvering Attack");
    attackAction(ctx, s, me, gob.id, "Longsword");
    expect(friend.turn.reaction).toBe(false);
    expect(Math.max(Math.abs(friend.pos.x - gob.pos.x), Math.abs(friend.pos.y - gob.pos.y))).toBeGreaterThan(1);
  });
});

describe("Hex, Hunter's Mark and the invocations", () => {
  // If this fails: Hex no longer adds 1d6 necrotic to the warlock's hits on the hexed creature.
  it("Hex adds necrotic damage to the warlock's spell attacks", () => {
    const { ctx, s } = arena([warlock(3, ["Agonizing Blast", "Mask of Many Faces"])], ["Goblin"], "hex", [{ x: 8, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; sturdy(gob);
    castSpell(ctx, s, me, { spell: "Hex", targetIds: [gob.id], slotLevel: 2 });
    expect(gob.effects).toContain(`hex@${me.id}`);
    me.turn.action = true;
    castSpell(ctx, s, me, { spell: "Eldritch Blast", targetIds: [gob.id] });
    expect(logged(s, /necrotic damage from Hex/)).toBe(true);
  });

  // If this fails: a spell cast with no slot named no longer takes the lowest slot that holds it (a warlock's pact slots are above 1st level).
  it("a warlock casts Hex with its pact slot when no slot is named", () => {
    const { ctx, s } = arena([warlock(5, ["Agonizing Blast", "Mask of Many Faces"])], ["Goblin"], "pact", [{ x: 8, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    expect(me.slots[0]).toBe(0);
    const before = me.slots[2] as number;
    castSpell(ctx, s, me, { spell: "Hex", targetIds: [gob.id] });
    expect(me.slots[2]).toBe(before - 1);
    expect(gob.effects).toContain(`hex@${me.id}`);
  });

  // If this fails: Hunter's Mark no longer adds 1d6 to the ranger's weapon hits on the marked creature.
  it("Hunter's Mark adds damage to weapon hits", () => {
    const ranger = hero("Ranger", ["Longbow"], 3, { str: 12, dex: 16, con: 14, int: 10, wis: 14, cha: 8 });
    const { ctx, s } = arena([ranger], ["Goblin"], "mark", [{ x: 8, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    gob.ac = -5; sturdy(gob);
    curseOn(me, gob, "mark");
    attackAction(ctx, s, me, gob.id, "Longbow");
    expect(logged(s, /from Hunter's Mark/)).toBe(true);
  });

  // If this fails: a Hex whose creature dropped can no longer be moved with a bonus action.
  it("a Hex can be moved to a new creature once its target drops", () => {
    const { ctx, s } = arena([warlock(3, ["Agonizing Blast", "Mask of Many Faces"])], ["Goblin", "Goblin"], "move", [{ x: 8, y: 3 }, { x: 8, y: 6 }]);
    const me = giveTurn(s, "p1");
    const [a, b] = foes(s) as [Combatant, Combatant];
    castSpell(ctx, s, me, { spell: "Hex", targetIds: [a.id], slotLevel: 2 });
    expect(featureRows(ctx, s, me).some((r) => r.id === "opt-move-curse")).toBe(false);
    applyDamage(ctx, s, a, 999, "force");
    me.turn.bonus = true;
    const row = featureRows(ctx, s, me).find((r) => r.id === "opt-move-curse");
    expect(row?.blocked).toBeUndefined();
    useFeature(ctx, s, me, "opt-move-curse", { targetId: b.id });
    expect(b.effects).toContain(`hex@${me.id}`);
    expect(me.turn.bonus).toBe(false);
  });

  // If this fails: Maddening Hex no longer hurts the hexed creature and the warlock's foes next to it.
  it("Maddening Hex deals psychic damage to the hexed foe and the one beside it", () => {
    const { ctx, s } = arena([warlock(5, ["Maddening Hex", "Agonizing Blast", "Mask of Many Faces"])], ["Goblin", "Goblin"], "mad", [{ x: 8, y: 3 }, { x: 8, y: 4 }]);
    const me = giveTurn(s, "p1");
    const [a, b] = foes(s) as [Combatant, Combatant];
    sturdy(a); sturdy(b);
    curseOn(me, a, "hex");
    useFeature(ctx, s, me, "opt-maddening-hex");
    expect(a.hp).toBe(297);
    expect(b.hp).toBe(297);
  });

  // If this fails: Relentless Hex no longer teleports the warlock next to its hexed target.
  it("Relentless Hex teleports next to the hexed creature", () => {
    const { ctx, s } = arena([warlock(7, ["Relentless Hex", "Agonizing Blast", "Mask of Many Faces", "Devil's Sight"])], ["Goblin"], "rel", [{ x: 9, y: 3 }]);
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    curseOn(me, gob, "hex");
    useFeature(ctx, s, me, "opt-relentless-hex");
    expect(Math.max(Math.abs(me.pos.x - gob.pos.x), Math.abs(me.pos.y - gob.pos.y))).toBe(1);
  });

  // If this fails: Cloak of Flies no longer hurts a creature that starts its turn next to the warlock.
  it("Cloak of Flies poisons a foe starting its turn within 5 ft, once per short rest", () => {
    const { ctx, s } = arena([warlock(5, ["Cloak of Flies", "Agonizing Blast", "Mask of Many Faces"])], ["Goblin"], "fly");
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    sturdy(gob);
    expect(me.uses["feat:Cloak of Flies"]).toBe(1);
    useFeature(ctx, s, me, "opt-cloak-of-flies");
    expect(me.uses["feat:Cloak of Flies"]).toBe(0);
    optionTurnStart(ctx, s, gob);
    expect(gob.hp).toBe(297);
  });

  // If this fails: Ghostly Gaze no longer lends darkvision for its concentration, or no longer takes it back.
  it("Ghostly Gaze gives 30 ft darkvision until concentration ends", () => {
    const { ctx, s } = arena([warlock(7, ["Ghostly Gaze", "Agonizing Blast", "Mask of Many Faces", "Devil's Sight"])], ["Goblin"], "gaze", [{ x: 9, y: 9 }]);
    const me = giveTurn(s, "p1");
    const before = me.senses.darkvision;
    me.senses = { ...me.senses, darkvision: 0 };
    useFeature(ctx, s, me, "opt-ghostly-gaze");
    expect(me.senses.darkvision).toBe(30);
    expect(me.concentration?.spell).toBe("Ghostly Gaze");
    endConcentration(s, me);
    expect(me.senses.darkvision).toBe(0);
    void before;
  });

  // If this fails: One with Shadows no longer makes the warlock invisible in dim light, or no longer ends when it moves.
  it("One with Shadows hides the warlock until it moves", () => {
    const { ctx, s } = arena([warlock(5, ["One with Shadows", "Agonizing Blast", "Mask of Many Faces"])], ["Goblin"], "shadow", [{ x: 12, y: 12 }]);
    s.env.ambient = "dim";
    s.env.lights = [];
    s.env.revision++;
    const me = giveTurn(s, "p1");
    me.light = undefined;
    useFeature(ctx, s, me, "opt-one-with-shadows");
    expect(me.conditions.some((x) => x.name === "invisible")).toBe(true);
    moveTo(ctx, s, me, { x: 5, y: 3 });
    expect(me.conditions.some((x) => x.name === "invisible")).toBe(false);
  });

  // If this fails: Tomb of Levistus no longer turns a killing blow into temporary HP and ice that melts after the next turn.
  it("Tomb of Levistus soaks a killing blow, then melts", () => {
    const { ctx, s } = arena([warlock(5, ["Tomb of Levistus", "Agonizing Blast", "Mask of Many Faces"])], ["Goblin"], "tomb");
    const me = pc(s);
    giveTurn(s, (foes(s)[0] as Combatant).id);
    me.turn.reaction = true;
    me.hp = 10;
    applyDamage(ctx, s, me, 30, "slashing");
    expect(me.hp).toBe(10);
    expect(me.temp).toBe(20);
    expect(me.conditions.some((x) => x.name === "incapacitated")).toBe(true);
    expect(me.vuln.some((v) => v.startsWith("fire"))).toBe(true);
    expect(me.uses["feat:Tomb of Levistus"]).toBe(0);
    optionTurnEnd(s, me);
    expect(me.conditions.some((x) => x.name === "incapacitated")).toBe(false);
    expect(me.temp).toBe(0);
    expect(me.vuln.some((v) => v.startsWith("fire"))).toBe(false);
  });

  // If this fails: the ice's temporary hit points are saved onto the hero when the fight ends before it melts.
  it("Tomb of Levistus temporary HP do not outlast the fight", () => {
    const ch = warlock(5, ["Tomb of Levistus", "Agonizing Blast", "Mask of Many Faces"]);
    const { ctx, s } = arena([ch], ["Goblin"], "tomb2");
    const me = pc(s);
    me.turn.reaction = true;
    me.hp = 10;
    applyDamage(ctx, s, me, 30, "slashing");
    expect(me.temp).toBeGreaterThan(0);
    syncBack(data, s, [ch]);
    expect(ch.hp.temp).toBe(0);
  });

  // If this fails: Gift of the Protectors no longer keeps an ally at 1 HP once per long rest.
  it("Gift of the Protectors keeps an ally at 1 HP once", () => {
    const friend = hero("Fighter", ["Longsword"], 3, undefined, "f");
    const { ctx, s } = arena([warlock(9, ["Gift of the Protectors", "Agonizing Blast", "Mask of Many Faces", "Devil's Sight"], "Tome"), friend], ["Goblin"], "gift", [{ x: 12, y: 12 }]);
    const ally = pc(s, 2);
    applyDamage(ctx, s, ally, ally.hp + 3, "slashing");
    expect(ally.hp).toBe(1);
    applyDamage(ctx, s, ally, 4, "slashing");
    expect(ally.hp).toBe(0);
  });

  // If this fails: Rebuke of the Talisman no longer hurts and pushes a creature that hits the warlock.
  it("Rebuke of the Talisman hurts the attacker with the warlock's reaction", () => {
    const { ctx, s } = arena([warlock(3, ["Rebuke of the Talisman", "Agonizing Blast"], "Talisman")], ["Goblin"], "rebuke");
    const me = pc(s);
    const gob = giveTurn(s, (foes(s)[0] as Combatant).id);
    sturdy(gob); sturdy(me, 300);
    me.ac = -5;
    me.turn.reaction = true;
    const w = gob.attacks.find((a) => a.kind === "attack" && a.melee);
    resolveAttack(ctx, s, gob, me, w as NonNullable<typeof w>);
    expect(gob.hp).toBe(300 - me.proficiency);
    expect(me.turn.reaction).toBe(false);
  });

  // If this fails: Protection of the Talisman no longer adds a d4 to a save that missed by 4 or less.
  it("Protection of the Talisman adds a d4 to a failed save", () => {
    const { ctx, s } = arena([warlock(7, ["Protection of the Talisman", "Agonizing Blast", "Mask of Many Faces", "Devil's Sight"], "Talisman")], ["Goblin"], "prot");
    const me = pc(s);
    const n = me.uses["feat:Protection of the Talisman"] as number;
    expect(n).toBe(me.proficiency);
    const add = featureSaveBonus(ctx, s, me, 1);
    expect(add).toBeGreaterThanOrEqual(1);
    expect(me.uses["feat:Protection of the Talisman"]).toBe(n - 1);
    expect(featureSaveBonus(ctx, s, me, 5)).toBe(0);
  });
});

describe("Subtle Spell", () => {
  // If this fails: casting with Subtle Spell gives a hidden sorcerer away, or casting without it no longer does.
  it("keeps a hidden sorcerer hidden; a spoken spell gives it away", () => {
    const sorc = hero("Sorcerer", [], 3);
    sorc.knownSpells = ["Fire Bolt"];
    sorc.preparedSpells = ["Shield", "Mage Armor"];
    learnOption(data, sorc, "metamagic", "Subtle Spell");
    learnOption(data, sorc, "metamagic", "Quickened Spell");
    const { ctx, s } = arena([sorc], ["Goblin"], "subtle", [{ x: 12, y: 12 }]);
    const me = giveTurn(s, "p1");
    me.hiddenStealth = 20;
    castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [me.id], metamagic: ["Subtle Spell"] });
    expect(me.hiddenStealth).toBe(20);
    me.turn.action = true;
    castSpell(ctx, s, me, { spell: "Mage Armor", targetIds: [me.id] });
    expect(me.hiddenStealth).toBeUndefined();
  });
});

describe("core class features", () => {
  // If this fails: Jack of All Trades no longer adds half proficiency to the bard's other checks.
  it("Jack of All Trades adds half proficiency to unskilled checks", () => {
    const bard = hero("Bard", [], 2);
    const ab: Record<string, Ability> = { arcana: "int", athletics: "str", acrobatics: "dex", history: "int", nature: "int", religion: "int", survival: "wis" };
    const unskilled = Object.keys(ab).find((k) => !bard.skillProficiencies.includes(k)) as string;
    const mod = Math.floor((bard.abilities[ab[unskilled] as Ability] - 10) / 2);
    expect(skillBonus(bard, unskilled)).toBe(mod + 1);
    const one = hero("Bard", [], 1);
    expect(skillBonus(one, unskilled)).toBe(Math.floor((one.abilities[ab[unskilled] as Ability] - 10) / 2));
  });

  // If this fails: Diamond Soul (monk 14) or Slippery Mind (rogue 15) no longer grants save proficiencies.
  it("Diamond Soul gives every save; Slippery Mind gives Wisdom", () => {
    const monk = hero("Monk", [], 14);
    for (const a of ["str", "dex", "con", "int", "wis", "cha"] as const) expect(saveBonus(monk, a)).toBe(Math.floor((monk.abilities[a] - 10) / 2) + 5);
    const rogue = hero("Rogue", [], 15);
    expect(saveBonus(rogue, "wis")).toBe(Math.floor((rogue.abilities.wis - 10) / 2) + 5);
  });

  // If this fails: Primal Champion no longer raises Strength and Constitution by 4 (to 24) and the HP with it.
  it("Primal Champion raises Strength and Constitution at 20", () => {
    const b19 = hero("Barbarian", [], 19);
    const b20 = hero("Barbarian", [], 20);
    expect(b20.abilities.str).toBe(Math.min(24, b19.abilities.str + 4));
    expect(b20.abilities.con).toBe(Math.min(24, b19.abilities.con + 4));
  });

  // If this fails: raising Constitution no longer raises maximum HP by one per level for each point of modifier.
  it("raising Constitution raises max HP for every level", () => {
    const ch = hero("Fighter", [], 4, { str: 15, dex: 14, con: 13, int: 10, wis: 12, cha: 8 });
    const con = ch.abilities.con;
    const max = ch.hp.max;
    raiseAbilities(ch, { con: 2 }, 20);
    expect(ch.abilities.con).toBe(con + 2);
    ch.abilities.str = 24;
    raiseAbilities(ch, { dex: 1, wis: 1 }, 20);
    expect(ch.abilities.str).toBe(24);
    expect(ch.hp.max).toBe(max + 4 * (Math.floor((con + 2 - 10) / 2) - Math.floor((con - 10) / 2)));
  });

  // If this fails: Sorcerous Restoration no longer brings back 4 sorcery points on a short rest.
  it("Sorcerous Restoration restores 4 sorcery points on a short rest", () => {
    const sorc = hero("Sorcerer", [], 20);
    sorc.featureUses = { ...sorc.featureUses, "Sorcery Points": 10 };
    refreshFeatures(data, sorc, "short");
    expect(featureLeft(data, sorc, "Sorcery Points")).toBe(20 - 6);
    const low = hero("Sorcerer", [], 19);
    low.featureUses = { ...low.featureUses, "Sorcery Points": 10 };
    refreshFeatures(data, low, "short");
    expect(featureLeft(data, low, "Sorcery Points")).toBe(19 - 10);
  });

  // If this fails: the new class pools no longer have the size and recharge the books give.
  it("sets up Stroke of Luck, Cleansing Touch and Flash of Genius pools", () => {
    expect(featurePools(data, hero("Rogue", [], 20))["Stroke of Luck"]).toEqual({ max: 1, per: "short" });
    const pal = hero("Paladin", [], 14);
    expect(featurePools(data, pal)["Cleansing Touch"]).toEqual({ max: Math.max(1, Math.floor((pal.abilities.cha - 10) / 2)), per: "long" });
    const art = hero("Artificer", [], 7);
    expect(featurePools(data, art)["Flash of Genius"]).toEqual({ max: Math.max(1, Math.floor((art.abilities.int - 10) / 2)), per: "long" });
  });

  // If this fails: Aura of Courage no longer ends fear on the paladin's allies within 10 ft.
  it("Aura of Courage ends fear on nearby allies", () => {
    const friend = hero("Fighter", ["Longsword"], 3, undefined, "f");
    const { s } = arena([hero("Paladin", ["Longsword"], 10), friend], ["Goblin"], "aura", [{ x: 12, y: 12 }]);
    const ally = pc(s, 2);
    const gob = foes(s)[0] as Combatant;
    ally.conditions.push({ name: "frightened", sourceId: gob.id });
    featureAuras(s);
    expect(ally.conditions.some((x) => x.name === "frightened")).toBe(false);
  });

  // If this fails: Empty Body no longer costs 4 ki for invisibility and resistance.
  it("Empty Body makes the monk invisible and resistant for 4 ki", () => {
    const { ctx, s } = arena([hero("Monk", [], 18)], ["Goblin"], "empty", [{ x: 12, y: 12 }]);
    const me = giveTurn(s, "p1");
    const ki = me.uses["feat:Ki"] as number;
    useFeature(ctx, s, me, "feat-empty-body");
    expect(me.uses["feat:Ki"]).toBe(ki - 4);
    expect(me.conditions.some((x) => x.name === "invisible")).toBe(true);
    me.hp = 100; me.maxHp = 100;
    applyDamage(ctx, s, me, 20, "fire");
    expect(me.hp).toBe(90);
    applyDamage(ctx, s, me, 20, "force");
    expect(me.hp).toBe(70);
  });

  // If this fails: Stroke of Luck no longer turns a miss into a hit.
  it("Stroke of Luck turns a miss into a hit once per short rest", () => {
    const { ctx, s } = arena([hero("Rogue", ["Shortsword"], 20)], ["Goblin"], "luck");
    const me = giveTurn(s, "p1");
    const gob = foes(s)[0] as Combatant;
    gob.ac = 99; sturdy(gob);
    useFeature(ctx, s, me, "feat-stroke-of-luck");
    attackAction(ctx, s, me, gob.id, "Shortsword");
    expect(gob.hp).toBeLessThan(300);
    expect(me.uses["feat:Stroke of Luck"]).toBe(0);
  });

  // If this fails: Slow Fall no longer cuts falling damage by five times the monk's level.
  it("Slow Fall cuts falling damage", () => {
    const { ctx, s } = arena([hero("Monk", [], 4)], ["Goblin"], "fall", [{ x: 12, y: 12 }]);
    const me = pc(s);
    me.turn.reaction = true;
    const hp = me.hp;
    applyFall(ctx, s, me, 10);
    expect(me.turn.reaction).toBe(false);
    expect(me.hp).toBe(hp);
    expect(me.conditions.some((x) => x.name === "prone")).toBe(false);
  });

  // If this fails: Purity of Body no longer makes the monk immune to poison.
  it("Purity of Body makes the monk immune to poison", () => {
    const c = characterCombatant(data, hero("Monk", [], 10), "p1", { x: 0, y: 0 });
    expect(c.immune).toContain("poison");
    expect(c.conditionImmune).toContain("poisoned");
  });

  // If this fails: Reliable Talent no longer covers the rogue's proficient skills.
  it("Reliable Talent covers proficient skills", () => {
    const rogue = hero("Rogue", [], 11);
    const c = characterCombatant(data, rogue, "p1", { x: 0, y: 0 });
    expect(rogue.skillProficiencies.length).toBeGreaterThan(0);
    for (const k of rogue.skillProficiencies) expect(reliableIn(c, k), k).toBe(true);
    expect(reliableIn(characterCombatant(data, hero("Rogue", [], 10), "p1", { x: 0, y: 0 }), rogue.skillProficiencies[0] as string)).toBe(false);
  });

  // If this fails: Diamond Soul no longer spends ki to reroll a failed save.
  it("Diamond Soul spends 1 ki to reroll a failed save", () => {
    const { ctx, s } = arena([hero("Monk", [], 14)], ["Goblin"], "dsoul", [{ x: 12, y: 12 }]);
    const me = pc(s);
    const ki = me.uses["feat:Ki"] as number;
    rollSave(ctx, s, me, "wis", 99);
    expect(me.uses["feat:Ki"]).toBe(ki - 1);
  });
});
