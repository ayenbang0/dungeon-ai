/**
 * Helpers shared by the Barbarian paths (subclass/barbarian/*.ts): raging checks, the choices a path makes when it gains a
 * feature (totem animal, storm environment, Divine Fury's damage type), toggles a player sets before raging, temporary hit
 * points, and melee weapon strikes (Frenzy, Retaliation, armor spikes).
 *
 * Tags and flags this module puts on combatants all start with "bb-" so they never collide with the engine's own ("rage:",
 * "reckless", "crit:"...).
 */
import type { Character } from "../../character.js";
import { type AttackOption, type Combatant, type CombatState, type Ctx, attackBlockedReason, isRaging, log, resolveAttack } from "../../combat.js";
import { averageDice } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import { feet } from "../kit.js";

export const need = (ok: boolean, msg: string): void => { if (!ok) throw new Error(msg); };

/** Raging right now (the engine's rage tags, see combat.ts isRaging). */
export const raging = (c: Combatant): boolean => !c.dead && isRaging(c);

/** Choices a path makes once, when it gains the feature (the first option is the default until one is recorded). */
export const CHOICES: Record<string, readonly string[]> = {
  // Totem Spirit and Totemic Attunement (PHB p.50): bear, eagle or wolf.
  "Totem Spirit": ["Bear", "Eagle", "Wolf"],
  "Totemic Attunement": ["Bear", "Eagle", "Wolf"],
  // Storm Aura (XGtE p.10): the environment, changeable on gaining a barbarian level. Sea is the default because Desert also
  // burns allies in the aura.
  "Storm Aura": ["Sea", "Desert", "Tundra"],
  // Divine Fury (XGtE p.11): radiant or necrotic, chosen on gaining the feature.
  "Divine Fury": ["Radiant", "Necrotic"],
};

/**
 * The option a character chose for a Barbarian choice feature: a feature entry "Totem Spirit (Wolf)" records it (hasFeature reads
 * "Name (choice)" entries as the feature itself). Without one, the default (first) option.
 */
export function barbarianChoice(ch: Character, feature: string): string {
  const opts = CHOICES[feature] ?? [];
  const pre = `${feature.toLowerCase()} (`;
  const rec = ch.features.find((f) => f.toLowerCase().startsWith(pre));
  const picked = rec ? rec.slice(pre.length).replace(/\)\s*$/, "").trim().toLowerCase() : "";
  return opts.find((o) => o.toLowerCase() === picked) ?? opts[0] ?? "";
}

/** Records the option a character chooses for a Barbarian choice feature ("Totem Spirit", "Wolf"). Throws for an unknown option. */
export function chooseBarbarianOption(ch: Character, feature: string, option: string): void {
  const opts = CHOICES[feature];
  if (!opts) throw new Error(`${feature} is not a Barbarian choice`);
  const o = opts.find((x) => x.toLowerCase() === option.trim().toLowerCase());
  if (!o) throw new Error(`${feature} has no option ${option} (${opts.join(", ")})`);
  const pre = `${feature.toLowerCase()} (`;
  ch.features = ch.features.filter((f) => !f.toLowerCase().startsWith(pre));
  ch.features.push(`${feature} (${o})`);
}

/** The value of the combatant's "bb-<key>:" tag (e.g. "bb-totem:" → "bear"). */
export const choiceOf = (c: Combatant, key: string): string | undefined => c.effects.find((e) => e.startsWith(`bb-${key}:`))?.slice(key.length + 4);

/** A player toggle: `defaultOn` toggles are on unless flagged off, the others are off unless flagged on. */
export const isOn = (c: Combatant, key: string, defaultOn: boolean): boolean => (defaultOn ? !c.flags.includes(`bb-off:${key}`) : c.flags.includes(`bb-on:${key}`));
export function setOn(c: Combatant, key: string, defaultOn: boolean, on: boolean): void {
  const f = defaultOn ? `bb-off:${key}` : `bb-on:${key}`;
  c.flags = c.flags.filter((x) => x !== f);
  if (on !== defaultOn) c.flags.push(f);
}
export function toggleRow(c: Combatant, id: string, name: string, key: string, defaultOn: boolean, detail: string, blocked?: string): FeatureRow {
  return { id, name, cost: "free", target: "none", toggle: true, on: isOn(c, key, defaultOn), detail, ...(blocked ? { blocked } : {}) };
}
/** Flips a toggle and logs it. */
export function flip(s: CombatState, c: Combatant, key: string, defaultOn: boolean, name: string): void {
  setOn(c, key, defaultOn, !isOn(c, key, defaultOn));
  log(s, `${name} ${isOn(c, key, defaultOn) ? "on" : "off"}.`, "system");
}

/** Pays a feature's action cost; throws when it is already spent. */
export function pay(c: Combatant, cost: "action" | "bonus" | "reaction"): void {
  if (cost === "action") { need(c.turn.action, "no action left"); c.turn.action = false; }
  else if (cost === "bonus") { need(c.turn.bonus, "no bonus action left"); c.turn.bonus = false; }
  else { need(c.turn.reaction, "no reaction left"); c.turn.reaction = false; }
}

/** Temporary hit points do not stack: the creature keeps the larger amount (PHB p.198). Returns true when it took the new ones. */
export function giveTemp(s: CombatState, c: Combatant, n: number, source: string): boolean {
  if (n <= c.temp) { log(s, `${c.name} keeps ${c.temp} temporary HP (${source} would give ${n}).`, "info"); return false; }
  c.temp = n;
  log(s, `${c.name} gains ${n} temporary HP (${source}).`, "heal");
  return true;
}

/** Melee weapon attack options `c` can use against `t` right now (the target within the option's reach). */
export function meleeOptions(s: CombatState, c: Combatant, t: Combatant): AttackOption[] {
  return c.attacks.filter((o) => o.kind === "attack" && o.weapon && o.melee && !o.offHand && feet(c, t) <= o.reach && attackBlockedReason(s, c, t, o) === null)
    .sort((a, b) => averageDice(b.damage[0]?.dice ?? "0") - averageDice(a.damage[0]?.dice ?? "0") || b.toHit - a.toHit);
}
/** One melee weapon attack with the best option against `t`. Returns whether it hit. Throws when `t` is out of reach. */
export function meleeStrike(ctx: Ctx, s: CombatState, c: Combatant, t: Combatant): boolean {
  const opt = meleeOptions(s, c, t)[0];
  need(opt !== undefined, `${c.name} cannot reach ${t.name} with a melee weapon`);
  return resolveAttack(ctx, s, c, t, opt as AttackOption).hit;
}

/** Attacks the combatant makes with one Attack action (Extra Attack is the engine's "Multiattack" plan). */
export function attacksPerAction(c: Combatant): number {
  const m = c.attacks.find((o) => o.kind === "multiattack" && o.name === "Multiattack");
  return m?.plan?.reduce((n, p) => n + p.count, 0) ?? 1;
}

/** A dice expression with a flat modifier: ("1d8", 3) → "1d8+3", ("1d8", -1) → "1d8-1". */
export const withMod = (dice: string, m: number): string => (m === 0 ? dice : `${dice}${m > 0 ? "+" : ""}${m}`);
