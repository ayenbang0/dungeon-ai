/**
 * Config persistence and tool-loop tests. Config uses an isolated temp dir via
 * DUNGEON_CONFIG_DIR; API-key env vars are saved, scrubbed, and restored.
 */
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  AiConfigSchema,
  createProvider,
  loadConfig,
  redactConfig,
  resolveConfigDir,
  saveConfig,
  type AiConfig,
} from "../src/ai/config.js";
import { runToolLoop, ToolLoopExhausted } from "../src/ai/loop.js";
import { MockProvider } from "../src/ai/mock.js";
import { PROVIDER_IDS, type FetchFn, type GmProvider } from "../src/ai/types.js";

const ENV_KEYS = ["DUNGEON_CONFIG_DIR", "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "OPENCODE_API_KEY"] as const;

let savedEnv: Record<string, string | undefined> = {};
let tempDir = "";

/** Snapshot env and point config at a fresh temp dir (tests only). */
beforeEach(async () => {
  savedEnv = {};
  for (const key of ENV_KEYS) savedEnv[key] = process.env[key];
  for (const key of ENV_KEYS) delete process.env[key];
  tempDir = await mkdtemp(join(tmpdir(), "dungeon-ai-test-"));
  process.env["DUNGEON_CONFIG_DIR"] = tempDir;
});

/** Restore env (tests only). */
afterEach(() => {
  for (const key of ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

/** Full valid config with dummy keys for factory tests (tests only). */
function fullConfig(provider: AiConfig["provider"]): AiConfig {
  return AiConfigSchema.parse({
    provider,
    apiKeys: { anthropic: "a", openai: "o", opencode: "g" },
  });
}

describe("ai config", () => {
  // If this fails: config is lost or corrupted between sessions.
  it("roundtrips through the config file", async () => {
    const config = AiConfigSchema.parse({
      provider: "openai-key",
      models: { openai: "gpt-test" },
      baseUrls: { openai: "https://example.test/v1" },
      apiKeys: { openai: "file-key" },
      claude: { cli: "claude", timeoutMs: 5000 },
    });
    const path = await saveConfig(config);
    expect(path).toBe(join(tempDir, "config.json"));
    const raw = JSON.parse(await readFile(path, "utf8")) as unknown;
    expect(raw).toMatchObject({ provider: "openai-key" });
    await expect(loadConfig()).resolves.toEqual(config);
  });

  // If this fails: fresh installs crash instead of starting with mock defaults.
  it("loads defaults when no file exists", async () => {
    const config = await loadConfig(join(tempDir, "missing-dir"));
    expect(config.provider).toBe("mock");
    expect(config.models.anthropic).toBe("claude-sonnet-5-5");
  });

  // If this fails: secret env vars are ignored and key-based providers fail.
  it("prefers API-key env vars over the file", async () => {
    await saveConfig(AiConfigSchema.parse({ provider: "mock", apiKeys: { openai: "file-key" } }));
    process.env["OPENAI_API_KEY"] = "env-key";
    expect((await loadConfig()).apiKeys.openai).toBe("env-key");
  });

  // If this fails: real keys can reach display output and logs.
  it("redacts stored keys for display", async () => {
    const redacted = redactConfig(fullConfig("openai-key"));
    expect(redacted.apiKeys.openai).toBe("***");
    expect(JSON.stringify(redacted)).not.toContain("file-key");
    expect(JSON.stringify(redacted)).not.toContain('"openai":"o"');
    expect(redacted.provider).toBe("openai-key");
  });

  // If this fails: DUNGEON_CONFIG_DIR isolation is broken and tests touch real config.
  it("resolves an explicit dir first", () => {
    expect(resolveConfigDir("/tmp/x")).toBe("/tmp/x");
    expect(resolveConfigDir()).toBe(tempDir);
  });

  // If this fails: a provider id has no factory branch (non-exhaustive switch).
  it("creates every provider id", () => {
    const throwingFetch: FetchFn = () => {
      throw new Error("must not hit network in factory test");
    };
    for (const id of PROVIDER_IDS) {
      const provider = createProvider(fullConfig(id), {
        fetchImpl: throwingFetch,
        spawnImpl: () => Promise.resolve({ stdout: "{}", stderr: "", exitCode: 0 }),
      });
      expect(provider.id).toBe(id);
    }
  });

  // If this fails: missing keys boot into confusing downstream errors.
  it("names the missing key source without leaking values", () => {
    const err = (() => {
      try {
        createProvider(AiConfigSchema.parse({ provider: "anthropic-key" }));
        return null;
      } catch (e: unknown) {
        return e;
      }
    })();
    expect(err).toBeInstanceOf(Error);
    if (!(err instanceof Error)) throw new Error("expected Error");
    expect(err.message).toContain("ANTHROPIC_API_KEY");
  });
});

describe("tool loop", () => {
  // If this fails: GM tool calls never execute or results never feed back.
  it("executes tool calls and returns the follow-up text", async () => {
    const provider = new MockProvider([
      {
        text: "rolling",
        toolCalls: [{ id: "r1", name: "roll", arguments: { sides: 20 } }],
        stopReason: "tool_calls",
      },
      { text: "you rolled well", toolCalls: [], stopReason: "stop" },
    ]);
    const seen: string[] = [];
    const result = await runToolLoop({
      provider,
      system: "sys",
      messages: [{ role: "user", content: "attack" }],
      tools: [{ name: "roll", description: "roll", parameters: { type: "object" } }],
      executeTool: (call) => {
        seen.push(`${call.name}:${JSON.stringify(call.arguments)}`);
        return Promise.resolve("natural 20");
      },
    });
    expect(result.text).toBe("you rolled well");
    expect(result.rounds).toBe(2);
    expect(seen).toEqual(['roll:{"sides":20}']);
    expect(result.toolCalls).toEqual([
      { call: { id: "r1", name: "roll", arguments: { sides: 20 } }, result: "natural 20" },
    ]);
    expect(result.transcript.map((m) => m.role)).toEqual(["user", "assistant", "tool", "assistant"]);
    expect(provider.calls).toHaveLength(2);
  });

  // If this fails: a stuck model loops forever instead of failing loudly.
  it("throws ToolLoopExhausted with pending calls", async () => {
    const stubborn: GmProvider = {
      id: "mock",
      label: "stubborn",
      complete: () =>
        Promise.resolve({
          text: "",
          toolCalls: [{ id: "k", name: "t", arguments: {} }],
          stopReason: "tool_calls" as const,
        }),
    };
    const err = await runToolLoop({
      provider: stubborn,
      system: "s",
      messages: [],
      maxRounds: 2,
      executeTool: () => Promise.resolve("x"),
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ToolLoopExhausted);
    if (!(err instanceof ToolLoopExhausted)) throw new Error("expected ToolLoopExhausted");
    expect(err.rounds).toBe(2);
    expect(err.pending).toHaveLength(1);
  });

  // If this fails: invalid loop bounds are silently accepted.
  it("rejects maxRounds below 1", async () => {
    await expect(
      runToolLoop({
        provider: new MockProvider(),
        system: "s",
        messages: [],
        maxRounds: 0,
        executeTool: () => Promise.resolve("x"),
      }),
    ).rejects.toBeInstanceOf(RangeError);
  });

  // If this fails: cancellation is swallowed and the loop keeps spending.
  it("propagates abort", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      runToolLoop({
        provider: new MockProvider(),
        system: "s",
        messages: [],
        signal: controller.signal,
        executeTool: () => Promise.resolve("x"),
      }),
    ).rejects.toThrow(/abort/i);
  });
});
