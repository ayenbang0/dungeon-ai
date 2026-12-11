/**
 * Way of the Sun Soul (XGtE p.35; the game keeps this entry over SCAG's): Radiant Sun Bolt, Searing Arc Strike, Searing Sunburst,
 * Sun Shield.
 */
import { type AttackOption, type Combatant, type CombatState, alive, attackBlockedReason, attacksPerAction, distance, enemiesOf, log, resolveAttack } from "../../combat.js";
import { proficiency } from "../../character.js";
import { combatEffects } from "../../featureRules.js";
import { type Pos, hasLineOfSight, inBounds } from "../../environment.js";
import { resolveTargeting } from "../../spellcast.js";
import { abilityMod } from "../../tables.js";
import { dealDamage, fx, hasF, hostile, isTurnOf, lvl, mod, reacts, spend } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import {
  actionOk, bonusOk, castWithKi, companionReady, ki, kiOk, kiSaveDamage, maDie, need, optedOut, payAction, payBonus, switchRow, toggleFlag,
} from "./common.js";

const BOLT = "Radiant Sun Bolt";
const BOLTS = "Radiant Sun Bolt (Extra Attack)";
const isBolt = (o: AttackOption): boolean => o.name === BOLT;

/** Highest ki a Searing Arc Strike may take: half the monk level (XGtE p.35), 2 at least. */
const arcMax = (h: Combatant): number => Math.floor(lvl(h) / 2);
/** Searing Sunburst (XGtE p.35): a 20-foot-radius sphere at a point within 150 ft. Opaque total cover (no line from the centre) spares a creature. */
const sunburstCaught = (s: CombatState, p: Pos): Combatant[] => s.combatants.filter((o) => alive(o) && o.hp > 0 && distance(p, o.pos) <= 20 && hasLineOfSight(s.env, p, o.pos));

const shieldOn = (h: Combatant): boolean => h.effects.some((e) => e.startsWith("sun-shield-orig:")) && h.light?.lit === true;
function setShield(h: Combatant, on: boolean): void {
  const orig = h.effects.find((e) => e.startsWith("sun-shield-orig:"));
  if (on && !orig) {
    h.effects.push(`sun-shield-orig:${h.light ? `${h.light.kind}:${h.light.lit ? 1 : 0}` : "none"}`);
    // Sun Shield (XGtE p.35): bright light in a 30-foot radius and dim light for an additional 30 feet, like a lantern's.
    h.light = { kind: "lantern", lit: true };
  } else if (!on && orig) {
    h.effects = h.effects.filter((e) => e !== orig);
    const v = orig.slice("sun-shield-orig:".length);
    if (v === "none") delete h.light;
    else { const [kind, lit] = v.split(":") as [NonNullable<Combatant["light"]>["kind"], string]; h.light = { kind, lit: lit === "1" }; }
  }
}

/** The foe-count of a point for an area (friends caught count against it): companions use areas only when no friend is caught. */
function bestPoint(s: CombatState, h: Combatant, candidates: Pos[], caught: (p: Pos) => Combatant[] | null): Pos | undefined {
  let best: Pos | undefined;
  let n = 1;
  for (const p of candidates) {
    const c = caught(p);
    if (!c || c.some((o) => !hostile(h, o))) continue;
    if (c.length > n) { n = c.length; best = p; }
  }
  return best;
}

export const sun: SubclassHooks = {
  // Radiant Sun Bolt (XGtE p.35): a ranged spell attack, 30 ft, proficient, Dexterity to hit and damage, radiant on the Martial Arts
  // die; with Extra Attack every attack of the Attack action may be one.
  attackOptions: (data, ch, out) => {
    if (!hasSubFeature(data, ch, "Radiant Sun Bolt")) return;
    const die = combatEffects(data, ch).find((t) => t.startsWith("martial-arts:"))?.split(":")[1] ?? "d4";
    const dex = abilityMod(ch.abilities.dex);
    const prof = proficiency(ch);
    const bolt: AttackOption = {
      name: BOLT, kind: "attack", melee: false, ranged: true, reach: 0, rangeNormal: 30, rangeLong: 30, toHit: dex + prof,
      damage: [{ dice: `1${die}${dex === 0 ? "" : dex > 0 ? `+${dex}` : `${dex}`}`, type: "radiant" }], magical: true, ability: "dex",
    };
    out.push(bolt);
    const n = ch.features.some((f) => /^extra attack/i.test(f)) ? 2 : 1;
    if (n > 1) out.push({ name: BOLTS, kind: "multiattack", melee: false, ranged: true, reach: 0, rangeNormal: 30, rangeLong: 30, toHit: 0, damage: [], magical: true, plan: [{ option: BOLT, count: n }] });
  },

  build: (data, ch, c) => {
    // The default Multiattack takes the first attack that is not an unarmed strike: with no weapon in hand that would be the sun bolt,
    // leaving no way to make two unarmed strikes. Point it back at the unarmed strike (the bolts have their own Extra Attack option).
    const m = c.attacks.find((a) => a.name === "Multiattack");
    if (m?.plan?.[0]?.option === BOLT) m.plan = [{ option: "Unarmed Strike", count: attacksPerAction(ch) }];
    if (hasSubFeature(data, ch, "Sun Shield")) setShield(c, true);
  },

  // A bolt as part of the Attack action opens the 1-ki bonus volley.
  toHit: (_ctx, s, h, attacker, _t, opt) => {
    if (attacker.id === h.id && isBolt(opt) && isTurnOf(s, h) && !h.flags.includes("sun-volley") && !h.flags.includes("turn:sun-bolt") && !h.turn.action) h.flags.push("turn:sun-bolt");
    return 0;
  },

  rows: (_ctx, s, h, why) => {
    const rows = [];
    if (hasF(h, "Radiant Sun Bolt")) rows.push({ id: "sub-sun-volley", name: "Radiant Sun Bolt: volley", cost: "bonus" as const, target: "foe" as const, detail: "1 ki: two more sun bolts", blocked: why(bonusOk(h), [h.flags.includes("turn:sun-bolt"), "use a sun bolt in the Attack action first"], kiOk(h, 1)) });
    if (hasF(h, "Searing Arc Strike")) for (let k = 2; k <= Math.max(2, arcMax(h)); k++) rows.push({ id: `sub-searing-arc-${k}`, name: `Searing Arc Strike (${k} ki)`, cost: "bonus" as const, target: "point" as const, detail: `cast burning hands at level ${k - 1}`, blocked: why(bonusOk(h), [h.flags.includes("turn:attacked"), "take the Attack action first"], kiOk(h, k), [k <= arcMax(h), `at most ${arcMax(h)} ki`]) });
    if (hasF(h, "Searing Sunburst")) for (let k = 0; k <= 3; k++) rows.push({ id: `sub-sunburst-${k}`, name: `Searing Sunburst${k ? ` (+${k} ki)` : ""}`, cost: "action" as const, target: "point" as const, detail: `20-ft radius within 150 ft: Con save or ${2 + 2 * k}d6 radiant`, blocked: why(actionOk(h), kiOk(h, k)) });
    if (hasF(h, "Sun Shield")) {
      rows.push({ id: "sub-sun-shield", name: `Sun Shield: ${shieldOn(h) ? "extinguish" : "restore"} the light`, cost: "bonus" as const, target: "none" as const, toggle: true, on: shieldOn(h), detail: "bright light 30 ft, dim 30 ft more", blocked: why(bonusOk(h)) });
      rows.push(switchRow("sub-sun-burn", "Sun Shield: burn attackers", !optedOut(h, "sun-burn"), `reaction when hit in melee while shining: ${5 + mod(h, "wis")} radiant`, why));
    }
    return rows;
  },

  targets: (s, h, id) => (id === "sub-sun-volley" ? enemiesOf(s, h).filter((e) => alive(e) && attackBlockedReason(s, h, e, h.attacks.find(isBolt) as AttackOption) === null) : []),

  use: (ctx, s, h, id, target, aim) => {
    if (id === "sub-sun-volley") {
      const bolt = h.attacks.find(isBolt) as AttackOption;
      spend(h, "Ki", 1);
      payBonus(h);
      log(s, `${h.name} hurls two more sun bolts (1 ki).`, "info");
      h.flags.push("sun-volley");
      try {
        for (let i = 0; i < 2; i++) {
          const t = target && alive(target) && attackBlockedReason(s, h, target, bolt) === null ? target : enemiesOf(s, h).find((e) => alive(e) && attackBlockedReason(s, h, e, bolt) === null);
          if (!t || s.over) break;
          resolveAttack(ctx, s, h, t, bolt);
        }
      } finally { h.flags = h.flags.filter((f) => f !== "sun-volley"); }
      return;
    }
    let m = /^sub-searing-arc-(\d+)$/.exec(id);
    if (m) {
      const k = Number(m[1]);
      need(aim.point !== undefined, "choose a point");
      need(k <= arcMax(h), `at most ${arcMax(h)} ki`);
      // Searing Arc Strike (XGtE p.35): burning hands as a bonus action after the Attack action, 2 ki for 1st level and 1 more per level.
      castWithKi(ctx, s, h, "Burning Hands", k - 1, k, "Searing Arc Strike", { point: aim.point as Pos }, { bonus: true });
      return;
    }
    m = /^sub-sunburst-(\d)$/.exec(id);
    if (m) {
      const k = Number(m[1]);
      need(aim.point !== undefined, "choose a point");
      const p = aim.point as Pos;
      need(inBounds(s.env, p) && distance(h.pos, p) <= 150, "the point must be within 150 ft");
      need(hasLineOfSight(s.env, h.pos, p), "no clear line to that point");
      payAction(h);
      if (k) spend(h, "Ki", k);
      log(s, `${h.name} hurls an orb of searing light (Searing Sunburst${k ? `, ${k} ki` : ""}).`, "info");
      fx(s, h, "Searing Sunburst", "breath", { damageType: "radiant" });
      // Searing Sunburst (XGtE p.35): Constitution save or 2d6 radiant (+2d6 per ki, at most 3); no damage on a success.
      const dice = `${2 + 2 * k}d6`;
      for (const t of sunburstCaught(s, p)) kiSaveDamage(ctx, s, h, t, dice, "radiant", "Searing Sunburst", "con", false);
      return;
    }
    if (id === "sub-sun-shield") { payBonus(h); const on = !shieldOn(h); if (!on) setShield(h, false); else setShield(h, true); log(s, `${h.name} ${on ? "blazes with light" : "dims their light"} (Sun Shield).`, "info"); return; }
    if (id === "sub-sun-burn") { const off = toggleFlag(h, "off:sun-burn"); log(s, `Sun Shield burns ${off ? "off" : "on"}.`, "system"); return; }
    throw new Error(`unknown feature ${id}`);
  },

  castKind: (_s, h, _spell, kind) => (h.flags.includes("ki-bonus-cast") ? "bonus" : kind),

  // Sun Shield (XGtE p.35): a creature hits the monk with a melee attack while the light shines: reaction, 5 + Wisdom modifier radiant.
  whenHit: (ctx, s, h, attacker, target, opt) => {
    if (target.id !== h.id || !hasF(h, "Sun Shield") || !shieldOn(h) || !hostile(h, attacker) || !alive(attacker) || attacker.hp <= 0) return;
    if (!opt.melee || distance(attacker.pos, h.pos) > Math.max(5, opt.reach) || !reacts(h) || optedOut(h, "sun-burn")) return;
    h.turn.reaction = false;
    dealDamage(ctx, s, h, attacker, String(5 + mod(h, "wis")), "radiant", "Sun Shield", { magical: true });
  },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    // Searing Sunburst on a cluster of two or more foes with no friend inside.
    const k = Math.min(3, Math.max(0, ki(h) - 2));
    const id = `sub-sunburst-${k}`;
    if (usable(id)) {
      const pts = enemiesOf(s, h).filter((e) => alive(e) && distance(h.pos, e.pos) <= 150).map((e) => e.pos);
      const p = bestPoint(s, h, pts, (q) => (hasLineOfSight(s.env, h.pos, q) ? sunburstCaught(s, q) : null));
      if (p && tryUse(id, { point: p })) return true;
    }
    return false;
  },
  aiAfter: (ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return;
    if (usable("sub-sun-volley") && ki(h) >= 2) {
      const t = enemiesOf(s, h).find((e) => alive(e) && attackBlockedReason(s, h, e, h.attacks.find(isBolt) as AttackOption) === null);
      if (t && tryUse("sub-sun-volley", { targetId: t.id })) return;
    }
    // Searing Arc Strike when the cone catches two or more foes and no friend.
    if (usable("sub-searing-arc-2") && ki(h) >= 3) {
      const spell = ctx.data.spells.require("Burning Hands");
      const pts = enemiesOf(s, h).filter((e) => alive(e) && distance(h.pos, e.pos) <= 15).map((e) => e.pos);
      const p = bestPoint(s, h, pts, (q) => { try { return resolveTargeting(s, h, spell, { point: q }).targets.filter((o) => o.id !== h.id); } catch { return null; } });
      if (p) tryUse("sub-searing-arc-2", { point: p });
    }
  },
};
