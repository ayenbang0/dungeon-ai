/**
 * GM memory growth and per-run relevance: the shared store stays bounded, and
 * the current run's memories are not crowded out by past heroes or other runs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { MAX_GUARANTEED_LEGACIES, retrieve } from "../src/memory/retrieve.js";
import { MemoryStore } from "../src/memory/store.js";
import type { MemoryRecord } from "../src/memory/types.js";

const dirs: string[] = [];
const tmp = (): string => {
  const d = mkdtempSync(join(tmpdir(), "dungeon-ai-memlimits-"));
  dirs.push(d);
  return d;
};
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});

let seq = 0;
function rec(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  seq += 1;
  return {
    id: `m-${seq}`,
    kind: "fact",
    subject: "Grayhaven",
    text: "Grayhaven trades in salt.",
    tags: ["gm"],
    importance: 3,
    createdTurn: seq,
    lastUsedTurn: seq,
    runId: "run-a",
    source: "gm",
    ...overrides,
  };
}

describe("memory limits", () => {
  // If this fails: GM notes grow without bound across runs.
  it("evicts other runs' and low-importance records first, never legacies", () => {
    const dir = tmp();
    const store = MemoryStore.open(dir, { maxMemories: 3 });
    store.add(rec({ id: "legacy-1", kind: "legacy", runId: "run-old" }));
    store.add(rec({ id: "old-run", runId: "run-old", importance: 5 }));
    store.add(rec({ id: "low", importance: 1 }));
    store.add(rec({ id: "keep", importance: 4 }));
    store.add(rec({ id: "new", importance: 2 }));
    const ids = store.all().map((r) => r.id).sort();
    // The other run's record goes first, even though it is the most important.
    expect(ids).toEqual(["keep", "legacy-1", "low", "new"]);
    store.add(rec({ id: "newer", importance: 3 }));
    expect(store.all().map((r) => r.id)).not.toContain("low");
    // The cap survives a reopen (the eviction was persisted).
    expect(MemoryStore.open(dir, { maxMemories: 3 }).all()).toHaveLength(4);
  });

  // If this fails: events.jsonl grows forever.
  it("trims the event log to the newest entries", () => {
    const dir = tmp();
    const store = MemoryStore.open(dir, { maxEvents: 10 });
    for (let t = 0; t < 25; t++) store.appendEvent("run-a", t, `event ${t}`);
    const events = MemoryStore.open(dir, { maxEvents: 10 }).events();
    expect(events.length).toBeLessThanOrEqual(10);
    expect(events[events.length - 1]?.text).toBe("event 24");
  });
});

describe("per-run retrieval", () => {
  // If this fails: after a few deaths the Legacy Hall fills the GM prompt and the current run is forgotten.
  it("guarantees only a few legacies", () => {
    const store = MemoryStore.open(tmp());
    for (let i = 0; i < 8; i++) store.add(rec({ id: `legacy-${i}`, kind: "legacy", subject: `Hero ${i}`, text: "died", runId: `run-${i}` }));
    store.add(rec({ id: "here", subject: "Moonwell", text: "The moonwell glows.", runId: "run-now" }));
    const got = retrieve(store, "moonwell", { limit: MAX_GUARANTEED_LEGACIES + 1, runId: "run-now" }).map((r) => r.id);
    expect(got.filter((id) => id.startsWith("legacy-"))).toHaveLength(MAX_GUARANTEED_LEGACIES);
    expect(got).toContain("here");
  });

  // If this fails: another dungeon's NPC facts outrank this run's.
  it("prefers this run's facts over equally relevant ones from other runs", () => {
    const store = MemoryStore.open(tmp());
    store.add(rec({ id: "theirs", subject: "Brother Ash", text: "Brother Ash guards the gate.", runId: "run-old" }));
    store.add(rec({ id: "mine", subject: "Brother Ash", text: "Brother Ash guards the gate.", runId: "run-now" }));
    expect(retrieve(store, "Brother Ash gate", { limit: 2, runId: "run-now" })[0]?.id).toBe("mine");
  });
});
