/**
 * Cavalier (XGtE p.30-31). Bonus Proficiency and Born to the Saddle are not fight matters here (the game has no mounts).
 *
 * - Unwavering Mark (3rd): a creature hit by the cavalier's melee weapon attack is marked until the end of the cavalier's next turn
 *   (ending early if the cavalier is incapacitated or dies, or another cavalier marks it). Within 5 ft of the cavalier it has
 *   disadvantage on attack rolls that don't target the cavalier. If it deals damage to anyone else, the cavalier may make a special
 *   melee weapon attack against it on the cavalier's next turn as a bonus action, with advantage, dealing extra damage equal to half
 *   the fighter level; Strength modifier (minimum 1) times per long rest.
 * - Warding Maneuver (7th): when the cavalier or a creature it can see within 5 ft is hit by an attack, its reaction adds 1d8 to the
 *   target's AC against that attack, and if the attack still hits, the target resists its damage; needs a melee weapon or a shield in
 *   hand; Constitution modifier (minimum 1) times per long rest.
 * - Hold the Line (10th): creatures provoke an opportunity attack from the cavalier when they move 5 ft or more within its reach,
 *   and a creature it hits with an opportunity attack has speed 0 until the end of the current turn.
 * - Ferocious Charger (15th): once on each of the cavalier's turns, after moving at least 10 ft in a straight line right before
 *   attacking a creature and hitting it, Strength save (DC 8 + proficiency + Strength modifier) or prone.
 * - Vigilant Defender (18th): a special reaction, once on every other creature's turn, only for opportunity attacks, and not on a
 *   turn the normal reaction was taken. Here it is used when the normal reaction is already spent.
 */
import { type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, alive, applyDamage, canSee, conscious, distance, isIncapacitated, log, resolveAttack, rollSave } from "../../combat.js";
import { hasFeature } from "../../featureRules.js";
import { roll } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import { abilityMod } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, fx, hasF, isTurnOf, left, lvl, oncePerTurn, reacts, spend, tag } from "../kit.js";
import { ageMarks, dropMark, hasMark, markUntilNextTurnEnd, meleeWeapons } from "./common.js";

const MARK = "cav-mark";
const STRIKE_POOL = "Unwavering Mark";
const WARD_POOL = "Warding Maneuver";

/** The straight run recorded for Ferocious Charger this turn: "x,y|dx,dy|feet". */
const chargeRun = (h: Combatant): string | undefined => h.flags.find((f) => f.startsWith("turn:charge:"))?.slice("turn:charge:".length);
/** The cavalier's mark still holds: it is not incapacitated and not dead. */
const markHolds = (h: Combatant): boolean => alive(h) && conscious(h) && !isIncapacitated(h);
const wieldsMeleeOrShield = (h: Combatant): boolean => meleeWeapons(h).length > 0 || h.effects.includes("shield");

/** Creatures the cavalier may make its special attack against this turn, within reach of a melee weapon. */
function strikeTargets(s: CombatState, h: Combatant): Combatant[] {
  const ids = h.flags.filter((f) => f.startsWith("turn:cav-strike:")).map((f) => f.slice("turn:cav-strike:".length));
  return s.combatants.filter((c) => ids.includes(c.id) && alive(c) && c.hp > 0 && meleeWeapons(h).some((o) => distance(h.pos, c.pos) <= o.reach));
}

/** Speed 0 until the end of the current turn (Hold the Line); the speed comes back in anyTurnEnd. */
function holdInPlace(s: CombatState, h: Combatant, t: Combatant): void {
  if (t.effects.some((e) => e.startsWith("held:"))) return;
  t.effects.push(`held:${t.speed}:${t.flySpeed}@${h.id}`);
  t.speed = 0; t.flySpeed = 0;
  if (isTurnOf(s, t)) t.turn.movement = 0;
  log(s, `${t.name} is held in place (Hold the Line).`, "condition");
}

/**
 * An opportunity attack by the cavalier against `mover`: with its normal reaction when it has it, otherwise Vigilant Defender's
 * special reaction when allowed this turn. Returns true when an attack was made.
 */
function opportunity(ctx: Ctx, s: CombatState, h: Combatant, mover: Combatant): boolean {
  const opt = meleeWeapons(h)[0] ?? h.attacks.find((a) => a.kind === "attack" && a.melee && a.reach > 0);
  if (!opt) return false;
  if (h.turn.reaction) h.turn.reaction = false;
  else if (vigilantReady(s, h)) { oncePerTurn(s, h, "vigilant"); log(s, `${h.name} stays vigilant (Vigilant Defender).`, "info"); }
  else return false;
  log(s, `${h.name} makes an opportunity attack!`, "info");
  h.flags.push("opportunity");
  try { resolveAttack(ctx, s, h, mover, opt as AttackOption); } finally { h.flags = h.flags.filter((f) => f !== "opportunity"); }
  return true;
}

/** Vigilant Defender can be used now: not the cavalier's turn, not used this turn, and the normal reaction was not taken this turn. */
function vigilantReady(s: CombatState, h: Combatant): boolean {
  if (!hasF(h, "Vigilant Defender") || isTurnOf(s, h) || !markHolds(h)) return false;
  if (h.flags.includes(`once:vigilant:${s.round}:${s.turnIndex}`)) return false;
  const rec = tag(h, `vd:${s.round}:${s.turnIndex}:`);
  // The reaction it had when this turn began: still unspent, or spent before this turn.
  return rec !== undefined && (rec === "0" || h.turn.reaction);
}

export const cavalier: SubclassHooks = {
  pools(data, ch) {
    void data;
    const p: Record<string, { max: number; per: "long" }> = {};
    if (hasFeature(ch, "Unwavering Mark")) p[STRIKE_POOL] = { max: Math.max(1, abilityMod(ch.abilities.str)), per: "long" };
    if (hasFeature(ch, "Warding Maneuver")) p[WARD_POOL] = { max: Math.max(1, abilityMod(ch.abilities.con)), per: "long" };
    return p;
  },

  // ------------------------------------------------ Unwavering Mark
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id) return 0;
    let dealt = 0;
    // The special attack's extra damage: half the fighter level, of the weapon's type (a flat number, not doubled on a crit).
    if (h.flags.includes("cav-striking") && opt.weapon) {
      const n = Math.floor(lvl(h) / 2);
      if (n > 0) {
        log(s, `${h.name}'s retaliating strike deals ${n} extra damage (Unwavering Mark).`, "damage");
        dealt += applyExtra(ctx, s, h, target, n, opt.damage[0]?.type ?? "bludgeoning", opt.magical);
      }
    }
    if (info.meleeWeapon && hasF(h, "Unwavering Mark") && target.side !== h.side && alive(target)) {
      for (const c of s.combatants) if (c.id !== h.id) dropMark(target, c, MARK);
      markUntilNextTurnEnd(s, h, target, MARK);
    }
    // Hold the Line: a creature hit by an opportunity attack has speed 0 until the end of the turn.
    if (h.flags.includes("opportunity") && hasF(h, "Hold the Line") && alive(target) && target.side !== h.side) holdInPlace(s, h, target);
    // Ferocious Charger: after a run of 10 ft or more in a straight line ending where the cavalier stands.
    const run = chargeRun(h);
    if (run && hasF(h, "Ferocious Charger") && isTurnOf(s, h) && alive(target) && target.hp > 0 && target.side !== h.side) {
      const [at, , feet] = run.split("|");
      if (at === `${h.pos.x},${h.pos.y}` && Number(feet) >= 10 && oncePerTurn(s, h, "ferocious-charger")) {
        if (!rollSave(ctx, s, target, "str", dcOf(h, "str"), { label: `${target.name} STR save vs Ferocious Charger` }).success && addCondition(target, { name: "prone" })) {
          log(s, `${h.name} runs ${target.name} down: it is knocked prone (Ferocious Charger).`, "condition");
          fx(s, h, "Ferocious Charger", "strike", { target, outcome: "hit" });
        }
      }
    }
    return dealt;
  },
  whenHit(ctx, s, h, attacker, target) {
    void ctx;
    if (attacker.id === h.id) h.flags = h.flags.filter((f) => !f.startsWith("turn:charge:"));
    target.effects = target.effects.filter((e) => e !== `warded:${attacker.id}@${h.id}`);
  },
  onMiss(ctx, s, h, attacker, target) {
    void ctx; void s;
    if (attacker.id === h.id) h.flags = h.flags.filter((f) => !f.startsWith("turn:charge:"));
    target.effects = target.effects.filter((e) => e !== `warded:${attacker.id}@${h.id}`);
  },
  attackMods(s, h, attacker, target) {
    if (h.flags.includes("cav-striking") && attacker.id === h.id) return { adv: ["Unwavering Mark strike"] };
    if (!hasMark(attacker, h, MARK)) return;
    if (!markHolds(h)) { dropMark(attacker, h, MARK); return; }
    if (target.id !== h.id && distance(attacker.pos, h.pos) <= 5) return { dis: [`marked by ${h.name}`] };
  },
  afterDamage(ctx, s, h, target, dealt, type, info) {
    void ctx; void type;
    const by = info.by;
    if (!by || dealt <= 0 || target.id === h.id || !hasMark(by, h, MARK) || !markHolds(h)) return;
    if (!h.flags.includes(`cav-due:${by.id}`)) h.flags.push(`cav-due:${by.id}`);
  },
  turnStart(ctx, s, h) {
    void ctx; void s;
    // A marked creature that hurt someone else may be struck on the cavalier's next turn (this one).
    for (const f of h.flags.filter((x) => x.startsWith("cav-due:"))) h.flags.push(`turn:cav-strike:${f.slice("cav-due:".length)}`);
    h.flags = h.flags.filter((x) => !x.startsWith("cav-due:"));
  },
  turnEnd(ctx, s, h) { void ctx; ageMarks(s, h, MARK); },

  // ------------------------------------------------ Warding Maneuver
  afterRoll(ctx, s, h, attacker, target, opt, r) {
    void opt;
    // A ward from an earlier attack never carries over to this one.
    for (const c of s.combatants) c.effects = c.effects.filter((e) => !(e.startsWith("warded:") && e.endsWith(`@${h.id}`)));
    if (!r.hit || !hasF(h, "Warding Maneuver") || left(h, WARD_POOL) < 1 || !reacts(h) || !wieldsMeleeOrShield(h)) return;
    if (attacker.side === h.side || target.side !== h.side) return;
    if (target.id !== h.id && (distance(h.pos, target.pos) > 5 || !canSee(s, h, target))) return;
    spend(h, WARD_POOL);
    h.turn.reaction = false;
    const d = roll("1d8", ctx.rng);
    target.effects.push(`warded:${attacker.id}@${h.id}`);
    log(s, `${h.name} wards ${target.id === h.id ? "itself" : target.name} (Warding Maneuver: +${d.total} AC against this attack, resistance if it still hits).`, "info",
      [{ kind: "check", label: "Warding Maneuver", sides: 8, dice: [...d.rolls], kept: [...d.rolls], modifier: 0, total: d.total, outcome: "info" }]);
    fx(s, h, "Warding Maneuver", "defend", { target, outcome: "buffed" });
    return { add: -d.total };
  },
  resists(s, h, target, type, info) { void s; void type; return Boolean(info.by && target.effects.includes(`warded:${info.by.id}@${h.id}`)); },

  // ------------------------------------------------ Hold the Line, Vigilant Defender, Ferocious Charger
  anyTurnStart(ctx, s, h, actor) {
    void ctx;
    if (actor.id === h.id) return;
    // Vigilant Defender: whether the normal reaction was still there when this turn began.
    h.effects = h.effects.filter((e) => !e.startsWith("vd:"));
    if (hasF(h, "Vigilant Defender")) h.effects.push(`vd:${s.round}:${s.turnIndex}:${h.turn.reaction ? 1 : 0}`);
  },
  anyTurnEnd(ctx, s, h) {
    void ctx; void s;
    // Hold the Line lasts until the end of the current turn.
    for (const c of s.combatants) {
      const held = c.effects.find((e) => e.startsWith("held:") && e.endsWith(`@${h.id}`));
      if (!held) continue;
      const [, walk, fly] = held.split("@")[0]?.split(":") ?? [];
      c.speed += Number(walk); c.flySpeed += Number(fly);
      c.effects = c.effects.filter((e) => e !== held);
    }
    for (const c of s.combatants) c.effects = c.effects.filter((e) => !(e.startsWith("warded:") && e.endsWith(`@${h.id}`)));
  },
  moveStep(ctx, s, h, mover, from, to, provokes) {
    if (mover.id === h.id) {
      // Ferocious Charger: the straight run that ends where the cavalier stands.
      if (!hasF(h, "Ferocious Charger") || !isTurnOf(s, h)) return;
      const dir = `${Math.sign(to.x - from.x)},${Math.sign(to.y - from.y)}`;
      const prev = chargeRun(h);
      const [at, pdir, feet] = prev ? prev.split("|") : [];
      const run = prev && at === `${from.x},${from.y}` && pdir === dir ? Number(feet) + distance(from, to) : distance(from, to);
      h.flags = h.flags.filter((f) => !f.startsWith("turn:charge:"));
      h.flags.push(`turn:charge:${to.x},${to.y}|${dir}|${run}`);
      return;
    }
    if (mover.side === h.side || !alive(mover)) return;
    // Already held by this cavalier this turn: it stops.
    if (mover.effects.some((e) => e.startsWith("held:") && e.endsWith(`@${h.id}`))) return true;
    if (!provokes || !markHolds(h) || !canSee(s, h, mover)) return;
    const reach = Math.max(0, ...meleeWeapons(h).map((o) => o.reach), ...h.attacks.filter((a) => a.kind === "attack" && a.melee).map((a) => a.reach));
    const inBefore = distance(h.pos, from) <= reach, inAfter = distance(h.pos, to) <= reach;
    // Leaving the reach: the ordinary opportunity attack (combat.ts walk) used the normal reaction if it was there; Vigilant
    // Defender covers a spent one. Moving within the reach: Hold the Line.
    const trigger = (inBefore && !inAfter && !h.turn.reaction && vigilantReady(s, h))
      || (inBefore && inAfter && hasF(h, "Hold the Line") && (h.turn.reaction || vigilantReady(s, h)));
    if (!trigger) return;
    if (inBefore && inAfter) log(s, `${mover.name} moves within ${h.name}'s reach (Hold the Line).`, "info");
    opportunity(ctx, s, h, mover);
    return mover.dead || mover.hp <= 0 || mover.effects.some((e) => e.startsWith("held:") && e.endsWith(`@${h.id}`));
  },

  // ------------------------------------------------ the special attack
  rows(ctx, s, h, why) {
    void ctx;
    if (!hasF(h, "Unwavering Mark")) return [];
    const row: FeatureRow = {
      id: "sub-cav-strike", name: "Unwavering Mark: strike", cost: "bonus", target: "foe", detail: `melee attack with advantage, +${Math.floor(lvl(h) / 2)} damage, on a marked foe that hurt someone else (${left(h, STRIKE_POOL)} left)`,
      blocked: why([h.turn.bonus, "no bonus action left"], [left(h, STRIKE_POOL) > 0, "none left; they return on a long rest"], [strikeTargets(s, h).length > 0, "no marked foe that hurt another is within reach"]),
    };
    return [row];
  },
  targets(s, h, id) { return id === "sub-cav-strike" ? strikeTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id !== "sub-cav-strike" || !target) throw new Error(`unknown feature ${id}`);
    const opt = meleeWeapons(h).find((o) => distance(h.pos, target.pos) <= o.reach);
    if (!opt) throw new Error(`${target.name} is out of reach`);
    spend(h, STRIKE_POOL);
    h.turn.bonus = false;
    h.flags = h.flags.filter((f) => f !== `turn:cav-strike:${target.id}`);
    log(s, `${h.name} punishes ${target.name} for ignoring the mark (Unwavering Mark).`, "info");
    h.flags.push("cav-striking");
    try { resolveAttack(ctx, s, h, target, opt); } finally { h.flags = h.flags.filter((f) => f !== "cav-striking"); }
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    void ctx;
    if (!usable("sub-cav-strike")) return;
    const t = strikeTargets(s, h).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-cav-strike", { targetId: t.id });
  },
};

/** Flat extra damage of the weapon's type from the cavalier's special attack. */
function applyExtra(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, n: number, type: string, magical: boolean): number {
  return t.dead ? 0 : applyDamage(ctx, s, t, n, type, { magical, source: "Unwavering Mark", by: h });
}
