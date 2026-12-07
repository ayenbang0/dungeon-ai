import { describe, expect, it } from "vitest";
import { type Brightness, type Pos, TERRAIN_KINDS, WEATHERS, posKey } from "../../src/engine/environment.js";
import type { TerrainFxEvent } from "../../src/engine/fx.js";
import { luma } from "../../src/ui/pixel.js";
import { ambientShiftEffect, lightEffect, terrainEffect, weatherEffect } from "../../src/ui/fx/terrainFx.js";
import { isBlank } from "../../src/ui/fx/kit.js";
import type { Effect, FxFrame } from "../../src/ui/fx/types.js";

const block: Pos[] = [];
for (let y = 5; y < 8; y++) for (let x = 10; x < 13; x++) block.push({ x, y });
const terrain = (to: TerrainFxEvent["to"], cause = "test", from: TerrainFxEvent["from"] = "floor"): TerrainFxEvent =>
  ({ kind: "terrain", cells: block, from, to, cause, seed: 7 });

const frames = (e: Effect): FxFrame[] => Array.from({ length: e.ticks }, (_, t) => e.frame(t));
const serial = (f: FxFrame): unknown => ({
  cells: [...f.cells].map(([k, c]) => [k, Array.from(c.sprite.px), c.alpha]),
  wash: f.wash,
});
const paintedCount = (f: FxFrame): number => [...f.cells.values()].filter((c) => !isBlank(c.sprite)).length;
/** The wash of the tick with the strongest alpha. */
const peakWash = (e: Effect): { color: number; alpha: number } => {
  const washes = frames(e).flatMap((f) => (f.wash ? [f.wash] : []));
  expect(washes.length).toBeGreaterThan(0);
  return washes.reduce((a, b) => (b.alpha > a.alpha ? b : a));
};

describe("terrain/light/weather/ambient one-shot effects", () => {
  // If this fails: an effect reads a clock or Math.random, so replays and redraws flicker differently each time.
  it("is deterministic for all four factories", () => {
    const effects = (): Effect[] => [
      terrainEffect(terrain("fire")),
      lightEffect({ kind: "light", pos: { x: 4, y: 4 }, lightKind: "torch", on: false }),
      weatherEffect({ kind: "weather", from: "clear", to: "storm" }),
      ambientShiftEffect({ kind: "ambient", from: "bright", to: "dark" }),
    ];
    const a = effects(), b = effects();
    a.forEach((e, i) => {
      const other = b[i] as Effect;
      expect(e.id).toBe(other.id);
      expect(frames(e).map(serial)).toEqual(frames(other).map(serial));
      expect(serial(e.frame(2))).toEqual(serial(e.frame(2)));
    });
  });

  // If this fails: ids drift from the documented format that the compositor and debugging rely on.
  it("builds ids from the event", () => {
    expect(terrainEffect(terrain("lava", "spell:Melt")).id).toBe("terrain:lava:spell:Melt");
    expect(lightEffect({ kind: "light", pos: { x: 0, y: 0 }, lightKind: "candle", on: true }).id).toBe("light:candle:on");
    expect(weatherEffect({ kind: "weather", from: "rain", to: "clear" }).id).toBe("weather:rain->clear");
    expect(ambientShiftEffect({ kind: "ambient", from: "dim", to: "dark" }).id).toBe("ambient:dim->dark");
  });

  // If this fails: some terrain kind has no animation, or paints outside the cells that changed.
  it("animates every terrain kind inside ev.cells only", () => {
    const allowed = new Set(block.map(posKey));
    for (const to of TERRAIN_KINDS) {
      const e = terrainEffect(terrain(to, "test", to === "floor" ? "fire" : "floor"));
      const fs = frames(e);
      expect(fs.some((f) => paintedCount(f) > 0), `${to} paints nothing`).toBe(true);
      for (const f of fs) for (const k of f.cells.keys()) expect(allowed.has(k), `${to} painted ${k}`).toBe(true);
    }
  });

  // If this fails: a cause keyword override (darkness, light, acid, grease, vine, burn) does nothing or breaks containment.
  it("honours cause keyword overrides", () => {
    const allowed = new Set(block.map(posKey));
    for (const cause of ["spell:Darkness", "spell:Daylight", "acid splash", "spell:Grease", "spell:Entangle", "vine growth", "burn"]) {
      const fs = frames(terrainEffect(terrain("floor", cause)));
      expect(fs.some((f) => paintedCount(f) > 0), cause).toBe(true);
      for (const f of fs) for (const k of f.cells.keys()) expect(allowed.has(k)).toBe(true);
    }
    const plain = frames(terrainEffect(terrain("floor", "x"))).map(serial);
    const dark = frames(terrainEffect(terrain("floor", "darkness"))).map(serial);
    expect(dark).not.toEqual(plain);
  });

  // If this fails: the transformation appears everywhere at once instead of spreading out from the centroid.
  it("spreads outward over time and ends empty", () => {
    for (const to of ["fire", "wall", "ice", "shallow-water", "fog"] as const) {
      const e = terrainEffect(terrain(to));
      const counts = frames(e).map(paintedCount);
      expect(counts[1] as number, to).toBeLessThan(counts[4] as number);
      expect(counts[e.ticks - 1] as number, to).toBeLessThan(Math.max(...counts));
      expect(counts[e.ticks - 1], to).toBe(0);
    }
  });

  // If this fails: the effect is a still picture, so nothing visibly moves between ticks.
  it("changes between ticks", () => {
    for (const to of TERRAIN_KINDS) {
      const fs = frames(terrainEffect(terrain(to, "test", to === "floor" ? "fire" : "floor"))).map((f) => JSON.stringify(serial(f)));
      expect(new Set(fs).size, to).toBeGreaterThan(3);
    }
  });

  // If this fails: an empty cell list crashes the effect (events can carry no cells) or paints phantom cells.
  it("handles an empty cell list", () => {
    const e = terrainEffect({ ...terrain("fire"), cells: [] });
    for (const f of frames(e)) expect(f.cells.size).toBe(0);
  });

  // If this fails: lights switching on or off give no glow wash, so the change is invisible at far zoom.
  it("light on and off both set a wash and paint cells near the light", () => {
    for (const on of [true, false]) {
      const e = lightEffect({ kind: "light", pos: { x: 20, y: 20 }, lightKind: "lantern", on });
      const fs = frames(e);
      expect(fs.some((f) => f.wash !== undefined), `on=${on}`).toBe(true);
      expect(fs.some((f) => paintedCount(f) > 0)).toBe(true);
      for (const f of fs) for (const k of f.cells.keys()) {
        const [x, y] = k.split(",").map(Number) as [number, number];
        expect(Math.max(Math.abs(x - 20), Math.abs(y - 20))).toBeLessThanOrEqual(4);
      }
    }
  });

  // If this fails: the three ambient shifts are not visually distinct (dark should be the darkest tint, bright the lightest).
  it("ambient shifts wash darker toward dark than toward bright", () => {
    const wash = (to: Brightness): { color: number; alpha: number } => peakWash(ambientShiftEffect({ kind: "ambient", from: "dim", to }));
    expect(luma(wash("dark").color)).toBeLessThan(luma(wash("bright").color));
    expect(wash("dim").alpha).toBeGreaterThan(0);
  });

  // If this fails: weather transitions leave cells painted (they have no cell list) or the clearing glint is not brighter than a storm.
  it("weather paints wash only; clearing is brighter than a storm", () => {
    const netLight = (e: Effect): number => frames(e).reduce((s, f) => s + (f.wash ? f.wash.alpha * (luma(f.wash.color) - 128) : 0), 0);
    for (const to of WEATHERS) {
      const e = weatherEffect({ kind: "weather", from: "rain", to });
      const fs = frames(e);
      for (const f of fs) expect(f.cells.size).toBe(0);
      expect(fs.some((f) => f.wash !== undefined), to).toBe(true);
    }
    const clear = netLight(weatherEffect({ kind: "weather", from: "storm", to: "clear" }));
    const storm = netLight(weatherEffect({ kind: "weather", from: "clear", to: "storm" }));
    expect(clear).toBeGreaterThan(storm);
  });
});
