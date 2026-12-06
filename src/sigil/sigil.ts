/**
 * Procedural item sigils.
 *
 * One job: derive a deterministic multi-line glyph picture from an item's identity (name, kind, rarity)
 * so every item in the game has its own recognisable emblem. Same input => same output, always.
 */
import { createRng, hashSeed } from "../engine/rng.js";

export type GlyphMode = "unicode" | "ascii";

export interface SigilInput {
  readonly name: string;
  /** Free-form category such as "weapon", "potion", "ring". Different kinds bias the glyph palette. */
  readonly kind: string;
  /** Higher rarity => more complex (larger, denser) sigil. */
  readonly rarity: "common" | "uncommon" | "rare" | "very rare" | "legendary" | "artifact" | "varies";
}

export interface Sigil {
  readonly lines: readonly string[];
  readonly width: number;
  readonly height: number;
  /** Stable 8-hex id of the sigil, usable for caching and color choice. */
  readonly id: string;
}

const UNICODE_PALETTES: Record<string, readonly string[]> = {
  weapon: ["⚔", "†", "╳", "▲", "◆", "╱", "╲", "│", "─", "✦"],
  armor: ["▓", "▒", "░", "■", "◘", "╬", "╫", "╪", "█", "▀"],
  potion: ["◌", "○", "◍", "∘", "°", "•", "◉", "≈", "~", "∴"],
  magic: ["✧", "✦", "✶", "✷", "❖", "◈", "☼", "∞", "⌬", "⍟"],
  default: ["◇", "◆", "○", "●", "□", "■", "△", "▽", "☆", "◈"],
};
const ASCII_PALETTES: Record<string, readonly string[]> = {
  weapon: ["/", "\\", "|", "-", "+", "x", "^", "*", "#", "!"],
  armor: ["#", "=", "%", "H", "M", "W", "[", "]", "O", "0"],
  potion: ["o", "O", ".", ":", "~", "'", "`", "*", "0", "u"],
  magic: ["*", "+", "x", "^", "v", "<", ">", "@", "&", "$"],
  default: ["+", "*", "o", "x", "#", "=", "-", "|", "^", "."],
};

function paletteFor(kind: string, mode: GlyphMode): readonly string[] {
  const k = kind.toLowerCase();
  const table = mode === "unicode" ? UNICODE_PALETTES : ASCII_PALETTES;
  if (/weapon|sword|axe|bow|spear|dagger|staff|wand|rod/.test(k)) return (/staff|wand|rod/.test(k) ? table.magic : table.weapon) as readonly string[];
  if (/armor|shield/.test(k)) return table.armor as readonly string[];
  if (/potion|scroll|oil|poison/.test(k)) return table.potion as readonly string[];
  if (/ring|wondrous|artifact|magic|amulet|cloak|boots/.test(k)) return table.magic as readonly string[];
  return table.default as readonly string[];
}

const RARITY_SIZE: Record<SigilInput["rarity"], number> = {
  common: 3,
  uncommon: 4,
  rare: 5,
  "very rare": 6,
  legendary: 7,
  artifact: 8,
  varies: 4,
};

/**
 * Builds the sigil: a left-right mirrored grid of palette glyphs and blanks, framed by a rarity-dependent border.
 * Pre: name non-empty. Post: all lines have equal display width (every glyph is single-cell wide).
 * Throws Error on an empty name.
 */
export function generateSigil(input: SigilInput, mode: GlyphMode = "unicode"): Sigil {
  if (input.name.trim() === "") throw new Error("sigil requires a non-empty item name");
  const seed = `${input.name.toLowerCase()}|${input.kind.toLowerCase()}|${input.rarity}`;
  const rng = createRng(seed);
  const half = RARITY_SIZE[input.rarity];
  const rows = Math.max(3, Math.ceil(half * 0.8) + 1);
  const palette = paletteFor(input.kind, mode);
  const density = 0.35 + (half - 3) * 0.07;

  const body: string[] = [];
  for (let r = 0; r < rows; r++) {
    const left: string[] = [];
    for (let c = 0; c < half; c++) left.push(rng.next() < density ? rng.pick(palette) : " ");
    body.push([...left, ...mirror(left, mode)].join(""));
  }
  const w = half * 2;
  const frame = frameFor(input.rarity, mode);
  const top = frame.tl + frame.h.repeat(w) + frame.tr;
  const bottom = frame.bl + frame.h.repeat(w) + frame.br;
  const lines = [top, ...body.map((l) => frame.v + l + frame.v), bottom];
  return { lines, width: w + 2, height: lines.length, id: hashSeed(seed).toString(16).padStart(8, "0") };
}

const MIRROR_UNICODE: Record<string, string> = { "╱": "╲", "╲": "╱", "◢": "◣", "◣": "◢" };
const MIRROR_ASCII: Record<string, string> = { "/": "\\", "\\": "/", "<": ">", ">": "<", "[": "]", "]": "[" };

function mirror(left: readonly string[], mode: GlyphMode): string[] {
  const map = mode === "unicode" ? MIRROR_UNICODE : MIRROR_ASCII;
  return [...left].reverse().map((g) => map[g] ?? g);
}

function frameFor(rarity: SigilInput["rarity"], mode: GlyphMode): { tl: string; tr: string; bl: string; br: string; h: string; v: string } {
  if (mode === "ascii") return { tl: "+", tr: "+", bl: "+", br: "+", h: "-", v: "|" };
  switch (rarity) {
    case "common": return { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" };
    case "uncommon": return { tl: "╭", tr: "╮", bl: "╰", br: "╯", h: "─", v: "│" };
    case "rare": return { tl: "┏", tr: "┓", bl: "┗", br: "┛", h: "━", v: "┃" };
    case "very rare": return { tl: "╔", tr: "╗", bl: "╚", br: "╝", h: "═", v: "║" };
    case "legendary":
    case "artifact": return { tl: "╬", tr: "╬", bl: "╬", br: "╬", h: "═", v: "║" };
    case "varies": return { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", v: "│" };
  }
}
