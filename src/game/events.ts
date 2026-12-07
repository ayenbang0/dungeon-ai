/**
 * Overland events and random encounters for the open-world surface. One job: given where the party stands (terrain, hour,
 * weather, party levels) decide WHAT happens on the road: a small event (rumor, find, hazard, omen) or a monster group.
 * Pure: no GameState mutation, no I/O; everything is deterministic for a given rng and reads only `GameData`.
 *
 * Sources, in order of preference (all from `data/`): DMG "Weird Locales", "Side Quests", "Wilderness Navigation" (Becoming
 * Lost), "Foraging", "Damage Severity by Level", "Trap Save DCs and Attack Bonuses", "Campaign Events" (omens, wars, plagues,
 * coronations), "Weather" (extreme cold/heat), "Wilderness Hazards", the DMG Appendix B "Monsters by Environment" lists, the
 * XP thresholds / encounter multipliers (src/engine/tables.ts), and the loot tables (src/engine/loot.ts). Where the data has no
 * text (`Monster.environments` is empty for every monster, so terrain pools come from Appendix B) a small embedded table below
 * stands in; each such table says so.
 */
import type { Ability, Monster } from "../data/schema.js";
import type { GameData } from "../engine/data.js";
import { adjustedXp, monsterXp } from "../engine/encounters.js";
import type { TerrainKind } from "../engine/environment.js";
import { coinsForCr, rollMagicItem, tierOfLevel } from "../engine/loot.js";
import type { Rng } from "../engine/rng.js";
import { type Difficulty, crValue, partyThreshold } from "../engine/tables.js";

// ------------------------------------------------------------------ public types

/**
 * One thing that happens to the party on the road. `effect` is data for the runtime to apply: `gold` is GOLD PIECES (the
 * character wallet is copper: multiply by 100), `item` is an exact item catalog name, `heal` is hit points for the hurt,
 * `damage.save` absent means no save, `condition` is a condition name ("exhaustion"), `encounter.monsters` are exact monster
 * catalog names (repeated per creature), `hint` is one of the `landmarkNames` passed in.
 */
export type SurfaceEvent = {
  id: string;
  title: string;
  text: string;
  effect?: {
    gold?: number;
    item?: string;
    rest?: "short";
    heal?: number;
    damage?: { dice: string; type: string; save?: { ability: Ability; dc: number } };
    condition?: string;
    encounter?: { monsters: string[] };
    hint?: string;
  };
};

export type EventContext = {
  /** Character levels of the party, non-empty, each 1..20. */
  levels: readonly number[];
  terrain: TerrainKind;
  /** Clock hour 0..23 (night is 20:00-05:59). */
  hour: number;
  /** One of the game's weather names ("clear" | "rain" | "fog" | "snow" | "wind" | "storm"); unknown names count as clear. */
  weather: string;
  /** Names of landmarks on the map an event may point at. */
  landmarkNames: readonly string[];
  /** Ids of recent events; they are never rolled again. */
  recent: readonly string[];
};

// ------------------------------------------------------------------ travel checks

/** Cells walked per travel check: a cell is 5 ft, so 20 cells = ~100 ft ("per ~100 ft walked ~1 check"). */
export const STEPS_PER_CHECK = 20;
/** Chance a check yields a small event. */
export const EVENT_CHANCE = 0.08;
/** Chance a check yields a monster encounter (rolled first, so a check never yields both). */
export const ENCOUNTER_CHANCE = 0.06;
/** Event probability per walked cell, as the ratio the contract names. */
export const EVENT_RATE_PER_STEP = EVENT_CHANCE / STEPS_PER_CHECK;
/** Checks per hour of elapsed time (resting, waiting, travelling by other means): one per hour, as the DMG suggests. */
export const CHECKS_PER_HOUR = 1;

/**
 * Rolls the road for `steps` walked cells and `hoursPassed` hours. Expected checks = steps/STEPS_PER_CHECK + hoursPassed
 * * CHECKS_PER_HOUR; the whole part is rolled and the fractional part is rolled as one more check with that probability, so
 * calling this once per single step is statistically the same as one call for the whole walk.
 * Each check: encounter with ENCOUNTER_CHANCE, else event with EVENT_CHANCE, else nothing. Returns the first non-"none"
 * outcome, encounters winning over events in the same call. Pre: steps and hoursPassed finite and >= 0 (else RangeError).
 */
export function travelCheck(rng: Rng, steps: number, hoursPassed: number): "none" | "event" | "encounter" {
  if (!Number.isFinite(steps) || steps < 0) throw new RangeError(`steps must be >= 0, got ${steps}`);
  if (!Number.isFinite(hoursPassed) || hoursPassed < 0) throw new RangeError(`hoursPassed must be >= 0, got ${hoursPassed}`);
  const expected = steps / STEPS_PER_CHECK + hoursPassed * CHECKS_PER_HOUR;
  let checks = Math.floor(expected);
  if (rng.next() < expected - checks) checks++;
  let sawEvent = false;
  for (let i = 0; i < checks; i++) {
    const r = rng.next();
    if (r < ENCOUNTER_CHANCE) return "encounter";
    if (r < ENCOUNTER_CHANCE + EVENT_CHANCE) sawEvent = true;
  }
  return sawEvent ? "event" : "none";
}

// ------------------------------------------------------------------ shared helpers

export const isNight = (hour: number): boolean => hour >= 20 || hour < 6;

function assertLevels(levels: readonly number[]): void {
  if (levels.length === 0) throw new RangeError("party must not be empty");
  for (const l of levels) if (!Number.isInteger(l) || l < 1 || l > 20) throw new RangeError(`level out of range: ${l}`);
}

const meanLevel = (levels: readonly number[]): number => Math.max(1, Math.min(20, Math.round(levels.reduce((s, l) => s + l, 0) / levels.length)));

function rulesTable(data: GameData, name: string): readonly (readonly string[])[] | undefined {
  for (const s of data.rules.list()) for (const t of s.tables) if (t.name === name) return t.rows;
  return undefined;
}

/** Plain text of one entry of a rules table whose last column is the text; falls back to `fallback` rows. */
function tableText(data: GameData, rng: Rng, name: string, fallback: readonly string[]): string {
  const rows = rulesTable(data, name);
  const texts = rows && rows.length > 0 ? rows.map((r) => r[r.length - 1] as string) : fallback;
  return rng.pick(texts);
}

function itemNamed(data: GameData, name: string): string | undefined {
  return data.items.find(name)?.name;
}

const lowerFirst = (s: string): string => (s.length > 0 ? s[0]?.toLowerCase() + s.slice(1) : s);

// ------------------------------------------------------------------ damage severity

type Severity = "setback" | "dangerous" | "deadly";
/** DMG "Damage Severity by Level" (same numbers as the data table; used only when the rules data is not loaded). */
const SEVERITY_FALLBACK: readonly (readonly [string, string, string])[] = [
  ["1d10", "2d10", "4d10"], ["2d10", "4d10", "10d10"], ["4d10", "10d10", "18d10"], ["10d10", "18d10", "24d10"],
];

/** Damage dice of `severity` for a party at `level` (DMG "Damage Severity by Level": rows 1-4, 5-10, 11-16, 17-20). */
export function severityDice(data: GameData, level: number, severity: Severity): string {
  const col = severity === "setback" ? 1 : severity === "dangerous" ? 2 : 3;
  const tier = tierOfLevel(level);
  const row = rulesTable(data, "Damage Severity by Level")?.[tier];
  const fromData = row?.[col];
  if (fromData && /^\d+d\d+$/.test(fromData)) return fromData;
  return (SEVERITY_FALLBACK[tier] as readonly [string, string, string])[col - 1] as string;
}

/** Save DC for a trap-like hazard of `severity`: the low end of the DMG "Trap Save DCs" band (10-11 / 12-15 / 16-20). */
export function severityDc(data: GameData, severity: Severity): number {
  const idx = severity === "setback" ? 0 : severity === "dangerous" ? 1 : 2;
  const cell = rulesTable(data, "Trap Save DCs and Attack Bonuses")?.[idx]?.[1];
  const n = cell ? Number.parseInt(cell, 10) : Number.NaN;
  return Number.isFinite(n) ? n : ([10, 12, 16] as const)[idx] as number;
}

// ------------------------------------------------------------------ biomes and monster pools

export type Biome = "arctic" | "coastal" | "forest" | "grassland" | "hill" | "mountain" | "swamp";

/** Terrain under the party's feet -> the Appendix B environment whose monster list applies (embedded mapping). */
export function biomeOf(terrain: TerrainKind): Biome {
  switch (terrain) {
    case "tree": case "foliage": return "forest";
    case "shallow-water": case "deep-water": return "coastal";
    case "mud": case "fog": case "web": return "swamp";
    case "boulder": case "rubble": case "pit": return "hill";
    case "ice": return "arctic";
    case "lava": case "fire": return "mountain";
    default: return "grassland";
  }
}

const BIOME_TABLE: Record<Biome, string> = {
  arctic: "Arctic Monsters", coastal: "Coastal Monsters", forest: "Forest Monsters", grassland: "Grassland Monsters",
  hill: "Hill Monsters", mountain: "Mountain Monsters", swamp: "Swamp Monsters",
};

/** Types used when Appendix B is missing from the loaded data: a coarse stand-in, not book data. */
const BIOME_FALLBACK_TYPES: Record<Biome, readonly string[]> = {
  arctic: ["beast", "giant", "monstrosity"], coastal: ["beast", "humanoid", "monstrosity"], forest: ["beast", "fey", "plant", "humanoid"],
  grassland: ["beast", "humanoid", "monstrosity"], hill: ["beast", "giant", "humanoid"], mountain: ["beast", "giant", "monstrosity"],
  swamp: ["beast", "plant", "monstrosity", "humanoid"],
};

/** Creature types that hunt at night; at night a biome pool keeps only these plus undead. */
const NIGHT_TYPES: readonly string[] = ["undead", "monstrosity", "beast", "fiend", "fey", "aberration"];

/** Splits "a, b (x, y), c" on commas outside parentheses. */
function splitNames(s: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((n) => n.replace(/\(.*?\)/g, "").trim()).filter((n) => n.length > 0);
}

function resolveMonster(data: GameData, name: string): Monster | undefined {
  const bare = name.replace(/^(an?|the)\s+/i, "");
  return data.monsters.find(bare) ?? (bare.endsWith("s") ? data.monsters.find(bare.slice(0, -1)) : undefined);
}

const poolCache = new WeakMap<GameData, Map<Biome, readonly Monster[]>>();

/** Every catalog monster the Appendix B list of `biome` names (unresolvable names are dropped); typed fallback when the list is absent. */
export function biomePool(data: GameData, biome: Biome): readonly Monster[] {
  let byBiome = poolCache.get(data);
  if (!byBiome) { byBiome = new Map(); poolCache.set(data, byBiome); }
  const cached = byBiome.get(biome);
  if (cached) return cached;
  const rows = rulesTable(data, BIOME_TABLE[biome]);
  const seen = new Set<string>();
  const pool: Monster[] = [];
  for (const row of rows ?? []) {
    for (const n of splitNames(row[row.length - 1] as string)) {
      const m = resolveMonster(data, n);
      if (m && !seen.has(m.name) && monsterXp(m) > 0) { seen.add(m.name); pool.push(m); }
    }
  }
  if (pool.length === 0) {
    const types = BIOME_FALLBACK_TYPES[biome];
    for (const m of data.monsters.list()) if (monsterXp(m) > 0 && types.some((t) => m.type.toLowerCase().startsWith(t))) pool.push(m);
  }
  byBiome.set(biome, pool);
  return pool;
}

const isUndead = (m: Monster): boolean => m.type.toLowerCase().startsWith("undead");
const matchesType = (m: Monster, types: readonly string[]): boolean => types.some((t) => m.type.toLowerCase().startsWith(t));

/**
 * The monsters that may show up at this place and hour. Day: the biome list without undead. Night: the biome list's night
 * hunters plus every catalog undead. Never empty when the catalog has any monster with XP.
 */
function encounterPool(data: GameData, terrain: TerrainKind, night: boolean): readonly Monster[] {
  const biome = biomePool(data, biomeOf(terrain));
  let pool: readonly Monster[];
  if (night) {
    const hunters = biome.filter((m) => matchesType(m, NIGHT_TYPES));
    const undead = data.monsters.list().filter((m) => isUndead(m) && monsterXp(m) > 0);
    pool = [...hunters, ...undead.filter((u) => !hunters.includes(u))];
  } else {
    pool = biome.filter((m) => !isUndead(m));
  }
  if (pool.length > 0) return pool;
  if (biome.length > 0) return biome;
  return data.monsters.list().filter((m) => monsterXp(m) > 0);
}

// ------------------------------------------------------------------ encounters

const APPROACH_DAY: Record<Biome, readonly string[]> = {
  arctic: ["break from the snowdrifts ahead", "come padding across the ice"],
  coastal: ["emerge from the surf and reeds", "swoop in off the water"],
  forest: ["step out from between the trunks", "come crashing through the undergrowth"],
  grassland: ["rise from the tall grass", "come over the rise ahead"],
  hill: ["scramble down the slope", "appear between the rocks"],
  mountain: ["come down the scree", "appear on a ledge above"],
  swamp: ["slip out of the murk", "wade out of the reeds"],
};
const APPROACH_NIGHT: readonly string[] = ["close in out of the dark", "gather at the edge of the firelight", "move in silently under the stars"];

function groupLabel(names: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts].map(([n, c]) => (c === 1 ? n : `${n} ×${c}`)).join(", ");
}

/**
 * A random wilderness encounter for the party. Picks a monster group from the Appendix B list for the terrain's biome (night: undead
 * and night hunters instead of the day list) whose adjusted XP (DMG multipliers) lies near the requested difficulty's threshold
 * and is always below the party's DEADLY threshold; `difficulty` absent: easy 55%, medium 35%, hard 10%.
 * Pre: levels non-empty, each 1..20 (RangeError otherwise); the catalog holds at least one monster with XP (Error otherwise).
 * Post: `monsters` non-empty, each an exact catalog name; deterministic for a given rng.
 */
export function surfaceEncounter(
  data: GameData, rng: Rng, o: { levels: readonly number[]; terrain: TerrainKind; hour: number; difficulty?: "easy" | "medium" | "hard" },
): { monsters: string[]; flavor: string } {
  assertLevels(o.levels);
  const night = isNight(o.hour);
  const pool = encounterPool(data, o.terrain, night);
  if (pool.length === 0) throw new Error("no monsters with XP in the catalog");
  const difficulty: Difficulty = o.difficulty ?? ((): Difficulty => { const r = rng.next(); return r < 0.55 ? "easy" : r < 0.9 ? "medium" : "hard"; })();
  const target = partyThreshold(o.levels, difficulty);
  const cap = Math.min(target * 1.25, partyThreshold(o.levels, "deadly") - 1);
  const size = o.levels.length;
  const adj = (g: readonly Monster[]): number => adjustedXp(g, size);

  let best: Monster[] | null = null;
  let bestGap = Infinity;
  const consider = (g: Monster[]): void => {
    const a = adj(g);
    if (a > cap) return;
    const gap = Math.abs(a - target);
    if (gap < bestGap) { bestGap = gap; best = g; }
  };
  for (let attempt = 0; attempt < 40; attempt++) {
    const m = rng.pick(pool);
    const shape = rng.int(0, 2);
    if (shape === 0) consider([m]);
    else if (shape === 1) {
      let n = 1;
      while (n < 12 && adj(Array<Monster>(n + 1).fill(m)) <= cap) n++;
      consider(Array<Monster>(n).fill(m));
    } else {
      const minions = pool.filter((x) => monsterXp(x) * 4 <= monsterXp(m));
      if (minions.length === 0) { consider([m]); continue; }
      const minion = rng.pick(minions);
      const group = [m];
      while (group.length < 10 && adj([...group, minion]) <= cap) group.push(minion);
      consider(group);
    }
  }
  let chosen = best as Monster[] | null;
  if (!chosen) {
    // Every sampled group was too strong (very low level party): the cheapest creature of the pool alone.
    const all = pool.length > 0 ? pool : data.monsters.list().filter((m) => monsterXp(m) > 0);
    chosen = [all.reduce((a, b) => (monsterXp(b) < monsterXp(a) ? b : a))];
  }
  const names = chosen.map((m) => m.name);
  const approach = night ? rng.pick(APPROACH_NIGHT) : rng.pick(APPROACH_DAY[biomeOf(o.terrain)]);
  const label = groupLabel(names);
  return { monsters: names, flavor: `${label} ${approach}.` };
}

// ------------------------------------------------------------------ event table

type Ctx = {
  data: GameData; rng: Rng; levels: readonly number[]; level: number; terrain: TerrainKind; hour: number; weather: string;
  landmarks: readonly string[];
};

interface EventDef {
  id: string;
  /** Relative weight among eligible events. */
  weight: number;
  /** Terrains it may occur on (absent: any). */
  terrains?: readonly TerrainKind[];
  when?: "day" | "night";
  weather?: readonly string[];
  needsLandmark?: boolean;
  make(c: Ctx): SurfaceEvent;
}

const WOODS: readonly TerrainKind[] = ["tree", "foliage"];
const WET: readonly TerrainKind[] = ["shallow-water", "deep-water", "mud"];
const ROCKY: readonly TerrainKind[] = ["boulder", "rubble"];
const OPEN: readonly TerrainKind[] = ["floor", "foliage"];
const COLD: readonly string[] = ["snow"];

const landmarkOf = (c: Ctx): string => c.rng.pick(c.landmarks);

/** Embedded stand-ins used only when the matching DMG table is missing from the data. */
const WEIRD_FALLBACK: readonly string[] = ["Wishing well", "Boulder carved with talking faces", "Haunted hill or barrow mound"];
const SIDE_QUEST_FALLBACK: readonly string[] = ["Rescue a captive", "Slay a specific monster", "Find a specific item rumored to be in the area"];
/** Campaign Events (DMG) names wars, plagues, coronations and omens; the data has no table, so these lines are embedded. */
const OMENS: readonly string[] = [
  "A comet burns slowly across the sky, and old people at the roadside make warding signs.",
  "The stars seem to dim for a heartbeat, and every dog in the distance howls at once.",
  "The moon turns the colour of old copper; whatever is coming, the land feels it.",
];
const WAR_NEWS: readonly string[] = [
  "A column of tired soldiers trudges past; their sergeant says the war is going badly, and warns of stragglers on the roads.",
  "A rider gallops by with a banner of the crown and barely slows: levies are being called up in the next county.",
];
const PLAGUE_NEWS: readonly string[] = [
  "A cart of coughing refugees rolls by. They will not come close, and call out that sickness sits in the next village.",
];
const CORONATION_NEWS: readonly string[] = [
  "Heralds pass with bells and ribbons, announcing a coronation feast; strangers are given a coin and a cheer.",
];

function weighted(rng: Rng, defs: readonly EventDef[]): EventDef {
  const total = defs.reduce((s, d) => s + d.weight, 0);
  let r = rng.next() * total;
  for (const d of defs) { r -= d.weight; if (r < 0) return d; }
  return defs[defs.length - 1] as EventDef;
}

const goldFor = (c: Ctx): number => Math.max(1, Math.floor(coinsForCr(c.rng, String(Math.min(4, Math.floor(c.level / 2)))) / 100));

const EVENTS: readonly EventDef[] = [
  {
    id: "weird-locale", weight: 3,
    make: (c) => ({
      id: "weird-locale", title: "A strange place",
      text: `Off the path you notice something odd: ${lowerFirst(tableText(c.data, c.rng, "Weird Locales", WEIRD_FALLBACK))}.`,
    }),
  },
  {
    id: "side-quest-rumor", weight: 3, needsLandmark: true,
    make: (c) => {
      const place = landmarkOf(c);
      return {
        id: "side-quest-rumor", title: "A traveller's tale",
        text: `A passing traveller talks of ${place}, where someone needs help: ${lowerFirst(tableText(c.data, c.rng, "Side Quests", SIDE_QUEST_FALLBACK))}.`,
        effect: { hint: place },
      };
    },
  },
  {
    id: "omen", weight: 2, when: "night",
    make: (c) => ({ id: "omen", title: "An omen", text: c.rng.pick(OMENS) }),
  },
  {
    id: "war-news", weight: 1.5, when: "day",
    make: (c) => ({ id: "war-news", title: "News of war", text: c.rng.pick(WAR_NEWS) }),
  },
  {
    id: "plague-news", weight: 1, when: "day",
    make: (c) => ({ id: "plague-news", title: "Sickness on the road", text: c.rng.pick(PLAGUE_NEWS) }),
  },
  {
    id: "coronation-news", weight: 1, when: "day", terrains: OPEN,
    make: (c) => ({ id: "coronation-news", title: "Heralds", text: c.rng.pick(CORONATION_NEWS) }),
  },
  {
    id: "forage-bounty", weight: 3, when: "day", terrains: [...OPEN, ...WOODS],
    make: (c) => {
      const ration = itemNamed(c.data, "Rations (1 day)");
      return {
        id: "forage-bounty", title: "Good foraging",
        text: "Berries, roots and a clean stream: a Wisdom (Survival) forager would call this an abundant spot (DC 10), and you pack a day of food.",
        ...(ration ? { effect: { item: ration } } : {}),
      };
    },
  },
  {
    id: "lost-trail", weight: 2, terrains: [...WOODS, "mud", "fog"], needsLandmark: true,
    make: (c) => {
      const place = landmarkOf(c);
      return {
        id: "lost-trail", title: "The trail fades",
        text: `The path vanishes and every direction looks alike (finding your way is a DC 15 Wisdom (Survival) check); then a landmark shows through: ${place}.`,
        effect: { hint: place },
      };
    },
  },
  {
    id: "abandoned-pack", weight: 2,
    make: (c) => {
      const potion = c.rng.next() < 0.25 ? itemNamed(c.data, "Potion of healing") : undefined;
      return {
        id: "abandoned-pack", title: "An abandoned pack",
        text: "A half-buried pack lies beside the way, its owner long gone. There are a few coins inside.",
        effect: { gold: goldFor(c), ...(potion ? { item: potion } : {}) },
      };
    },
  },
  {
    id: "buried-cache", weight: 0.5, terrains: ROCKY,
    make: (c) => {
      const magic = rollMagicItem(c.data, c.rng, tierOfLevel(c.level));
      return {
        id: "buried-cache", title: "A hidden cache",
        text: "Between the stones something glints: a traveller's stash, wrapped in oilcloth.",
        effect: { gold: goldFor(c), ...(magic ? { item: magic.name } : {}) },
      };
    },
  },
  {
    id: "quiet-spring", weight: 3, when: "day", terrains: ["shallow-water"],
    make: (c) => ({
      id: "quiet-spring", title: "A clear spring",
      text: "The water here is cold, clean and strangely restful. You drink and wash the road from your hands.",
      effect: { heal: c.rng.int(2, 8) + 2 },
    }),
  },
  {
    id: "shady-rest", weight: 2, when: "day", terrains: WOODS,
    make: () => ({
      id: "shady-rest", title: "A shady glade",
      text: "A ring of old trees keeps off the sun and the wind. It is an easy place for a short rest.",
      effect: { rest: "short" },
    }),
  },
  {
    id: "starlit-camp", weight: 1.5, when: "night", terrains: ["floor"], weather: ["clear"],
    make: () => ({
      id: "starlit-camp", title: "A starlit hollow",
      text: "A dry hollow under a clear sky, out of the wind. Good enough for a short rest.",
      effect: { rest: "short" },
    }),
  },
  {
    id: "quicksand", weight: 3, terrains: ["mud"],
    make: (c) => ({
      id: "quicksand", title: "Quicksand",
      text: "The ground gives way; a patch of sucking sand drags at your legs until you wrench free.",
      effect: { damage: { dice: severityDice(c.data, c.level, "setback"), type: "bludgeoning", save: { ability: "str", dc: severityDc(c.data, "setback") } } },
    }),
  },
  {
    id: "razorvine", weight: 2, terrains: ["foliage"],
    make: (c) => ({
      id: "razorvine", title: "Razorvine",
      text: "A tangle of barbed vine, half-hidden in the leaves, lashes out as you push through.",
      effect: { damage: { dice: severityDice(c.data, c.level, "setback"), type: "slashing", save: { ability: "dex", dc: severityDc(c.data, "setback") } } },
    }),
  },
  {
    id: "rockslide", weight: 2, terrains: ROCKY,
    make: (c) => ({
      id: "rockslide", title: "Loose stones",
      text: "A slab shifts above you and stones come bounding down the slope.",
      effect: { damage: { dice: severityDice(c.data, c.level, "setback"), type: "bludgeoning", save: { ability: "dex", dc: severityDc(c.data, "setback") + 1 } } },
    }),
  },
  {
    id: "frigid-water", weight: 1.5, terrains: ["shallow-water", "deep-water"], weather: COLD,
    make: () => ({
      id: "frigid-water", title: "Frigid water",
      text: "Wading the icy shallows saps the heat from you faster than you thought (a creature stays immersed its Constitution score in minutes, then risks exhaustion).",
      effect: { condition: "exhaustion", damage: { dice: "1d4", type: "cold", save: { ability: "con", dc: 10 } } },
    }),
  },
  {
    id: "extreme-cold", weight: 3, weather: COLD,
    make: () => ({
      id: "extreme-cold", title: "Bitter cold",
      text: "The cold bites through every layer. Without cold-weather gear each hour risks a level of exhaustion (DC 10 Constitution save).",
      effect: { condition: "exhaustion", damage: { dice: "1d4", type: "cold", save: { ability: "con", dc: 10 } } },
    }),
  },
  {
    id: "storm-lightning", weight: 2, weather: ["storm"], terrains: [...OPEN, ...WOODS, ...ROCKY],
    make: (c) => ({
      id: "storm-lightning", title: "Lightning",
      text: "A bolt cracks into the ground close by, and the world goes white.",
      effect: { damage: { dice: severityDice(c.data, c.level, "setback"), type: "lightning", save: { ability: "dex", dc: severityDc(c.data, "setback") } } },
    }),
  },
  {
    id: "rain-shelter", weight: 2, weather: ["rain", "storm"], needsLandmark: true,
    make: (c) => {
      const place = landmarkOf(c);
      return {
        id: "rain-shelter", title: "Shelter from the rain",
        text: `The downpour turns the road to a stream; a local would send you to ${place} to wait it out.`,
        effect: { hint: place },
      };
    },
  },
  {
    id: "will-o-wisps", weight: 2, when: "night", terrains: [...WET, "fog"], needsLandmark: true,
    make: (c) => {
      const place = landmarkOf(c);
      return {
        id: "will-o-wisps", title: "Pale lights",
        text: `Pale lights drift over the ground ahead, always just out of reach; beyond them, in a gap in the dark, you glimpse ${place}.`,
        effect: { hint: place },
      };
    },
  },
  {
    id: "restless-dead", weight: 2, when: "night",
    make: (c) => {
      const e = surfaceEncounter(c.data, c.rng, { levels: c.levels, terrain: c.terrain, hour: c.hour, difficulty: "easy" });
      return { id: "restless-dead", title: "Something in the dark", text: e.flavor, effect: { encounter: { monsters: e.monsters } } };
    },
  },
  {
    id: "ambush", weight: 2, when: "day", terrains: [...OPEN, ...WOODS, ...ROCKY],
    make: (c) => {
      const e = surfaceEncounter(c.data, c.rng, { levels: c.levels, terrain: c.terrain, hour: c.hour, difficulty: "medium" });
      return { id: "ambush", title: "Ambush", text: `${e.flavor} They were waiting for you.`, effect: { encounter: { monsters: e.monsters } } };
    },
  },
  {
    id: "wounded-traveller", weight: 2, when: "day", needsLandmark: true,
    make: (c) => {
      const place = landmarkOf(c);
      return {
        id: "wounded-traveller", title: "A wounded traveller",
        text: `A bandaged traveller waves you down. They were robbed near ${place}; for your kindness they press a few coins into your hand.`,
        effect: { gold: Math.max(1, Math.floor(goldFor(c) / 2)), hint: place },
      };
    },
  },
  {
    id: "peddler", weight: 1.5, when: "day", terrains: ["floor"],
    make: (c) => {
      const potion = itemNamed(c.data, "Potion of healing");
      return {
        id: "peddler", title: "A road peddler",
        text: "A peddler with a mule and too many bottles insists you take one, for luck, and walks on whistling.",
        ...(potion ? { effect: { item: potion } } : {}),
      };
    },
  },
];

/** Ids of every event the table can roll (stable; tests and the runtime's `recent` list use them). */
export const EVENT_IDS: readonly string[] = EVENTS.map((e) => e.id);

function eligible(def: EventDef, c: Ctx, recent: ReadonlySet<string>): boolean {
  if (recent.has(def.id)) return false;
  if (def.terrains && !def.terrains.includes(c.terrain)) return false;
  const night = isNight(c.hour);
  if (def.when === "night" && !night) return false;
  if (def.when === "day" && night) return false;
  if (def.weather && !def.weather.includes(c.weather)) return false;
  if (def.needsLandmark && c.landmarks.length === 0) return false;
  return true;
}

/**
 * Rolls one overland event for the spot. The CALLER gates how often (see `travelCheck`); this picks which event, weighted by
 * the event's table weight, among events that fit the terrain, time of day (night 20:00-05:59), weather, and available
 * landmarks and whose id is not in `recent`. Returns null only when no event is eligible (e.g. everything eligible was
 * recently seen). Pre: levels non-empty, each 1..20 (RangeError otherwise). Post: `effect.hint`, when present, is one of
 * `landmarkNames`; `effect.item`, when present, exists in the item catalog; `effect.encounter.monsters` is non-empty and within the
 * party's deadly budget; deterministic for a given rng. Does not touch game state.
 */
export function rollSurfaceEvent(data: GameData, rng: Rng, o: EventContext): SurfaceEvent | null {
  assertLevels(o.levels);
  const c: Ctx = {
    data, rng, levels: o.levels, level: meanLevel(o.levels), terrain: o.terrain, hour: o.hour,
    weather: o.weather.toLowerCase(), landmarks: o.landmarkNames,
  };
  const recent = new Set(o.recent);
  const pool = EVENTS.filter((d) => eligible(d, c, recent));
  if (pool.length === 0) return null;
  return weighted(rng, pool).make(c);
}
