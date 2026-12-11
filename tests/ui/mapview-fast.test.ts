import { describe, expect, it } from "vitest";
import { loadGameData } from "../../src/engine/data.js";
import { MaskedCells, perceives, scanCells, visibleCells } from "../../src/engine/environment.js";
import { floorField, markExplored, partyViewers, visibleNow } from "../../src/game/explore.js";
import { newGame } from "../../src/game/newgame.js";
import { standardArrayFor } from "../../src/game/party.js";
import { type PixelBuf, ansiRows, newBuf, toSegments } from "../../src/ui/pixel.js";
import { exploreScene, renderScene, viewportAround, ZOOMS } from "../../src/ui/scene.js";
import type { Pos } from "../../src/engine/environment.js";

const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const game = newGame(data, {
  seed: "fast", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
  classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
});

describe("fast fog of war", () => {
  // If this fails: the allocation-free scan disagrees with the reference `perceives` rules (cells wrongly shown or hidden).
  it("matches perceives() for every cell in range", () => {
    const env = game.floor.layout.env;
    const field = floorField(data, game);
    for (const weather of ["clear", "fog"] as const) {
      env.weather = weather;
      env.revision += 1;
      const viewers = partyViewers(data, game);
      const fast = visibleCells(env, field, viewers);
      const slow = new Set<string>();
      const r = scanCells(env);
      for (const v of viewers) for (let y = Math.max(0, v.pos.y - r); y <= Math.min(env.height - 1, v.pos.y + r); y++) for (let x = Math.max(0, v.pos.x - r); x <= Math.min(env.width - 1, v.pos.x + r); x++) {
        if (perceives(env, field, v, { pos: { x, y }, invisible: false, flying: false }).sight !== "unseen") slow.add(`${x},${y}`);
      }
      expect([...fast].sort()).toEqual([...slow].sort());
    }
  });

  // If this fails: markExplored forgets cells in sight, so the fog of war never lifts.
  it("marks exactly the visible cells explored", () => {
    markExplored(data, game);
    const w = game.floor.layout.env.width;
    for (const k of visibleNow(data, game)) {
      const [x, y] = k.split(",").map(Number) as [number, number];
      expect(game.floor.explored[y * w + x]).toBe("1");
    }
  });

  // If this fails: the lazy key set answers membership wrongly for malformed or out-of-grid keys.
  it("MaskedCells only contains in-grid keys that are set", () => {
    const mask = new Uint8Array(6);
    mask[4] = 1; // (1,1) on a 3-wide grid
    const set = new MaskedCells(3, mask);
    expect([set.has("1,1"), set.has("0,0"), set.has("3,0"), set.has("-1,1"), set.has("nope"), set.has("1,9")]).toEqual([true, false, false, false, false, false]);
    expect([...set]).toEqual(["1,1"]);
    expect(set.size).toBe(1);
  });
});

/** Reads ansiRows output back into pixels: tracks the foreground and background SGR state and the glyph of every cell. */
function decode(rows: readonly string[], w: number): number[] {
  const top: number[] = [], bottom: number[] = [];
  for (const row of rows) {
    let fg = -1, bg = -1, x = 0;
    for (let i = 0; i < row.length;) {
      if (row[i] === "\u001b") {
        const end = row.indexOf("m", i);
        const parts = row.slice(i + 2, end).split(";").map(Number);
        for (let j = 0; j < parts.length;) {
          if (parts[j] === 0) { fg = -1; bg = -1; j++; continue; }
          const c = ((parts[j + 2] as number) << 16) | ((parts[j + 3] as number) << 8) | (parts[j + 4] as number);
          if (parts[j] === 38) fg = c; else bg = c;
          j += 5;
        }
        i = end + 1;
        continue;
      }
      const ch = row[i] as string;
      const [t, b] = ch === "▀" ? [fg, bg] : ch === "▄" ? [bg, fg] : ch === "█" ? [fg, fg] : [bg, bg];
      top.push(t); bottom.push(b);
      x++; i++;
    }
    expect(x).toBe(w);
  }
  const px: number[] = [];
  for (let r = 0; r < rows.length; r++) px.push(...top.slice(r * w, (r + 1) * w), ...bottom.slice(r * w, (r + 1) * w));
  return px;
}

describe("map row ANSI", () => {
  // If this fails: the compact encoding draws a different picture from the pixels (wrong colour, glyph or width).
  it("decodes back to exactly the same pixels, at every zoom and for noisy buffers", () => {
    const bufs: PixelBuf[] = [];
    for (const z of ZOOMS) bufs.push(renderScene(exploreScene(data, game, z), viewportAround(game.floor.layout.env, game.floor.positions[0] as Pos, 20, 10)));
    const noisy = newBuf(13, 6);
    for (let i = 0; i < noisy.px.length; i++) noisy.px[i] = [0x102030, 0x405060, 0xffffff][(i * 7 + (i >> 2)) % 3] as number;
    bufs.push(noisy);
    for (const b of bufs) expect(decode(ansiRows(b), b.w)).toEqual(Array.from(b.px));
  });

  // If this fails: the encoder re-sends colours it already set, and the terminal library spends its time parsing escape codes again.
  it("sends far fewer escape codes than one per run", () => {
    const b = renderScene(exploreScene(data, game, "normal"), viewportAround(game.floor.layout.env, game.floor.positions[0] as Pos, 19, 9));
    const codes = ansiRows(b).join("").split("\u001b[").length;
    const runs = toSegments(b).reduce((n, r) => n + r.length, 0);
    expect(codes).toBeLessThan(runs * 0.8);
  });

  // If this fails: a transparent pixel or an odd height reaches the encoder and draws garbage instead of failing loudly.
  it("rejects transparent pixels and odd heights", () => {
    expect(() => ansiRows(newBuf(2, 2))).toThrow();
    expect(() => ansiRows(newBuf(2, 3, 0))).toThrow();
  });
});
