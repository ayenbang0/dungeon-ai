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
/** Default model when config carries none: the current Claude Sonnet. */
export const ANTHROPIC_DEFAULT_MODEL = "claude-sonnet-5-5";

/**
 * Current Claude model ids suggested in docs and settings (any id the API
 * accepts may still be typed in). Sonnet is the default: fast, capable and
 * moderately priced for short narration; Haiku is the cheapest; Opus and
 * Fable cost more and are rarely worth it for 2-4 sentence narration.
 */
export const ANTHROPIC_MODELS = [
  "claude-sonnet-5-5",
  "claude-haiku-5-5",
  "claude-opus-5-5",
  "claude-fable-5-2",
] as const;

/**
 * Models with adaptive thinking on by default that take `output_config.effort`
 * (Claude 4.6 and later, all Claude 5 models). Older models (Haiku 4.5,
 * Sonnet 4.5 and earlier) reject `effort`, so it is only sent to these.
 */
const EFFORT_MODEL_RE = /^claude-(?:(?:opus|sonnet|fable|mythos|haiku)-5|(?:opus|sonnet)-4-[6-9])/;
/** Models that reject non-default sampling parameters (`temperature` 400s). */
const NO_SAMPLING_MODEL_RE = /^claude-(?:(?:opus|sonnet|fable|mythos|haiku)-5|opus-4-[7-9])/;
/**
 * Thinking counts toward `max_tokens`, so thinking models get at least this
 * much room; the narration's length is set by the prompt, not by the cap.
 */
const THINKING_MIN_MAX_TOKENS = 2048;

/** Tag on CompletionResult.providerState so only this adapter replays it. */
interface AnthropicReplay {
  readonly kind: "anthropic-content";
  readonly content: readonly unknown[];
}

function isAnthropicReplay(value: unknown): value is AnthropicReplay {
  return (
    typeof value === "object" &&
    value !== null &&
    "kind" in value &&
    value.kind === "anthropic-content" &&
    "content" in value &&
    Array.isArray(value.content)
  );
}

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
      if (m.role === "assistant" && isAnthropicReplay(m.providerState)) {
        // Send the assistant turn back exactly as the API returned it (thinking
        // blocks included, unchanged), as the Messages API requires mid tool loop.
        const blocks = [...m.providerState.content];
        const last = messages[messages.length - 1];
        if (last && last.role === "assistant" && Array.isArray(last.content)) {
          for (const b of blocks) last.content.push(b);
        } else {
          messages.push({ role: "assistant", content: blocks });
        }
      } else if (m.role === "assistant" && m.toolCalls && m.toolCalls.length > 0) {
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
        // The API rejects empty text blocks.
        if (m.content !== "") pushBlock("assistant", { type: "text", text: m.content });
      } else if (m.content !== "") {
        pushBlock("user", { type: "text", text: m.content });
      }
    }
    const thinks = EFFORT_MODEL_RE.test(this.model);
    const requested = request.maxTokens ?? 1024;
    const body: Record<string, unknown> = {
      model: this.model,
      max_tokens: thinks ? Math.max(requested, THINKING_MIN_MAX_TOKENS) : requested,
      // Narration is short content generation: low effort keeps thinking (and
      // latency) small. Older models do not accept `effort`, so it is omitted there.
      ...(thinks ? { output_config: { effort: "low" } } : {}),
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
      ...(request.temperature !== undefined && !NO_SAMPLING_MODEL_RE.test(this.model)
        ? { temperature: request.temperature }
        : {}),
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
    const stop = "stop_reason" in data ? data.stop_reason : undefined;
    if (stop === "refusal") {
      throw new ProviderParseError("anthropic", "the model declined this request (stop_reason refusal)");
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
    const stopReason = toolCalls.length > 0 ? "tool_calls" : mapStopReason(stop);
    const providerState: AnthropicReplay = { kind: "anthropic-content", content: [...data.content] };
    return { text, toolCalls, stopReason, providerState };
  }
}
