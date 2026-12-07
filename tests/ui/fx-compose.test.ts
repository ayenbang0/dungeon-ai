import { describe, expect, it } from "vitest";
import { FxPlayer, MAX_RUNNING_EFFECTS, lightKindOf, paintFx } from "../../src/ui/fx/compose.js";
import { type PixelBuf, newBuf } from "../../src/ui/pixel.js";
import type { FxFrame } from "../../src/ui/fx/types.js";
import type { FxEvent } from "../../src/engine/fx.js";

const solid = (c: number): PixelBuf => newBuf(8, 8, c);
const frame = (x: number, y: number, c: number, alpha: number): FxFrame => ({ cells: new Map([[`${x},${y}`, { sprite: solid(c), alpha }]]) });
const vp = { x0: 10, y0: 10, w: 4, h: 4 };
const all = (n: number): ReadonlySet<string> => new Set(Array.from({ length: n * n }, (_, i) => `${10 + (i % n)},${10 + Math.floor(i / n)}`));

describe("paintFx", () => {
  // If this fails: an overlay lands on the wrong cell (viewport offset or cell size mixed up) or ignores alpha.
  it("blends an overlay into exactly its own cell at every cell size", () => {
    for (const cs of [1, 2, 4, 8]) {
      const out = newBuf(4 * cs, 4 * cs, 0x000000);
      paintFx(out, vp, cs, all(4), [frame(11, 12, 0xffffff, 1)]);
      const lit = (cx: number, cy: number): boolean => out.px[(cy * cs) * out.w + cx * cs] === 0xffffff;
      expect(lit(1, 2), `cs ${cs}`).toBe(true);
      expect(lit(0, 0), `cs ${cs}`).toBe(false);
    }
  });

  // If this fails: a spell reveals terrain the party cannot see.
  it("skips cells that are not visible", () => {
    const out = newBuf(4, 4, 0x000000);
    paintFx(out, vp, 1, new Set(), [frame(11, 12, 0xffffff, 1)]);
    expect(out.px.every((c) => c === 0)).toBe(true);
  });

  // If this fails: a flash wash leaves the viewport untinted or tints it with the wrong strength.
  it("applies a wash over every pixel", () => {
    const out = newBuf(4, 4, 0x000000);
    paintFx(out, vp, 1, new Set(), [{ cells: new Map(), wash: { color: 0xffffff, alpha: 0.5 } }]);
    expect(out.px.every((c) => (c & 255) > 100 && (c & 255) < 150)).toBe(true);
  });

  // If this fails: a bad zoom silently draws garbage instead of crashing.
  it("rejects an unsupported cell size", () => {
    expect(() => paintFx(newBuf(3, 3, 0), vp, 3, new Set(), [])).toThrow(RangeError);
  });
});

describe("FxPlayer", () => {
  const light = (n: number): FxEvent => ({ kind: "light", pos: { x: n, y: 0 }, lightKind: "torch", on: true });

  // If this fails: finished effects keep the map redrawing forever.
  it("runs an effect to its last tick and then goes idle", () => {
    const p = new FxPlayer();
    p.push(light(1));
    expect(p.busy).toBe(true);
    let guard = 0;
    while (p.busy && guard++ < 100) p.advance();
    expect(p.busy).toBe(false);
    expect(guard).toBeLessThan(100);
  });

  // If this fails: a flood of events queues minutes of animation.
  it("caps simultaneous effects", () => {
    const p = new FxPlayer();
    for (let i = 0; i < MAX_RUNNING_EFFECTS + 8; i++) p.push(light(i));
    expect(p.frames().length).toBe(MAX_RUNNING_EFFECTS);
  });
});

describe("lightKindOf", () => {
  // If this fails: wall torches animate as the wrong light (their id or radii no longer identify them).
  it("reads the kind from the id, then the radii, then falls back to torch", () => {
    expect(lightKindOf({ id: "lantern-3", brightFeet: 1, dimFeet: 1 })).toBe("lantern");
    expect(lightKindOf({ id: "x", brightFeet: 30, dimFeet: 60 })).toBe("lantern");
    expect(lightKindOf({ id: "x", brightFeet: 1, dimFeet: 1 })).toBe("torch");
  });
});
