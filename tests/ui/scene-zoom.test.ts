import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { posKey } from "../../src/engine/environment.js";
import { visibleNow } from "../../src/game/explore.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { type ActorMark, ZOOMS, exploreScene, renderScene, stepZoom, viewportAround, zoomPx, zoomRows } from "../../src/ui/scene.js";
import type { Pos } from "../../src/engine/environment.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const game = newGame(data, {
  seed: "zoom", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});
const hero = game.floor.positions[0] as Pos;

describe("map zoom", () => {
  // If this fails: a zoom level draws a map of the wrong size and the layout maths (cells per screen) breaks.
  it("renders every zoom at zoomPx pixels per cell", () => {
    for (const z of ZOOMS) {
      const vp = viewportAround(game.floor.layout.env, hero, 12, 8);
      const b = renderScene(exploreScene(data, game, z), vp);
      expect([z, b.w, b.h]).toEqual([z, 12 * zoomPx(z), 8 * zoomPx(z)]);
    }
  });

  // If this fails: the widest zoom needs an odd number of pixel rows, which half-block drawing rejects.
  it("terminal rows per cell are whole except the widest zoom, which packs two cell rows per row", () => {
    expect(ZOOMS.map(zoomRows)).toEqual([4, 2, 1, 0.5]);
  });

  // If this fails: the hero vanishes at far zoom (averaged into the grass) and the player cannot find themselves.
  it("keeps the hero visibly different from the bare ground when zoomed out", () => {
    for (const z of ["far", "wide"] as const) {
      const scene = exploreScene(data, game, z);
      const vp = { x0: hero.x, y0: hero.y, w: 1, h: z === "wide" ? 2 : 1 };
      const withHero = renderScene(scene, vp);
      (scene.live as Map<string, ActorMark>).delete(posKey(hero));
      const without = renderScene(scene, vp);
      expect(Array.from(withHero.px)).not.toEqual(Array.from(without.px));
    }
  });

  // If this fails: the compact map throws the ground's texture away (a majority vote keeps only the base colour of the grass),
  // so zooming out one step turns the land into one flat colour.
  it("keeps as much texture at compact zoom as at full size", () => {
    const share = (z: "normal" | "compact"): number => {
      const b = renderScene(exploreScene(data, game, z), viewportAround(game.floor.layout.env, hero, 24, 16));
      const counts = new Map<number, number>();
      let lit = 0;
      for (const c of b.px) if (c !== 0) { counts.set(c, (counts.get(c) ?? 0) + 1); lit++; }
      return (lit - Math.max(...counts.values())) / lit;
    };
    expect(share("compact")).toBeGreaterThan(share("normal") * 0.8);
  });

  // If this fails: zoom keys run off the ends of the list.
  it("steps one level and stops at the ends", () => {
    expect(stepZoom("normal", -1)).toBe("normal");
    expect(stepZoom("normal", 1)).toBe("compact");
    expect(stepZoom("wide", 1)).toBe("wide");
    expect(stepZoom("wide", -1)).toBe("far");
  });
});

describe("daylight sight", () => {
  // If this fails: open daylit ground is capped at the dungeon sight radius (24 cells) and the world looks like fog.
  it("sees well beyond 120 ft across open ground on the surface", () => {
    let far = 0;
    for (const k of visibleNow(data, game)) {
      const [x, y] = k.split(",").map(Number) as [number, number];
      far = Math.max(far, Math.abs(x - hero.x), Math.abs(y - hero.y));
    }
    expect(far).toBeGreaterThan(24);
  });
});
