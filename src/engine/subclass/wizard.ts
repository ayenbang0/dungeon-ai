/**
 * Wizard subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts).
 * The traditions live in subclass/wizard/. Order of Scribes is not listed: its features (Awakened Spellbook's damage swap, Manifest
 * Mind, Master Scrivener, One with the Word) need choices or entities the engine does not model. Bladesinging is Tasha's entry (the
 * game keeps the first of duplicate subclasses).
 */
import type { SubclassModule } from "./hooks.js";
import { abjuration } from "./wizard/abjuration.js";
import { bladesinging } from "./wizard/bladesinging.js";
import { conjuration } from "./wizard/conjuration.js";
import { divination } from "./wizard/divination.js";
import { enchantment } from "./wizard/enchantment.js";
import { evocation } from "./wizard/evocation.js";
import { illusion } from "./wizard/illusion.js";
import { necromancy } from "./wizard/necromancy.js";
import { transmutation } from "./wizard/transmutation.js";
import { warMagic } from "./wizard/warMagic.js";

export const wizard: SubclassModule = {
  "School of Abjuration": abjuration,
  "School of Conjuration": conjuration,
  "School of Divination": divination,
  "School of Enchantment": enchantment,
  "School of Evocation": evocation,
  "School of Illusion": illusion,
  "School of Necromancy": necromancy,
  "School of Transmutation": transmutation,
  "War Magic": warMagic,
  "Bladesinging": bladesinging,
};
