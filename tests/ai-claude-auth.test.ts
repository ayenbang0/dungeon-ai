/**
 * Sign-in to the Claude account through the CLI: status parsing, the status/logout
 * calls and the login session, all against stand-in processes (no browser, no network).
 */
import { describe, expect, it } from "vitest";
import {
  ClaudeCodeError,
  claudeLogout,
  findLoginUrl,
  getClaudeAuthStatus,
  type LoginLauncher,
  type LoginProcess,
  parseAuthStatus,
  type SpawnFn,
  startClaudeLogin,
} from "../src/ai/index.js";

const CLI = "/opt/claude"; // explicit path: argv stays element-wise on every OS

/** A SpawnFn that answers by the CLI subcommand it is given. */
function fakeSpawn(answers: { status: string[]; logout?: string }): { fn: SpawnFn; calls: string[][] } {
  const calls: string[][] = [];
  const status = [...answers.status];
  const fn: SpawnFn = (o) => {
    calls.push([...o.args]);
    if (o.args.includes("logout")) return Promise.resolve({ stdout: answers.logout ?? "", stderr: "", exitCode: 0 });
    return Promise.resolve({ stdout: status.length > 1 ? (status.shift() as string) : (status[0] as string), stderr: "", exitCode: 0 });
  };
  return { fn, calls };
}

const LOGGED_IN = JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "a@b.c", subscriptionType: "max" });
const LOGGED_OUT = JSON.stringify({ loggedIn: false, authMethod: "none" });

describe("parseAuthStatus", () => {
  // If this fails: a signed-out CLI is treated as signed in (or the reverse) and the GM silently never speaks.
  it("maps loggedIn true/false", () => {
    expect(parseAuthStatus(LOGGED_IN)).toEqual({ state: "logged-in", method: "claude.ai", email: "a@b.c", plan: "max" });
    expect(parseAuthStatus(LOGGED_OUT)).toEqual({ state: "logged-out" });
  });

  // If this fails: a banner line printed before the JSON makes a signed-in user look broken.
  it("finds the JSON object inside surrounding text", () => {
    expect(parseAuthStatus(`warning: update available\n${LOGGED_OUT}\n`)).toEqual({ state: "logged-out" });
  });

  // If this fails: garbage or a future format is guessed to mean "signed out" instead of reported.
  it("reports unavailable for non-JSON and for JSON without loggedIn", () => {
    expect(parseAuthStatus("hello").state).toBe("unavailable");
    expect(parseAuthStatus("{}").state).toBe("unavailable");
    expect(parseAuthStatus('{"loggedIn":"yes"}').state).toBe("unavailable");
  });
});

describe("getClaudeAuthStatus", () => {
  // If this fails: the status call asks the CLI the wrong question.
  it("runs `auth status --json`", async () => {
    const { fn, calls } = fakeSpawn({ status: [LOGGED_IN] });
    expect((await getClaudeAuthStatus({ cli: CLI, spawnImpl: fn })).state).toBe("logged-in");
    expect(calls[0]).toEqual(["auth", "status", "--json"]);
  });

  // If this fails: a missing CLI crashes the Settings screen instead of telling the user to install it.
  it("turns a launch failure into an install hint", async () => {
    const res = await getClaudeAuthStatus({
      cli: CLI,
      spawnImpl: () => Promise.reject(new Error("claude-code spawn: failed to launch: spawn /opt/claude ENOENT")),
    });
    expect(res.state).toBe("unavailable");
    expect(res.state === "unavailable" && res.detail).toContain("npm install -g @anthropic-ai/claude-code");
  });

  // If this fails: cancelling a screen leaves a status check running that later updates a dead screen.
  it("propagates an abort instead of swallowing it", async () => {
    const ctl = new AbortController();
    const spawnImpl: SpawnFn = () => Promise.reject(new ClaudeCodeError("abort", "aborted"));
    ctl.abort();
    await expect(getClaudeAuthStatus({ cli: CLI, spawnImpl, signal: ctl.signal })).rejects.toThrow(/abort/);
  });
});

describe("claudeLogout", () => {
  // If this fails: "sign out" does not sign out, or reports the pre-logout state.
  it("logs out, then returns the fresh status", async () => {
    const { fn, calls } = fakeSpawn({ status: [LOGGED_OUT] });
    expect((await claudeLogout({ cli: CLI, spawnImpl: fn })).state).toBe("logged-out");
    expect(calls.map((c) => c[1])).toEqual(["logout", "status"]);
  });
});

describe("findLoginUrl", () => {
  // If this fails: the URL shown to the user is truncated or includes the next prompt text.
  it("extracts the first https URL up to whitespace", () => {
    const out = "Opening browser…\nIf the browser didn't open, visit: https://claude.com/cai/oauth/authorize?code=true&state=x\nPaste code here > ";
    expect(findLoginUrl(out)).toBe("https://claude.com/cai/oauth/authorize?code=true&state=x");
    expect(findLoginUrl("no link")).toBeUndefined();
  });
});

/** A controllable login child. */
function fakeLogin(): { launcher: LoginLauncher; out: (s: string) => void; exit: (code: number | null) => void; written: string[]; killed: () => boolean; argv: () => readonly string[] } {
  let cb: (c: string) => void = () => undefined;
  let done: (c: number | null) => void = () => undefined;
  let killed = false;
  let argv: readonly string[] = [];
  const written: string[] = [];
  const launcher: LoginLauncher = (_cmd, args) => {
    argv = args;
    const proc: LoginProcess = {
      onOutput: (f) => { cb = f; },
      writeLine: (l) => { written.push(l); },
      kill: () => { killed = true; },
      exit: new Promise<number | null>((r) => { done = r; }),
    };
    return proc;
  };
  return { launcher, out: (s) => cb(s), exit: (c) => done(c), written, killed: () => killed, argv: () => argv };
}

describe("startClaudeLogin", () => {
  // If this fails: the user never sees the sign-in link, or login picks the API-billing account by default.
  it("reports the URL once and asks for the subscription account", async () => {
    const f = fakeLogin();
    const urls: string[] = [];
    const { fn } = fakeSpawn({ status: [LOGGED_IN] });
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher, spawnImpl: fn, onUrl: (u) => urls.push(u) });
    f.out("Opening browser…\nvisit: https://claude.com/oauth?x=1");
    expect(urls).toEqual([]); // might still be mid-URL
    f.out("&y=2\nPaste code here > ");
    f.out("again https://other.example/\n");
    expect(urls).toEqual(["https://claude.com/oauth?x=1&y=2"]);
    expect(f.argv()).toEqual(["auth", "login", "--claudeai"]);
    f.exit(0);
    expect((await s.result).ok).toBe(true);
  });

  // If this fails: a login that exits 0 but did not actually sign in is reported as success.
  it("confirms exit 0 with the status check", async () => {
    const f = fakeLogin();
    const { fn } = fakeSpawn({ status: [LOGGED_OUT] });
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher, spawnImpl: fn });
    f.exit(0);
    const r = await s.result;
    expect(r.ok).toBe(false);
  });

  // If this fails: a failed login (denied, network) is reported as success or loses the CLI's message.
  it("fails with the CLI's last words on a non-zero exit", async () => {
    const f = fakeLogin();
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher });
    f.out("OAuth error: access_denied");
    f.exit(1);
    const r = await s.result;
    expect(r).toMatchObject({ ok: false, reason: "failed" });
    expect(!r.ok && r.detail).toContain("access_denied");
  });

  // If this fails: Esc in the sign-in dialog leaves the CLI waiting (and a browser callback port open).
  it("cancel kills the CLI and settles as cancelled", async () => {
    const f = fakeLogin();
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher });
    s.cancel();
    expect(await s.result).toMatchObject({ ok: false, reason: "cancelled" });
    expect(f.killed()).toBe(true);
  });

  // If this fails: a stuck login waits forever.
  it("times out and kills the CLI", async () => {
    const f = fakeLogin();
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher, timeoutMs: 20 });
    expect(await s.result).toMatchObject({ ok: false, reason: "timeout" });
    expect(f.killed()).toBe(true);
  });

  // If this fails: a pasted code is lost, padded with spaces, or a malformed paste reaches the CLI's stdin.
  it("relays a trimmed pasted code and rejects malformed ones", () => {
    const f = fakeLogin();
    const s = startClaudeLogin({ cli: CLI, launcher: f.launcher });
    s.submitCode("  abc123#state \n");
    expect(f.written).toEqual(["abc123#state"]);
    expect(() => s.submitCode("")).toThrow();
    expect(() => s.submitCode("two words")).toThrow();
    expect(() => s.submitCode("x".repeat(501))).toThrow();
    expect(f.written).toHaveLength(1);
    s.cancel();
  });

  // If this fails: a CLI that cannot launch crashes the app instead of showing why.
  it("settles as failed when the launcher throws", async () => {
    const s = startClaudeLogin({ cli: CLI, launcher: () => { throw new Error("nope"); } });
    expect(await s.result).toMatchObject({ ok: false, reason: "failed", detail: "nope" });
  });
});
