/**
 * Shared data contract for everything extracted from the source books.
 *
 * One-sentence job: define, in zod, the exact JSON shape of every unit file under data/<category>/<unit>.json
 * so extractors, the completeness test, the rules engine and the GM grounding layer agree on it.
 *
 * Contract:
 * - Every unit file is a `UnitFile`: { unit, category, books, expected, entries }.
 * - `expected` = names read from the book's OWN list/index/table-of-contents pages, collected independently of
 *   how `entries` were parsed. The completeness test requires normalizeName(expected[i]) to match some entry
 *   name (or alias) for every i. An entry that is not in `expected` is allowed (extra is fine, missing is not).
 * - Free-text fields hold CONDENSED, own-words text (never copied verbatim book paragraphs). Mechanical facts
 *   (numbers, dice, ranges, DCs, save abilities, damage types) are exact.
 * - `page` is the PDF page number (1-based) in raw/<book>/pages.jsonl, so every entry is traceable.
 * Throws: `parseUnitFile` throws a ZodError on any violation (crash early, never coerce).
 */
import { z } from "zod";

export const BOOKS = [
  "player-s-handbook",
  "dungeon-master-s-guide",
  "monster-manual",
  "xanathar-s-guide-to-everything",
  "tasha-s-cauldron-of-everything",
  "volo-s-guide-to-monsters",
  "mordenkainen-s-tome-of-foes",
  "sword-coast-adventurer-s-guide",
  "elemental-evil-player-s-companion",
  "guildmasters-guide-to-ravnica",
  "wayfinders-guide-to-eberron",
  "the-tortle-package",
  "ancestral-weapons-final-v1-2",
  "lost-mine-of-phandelver",
  "tomb-of-annihilation",
  "tyranny-of-dragons-hoard-of-the-dragon-queen",
  "tyranny-of-dragons-the-rise-of-tiamat",
  "waterdeep-dragon-heist",
  "the-wild-sheep-chase-v2",
] as const;
export const Book = z.enum(BOOKS);
export type Book = z.infer<typeof Book>;

export const CATEGORIES = [
  "spells", "monsters", "items", "classes", "subclasses", "races", "backgrounds", "feats",
  "rules", "lore", "campaigns",
] as const;
export const Category = z.enum(CATEGORIES);
export type Category = z.infer<typeof Category>;

export const ABILITIES = ["str", "dex", "con", "int", "wis", "cha"] as const;
export const Ability = z.enum(ABILITIES);
export type Ability = z.infer<typeof Ability>;

export const DAMAGE_TYPES = [
  "acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing",
  "poison", "psychic", "radiant", "slashing", "thunder",
] as const;
export const DamageType = z.enum(DAMAGE_TYPES);
export type DamageType = z.infer<typeof DamageType>;

/** Dice expression such as "8d6", "1d8+3", "2d6+2", "1d4-1", "5" (flat). */
export const Dice = z.string().regex(/^\d+(d\d+)?([+-]\d+)?$/, "dice like 8d6 or 1d8+3");

export const Source = z.object({ book: Book, page: z.number().int().positive() });
export type Source = z.infer<typeof Source>;

const Name = z.string().trim().min(1);
const Text = z.string().trim().min(1);
const Damage = z.object({ dice: Dice, type: DamageType.or(z.string().min(1)) });
const NamedText = z.object({ name: Name, text: Text });

// ---------------------------------------------------------------- spells
export const Spell = z.object({
  name: Name,
  aliases: z.array(Name).default([]),
  level: z.number().int().min(0).max(9),
  school: z.enum(["abjuration", "conjuration", "divination", "enchantment", "evocation", "illusion", "necromancy", "transmutation"]),
  castingTime: z.string().min(1),
  ritual: z.boolean(),
  range: z.string().min(1),
  components: z.object({ v: z.boolean(), s: z.boolean(), m: z.string().optional() }),
  duration: z.string().min(1),
  concentration: z.boolean(),
  classes: z.array(Name).min(0), // class names that have it on their list (may be empty for a spell only given by subclass/race)
  summary: Text, // condensed own-words description
  higherLevels: z.string().optional(), // condensed "at higher levels" / cantrip upgrade text
  mechanics: z.object({
    attack: z.enum(["melee", "ranged"]).optional(),
    save: Ability.optional(),
    saveEffect: z.string().optional(), // e.g. "half damage", "negates"
    damage: z.array(Damage).optional(),
    healing: Dice.optional(),
    area: z.string().optional(), // e.g. "20-foot radius sphere"
    scaling: z.object({ perSlotLevelDice: Dice.optional(), cantripTiers: z.array(Dice).optional() }).optional(),
    conditions: z.array(z.string()).optional(), // conditions it can impose
  }).default({}),
  source: Source,
  also: z.array(Source).default([]), // reprints / errata mentions elsewhere
});
export type Spell = z.infer<typeof Spell>;

// ---------------------------------------------------------------- monsters
const AbilityScore = z.number().int().min(1).max(30);
const Attack = z.object({
  kind: z.enum(["melee", "ranged", "melee-or-ranged"]),
  toHit: z.number().int(),
  reach: z.string().optional(), range: z.string().optional(),
  damage: z.array(Damage).min(1),
  extra: z.string().optional(), // rider effect, condensed (e.g. "grappled DC 13", "DC 11 CON save or poisoned")
});
const MonsterAction = z.object({
  name: Name,
  text: Text, // condensed
  attack: Attack.optional(),
  save: z.object({ ability: Ability, dc: z.number().int(), effect: z.string().optional() }).optional(),
  recharge: z.string().optional(), // "5-6", "Recharge after a short or long rest", "3/day"
  cost: z.number().int().optional(), // legendary action cost
});
export const Monster = z.object({
  name: Name,
  aliases: z.array(Name).default([]),
  size: z.enum(["tiny", "small", "medium", "large", "huge", "gargantuan"]).or(z.string()),
  type: z.string().min(1), // e.g. "dragon", "humanoid"
  tags: z.array(z.string()).default([]), // e.g. ["goblinoid"], ["any race"]
  alignment: z.string().min(1),
  ac: z.object({ value: z.number().int(), note: z.string().optional() }),
  hp: z.object({ average: z.number().int(), dice: Dice }),
  speed: z.record(z.string(), z.number().int()), // walk/fly/swim/climb/burrow in feet; "hover": 1 flag allowed
  abilities: z.object({ str: AbilityScore, dex: AbilityScore, con: AbilityScore, int: AbilityScore, wis: AbilityScore, cha: AbilityScore }),
  saves: z.record(z.string(), z.number().int()).default({}),
  skills: z.record(z.string(), z.number().int()).default({}),
  vulnerabilities: z.array(z.string()).default([]),
  resistances: z.array(z.string()).default([]),
  immunities: z.array(z.string()).default([]),
  conditionImmunities: z.array(z.string()).default([]),
  senses: z.array(z.string()).default([]), // e.g. "darkvision 60 ft."
  passivePerception: z.number().int(),
  languages: z.array(z.string()).default([]),
  cr: z.string().regex(/^(0|1\/8|1\/4|1\/2|[1-9]\d?)$/), // "1/4", "17"
  xp: z.number().int().nonnegative(),
  traits: z.array(NamedText).default([]),
  actions: z.array(MonsterAction).default([]),
  bonusActions: z.array(MonsterAction).default([]),
  reactions: z.array(MonsterAction).default([]),
  legendary: z.object({ perRound: z.number().int(), intro: z.string().optional(), actions: z.array(MonsterAction) }).optional(),
  lair: z.object({ actions: z.array(NamedText).default([]), regionalEffects: z.array(NamedText).default([]) }).optional(),
  spellcasting: z.object({
    ability: Ability, dc: z.number().int().optional(), attackBonus: z.number().int().optional(),
    casterLevel: z.number().int().optional(),
    atWill: z.array(Name).default([]), perDay: z.record(z.string(), z.array(Name)).default({}), // "3/day": [...]
    bySlotLevel: z.record(z.string(), z.object({ slots: z.number().int(), spells: z.array(Name) })).default({}),
  }).optional(),
  summary: Text.optional(), // one or two sentences: role, tactics, notable lore
  environments: z.array(z.string()).default([]),
  source: Source,
  also: z.array(Source).default([]),
});
export type Monster = z.infer<typeof Monster>;

// ---------------------------------------------------------------- items
export const Item = z.object({
  name: Name,
  aliases: z.array(Name).default([]),
  kind: z.enum([
    "weapon", "armor", "shield", "adventuring-gear", "tool", "instrument", "gaming-set", "mount", "tack",
    "vehicle", "trade-good", "service", "food-lodging", "ammunition", "focus", "container", "poison",
    "wondrous", "potion", "ring", "rod", "scroll", "staff", "wand", "magic-weapon", "magic-armor",
    "artifact", "sentient", "other",
  ]),
  cost: z.object({ amount: z.number().nonnegative(), unit: z.enum(["cp", "sp", "ep", "gp", "pp"]) }).optional(),
  weight: z.number().nonnegative().optional(), // pounds
  rarity: z.enum(["common", "uncommon", "rare", "very rare", "legendary", "artifact", "varies"]).optional(),
  attunement: z.object({ required: z.boolean(), by: z.string().optional() }).optional(),
  weapon: z.object({
    category: z.enum(["simple", "martial"]), melee: z.boolean(),
    damage: Damage.optional(), versatile: Dice.optional(),
    properties: z.array(z.string()).default([]), // light, finesse, thrown, versatile, reach, heavy, two-handed, ammunition, loading, special
    range: z.string().optional(),
  }).optional(),
  armor: z.object({
    category: z.enum(["light", "medium", "heavy", "shield"]), baseAc: z.number().int(),
    dexCap: z.number().int().nullable().optional(), // null/undefined = no cap rules apply per category
    strengthRequired: z.number().int().optional(), stealthDisadvantage: z.boolean().default(false),
  }).optional(),
  magic: z.object({
    bonus: z.number().int().optional(), // +1/+2/+3
    baseItem: z.string().optional(), // e.g. "any sword", "chain mail"
    charges: z.object({ max: z.number().int(), recharge: z.string().optional() }).optional(),
    properties: z.array(NamedText).default([]), // condensed
  }).optional(),
  summary: Text,
  source: Source,
  also: z.array(Source).default([]),
});
export type Item = z.infer<typeof Item>;

// ---------------------------------------------------------------- character options
const Feature = z.object({ level: z.number().int().min(1).max(20), name: Name, text: Text });
export const ClassDef = z.object({
  name: Name,
  hitDie: z.number().int(), // 6/8/10/12
  primaryAbilities: z.array(Ability),
  savingThrows: z.array(Ability),
  armorProficiencies: z.array(z.string()), weaponProficiencies: z.array(z.string()), toolProficiencies: z.array(z.string()),
  skillChoices: z.object({ count: z.number().int(), from: z.array(z.string()) }),
  startingEquipment: z.array(z.string()), // condensed option lines
  features: z.array(Feature).min(1), // class features by level (base class only; not subclass)
  subclassLevel: z.number().int(), subclassTitle: z.string(),
  spellcasting: z.object({
    ability: Ability, kind: z.enum(["full", "half", "third", "pact", "none"]),
    prepared: z.boolean().optional(), ritualCasting: z.boolean().optional(), focus: z.string().optional(),
    cantripsKnown: z.array(z.number().int()).optional(), // index 0 = level 1
    spellsKnown: z.array(z.number().int()).optional(),
    slotsByLevel: z.array(z.array(z.number().int())).optional(), // [classLevel-1][spellLevel-1]
  }).optional(),
  progressionTable: z.object({ columns: z.array(z.string()), rows: z.array(z.array(z.string())) }), // levels 1..20
  summary: Text,
  source: Source,
  also: z.array(Source).default([]),
});
export type ClassDef = z.infer<typeof ClassDef>;

export const Subclass = z.object({
  name: Name, className: Name,
  features: z.array(Feature).min(1),
  grantedSpells: z.array(z.object({ level: z.number().int(), spells: z.array(Name) })).default([]),
  summary: Text, source: Source, also: z.array(Source).default([]),
});
export type Subclass = z.infer<typeof Subclass>;

export const Race = z.object({
  name: Name, parent: Name.optional(), // parent set for subraces ("Hill Dwarf" -> "Dwarf")
  abilityScoreIncrease: z.record(z.string(), z.number().int()).default({}), // {"con": 2}; "choice": N for flexible
  size: z.string(), speed: z.number().int(), speedOther: z.record(z.string(), z.number().int()).default({}),
  languages: z.array(z.string()), proficiencies: z.array(z.string()).default([]),
  traits: z.array(NamedText), summary: Text,
  source: Source, also: z.array(Source).default([]),
});
export type Race = z.infer<typeof Race>;

export const Background = z.object({
  name: Name, skills: z.array(z.string()), tools: z.array(z.string()).default([]), languages: z.string().optional(),
  equipment: z.array(z.string()), feature: NamedText, suggestedCharacteristics: z.string().optional(),
  variantOf: Name.optional(), summary: Text, source: Source, also: z.array(Source).default([]),
});
export type Background = z.infer<typeof Background>;

export const Feat = z.object({
  name: Name, prerequisite: z.string().optional(),
  abilityIncrease: z.string().optional(), benefits: z.array(Text).min(1),
  summary: Text, source: Source, also: z.array(Source).default([]),
});
export type Feat = z.infer<typeof Feat>;

// ---------------------------------------------------------------- rules, lore, campaigns
export const RuleSection = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), title: Name, tags: z.array(z.string()).default([]),
  text: Text, // condensed own-words, mechanics exact
  tables: z.array(z.object({ name: Name, columns: z.array(z.string()), rows: z.array(z.array(z.string())) })).default([]),
  source: Source, also: z.array(Source).default([]),
});
export type RuleSection = z.infer<typeof RuleSection>;

export const LoreEntry = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), name: Name,
  kind: z.enum(["setting", "region", "location", "settlement", "deity", "faction", "organization", "npc", "history", "culture", "creature-lore", "plane", "other"]),
  setting: z.string().optional(), // "forgotten-realms", "ravnica", "eberron", "general"
  summary: Text, details: z.array(NamedText).default([]), tags: z.array(z.string()).default([]),
  source: Source, also: z.array(Source).default([]),
});
export type LoreEntry = z.infer<typeof LoreEntry>;

const CampaignNpc = z.object({ name: Name, role: z.string(), location: z.string().optional(), summary: Text, monsterStatBlock: z.string().optional() });
const CampaignEncounter = z.object({ id: z.string(), title: Name, location: z.string(), monsters: z.array(z.object({ name: Name, count: z.number().int().positive() })), summary: Text, treasure: z.array(z.string()).default([]), page: z.number().int().positive() });
export const CampaignChapter = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), title: Name, levelRange: z.string().optional(),
  summary: Text, plotBeats: z.array(Text), locations: z.array(z.object({ name: Name, summary: Text, exits: z.array(z.string()).default([]), page: z.number().int().positive() })),
  npcs: z.array(CampaignNpc), encounters: z.array(CampaignEncounter), quests: z.array(z.object({ name: Name, giver: z.string().optional(), summary: Text, reward: z.string().optional() })),
  keyItems: z.array(z.object({ name: Name, summary: Text })).default([]),
  page: z.number().int().positive(),
});
export const Campaign = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/), title: Name, book: Book, levelRange: z.string(), premise: Text,
  chapters: z.array(CampaignChapter).min(1), villains: z.array(CampaignNpc).default([]), endings: z.array(Text).default([]),
});
export type Campaign = z.infer<typeof Campaign>;

// ---------------------------------------------------------------- unit files
const entrySchemas = {
  spells: Spell, monsters: Monster, items: Item, classes: ClassDef, subclasses: Subclass, races: Race,
  backgrounds: Background, feats: Feat, rules: RuleSection, lore: LoreEntry, campaigns: Campaign,
} as const satisfies Record<Category, z.ZodType>;

export const UnitFile = z.object({
  unit: z.string().regex(/^[a-z0-9-]+$/),
  category: Category,
  books: z.array(Book).min(1),
  /** Names from the book's own list/index pages; see module contract. Campaign units list chapter titles. */
  expected: z.array(Name),
  entries: z.array(z.unknown()),
}).transform((u, ctx) => {
  // Output is the PARSED entries so schema defaults (`actions: []`, `saves: {}`, ...) are applied; validating without keeping the result left raw JSON gaps.
  const schema = entrySchemas[u.category];
  const entries: unknown[] = [];
  u.entries.forEach((e, i) => {
    const r = schema.safeParse(e);
    if (r.success) entries.push(r.data);
    else ctx.issues.push({ code: "custom", input: e, path: ["entries", i], message: `${u.category} entry ${i} invalid: ${r.error.message.slice(0, 400)}` });
  });
  return { ...u, entries };
});
export type UnitFile = z.infer<typeof UnitFile>;

/** Normalizes a name for matching: lowercase, strips accents/apostrophes/punctuation, collapses spaces. */
export function normalizeName(name: string): string {
  return name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[’'`]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

export function entryNames(entry: unknown): string[] {
  const e = entry as { name?: string; title?: string; aliases?: string[]; chapters?: { title?: string }[] };
  // Campaign entries match by campaign title AND each chapter title.
  return [e.name ?? e.title ?? "", ...(e.aliases ?? []), ...(e.chapters ?? []).map((c) => c.title ?? "")].filter(Boolean);
}

/** Parses and validates a unit file's JSON. Throws ZodError when anything is off. */
export function parseUnitFile(json: unknown): UnitFile {
  return UnitFile.parse(json);
}
