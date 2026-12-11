/**
 * Path of the Storm Herald (XGtE p.10-11). The environment (Desert, Sea or Tundra) is chosen with Storm Aura (common.ts
 * barbarianChoice; Sea until one is recorded) and travels into the fight as the tag "bb-storm:".
 *
 * - Storm Aura: while raging, a 10-foot aura that does not reach through total cover. Its effect activates when the barbarian
 *   rages and again as a bonus action on each of its turns. Save DC 8 + proficiency + Constitution.
 *   Desert: every other creature in the aura takes 2 fire damage (3 at 5th level, 4 at 10th, 5 at 15th, 6 at 20th).
 *   Sea: one other creature it can see in the aura makes a Dexterity save: 1d6 lightning, half on a success (2d6 at 10th, 3d6 at
 *   15th, 4d6 at 20th). On entering the rage the target is picked for the player (the healthiest foe in the aura).
 *   Tundra: each creature of its choice in the aura (its side, itself included) gains 2 temporary hit points (3/4/5/6 as Desert).
 * - Storm Soul: resistance to fire (Desert), lightning (Sea) or cold (Tundra); Sea also a 30-ft swimming speed. Heat, cold and
 *   water breathing, igniting and freezing by touch are outside a fight.
 * - Shielding Storm: allies in the aura share that resistance while the barbarian rages.
 * - Raging Storm, while raging. Desert: right after a creature in the aura hits the barbarian with an attack, the reaction makes it
 *   save (Dexterity) or take fire damage equal to half the barbarian level. Sea: when the barbarian hits a creature in the aura
 *   with an attack, the reaction makes it save (Strength) or fall prone. Tundra: each time the aura activates, one creature it
 *   can see in the aura saves (Strength) or has speed 0 until the start of the barbarian's next turn. Reactions are used
 *   automatically; the Tundra target is the healthiest foe in the aura.
 */
import { type Combatant, type CombatState, type Ctx, addCondition, alive, canSee, conscious, coverFor, enemiesOf, hasCondition, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, dealDamage, feet, featureSave, fx, hasF, hostile, lvl, reacts } from "../kit.js";
import { barbarianChoice, choiceOf, giveTemp, need, pay, raging } from "./common.js";

const RESIST: Record<string, string> = { desert: "fire", sea: "lightning", tundra: "cold" };
const env = (h: Combatant): string | undefined => (hasF(h, "Storm Aura") ? choiceOf(h, "storm") : undefined);
/** In the aura: within 10 ft and not behind total cover from the barbarian. */
const inAura = (s: CombatState, h: Combatant, o: Combatant): boolean => alive(o) && feet(h, o) <= 10 && (o.id === h.id || coverFor(s, h.pos, o) !== "total");
/** Desert damage and Tundra temporary hit points: 2, 3 at 5th level, 4 at 10th, 5 at 15th, 6 at 20th. */
const flat = (h: Combatant): number => { const L = lvl(h); return L >= 20 ? 6 : L >= 15 ? 5 : L >= 10 ? 4 : L >= 5 ? 3 : 2; };
/** Sea lightning: 1d6, 2d6 at 10th level, 3d6 at 15th, 4d6 at 20th. */
const seaDice = (h: Combatant): string => { const L = lvl(h); return `${L >= 20 ? 4 : L >= 15 ? 3 : L >= 10 ? 2 : 1}d6`; };
const seaTargets = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((o) => o.id !== h.id && inAura(s, h, o) && canSee(s, h, o));
const FROZEN = (h: Combatant): string => `bb-frozen@${h.id}:`;

/** Tundra Raging Storm: speed 0 until the start of the barbarian's next turn (the old speeds ride in the tag). */
function freeze(ctx: Ctx, s: CombatState, h: Combatant): void {
  const t = seaTargets(s, h).filter((o) => hostile(h, o) && conscious(o) && !o.effects.some((e) => e.startsWith(FROZEN(h)))).sort((a, b) => b.hp - a.hp)[0];
  if (!t) return;
  if (featureSave(ctx, s, t, "str", dcOf(h, "con"), "Raging Storm")) return;
  t.effects.push(`${FROZEN(h)}${t.speed}:${t.flySpeed}:${t.swimSpeed}`);
  t.speed = 0; t.flySpeed = 0; t.swimSpeed = 0; t.turn.movement = 0;
  log(s, `Frost locks ${t.name} in place (speed 0).`, "condition");
}
function thaw(s: CombatState, h: Combatant): void {
  for (const c of s.combatants) {
    const e = c.effects.find((x) => x.startsWith(FROZEN(h)));
    if (!e) continue;
    const [sp, fly, swim] = e.slice(FROZEN(h).length).split(":").map(Number) as [number, number, number];
    c.speed = sp; c.flySpeed = fly; c.swimSpeed = swim;
    c.effects = c.effects.filter((x) => x !== e);
    if (alive(c)) log(s, `${c.name} thaws.`, "condition");
  }
}

/** The aura's effect activates (on raging, or the bonus action); `target` is Sea's creature. */
function activate(ctx: Ctx, s: CombatState, h: Combatant, target?: Combatant): void {
  const e = env(h);
  if (!e) return;
  const n = flat(h);
  if (e === "desert") {
    const hit = s.combatants.filter((o) => o.id !== h.id && inAura(s, h, o));
    log(s, `${h.name}'s desert storm scorches everything nearby.`, "spell");
    fx(s, h, "Storm Aura", "aura", { damageType: "fire" });
    for (const o of hit) if (alive(o)) dealDamage(ctx, s, h, o, String(n), "fire", "Storm Aura");
  } else if (e === "sea") {
    const t = target ?? seaTargets(s, h).filter((o) => hostile(h, o) && conscious(o)).sort((a, b) => b.hp - a.hp)[0];
    if (t) {
      log(s, `Lightning from ${h.name}'s storm lashes ${t.name}.`, "spell");
      const ok = featureSave(ctx, s, t, "dex", dcOf(h, "con"), "Storm Aura");
      dealDamage(ctx, s, h, t, seaDice(h), "lightning", "Storm Aura", { halve: ok });
    } else log(s, `${h.name}'s storm finds no one to strike.`, "spell");
  } else if (e === "tundra") {
    log(s, `Icy spirits gather around ${h.name}.`, "spell");
    fx(s, h, "Storm Aura", "aura", { damageType: "cold" });
    for (const o of s.combatants.filter((x) => x.side === h.side && !x.dead && inAura(s, h, x))) giveTemp(s, o, n, "Storm Aura");
    if (hasF(h, "Raging Storm")) freeze(ctx, s, h);
  }
}

export const stormHerald: SubclassHooks = {
  tags(_data, ch) { return [`bb-storm:${barbarianChoice(ch, "Storm Aura").toLowerCase()}`]; },

  // Storm Soul: the environment's resistance for good; Sea swims at 30 ft.
  build(_data, _ch, c) {
    const e = env(c);
    if (!e || !hasF(c, "Storm Soul")) return;
    const type = RESIST[e] as string;
    if (!c.resist.includes(type)) c.resist.push(type);
    if (e === "sea") c.swimSpeed = Math.max(c.swimSpeed, 30);
  },

  // Shielding Storm: allies in the aura share the resistance.
  resists(s, h, target, type) {
    const e = env(h);
    return Boolean(e && hasF(h, "Shielding Storm") && raging(h) && target.id !== h.id && target.side === h.side && RESIST[e] === type && inAura(s, h, target));
  },

  rageStart(ctx, s, h) { activate(ctx, s, h); },

  rows(_ctx, s, h, why) {
    const e = env(h);
    if (!e) return [];
    const what = e === "desert" ? `${flat(h)} fire to every other creature within 10 ft, allies too` : e === "sea" ? `a creature within 10 ft: DEX save DC ${dcOf(h, "con")} or ${seaDice(h)} lightning (half on a save)` : `you and allies within 10 ft gain ${flat(h)} temporary HP`;
    const row: FeatureRow = { id: "sub-storm-aura", name: `Storm Aura (${e})`, cost: "bonus", target: e === "sea" ? "foe" : "none", detail: what, blocked: why([h.turn.bonus, "no bonus action left"], [raging(h), "only while raging"], [e !== "sea" || seaTargets(s, h).length > 0, "nobody in your aura"]) };
    return [row];
  },
  targets(s, h, id) { return id === "sub-storm-aura" ? seaTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    need(id === "sub-storm-aura", `unknown feature ${id}`);
    if (env(h) === "sea") need(target !== undefined && seaTargets(s, h).some((o) => o.id === target.id), "pick a creature in your aura");
    pay(h, "bonus");
    activate(ctx, s, h, target);
  },

  whenHit(ctx, s, h, attacker, target) {
    if (!hasF(h, "Raging Storm") || !raging(h) || s.over) return;
    const e = env(h);
    // Desert: the reaction burns a creature in the aura that just hit the barbarian.
    if (e === "desert" && target.id === h.id && attacker.id !== h.id && alive(attacker) && inAura(s, h, attacker) && reacts(h)) {
      h.turn.reaction = false;
      log(s, `${h.name}'s storm flares at ${attacker.name} (Raging Storm).`, "spell");
      if (!featureSave(ctx, s, attacker, "dex", dcOf(h, "con"), "Raging Storm")) dealDamage(ctx, s, h, attacker, String(Math.floor(lvl(h) / 2)), "fire", "Raging Storm");
    }
    // Sea: the reaction knocks a creature in the aura that the barbarian just hit off its feet.
    if (e === "sea" && attacker.id === h.id && target.id !== h.id && alive(target) && target.hp > 0 && inAura(s, h, target) && !hasCondition(target, "prone") && reacts(h)) {
      h.turn.reaction = false;
      log(s, `A wave of ${h.name}'s storm crashes into ${target.name} (Raging Storm).`, "spell");
      if (!featureSave(ctx, s, target, "str", dcOf(h, "con"), "Raging Storm") && addCondition(target, { name: "prone" })) log(s, `${target.name} is knocked prone.`, "condition");
    }
  },

  turnStart(_ctx, s, h) { thaw(s, h); },
  // A barbarian who died gets no next turn: the frost lets go at the next turn instead.
  anyTurnStart(_ctx, s, h) { if (h.dead) thaw(s, h); },

  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-storm-aura")) return;
    const e = env(h);
    const foes = enemiesOf(s, h).filter((o) => conscious(o) && inAura(s, h, o));
    if (e === "sea") { const t = seaTargets(s, h).filter((o) => hostile(h, o) && conscious(o)).sort((a, b) => a.hp - b.hp)[0]; if (t) tryUse("sub-storm-aura", { targetId: t.id }); return; }
    if (e === "desert") { const friends = s.combatants.filter((o) => o.side === h.side && o.id !== h.id && inAura(s, h, o)); if (foes.length > 0 && friends.length === 0) tryUse("sub-storm-aura"); return; }
    if (e === "tundra") { const gain = s.combatants.some((o) => o.side === h.side && !o.dead && inAura(s, h, o) && o.temp < flat(h)); if (gain || (hasF(h, "Raging Storm") && foes.length > 0)) tryUse("sub-storm-aura"); }
  },
};
