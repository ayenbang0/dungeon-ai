/**
 * Subclass features in a fight: finds the hooks of a character's or combatant's subclass (one module per class) and calls them from
 * the engine. Every dispatcher here is a no-op for creatures without a subclass, so monsters and low-level heroes are unaffected.
 *
 * The registry is built on first use, not at import time, because the class modules import combat.ts, which imports this file.
 */
import type { Character } from "../character.js";
import type { AttackContext, AttackOption, Combatant, CombatState, Ctx } from "../combat.js";
import type { GameData } from "../data.js";
import type { Ability, Spell } from "../../data/schema.js";
import type { Pool } from "../featureRules.js";
import type { Pos } from "../environment.js";
import type { FeatureRow } from "../features.js";
import type {
  Aim, CastInfo, DamageInfo, HitInfo, InspirationUse, RollChange, RollInfo, SaveFail, SaveInfo, SpellSaveChange, SubclassHooks, SubclassModule, SubInfo, TryUse, Usable, Why, SpellDiceRoll,
  PresetRoll,
} from "./hooks.js";
import { artificer } from "./artificer.js";
import { barbarian } from "./barbarian.js";
import { bard } from "./bard.js";
import { cleric } from "./cleric.js";
import { druid } from "./druid.js";
import { fighter } from "./fighter.js";
import { monk } from "./monk.js";
import { paladin } from "./paladin.js";
import { ranger } from "./ranger.js";
import { rogue } from "./rogue.js";
import { sorcerer } from "./sorcerer.js";
import { warlock } from "./warlock.js";
import { wizard } from "./wizard.js";

export type { SubInfo } from "./hooks.js";

const norm = (s: string): string => s.trim().toLowerCase();
let REGISTRY: Map<string, SubclassHooks> | undefined;

/** Subclass name (lowercase) to hooks, across every class module. */
function registry(): Map<string, SubclassHooks> {
  if (REGISTRY) return REGISTRY;
  const r = new Map<string, SubclassHooks>();
  const modules: [string, SubclassModule][] = [
    ["Artificer", artificer], ["Barbarian", barbarian], ["Bard", bard], ["Cleric", cleric], ["Druid", druid], ["Fighter", fighter], ["Monk", monk],
    ["Paladin", paladin], ["Ranger", ranger], ["Rogue", rogue], ["Sorcerer", sorcerer], ["Warlock", warlock], ["Wizard", wizard],
  ];
  for (const [cls, mod] of modules) for (const [name, hooks] of Object.entries(mod)) r.set(`${norm(cls)}|${norm(name)}`, hooks);
  REGISTRY = r;
  return r;
}

const hooksOf = (cls: string | undefined, name: string | undefined): SubclassHooks | undefined =>
  cls && name ? registry().get(`${norm(cls)}|${norm(name)}`) : undefined;

/** Hooks of a character's subclass, if it has one with combat hooks. */
export const characterHooks = (ch: Character): SubclassHooks | undefined => hooksOf(ch.className, ch.subclassName);
/** Hooks of a combatant's subclass. */
export const combatantHooks = (c: Combatant): SubclassHooks | undefined => (c.sub ? hooksOf(c.sub.cls, c.sub.name) : undefined);

/** The subclass a character fights with: features of its subclass it has reached (by the subclass table, not by name collisions). */
export function subInfo(data: GameData, ch: Character): SubInfo | undefined {
  if (!ch.subclassName) return undefined;
  const sub = data.subclasses.find(ch.subclassName);
  if (!sub) return undefined;
  return { cls: ch.className, name: sub.name, level: ch.level, features: [...new Set(sub.features.filter((f) => f.level <= ch.level).map((f) => f.name))] };
}

/** True when the character's own subclass grants `feature` at its level. */
export function hasSubFeature(data: GameData, ch: Character, feature: string): boolean {
  return subInfo(data, ch)?.features.some((f) => norm(f) === norm(feature)) ?? false;
}

/** Every combatant with subclass hooks, paired with them (living or not: each hook checks what it needs). */
function holders(s: CombatState): [Combatant, SubclassHooks][] {
  const out: [Combatant, SubclassHooks][] = [];
  for (const c of s.combatants) { const h = combatantHooks(c); if (h) out.push([c, h]); }
  return out;
}

// ---------------------------------------------------------------- character level

/** Spells a subclass always has prepared or known: its granted-spell table (domain, oath, circle, ranger and artificer spells, a
 * sorcerer's psionic or clockwork spells) at the character's class level, plus anything the subclass module adds. Warlock
 * expanded lists only widen the choice and are not granted. */
export function subclassSpells(data: GameData, ch: Character): string[] {
  if (!ch.subclassName) return [];
  const sub = data.subclasses.find(ch.subclassName);
  const out: string[] = [];
  const granted = sub && ["cleric", "paladin", "druid", "ranger", "artificer", "sorcerer"].includes(norm(ch.className));
  if (granted && sub) for (const g of sub.grantedSpells) if (g.level <= ch.level) for (const n of g.spells) { const sp = data.spells.find(n); if (sp) out.push(sp.name); }
  const extra = characterHooks(ch)?.spells?.(data, ch) ?? [];
  for (const n of extra) { const sp = data.spells.find(n); if (sp) out.push(sp.name); }
  return [...new Set(out)];
}

export const subPools = (data: GameData, ch: Character): Record<string, Pool> => characterHooks(ch)?.pools?.(data, ch) ?? {};
export const subTags = (data: GameData, ch: Character): string[] => characterHooks(ch)?.tags?.(data, ch) ?? [];
export function subArmorClass(data: GameData, ch: Character, ac: number): number { const f = characterHooks(ch)?.armorClass; return f ? f(data, ch, ac) : ac; }
export function subAttackOptions(data: GameData, ch: Character, out: AttackOption[]): void { characterHooks(ch)?.attackOptions?.(data, ch, out); }
export const subSpeedBonus = (data: GameData, ch: Character): number => characterHooks(ch)?.speedBonus?.(data, ch) ?? 0;
export function subBuild(data: GameData, ch: Character, c: Combatant): void { characterHooks(ch)?.build?.(data, ch, c); }

// ---------------------------------------------------------------- turns

export const subInitiative = (ctx: Ctx, s: CombatState, c: Combatant): number => combatantHooks(c)?.initiative?.(ctx, s, c) ?? 0;
export const subInitiativeAdvantage = (c: Combatant): boolean => combatantHooks(c)?.initiativeAdvantage?.(c) ?? false;

export function subTurnStart(ctx: Ctx, s: CombatState, actor: Combatant): void {
  combatantHooks(actor)?.turnStart?.(ctx, s, actor);
  for (const [h, k] of holders(s)) k.anyTurnStart?.(ctx, s, h, actor);
}
export function subTurnEnd(ctx: Ctx, s: CombatState, actor: Combatant): void {
  combatantHooks(actor)?.turnEnd?.(ctx, s, actor);
  for (const [h, k] of holders(s)) k.anyTurnEnd?.(ctx, s, h, actor);
}

// ---------------------------------------------------------------- attacks

export function subAttackMods(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): { adv: string[]; dis: string[] } {
  const adv: string[] = [], dis: string[] = [];
  for (const [h, k] of holders(s)) { const r = k.attackMods?.(s, h, attacker, target, opt); if (r) { adv.push(...(r.adv ?? [])); dis.push(...(r.dis ?? [])); } }
  return { adv, dis };
}
export function subToHit(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): number {
  let n = 0;
  for (const [h, k] of holders(s)) n += k.toHit?.(ctx, s, h, attacker, target, opt) ?? 0;
  return n;
}
export function subBeforeRoll(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, m: AttackContext): void {
  for (const [h, k] of holders(s)) k.beforeRoll?.(ctx, s, h, attacker, target, opt, m);
}
/** Reactions after the d20: each holder sees the roll as changed by the ones before it. */
export function subAfterRoll(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, r: RollInfo): RollChange {
  const out: RollChange = { add: 0, cancelCrit: false };
  // Fighter (Runic Shield): a replaced d20 counts for the holders after it, with the attack's own crit range.
  const critMin = opt.weapon ? Number(/^crit:(\d+)/.exec(attacker.effects.find((e) => e.startsWith("crit:")) ?? "")?.[1] ?? 20) : 20;
  for (const [h, k] of holders(s)) {
    const d20 = out.d20 ?? r.d20;
    const base = out.d20 === undefined ? r : { ...r, d20, total: r.total - r.d20 + d20, crit: d20 >= critMin, hit: d20 >= critMin };
    const now: RollInfo = { ...base, total: base.total + (out.add ?? 0), crit: base.crit && !out.cancelCrit };
    now.hit = now.crit || (d20 !== 1 && now.total >= r.ac) || (base.hit && d20 === 20);
    const c = k.afterRoll?.(ctx, s, h, attacker, target, opt, now);
    if (c) { out.add = (out.add ?? 0) + (c.add ?? 0); if (c.cancelCrit) out.cancelCrit = true; if (c.d20 !== undefined) out.d20 = c.d20; }
  }
  return out;
}
export function subDefend(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): { reduce: number; halve: boolean } {
  let reduce = 0, halve = false;
  for (const [h, k] of holders(s)) { const r = k.defend?.(ctx, s, h, attacker, target, opt); if (r) { reduce += r.reduce ?? 0; halve = halve || Boolean(r.halve); } }
  return { reduce, halve };
}
export function subOnHit(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, info: HitInfo): number {
  let n = 0;
  for (const [h, k] of holders(s)) { if (target.dead) break; n += k.onHit?.(ctx, s, h, attacker, target, opt, info) ?? 0; }
  return n;
}
export function subWhenHit(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, info: HitInfo): void {
  for (const [h, k] of holders(s)) k.whenHit?.(ctx, s, h, attacker, target, opt, info);
}
export function subOnMiss(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): void {
  for (const [h, k] of holders(s)) k.onMiss?.(ctx, s, h, attacker, target, opt);
}

// ---------------------------------------------------------------- damage

export const subResists = (s: CombatState, target: Combatant, type: string, info: DamageInfo): boolean => holders(s).some(([h, k]) => k.resists?.(s, h, target, type, info) ?? false);
export const subPierces = (s: CombatState, target: Combatant, type: string, info: DamageInfo): boolean => holders(s).some(([h, k]) => k.pierces?.(s, h, target, type, info) ?? false);
export function subDamageTaken(ctx: Ctx, s: CombatState, target: Combatant, amount: number, type: string, info: DamageInfo): number {
  let n = amount;
  for (const [h, k] of holders(s)) { if (n <= 0) break; if (k.damageTaken) n = Math.max(0, k.damageTaken(ctx, s, h, target, n, type, info)); }
  return n;
}
export function subAfterDamage(ctx: Ctx, s: CombatState, target: Combatant, dealt: number, type: string, info: DamageInfo): void {
  for (const [h, k] of holders(s)) k.afterDamage?.(ctx, s, h, target, dealt, type, info);
}
export function subOnDrop(ctx: Ctx, s: CombatState, victim: Combatant, by: Combatant | undefined): void {
  for (const [h, k] of holders(s)) k.onDrop?.(ctx, s, h, victim, by);
}
export const subShrugOff = (ctx: Ctx, s: CombatState, c: Combatant): boolean => combatantHooks(c)?.shrugOff?.(ctx, s, c) ?? false;

// ---------------------------------------------------------------- saves

export const subSaveAdvantage = (s: CombatState, c: Combatant, ability: Ability, info: SaveInfo): boolean => holders(s).some(([h, k]) => k.saveAdvantage?.(s, h, c, ability, info) ?? false);
export const subSaveDisadvantage = (s: CombatState, c: Combatant, ability: Ability, info: SaveInfo): boolean => holders(s).some(([h, k]) => k.saveDisadvantage?.(s, h, c, ability, info) ?? false);
export function subSaveMod(ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, info: SaveInfo): number {
  let n = 0;
  for (const [h, k] of holders(s)) n += k.saveMod?.(ctx, s, h, c, ability, info) ?? 0;
  return n;
}
/** The first holder that changes a failed save. */
export function subSaveFail(ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, info: SaveInfo & { total: number }): SaveFail | undefined {
  for (const [h, k] of holders(s)) { const r = k.saveFail?.(ctx, s, h, c, ability, info); if (r && (r.reroll || (r.add ?? 0) !== 0)) return r; }
  return undefined;
}

// ---------------------------------------------------------------- spells

export function subSpellSave(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, target: Combatant): SpellSaveChange {
  const out: SpellSaveChange = {};
  for (const [h, k] of holders(s)) {
    const r = k.spellSave?.(ctx, s, h, caster, spell, target);
    if (!r) continue;
    if (r.autoSuccess) out.autoSuccess = true;
    if (r.noneOnSuccess) out.noneOnSuccess = true;
    if (r.halfOnSuccess) out.halfOnSuccess = true;
    if (r.disadvantage) out.disadvantage = true;
    if (r.note && !out.note) out.note = r.note;
  }
  return out;
}
export function subSpellDamage(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, target: Combatant, type: string): number {
  let n = 0;
  for (const [h, k] of holders(s)) n += k.spellDamage?.(ctx, s, h, caster, spell, target, type) ?? 0;
  return n;
}
export const subSpellMaxDamage = (ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, type: string): boolean =>
  holders(s).some(([h, k]) => k.spellMaxDamage?.(ctx, s, h, caster, spell, type) ?? false);
export function subHealing(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, target: Combatant, slotLevel: number): { max: boolean; add: number } {
  let max = false, add = 0;
  for (const [h, k] of holders(s)) { const r = k.healing?.(ctx, s, h, caster, spell, target, slotLevel); if (r) { max = max || Boolean(r.max); add += r.add ?? 0; } }
  return { max, add };
}
export function subAfterCast(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, info: CastInfo): void {
  for (const [h, k] of holders(s)) k.afterCast?.(ctx, s, h, caster, spell, info);
}
export function subCastKind(s: CombatState, caster: Combatant, spell: Spell, kind: "action" | "bonus" | "reaction"): "action" | "bonus" | "reaction" {
  return combatantHooks(caster)?.castKind?.(s, caster, spell, kind) ?? kind;
}

// ---------------------------------------------------------------- feature actions

export function subRows(ctx: Ctx, s: CombatState, c: Combatant, why: Why): FeatureRow[] { return combatantHooks(c)?.rows?.(ctx, s, c, why) ?? []; }
export function subTargets(s: CombatState, c: Combatant, id: string): Combatant[] { return combatantHooks(c)?.targets?.(s, c, id) ?? []; }
export function subUse(ctx: Ctx, s: CombatState, c: Combatant, id: string, target: Combatant | undefined, aim: Aim): void {
  const k = combatantHooks(c);
  if (!k?.use) throw new Error(`unknown feature ${id}`);
  k.use(ctx, s, c, id, target, aim);
}
export const subAiBefore = (ctx: Ctx, s: CombatState, c: Combatant, usable: Usable, tryUse: TryUse): boolean => combatantHooks(c)?.aiBefore?.(ctx, s, c, usable, tryUse) ?? false;
export function subAiAfter(ctx: Ctx, s: CombatState, c: Combatant, usable: Usable, tryUse: TryUse): void { combatantHooks(c)?.aiAfter?.(ctx, s, c, usable, tryUse); }

// ---------------------------------------------------------------- added for the Druid circles (subclass/druid.ts)

/** A creature moved one space (Halo of Spores, Spreading Spores, Cauterizing Flames). */
export function subMoved(ctx: Ctx, s: CombatState, mover: Combatant, from: Pos): void {
  for (const [h, k] of holders(s)) { if (mover.dead || mover.hp <= 0) break; k.moved?.(ctx, s, h, mover, from); }
}
/** The attack automatically misses before it is rolled (Nature's Sanctuary). */
export const subAutoMiss = (ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): boolean =>
  holders(s).some(([h, k]) => k.autoMiss?.(ctx, s, h, attacker, target, opt) ?? false);
// ---------------------------------------------------------------- rage (added for the Barbarian module, barbarian.ts)

/** The combatant just entered its rage (features.ts "rage"). */
export function subRageStart(ctx: Ctx, s: CombatState, c: Combatant): void { combatantHooks(c)?.rageStart?.(ctx, s, c); }
/** The combatant's rage just ended (combat.ts endRage, features.ts "end-rage"). */
export function subRageEnd(s: CombatState, c: Combatant): void { combatantHooks(c)?.rageEnd?.(s, c); }
// ---------------------------------------------------------------- Monk (added for subclass/monk.ts)

/** Flurry of Blows was used (features.ts): Drunken Technique, Intoxicated Frenzy. True when the subclass made the strikes itself. */
export const subFlurry = (ctx: Ctx, s: CombatState, c: Combatant, target: Combatant | undefined): boolean => combatantHooks(c)?.flurry?.(ctx, s, c, target) ?? false;
// ---------------------------------------------------------------- added for the Bard subclasses (bard.ts)

/** A held Bardic Inspiration die was just rolled for an attack roll or a save. Returns true when the creature keeps the die. */
export function subInspirationUsed(ctx: Ctx, s: CombatState, user: Combatant, use: InspirationUse): boolean {
  let keep = false;
  for (const [h, k] of holders(s)) if (k.inspirationUsed?.(ctx, s, h, user, use)?.keep) keep = true;
  return keep;
}
/** The first holder's reason to waste an attack before it is rolled (Unbreakable Majesty), or undefined. */
export function subAttackWasted(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): string | undefined {
  for (const [h, k] of holders(s)) { const r = k.attackWasted?.(ctx, s, h, attacker, target, opt); if (r) return r; }
  return undefined;
}
// ---------------------------------------------------------------- added for Ranger subclasses (ranger.ts)

/** The attack option with its weapon damage retyped by a subclass (Planar Warrior: force), or `opt` itself when nothing changes. */
export function subAttackDamage(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): AttackOption {
  for (const [h, k] of holders(s)) {
    const t = k.attackDamageType?.(s, h, attacker, target, opt);
    if (t) return { ...opt, damage: opt.damage.map((p) => ({ ...p, type: t })) };
  }
  return opt;
}
/** True when a holder makes `c`'s save succeed automatically before it is rolled (Slayer's Counter). */
export const subBeforeSave = (ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, info: SaveInfo): boolean =>
  holders(s).some(([h, k]) => k.beforeSave?.(ctx, s, h, c, ability, info) ?? false);
export function subAfterSave(ctx: Ctx, s: CombatState, c: Combatant, ability: Ability, info: SaveInfo & { success: boolean; total: number }): void {
  for (const [h, k] of holders(s)) k.afterSave?.(ctx, s, h, c, ability, info);
}
/** True when a holder foils a spell just cast (Magic-User's Nemesis). */
export const subSpellFails = (ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell): boolean =>
  holders(s).some(([h, k]) => k.spellFails?.(ctx, s, h, caster, spell) ?? false);
// ---------------------------------------------------------------- movement (Fighter)

/**
 * Fighter (Hold the Line, Vigilant Defender, Ferocious Charger, Grasping Arrow): every holder sees `mover` about to step from `from`
 * to `to`. `oa` says whether this move can provoke opportunity attacks from a creature. Returns true when the mover must stop (a
 * holder stopped it, or it dropped).
 */
export function subMoveStep(ctx: Ctx, s: CombatState, mover: Combatant, from: Pos, to: Pos, oa: (e: Combatant) => boolean): boolean {
  for (const [h, k] of holders(s)) {
    if (k.moveStep?.(ctx, s, h, mover, from, to, oa(h))) return true;
    if (mover.dead || mover.hp <= 0) return true;
  }
  return false;
}
// ---------------------------------------------------------------- added by the Cleric module

/** Cleric (Protective Bond): another creature takes this damage instead of `target`. True when a holder intercepted it. */
export const subInterceptDamage = (ctx: Ctx, s: CombatState, target: Combatant, amount: number, type: string, info: DamageInfo): boolean =>
  holders(s).some(([h, k]) => k.interceptDamage?.(ctx, s, h, target, amount, type, info) ?? false);
// ---------------------------------------------------------------- added for the Sorcerer (subclass/sorcerer.ts)

/** Sorcerer: the dice of a spell's damage part or healing roll after every holder's spellDice hook (Empowered Healing, Spell Bombardment). */
export function subSpellDice(ctx: Ctx, s: CombatState, caster: Combatant, spell: Spell, r: SpellDiceRoll): number[] {
  let rolls = [...r.rolls];
  for (const [h, k] of holders(s)) { const out = k.spellDice?.(ctx, s, h, caster, spell, { ...r, rolls }); if (out) rolls = [...out]; }
  return rolls;
}
/** Sorcerer: the lowest d20 a saving throw of `c` can count as (0 when no holder sets one; Trance of Order). */
export function subSaveMinD20(s: CombatState, c: Combatant, ability: Ability, info: SaveInfo): number {
  let n = 0;
  for (const [h, k] of holders(s)) n = Math.max(n, k.saveMinD20?.(s, h, c, ability, info) ?? 0);
  return n;
}
/** Sorcerer: the lowest d20 an attack roll of `attacker` can count as (0 when no holder sets one; Trance of Order). */
export function subAttackMinD20(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): number {
  let n = 0;
  for (const [h, k] of holders(s)) n = Math.max(n, k.attackMinD20?.(s, h, attacker, target, opt) ?? 0);
  return n;
}
// ---------------------------------------------------------------- added for the Wizard (subclass/wizard.ts)

/** The d20 a holder sets before `roller` rolls (Portent, Illusory Self), or undefined to roll normally. */
export function subPresetD20(ctx: Ctx, s: CombatState, roller: Combatant, r: PresetRoll): number | undefined {
  for (const [h, k] of holders(s)) { const n = k.presetD20?.(ctx, s, h, roller, r); if (n !== undefined) return n; }
  return undefined;
}
/** The creature an attack is actually made against (Instinctive Charm may divert it). Call only for an attack legal against `target`. */
export function subRedirectAttack(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): Combatant {
  for (const [h, k] of holders(s)) { const t = k.redirectAttack?.(ctx, s, h, attacker, target, opt); if (t) return t; }
  return target;
}
/** True when damage cannot break `c`'s concentration right now (Focused Conjuration, Grasping Tentacles). */
export const subKeepConcentration = (ctx: Ctx, s: CombatState, c: Combatant, dmg: number): boolean => combatantHooks(c)?.keepConcentration?.(ctx, s, c, dmg) ?? false;
// ---------------------------------------------------------------- added for the Warlock subclasses (warlock.ts)

/** Lowest natural d20 that crits on this attack (20 unless a holder lowers it: Hexblade's Curse). */
export function subCritRange(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption): number {
  let n = 20;
  for (const [h, k] of holders(s)) { const r = k.critRange?.(s, h, attacker, target, opt); if (typeof r === "number") n = Math.min(n, r); }
  return n;
}
/** After `c`'s own death saving throw (Defy Death). */
export function subAfterDeathSave(ctx: Ctx, s: CombatState, c: Combatant, success: boolean, natural: number): void { combatantHooks(c)?.afterDeathSave?.(ctx, s, c, success, natural); }
// ---------------------------------------------------------------- added for the Rogue subclasses (rogue.ts)

/** The attacker's subclass rules for its Sneak Attack: allowed without advantage or an adjacent ally, and extra d6s. */
export function subSneakAttack(s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, mode: "normal" | "advantage" | "disadvantage"): { allow: boolean; dice: number } {
  const r = combatantHooks(attacker)?.sneakAttack?.(s, attacker, target, opt, mode);
  return { allow: Boolean(r?.allow), dice: r?.dice ?? 0 };
}
export function subAfterSneakAttack(ctx: Ctx, s: CombatState, attacker: Combatant, target: Combatant, opt: AttackOption, info: { crit: boolean; dealt: number }): void {
  combatantHooks(attacker)?.afterSneakAttack?.(ctx, s, attacker, target, opt, info);
}
/** True when some holder keeps `enemy` from making an opportunity attack against `mover`. */
export const subBlocksOpportunity = (s: CombatState, enemy: Combatant, mover: Combatant): boolean => holders(s).some(([h, k]) => k.blocksOpportunity?.(s, h, enemy, mover) ?? false);
export const subStealthAdvantage = (s: CombatState, c: Combatant): boolean => combatantHooks(c)?.stealthAdvantage?.(s, c) ?? false;
export const subCheckAdvantage = (s: CombatState, c: Combatant, skill: string): boolean => combatantHooks(c)?.checkAdvantage?.(s, c, skill) ?? false;
// ---------------------------------------------------------------- added for the Paladin module (paladin.ts)

/** Paladin: the first holder's reason to stop `c` before its next willing step (Champion Challenge, Aura of Conquest), if any. */
export function subMoveBlocked(s: CombatState, c: Combatant, from: Combatant["pos"], to: Combatant["pos"]): string | undefined {
  for (const [h, k] of holders(s)) { const r = k.moveBlocked?.(s, h, c, from, to); if (r) return r; }
  return undefined;
}
/** Paladin: initiative bonuses holders give to any combatant (Aura of the Sentinel). */
export function subInitiativeAura(ctx: Ctx, s: CombatState, c: Combatant): number {
  let n = 0;
  for (const [h, k] of holders(s)) n += k.initiativeAura?.(ctx, s, h, c) ?? 0;
  return n;
}
/** Paladin: some holder gives `c` advantage on its death saving throw (Exalted Champion). */
export const subDeathSaveAdvantage = (s: CombatState, c: Combatant): boolean => holders(s).some(([h, k]) => k.deathSaveAdvantage?.(s, h, c) ?? false);
