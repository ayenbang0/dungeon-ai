/**
 * Root component: title -> hero creation -> run -> death -> title.
 *
 * One job: own which screen is showing and build a fresh `Run` for each new hero. Heavy state (the run) lives in the Play screen's
 * `Run` object; this component only swaps screens.
 */
import React, { useState } from "react";
import { Box, Text, useApp } from "ink";
import type { GmProvider } from "../ai/index.js";
import type { MemoryStore } from "../memory/index.js";
import type { GameData } from "../engine/data.js";
import { createRng } from "../engine/rng.js";
import { buildHero } from "../game/create.js";
import { type Run, newRun } from "../game/run.js";
import { Create } from "./Create.js";
import { Menu } from "./Menu.js";
import { Play } from "./Play.js";
import type { Look } from "./theme.js";

export interface AppProps {
  readonly data: GameData;
  readonly provider: GmProvider;
  readonly store: MemoryStore;
  readonly look: Look;
  /** Seed source; injected so tests are deterministic. */
  readonly freshSeed: () => string;
}

type Screen = { k: "title" } | { k: "create" } | { k: "play"; run: Run } | { k: "error"; message: string };

export function App({ data, provider, store, look, freshSeed }: AppProps): React.ReactElement {
  const { exit } = useApp();
  const [screen, setScreen] = useState<Screen>({ k: "title" });

  if (screen.k === "title") {
    return (
      <Box flexDirection="column">
        <Text bold>DUNGEON GM</Text>
        <Text dimColor>A 5e dungeon crawl with an AI game master. Permadeath is always on.</Text>
        <Text dimColor>GM: {provider.label}  |  memories kept: {store.all().length}</Text>
        <Box marginTop={1}>
          <Menu look={look} items={[{ label: "New hero", value: "new" }, { label: "Quit", value: "quit" }]}
            onCancel={exit} onSelect={(v: string) => (v === "new" ? setScreen({ k: "create" }) : exit())} />
        </Box>
      </Box>
    );
  }
  if (screen.k === "create") {
    return (
      <Create data={data} look={look} onCancel={() => setScreen({ k: "title" })}
        onDone={(choices) => {
          const seed = freshSeed();
          try {
            const hero = buildHero(data, createRng(`${seed}:hero`), choices);
            setScreen({ k: "play", run: newRun(data, seed, [hero]) });
          } catch (e) {
            setScreen({ k: "error", message: (e as Error).message });
          }
        }} />
    );
  }
  if (screen.k === "error") {
    return (
      <Box flexDirection="column">
        <Text color="red">Could not create that hero: {screen.message}</Text>
        <Menu look={look} items={[{ label: "Back", value: "back" }]} onSelect={() => setScreen({ k: "create" })} onCancel={() => setScreen({ k: "title" })} />
      </Box>
    );
  }
  return <Play run={screen.run} provider={provider} store={store} look={look} onEnd={() => setScreen({ k: "title" })} onQuit={exit} />;
}
