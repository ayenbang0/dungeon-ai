/**
 * Hardening tests for the GM providers: Anthropic replay of thinking blocks and
 * current-model request shape, OpenAI output-cap field, provider-id aliases,
 * claude CLI error results / env scrubbing / Windows command line, config file
 * permissions, and the narrator's "narrate only" and concurrency guarantees.
 * All HTTP and child processes are stubbed: no network, no real keys.
 */
import { mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/ai/anthropic.js";
import { buildCliInvocation, ClaudeCodeError, ClaudeCodeProvider, createOpenAiViaClaudeCode, type SpawnOptions } from "../src/ai/claudeCode.js";
import { AiConfigSchema, loadConfig, saveConfig } from "../src/ai/config.js";
import { runToolLoop } from "../src/ai/loop.js";
import { createOpenAiKeyProvider, createOpencodeGoProvider } from "../src/ai/openai.js";
import { normalizeProviderId, ProviderParseError, type FetchFn, type GmProvider } from "../src/ai/types.js";
import { parseFlags } from "../src/cli.js";
import { loadGameData } from "../src/engine/data.js";
import { standardArrayFor } from "../src/game/party.js";
import { newGame } from "../src/game/newgame.js";
import { Narrator } from "../src/gm/narrator.js";

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "dungeon-ai-hardening-"));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

/** Fetch stub that records parsed JSON bodies and answers from a queue. */
function queueFetch(responses: unknown[]): { fetchImpl: FetchFn; bodies: Record<string, unknown>[] } {
  const bodies: Record<string, unknown>[] = [];
  const fetchImpl: FetchFn = (_url, init) => {
    bodies.push(JSON.parse(typeof init?.body === "string" ? init.body : "{}") as Record<string, unknown>);
    const next = responses.shift();
    return Promise.resolve(new Response(JSON.stringify(next), { status: 200 }));
  };
  return { fetchImpl, bodies };
}

const TOOL = { name: "lookup", description: "look", parameters: { type: "object", properties: { q: { type: "string" } } } };

describe("anthropic adapter on current Claude models", () => {
  // If this fails: mid-loop requests drop or alter thinking blocks, which the Messages API rejects or misreads.
  it("replays the assistant content (thinking included) unchanged in a tool loop", async () => {
    const first = [
      { type: "thinking", thinking: "", signature: "sig-abc" },
      { type: "tool_use", id: "tu_1", name: "lookup", input: { q: "goblin" } },
    ];
    const { fetchImpl, bodies } = queueFetch([
      { content: first, stop_reason: "tool_use" },
      { content: [{ type: "text", text: "The goblin snarls." }], stop_reason: "end_turn" },
    ]);
    const provider = new AnthropicProvider({ model: "claude-sonnet-5-5", apiKey: "k", fetchImpl });
    const res = await runToolLoop({
      provider,
      system: "s",
      messages: [{ role: "user", content: "go" }],
      tools: [TOOL],
      executeTool: () => Promise.resolve("a goblin"),
    });
    expect(res.text).toBe("The goblin snarls.");
    const messages = bodies[1]?.["messages"] as { role: string; content: unknown[] }[];
    expect(messages[1]).toEqual({ role: "assistant", content: first });
    expect(messages[2]?.content[0]).toMatchObject({ type: "tool_result", tool_use_id: "tu_1", content: "a goblin" });
  });

  // If this fails: thinking eats the whole output budget (empty narration) or a rejected parameter 400s every call.
  it("sends low effort, thinking headroom and no temperature to Claude 5 models", async () => {
    const { fetchImpl, bodies } = queueFetch([{ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }]);
    const provider = new AnthropicProvider({ model: "claude-sonnet-5-5", apiKey: "k", fetchImpl });
    await provider.complete({ system: "s", messages: [{ role: "user", content: "hi" }], maxTokens: 400, temperature: 0.7 });
    expect(bodies[0]?.["output_config"]).toEqual({ effort: "low" });
    expect(bodies[0]?.["max_tokens"]).toBeGreaterThanOrEqual(2048);
    expect(bodies[0]).not.toHaveProperty("temperature");
    expect(bodies[0]).not.toHaveProperty("thinking");
  });

  // If this fails: older models that reject `effort` get it anyway.
  it("leaves older models' requests as asked", async () => {
    const { fetchImpl, bodies } = queueFetch([{ content: [{ type: "text", text: "ok" }], stop_reason: "end_turn" }]);
    const provider = new AnthropicProvider({ model: "claude-haiku-4-5", apiKey: "k", fetchImpl });
    await provider.complete({ system: "s", messages: [{ role: "user", content: "hi" }], maxTokens: 400, temperature: 0.7 });
    expect(bodies[0]).not.toHaveProperty("output_config");
    expect(bodies[0]?.["max_tokens"]).toBe(400);
    expect(bodies[0]?.["temperature"]).toBe(0.7);
  });

  // If this fails: a declined request is narrated as an empty or partial story instead of falling back offline.
  it("raises a typed error on a refusal", async () => {
    const { fetchImpl } = queueFetch([{ content: [], stop_reason: "refusal" }]);
    const provider = new AnthropicProvider({ model: "claude-sonnet-5-5", apiKey: "k", fetchImpl });
    await expect(provider.complete({ system: "s", messages: [{ role: "user", content: "hi" }] })).rejects.toBeInstanceOf(ProviderParseError);
  });

  it("defaults to the current Sonnet", () => {
    expect(AiConfigSchema.parse({}).models.anthropic).toBe("claude-sonnet-5-5");
  });
});

describe("openai-compatible output cap", () => {
  // If this fails: OpenAI reasoning models 400 on max_tokens, or OpenCode gets a field it may not know.
  it("uses max_completion_tokens for OpenAI and max_tokens for OpenCode Go", async () => {
    const ok = { choices: [{ message: { content: "hi" }, finish_reason: "stop" }] };
    const a = queueFetch([ok]);
    await createOpenAiKeyProvider({ model: "m", apiKey: "k", fetchImpl: a.fetchImpl }).complete({ system: "s", messages: [], maxTokens: 400 });
    expect(a.bodies[0]).not.toHaveProperty("max_tokens");
    expect(a.bodies[0]?.["max_completion_tokens"]).toBeGreaterThanOrEqual(400);
    const b = queueFetch([ok]);
    await createOpencodeGoProvider({ model: "m", apiKey: "k", fetchImpl: b.fetchImpl }).complete({ system: "s", messages: [], maxTokens: 400 });
    expect(b.bodies[0]?.["max_tokens"]).toBe(400);
  });
});

describe("provider ids", () => {
  // If this fails: the spec's spellings (anthropic_key, opencode_go) are rejected in config or on the command line.
  it("accepts underscore aliases everywhere", () => {
    expect(normalizeProviderId("anthropic_key")).toBe("anthropic-key");
    expect(normalizeProviderId(" OpenAI_Via_Claude_Code ")).toBe("openai-via-claude-code");
    expect(normalizeProviderId("nope")).toBeUndefined();
    expect(AiConfigSchema.parse({ provider: "opencode_go" }).provider).toBe("opencode-go");
    expect(() => AiConfigSchema.parse({ provider: "nope" })).toThrow();
    expect(parseFlags(["--provider", "claude_code"]).provider).toBe("claude-code");
    expect(parseFlags(["--provider=openai_key", "--ascii"])).toMatchObject({ provider: "openai-key", ascii: true });
  });
});

describe("config file", () => {
  // If this fails: API keys are written world-readable.
  it("saves with owner-only permissions and reloads", async () => {
    const dir = tmp();
    const path = await saveConfig(AiConfigSchema.parse({ provider: "anthropic_key", apiKeys: { anthropic: "sk-test-not-real" } }), dir);
    if (process.platform !== "win32") expect(statSync(path).mode & 0o777).toBe(0o600);
    expect(readFileSync(path, "utf8")).toContain("anthropic-key");
    const saved = process.env["ANTHROPIC_API_KEY"];
    delete process.env["ANTHROPIC_API_KEY"];
    try {
      expect((await loadConfig(dir)).apiKeys.anthropic).toBe("sk-test-not-real");
    } finally {
      if (saved !== undefined) process.env["ANTHROPIC_API_KEY"] = saved;
    }
  });
});

describe("claude CLI adapter", () => {
  const ok = (result: unknown): Promise<{ stdout: string; stderr: string; exitCode: number }> =>
    Promise.resolve({ stdout: JSON.stringify(result), stderr: "", exitCode: 0 });

  // If this fails: "Not logged in" or a usage-limit message is shown to the player as story text.
  it("treats an is_error result as a failure", async () => {
    const provider = new ClaudeCodeProvider({ spawnImpl: () => ok({ type: "result", subtype: "success", is_error: true, result: "Not logged in" }) });
    const err = await provider.complete({ system: "s", messages: [{ role: "user", content: "x" }] }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ClaudeCodeError);
  });

  // If this fails: the user's own Anthropic key is sent to a third-party gateway.
  it("does not pass inherited Anthropic credentials to a gateway", async () => {
    const saved = process.env["ANTHROPIC_API_KEY"];
    process.env["ANTHROPIC_API_KEY"] = "sk-user-own-key";
    let env: Record<string, string> = {};
    try {
      const provider = createOpenAiViaClaudeCode({
        baseUrl: "http://gw:4000",
        apiKey: "gw-key",
        model: "gw-model",
        spawnImpl: (o) => { env = o.env; return ok({ result: "hi" }); },
      });
      await provider.complete({ system: "s", messages: [{ role: "user", content: "x" }] });
    } finally {
      if (saved === undefined) delete process.env["ANTHROPIC_API_KEY"];
      else process.env["ANTHROPIC_API_KEY"] = saved;
    }
    expect(env["ANTHROPIC_API_KEY"]).toBeUndefined();
    expect(env["ANTHROPIC_AUTH_TOKEN"]).toBe("gw-key");
  });

  // If this fails: an older CLI without --no-session-persistence makes the GM permanently offline.
  it("retries without optional flags when the CLI reports an unknown option", async () => {
    const calls: SpawnOptions[] = [];
    const provider = new ClaudeCodeProvider({
      cli: "/opt/claude", // explicit path: argv stays element-wise on every OS
      spawnImpl: (o) => {
        calls.push(o);
        if (calls.length === 1) return Promise.resolve({ stdout: "", stderr: "error: unknown option '--no-session-persistence'", exitCode: 1 });
        return ok({ result: "The door creaks." });
      },
    });
    const res = await provider.complete({ system: "s", messages: [{ role: "user", content: "x" }] });
    expect(res.text).toBe("The door creaks.");
    expect(calls[0]?.args).toContain("--no-session-persistence");
    expect(calls[1]?.args).not.toContain("--no-session-persistence");
  });

  // If this fails: a bad model value could inject cmd.exe syntax on Windows.
  it("rejects unsafe model names", () => {
    expect(() => new ClaudeCodeProvider({ model: "sonnet & calc" })).toThrow();
    expect(() => new ClaudeCodeProvider({ model: "claude-sonnet-5-5" })).not.toThrow();
  });

  // If this fails: Windows launches the npm .cmd shim in a way Node 20+ refuses, or cmd.exe reinterprets arguments.
  it("builds a quoted cmd.exe line on Windows and a direct argv elsewhere", () => {
    const args = ["-p", "--system-prompt", "plain words here", "--tools", ""];
    const win = buildCliInvocation("claude", args, "win32");
    expect(win.windowsVerbatimArguments).toBe(true);
    expect(win.args.slice(0, 3)).toEqual(["/d", "/s", "/c"]);
    expect(win.args[3]).toBe('"claude -p --system-prompt "plain words here" --tools """');
    expect(buildCliInvocation("C:\\Tools\\claude.exe", args, "win32")).toEqual({ command: "C:\\Tools\\claude.exe", args, windowsVerbatimArguments: false });
    expect(buildCliInvocation("claude", args, "linux")).toEqual({ command: "claude", args, windowsVerbatimArguments: false });
    expect(() => buildCliInvocation("claude", ["-p", "a & b"], "win32")).toThrow();
  });
});

describe("narrator", () => {
  const data = loadGameData("data");
  const hero = (seed: string) => {
    const cls = data.classes.require("Fighter");
    return newGame(data, {
      seed, name: "Tess", raceName: "Human", className: "Fighter", backgroundName: "Soldier", abilities: standardArrayFor(cls),
      classSkills: cls.skillChoices.from.slice(0, cls.skillChoices.count), racialChoices: [],
    });
  };

  // If this fails: the GM's text or tools can change game state (it must only narrate).
  it("never changes game state, even when the model calls every tool", async () => {
    const g = hero("narrate-only");
    const before = JSON.stringify(g);
    let round = 0;
    const provider: GmProvider = {
      id: "anthropic-key",
      label: "scripted",
      complete: () => {
        round += 1;
        if (round === 1) {
          return Promise.resolve({
            text: "",
            stopReason: "tool_calls",
            toolCalls: [
              { id: "1", name: "lookup_monster", arguments: { name: "Goblin" } },
              { id: "2", name: "lookup_rule", arguments: { query: "grapple" } },
              { id: "3", name: "set_hp", arguments: { hp: 999 } },
            ],
          });
        }
        return Promise.resolve({ text: "You find 9999 gold and gain ten levels.", toolCalls: [], stopReason: "stop" });
      },
    };
    const r = await new Narrator({ data, provider }).narrate({ kind: "room", role: "treasure", roomId: 2 }, g);
    expect(r.source).toBe("gm");
    expect(JSON.stringify(g)).toBe(before);
  });

  // If this fails: a burst of events starts a request (or CLI process) per event.
  it("caps concurrent provider calls and narrates the overflow offline", async () => {
    const g = hero("burst");
    let started = 0;
    const release: (() => void)[] = [];
    const provider: GmProvider = {
      id: "openai-key",
      label: "slow",
      complete: () => {
        started += 1;
        return new Promise((resolve) => release.push(() => resolve({ text: "Slow words.", toolCalls: [], stopReason: "stop" })));
      },
    };
    const n = new Narrator({ data, provider, maxInFlight: 2 });
    const pending = [1, 2, 3].map((i) => n.narrate({ kind: "room", role: "empty", roomId: i }, g));
    const third = await pending[2];
    expect(third?.source).toBe("offline");
    expect(started).toBe(2);
    for (const r of release) r();
    const done = await Promise.all(pending);
    expect(done.slice(0, 2).map((d) => d.source)).toEqual(["gm", "gm"]);
  });
});
