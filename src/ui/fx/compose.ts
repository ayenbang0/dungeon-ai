/**
 * The effect player and compositor. One job: turn engine `FxEvent`s into running effects, advance them one tick at a time, and
 * paint their frames (plus the continuous atmosphere) onto the already rendered map pixels.
 */
import type { Environment, LightKind, Pos } from "../../engine/environment.js";
import { LIGHT_KINDS, LIGHT_RADII, terrainAt } from "../../engine/environment.js";
import type { FxEvent } from "../../engine/fx.js";
import { type PixelBuf, TRANSPARENT, mix } from "../pixel.js";
import { abilityEffect } from "./abilityFx.js";
import { ambientShiftEffect, lightEffect, terrainEffect, weatherEffect } from "./terrainFx.js";
import { spellEffect } from "./spellFx.js";
import type { AmbientInput, Effect, FxFrame } from "./types.js";

/** Effects may not pile up without bound (a long chat of casts must not leave the map animating for minutes). */
export const MAX_RUNNING_EFFECTS = 12;

/** The effect that plays an event. Pre: any FxEvent. Post: a finite effect (`ticks` is a finite positive integer). */
export function effectFor(e: FxEvent): Effect {
  switch (e.kind) {
    case "spell": return spellEffect(e);
    case "ability": return abilityEffect(e);
    case "terrain": return terrainEffect(e);
    case "light": return lightEffect(e);
    case "weather": return weatherEffect(e);
    case "ambient": return ambientShiftEffect(e);
  }
}

/** Runs the effects started by events. Pure bookkeeping: it owns no timer (the caller calls `advance` every FX_TICK_MS). */
export class FxPlayer {
  private running: { effect: Effect; tick: number }[] = [];

  /** Starts the effect for `e`. Post: at most MAX_RUNNING_EFFECTS run (the oldest are dropped). */
  push(e: FxEvent): void {
    this.running.push({ effect: effectFor(e), tick: 0 });
    if (this.running.length > MAX_RUNNING_EFFECTS) this.running = this.running.slice(this.running.length - MAX_RUNNING_EFFECTS);
  }

  /** True while any effect still has frames to draw. */
  get busy(): boolean { return this.running.length > 0; }

  /** The frame of every running effect at its current tick, oldest first. */
  frames(): FxFrame[] { return this.running.map((r) => r.effect.frame(r.tick)); }

  /** Moves every effect one tick on and forgets the finished ones. */
  advance(): void {
    for (const r of this.running) r.tick++;
    this.running = this.running.filter((r) => r.tick < r.effect.ticks);
  }

  /** Forgets everything (new run, screen change). */
  clear(): void { this.running = []; }
}

/** Light kind of a placed light, read from its id when it names one, else from its radii; torch when nothing matches. */
export function lightKindOf(l: { id: string; brightFeet: number; dimFeet: number }): LightKind {
  const named = LIGHT_KINDS.find((k) => l.id.includes(k));
  if (named) return named;
  return LIGHT_KINDS.find((k) => LIGHT_RADII[k].brightFeet === l.brightFeet && LIGHT_RADII[k].dimFeet === l.dimFeet) ?? "torch";
}

/** Whether a theme is open to the sky. */
export const isOutdoors = (env: Pick<Environment, "theme">): boolean => env.theme === "forest" || env.theme === "street" || env.theme === "open";

/**
 * What the continuous atmosphere needs for `env` inside `wanted`. Pre: `wanted` is in cell units. Post: the view is `wanted` cut to
 * the map, so `terrainAt` is only ever asked about real cells; only lights inside it (plus a one-cell margin) are listed so a big
 * dungeon does not make every frame pay for far-away torches.
 */
export function ambientInputFor(env: Environment, wanted: AmbientInput["view"]): AmbientInput {
  // A viewport wider or taller than the map (a big terminal at a wide zoom, a small arena) still only animates the map itself.
  const x0 = Math.max(0, wanted.x0), y0 = Math.max(0, wanted.y0);
  const view = {
    x0, y0,
    w: Math.max(0, Math.min(wanted.x0 + wanted.w, env.width) - x0),
    h: Math.max(0, Math.min(wanted.y0 + wanted.h, env.height) - y0),
  };
  const near = (p: Pos): boolean => p.x >= view.x0 - 1 && p.x <= view.x0 + view.w && p.y >= view.y0 - 1 && p.y <= view.y0 + view.h;
  return {
    weather: env.weather,
    ambient: env.ambient,
    theme: env.theme,
    terrainAt: (p) => terrainAt(env, p),
    outdoors: isOutdoors(env),
    lights: env.lights.filter((l) => !l.magicalDarkness && near(l.pos)).map((l) => ({ pos: l.pos, kind: lightKindOf(l) })),
    view,
  };
}

/** Average colour and opaque fraction of an `m`x`m` block of an 8x8 overlay sprite starting at (x0, y0). */
function blockAverage(sprite: PixelBuf, x0: number, y0: number, m: number): { color: number; coverage: number } | null {
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < y0 + m; y++) for (let x = x0; x < x0 + m; x++) {
    const c = sprite.px[y * sprite.w + x] as number;
    if (c === TRANSPARENT) continue;
    r += (c >> 16) & 255; g += (c >> 8) & 255; b += c & 255; n++;
  }
  if (n === 0) return null;
  return { color: (Math.round(r / n) << 16) | (Math.round(g / n) << 8) | Math.round(b / n), coverage: n / (m * m) };
}

/**
 * Paints `frames` onto `out` (the rendered viewport, `cs` pixels per cell). Pre: `out` was rendered for `viewport` at `cs` in {1,2,4,8};
 * `visible` holds the "x,y" cells the party can see. Post: out is mutated; overlay cells off screen or not visible are skipped
 * (an effect never reveals unseen ground) while washes tint the whole viewport. At small `cs` a cell's overlay is averaged and its
 * strength scaled by how much of the cell it covers (doubled, so bold effects stay readable). Throws: RangeError for a bad `cs`.
 */
export function paintFx(out: PixelBuf, viewport: { x0: number; y0: number; w: number; h: number }, cs: number, visible: ReadonlySet<string>, frames: readonly FxFrame[]): void {
  if (cs !== 1 && cs !== 2 && cs !== 4 && cs !== 8) throw new RangeError(`cell size ${cs} is not 1, 2, 4 or 8`);
  const m = 8 / cs;
  for (const f of frames) {
    for (const [key, cell] of f.cells) {
      const sep = key.indexOf(",");
      const vx = Number(key.slice(0, sep)) - viewport.x0, vy = Number(key.slice(sep + 1)) - viewport.y0;
      if (vx < 0 || vy < 0 || vx >= viewport.w || vy >= viewport.h || !visible.has(key)) continue;
      for (let by = 0; by < cs; by++) for (let bx = 0; bx < cs; bx++) {
        const avg = blockAverage(cell.sprite, bx * m, by * m, m);
        if (!avg) continue;
        const a = cell.alpha * Math.min(1, avg.coverage * 2);
        const i = (vy * cs + by) * out.w + vx * cs + bx;
        out.px[i] = mix(out.px[i] as number, avg.color, a);
      }
    }
    if (f.wash && f.wash.alpha > 0) {
      for (let i = 0; i < out.px.length; i++) out.px[i] = mix(out.px[i] as number, f.wash.color, f.wash.alpha);
    }
  }
}
