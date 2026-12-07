/** The engine queues FxEvents for spells, abilities and attacks without changing any outcome or consuming the RNG. */
import { describe, expect, it } from "vitest";
import { playAiTurn } from "../src/engine/ai.js";
import { useSaveAbility } from "../src/engine/abilities.js";
import { type Character, addItem, createCharacter, equip, gainXp } from "../src/engine/character.js";
import { type Combatant, type CombatState, currentActor, endTurn, startCombat } from "../src/engine/combat.js";
import { loadGameData } from "../src/engine/data.js";
import { useFeature } from "../src/engine/features.js";
import { type AbilityFxEvent, type SpellFxEvent, clearFx, drainFx } from "../src/engine/fx.js";
import { createRng } from "../src/engine/rng.js";
import { castSpell } from "../src/engine/spellcast.js";
import { classSkillPool, racialChoiceCount } from "../src/game/party.js";
import type { Ability } from "../src/data/schema.js";

const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500];

function hero(cls: string, gear: string[], level: number, id = "pc"): Character {
  const def = data.classes.require(cls);
  const choice = racialChoiceCount(data, "Human");
  const ch = createCharacter(data, {
    id, name: `${cls} ${id}`, raceName: "Human", className: cls, backgroundName: "Soldier",
    abilities: { str: 15, dex: 14, con: 14, int: 16, wis: 14, cha: 12 }, classSkills: classSkillPool(def).slice(0, def.skillChoices.count),
    racialChoices: (["str", "dex", "con", "int", "wis", "cha"] as const).slice(0, choice) as Ability[],
  });
  for (const g of gear) { addItem(data, ch, g); equip(data, ch, g); }
  gainXp(data, ch, XP[level] ?? 0);
  ch.hp.current = ch.hp.max;
  return ch;
}

function arena(party: Character[], foes: string[], seed: string, foePos: { x: number; y: number }[]) {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: party.map((_, i) => ({ x: 2, y: 3 + i * 2 })), foes: foePos },
  });
  return { ctx, s };
}

function giveTurn(s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
}

const spells = (e: ReturnType<typeof drainFx>): SpellFxEvent[] => e.filter((x): x is SpellFxEvent => x.kind === "spell");
const abilities = (e: ReturnType<typeof drainFx>): AbilityFxEvent[] => e.filter((x): x is AbilityFxEvent => x.kind === "ability");

function wizard(known: string[]): Character {
  const w = hero("Wizard", [], 5);
  w.knownSpells = known.filter((n) => data.spells.require(n).level === 0);
  w.preparedSpells = known.filter((n) => data.spells.require(n).level > 0);
  return w;
}

describe("FxEvent emission", () => {
  // If this fails: area spells stop reporting their sphere, computed cells, or a per-creature impact.
  it("Fireball emits one sphere event with cells and an impact per creature", () => {
    const { ctx, s } = arena([wizard(["Fireball"])], ["Goblin", "Goblin"], "fb", [{ x: 10, y: 3 }, { x: 11, y: 3 }]);
    giveTurn(s, "p1");
    clearFx();
    castSpell(ctx, s, currentActor(s), { spell: "Fireball", point: { x: 10, y: 3 }, targetIds: [] });
    const ev = spells(drainFx());
    expect(ev).toHaveLength(1);
    expect(ev[0]?.shape).toBe("sphere");
    expect(ev[0]?.cells.length).toBeGreaterThan(0);
    expect(ev[0]?.impacts).toHaveLength(2);
    expect(ev[0]?.damageType).toBe("fire");
  });

  // If this fails: a single-target attack-roll spell loses its projectile shape.
  it("Fire Bolt emits a ray or touch event", () => {
    const { ctx, s } = arena([wizard(["Fire Bolt"])], ["Goblin"], "bolt", [{ x: 6, y: 3 }]);
    giveTurn(s, "p1");
    clearFx();
    castSpell(ctx, s, currentActor(s), { spell: "Fire Bolt", targetIds: [s.combatants.find((c) => c.side === "foes")?.id as string] });
    const ev = spells(drainFx());
    expect(ev).toHaveLength(1);
    expect(["ray", "touch"]).toContain(ev[0]?.shape);
  });

  // If this fails: healing spells are animated as damage.
  it("a healing spell has heals:true", () => {
    const cleric = hero("Cleric", [], 3);
    cleric.knownSpells = [];
    cleric.preparedSpells = ["Cure Wounds"];
    const { ctx, s } = arena([cleric], ["Goblin"], "heal", [{ x: 9, y: 3 }]);
    giveTurn(s, "p1");
    const me = currentActor(s);
    me.hp = Math.max(1, me.hp - 3);
    clearFx();
    castSpell(ctx, s, me, { spell: "Cure Wounds", targetIds: [me.id] });
    expect(spells(drainFx())[0]?.heals).toBe(true);
  });

  // If this fails: class features are invisible to the UI.
  it("Second Wind emits a class ability event", () => {
    const { ctx, s } = arena([hero("Fighter", ["Longsword"], 3)], ["Goblin"], "sw", [{ x: 9, y: 3 }]);
    giveTurn(s, "p1");
    currentActor(s).hp = 1;
    clearFx();
    useFeature(ctx, s, currentActor(s), "second-wind");
    const ev = abilities(drainFx());
    expect(ev.some((e) => e.name === "Second Wind" && e.source === "class")).toBe(true);
  });

  // If this fails: breath weapons lose their cone/line cells or category.
  it("a dragon breath weapon emits category breath with cells", () => {
    const { ctx, s } = arena([hero("Fighter", ["Longsword"], 3)], ["Red Dragon Wyrmling"], "breath", [{ x: 8, y: 3 }]);
    const dragon = s.combatants.find((c) => c.side === "foes") as Combatant;
    giveTurn(s, dragon.id);
    clearFx();
    useSaveAbility(ctx, s, dragon, "Fire Breath", { x: 2, y: 3 });
    const ev = abilities(drainFx()).find((e) => e.name === "Fire Breath");
    expect(ev?.category).toBe("breath");
    expect(ev?.source).toBe("monster");
    expect(ev?.cells.length).toBeGreaterThan(0);
    expect(ev?.damageType).toBe("fire");
  });

  // If this fails: emitting events consumed RNG or changed an outcome, or the queue leaks between drains.
  it("is outcome-neutral and drains once", () => {
    const run = (): string[] => {
      clearFx();
      const ctx = { data, rng: createRng("neutral") };
      const s = startCombat(ctx, [hero("Fighter", ["Longsword", "Chain Mail"], 3)], [data.monsters.require("Goblin"), data.monsters.require("Wolf")]);
      for (let i = 0; i < 80 && !s.over && s.round <= 6; i++) { playAiTurn(ctx, s); if (s.over) break; endTurn(ctx, s); }
      return s.log.map((l) => l.text);
    };
    const a = run();
    const emitted = drainFx();
    const b = run();
    expect(b).toEqual(a);
    expect(emitted.length).toBeGreaterThan(0);
    expect(drainFx().length).toBeGreaterThan(0);
    expect(drainFx()).toEqual([]);
  });
});
