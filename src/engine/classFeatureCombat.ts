/**
 * Core class features in a fight that are neither attacks nor spells: auras (Aura of Courage), save helpers (Countercharm, Diamond Soul,
 * Flash of Genius, Protection of the Talisman), once-per-rest saves of a bad moment (Stroke of Luck, Slow Fall), capstones that refill
 * a pool on initiative (Superior Inspiration, Perfect Self), monk actions (Stillness of Mind, Empty Body), Cleansing Touch, and the
 * opposed ability checks grapples use (Reliable Talent, Indomitable Might, Hex, Pact of the Talisman).
 *
 * Rules (paraphrased) from the PHB class chapters: Countercharm p.54, Superior Inspiration p.54, Slow Fall p.78, Stillness of Mind p.79,
 * Diamond Soul p.79, Empty Body p.79, Perfect Self p.79, Aura of Courage p.85, Cleansing Touch p.85, Reliable Talent p.96, Stroke of
 * Luck p.96, Indomitable Might p.49; grapples PHB p.195; Flash of Genius TCE p.13; Pact of the Talisman TCE p.71; Protection of the
 * Talisman XGtE p.57.
 */
import {
  type Combatant, type CombatState, type Ctx, acEffectBonus, alive, canSee, conscious, distance, hasCondition, isIncapacitated, isRaging, log,
} from "./combat.js";
import { roll, rollD20 } from "./dice.js";
import type { FeatureRow } from "./features.js";
import { emitFx } from "./fx.js";
import { hashSeed } from "./rng.js";
import { abilityMod } from "./tables.js";
// Contest advantage from a subclass: Elegant Maneuver (subclass/rogue.ts), Peerless Athlete (subclass/paladin.ts).
import { subCheckAdvantage } from "./subclass/index.js";

const tag = (c: Combatant, prefix: string): string | undefined => c.effects.find((e) => e.startsWith(prefix))?.slice(prefix.length);
const left = (c: Combatant, pool: string): number => c.uses[`feat:${pool}`] ?? 0;
const spendPool = (c: Combatant, pool: string, n = 1): void => { c.uses[`feat:${pool}`] = left(c, pool) - n; };
const reacts = (c: Combatant): boolean => c.turn.reaction && conscious(c) && !isIncapacitated(c);

function featureFx(s: CombatState, c: Combatant, name: string, t: Combatant): void {
  emitFx({
    kind: "ability", name, source: "class", category: "buff", from: { ...c.pos }, to: { ...t.pos }, cells: [], impacts: [{ pos: { ...t.pos }, outcome: "buffed" }],
    damageType: "", seed: hashSeed(`${name}|${s.round}|${c.id}|${t.id}`),
  });
}

// ---------------------------------------------------------------- skill checks and contests

/** Reliable Talent (PHB p.96): skills the rogue is proficient in, where a d20 below 10 counts as 10. */
export const reliableIn = (c: Combatant, skill: string): boolean => (tag(c, "reliable:") ?? "").split(",").includes(skill);

const SKILL_ABILITY: Record<string, "str" | "dex"> = { athletics: "str", acrobatics: "dex" };

/** One side's best roll among `skills` for a check: d20 + skill bonus, with Reliable Talent, Indomitable Might, rage and Hex. */
function checkRoll(ctx: Ctx, s: CombatState, c: Combatant, skills: readonly string[]): { total: number; skill: string; d20: number; note: string } {
  const skill = [...skills].sort((a, b) => (c.skills[b] ?? 0) - (c.skills[a] ?? 0))[0] as string;
  const ab = SKILL_ABILITY[skill];
  // Giant's Might (Fighter, TCE p.45) carries "adv:str-checks": advantage on Strength checks, like rage. Elegant Maneuver (SCAG
  // p.136): advantage on the next Acrobatics or Athletics check this turn (subclass/rogue.ts).
  const adv = (ab === "str" && (isRaging(c) || c.effects.includes("adv:str-checks"))) || subCheckAdvantage(s, c, skill);
  const dis = c.exhaustion >= 1 || (ab !== undefined && c.effects.some((e) => e.startsWith(`hexcheck:${ab}@`)));
  const d = rollD20(ctx.rng, adv && !dis ? "advantage" : dis && !adv ? "disadvantage" : "normal");
  let kept = d.kept;
  const notes: string[] = [];
  if (dis && c.effects.some((e) => e.startsWith(`hexcheck:${ab}@`))) notes.push("hexed");
  if (kept < 10 && reliableIn(c, skill)) { kept = 10; notes.push("Reliable Talent"); }
  let total = kept + (c.skills[skill] ?? 0);
  // Indomitable Might (PHB p.49): a Strength check total below the Strength score uses the score instead.
  if (ab === "str" && c.effects.includes("indomitable-might") && total < c.abilities.str) { total = c.abilities.str; notes.push("Indomitable Might"); }
  void s;
  return { total, skill, d20: kept, note: notes.join(", ") };
}

/** Pact of the Talisman (TCE p.71): the wearer adds a d4 to a failed ability check, proficiency-bonus times per long rest. */
function talismanD4(ctx: Ctx, s: CombatState, c: Combatant, shortBy: number): number {
  if (!c.effects.includes("pact:talisman") || left(c, "Pact of the Talisman") < 1 || shortBy > 4 || shortBy <= 0) return 0;
  spendPool(c, "Pact of the Talisman");
  const r = roll("1d4", ctx.rng);
  log(s, `${c.name}'s talisman adds ${r.total} to the check (Pact of the Talisman).`, "info");
  return r.total;
}

/**
 * An opposed check (a grapple, an escape): `a` rolls its best of `aSkills` (+ aBonus) against `b`'s best of `bSkills`, or against a
 * fixed `dc` when `b` is undefined. A tie keeps things as they are, so `a`, who is trying to change them, needs to beat `b`. Returns
 * whether `a` wins.
 */
export function contest(ctx: Ctx, s: CombatState, a: Combatant, aSkills: readonly string[], b: Combatant | undefined, bSkills: readonly string[], aBonus: number, dc?: number): boolean {
  const ra = checkRoll(ctx, s, a, aSkills);
  let ta = ra.total + aBonus;
  const rb = b ? checkRoll(ctx, s, b, bSkills) : undefined;
  let tb = rb ? rb.total : (dc ?? 10);
  // A tie keeps the status quo: `a` needs to beat `b`; against a DC it needs to meet it.
  const aWins = (): boolean => (rb ? ta > tb : ta >= tb);
  if (!aWins()) ta += talismanD4(ctx, s, a, (rb ? tb + 1 : tb) - ta);
  if (aWins() && b && rb) tb += talismanD4(ctx, s, b, ta - tb);
  const won = aWins();
  const fmt = (c: Combatant, r: { total: number; skill: string; note: string }, t: number): string => `${c.name} ${r.skill} ${t}${r.note ? ` (${r.note})` : ""}`;
  log(s, `${fmt(a, ra, ta)} vs ${b && rb ? fmt(b, rb, tb) : `DC ${tb}`}: ${won ? `${a.name} wins` : `${a.name} fails`}.`, "info", [
    { kind: "check", label: `${a.name} ${ra.skill}`, sides: 20, dice: [ra.d20], kept: [ra.d20], modifier: ta - ra.d20, total: ta, outcome: won ? "success" : "failure" },
  ]);
  return won;
}

// ---------------------------------------------------------------- auras and grapples

/**
 * Aura of Courage (PHB p.85): a conscious paladin's allies within 10 ft (30 ft from 18th level) cannot be frightened. Grapples end
 * when the grappler is gone or incapacitated, or the grappled creature is out of its reach (PHB p.195, 290). Called whenever these
 * could have changed (turn starts, before attacks).
 */
export function featureAuras(s: CombatState): void {
  for (const p of s.combatants) {
    const feet = Number(tag(p, "aura-courage:") ?? 0);
    if (!feet || !conscious(p) || p.dead) continue;
    for (const o of s.combatants) {
      if (o.side !== p.side || o.dead || distance(o.pos, p.pos) > feet || !hasCondition(o, "frightened")) continue;
      o.conditions = o.conditions.filter((x) => x.name !== "frightened");
      log(s, `${o.name}'s fear fades in ${p.name}'s Aura of Courage.`, "condition");
    }
  }
  for (const o of s.combatants) {
    for (const g of o.conditions.filter((x) => x.name === "grappled")) {
      const by = s.combatants.find((x) => x.id === g.sourceId);
      if (!by) continue;
      const reach = Math.max(5, ...by.attacks.filter((a) => a.kind === "attack" && a.melee).map((a) => a.reach));
      const why = !alive(by) || by.hp <= 0 ? `${by.name} is down` : isIncapacitated(by) ? `${by.name} is incapacitated` : distance(by.pos, o.pos) > reach ? "out of reach" : undefined;
      if (!why || o.dead) continue;
      o.conditions = o.conditions.filter((x) => x !== g);
      o.effects = o.effects.filter((e) => !(e.startsWith("escape-dc:") && e.endsWith(`@${by.id}`)));
      log(s, `${o.name} is no longer grappled (${why}).`, "condition");
    }
  }
}

/** Initiative is rolled: Superior Inspiration (one Bardic Inspiration when none are left) and Perfect Self (4 ki when none are left). */
export function featureInitiative(s: CombatState, c: Combatant): void {
  if (c.effects.includes("superior-inspiration") && c.uses["feat:Bardic Inspiration"] === 0) { c.uses["feat:Bardic Inspiration"] = 1; log(s, `${c.name} regains one Bardic Inspiration (Superior Inspiration).`, "info"); }
  if (c.effects.includes("perfect-self") && c.uses["feat:Ki"] === 0) { c.uses["feat:Ki"] = 4; log(s, `${c.name} regains 4 ki points (Perfect Self).`, "info"); }
}

const EMPTY_BODY_RESIST = ["acid", "bludgeoning", "cold", "fire", "lightning", "necrotic", "piercing", "poison", "psychic", "radiant", "slashing", "thunder"].map((t) => `${t} (empty body)`);

/** Start of `c`'s turn: auras and grapples are checked. */
export function featureTurnStart(s: CombatState, c: Combatant): void {
  void c;
  featureAuras(s);
}

/** End of `c`'s turn: its Countercharm from last turn and an Empty Body past its minute end. */
export function featureTurnEnd(s: CombatState, c: Combatant): void {
  const cc = tag(c, "countercharm:");
  if (cc !== undefined && Number(cc) < s.round) { c.effects = c.effects.filter((e) => !e.startsWith("countercharm:")); log(s, `${c.name} stops performing (Countercharm ends).`, "condition"); }
  const eb = tag(c, "empty-body:");
  if (eb !== undefined && s.round >= Number(eb)) endEmptyBody(s, c);
}

function endEmptyBody(s: CombatState, c: Combatant): void {
  c.effects = c.effects.filter((e) => !e.startsWith("empty-body:"));
  c.resist = c.resist.filter((r) => !EMPTY_BODY_RESIST.includes(r));
  c.conditions = c.conditions.filter((x) => x.sourceId !== `${c.id}:empty-body`);
  log(s, `${c.name}'s Empty Body fades.`, "condition");
}

// ---------------------------------------------------------------- saves

/** Countercharm (PHB p.54): a performing bard's allies within 30 ft who can hear it have advantage on saves against charm and fear. */
export function featureSaveAdvantage(s: CombatState, c: Combatant, vs: readonly string[]): boolean {
  if (!vs.includes("charmed") && !vs.includes("frightened")) return false;
  if (hasCondition(c, "deafened")) return false;
  return s.combatants.some((b) => b.side === c.side && tag(b, "countercharm:") !== undefined && !isIncapacitated(b) && distance(b.pos, c.pos) <= 30);
}

/**
 * A save fell `shortBy` short: Protection of the Talisman (the wearer adds a d4, proficiency-bonus times per long rest, when 4 or less
 * would do) and Flash of Genius (an artificer within 30 ft who sees the saver adds its Int mod with its reaction, Int-mod times per long
 * rest, when that would do). Returns what was added.
 */
export function featureSaveBonus(ctx: Ctx, s: CombatState, c: Combatant, shortBy: number): number {
  if (shortBy <= 0) return 0;
  if (c.effects.includes("inv:protection-of-the-talisman") && left(c, "Protection of the Talisman") > 0 && shortBy <= 4) {
    spendPool(c, "Protection of the Talisman");
    const r = roll("1d4", ctx.rng);
    log(s, `${c.name}'s talisman adds ${r.total} to the save (Protection of the Talisman).`, "info");
    if (r.total >= shortBy) return r.total;
    return r.total + flashOfGenius(s, c, shortBy - r.total);
  }
  return flashOfGenius(s, c, shortBy);
}

function flashOfGenius(s: CombatState, c: Combatant, shortBy: number): number {
  const a = s.combatants.find((o) => o.side === c.side && o.effects.includes("flash-of-genius") && left(o, "Flash of Genius") > 0 && reacts(o)
    && abilityMod(o.abilities.int) >= shortBy && (o.id === c.id || (distance(o.pos, c.pos) <= 30 && canSee(s, o, c))) && !(o.kind === "pc" && o.flags.includes("off:flash")));
  if (!a) return 0;
  spendPool(a, "Flash of Genius");
  a.turn.reaction = false;
  const v = abilityMod(a.abilities.int);
  log(s, `${a.name} calls out a Flash of Genius (+${v}).`, "info");
  return v;
}

/** Diamond Soul (PHB p.79): a failed save may be rerolled for 1 ki. Returns true when the monk spends the ki. */
export function featureSaveReroll(s: CombatState, c: Combatant, label: string, total: number, dc: number): boolean {
  if (!c.effects.includes("diamond-soul") || left(c, "Ki") < 1 || isIncapacitated(c)) return false;
  spendPool(c, "Ki");
  log(s, `${label}: ${total} vs DC ${dc} — failure. ${c.name} spends 1 ki to reroll (Diamond Soul).`, "info");
  return true;
}

// ---------------------------------------------------------------- once-per-rest saves of a bad moment

/** Slow Fall (PHB p.78): the monk's reaction cuts falling damage by 5 × monk level. Returns the damage cut. */
export function slowFall(s: CombatState, c: Combatant, dmg: number): number {
  if (!c.effects.includes("slow-fall") || !reacts(c) || dmg <= 0) return 0;
  c.turn.reaction = false;
  const cut = Math.min(dmg, 5 * c.level);
  log(s, `${c.name} slows the fall (−${cut}).`, "info");
  return cut;
}

/** Stroke of Luck (PHB p.96): a missed attack becomes a hit, once per short rest. Players switch it on; companions use it on a sturdy foe. */
export function strokeOfLuck(s: CombatState, a: Combatant, t: Combatant): boolean {
  if (left(a, "Stroke of Luck") < 1) return false;
  const want = a.kind === "pc" ? a.flags.includes("luck-on") : a.kind === "companion" && t.hp >= 10 && t.side !== a.side;
  if (!want) return false;
  spendPool(a, "Stroke of Luck");
  a.flags = a.flags.filter((f) => f !== "luck-on");
  log(s, `${a.name} turns the miss into a hit (Stroke of Luck)!`, "info");
  return true;
}

// ---------------------------------------------------------------- feature rows

const bySpell = (s: CombatState, t: Combatant): Combatant[] => s.combatants.filter((o) => o.side !== t.side && o.concentration && (o.concentration.targets.includes(t.id)));

/** Feature-menu rows for these features (ids start with "feat-"). */
export function classFeatureRows(s: CombatState, c: Combatant, why: (...checks: [boolean, string][]) => string | undefined): FeatureRow[] {
  void s;
  const rows: FeatureRow[] = [];
  const actionOk: [boolean, string] = [c.turn.action, "no action left"];
  if (c.effects.includes("stillness-of-mind")) rows.push({ id: "feat-stillness", name: "Stillness of Mind", cost: "action", target: "none", detail: "end being charmed or frightened", blocked: why(actionOk, [hasCondition(c, "charmed") || hasCondition(c, "frightened"), "not charmed or frightened"]) });
  if (c.effects.includes("empty-body")) rows.push({ id: "feat-empty-body", name: "Empty Body", cost: "action", target: "none", detail: `4 ki: invisible for 1 minute, resistance to all but force damage (${left(c, "Ki")} ki)`, blocked: why(actionOk, [left(c, "Ki") >= 4, "needs 4 ki"], [tag(c, "empty-body:") === undefined, "already in effect"]) });
  if (c.effects.includes("countercharm")) rows.push({ id: "feat-countercharm", name: "Countercharm", cost: "action", target: "none", detail: "until the end of your next turn, allies within 30 ft have adv. on saves vs charm and fear", blocked: why(actionOk) });
  if (c.uses["feat:Cleansing Touch"] !== undefined) rows.push({ id: "feat-cleansing-touch", name: "Cleansing Touch", cost: "action", target: "ally", detail: `end a foe's spell on you or an ally you touch (${left(c, "Cleansing Touch")} left)`, blocked: why(actionOk, [left(c, "Cleansing Touch") > 0, "used; returns on a long rest"]) });
  if (c.uses["feat:Stroke of Luck"] !== undefined) rows.push({ id: "feat-stroke-of-luck", name: "Stroke of Luck", cost: "free", target: "none", toggle: true, on: c.flags.includes("luck-on"), detail: `turn your next miss into a hit (${left(c, "Stroke of Luck")} left)`, blocked: why([left(c, "Stroke of Luck") > 0 || c.flags.includes("luck-on"), "used; returns on a short rest"]) });
  if (c.effects.includes("flash-of-genius")) rows.push({ id: "feat-flash", name: "Flash of Genius (reaction)", cost: "free", target: "none", toggle: true, on: !c.flags.includes("off:flash"), detail: `add +${abilityMod(c.abilities.int)} to a failed save of yours or an ally within 30 ft (${left(c, "Flash of Genius")} left)`, blocked: why() });
  return rows;
}

/** Creatures a "feat-" row can be used on. */
export function classFeatureTargets(s: CombatState, c: Combatant, id: string): Combatant[] {
  if (id === "feat-cleansing-touch") return s.combatants.filter((o) => o.side === c.side && !o.dead && (o.id === c.id || distance(o.pos, c.pos) <= 5) && bySpell(s, o).length > 0);
  return [];
}

/** Uses a "feat-" row (the caller already checked it exists, is unblocked and the target is legal). */
export function useClassFeature(s: CombatState, c: Combatant, id: string, t: Combatant | undefined): void {
  const toggle = (f: string): void => { if (c.flags.includes(f)) c.flags = c.flags.filter((x) => x !== f); else c.flags.push(f); };
  if (id === "feat-stroke-of-luck") { toggle("luck-on"); log(s, `Stroke of Luck ${c.flags.includes("luck-on") ? "readied for your next miss" : "off"}.`, "system"); return; }
  if (id === "feat-flash") { toggle("off:flash"); log(s, `Flash of Genius ${c.flags.includes("off:flash") ? "off" : "on"}.`, "system"); return; }
  c.turn.action = false;
  if (id === "feat-stillness") {
    // One effect ends (PHB p.79): fear first, since it holds the monk back from its foe.
    const end = c.conditions.find((x) => x.name === "frightened") ?? c.conditions.find((x) => x.name === "charmed") as NonNullable<Combatant["conditions"][number]>;
    c.conditions = c.conditions.filter((x) => x !== end);
    if (end.sourceId) c.effects = c.effects.filter((e) => !(e.startsWith("menaced@") && e.startsWith(`menaced@${end.sourceId}:`)));
    log(s, `${c.name} stills their mind (no longer ${end.name}).`, "condition");
    featureFx(s, c, "Stillness of Mind", c);
    return;
  }
  if (id === "feat-empty-body") {
    spendPool(c, "Ki", 4);
    c.effects.push(`empty-body:${s.round + 10}`);
    c.resist.push(...EMPTY_BODY_RESIST);
    c.conditions.push({ name: "invisible", sourceId: `${c.id}:empty-body` });
    log(s, `${c.name} fades from sight (Empty Body).`, "condition");
    featureFx(s, c, "Empty Body", c);
    return;
  }
  if (id === "feat-countercharm") {
    c.effects = c.effects.filter((e) => !e.startsWith("countercharm:"));
    c.effects.push(`countercharm:${s.round}`);
    log(s, `${c.name} begins a counter-melody (Countercharm).`, "info");
    featureFx(s, c, "Countercharm", c);
    return;
  }
  if (id === "feat-cleansing-touch") {
    const target = t as Combatant;
    const caster = bySpell(s, target).sort((a, b) => b.level - a.level)[0] as Combatant;
    spendPool(c, "Cleansing Touch");
    const conc = caster.concentration as NonNullable<Combatant["concentration"]>;
    // What the spell put on the creature ends, as when the caster's concentration breaks; a grapple or a fall is not the spell's.
    target.conditions = target.conditions.filter((x) => x.sourceId !== caster.id || x.name === "grappled" || x.name === "prone");
    for (const e of target.effects) if (e.endsWith(`@${caster.id}`)) target.ac -= acEffectBonus(e);
    target.effects = target.effects.filter((e) => !e.endsWith(`@${caster.id}`));
    conc.targets = conc.targets.filter((id2) => id2 !== target.id);
    log(s, `${c.name}'s touch cleanses ${conc.spell} from ${target.name} (Cleansing Touch).`, "spell");
    featureFx(s, c, "Cleansing Touch", target);
    return;
  }
  throw new Error(`unknown feature ${id}`);
}

/** Companion use before acting: Stillness of Mind when charmed or frightened, Cleansing Touch on an ally held by a foe's spell. Returns true when it spent the action. */
export function aiClassFeatures(s: CombatState, c: Combatant): boolean {
  if (c.kind !== "companion" || !c.turn.action || isIncapacitated(c)) return false;
  if (c.effects.includes("stillness-of-mind") && (hasCondition(c, "charmed") || hasCondition(c, "frightened"))) { useClassFeature(s, c, "feat-stillness", undefined); return true; }
  if (left(c, "Cleansing Touch") > 0) {
    const held = classFeatureTargets(s, c, "feat-cleansing-touch").find((o) => o.conditions.some((x) => ["paralyzed", "stunned", "restrained", "charmed", "frightened", "incapacitated", "blinded"].includes(x.name) && bySpell(s, o).some((b) => b.id === x.sourceId)));
    if (held) { useClassFeature(s, c, "feat-cleansing-touch", held); return true; }
  }
  return false;
}
