/**
 * Monster "save" actions (breath weapons, gazes, songs, poison clouds) and legendary actions: the abilities that are not a plain
 * attack roll and not a spell. One job: resolve a `kind: "save"` AttackOption or a legendary action against the battlefield.
 */
import type { Ability } from "../data/schema.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, CONDITIONS, type ConditionName, addCondition, alive, applyDamage, assertTurn, byId,
  conscious, isIncapacitated, isRechargeRoll, log, perDayCount, resolveAttack, rollSave, saveDamage,
} from "./combat.js";
import { parseDice, roll } from "./dice.js";
import { type Pos, areaCells, distanceFeet, hasLineOfSight, inBounds, posKey, samePos } from "./environment.js";
import { emitFx } from "./fx.js";
import { hashSeed } from "./rng.js";

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };

/** Why a limited-use / recharge ability cannot be used now, or null when it can. */
export function limitedUseBlock(c: Combatant, opt: AttackOption): string | null {
  if (isRechargeRoll(opt.recharge)) return (c.uses[`recharge:${opt.name}`] ?? 1) > 0 ? null : `${opt.name} is not recharged`;
  if (opt.recharge) {
    const left = c.uses[`limited:${opt.name}`] ?? perDayCount(opt.recharge);
    return left > 0 ? null : `${opt.name} has no uses left`;
  }
  return null;
}

/** Spends one use of a limited-use / recharge ability. Pre: `limitedUseBlock` returned null. */
function spendLimitedUse(c: Combatant, opt: AttackOption): void {
  if (isRechargeRoll(opt.recharge)) c.uses[`recharge:${opt.name}`] = 0;
  else if (opt.recharge) c.uses[`limited:${opt.name}`] = (c.uses[`limited:${opt.name}`] ?? perDayCount(opt.recharge)) - 1;
}

/** Cells and creatures a save ability would hit when aimed at `aim`. Throws when the aim is illegal (no point, out of the arena). */
export function saveAbilityTargets(s: CombatState, c: Combatant, opt: AttackOption, aim: Pos): { cells: Pos[]; targets: Combatant[]; origin: Pos } {
  need(opt.kind === "save" && opt.save !== undefined, `${opt.name} is not a save ability`);
  need(inBounds(s.env, aim), "aim point outside the battlefield");
  const sv = opt.save as NonNullable<AttackOption["save"]>;
  if (sv.shape === undefined || sv.areaFeet === undefined) {
    const t = s.combatants.find((x) => alive(x) && x.id !== c.id && samePos(x.pos, aim));
    need(t !== undefined, `${opt.name} needs a creature at the aimed cell`);
    const target = t as Combatant;
    need(distanceFeet(c.pos, target.pos) <= opt.rangeNormal, `${target.name} is out of range of ${opt.name}`);
    return { cells: [aim], targets: [target], origin: c.pos };
  }
  const burst = sv.shape === "sphere" || sv.shape === "cube";
  const origin = burst && !samePos(aim, c.pos) ? aim : c.pos;
  if (burst && !samePos(origin, c.pos)) need(hasLineOfSight(s.env, c.pos, origin), "no line of sight to the burst centre");
  else need(!samePos(aim, c.pos) || burst, `${opt.name} needs a direction`);
  const cells = areaCells(s.env, sv.shape, origin, aim, sv.areaFeet);
  const keys = new Set(cells.map(posKey));
  const targets = s.combatants.filter((x) => alive(x) && x.id !== c.id && keys.has(posKey(x.pos)) && hasLineOfSight(s.env, origin, x.pos));
  return { cells, targets, origin };
}

/** Conditions named in an effect text, in rules order ("be blinded for 1 minute" → ["blinded"]). */
export function conditionsInText(text: string): ConditionName[] {
  const t = text.toLowerCase();
  return CONDITIONS.filter((n) => t.includes(n));
}

/**
 * Uses a monster/companion save ability (breath weapon etc.) as an action: damage rolled once, each creature in the area saves,
 * conditions named in the effect text apply on a failed save. Pre: it is `c`'s turn, the action is unspent, the ability is
 * recharged / has uses left. Throws otherwise. Post: action spent, one use spent, returns the affected combatant ids.
 */
export function useSaveAbility(ctx: Ctx, s: CombatState, c: Combatant, optionName: string, aim: Pos): string[] {
  assertTurn(s, c);
  need(c.turn.action, "no action left");
  need(!isIncapacitated(c), `${c.name} cannot act`);
  const opt = c.attacks.find((a) => a.name === optionName);
  need(opt !== undefined, `${c.name} has no ability "${optionName}"`);
  const o = opt as AttackOption;
  const block = limitedUseBlock(c, o);
  need(block === null, block ?? "");
  const { targets, origin, cells } = saveAbilityTargets(s, c, o, aim);
  const sv = o.save as NonNullable<AttackOption["save"]>;
  c.turn.action = false;
  delete c.hiddenStealth;
  spendLimitedUse(c, o);
  log(s, `${c.name} uses ${o.name}${targets.length === 0 ? " but catches nothing" : ""}.`, "spell");
  const rolled = o.damage.map((d) => ({ type: d.type, dice: d.dice, result: roll(d.dice, ctx.rng) }));
  const conds = conditionsInText(o.extra ?? "");
  const repeats = /repeat/i.test(o.extra ?? "");
  const saved = new Map<string, boolean>();
  for (const t of targets) {
    const r = rollSave(ctx, s, t, sv.ability as Ability, sv.dc, { magic: o.magical, coverFrom: origin, label: `${t.name} ${sv.ability.toUpperCase()} save vs ${o.name}`, against: [...conds, ...rolled.map((d) => d.type)] });
    saved.set(t.id, r.success);
    for (const d of rolled) {
      const amount = saveDamage(t, sv.ability as Ability, r.success, d.result.total, sv.halfOnSave);
      if (amount <= 0) continue;
      const sides = parseDice(d.dice).sides;
      log(s, `${o.name} deals ${amount} ${d.type} to ${t.name}.`, "damage", sides > 0 ? [{ kind: "damage", label: `${o.name} ${d.type}`, sides, dice: [...d.result.rolls], kept: [...d.result.rolls], modifier: d.result.modifier, total: d.result.total, outcome: "info" }] : undefined);
      applyDamage(ctx, s, t, amount, d.type, { magical: o.magical, source: o.name, by: c });
    }
    if (!r.success && alive(t)) for (const name of conds) {
      if (addCondition(t, { name, sourceId: c.id, ...(repeats ? { saveEnd: { ability: sv.ability as Ability, dc: sv.dc } } : {}) })) log(s, `${t.name} is ${name}.`, "condition");
    }
  }
  const dmgType = (o.damage[0]?.type ?? "").toLowerCase();
  emitFx({
    kind: "ability", name: o.name, source: c.kind === "monster" ? "monster" : "racial", category: /breath|cone|line|spew|spit|blast/i.test(o.name) || cells.length > 1 ? "breath" : "other",
    from: { ...c.pos }, to: { ...aim }, cells: cells.map((p) => ({ ...p })), damageType: dmgType, seed: hashSeed(`${o.name}|${s.round}|${c.id}`),
    impacts: targets.map((t) => ({ pos: { ...t.pos }, outcome: !alive(t) ? "killed" : saved.get(t.id) ? "saved" : "failed-save" })),
  });
  return targets.map((t) => t.id);
}

// ---------------------------------------------------------------- legendary actions

/** A legendary action the monster could take now: the attack option it maps to and its cost. */
export interface LegendaryChoice { name: string; cost: number; option?: AttackOption }

/** Legendary actions of `c` it can afford right now. Empty for non-legendary creatures, the incapacitated, and when none is left. */
export function legendaryChoices(ctx: Ctx, c: Combatant): LegendaryChoice[] {
  const left = c.uses["legendary"] ?? 0;
  if (c.kind !== "monster" || left <= 0 || !conscious(c) || isIncapacitated(c)) return [];
  const m = ctx.data.monsters.find(c.ref);
  if (!m?.legendary) return [];
  return m.legendary.actions.filter((a) => (a.cost ?? 1) <= left).map((a) => {
    const option = c.attacks.find((o) => o.kind === "attack" && o.name === a.name) ?? c.attacks.find((o) => o.kind === "attack" && a.text.toLowerCase().includes(o.name.toLowerCase()));
    return { name: a.name, cost: a.cost ?? 1, ...(option ? { option } : {}) };
  });
}

/**
 * Takes one legendary action at the end of another creature's turn. Attack-mapped actions strike `targetId`; others (Detect, Move,
 * Wing Attack...) are narrated for the GM. Pre: `legendaryChoices` includes `name`; not the actor's own turn. Post: cost spent.
 */
export function takeLegendaryAction(ctx: Ctx, s: CombatState, c: Combatant, name: string, targetId?: string): void {
  const choice = legendaryChoices(ctx, c).find((x) => x.name === name);
  need(choice !== undefined, `${c.name} cannot take legendary action "${name}" now`);
  const ch = choice as LegendaryChoice;
  c.uses["legendary"] = (c.uses["legendary"] ?? 0) - ch.cost;
  log(s, `${c.name} takes a legendary action: ${ch.name}.`, "info");
  if (ch.option && targetId) resolveAttack(ctx, s, c, byId(s, targetId), ch.option);
}
