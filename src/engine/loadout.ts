/**
 * Starting gear and spell selection for new characters. One job: turn the class's prose "starting equipment" lines and its
 * spellcasting table into concrete inventory, equipment and known/prepared spells, deterministically per rng.
 * Never invents data: every item and spell comes from the loaded catalogs; phrases it cannot resolve are returned, not hidden.
 */
import type { ClassDef, Item, Spell } from "../data/schema.js";
import { addItem, castingClass, equip, slotRow, thirdCaster, thirdCasterFreePicks, type Character, type ThirdCaster } from "./character.js";
import type { GameData } from "./data.js";
import type { Rng } from "./rng.js";
import { abilityMod } from "./tables.js";

export interface LoadoutReport {
  granted: { name: string; qty: number }[];
  /** Phrases from the class/background text that matched nothing in the item catalog. */
  unresolved: string[];
}

const NUMBER_WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ten: 10, twenty: 20 };

/** Splits "(a) X, (b) Y, or (c) Z" into option texts; a line without markers is one option. */
export function splitOptions(line: string): string[] {
  const parts = line.split(/\([a-z]\)/i).map((p) => p.trim().replace(/,?\s*(?:or)?$/i, "").trim()).filter(Boolean);
  // A line with no (a)/(b) markers can still offer a choice: "Studded leather armor or scale mail".
  if (parts.length === 1 && !/\([a-z]\)/i.test(line) && /\s+or\s+/i.test(line) && !/,/.test(line)) return line.split(/\s+or\s+/i).map((p) => p.trim()).filter(Boolean);
  return parts.length > 0 ? parts : [line.trim()];
}

/** Splits one option into item phrases ("leather armor, longbow, and 20 arrows" -> 3 phrases). */
export function splitPhrases(option: string): string[] {
  return option.replace(/\(.*?\)/g, "").split(/\s*,\s*(?:and\s+)?|\s+and\s+/i).map((p) => p.trim().replace(/\.$/, "")).filter(Boolean);
}

const singularForms = (w: string): string[] => {
  const out = [w];
  if (w.endsWith("ies")) out.push(`${w.slice(0, -3)}y`);
  if (w.endsWith("ves")) out.push(`${w.slice(0, -3)}f`, `${w.slice(0, -3)}fe`);
  if (w.endsWith("es")) out.push(w.slice(0, -2));
  if (w.endsWith("s")) out.push(w.slice(0, -1));
  return out;
};

/**
 * Picks a weapon matching "any simple/martial [melee|ranged] weapon": a Player's Handbook weapon (the DMG's firearms and
 * special weapons such as the lance and net are not starting gear), the one with the best average damage, ties broken by
 * rng. `oneHanded` leaves out two-handed weapons (used when the same option also grants a shield).
 */
function anyWeapon(data: GameData, rng: Rng, text: string, oneHanded = false): Item | undefined {
  const cat = /martial/i.test(text) ? "martial" : /simple/i.test(text) ? "simple" : undefined;
  const melee = /melee/i.test(text) ? true : /ranged/i.test(text) ? false : undefined;
  const pool = data.items.list().filter((i) => i.weapon && !i.rarity && i.source.book === "player-s-handbook"
    && (!cat || i.weapon.category === cat) && (melee === undefined || i.weapon.melee === melee)
    && !i.weapon.properties.some((p) => /special/i.test(p)) && !(oneHanded && i.weapon.properties.some((p) => /two-handed/i.test(p))));
  if (pool.length === 0) return undefined;
  const avg = (i: Item): number => { const m = /^(\d+)d(\d+)/.exec(i.weapon?.damage?.dice ?? ""); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : 0; };
  // A generic "martial weapon" means the melee weapon the hero fights with; ranged picks only when the line says ranged.
  const pref = melee === undefined ? pool.filter((i) => i.weapon?.melee) : pool;
  const best = Math.max(...pref.map(avg));
  return rng.pick(pref.filter((i) => avg(i) === best));
}

/** Resolves one phrase to catalog items ("two handaxes" -> Handaxe x2). Returns null when nothing matches. */
export function resolvePhrase(data: GameData, rng: Rng, phrase: string, oneHanded = false): { item: Item; qty: number } | null {
  let text = phrase.toLowerCase().replace(/^(?:a|an|the)\s+/, "").trim();
  let qty = 1;
  const num = /^(\d+|one|two|three|four|five|six|seven|ten|twenty)\s+(.*)$/.exec(text);
  if (num) { qty = /^\d+$/.test(num[1] as string) ? Number(num[1]) : NUMBER_WORDS[num[1] as string] ?? 1; text = num[2] as string; }
  if (/^any\b/.test(text) && /weapon/.test(text)) {
    const n = /^any (two|three|four)\b/.exec(text); // "any two simple weapons of your choice"
    const w = anyWeapon(data, rng, text, oneHanded);
    return w ? { item: w, qty: n ? NUMBER_WORDS[n[1] as string] ?? qty : qty } : null;
  }
  if (/^any other musical instrument|^any musical instrument|^any instrument/.test(text)) {
    const pool = data.items.list().filter((i) => i.kind === "instrument");
    return pool.length > 0 ? { item: rng.pick(pool), qty } : null;
  }
  if (/^(?:a )?martial weapon/.test(text) || /^martial weapon/.test(text)) { const w = anyWeapon(data, rng, "martial", oneHanded); return w ? { item: w, qty } : null; }
  if (/^simple weapon/.test(text)) { const w = anyWeapon(data, rng, "simple", oneHanded); return w ? { item: w, qty } : null; }
  // Book phrasing -> catalog naming: "a set of common clothes" -> "Clothes, common", "20 bolts" -> "Crossbow bolts (20)".
  text = text.replace(/^(?:one\s+)?set of\s+/, "").replace(/\s+(?:including|of your choice|with which|in the style|appropriate to|such as)\b.*$/, "").trim();
  const bundles = Math.max(1, Math.round(qty / 20)); // ammunition is sold in bundles of 20
  if (/^(?:a\s+)?quiver of \d+ arrows$|^arrows$/.test(text)) { const a = data.items.find("Arrows (20)"); if (a) return { item: a, qty: /quiver/.test(text) ? 1 : bundles }; }
  if (/^(?:crossbow )?bolts$/.test(text)) { const b = data.items.find("Crossbow bolts (20)"); if (b) return { item: b, qty: bundles }; }
  if (/^feet of (silk|hempen) rope$/.test(text)) { const r = data.items.find(/silk/.test(text) ? "Rope, silk (50 feet)" : "Rope, hempen (50 feet)"); if (r) return { item: r, qty: 1 }; }
  if (/^bottle of (?:\w+ )?ink$/.test(text)) { const i = data.items.find("Ink (1 ounce bottle)"); if (i) return { item: i, qty }; }
  if (/^(?:pen|quill)$/.test(text)) { const i = data.items.find("Ink pen"); if (i) return { item: i, qty }; }
  if (/clothes$/.test(text)) {
    const kind = /fine|noble/.test(text) ? "fine" : /travel/.test(text) ? "traveler's" : /costume/.test(text) ? "costume" : "common";
    const c = data.items.find(`Clothes, ${kind}`); if (c) return { item: c, qty };
  }
  if (text === "costume") { const c = data.items.find("Clothes, costume"); if (c) return { item: c, qty }; }
  const byKind = (kind: string): Item[] => data.items.list().filter((i) => i.kind === kind && !i.rarity);
  if (/^(?:any one )?musical instrument/.test(text)) { const pool = byKind("instrument"); if (pool.length) return { item: rng.pick(pool), qty }; }
  if (/gaming set/.test(text)) { const pool = byKind("gaming-set"); if (pool.length) return { item: rng.pick(pool), qty }; }
  if (/artisan's tools/.test(text)) { const pool = byKind("tool").filter((i) => /supplies|tools|utensils/i.test(i.name) && !/thieves'|navigator's/i.test(i.name)); if (pool.length) return { item: rng.pick(pool), qty }; }
  const words = text.split(/\s+/);
  const candidates = new Set<string>([text]);
  // "bullseye lantern" -> "lantern, bullseye"; "miner's pick" -> "pick, miner's"; "two-person tent" -> "tent, two-person".
  if (words.length >= 2) candidates.add(`${words[words.length - 1]}, ${words.slice(0, -1).join(" ")}`);
  // "flask of oil" -> "oil (flask)"; "vial of acid" -> "acid (vial)"; "50 feet of silk rope" -> "rope, silk (50 feet)".
  const of = /^(.+?) of (.+)$/.exec(text);
  if (of) {
    const [, holder, stuff] = of as unknown as [string, string, string];
    const sw = stuff.split(/\s+/);
    candidates.add(`${stuff} (${holder})`);
    if (sw.length >= 2) candidates.add(`${sw[sw.length - 1]}, ${sw.slice(0, -1).join(" ")} (${holder})`);
  }
  // A few book phrasings name a catalog item by another word.
  const ALIAS: [RegExp, string][] = [
    [/^signet(?: ring)?\b/, "Signet ring"], [/^bone dice|^dice\b|deck of cards/, "Dice set"], [/\blantern\b.*\bhooded\b|^hooded lantern/, "Lantern, hooded"],
    [/length of chain|^chain$/, "Chain (10 feet)"], [/\bblanket$/, "Blanket"], [/^block$/, "Block and tackle"], [/^writing kit$/, "Ink pen"], [/^wooden shield$/, "Shield"],
  ];
  for (const [rx, name] of ALIAS) if (rx.test(text)) candidates.add(name.toLowerCase());
  for (const form of singularForms(words[words.length - 1] as string)) candidates.add([...words.slice(0, -1), form].join(" "));
  for (const c of candidates) { const hit = data.items.find(c); if (hit) return { item: hit, qty }; }
  if (/holy symbol/.test(text)) { const h = data.items.list().find((i) => /holy symbol|amulet|emblem|reliquary/i.test(i.name) && i.kind === "focus"); if (h) return { item: h, qty }; }
  if (/druidic focus/.test(text)) { const h = data.items.list().find((i) => /sprig of mistletoe|totem|wooden staff|yew wand/i.test(i.name)); if (h) return { item: h, qty }; }
  if (/arcane focus/.test(text)) { const h = data.items.list().find((i) => /crystal|orb|rod|wand/i.test(i.name) && i.kind === "focus"); if (h) return { item: h, qty }; }
  return null;
}

const proficientWith = (cls: ClassDef, item: Item): boolean => {
  const profs = [...cls.armorProficiencies, ...cls.weaponProficiencies].join(" ").toLowerCase();
  if (item.armor) return profs.includes(item.armor.category) || profs.includes("all armor") || (item.armor.category === "shield" && profs.includes("shield"));
  if (item.weapon) return profs.includes(item.weapon.category) || profs.includes(item.name.toLowerCase());
  return true;
};

/** Grants a line's first fully resolvable, proficient option. Returns the unresolved phrases when no option resolved. */
function grantLine(data: GameData, rng: Rng, cls: ClassDef, ch: Character, line: string, report: LoadoutReport, forced?: number): void {
  const options = splitOptions(line);
  if (forced !== undefined && (!Number.isInteger(forced) || forced < 0 || forced >= options.length)) throw new Error(`no option ${forced} on "${line}"`);
  let firstFailures: string[] = [];
  for (const [idx, option] of options.entries()) {
    if (forced !== undefined && idx !== forced) continue;
    const resolved: { item: Item; qty: number }[] = [];
    const failed: string[] = [];
    const withShield = /\bshield\b/i.test(option);
    for (const phrase of splitPhrases(option)) {
      const r = resolvePhrase(data, rng, phrase, withShield);
      if (r) resolved.push(r); else failed.push(phrase);
    }
    if (idx === 0) firstFailures = failed;
    if (forced === undefined && failed.length > 0 && options.length > 1) continue;
    if (forced === undefined && options.length > 1 && /if proficient/i.test(line) && !resolved.every((r) => proficientWith(cls, r.item))) continue;
    for (const r of resolved) { addItem(data, ch, r.item.name, r.qty); report.granted.push({ name: r.item.name, qty: r.qty }); }
    report.unresolved.push(...failed);
    return;
  }
  report.unresolved.push(...firstFailures);
}

/** Picks the best owned armor, shield and weapon and equips them (highest AC / average damage, proficiency preferred). */
export function autoEquip(data: GameData, ch: Character): void {
  const cls = data.classes.require(ch.className);
  const owned = ch.inventory.map((e) => data.items.find(e.name)).filter((i): i is Item => i !== undefined);
  const armor = owned.filter((i) => i.armor && i.armor.category !== "shield" && proficientWith(cls, i)).sort((a, b) => (b.armor?.baseAc ?? 0) - (a.armor?.baseAc ?? 0))[0];
  if (armor) equip(data, ch, armor.name);
  const avg = (i: Item): number => { const m = /^(\d+)d(\d+)/.exec(i.weapon?.damage?.dice ?? ""); return m ? Number(m[1]) * (Number(m[2]) + 1) / 2 : 0; };
  const weapons = owned.filter((i) => i.weapon && proficientWith(cls, i)).sort((a, b) => avg(b) - avg(a));
  const shield = owned.find((i) => (i.armor?.category === "shield" || i.kind === "shield") && proficientWith(cls, i));
  const isTwoHanded = (i: Item): boolean => i.weapon?.properties.some((p) => /two-handed/i.test(p)) ?? false;
  // With a usable shield, +2 AC beats the extra die of a two-handed weapon: take the best one-handed melee weapon.
  const main = (shield ? weapons.find((i) => i.weapon?.melee && !isTwoHanded(i)) : undefined) ?? weapons.find((i) => i.weapon?.melee) ?? weapons[0];
  if (main) equip(data, ch, main.name, "mainHand");
  const twoHanded = main ? isTwoHanded(main) : false;
  if (shield && !twoHanded) equip(data, ch, shield.name);
}

/**
 * Gives a level-1 character its class starting gear plus background gear, then equips the best of it.
 * Post: report lists every granted item and every phrase that could not be matched in the catalog.
 */
export function grantStartingEquipment(data: GameData, rng: Rng, ch: Character, choices: Readonly<Record<number, number>> = {}): LoadoutReport {
  const cls = data.classes.require(ch.className);
  const report: LoadoutReport = { granted: [], unresolved: [] };
  cls.startingEquipment.forEach((line, i) => grantLine(data, rng, cls, ch, line, report, choices[i]));
  const bg = data.backgrounds.find(ch.backgroundName);
  for (const line of bg?.equipment ?? []) {
    for (const phrase of splitPhrases(line)) {
      const coin = /(\d+)\s*(pp|gp|sp|cp)\b/i.exec(phrase);
      if (coin) { ch.cp += Number(coin[1]) * ({ pp: 1000, gp: 100, sp: 10, cp: 1 } as Record<string, number>)[(coin[2] as string).toLowerCase()]!; continue; }
      const r = resolvePhrase(data, rng, phrase);
      if (r) { addItem(data, ch, r.item.name, r.qty); report.granted.push({ name: r.item.name, qty: r.qty }); }
      else {
        report.unresolved.push(phrase);
        // Personal items with no game rules (an insignia, a letter, a trophy) are kept as the background lists them.
        ch.keepsakes = [...(ch.keepsakes ?? []), phrase.replace(/^(?:a|an|the)\s+/i, "").replace(/^./, (c) => c.toUpperCase())];
      }
    }
  }
  autoEquip(data, ch);
  return report;
}

// ---------------------------------------------------------------- spells

const spellScore = (s: Spell): number => {
  const m = s.mechanics;
  let n = 0;
  if (m.damage && m.damage.length > 0) n += 4;
  if (m.healing) n += 4;
  if (m.attack || m.save) n += 1;
  if (m.conditions && m.conditions.length > 0) n += 2;
  if (/^(bless|shield|mage armor|cure wounds|healing word|bane|hold person|sleep|magic missile|guiding bolt|thunderwave)$/i.test(s.name)) n += 3;
  return n;
};

/** Spells of `level` on the class's list (the book's class spell list when extracted, else each spell's own class tags). */
export function classList(data: GameData, cls: ClassDef, level: number): Spell[] {
  const key = Object.keys(data.classSpellLists).find((k) => k.toLowerCase() === cls.name.toLowerCase());
  const named = key ? data.classSpellLists[key]?.[String(level)] : undefined;
  if (named && named.length > 0) return named.map((n) => data.spells.find(n)).filter((s): s is Spell => s !== undefined);
  return data.spells.list().filter((s) => s.level === level && s.classes.some((c) => c.toLowerCase() === cls.name.toLowerCase()));
}

const pickBest = (pool: Spell[], have: Set<string>, count: number, rng: Rng): string[] => {
  const left = pool.filter((s) => !have.has(s.name)).map((s) => ({ s, k: spellScore(s) + rng.next() * 0.9 })).sort((a, b) => b.k - a.k);
  return left.slice(0, Math.max(0, count)).map((x) => x.s.name);
};

/**
 * Fills a spellcaster's cantrips and leveled spells up to what its class table allows at its current level, keeping any it already knows.
 * Prepared casters prepare level (or half) + ability mod spells; Wizards also keep a spellbook (6 + 2 per level past the first).
 * Idempotent. No-op for non-casters.
 */
export function autoSpells(data: GameData, rng: Rng, ch: Character): void {
  const third = thirdCaster(ch);
  if (third) { autoThirdCasterSpells(data, rng, ch, third); return; }
  const cls = data.classes.require(ch.className);
  const sc = cls.spellcasting;
  if (!sc || sc.kind === "none") return;
  const row = slotRow(cls, ch.level);
  const maxSpellLevel = row.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  const known = new Set(ch.knownSpells);
  const cantripCount = sc.cantripsKnown?.[ch.level - 1] ?? 0;
  const haveCantrips = ch.knownSpells.filter((n) => data.spells.find(n)?.level === 0).length;
  for (const n of pickBest(classList(data, cls, 0), known, cantripCount - haveCantrips, rng)) { known.add(n); ch.knownSpells.push(n); }
  if (maxSpellLevel === 0) return;
  const leveled = (): Spell[] => { const out: Spell[] = []; for (let l = 1; l <= maxSpellLevel; l++) out.push(...classList(data, cls, l)); return out; };
  const mod = abilityMod(ch.abilities[sc.ability]);
  if (sc.prepared) {
    const wizard = cls.name === "Wizard";
    const divisor = sc.kind === "half" ? 2 : sc.kind === "third" ? 3 : 1;
    const preparedCount = Math.max(1, Math.floor(ch.level / divisor) + mod);
    const pool = leveled();
    if (wizard) {
      const book = 6 + 2 * (ch.level - 1);
      const have = ch.knownSpells.filter((n) => (data.spells.find(n)?.level ?? 0) > 0).length;
      for (const n of pickBest(pool, known, book - have, rng)) { known.add(n); ch.knownSpells.push(n); }
      const inBook = pool.filter((s) => known.has(s.name));
      const prepared = new Set(ch.preparedSpells);
      for (const n of pickBest(inBook, prepared, preparedCount - prepared.size, rng)) { prepared.add(n); }
      ch.preparedSpells = [...prepared];
    } else {
      const prepared = new Set(ch.preparedSpells);
      for (const n of pickBest(pool, prepared, preparedCount - prepared.size, rng)) prepared.add(n);
      ch.preparedSpells = [...prepared];
      for (const n of prepared) if (!known.has(n)) { known.add(n); ch.knownSpells.push(n); }
    }
  } else {
    const wanted = sc.spellsKnown?.[ch.level - 1] ?? 0;
    const have = ch.knownSpells.filter((n) => (data.spells.find(n)?.level ?? 0) > 0).length;
    for (const n of pickBest(leveled(), known, wanted - have, rng)) { known.add(n); ch.knownSpells.push(n); }
    ch.preparedSpells = ch.knownSpells.filter((n) => (data.spells.find(n)?.level ?? 0) > 0);
  }
}

/**
 * Eldritch Knight and Arcane Trickster spells (PHB p.74-75, p.97-98): cantrips from the wizard list (an Arcane Trickster's include Mage
 * Hand), and known spells from the wizard list of its two schools, except one free pick at 3rd, 8th, 14th and 20th level.
 */
function autoThirdCasterSpells(data: GameData, rng: Rng, ch: Character, t: ThirdCaster): void {
  const cls = castingClass(data, ch);
  const wizard = data.classes.require("Wizard");
  const sc = cls.spellcasting as NonNullable<ClassDef["spellcasting"]>;
  const known = new Set(ch.knownSpells);
  for (const n of t.required) { const sp = data.spells.find(n); if (sp && !known.has(sp.name)) { known.add(sp.name); ch.knownSpells.push(sp.name); } }
  const cantripCount = sc.cantripsKnown?.[ch.level - 1] ?? 0;
  const haveCantrips = ch.knownSpells.filter((n) => data.spells.find(n)?.level === 0).length;
  for (const n of pickBest(classList(data, wizard, 0), known, cantripCount - haveCantrips, rng)) { known.add(n); ch.knownSpells.push(n); }
  const row = slotRow(cls, ch.level);
  const maxSpellLevel = row.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  const all: Spell[] = [];
  for (let l = 1; l <= maxSpellLevel; l++) all.push(...classList(data, wizard, l));
  const inSchool = all.filter((s) => t.schools.includes(s.school.toLowerCase()));
  const leveledKnown = (): string[] => ch.knownSpells.filter((n) => (data.spells.find(n)?.level ?? 0) > 0);
  const wanted = sc.spellsKnown?.[ch.level - 1] ?? 0;
  const freeUsed = leveledKnown().filter((n) => !t.schools.includes((data.spells.find(n)?.school ?? "").toLowerCase())).length;
  const free = Math.max(0, thirdCasterFreePicks(ch.level) - freeUsed);
  const schoolCount = Math.max(0, wanted - leveledKnown().length - free);
  for (const n of pickBest(inSchool, known, schoolCount, rng)) { known.add(n); ch.knownSpells.push(n); }
  for (const n of pickBest(all, known, wanted - leveledKnown().length, rng)) { known.add(n); ch.knownSpells.push(n); }
  ch.preparedSpells = leveledKnown();
}

// ---------------------------------------------------------------- player choices at creation

/** What a starting-equipment line offers: one entry per "(a) ... (b) ..." option. */
export interface EquipmentChoice {
  /** Index into `cls.startingEquipment`. */
  line: number;
  options: { text: string; /** Every phrase resolves to catalog items and the class is proficient where the line asks for it. */ usable: boolean }[];
  /** The option `grantStartingEquipment` takes without a player choice. */
  defaultOption: number;
}

/**
 * The class starting-equipment lines that offer a choice, with each option's usability.
 * Pre: cls is a catalog class. Post: only lines with two or more options appear; defaultOption is the first usable option (0 when none).
 */
export function equipmentChoices(data: GameData, rng: Rng, cls: ClassDef): EquipmentChoice[] {
  const out: EquipmentChoice[] = [];
  cls.startingEquipment.forEach((line, lineIdx) => {
    const options = splitOptions(line);
    if (options.length < 2) return;
    const info = options.map((text) => {
      const withShield = /\bshield\b/i.test(text);
      const resolved = splitPhrases(text).map((p) => resolvePhrase(data, rng, p, withShield));
      const items: Item[] = [];
      for (const r of resolved) if (r) items.push(r.item);
      const all = items.length === resolved.length;
      const proficient = !/if proficient/i.test(line) || items.every((it) => proficientWith(cls, it));
      return { text, usable: all && proficient };
    });
    const first = info.findIndex((o) => o.usable);
    out.push({ line: lineIdx, options: info, defaultOption: first < 0 ? 0 : first });
  });
  return out;
}

/** A caster's creation-time spell picks, derived from the class table. A count of 0 means that group needs no picks. */
export interface SpellPlan {
  cantrips: { count: number; pool: string[] };
  /** Known spells (bard, sorcerer, warlock), the wizard's spellbook, or the spells a cleric/druid/paladin prepares from the full list. */
  spells: { count: number; pool: string[]; label: "known" | "spellbook" | "prepared" };
  /** Wizards only: how many spellbook spells to prepare each day (0 for other classes). */
  prepare: number;
}

/**
 * What a level-`level` caster of `cls` with the given final ability scores chooses, mirroring `autoSpells`.
 * Returns null for classes without spellcasting.
 */
export function spellPlan(data: GameData, cls: ClassDef, level: number, abilities: Record<string, number>): SpellPlan | null {
  const sc = cls.spellcasting;
  if (!sc || sc.kind === "none") return null;
  const row = slotRow(cls, level);
  const maxSpellLevel = row.reduce((m, n, i) => (n > 0 ? i + 1 : m), 0);
  const cantrips = { count: sc.cantripsKnown?.[level - 1] ?? 0, pool: classList(data, cls, 0).map((s) => s.name) };
  const pool: string[] = [];
  for (let l = 1; l <= maxSpellLevel; l++) pool.push(...classList(data, cls, l).map((s) => s.name));
  if (maxSpellLevel === 0) return { cantrips, spells: { count: 0, pool: [], label: "known" }, prepare: 0 };
  if (sc.prepared) {
    const divisor = sc.kind === "half" ? 2 : sc.kind === "third" ? 3 : 1;
    const preparedCount = Math.max(1, Math.floor(level / divisor) + abilityMod(abilities[sc.ability] ?? 10));
    if (cls.name === "Wizard") return { cantrips, spells: { count: 6 + 2 * (level - 1), pool, label: "spellbook" }, prepare: preparedCount };
    return { cantrips, spells: { count: preparedCount, pool, label: "prepared" }, prepare: 0 };
  }
  return { cantrips, spells: { count: sc.spellsKnown?.[level - 1] ?? 0, pool, label: "known" }, prepare: 0 };
}

/** The player's spell picks: cantrips, spells (per `SpellPlan.spells.label`) and, for wizards, which spellbook spells to prepare. */
export interface SpellPicks { cantrips: string[]; spells: string[]; prepared?: string[] }

const distinctIn = (what: string, picked: readonly string[], count: number, pool: readonly string[]): void => {
  if (picked.length !== count) throw new Error(`choose exactly ${count} ${what}, got ${picked.length}`);
  if (new Set(picked).size !== picked.length) throw new Error(`${what} must be different`);
  for (const n of picked) if (!pool.includes(n)) throw new Error(`${n} is not an available ${what.replace(/s$/, "")}`);
};

/**
 * Records the player's spell picks on a fresh character (call before `autoSpells`, which then has nothing left to fill).
 * Pre: ch is a level-1-style character with no spells yet. Throws: Error when a pick is outside the class list, repeated, or the count is wrong,
 * or when the class is not a caster.
 */
export function applySpellPicks(data: GameData, ch: Character, picks: SpellPicks): void {
  const plan = spellPlan(data, data.classes.require(ch.className), ch.level, ch.abilities);
  if (!plan) throw new Error(`${ch.className} does not cast spells`);
  distinctIn("cantrips", picks.cantrips, plan.cantrips.count, plan.cantrips.pool);
  distinctIn("spells", picks.spells, plan.spells.count, plan.spells.pool);
  ch.knownSpells = [...picks.cantrips, ...picks.spells];
  if (plan.prepare > 0) {
    const prepared = picks.prepared ?? [];
    distinctIn("prepared spells", prepared, plan.prepare, picks.spells);
    ch.preparedSpells = [...prepared];
  } else if (plan.spells.label === "prepared") ch.preparedSpells = [...picks.spells];
}
