/** Way of the Long Death (SCAG p.130-131): Touch of Death, Hour of Reaping, Mastery of Death, Touch of the Long Death. */
import { type Combatant, addCondition, alive, canSee, conscious, distance, log } from "../../combat.js";
import { fx, hasF, hostile, lvl, mod, spend, featureSave } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import {
  actionOk, companionReady, endCondition, eotTargets, expireAtTurnEnd, foesWithin, ki, kiDc, kiOk, kiSaveDamage, need, payAction, untilNextTurnEnd,
} from "./common.js";

const LONG_TOUCH = (n: number): string => `sub-long-touch-${n}`;

/** Creatures within 30 feet of `h` that can see it (Hour of Reaping), friend or foe: the feature does not choose. */
const reapingTargets = (s: Parameters<NonNullable<SubclassHooks["use"]>>[1], h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.id !== h.id && alive(o) && conscious(o) && distance(h.pos, o.pos) <= 30 && canSee(s, o, h));

export const longDeath: SubclassHooks = {
  // Touch of Death (SCAG p.130): reducing a creature within 5 feet to 0 hit points grants Wisdom modifier + monk level temporary hit
  // points (minimum 1). Temporary hit points don't stack: the higher number is kept.
  onDrop: (_ctx, s, h, victim, by) => {
    if (!hasF(h, "Touch of Death") || by?.id !== h.id || victim.id === h.id || !alive(h) || h.hp <= 0 || distance(h.pos, victim.pos) > 5) return;
    const gain = Math.max(1, mod(h, "wis") + lvl(h));
    if (gain <= h.temp) return;
    h.temp = gain;
    log(s, `${h.name} draws on ${victim.name}'s passing: ${gain} temporary HP (Touch of Death).`, "heal");
    fx(s, h, "Touch of Death", "buff", { target: h, outcome: "buffed" });
  },

  // Mastery of Death (SCAG p.131): when reduced to 0 hit points, spend 1 ki (no action) to have 1 hit point instead.
  shrugOff: (_ctx, s, h) => {
    if (!hasF(h, "Mastery of Death") || ki(h) < 1) return false;
    spend(h, "Ki", 1);
    h.hp = 1;
    log(s, `${h.name} refuses to fall and stays up with 1 HP (Mastery of Death, 1 ki).`, "heal");
    fx(s, h, "Mastery of Death", "defend", { target: h, outcome: "buffed" });
    return true;
  },

  rows: (_ctx, s, h, why) => {
    const rows = [];
    if (hasF(h, "Hour of Reaping")) rows.push({ id: "sub-reaping", name: "Hour of Reaping", cost: "action" as const, target: "none" as const, detail: "each creature within 30 ft that can see you: Wis save or frightened of you until the end of your next turn", blocked: why(actionOk(h)) });
    if (hasF(h, "Touch of the Long Death")) {
      const adjacent = foesWithin(s, h, 5).length > 0;
      for (const n of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]) rows.push({ id: LONG_TOUCH(n), name: `Touch of the Long Death (${n} ki)`, cost: "action" as const, target: "foe" as const, detail: `Con save or ${2 * n}d10 necrotic, half on a success`, blocked: why(actionOk(h), kiOk(h, n), [adjacent, "no creature within 5 ft"]) });
    }
    return rows;
  },

  targets: (s, h, id) => (id.startsWith("sub-long-touch-") ? foesWithin(s, h, 5) : []),

  use: (ctx, s, h, id, target) => {
    if (id === "sub-reaping") {
      payAction(h);
      log(s, `${h.name} reveals the hour of reaping (Hour of Reaping).`, "info");
      fx(s, h, "Hour of Reaping", "aura");
      // Hour of Reaping (SCAG p.130): Wisdom save against the ki save DC, or frightened of you until the end of your next turn.
      for (const t of reapingTargets(s, h)) {
        if (featureSave(ctx, s, t, "wis", kiDc(h), "Hour of Reaping", ["frightened"])) continue;
        if (!addCondition(t, { name: "frightened", sourceId: h.id })) continue;
        untilNextTurnEnd(s, h, "reaping", t);
        log(s, `${t.name} is frightened of ${h.name}.`, "condition");
      }
      return;
    }
    const m = /^sub-long-touch-(\d+)$/.exec(id);
    if (m) {
      const n = Number(m[1]);
      const t = target as Combatant;
      need(ki(h) >= n, `needs ${n} ki`);
      payAction(h);
      spend(h, "Ki", n);
      log(s, `${h.name} touches ${t.name} with the long death (${n} ki).`, "info");
      // Touch of the Long Death (SCAG p.131): Con save against the ki DC, 2d10 necrotic per ki point spent, half on a success.
      const r = kiSaveDamage(ctx, s, h, t, `${2 * n}d10`, "necrotic", "Touch of the Long Death", "con", true);
      fx(s, h, "Touch of the Long Death", "strike", { target: t, outcome: r.saved ? "saved" : "failed-save" });
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  turnEnd: (_ctx, s, h) => expireAtTurnEnd(s, h, (kind, t) => { if (kind === "reaping") endCondition(s, t, "frightened", h.id, "Hour of Reaping ends"); }),
  anyTurnEnd: (_ctx, s, h) => { if (h.dead) expireAtTurnEnd(s, h, (kind, t) => { if (kind === "reaping") endCondition(s, t, "frightened", h.id, "Hour of Reaping ends"); }, true); },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    // Hour of Reaping when it would catch at least two foes and no ally (it frightens friends too).
    if (usable("sub-reaping") && !eotTargets(h, "reaping").length) {
      const caught = reapingTargets(s, h);
      const foes = caught.filter((o) => hostile(h, o) && !o.conditions.some((x) => x.name === "frightened"));
      if (foes.length >= 2 && caught.every((o) => hostile(h, o)) && tryUse("sub-reaping")) return true;
    }
    // Touch of the Long Death against a sturdy adjacent foe, keeping 2 ki for Flurry of Blows.
    const spare = ki(h) - 2;
    const t = foesWithin(s, h, 5).sort((a, b) => b.hp - a.hp)[0];
    if (t && spare >= 3 && t.hp >= 30) {
      const n = Math.min(10, spare, Math.ceil(t.hp / 11));
      if (usable(LONG_TOUCH(n)) && tryUse(LONG_TOUCH(n), { targetId: t.id })) return true;
    }
    return false;
  },
};
