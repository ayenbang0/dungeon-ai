/**
 * Provider-agnostic tool loop.
 *
 * One job: call the provider, execute returned tool calls through a supplied
 * callback, feed results back as `tool` turns, and repeat until the provider
 * answers with no tool calls or `maxRounds` is hit (then `ToolLoopExhausted`).
 * Works uniformly for native tool-calling providers (OpenAI/Anthropic) and the
 * text-protocol CLI providers, since both surface `CompletionResult.toolCalls`.
 */
import type { ChatMessage, GmProvider, ToolCall, ToolSpec } from "./types.js";

/** One executed tool call with its string result. */
export interface ExecutedToolCall {
  readonly call: ToolCall;
  readonly result: string;
}

/** Final loop outcome: answer text, executed calls, rounds used, full transcript. */
export interface ToolLoopResult {
  readonly text: string;
  readonly toolCalls: readonly ExecutedToolCall[];
  readonly rounds: number;
  readonly transcript: readonly ChatMessage[];
}

/**
 * Thrown when the provider still returns tool calls after `maxRounds` rounds.
 * Carries the round count and the unexecuted pending calls.
 */
export class ToolLoopExhausted extends Error {
  readonly rounds: number;
  readonly pending: readonly ToolCall[];
  constructor(rounds: number, pending: readonly ToolCall[]) {
    super(`tool loop exhausted after ${rounds} round(s) with ${pending.length} unexecuted call(s)`);
    this.name = "ToolLoopExhausted";
    this.rounds = rounds;
    this.pending = pending;
  }
}

/** Options for one tool-loop run. */
export interface ToolLoopOptions {
  readonly provider: GmProvider;
  readonly system: string;
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly ToolSpec[];
  /** Executes one tool call. Pre: call is provider-shaped. Post: result string. */
  readonly executeTool: (call: ToolCall) => Promise<string>;
  /** Max provider rounds (default 6). Pre: integer >= 1. */
  readonly maxRounds?: number;
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly signal?: AbortSignal;
}

/**
 * Runs provider/tool rounds until a tool-free answer or exhaustion.
 * Pre: `executeTool` resolves a string per call; `maxRounds` >= 1.
 * Post: returns final text, executed calls in order, and the full transcript
 * (starting messages plus appended assistant/tool turns). Throws:
 * RangeError on `maxRounds` < 1; ToolLoopExhausted when rounds run out with
 * pending calls; request abort errors propagate.
 */
export async function runToolLoop(options: ToolLoopOptions): Promise<ToolLoopResult> {
  const maxRounds = options.maxRounds ?? 6;
  if (!Number.isInteger(maxRounds) || maxRounds < 1) {
    throw new RangeError("runToolLoop needs maxRounds >= 1");
  }
  const transcript: ChatMessage[] = [...options.messages];
  const executed: ExecutedToolCall[] = [];
  let rounds = 0;
  for (;;) {
    rounds += 1;
    options.signal?.throwIfAborted();
    const result = await options.provider.complete({
      system: options.system,
      messages: transcript,
      tools: options.tools,
      maxTokens: options.maxTokens,
      temperature: options.temperature,
      signal: options.signal,
    });
    transcript.push({
      role: "assistant",
      content: result.text,
      toolCalls: result.toolCalls,
      ...(result.providerState !== undefined ? { providerState: result.providerState } : {}),
    });
    if (result.toolCalls.length === 0) {
      return { text: result.text, toolCalls: executed, rounds, transcript };
    }
    if (rounds >= maxRounds) throw new ToolLoopExhausted(maxRounds, result.toolCalls);
    for (const call of result.toolCalls) {
      options.signal?.throwIfAborted();
      const output = await options.executeTool(call);
      executed.push({ call, result: output });
      transcript.push({ role: "tool", content: output, toolCallId: call.id });
    }
  }
}
