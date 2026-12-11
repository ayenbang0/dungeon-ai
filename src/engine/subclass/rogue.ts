/**
 * Rogue subclass features in a fight. Each entry maps a subclass name (as in data/subclasses) to its hooks (hooks.ts); the hooks
 * live in rogue/*.ts, one file per archetype. Where a subclass appears in two books the game keeps the first loaded entry: the
 * Mastermind and the Swashbuckler are the SCAG ones (p.135-136), which match their XGtE reprints in a fight.
 */
import type { SubclassModule } from "./hooks.js";
import { arcaneTrickster } from "./rogue/arcaneTrickster.js";
import { assassin } from "./rogue/assassin.js";
import { inquisitive } from "./rogue/inquisitive.js";
import { mastermind } from "./rogue/mastermind.js";
import { phantom } from "./rogue/phantom.js";
import { scout } from "./rogue/scout.js";
import { soulknife } from "./rogue/soulknife.js";
import { swashbuckler } from "./rogue/swashbuckler.js";
import { thief } from "./rogue/thief.js";

export const rogue: SubclassModule = {
  "Arcane Trickster": arcaneTrickster,
  Assassin: assassin,
  Thief: thief,
  Inquisitive: inquisitive,
  Mastermind: mastermind,
  Scout: scout,
  Swashbuckler: swashbuckler,
  Phantom: phantom,
  Soulknife: soulknife,
};
