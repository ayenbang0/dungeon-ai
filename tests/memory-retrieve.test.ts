import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { formatRecordLine, renderForPrompt, retrieve } from "../src/memory/retrieve.js";
import { MemoryStore } from "../src/memory/store.js";
import type { MemoryRecord } from "../src/memory/types.js";

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "dungeon-memory-retrieve-"));
}

let seq = 0;
function makeRecord(overrides: Partial<MemoryRecord> = {}): MemoryRecord {
  seq++;
  return {
    id: `rec-${seq}`,
    kind: "fact",
    subject: "Grayhaven",
    text: "Grayhaven trades in salt and secrets.",
    tags: ["town"],
    importance: 2,
    createdTurn: 1,
    lastUsedTurn: 1,
    runId: "run-1",
    source: "engine",
    ...overrides,
  };
}

function filledStore(records: MemoryRecord[]): MemoryStore {
  const store = MemoryStore.open(tmpDir());
  for (const r of records) store.add(r);
  return store;
}

describe("retrieve ranking", () => {
  // If this fails: term matching is broken (relevant memories lose to noise)
  it("ranks the topically relevant record first", () => {
    const store = filledStore([
      makeRecord({ id: "dragon", subject: "Red dragon", text: "A red dragon nests in the volcanic crypt.", importance: 1, lastUsedTurn: 0 }),
      makeRecord({ id: "noise", subject: "Turnip prices", text: "Turnip prices rose at the market fair.", importance: 5, lastUsedTurn: 50 }),
    ]);
    const top = retrieve(store, "red dragon crypt", { currentTurn: 50 });
    expect(top[0]?.id).toBe("dragon");
  });

  // If this fails: the importance boost is missing or inverted
  it("prefers the more important of two equally relevant records", () => {
    const store = filledStore([
      makeRecord({ id: "low", subject: "Salt vault", text: "The salt vault lies under Grayhaven.", importance: 1 }),
      makeRecord({ id: "high", subject: "Salt vault", text: "The salt vault lies under Grayhaven.", importance: 5 }),
    ]);
    expect(retrieve(store, "salt vault under Grayhaven").map((r) => r.id)[0]).toBe("high");
  });

  // If this fails: recency has no effect and the GM gets reminded of stale facts
  it("prefers the more recently used of two equally relevant records", () => {
    const store = filledStore([
      makeRecord({ id: "stale", subject: "Salt vault", text: "The salt vault lies under Grayhaven.", importance: 2, lastUsedTurn: 1 }),
      makeRecord({ id: "fresh", subject: "Salt vault", text: "The salt vault lies under Grayhaven.", importance: 2, lastUsedTurn: 9 }),
    ]);
    const ranked = retrieve(store, "salt vault Grayhaven", { currentTurn: 10 });
    expect(ranked.map((r) => r.id).slice(0, 2)).toEqual(["fresh", "stale"]);
  });

  // If this fails: ties order by insertion or hash instead of id (flaky prompts)
  it("breaks exact ties deterministically by id", () => {
    const mk = (id: string) =>
      makeRecord({ id, subject: "Salt vault", text: "The salt vault lies under Grayhaven.", importance: 2, lastUsedTurn: 3 });
    const store = filledStore([mk("b"), mk("a")]);
    expect(retrieve(store, "salt vault Grayhaven").map((r) => r.id)).toEqual(["a", "b"]);
    expect(retrieve(store, "salt vault Grayhaven").map((r) => r.id)).toEqual(["a", "b"]);
  });

  // If this fails: dead heroes are forgotten (permadeath recall is the point)
  it("guarantees legacy records even with zero term overlap", () => {
    const store = filledStore([
      makeRecord({ id: "f1", subject: "Salt vault", text: "The salt vault lies under Grayhaven." }),
      makeRecord({ id: "f2", subject: "Salt prices", text: "Salt prices follow the Grayhaven vaults." }),
      makeRecord({ id: "hero", kind: "legacy", subject: "Kael", text: "Kael the bard died to a mimic.", runId: "run-0" }),
    ]);
    const ranked = retrieve(store, "salt vault Grayhaven", { limit: 2 });
    expect(ranked.map((r) => r.id)).toContain("hero");
    expect(ranked).toHaveLength(2);
    expect(retrieve(store, "salt vault Grayhaven", { limit: 1 })[0]?.id).toBe("hero");
  });

  // If this fails: current-run quests and world state drop out of the prompt
  it("guarantees same-run quest/world-state records, not other runs'", () => {
    const store = filledStore([
      makeRecord({ id: "f1", subject: "Salt vault", text: "The salt vault lies under Grayhaven." }),
      makeRecord({ id: "mine", kind: "quest", subject: "Moon shard", text: "Zither dreams in indigo.", runId: "run-9" }),
      makeRecord({ id: "other", kind: "quest", subject: "Old oath", text: "Quixotic zephyrs wander.", runId: "run-1" }),
    ]);
    const ranked = retrieve(store, "salt vault Grayhaven", { limit: 2, runId: "run-9" });
    expect(ranked.map((r) => r.id)).toEqual(["mine", "f1"]);
  });

  // If this fails: limit is ignored and the prompt blows past its budget
  it("respects the limit", () => {
    const store = MemoryStore.open(tmpDir());
    for (let i = 0; i < 5; i++) store.add(makeRecord({ id: `r${i}`, text: `Grayhaven salt vault ${i}` }));
    expect(retrieve(store, "Grayhaven", { limit: 3 })).toHaveLength(3);
  });

  // If this fails: bad options silently produce garbage rankings
  it("rejects invalid options", () => {
    const store = filledStore([makeRecord({ id: "x" })]);
    expect(() => retrieve(store, "q", { limit: 0 })).toThrow(/limit/);
    expect(() => retrieve(store, "q", { currentTurn: -1 })).toThrow(/currentTurn/);
  });
});

describe("renderForPrompt", () => {
  // If this fails: prompt blocks exceed the token/char budget
  it("respects exact budget boundaries", () => {
    const records = [
      makeRecord({ id: "a", kind: "npc", subject: "Eldrin", text: "Eldrin keeps the lighthouse.", tags: [] }),
      makeRecord({ id: "b", kind: "fact", subject: "Tide", text: "High tide at dusk.", tags: ["sea"] }),
    ];
    const full = records.map(formatRecordLine).join("\n");
    expect(renderForPrompt(records, full.length)).toBe(full);
    expect(renderForPrompt(records, full.length + 1)).toBe(full);
    const firstLine = formatRecordLine(records[0] as MemoryRecord);
    expect(renderForPrompt(records, full.length - 1)).toBe(firstLine);
    expect(renderForPrompt(records, firstLine.length - 1)).toBe("");
  });

  // If this fails: degenerate inputs render junk into the prompt
  it("returns empty for empty records or non-positive budgets", () => {
    expect(renderForPrompt([], 100)).toBe("");
    expect(renderForPrompt([makeRecord({})], 0)).toBe("");
    expect(renderForPrompt([makeRecord({})], -5)).toBe("");
  });
});
