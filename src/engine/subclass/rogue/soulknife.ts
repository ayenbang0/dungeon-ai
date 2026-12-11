/**
 * Soulknife (TCE p.63-65). In a fight:
 * - Psionic Power (3rd): Psionic Energy dice, twice the proficiency bonus per long rest; d6, d8 at 5th, d10 at 11th, d12 at 17th.
 *   Once per short rest a bonus action regains one spent die. (Psi-Bolstered Knack needs a hook on a failed ability check, which the
 *   engine lacks; Psychic Whispers is not a fight feature.)
 * - Psychic Blades (3rd): when taking the Attack action, an attack with a blade from a free hand: a simple melee weapon, finesse and
 *   thrown (60 ft, no long range), magical, 1d6 + the ability modifier used, psychic. After attacking with it, a second blade as a
 *   bonus action on the same turn if the other hand is free too: 1d4 + the modifier. The blade exists only on the soulknife's own
 *   turn, so it is never an opportunity attack or any attack made outside the Attack action.
 * - Soul Blades (9th): Homing Strikes, a missed blade attack adds a Psionic Energy die, spent only if the attack then hits; Psychic
 *   Teleportation, a bonus action spending a die to teleport up to 10 ft times the roll to an unoccupied space the soulknife sees.
 * - Psychic Veil (13th): an action for an hour of invisibility, ended early right after the soulknife deals damage or forces a save.
 *   Once per long rest, or for a die.
 * - Rend Mind (17th): when the blades deal Sneak Attack damage, a Wisdom save (8 + proficiency + Dexterity) or stunned for a
 *   minute, saving again at the end of each of its turns. Once per long rest, or for three dice.
 */
import type { Character } from "../../character.js";
import { proficiency } from "../../character.js";
import { type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, alive, applyEnterEffects, attackBlockedReason, conscious, distance, enemiesOf, hasCondition, isIncapacitated, log, resolveAttack } from "../../combat.js";
import { breakShadows } from "../../classCombat.js";
import type { GameData } from "../../data.js";
import { roll } from "../../dice.js";
import { type Pos, hasLineOfSight, inBounds, propsAt, samePos } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { Aim, SubclassHooks } from "../hooks.js";
import { dcOf, featureSave, fx, hasF, isTurnOf, left, lvl, mod, spend, tag } from "../kit.js";
import { dropFlags, ft, minuteEnd, subF, toggleFlag } from "./common.js";

const BLADE = "Psychic Blade";
const BONUS_BLADE = "Psychic Blade (bonus)";
const ENERGY = "Psionic Energy";
const isBlade = (o: AttackOption): boolean => o.name === BLADE || o.name === BONUS_BLADE;

/** The Psionic Energy die by rogue level (TCE p.64 table). */
const dieSides = (level: number): number => (level >= 17 ? 12 : level >= 11 ? 10 : level >= 5 ? 8 : 6);
const energyDie = (h: Combatant): string => `1d${dieSides(lvl(h))}`;

/** Hands free of weapons and shields, from the equipment (a two-handed weapon takes both). */
function freeHands(data: GameData, ch: Character): number {
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const twoHanded = main?.weapon?.properties.some((p) => /two-handed/i.test(p)) ?? false;
  return 2 - (ch.equipment.mainHand ? (twoHanded ? 2 : 1) : 0) - (ch.equipment.offHand ? 1 : 0);
}
const hands = (h: Combatant): number => Number(tag(h, "free-hands:") ?? 0);

/** A blade attack option: finesse uses the better of Strength and Dexterity for the roll and the damage (TCE p.64). */
function blade(h: Combatant, name: string, die: string): AttackOption {
  const useDex = mod(h, "dex") >= mod(h, "str");
  const m = useDex ? mod(h, "dex") : mod(h, "str");
  return {
    name, kind: "attack", melee: true, ranged: true, reach: 5, rangeNormal: 60, rangeLong: 60, toHit: m + h.proficiency,
    damage: [{ dice: m === 0 ? die : `${die}${m > 0 ? "+" : ""}${m}`, type: "psychic" }], magical: true, finesse: true, weapon: true, ability: useDex ? "dex" : "str",
  };
}

// ---------------------------------------------------------------- Psychic Veil

const VEIL = (h: Combatant): string => `psychic-veil:${h.id}`;
const veiled = (h: Combatant): boolean => h.conditions.some((x) => x.name === "invisible" && x.sourceId === VEIL(h));
function endVeil(s: CombatState, h: Combatant, why: string): void {
  if (!veiled(h)) return;
  h.conditions = h.conditions.filter((x) => !(x.name === "invisible" && x.sourceId === VEIL(h)));
  log(s, `${h.name}'s Psychic Veil drops (${why}).`, "condition");
}

// ---------------------------------------------------------------- Psychic Teleportation

/** An unoccupied, passable cell in bounds that `h` has line of sight to, within `feet`. */
function canLand(s: CombatState, h: Combatant, p: Pos, feet: number): boolean {
  if (!inBounds(s.env, p) || !propsAt(s.env, p).passable || distance(h.pos, p) > feet || samePos(h.pos, p)) return false;
  if (s.combatants.some((o) => alive(o) && samePos(o.pos, p))) return false;
  return hasLineOfSight(s.env, h.pos, p);
}
/** Where the blade lands: the asked cell if it is in range, else the landing cell in range nearest to it; with no cell asked, the cell farthest from foes (a companion escaping). */
function landing(s: CombatState, h: Combatant, feet: number, want: Pos | undefined): Pos | undefined {
  const r = Math.floor(feet / 5);
  let best: { p: Pos; score: number } | undefined;
  const foes = enemiesOf(s, h).filter((e) => conscious(e));
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const p = { x: h.pos.x + dx, y: h.pos.y + dy };
    if (!canLand(s, h, p, feet)) continue;
    let score: number;
    if (want) score = -((p.x - want.x) ** 2 + (p.y - want.y) ** 2) * 1000 - distance(h.pos, p);
    else {
      if (propsAt(s.env, p).onEnter) continue;
      score = Math.min(...foes.map((e) => distance(e.pos, p)), 1000) * 1000 - distance(h.pos, p);
    }
    if (!best || score > best.score) best = { p, score };
  }
  return best?.p;
}

// ---------------------------------------------------------------- pools

function payDie(h: Combatant, n: number): void {
  if (left(h, ENERGY) < n) throw new Error(`needs ${n} Psionic Energy ${n === 1 ? "die" : "dice"}`);
  spend(h, ENERGY, n);
}

export const soulknife: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    if (subF(data, ch, "Psionic Power")) { p[ENERGY] = { max: 2 * proficiency(ch), per: "long" }; p["Psionic Recovery"] = { max: 1, per: "short" }; }
    if (subF(data, ch, "Psychic Veil")) p["Psychic Veil"] = { max: 1, per: "long" };
    if (subF(data, ch, "Rend Mind")) p["Rend Mind"] = { max: 1, per: "long" };
    return p;
  },
  build(data, ch, c) { if (subF(data, ch, "Psychic Blades")) c.effects.push(`free-hands:${freeHands(data, ch)}`); },

  // The blade is manifested only for the Attack action, so it is an attack option only during the soulknife's own turn.
  turnStart(_ctx, _s, h) {
    h.attacks = h.attacks.filter((o) => !isBlade(o));
    if (hasF(h, "Psychic Blades") && hands(h) >= 1) h.attacks.push(blade(h, BLADE, "1d6"));
  },
  turnEnd(_ctx, _s, h) {
    h.attacks = h.attacks.filter((o) => !isBlade(o));
    dropFlags(h, (f) => f === "turn:psi-blade");
  },

  afterRoll(ctx, s, h, attacker, target, opt, r) {
    if (attacker.id !== h.id || !isBlade(opt)) return undefined;
    if (!h.flags.includes("turn:psi-blade") && isTurnOf(s, h)) h.flags.push("turn:psi-blade");
    // Homing Strikes (TCE p.65): a missed blade attack adds a die; it is spent only if the attack then hits. A 1 always misses.
    if (r.hit || r.d20 === 1 || !hasF(h, "Soul Blades") || left(h, ENERGY) < 1) return undefined;
    const d = roll(energyDie(h), ctx.rng);
    const hits = r.total + d.total >= r.ac;
    log(s, `${h.name}'s blade homes in: +${d.total} (Homing Strikes)${hits ? "" : ", still a miss; the die is kept"}.`, "info", [{ kind: "check", label: "Homing Strikes", sides: dieSides(lvl(h)), dice: [...d.rolls], kept: [...d.rolls], modifier: 0, total: d.total, outcome: hits ? "success" : "failure" }]);
    if (!hits) return undefined;
    spend(h, ENERGY);
    return { add: d.total };
  },

  // ---------------------------------------------------------------- Rend Mind, Psychic Veil
  afterSneakAttack(ctx, s, h, target, opt) {
    if (!hasF(h, "Rend Mind") || !isBlade(opt) || !alive(target) || target.hp <= 0 || h.flags.includes("rend-off")) return;
    const free = left(h, "Rend Mind") > 0;
    if (!free && left(h, ENERGY) < 3) return;
    if (free) spend(h, "Rend Mind"); else spend(h, ENERGY, 3);
    endVeil(s, h, "it forces a saving throw");
    const dc = dcOf(h, "dex");
    log(s, `${h.name} rends ${target.name}'s mind (Rend Mind${free ? "" : ", 3 Psionic Energy dice"}).`, "info");
    const saved = featureSave(ctx, s, target, "wis", dc, "Rend Mind");
    fx(s, h, "Rend Mind", "other", { target, outcome: saved ? "saved" : "failed-save", damageType: "psychic" });
    if (saved) return;
    addCondition(target, { name: "stunned", sourceId: `rend-mind:${h.id}`, expiresRound: minuteEnd(s, h, target), saveEnd: { ability: "wis", dc } });
    log(s, `${target.name} is stunned (Rend Mind, WIS DC ${dc} at the end of each of its turns).`, "condition");
  },
  afterDamage(_ctx, s, h, target, dealt, _type, info) {
    if (info.by?.id === h.id && target.id !== h.id && dealt > 0) endVeil(s, h, "it deals damage");
  },
  afterCast(_ctx, s, h, caster, spell) {
    if (caster.id === h.id && spell.mechanics?.save) endVeil(s, h, "it forces a saving throw");
  },

  // ---------------------------------------------------------------- rows
  rows(_ctx, _s, h, why) {
    const out = [];
    const bonus: [boolean, string] = [h.turn.bonus, "no bonus action left"];
    const dice = `${left(h, ENERGY)} ${energyDie(h).slice(1)} left`;
    if (hasF(h, "Psychic Blades")) out.push({ id: "sub-second-blade", name: "Second Psychic Blade", cost: "bonus" as const, target: "foe" as const, detail: "a bonus attack with a second blade: 1d4 + modifier psychic, melee or thrown 60 ft", blocked: why(bonus, [h.flags.includes("turn:psi-blade"), "attack with a Psychic Blade first"], [hands(h) >= 2, "needs both hands free"]) });
    if (hasF(h, "Psionic Power")) out.push({ id: "sub-psionic-recovery", name: "Psionic Recovery", cost: "bonus" as const, target: "none" as const, detail: `regain one Psionic Energy die (${dice})`, blocked: why(bonus, [left(h, "Psionic Recovery") > 0, "used; returns on a short rest"], [left(h, ENERGY) < 2 * h.proficiency, "no die spent"]) });
    if (hasF(h, "Soul Blades")) out.push({ id: "sub-psychic-teleport", name: "Psychic Teleportation", cost: "bonus" as const, target: "point" as const, detail: `spend a die, teleport up to 10 ft times the roll to a space you can see (${dice})`, blocked: why(bonus, [left(h, ENERGY) > 0, "no Psionic Energy dice"], [hands(h) >= 1, "needs a free hand"]) });
    if (hasF(h, "Psychic Veil")) {
      if (veiled(h)) out.push({ id: "sub-drop-veil", name: "Dismiss Psychic Veil", cost: "free" as const, target: "none" as const, detail: "become visible", blocked: why() });
      else out.push({ id: "sub-psychic-veil", name: "Psychic Veil", cost: "action" as const, target: "none" as const, detail: `invisible for 1 hour, until you deal damage or force a save (${left(h, "Psychic Veil") > 0 ? "free use" : "1 die"})`, blocked: why([h.turn.action, "no action left"], [left(h, "Psychic Veil") > 0 || left(h, ENERGY) > 0, "used, and no Psionic Energy dice"]) });
    }
    if (hasF(h, "Rend Mind") && h.kind !== "companion") out.push({ id: "sub-rend-mind", name: "Rend Mind", cost: "free" as const, target: "none" as const, toggle: true, on: !h.flags.includes("rend-off"), detail: `when your blade deals Sneak Attack damage: WIS save DC ${dcOf(h, "dex")} or stunned 1 minute (${left(h, "Rend Mind") > 0 ? "free use" : "3 dice"})`, blocked: why() });
    return out;
  },
  targets(s, h, id) {
    if (id !== "sub-second-blade") return [];
    const o = blade(h, BONUS_BLADE, "1d4");
    return enemiesOf(s, h).filter((e) => alive(e) && attackBlockedReason(s, h, e, o) === null);
  },
  use(ctx, s, h, id, target, aim) {
    switch (id) {
      case "sub-rend-mind": log(s, `Rend Mind ${toggleFlag(h, "rend-off") ? "off" : "on"}.`, "system"); return;
      case "sub-drop-veil": endVeil(s, h, "dismissed"); return;
      case "sub-second-blade": {
        if (!h.turn.bonus) throw new Error("no bonus action left");
        if (!h.flags.includes("turn:psi-blade")) throw new Error("attack with a Psychic Blade first");
        if (hands(h) < 2) throw new Error("needs both hands free");
        const o = blade(h, BONUS_BLADE, "1d4");
        const t = target as Combatant;
        const blocked = attackBlockedReason(s, h, t, o);
        if (blocked) throw new Error(blocked);
        h.turn.bonus = false;
        resolveAttack(ctx, s, h, t, o);
        return;
      }
      case "sub-psionic-recovery":
        if (!h.turn.bonus) throw new Error("no bonus action left");
        if (left(h, "Psionic Recovery") < 1) throw new Error("used; returns on a short rest");
        h.turn.bonus = false;
        spend(h, "Psionic Recovery");
        h.uses[`feat:${ENERGY}`] = Math.min(2 * h.proficiency, left(h, ENERGY) + 1);
        log(s, `${h.name} regains a Psionic Energy die (${left(h, ENERGY)} left).`, "heal");
        fx(s, h, "Psionic Recovery", "buff");
        return;
      case "sub-psychic-teleport": teleport(ctx, s, h, aim); return;
      case "sub-psychic-veil": {
        if (!h.turn.action) throw new Error("no action left");
        if (left(h, "Psychic Veil") > 0) spend(h, "Psychic Veil"); else payDie(h, 1);
        h.turn.action = false;
        h.conditions = h.conditions.filter((x) => !(x.name === "invisible" && x.sourceId === VEIL(h)));
        addCondition(h, { name: "invisible", sourceId: VEIL(h), expiresRound: s.round + 600 });
        log(s, `${h.name} vanishes behind a Psychic Veil.`, "condition");
        fx(s, h, "Psychic Veil", "buff");
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  // ---------------------------------------------------------------- companion
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Psychic Veil when hurt and pressed, so the next attacks come with advantage and against disadvantage.
    if (veiled(h) || !usable("sub-psychic-veil") || left(h, "Psychic Veil") < 1) return false;
    const near = enemiesOf(s, h).filter((e) => conscious(e) && ft(e, h) <= 5).length;
    return h.hp <= h.maxHp / 2 && near >= 1 ? tryUse("sub-psychic-veil") : false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (usable("sub-second-blade")) {
      const t = (soulknife.targets as NonNullable<SubclassHooks["targets"]>)(s, h, "sub-second-blade").sort((a, b) => a.hp - b.hp)[0];
      if (t && tryUse("sub-second-blade", { targetId: t.id })) return;
    }
    const near = enemiesOf(s, h).filter((e) => conscious(e) && ft(e, h) <= 5);
    if (usable("sub-psychic-teleport") && h.hp <= h.maxHp / 2 && near.length > 0 && !hasCondition(h, "grappled") && tryUse("sub-psychic-teleport")) return;
    if (usable("sub-psionic-recovery")) tryUse("sub-psionic-recovery");
  },
};

/** Psychic Teleportation (TCE p.65): spend and roll a die, then teleport to a space up to 10 ft times the roll away. */
function teleport(ctx: Ctx, s: CombatState, h: Combatant, aim: Aim): void {
  if (!h.turn.bonus) throw new Error("no bonus action left");
  if (hands(h) < 1) throw new Error("needs a free hand");
  if (isIncapacitated(h)) throw new Error("incapacitated");
  payDie(h, 1);
  h.turn.bonus = false;
  const d = roll(energyDie(h), ctx.rng);
  const feet = 10 * d.total;
  log(s, `${h.name} hurls a blade up to ${feet} ft (Psychic Teleportation).`, "move", [{ kind: "check", label: "Psychic Teleportation", sides: dieSides(lvl(h)), dice: [...d.rolls], kept: [...d.rolls], modifier: 0, total: d.total, outcome: "info" }]);
  const to = landing(s, h, feet, aim.point);
  if (!to) { log(s, `There is no space ${h.name} can see to land in.`, "info"); return; }
  h.pos = { ...to };
  breakShadows(s, h, "moves");
  log(s, `${h.name} teleports to (${to.x},${to.y}).`, "move");
  fx(s, h, "Psychic Teleportation", "move");
  applyEnterEffects(ctx, s, h);
}
