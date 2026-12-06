/**
 * Terminal look: colours per map tone and the glyph-mode switch.
 *
 * One job: decide ascii vs unicode and colour vs monochrome once, from the environment, and map tones to Ink colours.
 */
import type { Tone } from "./mapView.js";

/** Display preferences resolved from the environment. */
export interface Look {
  /** Draw with plain ASCII only (older consoles, screen readers). */
  readonly ascii: boolean;
  /** Never emit colour. */
  readonly mono: boolean;
}

/**
 * Reads DUNGEON_ASCII and NO_COLOR (any non-empty value except "0" turns the flag on).
 * Pre: env is a process.env-like record. Post: pure function of its input.
 */
export function lookFromEnv(env: Readonly<Record<string, string | undefined>>): Look {
  const on = (k: string): boolean => (env[k] ?? "") !== "" && env[k] !== "0";
  return { ascii: on("DUNGEON_ASCII"), mono: on("NO_COLOR") };
}

const TONE_COLOR: Record<Tone, string | undefined> = {
  blank: undefined,
  remembered: "gray",
  floor: "white",
  wall: "gray",
  door: "yellow",
  hazard: "red",
  water: "blue",
  treasure: "yellowBright",
  stairs: "cyanBright",
  hero: "greenBright",
  ally: "green",
  foe: "redBright",
  dead: "gray",
  cursor: "magentaBright",
  reach: "cyan",
};

/** Ink colour for a tone, or undefined in monochrome mode or for tones with no colour. */
export function toneColor(tone: Tone, look: Look): string | undefined {
  return look.mono ? undefined : TONE_COLOR[tone];
}

/** Colour for an HP fraction: green above half, yellow above a quarter, red below. Undefined in monochrome mode. */
export function hpColor(current: number, max: number, look: Look): string | undefined {
  if (look.mono) return undefined;
  const f = max > 0 ? current / max : 0;
  return f > 0.5 ? "green" : f > 0.25 ? "yellow" : "red";
}

/** Smallest terminal the UI lays out in; anything smaller shows a resize notice instead of a broken screen. */
export const MIN_COLS = 60;
export const MIN_ROWS = 22;
