/**
 * Path of Wild Magic (TCE p.25-26).
 *
 * - Wild Surge: when it rages the barbarian rolls a d8 on the Wild Magic table; the effect lasts while it rages ("bb-wm:<n>").
 *   Save DC 8 + proficiency + Constitution.
 *   1 Shadowy tendrils: each creature of its choice it can see within 30 ft (its foes) saves (Constitution) or takes 1d12
 *     necrotic; it gains 1d12 temporary hit points.
 *   2 Teleport up to 30 ft to an unoccupied space it can see; again as a bonus action on each of its turns while raging.
 *   3 An intangible spirit appears within 5 ft of a creature it can see within 30 ft and explodes at the end of the current turn:
 *     each creature within 5 ft of it saves (Dexterity) or takes 1d6 force; again as a bonus action on each of its turns.
 *   4 Its main weapon deals force damage and gains the thrown property (20/60 ft) until the rage ends. (The light property, which
 *     only matters for two-weapon fighting here, is not added.)
 *   5 A creature that hits it with an attack roll takes 1d6 force damage.
 *   6 +1 AC for it and for its allies within 10 ft (played as -1 to attack rolls against them).
 *   7 Not expressed: the ground within 15 ft becomes difficult terrain for its enemies only, and the engine's movement has no
 *     difficult terrain that depends on who moves.
 *   8 A bolt of light: another creature it can see within 30 ft saves (Constitution) or takes 1d6 radiant and is blinded until
 *     the start of its next turn; again as a bonus action on each of its turns.
 *   On entering the rage, the targets and places of 2, 3 and 8 are picked for the player (a foe for the bolt, the spot that catches
 *   the most foes and no allies for the spirit, a cell next to the nearest foe for the teleport).
 * - Bolstering Magic: an action, proficiency bonus times per long rest, touching a creature: for 10 minutes it adds a d3 to its
 *   attack rolls (ability checks are not hooked here). The slot-restoring option is not wired: a combatant does not know how many
 *   slots it had, only how many are left. "Once per creature until a long rest" is kept for the fight.
 * - Unstable Backlash: while raging, after taking damage or failing a saving throw, the reaction rolls again on the table and the
 *   new effect replaces the current one. Used automatically when the current effect gives nothing more (1, 7 or none).
 * - Controlled Surge: two rolls and the barbarian picks (any effect on a double); picked here by a fixed preference.
 * - Magic Awareness: sensing magic, outside a fight.
 */
import {
  type Combatant, type CombatState, type Ctx, addCondition, alive, canSee, conscious, enemiesOf, hasCondition, lightField, log,
} from "../../combat.js";
import { roll } from "../../dice.js";
import { type Pos, distanceFeet, inBounds, perceives, propsAt, samePos } from "../../environment.js";
import type { FeatureRow } from "../../features.js";
import { proficiencyBonus } from "../../tables.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, dealDamage, dropTags, feet, featureSave, fx, hasF, hostile, left, reacts, spend, tag } from "../kit.js";
import { giveTemp, need, pay, raging } from "./common.js";

const surgeOf = (h: Combatant): number | undefined => { const v = tag(h, "bb-wm:"); return v === undefined ? undefined : Number(v); };
const SPIRIT = (h: Combatant): string => `bb-wm-spirit@${h.id}:`;
const BOLSTER = (h: Combatant): string => `bb-bolster@${h.id}`;
const NAMES = ["", "shadowy tendrils", "a teleport", "an exploding spirit", "a force weapon", "retributive magic", "protective lights", "vines", "a bolt of light"];

/** A cell the barbarian could teleport to: within 30 ft, on the map, open, unoccupied, and seen. */
function canLand(s: CombatState, h: Combatant, p: Pos): boolean {
  if (!inBounds(s.env, p) || !propsAt(s.env, p).passable || distanceFeet(h.pos, p) > 30 || samePos(p, h.pos)) return false;
  if (s.combatants.some((o) => alive(o) && samePos(o.pos, p))) return false;
  return perceives(s.env, lightField(s), { pos: h.pos, senses: h.senses, blinded: hasCondition(h, "blinded"), seesInvisible: false }, { pos: p, invisible: false, flying: false }).sight !== "unseen";
}
/** A cell next to the nearest conscious foe the barbarian could teleport to (its own cell's distance must improve). */
function teleportSpot(s: CombatState, h: Combatant): Pos | undefined {
  const foe = enemiesOf(s, h).filter(conscious).sort((a, b) => feet(h, a) - feet(h, b))[0];
  if (!foe || feet(h, foe) <= 5) return undefined;
  const spots: Pos[] = [];
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) { const p = { x: foe.pos.x + dx, y: foe.pos.y + dy }; if (canLand(s, h, p)) spots.push(p); }
  return spots.sort((a, b) => distanceFeet(h.pos, a) - distanceFeet(h.pos, b))[0];
}
/** Spirit places: within 5 ft of a creature the barbarian can see within 30 ft. */
function canSummon(s: CombatState, h: Combatant, p: Pos): boolean {
  return inBounds(s.env, p) && s.combatants.some((o) => alive(o) && feet(h, o) <= 30 && canSee(s, h, o) && distanceFeet(o.pos, p) <= 5);
}
const caught = (s: CombatState, p: Pos): Combatant[] => s.combatants.filter((o) => alive(o) && distanceFeet(o.pos, p) <= 5);
/** The spirit place that catches the most foes and no allies (undefined when none catches a foe without an ally). */
function spiritSpot(s: CombatState, h: Combatant): Pos | undefined {
  let best: Pos | undefined, score = 0;
  for (const f of enemiesOf(s, h).filter((e) => conscious(e) && feet(h, e) <= 30 && canSee(s, h, e))) {
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const p = { x: f.pos.x + dx, y: f.pos.y + dy };
      if (!canSummon(s, h, p)) continue;
      const who = caught(s, p);
      if (who.some((o) => !hostile(h, o))) continue;
      if (who.length > score) { score = who.length; best = p; }
    }
  }
  return best;
}
const boltTargets = (s: CombatState, h: Combatant): Combatant[] => s.combatants.filter((o) => alive(o) && o.id !== h.id && feet(h, o) <= 30 && canSee(s, h, o));
const boltPick = (s: CombatState, h: Combatant): Combatant | undefined =>
  boltTargets(s, h).filter((o) => hostile(h, o) && conscious(o) && !hasCondition(o, "blinded")).sort((a, b) => b.hp - a.hp)[0];

function teleport(s: CombatState, h: Combatant, p: Pos): void {
  const ft = distanceFeet(h.pos, p);
  h.pos = { ...p };
  delete h.hiddenStealth;
  log(s, `${h.name} vanishes and reappears ${ft} ft away (Wild Surge).`, "move");
  fx(s, h, "Wild Surge", "move");
}
function summonSpirit(s: CombatState, h: Combatant, p: Pos): void {
  h.effects.push(`${SPIRIT(h)}${p.x},${p.y}`);
  log(s, `A wild spirit flickers into being at ${p.x},${p.y}; it will burst at the end of the turn.`, "spell");
}
function bolt(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  log(s, `A bolt of light shoots from ${h.name}'s chest at ${t.name}.`, "spell");
  if (featureSave(ctx, s, t, "con", dcOf(h, "con"), "Wild Surge", ["blinded"])) return;
  dealDamage(ctx, s, h, t, "1d6", "radiant", "Wild Surge");
  if (alive(t) && addCondition(t, { name: "blinded", sourceId: h.id })) { t.effects.push(`bb-wm-blind@${h.id}`); log(s, `${t.name} is blinded.`, "condition"); }
}

/** Ends what the current surge keeps going (the force weapon). */
function endSurge(s: CombatState, h: Combatant): void {
  const w = h.flags.find((f) => f.startsWith("bb-wm-weapon:"));
  if (w) {
    const o = JSON.parse(w.slice("bb-wm-weapon:".length)) as { name: string; type: string; ranged: boolean; rangeNormal: number; rangeLong: number };
    const opt = h.attacks.find((a) => a.name === o.name);
    if (opt) {
      opt.damage = opt.damage.map((d, i) => (i === 0 ? { ...d, type: o.type } : d));
      opt.ranged = o.ranged; opt.rangeNormal = o.rangeNormal; opt.rangeLong = o.rangeLong;
    }
    h.flags = h.flags.filter((f) => f !== w);
    log(s, `${h.name}'s ${o.name} loses its wild magic.`, "info");
  }
  dropTags(h, (e) => e.startsWith("bb-wm:"));
}

/** Effect order for picking between two rolls (Controlled Surge). */
function preference(s: CombatState, h: Combatant): number[] {
  const near = enemiesOf(s, h).filter((e) => conscious(e) && feet(h, e) <= 30 && canSee(s, h, e)).length;
  return near >= 2 ? [1, 6, 8, 3, 5, 4, 2, 7] : [6, 8, 1, 3, 5, 4, 2, 7];
}

/** Rolls on the Wild Magic table (twice with Controlled Surge) and produces the effect, replacing the current one. */
function surge(ctx: Ctx, s: CombatState, h: Combatant): void {
  const a = roll("1d8", ctx.rng).total;
  let n = a;
  if (hasF(h, "Controlled Surge")) {
    const b = roll("1d8", ctx.rng).total;
    const pref = preference(s, h);
    n = a === b ? (pref[0] as number) : pref.indexOf(a) <= pref.indexOf(b) ? a : b;
    log(s, `${h.name}'s wild magic rolls ${a} and ${b}; ${h.name} shapes it into ${NAMES[n]} (Controlled Surge).`, "spell", [{ kind: "check", label: "Wild Surge", sides: 8, dice: [a, b], kept: [n], modifier: 0, total: n, outcome: "info" }]);
  } else log(s, `Wild magic surges from ${h.name}: ${a}, ${NAMES[a]}.`, "spell", [{ kind: "check", label: "Wild Surge", sides: 8, dice: [a], kept: [a], modifier: 0, total: a, outcome: "info" }]);
  endSurge(s, h);
  h.effects.push(`bb-wm:${n}`);
  fx(s, h, "Wild Surge", "aura");
  const dc = dcOf(h, "con");
  switch (n) {
    case 1: {
      const r = roll("1d12", ctx.rng);
      for (const t of enemiesOf(s, h).filter((e) => feet(h, e) <= 30 && canSee(s, h, e))) {
        if (!featureSave(ctx, s, t, "con", dc, "Wild Surge")) dealDamage(ctx, s, h, t, String(r.total), "necrotic", "Wild Surge");
      }
      giveTemp(s, h, roll("1d12", ctx.rng).total, "Wild Surge");
      break;
    }
    case 2: { const p = teleportSpot(s, h); if (p) teleport(s, h, p); break; }
    case 3: { const p = spiritSpot(s, h); if (p) summonSpirit(s, h, p); break; }
    case 4: {
      const opt = h.attacks.find((o) => o.kind === "attack" && o.weapon && !o.offHand && o.name !== "Unarmed Strike" && !o.monk && o.name.indexOf("(beast)") < 0);
      if (!opt) { log(s, `${h.name} holds no weapon for the magic to fill.`, "info"); break; }
      h.flags.push(`bb-wm-weapon:${JSON.stringify({ name: opt.name, type: opt.damage[0]?.type ?? "bludgeoning", ranged: opt.ranged, rangeNormal: opt.rangeNormal, rangeLong: opt.rangeLong })}`);
      opt.damage = opt.damage.map((d, i) => (i === 0 ? { ...d, type: "force" } : d));
      if (!opt.ranged) { opt.ranged = true; opt.rangeNormal = 20; opt.rangeLong = 60; }
      log(s, `${h.name}'s ${opt.name} crackles with force and can be thrown (20/60 ft).`, "spell");
      break;
    }
    case 5: log(s, `Retributive magic crackles around ${h.name}.`, "spell"); break;
    case 6: log(s, `Protective lights surround ${h.name} (+1 AC to it and allies within 10 ft).`, "spell"); break;
    case 7: log(s, `Flowers and vines sprout around ${h.name}.`, "spell"); break;
    case 8: { const t = boltPick(s, h); if (t) bolt(ctx, s, h, t); break; }
    default: break;
  }
}

/** Unstable Backlash: rolls again when the current effect gives nothing more. */
function backlash(ctx: Ctx, s: CombatState, h: Combatant): void {
  if (!hasF(h, "Unstable Backlash") || !raging(h) || !reacts(h) || s.over) return;
  const n = surgeOf(h);
  if (n !== undefined && n !== 1 && n !== 7) return;
  h.turn.reaction = false;
  log(s, `${h.name}'s magic lashes out (Unstable Backlash).`, "spell");
  surge(ctx, s, h);
}

export const wildMagic: SubclassHooks = {
  pools(_data, ch): Record<string, Pool> { return ch.level >= 6 ? { "Bolstering Magic": { max: proficiencyBonus(ch.level), per: "long" } } : {}; },

  rageStart(ctx, s, h) { if (hasF(h, "Wild Surge")) surge(ctx, s, h); },
  rageEnd(s, h) { endSurge(s, h); },

  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    const n = surgeOf(h);
    const bonus = (ok: boolean, msg: string): string | undefined => why([h.turn.bonus, "no bonus action left"], [raging(h), "only while raging"], [ok, msg]);
    if (n === 2) rows.push({ id: "sub-wm-teleport", name: "Wild Surge: teleport", cost: "bonus", target: "point", detail: "teleport up to 30 ft to an unoccupied space you can see", blocked: bonus(true, "") });
    if (n === 3) rows.push({ id: "sub-wm-spirit", name: "Wild Surge: spirit", cost: "bonus", target: "point", detail: `a spirit next to a creature within 30 ft bursts at the end of the turn: DEX save DC ${dcOf(h, "con")} or 1d6 force within 5 ft`, blocked: bonus(true, "") });
    if (n === 8) rows.push({ id: "sub-wm-bolt", name: "Wild Surge: bolt of light", cost: "bonus", target: "foe", detail: `CON save DC ${dcOf(h, "con")} or 1d6 radiant and blinded until your next turn`, blocked: bonus(boltTargets(s, h).length > 0, "nobody within 30 ft") });
    if (hasF(h, "Bolstering Magic")) rows.push({ id: "sub-bolster", name: "Bolstering Magic", cost: "action", target: "ally", detail: `touch a creature: +1d3 to its attack rolls for 10 minutes (${left(h, "Bolstering Magic")} left)`, blocked: why([h.turn.action, "no action left"], [left(h, "Bolstering Magic") > 0, "used up; returns on a long rest"]) });
    return rows;
  },
  targets(s, h, id) {
    if (id === "sub-wm-bolt") return boltTargets(s, h);
    if (id === "sub-bolster") return s.combatants.filter((o) => o.side === h.side && !o.dead && feet(h, o) <= 5 && !o.effects.some((e) => e.startsWith("bb-bolster")) && !o.effects.includes("bb-bolstered"));
    return [];
  },
  use(ctx, s, h, id, target, aim) {
    switch (id) {
      case "sub-wm-teleport": {
        need(aim.point !== undefined && canLand(s, h, aim.point), "pick an unoccupied space you can see within 30 ft");
        pay(h, "bonus");
        teleport(s, h, aim.point as Pos);
        return;
      }
      case "sub-wm-spirit": {
        need(aim.point !== undefined && canSummon(s, h, aim.point), "pick a spot within 5 ft of a creature you can see within 30 ft");
        pay(h, "bonus");
        summonSpirit(s, h, aim.point as Pos);
        return;
      }
      case "sub-wm-bolt": pay(h, "bonus"); bolt(ctx, s, h, target as Combatant); return;
      case "sub-bolster": {
        const t = target as Combatant;
        pay(h, "action");
        spend(h, "Bolstering Magic");
        t.effects.push(BOLSTER(h), "bb-bolstered");
        log(s, `${h.name} fills ${t.name} with bolstering magic (+1d3 to attack rolls).`, "info");
        fx(s, h, "Bolstering Magic", "buff", { target: t, outcome: "buffed" });
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  toHit(ctx, s, h, attacker, target) {
    let n = 0;
    // Protective lights: +1 AC for the barbarian and its allies within 10 ft.
    if (surgeOf(h) === 6 && raging(h) && (target.id === h.id || (target.side === h.side && feet(h, target) <= 10))) n -= 1;
    // Bolstering Magic: a d3 on each attack roll.
    if (attacker.effects.includes(BOLSTER(h))) {
      const r = roll("1d3", ctx.rng).total;
      log(s, `${attacker.name} is bolstered (+${r}).`, "info");
      n += r;
    }
    return n;
  },

  // Retributive magic: 1d6 force to whoever hits the barbarian with an attack roll.
  whenHit(ctx, s, h, attacker, target) {
    if (target.id === h.id && attacker.id !== h.id && surgeOf(h) === 5 && raging(h) && alive(attacker)) dealDamage(ctx, s, h, attacker, "1d6", "force", "Wild Surge");
  },

  afterDamage(ctx, s, h, target, dealt) { if (target.id === h.id && dealt > 0 && !h.dead && h.hp > 0) backlash(ctx, s, h); },
  saveFail(ctx, s, h, c) { if (c.id === h.id) backlash(ctx, s, h); },

  // The spirits burst at the end of the turn they appeared in.
  anyTurnEnd(ctx, s, h) {
    const spirits = h.effects.filter((e) => e.startsWith(SPIRIT(h)));
    if (spirits.length === 0) return;
    dropTags(h, (e) => e.startsWith(SPIRIT(h)));
    for (const sp of spirits) {
      const [x, y] = sp.slice(SPIRIT(h).length).split(",").map(Number) as [number, number];
      const p = { x, y };
      log(s, `The wild spirit bursts!`, "spell");
      for (const o of caught(s, p)) if (!featureSave(ctx, s, o, "dex", dcOf(h, "con"), "Wild Surge spirit")) dealDamage(ctx, s, h, o, "1d6", "force", "Wild Surge spirit");
    }
  },
  // The bolt's blindness lasts until the start of the barbarian's next turn.
  turnStart(_ctx, s, h) { unblind(s, h); },
  anyTurnStart(_ctx, s, h) { if (h.dead) unblind(s, h); },

  aiBefore(_ctx, s, h, usable, tryUse) {
    // Bolster an ally (or itself) only when no foe can be reached this turn.
    if (!usable("sub-bolster")) return false;
    const reach = enemiesOf(s, h).some((e) => conscious(e) && feet(h, e) <= h.turn.movement + 10);
    const t = wildMagic.targets?.(s, h, "sub-bolster").filter((o) => conscious(o)).sort((a, b) => Number(b.id !== h.id) - Number(a.id !== h.id))[0];
    if (!reach && t) return tryUse("sub-bolster", { targetId: t.id });
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (usable("sub-wm-bolt")) { const t = boltPick(s, h); if (t) { tryUse("sub-wm-bolt", { targetId: t.id }); return; } }
    if (usable("sub-wm-spirit")) { const p = spiritSpot(s, h); if (p) { tryUse("sub-wm-spirit", { point: p }); return; } }
    if (usable("sub-wm-teleport")) { const p = teleportSpot(s, h); if (p) tryUse("sub-wm-teleport", { point: p }); }
  },
};

function unblind(s: CombatState, h: Combatant): void {
  for (const o of s.combatants) {
    if (!o.effects.includes(`bb-wm-blind@${h.id}`)) continue;
    dropTags(o, (e) => e === `bb-wm-blind@${h.id}`);
    const before = o.conditions.length;
    o.conditions = o.conditions.filter((c) => !(c.name === "blinded" && c.sourceId === h.id));
    if (o.conditions.length < before && alive(o)) log(s, `${o.name} can see again.`, "condition");
  }
}
