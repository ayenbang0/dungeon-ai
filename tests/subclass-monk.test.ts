import { describe, expect, it } from "vitest";
import { type Combatant, type CombatState, applyDamage, attackAction, byId, currentActor, endTurn, resolveAttack, startCombat, syncBack } from "../src/engine/combat.js";
import { playAiTurn, playLegendaryActions } from "../src/engine/ai.js";
import { createRng } from "../src/engine/rng.js";
import { featureRows, useFeature } from "../src/engine/features.js";
import type { Rng } from "../src/engine/rng.js";
import type { Character } from "../src/engine/character.js";
import { arena, data, giveTurn, hero } from "./subclass-helpers.js";

const MONK = { str: 10, dex: 16, con: 14, int: 10, wis: 16, cha: 8 };

/** Dice that always land on `v` (clamped to the die), so every number in a test is exact. */
function fixed(v: number): Rng {
  return { next: () => 0.5, int: (min, max) => Math.min(max, Math.max(min, v)), pick: (xs) => xs[0] as never, state: 0 };
}

/** A monk of `way` at `level` against `foes`, with dice fixed at `die`. The monk is "p1"; foes are "f1", "f2"... */
function fight(way: string, level: number, foes: string[], die = 10, gear: string[] = [], abilities = MONK, edit?: (ch: Character) => void): { ctx: ReturnType<typeof arena>["ctx"]; s: CombatState; m: Combatant; f: Combatant[] } {
  const ch = hero("Monk", way, level, gear, abilities);
  edit?.(ch);
  const { ctx, s } = arena([ch], foes, "monk");
  ctx.rng = fixed(die);
  const m = s.combatants.find((c) => c.side === "party") as Combatant;
  const f = s.combatants.filter((c) => c.side === "foes");
  giveTurn(s, m.id);
  return { ctx, s, m, f };
}
const row = (ctx: Parameters<typeof featureRows>[0], s: CombatState, c: Combatant, id: string) => featureRows(ctx, s, c).find((r) => r.id === id);
const ki = (c: Combatant): number => c.uses["feat:Ki"] ?? 0;

describe("Way of the Open Hand", () => {
  // If this fails: Open Hand Technique (PHB p.79) no longer knocks a creature hit by Flurry of Blows prone on a failed Dex save.
  it("knocks a flurry target prone on a failed Dexterity save, and can deny its reactions", () => {
    const { ctx, s, m, f } = fight("Way of the Open Hand", 3, ["Ogre"]);
    const ogre = f[0] as Combatant;
    ogre.saves.dex = 0; // 10 + 0 < DC 13 (8 + 2 + Wis 3)
    attackAction(ctx, s, m, ogre.id, "Unarmed Strike");
    expect(ogre.conditions.some((c) => c.name === "prone")).toBe(false);
    useFeature(ctx, s, m, "flurry", { targetId: ogre.id });
    expect(ogre.conditions.some((c) => c.name === "prone" && c.sourceId === m.id)).toBe(true);
    expect(m.flags).not.toContain("flurry");
    // Switch to "no reactions": the ogre can't react until the end of the monk's next turn.
    useFeature(ctx, s, m, "sub-open-hand"); // prone -> push
    useFeature(ctx, s, m, "sub-open-hand"); // push -> no reactions
    giveTurn(s, m.id);
    attackAction(ctx, s, m, ogre.id, "Unarmed Strike");
    useFeature(ctx, s, m, "flurry", { targetId: ogre.id });
    expect(ogre.turn.reaction).toBe(false);
  });

  // If this fails: Wholeness of Body (PHB p.79) no longer heals three times the monk level once per long rest.
  it("heals three times the monk level with Wholeness of Body, once", () => {
    const { ctx, s, m } = fight("Way of the Open Hand", 6, ["Ogre"]);
    m.hp = 10;
    useFeature(ctx, s, m, "sub-wholeness");
    expect(m.hp).toBe(28);
    giveTurn(s, m.id);
    expect(row(ctx, s, m, "sub-wholeness")?.blocked).toBeDefined();
  });

  // If this fails: Quivering Palm (PHB p.80) no longer costs 3 ki on an unarmed hit and drops the creature to 0 HP on a failed Con save.
  it("sets Quivering Palm for 3 ki and ends it to slay on a failed save, 10d10 on a success", () => {
    const { ctx, s, m, f } = fight("Way of the Open Hand", 17, ["Orc", "Orc"]);
    const [a, b] = f as [Combatant, Combatant];
    a.saves.con = -10; b.saves.con = 10; a.ac = 5; b.ac = 5;
    a.hp = a.maxHp = 200; b.hp = b.maxHp = 200; b.pos = { x: 3, y: 3 };
    const k = ki(m);
    useFeature(ctx, s, m, "sub-quivering-palm");
    attackAction(ctx, s, m, a.id, "Unarmed Strike");
    expect(ki(m)).toBe(k - 3);
    expect(a.effects).toContain(`quivering@${m.id}`);
    giveTurn(s, m.id);
    useFeature(ctx, s, m, "sub-quivering-end", { targetId: a.id });
    expect(a.dead).toBe(true);
    giveTurn(s, m.id);
    useFeature(ctx, s, m, "sub-quivering-palm");
    attackAction(ctx, s, m, b.id, "Unarmed Strike");
    const hp = b.hp;
    giveTurn(s, m.id);
    useFeature(ctx, s, m, "sub-quivering-end", { targetId: b.id });
    expect(hp - b.hp).toBe(100);
  });
});

describe("Way of the Long Death", () => {
  // If this fails: Touch of Death (SCAG p.130) no longer gives Wis mod + monk level temporary HP for a kill within 5 ft.
  it("gains temporary hit points from a kill within 5 feet", () => {
    const { ctx, s, m, f } = fight("Way of the Long Death", 3, ["Goblin"]);
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    expect(f[0]?.dead).toBe(true);
    expect(m.temp).toBe(3 + 3);
  });

  // If this fails: Mastery of Death (SCAG p.131) no longer spends 1 ki to stay at 1 HP.
  it("stays up at 1 hit point for 1 ki", () => {
    const { ctx, s, m } = fight("Way of the Long Death", 11, ["Ogre"]);
    const k = ki(m);
    applyDamage(ctx, s, m, m.hp + 5, "bludgeoning");
    expect(m.hp).toBe(1);
    expect(ki(m)).toBe(k - 1);
  });

  // If this fails: Hour of Reaping (SCAG p.130) or Touch of the Long Death (SCAG p.131) changed.
  it("frightens with Hour of Reaping until the end of the monk's next turn, and deals 2d10 per ki with the long touch", () => {
    const { ctx, s, m, f } = fight("Way of the Long Death", 17, ["Ogre"]);
    const ogre = f[0] as Combatant;
    ogre.saves.wis = -5; ogre.saves.con = -5;
    useFeature(ctx, s, m, "sub-reaping");
    expect(ogre.conditions.some((c) => c.name === "frightened" && c.sourceId === m.id)).toBe(true);
    endTurn(ctx, s); // this turn's end does not count
    expect(ogre.conditions.some((c) => c.name === "frightened")).toBe(true);
    giveTurn(s, m.id);
    const hp = ogre.hp;
    useFeature(ctx, s, m, "sub-long-touch-2", { targetId: ogre.id });
    expect(hp - ogre.hp).toBe(40);
    s.turnIndex = s.order.indexOf(m.id);
    endTurn(ctx, s);
    expect(byId(s, ogre.id).conditions.some((c) => c.name === "frightened")).toBe(false);
  });
});

/** The log lines since `from`. */
const logSince = (s: CombatState, from: number): string[] => s.log.slice(from).map((l) => l.text);
/** Puts out the arena's torches and leaves dim light everywhere. */
function shade(s: CombatState): void { s.env.lights = []; s.env.ambient = "dim"; s.env.revision += 1; }
const has = (c: Combatant, n: string): boolean => c.conditions.some((x) => x.name === n);

describe("Way of Shadow", () => {
  // If this fails: Shadow Arts (PHB p.80) no longer casts darkness for 2 ki with the ki save DC.
  it("casts darkness with 2 ki", () => {
    const { ctx, s, m } = fight("Way of Shadow", 3, ["Orc"]);
    const k = ki(m);
    useFeature(ctx, s, m, "sub-shadow-darkness", { point: { x: 8, y: 3 } });
    expect(ki(m)).toBe(k - 2);
    expect(m.concentration?.spell).toBe("Darkness");
    expect(s.env.lights.some((l) => l.magicalDarkness)).toBe(true);
    expect(m.slots.every((n) => n === 0)).toBe(true);
    expect(m.turn.action).toBe(false);
  });

  // If this fails: Shadow Step (PHB p.80) no longer teleports from shadow to shadow with advantage on the next melee attack.
  it("steps through dim light and attacks with advantage, only in shadow", () => {
    const { ctx, s, m, f } = fight("Way of Shadow", 6, ["Orc"]);
    expect(row(ctx, s, m, "sub-shadow-step")?.blocked).toBe("you must be in dim light or darkness");
    shade(s);
    useFeature(ctx, s, m, "sub-shadow-step", { point: { x: 6, y: 3 } });
    expect(m.pos).toEqual({ x: 6, y: 3 });
    expect(m.turn.bonus).toBe(false);
    const n = s.log.length;
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    expect(logSince(s, n).some((t) => t.includes("(adv)") && t.includes("Shadow Step"))).toBe(true);
    expect(m.flags).not.toContain("turn:shadow-step");
  });

  // If this fails: Cloak of Shadows (PHB p.81) no longer makes the monk invisible until it attacks.
  it("turns invisible in dim light until the monk attacks", () => {
    const { ctx, s, m, f } = fight("Way of Shadow", 11, ["Orc"]);
    shade(s);
    useFeature(ctx, s, m, "sub-cloak");
    expect(has(m, "invisible")).toBe(true);
    giveTurn(s, m.id);
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    expect(has(m, "invisible")).toBe(false);
  });

  // If this fails: Opportunist (PHB p.81) no longer lets the monk react with a melee attack when someone else hits a creature next to it.
  it("attacks with its reaction when an ally hits a foe within 5 feet", () => {
    const fighter = hero("Fighter", undefined, 5, ["Longsword"]);
    fighter.id = "pc2";
    const { ctx, s } = arena([hero("Monk", "Way of Shadow", 17, [], MONK), fighter], ["Orc"], "monk");
    ctx.rng = fixed(10);
    const [m, ally] = s.combatants.filter((c) => c.side === "party") as [Combatant, Combatant];
    const orc = s.combatants.find((c) => c.side === "foes") as Combatant;
    orc.hp = orc.maxHp = 300; orc.ac = 5;
    ally.pos = { x: 6, y: 3 }; ally.name = "Ally";
    giveTurn(s, ally.id);
    const n = s.log.length;
    resolveAttack(ctx, s, ally, orc, ally.attacks.find((a) => a.name === "Longsword") as never);
    expect(m.turn.reaction).toBe(false);
    expect(logSince(s, n).filter((t) => t.startsWith("Hero attacks Orc")).length).toBe(1);
  });
});

describe("Way of Mercy", () => {
  // If this fails: Hand of Healing (TCoE p.50) or Physician's Touch changed: 1 ki, Martial Arts die + Wis, and one condition ends.
  it("heals a Martial Arts die plus Wisdom and ends poison for 1 ki", () => {
    const { ctx, s, m } = fight("Way of Mercy", 6, ["Orc"]);
    m.hp = 10; m.conditions.push({ name: "poisoned" });
    const k = ki(m);
    useFeature(ctx, s, m, "sub-hand-healing", { targetId: m.id });
    expect(m.hp).toBe(10 + 6 + 3);
    expect(has(m, "poisoned")).toBe(false);
    expect(ki(m)).toBe(k - 1);
  });

  // If this fails: Hand of Harm (TCoE p.50) no longer adds a Martial Arts die + Wis necrotic once per turn for 1 ki, poisoning at 6th.
  it("adds necrotic damage and poison to one unarmed hit a turn", () => {
    const { ctx, s, m, f } = fight("Way of Mercy", 6, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.ac = 5;
    useFeature(ctx, s, m, "sub-hand-harm");
    const k = ki(m);
    attackAction(ctx, s, m, orc.id, "Multiattack");
    // Two unarmed hits of 1d6+3 = 9 each, and one Hand of Harm of 1d6+3 = 9.
    expect(300 - orc.hp).toBe(27);
    expect(ki(m)).toBe(k - 1);
    expect(orc.conditions.some((c) => c.name === "poisoned" && c.sourceId === `${m.id}:harm`)).toBe(true);
  });

  // If this fails: Flurry of Healing and Harm (TCoE p.50) no longer turns both flurry strikes into free healing.
  it("heals twice in a flurry at 11th level for 1 ki", () => {
    const { ctx, s, m, f } = fight("Way of Mercy", 11, ["Orc"]);
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    m.hp = 10;
    const k = ki(m);
    useFeature(ctx, s, m, "sub-mercy-flurry-2", { targetId: m.id });
    expect(m.hp).toBe(10 + 2 * (8 + 3));
    expect(ki(m)).toBe(k - 1);
  });

  // If this fails: Hand of Ultimate Mercy (TCoE p.50) no longer revives a dead ally with 4d10 + Wis HP for 5 ki.
  it("brings a fallen ally back to life", () => {
    const fighter = hero("Fighter", undefined, 17, []);
    fighter.id = "pc2";
    const { ctx, s } = arena([hero("Monk", "Way of Mercy", 17, [], MONK), fighter], ["Orc"], "monk");
    ctx.rng = fixed(10);
    const [m, ally] = s.combatants.filter((c) => c.side === "party") as [Combatant, Combatant];
    ally.dead = true; ally.hp = 0; ally.pos = { x: 4, y: 4 };
    giveTurn(s, m.id);
    const k = ki(m);
    useFeature(ctx, s, m, "sub-ultimate-mercy", { targetId: ally.id });
    expect(ally.dead).toBe(false);
    expect(ally.hp).toBe(43);
    expect(ki(m)).toBe(k - 5);
    giveTurn(s, m.id);
    expect(row(ctx, s, m, "sub-ultimate-mercy")?.blocked).toBeDefined();
  });
});

describe("Way of the Drunken Master", () => {
  // If this fails: Drunken Technique (XGtE p.33) or Intoxicated Frenzy (XGtE p.34) changed.
  it("disengages and strikes up to five different creatures with Flurry of Blows", () => {
    const { ctx, s, m, f } = fight("Way of the Drunken Master", 17, ["Goblin", "Goblin", "Goblin", "Goblin", "Goblin", "Goblin"]);
    const cells = [{ x: 3, y: 2 }, { x: 4, y: 2 }, { x: 5, y: 2 }, { x: 3, y: 4 }, { x: 4, y: 4 }, { x: 5, y: 4 }];
    f.forEach((g, i) => { g.pos = cells[i] as never; g.hp = g.maxHp = 100; g.ac = 5; });
    const [first] = f as [Combatant];
    attackAction(ctx, s, m, first.id, "Multiattack");
    const move = m.turn.movement;
    const n = s.log.length;
    useFeature(ctx, s, m, "flurry", { targetId: first.id });
    const hits = logSince(s, n).filter((t) => t.startsWith("Hero attacks Goblin"));
    expect(hits.length).toBe(5);
    expect(m.turn.disengaged).toBe(true);
    expect(m.turn.movement).toBe(move + 10);
  });

  // If this fails: Redirect Attack (XGtE p.34) no longer turns a melee miss into a hit on another creature for 1 ki and the reaction.
  it("redirects a missed melee attack into another foe", () => {
    const { ctx, s, m, f } = fight("Way of the Drunken Master", 6, ["Orc", "Orc"]);
    const [a, b] = f as [Combatant, Combatant];
    b.pos = { x: 4, y: 4 }; b.hp = b.maxHp = 100;
    useFeature(ctx, s, m, "sub-redirect");
    m.ac = 40;
    const k = ki(m);
    giveTurn(s, a.id);
    const axe = a.attacks.find((o) => o.kind === "attack" && o.melee) as never;
    resolveAttack(ctx, s, a, m, axe);
    expect(ki(m)).toBe(k - 1);
    expect(m.turn.reaction).toBe(false);
    expect(b.hp).toBeLessThan(100);
  });

  // If this fails: Leap to Your Feet or Drunkard's Luck (XGtE p.34) changed.
  it("stands for 5 feet of movement and pays 2 ki to cancel disadvantage", () => {
    const { ctx, s, m, f } = fight("Way of the Drunken Master", 11, ["Orc"]);
    m.conditions.push({ name: "prone" });
    useFeature(ctx, s, m, "sub-drunk-luck");
    const k = ki(m);
    const n = s.log.length;
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    expect(ki(m)).toBe(k - 2);
    expect(logSince(s, n).some((t) => t.includes("Drunkard's Luck") && !t.includes("(dis)"))).toBe(true);
    const move = m.turn.movement;
    useFeature(ctx, s, m, "sub-leap");
    expect(has(m, "prone")).toBe(false);
    expect(m.turn.movement).toBe(move - 5);
  });
});

describe("Way of the Kensei", () => {
  // If this fails: kensei weapons (XGtE p.34) stopped being proficient monk weapons, or Agile Parry stopped adding +2 AC.
  it("makes a held longsword a proficient monk weapon and parries after an unarmed strike", () => {
    const { ctx, s, m, f } = fight("Way of the Kensei", 3, ["Orc"], 10, ["Longsword"]);
    const sword = m.attacks.find((a) => a.name === "Longsword") as Combatant["attacks"][number];
    expect(sword.toHit).toBe(3 + 2);
    expect(sword.damage[0]?.dice).toBe("1d10+3");
    expect(sword.monk).toBe(true);
    const ac = m.ac;
    attackAction(ctx, s, m, (f[0] as Combatant).id, "Unarmed Strike");
    expect(m.ac).toBe(ac + 2);
    useFeature(ctx, s, m, "martial-arts", { targetId: (f[0] as Combatant).id });
    expect(m.ac).toBe(ac + 2);
  });

  // If this fails: Deft Strike (XGtE p.35) no longer adds the Martial Arts die once per turn for 1 ki, or Sharpen the Blade changed.
  it("adds a Martial Arts die with Deft Strike once a turn and sharpens the blade", () => {
    const { ctx, s, m, f } = fight("Way of the Kensei", 11, ["Orc"], 10, ["Longsword"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.ac = 5;
    useFeature(ctx, s, m, "sub-deft-strike");
    const sword = m.attacks.find((a) => a.name === "Longsword") as Combatant["attacks"][number];
    useFeature(ctx, s, m, "sub-sharpen-2");
    expect(sword.toHit).toBe(3 + 4 + 2);
    expect(sword.damage[0]?.dice).toBe("1d10+5");
    const k = ki(m);
    attackAction(ctx, s, m, orc.id, "Multiattack");
    // Two hits of 1d10+5 = 15, and one Deft Strike of 1d8 = 8.
    expect(300 - orc.hp).toBe(38);
    expect(ki(m)).toBe(k - 1);
  });

  // If this fails: Unerring Accuracy (XGtE p.35) no longer rerolls one missed monk-weapon attack on each of the monk's turns.
  it("rerolls one missed attack a turn", () => {
    const { ctx, s, m, f } = fight("Way of the Kensei", 17, ["Orc"], 10, ["Longsword"]);
    const orc = f[0] as Combatant;
    orc.ac = 40;
    const n = s.log.length;
    attackAction(ctx, s, m, orc.id, "Multiattack");
    const lines = logSince(s, n);
    expect(lines.filter((t) => t.includes("Unerring Accuracy")).length).toBe(1);
    expect(lines.filter((t) => t.startsWith("Hero attacks Orc")).length).toBe(3);
  });
});

describe("Way of the Sun Soul", () => {
  // If this fails: Radiant Sun Bolt (XGtE p.35) changed: 30 ft ranged spell attack, Dex, Martial Arts die radiant, 1-ki bonus volley.
  it("throws sun bolts and a 1-ki volley", () => {
    const { ctx, s, m, f } = fight("Way of the Sun Soul", 6, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.pos = { x: 4, y: 8 }; orc.hp = orc.maxHp = 300; orc.ac = 5;
    const bolt = m.attacks.find((a) => a.name === "Radiant Sun Bolt") as Combatant["attacks"][number];
    expect(bolt.toHit).toBe(3 + 3);
    expect(bolt.damage[0]).toEqual({ dice: "1d6+3", type: "radiant" });
    expect(m.attacks.find((a) => a.name === "Multiattack")?.plan).toEqual([{ option: "Unarmed Strike", count: 2 }]);
    attackAction(ctx, s, m, orc.id, "Radiant Sun Bolt (Extra Attack)");
    const k = ki(m);
    useFeature(ctx, s, m, "sub-sun-volley", { targetId: orc.id });
    expect(ki(m)).toBe(k - 1);
    expect(300 - orc.hp).toBe(4 * 9);
  });

  // If this fails: Searing Arc Strike (XGtE p.35) no longer casts burning hands as a bonus action, a level higher per extra ki.
  it("casts burning hands at 2nd level for 3 ki after the Attack action", () => {
    const { ctx, s, m, f } = fight("Way of the Sun Soul", 6, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.ac = 40; orc.saves.dex = -10;
    attackAction(ctx, s, m, orc.id, "Unarmed Strike");
    const k = ki(m);
    useFeature(ctx, s, m, "sub-searing-arc-3", { point: orc.pos });
    expect(ki(m)).toBe(k - 3);
    expect(m.turn.bonus).toBe(false);
    expect(300 - orc.hp).toBe(4 * 6);
  });

  // If this fails: Searing Sunburst (XGtE p.35) or Sun Shield (XGtE p.35) changed.
  it("bursts for 2d6 + 2d6 per ki and burns melee attackers with Sun Shield", () => {
    const { ctx, s, m, f } = fight("Way of the Sun Soul", 17, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.saves.con = -10;
    expect(m.light).toEqual({ kind: "lantern", lit: true });
    useFeature(ctx, s, m, "sub-sunburst-1", { point: { x: 8, y: 3 } });
    expect(300 - orc.hp).toBe(4 * 6);
    giveTurn(s, orc.id);
    m.ac = 1;
    const hp = orc.hp;
    resolveAttack(ctx, s, orc, m, orc.attacks.find((o) => o.kind === "attack" && o.melee) as never);
    expect(hp - orc.hp).toBe(5 + 3);
    expect(m.turn.reaction).toBe(false);
  });
});

describe("Way of the Astral Self", () => {
  const WISE = { str: 10, dex: 14, con: 14, int: 10, wis: 18, cha: 8 };
  // If this fails: Arms of the Astral Self (TCoE p.50) changed: 1 ki, 2 Martial Arts dice of force on a failed Dex save, Wisdom force strikes.
  it("summons the arms: a burst of force, then Wisdom force strikes with 10 ft reach on its turn", () => {
    const { ctx, s, m, f } = fight("Way of the Astral Self", 3, ["Orc"], 10, [], WISE);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.saves.dex = -10;
    const k = ki(m);
    useFeature(ctx, s, m, "sub-astral-arms");
    expect(ki(m)).toBe(k - 1);
    expect(300 - orc.hp).toBe(8);
    const u = m.attacks.find((a) => a.name === "Unarmed Strike") as Combatant["attacks"][number];
    expect(u.toHit).toBe(4 + 2);
    expect(u.damage[0]).toEqual({ dice: "1d4+4", type: "force" });
    expect(u.reach).toBe(10);
  });

  // If this fails: Body of the Astral Self (TCoE p.51) changed: Deflect Energy (1d10 + Wis, reaction), Empowered Arms.
  it("deflects energy damage with the body", () => {
    const { ctx, s, m } = fight("Way of the Astral Self", 11, ["Orc"], 10, [], WISE);
    useFeature(ctx, s, m, "sub-astral-both");
    const hp = m.hp;
    applyDamage(ctx, s, m, 20, "fire");
    expect(hp - m.hp).toBe(20 - 14);
    expect(m.turn.reaction).toBe(false);
    expect(m.senses.devilsSight).toBe(120);
  });

  // If this fails: Awakened Astral Self (TCoE p.51) no longer gives +2 AC and three astral strikes for 5 ki.
  it("awakens for 5 ki: +2 AC and three strikes in the Attack action", () => {
    const { ctx, s, m, f } = fight("Way of the Astral Self", 17, ["Orc"], 10, [], WISE);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 500; orc.ac = 5;
    const ac = m.ac, k = ki(m);
    useFeature(ctx, s, m, "sub-astral-awaken");
    expect(m.ac).toBe(ac + 2);
    expect(ki(m)).toBe(k - 5);
    const n = s.log.length;
    attackAction(ctx, s, m, orc.id, "Astral Barrage");
    expect(logSince(s, n).filter((t) => t.startsWith("Hero attacks Orc")).length).toBe(3);
  });
});

describe("Way of the Four Elements", () => {
  // If this fails: Water Whip (PHB p.81) changed: bonus action, 2 ki, Dex save or 3d10 bludgeoning and prone, half on a success.
  it("whips a foe prone for 3d10", () => {
    const { ctx, s, m, f } = fight("Way of the Four Elements", 3, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.saves.dex = -10; orc.pos = { x: 4, y: 8 };
    const k = ki(m);
    useFeature(ctx, s, m, "sub-water-whip-0", { targetId: orc.id });
    expect(ki(m)).toBe(k - 2);
    expect(m.turn.bonus).toBe(false);
    expect(300 - orc.hp).toBe(30);
    expect(has(orc, "prone")).toBe(true);
    // Switched to pull: the next lash drags the foe 25 ft closer.
    giveTurn(s, m.id);
    m.uses["feat:Ki"] = 3;
    useFeature(ctx, s, m, "sub-whip-pull");
    useFeature(ctx, s, m, "sub-water-whip-1", { targetId: orc.id });
    expect(300 - orc.hp).toBe(30 + 40);
    expect(orc.pos).toEqual({ x: 4, y: 4 });
  });

  // If this fails: Flames of the Phoenix (PHB p.81) no longer casts fireball for 4 ki, or the ki cap per spell (PHB p.81) changed.
  it("casts fireball for 4 ki at 11th level, with no higher casting until 13th", () => {
    const { ctx, s, m, f } = fight("Way of the Four Elements", 11, ["Orc"]);
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.saves.dex = -10; orc.pos = { x: 4, y: 9 };
    expect(featureRows(ctx, s, m).filter((r) => r.name.startsWith("Flames of the Phoenix")).map((r) => r.name)).toEqual(["Flames of the Phoenix (4 ki)"]);
    const k = ki(m);
    useFeature(ctx, s, m, "sub-disc-flames-of-the-phoenix-4", { point: orc.pos });
    expect(ki(m)).toBe(k - 4);
    expect(300 - orc.hp).toBe(48);
  });

  // If this fails: Fist of Unbroken Air (PHB p.81) changed: 2 ki + 1d10 per extra ki, Str save, prone on a failure.
  it("knocks a foe prone with Fist of Unbroken Air and casts chosen disciplines", () => {
    const { ctx, s, m, f } = fight("Way of the Four Elements", 6, ["Orc"], 10, [], MONK, (ch) => { (ch as Character & { disciplines?: string[] }).disciplines = ["Fangs of the Fire Snake", "Fist of Unbroken Air"]; });
    const orc = f[0] as Combatant;
    orc.hp = orc.maxHp = 300; orc.saves.str = -10; orc.ac = 5;
    useFeature(ctx, s, m, "sub-unbroken-air-1", { targetId: orc.id });
    expect(300 - orc.hp).toBe(40);
    expect(has(orc, "prone")).toBe(true);
    // Fangs of the Fire Snake: 10 ft more reach and fire for the turn.
    giveTurn(s, m.id);
    orc.pos = { x: 7, y: 3 };
    useFeature(ctx, s, m, "sub-fangs");
    const hp = orc.hp;
    attackAction(ctx, s, m, orc.id, "Unarmed Strike");
    expect(hp - orc.hp).toBe(6 + 3);
    expect(m.attacks.find((a) => a.name === "Unarmed Strike")?.damage[0]?.type).toBe("fire");
    endTurn(ctx, s);
    expect(m.attacks.find((a) => a.name === "Unarmed Strike")?.reach).toBe(5);
  });
});

describe("monk companions", () => {
  const WAYS = ["Way of Shadow", "Way of the Four Elements", "Way of the Open Hand", "Way of the Drunken Master", "Way of the Kensei", "Way of the Sun Soul", "Way of Mercy", "Way of the Astral Self", "Way of the Long Death"];
  // If this fails: a monastic tradition makes the AI or the engine throw in a real fight, or its companion never uses its features.
  it("every tradition fights as a companion at levels 3 to 17 without crashing", () => {
    const failures: string[] = [];
    for (const way of WAYS) for (const level of [3, 6, 11, 17]) {
      const party = [0, 1].map((k) => {
        const ch = hero("Monk", way, level, way === "Way of the Kensei" ? ["Shortsword"] : [], MONK);
        ch.id = `c${k}`; ch.name = `Monk ${k}`; ch.companion = true;
        return ch;
      });
      const ctx = { data, rng: createRng(`${way}-${level}`) };
      try {
        const s = startCombat(ctx, party, ["Orc", "Orc", "Ghoul", "Bandit"].map((n) => data.monsters.require(n)));
        for (let guard = 0; guard < 300 && !s.over && s.round <= 12; guard++) {
          const actor = currentActor(s);
          playAiTurn(ctx, s);
          if (s.over) break;
          playLegendaryActions(ctx, s, actor.id);
          endTurn(ctx, s);
        }
        syncBack(data, s, party);
      } catch (e) { failures.push(`${way} L${level}: ${(e as Error).stack?.split("\n").slice(0, 4).join(" ")}`); }
    }
    expect(failures).toEqual([]);
  });
});
