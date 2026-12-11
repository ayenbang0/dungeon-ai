/**
 * The Player's Handbook oaths in a fight: Devotion (p.86), the Ancients (p.87) and Vengeance (p.88).
 */
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, addCondition, alive, canSee, conscious, distance, hasCondition, healCombatant,
  log, removeCondition,
} from "../../combat.js";
import type { Spell } from "../../../data/schema.js";
import type { Pool } from "../../featureRules.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, feet, fx, hasF, hostile, left, reacts, spend, weaponAttack, weaponOptions } from "../kit.js";
import {
  OTHERWORLDLY, auraFeet, gameData, cdRow, cdSave, cha1, dcPal, dropTag, expired, flipToggle, foesWithin, friendsWithin, glow, hears, inAura, isType, need, pay,
  payCd, poolRow, seesOrHears, setTag, spellDamage, tagged, toggleRow, turnFoes, turnUpkeep, unglow, until, wants,
} from "./common.js";

/** Foes' hit points add up to a long fight (companions spend once-per-rest transformations on those). */
export const hardFight = (s: CombatState, h: Combatant): boolean => {
  const foes = foesWithin(s, h, 1000);
  return foes.length >= 3 || foes.reduce((n, e) => n + e.hp, 0) >= 40;
};
/** Some foe is within `ft` feet plus the holder's remaining movement. */
export const foeNear = (s: CombatState, h: Combatant, ft: number): boolean => foesWithin(s, h, ft + h.turn.movement).length > 0;

// ================================================================ Oath of Devotion (PHB p.86)

/** The weapon a paladin holds for Sacred Weapon: its main-hand weapon attack. */
const heldWeapon = (h: Combatant): AttackOption | undefined => h.attacks.find((a) => a.kind === "attack" && a.weapon && !a.offHand && a.name !== "Unarmed Strike");

/**
 * Sacred Weapon (PHB p.86): for 1 minute the held weapon adds the Charisma modifier (minimum +1) to its attack rolls, sheds bright
 * light 20 ft and dim light 20 ft beyond (a torch's light), and is magical if it was not. Ends early when the paladin falls unconscious.
 */
function startSacred(s: CombatState, h: Combatant, w: AttackOption): void {
  setTag(h, "sacred", `${until(s)}:${cha1(h)}`);
  setTag(h, "sacred-weapon", w.name);
  const made = h.attacks.filter((a) => a.name === w.name && !a.magical);
  for (const a of made) a.magical = true;
  setTag(h, "sacred-made-magic", made.length > 0 ? 1 : 0);
  glow(h, "sacred", "torch");
  log(s, `${h.name}'s ${w.name} blazes with holy light (Sacred Weapon, +${cha1(h)} to hit).`, "spell");
  fx(s, h, "Sacred Weapon", "buff", { target: h, outcome: "buffed", damageType: "radiant" });
}
function endSacred(s: CombatState, h: Combatant, why: string): void {
  if (tagged(h, "sacred") === undefined) return;
  const name = tagged(h, "sacred-weapon");
  if (tagged(h, "sacred-made-magic") === "1") for (const a of h.attacks) if (a.name === name) a.magical = false;
  for (const k of ["sacred", "sacred-weapon", "sacred-made-magic"]) dropTag(h, k);
  unglow(h, "sacred");
  log(s, `${h.name}'s Sacred Weapon fades (${why}).`, "condition");
}

/**
 * Aura of Devotion (PHB p.86): while the paladin is conscious, it and friendly creatures within 10 ft (30 ft at 18th) can't be charmed.
 * Played like the engine's Aura of Courage: refreshed whenever a turn starts or ends, the aura grants an immunity entry (so
 * addCondition refuses the condition) and ends a charm already on them.
 */
function devotionAura(s: CombatState, h: Combatant): void {
  const mark = `charmed (aura of devotion@${h.id})`;
  for (const o of s.combatants) if (o.conditionImmune.includes(mark)) o.conditionImmune = o.conditionImmune.filter((x) => x !== mark);
  if (!hasF(h, "Aura of Devotion") || !conscious(h)) return;
  for (const o of friendsWithin(s, h, auraFeet(h))) {
    o.conditionImmune.push(mark);
    if (hasCondition(o, "charmed")) { removeCondition(o, "charmed"); log(s, `${o.name}'s charm breaks in ${h.name}'s Aura of Devotion.`, "condition"); }
  }
}

/**
 * Purity of Spirit (PHB p.86): always under protection from evil and good (PHB p.270): aberrations, celestials, elementals, fey,
 * fiends and undead have disadvantage on attack rolls against the paladin, and can't charm or frighten it (such a condition is ended
 * as soon as it is noticed: after the attack or spell, and at every turn's start and end).
 */
function purityStrip(s: CombatState, h: Combatant): void {
  if (!hasF(h, "Purity of Spirit") || h.dead) return;
  for (const c of [...h.conditions]) {
    if (c.name !== "charmed" && c.name !== "frightened") continue;
    const by = s.combatants.find((o) => o.id === c.sourceId);
    if (!by || !isType(by, OTHERWORLDLY)) continue;
    h.conditions = h.conditions.filter((x) => x !== c);
    log(s, `${h.name} is protected from ${by.name}: not ${c.name} (Purity of Spirit).`, "condition");
  }
}

function endNimbus(s: CombatState, h: Combatant): void {
  if (tagged(h, "nimbus") === undefined) return;
  dropTag(h, "nimbus");
  unglow(h, "nimbus");
  log(s, `${h.name}'s Holy Nimbus fades.`, "condition");
}

export const devotion: SubclassHooks = {
  // Holy Nimbus (PHB p.86): once per long rest.
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Holy Nimbus": { max: 1, per: "long" } } : {}),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Sacred Weapon")) rows.push(cdRow(h, why, "sub-sacred-weapon", "Sacred Weapon", "action", "none", `+${cha1(h)} to hit with your weapon, light, magical, 1 minute`, [heldWeapon(h) !== undefined, "no weapon in hand"], [tagged(h, "sacred") === undefined, "already active"]));
    if (hasF(h, "Channel Divinity: Turn the Unholy")) rows.push(cdRow(h, why, "sub-turn-unholy", "Turn the Unholy", "action", "none", "fiends and undead within 30 ft: Wis save or turned"));
    if (hasF(h, "Holy Nimbus")) rows.push(poolRow(h, why, "sub-holy-nimbus", "Holy Nimbus", "Holy Nimbus", "action", "sunlight 30 ft: 10 radiant to enemies starting their turn in it, 1 minute", false, [tagged(h, "nimbus") === undefined, "already active"]));
    void s;
    return rows;
  },
  use(ctx, s, h, id) {
    if (id === "sub-sacred-weapon") {
      const w = heldWeapon(h);
      need(w !== undefined, "no weapon in hand");
      need(tagged(h, "sacred") === undefined, "Sacred Weapon is already active");
      payCd(h, "action");
      startSacred(s, h, w as AttackOption);
    } else if (id === "sub-turn-unholy") {
      payCd(h, "action");
      // "Each fiend or undead that can see or hear you within 30 feet."
      turnFoes(ctx, s, h, "Turn the Unholy", (e) => isType(e, ["fiend", "undead"]), (e) => seesOrHears(s, e, h));
    } else if (id === "sub-holy-nimbus") {
      need(left(h, "Holy Nimbus") > 0, "Holy Nimbus is used; it returns on a long rest");
      need(tagged(h, "nimbus") === undefined, "Holy Nimbus is already active");
      pay(h, "action");
      spend(h, "Holy Nimbus");
      setTag(h, "nimbus", until(s));
      // Bright light in a 30-foot radius and dim light 30 feet beyond: a lantern's light.
      glow(h, "nimbus", "lantern");
      log(s, `${h.name} blazes with a Holy Nimbus!`, "spell");
      fx(s, h, "Holy Nimbus", "aura", { damageType: "radiant" });
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "sacred")) endSacred(s, h, "a minute has passed");
    if (expired(s, h, "nimbus")) endNimbus(s, h);
    h.flags = h.flags.filter((f) => !f.startsWith("nimbus-adv:"));
  },
  anyTurnStart(ctx, s, h, actor) {
    turnUpkeep(s, h, actor);
    devotionAura(s, h);
    purityStrip(s, h);
    // Holy Nimbus: an enemy that starts its turn in the bright light (30 ft) takes 10 radiant damage.
    if (tagged(h, "nimbus") !== undefined && hostile(h, actor) && alive(actor) && actor.hp > 0 && inAura(s, h, actor, 30)) dealDamage(ctx, s, h, actor, "10", "radiant", "Holy Nimbus");
  },
  anyTurnEnd(_ctx, s, h) { devotionAura(s, h); purityStrip(s, h); },
  onDrop(_ctx, s, h, victim) {
    if (victim.id !== h.id) return;
    endSacred(s, h, "falls unconscious");
    devotionAura(s, h);
  },
  toHit(_ctx, _s, h, attacker, _t, opt) {
    if (attacker.id !== h.id || !opt.weapon || opt.kind !== "attack") return 0;
    const v = tagged(h, "sacred");
    return v !== undefined && opt.name === tagged(h, "sacred-weapon") ? Number(v.split(":")[1]) : 0;
  },
  attackMods(_s, h, attacker, target) {
    if (target.id === h.id && hasF(h, "Purity of Spirit") && isType(attacker, OTHERWORLDLY)) return { dis: ["Purity of Spirit"] };
  },
  whenHit(_ctx, s, h, _a, target) { if (target.id === h.id) purityStrip(s, h); },
  afterCast(_ctx, s, h, _caster, _spell, info) { if (info.targets.some((t) => t.id === h.id)) purityStrip(s, h); },
  // Holy Nimbus: advantage on saving throws against spells cast by fiends or undead. The spell's save comes right after this hook.
  spellSave(_ctx, _s, h, caster, spell, target) {
    if (target.id !== h.id || tagged(h, "nimbus") === undefined || !isType(caster, ["fiend", "undead"])) return;
    h.flags = h.flags.filter((f) => !f.startsWith("nimbus-adv:"));
    h.flags.push(`nimbus-adv:${spell.name}`);
  },
  saveAdvantage(_s, h, c, _ab, info) {
    if (c.id !== h.id || !info.magic) return false;
    const f = h.flags.find((x) => x.startsWith("nimbus-adv:"));
    if (!f || !info.label.endsWith(`vs ${f.slice("nimbus-adv:".length)}`)) return false;
    h.flags = h.flags.filter((x) => x !== f);
    return true;
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Turn the Unholy when fiends or undead crowd in (as companions use Turn Undead).
    if (usable("sub-turn-unholy")) {
      const n = foesWithin(s, h, 30).filter((e) => isType(e, ["fiend", "undead"]));
      if ((n.length >= 2 || (n.length === 1 && (n[0] as Combatant).hp >= 15)) && tryUse("sub-turn-unholy")) return true;
    }
    if (usable("sub-holy-nimbus") && hardFight(s, h) && foesWithin(s, h, 30).length > 0 && tryUse("sub-holy-nimbus")) return true;
    // Sacred Weapon in a long fight, or while closing in on foes it can't reach this turn anyway.
    if (usable("sub-sacred-weapon") && (hardFight(s, h) || !foeNear(s, h, 5)) && tryUse("sub-sacred-weapon")) return true;
    return false;
  },
};

// ================================================================ Oath of the Ancients (PHB p.87)

/** Spells that count as the paladin's paladin spells: the class list and its oath spells (PHB p.85). */
function paladinSpell(h: Combatant, spell: Spell): boolean {
  const data = gameData();
  if (!data) return false;
  const same = (n: string): boolean => n.toLowerCase() === spell.name.toLowerCase();
  if (Object.values(data.classSpellLists["Paladin"] ?? {}).flat().some(same)) return true;
  const sub = h.sub ? data.subclasses.find(h.sub.name) : undefined;
  return sub?.grantedSpells.some((g) => g.spells.some(same)) ?? false;
}

/** The holder's own condition `name` (from a spell or Channel Divinity) that a "save to end" roll is about. */
const endSaveOf = (h: Combatant, c: Combatant, label: string): boolean => {
  const m = /save to end (\w+)/.exec(label);
  return m !== null && c.conditions.some((x) => x.name === m[1] && x.sourceId === h.id);
};

function endElder(s: CombatState, h: Combatant): void {
  if (tagged(h, "elder") === undefined) return;
  dropTag(h, "elder");
  log(s, `${h.name} returns from the form of an ancient force of nature (Elder Champion ends).`, "condition");
}

export const ancients: SubclassHooks = {
  pools: (_d, ch) => ({
    // Undying Sentinel and Elder Champion (PHB p.87): once per long rest each.
    ...(ch.level >= 15 ? { "Undying Sentinel": { max: 1, per: "long" as const } } : {}),
    ...(ch.level >= 20 ? { "Elder Champion": { max: 1, per: "long" as const } } : {}),
  }),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Nature's Wrath")) rows.push(cdRow(h, why, "sub-natures-wrath", "Nature's Wrath", "action", "foe", "a creature within 10 ft: Str or Dex save or restrained", [ancients.targets?.(s, h, "sub-natures-wrath").length !== 0, "no creature you can see within 10 ft"]));
    if (hasF(h, "Channel Divinity: Turn the Faithless")) rows.push(cdRow(h, why, "sub-turn-faithless", "Turn the Faithless", "action", "none", "fey and fiends within 30 ft: Wis save or turned"));
    if (hasF(h, "Elder Champion")) rows.push(poolRow(h, why, "sub-elder-champion", "Elder Champion", "Elder Champion", "action", "1 minute: regain 10 HP each turn, paladin spells as bonus actions, foes within 10 ft save at disadvantage", false, [tagged(h, "elder") === undefined, "already active"]));
    return rows;
  },
  targets(s, h, id) {
    if (id !== "sub-natures-wrath") return [];
    return s.combatants.filter((o) => hostile(o, h) && alive(o) && o.hp > 0 && feet(h, o) <= 10 && canSee(s, h, o));
  },
  use(ctx, s, h, id, target) {
    if (id === "sub-natures-wrath") {
      const t = target as Combatant;
      payCd(h, "action");
      // Nature's Wrath (PHB p.87): a Strength or Dexterity save (the target's choice: its better one) or restrained; it repeats the save
      // at the end of each of its turns (combat.ts endTurn), ending the effect on a success.
      const ab = t.saves.dex > t.saves.str ? "dex" : "str";
      log(s, `Spectral vines spring up and reach for ${t.name} (Nature's Wrath).`, "spell");
      const ok = cdSave(ctx, s, h, t, ab, "Nature's Wrath", ["restrained"]);
      if (!ok && addCondition(t, { name: "restrained", sourceId: h.id, saveEnd: { ability: ab, dc: dcPal(h) } })) log(s, `${t.name} is restrained by the vines.`, "condition");
      fx(s, h, "Nature's Wrath", "other", { target: t, outcome: ok ? "saved" : "failed-save" });
    } else if (id === "sub-turn-faithless") {
      payCd(h, "action");
      // "Each fey or fiend within 30 feet of you that can hear you."
      turnFoes(ctx, s, h, "Turn the Faithless", (e) => isType(e, ["fey", "fiend"]), (e) => hears(e));
    } else if (id === "sub-elder-champion") {
      need(left(h, "Elder Champion") > 0, "Elder Champion is used; it returns on a long rest");
      need(tagged(h, "elder") === undefined, "Elder Champion is already active");
      pay(h, "action");
      spend(h, "Elder Champion");
      setTag(h, "elder", until(s));
      log(s, `${h.name} takes the form of an ancient force of nature (Elder Champion)!`, "spell");
      fx(s, h, "Elder Champion", "shape");
    } else throw new Error(`unknown feature ${id}`);
  },
  anyTurnStart(_ctx, s, h, actor) { turnUpkeep(s, h, actor); },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "elder")) endElder(s, h);
    // Elder Champion: at the start of each of the paladin's turns it regains 10 hit points.
    if (tagged(h, "elder") !== undefined && !h.dead && h.hp < h.maxHp) { log(s, `${h.name} draws on the ancient green (Elder Champion).`, "heal"); healCombatant(s, h, 10); }
  },
  // Aura of Warding (PHB p.87): the paladin and friendly creatures within 10 ft (30 ft at 18th) resist damage from spells.
  resists(s, h, target, _type, info) {
    void s;
    return hasF(h, "Aura of Warding") && !h.dead && target.side === h.side && distance(h.pos, target.pos) <= auraFeet(h) && spellDamage(info);
  },
  // Undying Sentinel (PHB p.87): reduced to 0 hit points and not killed outright, the paladin drops to 1 instead, once per long rest.
  shrugOff(_ctx, s, h) {
    if (!hasF(h, "Undying Sentinel") || left(h, "Undying Sentinel") < 1) return false;
    spend(h, "Undying Sentinel");
    h.hp = 1;
    log(s, `${h.name} refuses to fall and stays at 1 HP (Undying Sentinel)!`, "heal");
    return true;
  },
  // Elder Champion: paladin spells with a casting time of 1 action are cast as a bonus action.
  castKind(_s, h, spell, kind) {
    if (kind !== "action" || tagged(h, "elder") === undefined || !/^1 action/i.test(spell.castingTime.trim())) return kind;
    return paladinSpell(h, spell) ? "bonus" : kind;
  },
  // Elder Champion: enemies within 10 ft have disadvantage on saves against the paladin's paladin spells and Channel Divinity options.
  spellSave(_ctx, _s, h, caster, spell, target) {
    if (caster.id !== h.id || tagged(h, "elder") === undefined || !hostile(h, target) || distance(h.pos, target.pos) > 10) return;
    return paladinSpell(h, spell) ? { disadvantage: true } : undefined;
  },
  saveDisadvantage(_s, h, c, _ab, info) {
    // Repeated saves against the paladin's own effects (Nature's Wrath vines, a paladin spell's condition).
    return tagged(h, "elder") !== undefined && hostile(h, c) && distance(h.pos, c.pos) <= 10 && endSaveOf(h, c, info.label);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-elder-champion") && hardFight(s, h) && foesWithin(s, h, 60).length > 0 && tryUse("sub-elder-champion")) return true;
    if (usable("sub-turn-faithless")) {
      const n = foesWithin(s, h, 30).filter((e) => isType(e, ["fey", "fiend"]));
      if ((n.length >= 2 || (n.length === 1 && (n[0] as Combatant).hp >= 15)) && tryUse("sub-turn-faithless")) return true;
    }
    // Nature's Wrath on a sturdy foe next to it that is not held yet.
    if (usable("sub-natures-wrath")) {
      const t = (ancients.targets?.(s, h, "sub-natures-wrath") ?? []).filter((e) => !hasCondition(e, "restrained") && e.hp >= 20).sort((a, b) => b.hp - a.hp)[0];
      if (t && tryUse("sub-natures-wrath", { targetId: t.id })) return true;
    }
    return false;
  },
};

// ================================================================ Oath of Vengeance (PHB p.88)

/** The creature under the paladin's Vow of Enmity ("vow:<until>:<id>"). */
const vowTarget = (h: Combatant): string | undefined => tagged(h, "vow")?.split(":")[1];
function endVow(s: CombatState, h: Combatant, why: string): void {
  if (tagged(h, "vow") === undefined) return;
  dropTag(h, "vow");
  log(s, `${h.name}'s Vow of Enmity ends (${why}).`, "condition");
}

/**
 * Abjure Enemy (PHB p.88): frightened with speed 0 ("f"), or speed halved on a success ("h"), for 1 minute or until the creature takes
 * damage. Speeds are lowered on the combatant itself (so Dash gains nothing) and the amounts taken are given back when it ends:
 * "abjured:<mode>:<until>:<walk>:<fly>:<swim>@<paladin>".
 */
function abjure(s: CombatState, h: Combatant, t: Combatant, mode: "f" | "h"): void {
  const cut = (v: number): number => (mode === "f" ? v : v - Math.floor(v / 2));
  const d = [cut(t.speed), cut(t.flySpeed), cut(t.swimSpeed)];
  t.speed -= d[0] as number; t.flySpeed -= d[1] as number; t.swimSpeed -= d[2] as number;
  t.turn.movement = Math.min(t.turn.movement, mode === "f" ? 0 : t.turn.movement);
  setTag(t, "abjured", `${mode}:${until(s)}:${d.join(":")}`, h);
}
function endAbjure(s: CombatState, h: Combatant, t: Combatant, why: string): void {
  const v = tagged(t, "abjured", h);
  if (v === undefined) return;
  const [mode, , w, f, sw] = v.split(":");
  t.speed += Number(w); t.flySpeed += Number(f); t.swimSpeed += Number(sw);
  dropTag(t, "abjured", h);
  if (mode === "f" && tagged(t, "menaced", h) === undefined) t.conditions = t.conditions.filter((x) => !(x.name === "frightened" && x.sourceId === h.id));
  log(s, `${t.name} is free of ${h.name}'s Abjure Enemy (${why}).`, "condition");
}

/**
 * Avenging Angel's aura of menace (PHB p.88): the first time in a battle an enemy enters the 30-foot aura or starts its turn there, it
 * makes a Wisdom save or is frightened of the paladin for 1 minute or until it takes damage; attacks against it have advantage.
 * Checked when it starts its turn there, before it attacks from inside, and when it ends its turn there.
 */
function menace(ctx: Ctx, s: CombatState, h: Combatant, e: Combatant): boolean {
  if (tagged(h, "angel") === undefined || !hostile(h, e) || !alive(e) || e.hp <= 0 || distance(h.pos, e.pos) > 30) return false;
  const seen = `angel-met:${e.id}`;
  if (h.flags.includes(seen)) return false;
  h.flags.push(seen);
  if (e.conditionImmune.some((x) => x.includes("frightened"))) return false;
  const ok = cdSave(ctx, s, h, e, "wis", "Avenging Angel's menace", ["frightened"]);
  if (ok || !addCondition(e, { name: "frightened", sourceId: h.id })) return false;
  setTag(e, "menaced", until(s), h);
  log(s, `${e.name} is frightened of ${h.name} (Avenging Angel).`, "condition");
  return true;
}
function endMenace(s: CombatState, h: Combatant, e: Combatant, why: string): void {
  if (tagged(e, "menaced", h) === undefined) return;
  dropTag(e, "menaced", h);
  if (tagged(e, "abjured", h)?.startsWith("f") !== true) e.conditions = e.conditions.filter((x) => !(x.name === "frightened" && x.sourceId === h.id));
  log(s, `${e.name} is no longer frightened of ${h.name} (${why}).`, "condition");
}

/** Soul of Vengeance (PHB p.88): the vow's target made an attack; the paladin answers with a melee weapon attack as a reaction. */
function soulOfVengeance(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant): void {
  if (!hasF(h, "Soul of Vengeance") || vowTarget(h) !== attacker.id || !reacts(h) || !alive(attacker) || attacker.hp <= 0 || s.over) return;
  if (weaponOptions(s, h, attacker, (o) => o.melee && feet(h, attacker) <= o.reach).length === 0) return;
  if (!wants(h, "soul-vengeance", true, () => true)) return;
  h.turn.reaction = false;
  log(s, `${h.name} strikes back at ${attacker.name} (Soul of Vengeance).`, "info");
  weaponAttack(ctx, s, h, attacker, (o) => o.melee && feet(h, attacker) <= o.reach);
}

export const vengeance: SubclassHooks = {
  pools: (_d, ch): Record<string, Pool> => (ch.level >= 20 ? { "Avenging Angel": { max: 1, per: "long" } } : {}),
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Channel Divinity: Abjure Enemy")) rows.push(cdRow(h, why, "sub-abjure-enemy", "Abjure Enemy", "action", "foe", "a creature within 60 ft: Wis save or frightened with speed 0, else speed halved", [vengeance.targets?.(s, h, "sub-abjure-enemy").length !== 0, "no creature you can see within 60 ft"]));
    if (hasF(h, "Channel Divinity: Vow of Enmity")) rows.push(cdRow(h, why, "sub-vow-enmity", "Vow of Enmity", "bonus", "foe", "advantage on attacks against a creature within 10 ft for 1 minute", [vengeance.targets?.(s, h, "sub-vow-enmity").length !== 0, "no creature you can see within 10 ft"]));
    if (hasF(h, "Soul of Vengeance")) rows.push(toggleRow(h, "soul-vengeance", "Soul of Vengeance (auto)", "reaction: melee attack when your vowed foe attacks", true));
    if (hasF(h, "Avenging Angel")) rows.push(poolRow(h, why, "sub-avenging-angel", "Avenging Angel", "Avenging Angel", "action", "1 hour: fly 60 ft, 30-ft aura of menace", false, [tagged(h, "angel") === undefined, "already active"]));
    return rows;
  },
  targets(s, h, id) {
    const ft = id === "sub-abjure-enemy" ? 60 : id === "sub-vow-enmity" ? 10 : -1;
    return s.combatants.filter((o) => o.id !== h.id && hostile(o, h) && alive(o) && o.hp > 0 && feet(h, o) <= ft && canSee(s, h, o));
  },
  use(ctx, s, h, id, target) {
    if (id === "sub-auto-soul-vengeance") { flipToggle(s, h, "soul-vengeance", true, "Soul of Vengeance"); return; }
    if (id === "sub-abjure-enemy") {
      const t = target as Combatant;
      payCd(h, "action");
      log(s, `${h.name} denounces ${t.name} (Abjure Enemy).`, "spell");
      // A creature immune to being frightened makes no save and is unaffected; fiends and undead save with disadvantage.
      if (t.conditionImmune.some((x) => x.includes("frightened"))) { log(s, `${t.name} cannot be frightened and is unaffected.`, "info"); return; }
      endAbjure(s, h, t, "abjured anew");
      const ok = cdSave(ctx, s, h, t, "wis", "Abjure Enemy", ["frightened"], { dis: isType(t, ["fiend", "undead"]) });
      if (ok) { abjure(s, h, t, "h"); log(s, `${t.name}'s speed is halved.`, "condition"); }
      else if (addCondition(t, { name: "frightened", sourceId: h.id })) { abjure(s, h, t, "f"); log(s, `${t.name} is frightened and rooted in place.`, "condition"); }
      fx(s, h, "Abjure Enemy", "other", { target: t, outcome: ok ? "saved" : "failed-save" });
    } else if (id === "sub-vow-enmity") {
      const t = target as Combatant;
      payCd(h, "bonus");
      setTag(h, "vow", `${until(s)}:${t.id}`);
      log(s, `${h.name} swears a Vow of Enmity against ${t.name}.`, "spell");
      fx(s, h, "Vow of Enmity", "other", { target: t, outcome: "hit" });
    } else if (id === "sub-avenging-angel") {
      need(left(h, "Avenging Angel") > 0, "Avenging Angel is used; it returns on a long rest");
      need(tagged(h, "angel") === undefined, "Avenging Angel is already active");
      pay(h, "action");
      spend(h, "Avenging Angel");
      // 1 hour (600 rounds): spectral wings with a flying speed of 60 feet, and the aura of menace.
      setTag(h, "angel", until(s, 600));
      setTag(h, "angel-fly", `${h.flySpeed}:${h.flying ? 1 : 0}`);
      h.flySpeed = Math.max(60, h.flySpeed);
      h.flying = true;
      log(s, `${h.name} unfurls spectral wings (Avenging Angel)!`, "spell");
      // Enemies already in the aura meet it when they start their turn there (or attack from it).
      fx(s, h, "Avenging Angel", "shape");
    } else throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) {
    if (expired(s, h, "vow")) endVow(s, h, "a minute has passed");
    for (const o of s.combatants) {
      if (expiredAbjure(s, o, h)) endAbjure(s, h, o, "a minute has passed");
      if (expired(s, o, "menaced", h)) endMenace(s, h, o, "a minute has passed");
    }
    if (expired(s, h, "angel")) {
      const [fly, flying] = (tagged(h, "angel-fly") ?? "0:0").split(":");
      h.flySpeed = Number(fly); h.flying = flying === "1";
      dropTag(h, "angel"); dropTag(h, "angel-fly");
      log(s, `${h.name}'s wings fade (Avenging Angel ends).`, "condition");
    }
  },
  anyTurnStart(ctx, s, h, actor) {
    // A frightened abjured creature whose fear ended some other way (Aura of Courage on its side, a spell) keeps only its speed penalty's end.
    const v = tagged(actor, "abjured", h);
    if (v?.startsWith("f") && !actor.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id)) endAbjure(s, h, actor, "no longer frightened");
    if (tagged(actor, "menaced", h) !== undefined && !actor.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id)) dropTag(actor, "menaced", h);
    menace(ctx, s, h, actor);
  },
  anyTurnEnd(ctx, s, h, actor) { menace(ctx, s, h, actor); },
  // An enemy that moved into the aura meets it before its attack: frightened now, it attacks with disadvantage (PHB p.290).
  beforeRoll(ctx, s, h, attacker, _t, _o, m) { if (menace(ctx, s, h, attacker)) { m.disadvantage = true; m.reasons.push("-frightened"); } },
  attackMods(_s, h, attacker, target) {
    const adv: string[] = [];
    if (attacker.id === h.id && vowTarget(h) === target.id) adv.push("Vow of Enmity");
    if (tagged(target, "menaced", h) !== undefined && target.conditions.some((x) => x.name === "frightened" && x.sourceId === h.id)) adv.push("frightened by the Avenging Angel");
    return adv.length > 0 ? { adv } : undefined;
  },
  afterDamage(_ctx, s, h, target) {
    if (tagged(target, "abjured", h) !== undefined) endAbjure(s, h, target, "took damage");
    if (tagged(target, "menaced", h) !== undefined) endMenace(s, h, target, "took damage");
  },
  onDrop(_ctx, s, h, victim) { if (vowTarget(h) === victim.id) endVow(s, h, `${victim.name} dropped`); },
  whenHit(ctx, s, h, attacker) { soulOfVengeance(ctx, s, h, attacker); },
  onMiss(ctx, s, h, attacker) { soulOfVengeance(ctx, s, h, attacker); },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-avenging-angel") && foesWithin(s, h, 60).length > 0 && hardFight(s, h) && tryUse("sub-avenging-angel")) return true;
    // Vow of Enmity (a bonus action) on the toughest foe already within 10 ft, before attacking.
    if (usable("sub-vow-enmity") && tagged(h, "vow") === undefined) {
      const t = (vengeance.targets?.(s, h, "sub-vow-enmity") ?? []).filter((e) => e.hp >= 15).sort((a, b) => b.hp - a.hp)[0];
      if (t) tryUse("sub-vow-enmity", { targetId: t.id });
    }
    // Abjure Enemy pins a dangerous foe that is still out of reach.
    if (usable("sub-abjure-enemy") && !foeNear(s, h, 5)) {
      const t = (vengeance.targets?.(s, h, "sub-abjure-enemy") ?? []).filter((e) => e.hp >= 40 && tagged(e, "abjured", h) === undefined).sort((a, b) => b.hp - a.hp)[0];
      if (t && tryUse("sub-abjure-enemy", { targetId: t.id })) return true;
    }
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-vow-enmity") || tagged(h, "vow") !== undefined) return;
    const t = (vengeance.targets?.(s, h, "sub-vow-enmity") ?? []).filter((e) => e.hp >= 15).sort((a, b) => b.hp - a.hp)[0];
    if (t) tryUse("sub-vow-enmity", { targetId: t.id });
  },
};

/** The abjure tag keeps its "until" second: "abjured:<mode>:<until>:...". */
function expiredAbjure(s: CombatState, o: Combatant, h: Combatant): boolean {
  const v = tagged(o, "abjured", h);
  return v !== undefined && s.round > Number(v.split(":")[1]);
}

