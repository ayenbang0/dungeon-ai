/**
 * Adapter that shells out to the `claude` CLI in non-interactive print mode.
 *
 * One job: run one pure text completion through the CLI (its own tools stay
 * disabled) and recover tool calls with the JSON-in-text protocol from
 * `textTools.ts`. Also serves `openai-via-claude-code`, which runs the same CLI
 * with env pointing at a user-configured OpenAI-compatible gateway (e.g. a
 * local LiteLLM or claude-code-router Anthropic endpoint): the gateway URL, auth
 * token, and model come from `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` /
 * `ANTHROPIC_MODEL`, passed explicitly in the child env — never inherited
 * secrets, and never echoed into logs or error messages.
 */
import { spawn } from "node:child_process";
import type {
  CompletionRequest,
  CompletionResult,
  GmProvider,
  ProviderId,
} from "./types.js";
import { redactSecrets } from "./types.js";
import { encodeToolsIntoSystem, extractTextToolCalls } from "./textTools.js";

/** Default CLI binary name (resolved via PATH; see `resolveCliLaunch` on Windows). */
export const CLAUDE_DEFAULT_CLI = "claude";
/** Default spawn timeout. */
export const CLAUDE_DEFAULT_TIMEOUT_MS = 60_000;

/**
 * Typed CLI failure. `detail` is scrubbed of the child env secrets at construction.
 * Pre: `secrets` lists every credential placed in the child env.
 * Post: `message` contains no secret. Throws: never (construction only).
 */
export class ClaudeCodeError extends Error {
  readonly code: "timeout" | "abort" | "exit" | "output" | "spawn";
  constructor(
    code: ClaudeCodeError["code"],
    detail: string,
    secrets: readonly (string | undefined)[] = [],
  ) {
    super(`claude-code ${code}: ${redactSecrets(detail, secrets).slice(0, 1000)}`);
    this.name = "ClaudeCodeError";
    this.code = code;
  }
}

/** Inputs to one child-process invocation. */
export interface SpawnOptions {
  readonly command: string;
  readonly args: readonly string[];
  readonly env: Record<string, string>;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

/** Captured outcome of one child-process invocation. */
export interface SpawnOutcome {
  readonly stdout: string;
  readonly stderr: string;
  readonly exitCode: number | null;
}

/**
 * Runs one child process to completion. Injectable so tests can stub the CLI.
 * Pre: `command` resolves; `timeoutMs` is positive. Post: resolves captured
 * output once the child exits. Throws: ClaudeCodeError on timeout/abort/launch failure.
 */
export type SpawnFn = (options: SpawnOptions) => Promise<SpawnOutcome>;

/**
 * Default SpawnFn over `node:child_process.spawn` with `shell: false`
 * (no shell string interpolation — argv is passed element-wise).
 */
export function defaultSpawnImpl(options: SpawnOptions): Promise<SpawnOutcome> {
  return new Promise<SpawnOutcome>((resolve, reject) => {
    const child = spawn(options.command, [...options.args], {
      env: options.env,
      shell: false,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new ClaudeCodeError("timeout", `timed out after ${options.timeoutMs}ms`));
    }, options.timeoutMs);
    timer.unref();
    const abort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      child.kill("SIGKILL");
      reject(new ClaudeCodeError("abort", "aborted"));
    };
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) {
      abort();
      return;
    }
    child.stdout?.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr?.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new ClaudeCodeError("spawn", `failed to launch: ${err.message}`));
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
      resolve({ stdout, stderr, exitCode: code });
    });
  });
}

/** How to launch the CLI: binary plus any platform prefix args (never a shell string). */
export interface CliLaunch {
  readonly command: string;
  readonly prefixArgs: readonly string[];
}

/**
 * Resolves the CLI launch. On Windows a bare `claude` name is a `.cmd` shim,
 * which `spawn` cannot run with `shell: false`, so it is launched as
 * `cmd /c claude <argv...>` with argv passed element-wise (no string
 * interpolation). Explicit paths and `claude.exe` run directly.
 * Pre: none. Post: launch whose argv form preserves every argument exactly.
 * Throws: never.
 */
export function resolveCliLaunch(cli: string): CliLaunch {
  const bare = !cli.includes("/") && !cli.includes("\\");
  const hasExecutableExt = /\.(cmd|exe|bat)$/i.test(cli);
  if (process.platform === "win32" && bare && !hasExecutableExt) {
    const comSpec = process.env["ComSpec"] ?? "C:\\Windows\\System32\\cmd.exe";
    return { command: comSpec, prefixArgs: ["/c", cli] };
  }
  return { command: cli, prefixArgs: [] };
}

/** Options for the CLI provider. */
export interface ClaudeCodeOptions {
  /** Provider id (default "claude-code"). */
  readonly id?: ProviderId;
  readonly label?: string;
  /** CLI binary (default "claude"). */
  readonly cli?: string;
  /** Model flag value (omitted when undefined). */
  readonly model?: string;
  /** Spawn timeout ms (default 60000). Pre: positive int when set. */
  readonly timeoutMs?: number;
  /** Extra env for the child (e.g. gateway ANTHROPIC_* vars). Values are secret. */
  readonly extraEnv?: Record<string, string>;
  /** Injected spawn (tests stub this). */
  readonly spawnImpl?: SpawnFn;
}

/**
 * `claude` CLI provider: pure text completion, own tools disabled.
 * Pre: options valid (`timeoutMs` positive when set). Post: `complete` runs the
 * CLI once per call with `--append-system-prompt` + `--output-format json` and
 * returns text plus any `<tool_call>` blocks. Throws: Error on bad options;
 * ClaudeCodeError on timeout/abort/exit/output failures (scrubbed);
 * TextToolCallError on malformed embedded tool calls.
 */
export class ClaudeCodeProvider implements GmProvider {
  readonly id: ProviderId;
  readonly label: string;
  private readonly cli: string;
  private readonly model: string | undefined;
  private readonly timeoutMs: number;
  private readonly extraEnv: Record<string, string>;
  private readonly spawnImpl: SpawnFn;

  constructor(options: ClaudeCodeOptions = {}) {
    if (options.timeoutMs !== undefined && (!Number.isInteger(options.timeoutMs) || options.timeoutMs <= 0)) {
      throw new Error("claude-code provider needs a positive integer timeoutMs");
    }
    this.id = options.id ?? "claude-code";
    this.label = options.label ?? "Claude Code CLI";
    this.cli = options.cli ?? CLAUDE_DEFAULT_CLI;
    this.model = options.model;
    this.timeoutMs = options.timeoutMs ?? CLAUDE_DEFAULT_TIMEOUT_MS;
    this.extraEnv = { ...(options.extraEnv ?? {}) };
    this.spawnImpl = options.spawnImpl ?? defaultSpawnImpl;
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    request.signal?.throwIfAborted();
    const lines: string[] = [];
    for (const m of request.messages) {
      if (m.role === "user") lines.push(`User: ${m.content}`);
      else if (m.role === "tool") {
        lines.push(`Tool result${m.toolCallId ? ` (${m.toolCallId})` : ""}: ${m.content}`);
      } else {
        lines.push(`Assistant: ${m.content}`);
      }
    }
    const suffix = request.tools && request.tools.length > 0 ? encodeToolsIntoSystem(request.tools) : "";
    const system = suffix === "" ? request.system : `${request.system}\n\n${suffix}`;
    const launch = resolveCliLaunch(this.cli);
    const args: string[] = [
      ...launch.prefixArgs,
      "-p",
      lines.join("\n\n"),
      "--output-format",
      "json",
      "--tools",
      "",
      "--append-system-prompt",
      system,
    ];
    if (this.model) args.push("--model", this.model);
    const env: Record<string, string> = {};
    for (const [key, value] of Object.entries(process.env)) {
      if (value !== undefined) env[key] = value;
    }
    for (const [key, value] of Object.entries(this.extraEnv)) env[key] = value;
    const secrets = Object.values(this.extraEnv);
    const outcome = await this.spawnImpl({
      command: launch.command,
      args,
      env,
      timeoutMs: this.timeoutMs,
      signal: request.signal,
    });
    if (outcome.exitCode !== 0) {
      throw new ClaudeCodeError(
        "exit",
        `exited with code ${String(outcome.exitCode)}: ${outcome.stderr.trim()}`,
        secrets,
      );
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(outcome.stdout);
    } catch {
      throw new ClaudeCodeError(
        "output",
        `expected JSON on stdout, got: ${outcome.stdout.slice(0, 200)}`,
        secrets,
      );
    }
    let text: string;
    if (typeof parsed === "string") {
      text = parsed;
    } else if (typeof parsed === "object" && parsed !== null && "result" in parsed && typeof parsed.result === "string") {
      text = parsed.result;
    } else {
      throw new ClaudeCodeError("output", "JSON stdout lacks a string result field", secrets);
    }
    const extracted = extractTextToolCalls(text);
    return {
      text: extracted.text,
      toolCalls: extracted.toolCalls,
      stopReason: extracted.toolCalls.length > 0 ? "tool_calls" : "stop",
    };
  }
}

/**
 * Builds the `openai-via-claude-code` provider: same CLI, but pointed at a
 * user-configured OpenAI-compatible gateway exposing an Anthropic endpoint
 * (e.g. local LiteLLM or claude-code-router). `baseUrl` is the gateway's
 * Anthropic base URL, `apiKey` its credential, `model` the gateway model name.
 * Pre: `baseUrl`/`apiKey`/`model` non-empty. Post: CLI provider with id
 * "openai-via-claude-code" and gateway env set explicitly on the child.
 * Throws: Error on empty baseUrl/apiKey/model.
 */
export function createOpenAiViaClaudeCode(options: {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly cli?: string;
  readonly timeoutMs?: number;
  readonly spawnImpl?: SpawnFn;
}): ClaudeCodeProvider {
  if (!options.baseUrl) throw new Error("openai-via-claude-code needs a gateway baseUrl");
  if (!options.apiKey) throw new Error("openai-via-claude-code needs a gateway apiKey");
  if (!options.model) throw new Error("openai-via-claude-code needs a gateway model");
  return new ClaudeCodeProvider({
    id: "openai-via-claude-code",
    label: "OpenAI-compatible gateway via Claude Code",
    cli: options.cli,
    model: options.model,
    timeoutMs: options.timeoutMs,
    spawnImpl: options.spawnImpl,
    extraEnv: {
      ANTHROPIC_BASE_URL: options.baseUrl,
      ANTHROPIC_AUTH_TOKEN: options.apiKey,
      ANTHROPIC_MODEL: options.model,
    },
  });
}
