/**
 * Free-form adjudication ("improv") tools for the AI game master.
 *
 * One job: let the GM resolve a player's free-form action with real engine mechanics — an ability check,
 * a spell cast from the hero's own slots, a foe's saving throw, improvised damage, or a condition — instead
 * of inventing numbers. The engine stays authoritative: every tool validates and mutates state itself, and the
 * model only narrates what the tools return. Bad model input never throws; it comes back as `{"error":"..."}`.
 */
import { ABILITIES, type Ability } from "../data/schema.js";
import type { GameData } from "../engine/data.js";
import type { ToolCall, ToolSpec } from "../ai/types.js";
import {
  type Combatant, type CombatState, type RollEvent,
  CONDITIONS, type ConditionName, addCondition, alive, applyDamage, effectiveSpeed, evaluateOutcome, log, pathOptions, relocate, rollSave,
} from "../engine/combat.js";
import { type Pos, distanceFeet, inBounds, posKey, reachableCells } from "../engine/environment.js";
import { directionVector } from "./scene.js";
import { type Character, skillBonus, slotsRemaining } from "../engine/character.js";
import { averageDice, parseDice, roll, rollD20 } from "../engine/dice.js";
import { type CastRequest, type CastResult, castKind, castSpell as engineCast, scaledDamage } from "../engine/spellcast.js";
import { abilityMod } from "../engine/tables.js";
import { ACTION_TOOL_NAMES, resolveFoe, runActionTool } from "./actions.js";
import { awaitingPlayer, drainLog, pcCombatant, playerAct } from "./battle.js";
import { withRng } from "./explore.js";
import { type GameState, pc } from "./state.js";

/** GM tools that change state through the engine (the read-only catalog tools live in the narrator). */
export const IMPROV_TOOLS: readonly ToolSpec[] = [
  {
    name: "roll_check",
    description: "Roll a d20 ability/skill check for the player hero (party[0]) against a DC. Use for every improvised action (DMG: DC 5 very easy, 10 easy, 15 medium, 20 hard, 25 very hard, 30 nearly impossible).",
    parameters: { type: "object", properties: { skill: { type: "string" }, ability: { type: "string" }, dc: { type: "number" }, reason: { type: "string" }, advantage: { type: "boolean" }, disadvantage: { type: "boolean" } }, required: ["dc", "reason"] },
  },
  {
    name: "cast_spell",
    description: "Cast a spell the hero knows through the engine: spends the hero's lowest sufficient spell slot (cantrips are free) and, in combat on the hero's turn, the matching action. In combat pass targets (foe/ally names or self) and, for area spells, point (x,y or a creature name) to resolve the spell with the real spell engine (attack rolls, saves, damage). Call this BEFORE narrating any spell; when it errors, the hero cannot cast it — narrate the failure instead.",
    parameters: { type: "object", properties: { spell: { type: "string" }, slot_level: { type: "number" }, targets: { type: "array", items: { type: "string" }, description: "Foe or ally names, or self" }, point: { type: "string", description: "x,y or a creature name: origin or aim of an area spell" } }, required: ["spell"] },
  },
  {
    name: "foe_save",
    description: "Combat only, hero's turn only: resolve a saving throw for a living foe by name (case-insensitive unique prefix).",
    parameters: { type: "object", properties: { target: { type: "string" }, ability: { type: "string" }, dc: { type: "number" }, reason: { type: "string" } }, required: ["target", "ability", "dc", "reason"] },
  },
  {
    name: "deal_damage",
    description: "Combat only, hero's turn only: roll dice damage against a living foe by name (case-insensitive unique prefix), with resistances and death rules applied. Improvised damage is capped (DMG p.249 dangerous row by hero level); the dice average must stay within it.",
    parameters: { type: "object", properties: { target: { type: "string" }, dice: { type: "string" }, type: { type: "string" }, reason: { type: "string" } }, required: ["target", "dice", "type", "reason"] },
  },
  {
    name: "apply_condition",
    description: "Combat only, hero's turn only: impose a condition on a living foe by name (case-insensitive unique prefix) or on the hero with target 'self', for 1-10 rounds.",
    parameters: { type: "object", properties: { target: { type: "string" }, condition: { type: "string" }, rounds: { type: "number" }, reason: { type: "string" } }, required: ["target", "condition", "rounds", "reason"] },
  },
  {
    name: "move_foe",
    description: "Move an enemy yourself: a retreat, a charge, circling, stepping aside, fleeing, closing on a target. Works in a fight (any time on the hero's turn; target = a living foe, unique name prefix) and while exploring (target = a monster of an unfought encounter on this floor, up to 30 ft). Give direction+feet ('west', 20) or toward ('x,y', 'hero', a creature name). The enemy goes as far as it can up to its speed along real terrain (walls, creatures, doors and costly ground respected, no opportunity attacks, hazards avoided unless allow_hazards). It never spends the enemy's own turn.",
    parameters: { type: "object", properties: { target: { type: "string" }, direction: { type: "string" }, feet: { type: "number" }, toward: { type: "string" }, allow_hazards: { type: "boolean" }, reason: { type: "string" } }, required: ["target"] },
  },
];

/** Names of the state-changing tools (improv plus the player-action tools of actions.ts), for routing model tool calls to runImprovTool. */
export const IMPROV_TOOL_NAMES: ReadonlySet<string> = new Set([...IMPROV_TOOLS.map((t) => t.name), ...ACTION_TOOL_NAMES]);

/** An error result for bad model input (never throws). */
const err = (message: string): string => JSON.stringify({ error: message });

/**
 * Runs one improv or player-action tool call against the game state.
 * Pre: `call.arguments` is a JSON object of the tool's parameters. Post: a short JSON string result;
 * game state mutated only through validated engine mechanics. Throws: never (bad input returns `{"error"}`).
 */
export function runImprovTool(data: GameData, g: GameState, call: ToolCall): string {
  try {
    const args = (call.arguments ?? {}) as Record<string, unknown>;
    const action = runActionTool(data, g, call);
    if (action !== null) return action;
    switch (call.name) {
      case "roll_check": return rollCheck(g, args);
      case "cast_spell": return castSpell(data, g, args);
      case "foe_save": return foeSave(data, g, args);
      case "deal_damage": return dealDamage(data, g, args);
      case "apply_condition": return applyCondition(g, args);
      case "move_foe": return moveFoe(data, g, args);
      default: return err(`unknown tool ${call.name}`);
    }
  } catch (e) {
    return err((e as Error).message);
  }
}

/**
 * Requires a running fight waiting on the hero's input.
 * Pre: none. Post: the combat state, or an error message. Throws: never.
 */
function heroTurn(g: GameState): CombatState | string {
  const s = g.combat;
  if (!s || s.over) return "there is no fight going on";
  if (!awaitingPlayer(g)) return "it is not your turn";
  return s;
}

/**
 * Reads an ability argument ("str".."cha", case-insensitive).
 * Pre: none. Post: the ability, or undefined when the input names none. Throws: never.
 */
function asAbility(raw: unknown): Ability | undefined {
  const q = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  return (ABILITIES as readonly string[]).includes(q) ? (q as Ability) : undefined;
}

/**
 * Rolls a d20 check for the hero with their skill/ability bonus through the run rng.
 * Pre: dc is an integer 1..30. Post: a RollEvent (kind "check") is queued and the JSON result
 * holds {natural, total, dc, success}. Throws: never (bad input returns `{"error"}`).
 */
function rollCheck(g: GameState, args: Record<string, unknown>): string {
  const dc = args["dc"];
  if (typeof dc !== "number" || !Number.isInteger(dc) || dc < 1 || dc > 30) return err("dc must be an integer from 1 to 30");
  const reason = typeof args["reason"] === "string" && args["reason"].trim() ? args["reason"].trim().slice(0, 120) : "improvised action";
  const hero = pc(g);
  let modifier: number;
  try {
    if (typeof args["skill"] === "string" && args["skill"].trim()) modifier = skillBonus(hero, args["skill"].trim());
    else if (typeof args["ability"] === "string" && args["ability"].trim()) {
      const ab = asAbility(args["ability"]);
      if (!ab) return err(`unknown ability "${String(args["ability"]).slice(0, 40)}"`);
      modifier = abilityMod(hero.abilities[ab]);
    } else modifier = 0;
  } catch (e) {
    return err((e as Error).message);
  }
  const adv = args["advantage"] === true;
  const dis = args["disadvantage"] === true;
  const mode = adv && !dis ? "advantage" : dis && !adv ? "disadvantage" : "normal";
  const out = withRng(g, (rng) => {
    const r = rollD20(rng, mode);
    const total = r.kept + modifier;
    const success = r.kept === 20 ? true : r.kept === 1 ? false : total >= dc;
    const ev: RollEvent = {
      kind: "check", label: reason, sides: 20, dice: [...r.dice], kept: [r.kept], modifier, total,
      against: { label: "DC", value: dc },
      outcome: r.kept === 20 ? "crit" : r.kept === 1 ? "fumble" : success ? "success" : "failure",
      ...(mode !== "normal" ? { mode } : {}),
    };
    g.rollQueue.push(ev);
    return { natural: r.kept, total, dc, success };
  });
  return JSON.stringify(out);
}

/**
 * Casts a hero spell through the engine: validates knowledge/preparation, spends the lowest sufficient
 * slot (cantrips free; pact slots flow through the class slot row like any other), and in combat on the
 * hero's turn also spends the matching action (reaction spells are refused).
 * Pre: none. Post: on success the slot (and combat action) is spent and the JSON result holds the spell's
 * rules plus `slotUsed` and `slotsLeft`; on refusal nothing is spent. Throws: never.
 */
function castSpell(data: GameData, g: GameState, args: Record<string, unknown>): string {
  const rawName = args["spell"];
  if (typeof rawName !== "string" || !rawName.trim()) return err("spell is required");
  const spell = data.spells.find(rawName.trim()) ?? data.spells.search(rawName.trim(), 1)[0];
  if (!spell) return err(`unknown spell "${rawName.trim().slice(0, 60)}"`);
  const aimed = Array.isArray(args["targets"]) && args["targets"].length > 0 || typeof args["point"] === "string";
  if (aimed && g.combat !== null && g.combat.over === null) return castAimed(data, g, spell.name, args);
  const hero: Character = pc(g);
  const key = spell.name.toLowerCase();
  const known = new Set(hero.knownSpells.map((n) => data.spells.find(n)?.name.toLowerCase() ?? n.toLowerCase()));
  const prepared = new Set(hero.preparedSpells.map((n) => data.spells.find(n)?.name.toLowerCase() ?? n.toLowerCase()));
  if (spell.level === 0) {
    if (!known.has(key)) return err(`${hero.name} does not know ${spell.name}`);
  } else if (hero.className === "Wizard") {
    if (!prepared.has(key)) return err(`${hero.name} has not prepared ${spell.name}`);
  } else if (!known.has(key) && !prepared.has(key)) {
    return err(`${hero.name} does not know ${spell.name}`);
  }
  let slotUsed: number | null = null;
  if (spell.level > 0) {
    const req = args["slot_level"];
    const left = slotsRemaining(data, hero);
    if (req === undefined || req === null) {
      const idx = left.findIndex((n, i) => i + 1 >= spell.level && n > 0);
      if (idx < 0) return err(`${hero.name} has no level ${spell.level} or higher spell slot left`);
      slotUsed = idx + 1;
    } else {
      if (typeof req !== "number" || !Number.isInteger(req) || req < spell.level || req > 9) {
        return err(`${spell.name} needs a slot of level ${spell.level} or higher`);
      }
      if ((left[req - 1] ?? 0) <= 0) return err(`${hero.name} has no level ${req} spell slot left`);
      slotUsed = req;
    }
  }
  const s = g.combat;
  const inCombat = s !== null && s.over === null;
  let me: Combatant | null = null;
  let spendBonus = false;
  if (inCombat && s) {
    if (!awaitingPlayer(g)) return err("it is not your turn");
    me = pcCombatant(s);
    let kind: "action" | "bonus" | "reaction";
    try {
      kind = castKind(spell);
    } catch (e) {
      return err((e as Error).message);
    }
    if (kind === "reaction") return err(`${spell.name} takes a reaction to cast and cannot be cast as a free-form action`);
    if (kind === "action" && !me.turn.action) return err(`${hero.name} has no action left`);
    if (kind === "bonus" && !me.turn.bonus) return err(`${hero.name} has no bonus action left`);
    spendBonus = kind === "bonus";
  }
  if (slotUsed !== null) {
    hero.slotsUsed[slotUsed - 1] = (hero.slotsUsed[slotUsed - 1] ?? 0) + 1;
    if (me) me.slots[slotUsed - 1] = Math.max(0, (me.slots[slotUsed - 1] ?? 0) - 1);
  }
  if (me) {
    if (spendBonus) me.turn.bonus = false;
    else me.turn.action = false;
  }
  return JSON.stringify({
    name: spell.name, level: spell.level, school: spell.school, castingTime: spell.castingTime,
    range: spell.range, duration: spell.duration, components: spell.components, summary: spell.summary,
    damage: scaledDamage(spell, slotUsed ?? 0, hero.level),
    save: spell.mechanics.save ?? null, attack: spell.mechanics.attack ?? null,
    slotUsed, slotsLeft: slotsRemaining(data, hero),
  });
}

/**
 * Resolves a saving throw for a named living foe through the engine.
 * Pre: combat running on the hero's turn. Post: the save is logged (dice queued via drainLog) and the JSON
 * result holds {success, total, natural}. Throws: never.
 */
function foeSave(data: GameData, g: GameState, args: Record<string, unknown>): string {
  const turned = heroTurn(g);
  if (typeof turned === "string") return err(turned);
  const s = turned;
  const t = resolveFoe(s, args["target"]);
  if (typeof t === "string") return err(t);
  const ab = asAbility(args["ability"]);
  if (!ab) return err(`unknown ability "${String(args["ability"]).slice(0, 40)}"`);
  const dc = args["dc"];
  if (typeof dc !== "number" || !Number.isFinite(dc)) return err("dc must be a number");
  const reason = typeof args["reason"] === "string" && args["reason"].trim() ? args["reason"].trim().slice(0, 120) : t.name;
  const res = withRng(g, (rng) => rollSave({ data, rng }, s, t, ab, dc, { label: `${t.name} ${ab.toUpperCase()} save (${reason})` }));
  drainLog(g);
  return JSON.stringify({ success: res.success, total: res.total, natural: res.natural });
}

/** DMG p.249 "Improvising Damage": average cap of the 'dangerous' row by hero level. */
const damageCap = (level: number): number => (level <= 4 ? 11 : level <= 10 ? 22 : level <= 16 ? 55 : 99);

/**
 * Rolls improvised damage dice against a named living foe with resistances and death rules applied.
 * Pre: combat running on the hero's turn; dice average within the hero-level cap. Post: damage applied,
 * logged (dice queued via drainLog) and the combat outcome re-evaluated. Throws: never.
 */
function dealDamage(data: GameData, g: GameState, args: Record<string, unknown>): string {
  const turned = heroTurn(g);
  if (typeof turned === "string") return err(turned);
  const s = turned;
  const t = resolveFoe(s, args["target"]);
  if (typeof t === "string") return err(t);
  if (typeof args["dice"] !== "string" || !args["dice"].trim()) return err("dice is required (e.g. \"2d6+3\")");
  const expr = args["dice"].trim();
  try {
    parseDice(expr);
  } catch (e) {
    return err((e as Error).message);
  }
  const hero = pc(g);
  const cap = damageCap(hero.level);
  const avg = averageDice(expr);
  if (avg > cap) return err(`"${expr}" averages ${avg} damage, above the improvisation limit of ${cap} for level ${hero.level} (DMG p.249)`);
  if (typeof args["type"] !== "string" || !args["type"].trim()) return err("damage type is required (e.g. \"fire\")");
  const dtype = args["type"].trim().toLowerCase();
  const reason = typeof args["reason"] === "string" && args["reason"].trim() ? args["reason"].trim().slice(0, 120) : "improvised damage";
  const me = pcCombatant(s);
  const out = withRng(g, (rng) => {
    const r = roll(expr, rng);
    const ev: RollEvent = {
      kind: "damage", label: reason, sides: parseDice(expr).sides, dice: [...r.rolls], kept: [...r.rolls],
      modifier: r.modifier, total: r.total, outcome: "info",
    };
    log(s, `${me.name} deals ${r.total} ${dtype} damage to ${t.name} (${reason}).`, "damage", [ev]);
    const removed = applyDamage({ data, rng }, s, t, r.total, dtype, { magical: true });
    evaluateOutcome(s);
    return { target: t.name, damage: r.total, removed, type: dtype, killed: !alive(t), outcome: s.over ?? "ongoing" };
  });
  drainLog(g);
  return JSON.stringify(out);
}

/**
 * Imposes a condition on a named living foe (or the hero via target "self") for 1-10 rounds.
 * Pre: combat running on the hero's turn; condition one of CONDITIONS. Post: the condition is added
 * (expiring after `rounds` rounds) and logged. Throws: never.
 */
function applyCondition(g: GameState, args: Record<string, unknown>): string {
  const turned = heroTurn(g);
  if (typeof turned === "string") return err(turned);
  const s = turned;
  const me = pcCombatant(s);
  let t: Combatant;
  if (typeof args["target"] === "string" && args["target"].trim().toLowerCase() === "self") {
    if (!alive(me)) return err(`${me.name} is down`);
    t = me;
  } else {
    const found = resolveFoe(s, args["target"]);
    if (typeof found === "string") return err(found);
    t = found;
  }
  if (typeof args["condition"] !== "string") return err(`unknown condition; one of: ${CONDITIONS.join(", ")}`);
  const cname = args["condition"].trim().toLowerCase() as ConditionName;
  if (!(CONDITIONS as readonly string[]).includes(cname)) return err(`unknown condition "${args["condition"].trim().slice(0, 40)}"; one of: ${CONDITIONS.join(", ")}`);
  const rounds = args["rounds"];
  if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 1 || rounds > 10) {
    return err("rounds must be an integer from 1 to 10");
  }
  const reason = typeof args["reason"] === "string" && args["reason"].trim() ? args["reason"].trim().slice(0, 120) : cname;
  const applied = addCondition(t, { name: cname, sourceId: me.id, expiresRound: s.round + rounds });
  if (applied) log(s, `${t.name} is ${cname} (${reason}).`, "condition");
  drainLog(g);
  return JSON.stringify({ target: t.name, condition: cname, rounds, applied });
}

/**
 * Resolves an aimed spell through the real spell engine (attack rolls, saving throws, damage, conditions, area shapes).
 * Pre: combat running; `targets` names foes/allies/"self", `point` is "x,y" or a creature name. Post: on success the engine spent
 * the slot and action, logged the effects (dice queued via drainLog) and the JSON result holds {name, ok, log, slotUsed, affected,
 * narrativeOnly, note}; on refusal nothing changes and `{"error"}` returns. Throws: never.
 */
function castAimed(data: GameData, g: GameState, spellName: string, args: Record<string, unknown>): string {
  const turned = heroTurn(g);
  if (typeof turned === "string") return err(turned);
  const s = turned;
  const me = pcCombatant(s);
  const pick = (raw: string): Combatant | string => {
    const q = raw.trim().toLowerCase();
    if (q === "self" || q === "me") return me;
    const foe = resolveFoe(s, raw);
    if (typeof foe !== "string") return foe;
    const mates = s.combatants.filter((c) => c.side === "party" && alive(c) && (c.id.toLowerCase() === q || c.name.toLowerCase().startsWith(q)));
    if (mates.length === 1) return mates[0] as Combatant;
    return foe;
  };
  const targetIds: string[] = [];
  const rawTargets = Array.isArray(args["targets"]) ? (args["targets"] as unknown[]) : [];
  for (const t of rawTargets) {
    if (typeof t !== "string") return err("targets must be names");
    const c = pick(t);
    if (typeof c === "string") return err(c);
    targetIds.push(c.id);
  }
  let point: { x: number; y: number } | undefined;
  const rawPoint = args["point"];
  if (typeof rawPoint === "string" && rawPoint.trim()) {
    const m = /^\(?\s*(\d+)\s*,\s*(\d+)\s*\)?$/.exec(rawPoint.trim());
    if (m) point = { x: Number(m[1]), y: Number(m[2]) };
    else {
      const c = pick(rawPoint);
      if (typeof c === "string") return err(c);
      point = { ...c.pos };
    }
  }
  const slot = args["slot_level"];
  const req: CastRequest = {
    spell: spellName,
    ...(typeof slot === "number" && Number.isInteger(slot) ? { slotLevel: slot } : {}),
    ...(targetIds.length > 0 ? { targetIds } : {}),
    ...(point ? { point } : {}),
  };
  const mark = s.log.length;
  const out: { result?: CastResult } = {};
  const refusal = playerAct(data, g, (ctx, st, caster) => { out.result = engineCast(ctx, st, caster, req); });
  if (refusal || !out.result) return err(refusal ?? "the spell was not cast");
  const done = out.result;
  return JSON.stringify({
    name: done.spell, ok: true, log: s.log.slice(mark).map((e) => e.text), slotUsed: done.slotUsed, affected: done.affected,
    narrativeOnly: done.narrativeOnly, note: done.note ?? null, slotsLeft: [...me.slots],
  });
}

/** Longest enemy move the GM can order while no fight is running (feet). */
const EXPLORE_FOE_FEET = 30;

/**
 * Picks the cell to move to among `reach` (cell key -> cost): the farthest free cell along `vec` (up to `cells`), or the cell
 * nearest `toward`. Pre: `reach` excludes cells the mover cannot stop on. Post: a cell strictly different from `from`, or null.
 */
function pickDestination(reach: ReadonlyMap<string, number>, from: Pos, vec: [number, number] | null, cells: number, toward: Pos | null): Pos | null {
  if (vec) {
    for (let k = cells; k >= 1; k--) {
      const p = { x: from.x + vec[0] * k, y: from.y + vec[1] * k };
      if (reach.has(posKey(p))) return p;
    }
    return null;
  }
  if (!toward) return null;
  let best: Pos | null = null;
  let bestDist = distanceFeet(from, toward);
  let bestCost = Infinity;
  for (const [k, cost] of reach) {
    const [x, y] = k.split(",").map(Number) as [number, number];
    const p = { x, y };
    if (p.x === from.x && p.y === from.y) continue;
    const d = distanceFeet(p, toward);
    if (d < bestDist || (d === bestDist && best && cost < bestCost)) { best = p; bestDist = d; bestCost = cost; }
  }
  return best;
}

/** Parses "x,y" into a cell. */
const parseXy = (raw: string): Pos | null => {
  const m = /^\(?\s*(\d+)\s*,\s*(\d+)\s*\)?$/.exec(raw.trim());
  return m ? { x: Number(m[1]), y: Number(m[2]) } : null;
};

/**
 * Moves an enemy on the GM's order, in a fight (engine `relocate`) or on the open floor (a sleeping/wandering encounter).
 * Pre: `target` names a living foe (fight) or an unfought encounter monster (exploration); `direction`+`feet` or `toward` is given.
 * Post: the enemy stands on the chosen cell (as far as it can reach), logged; nothing else changes. Throws: never (errors return `{"error"}`).
 */
function moveFoe(data: GameData, g: GameState, args: Record<string, unknown>): string {
  const word = typeof args["direction"] === "string" ? args["direction"].trim() : "";
  const toward = typeof args["toward"] === "string" ? args["toward"].trim() : "";
  if (!word && !toward) return err("give direction (with feet) or toward");
  const vec = word ? directionVector(word) : null;
  if (word && !vec) return err(`"${word.slice(0, 40)}" is not a direction (try right, left, up, down, north-east...)`);
  const feet = typeof args["feet"] === "number" && Number.isFinite(args["feet"]) ? Math.max(5, Math.floor(args["feet"])) : 30;
  const cells = Math.floor(feet / 5);
  const hazards = args["allow_hazards"] === true;
  const s = g.combat;
  if (s && !s.over) {
    if (!awaitingPlayer(g)) return err("it is not the hero's turn");
    const foe = resolveFoe(s, args["target"]);
    if (typeof foe === "string") return err(foe);
    let goal: Pos | null = null;
    if (toward) {
      goal = parseXy(toward);
      if (!goal) {
        const q = toward.toLowerCase();
        const other = q === "hero" || q === "me" || q === "player" ? pcCombatant(s) : s.combatants.find((c) => c.id !== foe.id && alive(c) && (c.name.toLowerCase() === q || c.id === toward));
        const found = other ?? s.combatants.find((c) => c.id !== foe.id && alive(c) && c.name.toLowerCase().startsWith(q));
        if (!found) return err(`nothing in the fight is called "${toward.slice(0, 40)}"; use x,y, hero or a creature name`);
        goal = found.pos;
      }
      if (!inBounds(s.env, goal)) return err("destination outside the battlefield");
    }
    const mult = foe.conditions.some((c) => c.name === "prone") ? 2 : 1;
    const reach = new Map<string, number>();
    for (const [k, v] of reachableCells(s.env, foe.pos, pathOptions(s, foe, Math.floor(effectiveSpeed(foe) / mult), !hazards))) {
      if (k !== posKey(foe.pos) && !s.combatants.some((c) => alive(c) && posKey(c.pos) === k)) reach.set(k, v * mult);
    }
    const dest = pickDestination(reach, foe.pos, vec, cells, goal);
    if (!dest) return err(`${foe.name} cannot move that way (blocked, or already as close as it can get)`);
    const from = foe.pos;
    const r = withRng(g, (rng) => relocate({ data, rng }, s, foe, dest, { allowHazards: hazards }));
    evaluateOutcome(s);
    drainLog(g);
    return JSON.stringify({ target: foe.name, from: `${from.x},${from.y}`, to: `${foe.pos.x},${foe.pos.y}`, feet: r.feet, stopped: r.stoppedBecause ?? null, alive: alive(foe), outcome: s.over ?? "ongoing" });
  }
  // Exploration: relocate a monster of an unfought encounter on the open floor.
  const name = typeof args["target"] === "string" ? args["target"].trim().toLowerCase() : "";
  if (!name) return err("target is required");
  const foes = g.floor.encounters.filter((e) => !e.cleared).flatMap((e) => e.foes);
  const exact = foes.filter((f) => f.name.toLowerCase() === name);
  const matches = exact.length > 0 ? exact : foes.filter((f) => f.name.toLowerCase().startsWith(name));
  if (matches.length === 0) return err(`no unfought monster named "${name.slice(0, 40)}" on this floor`);
  const foe = matches[0] as (typeof foes)[number];
  const env = g.floor.layout.env;
  const hero = g.floor.positions[0] as Pos;
  let goal: Pos | null = null;
  if (toward) {
    goal = parseXy(toward);
    if (!goal) {
      const q = toward.toLowerCase();
      if (q === "hero" || q === "me" || q === "player") goal = hero;
      else {
        const other = foes.find((f) => f !== foe && f.name.toLowerCase().startsWith(q));
        if (!other) return err(`use x,y, hero or a monster name for toward ("${toward.slice(0, 40)}")`);
        goal = other.pos;
      }
    }
    if (!inBounds(env, goal)) return err("destination outside the map");
  }
  const occupied = [...foes.filter((f) => f !== foe).map((f) => f.pos), ...g.floor.positions, ...(g.floor.npcs ?? []).map((n) => n.pos)];
  const po = { flying: false, swims: false, blocked: occupied, allies: [], avoidHazards: !hazards, maxFeet: Math.min(feet, EXPLORE_FOE_FEET) };
  const reach = new Map<string, number>();
  for (const [k, v] of reachableCells(env, foe.pos, po)) if (k !== posKey(foe.pos)) reach.set(k, v);
  const dest = pickDestination(reach, foe.pos, vec, Math.min(cells, EXPLORE_FOE_FEET / 5), goal);
  if (!dest) return err(`${foe.name} cannot move that way`);
  const from = foe.pos;
  foe.pos = dest;
  return JSON.stringify({ target: foe.name, from: `${from.x},${from.y}`, to: `${dest.x},${dest.y}`, feet: distanceFeet(from, dest) });
}
