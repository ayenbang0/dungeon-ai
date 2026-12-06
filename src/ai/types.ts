/**
 * Shared provider-agnostic types for the GM completion abstraction.
 *
 * One job: define the closed vocabulary (provider ids, messages, tools, results)
 * that every provider adapter and the tool loop speak, plus the typed errors
 * that keep secrets out of logs.
 */
 
/** Closed set of supported GM providers. Add a new id here and handle it exhaustively. */
export const PROVIDER_IDS = [
  "mock",
  "opencode-go",
  "anthropic-key",
  "openai-key",
  "claude-code",
  "openai-via-claude-code",
] as const;

/** Closed union of provider ids; `switch`es over it must stay exhaustive via `assertNever`. */
export type ProviderId = (typeof PROVIDER_IDS)[number];

/**
 * Narrows an unknown value to a ProviderId.
 * Pre: none. Post: returns true exactly for the closed id set. Throws: never.
 */
export function isProviderId(value: unknown): value is ProviderId {
  return (
    typeof value === "string" && (PROVIDER_IDS as readonly string[]).includes(value)
  );
}

/**
 * Normalizes a user-typed provider name: trims, lowercases and accepts the
 * underscore spellings from the spec (`anthropic_key`, `opencode_go`, ...).
 * Pre: none. Post: the matching ProviderId, or undefined when none matches.
 * Throws: never.
 */
export function normalizeProviderId(value: unknown): ProviderId | undefined {
  if (typeof value !== "string") return undefined;
  const candidate = value.trim().toLowerCase().replace(/_/g, "-");
  return isProviderId(candidate) ? candidate : undefined;
}

/**
 * Exhaustiveness guard for `switch`es over closed unions.
 * Pre: `value` is statically `never` (all cases handled). Post: does not return. Throws: always (Error).
 */
export function assertNever(value: never, message = "unhandled case"): never {
  throw new Error(`${message}: ${String(value)}`);
}

/** Role of one transcript turn. `tool` turns carry a provider tool result. */
export type MessageRole = "user" | "assistant" | "tool";

/**
 * One transcript turn.
 * Pre: `tool` roles carry the originating call in `toolCallId`; `assistant` turns
 * carry outbound calls in `toolCalls`. Post: none. Throws: never (plain data).
 */
export interface ChatMessage {
  readonly role: MessageRole;
  readonly content: string;
  readonly toolCallId?: string;
  readonly toolCalls?: readonly ToolCall[];
  /**
   * Opaque provider-specific replay data for an assistant turn (for example the
   * Anthropic content blocks, thinking blocks included, that must be sent back
   * unchanged). Only the provider that produced it reads it.
   */
  readonly providerState?: unknown;
}

/**
 * A callable GM tool described to the model.
 * Pre: `parameters` is a JSON-schema object (`{type:"object",properties:{...}}`).
 * Post: none. Throws: never (plain data).
 */
export interface ToolSpec {
  readonly name: string;
  readonly description: string;
  readonly parameters: Record<string, unknown>;
}

/**
 * One model-requested tool invocation.
 * Pre: `arguments` is a JSON object of the tool's parameters.
 * Post: none. Throws: never (plain data).
 */
export interface ToolCall {
  readonly id: string;
  readonly name: string;
  readonly arguments: Record<string, unknown>;
}

/**
 * One completion request.
 * Pre: `messages` is chronological; `maxTokens`/`temperature` (when set) are positive/finite.
 * Post: none. Throws: never (plain data).
 */
export interface CompletionRequest {
  readonly system: string;
  readonly messages: readonly ChatMessage[];
  readonly tools?: readonly ToolSpec[];
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly signal?: AbortSignal;
}

/** Closed set of completion stop reasons shared by all providers. */
export type StopReason = "stop" | "tool_calls" | "max_tokens";

/**
 * One provider completion.
 * Pre: `toolCalls` is non-empty exactly when `stopReason` is `"tool_calls"`.
 * Post: none. Throws: never (plain data).
 */
export interface CompletionResult {
  readonly text: string;
  readonly toolCalls: readonly ToolCall[];
  readonly stopReason: StopReason;
  /** Opaque replay data; the tool loop copies it onto the assistant transcript turn. */
  readonly providerState?: unknown;
}

/**
 * A GM completion backend.
 * Pre: `complete` receives a well-formed request. Post: resolves a CompletionResult
 * (tool calls parsed, never raw). Throws: ProviderHttpError/ProviderParseError on
 * transport or shape failures; the request AbortSignal error on abort.
 */
export interface GmProvider {
  readonly id: ProviderId;
  readonly label: string;
  complete(request: CompletionRequest): Promise<CompletionResult>;
}

/** Injectable fetch (tests pass a stub; production passes nothing and gets global fetch). */
export type FetchFn = typeof fetch;

/**
 * Replaces every occurrence of each secret in `text` with `[REDACTED]`.
 * Pre: `text` may be anything; secrets may be undefined/null/empty (ignored).
 * Post: returned text contains no non-empty secret. Throws: never.
 */
export function redactSecrets(
  text: string,
  secrets: readonly (string | undefined | null)[],
): string {
  let out = text;
  for (const secret of secrets) {
    if (!secret) continue;
    out = out.split(secret).join("[REDACTED]");
  }
  return out;
}

/**
 * Typed transport failure. The message and `body` are secret-scrubbed and truncated.
 * Pre: `body` is raw response text; `secrets` holds any credential that must not leak.
 * Post: `message`/`body` contain no secret and `body` is at most 1000 chars. Throws: never.
 */
export class ProviderHttpError extends Error {
  readonly status: number;
  readonly body: string;
  readonly provider: string;
  constructor(provider: string, status: number, rawBody: string, secrets: readonly (string | undefined | null)[] = []) {
    const body = redactSecrets(rawBody, secrets).slice(0, 1000);
    super(`${provider} request failed with status ${status}: ${body}`);
    this.name = "ProviderHttpError";
    this.provider = provider;
    this.status = status;
    this.body = body;
  }
}

/**
 * Typed response-shape failure (valid HTTP, unusable payload).
 * Pre: `detail` names the missing/malformed field (never includes secrets).
 * Post: none. Throws: never (construction only).
 */
export class ProviderParseError extends Error {
  readonly provider: string;
  constructor(provider: string, detail: string) {
    super(`${provider} returned an unusable response: ${detail}`);
    this.name = "ProviderParseError";
    this.provider = provider;
  }
}
