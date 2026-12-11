/**
 * Cleric domains in a fight. The domain hooks live in ./cleric/: phb.ts (Knowledge, Life, Light, Nature, Tempest, Trickery, War)
 * and more.ts (Forge, Grave, Order, Peace, Twilight, Arcana, Death); common.ts holds Divine Strike, Potent Spellcasting and the rest
 * they share.
 *
 * ESM cycle safety: the domain tables are read through getters, only when the subclass registry is first built (subclass/index.ts),
 * so this module loads whichever of the files an import cycle reaches first.
 */
import type { SubclassModule } from "./hooks.js";
import { moreDomains } from "./cleric/more.js";
import { phbDomains } from "./cleric/phb.js";

export const cleric: SubclassModule = {};
function domains(table: () => SubclassModule, names: readonly string[]): void {
  for (const name of names) Object.defineProperty(cleric, name, { enumerable: true, get: () => table()[name] });
}
domains(() => phbDomains, ["Knowledge Domain", "Life Domain", "Light Domain", "Nature Domain", "Tempest Domain", "Trickery Domain", "War Domain"]);
domains(() => moreDomains, ["Forge Domain", "Grave Domain", "Order Domain", "Peace Domain", "Twilight Domain", "Arcana Domain", "Death Domain"]);
