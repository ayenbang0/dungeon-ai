/**
 * Scripted in-memory provider for engine tests.
 *
 * One job: answer `complete` from a scripted queue (then a deterministic echo
 * fallback) and record every request, so tests need no network.
 */
import type {
  CompletionRequest,
  CompletionResult,
  GmProvider,
} from "./types.js";

/**
 * Deterministic narrator used once the script queue is empty: echoes the last
 * user turn (truncated) so transcripts stay stable across runs.
 * Pre: none. Post: returns a stop-result whose text embeds the cue. Throws: never.
 */
export function mockEchoText(cue: string): string {
  return `Mock narration for: ${cue.slice(0, 200)}`;
}

/**
 * In-memory provider: serves queued results in order, then the echo fallback.
 * Pre: queued results are well-formed. Post: every `complete` call is appended
 * to `calls` in order. Throws: propagates request abort via `throwIfAborted`.
 */
export class MockProvider implements GmProvider {
  readonly id = "mock" as const;
  readonly label = "Mock narrator (no network)";
  /** Every request received, in order, for test assertions. */
  readonly calls: CompletionRequest[] = [];
  private readonly queue: CompletionResult[];

  constructor(script: readonly CompletionResult[] = []) {
    this.queue = [...script];
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    this.calls.push(request);
    request.signal?.throwIfAborted();
    const next = this.queue.shift();
    if (next) return next;
    const lastUser = [...request.messages].reverse().find((m) => m.role === "user");
    return { text: mockEchoText(lastUser?.content ?? "nothing"), toolCalls: [], stopReason: "stop" };
  }
}
