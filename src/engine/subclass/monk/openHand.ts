/**
 * Way of the Open Hand (PHB p.79-80): Open Hand Technique, Wholeness of Body, Quivering Palm. Tranquility is left undone: sanctuary
 * makes an attacker choose a new target or lose the attack before it is made, which no hook can do (see the report).
 */
import { type Combatant, type CombatState, type Ctx, addCondition, alive, evaluateOutcome, healCombatant, killCombatant, log, pushAway } from "../../combat.js";
import { dealDamage, featureSave, fx, hasF, hostile, lvl, spend } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import type { Pool } from "../../featureRules.js";
import { hasSubFeature } from "../index.js";
import {
  actionOk, companionReady, eotTargets, expireAtTurnEnd, ki, kiDc, need, optedIn, payAction, switchRow, toggleFlag, untilNextTurnEnd,
} from "./common.js";

type Technique = "prone" | "push" | "no-reactions" | "off";
const MODES: Technique[] = ["prone", "push", "no-reactions", "off"];
const modeOf = (c: Combatant): Technique => (MODES.find((m) => c.flags.includes(`oh-mode:${m}`)) ?? "prone");
const MODE_TEXT: Record<Technique, string> = { prone: "knock prone (Dex save)", push: "push 15 ft (Str save)", "no-reactions": "no reactions until your next turn ends", off: "off" };

/** The creature `h` set Quivering Palm vibrations in, if it is still on the battlefield. */
const vibrating = (s: CombatState, h: Combatant): Combatant | undefined => s.combatants.find((o) => alive(o) && o.effects.includes(`quivering@${h.id}`));

/** Open Hand Technique (PHB p.79): one effect on a creature hit by a Flurry of Blows attack. Companions knock prone, or deny reactions to a creature already prone. */
function openHandTechnique(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  let m = modeOf(h);
  if (h.kind === "companion") m = t.conditions.some((x) => x.name === "prone") ? "no-reactions" : "prone";
  if (m === "off") return;
  const dc = kiDc(h);
  if (m === "prone") {
    log(s, `${h.name} uses Open Hand Technique to topple ${t.name}.`, "info");
    if (!featureSave(ctx, s, t, "dex", dc, "Open Hand Technique", ["prone"]) && addCondition(t, { name: "prone", sourceId: h.id })) log(s, `${t.name} is knocked prone.`, "condition");
  } else if (m === "push") {
    log(s, `${h.name} uses Open Hand Technique to drive ${t.name} back.`, "info");
    if (!featureSave(ctx, s, t, "str", dc, "Open Hand Technique")) { const f = pushAway(s, h.pos, t, 15); log(s, `${t.name} is pushed ${f} ft.`, "move"); }
  } else {
    t.turn.reaction = false;
    untilNextTurnEnd(s, h, "noreact", t);
    log(s, `${t.name} can't take reactions until the end of ${h.name}'s next turn (Open Hand Technique).`, "condition");
  }
  fx(s, h, "Open Hand Technique", "strike", { target: t, outcome: "hit" });
}

export const openHand: SubclassHooks = {
  // Wholeness of Body (PHB p.79): once per long rest.
  pools: (data, ch): Record<string, Pool> => (hasSubFeature(data, ch, "Wholeness of Body") ? { "Wholeness of Body": { max: 1, per: "long" } } : {}),

  rows: (_ctx, _s, h, why) => {
    const rows = [];
    if (hasF(h, "Open Hand Technique")) {
      const m = modeOf(h);
      rows.push(switchRow("sub-open-hand", `Open Hand Technique: ${m}`, m !== "off", `Flurry of Blows hits: ${MODE_TEXT[m]}; use to switch (${MODES.join(" / ")})`, why));
    }
    if (hasF(h, "Wholeness of Body")) rows.push({ id: "sub-wholeness", name: "Wholeness of Body", cost: "action" as const, target: "none" as const, detail: `regain ${3 * lvl(h)} HP (${h.uses["feat:Wholeness of Body"] ?? 0} left)`, blocked: why(actionOk(h), [(h.uses["feat:Wholeness of Body"] ?? 0) > 0, "used; returns on a long rest"], [h.hp < h.maxHp, "already at full HP"]) });
    if (hasF(h, "Quivering Palm")) {
      rows.push(switchRow("sub-quivering-palm", "Quivering Palm", optedIn(h, "quivering"), "on your next unarmed strike hit, spend 3 ki to set deadly vibrations", why, [ki(h) >= 3 || optedIn(h, "quivering"), "needs 3 ki"]));
      rows.push({ id: "sub-quivering-end", name: "Quivering Palm: end the vibrations", cost: "action" as const, target: "foe" as const, detail: "Con save or drop to 0 HP; 10d10 necrotic on a success", blocked: why(actionOk(h), [vibrating(_s, h) !== undefined, "no creature carries your vibrations"]) });
    }
    return rows;
  },

  targets: (s, h, id) => (id === "sub-quivering-end" ? [vibrating(s, h)].filter((c): c is Combatant => c !== undefined) : []),

  use: (ctx, s, h, id, target) => {
    switch (id) {
      case "sub-open-hand": {
        const next = MODES[(MODES.indexOf(modeOf(h)) + 1) % MODES.length] as Technique;
        h.flags = h.flags.filter((f) => !f.startsWith("oh-mode:"));
        if (next !== "prone") h.flags.push(`oh-mode:${next}`);
        log(s, `Open Hand Technique: ${MODE_TEXT[next]}.`, "system");
        return;
      }
      case "sub-wholeness": {
        payAction(h);
        spend(h, "Wholeness of Body");
        log(s, `${h.name} draws on Wholeness of Body.`, "heal");
        healCombatant(s, h, 3 * lvl(h));
        fx(s, h, "Wholeness of Body", "heal", { target: h, outcome: "healed" });
        return;
      }
      case "sub-quivering-palm": { const on = toggleFlag(h, "on:quivering"); log(s, `Quivering Palm ${on ? "readied for your next unarmed hit" : "off"}.`, "system"); return; }
      case "sub-quivering-end": {
        const t = target as Combatant;
        need(t.effects.includes(`quivering@${h.id}`), `${t.name} carries no vibrations of yours`);
        payAction(h);
        t.effects = t.effects.filter((e) => e !== `quivering@${h.id}`);
        log(s, `${h.name} ends the Quivering Palm vibrations in ${t.name}.`, "info");
        // Quivering Palm (PHB p.80): a failed Constitution save reduces the creature to 0 hit points; a success takes 10d10 necrotic.
        // Only monsters carry the vibrations (set in onHit), and a monster at 0 hit points dies.
        if (!featureSave(ctx, s, t, "con", kiDc(h), "Quivering Palm")) {
          killCombatant(s, t, "is reduced to 0 hit points by the vibrations (Quivering Palm)");
          fx(s, h, "Quivering Palm", "strike", { target: t, outcome: "killed" });
          evaluateOutcome(s);
        } else dealDamage(ctx, s, h, t, "10d10", "necrotic", "Quivering Palm");
        return;
      }
      default: throw new Error(`unknown feature ${id}`);
    }
  },

  onHit: (ctx, s, h, attacker, target, opt) => {
    if (attacker.id !== h.id || opt.name !== "Unarmed Strike" || !alive(target) || target.hp <= 0) return 0;
    if (hasF(h, "Open Hand Technique") && h.flags.includes("flurry")) openHandTechnique(ctx, s, h, target);
    if (hasF(h, "Quivering Palm") && ki(h) >= 3 && hostile(h, target) && target.kind === "monster" && alive(target)) {
      const want = h.kind === "pc" ? optedIn(h, "quivering") : h.kind === "companion" && target.hp >= 30 && vibrating(s, h) === undefined;
      if (want) {
        spend(h, "Ki", 3);
        for (const o of s.combatants) o.effects = o.effects.filter((e) => e !== `quivering@${h.id}`);
        target.effects.push(`quivering@${h.id}`);
        h.flags = h.flags.filter((f) => f !== "on:quivering");
        log(s, `${h.name} sets imperceptible vibrations in ${target.name} (Quivering Palm, 3 ki).`, "info");
        fx(s, h, "Quivering Palm", "strike", { target, outcome: "hit" });
      }
    }
    return 0;
  },

  // A creature denied its reactions stays so for its own turns until the effect ends.
  anyTurnStart: (_ctx, _s, h, actor) => { if (eotTargets(h, "noreact").includes(actor.id)) actor.turn.reaction = false; },
  turnEnd: (_ctx, s, h) => expireAtTurnEnd(s, h, (kind, t) => { if (kind === "noreact" && t && !t.dead) log(s, `${t.name} can take reactions again.`, "condition"); }),
  anyTurnEnd: (_ctx, s, h) => { if (h.dead) expireAtTurnEnd(s, h, () => undefined, true); },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    const v = vibrating(s, h);
    if (v && usable("sub-quivering-end") && tryUse("sub-quivering-end", { targetId: v.id })) return true;
    if (h.hp <= h.maxHp * 0.4 && usable("sub-wholeness") && tryUse("sub-wholeness")) return true;
    return false;
  },
};
