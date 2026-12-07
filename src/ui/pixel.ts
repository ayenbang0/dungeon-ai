/**
 * Pixel buffers for the terminal. One job: hold small RGB pixel images, transform them (blit, tint, darken, outline, 2x downsample)
 * and turn them into runs of half-block text ("▀": foreground = top pixel, background = bottom pixel) that Ink can draw in truecolor.
 * One terminal column x one row is therefore 1 x 2 square pixels. A fixed 32-colour 16-bit style palette keeps every sprite in one
 * consistent look (light comes from the top-left: highlights top-left, shadows bottom-right).
 */
import type { Color } from "./theme.js";

/** A packed 0xRRGGBB colour, or TRANSPARENT. */
export type Rgb = number;
export const TRANSPARENT: Rgb = -1;

/** One run of equally coloured terminal cells (see `toSegments`). */
export interface Segment { text: string; color: Color; bg?: Color; dim?: boolean; bold?: boolean; inverse?: boolean }

/** A palette key: one character of PALETTE_KEYS. "." is reserved for transparent in sprite rows. */
export const PALETTE: Readonly<Record<string, Rgb>> = {
  // DawnBringer-16 core
  k: 0x140c1c, n: 0x442434, b: 0x30346d, g: 0x4e4a4e, r: 0x854c30, f: 0x346524, R: 0xd04648, s: 0x757161,
  B: 0x597dce, o: 0xd27d2c, S: 0x8595a1, l: 0x6daa2c, p: 0xd2aa99, c: 0x6dc2ca, y: 0xdad45e, w: 0xdeeed6,
  // extras: black, slate greys, browns, greens, water, magic
  K: 0x000000, d: 0x2a2f3a, m: 0x5a5f6a, h: 0xa3a7b2, t: 0x3b2a1e, e: 0xa0663a, E: 0xc99a5b, j: 0x1f4a2b,
  G: 0x8fd14f, a: 0x1d2e5c, i: 0xb8e0f0, P: 0x8b4fa8, q: 0xc06ad0, x: 0xf2a65a, Y: 0xfff3a8, v: 0x4a7a4a,
};
export const PALETTE_KEYS: string = Object.keys(PALETTE).join("");

/** Sprite-row characters that are recoloured per instance (skin, hair, cloth, body tints) instead of fixed palette colours. */
export const SLOT_KEYS = "12345678";

/** A rectangular pixel image, row-major, `px[y * w + x]`. */
export interface PixelBuf { readonly w: number; readonly h: number; readonly px: Int32Array }

export const newBuf = (w: number, h: number, fill: Rgb = TRANSPARENT): PixelBuf => ({ w, h, px: new Int32Array(w * h).fill(fill) });
export const cloneBuf = (b: PixelBuf): PixelBuf => ({ w: b.w, h: b.h, px: b.px.slice() });

export const channels = (c: Rgb): [number, number, number] => [(c >> 16) & 255, (c >> 8) & 255, c & 255];
export const rgb = (r: number, g: number, b: number): Rgb => (clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b);
const clamp255 = (n: number): number => Math.max(0, Math.min(255, Math.round(n)));
export const hex = (c: Rgb): Color => `#${c.toString(16).padStart(6, "0")}`;

/** Perceived brightness 0..255. */
export const luma = (c: Rgb): number => { const [r, g, b] = channels(c); return 0.299 * r + 0.587 * g + 0.114 * b; };

/** Blend `a` toward `b` by `t` (0 keeps a, 1 gives b). */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const [ar, ag, ab] = channels(a);
  const [br, bg, bb] = channels(b);
  return rgb(ar + (br - ar) * t, ag + (bg - ag) * t, ab + (bb - ab) * t);
}
/** Multiply brightness by `f` (below 1 darkens, above 1 lightens). */
export function shade(c: Rgb, f: number): Rgb { const [r, g, b] = channels(c); return rgb(r * f, g * f, b * f); }
/** Move toward grey by `amount` (0 keeps the colour, 1 is fully grey). */
export function desaturate(c: Rgb, amount: number): Rgb { const l = luma(c); return mix(c, rgb(l, l, l), amount); }

/**
 * Builds a buffer from sprite rows. Pre: rows are non-empty and equally long; "." is transparent; every other character is a key of
 * `colors`. Throws Error on a ragged sprite or an unknown key (a typo in a sprite must crash, not draw wrongly).
 */
export function fromRows(rows: readonly string[], colors: Readonly<Record<string, Rgb>>): PixelBuf {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  if (h === 0 || w === 0) throw new Error("sprite has no pixels");
  const b = newBuf(w, h);
  rows.forEach((row, y) => {
    if (row.length !== w) throw new Error(`sprite row ${y} is ${row.length} wide, expected ${w}`);
    for (let x = 0; x < w; x++) {
      const ch = row[x] as string;
      if (ch === ".") continue;
      const c = colors[ch];
      if (c === undefined) throw new Error(`sprite uses unknown colour key "${ch}"`);
      b.px[y * w + x] = c;
    }
  });
  return b;
}

/** Draws `src` over `dst` at (dx, dy); transparent source pixels leave `dst` alone; anything outside `dst` is clipped. Mutates dst. */
export function blit(dst: PixelBuf, src: PixelBuf, dx: number, dy: number): void {
  for (let y = 0; y < src.h; y++) {
    const ty = y + dy;
    if (ty < 0 || ty >= dst.h) continue;
    for (let x = 0; x < src.w; x++) {
      const tx = x + dx;
      if (tx < 0 || tx >= dst.w) continue;
      const c = src.px[y * src.w + x] as number;
      if (c !== TRANSPARENT) dst.px[ty * dst.w + tx] = c;
    }
  }
}

/** Applies `f` to every opaque pixel, returning a new buffer. */
export function mapBuf(b: PixelBuf, f: (c: Rgb) => Rgb): PixelBuf {
  const out = newBuf(b.w, b.h);
  for (let i = 0; i < b.px.length; i++) { const c = b.px[i] as number; out.px[i] = c === TRANSPARENT ? TRANSPARENT : f(c); }
  return out;
}
export const darkenBuf = (b: PixelBuf, f: number): PixelBuf => mapBuf(b, (c) => shade(c, f));
export const desaturateBuf = (b: PixelBuf, amount: number): PixelBuf => mapBuf(b, (c) => desaturate(c, amount));
export const tintBuf = (b: PixelBuf, color: Rgb, t: number): PixelBuf => mapBuf(b, (c) => mix(c, color, t));

/** Adds a 1px outline of `color` on every transparent pixel that touches an opaque one (4-neighbourhood), inside the buffer's bounds. */
export function outline(b: PixelBuf, color: Rgb): PixelBuf {
  const out = cloneBuf(b);
  const opaque = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < b.w && y < b.h && b.px[y * b.w + x] !== TRANSPARENT;
  for (let y = 0; y < b.h; y++) for (let x = 0; x < b.w; x++) {
    if (b.px[y * b.w + x] !== TRANSPARENT) continue;
    if (opaque(x - 1, y) || opaque(x + 1, y) || opaque(x, y - 1) || opaque(x, y + 1)) out.px[y * b.w + x] = color;
  }
  return out;
}

/** Grows the silhouette by one pixel in `color` (same neighbourhood as `outline`); used to make big creatures fill their cell. */
export const dilate = outline;

/** The most common colour among `cs` (transparent excluded); ties go to the darkest so outlines and shadows survive shrinking. */
function majority(cs: readonly Rgb[]): Rgb {
  let best = TRANSPARENT, bestN = 0;
  for (const c of cs) {
    if (c === TRANSPARENT) continue;
    let n = 0;
    for (const d of cs) if (d === c) n++;
    if (n > bestN || (n === bestN && luma(c) < luma(best))) { best = c; bestN = n; }
  }
  return best;
}

/**
 * Terminal rows for a buffer that may be transparent (item icons, logos): like `toSegments`, but a fully transparent pair renders as
 * an uncoloured space and a half-transparent pair as a space/block in the opaque colour. Pre: even height.
 */
export function iconSegments(b: PixelBuf): Segment[][] {
  if (b.h % 2 !== 0) throw new Error(`half-block rendering needs an even height, got ${b.h}`);
  const rows: Segment[][] = [];
  for (let r = 0; r < b.h / 2; r++) {
    const row: Segment[] = [];
    let cur: Segment | null = null;
    const push = (text: string, color?: Color, bg?: Color): void => {
      if (cur && cur.color === color && cur.bg === bg) cur.text += text;
      else { cur = { text, ...(color ? { color } : { color: "white" }), ...(bg ? { bg } : {}) }; row.push(cur); }
    };
    for (let x = 0; x < b.w; x++) {
      const top = b.px[2 * r * b.w + x] as number;
      const bottom = b.px[(2 * r + 1) * b.w + x] as number;
      if (top === TRANSPARENT && bottom === TRANSPARENT) push(" ");
      else if (top === TRANSPARENT) push(" ", undefined, hex(bottom));
      else if (bottom === TRANSPARENT) push("▀", hex(top));
      else if (top === bottom) push(" ", undefined, hex(bottom));
      else push("▀", hex(top), hex(bottom));
    }
    rows.push(row);
  }
  return rows;
}

/**
 * Halves a buffer with a 2x2 majority vote. A fully opaque buffer stays opaque; with transparency, an output pixel is opaque when at
 * least two of its four source pixels are. Pre: even width and height. Post: result is (w/2) x (h/2).
 */
export function downsample2x(b: PixelBuf): PixelBuf {
  if (b.w % 2 !== 0 || b.h % 2 !== 0) throw new Error(`cannot halve a ${b.w}x${b.h} buffer`);
  const out = newBuf(b.w / 2, b.h / 2);
  for (let y = 0; y < out.h; y++) for (let x = 0; x < out.w; x++) {
    const i = 2 * y * b.w + 2 * x;
    const cs = [b.px[i] as number, b.px[i + 1] as number, b.px[i + b.w] as number, b.px[i + b.w + 1] as number];
    const opaque = cs.filter((c) => c !== TRANSPARENT).length;
    if (opaque === 4 || opaque >= 2) out.px[y * out.w + x] = majority(cs);
  }
  return out;
}

/**
 * Terminal rows for an opaque buffer: row r joins pixel rows 2r (foreground of "▀") and 2r+1 (its background). Runs of identical
 * cells merge so the Ink tree stays small. Pre: opaque everywhere, even height. Throws Error otherwise.
 */
export function toSegments(b: PixelBuf): Segment[][] {
  if (b.h % 2 !== 0) throw new Error(`half-block rendering needs an even height, got ${b.h}`);
  const rows: Segment[][] = [];
  for (let r = 0; r < b.h / 2; r++) {
    const row: Segment[] = [];
    let cur: Segment | null = null;
    for (let x = 0; x < b.w; x++) {
      const top = b.px[2 * r * b.w + x] as number;
      const bottom = b.px[(2 * r + 1) * b.w + x] as number;
      if (top === TRANSPARENT || bottom === TRANSPARENT) throw new Error("cannot draw a transparent pixel; composite onto a background first");
      const solid = top === bottom;
      const ch = solid ? " " : "▀";
      const fg = hex(top);
      const bg = hex(bottom);
      if (cur && cur.bg === bg && (solid ? cur.text.startsWith(" ") : cur.color === fg && cur.text.startsWith("▀"))) cur.text += ch;
      else { cur = { text: ch, color: solid ? bg : fg, bg }; row.push(cur); }
    }
    rows.push(row);
  }
  return rows;
}

/** A deterministic hash of integers to 0..2^32-1 (cell variation, tints); same inputs always give the same output. */
export function hash2(a: number, b: number, c = 0): number {
  let h = Math.imul(a | 0, 0x9e3779b1) ^ Math.imul(b | 0, 0x85ebca6b) ^ Math.imul(c | 0, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return (h ^ (h >>> 15)) >>> 0;
}

/** FNV-1a hash of a string. */
export function hashString(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
