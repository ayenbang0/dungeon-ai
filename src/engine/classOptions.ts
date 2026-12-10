/**
 * Class options a character picks from a list: Sorcerer Metamagic, Warlock Pact Boon and Eldritch Invocations, Battle Master
 * maneuvers. One job: say which options exist (from the book data), how many a character knows at its level, which ones it
 * qualifies for, record a choice, pick sensibly for companions, and turn the known options into the passive tags a combatant
 * carries into a fight. The combat side (spending sorcery points and superiority dice, eldritch blast riders...) is in classCombat.ts.
 *
 * Sources: Metamagic PHB p.101-102 (pdf 102-103) and Tasha's p.66 (pdf 67); Pact Boon PHB p.107-108 and Tasha's p.70;
 * Eldritch Invocations PHB p.110-111 (pdf 111-112), Xanathar's p.56-57, Tasha's p.70-71; Battle Master PHB p.73-74 and Tasha's p.42.
 * Option text and prerequisites come from data/rules/rules-class-options.json and data/subclasses (Battle Master features).
 */
import type { RuleSection } from "../data/schema.js";
import type { Character } from "./character.js";
import type { GameData } from "./data.js";
import { abilityMod, proficiencyBonus } from "./tables.js";

export type OptionKind = "metamagic" | "invocation" | "maneuver" | "pact";

/** How much of an option the tactical engine plays out. */
export type OptionScope = "combat" | "spell" | "narrative" | "not-modelled";

export interface ClassOption {
  kind: OptionKind;
  name: string;
  text: string;
  source: { book: string; page: number };
  /** Sorcery-point cost (metamagic; Twinned is the spell's level, shown as -1). */
  cost?: number;
  prereq: Prereq;
  scope: OptionScope;
}

export interface Prereq { level?: number; pact?: string; cantrip?: string; hexOrCurse?: boolean }

export const PACT_BOONS = ["Chain", "Blade", "Tome", "Talisman"] as const;

/** Metamagic costs in sorcery points (PHB p.102 / Tasha's p.66); Twinned costs the spell's level (1 for a cantrip). */
export const METAMAGIC_COST: Record<string, number> = {
  "Careful Spell": 1, "Distant Spell": 1, "Empowered Spell": 1, "Extended Spell": 1, "Heightened Spell": 3, "Quickened Spell": 2,
  "Subtle Spell": 1, "Twinned Spell": -1, "Seeking Spell": 2, "Transmuted Spell": 1,
};
/** Options usable on a casting that already carries another Metamagic option (PHB Empowered; Tasha's Seeking). */
export const STACKING_METAMAGIC = new Set(["Empowered Spell", "Seeking Spell"]);
/** Transmuted Spell's damage types (Tasha's p.66). */
export const TRANSMUTE_TYPES = ["acid", "cold", "fire", "lightning", "poison", "thunder"] as const;

/**
 * Invocations that let the warlock cast a spell (PHB p.110-111, XGtE p.56-57, Tasha's p.71): at will with no slot, once per long
 * rest with a warlock slot, or once per long rest with no slot. `self` = only on yourself; `as` = cast at that spell level.
 */
export const INVOCATION_SPELLS: Record<string, { spell: string; mode: "atwill" | "slot-once" | "free-once"; self?: boolean; as?: number }> = {
  "Armor of Shadows": { spell: "Mage Armor", mode: "atwill", self: true },
  "Fiendish Vigor": { spell: "False Life", mode: "atwill", self: true, as: 1 },
  "Ascendant Step": { spell: "Levitate", mode: "atwill", self: true },
  "Otherworldly Leap": { spell: "Jump", mode: "atwill", self: true },
  "Master of Myriad Forms": { spell: "Alter Self", mode: "atwill" },
  "Mask of Many Faces": { spell: "Disguise Self", mode: "atwill" },
  "Misty Visions": { spell: "Silent Image", mode: "atwill" },
  "Beast Speech": { spell: "Speak with Animals", mode: "atwill" },
  "Eldritch Sight": { spell: "Detect Magic", mode: "atwill" },
  "Whispers of the Grave": { spell: "Speak with Dead", mode: "atwill" },
  "Visions of Distant Realms": { spell: "Arcane Eye", mode: "atwill" },
  "Shroud of Shadow": { spell: "Invisibility", mode: "atwill" },
  "Chains of Carceri": { spell: "Hold Monster", mode: "atwill" },
  "Thief of Five Fates": { spell: "Bane", mode: "slot-once" },
  "Mire the Mind": { spell: "Slow", mode: "slot-once" },
  "Sign of Ill Omen": { spell: "Bestow Curse", mode: "slot-once" },
  "Dreadful Word": { spell: "Confusion", mode: "slot-once" },
  "Sculptor of Flesh": { spell: "Polymorph", mode: "slot-once" },
  "Minions of Chaos": { spell: "Conjure Elemental", mode: "slot-once" },
  "Bewitching Whispers": { spell: "Compulsion", mode: "slot-once" },
  "Trickster's Escape": { spell: "Freedom of Movement", mode: "free-once", self: true },
  "Undying Servitude": { spell: "Animate Dead", mode: "free-once" },
  "Gift of the Depths": { spell: "Water Breathing", mode: "free-once" },
};

/** Options whose effect the engine plays out in a fight. Everything else is either a spell grant or shown as narrative / not modelled. */
const COMBAT_OPTIONS = new Set([
  // Metamagic (Subtle Spell: no verbal component, so a hidden sorcerer stays hidden when casting).
  "Subtle Spell", "Careful Spell", "Distant Spell", "Empowered Spell", "Extended Spell", "Heightened Spell", "Quickened Spell", "Twinned Spell", "Seeking Spell", "Transmuted Spell",
  // Invocations.
  "Agonizing Blast", "Repelling Blast", "Eldritch Spear", "Grasp of Hadar", "Lance of Lethargy", "Devil's Sight", "Thirsting Blade", "Lifedrinker",
  "Improved Pact Weapon", "Eldritch Smite", "Eldritch Mind", "Beguiling Influence", "Cloak of Flies", "Ghostly Gaze", "Gift of the Protectors", "Maddening Hex",
  "One with Shadows", "Relentless Hex", "Tomb of Levistus", "Protection of the Talisman", "Rebuke of the Talisman",
  // Maneuvers.
  "Disarming Attack", "Distracting Strike", "Goading Attack", "Menacing Attack", "Precision Attack", "Pushing Attack", "Trip Attack", "Sweeping Attack",
  "Feinting Attack", "Rally", "Riposte", "Parry", "Quick Toss", "Ambush", "Bait and Switch", "Brace", "Commander's Strike", "Evasive Footwork", "Grappling Strike",
  "Lunging Attack", "Maneuvering Attack",
  // Pact boons (Talisman: a d4 on a failed ability check, used in grapple contests).
  "Blade", "Talisman",
]);
/** Options with no tactical meaning: senses, social and exploration effects (shown as narrative on the sheet). */
const NARRATIVE_OPTIONS = new Set([
  "Aspect of the Moon", "Book of Ancient Secrets", "Eyes of the Rune Keeper", "Far Scribe", "Gaze of Two Minds", "Voice of the Chain Master",
  "Witch Sight", "Commanding Presence", "Tactical Assessment", "Chain", "Tome", "Bond of the Talisman",
]);

const scopeOf = (name: string): OptionScope =>
  COMBAT_OPTIONS.has(name) ? "combat" : INVOCATION_SPELLS[name] ? "spell" : NARRATIVE_OPTIONS.has(name) ? "narrative" : "not-modelled";

/** Parses the "Prerequisite: ..." sentence of an invocation. */
export function parsePrereq(text: string): Prereq {
  const m = /^prerequisites?:\s*([^.]*)\./i.exec(text.trim());
  if (!m || /^no prerequisite/i.test(m[1] as string)) return {};
  const p = (m[1] as string).toLowerCase();
  const out: Prereq = {};
  const lvl = /(\d+)(?:st|nd|rd|th)[ -]level/.exec(p);
  if (lvl) out.level = Number(lvl[1]);
  const pact = /pact of the (\w+)/.exec(p);
  if (pact) out.pact = (pact[1] as string).replace(/^\w/, (c) => c.toUpperCase());
  const can = /([a-z' ]+?) cantrip/.exec(p);
  if (can) out.cantrip = (can[1] as string).trim();
  if (/hex spell/.test(p)) out.hexOrCurse = true;
  return out;
}

const tagged = (data: GameData, tag: string): RuleSection[] => data.rules.list().filter((r) => r.tags.includes(tag));

/** Every option of a kind, in book order of name. */
export function classOptions(data: GameData, kind: OptionKind): ClassOption[] {
  if (kind === "metamagic") {
    return tagged(data, "metamagic").map((r) => ({ kind, name: r.title, text: r.text, source: r.source, cost: METAMAGIC_COST[r.title] ?? 1, prereq: {}, scope: scopeOf(r.title) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  if (kind === "invocation") {
    return tagged(data, "eldritch-invocation").map((r) => ({ kind, name: r.title, text: r.text, source: r.source, prereq: parsePrereq(r.text), scope: scopeOf(r.title) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  if (kind === "maneuver") {
    // PHB maneuvers are the 3rd-level Battle Master entries after Combat Superiority and Student of War; Tasha's adds more.
    const bm = data.subclasses.find("Battle Master");
    const phb = (bm?.features ?? []).filter((f) => f.level === 3 && !/^(combat superiority|student of war)$/i.test(f.name))
      .map((f) => ({ kind, name: f.name, text: f.text, source: bm?.source ?? { book: "player-s-handbook", page: 74 }, prereq: {}, scope: scopeOf(f.name) }));
    const tasha = tagged(data, "maneuver").map((r) => ({ kind, name: r.title, text: r.text, source: r.source, prereq: {}, scope: scopeOf(r.title) }));
    return [...phb, ...tasha].sort((a, b) => a.name.localeCompare(b.name)) as ClassOption[];
  }
  const boon = data.classes.find("Warlock")?.features.find((f) => f.name === "Pact Boon");
  const talisman = data.rules.list().find((r) => r.title === "Pact of the Talisman");
  return PACT_BOONS.filter((b) => b !== "Talisman" || talisman).map((b) => ({
    kind, name: b, text: b === "Talisman" ? (talisman?.text ?? "") : pactText(b, boon?.text ?? ""), source: b === "Talisman" ? (talisman?.source ?? { book: "tasha-s-cauldron-of-everything", page: 71 }) : { book: "player-s-handbook", page: 108 },
    prereq: {}, scope: scopeOf(b),
  }));
}

function pactText(b: string, featureText: string): string {
  const own: Record<string, string> = {
    Chain: "Pact of the Chain: you learn find familiar and can cast it as a ritual; the familiar may take a special form (imp, pseudodragon, quasit, sprite).",
    Blade: "Pact of the Blade: you create a pact weapon in your empty hand; you are proficient with it and it counts as magical for overcoming resistance and immunity.",
    Tome: "Pact of the Tome: a Book of Shadows holding three cantrips from any class's list, castable at will while you carry it.",
  };
  return own[b] ?? featureText;
}

export const findOption = (data: GameData, kind: OptionKind, name: string): ClassOption | undefined =>
  classOptions(data, kind).find((o) => o.name.toLowerCase() === name.toLowerCase());

const hasFeat = (ch: Character, name: string): boolean => ch.features.some((f) => f.toLowerCase() === name.toLowerCase() || f.toLowerCase().startsWith(`${name.toLowerCase()} (`));

function tableCell(data: GameData, ch: Character, column: string): string | undefined {
  const t = data.classes.find(ch.className)?.progressionTable;
  const i = t?.columns.findIndex((c) => c.toLowerCase() === column.toLowerCase()) ?? -1;
  const v = i >= 0 ? t?.rows[ch.level - 1]?.[i] : undefined;
  return v === undefined || v === "" || v === "—" ? undefined : v;
}

/** How many options of a kind the character knows at its level (0 when its class has none). */
export function knownCount(data: GameData, ch: Character, kind: OptionKind): number {
  const L = ch.level;
  if (kind === "metamagic") return hasFeat(ch, "Metamagic") ? (L >= 17 ? 4 : L >= 10 ? 3 : 2) : 0; // PHB p.101: two at 3rd, one more at 10th and 17th
  if (kind === "invocation") return hasFeat(ch, "Eldritch Invocations") ? Number(tableCell(data, ch, "Invocations Known") ?? 0) : 0;
  if (kind === "maneuver") return hasFeat(ch, "Combat Superiority") ? (L >= 15 ? 9 : L >= 10 ? 7 : L >= 7 ? 5 : 3) : 0; // PHB p.73: three, two more at 7th, 10th, 15th
  return hasFeat(ch, "Pact Boon") ? 1 : 0;
}

export function knownOptions(ch: Character, kind: OptionKind): string[] {
  if (kind === "metamagic") return ch.metamagic ?? [];
  if (kind === "invocation") return ch.invocations ?? [];
  if (kind === "maneuver") return ch.maneuvers ?? [];
  return ch.pactBoon ? [ch.pactBoon] : [];
}

/** Why the character cannot take `opt` (undefined when it can). */
export function prereqBlock(ch: Character, opt: ClassOption): string | undefined {
  const p = opt.prereq;
  if (p.level !== undefined && ch.level < p.level) return `needs warlock level ${p.level}`;
  if (p.pact && ch.pactBoon !== p.pact) return `needs Pact of the ${p.pact}`;
  if (p.cantrip && !ch.knownSpells.some((s) => s.toLowerCase() === p.cantrip)) return `needs the ${p.cantrip} cantrip`;
  if (p.hexOrCurse && !(ch.knownSpells.some((s) => s.toLowerCase() === "hex") || hasFeat(ch, "Hexblade's Curse") || (ch.invocations ?? []).includes("Sign of Ill Omen"))) return "needs hex or a warlock curse";
  if (knownOptions(ch, opt.kind).includes(opt.name)) return "already known";
  return undefined;
}

/** Options the character could learn now. */
export function availableOptions(data: GameData, ch: Character, kind: OptionKind): ClassOption[] {
  return classOptions(data, kind).filter((o) => prereqBlock(ch, o) === undefined);
}

/** How many options of each kind still wait to be chosen (pact: 1 when the boon is unchosen). */
export function pendingOptions(data: GameData, ch: Character): Record<OptionKind, number> {
  return {
    pact: knownCount(data, ch, "pact") > 0 && !ch.pactBoon ? 1 : 0,
    metamagic: Math.max(0, knownCount(data, ch, "metamagic") - (ch.metamagic ?? []).length),
    invocation: Math.max(0, knownCount(data, ch, "invocation") - (ch.invocations ?? []).length),
    maneuver: Math.max(0, knownCount(data, ch, "maneuver") - (ch.maneuvers ?? []).length),
  };
}

/** Learns one option. Throws when the character has none of that kind left to choose or does not qualify. */
export function learnOption(data: GameData, ch: Character, kind: OptionKind, name: string): void {
  const opt = findOption(data, kind, name);
  if (!opt) throw new Error(`no ${kind} called ${name}`);
  if (pendingOptions(data, ch)[kind] < 1) throw new Error(`${ch.name} has no ${kind} choice left`);
  const why = prereqBlock(ch, opt);
  if (why) throw new Error(`${opt.name}: ${why}`);
  if (kind === "pact") { ch.pactBoon = opt.name; return; }
  if (kind === "metamagic") ch.metamagic = [...(ch.metamagic ?? []), opt.name];
  else if (kind === "invocation") {
    ch.invocations = [...(ch.invocations ?? []), opt.name];
    // Beguiling Influence: proficiency in Deception and Persuasion (PHB p.110).
    if (opt.name === "Beguiling Influence") for (const s of ["deception", "persuasion"]) if (!ch.skillProficiencies.includes(s)) ch.skillProficiencies.push(s);
  } else ch.maneuvers = [...(ch.maneuvers ?? []), opt.name];
}

/** Old saves and fresh characters: the option lists exist, and maneuvers are not listed among the class features. */
export function normalizeClassOptions(data: GameData, ch: Character): void {
  const man = new Set(classOptions(data, "maneuver").map((m) => m.name));
  if (man.size > 0 && hasFeat(ch, "Combat Superiority")) ch.features = ch.features.filter((f) => !man.has(f));
  ch.metamagic ??= [];
  ch.invocations ??= [];
  ch.maneuvers ??= [];
}

/** True for a Battle Master maneuver name (these are choices, not features every Battle Master has). */
export function isManeuverName(data: GameData, name: string): boolean { return classOptions(data, "maneuver").some((m) => m.name === name); }

// ---------------------------------------------------------------- companion picks

const PREF: Record<OptionKind, readonly string[]> = {
  metamagic: ["Quickened Spell", "Twinned Spell", "Empowered Spell", "Heightened Spell", "Careful Spell", "Distant Spell", "Seeking Spell", "Transmuted Spell", "Extended Spell", "Subtle Spell"],
  invocation: ["Agonizing Blast", "Thirsting Blade", "Eldritch Smite", "Lifedrinker", "Improved Pact Weapon", "Repelling Blast", "Devil's Sight", "Eldritch Spear", "Armor of Shadows",
    "Fiendish Vigor", "Lance of Lethargy", "Eldritch Mind", "Grasp of Hadar", "Thief of Five Fates", "Mire the Mind", "Sign of Ill Omen", "Shroud of Shadow", "Chains of Carceri",
    "Maddening Hex", "Relentless Hex", "Cloak of Flies", "Tomb of Levistus", "Gift of the Protectors", "Ghostly Gaze", "One with Shadows", "Rebuke of the Talisman",
    "Protection of the Talisman", "Dreadful Word", "Sculptor of Flesh", "Beguiling Influence"],
  maneuver: ["Precision Attack", "Trip Attack", "Menacing Attack", "Riposte", "Pushing Attack", "Goading Attack", "Distracting Strike", "Parry", "Sweeping Attack", "Rally",
    "Disarming Attack", "Feinting Attack", "Quick Toss", "Maneuvering Attack", "Commander's Strike", "Lunging Attack", "Grappling Strike", "Brace",
    "Bait and Switch", "Evasive Footwork", "Ambush"],
  pact: ["Blade", "Tome", "Chain", "Talisman"],
};

/** Companion choices: the pact boon that suits its weapon, then the strongest options it qualifies for. */
export function autoPickClassOptions(data: GameData, ch: Character): string[] {
  normalizeClassOptions(data, ch);
  const picked: string[] = [];
  const kinds: OptionKind[] = ["pact", "metamagic", "invocation", "maneuver"];
  for (const kind of kinds) {
    for (let guard = 0; guard < 12 && pendingOptions(data, ch)[kind] > 0; guard++) {
      const avail = availableOptions(data, ch, kind);
      if (avail.length === 0) break;
      let order = PREF[kind];
      if (kind === "pact") {
        const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
        order = main?.weapon?.melee ? ["Blade", "Tome", "Chain", "Talisman"] : ["Tome", "Chain", "Blade", "Talisman"];
      }
      const pick = order.map((n) => avail.find((o) => o.name === n)).find(Boolean) ?? avail.find((o) => o.scope === "combat") ?? avail[0];
      if (!pick) break;
      learnOption(data, ch, kind, pick.name);
      picked.push(pick.name);
    }
  }
  return picked;
}

// ---------------------------------------------------------------- combat tags

/** Superiority dice of a Battle Master: count (4, 5 at 7th, 6 at 15th) and die (d8, d10 at 10th, d12 at 18th). PHB p.73-74. */
export function superiorityDice(ch: Character): { count: number; die: string } | undefined {
  if (!hasFeat(ch, "Combat Superiority")) return undefined;
  const L = ch.level;
  return { count: L >= 15 ? 6 : L >= 7 ? 5 : 4, die: L >= 18 ? "d12" : L >= 10 ? "d10" : "d8" };
}

/** Limited-use pools from options: superiority dice (short rest) and once-per-long-rest invocation spells. */
export function optionPools(ch: Character): Record<string, { max: number; per: "short" | "long" }> {
  const p: Record<string, { max: number; per: "short" | "long" }> = {};
  const sup = superiorityDice(ch);
  if (sup) p["Superiority Dice"] = { max: sup.count, per: "short" };
  for (const inv of ch.invocations ?? []) { const g = INVOCATION_SPELLS[inv]; if (g && g.mode !== "atwill") p[inv] = { max: 1, per: "long" }; }
  // Invocations with their own uses (XGtE p.56-57, TCE p.71): once per short rest, once per long rest, or proficiency-bonus times per long rest.
  const inv = ch.invocations ?? [];
  for (const n of ["Cloak of Flies", "Ghostly Gaze", "Tomb of Levistus"]) if (inv.includes(n)) p[n] = { max: 1, per: "short" };
  if (inv.includes("Gift of the Protectors")) p["Gift of the Protectors"] = { max: 1, per: "long" };
  if (inv.includes("Protection of the Talisman")) p["Protection of the Talisman"] = { max: proficiencyBonus(ch.level), per: "long" };
  if (ch.pactBoon === "Talisman") p["Pact of the Talisman"] = { max: proficiencyBonus(ch.level), per: "long" };
  return p;
}

const slug = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/**
 * Tags a combatant carries for its options: "meta:Quickened Spell", "inv:agonizing-blast", "agonizing:3", "pact:blade",
 * "grant:<mode>:<pool>:<self>:<level>:<Spell>", "maneuver:Trip Attack", "sup-die:d8", "maneuver-dc:14".
 */
export function classOptionTags(ch: Character): string[] {
  const out: string[] = [];
  const cha = abilityMod(ch.abilities.cha);
  for (const m of ch.metamagic ?? []) out.push(`meta:${m}`);
  if (ch.pactBoon) out.push(`pact:${ch.pactBoon.toLowerCase()}`);
  for (const inv of ch.invocations ?? []) {
    out.push(`inv:${slug(inv)}`);
    const g = INVOCATION_SPELLS[inv];
    const classKnown = g && [...ch.knownSpells, ...ch.preparedSpells].some((x) => x.toLowerCase() === g.spell.toLowerCase());
    if (g && !(classKnown && g.mode !== "atwill")) out.push(`grant:${g.mode}:${g.mode === "atwill" ? "-" : inv}:${g.self ? 1 : 0}:${g.as ?? 0}:${g.spell}`);
  }
  if ((ch.invocations ?? []).includes("Agonizing Blast")) out.push(`agonizing:${cha}`);
  const sup = superiorityDice(ch);
  if (sup) {
    for (const m of ch.maneuvers ?? []) out.push(`maneuver:${m}`);
    // Maneuver save DC: 8 + proficiency + Strength or Dexterity modifier (your choice): the better one. PHB p.74.
    const best = Math.max(abilityMod(ch.abilities.str), abilityMod(ch.abilities.dex));
    out.push(`sup-die:${sup.die}`, `maneuver-dc:${8 + proficiencyBonus(ch.level) + best}`);
  }
  return out;
}

/** Spells an option lets the character cast (added to its combat spell list). */
export function grantedSpells(ch: Character): string[] {
  return (ch.invocations ?? []).flatMap((inv) => (INVOCATION_SPELLS[inv] ? [(INVOCATION_SPELLS[inv] as { spell: string }).spell] : []));
}

/**
 * Pact of the Blade (PHB p.107): the weapon in the warlock's main hand is the pact weapon: proficient, magical for overcoming
 * resistance. Improved Pact Weapon (XGtE p.57): +1 to attack and damage unless it already has a magic bonus, and the pact weapon
 * may be a shortbow, longbow, light crossbow or heavy crossbow. Lifedrinker (PHB p.111): + Cha mod (min 1) necrotic on a hit.
 * Null when that weapon is not a pact weapon.
 */
export function pactWeapon(data: GameData, ch: Character, slot: "mainHand" | "offHand", itemName: string): { plus: number; lifedrinker: number } | null {
  if (ch.pactBoon !== "Blade" || slot !== "mainHand") return null;
  const item = data.items.find(itemName);
  const w = item?.weapon;
  if (!w) return null;
  const inv = ch.invocations ?? [];
  const improved = inv.includes("Improved Pact Weapon");
  if (!w.melee && !(improved && /^(shortbow|longbow|light crossbow|heavy crossbow)$/i.test(item.name))) return null;
  return { plus: improved && !(item.magic?.bonus) ? 1 : 0, lifedrinker: inv.includes("Lifedrinker") ? Math.max(1, abilityMod(ch.abilities.cha)) : 0 };
}

/** Thirsting Blade (PHB p.111): two attacks with the pact weapon when taking the Attack action. */
export const thirstingBlade = (ch: Character): boolean => ch.pactBoon === "Blade" && (ch.invocations ?? []).includes("Thirsting Blade");

/** Darkness-piercing sight from Devil's Sight (120 ft, magical darkness included). PHB p.110. */
export const devilsSightFeet = (ch: Character): number => ((ch.invocations ?? []).includes("Devil's Sight") ? 120 : 0);

/** Sheet line for a known option: name plus how much of it plays out in a fight. */
export function optionScopeLabel(o: ClassOption): string {
  return o.scope === "combat" ? "" : o.scope === "spell" ? `casts ${INVOCATION_SPELLS[o.name]?.spell}` : o.scope === "narrative" ? "narrative only" : "not modelled in combat";
}

