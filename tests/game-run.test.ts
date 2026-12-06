import { describe, expect, it } from "vitest";
import { loadGameData } from "../src/engine/data.js";
import { createRng } from "../src/engine/rng.js";
import { playAiTurn } from "../src/engine/ai.js";
import { currentActor } from "../src/engine/combat.js";
import { posKey, type Pos } from "../src/engine/environment.js";
import { buildHero, playableBackgrounds, playableClasses, playableRaces, STANDARD_ARRAY } from "../src/game/create.js";
import { advanceAi, blockedReason, type Dir, endPlayerTurn, hero, isPlayerTurn, newRun, type Run, step, longRestAtEntrance, settleIfOver } from "../src/game/run.js";

const data = loadGameData("data");
const DIRS: Dir[] = ["up", "down", "left", "right"];
const DELTA: Record<Dir, Pos> = { up: { x: 0, y: -1 }, down: { x: 0, y: 1 }, left: { x: -1, y: 0 }, right: { x: 1, y: 0 } };

/** Breadth-first path (as directions) from the hero to `goal` over cells `blockedReason` allows. */
function pathTo(run: Run, goal: Pos): Dir[] | null {
  const start = run.pos;
  const prev = new Map<string, { from: Pos; dir: Dir }>();
  const queue: Pos[] = [start];
  const seen = new Set([posKey(start)]);
  while (queue.length > 0) {
    const cur = queue.shift() as Pos;
    if (cur.x === goal.x && cur.y === goal.y) {
      const out: Dir[] = [];
      for (let p = cur; posKey(p) !== posKey(start);) { const e = prev.get(posKey(p)) as { from: Pos; dir: Dir }; out.unshift(e.dir); p = e.from; }
      return out;
    }
    for (const dir of DIRS) {
      const next = { x: cur.x + DELTA[dir].x, y: cur.y + DELTA[dir].y };
      if (seen.has(posKey(next)) || blockedReason(run, next)) continue;
      seen.add(posKey(next));
      prev.set(posKey(next), { from: cur, dir });
      queue.push(next);
    }
  }
  return null;
}

/** Lets the engine AI play the hero's turns until the fight is resolved. */
function autoFight(run: Run): void {
  for (let guard = 0; run.combat && guard < 300; guard++) {
    if (isPlayerTurn(run)) {
      playAiTurn({ data, rng: run.rng }, run.combat);
      const settled = settleIfOver(run);
      if (!run.combat) return void settled;
      endPlayerTurn(run);
    } else advanceAi(run);
  }
  // A fight still running after 300 rounds is a stalemate (both sides dodging), not progress.
  if (run.combat) throw new Error(`fight stalemate vs ${run.combat.combatants.filter((c) => c.side === "foes").map((c) => c.name).join(", ")}`);
}

describe("hero creation", () => {
  // If this fails: some class/race/background combination cannot be turned into a legal level-1 character.
  it("builds a playable hero for every class", () => {
    const race = playableRaces(data);
    const bgs = playableBackgrounds(data);
    const failures: string[] = [];
    playableClasses(data).forEach((className, i) => {
      try {
        const h = buildHero(data, createRng(`c${i}`), { name: "Test", raceName: race[i % race.length] as string, className, backgroundName: bgs[i % bgs.length] as string });
        expect(h.hp.max).toBeGreaterThan(0);
        expect(Math.max(...Object.values(h.abilities))).toBeLessThanOrEqual(20);
      } catch (e) { failures.push(`${className}: ${(e as Error).message}`); }
    });
    expect(failures).toEqual([]);
  });

  // If this fails: the best score no longer goes to the class's primary ability.
  it("assigns the highest standard-array score to the class's primary ability", () => {
    const h = buildHero(data, createRng("a"), { name: "Aria", raceName: "Human", className: "Wizard", backgroundName: "Sage" });
    const cls = data.classes.require("Wizard");
    const primary = cls.primaryAbilities[0] as "int";
    expect(h.abilities[primary]).toBeGreaterThanOrEqual((STANDARD_ARRAY[0] as number));
  });

  // If this fails: a blank name slips into the save/legacy records.
  it("rejects a blank name", () => {
    expect(() => buildHero(data, createRng("a"), { name: "  ", raceName: "Human", className: "Fighter", backgroundName: "Soldier" })).toThrow(/name/);
  });
});

describe("run flow", () => {
  // If this fails: stepping into a wall moves the hero or burns a turn.
  it("does not move into walls", () => {
    const run = newRun(data, "walls", [buildHero(data, createRng("w"), { name: "W", raceName: "Human", className: "Fighter", backgroundName: "Soldier" })]);
    // Teleport next to a wall so the test does not depend on where the entrance is.
    const env = run.layout.env;
    const spot = run.layout.rooms[0] as { x: number; y: number };
    run.pos = { x: spot.x, y: spot.y };
    let blocked = 0;
    for (const dir of DIRS) {
      const before = { ...run.pos };
      if (blockedReason(run, { x: before.x + DELTA[dir].x, y: before.y + DELTA[dir].y })) {
        blocked += 1;
        expect(step(run, dir).lines.length).toBe(1);
        expect(run.pos).toEqual(before);
      }
    }
    expect(env.width).toBeGreaterThan(0);
    expect(blocked).toBeGreaterThan(0);
  });

  // If this fails: a long rest works in hostile rooms (free healing anywhere).
  it("allows long rests only in the entrance room", () => {
    const run = newRun(data, "rest", [buildHero(data, createRng("r"), { name: "R", raceName: "Human", className: "Fighter", backgroundName: "Soldier" })]);
    hero(run).hp.current = 1;
    expect(longRestAtEntrance(run)[0]).toMatch(/restored/);
    expect(hero(run).hp.current).toBe(hero(run).hp.max);
    run.pos = { ...run.layout.exit };
    hero(run).hp.current = 1;
    expect(longRestAtEntrance(run)[0]).toMatch(/entrance/);
    expect(hero(run).hp.current).toBe(1);
  });

  // If this fails: fights hang, crash, never pay out, or a lost fight does not end the run.
  it("a bot can explore and fight through several floors without crashing", () => {
    const outcomes = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const className = playableClasses(data)[i * 2 % playableClasses(data).length] as string;
      const run = newRun(data, `bot-${i}`, [buildHero(data, createRng(`b${i}`), { name: "Bot", raceName: "Human", className, backgroundName: "Soldier" })]);
      for (let turns = 0; turns < 1500 && !run.ending && run.depth < 3; turns++) {
        if (run.combat) { autoFight(run); continue; }
        // One step per iteration: bumping a closed door opens it without moving, so the path is recomputed every time.
        const path = pathTo(run, run.layout.exit);
        if (!path) throw new Error(`no path to the exit on seed bot-${i} depth ${run.depth}`);
        step(run, path[0] as Dir);
      }
      outcomes.add(run.ending ? "dead" : `depth${run.depth}`);
      if (run.ending) expect(run.combat).toBeNull();
      expect(currentActorSafe(run)).toBe(true);
    }
    expect(outcomes.size).toBeGreaterThan(0);
  }, 120_000);
});

/** True unless a fight is stuck on a dead actor. */
function currentActorSafe(run: Run): boolean {
  return !run.combat || !currentActor(run.combat).dead;
}
