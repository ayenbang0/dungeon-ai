/**
 * Sorcerer subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 * The hooks live in subclass/sorcerer/, one file per origin; Storm Sorcery is the XGtE entry (the game keeps the first).
 */
import type { SubclassModule } from "./hooks.js";
import { aberrant } from "./sorcerer/aberrant.js";
import { clockwork } from "./sorcerer/clockwork.js";
import { divine } from "./sorcerer/divine.js";
import { draconic } from "./sorcerer/draconic.js";
import { shadow } from "./sorcerer/shadow.js";
import { storm } from "./sorcerer/storm.js";
import { wild } from "./sorcerer/wild.js";

export { DRAGON_ANCESTORS, chooseDragonAncestor, dragonAncestorType } from "./sorcerer/draconic.js";
export { SURGE_TABLE, wildSurge } from "./sorcerer/wild.js";

export const sorcerer: SubclassModule = {
  "Draconic Bloodline": draconic,
  "Wild Magic": wild,
  "Divine Soul": divine,
  "Shadow Magic": shadow,
  "Storm Sorcery": storm,
  "Aberrant Mind": aberrant,
  "Clockwork Soul": clockwork,
};
