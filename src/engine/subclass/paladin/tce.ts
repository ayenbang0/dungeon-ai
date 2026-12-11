/**
 * Tasha's Cauldron oaths in a fight: Glory (TCE p.53) and the Watchers (TCE p.54).
 */
import { type Combatant, type CombatState, alive, canSee, conscious, distance, effectiveSpeed, isIncapacitated, log } from "../../combat.js";
import { roll } from "../../dice.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import { abilityMod } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, hostile, isTurnOf, left, lvl, oncePerTurn, reacts, spend, weaponAttack, weaponOptions } from "../kit.js";
import {
  EXTRAPLANAR, auraFeet, cd, cdRow, cdSave, cha1, dropTag, expired, flipToggle, foesWithin, friendsWithin, hears, isType, need, pay, payCd, poolRow,
  setTag, spendPoolOrSlot, tagged, toggleRow, turnFoes, turnUpkeep, until, wants,
} from "./common.js";
import { foeNear, hardFight } from "./phb.js";

// ================================================================ Oath of Glory (TCE p.53)

/** Spell slots the holder has left: Divine Smite spends one, which tells it from Improved Divine Smite (same damage source). */
const slotSum = (h: Combatant): number => h.slots.reduce((a, b) => a + b, 0);

/**
 * Inspiring Smite (TCE p.53): immediately after dealing damage with Divine Smite, the paladin's Channel Divinity and bonus action give
 * 2d8 + paladin level temporary hit points, divided among creatures of its choice within 30 ft (itself included). They go to the
 * most wounded conscious allies, up to three, in equal shares (temporary hit points don't stack: a share only helps above what the
 * creature already has).
 */
function inspiringSmite(s: CombatState, h: Combatant, total: number): void {
  const near = friendsWithin(s, h, 30).filter((o) => conscious(o) && o.hp > 0);
  const hurt = near.filter((o) => o.hp < o.maxHp).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp).slice(0, 3);
  const who = hurt.length > 0 ? hurt : [h];
  const share = Math.floor(total / who.length);
  let rest = total - share * who.length;
  const parts: string[] = [];
  for (const o of who) {
    const n = share + (rest > 0 ? 1 : 0);
    if (rest > 0) rest -= 1;
    o.temp = Math.max(o.temp, n);
    parts.push(`${o.name} ${n}`);
  }
  log(s, `${h.name}'s Inspiring Smite heartens allies with ${total} temporary HP (${parts.join(", ")}).`, "heal");
  fx(s, h, "Inspiring Smite", "aura", { impacts: who.map((o) => ({ pos: { ...o.pos }, outcome: "buffed" as const })) });
}

/** Aura of Alacrity on an ally this turn: "alacrity:<speed added>:<movement added>@<paladin>". */
function endAlacrity(h: Combatant, c: Combatant): void {
  const v = tagged(c, "alacrity", h);
  if (v === undefined) return;
  const [sp, mv] = v.split(":").map(Number);
  c.speed -= sp as number;
  c.turn.movement = Math.max(0, c.turn.movement - (mv as number));
  dropTag(c, "alacrity", h);
}

export const glory: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => ({
    // Glorious Defense (TCE p.54): Charisma modifier (minimum once) per long rest. Living Legend (TCE p.54): once per long rest.
    ...(ch.level >= 15 ? { "Glorious Defense": { max: Math.max(1, abilityMod(ch.abilities.cha)), per: "long" as const } } : {}),
    ...(ch.level >= 20 ? { "Living Legend": { max: 1, per: "long" as const } } : {}),
  }),
  // Aura of Alacrity (TCE p.54): the paladin's walking speed increases by 10 feet.
  speedBonus: (_d, ch) => (ch.level >= 7 ? 10 : 0),
  rows(_ctx, _s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity")) {
      rows.push(cdRow(h, why, "sub-peerless-athlete", "Peerless Athlete", "bonus", "none", "advantage on Athletics and Acrobatics checks (grapples, shoves, escapes) for 10 minutes", [tagged(h, "athlete") === undefined, "already active"]));
      rows.push(toggleRow(h, "inspiring-smite", `Inspiring Smite (auto, ${cd(h)} Channel Divinity left)`, "after a Divine Smite on your turn: bonus action, 2d8 + level temporary HP to allies within 30 ft", false));
    }
    if (hasF(h, "Glorious Defense")) rows.push(toggleRow(h, "glorious-defense", `Glorious Defense (auto, ${left(h, "Glorious Defense")} left)`, `reaction: +${cha1(h)} AC when it turns a hit on you or an ally within 10 ft into a miss, then strike back`, true));
    if (hasF(h, "Living Legend")) rows.push(poolRow(h, why, "sub-living-legend", "Living Legend", "Living Legend", "bonus", "1 minute: one missed weapon attack per turn hits, reroll a failed save as a reaction", true, [tagged(h, "legend") === undefined, "already active"]));
    return rows;
  },
  use(_ctx, s, h, id) {
    if (id === "sub-auto-inspiring-smite") { flipToggle(s, h, "inspiring-smite", false, "Inspiring Smite"); return; }
    if (id === "sub-auto-glorious-defense") { flipToggle(s, h, "glorious-defense", true, "Glorious Defense"); return; }
    if (id === "sub-peerless-athlete") {
      need(tagged(h, "athlete") === undefined, "Peerless Athlete is already active");
      payCd(h, "bonus");
      // 10 minutes. Doubled carrying capacity and longer jumps are not modelled in a fight.
      setTag(h, "athlete", until(s, 100));
      log(s, `${h.name} is a Peerless Athlete (advantage on Athletics and Acrobatics).`, "spell");
      fx(s, h, "Peerless Athlete", "buff", { target: h, outcome: "buffed" });
    } else if (id === "sub-living-legend") {
      need(tagged(h, "legend") === undefined, "Living Legend is already active");
      pay(h, "bonus");
      const note = spendPoolOrSlot(h, "Living Legend", true);
      setTag(h, "legend", until(s));
      log(s, `${h.name} becomes a Living Legend${note}!`, "spell");
      fx(s, h, "Living Legend", "buff", { target: h, outcome: "buffed" });
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "athlete")) { dropTag(h, "athlete"); log(s, `${h.name}'s Peerless Athlete ends.`, "condition"); }
    if (expired(s, h, "legend")) { dropTag(h, "legend"); log(s, `${h.name} is no longer a Living Legend.`, "condition"); }
  },
  checkAdvantage(_s, h, skill) { return tagged(h, "athlete") !== undefined && (skill === "athletics" || skill === "acrobatics"); },
  // Aura of Alacrity: an ally that starts its turn within 5 ft (10 ft at 18th) of the paladin, who isn't incapacitated, has +10 ft
  // walking speed until the end of that turn.
  anyTurnStart(_ctx, s, h, actor) {
    if (!hasF(h, "Aura of Alacrity") || actor.id === h.id || actor.side !== h.side || h.dead || isIncapacitated(h)) return;
    if (distance(h.pos, actor.pos) > (lvl(h) >= 18 ? 10 : 5)) return;
    const before = effectiveSpeed(actor);
    actor.speed += 10;
    const added = Math.max(0, effectiveSpeed(actor) - before);
    actor.turn.movement += added;
    setTag(actor, "alacrity", `10:${added}`, h);
    void s;
  },
  anyTurnEnd(_ctx, _s, h, actor) { endAlacrity(h, actor); },
  afterRoll(_ctx, s, h, attacker, target, opt, r) {
    // A stale counterattack mark from an attack that never reached onMiss (a spell attack).
    h.flags = h.flags.filter((f) => !f.startsWith("glorious-counter:"));
    // Living Legend: once on each of its turns, a missed weapon attack hits instead (a natural 1 can't be turned: the engine doesn't
    // let a hook overrule it).
    if (attacker.id === h.id && tagged(h, "legend") !== undefined && opt.weapon && !r.hit && r.d20 !== 1 && isTurnOf(s, h) && oncePerTurn(s, h, "living-legend")) {
      log(s, `${h.name}'s legend turns the miss into a hit (Living Legend).`, "info");
      return { add: r.ac - r.total };
    }
    // Glorious Defense (TCE p.54): when the paladin or a creature it can see within 10 ft is hit by an attack roll, its reaction adds its
    // Charisma modifier (minimum +1) to that creature's AC against the attack; played only when that turns the hit into a miss.
    if (!hasF(h, "Glorious Defense") || left(h, "Glorious Defense") < 1 || !r.hit || r.crit || !reacts(h) || !hostile(h, attacker)) return;
    if (target.side !== h.side || (target.id !== h.id && (distance(h.pos, target.pos) > 10 || !canSee(s, h, target)))) return;
    const b = cha1(h);
    if (r.total - b >= r.ac || !wants(h, "glorious-defense", true, () => true)) return;
    h.turn.reaction = false;
    spend(h, "Glorious Defense");
    h.flags.push(`glorious-counter:${attacker.id}`);
    log(s, `${h.name} turns the blow aside: +${b} AC for ${target.name} (Glorious Defense).`, "info");
    fx(s, h, "Glorious Defense", "defend", { target, outcome: "buffed" });
    return { add: -b };
  },
  whenHit(_ctx, _s, h, attacker) { if (attacker.id === h.id) dropTag(h, "glory-slots"); },
  // ... and when the attack misses, one weapon attack against the attacker as part of that reaction, if it is in the weapon's range.
  onMiss(ctx, s, h, attacker) {
    if (attacker.id === h.id) dropTag(h, "glory-slots");
    const mark = `glorious-counter:${attacker.id}`;
    if (!h.flags.includes(mark)) return;
    h.flags = h.flags.filter((f) => f !== mark);
    if (h.dead || isIncapacitated(h) || !alive(attacker) || attacker.hp <= 0 || s.over || weaponOptions(s, h, attacker).length === 0) return;
    log(s, `${h.name} answers with a glorious strike.`, "info");
    weaponAttack(ctx, s, h, attacker);
  },
  // Living Legend: a failed save may be rerolled with the reaction (a natural 1 is not offered to the hook).
  saveFail(_ctx, s, h, c) {
    if (c.id !== h.id || tagged(h, "legend") === undefined || !reacts(h)) return;
    h.turn.reaction = false;
    log(s, `${h.name} defies fate (Living Legend).`, "info");
    return { reroll: true, note: "Living Legend reroll" };
  },
  beforeRoll(_ctx, _s, h, attacker) {
    // Remember the slots before the paladin's attack: a Divine Smite spends one.
    if (attacker.id === h.id) setTag(h, "glory-slots", slotSum(h));
  },
  afterDamage(ctx, s, h, target, dealt, _type, info) {
    if (info.by?.id !== h.id || info.source !== "Divine Smite" || dealt <= 0 || !hasF(h, "Channel Divinity")) return;
    const before = Number(tagged(h, "glory-slots") ?? -1);
    dropTag(h, "glory-slots");
    if (before <= slotSum(h) || cd(h) < 1 || !h.turn.bonus || !isTurnOf(s, h) || isIncapacitated(h)) return;
    if (!wants(h, "inspiring-smite", false, () => true)) return;
    h.turn.bonus = false;
    spend(h, "Channel Divinity");
    const r = roll(`2d8+${lvl(h)}`, ctx.rng);
    inspiringSmite(s, h, r.total);
    void target;
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Living Legend in a long fight, before attacking.
    if (usable("sub-living-legend") && left(h, "Living Legend") > 0 && hardFight(s, h) && foeNear(s, h, 5)) tryUse("sub-living-legend");
    return false;
  },
};

// ================================================================ Oath of the Watchers (TCE p.54)

/** Mortal Bulwark (TCE p.55): 1 minute of truesight 120 ft, "bulwark:<until>:<truesight before>". */
function endBulwark(s: CombatState, h: Combatant): void {
  const v = tagged(h, "bulwark");
  if (v === undefined) return;
  h.senses.truesight = Number(v.split(":")[1] ?? 0);
  dropTag(h, "bulwark");
  log(s, `${h.name}'s Mortal Bulwark fades.`, "condition");
}

/** Allies Watcher's Will can choose: seen, within 30 ft, the nearest first, up to the Charisma modifier (minimum one). */
const willAllies = (s: CombatState, h: Combatant): Combatant[] =>
  friendsWithin(s, h, 30).filter((o) => o.id !== h.id && conscious(o) && canSee(s, h, o)).sort((a, b) => distance(h.pos, a.pos) - distance(h.pos, b.pos)).slice(0, cha1(h));

export const watchers: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Mortal Bulwark": { max: 1, per: "long" } } : {}),
  rows(_ctx, _s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity")) {
      rows.push(cdRow(h, why, "sub-watchers-will", "Watcher's Will", "action", "none", `you and up to ${cha1(h)} allies within 30 ft: advantage on Int, Wis and Cha saves for 1 minute`));
      rows.push(cdRow(h, why, "sub-abjure-extraplanar", "Abjure the Extraplanar", "action", "none", "aberrations, celestials, elementals, fey and fiends within 30 ft: Wis save or turned"));
    }
    if (hasF(h, "Mortal Bulwark")) rows.push(poolRow(h, why, "sub-mortal-bulwark", "Mortal Bulwark", "Mortal Bulwark", "bonus", "1 minute: truesight 120 ft, advantage against extraplanar creatures, banish them on a hit", true, [tagged(h, "bulwark") === undefined, "already active"]));
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-watchers-will") {
      payCd(h, "action");
      const who = [h, ...willAllies(s, h)];
      for (const o of who) setTag(o, "watch-will", until(s), h);
      log(s, `${h.name} steels minds against the extraplanar: ${who.map((o) => o.name).join(", ")} (Watcher's Will).`, "spell");
      fx(s, h, "Watcher's Will", "aura", { impacts: who.map((o) => ({ pos: { ...o.pos }, outcome: "buffed" as const })) });
    } else if (id === "sub-abjure-extraplanar") {
      payCd(h, "action");
      // "Each aberration, celestial, elemental, fey, or fiend within 30 feet of you that can hear you."
      turnFoes(ctx, s, h, "Abjure the Extraplanar", (e) => isType(e, EXTRAPLANAR), (e) => hears(e));
    } else if (id === "sub-mortal-bulwark") {
      need(tagged(h, "bulwark") === undefined, "Mortal Bulwark is already active");
      pay(h, "bonus");
      const note = spendPoolOrSlot(h, "Mortal Bulwark", true);
      setTag(h, "bulwark", `${until(s)}:${h.senses.truesight}`);
      h.senses.truesight = Math.max(120, h.senses.truesight);
      log(s, `${h.name} becomes a Mortal Bulwark${note}!`, "spell");
      fx(s, h, "Mortal Bulwark", "buff", { target: h, outcome: "buffed" });
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "bulwark")) endBulwark(s, h);
    for (const o of s.combatants) if (expired(s, o, "watch-will", h)) dropTag(o, "watch-will", h);
  },
  anyTurnStart(_ctx, s, h, actor) { turnUpkeep(s, h, actor); },
  // Watcher's Will: advantage on Intelligence, Wisdom and Charisma saves.
  saveAdvantage(_s, h, c, ab) { return (ab === "int" || ab === "wis" || ab === "cha") && tagged(c, "watch-will", h) !== undefined; },
  // Aura of the Sentinel (TCE p.55): while not incapacitated, the paladin and creatures of its choice (its allies) within 10 ft (30 ft
  // at 18th) add its proficiency bonus to initiative.
  initiativeAura(_ctx, _s, h, c) {
    if (!hasF(h, "Aura of the Sentinel") || h.dead || isIncapacitated(h) || c.side !== h.side || distance(h.pos, c.pos) > auraFeet(h)) return 0;
    return h.proficiency;
  },
  // Mortal Bulwark: advantage on attack rolls against aberrations, celestials, elementals, fey and fiends.
  attackMods(_s, h, attacker, target) {
    if (attacker.id === h.id && tagged(h, "bulwark") !== undefined && isType(target, EXTRAPLANAR)) return { adv: ["Mortal Bulwark"] };
  },
  // ... and when it hits one of them with an attack and deals damage, a Charisma save or banishment to its native plane (assumed not to
  // be the plane of the fight); a success makes it immune to this banishment for 24 hours.
  whenHit(ctx, s, h, attacker, target, _opt, info) {
    if (attacker.id !== h.id || tagged(h, "bulwark") === undefined || !isType(target, EXTRAPLANAR) || (info.damage ?? 0) <= 0) return;
    if (!alive(target) || target.hp <= 0 || target.effects.includes(`bulwark-immune@${h.id}`)) return;
    const ok = cdSave(ctx, s, h, target, "cha", "Mortal Bulwark", []);
    if (ok) { target.effects.push(`bulwark-immune@${h.id}`); return; }
    target.flags.push("banished");
    log(s, `${target.name} is banished to its home plane (Mortal Bulwark)!`, "spell");
    fx(s, h, "Mortal Bulwark", "other", { target, outcome: "killed" });
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-mortal-bulwark") && left(h, "Mortal Bulwark") > 0 && foesWithin(s, h, 60).some((e) => isType(e, EXTRAPLANAR))) tryUse("sub-mortal-bulwark");
    if (usable("sub-abjure-extraplanar")) {
      const n = foesWithin(s, h, 30).filter((e) => isType(e, EXTRAPLANAR) && hears(e));
      if ((n.length >= 2 || (n.length === 1 && (n[0] as Combatant).hp >= 15)) && tryUse("sub-abjure-extraplanar")) return true;
    }
    return false;
  },
};
