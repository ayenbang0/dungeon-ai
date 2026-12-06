/** Direction keys: arrows, the number row/numpad as a compass (7 8 9 / 4 6 / 1 2 3), and Home/PgUp/End/PgDn for diagonals. */
import type { Key } from "ink";

const DIGITS: Record<string, [number, number]> = {
  "1": [-1, 1], "2": [0, 1], "3": [1, 1], "4": [-1, 0], "6": [1, 0], "7": [-1, -1], "8": [0, -1], "9": [1, -1],
};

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
