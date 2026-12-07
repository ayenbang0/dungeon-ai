/** Dev tool: renders effect frames over a real map to a contact sheet PNG. Usage: npx tsx tools/fx-png.ts <out.png> */
import { writeFileSync } from "node:fs";
import { loadGameData } from "../src/engine/data.js";
import { newGame } from "../src/game/newgame.js";
import { standardArrayFor } from "../src/game/party.js";
import { exploreScene, renderScene, viewportAround } from "../src/ui/scene.js";
import { type PixelBuf, newBuf, blit, cloneBuf } from "../src/ui/pixel.js";
import { effectFor, ambientInputFor, paintFx } from "../src/ui/fx/compose.js";
import { ambientFrame } from "../src/ui/fx/ambientFx.js";
import type { FxEvent } from "../src/engine/fx.js";
import type { Pos } from "../src/engine/environment.js";
import { png } from "./png.js";

const out = process.argv[2] ?? "/tmp/fx.png";
const data = loadGameData("data");
const cls = data.classes.require("Fighter");
const g = newGame(data, { seed: "fx", name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls), classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [] });
const env = g.floor.layout.env;
const hero = g.floor.positions[0] as Pos;
const W = 9, H = 6;
const vp = viewportAround(env, hero, W, H);
const base = renderScene(exploreScene(data, g, "normal"), vp);
const visible = new Set<string>();
for (let y = vp.y0; y < vp.y0 + H; y++) for (let x = vp.x0; x < vp.x0 + W; x++) visible.add(`${x},${y}`);
const at = (dx: number, dy: number): Pos => ({ x: hero.x + dx, y: hero.y + dy });
const disc = (c: Pos, r: number): Pos[] => { const o: Pos[] = []; for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + 1) o.push({ x: c.x + dx, y: c.y + dy }); return o; };
const events: [string, FxEvent][] = [
  ["fireball", { kind: "spell", spell: "Fireball", school: "evocation", level: 3, from: at(-3, 0), to: at(2, 0), shape: "sphere", cells: disc(at(2, 0), 2), impacts: [{ pos: at(2, 0), outcome: "hit" }], damageType: "fire", heals: false, seed: 7 }],
  ["ray frost", { kind: "spell", spell: "Ray of Frost", school: "evocation", level: 0, from: at(-3, 0), to: at(3, 0), shape: "ray", cells: [], impacts: [{ pos: at(3, 0), outcome: "hit" }], damageType: "cold", heals: false, seed: 3 }],
  ["breath", { kind: "ability", name: "Fire Breath", source: "monster", category: "breath", from: at(-3, 0), to: at(3, 0), cells: [1, 2, 3, 4, 5].flatMap((d) => [at(-3 + d, 0), at(-3 + d, d > 2 ? 1 : 0), at(-3 + d, d > 3 ? -1 : 0)]), impacts: [], damageType: "fire", seed: 5 }],
  ["smite", { kind: "ability", name: "Divine Smite", source: "class", category: "smite", from: at(-1, 0), to: at(1, 0), cells: [], impacts: [{ pos: at(1, 0), outcome: "hit" }], damageType: "radiant", seed: 9 }],
  ["ice", { kind: "terrain", cells: disc(at(1, 0), 2), from: "floor", to: "ice", cause: "spell:Ice Storm", seed: 2 }],
  ["lava", { kind: "terrain", cells: disc(at(1, 0), 2), from: "floor", to: "lava", cause: "spell:Flame", seed: 2 }],
];
const ticksShown = [1, 3, 5, 7, 9];
const cw = base.w, ch = base.h, gap = 4;
const sheet = newBuf((cw + gap) * ticksShown.length, (ch + gap) * (events.length + 3), 0x202020);
events.forEach(([, ev], row) => {
  const e = effectFor(ev);
  ticksShown.forEach((t, col) => {
    const f = e.frame(Math.min(t, e.ticks - 1));
    const b = cloneBuf(base);
    paintFx(b, vp, 8, visible, [f]);
    blit(sheet, b, col * (cw + gap), row * (ch + gap));
  });
});
// Ambient rows: storm night, snow, torchlit fog
const amb = (weather: "storm" | "snow" | "fog", ambient: "bright" | "dim" | "dark", row: number): void => {
  const input = { ...ambientInputFor(env, vp), weather, ambient };
  ticksShown.forEach((t, col) => {
    const b: PixelBuf = cloneBuf(base);
    paintFx(b, vp, 8, visible, [ambientFrame(input, t * 2)]);
    blit(sheet, b, col * (cw + gap), row * (ch + gap));
  });
};
amb("storm", "dim", events.length); amb("snow", "bright", events.length + 1); amb("fog", "dark", events.length + 2);
writeFileSync(out, png(sheet, 1));
console.log(`${out}: ${sheet.w}x${sheet.h}, hero ${hero.x},${hero.y}, theme ${env.theme}`);
