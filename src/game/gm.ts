/**
 * The game master: turns engine events into narration through a `GmProvider`, grounded in long-term memory.
 *
 * One job: given a beat (what just happened), ask the provider for 1-3 sentences of narration, apply any ```memory directives
 * it emits to the store, and return the clean prose. Never decides outcomes (the engine does) and never throws on provider failure:
 * a failed call degrades to the engine's own text so the game keeps playing.
 */
import { type GmProvider, runToolLoop } from "../ai/index.js";
import { type MemoryStore, applySummary, needsSummary, parseMemoryDirectives, recordDeath, renderForPrompt, retrieve, runSummary } from "../memory/index.js";
import { newMemoryId } from "../memory/store.js";
import { type Run, hero } from "./run.js";

export const GM_SYSTEM = [
  "You are the dungeon master of a terse 5e dungeon crawl played in a terminal.",
  "The engine has ALREADY decided every roll and outcome; you only narrate what the beat says happened. Never invent damage, loot, or deaths.",
  "Reply with 1-3 vivid sentences, no lists, no markdown headings. Use remembered facts for continuity when relevant.",
  "To save something worth remembering across runs, append a fenced block exactly like:",
  "```memory",
  '{"remember":[{"kind":"fact","subject":"Name","text":"One sentence.","tags":["tag"],"importance":3}],"forget":[]}',
  "```",
  "Kinds: fact, npc, location, quest, relationship, event, player-trait, world-state. Importance 1-5. Omit the block when nothing is worth saving.",
].join("\n");

/** Result of one narration attempt: the text to show and, when the provider failed, why (for the status line). */
export interface Narration { readonly text: string; readonly error?: string }

/** Cap on remembered context placed in the prompt. */
const MEMORY_CHARS = 1500;

/**
 * Narrates one beat. Pre: `beat` non-blank. Post: returns the cleaned narration; memory directives are applied to `store`.
 * Provider errors and malformed directives never throw: the beat itself is returned (with `error` set).
 */
export async function narrate(provider: GmProvider, store: MemoryStore, run: Run, beat: string, signal?: AbortSignal): Promise<Narration> {
  if (beat.trim() === "") throw new Error("narrate needs a non-blank beat");
  const ch = hero(run);
  const context = renderForPrompt(retrieve(store, `${beat} ${ch.name} ${ch.className}`, { limit: 6, runId: run.runId, currentTurn: run.turn }), MEMORY_CHARS);
  const state = `Hero: ${ch.name}, level ${ch.level} ${ch.raceName} ${ch.className} (${ch.hp.current}/${ch.hp.max} HP). Dungeon depth ${run.depth}.`;
  const user = `${context ? `Remembered:\n${context}\n\n` : ""}${state}\nBeat: ${beat}`;
  store.appendEvent(run.runId, run.turn, beat);
  try {
    const result = await runToolLoop({
      provider, system: GM_SYSTEM, messages: [{ role: "user", content: user }],
      executeTool: async (call) => `unknown tool ${call.name}`, maxRounds: 2, maxTokens: 400, signal,
    });
    return { text: applyDirectives(store, run, result.text, beat) };
  } catch (e) {
    if (signal?.aborted) throw e;
    return { text: beat, error: (e as Error).message };
  }
}

/** Strips ```memory blocks, stores each remembered fact, and returns the prose. A malformed block is dropped (prose kept). */
function applyDirectives(store: MemoryStore, run: Run, gmText: string, fallback: string): string {
  let parsed;
  try { parsed = parseMemoryDirectives(gmText); } catch { return gmText.replace(/```memory[\s\S]*?```/g, "").trim() || fallback; }
  for (const r of parsed.remember) {
    store.add({
      id: newMemoryId(), kind: r.kind, subject: r.subject, text: r.text, tags: [...r.tags], importance: r.importance,
      createdTurn: run.turn, lastUsedTurn: run.turn, runId: run.runId, source: "gm",
    });
  }
  for (const id of parsed.forget) {
    try { store.forget(id); } catch { /* the GM named an id that no longer exists: nothing to forget */ }
  }
  return parsed.text || fallback;
}

/** Event-log size (characters) that triggers rolling summarization. */
export const SUMMARY_THRESHOLD_CHARS = 6000;
/** Most recent turns kept as raw events when summarizing. */
const KEEP_RECENT_TURNS = 5;

/**
 * Compacts old events into one summary memory when the log is long. Post: returns true when a summary was written.
 * Provider failures propagate to the caller (who decides to ignore them: summarization is best effort).
 */
export async function maybeSummarize(provider: GmProvider, store: MemoryStore, signal?: AbortSignal): Promise<boolean> {
  const events = store.events();
  if (!needsSummary(events, SUMMARY_THRESHOLD_CHARS)) return false;
  const turns = events.map((e) => e.turn);
  const range = { from: Math.min(...turns), through: Math.max(...turns) - KEEP_RECENT_TURNS };
  if (range.through < range.from) return false;
  const text = await runSummary(async (system, user) => (await provider.complete({ system, messages: [{ role: "user", content: user }], maxTokens: 600, signal })).text, events, range);
  if (text.trim() === "") return false;
  applySummary(store, text, range);
  return true;
}

/** Writes the fallen hero into long-term memory so later runs can mention them. Pre: `run.ending` is set. */
export function recordLegacy(store: MemoryStore, run: Run): void {
  if (!run.ending) throw new Error("the run has not ended");
  const ch = hero(run);
  recordDeath(store, {
    characterName: ch.name, className: ch.className, race: ch.raceName, level: ch.level, causeOfDeath: run.ending.cause,
    deeds: run.deeds.slice(-8), runId: run.runId, turn: run.ending.turn,
  });
}
