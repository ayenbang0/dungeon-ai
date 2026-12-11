/** Shared fixtures for the subclass feature tests (tests/subclass-*.test.ts). */
import { type CombatState, characterCombatant, currentActor, startCombat } from "../src/engine/combat.js";
import { type Character, addItem, createCharacter, equip, gainXp } from "../src/engine/character.js";
import { loadGameData } from "../src/engine/data.js";
import { createRng } from "../src/engine/rng.js";
import { chooseSubclass, classSkillPool, racialChoiceCount } from "../src/game/party.js";
import type { Ability } from "../src/data/schema.js";

export const data = loadGameData("data");
const XP = [0, 0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000, 120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000];

export type Ctx = { data: typeof data; rng: ReturnType<typeof createRng> };

/** A character of `cls` at `level` with `subclass` chosen (when given) and `gear` equipped. */
export function hero(cls: string, subclass: string | undefined, level: number, gear: string[] = [], abilities = { str: 16, dex: 14, con: 14, int: 14, wis: 14, cha: 14 }, race = "Human"): Character {
  const def = data.classes.require(cls);
  const classSkills = classSkillPool(def).slice(0, def.skillChoices.count);
  const choice = racialChoiceCount(data, race);
  const ch = createCharacter(data, { id: "pc", name: "Hero", raceName: race, className: cls, backgroundName: "Soldier", abilities, classSkills, racialChoices: (["str", "dex", "con", "int", "wis", "cha"] as const).slice(0, choice) as Ability[] });
  for (const g of gear) { addItem(data, ch, g); equip(data, ch, g); }
  gainXp(data, ch, XP[level] ?? 0);
  if (subclass) chooseSubclass(data, ch, subclass);
  ch.hp.current = ch.hp.max;
  return ch;
}

/** A fight between `party` and the named monsters, foes placed next to the party. */
export function arena(party: Character[], foes: string[], seed = "sub"): { ctx: Ctx; s: CombatState } {
  const ctx = { data, rng: createRng(seed) };
  const s = startCombat(ctx, party, foes.map((f) => data.monsters.require(f)), {
    placement: { party: party.map((_, i) => ({ x: 4, y: 3 + i * 2 })), foes: foes.map((_, i) => ({ x: 5, y: 3 + i * 2 })) },
  });
  return { ctx, s };
}

/** Makes combatant `id` the one whose turn it is, with a fresh turn. */
export function giveTurn(s: CombatState, id: string): void {
  s.turnIndex = s.order.indexOf(id);
  const c = currentActor(s);
  c.turn = { action: true, bonus: true, reaction: true, movement: c.speed, dodging: false, disengaged: false };
}

export { characterCombatant };
