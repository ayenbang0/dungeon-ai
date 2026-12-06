/**
 * JSON-in-text tool-call protocol for providers without native tool calling.
 *
 * One job: encode tool specs into a system-prompt suffix and recover
 * `<tool_call>{...}</tool_call>` blocks from free text. Used by the `claude-code`
 * and `openai-via-claude-code` adapters (the `claude` CLI runs with its own tools
 * disabled, so it is a pure text completion).
 */
import type { ToolCall, ToolSpec } from "./types.js";

/** Opening delimiter of one embedded tool-call block. */
export const TOOL_CALL_OPEN = "<tool_call>";
/** Closing delimiter of one embedded tool-call block. */
export const TOOL_CALL_CLOSE = "</tool_call>";

const BLOCK_RE = /<tool_call>([\s\S]*?)<\/tool_call>/g;

/**
 * Typed failure to read a `<tool_call>` block (malformed JSON or bad shape).
 * Never silently ignored: callers must surface this to the user/loop.
 */
export class TextToolCallError extends Error {
  /** The raw block body that failed to parse (truncated to 500 chars). */
  readonly block: string;
  constructor(message: string, block: string) {
    super(message);
    this.name = "TextToolCallError";
    this.block = block.slice(0, 500);
  }
}

/**
 * Renders tool specs as a system-prompt suffix instructing the model to emit
 * `<tool_call>{"name": "...", "arguments": {...}}</tool_call>` blocks.
 * Pre: every spec has a non-empty name. Post: returns "" when `tools` is empty,
 * else a self-contained instruction block. Throws: never.
 */
export function encodeToolsIntoSystem(tools: readonly ToolSpec[]): string {
  if (tools.length === 0) return "";
  const lines = tools.map(
    (t) =>
      `- ${t.name}: ${t.description}\n  parameters: ${JSON.stringify(t.parameters)}`,
  );
  return [
    "You have these tools. To call one, emit a block on its own line with this exact shape:",
    `${TOOL_CALL_OPEN}{"name": "<tool-name>", "arguments": {<json-object>}}${TOOL_CALL_CLOSE}`,
    "Rules: arguments must be a JSON object matching the tool's parameters; emit one block per call;",
    "call no tools by emitting no blocks. Available tools:",
    ...lines,
  ].join("\n");
}

/**
 * Checks that `value` is a plain JSON object.
 * Pre: none. Post: narrows to Record<string, unknown>. Throws: never.
 */
function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Extracts tool calls from `<tool_call>` blocks and returns the cleaned text.
 * Pre: `text` is raw model output. Post: `text` has all blocks removed
 * (whitespace collapsed/trimmed) and `toolCalls` holds one entry per block in
 * order with generated ids `text-call-N` unless the block supplies a string id.
 * Throws: TextToolCallError when a block is malformed JSON or lacks a valid
 * name/arguments shape (never silently ignored).
 */
export function extractTextToolCalls(text: string): {
  text: string;
  toolCalls: ToolCall[];
} {
  const toolCalls: ToolCall[] = [];
  let index = 0;
  for (const match of text.matchAll(BLOCK_RE)) {
    index += 1;
    const raw = (match[1] ?? "").trim();
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new TextToolCallError(
        `malformed tool_call block #${index}: not valid JSON`,
        raw,
      );
    }
    if (!isJsonObject(parsed) || typeof parsed["name"] !== "string" || parsed["name"] === "") {
      throw new TextToolCallError(
        `malformed tool_call block #${index}: expected {"name": string, "arguments": object}`,
        raw,
      );
    }
    const args = parsed["arguments"] ?? parsed["args"] ?? {};
    if (!isJsonObject(args)) {
      throw new TextToolCallError(
        `malformed tool_call block #${index}: "arguments" must be a JSON object`,
        raw,
      );
    }
    const id = typeof parsed["id"] === "string" && parsed["id"] !== "" ? parsed["id"] : `text-call-${index}`;
    toolCalls.push({ id, name: parsed["name"], arguments: args });
  }
  const cleaned = text
    .replace(BLOCK_RE, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { text: cleaned, toolCalls };
}
