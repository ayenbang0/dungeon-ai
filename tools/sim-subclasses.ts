/**
 * Simulated fights for every subclass (run: npx tsx tools/sim-subclasses.ts [seedsPerCase]).
 *
 * Levels default to 3, 6, 11 and 17; set SIM_LEVELS=1,2,20 (comma list) for others.
 *
 * For each subclass and a few levels, builds a hero of that subclass plus two companions the way the game does (buildCompanion,
 * autoAdvance), puts them against monsters of a fitting challenge rating, and lets the AI play both sides for up to 25 rounds.
 * On the hero's turns it also tries every subclass feature row the menu says is usable, on a random legal target, the way a player
 * could. It reports crashes (any thrown error from the AI or a turn change, and non-validation errors from features), broken
 * numbers (NaN or out-of-range hit points or pools) and fights that never end. Exit code 1 when anything is found.
 */
import { playAiTurn, playLegendaryActions } from "../src/engine/ai.js";
import { type Combatant, type CombatState, type Ctx, currentActor, endTurn, startCombat } from "../src/engine/combat.js";
import { gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { featureRows, featureTargets, useFeature } from "../src/engine/features.js";
import { createRng } from "../src/engine/rng.js";
import { autoAdvance, buildCompanion, chooseSubclass } from "../src/game/party.js";

const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];
const LEVELS = (process.env.SIM_LEVELS ?? "3,6,11,17").split(",").map(Number);
const SEEDS = Number(process.argv[2] ?? 2);
const CLASSES = data.classes.list().map((c) => c.name);

const crNum = (cr: string): number => (cr.includes("/") ? Number(cr.split("/")[0]) / Number(cr.split("/")[1]) : Number(cr));
const monsters = data.monsters.list().filter((m) => !/swarm/i.test(m.name));

interface Finding { kind: string; where: string; detail: string }
const findings: Finding[] = [];
const seen = new Set<string>();
function report(kind: string, where: string, e: unknown): void {
  const detail = e instanceof Error ? `${e.constructor.name}: ${e.message}\n    ${(e.stack ?? "").split("\n").slice(1, 9).map((l) => l.trim()).join("\n    ")}` : String(e);
  const key = `${kind}|${detail.split("\n")[0]}`;
  if (seen.has(key)) return;
  seen.add(key);
  findings.push({ kind, where, detail });
}

function checkNumbers(s: CombatState, where: string): void {
  for (const c of s.combatants) {
    if (!Number.isFinite(c.hp) || !Number.isFinite(c.maxHp) || !Number.isFinite(c.temp) || !Number.isFinite(c.ac)) report("bad-number", where, `${c.name}: hp ${c.hp}/${c.maxHp} temp ${c.temp} ac ${c.ac}`);
    if (c.hp > c.maxHp) report("hp-over-max", where, `${c.name}: hp ${c.hp} > max ${c.maxHp}`);
    if (c.temp < 0) report("bad-number", where, `${c.name}: temp ${c.temp}`);
    for (const [k, v] of Object.entries(c.uses)) if (typeof v === "number" && (!Number.isFinite(v) || v < 0)) report("bad-pool", where, `${c.name}: ${k} = ${v}`);
  }
}

/** Tries every usable subclass row of `c` once (validation refusals are fine; anything else is a finding). */
function tryRows(ctx: Ctx, s: CombatState, c: Combatant, where: string): void {
  let rows;
  try { rows = featureRows(ctx, s, c); } catch (e) { report("rows-crash", where, e); return; }
  for (const r of rows.filter((x) => x.id.startsWith("sub-") && !x.blocked)) {
    if (s.over || currentActor(s).id !== c.id || c.hp <= 0) return;
    let aim: { targetId?: string; point?: { x: number; y: number } } = {};
    try {
      if (r.target === "ally" || r.target === "foe") {
        const ts = featureTargets(s, c, r.id);
        if (ts.length === 0) continue;
        aim = { targetId: ctx.rng.pick(ts).id };
      } else if (r.target === "point") {
        const foe = s.combatants.find((x) => x.side !== c.side && x.hp > 0);
        if (!foe) continue;
        aim = { point: { ...foe.pos } };
      } else if (r.target === "beast") continue;
    } catch (e) { report("targets-crash", `${where} ${r.id}`, e); continue; }
    try { useFeature(ctx, s, c, r.id, aim); }
    catch (e) { if (!(e instanceof Error) || e.constructor !== Error) report("feature-crash", `${where} ${r.id}`, e); }
    checkNumbers(s, `${where} after ${r.id}`);
  }
}

function pickFoes(rng: ReturnType<typeof createRng>, level: number): string[] {
  const maxCr = Math.max(1, Math.round(level * 0.6));
  const pool = monsters.filter((m) => { const n = crNum(m.cr); return n >= Math.max(0.25, maxCr / 3) && n <= maxCr; });
  return [rng.pick(pool).name, rng.pick(pool).name, rng.pick(pool).name];
}

let fights = 0, victories = 0, defeats = 0, timeouts = 0, featureUses = 0;
const t0 = Date.now();
for (const sub of data.subclasses.list()) {
  const cls = data.classes.find(sub.className);
  if (!cls) continue;
  for (const level of LEVELS) {
    if (level < cls.subclassLevel) continue;
    for (let seed = 0; seed < SEEDS; seed++) {
      const where = `${sub.className}/${sub.name} L${level} seed ${seed}`;
      const rng = createRng(`sim|${sub.name}|${level}|${seed}`);
      const ctx: Ctx = { data, rng };
      let s: CombatState;
      try {
        const hero = buildCompanion(data, rng, "pc", cls.name, []);
        gainXp(data, hero, XP[level] ?? 0);
        chooseSubclass(data, hero, sub.name);
        autoAdvance(data, rng, hero);
        const mates = [0, 1].map((i) => {
          const m = buildCompanion(data, rng, `c${i}`, rng.pick(CLASSES), [hero.name]);
          gainXp(data, m, XP[level] ?? 0);
          autoAdvance(data, rng, m);
          return m;
        });
        for (const ch of [hero, ...mates]) ch.hp.current = ch.hp.max;
        s = startCombat(ctx, [hero, ...mates], pickFoes(rng, level).map((n) => data.monsters.require(n)));
      } catch (e) { report("setup-crash", where, e); continue; }
      fights++;
      const heroId = s.combatants.find((c) => c.side === "party")?.id;
      try {
        for (let guard = 0; guard < 400 && !s.over && s.round <= 25; guard++) {
          const c = currentActor(s);
          if (c.id === heroId && c.hp > 0) { const before = s.log.length; tryRows(ctx, s, c, where); if (s.log.length > before) featureUses++; }
          if (!s.over) playAiTurn(ctx, s);
          checkNumbers(s, where);
          if (!s.over) playLegendaryActions(ctx, s, c.id);
          if (!s.over) endTurn(ctx, s);
        }
      } catch (e) { report("turn-crash", where, e); continue; }
      if (s.over === "victory") victories++;
      else if (s.over === "defeat") defeats++;
      else timeouts++;
    }
  }
}
console.log(`${fights} fights in ${((Date.now() - t0) / 1000).toFixed(1)} s: ${victories} won, ${defeats} lost, ${timeouts} still going after 25 rounds; hero feature rows used in ${featureUses} turns.`);
for (const f of findings) console.log(`\n[${f.kind}] ${f.where}\n  ${f.detail}`);
console.log(`\n${findings.length} distinct finding(s).`);
process.exit(findings.length > 0 ? 1 : 0);
