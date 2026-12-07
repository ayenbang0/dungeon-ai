/** Ambient atmosphere layer: purity, emptiness, weather rules, lights, terrain animation, clipping and cost. */
import { describe, expect, it } from "vitest";
import { WEATHERS } from "../../src/engine/environment.js";
import { TRANSPARENT } from "../../src/ui/pixel.js";
import { ambientFrame } from "../../src/ui/fx/ambientFx.js";
import type { AmbientInput, FxFrame } from "../../src/ui/fx/types.js";

const VIEW = { x0: 10, y0: 5, w: 20, h: 12 };

const base = (over: Partial<AmbientInput> = {}): AmbientInput => ({
  weather: "clear", ambient: "bright", theme: "dungeon", terrainAt: () => "floor", outdoors: true, lights: [], view: VIEW, ...over,
});

/** Serialises a frame so two frames can be compared for exact equality. */
const dump = (f: FxFrame): string =>
  JSON.stringify({ w: f.wash, c: [...f.cells].sort(([a], [b]) => a.localeCompare(b)).map(([k, c]) => [k, c.alpha, [...c.sprite.px]]) });

const anyTick = (input: AmbientInput, pred: (f: FxFrame) => boolean, max = 300): boolean => {
  for (let t = 0; t < max; t++) if (pred(ambientFrame(input, t))) return true;
  return false;
};

const painted = (f: FxFrame, key: string): boolean => {
  const c = f.cells.get(key);
  return c !== undefined && c.sprite.px.some((p) => p !== TRANSPARENT);
};

describe("ambientFrame", () => {
  // If this fails: the frame depends on a clock, Math.random or shared state, so replays/redraws flicker differently.
  it("is deterministic for every weather", () => {
    for (const weather of WEATHERS) {
      const input = base({ weather, ambient: "dim", lights: [{ pos: { x: 12, y: 7 }, kind: "torch" }] });
      for (const t of [0, 7, 123]) expect(dump(ambientFrame(input, t))).toBe(dump(ambientFrame(input, t)));
    }
  });

  // If this fails: an idle bright clear map still allocates overlays (wasted redraw cost / visible tint).
  it("draws nothing for clear + bright + no lights + plain floor", () => {
    for (const t of [0, 1, 50, 299]) {
      const f = ambientFrame(base(), t);
      expect(f.cells.size).toBe(0);
      expect(f.wash).toBeUndefined();
    }
  });

  // If this fails: rain falls through roofs, or does not fall at all outside.
  it("rain paints outdoors and not indoors", () => {
    expect(ambientFrame(base({ weather: "rain" }), 3).cells.size).toBeGreaterThan(0);
    for (let t = 0; t < 30; t++) expect(ambientFrame(base({ weather: "rain", outdoors: false }), t).cells.size).toBe(0);
  });

  // If this fails: snow and wind show up underground.
  it("snow and wind are skipped indoors", () => {
    for (const weather of ["snow", "wind"] as const) {
      expect(ambientFrame(base({ weather }), 4).cells.size).toBeGreaterThan(0);
      for (let t = 0; t < 20; t++) expect(ambientFrame(base({ weather, outdoors: false }), t).cells.size).toBe(0);
    }
  });

  // If this fails: fog hides the hero and terrain (opaque grey) instead of a light haze.
  it("keeps fog alpha at or below 0.45 on every cell and tick", () => {
    for (const t of [0, 13, 40, 77, 200]) {
      const f = ambientFrame(base({ weather: "fog", outdoors: false }), t);
      expect(f.cells.size).toBe(VIEW.w * VIEW.h);
      for (const c of f.cells.values()) expect(c.alpha).toBeLessThanOrEqual(0.45);
    }
  });

  // If this fails: fog density does not drift, so fog looks frozen.
  it("fog density changes over time", () => {
    const input = base({ weather: "fog", outdoors: false });
    expect(dump(ambientFrame(input, 0))).not.toBe(dump(ambientFrame(input, 25)));
  });

  // If this fails: storms never flash, or flash on a fixed metronome.
  it("storm flashes on some ticks but not most", () => {
    const input = base({ weather: "storm" });
    const flashes: number[] = [];
    for (let t = 0; t < 300; t++) if ((ambientFrame(input, t).wash?.alpha ?? 0) > 0.2) flashes.push(t);
    expect(flashes.length).toBeGreaterThan(0);
    expect(flashes.length).toBeLessThan(120);
  });

  // If this fails: lightning flashes on consecutive seconds endlessly (strobe).
  it("storm never flashes in two consecutive seconds", () => {
    const input = base({ weather: "storm" });
    const flashSecond = new Set<number>();
    for (let t = 0; t < 600; t++) if ((ambientFrame(input, t).wash?.alpha ?? 0) > 0.2) flashSecond.add(Math.floor(t / 10));
    for (const s of flashSecond) expect(flashSecond.has(s + 1)).toBe(false);
  });

  // If this fails: a torch is a static glow instead of flickering.
  it("a torch light cell overlay differs between ticks", () => {
    const input = base({ ambient: "dark", outdoors: false, lights: [{ pos: { x: 15, y: 10 }, kind: "torch" }] });
    const seen = new Set<string>();
    for (let t = 0; t < 10; t++) {
      const c = ambientFrame(input, t).cells.get("15,10");
      expect(c).toBeDefined();
      seen.add(`${c?.alpha}`);
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  // If this fails: daylight "lights" paint a glow they should not.
  it("daylight draws nothing", () => {
    expect(ambientFrame(base({ lights: [{ pos: { x: 15, y: 10 }, kind: "daylight" }] }), 5).cells.size).toBe(0);
  });

  // If this fails: a light source whose cell is in view gets no halo on its neighbours.
  it("a campfire glows on its radius-1 neighbours", () => {
    const f = ambientFrame(base({ lights: [{ pos: { x: 15, y: 10 }, kind: "campfire" }] }), 2);
    for (const k of ["14,10", "16,10", "15,9", "15,11", "14,9", "16,11"]) expect(f.cells.has(k)).toBe(true);
  });

  // If this fails: an animated terrain kind (water, lava, fire, ...) is not animated at all.
  it("every animated terrain kind paints something on some tick", () => {
    const kinds = ["shallow-water", "deep-water", "lava", "fire", "brazier", "fog", "web", "foliage", "tree"];
    for (const kind of kinds) {
      const input = base({ weather: "wind", terrainAt: (p) => (p.x === 15 && p.y === 10 ? kind : "floor"), view: { x0: 15, y0: 10, w: 1, h: 1 } });
      expect(anyTick(input, (f) => painted(f, "15,10")), kind).toBe(true);
    }
  });

  // If this fails: foliage flutters in calm weather (spec: wind weather only).
  it("foliage is still without wind", () => {
    const input = base({ terrainAt: () => "foliage" });
    expect(anyTick(input, (f) => f.cells.size > 0, 60)).toBe(false);
  });

  // If this fails: flames are one frozen shape.
  it("fire alternates flame shapes", () => {
    const input = base({ terrainAt: () => "fire", view: { x0: 0, y0: 0, w: 1, h: 1 } });
    expect(dump(ambientFrame(input, 0))).not.toBe(dump(ambientFrame(input, 1)));
  });

  // If this fails: dusk/night washes are missing, wrong strength, or applied indoors.
  it("applies dusk and night washes only outdoors", () => {
    expect(ambientFrame(base({ ambient: "dim" }), 0).wash?.alpha).toBeCloseTo(0.12, 2);
    expect(ambientFrame(base({ ambient: "dark" }), 0).wash?.alpha).toBeCloseTo(0.22, 2);
    expect(ambientFrame(base({ ambient: "dark", outdoors: false, theme: "dungeon" }), 0).wash).toBeUndefined();
  });

  // If this fails: cells are built outside the viewport (wasted work, spill onto neighbouring panels).
  it("only paints cells inside the view", () => {
    const input = base({
      weather: "storm", ambient: "dim", theme: "forest",
      terrainAt: (p) => (p.x % 3 === 0 ? "lava" : "shallow-water"),
      lights: [{ pos: { x: VIEW.x0, y: VIEW.y0 }, kind: "torch" }, { pos: { x: 3, y: 3 }, kind: "brazier" }],
    });
    for (const t of [0, 5, 33]) {
      for (const k of ambientFrame(input, t).cells.keys()) {
        const [x, y] = k.split(",").map(Number) as [number, number];
        expect(x >= VIEW.x0 && x < VIEW.x0 + VIEW.w && y >= VIEW.y0 && y < VIEW.y0 + VIEW.h, k).toBe(true);
      }
    }
  });

  // If this fails: rain does not move between ticks (static streaks).
  it("rain differs between consecutive ticks", () => {
    const input = base({ weather: "rain" });
    expect(dump(ambientFrame(input, 0))).not.toBe(dump(ambientFrame(input, 1)));
  });

  // If this fails: a full-size map view is too slow to redraw every 100 ms tick.
  it("builds a 78x40 stormy view in under 100 ms", () => {
    const input = base({
      weather: "storm", ambient: "dark", view: { x0: 0, y0: 0, w: 78, h: 40 },
      terrainAt: (p) => (p.x % 7 === 0 ? "shallow-water" : "floor"),
      lights: [{ pos: { x: 5, y: 5 }, kind: "torch" }],
    });
    ambientFrame(input, 0);
    const t0 = performance.now();
    ambientFrame(input, 1);
    expect(performance.now() - t0).toBeLessThan(100);
  });
});
