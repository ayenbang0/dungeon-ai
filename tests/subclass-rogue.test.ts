import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, attackAction, beginTurn, byId, endTurn, moveTo, resolveAttack, startCombat } from "../src/engine/combat.js";
import { playAiTurn } from "../src/engine/ai.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import { autoSpells } from "../src/engine/loadout.js";
import { featurePools } from "../src/engine/featureRules.js";
import { castSpell } from "../src/engine/spellcast.js";
import { createRng, type Rng } from "../src/engine/rng.js";
import { subStealthAdvantage } from "../src/engine/subclass/index.js";
import { sharesLanguage } from "../src/engine/subclass/rogue/swashbuckler.js";
import type { Character } from "../src/engine/character.js";
import { generateArena } from "../src/engine/environment.js";
import { type Ctx, data, giveTurn, hero } from "./subclass-helpers.js";

const DEX = { str: 10, dex: 18, con: 14, int: 12, wis: 12, cha: 16 };

/** An rng that returns `values` in order (each must fit the asked range), then `fallback` clamped to the range. */
function scripted(values: number[], fallback = 1): Rng {
  const base = createRng("scripted");
  return {
    next: () => base.next(),
    int(min, max) {
      const v = values.length > 0 ? (values.shift() as number) : Math.min(max, Math.max(min, fallback));
      if (v < min || v > max) throw new Error(`scripted value ${v} is outside ${min}..${max}`);
      return v;
    },
    pick: (items) => base.pick(items),
    get state() { return base.state; },
  };
}

/** A fight on open, brightly lit floor (no terrain or darkness to blur the rules under test); foes stand next to the party by default. */
function arena(party: Character[], foes: string[], seed = "sub", placement?: { party: { x: number; y: number }[]; foes: { x: number; y: number }[] }): { ctx: Ctx; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const env = generateArena(createRng(`${seed}-env`), { theme: "open", height: 14 });
  env.cells = env.cells.map(() => "floor");
  env.ambient = "bright"; env.weather = "clear"; env.lights = []; env.revision += 1;
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    env, placement: placement ?? { party: party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foes.map((_, i) => ({ x: 5, y: 3 + i * 2 })) },
  });
  return { ctx, s };
}

const pc = (s: CombatState): Combatant => s.combatants.find((c) => c.side === "party") as Combatant;
const foe = (s: CombatState, i = 0): Combatant => s.combatants.filter((c) => c.side === "foes")[i] as Combatant;
const texts = (s: CombatState): string[] => s.log.map((l) => l.text);
const rowOf = (ctx: Ctx, s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
/** Clears everything a monster could do on its own between the scripted rolls (reactions), and keeps it in place. */
function quiet(...cs: Combatant[]): void { for (const c of cs) c.turn.reaction = false; }

describe("Rogue subclasses in combat", () => {
  // ------------------------------------------------------------------ Assassin
  // If this fails: Assassinate or Death Strike (PHB p.97) no longer auto-crits a surprised creature or doubles the hit's damage.
  it("Assassin: auto-crits a surprised creature and Death Strike doubles the damage", () => {
    const r = hero("Rogue", "Assassin", 17, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "assassin");
    const me = pc(s), ogre = foe(s);
    me.flags = me.flags.filter((f) => !f.startsWith("acted:"));
    ogre.flags.push("surprised");
    giveTurn(s, me.id); quiet(ogre);
    // Advantage (Assassinate: has not acted): d20s 10 and 5 keep 10, +10 = 20 vs AC 11, a hit made critical. Death Strike: the ogre's
    // CON save rolls 2 (+3 = 5) against DC 8 + 6 + 4 = 18. Rapier crit 2d8+4 = 3+3+4 = 10; Sneak Attack crit 18d6, all 1s = 18.
    ctx.rng = scripted([10, 5, 2, 3, 3], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(texts(s).some((t) => t.includes("CRITICAL HIT") && t.includes("Assassinate: has not acted yet") && t.includes("Assassinate: surprised"))).toBe(true);
    expect(ogre.hp).toBe(59 - 2 * 10 - 2 * 18);
  });

  // If this fails: Assassinate gives advantage against a creature that already took a turn, or none against one that has not.
  it("Assassin: advantage only against creatures that have not acted", () => {
    const r = hero("Rogue", "Assassin", 3, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "assassin2");
    const me = pc(s), ogre = foe(s);
    me.flags = me.flags.filter((f) => !f.startsWith("acted:"));
    giveTurn(s, me.id); quiet(ogre);
    ctx.rng = scripted([2, 15, 1, 1, 1], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(texts(s).some((t) => t.includes("(adv)") && t.includes("Assassinate: has not acted yet") && !t.includes("CRITICAL"))).toBe(true);
    me.flags.push(`acted:${ogre.id}`);
    giveTurn(s, me.id); quiet(ogre);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(texts(s).filter((t) => t.startsWith("Hero attacks Ogre")).at(-1)).not.toContain("(adv)");
  });

  // ------------------------------------------------------------------ Thief
  // If this fails: Thief's Reflexes (PHB p.97) no longer gives a second turn at initiative - 10 in the first round, or keeps it after.
  it("Thief: takes a second turn at initiative minus 10 in the first round only", () => {
    const r = hero("Rogue", "Thief", 17, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Goblin", "Orc"], "reflexes", { party: [{ x: 1, y: 3 }], foes: [{ x: 12, y: 3 }, { x: 12, y: 5 }] });
    const me = pc(s);
    // Walk the first round: the thief appears twice, the second time after everyone with initiative above its own minus 10.
    const seen: string[] = [];
    for (let i = 0; i < 6 && s.round === 1; i++) { seen.push(s.order[s.turnIndex] as string); endTurn(ctx, s); }
    expect(seen.filter((id) => id === me.id)).toHaveLength(2);
    const second = seen.lastIndexOf(me.id);
    for (const id of seen.slice(0, second)) if (id !== me.id) expect(byId(s, id).initiative >= me.initiative - 10).toBe(true);
    for (const id of seen.slice(second + 1)) expect(byId(s, id).initiative <= me.initiative - 10).toBe(true);
    expect(s.round).toBe(2);
    expect(s.order.filter((id) => id === me.id)).toHaveLength(1);
  });

  // If this fails: Supreme Sneak (PHB p.97) stopped giving advantage on Stealth after moving no more than half speed.
  it("Thief: Supreme Sneak needs no more than half speed moved", () => {
    const r = hero("Rogue", "Thief", 9, ["Rapier"], DEX);
    const { s, ctx } = arena([r], ["Goblin"], "sneak");
    const me = pc(s);
    giveTurn(s, me.id);
    expect(subStealthAdvantage(s, me)).toBe(true);
    me.turn.moved = 15;
    expect(subStealthAdvantage(s, me)).toBe(true);
    me.turn.moved = 20;
    expect(subStealthAdvantage(s, me)).toBe(false);
    me.turn.moved = 0;
    const dest = [{ x: 4, y: 7 }, { x: 3, y: 7 }, { x: 2, y: 6 }].find((p) => { try { moveTo(ctx, s, me, p); return true; } catch { return false; } });
    expect(dest).toBeDefined();
    expect(me.turn.moved).toBeGreaterThan(0);
  });

  // ------------------------------------------------------------------ Inquisitive
  // If this fails: Insightful Fighting / Eye for Weakness (XGtE p.46) no longer allow Sneak Attack without advantage, +3d6.
  it("Inquisitive: a read foe takes Sneak Attack alone, with 3d6 more from Eye for Weakness", () => {
    const r = hero("Rogue", "Inquisitive", 17, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "inq");
    const me = pc(s), ogre = foe(s);
    giveTurn(s, me.id); quiet(ogre);
    // Contest: Insight d20 20 against the ogre's Deception d20 1.
    ctx.rng = scripted([20, 1], 1);
    useFeature(ctx, s, me, "sub-insightful-fighting", { targetId: ogre.id });
    expect(me.turn.bonus).toBe(false);
    // Plain attack: d20 15 hits; rapier 1d8+4 = 1+4; Sneak Attack (9d6 at 17th) + 3d6, all 1s = 12.
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    const sneak = s.log.flatMap((l) => l.rolls ?? []).filter((x) => x.label === "Sneak Attack").at(-1);
    expect(sneak?.dice).toHaveLength(12);
    expect(ogre.hp).toBe(59 - 5 - 12);
  });

  // ------------------------------------------------------------------ Mastermind
  // If this fails: Master of Tactics (SCAG p.135) no longer helps an ally 30 ft away as a bonus action, or Misdirection stopped.
  it("Mastermind: helps from 30 ft as a bonus action, and Misdirection turns an attack onto the creature giving cover", () => {
    const r = hero("Rogue", "Mastermind", 13, ["Rapier"], DEX);
    const ally = hero("Fighter", "Champion", 5, ["Longsword"]); ally.id = "ally"; ally.name = "Ally";
    const { ctx, s } = arena([r, ally], ["Ogre", "Goblin"], "mm", { party: [{ x: 2, y: 3 }, { x: 7, y: 3 }], foes: [{ x: 8, y: 3 }, { x: 3, y: 3 }] });
    const me = s.combatants.find((c) => c.name === "Hero") as Combatant;
    const fighter = s.combatants.find((c) => c.name === "Ally") as Combatant;
    const ogre = s.combatants.find((c) => c.name === "Ogre") as Combatant;
    const goblin = s.combatants.find((c) => c.name === "Goblin") as Combatant;
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-master-of-tactics", { targetId: ogre.id, point: { ...fighter.pos } });
    expect(me.turn.bonus).toBe(false);
    giveTurn(s, fighter.id); quiet(ogre, goblin);
    ctx.rng = scripted([3, 17], 1);
    attackAction(ctx, s, fighter, ogre.id, "Longsword");
    expect(texts(s).some((t) => t.startsWith("Ally attacks Ogre") && t.includes("(adv)") && t.includes("helped by Hero"))).toBe(true);
    // Misdirection: the ogre attacks the mastermind from the far side of the goblin, which stands next to the rogue and gives it cover.
    ogre.pos = { x: 4, y: 3 }; goblin.pos = { x: 3, y: 3 };
    giveTurn(s, ogre.id);
    me.turn.reaction = true;
    const club = ogre.attacks.find((a) => a.kind === "attack") as Combatant["attacks"][number];
    const far = { ...club, reach: 10 };
    const hpBefore = me.hp;
    ctx.rng = scripted([15], 1);
    resolveAttack(ctx, s, ogre, me, far);
    expect(me.turn.reaction).toBe(false);
    expect(me.hp).toBe(hpBefore);
    expect(texts(s).some((t) => t.includes("Misdirection"))).toBe(true);
    expect(goblin.hp).toBeLessThan(goblin.maxHp);
  });

  // ------------------------------------------------------------------ Scout
  // If this fails: Superior Mobility, Ambush Master or Skirmisher (XGtE p.47) stopped working.
  it("Scout: +10 ft speed, advantage on initiative, Skirmisher steps away without opportunity attacks", () => {
    const r = hero("Rogue", "Scout", 13, ["Shortbow"], DEX);
    const { ctx, s } = arena([r], ["Orc"], "scout");
    const me = pc(s), orc = foe(s);
    expect(me.speed).toBe(40);
    expect(s.log.flatMap((l) => l.rolls ?? []).find((x) => x.label === "Hero initiative")?.dice).toHaveLength(2);
    // The orc ends its turn next to the companion scout (the shortbow is its better weapon, so it skirmishes).
    me.kind = "companion";
    giveTurn(s, orc.id);
    const from = { ...me.pos };
    me.turn.reaction = true;
    endTurn(ctx, s);
    expect(texts(s).some((t) => t.includes("Skirmisher"))).toBe(true);
    expect(me.pos).not.toEqual(from);
    expect(texts(s).some((t) => t.includes("opportunity attack"))).toBe(false);
  });

  // If this fails: Sudden Strike (XGtE p.47) no longer gives a bonus attack that can Sneak Attack a second creature.
  it("Scout: Sudden Strike Sneak Attacks a second creature, never the same one twice", () => {
    const r = hero("Rogue", "Scout", 17, ["Rapier"], DEX);
    const helper = hero("Fighter", "Champion", 5, ["Longsword"]); helper.id = "ally"; helper.name = "Ally";
    const { ctx, s } = arena([r, helper], ["Ogre", "Ogre"], "sudden", { party: [{ x: 4, y: 4 }, { x: 6, y: 4 }], foes: [{ x: 5, y: 3 }, { x: 5, y: 5 }] });
    const me = s.combatants.find((c) => c.name === "Hero") as Combatant;
    const [o1, o2] = s.combatants.filter((c) => c.side === "foes") as [Combatant, Combatant];
    giveTurn(s, me.id); quiet(o1, o2);
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, o1.id, "Rapier");
    expect(me.flags).toContain("sneak-used");
    ctx.rng = scripted([15], 1);
    useFeature(ctx, s, me, "sub-sudden-strike", { targetId: o2.id });
    const sneaks = s.log.flatMap((l) => l.rolls ?? []).filter((x) => x.label === "Sneak Attack");
    expect(sneaks).toHaveLength(2);
    expect(rowOf(ctx, s, me, "sub-sudden-strike")?.blocked).toBe("no bonus action left");
    // Next turn, both attacks on the same ogre: only the first deals Sneak Attack.
    giveTurn(s, me.id); quiet(o1, o2);
    me.flags = me.flags.filter((f) => f !== "sneak-used" && !f.startsWith("turn:"));
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, o1.id, "Rapier");
    ctx.rng = scripted([15], 1);
    useFeature(ctx, s, me, "sub-sudden-strike", { targetId: o1.id });
    expect(s.log.flatMap((l) => l.rolls ?? []).filter((x) => x.label === "Sneak Attack")).toHaveLength(3);
  });

  // ------------------------------------------------------------------ Swashbuckler
  // If this fails: Rakish Audacity (SCAG p.136) stopped adding Charisma to initiative or allowing a lone Sneak Attack.
  it("Swashbuckler: Rakish Audacity Sneak Attacks a lone foe; Fancy Footwork stops its opportunity attack", () => {
    const r = hero("Rogue", "Swashbuckler", 3, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "swash");
    const me = pc(s), ogre = foe(s);
    giveTurn(s, me.id); quiet(ogre);
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    const sneak = s.log.flatMap((l) => l.rolls ?? []).filter((x) => x.label === "Sneak Attack");
    expect(sneak).toHaveLength(1);
    expect(sneak[0]?.dice).toHaveLength(2);
    // Fancy Footwork: walking away from the ogre provokes nothing this turn, even with the ogre's reaction ready.
    ogre.turn.reaction = true;
    const away = [{ x: 2, y: 3 }, { x: 3, y: 2 }, { x: 3, y: 4 }, { x: 2, y: 2 }, { x: 2, y: 4 }].find((p) => { try { moveTo(ctx, s, me, p); return true; } catch { return false; } });
    expect(away).toBeDefined();
    expect(ogre.turn.reaction).toBe(true);
    expect(texts(s).some((t) => t.includes("opportunity attack"))).toBe(false);
  });

  // If this fails: Rakish Audacity adds the wrong amount to initiative or Sneak Attacks with another creature next to the rogue.
  it("Swashbuckler: Charisma to initiative, and no lone Sneak Attack with a second creature adjacent", () => {
    const r = hero("Rogue", "Swashbuckler", 3, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre", "Goblin"], "rakish", { party: [{ x: 4, y: 4 }], foes: [{ x: 5, y: 4 }, { x: 3, y: 4 }] });
    const me = pc(s);
    // Same seed, same d20: the swashbuckler's initiative is a plain rogue's plus its Charisma modifier (+3).
    const plain = arena([hero("Rogue", "Thief", 3, ["Rapier"], DEX)], ["Ogre", "Goblin"], "rakish", { party: [{ x: 4, y: 4 }], foes: [{ x: 5, y: 4 }, { x: 3, y: 4 }] });
    expect(me.initiative).toBe(pc(plain.s).initiative + 3);
    const ogre = s.combatants.find((c) => c.name === "Ogre") as Combatant;
    giveTurn(s, me.id); quiet(...s.combatants.filter((c) => c.side === "foes"));
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(s.log.flatMap((l) => l.rolls ?? []).filter((x) => x.label === "Sneak Attack")).toHaveLength(0);
  });

  // If this fails: Panache (SCAG p.136) no longer taunts a hostile creature that shares a language, or the taunt does not bind it.
  it("Swashbuckler: Panache gives the taunted creature disadvantage against others and ends when an ally attacks it", () => {
    const r = hero("Rogue", "Swashbuckler", 9, ["Rapier"], DEX);
    const ally = hero("Fighter", "Champion", 5, ["Longsword"]); ally.id = "ally"; ally.name = "Ally";
    const { ctx, s } = arena([r, ally], ["Orc"], "panache", { party: [{ x: 4, y: 4 }, { x: 6, y: 4 }], foes: [{ x: 5, y: 4 }] });
    const me = s.combatants.find((c) => c.name === "Hero") as Combatant;
    const fighter = s.combatants.find((c) => c.name === "Ally") as Combatant;
    const orc = foe(s);
    expect(data.monsters.require("Orc").languages).toEqual(expect.arrayContaining(["Common"]));
    giveTurn(s, me.id);
    // Persuasion d20 20 against the orc's Insight d20 1.
    ctx.rng = scripted([20, 1], 1);
    useFeature(ctx, s, me, "sub-panache", { targetId: orc.id });
    expect(orc.effects.some((e) => e.startsWith(`panache@${me.id}:`))).toBe(true);
    giveTurn(s, orc.id); quiet(me, fighter);
    ctx.rng = scripted([18, 4], 1);
    attackAction(ctx, s, orc, fighter.id, orc.attacks.find((a) => a.kind === "attack")?.name as string);
    expect(texts(s).some((t) => t.startsWith("Orc attacks Ally") && t.includes("(dis)") && t.includes("taunted by Hero"))).toBe(true);
    giveTurn(s, fighter.id);
    ctx.rng = scripted([10], 1);
    attackAction(ctx, s, fighter, orc.id, "Longsword");
    expect(orc.effects.some((e) => e.startsWith("panache@"))).toBe(false);
  });

  // If this fails: the stat-block language reading for Panache changed (MM p.9).
  it("Swashbuckler: Panache reads monster language lines", () => {
    const mine = ["Common", "Elvish", "Thieves' Cant"];
    expect(sharesLanguage(mine, ["Common", "Goblin"])).toBe(true);
    expect(sharesLanguage(mine, ["understands Common but can't speak"])).toBe(true);
    expect(sharesLanguage(mine, ["Undercommon"])).toBe(false);
    expect(sharesLanguage(mine, ["telepathy 60 ft. (works only with creatures that understand Abyssal)"])).toBe(false);
    expect(sharesLanguage(mine, ["the languages it knew in life"])).toBe(false);
    expect(sharesLanguage(mine, ["Common plus the main language of its master"])).toBe(true);
    expect(sharesLanguage(mine, ["any one language (usually Common)"])).toBe(true);
    expect(sharesLanguage(mine, ["thieves' cant"])).toBe(true);
    expect(sharesLanguage(["Dwarvish"], ["Common", "Goblin"])).toBe(false);
  });

  // If this fails: Master Duelist (SCAG p.136) no longer rerolls a miss with advantage once per short rest.
  it("Swashbuckler: Master Duelist rerolls a missed attack with advantage, once", () => {
    const r = hero("Rogue", "Swashbuckler", 17, ["Rapier"], DEX);
    expect(featurePools(data, r)["Master Duelist"]).toEqual({ max: 1, per: "short" });
    const { ctx, s } = arena([r], ["Ogre"], "duelist");
    const me = pc(s), ogre = foe(s);
    giveTurn(s, me.id); quiet(ogre);
    // A natural 1 misses; the reroll with advantage keeps 14 (+10 = 24 vs AC 11) and hits.
    ctx.rng = scripted([1, 6, 14], 1);
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(texts(s).some((t) => t.includes("Master Duelist"))).toBe(true);
    expect(texts(s).some((t) => t.startsWith("Hero attacks Ogre") && t.includes("(adv)") && t.includes("hit"))).toBe(true);
    expect(ogre.hp).toBeLessThan(59);
    expect(me.uses["feat:Master Duelist"]).toBe(0);
  });

  // If this fails: Elegant Maneuver (SCAG p.136) no longer gives advantage on the next Athletics or Acrobatics check this turn.
  it("Swashbuckler: Elegant Maneuver gives advantage on breaking a grapple", async () => {
    const { escapeGrapple } = await import("../src/engine/classCombat.js");
    const r = hero("Rogue", "Swashbuckler", 13, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "elegant");
    const me = pc(s), ogre = foe(s);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-elegant-maneuver");
    expect(me.flags).toContain("turn:elegant");
    me.conditions.push({ name: "grappled", sourceId: ogre.id });
    ctx.rng = scripted([2, 19, 5], 1);
    escapeGrapple(ctx, s, me);
    // With advantage the rogue's d20s 2 and 19 keep 19; the ogre's check then rolls 5 (without it, the rogue would keep 2).
    const check = s.log.flatMap((l) => l.rolls ?? []).find((x) => x.kind === "check" && x.label.startsWith("Hero "));
    expect(check?.kept).toEqual([19]);
    expect(me.flags).not.toContain("turn:elegant");
  });

  // ------------------------------------------------------------------ Phantom
  // If this fails: Wails from the Grave / Death's Friend (TCE p.63) changed: half the Sneak Attack dice, rounded up, to a second foe.
  it("Phantom: Wails from the Grave hits a second foe, and the first too with Death's Friend", () => {
    const r = hero("Rogue", "Phantom", 17, ["Rapier"], DEX);
    expect(featurePools(data, r)["Wails from the Grave"]).toEqual({ max: 6, per: "long" });
    const { ctx, s } = arena([r], ["Ogre", "Ogre"], "phantom", { party: [{ x: 4, y: 4 }], foes: [{ x: 5, y: 4 }, { x: 5, y: 6 }] });
    const me = pc(s);
    const [o1, o2] = s.combatants.filter((c) => c.side === "foes") as [Combatant, Combatant];
    giveTurn(s, me.id); quiet(o1, o2);
    // Advantage from hiding turns on Sneak Attack.
    me.hiddenStealth = 30;
    // d20s 15/15 hit; rapier 1d8+4 = 5; Sneak Attack 9d6 all 1s = 9; Wails 5d6 = 2 each = 10, to the second ogre and the first.
    ctx.rng = scripted([15, 15, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 2], 1);
    attackAction(ctx, s, me, o1.id, "Rapier");
    expect(o2.hp).toBe(59 - 10);
    expect(o1.hp).toBe(59 - 5 - 9 - 10);
    expect(me.uses["feat:Wails from the Grave"]).toBe(5);
  });

  // If this fails: Ghost Walk (TCE p.63) no longer gives disadvantage on attack rolls against the phantom.
  it("Phantom: Ghost Walk gives attackers disadvantage", () => {
    const r = hero("Rogue", "Phantom", 13, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "ghost");
    const me = pc(s), ogre = foe(s);
    giveTurn(s, me.id);
    useFeature(ctx, s, me, "sub-ghost-walk");
    expect(me.uses["feat:Ghost Walk"]).toBe(0);
    giveTurn(s, ogre.id); me.turn.reaction = false;
    ctx.rng = scripted([15, 3], 1);
    attackAction(ctx, s, ogre, me.id, ogre.attacks.find((a) => a.kind === "attack")?.name as string);
    expect(texts(s).some((t) => t.startsWith("Ogre attacks Hero") && t.includes("(dis)") && t.includes("Ghost Walk"))).toBe(true);
  });

  // ------------------------------------------------------------------ Soulknife
  // If this fails: Psychic Blades (TCE p.64) changed: 1d6 + Dex psychic, finesse, thrown 60 ft, then a 1d4 + Dex bonus blade.
  it("Soulknife: attacks with a psychic blade, then a second one as a bonus action", () => {
    const r = hero("Rogue", "Soulknife", 3, [], DEX);
    expect(featurePools(data, r)["Psionic Energy"]).toEqual({ max: 4, per: "long" });
    const { ctx, s } = arena([r], ["Ogre"], "blades");
    const me = pc(s), ogre = foe(s);
    s.turnIndex = s.order.indexOf(me.id);
    beginTurn(ctx, s); quiet(ogre);
    const blade = me.attacks.find((a) => a.name === "Psychic Blade");
    expect(blade).toMatchObject({ toHit: 4 + 2, damage: [{ dice: "1d6+4", type: "psychic" }], finesse: true, magical: true, rangeNormal: 60, rangeLong: 60 });
    expect(rowOf(ctx, s, me, "sub-second-blade")?.blocked).toBeDefined();
    // Blade d20 15 hits: 1d6+4 = 1+4; Sneak Attack (2d6) needs advantage or an ally, so none. Bonus blade: d20 15, 1d4+4 = 1+4.
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, ogre.id, "Psychic Blade");
    expect(rowOf(ctx, s, me, "sub-second-blade")?.blocked).toBeUndefined();
    ctx.rng = scripted([15], 1);
    useFeature(ctx, s, me, "sub-second-blade", { targetId: ogre.id });
    expect(ogre.hp).toBe(59 - 5 - 5);
    // The blade is gone outside the soulknife's own turn (no opportunity attacks with it).
    endTurn(ctx, s);
    expect(me.attacks.some((a) => a.name.startsWith("Psychic Blade"))).toBe(false);
  });

  // If this fails: the second blade no longer needs the other hand free (TCE p.64).
  it("Soulknife: no second blade with a weapon in the other hand", () => {
    const r = hero("Rogue", "Soulknife", 3, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "blades2");
    const me = pc(s), ogre = foe(s);
    s.turnIndex = s.order.indexOf(me.id);
    beginTurn(ctx, s); quiet(ogre);
    ctx.rng = scripted([15], 1);
    attackAction(ctx, s, me, ogre.id, "Psychic Blade");
    expect(rowOf(ctx, s, me, "sub-second-blade")?.blocked).toBe("needs both hands free");
  });

  // If this fails: Homing Strikes (TCE p.65) stopped adding a Psionic Energy die to a missed blade attack, spent only on a hit.
  it("Soulknife: Homing Strikes turns a miss into a hit and spends the die", () => {
    const r = hero("Rogue", "Soulknife", 9, [], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "homing");
    const me = pc(s), ogre = foe(s);
    s.turnIndex = s.order.indexOf(me.id);
    beginTurn(ctx, s); quiet(ogre);
    const before = me.uses["feat:Psionic Energy"] as number;
    expect(before).toBe(8);
    // d20 3 + 8 = 11 vs AC 11 hits; make it 2 + 8 = 10, a miss; the d8 rolls 1 (11, a hit).
    ctx.rng = scripted([2, 1], 1);
    attackAction(ctx, s, me, ogre.id, "Psychic Blade");
    expect(texts(s).some((t) => t.includes("Homing Strikes"))).toBe(true);
    expect(me.uses["feat:Psionic Energy"]).toBe(before - 1);
    expect(ogre.hp).toBeLessThan(59);
  });

  // If this fails: Rend Mind's DC (8 + proficiency + Dex, TCE p.65) or its stun changed; or Psychic Veil no longer ends on damage.
  it("Soulknife: Rend Mind stuns on a failed DC 18 save, and the Psychic Veil drops after dealing damage", () => {
    const r = hero("Rogue", "Soulknife", 17, [], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "rend");
    const me = pc(s), ogre = foe(s);
    s.turnIndex = s.order.indexOf(me.id);
    beginTurn(ctx, s); quiet(ogre);
    useFeature(ctx, s, me, "sub-psychic-veil");
    expect(me.conditions.some((c) => c.name === "invisible")).toBe(true);
    me.turn.action = true;
    // Invisible: advantage (15, 15) hits; blade 1d6+4 = 5; Sneak Attack 9d6 = 9; Rend Mind WIS save d20 10 - 2 = 8 vs DC 8 + 6 + 4 = 18.
    ctx.rng = scripted([15, 15, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 10], 1);
    attackAction(ctx, s, me, ogre.id, "Psychic Blade");
    expect(me.conditions.some((c) => c.name === "invisible")).toBe(false);
    const stun = ogre.conditions.find((c) => c.name === "stunned");
    expect(stun?.saveEnd).toEqual({ ability: "wis", dc: 18 });
    expect(me.uses["feat:Rend Mind"]).toBe(0);
  });

  // If this fails: Psychic Teleportation (TCE p.65) no longer spends a die and moves up to 10 ft times the roll.
  it("Soulknife: Psychic Teleportation moves up to 10 ft times the die", () => {
    const r = hero("Rogue", "Soulknife", 9, [], DEX);
    const { ctx, s } = arena([r], ["Ogre"], "tele");
    const me = pc(s);
    s.turnIndex = s.order.indexOf(me.id);
    beginTurn(ctx, s);
    me.pos = { x: 10, y: 3 };
    // The d8 rolls 2: 20 ft. Asked 40 ft away along the row, it lands 20 ft away, the space in range nearest to the ask.
    ctx.rng = scripted([2], 1);
    useFeature(ctx, s, me, "sub-psychic-teleport", { point: { x: 2, y: 3 } });
    expect(me.pos).toEqual({ x: 6, y: 3 });
    expect(me.uses["feat:Psionic Energy"]).toBe(7);
  });

  // ------------------------------------------------------------------ Arcane Trickster
  // If this fails: Versatile Trickster (PHB p.98) stopped giving advantage against a creature next to the Mage Hand.
  it("Arcane Trickster: Versatile Trickster gives advantage against a foe next to the Mage Hand", () => {
    const r = hero("Rogue", "Arcane Trickster", 13, ["Rapier"], DEX);
    r.knownSpells = [...new Set([...r.knownSpells, "Mage Hand"])];
    const { ctx, s } = arena([r], ["Ogre"], "vt");
    const me = pc(s), ogre = foe(s);
    if (!me.spells.includes("Mage Hand")) me.spells.push("Mage Hand");
    giveTurn(s, me.id); quiet(ogre);
    castSpell(ctx, s, me, { spell: "Mage Hand", point: { x: 4, y: 4 } });
    expect(me.effects.some((e) => e.startsWith("mage-hand:"))).toBe(true);
    useFeature(ctx, s, me, "sub-versatile-trickster", { targetId: ogre.id });
    ctx.rng = scripted([2, 16], 1);
    me.turn.action = true;
    attackAction(ctx, s, me, ogre.id, "Rapier");
    expect(texts(s).some((t) => t.startsWith("Hero attacks Ogre") && t.includes("(adv)") && t.includes("Versatile Trickster"))).toBe(true);
  });

  // If this fails: Spell Thief (PHB p.98) no longer negates a hostile save spell and steals it on the caster's failed save.
  it("Arcane Trickster: Spell Thief negates and steals a spell", () => {
    const r = hero("Rogue", "Arcane Trickster", 17, ["Rapier"], DEX);
    const { ctx, s } = arena([r], ["Mage"], "thief", { party: [{ x: 4, y: 3 }], foes: [{ x: 13, y: 3 }] });
    const me = pc(s), mage = foe(s);
    const lower = (c: Combatant): string[] => c.spells.map((n) => n.toLowerCase());
    expect(lower(mage)).toContain("fireball");
    giveTurn(s, mage.id); me.turn.reaction = true;
    const hp = me.hp;
    // Every die rolls 1: the mage's INT save is 1 + 6 = 7 against the rogue's DC 8 + 6 + 1 = 15, so the fireball does nothing to the
    // rogue (not even half), the rogue learns Fireball (3rd level: within what a 17th-level arcane trickster casts) and the mage loses it.
    ctx.rng = scripted([], 1);
    castSpell(ctx, s, mage, { spell: "Fireball", point: { ...me.pos } });
    expect(texts(s).some((t) => t.includes("Spell Thief"))).toBe(true);
    expect(lower(me)).toContain("fireball");
    expect(lower(mage)).not.toContain("fireball");
    expect(me.uses["feat:Spell Thief"]).toBe(0);
    expect(me.hp).toBe(hp);
  });

  // ------------------------------------------------------------------ companions
  // If this fails: a 17th-level rogue companion of some archetype throws in a whole AI-played fight, or stopped using its features.
  it("companions of every archetype fight a whole battle using their features", () => {
    const uses: Record<string, string | undefined> = {
      "Arcane Trickster": undefined, Assassin: undefined, Thief: "Thief's Reflexes", Inquisitive: "Insightful Fighting", Mastermind: "Master of Tactics",
      Scout: "Sudden Strike", Swashbuckler: "Master Duelist", Phantom: "Wails from the Grave", Soulknife: "Rend Mind",
    };
    for (const [sub, marker] of Object.entries(uses)) {
      const r = hero("Rogue", sub, 17, sub === "Soulknife" ? [] : ["Rapier"], DEX); r.companion = true;
      if (sub === "Arcane Trickster") autoSpells(data, createRng("at"), r);
      const f = hero("Fighter", "Champion", 17, ["Longsword"]); f.id = "ally"; f.name = "Ally"; f.companion = true;
      const ctx = { data, rng: createRng(`ai-${sub}`) };
      const env = generateArena(createRng("env"), { theme: "open", height: 14 });
      const s = startCombat(ctx, [r, f], ["Ogre", "Orc", "Hobgoblin"].map((m) => data.monsters.require(m)), { env });
      for (let i = 0; i < 60 && !s.over && s.round <= 8; i++) { playAiTurn(ctx, s); if (s.over) break; endTurn(ctx, s); }
      expect(s.over, sub).toBe("victory");
      if (marker) expect(texts(s).some((t) => t.includes(marker)), `${sub} uses ${marker}`).toBe(true);
    }
  });
});
