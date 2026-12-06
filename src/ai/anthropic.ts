/**
 * Anthropic Messages API adapter over injected `fetch`.
 *
 * One job: translate CompletionRequest/CompletionResult to and from the
 * Anthropic `POST /v1/messages` shape (`input_schema` tools, `tool_use` /
 * `tool_result` blocks). Serves the `anthropic-key` provider.
 */
import type {
  CompletionRequest,
  CompletionResult,
  FetchFn,
  GmProvider,
  StopReason,
  ToolCall,
} from "./types.js";
import { ProviderHttpError, ProviderParseError } from "./types.js";

/** Default Anthropic API base URL. */
export const ANTHROPIC_DEFAULT_BASE_URL = "https://api.anthropic.com";
/** API version header the Messages API requires. */
export const ANTHROPIC_VERSION = "2023-06-01";
/** Default model when config carries none. */
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5-5";

/** Options for the Anthropic provider. */
export interface AnthropicOptions {
  /** Model name sent as `model`. Pre: non-empty. */
  readonly model?: string;
  /** API key sent as `x-api-key`. Pre: non-empty; never logged or in errors. */
  readonly apiKey: string;
  /** Base URL without trailing slash. */
  readonly baseUrl?: string;
  /** Injected fetch (tests stub this; defaults to global fetch). */
  readonly fetchImpl?: FetchFn;
}

/**
 * Maps an Anthropic `stop_reason` to the closed StopReason set.
 * Pre: none. Post: "tool_use"→tool_calls, "max_tokens"→max_tokens.
 * Throws: never (unknown reasons fall back to "stop").
 */
function mapStopReason(stop: unknown): StopReason {
  if (stop === "tool_use") return "tool_calls";
  if (stop === "max_tokens") return "max_tokens";
  return "stop";
}

/**
 * Anthropic Messages provider (native `tool_use` tool calling).
 * Pre: options carry a non-empty apiKey. Post: `complete` sends one POST to
 * `<baseUrl>/v1/messages` and returns parsed text + tool calls.
 * Throws: Error on empty apiKey; ProviderHttpError on HTTP failure
 * (scrubbed of the key); ProviderParseError on bad payloads.
 */
export class AnthropicProvider implements GmProvider {
  readonly id = "anthropic-key" as const;
  readonly label = "Anthropic API key";
  private readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchFn;

  constructor(options: AnthropicOptions) {
    if (!options.apiKey) throw new Error("Anthropic provider needs an apiKey");
    this.model = options.model && options.model !== "" ? options.model : ANTHROPIC_DEFAULT_MODEL;
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? ANTHROPIC_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    request.signal?.throwIfAborted();
    const messages: { role: string; content: string | unknown[] }[] = [];
    const pushBlock = (role: string, block: unknown): void => {
      const last = messages[messages.length - 1];
      if (last && last.role === role && Array.isArray(last.content)) {
        last.content.push(block);
      } else {
        messages.push({ role, content: [block] });
      }
    };
    for (const m of request.messages) {
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        const blocks: unknown[] = [];
        if (m.content !== "") blocks.push({ type: "text", text: m.content });
        for (const c of m.toolCalls) {
          blocks.push({ type: "tool_use", id: c.id, name: c.name, input: c.arguments });
        }
        const last = messages[messages.length - 1];
        if (last && last.role === "assistant" && Array.isArray(last.content)) {
          for (const b of blocks) last.content.push(b);
        } else {
          messages.push({ role: "assistant", content: blocks });
        }
      } else if (m.role === "tool") {
        pushBlock("user", {
          type: "tool_result",
          tool_use_id: m.toolCallId ?? "",
          content: m.content,
        });
      } else if (m.role === "assistant") {
        pushBlock("assistant", { type: "text", text: m.content });
      } else {
        pushBlock("user", { type: "text", text: m.content });
      }
    }
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: request.maxTokens ?? 1024,
      system: request.system,
      messages,
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((t) => ({
              name: t.name,
              description: t.description,
              input_schema: t.parameters,
            })),
          }
        : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    };
    const response = await this.fetchImpl(`${this.baseUrl}/v1/messages`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": this.apiKey,
        "anthropic-version": ANTHROPIC_VERSION,
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });
    if (!response.ok) {
      const raw = await response.text();
      throw new ProviderHttpError("anthropic", response.status, raw, [this.apiKey]);
    }
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("content" in data)) {
      throw new ProviderParseError("anthropic", "missing content array");
    }
    if (!Array.isArray(data.content)) {
      throw new ProviderParseError("anthropic", "content is not an array");
    }
    let text = "";
    const toolCalls: ToolCall[] = [];
    for (const [i, block] of data.content.entries()) {
      if (typeof block !== "object" || block === null || !("type" in block)) {
        throw new ProviderParseError("anthropic", `content[${i}] lacks a type`);
      }
      if (block.type === "text") {
        text += "text" in block && typeof block.text === "string" ? block.text : "";
      } else if (block.type === "tool_use") {
        const id = "id" in block && typeof block.id === "string" && block.id !== "" ? block.id : `anthropic-call-${i + 1}`;
        const name = "name" in block ? block.name : undefined;
        const input = "input" in block ? block.input : undefined;
        if (typeof name !== "string" || name === "") {
          throw new ProviderParseError("anthropic", `content[${i}] tool_use lacks a name`);
        }
        if (typeof input !== "object" || input === null || Array.isArray(input)) {
          throw new ProviderParseError("anthropic", `content[${i}] tool_use input is not an object`);
        }
        const record: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(input)) record[key] = value;
        toolCalls.push({ id, name, arguments: record });
      }
    }
    const stopReason =
      toolCalls.length > 0
        ? "tool_calls"
        : mapStopReason("stop_reason" in data ? data.stop_reason : undefined);
    return { text, toolCalls, stopReason };
  }
}
