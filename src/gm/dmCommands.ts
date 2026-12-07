/**
 * The player's instant, offline "ask the DM" command interpreter, grounded in
 * the loaded book catalogs (the 5e Player's Handbook lets a player ask the DM
 * about their character, their surroundings and the rules).
 *
 * One job: answer slash-commands from catalog text plus the hero's live state.
 * Pure output (plain text lines, no ANSI, no markdown) except that /roll
 * advances the run's seeded rng through withRng so replays stay deterministic.
 */
import { type Ability, type Monster, type Spell, entryNames } from "../data/schema.js";
import type { Catalog, GameData } from "../engine/data.js";
import {
  armorClass,
  carryCapacity,
  carriedWeight,
  maxSlots,
  proficiency,
  resolveRaceBonuses,
  saveBonus,
  skillBonus,
  slotsRemaining,
  type Character,
} from "../engine/character.js";
import { parseDice, roll } from "../engine/dice.js";
import { ABILITY_ORDER, SKILLS, XP_FOR_LEVEL, abilityMod, formatCopper } from "../engine/tables.js";
import { type ActionResult, runAction } from "../game/actions.js";
import { withRng } from "../game/explore.js";
import { runImprovTool } from "../game/improv.js";
import { npcListLines } from "../game/npcs.js";
import { directionVector } from "../game/scene.js";
import { storyForPlayer } from "./story.js";
import type { GameState } from "../game/state.js";

export interface DmReply {
  lines: string[];
  /** True when the command changed the run (a move, attack, rest...): the caller must flush dice, death and combat state. */
  mutated: boolean;
}

export interface DmCommand {
  name: string;
  usage: string;
  summary: string;
  aliases?: string[];
}

export const DM_COMMANDS: readonly DmCommand[] = [
  { name: "help", usage: "/help", summary: "Show this command list." },
  { name: "me", usage: "/me", summary: "Character sheet summary of your hero." },
  { name: "inventory", usage: "/inventory", summary: "Pack, equipped marks, weight and coin.", aliases: ["inv"] },
  { name: "spells", usage: "/spells", summary: "Cantrips and spells by level, slots used and total." },
  { name: "skills", usage: "/skills", summary: "All 18 skills with bonuses (* proficient, ** expert)." },
  { name: "features", usage: "/features", summary: "Class, race and background features your hero has." },
  { name: "spell", usage: "/spell <name>", summary: "Look up a spell; shows whether your hero knows it." },
  { name: "monster", usage: "/monster <name>", summary: "Look up a monster stat block." },
  { name: "item", usage: "/item <name>", summary: "Look up an item; shows whether you carry it." },
  { name: "class", usage: "/class <name>", summary: "Look up a class." },
  { name: "race", usage: "/race <name>", summary: "Look up a race." },
  { name: "background", usage: "/background <name>", summary: "Look up a background." },
  { name: "feat", usage: "/feat <name>", summary: "Look up a feat." },
  { name: "rule", usage: "/rule <topic>", summary: "Look up a rules topic." },
  { name: "condition", usage: "/condition <name>", summary: "Look up a condition." },
  { name: "lore", usage: "/lore <topic>", summary: "Look up a lore entry." },
  { name: "roll", usage: "/roll <dice>", summary: "Roll dice, e.g. /roll 2d6+3 (max 20 dice, 1000 sides)." },
  { name: "where", usage: "/where", summary: "Floor depth, light status and hero position." },
  { name: "move", usage: "/move <direction> [feet]", summary: "Move, e.g. /move right 20 (up/down/left/right, north-east...)." },
  { name: "go", usage: "/go <target>", summary: "Travel toward stairs, tavern, market, temple, ruin, a name or x,y." },
  { name: "npcs", usage: "/npcs", summary: "People in sight and people you have met on this floor." },
  { name: "talk", usage: "/talk <name>", summary: "Walk up to a person in sight (within 30 ft) and speak with them." },
  { name: "insight", usage: "/insight <name>", summary: "Read a person in sight (Wisdom/Insight): ideal, bond, flaw or secret by the roll." },
  { name: "attack", usage: "/attack <foe> [with <weapon>]", summary: "Attack a visible foe on your turn." },
  { name: "cast", usage: "/cast <spell> [at <target>[, <target>]]", summary: "Cast a spell, optionally aimed (foe, ally, self or x,y)." },
  { name: "dodge", usage: "/dodge", summary: "Take the Dodge action." },
  { name: "dash", usage: "/dash", summary: "Take the Dash action." },
  { name: "disengage", usage: "/disengage", summary: "Take the Disengage action." },
  { name: "hide", usage: "/hide", summary: "Take the Hide action." },
  { name: "assist", usage: "/assist <ally>", summary: "Take the Help action for an ally." },
  { name: "end", usage: "/end", summary: "End your turn (the enemies then act).", aliases: ["endturn"] },
  { name: "potion", usage: "/potion <item> [on <ally>]", summary: "Drink or give a healing potion." },
  { name: "rest", usage: "/rest short|long", summary: "Rest for an hour or eight (not in a fight)." },
  { name: "light", usage: "/light [on|off]", summary: "Light or snuff your light." },
  { name: "descend", usage: "/descend", summary: "Go down: from a dungeon entrance or gate on the surface, or the stairs down inside a dungeon (stand on it first)." },
  { name: "ascend", usage: "/ascend", summary: "Climb from the arrival stairs of a dungeon floor back to the surface." },
  { name: "portal", usage: "/portal", summary: "Step through the teleportation circle you stand on.", aliases: ["teleport"] },
  { name: "ambush", usage: "/ambush [target]", summary: "Sneak attack a spotted, unaware group." },
  { name: "look", usage: "/look", summary: "Perception check: look around and search.", aliases: ["search"] },
  { name: "scene", usage: "/scene", summary: "What the GM sees: location, enemies, battlefield." },
  { name: "story", usage: "/story", summary: "The tale so far: premise and the acts done or current (no spoilers)." },
  { name: "wait", usage: "/wait [seconds]", summary: "Let time pass (default 6 s)." },
];

/** Profile is added to Character by another change; read it structurally so this file compiles either way. */
interface Profile {
  alignment?: string;
  age?: string;
  height?: string;
  weight?: string;
  hair?: string;
  eyes?: string;
  skin?: string;
  appearance?: string;
  backstory?: string;
  trait?: string;
  ideal?: string;
  bond?: string;
  flaw?: string;
}

/** Wraps paragraphs to `width` columns. Pre: width >= 20. Post: every line is <= width. */
function wrapText(text: string, width = 100): string[] {
  const out: string[] = [];
  const pushWord = (line: string, word: string): string => {
    while (word.length > width) {
      if (line) {
        out.push(line);
        line = "";
      }
      out.push(word.slice(0, width));
      word = word.slice(width);
    }
    if (!line) return word;
    if (line.length + 1 + word.length <= width) return `${line} ${word}`;
    out.push(line);
    return word;
  };
  for (const raw of text.split("\n")) {
    const words = raw.split(/\s+/).filter((w) => w.length > 0);
    if (words.length === 0) continue;
    let line = "";
    for (const w of words) line = pushWord(line, w);
    if (line) out.push(line);
  }
  return out;
}

/** Enforces the 100-column contract on already-built lines. */
const fit = (lines: string[]): string[] =>
  lines.flatMap((l) => (l.length <= 100 ? [l] : wrapText(l)));

const sgn = (n: number): string => (n >= 0 ? `+${n}` : `${n}`);

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** "animal handling" -> "Animal Handling". */
const titleSkill = (s: string): string => s.replace(/\b\w/g, (c) => c.toUpperCase());

type Found<T> =
  | { kind: "entry"; entry: T }
  | { kind: "suggest"; suggestions: T[] }
  | { kind: "none" };

/**
 * Exact match first, else the top-3 fuzzy matches: one hit is shown, several
 * are offered as suggestions. Post: suggestions has 2 or 3 entries.
 */
function lookup<T>(cat: Catalog<T>, query: string): Found<T> {
  const hit = cat.find(query);
  if (hit) return { kind: "entry", entry: hit };
  const suggestions = cat.search(query, 3);
  if (suggestions.length === 1) return { kind: "entry", entry: suggestions[0] as T };
  if (suggestions.length > 1) return { kind: "suggest", suggestions: [...suggestions] };
  return { kind: "none" };
}

function suggestLines<T>(what: string, query: string, suggestions: readonly T[]): string[] {
  return [`"${query}" matches several ${what}. Did you mean:`, ...suggestions.map((s) => `- ${entryNames(s)[0] ?? "?"}`)];
}

const missingArg = (usage: string): string[] => [`Usage: ${usage}.`];

function helpLines(): string[] {
  return [
    "Ask the DM (answered from the books, no roll needed):",
    ...DM_COMMANDS.map((c) => `${c.usage} - ${c.summary}`),
  ];
}

const heroOf = (g: GameState): Character | undefined => g.party[0] as Character | undefined;

const knowsSpell = (ch: Character, name: string): boolean =>
  ch.knownSpells.some((s) => s.toLowerCase() === name.toLowerCase());

const hasPrepared = (ch: Character, name: string): boolean =>
  ch.preparedSpells.some((s) => s.toLowerCase() === name.toLowerCase());

function heroLanguages(data: GameData, ch: Character): string[] {
  // Character.languages is added by another change; read it structurally so this compiles either way.
  const withLanguages = ch as unknown as { languages?: string[] };
  if (withLanguages.languages && withLanguages.languages.length > 0) return [...withLanguages.languages];
  try {
    return resolveRaceBonuses(data, ch.raceName).languages;
  } catch {
    return [];
  }
}

function heroSpeed(data: GameData, ch: Character): number {
  try {
    return resolveRaceBonuses(data, ch.raceName).speed;
  } catch {
    return 30;
  }
}

// ---------------------------------------------------------------- hero pages

export function meLines(data: GameData, g: GameState, who?: Character): string[] {
  const ch = who ?? heroOf(g);
  if (!ch) return ["You have no hero to describe."];
  const sub = ch.subclassName ? ` (${ch.subclassName})` : "";
  const next = ch.level < 20 ? XP_FOR_LEVEL[ch.level] : undefined;
  const lines = [
    `${ch.name} - level ${ch.level} ${ch.raceName} ${ch.className}${sub}, ${ch.backgroundName}`,
    `XP ${ch.xp}${next !== undefined ? ` (next level at ${next})` : ""} | HP ${ch.hp.current}/${ch.hp.max}${ch.hp.temp > 0 ? ` (+${ch.hp.temp} temp)` : ""} | AC ${armorClass(data, ch)}`,
    `Speed ${heroSpeed(data, ch)} ft | Proficiency +${proficiency(ch)} | Hit dice ${ch.hitDiceLeft}/${ch.level}`,
    ABILITY_ORDER.map((a) => `${a.toUpperCase()} ${ch.abilities[a]} (${sgn(abilityMod(ch.abilities[a]))})`).join("  "),
    `Saves: ${ABILITY_ORDER.map((a) => `${cap(a)} ${sgn(saveBonus(ch, a))}${ch.saveProficiencies.includes(a) ? "*" : ""}`).join("  ")}`,
    `Skill proficiencies: ${ch.skillProficiencies.length > 0 ? [...ch.skillProficiencies].map(titleSkill).sort().join(", ") : "none"}`,
    `Languages: ${heroLanguages(data, ch).join(", ") || "none"}`,
  ];
  // Character.profile is added by another change; read it structurally so this compiles either way.
  const withProfile = ch as unknown as { profile?: Profile };
  const profile = withProfile.profile;
  if (profile) {
    if (profile.alignment) lines.push(`Alignment: ${profile.alignment}`);
    const bits = [
      profile.age ? `age ${profile.age}` : "",
      profile.height ? `height ${profile.height}` : "",
      profile.weight ? `weight ${profile.weight}` : "",
      profile.hair ? `hair ${profile.hair}` : "",
      profile.eyes ? `eyes ${profile.eyes}` : "",
      profile.skin ? `skin ${profile.skin}` : "",
    ].filter((b) => b.length > 0);
    if (bits.length > 0) lines.push(bits.join("; "));
    if (profile.appearance) lines.push(`Appearance: ${profile.appearance}`);
    if (profile.trait) lines.push(`Trait: ${profile.trait}`);
    if (profile.ideal) lines.push(`Ideal: ${profile.ideal}`);
    if (profile.bond) lines.push(`Bond: ${profile.bond}`);
    if (profile.flaw) lines.push(`Flaw: ${profile.flaw}`);
    if (profile.backstory) lines.push(`Backstory: ${profile.backstory}`);
  }
  return lines;
}

export function inventoryLines(data: GameData, g: GameState, who?: Character): string[] {
  const ch = who ?? heroOf(g);
  if (!ch) return ["You have no hero to describe."];
  const eq = ch.equipment;
  const lines = [
    `${ch.name} carries ${carriedWeight(data, ch).toFixed(1)} of ${carryCapacity(ch)} lb. Coin: ${formatCopper(ch.cp)}.`,
  ];
  if (ch.inventory.length === 0) lines.push("Pack is empty.");
  for (const e of ch.inventory) {
    const low = e.name.toLowerCase();
    const marks: string[] = [];
    if (eq.mainHand?.toLowerCase() === low) marks.push("main hand");
    if (eq.offHand?.toLowerCase() === low) marks.push("off hand");
    if (eq.armor?.toLowerCase() === low) marks.push("armor");
    const w = data.items.find(e.name)?.weight ?? 0;
    lines.push(`- ${e.name} x${e.qty}${marks.length > 0 ? ` (${marks.join(", ")})` : ""}${w > 0 ? `, ${(w * e.qty).toFixed(1)} lb` : ""}`);
  }
  return lines;
}

export function spellsLines(data: GameData, g: GameState, who?: Character): string[] {
  const ch = who ?? heroOf(g);
  if (!ch) return ["You have no hero to describe."];
  const levelOf = (name: string): number | undefined => data.spells.find(name)?.level;
  const lines = [`${ch.name} spells (* prepared):`];
  const cantrips = [...new Set(ch.knownSpells.filter((n) => levelOf(n) === 0))].sort();
  lines.push(`Cantrips: ${cantrips.length > 0 ? cantrips.join(", ") : "none"}`);
  const max = maxSlots(data, ch);
  const left = slotsRemaining(data, ch);
  const all = [...new Set([...ch.knownSpells, ...ch.preparedSpells])];
  let anyLeveled = false;
  for (let level = 1; level <= 9; level++) {
    const names = all.filter((n) => levelOf(n) === level).sort();
    if (names.length === 0 && (max[level - 1] ?? 0) === 0) continue;
    anyLeveled = true;
    const marked = names.map((n) => (hasPrepared(ch, n) ? `${n}*` : n));
    lines.push(`Level ${level} slots ${left[level - 1] ?? 0}/${max[level - 1] ?? 0} left: ${marked.length > 0 ? marked.join(", ") : "none"}`);
  }
  if (!anyLeveled) lines.push("No leveled spells known.");
  return lines;
}

export function skillsLines(_data: GameData, g: GameState, who?: Character): string[] {
  const ch = who ?? heroOf(g);
  if (!ch) return ["You have no hero to describe."];
  const lines = [`${ch.name} skills (* proficient, ** expert):`];
  for (const skill of Object.keys(SKILLS)) {
    const key = skill.toLowerCase();
    const mark = ch.expertise.includes(key) ? "**" : ch.skillProficiencies.includes(key) ? "*" : "";
    const ab = SKILLS[skill] as Ability;
    lines.push(`${titleSkill(skill)} (${ab.toUpperCase()}) ${sgn(skillBonus(ch, skill))}${mark}`);
  }
  return lines;
}

function featureText(
  data: GameData,
  ch: Character,
  name: string,
): { text: string; from: string } | undefined {
  const low = name.toLowerCase();
  const cls = data.classes.find(ch.className);
  const classHit = cls?.features.find((f) => f.name.toLowerCase() === low);
  if (classHit) return { text: classHit.text, from: cls?.name ?? ch.className };
  if (ch.subclassName) {
    const sub = data.subclasses.find(ch.subclassName);
    const subHit = sub?.features.find((f) => f.name.toLowerCase() === low);
    if (subHit) return { text: subHit.text, from: sub?.name ?? ch.subclassName };
  }
  const chain = [data.races.find(ch.raceName)];
  const parent = chain[0]?.parent ? data.races.find(chain[0]?.parent as string) : undefined;
  if (parent) chain.push(parent);
  for (const r of chain) {
    if (!r) continue;
    const trait = r.traits.find((t) => t.name.toLowerCase() === low);
    if (trait) return { text: trait.text, from: r.name };
  }
  const bg = data.backgrounds.find(ch.backgroundName);
  if (bg && bg.feature.name.toLowerCase() === low) return { text: bg.feature.text, from: bg.name };
  return undefined;
}

const shorten = (text: string, limit = 400): string => {
  if (text.length <= limit) return text;
  const cut = text.lastIndexOf(" ", limit);
  return `${text.slice(0, cut > 0 ? cut : limit)}...`;
};

export function featuresLines(data: GameData, g: GameState, who?: Character): string[] {
  const ch = who ?? heroOf(g);
  if (!ch) return ["You have no hero to describe."];
  const lines = [`${ch.name} features:`];
  if (ch.features.length === 0 && ch.feats.length === 0) lines.push("No features yet.");
  for (const name of ch.features) {
    const hit = featureText(data, ch, name);
    if (hit) lines.push(...wrapText(`- ${name} (${hit.from}): ${shorten(hit.text)}`));
    else lines.push(`- ${name}`);
  }
  for (const name of ch.feats) {
    const feat = data.feats.find(name);
    if (feat) lines.push(...wrapText(`- Feat ${feat.name}: ${shorten(feat.summary)}`));
    else lines.push(`- Feat ${name}`);
  }
  return lines;
}

// ---------------------------------------------------------------- book pages

function spellLines(data: GameData, g: GameState, query: string): string[] {
  if (!query) return missingArg("/spell <name>");
  const found = lookup(data.spells, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No spell called "${query}".`] : suggestLines("spells", query, found.suggestions);
  }
  const s: Spell = found.entry;
  const level = s.level === 0 ? "cantrip" : `level ${s.level}`;
  const comp = [
    s.components.v ? "V" : "",
    s.components.s ? "S" : "",
    s.components.m ? `M (${s.components.m})` : "",
  ].filter((c) => c.length > 0);
  const lines = [
    `${s.name} - ${level} ${s.school}${s.ritual ? " (ritual)" : ""}${s.concentration ? " (concentration)" : ""}`,
    `Casting time: ${s.castingTime} | Range: ${s.range} | Duration: ${s.duration}`,
    `Components: ${comp.length > 0 ? comp.join(", ") : "none"} | Classes: ${s.classes.length > 0 ? s.classes.join(", ") : "none"}`,
    ...wrapText(s.summary),
  ];
  if (s.higherLevels) lines.push(...wrapText(`At higher levels: ${s.higherLevels}`));
  const ch = heroOf(g);
  if (ch) {
    const status = s.level === 0
      ? knowsSpell(ch, s.name) ? "a known cantrip" : "not known"
      : hasPrepared(ch, s.name) ? "prepared" : knowsSpell(ch, s.name) ? "known but not prepared" : "not known";
    let slotBit = "";
    if (s.level > 0) {
      slotBit = ` | level ${s.level} slots left ${(slotsRemaining(data, ch)[s.level - 1] ?? 0)}/${(maxSlots(data, ch)[s.level - 1] ?? 0)}`;
    }
    lines.push(`Your hero: ${status}${slotBit}.`);
  }
  return lines;
}

function speedText(m: Monster): string {
  const parts = Object.entries(m.speed)
    .filter(([, v]) => v > 0)
    .map(([k, v]) => (k === "walk" ? `${v} ft` : `${k} ${v} ft`));
  if (m.speed["hover"] === 1) parts.push("hover");
  return parts.join(", ") || "0 ft";
}

function monsterLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/monster <name>");
  const found = lookup(data.monsters, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No monster called "${query}".`] : suggestLines("monsters", query, found.suggestions);
  }
  const m = found.entry;
  const tags = m.tags.length > 0 ? ` (${m.tags.join(", ")})` : "";
  const lines = [
    `${m.name} - ${m.size} ${m.type}${tags}, ${m.alignment}`,
    `CR ${m.cr} (${m.xp} XP) | AC ${m.ac.value}${m.ac.note ? ` (${m.ac.note})` : ""} | HP ${m.hp.average} (${m.hp.dice})`,
    `Speed: ${speedText(m)} | Passive Perception ${m.passivePerception}`,
    ABILITY_ORDER.map((a) => `${a.toUpperCase()} ${m.abilities[a]} (${sgn(abilityMod(m.abilities[a]))})`).join("  "),
    `Senses: ${m.senses.length > 0 ? m.senses.join("; ") : "none"} | Languages: ${m.languages.length > 0 ? m.languages.join(", ") : "none"}`,
  ];
  if (m.traits.length > 0) lines.push(`Traits: ${m.traits.map((t) => t.name).join("; ")}`);
  const actions = [...m.actions, ...m.bonusActions, ...m.reactions].map((a) => a.name);
  if (m.legendary) actions.push(...m.legendary.actions.map((a) => `${a.name} (legendary)`));
  if (actions.length > 0) lines.push(`Actions: ${actions.join("; ")}`);
  if (m.summary) lines.push(...wrapText(m.summary));
  return lines;
}

function itemLines(data: GameData, g: GameState, query: string): string[] {
  if (!query) return missingArg("/item <name>");
  const found = lookup(data.items, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No item called "${query}".`] : suggestLines("items", query, found.suggestions);
  }
  const item = found.entry;
  const lines = [`${item.name} - ${item.kind}${item.rarity ? ` (${item.rarity})` : ""}`];
  const facts: string[] = [];
  if (item.cost) facts.push(`Cost: ${item.cost.amount} ${item.cost.unit}`);
  if (item.weight !== undefined) facts.push(`Weight: ${item.weight} lb`);
  if (facts.length > 0) lines.push(facts.join(" | "));
  if (item.weapon) {
    const dmg = item.weapon.damage ? `${item.weapon.damage.dice} ${item.weapon.damage.type}` : "no damage";
    const extra = [
      item.weapon.versatile ? `versatile ${item.weapon.versatile}` : "",
      item.weapon.properties.length > 0 ? item.weapon.properties.join(", ") : "",
      item.weapon.range ? `range ${item.weapon.range}` : "",
    ].filter((p) => p.length > 0);
    lines.push(`Weapon (${item.weapon.category}, ${item.weapon.melee ? "melee" : "ranged"}): ${dmg}${extra.length > 0 ? `; ${extra.join("; ")}` : ""}`);
  }
  if (item.armor) {
    lines.push(`Armor (${item.armor.category}): base AC ${item.armor.baseAc}${item.armor.stealthDisadvantage ? ", stealth disadvantage" : ""}`);
  }
  lines.push(...wrapText(item.summary));
  const ch = heroOf(g);
  if (ch) {
    const owned = ch.inventory.find((e) => e.name.toLowerCase() === item.name.toLowerCase());
    if (!owned) lines.push("Not in your pack.");
    else {
      const eq = ch.equipment;
      const low = item.name.toLowerCase();
      const slot = eq.mainHand?.toLowerCase() === low ? "main hand" : eq.offHand?.toLowerCase() === low ? "off hand" : eq.armor?.toLowerCase() === low ? "armor" : "";
      lines.push(`You carry ${owned.qty}${slot ? ` (equipped: ${slot})` : ""}.`);
    }
  }
  return lines;
}

function classLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/class <name>");
  const found = lookup(data.classes, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No class called "${query}".`] : suggestLines("classes", query, found.suggestions);
  }
  const c = found.entry;
  const lines = [
    `${c.name} - hit die d${c.hitDie}, ${c.subclassTitle} at level ${c.subclassLevel}`,
    `Saves: ${c.savingThrows.map(cap).join(", ")} | Skills: choose ${c.skillChoices.count} from ${c.skillChoices.from.join(", ")}`,
  ];
  if (c.spellcasting && c.spellcasting.kind !== "none") {
    lines.push(`Spellcasting: ${c.spellcasting.ability} (${c.spellcasting.kind}${c.spellcasting.prepared ? ", prepared" : ""})`);
  }
  lines.push(`Features: ${c.features.map((f) => `${f.name} (level ${f.level})`).join("; ")}`);
  lines.push(...wrapText(c.summary));
  return lines;
}

function raceLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/race <name>");
  const found = lookup(data.races, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No race called "${query}".`] : suggestLines("races", query, found.suggestions);
  }
  const r = found.entry;
  const other = Object.entries(r.speedOther).map(([k, v]) => `${k} ${v} ft`).join(", ");
  const lines = [
    `${r.name}${r.parent ? ` (subrace of ${r.parent})` : ""} - ${r.size}, speed ${r.speed} ft${other ? `, ${other}` : ""}`,
    `Languages: ${r.languages.length > 0 ? r.languages.join(", ") : "none"}`,
  ];
  if (r.traits.length > 0) lines.push(`Traits: ${r.traits.map((t) => t.name).join("; ")}`);
  lines.push(...wrapText(r.summary));
  return lines;
}

function backgroundLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/background <name>");
  const found = lookup(data.backgrounds, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No background called "${query}".`] : suggestLines("backgrounds", query, found.suggestions);
  }
  const b = found.entry;
  return [
    `${b.name} - skills: ${b.skills.join(", ")}`,
    ...wrapText(`Feature: ${b.feature.name} - ${b.feature.text}`),
    `Equipment: ${b.equipment.join("; ")}`,
    ...wrapText(b.summary),
  ];
}

function featLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/feat <name>");
  const found = lookup(data.feats, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No feat called "${query}".`] : suggestLines("feats", query, found.suggestions);
  }
  const f = found.entry;
  const lines = [`${f.name}${f.prerequisite ? ` (requires: ${f.prerequisite})` : ""}`];
  for (const b of f.benefits) lines.push(...wrapText(`- ${b}`));
  lines.push(...wrapText(f.summary));
  return lines;
}

function ruleSectionLines(title: string, text: string, tables: readonly { name: string; columns: string[]; rows: string[][] }[]): string[] {
  const lines = [title, ...wrapText(text)];
  for (const t of tables.slice(0, 2)) {
    lines.push(`Table: ${t.name}`);
    lines.push(t.columns.join(" | "));
    for (const row of t.rows.slice(0, 6)) lines.push(row.join(" | "));
  }
  return lines;
}

function ruleLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/rule <topic>");
  const found = lookup(data.rules, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No rule on "${query}".`] : suggestLines("rules", query, found.suggestions);
  }
  const sec = found.entry;
  return ruleSectionLines(sec.title, sec.text, sec.tables);
}

function conditionLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/condition <name>");
  const found = lookup(data.rules, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No condition called "${query}".`] : suggestLines("conditions", query, found.suggestions);
  }
  const sec = found.entry;
  return ruleSectionLines(sec.title, sec.text, sec.tables);
}

function loreLines(data: GameData, _g: GameState, query: string): string[] {
  if (!query) return missingArg("/lore <topic>");
  const found = lookup(data.lore, query);
  if (found.kind !== "entry") {
    return found.kind === "none" ? [`No lore on "${query}".`] : suggestLines("lore", query, found.suggestions);
  }
  const e = found.entry;
  const lines = [
    `${e.name} (${e.kind}${e.setting ? `, ${e.setting}` : ""})`,
    ...wrapText(e.summary),
  ];
  for (const d of e.details.slice(0, 4)) lines.push(...wrapText(`- ${d.name}: ${shorten(d.text)}`));
  return lines;
}

// ---------------------------------------------------------------- roll/where

function rollLines(g: GameState, query: string): string[] {
  const expr = query.replace(/\s+/g, "");
  if (!expr) return missingArg("/roll <dice>");
  let parsed: { count: number; sides: number };
  try {
    parsed = parseDice(expr);
  } catch {
    return [`I cannot roll "${query}". Try something like /roll 2d6+3.`];
  }
  if (parsed.count > 20) return ["Even a dragon cannot catch that many dice. I roll at most 20 dice."];
  if (parsed.sides > 1000) return ["That die is bigger than the dungeon. I roll at most 1000 sides."];
  const result = withRng(g, (rng) => roll(expr, rng));
  if (result.rolls.length === 0) return [`Rolled ${expr} = ${result.total}.`];
  let text = `Rolled ${expr}: ${result.rolls.join(" + ")}`;
  if (result.modifier > 0) text += ` + ${result.modifier}`;
  else if (result.modifier < 0) text += ` - ${-result.modifier}`;
  return [`${text} = ${result.total}.`];
}

function whereLines(_data: GameData, g: GameState): string[] {
  const lines = [`Floor ${g.depth} of ${g.finalDepth}.`];
  lines.push(
    g.light.lit
      ? `Light: burning ${g.light.kind ?? "light"} (${g.light.secondsLeft}s of fuel left).`
      : "Light: out. You are in darkness unless you can see without it.",
  );
  const p = g.floor.positions[0] as { x?: number; y?: number } | undefined;
  lines.push(p && typeof p.x === "number" && typeof p.y === "number" ? `You are at (${p.x}, ${p.y}).` : "You are on this floor.");
  return lines;
}

// ---------------------------------------------------------------- entry point

/** Splits "a, b and c" style target lists. Pre: none. Post: trimmed non-empty names. */
const splitTargets = (s: string): string[] => s.split(/\s*(?:,|\band\b)\s*/i).map((t) => t.trim()).filter(Boolean);

/**
 * Maps an action slash-command to an engine action (null when `cmd` is no action command).
 * Pre: `cmd` lowercase, `arg` trimmed. Post: the action result with `mutated` true. Throws: never.
 */
function runActionCommand(data: GameData, g: GameState, cmd: string, arg: string): { lines: string[]; mutated: boolean } | null {
  const usage = (u: string): { lines: string[]; mutated: boolean } => ({ lines: [`Usage: ${u}`], mutated: false });
  const go = (name: string, args: Record<string, unknown>): { lines: string[]; mutated: boolean } => {
    const r: ActionResult | null = runAction(data, g, name, args);
    if (!r) return usage("/help");
    return { lines: r.text.split("\n"), mutated: true };
  };
  switch (cmd) {
    case "move": {
      const parts = arg.split(/\s+/).filter(Boolean);
      if (parts.length === 0) return usage("/move <direction> [feet]");
      const last = parts[parts.length - 1] ?? "";
      const feet = /^\d+$/.test(last) ? Number(last) : undefined;
      const dir = (feet === undefined ? parts : parts.slice(0, -1)).join(" ");
      if (!directionVector(dir)) return usage("/move <direction> [feet]  (direction: up, down, left, right, north-east...)");
      return go("move", { direction: dir, ...(feet === undefined ? {} : { feet }) });
    }
    case "talk": return arg ? go("talk_to_npc", { npc: arg, forPlayer: true }) : usage("/talk <name>");
    case "insight": return arg ? go("insight_check", { npc: arg }) : usage("/insight <name>");
    case "go": return arg ? go("move", { toward: arg.replace(/^to\s+/i, "") }) : usage("/go <target>");
    case "attack": {
      if (!arg) return usage("/attack <foe> [with <weapon>]");
      const [foe = "", weapon] = arg.split(/\s+(?:with|using)\s+/i);
      return go("attack", { target: foe.trim(), ...(weapon ? { weapon: weapon.trim() } : {}) });
    }
    case "dodge": case "dash": case "disengage": case "hide": return go(cmd, {});
    case "assist": return arg ? go("help", { ally: arg }) : usage("/assist <ally>");
    case "end": case "endturn": return go("end_turn", {});
    case "potion": {
      if (!arg) return usage("/potion <item> [on <ally>]");
      const [item = "", target] = arg.split(/\s+(?:on|to)\s+/i);
      return go("use_potion", { item: item.trim(), ...(target ? { target: target.trim() } : {}) });
    }
    case "rest": return arg === "short" || arg === "long" ? go("rest", { kind: arg }) : usage("/rest short|long");
    case "light": return go("light", arg === "on" ? { on: true } : arg === "off" ? { on: false } : {});
    case "descend": return go("descend", {});
    case "ascend": return go("ascend", {});
    case "portal": case "teleport": return go("use_portal", {});
    case "ambush": return go("ambush", arg ? { target: arg } : {});
    case "look": case "search": return go("perception_check", {});
    case "scene": return go("scene", {});
    case "wait": return go("wait", /^\d+$/.test(arg) ? { seconds: Number(arg) } : {});
    case "cast": {
      if (!arg) return usage("/cast <spell> [at <target>[, <target>]]");
      const [spell = "", at] = arg.split(/\s+at\s+/i);
      const targets = at ? splitTargets(at) : [];
      const point = targets.length === 1 && /^\d+\s*,\s*\d+$/.test(targets[0] ?? "") ? (targets[0] ?? "") : undefined;
      const call = { id: "cmd", name: "cast_spell", arguments: { spell: spell.trim(), ...(targets.length > 0 && !point ? { targets } : {}), ...(point ? { point } : {}) } };
      const res = JSON.parse(runImprovTool(data, g, call)) as { error?: string; name?: string; log?: string[]; slotUsed?: number | null };
      if (res.error) return { lines: [res.error], mutated: false };
      const used = res.slotUsed === null || res.slotUsed === undefined ? "" : ` (level ${res.slotUsed} slot)`;
      return { lines: [`You cast ${res.name ?? spell}${used}.`, ...(res.log ?? [])], mutated: true };
    }
    default: return null;
  }
}

/**
 * Runs one slash-command against the books and the run state.
 * Pre: input is trimmed. Returns null when input is not a command (the caller
 * sends it to the GM instead). Never throws for user input: unknown commands
 * get a reply listing the commands.
 */
export function runDmCommand(data: GameData, g: GameState, input: string): DmReply | null {
  if (!input.startsWith("/")) return null;
  const body = input.slice(1).trim();
  const m = /^(\S+)(?:\s+(.*))?$/.exec(body);
  if (!m) return { lines: fit(helpLines()), mutated: false };
  const cmd = (m[1] ?? "").toLowerCase();
  const arg = (m[2] ?? "").trim();

  const acted = runActionCommand(data, g, cmd, arg);
  if (acted) return { lines: fit(acted.lines), mutated: acted.mutated };

  const handlers: Record<string, (a: string) => string[]> = {
    help: () => helpLines(),
    me: () => meLines(data, g),
    inventory: () => inventoryLines(data, g),
    inv: () => inventoryLines(data, g),
    spells: () => spellsLines(data, g),
    skills: () => skillsLines(data, g),
    features: () => featuresLines(data, g),
    spell: (a) => spellLines(data, g, a),
    monster: (a) => monsterLines(data, g, a),
    item: (a) => itemLines(data, g, a),
    class: (a) => classLines(data, g, a),
    race: (a) => raceLines(data, g, a),
    background: (a) => backgroundLines(data, g, a),
    feat: (a) => featLines(data, g, a),
    rule: (a) => ruleLines(data, g, a),
    condition: (a) => conditionLines(data, g, a),
    lore: (a) => loreLines(data, g, a),
    roll: (a) => rollLines(g, a),
    where: () => whereLines(data, g),
    npcs: () => npcListLines(data, g),
    story: () => (g.story ? storyForPlayer(g.story).split("\n") : ["No story has been planned for this run."]),
  };
  const handler = handlers[cmd];
  if (!handler) return { lines: fit([`Unknown command "/${cmd}". Try one of these:`, ...helpLines()]), mutated: false };
  let lines: string[];
  try {
    lines = handler(arg);
  } catch {
    lines = ["The DM drops the book on that one. Try rewording your question."];
  }
  return { lines: fit(lines), mutated: false };
}
