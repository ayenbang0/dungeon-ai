/**
 * Bard subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 *
 * Bardic Inspiration itself lives in features.ts ("bardic-inspiration": the "Bardic Inspiration" pool, an "inspired:d8@<bard id>"
 * tag on the ally) and combat.ts (useInspiration: the holder rolls it onto an attack roll or a save that it would otherwise fail, when
 * the die can make up the difference). Every feature here that "expends a use of Bardic Inspiration" spends that same pool, and every
 * feature that works on "your Bardic Inspiration die" reads the giver from the tag.
 *
 * Rules (paraphrased) and pages:
 * - College of Lore (PHB p.54-55): Cutting Words.
 * - College of Valor (PHB p.55): Combat Inspiration, Battle Magic. Extra Attack is handled by the engine.
 * - College of Glamour (XGtE p.14-15): Mantle of Inspiration, Mantle of Majesty, Unbreakable Majesty.
 * - College of Swords (XGtE p.15-16): Fighting Style (featureRules.ts), Blade Flourish, Master's Flourish. Extra Attack: engine.
 * - College of Whispers (XGtE p.16-17): Psychic Blades.
 * - College of Creation (TCE p.27-29): Mote of Potential.
 * - College of Eloquence (TCE p.29-30): Unsettling Words, Unfailing Inspiration, Infectious Inspiration.
 */
import type { Character } from "../character.js";
import { resolveRaceBonuses } from "../character.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, addFlag, alive, canSee, conscious, creatureType, distance, endConcentration,
  hasCondition, isIncapacitated, log, pushAway, rollSave,
} from "../combat.js";
import type { GameData } from "../data.js";
import { parseDice, roll } from "../dice.js";
import { propsAt } from "../environment.js";
import { EXOTIC_LANGUAGES, STANDARD_LANGUAGES } from "../languages.js";
import type { Pool } from "../featureRules.js";
import type { FeatureRow } from "../features.js";
import type { SubclassHooks, SubclassModule } from "./hooks.js";
import {
  addTag, dcOf, dealDamage, dropTags, feet, fx, hasF, hostile, isTurnOf, left, lvl, mod, oncePerTurn, reacts, spend, tag, usedThisTurn, weaponAttack, weaponTargets,
} from "./kit.js";

const BI = "Bardic Inspiration";

// ---------------------------------------------------------------- shared helpers

/** The bard's own Bardic Inspiration die ("d8"), from the "inspire:" tag (featureRules.ts: d6, d8 at 5th, d10 at 10th, d12 at 15th). */
const dieOf = (h: Combatant): string => tag(h, "inspire:") ?? "d6";
const sidesOf = (die: string): number => parseDice(`1${die}`).sides;
/** The Bardic Inspiration die `c` holds, if it came from `giver` ("inspired:d8@p2"). */
function heldFrom(c: Combatant, giver: Combatant): { tag: string; die: string } | undefined {
  for (const e of c.effects) {
    const m = /^inspired:(d\d+)@(.+)$/.exec(e);
    if (m && m[2] === giver.id) return { tag: e, die: m[1] as string };
  }
  return undefined;
}
const holdsAny = (c: Combatant): boolean => c.effects.some((e) => e.startsWith("inspired:"));
/** Rolls one `die`, logs it with its dice event, and returns the number. */
function rollDie(ctx: Ctx, s: CombatState, die: string, label: string, text: (n: number) => string): number {
  const r = roll(`1${die}`, ctx.rng);
  log(s, text(r.total), "info", [{ kind: "check", label, sides: sidesOf(die), dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  return r.total;
}
/** The bard's spell save DC (8 + proficiency + Charisma modifier). */
const spellDc = (h: Combatant): number => h.spellDc ?? dcOf(h, "cha");
const canHear = (c: Combatant): boolean => !hasCondition(c, "deafened");
const charmImmune = (c: Combatant): boolean => c.conditionImmune.some((x) => x.toLowerCase().includes("charmed"));
/** Gives temporary hit points; they do not stack, the higher amount stays (PHB p.198). */
function giveTemp(c: Combatant, n: number): boolean { if (n <= c.temp) return false; c.temp = n; return true; }
const toggle = (c: Combatant, f: string): void => { if (c.flags.includes(f)) c.flags = c.flags.filter((x) => x !== f); else c.flags.push(f); };
/** Living creatures within `ft` of `c` that `observer` can see, matching `pred`. */
const near = (s: CombatState, observer: Combatant, c: Combatant, ft: number, pred: (o: Combatant) => boolean): Combatant[] =>
  s.combatants.filter((o) => alive(o) && feet(o, c) <= ft && (o.id === observer.id || canSee(s, observer, o)) && pred(o));
const poolIf = (ch: Character, feature: string, pool: Pool): Record<string, Pool> => (ch.features.includes(feature) ? { [feature]: pool } : {});
const bonusOk = (h: Combatant): [boolean, string] => [h.turn.bonus, "no bonus action left"];
function payBonus(h: Combatant, name: string): void {
  if (!h.turn.bonus) throw new Error(`${name}: no bonus action left`);
  h.turn.bonus = false;
}
const cap = (x: string): string => `${x.slice(0, 1).toUpperCase()}${x.slice(1)}`;

// ---------------------------------------------------------------- College of Lore

/**
 * Cutting Words (PHB p.54): when a creature the bard can see within 60 feet makes an attack roll or a damage roll, the bard can use
 * its reaction to expend a Bardic Inspiration use, roll the die and subtract the number from the roll; it decides after the roll but
 * before the outcome. A creature that can't hear the bard or is immune to being charmed is immune.
 * The bard uses it against a foe's attack roll on an ally (or itself) that the die can turn from a hit into a miss (never against a
 * critical hit, which hits whatever the total), or against the damage of a hit that could drop the ally. Ability checks are not
 * rolled against foes in a fight. A player can switch it off (row "Cutting Words").
 */
function cuttingReady(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant): boolean {
  return hasF(h, "Cutting Words") && hostile(h, attacker) && !hostile(h, target) && reacts(h) && left(h, BI) > 0 && !(h.kind === "pc" && h.flags.includes("cw-off"))
    && feet(h, attacker) <= 60 && canSee(s, h, attacker) && canHear(attacker) && !charmImmune(attacker);
}
const maxDamage = (opt: AttackOption): number => opt.damage.reduce((a, p) => { const d = parseDice(p.dice); return a + d.count * d.sides + d.modifier; }, 0);

const lore: SubclassHooks = {
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Cutting Words")) return [];
    return [{ id: "sub-cutting-words", name: "Cutting Words", cost: "free", target: "none", toggle: true, on: !h.flags.includes("cw-off"),
      detail: `reaction: subtract a ${dieOf(h)} from a foe's attack or damage roll against your side (${left(h, BI)} ${BI} left)`, blocked: why() }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-cutting-words") throw new Error(`unknown feature ${id}`);
    toggle(h, "cw-off");
    log(s, `Cutting Words ${h.flags.includes("cw-off") ? "off" : "on"}.`, "system");
  },
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    if (!r.hit || r.crit || !cuttingReady(s, h, attacker, target)) return;
    const die = dieOf(h);
    if (r.total - r.ac + 1 > sidesOf(die)) return;
    spend(h, BI);
    h.turn.reaction = false;
    const n = rollDie(ctx, s, die, "Cutting Words", (x) => `${h.name} mocks ${attacker.name}: Cutting Words, -${x} to the attack roll.`);
    fx(s, h, "Cutting Words", "other", { target: attacker });
    return { add: -n };
  },
  defend(ctx, s, h, attacker, target, opt) {
    if (target.hp <= 0 || opt.damage.length === 0 || !cuttingReady(s, h, attacker, target)) return;
    // Only when the hit could drop the ally: the attack's largest possible damage reaches its hit points.
    if (maxDamage(opt) < target.hp + target.temp) return;
    spend(h, BI);
    h.turn.reaction = false;
    const n = rollDie(ctx, s, dieOf(h), "Cutting Words", (x) => `${h.name} mocks ${attacker.name}: Cutting Words, -${x} to the damage roll.`);
    fx(s, h, "Cutting Words", "other", { target: attacker });
    return { reduce: n };
  },
};

// ---------------------------------------------------------------- College of Valor

/**
 * Combat Inspiration (PHB p.55): a creature holding the Valor bard's Bardic Inspiration die can add it to a weapon damage roll it
 * just made, or, when an attack roll is made against it, use its reaction to add it to its AC against that attack after seeing the
 * roll but before knowing whether it hits. The holder adds it to AC when that can turn a hit (not a critical hit) into a miss, and
 * to damage when the target is still standing with no more hit points than the die can deal.
 * Battle Magic (PHB p.55): after using its action to cast a bard spell, the bard can make one weapon attack as a bonus action. Every
 * spell a bard combatant has is a bard spell (its cantrips and prepared spells; Magical Secrets spells count as bard spells).
 */
const valor: SubclassHooks = {
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    if (!hasF(h, "Combat Inspiration") || target.id === h.id || !r.hit || r.crit || !reacts(target)) return;
    const held = heldFrom(target, h);
    if (!held || r.total - r.ac + 1 > sidesOf(held.die)) return;
    dropTags(target, (e) => e === held.tag);
    target.turn.reaction = false;
    const n = rollDie(ctx, s, held.die, "Combat Inspiration", (x) => `${target.name} uses Combat Inspiration: +${x} AC against ${attacker.name}'s attack.`);
    fx(s, target, "Combat Inspiration", "defend", { target, outcome: "buffed" });
    return { add: -n };
  },
  onHit(ctx, s, h, attacker, target, opt) {
    if (!hasF(h, "Combat Inspiration") || attacker.id === h.id || !opt.weapon || !alive(target) || target.hp <= 0) return 0;
    const held = heldFrom(attacker, h);
    if (!held || target.hp > sidesOf(held.die)) return 0;
    dropTags(attacker, (e) => e === held.tag);
    const n = rollDie(ctx, s, held.die, "Combat Inspiration", (x) => `${attacker.name} adds Combat Inspiration to the damage (+${x}).`);
    return dealDamage(ctx, s, attacker, target, String(n), opt.damage[0]?.type ?? "bludgeoning", "Combat Inspiration", { magical: opt.magical });
  },
  afterCast(_ctx, s, h, caster, _spell, info) {
    if (caster.id === h.id && hasF(h, "Battle Magic") && info.kind === "action" && isTurnOf(s, h)) addFlag(h, "turn:battle-magic");
  },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Battle Magic")) return [];
    return [{ id: "sub-battle-magic", name: "Battle Magic", cost: "bonus", target: "foe", detail: "one weapon attack after casting a bard spell with your action",
      blocked: why(bonusOk(h), [h.flags.includes("turn:battle-magic"), "cast a bard spell with your action first"], [weaponTargets(s, h).length > 0, "no foe in weapon reach"]) }];
  },
  targets(s, h, id) { return id === "sub-battle-magic" ? weaponTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id !== "sub-battle-magic") throw new Error(`unknown feature ${id}`);
    if (!h.flags.includes("turn:battle-magic")) throw new Error("Battle Magic: cast a bard spell with your action first");
    if (!target) throw new Error("Battle Magic needs a target");
    payBonus(h, "Battle Magic");
    h.flags = h.flags.filter((f) => f !== "turn:battle-magic");
    log(s, `${h.name} follows the spell with a weapon attack (Battle Magic).`, "info");
    weaponAttack(ctx, s, h, target);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-battle-magic")) return;
    const t = weaponTargets(s, h).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-battle-magic", { targetId: t.id });
  },
};

// ---------------------------------------------------------------- College of Glamour

/** Mantle of Inspiration temporary hit points by bard level (XGtE p.14): 5, 8 at 5th, 11 at 10th, 14 at 15th. */
export const mantleTemp = (level: number): number => (level >= 15 ? 14 : level >= 10 ? 11 : level >= 5 ? 8 : 5);
const untilTag = (h: Combatant, name: string): number | undefined => { const v = tag(h, `${name}-until:`); return v === undefined ? undefined : Number(v); };
const majestyActive = (h: Combatant): boolean => untilTag(h, "majesty") !== undefined && h.concentration?.spell === "Mantle of Majesty";
const unbreakableActive = (h: Combatant): boolean => untilTag(h, "unbreakable") !== undefined;
/** The round of the bard's next turn, seen from now: this round if it has not acted yet, else the next. */
const nextTurnRound = (s: CombatState, h: Combatant): number => (s.order.indexOf(h.id) > s.turnIndex ? s.round : s.round + 1);

/** Creatures the Mantle of Inspiration lands on: creatures on the bard's side that it sees and that see it within 60 ft (the bard
 * last), who would gain temporary hit points, most hurt first, up to the Charisma modifier (minimum one). */
function mantleTargets(s: CombatState, h: Combatant): Combatant[] {
  const amount = mantleTemp(lvl(h));
  return near(s, h, h, 60, (o) => !hostile(h, o) && conscious(o) && (o.id === h.id || canSee(s, o, h)) && o.temp < amount)
    .sort((a, b) => Number(a.id === h.id) - Number(b.id === h.id) || a.hp / a.maxHp - b.hp / b.maxHp)
    .slice(0, Math.max(1, mod(h, "cha")));
}

/** Languages the bard speaks, carried as "lang:<name>" tags (build hook). */
const langsOf = (h: Combatant): string[] => h.effects.filter((e) => e.startsWith("lang:")).map((e) => e.slice(5));
/**
 * Why command can't affect `t` (Command, PHB p.223): undead, or it doesn't understand the bard's language. A monster understands a
 * language its stat block lists (including "understands ... but can't speak").
 */
function commandImmune(ctx: Ctx, h: Combatant, t: Combatant): string | undefined {
  if (/undead/.test(creatureType(ctx, t))) return "undead";
  if (t.kind !== "monster") return undefined;
  const theirs = (ctx.data.monsters.find(t.ref)?.languages ?? []).join(" ").toLowerCase();
  return langsOf(h).some((l) => theirs.includes(l.toLowerCase())) ? undefined : "doesn't understand the bard's language";
}
const commandTargets = (s: CombatState, h: Combatant): Combatant[] => near(s, h, h, 60, (o) => hostile(h, o) && o.hp > 0);
const charmedBy = (t: Combatant, h: Combatant): boolean => t.conditions.some((c) => c.name === "charmed" && c.sourceId === h.id);
/** Disadvantage on saves against the Glamour bard's spells on its next turn (Unbreakable Majesty, a successful save). */
const shaken = (s: CombatState, h: Combatant, t: Combatant): boolean => isTurnOf(s, h) && t.effects.includes(`majesty-shaken:${s.round}@${h.id}`);

/**
 * Command cast through Mantle of Majesty (XGtE p.15), with no spell slot, as a bonus action: a Wisdom save against the spell DC, and a
 * creature charmed by the bard fails automatically. The order is "Grovel" (PHB p.223): on its next turn the target falls prone and
 * ends its turn. A bonus-action spell: only an action cantrip may follow this turn, and none after a levelled spell (PHB p.202).
 */
function castCommand(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant): void {
  h.flags.push("bonus-spell");
  delete h.hiddenStealth;
  log(s, `${h.name} casts Command on ${t.name}: "Grovel!" (Mantle of Majesty).`, "spell");
  const immune = commandImmune(ctx, h, t);
  if (immune) { log(s, `Command has no effect on ${t.name} (${immune}).`, "spell"); fx(s, h, "Command", "other", { target: t, outcome: "saved" }); return; }
  let failed: boolean;
  if (charmedBy(t, h)) {
    failed = true;
    if ((t.uses["legendaryResistance"] ?? 0) > 0) {
      t.uses["legendaryResistance"] = (t.uses["legendaryResistance"] as number) - 1;
      failed = false;
      log(s, `${t.name} is charmed and fails the save against Command, but uses Legendary Resistance and succeeds.`, "info");
    } else log(s, `${t.name} is charmed by ${h.name} and automatically fails the save against Command.`, "info");
  } else failed = !rollSave(ctx, s, t, "wis", spellDc(h), { magic: true, label: `${t.name} WIS save vs Command`, ...(shaken(s, h, t) ? { disadvantage: true } : {}) }).success;
  if (failed) { addTag(t, `grovel@${h.id}`); log(s, `${t.name} will grovel on its next turn.`, "condition"); }
  fx(s, h, "Command", "other", { target: t, outcome: failed ? "failed-save" : "saved" });
}

const glamour: SubclassHooks = {
  pools(_data, ch) {
    // Mantle of Majesty once per long rest; Unbreakable Majesty once per short or long rest (XGtE p.15).
    return { ...poolIf(ch, "Mantle of Majesty", { max: 1, per: "long" }), ...poolIf(ch, "Unbreakable Majesty", { max: 1, per: "short" }) };
  },
  build(data: GameData, ch: Character, c: Combatant) {
    if (!ch.features.includes("Mantle of Majesty")) return;
    // The hero's languages; companions and older saves have none recorded, so the race's fixed ones (every race speaks Common).
    let langs = ch.languages;
    if (!langs) { try { langs = resolveRaceBonuses(data, ch.raceName).languages; } catch { langs = []; } }
    const known = new Set([...STANDARD_LANGUAGES, ...EXOTIC_LANGUAGES].map((l) => l.toLowerCase()));
    const real = langs.filter((l) => known.has(l.toLowerCase()));
    for (const l of real.length > 0 ? real : ["Common"]) addTag(c, `lang:${l}`);
  },
  rows(_ctx, s, h, why) {
    const out: FeatureRow[] = [];
    if (hasF(h, "Mantle of Inspiration")) {
      out.push({ id: "sub-mantle-inspiration", name: "Mantle of Inspiration", cost: "bonus", target: "none",
        detail: `up to ${Math.max(1, mod(h, "cha"))} allies within 60 ft gain ${mantleTemp(lvl(h))} temporary HP (${left(h, BI)} ${BI} left)`,
        blocked: why(bonusOk(h), [left(h, BI) > 0, `no ${BI} left`], [mantleTargets(s, h).length > 0, "no ally would gain temporary HP"]) });
    }
    const spellOk: [boolean, string] = [!h.flags.includes("levelled-spell"), "a levelled spell was cast this turn"];
    if (hasF(h, "Mantle of Majesty")) {
      if (majestyActive(h)) {
        out.push({ id: "sub-majesty-command", name: "Command (Mantle of Majesty)", cost: "bonus", target: "foe", detail: "cast command (grovel) without a slot; foes you charmed fail",
          blocked: why(bonusOk(h), spellOk, [commandTargets(s, h).length > 0, "no foe within 60 ft"]) });
      } else {
        out.push({ id: "sub-mantle-majesty", name: "Mantle of Majesty", cost: "bonus", target: "foe", detail: `concentration, 1 min: cast command now and as a bonus action each turn (${left(h, "Mantle of Majesty")} left)`,
          blocked: why(bonusOk(h), spellOk, [left(h, "Mantle of Majesty") > 0, "used; returns on a long rest"], [commandTargets(s, h).length > 0, "no foe within 60 ft"]) });
      }
    }
    if (hasF(h, "Unbreakable Majesty") && !unbreakableActive(h)) {
      out.push({ id: "sub-unbreakable-majesty", name: "Unbreakable Majesty", cost: "bonus", target: "none", detail: `1 min: a creature's first attack on you each turn needs a Cha save or is wasted (${left(h, "Unbreakable Majesty")} left)`,
        blocked: why(bonusOk(h), [left(h, "Unbreakable Majesty") > 0, "used; returns on a rest"]) });
    }
    return out;
  },
  targets(s, h, id) { return id === "sub-mantle-majesty" || id === "sub-majesty-command" ? commandTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    switch (id) {
      case "sub-mantle-inspiration": {
        const ts = mantleTargets(s, h);
        if (ts.length === 0) throw new Error("Mantle of Inspiration: no ally would gain temporary HP");
        if (left(h, BI) <= 0) throw new Error(`no ${BI} left`);
        payBonus(h, "Mantle of Inspiration");
        spend(h, BI);
        const amount = mantleTemp(lvl(h));
        for (const t of ts) giveTemp(t, amount);
        log(s, `${h.name} wreathes itself in fey allure (Mantle of Inspiration): ${ts.map((t) => t.name).join(", ")} gain ${amount} temporary HP.`, "heal");
        fx(s, h, "Mantle of Inspiration", "buff", { impacts: ts.map((t) => ({ pos: { ...t.pos }, outcome: "buffed" as const })) });
        return;
      }
      case "sub-mantle-majesty": case "sub-majesty-command": {
        if (!target) throw new Error("Command needs a target");
        if (h.flags.includes("levelled-spell")) throw new Error("cannot cast a bonus-action spell after casting a levelled spell this turn");
        if (id === "sub-mantle-majesty") {
          if (left(h, "Mantle of Majesty") <= 0) throw new Error("Mantle of Majesty is used until a long rest");
          payBonus(h, "Mantle of Majesty");
          spend(h, "Mantle of Majesty");
          if (h.concentration) endConcentration(s, h);
          h.concentration = { spell: "Mantle of Majesty", targets: [] };
          dropTags(h, (e) => e.startsWith("majesty-until:"));
          addTag(h, `majesty-until:${s.round + 9}`);
          log(s, `${h.name} takes on an appearance of unearthly beauty (Mantle of Majesty).`, "spell");
          fx(s, h, "Mantle of Majesty", "buff");
        } else {
          if (!majestyActive(h)) throw new Error("Mantle of Majesty is not active");
          payBonus(h, "Command");
        }
        castCommand(ctx, s, h, target);
        return;
      }
      case "sub-unbreakable-majesty":
        if (unbreakableActive(h)) throw new Error("Unbreakable Majesty is already active");
        if (left(h, "Unbreakable Majesty") <= 0) throw new Error("Unbreakable Majesty is used until a rest");
        payBonus(h, "Unbreakable Majesty");
        spend(h, "Unbreakable Majesty");
        addTag(h, `unbreakable-until:${s.round + 9}`);
        log(s, `${h.name} assumes a majestic presence (Unbreakable Majesty).`, "spell");
        fx(s, h, "Unbreakable Majesty", "buff");
        return;
      default: throw new Error(`unknown feature ${id}`);
    }
  },
  turnStart(_ctx, s, h) {
    // Both last 1 minute (10 rounds, through the bard's turn 9 rounds on); Mantle of Majesty also ends with concentration.
    const m = untilTag(h, "majesty");
    if (m !== undefined && (s.round > m || h.concentration?.spell !== "Mantle of Majesty")) {
      dropTags(h, (e) => e.startsWith("majesty-until:"));
      if (h.concentration?.spell === "Mantle of Majesty") endConcentration(s, h, `${h.name}'s Mantle of Majesty fades.`);
    }
    const u = untilTag(h, "unbreakable");
    if (u !== undefined && s.round > u) { dropTags(h, (e) => e.startsWith("unbreakable-until:")); log(s, `${h.name}'s Unbreakable Majesty fades.`, "info"); }
  },
  turnEnd(_ctx, s, h) {
    for (const c of s.combatants) dropTags(c, (e) => { const x = /^majesty-shaken:(\d+)@(.+)$/.exec(e); return x !== null && x[2] === h.id && Number(x[1]) <= s.round; });
  },
  anyTurnStart(_ctx, s, h, actor) {
    // Grovel (Command, PHB p.223): on its turn the target falls prone and then ends its turn.
    const g = `grovel@${h.id}`;
    if (!actor.effects.includes(g)) return;
    dropTags(actor, (e) => e === g);
    if (!alive(actor) || actor.hp <= 0 || isIncapacitated(actor)) return;
    addCondition(actor, { name: "prone" });
    actor.turn = { action: false, bonus: false, reaction: actor.turn.reaction, movement: 0, dodging: false, disengaged: false };
    log(s, `${actor.name} grovels (Command): it falls prone and ends its turn.`, "condition");
  },
  /**
   * Unbreakable Majesty (XGtE p.15): for 1 minute or until the bard is incapacitated, the first time a creature attacks the bard on
   * a turn it makes a Charisma save against the spell DC. On a failure it can't attack the bard this turn and the attack is wasted
   * (the engine resolves each attack against the target it was made at, so the attacker does not pick a new one); on a success it
   * has disadvantage on saves against the bard's spells on the bard's next turn.
   */
  attackWasted(ctx, s, h, attacker, target) {
    if (target.id !== h.id || attacker.id === h.id || !unbreakableActive(h)) return;
    if (isIncapacitated(h)) { dropTags(h, (e) => e.startsWith("unbreakable-until:")); log(s, `${h.name}'s Unbreakable Majesty ends.`, "info"); return; }
    const key = `ubm:${attacker.id}:${s.round}:${s.turnIndex}:`;
    const seen = h.flags.find((f) => f.startsWith(key));
    if (seen) return seen.endsWith("fail") ? "Unbreakable Majesty" : undefined;
    h.flags = h.flags.filter((f) => !f.startsWith(`ubm:${attacker.id}:`));
    const ok = rollSave(ctx, s, attacker, "cha", spellDc(h), { magic: true, label: `${attacker.name} CHA save vs Unbreakable Majesty` }).success;
    h.flags.push(`${key}${ok ? "pass" : "fail"}`);
    if (ok) { addTag(attacker, `majesty-shaken:${nextTurnRound(s, h)}@${h.id}`); return; }
    log(s, `${attacker.name} can't bring itself to attack ${h.name} this turn.`, "condition");
    return "Unbreakable Majesty";
  },
  spellSave(_ctx, s, h, caster, _spell, target) {
    if (caster.id === h.id && shaken(s, h, target)) return { disadvantage: true };
  },
  aiAfter(ctx, s, h, usable, tryUse) {
    if (!h.turn.bonus) return;
    const foes = commandTargets(s, h).filter((t) => !commandImmune(ctx, h, t) && !hasCondition(t, "prone") && !t.effects.some((e) => e.startsWith("grovel@")));
    const best = foes.sort((a, b) => b.hp - a.hp)[0];
    if (best && usable("sub-majesty-command") && tryUse("sub-majesty-command", { targetId: best.id })) return;
    const threatened = s.combatants.some((o) => hostile(h, o) && conscious(o) && feet(o, h) <= 10);
    if (threatened && usable("sub-unbreakable-majesty") && tryUse("sub-unbreakable-majesty")) return;
    const tough = foes.length >= 2 || foes.some((t) => t.hp >= 20);
    if (best && tough && usable("sub-mantle-majesty") && tryUse("sub-mantle-majesty", { targetId: best.id })) return;
    const hurt = mantleTargets(s, h).filter((t) => t.hp < t.maxHp * 0.75);
    if (hurt.length >= 2 && usable("sub-mantle-inspiration")) tryUse("sub-mantle-inspiration");
  },
};

// ---------------------------------------------------------------- College of Swords

type Flourish = "defensive" | "slashing" | "mobile";
const FLOURISHES: Flourish[] = ["defensive", "slashing", "mobile"];
/** A weapon attack the bard makes as part of its Attack action on its own turn (not an off-hand or opportunity attack). */
const attackActionAttack = (s: CombatState, h: Combatant, opt: AttackOption): boolean =>
  isTurnOf(s, h) && h.flags.includes("turn:attacked") && opt.kind === "attack" && Boolean(opt.weapon) && !opt.offHand && !h.flags.includes("opportunity");

/** Which flourish to use on this hit: the player's choice (rows), or for a companion slashing with another foe next to it, mobile
 * to shove the foe away when badly hurt, otherwise defensive. A companion keeps one die back for inspiring unless the flourish is free. */
function chooseFlourish(s: CombatState, h: Combatant, target: Combatant, free: boolean): Flourish | undefined {
  if (h.kind === "pc") return FLOURISHES.find((f) => h.flags.includes(`flourish:${f}`));
  if (h.kind !== "companion" || (!free && left(h, BI) < 2)) return undefined;
  if (near(s, h, h, 5, (o) => hostile(h, o) && o.id !== target.id && o.hp > 0).length > 0) return "slashing";
  if (h.hp <= h.maxHp / 3) return "mobile";
  return "defensive";
}

/**
 * Blade Flourish (XGtE p.15-16): whenever the bard takes the Attack action its walking speed rises by 10 feet until the end of the
 * turn (given here as 10 more feet of movement at its first attack), and once per turn, when a weapon attack of that action hits,
 * it can expend a Bardic Inspiration use for one flourish; the extra damage is the number rolled, of the weapon's damage type:
 * - Defensive: extra damage to the target, and the number is added to the bard's AC until the start of its next turn.
 * - Slashing: extra damage to the target and to any other creatures of its choice it can see within 5 feet of it (its foes).
 * - Mobile: extra damage, the target is pushed up to 5 + the number feet away, and the bard can use its reaction to move up to its
 *   walking speed to a space within 5 feet of the target without provoking (it follows the push, along the cells the target left).
 * Master's Flourish (XGtE p.16): at 14th level a d6 can be rolled instead of expending a Bardic Inspiration die (always taken here).
 * The number is not doubled on a critical hit: the damage "equals the number you roll", the same number that goes to AC or the push.
 */
const swords: SubclassHooks = {
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Blade Flourish")) return [];
    const free = hasF(h, "Master's Flourish");
    const what: Record<Flourish, string> = {
      defensive: "the die to damage and to your AC until your next turn", slashing: "the die to the target and each foe within 5 ft of you",
      mobile: "the die to damage, push the target 5 ft + the die, follow with your reaction",
    };
    return FLOURISHES.map((f): FeatureRow => ({ id: `sub-flourish-${f}`, name: `Blade Flourish: ${cap(f)}`, cost: "free", target: "none", toggle: true, on: h.flags.includes(`flourish:${f}`),
      detail: `on an Attack-action weapon hit, once a turn: ${what[f]} (${free ? "d6, free" : `${dieOf(h)}, ${left(h, BI)} ${BI} left`})`, blocked: why() }));
  },
  use(_ctx, s, h, id) {
    const f = FLOURISHES.find((x) => id === `sub-flourish-${x}`);
    if (!f) throw new Error(`unknown feature ${id}`);
    const on = h.flags.includes(`flourish:${f}`);
    h.flags = h.flags.filter((x) => !x.startsWith("flourish:"));
    if (!on) h.flags.push(`flourish:${f}`);
    log(s, `Blade Flourish: ${on ? "off" : f}.`, "system");
  },
  toHit(_ctx, s, h, attacker, _target, opt) {
    if (attacker.id === h.id && hasF(h, "Blade Flourish") && attackActionAttack(s, h, opt) && oncePerTurn(s, h, "flourish-speed")) {
      h.turn.movement += 10;
      log(s, `${h.name} attacks with a flourish (+10 ft walking speed this turn).`, "move");
    }
    return 0;
  },
  // After the hit has resolved (whenHit), so a hit that drops the target can still flourish (Defensive, Slashing on the others).
  whenHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !hasF(h, "Blade Flourish") || !attackActionAttack(s, h, opt) || usedThisTurn(s, h, "flourish")) return;
    const free = hasF(h, "Master's Flourish");
    if (!free && left(h, BI) <= 0) return;
    const f = chooseFlourish(s, h, target, free);
    if (!f) return;
    const up = alive(target) && target.hp > 0;
    const others = f === "slashing" ? near(s, h, h, 5, (x) => hostile(h, x) && x.id !== target.id && x.hp > 0) : [];
    // Nothing to gain: pushing a fallen target, or slashing with nobody left standing.
    if (!up && (f === "mobile" || (f === "slashing" && others.length === 0))) return;
    oncePerTurn(s, h, "flourish");
    if (!free) spend(h, BI);
    const name = `${cap(f)} Flourish`;
    const n = rollDie(ctx, s, free ? "d6" : dieOf(h), name, (x) => `${h.name} uses ${name}${free ? " (Master's Flourish)" : ""}: ${x}.`);
    const type = opt.damage[0]?.type ?? "slashing";
    const from = { ...target.pos };
    if (up) dealDamage(ctx, s, h, target, String(n), type, name, { halve: info.halve, magical: opt.magical });
    for (const x of others) dealDamage(ctx, s, h, x, String(n), type, name, { magical: opt.magical });
    if (f === "defensive") {
      h.ac += n;
      h.effects.push(`ac+${n}:defensive-flourish:until-turn`);
      log(s, `${h.name}'s AC rises by ${n} until its next turn (AC ${h.ac}).`, "info");
    }
    if (f === "mobile" && alive(target) && target.hp > 0) {
      const pushed = pushAway(s, h.pos, target, Math.floor((5 + n) / 5) * 5);
      if (pushed > 0) log(s, `${target.name} is pushed ${pushed} ft.`, "move");
      // A companion follows unless it is badly hurt (then the push is its way out); a player's bard always follows.
      const follow = h.kind === "pc" || h.hp > h.maxHp / 3;
      // The bard was next to the target: moving by the push's own offset puts it next to the target again, through the cells the
      // target just left, so the space is free and the path open.
      const spot = { x: h.pos.x + target.pos.x - from.x, y: h.pos.y + target.pos.y - from.y };
      if (pushed > 0 && follow && distance(h.pos, from) <= 5 && reacts(h) && h.speed >= pushed && !hasCondition(h, "grappled") && !hasCondition(h, "restrained")
        && propsAt(s.env, spot).passable && !s.combatants.some((x) => x.id !== h.id && alive(x) && x.pos.x === spot.x && x.pos.y === spot.y)) {
        h.turn.reaction = false;
        h.pos = spot;
        log(s, `${h.name} follows with its reaction (${pushed} ft, no opportunity attacks).`, "move");
      }
    }
  },
};

// ---------------------------------------------------------------- College of Whispers

/** Psychic Blades dice by bard level (XGtE p.16): 2d6, 3d6 at 5th, 5d6 at 10th, 8d6 at 15th. */
export const psychicBladesDice = (level: number): string => (level >= 15 ? "8d6" : level >= 10 ? "5d6" : level >= 5 ? "3d6" : "2d6");

/**
 * Psychic Blades (XGtE p.16): when the bard hits a creature with a weapon attack, it can expend a Bardic Inspiration use to deal
 * extra psychic damage (doubled on a critical hit), only once per round and only on its own turn. Players switch it on; companions
 * use it on a critical hit, or with a die to spare against a foe the dice won't simply overkill.
 */
const whispers: SubclassHooks = {
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Psychic Blades")) return [];
    return [{ id: "sub-psychic-blades", name: "Psychic Blades", cost: "free", target: "none", toggle: true, on: h.flags.includes("pblades-on"),
      detail: `on a weapon hit on your turn, once a round: ${psychicBladesDice(lvl(h))} psychic for a ${BI} use (${left(h, BI)} left)`, blocked: why() }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-psychic-blades") throw new Error(`unknown feature ${id}`);
    toggle(h, "pblades-on");
    log(s, `Psychic Blades ${h.flags.includes("pblades-on") ? "on" : "off"}.`, "system");
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id || !hasF(h, "Psychic Blades") || !opt.weapon || !isTurnOf(s, h) || left(h, BI) <= 0 || usedThisTurn(s, h, "psychic-blades")) return 0;
    const dice = psychicBladesDice(lvl(h));
    const want = h.kind === "pc" ? h.flags.includes("pblades-on")
      : h.kind === "companion" && (info.crit || (left(h, BI) >= 2 && target.hp >= parseDice(dice).count * 3.5));
    if (!want) return 0;
    oncePerTurn(s, h, "psychic-blades");
    spend(h, BI);
    return dealDamage(ctx, s, h, target, dice, "psychic", "Psychic Blades", { crit: info.crit, halve: info.halve });
  },
};

// ---------------------------------------------------------------- College of Creation

/**
 * Mote of Potential (TCE p.29): a Bardic Inspiration die from this bard carries a mote. When the holder rolls the die:
 * - onto an attack roll, the mote shatters: the target and any creatures of the bard's choice (its foes) that the bard can see within
 *   5 feet of the target make a Constitution save against the bard's spell save DC or take thunder damage equal to the number rolled;
 * - onto a saving throw, the holder gains temporary hit points equal to the number rolled + the bard's Charisma modifier (minimum 1).
 * (On an ability check the die may be rolled again; ability checks are not rolled with Bardic Inspiration in a fight.)
 */
const creation: SubclassHooks = {
  inspirationUsed(ctx, s, h, user, use) {
    if (use.giver !== h.id || !hasF(h, "Mote of Potential")) return;
    if (use.roll === "save") {
      const n = Math.max(1, use.rolled + mod(h, "cha"));
      if (giveTemp(user, n)) log(s, `The mote of potential wraps ${user.name} in ${n} temporary HP.`, "heal");
      fx(s, user, "Mote of Potential", "buff", { target: user, outcome: "buffed" });
      return;
    }
    const t = use.target;
    if (!t || !alive(t)) return;
    const caught = [t, ...near(s, h, t, 5, (o) => o.id !== t.id && hostile(h, o) && o.hp > 0)];
    log(s, `The mote of potential shatters with a thunderous boom around ${t.name}.`, "spell");
    for (const c of caught) {
      if (!alive(c)) continue;
      if (!rollSave(ctx, s, c, "con", spellDc(h), { magic: true, label: `${c.name} CON save vs Mote of Potential`, against: ["thunder"] }).success) {
        dealDamage(ctx, s, h, c, String(use.rolled), "thunder", "Mote of Potential");
      }
    }
  },
};

// ---------------------------------------------------------------- College of Eloquence

const unsettledBy = (c: Combatant, h: Combatant): string | undefined => c.effects.find((e) => e.startsWith("unsettled:") && e.endsWith(`@${h.id}`));

/**
 * Unsettling Words (TCE p.30): as a bonus action the bard expends a Bardic Inspiration use and rolls the die; one creature it can see
 * within 60 feet subtracts the number from the next saving throw it makes before the start of the bard's next turn.
 * Unfailing Inspiration (TCE p.30): a creature that adds the bard's die to a roll that still fails keeps the die.
 * Infectious Inspiration (TCE p.30): when a creature within 60 feet adds the bard's die to a roll that succeeds, the bard can use its
 * reaction to give a different creature (not itself) within 60 feet that can hear it a Bardic Inspiration die without expending a
 * use; Charisma modifier (minimum 1) times per long rest.
 */
const eloquence: SubclassHooks = {
  pools(_data, ch) {
    return poolIf(ch, "Infectious Inspiration", { max: Math.max(1, Math.floor((ch.abilities.cha - 10) / 2)), per: "long" });
  },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Unsettling Words")) return [];
    return [{ id: "sub-unsettling-words", name: "Unsettling Words", cost: "bonus", target: "foe", detail: `a foe within 60 ft subtracts a ${dieOf(h)} from its next save (${left(h, BI)} ${BI} left)`,
      blocked: why(bonusOk(h), [left(h, BI) > 0, `no ${BI} left`], [near(s, h, h, 60, (o) => hostile(h, o)).length > 0, "no foe within 60 ft"]) }];
  },
  targets(s, h, id) { return id === "sub-unsettling-words" ? near(s, h, h, 60, (o) => hostile(h, o)) : []; },
  use(ctx, s, h, id, target) {
    if (id !== "sub-unsettling-words") throw new Error(`unknown feature ${id}`);
    if (!target) throw new Error("Unsettling Words needs a target");
    if (left(h, BI) <= 0) throw new Error(`no ${BI} left`);
    payBonus(h, "Unsettling Words");
    spend(h, BI);
    const n = rollDie(ctx, s, dieOf(h), "Unsettling Words", (x) => `${h.name}'s Unsettling Words shake ${target.name}: -${x} on its next save.`);
    dropTags(target, (e) => e.startsWith("unsettled:") && e.endsWith(`@${h.id}`));
    target.effects.push(`unsettled:${n}@${h.id}`);
    fx(s, h, "Unsettling Words", "other", { target, outcome: "hit" });
  },
  saveMod(_ctx, s, h, c) {
    const t = unsettledBy(c, h);
    if (!t) return 0;
    dropTags(c, (e) => e === t);
    const n = Number(/^unsettled:(\d+)@/.exec(t)?.[1] ?? 0);
    log(s, `${c.name} is unsettled (-${n} on this save).`, "info");
    return -n;
  },
  turnStart(_ctx, s, h) {
    for (const c of s.combatants) dropTags(c, (e) => e.startsWith("unsettled:") && e.endsWith(`@${h.id}`));
  },
  inspirationUsed(_ctx, s, h, user, use) {
    if (use.giver !== h.id) return;
    if (!use.success) {
      if (!hasF(h, "Unfailing Inspiration")) return;
      log(s, `${user.name} keeps the Bardic Inspiration die (Unfailing Inspiration).`, "info");
      return { keep: true };
    }
    if (!hasF(h, "Infectious Inspiration") || left(h, "Infectious Inspiration") <= 0 || !reacts(h) || feet(h, user) > 60) return;
    const next = near(s, h, h, 60, (o) => !hostile(h, o) && o.id !== h.id && o.id !== user.id && conscious(o) && canHear(o) && !holdsAny(o))
      .sort((a, b) => Number(b.kind === "pc") - Number(a.kind === "pc") || feet(h, a) - feet(h, b))[0];
    if (!next) return;
    spend(h, "Infectious Inspiration");
    h.turn.reaction = false;
    next.effects.push(`inspired:${dieOf(h)}@${h.id}`);
    log(s, `${h.name}'s Infectious Inspiration passes a ${dieOf(h)} to ${next.name}.`, "info");
    fx(s, h, "Infectious Inspiration", "buff", { target: next, outcome: "buffed" });
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Ahead of a spell that may force a save, rattle the toughest foe in range (one die kept back for inspiring allies).
    if (!usable("sub-unsettling-words") || left(h, BI) < 2 || !h.slots.some((n) => n > 0)) return false;
    const t = near(s, h, h, 60, (o) => hostile(h, o) && o.hp > 0 && !unsettledBy(o, h)).sort((a, b) => b.hp - a.hp)[0];
    if (t && t.hp >= 20) tryUse("sub-unsettling-words", { targetId: t.id });
    return false;
  },
};

export const bard: SubclassModule = {
  "College of Lore": lore,
  "College of Valor": valor,
  "College of Glamour": glamour,
  "College of Swords": swords,
  "College of Whispers": whispers,
  "College of Creation": creation,
  "College of Eloquence": eloquence,
};
