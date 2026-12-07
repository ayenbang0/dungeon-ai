/**
 * The shape of an animated map effect. One job: define what an effect IS to the renderer so spell, ability, terrain, light and
 * atmosphere animations (written independently) all plug into the same compositor.
 *
 * An `Effect` is a PURE function of its tick: `frame(tick)` for the same tick always returns the same picture, with no
 * clocks, no randomness outside its seed and no engine state. Tick N is drawn N * FX_TICK_MS after the effect started.
 */
import type { Brightness, Pos } from "../../engine/environment.js";
import type { PixelBuf, Rgb } from "../pixel.js";

/** Milliseconds per effect tick (one redraw of the map while an effect plays). */
export const FX_TICK_MS = 100;

/** A single cell's overlay. `sprite` is 8x8; TRANSPARENT pixels let the terrain show through, others blend by `alpha`. */
export interface FxCell { sprite: PixelBuf; alpha: number }

/** What one effect draws at one tick. */
export interface FxFrame {
  /** Per-cell overlays keyed "x,y" (same keys as `posKey`). Only cells inside the effect appear. */
  cells: ReadonlyMap<string, FxCell>;
  /** Optional tint over the whole viewport (a flash, a dusk wash). alpha 0..1. */
  wash?: { color: Rgb; alpha: number };
}

export const EMPTY_FRAME: FxFrame = { cells: new Map(), wash: undefined };

export interface Effect {
  /** Stable id for debugging and tests, e.g. "spell:Fireball". */
  readonly id: string;
  /** Length in ticks; the effect is finished when tick >= ticks. Continuous (ambient) effects use Infinity. */
  readonly ticks: number;
  /** Pure: the overlay at `tick` (0 <= tick < ticks). Throws: never for an in-range tick. */
  frame(tick: number): FxFrame;
}

/** What the continuous atmosphere layer needs to know to draw one tick. */
export interface AmbientInput {
  weather: "clear" | "rain" | "fog" | "snow" | "wind" | "storm";
  ambient: Brightness;
  theme: string;
  /** Terrain kind of a cell ("floor", "water", "lava"...: a `TerrainKind`), so water can shimmer and lava can glow. */
  terrainAt(p: Pos): string;
  /** True when the cell is open to the sky (rain and snow fall there; underground they do not). */
  outdoors: boolean;
  /** Lights currently burning, so flames can flicker. */
  lights: readonly { pos: Pos; kind: string }[];
  /** Map cells to draw (the viewport): the layer must only build overlays inside it. */
  view: { x0: number; y0: number; w: number; h: number };
}
