/**
 * Settings: which game master narrates (provider, model, API keys) and how dice animate. Keys are typed masked, stored only
 * through saveConfig (the OS config dir, file mode 0600) and never shown again: the screen only says whether one is set.
 * The file is edited as stored, so keys that come from environment variables are never written to disk.
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Box, Text } from "ink";
import { type ReactNode, useEffect, useState } from "react";
import { type AiConfig, AiConfigSchema, PROVIDER_IDS, type ProviderId, redactConfig, resolveConfigDir, saveConfig } from "../../ai/index.js";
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

type Row = "provider" | "model" | "key-anthropic" | "key-openai" | "key-opencode" | "dice" | "save";
const ROWS: Row[] = ["provider", "model", "key-anthropic", "key-openai", "key-opencode", "dice", "save"];

async function readStoredConfig(dir: string | undefined): Promise<AiConfig> {
  const path = join(resolveConfigDir(dir), "config.json");
  let raw: string;
  try { raw = await readFile(path, "utf8"); } catch (e) {
    if ((e as { code?: string }).code === "ENOENT") return AiConfigSchema.parse({});
    throw e;
  }
  return AiConfigSchema.parse(JSON.parse(raw));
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

  useEffect(() => {
    readStoredConfig(configDir).then(setCfg, (e: Error) => setLoadErr(`The config file could not be read (${e.message}). Fix or delete it; nothing will be overwritten.`));
  }, [configDir]);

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
    if (row.startsWith("key-") && (input === "x" || key.delete || key.backspace)) {
      const k = row.slice(4) as KeyName;
      update((c) => ({ ...c, apiKeys: { ...c.apiKeys, [k]: undefined } }));
      return;
    }
    if (!key.return) return;
    if (row === "save") { void save(); return; }
    if (row === "model" && info?.model) { setEditing({ row, value: cfg.models[info.model] }); return; }
    if (row.startsWith("key-")) setEditing({ row, value: "" });
  });

  const submitEdit = (v: string): void => {
    if (!editing || !cfg) return;
    const val = v.trim();
    if (editing.row === "model" && info?.model && val) { const m = info.model; update((c) => ({ ...c, models: { ...c.models, [m]: val } })); }
    if (editing.row.startsWith("key-") && val) { const k = editing.row.slice(4) as KeyName; update((c) => ({ ...c, apiKeys: { ...c.apiKeys, [k]: val } })); }
    setEditing(null);
  };

  const red = cfg ? redactConfig(cfg) : null;
  const keyState = (k: KeyName): string => `${red?.apiKeys[k] ? "set (hidden)" : "not set"}${process.env[ENV[k]] ? `, env ${ENV[k]} present` : ""}`;
  const items: ListItem[] = cfg ? [
    { label: `Game master   ${info?.label ?? cfg.provider}`, hint: "left/right" },
    { label: `Model         ${info?.model ? cfg.models[info.model] : "(none)"}`, disabled: !info?.model, hint: info?.model ? "Enter to edit" : "" },
    { label: `Anthropic key ${keyState("anthropic")}`, hint: "Enter set, x clear", ...(info?.key === "anthropic" ? { color: "cyanBright" as Color } : {}) },
    { label: `OpenAI key    ${keyState("openai")}`, hint: "Enter set, x clear", ...(info?.key === "openai" ? { color: "cyanBright" as Color } : {}) },
    { label: `OpenCode key  ${keyState("opencode")}`, hint: "Enter set, x clear", ...(info?.key === "opencode" ? { color: "cyanBright" as Color } : {}) },
    { label: `Dice          ${DICE_LABEL[dice]}`, hint: "left/right" },
    { label: dirty ? "Save changes" : "Save", color: dirty ? "greenBright" : "gray" },
  ] : [];
  const needsKey = cfg && info?.key && !cfg.apiKeys[info.key] && !process.env[ENV[info.key]];

  return (
    <Frame title="Settings" g={g} width={width} height={height} color="cyanBright" footer={editing ? [["Enter", "keep"], ["Esc", "cancel"]] : [["up/down", "choose"], ["left/right", "change"], ["Enter", "edit / save"], ["Esc", "back"]]}>
      {loadErr ? <Text color="red" wrap="wrap">{loadErr}</Text> : null}
      {!cfg && !loadErr ? <Spinner g={g} label="Reading settings" /> : null}
      {cfg ? (
        <Box flexDirection="column">
          <SelectList items={items} index={idx} height={items.length} width={Math.min(90, width - 6)} g={g} active={!editing} />
          {editing ? (
            <Box marginTop={1}>
              <Text color="cyanBright">{editing.row === "model" ? "Model: " : `${editing.row.slice(4)} API key: `}</Text>
              <TextInput value={editing.value} onChange={(v) => setEditing({ ...editing, value: v })} onSubmit={submitEdit} onCancel={() => setEditing(null)} mask={editing.row !== "model"} width={Math.min(50, width - 30)} />
            </Box>
          ) : null}
          <Box marginTop={1} flexDirection="column">
            {needsKey ? <Text color="yellow">{`This game master needs the ${info?.key} key; without it the offline narrator is used.`}</Text> : null}
            <Text color="gray">{`Stored in ${resolveConfigDir(configDir)}. Keys are never displayed or logged.`}</Text>
            <Text color="gray">The game master only narrates; every roll and rule is resolved by the engine from the books.</Text>
          </Box>
        </Box>
      ) : null}
      {busy ? <Spinner g={g} label="Saving" /> : null}
      {status ? <Text color={status.color}>{status.text}</Text> : null}
    </Frame>
  );
}
