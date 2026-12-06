import { describe, expect, it } from "vitest";
import { createRng, hashSeed } from "../src/engine/rng.js";
import { averageDice, critDice, parseDice, roll, rollD20 } from "../src/engine/dice.js";
import { generateSigil } from "../src/sigil/sigil.js";

describe("rng", () => {
  // If this fails: saves/combat replays diverge from the same seed
  it("same seed gives the same stream", () => {
    const a = createRng("x"), b = createRng("x");
    expect([a.next(), a.next(), a.next()]).toEqual([b.next(), b.next(), b.next()]);
  });
  // If this fails: state restore cannot resume a saved game mid-stream
  it("restoring state continues the stream", () => {
    const a = createRng("y");
    a.next();
    const b = createRng(a.state);
    expect(b.next()).toBe(a.next());
  });
  // If this fails: dice can roll out of range
  it("int is inclusive on both ends and rejects bad ranges", () => {
    const r = createRng("z");
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) seen.add(r.int(1, 4));
    expect([...seen].sort()).toEqual([1, 2, 3, 4]);
    expect(() => r.int(5, 1)).toThrow(RangeError);
    expect(() => r.int(1.5, 2)).toThrow(RangeError);
  });
  // If this fails: pick on empty silently returns undefined
  it("pick throws on empty", () => expect(() => createRng(1).pick([])).toThrow(RangeError));
  // If this fails: similar seeds collide
  it("hash differs for near seeds", () => expect(hashSeed("a1")).not.toBe(hashSeed("a2")));
});

describe("dice", () => {
  // If this fails: stat-block damage strings are misread
  it("parses dice, flat and modifiers", () => {
    expect(parseDice("8d6")).toEqual({ count: 8, sides: 6, modifier: 0 });
    expect(parseDice("1d8+3")).toEqual({ count: 1, sides: 8, modifier: 3 });
    expect(parseDice("2d6-1")).toEqual({ count: 2, sides: 6, modifier: -1 });
    expect(parseDice("7")).toEqual({ count: 0, sides: 0, modifier: 7 });
  });
  // If this fails: garbage dice are accepted
  it("rejects invalid expressions", () => {
    for (const bad of ["", "d6", "0d6", "2d0", "2d6+", "5+3", "1001d6", "abc"]) expect(() => parseDice(bad)).toThrow();
  });
  // If this fails: totals do not match rolls
  it("roll total equals sum plus modifier and stays in range", () => {
    const r = createRng("t");
    for (let i = 0; i < 200; i++) {
      const res = roll("3d6+2", r);
      expect(res.rolls).toHaveLength(3);
      expect(res.total).toBe(res.rolls.reduce((a, b) => a + b, 0) + 2);
      expect(res.total).toBeGreaterThanOrEqual(5);
      expect(res.total).toBeLessThanOrEqual(20);
    }
  });
  // If this fails: advantage/disadvantage keep the wrong die
  it("d20 advantage keeps max, disadvantage keeps min", () => {
    for (let i = 0; i < 100; i++) {
      const adv = rollD20(createRng(`a${i}`), "advantage");
      const dis = rollD20(createRng(`a${i}`), "disadvantage");
      expect(adv.kept).toBe(Math.max(...adv.dice));
      expect(dis.kept).toBe(Math.min(...dis.dice));
    }
  });
  // If this fails: crits double the flat bonus (a 5e rules error)
  it("crit doubles dice but not the modifier", () => {
    expect(critDice("2d6+3")).toBe("4d6+3");
    expect(critDice("1d8")).toBe("2d8");
    expect(critDice("5")).toBe("5");
  });
  // If this fails: average disagrees with printed stat blocks (e.g. 2d6+2 = 9)
  it("averages as in stat blocks", () => {
    expect(averageDice("2d6+2")).toBe(9);
    expect(averageDice("1d8+4")).toBe(8);
    expect(averageDice("18d12+36")).toBe(153);
  });
});

describe("sigil", () => {
  const sword = { name: "Flame Tongue", kind: "weapon", rarity: "rare" } as const;
  // If this fails: an item's emblem changes between runs
  it("is deterministic", () => expect(generateSigil(sword)).toEqual(generateSigil(sword)));
  // If this fails: different items share an identical emblem too often
  it("differs across items", () => {
    const ids = new Set(["Flame Tongue", "Frost Brand", "Sun Blade", "Vorpal Sword", "Dwarven Thrower", "Defender"].map((name) => generateSigil({ ...sword, name }).id));
    expect(ids.size).toBe(6);
  });
  // If this fails: panels misalign because lines have unequal widths
  it("is rectangular in both modes", () => {
    for (const mode of ["unicode", "ascii"] as const) {
      const s = generateSigil(sword, mode);
      expect(s.lines).toHaveLength(s.height);
      for (const l of s.lines) expect([...l]).toHaveLength(s.width);
    }
  });
  // If this fails: --ascii output contains non-ASCII
  it("ascii mode is pure ASCII", () => {
    const s = generateSigil({ name: "Ring of Mind Shielding", kind: "ring", rarity: "uncommon" }, "ascii");
    for (const l of s.lines) expect(/^[\x20-\x7e]*$/.test(l)).toBe(true);
  });
  // If this fails: rarity does not scale sigil size
  it("rarer items are bigger", () => {
    const small = generateSigil({ ...sword, rarity: "common" });
    const big = generateSigil({ ...sword, rarity: "artifact" });
    expect(big.width).toBeGreaterThan(small.width);
  });
  // If this fails: empty names accepted
  it("rejects empty name", () => expect(() => generateSigil({ ...sword, name: " " })).toThrow());
});
