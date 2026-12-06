/**
 * Settings: which game master narrates (provider, model, API keys) and how dice animate. Keys are typed masked, stored only
 * through saveConfig (the OS config dir, file mode 0600) and never shown again: the screen only says whether one is set.
 * The file is edited as stored, so keys that come from environment variables are never written to disk.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Box, Text } from "ink";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { type AiConfig, AiConfigSchema, type ClaudeAuthStatus, claudeLogout, getClaudeAuthStatus, type LoginSession, PROVIDER_IDS, type ProviderId, redactConfig, resolveConfigDir, saveConfig, startClaudeLogin } from "../../ai/index.js";
import { useKeys, Frame, type ListItem, SelectList, Spinner, TextInput, listKey, useScreenSize } from "../components.js";
import { useSvc } from "../services.js";
import type { Color } from "../theme.js";
import { DICE_SPEEDS, saveUiSettings } from "../uiSettings.js";
import { resolveDataDir } from "../../memory/index.js";

type KeyName = "anthropic" | "openai" | "opencode";
type ModelName = keyof AiConfig["models"];

const PROVIDER_INFO: Record<ProviderId, { label: string; key?: KeyName; model?: ModelName }> = {
  "mock": { label: "Offline (book text, no network)" },
  "anthropic-key": { label: "Anthropic API key", key: "anthropic", model: "anthropic" },
  "openai-key": { label: "OpenAI API key", key: "openai", model: "openai" },
  "opencode-go": { label: "OpenCode Go API key", key: "opencode", model: "opencode" },
  "claude-code": { label: "Claude Code CLI (your login)", model: "claudeCode" },
  "openai-via-claude-code": { label: "OpenAI-compatible proxy via Claude Code", key: "openai", model: "openaiViaClaudeCode" },
};
const ENV: Record<KeyName, string> = { anthropic: "ANTHROPIC_API_KEY", openai: "OPENAI_API_KEY", opencode: "OPENCODE_API_KEY" };
const DICE_LABEL = { full: "full animation", fast: "fast (only d20s spin)", off: "off (instant)" } as const;

type Row = "provider" | "model" | "account" | "key-anthropic" | "key-openai" | "key-opencode" | "dice" | "save";
const ROWS: Row[] = ["provider", "model", "account", "key-anthropic", "key-openai", "key-opencode", "dice", "save"];

async function readStoredConfig(dir: string | undefined): Promise<AiConfig> {
  const path = join(resolveConfigDir(dir), "config.json");
  let raw: string;
  try { raw = await readFile(path, "utf8"); } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return AiConfigSchema.parse({});
    throw e;
  }
  return AiConfigSchema.parse(JSON.parse(raw));
}

/** One line saying whether the Claude CLI is signed in. */
function accountText(a: ClaudeAuthStatus | "checking" | "signing-in" | null): string {
  if (a === null || a === "checking") return "checking...";
  if (a === "signing-in") return "signing in (see below)";
  if (a.state === "logged-in") return `signed in${a.email ? ` as ${a.email}` : ""} (${a.method}${a.plan ? `, ${a.plan}` : ""})`;
  if (a.state === "logged-out") return "not signed in";
  return `unavailable: ${a.detail}`;
}

export function Settings(props: { onClose: () => void }): ReactNode {
  const svc = useSvc();
  const { glyphs: g, ui, setUi, configDir, saveDir } = svc;
  const { width, height } = useScreenSize();
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [idx, setIdx] = useState(0);
  const [editing, setEditing] = useState<null | { row: Row; value: string }>(null);
  const [dice, setDice] = useState(ui.dice);
  const [status, setStatus] = useState<{ text: string; color: Color } | null>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [account, setAccount] = useState<ClaudeAuthStatus | "checking" | "signing-in" | null>(null);
  const [loginUrl, setLoginUrl] = useState<string | null>(null);
  const login = useRef<LoginSession | null>(null);

  useEffect(() => {
    readStoredConfig(configDir).then(setCfg, (e: Error) => setLoadErr(`The config file could not be read (${e.message}). Fix or delete it; nothing will be overwritten.`));
  }, [configDir]);

  const claudeCli = cfg?.claude.cli;
  const usesClaudeLogin = cfg?.provider === "claude-code";
  useEffect(() => {
    if (!usesClaudeLogin || login.current) return;
    const ctl = new AbortController();
    setAccount("checking");
    getClaudeAuthStatus({ ...(claudeCli ? { cli: claudeCli } : {}), signal: ctl.signal }).then(setAccount, () => undefined);
    return () => ctl.abort();
  }, [usesClaudeLogin, claudeCli]);
  useEffect(() => () => login.current?.cancel(), []);

  const beginLogin = (): void => {
    if (!cfg || login.current) return;
    setAccount("signing-in");
    setLoginUrl(null);
    setStatus(null);
    const session = startClaudeLogin({ cli: cfg.claude.cli, onUrl: setLoginUrl });
    login.current = session;
    setEditing({ row: "account", value: "" });
    void session.result.then(async (r) => {
      if (login.current !== session) return;
      login.current = null;
      setEditing(null);
      setLoginUrl(null);
      if (r.ok) {
        setAccount(r.status);
        setStatus({ text: "Signed in to Claude.", color: "green" });
        await svc.reloadProvider();
      } else {
        setAccount(await getClaudeAuthStatus({ cli: cfg.claude.cli }));
        if (r.reason !== "cancelled") setStatus({ text: `Sign-in failed: ${r.detail}`, color: "red" });
      }
    });
  };
  const cancelLogin = (): void => { login.current?.cancel(); };
  const signOut = async (): Promise<void> => {
    if (!cfg) return;
    setAccount("checking");
    setAccount(await claudeLogout({ cli: cfg.claude.cli }));
    setStatus({ text: "Signed out of Claude.", color: "green" });
    await svc.reloadProvider();
  };

  const info = cfg ? PROVIDER_INFO[cfg.provider] : undefined;
  const update = (f: (c: AiConfig) => AiConfig): void => { if (cfg) { setCfg(f(cfg)); setDirty(true); setStatus(null); } };

  const save = async (): Promise<void> => {
    if (!cfg) return;
    setBusy(true);
    try {
      await saveConfig(cfg, configDir);
      const next = { ...ui, dice };
      saveUiSettings(saveDir ?? resolveDataDir(), next);
      setUi(next);
      await svc.reloadProvider();
      setDirty(false);
      setStatus({ text: "Saved.", color: "green" });
    } catch (e) {
      setStatus({ text: `Could not save: ${(e as Error).message}`, color: "red" });
    } finally {
      setBusy(false);
    }
  };

  useKeys((input, key) => {
    if (busy || editing) return;
    if (key.escape) { props.onClose(); return; }
    const ni = listKey(input, key, idx, ROWS.length);
    if (ni !== null) { setIdx(ni); return; }
    const row = ROWS[idx];
    if (!cfg || !row) return;
    const step = key.leftArrow ? -1 : key.rightArrow || input === " " ? 1 : 0;
    if (row === "provider" && step) {
      const i = PROVIDER_IDS.indexOf(cfg.provider);
      update((c) => ({ ...c, provider: PROVIDER_IDS[(i + step + PROVIDER_IDS.length) % PROVIDER_IDS.length] as ProviderId }));
      return;
    }
    if (row === "dice" && step) {
      setDice(DICE_SPEEDS[(DICE_SPEEDS.indexOf(dice) + step + DICE_SPEEDS.length) % DICE_SPEEDS.length] ?? "full");
      setDirty(true);
      return;
    }
    if (row === "account" && input === "x" && usesClaudeLogin) { void signOut(); return; }
    if (row.startsWith("key-") && (input === "x" || key.delete || key.backspace)) {
      const k = row.slice(4) as KeyName;
      update((c) => ({ ...c, apiKeys: { ...c.apiKeys, [k]: undefined } }));
      return;
    }
    if (!key.return) return;
    if (row === "save") { void save(); return; }
    if (row === "account") { if (usesClaudeLogin) beginLogin(); return; }
    if (row === "model" && info?.model) { setEditing({ row, value: cfg.models[info.model] }); return; }
    if (row.startsWith("key-")) setEditing({ row, value: "" });
  });

  const submitEdit = (v: string): void => {
    if (!editing || !cfg) return;
    const val = v.trim();
    if (editing.row === "account") {
      if (!val) return;
      try { login.current?.submitCode(val); setEditing({ row: "account", value: "" }); setStatus({ text: "Code sent; waiting for the CLI.", color: "gray" }); } catch (e) { setStatus({ text: (e as Error).message, color: "red" }); }
      return;
    }
    if (editing.row === "model" && info?.model && val) { const m = info.model; update((c) => ({ ...c, models: { ...c.models, [m]: val } })); }
    if (editing.row.startsWith("key-") && val) { const k = editing.row.slice(4) as KeyName; update((c) => ({ ...c, apiKeys: { ...c.apiKeys, [k]: val } })); }
    setEditing(null);
  };

  const red = cfg ? redactConfig(cfg) : null;
  const keyState = (k: KeyName): string => `${red?.apiKeys[k] ? "set (hidden)" : "not set"}${process.env[ENV[k]] ? `, env ${ENV[k]} present` : ""}`;
  const items: ListItem[] = cfg ? [
    { label: `Game master   ${info?.label ?? cfg.provider}`, hint: "left/right" },
    { label: `Model         ${info?.model ? cfg.models[info.model] : "(none)"}`, disabled: !info?.model, hint: info?.model ? "Enter to edit" : "" },
    { label: `Claude login  ${usesClaudeLogin ? accountText(account) : "(only for the Claude Code CLI game master)"}`, disabled: !usesClaudeLogin, hint: usesClaudeLogin ? "Enter sign in, x sign out" : "" },
    { label: `Anthropic key ${keyState("anthropic")}`, hint: "Enter set, x clear", ...(info?.key === "anthropic" ? { color: "cyanBright" as Color } : {}) },
    { label: `OpenAI key    ${keyState("openai")}`, hint: "Enter set, x clear", ...(info?.key === "openai" ? { color: "cyanBright" as Color } : {}) },
    { label: `OpenCode key  ${keyState("opencode")}`, hint: "Enter set, x clear", ...(info?.key === "opencode" ? { color: "cyanBright" as Color } : {}) },
    { label: `Dice          ${DICE_LABEL[dice]}`, hint: "left/right" },
    { label: dirty ? "Save changes" : "Save", color: dirty ? "greenBright" : "gray" },
  ] : [];
  const needsKey = cfg && info?.key && !cfg.apiKeys[info.key] && !process.env[ENV[info.key]];

  return (
    <Frame title="Settings" g={g} width={width} height={height} color="cyanBright" footer={editing?.row === "account" ? [["Enter", "send code"], ["Esc", "cancel sign-in"]] : editing ? [["Enter", "keep"], ["Esc", "cancel"]] : [["up/down", "choose"], ["left/right", "change"], ["Enter", "edit / save"], ["Esc", "back"]]}>
      {loadErr ? <Text color="red" wrap="wrap">{loadErr}</Text> : null}
      {!cfg && !loadErr ? <Spinner g={g} label="Reading settings" /> : null}
      {cfg ? (
        <Box flexDirection="column">
          <SelectList items={items} index={idx} height={items.length} width={Math.min(90, width - 6)} g={g} active={!editing} />
          {editing?.row === "account" ? (
            <Box marginTop={1} flexDirection="column">
              <Text wrap="wrap">Your browser should open to sign in to Claude. If it did not, open this address:</Text>
              <Text color="cyanBright" wrap="wrap">{loginUrl ?? "(waiting for the CLI...)"}</Text>
              <Text wrap="wrap">If the page shows a code, paste it here and press Enter. Otherwise it finishes by itself.</Text>
              <Box>
                <Text color="cyanBright">Code: </Text>
                <TextInput value={editing.value} onChange={(v) => setEditing({ ...editing, value: v })} onSubmit={submitEdit} onCancel={cancelLogin} maxLength={500} width={Math.min(50, width - 30)} />
              </Box>
            </Box>
          ) : editing ? (
            <Box marginTop={1}>
              <Text color="cyanBright">{editing.row === "model" ? "Model: " : `${editing.row.slice(4)} API key: `}</Text>
              <TextInput value={editing.value} onChange={(v) => setEditing({ ...editing, value: v })} onSubmit={submitEdit} onCancel={() => setEditing(null)} mask={editing.row !== "model"} width={Math.min(50, width - 30)} />
            </Box>
          ) : null}
          <Box marginTop={1} flexDirection="column">
            {needsKey ? <Text color="yellow">{`This game master needs the ${info?.key} key; without it the offline narrator is used.`}</Text> : null}
            <Text color="gray">{`Stored in ${resolveConfigDir(configDir)}. Keys are never displayed or logged.`}</Text>
            {usesClaudeLogin ? <Text color="gray">Uses your Claude subscription through the claude CLI; this game never sees or stores the login.</Text> : null}
            <Text color="gray">The game master only narrates; every roll and rule is resolved by the engine from the books.</Text>
          </Box>
        </Box>
      ) : null}
      {busy ? <Spinner g={g} label="Saving" /> : null}
      {status ? <Text color={status.color}>{status.text}</Text> : null}
    </Frame>
  );
}
