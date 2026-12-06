/**
 * Where the game's bundled book data lives. One job: find the package root (the folder holding package.json and data/)
 * from wherever this module runs: `src/` under tsx, `dist/` after a build, or a global npm install.
 */
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** Walks up from this file until a dungeon-ai package.json sits next to a data/ folder. Throws when none is found. */
export function packageRoot(start: string = dirname(fileURLToPath(import.meta.url))): string {
  let dir = resolve(start);
  for (let i = 0; i < 8; i++) {
    const pkg = join(dir, "package.json");
    if (existsSync(pkg) && existsSync(join(dir, "data"))) {
      try {
        if ((JSON.parse(readFileSync(pkg, "utf8")) as { name?: string }).name === "dungeon-ai") return dir;
      } catch { /* keep walking */ }
    }
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  throw new Error(`cannot find the dungeon-ai data folder above ${start}`);
}

/** The bundled data/ folder (DUNGEON_GAME_DATA overrides, for tests and development). */
export function gameDataDir(): string {
  const override = process.env["DUNGEON_GAME_DATA"];
  if (override && override.trim() !== "") return override;
  return join(packageRoot(), "data");
}

/** Package version from package.json. */
export function packageVersion(): string {
  return (JSON.parse(readFileSync(join(packageRoot(), "package.json"), "utf8")) as { version: string }).version;
}
