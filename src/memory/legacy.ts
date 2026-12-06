/**
 * Permadeath legacies: the GM remembers dead heroes across runs.
 *
 * One job: turn a character death into a durable `legacy` memory (and list
 * past heroes) so the GM can recall previous adventurers in later runs.
 *
 * Contract:
 * - recordDeath validates its input, writes one kind:"legacy" source:"engine"
 *   record with subject = character name, and returns it.
 * - importance scales with level: 3 below 5, 4 at 5-8, 5 at 9+.
 * - ids are `legacy-<runId>-<slug>` with a numeric suffix on collision.
 * - listLegacies returns every legacy record oldest-first (createdTurn, then id).
 * Throws: Error on blank names/cause, level < 1, non-int level, negative turn, or non-array deeds.
 */
import type { MemoryStore } from "./store.js";
import type { MemoryRecord } from "./types.js";

/** Input for recording a death. All strings must be non-blank; deeds may be empty. */
export interface DeathInfo {
  readonly characterName: string;
  readonly className: string;
  readonly race: string;
  readonly level: number;
  readonly causeOfDeath: string;
  readonly deeds: readonly string[];
  readonly runId: string;
  readonly turn: number;
}

/**
 * Slugs a name for id use. Pre: any string. Post: lowercase alphanumerics
 * joined by dashes, or "nameless" when nothing survives.
 */
function slug(name: string): string {
  const s = name
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 0)
    .join("-");
  return s === "" ? "nameless" : s;
}

/**
 * Records a hero's death as a legacy memory.
 * Pre: names/class/race/cause/runId non-blank; level int >= 1; turn int >= 0; deeds an array.
 * Post: returns the stored record; subject is the character name and the text
 * names level, race, class, cause of death, and deeds.
 * Throws: Error on any invalid field.
 */
export function recordDeath(store: MemoryStore, info: DeathInfo): MemoryRecord {
  for (const [label, value] of [
    ["characterName", info.characterName],
    ["className", info.className],
    ["race", info.race],
    ["causeOfDeath", info.causeOfDeath],
    ["runId", info.runId],
  ] as const) {
    if (typeof value !== "string" || value.trim() === "") throw new Error(`${label} must be non-blank`);
  }
  if (!Number.isInteger(info.level) || info.level < 1) {
    throw new Error(`level must be an int >= 1 (got ${info.level})`);
  }
  if (!Number.isInteger(info.turn) || info.turn < 0) {
    throw new Error(`turn must be a non-negative int (got ${info.turn})`);
  }
  if (!Array.isArray(info.deeds)) throw new Error("deeds must be an array");
  const deeds = info.deeds.filter((d) => typeof d === "string" && d.trim() !== "");
  const deedsText = deeds.length > 0 ? deeds.map((d) => d.trim()).join("; ") : "no deeds recorded";
  const base = `legacy-${slug(info.runId)}-${slug(info.characterName)}`;
  let id = base;
  const taken = new Set(store.all().map((r) => r.id));
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  const record: MemoryRecord = {
    id,
    kind: "legacy",
    subject: info.characterName.trim(),
    text:
      `${info.characterName.trim()}, a level ${info.level} ${info.race.trim()} ${info.className.trim()}, ` +
      `died on turn ${info.turn}: ${info.causeOfDeath.trim()} Deeds: ${deedsText}.`,
    tags: ["legacy", "death", info.className.trim().toLowerCase(), info.race.trim().toLowerCase()],
    importance: info.level >= 9 ? 5 : info.level >= 5 ? 4 : 3,
    createdTurn: info.turn,
    lastUsedTurn: info.turn,
    runId: info.runId.trim(),
    source: "engine",
  };
  store.add(record);
  return record;
}

/**
 * Lists every legacy (past hero) memory, oldest first.
 * Pre: none. Post: legacy records sorted by createdTurn asc, then id asc.
 */
export function listLegacies(store: MemoryStore): MemoryRecord[] {
  return store
    .byKind("legacy")
    .sort((a, b) => a.createdTurn - b.createdTurn || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}
