/**
 * Wild Magic (PHB p.103-104).
 * - Wild Magic Surge (p.103): after the sorcerer casts a sorcerer spell of 1st level or higher, the DM may have them roll a d20 and
 *   roll on the Wild Magic Surge table on a 1. The engine plays the DM: it rolls the d20 after every such spell. Results the engine
 *   can apply by the book are applied; the rest are logged for the GM to narrate (see SURGES).
 * - Tides of Chaos (p.103): advantage on one attack roll or saving throw (ability checks are not rolled in fights), once per long
 *   rest; while it is spent, the DM has the next sorcerer spell of 1st level or higher surge, and Tides of Chaos comes back.
 * - Bend Luck (p.103): a reaction and 2 sorcery points add or subtract 1d4 after another creature's attack roll or saving throw.
 * - Controlled Chaos (p.103): roll twice on the surge table and keep either result.
 * - Spell Bombardment (p.103): once per turn, a spell damage die showing its highest number is rolled again and added.
 */
import type { Spell } from "../../../data/schema.js";
import {
  type Combatant, type CombatState, type Ctx, addCondition, alive, applyDamage, canSee, distance, endConcentration, enemiesOf, healCombatant, isIncapacitated, log,
  rollSave, saveDamage,
} from "../../combat.js";
import { roll } from "../../dice.js";
import { areaCells, samePos } from "../../environment.js";
import { maxSlots } from "../../character.js";
import { type Pool, featurePools } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature } from "../index.js";
import { fx, hasF, hostile, left, oncePerTurn, reacts, spend, usedThisTurn } from "../kit.js";
import { SP, dropTag, expired, nextTurnRound, oneMinute, points, setTag, tagOf, teleport, teleportBlock } from "./common.js";

const TIDES = "Tides of Chaos";
const ALL_DAMAGE = ["acid", "bludgeoning", "cold", "fire", "force", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"];
const SIZES = ["tiny", "small", "medium", "large", "huge", "gargantuan"];

/** A sorcerer spell (on the sorcerer spell list) of 1st level or higher: the spells that can surge. */
const surgeSpell = (spell: Spell): boolean => spell.level >= 1 && spell.classes.some((c) => c.toLowerCase() === "sorcerer");

function d(ctx: Ctx, s: CombatState, label: string, expr: string): number {
  const r = roll(expr, ctx.rng);
  const sides = Number(/d(\d+)/.exec(expr)?.[1] ?? 0);
  log(s, `${label}: ${r.total}.`, "info", sides > 0 ? [{ kind: "check", label, sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" }] : undefined);
  return r.total;
}

// ---------------------------------------------------------------- the Wild Magic Surge table (PHB p.104)

interface Surge {
  /** Low end of the d100 pair (1 for 01-02 ... 99 for 99-00). */
  at: number;
  text: string;
  /** How good the result is for the sorcerer right now (Controlled Chaos keeps the better of two rolls). */
  score(s: CombatState, h: Combatant): number;
  /** Applies the result; absent when the engine cannot apply it by the book and the GM narrates it. */
  apply?(ctx: Ctx, s: CombatState, h: Combatant): void;
}

const fixed = (n: number) => (): number => n;
const foesWithin = (s: CombatState, h: Combatant, ft: number): Combatant[] => enemiesOf(s, h).filter((e) => e.hp > 0 && distance(e.pos, h.pos) <= ft);
const othersWithin = (s: CombatState, h: Combatant, ft: number): Combatant[] => s.combatants.filter((o) => o.id !== h.id && alive(o) && distance(o.pos, h.pos) <= ft);

/** Where a companion teleports away from foes: the free cell it can see within `ft` farthest from the nearest foe. */
function escapeCell(s: CombatState, h: Combatant, ft: number): { x: number; y: number } | undefined {
  const foes = enemiesOf(s, h).filter((e) => e.hp > 0);
  if (foes.length === 0) return undefined;
  const cells = Math.floor(ft / 5);
  let best: { x: number; y: number } | undefined;
  let bestD = Math.min(...foes.map((e) => distance(e.pos, h.pos)));
  for (let dy = -cells; dy <= cells; dy++) for (let dx = -cells; dx <= cells; dx++) {
    const p = { x: h.pos.x + dx, y: h.pos.y + dy };
    if (teleportBlock(s, h, p, ft)) continue;
    const near = Math.min(...foes.map((e) => distance(e.pos, p)));
    if (near > bestD) { bestD = near; best = p; }
  }
  return best;
}

const threatened = (s: CombatState, h: Combatant): boolean => h.hp <= h.maxHp / 2 && foesWithin(s, h, 5).length > 0;

const SURGES: Surge[] = [
  { at: 1, text: "Roll on this table at the start of each of your turns for the next minute, ignoring this result on subsequent rolls.", score: fixed(0),
    apply: (_c, s, h) => setTag(h, "wm-repeat-until:", oneMinute(s)) },
  { at: 3, text: "For the next minute, you can see any invisible creature if you have line of sight to it.", score: fixed(3) },
  { at: 5, text: "A modron chosen and controlled by the DM appears in an unoccupied space within 5 feet of you, then disappears 1 minute later.", score: fixed(2) },
  { at: 7, text: "You cast fireball as a 3rd-level spell centered on yourself.", score: fixed(-5),
    apply: (ctx, s, h) => {
      // Fireball (PHB p.241): 20-foot-radius sphere, Dexterity save, 8d6 fire, half on a success. Centered on the sorcerer, who is in it.
      const cells = areaCells(s.env, "sphere", h.pos, h.pos, 20);
      const inside = s.combatants.filter((o) => alive(o) && cells.some((p) => samePos(p, o.pos)));
      const dmg = d(ctx, s, "Wild surge fireball 8d6", "8d6");
      const dc = h.spellDc ?? 10;
      for (const t of inside) {
        const r = rollSave(ctx, s, t, "dex", dc, { magic: true, coverFrom: h.pos, label: `${t.name} DEX save vs Fireball`, against: ["fire"] });
        const n = saveDamage(t, "dex", r.success, dmg, true);
        if (n > 0) applyDamage(ctx, s, t, n, "fire", { magical: true, source: "Fireball (wild surge)", by: h });
      }
      fx(s, h, "Fireball", "aura", { damageType: "fire" });
    } },
  { at: 9, text: "You cast magic missile as a 5th-level spell.", score: (s, h) => (enemiesOf(s, h).some((e) => e.hp > 0 && distance(e.pos, h.pos) <= 120 && canSee(s, h, e)) ? 6 : 2),
    apply: (ctx, s, h) => {
      // Magic Missile (PHB p.257) at 5th level: seven darts of 1d4 + 1 force, each hitting automatically. The darts strike at the same
      // time, so the die is rolled once for all of them (PHB p.196). Darts go to the weakest visible foe first.
      const foes = enemiesOf(s, h).filter((e) => e.hp > 0 && distance(e.pos, h.pos) <= 120 && canSee(s, h, e)).sort((a, b) => a.hp - b.hp);
      if (foes.length === 0) { log(s, "The surge's darts find no target.", "spell"); return; }
      const per = d(ctx, s, "Wild surge magic missile 1d4+1", "1d4+1");
      const plan: Combatant[] = [];
      let i = 0, assigned = 0;
      for (let k = 0; k < 7; k++) {
        const t = foes[Math.min(i, foes.length - 1)] as Combatant;
        plan.push(t);
        assigned += per;
        if (assigned >= t.hp && i < foes.length - 1) { i += 1; assigned = 0; }
      }
      for (const t of plan) if (alive(t)) applyDamage(ctx, s, t, per, "force", { magical: true, source: "Magic Missile (wild surge)", by: h });
      fx(s, h, "Magic Missile", "strike", { damageType: "force" });
    } },
  { at: 11, text: "Roll a d10. Your height changes by a number of inches equal to the roll: shorter on an odd roll, taller on an even one.", score: fixed(2) },
  { at: 13, text: "You cast confusion centered on yourself.", score: fixed(-4) },
  { at: 15, text: "For the next minute, you regain 5 hit points at the start of each of your turns.", score: fixed(6), apply: (_c, s, h) => setTag(h, "wm-regen-until:", oneMinute(s)) },
  { at: 17, text: "You grow a long beard made of feathers that remains until you sneeze, at which point the feathers explode out from your face.", score: fixed(2) },
  { at: 19, text: "You cast grease centered on yourself.", score: fixed(-1) },
  { at: 21, text: "Creatures have disadvantage on saving throws against the next spell you cast in the next minute that involves a saving throw.", score: fixed(5),
    apply: (_c, s, h) => setTag(h, "wm-hexsave-until:", oneMinute(s)) },
  { at: 23, text: "Your skin turns a vibrant shade of blue. A remove curse spell can end this effect.", score: fixed(2) },
  { at: 25, text: "An eye appears on your forehead for the next minute: advantage on Wisdom (Perception) checks that rely on sight.", score: fixed(2),
    apply: (_c, s, h) => {
      setTag(h, "wm-eye-until:", oneMinute(s));
      // Advantage on Perception: +5 to passive Perception (PHB p.175), the "advantage-perception" tag of combat.ts.
      if (!h.effects.includes("advantage-perception")) { h.effects.push("advantage-perception"); h.effects.push("wm-eye-added"); }
    } },
  { at: 27, text: "For the next minute, all your spells with a casting time of 1 action have a casting time of 1 bonus action.", score: fixed(6),
    apply: (_c, s, h) => setTag(h, "wm-quick-until:", oneMinute(s)) },
  { at: 29, text: "You teleport up to 60 feet to an unoccupied space of your choice that you can see.", score: (s, h) => (threatened(s, h) ? 5 : 3),
    apply: (ctx, s, h) => {
      if (h.kind === "companion") {
        const to = threatened(s, h) ? escapeCell(s, h, 60) : undefined;
        if (to) teleport(ctx, s, h, to, "wild surge"); else log(s, `${h.name} chooses to stay put.`, "move");
      } else if (s.order[s.turnIndex] === h.id) h.flags.push("turn:wm-tp60");
      else log(s, `${h.name} may teleport up to 60 ft now (the GM moves them).`, "move");
    } },
  { at: 31, text: "You are transported to the Astral Plane until the end of your next turn, then return to the space you left or the nearest unoccupied one.", score: fixed(-3) },
  { at: 33, text: "Maximize the damage of the next damaging spell you cast within the next minute.", score: fixed(6),
    apply: (_c, s, h) => setTag(h, "wm-max-until:", oneMinute(s)) },
  { at: 35, text: "Roll a d10. Your age changes by that many years: younger on an odd roll (minimum 1 year old), older on an even one.", score: fixed(2) },
  { at: 37, text: "1d6 flumphs controlled by the DM appear in unoccupied spaces within 60 feet of you and are frightened of you. They vanish after 1 minute.", score: fixed(2) },
  { at: 39, text: "You regain 2d10 hit points.", score: (_s, h) => (h.hp < h.maxHp ? 6 : 2),
    apply: (ctx, s, h) => { healCombatant(s, h, d(ctx, s, "Wild surge healing 2d10", "2d10")); } },
  { at: 41, text: "You turn into a potted plant until the start of your next turn: incapacitated and vulnerable to all damage. At 0 hit points the pot breaks and your form reverts.", score: fixed(-6),
    apply: (_c, s, h) => {
      if (h.concentration) endConcentration(s, h, `${h.name} loses concentration on ${h.concentration.spell} (a potted plant cannot concentrate).`);
      addCondition(h, { name: "incapacitated", sourceId: `wm-plant@${h.id}` });
      const added = ALL_DAMAGE.filter((t) => !h.vuln.includes(t));
      h.vuln.push(...added);
      h.effects.push(`wm-plant:${added.join(",")}`);
    } },
  { at: 43, text: "For the next minute, you can teleport up to 20 feet as a bonus action on each of your turns.", score: fixed(4), apply: (_c, s, h) => setTag(h, "wm-blink-until:", oneMinute(s)) },
  { at: 45, text: "You cast levitate on yourself.", score: fixed(-1) },
  { at: 47, text: "A unicorn controlled by the DM appears in a space within 5 feet of you, then disappears 1 minute later.", score: fixed(3) },
  { at: 49, text: "You can't speak for the next minute. Whenever you try, pink bubbles float out of your mouth.", score: fixed(-3) },
  { at: 51, text: "A spectral shield hovers near you for the next minute, granting a +2 bonus to AC and immunity to magic missile.", score: fixed(7),
    apply: (_c, s, h) => {
      if (!h.effects.includes("ac+2:wm-shield")) { h.ac += 2; h.effects.push("ac+2:wm-shield"); }
      setTag(h, "wm-shield-until:", oneMinute(s));
    } },
  { at: 53, text: "You are immune to being intoxicated by alcohol for the next 5d6 days.", score: fixed(2) },
  { at: 55, text: "Your hair falls out but grows back within 24 hours.", score: fixed(2) },
  { at: 57, text: "For the next minute, any flammable object you touch that isn't being worn or carried by another creature bursts into flame.", score: fixed(2) },
  { at: 59, text: "You regain your lowest-level expended spell slot.", score: (_s, h) => (expendedSlot(h) ? 6 : 2),
    apply: (_c, s, h) => {
      const i = expendedSlot(h);
      if (!i) { log(s, `${h.name} has no expended spell slot to regain.`, "spell"); return; }
      h.slots[i - 1] = (h.slots[i - 1] ?? 0) + 1;
      log(s, `${h.name} regains a level ${i} spell slot.`, "spell");
    } },
  { at: 61, text: "For the next minute, you must shout when you speak.", score: fixed(2) },
  { at: 63, text: "You cast fog cloud centered on yourself.", score: fixed(0) },
  { at: 65, text: "Up to three creatures you choose within 30 feet of you take 4d10 lightning damage.", score: (s, h) => (foesWithin(s, h, 30).some((e) => canSee(s, h, e)) ? 6 : 2),
    apply: (ctx, s, h) => {
      const picks = foesWithin(s, h, 30).filter((e) => canSee(s, h, e)).sort((a, b) => b.hp - a.hp).slice(0, 3);
      if (picks.length === 0) { log(s, "The surge's lightning finds no foe to strike.", "spell"); return; }
      // One effect damaging several creatures at once: one roll for all of them (PHB p.196).
      const n = d(ctx, s, "Wild surge lightning 4d10", "4d10");
      for (const t of picks) applyDamage(ctx, s, t, n, "lightning", { magical: true, source: "wild surge lightning", by: h });
      fx(s, h, "Wild Magic Surge", "strike", { damageType: "lightning" });
    } },
  { at: 67, text: "You are frightened by the nearest creature until the end of your next turn.", score: fixed(-3),
    apply: (_c, s, h) => {
      const near = s.combatants.filter((o) => o.id !== h.id && alive(o)).sort((a, b) => distance(a.pos, h.pos) - distance(b.pos, h.pos))[0];
      if (near && addCondition(h, { name: "frightened", sourceId: near.id, expiresRound: nextTurnRound(s, h) })) log(s, `${h.name} is frightened of ${near.name}.`, "condition");
    } },
  { at: 69, text: "Each creature within 30 feet of you becomes invisible for the next minute; it ends on a creature when it attacks or casts a spell.", score: fixed(1),
    apply: (_c, s, h) => {
      for (const o of othersWithin(s, h, 30)) {
        addCondition(o, { name: "invisible", sourceId: `wm-invis@${h.id}` });
        if (!o.effects.includes(`wm-invis@${h.id}`)) o.effects.push(`wm-invis@${h.id}`);
      }
      setTag(h, "wm-invis-until:", oneMinute(s));
    } },
  { at: 71, text: "You gain resistance to all damage for the next minute.", score: fixed(8), apply: (_c, s, h) => setTag(h, "wm-resist-until:", oneMinute(s)) },
  { at: 73, text: "A random creature within 60 feet of you becomes poisoned for 1d4 hours.", score: fixed(0),
    apply: (ctx, s, h) => {
      const pool = othersWithin(s, h, 60);
      if (pool.length === 0) return;
      const t = ctx.rng.pick(pool);
      const hours = d(ctx, s, "Hours of poison 1d4", "1d4");
      if (addCondition(t, { name: "poisoned", sourceId: `wm-poison@${h.id}` })) log(s, `${t.name} is poisoned for ${hours} hour${hours > 1 ? "s" : ""}.`, "condition");
    } },
  { at: 75, text: "You glow with bright light in a 30-foot radius for the next minute; a creature that ends its turn within 5 feet of you is blinded until the end of its next turn.", score: fixed(3),
    apply: (_c, s, h) => setTag(h, "wm-glow-until:", oneMinute(s)) },
  { at: 77, text: "You cast polymorph on yourself. If you fail the saving throw, you turn into a sheep for the spell's duration.", score: fixed(-4) },
  { at: 79, text: "Illusory butterflies and flower petals flutter in the air within 10 feet of you for the next minute.", score: fixed(2) },
  { at: 81, text: "You can take one additional action immediately.", score: (s, h) => (s.order[s.turnIndex] === h.id ? 8 : 2),
    apply: (_c, s, h) => {
      if (s.order[s.turnIndex] !== h.id) { log(s, `${h.name} may take one more action right away (the GM runs it, outside the turn).`, "info"); return; }
      h.turn.action = true;
      log(s, `${h.name} gains one more action.`, "info");
    } },
  { at: 83, text: "Each creature within 30 feet of you takes 1d10 necrotic damage. You regain hit points equal to the sum of the necrotic damage dealt.", score: (s, h) => (othersWithin(s, h, 30).some((o) => !hostile(h, o)) ? 1 : foesWithin(s, h, 30).length > 0 ? 5 : 2),
    apply: (ctx, s, h) => {
      const victims = othersWithin(s, h, 30);
      if (victims.length === 0) return;
      const n = d(ctx, s, "Wild surge necrotic 1d10", "1d10");
      let sum = 0;
      for (const t of victims) sum += applyDamage(ctx, s, t, n, "necrotic", { magical: true, source: "wild surge", by: h });
      if (sum > 0) healCombatant(s, h, sum);
    } },
  { at: 85, text: "You cast mirror image.", score: fixed(5) },
  { at: 87, text: "You cast fly on a random creature within 60 feet of you.", score: fixed(1) },
  { at: 89, text: "You become invisible for the next minute and other creatures can't hear you; it ends if you attack or cast a spell.", score: fixed(5),
    apply: (_c, s, h) => {
      addCondition(h, { name: "invisible", sourceId: `wm-unseen@${h.id}` });
      if (!h.effects.includes("wm-unseen")) h.effects.push("wm-unseen");
      setTag(h, "wm-unseen-until:", oneMinute(s));
    } },
  { at: 91, text: "If you die within the next minute, you immediately come back to life as if by the reincarnate spell.", score: fixed(4) },
  { at: 93, text: "Your size increases by one size category for the next minute.", score: fixed(2),
    apply: (_c, s, h) => {
      const i = SIZES.indexOf(h.size);
      if (i < 0 || i >= SIZES.length - 1) return;
      if (tagOf(h, "wm-size:") === undefined) h.effects.push(`wm-size:${h.size}`);
      h.size = SIZES[i + 1] as string;
      setTag(h, "wm-size-until:", oneMinute(s));
      log(s, `${h.name} grows to ${h.size} size.`, "condition");
    } },
  { at: 95, text: "You and all creatures within 30 feet of you gain vulnerability to piercing damage for the next minute.", score: fixed(-3),
    apply: (_c, s, h) => {
      for (const o of [h, ...othersWithin(s, h, 30)]) if (!o.vuln.includes("piercing")) { o.vuln.push("piercing"); o.effects.push(`wm-pierce@${h.id}`); }
      setTag(h, "wm-pierce-until:", oneMinute(s));
    } },
  { at: 97, text: "You are surrounded by faint, ethereal music for the next minute.", score: fixed(2) },
  { at: 99, text: "You regain all expended sorcery points.", score: (_s, h) => (points(h) < Number(tagOf(h, "sorc-spmax:") ?? 0) ? 9 : 2),
    apply: (_c, s, h) => {
      const max = Number(tagOf(h, "sorc-spmax:") ?? points(h));
      h.uses[`feat:${SP}`] = Math.max(points(h), max);
      log(s, `${h.name} regains every sorcery point (${max}).`, "spell");
    } },
];

/** Surge entries the engine applies by the book (the others are narrated). Exported for the tests and the GM tools. */
export const SURGE_TABLE: readonly { at: number; text: string; applied: boolean }[] = SURGES.map((x) => ({ at: x.at, text: x.text, applied: x.apply !== undefined }));

/** Lowest spell level with an expended slot (from the maximum recorded at the start of the fight), or 0. */
function expendedSlot(h: Combatant): number {
  const max = (tagOf(h, "sorc-maxslots:") ?? "").split(",").map(Number);
  for (let i = 0; i < 9; i++) if ((max[i] ?? 0) > (h.slots[i] ?? 0)) return i + 1;
  return 0;
}

const surgeFor = (n: number): Surge => SURGES[Math.floor((n - 1) / 2)] as Surge;
const pairLabel = (x: Surge): string => `${String(x.at).padStart(2, "0")}-${x.at === 99 ? "00" : String(x.at + 1).padStart(2, "0")}`;

/** Rolls on the Wild Magic Surge table and applies the result. `repeat`: a roll for result 01-02 (which it ignores and rerolls). */
export function wildSurge(ctx: Ctx, s: CombatState, h: Combatant, repeat = false): void {
  const once = (): Surge => {
    for (;;) {
      const n = ctx.rng.int(1, 100);
      log(s, `${h.name} rolls on the Wild Magic Surge table: ${n === 100 ? "00" : n}.`, "info", [{ kind: "check", label: "Wild Magic Surge d100", sides: 100, dice: [n], kept: [n], modifier: 0, total: n, outcome: "info" }]);
      const x = surgeFor(n);
      if (!(repeat && x.at === 1)) return x;
    }
  };
  let x = once();
  // Controlled Chaos (PHB p.103): roll twice and use either number.
  if (hasF(h, "Controlled Chaos")) {
    const y = once();
    if (y.score(s, h) > x.score(s, h)) x = y;
    log(s, `${h.name} bends the chaos and keeps ${pairLabel(x)} (Controlled Chaos).`, "info");
  }
  log(s, `Wild Magic Surge (${pairLabel(x)}): ${x.text}${x.apply ? "" : " [narrated]"}`, "spell");
  fx(s, h, "Wild Magic Surge", "buff");
  x.apply?.(ctx, s, h);
}

// ---------------------------------------------------------------- durations

function endInvisibility(s: CombatState, c: Combatant, marker: string, sourceId: string, why: string): void {
  if (!c.effects.includes(marker)) return;
  c.effects = c.effects.filter((e) => e !== marker);
  const had = c.conditions.some((x) => x.name === "invisible" && x.sourceId === sourceId);
  c.conditions = c.conditions.filter((x) => !(x.name === "invisible" && x.sourceId === sourceId));
  if (had) log(s, `${c.name} becomes visible (${why}).`, "condition");
}

function endPlant(s: CombatState, h: Combatant, why: string): void {
  const v = tagOf(h, "wm-plant:");
  if (v === undefined) return;
  dropTag(h, "wm-plant:");
  const added = v ? v.split(",") : [];
  h.vuln = h.vuln.filter((t) => !added.includes(t));
  h.conditions = h.conditions.filter((x) => !(x.name === "incapacitated" && x.sourceId === `wm-plant@${h.id}`));
  log(s, `${h.name} is no longer a potted plant (${why}).`, "condition");
}

/** Ends the surge effects of `h` whose minute has run out. */
function expire(ctx: Ctx, s: CombatState, h: Combatant): void {
  for (const k of ["wm-repeat-until:", "wm-regen-until:", "wm-hexsave-until:", "wm-quick-until:", "wm-max-until:", "wm-blink-until:", "wm-resist-until:", "wm-glow-until:"]) if (expired(s, h, k)) dropTag(h, k);
  if (expired(s, h, "wm-eye-until:")) {
    dropTag(h, "wm-eye-until:");
    if (h.effects.includes("wm-eye-added")) h.effects = h.effects.filter((e) => e !== "wm-eye-added" && e !== "advantage-perception");
  }
  if (expired(s, h, "wm-shield-until:")) {
    dropTag(h, "wm-shield-until:");
    if (h.effects.includes("ac+2:wm-shield")) { h.ac -= 2; h.effects = h.effects.filter((e) => e !== "ac+2:wm-shield"); log(s, `${h.name}'s spectral shield fades.`, "condition"); }
  }
  if (expired(s, h, "wm-invis-until:")) {
    dropTag(h, "wm-invis-until:");
    for (const o of s.combatants) endInvisibility(s, o, `wm-invis@${h.id}`, `wm-invis@${h.id}`, "a minute has passed");
  }
  if (expired(s, h, "wm-unseen-until:")) { dropTag(h, "wm-unseen-until:"); endInvisibility(s, h, "wm-unseen", `wm-unseen@${h.id}`, "a minute has passed"); }
  if (expired(s, h, "wm-size-until:")) {
    dropTag(h, "wm-size-until:");
    const was = tagOf(h, "wm-size:");
    if (was) { h.size = was; dropTag(h, "wm-size:"); log(s, `${h.name} returns to ${was} size.`, "condition"); }
  }
  if (expired(s, h, "wm-pierce-until:")) {
    dropTag(h, "wm-pierce-until:");
    for (const o of s.combatants) if (o.effects.includes(`wm-pierce@${h.id}`)) { o.effects = o.effects.filter((e) => e !== `wm-pierce@${h.id}`); o.vuln = o.vuln.filter((t) => t !== "piercing"); }
  }
  void ctx;
}

const active = (h: Combatant, k: string): boolean => tagOf(h, k) !== undefined;

export const wild: SubclassHooks = {
  pools(data, ch) {
    // Tides of Chaos (PHB p.103): once per long rest (a surge also gives it back, see afterCast).
    const p: Record<string, Pool> = {};
    if (hasSubFeature(data, ch, TIDES)) p[TIDES] = { max: 1, per: "long" };
    return p;
  },
  build(data, ch, c) {
    // What surge results 59-60 and 99-00 restore up to: the slot maximums and the sorcery points of a full rest.
    c.effects.push(`sorc-maxslots:${maxSlots(data, ch).join(",")}`, `sorc-spmax:${featurePools(data, ch)[SP]?.max ?? 0}`);
  },

  // ---- Tides of Chaos: armed before the roll, spent on the next attack roll or saving throw of the sorcerer.
  attackMods(_s, h, attacker) {
    if (attacker.id !== h.id || !h.flags.includes("tides-armed") || left(h, TIDES) < 1) return;
    spend(h, TIDES);
    h.flags = h.flags.filter((f) => f !== "tides-armed");
    return { adv: ["Tides of Chaos"] };
  },
  saveAdvantage(s, h, c) {
    if (c.id !== h.id || !h.flags.includes("tides-armed") || left(h, TIDES) < 1) return false;
    spend(h, TIDES);
    h.flags = h.flags.filter((f) => f !== "tides-armed");
    log(s, `${h.name} calls on the Tides of Chaos (advantage).`, "info");
    return true;
  },

  // ---- Bend Luck (PHB p.103): another creature's attack roll or failed save, after the roll.
  afterRoll(ctx, s, h, attacker, target, _opt, r) {
    if (!hasF(h, "Bend Luck") || attacker.id === h.id || !reacts(h) || points(h) < 2 || !canSee(s, h, attacker)) return;
    let sign = 0;
    // Help an ally's miss that 1d4 turns into a hit at least half the time; spoil a foe's hit on h's side the same way.
    if (!hostile(h, attacker) && hostile(h, target) && !r.hit && r.d20 !== 1 && r.ac - r.total <= 3) sign = 1;
    else if (hostile(h, attacker) && !hostile(h, target) && r.hit && !r.crit && r.d20 !== 20 && r.total - r.ac <= 2) sign = -1;
    if (sign === 0) return;
    h.turn.reaction = false;
    spend(h, SP, 2);
    const n = d(ctx, s, `${h.name} bends luck (${sign > 0 ? "+" : "-"}1d4 on ${attacker.name}'s attack, 2 sorcery points)`, "1d4");
    return { add: sign * n };
  },
  saveFail(ctx, s, h, c, _ability, info) {
    if (!hasF(h, "Bend Luck") || c.id === h.id || hostile(h, c) || !reacts(h) || points(h) < 2 || !canSee(s, h, c)) return;
    const short = info.dc - info.total;
    if (short < 1 || short > 3) return;
    h.turn.reaction = false;
    spend(h, SP, 2);
    const n = d(ctx, s, `${h.name} bends luck (+1d4 on ${c.name}'s save, 2 sorcery points)`, "1d4");
    return { add: n, note: `Bend Luck +${n}` };
  },

  // ---- surge effects that act through hooks
  resists(_s, h, target) { return target.id === h.id && active(h, "wm-resist-until:"); },
  damageTaken(_ctx, s, h, target, amount, _type, info) {
    // The spectral shield's immunity to magic missile.
    if (target.id === h.id && h.effects.includes("ac+2:wm-shield") && /^magic missile/i.test(info.source ?? "")) { log(s, `${h.name}'s spectral shield stops the magic missile.`, "spell"); return 0; }
    return amount;
  },
  afterDamage(_ctx, s, h, target) { if (target.id === h.id && h.hp <= 0) endPlant(s, h, "the pot breaks"); },
  spellSave(_ctx, _s, h, caster) { return caster.id === h.id && active(h, "wm-hexsave-until:") ? { disadvantage: true } : undefined; },
  castKind(_s, h, _spell, kind) { return kind === "action" && active(h, "wm-quick-until:") ? "bonus" : kind; },
  spellDice(ctx, s, h, caster, spell, r) {
    if (caster.id !== h.id || r.kind !== "damage") return;
    let rolls = [...r.rolls];
    // Surge 33-34: maximize the damage of the next damaging spell.
    if (active(h, "wm-max-until:")) rolls = rolls.map(() => r.sides);
    // Spell Bombardment (PHB p.103): once per turn, a die showing its highest number is rolled again and the roll added.
    if (hasF(h, "Spell Bombardment") && rolls.includes(r.sides) && !usedThisTurn(s, h, "bombard") && oncePerTurn(s, h, "bombard")) {
      const n = ctx.rng.int(1, r.sides);
      log(s, `${h.name}'s Spell Bombardment adds ${n} to ${spell.name}.`, "damage", [{ kind: "damage", label: "Spell Bombardment", sides: r.sides, dice: [n], kept: [n], modifier: 0, total: n, outcome: "info" }]);
      rolls.push(n);
    }
    return rolls;
  },
  whenHit(_ctx, s, h, attacker) {
    endInvisibility(s, attacker, `wm-invis@${h.id}`, `wm-invis@${h.id}`, "it attacked");
    if (attacker.id === h.id) endInvisibility(s, h, "wm-unseen", `wm-unseen@${h.id}`, "it attacked");
  },
  onMiss(_ctx, s, h, attacker) {
    endInvisibility(s, attacker, `wm-invis@${h.id}`, `wm-invis@${h.id}`, "it attacked");
    if (attacker.id === h.id) endInvisibility(s, h, "wm-unseen", `wm-unseen@${h.id}`, "it attacked");
  },
  afterCast(ctx, s, h, caster, spell) {
    endInvisibility(s, caster, `wm-invis@${h.id}`, `wm-invis@${h.id}`, "it cast a spell");
    if (caster.id !== h.id) return;
    endInvisibility(s, h, "wm-unseen", `wm-unseen@${h.id}`, "it cast a spell");
    // One-shot surge effects end with the spell they applied to (before this cast's own surge can start new ones).
    if (spell.mechanics.save) dropTag(h, "wm-hexsave-until:");
    if ((spell.mechanics.damage ?? []).length > 0) dropTag(h, "wm-max-until:");
    if (!hasF(h, "Wild Magic Surge") || !surgeSpell(spell)) return;
    if (left(h, TIDES) < 1 && hasF(h, TIDES)) {
      // Tides of Chaos (PHB p.103): while it is spent the DM has the spell surge, and the sorcerer regains it.
      log(s, `The Tides of Chaos pull back: ${h.name}'s magic surges.`, "spell");
      h.uses[`feat:${TIDES}`] = 1;
      wildSurge(ctx, s, h);
      return;
    }
    const n = ctx.rng.int(1, 20);
    log(s, `${h.name}'s wild magic d20: ${n}${n === 1 ? " — a surge!" : "."}`, "info", [{ kind: "check", label: "Wild Magic Surge d20", sides: 20, dice: [n], kept: [n], modifier: 0, total: n, against: { label: "DC", value: 2 }, outcome: n === 1 ? "failure" : "success" }]);
    if (n === 1) wildSurge(ctx, s, h);
  },

  turnStart(ctx, s, h) {
    endPlant(s, h, "its next turn starts");
    expire(ctx, s, h);
    if (h.dead) return;
    if (active(h, "wm-regen-until:")) { log(s, `${h.name} regenerates (wild surge).`, "heal"); healCombatant(s, h, 5); }
    if (active(h, "wm-repeat-until:") && !isIncapacitated(h)) wildSurge(ctx, s, h, true);
  },
  anyTurnEnd(_ctx, s, h, actor) {
    // Surge 75-76: a creature ending its turn within 5 feet of the glowing sorcerer is blinded until the end of its next turn.
    if (!active(h, "wm-glow-until:") || actor.id === h.id || !alive(actor) || distance(actor.pos, h.pos) > 5) return;
    if (addCondition(actor, { name: "blinded", sourceId: `wm-glow@${h.id}`, expiresRound: s.round + 1 })) log(s, `${actor.name} is blinded by ${h.name}'s glow.`, "condition");
  },

  rows(_ctx, s, h, why) {
    const rows = [];
    if (hasF(h, TIDES)) {
      const armed = h.flags.includes("tides-armed");
      rows.push({ id: "sub-tides", name: TIDES, cost: "free" as const, target: "none" as const, toggle: true, on: armed,
        detail: `advantage on your next attack roll or saving throw (${left(h, TIDES)} left)`, blocked: armed ? why() : why([left(h, TIDES) > 0, "used; returns on a long rest or after a surge"]) });
    }
    if (h.flags.includes("turn:wm-tp60")) rows.push({ id: "sub-wm-teleport", name: "Wild surge: teleport", cost: "free" as const, target: "point" as const, detail: "teleport up to 60 ft to a space you can see", blocked: why() });
    if (active(h, "wm-blink-until:")) rows.push({ id: "sub-wm-blink", name: "Wild surge: blink", cost: "bonus" as const, target: "point" as const, detail: "teleport up to 20 ft to a space you can see", blocked: why([h.turn.bonus, "no bonus action left"]) });
    void s;
    return rows;
  },
  use(ctx, s, h, id, _t, aim) {
    if (id === "sub-tides") {
      if (h.flags.includes("tides-armed")) { h.flags = h.flags.filter((f) => f !== "tides-armed"); log(s, `${h.name} lets the Tides of Chaos be.`, "system"); return; }
      if (left(h, TIDES) < 1) throw new Error("Tides of Chaos is used; it returns on a long rest or after a surge");
      h.flags.push("tides-armed");
      log(s, `${h.name} readies the Tides of Chaos for the next attack roll or saving throw.`, "system");
      return;
    }
    if (id === "sub-wm-teleport" || id === "sub-wm-blink") {
      const ft = id === "sub-wm-teleport" ? 60 : 20;
      const block = teleportBlock(s, h, aim.point, ft);
      if (block) throw new Error(block);
      if (id === "sub-wm-blink") { if (!h.turn.bonus) throw new Error("no bonus action left"); h.turn.bonus = false; }
      else h.flags = h.flags.filter((f) => f !== "turn:wm-tp60");
      teleport(ctx, s, h, aim.point as { x: number; y: number }, "wild magic");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    // Companions keep Tides of Chaos ready for their next attack roll or save; the wild surge it invites gives it back.
    if (usable("sub-tides") && !h.flags.includes("tides-armed")) tryUse("sub-tides");
    void s;
    return false;
  },
  aiAfter(_ctx, s, h, usable, tryUse) {
    if (usable("sub-wm-blink") && threatened(s, h)) { const to = escapeCell(s, h, 20); if (to) tryUse("sub-wm-blink", { point: to }); }
    if (usable("sub-wm-teleport") && threatened(s, h)) { const to = escapeCell(s, h, 60); if (to) tryUse("sub-wm-teleport", { point: to }); }
  },
};

