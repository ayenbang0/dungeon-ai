/**
 * Dev tool: renders the exploration map of a fresh run to a PNG (no native deps) so the pixel art can be judged by eye.
 * Usage: npx tsx tools/scene-png.ts <out.png> [seed] [zoom: normal|compact|far|wide] [cellsW] [cellsH] [depth: surface|dungeon]
 */
import { writeFileSync } from "node:fs";
import { loadGameData } from "../src/engine/data.js";
import { newGame } from "../src/game/newgame.js";
import { standardArrayFor } from "../src/game/party.js";
import { exploreScene, renderScene, viewportAround, zoomPx, type Zoom } from "../src/ui/scene.js";
import type { Pos } from "../src/engine/environment.js";

import { png } from "./png.js";

const [out = "scene.png", seed = "look", zoomArg = "compact", cw = "19", chh = "12"] = process.argv.slice(2);
const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const g = newGame(data, { seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls), classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [] });
const zoom = zoomArg as Zoom;
const scene = exploreScene(data, g, zoom);
const vp = viewportAround(g.floor.layout.env, g.floor.positions[0] as Pos, Number(cw), Number(chh));
writeFileSync(out, png(renderScene(scene, vp), Math.max(1, Math.floor(32 / zoomPx(zoom)))));
console.log(`${out}: ${cw}x${chh} cells, zoom ${zoom}, ${g.floor.layout.env.width}x${g.floor.layout.env.height} map`);
