/**
 * Eight-way compass words between map cells. One job: say which way `to` lies from `from` (screen convention: north is up, -y).
 */
import { type Pos, distanceFeet } from "./environment.js";

const COMPASS_8 = ["east", "south-east", "south", "south-west", "west", "north-west", "north", "north-east"] as const;

/**
 * Eight-way compass word from `from` to `to` (north is up, -y; east is right, +x).
 * Pre: none. Post: "here" for the same cell, else one of the eight compass words. Throws: never.
 */
export function bearing(from: Pos, to: Pos): string {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return "here";
  const i = ((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8;
  return COMPASS_8[i] as string;
}

/** "35 ft north-east" (Chebyshev feet, compass word), or "right here" for the same cell. */
export const placeFrom = (from: Pos, to: Pos): string => (from.x === to.x && from.y === to.y ? "right here" : `${distanceFeet(from, to)} ft ${bearing(from, to)}`);
