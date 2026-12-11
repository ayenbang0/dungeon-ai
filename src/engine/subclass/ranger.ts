/**
 * Ranger subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 *
 * Sources: Hunter PHB p.93; Gloom Stalker XGtE p.41-42; Horizon Walker XGtE p.42-43; Monster Slayer XGtE p.43-44; Fey Wanderer
 * TCE p.58-59; Swarmkeeper TCE p.59-61. Subclass spells (Gloom Stalker Magic, Horizon Walker Magic...) are granted centrally
 * (subclass/index.ts subclassSpells).
 *
 * Not played out here: the Beast Master's companion and everything built on it (a summoned creature), Fey Reinforcements (summon
 * fey), Misty Wanderer (the engine gives misty step no teleport), Ethereal Step (no Ethereal Plane), Writhing Tide (the engine flies a
 * creature only at a fly speed above its walking speed, so a 10-ft fly speed cannot be used), Detect Portal, Otherworldly Glamour.
 *
 * Hunter choices: each Hunter feature offers options. A choice is recorded with chooseHunterOption (the option's name kept among the
 * character's features); without one, a fixed default applies (hunterChoice).
 */
import type { Character } from "../character.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, alive, applyEnterEffects, attackAction, attackBlockedReason, canSee, conscious,
  currentActor, effectiveSpeed, enemiesOf, evaluateOutcome, hasCondition, lightField, log, pushAway, resolveAttack, rollSave, sightOf,
} from "../combat.js";
import type { GameData } from "../data.js";
import { roll } from "../dice.js";
import { type Pos, hasLineOfSight, lightAt, propsAt, samePos } from "../environment.js";
import type { FeatureRow } from "../features.js";
import { abilityMod, proficiencyBonus } from "../tables.js";
import type { Aim, SaveInfo, SubclassModule, TryUse, Usable, Why } from "./hooks.js";
import { hasSubFeature } from "./index.js";
import { dealDamage, dcOf, feet, fx, hasF, hostile, isTurnOf, left, lvl, mod, oncePerTurn, reacts, spend, usedThisTurn, weaponOptions, weaponTargets } from "./kit.js";

// ---------------------------------------------------------------- shared helpers

/** The current turn, for marks that last "this turn" ("round:turnIndex"). */
const turnKey = (s: CombatState): string => `${s.round}:${s.turnIndex}`;
const isUnarmed = (o: AttackOption): boolean => /^unarmed strike$/i.test(o.name);
/** A hit "with a weapon" (an unarmed strike is a weapon attack but not a weapon). */
const withWeapon = (o: AttackOption): boolean => Boolean(o.weapon) && !isUnarmed(o);
const isLarge = (c: Combatant): boolean => ["large", "huge", "gargantuan"].includes(c.size.toLowerCase());
const need = (ok: boolean, msg: string): void => { if (!ok) throw new Error(msg); };
const spellDc = (h: Combatant): number => h.spellDc ?? dcOf(h, "wis");
const cells = (a: Pos, b: Pos): number => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
/** Weapon attacks the Attack action makes (Extra Attack: the character's Multiattack plan). */
const attacksPerAction = (h: Combatant): number => h.attacks.find((o) => o.kind === "multiattack")?.plan?.reduce((n, p) => n + p.count, 0) ?? 1;
/** The weapon the character's Attack action uses first (its Multiattack plan), when it is a weapon option. */
const primaryWeapon = (h: Combatant): AttackOption | undefined => {
  const name = h.attacks.find((o) => o.kind === "multiattack")?.plan?.[0]?.option;
  return h.attacks.find((o) => o.kind === "attack" && o.weapon && !o.offHand && (name ? o.name === name : !isUnarmed(o)));
};
/** The option for one weapon attack on `t`: the primary weapon when it can reach, otherwise the best by to-hit. */
function weaponFor(s: CombatState, h: Combatant, t: Combatant): AttackOption | undefined {
  const opts = weaponOptions(s, h, t);
  const main = primaryWeapon(h);
  return opts.find((o) => o === main) ?? opts.filter((o) => !isUnarmed(o)).sort((a, b) => b.toHit - a.toHit)[0] ?? opts[0];
}
/** Free cells within `radius` feet of `h` that `h` can see: passable, no harmful terrain, nobody standing there. */
function freeCells(s: CombatState, h: Combatant, radius: number): Pos[] {
  const out: Pos[] = [];
  const r = Math.floor(radius / 5);
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const p = { x: h.pos.x + dx, y: h.pos.y + dy };
    if ((dx === 0 && dy === 0) || p.x < 0 || p.y < 0 || p.x >= s.env.width || p.y >= s.env.height) continue;
    const props = propsAt(s.env, p);
    if (!props.passable || props.onEnter || s.combatants.some((o) => alive(o) && samePos(o.pos, p))) continue;
    if (!hasLineOfSight(s.env, h.pos, p)) continue;
    out.push(p);
  }
  return out;
}
/** Runs `f` with `h` standing at `p` (pure checks only), then puts it back. */
function standingAt<T>(h: Combatant, p: Pos, f: () => T): T {
  const was = h.pos;
  h.pos = p;
  try { return f(); } finally { h.pos = was; }
}
/** The Attack action on `t`: Multiattack when the primary weapon reaches it, otherwise the best single weapon. */
function attackActionOn(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): boolean {
  const multi = h.attacks.find((o) => o.kind === "multiattack");
  const main = primaryWeapon(h);
  const name = multi && main && attackBlockedReason(s, h, t, main) === null ? multi.name : weaponFor(s, h, t)?.name;
  if (!name) return false;
  try { attackAction(ctx, s, h, t.id, name); return true; } catch (e) { if (e instanceof Error) return false; throw e; }
}
const lowestHp = (list: Combatant[]): Combatant | undefined => [...list].sort((a, b) => a.hp - b.hp || a.id.localeCompare(b.id))[0];
/** A save against being charmed or frightened (also the repeat save at the end of a turn to end the condition). */
const charmOrFright = (info: SaveInfo): boolean =>
  info.against.some((x) => x === "charmed" || x === "frightened") || /save to end (charmed|frightened)$/i.test(info.label);

// ---------------------------------------------------------------- Hunter choices (PHB p.93)

/** Each Hunter feature and the options it offers, in book order. */
export const HUNTER_CHOICES: Readonly<Record<string, readonly string[]>> = {
  "Hunter's Prey": ["Colossus Slayer", "Giant Killer", "Horde Breaker"],
  "Defensive Tactics": ["Escape the Horde", "Multiattack Defense", "Steel Will"],
  "Multiattack": ["Volley", "Whirlwind Attack"],
  "Superior Hunter's Defense": ["Evasion", "Stand Against the Tide", "Uncanny Dodge"],
};
/** Option used when none was chosen (Multiattack: Volley with a ranged weapon in hand, Whirlwind Attack otherwise). */
const HUNTER_DEFAULT: Readonly<Record<string, string>> = {
  "Hunter's Prey": "Colossus Slayer", "Defensive Tactics": "Multiattack Defense", "Superior Hunter's Defense": "Uncanny Dodge",
};
const slug = (n: string): string => n.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const isHunter = (data: GameData, ch: Character): boolean => ch.className.toLowerCase() === "ranger" && data.subclasses.find(ch.subclassName ?? "")?.name === "Hunter";

/** The option a Hunter uses for `feature` (recorded choice or default), or undefined when it lacks the feature. */
export function hunterChoice(data: GameData, ch: Character, feature: string): string | undefined {
  const opts = HUNTER_CHOICES[feature];
  if (!opts || !isHunter(data, ch) || !hasSubFeature(data, ch, feature)) return undefined;
  const picked = opts.find((o) => ch.features.includes(o));
  if (picked) return picked;
  if (feature === "Multiattack") {
    const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
    return main?.weapon && !main.weapon.melee ? "Volley" : "Whirlwind Attack";
  }
  return HUNTER_DEFAULT[feature];
}

/** Records a Hunter option (replacing the earlier choice for the same feature). Throws when the character cannot take it. */
export function chooseHunterOption(data: GameData, ch: Character, option: string): void {
  const feature = Object.keys(HUNTER_CHOICES).find((f) => (HUNTER_CHOICES[f] as readonly string[]).some((o) => o.toLowerCase() === option.toLowerCase()));
  if (!feature) throw new Error(`${option} is not a Hunter option`);
  if (!hunterChoice(data, ch, feature)) throw new Error(`${ch.name} has no ${feature} feature`);
  const opts = HUNTER_CHOICES[feature] as readonly string[];
  const name = opts.find((o) => o.toLowerCase() === option.toLowerCase()) as string;
  ch.features = [...ch.features.filter((f) => !opts.includes(f)), name];
}

const hunts = (h: Combatant, option: string): boolean => h.effects.includes(`hunter:${slug(option)}`);

/** Volley's weapon: the best ranged weapon (one that fires ammunition, not a thrown melee weapon). */
const volleyWeapon = (h: Combatant): AttackOption | undefined =>
  h.attacks.filter((o) => o.kind === "attack" && o.weapon && !o.melee && o.ranged && !o.offHand).sort((a, b) => b.toHit - a.toHit)[0];
/** Whirlwind Attack's weapon: the primary melee weapon, else the best melee weapon, an unarmed strike last. */
const whirlWeapon = (h: Combatant): AttackOption | undefined => {
  const melee = h.attacks.filter((o) => o.kind === "attack" && o.weapon && o.melee && !o.offHand);
  const main = primaryWeapon(h);
  return melee.find((o) => o === main) ?? melee.filter((o) => !isUnarmed(o)).sort((a, b) => b.toHit - a.toHit)[0] ?? melee[0];
};
const whirlTargets = (s: CombatState, h: Combatant, o: AttackOption): Combatant[] =>
  enemiesOf(s, h).filter((e) => conscious(e) && feet(h, e) <= 5 && attackBlockedReason(s, h, e, o) === null);
const volleyTargets = (s: CombatState, h: Combatant, o: AttackOption, p: Pos): Combatant[] =>
  enemiesOf(s, h).filter((e) => conscious(e) && cells(e.pos, p) * 5 <= 10 && attackBlockedReason(s, h, e, o) === null)
    .sort((a, b) => feet(h, a) - feet(h, b) || a.id.localeCompare(b.id));
const volleyPointOk = (s: CombatState, h: Combatant, o: AttackOption, p: Pos): boolean => cells(p, h.pos) * 5 <= o.rangeLong && hasLineOfSight(s.env, h.pos, p);

/** Giant Killer (PHB p.93): a Large or larger creature within 5 ft that hits or misses the hunter gets a reaction attack back. */
function giantKiller(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant): void {
  if (target.id !== h.id || !hunts(h, "Giant Killer") || !hostile(attacker, h) || !isLarge(attacker) || !conscious(attacker) || s.over) return;
  if (!reacts(h) || feet(h, attacker) > 5 || !canSee(s, h, attacker)) return;
  const o = weaponFor(s, h, attacker);
  if (!o) return;
  h.turn.reaction = false;
  log(s, `${h.name} strikes back at ${attacker.name} (Giant Killer).`, "info");
  resolveAttack(ctx, s, h, attacker, o);
}

/** Horde Breaker (PHB p.93): once on each of its turns, after a weapon attack, the same weapon at another creature within 5 ft of the target. */
function hordeBreaker(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): void {
  if (attacker.id !== h.id || !hunts(h, "Horde Breaker") || !withWeapon(opt) || opt.kind !== "attack" || !isTurnOf(s, h) || s.over) return;
  if (usedThisTurn(s, h, "horde-breaker") || !conscious(h)) return;
  const other = lowestHp(enemiesOf(s, h).filter((e) => e.id !== target.id && conscious(e) && cells(e.pos, target.pos) <= 1 && attackBlockedReason(s, h, e, opt) === null));
  if (!other) return;
  oncePerTurn(s, h, "horde-breaker");
  log(s, `${h.name} turns on ${other.name} (Horde Breaker).`, "info");
  resolveAttack(ctx, s, h, other, opt);
}

/** Stand Against the Tide (PHB p.93): a hostile creature that misses with a melee attack repeats it against another creature. */
function standAgainstTheTide(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): void {
  if (target.id !== h.id || !hunts(h, "Stand Against the Tide") || !hostile(attacker, h) || opt.kind !== "attack" || !opt.melee || s.over) return;
  if (feet(attacker, h) > opt.reach || !reacts(h) || !conscious(attacker)) return;
  // The hunter picks the new target: one of the attacker's own allies within its reach (never a creature of the hunter's side).
  const other = s.combatants.filter((o) => alive(o) && o.hp > 0 && o.id !== attacker.id && o.id !== h.id && o.side === attacker.side && feet(attacker, o) <= opt.reach
    && attackBlockedReason(s, attacker, o, opt) === null).sort((a, b) => a.ac - b.ac || a.hp - b.hp || a.id.localeCompare(b.id))[0];
  if (!other) return;
  h.turn.reaction = false;
  log(s, `${h.name} turns ${attacker.name}'s blow onto ${other.name} (Stand Against the Tide).`, "info");
  resolveAttack(ctx, s, attacker, other, opt);
}

function hunterRows(s: CombatState, h: Combatant, why: Why): FeatureRow[] {
  const rows: FeatureRow[] = [];
  if (hunts(h, "Volley")) {
    const o = volleyWeapon(h);
    rows.push({ id: "sub-volley", name: "Volley", cost: "action", target: "point", detail: `${o?.name ?? "ranged weapon"} attack against every foe within 10 ft of a point in range`, blocked: why([h.turn.action, "no action left"], [o !== undefined, "needs a ranged weapon"]) });
  }
  if (hunts(h, "Whirlwind Attack")) {
    const o = whirlWeapon(h);
    rows.push({ id: "sub-whirlwind", name: "Whirlwind Attack", cost: "action", target: "none", detail: `${o?.name ?? "melee"} attack against every foe within 5 ft`, blocked: why([h.turn.action, "no action left"], [o !== undefined, "needs a melee weapon"], [o !== undefined && whirlTargets(s, h, o).length > 0, "no foe within 5 ft"]) });
  }
  return rows;
}

function hunterUse(ctx: Ctx, s: CombatState, h: Combatant, id: string, aim: Aim): void {
  if (id === "sub-volley") {
    // Volley (PHB p.93): a ranged attack against any number of creatures within 10 ft of a point you can see within the weapon's range,
    // a separate attack roll for each. Not the Attack action, so Extra Attack does not add to it.
    need(h.turn.action, "no action left");
    const o = volleyWeapon(h);
    need(o !== undefined, "Volley needs a ranged weapon");
    need(aim.point !== undefined, "Volley needs a point");
    const w = o as AttackOption, p = aim.point as Pos;
    need(volleyPointOk(s, h, w, p), "that point is out of range or out of sight");
    const ts = volleyTargets(s, h, w, p);
    need(ts.length > 0, "no foe you can shoot within 10 ft of that point");
    h.turn.action = false;
    log(s, `${h.name} looses a volley (${ts.length} target${ts.length > 1 ? "s" : ""}).`, "info");
    fx(s, h, "Volley", "strike", { target: ts[0] as Combatant });
    for (const t of ts) { if (s.over || !conscious(h)) break; if (conscious(t) && attackBlockedReason(s, h, t, w) === null) resolveAttack(ctx, s, h, t, w); }
    evaluateOutcome(s);
    return;
  }
  if (id === "sub-whirlwind") {
    // Whirlwind Attack (PHB p.93): a melee attack against any number of creatures within 5 ft, a separate attack roll for each.
    need(h.turn.action, "no action left");
    const o = whirlWeapon(h);
    need(o !== undefined, "Whirlwind Attack needs a melee weapon");
    const w = o as AttackOption;
    const ts = whirlTargets(s, h, w);
    need(ts.length > 0, "no foe within 5 ft");
    h.turn.action = false;
    log(s, `${h.name} spins into a whirlwind attack (${ts.length} target${ts.length > 1 ? "s" : ""}).`, "info");
    fx(s, h, "Whirlwind Attack", "strike");
    for (const t of ts) { if (s.over || !conscious(h)) break; if (conscious(t) && attackBlockedReason(s, h, t, w) === null) resolveAttack(ctx, s, h, t, w); }
    evaluateOutcome(s);
    return;
  }
  throw new Error(`unknown feature ${id}`);
}

/** Companion: Volley or Whirlwind Attack when it reaches more foes than the Attack action has attacks. */
function hunterAi(s: CombatState, h: Combatant, usable: Usable, tryUse: TryUse): boolean {
  const enough = Math.max(2, attacksPerAction(h) + 1);
  const ww = whirlWeapon(h);
  if (ww && usable("sub-whirlwind") && whirlTargets(s, h, ww).length >= enough && tryUse("sub-whirlwind")) return true;
  const vw = volleyWeapon(h);
  if (vw && usable("sub-volley")) {
    const best = enemiesOf(s, h).filter((e) => conscious(e) && volleyPointOk(s, h, vw, e.pos)).map((e) => ({ p: e.pos, n: volleyTargets(s, h, vw, e.pos).length }))
      .sort((a, b) => b.n - a.n)[0];
    if (best && best.n >= enough && tryUse("sub-volley", { point: { ...best.p } })) return true;
  }
  return false;
}

// ---------------------------------------------------------------- Horizon Walker: Distant Strike (XGtE p.43)

const dsLeft = (h: Combatant): number | undefined => { const f = h.flags.find((x) => x.startsWith("turn:ds-left:")); return f === undefined ? undefined : Number(f.slice("turn:ds-left:".length)); };
const dsAttacked = (h: Combatant): string[] => h.flags.filter((x) => x.startsWith("turn:ds-hit:")).map((x) => x.slice("turn:ds-hit:".length));
/** The extra attack against a third creature is open: the action's attacks went to at least two different creatures. */
const dsThird = (h: Combatant): boolean => dsLeft(h) === 0 && new Set(dsAttacked(h)).size >= 2 && !h.flags.includes("turn:ds-third");
/** The nearest free cell within 10 ft from which `h` can attack `t` with a weapon (undefined when none). */
function dsCellFor(s: CombatState, h: Combatant, t: Combatant): Pos | undefined {
  return freeCells(s, h, 10).filter((p) => standingAt(h, p, () => weaponOptions(s, h, t).length > 0))
    .sort((a, b) => cells(a, h.pos) - cells(b, h.pos) || a.y - b.y || a.x - b.x)[0];
}
function dsTargets(s: CombatState, h: Combatant): Combatant[] {
  const done = dsLeft(h) === 0 ? new Set(dsAttacked(h)) : new Set<string>();
  return enemiesOf(s, h).filter((e) => conscious(e) && !done.has(e.id) && (weaponOptions(s, h, e).length > 0 || dsCellFor(s, h, e) !== undefined));
}

function distantStrikeRow(s: CombatState, h: Combatant, why: Why): FeatureRow {
  const going = dsLeft(h) !== undefined;
  const n = dsLeft(h) ?? attacksPerAction(h);
  const ok = going ? n > 0 || dsThird(h) : h.turn.action;
  return {
    id: "sub-distant-strike", name: going ? "Distant Strike: next attack" : "Distant Strike (Attack action)", cost: going ? "free" : "action", target: "foe",
    detail: going ? (n > 0 ? `${n} attack${n > 1 ? "s" : ""} left; teleport up to 10 ft first` : "one more attack against a third creature")
      : `attack ${n} time${n > 1 ? "s" : ""}, teleporting up to 10 ft before each; two different foes earn an attack on a third`,
    blocked: why([ok, going ? "no attacks left in this action" : "no action left"], [dsTargets(s, h).length > 0, "no foe in reach, even after a 10-ft teleport"]),
  };
}

/**
 * Distant Strike (XGtE p.43): the Attack action made one attack at a time; before each, teleport up to 10 ft to an unoccupied space
 * you can see (the chosen point, or the nearest cell that brings the target into reach). Attacking at least two different creatures
 * with the action earns one more attack against a third creature.
 */
function distantStrikeUse(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant | undefined, aim: Aim): void {
  need(t !== undefined && conscious(t as Combatant) && hostile(t as Combatant, h), "Distant Strike needs a foe");
  const target = t as Combatant;
  const going = dsLeft(h) !== undefined;
  const n = dsLeft(h) ?? attacksPerAction(h);
  const third = going && n === 0;
  if (!going) need(h.turn.action, "no action left");
  else need(n > 0 || dsThird(h), "no attacks left in this action");
  if (third) need(!dsAttacked(h).includes(target.id), "the extra attack must be against a third creature");
  let dest: Pos | undefined;
  if (aim.point && !samePos(aim.point, h.pos)) {
    const p = aim.point;
    need(freeCells(s, h, 10).some((c) => samePos(c, p)), "you can only teleport to a free space you can see within 10 ft");
    need(standingAt(h, p, () => weaponOptions(s, h, target).length > 0), `${target.name} is out of reach from there`);
    dest = { ...p };
  } else if (weaponOptions(s, h, target).length === 0) {
    dest = dsCellFor(s, h, target);
    need(dest !== undefined, `${target.name} is out of reach, even after a 10-ft teleport`);
  }
  // ---- commit
  if (!going) {
    h.turn.action = false;
    if (!h.flags.includes("turn:attacked")) h.flags.push("turn:attacked");
  }
  h.flags = h.flags.filter((x) => !x.startsWith("turn:ds-left:"));
  h.flags.push(`turn:ds-left:${third ? 0 : n - 1}`, `turn:ds-hit:${target.id}`);
  if (third) h.flags.push("turn:ds-third");
  if (dest) {
    h.pos = dest;
    log(s, `${h.name} teleports ${feet(h, target) <= 5 ? "beside" : "toward"} ${target.name} (Distant Strike).`, "move");
    fx(s, h, "Distant Strike", "move");
    applyEnterEffects(ctx, s, h);
    if (!conscious(h)) return;
  }
  const o = weaponFor(s, h, target) as AttackOption;
  if (o.melee && feet(h, target) <= o.reach && !h.flags.includes("turn:melee-attacked")) h.flags.push("turn:melee-attacked");
  resolveAttack(ctx, s, h, target, o);
  evaluateOutcome(s);
}

/** Companion: Distant Strike when two different foes can be attacked this turn (three attacks instead of two), or after a mark. */
function distantStrikeAi(s: CombatState, h: Combatant, usable: Usable, tryUse: TryUse, first?: Combatant): boolean {
  if (!usable("sub-distant-strike")) return false;
  if (!first && dsTargets(s, h).length < 2) return false;
  let started = false;
  for (let guard = 0; guard < 8 && !s.over && conscious(h) && usable("sub-distant-strike"); guard++) {
    const ts = dsTargets(s, h);
    const done = new Set(dsAttacked(h));
    const t = guard === 0 && first && ts.some((x) => x.id === first.id) ? first : (ts.find((x) => !done.has(x.id)) ?? lowestHp(ts));
    if (!t || !tryUse("sub-distant-strike", { targetId: t.id })) break;
    started = true;
  }
  return started;
}

/** Spectral Defense: the reaction is spent; the attack's damage is resisted until the attack has resolved (resists / whenHit). */
function spectralDefense(s: CombatState, h: Combatant, attacker: Combatant): void {
  h.turn.reaction = false;
  h.flags.push(`sd:${attacker.id}@${turnKey(s)}`);
  log(s, `${h.name} shifts partly out of the world (Spectral Defense: resistance to this attack).`, "info");
}
const planarTargets = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => e.hp > 0 && feet(h, e) <= 30 && canSee(s, h, e));

// ---------------------------------------------------------------- Monster Slayer helpers (XGtE p.43-44)

const preyOf = (s: CombatState, h: Combatant): Combatant | undefined => s.combatants.find((c) => alive(c) && c.effects.includes(`prey@${h.id}`));
/** The save is forced by the Slayer's Prey target: it is rolled on that creature's turn. */
const forcedByPrey = (s: CombatState, h: Combatant): Combatant | undefined => { const p = preyOf(s, h); return p && currentActor(s).id === p.id ? p : undefined; };
const slayerTargets = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => feet(h, e) <= 60 && canSee(s, h, e));

// ---------------------------------------------------------------- Gloom Stalker: Umbral Sight (XGtE p.42)

/** `viewer` sees the Gloom Stalker only through darkvision while it stands in darkness: to that viewer it is invisible. */
function umbralHidden(s: CombatState, h: Combatant, viewer: Combatant): boolean {
  if (!hasF(h, "Umbral Sight") || !hostile(viewer, h) || lightAt(lightField(s), h.pos) !== "dark") return false;
  const r = sightOf(s, viewer, h);
  return r.sight !== "unseen" && r.reason === "darkness (darkvision)";
}

// ---------------------------------------------------------------- Swarmkeeper helpers (TCE p.60-61)

/** Swarming Dispersal's destination: a free cell within 30 ft the swarmkeeper can see, as far as possible from its foes. */
function dispersalCell(s: CombatState, h: Combatant): Pos | undefined {
  const foes = enemiesOf(s, h).filter((e) => conscious(e));
  const far = (p: Pos): number => Math.min(99, ...foes.map((e) => cells(e.pos, p)));
  return freeCells(s, h, 30).sort((a, b) => far(b) - far(a) || cells(a, h.pos) - cells(b, h.pos) || a.y - b.y || a.x - b.x)[0];
}
const resistsAlready = (h: Combatant, type: string, magical: boolean): boolean => h.resist.some((e) => e.includes(type) && !(e.includes("nonmagical") && magical));

// ---------------------------------------------------------------- the subclasses

export const ranger: SubclassModule = {
  // ================================================================ Hunter (PHB p.93)
  Hunter: {
    tags(data, ch) {
      const out: string[] = [];
      for (const f of Object.keys(HUNTER_CHOICES)) {
        const pick = hunterChoice(data, ch, f);
        if (!pick) continue;
        out.push(`hunter:${slug(pick)}`);
        // Evasion and Uncanny Dodge are the engine's own (saveDamage, resolveAttack); a recorded choice already carries the tag.
        if (pick === "Evasion" && !ch.features.includes("Evasion")) out.push("evasion");
        if (pick === "Uncanny Dodge" && !ch.features.includes("Uncanny Dodge")) out.push("uncanny-dodge");
      }
      return out;
    },
    attackMods(_s, h, attacker, target) {
      // Escape the Horde: opportunity attacks against you are made with disadvantage.
      if (target.id === h.id && hunts(h, "Escape the Horde") && attacker.flags.includes("opportunity")) return { dis: ["Escape the Horde"] };
      return undefined;
    },
    toHit(_ctx, s, h, attacker, target) {
      // Multiattack Defense: +4 AC against that creature's later attacks this turn once it has hit you.
      return target.id === h.id && hunts(h, "Multiattack Defense") && h.flags.includes(`mad:${attacker.id}@${turnKey(s)}`) ? -4 : 0;
    },
    beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
      if (target.id === h.id && hunts(h, "Multiattack Defense") && h.flags.includes(`mad:${attacker.id}@${turnKey(s)}`)) m.reasons.push("~Multiattack Defense +4 AC");
      // Colossus Slayer looks at the target's hit points before this attack's damage.
      if (attacker.id === h.id) {
        h.flags = h.flags.filter((f) => !f.startsWith("cs-wounded:"));
        if (target.hp < target.maxHp) h.flags.push(`cs-wounded:${target.id}`);
      }
    },
    onHit(ctx, s, h, attacker, target, opt, info) {
      // Colossus Slayer: once per turn, a weapon hit on a creature below its hit point maximum deals 1d8 more (the weapon's type).
      if (attacker.id !== h.id || !hunts(h, "Colossus Slayer") || !opt.weapon || !h.flags.includes(`cs-wounded:${target.id}`)) return 0;
      if (!oncePerTurn(s, h, "colossus-slayer")) return 0;
      return dealDamage(ctx, s, h, target, "1d8", opt.damage[0]?.type ?? "piercing", "Colossus Slayer", { crit: info.crit, halve: info.halve, magical: opt.magical });
    },
    whenHit(ctx, s, h, attacker, target, opt) {
      if (target.id === h.id && hunts(h, "Multiattack Defense") && hostile(attacker, h)) {
        const mark = `mad:${attacker.id}@${turnKey(s)}`;
        h.flags = h.flags.filter((f) => !f.startsWith("mad:") || f.endsWith(`@${turnKey(s)}`));
        if (!h.flags.includes(mark)) { h.flags.push(mark); log(s, `${h.name} reads ${attacker.name}'s attacks (Multiattack Defense: +4 AC against it this turn).`, "info"); }
      }
      giantKiller(ctx, s, h, attacker, target);
      hordeBreaker(ctx, s, h, attacker, target, opt);
    },
    onMiss(ctx, s, h, attacker, target, opt) {
      giantKiller(ctx, s, h, attacker, target);
      hordeBreaker(ctx, s, h, attacker, target, opt);
      standAgainstTheTide(ctx, s, h, attacker, target, opt);
    },
    saveAdvantage(_s, h, c, _ability, info) {
      // Steel Will: advantage on saving throws against being frightened.
      return c.id === h.id && hunts(h, "Steel Will") && (info.against.includes("frightened") || /save to end frightened$/i.test(info.label));
    },
    rows(_ctx, s, h, why) { return hunterRows(s, h, why); },
    use(ctx, s, h, id, _target, aim) { hunterUse(ctx, s, h, id, aim); },
    aiBefore(_ctx, s, h, usable, tryUse) { return hunterAi(s, h, usable, tryUse); },
  },

  // ================================================================ Gloom Stalker (XGtE p.41-42)
  "Gloom Stalker": {
    build(_data, ch, c) {
      // Umbral Sight: darkvision 60 ft, or 30 ft more when the character already has it.
      if (hasF(c, "Umbral Sight")) c.senses = { ...c.senses, darkvision: c.senses.darkvision > 0 ? c.senses.darkvision + 30 : 60 };
      // Iron Mind: proficiency in Wisdom saves (rangers lack it); with it already, Charisma saves (a fixed pick of the two offered).
      if (hasF(c, "Iron Mind")) {
        const ab = !ch.saveProficiencies.includes("wis") ? "wis" : !ch.saveProficiencies.includes("cha") ? "cha" : !ch.saveProficiencies.includes("int") ? "int" : undefined;
        if (ab) c.saves[ab] += c.proficiency;
      }
    },
    initiative(_ctx, _s, h) {
      // Dread Ambusher: Wisdom modifier added to initiative ("you can give yourself a bonus", so never a penalty).
      return hasF(h, "Dread Ambusher") ? Math.max(0, mod(h, "wis")) : 0;
    },
    turnStart(_ctx, s, h) {
      // Dread Ambusher: on the first turn of each combat, walking speed +10 ft until the end of the turn and one extra weapon attack
      // with the Attack action.
      if (!hasF(h, "Dread Ambusher") || h.flags.includes("dread-ambusher-done")) return;
      h.flags.push("dread-ambusher-done", "turn:dread");
      const before = effectiveSpeed(h);
      h.speed += 10;
      h.flags.push("dread-speed");
      h.turn.movement += Math.max(0, effectiveSpeed(h) - before);
      log(s, `${h.name} strikes from ambush (Dread Ambusher: +10 ft speed this turn).`, "info");
    },
    turnEnd(_ctx, _s, h) {
      if (h.flags.includes("dread-speed")) { h.speed -= 10; h.flags = h.flags.filter((f) => f !== "dread-speed"); }
    },
    rows(_ctx, s, h, why) {
      if (!h.flags.includes("turn:dread")) return [];
      return [{
        id: "sub-dread-attack", name: "Dread Ambusher attack", cost: "free", target: "foe", detail: "one more weapon attack; +1d8 damage on a hit",
        blocked: why([h.flags.includes("turn:attacked"), "take the Attack action first"], [!h.flags.includes("turn:dread-used"), "already made this turn"], [weaponTargets(s, h).length > 0, "no foe in reach"]),
      }];
    },
    targets(s, h, id) { return id === "sub-dread-attack" ? weaponTargets(s, h) : []; },
    use(ctx, s, h, id, target) {
      need(id === "sub-dread-attack", `unknown feature ${id}`);
      need(h.flags.includes("turn:dread") && h.flags.includes("turn:attacked") && !h.flags.includes("turn:dread-used"), "Dread Ambusher's attack comes with the Attack action on your first turn");
      const o = target ? weaponFor(s, h, target) : undefined;
      need(target !== undefined && o !== undefined, "no foe in reach");
      h.flags.push("turn:dread-used", "dread-strike");
      try { resolveAttack(ctx, s, h, target as Combatant, o as AttackOption); } finally { h.flags = h.flags.filter((f) => f !== "dread-strike"); }
      evaluateOutcome(s);
    },
    attackMods(s, h, attacker, target) {
      // Umbral Sight: in darkness, invisible to a creature that sees it only through darkvision.
      if (target.id === h.id && umbralHidden(s, h, attacker)) return { dis: ["Umbral Sight: unseen in darkness"] };
      if (attacker.id === h.id && umbralHidden(s, h, target)) return { adv: ["Umbral Sight: unseen by target"] };
      return undefined;
    },
    beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
      // Shadowy Dodge (XGtE p.42): an attack roll against you without advantage gets disadvantage, for your reaction.
      if (target.id !== h.id || !hasF(h, "Shadowy Dodge") || !hostile(attacker, h) || m.advantage || m.disadvantage || !reacts(h)) return;
      h.turn.reaction = false;
      m.disadvantage = true;
      m.reasons.push("-Shadowy Dodge");
      log(s, `${h.name} melts into the shadows (Shadowy Dodge).`, "info");
    },
    onHit(ctx, s, h, attacker, target, opt, info) {
      // Dread Ambusher: the extra attack deals 1d8 more of the weapon's damage type on a hit.
      if (attacker.id !== h.id || !h.flags.includes("dread-strike")) return 0;
      h.flags = h.flags.filter((f) => f !== "dread-strike");
      return dealDamage(ctx, s, h, target, "1d8", opt.damage[0]?.type ?? "piercing", "Dread Ambusher", { crit: info.crit, halve: info.halve, magical: opt.magical });
    },
    onMiss(ctx, s, h, attacker, target, opt) {
      // Stalker's Flurry (XGtE p.42): once on each of your turns, a missed weapon attack is followed by another weapon attack.
      if (attacker.id !== h.id || !hasF(h, "Stalker's Flurry") || !opt.weapon || !isTurnOf(s, h) || s.over || !conscious(h) || usedThisTurn(s, h, "stalkers-flurry")) return;
      let t: Combatant | undefined = target, o: AttackOption | undefined = opt;
      if (!conscious(target) || attackBlockedReason(s, h, target, opt) !== null) {
        t = enemiesOf(s, h).filter((e) => conscious(e) && weaponOptions(s, h, e).length > 0).sort((a, b) => feet(h, a) - feet(h, b) || a.id.localeCompare(b.id))[0];
        o = t ? weaponFor(s, h, t) : undefined;
      }
      if (!t || !o) return;
      oncePerTurn(s, h, "stalkers-flurry");
      log(s, `${h.name} follows through (Stalker's Flurry).`, "info");
      resolveAttack(ctx, s, h, t, o);
    },
    aiAfter(_ctx, s, h, usable, tryUse) {
      if (!usable("sub-dread-attack")) return;
      const t = lowestHp(weaponTargets(s, h).filter((e) => conscious(e)));
      if (t) tryUse("sub-dread-attack", { targetId: t.id });
    },
  },

  // ================================================================ Horizon Walker (XGtE p.42-43)
  "Horizon Walker": {
    rows(_ctx, s, h, why) {
      const rows: FeatureRow[] = [];
      if (hasF(h, "Planar Warrior")) {
        const marked = h.flags.some((f) => f.startsWith("pw:") && f.endsWith(`@${turnKey(s)}`));
        rows.push({
          id: "sub-planar-warrior", name: "Planar Warrior", cost: "bonus", target: "foe",
          detail: `your next weapon hit on it this turn deals force damage, +${lvl(h) >= 11 ? "2d8" : "1d8"} force`,
          blocked: why([h.turn.bonus, "no bonus action left"], [!marked, "already marked a creature this turn"], [planarTargets(s, h).length > 0, "no foe you can see within 30 ft"]),
        });
      }
      if (hasF(h, "Distant Strike")) rows.push(distantStrikeRow(s, h, why));
      return rows;
    },
    targets(s, h, id) {
      if (id === "sub-planar-warrior") return planarTargets(s, h);
      if (id === "sub-distant-strike") return dsTargets(s, h);
      return [];
    },
    use(ctx, s, h, id, target, aim) {
      if (id === "sub-distant-strike") { distantStrikeUse(ctx, s, h, target, aim); return; }
      need(id === "sub-planar-warrior", `unknown feature ${id}`);
      // Planar Warrior (XGtE p.43): a bonus action on one creature you can see within 30 ft.
      need(h.turn.bonus, "no bonus action left");
      const t = target as Combatant;
      need(t !== undefined && alive(t) && feet(h, t) <= 30 && canSee(s, h, t), "Planar Warrior needs a creature you can see within 30 ft");
      h.turn.bonus = false;
      h.flags = h.flags.filter((f) => !f.startsWith("pw:") && !f.startsWith("pw-hit:"));
      h.flags.push(`pw:${t.id}@${turnKey(s)}`);
      log(s, `${h.name} channels planar energy at ${t.name} (Planar Warrior).`, "info");
      fx(s, h, "Planar Warrior", "buff", { target: t, outcome: "buffed" });
    },
    attackDamageType(s, h, attacker, target, opt) {
      // Planar Warrior: the next weapon hit on the marked creature this turn deals all its damage as force.
      const mark = `pw:${target.id}@${turnKey(s)}`;
      if (attacker.id !== h.id || !opt.weapon || !h.flags.includes(mark)) return undefined;
      h.flags = h.flags.filter((f) => f !== mark);
      h.flags.push(`pw-hit:${target.id}@${turnKey(s)}`);
      return "force";
    },
    onHit(ctx, s, h, attacker, target, _opt, info) {
      const mark = `pw-hit:${target.id}@${turnKey(s)}`;
      if (attacker.id !== h.id || !h.flags.includes(mark)) return 0;
      h.flags = h.flags.filter((f) => f !== mark);
      // The extra damage rises to 2d8 at 11th level (XGtE p.43).
      return dealDamage(ctx, s, h, target, lvl(h) >= 11 ? "2d8" : "1d8", "force", "Planar Warrior", { crit: info.crit, halve: info.halve });
    },
    defend(_ctx, s, h, attacker, target, opt) {
      // Spectral Defense (XGtE p.43): resistance to all of a hitting attack's damage, for the reaction (weapon and natural attacks).
      if (target.id !== h.id || !hasF(h, "Spectral Defense") || !hostile(attacker, h) || !reacts(h) || opt.kind !== "attack") return undefined;
      spectralDefense(s, h, attacker);
      return undefined;
    },
    afterRoll(ctx, s, h, attacker, target, opt, r) {
      // Spectral Defense against a spell attack that hits (castAttackRoll calls no defend hook).
      if (target.id !== h.id || !r.hit || !hasF(h, "Spectral Defense") || !hostile(attacker, h) || !reacts(h)) return undefined;
      if (attacker.attacks.includes(opt) || !ctx.data.spells.find(opt.name)) return undefined;
      spectralDefense(s, h, attacker);
      return undefined;
    },
    resists(s, h, target, _type, info) {
      return target.id === h.id && info.by !== undefined && h.flags.includes(`sd:${info.by.id}@${turnKey(s)}`);
    },
    whenHit(_ctx, s, h, attacker, target) {
      if (attacker.id === h.id) h.flags = h.flags.filter((f) => !f.startsWith("pw-hit:"));
      // The resistance covers that one attack.
      if (target.id === h.id) h.flags = h.flags.filter((f) => f !== `sd:${attacker.id}@${turnKey(s)}`);
    },
    aiBefore(ctx, s, h, usable, tryUse) {
      if (!h.turn.action) return false;
      let marked: Combatant | undefined;
      if (usable("sub-planar-warrior")) {
        const t = lowestHp(planarTargets(s, h).filter((e) => conscious(e) && (weaponOptions(s, h, e).length > 0 || (usable("sub-distant-strike") && dsCellFor(s, h, e) !== undefined))));
        if (t && tryUse("sub-planar-warrior", { targetId: t.id })) marked = t;
      }
      if (distantStrikeAi(s, h, usable, tryUse, marked)) return true;
      return marked ? attackActionOn(ctx, s, h, marked) : false;
    },
  },

  // ================================================================ Monster Slayer (XGtE p.43-44)
  "Monster Slayer": {
    pools(data, ch) {
      const p: Record<string, { max: number; per: "short" | "long" }> = {};
      // Hunter's Sense: Wisdom modifier (minimum 1) uses per long rest. Magic-User's Nemesis: once per short or long rest.
      if (hasSubFeature(data, ch, "Hunter's Sense")) p["Hunter's Sense"] = { max: Math.max(1, abilityMod(ch.abilities.wis)), per: "long" };
      if (hasSubFeature(data, ch, "Magic-User's Nemesis")) p["Magic-User's Nemesis"] = { max: 1, per: "short" };
      return p;
    },
    rows(_ctx, s, h, why) {
      const rows: FeatureRow[] = [];
      const seen = slayerTargets(s, h);
      if (hasF(h, "Hunter's Sense")) rows.push({
        id: "sub-hunters-sense", name: "Hunter's Sense", cost: "action", target: "foe", detail: `learn a creature's damage immunities, resistances and vulnerabilities (${left(h, "Hunter's Sense")} left)`,
        blocked: why([h.turn.action, "no action left"], [left(h, "Hunter's Sense") > 0, "used up; returns on a long rest"], [seen.length > 0, "no creature you can see within 60 ft"]),
      });
      if (hasF(h, "Slayer's Prey")) {
        const prey = preyOf(s, h);
        rows.push({
          id: "sub-slayers-prey", name: "Slayer's Prey", cost: "bonus", target: "foe", detail: `first weapon hit on it each turn: +1d6${prey ? ` (now ${prey.name})` : ""}`,
          blocked: why([h.turn.bonus, "no bonus action left"], [seen.length > 0, "no creature you can see within 60 ft"]),
        });
      }
      return rows;
    },
    targets(s, h, id) { return id === "sub-hunters-sense" || id === "sub-slayers-prey" ? slayerTargets(s, h) : []; },
    use(_ctx, s, h, id, target) {
      const t = target as Combatant;
      need(t !== undefined && alive(t) && feet(h, t) <= 60 && canSee(s, h, t), "needs a creature you can see within 60 ft");
      if (id === "sub-hunters-sense") {
        need(h.turn.action, "no action left");
        spend(h, "Hunter's Sense");
        h.turn.action = false;
        const list = (xs: string[]): string => (xs.length > 0 ? xs.join(", ") : "none");
        log(s, `${h.name} studies ${t.name} (Hunter's Sense): immunities ${list(t.immune)}; resistances ${list(t.resist)}; vulnerabilities ${list(t.vuln)}.`, "info");
        fx(s, h, "Hunter's Sense", "buff", { target: t, outcome: "buffed" });
        return;
      }
      need(id === "sub-slayers-prey", `unknown feature ${id}`);
      need(h.turn.bonus, "no bonus action left");
      h.turn.bonus = false;
      // Marking a new creature ends the old mark.
      for (const c of s.combatants) c.effects = c.effects.filter((e) => e !== `prey@${h.id}`);
      t.effects.push(`prey@${h.id}`);
      log(s, `${h.name} marks ${t.name} as prey (Slayer's Prey).`, "info");
      fx(s, h, "Slayer's Prey", "buff", { target: t, outcome: "buffed" });
    },
    onHit(ctx, s, h, attacker, target, opt, info) {
      // Slayer's Prey: the first weapon hit on the prey each turn deals 1d6 more damage from the weapon.
      if (attacker.id !== h.id || !opt.weapon || !target.effects.includes(`prey@${h.id}`) || !oncePerTurn(s, h, "slayers-prey")) return 0;
      return dealDamage(ctx, s, h, target, "1d6", opt.damage[0]?.type ?? "piercing", "Slayer's Prey", { crit: info.crit, halve: info.halve, magical: opt.magical });
    },
    beforeSave(ctx, s, h, c) {
      // Slayer's Counter (XGtE p.44): when the prey forces a save, a reaction weapon attack on it first; a hit makes the save succeed.
      if (c.id !== h.id || !hasF(h, "Slayer's Counter") || !reacts(h)) return false;
      const prey = forcedByPrey(s, h);
      const o = prey ? weaponFor(s, h, prey) : undefined;
      if (!prey || !o) return false;
      h.turn.reaction = false;
      log(s, `${h.name} counters ${prey.name} before it can strike (Slayer's Counter).`, "info");
      return resolveAttack(ctx, s, h, prey, o).hit;
    },
    saveMod(ctx, s, h, c) {
      // Supernatural Defense (XGtE p.44): +1d6 to saves the prey forces.
      if (c.id !== h.id || !hasF(h, "Supernatural Defense") || !forcedByPrey(s, h)) return 0;
      const r = roll("1d6", ctx.rng);
      log(s, `${h.name} braces against the prey (Supernatural Defense +${r.total}).`, "info", [{ kind: "check", label: "Supernatural Defense", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
      return r.total;
    },
    spellFails(ctx, s, h, caster, spell) {
      // Magic-User's Nemesis (XGtE p.44): a hostile spell cast within 60 ft, seen by the ranger: Wisdom save against the ranger's spell
      // save DC or the spell fails and is wasted. Saved for spells of 1st level or higher (one use per short rest).
      if (!hasF(h, "Magic-User's Nemesis") || !hostile(caster, h) || spell.level < 1 || left(h, "Magic-User's Nemesis") < 1) return false;
      if (!reacts(h) || feet(h, caster) > 60 || !canSee(s, h, caster)) return false;
      spend(h, "Magic-User's Nemesis");
      h.turn.reaction = false;
      log(s, `${h.name} tries to foil ${caster.name}'s ${spell.name} (Magic-User's Nemesis).`, "info");
      const saved = rollSave(ctx, s, caster, "wis", spellDc(h), { magic: true, label: `${caster.name} WIS save vs Magic-User's Nemesis` }).success;
      if (!saved) { log(s, `${caster.name}'s ${spell.name} fails and is wasted.`, "spell"); fx(s, h, "Magic-User's Nemesis", "other", { target: caster, outcome: "hit" }); }
      return !saved;
    },
    aiBefore(_ctx, s, h, usable, tryUse) {
      // Mark the toughest foe in sight as prey when there is none (the mark lasts the whole fight).
      if (preyOf(s, h) || !usable("sub-slayers-prey")) return false;
      const t = slayerTargets(s, h).filter((e) => conscious(e)).sort((a, b) => b.hp - a.hp || a.id.localeCompare(b.id))[0];
      if (t) tryUse("sub-slayers-prey", { targetId: t.id });
      return false;
    },
  },

  // ================================================================ Fey Wanderer (TCE p.58-59)
  "Fey Wanderer": {
    onHit(ctx, s, h, attacker, target, opt, info) {
      // Dreadful Strikes: a hit with a weapon deals 1d4 psychic (1d6 from 11th level); each creature takes it only once per turn.
      if (attacker.id !== h.id || !hasF(h, "Dreadful Strikes") || !withWeapon(opt) || !oncePerTurn(s, target, `dreadful-${h.id}`)) return 0;
      return dealDamage(ctx, s, h, target, lvl(h) >= 11 ? "1d6" : "1d4", "psychic", "Dreadful Strikes", { crit: info.crit, halve: info.halve });
    },
    saveAdvantage(_s, h, c, _ability, info) {
      // Beguiling Twist: advantage on saves against being charmed or frightened.
      return c.id === h.id && hasF(h, "Beguiling Twist") && charmOrFright(info);
    },
    afterSave(ctx, s, h, c, _ability, info) {
      // Beguiling Twist (TCE p.59): when you or a creature you can see within 120 ft succeeds on a save against being charmed or
      // frightened, a different creature you can see within 120 ft makes a Wisdom save or is frightened of you for 1 minute (save at
      // the end of each of its turns). Frightened is the fixed choice here.
      if (!info.success || !charmOrFright(info) || !hasF(h, "Beguiling Twist") || !reacts(h) || s.over) return;
      if (c.id !== h.id && (feet(h, c) > 120 || !canSee(s, h, c))) return;
      const victim = enemiesOf(s, h).filter((e) => e.id !== c.id && conscious(e) && feet(h, e) <= 120 && canSee(s, h, e) && !e.conditionImmune.some((x) => x.includes("frightened"))
        && !e.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id)).sort((a, b) => b.hp - a.hp || a.id.localeCompare(b.id))[0];
      if (!victim) return;
      h.turn.reaction = false;
      const dc = spellDc(h);
      log(s, `${h.name} twists the fey magic toward ${victim.name} (Beguiling Twist).`, "info");
      if (!rollSave(ctx, s, victim, "wis", dc, { magic: true, label: `${victim.name} WIS save vs Beguiling Twist`, against: ["frightened"] }).success
        && addCondition(victim, { name: "frightened", sourceId: h.id, expiresRound: s.round + 10, saveEnd: { ability: "wis", dc } })) {
        log(s, `${victim.name} is frightened of ${h.name}.`, "condition");
        fx(s, h, "Beguiling Twist", "other", { target: victim, outcome: "hit" });
      }
    },
  },

  // ================================================================ Swarmkeeper (TCE p.59-61)
  Swarmkeeper: {
    pools(data, ch) {
      // Swarming Dispersal: proficiency bonus uses per long rest.
      const p: Record<string, { max: number; per: "short" | "long" }> = {};
      if (hasSubFeature(data, ch, "Swarming Dispersal")) p["Swarming Dispersal"] = { max: proficiencyBonus(ch.level), per: "long" };
      return p;
    },
    rows(_ctx, _s, h, why) {
      if (!hasF(h, "Gathered Swarm")) return [];
      return [{
        id: "sub-swarm-push", name: "Gathered Swarm: push", cost: "free", target: "none", toggle: true, on: h.flags.includes("swarm-push"),
        detail: `on: the swarm shoves the creature you hit up to 15 ft (Str save${hasF(h, "Mighty Swarm") ? ", prone too" : ""}); off: ${hasF(h, "Mighty Swarm") ? "1d8" : "1d6"} piercing`,
        blocked: why(),
      }];
    },
    use(_ctx, s, h, id) {
      need(id === "sub-swarm-push", `unknown feature ${id}`);
      if (h.flags.includes("swarm-push")) h.flags = h.flags.filter((f) => f !== "swarm-push"); else h.flags.push("swarm-push");
      log(s, `${h.name}'s swarm will ${h.flags.includes("swarm-push") ? "shove" : "bite"} the next creature hit.`, "info");
    },
    onHit(ctx, s, h, attacker, target) {
      // Gathered Swarm: once on each of your turns, right after you hit with an attack. The swarm's damage is its own, not the attack's:
      // not doubled on a critical hit. Mighty Swarm (TCE p.61): 1d8, and a creature moved by the swarm can also be knocked prone.
      if (attacker.id !== h.id || !hasF(h, "Gathered Swarm") || !isTurnOf(s, h) || !alive(target) || !oncePerTurn(s, h, "gathered-swarm")) return 0;
      const mighty = hasF(h, "Mighty Swarm");
      if (h.flags.includes("swarm-push")) {
        if (!rollSave(ctx, s, target, "str", spellDc(h), { magic: true, label: `${target.name} STR save vs Gathered Swarm` }).success) {
          const moved = pushAway(s, h.pos, target, 15);
          log(s, `The swarm shoves ${target.name} ${moved} ft.`, "move");
          if (mighty && !hasCondition(target, "prone") && addCondition(target, { name: "prone" })) log(s, `${target.name} is knocked prone by the swarm.`, "condition");
          fx(s, h, "Gathered Swarm", "other", { target, outcome: "hit" });
        }
        return 0;
      }
      return dealDamage(ctx, s, h, target, mighty ? "1d8" : "1d6", "piercing", "Gathered Swarm");
    },
    damageTaken(_ctx, s, h, target, amount, type, info) {
      // Swarming Dispersal (TCE p.61): for the reaction, resistance to the damage, then a teleport to a free space within 30 ft.
      // Used when the damage would drop the ranger or takes a quarter of its hit point maximum.
      if (target.id !== h.id || !hasF(h, "Swarming Dispersal") || left(h, "Swarming Dispersal") < 1 || !reacts(h)) return amount;
      if (amount < h.hp + h.temp && amount < h.maxHp / 4) return amount;
      spend(h, "Swarming Dispersal");
      h.turn.reaction = false;
      // Resistance does not stack with resistance the ranger already has (the engine halved the damage then).
      const after = resistsAlready(h, type, info.magical ?? false) ? amount : Math.floor(amount / 2);
      const to = dispersalCell(s, h);
      log(s, `${h.name} dissolves into the swarm (Swarming Dispersal)${to ? " and reappears nearby" : ""}.`, "move");
      if (to) { fx(s, h, "Swarming Dispersal", "move"); h.pos = { ...to }; }
      return after;
    },
  },
};
