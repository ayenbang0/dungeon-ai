/**
 * Generating one non-player person. One job: roll an `Npc` from the DMG "Designing NPCs" tables (appearance, talent, mannerism,
 * interaction trait, ideal, bond, flaw or secret) read from the loaded rules data, give it a name fitting its race and a title
 * fitting its role. Pure and deterministic for the same `Rng` state; nothing here knows about floors or placement.
 */
import type { Npc, NpcRole } from "../game/state.js";
import type { GameData } from "./data.js";
import type { Pos } from "./environment.js";
import type { Rng } from "./rng.js";

/** The DMG tables an NPC is rolled from (cells are the book's own text). */
export interface NpcTables {
  appearance: readonly string[];
  talents: readonly string[];
  mannerisms: readonly string[];
  interactions: readonly string[];
  /** Ideals as [first column, second column] pairs: good/evil and lawful/chaotic. */
  goodEvil: readonly (readonly [string, string])[];
  lawChaos: readonly (readonly [string, string])[];
  bonds: readonly string[];
  flaws: readonly string[];
}

const cache = new WeakMap<GameData, NpcTables>();

/**
 * Reads the NPC tables from the rules data ("NPC Appearance", "NPC Talents", "NPC Mannerisms and Quirks", "NPC Interaction Traits",
 * "NPC Ideals (Good vs Evil)", "NPC Ideals (Lawful vs Chaotic)", "NPC Bonds", "NPC Flaws and Secrets").
 * Pre: the rules catalog holds the DMG world rules. Post: every list is non-empty. Throws Error naming the missing table.
 */
export function npcTables(data: GameData): NpcTables {
  const hit = cache.get(data);
  if (hit) return hit;
  const all = data.rules.list().flatMap((r) => r.tables);
  const rows = (name: string): string[][] => {
    const t = all.find((x) => x.name === name);
    if (!t || t.rows.length === 0) throw new Error(`the rules data has no "${name}" table (needed to generate NPCs)`);
    return t.rows;
  };
  const single = (name: string): string[] => rows(name).map((r) => (r[1] ?? "").trim()).filter(Boolean);
  const pairs = (name: string): [string, string][] => rows(name).map((r): [string, string] => [(r[1] ?? "").trim(), (r[2] ?? "").trim()]).filter(([a, b]) => a !== "" && b !== "");
  const tables: NpcTables = {
    appearance: single("NPC Appearance"), talents: single("NPC Talents"), mannerisms: single("NPC Mannerisms and Quirks"),
    interactions: single("NPC Interaction Traits"), goodEvil: pairs("NPC Ideals (Good vs Evil)"), lawChaos: pairs("NPC Ideals (Lawful vs Chaotic)"),
    bonds: single("NPC Bonds"), flaws: single("NPC Flaws and Secrets"),
  };
  cache.set(data, tables);
  return tables;
}

// ---------------------------------------------------------------- names

interface NameStyle { starts: readonly string[]; mids: readonly string[]; ends: readonly string[]; surnames: readonly [readonly string[], readonly string[]] }

const HUMAN: NameStyle = {
  starts: ["Al", "Bran", "Cor", "Da", "Edr", "Fen", "Gar", "Hal", "Ire", "Jor", "Kel", "Lor", "Mar", "Nor", "Os", "Per", "Ren", "Sel", "Tam", "Ul", "Wil"],
  mids: ["", "", "a", "e", "i", "o", "en", "an"],
  ends: ["da", "dric", "ton", "wyn", "rick", "la", "ric", "ta", "bert", "na", "mund", "sa", "lin", "ry"],
  surnames: [["Oak", "Stone", "Brook", "Hill", "Thorn", "Ash", "Black", "Fair", "Long", "Red", "Wood", "Green"], ["hand", "ford", "wright", "field", "man", "ward", "son", "wick", "ley", "brook", "smith", "well"]],
};
const NAME_STYLES: readonly [RegExp, NameStyle][] = [
  [/dwarf/i, {
    starts: ["Bar", "Dur", "Gim", "Thor", "Bal", "Kor", "Dra", "Har", "Mor", "Ron"], mids: ["", "", "a", "i", "o"], ends: ["din", "ri", "grim", "li", "gar", "dok", "rek", "nar", "bek"],
    surnames: [["Iron", "Stone", "Deep", "Anvil", "Gold", "Coal", "Rock", "Hammer"], ["beard", "fist", "helm", "forge", "delver", "shield", "hand"]],
  }],
  [/elf|eladrin/i, {
    starts: ["Ael", "Ari", "Cae", "Eli", "Fae", "Lia", "Mir", "Nae", "Syl", "Thal", "Ven", "Ilu"], mids: ["", "an", "la", "ri", "ae", "th"], ends: ["dor", "wen", "iel", "thas", "ril", "nor", "vain", "lyn", "ael"],
    surnames: [["Moon", "Star", "Silver", "Leaf", "Dawn", "Dusk", "Sun", "Wind"], ["whisper", "blossom", "song", "glade", "shade", "dancer", "bough"]],
  }],
  [/halfling/i, {
    starts: ["Pip", "Mer", "Tob", "Rosa", "Cal", "Fin", "Lyl", "Ner", "Os", "Wel", "Per"], mids: ["", "", "i", "e", "o"], ends: ["by", "ric", "in", "wise", "bo", "la", "dy", "ton", "mo"],
    surnames: [["Good", "Tea", "Under", "Green", "Brush", "Tall", "Warm", "Pepper"], ["barrel", "hill", "bottle", "foot", "gather", "leaf", "cake"]],
  }],
  [/gnome/i, {
    starts: ["Bim", "Fon", "Gim", "Zook", "Nim", "Orr", "Wren", "Dim", "Fib", "Jeb"], mids: ["", "bi", "ni", "o", "ke"], ends: ["ble", "wick", "kin", "nock", "zy", "bin", "pip", "dle"],
    surnames: [["Cog", "Spark", "Tin", "Whirl", "Bright", "Quick", "Nim"], ["wheel", "spindle", "gear", "button", "fizz", "sprocket"]],
  }],
  [/dragonborn/i, {
    starts: ["Ar", "Bal", "Dar", "Ghe", "Kri", "Med", "Nad", "Sor", "Tor", "Raj"], mids: ["", "a", "u", "o"], ends: ["jhan", "thar", "kas", "rash", "exos", "ixa", "vyn", "dax"],
    surnames: [["Clethtinthiallor", "Daardendrian", "Delmirev", "Kepeshkmolik", "Myastan", "Nemmonis", "Verthisathurgiesh", "Yarjerit"], [""]],
  }],
  [/tiefling/i, {
    starts: ["Ak", "Mor", "Kal", "Ner", "Ske", "Zeph", "Ame", "Dam", "Lev", "Tem"], mids: ["", "a", "e", "ri"], ends: ["ris", "thos", "mon", "ia", "eth", "yx", "ius", "rai"],
    surnames: [["Ash", "Grief", "Hope", "Nowhere", "Sorrow", "Vigil", "Torment", "Ember"], ["", "", "heart", "born", "bane"]],
  }],
  [/orc/i, {
    starts: ["Gru", "Dur", "Ug", "Hok", "Mog", "Thok", "Sha", "Ukr", "Bol", "Vol"], mids: ["", "g", "k", "u"], ends: ["mak", "gash", "rok", "zug", "dak", "ra", "thar", "nok"],
    surnames: [["Bone", "Skull", "Red", "Iron", "Black", "Blood", "Axe"], ["crusher", "tusk", "fang", "rider", "breaker"]],
  }],
];

function styleFor(raceName: string): NameStyle {
  return NAME_STYLES.find(([re]) => re.test(raceName))?.[1] ?? HUMAN;
}

/** A person's name fitting `raceName` ("Brandric Oakhand"). Post: non-empty, first letter capitalised. Deterministic per `rng` state. */
export function generateName(rng: Rng, raceName: string): string {
  const s = styleFor(raceName);
  const first = `${rng.pick(s.starts)}${rng.pick(s.mids)}${rng.pick(s.ends)}`;
  const sur = `${rng.pick(s.surnames[0])}${rng.pick(s.surnames[1])}`;
  const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);
  return sur === "" ? cap(first) : `${cap(first)} ${cap(sur)}`;
}

const INN_ADJ = ["Gilded", "Laughing", "Drunken", "Rusty", "Sleeping", "Prancing", "Crooked", "Merry", "Golden", "Weary", "Wandering", "Silver"] as const;
const INN_NOUN = ["Stag", "Dragon", "Boar", "Lantern", "Goose", "Anvil", "Crown", "Barrel", "Raven", "Hearth", "Wheel", "Griffin"] as const;

/** A tavern's name ("the Gilded Stag"). */
export const tavernName = (rng: Rng): string => `the ${rng.pick(INN_ADJ)} ${rng.pick(INN_NOUN)}`;

// ---------------------------------------------------------------- the person

const TITLES: Readonly<Record<NpcRole, string>> = {
  innkeeper: "innkeeper", smith: "smith", merchant: "merchant", guard: "town guard", priest: "priest", farmer: "farmer", noble: "noble",
  scholar: "scholar", hunter: "hunter", child: "child", hermit: "hermit", bard: "bard", thief: "cutpurse", captive: "captive", traveler: "traveler", elder: "village elder",
};

/** What the person is rolled with. Everything not given is rolled. */
export interface NpcSpec {
  id: string;
  role: NpcRole;
  pos: Pos;
  raceName?: string;
  name?: string;
  /** Replaces the role's default title ("innkeeper of the Gilded Stag"). */
  title?: string;
  /** Where the person works, e.g. a tavern's name; the innkeeper's title uses it. */
  place?: string;
  attitude?: Npc["attitude"];
  hook?: string;
  campaign?: boolean;
}

/** Attitude weights [friendly, indifferent, hostile] by role. */
const ATTITUDE: Readonly<Record<NpcRole, readonly [number, number, number]>> = {
  innkeeper: [6, 4, 0], smith: [3, 6, 1], merchant: [4, 5, 1], guard: [2, 7, 1], priest: [7, 3, 0], farmer: [4, 5, 1], noble: [2, 6, 2],
  scholar: [4, 5, 1], hunter: [3, 6, 1], child: [6, 4, 0], hermit: [2, 5, 3], bard: [7, 3, 0], thief: [1, 5, 4], captive: [10, 0, 0], traveler: [4, 5, 1], elder: [6, 4, 0],
};

function pickAttitude(rng: Rng, role: NpcRole): Npc["attitude"] {
  const [f, i, h] = ATTITUDE[role];
  const roll = rng.int(1, f + i + h);
  return roll <= f ? "friendly" : roll <= f + i ? "indifferent" : "hostile";
}

/** A race for a generated person: half humans, the rest any non-subrace race of the catalog ("Human" when the catalog is empty). */
function pickRace(data: GameData, rng: Rng): string {
  const races = data.races.list().filter((r) => !r.parent);
  if (races.length === 0 || rng.next() < 0.5) return "Human";
  return rng.pick(races).name;
}

/**
 * Rolls one NPC. Post: all profile fields come from the DMG tables (ideal from the good/evil table for a hostile person, otherwise
 * from either axis' lawful/good column), `met` is false, `campaign` is set only when the spec says so. Throws when the rules data
 * lacks an NPC table. Deterministic for the same `rng` state.
 */
export function generateNpc(data: GameData, rng: Rng, spec: NpcSpec): Npc {
  const t = npcTables(data);
  const raceName = spec.raceName ?? pickRace(data, rng);
  const name = spec.name ?? generateName(rng, raceName);
  const attitude = spec.attitude ?? pickAttitude(rng, spec.role);
  const appearance = rng.pick(t.appearance);
  const talent = rng.pick(t.talents);
  const mannerism = rng.pick(t.mannerisms);
  const interaction = rng.pick(t.interactions);
  const axis = rng.next() < 0.5 ? t.goodEvil : t.lawChaos;
  const [high, low] = rng.pick(axis);
  const ideal = attitude === "hostile" ? low : attitude === "friendly" ? high : rng.next() < 0.5 ? high : low;
  const bond = rng.pick(t.bonds);
  const flaw = rng.pick(t.flaws);
  const title = spec.title ?? (spec.role === "innkeeper" && spec.place ? `innkeeper of ${spec.place}` : TITLES[spec.role]);
  return {
    id: spec.id, name, raceName, role: spec.role, title, pos: { ...spec.pos }, appearance, talent, mannerism, interaction, ideal, bond, flaw, attitude,
    ...(spec.hook ? { hook: spec.hook } : {}), ...(spec.campaign ? { campaign: true } : {}), met: false,
  };
}

const ROLE_GUESS: readonly (readonly [RegExp, NpcRole])[] = [
  [/innkeep|tavern|barkeep|bartender|landlord|landlady/i, "innkeeper"],
  [/blacksmith|smith|armou?rer|weaponsmith/i, "smith"],
  [/prisoner|captive|hostage|slave/i, "captive"],
  [/guard|soldier|captain|watch|sheriff|marshal|knight|warden|sentinel/i, "guard"],
  [/priest|cleric|acolyte|monk|druid|shaman|chaplain|bishop|nun|paladin/i, "priest"],
  [/merchant|shopkeep|trader|vendor|owner|banker|peddler|fence|broker/i, "merchant"],
  [/farmer|miller|herder|shepherd|peasant|villager|laborer|labourer|brewer|baker/i, "farmer"],
  [/noble|lord|lady|baron|duke|count|mayor|steward|king|queen|prince|princess|magistrate|councillor|guildmaster|leader/i, "noble"],
  [/sage|scholar|wizard|mage|librarian|archivist|scribe|alchemist|historian|professor|researcher|archmage/i, "scholar"],
  [/hunter|ranger|scout|trapper|tracker|prospector|guide/i, "hunter"],
  [/child|boy|girl|orphan|youth|kid/i, "child"],
  [/hermit|recluse|witch|oracle|seer/i, "hermit"],
  [/bard|minstrel|singer|performer|actor|musician|entertainer/i, "bard"],
  [/thief|rogue|spy|assassin|smuggler|bandit|pirate|cultist|agent/i, "thief"],
  [/elder|chief|headman|patriarch|matriarch|veteran/i, "elder"],
];

/** The NPC role best matching a book NPC's role text and summary (the role text first); "traveler" when nothing matches. */
export function guessRole(roleText: string, summary: string): NpcRole {
  for (const text of [roleText, summary]) for (const [re, role] of ROLE_GUESS) if (re.test(text)) return role;
  return "traveler";
}
