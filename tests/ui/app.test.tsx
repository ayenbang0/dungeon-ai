/** Smoke tests of the Ink app through ink-testing-library: the title renders, the wizard builds a hero, the game screen draws. */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { render } from "ink-testing-library";
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { type GameData, loadGameData } from "../../src/engine/data.js";
import { DM_COMMANDS } from "../../src/gm/dmCommands.js";
import { gameDataDir } from "../../src/paths.js";
import { App } from "../../src/ui/App.js";

let data: GameData;
beforeAll(() => { data = loadGameData(gameDataDir(), { lenient: true }); });

const ENTER = "\r";
const DOWN = "\u001B[B";
const UP = "\u001B[A";
const tick = (ms = 60): Promise<void> => new Promise((r) => setTimeout(r, ms));
const cleanups: (() => void)[] = [];
afterEach(() => { while (cleanups.length) cleanups.pop()?.(); });

function mount(extra: { newGame?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "dungeon-ui-"));
  const app = render(<App data={data} seed="ui-smoke" saveDir={dir} configDir={dir} providerOverride={null} {...extra} />);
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

/** Builds a default hero through the wizard and returns the running app on its first game frame. */
async function startGame() {
  const app = mount({ newGame: true });
  await until(app.lastFrame, "What is your hero called");
  for (const ch of "Ash") { app.stdin.write(ch); await tick(20); }
  app.stdin.write(ENTER);
  await until(app.lastFrame, "New hero (2/");
  // Every step takes its default: Enter confirms a list, multi-pick steps ("(0/N)") toggle N rows first, the Details form is left on "Continue".
  for (let step = 0; step < 30; step++) {
    await tick(100);
    const f = app.lastFrame() ?? "";
    if (f.includes("Press Enter to begin")) break;
    if (f.includes("Who is your hero")) { app.stdin.write(UP); await tick(); app.stdin.write(ENTER); continue; }
    const m = /\(0\/(\d+)\)/.exec(f);
    if (m) for (let i = 0; i < Number(m[1]); i++) { app.stdin.write(" "); await tick(); app.stdin.write(DOWN); await tick(); }
    app.stdin.write(ENTER);
  }
  await until(app.lastFrame, "Press Enter to begin");
  app.stdin.write(ENTER);
  const game = await until(app.lastFrame, "Party", 5000);
  return { app, game };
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
    const { game } = await startGame();
    expect(game).toMatch(/Surface|Floor 1/);
    expect(game).toContain("Log");
  });

  // Bug caught: on a big terminal the widest zoom shows more cells than the map has, and the first atmosphere tick crashed the game.
  // Bug caught: on an 80x24 terminal the side panel squashed the party lines together and lost the hero's name.
  it("keeps drawing the map and the party on very large and minimum-size terminals", async () => {
    const { app } = await startGame();
    const resize = (columns: number, rows: number): void => {
      Object.defineProperty(app.stdout, "rows", { value: rows, configurable: true });
      Object.defineProperty(app.stdout, "columns", { value: columns, configurable: true });
      app.stdout.emit("resize");
    };
    resize(250, 70);
    await tick(1200);
    let f = app.lastFrame() ?? "";
    expect(f).not.toMatch(/RangeError|TypeError|ERROR/);
    expect(f).toContain("Party");
    resize(80, 24);
    await tick(400);
    f = app.lastFrame() ?? "";
    expect(f).not.toMatch(/RangeError|TypeError|ERROR/);
    expect(f).toContain("Surface");
    expect(f).toContain("Ash");
  });

  // Bug caught: slash commands only worked inside the GM chat; they must run from the map and from other screens, with the screen below kept.
  it("opens the command line with / on the map and on the item screen, and keeps the screen underneath", async () => {
    const { app } = await startGame();
    app.stdin.write("/");
    await until(app.lastFrame, "Cmd: ");
    for (const ch of "me") { app.stdin.write(ch); await tick(20); }
    app.stdin.write(ENTER);
    const out = await until(app.lastFrame, "> /me");
    expect(out).toContain("Ash");
    app.stdin.write("\u001B");
    await until(app.lastFrame, "Party");
    app.stdin.write("i");
    await until(app.lastFrame, "Inventory");
    app.stdin.write("/");
    await until(app.lastFrame, "Cmd: ");
    app.stdin.write("\u001B");
    await until(app.lastFrame, "Inventory");
  });

  // Bug caught: /help typed outside the GM chat printed nowhere; it must open the chat and answer there.
  it("/help from the map opens the GM chat", async () => {
    const { app } = await startGame();
    app.stdin.write("/");
    await until(app.lastFrame, "Cmd: ");
    for (const ch of "help") { app.stdin.write(ch); await tick(20); }
    app.stdin.write(ENTER);
    const f = await until(app.lastFrame, "Game master");
    const last = DM_COMMANDS[DM_COMMANDS.length - 1];
    expect(f).toContain(`${last?.usage} - `);
    expect(f).not.toContain("Cmd: ");
  });

  // Bug caught: Z not acting as Enter on list screens.
  it("Z selects a menu entry like Enter", async () => {
    const app = mount();
    await until(app.lastFrame, "New game");
    for (let i = 0; i < 3; i++) { app.stdin.write(DOWN); await tick(); }
    app.stdin.write("z");
    await until(app.lastFrame, "How to play");
    // Bug caught: X not acting as Esc/back.
    app.stdin.write("x");
    await until(app.lastFrame, "New game");
  });

  // Bug caught: the Z/X key mapping swallowing the letters in free-text fields (a hero named "Zax" could not be typed).
  it("types z and x in the name field", async () => {
    const app = mount({ newGame: true });
    await until(app.lastFrame, "What is your hero called");
    for (const ch of "Zax") { app.stdin.write(ch); await tick(20); }
    await until(app.lastFrame, "Zax");
  });
});
