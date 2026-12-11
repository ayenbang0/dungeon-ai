/**
 * Rune Knight (TCE p.44-46). Bonus Proficiencies and the runes' ability-check perks (tools, Insight, Animal Handling and so on)
 * are not fight matters. Save DC for runes: 8 + proficiency + Constitution modifier.
 *
 * The game keeps no record of which runes a knight chose, so it knows them in a fixed order (Fire, Stone, Hill, Frost, Storm: two
 * at 3rd level, three at 7th, four at 10th, five at 15th; Hill and Storm need 7th level). The Cloud Rune is never picked: moving an
 * attack that already hit to another creature cannot be played by the attack code.
 * Each rune is invoked once per short or long rest (twice from 15th level, Master of Runes).
 *
 * - Fire Rune: when the knight hits a creature with a weapon attack, +2d6 fire (doubled on a critical hit, as part of the hit) and
 *   a Strength save or restrained for 1 minute; 2d6 fire at the start of each of its turns, a new save at the end of each.
 * - Stone Rune: darkvision 120 ft; reaction when a creature it can see within 30 ft ends its turn: Wisdom save or charmed for
 *   1 minute, and while charmed so, incapacitated with speed 0; a new save at the end of each of its turns.
 * - Hill Rune: advantage on saves against being poisoned and resistance to poison; bonus action: resistance to bludgeoning,
 *   piercing and slashing for 1 minute.
 * - Frost Rune: bonus action: +2 to Strength and Constitution checks and saves for 10 minutes.
 * - Storm Rune: cannot be surprised while not incapacitated; bonus action: a prophetic state for 1 minute in which its reaction
 *   gives advantage or disadvantage to an attack roll, save or check of a creature it can see within 60 ft. Played as
 *   disadvantage on a foe's attack against the knight's side.
 * - Giant's Might (3rd): bonus action, proficiency-bonus times per long rest: 1 minute Large, advantage on Strength checks and
 *   saves, once on each of its turns one weapon attack hit deals +1d6 (1d8 from 10th, Great Stature; 1d10 from 18th, Runic
 *   Juggernaut, which also makes it Huge with 5 ft more reach).
 * - Runic Shield (7th): proficiency-bonus times per long rest, reaction when another creature it can see within 60 ft is hit by
 *   an attack roll: the attacker rerolls the d20 and must use the new roll. Used on a critical hit, or when the new roll would
 *   miss at least two times in five.
 */
import { type Combatant, type CombatState, type Ctx, addCondition, alive, canSee, conscious, distance, endConcentration, enemiesOf, hasCondition, isIncapacitated, log } from "../../combat.js";
import { hasFeature } from "../../featureRules.js";
import { rollD20 } from "../../dice.js";
import type { FeatureRow } from "../../features.js";
import { proficiencyBonus } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { dcOf, dealDamage, featureSave, fx, hasF, isTurnOf, left, lvl, oncePerTurn, reacts, spend, tag } from "../kit.js";
import { knowsRune, runesKnown, withWeapon } from "./common.js";

const MIGHT = "Giant's Might";
const SHIELD = "Runic Shield";
const usesPerRune = (level: number): number => (level >= 15 ? 2 : 1);
const mightDie = (level: number): string => (level >= 18 ? "1d10" : level >= 10 ? "1d8" : "1d6");

/** Until-round of a timed state tag (`key:<round>`) still running, or undefined. */
function running(s: CombatState, c: Combatant, key: string): boolean {
  const v = tag(c, `${key}:`);
  return v !== undefined && s.round <= Number(v);
}
function startTimed(s: CombatState, c: Combatant, key: string, rounds: number): void {
  c.effects = c.effects.filter((e) => !e.startsWith(`${key}:`));
  c.effects.push(`${key}:${s.round + rounds - 1}`);
}

/** Ends a Stone Rune stupor: charmed and incapacitated by this knight go together, and the speed comes back. */
function endStupor(s: CombatState, h: Combatant, c: Combatant, why: string): void {
  const t = c.effects.find((e) => e.startsWith(`stupor@${h.id}:`));
  if (!t) return;
  const [, walk, fly] = t.slice(`stupor@${h.id}:`.length).split(":");
  c.speed += Number(walk); c.flySpeed += Number(fly);
  c.effects = c.effects.filter((e) => e !== t);
  c.conditions = c.conditions.filter((x) => !(x.sourceId === `stone-rune:${h.id}`));
  log(s, `${c.name} shakes off the stupor (${why}).`, "condition");
}

/** The ability-check boost of Giant's Might shows on Athletics checks through the "adv:str-checks" tag (classFeatureCombat.ts). */
function grow(s: CombatState, h: Combatant): void {
  const huge = lvl(h) >= 18;
  h.effects.push(`might-size:${h.size}`, "adv:str-checks");
  h.size = huge ? "huge" : "large";
  if (huge) for (const a of h.attacks) if (a.melee && a.weapon) { a.reach += 5; h.effects.push(`might-reach:${a.name}`); }
  startTimed(s, h, "giants-might", 10);
}
function shrink(s: CombatState, h: Combatant): void {
  const was = tag(h, "might-size:");
  if (was === undefined) return;
  h.size = was;
  for (const e of h.effects.filter((x) => x.startsWith("might-reach:"))) { const a = h.attacks.find((x) => x.name === e.slice("might-reach:".length)); if (a) a.reach -= 5; }
  h.effects = h.effects.filter((e) => !e.startsWith("might-size:") && !e.startsWith("might-reach:") && e !== "adv:str-checks" && !e.startsWith("giants-might:"));
  log(s, `${h.name} returns to normal size (Giant's Might ends).`, "info");
}

const RUNE_ROWS: Record<string, { id: string; rounds: number; key: string; detail: string }> = {
  "Hill Rune": { id: "sub-rune-hill", rounds: 10, key: "hill-rune", detail: "resistance to bludgeoning, piercing and slashing for 1 minute" },
  "Frost Rune": { id: "sub-rune-frost", rounds: 100, key: "frost-rune", detail: "+2 to Strength and Constitution checks and saves for 10 minutes" },
  "Storm Rune": { id: "sub-rune-storm", rounds: 10, key: "storm-rune", detail: "prophetic state for 1 minute: your reaction imposes disadvantage on a foe's attack" },
};

export const runeKnight: SubclassHooks = {
  pools(data, ch) {
    void data;
    const p: Record<string, { max: number; per: "short" | "long" }> = {};
    if (hasFeature(ch, "Rune Carver")) for (const r of runesKnown(ch.level)) p[r] = { max: usesPerRune(ch.level), per: "short" };
    if (hasFeature(ch, MIGHT)) p[MIGHT] = { max: proficiencyBonus(ch.level), per: "long" };
    if (hasFeature(ch, SHIELD)) p[SHIELD] = { max: proficiencyBonus(ch.level), per: "long" };
    return p;
  },
  build(data, ch, c) {
    void data; void ch;
    if (knowsRune(c, "Stone Rune")) c.senses.darkvision = Math.max(c.senses.darkvision ?? 0, 120);
    if (knowsRune(c, "Hill Rune") && !c.resist.includes("poison")) c.resist.push("poison");
  },

  // ------------------------------------------------ Fire Rune, Giant's Might damage
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !opt.weapon || target.side === h.side) return 0;
    let dealt = 0;
    if (running(s, h, "giants-might") && isTurnOf(s, h) && oncePerTurn(s, h, "giants-might")) {
      dealt += dealDamage(ctx, s, h, target, mightDie(lvl(h)), opt.damage[0]?.type ?? "bludgeoning", "Giant's Might", { crit: info.crit, magical: opt.magical });
    }
    if (knowsRune(h, "Fire Rune") && withWeapon(opt) && left(h, "Fire Rune") > 0 && !target.dead && wantsFire(h, target)) {
      spend(h, "Fire Rune");
      h.flags = h.flags.filter((f) => f !== "arm:fire-rune");
      dealt += dealDamage(ctx, s, h, target, "2d6", "fire", "Fire Rune", { crit: info.crit });
      if (alive(target) && !target.dead && target.hp > 0) {
        const dc = dcOf(h, "con");
        if (!featureSave(ctx, s, target, "str", dc, "Fire Rune", ["restrained"])
          && addCondition(target, { name: "restrained", sourceId: `fire-rune:${h.id}`, expiresRound: s.round + 10, saveEnd: { ability: "str", dc } })) {
          log(s, `${target.name} is bound in fiery shackles (restrained, Fire Rune).`, "condition");
        }
      }
    }
    return dealt;
  },

  // ------------------------------------------------ Runic Shield, Storm Rune
  afterRoll(ctx, s, h, attacker, target, opt, r) {
    void opt;
    if (!r.hit || !hasF(h, SHIELD) || left(h, SHIELD) < 1 || !reacts(h)) return;
    if (target.id === h.id || target.side !== h.side || attacker.side === h.side || distance(h.pos, target.pos) > 60 || !canSee(s, h, target)) return;
    const need = r.ac - (r.total - r.d20);
    const missChance = Math.min(19, Math.max(1, need - 1)) / 20;
    if (!r.crit && missChance < 0.4) return;
    spend(h, SHIELD);
    h.turn.reaction = false;
    const d = rollD20(ctx.rng);
    log(s, `${h.name} flares a runic shield over ${target.name}: ${attacker.name} must reroll (Runic Shield, new d20 ${d.kept}).`, "info");
    fx(s, h, "Runic Shield", "defend", { target, outcome: "buffed" });
    return { d20: d.kept };
  },
  beforeRoll(ctx, s, h, attacker, target, opt, m) {
    void ctx; void opt;
    if (!running(s, h, "storm-rune") || !reacts(h) || attacker.side === h.side || target.side !== h.side) return;
    if (distance(h.pos, attacker.pos) > 60 || !canSee(s, h, attacker) || m.disadvantage) return;
    h.turn.reaction = false;
    m.disadvantage = true;
    m.reasons.push(`-${h.name}'s Storm Rune`);
    log(s, `${h.name} foresees ${attacker.name}'s attack (Storm Rune: disadvantage).`, "info");
    fx(s, h, "Storm Rune", "other", { target: attacker });
  },

  // ------------------------------------------------ rune states: Hill, Frost; Giant's Might saves
  resists(s, h, target, type) {
    return target.id === h.id && running(s, h, "hill-rune") && ["bludgeoning", "piercing", "slashing"].includes(type);
  },
  saveMod(ctx, s, h, c, ability) {
    void ctx;
    return c.id === h.id && running(s, h, "frost-rune") && (ability === "str" || ability === "con") ? 2 : 0;
  },
  saveAdvantage(s, h, c, ability, info) {
    if (c.id !== h.id) return false;
    // Hill Rune: advantage on saves against being poisoned (not against poison damage).
    if (knowsRune(h, "Hill Rune") && info.against.includes("poisoned")) return true;
    return ability === "str" && running(s, h, "giants-might");
  },

  // ------------------------------------------------ Stone Rune, Fire Rune burning, Storm Rune surprise, durations
  anyTurnStart(ctx, s, h, actor) {
    // Storm Rune: the knight cannot be surprised while it is not incapacitated.
    if (knowsRune(h, "Storm Rune") && h.flags.includes("surprised") && conscious(h) && !isIncapacitated(h)) {
      h.flags = h.flags.filter((f) => f !== "surprised");
      log(s, `${h.name} is not surprised (Storm Rune).`, "info");
    }
    // Fire Rune shackles burn at the start of the bound creature's turns.
    if (actor.conditions.some((x) => x.name === "restrained" && x.sourceId === `fire-rune:${h.id}`) && !actor.dead) {
      dealDamage(ctx, s, h, actor, "2d6", "fire", "Fire Rune shackles");
    }
    // A stupor ends with the charm (it expired or was removed).
    for (const c of s.combatants) if (c.effects.some((e) => e.startsWith(`stupor@${h.id}:`)) && !c.conditions.some((x) => x.name === "charmed" && x.sourceId === `stone-rune:${h.id}`)) endStupor(s, h, c, "the charm is gone");
    if (actor.id !== h.id) return;
    for (const k of ["hill-rune", "frost-rune", "storm-rune"]) {
      if (tag(h, `${k}:`) === undefined || running(s, h, k)) continue;
      h.effects = h.effects.filter((e) => !e.startsWith(`${k}:`));
      if (k === "frost-rune" && h.effects.includes("frost-athletics")) { h.skills.athletics = (h.skills.athletics ?? 0) - 2; h.effects = h.effects.filter((e) => e !== "frost-athletics"); }
      log(s, `${h.name}'s ${k.replace("-", " ")} fades.`, "info");
    }
    if (tag(h, "giants-might:") !== undefined && !running(s, h, "giants-might")) shrink(s, h);
  },
  anyTurnEnd(ctx, s, h, actor) {
    // The stupor's repeat save at the end of each of the charmed creature's turns (not the turn it began on).
    const st = actor.effects.find((e) => e.startsWith(`stupor@${h.id}:`));
    if (st) {
      const began = st.slice(`stupor@${h.id}:`.length).split(":")[0];
      if (began !== `${s.round}.${s.turnIndex}` && featureSave(ctx, s, actor, "wis", dcOf(h, "con"), "Stone Rune", ["charmed"])) endStupor(s, h, actor, "save");
      return;
    }
    if (!knowsRune(h, "Stone Rune") || left(h, "Stone Rune") < 1 || !reacts(h) || actor.side === h.side || !alive(actor) || actor.hp <= 0) return;
    if (distance(h.pos, actor.pos) > 30 || !canSee(s, h, actor) || hasCondition(actor, "incapacitated") || actor.conditionImmune.some((e) => e.includes("charmed"))) return;
    if (!stoneWorthIt(h, actor)) return;
    spend(h, "Stone Rune");
    h.turn.reaction = false;
    fx(s, h, "Stone Rune", "other", { target: actor });
    if (featureSave(ctx, s, actor, "wis", dcOf(h, "con"), "Stone Rune", ["charmed"])) return;
    const src = `stone-rune:${h.id}`;
    addCondition(actor, { name: "charmed", sourceId: src, expiresRound: s.round + 10 });
    addCondition(actor, { name: "incapacitated", sourceId: src, expiresRound: s.round + 10 });
    actor.effects.push(`stupor@${h.id}:${s.round}.${s.turnIndex}:${actor.speed}:${actor.flySpeed}`);
    actor.speed = 0; actor.flySpeed = 0;
    if (actor.concentration) endConcentration(s, actor);
    log(s, `${actor.name} sinks into a dreamy stupor (charmed and incapacitated, Stone Rune).`, "condition");
  },

  // ------------------------------------------------ rows
  rows(ctx, s, h, why) {
    void ctx;
    const rows: FeatureRow[] = [];
    const bonus: [boolean, string] = [h.turn.bonus, "no bonus action left"];
    if (hasF(h, MIGHT)) {
      rows.push({
        id: "sub-giants-might", name: "Giant's Might", cost: "bonus", target: "none",
        detail: `grow ${lvl(h) >= 18 ? "Huge (+5 ft reach)" : "Large"} for 1 minute: adv. on Str checks and saves, +${mightDie(lvl(h))} once per turn (${left(h, MIGHT)} left)`,
        blocked: why(bonus, [left(h, MIGHT) > 0, "none left; they return on a long rest"], [!running(s, h, "giants-might"), "already giant"]),
      });
    }
    if (knowsRune(h, "Fire Rune") && h.kind === "pc") {
      rows.push({ id: "sub-rune-fire", name: "Fire Rune", cost: "free", target: "none", toggle: true, on: h.flags.includes("arm:fire-rune"), detail: `on your next weapon hit: +2d6 fire, Str save or restrained (${left(h, "Fire Rune")} left)`, blocked: why([left(h, "Fire Rune") > 0 || h.flags.includes("arm:fire-rune"), "used; returns on a rest"]) });
    }
    for (const [rune, r] of Object.entries(RUNE_ROWS)) {
      if (!knowsRune(h, rune)) continue;
      rows.push({ id: r.id, name: rune, cost: "bonus", target: "none", detail: `${r.detail} (${left(h, rune)} left)`, blocked: why(bonus, [left(h, rune) > 0, "used; returns on a short rest"], [!running(s, h, r.key), "already active"]) });
    }
    return rows;
  },
  use(ctx, s, h, id) {
    void ctx;
    if (id === "sub-rune-fire") {
      if (h.flags.includes("arm:fire-rune")) h.flags = h.flags.filter((f) => f !== "arm:fire-rune"); else h.flags.push("arm:fire-rune");
      return;
    }
    if (id === "sub-giants-might") {
      spend(h, MIGHT); h.turn.bonus = false;
      grow(s, h);
      log(s, `${h.name} grows to ${h.size} size (Giant's Might).`, "info");
      fx(s, h, "Giant's Might", "buff", { target: h, outcome: "buffed" });
      return;
    }
    const entry = Object.entries(RUNE_ROWS).find(([, r]) => r.id === id);
    if (!entry) throw new Error(`unknown feature ${id}`);
    const [rune, r] = entry;
    spend(h, rune); h.turn.bonus = false;
    startTimed(s, h, r.key, r.rounds);
    if (rune === "Frost Rune") {
      // +2 to Strength and Constitution checks: the Strength skill (Athletics) carries it while the rune lasts.
      h.skills.athletics = (h.skills.athletics ?? 0) + 2;
      h.effects.push("frost-athletics");
    }
    log(s, `${h.name} invokes the ${rune}: ${r.detail}.`, "info");
    fx(s, h, rune, "buff", { target: h, outcome: "buffed" });
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    void ctx;
    const foes = enemiesOf(s, h).filter((e) => conscious(e));
    const near = foes.some((e) => distance(h.pos, e.pos) <= h.turn.movement + 10);
    if (!near) return false;
    if (usable("sub-giants-might")) { tryUse("sub-giants-might"); return false; }
    // Bonus-action runes when Giant's Might is not wanted: Storm against several foes, Hill against weapon users.
    if (usable("sub-rune-storm") && foes.length >= 2) { tryUse("sub-rune-storm"); return false; }
    if (usable("sub-rune-hill") && h.hp <= h.maxHp / 2) tryUse("sub-rune-hill");
    return false;
  },
};

/** Companions spend the Fire Rune on a foe worth it (not one the hit nearly finished); players arm it themselves. */
function wantsFire(h: Combatant, t: Combatant): boolean {
  if (h.kind === "pc") return h.flags.includes("arm:fire-rune");
  return t.hp > 7;
}
/** The Stone Rune reaction (players and companions alike) goes to a foe with a fair share of hit points left. */
function stoneWorthIt(h: Combatant, t: Combatant): boolean { void h; return t.hp >= 10; }
