/**
 * Warlock subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 *
 * Rules: The Archfey, The Fiend, The Great Old One (PHB p.108-110), The Celestial and The Hexblade (XGtE p.54-56), The Fathomless
 * and The Genie (TCE p.72-74), The Undying (SCAG p.139-140). Expanded spell lists are choices, not grants, and are left to the
 * spell-learning code. Features a fight never touches (Awakened Mind, Undying Nature, Bottled Respite, Sanctuary Vessel, Fathomless
 * Plunge...) have no hooks here; neither do the ones that need a choice the game does not store (Fiendish Resilience's damage type,
 * the Genie's kind) or a new creature on the map (Accursed Specter).
 *
 * Bookkeeping: per-feature state lives in effect tags of the warlock or of the creature affected ("hexblade-curse@p1:12",
 * "tentacle:7,4:13"), and "until the end of your next turn" effects remember the turn they began in ("round.turnIndex") so the
 * warlock's own turn end can tell its current turn from the next one.
 */
import type { Character } from "../character.js";
import {
  type AttackOption, type Combatant, type CombatState, type Ctx, type LogEntry, addCondition, alive, applyDamage, applyEnterEffects, canSee, conscious,
  creatureType, distance, effectiveSpeed, endConcentration, enemiesOf, hasCondition, healCombatant, isIncapacitated, lightField, log, resolveAttack,
} from "../combat.js";
import type { GameData } from "../data.js";
import { parseDice, roll } from "../dice.js";
import { type Pos, hasLineOfSight, inBounds, perceives, posKey, propsAt, samePos } from "../environment.js";
import type { FeatureRow } from "../features.js";
import type { Pool } from "../featureRules.js";
import { abilityMod, proficiencyBonus } from "../tables.js";
import type { SubclassHooks, SubclassModule } from "./hooks.js";
import { hasSubFeature } from "./index.js";
import { dcOf, dealDamage, dropTags, featureSave, fx, hasF, hostile, left, lvl, mod, reacts, spend, tag } from "./kit.js";

// ---------------------------------------------------------------- shared helpers

const need = (ok: boolean, msg: string): void => { if (!ok) throw new Error(msg); };
const spellDc = (h: Combatant): number => h.spellDc ?? dcOf(h, "cha");
const cha = (h: Combatant): number => mod(h, "cha");
/** The current turn, "round.turnIndex": effects lasting "until the end of your next turn" remember when they began. */
const now = (s: CombatState): string => `${s.round}.${s.turnIndex}`;
const foesOf = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => conscious(e));
const has = (data: GameData, ch: Character, f: string): boolean => hasSubFeature(data, ch, f);
const signed = (n: number): string => (n === 0 ? "" : n > 0 ? `+${n}` : `${n}`);

/** An unoccupied cell a creature could stand in (passable, no hazard on entry). */
function freeCell(s: CombatState, p: Pos): boolean {
  if (!inBounds(s.env, p)) return false;
  const props = propsAt(s.env, p);
  return props.passable && !props.onEnter && !s.combatants.some((o) => alive(o) && samePos(o.pos, p));
}
/** `h` can see the space `p` (line of sight, light, obscurement, blindness). */
function seesCell(s: CombatState, h: Combatant, p: Pos): boolean {
  if (samePos(h.pos, p)) return true;
  const viewer = { pos: h.pos, senses: h.senses, blinded: hasCondition(h, "blinded") || hasCondition(h, "unconscious") || h.hp <= 0, seesInvisible: false };
  return perceives(s.env, lightField(s), viewer, { pos: p, invisible: false, flying: false }).sight !== "unseen";
}
/** Cells within `feet` of `from` (inside the map). */
function cellsWithin(s: CombatState, from: Pos, feet: number): Pos[] {
  const r = Math.floor(feet / 5);
  const out: Pos[] = [];
  for (let y = from.y - r; y <= from.y + r; y++) for (let x = from.x - r; x <= from.x + r; x++) if (inBounds(s.env, { x, y })) out.push({ x, y });
  return out;
}
/** Removes the conditions `sourceId` imposed, on every combatant. */
function clearConditions(s: CombatState, sourceId: string): void {
  for (const o of s.combatants) o.conditions = o.conditions.filter((x) => x.sourceId !== sourceId);
}
/** Rolls `expr`, logs `text(total)` with a roll event, and returns the total. */
function rollLogged(ctx: Ctx, s: CombatState, expr: string, label: string, text: (n: number) => string, logTag: LogEntry["tag"] = "info"): number {
  const r = roll(expr, ctx.rng);
  const sides = parseDice(expr).sides;
  log(s, text(r.total), logTag, sides > 0 ? [{ kind: logTag === "damage" ? "damage" : "check", label, sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" }] : undefined);
  return r.total;
}
const poolText = (h: Combatant, pool: string): string => `${left(h, pool)} left`;

// ================================================================ The Archfey (PHB p.108-109)

interface Cube { cells: Pos[]; centre: { x: number; y: number }; edge: boolean }
/** The 2x2-cell (10-foot) cubes with a face against the warlock's space, in a fixed order. */
function feyCubes(h: Combatant): Cube[] {
  const out: Cube[] = [];
  for (let ay = h.pos.y - 2; ay <= h.pos.y + 1; ay++) for (let ax = h.pos.x - 2; ax <= h.pos.x + 1; ax++) {
    const xs = [ax, ax + 1], ys = [ay, ay + 1];
    const inX = xs.includes(h.pos.x), inY = ys.includes(h.pos.y);
    if (inX && inY) continue; // would hold the warlock
    out.push({ cells: ys.flatMap((y) => xs.map((x) => ({ x, y }))), centre: { x: ax + 0.5, y: ay + 0.5 }, edge: inX || inY });
  }
  return out;
}
/** The cube a chosen point picks: one holding the point (a cube along a side before a corner one), else the nearest. */
function feyCube(h: Combatant, p: Pos): Pos[] {
  const d = (c: { x: number; y: number }): number => Math.hypot(c.x - p.x, c.y - p.y);
  const ranked = feyCubes(h).map((c, i) => ({ c, i, holds: c.cells.some((q) => samePos(q, p)) }))
    .sort((a, b) => Number(b.holds) - Number(a.holds) || Number(b.holds && b.c.edge) - Number(a.holds && a.c.edge) || d(a.c.centre) - d(b.c.centre) || Number(b.c.edge) - Number(a.c.edge) || a.i - b.i);
  return (ranked[0] as { c: Cube }).c.cells;
}
/** A point that picks exactly `cube`: a cell only it holds among the cubes beside the warlock. */
function feyAim(h: Combatant, cube: Cube): Pos {
  return cube.cells.find((p) => feyCube(h, p).every((q, i) => samePos(q, cube.cells[i] as Pos))) ?? (cube.cells[0] as Pos);
}
/** Creatures in a Fey Presence cube: every creature in it (allies too) that the warlock has a clear line to. */
function inCube(s: CombatState, h: Combatant, cells: Pos[]): Combatant[] {
  const keys = new Set(cells.filter((p) => inBounds(s.env, p) && hasLineOfSight(s.env, h.pos, p)).map(posKey));
  return s.combatants.filter((o) => alive(o) && o.id !== h.id && keys.has(posKey(o.pos)));
}

const FEY_SRC = (h: Combatant): string => `${h.id}:fey-presence`;
const MISTY_SRC = (h: Combatant): string => `${h.id}:misty`;

/** Misty Escape's destination: a free space within 60 ft the warlock can see, farther from its nearest foe than where it stands. */
function mistyCell(s: CombatState, h: Combatant): Pos | undefined {
  const foes = foesOf(s, h);
  if (foes.length === 0) return undefined;
  const score = (p: Pos): number => Math.min(...foes.map((e) => distance(p, e.pos)));
  const best = cellsWithin(s, h.pos, 60).filter((p) => !samePos(p, h.pos) && freeCell(s, p) && seesCell(s, h, p))
    .sort((a, b) => score(b) - score(a) || distance(h.pos, a) - distance(h.pos, b) || a.y - b.y || a.x - b.x)[0];
  return best && score(best) > score(h.pos) ? best : undefined;
}

function endMisty(s: CombatState, h: Combatant, why: string): void {
  if (!h.conditions.some((x) => x.sourceId === MISTY_SRC(h))) return;
  h.conditions = h.conditions.filter((x) => x.sourceId !== MISTY_SRC(h));
  log(s, `${h.name} reappears (${why}).`, "condition");
}
function endFeyPresence(s: CombatState, h: Combatant): void {
  dropTags(h, (e) => e.startsWith("fey-presence:"));
  clearConditions(s, FEY_SRC(h));
}

const archfey: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    // Fey Presence, Misty Escape, Dark Delirium: once per short or long rest each (PHB p.109).
    for (const f of ["Fey Presence", "Misty Escape", "Dark Delirium"]) if (has(data, ch, f)) p[f] = { max: 1, per: "short" };
    return p;
  },
  build(data, ch, c) {
    // Beguiling Defenses (PHB p.109): immune to being charmed.
    if (has(data, ch, "Beguiling Defenses") && !c.conditionImmune.includes("charmed")) c.conditionImmune.push("charmed");
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Fey Presence")) rows.push({ id: "sub-fey-presence", name: "Fey Presence", cost: "action", target: "point", detail: `10-ft cube from you: Wis save DC ${spellDc(h)} or frightened of you until your next turn ends (${poolText(h, "Fey Presence")})`, blocked: why([h.turn.action, "no action left"], [left(h, "Fey Presence") > 0, "used; returns on a short or long rest"]) });
    if (hasF(h, "Dark Delirium")) rows.push({ id: "sub-dark-delirium", name: "Dark Delirium", cost: "action", target: "foe", detail: `a creature within 60 ft: Wis save DC ${spellDc(h)} or frightened for 1 minute while you concentrate; ends if it takes damage (${poolText(h, "Dark Delirium")})`, blocked: why([h.turn.action, "no action left"], [left(h, "Dark Delirium") > 0, "used; returns on a short or long rest"], [deliriumTargets(s, h).length > 0, "no creature you can see within 60 ft"]) });
    return rows;
  },
  targets(s, h, id) {
    return id === "sub-dark-delirium" ? deliriumTargets(s, h) : [];
  },
  use(ctx, s, h, id, target, aim) {
    if (id === "sub-fey-presence") {
      // Fey Presence (PHB p.109): each creature in a 10-foot cube originating from you makes a Wisdom saving throw against your warlock
      // spell save DC or is charmed or frightened by you (your choice) until the end of your next turn. Charmed changes nothing a
      // creature does in this engine, so the warlock always chooses frightened.
      need(aim.point !== undefined && !samePos(aim.point, h.pos), "pick a direction for the cube");
      need(h.turn.action, "no action left");
      spend(h, "Fey Presence");
      h.turn.action = false;
      endFeyPresence(s, h);
      const caught = inCube(s, h, feyCube(h, aim.point as Pos));
      log(s, `${h.name} projects the beguiling majesty of the fey (Fey Presence)${caught.length ? "" : ", but catches no one"}.`, "spell");
      const impacts = [];
      for (const t of caught) {
        const saved = featureSave(ctx, s, t, "wis", spellDc(h), "Fey Presence", ["frightened"]);
        if (!saved && addCondition(t, { name: "frightened", sourceId: FEY_SRC(h) })) log(s, `${t.name} is frightened of ${h.name}.`, "condition");
        impacts.push({ pos: { ...t.pos }, outcome: saved ? "saved" as const : "failed-save" as const });
      }
      h.effects.push(`fey-presence:${now(s)}`);
      fx(s, h, "Fey Presence", "aura", { impacts });
      return;
    }
    if (id === "sub-dark-delirium") {
      // Dark Delirium (PHB p.109): a creature you can see within 60 ft makes a Wisdom saving throw against your spell save DC or is
      // charmed or frightened (your choice; frightened here, see Fey Presence) for 1 minute or until your concentration is broken (as
      // if concentrating on a spell). The effect ends early if the creature takes any damage.
      const t = target as Combatant | undefined;
      need(t !== undefined && deliriumTargets(s, h).includes(t), "choose a creature you can see within 60 ft");
      need(h.turn.action, "no action left");
      spend(h, "Dark Delirium");
      h.turn.action = false;
      const victim = t as Combatant;
      log(s, `${h.name} plunges ${victim.name} into an illusory realm (Dark Delirium).`, "spell");
      const saved = featureSave(ctx, s, victim, "wis", spellDc(h), "Dark Delirium", ["frightened"]);
      if (!saved && !victim.conditionImmune.some((x) => x.includes("frightened"))) {
        if (h.concentration) endConcentration(s, h);
        // Bound to the warlock's concentration: endConcentration removes the conditions it imposed (source h.id) and the "@<id>" tags
        // of its targets.
        addCondition(victim, { name: "frightened", sourceId: h.id });
        h.concentration = { spell: "Dark Delirium", targets: [victim.id] };
        victim.effects.push(`delirium@${h.id}`);
        dropTags(h, (e) => e.startsWith("delirium-until:"));
        h.effects.push(`delirium-until:${s.round + 10}`);
        log(s, `${victim.name} is lost in the delirium, frightened of ${h.name}.`, "condition");
      }
      fx(s, h, "Dark Delirium", "other", { target: victim, outcome: saved ? "saved" : "failed-save" });
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  turnStart(_ctx, s, h) {
    // Misty Escape's invisibility lasts until the start of your next turn.
    endMisty(s, h, "Misty Escape ends");
    // Dark Delirium lasts up to 1 minute (10 rounds).
    const until = tag(h, "delirium-until:");
    if (until !== undefined && s.round >= Number(until)) {
      dropTags(h, (e) => e.startsWith("delirium-until:"));
      if (h.concentration?.spell === "Dark Delirium") endConcentration(s, h, `${h.name}'s Dark Delirium ends after a minute.`);
    }
  },
  turnEnd(_ctx, s, h) {
    // Fey Presence ends at the end of the warlock's next turn.
    const began = tag(h, "fey-presence:");
    if (began !== undefined && began !== now(s)) { endFeyPresence(s, h); log(s, `The fey presence around ${h.name} fades.`, "condition"); }
  },
  anyTurnEnd(_ctx, s, h) {
    // A dead warlock has no next turn: its Fey Presence ends now.
    if (h.dead && tag(h, "fey-presence:") !== undefined) endFeyPresence(s, h);
  },
  afterDamage(ctx, s, h, target, dealt) {
    // Misty Escape (PHB p.109): when you take damage, your reaction turns you invisible and teleports you up to 60 ft to an unoccupied
    // space you can see; you stay invisible until the start of your next turn or until you attack or cast a spell. The warlock uses it
    // once bloodied (half its hit points or fewer), to a space farther from every foe.
    if (target.id !== h.id || dealt <= 0 || !conscious(h) || !hasF(h, "Misty Escape") || left(h, "Misty Escape") < 1 || !reacts(h) || h.hp > h.maxHp / 2) return;
    const to = mistyCell(s, h);
    if (!to) return;
    spend(h, "Misty Escape");
    h.turn.reaction = false;
    const from = { ...h.pos };
    h.pos = { ...to };
    // A teleport out of the grappler's reach ends the grapple.
    h.conditions = h.conditions.filter((x) => {
      if (x.name !== "grappled") return true;
      const g = s.combatants.find((o) => o.id === x.sourceId);
      return g !== undefined && distance(g.pos, h.pos) <= 5;
    });
    addCondition(h, { name: "invisible", sourceId: MISTY_SRC(h) });
    log(s, `${h.name} vanishes in a puff of mist and reappears ${distance(from, to)} ft away, invisible (Misty Escape).`, "move");
    fx(s, h, "Misty Escape", "move");
    applyEnterEffects(ctx, s, h);
  },
  whenHit(_ctx, s, h, attacker) { if (attacker.id === h.id) endMisty(s, h, "it attacked"); },
  onMiss(_ctx, s, h, attacker) { if (attacker.id === h.id) endMisty(s, h, "it attacked"); },
  afterCast(_ctx, s, h, caster) { if (caster.id === h.id) endMisty(s, h, "it cast a spell"); },
  damageTaken(_ctx, s, h, target, amount) {
    // Dark Delirium ends early if the creature takes any damage.
    if (amount > 0 && target.effects.includes(`delirium@${h.id}`) && h.concentration?.spell === "Dark Delirium") endConcentration(s, h, `${target.name} is jolted out of ${h.name}'s Dark Delirium.`);
    return amount;
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-fey-presence")) {
      let best: { cube: Cube; foes: number } | undefined;
      for (const cube of feyCubes(h)) {
        const inside = inCube(s, h, cube.cells);
        if (inside.some((o) => !hostile(h, o))) continue;
        const foes = inside.filter((o) => conscious(o) && !hasCondition(o, "frightened") && !o.conditionImmune.includes("frightened")).length;
        if (foes > 0 && (!best || foes > best.foes)) best = { cube, foes };
      }
      if (best && best.foes >= 2 && tryUse("sub-fey-presence", { point: feyAim(h, best.cube) })) return true;
    }
    if (usable("sub-dark-delirium") && !h.concentration) {
      const t = deliriumTargets(s, h).filter((e) => conscious(e) && !hasCondition(e, "frightened") && !e.conditionImmune.includes("frightened") && e.hp >= 30).sort((a, b) => b.hp - a.hp)[0];
      if (t && tryUse("sub-dark-delirium", { targetId: t.id })) return true;
    }
    return false;
  },
};

function deliriumTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((e) => e.id !== h.id && alive(e) && distance(h.pos, e.pos) <= 60 && canSee(s, h, e));
}

// ================================================================ The Fiend (PHB p.109-110)

const HURL = "hurl:";

/** Brings back a creature hurled through the lower planes: to its space (or the nearest free one), 10d10 psychic unless a fiend. */
function hurlReturn(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, at: Pos): void {
  t.flags = t.flags.filter((f) => f !== "banished");
  t.conditions = t.conditions.filter((x) => x.sourceId !== `${h.id}:hurl`);
  if (t.dead) return;
  const taken = s.combatants.some((o) => o.id !== t.id && alive(o) && samePos(o.pos, at));
  t.pos = taken ? (cellsWithin(s, at, 30).filter((p) => freeCell(s, p)).sort((a, b) => distance(at, a) - distance(at, b))[0] ?? { ...at }) : { ...at };
  log(s, `${t.name} returns from the lower planes.`, "spell");
  if (!/fiend/i.test(creatureType(ctx, t))) dealDamage(ctx, s, h, t, "10d10", "psychic", "Hurl Through Hell");
}
function hurlEnd(ctx: Ctx, s: CombatState, h: Combatant, onlyOld: boolean): void {
  for (const e of h.effects.filter((x) => x.startsWith(HURL))) {
    const [id, began, at] = e.slice(HURL.length).split(":") as [string, string, string];
    if (onlyOld && began === now(s)) continue;
    h.effects = h.effects.filter((x) => x !== e);
    const t = s.combatants.find((o) => o.id === id);
    const [x, y] = at.split(",").map(Number) as [number, number];
    if (t) hurlReturn(ctx, s, h, t, { x, y });
  }
}

const fiend: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    // Dark One's Own Luck: once per short or long rest; Hurl Through Hell: once per long rest (PHB p.109-110).
    if (has(data, ch, "Dark One's Own Luck")) p["Dark One's Own Luck"] = { max: 1, per: "short" };
    if (has(data, ch, "Hurl Through Hell")) p["Hurl Through Hell"] = { max: 1, per: "long" };
    return p;
  },
  onDrop(_ctx, s, h, victim, by) {
    // Dark One's Blessing (PHB p.109): when you reduce a hostile creature to 0 hit points, you gain temporary hit points equal to your
    // Charisma modifier + your warlock level (minimum of 1). Temporary hit points don't stack: the higher amount is kept.
    if (!by || by.id !== h.id || h.dead || !hostile(h, victim) || !hasF(h, "Dark One's Blessing")) return;
    const n = Math.max(1, cha(h) + lvl(h));
    if (n <= h.temp) return;
    h.temp = n;
    log(s, `${h.name} gains ${n} temporary hit points (Dark One's Blessing).`, "heal");
    fx(s, h, "Dark One's Blessing", "buff");
  },
  saveFail(ctx, s, h, c, _ability, info) {
    // Dark One's Own Luck (PHB p.109): add a d10 to an ability check or saving throw you make, after seeing the roll but before any of
    // its effects occur. Used on a failed save that a d10 can still turn into a success. (Ability checks have no hook to use it on.)
    if (c.id !== h.id || !hasF(h, "Dark One's Own Luck") || left(h, "Dark One's Own Luck") < 1) return;
    const short = info.dc - info.total;
    if (short < 1 || short > 10) return;
    spend(h, "Dark One's Own Luck");
    const n = rollLogged(ctx, s, "1d10", "Dark One's Own Luck", (v) => `${h.name} calls on the Dark One's own luck (+${v}).`);
    return { add: n, note: `Dark One's Own Luck +${n}` };
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Hurl Through Hell") || h.kind !== "pc") return [];
    return [{ id: "sub-hurl-through-hell", name: "Hurl Through Hell", cost: "free", target: "none", toggle: true, on: h.flags.includes("hurl-on"), detail: `your next hit banishes the creature until your next turn ends, then 10d10 psychic unless a fiend (${poolText(h, "Hurl Through Hell")})`, blocked: why([left(h, "Hurl Through Hell") > 0, "used; returns on a long rest"]) }];
  },
  use(_ctx, _s, h, id) {
    if (id !== "sub-hurl-through-hell") throw new Error(`unknown feature ${id}`);
    if (h.flags.includes("hurl-on")) h.flags = h.flags.filter((f) => f !== "hurl-on"); else h.flags.push("hurl-on");
  },
  whenHit(ctx, s, h, attacker, target) {
    // Hurl Through Hell (PHB p.110): when you hit a creature with an attack, it disappears and hurtles through a nightmare landscape
    // until the end of your next turn, then returns to the space it left or the nearest unoccupied one and, unless it is a fiend, takes
    // 10d10 psychic damage. Players arm it with the toggle; companions use it on a sturdy creature that isn't a fiend. Never on the last
    // foe standing: a creature off the battlefield counts as gone, and the fight would end before it returns.
    if (attacker.id !== h.id || target.id === h.id || !hostile(h, target) || !conscious(target) || !alive(target) || !hasF(h, "Hurl Through Hell") || left(h, "Hurl Through Hell") < 1) return;
    if (!foesOf(s, h).some((e) => e.id !== target.id)) return;
    const want = h.kind === "pc" ? h.flags.includes("hurl-on") : !/fiend/i.test(creatureType(ctx, target)) && target.hp >= 20;
    if (!want) return;
    spend(h, "Hurl Through Hell");
    h.flags = h.flags.filter((f) => f !== "hurl-on");
    h.effects.push(`${HURL}${target.id}:${now(s)}:${target.pos.x},${target.pos.y}`);
    target.flags.push("banished");
    addCondition(target, { name: "incapacitated", sourceId: `${h.id}:hurl` });
    log(s, `${target.name} is hurled through the lower planes (Hurl Through Hell)!`, "spell");
    fx(s, h, "Hurl Through Hell", "smite", { target, outcome: "hit", damageType: "psychic" });
  },
  turnEnd(ctx, s, h) { hurlEnd(ctx, s, h, true); },
  // A dead warlock has no next turn: the creature comes back at the end of the turn it died in.
  anyTurnEnd(ctx, s, h) { if (h.dead) hurlEnd(ctx, s, h, false); },
};

// ================================================================ The Great Old One (PHB p.110)

const goo: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    // Entropic Ward: once per short or long rest (PHB p.110).
    return has(data, ch, "Entropic Ward") ? { "Entropic Ward": { max: 1, per: "short" } } : {};
  },
  build(data, ch, c) {
    // Thought Shield (PHB p.110): resistance to psychic damage.
    if (has(data, ch, "Thought Shield") && !c.resist.includes("psychic")) c.resist.push("psychic");
  },
  beforeRoll(_ctx, s, h, attacker, target, _opt, m) {
    // Entropic Ward (PHB p.110): when a creature makes an attack roll against you, your reaction imposes disadvantage on that roll.
    // Used on the first attack that is not already at disadvantage. (Spell attacks have no hook before their roll.)
    if (target.id !== h.id || attacker.id === h.id || !hostile(h, attacker) || !hasF(h, "Entropic Ward") || left(h, "Entropic Ward") < 1 || !reacts(h) || m.disadvantage) return;
    spend(h, "Entropic Ward");
    h.turn.reaction = false;
    m.disadvantage = true;
    m.reasons.push(`-${h.name}'s Entropic Ward`);
    if (m.advantage) { m.advantage = false; m.disadvantage = false; }
    dropTags(h, (e) => e.startsWith("entropic-pending@"));
    h.effects.push(`entropic-pending@${attacker.id}`);
    log(s, `${h.name} wards against ${attacker.name}'s attack with entropic magic (Entropic Ward).`, "info");
    fx(s, h, "Entropic Ward", "defend");
  },
  onMiss(_ctx, s, h, attacker, target) {
    // If the attack misses, your next attack roll against that creature has advantage if you make it before the end of your next turn.
    if (target.id !== h.id || !h.effects.includes(`entropic-pending@${attacker.id}`)) return;
    dropTags(h, (e) => e.startsWith("entropic-pending@") || e.startsWith(`entropic-adv@${attacker.id}:`));
    h.effects.push(`entropic-adv@${attacker.id}:${now(s)}`);
    log(s, `${h.name} turns the miss into an opening against ${attacker.name} (Entropic Ward).`, "info");
  },
  whenHit(_ctx, _s, h, attacker, target) {
    if (target.id === h.id) dropTags(h, (e) => e === `entropic-pending@${attacker.id}`);
  },
  attackMods(_s, h, attacker, target) {
    if (attacker.id === h.id && h.effects.some((e) => e.startsWith(`entropic-adv@${target.id}:`))) return { adv: ["Entropic Ward"] };
  },
  afterRoll(_ctx, _s, h, attacker, target) {
    // The advantage is spent by that next attack roll.
    if (attacker.id === h.id) dropTags(h, (e) => e.startsWith(`entropic-adv@${target.id}:`));
  },
  turnStart(_ctx, _s, h) { dropTags(h, (e) => e.startsWith("entropic-pending@")); },
  turnEnd(_ctx, s, h) {
    // ...before the end of your next turn: a miss on another creature's turn lasts through the end of this turn; a miss during your
    // own turn (an opportunity attack) lasts through the end of the next one.
    dropTags(h, (e) => e.startsWith("entropic-adv@") && e.slice(e.lastIndexOf(":") + 1) !== now(s));
  },
  damageTaken(ctx, s, h, target, amount, type, info) {
    // Thought Shield (PHB p.110): whenever a creature deals psychic damage to you, that creature takes the same amount of damage that
    // you do (after your resistance).
    if (target.id === h.id && type === "psychic" && amount > 0 && hasF(h, "Thought Shield") && info.by && info.by.id !== h.id && !info.by.dead && info.source !== "Thought Shield") {
      const by = info.by;
      log(s, `${h.name}'s Thought Shield turns the psychic assault back on ${by.name}.`, "damage");
      applyDamage(ctx, s, by, amount, "psychic", { magical: true, source: "Thought Shield", by: h });
    }
    return amount;
  },
};
// ================================================================ The Celestial (XGtE p.54-55)

const celestial: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    // Healing Light: a pool of d6s equal to 1 + your warlock level, regained on a long rest (XGtE p.55).
    if (has(data, ch, "Healing Light")) p["Healing Light"] = { max: 1 + ch.level, per: "long" };
    // Searing Vengeance: once per long rest (XGtE p.55).
    if (has(data, ch, "Searing Vengeance")) p["Searing Vengeance"] = { max: 1, per: "long" };
    return p;
  },
  spells(data, ch) {
    // Bonus Cantrips (XGtE p.55): you learn the light and sacred flame cantrips; they don't count against cantrips known.
    return has(data, ch, "Bonus Cantrips") ? ["Light", "Sacred Flame"] : [];
  },
  build(data, ch, c) {
    // Radiant Soul (XGtE p.55): resistance to radiant damage.
    if (has(data, ch, "Radiant Soul") && !c.resist.includes("radiant")) c.resist.push("radiant");
  },
  spellDamage(_ctx, s, h, caster, spell, target, type) {
    // Radiant Soul (XGtE p.55): when you cast a spell that deals radiant or fire damage, add your Charisma modifier to one radiant or
    // fire damage roll of that spell against one of its targets (here the first target whose damage is rolled).
    if (caster.id !== h.id || !hasF(h, "Radiant Soul") || (type !== "radiant" && type !== "fire") || cha(h) <= 0) return 0;
    // Once per casting: marked until the cast ends (afterCast); a mark left from an earlier turn does not count.
    if (h.flags.includes(`radiant-soul:${now(s)}`)) return 0;
    h.flags = h.flags.filter((f) => !f.startsWith("radiant-soul:"));
    h.flags.push(`radiant-soul:${now(s)}`);
    log(s, `${h.name}'s radiant soul adds ${cha(h)} to the ${spell.name} damage against ${target.name}.`, "spell");
    return cha(h);
  },
  afterCast(_ctx, _s, h, caster) {
    if (caster.id === h.id) h.flags = h.flags.filter((f) => !f.startsWith("radiant-soul:"));
  },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Healing Light")) return [];
    // Healing Light (XGtE p.55): a bonus action heals one creature you can see within 60 ft; you spend dice from the pool, at most your
    // Charisma modifier (minimum of one die) at a time, roll them and add them together.
    const most = Math.max(1, cha(h));
    const pool = left(h, "Healing Light");
    const rows: FeatureRow[] = [];
    for (let n = 1; n <= Math.max(1, Math.min(most, pool)); n++) {
      rows.push({ id: `sub-healing-light-${n}`, name: `Healing Light (${n}d6)`, cost: "bonus", target: "ally", detail: `heal a creature you can see within 60 ft for ${n}d6 (${pool} dice left)`, blocked: why([h.turn.bonus, "no bonus action left"], [pool >= n, "not enough dice left; they return on a long rest"], [lightTargets(s, h).length > 0, "no wounded creature you can see within 60 ft"]) });
    }
    return rows;
  },
  targets(s, h, id) {
    return id.startsWith("sub-healing-light-") ? lightTargets(s, h) : [];
  },
  use(ctx, s, h, id, target) {
    const m = /^sub-healing-light-(\d+)$/.exec(id);
    if (!m) throw new Error(`unknown feature ${id}`);
    const n = Number(m[1]);
    const t = target as Combatant | undefined;
    need(n >= 1 && n <= Math.max(1, cha(h)), `Healing Light spends at most ${Math.max(1, cha(h))} dice at a time`);
    need(t !== undefined && lightTargets(s, h).includes(t), "choose a wounded creature you can see within 60 ft");
    need(h.turn.bonus, "no bonus action left");
    spend(h, "Healing Light", n);
    h.turn.bonus = false;
    const who = t as Combatant;
    const amount = rollLogged(ctx, s, `${n}d6`, "Healing Light", (v) => `${h.name} sends healing light to ${who.name} (${n}d6: ${v}).`, "heal");
    healCombatant(s, who, amount);
    fx(s, h, "Healing Light", "heal", { target: who, outcome: "healed", damageType: "radiant" });
  },
  turnStart(ctx, s, h) {
    // Searing Vengeance (XGtE p.55): when you have to make a death saving throw at the start of your turn, you can instead spring back
    // to your feet: you regain hit points equal to half your hit point maximum and can stand up. Each creature of your choice within
    // 30 ft (every hostile one here) takes radiant damage equal to 2d8 + your Charisma modifier and is blinded until the end of the
    // current turn.
    if (!hasF(h, "Searing Vengeance") || left(h, "Searing Vengeance") < 1 || h.dead || h.hp > 0 || h.stable || h.flags.includes("surprised")) return;
    spend(h, "Searing Vengeance");
    log(s, `${h.name} rises in a burst of radiant fury (Searing Vengeance)!`, "heal");
    healCombatant(s, h, Math.floor(h.maxHp / 2));
    h.conditions = h.conditions.filter((x) => x.name !== "prone");
    h.turn.movement = effectiveSpeed(h);
    const foes = enemiesOf(s, h).filter((e) => alive(e) && distance(h.pos, e.pos) <= 30);
    const dmg = foes.length ? rollLogged(ctx, s, `2d8${signed(cha(h))}`, "Searing Vengeance", (v) => `Searing light bursts from ${h.name} (${v} radiant).`, "damage") : 0;
    for (const t of foes) {
      if (dmg > 0) applyDamage(ctx, s, t, dmg, "radiant", { magical: true, source: "Searing Vengeance", by: h });
      if (alive(t) && addCondition(t, { name: "blinded", sourceId: `${h.id}:searing` })) log(s, `${t.name} is blinded by the light.`, "condition");
    }
    fx(s, h, "Searing Vengeance", "aura", { impacts: foes.map((t) => ({ pos: { ...t.pos }, outcome: alive(t) && t.hp > 0 ? "hit" as const : "killed" as const })), damageType: "radiant" });
  },
  // ...blinded until the end of the current turn.
  turnEnd(_ctx, s, h) { clearConditions(s, `${h.id}:searing`); },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!h.turn.bonus) return;
    const hurt = lightTargets(s, h).filter((t) => t.hp <= 0 || t.hp <= t.maxHp * 0.4).sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
    if (!hurt) return;
    const missing = hurt.maxHp - hurt.hp;
    const n = Math.max(1, Math.min(Math.max(1, cha(h)), left(h, "Healing Light"), Math.ceil(missing / 3.5)));
    for (let k = n; k >= 1; k--) if (usable(`sub-healing-light-${k}`) && tryUse(`sub-healing-light-${k}`, { targetId: hurt.id })) return;
  },
};

function lightTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => o.side === h.side && !o.dead && o.hp < o.maxHp && (o.id === h.id || (distance(h.pos, o.pos) <= 60 && canSee(s, h, o))));
}

// ================================================================ The Hexblade (XGtE p.55-56)

const CURSE = (h: Combatant): string => `hexblade-curse@${h.id}:`;
const curseTag = (h: Combatant, t: Combatant): string | undefined => t.effects.find((e) => e.startsWith(CURSE(h)));
/** Hexblade's Curse ends early if you die or are incapacitated (XGtE p.55). */
const curseHolds = (h: Combatant): boolean => !h.dead && !isIncapacitated(h);
const cursedBy = (h: Combatant, t: Combatant): boolean => curseTag(h, t) !== undefined && curseHolds(h);
function endCurse(s: CombatState, h: Combatant, why: string): void {
  for (const t of s.combatants) if (curseTag(h, t)) { dropTags(t, (e) => e.startsWith(CURSE(h))); log(s, `${h.name}'s curse on ${t.name} ends (${why}).`, "condition"); }
}
function curseTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => o.id !== h.id && alive(o) && o.hp > 0 && distance(h.pos, o.pos) <= 30 && canSee(s, h, o));
}

/**
 * Hex Warrior (XGtE p.55): proficiency with martial weapons, and Charisma instead of Strength or Dexterity for the attack and damage
 * rolls of the weapon you bind (one you are proficient with that lacks the two-handed property: the weapon in your main hand here)
 * and of every pact weapon. Medium armor and shields only change what can be worn.
 */
function hexWarrior(data: GameData, ch: Character, out: AttackOption[]): void {
  const pb = proficiencyBonus(ch.level);
  const chaMod = abilityMod(ch.abilities.cha);
  const classProfs = (data.classes.find(ch.className)?.weaponProficiencies ?? []).map((p) => p.toLowerCase());
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const off = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  for (const o of out) {
    if (o.kind !== "attack" || !o.weapon) continue;
    const item = o.offHand ? off : o.name === main?.name ? main : o.name === off?.name ? off : undefined;
    if (!item?.weapon) continue;
    // Martial weapons: the attack options gave no proficiency bonus unless the class or a pact weapon did.
    if (item.weapon.category === "martial" && !o.pact && !classProfs.some((p) => p.includes("martial"))) o.toHit += pb;
    const twoHanded = item.weapon.properties.some((p) => /two-handed/i.test(p));
    const bound = !o.offHand && (o.pact === true || (item === main && !twoHanded));
    if (!bound || o.ability === "cha") continue;
    const was = abilityMod(ch.abilities[o.ability ?? "str"]);
    if (chaMod <= was) continue;
    o.toHit += chaMod - was;
    const first = o.damage[0];
    if (first) {
      const p = parseDice(first.dice);
      if (p.sides > 0) o.damage[0] = { ...first, dice: `${p.count}d${p.sides}${signed(p.modifier - was + chaMod)}` };
    }
    o.ability = "cha";
  }
}

const hexblade: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    // Hexblade's Curse: once per short or long rest (XGtE p.55).
    return has(data, ch, "Hexblade's Curse") ? { "Hexblade's Curse": { max: 1, per: "short" } } : {};
  },
  attackOptions(data, ch, out) { if (has(data, ch, "Hex Warrior")) hexWarrior(data, ch, out); },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Hexblade's Curse")) return [];
    return [{ id: "sub-hexblade-curse", name: "Hexblade's Curse", cost: "bonus", target: "foe", detail: `curse a creature within 30 ft for 1 minute: +${h.proficiency} damage, crits on 19-20, you heal when it dies (${poolText(h, "Hexblade's Curse")})`, blocked: why([h.turn.bonus, "no bonus action left"], [left(h, "Hexblade's Curse") > 0, "used; returns on a short or long rest"], [curseTargets(s, h).length > 0, "no creature you can see within 30 ft"]) }];
  },
  targets(s, h, id) { return id === "sub-hexblade-curse" ? curseTargets(s, h) : []; },
  use(_ctx, s, h, id, target) {
    if (id !== "sub-hexblade-curse") throw new Error(`unknown feature ${id}`);
    // Hexblade's Curse (XGtE p.55): as a bonus action, choose one creature you can see within 30 ft of you; it is cursed for 1 minute.
    const t = target as Combatant | undefined;
    need(t !== undefined && curseTargets(s, h).includes(t), "choose a creature you can see within 30 ft");
    need(h.turn.bonus, "no bonus action left");
    spend(h, "Hexblade's Curse");
    h.turn.bonus = false;
    const victim = t as Combatant;
    endCurse(s, h, "a new curse");
    victim.effects.push(`${CURSE(h)}${s.round + 10}`);
    log(s, `${h.name} lays Hexblade's Curse on ${victim.name}.`, "spell");
    fx(s, h, "Hexblade's Curse", "other", { target: victim, outcome: "hit", damageType: "necrotic" });
  },
  turnStart(_ctx, s, h) {
    // The curse lasts 1 minute (10 rounds).
    for (const t of s.combatants) {
      const e = curseTag(h, t);
      if (e && s.round >= Number(e.slice(CURSE(h).length))) { dropTags(t, (x) => x === e); log(s, `${h.name}'s curse on ${t.name} fades.`, "condition"); }
    }
  },
  anyTurnStart(_ctx, s, h) {
    if (!curseHolds(h) && s.combatants.some((t) => curseTag(h, t))) endCurse(s, h, h.dead ? "its caster died" : "its caster is incapacitated");
  },
  critRange(_s, h, attacker, target) {
    // Any attack roll you make against the cursed target is a critical hit on a roll of 19 or 20 on the d20.
    if (attacker.id === h.id && cursedBy(h, target)) return 19;
  },
  onHit(ctx, s, h, attacker, target, opt, info) {
    // You gain a bonus to damage rolls against the cursed target equal to your proficiency bonus: once per weapon or natural attack
    // hit (spell attacks and save spells get it through spellDamage).
    if (attacker.id !== h.id || info.spell || !cursedBy(h, target) || target.dead) return 0;
    return dealDamage(ctx, s, h, target, String(h.proficiency), opt.damage[0]?.type ?? "necrotic", "Hexblade's Curse", { halve: info.halve, magical: opt.magical });
  },
  spellDamage(_ctx, _s, h, caster, _spell, target) {
    return caster.id === h.id && cursedBy(h, target) ? h.proficiency : 0;
  },
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    // Armor of Hexes (XGtE p.56): if the target cursed by your Hexblade's Curse hits you with an attack roll, your reaction rolls a d6;
    // on a 4 or higher the attack instead misses, regardless of its roll. (Not tried against a critical hit: the engine keeps any
    // critical hit a hit.)
    if (target.id !== h.id || attacker.id === h.id || !hasF(h, "Armor of Hexes") || !cursedBy(h, attacker) || !r.hit || r.crit || !reacts(h)) return;
    h.turn.reaction = false;
    const d = rollLogged(ctx, s, "1d6", "Armor of Hexes", (v) => `${h.name} invokes Armor of Hexes against ${attacker.name}: ${v}${v >= 4 ? ", the attack misses" : ", no luck"}.`);
    if (d < 4) return;
    fx(s, h, "Armor of Hexes", "defend");
    return { add: r.ac - 1 - r.total };
  },
  onDrop(_ctx, s, h, victim) {
    // If the cursed target dies, you regain hit points equal to your warlock level + your Charisma modifier (minimum of 1) (XGtE p.55).
    // Master of Hexes (XGtE p.56): instead, you can move the curse to a different creature you can see within 30 ft of you, provided
    // you aren't incapacitated; you then regain no hit points. The hexblade moves it while above half its hit points.
    const e = curseTag(h, victim);
    if (!e || !victim.dead) return;
    dropTags(victim, (x) => x === e);
    if (!curseHolds(h)) return;
    const next = hasF(h, "Master of Hexes")
      ? curseTargets(s, h).filter((o) => o.id !== victim.id && hostile(h, o)).sort((a, b) => b.hp - a.hp || distance(h.pos, a.pos) - distance(h.pos, b.pos))[0]
      : undefined;
    if (next && h.hp > h.maxHp / 2) {
      next.effects.push(e);
      log(s, `${h.name}'s curse leaps from ${victim.name} to ${next.name} (Master of Hexes).`, "spell");
      fx(s, h, "Master of Hexes", "other", { target: next, outcome: "hit", damageType: "necrotic" });
      return;
    }
    log(s, `${h.name} draws life from the death of the cursed ${victim.name} (Hexblade's Curse).`, "heal");
    healCombatant(s, h, Math.max(1, lvl(h) + cha(h)));
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (usable("sub-hexblade-curse") && !s.combatants.some((t) => cursedBy(h, t))) {
      const t = curseTargets(s, h).filter((o) => hostile(h, o) && conscious(o)).sort((a, b) => b.hp - a.hp || distance(h.pos, a.pos) - distance(h.pos, b.pos))[0];
      if (t) tryUse("sub-hexblade-curse", { targetId: t.id });
    }
    return false;
  },
};

// ================================================================ The Fathomless (TCE p.72-73)

const TENTACLE = "tentacle:";
/** The warlock's spectral tentacle: where it is and the round it vanishes. */
function tentacleOf(h: Combatant): { at: Pos; until: number } | undefined {
  const t = tag(h, TENTACLE);
  if (t === undefined) return undefined;
  const [xy, until] = t.split(":") as [string, string];
  const [x, y] = xy.split(",").map(Number) as [number, number];
  return { at: { x, y }, until: Number(until) };
}
const GRASP_GRANT = "grant:free-once:Grasping Tentacles:0:4:Evard's Black Tentacles";
const tentacleDice = (h: Combatant): string => (lvl(h) >= 10 ? "2d8" : "1d8");
/** The tentacle's speed penalty rides on the engine's "lance@" speed tags (10 ft each); this one is the warlock's and ends at its turn start. */
const SLOW = (h: Combatant): string => `lance@${h.id}~tentacle:`;

/** Where to summon the tentacle to reach `t`: a free space within 60 ft the warlock can see, within 10 ft of `t`, nearest `t`. */
function tentacleSpawn(s: CombatState, h: Combatant, t: Combatant): Pos | undefined {
  return cellsWithin(s, t.pos, 10).filter((p) => distance(h.pos, p) <= 60 && freeCell(s, p) && seesCell(s, h, p))
    .sort((a, b) => distance(t.pos, a) - distance(t.pos, b) || distance(h.pos, a) - distance(h.pos, b) || a.y - b.y || a.x - b.x)[0];
}
/** Where the tentacle moves (up to 30 ft) to reach `t`: it stays put when `t` is within 10 ft already. */
function tentacleStep(s: CombatState, from: Pos, t: Combatant): Pos | undefined {
  if (distance(from, t.pos) <= 10) return from;
  return cellsWithin(s, t.pos, 10).filter((p) => distance(from, p) <= 30 && freeCell(s, p)).sort((a, b) => distance(from, a) - distance(from, b) || a.y - b.y || a.x - b.x)[0];
}
/**
 * The tentacle's melee spell attack against a creature within 10 ft of it (TCE p.72): 1d8 cold damage (2d8 from 10th level), and the
 * creature's speed drops by 10 ft until the start of your next turn. Reach and cover are judged from the tentacle, so the attack is
 * resolved with the warlock standing in for it at its space.
 */
function tentacleStrike(ctx: Ctx, s: CombatState, h: Combatant, t: Combatant, at: Pos): void {
  const opt: AttackOption = {
    name: "Tentacle of the Deeps", kind: "attack", melee: true, ranged: false, reach: 10, rangeNormal: 0, rangeLong: 0,
    toHit: h.spellAttack ?? h.proficiency + cha(h), damage: [{ dice: tentacleDice(h), type: "cold" }], magical: true,
  };
  const home = { ...h.pos };
  let hit = false;
  h.pos = { ...at };
  try { hit = resolveAttack(ctx, s, h, t, opt).hit; } finally { h.pos = home; }
  if (hit && alive(t) && conscious(t)) {
    t.effects = t.effects.filter((e) => !e.startsWith(SLOW(h)));
    t.effects.push(`${SLOW(h)}${s.round}`);
    log(s, `${t.name}'s speed drops by 10 ft (Tentacle of the Deeps).`, "condition");
  }
}

const fathomless: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    // Tentacle of the Deeps: a number of times equal to your proficiency bonus per long rest; Grasping Tentacles: one casting without a
    // slot per long rest (TCE p.72-73).
    if (has(data, ch, "Tentacle of the Deeps")) p["Tentacle of the Deeps"] = { max: proficiencyBonus(ch.level), per: "long" };
    if (has(data, ch, "Grasping Tentacles")) p["Grasping Tentacles"] = { max: 1, per: "long" };
    return p;
  },
  spells(data, ch) {
    // Grasping Tentacles (TCE p.73): you learn Evard's black tentacles; it counts as a warlock spell but not against spells known.
    return has(data, ch, "Grasping Tentacles") ? ["Evard's Black Tentacles"] : [];
  },
  build(data, ch, c) {
    // Gift of the Sea (TCE p.72): a swimming speed of 40 ft. Oceanic Soul (TCE p.72): resistance to cold damage.
    if (has(data, ch, "Gift of the Sea")) c.swimSpeed = Math.max(c.swimSpeed, 40);
    if (has(data, ch, "Oceanic Soul") && !c.resist.includes("cold")) c.resist.push("cold");
    // Grasping Tentacles (TCE p.73): once per long rest, Evard's black tentacles without a spell slot. It rides on the engine's spell
    // grants (metamagic.ts grantFor): while the use is left, casting the spell spends it instead of a slot, at the spell's own level.
    if ((c.uses["feat:Grasping Tentacles"] ?? 0) > 0) c.effects.push(GRASP_GRANT);
  },
  rows(_ctx, s, h, why) {
    const rows: FeatureRow[] = [];
    if (hasF(h, "Tentacle of the Deeps")) {
      rows.push({ id: "sub-tentacle", name: "Tentacle of the Deeps", cost: "bonus", target: "foe", detail: `summon a spectral tentacle within 60 ft for 1 minute and strike a creature within 10 ft of it: ${tentacleDice(h)} cold, -10 ft speed (${poolText(h, "Tentacle of the Deeps")})`, blocked: why([h.turn.bonus, "no bonus action left"], [left(h, "Tentacle of the Deeps") > 0, "used up; returns on a long rest"], [spawnTargets(s, h).length > 0, "no creature in reach of a space you can see within 60 ft"]) });
      if (tentacleOf(h)) rows.push({ id: "sub-tentacle-strike", name: "Tentacle strike", cost: "bonus", target: "foe", detail: `move the tentacle up to 30 ft and strike a creature within 10 ft of it: ${tentacleDice(h)} cold, -10 ft speed`, blocked: why([h.turn.bonus, "no bonus action left"], [strikeTargets(s, h).length > 0, "no creature the tentacle can reach"]) });
    }
    return rows;
  },
  targets(s, h, id) {
    if (id === "sub-tentacle") return spawnTargets(s, h);
    if (id === "sub-tentacle-strike") return strikeTargets(s, h);
    return [];
  },
  use(ctx, s, h, id, target) {
    if (id === "sub-tentacle") {
      // Tentacle of the Deeps (TCE p.72): as a bonus action, create a 10-foot spectral tentacle at a point you can see within 60 ft of
      // you; it lasts 1 minute or until you use this feature again. When you create it, you can make a melee spell attack against one
      // creature within 10 ft of it.
      const t = target as Combatant | undefined;
      const at = t ? tentacleSpawn(s, h, t) : undefined;
      need(t !== undefined && at !== undefined, "no space you can see within 60 ft puts the tentacle in reach of that creature");
      need(h.turn.bonus, "no bonus action left");
      spend(h, "Tentacle of the Deeps");
      h.turn.bonus = false;
      dropTags(h, (e) => e.startsWith(TENTACLE));
      const p = at as Pos;
      h.effects.push(`${TENTACLE}${p.x},${p.y}:${s.round + 10}`);
      log(s, `A spectral tentacle rises from the deep near ${(t as Combatant).name} (Tentacle of the Deeps).`, "spell");
      tentacleStrike(ctx, s, h, t as Combatant, p);
      return;
    }
    if (id === "sub-tentacle-strike") {
      // As a bonus action on your turn, you can move the tentacle up to 30 ft and repeat the attack.
      const tent = tentacleOf(h);
      const t = target as Combatant | undefined;
      const at = tent && t ? tentacleStep(s, tent.at, t) : undefined;
      need(tent !== undefined && t !== undefined && at !== undefined, "the tentacle cannot reach that creature");
      need(h.turn.bonus, "no bonus action left");
      h.turn.bonus = false;
      const from = (tent as { at: Pos; until: number });
      const p = at as Pos;
      dropTags(h, (e) => e.startsWith(TENTACLE));
      h.effects.push(`${TENTACLE}${p.x},${p.y}:${from.until}`);
      if (!samePos(p, from.at)) log(s, `${h.name}'s tentacle slithers ${distance(from.at, p)} ft.`, "move");
      tentacleStrike(ctx, s, h, t as Combatant, p);
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  afterCast(_ctx, s, h, caster, spell) {
    if (caster.id !== h.id || !hasF(h, "Grasping Tentacles") || spell.name !== "Evard's Black Tentacles") return;
    // Once the free casting is spent, the spell takes a slot again.
    if (left(h, "Grasping Tentacles") < 1) dropTags(h, (e) => e === GRASP_GRANT);
    // Whenever you cast this spell, you gain temporary hit points equal to your warlock level.
    if (lvl(h) <= h.temp) return;
    h.temp = lvl(h);
    log(s, `${h.name} gains ${lvl(h)} temporary hit points (Grasping Tentacles).`, "heal");
  },
  // ...and damage can't break your concentration on this spell.
  keepConcentration(_ctx, s, h) {
    if (!hasF(h, "Grasping Tentacles") || h.concentration?.spell !== "Evard's Black Tentacles") return false;
    log(s, `${h.name}'s concentration on ${h.concentration.spell} cannot be broken by damage.`, "spell");
    return true;
  },
  turnStart(_ctx, s, h) {
    for (const o of s.combatants) o.effects = o.effects.filter((e) => !e.startsWith(SLOW(h)));
    const tent = tentacleOf(h);
    if (tent && s.round >= tent.until) { dropTags(h, (e) => e.startsWith(TENTACLE)); log(s, `${h.name}'s spectral tentacle sinks away.`, "spell"); }
  },
  anyTurnStart(_ctx, s, h) {
    // A dead warlock's tentacle and its hold on speeds end with it.
    if (!h.dead) return;
    dropTags(h, (e) => e.startsWith(TENTACLE));
    for (const o of s.combatants) o.effects = o.effects.filter((e) => !e.startsWith(SLOW(h)));
  },
  damageTaken(ctx, s, h, target, amount) {
    // Guardian Coil (TCE p.72): when you or a creature you can see takes damage while within 10 ft of the tentacle, your reaction
    // reduces that damage by 1d8 (2d8 from 10th level). Used for yourself or an ally when the hit is worth a reaction: 4 damage or
    // more, or enough to drop them.
    const tent = tentacleOf(h);
    if (!tent || amount <= 0 || !hasF(h, "Guardian Coil") || !reacts(h) || target.side !== h.side || target.dead) return amount;
    if (target.id !== h.id && !canSee(s, h, target)) return amount;
    if (distance(target.pos, tent.at) > 10 || (amount < 4 && amount < target.hp + target.temp)) return amount;
    h.turn.reaction = false;
    const cut = rollLogged(ctx, s, tentacleDice(h), "Guardian Coil", (v) => `${h.name}'s tentacle coils around ${target.name}, turning aside ${Math.min(v, amount)} damage (Guardian Coil).`);
    fx(s, h, "Guardian Coil", "defend", { target, outcome: "buffed" });
    return Math.max(0, amount - cut);
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (!h.turn.bonus) return;
    for (const id of ["sub-tentacle-strike", "sub-tentacle"]) {
      if (!usable(id)) continue;
      const t = (id === "sub-tentacle" ? spawnTargets(s, h) : strikeTargets(s, h)).filter((o) => hostile(h, o) && conscious(o)).sort((a, b) => a.hp - b.hp)[0];
      if (t && tryUse(id, { targetId: t.id })) return;
    }
  },
};

function spawnTargets(s: CombatState, h: Combatant): Combatant[] {
  return s.combatants.filter((o) => o.id !== h.id && alive(o) && conscious(o) && tentacleSpawn(s, h, o) !== undefined);
}
function strikeTargets(s: CombatState, h: Combatant): Combatant[] {
  const tent = tentacleOf(h);
  return tent ? s.combatants.filter((o) => o.id !== h.id && alive(o) && conscious(o) && tentacleStep(s, tent.at, o) !== undefined) : [];
}

// ================================================================ The Genie (TCE p.73-74)

const GIFT = "elemental-gift:";

const genie: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    // Elemental Gift's flight: a number of times equal to your proficiency bonus per long rest (TCE p.74).
    return has(data, ch, "Elemental Gift") ? { "Elemental Gift": { max: proficiencyBonus(ch.level), per: "long" } } : {};
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Elemental Gift")) return [];
    return [{ id: "sub-elemental-gift", name: "Elemental Gift: flight", cost: "bonus", target: "none", detail: `fly 30 ft and hover for 10 minutes (${poolText(h, "Elemental Gift")})`, blocked: why([h.turn.bonus, "no bonus action left"], [left(h, "Elemental Gift") > 0, "used up; returns on a long rest"], [tag(h, GIFT) === undefined, "already flying"]) }];
  },
  use(_ctx, s, h, id) {
    if (id !== "sub-elemental-gift") throw new Error(`unknown feature ${id}`);
    // Elemental Gift (TCE p.74): as a bonus action, you gain a flying speed of 30 ft that lasts 10 minutes; you can hover.
    need(tag(h, GIFT) === undefined, "already flying");
    need(h.turn.bonus, "no bonus action left");
    spend(h, "Elemental Gift");
    h.turn.bonus = false;
    const before = effectiveSpeed(h);
    h.effects.push(`${GIFT}${s.round + 100}:${h.flySpeed}:${h.flying ? 1 : 0}`);
    h.flySpeed = Math.max(h.flySpeed, 30);
    h.flying = true;
    // Switching to a faster speed adds the difference to the movement left this turn (PHB p.190).
    h.turn.movement += Math.max(0, effectiveSpeed(h) - before);
    log(s, `${h.name} rises on elemental winds (Elemental Gift: fly 30 ft).`, "move");
    fx(s, h, "Elemental Gift", "move");
  },
  turnStart(_ctx, s, h) {
    const g = tag(h, GIFT);
    if (g === undefined) return;
    const [until, fly, flying] = g.split(":").map(Number) as [number, number, number];
    if (s.round < until) return;
    dropTags(h, (e) => e.startsWith(GIFT));
    h.flySpeed = fly;
    h.flying = flying === 1;
    h.turn.movement = effectiveSpeed(h);
    log(s, `${h.name}'s elemental flight ends.`, "move");
  },
};

// ================================================================ The Undying (SCAG p.139-140)

const undying: SubclassHooks = {
  pools(data, ch): Record<string, Pool> {
    const p: Record<string, Pool> = {};
    // Defy Death: once per long rest. Indestructible Life: once per short or long rest (SCAG p.140).
    if (has(data, ch, "Defy Death")) p["Defy Death"] = { max: 1, per: "long" };
    if (has(data, ch, "Indestructible Life")) p["Indestructible Life"] = { max: 1, per: "short" };
    return p;
  },
  spells(data, ch) {
    // Among the Dead (SCAG p.139): you learn the spare the dying cantrip; it doesn't count against cantrips known.
    return has(data, ch, "Among the Dead") ? ["Spare the Dying"] : [];
  },
  saveAdvantage(_s, h, c, _ability, info) {
    // Among the Dead: advantage on saving throws against any disease.
    return c.id === h.id && hasF(h, "Among the Dead") && info.against.some((a) => /disease/i.test(a));
  },
  afterDeathSave(ctx, s, h, success) {
    // Defy Death (SCAG p.140): you regain hit points equal to 1d8 + your Constitution modifier (minimum of 1) when you succeed on a
    // death saving throw, once per long rest. (Stabilizing a creature with spare the dying also triggers it; that cantrip does not
    // stabilize anyone in this engine.)
    if (!success || h.dead || !hasF(h, "Defy Death") || left(h, "Defy Death") < 1) return;
    spend(h, "Defy Death");
    const n = Math.max(1, rollLogged(ctx, s, `1d8${signed(mod(h, "con"))}`, "Defy Death", (v) => `${h.name} defies death (1d8${signed(mod(h, "con"))}: ${v}).`, "heal"));
    healCombatant(s, h, n);
    // Back up at the start of its own turn, the warlock can act this turn (still prone).
    h.turn.movement = effectiveSpeed(h);
    fx(s, h, "Defy Death", "heal", { target: h, outcome: "healed" });
  },
  rows(_ctx, _s, h, why) {
    if (!hasF(h, "Indestructible Life")) return [];
    return [{ id: "sub-indestructible-life", name: "Indestructible Life", cost: "bonus", target: "none", detail: `regain 1d8+${lvl(h)} HP (${poolText(h, "Indestructible Life")})`, blocked: why([h.turn.bonus, "no bonus action left"], [left(h, "Indestructible Life") > 0, "used; returns on a short or long rest"], [h.hp < h.maxHp, "already at full HP"]) }];
  },
  use(ctx, s, h, id) {
    if (id !== "sub-indestructible-life") throw new Error(`unknown feature ${id}`);
    // Indestructible Life (SCAG p.140): as a bonus action on your turn, regain hit points equal to 1d8 + your warlock level.
    need(h.turn.bonus, "no bonus action left");
    spend(h, "Indestructible Life");
    h.turn.bonus = false;
    const n = rollLogged(ctx, s, `1d8+${lvl(h)}`, "Indestructible Life", (v) => `${h.name}'s undying flesh knits (1d8+${lvl(h)}: ${v}, Indestructible Life).`, "heal");
    healCombatant(s, h, n);
    fx(s, h, "Indestructible Life", "heal", { target: h, outcome: "healed" });
  },
  aiAfter(_ctx, _s, h, usable, tryUse) {
    if (usable("sub-indestructible-life") && h.hp <= h.maxHp / 2) tryUse("sub-indestructible-life");
  },
};

export const warlock: SubclassModule = {
  "The Archfey": archfey,
  "The Fiend": fiend,
  "The Great Old One": goo,
  "The Celestial": celestial,
  "The Hexblade": hexblade,
  "The Fathomless": fathomless,
  "The Genie": genie,
  "The Undying": undying,
};
