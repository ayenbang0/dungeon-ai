/**
 * School of Divination (PHB p.116-117).
 * - Portent (2nd): after a long rest the wizard rolls two d20s (three with Greater Portent at 14th) and can replace any attack roll
 *   or saving throw of a creature it can see with one of them, chosen before the roll, once per turn; each foretold roll is used once.
 *   The dice live in pools "Portent die N" whose value is the foretold number (0 once used); a pool at its maximum (21) has not been
 *   rolled since the long rest and is rolled when the next fight begins. Portent is used for the wizard (player or companion)
 *   automatically when a die settles a roll the wizard's side cares about; a player can switch the automatic use off.
 * - Expert Divination (6th): casting a divination spell of 2nd level or higher with a slot regains one expended slot of a lower
 *   level, 5th at most.
 * - The Third Eye (10th): an action for darkvision out to 60 feet until the wizard is incapacitated or rests.
 * Divination Savant is outside a fight. The Third Eye's other options (the Ethereal Plane, reading languages, seeing invisible
 * creatures) are not wired: the first two do nothing in a fight and the engine's sight rules have no see-invisibility sense.
 */
import { maxSlots } from "../../character.js";
import { type Combatant, type CombatState, type Ctx, canSee, coverFor, isIncapacitated, log, sightOf } from "../../combat.js";
import { rollD20 } from "../../dice.js";
import { COVER_AC } from "../../environment.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { PresetRoll, SubclassHooks } from "../hooks.js";
import { addTag, dropTags, feet, fx, hasF, hasPool, left, oncePerTurn, tag, usedThisTurn } from "../kit.js";
import { school, subHas } from "./shared.js";

const UNROLLED = 21;
const dieName = (i: number): string => `Portent die ${i}`;
const dieCount = (c: Combatant): number => (hasF(c, "Greater Portent") ? 3 : hasF(c, "Portent") ? 2 : 0);

/** Rolls the foretelling dice not rolled since the last long rest. */
function foretell(ctx: Ctx, s: CombatState, h: Combatant): void {
  const rolled: number[] = [];
  for (let i = 1; i <= dieCount(h); i++) {
    if (!hasPool(h, dieName(i)) || left(h, dieName(i)) !== UNROLLED) continue;
    const r = rollD20(ctx.rng);
    h.uses[`feat:${dieName(i)}`] = r.kept;
    rolled.push(r.kept);
  }
  if (rolled.length > 0) log(s, `${h.name} foretells ${rolled.join(" and ")} (Portent).`, "info", [{ kind: "check", label: "Portent", sides: 20, dice: rolled, kept: rolled, modifier: 0, total: rolled[0] as number, outcome: "info" }]);
}

/** Foretold dice still unused: [pool name, value]. */
const dice = (h: Combatant): [string, number][] => {
  const out: [string, number][] = [];
  for (let i = 1; i <= dieCount(h); i++) { const v = left(h, dieName(i)); if (v >= 1 && v <= 20) out.push([dieName(i), v]); }
  return out;
};

/**
 * The foretold die to use on this roll, if any. The roller's side decides what the wizard wants: its own side to hit and to save,
 * the other side to miss and to fail. A die is used only when it settles the roll that way and the roll was uncertain enough
 * (a 50% chance or worse for attacks, 65% or worse for saves); a die that makes a foe fail keeps the lower dice for later, a die
 * that makes a friend succeed keeps the higher ones.
 */
function pick(s: CombatState, h: Combatant, roller: Combatant, r: PresetRoll): [string, number] | undefined {
  const avail = dice(h);
  if (avail.length === 0) return undefined;
  const friend = roller.side === h.side;
  let works: (d: number) => boolean;
  let threshold: number;
  if (r.kind === "attack") {
    if (r.target.side === roller.side) return undefined;
    const ac = r.target.ac + COVER_AC[coverFor(s, roller.pos, r.target)];
    const hits = (d: number): boolean => d === 20 || (d !== 1 && d + r.mod >= ac);
    works = friend ? hits : (d) => !hits(d);
    threshold = 0.5;
  } else {
    const saves = (d: number): boolean => d !== 1 && d + r.mod >= r.dc;
    works = friend ? saves : (d) => !saves(d);
    threshold = 0.35;
  }
  let bad = 0;
  for (let d = 1; d <= 20; d++) if (!works(d)) bad++;
  if (bad / 20 < threshold) return undefined;
  const ok = avail.filter(([, v]) => works(v)).sort((a, b) => a[1] - b[1]);
  if (ok.length === 0) return undefined;
  return friend ? ok[0] : ok[ok.length - 1];
}

const THIRD_EYE = "third-eye:";

function closeThirdEye(s: CombatState, h: Combatant, why: string): void {
  const was = tag(h, THIRD_EYE);
  if (was === undefined) return;
  h.senses.darkvision = Number(was);
  dropTags(h, (t) => t.startsWith(THIRD_EYE));
  log(s, `${h.name}'s Third Eye closes (${why}).`, "condition");
}

export const divination: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const n = subHas(data, ch, "Greater Portent") ? 3 : subHas(data, ch, "Portent") ? 2 : 0;
    const p: Record<string, Pool> = {};
    for (let i = 1; i <= n; i++) p[dieName(i)] = { max: UNROLLED, per: "long" };
    return p;
  },

  build(data, ch, c) {
    // Expert Divination needs to know which slots are expended.
    if (subHas(data, ch, "Expert Divination")) c.effects.push(`max-slots:${maxSlots(data, ch).join(",")}`);
  },

  // The dice of a long rest taken since the last fight are rolled as the next fight begins (the initiative hook runs then).
  initiative(ctx, s, h) { foretell(ctx, s, h); return 0; },

  presetD20(ctx, s, h, roller, r) {
    if (!hasF(h, "Portent") || h.flags.includes("portent-off") || h.dead || usedThisTurn(s, h, "portent")) return undefined;
    foretell(ctx, s, h);
    if (roller.id !== h.id && !canSee(s, h, roller)) return undefined;
    const p = pick(s, h, roller, r);
    if (!p) return undefined;
    oncePerTurn(s, h, "portent");
    h.uses[`feat:${p[0]}`] = 0;
    log(s, `${h.name} invokes Portent: ${roller.name}'s ${r.kind === "attack" ? "attack roll" : `${r.ability.toUpperCase()} save`} is a foretold ${p[1]}.`, "info");
    fx(s, h, "Portent", "buff", { target: roller, outcome: "buffed" });
    return p[1];
  },

  afterCast(_ctx, s, h, caster, spell, info) {
    // Expert Divination (PHB p.117): a divination spell of 2nd level or higher cast with a slot regains one expended slot of a lower
    // level, no higher than 5th. The highest such slot is regained.
    if (caster.id !== h.id || !hasF(h, "Expert Divination") || school(spell) !== "divination" || info.slotUsed === null || info.slotUsed < 2) return;
    const max = (tag(h, "max-slots:") ?? "").split(",").map(Number);
    for (let l = Math.min(info.slotUsed - 1, 5); l >= 1; l--) {
      if ((h.slots[l - 1] ?? 0) < (max[l - 1] ?? 0)) {
        h.slots[l - 1] = (h.slots[l - 1] ?? 0) + 1;
        log(s, `${h.name} regains a level ${l} spell slot (Expert Divination).`, "spell");
        return;
      }
    }
  },

  // The Third Eye ends when the wizard is incapacitated (PHB p.117).
  anyTurnStart(_ctx, s, h) { if (tag(h, THIRD_EYE) !== undefined && isIncapacitated(h)) closeThirdEye(s, h, "incapacitated"); },
  anyTurnEnd(_ctx, s, h) { if (tag(h, THIRD_EYE) !== undefined && isIncapacitated(h)) closeThirdEye(s, h, "incapacitated"); },

  rows(_ctx, _s, h, why): FeatureRow[] {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Portent")) {
      const vals = dice(h).map(([, v]) => v);
      const unrolled = Array.from({ length: dieCount(h) }, (_, i) => left(h, dieName(i + 1))).some((v) => v === UNROLLED);
      rows.push({ id: "sub-portent", name: "Portent", cost: "free", target: "none", toggle: true, on: !h.flags.includes("portent-off"),
        detail: `replace a seen creature's attack roll or save with a foretold d20, once per turn (${unrolled ? "not yet foretold" : vals.length > 0 ? `foretold: ${vals.join(", ")}` : "all used"})`, blocked: why() });
    }
    if (hasF(h, "The Third Eye")) rows.push({ id: "sub-third-eye", name: "The Third Eye", cost: "action", target: "none", detail: "darkvision out to 60 ft until incapacitated or a rest",
      blocked: why([h.turn.action, "no action left"], [tag(h, THIRD_EYE) === undefined, "already open"], [h.senses.darkvision < 60, "you already see 60 ft in the dark"]) });
    return rows;
  },

  use(_ctx, s, h, id) {
    if (id === "sub-portent") {
      if (h.flags.includes("portent-off")) h.flags = h.flags.filter((f) => f !== "portent-off"); else h.flags.push("portent-off");
      log(s, `Portent ${h.flags.includes("portent-off") ? "off" : "on"}.`, "system");
      return;
    }
    if (id !== "sub-third-eye") throw new Error(`unknown feature ${id}`);
    if (!h.turn.action) throw new Error("no action left");
    if (tag(h, THIRD_EYE) !== undefined) throw new Error("The Third Eye is already open");
    h.turn.action = false;
    addTag(h, `${THIRD_EYE}${h.senses.darkvision}`);
    h.senses.darkvision = Math.max(h.senses.darkvision, 60);
    log(s, `${h.name} opens the Third Eye: darkvision out to 60 feet.`, "info");
    fx(s, h, "The Third Eye", "buff", { target: h, outcome: "buffed" });
  },

  // A companion opens the Third Eye when darkness hides a foe within 60 feet from it.
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-third-eye")) return false;
    const hidden = s.combatants.some((e) => e.side !== h.side && !e.dead && e.hp > 0 && feet(h, e) <= 60 && sightOf(s, h, e).reason === "darkness");
    return hidden && tryUse("sub-third-eye");
  },
};
