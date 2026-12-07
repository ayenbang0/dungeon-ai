# dungeon-ai

A fifth-edition dungeon crawl for the terminal. You make a hero (with companions), go down through procedurally built floors, and fight turn-based battles on a grid. You can rest, cast spells, level up, and face a final boss. Death is permanent: a fallen hero's save is deleted and the hero goes into the Legacy Hall.

An AI game master can narrate the game, but it only narrates. The engine settles every roll, hit, saving throw, damage total and rule before the GM sees it. The GM's only tools look things up in the book catalogs and its own memory. It can remember story facts (NPCs, places, promises) across play sessions. If the GM is slow, fails, or isn't set up, the game narrates from the book text instead, so play never waits on the network.

## Install

You need Node.js 20 or newer. The game runs on Linux, macOS, and Windows (cmd, PowerShell, or Windows Terminal).

From a checkout of this repository:

```sh
npm install
npm run build
npm install -g .        # puts the `dungeon` command on your PATH
```

To install from a package file instead, run `npm pack`, then `npm install -g ./dungeon-ai-<version>.tgz`.

## Run

```sh
dungeon                 # play (16-bit pixel art; needs a truecolor terminal)
dungeon --new           # go straight to making a new hero
dungeon --seed moon     # same seed, same dungeon
dungeon --provider claude_code   # pick the game master for this session
dungeon --help
```

From a checkout without installing, run `npm start` (add flags after `--`). The game needs an interactive terminal of at least 80x24 with truecolor support.

With no settings at all, the game uses the offline narrator, which needs no API key and no network.

## Controls

Press `?` in the game for the full list.

| Exploring | |
|---|---|
| arrows, 1-9 (numpad) | move; walk into a monster to fight |
| `>` | take the stairs down |
| `f` | ambush monsters that haven't noticed you |
| `l` | light or put out a torch or lantern |
| `.` or `5` | wait |
| `r` / `R` | short rest / long rest |
| `i`, `b`, `c` | inventory, spellbook, character sheet |
| `g` | ask the game master |
| `L` | level-up choices |
| `S` | save |
| `q` / Esc | save and return to the title |

| Combat (your turn) | |
|---|---|
| arrows, 1-9 | step, or attack the monster there |
| `a` | attack (choose a weapon, then a target) |
| `c` | cast a spell (`[` `]` change the slot level) |
| `m` | move with a cursor |
| `d` / `D` / `x` | Dodge / Dash / Disengage |
| `f` | class features (Rage, Second Wind, Action Surge, Ki, Smite...) |
| `h`, `H`, `p`, `s` | Help, Hide, potion, stand up |
| `e` | end your turn |

While dice are rolling, Space skips the current roll and Esc or Enter skips all queued rolls.

## Game master providers

Choose the provider under **Settings** in the game, or pass `--provider` for one session. You can also set `"provider"` in the config file. Underscore spellings such as `anthropic_key` also work.

| Provider | What it uses | Setup |
|---|---|---|
| `mock` (default) | Offline narrator built from the book text | Nothing to set up |
| `claude_code` | Your installed [Claude Code](https://code.claude.com) CLI and its login | Install Claude Code, then sign in from the game: Settings > Game master = Claude Code CLI > Claude login > Enter (a browser opens; paste the code if the page shows one). Or run `claude auth login` yourself. The game never sees or stores the login and needs no API key; your Claude subscription pays. Set the model to `claude-sonnet-5-5` (or any id the CLI accepts) in Settings; it defaults to `sonnet`. |
| `anthropic_key` | Anthropic Messages API | Set `ANTHROPIC_API_KEY`, or enter the key in Settings. The default model is `claude-sonnet-5-5`. Other current models are `claude-haiku-5-5` (cheapest), `claude-opus-5-5` and `claude-fable-5-2`. |
| `openai_key` | OpenAI Chat Completions API | Set `OPENAI_API_KEY` or enter it in Settings, and set the model in Settings. |
| `opencode_go` | OpenCode Go (OpenAI-compatible) | Set `OPENCODE_API_KEY` or enter it in Settings. The default base URL is `https://opencode.ai/zen/go/v1`. Check it and the model name against your OpenCode Go plan, and change `baseUrls.opencode` / `models.opencode` in the config file if they differ. |
| `openai_via_claude_code` | The Claude Code CLI pointed at a gateway that serves an Anthropic-style endpoint for OpenAI models (for example LiteLLM or claude-code-router) | Run the gateway. Set `baseUrls.openaiViaClaudeCode` (default `http://localhost:4000`) and `models.openaiViaClaudeCode`. Put the gateway's key in the OpenAI key slot. Your own Anthropic credentials are never passed to the gateway. |

### Where settings and keys are stored

API keys are stored only in your user config file (written with owner-only permissions where the OS supports it) or read from environment variables. They are never written into the game folder or the package, and never shown or logged. Environment variables take precedence over the file.

| OS | Config file (`config.json`) | Saves, Legacy Hall, GM memory |
|---|---|---|
| Windows | `%APPDATA%\dungeon-ai\` | `%LOCALAPPDATA%\dungeon-ai\` |
| macOS, Linux | `$XDG_CONFIG_HOME/dungeon-ai/`, else `~/.config/dungeon-ai/` | `$XDG_DATA_HOME/dungeon-ai/`, else `~/.local/share/dungeon-ai/` |

To use other folders, set `DUNGEON_CONFIG_DIR` or `DUNGEON_DATA_DIR`.

The GM's memory is tagged per run. Past heroes (legacies) carry across runs. The store is capped (1000 notes, 5000 log lines), and the oldest and least important entries from finished runs are dropped first.

## Data provenance

All game content (monsters, spells, items, classes, rules and campaign material) comes from the owner's own copies of the books. It is summarised and paraphrased into the JSON under `data/`. The book PDFs have been removed from the repository now that extraction is finished, and the raw extraction scratch files (`raw/`) are not part of the package. The scripts in `tools/extract/` need those PDFs and `raw/` to run again. Only `dist/`, `data/` and this README ship.

## Development

```sh
npm test                 # vitest
npm run typecheck
npx tsx tools/pixel-contactsheet.ts   # render every sprite family to one PNG for visual review
```
