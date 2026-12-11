/**
 * Path of the Beast (TCE p.24-25).
 *
 * - Form of the Beast: when it rages the barbarian can grow one natural weapon until the rage ends (a player picks it with one of
 *   the three form toggles before raging; companions pick in aiBefore). It is proficient with them and uses Strength.
 *   Bite: 1d8 piercing; once on each of its turns when the bite damages a creature while the barbarian has less than half its hit
 *   points, it regains hit points equal to its proficiency bonus. Claws: 1d6 slashing each; using the Attack action with a claw
 *   gives one more claw attack in that action (the "Claws (beast)" option makes them all). Tail: 1d8 piercing, reach 10 ft; when
 *   a creature it can see within 10 ft hits it with an attack roll, the reaction adds a d8 to its AC against that attack (used
 *   automatically when the d8 could turn the hit into a miss).
 * - Bestial Soul: the natural weapons count as magical. The swimming, climbing or jumping pick after a rest is outside the fight.
 * - Infectious Fury: proficiency bonus times per long rest, when a natural weapon hits while raging, the target saves (Wisdom, DC 8
 *   + Constitution + proficiency) or takes 2d12 psychic damage, or (the barbarian's choice, made here only when the target shrugs
 *   off psychic damage) uses its reaction to make a melee attack against another creature the barbarian picks. On by default.
 * - Call the Hunt: proficiency bonus times per long rest, when it rages, up to its Constitution modifier (minimum one) other
 *   willing creatures it can see within 30 ft join the hunt; it gains 5 temporary hit points for each. Until the rage ends each of
 *   them, once on each of its own turns, adds a d6 to the damage of an attack roll that hits and deals damage. Off by default;
 *   companions decide in aiBefore.
 */
import { type AttackOption, type Combatant, type CombatState, type Ctx, alive, canSee, conscious, enemiesOf, healCombatant, log, resolveAttack } from "../../combat.js";
import { roll } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import { proficiencyBonus } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, dropTags, feet, featureSave, hasF, hostile, isTurnOf, left, mod, oncePerTurn, reacts, spend } from "../kit.js";
import { attacksPerAction, flip, giveTemp, isOn, raging, setOn, toggleRow, withMod } from "./common.js";

const FORMS = ["bite", "claws", "tail"] as const;
type Form = typeof FORMS[number];
const NATURAL = ["Bite (beast)", "Bite (beast) x2", "Claw (beast)", "Claws (beast)", "Tail (beast)", "Tail (beast) x2"];
const isNatural = (o: AttackOption): boolean => NATURAL.includes(o.name);
const HUNT = (h: Combatant): string => `bb-hunt@${h.id}`;
const pickedForm = (h: Combatant): Form | undefined => FORMS.find((f) => isOn(h, `form-${f}`, false));
const hasTail = (h: Combatant): boolean => h.attacks.some((o) => o.name === "Tail (beast)");
const huntMax = (h: Combatant): number => Math.max(1, mod(h, "con"));
const hunters = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.id !== h.id && o.side === h.side && alive(o) && conscious(o) && feet(h, o) <= 30 && canSee(s, h, o)).sort((a, b) => feet(h, a) - feet(h, b)).slice(0, huntMax(h));

/** The natural weapon options of a form (Strength, proficient; magical with Bestial Soul). */
function naturalWeapons(h: Combatant, form: Form): AttackOption[] {
  const str = mod(h, "str");
  const magical = hasF(h, "Bestial Soul");
  const base = (name: string, dice: string, type: string, reach: number): AttackOption => ({
    name, kind: "attack", melee: true, ranged: false, reach, rangeNormal: 0, rangeLong: 0, toHit: str + h.proficiency,
    damage: [{ dice: withMod(dice, str), type }], magical, weapon: true, ability: "str",
  });
  const n = attacksPerAction(h);
  const multi = (name: string, option: string, count: number): AttackOption => ({ name, kind: "multiattack", melee: true, ranged: false, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan: [{ option, count }] });
  if (form === "bite") return [base("Bite (beast)", "1d8", "piercing", 5), ...(n > 1 ? [multi("Bite (beast) x2", "Bite (beast)", n)] : [])];
  if (form === "tail") return [base("Tail (beast)", "1d8", "piercing", 10), ...(n > 1 ? [multi("Tail (beast) x2", "Tail (beast)", n)] : [])];
  // Claws: the Attack action with a claw makes one more claw attack.
  return [base("Claw (beast)", "1d6", "slashing", 5), multi("Claws (beast)", "Claw (beast)", n + 1)];
}

/** Infectious Fury on a target that failed its save: 2d12 psychic, or its reaction spent attacking another creature. */
function infect(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): number {
  const shrugs = t.immune.some((e) => e.includes("psychic")) || t.resist.some((e) => e.includes("psychic"));
  if (shrugs && t.turn.reaction) {
    for (const o of t.attacks.filter((a) => a.kind === "attack" && a.melee)) {
      const victim = s.combatants.filter((v) => v.id !== t.id && v.id !== h.id && alive(v) && hostile(h, v) && feet(t, v) <= o.reach && canSee(s, h, v)).sort((a, b) => a.hp - b.hp)[0];
      if (!victim) continue;
      t.turn.reaction = false;
      log(s, `${t.name} turns on ${victim.name} in a rabid fury!`, "condition");
      resolveAttack(ctx, s, t, victim, o);
      return 0;
    }
  }
  return dealDamage(ctx, s, h, t, "2d12", "psychic", "Infectious Fury");
}

export const pathOfTheBeast: SubclassHooks = {
  pools(_data, ch) {
    const pb = proficiencyBonus(ch.level);
    return { ...(ch.level >= 10 ? { "Infectious Fury": { max: pb, per: "long" as const } } : {}), ...(ch.level >= 14 ? { "Call the Hunt": { max: pb, per: "long" as const } } : {}) };
  },

  rageStart(_ctx, s, h) {
    h.attacks = h.attacks.filter((o) => !isNatural(o));
    const form = hasF(h, "Form of the Beast") ? pickedForm(h) : undefined;
    if (form) {
      h.attacks.push(...naturalWeapons(h, form));
      log(s, `${h.name} takes on the form of the beast (${form}).`, "condition");
    }
    if (hasF(h, "Call the Hunt") && isOn(h, "hunt", false) && left(h, "Call the Hunt") > 0) {
      const pack = hunters(s, h);
      if (pack.length > 0) {
        spend(h, "Call the Hunt");
        for (const o of pack) if (!o.effects.includes(HUNT(h))) o.effects.push(HUNT(h));
        log(s, `${h.name} calls the hunt: ${pack.map((o) => o.name).join(", ")} join in.`, "info");
        giveTemp(s, h, 5 * pack.length, "Call the Hunt");
      }
    }
  },
  rageEnd(s, h) {
    h.attacks = h.attacks.filter((o) => !isNatural(o));
    for (const o of s.combatants) dropTags(o, (e) => e === HUNT(h));
  },

  rows(_ctx, _s, h) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Form of the Beast") && !raging(h)) {
      const what: Record<Form, string> = { bite: "1d8 piercing bite that heals you when bloodied", claws: "1d6 slashing claws, one more claw attack with the Attack action", tail: "1d8 piercing tail with 10 ft reach, a d8 to AC as a reaction" };
      for (const f of FORMS) rows.push(toggleRow(h, `sub-beast-${f}`, `Form of the Beast: ${f}`, `form-${f}`, false, `when you next rage: ${what[f]}`));
    }
    if (hasF(h, "Infectious Fury")) rows.push(toggleRow(h, "sub-infectious-fury", "Infectious Fury", "infect", true, `on a natural weapon hit while raging: WIS save or 2d12 psychic (${left(h, "Infectious Fury")} left)`));
    if (hasF(h, "Call the Hunt") && !raging(h)) rows.push(toggleRow(h, "sub-call-the-hunt", "Call the Hunt", "hunt", false, `when you next rage: up to ${huntMax(h)} allies within 30 ft add a d6 to one hit each turn, you gain 5 temp HP each (${left(h, "Call the Hunt")} left)`));
    return rows;
  },
  use(_ctx, s, h, id) {
    const form = /^sub-beast-(bite|claws|tail)$/.exec(id)?.[1] as Form | undefined;
    if (form) {
      const on = !isOn(h, `form-${form}`, false);
      for (const f of FORMS) setOn(h, `form-${f}`, false, false);
      setOn(h, `form-${form}`, false, on);
      log(s, `Form of the Beast on the next rage: ${on ? form : "none"}.`, "system");
      return;
    }
    if (id === "sub-infectious-fury") { flip(s, h, "infect", true, "Infectious Fury"); return; }
    if (id === "sub-call-the-hunt") { flip(s, h, "hunt", false, "Call the Hunt on the next rage"); return; }
    throw new Error(`unknown feature ${id}`);
  },

  // Infectious Fury.
  onHit(ctx, s, h, attacker, target, opt) {
    if (attacker.id !== h.id || !isNatural(opt) || !hasF(h, "Infectious Fury") || !raging(h) || left(h, "Infectious Fury") <= 0 || !isOn(h, "infect", true)) return 0;
    if (target.dead || target.hp <= 0) return 0;
    spend(h, "Infectious Fury");
    log(s, `${h.name}'s bite of fury infects ${target.name} (Infectious Fury).`, "info");
    if (featureSave(ctx, s, target, "wis", 8 + mod(h, "con") + h.proficiency, "Infectious Fury")) return 0;
    return infect(ctx, s, h, target);
  },

  whenHit(ctx, s, h, attacker, target, opt, info) {
    // Bite: regain hit points equal to the proficiency bonus, once per turn, below half hit points.
    if (attacker.id === h.id && opt.name === "Bite (beast)" && isTurnOf(s, h) && (info.damage ?? 0) > 0 && h.hp > 0 && h.hp < h.maxHp / 2 && oncePerTurn(s, h, "bb-bite")) {
      log(s, `${h.name} feeds on the bite.`, "heal");
      healCombatant(s, h, h.proficiency);
    }
    // Call the Hunt: a d6 more on one damaging hit per turn of each hunter.
    if (attacker.id !== h.id && attacker.effects.includes(HUNT(h)) && raging(h) && isTurnOf(s, attacker) && (info.damage ?? 0) > 0 && !target.dead && oncePerTurn(s, attacker, "bb-hunt")) {
      const r = roll("1d6", ctx.rng);
      dealDamage(ctx, s, attacker, target, String(r.total), opt.damage[0]?.type ?? "force", "Call the Hunt", { halve: info.halve, magical: opt.magical });
    }
  },

  // Tail: a d8 to AC against one attack that hits, as a reaction.
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    if (target.id !== h.id || !raging(h) || !hasTail(h) || !r.hit || r.crit || r.total - r.ac >= 8) return;
    if (attacker.id === h.id || feet(h, attacker) > 10 || !canSee(s, h, attacker) || !reacts(h)) return;
    h.turn.reaction = false;
    const d = roll("1d8", ctx.rng);
    log(s, `${h.name} lashes its tail into the way (+${d.total} AC).`, "info", [{ kind: "check", label: "Tail reaction", sides: 8, dice: [...d.rolls], kept: [...d.rolls], modifier: 0, total: d.total, outcome: "info" }]);
    return { add: -d.total };
  },

  aiBefore(_ctx, s, h, _usable, tryUse) {
    if (raging(h)) return false;
    if (hasF(h, "Form of the Beast")) {
      const want: Form = h.hp < h.maxHp / 2 ? "bite" : "claws";
      if (pickedForm(h) !== want) tryUse(`sub-beast-${want}`);
    }
    if (hasF(h, "Call the Hunt")) {
      const foes = enemiesOf(s, h).filter(conscious);
      const want = left(h, "Call the Hunt") > 0 && hunters(s, h).length > 0 && (foes.length >= 2 || foes.some((f) => f.hp >= 30));
      if (isOn(h, "hunt", false) !== want) tryUse("sub-call-the-hunt");
    }
    return false;
  },
};
