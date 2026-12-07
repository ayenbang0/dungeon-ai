/**
 * Look and feel shared by every screen: Ink chrome (borders, bars, bullets), small text helpers, and named colours plus
 * truecolor hex strings ("#rrggbb") produced by the pixel pipeline. No escape codes are written here; Ink does that.
 */
import type { Msg } from "../game/state.js";

export type BorderName = "round" | "single" | "classic" | "double" | "bold";

/** Chrome glyphs for panels and lists. The map itself is pixel art now (see ui/pixel.ts); nothing here draws terrain or tokens. */
export interface Glyphs {
  border: BorderName;
  heavyBorder: BorderName;
  barFull: string;
  barEmpty: string;
  bullet: string;
  pointer: string;
  light: string;
  dark: string;
  ellipsis: string;
  spinner: readonly string[];
}

export const GLYPHS: Glyphs = {
  border: "round", heavyBorder: "double",
  barFull: "█", barEmpty: "░", bullet: "•", pointer: "›", light: "☼", dark: "☾", ellipsis: "…",
  spinner: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
};

/** Ink colour names (the ANSI 16, safe on every Windows console) plus truecolor hex strings from the pixel pipeline. */
export type Color = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" | "gray"
  | "redBright" | "greenBright" | "yellowBright" | "blueBright" | "magentaBright" | "cyanBright" | "whiteBright" | `#${string}`;

export const MSG_COLOR: Record<Msg["kind"], Color> = {
  info: "white", good: "green", bad: "red", gm: "magentaBright", loot: "yellow", combat: "cyan", warn: "yellowBright",
};

/** "[█████░░░] 12/20" style bar; colour by fraction. */
export function hpBar(cur: number, max: number, width: number, g: Glyphs): { bar: string; color: Color } {
  const w = Math.max(1, width);
  const frac = max > 0 ? Math.max(0, Math.min(1, cur / max)) : 0;
  const full = cur > 0 ? Math.max(1, Math.round(frac * w)) : 0;
  return { bar: g.barFull.repeat(full) + g.barEmpty.repeat(w - full), color: frac > 0.5 ? "green" : frac > 0.25 ? "yellow" : "red" };
}

/** Cuts `s` to `n` columns with an ellipsis. */
export function clip(s: string, n: number, g?: Glyphs): string {
  if (n <= 0) return "";
  if (s.length <= n) return s;
  const e = g?.ellipsis ?? "…";
  return n <= e.length ? s.slice(0, n) : s.slice(0, n - e.length) + e;
}

/** Word-wraps `text` to `width` columns (long words are split). */
export function wrap(text: string, width: number): string[] {
  const w = Math.max(4, width);
  const out: string[] = [];
  for (const para of text.split("\n")) {
    let line = "";
    for (const word0 of para.split(/\s+/).filter(Boolean)) {
      let word = word0;
      while (word.length > w) {
        if (line) { out.push(line); line = ""; }
        out.push(word.slice(0, w));
        word = word.slice(w);
      }
      if (!line) line = word;
      else if (line.length + 1 + word.length <= w) line += ` ${word}`;
      else { out.push(line); line = word; }
    }
    out.push(line);
  }
  return out;
}

export const signed = (n: number): string => (n >= 0 ? `+${n}` : String(n));

/** In-world clock "Day 1, 08:15" from seconds since the descent began at 08:00. */
export function clock(seconds: number): string {
  const t = seconds + 8 * 3600;
  const day = Math.floor(t / 86400) + 1;
  const h = Math.floor((t % 86400) / 3600);
  const m = Math.floor((t % 3600) / 60);
  return `Day ${day}, ${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export const MIN_COLUMNS = 80;
export const MIN_ROWS = 24;

const BOOK_SHORT: Readonly<Record<string, string>> = {
  "player-s-handbook": "PHB", "dungeon-master-s-guide": "DMG", "monster-manual": "MM", "xanathar-s-guide-to-everything": "XGtE",
  "tasha-s-cauldron-of-everything": "TCoE", "volo-s-guide-to-monsters": "VGtM", "mordenkainen-s-tome-of-foes": "MToF",
  "sword-coast-adventurer-s-guide": "SCAG", "elemental-evil-player-s-companion": "EEPC", "guildmasters-guide-to-ravnica": "GGtR",
  "wayfinders-guide-to-eberron": "WGtE", "the-tortle-package": "TTP", "ancestral-weapons-final-v1-2": "AW", "lost-mine-of-phandelver": "LMoP",
  "tomb-of-annihilation": "ToA", "tyranny-of-dragons-hoard-of-the-dragon-queen": "HotDQ", "tyranny-of-dragons-the-rise-of-tiamat": "RoT",
  "waterdeep-dragon-heist": "WDH", "the-wild-sheep-chase-v2": "TWSC",
};

/** The usual abbreviation of a source book ("PHB", "XGtE"); unknown ids fall back to their initials. */
export function bookShort(id: string): string {
  return BOOK_SHORT[id] ?? id.split("-").filter((w) => w.length > 2).map((w) => (w[0] ?? "").toUpperCase()).join("");
}
