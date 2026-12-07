/**
 * Small drawing helpers shared by every effect module. One job: build FxFrames from per-cell particles without each effect
 * re-implementing cell keys, clipping, deterministic noise and colour ramps.
 */
import { type Pos, posKey } from "../../engine/environment.js";
import { type PixelBuf, type Rgb, TRANSPARENT, hash2, mix, newBuf } from "../pixel.js";
import type { FxCell, FxFrame } from "./types.js";

/** Cell sprite edge in pixels (matches the terrain sprites). */
export const CELL = 8;

/** Deterministic noise in [0, 1) from a seed and up to two integers. Same inputs => same value. */
export const noise = (seed: number, a: number, b = 0): number => hash2(seed | 0, a, b) / 4294967296;

/** Linear interpolation. */
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Clamp to [0, 1]. */
export const clamp01 = (t: number): number => Math.min(1, Math.max(0, t));

/** Eases 0..1 slowly at both ends. */
export const smooth = (t: number): number => { const c = clamp01(t); return c * c * (3 - 2 * c); };

/** Mutable collector for one frame's cell overlays. */
export class FrameBuilder {
  readonly cells = new Map<string, FxCell>();
  private wash: FxFrame["wash"];

  /** Whole-viewport tint; the strongest `alpha` wins when called repeatedly. */
  setWash(color: Rgb, alpha: number): void {
    if (alpha <= 0) return;
    if (!this.wash || alpha > this.wash.alpha) this.wash = { color, alpha: clamp01(alpha) };
  }

  /** The 8x8 overlay of cell `p`, created blank on first use (all TRANSPARENT, alpha 1). */
  buf(p: Pos, alpha = 1): PixelBuf {
    const k = posKey(p);
    const hit = this.cells.get(k);
    if (hit) return hit.sprite;
    const sprite = newBuf(CELL, CELL);
    this.cells.set(k, { sprite, alpha });
    return sprite;
  }

  /** Sets overlay alpha for a cell (creates it blank if needed); the larger alpha wins. */
  alpha(p: Pos, alpha: number): void {
    this.buf(p, alpha);
    const k = posKey(p);
    const c = this.cells.get(k) as FxCell;
    if (alpha > c.alpha) this.cells.set(k, { sprite: c.sprite, alpha: clamp01(alpha) });
  }

  /** Paints one pixel (px, py in 0..7) of cell `p`; out-of-range pixels are ignored. */
  dot(p: Pos, px: number, py: number, color: Rgb, alpha = 1): void {
    if (px < 0 || py < 0 || px >= CELL || py >= CELL) return;
    this.buf(p, alpha).px[py * CELL + px] = color;
  }

  /** Fills every pixel of cell `p` with `color` at overlay alpha `alpha` (a tint/flash of the whole cell). */
  fill(p: Pos, color: Rgb, alpha: number): void {
    const b = this.buf(p, alpha);
    b.px.fill(color);
    this.alpha(p, alpha);
  }

  build(): FxFrame {
    return { cells: this.cells, wash: this.wash };
  }
}

/** Colour ramp: t in 0..1 walks through `stops` (>= 1 colour). */
export function ramp(stops: readonly Rgb[], t: number): Rgb {
  if (stops.length === 0) throw new Error("ramp needs at least one colour");
  if (stops.length === 1) return stops[0] as Rgb;
  const x = clamp01(t) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return mix(stops[i] as Rgb, stops[i + 1] as Rgb, x - i);
}

/** True when a sprite has no visible pixel (nothing to draw). */
export const isBlank = (b: PixelBuf): boolean => b.px.every((c) => c === TRANSPARENT);
