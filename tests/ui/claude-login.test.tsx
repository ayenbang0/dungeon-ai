/**
 * Settings > Claude login against a stand-in `claude` CLI (a node script behind a .cmd/sh shim): shows who is
 * signed in, and drives the sign-in dialog (URL, pasted code) through to "signed in". No network, no browser.
 */
import { chmodSync, existsSync, mkdtempSync, writeFileSync } from "node:fs";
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

const FAKE_CLI = `
import { existsSync, writeFileSync } from "node:fs";
const state = process.argv[2];
const a = process.argv[4];
if (a === "status") {
  process.stdout.write(JSON.stringify(existsSync(state) ? { loggedIn: true, authMethod: "claude.ai", email: "gm@example.com" } : { loggedIn: false, authMethod: "none" }));
} else if (a === "login") {
  process.stdout.write("Opening browser to sign in\\nIf the browser didn't open, visit: https://claude.example/authorize?x=1\\nPaste code here > ");
  let buf = "";
  process.stdin.on("data", (c) => { buf += c; if (buf.includes("\\n")) { if (buf.trim() === "good-code") { writeFileSync(state, "1"); process.exit(0); } process.exit(1); } });
} else if (a === "logout") { try { (await import("node:fs")).rmSync(state); } catch {} }
`;

/** A directory with config.json pointing at a stand-in CLI; returns the dir and the sign-in state file. */
function setup(signedIn: boolean): { dir: string; state: string } {
  const dir = mkdtempSync(join(tmpdir(), "dungeon-claude-"));
  const state = join(dir, "state");
  if (signedIn) writeFileSync(state, "1");
  writeFileSync(join(dir, "fake.mjs"), FAKE_CLI);
  // The shim puts the state path first so the script sees `auth <verb>` after it.
  let cli: string;
  if (process.platform === "win32") {
    cli = join(dir, "claude.cmd");
    writeFileSync(cli, `@echo off\r\n"${process.execPath}" "%~dp0fake.mjs" "${state}" %*\r\n`);
  } else {
    cli = join(dir, "claude");
    writeFileSync(cli, `#!/bin/sh\nexec "${process.execPath}" "${join(dir, "fake.mjs")}" "${state}" "$@"\n`);
    chmodSync(cli, 0o755);
  }
  writeFileSync(join(dir, "config.json"), JSON.stringify({ provider: "claude-code", claude: { cli } }));
  return { dir, state };
}

/** The slice of the ink-testing-library instance these tests use. */
interface TestApp {
  stdin: { write(data: string): void };
  lastFrame(): string | undefined;
}

function mount(dir: string): TestApp {
  const app = render(<App data={data} ascii={false} seed="ui-claude" saveDir={dir} configDir={dir} />);
  Object.defineProperty(app.stdout, "rows", { value: 40, configurable: true });
  Object.defineProperty(app.stdout, "columns", { value: 120, configurable: true });
  app.stdout.emit("resize");
  cleanups.push(() => app.unmount());
  return app;
}

async function until(get: () => string | undefined, needle: string, ms = 8000): Promise<string> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const f = get() ?? "";
    if (f.includes(needle)) return f;
    await tick(40);
  }
  throw new Error(`"${needle}" never appeared. Last frame:\n${get() ?? ""}`);
}

/** Presses Down until the list pointer sits on the row whose text starts with `label` (a dropped key cannot derail the test). */
async function focusRow(app: TestApp, label: string): Promise<void> {
  const onRow = new RegExp(`›\\s*${label}`);
  for (let i = 0; i < 12; i++) {
    if (onRow.test(app.lastFrame() ?? "")) return;
    app.stdin.write(DOWN);
    await tick(120);
  }
  throw new Error(`could not focus "${label}". Last frame:\n${app.lastFrame() ?? ""}`);
}

/** Opens Settings and moves to the Claude login row. */
async function toLoginRow(app: TestApp): Promise<void> {
  await until(app.lastFrame, "New game");
  await focusRow(app, "Settings");
  app.stdin.write(ENTER);
  await until(app.lastFrame, "Claude login");
  await focusRow(app, "Claude login");
}

describe("Settings > Claude login", { timeout: 30_000 }, () => {
  // If this fails: Settings does not tell the user which Claude account the GM is running under.
  it("shows the signed-in account", async () => {
    const { dir } = setup(true);
    const app = mount(dir);
    await toLoginRow(app);
    await until(app.lastFrame, "signed in as gm@example.com (claude.ai)");
  });

  // If this fails: a signed-out user cannot sign in from the game (URL not shown, pasted code lost, status not refreshed).
  it("signs in through the dialog and refreshes the status", async () => {
    const { dir, state } = setup(false);
    const app = mount(dir);
    await toLoginRow(app);
    await until(app.lastFrame, "not signed in");
    app.stdin.write(ENTER);
    await until(app.lastFrame, "https://claude.example/authorize?x=1");
    for (const ch of "good-code") { app.stdin.write(ch); await tick(10); }
    app.stdin.write(ENTER);
    await until(app.lastFrame, "signed in as gm@example.com");
    expect(existsSync(state)).toBe(true);
  });

  // If this fails: Esc in the dialog leaves the screen stuck in "signing in" or leaves the user signed in.
  it("Esc cancels the sign-in and returns to the list", async () => {
    const { dir, state } = setup(false);
    const app = mount(dir);
    await toLoginRow(app);
    await until(app.lastFrame, "not signed in");
    app.stdin.write(ENTER);
    await until(app.lastFrame, "Code:");
    app.stdin.write("\u001B");
    await until(app.lastFrame, "not signed in");
    expect(app.lastFrame()).not.toContain("Code:");
    expect(existsSync(state)).toBe(false);
  });
});
