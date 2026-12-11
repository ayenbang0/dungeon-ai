/**
 * Helpers shared by the wizard traditions: the slot level a spell was cast at (several features count "the spell's level", which is
 * the slot level when the spell is cast with a higher slot, PHB p.201), whether a spell is a wizard spell, and which spell a piece
 * of damage came from.
 */
import type { Spell } from "../../../data/schema.js";
import type { Character } from "../../character.js";
import type { Combatant, CombatState, Ctx } from "../../combat.js";
import type { GameData } from "../../data.js";
import type { DamageInfo } from "../hooks.js";

const CAST_TAIL = /^(?: at level (\d+))?(?:\.| via | \()/;

/**
 * The casting of `spell` by `caster` that is resolving (or resolved last): its level (the slot level when upcast, PHB p.201) and a key
 * unique to that casting (the index of its log line). Read from the "X casts Y[ at level N]." line spellcast.ts writes when a cast
 * begins, so it works inside hooks (spellSave, spellDamage, spellMaxDamage, afterDamage) that are not told the slot level.
 */
export function castOf(s: CombatState, caster: Combatant, spell: Spell): { level: number; key: number } {
  const prefix = `${caster.name} casts ${spell.name}`;
  for (let i = s.log.length - 1; i >= 0 && i >= s.log.length - 500; i--) {
    const e = s.log[i];
    if (!e || e.tag !== "spell" || !e.text.startsWith(prefix)) continue;
    const m = CAST_TAIL.exec(e.text.slice(prefix.length));
    if (!m) continue;
    return { level: m[1] ? Number(m[1]) : spell.level, key: i };
  }
  return { level: spell.level, key: -1 };
}

/** A spell on the wizard spell list ("wizard spell" in Empowered Evocation, Overchannel and Power Surge). */
export const isWizardSpell = (spell: Spell): boolean => spell.classes.some((c) => c.toLowerCase() === "wizard");

/** The name of the spell that dealt this damage when the dealer cast it (the source is one of the dealer's spells), else undefined. */
export function spellSource(info: DamageInfo): string | undefined {
  const src = info.source?.toLowerCase();
  if (!src || !info.by) return undefined;
  return info.by.spells.find((n) => n.toLowerCase() === src);
}

/** The Spell that dealt this damage, when it was one of the dealer's spells. */
export function spellOfDamage(ctx: Ctx, info: DamageInfo): Spell | undefined {
  const name = spellSource(info);
  return name ? ctx.data.spells.find(name) : undefined;
}

export const school = (spell: Spell): string => spell.school.toLowerCase();

/** The spell has damage the engine rolls (attack or save spells with damage dice). */
export const dealsDamage = (spell: Spell): boolean => (spell.mechanics.damage ?? []).length > 0;

/** Removes every flag starting with `prefix`. */
export function dropFlags(c: Combatant, prefix: string): void { c.flags = c.flags.filter((f) => !f.startsWith(prefix)); }

/** The character's own subclass grants `feature` at its level (index.ts hasSubFeature, without importing index.ts: ESM cycle). */
export function subHas(data: GameData, ch: Character, feature: string): boolean {
  if (!ch.subclassName) return false;
  const sub = data.subclasses.find(ch.subclassName);
  return sub?.features.some((f) => f.level <= ch.level && f.name.toLowerCase() === feature.toLowerCase()) ?? false;
}
