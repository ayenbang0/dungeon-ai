/**
 * The claude CLI adapter against a real child process: a stand-in `claude`
 * script (no network) checks the prompt arrives on stdin, the flags on argv,
 * and that timeouts kill the child. POSIX only (the stand-in is a shebang script).
 */
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { ClaudeCodeError, ClaudeCodeProvider } from "../src/ai/claudeCode.js";

const dir = mkdtempSync(join(tmpdir(), "dungeon-ai-fakeclaude-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** Writes an executable node script standing in for the CLI. */
function fakeCli(name: string, body: string): string {
  const path = join(dir, name);
  writeFileSync(path, `#!${process.execPath}\n${body}\n`);
  chmodSync(path, 0o755);
  return path;
}

describe.skipIf(process.platform === "win32")("claude CLI adapter with a real child process", () => {
  // If this fails: the prompt is not delivered on stdin, or argv carries game text.
  it("pipes the prompt on stdin and parses the JSON result", async () => {
    const cli = fakeCli(
      "claude-echo",
      `let input = "";
process.stdin.on("data", (c) => (input += c));
process.stdin.on("end", () => {
  const args = process.argv.slice(2);
  const ok = args.includes("-p") && args[args.indexOf("--tools") + 1] === "" && input.includes("Roll for nothing");
  process.stdout.write(JSON.stringify({ type: "result", subtype: "success", is_error: false, result: ok ? "The torch gutters." : "BAD " + JSON.stringify(args) }));
});`,
    );
    const provider = new ClaudeCodeProvider({ cli, model: "sonnet", timeoutMs: 10_000 });
    const res = await provider.complete({ system: "Roll for nothing; narrate.", messages: [{ role: "user", content: "Enter the room." }] });
    expect(res.text).toBe("The torch gutters.");
  });

  // If this fails: a hung CLI blocks narration forever instead of timing out.
  it("kills a hung CLI at the timeout", async () => {
    const cli = fakeCli("claude-hang", "setInterval(() => {}, 1000);");
    const provider = new ClaudeCodeProvider({ cli, timeoutMs: 300 });
    const err = await provider.complete({ system: "s", messages: [{ role: "user", content: "x" }] }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ClaudeCodeError);
    expect((err as ClaudeCodeError).code).toBe("timeout");
  });

  // If this fails: a missing CLI crashes instead of reporting a launch error (the narrator then goes offline).
  it("reports a missing CLI as a spawn error", async () => {
    const provider = new ClaudeCodeProvider({ cli: join(dir, "no-such-claude"), timeoutMs: 2000 });
    const err = await provider.complete({ system: "s", messages: [{ role: "user", content: "x" }] }).then(() => null, (e: unknown) => e);
    expect(err).toBeInstanceOf(ClaudeCodeError);
    expect((err as ClaudeCodeError).code).toBe("spawn");
  });
});
