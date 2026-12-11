/**
 * The Player's Handbook domains in a fight: Knowledge, Life, Light, Nature, Tempest, Trickery and War (PHB p.59-63).
 * Page numbers are cited at each feature. Divine Strike, Potent Spellcasting and martial-weapon proficiency come from common.ts.
 */
import type { Combatant, CombatState, Ctx } from "../../combat.js";
import {
  addCondition, alive, canSee, coverFor, creatureType, endConcentration, enemiesOf, hasCondition, healCombatant, lightField, log, pushAway,
} from "../../combat.js";
import { type Pos, areaCells, hasLineOfSight, perceives, posKey } from "../../environment.js";
import type { FeatureRow } from "../../features.js";
import type { Spell } from "../../../data/schema.js";
import { roll } from "../../dice.js";
import type { SubclassHooks } from "../hooks.js";
import { addTag, dealDamage, featureSave, fx, hasF, hostile, left, lvl, reacts, spend, weaponAttack, weaponTargets } from "../kit.js";
import {
  allowed, armed, bestType, cd, cellsBeside, divineStrike, dropLight, freeCell, ft, martialWeapons, potentSpellcasting,
  poolIf, spendCd, syncLight, toggleFlag, wisUses,
} from "./common.js";

const actionOk = (h: Combatant): [boolean, string] => [h.turn.action, "no action left"];
const bonusOk = (h: Combatant): [boolean, string] => [h.turn.bonus, "no bonus action left"];
const cdOk = (h: Combatant): [boolean, string] => [cd(h) > 0, "no Channel Divinity left; it returns on a short rest"];

// ================================================================ Knowledge Domain (PHB p.59-60)
// Blessings of Knowledge, Knowledge of the Ages and Visions of the Past work outside a fight. Read Thoughts' only fight use is a free
// Suggestion, which the engine resolves only as narration, so it is left to the game master.

const knowledge: SubclassHooks = { spellDamage: potentSpellcasting };

// ================================================================ Life Domain (PHB p.60)

/**
 * Preserve Life (PHB p.60): hit points equal to five times the cleric level, divided among creatures within 30 feet, none raised
 * above half its hit point maximum; not undead or constructs. The hit points go to the worst-off first (lowest share of maximum).
 */
function preservePlan(ctx: Ctx, s: CombatState, h: Combatant): { c: Combatant; amount: number }[] {
  let pool = 5 * lvl(h);
  const out: { c: Combatant; amount: number }[] = [];
  const cands = s.combatants
    .filter((o) => o.side === h.side && alive(o) && ft(o.pos, h.pos) <= 30 && !/undead|construct/.test(creatureType(ctx, o)) && Math.max(0, o.hp) < Math.floor(o.maxHp / 2))
    .sort((a, b) => Math.max(0, a.hp) / a.maxHp - Math.max(0, b.hp) / b.maxHp);
  for (const c of cands) {
    if (pool <= 0) break;
    const amount = Math.min(pool, Math.floor(c.maxHp / 2) - Math.max(0, c.hp));
    if (amount <= 0) continue;
    out.push({ c, amount });
    pool -= amount;
  }
  return out;
}

const life: SubclassHooks = {
  // Disciple of Life (PHB p.60): a spell of 1st level or higher that restores hit points restores 2 + the spell's level more.
  // Supreme Healing (PHB p.60): dice the cleric rolls to restore hit points with a spell use their highest number.
  healing(_ctx, _s, h, caster, spell, _target, slotLevel) {
    if (caster.id !== h.id) return;
    return { add: hasF(h, "Disciple of Life") && spell.level >= 1 ? 2 + slotLevel : 0, max: hasF(h, "Supreme Healing") };
  },
  // Blessed Healer (PHB p.60): a spell of 1st level or higher that restores hit points to another creature also heals the cleric
  // for 2 + the spell's level.
  afterCast(_ctx, s, h, caster, spell, info) {
    if (caster.id !== h.id || !hasF(h, "Blessed Healer") || spell.level < 1 || !spell.mechanics.healing) return;
    if (!info.targets.some((t) => t.id !== h.id && !t.dead)) return;
    log(s, `${h.name} is healed in turn (Blessed Healer).`, "heal");
    healCombatant(s, h, 2 + info.slotLevel);
  },
  onHit: divineStrike(() => "radiant"),
  rows(ctx, s, h, why) {
    if (!hasF(h, "Channel Divinity: Preserve Life")) return [];
    const plan = preservePlan(ctx, s, h);
    return [{
      id: "sub-preserve-life", name: "Channel Divinity: Preserve Life", cost: "action", target: "none",
      detail: `share ${5 * lvl(h)} HP among creatures within 30 ft, none above half their maximum (${cd(h)} left)`,
      blocked: why(actionOk(h), cdOk(h), [plan.length > 0, "no one within 30 ft is below half their hit points"]),
    }];
  },
  use(ctx, s, h, id) {
    if (id !== "sub-preserve-life") throw new Error(`unknown feature ${id}`);
    const plan = preservePlan(ctx, s, h);
    if (plan.length === 0) throw new Error("no one within 30 ft is below half their hit points");
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Preserve Life.`, "heal");
    for (const p of plan) healCombatant(s, p.c, p.amount);
    fx(s, h, "Preserve Life", "heal", { impacts: plan.map((p) => ({ pos: { ...p.c.pos }, outcome: "healed" as const })) });
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    if (!usable("sub-preserve-life")) return false;
    const plan = preservePlan(ctx, s, h);
    const total = plan.reduce((a, p) => a + p.amount, 0);
    // Worth an action when someone is down or the healing is substantial.
    if (plan.some((p) => p.c.hp <= 0) || total >= Math.min(5 * lvl(h), 20)) return tryUse("sub-preserve-life");
    return false;
  },
};

// ================================================================ Light Domain (PHB p.60-61)

const corona = (h: Combatant): number => Number(h.effects.find((e) => e.startsWith("corona:"))?.slice(7) ?? 0);
const coronaLight = (h: Combatant): string => `corona-of-light:${h.id}`;
function endCorona(s: CombatState, h: Combatant, why: string): void {
  h.effects = h.effects.filter((e) => !e.startsWith("corona:"));
  dropLight(s, coronaLight(h));
  log(s, `${h.name}'s Corona of Light fades${why ? ` (${why})` : ""}.`, "spell");
}
/** Corona of Light (PHB p.61): bright light in a 60-foot radius and dim light 30 feet beyond, moving with the cleric. */
function keepCorona(s: CombatState, h: Combatant): void {
  if (!corona(h)) return;
  if (h.dead) { endCorona(s, h, ""); return; }
  syncLight(s, coronaLight(h), h, 60, 90);
}
const dealsFireOrRadiant = (spell: Spell): boolean => (spell.mechanics.damage ?? []).some((d) => /fire|radiant/.test(String(d.type).toLowerCase()));

/** Radiance of the Dawn (PHB p.61): hostile creatures within 30 ft without total cover. */
const dawnTargets = (s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && ft(e.pos, h.pos) <= 30 && coverFor(s, h.pos, e) !== "total");

const light: SubclassHooks = {
  pools: (data, ch) => poolIf(data, ch, "Warding Flare", "Warding Flare", wisUses(ch), "long"),
  // Bonus Cantrip (PHB p.60): the light cantrip.
  spells: () => ["Light"],
  /**
   * Warding Flare (PHB p.61): when a creature within 30 feet that the cleric can see attacks it, its reaction imposes disadvantage on
   * the roll; a creature that can't be blinded is immune. Improved Flare (6th) also covers attacks on others. Uses: Wisdom modifier
   * (minimum 1) per long rest. Used when the roll is not already at disadvantage; for someone else only when that creature is at half
   * its hit points or less, to keep uses for the cleric.
   */
  beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
    if (!hasF(h, "Warding Flare") || left(h, "Warding Flare") <= 0 || !reacts(h) || !allowed(h, "warding-flare") || !hostile(h, attacker) || m.disadvantage) return;
    const self = target.id === h.id;
    if (!self && !(hasF(h, "Improved Flare") && target.side === h.side && target.hp <= target.maxHp / 2)) return;
    if (ft(h.pos, attacker.pos) > 30 || !canSee(s, h, attacker) || attacker.conditionImmune.some((x) => x.includes("blinded"))) return;
    spend(h, "Warding Flare");
    h.turn.reaction = false;
    m.disadvantage = true;
    m.reasons.push(`-${h.name}'s Warding Flare`);
    log(s, `${h.name} flares with divine light before ${attacker.name} (Warding Flare).`, "info");
    fx(s, h, "Warding Flare", "defend", { target: attacker, outcome: "saved" });
  },
  // Corona of Light (PHB p.61): enemies in its bright light have disadvantage on saves against spells that deal fire or radiant damage.
  spellSave(_ctx, s, h, _caster, spell, target) {
    if (!corona(h) || h.dead || !hostile(h, target) || !dealsFireOrRadiant(spell)) return;
    if (ft(h.pos, target.pos) <= 60 && hasLineOfSight(s.env, h.pos, target.pos)) return { disadvantage: true };
  },
  spellDamage: potentSpellcasting,
  attackMods(s, h) { keepCorona(s, h); },
  anyTurnStart(_ctx, s, h) { keepCorona(s, h); },
  anyTurnEnd(_ctx, s, h) { keepCorona(s, h); },
  turnStart(_ctx, s, h) {
    // One minute: it ends at the start of the cleric's turn ten rounds later.
    if (corona(h) && s.round >= corona(h)) endCorona(s, h, "a minute has passed");
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Radiance of the Dawn")) {
      rows.push({
        id: "sub-radiance-of-the-dawn", name: "Channel Divinity: Radiance of the Dawn", cost: "action", target: "none",
        detail: `hostile creatures within 30 ft: CON save, 2d10+${lvl(h)} radiant (half on a success); dispels magical darkness (${cd(h)} left)`,
        blocked: why(actionOk(h), cdOk(h)),
      });
    }
    if (hasF(h, "Corona of Light")) {
      const on = corona(h) > 0;
      rows.push({
        id: on ? "sub-corona-off" : "sub-corona-on", name: on ? "Dismiss Corona of Light" : "Corona of Light", cost: "action", target: "none",
        detail: on ? "end the aura of sunlight" : "1 minute: bright light 60 ft; enemies in it save at disadvantage against fire and radiant spells",
        blocked: why(actionOk(h)),
      });
    }
    if (hasF(h, "Warding Flare")) rows.push({ id: "sub-react-warding-flare", name: "Warding Flare (reaction)", cost: "free", target: "none", toggle: true, on: allowed(h, "warding-flare"), detail: `impose disadvantage on an attack on you${hasF(h, "Improved Flare") ? " or a bloodied ally" : ""} (${left(h, "Warding Flare")} left)`, blocked: why() });
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-react-warding-flare") { toggleFlag(s, h, "off:warding-flare", "Warding Flare"); return; }
    if (id === "sub-corona-on" || id === "sub-corona-off") {
      h.turn.action = false;
      if (id === "sub-corona-off") { endCorona(s, h, "dismissed"); return; }
      addTag(h, `corona:${s.round + 10}`);
      keepCorona(s, h);
      log(s, `${h.name} blazes with an aura of sunlight (Corona of Light).`, "spell");
      fx(s, h, "Corona of Light", "aura", { damageType: "radiant" });
      return;
    }
    if (id !== "sub-radiance-of-the-dawn") throw new Error(`unknown feature ${id}`);
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Radiance of the Dawn.`, "spell");
    // Magical darkness within 30 feet is dispelled; a Darkness spell ends with it.
    for (const l of [...s.env.lights].filter((x) => x.magicalDarkness && ft(x.pos, h.pos) <= 30 + x.dimFeet)) {
      const owner = s.combatants.find((o) => o.concentration?.lights?.includes(l.id));
      if (owner) endConcentration(s, owner, `${owner.name}'s ${owner.concentration?.spell ?? "darkness"} is dispelled by the dawn.`);
      dropLight(s, l.id);
    }
    const foes = dawnTargets(s, h);
    const r = roll("2d10", ctx.rng);
    const full = r.total + lvl(h);
    log(s, `Radiance of the Dawn: ${r.rolls.join("+")} + ${lvl(h)} = ${full} radiant.`, "damage", [{ kind: "damage", label: "Radiance of the Dawn radiant", sides: 10, dice: [...r.rolls], kept: [...r.rolls], modifier: lvl(h), total: full, outcome: "info" }]);
    for (const e of foes) {
      const ok = featureSave(ctx, s, e, "con", h.spellDc ?? 10, "Radiance of the Dawn", ["radiant"]);
      dealDamage(ctx, s, h, e, String(ok ? Math.floor(full / 2) : full), "radiant", "Radiance of the Dawn");
    }
    fx(s, h, "Radiance of the Dawn", "aura", { damageType: "radiant" });
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    const foes = dawnTargets(s, h).filter((e) => e.hp > 0);
    const dark = s.env.lights.some((x) => x.magicalDarkness && ft(x.pos, h.pos) <= 30 + x.dimFeet);
    if (usable("sub-radiance-of-the-dawn") && (foes.length >= 2 || dark || foes.some((e) => e.hp >= 2 * (11 + lvl(h))))) return tryUse("sub-radiance-of-the-dawn");
    if (usable("sub-corona-on") && corona(h) === 0 && enemiesOf(s, h).filter((e) => e.hp > 0 && ft(e.pos, h.pos) <= 60).length >= 2) return tryUse("sub-corona-on");
    return false;
  },
};

// ================================================================ Nature Domain (PHB p.61-62)
// Acolyte of Nature (a druid cantrip and a skill) and the heavy armor proficiency are choices made when the character is built.
// Master of Nature (17th) commands charmed beasts and plants, which the engine cannot direct, so it is left to the game master.

const charmTag = (h: Combatant): string => `charm-animals@${h.id}`;
const ELEMENTS = ["acid", "cold", "fire", "lightning", "thunder"];

const nature: SubclassHooks = {
  /**
   * Dampen Elements (PHB p.62): when the cleric or a creature within 30 feet takes acid, cold, fire, lightning or thunder damage, its
   * reaction grants resistance against that instance. Used for the cleric's side only.
   */
  resists(s, h, target, type, info) {
    if (!hasF(h, "Dampen Elements") || info.carried || !ELEMENTS.includes(type) || target.side !== h.side || !alive(target) || target.dead) return false;
    if (!reacts(h) || !allowed(h, "dampen-elements") || ft(h.pos, target.pos) > 30) return false;
    h.turn.reaction = false;
    log(s, `${h.name} dampens the ${type} for ${target.name} (Dampen Elements).`, "info");
    return true;
  },
  onHit: divineStrike((_h, target) => bestType(target, ["cold", "fire", "lightning"])),
  // Charm Animals and Plants ends when the charmed creature takes damage.
  damageTaken(_ctx, s, h, target, amount) {
    if (amount > 0 && target.effects.includes(charmTag(h))) {
      target.effects = target.effects.filter((e) => e !== charmTag(h));
      target.conditions = target.conditions.filter((x) => !(x.name === "charmed" && x.sourceId === `${h.id}:charm-animals`));
      log(s, `${target.name} is no longer charmed (it took damage).`, "condition");
    }
    return amount;
  },
  anyTurnEnd(_ctx, s, h, actor) {
    // The charm lasts 1 minute; the condition's own expiry ends it, and its tag goes with it.
    if (actor.effects.includes(charmTag(h)) && !actor.conditions.some((x) => x.name === "charmed" && x.sourceId === `${h.id}:charm-animals`)) actor.effects = actor.effects.filter((e) => e !== charmTag(h));
    void s;
  },
  rows(ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Charm Animals and Plants")) rows.push({
      id: "sub-charm-animals", name: "Channel Divinity: Charm Animals and Plants", cost: "action", target: "none",
      detail: `beasts and plants within 30 ft that see you: WIS save or charmed for 1 minute (${cd(h)} left)`,
      blocked: why(actionOk(h), cdOk(h), [charmable(ctx, s, h).length > 0, "no beast or plant within 30 ft can see you"]),
    });
    if (hasF(h, "Dampen Elements")) rows.push({ id: "sub-react-dampen", name: "Dampen Elements (reaction)", cost: "free", target: "none", toggle: true, on: allowed(h, "dampen-elements"), detail: "give an ally within 30 ft resistance to an instance of acid, cold, fire, lightning or thunder damage", blocked: why() });
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-react-dampen") { toggleFlag(s, h, "off:dampen-elements", "Dampen Elements"); return; }
    if (id !== "sub-charm-animals") throw new Error(`unknown feature ${id}`);
    const list = charmable(ctx, s, h);
    spendCd(h);
    h.turn.action = false;
    log(s, `${h.name} channels divinity: Charm Animals and Plants.`, "spell");
    for (const e of list) {
      if (featureSave(ctx, s, e, "wis", h.spellDc ?? 10, "Charm Animals and Plants", ["charmed"])) continue;
      if (addCondition(e, { name: "charmed", sourceId: `${h.id}:charm-animals`, expiresRound: s.round + 10 })) { addTag(e, charmTag(h)); log(s, `${e.name} is charmed by ${h.name}.`, "condition"); }
    }
    fx(s, h, "Charm Animals and Plants", "aura");
  },
  // Companions do not spend Channel Divinity on the charm: the engine's creatures do not yet act on being charmed.
};
/** Beasts and plants (not on the cleric's side) within 30 feet that can see the cleric. */
const charmable = (ctx: Ctx, s: CombatState, h: Combatant): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(e.pos, h.pos) <= 30 && /beast|plant/.test(creatureType(ctx, e)) && canSee(s, e, h));

// ================================================================ Tempest Domain (PHB p.62)
// Bonus Proficiencies: martial weapons (common.ts); heavy armor changes nothing in the engine's fights.

const OUTDOORS = ["forest", "street", "open"];
const LARGE_OR_SMALLER = ["tiny", "small", "medium", "large"];

/**
 * Destructive Wrath (PHB p.62): when the cleric rolls lightning or thunder damage it may spend Channel Divinity to deal maximum
 * damage instead. Players arm it in the features menu (it is spent on the next such roll); companions use it on spells of 1st level
 * or higher. One use covers every damage roll of one spell (the "dw-now" flag lasts until the cast resolves).
 */
function destructiveWrath(s: CombatState, h: Combatant, spell?: Spell): boolean {
  if (!hasF(h, "Channel Divinity: Destructive Wrath")) return false;
  if (h.flags.includes("dw-now")) return true;
  if (cd(h) <= 0) return false;
  const want = h.kind === "pc" ? armed(h, "dw-on") : h.kind === "companion" && (spell?.level ?? 0) >= 1;
  if (!want) return false;
  spendCd(h);
  h.flags = h.flags.filter((f) => f !== "dw-on");
  if (spell) h.flags.push("dw-now");
  log(s, `${h.name} channels divinity: Destructive Wrath (maximum damage).`, "info");
  return true;
}

const tempest: SubclassHooks = {
  attackOptions: martialWeapons,
  pools: (data, ch) => poolIf(data, ch, "Wrath of the Storm", "Wrath of the Storm", wisUses(ch), "long"),
  /**
   * Wrath of the Storm (PHB p.62): when a creature within 5 feet that the cleric can see hits it with an attack, its reaction forces a
   * Dexterity save (spell save DC): 2d8 lightning or thunder damage (the one the attacker resists less), half on a success.
   */
  whenHit(ctx, s, h, attacker, target) {
    if (target.id !== h.id || !hasF(h, "Wrath of the Storm") || left(h, "Wrath of the Storm") <= 0 || !reacts(h) || !allowed(h, "wrath-of-the-storm")) return;
    if (!hostile(h, attacker) || !alive(attacker) || attacker.dead || ft(h.pos, attacker.pos) > 5 || !canSee(s, h, attacker)) return;
    spend(h, "Wrath of the Storm");
    h.turn.reaction = false;
    const type = bestType(attacker, ["lightning", "thunder"]);
    log(s, `${h.name} rebukes ${attacker.name} with the storm (Wrath of the Storm).`, "info");
    const ok = featureSave(ctx, s, attacker, "dex", h.spellDc ?? 10, "Wrath of the Storm", [type]);
    dealDamage(ctx, s, h, attacker, "2d8", type, "Wrath of the Storm", { halve: ok, max: destructiveWrath(s, h) });
  },
  spellMaxDamage(_ctx, s, h, caster, spell, type) {
    return caster.id === h.id && (type === "lightning" || type === "thunder") && destructiveWrath(s, h, spell);
  },
  afterCast(_ctx, _s, h, caster) { if (caster.id === h.id) h.flags = h.flags.filter((f) => f !== "dw-now"); },
  // Thunderbolt Strike (PHB p.62): lightning damage the cleric deals to a Large or smaller creature can push it up to 10 feet away.
  afterDamage(_ctx, s, h, target, dealt, type, info) {
    if (info.by?.id !== h.id || type !== "lightning" || dealt <= 0 || !hasF(h, "Thunderbolt Strike") || !allowed(h, "thunderbolt-strike")) return;
    if (!hostile(h, target) || !alive(target) || target.dead || !LARGE_OR_SMALLER.includes(target.size.toLowerCase())) return;
    const moved = pushAway(s, h.pos, target, 10);
    if (moved > 0) log(s, `${target.name} is hurled ${moved} ft away (Thunderbolt Strike).`, "move");
  },
  onHit: divineStrike(() => "thunder", { max: (_ctx, s, h) => destructiveWrath(s, h) }),
  // Stormborn (PHB p.62): a flying speed equal to the walking speed when not underground or indoors.
  anyTurnStart(_ctx, s, h) {
    if (!hasF(h, "Stormborn") || h.wildShape) return;
    if (OUTDOORS.includes(s.env.theme)) { h.flySpeed = Math.max(h.flySpeed, h.speed); h.flying = true; }
  },
  rows(_ctx, _s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Destructive Wrath")) rows.push({ id: "sub-destructive-wrath", name: "Destructive Wrath", cost: "free", target: "none", toggle: true, on: armed(h, "dw-on"), detail: `spend Channel Divinity to maximize your next lightning or thunder damage roll (${cd(h)} left)`, blocked: why([cd(h) > 0 || armed(h, "dw-on"), "no Channel Divinity left"]) });
    if (hasF(h, "Wrath of the Storm")) rows.push({ id: "sub-react-wrath", name: "Wrath of the Storm (reaction)", cost: "free", target: "none", toggle: true, on: allowed(h, "wrath-of-the-storm"), detail: `when hit from within 5 ft: DEX save or 2d8 lightning/thunder (${left(h, "Wrath of the Storm")} left)`, blocked: why() });
    if (hasF(h, "Thunderbolt Strike")) rows.push({ id: "sub-thunderbolt", name: "Thunderbolt Strike", cost: "free", target: "none", toggle: true, on: allowed(h, "thunderbolt-strike"), detail: "push a Large or smaller foe 10 ft when you deal lightning damage to it", blocked: why() });
    return rows;
  },
  use(_ctx, s, h, id) {
    if (id === "sub-destructive-wrath") { toggleFlag(s, h, "dw-on", "Destructive Wrath"); return; }
    if (id === "sub-react-wrath") { toggleFlag(s, h, "off:wrath-of-the-storm", "Wrath of the Storm"); return; }
    if (id === "sub-thunderbolt") { toggleFlag(s, h, "off:thunderbolt-strike", "Thunderbolt Strike"); return; }
    throw new Error(`unknown feature ${id}`);
  },
};

// ================================================================ Trickery Domain (PHB p.62-63)
// Blessing of the Trickster helps an ally's Stealth for an hour, outside a fight. Invoke Duplicity's "cast spells as though you were in
// the illusion's space" needs spell origins the engine does not have; its advantage and movement are wired.

const DUP = "Invoke Duplicity";
function dupState(h: Combatant): { until: number; at: Pos[] } | undefined {
  const t = h.effects.find((e) => e.startsWith("duplicity:"));
  if (!t || h.concentration?.spell !== DUP) return undefined;
  const [, until, cells] = t.split(":") as [string, string, string];
  return { until: Number(until), at: cells.split("|").filter(Boolean).map((p) => { const [x, y] = p.split(",").map(Number); return { x: x as number, y: y as number }; }) };
}
function setDup(h: Combatant, until: number, at: Pos[]): void {
  h.effects = h.effects.filter((e) => !e.startsWith("duplicity:"));
  h.effects.push(`duplicity:${until}:${at.map(posKey).join("|")}`);
}
function endDup(s: CombatState, h: Combatant, why: string): void {
  h.effects = h.effects.filter((e) => !e.startsWith("duplicity:"));
  if (h.concentration?.spell === DUP) endConcentration(s, h, `${h.name}'s illusory duplicate vanishes${why ? ` (${why})` : ""}.`);
}
/** `t` can see an illusion standing at `p`. */
function seesPoint(s: CombatState, t: Combatant, p: Pos): boolean {
  return perceives(s.env, lightField(s), { pos: t.pos, senses: t.senses, blinded: hasCondition(t, "blinded") || hasCondition(t, "unconscious") || t.hp <= 0, seesInvisible: false }, { pos: p, invisible: false, flying: false }).sight !== "unseen";
}
const visibleFree = (s: CombatState, h: Combatant, p: Pos, taken: Pos[] = []): boolean =>
  freeCell(s, p) && hasLineOfSight(s.env, h.pos, p) && !taken.some((q) => q.x === p.x && q.y === p.y);
const CLOAK = (h: Combatant): string => `${h.id}:cloak-of-shadows`;
function endCloak(s: CombatState, h: Combatant): void {
  if (!h.conditions.some((x) => x.sourceId === CLOAK(h))) return;
  h.conditions = h.conditions.filter((x) => x.sourceId !== CLOAK(h));
  log(s, `${h.name} steps out of the shadows.`, "condition");
}

const trickery: SubclassHooks = {
  /**
   * Invoke Duplicity (PHB p.63): with the cleric and its illusion both within 5 feet of a creature that can see the illusion, the
   * cleric has advantage on attack rolls against that creature.
   */
  attackMods(s, h, attacker, target) {
    if (attacker.id !== h.id) return;
    const d = dupState(h);
    if (!d || ft(h.pos, target.pos) > 5) return;
    if (d.at.some((p) => ft(p, target.pos) <= 5 && seesPoint(s, target, p))) return { adv: ["illusory duplicate"] };
  },
  // Cloak of Shadows (PHB p.63): the invisibility ends when the cleric attacks or casts a spell (the attack itself still benefits).
  beforeRoll(_ctx, s, h, attacker) { if (attacker.id === h.id) endCloak(s, h); },
  afterCast(_ctx, s, h, caster) { if (caster.id === h.id) endCloak(s, h); },
  turnStart(_ctx, s, h) {
    if (h.effects.some((e) => e.startsWith("duplicity:")) && h.concentration?.spell !== DUP) h.effects = h.effects.filter((e) => !e.startsWith("duplicity:"));
    const d = dupState(h);
    if (d && s.round >= d.until) endDup(s, h, "a minute has passed");
  },
  onHit: divineStrike(() => "poison"),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    const d = dupState(h);
    if (hasF(h, "Channel Divinity: Invoke Duplicity")) {
      rows.push({ id: "sub-duplicity", name: "Channel Divinity: Invoke Duplicity", cost: "action", target: "point", detail: `an illusion of you${hasF(h, "Improved Duplicity") ? " (four)" : ""} within 30 ft for 1 minute (concentration): advantage on attacks against creatures next to you both (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h)) });
      if (d) rows.push({ id: "sub-duplicity-move", name: "Move illusory duplicate", cost: "bonus", target: "point", detail: "move a duplicate up to 30 ft (within 120 ft of you)", blocked: why(bonusOk(h)) });
    }
    if (hasF(h, "Channel Divinity: Cloak of Shadows")) rows.push({ id: "sub-cloak-of-shadows", name: "Channel Divinity: Cloak of Shadows", cost: "action", target: "none", detail: `invisible until the end of your next turn, or until you attack or cast (${cd(h)} left)`, blocked: why(actionOk(h), cdOk(h)) });
    void s;
    return rows;
  },
  use(_ctx, s, h, id, _t, aim) {
    if (id === "sub-cloak-of-shadows") {
      spendCd(h);
      h.turn.action = false;
      // Invisible until the end of the cleric's next turn: the condition expires at the end of its turn next round.
      addCondition(h, { name: "invisible", sourceId: CLOAK(h), expiresRound: s.round + 1 });
      log(s, `${h.name} fades into the shadows (Cloak of Shadows).`, "condition");
      fx(s, h, "Cloak of Shadows", "buff", { target: h, outcome: "buffed" });
      return;
    }
    const p = aim.point;
    if (!p) throw new Error("pick a space for the illusion");
    if (id === "sub-duplicity") {
      if (ft(h.pos, p) > 30) throw new Error("the illusion must appear within 30 ft");
      if (!visibleFree(s, h, p)) throw new Error("the illusion needs an unoccupied space you can see");
      const at: Pos[] = [p];
      // Improved Duplicity (PHB p.63): up to four duplicates; the others appear in the nearest free spaces around the chosen one.
      if (hasF(h, "Improved Duplicity")) {
        const near = areaCells(s.env, "sphere", p, p, 10).filter((q) => ft(q, h.pos) <= 30 && visibleFree(s, h, q, at)).sort((a, b) => ft(a, p) - ft(b, p));
        at.push(...near.slice(0, 3));
      }
      spendCd(h);
      h.turn.action = false;
      if (h.concentration) endConcentration(s, h);
      h.concentration = { spell: DUP, targets: [] };
      setDup(h, s.round + 10, at);
      log(s, `${h.name} channels divinity: ${at.length > 1 ? `${at.length} illusory duplicates appear` : "an illusory duplicate appears"} (Invoke Duplicity).`, "spell");
      fx(s, h, "Invoke Duplicity", "buff");
      return;
    }
    if (id === "sub-duplicity-move") {
      const d = dupState(h);
      if (!d) throw new Error("no illusion to move");
      if (ft(h.pos, p) > 120) throw new Error("the illusion must stay within 120 ft of you");
      if (!visibleFree(s, h, p, d.at)) throw new Error("the illusion needs an unoccupied space you can see");
      const which = d.at.map((q, i) => ({ q, i })).filter(({ q }) => ft(q, p) <= 30).sort((a, b) => ft(a.q, p) - ft(b.q, p))[0];
      if (!which) throw new Error("no illusion is within 30 ft of that space");
      d.at[which.i] = p;
      h.turn.bonus = false;
      setDup(h, d.until, d.at);
      log(s, `${h.name}'s illusory duplicate glides to a new spot.`, "move");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // A long fight against a sturdy foe already next to the cleric: put the illusion beside it.
    if (!usable("sub-duplicity") || h.concentration) return false;
    const foe = enemiesOf(s, h).filter((e) => e.hp >= 20 && ft(e.pos, h.pos) <= 5).sort((a, b) => b.hp - a.hp)[0];
    if (!foe) return false;
    const spot = cellsBeside(s, foe.pos, h.pos).find((p) => ft(p, h.pos) <= 30 && hasLineOfSight(s.env, h.pos, p) && seesPoint(s, foe, p));
    return spot ? tryUse("sub-duplicity", { point: spot }) : false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    const d = dupState(h);
    if (!d || !usable("sub-duplicity-move")) return;
    const foes = enemiesOf(s, h).filter((e) => e.hp > 0 && ft(e.pos, h.pos) <= 5);
    if (foes.length === 0 || foes.some((f) => d.at.some((p) => ft(p, f.pos) <= 5))) return;
    const foe = foes[0] as Combatant;
    const spot = cellsBeside(s, foe.pos, h.pos).find((p) => d.at.some((q) => ft(q, p) <= 30) && ft(p, h.pos) <= 120 && hasLineOfSight(s.env, h.pos, p) && seesPoint(s, foe, p));
    if (spot) tryUse("sub-duplicity-move", { point: spot });
  },
};

// ================================================================ War Domain (PHB p.63)
// Bonus Proficiencies: martial weapons (common.ts); heavy armor changes nothing in the engine's fights.

/** The +10 of Guided Strike / War God's Blessing turns this miss into a hit (a natural 1 always misses). */
const tenTurnsIt = (r: { d20: number; total: number; ac: number; hit: boolean }): boolean => !r.hit && r.d20 !== 1 && r.total + 10 >= r.ac;

/** The attack is a weapon attack whose damage counts as "from a nonmagical weapon" (Avatar of Battle): an attack option of the dealer. */
export function fromNonmagicalAttack(info: { magical?: boolean; source?: string; by?: Combatant }): boolean {
  if (info.magical || !info.by || !info.source) return false;
  return info.by.attacks.some((a) => a.kind === "attack" && a.name === info.source && !a.magical);
}

const war: SubclassHooks = {
  attackOptions: martialWeapons,
  pools: (data, ch) => poolIf(data, ch, "War Priest", "War Priest", wisUses(ch), "long"),
  /**
   * Guided Strike (PHB p.63): after seeing its own attack roll, the cleric may spend Channel Divinity for +10. War God's Blessing
   * (6th): its reaction and Channel Divinity give +10 to the attack roll of a creature within 30 feet. Both are used only when the +10
   * turns a miss into a hit; players switch each on in the features menu.
   */
  afterRoll(_ctx, s, h, attacker, target, _opt, r) {
    if (cd(h) <= 0 || !hostile(attacker, target) || !tenTurnsIt(r)) return;
    if (attacker.id === h.id) {
      if (!hasF(h, "Channel Divinity: Guided Strike") || (h.kind === "pc" && !armed(h, "guided-on")) || h.kind === "monster") return;
      spendCd(h);
      log(s, `${h.name} channels divinity: Guided Strike (+10).`, "info");
      return { add: 10 };
    }
    if (!hasF(h, "Channel Divinity: War God's Blessing") || attacker.side !== h.side || !reacts(h) || ft(h.pos, attacker.pos) > 30) return;
    if ((h.kind === "pc" && !armed(h, "wgb-on")) || h.kind === "monster") return;
    spendCd(h);
    h.turn.reaction = false;
    log(s, `${h.name} channels divinity: War God's Blessing (+10 to ${attacker.name}'s attack).`, "info");
    return { add: 10 };
  },
  onHit: divineStrike((_h, _t, opt) => (opt.damage[0]?.type ?? "bludgeoning").toLowerCase(), { magical: (opt) => opt.magical }),
  // Avatar of Battle (PHB p.63): resistance to bludgeoning, piercing and slashing damage from nonmagical weapons.
  resists(_s, h, target, type, info) {
    return target.id === h.id && hasF(h, "Avatar of Battle") && ["bludgeoning", "piercing", "slashing"].includes(type) && fromNonmagicalAttack(info);
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "War Priest")) rows.push({ id: "sub-war-priest", name: "War Priest", cost: "bonus", target: "foe", detail: `one weapon attack after the Attack action (${left(h, "War Priest")} left)`, blocked: why(bonusOk(h), [h.flags.includes("turn:attacked"), "take the Attack action first"], [left(h, "War Priest") > 0, "none left; they return on a long rest"], [weaponTargets(s, h).length > 0, "no foe within reach"]) });
    if (hasF(h, "Channel Divinity: Guided Strike")) rows.push({ id: "sub-guided-strike", name: "Guided Strike", cost: "free", target: "none", toggle: true, on: armed(h, "guided-on"), detail: `when on: spend Channel Divinity for +10 when it turns your miss into a hit (${cd(h)} left)`, blocked: why() });
    if (hasF(h, "Channel Divinity: War God's Blessing")) rows.push({ id: "sub-war-gods-blessing", name: "War God's Blessing (reaction)", cost: "free", target: "none", toggle: true, on: armed(h, "wgb-on"), detail: "when on: +10 to an ally's attack within 30 ft when it turns a miss into a hit (Channel Divinity)", blocked: why() });
    return rows;
  },
  targets(s, h, id) { return id === "sub-war-priest" ? weaponTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id === "sub-guided-strike") { toggleFlag(s, h, "guided-on", "Guided Strike"); return; }
    if (id === "sub-war-gods-blessing") { toggleFlag(s, h, "wgb-on", "War God's Blessing"); return; }
    if (id !== "sub-war-priest") throw new Error(`unknown feature ${id}`);
    if (!target) throw new Error("War Priest needs a target");
    spend(h, "War Priest");
    h.turn.bonus = false;
    log(s, `${h.name} strikes again (War Priest).`, "info");
    weaponAttack(ctx, s, h, target);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-war-priest")) return;
    const t = weaponTargets(s, h).filter((e) => e.hp > 0).sort((a, b) => a.hp - b.hp)[0];
    if (t) tryUse("sub-war-priest", { targetId: t.id });
  },
};

export const phbDomains = {
  "Knowledge Domain": knowledge, "Life Domain": life, "Light Domain": light, "Nature Domain": nature, "Tempest Domain": tempest,
  "Trickery Domain": trickery, "War Domain": war,
};
