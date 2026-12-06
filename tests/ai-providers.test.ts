/**
 * Provider adapter tests: OpenAI/Anthropic payload shapes, response parsing,
 * secret redaction, mock scripting, text protocol, and the claude CLI adapter.
 * All HTTP is stubbed via injected fetch — no network, no global mocking.
 */
import { describe, expect, it } from "vitest";
import { AnthropicProvider } from "../src/ai/anthropic.js";
import {
  ClaudeCodeError,
  ClaudeCodeProvider,
  createOpenAiViaClaudeCode,
  resolveCliLaunch,
} from "../src/ai/claudeCode.js";
import { MockProvider } from "../src/ai/mock.js";
import { createOpenAiKeyProvider, createOpencodeGoProvider } from "../src/ai/openai.js";
import {
  encodeToolsIntoSystem,
  extractTextToolCalls,
  TextToolCallError,
} from "../src/ai/textTools.js";
import { ProviderHttpError, ProviderParseError, type FetchFn } from "../src/ai/types.js";

/**
 * Builds an injectable fetch from a handler (tests only; production narrows inline).
 * Pre: handler returns a real Response. Post: FetchFn capturing url/headers/body.
 * Throws: never (construction only).
 */
function stubFetch(
  handler: (url: string, init: { headers: Record<string, string>; body: string }) => Response,
): FetchFn {
  const impl: FetchFn = (url, init) => {
    const headers: Record<string, string> = {};
    const raw = init?.headers;
    if (raw instanceof Headers) {
      raw.forEach((value, key) => {
        headers[key] = value;
      });
    } else if (Array.isArray(raw)) {
      for (const [key, value] of raw) headers[key] = value;
    } else if (typeof raw === "object" && raw !== null) {
      for (const [key, value] of Object.entries(raw)) headers[key] = String(value);
    }
    const body = typeof init?.body === "string" ? init.body : "";
    return Promise.resolve(handler(String(url), { headers, body }));
  };
  return impl;
}

/**
 * Reads a field off parsed-JSON fixtures (tests only).
 * Pre: `value` should be an object containing `key`. Post: the field value.
 * Throws: Error when the field is absent (fixture bug, not silent undefined).
 */
function field(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) {
    throw new Error(`test fixture is not an object, cannot read "${key}"`);
  }
  for (const [k, v] of Object.entries(value)) {
    if (k === key) return v;
  }
  throw new Error(`test fixture lacks field "${key}"`);
}

/** JSON 200 stub response. */
function jsonOk(payload: unknown): Response {
  return new Response(JSON.stringify(payload), { status: 200 });
}

const TOOLS = [
  {
    name: "lookup",
    description: "look things up",
    parameters: { type: "object", properties: { q: { type: "string" } } },
  },
];

describe("openai adapter", () => {
  // If this fails: the chat/completions payload is malformed and OpenAI rejects it.
  it("sends system messages and mapped function tools", async () => {
    let captured = { url: "", headers: {} as Record<string, string>, body: "" };
    const fetchImpl = stubFetch((url, init) => {
      captured = { url, headers: init.headers, body: init.body };
      return jsonOk({ choices: [{ message: { content: "hi", tool_calls: [] }, finish_reason: "stop" }] });
    });
    const provider = createOpenAiKeyProvider({ model: "gpt-test", apiKey: "test-key-123", fetchImpl });
    expect(provider.id).toBe("openai-key");
    const result = await provider.complete({
      system: "sys",
      messages: [{ role: "user", content: "hello" }],
      tools: TOOLS,
    });
    expect(result).toEqual({ text: "hi", toolCalls: [], stopReason: "stop" });
    expect(captured.url).toBe("https://api.openai.com/v1/chat/completions");
    expect(captured.headers["authorization"]).toBe("Bearer test-key-123");
    const body = JSON.parse(captured.body) as unknown;
    expect(field(body, "model")).toBe("gpt-test");
    const messages = field(body, "messages");
    if (!Array.isArray(messages) || messages.length !== 2) throw new Error("expected system+user messages");
    expect(field(messages[0], "role")).toBe("system");
    expect(field(messages[1], "role")).toBe("user");
    const tools = field(body, "tools");
    if (!Array.isArray(tools) || tools.length !== 1) throw new Error("expected one mapped tool");
    expect(field(tools[0], "type")).toBe("function");
    expect(field(field(tools[0], "function"), "name")).toBe("lookup");
    expect(field(body, "tool_choice")).toBe("auto");
  });

  // If this fails: native tool_calls responses are misparsed and GM tools never run.
  it("parses tool_calls into ToolCalls", async () => {
    const fetchImpl = stubFetch(() =>
      jsonOk({
        choices: [
          {
            message: {
              content: "working",
              tool_calls: [
                { id: "c1", type: "function", function: { name: "lookup", arguments: '{"q":"x"}' } },
              ],
            },
            finish_reason: "tool_calls",
          },
        ],
      }),
    );
    const provider = createOpenAiKeyProvider({ model: "gpt-test", apiKey: "k", fetchImpl });
    const result = await provider.complete({ system: "s", messages: [{ role: "user", content: "go" }] });
    expect(result.text).toBe("working");
    expect(result.stopReason).toBe("tool_calls");
    expect(result.toolCalls).toEqual([{ id: "c1", name: "lookup", arguments: { q: "x" } }]);
  });

  // If this fails: API keys leak into thrown error messages and logs.
  it("redacts the key from HTTP errors", async () => {
    const key = "sk-secret-xyz";
    const fetchImpl = stubFetch((_url, init) =>
      new Response(`{"error":"bad key ${init.headers["authorization"] ?? ""}"}`, { status: 401 }),
    );
    const provider = createOpenAiKeyProvider({ model: "gpt-test", apiKey: key, fetchImpl });
    const err = await provider.complete({ system: "s", messages: [] }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ProviderHttpError);
    if (!(err instanceof ProviderHttpError)) throw new Error("expected ProviderHttpError");
    expect(err.status).toBe(401);
    expect(err.message).not.toContain(key);
    expect(err.body).not.toContain(key);
  });

  // If this fails: corrupt tool arguments are silently accepted as calls.
  it("rejects non-JSON tool arguments with a typed error", async () => {
    const fetchImpl = stubFetch(() =>
      jsonOk({
        choices: [
          {
            message: {
              content: "",
              tool_calls: [{ id: "c1", function: { name: "lookup", arguments: "nope{" } }],
            },
            finish_reason: "tool_calls",
          },
        ],
      }),
    );
    const provider = createOpenAiKeyProvider({ model: "gpt-test", apiKey: "k", fetchImpl });
    await expect(provider.complete({ system: "s", messages: [] })).rejects.toBeInstanceOf(ProviderParseError);
  });

  // If this fails: opencode-go points at the wrong base URL.
  it("opencode-go uses its own id and default base URL", async () => {
    let capturedUrl = "";
    const fetchImpl = stubFetch((url) => {
      capturedUrl = url;
      return jsonOk({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    });
    const provider = createOpencodeGoProvider({ model: "m", apiKey: "k", fetchImpl });
    expect(provider.id).toBe("opencode-go");
    await provider.complete({ system: "s", messages: [] });
    expect(capturedUrl).toBe("https://opencode.ai/zen/go/v1/chat/completions");
  });

  // If this fails: OpenCode Go answers 400 MissingSessionID again, or the session id changes between turns and defeats routing.
  it("opencode-go sends one stable x-opencode-session across calls", async () => {
    const seen: string[] = [];
    const fetchImpl = stubFetch((_url, init) => {
      seen.push(init.headers["x-opencode-session"] ?? "");
      return jsonOk({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
    });
    const provider = createOpencodeGoProvider({ model: "m", apiKey: "k", fetchImpl });
    await provider.complete({ system: "s", messages: [] });
    await provider.complete({ system: "s", messages: [] });
    expect(seen[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(seen[1]).toBe(seen[0]);
  });
});

describe("anthropic adapter", () => {
  // If this fails: the /v1/messages payload is malformed and Anthropic rejects it.
  it("sends system, input_schema tools, and version headers", async () => {
    let captured = { url: "", headers: {} as Record<string, string>, body: "" };
    const fetchImpl = stubFetch((url, init) => {
      captured = { url, headers: init.headers, body: init.body };
      return jsonOk({ content: [{ type: "text", text: "hello" }], stop_reason: "end_turn" });
    });
    const provider = new AnthropicProvider({ model: "claude-test", apiKey: "ant-secret", fetchImpl });
    expect(provider.id).toBe("anthropic-key");
    const result = await provider.complete({
      system: "sys",
      messages: [{ role: "user", content: "hi" }],
      tools: TOOLS,
    });
    expect(result).toMatchObject({ text: "hello", toolCalls: [], stopReason: "stop" });
    expect(captured.url).toBe("https://api.anthropic.com/v1/messages");
    expect(captured.headers["x-api-key"]).toBe("ant-secret");
    expect(captured.headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(captured.body) as unknown;
    expect(field(body, "model")).toBe("claude-test");
    expect(field(body, "system")).toBe("sys");
    expect(typeof field(body, "max_tokens")).toBe("number");
    const tools = field(body, "tools");
    if (!Array.isArray(tools) || tools.length !== 1) throw new Error("expected one mapped tool");
    expect(field(tools[0], "name")).toBe("lookup");
    expect(field(tools[0], "input_schema")).toEqual(TOOLS[0]?.parameters);
  });

  // If this fails: multi-round tool conversations break against Anthropic.
  it("maps assistant tool_use and tool results back to blocks", async () => {
    let capturedBody = "";
    const fetchImpl = stubFetch((_url, init) => {
      capturedBody = init.body;
      return jsonOk({ content: [{ type: "text", text: "done" }], stop_reason: "end_turn" });
    });
    const provider = new AnthropicProvider({ apiKey: "k", fetchImpl });
    await provider.complete({
      system: "s",
      messages: [
        { role: "user", content: "go" },
        {
          role: "assistant",
          content: "on it",
          toolCalls: [{ id: "t1", name: "lookup", arguments: { q: "x" } }],
        },
        { role: "tool", content: "found", toolCallId: "t1" },
      ],
    });
    const messages = field(JSON.parse(capturedBody) as unknown, "messages");
    if (!Array.isArray(messages) || messages.length !== 3) throw new Error("expected 3 mapped messages");
    const asst = field(messages[1], "content");
    if (!Array.isArray(asst) || asst.length !== 2) throw new Error("expected text+tool_use blocks");
    expect(field(asst[1], "type")).toBe("tool_use");
    expect(field(asst[1], "id")).toBe("t1");
    const toolMsg = field(messages[2], "content");
    if (!Array.isArray(toolMsg) || toolMsg.length !== 1) throw new Error("expected one tool_result block");
    expect(field(toolMsg[0], "type")).toBe("tool_result");
    expect(field(toolMsg[0], "tool_use_id")).toBe("t1");
  });

  // If this fails: Anthropic tool_use responses never dispatch to GM tools.
  it("parses text and tool_use blocks", async () => {
    const fetchImpl = stubFetch(() =>
      jsonOk({
        content: [
          { type: "text", text: "calling" },
          { type: "tool_use", id: "u9", name: "lookup", input: { q: "y" } },
        ],
        stop_reason: "tool_use",
      }),
    );
    const provider = new AnthropicProvider({ apiKey: "k", fetchImpl });
    const result = await provider.complete({ system: "s", messages: [{ role: "user", content: "go" }] });
    expect(result.text).toBe("calling");
    expect(result.stopReason).toBe("tool_calls");
    expect(result.toolCalls).toEqual([{ id: "u9", name: "lookup", arguments: { q: "y" } }]);
  });

  // If this fails: API keys leak into thrown error messages and logs.
  it("redacts the key from HTTP errors", async () => {
    const key = "ant-secret-abc";
    const fetchImpl = stubFetch((_url, init) =>
      new Response(`bad ${init.headers["x-api-key"] ?? ""}`, { status: 429 }),
    );
    const provider = new AnthropicProvider({ apiKey: key, fetchImpl });
    const err = await provider.complete({ system: "s", messages: [] }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ProviderHttpError);
    if (!(err instanceof ProviderHttpError)) throw new Error("expected ProviderHttpError");
    expect(err.status).toBe(429);
    expect(err.message).not.toContain(key);
    expect(err.body).not.toContain(key);
  });
});

describe("mock provider", () => {
  // If this fails: engine tests get nondeterministic narration.
  it("serves the scripted queue then echoes the last user turn", async () => {
    const provider = new MockProvider([
      { text: "first", toolCalls: [], stopReason: "stop" },
      {
        text: "",
        toolCalls: [{ id: "m1", name: "roll", arguments: { sides: 20 } }],
        stopReason: "tool_calls",
      },
    ]);
    const req = { system: "s", messages: [{ role: "user" as const, content: "open the door" }] };
    expect((await provider.complete(req)).text).toBe("first");
    const second = await provider.complete(req);
    expect(second.toolCalls).toEqual([{ id: "m1", name: "roll", arguments: { sides: 20 } }]);
    const third = await provider.complete(req);
    expect(third.text).toContain("open the door");
    expect(provider.calls).toHaveLength(3);
  });
});

describe("text tool protocol", () => {
  // If this fails: CLI providers cannot describe tools to the model.
  it("encodes tools into a system suffix", () => {
    expect(encodeToolsIntoSystem([])).toBe("");
    const suffix = encodeToolsIntoSystem(TOOLS);
    expect(suffix).toContain("lookup");
    expect(suffix).toContain("<tool_call>");
  });

  // If this fails: CLI tool calls are lost or misattributed.
  it("extracts blocks in order with generated ids", () => {
    const out = extractTextToolCalls(
      'Thinking <tool_call>{"name": "a", "arguments": {"x": 1}}</tool_call> middle\n<tool_call>{"name": "b", "args": {}}</tool_call> end',
    );
    expect(out.text).toBe("Thinking  middle\n end");
    expect(out.toolCalls).toEqual([
      { id: "text-call-1", name: "a", arguments: { x: 1 } },
      { id: "text-call-2", name: "b", arguments: {} },
    ]);
  });

  // If this fails: corrupt model output is silently treated as "no tool calls".
  it("throws a typed error on malformed JSON", () => {
    expect(() => extractTextToolCalls('<tool_call>{"name": oops</tool_call>')).toThrow(TextToolCallError);
    expect(() => extractTextToolCalls('<tool_call>{"n": 1}</tool_call>')).toThrow(TextToolCallError);
    expect(() => extractTextToolCalls('<tool_call>{"name": "a", "arguments": [1]}</tool_call>')).toThrow(
      TextToolCallError,
    );
  });

  // If this fails: plain narration is mangled by the extractor.
  it("leaves text without blocks untouched", () => {
    expect(extractTextToolCalls("just narration")).toEqual({ text: "just narration", toolCalls: [] });
  });
});

describe("claudeCode adapter", () => {
  // If this fails: the CLI is invoked with shell interpolation, wrong flags, or live tools.
  it("shells out with argv, disabled tools, and parses text protocol", async () => {
    let seen = { command: "", args: [] as readonly string[], env: {} as Record<string, string>, input: "" };
    const provider = new ClaudeCodeProvider({
      cli: "/opt/claude", // explicit path: argv stays element-wise on every OS (a bare name goes through cmd.exe on Windows)
      model: "sonnet",
      spawnImpl: (options) => {
        seen = { command: options.command, args: options.args, env: options.env, input: options.input ?? "" };
        return Promise.resolve({
          stdout: JSON.stringify({ result: 'ok <tool_call>{"name": "lookup", "arguments": {"q": "x"}}</tool_call>' }),
          stderr: "",
          exitCode: 0,
        });
      },
    });
    expect(provider.id).toBe("claude-code");
    const result = await provider.complete({
      system: "be terse",
      messages: [{ role: "user", content: "go" }],
      tools: TOOLS,
    });
    expect(seen.args).toContain("-p");
    expect(seen.args).toContain("--output-format");
    expect(seen.args).toContain("json");
    const toolsFlag = seen.args.indexOf("--tools");
    expect(toolsFlag).toBeGreaterThanOrEqual(0);
    expect(seen.args[toolsFlag + 1]).toBe("");
    expect(seen.args).toContain("sonnet");
    // Game text travels on stdin, never on argv (cmd.exe would mangle it on Windows).
    expect(seen.args.some((a) => a.includes("be terse"))).toBe(false);
    expect(seen.input).toContain("be terse");
    expect(seen.input).toContain("lookup");
    expect(seen.input).toContain("User: go");
    expect(result.text).toBe("ok");
    expect(result.stopReason).toBe("tool_calls");
    expect(result.toolCalls).toEqual([{ id: "text-call-1", name: "lookup", arguments: { q: "x" } }]);
  });

  // If this fails: gateway secrets leak into CLI failure messages and logs.
  it("scrubs child env secrets from exit errors", async () => {
    const provider = createOpenAiViaClaudeCode({
      baseUrl: "http://localhost:4000",
      apiKey: "gw-secret-789",
      model: "gw-model",
      spawnImpl: () => Promise.resolve({ stdout: "", stderr: "denied for gw-secret-789", exitCode: 1 }),
    });
    expect(provider.id).toBe("openai-via-claude-code");
    const err = await provider.complete({ system: "s", messages: [] }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(ClaudeCodeError);
    if (!(err instanceof ClaudeCodeError)) throw new Error("expected ClaudeCodeError");
    expect(err.code).toBe("exit");
    expect(err.message).not.toContain("gw-secret-789");
  });

  // If this fails: the gateway adapter points the CLI at the wrong endpoint.
  it("gateway factory passes ANTHROPIC_* env explicitly", async () => {
    let env: Record<string, string> = {};
    const provider = createOpenAiViaClaudeCode({
      baseUrl: "http://gw:4000",
      apiKey: "k",
      model: "m",
      spawnImpl: (options) => {
        env = options.env;
        return Promise.resolve({ stdout: JSON.stringify({ result: "hi" }), stderr: "", exitCode: 0 });
      },
    });
    await provider.complete({ system: "s", messages: [] });
    expect(env["ANTHROPIC_BASE_URL"]).toBe("http://gw:4000");
    expect(env["ANTHROPIC_AUTH_TOKEN"]).toBe("k");
    expect(env["ANTHROPIC_MODEL"]).toBe("m");
  });

  // If this fails: Windows launches the CLI through a shell string.
  it("resolves a shell-free launch", () => {
    const launch = resolveCliLaunch("claude");
    expect(typeof launch.command).toBe("string");
    expect(Array.isArray(launch.prefixArgs)).toBe(true);
    const direct = resolveCliLaunch("/usr/bin/claude");
    expect(direct).toEqual({ command: "/usr/bin/claude", prefixArgs: [] });
  });
});
