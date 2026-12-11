/**
 * Class options in a fight: eldritch blast invocations (Agonizing Blast, Repelling Blast, Grasp of Hadar, Lance of Lethargy),
 * pact weapon invocations (Eldritch Smite), and Battle Master maneuvers spending superiority dice. One job: the hooks the attack
 * code calls (before the roll, on a miss, on a hit, when struck, turn start/end) and the feature rows/actions these options add.
 *
 * Players arm an option before attacking (a toggle in the features menu, like Divine Smite); companions decide in the hook.
 * Rules (paraphrased) and numbers: Eldritch Smite XGtE p.57; Repelling Blast PHB p.111; Grasp of Hadar and Lance of Lethargy
 * XGtE p.57; maneuvers PHB p.74 (dice d8, save DC 8 + proficiency + Str or Dex mod) and Tasha's p.42 (Quick Toss).
 */
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, acEffectBonus, addCondition, alive, applyDamage, applyEnterEffects, attackBlockedReason, byId,
  canSee, conscious, currentActor, distance, effectiveSpeed, endConcentration, enemiesOf, hasCondition, isIncapacitated, lightField, log, pathOptions, pushAway,
  reactionMove, removeCondition, resolveAttack, rollAndApplyDamage, rollSave,
} from "./combat.js";
import { parseDice, roll } from "./dice.js";
import { type Pos, hasLineOfSight, lightAt, propsAt, reachableCells, samePos } from "./environment.js";
import { contest } from "./classFeatureCombat.js";
import { abilityMod } from "./tables.js";
import type { FeatureRow } from "./features.js";
import { type AbilityFxCategory, type FxImpact, emitFx } from "./fx.js";
import { hashSeed } from "./rng.js";

/** Queues a class-source AbilityFxEvent from `c` onto `t`. Pre: the option has resolved. Post: one event; no randomness consumed. */
function classFx(s: CombatState, c: Combatant, name: string, category: AbilityFxCategory, t: Combatant, outcome: FxImpact["outcome"], damageType: string): void {
  emitFx({
    kind: "ability", name, source: "class", category, from: { ...c.pos }, to: { ...t.pos }, cells: [], impacts: [{ pos: { ...t.pos }, outcome }],
    damageType, seed: hashSeed(`${name}|${s.round}|${c.id}|${t.id}`),
  });
}

const tag = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
const hasInv = (c: Combatant, slug: string): boolean => c.effects.includes(`inv:${slug}`);
const knowsManeuver = (c: Combatant, name: string): boolean => c.effects.includes(`maneuver:${name}`);
const diceLeft = (c: Combatant): number => c.uses["feat:Superiority Dice"] ?? 0;
const supDie = (c: Combatant): string => tag(c, "sup-die:") ?? "d8";
const maneuverDc = (c: Combatant): number => Number(tag(c, "maneuver-dc:") ?? 8 + c.proficiency + Math.max(abilityMod(c.abilities.str), abilityMod(c.abilities.dex)));
const SMALL_ENOUGH = ["tiny", "small", "medium", "large"];

/** Rolls and spends one superiority die. */
function spendDie(ctx: Ctx, s: CombatState, c: Combatant, what: string): number {
  c.uses["feat:Superiority Dice"] = diceLeft(c) - 1;
  const die = supDie(c);
  const r = roll(`1${die}`, ctx.rng);
  log(s, `${c.name} uses ${what} (superiority die ${die}: ${r.total}; ${diceLeft(c)} left).`, "info", [{ kind: "check", label: what, sides: parseDice(`1${die}`).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  return r.total;
}

// ---------------------------------------------------------------- maneuvers chosen on a hit

/** Maneuvers that ride on a weapon hit (one per attack), in the order a companion prefers them. */
export const ON_HIT_MANEUVERS = ["Maneuvering Attack", "Trip Attack", "Menacing Attack", "Pushing Attack", "Goading Attack", "Distracting Strike", "Sweeping Attack", "Disarming Attack"] as const;
/** Maneuvers a player readies before acting (one at a time): the on-hit ones plus those spent on a miss, a lunge, a move, a grapple or a Stealth check. */
const ARMABLE = [...ON_HIT_MANEUVERS, "Precision Attack", "Lunging Attack", "Grappling Strike", "Evasive Footwork", "Ambush"] as const;
const manFlag = (name: string): string => `man:${name}`;
const armed = (c: Combatant): string | undefined => c.flags.find((f) => f.startsWith("man:"))?.slice(4);
const disarm = (c: Combatant): void => { c.flags = c.flags.filter((f) => !f.startsWith("man:")); };

/** Which on-hit maneuver a companion uses on `t` (undefined: keep the die). */
function aiManeuver(s: CombatState, a: Combatant, t: Combatant, opt: AttackOption): string | undefined {
  if (diceLeft(a) < 1 || t.hp <= 4) return undefined;
  const melee = opt.melee && distance(a.pos, t.pos) <= opt.reach;
  const allyNear = s.combatants.some((o) => o.side === a.side && o.id !== a.id && conscious(o) && distance(o.pos, t.pos) <= 5);
  const k = (n: string): boolean => knowsManeuver(a, n);
  if (k("Maneuvering Attack") && maneuveringAlly(s, a, t, false)) return "Maneuvering Attack";
  if (k("Trip Attack") && SMALL_ENOUGH.includes(t.size) && !hasCondition(t, "prone") && !t.flying && (melee || allyNear)) return "Trip Attack";
  if (k("Menacing Attack") && !hasCondition(t, "frightened") && !t.conditionImmune.some((x) => x.includes("frightened"))) return "Menacing Attack";
  if (k("Goading Attack") && !t.effects.some((e) => e.startsWith(`goaded@${a.id}`)) && s.combatants.some((o) => o.side === a.side && o.id !== a.id && conscious(o) && distance(o.pos, t.pos) <= 10)) return "Goading Attack";
  if (k("Distracting Strike") && allyNear) return "Distracting Strike";
  if (k("Sweeping Attack") && melee && enemiesOf(s, a).some((o) => o.id !== t.id && alive(o) && distance(o.pos, t.pos) <= 5 && distance(a.pos, o.pos) <= opt.reach)) return "Sweeping Attack";
  if (k("Pushing Attack") && melee && SMALL_ENOUGH.includes(t.size) && a.hp < a.maxHp / 2) return "Pushing Attack";
  return undefined;
}

/** Applies an on-hit maneuver. Returns the extra damage dealt to the target. */
function onHitManeuver(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption, name: string, crit: boolean, total: number): number {
  void crit;
  const dmgType = opt.damage[0]?.type ?? "bludgeoning";
  const dc = maneuverDc(a);
  if (name === "Sweeping Attack") {
    // Another creature within 5 ft of the target and within your reach, if the original roll would hit it: the die's damage.
    const other = enemiesOf(s, a).filter((o) => o.id !== t.id && alive(o) && distance(o.pos, t.pos) <= 5 && distance(a.pos, o.pos) <= Math.max(5, opt.reach) && total >= o.ac)[0];
    if (!other) return 0;
    const v = spendDie(ctx, s, a, "Sweeping Attack");
    applyDamage(ctx, s, other, v, dmgType, { magical: opt.magical, source: "Sweeping Attack", by: a });
    classFx(s, a, "Sweeping Attack", "strike", other, !alive(other) || other.hp <= 0 ? "killed" : "hit", dmgType.toLowerCase());
    return 0;
  }
  const v = spendDie(ctx, s, a, name);
  const dealt = applyDamage(ctx, s, t, v, dmgType, { crit: false, magical: opt.magical, source: name, by: a });
  classFx(s, a, name, "strike", t, !alive(t) || t.hp <= 0 ? "killed" : "hit", dmgType.toLowerCase());
  if (!alive(t) || t.hp <= 0) return dealt;
  switch (name) {
    case "Trip Attack":
      if (!SMALL_ENOUGH.includes(t.size)) { log(s, `${t.name} is too big to trip.`, "info"); break; }
      if (!rollSave(ctx, s, t, "str", dc, { label: `${t.name} STR save vs Trip Attack` }).success && addCondition(t, { name: "prone" })) log(s, `${t.name} is knocked prone.`, "condition");
      break;
    case "Pushing Attack":
      if (!SMALL_ENOUGH.includes(t.size)) { log(s, `${t.name} is too big to push.`, "info"); break; }
      if (!rollSave(ctx, s, t, "str", dc, { label: `${t.name} STR save vs Pushing Attack` }).success) { const f = pushAway(s, a.pos, t, 15); log(s, `${t.name} is pushed ${f} ft.`, "move"); }
      break;
    case "Menacing Attack":
      if (!rollSave(ctx, s, t, "wis", dc, { label: `${t.name} WIS save vs Menacing Attack`, against: ["frightened"] }).success && addCondition(t, { name: "frightened", sourceId: a.id })) {
        t.effects.push(`menaced@${a.id}:${s.round}`);
        log(s, `${t.name} is frightened of ${a.name}.`, "condition");
      }
      break;
    case "Goading Attack":
      if (!rollSave(ctx, s, t, "wis", dc, { label: `${t.name} WIS save vs Goading Attack` }).success) { t.effects.push(`goaded@${a.id}:${s.round}`); log(s, `${t.name} is goaded: disadvantage on attacks against anyone but ${a.name}.`, "condition"); }
      break;
    case "Distracting Strike":
      t.effects.push(`distracted@${a.id}`);
      log(s, `${t.name} is distracted: the next attack on it by someone else has advantage.`, "condition");
      break;
    case "Maneuvering Attack": {
      // An ally who can see or hear you moves up to half its speed with its reaction; the target gets no opportunity attack on it.
      const ally = maneuveringAlly(s, a, t, a.kind === "pc");
      if (!ally) { log(s, `No ally can use the opening ${a.name} makes.`, "info"); break; }
      const half = Math.floor(effectiveSpeed(ally) / 2);
      const cells = reachableCells(s.env, ally.pos, pathOptions(s, ally, half));
      let best: { pos: Pos; d: number; cost: number } | undefined;
      for (const [key, cost] of cells) {
        const [x, y] = key.split(",").map(Number) as [number, number];
        const pos = { x, y };
        if (s.combatants.some((o) => alive(o) && o.id !== ally.id && samePos(o.pos, pos))) continue;
        const d = distance(pos, t.pos);
        if (!best || d > best.d || (d === best.d && cost < best.cost)) best = { pos, d, cost };
      }
      if (!best || best.d <= distance(ally.pos, t.pos)) { log(s, `${ally.name} has nowhere safer to go.`, "info"); break; }
      ally.turn.reaction = false;
      log(s, `${ally.name} uses the opening to move away from ${t.name}.`, "move");
      reactionMove(ctx, s, ally, best.pos, half, (e) => e.id !== t.id);
      break;
    }
    case "Disarming Attack":
      // Monsters' held objects are not separate items here; the drop is narrated.
      if (!rollSave(ctx, s, t, "str", dc, { label: `${t.name} STR save vs Disarming Attack` }).success) log(s, `${t.name} drops what it holds at its feet (narrative).`, "condition");
      break;
    default: break;
  }
  return dealt;
}

// ---------------------------------------------------------------- hooks called by combat.ts

/** Advantage / disadvantage reasons from option effects (Distracting Strike, Goading Attack, Feinting Attack). */
export function optionAttackMods(s: CombatState, attacker: Combatant, target: Combatant): { adv: string[]; dis: string[] } {
  void s;
  const adv: string[] = [], dis: string[] = [];
  if (target.effects.some((e) => e.startsWith("distracted@") && e !== `distracted@${attacker.id}`)) adv.push("target distracted");
  if (attacker.effects.some((e) => e.startsWith("goaded@") && !e.startsWith(`goaded@${target.id}:`))) dis.push("goaded");
  if (attacker.effects.includes(`feint@${target.id}`)) adv.push("feint");
  return { adv, dis };
}

/** An attack roll against `target` was made: Distracting Strike's advantage and a feint are spent. Returns the feint die to add on a hit. */
export function consumeAttackTags(attacker: Combatant, target: Combatant): number {
  target.effects = target.effects.filter((e) => !(e.startsWith("distracted@") && e !== `distracted@${attacker.id}`));
  const feint = attacker.effects.find((e) => e === `feint@${target.id}`);
  const die = Number(tag(attacker, `feint-die@${target.id}:`) ?? 0);
  if (feint) attacker.effects = attacker.effects.filter((e) => e !== feint && !e.startsWith(`feint-die@${target.id}:`));
  return feint ? die : 0;
}

/**
 * After a weapon attack roll falls `shortBy` short: Precision Attack (add a superiority die to the roll). Players use it when armed
 * and the die can make up the gap; companions when half the die covers it. Returns what was added (0 when not used).
 */
export function optionPrecision(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption, shortBy: number): number {
  void t;
  if (!opt.weapon || shortBy <= 0 || diceLeft(a) < 1 || !knowsManeuver(a, "Precision Attack")) return 0;
  const sides = parseDice(`1${supDie(a)}`).sides;
  const want = a.kind === "pc" ? armed(a) === "Precision Attack" && shortBy <= sides : a.kind === "companion" && shortBy <= sides / 2;
  if (!want) return 0;
  if (a.kind === "pc") disarm(a);
  return spendDie(ctx, s, a, "Precision Attack");
}

/** The attack missed for good: spend the tags it used and let a Battle Master target Riposte. */
export function optionAfterMiss(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption): void {
  consumeAttackTags(a, t);
  a.effects = a.effects.filter((e) => !e.startsWith("sup-bonus:"));
  optionRiposte(ctx, s, t, a, opt);
}

/** After a weapon hit: feint die, Eldritch Smite, and one on-hit maneuver. Returns extra damage dealt to the target. */
export function optionOnHit(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption, crit: boolean, total: number): number {
  let extra = 0;
  const feintDie = consumeAttackTags(a, t);
  if (feintDie > 0 && alive(t)) extra += applyDamage(ctx, s, t, feintDie, opt.damage[0]?.type ?? "bludgeoning", { magical: opt.magical, source: "Feinting Attack", by: a });
  // A die already spent on this attack (Riposte, Quick Toss): add it; only one maneuver per attack (PHB p.74).
  const bonus = a.effects.find((e) => e.startsWith("sup-bonus:"));
  if (bonus && alive(t)) {
    a.effects = a.effects.filter((e) => e !== bonus);
    const [, v, src] = bonus.split(":");
    extra += applyDamage(ctx, s, t, Number(v), opt.damage[0]?.type ?? "bludgeoning", { magical: opt.magical, source: src ?? "maneuver", by: a });
  }
  if (opt.pact && alive(t) && t.hp > 0) extra += eldritchSmite(ctx, s, a, t, crit);
  if (bonus || !opt.weapon || !alive(t) || diceLeft(a) < 1) return extra;
  let man: string | undefined;
  if (a.kind === "pc") { const m = armed(a); if (m && (ON_HIT_MANEUVERS as readonly string[]).includes(m)) { man = m; disarm(a); } }
  else if (a.kind === "companion") man = aiManeuver(s, a, t, opt);
  if (man && knowsManeuver(a, man)) extra += onHitManeuver(ctx, s, a, t, opt, man, crit, total);
  else grapplingStrike(ctx, s, a, t, opt);
  return extra;
}

const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"];
const sizeIndex = (c: Combatant): number => Math.max(0, SIZES.indexOf(c.size));

/**
 * Grappling Strike (Tasha's p.42): right after a melee hit on your own turn, spend a superiority die and your bonus action to grapple
 * the target, adding the die to the Strength (Athletics) check against its Athletics or Acrobatics. Needs a free hand, and the target
 * may be at most one size larger. Players ready it; companions use it on a foe that is not grappled yet when two dice are left.
 */
function grapplingStrike(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption): void {
  if (!knowsManeuver(a, "Grappling Strike") || diceLeft(a) < 1 || !a.turn.bonus || currentActor(s).id !== a.id) return;
  if (!opt.melee || !opt.weapon || distance(a.pos, t.pos) > opt.reach || !alive(t) || t.hp <= 0) return;
  const want = a.kind === "pc" ? armed(a) === "Grappling Strike" : a.kind === "companion" && diceLeft(a) >= 2 && !hasCondition(t, "grappled") && t.hp >= 15;
  if (!want) return;
  if (a.kind === "pc") disarm(a);
  if (!a.effects.includes("free-hand")) { log(s, `${a.name} has no free hand to grapple with.`, "info"); return; }
  if (sizeIndex(t) > sizeIndex(a) + 1) { log(s, `${t.name} is too big to grapple.`, "info"); return; }
  a.turn.bonus = false;
  const v = spendDie(ctx, s, a, "Grappling Strike");
  if (contest(ctx, s, a, ["athletics"], t, ["athletics", "acrobatics"], v) && addCondition(t, { name: "grappled", sourceId: a.id })) {
    log(s, `${a.name} grapples ${t.name}.`, "condition");
    classFx(s, a, "Grappling Strike", "strike", t, "hit", "");
  } else log(s, `${t.name} slips the grapple.`, "info");
}

/** The ally a Maneuvering Attack lets move: within the target's reach, with a reaction and some speed; hurt ones first (any for a player). */
function maneuveringAlly(s: CombatState, a: Combatant, t: Combatant, anyAlly: boolean): Combatant | undefined {
  const reach = Math.max(5, ...t.attacks.filter((o) => o.kind === "attack" && o.melee).map((o) => o.reach));
  return s.combatants.filter((o) => o.side === a.side && o.id !== a.id && conscious(o) && !isIncapacitated(o) && !hasCondition(o, "prone") && o.turn.reaction && effectiveSpeed(o) >= 10
    && (canSee(s, o, a) || !hasCondition(o, "deafened")) && distance(o.pos, t.pos) <= reach && (anyAlly || o.hp <= o.maxHp / 2))
    .sort((x, y) => x.hp / x.maxHp - y.hp / y.maxHp)[0];
}

/**
 * Eldritch Smite (XGtE p.57): once per turn when the pact weapon hits, expend a warlock slot for 1d8 force + 1d8 per slot level
 * (dice double on a crit), and knock a Huge or smaller target prone. Players switch it on; companions use it on a crit or a tough foe.
 */
function eldritchSmite(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, crit: boolean): number {
  if (!hasInv(a, "eldritch-smite") || a.flags.includes("turn:eldritch-smite")) return 0;
  const level = a.slots.map((n, i) => (n > 0 ? i + 1 : 0)).filter((l) => l > 0).pop();
  if (!level) return 0;
  const want = a.kind === "pc" ? a.flags.includes("esmite-on") : a.kind === "companion" && (crit || t.hp >= 20);
  if (!want) return 0;
  a.slots[level - 1] = (a.slots[level - 1] as number) - 1;
  a.flags.push("turn:eldritch-smite");
  const n = (1 + level) * (crit ? 2 : 1);
  const r = roll(`${n}d8`, ctx.rng);
  log(s, `${a.name}'s pact weapon erupts with eldritch force (Eldritch Smite, level ${level} slot)!`, "hit", [{ kind: "damage", label: "Eldritch Smite", sides: 8, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: crit ? "crit" : "info" }]);
  const dealt = applyDamage(ctx, s, t, r.total, "force", { crit, magical: true, source: "Eldritch Smite", by: a });
  if (alive(t) && t.hp > 0 && t.size !== "gargantuan" && addCondition(t, { name: "prone" })) log(s, `${t.name} is knocked prone.`, "condition");
  classFx(s, a, "Eldritch Smite", "smite", t, !alive(t) || t.hp <= 0 ? "killed" : "hit", "force");
  return dealt;
}

/**
 * The target of a weapon hit may react: Parry (melee attack: reduce damage by a superiority die + Dex mod). Returns the reduction.
 * Called only when the target has its reaction and nothing else (Uncanny Dodge, Deflect Missiles) used it.
 */
export function optionDefend(ctx: Ctx, s: CombatState, t: Combatant, attacker: Combatant, opt: AttackOption): number {
  if (!opt.melee || distance(attacker.pos, t.pos) > opt.reach || !knowsManeuver(t, "Parry") || diceLeft(t) < 1) return 0;
  if (t.kind === "pc" ? t.flags.includes("off:parry") : t.hp > t.maxHp * 0.6) return 0;
  t.turn.reaction = false;
  return spendDie(ctx, s, t, "Parry") + abilityMod(t.abilities.dex);
}

/** Riposte (PHB p.74): when a creature misses the Battle Master with a melee attack, a reaction attack that adds a superiority die to damage. */
export function optionRiposte(ctx: Ctx, s: CombatState, t: Combatant, attacker: Combatant, opt: AttackOption): void {
  if (!opt.melee || distance(attacker.pos, t.pos) > opt.reach || !knowsManeuver(t, "Riposte") || diceLeft(t) < 1) return;
  if (!t.turn.reaction || !conscious(t) || isIncapacitated(t) || !alive(attacker) || (t.kind === "pc" && t.flags.includes("off:riposte"))) return;
  const weapon = t.attacks.find((o) => o.kind === "attack" && o.weapon && o.melee && !o.offHand && attackBlockedReason(s, t, attacker, o) === null);
  if (!weapon) return;
  t.turn.reaction = false;
  const die = spendDie(ctx, s, t, "Riposte");
  t.effects.push(`sup-bonus:${die}:Riposte`);
  resolveAttack(ctx, s, t, attacker, weapon);
  t.effects = t.effects.filter((e) => !e.startsWith("sup-bonus:"));
}

// ---------------------------------------------------------------- maneuvers off the hit (PHB p.74, Tasha's p.42)

const reactsNow = (c: Combatant): boolean => c.turn.reaction && conscious(c) && !isIncapacitated(c);
const meleeWeapon = (c: Combatant): AttackOption | undefined => c.attacks.find((o) => o.kind === "attack" && o.weapon && o.melee && !o.offHand && o.reach > 0);

/**
 * Brace: `mover` just stepped from `prev` into a Battle Master's melee weapon reach; the Battle Master may spend its reaction and a
 * superiority die to attack it, adding the die to the damage. Players turn it off in the features menu; companions always use it.
 */
export function optionBrace(ctx: Ctx, s: CombatState, mover: Combatant, prev: Pos): void {
  for (const e of enemiesOf(s, mover)) {
    if (!alive(mover) || mover.hp <= 0) return;
    if (!knowsManeuver(e, "Brace") || diceLeft(e) < 1 || !reactsNow(e) || (e.kind === "pc" && e.flags.includes("off:brace")) || !canSee(s, e, mover)) continue;
    const w = meleeWeapon(e);
    if (!w || distance(e.pos, prev) <= w.reach || distance(e.pos, mover.pos) > w.reach || attackBlockedReason(s, e, mover, w) !== null) continue;
    e.turn.reaction = false;
    const die = spendDie(ctx, s, e, "Brace");
    e.effects.push(`sup-bonus:${die}:Brace`);
    resolveAttack(ctx, s, e, mover, w);
    e.effects = e.effects.filter((x) => !x.startsWith("sup-bonus:"));
  }
}

/** Lunging Attack readied: the first melee weapon attack of the Attack action reaches 5 ft further. Pure: spends nothing. */
export function optionLunge(c: Combatant, o: AttackOption): AttackOption {
  if (armed(c) !== "Lunging Attack" || !knowsManeuver(c, "Lunging Attack") || diceLeft(c) < 1 || !o.melee || !o.weapon || o.kind !== "attack") return o;
  return { ...o, reach: o.reach + 5 };
}

/** The lunge is made: spend the die now; it is added to the damage if the attack hits (one maneuver per attack). */
export function optionLungeSpend(ctx: Ctx, s: CombatState, c: Combatant): void {
  disarm(c);
  c.effects.push(`sup-bonus:${spendDie(ctx, s, c, "Lunging Attack")}:Lunging Attack`);
}

/**
 * Commander's Strike, before the Attack action resolves: the ally who will strike if the maneuver is readied (players) or chosen
 * (companions: an ally with Sneak Attack next to a foe), the bonus action and a die are free, and that ally can attack someone.
 * The caller drops one of the Attack action's attacks when this returns an id.
 */
export function optionCommanderSteps(s: CombatState, c: Combatant, target: Combatant): string | undefined {
  if (!knowsManeuver(c, "Commander's Strike") || diceLeft(c) < 1 || !c.turn.bonus) { c.flags = c.flags.filter((f) => !f.startsWith("cmd:")); return undefined; }
  let id = c.flags.find((f) => f.startsWith("cmd:"))?.slice(4);
  if (!id && c.kind === "companion" && diceLeft(c) >= 2) id = enemiesOf(s, c).length > 0 ? s.combatants.find((o) => o.side === c.side && o.id !== c.id && o.effects.includes("sneak-attack") && !o.flags.includes("sneak-used") && commanderTargets(s, o, target).length > 0)?.id : undefined;
  c.flags = c.flags.filter((f) => !f.startsWith("cmd:"));
  if (!id) return undefined;
  const ally = s.combatants.find((o) => o.id === id);
  if (!ally || !reactsNow(ally) || !(canSee(s, ally, c) || !hasCondition(ally, "deafened")) || commanderTargets(s, ally, target).length === 0) return undefined;
  return id;
}

/** Foes the striking ally can hit with a weapon now: the commander's target first if it is in reach. */
function commanderTargets(s: CombatState, ally: Combatant, prefer: Combatant): Combatant[] {
  const w = ally.attacks.filter((o) => o.kind === "attack" && o.weapon && !o.offHand);
  const ok = (e: Combatant): boolean => alive(e) && e.hp > 0 && w.some((o) => attackBlockedReason(s, ally, e, o) === null);
  return [...(ok(prefer) ? [prefer] : []), ...enemiesOf(s, ally).filter((e) => e.id !== prefer.id && ok(e)).sort((a, b) => a.hp - b.hp)];
}

/** Commander's Strike, after the Attack action: bonus action and a die; the ally makes one weapon attack with its reaction, + the die on a hit. */
export function optionCommanderStrike(ctx: Ctx, s: CombatState, c: Combatant, allyId: string, target: Combatant): void {
  const ally = byId(s, allyId);
  const foe = commanderTargets(s, ally, target)[0];
  if (!foe || !reactsNow(ally)) { log(s, `${ally.name} cannot strike for ${c.name} after all.`, "info"); return; }
  const w = ally.attacks.find((o) => o.kind === "attack" && o.weapon && !o.offHand && attackBlockedReason(s, ally, foe, o) === null) as AttackOption;
  c.turn.bonus = false;
  ally.turn.reaction = false;
  const die = spendDie(ctx, s, c, "Commander's Strike");
  log(s, `${c.name} directs ${ally.name} to strike ${foe.name}.`, "info");
  ally.effects.push(`sup-bonus:${die}:Commander's Strike`);
  resolveAttack(ctx, s, ally, foe, w);
  ally.effects = ally.effects.filter((x) => !x.startsWith("sup-bonus:"));
}

/**
 * Evasive Footwork at the start of a move: a superiority die added to AC until the move ends. Players ready it; companions use it when
 * leaving an enemy's reach without Disengaging. Returns the AC added (the caller takes it off with optionMoveEnd).
 */
export function optionMoveStart(ctx: Ctx, s: CombatState, c: Combatant, dest: Pos): number {
  if (!knowsManeuver(c, "Evasive Footwork") || diceLeft(c) < 1) return 0;
  const want = c.kind === "pc" ? armed(c) === "Evasive Footwork"
    : c.kind === "companion" && diceLeft(c) >= 2 && !c.turn.disengaged && enemiesOf(s, c).some((e) => {
      const w = e.attacks.find((o) => o.kind === "attack" && o.melee && o.reach > 0);
      return w && reactsNow(e) && distance(e.pos, c.pos) <= w.reach && distance(e.pos, dest) > w.reach;
    });
  if (!want) return 0;
  if (c.kind === "pc") disarm(c);
  const v = spendDie(ctx, s, c, "Evasive Footwork");
  c.ac += v;
  log(s, `${c.name} moves evasively (+${v} AC while moving).`, "info");
  return v;
}

export function optionMoveEnd(s: CombatState, c: Combatant, ac: number): void { void s; c.ac -= ac; }

/** Ambush on initiative: a superiority die added when two or more are left (one stays for the fight), unless incapacitated. */
export function optionInitiative(ctx: Ctx, s: CombatState, c: Combatant): number {
  if (!knowsManeuver(c, "Ambush") || diceLeft(c) < 2 || isIncapacitated(c)) return 0;
  return spendDie(ctx, s, c, "Ambush (initiative)");
}

/** Ambush on a Hide check: players ready it; companions use it with two dice left. */
export function optionStealthBonus(ctx: Ctx, s: CombatState, c: Combatant): number {
  if (!knowsManeuver(c, "Ambush") || diceLeft(c) < 1 || isIncapacitated(c)) return 0;
  if (c.kind === "pc" ? armed(c) !== "Ambush" : !(c.kind === "companion" && diceLeft(c) >= 2)) return 0;
  if (c.kind === "pc") disarm(c);
  return spendDie(ctx, s, c, "Ambush (Stealth)");
}

/** Bait and Switch: swap places with a willing ally within 5 ft for 5 ft of movement, no opportunity attacks; one of you gains AC. */
function baitAndSwitch(ctx: Ctx, s: CombatState, c: Combatant, ally: Combatant, acTo: Combatant): void {
  c.turn.movement -= 5;
  const v = spendDie(ctx, s, c, "Bait and Switch");
  const [a, b] = [{ ...c.pos }, { ...ally.pos }];
  c.pos = b;
  ally.pos = a;
  delete c.hiddenStealth;
  delete ally.hiddenStealth;
  breakShadows(s, c, "moves");
  breakShadows(s, ally, "moves");
  acTo.ac += v;
  acTo.effects.push(`ac+${v}:bait-switch:${c.id}`);
  log(s, `${c.name} and ${ally.name} switch places; ${acTo.name} gains +${v} AC until ${c.name}'s next turn.`, "move");
  classFx(s, c, "Bait and Switch", "move", ally, "buffed", "");
  applyEnterEffects(ctx, s, c);
  if (alive(ally)) applyEnterEffects(ctx, s, ally);
}

// ---------------------------------------------------------------- hex and its invocations, talisman, tomb (PHB p.251, XGtE p.56-57)


/**
 * Hex and Hunter's Mark on an attack hit (PHB p.251 and p.251): 1d6 necrotic from the warlock's attacks on its hexed target; 1d6 of the
 * weapon's type from the ranger's weapon attacks on its marked quarry. Dice double on a crit. Returns damage dealt.
 */
export function optionCurseDamage(ctx: Ctx, s: CombatState, a: Combatant, t: Combatant, opt: AttackOption, crit: boolean, halve = false): number {
  let dealt = 0;
  if (t.effects.includes(`hex@${a.id}`) && alive(t)) dealt += rollAndApplyDamage(ctx, s, a, t, [{ dice: "1d6", type: "necrotic" }], crit, true, "Hex", { halve });
  if (opt.weapon && t.effects.includes(`mark@${a.id}`) && alive(t)) dealt += rollAndApplyDamage(ctx, s, a, t, [{ dice: "1d6", type: opt.damage[0]?.type ?? "piercing" }], crit, opt.magical, "Hunter's Mark", { halve });
  return dealt;
}

/**
 * Lays Hex or Hunter's Mark on `t` from `c` (both end with the caster's concentration). Hex also gives disadvantage on checks with one
 * ability: here the better of Strength and Dexterity, the ones a creature uses to escape or resist a grapple. PHB p.251.
 */
export function curseOn(c: Combatant, t: Combatant, kind: "hex" | "mark"): void {
  if (kind === "mark") { t.effects.push(`mark@${c.id}`); return; }
  const ab = t.abilities.str >= t.abilities.dex ? "str" : "dex";
  t.effects.push(`hex@${c.id}`, `hexcheck:${ab}@${c.id}`);
}

/** Maddening Hex (XGtE p.56): psychic damage equal to Cha mod (min 1) to the hexed target and the warlock's foes within 5 ft of it. */
function maddeningHex(ctx: Ctx, s: CombatState, c: Combatant): void {
  const t = hexTarget(s, c, 30) as Combatant;
  c.turn.bonus = false;
  const dmg = Math.max(1, abilityMod(c.abilities.cha));
  log(s, `${c.name} twists the hex on ${t.name} (Maddening Hex).`, "spell");
  const near = enemiesOf(s, c).filter((e) => e.id !== t.id && alive(e) && distance(e.pos, t.pos) <= 5);
  for (const v of [t, ...near]) if (alive(v)) applyDamage(ctx, s, v, dmg, "psychic", { magical: true, source: "Maddening Hex", by: c });
  classFx(s, c, "Maddening Hex", "strike", t, !alive(t) || t.hp <= 0 ? "killed" : "hit", "psychic");
}

/** Relentless Hex (XGtE p.57): teleport up to 30 ft to a free space you can see within 5 ft of the hexed target. */
function relentlessHex(ctx: Ctx, s: CombatState, c: Combatant): void {
  const t = hexTarget(s, c, 1000) as Combatant;
  const to = cellsBeside(s, c, t, 30)[0] as Pos;
  c.turn.bonus = false;
  c.pos = { ...to };
  breakShadows(s, c, "moves");
  log(s, `${c.name} teleports next to ${t.name} (Relentless Hex).`, "move");
  classFx(s, c, "Relentless Hex", "move", t, "buffed", "");
  applyEnterEffects(ctx, s, c);
}

/** Free cells next to `t` a creature at `from` could teleport to within `feet` and sees, nearest first. */
function cellsBeside(s: CombatState, from: Combatant, t: Combatant, feet: number): Pos[] {
  const out: Pos[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const p = { x: t.pos.x + dx, y: t.pos.y + dy };
    if ((dx === 0 && dy === 0) || p.x < 0 || p.y < 0 || p.x >= s.env.width || p.y >= s.env.height) continue;
    const props = propsAt(s.env, p);
    if (!props.passable || props.onEnter || s.combatants.some((o) => alive(o) && samePos(o.pos, p))) continue;
    if (distance(from.pos, p) > feet || !hasLineOfSight(s.env, from.pos, p)) continue;
    out.push(p);
  }
  return out.sort((a, b) => distance(from.pos, a) - distance(from.pos, b));
}

/** Rebuke of the Talisman: the warlock (wearing its talisman) is hit; its reaction deals proficiency-bonus psychic damage and pushes 10 ft. */
export function optionWhenHit(ctx: Ctx, s: CombatState, w: Combatant, attacker: Combatant): void {
  if (!hasInv(w, "rebuke-of-the-talisman") || !reactsNow(w) || attacker.side === w.side || !alive(attacker) || attacker.hp <= 0) return;
  if ((w.kind === "pc" && w.flags.includes("off:rebuke")) || distance(w.pos, attacker.pos) > 30 || !canSee(s, w, attacker)) return;
  w.turn.reaction = false;
  breakShadows(s, w, "reacts");
  log(s, `${w.name}'s talisman lashes out at ${attacker.name} (Rebuke of the Talisman).`, "spell");
  applyDamage(ctx, s, attacker, w.proficiency, "psychic", { magical: true, source: "Rebuke of the Talisman", by: w });
  if (alive(attacker) && attacker.hp > 0) { const f = pushAway(s, w.pos, attacker, 10); if (f > 0) log(s, `${attacker.name} is pushed ${f} ft.`, "move"); }
  classFx(s, w, "Rebuke of the Talisman", "strike", attacker, !alive(attacker) || attacker.hp <= 0 ? "killed" : "hit", "psychic");
}

/**
 * Tomb of Levistus: as a reaction when it takes damage that would drop it, the warlock gains 10 temporary HP per warlock level that
 * soak the hit, then is incapacitated, speed 0 and vulnerable to fire until the ice melts at the end of its next turn. Once per short rest.
 */
export function optionDamageReaction(s: CombatState, w: Combatant, dmg: number): void {
  if (!hasInv(w, "tomb-of-levistus") || (w.uses["feat:Tomb of Levistus"] ?? 0) < 1 || !reactsNow(w) || w.hp <= 0) return;
  if ((w.kind === "pc" && w.flags.includes("off:tomb")) || w.kind === "monster" || dmg < w.hp + w.temp) return;
  w.uses["feat:Tomb of Levistus"] = (w.uses["feat:Tomb of Levistus"] as number) - 1;
  w.turn.reaction = false;
  breakShadows(s, w, "reacts");
  w.temp = Math.max(w.temp, 10 * w.level);
  w.vuln.push("fire (tomb of levistus)");
  addCondition(w, { name: "incapacitated", sourceId: `${w.id}:tomb` });
  w.effects.push(currentActor(s).id === w.id ? "tomb:wait" : "tomb:melt");
  log(s, `${w.name} entombs themself in ice (Tomb of Levistus, ${w.temp} temporary HP).`, "spell");
}

/** Gift of the Protectors: a party member dropping to 0 HP (not killed outright) drops to 1 instead, once per long rest of the warlock. */
export function optionShrugOff(s: CombatState, c: Combatant): boolean {
  if (c.kind === "monster") return false;
  const w = s.combatants.find((o) => o.side === c.side && !o.dead && hasInv(o, "gift-of-the-protectors") && (o.uses["feat:Gift of the Protectors"] ?? 0) > 0);
  if (!w) return false;
  w.uses["feat:Gift of the Protectors"] = (w.uses["feat:Gift of the Protectors"] as number) - 1;
  c.hp = 1;
  log(s, `${c.name}'s name glows in ${w.name}'s Book of Shadows: they drop to 1 HP instead (Gift of the Protectors)!`, "heal");
  return true;
}

/** One with Shadows ends when the warlock moves or takes an action or a reaction. */
export function breakShadows(s: CombatState, c: Combatant, why: string): void {
  if (!c.effects.includes("one-with-shadows")) return;
  c.effects = c.effects.filter((e) => e !== "one-with-shadows");
  c.conditions = c.conditions.filter((x) => !(x.name === "invisible" && x.sourceId === `${c.id}:shadows`));
  log(s, `${c.name} ${why} and steps out of the shadows.`, "condition");
}

/** Ghostly Gaze ended: the darkvision it lent goes. */
export function optionConcentrationEnd(c: Combatant): void {
  const g = c.effects.find((e) => e.startsWith("ghostly-gaze:"));
  if (!g) return;
  c.senses = { ...c.senses, darkvision: Number(g.slice("ghostly-gaze:".length)) };
  c.effects = c.effects.filter((e) => e !== g && !e.startsWith("gaze-until:"));
}

/** Speed lost to Lance of Lethargy (10 ft per lance on the creature). */
export function optionSpeedPenalty(c: Combatant): number { return c.effects.filter((e) => e.startsWith("lance@")).length * 10; }

/** End of `c`'s turn: its Lance of Lethargy, Goading and Menacing effects from an earlier round end; its feints lapse; its Tomb of Levistus melts. */
export function optionTurnEnd(s: CombatState, c: Combatant): void {
  c.effects = c.effects.filter((e) => !e.startsWith("feint@") && !e.startsWith("feint-die@"));
  // Ghostly Gaze lasts up to 1 minute (10 rounds) of concentration (XGtE p.56).
  const gaze = tag(c, "gaze-until:");
  if (gaze !== undefined && s.round >= Number(gaze) && c.concentration?.spell === "Ghostly Gaze") endConcentration(s, c, `${c.name}'s Ghostly Gaze fades.`);
  if (c.effects.includes("tomb:melt")) meltTomb(s, c);
  else if (c.effects.includes("tomb:wait")) c.effects = c.effects.map((e) => (e === "tomb:wait" ? "tomb:melt" : e));
  for (const o of s.combatants) {
    const before = o.effects.length;
    const ending = o.effects.filter((e) => /^(lance|goaded|menaced)@/.test(e) && e.startsWith(`${e.split("@")[0]}@${c.id}:`) && Number(e.split(":")[1]) < s.round);
    if (ending.length === 0) continue;
    o.effects = o.effects.filter((e) => !ending.includes(e));
    if (ending.some((e) => e.startsWith("menaced@"))) o.conditions = o.conditions.filter((x) => !(x.name === "frightened" && x.sourceId === c.id));
    if (o.effects.length !== before && ending.some((e) => e.startsWith("lance@"))) log(s, `${o.name} shakes off the lethargy.`, "condition");
  }
  void removeCondition;
}

/** Tomb of Levistus melts: the temporary hit points, the vulnerability to fire and the incapacitation all end (XGtE p.57). */
function meltTomb(s: CombatState, c: Combatant): void {
  c.effects = c.effects.filter((e) => e !== "tomb:melt" && e !== "tomb:wait");
  c.temp = 0;
  c.vuln = c.vuln.filter((v) => v !== "fire (tomb of levistus)");
  c.conditions = c.conditions.filter((x) => x.sourceId !== `${c.id}:tomb`);
  log(s, `The ice around ${c.name} melts away.`, "condition");
}

const cloakOf = (c: Combatant): number | undefined => { const v = tag(c, "cloak-of-flies:"); return v === undefined ? undefined : Number(v); };
function endCloak(s: CombatState, c: Combatant, why: string): void {
  c.effects = c.effects.filter((e) => !e.startsWith("cloak-of-flies:"));
  log(s, `${c.name}'s cloak of flies disperses${why ? ` (${why})` : ""}.`, "condition");
}

/**
 * Start of `c`'s turn: Distracting Strike advantages it granted end; Bait and Switch AC it granted ends; a creature starting its turn
 * within 5 ft of a warlock's Cloak of Flies takes poison damage equal to the warlock's Charisma modifier (XGtE p.56, minimum 0).
 */
export function optionTurnStart(ctx: Ctx, s: CombatState, c: Combatant): void {
  for (const o of s.combatants) {
    o.effects = o.effects.filter((e) => e !== `distracted@${c.id}`);
    // Bait and Switch AC lasts until the switcher's next turn starts; a switcher who died never gets one, so it ends now.
    const ends = (x: string): boolean => {
      if (!x.startsWith("ac+") || !x.includes(":bait-switch:")) return false;
      const by = x.slice(x.indexOf(":bait-switch:") + ":bait-switch:".length);
      return by === c.id || s.combatants.find((b) => b.id === by)?.dead !== false;
    };
    for (const e of o.effects.filter(ends)) { o.ac -= acEffectBonus(e); o.effects.splice(o.effects.indexOf(e), 1); }
  }
  for (const w of s.combatants) {
    const cha = cloakOf(w);
    if (cha === undefined) continue;
    if (!alive(w) || isIncapacitated(w)) { endCloak(s, w, "incapacitated"); continue; }
    if (w.id !== c.id && alive(c) && distance(w.pos, c.pos) <= 5 && cha > 0) applyDamage(ctx, s, c, cha, "poison", { magical: true, source: `${w.name}'s Cloak of Flies`, by: w });
  }
}

// ---------------------------------------------------------------- eldritch blast invocations

/** Agonizing Blast (PHB p.110): + Cha mod to each eldritch blast beam's damage. */
export function eldritchBlastDice(c: Combatant): string {
  const cha = Number(tag(c, "agonizing:") ?? 0);
  return cha === 0 ? "1d10" : `1d10${cha > 0 ? "+" : ""}${cha}`;
}

/** Eldritch Spear (PHB p.111): eldritch blast reaches 300 feet. */
export const eldritchBlastRange = (c: Combatant, base: number): number => (hasInv(c, "eldritch-spear") ? 300 : base);

/** Pulls `t` up to `feet` straight toward `to`, stopping at walls and creatures. */
function pullToward(s: CombatState, to: Combatant, t: Combatant, feet: number): number {
  let moved = 0;
  for (let i = 0; i < Math.floor(feet / 5); i++) {
    const dx = Math.sign(to.pos.x - t.pos.x), dy = Math.sign(to.pos.y - t.pos.y);
    if (dx === 0 && dy === 0) break;
    const next = { x: t.pos.x + dx, y: t.pos.y + dy };
    if (samePos(next, to.pos) || !propsAt(s.env, next).passable || s.combatants.some((o) => o.id !== t.id && alive(o) && samePos(o.pos, next))) break;
    t.pos = next;
    moved += 5;
  }
  return moved;
}

/**
 * A beam of eldritch blast hit `t`: Repelling Blast (push up to 10 ft away), Grasp of Hadar (once per turn, pull 10 ft toward
 * you), Lance of Lethargy (once per turn, speed -10 ft until the end of your next turn). Players switch push/pull on in the
 * features menu; companions push a foe that is within 10 ft of them and pull a foe into an ally's reach.
 */
export function eldritchBlastHit(s: CombatState, c: Combatant, t: Combatant): void {
  if (!alive(t) || t.hp <= 0) return;
  if (hasInv(c, "lance-of-lethargy") && !c.flags.includes("turn:lance")) {
    c.flags.push("turn:lance");
    t.effects = t.effects.filter((e) => !e.startsWith(`lance@${c.id}:`));
    t.effects.push(`lance@${c.id}:${s.round}`);
    log(s, `${t.name} is slowed by Lance of Lethargy (-10 ft speed).`, "condition");
  }
  const allyNear = (p: { x: number; y: number }): boolean => s.combatants.some((o) => o.side === c.side && o.id !== c.id && conscious(o) && Math.max(Math.abs(o.pos.x - p.x), Math.abs(o.pos.y - p.y)) <= 1);
  if (hasInv(c, "repelling-blast")) {
    const want = c.kind === "pc" ? c.flags.includes("repel-on") : c.kind === "companion" && distance(c.pos, t.pos) <= 10 && !allyNear(t.pos);
    if (want) { const f = pushAway(s, c.pos, t, 10); if (f > 0) log(s, `${t.name} is hurled back ${f} ft (Repelling Blast).`, "move"); return; }
  }
  if (hasInv(c, "grasp-of-hadar") && !c.flags.includes("turn:grasp")) {
    let want = c.kind === "pc" && c.flags.includes("grasp-on");
    if (c.kind === "companion" && !allyNear(t.pos) && distance(c.pos, t.pos) > 15) {
      const saved = { ...t.pos };
      pullToward(s, c, t, 10);
      want = allyNear(t.pos);
      t.pos = saved;
    }
    if (want) { c.flags.push("turn:grasp"); const f = pullToward(s, c, t, 10); if (f > 0) log(s, `${t.name} is dragged ${f} ft toward ${c.name} (Grasp of Hadar).`, "move"); }
  }
}

// ---------------------------------------------------------------- feature rows

/** Feature-menu rows for class options: toggles (Eldritch Smite, Repelling Blast, Grasp of Hadar, maneuvers) and bonus actions. */
export function optionFeatureRows(s: CombatState, c: Combatant, why: (...checks: [boolean, string][]) => string | undefined): FeatureRow[] {
  const rows: FeatureRow[] = [];
  const bonusOk: [boolean, string] = [c.turn.bonus, "no bonus action left"];
  if (hasInv(c, "eldritch-smite") && c.attacks.some((a) => a.pact)) {
    const lvl = c.slots.map((n, i) => (n > 0 ? i + 1 : 0)).filter((l) => l > 0).pop();
    rows.push({ id: "opt-eldritch-smite", name: "Eldritch Smite", cost: "free", target: "none", toggle: true, on: c.flags.includes("esmite-on"), detail: `on a pact weapon hit spend a warlock slot: ${lvl ? `${1 + lvl}d8` : "no slot"} force, knock prone`, blocked: why() });
  }
  if (hasInv(c, "repelling-blast")) rows.push({ id: "opt-repelling-blast", name: "Repelling Blast", cost: "free", target: "none", toggle: true, on: c.flags.includes("repel-on"), detail: "eldritch blast hits push 10 ft away", blocked: why() });
  if (hasInv(c, "grasp-of-hadar")) rows.push({ id: "opt-grasp-of-hadar", name: "Grasp of Hadar", cost: "free", target: "none", toggle: true, on: c.flags.includes("grasp-on"), detail: "once per turn an eldritch blast hit pulls 10 ft toward you", blocked: why() });
  if (c.effects.some((e) => e.startsWith("sup-die:"))) {
    const n = diceLeft(c);
    const die = supDie(c);
    for (const m of ARMABLE) {
      if (!knowsManeuver(c, m)) continue;
      rows.push({ id: `opt-man-${m}`, name: m, cost: "free", target: "none", toggle: true, on: armed(c) === m, detail: `${m === "Precision Attack" ? "on a miss add" : "on your next hit spend"} a ${die} (${n} left)`, blocked: why([n > 0 || armed(c) === m, "no superiority dice left"]) });
    }
    const reactDetail: Record<string, string> = {
      Riposte: `when a foe misses you in melee, strike back +${die}`, Parry: `when hit in melee, reduce damage by ${die} + Dex`,
      Brace: `when a foe moves into your reach, attack it +${die}`,
    };
    for (const [m, flag] of [["Riposte", "off:riposte"], ["Parry", "off:parry"], ["Brace", "off:brace"]] as const) {
      if (knowsManeuver(c, m)) rows.push({ id: `opt-react-${m.toLowerCase()}`, name: `${m} (reaction)`, cost: "free", target: "none", toggle: true, on: !c.flags.includes(flag), detail: reactDetail[m] as string, blocked: why() });
    }
    if (knowsManeuver(c, "Bait and Switch")) {
      const ok = why([n > 0, "no superiority dice left"], [c.turn.movement >= 5, "needs 5 ft of movement"], [optionFeatureTargets(s, c, "opt-bait-self").length > 0, "no willing ally within 5 ft"]);
      rows.push({ id: "opt-bait-self", name: "Bait and Switch (you gain AC)", cost: "free", target: "ally", detail: `swap places with an ally within 5 ft for 5 ft of movement; you gain +${die} AC until your next turn (${n} left)`, blocked: ok });
      rows.push({ id: "opt-bait-ally", name: "Bait and Switch (ally gains AC)", cost: "free", target: "ally", detail: `swap places with an ally within 5 ft for 5 ft of movement; the ally gains +${die} AC until your next turn (${n} left)`, blocked: ok });
    }
    if (knowsManeuver(c, "Commander's Strike")) {
      const to = c.flags.find((f) => f.startsWith("cmd:"))?.slice(4);
      rows.push({ id: "opt-commander", name: "Commander's Strike", cost: "free", target: "ally", toggle: true, on: to !== undefined, detail: `on your next Attack action give up one attack and your bonus action: an ally strikes with its reaction +${die}${to ? ` (ready: ${s.combatants.find((o) => o.id === to)?.name ?? "?"})` : ""} (${n} left)`, blocked: why([c.turn.action, "decide before the Attack action"], bonusOk, [n > 0 || to !== undefined, "no superiority dice left"]) });
    }
    if (knowsManeuver(c, "Feinting Attack")) rows.push({ id: "opt-feint", name: "Feinting Attack", cost: "bonus", target: "foe", detail: `adv. on your next attack this turn vs a foe within 5 ft, +${die} damage (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
    if (knowsManeuver(c, "Rally")) rows.push({ id: "opt-rally", name: "Rally", cost: "bonus", target: "ally", detail: `an ally gains ${die} + Cha temporary HP (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
    if (knowsManeuver(c, "Quick Toss") && thrownOption(c)) rows.push({ id: "opt-quick-toss", name: `Quick Toss (${(thrownOption(c) as AttackOption).name})`, cost: "bonus", target: "foe", detail: `thrown weapon attack, +${die} damage on a hit (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
  }
  rows.push(...invocationRows(s, c, why));
  if (hasCondition(c, "grappled")) rows.push({ id: "opt-escape", name: "Escape grapple", cost: "action", target: "none", detail: `Athletics or Acrobatics against ${grapplerOf(s, c)?.name ?? "the grapple"}`, blocked: why([c.turn.action, "no action left"]) });
  return rows;
}

const pool = (c: Combatant, name: string): number => c.uses[`feat:${name}`] ?? 0;
const hexTarget = (s: CombatState, c: Combatant, feet: number): Combatant | undefined =>
  s.combatants.find((o) => alive(o) && o.hp > 0 && o.effects.includes(`hex@${c.id}`) && distance(c.pos, o.pos) <= feet && canSee(s, c, o));
/** The Hex or Hunter's Mark the caster holds whose creature is down: it may be moved to a new one with a bonus action (PHB p.251). */
const curseToMove = (s: CombatState, c: Combatant): "hex" | "mark" | undefined => {
  const spell = c.concentration?.spell.toLowerCase();
  const kind = spell === "hex" ? "hex" : spell === "hunter's mark" ? "mark" : undefined;
  if (!kind) return undefined;
  const held = s.combatants.some((o) => alive(o) && o.hp > 0 && o.effects.includes(`${kind}@${c.id}`));
  return held ? undefined : kind;
};

/** Rows for invocations used in a fight (XGtE p.56-57, Tasha's p.71) and moving a Hex or Hunter's Mark. */
function invocationRows(s: CombatState, c: Combatant, why: (...checks: [boolean, string][]) => string | undefined): FeatureRow[] {
  const rows: FeatureRow[] = [];
  const bonusOk: [boolean, string] = [c.turn.bonus, "no bonus action left"];
  const actionOk: [boolean, string] = [c.turn.action, "no action left"];
  const cha = Math.max(1, abilityMod(c.abilities.cha));
  if (hasInv(c, "maddening-hex")) rows.push({ id: "opt-maddening-hex", name: "Maddening Hex", cost: "bonus", target: "none", detail: `${cha} psychic to your hexed target and foes within 5 ft of it`, blocked: why(bonusOk, [hexTarget(s, c, 30) !== undefined, "no hexed creature you can see within 30 ft"]) });
  if (hasInv(c, "relentless-hex")) {
    const t = hexTarget(s, c, 1000);
    rows.push({ id: "opt-relentless-hex", name: "Relentless Hex", cost: "bonus", target: "none", detail: "teleport up to 30 ft next to your hexed target", blocked: why(bonusOk, [t !== undefined, "no hexed creature you can see"], [t !== undefined && cellsBeside(s, c, t, 30).length > 0, "no free space you can see next to it within 30 ft"]) });
  }
  if (hasInv(c, "cloak-of-flies")) {
    if (cloakOf(c) !== undefined) rows.push({ id: "opt-cloak-of-flies", name: "Dismiss Cloak of Flies", cost: "bonus", target: "none", detail: "the swarm disperses", blocked: why(bonusOk) });
    else rows.push({ id: "opt-cloak-of-flies", name: "Cloak of Flies", cost: "bonus", target: "none", detail: `5 ft aura: creatures starting their turn in it take ${Math.max(0, abilityMod(c.abilities.cha))} poison (${pool(c, "Cloak of Flies")} left)`, blocked: why(bonusOk, [pool(c, "Cloak of Flies") > 0, "used; returns on a short rest"]) });
  }
  if (hasInv(c, "ghostly-gaze")) rows.push({ id: "opt-ghostly-gaze", name: "Ghostly Gaze", cost: "action", target: "none", detail: `darkvision 30 ft while concentrating${c.concentration ? ` (ends ${c.concentration.spell})` : ""} (${pool(c, "Ghostly Gaze")} left)`, blocked: why(actionOk, [pool(c, "Ghostly Gaze") > 0, "used; returns on a short rest"]) });
  if (hasInv(c, "one-with-shadows")) rows.push({ id: "opt-one-with-shadows", name: "One with Shadows", cost: "action", target: "none", detail: "become invisible until you move, act or react", blocked: why(actionOk, [lightAt(lightField(s), c.pos) !== "bright", "you are in bright light"], [!c.effects.includes("one-with-shadows"), "already in the shadows"]) });
  if (hasInv(c, "tomb-of-levistus")) rows.push({ id: "opt-react-tomb", name: "Tomb of Levistus (reaction)", cost: "free", target: "none", toggle: true, on: !c.flags.includes("off:tomb"), detail: `when damage would drop you, encase yourself in ice: ${10 * c.level} temporary HP (${pool(c, "Tomb of Levistus")} left)`, blocked: why() });
  if (hasInv(c, "rebuke-of-the-talisman")) rows.push({ id: "opt-react-rebuke", name: "Rebuke of the Talisman (reaction)", cost: "free", target: "none", toggle: true, on: !c.flags.includes("off:rebuke"), detail: `when hit, ${c.proficiency} psychic to the attacker and push it 10 ft`, blocked: why() });
  const curse = curseToMove(s, c);
  if (curse) rows.push({ id: "opt-move-curse", name: `Move ${curse === "hex" ? "Hex" : "Hunter's Mark"}`, cost: "bonus", target: "foe", detail: "curse a new creature within 90 ft", blocked: why(bonusOk) });
  return rows;
}

/** The creature grappling `c` (the first grapple), if it is still in the fight. */
const grapplerOf = (s: CombatState, c: Combatant): Combatant | undefined => {
  const src = c.conditions.find((x) => x.name === "grappled")?.sourceId;
  return s.combatants.find((o) => o.id === src);
};

/**
 * Escape a grapple with an action (PHB p.195): Athletics or Acrobatics against the grappler's Athletics, or against the escape DC a
 * monster's grapple names. Success ends that grapple. Returns whether it escaped.
 */
export function escapeGrapple(ctx: Ctx, s: CombatState, c: Combatant): boolean {
  const cond = c.conditions.find((x) => x.name === "grappled");
  if (!cond) return false;
  c.turn.action = false;
  breakShadows(s, c, "acts");
  const g = s.combatants.find((o) => o.id === cond.sourceId);
  const dcTag = g ? c.effects.find((e) => e.startsWith("escape-dc:") && e.endsWith(`@${g.id}`)) : undefined;
  let free: boolean;
  if (dcTag || !g) {
    const dc = dcTag ? Number(dcTag.slice("escape-dc:".length).split("@")[0]) : 10;
    free = contest(ctx, s, c, ["athletics", "acrobatics"], undefined, [], 0, dc);
  } else free = contest(ctx, s, c, ["athletics", "acrobatics"], g, ["athletics"], 0);
  if (free) {
    c.conditions = c.conditions.filter((x) => x !== cond);
    if (g) c.effects = c.effects.filter((e) => !(e.startsWith("escape-dc:") && e.endsWith(`@${g.id}`)));
    log(s, `${c.name} breaks free of ${g?.name ?? "the grapple"}.`, "condition");
  } else log(s, `${c.name} fails to break free.`, "info");
  return free;
}

const thrownOption = (c: Combatant): AttackOption | undefined => c.attacks.find((a) => a.kind === "attack" && a.weapon && a.melee && a.ranged && !a.offHand);

/** Creatures an option row can be used on. */
export function optionFeatureTargets(s: CombatState, c: Combatant, id: string): Combatant[] {
  if (id === "opt-feint") return enemiesOf(s, c).filter((e) => conscious(e) && distance(c.pos, e.pos) <= 5 && canSee(s, c, e));
  if (id === "opt-rally") return s.combatants.filter((o) => o.side === c.side && o.id !== c.id && alive(o) && canSee(s, o, c));
  if (id === "opt-quick-toss") { const o = thrownOption(c); return o ? enemiesOf(s, c).filter((e) => alive(e) && attackBlockedReason(s, c, e, o) === null) : []; }
  if (id === "opt-bait-self" || id === "opt-bait-ally") return s.combatants.filter((o) => o.side === c.side && o.id !== c.id && alive(o) && !isIncapacitated(o) && distance(c.pos, o.pos) <= 5);
  if (id === "opt-commander") return s.combatants.filter((o) => o.side === c.side && o.id !== c.id && reactsNow(o) && (canSee(s, o, c) || !hasCondition(o, "deafened")) && o.attacks.some((a) => a.kind === "attack" && a.weapon && !a.offHand));
  if (id === "opt-move-curse") return enemiesOf(s, c).filter((e) => alive(e) && e.hp > 0 && distance(c.pos, e.pos) <= 90 && canSee(s, c, e));
  return [];
}

/** Uses an option row (the caller already checked it exists, is unblocked and the target is legal). */
export function useOptionFeature(ctx: Ctx, s: CombatState, c: Combatant, id: string, targetId: string | undefined): void {
  const toggle = (f: string): void => { if (c.flags.includes(f)) c.flags = c.flags.filter((x) => x !== f); else c.flags.push(f); };
  const target = targetId ? byId(s, targetId) : undefined;
  if (id === "opt-eldritch-smite") { toggle("esmite-on"); log(s, `Eldritch Smite ${c.flags.includes("esmite-on") ? "on" : "off"}.`, "system"); return; }
  if (id === "opt-repelling-blast") { toggle("repel-on"); log(s, `Repelling Blast ${c.flags.includes("repel-on") ? "on" : "off"}.`, "system"); return; }
  if (id === "opt-grasp-of-hadar") { toggle("grasp-on"); log(s, `Grasp of Hadar ${c.flags.includes("grasp-on") ? "on" : "off"}.`, "system"); return; }
  if (id.startsWith("opt-man-")) {
    const m = id.slice(8);
    const was = armed(c) === m;
    disarm(c);
    if (!was) c.flags.push(manFlag(m));
    log(s, `${m} ${was ? "off" : "readied for your next attack"}.`, "system");
    return;
  }
  if (id === "opt-react-riposte") { toggle("off:riposte"); log(s, `Riposte ${c.flags.includes("off:riposte") ? "off" : "on"}.`, "system"); return; }
  if (id === "opt-react-parry") { toggle("off:parry"); log(s, `Parry ${c.flags.includes("off:parry") ? "off" : "on"}.`, "system"); return; }
  if (id === "opt-react-brace") { toggle("off:brace"); log(s, `Brace ${c.flags.includes("off:brace") ? "off" : "on"}.`, "system"); return; }
  if (id === "opt-react-tomb") { toggle("off:tomb"); log(s, `Tomb of Levistus ${c.flags.includes("off:tomb") ? "off" : "on"}.`, "system"); return; }
  if (id === "opt-react-rebuke") { toggle("off:rebuke"); log(s, `Rebuke of the Talisman ${c.flags.includes("off:rebuke") ? "off" : "on"}.`, "system"); return; }
  if (id === "opt-escape") { escapeGrapple(ctx, s, c); return; }
  if (id === "opt-maddening-hex") { maddeningHex(ctx, s, c); return; }
  if (id === "opt-relentless-hex") { relentlessHex(ctx, s, c); return; }
  if (id === "opt-cloak-of-flies") {
    c.turn.bonus = false;
    if (cloakOf(c) !== undefined) { endCloak(s, c, "dismissed"); return; }
    c.uses["feat:Cloak of Flies"] = pool(c, "Cloak of Flies") - 1;
    c.effects.push(`cloak-of-flies:${Math.max(0, abilityMod(c.abilities.cha))}`);
    log(s, `A buzzing swarm of flies wreathes ${c.name} (Cloak of Flies).`, "spell");
    classFx(s, c, "Cloak of Flies", "buff", c, "buffed", "poison");
    return;
  }
  if (id === "opt-ghostly-gaze") {
    c.turn.action = false;
    breakShadows(s, c, "acts");
    c.uses["feat:Ghostly Gaze"] = pool(c, "Ghostly Gaze") - 1;
    if (c.concentration) endConcentration(s, c);
    c.effects.push(`ghostly-gaze:${c.senses.darkvision}`, `gaze-until:${s.round + 10}`);
    c.senses = { ...c.senses, darkvision: Math.max(c.senses.darkvision, 30) };
    c.concentration = { spell: "Ghostly Gaze", targets: [] };
    log(s, `${c.name}'s eyes turn ghostly (Ghostly Gaze: darkvision 30 ft).`, "spell");
    classFx(s, c, "Ghostly Gaze", "buff", c, "buffed", "");
    return;
  }
  if (id === "opt-one-with-shadows") {
    c.turn.action = false;
    addCondition(c, { name: "invisible", sourceId: `${c.id}:shadows` });
    c.effects.push("one-with-shadows");
    log(s, `${c.name} melts into the shadows (One with Shadows).`, "condition");
    classFx(s, c, "One with Shadows", "buff", c, "buffed", "");
    return;
  }
  const t = target as Combatant;
  if (id === "opt-bait-self" || id === "opt-bait-ally") { baitAndSwitch(ctx, s, c, t, id === "opt-bait-self" ? c : t); return; }
  if (id === "opt-commander") {
    const was = c.flags.includes(`cmd:${t.id}`);
    c.flags = c.flags.filter((f) => !f.startsWith("cmd:"));
    if (!was) c.flags.push(`cmd:${t.id}`);
    log(s, was ? "Commander's Strike off." : `Commander's Strike readied: ${t.name} will strike when you take the Attack action.`, "system");
    return;
  }
  if (id === "opt-move-curse") {
    const kind = curseToMove(s, c) as "hex" | "mark";
    c.turn.bonus = false;
    curseOn(c, t, kind);
    c.concentration?.targets.push(t.id);
    log(s, `${c.name} moves ${kind === "hex" ? "Hex" : "Hunter's Mark"} to ${t.name}.`, "spell");
    return;
  }
  if (id === "opt-feint") {
    c.turn.bonus = false;
    const v = spendDie(ctx, s, c, "Feinting Attack");
    c.effects.push(`feint@${t.id}`, `feint-die@${t.id}:${v}`);
    log(s, `${c.name} feints at ${t.name}.`, "info");
    classFx(s, c, "Feinting Attack", "buff", t, "buffed", "");
    return;
  }
  if (id === "opt-rally") {
    c.turn.bonus = false;
    const v = spendDie(ctx, s, c, "Rally") + abilityMod(c.abilities.cha);
    if (v > t.temp) t.temp = Math.max(0, v);
    log(s, `${c.name} rallies ${t.name} (${Math.max(0, v)} temporary HP).`, "heal");
    classFx(s, c, "Rally", "buff", t, "buffed", "");
    return;
  }
  if (id === "opt-quick-toss") {
    c.turn.bonus = false;
    const v = spendDie(ctx, s, c, "Quick Toss");
    const o = thrownOption(c) as AttackOption;
    c.effects.push(`sup-bonus:${v}:Quick Toss`);
    resolveAttack(ctx, s, c, t, { ...o, melee: false });
    c.effects = c.effects.filter((e) => !e.startsWith("sup-bonus:"));
    return;
  }
  throw new Error(`unknown option ${id}`);
}

/**
 * Companion use of bonus-action maneuvers after acting: Rally a badly hurt ally, else Quick Toss at a foe, else nothing (a feint must
 * come before the attack and is used in aiFeaturesBefore). Returns true when it spent the bonus action.
 */
export function aiOptionBonus(ctx: Ctx, s: CombatState, c: Combatant): boolean {
  if (c.kind !== "companion" || !c.turn.bonus || isIncapacitated(c)) return false;
  if (aiInvocationBonus(ctx, s, c)) return true;
  if (diceLeft(c) < 1) return false;
  if (knowsManeuver(c, "Rally")) {
    const hurt = optionFeatureTargets(s, c, "opt-rally").filter((a) => a.hp > 0 && a.hp <= a.maxHp * 0.4 && a.temp === 0).sort((a, b) => a.hp - b.hp)[0];
    if (hurt) { useOptionFeature(ctx, s, c, "opt-rally", hurt.id); return true; }
  }
  if (knowsManeuver(c, "Quick Toss") && diceLeft(c) >= 2) {
    const t = optionFeatureTargets(s, c, "opt-quick-toss").sort((a, b) => a.hp - b.hp)[0];
    if (t) { useOptionFeature(ctx, s, c, "opt-quick-toss", t.id); return true; }
  }
  return false;
}

/**
 * Companion warlock bonus actions: move a Hex or Hunter's Mark whose creature fell, Maddening Hex when it reaches the hexed foe,
 * Cloak of Flies when foes and no friends stand next to it. Returns true when it spent the bonus action.
 */
function aiInvocationBonus(ctx: Ctx, s: CombatState, c: Combatant): boolean {
  if (curseToMove(s, c)) {
    const t = optionFeatureTargets(s, c, "opt-move-curse").sort((a, b) => b.hp - a.hp)[0];
    if (t) { useOptionFeature(ctx, s, c, "opt-move-curse", t.id); return true; }
  }
  if (hasInv(c, "maddening-hex") && hexTarget(s, c, 30)) { useOptionFeature(ctx, s, c, "opt-maddening-hex", undefined); return true; }
  if (hasInv(c, "cloak-of-flies") && cloakOf(c) === undefined && pool(c, "Cloak of Flies") > 0 && abilityMod(c.abilities.cha) > 0) {
    const next = (o: Combatant): boolean => o.id !== c.id && alive(o) && distance(o.pos, c.pos) <= 5;
    if (enemiesOf(s, c).some((e) => next(e) && e.hp > 0) && !s.combatants.some((o) => o.side === c.side && next(o))) { useOptionFeature(ctx, s, c, "opt-cloak-of-flies", undefined); return true; }
  }
  return false;
}

/** Companion feint before its Attack action when a foe is already within 5 ft. */
export function aiOptionFeint(ctx: Ctx, s: CombatState, c: Combatant): void {
  if (c.kind !== "companion" || !c.turn.bonus || !c.turn.action || diceLeft(c) < 2 || !knowsManeuver(c, "Feinting Attack") || isIncapacitated(c)) return;
  const t = optionFeatureTargets(s, c, "opt-feint").sort((a, b) => b.hp - a.hp)[0];
  if (t && t.hp >= 15) useOptionFeature(ctx, s, c, "opt-feint", t.id);
}
