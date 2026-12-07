/**
 * The open surface world as a plan: which places exist (town aside), what each one is, and where the party can enter a dungeon or
 * a portal. One job: turn a seed, a party and the run's main boss into site wishes for the map generator plus the landmarks that
 * describe them, using the DMG tables in the rules data (dungeon purposes, creators and histories, weird locales) and the lore planes
 * before any embedded name. Also the small lookups the game uses at runtime (`dungeonAt`, `surfaceOf`, `portalPartner`).
 */
import type { Monster } from "../data/schema.js";
import type { Character } from "../engine/character.js";
import type { GameData } from "../engine/data.js";
import type { Layout, WorldSiteWish } from "../engine/dungeon.js";
import { monsterXp } from "../engine/encounters.js";
import { type Pos, samePos } from "../engine/environment.js";
import type { Rng } from "../engine/rng.js";
import { partyThreshold } from "../engine/tables.js";
import { condense, mainDungeonLocation, shapeFor, surfaceLocations } from "./landmarks.js";
import type { DungeonInfo, FloorState, GameState, Landmark } from "./state.js";

/** Floors of the main dungeon (the run's last floor holds the main boss). */
export const MAIN_DUNGEON_FLOORS = 5;
/** Side dungeons and demiplane gates have 1..SIDE_DUNGEON_MAX_FLOORS floors. */
export const SIDE_DUNGEON_MAX_FLOORS = 3;

// ---------------------------------------------------------------- lookups used while playing

/** The surface map: the current floor at depth 0, the stored surface while inside a dungeon. */
export function surfaceOf(g: GameState): FloorState {
  return g.depth === 0 ? g.floor : g.surface ?? g.floor;
}

/** The surface landmark with a dungeon whose entrance cell is `p` (searching the surface), if any. */
export function dungeonAt(g: GameState, p: Pos): Landmark | undefined {
  return surfaceOf(g).landmarks?.find((l) => l.dungeon !== undefined && samePos(l.pos, p));
}

/** The other end of a teleportation circle (same `pairId`), if `lm` is one and its twin exists on the surface. */
export function portalPartner(g: GameState, lm: Landmark): Landmark | undefined {
  if (lm.portal?.kind !== "circle") return undefined;
  const id = lm.portal.pairId;
  return surfaceOf(g).landmarks?.find((l) => l !== lm && l.portal?.kind === "circle" && l.portal.pairId === id);
}

// ---------------------------------------------------------------- tables

const ADJECTIVES = [
  "Black", "Weeping", "Hollow", "Forgotten", "Broken", "Whispering", "Sunken", "Gilded", "Crooked", "Silent", "Ashen", "Drowned",
  "Rotting", "Shattered", "Lonely", "Iron", "Pale", "Thorned", "Burning", "Frozen", "Moonlit", "Crimson", "Ancient", "Howling",
] as const;

interface PurposeSpec { shape: string; theme: "dungeon" | "cave"; nouns: readonly string[]; hint?: RegExp }

/** How each DMG "Dungeon: <purpose>" chamber table is entered on the surface. Purposes the data adds that are not listed use `GENERIC_PURPOSE`. */
const PURPOSES: Readonly<Record<string, PurposeSpec>> = {
  Tomb: { shape: "barrow", theme: "dungeon", nouns: ["Barrow", "Tomb", "Crypt", "Mound"], hint: /undead/i },
  Mine: { shape: "mine", theme: "cave", nouns: ["Mine", "Diggings", "Delve"], hint: /elemental|giant|humanoid|monstrosity/i },
  Lair: { shape: "cave", theme: "cave", nouns: ["Cave", "Den", "Hollow", "Caverns"], hint: /beast|dragon|monstrosity|giant/i },
  "Temple or Shrine": { shape: "ruin", theme: "dungeon", nouns: ["Temple", "Sanctum", "Abbey"], hint: /undead|fiend|celestial|humanoid/i },
  Stronghold: { shape: "tower", theme: "dungeon", nouns: ["Keep", "Tower", "Hold", "Citadel"], hint: /humanoid|giant|dragon/i },
  "Death Trap": { shape: "ruin", theme: "dungeon", nouns: ["Gauntlet", "Proving Ground", "Trapworks"], hint: /construct|ooze|monstrosity/i },
  Maze: { shape: "ruin", theme: "dungeon", nouns: ["Maze", "Labyrinth", "Warren"], hint: /monstrosity|aberration|beast/i },
  "Treasure Vault": { shape: "barrow", theme: "dungeon", nouns: ["Vault", "Strongroom", "Treasury"], hint: /construct|dragon|undead/i },
};
const GENERIC_PURPOSE: PurposeSpec = { shape: "ruin", theme: "dungeon", nouns: ["Hold", "Undercroft", "Deeps"] };
/** Used when the rules data has no "Chamber Purpose" tables. */
const FALLBACK_PURPOSES = ["Tomb", "Mine", "Lair", "Temple or Shrine", "Stronghold", "Death Trap", "Maze", "Treasure Vault"];

interface PlainSite { shape: string; nouns: readonly string[]; blurb: string }
const PLAIN_SITES: readonly PlainSite[] = [
  { shape: "ruin", nouns: ["Ruins", "Watchpost", "Chapel"], blurb: "Crumbled walls half-swallowed by the land; someone has camped among them." },
  { shape: "shrine", nouns: ["Shrine", "Wayshrine", "Altar"], blurb: "A weathered shrine with offerings left fresh." },
  { shape: "camp", nouns: ["Camp", "Campsite", "Hunters' Camp"], blurb: "A cold fire ring and the signs of whoever slept here." },
  { shape: "tower", nouns: ["Watchtower", "Beacon", "Lookout"], blurb: "A lonely stone tower with a view for miles." },
  { shape: "stones", nouns: ["Standing Stones", "Menhirs", "Stones"], blurb: "Weathered stones older than any road, carved with worn signs." },
  { shape: "farm", nouns: ["Farmstead", "Steading", "Mill"], blurb: "A walled farmstead; the fields around it are untended." },
  { shape: "graveyard", nouns: ["Graveyard", "Burial Ground", "Boneyard"], blurb: "Leaning gravestones in tall grass." },
  { shape: "grove", nouns: ["Grove", "Glade", "Old Wood"], blurb: "A ring of old trees where the birdsong stops." },
  { shape: "wreck", nouns: ["Wreck", "Wrecked Wagon", "Burnt Caravan"], blurb: "A smashed wagon train, long since picked over." },
];

const SEA_PLACES: readonly { name: string; summary: string }[] = [
  { name: "The Drowned Lighthouse", summary: "A lighthouse on a skerry offshore; its light still turns at night." },
  { name: "A Sailing Ship Offshore", summary: "A ship under full sail beyond the surf, flying no flag." },
  { name: "The Reef Isle", summary: "A rocky isle ringed by breakers, too far to wade." },
  { name: "The Whale Road", summary: "Great shapes surface and sound beyond the shallows." },
];
const SKY_PLACES: readonly { name: string; summary: string }[] = [
  { name: "The Floating Isle", summary: "A fragment of land drifting high above the hills, trailing waterfalls." },
  { name: "The Cloud Castle", summary: "A castle of white stone resting on a bank of cloud." },
  { name: "The Skyship", summary: "An airship crossing the heavens under silver sails." },
  { name: "The Roc's Aerie", summary: "A colossal bird circles a crag in the clouds." },
];

const NOT_A_DESTINATION = /material plane|multiverse|inner planes|outer planes|blood war|astral plane/i;
const PLANE_HINTS: readonly [RegExp, RegExp][] = [
  [/abyss|hells|shavarath|mabar|xoriat/i, /fiend|aberration/i],
  [/shadowfell|dolurrh|mabar/i, /undead/i],
  [/feywild|thelanis|lamannia/i, /fey|plant/i],
  [/fernia|risia|irian|kythri|syrania|daanvi/i, /elemental|construct|celestial/i],
  [/ethereal|dal quor/i, /undead|aberration/i],
];
const FALLBACK_PLANES = ["The Feywild", "The Shadowfell", "The Ethereal Plane", "The Abyss", "The Nine Hells"];

// ---------------------------------------------------------------- data-backed picks

const firstWords = (text: string): string => (text.split(/[.:]/)[0] ?? text).trim();
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

function ruleTable(data: GameData, id: string, tableName: string): string[][] {
  return data.rules.list().find((r) => r.id === id)?.tables.find((t) => t.name === tableName)?.rows ?? [];
}

/** Dungeon purposes from the DMG "Chamber Purpose" tables ("Dungeon: Tomb" and so on), minus the planar gate (those are gates). */
function dungeonPurposes(data: GameData): string[] {
  const names = data.rules.list().find((r) => r.id === "chamber-purpose")?.tables.map((t) => t.name).filter((n) => n.startsWith("Dungeon: ")).map((n) => n.slice(9)).filter((n) => n !== "Planar Gate") ?? [];
  return names.length > 0 ? names : FALLBACK_PURPOSES;
}

/** One line on a dungeon's origin: its purpose plus the DMG creator and history tables ("Who Created It", "A Detail from Its History"). */
function purposeLine(data: GameData, rng: Rng, purpose: string): string {
  const creators = ruleTable(data, "special-features", "Who Created It or Was Intended to Use It?").map((r) => firstWords(r[1] ?? "")).filter(Boolean);
  const histories = ruleTable(data, "special-features", "What Is a Detail from Its History?").map((r) => firstWords(r[1] ?? "")).filter(Boolean);
  const creator = creators.length > 0 ? rng.pick(creators).toLowerCase() : "forgotten";
  const history = histories.length > 0 ? rng.pick(histories).toLowerCase() : "ancient";
  return `${cap(purpose.toLowerCase())}, made by ${creator} hands, with a ${history} history.`;
}

/** The weird locales of the DMG as plain sites: [name, one-line text, decor shape]. */
function weirdLocales(data: GameData): { name: string; text: string; shape: string }[] {
  return ruleTable(data, "weird-locales", "Locale").concat(ruleTable(data, "weird-locales", "Weird Locales")).flatMap((row) => {
    const text = (row[1] ?? "").trim();
    if (!text || /portal/i.test(text)) return [];
    const shape = /ship|boat|wreck/i.test(text) ? "wreck" : /tree|spirit/i.test(text) ? "grove" : /well/i.test(text) ? "shrine" : /cave/i.test(text) ? "cave"
      : /barrow|hill/i.test(text) ? "barrow" : /boulder|crystal|petrified|stone/i.test(text) ? "stones" : /battlefield|zone/i.test(text) ? "ruin" : "stones";
    return [{ name: cap((text.split(/[(,]/)[0] ?? text).trim().slice(0, 48)), text: `${cap(text.replace(/\s*\(.*$/, ""))}.`, shape }];
  });
}

/** Plane names from the lore data ("The Feywild", "Fernia: The Sea of Fire" -> "Fernia"), or a short embedded list. */
function planeNames(data: GameData): string[] {
  const names = data.lore.list().filter((l) => l.kind === "plane" && !NOT_A_DESTINATION.test(l.name)).map((l) => l.name);
  return names.length > 0 ? names : FALLBACK_PLANES;
}

/**
 * A boss for a side dungeon: a catalog monster whose XP lies between an easy and a deadly encounter for the party, never the main
 * boss, preferring `hint` types and non-legendary creatures; the nearest to a medium fight when none lies in range.
 */
export function sideBoss(data: GameData, rng: Rng, levels: readonly number[], mainBoss: string, hint?: RegExp): Monster {
  const easy = partyThreshold(levels, "easy"), medium = partyThreshold(levels, "medium"), deadly = partyThreshold(levels, "deadly");
  const all = data.monsters.list().filter((m) => m.name !== mainBoss && monsterXp(m) > 0);
  if (all.length === 0) throw new Error("the monster catalog is empty");
  const inRange = all.filter((m) => monsterXp(m) >= easy && monsterXp(m) <= deadly);
  if (inRange.length === 0) return [...all].sort((a, b) => Math.abs(monsterXp(a) - medium) - Math.abs(monsterXp(b) - medium))[0] as Monster;
  const typed = hint ? inRange.filter((m) => hint.test(m.type)) : [];
  const tier = typed.length > 0 ? typed : inRange;
  const plain = tier.filter((m) => !m.legendary);
  return rng.pick(plain.length > 0 ? plain : tier);
}

// ---------------------------------------------------------------- the plan

/** One planned place: the wish handed to the generator plus everything the landmark needs. */
interface Plan {
  wish: WorldSiteWish;
  summary: string;
  page?: number;
  dungeon?: DungeonInfo;
  portal?: Landmark["portal"];
}

export interface SurfacePlan {
  /** In placement order; the main dungeon is the first "dungeon" wish. */
  wishes: WorldSiteWish[];
  /** The landmarks of the generated map: the town first, then one per wish. Pre: `layout.sites` came from `wishes`. */
  landmarks: (layout: Layout) => Landmark[];
}

/**
 * Plans the surface for a run. Always: the main dungeon (`MAIN_DUNGEON_FLOORS` floors, boss `o.mainBoss`), 2-4 side dungeons,
 * 1-2 teleportation circle pairs, 0-1 gate to a demiplane (1-3 floors), a sea and a sky place and 4-7 plain sites (DMG weird locales
 * or ruins, shrines, camps, ...). A campaign adds its book places (overland, sea and sky ones; its underground places are the main
 * dungeon's floors) and names the main dungeon after its last underground location. Deterministic for the same `rng` state.
 * Post: exactly one landmark has `dungeon.main`; every wish name is unique; circle wishes come in adjacent pairs sharing a `pairId`.
 */
export function planSurface(data: GameData, rng: Rng, o: { campaignId?: string; party: readonly Character[]; mainBoss: string }): SurfacePlan {
  const levels = o.party.map((c) => c.level);
  const used = new Set<string>();
  const unique = (make: () => string): string => {
    for (let i = 0; i < 60; i++) { const n = make(); if (!used.has(n)) { used.add(n); return n; } }
    let k = 2;
    const base = make();
    while (used.has(`${base} ${k}`)) k++;
    used.add(`${base} ${k}`);
    return `${base} ${k}`;
  };
  const book = surfaceLocations(data, o.campaignId);
  for (const b of book) used.add(b.name);
  const mainBook = mainDungeonLocation(data, o.campaignId);
  if (mainBook) used.add(mainBook.name);

  const plans: Plan[] = [];
  const purposes = dungeonPurposes(data);
  const dungeonPlan = (id: string, main: boolean): Plan => {
    const purpose = rng.pick(purposes);
    const spec = PURPOSES[purpose] ?? GENERIC_PURPOSE;
    const name = main && mainBook ? mainBook.name : unique(() => `The ${rng.pick(ADJECTIVES)} ${rng.pick(spec.nouns)}`);
    const line = main && mainBook ? mainBook.summary : purposeLine(data, rng, purpose);
    const boss = main ? o.mainBoss : sideBoss(data, rng, levels, o.mainBoss, spec.hint).name;
    const floors = main ? MAIN_DUNGEON_FLOORS : rng.int(1, SIDE_DUNGEON_MAX_FLOORS);
    return {
      wish: { name, domain: "overland", kind: "dungeon", shape: spec.shape }, summary: line,
      dungeon: { id, floors, theme: spec.theme, bossName: boss, main, purpose: line, cleared: false },
    };
  };
  plans.push(dungeonPlan("d0", true));
  for (const l of book) {
    plans.push({ wish: { name: l.name, domain: l.domain, kind: "site", shape: shapeFor(l.name, l.summary) }, summary: l.summary, page: l.page });
  }
  const sideCount = rng.int(2, 4);
  for (let i = 1; i <= sideCount; i++) plans.push(dungeonPlan(`d${i}`, false));

  const pairs = rng.int(1, 2);
  for (let p = 0; p < pairs; p++) {
    const names = [unique(() => `The ${rng.pick(ADJECTIVES)} Circle`), unique(() => `The ${rng.pick(ADJECTIVES)} Circle`)];
    for (const [k, name] of names.entries()) {
      plans.push({
        wish: { name, domain: "overland", kind: "portal", shape: "circle" },
        summary: "A ring of standing stones etched with teleportation sigils; stepping inside is said to carry a traveller to its twin, far away.",
        portal: { kind: "circle", pairId: `circle-${p}`, destination: names[1 - k] as string },
      });
    }
  }
  if (rng.next() < 0.6) {
    const plane = rng.pick(planeNames(data));
    const hint = PLANE_HINTS.find(([n]) => n.test(plane))?.[1];
    const boss = sideBoss(data, rng, levels, o.mainBoss, hint).name;
    const demi = data.rules.list().find((r) => r.id === "demiplanes")?.text;
    const line = `A pocket realm touched by ${plane}. ${demi ? condense(demi.split(/(?<=[.!?])\s/)[0] ?? demi) : "Its laws are not those of the world."}`;
    plans.push({
      wish: { name: unique(() => `The ${rng.pick(ADJECTIVES)} Gate`), domain: "overland", kind: "portal", shape: "gate" }, summary: line,
      portal: { kind: "gate", pairId: "gate-0", destination: plane },
      dungeon: { id: "g0", floors: rng.int(1, SIDE_DUNGEON_MAX_FLOORS), theme: rng.next() < 0.5 ? "dungeon" : "cave", bossName: boss, main: false, purpose: line, cleared: false },
    });
  }
  const seaCount = book.some((b) => b.domain === "sea") ? 0 : 1;
  const skyCount = book.some((b) => b.domain === "sky") ? 0 : 1;
  for (let i = 0; i < seaCount; i++) { const s = rng.pick(SEA_PLACES); plans.push({ wish: { name: unique(() => s.name), domain: "sea", kind: "site", shape: "ship" }, summary: s.summary }); }
  for (let i = 0; i < skyCount; i++) { const s = rng.pick(SKY_PLACES); plans.push({ wish: { name: unique(() => s.name), domain: "sky", kind: "site", shape: "sky" }, summary: s.summary }); }

  const locales = weirdLocales(data);
  for (let n = rng.int(4, 7); n > 0; n--) {
    const locale = locales.length > 0 && rng.next() < 0.4 ? locales.splice(rng.int(0, locales.length - 1), 1)[0] : undefined;
    if (locale && !used.has(locale.name)) {
      used.add(locale.name);
      plans.push({ wish: { name: locale.name, domain: "overland", kind: "site", shape: locale.shape }, summary: locale.text });
      continue;
    }
    const kind = rng.pick(PLAIN_SITES);
    plans.push({ wish: { name: unique(() => `The ${rng.pick(ADJECTIVES)} ${rng.pick(kind.nouns)}`), domain: "overland", kind: "site", shape: kind.shape }, summary: kind.blurb });
  }

  const wishes = plans.map((p) => p.wish);
  return {
    wishes,
    landmarks: (layout) => {
      const sites = layout.sites ?? [];
      if (sites.length !== plans.length) throw new Error(`surface layout has ${sites.length} sites for ${plans.length} planned places`);
      const out: Landmark[] = [{
        name: "The town", summary: "A surface town with a tavern, a market, a temple and houses. Roads lead out to the ruins, caves and strange places of the wilds around it.",
        domain: "overland", kind: "town", pos: layout.start, distant: false, discovered: true,
      }];
      for (const [i, p] of plans.entries()) {
        const site = sites[i] as (typeof sites)[number];
        out.push({
          name: p.wish.name, summary: p.summary, domain: p.wish.domain, kind: p.wish.kind,
          ...(p.dungeon ? { dungeon: { ...p.dungeon } } : {}), ...(p.portal ? { portal: { ...p.portal } } : {}),
          pos: site.pos, ...(site.roomId !== undefined ? { roomId: site.roomId } : {}), ...(p.page !== undefined ? { page: p.page } : {}),
          distant: p.wish.domain !== "overland", discovered: false,
        });
      }
      return out;
    },
  };
}
