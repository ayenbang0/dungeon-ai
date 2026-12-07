/** Spell animations: determinism, shape coverage, area clipping, fade-out, motion, healing colours and school looks. */
import { describe, expect, it } from "vitest";
import { type Pos, lineBetween, posKey } from "../../src/engine/environment.js";
import type { SpellFxEvent } from "../../src/engine/fx.js";
import { type Rgb, TRANSPARENT, channels } from "../../src/ui/pixel.js";
import { SCHOOL_STYLES, spellEffect } from "../../src/ui/fx/spellFx.js";
import type { Effect, FxFrame } from "../../src/ui/fx/types.js";

type Shape = SpellFxEvent["shape"];
const SHAPES: Shape[] = ["self", "touch", "ray", "sphere", "cone", "line", "cube"];

const FROM: Pos = { x: 2, y: 5 };
const TO: Pos = { x: 8, y: 5 };

function cellsFor(shape: Shape): Pos[] {
  switch (shape) {
    case "sphere": {
      const out: Pos[] = [];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (Math.hypot(dx, dy) <= 2) out.push({ x: TO.x + dx, y: TO.y + dy });
      return out;
    }
    case "cone": {
      const out: Pos[] = [];
      for (let k = 1; k <= 5; k++) for (let s = -Math.floor(k / 2); s <= Math.floor(k / 2); s++) out.push({ x: FROM.x + k, y: FROM.y + s });
      return out;
    }
    case "line": return Array.from({ length: 6 }, (_, k) => ({ x: FROM.x + 1 + k, y: FROM.y }));
    case "cube": return [-1, 0, 1].flatMap((dy) => [-1, 0, 1].map((dx) => ({ x: TO.x + dx, y: TO.y + dy })));
    default: return [];
  }
}

const mk = (shape: Shape, over: Partial<SpellFxEvent> = {}): SpellFxEvent => ({
  kind: "spell", spell: "Test Spell", school: "evocation", level: 3, from: FROM, to: shape === "self" ? FROM : TO, shape,
  cells: cellsFor(shape), impacts: [], damageType: "fire", heals: false, seed: 42, ...over,
});

const frames = (e: Effect): FxFrame[] => Array.from({ length: e.ticks }, (_, t) => e.frame(t));
const painted = (f: FxFrame): number => { let n = 0; for (const c of f.cells.values()) for (const p of c.sprite.px) if (p !== TRANSPARENT) n++; return n; };
const signature = (f: FxFrame): string =>
  JSON.stringify([...f.cells].sort(([a], [b]) => a.localeCompare(b)).map(([k, c]) => [k, c.alpha, Array.from(c.sprite.px)]));

describe("spellEffect", () => {
  // If this fails: an effect reads a clock/Math.random, so replays and redraws flicker differently each time.
  it("is deterministic: same event gives identical pixels on every tick", () => {
    for (const shape of SHAPES) {
      const a = frames(spellEffect(mk(shape))).map(signature);
      const b = frames(spellEffect(mk(shape))).map(signature);
      expect(b).toEqual(a);
    }
  });

  // If this fails: a shape/damage-type pair has no drawing path (a switch case was missed) and the spell shows nothing.
  it("paints something for every shape x damage type", () => {
    for (const shape of SHAPES) for (const damageType of ["fire", "cold", "lightning", "acid", "radiant", ""]) {
      const fr = frames(spellEffect(mk(shape, { damageType })));
      expect(fr.some((f) => painted(f) > 0), `${shape}/${damageType || "none"}`).toBe(true);
    }
  });

  // If this fails: an effect (e.g. a cone) paints cells outside its area, bleeding onto walls and unrelated creatures.
  it("cone, line and sphere only touch their cells, the path and the origin", () => {
    for (const shape of ["cone", "line", "sphere"] as const) {
      const ev = mk(shape);
      const allowed = new Set([...ev.cells, ...lineBetween(ev.from, ev.to), ev.from, ev.to].map(posKey));
      for (const f of frames(spellEffect(ev))) for (const k of f.cells.keys()) expect(allowed.has(k), `${shape} touched ${k}`).toBe(true);
    }
  });

  // If this fails: the effect ends with a visible pop (full-strength overlay vanishing) or never fades.
  it("fades: the last tick paints far fewer pixels than the peak", () => {
    for (const shape of SHAPES) {
      const counts = frames(spellEffect(mk(shape))).map(painted);
      const peak = Math.max(...counts);
      expect(peak, shape).toBeGreaterThan(0);
      expect(counts[counts.length - 1] as number, shape).toBeLessThanOrEqual(peak * 0.1);
    }
  });

  // If this fails: the animation freezes mid-effect (particles not tied to the tick) and looks like a still image.
  it("changes between consecutive mid-effect ticks", () => {
    for (const shape of SHAPES) for (const damageType of ["fire", "lightning", "acid", ""]) {
      const e = spellEffect(mk(shape, { damageType }));
      const mid = Math.floor(e.ticks / 2);
      expect(signature(e.frame(mid)), `${shape}/${damageType}`).not.toBe(signature(e.frame(mid + 1)));
    }
  });

  // If this fails: healing is drawn in damage colours (orange/red), reading as an attack.
  it("heals use green-dominant colours, including the healed impact", () => {
    for (const shape of SHAPES) {
      const ev = mk(shape, { heals: true, damageType: "fire", impacts: [{ pos: TO, outcome: "healed" }] });
      for (const f of frames(spellEffect(ev))) for (const c of f.cells.values()) for (const px of c.sprite.px) {
        if (px === TRANSPARENT) continue;
        const [r, g, b] = channels(px);
        expect(g > r && g > b, `${shape} colour ${px.toString(16)}`).toBe(true);
      }
    }
  });

  // If this fails: a school silently renders with the neutral arcane look, so players cannot tell schools apart.
  it("every school has a different mean colour than the unknown-school fallback", () => {
    const meanColour = (school: string): [number, number, number] => {
      let n = 0; const sum = [0, 0, 0];
      for (const f of frames(spellEffect(mk("sphere", { damageType: "", school })))) for (const c of f.cells.values()) for (const px of c.sprite.px) {
        if (px === TRANSPARENT) continue;
        const ch = channels(px as Rgb);
        for (let i = 0; i < 3; i++) sum[i] = (sum[i] as number) + (ch[i] as number);
        n++;
      }
      return sum.map((s) => s / n) as [number, number, number];
    };
    const unknown = meanColour("not-a-school");
    for (const school of Object.keys(SCHOOL_STYLES)) {
      const m = meanColour(school);
      expect(Math.hypot(m[0] - unknown[0], m[1] - unknown[1], m[2] - unknown[2]), school).toBeGreaterThan(6);
    }
  });

  // If this fails: impact feedback is never drawn, or it appears before the main effect lands.
  it("draws impact feedback on the impacted cell only after the effect has started", () => {
    const outcomes = ["hit", "miss", "saved", "failed-save", "healed", "killed", "buffed"] as const;
    for (const outcome of outcomes) {
      const ev = mk("ray", { impacts: [{ pos: TO, outcome }] });
      const base = spellEffect(mk("ray"));
      const e = spellEffect(ev);
      const diff = frames(e).some((f, t) => signature(f) !== signature(base.frame(t)));
      expect(diff, outcome).toBe(true);
      expect(signature(e.frame(0)), outcome).toBe(signature(base.frame(0)));
    }
  });

  // If this fails: duration or id contract broke (cantrips too long, high slots uncapped, wrong debugging id).
  it("lasts 8 ticks at level 0, +1 per slot level, capped at 18, with id spell:<name>", () => {
    expect(spellEffect(mk("sphere", { level: 0 })).ticks).toBe(8);
    expect(spellEffect(mk("sphere", { level: 4 })).ticks).toBe(12);
    expect(spellEffect(mk("sphere", { level: 30 })).ticks).toBe(18);
    expect(spellEffect(mk("sphere", { spell: "Fireball" })).id).toBe("spell:Fireball");
  });
});
