/**
 * Fighter subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 * The subclasses live in ./fighter/.
 */
import type { SubclassModule } from "./hooks.js";
import { arcaneArcher } from "./fighter/archer.js";
import { cavalier } from "./fighter/cavalier.js";
import { battleMaster, champion } from "./fighter/champion.js";
import { eldritchKnight } from "./fighter/eldritch.js";
import { purpleDragonKnight } from "./fighter/pdk.js";
import { psiWarrior } from "./fighter/psi.js";
import { runeKnight } from "./fighter/rune.js";
import { samurai } from "./fighter/samurai.js";

export const fighter: SubclassModule = {
  "Champion": champion,
  "Battle Master": battleMaster,
  "Eldritch Knight": eldritchKnight,
  "Arcane Archer": arcaneArcher,
  "Cavalier": cavalier,
  "Samurai": samurai,
  "Psi Warrior": psiWarrior,
  "Rune Knight": runeKnight,
  "Purple Dragon Knight": purpleDragonKnight,
};
