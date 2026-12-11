/**
 * Aberrant Mind (TCE p.66-67).
 * - Psionic Spells (p.66): granted centrally (subclass grantedSpells).
 * - Telepathic Speech (p.66): conversation only, not combat rules.
 * - Psionic Sorcery (p.67): a Psionic Spell of 1st level or higher can be cast by spending sorcery points equal to its level instead of
 *   a slot, with no verbal or somatic components (and no material ones unless consumed or priced).
 * - Psychic Defenses (p.67): resistance to psychic damage; advantage on saves against being charmed or frightened.
 * - Revelation in Flesh (p.67): a bonus action and 1+ sorcery points, 10 minutes, one benefit per point: see invisible creatures within
 *   60 feet (not modelled: the sight rules give no creature that sense), a flying speed equal to the walking speed (hover), a swimming
 *   speed of twice the walking speed with water breathing, or squeezing through 1-inch spaces and spending 5 feet of movement to escape
 *   nonmagical restraints or a grapple (the grapple escape is modelled).
 * - Warping Implosion (p.67): an action teleports the sorcerer up to 120 feet to an unoccupied space it can see; each creature within
 *   30 feet of the space it left makes a Strength save against the spell save DC: 3d10 force damage and pulled straight toward that
 *   space as far as possible on a failure, half damage and no pull on a success. Once per long rest, or 5 sorcery points.
 */
import type { Spell } from "../../../data/schema.js";
import {
  type Combatant, type CombatState, type Ctx, alive, applyEnterEffects, canSee, effectiveSpeed, enemiesOf, hasCondition, log, removeCondition, rollSave,
} from "../../combat.js";
import { roll } from "../../dice.js";
import { type Pos, distanceFeet } from "../../environment.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { dcOf, dealDamage, feet, fx, hasF, hostile, left, spend, within } from "../kit.js";
import { castWithPoints, freeCell, points, setTag, spendPoints, startFlying, tagOf, teleport, teleportBlock } from "./common.js";

const IMPLOSION = "Warping Implosion";
const REVEAL = "Revelation in Flesh";
const rowId = (spell: string): string => `sub-psionic:${spell}`;

/** The sorcerer's Psionic Spells of 1st level or higher, from the subclass's spell table, that it knows. */
function psionicSpells(ctx: Ctx, h: Combatant): Spell[] {
  const sub = ctx.data.subclasses.find("Aberrant Mind");
  const out: Spell[] = [];
  for (const g of sub?.grantedSpells ?? []) if (g.level <= lvl(h)) for (const n of g.spells) {
    const sp = ctx.data.spells.find(n);
    // Only spells that do something in a fight here (Sending, Detect Thoughts, Rary's Telepathic Bond do not).
    const m = sp?.mechanics;
    const fights = m && (m.damage || m.save || m.attack || m.healing || (m.conditions ?? []).length > 0 || m.area);
    if (sp && sp.level >= 1 && fights && h.spells.includes(sp.name)) out.push(sp);
  }
  return out;
}
const lvl = (h: Combatant): number => h.sub?.level ?? 0;

/** What a Psionic Sorcery row aims at: a point for area spells, a creature otherwise. */
function aimKind(spell: Spell): FeatureRow["target"] {
  const r = spell.range.trim().toLowerCase();
  if (/(radius|sphere|cube|cone|line|cylinder)/.test(r) || spell.mechanics.area) return /^self/.test(r) ? "none" : "point";
  if (/^self/.test(r)) return "none";
  return spell.mechanics.damage || spell.mechanics.save || spell.mechanics.attack || (spell.mechanics.conditions ?? []).length > 0 ? "foe" : "ally";
}

function implode(ctx: Ctx, s: CombatState, h: Combatant, dest: Pos): void {
  const from = { ...h.pos };
  teleport(ctx, s, h, dest, IMPLOSION);
  const dc = h.spellDc ?? dcOf(h, "cha");
  const caught = s.combatants.filter((c) => c.id !== h.id && alive(c) && c.hp > 0 && distanceFeet(c.pos, from) <= 30).sort((a, b) => distanceFeet(a.pos, from) - distanceFeet(b.pos, from));
  if (caught.length === 0) return;
  // One damage roll for everyone, as for an area spell.
  const dmg = roll("3d10", ctx.rng).total;
  log(s, `Space folds in on the place ${h.name} left: ${dmg} force damage (Warping Implosion).`, "spell");
  for (const c of caught) {
    const ok = rollSave(ctx, s, c, "str", dc, { magic: true, label: `${c.name} STR save vs ${IMPLOSION}` }).success;
    dealDamage(ctx, s, h, c, String(ok ? Math.floor(dmg / 2) : dmg), "force", IMPLOSION, { magical: true });
    if (ok || !alive(c) || c.hp <= 0) continue;
    // Pulled straight toward the space left, ending in the nearest unoccupied space to it.
    const before = { ...c.pos };
    for (let i = 0; i < 6; i++) {
      const d = distanceFeet(c.pos, from);
      if (d === 0) break;
      const next = { x: c.pos.x + Math.sign(from.x - c.pos.x), y: c.pos.y + Math.sign(from.y - c.pos.y) };
      if (!freeCell(s, next, c) || distanceFeet(next, from) >= d) break;
      c.pos = next;
    }
    if (c.pos.x !== before.x || c.pos.y !== before.y) { log(s, `${c.name} is dragged ${distanceFeet(before, c.pos)} ft toward the implosion.`, "move"); applyEnterEffects(ctx, s, c); }
  }
  fx(s, h, IMPLOSION, "other", { damageType: "force" });
}

/** A free spot within 120 ft the sorcerer can see, at least 35 ft from every ally (so the implosion spares them), nearest to it. */
function implosionSpot(s: CombatState, h: Combatant): Pos | undefined {
  let best: Pos | undefined;
  let bestD = Infinity;
  const allies = s.combatants.filter((c) => c.id !== h.id && alive(c) && !hostile(h, c));
  const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
  for (let y = 0; y < s.env.height; y++) for (let x = 0; x < s.env.width; x++) {
    const p = { x, y };
    if (teleportBlock(s, h, p, 120)) continue;
    // Stay out of reach of the foes that were around.
    if (foes.some((e) => distanceFeet(e.pos, p) <= 10)) continue;
    const d = distanceFeet(h.pos, p);
    if (d >= 35 && d < bestD) { bestD = d; best = p; }
  }
  return allies.some((a) => feet(h, a) <= 30) ? undefined : best;
}

export const aberrant: SubclassHooks = {
  pools(data, ch) {
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, IMPLOSION)) p[IMPLOSION] = { max: 1, per: "long" };
    return p;
  },
  build(data, ch, c) {
    // Psychic Defenses (TCE p.67): resistance to psychic damage.
    if (hasSubFeature(data, ch, "Psychic Defenses") && !c.resist.includes("psychic")) c.resist.push("psychic");
  },
  // Psychic Defenses: advantage on saving throws against being charmed or frightened.
  saveAdvantage(_s, h, c, _ability, info) {
    return c.id === h.id && hasF(h, "Psychic Defenses") && info.against.some((a) => a === "charmed" || a === "frightened");
  },

  targets(s, h, id) {
    // Anyone the sorcerer can see; the spell's own range and targeting rules are checked when it is cast.
    if (!id.startsWith("sub-psionic:")) return [];
    return s.combatants.filter((o) => alive(o) && o.hp > 0 && o.id !== h.id && canSee(s, h, o));
  },
  rows(ctx, _s, h, why) {
    const rows: FeatureRow[] = [];
    const t = h.turn;
    if (hasF(h, "Psionic Sorcery")) for (const sp of psionicSpells(ctx, h)) {
      const cost = String(sp.castingTime).toLowerCase().includes("bonus") ? "bonus" : "action";
      if (String(sp.castingTime).toLowerCase().includes("reaction")) continue;
      rows.push({ id: rowId(sp.name), name: `Psionic Sorcery: ${sp.name}`, cost, target: aimKind(sp),
        detail: `cast it for ${sp.level} sorcery point${sp.level > 1 ? "s" : ""}, without verbal or somatic components (${points(h)} left)`,
        blocked: why([cost === "bonus" ? t.bonus : t.action, cost === "bonus" ? "no bonus action left" : "no action left"], [points(h) >= sp.level, `needs ${sp.level} sorcery points`]) });
    }
    if (hasF(h, REVEAL)) {
      const on = (k: string): boolean => tagOf(h, `reveal-${k}`) !== undefined;
      const add = (k: string, name: string, detail: string, extra: [boolean, string][] = []): void => {
        rows.push({ id: `sub-reveal-${k}`, name: `${REVEAL}: ${name}`, cost: "bonus", target: "none", detail: `1 sorcery point, 10 minutes: ${detail}`,
          blocked: why([t.bonus, "no bonus action left"], [!on(k), "already active"], [points(h) >= 1, "needs 1 sorcery point"], ...extra) });
      };
      add("fly", "hovering flight", `fly at your walking speed (${h.speed} ft) and hover`);
      add("swim", "aquatic", `swim at ${h.speed * 2} ft and breathe water`);
      add("slither", "slithering", "squeeze through 1-inch spaces; 5 ft of movement escapes a grapple");
    }
    if (tagOf(h, "reveal-slither") !== undefined && hasCondition(h, "grappled")) rows.push({ id: "sub-slither-free", name: "Slither free of the grapple", cost: "free", target: "none",
      detail: "spend 5 ft of movement to escape the grapple", blocked: why([alive(h) && h.hp > 0, "you are down"]) });
    if (hasF(h, IMPLOSION)) rows.push({ id: "sub-warping-implosion", name: IMPLOSION, cost: "action", target: "point",
      detail: `teleport up to 120 ft; creatures within 30 ft of where you were: STR save or 3d10 force and pulled in (${left(h, IMPLOSION) > 0 ? "1 use left" : "5 sorcery points"})`,
      blocked: why([t.action, "no action left"], [left(h, IMPLOSION) > 0 || points(h) >= 5, "used; 5 sorcery points needed"]) });
    return rows;
  },
  use(ctx, s, h, id, target, aim) {
    if (id.startsWith("sub-psionic:")) {
      const spell = psionicSpells(ctx, h).find((sp) => rowId(sp.name) === id);
      if (!spell || !hasF(h, "Psionic Sorcery")) throw new Error("not one of your psionic spells");
      const point = aim.point ?? (aimKind(spell) === "none" ? h.pos : undefined);
      castWithPoints(ctx, s, h, spell.name, spell.level, { ...(target ? { targetId: target.id } : aim.targetId ? { targetId: aim.targetId } : {}), ...(point ? { point } : {}) }, { silent: true });
      return;
    }
    if (id.startsWith("sub-reveal-")) {
      const k = id.slice("sub-reveal-".length);
      if (!["fly", "swim", "slither"].includes(k)) throw new Error(`unknown feature ${id}`);
      if (!h.turn.bonus) throw new Error("no bonus action left");
      if (tagOf(h, `reveal-${k}`) !== undefined) throw new Error("already active");
      spendPoints(h, 1);
      h.turn.bonus = false;
      // Ten minutes outlasts any fight here.
      setTag(h, `reveal-${k}`, "");
      if (k === "fly") startFlying(h, "revelation", h.speed);
      if (k === "swim") h.swimSpeed = Math.max(h.swimSpeed, h.speed * 2);
      log(s, `${h.name}'s flesh shifts (${REVEAL}: ${k === "fly" ? "hovering flight" : k === "swim" ? "aquatic adaptation" : "slithering form"}).`, "condition");
      fx(s, h, REVEAL, "shape");
      return;
    }
    if (id === "sub-slither-free") {
      if (tagOf(h, "reveal-slither") === undefined || !hasCondition(h, "grappled")) throw new Error("you are not grappled");
      removeCondition(h, "grappled");
      h.effects = h.effects.filter((e) => !e.startsWith("escape-dc:"));
      // 5 feet of movement: from what is left this turn, or from the speed the grapple was holding at 0.
      const budget = h.turn.movement > 0 ? h.turn.movement : effectiveSpeed(h);
      h.turn.movement = Math.max(0, budget - 5);
      log(s, `${h.name} slithers out of the grapple.`, "move");
      return;
    }
    if (id === "sub-warping-implosion") {
      if (!h.turn.action) throw new Error("no action left");
      const b = teleportBlock(s, h, aim.point, 120);
      if (b) throw new Error(b);
      if (left(h, IMPLOSION) > 0) spend(h, IMPLOSION); else { if (points(h) < 5) throw new Error("needs 5 sorcery points"); spendPoints(h, 5); }
      h.turn.action = false;
      implode(ctx, s, h, aim.point as Pos);
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    // Slither out of a grapple first, so the action is not spent breaking free.
    if (usable("sub-slither-free")) tryUse("sub-slither-free");
    // Psionic Sorcery once the spell slots are gone: the strongest single-target damaging psionic spell the points pay for.
    if (h.slots.every((n) => n <= 0)) {
      const offers = psionicSpells(ctx, h).filter((sp) => sp.mechanics.damage && aimKind(sp) === "foe" && points(h) >= sp.level && usable(rowId(sp.name))).sort((a, b) => b.level - a.level);
      for (const sp of offers) {
        const range = Number(/(\d+)\s*f/.exec(sp.range)?.[1] ?? 0);
        const foe = within(s, h, range, (o) => hostile(h, o) && o.hp > 0).sort((a, b) => a.hp - b.hp)[0];
        if (foe && tryUse(rowId(sp.name), { targetId: foe.id })) return true;
      }
    }
    // Warping Implosion when at least two foes crowd the sorcerer and no ally would be caught.
    if (!usable("sub-warping-implosion")) return false;
    const foes = enemiesOf(s, h).filter((e) => e.hp > 0 && feet(h, e) <= 30);
    if (foes.length < 2 || foes.every((e) => feet(h, e) > 10)) return false;
    if (left(h, IMPLOSION) < 1 && points(h) < 5) return false;
    const to = implosionSpot(s, h);
    return to ? tryUse("sub-warping-implosion", { point: to }) : false;
  },
};

