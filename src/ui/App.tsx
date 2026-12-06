/**
 * The application shell: builds the shared services (data, glyphs, memory, game master) and switches between the title,
 * creation wizard, game, legacy hall, settings and help screens. Below 80x24 it shows a resize notice and suspends the
 * screen underneath (still mounted, so nothing is lost) until the terminal is large enough again.
 */
import { Box, Text, useApp } from "ink";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type AiConfig, createProvider, getClaudeAuthStatus, type GmProvider, loadConfig, type ProviderId } from "../ai/index.js";
import type { GameData } from "../engine/data.js";
import { hasSave, loadGame, type GameState, SaveError } from "../game/state.js";
import { Narrator } from "../gm/narrator.js";
import { MemoryStore, resolveDataDir } from "../memory/index.js";
import { SuspendContext, useScreenSize } from "./components.js";
import { Create } from "./screens/Create.js";
import { Game } from "./screens/Game.js";
import { HelpScreen } from "./screens/Help.js";
import { Legacy } from "./screens/Legacy.js";
import { Settings } from "./screens/Settings.js";
import { Title, type TitleChoice } from "./screens/Title.js";
import { type Services, SvcContext } from "./services.js";
import { glyphsFor, MIN_COLUMNS, MIN_ROWS } from "./theme.js";
import { loadUiSettings, type UiSettings } from "./uiSettings.js";

export interface AppProps {
  data: GameData;
  /** Data files or entries skipped at load (shown as one line on the title screen). */
  dataWarnings?: readonly string[];
  ascii: boolean;
  seed?: string;
  provider?: ProviderId;
  /** Start the creation wizard straight away (the saved run, if any, is replaced once a new hero is made). */
  newGame?: boolean;
  saveDir?: string;
  configDir?: string;
  /** For tests: skip reading the AI config and use this provider (null: offline). */
  providerOverride?: GmProvider | null;
}

type Screen = "title" | "create" | "game" | "legacy" | "settings" | "help";

async function buildProvider(configDir: string | undefined, override: ProviderId | undefined): Promise<{ provider: GmProvider | null; warning?: string }> {
  let cfg: AiConfig;
  try { cfg = await loadConfig(configDir); } catch (e) { return { provider: null, warning: `AI settings unreadable (${(e as Error).message}); using the offline narrator.` }; }
  if (override) cfg = { ...cfg, provider: override };
  try {
    const provider = createProvider(cfg);
    if (cfg.provider === "claude-code") {
      const auth = await getClaudeAuthStatus({ cli: cfg.claude.cli });
      if (auth.state === "logged-out") return { provider, warning: "The Claude CLI is not signed in, so narration falls back to the offline narrator. Sign in under Settings > Claude login." };
      if (auth.state === "unavailable") return { provider, warning: `Claude CLI problem: ${auth.detail}` };
    }
    return { provider };
  } catch (e) { return { provider: null, warning: `${(e as Error).message}; using the offline narrator.` }; }
}

export function App(props: AppProps): ReactNode {
  const { data } = props;
  const { exit } = useApp();
  const { width, height } = useScreenSize();
  const saveDir = props.saveDir;
  const dir = saveDir ?? resolveDataDir();
  const glyphs = useMemo(() => glyphsFor(props.ascii), [props.ascii]);
  const [ui, setUi] = useState<UiSettings>(() => loadUiSettings(dir));
  const [store] = useState<{ store: MemoryStore | null; warning?: string }>(() => {
    try { return { store: MemoryStore.open(dir) }; } catch (e) { return { store: null, warning: `Memory unavailable (${(e as Error).message}); legacies will not be kept this session.` }; }
  });
  const [provider, setProvider] = useState<{ provider: GmProvider | null; warning?: string } | null>(props.providerOverride !== undefined ? { provider: props.providerOverride } : null);

  const reloadProvider = useCallback(async () => {
    if (props.providerOverride !== undefined) return;
    setProvider(await buildProvider(props.configDir, props.provider));
  }, [props.configDir, props.provider, props.providerOverride]);
  useEffect(() => { if (!provider) void reloadProvider(); }, [provider, reloadProvider]);

  const narrator = useMemo(() => new Narrator({ data, provider: provider?.provider ?? null, ...(store.store ? { store: store.store } : {}) }), [data, provider, store]);
  const svc: Services = useMemo(() => ({
    data, glyphs, saveDir, configDir: props.configDir, store: store.store, narrator, ui,
    setUi, reloadProvider, warnings: [props.dataWarnings?.length ? `Some book data could not be read and was skipped (${props.dataWarnings.length} problem${props.dataWarnings.length === 1 ? "" : "s"}): ${props.dataWarnings[0]}` : undefined, store.warning, provider?.warning].filter((w): w is string => Boolean(w)), seed: props.seed,
  }), [data, glyphs, saveDir, props.configDir, store, narrator, ui, reloadProvider, provider, props.seed, props.dataWarnings]);

  const [screen, setScreen] = useState<Screen>(props.newGame ? "create" : "title");
  const [gs, setGs] = useState<GameState | null>(null);
  const fresh = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [saveExists, setSaveExists] = useState(() => hasSave(dir));

  const toTitle = (): void => { setSaveExists(hasSave(dir)); setGs(null); setScreen("title"); };
  const choose = (c: TitleChoice): void => {
    setNotice(null);
    if (c === "quit") { exit(); return; }
    if (c === "continue") {
      try {
        const loaded = loadGame(dir, data);
        if (!loaded) { setNotice("No saved run found."); setSaveExists(false); return; }
        fresh.current = false;
        setGs(loaded);
        setScreen("game");
      } catch (e) {
        setNotice(e instanceof SaveError ? `The save could not be loaded: ${e.message}` : `The save could not be loaded: ${(e as Error).message}`);
      }
      return;
    }
    if (c === "new") { setScreen("create"); return; }
    setScreen(c);
  };

  const tooSmall = width < MIN_COLUMNS || height + 1 < MIN_ROWS;
  let body: ReactNode = null;
  if (!provider) body = <Text color="gray">Starting...</Text>;
  else if (screen === "title") body = <Title hasSave={saveExists} saveLabel={saveExists ? "resume your saved run" : ""} onChoose={choose} {...(notice ? { notice } : {})} />;
  else if (screen === "create") body = <Create onDone={(g) => { fresh.current = true; setGs(g); setScreen("game"); }} onCancel={toTitle} />;
  else if (screen === "game" && gs) body = <Game key={gs.runId} initial={gs} fresh={fresh.current} onExit={toTitle} />;
  else if (screen === "legacy") body = <Legacy onClose={toTitle} />;
  else if (screen === "settings") body = <Settings onClose={toTitle} />;
  else if (screen === "help") body = <HelpScreen onClose={toTitle} />;

  return (
    <SvcContext.Provider value={svc}>
      <SuspendContext.Provider value={tooSmall}>
        {tooSmall ? (
          <Box flexDirection="column" padding={1}>
            <Text color="yellow" bold>The terminal is too small.</Text>
            <Text>{`Please resize it to at least ${MIN_COLUMNS} x ${MIN_ROWS} (now ${width} x ${height + 1}).`}</Text>
          </Box>
        ) : null}
        <Box display={tooSmall ? "none" : "flex"} flexDirection="column">
          {body}
        </Box>
      </SuspendContext.Provider>
    </SvcContext.Provider>
  );
}
