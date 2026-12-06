/**
 * Rolling summarization: compact old events into one summary memory.
 *
 * One job: decide when the event log is too long, ask the GM provider to
 * summarize a turn range, and replace the compacted events (plus their
 * per-turn event memories) with a single `source: "summary"` record.
 *
 * Contract:
 * - needsSummary is pure: true when total event chars >= thresholdChars.
 * - buildSummaryRequest is pure: returns {system, user, turnRange} covering
 *   exactly the requested turns in file order.
 * - runSummary calls a structurally-typed `complete(system, user)` function so
 *   this module never imports the providers agent's files.
 * - applySummary writes one kind:"event" source:"summary" record spanning the
 *   range, drops events.jsonl entries in [from, through], and forgets
 *   non-summary kind:"event" memories created in the range; returns the record.
 * Throws: Error on empty ranges, blank summaries, or nothing to compact.
 */
import type { MemoryStore } from "./store.js";
import type { EventEntry, MemoryRecord } from "./types.js";

/** Inclusive turn range. Pre: from <= through, both >= 0. */
export interface TurnRange {
  readonly from: number;
  readonly through: number;
}

/** Provider completion function, typed structurally. Pre: none. Post: resolves the summary text. */
export type CompleteFn = (system: string, user: string) => Promise<string>;

/** Prompt pair for the GM provider plus the range it covers. */
export interface SummaryRequest {
  readonly system: string;
  readonly user: string;
  readonly turnRange: TurnRange;
}

/**
 * Reports whether the log needs summarizing. Pre: thresholdChars >= 0.
 * Post: true exactly when total chars of event texts >= thresholdChars.
 */
export function needsSummary(eventLog: readonly EventEntry[], thresholdChars: number): boolean {
  if (!Number.isInteger(thresholdChars) || thresholdChars < 0) {
    throw new Error(`thresholdChars must be a non-negative int (got ${thresholdChars})`);
  }
  let total = 0;
  for (const e of eventLog) total += e.text.length;
  return total >= thresholdChars;
}

/**
 * Builds the summarization prompt for a turn range.
 * Pre: from <= through; events may extend beyond the range (only in-range ones are used, in order).
 * Post: returns system/user prompts quoting one "Turn N [runId]: text" line per in-range event.
 * Throws: Error when from > through.
 */
export function buildSummaryRequest(
  events: readonly EventEntry[],
  turnRange: TurnRange,
  opts: { readonly maxEvents?: number } = {},
): SummaryRequest {
  if (turnRange.from > turnRange.through) {
    throw new Error(`invalid turn range: from ${turnRange.from} > through ${turnRange.through}`);
  }
  const maxEvents = opts.maxEvents ?? 200;
  const inRange = events
    .filter((e) => e.turn >= turnRange.from && e.turn <= turnRange.through)
    .sort((a, b) => a.turn - b.turn);
  const picked = inRange.slice(0, maxEvents);
  const lines = picked.map((e) => `Turn ${e.turn} [${e.runId}]: ${e.text}`);
  const system =
    "You are the chronicler for a 5e terminal RPG with permadeath always on. " +
    "Summarize the following turn-by-turn events into durable memories: established facts, NPCs met, " +
    "locations visited, quest progress, relationships changed, and player traits shown. " +
    "Be concrete (names, outcomes, numbers). Omit moment-to-moment dice mechanics. " +
    "Reply with plain prose, no memory directives, no code fences.";
  const user =
    `Summarize turns ${turnRange.from} through ${turnRange.through} ` +
    `(${picked.length} of ${inRange.length} events shown):\n` +
    lines.join("\n");
  return { system, user, turnRange: { from: turnRange.from, through: turnRange.through } };
}
/**
 * Builds the request and calls the provider. Pre: complete is a function.
 * Post: resolves the provider's raw summary text (unvalidated here).
 */
export async function runSummary(
  complete: CompleteFn,
  events: readonly EventEntry[],
  turnRange: TurnRange,
): Promise<string> {
  if (typeof complete !== "function") throw new Error("complete must be a function");
  const req = buildSummaryRequest(events, turnRange);
  return complete(req.system, req.user);
}

/**
 * Writes the summary record and compacts everything it covers.
 * Pre: summaryText non-blank; from <= through; at least one event or event-memory in range.
 * Post: returns the new record (kind "event", source "summary", createdTurn/lastUsedTurn = through,
 * runId = most common runId of compacted events, falling back to "unknown-run"); events in range
 * removed from the log; non-summary kind:"event" memories created in range forgotten.
 * Throws: Error on blank summaries, bad ranges, or empty ranges (nothing to compact).
 */
export function applySummary(store: MemoryStore, summaryText: string, turnRange: TurnRange): MemoryRecord {
  const text = summaryText.trim();
  if (text === "") throw new Error("summaryText must be non-blank");
  if (turnRange.from > turnRange.through) {
    throw new Error(`invalid turn range: from ${turnRange.from} > through ${turnRange.through}`);
  }
  const inRange = store.events().filter((e) => e.turn >= turnRange.from && e.turn <= turnRange.through);
  const oldEventMemories = store
    .all()
    .filter(
      (r) =>
        r.kind === "event" &&
        r.source !== "summary" &&
        r.createdTurn >= turnRange.from &&
        r.createdTurn <= turnRange.through,
    );
  if (inRange.length === 0 && oldEventMemories.length === 0) {
    throw new Error(`nothing to compact in turns ${turnRange.from}..${turnRange.through}`);
  }
  const runCounts = new Map<string, number>();
  for (const e of inRange) runCounts.set(e.runId, (runCounts.get(e.runId) ?? 0) + 1);
  let runId = "unknown-run";
  let best = 0;
  for (const [id, count] of runCounts) {
    if (count > best || (count === best && id < runId)) {
      runId = id;
      best = count;
    }
  }
  const base = `summary-turns-${turnRange.from}-${turnRange.through}`;
  let id = base;
  for (let n = 2; store.all().some((r) => r.id === id); n++) id = `${base}-${n}`;
  const record: MemoryRecord = {
    id,
    kind: "event",
    subject: `Summary of turns ${turnRange.from}..${turnRange.through}`,
    text,
    tags: ["summary"],
    importance: 3,
    createdTurn: turnRange.through,
    lastUsedTurn: turnRange.through,
    runId,
    source: "summary",
  };
  store.add(record);
  for (const old of oldEventMemories) store.forget(old.id);
  store.compactEvents(turnRange.from, turnRange.through);
  return record;
}
