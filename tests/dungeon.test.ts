import { describe, expect, it } from "vitest";
import { floodReach, generateLayout } from "../src/engine/dungeon.js";
import { TERRAIN, type TerrainKind, posKey } from "../src/engine/environment.js";
import { createRng } from "../src/engine/rng.js";

describe("generateLayout", () => {
  // If this fails: a floor can be generated with unreachable rooms, soft-locking the run (no way to the stairs).
  it("connects every room to the start for many seeds", () => {
    for (let i = 0; i < 200; i++) {
      const l = generateLayout(createRng(`floor${i}`));
      const reach = floodReach(l.env, l.start);
      for (const r of l.rooms) {
        const cells = [];
        for (let y = r.y; y < r.y + r.h; y++) for (let x = r.x; x < r.x + r.w; x++) cells.push({ x, y });
        // Every passable cell of the room must be reachable, not just its centre (the centre may hold a pillar).
        for (const p of cells) if (TERRAIN[l.env.cells[p.y * l.env.width + p.x] as TerrainKind].passable) expect(reach.has(posKey(p))).toBe(true);
      }
      expect(reach.has(posKey(l.exit))).toBe(true);
    }
  });

  // If this fails: the same seed gives a different dungeon (runs, saves and daily seeds are not reproducible).
  it("is deterministic per seed", () => {
    expect(generateLayout(createRng("x")).env.cells).toEqual(generateLayout(createRng("x")).env.cells);
  });

  // If this fails: the party arrives inside a wall/pillar, or the stairs sit in the entrance.
  it("start and exit are distinct standable floor in the first and last rooms", () => {
    for (let i = 0; i < 50; i++) {
      const l = generateLayout(createRng(`s${i}`));
      expect(l.env.cells[l.start.y * l.env.width + l.start.x]).toBe("floor");
      expect(l.env.cells[l.exit.y * l.env.width + l.exit.x]).toBe("floor");
      expect(posKey(l.start)).not.toBe(posKey(l.exit));
      expect(l.rooms[0]?.role).toBe("entrance");
      expect(l.rooms[l.rooms.length - 1]?.role).toBe("exit");
    }
  });

  // If this fails: a too-small map silently produces a broken floor instead of failing loudly.
  it("rejects maps too small", () => {
    expect(() => generateLayout(createRng("t"), { width: 10, height: 10 })).toThrow(RangeError);
  });

  // If this fails: the dungeon has no light sources at all, so exploration/vision rules never matter.
  it("places some light sources", () => {
    expect(generateLayout(createRng("lights")).env.lights.length).toBeGreaterThan(0);
  });
});
