/**
 * Durable memory storage: plain JSON/JSONL files with atomic writes.
 *
 * One job: keep every memory and event on disk in the OS user data dir so a
 * later process reopens exactly what an earlier one wrote.
 *
 * Contract:
 * - Layout inside `dir`: `memories.json` (array of MemoryRecord, written via
 *   temp file + rename) and `events.jsonl` (one EventEntry per line, appended).
 * - Every mutation of memories persists before returning (durable persist).
 * - A corrupt `memories.json` or a corrupt line in `events.jsonl` is moved
 *   aside to `*.corrupt-<timestamp>` and a `MemoryCorruptionError` is thrown;
 *   the store never silently resets or drops data without telling the caller.
 * Throws: MemoryCorruptionError on quarantined corruption; ZodError on invalid
 * records; Error on duplicate ids and unknown ids.
 */
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, renameSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { EventEntrySchema, MemoryKind, MemoryRecordSchema, type EventEntry, type MemoryRecord } from "./types.js";

/** Thrown when a memory file or log line is corrupt and has been quarantined. Never thrown silently: the bad bytes are preserved at `quarantinedTo`. */
export class MemoryCorruptionError extends Error {
  /** Absolute path of the corrupt file. */
  readonly path: string;
  /** Absolute path the corrupt file (or corrupt lines) were moved aside to. */
  readonly quarantinedTo: string;
  /**
   * Builds the error. Pre: both paths non-empty. Post: name is "MemoryCorruptionError".
   */
  constructor(path: string, quarantinedTo: string, reason: string) {
    super(`corrupt memory data at ${path} (quarantined to ${quarantinedTo}): ${reason}`);
    this.name = "MemoryCorruptionError";
    this.path = path;
    this.quarantinedTo = quarantinedTo;
  }
}

/**
 * Resolves the user data dir. Pre: none. Post: returns DUNGEON_DATA_DIR when set
 * (non-blank), else %LOCALAPPDATA%/dungeon-ai on Windows, else
 * $XDG_DATA_HOME/dungeon-ai, else ~/.local/share/dungeon-ai.
 */
export function resolveDataDir(): string {
  const override = process.env["DUNGEON_DATA_DIR"];
  if (override !== undefined && override.trim() !== "") return override;
  if (process.platform === "win32") {
    const local = process.env["LOCALAPPDATA"];
    if (local !== undefined && local.trim() !== "") return join(local, "dungeon-ai");
    return join(homedir(), "AppData", "Local", "dungeon-ai");
  }
  const xdg = process.env["XDG_DATA_HOME"];
  if (xdg !== undefined && xdg.trim() !== "") return join(xdg, "dungeon-ai");
  return join(homedir(), ".local", "share", "dungeon-ai");
}

/**
 * Creates a fresh unique memory id. Pre: none. Post: returns a non-empty string
 * unique per call (randomUUID).
 */
export function newMemoryId(): string {
  return `mem-${randomUUID()}`;
}

const MEMORIES_FILE = "memories.json";
const EVENTS_FILE = "events.jsonl";

/**
 * Growth limits. The store is shared by every run on this machine, so without
 * caps the GM's notes and the event log would grow forever (and slow retrieval,
 * which scores every record).
 */
export interface MemoryLimits {
  /** Most non-legacy records kept; legacies (past heroes) are never evicted. Default 1000. */
  readonly maxMemories?: number;
  /** Most event-log lines kept; the oldest are dropped first. Default 5000. */
  readonly maxEvents?: number;
}
export const DEFAULT_MAX_MEMORIES = 1000;
export const DEFAULT_MAX_EVENTS = 5000;

/**
 * Writes `data` to `target` atomically via temp file + rename.
 * Pre: parent dir exists. Post: target holds exactly data; no partial file is left behind.
 */
function atomicWriteFile(target: string, data: string): void {
  const digest = createHash("sha256").update(data).digest("hex").slice(0, 12);
  const tmp = `${target}.tmp-${process.pid}-${digest}`;
  writeFileSync(tmp, data, "utf8");
  renameSync(tmp, target);
}

/**
 * Durable store of memories plus the append-only event log.
 * Use MemoryStore.open(dir); all methods are synchronous so a return means persisted.
 */
export class MemoryStore {
  private readonly directory: string;
  private records: Map<string, MemoryRecord>;
  private readonly maxMemories: number;
  private readonly maxEvents: number;
  private eventCount = 0;

  private constructor(directory: string, records: MemoryRecord[], limits: MemoryLimits) {
    this.directory = directory;
    this.records = new Map(records.map((r) => [r.id, r]));
    this.maxMemories = Math.max(1, Math.floor(limits.maxMemories ?? DEFAULT_MAX_MEMORIES));
    this.maxEvents = Math.max(1, Math.floor(limits.maxEvents ?? DEFAULT_MAX_EVENTS));
  }

  /**
   * Opens (creating) `dir` and loads memories + validates the event log.
   * Pre: dir defaults to resolveDataDir() when omitted; limits default to
   * DEFAULT_MAX_MEMORIES / DEFAULT_MAX_EVENTS.
   * Post: returns a store holding every valid record on disk.
   * Throws: MemoryCorruptionError after quarantining corrupt bytes (never silently resets).
   */
  static open(dir: string = resolveDataDir(), limits: MemoryLimits = {}): MemoryStore {
    mkdirSync(dir, { recursive: true });
    const memoriesPath = join(dir, MEMORIES_FILE);
    let records: MemoryRecord[] = [];
    if (existsSync(memoriesPath)) {
      let raw: string;
      try {
        raw = readFileSync(memoriesPath, "utf8");
      } catch (err) {
        throw new MemoryCorruptionError(memoriesPath, memoriesPath, `unreadable: ${(err as Error).message}`);
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch (err) {
        const q = quarantinePath(memoriesPath);
        renameSync(memoriesPath, q);
        throw new MemoryCorruptionError(memoriesPath, q, `invalid JSON: ${(err as Error).message}`);
      }
      if (!Array.isArray(parsed)) {
        const q = quarantinePath(memoriesPath);
        renameSync(memoriesPath, q);
        throw new MemoryCorruptionError(memoriesPath, q, "top-level JSON is not an array");
      }
      const seen = new Set<string>();
      for (let i = 0; i < parsed.length; i++) {
        const result = MemoryRecordSchema.safeParse(parsed[i]);
        if (!result.success) {
          const q = quarantinePath(memoriesPath);
          renameSync(memoriesPath, q);
          throw new MemoryCorruptionError(
            memoriesPath,
            q,
            `entry ${i} fails schema: ${result.error.issues.map((iss) => iss.message).join("; ")}`,
          );
        }
        if (seen.has(result.data.id)) {
          const q = quarantinePath(memoriesPath);
          renameSync(memoriesPath, q);
          throw new MemoryCorruptionError(memoriesPath, q, `duplicate id "${result.data.id}"`);
        }
        seen.add(result.data.id);
        records.push(result.data);
      }
    }
    const store = new MemoryStore(dir, records, limits);
    store.validateEventLog();
    return store;
  }

  /** Absolute directory holding this store's files. */
  get dir(): string {
    return this.directory;
  }

  /**
   * Validates every line of events.jsonl; quarantines bad lines and throws.
   * Pre: none. Post: corrupt lines live in the quarantine file and are gone from events.jsonl.
   * Throws: MemoryCorruptionError when at least one line is corrupt.
   */
  private validateEventLog(): void {
    const eventsPath = join(this.directory, EVENTS_FILE);
    if (!existsSync(eventsPath)) return;
    const raw = readFileSync(eventsPath, "utf8");
    if (raw.trim() === "") return;
    const lines = raw.split("\n");
    this.eventCount = lines.filter((l) => l.trim() !== "").length;
    const bad: string[] = [];
    const good: string[] = [];
    for (const line of lines) {
      if (line.trim() === "") continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        bad.push(line);
        continue;
      }
      if (!EventEntrySchema.safeParse(parsed).success) bad.push(line);
      else good.push(line);
    }
    if (bad.length > 0) {
      const q = quarantinePath(eventsPath);
      writeFileSync(q, bad.join("\n") + "\n", "utf8");
      atomicWriteFile(eventsPath, good.length > 0 ? good.join("\n") + "\n" : "");
      this.eventCount = good.length;
      throw new MemoryCorruptionError(eventsPath, q, `${bad.length} corrupt event line(s)`);
    }
  }

  /** Persists all records atomically. Pre: records valid. Post: memories.json holds them. */
  private save(): void {
    atomicWriteFile(join(this.directory, MEMORIES_FILE), JSON.stringify([...this.records.values()], null, 2));
  }

  /**
   * Adds a record. Pre: record passes MemoryRecordSchema; id unused.
   * Post: record is stored and persisted.
   * Throws: ZodError on invalid record; Error on duplicate id.
   */
  add(record: MemoryRecord): void {
    const parsed = MemoryRecordSchema.parse(record);
    if (this.records.has(parsed.id)) throw new Error(`duplicate memory id: "${parsed.id}"`);
    this.records.set(parsed.id, parsed);
    this.evictOverflow(parsed);
    this.save();
  }

  /**
   * Keeps the non-legacy record count within maxMemories. Evicts, in order:
   * records from other runs than `added`, then lower importance, then least
   * recently used, then oldest inserted. Never evicts legacies or `added`.
   * Pre: `added` is stored. Post: non-legacy count <= maxMemories (in memory; caller saves).
   */
  private evictOverflow(added: MemoryRecord): void {
    const candidates = this.all().filter((r) => r.kind !== "legacy");
    let excess = candidates.length - this.maxMemories;
    if (excess <= 0) return;
    const order = new Map(this.all().map((r, i) => [r.id, i]));
    const victims = candidates
      .filter((r) => r.id !== added.id)
      .sort(
        (a, b) =>
          Number(a.runId === added.runId) - Number(b.runId === added.runId) ||
          a.importance - b.importance ||
          a.lastUsedTurn - b.lastUsedTurn ||
          (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
      );
    for (const victim of victims) {
      if (excess <= 0) break;
      this.records.delete(victim.id);
      excess -= 1;
    }
  }

  /**
   * Patches a record by id. Pre: id exists; patch never contains id.
   * Post: returns the merged record, stored and persisted.
   * Throws: Error on unknown id; ZodError when the merge is invalid.
   */
  update(id: string, patch: Partial<Omit<MemoryRecord, "id">>): MemoryRecord {
    const existing = this.records.get(id);
    if (existing === undefined) throw new Error(`unknown memory id: "${id}"`);
    const merged = MemoryRecordSchema.parse({ ...existing, ...patch, id });
    this.records.set(id, merged);
    this.save();
    return merged;
  }

  /**
   * Deletes a record. Pre: id exists. Post: record is gone and the deletion persisted.
   * Throws: Error on unknown id.
   */
  forget(id: string): void {
    if (!this.records.delete(id)) throw new Error(`unknown memory id: "${id}"`);
    this.save();
  }

  /**
   * Replaces `oldId` with `next`: adds `next` (which must point back via
   * `supersedes: oldId`) and removes the old record.
   * Pre: oldId exists; next is valid; next.supersedes === oldId; next.id unused.
   * Post: old record gone, next stored, both facts persisted.
   * Throws: Error on unknown oldId, duplicate next.id, or a supersedes mismatch; ZodError on invalid next.
   */
  supersede(oldId: string, next: MemoryRecord): void {
    if (!this.records.has(oldId)) throw new Error(`unknown memory id: "${oldId}"`);
    const parsed = MemoryRecordSchema.parse(next);
    if (parsed.supersedes !== oldId) {
      throw new Error(`superseding record must carry supersedes: "${oldId}"`);
    }
    if (parsed.id === oldId) throw new Error(`superseding record must use a new id (got "${oldId}")`);
    if (this.records.has(parsed.id)) throw new Error(`duplicate memory id: "${parsed.id}"`);
    this.records.delete(oldId);
    this.records.set(parsed.id, parsed);
    this.save();
  }

  /** All records in insertion order. Pre: none. Post: returns a fresh array. */
  all(): MemoryRecord[] {
    return [...this.records.values()];
  }

  /** Records of one kind, in insertion order. Pre: kind valid. Post: fresh array. */
  byKind(kind: MemoryKind): MemoryRecord[] {
    return this.all().filter((r) => r.kind === kind);
  }

  /**
   * Records whose subject matches exactly (case-insensitive, trimmed).
   * Pre: none. Post: fresh array in insertion order.
   */
  bySubject(subject: string): MemoryRecord[] {
    const want = subject.trim().toLowerCase();
    return this.all().filter((r) => r.subject.trim().toLowerCase() === want);
  }

  /**
   * Appends one event to events.jsonl. Pre: turn >= 0; text non-empty.
   * Post: the entry is durably appended.
   * Throws: ZodError on invalid entry.
   */
  appendEvent(runId: string, turn: number, text: string): void {
    const entry = EventEntrySchema.parse({ runId, turn, text });
    appendFileSync(join(this.directory, EVENTS_FILE), JSON.stringify(entry) + "\n", "utf8");
    this.eventCount += 1;
    if (this.eventCount > this.maxEvents) {
      // Trim to 80% of the cap so the rewrite happens rarely, not on every append.
      const keep = this.events().slice(-Math.max(1, Math.floor(this.maxEvents * 0.8)));
      atomicWriteFile(join(this.directory, EVENTS_FILE), keep.map((e) => JSON.stringify(e)).join("\n") + "\n");
      this.eventCount = keep.length;
    }
  }

  /**
   * Reads all valid events in file order. Pre: log passes validation (open() enforces it).
   * Post: returns entries in append order. Throws: Error on unreadable file.
   */
  events(): EventEntry[] {
    const eventsPath = join(this.directory, EVENTS_FILE);
    if (!existsSync(eventsPath)) return [];
    const raw = readFileSync(eventsPath, "utf8");
    if (raw.trim() === "") return [];
    const out: EventEntry[] = [];
    for (const line of raw.split("\n")) {
      if (line.trim() === "") continue;
      out.push(EventEntrySchema.parse(JSON.parse(line)));
    }
    return out;
  }

  /**
   * Drops events with turn in [from, through] (inclusive) and rewrites the log atomically.
   * Pre: from <= through. Post: returns the number of removed events.
   * Throws: Error when from > through.
   */
  compactEvents(from: number, through: number): number {
    if (from > through) throw new Error(`invalid turn range: from ${from} > through ${through}`);
    const all = this.events();
    const kept = all.filter((e) => e.turn < from || e.turn > through);
    const removed = all.length - kept.length;
    atomicWriteFile(
      join(this.directory, EVENTS_FILE),
      kept.length > 0 ? kept.map((e) => JSON.stringify(e)).join("\n") + "\n" : "",
    );
    this.eventCount = kept.length;
    return removed;
  }
}

/**
 * Builds a quarantine path `base.corrupt-<timestamp>`.
 * Pre: base non-empty. Post: returns a unique-by-millisecond path.
 */
function quarantinePath(base: string): string {
  return `${base}.corrupt-${Date.now()}`;
}
