/**
 * The player's combat input modes and the lists they choose from. One job: given the fight and the player's combatant, say which
 * attacks, spells, targets and squares are on offer and why some are not, so the screen can draw menus, ranges and area previews.
 * Nothing here changes the fight; the screen calls the engine's action functions when a choice is confirmed.
 */
import type { Spell } from "../data/schema.js";
import { type AttackOption, type CombatState, type Combatant, type Ctx, alive, attackBlockedReason, distance, enemiesOf } from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import { type Pos, posKey } from "../engine/environment.js";
import { castableSpells, parseArea, resolveTargeting } from "../engine/spellcast.js";
import { parseRangeFeet } from "../engine/combat.js";
import { healingDice } from "../game/explore.js";
import type { Character } from "../engine/character.js";
import { partySees } from "./scene.js";

export type CMode =
  | { kind: "menu" }
  | { kind: "move"; cursor: Pos }
  | { kind: "attack-option"; index: number }
  | { kind: "attack-target"; option: string; index: number }
  | { kind: "cast-spell"; index: number }
  | { kind: "cast-target"; spell: string; slot: number | undefined; index: number; picked: string[] }
  | { kind: "cast-point"; spell: string; slot: number | undefined; cursor: Pos }
  | { kind: "potion"; index: number }
  | { kind: "potion-target"; item: string; index: number }
  | { kind: "help-target"; index: number }
  | { kind: "feature"; index: number }
  | { kind: "feature-target"; id: string; index: number }
  | { kind: "feature-point"; id: string; cursor: Pos };

export const MENU: CMode = { kind: "menu" };

/** Options the Attack action offers (multiattack first). */
export function attackOptions(me: Combatant): AttackOption[] {
  return [...me.attacks.filter((a) => a.kind === "multiattack"), ...me.attacks.filter((a) => a.kind === "attack" && !a.offHand)];
}

export interface TargetRow { c: Combatant; feet: number; blocked: string | null }

/** Living foes the party perceives, nearest first, with the reason `opt` cannot reach each one. */
export function attackTargets(s: CombatState, me: Combatant, opt: AttackOption): TargetRow[] {
  const first = opt.kind === "multiattack" ? (me.attacks.find((a) => a.name === opt.plan?.[0]?.option) ?? opt) : opt;
  return enemiesOf(s, me).filter((c) => alive(c) && partySees(s, c))
    .map((c) => ({ c, feet: distance(me.pos, c.pos), blocked: attackBlockedReason(s, me, c, first) }))
    .sort((a, b) => a.feet - b.feet);
}

/** True for spells that hurt or hinder (aimed at foes first). */
export function hostileSpell(sp: Spell): boolean {
  return !!(sp.mechanics.attack || sp.mechanics.save || (sp.mechanics.damage && sp.mechanics.damage.length > 0));
}

export interface SpellRow { name: string; level: number; usable: boolean; reason?: string; spell: Spell }

export function spellRows(ctx: Ctx, me: Combatant): SpellRow[] {
  return castableSpells(ctx, me).flatMap((r) => { const sp = ctx.data.spells.find(r.name); return sp ? [{ ...r, spell: sp }] : []; });
}

/** Slot levels `me` could spend on `sp` right now (empty for cantrips and slotless casters). */
export function slotChoices(me: Combatant, sp: Spell): number[] {
  if (sp.level === 0) return [];
  const out: number[] = [];
  for (let l = sp.level; l <= 9; l++) if ((me.slots[l - 1] ?? 0) > 0) out.push(l);
  return out;
}

/** How a spell picks what it affects. */
export function targetingKind(sp: Spell): "self" | "area" | "creatures" {
  if (parseArea(sp)) return "area";
  return parseRangeFeet(sp.range) === 0 ? "self" : "creatures";
}

/** Creatures a creature-targeted spell could be aimed at: foes first for hostile spells, allies (and self) first otherwise. */
export function spellTargets(s: CombatState, me: Combatant, sp: Spell): TargetRow[] {
  const range = parseRangeFeet(sp.range);
  const rows = s.combatants.filter((c) => alive(c) && partySees(s, c)).map((c) => {
    let blocked: string | null = null;
    try { resolveTargeting(s, me, sp, { targetIds: [c.id] }); } catch (e) { blocked = (e as Error).message; }
    return { c, feet: distance(me.pos, c.pos), blocked };
  });
  const hostile = hostileSpell(sp);
  const rank = (r: TargetRow): number => ((r.c.side === me.side) === hostile ? 1 : 0);
  void range;
  return rows.sort((a, b) => rank(a) - rank(b) || a.feet - b.feet);
}

/** Area preview at `point`: the cells it covers and who is caught, or the reason the point is illegal. */
export function areaPreview(s: CombatState, me: Combatant, sp: Spell, point: Pos): { cells: Set<string>; targets: Combatant[]; error: string | null } {
  try {
    const t = resolveTargeting(s, me, sp, { point });
    return { cells: new Set(t.cells.map(posKey)), targets: t.targets, error: null };
  } catch (e) {
    return { cells: new Set(), targets: [], error: (e as Error).message };
  }
}

/** Healing potions in the hero's pack. */
export function potionRows(data: GameData, hero: Character): { name: string; qty: number; dice: string }[] {
  return hero.inventory.flatMap((i) => { const d = healingDice(data, i.name); return d && i.qty > 0 ? [{ name: i.name, qty: i.qty, dice: d }] : []; });
}

/** Self and living allies within 5 feet (potion and Help targets). */
export function adjacentAllies(s: CombatState, me: Combatant, includeSelf: boolean): Combatant[] {
  return s.combatants.filter((c) => c.side === me.side && alive(c) && (c.id === me.id ? includeSelf : distance(me.pos, c.pos) <= 5));
}

/** Cursor moved by (dx, dy), kept on the battlefield. */
export function moveCursor(s: CombatState, p: Pos, dx: number, dy: number): Pos {
  return { x: Math.max(0, Math.min(s.env.width - 1, p.x + dx)), y: Math.max(0, Math.min(s.env.height - 1, p.y + dy)) };
}
