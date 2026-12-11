/**
 * Arcane Archer (XGtE p.28-30). Arcane Archer Lore is skills and a utility cantrip (not a fight matter).
 *
 * - Arcane Shot (3rd): twice per short rest, once per turn, when an arrow from a shortbow or longbow fired as part of the Attack
 *   action hits, one known option is applied to it (decided on the hit; Piercing Arrow replaces the attack roll). Save DC 8 +
 *   proficiency + Intelligence. The options' extra dice become 4d6 (2d6 for Piercing) at 18th level.
 *   Bursting Arrow: 2d6 force to the target and every other creature within 10 ft of it.
 *   Enfeebling Arrow: +2d6 necrotic; Constitution save or its weapon attacks deal half damage until the start of the archer's next turn.
 *   Grasping Arrow: +2d6 poison, speed -10 ft, and 2d6 slashing the first time on each turn it moves without teleporting; lasts
 *   1 minute or until the archer uses the option again.
 *   Beguiling Arrow: +2d6 psychic; Wisdom save or charmed by an ally of the archer within 30 ft of it until the start of the archer's
 *   next turn, ending early if that ally attacks it, damages it or forces it to save.
 *   Banishing Arrow: Charisma save or banished to the Feywild until the end of its next turn (speed 0, incapacitated), then back
 *   in its space or the nearest free one; +2d6 force at 18th level.
 *   Piercing Arrow: no attack roll; a 30-ft line through creatures and cover, Dexterity save: arrow damage + 1d6 piercing, half on
 *   a success. Played as the Attack action whose first attack is the line; the other attacks go at the creature it was aimed at.
 * - Magic Arrow (7th): arrows from a shortbow or longbow count as magical for resistance and immunity.
 * - Curving Shot (7th): after missing with a (magic) arrow, a bonus action rerolls the attack against a different creature within
 *   60 ft of the original target.
 * - Ever-Ready Shot (15th): rolling initiative with no Arcane Shot uses left gives one back.
 * Extra dice that ride on the hit (Banishing, Beguiling, Enfeebling, Grasping) double on a critical hit; the Bursting Arrow's blast
 * and the Grasping Arrow's brambles do not, being separate from the attack's damage.
 */
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, addFlag, alive, applyDamage, attackBlockedReason, conscious, distance,
  endConcentration, enemiesOf, isIncapacitated, log, resolveAttack, rollSave,
} from "../../combat.js";
import { areaCells, samePos } from "../../environment.js";
import { hasFeature } from "../../featureRules.js";
import { parseDice, roll } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, dealDamage, fx, hasF, hasPool, isTurnOf, left, lvl, oncePerTurn, spend, usedThisTurn } from "../kit.js";
import { arcaneShotsKnown, isBow, nearestFree } from "./common.js";

const POOL = "Arcane Shot";
const slug = (name: string): string => name.toLowerCase().replace(/ arrow$/, "");
const big = (h: Combatant): string => (lvl(h) >= 18 ? "4d6" : "2d6");
const knows = (h: Combatant, opt: string): boolean => h.sub?.name === "Arcane Archer" && arcaneShotsKnown(lvl(h)).includes(opt);
const armed = (h: Combatant): string | undefined => h.flags.find((f) => f.startsWith("arm:shot:"))?.slice("arm:shot:".length);
const disarm = (h: Combatant): void => { h.flags = h.flags.filter((f) => !f.startsWith("arm:shot:")); };
const bowOf = (h: Combatant): AttackOption | undefined => h.attacks.filter(isBow).sort((a, b) => b.toHit - a.toHit)[0];
const attacksPerAction = (h: Combatant): number => h.attacks.find((o) => o.kind === "multiattack")?.plan?.reduce((n, p) => n + p.count, 0) ?? 1;

/** Ends the brambles of `h`'s Grasping Arrow on `t`, giving its speed back. */
function endBrambles(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  const tag = t.effects.find((e) => e.startsWith(`brambles@${h.id}:`));
  if (!tag) return;
  const [, , walk, fly] = tag.split(":");
  t.speed += Number(walk);
  t.flySpeed += Number(fly);
  t.effects = t.effects.filter((e) => e !== tag);
  if (!t.dead) log(s, `The brambles around ${t.name} wither (${why}).`, "condition");
}

/** Brings back a creature banished by `h`'s Banishing Arrow, in its space or the nearest free one. */
function unbanish(s: CombatState, h: Combatant, t: Combatant): void {
  if (!t.effects.includes(`banished@${h.id}`)) return;
  t.effects = t.effects.filter((e) => e !== `banished@${h.id}`);
  t.flags = t.flags.filter((f) => f !== "banished" && f !== "banished-returns");
  t.conditions = t.conditions.filter((x) => x.sourceId !== `banish:${h.id}`);
  t.pos = nearestFree(s, t.pos, t);
  if (!t.dead) log(s, `${t.name} reappears from the Feywild.`, "spell");
}

/** Ends a Beguiling Arrow charm `h` put on `t`. */
function endBeguile(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  const before = t.conditions.length;
  t.conditions = t.conditions.filter((x) => !(x.name === "charmed" && x.sourceId?.startsWith("beguile:") && x.sourceId.endsWith(`:${h.id}`)));
  if (t.conditions.length < before) log(s, `${t.name} is no longer charmed${why ? ` (${why})` : ""}.`, "condition");
}
const beguiledBy = (t: Combatant, h: Combatant, ally: Combatant): boolean => t.conditions.some((x) => x.name === "charmed" && x.sourceId === `beguile:${ally.id}:${h.id}`);

/** Which option a companion puts on an arrow that hit `t` (undefined: keep the use). */
function companionPick(s: CombatState, h: Combatant, t: Combatant): string | undefined {
  if (t.hp <= 0 || t.dead) return undefined;
  const near = s.combatants.filter((o) => alive(o) && o.id !== t.id && distance(o.pos, t.pos) <= 10);
  const foesNear = near.filter((o) => o.side !== h.side && o.hp > 0).length;
  const friendsNear = near.filter((o) => o.side === h.side).length;
  if (knows(h, "Bursting Arrow") && foesNear >= 1 && friendsNear === 0) return "Bursting Arrow";
  if (t.hp < 12) return undefined;
  const others = enemiesOf(s, h).filter((e) => e.id !== t.id && e.hp > 0).length;
  if (knows(h, "Banishing Arrow") && others >= 1 && t.hp >= 40) return "Banishing Arrow";
  if (knows(h, "Enfeebling Arrow") && t.attacks.some((o) => o.kind === "attack" || o.kind === "multiattack") && !t.effects.some((e) => e.startsWith("enfeebled@"))) return "Enfeebling Arrow";
  if (knows(h, "Grasping Arrow") && !t.effects.some((e) => e.startsWith("brambles@"))) return "Grasping Arrow";
  if (knows(h, "Beguiling Arrow")) return "Beguiling Arrow";
  return knows(h, "Bursting Arrow") && friendsNear === 0 ? "Bursting Arrow" : undefined;
}

/** Applies Arcane Shot option `name` to an arrow that hit `t`. Returns the damage dealt. */
function applyShot(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, name: string, crit: boolean): number {
  spend(h, POOL);
  const dc = dcOf(h, "int");
  log(s, `${h.name} looses a ${name} (Arcane Shot, ${left(h, POOL)} left).`, "info");
  const extra = (dice: string, type: string): number => dealDamage(ctx, s, h, t, dice, type, name, { crit });
  switch (name) {
    case "Bursting Arrow": {
      const victims = s.combatants.filter((o) => alive(o) && (o.id === t.id || distance(o.pos, t.pos) <= 10));
      const r = roll(big(h), ctx.rng);
      const p = parseDice(big(h));
      log(s, `The arrow bursts in a blast of force (${r.total}).`, "damage", [{ kind: "damage", label: "Bursting Arrow force damage", sides: p.sides, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
      let dealt = 0;
      for (const v of victims) if (!v.dead) { const n = applyDamage(ctx, s, v, r.total, "force", { magical: true, source: name, by: h }); if (v.id === t.id) dealt += n; }
      fx(s, h, name, "strike", { target: t, impacts: victims.map((v) => ({ pos: { ...v.pos }, outcome: v.dead || v.hp <= 0 ? "killed" as const : "hit" as const })), damageType: "force" });
      return dealt;
    }
    case "Enfeebling Arrow": {
      const n = extra(big(h), "necrotic");
      if (alive(t) && t.hp > 0 && !rollSave(ctx, s, t, "con", dc, { magic: true, label: `${t.name} CON save vs Enfeebling Arrow` }).success) {
        t.effects = t.effects.filter((e) => e !== `enfeebled@${h.id}`);
        t.effects.push(`enfeebled@${h.id}`);
        log(s, `${t.name} is enfeebled: its weapon attacks deal half damage until ${h.name}'s next turn.`, "condition");
      }
      return n;
    }
    case "Grasping Arrow": {
      const n = extra(big(h), "poison");
      // Using the option again ends the earlier brambles.
      for (const o of s.combatants) endBrambles(s, h, o, "a new Grasping Arrow");
      if (alive(t) && t.hp > 0) {
        const walk = Math.min(10, t.speed), fly = Math.min(10, t.flySpeed);
        t.speed -= walk; t.flySpeed -= fly;
        t.effects.push(`brambles@${h.id}:${s.round + 10}:${walk}:${fly}`);
        log(s, `Grasping brambles wrap around ${t.name} (speed -10 ft; moving tears it for ${big(h)} slashing).`, "condition");
      }
      return n;
    }
    case "Beguiling Arrow": {
      const n = extra(big(h), "psychic");
      const ally = s.combatants.filter((o) => o.side === h.side && o.id !== h.id && alive(o) && conscious(o) && distance(o.pos, t.pos) <= 30).sort((a, b) => distance(a.pos, t.pos) - distance(b.pos, t.pos))[0];
      if (ally && alive(t) && t.hp > 0 && !rollSave(ctx, s, t, "wis", dc, { magic: true, against: ["charmed"], label: `${t.name} WIS save vs Beguiling Arrow` }).success) {
        if (addCondition(t, { name: "charmed", sourceId: `beguile:${ally.id}:${h.id}` })) log(s, `${t.name} is charmed by ${ally.name} until ${h.name}'s next turn.`, "condition");
      }
      return n;
    }
    case "Banishing Arrow": {
      const n = lvl(h) >= 18 ? extra("2d6", "force") : 0;
      if (alive(t) && t.hp > 0 && !rollSave(ctx, s, t, "cha", dc, { magic: true, label: `${t.name} CHA save vs Banishing Arrow` }).success) {
        t.flags.push("banished", "banished-returns");
        t.effects.push(`banished@${h.id}`);
        addCondition(t, { name: "incapacitated", sourceId: `banish:${h.id}` });
        if (t.concentration) endConcentration(s, t);
        log(s, `${t.name} is banished to the Feywild until the end of its next turn!`, "spell");
      }
      return n;
    }
    default: return 0;
  }
}

/** Piercing Arrow: the line of the first attack and the rest of the Attack action at `t`. */
function piercingArrow(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  const bow = bowOf(h) as AttackOption;
  h.turn.action = false;
  addFlag(h, "turn:attacked");
  oncePerTurn(s, h, "arcane-shot");
  spend(h, POOL);
  const dc = dcOf(h, "int");
  const cells = areaCells(s.env, "line", h.pos, t.pos, 30);
  const hitList = s.combatants.filter((o) => alive(o) && o.id !== h.id && cells.some((p) => samePos(p, o.pos)));
  const extraDie = lvl(h) >= 18 ? "2d6" : "1d6";
  // Damage as if hit by the arrow, plus the extra die, rolled once for every creature in the line.
  const parts = [...bow.damage.map((d) => ({ ...d })), { dice: extraDie, type: "piercing" }];
  const rolled = parts.map((p) => ({ type: p.type, r: roll(p.dice, ctx.rng), sides: parseDice(p.dice).sides }));
  log(s, `${h.name} fires a Piercing Arrow in a 30-ft line (Arcane Shot, ${left(h, POOL)} left).`, "info",
    rolled.filter((x) => x.sides > 0).map((x) => ({ kind: "damage" as const, label: `Piercing Arrow ${x.type} damage`, sides: x.sides, dice: [...x.r.rolls], kept: [...x.r.rolls], modifier: x.r.modifier, total: x.r.total, outcome: "info" as const })));
  for (const v of hitList) {
    const ok = rollSave(ctx, s, v, "dex", dc, { label: `${v.name} DEX save vs Piercing Arrow` }).success;
    for (const x of rolled) {
      const amount = ok ? Math.floor(x.r.total / 2) : x.r.total;
      if (amount > 0 && !v.dead) applyDamage(ctx, s, v, amount, x.type, { magical: bow.magical, source: "Piercing Arrow", by: h });
    }
  }
  fx(s, h, "Piercing Arrow", "strike", { target: t, impacts: hitList.map((v) => ({ pos: { ...v.pos }, outcome: v.dead || v.hp <= 0 ? "killed" as const : "hit" as const })), damageType: "piercing" });
  // The Attack action's other attacks.
  for (let i = 1; i < attacksPerAction(h); i++) {
    if (s.over || !alive(t) || t.hp <= 0 || attackBlockedReason(s, h, t, bow)) break;
    resolveAttack(ctx, s, h, t, bow);
  }
}

export const arcaneArcher: SubclassHooks = {
  pools(data, ch) {
    void data;
    const p: Record<string, { max: number; per: "short" }> = {};
    if (hasFeature(ch, "Arcane Shot")) p[POOL] = { max: 2, per: "short" };
    return p;
  },
  // Magic Arrow: the bow's arrows are magical.
  attackOptions(data, ch, out) {
    void data;
    if (!hasFeature(ch, "Magic Arrow")) return;
    for (const o of out) if (isBow(o)) o.magical = true;
  },
  initiative(ctx, s, h) {
    void ctx;
    if (hasF(h, "Ever-Ready Shot") && hasPool(h, POOL) && left(h, POOL) === 0) { h.uses[`feat:${POOL}`] = 1; log(s, `${h.name} regains an Arcane Shot (Ever-Ready Shot).`, "info"); }
    return 0;
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !isBow(opt) || left(h, POOL) < 1 || target.side === h.side) return 0;
    // Part of the Attack action on the archer's own turn (not an opportunity attack), once per turn.
    if (!isTurnOf(s, h) || h.flags.includes("opportunity") || !h.flags.includes("turn:attacked") || usedThisTurn(s, h, "arcane-shot")) return 0;
    const pick = h.kind === "companion" ? companionPick(s, h, target) : armed(h);
    if (!pick || pick === "Piercing Arrow" || !knows(h, pick)) return 0;
    oncePerTurn(s, h, "arcane-shot");
    if (h.kind !== "companion") disarm(h);
    return applyShot(ctx, s, h, target, pick, info.crit);
  },
  onMiss(ctx, s, h, attacker, target, opt) {
    void ctx;
    if (attacker.id !== h.id || !isBow(opt) || !hasF(h, "Curving Shot") || !isTurnOf(s, h)) return;
    h.flags = h.flags.filter((f) => !f.startsWith("turn:curve:"));
    h.flags.push(`turn:curve:${target.id}`);
  },
  // Enfeebling Arrow: the weapon attacks of the enfeebled creature deal half damage.
  defend(ctx, s, h, attacker, target, opt) {
    void ctx; void s; void target;
    if (attacker.effects.includes(`enfeebled@${h.id}`) && opt.kind === "attack") return { halve: true };
  },
  // Grasping Arrow: the brambles tear the first time on each turn the creature moves.
  moveStep(ctx, s, h, mover) {
    if (!mover.effects.some((e) => e.startsWith(`brambles@${h.id}:`)) || !oncePerTurn(s, mover, `brambles-${h.id}`)) return;
    dealDamage(ctx, s, h, mover, big(h), "slashing", "Grasping Arrow brambles");
    return mover.dead || mover.hp <= 0;
  },
  // Beguiling Arrow ends early when the charming ally attacks the creature, damages it or makes it save.
  beforeRoll(ctx, s, h, attacker, target) { void ctx; if (beguiledBy(target, h, attacker)) endBeguile(s, h, target, `${attacker.name} attacks it`); },
  afterDamage(ctx, s, h, target, dealt, type, info) { void ctx; void dealt; void type; if (info.by && beguiledBy(target, h, info.by)) endBeguile(s, h, target, `${info.by.name} hurts it`); },
  spellSave(ctx, s, h, caster, spell, target) { void ctx; void spell; if (beguiledBy(target, h, caster)) endBeguile(s, h, target, `${caster.name} makes it save`); },
  anyTurnStart(ctx, s, h, actor) {
    void ctx;
    if (actor.id === h.id) {
      // Until the start of the archer's next turn: Beguiling and Enfeebling Arrows.
      for (const o of s.combatants) {
        endBeguile(s, h, o, "");
        if (o.effects.includes(`enfeebled@${h.id}`)) { o.effects = o.effects.filter((e) => e !== `enfeebled@${h.id}`); if (!o.dead) log(s, `${o.name} recovers its strength.`, "condition"); }
        const b = o.effects.find((e) => e.startsWith(`brambles@${h.id}:`));
        if (b && s.round >= Number(b.split(":")[1])) endBrambles(s, h, o, "a minute has passed");
      }
    }
  },
  // Banishing Arrow: back at the end of the creature's next turn. Arcane Shot is only used on the archer's own turn, so the first
  // turn the banished creature ends is its next one.
  anyTurnEnd(ctx, s, h, actor) { void ctx; unbanish(s, h, actor); },

  rows(ctx, s, h, why) {
    void ctx;
    const out: FeatureRow[] = [];
    if (!hasPool(h, POOL)) return out;
    const n = left(h, POOL);
    for (const name of arcaneShotsKnown(lvl(h))) {
      if (name === "Piercing Arrow") {
        const bow = bowOf(h);
        out.push({
          id: "sub-shot-piercing", name: "Arcane Shot: Piercing Arrow", cost: "action", target: "foe", detail: `Attack action: a 30-ft line, DC ${dcOf(h, "int")} DEX, arrow damage +${lvl(h) >= 18 ? "2d6" : "1d6"} piercing (${n} left)`,
          blocked: why([h.turn.action, "no action left"], [Boolean(bow), "needs a shortbow or longbow"], [n > 0, "no Arcane Shot uses left"], [!usedThisTurn(s, h, "arcane-shot"), "once per turn"]),
        });
        continue;
      }
      out.push({
        id: `sub-shot-${slug(name)}`, name: `Arcane Shot: ${name}`, cost: "free", target: "none", toggle: true, on: armed(h) === name,
        detail: `next bow hit in the Attack action (${n} left)`, blocked: why([n > 0, "no Arcane Shot uses left"]),
      });
    }
    if (hasF(h, "Curving Shot")) {
      const from = h.flags.find((f) => f.startsWith("turn:curve:"));
      out.push({ id: "sub-curving-shot", name: "Curving Shot", cost: "bonus", target: "foe", detail: "reroll a missed arrow at another creature within 60 ft of the first", blocked: why([h.turn.bonus, "no bonus action left"], [Boolean(from), "miss with an arrow first"], [arcaneArcherTargets(s, h, "sub-curving-shot").length > 0, "no other target in range"]) });
    }
    return out;
  },
  targets(s, h, id) { return arcaneArcherTargets(s, h, id); },
  use(ctx, s, h, id, target) {
    if (id === "sub-shot-piercing") {
      if (!target) throw new Error("Piercing Arrow needs a target to aim at");
      piercingArrow(ctx, s, h, target);
      return;
    }
    if (id === "sub-curving-shot") {
      const bow = bowOf(h);
      if (!target || !bow) throw new Error("Curving Shot needs a target");
      h.turn.bonus = false;
      h.flags = h.flags.filter((f) => !f.startsWith("turn:curve:"));
      log(s, `${h.name}'s arrow curves toward ${target.name} (Curving Shot).`, "info");
      resolveAttack(ctx, s, h, target, bow);
      return;
    }
    const name = arcaneShotsKnown(lvl(h)).find((n) => `sub-shot-${slug(n)}` === id);
    if (!name) throw new Error(`unknown feature ${id}`);
    if (armed(h) === name) { disarm(h); log(s, `Arcane Shot (${name}) off.`, "system"); return; }
    disarm(h);
    h.flags.push(`arm:shot:${name}`);
    log(s, `Arcane Shot (${name}) readied for the next arrow that hits.`, "system");
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    void ctx;
    // Piercing Arrow when the line catches two or more foes and no friend.
    if (!usable("sub-shot-piercing")) return false;
    for (const t of arcaneArcherTargets(s, h, "sub-shot-piercing")) {
      const cells = areaCells(s.env, "line", h.pos, t.pos, 30);
      const caught = s.combatants.filter((o) => alive(o) && o.id !== h.id && cells.some((p) => samePos(p, o.pos)));
      if (caught.filter((o) => o.side !== h.side).length >= 2 && caught.every((o) => o.side !== h.side)) return tryUse("sub-shot-piercing", { targetId: t.id });
    }
    return false;
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    void ctx;
    if (!usable("sub-curving-shot")) return;
    const t = arcaneArcherTargets(s, h, "sub-curving-shot").sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-curving-shot", { targetId: t.id });
  },
};

/** Targets of the archer's feature rows. */
function arcaneArcherTargets(s: CombatState, h: Combatant, id: string): Combatant[] {
  const bow = bowOf(h);
  if (!bow) return [];
  if (id === "sub-shot-piercing") return enemiesOf(s, h).filter((e) => e.hp > 0 && distance(h.pos, e.pos) <= 30 && !isIncapacitated(h));
  if (id === "sub-curving-shot") {
    const from = h.flags.find((f) => f.startsWith("turn:curve:"))?.slice("turn:curve:".length);
    const first = s.combatants.find((c) => c.id === from);
    if (!first) return [];
    return enemiesOf(s, h).filter((e) => e.id !== first.id && e.hp > 0 && distance(e.pos, first.pos) <= 60 && attackBlockedReason(s, h, e, bow) === null);
  }
  return [];
}

