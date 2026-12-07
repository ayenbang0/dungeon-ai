import { describe, expect, it } from "vitest";
import type { AbilityFxCategory, AbilityFxEvent } from "../../src/engine/fx.js";
import { abilityEffect } from "../../src/ui/fx/abilityFx.js";
import type { Effect, FxFrame } from "../../src/ui/fx/types.js";
import { TRANSPARENT } from "../../src/ui/pixel.js";

/** Explicit, exhaustive: adding an AbilityFxCategory breaks compilation here until it is listed. */
const CATEGORIES: Record<AbilityFxCategory, true> = {
  strike: true, smite: true, buff: true, heal: true, breath: true, rage: true, shape: true, aura: true, defend: true, move: true, other: true,
};
const ALL = Object.keys(CATEGORIES) as AbilityFxCategory[];

const FROM = { x: 10, y: 10 };
const TO = { x: 13, y: 10 };
const CELLS = [{ x: 11, y: 10 }, { x: 12, y: 10 }, { x: 13, y: 10 }, { x: 12, y: 11 }, { x: 13, y: 9 }];

function ev(category: AbilityFxCategory, over: Partial<AbilityFxEvent> = {}): AbilityFxEvent {
  return {
    kind: "ability", name: "Plain Thing", source: "class", category, from: FROM, to: TO, cells: CELLS,
    impacts: [{ pos: TO, outcome: "hit" }], damageType: "", seed: 1234, ...over,
  };
}

function painted(f: FxFrame): number {
  let n = 0;
  for (const c of f.cells.values()) for (const px of c.sprite.px) if (px !== TRANSPARENT) n++;
  return n;
}

function signature(f: FxFrame): string {
  const cells = [...f.cells.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, c]) => `${k}:${c.alpha}:${Array.from(c.sprite.px).join(",")}`);
  return `${cells.join("|")}#${JSON.stringify(f.wash ?? null)}`;
}

const frames = (e: Effect): FxFrame[] => Array.from({ length: e.ticks }, (_, t) => e.frame(t));

function colours(e: Effect): string {
  const set = new Set<number>();
  for (const f of frames(e)) for (const c of f.cells.values()) for (const px of c.sprite.px) if (px !== TRANSPARENT) set.add(px);
  return [...set].sort((a, b) => a - b).join(",");
}

describe("abilityEffect", () => {
  // If this fails: an effect reads a clock/Math.random, so two redraws of the same tick flicker or tests become flaky.
  it("is deterministic for every category", () => {
    for (const cat of ALL) {
      const a = frames(abilityEffect(ev(cat))).map(signature);
      const b = frames(abilityEffect(ev(cat))).map(signature);
      expect(b, cat).toEqual(a);
    }
  });

  // If this fails: a category is unwired (empty animation), has a wrong id, or its length leaves the 6..14 tick budget.
  it("every category paints something and has a sane id and length", () => {
    for (const cat of ALL) {
      const e = abilityEffect(ev(cat, { name: "Foo" }));
      expect(e.id).toBe("ability:Foo");
      expect(e.ticks).toBeGreaterThanOrEqual(6);
      expect(e.ticks).toBeLessThanOrEqual(14);
      expect(frames(e).some((f) => f.cells.size > 0 || f.wash !== undefined), cat).toBe(true);
    }
  });

  // If this fails: an effect freezes (identical frames every tick) and looks like a static sticker.
  it("changes between ticks", () => {
    for (const cat of ALL) {
      expect(new Set(frames(abilityEffect(ev(cat))).map(signature)).size, cat).toBeGreaterThan(2);
    }
  });

  // If this fails: breath leaks stream particles onto cells outside its cone/line (e.g. through walls) or paints the caster's own cell body.
  it("breath only paints cells in ev.cells or the origin", () => {
    const allowed = new Set([...CELLS, FROM].map((p) => `${p.x},${p.y}`));
    for (const damageType of ["fire", "cold", "lightning", "acid", "poison", "unknown-type"]) {
      const e = abilityEffect(ev("breath", { damageType }));
      for (const f of frames(e)) for (const k of f.cells.keys()) expect(allowed.has(k), `${damageType} ${k}`).toBe(true);
    }
  });

  // If this fails: breath ignores damageType and every dragon looks the same.
  it("breath colour follows damage type", () => {
    expect(colours(abilityEffect(ev("breath", { damageType: "cold" })))).not.toBe(colours(abilityEffect(ev("breath", { damageType: "fire" }))));
  });

  // If this fails: effects leave residue on the map after finishing (the last tick must be near empty compared to the peak).
  it("last tick is much emptier than the peak", () => {
    for (const cat of ALL) {
      const e = abilityEffect(ev(cat));
      const counts = frames(e).map(painted);
      const peak = Math.max(...counts);
      expect(peak, cat).toBeGreaterThan(0);
      expect(counts[e.ticks - 1] ?? Infinity, cat).toBeLessThanOrEqual(peak * 0.2);
    }
  });

  // If this fails: name keywords no longer tint, so "Sneak Attack" and a plain strike are indistinguishable.
  it("known names change colour versus the category default", () => {
    const known: [AbilityFxCategory, string][] = [
      ["strike", "Sneak Attack"], ["smite", "Divine Smite"], ["smite", "Channel Divinity"], ["buff", "Action Surge"],
      ["heal", "Second Wind"], ["heal", "Lay on Hands"], ["shape", "Wild Shape"], ["aura", "Aura of Protection"], ["move", "Misty Step"],
    ];
    for (const [cat, name] of known) {
      expect(colours(abilityEffect(ev(cat, { name }))), name).not.toBe(colours(abilityEffect(ev(cat, { name: "Plain Thing" }))));
    }
  });

  // If this fails: unknown names crash or fall back to something other than the category default colours.
  it("unknown names use the category default", () => {
    expect(colours(abilityEffect(ev("strike", { name: "Zzz" })))).toBe(colours(abilityEffect(ev("strike", { name: "Plain Thing" }))));
  });

  // If this fails: the frame function accepts ticks beyond the effect (a renderer bug would silently draw garbage).
  it("rejects ticks outside the effect", () => {
    const e = abilityEffect(ev("strike"));
    expect(() => e.frame(e.ticks)).toThrow(RangeError);
    expect(() => e.frame(-1)).toThrow(RangeError);
  });

  // If this fails: degenerate events (self-target, empty cells, zero distance) crash instead of animating.
  it("handles from == to and empty cells", () => {
    for (const cat of ALL) {
      const e = abilityEffect(ev(cat, { to: FROM, cells: [], impacts: [] }));
      expect(() => frames(e)).not.toThrow();
    }
  });
});
