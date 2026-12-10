/**
 * Sorcerer Metamagic on a casting (PHB p.101-102, pdf 102-103; Tasha's p.66, pdf 67) and spells granted by Eldritch Invocations.
 * One job: say which Metamagic options fit a spell and what they cost, validate a chosen set, and the small rules helpers the cast
 * uses (range with Distant Spell / Eldritch Spear, single-target spells for Twinned Spell, Empowered rerolls, Transmuted types).
 *
 * Rules (paraphrased): one Metamagic option per casting, except Empowered Spell and Seeking Spell, which may join another. Careful 1,
 * Distant 1, Empowered 1, Extended 1, Heightened 3, Quickened 2, Subtle 1, Twinned = the spell's level (1 for a cantrip), Seeking 2,
 * Transmuted 1. A spell cast with a higher slot is of that level for the casting (PHB p.201), so Twinned costs the slot level.
 */
import type { Spell } from "../data/schema.js";
import type { Combatant } from "./combat.js";
import { parseRangeFeet } from "./combat.js";
import { METAMAGIC_COST, STACKING_METAMAGIC, TRANSMUTE_TYPES } from "./classOptions.js";
import type { Rng } from "./rng.js";
import { abilityMod } from "./tables.js";

export { TRANSMUTE_TYPES };

/** Metamagic options the combatant knows. */
export const knownMetamagic = (c: Combatant): string[] => c.effects.filter((e) => e.startsWith("meta:")).map((e) => e.slice(5));
export const sorceryPoints = (c: Combatant): number => c.uses["feat:Sorcery Points"] ?? 0;

const AREA_RE = /(\d+)[- ]?(?:foot|feet|ft\.?)[- ](radius|sphere|cone|cube|line|square|emanation)|(radius|sphere|cone|cube|line)\s+(?:of\s+)?(\d+)[- ]?(?:foot|feet|ft)/i;
const hasArea = (sp: Spell): boolean => AREA_RE.test(`${sp.mechanics.area ?? ""} ${sp.range}`);
const MULTI = /\b(two|three|four|five|six|up to|any number|each (?:creature|target|of them)|one or more|beams?|rays|darts|arcs?|more nearby|creatures of your choice|allies)\b/i;
const ONE = /\b(a|one|an?\s+\w+)\s+(creature|humanoid|target|beast|foe|ally|willing creature|visible creature|undead|corpse)\b|\bat a creature\b|\bthe target\b/i;

/**
 * Twinned Spell's test (PHB p.102): the spell targets only one creature and does not have a range of self. Judged from the spell's
 * range, area and summary; a spell whose higher-level text adds targets only qualifies at its own level.
 */
export function singleTargetSpell(sp: Spell, slotLevel = sp.level): boolean {
  if (/^self/i.test(sp.range) || hasArea(sp)) return false;
  if (["eldritch blast", "magic missile", "scorching ray", "bless", "bane", "chain lightning"].includes(sp.name.toLowerCase())) return false;
  // A spell attack with no "two/three/beams..." wording is one attack at one creature (fire bolt, chill touch, inflict wounds).
  if (MULTI.test(sp.summary) || !(ONE.test(sp.summary) || sp.mechanics.attack)) return false;
  if (slotLevel > sp.level && /\b(one more|additional|another)\b[^.]*\b(creature|target|humanoid)/i.test(sp.higherLevels ?? "")) return false;
  return true;
}

/** Rounds a duration lasts (undefined for instantaneous / until dispelled). */
function rounds(duration: string): number | undefined {
  const m = /(\d+)\s*(round|minute|hour|day)/i.exec(duration);
  if (!m) return undefined;
  const n = Number(m[1]);
  const u = (m[2] as string).toLowerCase();
  return u === "round" ? n : u === "minute" ? n * 10 : u === "hour" ? n * 600 : n * 14400;
}

/** Damage types of the spell's damage (before any change). */
const damageTypes = (sp: Spell): string[] => (sp.mechanics.damage ?? []).map((d) => String(d.type).toLowerCase());

/** Why `name` cannot apply to this casting of `sp` (undefined when it can). */
export function metamagicBlock(c: Combatant, sp: Spell, name: string, castLevel = sp.level): string | undefined {
  const range = sp.range.toLowerCase();
  switch (name) {
    case "Careful Spell": case "Heightened Spell": return sp.mechanics.save ? undefined : "the spell forces no saving throw";
    case "Distant Spell": return range.startsWith("self") ? "the spell has a range of self" : undefined;
    case "Empowered Spell": return (sp.mechanics.damage ?? []).length > 0 ? undefined : "the spell rolls no damage";
    case "Extended Spell": return (rounds(sp.duration) ?? 0) >= 10 ? undefined : "the spell lasts less than 1 minute";
    case "Quickened Spell": return /^1 action/i.test(sp.castingTime) ? undefined : "the casting time is not 1 action";
    case "Subtle Spell": return sp.components.v || sp.components.s ? undefined : "the spell has no verbal or somatic component";
    case "Twinned Spell": return singleTargetSpell(sp, castLevel) ? undefined : "the spell can target more than one creature or has a range of self";
    case "Seeking Spell": return sp.mechanics.attack ? undefined : "the spell makes no attack roll";
    case "Transmuted Spell": return damageTypes(sp).some((t) => (TRANSMUTE_TYPES as readonly string[]).includes(t)) ? undefined : "no acid, cold, fire, lightning, poison or thunder damage";
    default: void c; return "unknown option";
  }
}

/** Sorcery points an option costs on a casting at `castLevel` (Twinned: the level, 1 for a cantrip). */
export function metamagicCost(name: string, castLevel: number): number {
  const c = METAMAGIC_COST[name] ?? 1;
  return c < 0 ? Math.max(1, castLevel) : c;
}

/** Options the combatant could put on `sp` now, with their cost and why not. */
export function metamagicChoices(c: Combatant, sp: Spell, castLevel: number): { name: string; cost: number; blocked?: string }[] {
  return knownMetamagic(c).map((name) => {
    const cost = metamagicCost(name, castLevel);
    const why = metamagicBlock(c, sp, name, castLevel) ?? (sorceryPoints(c) < cost ? "not enough sorcery points" : undefined);
    return { name, cost, ...(why ? { blocked: why } : {}) };
  });
}

/**
 * Validates a chosen set for a casting and returns the sorcery points to spend now (Seeking Spell is paid when it is used, after a
 * miss). Throws with the reason when the set is not allowed.
 */
export function validateMetamagic(c: Combatant, sp: Spell, castLevel: number, chosen: readonly string[], transmute?: string): number {
  if (chosen.length === 0) return 0;
  if (new Set(chosen).size !== chosen.length) throw new Error("each Metamagic option only once");
  const main = chosen.filter((n) => !STACKING_METAMAGIC.has(n));
  if (main.length > 1) throw new Error("only one Metamagic option per spell (Empowered and Seeking may join another)");
  const known = knownMetamagic(c);
  let cost = 0;
  for (const n of chosen) {
    if (!known.includes(n)) throw new Error(`${c.name} does not know ${n}`);
    const why = metamagicBlock(c, sp, n, castLevel);
    if (why) throw new Error(`${n}: ${why}`);
    if (n !== "Seeking Spell") cost += metamagicCost(n, castLevel);
  }
  if (chosen.includes("Transmuted Spell")) {
    if (!transmute || !(TRANSMUTE_TYPES as readonly string[]).includes(transmute)) throw new Error("Transmuted Spell needs a new damage type (acid, cold, fire, lightning, poison or thunder)");
    if (!damageTypes(sp).some((t) => (TRANSMUTE_TYPES as readonly string[]).includes(t) && t !== transmute)) throw new Error(`the spell's damage is already ${transmute}`);
  }
  const need = cost + (chosen.includes("Seeking Spell") && cost === 0 ? 2 : 0);
  if (sorceryPoints(c) < need) throw new Error(`not enough sorcery points (${sorceryPoints(c)}, need ${need})`);
  return cost;
}

/** Range of a casting: Eldritch Spear makes eldritch blast 300 ft; Distant Spell doubles a range of 5 ft or more and makes touch 30 ft. */
export function castRangeFeet(c: Combatant, sp: Spell, chosen: readonly string[]): number {
  let r = parseRangeFeet(sp.range);
  if (sp.name.toLowerCase() === "eldritch blast" && c.effects.includes("inv:eldritch-spear")) r = 300;
  if (chosen.includes("Distant Spell")) {
    if (/^touch/i.test(sp.range)) r = 30;
    else if (r >= 5) r *= 2;
  }
  return r;
}

/** Duration in rounds after Extended Spell (doubled, at most 24 hours). */
export const extendedRounds = (r: number | undefined, chosen: readonly string[]): number | undefined =>
  r !== undefined && chosen.includes("Extended Spell") ? Math.min(r * 2, 14400) : r;

/** Empowered Spell: rerolls up to `budget.left` dice, lowest first and only those under the die's average. Mutates the budget. */
export function empowerRolls(rng: Rng, rolls: readonly number[], sides: number, budget: { left: number }): number[] {
  const out = [...rolls];
  const order = out.map((v, i) => [v, i] as const).filter(([v]) => v < (sides + 1) / 2).sort((a, b) => a[0] - b[0]);
  for (const [, i] of order) {
    if (budget.left <= 0) break;
    out[i] = rng.int(1, sides);
    budget.left -= 1;
  }
  return out;
}

/** Empowered Spell's reroll allowance: Charisma modifier, minimum one. */
export const empowerBudget = (c: Combatant): number => Math.max(1, abilityMod(c.abilities.cha));
/** Careful Spell's protected creatures: Charisma modifier, minimum one. */
export const carefulCount = (c: Combatant): number => Math.max(1, abilityMod(c.abilities.cha));

/** Best Transmuted Spell type against `targets`: the one they resist least (vulnerable first), never the spell's own type. */
export function bestTransmute(sp: Spell, targets: readonly Combatant[]): string | undefined {
  const own = damageTypes(sp).find((t) => (TRANSMUTE_TYPES as readonly string[]).includes(t));
  if (!own) return undefined;
  const score = (ty: string): number => targets.reduce((sum, t) => sum + (t.immune.some((x) => x.includes(ty)) ? -3 : t.resist.some((x) => x.includes(ty)) ? -1 : t.vuln.some((x) => x.includes(ty)) ? 2 : 0), 0);
  const ranked = TRANSMUTE_TYPES.filter((t) => t !== own).sort((a, b) => score(b) - score(a));
  return ranked[0] !== undefined && score(ranked[0]) > score(own) ? ranked[0] : undefined;
}

// ---------------------------------------------------------------- invocation spells

export interface Grant { mode: "atwill" | "slot-once" | "free-once"; pool?: string; self: boolean; level: number; spell: string }

/** The invocation that lets `c` cast `sp` (from its "grant:" tag), if any. */
export function grantFor(c: Combatant, sp: Spell): Grant | undefined {
  for (const e of c.effects) {
    if (!e.startsWith("grant:")) continue;
    const [, mode, pool, self, level, ...name] = e.split(":");
    if (name.join(":").toLowerCase() !== sp.name.toLowerCase()) continue;
    return { mode: mode as Grant["mode"], ...(pool && pool !== "-" ? { pool } : {}), self: self === "1", level: Number(level) || sp.level, spell: sp.name };
  }
  return undefined;
}
