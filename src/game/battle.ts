/**
 * Combat controller: starts a fight on the floor itself (doors, terrain and light carry over), lets the player act for their
 * character through the engine's action functions, runs companions and monsters with the AI (legendary actions included), copies
 * the combat log into the run's messages and dice queue, and settles the aftermath (HP back onto characters, permadeath, XP and
 * level-ups, loot, the boss). The rules live in src/engine; this file only sequences them.
 */
import { needsFightingStyle } from "../engine/featureRules.js";
import type { Monster } from "../data/schema.js";
import { type Character, addItem, gainXp, removeItem } from "../engine/character.js";
import {
  type Combatant, type CombatState, type Ctx, type LogEntry, alive, byId, conscious, currentActor, endTurn, evaluateOutcome,
  healCombatant, isIncapacitated, log, startCombat, syncBack, victoryXp,
} from "../engine/combat.js";
import { playAiTurn, playLegendaryActions } from "../engine/ai.js";
import type { GameData } from "../engine/data.js";
import { parseDice, roll } from "../engine/dice.js";
import { type Pos, distanceFeet } from "../engine/environment.js";
import { autoSpells } from "../engine/loadout.js";
import { lootForMonsters } from "../engine/loot.js";
import { crValue, formatCopper } from "../engine/tables.js";
import { healingDice, killMember, markExplored, withRng } from "./explore.js";
import { autoAdvance, subclassFeaturesAt } from "./party.js";
import { type OptionKind, availableOptions, pendingOptions } from "../engine/classOptions.js";
import { type FloorEncounter, type GameState, type Msg, pc, say, siteLandmark } from "./state.js";

const TAG_KIND: Record<LogEntry["tag"], Msg["kind"]> = {
  info: "combat", hit: "combat", miss: "combat", damage: "bad", heal: "good", death: "bad", spell: "combat", move: "info", condition: "warn", system: "info",
};

/** Copies new combat log entries into the run's messages and their dice into the animation queue. */
export function drainLog(g: GameState): void {
  const s = g.combat;
  if (!s) return;
  for (let i = g.combatLogSeen; i < s.log.length; i++) {
    const e = s.log[i] as LogEntry;
    say(g, e.text, TAG_KIND[e.tag]);
    if (e.rolls) g.rollQueue.push(...e.rolls);
  }
  g.combatLogSeen = s.log.length;
}

function begin(data: GameData, g: GameState, monsters: Monster[], foePos: Pos[], encIndex: number, surprised?: "party" | "foes"): void {
  withRng(g, (rng) => {
    const ctx: Ctx = { data, rng };
    const s = startCombat(ctx, g.party, monsters, { env: g.floor.layout.env, placement: { party: g.floor.positions, foes: foePos }, ...(surprised ? { surprised } : {}) });
    // The party's exploration light stays as it was for whoever carries it.
    const bearer = s.combatants.find((c) => c.side === "party" && c.light);
    if (bearer?.light && g.light.lit) bearer.light.lit = true;
    g.combat = s;
  });
  g.combatEncounter = encIndex;
  g.combatLogSeen = 0;
  g.phase = "combat";
  if (surprised === "party") say(g, "You are surprised!", "bad");
  drainLog(g);
}

/** Starts the fight with floor encounter `index` where everyone stands. */
export function startFloorCombat(data: GameData, g: GameState, index: number, surprised?: "party" | "foes"): void {
  const enc = g.floor.encounters[index] as FloorEncounter;
  enc.spotted = true;
  const monsters = enc.foes.map((f) => data.monsters.require(f.name));
  begin(data, g, monsters, enc.foes.map((f) => f.pos), index, surprised);
}

/** Starts a fight with wandering monsters (rest interrupted). */
export function startWanderingCombat(data: GameData, g: GameState, foes: readonly string[], positions: readonly Pos[]): void {
  begin(data, g, foes.map((n) => data.monsters.require(n)), [...positions], -1);
}

/** The player character's combatant. */
export const pcCombatant = (s: CombatState): Combatant => s.combatants.find((c) => c.kind === "pc") as Combatant;

/** True when the fight waits for the player's input. */
export function awaitingPlayer(g: GameState): boolean {
  const s = g.combat;
  if (!s || s.over) return false;
  const c = currentActor(s);
  return c.kind === "pc" && conscious(c) && !isIncapacitated(c);
}

/** Plays one non-player turn (companion, monster, or a downed/incapacitated PC) and moves to the next. No-op on the player's turn. */
export function runOtherTurn(data: GameData, g: GameState): void {
  const s = g.combat;
  if (!s || s.over || awaitingPlayer(g)) return;
  withRng(g, (rng) => {
    const ctx: Ctx = { data, rng };
    const c = currentActor(s);
    if (c.kind !== "pc") playAiTurn(ctx, s);
    if (!s.over) playLegendaryActions(ctx, s, c.id);
    if (!s.over) endTurn(ctx, s);
  });
  drainLog(g);
}

/**
 * Runs a player action on their own combatant. Engine errors (out of range, no action left...) come back as the message and
 * nothing changes; success returns null.
 */
export function playerAct(data: GameData, g: GameState, f: (ctx: Ctx, s: CombatState, me: Combatant) => void): string | null {
  const s = g.combat;
  if (!s || !awaitingPlayer(g)) return "It is not your turn.";
  let err: string | null = null;
  withRng(g, (rng) => {
    try { f({ data, rng }, s, currentActor(s)); } catch (e) { err = (e as Error).message; }
  });
  drainLog(g);
  return err;
}

/** Ends the player's turn (legendary actions, then the next creature). */
export function endPlayerTurn(data: GameData, g: GameState): void {
  const s = g.combat;
  if (!s || s.over) return;
  withRng(g, (rng) => {
    const ctx: Ctx = { data, rng };
    const c = currentActor(s);
    playLegendaryActions(ctx, s, c.id);
    if (!s.over) endTurn(ctx, s);
  });
  drainLog(g);
}

/** Drink or administer a healing potion from the player's pack (an action; the target must be within 5 ft). */
export function combatPotion(data: GameData, g: GameState, itemName: string, targetId: string): string | null {
  const dice = healingDice(data, itemName);
  if (!dice) return `${itemName} is not a healing potion.`;
  const hero = pc(g);
  if (!hero.inventory.some((i) => i.name === itemName && i.qty > 0)) return `No ${itemName} left.`;
  return playerAct(data, g, (ctx, s, me) => {
    if (!me.turn.action) throw new Error("no action left");
    const t = byId(s, targetId);
    if (t.side !== "party" || !alive(t)) throw new Error("choose a living ally");
    if (distanceFeet(me.pos, t.pos) > 5) throw new Error(`${t.name} is out of reach (5 ft)`);
    me.turn.action = false;
    removeItem(hero, itemName, 1);
    const r = roll(dice, ctx.rng);
    log(s, `${me.name} ${t.id === me.id ? "drinks" : "pours"} ${itemName}${t.id === me.id ? "" : ` into ${t.name}`}.`, "heal", [{ kind: "damage", label: itemName, sides: parseDice(dice).sides, dice: [...r.rolls], kept: [...r.rolls], modifier: r.modifier, total: r.total, outcome: "info" }]);
    healCombatant(s, t, r.total);
    evaluateOutcome(s);
  });
}

export interface LevelReport { name: string; level: number; hp: number; features: string[]; asi: boolean }
export interface CombatReport {
  outcome: "victory" | "defeat";
  xpEach: number;
  levels: LevelReport[];
  lootCp: number;
  lootItems: string[];
  fallen: string[];
  bossSlain: boolean;
  foes: string[];
}

/**
 * Settles a finished fight. Writes HP and slots back, applies permadeath (a dead companion leaves for good; the PC's death, or the
 * whole party falling, ends the run), stabilizes survivors at 0 HP, shares XP and applies level-ups (companions choose
 * automatically; the player's ASI and subclass wait for the level-up screen), and hands out loot. Pre: g.combat.over is set.
 */
export function finishCombat(data: GameData, g: GameState): CombatReport {
  const s = g.combat;
  if (!s || !s.over) throw new Error("no finished fight to settle");
  const foes = s.combatants.filter((c) => c.side === "foes");
  const report: CombatReport = { outcome: s.over, xpEach: 0, levels: [], lootCp: 0, lootItems: [], fallen: [], bossSlain: false, foes: [...new Set(foes.map((f) => f.ref))] };
  for (const c of s.combatants) if (c.side === "party") { const i = g.party.findIndex((ch) => ch.id === c.ref); if (i >= 0) g.floor.positions[i] = { ...c.pos }; }
  const { dead } = syncBack(data, s, g.party);
  const killer = foes.map((f) => f.ref).join(", ");
  const hero = pc(g);
  const pcDown = dead.some((d) => d.id === hero.id) || s.over === "defeat";
  // Companions who died leave the party (from the back so indexes stay valid).
  for (let i = g.party.length - 1; i >= 1; i--) {
    const ch = g.party[i] as Character;
    if (dead.some((d) => d.id === ch.id)) { report.fallen.push(ch.name); killMember(data, g, i, `battle with ${killer}`); }
  }
  if (pcDown) {
    killMember(data, g, 0, s.over === "defeat" && !dead.some((d) => d.id === hero.id) ? `the party fell to ${killer}` : `slain in battle by ${killer}`);
    g.combat = null;
    g.combatEncounter = null;
    return report;
  }
  withRng(g, (rng) => {
    for (const ch of g.party) if (ch.hp.current <= 0) {
      const h = rng.int(1, 4);
      ch.hp.current = 1;
      g.seconds += h * 3600;
      say(g, `${ch.name} is stable and wakes after ${h} hour${h > 1 ? "s" : ""} with 1 HP.`, "info");
    }
    const xp = victoryXp(data, s);
    const share = Math.floor(xp / Math.max(1, g.party.length));
    report.xpEach = share;
    for (const ch of g.party) {
      const ups = gainXp(data, ch, share);
      if (ups.length === 0) continue;
      const extra = subclassFeaturesAt(data, ch);
      if (ch.companion) autoAdvance(data, rng, ch); else autoSpells(data, rng, ch);
      report.levels.push({ name: ch.name, level: ch.level, hp: ups.reduce((a, u) => a + u.hpGained, 0), features: [...ups.flatMap((u) => u.newFeatures), ...extra], asi: ups.some((u) => u.asiEarned) });
    }
    const loot = lootForMonsters(data, rng, foes.map((f) => data.monsters.find(f.ref)?.cr ?? "0"), Math.max(...g.party.map((c) => c.level)));
    hero.cp += loot.cp;
    for (const it of loot.items) addItem(data, hero, it.name, 1);
    report.lootCp = loot.cp;
    report.lootItems = loot.items.map((i) => i.name);
  });
  g.kills += foes.length;
  const enc = g.combatEncounter !== null && g.combatEncounter >= 0 ? g.floor.encounters[g.combatEncounter] : undefined;
  if (enc) enc.cleared = true;
  const toughest = [...foes].sort((a, b) => crValue(data.monsters.find(b.ref)?.cr ?? "0") - crValue(data.monsters.find(a.ref)?.cr ?? "0"))[0];
  const site = siteLandmark(g);
  const mainBoss = enc?.boss === true && (site?.dungeon?.main ?? g.depth >= g.finalDepth);
  if (enc?.boss) {
    report.bossSlain = true;
    if (site?.dungeon) site.dungeon.cleared = true;
    if (mainBoss) g.bossDefeated = true;
    g.deeds.push(`Slew ${g.bossName} on floor ${g.depth}${site && !mainBoss ? ` of ${site.name}` : ""}.`);
  } else if (toughest) g.deeds.push(`Defeated ${report.foes.join(", ")} ${g.depth === 0 ? "on the surface" : `on floor ${g.depth}`}${enc?.title ? ` (${enc.title})` : ""}.`);
  say(g, `Victory! ${report.xpEach} XP each.${report.lootCp || report.lootItems.length ? ` Loot: ${[report.lootCp ? formatCopper(report.lootCp) : "", ...report.lootItems].filter(Boolean).join(", ")}.` : ""}`, "good");
  for (const l of report.levels) say(g, `${l.name} reaches level ${l.level} (+${l.hp} HP)${l.features.length ? `: ${l.features.join(", ")}` : ""}.`, "good");
  if (enc?.boss && !mainBoss) say(g, `${site?.name ?? "The lair"} is cleared: its master is dead. The way back up is the arrival stairs.`, "good");
  g.combat = null;
  g.combatEncounter = null;
  g.phase = g.bossDefeated && mainBoss ? "won" : "explore";
  if (g.phase === "won") g.deeds.push(`Conquered ${site?.name ?? `all ${g.finalDepth} floors`}.`);
  markExplored(data, g);
  return report;
}

/**
 * The hero's level-up choices still waiting (ASI, subclass, fighting style, and the class options of classOptions.ts: pact boon,
 * Metamagic, Eldritch Invocations, maneuvers). `options` counts each kind; `option` is true when any is waiting.
 */
export function pendingChoices(data: GameData, g: GameState): { asi: boolean; subclass: boolean; fightingStyle: boolean; option: boolean; options: Record<OptionKind, number> } {
  const hero = pc(g);
  const cls = data.classes.require(hero.className);
  const hasSubs = data.subclasses.list().some((s) => s.className.toLowerCase() === cls.name.toLowerCase());
  const options = pendingOptions(data, hero);
  // A choice with nothing left to qualify for is not waiting (it would block the screen forever).
  for (const k of Object.keys(options) as OptionKind[]) if (options[k] > 0 && availableOptions(data, hero, k).length === 0) options[k] = 0;
  return {
    asi: hero.pendingAsi > 0, subclass: hasSubs && !hero.subclassName && hero.level >= cls.subclassLevel, fightingStyle: needsFightingStyle(hero),
    option: Object.values(options).some((n) => n > 0), options,
  };
}

export { conscious, currentActor };
