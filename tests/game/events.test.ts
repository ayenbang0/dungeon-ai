import { describe, expect, it } from "vitest";
import { loadGameData, emptyGameData } from "../../src/engine/data.js";
import { adjustedXp } from "../../src/engine/encounters.js";
import type { TerrainKind } from "../../src/engine/environment.js";
import { createRng } from "../../src/engine/rng.js";
import { partyThreshold } from "../../src/engine/tables.js";
import {
  ENCOUNTER_CHANCE, EVENT_CHANCE, EVENT_IDS, STEPS_PER_CHECK, biomeOf, biomePool, rollSurfaceEvent, severityDice, surfaceEncounter,
  travelCheck, type SurfaceEvent,
} from "../../src/game/events.js";

const data = loadGameData("data");
const TERRAINS: readonly TerrainKind[] = ["floor", "tree", "foliage", "shallow-water", "deep-water", "mud", "boulder", "rubble", "ice", "fog"];
const PARTIES: readonly (readonly number[])[] = [[1], [1, 1, 2], [3, 3, 3, 4], [5, 5, 6, 6], [11, 11, 12, 12], [17, 18, 19, 20]];
const LANDMARKS = ["Old Mill Ruins", "Raven Barrow"];
const ctx = (over: Partial<Parameters<typeof rollSurfaceEvent>[2]> = {}): Parameters<typeof rollSurfaceEvent>[2] => ({
  levels: [3, 3, 4], terrain: "floor", hour: 12, weather: "clear", landmarkNames: LANDMARKS, recent: [], ...over,
});

describe("travelCheck", () => {
  // If this fails: the documented ~6% encounter / ~8% event per 100 ft check drifts and the open world is either empty or a gauntlet.
  it("yields ~6% encounters and ~8% events per check over 10k checks", () => {
    const rng = createRng("tc");
    let enc = 0;
    let ev = 0;
    for (let i = 0; i < 10_000; i++) {
      const r = travelCheck(rng, STEPS_PER_CHECK, 0);
      if (r === "encounter") enc++; else if (r === "event") ev++;
    }
    expect(enc / 10_000).toBeGreaterThan(ENCOUNTER_CHANCE - 0.012);
    expect(enc / 10_000).toBeLessThan(ENCOUNTER_CHANCE + 0.012);
    expect(ev / 10_000).toBeGreaterThan(EVENT_CHANCE - 0.012);
    expect(ev / 10_000).toBeLessThan(EVENT_CHANCE + 0.012);
  });

  // If this fails: calling once per step (the runtime's loop) rolls a different rate than one call per 100 ft, so walking feels random-rate-dependent.
  it("single-step calls add up to the same encounter rate", () => {
    const rng = createRng("tc-steps");
    let enc = 0;
    const n = 200_000;
    for (let i = 0; i < n; i++) if (travelCheck(rng, 1, 0) === "encounter") enc++;
    const expected = (n / STEPS_PER_CHECK) * ENCOUNTER_CHANCE;
    expect(enc).toBeGreaterThan(expected * 0.85);
    expect(enc).toBeLessThan(expected * 1.15);
  });

  // If this fails: standing still or a zero-time call can trigger events.
  it("never fires without steps or time", () => {
    const rng = createRng("tc-zero");
    for (let i = 0; i < 2000; i++) expect(travelCheck(rng, 0, 0)).toBe("none");
  });

  // If this fails: an 8-hour rest rolls the same as a minute of walking and camping becomes free of risk.
  it("an hour of time is worth a whole check", () => {
    const rng = createRng("tc-hour");
    let none = 0;
    for (let i = 0; i < 5000; i++) if (travelCheck(rng, 0, 8) === "none") none++;
    // P(no hit in 8 checks) = (1 - .14)^8 ~ 0.30
    expect(none / 5000).toBeGreaterThan(0.25);
    expect(none / 5000).toBeLessThan(0.36);
  });

  // If this fails: bad input silently rolls a check instead of surfacing the runtime bug.
  it("rejects negative or non-finite inputs", () => {
    expect(() => travelCheck(createRng(1), -1, 0)).toThrow(RangeError);
    expect(() => travelCheck(createRng(1), 0, Number.NaN)).toThrow(RangeError);
  });
});

describe("surfaceEncounter", () => {
  // If this fails: an encounter can be empty (a battle with nobody) or contain names the monster catalog cannot resolve.
  it("is never empty and only names real monsters, for every terrain, party, and time", () => {
    for (const terrain of TERRAINS) for (const levels of PARTIES) for (const hour of [3, 12]) for (let s = 0; s < 6; s++) {
      const e = surfaceEncounter(data, createRng(`enc-${terrain}-${levels.join("")}-${hour}-${s}`), { levels, terrain, hour });
      expect(e.monsters.length).toBeGreaterThan(0);
      expect(e.flavor.length).toBeGreaterThan(5);
      for (const n of e.monsters) expect(data.monsters.find(n)?.name).toBe(n);
    }
  });

  // If this fails: a level-appropriate party meets an XP budget above the DMG deadly threshold (a TPK from a random roll).
  it("stays below the party's deadly threshold, and within 1.25x of the asked difficulty", () => {
    for (const levels of PARTIES) for (const terrain of TERRAINS) for (const difficulty of ["easy", "medium", "hard"] as const) {
      for (let s = 0; s < 8; s++) {
        const e = surfaceEncounter(data, createRng(`bud-${levels.join("")}-${terrain}-${difficulty}-${s}`), { levels, terrain, hour: 12, difficulty });
        const adj = adjustedXp(e.monsters.map((n) => data.monsters.require(n)), levels.length);
        expect(adj).toBeLessThan(partyThreshold(levels, "deadly"));
        // Cheapest-creature fallback aside, groups honor the asked band.
        if (e.monsters.length > 1) expect(adj).toBeLessThanOrEqual(partyThreshold(levels, difficulty) * 1.25);
      }
    }
  });

  // If this fails: "hard" and "easy" produce the same fights, so the difficulty argument does nothing.
  it("harder difficulty means more XP on average", () => {
    const mean = (difficulty: "easy" | "hard"): number => {
      let sum = 0;
      for (let s = 0; s < 120; s++) {
        const e = surfaceEncounter(data, createRng(`diff-${s}`), { levels: [5, 5, 5, 5], terrain: "tree", hour: 12, difficulty });
        sum += adjustedXp(e.monsters.map((n) => data.monsters.require(n)), 4);
      }
      return sum / 120;
    };
    expect(mean("hard")).toBeGreaterThan(mean("easy") * 1.5);
  });

  // If this fails: night is just day with a different adjective: no undead stalk the dark, or zombies wander noon roads.
  it("brings undead at night and none by day on open ground", () => {
    const undeadCount = (hour: number): number => {
      let n = 0;
      for (let s = 0; s < 300; s++) {
        const e = surfaceEncounter(data, createRng(`night-${hour}-${s}`), { levels: [4, 4, 4], terrain: "floor", hour });
        n += e.monsters.filter((m) => data.monsters.require(m).type.toLowerCase().startsWith("undead")).length;
      }
      return n;
    };
    expect(undeadCount(12)).toBe(0);
    expect(undeadCount(23)).toBeGreaterThan(20);
  });

  // If this fails: forests and open grassland roll the same monsters, so terrain never shapes the world.
  it("uses different pools per biome", () => {
    expect(biomeOf("tree")).toBe("forest");
    expect(biomeOf("mud")).toBe("swamp");
    expect(biomeOf("floor")).toBe("grassland");
    const forest = new Set(biomePool(data, "forest").map((m) => m.name));
    const swamp = new Set(biomePool(data, "swamp").map((m) => m.name));
    expect(forest.size).toBeGreaterThan(20);
    expect(swamp.size).toBeGreaterThan(10);
    expect([...swamp].some((n) => !forest.has(n))).toBe(true);
  });

  // If this fails: saves/replays diverge because the same seed gives a different monster group.
  it("is deterministic per seed", () => {
    const o = { levels: [3, 3, 3], terrain: "tree" as const, hour: 22 };
    expect(surfaceEncounter(data, createRng("det"), o)).toEqual(surfaceEncounter(data, createRng("det"), o));
  });

  // If this fails: an invalid party yields an arbitrary encounter instead of a loud error at the first bad call.
  it("rejects an empty party and out-of-range levels; throws on a catalog with no monsters", () => {
    expect(() => surfaceEncounter(data, createRng(1), { levels: [], terrain: "floor", hour: 12 })).toThrow(RangeError);
    expect(() => surfaceEncounter(data, createRng(1), { levels: [21], terrain: "floor", hour: 12 })).toThrow(RangeError);
    expect(() => surfaceEncounter(emptyGameData(), createRng(1), { levels: [1], terrain: "floor", hour: 12 })).toThrow(Error);
  });
});

describe("rollSurfaceEvent", () => {
  // If this fails: saves/replays diverge because the same seed gives a different event.
  it("is deterministic per seed", () => {
    for (let s = 0; s < 50; s++) expect(rollSurfaceEvent(data, createRng(`e${s}`), ctx())).toEqual(rollSurfaceEvent(data, createRng(`e${s}`), ctx()));
  });

  // If this fails: the player sees the same event twice in a row.
  it("never repeats an id listed in `recent` and runs out (null) once all eligible ids are recent", () => {
    const rng = createRng("recent");
    const recent: string[] = [];
    for (let i = 0; i < EVENT_IDS.length + 2; i++) {
      const e = rollSurfaceEvent(data, rng, ctx({ recent }));
      if (!e) break;
      expect(recent).not.toContain(e.id);
      recent.push(e.id);
    }
    expect(rollSurfaceEvent(data, rng, ctx({ recent }))).toBeNull();
    expect(recent.length).toBeGreaterThan(5);
  });

  // If this fails: events ignore the place and the hour: quicksand on dry road, omens at noon, foraging at midnight.
  it("honors terrain, day and night over 10k rolls", () => {
    const ids = (c: Parameters<typeof rollSurfaceEvent>[2]): Set<string> => {
      const out = new Set<string>();
      const rng = createRng(`ids-${c.terrain}-${c.hour}-${c.weather}`);
      for (let i = 0; i < 10_000; i++) { const e = rollSurfaceEvent(data, rng, c); if (e) out.add(e.id); }
      return out;
    };
    const mudDay = ids(ctx({ terrain: "mud" }));
    const floorDay = ids(ctx());
    const floorNight = ids(ctx({ hour: 23 }));
    expect(mudDay.has("quicksand")).toBe(true);
    expect(floorDay.has("quicksand")).toBe(false);
    expect(floorDay.has("omen")).toBe(false);
    expect(floorNight.has("omen")).toBe(true);
    expect(floorNight.has("forage-bounty")).toBe(false);
    expect(floorNight.has("restless-dead")).toBe(true);
    expect(ids(ctx({ terrain: "tree" })).has("shady-rest")).toBe(true);
    expect(ids(ctx({ terrain: "shallow-water" })).has("quiet-spring")).toBe(true);
    expect(ids(ctx({ weather: "snow" })).has("extreme-cold")).toBe(true);
    expect(floorDay.has("extreme-cold")).toBe(false);
  });

  // If this fails: an event's share drifts from its documented table weight (floor/day/clear: weird locale 3 of 20 = 15%).
  it("rolls events at their table weights", () => {
    const rng = createRng("weights");
    let weird = 0;
    for (let i = 0; i < 10_000; i++) if (rollSurfaceEvent(data, rng, ctx())?.id === "weird-locale") weird++;
    expect(weird / 10_000).toBeGreaterThan(0.13);
    expect(weird / 10_000).toBeLessThan(0.17);
  });

  // If this fails: events hand out things the game cannot apply (unknown items, hints to places that do not exist, free fights beyond budget).
  it("only references real items, given landmarks, and budgeted encounters", () => {
    const seen: SurfaceEvent[] = [];
    for (const terrain of TERRAINS) for (const hour of [2, 13]) for (const weather of ["clear", "rain", "snow", "storm", "fog"]) {
      const rng = createRng(`valid-${terrain}-${hour}-${weather}`);
      for (let i = 0; i < 300; i++) { const e = rollSurfaceEvent(data, rng, ctx({ terrain, hour, weather, levels: PARTIES[i % PARTIES.length] as number[] })); if (e) seen.push(e); }
    }
    expect(new Set(seen.map((e) => e.id)).size).toBe(EVENT_IDS.length);
    for (const e of seen) {
      expect(e.title.length).toBeGreaterThan(0);
      expect(e.text.length).toBeGreaterThan(10);
      const fx = e.effect;
      if (!fx) continue;
      if (fx.item) expect(data.items.find(fx.item)).toBeDefined();
      if (fx.hint) expect(LANDMARKS).toContain(fx.hint);
      if (fx.gold !== undefined) { expect(Number.isInteger(fx.gold)).toBe(true); expect(fx.gold).toBeGreaterThanOrEqual(1); }
      if (fx.heal !== undefined) expect(fx.heal).toBeGreaterThan(0);
      if (fx.damage) expect(fx.damage.dice).toMatch(/^\d+d\d+$/);
      if (fx.encounter) {
        expect(fx.encounter.monsters.length).toBeGreaterThan(0);
        for (const n of fx.encounter.monsters) expect(data.monsters.find(n)).toBeDefined();
      }
    }
  });

  // If this fails: with no known landmarks an event still promises a place to go (hint to nothing).
  it("never hints when no landmark exists", () => {
    const rng = createRng("nolm");
    for (let i = 0; i < 3000; i++) {
      const e = rollSurfaceEvent(data, rng, ctx({ landmarkNames: [], terrain: i % 2 ? "mud" : "floor", hour: i % 24 }));
      expect(e?.effect?.hint).toBeUndefined();
    }
  });

  // If this fails: hazards ignore the DMG "Damage Severity by Level" table: a level-1 party takes 10d10 from a bramble, or a level-18 one 1d10.
  it("scales hazard damage with party level from the DMG table", () => {
    expect(severityDice(data, 1, "setback")).toBe("1d10");
    expect(severityDice(data, 8, "setback")).toBe("2d10");
    expect(severityDice(data, 12, "dangerous")).toBe("10d10");
    expect(severityDice(data, 20, "deadly")).toBe("24d10");
    const rng = createRng("quick");
    const low = rollSurfaceEvent(data, rng, ctx({ terrain: "mud", levels: [1, 1], recent: EVENT_IDS.filter((i) => i !== "quicksand") }));
    const high = rollSurfaceEvent(data, rng, ctx({ terrain: "mud", levels: [18, 18], recent: EVENT_IDS.filter((i) => i !== "quicksand") }));
    expect(low?.effect?.damage?.dice).toBe("1d10");
    expect(high?.effect?.damage?.dice).toBe("10d10");
    expect(low?.effect?.damage?.save).toEqual({ ability: "str", dc: 10 });
  });

  // If this fails: a bad party reaches the dice code and gets a silently wrong damage tier.
  it("rejects an empty party", () => {
    expect(() => rollSurfaceEvent(data, createRng(1), ctx({ levels: [] }))).toThrow(RangeError);
  });
});
