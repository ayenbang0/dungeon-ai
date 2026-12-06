/**
 * Sign-in to the user's Claude account through the `claude` CLI.
 *
 * One job: let the game ask the CLI whether it is signed in, drive `claude auth
 * login` (browser OAuth, with a paste-the-code fallback) and `claude auth logout`.
 * The game never sees or stores a credential: the CLI keeps the login in its own
 * config directory, and the `claude-code` provider simply runs under it. So a
 * Claude subscription (not an API key) pays for the game master.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import {
  buildCliInvocation,
  CLAUDE_DEFAULT_CLI,
  ClaudeCodeError,
  defaultSpawnImpl,
  killProcessTree,
  type SpawnFn,
} from "./claudeCode.js";

/** Where a user without the CLI can get it. */
export const CLAUDE_INSTALL_HINT = "Install it with: npm install -g @anthropic-ai/claude-code";

/** What the CLI says about the current login. */
export type ClaudeAuthStatus =
  | { readonly state: "logged-in"; readonly method: string; readonly email?: string; readonly plan?: string }
  | { readonly state: "logged-out" }
  /** The CLI is missing or answered nonsense; `detail` is user-readable. */
  | { readonly state: "unavailable"; readonly detail: string };

const STATUS_TIMEOUT_MS = 20_000;
const LOGIN_TIMEOUT_MS = 5 * 60_000;

/** Options shared by every CLI call here. */
export interface ClaudeAuthOptions {
  /** CLI binary (default "claude"). */
  readonly cli?: string;
  /** Injected one-shot spawn (tests stub this). */
  readonly spawnImpl?: SpawnFn;
  readonly signal?: AbortSignal;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" && v !== "" ? v : undefined;
}

/**
 * Parses the stdout of `claude auth status --json`.
 * Pre: none. Post: logged-in/logged-out when the JSON has a boolean `loggedIn`,
 * otherwise "unavailable". Throws: never.
 */
export function parseAuthStatus(stdout: string): ClaudeAuthStatus {
  const start = stdout.indexOf("{");
  const end = stdout.lastIndexOf("}");
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout.slice(start, end + 1));
  } catch {
    return { state: "unavailable", detail: `unreadable answer from the CLI: ${stdout.trim().slice(0, 120)}` };
  }
  if (typeof parsed !== "object" || parsed === null || !("loggedIn" in parsed) || typeof parsed.loggedIn !== "boolean") {
    return { state: "unavailable", detail: "the CLI's status answer has no loggedIn field (is the CLI up to date?)" };
  }
  if (!parsed.loggedIn) return { state: "logged-out" };
  const p = parsed as Record<string, unknown>;
  const email = str(p["email"]);
  const plan = str(p["subscriptionType"]) ?? str(p["orgName"]);
  return {
    state: "logged-in",
    method: str(p["authMethod"]) ?? "unknown",
    ...(email ? { email } : {}),
    ...(plan ? { plan } : {}),
  };
}

/** Env for the child: this process's env, which is where the CLI looks for its login and proxy settings. */
function inheritedEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
  return env;
}

/** Runs `claude <args>` to completion and returns its outcome; launch failures become "unavailable". */
async function runCli(
  args: readonly string[],
  opts: ClaudeAuthOptions,
): Promise<{ ok: true; stdout: string; stderr: string; exitCode: number | null } | { ok: false; detail: string }> {
  const cli = opts.cli ?? CLAUDE_DEFAULT_CLI;
  try {
    const inv = buildCliInvocation(cli, args);
    const out = await (opts.spawnImpl ?? defaultSpawnImpl)({
      command: inv.command,
      args: inv.args,
      env: inheritedEnv(),
      timeoutMs: STATUS_TIMEOUT_MS,
      ...(opts.signal ? { signal: opts.signal } : {}),
      ...(inv.windowsVerbatimArguments ? { windowsVerbatimArguments: true } : {}),
    });
    return { ok: true, ...out };
  } catch (e) {
    if (e instanceof ClaudeCodeError && e.code === "abort") throw e;
    return { ok: false, detail: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * Asks the CLI whether it is signed in (`claude auth status --json`).
 * Pre: none. Post: a status; a missing CLI or bad answer is "unavailable", never a throw.
 * Throws: ClaudeCodeError("abort") when `signal` aborts.
 */
export async function getClaudeAuthStatus(opts: ClaudeAuthOptions = {}): Promise<ClaudeAuthStatus> {
  const res = await runCli(["auth", "status", "--json"], opts);
  if (!res.ok) {
    const missing = /failed to launch|ENOENT|not recognized|not found/i.test(res.detail);
    return { state: "unavailable", detail: missing ? `the claude CLI was not found. ${CLAUDE_INSTALL_HINT}` : res.detail };
  }
  // `auth status` exits non-zero when logged out on some versions; the JSON still says so.
  if (res.stdout.trim() === "") {
    const missing = /not recognized|not found|ENOENT/i.test(res.stderr);
    return { state: "unavailable", detail: missing ? `the claude CLI was not found. ${CLAUDE_INSTALL_HINT}` : `the CLI printed nothing (exit ${String(res.exitCode)}): ${res.stderr.trim().slice(0, 120)}` };
  }
  return parseAuthStatus(res.stdout);
}

/**
 * Signs out (`claude auth logout`). Pre: none. Post: resolves the status afterwards.
 * Throws: ClaudeCodeError("abort") when `signal` aborts.
 */
export async function claudeLogout(opts: ClaudeAuthOptions = {}): Promise<ClaudeAuthStatus> {
  const res = await runCli(["auth", "logout"], opts);
  if (!res.ok) return { state: "unavailable", detail: res.detail };
  return getClaudeAuthStatus(opts);
}

// ---------------------------------------------------------------------------------------------------------------------
// Login
// ---------------------------------------------------------------------------------------------------------------------

/** A running `claude auth login`: what the session needs from a child process. */
export interface LoginProcess {
  /** Called with each chunk of stdout/stderr text. */
  onOutput(cb: (chunk: string) => void): void;
  /** Writes `line` plus a newline to the child's stdin. */
  writeLine(line: string): void;
  /** Kills the child and its descendants. */
  kill(): void;
  /** Settles when the child exits (code) or fails to launch (rejects). */
  readonly exit: Promise<number | null>;
}

/** Starts the CLI for login. Injectable so tests need no browser and no network. */
export type LoginLauncher = (command: string, args: readonly string[], env: Record<string, string>, windowsVerbatimArguments: boolean) => LoginProcess;

/** Default launcher over `node:child_process.spawn` with piped stdio and no shell. */
export const defaultLoginLauncher: LoginLauncher = (command, args, env, windowsVerbatimArguments) => {
  const child: ChildProcess = spawn(command, [...args], {
    env,
    cwd: tmpdir(),
    shell: false,
    windowsHide: true,
    windowsVerbatimArguments,
    stdio: ["pipe", "pipe", "pipe"],
  });
  child.stdin?.on("error", () => undefined);
  const exit = new Promise<number | null>((resolve, reject) => {
    child.on("error", (err) => reject(new ClaudeCodeError("spawn", `failed to launch: ${err.message}`)));
    child.on("close", (code) => resolve(code));
  });
  // Rejections are consumed by whoever awaits `exit`; this keeps an early failure from being "unhandled".
  exit.catch(() => undefined);
  return {
    onOutput(cb) {
      child.stdout?.on("data", (c) => cb(String(c)));
      child.stderr?.on("data", (c) => cb(String(c)));
    },
    writeLine(line) {
      child.stdin?.write(`${line}\n`);
    },
    kill: () => killProcessTree(child),
    exit,
  };
};

/** Pulls the first https URL out of CLI output (the sign-in page the browser should open). */
export function findLoginUrl(text: string): string | undefined {
  return /https:\/\/[^\s"'<>]+/.exec(text)?.[0];
}

/** How a login attempt ended. */
export type LoginResult =
  | { readonly ok: true; readonly status: Extract<ClaudeAuthStatus, { state: "logged-in" }> }
  | { readonly ok: false; readonly reason: "cancelled" | "failed" | "timeout"; readonly detail: string };

/** One login attempt in progress. */
export interface LoginSession {
  /**
   * Sends the code shown on the browser's final page (used when the browser cannot
   * hand the login back to the CLI itself). Pre: non-empty, no whitespace, at most
   * 500 characters. Throws: Error on a malformed code.
   */
  submitCode(code: string): void;
  /** Aborts the attempt and kills the CLI. Settles `result` with reason "cancelled". */
  cancel(): void;
  /** Settles when the attempt ends; never rejects. */
  readonly result: Promise<LoginResult>;
}

export interface LoginOptions extends ClaudeAuthOptions {
  /** `--claudeai` (subscription, default) or `--console` (API billing). */
  readonly account?: "claudeai" | "console";
  /** Called once with the sign-in URL (the CLI also opens the browser by itself). */
  readonly onUrl?: (url: string) => void;
  readonly launcher?: LoginLauncher;
  readonly timeoutMs?: number;
}

/**
 * Starts `claude auth login`. The CLI opens the browser; this reports the URL for
 * display, relays a pasted code, and on exit 0 confirms with `auth status`.
 * Pre: none. Post: a session whose `result` settles exactly once.
 * Throws: never (launch problems arrive as `result`).
 */
export function startClaudeLogin(opts: LoginOptions = {}): LoginSession {
  const cli = opts.cli ?? CLAUDE_DEFAULT_CLI;
  const launch = opts.launcher ?? defaultLoginLauncher;
  const timeoutMs = opts.timeoutMs ?? LOGIN_TIMEOUT_MS;
  let proc: LoginProcess | undefined;
  let ended: LoginResult | undefined;
  let finish: (r: LoginResult) => void = () => undefined;
  const result = new Promise<LoginResult>((resolve) => {
    finish = (r) => {
      if (ended) return;
      ended = r;
      resolve(r);
    };
  });

  try {
    const inv = buildCliInvocation(cli, ["auth", "login", `--${opts.account ?? "claudeai"}`]);
    proc = launch(inv.command, inv.args, inheritedEnv(), inv.windowsVerbatimArguments);
  } catch (e) {
    finish({ ok: false, reason: "failed", detail: e instanceof Error ? e.message : String(e) });
  }

  let tail = "";
  let urlSent = false;
  proc?.onOutput((chunk) => {
    tail = (tail + chunk).slice(-4000);
    if (!urlSent) {
      const url = findLoginUrl(tail);
      // A URL cut by a chunk boundary is not final until whitespace follows it.
      if (url && /https:\/\/[^\s"'<>]+[\s"'<>]/.test(tail)) {
        urlSent = true;
        opts.onUrl?.(url);
      }
    }
  });

  const timer = setTimeout(() => {
    finish({ ok: false, reason: "timeout", detail: "sign-in was not completed in time" });
    proc?.kill();
  }, timeoutMs);
  timer.unref();

  const onAbort = (): void => {
    finish({ ok: false, reason: "cancelled", detail: "sign-in cancelled" });
    proc?.kill();
  };
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  if (opts.signal?.aborted) onAbort();

  void proc?.exit.then(
    async (code) => {
      if (ended) return;
      if (code !== 0) {
        finish({ ok: false, reason: "failed", detail: `the CLI exited with code ${String(code)}: ${tail.trim().slice(-200)}` });
        return;
      }
      const status = await getClaudeAuthStatus({ cli, ...(opts.spawnImpl ? { spawnImpl: opts.spawnImpl } : {}) });
      finish(
        status.state === "logged-in"
          ? { ok: true, status }
          : { ok: false, reason: "failed", detail: status.state === "unavailable" ? status.detail : "the CLI finished but reports you are still signed out" },
      );
    },
    (e: unknown) => finish({ ok: false, reason: "failed", detail: e instanceof Error ? e.message : String(e) }),
  );

  void result.then(() => {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  });

  return {
    submitCode(code) {
      const c = code.trim();
      if (c === "" || /\s/.test(c) || c.length > 500) throw new Error("login code must be one token of at most 500 characters");
      proc?.writeLine(c);
    },
    cancel: onAbort,
    result,
  };
}
