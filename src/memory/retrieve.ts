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
 * - Guaranteed inclusion: every `legacy` record, and every same-run
 *   (`runId` equal) `quest`/`world-state` record, is placed before all other
 *   records regardless of score. `limit` (default 10) is still respected.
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
  const scored = records.map((record) => ({ record, score: scoreRecord(record, queryTerms, records, opts.currentTurn) }));
  const guaranteed = (r: MemoryRecord): boolean =>
    r.kind === "legacy" || (opts.runId !== undefined && r.runId === opts.runId && (r.kind === "quest" || r.kind === "world-state"));
  const byRank = (
    a: { record: MemoryRecord; score: number },
    b: { record: MemoryRecord; score: number },
  ): number =>
    b.score - a.score ||
    b.record.importance - a.record.importance ||
    b.record.lastUsedTurn - a.record.lastUsedTurn ||
    (a.record.id < b.record.id ? -1 : a.record.id > b.record.id ? 1 : 0);
  const first = scored.filter((s) => guaranteed(s.record)).sort(byRank);
  const rest = scored.filter((s) => !guaranteed(s.record)).sort(byRank);
  return [...first, ...rest].slice(0, limit).map((s) => s.record);
}

/**
 * BM25-style score of one record against tokenized query terms.
 * Pre: corpus includes record. Post: >= 0; 0 when the query has no tokens.
 */
function scoreRecord(record: MemoryRecord, queryTerms: string[], corpus: MemoryRecord[], currentTurn: number | undefined): number {
  if (queryTerms.length === 0 || corpus.length === 0) return 0;
  const weighted = weightedTokens(record);
  const docLen = weighted.length;
  if (docLen === 0) return 0;
  const avgLen = corpus.reduce((sum, r) => sum + weightedTokens(r).length, 0) / corpus.length || 1;
  const counts = new Map<string, number>();
  for (const t of weighted) counts.set(t, (counts.get(t) ?? 0) + 1);
  let sum = 0;
  for (const term of new Set(queryTerms)) {
    const tf = counts.get(term) ?? 0;
    if (tf === 0) continue;
    let df = 0;
    for (const other of corpus) {
      if (weightedTokens(other).includes(term)) df++;
    }
    const idf = Math.log(1 + (corpus.length - df + 0.5) / (df + 0.5));
    sum += (idf * (tf * (K1 + 1))) / (tf + K1 * (1 - B + (B * docLen) / avgLen));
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
