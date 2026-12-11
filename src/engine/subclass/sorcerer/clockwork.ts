/**
 * Clockwork Soul (TCE p.68-69).
 * - Clockwork Magic (p.68): granted centrally (subclass grantedSpells); the clockwork flourishes are flavour.
 * - Restore Balance (p.68): when a creature the sorcerer can see within 60 feet is about to roll a d20 with advantage or disadvantage,
 *   its reaction stops that roll from being affected by advantage and disadvantage; proficiency bonus times per long rest. Modelled for
 *   attack rolls (weapon and spell): a foe's advantage, or an ally's (or the sorcerer's own) disadvantage. Saving throws and ability
 *   checks are not modelled: the engine offers no reaction before another creature's save.
 * - Bastion of Law (p.68): an action and 1-5 sorcery points ward the sorcerer or a creature it can see within 30 feet with that many d8s;
 *   when the warded creature takes damage it can spend dice and reduce the damage by their total. A new ward replaces the old one.
 * - Trance of Order (p.69): a bonus action, 1 minute: attack rolls against the sorcerer can't benefit from advantage, and its attack
 *   rolls and saving throws treat a d20 of 9 or lower as a 10 (ability checks are not modelled). Once per long rest, or 5 sorcery points.
 * - Clockwork Cavalcade (p.69): an action fills a 30-foot cube originating from the sorcerer: up to 100 hit points restored, divided
 *   among chosen creatures in the cube; every spell of 6th level or lower ends on chosen creatures in the cube (here: the conditions a
 *   foe's concentration spell holds on the sorcerer's allies). Once per long rest, or 7 sorcery points.
 */
import {
  type Combatant, type CombatState, type Ctx, alive, canSee, enemiesOf, healCombatant, isIncapacitated, log,
} from "../../combat.js";
import { roll } from "../../dice.js";
import { type Pos, areaCells, distanceFeet, posKey } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { feet, fx, hasF, hostile, left, reacts, spend } from "../kit.js";
import { dropTag, expired, oneMinute, points, setTag, spendPoints, tagOf } from "./common.js";

const BALANCE = "Restore Balance";
const TRANCE = "Trance of Order";
const CAVALCADE = "Clockwork Cavalcade";

const inTrance = (h: Combatant): boolean => tagOf(h, "trance-until:") !== undefined;
const wardOf = (c: Combatant, hid: string): number => Number(c.effects.find((e) => e.startsWith("bastion:") && e.endsWith(`@${hid}`))?.slice("bastion:".length).split("@")[0] ?? 0);

/** Creatures Bastion of Law can ward: the sorcerer, or a creature it can see within 30 feet. */
const bastionTargets = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((c) => alive(c) && (c.id === h.id || (!hostile(h, c) && feet(h, c) <= 30 && canSee(s, h, c))));

/** Cells of the 30-foot cube that starts at the sorcerer and faces `toward` (as spellcast.ts's selfCubeCenter, which this module may
 * not import: see late.ts). */
function cubeCells(s: CombatState, h: Combatant, toward: Pos): Pos[] {
  const half = 3; // floor(30 ft / 5 ft / 2)
  const dx = Math.sign(toward.x - h.pos.x), dy = Math.sign(toward.y - h.pos.y);
  return areaCells(s.env, "cube", h.pos, { x: h.pos.x + dx * (half + 1), y: h.pos.y + dy * (half + 1) }, 30);
}

function cavalcade(ctx: Ctx, s: CombatState, h: Combatant, toward: Pos): void {
  const keys = new Set(cubeCells(s, h, toward).map(posKey));
  keys.add(posKey(h.pos));
  const inCube = s.combatants.filter((c) => alive(c) && keys.has(posKey(c.pos)) && !hostile(h, c));
  log(s, `Spirits of order fill a 30-foot cube around ${h.name} (Clockwork Cavalcade).`, "spell");
  // Up to 100 hit points, divided among the sorcerer's side: the fallen first, then the most hurt.
  let pool = 100;
  const order = [...inCube].filter((c) => c.hp < c.maxHp).sort((a, b) => (a.hp > 0 ? 1 : 0) - (b.hp > 0 ? 1 : 0) || a.hp / a.maxHp - b.hp / b.maxHp);
  for (const c of order) {
    if (pool <= 0) break;
    const give = Math.min(pool, c.maxHp - c.hp);
    pool -= healCombatant(s, c, give);
  }
  // Spells of 6th level or lower end on the chosen creatures: what a foe's concentration spell holds on them.
  for (const c of inCube) for (const foe of enemiesOf(s, h)) {
    const conc = foe.concentration;
    if (!conc || !conc.targets.includes(c.id)) continue;
    const spell = ctx.data.spells.find(conc.spell);
    if (!spell || spell.level > 6) continue;
    const conds = spell.mechanics.conditions ?? [];
    const before = c.conditions.length;
    c.conditions = c.conditions.filter((x) => x.sourceId !== foe.id || !conds.includes(x.name));
    conc.targets = conc.targets.filter((id) => id !== c.id);
    if (c.conditions.length !== before) log(s, `${foe.name}'s ${spell.name} ends on ${c.name}.`, "spell");
  }
  fx(s, h, CAVALCADE, "heal", { outcome: "healed" });
}

export const clockwork: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, BALANCE)) p[BALANCE] = { max: 2 + Math.floor((ch.level - 1) / 4), per: "long" };
    if (hasSubFeature(data, ch, TRANCE)) p[TRANCE] = { max: 1, per: "long" };
    if (hasSubFeature(data, ch, CAVALCADE)) p[CAVALCADE] = { max: 1, per: "long" };
    return p;
  },

  beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
    // Trance of Order: attack rolls against the sorcerer can't benefit from advantage.
    if (target.id === h.id && inTrance(h) && m.advantage) { m.advantage = false; m.reasons.push("-Trance of Order (no advantage)"); }
    // Restore Balance.
    if (!hasF(h, BALANCE) || left(h, BALANCE) < 1 || !reacts(h)) return;
    if (attacker.id !== h.id && (feet(h, attacker) > 60 || !canSee(s, h, attacker))) return;
    const foeAdv = hostile(h, attacker) && m.advantage && !m.disadvantage;
    const allyDis = !hostile(h, attacker) && m.disadvantage && !m.advantage;
    if (!foeAdv && !allyDis) return;
    spend(h, BALANCE);
    h.turn.reaction = false;
    m.advantage = false;
    m.disadvantage = false;
    m.reasons.push(`=${h.name}'s Restore Balance`);
    log(s, `${h.name} restores the balance: ${attacker.name} rolls without ${foeAdv ? "advantage" : "disadvantage"} (Restore Balance).`, "spell");
    fx(s, h, BALANCE, "defend", { target: attacker });
  },
  attackMinD20(_s, h, attacker) { return attacker.id === h.id && inTrance(h) ? 10 : 0; },
  saveMinD20(_s, h, c) { return c.id === h.id && inTrance(h) ? 10 : 0; },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "trance-until:")) { dropTag(h, "trance-until:"); log(s, `${h.name}'s Trance of Order ends.`, "condition"); }
  },

  damageTaken(ctx, s, h, target, amount) {
    // Bastion of Law: the warded creature spends dice to soak the damage (enough dice to cover it on average, as many as it has).
    const n = wardOf(target, h.id);
    if (n <= 0 || amount <= 0 || target.dead) return amount;
    const use = Math.min(n, Math.ceil(amount / 4.5));
    const soaked = roll(`${use}d8`, ctx.rng).total;
    target.effects = target.effects.filter((e) => !(e.startsWith("bastion:") && e.endsWith(`@${h.id}`)));
    if (n - use > 0) target.effects.push(`bastion:${n - use}@${h.id}`);
    log(s, `${target.name}'s ward absorbs ${Math.min(soaked, amount)} damage (Bastion of Law, ${use}d8; ${n - use} left).`, "info");
    return Math.max(0, amount - soaked);
  },

  targets(s, h, id) {
    if (id.startsWith("sub-bastion:")) return bastionTargets(s, h);
    return [];
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    const t = h.turn;
    if (hasF(h, "Bastion of Law")) for (let n = 1; n <= 5; n++) {
      if (n > 1 && points(h) < n) break;
      rows.push({ id: `sub-bastion:${n}`, name: `Bastion of Law (${n} point${n > 1 ? "s" : ""})`, cost: "action", target: "ally",
        detail: `ward you or a creature within 30 ft with ${n}d8 to absorb damage; replaces your previous ward (${points(h)} sorcery points)`,
        blocked: why([t.action, "no action left"], [points(h) >= n, `needs ${n} sorcery point${n > 1 ? "s" : ""}`]) });
    }
    if (hasF(h, TRANCE)) rows.push({ id: "sub-trance", name: TRANCE, cost: "bonus", target: "none",
      detail: `1 minute: no advantage on attacks against you; your attack rolls and saves count a d20 of 9 or lower as 10 (${left(h, TRANCE) > 0 ? "1 use left" : "5 sorcery points"})`,
      blocked: why([t.bonus, "no bonus action left"], [!inTrance(h), "already in the trance"], [left(h, TRANCE) > 0 || points(h) >= 5, "used; 5 sorcery points needed"]) });
    if (hasF(h, CAVALCADE)) rows.push({ id: "sub-cavalcade", name: CAVALCADE, cost: "action", target: "point",
      detail: `30-ft cube from you: up to 100 HP of healing among allies, foes' spells of 6th level or lower end on them (${left(h, CAVALCADE) > 0 ? "1 use left" : "7 sorcery points"})`,
      blocked: why([t.action, "no action left"], [left(h, CAVALCADE) > 0 || points(h) >= 7, "used; 7 sorcery points needed"]) });
    void s;
    return rows;
  },
  use(ctx, s, h, id, target, aim) {
    if (id.startsWith("sub-bastion:")) {
      const n = Number(id.slice("sub-bastion:".length));
      if (!(n >= 1 && n <= 5)) throw new Error(`unknown feature ${id}`);
      if (!h.turn.action) throw new Error("no action left");
      const t = target ?? s.combatants.find((c) => c.id === aim.targetId) ?? h;
      if (!bastionTargets(s, h).some((c) => c.id === t.id)) throw new Error(`${t.name} is not you or a creature you can see within 30 ft`);
      if (points(h) < n) throw new Error(`needs ${n} sorcery points`);
      spendPoints(h, n);
      h.turn.action = false;
      for (const c of s.combatants) c.effects = c.effects.filter((e) => !(e.startsWith("bastion:") && e.endsWith(`@${h.id}`)));
      t.effects.push(`bastion:${n}@${h.id}`);
      log(s, `${h.name} wards ${t.id === h.id ? "itself" : t.name} with ${n}d8 (Bastion of Law).`, "spell");
      fx(s, h, "Bastion of Law", "defend", { target: t });
      return;
    }
    if (id === "sub-trance") {
      if (!h.turn.bonus) throw new Error("no bonus action left");
      if (inTrance(h)) throw new Error("already in the trance");
      if (left(h, TRANCE) > 0) spend(h, TRANCE); else { if (points(h) < 5) throw new Error("needs 5 sorcery points"); spendPoints(h, 5); }
      h.turn.bonus = false;
      setTag(h, "trance-until:", oneMinute(s));
      log(s, `${h.name} enters a Trance of Order.`, "condition");
      fx(s, h, TRANCE, "buff");
      return;
    }
    if (id === "sub-cavalcade") {
      if (!h.turn.action) throw new Error("no action left");
      if (!aim.point || (aim.point.x === h.pos.x && aim.point.y === h.pos.y)) throw new Error("pick a direction for the cube");
      if (left(h, CAVALCADE) > 0) spend(h, CAVALCADE); else { if (points(h) < 7) throw new Error("needs 7 sorcery points"); spendPoints(h, 7); }
      h.turn.action = false;
      cavalcade(ctx, s, h, aim.point);
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Clockwork Cavalcade when allies near the sorcerer have lost at least 60 hit points between them (or one is down).
    if (usable("sub-cavalcade")) {
      let best: { p: Pos; need: number } | undefined;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const p = { x: h.pos.x + dx * 6, y: h.pos.y + dy * 6 };
        const keys = new Set(cubeCells(s, h, p).map(posKey));
        keys.add(posKey(h.pos));
        const need = s.combatants.filter((c) => alive(c) && !hostile(h, c) && keys.has(posKey(c.pos))).reduce((n, c) => n + (c.hp <= 0 ? 60 : c.maxHp - c.hp), 0);
        if (!best || need > best.need) best = { p, need };
      }
      if (best && best.need >= 60 && tryUse("sub-cavalcade", { point: best.p })) return true;
    }
    // Bastion of Law at the start of a fight: the most points it can spare (keeping 2 for metamagic) on the frailest ally in the thick of it.
    if (!h.flags.includes("bastion-ai") && !s.combatants.some((c) => c.effects.some((e) => e.startsWith("bastion:") && e.endsWith(`@${h.id}`)))) {
      const n = Math.min(5, points(h) - 2);
      const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
      if (n >= 2 && usable(`sub-bastion:${n}`) && foes.length > 0) {
        const pick = bastionTargets(s, h).filter((c) => !isIncapacitated(c) && c.hp > 0).sort((a, b) => a.maxHp - b.maxHp)[0];
        if (pick && tryUse(`sub-bastion:${n}`, { targetId: pick.id })) { h.flags.push("bastion-ai"); return true; }
      }
    }
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (usable("sub-trance") && enemiesOf(s, h).some((e) => e.hp > 0 && distanceFeet(e.pos, h.pos) <= 30)) tryUse("sub-trance");
  },
};
