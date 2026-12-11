/**
 * Champion (PHB p.72-73) and Battle Master (PHB p.73-74).
 *
 * Champion: Improved and Superior Critical are core (featureRules.ts crit tag). Remarkable Athlete (PHB p.72): half the proficiency
 * bonus, rounded up, on Strength, Dexterity and Constitution checks the fighter is not proficient in, initiative included.
 * Additional Fighting Style (PHB p.73): a second style; the game records one style, so the second is the one that fits the
 * fighter's equipment best. Survivor (PHB p.73): 5 + Constitution modifier hit points at the start of each turn at half hit
 * points or fewer, not at 0.
 *
 * Battle Master: maneuvers, superiority dice and their size are core (classOptions.ts, classCombat.ts). Relentless (PHB p.74):
 * rolling initiative with no superiority dice left gives one back.
 */
import type { Character } from "../../character.js";
import { type Combatant, type CombatState, type Ctx, healCombatant, log } from "../../combat.js";
import type { GameData } from "../../data.js";
import { type FightingStyle, STYLE_TAG, fightingStyleOptions, hasFeature } from "../../featureRules.js";
import { SKILLS, abilityMod, proficiencyBonus } from "../../tables.js";
import type { SubclassHooks } from "../hooks.js";
import { fx, hasF, hasPool, left, mod } from "../kit.js";

/** The second Fighting Style of a Champion: the first that fits the equipment and is not the first style. */
export function secondStyle(data: GameData, ch: Character): FightingStyle | undefined {
  if (!hasFeature(ch, "Additional Fighting Style")) return undefined;
  const opts = fightingStyleOptions(data, ch.className).filter((o) => o !== ch.fightingStyle);
  const main = ch.equipment.mainHand ? data.items.find(ch.equipment.mainHand) : undefined;
  const off = ch.equipment.offHand ? data.items.find(ch.equipment.offHand) : undefined;
  const armor = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
  const props = (main?.weapon?.properties ?? []).map((p) => p.toLowerCase());
  const shield = Boolean(off && (off.armor?.category === "shield" || off.kind === "shield"));
  const pref: FightingStyle[] = [];
  if (main?.weapon && !main.weapon.melee) pref.push("Archery");
  if (off?.weapon) pref.push("Two-Weapon Fighting");
  if (main?.weapon?.melee && (props.some((p) => p.includes("two-handed")) || (props.some((p) => p.includes("versatile")) && !off))) pref.push("Great Weapon Fighting");
  if (main?.weapon?.melee && !off?.weapon && !props.some((p) => p.includes("two-handed"))) pref.push("Dueling");
  if (armor?.armor) pref.push("Defense");
  if (shield) pref.push("Protection");
  return pref.find((p) => opts.includes(p)) ?? opts[0];
}

export const champion: SubclassHooks = {
  // Additional Fighting Style: the second style's tag; its attack numbers come from characterAttackOptions (Archery, Dueling,
  // Great Weapon Fighting, Two-Weapon Fighting) and the Protection reaction from combat.ts.
  tags(data, ch) {
    const st = secondStyle(data, ch);
    return st ? [`style:${STYLE_TAG[st]}`] : [];
  },
  // Defense as the second style: +1 AC while wearing armor (PHB p.72).
  armorClass(data, ch, ac) {
    const armor = ch.equipment.armor ? data.items.find(ch.equipment.armor) : undefined;
    return secondStyle(data, ch) === "Defense" && armor?.armor ? ac + 1 : ac;
  },
  // Remarkable Athlete: Strength, Dexterity and Constitution skills the fighter is not proficient in.
  build(data, ch, c) {
    void data;
    if (!hasFeature(ch, "Remarkable Athlete")) return;
    const half = Math.ceil(proficiencyBonus(ch.level) / 2);
    for (const [skill, ab] of Object.entries(SKILLS)) {
      if (!["str", "dex", "con"].includes(ab) || ch.skillProficiencies.includes(skill) || ch.expertise.includes(skill)) continue;
      c.skills[skill] = (c.skills[skill] ?? abilityMod(ch.abilities[ab])) + half;
    }
  },
  // Remarkable Athlete: initiative is a Dexterity check without proficiency.
  initiative(ctx, s, h) {
    void ctx; void s;
    return hasF(h, "Remarkable Athlete") ? Math.ceil(h.proficiency / 2) : 0;
  },
  turnStart(ctx, s, h) {
    void ctx;
    if (!hasF(h, "Survivor") || h.dead || h.hp <= 0 || h.hp > h.maxHp / 2) return;
    log(s, `${h.name} rallies (Survivor).`, "heal");
    healCombatant(s, h, 5 + mod(h, "con"));
    fx(s, h, "Survivor", "heal", { target: h, outcome: "healed" });
  },
};

export const battleMaster: SubclassHooks = {
  initiative(ctx: Ctx, s: CombatState, h: Combatant) {
    void ctx;
    if (hasF(h, "Relentless") && hasPool(h, "Superiority Dice") && left(h, "Superiority Dice") === 0) {
      h.uses["feat:Superiority Dice"] = 1;
      log(s, `${h.name} regains a superiority die (Relentless).`, "info");
    }
    return 0;
  },
};
