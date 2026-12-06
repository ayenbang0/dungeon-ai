/**
 * AI provider configuration: load/save, env overrides, redaction, factory.
 *
 * One job: own the `{provider, models, baseUrls, apiKeys, claude}` document in
 * the OS user config dir (Windows `%APPDATA%/dungeon-ai/config.json`, else
 * `$XDG_CONFIG_HOME` or `~/.config`), validated with zod, written atomically
 * (temp file + rename, mode 0o600 where supported), with `*_API_KEY` env
 * overrides and a secret-free view for display. API keys live only here and in
 * env — never in the repo.
 */
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { AnthropicProvider, ANTHROPIC_DEFAULT_BASE_URL, ANTHROPIC_DEFAULT_MODEL } from "./anthropic.js";
import {
  createOpencodeGoProvider,
  createOpenAiKeyProvider,
  OPENAI_DEFAULT_BASE_URL,
  OPENCODE_GO_DEFAULT_BASE_URL,
} from "./openai.js";
import { ClaudeCodeProvider, createOpenAiViaClaudeCode, type SpawnFn } from "./claudeCode.js";
import { MockProvider } from "./mock.js";
import { assertNever, normalizeProviderId, PROVIDER_IDS, type FetchFn, type GmProvider, type ProviderId } from "./types.js";

/**
 * Zod schema for the config document; defaults fill every section so `{}` is valid.
 * Pre: input is parsed JSON. Post: a complete AiConfig. Throws: ZodError on bad shapes.
 */
export const AiConfigSchema = z.object({
  // Accepts the spec's underscore spellings (`anthropic_key`) as well as the ids.
  provider: z
    .preprocess((v) => (v === undefined ? v : (normalizeProviderId(v) ?? v)), z.enum(PROVIDER_IDS))
    .default("mock"),
  models: z
    .object({
      anthropic: z.string().min(1).default(ANTHROPIC_DEFAULT_MODEL),
      openai: z.string().min(1).default("gpt-4o-mini"),
      opencode: z.string().min(1).default("default"),
      claudeCode: z.string().min(1).default("sonnet"),
      openaiViaClaudeCode: z.string().min(1).default("default"),
    })
    .prefault({}),
  baseUrls: z
    .object({
      anthropic: z.string().min(1).default(ANTHROPIC_DEFAULT_BASE_URL),
      openai: z.string().min(1).default(OPENAI_DEFAULT_BASE_URL),
      opencode: z.string().min(1).default(OPENCODE_GO_DEFAULT_BASE_URL),
      openaiViaClaudeCode: z.string().min(1).default("http://localhost:4000"),
    })
    .prefault({}),
  apiKeys: z
    .object({
      anthropic: z.string().optional(),
      openai: z.string().optional(),
      opencode: z.string().optional(),
    })
    .prefault({}),
  claude: z
    .object({
      cli: z.string().min(1).default("claude"),
      timeoutMs: z.number().int().positive().default(60_000),
    })
    .prefault({}),
});

/** Validated AI configuration document. */
export type AiConfig = z.infer<typeof AiConfigSchema>;

/**
 * Resolves the config directory: explicit arg wins, then `DUNGEON_CONFIG_DIR`
 * (the test seam), then the OS user config dir.
 * Pre: none. Post: absolute-ish directory path (not created). Throws: Error
 * when no location is determinable (Windows without %APPDATA%).
 */
export function resolveConfigDir(explicitDir?: string): string {
  if (explicitDir) return explicitDir;
  const override = process.env["DUNGEON_CONFIG_DIR"];
  if (override) return override;
  if (process.platform === "win32") {
    const appData = process.env["APPDATA"];
    if (!appData) {
      throw new Error("cannot locate config dir: APPDATA is unset, set DUNGEON_CONFIG_DIR instead");
    }
    return join(appData, "dungeon-ai");
  }
  const xdg = process.env["XDG_CONFIG_HOME"];
  return join(xdg ? xdg : join(homedir(), ".config"), "dungeon-ai");
}

/**
 * Applies `*_API_KEY` env overrides on top of file config (env wins).
 * Pre: config is schema-valid. Post: copy with non-empty env keys merged in.
 * Throws: never.
 */
function withEnvOverrides(config: AiConfig): AiConfig {
  const anthropic = process.env["ANTHROPIC_API_KEY"];
  const openai = process.env["OPENAI_API_KEY"];
  const opencode = process.env["OPENCODE_API_KEY"];
  return {
    ...config,
    apiKeys: {
      ...config.apiKeys,
      ...(anthropic ? { anthropic } : {}),
      ...(openai ? { openai } : {}),
      ...(opencode ? { opencode } : {}),
    },
  };
}

/**
 * Loads and validates the config document; missing file means all defaults.
 * Env overrides always apply on top.
 * Pre: `explicitDir` (or the resolved dir) may not exist. Post: schema-valid
 * config with env keys merged. Throws: Error on unreadable/unparsable files
 * or schema violations (crash loudly — a half-config must not boot).
 */
export async function loadConfig(explicitDir?: string): Promise<AiConfig> {
  const path = join(resolveConfigDir(explicitDir), "config.json");
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch (err) {
    if (typeof err === "object" && err !== null && "code" in err && err.code === "ENOENT") {
      return withEnvOverrides(AiConfigSchema.parse({}));
    }
    throw err;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`invalid JSON in AI config at ${path}`);
  }
  return withEnvOverrides(AiConfigSchema.parse(parsed));
}

/**
 * Validates and saves the config atomically (temp file + rename) with mode
 * 0o600 where supported (explicit chmod off-Windows; `mode` option everywhere).
 * Pre: config is schema-validatable. Post: `config.json` holds the document;
 * resolves the file path. Throws: ZodError on invalid config; IO errors propagate.
 */
export async function saveConfig(config: AiConfig, explicitDir?: string): Promise<string> {
  const validated = AiConfigSchema.parse(config);
  const dir = resolveConfigDir(explicitDir);
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, "config.json");
  const tmp = join(dir, `config.json.${process.pid}.tmp`);
  await writeFile(tmp, `${JSON.stringify(validated, null, 2)}\n`, { mode: 0o600 });
  if (process.platform !== "win32") await chmod(tmp, 0o600);
  await rename(tmp, path);
  return path;
}

/** Secret-free view of stored keys: present keys show as `"***"`, absent as undefined. */
export interface RedactedApiKeys {
  readonly anthropic?: string;
  readonly openai?: string;
  readonly opencode?: string;
}

/** Secret-free view of the config, safe for display and logs. */
export interface RedactedAiConfig extends Omit<AiConfig, "apiKeys"> {
  readonly apiKeys: RedactedApiKeys;
}

/**
 * Returns a display-safe copy of the config: every present key becomes `"***"`.
 * Pre: config is schema-valid. Post: result JSON contains no key material.
 * Throws: never.
 */
export function redactConfig(config: AiConfig): RedactedAiConfig {
  const mask = (key: string | undefined): string | undefined => (key ? "***" : undefined);
  return {
    ...config,
    apiKeys: {
      anthropic: mask(config.apiKeys.anthropic),
      openai: mask(config.apiKeys.openai),
      opencode: mask(config.apiKeys.opencode),
    },
  };
}

/** Injectable seams for provider construction (fetch spawn stubs in tests). */
export interface ProviderDeps {
  readonly fetchImpl?: FetchFn;
  readonly spawnImpl?: SpawnFn;
}

/**
 * Builds the configured provider. The `switch` is exhaustive over ProviderId.
 * Pre: config is schema-valid; key-based providers need their key in config
 * or env (message names the variable, never the value). Post: ready GmProvider.
 * Throws: Error when a required key/baseUrl is missing.
 */
export function createProvider(config: AiConfig, deps: ProviderDeps = {}): GmProvider {
  const provider: ProviderId = config.provider;
  switch (provider) {
    case "mock":
      return new MockProvider();
    case "openai-key": {
      if (!config.apiKeys.openai) {
        throw new Error("openai-key provider needs apiKeys.openai (config file or OPENAI_API_KEY)");
      }
      return createOpenAiKeyProvider({
        model: config.models.openai,
        apiKey: config.apiKeys.openai,
        baseUrl: config.baseUrls.openai,
        fetchImpl: deps.fetchImpl,
      });
    }
    case "opencode-go": {
      if (!config.apiKeys.opencode) {
        throw new Error("opencode-go provider needs apiKeys.opencode (config file or OPENCODE_API_KEY)");
      }
      return createOpencodeGoProvider({
        model: config.models.opencode,
        apiKey: config.apiKeys.opencode,
        baseUrl: config.baseUrls.opencode,
        fetchImpl: deps.fetchImpl,
      });
    }
    case "anthropic-key": {
      if (!config.apiKeys.anthropic) {
        throw new Error("anthropic-key provider needs apiKeys.anthropic (config file or ANTHROPIC_API_KEY)");
      }
      return new AnthropicProvider({
        model: config.models.anthropic,
        apiKey: config.apiKeys.anthropic,
        baseUrl: config.baseUrls.anthropic,
        fetchImpl: deps.fetchImpl,
      });
    }
    case "claude-code":
      return new ClaudeCodeProvider({
        cli: config.claude.cli,
        model: config.models.claudeCode,
        timeoutMs: config.claude.timeoutMs,
        spawnImpl: deps.spawnImpl,
      });
    case "openai-via-claude-code": {
      if (!config.apiKeys.openai) {
        throw new Error("openai-via-claude-code needs apiKeys.openai (config file or OPENAI_API_KEY)");
      }
      return createOpenAiViaClaudeCode({
        baseUrl: config.baseUrls.openaiViaClaudeCode,
        apiKey: config.apiKeys.openai,
        model: config.models.openaiViaClaudeCode,
        cli: config.claude.cli,
        timeoutMs: config.claude.timeoutMs,
        spawnImpl: deps.spawnImpl,
      });
    }
    default:
      return assertNever(provider);
  }
}
