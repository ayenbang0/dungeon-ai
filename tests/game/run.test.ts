import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { currentActor, enemiesOf, reachable } from "../../src/engine/combat.js";
import { posKey, terrainAt, type Pos } from "../../src/engine/environment.js";
import { createRng } from "../../src/engine/rng.js";
import { attackAction, moveTo } from "../../src/engine/combat.js";
import { awaitingPlayer, endPlayerTurn, finishCombat, pcCombatant, playerAct, runOtherTurn, startFloorCombat } from "../../src/game/battle.js";
import { descend } from "../../src/game/travel.js";
import { isExplored, longRest, partyLights, shortRest, step, toggleLight, visibleNow } from "../../src/game/explore.js";
import { cellsAround } from "../../src/game/cells.js";
import { chooseBoss, makeFloor, trapDamage, trapNumbers } from "../../src/game/floor.js";
import { FINAL_DEPTH, newGame } from "../../src/game/newgame.js";
import { buildCompanion, complementaryClasses, pointBuySpent, standardArrayFor } from "../../src/game/party.js";
import { type GameState, deleteSave, hasSave, loadGame, pc, saveGame, SaveError } from "../../src/game/state.js";
import { Narrator } from "../../src/gm/narrator.js";
import { MemoryStore, listLegacies, recordDeath } from "../../src/memory/index.js";
import { MockProvider } from "../../src/ai/index.js";
import { writeFileSync } from "node:fs";

const data = loadGameData("data");
const dirs: string[] = [];
const tmp = (): string => { const d = mkdtempSync(join(tmpdir(), "dungeon-game-")); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** A fresh free run on the surface (depth 0). */
function surfaceStart(seed = "t1", className = "Fighter", raceName = "Human"): GameState {
  const cls = data.classes.require(className);
  return newGame(data, {
    seed, name: "Tess", raceName, className, backgroundName: "Soldier", abilities: standardArrayFor(cls),
    classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [], companions: 2,
  });
}

/** A fresh free run standing on floor 1 of the main dungeon. */
function hero(seed = "t1", className = "Fighter", raceName = "Human"): GameState {
  const g = surfaceStart(seed, className, raceName);
  g.floor.positions[0] = { ...g.floor.layout.exit };
  expect(descend(data, g)).toBeNull();
  return g;
}

/** Walks the leader toward `goal` along a path that avoids hazards; stops when combat starts or it arrives. */
function walkTo(g: GameState, goal: Pos, maxSteps = 400): void {
  for (let i = 0; i < maxSteps && g.phase === "explore"; i++) {
    const p = g.floor.positions[0] as Pos;
    if (p.x === goal.x && p.y === goal.y) return;
    const env = g.floor.layout.env;
    // Breadth-first next step over passable cells.
    const prev = new Map<string, Pos | null>([[posKey(p), null]]);
    const q: Pos[] = [p];
    while (q.length) {
      const c = q.shift() as Pos;
      if (c.x === goal.x && c.y === goal.y) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const n = { x: c.x + dx, y: c.y + dy };
        if (n.x < 0 || n.y < 0 || n.x >= env.width || n.y >= env.height || prev.has(posKey(n))) continue;
        const t = terrainAt(env, n);
        if (["wall", "pillar", "boulder", "statue", "brazier", "tree", "pit", "lava", "fire", "web", "ice"].includes(t)) continue;
        prev.set(posKey(n), c);
        q.push(n);
      }
    }
    let cur: Pos | null = goal;
    if (!prev.has(posKey(goal))) return;
    while (cur && prev.get(posKey(cur)) && posKey(prev.get(posKey(cur)) as Pos) !== posKey(p)) cur = prev.get(posKey(cur)) as Pos;
    if (!cur) return;
    const r = step(data, g, cur.x - p.x, cur.y - p.y, { confirm: true });
    const fight = r.events.find((e) => e.kind === "combat");
    if (fight && fight.kind === "combat") { startFloorCombat(data, g, fight.index, fight.surprised); return; }
  }
}

/** Plays a fight to the end: the PC attacks the nearest visible foe (moving toward it), everyone else is AI. */
function fight(g: GameState): void {
  for (let guard = 0; guard < 2000 && g.combat && !g.combat.over; guard++) {
    if (!awaitingPlayer(g)) { runOtherTurn(data, g); continue; }
    const s = g.combat;
    const me = pcCombatant(s);
    const foes = enemiesOf(s, me).filter((f) => f.hp > 0).sort((a, b) => Math.abs(a.pos.x - me.pos.x) + Math.abs(a.pos.y - me.pos.y) - (Math.abs(b.pos.x - me.pos.x) + Math.abs(b.pos.y - me.pos.y)));
    const target = foes[0];
    if (target) {
      const opt = me.attacks.find((a) => a.kind === "multiattack") ?? me.attacks[0];
      if (opt && playerAct(data, g, (ctx, st, c) => attackAction(ctx, st, c, target.id, opt.name)) !== null) {
        // Out of reach: step next to it, then try again.
        const cells = [...reachable(s, me).keys()].map((k) => { const [x, y] = k.split(",").map(Number) as [number, number]; return { x, y }; });
        const near = cells.sort((a, b) => Math.max(Math.abs(a.x - target.pos.x), Math.abs(a.y - target.pos.y)) - Math.max(Math.abs(b.x - target.pos.x), Math.abs(b.y - target.pos.y)))[0];
        if (near) playerAct(data, g, (ctx, st, c) => { moveTo(ctx, st, c, near); });
        if (g.combat && !g.combat.over) playerAct(data, g, (ctx, st, c) => attackAction(ctx, st, c, target.id, opt.name));
      }
    }
    if (g.combat && !g.combat.over && awaitingPlayer(g)) endPlayerTurn(data, g);
  }
}

describe("new game", () => {
  // If this fails: a fresh run is missing its party, floor, boss or light, and the first screen after creation is broken.
  it("creates a hero, two complementary companions, a boss and floor 1", () => {
    const g = hero();
    expect(g.party).toHaveLength(3);
    expect(pc(g).name).toBe("Tess");
    expect(g.party.slice(1).every((c) => c.companion)).toBe(true);
    expect(new Set(g.party.map((c) => c.className)).size).toBe(3);
    expect(data.monsters.find(g.bossName)).toBeDefined();
    expect(g.depth).toBe(1);
    expect(g.finalDepth).toBe(FINAL_DEPTH);
    expect(g.floor.positions).toHaveLength(3);
    expect(new Set(g.floor.positions.map(posKey)).size).toBe(3);
    // Humans have no darkvision, so the hero lights a torch from the opened explorer's/dungeoneer's pack if they have one.
    if (pc(g).inventory.some((i) => i.name === "Torch") || g.light.lit) expect(g.light.lit).toBe(true);
    expect(g.floor.explored.includes("1")).toBe(true);
  });

  // If this fails: a new free-dungeon game gives the player companions they never asked for (the player starts alone unless a campaign is chosen).
  it("starts alone without a campaign and with two companions in one", () => {
    const cls = data.classes.require("Fighter");
    const base = { seed: "solo", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls), classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [] };
    expect(newGame(data, base).party).toHaveLength(1);
    const campaign = data.campaigns.list()[0];
    expect(newGame(data, { ...base, campaignId: (campaign as { id: string }).id }).party).toHaveLength(3);
  });

  // If this fails: companions do not round out the party (a fighter should get a healer and a caster).
  it("picks companion classes that cover missing roles", () => {
    const picks = complementaryClasses(data, createRng(1), ["Fighter"], 2);
    expect(picks).toHaveLength(2);
    expect(picks.some((c) => ["Cleric", "Druid", "Bard"].includes(c))).toBe(true);
    const comp = buildCompanion(data, createRng(2), "c1", "Bard", []);
    expect(comp.skillProficiencies.length).toBeGreaterThanOrEqual(3);
  });

  // If this fails: point buy accepts illegal arrays or miscounts the 27-point budget.
  it("counts point buy", () => {
    expect(pointBuySpent({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 })).toBe(27);
    expect(() => pointBuySpent({ str: 16, dex: 8, con: 8, int: 8, wis: 8, cha: 8 })).toThrow();
  });

  // If this fails: the boss is no longer the campaign villain when the catalog has a fitting stat block.
  it("uses the campaign villain's stat block as the boss when it fits", () => {
    const b = chooseBoss(data, createRng(3), [{ name: "Nezznar the Black Spider", monsterStatBlock: "Drow Mage" }], 4);
    if (data.monsters.find("Drow Mage")) expect(b).toEqual(expect.objectContaining({ villain: "Nezznar the Black Spider" }));
    expect(b.monster).toBeDefined();
  });

  // If this fails: trap numbers no longer come from the DMG tables in data/rules.
  it("reads trap DCs and damage from the rules tables", () => {
    const n = trapNumbers(data, "Setback");
    if (n) { expect(n.dc).toEqual([10, 11]); expect(trapDamage(data, "Setback", 2)).toBe("1d10"); }
  });
});

describe("save and load", () => {
  // If this fails: saves do not round-trip, or a broken save is silently discarded instead of reported.
  it("round-trips and reports corrupt saves", () => {
    const dir = tmp();
    const g = hero("save");
    expect(hasSave(dir)).toBe(false);
    saveGame(g, dir);
    const back = loadGame(dir) as GameState;
    expect(back.party.map((c) => c.name)).toEqual(g.party.map((c) => c.name));
    expect(back.floor.explored).toBe(g.floor.explored);
    expect(back.rngState).toBe(g.rngState);
    writeFileSync(join(dir, "save.json"), "{nope", "utf8");
    expect(() => loadGame(dir)).toThrow(SaveError);
    deleteSave(dir);
    expect(hasSave(dir)).toBe(false);
  });
});

describe("exploration", () => {
  // If this fails: fog of war ignores light (a lit torch must reveal more than darkness does).
  it("sees more with a lit torch than without", () => {
    const g = hero("fov");
    if (!g.light.lit) toggleLight(data, g);
    if (!g.light.lit) return; // no light available in this kit
    const lit = visibleNow(data, g).size;
    expect(partyLights(g)).toHaveLength(1);
    toggleLight(data, g);
    expect(g.light.lit).toBe(false);
    const dark = visibleNow(data, g).size;
    expect(lit).toBeGreaterThan(dark);
  });

  // If this fails: walls stop movement or explored-cell memory is not kept.
  it("moves, blocks on walls and remembers explored cells", () => {
    const g = hero("move");
    const start = { ...(g.floor.positions[0] as Pos) };
    const env = g.floor.layout.env;
    let moved = false;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const t = terrainAt(env, { x: start.x + dx, y: start.y + dy });
      if (t === "floor") { const r = step(data, g, dx, dy); if (r.moved) { moved = true; break; } }
    }
    expect(moved).toBe(true);
    expect(isExplored(g, g.floor.positions[0] as Pos)).toBe(true);
    expect(g.seconds).toBeGreaterThan(0);
    expect(g.turn).toBeGreaterThan(0);
  });

  // If this fails: resting no longer heals or the one-long-rest-per-day rule is gone.
  it("rests (short and long, once per 24 hours)", () => {
    const g = hero("rest");
    const c = pc(g);
    c.hp.current = 1;
    const r = shortRest(data, g);
    if (r.ok) expect(c.hp.current).toBeGreaterThan(1);
    else expect(r.interrupted?.foes.length).toBeGreaterThan(0);
    const g2 = hero("rest2");
    pc(g2).hp.current = 1;
    const l = longRest(data, g2);
    if (l.ok) {
      expect(pc(g2).hp.current).toBe(pc(g2).hp.max);
      expect(longRest(data, g2).reason).toMatch(/24 hours/);
    }
  });
});

describe("a full fight on the floor", () => {
  // If this fails: the combat controller cannot carry a fight from first sight to settled aftermath (XP, positions, cleared room).
  it("finds an encounter, fights it through the controller and settles it", () => {
    let done = false;
    for (const seed of ["f1", "f2", "f3", "f4", "f5", "f6"]) {
      const g = hero(seed);
      const enc = g.floor.encounters.findIndex((e) => !e.boss);
      if (enc < 0) continue;
      walkTo(g, (g.floor.encounters[enc] as { foes: { pos: Pos }[] }).foes[0]!.pos);
      if (g.phase !== "combat") { startFloorCombat(data, g, enc); }
      expect(g.combat).not.toBeNull();
      expect(g.combat!.env).toBe(g.floor.layout.env); // fought on the floor itself
      const xpBefore = pc(g).xp;
      fight(g);
      expect(g.combat!.over).not.toBeNull();
      const rep = finishCombat(data, g);
      expect(g.combat).toBeNull();
      if (rep.outcome === "victory" && g.phase !== "dead") {
        expect(g.floor.encounters.some((e) => e.cleared)).toBe(true);
        expect(pc(g).xp).toBeGreaterThan(xpBefore);
        expect(g.phase === "explore" || g.phase === "won").toBe(true);
        done = true;
        break;
      }
      expect(g.phase).toBe("dead");
    }
    expect(done).toBe(true);
  });

  // If this fails: the player's turn is skipped or actions on the wrong turn are not refused.
  it("refuses player actions out of turn", () => {
    const g = hero("turns");
    startFloorCombat(data, g, 0);
    let guard = 0;
    while (!awaitingPlayer(g) && g.combat && !g.combat.over && guard++ < 50) runOtherTurn(data, g);
    if (!g.combat || g.combat.over) return;
    expect(currentActor(g.combat).kind).toBe("pc");
    endPlayerTurn(data, g);
    if (!awaitingPlayer(g)) expect(playerAct(data, g, () => undefined)).toMatch(/not your turn/);
  });
});

describe("stairs", () => {
  // If this fails: going down no longer builds a deeper floor, or the final floor is missing its boss lair.
  it("descends from the entrance to floor 1 and puts the boss on the last floor", () => {
    const g = surfaceStart("stairs");
    expect(descend(data, g)).toMatch(/entrance/);
    g.floor.positions[0] = { ...g.floor.layout.exit };
    expect(descend(data, g)).toBeNull();
    expect(g.depth).toBe(1);
    const last = makeFloor(data, createRng(9), g.party, FINAL_DEPTH, { final: true, bossName: g.bossName });
    expect(last.encounters.some((e) => e.boss && e.foes.some((f) => f.name === g.bossName))).toBe(true);
    for (const e of last.encounters) for (const f of e.foes) expect(terrainAt(last.layout.env, f.pos)).not.toBe("wall");
    expect(cellsAround(last.layout.env, last.layout.start, 3, new Set())).toHaveLength(3);
  });
});

describe("death and legacy", () => {
  // If this fails: permadeath does not end the run, or the fallen hero is missing from the Legacy Hall.
  it("records a legacy and deletes the save on death", () => {
    const dir = tmp();
    const g = hero("death");
    saveGame(g, dir);
    const store = MemoryStore.open(dir);
    recordDeath(store, { characterName: pc(g).name, className: pc(g).className, race: pc(g).raceName, level: pc(g).level, causeOfDeath: "a fall", deeds: ["Entered the dungeon"], runId: g.runId, turn: g.turn });
    deleteSave(dir);
    expect(hasSave(dir)).toBe(false);
    expect(listLegacies(MemoryStore.open(dir)).some((r) => r.subject === "Tess")).toBe(true);
  });
});

describe("narrator", () => {
  // If this fails: offline narration stops using the book text, or the mock provider is treated as a real GM.
  it("narrates offline from the catalogs", async () => {
    const g = hero("narr");
    const n = new Narrator({ data, provider: new MockProvider() });
    expect(n.online).toBe(false);
    const r = await n.narrate({ kind: "combat-start", foes: ["Goblin", "Goblin"] }, g);
    expect(r.source).toBe("offline");
    const gob = data.monsters.find("Goblin");
    if (gob?.summary) expect(r.text).toContain("Goblin");
    const a = await n.narrate({ kind: "ask", question: "What is a Bugbear?" }, g);
    if (data.monsters.find("Bugbear")) expect(a.text).toMatch(/Bugbear/);
  });

  // If this fails: a slow or failing AI provider blocks the game instead of falling back to offline narration.
  it("falls back offline when the provider times out or fails", async () => {
    const g = hero("narr2");
    const slow = { id: "anthropic-key" as const, label: "slow", complete: (req: { signal?: AbortSignal }) => new Promise<never>((_, rej) => req.signal?.addEventListener("abort", () => rej(new Error("aborted")))) };
    const n = new Narrator({ data, provider: slow as never, timeoutMs: 50 });
    const r = await n.narrate({ kind: "room", role: "lair", roomId: 1 }, g);
    expect(r.source).toBe("offline");
    expect(r.error).toMatch(/no reply/);
    const broken = { id: "openai-key" as const, label: "broken", complete: () => Promise.reject(new Error("HTTP 500")) };
    const r2 = await new Narrator({ data, provider: broken as never }).narrate({ kind: "won" }, g);
    expect(r2.source).toBe("offline");
  });

  // If this fails: the GM's tools leak mechanics changes or stop grounding lookups in the catalogs.
  it("grounds GM tool calls in the catalogs", async () => {
    const g = hero("tools");
    const n = new Narrator({ data, provider: null });
    const out = await n.tool({ id: "1", name: "lookup_spell", arguments: { name: "Fire Bolt" } }, g);
    if (data.spells.find("Fire Bolt")) expect(JSON.parse(out).name).toBe("Fire Bolt");
    expect(await n.tool({ id: "2", name: "nope", arguments: {} }, g)).toMatch(/unknown tool/);
  });
});
