/** Pure key helpers: the Z/X aliases and the movement keys. */
import type { Key } from "ink";
import { describe, expect, it } from "vitest";
import { direction, normalizeKey } from "../../src/ui/keys.js";

const NONE: Key = {
  upArrow: false, downArrow: false, leftArrow: false, rightArrow: false, pageDown: false, pageUp: false, home: false, end: false,
  return: false, escape: false, ctrl: false, shift: false, tab: false, backspace: false, delete: false, meta: false, super: false, hyper: false,
  capsLock: false, numLock: false,
} as Key;

describe("normalizeKey", () => {
  // Bug caught: Z not behaving as Enter.
  it("maps z and Z to return with the input cleared", () => {
    for (const ch of ["z", "Z"]) {
      const n = normalizeKey(ch, NONE);
      expect(n.key.return).toBe(true);
      expect(n.input).toBe("");
    }
  });

  // Bug caught: X not behaving as Esc.
  it("maps x and X to escape with the input cleared", () => {
    for (const ch of ["x", "X"]) {
      const n = normalizeKey(ch, NONE);
      expect(n.key.escape).toBe(true);
      expect(n.input).toBe("");
    }
  });

  // Bug caught: the mapping mutating the shared Key object or touching other letters.
  it("leaves other keys alone and does not mutate the original", () => {
    expect(normalizeKey("a", NONE)).toEqual({ input: "a", key: NONE });
    normalizeKey("z", NONE);
    expect(NONE.return).toBe(false);
  });

  // Bug caught: Ctrl+X / Ctrl+Z chords being turned into back/enter.
  it("does not remap chords", () => {
    const ctrl = { ...NONE, ctrl: true };
    expect(normalizeKey("x", ctrl)).toEqual({ input: "x", key: ctrl });
  });
});

describe("direction", () => {
  // Bug caught: WASD not moving.
  it("maps WASD to the four steps", () => {
    expect(direction("w", NONE)).toEqual([0, -1]);
    expect(direction("a", NONE)).toEqual([-1, 0]);
    expect(direction("s", NONE)).toEqual([0, 1]);
    expect(direction("d", NONE)).toEqual([1, 0]);
  });

  // Bug caught: capital letters (save S) being treated as steps.
  it("ignores capital letters and non-movement keys", () => {
    expect(direction("S", NONE)).toBeNull();
    expect(direction("q", NONE)).toBeNull();
  });
});
