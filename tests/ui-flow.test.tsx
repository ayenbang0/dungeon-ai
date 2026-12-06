import React from "react";
import { describe, expect, it } from "vitest";
import { render } from "ink-testing-library";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MockProvider } from "../src/ai/index.js";
import { loadGameData } from "../src/engine/data.js";
import { MemoryStore } from "../src/memory/index.js";
import { App } from "../src/ui/App.js";

const data = loadGameData("data");
const wait = (ms = 60) => new Promise((r) => setTimeout(r, ms));

function boot() {
  const store = MemoryStore.open(mkdtempSync(join(tmpdir(), "dungeon-ui-")));
  return render(<App data={data} provider={new MockProvider()} store={store} look={{ ascii: true, mono: true }} freshSeed={() => "ui-seed"} />);
}

describe("terminal UI", () => {
  // If this fails: the title, creation and first dungeon screens cannot be reached with the keyboard alone.
  it("goes from title to a playable dungeon with Enter presses", async () => {
    const app = boot();
    expect(app.lastFrame()).toContain("DUNGEON GM");
    app.stdin.write("\r"); await wait(); // New hero
    expect(app.lastFrame()).toContain("Name your hero");
    app.stdin.write("\r"); await wait(); // accept the suggested name
    expect(app.lastFrame()).toContain("choose a race");
    app.stdin.write("\r"); await wait();
    expect(app.lastFrame()).toContain("choose a class");
    app.stdin.write("\r"); await wait();
    expect(app.lastFrame()).toContain("background");
    app.stdin.write("\r"); await wait();
    app.stdin.write("\r"); await wait(); // Descend
    const frame = app.lastFrame() ?? "";
    expect(frame).toContain("Depth 1");
    expect(frame).toContain("@");
    app.unmount();
  });

  // If this fails: movement keys do nothing or the screen crashes while walking.
  it("survives a run of movement keys", async () => {
    const app = boot();
    for (let i = 0; i < 6; i++) { app.stdin.write("\r"); await wait(); }
    for (const k of ["d", "d", "s", "a", "w", "\u001B[C", "\u001B[B"]) { app.stdin.write(k); await wait(20); }
    expect(app.lastFrame()).toContain("Depth 1");
    app.unmount();
  });
});
