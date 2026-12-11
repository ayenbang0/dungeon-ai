/**
 * School of Evocation (PHB p.117-118).
 * - Sculpt Spells (2nd): an evocation spell spares up to 1 + the spell's level other creatures the wizard can see: they succeed on
 *   the save automatically and take no damage where they would take half. The wizard's allies in the area are chosen, in the order
 *   the area lists them.
 * - Potent Cantrip (6th): a creature that succeeds on its save against the wizard's damaging cantrip still takes half damage (and
 *   no other effect).
 * - Empowered Evocation (10th): + Intelligence modifier to one damage roll of a wizard evocation spell (every target of the single
 *   roll of a save spell; only the first hit of an attack spell that makes several attacks).
 * - Overchannel (14th): maximum damage with a damaging wizard spell of 1st to 5th level. The first use after a long rest is free;
 *   each later use deals the wizard 2d12 necrotic per spell level, 1d12 more per level for each use after that, ignoring
 *   resistance and immunity. Armed with a toggle before casting (companions arm only the free use); the "Overchannel" pool counts
 *   the uses since the long rest (20 - uses left).
 * Evocation Savant is outside a fight. Magic Missile's darts are resolved by a path without the spell damage hooks (spellcast.ts),
 * so neither Empowered Evocation nor Overchannel applies to it, and an armed Overchannel waits for the next spell.
 */
import { type Combatant, type CombatState, type Ctx, canSee, conscious, enemiesOf, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { Spell } from "../../../data/schema.js";
import type { SpellSaveChange, SubclassHooks } from "../hooks.js";
import { dealDamage, fx, hasF, hasPool, left, mod, spend } from "../kit.js";
import { castOf, dealsDamage, dropFlags, isWizardSpell, school, subHas } from "./shared.js";

const OVER = "Overchannel";
const OVER_MAX = 20;
const ARMED = "overchannel-armed";
const usesSoFar = (h: Combatant): number => OVER_MAX - left(h, OVER);

/** Overchannel (PHB p.118): a wizard spell of 1st through 5th level that deals damage (Magic Missile: see the header). */
const overchannels = (spell: Spell, level: number): boolean =>
  isWizardSpell(spell) && dealsDamage(spell) && level >= 1 && level <= 5 && spell.name.toLowerCase() !== "magic missile";

/** The necrotic backlash of the k-th use since a long rest (k >= 2): k d12 per spell level, ignoring resistance and immunity. */
function backlash(ctx: Ctx, s: CombatState, h: Combatant, k: number, level: number): void {
  if (h.dead) return;
  const immune = h.immune;
  h.immune = immune.filter((e) => !e.includes("necrotic"));
  try { dealDamage(ctx, s, h, h, `${k * level}d12`, "necrotic", OVER); } finally { h.immune = immune; }
}

export const evocation: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subHas(data, ch, OVER) ? { [OVER]: { max: OVER_MAX, per: "long" } } : {}; },

  spellSave(_ctx, s, h, caster, spell, target) {
    if (caster.id !== h.id) return undefined;
    const out: SpellSaveChange = {};
    // Potent Cantrip (PHB p.117): half damage on a successful save against the wizard's damaging cantrip.
    if (hasF(h, "Potent Cantrip") && spell.level === 0 && dealsDamage(spell)) out.halfOnSuccess = true;
    // Sculpt Spells (PHB p.117): 1 + the spell's level other creatures the wizard can see.
    if (hasF(h, "Sculpt Spells") && school(spell) === "evocation" && target.id !== h.id && target.side === h.side && canSee(s, h, target)) {
      const c = castOf(s, h, spell);
      const mark = `sculpt:${c.key}:`;
      if (h.flags.filter((f) => f.startsWith(mark)).length < 1 + c.level) {
        h.flags.push(`${mark}${target.id}`);
        out.autoSuccess = true;
        out.noneOnSuccess = true;
      }
    }
    return out;
  },

  spellDamage(_ctx, s, h, caster, spell) {
    // Empowered Evocation (PHB p.118): Intelligence modifier on one damage roll of a wizard evocation spell.
    if (caster.id !== h.id || !hasF(h, "Empowered Evocation") || school(spell) !== "evocation" || !isWizardSpell(spell)) return 0;
    if (spell.mechanics.attack) {
      const mark = `empowered:${castOf(s, h, spell).key}`;
      if (h.flags.includes(mark)) return 0;
      h.flags.push(mark);
    }
    return Math.max(0, mod(h, "int"));
  },

  spellMaxDamage(_ctx, s, h, caster, spell) {
    if (caster.id !== h.id || !h.flags.includes(ARMED) || !hasF(h, OVER) || left(h, OVER) <= 0) return false;
    const c = castOf(s, h, spell);
    if (!overchannels(spell, c.level)) return false;
    if (!h.flags.includes(`overchannel-cast:${c.key}`)) h.flags.push(`overchannel-cast:${c.key}`);
    return true;
  },

  afterCast(ctx, s, h, caster, spell, info) {
    if (caster.id !== h.id) return;
    dropFlags(h, "sculpt:");
    dropFlags(h, "empowered:");
    const maximized = h.flags.some((f) => f.startsWith("overchannel-cast:"));
    dropFlags(h, "overchannel-cast:");
    // The use counts when the spell's damage was maximized, or when an attack spell was cast with it armed and missed.
    if (!h.flags.includes(ARMED) || left(h, OVER) <= 0 || !overchannels(spell, info.slotLevel) || !(maximized || spell.mechanics.attack)) return;
    const k = usesSoFar(h) + 1;
    spend(h, OVER);
    h.flags = h.flags.filter((f) => f !== ARMED);
    log(s, `${h.name} overchannels ${spell.name}${k === 1 ? " (first use since a long rest: no harm)" : ""}.`, "spell");
    fx(s, h, OVER, "other", { target: h, damageType: "necrotic" });
    if (k >= 2) backlash(ctx, s, h, k, info.slotLevel);
  },

  // The backlash ignores resistance (immunity is lifted in backlash()).
  pierces(_s, h, target, _type, info) { return target.id === h.id && info.source === OVER; },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasPool(h, OVER)) return [];
    const k = usesSoFar(h) + 1;
    return [{ id: "sub-overchannel", name: OVER, cost: "free", target: "none", toggle: true, on: h.flags.includes(ARMED),
      detail: `maximum damage with your next damaging wizard spell of 1st-5th level; ${k === 1 ? "this use is free" : `this use costs ${k}d12 necrotic per spell level`}`,
      blocked: why([left(h, OVER) > 0, "too many uses; rest first"]) }];
  },

  use(_ctx, s, h, id) {
    if (id !== "sub-overchannel") throw new Error(`unknown feature ${id}`);
    if (h.flags.includes(ARMED)) h.flags = h.flags.filter((f) => f !== ARMED); else h.flags.push(ARMED);
    log(s, `Overchannel ${h.flags.includes(ARMED) ? "armed" : "off"}.`, "system");
  },

  // A companion arms only the free use, when the fight is worth it (two or more foes, or one with 30 hit points or more).
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-overchannel") || h.flags.includes(ARMED) || usesSoFar(h) > 0) return false;
    const foes = enemiesOf(s, h).filter((e) => conscious(e));
    if (foes.length >= 2 || foes.some((e) => e.hp >= 30)) tryUse("sub-overchannel");
    return false;
  },
};
