/** Pixel pipeline and sprite regression tests (run through vitest, no terminal needed). */
import { describe, expect, it } from "vitest";
import { TERRAIN_KINDS, THEMES } from "../../src/engine/environment.js";
import { NPC_ROLES } from "../../src/game/state.js";
import { dieLines } from "../../src/ui/diceAnim.js";
import { generateSigil } from "../../src/sigil/sigil.js";
import {
  downsample2x, downsampleDetailed, fromRows, hex, iconSegments, mix, newBuf, outline, toSegments, TRANSPARENT,
} from "../../src/ui/pixel.js";
import {
  heroSprite, itemSprite, landmarkSprite, monsterSprite, npcSprite, reticleSprite,
  stairsDownSprite, stairsUpSprite, terrainBuf, titleLogo, trapSprite, treasureSprite,
} from "../../src/ui/sprites.js";

describe("pixel buffers", () => {
  // If this fails: half-block rendering lost its vertical pairing (every terminal cell draws two stacked pixels).
  it("pairs two pixel rows per text row", () => {
    const b = newBuf(2, 2);
    b.px[0] = 0xff0000; b.px[1] = 0x00ff00; b.px[2] = 0x0000ff; b.px[3] = 0xffffff;
    const rows = toSegments(b);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveLength(2);
  });
  // If this fails: a ragged or mistyped sprite draws instead of crashing.
  it("rejects ragged sprite rows", () => {
    expect(() => fromRows(["..", "..."], { ".": TRANSPARENT })).toThrow();
  });
  // If this fails: transparent pixels render as colour instead of letting the background through.
  it("renders transparency as empty space", () => {
    const b = fromRows(["..", ".."], { ".": TRANSPARENT });
    const rows = iconSegments(b);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.map((s) => s.text).join("")).toBe("  ");
  });
  // If this fails: 2x downsampling picks the wrong colour and sprites shimmer between zooms.
  it("downsamples to the majority colour", () => {
    const b = fromRows(["rr", "rb"], { r: 0xff0000, b: 0x0000ff });
    const d = downsample2x(b);
    expect(d.w).toBe(1);
    expect(d.px[0]).toBe(0xff0000);
  });
  // If this fails: map composition draws figures without their separating edge.
  it("outlines figures on transparent ground", () => {
    const b = outline(fromRows([".r.", "rrr", ".r."], { r: 0xff0000, ".": TRANSPARENT }), 0x000000);
    expect([...b.px].filter((v) => v === 0x000000).length).toBeGreaterThan(0);
  });
  // If this fails: item icons lost their fixed 8x8 grid and the inventory misaligns.
  it("draws icons on the 8x8 grid", () => {
    const rows = iconSegments(generateSigil({ name: "Flame Tongue", kind: "weapon", rarity: "rare" }).icon);
    expect(rows.length).toBeGreaterThan(0);
    const widths = new Set(rows.map((r) => r.reduce((n, s) => n + s.text.length, 0)));
    expect(widths.size).toBe(1);
  });
  // If this fails: hex colours stopped being valid Ink colors.
  it("formats ink colours", () => {
    expect(hex(0xff0000)).toBe("#ff0000");
    expect(mix(0x000000, 0xffffff, 1)).toBe(0xffffff);
  });
});

describe("sprite families", () => {
  // If this fails: a terrain kind or theme has no sprite and renders as a hole in the map.
  it("covers every terrain kind in every theme", () => {
    for (const theme of THEMES) for (const kind of TERRAIN_KINDS) {
      const b = terrainBuf(kind, theme, 3, 5);
      expect(b.w).toBe(8);
      expect(b.px.every((v) => v >= 0)).toBe(true);
      expect(toSegments(b)).toHaveLength(4);
    }
  });
  // If this fails: an NPC role has no portrait and the role reads as a coloured block.
  it("covers every NPC role", () => {
    for (const role of NPC_ROLES) {
      const b = npcSprite(role, role);
      expect([...b.px].some((v) => v >= 0)).toBe(true);
    }
  });
  // If this fails: a monster family renders without eyes or body and types blur together.
  it("draws every monster family with a body", () => {
    for (const type of ["dragon", "beast", "humanoid", "undead", "ooze", "fiend", "plant"]) {
      const b = monsterSprite(type, `some ${type}`, "medium");
      expect([...b.px].some((v) => v >= 0)).toBe(true);
    }
  });
  // If this fails: the hero renders the same as a villager and the party is lost on the map.
  it("dresses heroes by class and companions in teal", () => {
    expect(heroSprite("fighter", false, "a").px.join(",")).not.toBe(heroSprite("wizard", false, "a").px.join(","));
    expect(heroSprite("rogue", false, "a").px.join(",")).not.toBe(heroSprite("rogue", true, "a").px.join(","));
  });
  // If this fails: stairs/loot/traps/landmarks share one marker and the map lies about what is there.
  it("marks stairs, loot, traps and landmarks distinctly", () => {
    const marks = [stairsUpSprite(), stairsDownSprite(), treasureSprite(), trapSprite("pit"), landmarkSprite("town", "overland", "Waterdeep")].map((b) => b.px.join(","));
    expect(new Set(marks).size).toBe(marks.length);
  });
  // If this fails: a landmark branch (sky/sea/portal/gate) has a ragged or mistyped sprite.
  it("builds every landmark branch", () => {
    const branches: [string | undefined, string, string][] = [["town", "overland", "Waterdeep"], ["portal", "overland", "Circle"], ["dungeon", "overland", "Cragmaw"], ["tower", "overland", "Tower"], ["gate", "overland", "Gate"], [undefined, "sea", "Wave"], [undefined, "sea", "Beacon Light"], [undefined, "sky", "Isle"], [undefined, "sky", "Cloud"]];
    for (const [kind, domain, name] of branches) expect(landmarkSprite(kind, domain, name).w).toBe(8);
  });
  // If this fails: item icons collide across kinds and the inventory shows twins.
  it("draws distinct item icons per kind", () => {
    const kinds = ["weapon", "armor", "potion", "scroll", "ring", "wand", "ammunition", "other"];
    const icons = kinds.map((kind) => itemSprite(`Same ${kind}`, kind, "rare").px.join(","));
    expect(new Set(icons).size).toBe(kinds.length);
  });
  // If this fails: the targeting reticle or the title banner fails to build.
  it("builds the reticle and the title banner", () => {
    expect(reticleSprite(1, 0xff0000).w).toBe(8);
    expect(titleLogo().w).toBeGreaterThan(8);
    expect(titleLogo().h % 2).toBe(0); // half-block rendering needs an even height, else the title screen throws at render
  });
  // If this fails: dice changed width and the tray jitters mid-roll.
  it("keeps dice fixed-width", () => {
    const widths = new Set(dieLines(10).map((l) => l.length));
    expect(widths.size).toBe(1);
  });
});

describe("detailed halving", () => {
  const G = 0x4a7a4a, Y = 0xdad45e, D = 0x2a2f3a;
  // If this fails: shrinking erases every speck again and zoomed-out grass turns into one flat colour.
  it("keeps the rare specks that a majority vote erases", () => {
    const b = newBuf(8, 8, G);
    b.px[2 * 8 + 2] = Y; // one flower
    expect(Array.from(downsample2x(b).px).includes(Y)).toBe(false);
    expect(Array.from(downsampleDetailed(b).px).filter((c) => c === Y)).toHaveLength(1);
  });

  // If this fails: common structure (a mortar line) is treated as a speck, or too many specks survive and the cell turns noisy.
  it("leaves common colours to the vote and keeps at most two specks", () => {
    const b = newBuf(8, 8, G);
    for (let x = 0; x < 8; x++) { b.px[7 * 8 + x] = D; b.px[6 * 8 + x] = D; }
    for (const i of [1, 12, 21, 26, 35]) b.px[i] = Y;
    const out = downsampleDetailed(b);
    expect(Array.from(out.px.slice(12, 16))).toEqual([D, D, D, D]);
    expect(Array.from(out.px).filter((c) => c === Y)).toHaveLength(2);
  });
});
