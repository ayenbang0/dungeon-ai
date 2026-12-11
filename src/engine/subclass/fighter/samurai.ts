/**
 * Samurai (XGtE p.31-32). Bonus Proficiency is not a fight matter.
 *
 * - Fighting Spirit (3rd): bonus action; advantage on weapon attack rolls until the end of the current turn and 5 temporary hit
 *   points (10 at 10th level, 15 at 15th). Three times per long rest.
 * - Elegant Courtier (7th): proficiency in Wisdom saving throws (Intelligence or Charisma if already proficient in Wisdom). The
 *   Persuasion part is not a fight matter.
 * - Tireless Spirit (10th): rolling initiative with no Fighting Spirit uses left gives one back.
 * - Rapid Strike (15th): when the samurai takes the Attack action on its turn and has advantage on an attack roll against one of
 *   the targets, it can forgo the advantage on that roll to make an additional weapon attack against that target as part of the
 *   same action; no more than once per turn. Used here whenever it applies (an extra attack is worth more than advantage) unless
 *   a player switches it off.
 * - Strength before Death (18th) is left undone: it needs an extra turn inserted in the middle of another creature's turn, which
 *   the turn loop cannot do.
 */
import { type AttackOption, type Combatant, type CombatState, type Ctx, alive, distance, enemiesOf, log, resolveAttack } from "../../combat.js";
import { hasFeature } from "../../featureRules.js";
import { abilityMod } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, isTurnOf, left, lvl, oncePerTurn, spend, usedThisTurn } from "../kit.js";

const POOL = "Fighting Spirit";
const ON = "fighting-spirit";
const tempFor = (level: number): number => (level >= 15 ? 15 : level >= 10 ? 10 : 5);

/** The weapon the samurai would make Rapid Strike's extra attack with: the option it just used, if it is in range. */
function rapidOption(h: Combatant, used: AttackOption, t: Combatant): AttackOption | undefined {
  const ok = (o: AttackOption): boolean => o.kind === "attack" && Boolean(o.weapon) && !o.offHand && ((o.melee && distance(h.pos, t.pos) <= o.reach) || (o.ranged && distance(h.pos, t.pos) <= o.rangeLong));
  return ok(used) ? used : h.attacks.find(ok);
}

function rapidFollowUp(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): void {
  const f = `rapid:${target.id}`;
  if (attacker.id !== h.id || !h.flags.includes(f)) return;
  h.flags = h.flags.filter((x) => x !== f);
  if (!alive(target) || target.hp <= 0 || s.over) return;
  const o = rapidOption(h, opt, target);
  if (!o) return;
  log(s, `${h.name} strikes again (Rapid Strike).`, "info");
  fx(s, h, "Rapid Strike", "strike", { target });
  resolveAttack(ctx, s, h, target, o);
}

export const samurai: SubclassHooks = {
  pools(data, ch) {
    void data;
    const p: Record<string, { max: number; per: "long" }> = {};
    if (hasFeature(ch, "Fighting Spirit")) p[POOL] = { max: 3, per: "long" };
    return p;
  },
  // Elegant Courtier: Wisdom saves, or Intelligence/Charisma (the better one) when already proficient in Wisdom.
  build(data, ch, c) {
    void data;
    if (!hasFeature(ch, "Elegant Courtier")) return;
    const prof = (ab: "wis" | "int" | "cha"): boolean => c.saves[ab] - abilityMod(ch.abilities[ab]) >= c.proficiency;
    if (!prof("wis")) { c.saves.wis += c.proficiency; return; }
    const pick = (["int", "cha"] as const).filter((a) => !prof(a)).sort((a, b) => ch.abilities[b] - ch.abilities[a])[0];
    if (pick) c.saves[pick] += c.proficiency;
  },
  initiative(ctx, s, h) {
    void ctx;
    if (hasF(h, "Tireless Spirit") && left(h, POOL) === 0 && h.uses[`feat:${POOL}`] !== undefined) {
      h.uses[`feat:${POOL}`] = 1;
      log(s, `${h.name} regains a use of Fighting Spirit (Tireless Spirit).`, "info");
    }
    return 0;
  },
  attackMods(s, h, attacker, target, opt) {
    void s; void target;
    if (attacker.id === h.id && h.flags.includes(ON) && opt.kind === "attack" && opt.weapon) return { adv: ["Fighting Spirit"] };
  },
  // Fighting Spirit lasts until the end of the turn it was used in.
  turnEnd(ctx, s, h) { void ctx; void s; h.flags = h.flags.filter((f) => f !== ON && !f.startsWith("rapid:")); },

  // Rapid Strike: forgo the advantage on this roll for one more attack at the same target, right after this one.
  beforeRoll(ctx, s, h, attacker, target, opt, m) {
    void ctx;
    if (attacker.id !== h.id || !hasF(h, "Rapid Strike") || h.flags.includes("rapid-off") || !isTurnOf(s, h)) return;
    if (!m.advantage || m.disadvantage || !opt.weapon || opt.kind !== "attack" || opt.offHand) return;
    // Part of the Attack action: the action is spent on attacking, and this is not an opportunity attack or a bonus-action attack.
    if (!h.flags.includes("turn:attacked") || h.turn.action || h.flags.includes("opportunity") || h.flags.includes("cav-striking")) return;
    if (usedThisTurn(s, h, "rapid-strike") || !rapidOption(h, opt, target)) return;
    oncePerTurn(s, h, "rapid-strike");
    m.advantage = false;
    m.reasons.push("~Rapid Strike: advantage given up for an extra attack");
    h.flags.push(`rapid:${target.id}`);
  },
  whenHit(ctx, s, h, attacker, target, opt) { rapidFollowUp(ctx, s, h, attacker, target, opt); },
  onMiss(ctx, s, h, attacker, target, opt) { rapidFollowUp(ctx, s, h, attacker, target, opt); },

  rows(ctx, s, h, why) {
    void ctx; void s;
    const rows = [];
    if (hasF(h, "Fighting Spirit")) {
      rows.push({
        id: "sub-fighting-spirit", name: "Fighting Spirit", cost: "bonus" as const, target: "none" as const,
        detail: `advantage on weapon attacks this turn, ${tempFor(lvl(h))} temporary HP (${left(h, POOL)} left)`,
        blocked: why([h.turn.bonus, "no bonus action left"], [left(h, POOL) > 0, "none left; they return on a long rest"], [!h.flags.includes(ON), "already in use this turn"]),
      });
    }
    if (hasF(h, "Rapid Strike") && h.kind === "pc") {
      rows.push({ id: "sub-rapid-strike", name: "Rapid Strike", cost: "free" as const, target: "none" as const, toggle: true, on: !h.flags.includes("rapid-off"), detail: "trade advantage on an attack for an extra attack (once per turn)" });
    }
    return rows;
  },
  use(ctx, s, h, id) {
    void ctx;
    if (id === "sub-rapid-strike") {
      if (h.flags.includes("rapid-off")) h.flags = h.flags.filter((f) => f !== "rapid-off"); else h.flags.push("rapid-off");
      return;
    }
    if (id !== "sub-fighting-spirit") throw new Error(`unknown feature ${id}`);
    spend(h, POOL);
    h.turn.bonus = false;
    h.flags.push(ON);
    const t = tempFor(lvl(h));
    h.temp = Math.max(h.temp, t);
    log(s, `${h.name} summons a fighting spirit (Fighting Spirit: advantage on weapon attacks this turn, ${t} temporary HP).`, "info");
    fx(s, h, "Fighting Spirit", "buff", { target: h, outcome: "buffed" });
  },
  // Before attacking, when a foe is within reach of this turn's movement and a weapon attack.
  aiBefore(ctx, s, h, usable, tryUse) {
    void ctx;
    if (!usable("sub-fighting-spirit") || !h.turn.action) return false;
    const reach = Math.max(5, ...h.attacks.filter((a) => a.weapon && a.kind === "attack").map((a) => (a.ranged ? a.rangeNormal : a.reach)));
    if (enemiesOf(s, h).some((e) => alive(e) && e.hp > 0 && distance(h.pos, e.pos) <= h.turn.movement + reach)) tryUse("sub-fighting-spirit");
    return false;
  },
};
