/**
 * Swashbuckler (the game keeps the SCAG p.135-136 entry; XGtE p.47-48 has the same rules). In a fight:
 * - Fancy Footwork (3rd): on its own turn, a creature the swashbuckler makes a melee attack against cannot make opportunity attacks
 *   against it for the rest of that turn.
 * - Rakish Audacity (3rd): + Charisma modifier to initiative; Sneak Attack without advantage against a creature within 5 ft when no
 *   other creature is within 5 ft of the swashbuckler (never with disadvantage).
 * - Panache (9th): an action, Charisma (Persuasion) contested by the Wisdom (Insight) of a hostile creature that can hear the
 *   swashbuckler and shares a language with it. On a win, for 1 minute the creature has disadvantage on attack rolls against anyone
 *   else and cannot make opportunity attacks against anyone else; it ends early when an ally of the swashbuckler attacks it or
 *   affects it with a spell, or when the two are more than 60 ft apart. (The charm on a creature that is not hostile is not a fight.)
 * - Elegant Maneuver (13th): a bonus action for advantage on the next Acrobatics or Athletics check this turn (escaping a grapple).
 * - Master Duelist (17th): once per short rest, a missed attack roll is rolled again with advantage (weapon and natural attacks; the
 *   engine has no miss hook for spell attacks). It is spent on the first miss; the player can hold it back with a toggle.
 */
import type { Character } from "../../character.js";
import { type Combatant, type CombatState, alive, attackBlockedReason, canSee, conscious, enemiesOf, hasCondition, isIncapacitated, log, resolveAttack } from "../../combat.js";
import type { GameData } from "../../data.js";
import { resolveRaceBonuses } from "../../character.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { contest } from "../../classFeatureCombat.js";
import { dropTags, fx, hasF, isTurnOf, left, mod, spend } from "../kit.js";
import { dropFlags, ft, subF, toggleFlag } from "./common.js";

const PANACHE = "panache@";
/** The swashbuckler (id) and the round at whose turn of the swashbuckler the Panache on `t` ends, if any. */
function panacheOn(t: Combatant): { by: string; until: number } | undefined {
  const e = t.effects.find((x) => x.startsWith(PANACHE));
  if (!e) return undefined;
  const [by, until] = e.slice(PANACHE.length).split(":") as [string, string];
  return { by, until: Number(until) };
}
/** True while `h`'s Panache holds `t` and they are within 60 ft (the minute is ended at `h`'s turnStart). */
const taunted = (_s: CombatState, h: Combatant, t: Combatant): boolean => panacheOn(t)?.by === h.id && ft(h, t) <= 60;
function endPanache(s: CombatState, t: Combatant, why: string): void {
  if (!panacheOn(t)) return;
  dropTags(t, (e) => e.startsWith(PANACHE));
  log(s, `${t.name} is no longer taunted (${why}).`, "condition");
}

// ---------------------------------------------------------------- languages (Panache needs a shared one)

const LANG = "lang:";
/** Languages the character speaks: its own list, else its race's named languages; every rogue knows Thieves' Cant (PHB p.96). */
function languagesOf(data: GameData, ch: Character): string[] {
  const named = (ch.languages ?? resolveRaceBonuses(data, ch.raceName).languages).filter((l) => !/\b(one|two|three|extra|choice|choose|other)\b/i.test(l));
  return [...new Set([...named, "Thieves' Cant"])];
}
/**
 * Whether a monster shares a language with the swashbuckler, from its stat block's language line (MM p.9): a named language it
 * speaks or understands, "all" or "understands all languages", "understands the languages you speak", or "any N language(s)" (the DM
 * picks them; read as including Common, the language such NPCs speak). Telepathy, "the languages it knew in life", a creator's or
 * master's language and "understands commands" name no language the swashbuckler can count on.
 */
export function sharesLanguage(mine: readonly string[], theirs: readonly string[]): boolean {
  const own = mine.map((l) => l.toLowerCase());
  const esc = (l: string): string => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return theirs.flatMap((raw) => raw.toLowerCase().split(/\s+plus\s+/)).some((part) => {
    const e = part.trim();
    if (/^telepathy|knew in life|creator|master|attuned|commands/.test(e)) return false;
    if (/^all\b|understands all languages|languages you speak/.test(e)) return true;
    if (/\bany (one|two|three|four|five|six) languages?\b/.test(e) && own.includes("common")) return true;
    return own.some((l) => new RegExp(`\\b${esc(l)}\\b`).test(e));
  });
}
function canTaunt(s: CombatState, h: Combatant, t: Combatant, data: GameData): boolean {
  if (hasCondition(t, "deafened") || t.kind !== "monster") return false;
  const mine = (h.effects.find((e) => e.startsWith(LANG))?.slice(LANG.length) ?? "").split("|").filter(Boolean);
  return sharesLanguage(mine, data.monsters.find(t.ref)?.languages ?? []);
}
const panacheTargets = (s: CombatState, h: Combatant, data: GameData): Combatant[] =>
  enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(h, e) <= 60 && canTaunt(s, h, e, data));

export const swashbuckler: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subF(data, ch, "Master Duelist") ? { "Master Duelist": { max: 1, per: "short" } } : {}; },
  build(data, ch, c) { if (subF(data, ch, "Panache")) c.effects.push(`${LANG}${languagesOf(data, ch).join("|")}`); },
  // Rakish Audacity (SCAG p.136): the Charisma modifier is added to initiative.
  initiative(_ctx, _s, h) { return hasF(h, "Rakish Audacity") ? mod(h, "cha") : 0; },

  sneakAttack(s, h, target) {
    if (!hasF(h, "Rakish Audacity") || ft(h, target) > 5) return undefined;
    const crowd = s.combatants.some((o) => alive(o) && o.id !== h.id && o.id !== target.id && ft(o, h) <= 5);
    return crowd ? undefined : { allow: true };
  },

  // ---------------------------------------------------------------- Fancy Footwork, Panache: attacks
  afterRoll(_ctx, s, h, attacker, target, opt) {
    // Fancy Footwork marks the creature it attacks in melee on its own turn (hit or miss).
    if (attacker.id === h.id && hasF(h, "Fancy Footwork") && isTurnOf(s, h) && opt.melee && !h.flags.includes(`turn:footwork:${target.id}`)) h.flags.push(`turn:footwork:${target.id}`);
    // An ally of the swashbuckler attacking the taunted creature ends Panache.
    if (attacker.id !== h.id && attacker.side === h.side && panacheOn(target)?.by === h.id) endPanache(s, target, `${attacker.name} attacks it`);
    return undefined;
  },
  turnEnd(_ctx, _s, h) { dropFlags(h, (f) => f.startsWith("turn:footwork:") || f === "turn:elegant"); },
  blocksOpportunity(s, h, enemy, mover) {
    if (mover.id === h.id && h.flags.includes(`turn:footwork:${enemy.id}`)) return true;
    return mover.id !== h.id && taunted(s, h, enemy);
  },
  attackMods(s, h, attacker, target) {
    // The Master Duelist reroll has advantage (SCAG p.136); disadvantage on the attack still cancels it, as for any roll (PHB p.173).
    if (attacker.id === h.id && h.flags.includes("duelist-reroll")) return { adv: ["Master Duelist"] };
    if (target.id !== h.id && taunted(s, h, attacker)) return { dis: [`taunted by ${h.name}`] };
    return undefined;
  },
  afterCast(_ctx, s, h, caster, _spell, info) {
    if (caster.id === h.id || caster.side !== h.side) return;
    for (const t of info.targets) if (panacheOn(t)?.by === h.id) endPanache(s, t, `${caster.name}'s spell affects it`);
  },
  turnStart(_ctx, s, h) {
    for (const t of s.combatants) { const p = panacheOn(t); if (p && p.by === h.id && s.round >= p.until) endPanache(s, t, "a minute has passed"); }
  },
  anyTurnEnd(_ctx, s, h) {
    for (const t of s.combatants) { const p = panacheOn(t); if (p && p.by === h.id && ft(h, t) > 60) endPanache(s, t, `more than 60 ft from ${h.name}`); }
  },

  // ---------------------------------------------------------------- Master Duelist
  onMiss(ctx, s, h, attacker, target, opt) {
    if (attacker.id !== h.id || !hasF(h, "Master Duelist") || h.flags.includes("duelist-off") || left(h, "Master Duelist") < 1 || !alive(target) || isIncapacitated(h)) return;
    if (opt.kind !== "attack" || attackBlockedReason(s, h, target, opt) !== null) return;
    spend(h, "Master Duelist");
    log(s, `${h.name} turns the miss into a second chance (Master Duelist).`, "info");
    h.flags.push("duelist-reroll");
    try { resolveAttack(ctx, s, h, target, opt); } finally { h.flags = h.flags.filter((f) => f !== "duelist-reroll"); }
  },

  // ---------------------------------------------------------------- Elegant Maneuver
  checkAdvantage(_s, h, skill) {
    if ((skill !== "athletics" && skill !== "acrobatics") || !h.flags.includes("turn:elegant")) return false;
    h.flags = h.flags.filter((f) => f !== "turn:elegant");
    return true;
  },

  // ---------------------------------------------------------------- rows
  rows(ctx, s, h, why) {
    const out = [];
    if (hasF(h, "Panache")) out.push({ id: "sub-panache", name: "Panache", cost: "action" as const, target: "foe" as const, detail: "Persuasion vs Insight: the foe has disadvantage against anyone but you and makes opportunity attacks only on you, 1 minute", blocked: why([h.turn.action, "no action left"], [panacheTargets(s, h, ctx.data).length > 0, "no foe within 60 ft that hears you and shares a language"]) });
    if (hasF(h, "Elegant Maneuver")) out.push({ id: "sub-elegant-maneuver", name: "Elegant Maneuver", cost: "bonus" as const, target: "none" as const, detail: "advantage on your next Acrobatics or Athletics check this turn", blocked: why([h.turn.bonus, "no bonus action left"], [!h.flags.includes("turn:elegant"), "already poised"]) });
    // The reroll is spent on the first miss; the player can hold it back for a later one.
    if (hasF(h, "Master Duelist") && h.kind !== "companion") out.push({ id: "sub-master-duelist", name: "Master Duelist", cost: "free" as const, target: "none" as const, toggle: true, on: !h.flags.includes("duelist-off"), detail: `reroll your next miss with advantage (${left(h, "Master Duelist")} left)`, blocked: why() });
    return out;
  },
  targets(s, h, id) {
    // The registry does not pass game data here; the language check needs it, so Panache targets are checked again on use.
    return id === "sub-panache" ? enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && ft(h, e) <= 60 && !hasCondition(e, "deafened")) : [];
  },
  use(ctx, s, h, id, target) {
    if (id === "sub-master-duelist") { log(s, `Master Duelist ${toggleFlag(h, "duelist-off") ? "held back" : "ready"}.`, "system"); return; }
    if (id === "sub-elegant-maneuver") { h.turn.bonus = false; h.flags.push("turn:elegant"); log(s, `${h.name} poises for an elegant maneuver.`, "info"); fx(s, h, "Elegant Maneuver", "buff"); return; }
    if (id !== "sub-panache") throw new Error(`unknown feature ${id}`);
    const t = target as Combatant;
    if (!canTaunt(s, h, t, ctx.data)) throw new Error(`${t.name} cannot hear you or shares no language with you`);
    h.turn.action = false;
    const won = contest(ctx, s, h, ["persuasion"], t, ["insight"], 0);
    fx(s, h, "Panache", "other", { target: t, outcome: won ? "failed-save" : "saved" });
    if (!won) { log(s, `${t.name} is not impressed.`, "info"); return; }
    dropTags(t, (e) => e.startsWith(PANACHE));
    // One minute: it ends when the swashbuckler's turn comes round for the tenth time (turnStart).
    t.effects.push(`${PANACHE}${h.id}:${s.round + 10}`);
    log(s, `${t.name} is taunted by ${h.name}: it has disadvantage against anyone else and makes opportunity attacks only on ${h.name} (Panache).`, "condition");
  },
  aiBefore(ctx, s, h, usable, tryUse) {
    // Elegant Maneuver right before the companion breaks out of a grapple: the AI escapes (ai.ts playAiTurn) when grappled with no
    // foe it can attack, the same test as here.
    const felt = h.effects.includes("blindsense") && !hasCondition(h, "deafened") ? 10 : 5;
    const canHit = enemiesOf(s, h).some((e) => conscious(e) && (canSee(s, h, e) || ft(h, e) <= felt) && h.attacks.some((o) => attackBlockedReason(s, h, e, o) === null));
    if (hasCondition(h, "grappled") && h.turn.action && !canHit && usable("sub-elegant-maneuver")) tryUse("sub-elegant-maneuver");
    // Panache on a tough foe pressing an ally at half hit points or less, while the companion is healthy enough to draw its attacks.
    // (An ally attacking the taunted foe ends the taunt at once, so it is no general-purpose opener.)
    if (!usable("sub-panache") || h.hp < h.maxHp / 2) return false;
    const pressing = (e: Combatant): boolean => s.combatants.some((a) => a.side === h.side && a.id !== h.id && conscious(a) && a.hp <= a.maxHp / 2 && ft(a, e) <= 5);
    const t = panacheTargets(s, h, ctx.data).filter((e) => !panacheOn(e) && e.hp >= 30 && pressing(e)).sort((a, b) => b.hp - a.hp)[0];
    return t ? tryUse("sub-panache", { targetId: t.id }) : false;
  },
};
