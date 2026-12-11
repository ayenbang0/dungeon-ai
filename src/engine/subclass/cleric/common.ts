/**
 * Pieces several Cleric domains share: Divine Strike (eight domains, each with its own damage type), Potent Spellcasting, the
 * martial-weapon proficiency some domains grant, the Channel Divinity pool, and the small rules checks (who sees or hears whom,
 * free cells, a monster's Hit Dice) the domain hooks lean on.
 *
 * ESM cycle safety: nothing here touches an imported engine value at module load; everything runs inside functions. The hooks the
 * domain files put in their tables at load (Potent Spellcasting, martial weapons, Divine Strike) are function declarations, so they are
 * usable even while this module is still being evaluated in an import cycle.
 */
import type { Character } from "../../character.js";
import { proficiency } from "../../character.js";
import type { AttackOption, Combatant, CombatState, Ctx } from "../../combat.js";
import { alive, canSee, hasCondition, isIncapacitated, log } from "../../combat.js";
import type { GameData } from "../../data.js";
import { type Pos, addLight, inBounds, propsAt, removeLight, samePos } from "../../environment.js";
import type { Spell } from "../../../data/schema.js";
import { abilityMod } from "../../tables.js";
import type { Pool } from "../../featureRules.js";
import type { HitInfo, SubclassHooks } from "../hooks.js";
import { dealDamage, hasF, isTurnOf, left, lvl, mod, oncePerTurn, spend } from "../kit.js";

export const CD = "Channel Divinity";

/** Channel Divinity uses left. */
export const cd = (c: Combatant): number => left(c, CD);
export function spendCd(c: Combatant): void { spend(c, CD); }

const norm = (s: string): string => s.trim().toLowerCase();

/** The character's own subclass grants `feature` at its level (read from the subclass table, as the combatant's features are). */
export function chHas(data: GameData, ch: Character, feature: string): boolean {
  if (!ch.subclassName) return false;
  const sub = data.subclasses.find(ch.subclassName);
  return sub?.features.some((f) => f.level <= ch.level && norm(f.name) === norm(feature)) ?? false;
}

/** Wisdom modifier, minimum 1: the number of uses of most domain features ("a number of times equal to your Wisdom modifier"). */
export const wisUses = (ch: Character): number => Math.max(1, abilityMod(ch.abilities.wis));
export const profUses = (ch: Character): number => proficiency(ch);


/** Players switch an option on with a "<id>-on" flag; companions decide for themselves. */
export const armed = (c: Combatant, flag: string): boolean => c.flags.includes(flag);
/** Reactions players can switch off ("off:<name>"); on by default. */
export const allowed = (c: Combatant, name: string): boolean => !(c.kind === "pc" && c.flags.includes(`off:${name}`));
export function toggleFlag(s: CombatState, c: Combatant, flag: string, label: string): void {
  if (c.flags.includes(flag)) c.flags = c.flags.filter((f) => f !== flag); else c.flags.push(flag);
  const on = flag.startsWith("off:") ? !c.flags.includes(flag) : c.flags.includes(flag);
  log(s, `${label} ${on ? "on" : "off"}.`, "system");
}

/** A creature "can see or hear" `c`: it sees it, or it is not deafened (combat is never silent). */
export const seesOrHears = (s: CombatState, who: Combatant, c: Combatant): boolean => canSee(s, who, c) || !hasCondition(who, "deafened");

/** An unoccupied cell a creature could stand in. */
export function freeCell(s: CombatState, p: Pos, except?: Combatant): boolean {
  return inBounds(s.env, p) && propsAt(s.env, p).passable && !s.combatants.some((o) => o.id !== except?.id && alive(o) && samePos(o.pos, p));
}

/** Free cells within 5 feet of `p`, nearest to `from` first. */
export function cellsBeside(s: CombatState, p: Pos, from: Pos, except?: Combatant): Pos[] {
  const out: Pos[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    if (dx === 0 && dy === 0) continue;
    const q = { x: p.x + dx, y: p.y + dy };
    if (freeCell(s, q, except)) out.push(q);
  }
  const d = (q: Pos): number => Math.max(Math.abs(q.x - from.x), Math.abs(q.y - from.y));
  return out.sort((a, b) => d(a) - d(b));
}

/** A monster's number of Hit Dice ("8d10+8" has 8); 0 for characters. */
export function hitDiceOf(ctx: Ctx, c: Combatant): number {
  if (c.kind !== "monster") return 0;
  const dice = ctx.data.monsters.find(c.ref)?.hp.dice ?? "";
  const m = /^(\d+)d\d+/.exec(dice);
  return m ? Number(m[1]) : 0;
}

/** Damage-type factor against `t` (immune 0, resistant 1/2, vulnerable 2), for choosing a damage type. */
export function typeFactor(t: Combatant, type: string): number {
  if (t.immune.some((x) => x.includes(type))) return 0;
  const vul = t.vuln.some((x) => x.includes(type));
  const res = t.resist.some((x) => x.includes(type));
  return vul && !res ? 2 : res && !vul ? 0.5 : 1;
}
/** The type among `types` that hurts `t` most (first listed on a tie). */
export const bestType = (t: Combatant, types: readonly string[]): string =>
  [...types].sort((a, b) => typeFactor(t, b) - typeFactor(t, a))[0] as string;

/** Able to take part: alive, conscious and not incapacitated. */
export const active = (c: Combatant): boolean => alive(c) && c.hp > 0 && !isIncapacitated(c);

/** Cells (feet) between two combatants, on the 5-foot grid. */
export const ft = (a: Pos, b: Pos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) * 5;

// ---------------------------------------------------------------- Divine Strike

/**
 * Divine Strike (PHB p.60, p.62, p.63; XGtE p.19; TCE p.32, p.35; DMG p.97): once on each of the cleric's turns, when it hits a
 * creature with a weapon attack, the attack deals an extra 1d8 damage of the domain's type (2d8 from 14th level). The dice double on
 * a critical hit, like any extra damage of the attack. `type` picks the damage type for this hit. `after` runs once the extra damage
 * was dealt (Order's Wrath); `max` maximizes the dice (Destructive Wrath on thunder).
 */
export function divineStrike(
  type: (h: Combatant, target: Combatant, opt: AttackOption) => string,
  o: { magical?: (opt: AttackOption) => boolean; max?: (ctx: Ctx, s: CombatState, h: Combatant, type: string) => boolean; after?: (ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, dealt: number) => void } = {},
): NonNullable<SubclassHooks["onHit"]> {
  return (ctx, s, h, attacker, target, opt, info: HitInfo) => {
    if (attacker.id !== h.id || !hasF(h, "Divine Strike") || !opt.weapon || info.spell || !isTurnOf(s, h) || target.dead) return 0;
    if (!oncePerTurn(s, h, "divine-strike")) return 0;
    const t = type(h, target, opt);
    const dice = lvl(h) >= 14 ? "2d8" : "1d8";
    const max = o.max?.(ctx, s, h, t) ?? false;
    const dealt = dealDamage(ctx, s, h, target, dice, t, "Divine Strike", { crit: info.crit, halve: info.halve, magical: o.magical ? o.magical(opt) : true, max });
    o.after?.(ctx, s, h, target, dealt);
    return dealt;
  };
}

// ---------------------------------------------------------------- Potent Spellcasting

/** A cantrip on the cleric spell list; with Arcane Initiate (SCAG p.125) the cleric's wizard cantrips count as cleric cantrips too. */
export function clericCantrip(h: Combatant, spell: Spell): boolean {
  if (spell.level !== 0) return false;
  if (spell.classes.includes("Cleric")) return true;
  return hasF(h, "Arcane Initiate") && spell.classes.includes("Wizard");
}

/** Potent Spellcasting (PHB p.60; XGtE p.20; TCE p.33; SCAG p.126): the cleric adds its Wisdom modifier to the damage of its cleric cantrips. */
export function potentSpellcasting(...[, , h, caster, spell]: Parameters<NonNullable<SubclassHooks["spellDamage"]>>): number {
  return caster.id === h.id && hasF(h, "Potent Spellcasting") && clericCantrip(h, spell) ? mod(h, "wis") : 0;
}

// ---------------------------------------------------------------- Bonus Proficiencies: martial weapons

/**
 * Bonus Proficiencies (Tempest PHB p.62, War PHB p.63, Twilight TCE p.34; Bonus Proficiency, Death DMG p.96): proficiency with martial
 * weapons. The attack options are built with the class's own proficiencies (simple weapons for a cleric), so the proficiency bonus is
 * added here to the martial weapons the class does not already cover.
 */
export function martialWeapons(...[data, ch, out]: Parameters<NonNullable<SubclassHooks["attackOptions"]>>): void {
  const cls = data.classes.find(ch.className);
  const profs = (cls?.weaponProficiencies ?? []).map((p) => p.toLowerCase());
  if (profs.some((p) => p.includes("martial"))) return;
  for (const o of out) {
    if (!o.weapon || o.kind !== "attack") continue;
    const item = data.items.find(o.name.replace(/ \(off hand\)$/, ""));
    if (item?.weapon?.category !== "martial") continue;
    const name = item.name.toLowerCase();
    if (profs.some((p) => p.includes(name) || name.includes(p.replace(/s$/, "")))) continue;
    o.toHit += proficiency(ch);
  }
}

// ---------------------------------------------------------------- lights that move with the cleric

/**
 * Keeps a light that emanates from `c` (Corona of Light, Twilight Sanctuary) centred on it: placed lights do not move by themselves,
 * so the hooks call this at every turn boundary and before attacks. Changes the environment only when the cleric has moved.
 */
export function syncLight(s: CombatState, id: string, c: Combatant, brightFeet: number, dimFeet: number): void {
  const l = s.env.lights.find((x) => x.id === id);
  if (l && samePos(l.pos, c.pos)) return;
  if (l) removeLight(s.env, id);
  addLight(s.env, { id, pos: { ...c.pos }, brightFeet, dimFeet });
}
export function dropLight(s: CombatState, id: string): void { if (s.env.lights.some((x) => x.id === id)) removeLight(s.env, id); }

/** One limited-use pool when the character has reached `feature`. */
export function poolIf(data: GameData, ch: Character, feature: string, name: string, max: number, per: "short" | "long"): Record<string, Pool> {
  return chHas(data, ch, feature) ? { [name]: { max, per } } : {};
}
