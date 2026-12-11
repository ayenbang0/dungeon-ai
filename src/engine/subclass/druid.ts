/**
 * Druid subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 *
 * Wild Shape and the circle features built on it live in wildshape.ts: Combat Wild Shape, Circle Forms, Primal Strike and Elemental
 * Wild Shape (Moon), Symbiotic Entity (Spores), Starry Form, Twinkling Constellations and Full of Stars (Stars). Circle spells come
 * from the subclass's grantedSpells table (subclass/index.ts subclassSpells). Land's Stride is a path rule (environment.ts).
 *
 * Rules, from the books:
 * - Circle of the Land (PHB p.68-69). Nature's Ward (10th): immune to poison and disease, and can't be charmed or frightened by
 *   elementals or fey. Nature's Sanctuary (14th): a beast or plant that attacks you makes a Wisdom save against your spell save DC;
 *   on a failure it must pick another target or the attack automatically misses; on a success it is immune for 24 hours.
 * - Circle of Dreams (XGtE p.22-23). Balm of the Summer Court (2nd): a pool of d6s equal to your druid level (long rest); a bonus
 *   action spends up to half your druid level of them on an ally you can see within 120 ft, who regains the total and gains 1
 *   temporary hit point per die. Hidden Paths (10th): a bonus action to teleport up to 60 ft to an unoccupied space you can see, or
 *   an action to teleport a willing creature you touch up to 30 ft; Wisdom modifier (minimum 1) uses per long rest.
 * - Circle of the Shepherd (XGtE p.24-25). Spirit Totem (2nd): a bonus action summons a spirit to a point you can see within 60 ft,
 *   with a 30 ft aura, for 1 minute or until you are incapacitated; a bonus action moves it up to 60 ft; once per short rest.
 *   Bear: each creature of your choice in the aura when it appears gains 5 + druid level temporary hit points; you and your allies
 *   in the aura have advantage on Strength checks and saves. Hawk: when a creature makes an attack roll against a target in the
 *   aura, your reaction gives that roll advantage. Unicorn: when you cast a spell with a slot that restores hit points, each
 *   creature of your choice in the aura regains hit points equal to your druid level.
 * - Circle of Spores (TCE p.36-37, the first entry of that name). Halo of Spores (2nd): when a creature you can see moves into a
 *   space within 10 ft of you or starts its turn there, your reaction deals 1d4 necrotic (1d6 at 6th, 1d8 at 10th, 1d10 at 14th)
 *   unless it makes a Constitution save against your spell save DC; while Symbiotic Entity is active the die is rolled twice and
 *   added. Spreading Spores (10th): a bonus action while Symbiotic Entity is active hurls spores into a 10 ft cube up to 30 ft away
 *   for 1 minute (until used again, dismissed as a bonus action, or Symbiotic Entity ends); a creature that moves into the cube or
 *   starts its turn there takes your Halo of Spores damage unless it makes the save, no more than once per turn; while the cube
 *   persists you can't use the Halo of Spores reaction. Fungal Body (14th): can't be blinded, deafened, frightened or poisoned, and a
 *   critical hit against you counts as a normal hit unless you are incapacitated.
 * - Circle of Stars (TCE p.38-39). Star Map (2nd): guidance and guiding bolt; guiding bolt can be cast without a slot proficiency
 *   bonus times per long rest. Cosmic Omen (6th): after a long rest roll a die; even is Weal, odd is Woe. Proficiency bonus times per
 *   long rest, when a creature you can see within 30 ft is about to make an attack roll, saving throw or ability check, your reaction
 *   rolls a d6 and adds it to the total (Weal) or subtracts it (Woe).
 * - Circle of Wildfire (TCE p.40). Cauterizing Flames (10th): when a Small or larger creature dies within 30 ft of you or your
 *   wildfire spirit, a spectral flame burns in its space for 1 minute; when a creature you can see enters that space, your reaction
 *   puts the flame out and heals the creature or deals it fire damage, 2d10 + your Wisdom modifier; proficiency bonus uses per long
 *   rest.
 *
 * Reactions are taken automatically, for player characters too, by the policies noted at each one.
 *
 * Not modelled: summoned creatures (Summon Wildfire Spirit and the features that need it, Enhanced Bond and Blazing Revival; Fungal
 * Infestation; Mighty Summoner, Guardian Spirit, Faithful Summons), ability checks (Cosmic Omen on checks, the Bear's Strength checks,
 * the Hawk's and Unicorn's senses), Land circle spells (the engine keeps no record of the druid's chosen land) and rest features.
 */
import type { Ability } from "../../data/schema.js";
import type { Character } from "../character.js";
import {
  type Combatant, type CombatState, type Ctx, alive, applyEnterEffects, canSee, creatureType, enemiesOf, hasCondition, healCombatant, isIncapacitated,
  lightField, log,
} from "../combat.js";
import { roll } from "../dice.js";
import { type Pos, distanceFeet, hasLineOfSight, inBounds, perceives, posKey, propsAt, samePos } from "../environment.js";
import type { FeatureRow } from "../features.js";
import type { Pool } from "../featureRules.js";
import { breakShadows } from "../classCombat.js";
import { abilityMod, proficiencyBonus } from "../tables.js";
import { symbioticType } from "../wildshape.js";
import type { Aim, SubclassHooks, SubclassModule } from "./hooks.js";
import { hasSubFeature } from "./index.js";
import { dealDamage, dropTags, featureSave, feet, fx, hasF, hostile, left, lvl, mod, oncePerTurn, reacts, spend, tag, usedThisTurn } from "./kit.js";

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };
/** One minute in 6-second rounds. */
const MINUTE = 10;

/** The holder can use its reaction now (a surprised creature can't react until its first turn ends, PHB p.189). */
const reactsNow = (h: Combatant): boolean => reacts(h) && !h.flags.includes("surprised");
const spellDc = (h: Combatant): number => h.spellDc ?? 8 + h.proficiency + mod(h, "wis");
const ally = (h: Combatant, c: Combatant): boolean => c.side === h.side;
const parsePos = (v: string): Pos => { const [x, y] = v.split(",").map(Number); return { x: x as number, y: y as number }; };
const signed = (n: number): string => (n === 0 ? "" : n > 0 ? `+${n}` : `${n}`);

/** Can `c` see the point `p` (line of sight, light, obscurement, its senses)? */
function seesPoint(s: CombatState, c: Combatant, p: Pos): boolean {
  if (samePos(c.pos, p)) return true;
  return perceives(s.env, lightField(s), { pos: c.pos, senses: c.senses, blinded: hasCondition(c, "blinded") || c.hp <= 0, seesInvisible: false }, { pos: p, invisible: false, flying: false }).sight !== "unseen";
}

/** An unoccupied space a creature can stand in. */
function freeSpace(s: CombatState, p: Pos): boolean {
  return inBounds(s.env, p) && propsAt(s.env, p).passable && !s.combatants.some((o) => alive(o) && samePos(o.pos, p));
}

/**
 * Effects that last 1 minute are stamped with the round and the turn they began ("r:i"); they end when the same point in the
 * initiative order comes round ten rounds later.
 */
const stamp = (s: CombatState): string => `${s.round}:${s.turnIndex}`;
function expired(s: CombatState, at: string): boolean {
  const [r, i] = at.split(":").map(Number) as [number, number];
  return s.round > r + MINUTE || (s.round === r + MINUTE && s.turnIndex >= i);
}

const POOLS = {
  balm: "Balm of the Summer Court", paths: "Hidden Paths", totem: "Spirit Totem", map: "Star Map", omen: "Cosmic Omen",
  weal: "Cosmic Omen: Weal", woe: "Cosmic Omen: Woe", flames: "Cauterizing Flames",
} as const;

// ================================================================ Circle of the Land

/** Nature's Ward (PHB p.69): drops any charmed or frightened condition an elemental or a fey imposed on the holder. */
function natureWard(ctx: Ctx, s: CombatState, h: Combatant): void {
  if (!hasF(h, "Nature's Ward")) return;
  for (const cond of [...h.conditions]) {
    if (cond.name !== "charmed" && cond.name !== "frightened") continue;
    const src = s.combatants.find((o) => o.id === cond.sourceId);
    if (!src || !/\b(fey|elementals?)\b/.test(creatureType(ctx, src))) continue;
    h.conditions = h.conditions.filter((x) => x !== cond);
    log(s, `${h.name} cannot be ${cond.name} by ${src.name} (Nature's Ward).`, "condition");
  }
}

const land: SubclassHooks = {
  build(_data, _ch, c) {
    if (!hasF(c, "Nature's Ward")) return;
    // Nature's Ward (PHB p.69): immunity to poison, read as Purity of Body is (combat.ts): poison damage and the poisoned condition.
    if (!c.immune.includes("poison")) c.immune.push("poison");
    if (!c.conditionImmune.includes("poisoned")) c.conditionImmune.push("poisoned");
  },
  // The charm and fear of fey and elementals are lifted as soon as the engine has applied them: after a spell, a hit, and at every
  // turn's start and end (a monster's save ability applies its condition mid-turn and is caught at the end of that turn).
  anyTurnStart(ctx, s, h) { natureWard(ctx, s, h); },
  anyTurnEnd(ctx, s, h) { natureWard(ctx, s, h); },
  afterCast(ctx, s, h) { natureWard(ctx, s, h); },
  whenHit(ctx, s, h, _a, target) { if (target.id === h.id) natureWard(ctx, s, h); },
  autoMiss(ctx, s, h, attacker, target) {
    // Nature's Sanctuary (PHB p.69). The attacker knows of it beforehand; creatures here keep their target, so the attack misses.
    if (target.id !== h.id || attacker.id === h.id || !hasF(h, "Nature's Sanctuary")) return false;
    if (!/\b(beasts?|plants?)\b/.test(creatureType(ctx, attacker))) return false;
    if (attacker.effects.includes(`sanctuary-immune:${h.id}`)) return false;
    if (featureSave(ctx, s, attacker, "wis", spellDc(h), "Nature's Sanctuary")) {
      // A success makes it immune for 24 hours: the rest of this fight.
      attacker.effects.push(`sanctuary-immune:${h.id}`);
      return false;
    }
    log(s, `${attacker.name} shies away from ${h.name} (Nature's Sanctuary).`, "miss");
    return true;
  },
};

// ================================================================ Circle of Dreams

function balmTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => o.id !== h.id && ally(h, o) && !o.dead && feet(h, o) <= 120 && canSee(s, h, o));
}
function pathAllyTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => o.id !== h.id && ally(h, o) && alive(o) && feet(h, o) <= 5);
}

/** Moves `c` to `p` by teleportation (no opportunity attacks, no movement spent). */
function teleport(ctx: Ctx, s: CombatState, c: Combatant, p: Pos, why: string): void {
  c.pos = { ...p };
  breakShadows(s, c, "moves");
  log(s, `${c.name} steps through a hidden path to ${posKey(p)} (${why}).`, "move");
  applyEnterEffects(ctx, s, c);
}

/** Free, harmless spaces the holder can see within `range` of `from`, farthest from foes first (companion escape). */
function escapeSpaces(s: CombatState, h: Combatant, from: Pos, range: number): Pos[] {
  const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
  const out: { p: Pos; d: number }[] = [];
  const r = range / 5;
  for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) {
    const p = { x: from.x + dx, y: from.y + dy };
    if (!freeSpace(s, p) || propsAt(s.env, p).onEnter || !seesPoint(s, h, p)) continue;
    out.push({ p, d: Math.min(999, ...foes.map((e) => distanceFeet(e.pos, p))) });
  }
  return out.sort((a, b) => b.d - a.d).map((x) => x.p);
}

const dreams: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, "Balm of the Summer Court")) p[POOLS.balm] = { max: ch.level, per: "long" };
    if (hasSubFeature(data, ch, "Hidden Paths")) p[POOLS.paths] = { max: Math.max(1, abilityMod(ch.abilities.wis)), per: "long" };
    return p;
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    const t = h.turn;
    if (hasF(h, "Balm of the Summer Court")) {
      // One row per number of dice: up to half the druid level, and no more than are left (a single blocked row when none are).
      const most = Math.floor(lvl(h) / 2);
      const dice = left(h, POOLS.balm);
      for (let k = 1; k <= Math.max(1, Math.min(most, dice)); k++) {
        rows.push({
          id: `sub-balm-${k}`, name: `Balm of the Summer Court: ${k} ${k === 1 ? "die" : "dice"}`, cost: "bonus", target: "ally",
          detail: `an ally within 120 ft regains ${k}d6 HP and gains ${k} temp HP (${dice} dice left)`,
          blocked: why([t.bonus, "no bonus action left"], [dice >= k, "no dice left; they return on a long rest"], [balmTargets(s, h).length > 0, "no ally you can see within 120 ft"]),
        });
      }
    }
    if (hasF(h, "Hidden Paths")) {
      const uses = left(h, POOLS.paths);
      rows.push({ id: "sub-hidden-path", name: "Hidden Paths", cost: "bonus", target: "point", detail: `teleport up to 60 ft to a space you can see (${uses} left)`, blocked: why([t.bonus, "no bonus action left"], [uses > 0, "used up; returns on a long rest"]) });
      rows.push({ id: "sub-hidden-path-ally", name: "Hidden Paths: send an ally", cost: "action", target: "ally", detail: `teleport a willing creature you touch up to 30 ft to a space you can see (${uses} left)`, blocked: why([t.action, "no action left"], [uses > 0, "used up; returns on a long rest"], [pathAllyTargets(s, h).length > 0, "no ally within reach"]) });
    }
    return rows;
  },
  targets(s, h, id) {
    if (id.startsWith("sub-balm-")) return balmTargets(s, h);
    if (id === "sub-hidden-path-ally") return pathAllyTargets(s, h);
    return [];
  },
  use(ctx, s, h, id, target, aim) {
    const balm = /^sub-balm-(\d+)$/.exec(id);
    if (balm) {
      const k = Number(balm[1]);
      need(k >= 1 && k <= Math.floor(lvl(h) / 2), `Balm of the Summer Court spends at most ${Math.floor(lvl(h) / 2)} dice`);
      need(h.turn.bonus, "no bonus action left");
      const t = target as Combatant;
      need(t !== undefined && balmTargets(s, h).some((o) => o.id === t.id), "Balm of the Summer Court needs an ally you can see within 120 ft");
      spend(h, POOLS.balm, k);
      h.turn.bonus = false;
      const r = roll(`${k}d6`, ctx.rng);
      log(s, `${h.name} sends a balm of the Summer Court to ${t.name} (${k}d6).`, "heal", [{ kind: "damage", label: "Balm of the Summer Court", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
      healCombatant(s, t, r.total);
      // Temporary hit points don't stack: keep the higher.
      t.temp = Math.max(t.temp, k);
      fx(s, h, "Balm of the Summer Court", "heal", { target: t, outcome: "healed" });
      return;
    }
    if (id === "sub-hidden-path" || id === "sub-hidden-path-ally") {
      const self = id === "sub-hidden-path";
      need(self ? h.turn.bonus : h.turn.action, self ? "no bonus action left" : "no action left");
      need(left(h, POOLS.paths) > 0, "no uses of Hidden Paths left");
      const who = self ? h : (target as Combatant);
      need(who !== undefined && (self || pathAllyTargets(s, h).some((o) => o.id === who.id)), "Hidden Paths needs a willing creature you touch");
      need(aim.point !== undefined, "Hidden Paths needs a destination");
      const to = aim.point as Pos;
      need(distanceFeet(who.pos, to) <= (self ? 60 : 30), `Hidden Paths reaches ${self ? 60 : 30} ft`);
      need(freeSpace(s, to) && seesPoint(s, h, to), "Hidden Paths needs an unoccupied space you can see");
      spend(h, POOLS.paths);
      if (self) h.turn.bonus = false; else { h.turn.action = false; breakShadows(s, h, "acts"); }
      teleport(ctx, s, who, to, self ? "Hidden Paths" : `Hidden Paths, sent by ${h.name}`);
      fx(s, h, "Hidden Paths", "move", { target: who, outcome: "buffed" });
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Slip away from a foe in reach when badly hurt.
    if (usable("sub-hidden-path") && h.hp <= h.maxHp * 0.4 && enemiesOf(s, h).some((e) => e.hp > 0 && feet(h, e) <= 5)) {
      const to = escapeSpaces(s, h, h.pos, 60)[0];
      if (to && enemiesOf(s, h).every((e) => e.hp <= 0 || distanceFeet(e.pos, to) > 10)) tryUse("sub-hidden-path", { point: to });
    }
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    // Balm: the most hurt ally (a downed one first), with about enough dice for the wound.
    const hurt = balmTargets(s, h).filter((o) => o.hp <= 0 || o.hp <= o.maxHp / 2).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (!hurt) return;
    const k = Math.min(Math.floor(lvl(h) / 2), left(h, POOLS.balm), Math.max(1, Math.ceil((hurt.maxHp - Math.max(0, hurt.hp)) / 3.5)));
    if (k >= 1 && usable(`sub-balm-${k}`)) tryUse(`sub-balm-${k}`, { targetId: hurt.id });
  },
};

// ================================================================ Circle of the Shepherd

type TotemKind = "bear" | "hawk" | "unicorn";
interface Totem { kind: TotemKind; p: Pos; at: string }
const TOTEMS: readonly TotemKind[] = ["bear", "hawk", "unicorn"];

/** The holder's Spirit Totem, if it is up ("totem:<kind>:<x,y>:<round>:<turn>"). It ends when the holder is incapacitated. */
function totemOf(s: CombatState, h: Combatant): Totem | undefined {
  const raw = h.effects.find((e) => e.startsWith("totem:"));
  if (!raw) return undefined;
  if (h.dead || isIncapacitated(h)) { endTotem(s, h, "its summoner is incapacitated"); return undefined; }
  const [, kind, p, r, i] = raw.split(":");
  return { kind: kind as TotemKind, p: parsePos(p as string), at: `${r}:${i}` };
}
function endTotem(s: CombatState, h: Combatant, why: string): void {
  if (!h.effects.some((e) => e.startsWith("totem:"))) return;
  dropTags(h, (e) => e.startsWith("totem:"));
  log(s, `${h.name}'s spirit totem fades (${why}).`, "condition");
}
const inAura = (t: Totem, c: Combatant): boolean => distanceFeet(t.p, c.pos) <= 30;
/** The creatures the druid chooses in an aura centred on `p`: its own side. */
const auraAllies = (s: CombatState, h: Combatant, p: Pos): Combatant[] => s.combatants.filter((o) => ally(h, o) && !o.dead && distanceFeet(p, o.pos) <= 30);

const shepherd: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return hasSubFeature(data, ch, "Spirit Totem") ? { [POOLS.totem]: { max: 1, per: "short" } } : {}; },
  anyTurnStart(_ctx, s, h) {
    const t = totemOf(s, h);
    if (t && expired(s, t.at)) endTotem(s, h, "a minute has passed");
  },
  anyTurnEnd(_ctx, s, h) { totemOf(s, h); },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Spirit Totem")) return [];
    const b = h.turn.bonus;
    const t = totemOf(s, h);
    if (t) return [{ id: "sub-totem-move", name: `Move the ${t.kind} spirit`, cost: "bonus", target: "point", detail: `up to 60 ft to a point you can see (now at ${posKey(t.p)})`, blocked: why([b, "no bonus action left"]) }];
    const text: Record<TotemKind, string> = {
      bear: `your side in the aura gains ${5 + lvl(h)} temp HP and adv. on Strength saves there`,
      hawk: "your reaction gives advantage to your side's attack on a target in the aura",
      unicorn: `your slot healing spells also heal your side in the aura ${lvl(h)} HP`,
    };
    return TOTEMS.map((k): FeatureRow => ({
      id: `sub-totem-${k}`, name: `Spirit Totem: ${k[0]!.toUpperCase()}${k.slice(1)}`, cost: "bonus", target: "point",
      detail: `30 ft aura at a point within 60 ft for 1 minute; ${text[k]}`, blocked: why([b, "no bonus action left"], [left(h, POOLS.totem) > 0, "used; returns on a short or long rest"]),
    }));
  },
  use(_ctx, s, h, id, _target, aim) {
    need(h.turn.bonus, "no bonus action left");
    need(aim.point !== undefined && inBounds(s.env, aim.point), "the spirit needs a point");
    const to = aim.point as Pos;
    if (id === "sub-totem-move") {
      const t = totemOf(s, h);
      need(t !== undefined, "no spirit totem to move");
      const now = t as Totem;
      need(distanceFeet(now.p, to) <= 60, "the spirit moves up to 60 ft");
      need(seesPoint(s, h, to), "move the spirit to a point you can see");
      h.turn.bonus = false;
      dropTags(h, (e) => e.startsWith("totem:"));
      h.effects.push(`totem:${now.kind}:${posKey(to)}:${now.at}`);
      log(s, `${h.name} moves the ${now.kind} spirit to ${posKey(to)}.`, "spell");
      fx(s, h, "Spirit Totem", "aura");
      return;
    }
    const kind = /^sub-totem-(bear|hawk|unicorn)$/.exec(id)?.[1] as TotemKind | undefined;
    need(kind !== undefined, `unknown feature ${id}`);
    need(distanceFeet(h.pos, to) <= 60 && seesPoint(s, h, to), "summon the spirit at a point you can see within 60 ft");
    spend(h, POOLS.totem);
    h.turn.bonus = false;
    dropTags(h, (e) => e.startsWith("totem:"));
    h.effects.push(`totem:${kind}:${posKey(to)}:${stamp(s)}`);
    log(s, `${h.name} calls a ${kind} spirit to ${posKey(to)} (Spirit Totem).`, "spell");
    if (kind === "bear") {
      const temp = 5 + lvl(h);
      // Temporary hit points don't stack: keep the higher.
      for (const o of auraAllies(s, h, to)) { o.temp = Math.max(o.temp, temp); log(s, `${o.name} gains ${temp} temporary HP from the bear spirit.`, "heal"); }
    }
    fx(s, h, "Spirit Totem", "aura");
  },
  saveAdvantage(s, h, c, ability) {
    if (ability !== "str" || !ally(h, c)) return false;
    const t = totemOf(s, h);
    return t !== undefined && t.kind === "bear" && inAura(t, c);
  },
  beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
    // Hawk Spirit (XGtE p.25): used for this side's attacks on foes in the aura, when advantage would change the roll.
    if (!ally(h, attacker) || !hostile(h, target) || m.advantage) return;
    const t = totemOf(s, h);
    if (!t || t.kind !== "hawk" || !inAura(t, target) || !reactsNow(h)) return;
    // Advantage and disadvantage already cancelled out: one more source of advantage changes nothing (PHB p.173).
    if (!m.disadvantage && m.reasons.some((r) => r.startsWith("-"))) return;
    h.turn.reaction = false;
    m.advantage = true;
    m.reasons.push(`+hawk spirit (${h.name})`);
    log(s, `${h.name}'s hawk spirit guides ${attacker.name}'s attack.`, "info");
  },
  afterCast(_ctx, s, h, caster, spell, info) {
    // Unicorn Spirit (XGtE p.25): a slot spell that restores hit points also heals the creatures of your choice in the aura.
    if (caster.id !== h.id || info.slotUsed === null || !spell.mechanics.healing || info.targets.length === 0) return;
    const t = totemOf(s, h);
    if (!t || t.kind !== "unicorn") return;
    for (const o of auraAllies(s, h, t.p)) if (o.hp < o.maxHp) { log(s, `The unicorn spirit mends ${o.name}.`, "heal"); healCombatant(s, o, lvl(h)); }
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // The bear over two or more of this side within reach, else the hawk on the nearest foe, once a fight is close.
    const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
    if (foes.length === 0 || totemOf(s, h) || !usable("sub-totem-bear") || !foes.some((e) => feet(h, e) <= 90)) return false;
    const spots = s.combatants.filter((o) => ally(h, o) && !o.dead && feet(h, o) <= 60 && seesPoint(s, h, o.pos)).map((o) => o.pos);
    const best = spots.map((p) => ({ p, n: auraAllies(s, h, p).length })).sort((a, b) => b.n - a.n)[0];
    if (best && best.n >= 2) { tryUse("sub-totem-bear", { point: best.p }); return false; }
    const near = foes.filter((e) => feet(h, e) <= 60 && seesPoint(s, h, e.pos)).sort((a, b) => feet(h, a) - feet(h, b))[0];
    if (near) tryUse("sub-totem-hawk", { point: near.pos });
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    const t = totemOf(s, h);
    if (!t || !usable("sub-totem-move")) return;
    // Keep the spirit where it matters: the hawk on foes, the bear and unicorn on this side.
    const wanted = t.kind === "hawk" ? enemiesOf(s, h).filter((e) => e.hp > 0) : s.combatants.filter((o) => ally(h, o) && !o.dead);
    if (wanted.some((o) => inAura(t, o))) return;
    const to = wanted.filter((o) => distanceFeet(t.p, o.pos) <= 60 && seesPoint(s, h, o.pos)).sort((a, b) => distanceFeet(t.p, a.pos) - distanceFeet(t.p, b.pos))[0];
    if (to) tryUse("sub-totem-move", { point: to.pos });
  },
};

// ================================================================ Circle of Spores

/** Halo of Spores damage: the die by druid level, rolled a second time while Symbiotic Entity is active (TCE p.37). */
export function haloDice(h: Combatant): string {
  const L = lvl(h);
  const die = L >= 14 ? 10 : L >= 10 ? 8 : L >= 6 ? 6 : 4;
  return `${symbioticType(h) ? 2 : 1}d${die}`;
}

/** The four cells of a 10 ft cube with `o` as its corner. */
const cubeCells = (o: Pos): Pos[] => [o, { x: o.x + 1, y: o.y }, { x: o.x, y: o.y + 1 }, { x: o.x + 1, y: o.y + 1 }];

/** The holder's Spreading Spores cube ("spores-cube:<x,y>:<round>:<turn>"), if it is still there. */
function sporesCube(h: Combatant): { cells: Pos[]; at: string } | undefined {
  const raw = tag(h, "spores-cube:");
  if (!raw) return undefined;
  // The spores disappear when Symbiotic Entity ends (TCE p.37).
  if (!symbioticType(h)) { dropTags(h, (e) => e.startsWith("spores-cube:")); return undefined; }
  const [p, r, i] = raw.split(":");
  return { cells: cubeCells(parsePos(p as string)), at: `${r}:${i}` };
}
const inCube = (cells: readonly Pos[], p: Pos): boolean => cells.some((q) => samePos(q, p));

/** Halo of Spores as a reaction against `t`: used on any foe it can reach. */
function halo(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  if (!hasF(h, "Halo of Spores") || t.id === h.id || !hostile(h, t) || !alive(t) || t.hp <= 0) return;
  if (!reactsNow(h) || feet(h, t) > 10 || !canSee(s, h, t) || sporesCube(h)) return;
  h.turn.reaction = false;
  log(s, `Spores swirl from ${h.name} toward ${t.name} (Halo of Spores).`, "spell");
  if (featureSave(ctx, s, t, "con", spellDc(h), "Halo of Spores")) return;
  dealDamage(ctx, s, h, t, haloDice(h), "necrotic", "Halo of Spores");
}

/** A creature caught by the Spreading Spores cube (any creature, the druid's side too): the save or the Halo damage, once per turn. */
function sporeCloud(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  if (!alive(t) || t.hp <= 0 || usedThisTurn(s, t, `spores:${h.id}`)) return;
  if (featureSave(ctx, s, t, "con", spellDc(h), "Spreading Spores")) return;
  oncePerTurn(s, t, `spores:${h.id}`);
  dealDamage(ctx, s, h, t, haloDice(h), "necrotic", "Spreading Spores");
}

const spores: SubclassHooks = {
  build(_data, _ch, c) {
    if (!hasF(c, "Fungal Body")) return;
    for (const n of ["blinded", "deafened", "frightened", "poisoned"]) if (!c.conditionImmune.includes(n)) c.conditionImmune.push(n);
  },
  anyTurnStart(ctx, s, h, actor) {
    const cube = sporesCube(h);
    if (cube && expired(s, cube.at)) { dropTags(h, (e) => e.startsWith("spores-cube:")); log(s, `${h.name}'s spores settle (a minute has passed).`, "condition"); }
    else if (cube && inCube(cube.cells, actor.pos)) sporeCloud(ctx, s, h, actor);
    halo(ctx, s, h, actor);
  },
  moved(ctx, s, h, mover, from) {
    const cube = sporesCube(h);
    if (cube && inCube(cube.cells, mover.pos) && !inCube(cube.cells, from)) sporeCloud(ctx, s, h, mover);
    halo(ctx, s, h, mover);
  },
  afterRoll(_ctx, _s, h, _attacker, target, _opt, r) {
    // Fungal Body (TCE p.37): a critical hit against you becomes a normal hit unless you're incapacitated.
    if (target.id === h.id && r.crit && hasF(h, "Fungal Body") && !isIncapacitated(h)) return { cancelCrit: true };
    return undefined;
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Spreading Spores")) return [];
    const b = h.turn.bonus;
    const rows: FeatureRow[] = [{ id: "sub-spreading-spores", name: "Spreading Spores", cost: "bonus", target: "point", detail: `10 ft cube within 30 ft for 1 minute: ${haloDice(h)} necrotic to a creature entering or starting its turn there (Con save); no Halo reaction meanwhile`, blocked: why([b, "no bonus action left"], [symbioticType(h) !== undefined, "needs Symbiotic Entity active"]) }];
    if (sporesCube(h)) rows.push({ id: "sub-spores-dismiss", name: "Dismiss Spreading Spores", cost: "bonus", target: "none", detail: "the spores settle and your Halo of Spores returns", blocked: why([b, "no bonus action left"]) });
    return rows;
  },
  use(_ctx, s, h, id, _target, aim: Aim) {
    need(h.turn.bonus, "no bonus action left");
    if (id === "sub-spores-dismiss") {
      need(sporesCube(h) !== undefined, "no spores to dismiss");
      h.turn.bonus = false;
      dropTags(h, (e) => e.startsWith("spores-cube:"));
      log(s, `${h.name} lets the spores settle.`, "spell");
      return;
    }
    need(id === "sub-spreading-spores", `unknown feature ${id}`);
    need(symbioticType(h) !== undefined, "Spreading Spores needs Symbiotic Entity active");
    need(aim.point !== undefined && inBounds(s.env, aim.point), "Spreading Spores needs a point");
    const to = aim.point as Pos;
    need(distanceFeet(h.pos, to) <= 30 && (samePos(h.pos, to) || hasLineOfSight(s.env, h.pos, to)), "the spores fly up to 30 ft to a point in sight");
    h.turn.bonus = false;
    // Using the feature again moves the cube (TCE p.37).
    dropTags(h, (e) => e.startsWith("spores-cube:"));
    h.effects.push(`spores-cube:${posKey(to)}:${stamp(s)}`);
    log(s, `${h.name} hurls a cloud of spores at ${posKey(to)} (Spreading Spores).`, "spell");
    fx(s, h, "Spreading Spores", "aura", { damageType: "necrotic" });
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-spreading-spores")) return;
    const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
    const count = (cells: Pos[]): { foes: number; friends: number } => ({
      foes: foes.filter((e) => inCube(cells, e.pos)).length,
      friends: s.combatants.filter((o) => ally(h, o) && !o.dead && inCube(cells, o.pos)).length,
    });
    const cube = sporesCube(h);
    if (cube && count(cube.cells).foes > 0) return;
    let best: { p: Pos; n: number } | undefined;
    for (const e of foes) for (let dx = -1; dx <= 0; dx++) for (let dy = -1; dy <= 0; dy++) {
      const p = { x: e.pos.x + dx, y: e.pos.y + dy };
      if (!inBounds(s.env, p) || distanceFeet(h.pos, p) > 30 || !(samePos(h.pos, p) || hasLineOfSight(s.env, h.pos, p))) continue;
      const c = count(cubeCells(p));
      if (c.friends > 0) continue;
      if (!best || c.foes > best.n) best = { p, n: c.foes };
    }
    // Worth giving up the Halo reaction for two foes, or for one when no foe is within the halo's 10 ft.
    if (best && (best.n >= 2 || foes.every((e) => feet(h, e) > 10))) tryUse("sub-spreading-spores", { point: best.p });
  },
};

// ================================================================ Circle of Stars

/** The omen since the last long rest, rolled the first time it is needed and kept in two marker pools until the next long rest. */
function omenOf(ctx: Ctx, s: CombatState, h: Combatant): "weal" | "woe" | undefined {
  const weal = h.uses[`feat:${POOLS.weal}`], woe = h.uses[`feat:${POOLS.woe}`];
  if (weal === undefined || woe === undefined) return undefined;
  if (weal > 0 && woe > 0) {
    const r = roll("1d6", ctx.rng);
    const even = r.total % 2 === 0;
    h.uses[`feat:${even ? POOLS.woe : POOLS.weal}`] = 0;
    log(s, `${h.name} reads the stars: ${r.total}, ${even ? "Weal" : "Woe"} until the next long rest (Cosmic Omen).`, "info", [{ kind: "check", label: "Cosmic Omen", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
    return even ? "weal" : "woe";
  }
  return weal > 0 ? "weal" : woe > 0 ? "woe" : undefined;
}

/** Cosmic Omen's reaction: rolls the d6 and returns it, positive for Weal, negative for Woe. */
function omenDie(ctx: Ctx, s: CombatState, h: Combatant, roller: Combatant, kind: "weal" | "woe", what: string): number {
  h.turn.reaction = false;
  spend(h, POOLS.omen);
  const r = roll("1d6", ctx.rng);
  log(s, `${h.name}'s omen of ${kind === "weal" ? "weal" : "woe"} touches ${roller.name}'s ${what} (${kind === "weal" ? "+" : "-"}${r.total}, Cosmic Omen).`, "info", [{ kind: "check", label: `Cosmic Omen (${kind})`, sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  return kind === "weal" ? r.total : -r.total;
}

const canOmen = (s: CombatState, h: Combatant, c: Combatant): boolean =>
  hasF(h, "Cosmic Omen") && left(h, POOLS.omen) > 0 && reactsNow(h) && feet(h, c) <= 30 && canSee(s, h, c);

/** Star Map's free guiding bolt, as a spell grant (metamagic.ts grantFor): once per use of the "Star Map" pool, no slot. */
const STAR_GRANT = `grant:free-once:${POOLS.map}:0:1:Guiding Bolt`;

const stars: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    const pb = proficiencyBonus(ch.level);
    if (hasSubFeature(data, ch, "Star Map")) p[POOLS.map] = { max: pb, per: "long" };
    if (hasSubFeature(data, ch, "Cosmic Omen")) {
      p[POOLS.omen] = { max: pb, per: "long" };
      // Which omen the stars showed after the last long rest: both full means not rolled yet; the other one is spent.
      p[POOLS.weal] = { max: 1, per: "long" };
      p[POOLS.woe] = { max: 1, per: "long" };
    }
    return p;
  },
  tags(data, ch) {
    // Star Map (TCE p.38): guiding bolt without a slot while uses remain; with none left it takes a slot as usual.
    if (!hasSubFeature(data, ch, "Star Map")) return [];
    return proficiencyBonus(ch.level) - (ch.featureUses?.[POOLS.map] ?? 0) > 0 ? [STAR_GRANT] : [];
  },
  afterCast(_ctx, _s, h, caster, spell) {
    if (caster.id === h.id && spell.name === "Guiding Bolt" && left(h, POOLS.map) <= 0) dropTags(h, (e) => e === STAR_GRANT);
  },
  turnStart(ctx, s, h) { if (hasF(h, "Cosmic Omen")) omenOf(ctx, s, h); },
  toHit(ctx, s, h, attacker, target, opt) {
    // Woe on a foe's attack against a badly hurt member of this side, when the roll is close enough for a d6 to matter.
    if (!hostile(h, attacker) || !ally(h, target) || target.hp > target.maxHp / 2 || !canOmen(s, h, attacker)) return 0;
    const needed = target.ac - opt.toHit;
    if (needed < 2 || needed > 15 || omenOf(ctx, s, h) !== "woe") return 0;
    return omenDie(ctx, s, h, attacker, "woe", "attack");
  },
  saveMod(ctx, s, h, c, ability: Ability, info) {
    // Weal on this side's saves that could well fail; Woe on a foe's save it would likely pass.
    if (!canOmen(s, h, c)) return 0;
    const needed = info.dc - c.saves[ability];
    const weal = ally(h, c) && needed >= 6 && needed <= 25;
    const woe = hostile(h, c) && needed >= 2 && needed <= 17;
    if (!weal && !woe) return 0;
    const omen = omenOf(ctx, s, h);
    if (omen === "weal" && weal) return omenDie(ctx, s, h, c, "weal", `${ability.toUpperCase()} save`);
    if (omen === "woe" && woe) return omenDie(ctx, s, h, c, "woe", `${ability.toUpperCase()} save`);
    return 0;
  },
};

// ================================================================ Circle of Wildfire

/** Spectral flames of Cauterizing Flames ("cflame:<x,y>:<round>:<turn>"). */
const flames = (h: Combatant): { p: Pos; at: string; raw: string }[] =>
  h.effects.filter((e) => e.startsWith("cflame:")).map((raw) => { const [, p, r, i] = raw.split(":"); return { p: parsePos(p as string), at: `${r}:${i}`, raw }; });

const wildfire: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return hasSubFeature(data, ch, "Cauterizing Flames") ? { [POOLS.flames]: { max: proficiencyBonus(ch.level), per: "long" } } : {}; },
  onDrop(_ctx, s, h, victim) {
    // A death (not a fall to 0 hit points) of a Small or larger creature within 30 ft; the wildfire spirit is not modelled.
    if (!hasF(h, "Cauterizing Flames") || h.dead || !victim.dead || victim.size === "tiny" || feet(h, victim) > 30) return;
    h.effects.push(`cflame:${posKey(victim.pos)}:${stamp(s)}`);
    log(s, `A spectral flame flickers up where ${victim.name} fell (Cauterizing Flames).`, "spell");
  },
  anyTurnStart(_ctx, s, h) {
    for (const f of flames(h)) if (expired(s, f.at)) dropTags(h, (e) => e === f.raw);
  },
  moved(ctx, s, h, mover) {
    const f = flames(h).find((x) => samePos(x.p, mover.pos));
    if (!f || !reactsNow(h) || left(h, POOLS.flames) <= 0 || !canSee(s, h, mover)) return;
    // Heal a hurt member of this side, burn a foe; the flame is left for a creature of this side at full health.
    const heal = ally(h, mover);
    if (heal && mover.hp >= mover.maxHp) return;
    h.turn.reaction = false;
    spend(h, POOLS.flames);
    dropTags(h, (e) => e === f.raw);
    const wis = mod(h, "wis");
    if (heal) {
      const r = roll("2d10", ctx.rng);
      log(s, `${h.name} turns the spectral flame into healing for ${mover.name} (Cauterizing Flames).`, "heal", [{ kind: "damage", label: "Cauterizing Flames", sides: 10, dice: [...r.rolls], kept: [...r.rolls], modifier: wis, total: r.total + wis, outcome: "info" }]);
      healCombatant(s, mover, Math.max(0, r.total + wis));
      fx(s, h, "Cauterizing Flames", "heal", { target: mover, outcome: "healed" });
    } else dealDamage(ctx, s, h, mover, `2d10${signed(wis)}`, "fire", "Cauterizing Flames");
  },
};

export const druid: SubclassModule = {
  "Circle of the Land": land,
  "Circle of Dreams": dreams,
  "Circle of the Shepherd": shepherd,
  "Circle of Spores": spores,
  "Circle of Stars": stars,
  "Circle of Wildfire": wildfire,
};

/** The omen a Circle of Stars character rolled since its last long rest, read from the marker pools (undefined: not rolled yet). */
export function cosmicOmenOf(ch: Character): "weal" | "woe" | undefined {
  const u = ch.featureUses ?? {};
  if (u[POOLS.woe]) return "weal";
  if (u[POOLS.weal]) return "woe";
  return undefined;
}
