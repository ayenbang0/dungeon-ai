/** Direction keys: arrows, W/A/S/D, the number row/numpad as a compass (7 8 9 / 4 6 / 1 2 3), and Home/PgUp/End/PgDn for diagonals. */
import type { Key } from "ink";

const DIGITS: Record<string, [number, number]> = {
  w: [0, -1], a: [-1, 0], s: [0, 1], d: [1, 0],
  "1": [-1, 1], "2": [0, 1], "3": [1, 1], "4": [-1, 0], "6": [1, 0], "7": [-1, -1], "8": [0, -1], "9": [1, -1],
};

/**
 * Z is Enter and X is Escape (back) on every screen, so one hand can drive the game next to WASD.
 * Pre: `input`/`key` come from Ink's useInput. Post: returns the pair unchanged unless `input` is exactly z/Z (then `key.return`
 * is set) or x/X (then `key.escape` is set); a mapped key has `input` cleared and a copied Key (the original is not mutated).
 * Ctrl/meta chords are not remapped. Throws: never.
 */
export function normalizeKey(input: string, key: Key): { input: string; key: Key } {
  if (key.ctrl || key.meta) return { input, key };
  if (input === "z" || input === "Z") return { input: "", key: { ...key, return: true } };
  if (input === "x" || input === "X") return { input: "", key: { ...key, escape: true } };
  return { input, key };
}

/**
 * The (dx, dy) step for a movement key, or null. Pre: input/key from useInput. Post: arrows, WASD, Home/PgUp/End/PgDn and
 * the digit compass map to unit steps (diagonals included); every other key gives null. Throws: never.
 */
export function direction(input: string, key: Key): [number, number] | null {
  if (key.upArrow) return [0, -1];
  if (key.downArrow) return [0, 1];
  if (key.leftArrow) return [-1, 0];
  if (key.rightArrow) return [1, 0];
  if (key.home) return [-1, -1];
  if (key.pageUp) return [1, -1];
  if (key.end) return [-1, 1];
  if (key.pageDown) return [1, 1];
  return DIGITS[input] ?? null;
}
