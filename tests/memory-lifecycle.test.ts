import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { listLegacies, recordDeath } from "../src/memory/legacy.js";
import { MemoryStore } from "../src/memory/store.js";
import { applySummary, buildSummaryRequest, needsSummary, runSummary } from "../src/memory/summarize.js";
import type { EventEntry, MemoryRecord } from "../src/memory/types.js";

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "dungeon-memory-lifecycle-"));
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

function seedEvents(store: MemoryStore, runId = "run-1"): void {
  store.appendEvent(runId, 1, "Party entered Grayhaven.");
  store.appendEvent(runId, 2, "Eldrin offered the map.");
  store.appendEvent(runId, 3, "The vault door sealed shut.");
  store.appendEvent(runId, 4, "Rested at the lighthouse.");
  store.appendEvent(runId, 5, "Set sail at dawn.");
}

describe("needsSummary", () => {
  const log: EventEntry[] = [
    { turn: 1, runId: "r", text: "abc" },
    { turn: 2, runId: "r", text: "de" },
  ];

  // If this fails: tiny logs trigger wasteful summarizations (or huge ones never do)
  it("compares total chars against the threshold", () => {
    expect(needsSummary(log, 6)).toBe(false);
    expect(needsSummary(log, 5)).toBe(true);
    expect(needsSummary([], 1)).toBe(false);
    expect(needsSummary([], 0)).toBe(true);
  });

  // If this fails: negative thresholds silently pass everything
  it("rejects negative thresholds", () => {
    expect(() => needsSummary(log, -1)).toThrow(/threshold/);
  });
});

describe("buildSummaryRequest / runSummary", () => {
  // If this fails: the provider summarizes the wrong turns or out of order
  it("covers exactly the requested range in turn order", () => {
    const events: EventEntry[] = [
      { turn: 3, runId: "r", text: "third" },
      { turn: 1, runId: "r", text: "first" },
      { turn: 9, runId: "r", text: "ninth" },
    ];
    const req = buildSummaryRequest(events, { from: 1, through: 3 });
    expect(req.turnRange).toEqual({ from: 1, through: 3 });
    expect(req.user).toContain("Turn 1 [r]: first");
    expect(req.user).toContain("Turn 3 [r]: third");
    expect(req.user).not.toContain("ninth");
    expect(req.user.indexOf("Turn 1")).toBeLessThan(req.user.indexOf("Turn 3"));
    expect(req.system.length).toBeGreaterThan(0);
  });

  // If this fails: range validation is missing and empty prompts go out
  it("rejects inverted ranges", () => {
    expect(() => buildSummaryRequest([], { from: 4, through: 2 })).toThrow(/range/);
  });

  // If this fails: the provider boundary passes the wrong args or is skipped
  it("runSummary forwards system and user to complete", async () => {
    const seen: string[] = [];
    const text = await runSummary(
      async (system, user) => {
        seen.push(system, user);
        return "Salient deeds.";
      },
      [{ turn: 1, runId: "r", text: "fought the mimic" }],
      { from: 1, through: 1 },
    );
    expect(text).toBe("Salient deeds.");
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain("mimic");
  });
});

describe("applySummary", () => {
  // If this fails: compaction loses events or leaves the log unsummarized
  it("writes a summary record, drops in-range events and event memories", () => {
    const store = MemoryStore.open(tmpDir());
    seedEvents(store);
    store.add(makeRecord({ id: "e1", kind: "event", text: "door slammed", createdTurn: 2, source: "engine" }));
    store.add(makeRecord({ id: "keep", kind: "fact", text: "Grayhaven stands.", createdTurn: 2 }));

    const record = applySummary(store, "  The party entered Grayhaven and got trapped. ", { from: 1, through: 3 });
    expect(record.source).toBe("summary");
    expect(record.kind).toBe("event");
    expect(record.text).toBe("The party entered Grayhaven and got trapped.");
    expect(record.createdTurn).toBe(3);
    expect(record.runId).toBe("run-1");
    expect(store.events().map((e) => e.turn)).toEqual([4, 5]);
    expect(store.all().map((r) => r.id).sort()).toEqual(["keep", record.id]);
    expect(MemoryStore.open(store.dir).byKind("event").map((r) => r.id)).toEqual([record.id]);
  });

  // If this fails: repeat compactions collide on ids or silently overwrite
  it("suffixes the id when the range is summarized twice", () => {
    const store = MemoryStore.open(tmpDir());
    seedEvents(store);
    const first = applySummary(store, "first pass", { from: 1, through: 3 });
    expect(first.id).toBe("summary-turns-1-3");
    seedEvents(store);
    const second = applySummary(store, "second pass", { from: 1, through: 3 });
    expect(second.id).toBe("summary-turns-1-3-2");
  });

  // If this fails: blank text, bad ranges, or empty ranges corrupt the archive
  it("rejects blank summaries, bad ranges, and empty ranges", () => {
    const store = MemoryStore.open(tmpDir());
    seedEvents(store);
    expect(() => applySummary(store, "   ", { from: 1, through: 2 })).toThrow(/non-blank/);
    expect(() => applySummary(store, "ok", { from: 3, through: 1 })).toThrow(/range/);
    expect(() => applySummary(store, "ok", { from: 40, through: 50 })).toThrow(/nothing to compact/);
  });
});

describe("recordDeath / listLegacies", () => {
  // If this fails: dead heroes leave no memory for the GM to recall
  it("records a death as a legacy memory", () => {
    const store = MemoryStore.open(tmpDir());
    const record = recordDeath(store, {
      characterName: "Kael",
      className: "Bard",
      race: "Elf",
      level: 6,
      causeOfDeath: "eaten by a mimic",
      deeds: ["freed Grayhaven", "sang to the dragon"],
      runId: "run-7",
      turn: 42,
    });
    expect(record.kind).toBe("legacy");
    expect(record.subject).toBe("Kael");
    expect(record.source).toBe("engine");
    expect(record.importance).toBe(4);
    expect(record.text).toContain("mimic");
    expect(record.text).toContain("freed Grayhaven");
    expect(listLegacies(store).map((r) => r.id)).toEqual([record.id]);
    expect(MemoryStore.open(store.dir).byKind("legacy")).toHaveLength(1);
  });

  // If this fails: high-level heroes are remembered as vividly as novices
  it("scales importance with level", () => {
    const store = MemoryStore.open(tmpDir());
    const novice = recordDeath(store, {
      characterName: "Pip", className: "Rogue", race: "Halfling", level: 2,
      causeOfDeath: "a long fall", deeds: [], runId: "run-1", turn: 3,
    });
    const legend = recordDeath(store, {
      characterName: "Mira", className: "Wizard", race: "Human", level: 12,
      causeOfDeath: "the lich's wrath", deeds: ["closed the rift"], runId: "run-2", turn: 90,
    });
    expect(novice.importance).toBe(3);
    expect(legend.importance).toBe(5);
    expect(novice.text).toContain("no deeds recorded");
  });

  // If this fails: the graveyard lists heroes out of order (or drops them)
  it("lists legacies oldest-first and ignores other kinds", () => {
    const store = MemoryStore.open(tmpDir());
    store.add(makeRecord({ id: "fact", text: "not a hero" }));
    const die = (name: string, turn: number, runId: string) =>
      recordDeath(store, {
        characterName: name, className: "Fighter", race: "Dwarf", level: 4,
        causeOfDeath: "goblins", deeds: [], runId, turn,
      });
    const late = die("Zed", 20, "run-b");
    const early = die("Alf", 5, "run-a");
    expect(listLegacies(store).map((r) => r.id)).toEqual([early.id, late.id]);
  });

  // If this fails: invalid deaths write junk (or crash later instead of now)
  it("rejects invalid death info", () => {
    const store = MemoryStore.open(tmpDir());
    const base = {
      characterName: "Kael", className: "Bard", race: "Elf", level: 3,
      causeOfDeath: "mimic", deeds: [] as string[], runId: "run-1", turn: 1,
    };
    expect(() => recordDeath(store, { ...base, characterName: " " })).toThrow(/characterName/);
    expect(() => recordDeath(store, { ...base, level: 0 })).toThrow(/level/);
    expect(() => recordDeath(store, { ...base, causeOfDeath: "" })).toThrow(/causeOfDeath/);
    expect(store.byKind("legacy")).toHaveLength(0);
  });
});
