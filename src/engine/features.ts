/**
 * Class and race features used as combat actions: Second Wind, Action Surge, Rage, Reckless Attack, Cunning Action, Martial Arts,
 * Flurry of Blows, Patient Defense, Step of the Wind, Stunning Strike, Divine Smite, Lay on Hands, Turn Undead, Bardic Inspiration,
 * two-weapon fighting, Font of Magic and the dragonborn Breath Weapon; Wild Shape and its circle features come from wildshape.ts. One job: say which of these a combatant can use right now
 * (and why not), and carry one out under the same action economy as everything else.
 *
 * Numbers follow the class text in the books: Second Wind 1d10 + fighter level; Rage lasts 1 minute and its damage bonus comes from
 * the Barbarian table; Lay on Hands is a pool of 5 x paladin level; Turn Undead is a Wisdom save against the cleric's spell DC
 * within 30 feet, Destroy Undead destroys undead of CR 1/2, 1, 2, 3, 4 at cleric levels 5, 8, 11, 14, 17; Font of Magic makes a
 * 1st-5th level slot for 2/3/5/6/7 sorcery points.
 */
import { useSaveAbility } from "./abilities.js";
import {
  type Combatant, type CombatState, type Ctx, addCondition, addFlag, alive, assertTurn, byId, canSee, conscious, effectiveSpeed,
  enemiesOf, healCombatant, hasCondition, hide, isIncapacitated, isRaging, log, removeCondition, resolveAttack, rollSave, attackBlockedReason, endConcentration,
} from "./combat.js";
import { crValue } from "./tables.js";
import { roll } from "./dice.js";
import type { Pos } from "./environment.js";
import { areaCells } from "./environment.js";
import { type AbilityFxCategory, type FxImpact, emitFx } from "./fx.js";
import { hashSeed } from "./rng.js";
import { aiWildShapeAfter, aiWildShapeBefore, featureTargetsArrow, useWildShapeFeature, wildShapeRows } from "./wildshape.js";
import { aiOptionBonus, aiOptionFeint, breakShadows, optionFeatureRows, optionFeatureTargets, useOptionFeature } from "./classCombat.js";
import { aiClassFeatures, classFeatureRows, classFeatureTargets, useClassFeature } from "./classFeatureCombat.js";

const need = (cond: boolean, msg: string): void => { if (!cond) throw new Error(msg); };

// Rage start and end reach the Barbarian subclass module (subclass/barbarian.ts).
import { subRageEnd, subRageStart } from "./subclass/index.js";
import { subAiAfter, subAiBefore, subFlurry, subRows, subTargets, subUse } from "./subclass/index.js";
export type FeatureCost = "action" | "bonus" | "free";
/** "beast": the player picks a form (wildshape.ts beastOptions). */
export type FeatureTarget = "none" | "ally" | "foe" | "point" | "beast";

export interface FeatureRow {
  id: string;
  name: string;
  cost: FeatureCost;
  target: FeatureTarget;
  /** What it does, in a few words, with uses left. */
  detail: string;
  /** Why it cannot be used now (undefined when it can). */
  blocked?: string;
  /** Toggles show their state ("on"/"off"). */
  toggle?: boolean;
  on?: boolean;
}

const left = (c: Combatant, pool: string): number => c.uses[`feat:${pool}`] ?? 0;
const has = (c: Combatant, pool: string): boolean => c.uses[`feat:${pool}`] !== undefined;
const spend = (c: Combatant, pool: string, n = 1): void => {
  need(left(c, pool) >= n, `${c.name} has no ${pool} left`);
  c.uses[`feat:${pool}`] = left(c, pool) - n;
};
const tagValue = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
const unarmed = (c: Combatant) => c.attacks.find((a) => a.name === "Unarmed Strike");
const offHand = (c: Combatant) => c.attacks.find((a) => a.offHand);

/** Sorcery-point cost of creating a spell slot of each level (1st to 5th). */
export const FONT_SLOT_COST = [2, 3, 5, 6, 7] as const;
/** Highest undead CR that Destroy Undead destroys at a cleric level (0 below 5th level). */
export function destroyUndeadCr(level: number): number {
  return level >= 17 ? 4 : level >= 14 ? 3 : level >= 11 ? 2 : level >= 8 ? 1 : level >= 5 ? 0.5 : 0;
}

/** Every feature action the combatant has, with the reason any is unusable right now. Empty for monsters. */
export function featureRows(ctx: Ctx, s: CombatState, c: Combatant): FeatureRow[] {
  if (c.kind === "monster") return [];
  const rows: FeatureRow[] = [];
  const t = c.turn;
  const incap = isIncapacitated(c);
  const why = (...checks: [boolean, string][]): string | undefined => (incap ? "incapacitated" : checks.find(([ok]) => !ok)?.[1]);
  const actionOk: [boolean, string] = [t.action, "no action left"];
  const bonusOk: [boolean, string] = [t.bonus, "no bonus action left"];
  const foesNear = (reach: number): boolean => enemiesOf(s, c).some((e) => alive(e) && attackBlockedReason(s, c, e, { ...(unarmed(c) as NonNullable<ReturnType<typeof unarmed>>), reach }) === null);

  if (has(c, "Second Wind")) rows.push({ id: "second-wind", name: "Second Wind", cost: "bonus", target: "none", detail: `heal 1d10+${c.level} (${left(c, "Second Wind")} left)`, blocked: why(bonusOk, [left(c, "Second Wind") > 0, "used; returns on a rest"], [c.hp < c.maxHp, "already at full HP"]) });
  if (has(c, "Action Surge")) rows.push({ id: "action-surge", name: "Action Surge", cost: "free", target: "none", detail: `one more action this turn (${left(c, "Action Surge")} left)`, blocked: why([!t.action, "use your action first"], [!c.flags.includes("turn:surged"), "once per turn"], [left(c, "Action Surge") > 0, "used; returns on a rest"]) });
  if (has(c, "Rage")) {
    if (isRaging(c)) rows.push({ id: "end-rage", name: "End Rage", cost: "bonus", target: "none", detail: "stop raging", blocked: why(bonusOk) });
    else rows.push({ id: "rage", name: "Rage", cost: "bonus", target: "none", detail: `+${tagValue(c, "rage-dmg:") ?? 2} Str melee damage, resist weapon damage, adv. Str checks/saves (${left(c, "Rage")} left)`, blocked: why(bonusOk, [left(c, "Rage") > 0, "no rages left; they return on a long rest"], [!c.effects.includes("heavy-armor"), "not in heavy armor"]) });
  }
  if (c.effects.includes("can-reckless")) rows.push({ id: "reckless", name: "Reckless Attack", cost: "free", target: "none", detail: "adv. on Str melee attacks this turn; attacks on you have adv. until your next turn", blocked: why([!c.flags.includes("turn:attacked"), "decide before your first attack"], [!c.effects.includes("reckless"), "already reckless"]) });
  if (offHand(c)) rows.push({ id: "off-hand", name: `Off-hand attack (${(offHand(c) as { name: string }).name.replace(" (off hand)", "")})`, cost: "bonus", target: "foe", detail: "attack with the light weapon in your other hand", blocked: why(bonusOk, [c.flags.includes("turn:attacked"), "take the Attack action first"]) });
  if (c.effects.includes("cunning-action")) {
    rows.push({ id: "cunning-dash", name: "Cunning Action: Dash", cost: "bonus", target: "none", detail: "double your movement", blocked: why(bonusOk) });
    rows.push({ id: "cunning-disengage", name: "Cunning Action: Disengage", cost: "bonus", target: "none", detail: "move without opportunity attacks", blocked: why(bonusOk) });
    rows.push({ id: "cunning-hide", name: "Cunning Action: Hide", cost: "bonus", target: "none", detail: "Stealth check to hide", blocked: why(bonusOk) });
  }
  if (tagValue(c, "martial-arts:")) {
    rows.push({ id: "martial-arts", name: "Martial Arts strike", cost: "bonus", target: "foe", detail: "one unarmed strike", blocked: why(bonusOk, [c.flags.includes("turn:monk-attacked"), "attack with an unarmed strike or monk weapon first"], [foesNear(5), "no foe within reach"]) });
    if (has(c, "Ki")) {
      const ki = left(c, "Ki");
      rows.push({ id: "flurry", name: "Flurry of Blows", cost: "bonus", target: "foe", detail: `two unarmed strikes, 1 ki (${ki} ki)`, blocked: why(bonusOk, [c.flags.includes("turn:attacked"), "take the Attack action first"], [ki >= 1, "no ki left"], [foesNear(5), "no foe within reach"]) });
      rows.push({ id: "patient-defense", name: "Patient Defense", cost: "bonus", target: "none", detail: "Dodge, 1 ki", blocked: why(bonusOk, [ki >= 1, "no ki left"]) });
      rows.push({ id: "step-dash", name: "Step of the Wind: Dash", cost: "bonus", target: "none", detail: "Dash, 1 ki", blocked: why(bonusOk, [ki >= 1, "no ki left"]) });
      rows.push({ id: "step-disengage", name: "Step of the Wind: Disengage", cost: "bonus", target: "none", detail: "Disengage, 1 ki", blocked: why(bonusOk, [ki >= 1, "no ki left"]) });
      if (c.effects.includes("stunning-strike")) rows.push({ id: "stunning-strike", name: "Stunning Strike", cost: "free", target: "none", toggle: true, on: c.flags.includes("stun-on"), detail: "on a melee hit spend 1 ki: Con save or stunned", blocked: why() });
    }
  }
  if (c.effects.includes("divine-smite")) rows.push({ id: "divine-smite", name: "Divine Smite", cost: "free", target: "none", toggle: true, on: c.flags.includes("smite-on"), detail: `on a melee hit spend your lowest slot for radiant damage (${c.slots.reduce((a, b) => a + b, 0)} slots)`, blocked: why() });
  if (has(c, "Lay on Hands")) rows.push({ id: "lay-on-hands", name: "Lay on Hands", cost: "action", target: "ally", detail: `restore HP from a pool (${left(c, "Lay on Hands")} left)`, blocked: why(actionOk, [left(c, "Lay on Hands") > 0, "pool empty; refills on a long rest"]) });
  if (has(c, "Channel Divinity") && c.effects.includes("turn-undead")) rows.push({ id: "turn-undead", name: "Turn Undead", cost: "action", target: "none", detail: `undead within 30 ft: Wis save or flee (${left(c, "Channel Divinity")} left)`, blocked: why(actionOk, [left(c, "Channel Divinity") > 0, "used; returns on a rest"]) });
  const die = tagValue(c, "inspire:");
  if (die && has(c, "Bardic Inspiration")) rows.push({ id: "bardic-inspiration", name: "Bardic Inspiration", cost: "bonus", target: "ally", detail: `give an ally a ${die} (${left(c, "Bardic Inspiration")} left)`, blocked: why(bonusOk, [left(c, "Bardic Inspiration") > 0, "none left"]) });
  if (has(c, "Sorcery Points")) {
    const sp = left(c, "Sorcery Points");
    FONT_SLOT_COST.forEach((cost, i) => {
      if (i + 1 > Math.max(1, Math.ceil(c.level / 2))) return;
      rows.push({ id: `font-slot-${i + 1}`, name: `Font of Magic: make a level ${i + 1} slot`, cost: "bonus", target: "none", detail: `${cost} sorcery points (${sp} left)`, blocked: why(bonusOk, [sp >= cost, "not enough sorcery points"]) });
    });
    c.slots.forEach((n, i) => {
      if (n <= 0 || i > 4) return;
      rows.push({ id: `font-points-${i + 1}`, name: `Font of Magic: level ${i + 1} slot to points`, cost: "bonus", target: "none", detail: `+${i + 1} sorcery points`, blocked: why(bonusOk) });
    });
  }
  const breath = c.attacks.find((a) => a.name === "Breath Weapon");
  if (breath) {
    const n = c.uses["limited:Breath Weapon"] ?? 0;
    rows.push({ id: "breath-weapon", name: "Breath Weapon", cost: "action", target: "point", detail: `${breath.damage[0]?.dice} ${breath.damage[0]?.type}, ${breath.save?.shape} ${breath.save?.areaFeet} ft, DC ${breath.save?.dc} ${breath.save?.ability.toUpperCase()} (${n} left)`, blocked: why(actionOk, [n > 0, "used; returns on a rest"]) });
  }
  rows.push(...wildShapeRows(ctx, s, c, why));
  // Eldritch Smite, Repelling Blast, Grasp of Hadar, Battle Master maneuvers (classCombat.ts).
  rows.push(...optionFeatureRows(s, c, why));
  // Countercharm, Empty Body, Stillness of Mind, Cleansing Touch, Stroke of Luck, Flash of Genius (classFeatureCombat.ts).
  rows.push(...classFeatureRows(s, c, why));
  // Subclass actions (Channel Divinity options, Wrath of the Storm, Psionic Power...): subclass/*.ts.
  rows.push(...subRows(ctx, s, c, why));
  return rows;
}


/** Creatures a targeted feature can be used on right now (allies for healing/inspiration, foes in reach for strikes). */
export function featureTargets(s: CombatState, c: Combatant, id: string): Combatant[] {
  const near = (o: Combatant, feet: number): boolean => Math.max(Math.abs(o.pos.x - c.pos.x), Math.abs(o.pos.y - c.pos.y)) * 5 <= feet;
  switch (id) {
    case "lay-on-hands": return s.combatants.filter((o) => o.side === c.side && !o.dead && (o.id === c.id || near(o, 5)) && (o.hp < o.maxHp || hasCondition(o, "poisoned")));
    case "bardic-inspiration": return s.combatants.filter((o) => o.side === c.side && o.id !== c.id && conscious(o) && near(o, 60) && !o.effects.some((e) => e.startsWith("inspired:")));
    case "off-hand": { const o = offHand(c); return o ? enemiesOf(s, c).filter((e) => alive(e) && attackBlockedReason(s, c, e, o) === null) : []; }
    case "martial-arts": case "flurry": { const u = unarmed(c); return u ? enemiesOf(s, c).filter((e) => alive(e) && attackBlockedReason(s, c, e, u) === null) : []; }
    case "starry-arrow": return featureTargetsArrow(s, c);
    default: return id.startsWith("opt-") ? optionFeatureTargets(s, c, id) : id.startsWith("feat-") ? classFeatureTargets(s, c, id) : id.startsWith("sub-") ? subTargets(s, c, id) : [];
  }
}

/** Uses feature `id` for `c` (aimed at `targetId` or `point` where the feature needs one). Throws when it is not usable now. */
export function useFeature(ctx: Ctx, s: CombatState, c: Combatant, id: string, aim: { targetId?: string; point?: Pos; beast?: string } = {}): void {
  assertTurn(s, c);
  const row = featureRows(ctx, s, c).find((r) => r.id === id);
  need(row !== undefined, `${c.name} cannot use ${id}`);
  const r = row as FeatureRow;
  need(r.blocked === undefined, `${r.name}: ${r.blocked}`);
  if (r.target === "ally" || r.target === "foe") need(aim.targetId !== undefined && featureTargets(s, c, id).some((t) => t.id === aim.targetId), `${r.name} needs a target in range`);
  const pay = (): void => { if (r.cost === "action") c.turn.action = false; else if (r.cost === "bonus") c.turn.bonus = false; };
  const target = aim.targetId ? byId(s, aim.targetId) : undefined;
  // One with Shadows (XGtE p.57) ends when the warlock takes an action.
  if (r.cost === "action") breakShadows(s, c, "acts");
  switch (id) {
    case "second-wind": {
      spend(c, "Second Wind"); pay();
      const h = roll("1d10", ctx.rng);
      log(s, `${c.name} catches a Second Wind.`, "heal", [{ kind: "damage", label: "Second Wind", sides: 10, dice: [...h.rolls], kept: [...h.rolls], modifier: c.level, total: h.total + c.level, outcome: "info" }]);
      healCombatant(s, c, h.total + c.level);
      emitClassFx(s, c, "Second Wind", "heal", { target: c, outcome: "healed" });
      return;
    }
    case "action-surge":
      spend(c, "Action Surge"); c.turn.action = true; addFlag(c, "turn:surged");
      log(s, `${c.name} surges into action (Action Surge).`, "info");
      emitClassFx(s, c, "Action Surge", "buff");
      return;
    case "rage": {
      spend(c, "Rage"); pay();
      const bonus = Number(tagValue(c, "rage-dmg:") ?? 2);
      c.effects.push(`rage:${bonus}`, `rage-until:${s.round + 9}`);
      if (c.concentration) endConcentration(s, c);
      log(s, `${c.name} flies into a rage!`, "condition");
      emitClassFx(s, c, "Rage", "rage");
      // "When you rage" subclass features (Frenzy, Storm Aura, Wild Surge, Form of the Beast...): subclass/barbarian.ts.
      subRageStart(ctx, s, c);
      return;
    }
    case "end-rage":
      pay();
      c.effects = c.effects.filter((e) => !(e === "rage" || e.startsWith("rage:") || e.startsWith("rage-until:")));
      log(s, `${c.name} calms down.`, "condition");
      // What lasts until the rage ends (subclass/barbarian.ts).
      subRageEnd(s, c);
      return;
    case "reckless": c.effects.push("reckless"); log(s, `${c.name} attacks recklessly.`, "info"); emitClassFx(s, c, "Reckless Attack", "buff"); return;
    case "off-hand": { pay(); resolveAttack(ctx, s, c, target as Combatant, offHand(c) as NonNullable<ReturnType<typeof offHand>>); return; }
    case "cunning-dash": case "step-dash": {
      if (id === "step-dash") spend(c, "Ki");
      pay(); c.turn.movement += effectiveSpeed(c); log(s, `${c.name} dashes (${r.name}).`, "move"); emitClassFx(s, c, r.name, "move"); return;
    }
    case "cunning-disengage": case "step-disengage": {
      if (id === "step-disengage") spend(c, "Ki");
      pay(); c.turn.disengaged = true; log(s, `${c.name} disengages (${r.name}).`, "move"); emitClassFx(s, c, r.name, "move"); return;
    }
    case "cunning-hide": hide(ctx, s, c, { bonusAction: true }); return;
    case "martial-arts": {
      pay();
      // The bonus strike carries the "martial-arts-strike" flag, so subclass features can tell it from the Attack action (Agile Parry,
      // subclass/monk/kensei.ts).
      addFlag(c, "martial-arts-strike");
      try { resolveAttack(ctx, s, c, target as Combatant, unarmed(c) as NonNullable<ReturnType<typeof unarmed>>); } finally { c.flags = c.flags.filter((f) => f !== "martial-arts-strike"); }
      return;
    }
    case "flurry": {
      spend(c, "Ki"); pay();
      log(s, `${c.name} unleashes a Flurry of Blows (1 ki).`, "info");
      const u = unarmed(c) as NonNullable<ReturnType<typeof unarmed>>;
      // The strikes carry the "flurry" flag for subclass riders (Open Hand Technique, Hand of Harm); a subclass may change the flurry
      // or make the strikes itself (Drunken Technique, Intoxicated Frenzy: subclass/monk.ts).
      addFlag(c, "flurry");
      try {
        if (!subFlurry(ctx, s, c, target)) for (let i = 0; i < 2; i++) {
          const t = target && alive(target) && attackBlockedReason(s, c, target, u) === null ? target : featureTargets(s, c, "flurry")[0];
          if (!t || s.over) break;
          resolveAttack(ctx, s, c, t, u);
        }
      } finally { c.flags = c.flags.filter((f) => f !== "flurry"); }
      return;
    }
    case "patient-defense": spend(c, "Ki"); pay(); c.turn.dodging = true; log(s, `${c.name} takes a defensive stance (Patient Defense).`, "info"); emitClassFx(s, c, "Patient Defense", "defend"); return;
    case "stunning-strike": toggleFlag(c, "stun-on"); log(s, `Stunning Strike ${c.flags.includes("stun-on") ? "on" : "off"}.`, "system"); return;
    case "divine-smite": toggleFlag(c, "smite-on"); log(s, `Divine Smite ${c.flags.includes("smite-on") ? "on" : "off"}.`, "system"); return;
    case "lay-on-hands": {
      const t = target as Combatant;
      pay();
      if (t.hp >= t.maxHp && hasCondition(t, "poisoned") && left(c, "Lay on Hands") >= 5) {
        spend(c, "Lay on Hands", 5); removeCondition(t, "poisoned");
        log(s, `${c.name} lays hands on ${t.name} and purges the poison.`, "heal");
        emitClassFx(s, c, "Lay on Hands", "heal", { target: t, outcome: "healed", damageType: "radiant" });
        return;
      }
      const amount = Math.min(left(c, "Lay on Hands"), t.maxHp - Math.max(0, t.hp));
      spend(c, "Lay on Hands", amount);
      log(s, `${c.name} lays hands on ${t.name}.`, "heal");
      healCombatant(s, t, amount);
      emitClassFx(s, c, "Lay on Hands", "heal", { target: t, outcome: "healed", damageType: "radiant" });
      return;
    }
    case "turn-undead": {
      spend(c, "Channel Divinity"); pay();
      const dc = c.spellDc ?? 10;
      const destroy = destroyUndeadCr(c.level);
      const undead = enemiesOf(s, c).filter((e) => alive(e) && e.hp > 0 && /undead/.test((ctx.data.monsters.find(e.ref)?.type ?? "").toLowerCase())
        && Math.max(Math.abs(e.pos.x - c.pos.x), Math.abs(e.pos.y - c.pos.y)) * 5 <= 30 && canSee(s, e, c));
      log(s, `${c.name} presents a holy symbol: Turn Undead${undead.length === 0 ? ", but no undead are near" : ""}.`, "spell");
      const impacts: FxImpact[] = [];
      for (const u of undead) {
        const turnResist = ctx.data.monsters.find(u.ref)?.traits.some((x) => /turn (resistance|defiance)/i.test(x.name)) ?? false;
        if (rollSave(ctx, s, u, "wis", dc, { advantage: turnResist, label: `${u.name} WIS save vs Turn Undead` }).success) { impacts.push({ pos: { ...u.pos }, outcome: "saved" }); continue; }
        if (destroy > 0 && crValue(ctx.data.monsters.find(u.ref)?.cr ?? "30") <= destroy) { u.dead = true; u.hp = 0; log(s, `${u.name} crumbles to dust (Destroy Undead)!`, "death"); impacts.push({ pos: { ...u.pos }, outcome: "killed" }); continue; }
        addCondition(u, { name: "frightened", sourceId: c.id, expiresRound: s.round + 10 });
        u.effects.push(`turned@${c.id}`);
        log(s, `${u.name} is turned and flees!`, "condition");
        impacts.push({ pos: { ...u.pos }, outcome: "failed-save" });
      }
      emitClassFx(s, c, "Turn Undead", "aura", { cells: areaCells(s.env, "sphere", c.pos, c.pos, 30), impacts, damageType: "radiant" });
      return;
    }
    case "bardic-inspiration": {
      spend(c, "Bardic Inspiration"); pay();
      const t = target as Combatant;
      t.effects.push(`inspired:${tagValue(c, "inspire:") ?? "d6"}@${c.id}`);
      log(s, `${c.name} inspires ${t.name} (${tagValue(c, "inspire:")}).`, "info");
      emitClassFx(s, c, "Bardic Inspiration", "buff", { target: t, outcome: "buffed" });
      return;
    }
    case "breath-weapon": {
      need(aim.point !== undefined, "Breath Weapon needs a direction");
      useSaveAbility(ctx, s, c, "Breath Weapon", aim.point as Pos);
      return;
    }
    default: break;
  }
  if (id.startsWith("form-ability:")) {
    // A save ability of the Wild Shape form (an elemental's Whirlwind, Whelm...).
    need(aim.point !== undefined, `${r.name} needs a direction`);
    useSaveAbility(ctx, s, c, id.slice("form-ability:".length), aim.point as Pos);
    return;
  }
  if (useWildShapeFeature(ctx, s, c, id, r, aim)) { emitClassFx(s, c, r.name, "shape"); return; }
  if (id.startsWith("opt-")) { useOptionFeature(ctx, s, c, id, aim.targetId); return; }
  if (id.startsWith("feat-")) { useClassFeature(s, c, id, target); return; }
  // Subclass features pay their own cost (subclass/*.ts).
  if (id.startsWith("sub-")) { subUse(ctx, s, c, id, target, aim); return; }
  const font = /^font-(slot|points)-(\d)$/.exec(id);
  if (font) {
    const lvl = Number(font[2]);
    pay();
    if (font[1] === "slot") {
      spend(c, "Sorcery Points", FONT_SLOT_COST[lvl - 1] as number);
      c.slots[lvl - 1] = (c.slots[lvl - 1] ?? 0) + 1;
      log(s, `${c.name} shapes sorcery points into a level ${lvl} slot.`, "spell");
    } else {
      c.slots[lvl - 1] = (c.slots[lvl - 1] as number) - 1;
      c.uses["feat:Sorcery Points"] = left(c, "Sorcery Points") + lvl;
      log(s, `${c.name} melts a level ${lvl} slot into ${lvl} sorcery points.`, "spell");
    }
    emitClassFx(s, c, "Font of Magic", "buff");
    return;
  }
  throw new Error(`unknown feature ${id}`);
}

/** Queues the AbilityFxEvent for a class feature: `from` the user, `to` the target (or the user). Pre: the feature has resolved. Post: one event; no randomness consumed. */
function emitClassFx(s: CombatState, c: Combatant, name: string, category: AbilityFxCategory, o: { target?: Combatant; outcome?: FxImpact["outcome"]; cells?: Pos[]; impacts?: FxImpact[]; damageType?: string } = {}): void {
  const to = o.target?.pos ?? c.pos;
  emitFx({
    kind: "ability", name, source: "class", category, from: { ...c.pos }, to: { ...to }, cells: (o.cells ?? []).map((p) => ({ ...p })),
    impacts: o.impacts ?? (o.target && o.outcome ? [{ pos: { ...o.target.pos }, outcome: o.outcome }] : []), damageType: o.damageType ?? "", seed: hashSeed(`${name}|${s.round}|${c.id}`),
  });
}

function toggleFlag(c: Combatant, f: string): void {
  if (c.flags.includes(f)) c.flags = c.flags.filter((x) => x !== f); else c.flags.push(f);
}

// ---------------------------------------------------------------- companion tactics

const tryUse = (ctx: Ctx, s: CombatState, c: Combatant, id: string, aim: { targetId?: string; point?: Pos; beast?: string } = {}): boolean => {
  try { useFeature(ctx, s, c, id, aim); return true; } catch (e) { if (e instanceof Error) return false; throw e; }
};
const usable = (ctx: Ctx, s: CombatState, c: Combatant, id: string): boolean => featureRows(ctx, s, c).some((r) => r.id === id && r.blocked === undefined);
const feetTo = (a: Combatant, b: Combatant): number => Math.max(Math.abs(a.pos.x - b.pos.x), Math.abs(a.pos.y - b.pos.y)) * 5;

/**
 * Companion feature use before acting: heal the badly hurt (Lay on Hands on a downed or bloodied neighbour, Second Wind when
 * bloodied), Turn Undead when undead are close, Wild Shape and its circle features (wildshape.ts), Rage and Reckless Attack when a
 * foe is within striking distance this turn.
 * Returns true when it spent the action.
 */
export function aiFeaturesBefore(ctx: Ctx, s: CombatState, c: Combatant): boolean {
  if (c.kind !== "companion" || isIncapacitated(c)) return false;
  if (aiClassFeatures(s, c)) return true;
  const foes = enemiesOf(s, c).filter((e) => conscious(e));
  if (usable(ctx, s, c, "second-wind") && c.hp <= c.maxHp / 2) tryUse(ctx, s, c, "second-wind");
  if (usable(ctx, s, c, "lay-on-hands")) {
    const hurt = featureTargets(s, c, "lay-on-hands").filter((t) => t.hp <= 0 || t.hp <= t.maxHp * 0.3).sort((a, b) => a.hp - b.hp)[0];
    if (hurt && tryUse(ctx, s, c, "lay-on-hands", { targetId: hurt.id })) return true;
  }
  if (usable(ctx, s, c, "turn-undead")) {
    const undead = foes.filter((e) => /undead/.test((ctx.data.monsters.find(e.ref)?.type ?? "").toLowerCase()) && feetTo(c, e) <= 30);
    if (undead.length >= 2 || (undead.length === 1 && (undead[0] as Combatant).hp >= 15)) { if (tryUse(ctx, s, c, "turn-undead")) return true; }
  }
  if (aiWildShapeBefore(ctx, s, c, (id) => usable(ctx, s, c, id), (id, aim) => tryUse(ctx, s, c, id, aim))) return true;
  if (subAiBefore(ctx, s, c, (id) => usable(ctx, s, c, id), (id, aim) => tryUse(ctx, s, c, id, aim))) return true;
  const close = foes.some((e) => feetTo(c, e) <= c.turn.movement + 5);
  if (close && usable(ctx, s, c, "rage")) tryUse(ctx, s, c, "rage");
  if (close && usable(ctx, s, c, "reckless") && c.hp > c.maxHp / 2) tryUse(ctx, s, c, "reckless");
  aiOptionFeint(ctx, s, c);
  return false;
}

/**
 * Companion feature use after acting: Action Surge for another round of attacks when the fight is hard, then a bonus-action strike
 * (Flurry of Blows, Martial Arts, off-hand weapon) or Bardic Inspiration for a nearby ally. `again` re-runs the companion's action.
 */
export function aiFeaturesAfter(ctx: Ctx, s: CombatState, c: Combatant, again: () => void): void {
  if (c.kind !== "companion" || s.over || isIncapacitated(c)) return;
  const foes = enemiesOf(s, c).filter((e) => conscious(e));
  const hard = foes.reduce((sum, e) => sum + e.hp, 0) > 25 || s.combatants.some((a) => a.side === c.side && !a.dead && a.hp <= 0);
  if (hard && !c.turn.action && usable(ctx, s, c, "action-surge") && tryUse(ctx, s, c, "action-surge")) again();
  if (!s.over) aiWildShapeAfter(ctx, s, c, (id) => usable(ctx, s, c, id), (id, aim) => tryUse(ctx, s, c, id, aim));
  if (!s.over) subAiAfter(ctx, s, c, (id) => usable(ctx, s, c, id), (id, aim) => tryUse(ctx, s, c, id, aim));
  if (s.over || !c.turn.bonus) return;
  for (const id of [(c.uses["feat:Ki"] ?? 0) >= 2 ? "flurry" : "", "martial-arts", "off-hand"]) {
    if (!id || !usable(ctx, s, c, id)) continue;
    const t = featureTargets(s, c, id).sort((a, b) => a.hp - b.hp)[0];
    if (t && tryUse(ctx, s, c, id, { targetId: t.id })) return;
  }
  if (aiOptionBonus(ctx, s, c)) return;
  if (usable(ctx, s, c, "bardic-inspiration")) {
    const ally = featureTargets(s, c, "bardic-inspiration").filter((a) => a.kind !== "monster").sort((a, b) => Number(b.kind === "pc") - Number(a.kind === "pc"))[0];
    if (ally) tryUse(ctx, s, c, "bardic-inspiration", { targetId: ally.id });
  }
}

/** A turned creature spends its turn fleeing from whoever turned it (Dash, then move as far as it can). Returns true when it applies. */
export function isTurned(c: Combatant): boolean { return c.effects.some((e) => e.startsWith("turned@")); }
