/**
 * Bladesinging (TCoE p.76-77; the game keeps Tasha's entry over SCAG's).
 * - Training in War and Song (2nd): proficiency with one one-handed melee weapon of the wizard's choice. The character does not
 *   record the choice; the one-handed melee weapon the wizard wields (main hand first) is taken as the chosen one. (Light armor
 *   proficiency changes nothing in a fight here: the engine does not penalize armor without proficiency; Performance is a skill.)
 * - Bladesong (2nd): a bonus action, proficiency bonus times per long rest, for 1 minute, while wearing no medium or heavy armor and
 *   no shield: + Intelligence modifier (minimum +1) to AC, +10 feet of walking speed, advantage on Acrobatics checks (no fight use)
 *   and + Intelligence modifier (minimum +1) to Constitution saves to keep concentration. It ends early when the wizard is
 *   incapacitated, dons medium or heavy armor or a shield (impossible mid-fight here), or uses two hands to make an attack with a
 *   weapon; the wizard can also dismiss it.
 * - Song of Defense (10th): while the Bladesong lasts, a reaction when the wizard takes damage: expend a spell slot to reduce the
 *   damage by five times the slot's level. Spent on 10 or more damage, or any damage that would drop the wizard, with the lowest
 *   slot that absorbs it all (else the highest slot left).
 * - Song of Victory (14th): while the Bladesong lasts, + Intelligence modifier (minimum +1) to the damage of melee weapon attacks.
 * Extra Attack (6th) is handled by the engine's attack count (combat.ts attacksPerAction).
 */
import type { Character } from "../../character.js";
import { proficiency } from "../../character.js";
import { type AttackOption, type Combatant, type CombatState, conscious, enemiesOf, isIncapacitated, log } from "../../combat.js";
import type { GameData } from "../../data.js";
import type { FeatureRow } from "../../features.js";
import type { Pool } from "../../featureRules.js";
import type { SubclassHooks } from "../hooks.js";
import { dealDamage, feet, fx, hasF, hasPool, left, mod, reacts, spend, tag } from "../kit.js";
import { subHas } from "./shared.js";

const SONG = "Bladesong";
const ON = "bladesong";
const UNTIL = "bladesong-until:";
const AC = ":bladesong";
const TWO_HANDED = "two-handed:";
const ARMOR_OK = "bladesong-armor-ok";

const bonus = (h: Combatant): number => Math.max(1, mod(h, "int"));
export const singing = (h: Combatant): boolean => h.effects.includes(ON);

/** The class's own weapon proficiencies cover the item (combat.ts weaponProficient, which is not exported). */
function classProficient(data: GameData, ch: Character, itemName: string): boolean {
  const cls = data.classes.find(ch.className);
  const item = data.items.find(itemName);
  if (!cls || !item) return true;
  const profs = cls.weaponProficiencies.map((p) => p.toLowerCase());
  const cat = item.weapon?.category;
  if (cat && profs.some((p) => p.includes(cat))) return true;
  return profs.some((p) => p.includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(p.replace(/s$/, "")));
}

function endSong(s: CombatState, h: Combatant, why: string): void {
  if (!singing(h)) return;
  for (const e of h.effects) if (e.startsWith("ac+") && e.endsWith(AC)) h.ac -= Number(/^ac\+(\d+):/.exec(e)?.[1] ?? 0);
  h.effects = h.effects.filter((e) => e !== ON && !e.startsWith(UNTIL) && !(e.startsWith("ac+") && e.endsWith(AC)));
  h.speed = Math.max(0, h.speed - 10);
  h.turn.movement = Math.max(0, h.turn.movement - 10);
  log(s, `${h.name}'s Bladesong ends${why ? ` (${why})` : ""}.`, "condition");
}

/** Ends the Bladesong of an incapacitated wizard (checked before anything relies on its AC or saves). */
function checkSong(s: CombatState, h: Combatant): void { if (singing(h) && isIncapacitated(h)) endSong(s, h, "incapacitated"); }

export const bladesinging: SubclassHooks = {
  pools(data, ch): Record<string, Pool> { return subHas(data, ch, SONG) ? { [SONG]: { max: proficiency(ch), per: "long" } } : {}; },

  attackOptions(data, ch, out: AttackOption[]) {
    // Training in War and Song (TCoE p.76): proficiency with the one-handed melee weapon the wizard wields.
    if (!subHas(data, ch, "Training in War and Song")) return;
    for (const slot of ["mainHand", "offHand"] as const) {
      const name = ch.equipment[slot];
      const w = name ? data.items.find(name)?.weapon : undefined;
      if (!name || !w || !w.melee || w.properties.some((p) => /two-handed/i.test(p))) continue;
      if (classProficient(data, ch, name)) return;
      const pb = proficiency(ch);
      for (const o of out) if (o.weapon && (o.name === name || o.name === `${name} (off hand)`)) o.toHit += pb;
      return;
    }
  },

  build(data, ch, c) {
    if (!subHas(data, ch, SONG)) return;
    // No medium or heavy armor and no shield (TCoE p.76).
    // Armor whose kind the data does not give (e.g. "+1 Armor") counts as possibly medium or heavy.
    const armor = ch.equipment.armor ? data.items.find(ch.equipment.armor)?.armor : undefined;
    if ((!ch.equipment.armor || armor?.category === "light") && !c.effects.includes("shield")) c.effects.push(ARMOR_OK);
    // Weapons the wizard attacks with in two hands (two-handed, or versatile with the other hand free).
    for (const o of c.attacks) {
      const item = o.weapon ? data.items.find(o.name) : undefined;
      const w = item?.weapon;
      if (!w) continue;
      const twoHanded = w.properties.some((p) => /two-handed/i.test(p)) || (w.versatile !== undefined && ch.equipment.mainHand === item.name && !ch.equipment.offHand);
      if (twoHanded) c.effects.push(`${TWO_HANDED}${o.name}`);
    }
  },

  rows(_ctx, _s, h, why): FeatureRow[] {
    if (!hasPool(h, SONG)) return [];
    if (singing(h)) return [{ id: "sub-bladesong-end", name: "End Bladesong", cost: "free", target: "none", detail: "dismiss the Bladesong", blocked: why() }];
    return [{ id: "sub-bladesong", name: SONG, cost: "bonus", target: "none", detail: `+${bonus(h)} AC, +10 ft speed, +${bonus(h)} to concentration saves for 1 minute (${left(h, SONG)} left)`,
      blocked: why([h.turn.bonus, "no bonus action left"], [left(h, SONG) > 0, "none left; they return on a long rest"], [h.effects.includes(ARMOR_OK), "not in medium or heavy armor or with a shield"]) }];
  },

  use(_ctx, s, h, id) {
    if (id === "sub-bladesong-end") { endSong(s, h, "dismissed"); return; }
    if (id !== "sub-bladesong") throw new Error(`unknown feature ${id}`);
    if (!h.turn.bonus) throw new Error("no bonus action left");
    if (singing(h)) throw new Error("the Bladesong is already active");
    if (!h.effects.includes(ARMOR_OK)) throw new Error("the Bladesong needs no medium or heavy armor and no shield");
    spend(h, SONG);
    h.turn.bonus = false;
    const n = bonus(h);
    h.effects.push(ON, `${UNTIL}${s.round + 9}`, `ac+${n}${AC}`);
    h.ac += n;
    h.speed += 10;
    h.turn.movement += 10;
    log(s, `${h.name} begins the Bladesong (+${n} AC, +10 ft speed).`, "condition");
    fx(s, h, SONG, "buff", { target: h, outcome: "buffed" });
  },

  // One minute: it ends as the wizard's turn begins in the 11th round after it started.
  turnStart(_ctx, s, h) {
    const until = Number(tag(h, UNTIL) ?? Infinity);
    if (singing(h) && s.round > until) endSong(s, h, "a minute has passed");
  },
  anyTurnStart(_ctx, s, h) { checkSong(s, h); },
  anyTurnEnd(_ctx, s, h) { checkSong(s, h); },
  afterDamage(_ctx, s, h, target) { if (target.id === h.id) checkSong(s, h); },

  beforeRoll(_ctx, s, h, attacker, target, opt) {
    if (target.id === h.id) checkSong(s, h);
    // Using two hands to make an attack with a weapon ends it.
    if (attacker.id === h.id && singing(h) && opt.weapon && h.effects.includes(`${TWO_HANDED}${opt.name}`)) endSong(s, h, "two hands on the weapon");
  },
  // Called before the AC is read for weapon and spell attacks alike.
  toHit(_ctx, s, h, _attacker, target) { if (target.id === h.id) checkSong(s, h); return 0; },

  // + Intelligence modifier to Constitution saves to keep concentration.
  saveMod(_ctx, s, h, c, ability, info) {
    if (c.id !== h.id) return 0;
    checkSong(s, h);
    return singing(h) && ability === "con" && info.against.includes("concentration") ? bonus(h) : 0;
  },

  damageTaken(_ctx, s, h, target, amount) {
    // Song of Defense (TCoE p.77): a reaction and a spell slot cut the damage by five times the slot's level.
    if (target.id !== h.id || !singing(h) || !hasF(h, "Song of Defense") || !reacts(h) || amount <= 0) return amount;
    if (amount < 10 && amount < h.hp + h.temp) return amount;
    const levels = h.slots.map((n, i) => (n > 0 ? i + 1 : 0)).filter((l) => l > 0);
    if (levels.length === 0) return amount;
    const level = levels.find((l) => 5 * l >= amount) ?? (levels[levels.length - 1] as number);
    h.slots[level - 1] = (h.slots[level - 1] as number) - 1;
    h.turn.reaction = false;
    const cut = Math.min(amount, 5 * level);
    log(s, `${h.name} spends a level ${level} slot on the Song of Defense (-${cut} damage).`, "info");
    fx(s, h, "Song of Defense", "defend", { target: h, outcome: "buffed" });
    return amount - cut;
  },

  onHit(ctx, s, h, attacker, target, opt, info) {
    // Song of Victory (TCoE p.77): + Intelligence modifier to melee weapon attack damage.
    if (attacker.id !== h.id || !singing(h) || !hasF(h, "Song of Victory") || !info.meleeWeapon || info.spell) return 0;
    return dealDamage(ctx, s, h, target, String(bonus(h)), opt.damage[0]?.type ?? "slashing", "Song of Victory", { halve: info.halve, magical: opt.magical });
  },

  // A companion starts the Bladesong when a foe is close enough to matter this turn, unless its weapon takes two hands.
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-bladesong")) return false;
    const main = h.attacks.find((o) => o.weapon && o.melee && o.name !== "Unarmed Strike");
    if (main && h.effects.includes(`${TWO_HANDED}${main.name}`)) return false;
    if (enemiesOf(s, h).some((e) => conscious(e) && feet(h, e) <= h.turn.movement + 40)) tryUse("sub-bladesong");
    return false;
  },
};

