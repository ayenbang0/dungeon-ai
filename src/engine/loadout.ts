/**
 * Starting gear and spell selection for new characters. One job: turn the class's prose "starting equipment" lines and its
 * spellcasting table into concrete inventory, equipment and known/prepared spells, deterministically per rng.
 * Never invents data: every item and spell comes from the loaded catalogs; phrases it cannot resolve are returned, not hidden.
 */
import type { ClassDef, Item, Spell } from "../data/schema.js";
import { addItem, equip, slotRow, type Character } from "./character.js";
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

/** Picks a weapon matching "any simple/martial [melee|ranged] weapon". Deterministic per rng. */
function anyWeapon(data: GameData, rng: Rng, text: string): Item | undefined {
  const cat = /martial/i.test(text) ? "martial" : /simple/i.test(text) ? "simple" : undefined;
  const melee = /melee/i.test(text) ? true : /ranged/i.test(text) ? false : undefined;
  const pool = data.items.list().filter((i) => i.weapon && (!cat || i.weapon.category === cat) && (melee === undefined || i.weapon.melee === melee) && !i.rarity);
  return pool.length > 0 ? rng.pick(pool) : undefined;
}

/** Resolves one phrase to catalog items ("two handaxes" -> Handaxe x2). Returns null when nothing matches. */
export function resolvePhrase(data: GameData, rng: Rng, phrase: string): { item: Item; qty: number } | null {
  let text = phrase.toLowerCase().replace(/^(?:a|an|the)\s+/, "").trim();
  let qty = 1;
  const num = /^(\d+|one|two|three|four|five|six|seven|ten|twenty)\s+(.*)$/.exec(text);
  if (num) { qty = /^\d+$/.test(num[1] as string) ? Number(num[1]) : NUMBER_WORDS[num[1] as string] ?? 1; text = num[2] as string; }
  if (/^any\b/.test(text) && /weapon/.test(text)) { const w = anyWeapon(data, rng, text); return w ? { item: w, qty } : null; }
  if (/^any other musical instrument|^any musical instrument|^any instrument/.test(text)) {
    const pool = data.items.list().filter((i) => i.kind === "instrument");
    return pool.length > 0 ? { item: rng.pick(pool), qty } : null;
  }
  if (/^(?:a )?martial weapon/.test(text) || /^martial weapon/.test(text)) { const w = anyWeapon(data, rng, "martial"); return w ? { item: w, qty } : null; }
  if (/^simple weapon/.test(text)) { const w = anyWeapon(data, rng, "simple"); return w ? { item: w, qty } : null; }
  const words = text.split(/\s+/);
  const candidates = new Set<string>([text]);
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
function grantLine(data: GameData, rng: Rng, cls: ClassDef, ch: Character, line: string, report: LoadoutReport): void {
  const options = splitOptions(line);
  let firstFailures: string[] = [];
  for (const [idx, option] of options.entries()) {
    const resolved: { item: Item; qty: number }[] = [];
    const failed: string[] = [];
    for (const phrase of splitPhrases(option)) {
      const r = resolvePhrase(data, rng, phrase);
      if (r) resolved.push(r); else failed.push(phrase);
    }
    if (idx === 0) firstFailures = failed;
    if (failed.length > 0 && options.length > 1) continue;
    if (options.length > 1 && /if proficient/i.test(line) && !resolved.every((r) => proficientWith(cls, r.item))) continue;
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
  const main = weapons.find((i) => i.weapon?.melee) ?? weapons[0];
  if (main) equip(data, ch, main.name, "mainHand");
  const twoHanded = main?.weapon?.properties.some((p) => /two-handed/i.test(p)) ?? false;
  const shield = owned.find((i) => (i.armor?.category === "shield" || i.kind === "shield") && proficientWith(cls, i));
  if (shield && !twoHanded) equip(data, ch, shield.name);
}

/**
 * Gives a level-1 character its class starting gear plus background gear, then equips the best of it.
 * Post: report lists every granted item and every phrase that could not be matched in the catalog.
 */
export function grantStartingEquipment(data: GameData, rng: Rng, ch: Character): LoadoutReport {
  const cls = data.classes.require(ch.className);
  const report: LoadoutReport = { granted: [], unresolved: [] };
  for (const line of cls.startingEquipment) grantLine(data, rng, cls, ch, line, report);
  const bg = data.backgrounds.find(ch.backgroundName);
  for (const line of bg?.equipment ?? []) {
    for (const phrase of splitPhrases(line)) {
      if (/\d+\s*gp/i.test(phrase)) { ch.cp += Number(/(\d+)\s*gp/i.exec(phrase)?.[1] ?? 0) * 100; continue; }
      const r = resolvePhrase(data, rng, phrase);
      if (r) { addItem(data, ch, r.item.name, r.qty); report.granted.push({ name: r.item.name, qty: r.qty }); }
      else report.unresolved.push(phrase);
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
