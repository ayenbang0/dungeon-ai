/**
 * GM improvisation tests: the AI game master adjudicates free-form actions through real engine mechanics.
 */
import { describe, expect, it } from "vitest";
import type { CompletionResult, GmProvider } from "../src/ai/index.js";
import { loadGameData } from "../src/engine/data.js";
import { slotsRemaining } from "../src/engine/character.js";
import { alive } from "../src/engine/combat.js";
import { distanceFeet } from "../src/engine/environment.js";
import { awaitingPlayer, runOtherTurn, startFloorCombat } from "../src/game/battle.js";
import { IMPROV_TOOLS, runImprovTool } from "../src/game/improv.js";
import { newGame } from "../src/game/newgame.js";
import { descend } from "../src/game/travel.js";
import { standardArrayFor } from "../src/game/party.js";
import { pc, type GameState } from "../src/game/state.js";
import { Narrator } from "../src/gm/narrator.js";

const data = loadGameData("data");

/** A level-1 Human Wizard with no companions, standing on floor 1 of the main dungeon. */
function wizard(seed: string): GameState {
  const cls = data.classes.require("Wizard");
  const g = newGame(data, {
    seed, name: "El", raceName: "Human", className: "Wizard", backgroundName: "Sage",
    abilities: standardArrayFor(cls), classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count),
    racialChoices: [], companions: 0,
  });
  g.floor.positions[0] = { ...g.floor.layout.exit };
  expect(descend(data, g)).toBeNull();
  return g;
}

/** A fresh hero cantrip and a prepared leveled spell (both guaranteed by starting loadout). */
function spellsOf(g: GameState): { cantrip: string; leveled: string } {
  const hero = pc(g);
  const cantrip = hero.knownSpells.find((n) => data.spells.find(n)?.level === 0);
  const leveled = hero.preparedSpells.find((n) => (data.spells.find(n)?.level ?? 0) >= 1);
  if (!cantrip || !leveled) throw new Error("wizard loadout lacks a cantrip and a prepared spell");
  return { cantrip, leveled };
}

/** Starts floor encounter 0 and advances to the hero's turn (null when the fight ends first). */
function fightOnHeroTurn(seed: string): GameState | null {
  const g = wizard(seed);
  startFloorCombat(data, g, 0);
  let guard = 0;
  while (!awaitingPlayer(g) && g.combat && !g.combat.over && guard++ < 50) runOtherTurn(data, g);
  if (!g.combat || g.combat.over || !awaitingPlayer(g)) return null;
  return g;
}

/** First living foe (null when the fight has none). */
function livingFoe(g: GameState) {
  const foe = g.combat?.combatants.find((c) => c.side === "foes" && alive(c));
  if (!foe) throw new Error("no living foe (test setup)");
  return foe;
}

/** Shortest name prefix of `foeName` unique among living foes, else the combatant id. */
function targetFor(g: GameState, foeName: string, foeId: string): string {
  const foes = (g.combat?.combatants ?? []).filter((c) => c.side === "foes" && alive(c));
  for (let i = 1; i <= foeName.length; i++) {
    const p = foeName.slice(0, i);
    if (foes.filter((c) => c.name.toLowerCase().startsWith(p.toLowerCase())).length === 1) return p;
  }
  return foeId;
}

/** A started fight on the hero's turn, trying a few seeds until one qualifies. */
function needFight(): GameState {
  const g = fightOnHeroTurn("improv") ?? fightOnHeroTurn("improv2") ?? fightOnHeroTurn("improv3");
  if (!g) throw new Error("no fight reached the hero's turn (test setup)");
  return g;
}

describe("improv tools", () => {
  // If this fails: the GM's tool surface drifted from the contract (names or count changed).
  it("exposes the six adjudication tools", () => {
    expect(IMPROV_TOOLS.map((t) => t.name)).toEqual(["roll_check", "cast_spell", "foe_save", "deal_damage", "apply_condition", "move_foe"]);
  });

  // If this fails: cantrips wrongly consume spell slots.
  it("cantrip cast costs no slot", () => {
    const g = wizard("cantrip");
    const { cantrip } = spellsOf(g);
    const before = slotsRemaining(data, pc(g));
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "cast_spell", arguments: { spell: cantrip } }));
    expect(res.error).toBeUndefined();
    expect(res.slotUsed).toBeNull();
    expect(slotsRemaining(data, pc(g))).toEqual(before);
  });

  // If this fails: leveled casts do not track slots, or an empty caster can still cast.
  it("leveled cast spends a slot and is refused when none is left", () => {
    const g = wizard("slots");
    const { leveled } = spellsOf(g);
    pc(g).slotsUsed = [1, 0, 0, 0, 0, 0, 0, 0, 0];
    const first = JSON.parse(runImprovTool(data, g, { id: "c1", name: "cast_spell", arguments: { spell: leveled } }));
    expect(first.error).toBeUndefined();
    expect(first.slotUsed).toBe(1);
    expect(slotsRemaining(data, pc(g))[0]).toBe(0);
    const second = JSON.parse(runImprovTool(data, g, { id: "c2", name: "cast_spell", arguments: { spell: leveled } }));
    expect(typeof second.error).toBe("string");
  });

  // If this fails: the GM can narrate spells the hero never learned.
  it("unknown spell is refused", () => {
    const g = wizard("unknown");
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "cast_spell", arguments: { spell: "Zzanzibar's Impossible Blast" } }));
    expect(typeof res.error).toBe("string");
  });

  // If this fails: checks are not seeded (replays and tests diverge) or do not animate.
  it("roll_check is deterministic for the same seed and queues a RollEvent", () => {
    const a = wizard("det-check");
    const b = wizard("det-check");
    const args = { id: "c1", name: "roll_check", arguments: { skill: "Arcana", dc: 15, reason: "recall lore" } };
    const ra = JSON.parse(runImprovTool(data, a, args));
    const rb = JSON.parse(runImprovTool(data, b, args));
    expect(ra).toEqual(rb);
    expect(ra.dc).toBe(15);
    const queued = a.rollQueue[a.rollQueue.length - 1];
    expect(queued?.kind).toBe("check");
    expect(queued?.against).toEqual({ label: "DC", value: 15 });
  });

  // If this fails: damage can be dealt outside a fight.
  it("deal_damage is refused outside combat", () => {
    const g = wizard("no-fight");
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "deal_damage", arguments: { target: "Goblin", dice: "1d6", type: "fire", reason: "test" } }));
    expect(typeof res.error).toBe("string");
  });

  // If this fails: improvised damage escapes the DMG p.249 cap.
  it("deal_damage cap refuses 20d10 for a low-level hero", () => {
    const g = needFight();
    const foe = livingFoe(g);
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "deal_damage", arguments: { target: foe.id, dice: "20d10", type: "fire", reason: "test" } }));
    expect(typeof res.error).toBe("string");
  });

  // If this fails: improvised damage never reaches the foe's hit points.
  it("deal_damage in combat on the hero's turn lowers a foe's hp", () => {
    const g = needFight();
    const foe = livingFoe(g);
    const before = foe.hp;
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "deal_damage", arguments: { target: targetFor(g, foe.name, foe.id), dice: "1d6", type: "force", reason: "hurled rubble" } }));
    expect(res.error).toBeUndefined();
    const after = g.combat?.combatants.find((c) => c.id === foe.id)?.hp;
    expect(after).toBeLessThan(before);
  });

  // If this fails: conditions cannot be imposed through free-form actions.
  it("apply_condition adds the condition to a living foe", () => {
    const g = needFight();
    const foe = livingFoe(g);
    const res = JSON.parse(runImprovTool(data, g, { id: "c1", name: "apply_condition", arguments: { target: targetFor(g, foe.name, foe.id), condition: "prone", rounds: 2, reason: "tripped" } }));
    expect(res.error).toBeUndefined();
    const afflicted = g.combat?.combatants.find((c) => c.id === foe.id);
    expect(afflicted?.conditions.some((x) => x.name === "prone")).toBe(true);
  });

  // If this fails: the GM cannot reposition an enemy, or a GM move exceeds the creature's speed.
  it("move_foe in a fight moves the foe toward the hero, never past its speed, without using its turn", () => {
    const g = needFight();
    const foe = livingFoe(g);
    const hero = g.combat?.combatants.find((c) => c.side === "party" && alive(c));
    if (!hero) throw new Error("no hero (test setup)");
    const before = { ...foe.pos };
    const movementBefore = foe.turn.movement;
    const res = JSON.parse(runImprovTool(data, g, { id: "m1", name: "move_foe", arguments: { target: targetFor(g, foe.name, foe.id), toward: "hero", reason: "charges" } }));
    expect(res.error).toBeUndefined();
    expect(distanceFeet(before, foe.pos)).toBeLessThanOrEqual(res.feet);
    expect(res.feet).toBeLessThanOrEqual(foe.speed);
    expect(distanceFeet(foe.pos, hero.pos)).toBeLessThan(distanceFeet(before, hero.pos));
    expect(foe.turn.movement).toBe(movementBefore);
  });

  // If this fails: the GM can drag an enemy through a wall or onto an occupied cell.
  it("move_foe never lands on an occupied cell", () => {
    const g = needFight();
    const foe = livingFoe(g);
    const target = targetFor(g, foe.name, foe.id);
    for (const dir of ["left", "right", "up", "down"]) runImprovTool(data, g, { id: "m2", name: "move_foe", arguments: { target, direction: dir, feet: 60 } });
    const here = (g.combat?.combatants ?? []).filter((c) => alive(c) && c.pos.x === foe.pos.x && c.pos.y === foe.pos.y);
    expect(here.map((c) => c.id)).toEqual([foe.id]);
  });

  // If this fails: bad model input crashes the tool loop instead of returning an error.
  it("move_foe rejects a missing destination and an unknown target", () => {
    const g = needFight();
    const foe = livingFoe(g);
    expect(JSON.parse(runImprovTool(data, g, { id: "m3", name: "move_foe", arguments: { target: foe.id } })).error).toMatch(/direction/);
    expect(JSON.parse(runImprovTool(data, g, { id: "m4", name: "move_foe", arguments: { target: "zzzz", direction: "left", feet: 10 } })).error).toBeDefined();
  });

  // If this fails: unfought monsters on the open floor cannot be repositioned by the GM.
  it("move_foe repositions an unfought encounter monster on the floor within 30 ft", () => {
    const g = wizard("improv-explore");
    const enc = g.floor.encounters.find((e) => !e.cleared && e.foes.length > 0);
    if (!enc) throw new Error("no encounter (test setup)");
    const foe = enc.foes[0] as { name: string; pos: { x: number; y: number } };
    const before = { ...foe.pos };
    const res = JSON.parse(runImprovTool(data, g, { id: "m5", name: "move_foe", arguments: { target: foe.name, toward: `${g.floor.positions[0]?.x},${g.floor.positions[0]?.y}`, feet: 60 } }));
    expect(res.error).toBeUndefined();
    expect(distanceFeet(before, foe.pos)).toBeLessThanOrEqual(30);
    expect(`${foe.pos.x},${foe.pos.y}`).toBe(res.to);
  });
});

describe("narrator act", () => {
  // If this fails: the offline notice for free-form actions drifted from the specified text.
  it("act offline text is exactly the specified notice", async () => {
    const g = wizard("offline-act");
    const n = new Narrator({ data, provider: null });
    const res = await n.narrate({ kind: "act", text: "I juggle torches" }, g);
    expect(res.source).toBe("offline");
    expect(res.text).toBe("The GM is offline: use commands, e.g. /move right 20, /attack <foe>, /end, /rest, /look. Type /help.");
  });

  // If this fails: concurrent free-form actions pile up provider requests instead of refusing at once.
  it("a second act while one is in flight is refused immediately", async () => {
    const g = wizard("inflight");
    let release!: (v: CompletionResult) => void;
    const gate = new Promise<CompletionResult>((res) => { release = res; });
    const provider: GmProvider = { id: "openai-key", label: "gate", complete: () => gate };
    const n = new Narrator({ data, provider });
    const first = n.narrate({ kind: "act", text: "I push the boulder" }, g);
    const second = await n.narrate({ kind: "act", text: "I shout loudly" }, g);
    expect(second.source).toBe("offline");
    expect(second.text).toBe("The GM is still adjudicating your last action.");
    release({ text: "The boulder budges.", toolCalls: [], stopReason: "stop" });
    const done = await first;
    expect(done.source).toBe("gm");
  });

  // If this fails: the narrator's tool loop does not execute improv tools against the game state.
  it("a scripted provider cast_spell call spends the hero's slot", async () => {
    const g = wizard("script-act");
    const { leveled } = spellsOf(g);
    const script: CompletionResult[] = [
      { text: "", toolCalls: [{ id: "c1", name: "cast_spell", arguments: { spell: leveled } }], stopReason: "tool_calls" },
      { text: "Arcane fire answers your call.", toolCalls: [], stopReason: "stop" },
    ];
    const provider: GmProvider = {
      id: "openai-key", label: "script",
      complete: async () => { const next = script.shift(); if (!next) throw new Error("out of script"); return next; },
    };
    const n = new Narrator({ data, provider });
    const res = await n.narrate({ kind: "act", text: "I hurl arcane fire" }, g);
    expect(res.source).toBe("gm");
    expect(res.text).toContain("Arcane fire");
    expect(pc(g).slotsUsed.reduce((a, b) => a + b, 0)).toBe(1);
  });
});
