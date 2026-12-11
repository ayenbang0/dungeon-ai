/**
 * Tactical AI for monsters and companions. One job: decide and execute one combatant's turn by scoring every legal option
 * (weapon attacks, save abilities, spells, healing, movement) with the same rules the player is subject to — sight, range, reach,
 * cover, terrain and action economy are enforced by the engine calls, never bypassed here.
 *
 * Contract: `playAiTurn` acts for `currentActor(s)` only, never ends the turn (the caller calls `endTurn`), and throws only on engine
 * invariants (e.g. the combat is already over). Options are probed with `legal()` so an illegal candidate is skipped, not fatal.
 */
import type { Ability } from "../data/schema.js";
import { limitedUseBlock, saveAbilityTargets, useSaveAbility, legendaryChoices, takeLegendaryAction } from "./abilities.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, alliesOf, alive, attackAction, attackBlockedReason, canSee, conscious, coverFor,
  currentActor, dash, dodge, enemiesOf, hasCondition, isIncapacitated, log, moveTo, reachable, standUp,
} from "./combat.js";
import { averageDice } from "./dice.js";
import { type Pos, COVER_RANK, distanceFeet, posKey } from "./environment.js";
import { castKind, castSpell, castableSpells, parseArea, resolveTargeting, scaledDamage } from "./spellcast.js";
import { subCastKind } from "./subclass/index.js";
import { carefulCount, grantFor, knownMetamagic, singleTargetSpell, sorceryPoints, validateMetamagic } from "./metamagic.js";
import { aiFeaturesAfter, aiFeaturesBefore, isTurned } from "./features.js";
import { escapeGrapple } from "./classCombat.js";
import { riderSpec, scaleRiderDice } from "./riders.js";
import { abilityMod } from "./tables.js";

/** One executable option for this turn with its estimated value (higher is better). */
interface Candidate { score: number; label: string; run: () => void }

/** Runs `probe`; returns null when it throws an Error (the option is illegal right now). Used only to test legality, never to hide bugs. */
function legal<T>(probe: () => T): T | null {
  try { return probe(); } catch (e) {
    if (e instanceof Error) return null;
    throw e;
  }
}

const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** Damage multiplier of `type` against `t`: immune 0, resistant 1/2, vulnerable 2. */
function typeFactor(t: Combatant, type: string): number {
  const ty = type.toLowerCase();
  if (t.immune.some((x) => x.includes(ty))) return 0;
  if (t.vuln.some((x) => x.includes(ty))) return 2;
  if (t.resist.some((x) => x.includes(ty))) return 0.5;
  return 1;
}

function avgDamage(parts: readonly { dice: string; type: string }[], t: Combatant): number {
  return parts.reduce((sum, p) => sum + averageDice(p.dice) * typeFactor(t, p.type), 0);
}

const hitChance = (toHit: number, ac: number): number => clamp((21 - (ac - toHit)) / 20, 0.05, 0.95);

/** Expected damage of one weapon option (a multiattack sums its plan) against `t`. */
export function expectedWeaponDamage(c: Combatant, opt: AttackOption, t: Combatant): number {
  if (opt.kind === "multiattack") {
    return (opt.plan ?? []).reduce((sum, p) => {
      const o = c.attacks.find((a) => a.name === p.option);
      return sum + (o ? p.count * expectedWeaponDamage(c, o, t) : 0);
    }, 0);
  }
  return hitChance(opt.toHit, t.ac) * avgDamage(opt.damage, t);
}

/** The single-attack option whose range a (possibly multi-) attack option is bound by. */
function leadOption(c: Combatant, opt: AttackOption): AttackOption | undefined {
  if (opt.kind !== "multiattack") return opt;
  const first = opt.plan?.[0]?.option;
  return c.attacks.find((a) => a.name === first);
}

/** Attack options usable at all this turn (recharged / uses left). */
function weaponOptions(c: Combatant): AttackOption[] {
  return c.attacks.filter((a) => (a.kind === "attack" || a.kind === "multiattack") && !a.offHand && limitedUseBlock(c, a) === null && leadOption(c, a) !== undefined);
}

/** Farthest distance from which any usable weapon option can strike. */
function weaponRange(c: Combatant): number {
  return weaponOptions(c).reduce((m, o) => { const l = leadOption(c, o) as AttackOption; return Math.max(m, l.melee ? l.reach : 0, l.ranged ? l.rangeNormal : 0); }, 0);
}

/** Target priority: weak and close targets first, downed party members last (they are already out of the fight). */
function targetValue(c: Combatant, t: Combatant): number {
  const down = t.hp <= 0 ? -12 : 0;
  return (1 - t.hp / Math.max(1, t.maxHp)) * 6 - distanceFeet(c.pos, t.pos) / 10 + down;
}

// ---------------------------------------------------------------- candidates

function weaponCandidates(ctx: Ctx, s: CombatState, c: Combatant, foes: readonly Combatant[]): Candidate[] {
  void ctx;
  const out: Candidate[] = [];
  for (const t of foes) for (const o of weaponOptions(c)) {
    const lead = leadOption(c, o) as AttackOption;
    if (attackBlockedReason(s, c, t, lead) !== null) continue;
    const exp = expectedWeaponDamage(c, o, t);
    const kill = exp >= t.hp ? 8 : 0;
    out.push({ score: exp + kill + targetValue(c, t) * 0.5, label: `${o.name} on ${t.name}`, run: () => { attackAction(ctx, s, c, t.id, o.name); } });
  }
  return out;
}

function saveAbilityCandidates(ctx: Ctx, s: CombatState, c: Combatant, foes: readonly Combatant[]): Candidate[] {
  const out: Candidate[] = [];
  for (const o of c.attacks.filter((a) => a.kind === "save" && a.save && limitedUseBlock(c, a) === null)) {
    const sv = o.save as NonNullable<AttackOption["save"]>;
    const seen = new Set<string>();
    for (const f of foes) {
      const aim: Pos = f.pos;
      const k = posKey(aim);
      if (seen.has(k)) continue;
      seen.add(k);
      const hit = legal(() => saveAbilityTargets(s, c, o, aim));
      if (!hit || hit.targets.length === 0) continue;
      let value = 0;
      for (const t of hit.targets) {
        const pFail = clamp((sv.dc - t.saves[sv.ability as Ability] - 1) / 20, 0.05, 0.95);
        const dmg = avgDamage(o.damage, t) * (pFail + (sv.halfOnSave ? (1 - pFail) * 0.5 : 0)) + (o.extra && /blind|paraly|stun|frighten|charm|restrain/i.test(o.extra) ? pFail * 8 : 0);
        value += t.side === c.side ? -dmg * 1.5 : dmg;
      }
      if (value > 0) out.push({ score: value, label: `${o.name} at ${k}`, run: () => { useSaveAbility(ctx, s, c, o.name, aim); } });
    }
  }
  return out;
}

/** Lowest slot level that can pay for `spell`, or null when the caster cannot pay (monsters pay via castSpell's own rules). */
function payingSlot(c: Combatant, level: number): number | undefined | null {
  if (level === 0 || c.kind === "monster") return undefined;
  for (let l = level; l <= 9; l++) if ((c.slots[l - 1] ?? 0) > 0) return l;
  return null;
}

function spellCandidates(ctx: Ctx, s: CombatState, c: Combatant, foes: readonly Combatant[]): Candidate[] {
  const out: Candidate[] = [];
  const seenSpell = new Set<string>();
  // Spells this caster can pay for right now (per-day uses, slots); a used-up innate spell is never chosen.
  const castable = castableSpells(ctx, c).filter((x) => x.usable);
  const payable = new Set(castable.map((x) => x.name.toLowerCase()));
  // Sorcerer Metamagic (PHB p.102): Quickened once the action is spent, Twinned single-target spells, Heightened and Careful saves,
  // Empowered big damage rolls. Points are kept for Quickened/Twinned/Heightened before Empowered spends the last ones.
  const quickable = new Set(castable.filter((x) => x.quicken).map((x) => x.name.toLowerCase()));
  const metaKnown = knownMetamagic(c);
  const pts = sorceryPoints(c);
  for (const name of c.spells) {
    const spell = ctx.data.spells.find(name);
    if (!spell || seenSpell.has(spell.name)) continue;
    seenSpell.add(spell.name);
    // The kind castSpell will use: a subclass can make a spell a bonus action (Wild Magic's quick casting, Soul of Deceit...).
    const kind = legal(() => subCastKind(s, c, spell, castKind(spell)));
    if (kind === null || (kind === "reaction")) continue;
    const quick = kind === "action" && !c.turn.action && quickable.has(spell.name.toLowerCase());
    if (!quick && (kind === "action" ? !c.turn.action : !c.turn.bonus)) continue;
    if (c.flags.includes("bonus-spell") && !(kind === "action" && spell.level === 0)) continue;
    if (kind === "bonus" && c.flags.includes("levelled-spell")) continue;
    if (!payable.has(spell.name.toLowerCase())) continue;
    // Eldritch Invocation grants pay their own way (at will, or once per long rest), see spellcast.ts resourceFor.
    const grant = spell.level > 0 ? grantFor(c, spell) : undefined;
    const slot = grant && grant.mode !== "slot-once" ? undefined : payingSlot(c, spell.level);
    if (slot === null) continue;
    if (c.kind === "monster" && spell.level > 0 && !ctx.data.spells.find(name)) continue;
    const slotLevel = grant?.mode === "atwill" ? grant.level : slot ?? spell.level;
    const parts = scaledDamage(spell, slotLevel, c.level);
    const m = spell.mechanics;
    const dc = c.spellDc ?? 8 + c.proficiency + abilityMod(c.abilities[c.spellAbility ?? "int"]);
    const atk = c.spellAttack ?? c.proficiency + abilityMod(c.abilities[c.spellAbility ?? "int"]);
    const resourcePenalty = c.kind === "monster" || grant?.mode === "atwill" ? 0 : spell.level * 1.5 + (quick ? 3 : 0);
    const concPenalty = spell.concentration && c.concentration ? 8 : 0;
    const base: string[] = quick ? ["Quickened Spell"] : [];
    const okMeta = (meta: string[]): boolean => legal(() => validateMetamagic(c, spell, slotLevel, meta)) !== null;
    /** Adds Empowered Spell when the roll is big and points remain after `meta`. */
    const withEmpower = (meta: string[]): string[] => {
      const dice = parts.reduce((n, p) => n + (/^(\d+)d/.exec(p.dice)?.[1] ? Number(/^(\d+)d/.exec(p.dice)?.[1]) : 0), 0);
      const spent = (meta.includes("Quickened Spell") ? 2 : 0) + (meta.includes("Heightened Spell") ? 3 : 0) + (meta.includes("Twinned Spell") ? Math.max(1, slotLevel) : 0) + (meta.includes("Careful Spell") ? 1 : 0);
      const more = [...meta, "Empowered Spell"];
      return metaKnown.includes("Empowered Spell") && dice >= 4 && pts - spent >= 3 && okMeta(more) ? more : meta;
    };
    const cast = (req: { targetIds?: string[]; point?: Pos }, meta: string[] = base): void => {
      castSpell(ctx, s, c, { spell: spell.name, ...(slot !== undefined ? { slotLevel: slot } : {}), ...req, ...(meta.length > 0 ? { metamagic: meta } : {}) });
    };
    const metaLabel = (meta: string[]): string => (meta.length > 0 ? ` [${meta.join(", ")}]` : "");

    const rider = riderSpec(spell.name);
    if (rider) {
      // A "next weapon hit" spell is only worth casting right before a weapon attack this turn that it would ride on.
      if (!c.turn.action || c.effects.some((e) => e.startsWith("rider:")) || (spell.concentration && c.concentration)) continue;
      const fits = (o: AttackOption, f: Combatant): boolean => {
        const d = distanceFeet(c.pos, f.pos);
        const melee = o.melee && d <= o.reach;
        if (rider.weapon === "melee") return melee;
        if (rider.weapon === "ranged") return o.ranged && !melee && d <= o.rangeNormal;
        return melee || (o.ranged && d <= o.rangeNormal);
      };
      const mark = foes.filter((f) => weaponOptions(c).some((o) => fits(o, f))).sort((a, b) => b.hp - a.hp)[0];
      if (!mark || mark.hp < 12) continue;
      const dice = scaleRiderDice(rider.dice ?? "0d6", rider.perSlot, spell.level, slotLevel, rider.maxDice);
      // Burst riders hit everyone near the mark, friends included: count foes for and allies (and the caster) against.
      const near = (x: Combatant): boolean => x.id !== mark.id && alive(x) && distanceFeet(x.pos, mark.pos) <= (rider.radius ?? 5);
      const burst = rider.effect === "burst" || rider.effect === "lightning";
      const extra = burst ? averageDice(dice) * (1 + foes.filter(near).length - 1.5 * [c, ...alliesOf(s, c)].filter(near).length) : averageDice(dice);
      const v = extra * 0.65 + (rider.save ? 3 + spell.level * 2 : 0) - resourcePenalty;
      if (v > 0) out.push({ score: 100 + v, label: `${spell.name} (next hit on ${mark.name})`, run: () => cast({}) });
      continue;
    }
    if (m.healing) {
      for (const a of [c, ...alliesOf(s, c)].filter((x) => alive(x) && x.hp < x.maxHp * 0.5)) {
        if (!legal(() => resolveTargeting(s, c, spell, { targetIds: [a.id] }))) continue;
        const missing = Math.min(a.maxHp - a.hp, averageDice(m.healing) + 3);
        out.push({ score: missing * (a.hp <= 0 ? 3 : 1) + (a.kind === "pc" ? 4 : 0) - resourcePenalty, label: `${spell.name} on ${a.name}`, run: () => cast({ targetIds: [a.id] }) });
      }
      continue;
    }
    const offensive = m.attack !== undefined || m.save !== undefined;
    if (!offensive && grant?.self) {
      // Self-buff invocations: Armor of Shadows (Mage Armor), Fiendish Vigor (False Life).
      const lname = spell.name.toLowerCase();
      const gain = lname === "mage armor" ? 13 + abilityMod(c.abilities.dex) - c.ac : 0;
      if (lname === "mage armor" && gain > 0 && !c.effects.includes("mage-armor")) out.push({ score: gain * 2, label: `${spell.name} (invocation)`, run: () => cast({}) });
      if (lname === "false life" && c.temp === 0) out.push({ score: 2.5, label: `${spell.name} (invocation)`, run: () => cast({}) });
      continue;
    }
    if (!offensive) {
      if (spell.concentration && c.concentration) continue;
      const lname = spell.name.toLowerCase();
      if (lname === "hex" || lname === "hunter's mark") {
        // Hex and Hunter's Mark: worth a bonus action on a foe that will take a few hits.
        const t = foes.filter((f) => f.hp >= 15 && legal(() => resolveTargeting(s, c, spell, { targetIds: [f.id] })) !== null).sort((a, b) => b.hp - a.hp)[0];
        if (t) out.push({ score: 6 - resourcePenalty, label: `${spell.name} on ${t.name}`, run: () => cast({ targetIds: [t.id] }) });
        continue;
      }
      if (spell.name.toLowerCase() === "bless" && !c.effects.some((e) => e.startsWith("bless"))) {
        // Only creatures the caster can target now (in range, seen): a far or unseen ally would make the cast fail.
        const allies = [c, ...alliesOf(s, c)].filter((x) => conscious(x) && legal(() => resolveTargeting(s, c, spell, { targetIds: [x.id] })) !== null).slice(0, 3);
        if (allies.length > 0) out.push({ score: 7 + allies.length - resourcePenalty, label: "Bless", run: () => cast({ targetIds: allies.map((a) => a.id) }) });
      }
      continue;
    }
    const pFailOf = (t: Combatant): number => (m.save ? clamp((dc - t.saves[m.save as Ability] - 1) / 20, 0.05, 0.95) : hitChance(atk, t.ac));
    const half = /half/i.test(m.saveEffect ?? "");
    const controlConds = (m.conditions ?? []).length > 0 && parts.length === 0;
    const valueOn = (t: Combatant): number => {
      const p = pFailOf(t);
      const dmg = avgDamage(parts, t) * (p + (m.save && half ? (1 - p) * 0.5 : 0));
      return (t.side === c.side ? -1.5 : 1) * (dmg + (controlConds ? p * (8 + spell.level * 3) : 0));
    };
    const area = parseArea(spell) !== null;
    if (area) {
      const seen = new Set<string>();
      for (const f of foes) {
        if (seen.has(posKey(f.pos))) continue;
        seen.add(posKey(f.pos));
        const tg = legal(() => resolveTargeting(s, c, spell, { point: f.pos }));
        if (!tg || tg.targets.length === 0) continue;
        let v = tg.targets.reduce((sum, t) => sum + valueOn(t), 0) - resourcePenalty - concPenalty;
        let meta = base;
        const friends = tg.targets.filter((t) => t.side === c.side);
        if (!quick && m.save && friends.length > 0 && metaKnown.includes("Careful Spell") && okMeta(["Careful Spell"])) {
          // Careful Spell: friends in the area automatically succeed (still taking half damage from a half-on-save spell).
          const safe = [...friends].sort((a, b) => valueOn(a) - valueOn(b)).slice(0, carefulCount(c));
          const after = safe.reduce((sum, t) => sum - valueOn(t) - (half ? avgDamage(parts, t) * 0.5 * 1.5 : 0), 0) - 1;
          if (after > 0) { v += after; meta = ["Careful Spell"]; }
        }
        meta = withEmpower(meta);
        const chosen = meta;
        if (v > 0) out.push({ score: v, label: `${spell.name} at ${posKey(f.pos)}${metaLabel(chosen)}`, run: () => cast({ point: f.pos }, chosen) });
      }
    } else {
      const twinCost = Math.max(1, slotLevel);
      const canTwin = !quick && metaKnown.includes("Twinned Spell") && pts >= twinCost && singleTargetSpell(spell, slotLevel);
      for (const f of foes) {
        if (!legal(() => resolveTargeting(s, c, spell, { targetIds: [f.id] }))) continue;
        const v = valueOn(f) + (f.hp <= avgDamage(parts, f) ? 6 : 0) + targetValue(c, f) * 0.5 - resourcePenalty - concPenalty;
        let meta = base;
        let bonus = 0;
        if (!quick && m.save && (controlConds || spell.level >= 3) && pts >= 3 && f.hp >= 20 && metaKnown.includes("Heightened Spell") && okMeta(["Heightened Spell"])) { meta = ["Heightened Spell"]; bonus = 2; }
        meta = withEmpower(meta);
        const chosen = meta;
        if (v + bonus > 0) out.push({ score: v + bonus, label: `${spell.name} on ${f.name}${metaLabel(chosen)}`, run: () => cast({ targetIds: [f.id] }, chosen) });
        if (canTwin && v > 0) {
          // Twinned Spell: a second creature in range for (spell level, min 1) sorcery points.
          const second = foes.filter((g) => g.id !== f.id && legal(() => resolveTargeting(s, c, spell, { targetIds: [f.id, g.id] })) !== null).sort((a, b) => valueOn(b) - valueOn(a))[0];
          if (!second) continue;
          const twin = withEmpower(["Twinned Spell"]);
          const v2 = valueOn(second) - twinCost * 1.5;
          if (v2 > 0 && okMeta(twin)) out.push({ score: v + v2, label: `${spell.name} on ${f.name} and ${second.name}${metaLabel(twin)}`, run: () => cast({ targetIds: [f.id, second.id] }, twin) });
        }
      }
    }
  }
  return out;
}

function bestCandidate(ctx: Ctx, s: CombatState, c: Combatant, foes: readonly Combatant[]): Candidate | undefined {
  const all: Candidate[] = [];
  if (c.turn.action) all.push(...weaponCandidates(ctx, s, c, foes), ...saveAbilityCandidates(ctx, s, c, foes));
  all.push(...spellCandidates(ctx, s, c, foes));
  return all.sort((a, b) => b.score - a.score)[0];
}

// ---------------------------------------------------------------- movement

/** Cells (with cost) `c` could stand on this turn, current cell included. */
function standableCells(s: CombatState, c: Combatant): { pos: Pos; cost: number }[] {
  const out: { pos: Pos; cost: number }[] = [{ pos: c.pos, cost: 0 }];
  for (const [k, cost] of reachable(s, c)) {
    const [x, y] = k.split(",").map(Number) as [number, number];
    if (!s.combatants.some((o) => alive(o) && o.id !== c.id && o.pos.x === x && o.pos.y === y)) out.push({ pos: { x, y }, cost });
  }
  return out;
}

/** True when some usable weapon option could strike `t` from `from` (range, reach and total cover are checked by the engine rule). */
function canStrikeFrom(s: CombatState, c: Combatant, t: Combatant, from: Pos): boolean {
  const saved = c.pos;
  c.pos = from;
  try { return weaponOptions(c).some((o) => attackBlockedReason(s, c, t, leadOption(c, o) as AttackOption) === null); } finally { c.pos = saved; }
}

/**
 * Moves toward the best target: to a cell from which a weapon can strike (preferring cover, then cheap), or as close as possible.
 * Dashes first when the target is out of reach even with full movement. Returns true when the position changed.
 */
function advance(ctx: Ctx, s: CombatState, c: Combatant, foes: readonly Combatant[]): boolean {
  if (foes.length === 0 || c.turn.movement <= 0) return false;
  const ranked = [...foes].sort((a, b) => targetValue(c, b) - targetValue(c, a));
  const cells = standableCells(s, c);
  for (const t of ranked) {
    const spots = cells.filter((x) => canStrikeFrom(s, c, t, x.pos));
    if (spots.length === 0) continue;
    const best = spots.sort((a, b) => {
      const ca = COVER_RANK[coverFor(s, t.pos, { ...c, pos: a.pos })], cb = COVER_RANK[coverFor(s, t.pos, { ...c, pos: b.pos })];
      return cb - ca || a.cost - b.cost;
    })[0] as { pos: Pos; cost: number };
    if (best.cost === 0) return false;
    moveTo(ctx, s, c, best.pos);
    return true;
  }
  const nearest = [...foes].sort((a, b) => distanceFeet(c.pos, a.pos) - distanceFeet(c.pos, b.pos))[0] as Combatant;
  const closest = (list: { pos: Pos; cost: number }[]): { pos: Pos; cost: number } => list.sort((a, b) => distanceFeet(a.pos, nearest.pos) - distanceFeet(b.pos, nearest.pos) || a.cost - b.cost)[0] as { pos: Pos; cost: number };
  let step = closest(cells);
  if (c.turn.action && distanceFeet(step.pos, nearest.pos) > Math.max(weaponRange(c), 5) && !isIncapacitated(c) && legendaryChoices(ctx, c).length === 0 && spellCandidates(ctx, s, c, foes).length === 0) {
    dash(s, c);
    step = closest(standableCells(s, c));
  }
  if (step.cost === 0 || distanceFeet(step.pos, nearest.pos) >= distanceFeet(c.pos, nearest.pos)) return false;
  moveTo(ctx, s, c, step.pos);
  return true;
}

// ---------------------------------------------------------------- turn

/**
 * Plays the whole turn of `currentActor(s)`: stands up if prone, heals/acts in place when something is worth doing, otherwise advances
 * and acts afterwards, falling back to Dodge when adjacent enemies cannot be hurt. No-op for the dead, the incapacitated and finished fights.
 */
export function playAiTurn(ctx: Ctx, s: CombatState): void {
  const c = currentActor(s);
  if (s.over || c.dead || isIncapacitated(c)) return;
  // Adjacent enemies are felt even in darkness; attacking them unseen only costs disadvantage, so a mutual-blindness standoff cannot stall a fight.
  // Blindsense (PHB p.96): a rogue who can hear knows where hidden and invisible creatures within 10 ft are.
  const felt = c.effects.includes("blindsense") && !hasCondition(c, "deafened") ? 10 : 5;
  const foes = (): Combatant[] => enemiesOf(s, c).filter((e) => conscious(e) && (canSee(s, c, e) || distanceFeet(c.pos, e.pos) <= felt));
  const known = (): Combatant[] => enemiesOf(s, c).filter((e) => conscious(e));
  if (hasCondition(c, "prone") && c.turn.movement >= Math.floor(c.speed / 2) && known().some((e) => distanceFeet(c.pos, e.pos) <= 10)) standUp(s, c);
  if (isTurned(c)) { flee(ctx, s, c); return; }
  aiFeaturesBefore(ctx, s, c);
  if (s.over) return;
  // Grappled with nobody to hit: spend the action breaking free (PHB p.195).
  if (hasCondition(c, "grappled") && c.turn.action && !foes().some((e) => c.attacks.some((o) => attackBlockedReason(s, c, e, o) === null))) escapeGrapple(ctx, s, c);
  const act = (): boolean => {
    for (let guard = 0; guard < 4; guard++) {
      // The creature may have dropped or been incapacitated by a reaction to what it just did (an opportunity attack, a riposte).
      if (!alive(c) || c.hp <= 0 || isIncapacitated(c)) return guard > 0;
      const best = bestCandidate(ctx, s, c, foes());
      if (!best) return guard > 0;
      best.run();
      if (s.over) return true;
      if (!c.turn.action && !c.turn.bonus) return true;
    }
    return true;
  };
  // A creature that dropped or was incapacitated partway through its turn (a reaction, a hazard) does nothing more.
  const down = (): boolean => !alive(c) || c.hp <= 0 || isIncapacitated(c);
  let acted = act();
  if (s.over || down()) return;
  if (!acted || c.turn.action) {
    const targets = foes().length > 0 ? foes() : known();
    if (advance(ctx, s, c, targets)) acted = act() || acted;
  }
  if (s.over || down()) return;
  aiFeaturesAfter(ctx, s, c, () => { acted = act() || acted; });
  if (s.over || down()) return;
  if (c.turn.action && !isIncapacitated(c) && known().some((e) => distanceFeet(c.pos, e.pos) <= 5)) dodge(s, c);
  else if (!acted && c.turn.action) log(s, `${c.name} bides their time.`, "info");
}

/** Turned undead: Dash and get as far as possible from the creature that turned it; no attacks. */
function flee(ctx: Ctx, s: CombatState, c: Combatant): void {
  const turner = s.combatants.find((x) => c.effects.includes(`turned@${x.id}`));
  if (!turner) return;
  if (c.turn.action) dash(s, c);
  const far = standableCells(s, c).sort((a, b) => distanceFeet(b.pos, turner.pos) - distanceFeet(a.pos, turner.pos) || a.cost - b.cost)[0];
  if (far && far.cost > 0 && distanceFeet(far.pos, turner.pos) > distanceFeet(c.pos, turner.pos)) moveTo(ctx, s, c, far.pos);
  log(s, `${c.name} flees in terror.`, "condition");
}

/**
 * Lets legendary monsters act after `endedActorId`'s turn: each spends its remaining legendary actions on the most valuable
 * affordable choice (attacks first). Call after every `endTurn`'s predecessor turn; does nothing when no legendary monster is up.
 */
export function playLegendaryActions(ctx: Ctx, s: CombatState, endedActorId: string): void {
  for (const m of s.combatants) {
    if (m.id === endedActorId || s.over || m.kind !== "monster") continue;
    for (let guard = 0; guard < 6; guard++) {
      const choices = legendaryChoices(ctx, m).sort((a, b) => Number(b.option !== undefined) - Number(a.option !== undefined) || a.cost - b.cost);
      const pick = choices.find((x) => x.option !== undefined) ?? choices[0];
      if (!pick) break;
      const target = enemiesOf(s, m).filter((e) => conscious(e) && canSee(s, m, e) && (!pick.option || attackBlockedReason(s, m, e, pick.option) === null)).sort((a, b) => targetValue(m, b) - targetValue(m, a))[0];
      if (pick.option && !target) { m.uses["legendary"] = Math.max(0, (m.uses["legendary"] ?? 0) - 1); continue; }
      takeLegendaryAction(ctx, s, m, pick.name, target?.id);
    }
  }
}
