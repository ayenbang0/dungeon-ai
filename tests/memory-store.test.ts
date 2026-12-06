import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { MemoryCorruptionError, MemoryStore, resolveDataDir } from "../src/memory/store.js";
import type { MemoryRecord } from "../src/memory/types.js";

function tmpDir(): string {
  return mkdtempSync(join(tmpdir(), "dungeon-memory-store-"));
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

describe("MemoryStore persistence", () => {
  // If this fails: memories do not survive a process restart
  it("roundtrips records and events across reopen", () => {
    const dir = tmpDir();
    const store = MemoryStore.open(dir);
    store.add(makeRecord({ id: "a" }));
    store.add(makeRecord({ id: "b", kind: "npc", subject: "Eldrin" }));
    store.appendEvent("run-1", 1, "Party entered Grayhaven.");
    store.appendEvent("run-1", 2, "Eldrin offered the map.");

    const reopened = MemoryStore.open(dir);
    expect(reopened.all().map((r) => r.id)).toEqual(["a", "b"]);
    expect(reopened.byKind("npc").map((r) => r.id)).toEqual(["b"]);
    expect(reopened.bySubject("  eldrin ").map((r) => r.id)).toEqual(["b"]);
    expect(reopened.events().map((e) => e.text)).toEqual([
      "Party entered Grayhaven.",
      "Eldrin offered the map.",
    ]);
  });

  // If this fails: duplicate ids silently overwrite history
  it("rejects duplicate ids", () => {
    const store = MemoryStore.open(tmpDir());
    store.add(makeRecord({ id: "dup" }));
    expect(() => store.add(makeRecord({ id: "dup" }))).toThrow(/duplicate/);
  });

  // If this fails: updates can corrupt the schema or lose the id
  it("updates, forgets, and rejects unknown ids", () => {
    const store = MemoryStore.open(tmpDir());
    store.add(makeRecord({ id: "u", text: "old" }));
    const updated = store.update("u", { text: "new", importance: 5 });
    expect(updated.text).toBe("new");
    expect(updated.id).toBe("u");
    expect(() => store.update("nope", { text: "x" })).toThrow(/unknown/);
    store.forget("u");
    expect(store.all()).toEqual([]);
    expect(() => store.forget("u")).toThrow(/unknown/);
    expect(() => store.update("u", { importance: 99 })).toThrow();
  });
});

describe("MemoryStore corruption", () => {
  // If this fails: a corrupt memories file silently resets the campaign
  it("quarantines corrupt memories.json and throws MemoryCorruptionError", () => {
    const dir = tmpDir();
    MemoryStore.open(dir);
    writeFileSync(join(dir, "memories.json"), "{ not json", "utf8");
    let err: unknown;
    try {
      MemoryStore.open(dir);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(MemoryCorruptionError);
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith("memories.json.corrupt-"))).toBe(true);
    expect(existsSync(join(dir, "memories.json"))).toBe(false);
  });

  // If this fails: one bad log line destroys the whole event history
  it("quarantines corrupt event lines and keeps the good ones", () => {
    const dir = tmpDir();
    MemoryStore.open(dir);
    writeFileSync(
      join(dir, "events.jsonl"),
      '{"turn":1,"runId":"r","text":"good"}\n{bad line}\n{"turn":2,"runId":"r","text":42}\n',
      "utf8",
    );
    let err: unknown;
    try {
      MemoryStore.open(dir);
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(MemoryCorruptionError);
    const files = readdirSync(dir);
    expect(files.some((f) => f.startsWith("events.jsonl.corrupt-"))).toBe(true);
    const reopened = MemoryStore.open(dir);
    expect(reopened.events().map((e) => e.text)).toEqual(["good"]);
  });

  // If this fails: schema-invalid entries pass as real memories
  it("quarantines schema-invalid entries", () => {
    const dir = tmpDir();
    MemoryStore.open(dir);
    writeFileSync(join(dir, "memories.json"), JSON.stringify([{ id: "x" }]), "utf8");
    expect(() => MemoryStore.open(dir)).toThrow(MemoryCorruptionError);
    const quarantined = readdirSync(dir).find((f) => f.startsWith("memories.json.corrupt-"));
    expect(quarantined).toBeDefined();
    expect(readFileSync(join(dir, quarantined as string), "utf8")).toContain('"id":"x"');
  });
});

describe("MemoryStore supersede", () => {
  // If this fails: corrected facts leave stale copies behind (or lose the link)
  it("replaces the old record and keeps the supersedes pointer", () => {
    const store = MemoryStore.open(tmpDir());
    store.add(makeRecord({ id: "old", text: "The vault is empty." }));
    store.supersede("old", makeRecord({ id: "new", text: "The vault hides a dragon.", supersedes: "old" }));
    expect(store.all().map((r) => r.id)).toEqual(["new"]);
    expect(store.all()[0]?.supersedes).toBe("old");
    const reopened = MemoryStore.open(store.dir);
    expect(reopened.all().map((r) => r.id)).toEqual(["new"]);
  });

  // If this fails: unrelated records can claim to supersede anything
  it("rejects mismatched supersedes, unknown ids, and id reuse", () => {
    const store = MemoryStore.open(tmpDir());
    store.add(makeRecord({ id: "old" }));
    expect(() => store.supersede("old", makeRecord({ id: "n1" }))).toThrow(/supersedes/);
    expect(() => store.supersede("ghost", makeRecord({ id: "n2", supersedes: "ghost" }))).toThrow(/unknown/);
    expect(() => store.supersede("old", makeRecord({ id: "old", supersedes: "old" }))).toThrow(/new id/);
  });
});

describe("resolveDataDir", () => {
  // If this fails: tests cannot isolate the data dir from real user data
  it("honors DUNGEON_DATA_DIR over the OS default", () => {
    const prev = process.env["DUNGEON_DATA_DIR"];
    process.env["DUNGEON_DATA_DIR"] = join(tmpDir(), "custom");
    try {
      expect(resolveDataDir()).toBe(process.env["DUNGEON_DATA_DIR"]);
    } finally {
      if (prev === undefined) delete process.env["DUNGEON_DATA_DIR"];
      else process.env["DUNGEON_DATA_DIR"] = prev;
    }
  });

  // If this fails: the OS default path is empty or blank
  it("falls back to a non-empty OS path", () => {
    const prev = process.env["DUNGEON_DATA_DIR"];
    delete process.env["DUNGEON_DATA_DIR"];
    try {
      expect(resolveDataDir().length).toBeGreaterThan(0);
    } finally {
      if (prev !== undefined) process.env["DUNGEON_DATA_DIR"] = prev;
    }
  });
});
