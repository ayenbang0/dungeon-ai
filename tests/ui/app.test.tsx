/** Smoke tests of the Ink app through ink-testing-library: the title renders, the wizard builds a hero, the game screen draws. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type GameData, loadGameData } from "../../src/engine/data.js";
import { gameDataDir } from "../../src/paths.js";
import { App } from "../../src/ui/App.js";

let data: GameData;
beforeAll(() => { data = loadGameData(gameDataDir(), { lenient: true }); });

const ENTER = "\r";
const DOWN = "\u001B[B";
const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) cleanups.pop()?.(); });

function mount(extra: { newGame?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dungeon-ui-"));
  const app = render(<App data={data} ascii={false} seed="ui-smoke" saveDir={dir} configDir={dir} providerOverride={null} {...extra} />);
  // ink-testing-library's fake stdout has no rows; give it a real terminal size so layout and the resize guard behave.
  Object.defineProperty(app.stdout, "rows", { value: 40, configurable: true });
  Object.defineProperty(app.stdout, "columns", { value: 120, configurable: true });
  app.stdout.emit("resize");
  cleanups.push(() => app.unmount());
  return app;
}

async function until(get: () => string | undefined, needle: string, ms = 3000): Promise<string> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const f = get() ?? "";
    if (f.includes(needle)) return f;
    await tick(30);
  }
  throw new Error(`"${needle}" never appeared. Last frame:\n${get() ?? ""}`);
}

describe("Ink app", () => {
  it("shows the title menu with the offline game master", async () => {
    const app = mount();
    const f = await until(app.lastFrame, "New game");
    expect(f).toContain("Hall of legacies");
    expect(f).toContain("Offline narrator");
  });

  it("opens the help screen from the title", async () => {
    const app = mount();
    await until(app.lastFrame, "New game");
    for (let i = 0; i < 3; i++) { app.stdin.write(DOWN); await tick(); }
    app.stdin.write(ENTER);
    await until(app.lastFrame, "How to play");
  });

  it("creates a hero with defaults and reaches floor 1", async () => {
    const app = mount({ newGame: true });
    await until(app.lastFrame, "What is your hero called");
    for (const ch of "Ash") { app.stdin.write(ch); await tick(20); }
    app.stdin.write(ENTER);
    await until(app.lastFrame, "New hero (2/");
    // race, class, background, method, scores
    for (let i = 0; i < 5; i++) { app.stdin.write(ENTER); await tick(80); }
    let f = app.lastFrame() ?? "";
    if (f.includes("different abilities")) {
      app.stdin.write(" "); await tick(); app.stdin.write(DOWN); await tick(); app.stdin.write(" "); await tick(); app.stdin.write(ENTER); await tick(80);
    }
    f = await until(app.lastFrame, "skills (");
    const need = Number(/Choose (\d+)/.exec(f)?.[1] ?? "2");
    for (let i = 0; i < need; i++) { app.stdin.write(" "); await tick(); app.stdin.write(DOWN); await tick(); }
    app.stdin.write(ENTER);
    // Fighting style / draconic ancestry steps appear only for some classes and races.
    for (let i = 0; i < 3 && !(app.lastFrame() ?? "").includes("let fate choose"); i++) { await tick(80); if (!(app.lastFrame() ?? "").includes("let fate choose")) app.stdin.write(ENTER); }
    await until(app.lastFrame, "let fate choose");
    app.stdin.write(ENTER);
    await until(app.lastFrame, "Press Enter to begin");
    app.stdin.write(ENTER);
    const game = await until(app.lastFrame, "Floor 1", 5000);
    expect(game).toContain("Party");
    expect(game).toContain("Log");
  });
});
