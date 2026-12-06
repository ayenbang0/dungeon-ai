/**
 * Adapter that shells out to the `claude` CLI in non-interactive print mode.
 *
 * One job: run one pure text completion through the CLI (its own tools stay
 * disabled) and recover tool calls with the JSON-in-text protocol from
 * `textTools.ts`. The whole prompt (GM instructions, tool list, transcript)
 * goes to the CLI on stdin; argv holds only short fixed flags, so Windows
 * `cmd /c` never sees newlines, quotes or `<>&|` from game text and the
 * 8191-character cmd.exe line limit never applies. Uses the user's own
 * Claude Code login: the game itself needs no API key for this provider. Also serves `openai-via-claude-code`, which runs the same CLI
 * with env pointing at a user-configured OpenAI-compatible gateway (e.g. a
 * local LiteLLM or claude-code-router Anthropic endpoint): the gateway URL, auth
 * token, and model come from `ANTHROPIC_BASE_URL` / `ANTHROPIC_AUTH_TOKEN` /
 * `ANTHROPIC_MODEL`, passed explicitly in the child env — never inherited
 * secrets, and never echoed into logs or error messages.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { tmpdir } from "node:os";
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
  /** Text written to the child's stdin (then closed). Omitted: stdin is empty. */
  readonly input?: string;
  /** Working directory (default: the OS temp dir, so no project CLAUDE.md is picked up). */
  readonly cwd?: string;
  /** Windows: hand `args` to CreateProcess unquoted (set by buildCliInvocation for cmd.exe). */
  readonly windowsVerbatimArguments?: boolean;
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
 * Kills `child` and everything it started. On Windows `cmd /c` sits between us and
 * the CLI, so the whole tree is killed. Pre: `child` was spawned by this process.
 * Post: a kill was requested. Throws: never.
 */
export function killProcessTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid !== undefined) {
    try {
      spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore", windowsHide: true }).on("error", () => undefined);
      return;
    } catch {
      /* fall through to a plain kill */
    }
  }
  child.kill("SIGKILL");
}

/**
 * Default SpawnFn over `node:child_process.spawn` with `shell: false`
 * (no shell string interpolation — argv is passed element-wise).
 */
export function defaultSpawnImpl(options: SpawnOptions): Promise<SpawnOutcome> {
  return new Promise<SpawnOutcome>((resolve, reject) => {
    const child = spawn(options.command, [...options.args], {
      env: options.env,
      cwd: options.cwd ?? tmpdir(),
      shell: false,
      windowsHide: true,
      windowsVerbatimArguments: options.windowsVerbatimArguments ?? false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    // A child that exits before reading stdin raises EPIPE here; the exit code tells the story.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input ?? "");
    const killTree = (): void => killProcessTree(child);
    let stdout = "";
    let stderr = "";
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killTree();
      reject(new ClaudeCodeError("timeout", `timed out after ${options.timeoutMs}ms`));
    }, options.timeoutMs);
    timer.unref();
    const abort = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree();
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
 * True when the CLI must go through `cmd.exe` on this platform: a bare name
 * (npm installs a `claude.cmd` shim, which Node 20+ will not spawn directly)
 * or an explicit `.cmd`/`.bat` path. Pre: none. Throws: never.
 */
function needsCmd(cli: string, platform: NodeJS.Platform): boolean {
  if (platform !== "win32") return false;
  const bare = !cli.includes("/") && !cli.includes("\\");
  return (bare && !/\.exe$/i.test(cli)) || /\.(cmd|bat)$/i.test(cli);
}

/**
 * Resolves the CLI launch (kept for callers that only need the binary).
 * Pre: none. Post: `cmd /c <cli>` on Windows when needed, else the CLI itself.
 * Throws: never.
 */
export function resolveCliLaunch(cli: string): CliLaunch {
  if (needsCmd(cli, process.platform)) {
    const comSpec = process.env["ComSpec"] ?? "C:\\Windows\\System32\\cmd.exe";
    return { command: comSpec, prefixArgs: ["/c", cli] };
  }
  return { command: cli, prefixArgs: [] };
}

/** One ready-to-spawn invocation. */
export interface CliInvocation {
  readonly command: string;
  readonly args: readonly string[];
  /** Windows only: pass `args` to CreateProcess as written (cmd.exe line built here). */
  readonly windowsVerbatimArguments: boolean;
}

/** Characters cmd.exe would interpret even inside our quoting. */
const CMD_UNSAFE = /["%^&|<>!\r\n]/;

/**
 * Builds the spawn for `cli` + `cliArgs`. Off Windows (or for an `.exe`) the
 * argv is passed element-wise with no shell. Through cmd.exe the command line
 * is built here as `/d /s /c "<cli> <args>"`, quoting each token that holds
 * spaces or is empty, which is how Node itself runs `shell: true` commands.
 * Pre: none. Post: an invocation whose CLI receives exactly `cliArgs`.
 * Throws: Error when a token holds a character cmd.exe would interpret
 * (`" % ^ & | < > !` or a newline): such text must go on stdin instead.
 */
export function buildCliInvocation(
  cli: string,
  cliArgs: readonly string[],
  platform: NodeJS.Platform = process.platform,
): CliInvocation {
  if (!needsCmd(cli, platform)) return { command: cli, args: [...cliArgs], windowsVerbatimArguments: false };
  const tokens = [cli, ...cliArgs];
  for (const token of tokens) {
    if (CMD_UNSAFE.test(token)) {
      throw new Error("claude-code: a CLI argument holds a character cmd.exe would interpret; refusing to launch");
    }
  }
  const quote = (t: string): string => (t === "" || /\s/.test(t) ? `"${t}"` : t);
  const comSpec = process.env["ComSpec"] ?? "C:\\Windows\\System32\\cmd.exe";
  return {
    command: comSpec,
    args: ["/d", "/s", "/c", `"${tokens.map(quote).join(" ")}"`],
    windowsVerbatimArguments: true,
  };
}

/** Model names the CLI accepts: aliases (`sonnet`) and ids (`claude-sonnet-5-5`, `openai/gpt-x`). */
const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/@[\]-]*$/;

/**
 * Short fixed system prompt replacing Claude Code's coding-agent prompt. The
 * game's own instructions travel in the stdin prompt. Plain words only, safe
 * on any command line.
 */
const CLI_SYSTEM_PROMPT =
  "You are the narrator inside a text game. Follow the game instructions in the user message exactly. Reply with plain text only.";

/** Flags newer CLIs accept that older ones may not; dropped on an unknown-option failure. */
const OPTIONAL_FLAGS: readonly (readonly string[])[] = [["--no-session-persistence"]];

/** Inherited env vars that would send the user's own Anthropic credentials to a custom gateway. */
const GATEWAY_STRIPPED_ENV = ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "CLAUDE_CODE_OAUTH_TOKEN"] as const;

/** Options for the CLI provider. */
export interface ClaudeCodeOptions {
  /** Provider id (default "claude-code"). */
  readonly id?: ProviderId;
  readonly label?: string;
  /** CLI binary (default "claude"). */
  readonly cli?: string;
  /** Model flag value (omitted when undefined). Pre: matches MODEL_RE. */
  readonly model?: string;
  /** Spawn timeout ms (default 60000). Pre: positive int when set. */
  readonly timeoutMs?: number;
  /**
   * Extra env for the child (e.g. gateway ANTHROPIC_* vars). Values are secret.
   * When it sets ANTHROPIC_BASE_URL, inherited Anthropic credentials are
   * removed from the child env so they never reach that gateway.
   */
  readonly extraEnv?: Record<string, string>;
  /** Injected spawn (tests stub this). */
  readonly spawnImpl?: SpawnFn;
}

/**
 * Renders the request as one stdin prompt: GM instructions, tool protocol,
 * then the transcript. Pre: none. Post: non-empty text. Throws: never.
 */
export function renderCliPrompt(request: CompletionRequest): string {
  const lines: string[] = [];
  for (const m of request.messages) {
    if (m.role === "user") lines.push(`User: ${m.content}`);
    else if (m.role === "tool") lines.push(`Tool result${m.toolCallId ? ` (${m.toolCallId})` : ""}: ${m.content}`);
    else {
      const calls = (m.toolCalls ?? []).map((c) => `<tool_call>${JSON.stringify({ id: c.id, name: c.name, arguments: c.arguments })}</tool_call>`);
      lines.push(`Assistant: ${[m.content, ...calls].filter((x) => x !== "").join("\n")}`);
    }
  }
  const suffix = request.tools && request.tools.length > 0 ? encodeToolsIntoSystem(request.tools) : "";
  return [
    "<game_instructions>",
    request.system,
    suffix,
    "</game_instructions>",
    "",
    "<conversation>",
    lines.join("\n\n"),
    "</conversation>",
    "",
    "Write the next Assistant turn only (no \"Assistant:\" prefix).",
  ].filter((x, i) => i !== 2 || x !== "").join("\n");
}

/**
 * `claude` CLI provider: pure text completion, own tools disabled, prompt on stdin.
 * Pre: options valid (`timeoutMs` positive when set; `model` matches MODEL_RE).
 * Post: `complete` runs `claude -p --output-format json --tools "" ...` once
 * (retrying once without optional flags if the CLI reports an unknown option)
 * and returns text plus any `<tool_call>` blocks.
 * Throws: Error on bad options; ClaudeCodeError on timeout/abort/exit/output
 * failures or an error result (scrubbed); TextToolCallError on malformed
 * embedded tool calls.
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
    if (options.model !== undefined && options.model !== "" && !MODEL_RE.test(options.model)) {
      throw new Error("claude-code provider: the model name may only hold letters, digits and . _ : / @ [ ] -");
    }
    this.id = options.id ?? "claude-code";
    this.label = options.label ?? "Claude Code CLI";
    this.cli = options.cli ?? CLAUDE_DEFAULT_CLI;
    this.model = options.model === "" ? undefined : options.model;
    this.timeoutMs = options.timeoutMs ?? CLAUDE_DEFAULT_TIMEOUT_MS;
    this.extraEnv = { ...(options.extraEnv ?? {}) };
    this.spawnImpl = options.spawnImpl ?? defaultSpawnImpl;
  }

  /** The child env: inherited env plus extraEnv; gateway mode drops inherited credentials. */
  private childEnv(): Record<string, string> {
    const env: Record<string, string> = {};
    const gateway = "ANTHROPIC_BASE_URL" in this.extraEnv;
    const stripped = new Set<string>(gateway ? GATEWAY_STRIPPED_ENV : []);
    for (const [key, value] of Object.entries(process.env)) {
      if (value === undefined) continue;
      if (stripped.has(key.toUpperCase())) continue;
      env[key] = value;
    }
    for (const [key, value] of Object.entries(this.extraEnv)) env[key] = value;
    return env;
  }

  private cliArgs(withOptional: boolean): string[] {
    const args = ["-p", "--output-format", "json", "--system-prompt", CLI_SYSTEM_PROMPT];
    if (withOptional) for (const flag of OPTIONAL_FLAGS) args.push(...flag);
    if (this.model) args.push("--model", this.model);
    // Variadic flag: keep it last so it cannot swallow a following value.
    args.push("--tools", "");
    return args;
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    request.signal?.throwIfAborted();
    const input = renderCliPrompt(request);
    const env = this.childEnv();
    const secrets = Object.values(this.extraEnv);
    const run = async (withOptional: boolean): Promise<SpawnOutcome> => {
      const inv = buildCliInvocation(this.cli, this.cliArgs(withOptional));
      return this.spawnImpl({
        command: inv.command,
        args: inv.args,
        env,
        timeoutMs: this.timeoutMs,
        signal: request.signal,
        input,
        ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
      });
    };
    let outcome = await run(true);
    if (outcome.exitCode !== 0 && /unknown option|unrecognized option/i.test(outcome.stderr)) {
      outcome = await run(false);
    }
    if (outcome.exitCode !== 0) {
      throw new ClaudeCodeError(
        "exit",
        `exited with code ${String(outcome.exitCode)}: ${outcome.stderr.trim() || outcome.stdout.trim().slice(0, 300)}`,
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
      // An error result (not logged in, usage limit, ...) must not be narrated as story text.
      const isError = "is_error" in parsed && parsed.is_error === true;
      const subtype = "subtype" in parsed ? parsed.subtype : undefined;
      if (isError || (typeof subtype === "string" && subtype !== "success")) {
        throw new ClaudeCodeError("output", `the CLI reported an error: ${parsed.result.slice(0, 300)}`, secrets);
      }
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
