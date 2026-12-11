/**
 * School of Enchantment (PHB p.117).
 * - Hypnotic Gaze (2nd): an action against a creature within 5 feet that the wizard can see and that can see or hear the wizard:
 *   Wisdom save against the wizard's spell save DC or charmed until the end of the wizard's next turn, its speed 0 and incapacitated.
 *   Each later turn the wizard can use its action to keep it going until the end of its following turn. It ends when the wizard
 *   moves more than 5 feet away, when the creature can neither see nor hear the wizard, or when it takes damage. A creature that
 *   saves, or whose daze ends, cannot be gazed at again until the wizard's long rest (for the rest of the fight here).
 * - Instinctive Charm (6th): a reaction when a creature the wizard can see within 30 feet makes an attack roll against it: the
 *   attacker makes a Wisdom save or attacks the creature closest to it (not the wizard or itself) instead. Chosen before the roll;
 *   a success makes the attacker immune until the long rest; creatures that cannot be charmed are immune.
 * Enchantment Savant and Alter Memories are outside a fight. Split Enchantment lets a single-target enchantment spell take a second
 * target: the engine does not count spell targets (castSpell takes the targets it is given) and the companion spell AI has no
 * hook to aim a second target, so it is not wired.
 */
import {
  type Combatant, type CombatState, addCondition, alive, attackBlockedReason, canSee, conscious, distance, enemiesOf, hasCondition, isIncapacitated, log,
} from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { addTag, dropTags, feet, featureSave, fx, hasF, reacts } from "../kit.js";

const GAZE = (h: Combatant): string => `gaze:${h.id}:`;
const GAZE_IMMUNE = (h: Combatant): string => `gaze-immune:${h.id}`;
const CHARM_IMMUNE = (h: Combatant): string => `icharm-immune:${h.id}`;
const dcOfSpell = (h: Combatant): number => h.spellDc ?? 8 + h.proficiency + Math.floor((h.abilities.int - 10) / 2);

const gazed = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((c) => c.effects.some((e) => e.startsWith(GAZE(h))));
const charmImmune = (c: Combatant): boolean => c.conditionImmune.some((e) => e.includes("charmed"));
/** It can see or hear the wizard (hearing: not deafened). */
const perceivesWizard = (s: CombatState, t: Combatant, h: Combatant): boolean => canSee(s, t, h) || !hasCondition(t, "deafened");

function endGaze(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  dropTags(t, (e) => e.startsWith(GAZE(h)));
  t.conditions = t.conditions.filter((x) => !(x.sourceId === h.id && (x.name === "charmed" || x.name === "incapacitated")));
  addTag(t, GAZE_IMMUNE(h));
  log(s, `${t.name} shakes off ${h.name}'s Hypnotic Gaze (${why}).`, "condition");
}

/** Creatures the wizard can start a gaze on. */
const gazeTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && conscious(e) && feet(h, e) <= 5 && canSee(s, h, e) && perceivesWizard(s, e, h)
    && !e.effects.includes(GAZE_IMMUNE(h)) && !e.effects.some((x) => x.startsWith(GAZE(h))));

/** Checks the conditions that end every gaze of `h`. */
function checkGazes(s: CombatState, h: Combatant): void {
  for (const t of gazed(s, h)) {
    if (h.dead) endGaze(s, h, t, "the enchanter is gone");
    else if (feet(h, t) > 5) endGaze(s, h, t, "the enchanter moved away");
    else if (!perceivesWizard(s, t, h)) endGaze(s, h, t, "it can neither see nor hear the enchanter");
  }
}

export const enchantment: SubclassHooks = {
  rows(_ctx, s, h, why): FeatureRow[] {
    if (!hasF(h, "Hypnotic Gaze")) return [];
    const rows: FeatureRow[] = [{ id: "sub-hypnotic-gaze", name: "Hypnotic Gaze", cost: "action", target: "foe", detail: `a creature within 5 ft: WIS save (DC ${dcOfSpell(h)}) or charmed and incapacitated until the end of your next turn`, blocked: why([h.turn.action, "no action left"]) }];
    const held = gazed(s, h)[0];
    if (held) rows.push({ id: "sub-hypnotic-gaze-hold", name: `Hypnotic Gaze: hold ${held.name}`, cost: "action", target: "none", detail: "keep the daze until the end of your next turn", blocked: why([h.turn.action, "no action left"], [feet(h, held) <= 5, "move back within 5 ft"]) });
    return rows;
  },

  targets(s, h, id) { return id === "sub-hypnotic-gaze" ? gazeTargets(s, h) : []; },

  use(ctx, s, h, id, target) {
    if (id === "sub-hypnotic-gaze-hold") {
      const t = gazed(s, h)[0];
      if (!t) throw new Error("no creature is held by your gaze");
      if (!h.turn.action) throw new Error("no action left");
      if (feet(h, t) > 5) throw new Error(`${t.name} is more than 5 feet away`);
      h.turn.action = false;
      dropTags(t, (e) => e.startsWith(GAZE(h)));
      t.effects.push(`${GAZE(h)}${s.round + 1}`);
      log(s, `${h.name} holds ${t.name} in a Hypnotic Gaze.`, "condition");
      fx(s, h, "Hypnotic Gaze", "other", { target: t, outcome: "failed-save" });
      return;
    }
    if (id !== "sub-hypnotic-gaze") throw new Error(`unknown feature ${id}`);
    if (!h.turn.action) throw new Error("no action left");
    if (!target || !gazeTargets(s, h).some((t) => t.id === target.id)) throw new Error("Hypnotic Gaze needs a creature within 5 ft that can see or hear you");
    h.turn.action = false;
    if (charmImmune(target)) {
      log(s, `${target.name} cannot be charmed; the Hypnotic Gaze has no effect.`, "condition");
      return;
    }
    const ok = featureSave(ctx, s, target, "wis", dcOfSpell(h), "Hypnotic Gaze", ["charmed"]);
    if (ok) {
      addTag(target, GAZE_IMMUNE(h));
      fx(s, h, "Hypnotic Gaze", "other", { target, outcome: "saved" });
      return;
    }
    addCondition(target, { name: "charmed", sourceId: h.id });
    addCondition(target, { name: "incapacitated", sourceId: h.id });
    target.effects.push(`${GAZE(h)}${s.round + 1}`);
    log(s, `${target.name} is charmed and dazed by ${h.name}'s Hypnotic Gaze.`, "condition");
    fx(s, h, "Hypnotic Gaze", "other", { target, outcome: "failed-save" });
  },

  // The daze lasts until the end of the wizard's next turn; holding it pushes that one turn further.
  turnEnd(_ctx, s, h) {
    for (const t of gazed(s, h)) {
      const until = Number(t.effects.find((e) => e.startsWith(GAZE(h)))?.slice(GAZE(h).length) ?? 0);
      if (s.round >= until) endGaze(s, h, t, "the gaze was not held");
    }
    checkGazes(s, h);
  },
  anyTurnStart(_ctx, s, h) { checkGazes(s, h); },
  anyTurnEnd(_ctx, s, h) { checkGazes(s, h); },
  afterDamage(_ctx, s, h, target, dealt) {
    if (dealt > 0 && target.effects.some((e) => e.startsWith(GAZE(h)))) endGaze(s, h, target, "it took damage");
  },

  redirectAttack(ctx, s, h, attacker, target, opt) {
    if (target.id !== h.id || !hasF(h, "Instinctive Charm") || !reacts(h) || attacker.side === h.side) return undefined;
    if (feet(h, attacker) > 30 || !canSee(s, h, attacker) || charmImmune(attacker) || attacker.effects.includes(CHARM_IMMUNE(h))) return undefined;
    // The creature closest to the attacker, other than the wizard and itself, that the attack can reach.
    const others = s.combatants.filter((c) => c.id !== h.id && c.id !== attacker.id && alive(c) && attackBlockedReason(s, attacker, c, opt) === null);
    if (others.length === 0) return undefined;
    const near = Math.min(...others.map((c) => distance(attacker.pos, c.pos)));
    const closest = others.filter((c) => distance(attacker.pos, c.pos) === near);
    // The attacker picks among ties, so it would pick one of the wizard's side: only worth it when every closest one is its own ally.
    if (closest.some((c) => c.side === h.side)) return undefined;
    h.turn.reaction = false;
    log(s, `${h.name} uses Instinctive Charm on ${attacker.name}.`, "info");
    if (featureSave(ctx, s, attacker, "wis", dcOfSpell(h), "Instinctive Charm", ["charmed"])) {
      addTag(attacker, CHARM_IMMUNE(h));
      fx(s, h, "Instinctive Charm", "other", { target: attacker, outcome: "saved" });
      return undefined;
    }
    const next = closest.sort((a, b) => a.hp - b.hp)[0] as Combatant;
    log(s, `${attacker.name}'s attack turns on ${next.name}.`, "condition");
    fx(s, h, "Instinctive Charm", "other", { target: attacker, outcome: "failed-save" });
    return next;
  },

  // A companion keeps a dazed foe dazed; it gazes at an adjacent foe when it is hurt or the foe is a big threat.
  aiBefore(_ctx, s, h, usable, tryUse) {
    const held = gazed(s, h)[0];
    if (held && usable("sub-hypnotic-gaze-hold") && !isIncapacitated(h)) return tryUse("sub-hypnotic-gaze-hold");
    if (!usable("sub-hypnotic-gaze")) return false;
    const t = gazeTargets(s, h).filter((e) => !charmImmune(e)).sort((a, b) => b.hp - a.hp)[0];
    if (!t || !(h.hp <= h.maxHp / 2 || t.hp >= 30)) return false;
    return tryUse("sub-hypnotic-gaze", { targetId: t.id });
  },
};
