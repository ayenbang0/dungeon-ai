/**
 * Game data catalog: loads the extracted unit files under data/<category>/ into name-indexed catalogs.
 * One job: give the rest of the game exact, validated lookups into the book data.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Background, type Campaign, type ClassDef, type Feat, type Item, type LoreEntry, type Monster, type Race,
  type RuleSection, type Spell, type Subclass, CATEGORIES, ENTRY_SCHEMAS, type Category, entryNames, normalizeName, parseUnitFile,
} from "../data/schema.js";

export class NotFoundError extends Error {
  constructor(readonly category: string, readonly query: string, readonly suggestions: readonly string[]) {
    super(`${category} "${query}" not found${suggestions.length ? `; did you mean: ${suggestions.join(", ")}?` : ""}`);
    this.name = "NotFoundError";
  }
}

/** Name-indexed collection of entries of one category. Entries are matched by normalized name or alias. */
export class Catalog<T> {
  private readonly map = new Map<string, T>();
  private readonly all: T[] = [];
  /** Normalized names that appeared more than once (first entry wins; later ones are kept in `duplicates`). */
  readonly duplicates: T[] = [];

  constructor(readonly category: string) {}

  /** Adds an entry under all its names. A name already present makes the entry a duplicate and it is not re-indexed. */
  add(entry: T): void {
    const names = entryNames(entry).map(normalizeName).filter(Boolean);
    if (names.length === 0) throw new Error(`${this.category} entry without a name`);
    const primary = names[0] as string;
    if (this.map.has(primary)) {
      this.duplicates.push(entry);
      return;
    }
    this.all.push(entry);
    for (const n of names) if (!this.map.has(n)) this.map.set(n, entry);
  }

  get size(): number { return this.all.length; }
  list(): readonly T[] { return this.all; }
  find(name: string): T | undefined { return this.map.get(normalizeName(name)); }

  /** Exact lookup; throws NotFoundError with fuzzy suggestions. */
  require(name: string): T {
    const hit = this.find(name);
    if (hit) return hit;
    throw new NotFoundError(this.category, name, this.search(name, 5).map((e) => entryNames(e)[0] as string));
  }

  /** Ranked fuzzy search: exact > prefix > substring > shared tokens. Returns at most `limit` entries. */
  search(query: string, limit = 10): T[] {
    const q = normalizeName(query);
    if (!q) return [];
    const qt = q.split(" ");
    const scored: [number, T][] = [];
    for (const e of this.all) {
      let best = 0;
      for (const raw of entryNames(e)) {
        const n = normalizeName(raw);
        let s = 0;
        if (n === q) s = 100;
        else if (n.startsWith(q)) s = 80;
        else if (n.includes(q)) s = 60;
        else {
          const nt = new Set(n.split(" "));
          const shared = qt.filter((t) => nt.has(t)).length;
          if (shared > 0) s = 20 + (40 * shared) / qt.length;
        }
        best = Math.max(best, s);
      }
      if (best > 0) scored.push([best, e]);
    }
    scored.sort((a, b) => b[0] - a[0]);
    return scored.slice(0, limit).map((x) => x[1]);
  }
}

/** One background's personality tables; each ideal carries the alignment tag the book prints with it. */
export interface BackgroundCharacteristics {
  traits: string[];
  ideals: { text: string; alignment: string }[];
  bonds: string[];
  flaws: string[];
}
export type BackgroundCharacteristicsTable = Record<string, BackgroundCharacteristics>;

/** Per-class spell lists by spell level: lists[className][level] = names. */
export type ClassSpellLists = Record<string, Record<string, string[]>>;

export interface GameData {
  readonly spells: Catalog<Spell>;
  readonly monsters: Catalog<Monster>;
  readonly items: Catalog<Item>;
  readonly classes: Catalog<ClassDef>;
  readonly subclasses: Catalog<Subclass>;
  readonly races: Catalog<Race>;
  readonly backgrounds: Catalog<Background>;
  readonly feats: Catalog<Feat>;
  readonly rules: Catalog<RuleSection>;
  readonly lore: Catalog<LoreEntry>;
  readonly campaigns: Catalog<Campaign>;
  readonly classSpellLists: ClassSpellLists;
  readonly subclassSpells: Record<string, Record<string, string[]>>;
  /** The Player's Handbook "Suggested Characteristics" tables per background (data/backgrounds/characteristics.json). */
  readonly characteristics: BackgroundCharacteristicsTable;
}

/** Looks a campaign up by its id ("campaigns-dragon-heist"); the name catalog cannot, since an id need not match the title. Undefined when absent. */
export function campaignById(data: GameData, id: string): Campaign | undefined {
  return data.campaigns.list().find((c) => c.id === id);
}

export function emptyGameData(): GameData {
  return {
    spells: new Catalog("spell"), monsters: new Catalog("monster"), items: new Catalog("item"), classes: new Catalog("class"),
    subclasses: new Catalog("subclass"), races: new Catalog("race"), backgrounds: new Catalog("background"),
    feats: new Catalog("feat"), rules: new Catalog("rule"), lore: new Catalog("lore"), campaigns: new Catalog("campaign"),
    classSpellLists: {}, subclassSpells: {}, characteristics: {},
  };
}

const CATALOG_KEY: Record<Category, keyof GameData> = {
  spells: "spells", monsters: "monsters", items: "items", classes: "classes", subclasses: "subclasses", races: "races",
  backgrounds: "backgrounds", feats: "feats", rules: "rules", lore: "lore", campaigns: "campaigns",
};

/** Options for loadGameData. `lenient` skips what does not parse (whole files or single entries) instead of throwing. */
export interface LoadOptions {
  lenient?: boolean;
  /** Lenient mode appends one line per skipped file or entry here. */
  warnings?: string[];
}

/**
 * Loads every `data/<category>/*.json` unit file (validated with the shared schema).
 * Pre: dir exists. Strict (default): throws on any invalid file and when a unit file's category does not match its folder.
 * Lenient (the game): skips unreadable files and invalid entries, reporting each in `warnings`, so a half-written data file
 * never stops play. Plain-JSON helper files `class-lists.json` and `subclass-spells.json` under data/spells are read into
 * the spell-list tables.
 */
export function loadGameData(dir: string, opts: LoadOptions = {}): GameData {
  if (!existsSync(dir)) throw new Error(`data directory not found: ${dir}`);
  const lenient = opts.lenient ?? false;
  const warn = (m: string): void => { opts.warnings?.push(m); };
  const data = emptyGameData() as { -readonly [K in keyof GameData]: GameData[K] };
  for (const cat of CATEGORIES) {
    const catDir = join(dir, cat);
    if (!existsSync(catDir)) continue;
    for (const f of readdirSync(catDir).filter((x) => x.endsWith(".json")).sort()) {
      const path = join(catDir, f);
      let json: unknown;
      try { json = JSON.parse(readFileSync(path, "utf8")); } catch (e) {
        if (!lenient) throw new Error(`unreadable data file ${path}: ${(e as Error).message}`);
        warn(`skipped ${cat}/${f}: not valid JSON`);
        continue;
      }
      if (cat === "spells" && f === "class-lists.json") { data.classSpellLists = json as ClassSpellLists; continue; }
      if (cat === "spells" && f === "subclass-spells.json") { data.subclassSpells = json as GameData["subclassSpells"]; continue; }
      if (cat === "backgrounds" && f === "characteristics.json") { data.characteristics = json as BackgroundCharacteristicsTable; continue; }
      const catalog = data[CATALOG_KEY[cat]] as Catalog<unknown>;
      if (!lenient) {
        let unit;
        try { unit = parseUnitFile(json); } catch (e) { throw new Error(`invalid unit file ${path}: ${(e as Error).message}`); }
        if (unit.category !== cat) throw new Error(`${path}: category "${unit.category}" does not match folder "${cat}"`);
        // Entries are re-parsed so schema defaults (empty lists, empty mechanics) exist at runtime, never undefined.
        for (const e of unit.entries) catalog.add(ENTRY_SCHEMAS[cat].parse(e));
        continue;
      }
      const entries = (json as { entries?: unknown; category?: unknown } | null)?.entries;
      if (!Array.isArray(entries) || (json as { category?: unknown }).category !== cat) { warn(`skipped ${cat}/${f}: not a ${cat} unit file`); continue; }
      let bad = 0;
      for (const e of entries) {
        const r = ENTRY_SCHEMAS[cat].safeParse(e);
        if (!r.success) { bad++; continue; }
        try { catalog.add(r.data); } catch { bad++; }
      }
      if (bad > 0) warn(`skipped ${bad} invalid ${cat} entr${bad === 1 ? "y" : "ies"} in ${f}`);
    }
  }
  return data;
}
