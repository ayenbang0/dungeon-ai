/**
 * What the game master can know right now, and what a Perception check turns up. One job: read the run state into compact plain
 * text (location, terrain, light, companions, what the party has spotted, the fight and its battlefield) without leaking anything
 * the party has not seen, and resolve the hero's Perception roll against hidden things. Also the compass helpers the movement
 * tools share. `describeScene` is pure; `perceptionCheck` only queues its roll and sets found/spotted/discovered flags.
 */
import { skillBonus } from "../engine/character.js";
import { placeFrom } from "../engine/compass.js";
import {
  type Combatant, type CombatState, type RollEvent, alive, conscious, coverFor, lightField, monsterCombatant, sightOf,
} from "../engine/combat.js";
import type { GameData } from "../engine/data.js";
import { rollD20 } from "../engine/dice.js";
import {
  type Pos, type SightResult, TERRAIN, type TerrainKind, distanceFeet, hasLineOfSight, lightAt, posKey, terrainAt,
} from "../engine/environment.js";
import { pcCombatant } from "./battle.js";
import { describeFoes, floorField, isExplored, noticeBetween, withRng } from "./explore.js";
import { roomAt } from "./floor.js";
import { npcLabel, npcsInSight, sceneNpcLines } from "./npcs.js";
import { type FloorEncounter, type GameState, type Landmark, type Npc, pc } from "./state.js";

// ------------------------------------------------------------------ compass

const VECTORS: Record<string, readonly [number, number]> = {
  right: [1, 0], east: [1, 0], e: [1, 0],
  left: [-1, 0], west: [-1, 0], w: [-1, 0],
  up: [0, -1], north: [0, -1], n: [0, -1],
  down: [0, 1], south: [0, 1], s: [0, 1],
  "north-east": [1, -1], ne: [1, -1], "up-right": [1, -1], "right-up": [1, -1],
  "north-west": [-1, -1], nw: [-1, -1], "up-left": [-1, -1], "left-up": [-1, -1],
  "south-east": [1, 1], se: [1, 1], "down-right": [1, 1], "right-down": [1, 1],
  "south-west": [-1, 1], sw: [-1, 1], "down-left": [-1, 1], "left-down": [-1, 1],
};

/**
 * Parses a direction word into a unit step (screen convention: up/north = -y, right/east = +x).
 * Accepts "right", "north-east", "northeast", "north east", "ne", "up-right"... case-insensitively.
 * Pre: none. Post: [dx, dy] with each in -1..1, or null when the word names no direction. Throws: never.
 */
export function directionVector(word: string): [number, number] | null {
  const key = word.trim().toLowerCase().replace(/[\s_]+/g, "-").replace(/^(north|south)(east|west)$/, "$1-$2");
  const v = VECTORS[key];
  return v ? [v[0], v[1]] : null;
}


/** Rough health word for a foe: healthy, bloodied or near death (exact numbers stay hidden). */
export function healthWord(hp: number, maxHp: number): string {
  if (hp <= 0) return "down";
  const p = hp / Math.max(1, maxHp);
  return p >= 0.5 ? "healthy" : p >= 0.25 ? "bloodied" : "near death";
}

const trim = (text: string, limit: number): string => (text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`);

// ------------------------------------------------------------------ shared reading helpers

/** Landmarks of the current floor (older saves have none). */
export const landmarksOf = (g: GameState): readonly Landmark[] => g.floor.landmarks ?? [];

/** Where the hero stands: the combatant's cell during a fight, else the party leader's cell. */
export function heroPos(g: GameState): Pos {
  const s = g.combat;
  return s && !s.over ? pcCombatant(s).pos : (g.floor.positions[0] as Pos);
}

const inFight = (g: GameState): CombatState | null => (g.combat && !g.combat.over ? g.combat : null);

/** What a landmark offers, for the GM: a dungeon entrance (floors, whether its lair is cleared), a teleportation circle or a planar gate. */
export function landmarkKind(l: Landmark): string {
  if (l.dungeon) return `; ${l.portal ? "planar gate" : "dungeon entrance"}, ${l.dungeon.floors} floor${l.dungeon.floors === 1 ? "" : "s"} (${l.dungeon.purpose})${l.dungeon.cleared ? ", its lair is cleared" : ""}; stand on it and descend`;
  if (l.portal) return `; teleportation circle${l.portal.destination ? ` to ${l.portal.destination}` : ""}; stand on it and use_portal`;
  return "";
}

/** Spoken place of a landmark relative to the viewer. */
export function landmarkWhere(l: Landmark): string {
  switch (l.domain) {
    case "sky": return "in the sky";
    case "sea": return "across the water";
    case "underground": return "underground";
    case "overland": return l.distant ? "far off on the horizon" : "in the open country";
  }
}

const FEATURE_KINDS: readonly TerrainKind[] = [
  "door-closed", "door-open", "shallow-water", "deep-water", "pit", "lava", "fire", "web", "ice", "fog", "statue", "brazier", "pillar", "boulder", "furniture", "tree",
];

/** Nearest cell of each interesting terrain kind within `radiusCells` of `from` that has a clear line of sight. */
function nearbyFeatures(g: GameState, from: Pos, radiusCells: number): { kind: TerrainKind; pos: Pos }[] {
  const env = g.floor.layout.env;
  const best = new Map<TerrainKind, { pos: Pos; feet: number }>();
  for (let y = Math.max(0, from.y - radiusCells); y <= Math.min(env.height - 1, from.y + radiusCells); y++) {
    for (let x = Math.max(0, from.x - radiusCells); x <= Math.min(env.width - 1, from.x + radiusCells); x++) {
      const p = { x, y };
      const kind = terrainAt(env, p);
      if (!FEATURE_KINDS.includes(kind)) continue;
      const feet = distanceFeet(from, p);
      if (feet === 0 || feet > radiusCells * 5) continue;
      const cur = best.get(kind);
      if (cur && cur.feet <= feet) continue;
      if (!hasLineOfSight(env, from, p)) continue;
      best.set(kind, { pos: p, feet });
    }
  }
  return [...best].map(([kind, v]) => ({ kind, pos: v.pos })).sort((a, b) => distanceFeet(from, a.pos) - distanceFeet(from, b.pos));
}

/** The room role or open-air word describing a cell ("the tavern", "a corridor", "the open"). */
function placeWord(g: GameState, p: Pos): string {
  const room = roomAt(g.floor.layout, p);
  if (room) return `${room.role} room`;
  return g.depth === 0 ? "the open streets and country" : "a corridor";
}

/** Best sight any conscious party member has of `foe`, or null when nobody sees it (hidden or out of sight). */
export function partySight(s: CombatState, foe: Combatant): SightResult | null {
  let result: SightResult | null = null;
  for (const c of s.combatants) {
    if (c.side !== "party" || !alive(c) || c.hp <= 0) continue;
    const r = sightOf(s, c, foe);
    if (r.sight === "clear") return r;
    if (r.sight !== "unseen") result = r;
  }
  return result;
}

const conditionWords = (c: Combatant): string => (c.conditions.length === 0 ? "none" : c.conditions.map((x) => x.name).join(", "));

// ------------------------------------------------------------------ the scene

/** Line labels `sceneSummary` keeps (the rest is detail for a full `scene` call). */
const SUMMARY_LABELS = ["Location", "Hero", "Spotted", "Person", "Combat", "Foe", "Your turn"] as const;

/**
 * Everything the game master knows right now as plain-text lines: where the hero is, terrain and light, companions, exits,
 * landmarks, nearby features, groups the party has spotted, and in a fight the round, turn, initiative, resources, every foe
 * the party can see and the battlefield. Never mentions a monster the party has not spotted or cannot see.
 * Pre: party[0] is the hero. Post: pure (no mutation). Throws: never for a consistent GameState.
 */
export function describeScene(data: GameData, g: GameState): string {
  const env = g.floor.layout.env;
  const s = inFight(g);
  const me = s ? pcCombatant(s) : null;
  const pos = me ? me.pos : (g.floor.positions[0] as Pos);
  const lines: string[] = [];
  lines.push(`Location: ${g.depth === 0 ? "the open surface (open air; dungeons, ruins and circles lie scattered across it)" : `${g.site ?? "a dungeon"}, floor ${g.depth} of ${g.finalDepth}`}; ${env.theme} setting, weather ${env.weather}.`);
  lines.push(`Hero ${pc(g).name} at (${pos.x},${pos.y}) in ${placeWord(g, pos)}; standing on ${TERRAIN[terrainAt(env, pos)].label}; ${lightAt(s ? lightField(s) : floorField(data, g), pos)} light.`);
  g.party.forEach((ch, i) => {
    if (i === 0) return;
    const p = s ? (s.combatants.find((c) => c.ref === ch.id)?.pos ?? (g.floor.positions[i] as Pos)) : (g.floor.positions[i] as Pos);
    lines.push(`Companion ${ch.name} (${ch.className}) at (${p.x},${p.y}), ${placeFrom(pos, p)}, HP ${ch.hp.current}/${ch.hp.max}.`);
  });
  if (g.depth > 0) {
    const exit = g.floor.layout.exit;
    if (g.depth < g.finalDepth && (isExplored(g, exit) || hasLineOfSight(env, pos, exit))) lines.push(`Stairs down: ${placeFrom(pos, exit)}.`);
    lines.push(`Arrival stairs (the way up to the surface, ascend): ${placeFrom(pos, g.floor.layout.start)}.`);
  }
  for (const l of landmarksOf(g)) {
    const here = distanceFeet(pos, l.pos);
    if (l.discovered) {
      lines.push(`Landmark ${l.name} (${landmarkWhere(l)}${landmarkKind(l)}): ${here === 0 ? "you stand at it" : placeFrom(pos, l.pos)}. ${trim(l.summary, 240)}`);
    } else if (here <= 60 && hasLineOfSight(env, pos, l.pos)) {
      lines.push(`Something of interest lies ${placeFrom(pos, l.pos)} (not yet identified).`);
    }
  }
  const feats = nearbyFeatures(g, pos, 6);
  if (feats.length > 0) lines.push(`Nearby: ${feats.map((f) => `${TERRAIN[f.kind].label} ${placeFrom(pos, f.pos)}`).join("; ")}.`);
  const traps = g.floor.traps.filter((t) => t.found && !t.sprung && distanceFeet(pos, t.pos) <= 30);
  if (traps.length > 0) lines.push(`Known traps: ${traps.map((t) => `${t.kind === "pit" ? "pit trap" : "dart trap"} ${placeFrom(pos, t.pos)}`).join("; ")}.`);
  const gold = g.floor.treasures.filter((t) => !t.taken && distanceFeet(pos, t.pos) <= 30 && hasLineOfSight(env, pos, t.pos));
  if (gold.length > 0) lines.push(`Treasure in view: ${gold.map((t) => placeFrom(pos, t.pos)).join("; ")}.`);

  if (!s) {
    g.floor.encounters.forEach((enc: FloorEncounter, i) => {
      if (enc.cleared || !enc.spotted) return;
      const near = enc.foes.reduce((a, f) => Math.min(a, distanceFeet(pos, f.pos)), Infinity);
      const f = enc.foes.find((x) => distanceFeet(pos, x.pos) === near) as { pos: Pos };
      lines.push(`Spotted: ${describeFoes(enc)}, ${placeFrom(pos, f.pos)}; ${noticeBetween(data, g, i).foesSee ? "they are aware of the party" : "they have not noticed the party"}.`);
    });
    lines.push(...sceneNpcLines(data, g, pos));
    return lines.join("\n");
  }

  const cur = s.combatants.find((c) => c.id === s.order[s.turnIndex]);
  lines.push(`Combat: round ${s.round}, ${cur ? `${cur.name}'s turn` : "between turns"}.`);
  const mine = (me as Combatant);
  if (cur && cur.id === mine.id) {
    const t = mine.turn;
    lines.push(`Your turn: action ${t.action ? "ready" : "spent"}, bonus action ${t.bonus ? "ready" : "spent"}, reaction ${t.reaction ? "ready" : "spent"}, ${t.movement} ft of movement left${t.dodging ? ", dodging" : ""}${t.disengaged ? ", disengaged" : ""}.`);
  }
  lines.push(`Hero: HP ${mine.hp}/${mine.maxHp}, AC ${mine.ac}, conditions ${conditionWords(mine)}${mine.hiddenStealth !== undefined ? `, hidden (Stealth ${mine.hiddenStealth})` : ""}.`);
  const seen = new Map<string, SightResult>();
  for (const c of s.combatants) {
    if (c.side !== "foes" || !alive(c)) continue;
    const r = partySight(s, c);
    if (r) seen.set(c.id, r);
  }
  const order = s.order.flatMap((id) => {
    const c = s.combatants.find((x) => x.id === id);
    if (!c || !alive(c)) return [];
    if (c.side === "party") return [`${c.name}${c.id === mine.id ? " (you)" : ""} ${c.hp}/${c.maxHp} HP`];
    return seen.has(c.id) ? [`${c.name} [${c.id}] ${healthWord(c.hp, c.maxHp)}`] : [];
  });
  lines.push(`Initiative order: ${order.join(" > ")}.`);
  for (const c of s.combatants) {
    if (c.side !== "foes" || !alive(c)) continue;
    const r = seen.get(c.id);
    if (!r) continue;
    const cover = coverFor(s, mine.pos, c);
    lines.push(`Foe ${c.name} [${c.id}]: ${placeFrom(mine.pos, c.pos)}; ${healthWord(c.hp, c.maxHp)}; conditions ${conditionWords(c)}; ${r.sight === "clear" ? "in clear sight" : "lightly obscured"}${cover === "none" ? "" : `, ${cover} cover from you`}.`);
  }
  for (const c of s.combatants) {
    if (c.side !== "party" || c.id === mine.id || !alive(c)) continue;
    lines.push(`Ally ${c.name} [${c.id}]: ${placeFrom(mine.pos, c.pos)}; HP ${c.hp}/${c.maxHp}${c.hp <= 0 ? " (down)" : ""}; conditions ${conditionWords(c)}.`);
  }
  const hazards = feats.filter((f) => TERRAIN[f.kind].onEnter || TERRAIN[f.kind].obscurement !== "none");
  lines.push(`Battlefield: ${env.ambient} ambient light, weather ${env.weather}${hazards.length > 0 ? `; hazards ${hazards.map((f) => `${TERRAIN[f.kind].label} ${placeFrom(mine.pos, f.pos)}`).join(", ")}` : ""}.`);
  return lines.join("\n");
}

/** The headline of the scene (location, hero, spotted groups, the fight and visible foes) for action results. */
export function sceneSummary(data: GameData, g: GameState): string {
  return describeScene(data, g).split("\n").filter((l) => SUMMARY_LABELS.some((k) => l.startsWith(k))).join("\n");
}

// ------------------------------------------------------------------ perception

export interface PerceptionResult {
  natural: number;
  total: number;
  dc?: undefined;
  /** One short phrase per thing found. */
  found: string[];
  /** Facts for the GM to narrate. */
  text: string;
}

const d20Event = (label: string, natural: number, dice: readonly number[], modifier: number): RollEvent => ({
  kind: "check", label, sides: 20, dice: [...dice], kept: [natural], modifier, total: natural + modifier, outcome: "info",
});

/** Passive-stealth DC at which a monster group's most hidden member is noticed (10 + its Stealth bonus). */
function stealthDc(data: GameData, enc: FloorEncounter): number {
  return Math.min(...enc.foes.map((f) => {
    const m = data.monsters.find(f.name);
    return m ? 10 + (monsterCombatant(m, "x", f.pos).skills["stealth"] ?? 0) : 10;
  }));
}

/**
 * Rolls the hero's Perception and reveals what the total can find: hidden traps within 30 ft (DC <= total), unspotted groups
 * within 60 ft in sight (stealth DC <= total), unseen treasure within 30 ft ("something glints", never picked up), the way to the
 * stairs (total >= 12), landmarks within 60 ft, details of the surroundings, and in a fight hiding foes and what the foes are doing.
 * Pre: party[0] is the hero. Post: the roll is queued; only `found`/`spotted`/`discovered` flags (and a hiding foe's cover) change.
 * Throws: never for a consistent GameState.
 */
export function perceptionCheck(data: GameData, g: GameState): PerceptionResult {
  const hero = pc(g);
  const bonus = skillBonus(hero, "perception");
  const r = withRng(g, (rng) => rollD20(rng));
  const total = r.kept + bonus;
  g.rollQueue.push(d20Event(`${hero.name} Perception`, r.kept, r.dice, bonus));
  const env = g.floor.layout.env;
  const s = inFight(g);
  const pos = heroPos(g);
  const found: string[] = [];
  const facts: string[] = [];
  const add = (short: string, fact: string): void => { found.push(short); facts.push(fact); };

  for (const t of g.floor.traps) {
    if (t.found || t.sprung || distanceFeet(pos, t.pos) > 30 || !hasLineOfSight(env, pos, t.pos) || total < t.dc) continue;
    t.found = true;
    add(`${t.kind === "pit" ? "pit trap" : "dart trap"} ${placeFrom(pos, t.pos)}`, `A hidden ${t.kind === "pit" ? "pit" : "dart trap"} is rigged ${placeFrom(pos, t.pos)}.`);
  }
  if (!s) {
    g.floor.encounters.forEach((enc, i) => {
      if (enc.cleared || enc.spotted) return;
      const seeable = enc.foes.filter((f) => distanceFeet(pos, f.pos) <= 60 && hasLineOfSight(env, pos, f.pos));
      if (seeable.length === 0 || total < stealthDc(data, enc)) return;
      enc.spotted = true;
      const f = seeable[0] as { pos: Pos };
      add(`${describeFoes(enc)} ${placeFrom(pos, f.pos)}`, `${describeFoes(enc)} lurk ${placeFrom(pos, f.pos)}; ${noticeBetween(data, g, i).foesSee ? "they are watching the party" : "they have not noticed the party"}.`);
    });
  }
  if (total >= 10) {
    for (const t of g.floor.treasures) {
      if (t.taken || distanceFeet(pos, t.pos) > 30 || !hasLineOfSight(env, pos, t.pos)) continue;
      add(`something glints ${placeFrom(pos, t.pos)}`, `Something glints ${placeFrom(pos, t.pos)} (not yet taken).`);
    }
  }
  if (total >= 12 && g.depth > 0 && g.depth < g.finalDepth && !isExplored(g, g.floor.layout.exit)) {
    const e = g.floor.layout.exit;
    add(`stairs down ${placeFrom(pos, e)}`, `You work out where the stairs down lie: ${placeFrom(pos, e)}.`);
  }
  for (const l of landmarksOf(g)) {
    if (l.discovered || total < 8 || distanceFeet(pos, l.pos) > 60) continue;
    l.discovered = true;
    add(`landmark ${l.name}`, `${l.name} (${landmarkWhere(l)}${landmarkKind(l)}) comes into view ${placeFrom(pos, l.pos)}: ${trim(l.summary, 240)}`);
  }
  if (total >= 12) {
    const people = npcsInSight(data, g, pos).filter((n) => distanceFeet(pos, n.pos) <= 30);
    for (const n of people) add(`${n.name}'s manner`, `You notice ${n.name} (${n.title}) ${placeFrom(pos, n.pos)}: ${n.mannerism.toLowerCase()}.`);
    const wary = people.find((n) => total >= 20 && n.attitude !== "friendly");
    if (wary) add(`${wary.name} hides something`, `Something about ${wary.name} rings false; there is a flaw or a secret behind the ${wary.mannerism.toLowerCase()} (not yet clear; an Insight check would tell more).`);
  }
  if (total >= 8) {
    const feats = nearbyFeatures(g, pos, 6).filter((f) => f.kind !== "door-open");
    const role = roomAt(g.floor.layout, pos)?.role;
    const flavour = [role ? `the ${role} room` : "", ...feats.map((f) => `${TERRAIN[f.kind].label} ${placeFrom(pos, f.pos)}`)].filter(Boolean);
    if (flavour.length > 0) facts.push(`Details of the surroundings: ${flavour.join("; ")}.`);
  }
  if (s) {
    const mine = pcCombatant(s);
    for (const c of s.combatants) {
      if (c.side !== "foes" || !alive(c) || c.hiddenStealth === undefined || total < c.hiddenStealth) continue;
      delete c.hiddenStealth;
      add(`${c.name} hiding ${placeFrom(mine.pos, c.pos)}`, `${c.name} [${c.id}] was hiding ${placeFrom(mine.pos, c.pos)}; it is exposed now.`);
    }
    for (const c of s.combatants) {
      if (c.side !== "foes" || !alive(c) || !conscious(c) || !partySight(s, c)) continue;
      const adj = s.combatants.filter((x) => x.side === "party" && alive(x) && distanceFeet(x.pos, c.pos) <= 5).map((x) => x.name);
      facts.push(`${c.name} [${c.id}] ${placeFrom(mine.pos, c.pos)}: ${adj.length > 0 ? `engaged with ${adj.join(", ")}` : "not in melee"}${c.hiddenStealth !== undefined ? ", trying to stay hidden" : ""}; ${healthWord(c.hp, c.maxHp)}.`);
    }
  }
  const head = `Perception ${total} (d20 ${r.kept} ${bonus >= 0 ? "+" : "-"} ${Math.abs(bonus)}).`;
  const body = facts.length > 0 ? facts.join(" ") : "Nothing out of the ordinary reveals itself.";
  return { natural: r.kept, total, found, text: `${head} ${body}` };
}

/** Keys of the cells a landmark list covers (for callers that need membership tests). */
export const landmarkKeys = (g: GameState): Set<string> => new Set(landmarksOf(g).map((l) => posKey(l.pos)));

// ------------------------------------------------------------------ insight

export interface InsightResult { natural: number; total: number; person: Npc; text: string }

/** Insight totals that reveal an NPC's ideal, bond and flaw or secret (DC 10, 14, 18). */
export const INSIGHT_DCS = { ideal: 10, bond: 14, flaw: 18 } as const;

/**
 * Rolls the hero's Wisdom (Insight) against `person`: total >= 10 reveals the person's ideal, >= 14 the bond, >= 18 the flaw or
 * secret; below 10 the hero cannot read them. A hostile person is harder to read (-2 to the total).
 * Pre: party[0] is the hero. Post: the roll is queued; nothing else changes. Throws: never for a consistent GameState.
 */
export function insightCheck(g: GameState, person: Npc): InsightResult {
  const hero = pc(g);
  const bonus = skillBonus(hero, "insight") - (person.attitude === "hostile" ? 2 : 0);
  const r = withRng(g, (rng) => rollD20(rng));
  const total = r.kept + bonus;
  g.rollQueue.push(d20Event(`${hero.name} Insight`, r.kept, r.dice, bonus));
  const reads: string[] = [];
  if (total >= INSIGHT_DCS.ideal) reads.push(`ideal: ${person.ideal}`);
  if (total >= INSIGHT_DCS.bond) reads.push(`bond: ${person.bond}`);
  if (total >= INSIGHT_DCS.flaw) reads.push(`flaw or secret: ${person.flaw}`);
  const head = `Insight ${total} (d20 ${r.kept} ${bonus >= 0 ? "+" : "-"} ${Math.abs(bonus)}) on ${npcLabel(person)}.`;
  const body = reads.length > 0 ? `The hero reads them: ${reads.join("; ")}.` : "The hero cannot make them out.";
  return { natural: r.kept, total, person, text: `${head} ${body}` };
}
