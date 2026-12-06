#!/usr/bin/env node
/**
 * Entry point: loads game data, the AI config and the memory store, then renders the Ink app.
 *
 * One job: wire real dependencies into `App`. A broken AI config degrades to the offline mock narrator with a printed warning;
 * broken game data is fatal (never play on partial data).
 */
import React from "react";
import { render } from "ink";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createProvider, loadConfig, MockProvider, type GmProvider } from "./ai/index.js";
import { loadGameData } from "./engine/data.js";
import { MemoryStore } from "./memory/index.js";
import { App } from "./ui/App.js";
import { lookFromEnv } from "./ui/theme.js";

const HELP = `dungeon - a 5e terminal roguelike with an AI game master

Usage: dungeon [--ascii] [--help]
  --ascii   plain ASCII glyphs (also DUNGEON_ASCII=1)
Narration comes from the provider in the AI config (default: offline mock). Set DUNGEON_CONFIG_DIR to use another config folder.
`;

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.includes("--help") || args.includes("-h")) { process.stdout.write(HELP); return; }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("dungeon needs an interactive terminal.\n");
    process.exitCode = 1;
    return;
  }
  const env = { ...process.env, ...(args.includes("--ascii") ? { DUNGEON_ASCII: "1" } : {}) };
  const data = loadGameData(fileURLToPath(new URL("../data", import.meta.url)));
  let provider: GmProvider;
  try {
    provider = createProvider(await loadConfig());
  } catch (e) {
    process.stderr.write(`AI config problem (${(e as Error).message}); using the offline narrator.\n`);
    provider = new MockProvider();
  }
  const store = MemoryStore.open();
  const app = render(<App data={data} provider={provider} store={store} look={lookFromEnv(env)} freshSeed={() => randomUUID()} />);
  await app.waitUntilExit();
}

main().catch((e: unknown) => {
  process.stderr.write(`${e instanceof Error ? e.message : String(e)}\n`);
  process.exitCode = 1;
});
