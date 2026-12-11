/**
 * Shadow Magic (XGtE p.50-51).
 * - Eyes of the Dark (p.50): darkvision 120 feet; from 3rd level darkness (granted centrally) can also be cast with 2 sorcery points
 *   instead of a slot. Seeing through that darkness is not modelled: the sight rules have no per-caster exception to magical darkness.
 * - Strength of the Grave (p.51): damage that drops the sorcerer to 0 hit points allows a Charisma save (DC 5 + the damage taken) to
 *   drop to 1 instead; not against radiant damage or a critical hit; after a success, once per long rest.
 * - Hound of Ill Omen (p.51): a summoned creature, not modelled (no summons in fights).
 * - Shadow Walk (p.51): a bonus action teleports from dim light or darkness up to 120 feet to dim light or darkness it can see.
 * - Umbral Form (p.51): a bonus action and 6 sorcery points, 1 minute: resistance to all damage but force and radiant. Moving through
 *   creatures and objects is not modelled (paths cannot cross walls).
 */
import { type Combatant, type CombatState, type Ctx, enemiesOf, isIncapacitated, log } from "../../combat.js";
import type { Pos } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { dcOf, featureSave, feet, fx, hasF, left, lvl, spend } from "../kit.js";
import { castWithPoints, dropTag, expired, lightLevel, oneMinute, points, setTag, spendPoints, tagOf, teleport, teleportBlock } from "./common.js";

const GRAVE = "Strength of the Grave";
const shadowy = (s: CombatState, p: Pos): boolean => lightLevel(s, p) !== "bright";

function shadowWalkBlock(s: CombatState, h: Combatant, dest: Pos | undefined): string | undefined {
  if (!shadowy(s, h.pos)) return "you are not in dim light or darkness";
  const b = teleportBlock(s, h, dest, 120);
  if (b) return b;
  return shadowy(s, dest as Pos) ? undefined : "the destination is not in dim light or darkness";
}

/** A dim or dark free cell within 120 ft that a threatened companion can see, as far from foes as possible. */
function shadowEscape(s: CombatState, h: Combatant): Pos | undefined {
  const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
  if (foes.length === 0) return undefined;
  let best: Pos | undefined;
  let bestD = Math.min(...foes.map((e) => feet(h, e)));
  for (let y = 0; y < s.env.height; y++) for (let x = 0; x < s.env.width; x++) {
    const p = { x, y };
    if (shadowWalkBlock(s, h, p)) continue;
    const near = Math.min(...foes.map((e) => Math.max(Math.abs(e.pos.x - x), Math.abs(e.pos.y - y)) * 5));
    if (near > bestD) { bestD = near; best = p; }
  }
  return best;
}

function endUmbral(s: CombatState, h: Combatant, why: string): void {
  if (tagOf(h, "umbral-until:") === undefined) return;
  dropTag(h, "umbral-until:");
  log(s, `${h.name} leaves the Umbral Form (${why}).`, "condition");
}

export const shadow: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, GRAVE)) p[GRAVE] = { max: 1, per: "long" };
    return p;
  },
  build(_data, _ch, c) {
    // Eyes of the Dark (XGtE p.50): darkvision out to 120 feet.
    c.senses = { ...c.senses, darkvision: Math.max(c.senses.darkvision, 120) };
  },

  // Strength of the Grave: the damage that dropped the sorcerer is remembered on the way in (after resistance).
  damageTaken(_ctx, _s, h, target, amount, type, info) {
    if (target.id === h.id && hasF(h, GRAVE)) { h.flags = h.flags.filter((f) => !f.startsWith("grave-hit:")); h.flags.push(`grave-hit:${amount}:${type}:${info.crit ? 1 : 0}`); }
    return amount;
  },
  shrugOff(ctx, s, h) {
    if (!hasF(h, GRAVE) || left(h, GRAVE) < 1) return false;
    const hit = h.flags.find((f) => f.startsWith("grave-hit:"));
    if (!hit) return false;
    const [, amount, type, crit] = hit.split(":");
    if (type === "radiant" || crit === "1") return false;
    const dc = 5 + Number(amount);
    if (!featureSave(ctx, s, h, "cha", dc, GRAVE)) return false;
    spend(h, GRAVE);
    h.hp = 1;
    log(s, `${h.name} refuses to fall and drops to 1 HP instead (Strength of the Grave).`, "heal");
    fx(s, h, GRAVE, "heal", { target: h, outcome: "healed", damageType: "necrotic" });
    return true;
  },

  resists(_s, h, target, type) {
    // Umbral Form: resistance to all damage except force and radiant.
    return target.id === h.id && tagOf(h, "umbral-until:") !== undefined && type !== "force" && type !== "radiant";
  },
  turnStart(_ctx, s, h) { if (expired(s, h, "umbral-until:")) endUmbral(s, h, "a minute has passed"); },
  anyTurnEnd(_ctx, s, h) { if (isIncapacitated(h)) endUmbral(s, h, "incapacitated"); },
  afterDamage(_ctx, s, h, target) { if (target.id === h.id && isIncapacitated(h)) endUmbral(s, h, "incapacitated"); },

  rows(_ctx, _s, h, why) {
    const rows = [];
    const t = h.turn;
    if (hasF(h, "Eyes of the Dark") && lvl(h) >= 3 && h.spells.includes("Darkness")) rows.push({ id: "sub-shadow-darkness", name: "Eyes of the Dark: darkness (2 sorcery points)", cost: "action" as const, target: "point" as const,
      detail: `cast darkness with 2 sorcery points instead of a slot (${points(h)} left)`, blocked: why([t.action, "no action left"], [points(h) >= 2, "needs 2 sorcery points"]) });
    if (hasF(h, "Shadow Walk")) rows.push({ id: "sub-shadow-walk", name: "Shadow Walk", cost: "bonus" as const, target: "point" as const,
      detail: "teleport up to 120 ft from dim light or darkness to dim light or darkness you can see", blocked: why([t.bonus, "no bonus action left"], [shadowy(_s, h.pos), "you are not in dim light or darkness"]) });
    if (hasF(h, "Umbral Form")) {
      const on = tagOf(h, "umbral-until:") !== undefined;
      rows.push({ id: "sub-umbral-form", name: on ? "Umbral Form: dismiss" : "Umbral Form", cost: "bonus" as const, target: "none" as const, toggle: true, on,
        detail: on ? "return to your normal form" : `6 sorcery points: resist all damage but force and radiant for 1 minute (${points(h)} left)`,
        blocked: why([t.bonus, "no bonus action left"], [on || points(h) >= 6, "needs 6 sorcery points"]) });
    }
    return rows;
  },
  use(ctx, s, h, id, _target, aim) {
    if (id === "sub-shadow-darkness") {
      if (!aim.point) throw new Error("choose where the darkness goes");
      castWithPoints(ctx, s, h, "Darkness", 2, { point: aim.point });
      return;
    }
    if (!h.turn.bonus) throw new Error("no bonus action left");
    if (id === "sub-shadow-walk") {
      const block = shadowWalkBlock(s, h, aim.point);
      if (block) throw new Error(block);
      h.turn.bonus = false;
      teleport(ctx, s, h, aim.point as Pos, "Shadow Walk");
      fx(s, h, "Shadow Walk", "move");
      return;
    }
    if (id === "sub-umbral-form") {
      if (tagOf(h, "umbral-until:") !== undefined) { h.turn.bonus = false; endUmbral(s, h, "dismissed"); return; }
      spendPoints(h, 6);
      h.turn.bonus = false;
      setTag(h, "umbral-until:", oneMinute(s));
      log(s, `${h.name} becomes a shadowy form (Umbral Form, 6 sorcery points).`, "condition");
      fx(s, h, "Umbral Form", "shape", { damageType: "necrotic" });
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
    if (usable("sub-umbral-form") && tagOf(h, "umbral-until:") === undefined && (foes.filter((e) => feet(h, e) <= 30).length >= 2 || h.hp < h.maxHp / 2)) { if (tryUse("sub-umbral-form")) return; }
    if (usable("sub-shadow-walk") && h.hp <= h.maxHp / 2 && foes.some((e) => feet(h, e) <= 5)) { const to = shadowEscape(s, h); if (to) tryUse("sub-shadow-walk", { point: to }); }
  },
};

