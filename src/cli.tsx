#!/usr/bin/env node
/**
 * The `dungeon` command. Parses flags, loads the book data bundled with the package, and starts the Ink app on the
 * terminal's alternate screen. Works in Windows cmd and PowerShell (only standard colours and cursor moves are used;
 * --ascii swaps box-drawing and block glyphs for plain ASCII where the font lacks them).
 */
import { render } from "ink";
import { normalizeProviderId, PROVIDER_IDS, type ProviderId } from "./ai/index.js";
import { loadGameData } from "./engine/data.js";
import { gameDataDir, packageVersion } from "./paths.js";
import { App } from "./ui/App.js";

const HELP = `dungeon: a fifth-edition dungeon crawl with an AI game master

Usage: dungeon [options]

Options:
  --ascii            plain ASCII glyphs (for terminals or fonts without box drawing)
  --seed <text>      seed for the next new game (same seed, same dungeon)
  --provider <id>    game master for this session: ${PROVIDER_IDS.join(", ")}
                     (underscores also work, e.g. anthropic_key)
  --new              go straight to creating a new hero
  --help, -h         show this help
  --version, -v      show the version

Settings (game master, API keys, dice speed) are changed in the game under Settings.
The default game master is offline and needs no network.`;

interface Flags { ascii: boolean; seed?: string; provider?: ProviderId; newGame: boolean; help: boolean; version: boolean }

export function parseFlags(argv: readonly string[]): Flags {
  const f: Flags = { ascii: false, newGame: false, help: false, version: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    const [name, inline] = a.startsWith("--") && a.includes("=") ? [a.slice(0, a.indexOf("=")), a.slice(a.indexOf("=") + 1)] : [a, undefined];
    const value = (): string => {
      const v = inline ?? argv[++i];
      if (v === undefined || v === "") throw new Error(`${name} needs a value`);
      return v;
    };
    switch (name) {
      case "--ascii": f.ascii = true; break;
      case "--seed": f.seed = value(); break;
      case "--provider": {
        const v = value();
        const id = normalizeProviderId(v);
        if (!id) throw new Error(`unknown provider "${v}" (choose from ${PROVIDER_IDS.join(", ")})`);
        f.provider = id;
        break;
      }
      case "--new": f.newGame = true; break;
      case "--help": case "-h": f.help = true; break;
      case "--version": case "-v": f.version = true; break;
      default: throw new Error(`unknown option ${a} (try --help)`);
    }
  }
  return f;
}

async function main(): Promise<void> {
  let flags: Flags;
  try { flags = parseFlags(process.argv.slice(2)); } catch (e) {
    process.stderr.write(`dungeon: ${(e as Error).message}\n`);
    process.exitCode = 2;
    return;
  }
  if (flags.help) { process.stdout.write(`${HELP}\n`); return; }
  if (flags.version) { process.stdout.write(`${packageVersion()}\n`); return; }
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    process.stderr.write("dungeon: needs an interactive terminal (a TTY). Run it directly in cmd, PowerShell or a terminal emulator.\n");
    process.exitCode = 1;
    return;
  }
  let data;
  const dataWarnings: string[] = [];
  try { data = loadGameData(gameDataDir(), { lenient: true, warnings: dataWarnings }); } catch (e) {
    process.stderr.write(`dungeon: could not load the game data: ${(e as Error).message}\n`);
    process.exitCode = 1;
    return;
  }
  const app = render(
    <App data={data} dataWarnings={dataWarnings} ascii={flags.ascii} newGame={flags.newGame} {...(flags.seed ? { seed: flags.seed } : {})} {...(flags.provider ? { provider: flags.provider } : {})} />,
    { alternateScreen: true, exitOnCtrlC: true },
  );
  await app.waitUntilExit();
}

// Importing this module (tests read parseFlags) must not start the game.
if (!process.env["VITEST"]) void main();
