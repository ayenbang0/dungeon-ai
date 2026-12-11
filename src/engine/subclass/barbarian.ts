/**
 * Barbarian subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts); the
 * paths live in subclass/barbarian/*.ts. "When you rage" and "until the rage ends" features use the rageStart and rageEnd hooks
 * (features.ts "rage", combat.ts endRage).
 */
import type { SubclassModule } from "./hooks.js";
import { ancestralGuardian } from "./barbarian/ancestral.js";
import { battlerager } from "./barbarian/battlerager.js";
import { pathOfTheBeast } from "./barbarian/beast.js";
import { berserker } from "./barbarian/berserker.js";
import { stormHerald } from "./barbarian/storm.js";
import { totemWarrior } from "./barbarian/totem.js";
import { wildMagic } from "./barbarian/wildmagic.js";
import { zealot } from "./barbarian/zealot.js";

export { CHOICES as BARBARIAN_CHOICES, barbarianChoice, chooseBarbarianOption } from "./barbarian/common.js";

export const barbarian: SubclassModule = {
  "Path of the Berserker": berserker,
  "Path of the Totem Warrior": totemWarrior,
  "Path of the Ancestral Guardian": ancestralGuardian,
  "Path of the Storm Herald": stormHerald,
  "Path of the Zealot": zealot,
  "Path of the Beast": pathOfTheBeast,
  "Path of Wild Magic": wildMagic,
  "Path of the Battlerager": battlerager,
};
