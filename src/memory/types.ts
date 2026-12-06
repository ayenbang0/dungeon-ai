/**
 * Persistent long-term memory record shapes for the AI GM.
 *
 * One job: define, in zod, the exact JSON shape of every memory the GM may
 * remember across sessions so the store, retrieval, summarizer and directive
 * parser all agree on it.
 *
 * Contract:
 * - `MemoryKind` is closed: only the listed kinds validate.
 * - `MemoryRecord.id` is a non-empty unique string within a store.
 * - `importance` is an integer 1-5 (5 = campaign-defining).
 * - `createdTurn`/`lastUsedTurn` are non-negative integers; lastUsedTurn >= createdTurn is expected but not enforced.
 * Throws: `MemoryRecordSchema.parse` throws a ZodError on any violation (crash early, never coerce).
 */
import { z } from "zod";

/** Closed set of memory kinds. Pre: fixed list. Post: only these strings validate. */
export const MemoryKind = z.enum([
  "fact",
  "npc",
  "location",
  "quest",
  "relationship",
  "event",
  "player-trait",
  "world-state",
  "legacy",
]);
/** Closed set of memory kinds. */
export type MemoryKind = z.infer<typeof MemoryKind>;

/** Where a memory came from. Pre: fixed list. Post: only these strings validate. */
export const MemorySource = z.enum(["engine", "gm", "summary"]);
/** Where a memory came from. */
export type MemorySource = z.infer<typeof MemorySource>;

/**
 * A single durable memory.
 * Pre: id/subject/text non-empty; importance 1-5; turns >= 0.
 * Post: a self-contained fact the GM can be reminded of in a later session.
 */
export const MemoryRecordSchema = z.object({
  id: z.string().min(1),
  kind: MemoryKind,
  subject: z.string().min(1),
  text: z.string().min(1),
  tags: z.array(z.string()),
  importance: z.number().int().min(1).max(5),
  createdTurn: z.number().int().min(0),
  lastUsedTurn: z.number().int().min(0),
  runId: z.string().min(1),
  source: MemorySource,
  supersedes: z.string().min(1).optional(),
});
/** A single durable memory. */
export type MemoryRecord = z.infer<typeof MemoryRecordSchema>;

/**
 * One entry of the append-only event log that feeds rolling summarization.
 * Pre: turn >= 0; text non-empty.
 * Post: a timestamped (by turn) observation waiting to be summarized.
 */
export const EventEntrySchema = z.object({
  turn: z.number().int().min(0),
  runId: z.string().min(1),
  text: z.string().min(1),
});
/** One entry of the append-only event log. */
export type EventEntry = z.infer<typeof EventEntrySchema>;
