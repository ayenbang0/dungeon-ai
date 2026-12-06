import { describe, expect, it } from "vitest";
import type { RollEvent } from "../src/engine/combat.js";
import { MAX_REELS, dieLines, frameAt, planRoll } from "../src/ui/diceAnim.js";

const ev = (o: Partial<RollEvent> = {}): RollEvent => ({
  kind: "attack", label: "x", sides: 20, dice: [14], kept: [14], modifier: 5, total: 19, outcome: "hit", ...o,
});

describe("diceAnim", () => {
  // If this fails: the animation can end on a face or total that differs from the real roll (a lie about the outcome).
  it("ends exactly on the real dice, total and verdict", () => {
    const e = ev();
    const f = frameAt(planRoll(e), 10_000);
    expect(f.done).toBe(true);
    expect(f.reels.map((r) => r.face)).toEqual([14]);
    expect(f.totalShown).toBe(19);
    expect(f.verdict).toBe("HIT");
  });

  // If this fails: the roll is instantaneous again instead of tumbling.
  it("is not finished at tick 0 and shows no total or verdict yet", () => {
    const f = frameAt(planRoll(ev()), 0);
    expect(f.done).toBe(false);
    expect(f.reels[0]?.locked).toBe(false);
    expect(f.totalShown).toBeNull();
    expect(f.verdict).toBeNull();
  });

  // If this fails: tumbling faces can fall outside 1..sides, or never change (no spinning feel).
  it("tumbling faces stay in range and change over time", () => {
    const plan = planRoll(ev({ sides: 6, dice: [3], kept: [3], total: 8, modifier: 5 }));
    const seen = new Set<number>();
    for (let t = 0; t < 10; t++) {
      const face = frameAt(plan, t, 1).reels[0]?.face as number;
      expect(face).toBeGreaterThanOrEqual(1);
      expect(face).toBeLessThanOrEqual(6);
      seen.add(face);
    }
    expect(seen.size).toBeGreaterThan(2);
  });

  // If this fails: dice lock simultaneously, losing the slot-machine reveal order.
  it("locks dice left to right", () => {
    const plan = planRoll(ev({ sides: 6, dice: [1, 2, 3], kept: [1, 2, 3], total: 6, modifier: 0, kind: "damage", outcome: "info" }));
    const lockTicks = plan.reels.map((r) => r.lockTick);
    expect([...lockTicks].sort((a, b) => a - b)).toEqual(lockTicks);
    expect(new Set(lockTicks).size).toBe(3);
  });

  // If this fails: advantage/disadvantage does not show which die was discarded.
  it("marks the discarded die under advantage", () => {
    const f = frameAt(planRoll(ev({ dice: [7, 18], kept: [18], mode: "advantage", total: 23 })), 10_000);
    expect(f.reels.map((r) => r.dropped)).toEqual([true, false]);
  });

  // If this fails: duplicate dice values (e.g. [5,5]) mark both or neither as dropped.
  it("drops exactly one die when both show the same number", () => {
    const f = frameAt(planRoll(ev({ dice: [5, 5], kept: [5], mode: "disadvantage", total: 10 })), 10_000);
    expect(f.reels.filter((r) => r.dropped)).toHaveLength(1);
  });

  // If this fails: huge damage rolls (e.g. 20d6) draw dozens of reels and overflow the panel.
  it("collapses many dice into one pile reel with the right sum", () => {
    const dice = Array.from({ length: MAX_REELS + 4 }, (_, i) => (i % 6) + 1);
    const sum = dice.reduce((a, b) => a + b, 0);
    const f = frameAt(planRoll(ev({ kind: "damage", sides: 6, dice, kept: dice, modifier: 0, total: sum, outcome: "info" })), 10_000);
    expect(f.reels).toHaveLength(1);
    expect(f.reels[0]?.face).toBe(sum);
  });

  // If this fails: a flat number (no dice) crashes or never completes.
  it("handles a flat number with no dice", () => {
    const f = frameAt(planRoll(ev({ sides: 0, dice: [], kept: [], modifier: 4, total: 4, outcome: "info" })), 10_000);
    expect(f.reels).toEqual([]);
    expect(f.totalShown).toBe(4);
    expect(f.done).toBe(true);
  });

  // If this fails: the same seed gives different tumbles (replays and snapshot tests become flaky).
  it("is deterministic per seed", () => {
    const plan = planRoll(ev());
    expect(frameAt(plan, 5, 9)).toEqual(frameAt(plan, 5, 9));
  });

  // If this fails: dice change width as digits change, making the layout jitter.
  it("draws fixed-width dice in unicode and ascii", () => {
    for (const ascii of [true, false]) {
      const widths = new Set<number>();
      for (const face of [1, 9, 10, 20]) for (const l of dieLines(face, { ascii })) widths.add(l.length);
      expect(widths.size).toBe(1);
    }
    expect(dieLines(7, { ascii: true }).join("")).toMatch(/^[\x20-\x7e]+$/);
  });
});
