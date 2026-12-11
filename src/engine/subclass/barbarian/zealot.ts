/**
 * Path of the Zealot (XGtE p.11-12). Divine Fury's damage type is chosen when the feature is gained (common.ts barbarianChoice;
 * Radiant until one is recorded) and travels into the fight as the tag "bb-fury:".
 *
 * - Divine Fury: while raging, the first creature it hits on each of its turns with a weapon attack takes 1d6 + half its
 *   barbarian level extra radiant or necrotic damage (the die doubles on a critical hit). A hit whose own damage kills the
 *   creature still uses it up.
 * - Fanatical Focus: while raging, a failed saving throw can be rerolled once per rage, keeping the new roll. (The engine hands a
 *   failed save to subclass hooks only when the d20 was not a 1.)
 * - Zealous Presence: a bonus action once per long rest: up to ten other creatures of its choice within 60 ft that can hear it
 *   gain advantage on attack rolls and saving throws until the start of its next turn.
 * - Warrior of the Gods: free resurrection spells, outside a fight.
 * - Rage Beyond Death: not wired. It needs a creature that stays conscious and acts at 0 hit points and dies only when its rage
 *   ends; the engine treats any creature at 0 hit points as incapacitated (combat.ts isIncapacitated) and kills a character at its
 *   third failed death save, so wiring it here would play it wrong.
 */
import { type Combatant, alive, conscious, enemiesOf, hasCondition, log } from "../../combat.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, dropTags, feet, fx, hasF, isTurnOf, left, lvl, oncePerTurn, spend } from "../kit.js";
import { barbarianChoice, choiceOf, pay, raging } from "./common.js";

const ZEAL = (h: Combatant): string => `bb-zealous@${h.id}`;
const furyType = (h: Combatant): string => choiceOf(h, "fury") ?? "radiant";
const hearers = (h: Combatant, all: readonly Combatant[]): Combatant[] =>
  all.filter((o) => o.id !== h.id && o.side === h.side && conscious(o) && !o.dead && feet(h, o) <= 60 && !hasCondition(o, "deafened")).sort((a, b) => feet(h, a) - feet(h, b)).slice(0, 10);

export const zealot: SubclassHooks = {
  tags(_data, ch) { return [`bb-fury:${barbarianChoice(ch, "Divine Fury").toLowerCase()}`]; },
  pools(_data, ch): Record<string, Pool> {
    return ch.level >= 10 ? { "Zealous Presence": { max: 1, per: "long" } } : {};
  },

  // Divine Fury: the first creature hit with a weapon on each of the barbarian's turns.
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !hasF(h, "Divine Fury") || !raging(h) || !opt.weapon || !isTurnOf(s, h) || info.spell) return 0;
    if (!oncePerTurn(s, h, "bb-fury")) return 0;
    const half = Math.floor(lvl(h) / 2);
    return dealDamage(ctx, s, h, target, half > 0 ? `1d6+${half}` : "1d6", furyType(h), "Divine Fury", { crit: info.crit, halve: info.halve });
  },
  // A hit that kills before Divine Fury could add to it still was the first hit of the turn.
  whenHit(_ctx, s, h, attacker, _target, opt, info) {
    if (attacker.id === h.id && hasF(h, "Divine Fury") && raging(h) && opt.weapon && isTurnOf(s, h) && !info.spell) oncePerTurn(s, h, "bb-fury");
  },

  // Fanatical Focus: one reroll of a failed save per rage.
  saveFail(_ctx, s, h, c) {
    if (c.id !== h.id || !hasF(h, "Fanatical Focus") || !raging(h) || h.effects.includes("bb-focus-used")) return;
    h.effects.push("bb-focus-used");
    log(s, `${h.name}'s divine fury steadies it (Fanatical Focus).`, "info");
    return { reroll: true, note: "Fanatical Focus reroll" };
  },
  rageStart(_ctx, _s, h) { dropTags(h, (e) => e === "bb-focus-used"); },
  rageEnd(_s, h) { dropTags(h, (e) => e === "bb-focus-used"); },

  rows(_ctx, s, h, why) {
    if (!hasF(h, "Zealous Presence")) return [];
    return [{ id: "sub-zealous-presence", name: "Zealous Presence", cost: "bonus", target: "none", detail: `up to ten allies within 60 ft gain advantage on attacks and saves until your next turn (${left(h, "Zealous Presence")} left)`, blocked: why([h.turn.bonus, "no bonus action left"], [left(h, "Zealous Presence") > 0, "used; returns on a long rest"], [hearers(h, s.combatants).length > 0, "no ally within 60 ft can hear you"]) }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-zealous-presence") throw new Error(`unknown feature ${id}`);
    pay(h, "bonus");
    spend(h, "Zealous Presence");
    const who = hearers(h, s.combatants);
    for (const o of who) if (!o.effects.includes(ZEAL(h))) o.effects.push(ZEAL(h));
    log(s, `${h.name} unleashes a divine battle cry: ${who.map((o) => o.name).join(", ")} fight with zeal (Zealous Presence).`, "info");
    fx(s, h, "Zealous Presence", "buff");
  },
  attackMods(_s, h, attacker) { if (attacker.effects.includes(ZEAL(h))) return { adv: ["zealous presence"] }; },
  saveAdvantage(_s, h, c) { return c.effects.includes(ZEAL(h)); },
  turnStart(_ctx, s, h) { for (const o of s.combatants) dropTags(o, (e) => e === ZEAL(h)); },
  // A barbarian who died gets no next turn: the cry fades at the next turn instead.
  anyTurnStart(_ctx, s, h) { if (h.dead) for (const o of s.combatants) dropTags(o, (e) => e === ZEAL(h)); },

  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-zealous-presence")) return;
    const foes = enemiesOf(s, h).filter((e) => alive(e) && conscious(e));
    if (hearers(h, s.combatants).length >= 2 && (foes.length >= 2 || foes.some((f) => f.hp >= 30))) tryUse("sub-zealous-presence");
  },
};
