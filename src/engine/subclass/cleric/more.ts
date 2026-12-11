/**
 * The later Cleric domains in a fight: Forge and Grave (XGtE p.18-20), Order, Peace and Twilight (TCE p.31-35), Arcana (SCAG p.125-126)
 * and Death (DMG p.96-97). Page numbers are cited at each feature. Divine Strike, Potent Spellcasting and martial-weapon proficiency
 * come from common.ts.
 */
import type { Character } from "../../character.js";
import type { Combatant, CombatState, Ctx } from "../../combat.js";
import {
  acEffectBonus, addCondition, alive, applyDamage, canSee, coverFor, creatureType, endConcentration, enemiesOf, hasCondition, healCombatant,
  effectiveSpeed, isIncapacitated, lightField, log, pathOptions, reactionMove,
} from "../../combat.js";
import { roll } from "../../dice.js";
import { type Pos, findPath, lightAt, samePos } from "../../environment.js";
import type { FeatureRow } from "../../features.js";
import { destroyUndeadCr } from "../../features.js";
import type { GameData } from "../../data.js";
import type { Spell } from "../../../data/schema.js";
import { crValue } from "../../tables.js";
import type { DamageInfo, SubclassHooks } from "../hooks.js";
import { addTag, dealDamage, featureSave, fx, hasF, hostile, left, lvl, mod, oncePerTurn, reacts, spend, weaponAttack, weaponTargets } from "../kit.js";
import {
  active, allowed, armed, cd, cellsBeside, chHas, divineStrike, dropLight, ft, hitDiceOf, martialWeapons, poolIf, potentSpellcasting, profUses,
  seesOrHears, spendCd, syncLight, toggleFlag, typeFactor, wisUses,
} from "./common.js";
import { fromNonmagicalAttack } from "./phb.js";

const actionOk = (h: Combatant): [boolean, string] => [h.turn.action, "no action left"];
const bonusOk = (h: Combatant): [boolean, string] => [h.turn.bonus, "no bonus action left"];
const cdOk = (h: Combatant): [boolean, string] => [cd(h) > 0, "no Channel Divinity left; it returns on a short rest"];
/** "Until the end of the cleric's next turn": tags carry the round in which that turn ends, checked at the cleric's turn end. */
const untilOf = (tag: string): number => Number(tag.slice(tag.lastIndexOf(":") + 1));
const PHYSICAL = ["bludgeoning", "piercing", "slashing"];

// ================================================================ Forge Domain (XGtE p.18-19)
// Blessing of the Forge is chosen at the end of a long rest (a +1 weapon or armor) and Artisan's Blessing makes items: both happen
// outside a fight. Heavy armor proficiency changes nothing in the engine's fights.

const wearsHeavy = (data: GameData, ch: Character): boolean => (ch.equipment.armor ? data.items.find(ch.equipment.armor)?.armor?.category === "heavy" : false);

const forge: SubclassHooks = {
  // Soul of the Forge (XGtE p.19): +1 AC while wearing heavy armor.
  armorClass(data, ch, ac) { return chHas(data, ch, "Soul of the Forge") && wearsHeavy(data, ch) ? ac + 1 : ac; },
  build(data, ch, c) {
    // Soul of the Forge: resistance to fire damage. Saint of Forge and Fire (XGtE p.19): immunity to fire damage.
    if (chHas(data, ch, "Saint of Forge and Fire")) { if (!c.immune.includes("fire")) c.immune.push("fire"); }
    else if (chHas(data, ch, "Soul of the Forge") && !c.resist.includes("fire")) c.resist.push("fire");
  },
  // Saint of Forge and Fire: in heavy armor, resistance to bludgeoning, piercing and slashing damage from nonmagical attacks.
  resists(_s, h, target, type, info) {
    return target.id === h.id && hasF(h, "Saint of Forge and Fire") && h.effects.includes("heavy-armor") && PHYSICAL.includes(type) && fromNonmagicalAttack(info);
  },
  onHit: divineStrike(() => "fire"),
};

// ================================================================ Grave Domain (XGtE p.19-20)
// Eyes of the Grave senses undead, outside the fight's rules. Circle of Mortality also lets Spare the Dying be cast as a bonus action
// at 30 feet; the engine's Spare the Dying is narration only, so that part changes nothing yet.

const curseTag = (h: Combatant): string => `grave-curse@${h.id}`;
const PATH_VULN = "path to the grave: acid bludgeoning cold fire force lightning necrotic piercing poison psychic radiant slashing thunder";
const armedVuln = (t: Combatant, h: Combatant): string => `${PATH_VULN} @${h.id}`;
/** The cursed creature takes double damage from this attack (vulnerability to all its damage) and the curse ends. */
function armPath(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant): void {
  if (!hasF(h, "Channel Divinity: Path to the Grave") || !target.effects.some((e) => e.startsWith(`${curseTag(h)}:`))) return;
  if (attacker.side !== h.side || !hostile(h, target) || target.vuln.includes(armedVuln(target, h))) return;
  target.effects = target.effects.filter((e) => !e.startsWith(`${curseTag(h)}:`));
  target.vuln.push(armedVuln(target, h));
  log(s, `The curse of the grave falls on ${target.name}: this attack deals double damage (Path to the Grave).`, "info");
}
const disarmPath = (h: Combatant, t: Combatant): void => { t.vuln = t.vuln.filter((v) => v !== armedVuln(t, h)); };
/** Sentinel at Death's Door turns a critical hit on the cleric or a visible ally within 30 feet into a normal hit. */
const isCrit = (s: CombatState, attacker: Combatant, target: Combatant, r: { crit: boolean; hit: boolean }): boolean =>
  r.crit || (r.hit && ft(attacker.pos, target.pos) <= 5 && (hasCondition(target, "paralyzed") || hasCondition(target, "unconscious")));

const grave: SubclassHooks = {
  pools: (data, ch) => poolIf(data, ch, "Sentinel at Death's Door", "Sentinel at Death's Door", wisUses(ch), "long"),
  // Circle of Mortality (XGtE p.20): healing dice the cleric rolls with a spell for a creature at 0 hit points use their maximum.
  healing(_ctx, _s, h, caster, _spell, target) {
    if (caster.id === h.id && hasF(h, "Circle of Mortality") && target.hp <= 0) return { max: true };
  },
  /**
   * Path to the Grave (XGtE p.20): the cursed creature (until the end of the cleric's next turn) has vulnerability to all the damage
   * of the next attack by the cleric or an ally that hits it; then the curse ends. Weapon hits arm it in `defend` (before damage),
   * spell attacks in `spellDamage`; the vulnerability is taken away once the hit has resolved.
   */
  defend(_ctx, s, h, attacker, target) { armPath(s, h, attacker, target); },
  spellDamage(ctx, s, h, caster, spell, target, type) {
    if (spell.mechanics.attack) armPath(s, h, caster, target);
    return potentSpellcasting(ctx, s, h, caster, spell, target, type);
  },
  whenHit(_ctx, _s, h, _attacker, target) { disarmPath(h, target); },
  anyTurnEnd(_ctx, s, h) { for (const t of s.combatants) disarmPath(h, t); },
  turnEnd(_ctx, s, h) {
    for (const t of s.combatants) {
      const tag = t.effects.find((e) => e.startsWith(`${curseTag(h)}:`));
      if (tag && s.round >= untilOf(tag)) { t.effects = t.effects.filter((e) => e !== tag); log(s, `The curse of the grave on ${t.name} fades.`, "condition"); }
    }
  },
  turnStart(_ctx, _s, h) { h.flags = h.flags.filter((f) => f !== "keeper-used"); },
  /**
   * Sentinel at Death's Door (XGtE p.20): when the cleric or an ally it can see within 30 feet suffers a critical hit, its reaction
   * turns it into a normal hit. Uses: Wisdom modifier (minimum 1) per long rest.
   */
  afterRoll(_ctx, s, h, attacker, target, _opt, r) {
    if (!hasF(h, "Sentinel at Death's Door") || left(h, "Sentinel at Death's Door") <= 0 || !reacts(h) || !allowed(h, "sentinel")) return;
    if (target.side !== h.side || !hostile(attacker, target) || !isCrit(s, attacker, target, r)) return;
    if (target.id !== h.id && (ft(h.pos, target.pos) > 30 || !canSee(s, h, target))) return;
    spend(h, "Sentinel at Death's Door");
    h.turn.reaction = false;
    log(s, `${h.name} turns the critical hit on ${target.name} into a normal hit (Sentinel at Death's Door).`, "info");
    fx(s, h, "Sentinel at Death's Door", "defend", { target, outcome: "buffed" });
    return { cancelCrit: true };
  },
  /**
   * Keeper of Souls (XGtE p.20): when an enemy the cleric can see dies within 60 feet, the cleric or a creature of its choice within
   * 60 feet regains hit points equal to the enemy's number of Hit Dice. Not while incapacitated; once per round (it returns at the
   * start of the cleric's turn). The hit points go to whoever has lost the most.
   */
  onDrop(ctx, s, h, victim) {
    if (!hasF(h, "Keeper of Souls") || !victim.dead || !hostile(h, victim) || h.flags.includes("keeper-used") || !alive(h) || isIncapacitated(h)) return;
    if (ft(h.pos, victim.pos) > 60 || !canSee(s, h, victim)) return;
    const hd = hitDiceOf(ctx, victim);
    const who = s.combatants.filter((o) => o.side === h.side && !o.dead && alive(o) && ft(o.pos, h.pos) <= 60 && o.hp < o.maxHp).sort((a, b) => (b.maxHp - b.hp) - (a.maxHp - a.hp))[0];
    if (hd <= 0 || !who) return;
    h.flags.push("keeper-used");
    log(s, `${victim.name}'s life force flows to ${who.name} (Keeper of Souls).`, "heal");
    healCombatant(s, who, hd);
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Path to the Grave")) rows.push({ id: "sub-path-to-the-grave", name: "Channel Divinity: Path to the Grave", cost: "action", target: "foe", detail: `curse a creature within 30 ft: the next hit on it by you or an ally deals double damage (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h)) });
    if (hasF(h, "Sentinel at Death's Door")) rows.push({ id: "sub-react-sentinel", name: "Sentinel at Death's Door (reaction)", cost: "free", target: "none", toggle: true, on: allowed(h, "sentinel"), detail: `turn a critical hit on you or an ally within 30 ft into a normal hit (${left(h, "Sentinel at Death's Door")} left)`, blocked: why() });
    void s;
    return rows;
  },
  targets(s, h, id) { return id === "sub-path-to-the-grave" ? pathTargets(s, h) : []; },
  use(_ctx, s, h, id, target) {
    if (id === "sub-react-sentinel") { toggleFlag(s, h, "off:sentinel", "Sentinel at Death's Door"); return; }
    if (id !== "sub-path-to-the-grave") throw new Error(`unknown feature ${id}`);
    if (!target || !pathTargets(s, h).some((t) => t.id === target.id)) throw new Error("pick a creature you can see within 30 ft");
    spendCd(h);
    h.turn.action = false;
    target.effects = target.effects.filter((e) => !e.startsWith(`${curseTag(h)}:`));
    target.effects.push(`${curseTag(h)}:${s.round + 1}`);
    log(s, `${h.name} channels divinity: Path to the Grave marks ${target.name} for death.`, "spell");
    fx(s, h, "Path to the Grave", "other", { target, outcome: "failed-save", damageType: "necrotic" });
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Worth an action when an ally (or the cleric) can follow up with heavy hits: curse the sturdiest foe next to an ally.
    if (!usable("sub-path-to-the-grave")) return false;
    const allies = s.combatants.filter((o) => o.side === h.side && o.id !== h.id && active(o));
    const t = pathTargets(s, h).filter((e) => e.hp >= 25 && allies.some((a) => ft(a.pos, e.pos) <= 5)).sort((a, b) => b.hp - a.hp)[0];
    return t ? tryUse("sub-path-to-the-grave", { targetId: t.id }) : false;
  },
};
const pathTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e.pos, h.pos) <= 30 && canSee(s, h, e));

// ================================================================ Order Domain (TCE p.32-33; the game keeps the Tasha's entry)
// Bonus Proficiencies (heavy armor, a skill) change nothing in the engine's fights. Order's Demand's option to make the charmed
// creatures drop what they hold is not wired: monsters' attacks are not tied to held items.

const orderCharm = (h: Combatant): string => `${h.id}:order`;
const wrathTag = (h: Combatant): string => `orders-wrath@${h.id}`;
const enchantment = (spell: Spell): boolean => spell.level >= 1 && String(spell.school).toLowerCase() === "enchantment" && spell.castingTime.trim().toLowerCase() === "1 action";

const order: SubclassHooks = {
  pools: (data, ch) => poolIf(data, ch, "Embodiment of the Law", "Embodiment of the Law", wisUses(ch), "long"),
  /**
   * Voice of Authority (TCE p.32): when the cleric casts a spell with a spell slot of 1st level or higher that targets an ally, that
   * ally can use its reaction right after the spell to make one weapon attack against a creature of the cleric's choice that the
   * cleric can see. The ally attacks the most wounded foe it can reach; when several allies were targeted, the first that can.
   */
  afterCast(ctx, s, h, caster, spell, info) {
    if (caster.id !== h.id) return;
    // Embodiment of the Law: the use is spent once the spell was cast as a bonus action.
    if (h.flags.includes("eotl-pending")) {
      h.flags = h.flags.filter((f) => f !== "eotl-pending");
      if (info.kind === "bonus" && enchantment(spell)) { spend(h, "Embodiment of the Law"); log(s, `${h.name} casts ${spell.name} as a bonus action (Embodiment of the Law).`, "info"); }
    }
    if (!hasF(h, "Voice of Authority") || (info.slotUsed ?? 0) < 1 || !allowed(h, "voice-of-authority") || s.over) return;
    for (const ally of info.targets) {
      if (ally.id === h.id || ally.side !== h.side || !reacts(ally)) continue;
      const foe = weaponTargets(s, ally).filter((e) => e.hp > 0 && canSee(s, h, e)).sort((a, b) => a.hp - b.hp)[0];
      if (!foe) continue;
      ally.turn.reaction = false;
      log(s, `${ally.name} answers ${h.name}'s Voice of Authority with an attack.`, "info");
      weaponAttack(ctx, s, ally, foe);
      return;
    }
  },
  /**
   * Embodiment of the Law (TCE p.33): an enchantment spell of 1st level or higher with a casting time of 1 action can be cast as a
   * bonus action. Uses: Wisdom modifier (minimum 1) per long rest. Players switch it on in the features menu (or it is used when no
   * action is left); companions use it whenever they can.
   */
  castKind(_s, h, spell, kind) {
    h.flags = h.flags.filter((f) => f !== "eotl-pending");
    if (kind !== "action" || !hasF(h, "Embodiment of the Law") || !enchantment(spell) || left(h, "Embodiment of the Law") <= 0) return kind;
    if (!h.turn.bonus || h.flags.includes("levelled-spell") || h.flags.includes("bonus-spell")) return kind;
    if (h.kind === "pc" && !armed(h, "eotl-on") && h.turn.action) return kind;
    h.flags.push("eotl-pending");
    return "bonus";
  },
  turnStart(_ctx, s, h) {
    h.flags = h.flags.filter((f) => f !== "eotl-pending");
    // Order's Wrath lasts until the start of the cleric's next turn.
    for (const t of s.combatants) t.effects = t.effects.filter((e) => e !== wrathTag(h));
  },
  turnEnd(_ctx, s, h) {
    // Order's Demand: charmed until the end of the cleric's next turn.
    for (const t of s.combatants) {
      const tag = t.effects.find((e) => e.startsWith(`order-demand@${h.id}:`));
      if (tag && s.round >= untilOf(tag)) endOrderCharm(s, h, t, "");
    }
  },
  damageTaken(_ctx, s, h, target, amount) {
    if (amount > 0 && target.effects.some((e) => e.startsWith(`order-demand@${h.id}:`))) endOrderCharm(s, h, target, "it took damage");
    return amount;
  },
  /**
   * Divine Strike (psychic) and Order's Wrath (TCE p.33): after the cleric deals Divine Strike damage on its turn it curses that
   * creature until the start of its next turn; the next time an ally hits the cursed creature with an attack, the target also takes
   * 2d8 psychic damage (doubled on a critical hit, like the attack's other extra dice) and the curse ends. Once per turn.
   */
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id === h.id) return strike(ctx, s, h, attacker, target, opt, info);
    if (attacker.side !== h.side || !target.effects.includes(wrathTag(h)) || target.dead) return 0;
    target.effects = target.effects.filter((e) => e !== wrathTag(h));
    return dealDamage(ctx, s, h, target, "2d8", "psychic", "Order's Wrath", { crit: info.crit, halve: info.halve });
  },
  rows(ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Order's Demand")) rows.push({ id: "sub-orders-demand", name: "Channel Divinity: Order's Demand", cost: "action", target: "none", detail: `foes within 30 ft that see or hear you: WIS save or charmed until the end of your next turn (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h), [demandTargets(s, h).length > 0, "no foe within 30 ft"]) });
    if (hasF(h, "Embodiment of the Law")) rows.push({ id: "sub-embodiment", name: "Embodiment of the Law", cost: "free", target: "none", toggle: true, on: armed(h, "eotl-on"), detail: `when on: cast 1-action enchantment spells as a bonus action (${left(h, "Embodiment of the Law")} left)`, blocked: why() });
    if (hasF(h, "Voice of Authority")) rows.push({ id: "sub-voice", name: "Voice of Authority", cost: "free", target: "none", toggle: true, on: allowed(h, "voice-of-authority"), detail: "an ally you target with a levelled spell attacks with its reaction", blocked: why() });
    void ctx;
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-embodiment") { toggleFlag(s, h, "eotl-on", "Embodiment of the Law"); return; }
    if (id === "sub-voice") { toggleFlag(s, h, "off:voice-of-authority", "Voice of Authority"); return; }
    if (id !== "sub-orders-demand") throw new Error(`unknown feature ${id}`);
    const list = demandTargets(s, h);
    if (list.length === 0) throw new Error("no foe within 30 ft");
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Order's Demand.`, "spell");
    for (const e of list) {
      if (featureSave(ctx, s, e, "wis", h.spellDc ?? 10, "Order's Demand", ["charmed"])) continue;
      if (!addCondition(e, { name: "charmed", sourceId: orderCharm(h) })) continue;
      addTag(e, `order-demand@${h.id}:${s.round + 1}`);
      log(s, `${e.name} is charmed by ${h.name}.`, "condition");
    }
    fx(s, h, "Order's Demand", "aura");
  },
  // Companions do not spend Channel Divinity on the charm: the engine's creatures do not yet act on being charmed.
};
const strike = divineStrike(() => "psychic", {
  after(_ctx, s, h, target, dealt) {
    if (!hasF(h, "Order's Wrath") || dealt <= 0 || target.dead || !oncePerTurn(s, h, "orders-wrath")) return;
    addTag(target, wrathTag(h));
    log(s, `${target.name} is cursed: the next ally to hit it deals 2d8 psychic more (Order's Wrath).`, "info");
  },
});
const demandTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e.pos, h.pos) <= 30 && seesOrHears(s, e, h));
function endOrderCharm(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  t.effects = t.effects.filter((e) => !e.startsWith(`order-demand@${h.id}:`));
  t.conditions = t.conditions.filter((x) => !(x.name === "charmed" && x.sourceId === orderCharm(h)));
  log(s, `${t.name} is no longer charmed by ${h.name}${why ? ` (${why})` : ""}.`, "condition");
}

// ================================================================ Peace Domain (TCE p.33)
// Implement of Peace is a skill. Emboldening Bond's d4 on ability checks is not wired (the engine's checks have no hook here).

const bondTag = (h: Combatant): string => `bond@${h.id}`;
const bonded = (h: Combatant, c: Combatant): boolean => c.effects.includes(bondTag(h)) && !c.dead;
const bondRange = (h: Combatant): number => (hasF(h, "Expansive Bond") ? 60 : 30);
/** A bonded creature within range of another bonded creature can add the d4. */
const bondActive = (s: CombatState, h: Combatant, c: Combatant): boolean =>
  bonded(h, c) && s.combatants.some((o) => o.id !== c.id && bonded(h, o) && alive(o) && ft(o.pos, c.pos) <= bondRange(h));
/** Emboldening Bond: once per turn per creature, the d4 is rolled when it can turn this failure into a success. */
function bondDie(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant, shortBy: number, what: string): number | undefined {
  if (shortBy <= 0 || shortBy > 4 || !bondActive(s, h, c) || !oncePerTurn(s, c, `bond-${h.id}`)) return undefined;
  const r = roll("1d4", ctx.rng);
  log(s, `${c.name} draws on the Emboldening Bond: +${r.total} to the ${what}.`, "info", [{ kind: "check", label: "Emboldening Bond", sides: 4, dice: [...r.rolls], kept: [...r.rolls], modifier: 0, total: r.total, outcome: "info" }]);
  return r.total;
}
let intercepting = false;
/**
 * Protective Bond (TCE p.33): when a bonded creature is about to take damage, another bonded creature within 30 feet of it (60 with
 * Expansive Bond) can use its reaction to teleport to an unoccupied space within 5 feet of it and take all the damage instead.
 * Expansive Bond (TCE p.33) also gives the protector resistance to that damage. Used when the damage would drop the creature (or it
 * is already down) and the protector can take it without dropping; players can switch it off.
 */
function protect(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, amount: number, type: string, info: DamageInfo): boolean {
  if (intercepting || !hasF(h, "Protective Bond") || !bonded(h, target) || !allowed(h, "protective-bond")) return false;
  if (info.by && !hostile(info.by, target)) return false;
  if (amount < target.hp + target.temp && target.hp > 0) return false;
  const expansive = hasF(h, "Expansive Bond");
  const cost = (o: Combatant): number => Math.floor(amount * typeFactor(o, type) * (expansive ? 0.5 : 1));
  const guard = s.combatants
    .filter((o) => o.id !== target.id && bonded(h, o) && reacts(o) && ft(o.pos, target.pos) <= bondRange(h) && o.hp + o.temp > cost(o) && (o.kind !== "pc" || allowed(o, "protective-bond")))
    .sort((a, b) => b.hp + b.temp - (a.hp + a.temp))[0];
  if (!guard) return false;
  const spot = ft(guard.pos, target.pos) <= 5 ? guard.pos : cellsBeside(s, target.pos, guard.pos, guard)[0];
  if (!spot) return false;
  guard.turn.reaction = false;
  if (!samePos(spot, guard.pos)) guard.pos = { ...spot };
  log(s, `${guard.name} teleports beside ${target.name} and takes the blow (Protective Bond).`, "info");
  fx(s, guard, "Protective Bond", "defend", { target, outcome: "buffed" });
  intercepting = true;
  try {
    if (expansive) guard.flags.push("pbond-resist");
    applyDamage(ctx, s, guard, amount, type, info);
  } finally {
    intercepting = false;
    guard.flags = guard.flags.filter((f) => f !== "pbond-resist");
  }
  return true;
}
/** Balm of Peace: allies within 5 feet of the cells the cleric passes through, each healed once. */
function balmHeal(ctx: Ctx, s: CombatState, h: Combatant, cells: readonly Pos[]): Combatant[] {
  const healed: Combatant[] = [];
  for (const o of s.combatants) {
    if (o.id === h.id || o.side !== h.side || o.dead || !alive(o) || /undead|construct/.test(creatureType(ctx, o))) continue;
    if (cells.some((p) => ft(p, o.pos) <= 5)) healed.push(o);
  }
  return healed;
}

const peace: SubclassHooks = {
  pools: (data, ch) => poolIf(data, ch, "Emboldening Bond", "Emboldening Bond", profUses(ch), "long"),
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    if (r.hit || r.d20 === 1 || !hostile(attacker, target)) return;
    const add = bondDie(ctx, s, h, attacker, r.ac - r.total, "attack roll");
    if (add !== undefined) return { add };
  },
  saveFail(ctx, s, h, c, _ability, info) {
    const add = bondDie(ctx, s, h, c, info.dc - info.total, "saving throw");
    if (add !== undefined) return { add, note: "Emboldening Bond" };
  },
  interceptDamage: protect,
  resists(_s, _h, target) { return target.flags.includes("pbond-resist"); },
  spellDamage: potentSpellcasting,
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Emboldening Bond")) rows.push({ id: "sub-emboldening-bond", name: "Emboldening Bond", cost: "action", target: "none", detail: `bond you and up to ${h.proficiency - 1} allies within 30 ft: +1d4 once per turn to an attack or save while near each other (${left(h, "Emboldening Bond")} left)`, blocked: why(actionOk(h), [left(h, "Emboldening Bond") > 0, "none left; they return on a long rest"]) });
    if (hasF(h, "Channel Divinity: Balm of Peace")) rows.push({ id: "sub-balm-of-peace", name: "Channel Divinity: Balm of Peace", cost: "action", target: "point", detail: `move up to your speed without opportunity attacks, healing 2d6+${Math.max(1, mod(h, "wis"))} to each ally you pass within 5 ft of (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h)) });
    if (hasF(h, "Protective Bond")) rows.push({ id: "sub-react-protective-bond", name: "Protective Bond (reaction)", cost: "free", target: "none", toggle: true, on: allowed(h, "protective-bond"), detail: "take a blow that would drop a bonded ally", blocked: why() });
    void s;
    return rows;
  },
  use(ctx, s, h, id, _t, aim) {
    if (id === "sub-react-protective-bond") { toggleFlag(s, h, "off:protective-bond", "Protective Bond"); return; }
    if (id === "sub-emboldening-bond") {
      spend(h, "Emboldening Bond");
      h.turn.action = false;
      for (const o of s.combatants) o.effects = o.effects.filter((e) => e !== bondTag(h));
      const allies = s.combatants.filter((o) => o.id !== h.id && o.side === h.side && alive(o) && !o.dead && ft(o.pos, h.pos) <= 30)
        .sort((a, b) => ft(a.pos, h.pos) - ft(b.pos, h.pos)).slice(0, Math.max(0, h.proficiency - 1));
      for (const o of [h, ...allies]) addTag(o, bondTag(h));
      log(s, `${h.name} forges an Emboldening Bond with ${[h, ...allies].map((o) => o.name).join(", ")}.`, "spell");
      fx(s, h, "Emboldening Bond", "buff", { impacts: [h, ...allies].map((o) => ({ pos: { ...o.pos }, outcome: "buffed" as const })) });
      return;
    }
    if (id !== "sub-balm-of-peace") throw new Error(`unknown feature ${id}`);
    const dest = aim.point;
    if (!dest) throw new Error("pick where to move");
    if (samePos(dest, h.pos)) throw new Error("pick a space to move to");
    const speed = effectiveSpeed(h);
    const path = findPath(s.env, h.pos, dest, pathOptions(s, h, speed));
    if (!path) throw new Error(`cannot reach that space within ${speed} ft`);
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Balm of Peace.`, "spell");
    // Cells entered on the way: the creatures within 5 feet of any of them are healed (the starting space is not entered).
    const moved = reactionMove(ctx, s, h, dest, speed, () => false);
    const cells = path.cells.slice(0, moved.steps);
    for (const o of balmHeal(ctx, s, h, cells)) {
      const r = roll("2d6", ctx.rng);
      const amount = Math.max(1, r.total + mod(h, "wis"));
      log(s, `Balm of Peace: ${r.rolls.join("+")} ${mod(h, "wis") >= 0 ? "+" : "-"} ${Math.abs(mod(h, "wis"))} for ${o.name}.`, "heal", [{ kind: "damage", label: "Balm of Peace healing", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: mod(h, "wis"), total: amount, outcome: "info" }]);
      healCombatant(s, o, amount);
    }
    fx(s, h, "Balm of Peace", "heal");
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    if (usable("sub-emboldening-bond") && !s.combatants.some((o) => o.id !== h.id && bonded(h, o)) && s.combatants.some((o) => o.id !== h.id && o.side === h.side && active(o) && ft(o.pos, h.pos) <= 30)) return tryUse("sub-emboldening-bond");
    if (!usable("sub-balm-of-peace")) return false;
    // Move to the most wounded ally that needs it, healing those passed on the way: worth it for a downed ally or two hurt ones.
    const hurt = s.combatants.filter((o) => o.id !== h.id && o.side === h.side && !o.dead && alive(o) && o.hp < o.maxHp / 2).sort((a, b) => a.hp - b.hp);
    const speed = effectiveSpeed(h);
    for (const o of hurt) {
      const route = cellsBeside(s, o.pos, h.pos, h).filter((p) => !samePos(p, h.pos)).map((p) => ({ p, path: findPath(s.env, h.pos, p, pathOptions(s, h, speed)) })).find((x) => x.path !== null);
      if (!route?.path) continue;
      const spot = route.p;
      const gain = balmHeal(ctx, s, h, route.path.cells).filter((x) => x.hp < x.maxHp / 2);
      if (gain.some((x) => x.hp <= 0) || gain.length >= 2) return tryUse("sub-balm-of-peace", { point: spot });
    }
    return false;
  },
};

// ================================================================ Twilight Domain (TCE p.34-35)
// Vigilant Blessing (advantage on one creature's next initiative roll) is given before a fight starts. Heavy armor changes nothing.

const SANCT = (h: Combatant): string => `twilight-sanctuary:${h.id}`;
const sanctuaryUntil = (h: Combatant): number => Number(h.effects.find((e) => e.startsWith("sanctuary:"))?.slice(10) ?? 0);
function endSanctuary(s: CombatState, h: Combatant, why: string): void {
  if (!h.effects.some((e) => e.startsWith("sanctuary:"))) return;
  h.effects = h.effects.filter((e) => !e.startsWith("sanctuary:"));
  dropLight(s, SANCT(h));
  log(s, `${h.name}'s Twilight Sanctuary fades${why ? ` (${why})` : ""}.`, "spell");
}
/** Twilight Sanctuary (TCE p.34): a 30-foot sphere of dim light centred on the cleric, for 1 minute or until it is incapacitated or dies. */
function keepSanctuary(s: CombatState, h: Combatant): boolean {
  if (!sanctuaryUntil(h)) return false;
  if (h.dead || !alive(h) || isIncapacitated(h)) { endSanctuary(s, h, h.dead ? "" : "the cleric is incapacitated"); return false; }
  syncLight(s, SANCT(h), h, 0, 30);
  return true;
}
const inSanctuary = (s: CombatState, h: Combatant, c: Combatant): boolean => keepSanctuary(s, h) && ft(h.pos, c.pos) <= 30;
const stepsTag = (h: Combatant): string | undefined => h.effects.find((e) => e.startsWith("steps-of-night:"));

const twilight: SubclassHooks = {
  attackOptions: martialWeapons,
  pools: (data, ch) => ({
    ...poolIf(data, ch, "Steps of Night", "Steps of Night", profUses(ch), "long"),
    ...poolIf(data, ch, "Eyes of Night", "Eyes of Night", 1, "long"),
  }),
  // Eyes of Night (TCE p.34): darkvision out to 300 feet.
  build(data, ch, c) { if (chHas(data, ch, "Eyes of Night")) c.senses = { ...c.senses, darkvision: Math.max(c.senses.darkvision, 300) }; },
  /**
   * Twilight Sanctuary: whenever a creature (the cleric included) ends its turn in the sphere, the cleric can grant it temporary hit
   * points (1d6 + cleric level) or end one effect charming or frightening it. Allies only; the charm or fear is ended when there is one.
   */
  anyTurnEnd(ctx, s, h, actor) {
    if (!inSanctuary(s, h, actor) || actor.side !== h.side || actor.dead || !alive(actor)) return;
    const hold = actor.conditions.find((x) => x.name === "frightened") ?? actor.conditions.find((x) => x.name === "charmed");
    if (hold) {
      actor.conditions = actor.conditions.filter((x) => x !== hold);
      if (hold.name === "frightened" && hold.sourceId) actor.effects = actor.effects.filter((e) => e !== `turned@${hold.sourceId}`);
      log(s, `The twilight soothes ${actor.name}: no longer ${hold.name} (Twilight Sanctuary).`, "condition");
      return;
    }
    const r = roll("1d6", ctx.rng);
    const amount = r.total + lvl(h);
    if (amount > actor.temp) {
      actor.temp = amount;
      log(s, `${actor.name} gains ${amount} temporary hit points (Twilight Sanctuary).`, "heal", [{ kind: "damage", label: "Twilight Sanctuary", sides: 6, dice: [...r.rolls], kept: [...r.rolls], modifier: lvl(h), total: amount, outcome: "info" }]);
    }
  },
  anyTurnStart(_ctx, s, h) { keepSanctuary(s, h); },
  attackMods(s, h) { keepSanctuary(s, h); },
  turnStart(_ctx, s, h) {
    if (sanctuaryUntil(h) && s.round >= sanctuaryUntil(h)) endSanctuary(s, h, "a minute has passed");
    const t = stepsTag(h);
    if (t) {
      const [, until, fly] = t.split(":");
      if (s.round >= Number(until)) {
        h.effects = h.effects.filter((e) => e !== t);
        h.flySpeed = Number(fly);
        if (h.flySpeed === 0) h.flying = false;
        log(s, `${h.name}'s Steps of Night end.`, "move");
      }
    }
  },
  /**
   * Twilight Shroud (TCE p.35): the sanctuary's dim light gives the cleric and its allies half cover while they are in it: +2 AC
   * against attacks (as a -2 to the attacker's roll, only when they have no better cover already) and +2 to Dexterity saves.
   */
  toHit(_ctx, s, h, attacker, target) {
    if (!hasF(h, "Twilight Shroud") || target.side !== h.side || !hostile(attacker, target) || !inSanctuary(s, h, target)) return 0;
    return coverFor(s, attacker.pos, target) === "none" ? -2 : 0;
  },
  saveMod(_ctx, s, h, c, ability) {
    return ability === "dex" && hasF(h, "Twilight Shroud") && c.side === h.side && inSanctuary(s, h, c) ? 2 : 0;
  },
  onHit: divineStrike(() => "radiant"),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Twilight Sanctuary")) rows.push({ id: "sub-twilight-sanctuary", name: "Channel Divinity: Twilight Sanctuary", cost: "action", target: "none", detail: `1 minute: 30-ft sphere of dim light; you and allies ending a turn in it gain 1d6+${lvl(h)} temp HP or shake off charm/fear (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h)) });
    if (hasF(h, "Steps of Night")) rows.push({ id: "sub-steps-of-night", name: "Steps of Night", cost: "bonus", target: "none", detail: `in dim light or darkness: fly at your walking speed for 1 minute (${left(h, "Steps of Night")} left)`, blocked: why(bonusOk(h), [left(h, "Steps of Night") > 0, "none left; they return on a long rest"], [lightAt(lightField(s), h.pos) !== "bright", "you stand in bright light"]) });
    if (hasF(h, "Eyes of Night")) {
      const slot = h.slots.findIndex((n) => n > 0);
      rows.push({ id: "sub-eyes-of-night", name: "Eyes of Night", cost: "action", target: "none", detail: `share 300-ft darkvision with up to ${Math.max(1, mod(h, "wis"))} allies within 10 ft (${left(h, "Eyes of Night") > 0 ? "1 free use" : "a spell slot"})`, blocked: why(actionOk(h), [left(h, "Eyes of Night") > 0 || slot >= 0, "no free use or spell slot left"], [eyesTargets(s, h).length > 0, "no ally within 10 ft without it"]) });
    }
    return rows;
  },
  use(_ctx, s, h, id) {
    if (id === "sub-twilight-sanctuary") {
      spendCd(h);
      h.turn.action = false;
      h.effects = h.effects.filter((e) => !e.startsWith("sanctuary:"));
      h.effects.push(`sanctuary:${s.round + 10}`);
      keepSanctuary(s, h);
      log(s, `${h.name} channels divinity: Twilight Sanctuary.`, "spell");
      fx(s, h, "Twilight Sanctuary", "aura");
      return;
    }
    if (id === "sub-steps-of-night") {
      if (lightAt(lightField(s), h.pos) === "bright") throw new Error("you stand in bright light");
      spend(h, "Steps of Night");
      h.turn.bonus = false;
      const old = stepsTag(h);
      const base = old ? Number(old.split(":")[2]) : h.flySpeed;
      h.effects = h.effects.filter((e) => !e.startsWith("steps-of-night:"));
      h.effects.push(`steps-of-night:${s.round + 10}:${base}`);
      h.flySpeed = Math.max(base, h.speed);
      h.flying = true;
      log(s, `${h.name} rises on the night (Steps of Night).`, "move");
      fx(s, h, "Steps of Night", "buff", { target: h, outcome: "buffed" });
      return;
    }
    if (id === "sub-eyes-of-night") {
      const list = eyesTargets(s, h).slice(0, Math.max(1, mod(h, "wis")));
      if (list.length === 0) throw new Error("no ally within 10 ft without it");
      if (left(h, "Eyes of Night") > 0) spend(h, "Eyes of Night");
      else {
        const slot = h.slots.findIndex((n) => n > 0);
        if (slot < 0) throw new Error("no free use or spell slot left");
        h.slots[slot] = (h.slots[slot] as number) - 1;
      }
      h.turn.action = false;
      for (const o of list) o.senses = { ...o.senses, darkvision: Math.max(o.senses.darkvision, 300) };
      log(s, `${h.name} shares Eyes of Night with ${list.map((o) => o.name).join(", ")}.`, "spell");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-twilight-sanctuary") && !sanctuaryUntil(h) && enemiesOf(s, h).some((e) => e.hp > 0 && ft(e.pos, h.pos) <= 60)) return tryUse("sub-twilight-sanctuary");
    return false;
  },
  // Companions do not take Steps of Night: flying gains little in the engine's fights (no heights), so the bonus action is better spent.
};
/** Allies within 10 feet the cleric can see, without 300-foot darkvision yet. */
const eyesTargets = (s: CombatState, h: Combatant): Combatant[] =>
  s.combatants.filter((o) => o.id !== h.id && o.side === h.side && !o.dead && alive(o) && ft(o.pos, h.pos) <= 10 && canSee(s, h, o) && o.senses.darkvision < 300);

// ================================================================ Arcana Domain (SCAG p.125-126)
// Arcane Initiate (two wizard cantrips) and Arcane Mastery (four wizard spells) are choices made when the character is built.

const ABJURABLE = /celestial|elemental|fey|fiend/;
const concTag = (c: Combatant): string | undefined => c.effects.find((e) => e.startsWith("conc-slot:"));

const arcana: SubclassHooks = {
  /**
   * Spell Breaker (SCAG p.126): when the cleric restores hit points to an ally with a spell of 1st level or higher, it can also end
   * one spell on that creature of a level no higher than the slot used. The engine tracks a spell's hold on a creature through its
   * caster's concentration, so the spells that can be ended are hostile concentration spells; the level each was cast at is
   * recorded when it is cast.
   */
  afterCast(_ctx, s, h, caster, spell, info) {
    if (spell.concentration && caster.concentration?.spell === spell.name) {
      caster.effects = caster.effects.filter((e) => !e.startsWith("conc-slot:"));
      caster.effects.push(`conc-slot:${spell.name}:${info.slotLevel}`);
    }
    if (caster.id !== h.id || !hasF(h, "Spell Breaker") || spell.level < 1 || !spell.mechanics.healing || (info.slotUsed ?? 0) < 1) return;
    for (const t of info.targets) {
      if (t.id === h.id || t.side !== h.side || t.dead) continue;
      const foe = s.combatants
        .filter((o) => o.side !== t.side && o.concentration?.targets.includes(t.id))
        .map((o) => ({ o, level: Number(concTag(o)?.startsWith(`conc-slot:${o.concentration?.spell}:`) ? concTag(o)?.split(":")[2] : NaN) }))
        .filter((x) => x.level <= (info.slotUsed as number))
        .sort((a, b) => b.level - a.level)[0];
      if (!foe) continue;
      const conc = foe.o.concentration as NonNullable<Combatant["concentration"]>;
      // What the spell put on the creature ends (as Cleansing Touch does); a grapple or a fall is not the spell's.
      t.conditions = t.conditions.filter((x) => x.sourceId !== foe.o.id || x.name === "grappled" || x.name === "prone");
      for (const e of t.effects) if (e.endsWith(`@${foe.o.id}`)) t.ac -= acEffectBonus(e);
      t.effects = t.effects.filter((e) => !e.endsWith(`@${foe.o.id}`));
      if (t.flags.includes("banished")) t.flags = t.flags.filter((f) => f !== "banished");
      conc.targets = conc.targets.filter((x) => x !== t.id);
      log(s, `${h.name}'s healing breaks ${conc.spell} on ${t.name} (Spell Breaker).`, "spell");
      if (conc.targets.length === 0 && !(conc.lights?.length)) endConcentration(s, foe.o, `${foe.o.name}'s ${conc.spell} ends.`);
    }
  },
  spellDamage: potentSpellcasting,
  rows(ctx, s, h, why) {
    if (!hasF(h, "Channel Divinity: Arcane Abjuration")) return [];
    return [{ id: "sub-arcane-abjuration", name: "Channel Divinity: Arcane Abjuration", cost: "action", target: "foe", detail: `a celestial, elemental, fey or fiend within 30 ft: WIS save or turned for 1 minute${lvl(h) >= 5 ? " (banished if weak enough)" : ""} (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h), [abjureTargets(ctx, s, h).length > 0, "no celestial, elemental, fey or fiend within 30 ft"]) }];
  },
  targets(s, h, id) { return id === "sub-arcane-abjuration" ? enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e.pos, h.pos) <= 30 && seesOrHears(s, e, h)) : []; },
  /**
   * Arcane Abjuration (SCAG p.125): one celestial, elemental, fey or fiend within 30 feet that can see or hear the cleric makes a
   * Wisdom save or is turned for 1 minute or until it takes damage (as Turn Undead). From 5th level, a creature that fails and is not
   * on its plane of origin is banished instead, if its challenge rating is at or below the Destroy Undead threshold (1/2 at 5th, 1 at
   * 8th, 2 at 11th, 3 at 14th, 4 at 17th). Such creatures are treated as away from their home plane in the engine's fights; banished
   * for the full minute, they do not return.
   */
  use(ctx, s, h, id, target) {
    if (id !== "sub-arcane-abjuration") throw new Error(`unknown feature ${id}`);
    if (!target || !abjureTargets(ctx, s, h).some((t) => t.id === target.id)) throw new Error("pick a celestial, elemental, fey or fiend within 30 ft that can see or hear you");
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Arcane Abjuration against ${target.name}.`, "spell");
    if (featureSave(ctx, s, target, "wis", h.spellDc ?? 10, "Arcane Abjuration", [])) { fx(s, h, "Arcane Abjuration", "other", { target, outcome: "saved" }); return; }
    const limit = destroyUndeadCr(lvl(h));
    const cr = crValue(ctx.data.monsters.find(target.ref)?.cr ?? "30");
    if (limit > 0 && target.kind === "monster" && cr <= limit) {
      target.flags.push("banished");
      log(s, `${target.name} is banished to its home plane (Arcane Abjuration)!`, "condition");
      fx(s, h, "Arcane Abjuration", "other", { target, outcome: "killed" });
      return;
    }
    addCondition(target, { name: "frightened", sourceId: h.id, expiresRound: s.round + 10 });
    target.effects.push(`turned@${h.id}`);
    log(s, `${target.name} is turned and flees!`, "condition");
    fx(s, h, "Arcane Abjuration", "other", { target, outcome: "failed-save" });
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    if (!usable("sub-arcane-abjuration")) return false;
    const t = abjureTargets(ctx, s, h).filter((e) => !e.effects.includes(`turned@${h.id}`)).sort((a, b) => b.hp - a.hp)[0];
    return t ? tryUse("sub-arcane-abjuration", { targetId: t.id }) : false;
  },
};
const abjureTargets = (ctx: Ctx, s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e.pos, h.pos) <= 30 && ABJURABLE.test(creatureType(ctx, e)) && seesOrHears(s, e, h));

// ================================================================ Death Domain (DMG p.96-97)
// Reaper and Improved Reaper let a necromancy cantrip or spell target a second creature; the engine does not limit a spell's number
// of targets, so there is nothing to add.

/** Touch of Death (DMG p.97): extra necrotic damage equal to 5 + twice the cleric level. */
const touchAmount = (h: Combatant): number => 5 + 2 * lvl(h);

const death: SubclassHooks = {
  attackOptions: martialWeapons,
  /**
   * Touch of Death (DMG p.97): when the cleric hits a creature with a melee attack, it can spend Channel Divinity for extra necrotic
   * damage equal to 5 + twice its cleric level (a flat amount, not doubled on a critical hit). Players arm it in the features menu
   * for their next melee hit; companions use it when the target has at least half that much hit points left.
   */
  onHit(ctx, s, h, attacker, target, opt, info) {
    if (attacker.id !== h.id) return 0;
    let dealt = deathStrike(ctx, s, h, attacker, target, opt, info);
    if (!hasF(h, "Channel Divinity: Touch of Death") || !opt.melee || cd(h) <= 0 || target.dead || !hostile(h, target)) return dealt;
    const want = h.kind === "pc" ? armed(h, "tod-on") : h.kind === "companion" && target.hp >= touchAmount(h) / 2;
    if (!want) return dealt;
    spendCd(h);
    h.flags = h.flags.filter((f) => f !== "tod-on");
    log(s, `${h.name} channels divinity: Touch of Death.`, "info");
    dealt += dealDamage(ctx, s, h, target, String(touchAmount(h)), "necrotic", "Touch of Death", { halve: info.halve });
    return dealt;
  },
  // Inescapable Destruction (DMG p.97): necrotic damage from the cleric's spells and Channel Divinity ignores resistance.
  pierces(_s, h, _target, type, info) {
    if (type !== "necrotic" || info.by?.id !== h.id || !hasF(h, "Inescapable Destruction") || !info.source) return false;
    const src = info.source.toLowerCase();
    return src === "touch of death" || h.spells.some((n) => n.toLowerCase() === src);
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Channel Divinity: Touch of Death")) return [];
    return [{ id: "sub-touch-of-death", name: "Touch of Death", cost: "free", target: "none", toggle: true, on: armed(h, "tod-on"), detail: `spend Channel Divinity on your next melee hit for ${touchAmount(h)} necrotic (${cd(h)} left)`, blocked: why([cd(h) > 0 || armed(h, "tod-on"), "no Channel Divinity left"]) }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-touch-of-death") throw new Error(`unknown feature ${id}`);
    toggleFlag(s, h, "tod-on", "Touch of Death");
  },
};
const deathStrike = divineStrike(() => "necrotic");

export const moreDomains = {
  "Forge Domain": forge, "Grave Domain": grave, "Order Domain": order, "Peace Domain": peace, "Twilight Domain": twilight,
  "Arcana Domain": arcana, "Death Domain": death,
};
