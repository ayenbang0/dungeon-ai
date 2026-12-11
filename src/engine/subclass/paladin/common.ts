/**
 * Helpers shared by the Sacred Oaths (paladin.ts): creature types without a ctx, Channel Divinity rows, timed tags, the "turned"
 * effect of Turn the Unholy / Turn the Faithless / Abjure the Extraplanar, toggles for automatic reactions, carried light, and the
 * damage transfer of Aura of the Guardian and Divine Allegiance.
 *
 * Timed effects follow the engine's Rage convention: an effect started in round R lasts while the round is at most R + 9 and ends at
 * the start of its owner's turn in round R + 10 (1 minute = 10 rounds).
 */
import {
  type Combatant, type CombatState, type Ctx, type DamageOpts, alive, applyDamage, canSee, conscious, coverFor, distance, hasCondition, isIncapacitated, log,
  rollSave,
} from "../../combat.js";
import type { GameData } from "../../data.js";
import type { Ability } from "../../../data/schema.js";
import type { FeatureCost, FeatureRow, FeatureTarget } from "../../features.js";
import type { LightKind } from "../../environment.js";
import { LIGHT_RADII } from "../../environment.js";
import { emitFx } from "../../fx.js";
import type { DamageInfo, Why } from "../hooks.js";
import { dcOf, fx, left, lvl, mod, reacts, spend } from "../kit.js";

// ---------------------------------------------------------------- game data without a ctx

let DATA: GameData | undefined;
/** Remembers the loaded game data (every oath's build hook calls it) for hooks that get no ctx (attackMods, resists, saves). */
export const remember = (d: GameData): void => { DATA = d; };
/** The remembered game data. */
export const gameData = (): GameData | undefined => DATA;

/** Creature type of a combatant ("undead", "fiend (devil)"), as combat.ts creatureType: a character is humanoid. */
export function typeOf(c: Combatant): string {
  if (c.wildShape) return (DATA?.monsters.find(c.wildShape.form)?.type ?? "beast").toLowerCase();
  return c.kind === "monster" ? (DATA?.monsters.find(c.ref)?.type ?? "").toLowerCase() : "humanoid";
}
export const isType = (c: Combatant, types: readonly string[]): boolean => { const t = typeOf(c); return types.some((x) => new RegExp(`\\b${x}`).test(t)); };

/** The creature types protection from evil and good guards against (PHB p.270), also the extraplanar types of the Oath of the Watchers. */
export const OTHERWORLDLY = ["aberration", "celestial", "elemental", "fey", "fiend", "undead"] as const;
export const EXTRAPLANAR = ["aberration", "celestial", "elemental", "fey", "fiend"] as const;

/** Damage from a spell: its source names a spell in the catalogue (spell damage, a smite spell's rider, a lingering spell). */
export function spellDamage(info: DamageInfo): boolean {
  if (!info.source || info.magical === false) return false;
  if (DATA) return DATA.spells.find(info.source) !== undefined;
  return info.by?.spells.some((n) => n.toLowerCase() === info.source?.toLowerCase()) ?? false;
}

/** Bludgeoning, piercing or slashing damage of a nonmagical attack a creature made (natural weapons included). */
export function nonmagicalWeapon(type: string, info: DamageInfo): boolean {
  if (!["bludgeoning", "piercing", "slashing"].includes(type) || info.magical) return false;
  const by = info.by;
  return Boolean(by && info.source && by.attacks.some((a) => a.kind === "attack" && a.name === info.source));
}

// ---------------------------------------------------------------- numbers

/** Charisma modifier, minimum 1 (most oath features say "minimum of +1"). */
export const cha1 = (h: Combatant): number => Math.max(1, mod(h, "cha"));
/** The paladin's spell save DC, which Channel Divinity uses (PHB p.85). */
export const dcPal = (h: Combatant): number => h.spellDc ?? dcOf(h, "cha");
/** An oath aura's range: `base` feet, 30 from 18th level (PHB p.85-88 and the other oaths). */
export const auraFeet = (h: Combatant, base = 10): number => (lvl(h) >= 18 ? 30 : base);
/** Last round of an effect of `rounds` rounds started now (see the file comment). */
export const until = (s: CombatState, rounds = 10): number => s.round + rounds - 1;

// ---------------------------------------------------------------- timed tags

/** Value of `key:<value>` on `c` (with an optional "@holder" suffix). */
export function tagged(c: Combatant, key: string, holder?: Combatant): string | undefined {
  const suffix = holder ? `@${holder.id}` : "";
  const t = c.effects.find((e) => e.startsWith(`${key}:`) && (holder ? e.endsWith(suffix) : true));
  return t?.slice(key.length + 1, t.length - suffix.length);
}
export function setTag(c: Combatant, key: string, value: string | number, holder?: Combatant): void {
  dropTag(c, key, holder);
  c.effects.push(`${key}:${value}${holder ? `@${holder.id}` : ""}`);
}
export function dropTag(c: Combatant, key: string, holder?: Combatant): void {
  c.effects = c.effects.filter((e) => !(e.startsWith(`${key}:`) && (holder ? e.endsWith(`@${holder.id}`) : true)));
}
/** A timed effect `key:<until>` on the holder has run out at the start of its turn. */
export const expired = (s: CombatState, c: Combatant, key: string, holder?: Combatant): boolean => {
  const v = tagged(c, key, holder);
  return v !== undefined && s.round > Number(v.split(":")[0]);
};

// ---------------------------------------------------------------- rows

export const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };
export const cd = (h: Combatant): number => left(h, "Channel Divinity");

/** A Channel Divinity option's row. */
export function cdRow(h: Combatant, why: Why, id: string, name: string, cost: FeatureCost, target: FeatureTarget, detail: string, ...checks: [boolean, string][]): FeatureRow {
  const econ: [boolean, string] = cost === "action" ? [h.turn.action, "no action left"] : cost === "bonus" ? [h.turn.bonus, "no bonus action left"] : [true, ""];
  return { id, name: `Channel Divinity: ${name}`, cost, target, detail: `${detail} (${cd(h)} Channel Divinity left)`, blocked: why(econ, [cd(h) > 0, "used; returns on a rest"], ...checks) };
}
/** A once-per-long-rest transformation's row (pool `pool`), optionally renewable with a 5th-level slot (Glory, Watchers). */
export function poolRow(h: Combatant, why: Why, id: string, name: string, pool: string, cost: FeatureCost, detail: string, slot5: boolean, ...checks: [boolean, string][]): FeatureRow {
  const econ: [boolean, string] = cost === "action" ? [h.turn.action, "no action left"] : [h.turn.bonus, "no bonus action left"];
  const slots = slot5 ? h.slots.slice(4).reduce((a, b) => a + b, 0) : 0;
  const note = left(h, pool) > 0 ? "ready" : slots > 0 ? "spends a 5th-level or higher slot" : "used";
  return { id, name, cost, target: "none", detail: `${detail} (${note})`, blocked: why(econ, [left(h, pool) > 0 || slots > 0, slot5 ? "used; returns on a long rest or with a 5th-level slot" : "used; returns on a long rest"], ...checks) };
}
/** Spends the pool, or the lowest 5th-level-or-higher slot when the pool is empty and `slot5`. */
export function spendPoolOrSlot(h: Combatant, pool: string, slot5: boolean): string {
  if (left(h, pool) > 0) { spend(h, pool); return ""; }
  need(slot5, `${pool} is used; it returns on a long rest`);
  const i = h.slots.findIndex((n, k) => k >= 4 && n > 0);
  need(i >= 0, `${pool} is used; it returns on a long rest or with a 5th-level slot`);
  h.slots[i] = (h.slots[i] as number) - 1;
  return ` (level ${i + 1} slot)`;
}
/** Pays the action economy of a row. */
export function pay(h: Combatant, cost: FeatureCost): void {
  if (cost === "action") { need(h.turn.action, "no action left"); h.turn.action = false; }
  else if (cost === "bonus") { need(h.turn.bonus, "no bonus action left"); h.turn.bonus = false; }
}
/** Spends one Channel Divinity and the action economy. */
export function payCd(h: Combatant, cost: FeatureCost): void {
  need(cd(h) > 0, `${h.name} has no Channel Divinity left`);
  pay(h, cost);
  spend(h, "Channel Divinity");
}

// ---------------------------------------------------------------- automatic reactions (players toggle them; companions decide)

/** A toggle row for a reaction the engine plays automatically. Default-off toggles are for features that spend a limited resource. */
export function toggleRow(h: Combatant, key: string, name: string, detail: string, defaultOn: boolean): FeatureRow {
  return { id: `sub-auto-${key}`, name, cost: "free", target: "none", toggle: true, on: isOn(h, key, defaultOn), detail };
}
export const isOn = (h: Combatant, key: string, defaultOn: boolean): boolean => (defaultOn ? !h.flags.includes(`sub-off:${key}`) : h.flags.includes(`sub-on:${key}`));
export function flipToggle(s: CombatState, h: Combatant, key: string, defaultOn: boolean, name: string): void {
  const f = defaultOn ? `sub-off:${key}` : `sub-on:${key}`;
  if (h.flags.includes(f)) h.flags = h.flags.filter((x) => x !== f); else h.flags.push(f);
  log(s, `${name} ${isOn(h, key, defaultOn) ? "on" : "off"}.`, "system");
}
/** Whether the holder uses an automatic option now: a player by its toggle, a companion by `ai`, never a monster. */
export const wants = (h: Combatant, key: string, defaultOn: boolean, ai: () => boolean): boolean =>
  h.kind === "pc" ? isOn(h, key, defaultOn) : h.kind === "companion" ? ai() : false;

// ---------------------------------------------------------------- senses

/** `listener` can hear `speaker`: conscious and not deafened (silence is not modelled). */
export const hears = (listener: Combatant): boolean => conscious(listener) && !hasCondition(listener, "deafened");
export const seesOrHears = (s: CombatState, listener: Combatant, speaker: Combatant): boolean => hears(listener) || (conscious(listener) && canSee(s, listener, speaker));
/** Foes of `h` within `ft` feet, on the battlefield and conscious. */
export const foesWithin = (s: CombatState, h: Combatant, ft: number): Combatant[] => s.combatants.filter((o) => o.side !== h.side && alive(o) && conscious(o) && distance(o.pos, h.pos) <= ft);
/** Allies of `h` (itself included) within `ft` feet, not dead. */
export const friendsWithin = (s: CombatState, h: Combatant, ft: number): Combatant[] => s.combatants.filter((o) => o.side === h.side && alive(o) && distance(o.pos, h.pos) <= ft);
/** `c` is in `h`'s aura of `ft` feet: within range and not behind total cover from it (XGtE p.38 Aura of Conquest). */
export const inAura = (s: CombatState, h: Combatant, c: Combatant, ft: number): boolean => distance(h.pos, c.pos) <= ft && (c.id === h.id || coverFor(s, h.pos, c) !== "total");

// ---------------------------------------------------------------- saves against Channel Divinity

/** A creature's save against a Channel Divinity option (magical, PHB p.85). `dis`: e.g. fiends and undead against Abjure Enemy. */
export function cdSave(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, ability: Ability, name: string, against: string[], o: { dis?: boolean } = {}): boolean {
  // Elder Champion (PHB p.87): enemies within 10 feet save with disadvantage against the paladin's Channel Divinity options.
  const elder = tagged(h, "elder") !== undefined && t.side !== h.side && distance(h.pos, t.pos) <= 10;
  return rollSave(ctx, s, t, ability, dcPal(h), { magic: true, label: `${t.name} ${ability.toUpperCase()} save vs ${name}`, against, ...(o.dis || elder ? { disadvantage: true } : {}) }).success;
}

// ---------------------------------------------------------------- turning (Turn the Unholy, Turn the Faithless, Abjure the Extraplanar)

/**
 * Each foe within 30 feet matching `pred` that perceives the paladin makes a Wisdom save or is turned for 1 minute or until it takes
 * damage (PHB p.59 Turn Undead, which these options copy): it spends its turns moving away, can't take reactions, and acts only to
 * Dash or Dodge. The engine's flee AI (ai.ts) and damage (combat.ts) read the "turned@" tag; the minute is tracked by "pturn".
 * Turn Resistance / Turn Defiance give advantage.
 */
export function turnFoes(ctx: Ctx, s: CombatState, h: Combatant, name: string, pred: (e: Combatant) => boolean, perceives: (e: Combatant) => boolean): void {
  const foes = foesWithin(s, h, 30).filter((e) => pred(e) && perceives(e));
  log(s, `${h.name} presents a holy symbol: ${name}${foes.length === 0 ? ", but none are near" : ""}.`, "spell");
  const impacts = [];
  for (const e of foes) {
    const resist = ctx.data.monsters.find(e.ref)?.traits.some((x) => /turn (resistance|defiance)/i.test(x.name)) ?? false;
    const elder = tagged(h, "elder") !== undefined && distance(h.pos, e.pos) <= 10;
    const ok = rollSave(ctx, s, e, "wis", dcPal(h), { magic: true, label: `${e.name} WIS save vs ${name}`, ...(resist && !elder ? { advantage: true } : !resist && elder ? { disadvantage: true } : {}) }).success;
    if (ok) { impacts.push({ pos: { ...e.pos }, outcome: "saved" as const }); continue; }
    turn(s, h, e);
    impacts.push({ pos: { ...e.pos }, outcome: "failed-save" as const });
  }
  fx(s, h, name, "aura", { impacts, damageType: "radiant" });
}
export function turn(s: CombatState, h: Combatant, e: Combatant): void {
  e.effects = e.effects.filter((x) => !x.startsWith("turned@"));
  e.effects.push(`turned@${h.id}`);
  setTag(e, "pturn", until(s), h);
  e.turn.reaction = false;
  log(s, `${e.name} is turned and flees from ${h.name}!`, "condition");
}
/** Start of a turned creature's turn: no reactions while turned; the minute runs out (the turn ends on damage in combat.ts). */
export function turnUpkeep(s: CombatState, h: Combatant, actor: Combatant): void {
  const v = tagged(actor, "pturn", h);
  if (v === undefined) return;
  if (!actor.effects.includes(`turned@${h.id}`)) { dropTag(actor, "pturn", h); return; }
  if (s.round > Number(v)) {
    actor.effects = actor.effects.filter((x) => x !== `turned@${h.id}`);
    dropTag(actor, "pturn", h);
    log(s, `${actor.name} is no longer turned.`, "condition");
    return;
  }
  actor.turn.reaction = false;
}

// ---------------------------------------------------------------- carried light (Sacred Weapon, Holy Nimbus)

/** Gives the holder a carried light of `kind` while an effect lasts, remembering the light it had. */
export function glow(h: Combatant, key: string, kind: LightKind): void {
  const had = h.light;
  const brighter = had?.lit && LIGHT_RADII[had.kind].brightFeet >= LIGHT_RADII[kind].brightFeet;
  setTag(h, `${key}-light`, had ? `${had.kind}:${had.lit ? 1 : 0}` : "none");
  if (brighter) return;
  h.light = { kind, lit: true };
  emitFx({ kind: "light", pos: { ...h.pos }, lightKind: kind, on: true });
}
export function unglow(h: Combatant, key: string): void {
  const prev = tagged(h, `${key}-light`);
  if (prev === undefined) return;
  dropTag(h, `${key}-light`);
  const [kind, lit] = prev.split(":");
  const now = h.light;
  if (prev === "none") delete h.light; else h.light = { kind: kind as LightKind, lit: lit === "1" };
  if (now?.lit && !h.light?.lit) emitFx({ kind: "light", pos: { ...h.pos }, lightKind: now.kind, on: false });
}

// ---------------------------------------------------------------- taking an ally's damage (Aura of the Guardian, Divine Allegiance)

/**
 * The holder uses its reaction to take, instead of `target`, the damage `target` is about to take (`amount`, after the target's own
 * resistances). The damage it takes can't be reduced: the holder's resistances are ignored (see `guardPierces`). Used when the hit
 * would drop the ally (or lands on an ally already at 0) and the holder stays up. Returns the damage left for `target` (0 or `amount`).
 */
export function interpose(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, amount: number, type: string, info: DamageInfo, feetMax: number, name: string, key: string): number {
  if (target.id === h.id || target.side !== h.side || info.source === name || amount <= 0) return amount;
  if (!reacts(h) || isIncapacitated(h) || distance(h.pos, target.pos) > feetMax) return amount;
  const saves = target.hp <= 0 || target.hp + target.temp <= amount;
  if (!wants(h, key, true, () => saves) || (h.kind === "pc" && !saves)) return amount;
  if (h.hp + h.temp <= amount) return amount;
  h.turn.reaction = false;
  log(s, `${h.name} takes the blow meant for ${target.name} (${name}).`, "info");
  fx(s, h, name, "defend", { target, outcome: "buffed" });
  const o: DamageOpts = { source: name, magical: info.magical ?? false, ...(info.crit ? { crit: true } : {}), ...(info.by ? { by: info.by } : {}) };
  applyDamage(ctx, s, h, amount, type, o);
  return 0;
}
