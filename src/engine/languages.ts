/**
 * Languages a new hero speaks. One job: turn the race's and background's language lines ("Common", "One extra language",
 * "Choose one of Celestial, Draconic, Goblin, or Minotaur") into fixed languages plus the picks the player still has to make.
 * The standard and exotic language lists are the Player's Handbook's Languages table (chapter 4).
 */
import type { GameData } from "./data.js";
import { resolveRaceBonuses } from "./character.js";

export const STANDARD_LANGUAGES: readonly string[] = ["Common", "Dwarvish", "Elvish", "Giant", "Gnomish", "Goblin", "Halfling", "Orc"];
export const EXOTIC_LANGUAGES: readonly string[] = ["Abyssal", "Celestial", "Draconic", "Deep Speech", "Infernal", "Primordial", "Sylvan", "Undercommon"];

/** A set of free language picks. */
export interface LanguageGroup {
  /** Where the picks come from ("Human", "Sage"). */
  source: string;
  /** Picks to make (>= 1). */
  count: number;
  /** Languages to choose from; never contains a language the hero already knows. */
  pool: string[];
}

export interface LanguagePlan {
  /** Languages the hero speaks without choosing. */
  known: string[];
  groups: LanguageGroup[];
}

const COUNT_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4 };
const wordCount = (w: string): number => COUNT_WORDS[w.toLowerCase()] ?? 1;
const ALL_LANGUAGES: readonly string[] = [...STANDARD_LANGUAGES, ...EXOTIC_LANGUAGES];

type Parsed = { kind: "fixed"; name: string } | { kind: "free"; count: number } | { kind: "restricted"; count: number; pool: string[] } | { kind: "conditional"; name: string } | { kind: "none" };

/** Classifies one language line from the books. Pure. */
function parseLine(line: string): Parsed {
  const text = line.trim();
  if (!text || /^(?:none|—|-)$/i.test(text)) return { kind: "none" };
  const cond = /^([A-Z][A-Za-z' ]*?) or one other of your choice if you already speak/i.exec(text);
  if (cond) return { kind: "conditional", name: (cond[1] as string).trim() };
  const restricted = /^choose (one|two|three) of (.+)$/i.exec(text);
  if (restricted) {
    const pool = (restricted[2] as string).split(/\s*,\s*(?:or\s+|and\s+)?|\s+or\s+|\s+and\s+/i).map((s) => s.trim().replace(/\.$/, "")).filter(Boolean);
    return { kind: "restricted", count: wordCount(restricted[1] as string), pool };
  }
  const free = /^(one|two|three|four)\b.*\b(extra|other|additional|of your choice)\b/i.exec(text);
  if (free) return { kind: "free", count: wordCount(free[1] as string) };
  if (/\b(of your choice|extra language)/i.test(text)) return { kind: "free", count: 1 };
  return { kind: "fixed", name: text };
}

/**
 * Plans a hero's languages from its race (and parent race) and background.
 * Pre: raceName and backgroundName exist in data (throws NotFoundError otherwise).
 * Post: known has no duplicates; each group's pool excludes every language in `known`; groups are race first, then background.
 */
export function languagePlan(data: GameData, raceName: string, backgroundName: string): LanguagePlan {
  const race = resolveRaceBonuses(data, raceName);
  const bg = data.backgrounds.require(backgroundName);
  const known: string[] = [];
  const add = (n: string): void => { if (!known.some((k) => k.toLowerCase() === n.toLowerCase())) known.push(n); };
  const pending: { source: string; parsed: Parsed }[] = [];
  for (const l of race.languages) pending.push({ source: raceName, parsed: parseLine(l) });
  if (bg.languages) pending.push({ source: bg.name, parsed: parseLine(bg.languages) });
  for (const p of pending) if (p.parsed.kind === "fixed") add(p.parsed.name);
  const groups: LanguageGroup[] = [];
  const unknown = (pool: readonly string[]): string[] => pool.filter((n) => !known.some((k) => k.toLowerCase() === n.toLowerCase()));
  for (const { source, parsed } of pending) {
    if (parsed.kind === "conditional") {
      if (known.some((k) => k.toLowerCase() === parsed.name.toLowerCase())) groups.push({ source, count: 1, pool: unknown(ALL_LANGUAGES) });
      else add(parsed.name);
    } else if (parsed.kind === "free") groups.push({ source, count: parsed.count, pool: unknown(ALL_LANGUAGES) });
    else if (parsed.kind === "restricted") groups.push({ source, count: parsed.count, pool: unknown(parsed.pool) });
  }
  return { known, groups: groups.map((g) => ({ ...g, pool: g.pool.filter((n) => !known.some((k) => k.toLowerCase() === n.toLowerCase())) })) };
}

/**
 * Final language list from a plan and the player's picks (one array per group).
 * Pre: picks[i] has exactly groups[i].count distinct entries from groups[i].pool, none already picked elsewhere.
 * Throws: Error naming the group on any violation. Missing picks (undefined) are filled with the group's first unpicked pool entries.
 */
export function resolveLanguages(plan: LanguagePlan, picks: readonly (readonly string[] | undefined)[] = []): string[] {
  const out = [...plan.known];
  plan.groups.forEach((g, i) => {
    const chosen = picks[i];
    if (chosen === undefined) {
      for (const n of g.pool.filter((x) => !out.includes(x)).slice(0, g.count)) out.push(n);
      return;
    }
    if (chosen.length !== g.count) throw new Error(`${g.source}: choose exactly ${g.count} language${g.count === 1 ? "" : "s"}`);
    for (const n of chosen) {
      if (!g.pool.includes(n)) throw new Error(`${g.source}: ${n} is not an available language`);
      if (out.includes(n)) throw new Error(`${g.source}: ${n} chosen twice`);
      out.push(n);
    }
  });
  return out;
}
