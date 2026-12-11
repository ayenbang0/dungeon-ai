/**
 * Path of the Berserker (PHB p.49-50).
 *
 * - Frenzy: a player sets the Frenzy toggle before raging (companions decide in aiBefore). A frenzied rage gives one melee weapon
 *   attack as a bonus action on each of the barbarian's turns after the one it started on; when the rage ends the barbarian
 *   suffers one level of exhaustion.
 * - Mindless Rage: while raging the barbarian cannot be charmed or frightened; a charm or fright already on it when it rages is
 *   suspended and comes back when the rage ends, unless its duration ran out or the concentration holding it ended meanwhile.
 * - Intimidating Presence: an action, one creature within 30 ft that the barbarian can see and that can see or hear it, Wisdom
 *   save against 8 + proficiency + Charisma or frightened of the barbarian until the end of the barbarian's next turn. The action
 *   on later turns extends it to the end of the next turn. It ends early when the creature ends its turn out of line of sight or
 *   more than 60 ft away. A creature that succeeds cannot be targeted again for 24 hours (the rest of the fight here).
 * - Retaliation: after taking damage from a creature within 5 ft, the reaction makes a melee weapon attack against it.
 */
import { type ActiveCondition, type Combatant, type CombatState, type Ctx, addCondition, alive, canSee, conscious, coverFor, enemiesOf, hasCondition, isIncapacitated, killCombatant, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { addTag, dcOf, dropTags, feet, featureSave, fx, hasF, hostile, reacts } from "../kit.js";
import { flip, isOn, meleeOptions, meleeStrike, need, pay, raging, toggleRow } from "./common.js";

// ---------------------------------------------------------------- Mindless Rage

const SUSPENDED = ["charmed", "frightened"] as const;

/** Rage starts: immunity to charm and fright; conditions already on the barbarian are set aside (flags hold them as JSON). */
function mindlessStart(s: CombatState, h: Combatant): void {
  for (const name of SUSPENDED) if (!h.conditionImmune.includes(name)) { h.conditionImmune.push(name); h.flags.push(`bb-mindless-imm:${name}`); }
  const held = h.conditions.filter((c) => (SUSPENDED as readonly string[]).includes(c.name));
  if (held.length === 0) return;
  h.conditions = h.conditions.filter((c) => !held.includes(c));
  for (const c of held) {
    const src = c.sourceId ? s.combatants.find((o) => o.id === c.sourceId) : undefined;
    h.flags.push(`bb-mindless:${JSON.stringify({ cond: c, conc: Boolean(src?.concentration?.targets.includes(h.id)) })}`);
  }
  log(s, `${h.name}'s Mindless Rage suspends: ${held.map((c) => c.name).join(", ")}.`, "condition");
}

/** Rage ends: the immunities go and the suspended conditions return if they would still be in effect. */
function mindlessEnd(s: CombatState, h: Combatant): void {
  for (const f of h.flags.filter((x) => x.startsWith("bb-mindless-imm:"))) {
    const name = f.slice("bb-mindless-imm:".length);
    const i = h.conditionImmune.indexOf(name);
    if (i >= 0) h.conditionImmune.splice(i, 1);
  }
  const stash = h.flags.filter((x) => x.startsWith("bb-mindless:"));
  h.flags = h.flags.filter((x) => !x.startsWith("bb-mindless:") && !x.startsWith("bb-mindless-imm:"));
  for (const f of stash) {
    const { cond, conc } = JSON.parse(f.slice("bb-mindless:".length)) as { cond: ActiveCondition; conc: boolean };
    if (cond.expiresRound !== undefined && s.round > cond.expiresRound) continue;
    const src = cond.sourceId ? s.combatants.find((o) => o.id === cond.sourceId) : undefined;
    // A spell held by concentration lapses with the concentration (PHB p.203), suspended or not.
    if (conc && !src?.concentration?.targets.includes(h.id)) continue;
    if (h.dead) continue;
    if (addCondition(h, cond)) log(s, `${h.name} is ${cond.name} again now that the rage is over.`, "condition");
  }
}

// ---------------------------------------------------------------- Intimidating Presence

const IP = (h: Combatant): string => `bb-ip@${h.id}:`;
/** Turns of the barbarian left (counting its current one) before the fright ends. */
const ipLeft = (t: Combatant, h: Combatant): number | undefined => {
  const e = t.effects.find((x) => x.startsWith(IP(h)));
  return e === undefined ? undefined : Number(e.slice(IP(h).length));
};
const frightenedBy = (t: Combatant, h: Combatant): boolean => t.conditions.some((c) => c.name === "frightened" && c.sourceId === h.id);

function endIntimidation(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  dropTags(t, (e) => e.startsWith(IP(h)));
  const before = t.conditions.length;
  t.conditions = t.conditions.filter((c) => !(c.name === "frightened" && c.sourceId === h.id));
  if (t.conditions.length < before && alive(t)) log(s, `${t.name} is no longer frightened of ${h.name} (${why}).`, "condition");
}

/** Creatures the barbarian can menace: within 30 ft, seen by it, able to see or hear it, not already menaced or immune. */
function ipTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((t) => alive(t) && t.id !== h.id && hostile(h, t) && feet(h, t) <= 30 && canSee(s, h, t)
    && (canSee(s, t, h) || !hasCondition(t, "deafened")) && !t.effects.includes(`bb-ip-immune@${h.id}`) && ipLeft(t, h) === undefined);
}
const menaced = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((t) => ipLeft(t, h) !== undefined);

// ---------------------------------------------------------------- hooks

export const berserker: SubclassHooks = {
  rageStart(_ctx, s, h) {
    if (hasF(h, "Frenzy") && isOn(h, "frenzy", false)) {
      addTag(h, "bb-frenzy");
      h.flags.push("turn:bb-frenzy-start");
      log(s, `${h.name} goes into a frenzy!`, "condition");
    }
    if (hasF(h, "Mindless Rage")) mindlessStart(s, h);
  },

  rageEnd(s, h) {
    if (h.effects.includes("bb-frenzy")) {
      dropTags(h, (e) => e === "bb-frenzy");
      // Frenzy (PHB p.49): one level of exhaustion when the rage ends; six levels kill (PHB p.291).
      h.exhaustion = Math.min(6, h.exhaustion + 1);
      log(s, `${h.name} is spent by the frenzy (exhaustion ${h.exhaustion}).`, "condition");
      if (h.exhaustion >= 6 && !h.dead) killCombatant(s, h, "dies of exhaustion");
    }
    if (hasF(h, "Mindless Rage")) mindlessEnd(s, h);
  },

  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Frenzy")) {
      if (!raging(h)) rows.push(toggleRow(h, "sub-frenzy-toggle", "Frenzy", "frenzy", false, "frenzy when you next rage: a melee weapon attack as a bonus action on each later turn, 1 level of exhaustion when the rage ends"));
      else if (h.effects.includes("bb-frenzy")) rows.push({
        id: "sub-frenzy-attack", name: "Frenzy attack", cost: "bonus", target: "foe", detail: "one melee weapon attack",
        blocked: why([h.turn.bonus, "no bonus action left"], [!h.flags.includes("turn:bb-frenzy-start"), "from your next turn on"], [enemiesOf(s, h).some((e) => meleeOptions(s, h, e).length > 0), "no foe within reach"]),
      });
    }
    if (hasF(h, "Intimidating Presence")) {
      rows.push({ id: "sub-intimidate", name: "Intimidating Presence", cost: "action", target: "foe", detail: `a creature within 30 ft: WIS save DC ${dcOf(h, "cha")} or frightened of you until the end of your next turn`, blocked: why([h.turn.action, "no action left"], [ipTargets(s, h).length > 0, "no creature within 30 ft to menace"]) });
      const held = menaced(s, h).filter((t) => frightenedBy(t, h));
      if (held.length > 0) rows.push({ id: "sub-intimidate-extend", name: "Intimidating Presence: keep menacing", cost: "action", target: "none", detail: `${held.map((t) => t.name).join(", ")} stays frightened until the end of your next turn`, blocked: why([h.turn.action, "no action left"]) });
    }
    return rows;
  },

  targets(s, h, id) {
    if (id === "sub-frenzy-attack") return enemiesOf(s, h).filter((e) => meleeOptions(s, h, e).length > 0);
    if (id === "sub-intimidate") return ipTargets(s, h);
    return [];
  },

  use(ctx, s, h, id, target) {
    switch (id) {
      case "sub-frenzy-toggle": flip(s, h, "frenzy", false, "Frenzy on the next rage"); return;
      case "sub-frenzy-attack": {
        const t = target as Combatant;
        pay(h, "bonus");
        log(s, `${h.name} strikes in a frenzy.`, "info");
        meleeStrike(ctx, s, h, t);
        return;
      }
      case "sub-intimidate": {
        const t = target as Combatant;
        need(ipTargets(s, h).some((x) => x.id === t.id), `${t.name} cannot be menaced`);
        pay(h, "action");
        const dc = dcOf(h, "cha");
        log(s, `${h.name} menaces ${t.name} (Intimidating Presence).`, "info");
        if (featureSave(ctx, s, t, "wis", dc, "Intimidating Presence", ["frightened"])) {
          t.effects.push(`bb-ip-immune@${h.id}`);
          fx(s, h, "Intimidating Presence", "aura", { target: t, outcome: "saved" });
          return;
        }
        if (addCondition(t, { name: "frightened", sourceId: h.id })) {
          // Until the end of the barbarian's next turn: this turn's end and the next one's (turnEnd counts down).
          t.effects.push(`${IP(h)}2`);
          log(s, `${t.name} is frightened of ${h.name}.`, "condition");
          fx(s, h, "Intimidating Presence", "aura", { target: t, outcome: "failed-save" });
        } else log(s, `${t.name} cannot be frightened.`, "condition");
        return;
      }
      case "sub-intimidate-extend": {
        const held = menaced(s, h).filter((t) => frightenedBy(t, h));
        need(held.length > 0, "nobody is frightened of you");
        pay(h, "action");
        for (const t of held) { dropTags(t, (e) => e.startsWith(IP(h))); t.effects.push(`${IP(h)}2`); log(s, `${h.name} keeps ${t.name} frightened.`, "info"); }
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  turnEnd(_ctx, s, h) {
    for (const t of menaced(s, h)) {
      if (!frightenedBy(t, h)) { dropTags(t, (e) => e.startsWith(IP(h))); continue; }
      const n = (ipLeft(t, h) ?? 1) - 1;
      if (n <= 0) endIntimidation(s, h, t, "the menace passes");
      else { dropTags(t, (e) => e.startsWith(IP(h))); t.effects.push(`${IP(h)}${n}`); }
    }
  },

  anyTurnEnd(_ctx, s, h, actor) {
    if (ipLeft(actor, h) === undefined || actor.id === h.id) return;
    if (feet(h, actor) > 60 || coverFor(s, h.pos, actor) === "total") endIntimidation(s, h, actor, "it got away");
  },

  // Retaliation (PHB p.50): damage from a creature within 5 ft answered with a melee weapon attack, using the reaction.
  afterDamage(ctx, s, h, target, dealt, _type, info) {
    const by = info.by;
    if (target.id !== h.id || dealt <= 0 || !by || by.id === h.id || !hasF(h, "Retaliation") || !alive(by) || h.dead || s.over) return;
    if (!reacts(h) || feet(h, by) > 5 || meleeOptions(s, h, by).length === 0) return;
    h.turn.reaction = false;
    log(s, `${h.name} retaliates against ${by.name}!`, "info");
    meleeStrike(ctx, s, h, by);
  },

  aiBefore(_ctx, s, h, usable, tryUse) {
    // Frenzy when the fight looks long; it costs a level of exhaustion only once the rage ends.
    if (hasF(h, "Frenzy") && !raging(h)) {
      const foes = enemiesOf(s, h).filter(conscious);
      const hard = foes.length >= 2 || foes.some((f) => f.hp >= 30);
      if (isOn(h, "frenzy", false) !== hard) tryUse("sub-frenzy-toggle");
    }
    // Menace a foe only when no foe can be reached to strike this turn.
    if (usable("sub-intimidate") && !isIncapacitated(h)) {
      const reach = Math.max(5, ...h.attacks.filter((o) => o.melee && o.kind === "attack").map((o) => o.reach));
      const strikable = enemiesOf(s, h).some((e) => conscious(e) && feet(h, e) <= h.turn.movement + reach);
      const ranged = h.attacks.some((o) => o.kind === "attack" && o.ranged);
      const t = ipTargets(s, h).filter((x) => conscious(x)).sort((a, b) => b.hp - a.hp)[0];
      if (!strikable && !ranged && t && tryUse("sub-intimidate", { targetId: t.id })) return true;
    }
    return false;
  },

  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-frenzy-attack")) return;
    const t = enemiesOf(s, h).filter((e) => conscious(e) && meleeOptions(s, h, e).length > 0).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-frenzy-attack", { targetId: t.id });
  },
};
