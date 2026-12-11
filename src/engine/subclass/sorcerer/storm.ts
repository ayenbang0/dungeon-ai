/**
 * Storm Sorcery (XGtE p.52-53; the SCAG p.137-138 entry of the same name is the same subclass and the game keeps the first).
 * - Wind Speaker (p.52), Storm Guide (p.52): languages and weather control, not combat rules.
 * - Tempestuous Magic (p.52): after casting a spell of 1st level or higher, a bonus action flies the sorcerer up to 10 feet without
 *   provoking opportunity attacks. (The book also allows the flight just before the spell; here it follows the spell.)
 * - Heart of the Storm (p.52): resistance to lightning and thunder; casting a spell of 1st level or higher that deals lightning or
 *   thunder damage makes the chosen creatures it can see within 10 feet take lightning or thunder damage equal to half the sorcerer
 *   level.
 * - Storm's Fury (p.53): a reaction to being hit by a melee attack: lightning damage equal to the sorcerer level to the attacker,
 *   and a Strength save against the spell save DC or it is pushed up to 20 feet away.
 * - Wind Soul (p.53): immunity to lightning and thunder and a flying speed of 60 feet; an action (once per short rest) gives up to
 *   3 + Charisma modifier creatures within 30 feet a flying speed of 30 feet for an hour while the sorcerer's own drops to 30 feet.
 */
import type { Spell } from "../../../data/schema.js";
import {
  type Combatant, type CombatState, type Ctx, alive, alliesOf, applyEnterEffects, enemiesOf, hasCondition, log, pushAway, reactionMove,
} from "../../combat.js";
import type { Pos } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { dcOf, dealDamage, featureSave, feet, fx, hasF, hostile, left, lvl, mod, reacts, spend, within } from "../kit.js";
import { canMove, freeCell, startFlying } from "./common.js";

const WIND_SOUL = "Wind Soul";
const STORM_TYPES = ["lightning", "thunder"];
const stormSpell = (spell: Spell): boolean => spell.level >= 1 && (spell.mechanics.damage ?? []).some((d) => STORM_TYPES.includes(String(d.type).toLowerCase()));

/** Creatures Heart of the Storm strikes: hostile creatures within 10 feet that the sorcerer can see. */
const eruptionTargets = (s: CombatState, h: Combatant): Combatant[] => within(s, h, 10, (o) => o.id !== h.id && hostile(h, o) && o.hp > 0);

function erupt(ctx: Ctx, s: CombatState, h: Combatant, ids: string[]): void {
  const targets = ids.map((id) => s.combatants.find((c) => c.id === id)).filter((c): c is Combatant => c !== undefined && alive(c) && c.hp > 0);
  if (targets.length === 0) return;
  // Lightning or thunder, chosen each time: the one fewer of the targets resist or are immune to.
  const shrugs = (t: string): number => targets.filter((c) => c.resist.some((r) => r.includes(t)) || c.immune.some((r) => r.includes(t))).length;
  const type = shrugs("thunder") < shrugs("lightning") ? "thunder" : "lightning";
  const n = Math.floor(lvl(h) / 2);
  if (n <= 0) return;
  log(s, `Stormy magic erupts from ${h.name} (Heart of the Storm).`, "spell");
  for (const t of targets) dealDamage(ctx, s, h, t, String(n), type, "Heart of the Storm");
}

/** A free cell within 10 ft that a companion can fly to, as far from its foes as possible (or undefined if none is better). */
function hopCell(s: CombatState, h: Combatant): Pos | undefined {
  const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
  if (foes.length === 0) return undefined;
  const dist = (p: Pos): number => Math.min(...foes.map((e) => Math.max(Math.abs(e.pos.x - p.x), Math.abs(e.pos.y - p.y)) * 5));
  let best: Pos | undefined;
  let bestD = dist(h.pos);
  for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const p = { x: h.pos.x + dx, y: h.pos.y + dy };
    if ((dx === 0 && dy === 0) || !freeCell(s, p, h)) continue;
    if (dist(p) > bestD) { bestD = dist(p); best = p; }
  }
  return best;
}

export const storm: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, WIND_SOUL)) p[WIND_SOUL] = { max: 1, per: "short" };
    return p;
  },
  build(data, ch, c) {
    // Heart of the Storm (XGtE p.52): resistance to lightning and thunder damage.
    if (hasSubFeature(data, ch, "Heart of the Storm")) for (const t of STORM_TYPES) if (!c.resist.includes(t)) c.resist.push(t);
    // Wind Soul (XGtE p.53): immunity to lightning and thunder damage and a magical flying speed of 60 feet.
    if (hasSubFeature(data, ch, WIND_SOUL)) {
      for (const t of STORM_TYPES) if (!c.immune.includes(t)) c.immune.push(t);
      startFlying(c, "wind-soul", 60);
    }
  },

  // Heart of the Storm strikes "when you start casting": the creatures within 10 feet are taken as the spell begins.
  castKind(_s, h, spell, kind) {
    h.flags = h.flags.filter((f) => !f.startsWith("storm-start:"));
    if (hasF(h, "Heart of the Storm") && stormSpell(spell)) h.flags.push(`storm-start:${spell.name}:${eruptionTargets(_s, h).map((c) => c.id).join(",")}`);
    return kind;
  },
  afterCast(ctx, s, h, caster, spell) {
    if (caster.id !== h.id) return;
    // Tempestuous Magic: the 10-foot flight is open right after a spell of 1st level or higher.
    if (hasF(h, "Tempestuous Magic") && spell.level >= 1) h.flags.push("turn:tempest");
    const start = h.flags.find((f) => f.startsWith("storm-start:"));
    h.flags = h.flags.filter((f) => !f.startsWith("storm-start:"));
    if (!hasF(h, "Heart of the Storm") || !stormSpell(spell)) return;
    const [, name, ids] = (start ?? "").split(":");
    erupt(ctx, s, h, name === spell.name ? (ids ? ids.split(",") : []) : eruptionTargets(s, h).map((c) => c.id));
  },

  whenHit(ctx, s, h, attacker, target, opt) {
    // Storm's Fury: a melee attack that hits the sorcerer.
    if (target.id !== h.id || !hasF(h, "Storm's Fury") || !opt.melee || feet(attacker, h) > Math.max(5, opt.reach) || !hostile(h, attacker) || !alive(attacker) || !reacts(h)) return;
    h.turn.reaction = false;
    log(s, `${h.name} answers with Storm's Fury!`, "spell");
    dealDamage(ctx, s, h, attacker, String(lvl(h)), "lightning", "Storm's Fury");
    if (!alive(attacker) || attacker.hp <= 0) return;
    if (!featureSave(ctx, s, attacker, "str", h.spellDc ?? dcOf(h, "cha"), "Storm's Fury")) {
      const moved = pushAway(s, h.pos, attacker, 20);
      if (moved > 0) { log(s, `${attacker.name} is hurled ${moved} ft away.`, "move"); applyEnterEffects(ctx, s, attacker); }
    }
  },

  rows(_ctx, s, h, why) {
    const rows = [];
    if (h.flags.includes("turn:tempest")) rows.push({ id: "sub-tempest", name: "Tempestuous Magic", cost: "bonus" as const, target: "point" as const,
      detail: "fly up to 10 ft without provoking opportunity attacks", blocked: why([h.turn.bonus, "no bonus action left"], [canMove(h) && !hasCondition(h, "prone"), "you cannot move"]) });
    if (hasF(h, WIND_SOUL)) rows.push({ id: "sub-wind-soul", name: "Wind Soul: share flight", cost: "action" as const, target: "none" as const,
      detail: `up to ${3 + mod(h, "cha")} creatures within 30 ft gain a 30 ft flying speed for 1 hour; yours drops to 30 ft (${left(h, WIND_SOUL)} left)`,
      blocked: why([h.turn.action, "no action left"], [left(h, WIND_SOUL) > 0, "used; returns on a rest"]) });
    return rows;
  },
  use(ctx, s, h, id, _target, aim) {
    if (id === "sub-tempest") {
      if (!h.flags.includes("turn:tempest")) throw new Error("cast a spell of 1st level or higher first");
      if (!h.turn.bonus) throw new Error("no bonus action left");
      if (!canMove(h) || hasCondition(h, "prone")) throw new Error("you cannot move");
      if (!aim.point) throw new Error("choose where to fly");
      const was = h.flying;
      h.flying = true;
      try { reactionMove(ctx, s, h, aim.point, 10, () => false); } finally { h.flying = was; }
      h.turn.bonus = false;
      h.flags = h.flags.filter((f) => f !== "turn:tempest");
      // The flight ends where it ends: a creature that cannot stay aloft comes down there.
      if (!h.flying) applyEnterEffects(ctx, s, h);
      fx(s, h, "Tempestuous Magic", "move", { damageType: "lightning" });
      return;
    }
    if (id === "sub-wind-soul") {
      if (!h.turn.action) throw new Error("no action left");
      spend(h, WIND_SOUL);
      h.turn.action = false;
      h.flySpeed = Math.min(h.flySpeed, 30);
      const chosen = [h, ...alliesOf(s, h)].filter((a) => a.id !== h.id && feet(h, a) <= 30).slice(0, Math.max(0, 3 + mod(h, "cha")));
      for (const a of chosen) startFlying(a, "wind-soul-gift", 30);
      log(s, `${h.name} shares the wind: ${chosen.length ? chosen.map((a) => a.name).join(", ") : "nobody"} can fly 30 ft for an hour; ${h.name}'s own flight drops to 30 ft.`, "spell");
      fx(s, h, WIND_SOUL, "buff");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    // Fly clear of a foe in melee after the spell, without provoking.
    if (usable("sub-tempest") && enemiesOf(s, h).some((e) => e.hp > 0 && feet(h, e) <= 5)) { const to = hopCell(s, h); if (to) tryUse("sub-tempest", { point: to }); }
  },
};

