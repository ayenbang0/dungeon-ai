/**
 * The GM's high-level plan of a run (premise, villain, acts, ending).
 *
 * One job: build, validate, advance and render the Story. Pure helpers plus
 * one async function (`planStoryWithGm`) that asks an AI provider for a better
 * plan and falls back to the offline one on any failure.
 *
 * Offline plans are drawn from the DMG tables in data/rules (Villains: scheme and
 * weakness, Side Quests) and from the campaign's chapters/endings; the small
 * embedded tables below stand in for DMG sections the data only has as prose
 * (Complications, Campaign Events, Ending a Campaign) or when a catalog is absent.
 */
import { z } from "zod";
import type { ChatMessage, GmProvider } from "../ai/types.js";
import type { Campaign } from "../data/schema.js";
import type { Character } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import type { Rng } from "../engine/rng.js";
import type { CampaignInfo, GameState, LandmarkDomain, LandmarkKind, Story, StoryAct } from "../game/state.js";

/** A surface place the plan may point at. */
export interface StoryLandmark {
  name: string;
  kind?: LandmarkKind;
  domain: LandmarkDomain;
  summary: string;
}

/** Everything the plan is built from. */
export interface StoryContext {
  hero: Character;
  campaign?: CampaignInfo;
  /** Name or title of the main dungeon's boss. */
  villain: string;
  /** Name of the surface landmark that is the main dungeon's entrance. */
  mainDungeon: string;
  landmarks: readonly StoryLandmark[];
}

export const MIN_ACTS = 3;
export const MAX_ACTS = 5;

// ---------------------------------------------------------------- embedded tables

/** DMG "Villains": Villain's Scheme (category, result), used when the data lacks the table. */
const SCHEMES: readonly (readonly [string, string])[] = [
  ["Immortality", "Acquire a legendary item to prolong life"],
  ["Influence", "Seize a position of power or title"],
  ["Magic", "Obtain an ancient artifact"],
  ["Mayhem", "Spread disease or intentionally set off a plague"],
  ["Passion", "Prevent a loved one's death"],
  ["Power", "Conquer a region or nation"],
  ["Revenge", "Wreak havoc on those who harmed the villain"],
  ["Wealth", "Take over a business or guild"],
];

/** DMG "Villains": Villain's Weakness. */
const WEAKNESSES: readonly string[] = [
  "A hidden object holds the villain's soul.",
  "The villain is weakened in the presence of a particular artifact.",
  "A special weapon deals extra damage when used against the villain.",
  "An ancient prophecy or riddle reveals how the villain can be overthrown.",
];

/** DMG "Side Quests". */
const SIDE_QUESTS: readonly string[] = [
  "Find a specific item rumored to be in the area",
  "Retrieve a stolen item in the villain's possession",
  "Rescue a captive",
  "Discover the fate of a missing NPC",
  "Slay a specific monster",
  "Discover the nature and origin of a strange phenomenon in the area",
  "Secure the aid of a character or creature in the area",
];

/** DMG "Complications": betrayals, time limits, bystanders, rivals, hostile terrain. */
const COMPLICATIONS: readonly string[] = [
  "A trusted ally is secretly working for the villain.",
  "Time is short: every day lost makes the villain's plan stronger.",
  "Innocent bystanders are caught between the party and the villain's agents.",
  "A rival band of adventurers is racing for the same prize.",
  "The land itself turns against the party: storms, fog and failing roads.",
];

/** DMG "Campaign Events": background happenings that make the world react. */
const CAMPAIGN_EVENTS: readonly string[] = [
  "Rumours of war on the border are driving prices up.",
  "A strange sickness is spreading through the farms.",
  "Omens in the sky have the priests whispering of an ending.",
  "Preparations for a coronation have the roads full of travellers.",
];

/** DMG "Ending a Campaign": how the closing confrontation resolves, by outcome. */
const ENDINGS: readonly string[] = [
  "With the villain fallen the region exhales; coin, thanks and a few songs are the heroes' due.",
  "The final confrontation ends the threat, and the survivors begin to rebuild what it broke.",
  "The villain's end breaks the plot for good, and the heroes are remembered long after.",
];

const TITLE_NOUN: Readonly<Record<string, string>> = {
  immortality: "The Deathless Ambition",
  influence: "The Crown of Pawns",
  magic: "The Arcane Gambit",
  mayhem: "The Gathering Storm",
  passion: "The Obsession",
  power: "The Hunger for Power",
  revenge: "The Old Grudge",
  wealth: "The Gilded Scheme",
};

// ---------------------------------------------------------------- small helpers

/** Cuts `s` to at most `n` characters (adds an ellipsis when it cut). */
function clamp(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length <= n ? t : `${t.slice(0, n - 1).trimEnd()}…`;
}

const lowerFirst = (s: string): string => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);

const stripStop = (s: string): string => s.replace(/[.!\s]+$/, "");

/** Table rows of a DMG rule section's table, or [] when the data lacks either. */
function ruleTable(data: GameData, section: string, table: string): readonly (readonly string[])[] {
  return data.rules.find(section)?.tables.find((t) => t.name === table)?.rows ?? [];
}

/** Picks a scheme: [category without the "(d4)" suffix, result]. */
function pickScheme(data: GameData, rng: Rng): readonly [string, string] {
  const rows = ruleTable(data, "Villains", "Villain's Scheme").filter((r) => r.length >= 4 && r[1] && r[3]);
  if (rows.length === 0) return rng.pick(SCHEMES);
  const r = rng.pick(rows);
  return [(r[1] as string).replace(/\s*\(.*\)\s*$/, ""), r[3] as string];
}

function pickFrom(data: GameData, rng: Rng, section: string, table: string, col: number, fallback: readonly string[]): string {
  const rows = ruleTable(data, section, table).filter((r) => (r[col] ?? "").length > 0);
  return rows.length > 0 ? ((rng.pick(rows)[col]) as string) : rng.pick(fallback);
}

const sentence = (s: string): string => (/[.!?]$/.test(s) ? s : `${s}.`);

// ---------------------------------------------------------------- offline plan

/** Places a middle act can send the party: real, non-town, non-main-dungeon landmarks (overland first). */
function sidePlaces(ctx: StoryContext): StoryLandmark[] {
  const ok = ctx.landmarks.filter((l) => l.kind !== "town" && l.name !== ctx.mainDungeon);
  return [...ok.filter((l) => l.domain === "overland"), ...ok.filter((l) => l.domain !== "overland")];
}

function shuffled<T>(rng: Rng, xs: readonly T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [a[i], a[j]] = [a[j] as T, a[i] as T];
  }
  return a;
}

/** Campaign chapters matched to landmark names (a chapter's first book location that exists as a landmark). */
function chapterPlace(ctx: StoryContext, ch: Campaign["chapters"][number]): string | undefined {
  const names = new Set(ctx.landmarks.map((l) => l.name));
  return ch.locations.map((l) => l.name).find((n) => names.has(n) && n !== ctx.mainDungeon);
}

function campaignActs(data: GameData, ctx: StoryContext, campaign: Campaign, town: StoryLandmark | undefined): StoryAct[] {
  void data;
  const chapters = campaign.chapters;
  const want = Math.min(chapters.length, MAX_ACTS - 1);
  const picked: Campaign["chapters"] = [];
  for (let i = 0; i < want; i++) {
    const idx = want === 1 ? 0 : Math.round((i * (chapters.length - 1)) / (want - 1));
    const ch = chapters[Math.min(idx, chapters.length - 1)];
    if (ch && !picked.includes(ch)) picked.push(ch);
  }
  const acts: StoryAct[] = picked.map((ch, i) => {
    const place = chapterPlace(ctx, ch) ?? (i === 0 ? town?.name : undefined);
    return {
      name: clamp(ch.title.replace(/^(Part|Chapter)\s+\d+\s*[:.-]\s*/i, ""), 60),
      goal: clamp(ch.quests[0]?.summary ?? ch.summary, 220),
      ...(place ? { where: place } : {}),
      done: false,
    };
  });
  return acts;
}

/**
 * Builds a complete offline plan.
 * Pre: ctx.villain and ctx.mainDungeon are non-empty. Post: 3 to 5 acts, none done, the
 * last act is "defeat the villain" at ctx.mainDungeon; every other act's `where` is an
 * existing ctx.landmarks name; `source` is "tables". Deterministic for a given rng state.
 * Throws: never for valid ctx.
 */
export function offlineStory(data: GameData, rng: Rng, ctx: StoryContext): Story {
  const { hero, villain, mainDungeon } = ctx;
  const campaign = ctx.campaign ? data.campaigns.list().find((c) => c.id === ctx.campaign?.id) : undefined;
  const town = ctx.landmarks.find((l) => l.kind === "town");
  const places = shuffled(rng, sidePlaces(ctx));
  const [category, scheme] = pickScheme(data, rng);
  const weakness = pickFrom(data, rng, "Villains", "Villain's Weakness", 1, WEAKNESSES);
  const complication = rng.pick(COMPLICATIONS);
  const event = rng.pick(CAMPAIGN_EVENTS);
  const hometown = town?.name ?? "the nearest village";

  const premise = ctx.campaign
    ? clamp(ctx.campaign.premise, 480)
    : `${hero.name}, a ${hero.raceName} ${hero.className} with a ${hero.backgroundName.toLowerCase()} past, hears that ${villain} is out to ${lowerFirst(stripStop(scheme))}. ` +
      `All the rumours around ${hometown} point toward ${mainDungeon}.`;
  const title = ctx.campaign ? clamp(ctx.campaign.title, 80) : `${TITLE_NOUN[category.toLowerCase()] ?? `The ${category} Plot`} of ${villain}`;

  let acts: StoryAct[];
  if (campaign) {
    acts = campaignActs(data, ctx, campaign, town);
  } else {
    acts = [{
      name: `Rumours in ${hometown}`,
      goal: `Ask around ${hometown} about ${villain}'s doings and learn where the trail begins.`,
      ...(town ? { where: town.name } : {}),
      done: false,
    }];
    const mids: (() => Omit<StoryAct, "done">)[] = [
      () => {
        const p = places.shift();
        return { name: p ? `Trouble at ${p.name}` : "A favour for the locals", goal: `${sentence(rng.pick(SIDE_QUESTS))} The trail runs through ${p?.name ?? "the wilds"}.`, ...(p ? { where: p.name } : {}) };
      },
      () => {
        const p = places.shift();
        return { name: "The villain's weakness", goal: `Find a way to hurt ${villain}. Old tales say: ${lowerFirst(weakness)}`, ...(p ? { where: p.name } : {}) };
      },
      () => {
        const p = places.shift();
        return { name: "A complication", goal: `${complication} Press on regardless.`, ...(p ? { where: p.name } : {}) };
      },
    ];
    for (const make of mids.slice(0, rng.int(1, 3))) acts.push({ ...make(), done: false });
  }
  while (acts.length < MIN_ACTS - 1) {
    const p = places.shift();
    acts.push({ name: "Signs of trouble", goal: `Follow the signs of ${villain}'s plan${p ? ` toward ${p.name}` : ""}.`, ...(p ? { where: p.name } : {}), done: false });
  }
  acts.length = Math.min(acts.length, MAX_ACTS - 1);
  acts.push({ name: `Confront ${villain}`, goal: `Descend into ${mainDungeon} and defeat ${villain}.`, where: mainDungeon, done: false });

  const hooks = [
    `A frightened traveller at the inn in ${hometown} whispers about ${villain}.`,
    `${event} Some say it is no coincidence.`,
    ...(places[0] ? [`Locals avoid ${places[0].name} after dark and will not say why.`] : []),
    `${hero.name}'s ${hero.backgroundName.toLowerCase()} contacts have heard that ${mainDungeon} is no longer abandoned.`,
  ].map((h) => clamp(h, 200));

  const campaignEnding = campaign?.endings[0];
  const ending = campaignEnding
    ? clamp(campaignEnding, 400)
    : `${villain} falls in ${mainDungeon}, and its scheme to ${lowerFirst(stripStop(scheme))} dies with it. ${rng.pick(ENDINGS)}`;

  return {
    title,
    premise,
    villain,
    stakes: clamp(`If ${villain} is not stopped, the plan to ${lowerFirst(stripStop(scheme))} succeeds and ${hometown} is the first to pay.`, 300),
    acts,
    hooks,
    ending,
    source: "tables",
  };
}

// ---------------------------------------------------------------- progress

/** The first act not done yet, or undefined when the story is finished. */
export function currentAct(s: Story): StoryAct | undefined {
  return s.acts.find((a) => !a.done);
}

/**
 * Marks act `actIndex` and every act before it done.
 * Pre: 0 <= actIndex < s.acts.length. Post: those acts have done = true; later ones are untouched.
 * Throws: RangeError for an index out of range.
 */
export function advanceStory(s: Story, actIndex: number): void {
  if (!Number.isInteger(actIndex) || actIndex < 0 || actIndex >= s.acts.length) {
    throw new RangeError(`advanceStory: act ${actIndex} out of range 0..${s.acts.length - 1}`);
  }
  for (let i = 0; i <= actIndex; i++) (s.acts[i] as StoryAct).done = true;
}

// ---------------------------------------------------------------- rendering

/**
 * Spoiler-safe text for the player: title, premise, finished acts and the current act's goal.
 * Never contains the ending, the stakes or goals of acts that lie ahead.
 * Post: lines joined by "\n".
 */
export function storyForPlayer(s: Story): string {
  const lines = [s.title, s.premise];
  const cur = currentAct(s);
  const done = s.acts.filter((a) => a.done);
  if (done.length > 0) {
    lines.push("", "Done:");
    for (const a of done) lines.push(`- ${a.name}: ${a.goal}`);
  }
  if (cur) lines.push("", `Now: ${cur.name} - ${cur.goal}`);
  else lines.push("", "Your tale is told.");
  return lines.join("\n");
}

/**
 * The GM-facing block for every prompt: premise, villain, stakes, the current act and the acts ahead, hooks, ending.
 * Post: tells the GM which act is current and whether its place has been discovered; plain text.
 */
export function storyForPrompt(s: Story, g: GameState): string {
  const cur = currentAct(s);
  const lms = [...(g.surface?.landmarks ?? []), ...(g.floor.landmarks ?? [])];
  const lines = [`STORY PLAN "${s.title}": ${s.premise}`, `Villain: ${s.villain}. Stakes: ${s.stakes}`];
  if (cur) {
    const lm = cur.where ? lms.find((l) => l.name === cur.where) : undefined;
    const known = !cur.where ? "" : lm ? (lm.discovered ? ` (at ${cur.where}, already discovered)` : ` (at ${cur.where}, NOT yet discovered: only hint at it)`) : ` (at ${cur.where})`;
    lines.push(`Current act ${s.acts.indexOf(cur) + 1}/${s.acts.length}: ${cur.name} - ${cur.goal}${known}`);
    const ahead = s.acts.slice(s.acts.indexOf(cur) + 1);
    if (ahead.length > 0) lines.push(`Acts ahead: ${ahead.map((a) => `${a.name} - ${a.goal}`).join(" | ")}`);
  } else {
    lines.push("Every act is done: bring the story to its ending.");
  }
  if (s.hooks.length > 0) lines.push(`Hooks to seed: ${s.hooks.join(" | ")}`);
  lines.push(`Ending if the party wins (never reveal it early): ${s.ending}`);
  return lines.join("\n");
}

// ---------------------------------------------------------------- AI plan

const LIMITS = { title: 80, premise: 500, villain: 80, stakes: 300, name: 60, goal: 240, where: 80, hook: 200, ending: 400, hooks: 5 } as const;

const optString = z.string().optional().catch(undefined);
const RawStory = z.object({
  title: optString,
  premise: optString,
  villain: optString,
  stakes: optString,
  ending: optString,
  acts: z.array(z.unknown()).optional().catch(undefined),
  hooks: z.array(z.unknown()).optional().catch(undefined),
});
const RawAct = z.object({ name: z.string(), goal: z.string(), where: optString });

/** The first balanced-looking JSON object in `text` (tolerates code fences and chatter), or undefined. */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1)) as unknown;
  } catch {
    return undefined;
  }
}

const nonEmpty = (s: string | undefined, n: number): string | undefined => {
  const t = s ? clamp(s, n) : "";
  return t.length > 0 ? t : undefined;
};

/**
 * Parses a model reply into a Story, field by field, falling back where it is missing or malformed.
 * Pre: `fallback` is a valid story. Post: bad JSON -> `fallback` itself; otherwise a story with
 * source "gm", strings clamped, acts all undone and clamped to 3-5 (fewer than 3 usable acts keeps
 * the fallback's acts), hooks at most 5. Throws: never.
 */
export function parseStoryJson(text: string, fallback: Story): Story {
  const json = extractJson(text);
  const raw = RawStory.safeParse(json);
  if (!raw.success || typeof json !== "object" || json === null || Array.isArray(json)) return fallback;
  const r = raw.data;
  const acts: StoryAct[] = [];
  for (const a of r.acts ?? []) {
    const p = RawAct.safeParse(a);
    if (!p.success) continue;
    const name = nonEmpty(p.data.name, LIMITS.name);
    const goal = nonEmpty(p.data.goal, LIMITS.goal);
    if (!name || !goal) continue;
    const where = nonEmpty(p.data.where, LIMITS.where);
    acts.push({ name, goal, ...(where ? { where } : {}), done: false });
    if (acts.length === MAX_ACTS) break;
  }
  const hooks = (r.hooks ?? []).flatMap((h) => (typeof h === "string" ? [nonEmpty(h, LIMITS.hook)] : [])).filter((h): h is string => h !== undefined).slice(0, LIMITS.hooks);
  const title = nonEmpty(r.title, LIMITS.title);
  const premise = nonEmpty(r.premise, LIMITS.premise);
  const villain = nonEmpty(r.villain, LIMITS.villain);
  const stakes = nonEmpty(r.stakes, LIMITS.stakes);
  const ending = nonEmpty(r.ending, LIMITS.ending);
  // A JSON object with nothing usable in it is junk, not a plan.
  if (!title && !premise && !villain && !stakes && !ending && acts.length < MIN_ACTS && hooks.length === 0) return fallback;
  return {
    title: title ?? fallback.title,
    premise: premise ?? fallback.premise,
    villain: villain ?? fallback.villain,
    stakes: stakes ?? fallback.stakes,
    acts: acts.length >= MIN_ACTS ? acts : fallback.acts.map((a) => ({ ...a })),
    hooks: hooks.length > 0 ? hooks : [...fallback.hooks],
    ending: ending ?? fallback.ending,
    source: "gm",
  };
}

/** The system prompt of the planning call. */
const STORY_SYSTEM =
  "You are the game master of a 5th edition dungeon-crawl roguelike. Plan the run's story at a high level. " +
  "Reply with ONE JSON object and nothing else.";

/**
 * The planning request: who plays, what exists on the map, and the JSON shape wanted.
 * Post: one user message; lists at most 24 landmarks (names are the only valid `where` values).
 */
export function storyPrompt(ctx: StoryContext): ChatMessage[] {
  const places = ctx.landmarks.slice(0, 24).map((l) => `- ${l.name} (${l.kind ?? "site"}, ${l.domain}): ${clamp(l.summary, 100)}`).join("\n");
  const hero = ctx.hero;
  const text = [
    `Hero: ${hero.name}, a level ${hero.level} ${hero.raceName} ${hero.className} (${hero.backgroundName}).`,
    ctx.campaign ? `Campaign: ${ctx.campaign.title}. ${clamp(ctx.campaign.premise, 300)}` : "Free run: invent the situation with DMG adventure ideas (a hook, rising complications, a villain scheme and weakness, side quests).",
    `Villain (fixed): ${ctx.villain}. The final act takes place in the main dungeon "${ctx.mainDungeon}".`,
    "Places that exist (use these exact names in `where`):",
    places || "- (none)",
    "",
    "Return JSON: {\"title\": string, \"premise\": string (2-3 sentences, no spoilers), \"villain\": string, \"stakes\": string,",
    "\"acts\": [{\"name\": string, \"goal\": string, \"where\": place name}] (3 to 5 acts, the last one defeats the villain at the main dungeon),",
    "\"hooks\": [string] (2-4 rumours), \"ending\": string (1-2 sentences)}.",
  ].join("\n");
  return [{ role: "user", content: text }];
}

/** Makes an AI plan fit the world: only known places, the fixed villain, a final act at the main dungeon. */
function conform(s: Story, ctx: StoryContext): Story {
  const known = new Set(ctx.landmarks.map((l) => l.name));
  const acts = s.acts.map((a, i): StoryAct => {
    const { where, ...rest } = a;
    if (i === s.acts.length - 1) return { ...rest, where: ctx.mainDungeon };
    return where && known.has(where) ? { ...rest, where } : rest;
  });
  return { ...s, villain: ctx.villain, acts };
}

/**
 * Asks the provider for a plan once and returns it, or `fallback` on any error.
 * Pre: fallback is a valid story for ctx. Post: never throws or rejects; an abort, a timeout
 * (default 45 s), a provider error or an unusable reply all return `fallback`; a usable reply
 * returns a story with source "gm", only existing places in `where`, the ctx villain, and its
 * last act at ctx.mainDungeon.
 */
export async function planStoryWithGm(
  provider: GmProvider,
  ctx: StoryContext,
  fallback: Story,
  opts: { signal?: AbortSignal; timeoutMs?: number } = {},
): Promise<Story> {
  const ctl = new AbortController();
  const onAbort = (): void => ctl.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  let timer: NodeJS.Timeout | undefined;
  try {
    if (opts.signal?.aborted) return fallback;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => {
        ctl.abort();
        resolve(null);
      }, opts.timeoutMs ?? 45_000);
    });
    const call = provider
      .complete({ system: STORY_SYSTEM, messages: storyPrompt(ctx), maxTokens: 1200, temperature: 0.9, signal: ctl.signal })
      .catch(() => null);
    const res = await Promise.race([call, timeout]);
    if (!res) return fallback;
    const story = parseStoryJson(res.text, fallback);
    return story === fallback ? fallback : conform(story, ctx);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener("abort", onAbort);
  }
}
