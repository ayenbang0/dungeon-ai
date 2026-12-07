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
  type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, alive, applyDamage, attackBlockedReason, byId, canSee, conscious,
  distance, enemiesOf, hasCondition, isIncapacitated, log, pushAway, removeCondition, resolveAttack, rollSave,
} from "./combat.js";
import { parseDice, roll } from "./dice.js";
import { propsAt, samePos } from "./environment.js";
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
export const ON_HIT_MANEUVERS = ["Trip Attack", "Menacing Attack", "Pushing Attack", "Goading Attack", "Distracting Strike", "Sweeping Attack", "Disarming Attack"] as const;
const ARMABLE = [...ON_HIT_MANEUVERS, "Precision Attack"] as const;
const manFlag = (name: string): string => `man:${name}`;
const armed = (c: Combatant): string | undefined => c.flags.find((f) => f.startsWith("man:"))?.slice(4);
const disarm = (c: Combatant): void => { c.flags = c.flags.filter((f) => !f.startsWith("man:")); };

/** Which on-hit maneuver a companion uses on `t` (undefined: keep the die). */
function aiManeuver(s: CombatState, a: Combatant, t: Combatant, opt: AttackOption): string | undefined {
  if (diceLeft(a) < 1 || t.hp <= 4) return undefined;
  const melee = opt.melee && distance(a.pos, t.pos) <= opt.reach;
  const allyNear = s.combatants.some((o) => o.side === a.side && o.id !== a.id && conscious(o) && distance(o.pos, t.pos) <= 5);
  const k = (n: string): boolean => knowsManeuver(a, n);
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
    applyDamage(ctx, s, other, v, dmgType, { magical: opt.magical, source: "Sweeping Attack" });
    classFx(s, a, "Sweeping Attack", "strike", other, !alive(other) || other.hp <= 0 ? "killed" : "hit", dmgType.toLowerCase());
    return 0;
  }
  const v = spendDie(ctx, s, a, name);
  const dealt = applyDamage(ctx, s, t, v, dmgType, { crit: false, magical: opt.magical, source: name });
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
  if (feintDie > 0 && alive(t)) extra += applyDamage(ctx, s, t, feintDie, opt.damage[0]?.type ?? "bludgeoning", { magical: opt.magical, source: "Feinting Attack" });
  // A die already spent on this attack (Riposte, Quick Toss): add it; only one maneuver per attack (PHB p.74).
  const bonus = a.effects.find((e) => e.startsWith("sup-bonus:"));
  if (bonus && alive(t)) {
    a.effects = a.effects.filter((e) => e !== bonus);
    const [, v, src] = bonus.split(":");
    extra += applyDamage(ctx, s, t, Number(v), opt.damage[0]?.type ?? "bludgeoning", { magical: opt.magical, source: src ?? "maneuver" });
  }
  if (opt.pact && alive(t) && t.hp > 0) extra += eldritchSmite(ctx, s, a, t, crit);
  if (bonus || !opt.weapon || !alive(t) || diceLeft(a) < 1) return extra;
  let man: string | undefined;
  if (a.kind === "pc") { const m = armed(a); if (m && (ON_HIT_MANEUVERS as readonly string[]).includes(m)) { man = m; disarm(a); } }
  else if (a.kind === "companion") man = aiManeuver(s, a, t, opt);
  if (man && knowsManeuver(a, man)) extra += onHitManeuver(ctx, s, a, t, opt, man, crit, total);
  return extra;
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
  const dealt = applyDamage(ctx, s, t, r.total, "force", { crit, magical: true, source: "Eldritch Smite" });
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

/** Speed lost to Lance of Lethargy (10 ft per lance on the creature). */
export function optionSpeedPenalty(c: Combatant): number { return c.effects.filter((e) => e.startsWith("lance@")).length * 10; }

/** End of `c`'s turn: its Lance of Lethargy, Goading and Menacing effects from an earlier round end; its feints lapse. */
export function optionTurnEnd(s: CombatState, c: Combatant): void {
  c.effects = c.effects.filter((e) => !e.startsWith("feint@") && !e.startsWith("feint-die@"));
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

/** Start of `c`'s turn: Distracting Strike advantages it granted end. */
export function optionTurnStart(s: CombatState, c: Combatant): void {
  for (const o of s.combatants) o.effects = o.effects.filter((e) => e !== `distracted@${c.id}`);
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
    for (const [m, flag] of [["Riposte", "off:riposte"], ["Parry", "off:parry"]] as const) {
      if (knowsManeuver(c, m)) rows.push({ id: `opt-react-${m.toLowerCase()}`, name: `${m} (reaction)`, cost: "free", target: "none", toggle: true, on: !c.flags.includes(flag), detail: m === "Riposte" ? `when a foe misses you in melee, strike back +${die}` : `when hit in melee, reduce damage by ${die} + Dex`, blocked: why() });
    }
    if (knowsManeuver(c, "Feinting Attack")) rows.push({ id: "opt-feint", name: "Feinting Attack", cost: "bonus", target: "foe", detail: `adv. on your next attack this turn vs a foe within 5 ft, +${die} damage (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
    if (knowsManeuver(c, "Rally")) rows.push({ id: "opt-rally", name: "Rally", cost: "bonus", target: "ally", detail: `an ally gains ${die} + Cha temporary HP (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
    if (knowsManeuver(c, "Quick Toss") && thrownOption(c)) rows.push({ id: "opt-quick-toss", name: `Quick Toss (${(thrownOption(c) as AttackOption).name})`, cost: "bonus", target: "foe", detail: `thrown weapon attack, +${die} damage on a hit (${n} left)`, blocked: why(bonusOk, [n > 0, "no superiority dice left"]) });
  }
  void s;
  return rows;
}

const thrownOption = (c: Combatant): AttackOption | undefined => c.attacks.find((a) => a.kind === "attack" && a.weapon && a.melee && a.ranged && !a.offHand);

/** Creatures an option row can be used on. */
export function optionFeatureTargets(s: CombatState, c: Combatant, id: string): Combatant[] {
  if (id === "opt-feint") return enemiesOf(s, c).filter((e) => conscious(e) && distance(c.pos, e.pos) <= 5 && canSee(s, c, e));
  if (id === "opt-rally") return s.combatants.filter((o) => o.side === c.side && o.id !== c.id && alive(o) && canSee(s, o, c));
  if (id === "opt-quick-toss") { const o = thrownOption(c); return o ? enemiesOf(s, c).filter((e) => alive(e) && attackBlockedReason(s, c, e, o) === null) : []; }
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
  const t = target as Combatant;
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
  if (c.kind !== "companion" || !c.turn.bonus || diceLeft(c) < 1 || isIncapacitated(c)) return false;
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

/** Companion feint before its Attack action when a foe is already within 5 ft. */
export function aiOptionFeint(ctx: Ctx, s: CombatState, c: Combatant): void {
  if (c.kind !== "companion" || !c.turn.bonus || !c.turn.action || diceLeft(c) < 2 || !knowsManeuver(c, "Feinting Attack") || isIncapacitated(c)) return;
  const t = optionFeatureTargets(s, c, "opt-feint").sort((a, b) => b.hp - a.hp)[0];
  if (t && t.hp >= 15) useOptionFeature(ctx, s, c, "opt-feint", t.id);
}
