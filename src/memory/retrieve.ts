/**
 * Deterministic relevance ranking over memories, with no embeddings.
 *
 * One job: pick the memories worth reminding the GM of for one query string,
 * and render them as a compact prompt block inside a character budget.
 *
 * Contract:
 * - Scoring is pure and deterministic: tokenize (lowercase, split on
 *   non-alphanumerics, drop stopwords and 1-char tokens), weight fields
 *   subject x3 / tags x2 / text x1, then BM25 (k1=1.2, b=0.75) per query term.
 * - The BM25 sum is multiplied by an importance boost (1 + 0.15*(importance-1))
 *   and, when currentTurn is given, a recency boost 1/(1+0.05*max(0,currentTurn-lastUsedTurn)).
 * - Guaranteed inclusion: the best-ranked `legacy` records (at most
 *   MAX_GUARANTEED_LEGACIES, so a long hall of fallen heroes cannot crowd out
 *   the current run), and every same-run (`runId` equal) `quest`/`world-state`
 *   record, are placed before all other records regardless of score; further
 *   legacies compete on score. `limit` (default 10) is still respected.
 * - When `runId` is given, non-legacy records from other runs score at
 *   OTHER_RUN_FACTOR of their value: another dungeon's NPCs rarely belong here.
 * - Each record is tokenized once per call (the corpus can hold ~1000 records).
 * - Ties break by importance desc, lastUsedTurn desc, then id asc, so equal
 *   scores always order identically.
 * - renderForPrompt never exceeds maxChars: whole bullet lines only, or "".
 */
import type { MemoryStore } from "./store.js";
import type { MemoryRecord } from "./types.js";

/** BM25 saturation parameter. */
const K1 = 1.2;
/** BM25 length-normalization parameter. */
const B = 0.75;
/** Field weights: subject counts 3x, each tag 2x, body text 1x. */
const SUBJECT_WEIGHT = 3;
const TAG_WEIGHT = 2;
/** Importance boost per point above 1. */
const IMPORTANCE_STEP = 0.15;
/** Recency decay per turn since lastUsedTurn. */
const RECENCY_DECAY = 0.05;
/** Most legacy records guaranteed a place. */
export const MAX_GUARANTEED_LEGACIES = 3;
/** Score multiplier for non-legacy records of another run. */
const OTHER_RUN_FACTOR = 0.5;

/** Small English stopword set dropped before scoring. */
const STOPWORDS = new Set([
  "a", "an", "and", "are", "as", "at", "be", "but", "by", "did", "do", "does",
  "for", "from", "had", "has", "have", "he", "her", "hers", "him", "his", "i",
  "in", "is", "it", "its", "me", "my", "of", "on", "or", "our", "she", "so",
  "that", "the", "their", "them", "they", "this", "to", "us", "was", "we",
  "were", "what", "when", "where", "which", "who", "with", "you", "your",
  "not", "no", "if", "then", "than", "too", "very", "can", "will", "just",
]);

/**
 * Tokenizes text for scoring. Pre: any string. Post: lowercase tokens, stopwords
 * and 1-char tokens removed; deterministic.
 */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

/** Options for retrieve. All fields optional; limit defaults to 10. */
export interface RetrieveOptions {
  /** Max records returned. Pre: positive int. Post: at most this many. */
  readonly limit?: number;
  /** Current run: same-run quest/world-state records are guaranteed inclusion. */
  readonly runId?: string;
  /** Current turn: enables the recency boost. Pre: >= 0 when given. */
  readonly currentTurn?: number;
}

/**
 * Ranks the store's records for `query` and returns the top ones.
 * Pre: limit (when given) is a positive int; currentTurn (when given) >= 0.
 * Post: at most `limit` records, guaranteed ones first, then by score desc with
 * deterministic tie-breaks; never mutates the store.
 * Throws: Error on a non-positive limit or negative currentTurn.
 */
export function retrieve(store: MemoryStore, query: string, opts: RetrieveOptions = {}): MemoryRecord[] {
  const limit = opts.limit ?? 10;
  if (!Number.isInteger(limit) || limit < 1) throw new Error(`limit must be a positive int (got ${limit})`);
  if (opts.currentTurn !== undefined && (!Number.isInteger(opts.currentTurn) || opts.currentTurn < 0)) {
    throw new Error(`currentTurn must be a non-negative int (got ${opts.currentTurn})`);
  }
  const records = store.all();
  const queryTerms = tokenize(query);
  const tokens = new Map(records.map((r) => [r.id, weightedTokens(r)]));
  const corpus = buildCorpusStats(records, tokens, queryTerms);
  const scored = records.map((record) => {
    let score = scoreRecord(record, queryTerms, tokens.get(record.id) ?? [], corpus, opts.currentTurn);
    if (opts.runId !== undefined && record.kind !== "legacy" && record.runId !== opts.runId) score *= OTHER_RUN_FACTOR;
    return { record, score };
  });
  const byRank = (
    a: { record: MemoryRecord; score: number },
    b: { record: MemoryRecord; score: number },
  ): number =>
    b.score - a.score ||
    b.record.importance - a.record.importance ||
    b.record.lastUsedTurn - a.record.lastUsedTurn ||
    (a.record.id < b.record.id ? -1 : a.record.id > b.record.id ? 1 : 0);
  const sameRunCore = (r: MemoryRecord): boolean =>
    opts.runId !== undefined && r.runId === opts.runId && (r.kind === "quest" || r.kind === "world-state");
  const legacies = scored.filter((s) => s.record.kind === "legacy").sort(byRank);
  const guaranteedIds = new Set([
    ...legacies.slice(0, MAX_GUARANTEED_LEGACIES).map((s) => s.record.id),
    ...scored.filter((s) => sameRunCore(s.record)).map((s) => s.record.id),
  ]);
  const first = scored.filter((s) => guaranteedIds.has(s.record.id)).sort(byRank);
  const rest = scored.filter((s) => !guaranteedIds.has(s.record.id)).sort(byRank);
  return [...first, ...rest].slice(0, limit).map((s) => s.record);
}

/** Per-call corpus statistics: average weighted length and document frequency of each query term. */
interface CorpusStats {
  readonly size: number;
  readonly avgLen: number;
  readonly df: ReadonlyMap<string, number>;
}

/** Computes CorpusStats in one pass. Pre: `tokens` holds every record's weighted tokens. */
function buildCorpusStats(records: readonly MemoryRecord[], tokens: ReadonlyMap<string, string[]>, queryTerms: readonly string[]): CorpusStats {
  const terms = new Set(queryTerms);
  const df = new Map<string, number>();
  let total = 0;
  for (const r of records) {
    const t = tokens.get(r.id) ?? [];
    total += t.length;
    for (const term of new Set(t)) if (terms.has(term)) df.set(term, (df.get(term) ?? 0) + 1);
  }
  return { size: records.length, avgLen: records.length > 0 ? total / records.length || 1 : 1, df };
}

/**
 * BM25-style score of one record against tokenized query terms.
 * Pre: corpus stats include record. Post: >= 0; 0 when the query has no tokens.
 */
function scoreRecord(record: MemoryRecord, queryTerms: string[], weighted: readonly string[], corpus: CorpusStats, currentTurn: number | undefined): number {
  if (queryTerms.length === 0 || corpus.size === 0) return 0;
  const docLen = weighted.length;
  if (docLen === 0) return 0;
  const counts = new Map<string, number>();
  for (const t of weighted) counts.set(t, (counts.get(t) ?? 0) + 1);
  let sum = 0;
  for (const term of new Set(queryTerms)) {
    const tf = counts.get(term) ?? 0;
    if (tf === 0) continue;
    const df = corpus.df.get(term) ?? 0;
    const idf = Math.log(1 + (corpus.size - df + 0.5) / (df + 0.5));
    sum += (idf * (tf * (K1 + 1))) / (tf + K1 * (1 - B + (B * docLen) / corpus.avgLen));
  }
  const importanceBoost = 1 + IMPORTANCE_STEP * (record.importance - 1);
  const recencyBoost =
    currentTurn === undefined ? 1 : 1 / (1 + RECENCY_DECAY * Math.max(0, currentTurn - record.lastUsedTurn));
  return sum * importanceBoost * recencyBoost;
}

/**
 * Field-weighted token multiset of a record (subject x3, tags x2, text x1).
 * Pre: none. Post: deterministic token array.
 */
function weightedTokens(record: MemoryRecord): string[] {
  const out: string[] = [];
  for (let i = 0; i < SUBJECT_WEIGHT; i++) out.push(...tokenize(record.subject));
  for (const tag of record.tags) {
    for (let i = 0; i < TAG_WEIGHT; i++) out.push(...tokenize(tag));
  }
  out.push(...tokenize(record.text));
  return out;
}

/**
 * Formats one record as a single prompt bullet line.
 * Pre: none. Post: one line, no newline: `- [kind] subject: text [#tags]`.
 */
export function formatRecordLine(record: MemoryRecord): string {
  const tags = record.tags.length > 0 ? ` [${record.tags.map((t) => `#${t}`).join(" ")}]` : "";
  return `- [${record.kind}] ${record.subject}: ${record.text}${tags}`;
}

/**
 * Renders records as a compact bullet block fitting in maxChars.
 * Pre: maxChars is an int (negative behaves like 0).
 * Post: whole lines joined by \n, total length <= maxChars; "" when nothing fits.
 */
export function renderForPrompt(records: readonly MemoryRecord[], maxChars: number): string {
  if (!Number.isInteger(maxChars)) throw new Error(`maxChars must be an int (got ${maxChars})`);
  if (maxChars <= 0 || records.length === 0) return "";
  const out: string[] = [];
  let used = 0;
  for (const record of records) {
    const line = formatRecordLine(record);
    const add = out.length === 0 ? line.length : line.length + 1;
    if (used + add > maxChars) break;
    out.push(line);
    used += add;
  }
  return out.join("\n");
}
