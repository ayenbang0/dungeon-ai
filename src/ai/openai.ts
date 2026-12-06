/**
 * OpenAI-compatible chat/completions adapter over injected `fetch`.
 *
 * One job: translate CompletionRequest/CompletionResult to and from the OpenAI
 * chat-completions shape (native `tools`/`tool_calls`). Serves BOTH the
 * `openai-key` provider (default baseUrl https://api.openai.com/v1) and the
 * `opencode-go` provider. The user reports that OpenCode Go connects with an
 * OpenAI-style API key; its default baseUrl below is
 * https://opencode.ai/zen/go/v1 but the user MUST verify that URL (and the
 * model name) against their OpenCode Go plan/docs — change it via config
 * `baseUrls.opencode` if it differs.
 */
import { randomUUID } from "node:crypto";
import type {
  CompletionRequest,
  CompletionResult,
  FetchFn,
  GmProvider,
  ProviderId,
  StopReason,
  ToolCall,
} from "./types.js";
import { ProviderHttpError, ProviderParseError } from "./types.js";

/** Default OpenAI API base URL (no trailing path beyond /v1). */
export const OPENAI_DEFAULT_BASE_URL = "https://api.openai.com/v1";
/**
 * Default OpenCode Go base URL — UNVERIFIED, user must confirm.
 * Override with config `baseUrls.opencode`.
 */
export const OPENCODE_GO_DEFAULT_BASE_URL = "https://opencode.ai/zen/go/v1";

/** Options for one OpenAI-compatible provider instance. */
export interface OpenAiCompatibleOptions {
  readonly id: ProviderId;
  readonly label: string;
  /** Model name sent as `model`. Pre: non-empty. */
  readonly model: string;
  /** Bearer key. Pre: non-empty; never logged or embedded in errors. */
  readonly apiKey: string;
  /** Base URL without trailing slash. Defaults per factory. */
  readonly baseUrl?: string;
  /** Injected fetch (tests stub this; defaults to global fetch). */
  readonly fetchImpl?: FetchFn;
  /**
   * Name of the output-cap field. OpenAI itself wants `max_completion_tokens`
   * (its reasoning models reject `max_tokens`); other OpenAI-compatible servers
   * mostly only know `max_tokens`. Default `max_tokens`.
   */
  readonly maxTokensField?: "max_tokens" | "max_completion_tokens";
  /** Extra request headers sent with every call (e.g. a session id); override the defaults of the same name. */
  readonly extraHeaders?: Readonly<Record<string, string>>;
}

/**
 * Maps an OpenAI `finish_reason` to the closed StopReason set.
 * Pre: none. Post: "tool_calls" exactly for tool calls, "length" for max tokens.
 * Throws: never (unknown reasons fall back to "stop").
 */
function mapStopReason(finish: unknown): StopReason {
  if (finish === "tool_calls") return "tool_calls";
  if (finish === "length") return "max_tokens";
  return "stop";
}

/**
 * Parses an OpenAI chat message `content` (string, null, or content-part array).
 * Pre: `content` is the raw `content` field. Post: concatenated text (""
 * for null). Throws: ProviderParseError on an unrecognized shape.
 */
function parseContent(provider: string, content: unknown): string {
  if (content === null || content === undefined) return "";
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === "string") return part;
        if (typeof part === "object" && part !== null && "text" in part) {
          return typeof part.text === "string" ? part.text : "";
        }
        throw new ProviderParseError(provider, "unsupported content part in response");
      })
      .join("");
  }
  throw new ProviderParseError(provider, "unsupported content shape in response");
}

/**
 * Parses OpenAI `tool_calls` entries into ToolCalls.
 * Pre: entries is the raw array. Post: one ToolCall per entry with parsed
 * arguments objects. Throws: ProviderParseError on bad shape or bad JSON.
 */
function parseToolCalls(provider: string, entries: unknown): ToolCall[] {
  if (entries === undefined) return [];
  if (!Array.isArray(entries)) throw new ProviderParseError(provider, "tool_calls is not an array");
  return entries.map((entry, i) => {
    if (typeof entry !== "object" || entry === null) {
      throw new ProviderParseError(provider, `tool_calls[${i}] is not an object`);
    }
    const id =
      "id" in entry && typeof entry.id === "string" && entry.id !== ""
        ? entry.id
        : `openai-call-${i + 1}`;
    const fn = "function" in entry ? entry.function : undefined;
    if (typeof fn !== "object" || fn === null) {
      throw new ProviderParseError(provider, `tool_calls[${i}] lacks a function object`);
    }
    const name = "name" in fn ? fn.name : undefined;
    const rawArgs = "arguments" in fn ? fn.arguments : undefined;
    if (typeof name !== "string" || name === "") {
      throw new ProviderParseError(provider, `tool_calls[${i}] lacks a function name`);
    }
    if (typeof rawArgs !== "string") {
      throw new ProviderParseError(provider, `tool_calls[${i}] arguments is not a JSON string`);
    }
    let args: unknown;
    try {
      args = JSON.parse(rawArgs);
    } catch {
      throw new ProviderParseError(provider, `tool_calls[${i}] arguments is not valid JSON`);
    }
    if (typeof args !== "object" || args === null || Array.isArray(args)) {
      throw new ProviderParseError(provider, `tool_calls[${i}] arguments is not a JSON object`);
    }
    const record: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(args)) record[key] = value;
    return { id, name, arguments: record };
  });
}

/**
 * OpenAI-compatible chat provider (native function tool calling).
 * Pre: options carry a non-empty apiKey/model. Post: `complete` sends one
 * POST to `<baseUrl>/chat/completions` and returns parsed text + tool calls.
 * Throws: Error on empty apiKey/model; ProviderHttpError on HTTP failure
 * (message/body scrubbed of the key); ProviderParseError on bad payloads.
 */
export class OpenAiCompatibleProvider implements GmProvider {
  readonly id: ProviderId;
  readonly label: string;
  private readonly model: string;
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchImpl: FetchFn;
  private readonly maxTokensField: "max_tokens" | "max_completion_tokens";
  private readonly extraHeaders: Readonly<Record<string, string>>;

  constructor(options: OpenAiCompatibleOptions) {
    if (!options.model) throw new Error("OpenAI-compatible provider needs a model");
    if (!options.apiKey) throw new Error("OpenAI-compatible provider needs an apiKey");
    this.id = options.id;
    this.label = options.label;
    this.model = options.model;
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl ?? OPENAI_DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.maxTokensField = options.maxTokensField ?? "max_tokens";
    this.extraHeaders = options.extraHeaders ?? {};
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    request.signal?.throwIfAborted();
    const messages: Record<string, unknown>[] = [{ role: "system", content: request.system }];
    for (const m of request.messages) {
      if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
        messages.push({
          role: "assistant",
          content: m.content || null,
          tool_calls: m.toolCalls.map((c) => ({
            id: c.id,
            type: "function",
            function: { name: c.name, arguments: JSON.stringify(c.arguments) },
          })),
        });
      } else if (m.role === "tool") {
        messages.push({ role: "tool", tool_call_id: m.toolCallId ?? "", content: m.content });
      } else {
        messages.push({ role: m.role, content: m.content });
      }
    }
    const body: Record<string, unknown> = {
      model: this.model,
      messages,
      ...(request.tools && request.tools.length > 0
        ? {
            tools: request.tools.map((t) => ({
              type: "function",
              function: { name: t.name, description: t.description, parameters: t.parameters },
            })),
            tool_choice: "auto",
          }
        : {}),
      ...(request.maxTokens !== undefined ? { [this.maxTokensField]: this.outputCap(request.maxTokens) } : {}),
      ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
    };
    const response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${this.apiKey}`,
        ...this.extraHeaders,
      },
      body: JSON.stringify(body),
      signal: request.signal,
    });
    if (!response.ok) {
      const raw = await response.text();
      throw new ProviderHttpError("openai", response.status, raw, [this.apiKey]);
    }
    const data: unknown = await response.json();
    if (typeof data !== "object" || data === null || !("choices" in data)) {
      throw new ProviderParseError("openai", "missing choices array");
    }
    const choices = data.choices;
    if (!Array.isArray(choices) || choices.length === 0) {
      throw new ProviderParseError("openai", "empty choices array");
    }
    const first = choices[0];
    if (typeof first !== "object" || first === null || !("message" in first)) {
      throw new ProviderParseError("openai", "missing choice message");
    }
    const message = first.message;
    if (typeof message !== "object" || message === null) {
      throw new ProviderParseError("openai", "missing choice message");
    }
    const text = parseContent("openai", "content" in message ? message.content : undefined);
    const toolCalls = parseToolCalls("openai", "tool_calls" in message ? message.tool_calls : undefined);
    const stopReason =
      toolCalls.length > 0 ? "tool_calls" : mapStopReason("finish_reason" in first ? first.finish_reason : undefined);
    return { text, toolCalls, stopReason };
  }

  /**
   * OpenAI reasoning models spend hidden reasoning tokens out of
   * `max_completion_tokens`, so a small narration cap would leave no visible
   * text; give them headroom (length is set by the prompt). Pre: n > 0.
   */
  private outputCap(n: number): number {
    return this.maxTokensField === "max_completion_tokens" ? Math.max(n, 2048) : n;
  }
}

/**
 * Builds the `openai-key` provider (default https://api.openai.com/v1).
 * Pre: `apiKey` non-empty. Post: provider with id "openai-key". Throws: Error on empty key.
 */
export function createOpenAiKeyProvider(options: {
  readonly model: string;
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetchImpl?: FetchFn;
}): OpenAiCompatibleProvider {
  return new OpenAiCompatibleProvider({
    id: "openai-key",
    label: "OpenAI API key",
    model: options.model,
    apiKey: options.apiKey,
    baseUrl: options.baseUrl ?? OPENAI_DEFAULT_BASE_URL,
    fetchImpl: options.fetchImpl,
    maxTokensField: "max_completion_tokens",
  });
}

/**
 * Builds the `opencode-go` provider (OpenAI-style key auth; default baseUrl
 * https://opencode.ai/zen/go/v1 — VERIFY against your OpenCode Go docs).
 * Pre: `apiKey` non-empty. Post: provider with id "opencode-go". Throws: Error on empty key.
 */
export function createOpencodeGoProvider(options: {
  readonly model: string;
  readonly apiKey: string;
  readonly baseUrl?: string;
  readonly fetchImpl?: FetchFn;
}): OpenAiCompatibleProvider {
  // OpenCode Go rejects requests without a stable per-conversation session id
  // (HTTP 400 MissingSessionID) and asks clients to identify themselves.
  return new OpenAiCompatibleProvider({
    id: "opencode-go",
    label: "OpenCode Go (OpenAI-compatible)",
    model: options.model,
    apiKey: options.apiKey,
    baseUrl: options.baseUrl ?? OPENCODE_GO_DEFAULT_BASE_URL,
    fetchImpl: options.fetchImpl,
    extraHeaders: {
      "x-opencode-session": randomUUID(),
      "user-agent": "dungeon-gm/0.1",
    },
  });
}
