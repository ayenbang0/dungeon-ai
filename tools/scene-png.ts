/**
 * Dev tool: renders the exploration map of a fresh run to a PNG (no native deps) so the pixel art can be judged by eye.
 * Usage: npx tsx tools/scene-png.ts <out.png> [seed] [zoom: normal|compact|far|wide] [cellsW] [cellsH] [depth: surface|dungeon]
 */
import { writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { loadGameData } from "../src/engine/data.js";
import { newGame } from "../src/game/newgame.js";
import { standardArrayFor } from "../src/game/party.js";
import { exploreScene, renderScene, viewportAround, zoomPx, type Zoom } from "../src/ui/scene.js";
import type { PixelBuf } from "../src/ui/pixel.js";
import type { Pos } from "../src/engine/environment.js";

function crc32(buf: Buffer): number {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ (buf[n] as number)) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}
const chunk = (type: string, data: Buffer): Buffer => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
};

/** Encodes an opaque pixel buffer as an RGB PNG, each pixel repeated `scale` times so small art is viewable. */
export function png(b: PixelBuf, scale: number): Buffer {
  const w = b.w * scale, h = b.h * scale;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const c = b.px[Math.floor(y / scale) * b.w + Math.floor(x / scale)] as number;
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = (c >> 16) & 255; raw[o + 1] = (c >> 8) & 255; raw[o + 2] = c & 255;
    }
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

const [out = "scene.png", seed = "look", zoomArg = "compact", cw = "19", chh = "12"] = process.argv.slice(2);
const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const g = newGame(data, { seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls), classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [] });
const zoom = zoomArg as Zoom;
const scene = exploreScene(data, g, zoom);
const vp = viewportAround(g.floor.layout.env, g.floor.positions[0] as Pos, Number(cw), Number(chh));
writeFileSync(out, png(renderScene(scene, vp), Math.max(1, Math.floor(32 / zoomPx(zoom)))));
console.log(`${out}: ${cw}x${chh} cells, zoom ${zoom}, ${g.floor.layout.env.width}x${g.floor.layout.env.height} map`);
