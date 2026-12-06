/**
 * Look and feel shared by every screen: glyph sets for --ascii and Unicode terminals, named colours only (Windows cmd and
 * PowerShell render the 16 ANSI names reliably), HP bars, and small text helpers. No escape codes are written here; Ink does that.
 */
import type { TerrainKind } from "../engine/environment.js";
import type { Msg } from "../game/state.js";

export type BorderName = "round" | "single" | "classic" | "double" | "bold";

export interface Glyphs {
  ascii: boolean;
  border: BorderName;
  heavyBorder: BorderName;
  pc: string;
  stairs: string;
  treasure: string;
  trap: string;
  corpse: string;
  cursor: string;
  barFull: string;
  barEmpty: string;
  bullet: string;
  pointer: string;
  light: string;
  dark: string;
  ellipsis: string;
  spinner: readonly string[];
}

export const UNICODE_GLYPHS: Glyphs = {
  ascii: false, border: "round", heavyBorder: "double", pc: "@", stairs: ">", treasure: "$", trap: "^", corpse: "%", cursor: "X",
  barFull: "█", barEmpty: "░", bullet: "•", pointer: "›", light: "☼", dark: "☾", ellipsis: "…",
  spinner: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
};

export const ASCII_GLYPHS: Glyphs = {
  ascii: true, border: "classic", heavyBorder: "classic", pc: "@", stairs: ">", treasure: "$", trap: "^", corpse: "%", cursor: "X",
  barFull: "#", barEmpty: "-", bullet: "*", pointer: ">", light: "*", dark: "o", ellipsis: "...",
  spinner: ["|", "/", "-", "\\"],
};

export const glyphsFor = (ascii: boolean): Glyphs => (ascii ? ASCII_GLYPHS : UNICODE_GLYPHS);

/** Ink colour names (the ANSI 16), safe on every Windows console. */
export type Color = "black" | "red" | "green" | "yellow" | "blue" | "magenta" | "cyan" | "white" | "gray"
  | "redBright" | "greenBright" | "yellowBright" | "blueBright" | "magentaBright" | "cyanBright" | "whiteBright";

export const TERRAIN_COLOR: Record<TerrainKind, Color> = {
  floor: "white", wall: "white", pillar: "white", boulder: "yellow", tree: "green", statue: "whiteBright",
  "door-closed": "yellow", "door-open": "yellow", rubble: "yellow", mud: "yellow", "shallow-water": "cyan", "deep-water": "blue",
  pit: "magenta", lava: "redBright", fire: "yellowBright", fog: "white", foliage: "green", ice: "cyanBright", furniture: "yellow",
  brazier: "redBright", web: "whiteBright",
};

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
