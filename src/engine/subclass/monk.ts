/**
 * Monk monastic traditions in combat. Each tradition lives in subclass/monk/<tradition>.ts; helpers shared by them in monk/common.ts.
 */
import type { SubclassModule } from "./hooks.js";
import { astral } from "./monk/astral.js";
import { drunken } from "./monk/drunken.js";
import { elements } from "./monk/elements.js";
import { kensei } from "./monk/kensei.js";
import { longDeath } from "./monk/longDeath.js";
import { mercy } from "./monk/mercy.js";
import { openHand } from "./monk/openHand.js";
import { shadow } from "./monk/shadow.js";
import { sun } from "./monk/sun.js";

export const monk: SubclassModule = {
  "Way of Shadow": shadow,
  "Way of the Four Elements": elements,
  "Way of the Open Hand": openHand,
  "Way of the Drunken Master": drunken,
  "Way of the Kensei": kensei,
  "Way of the Sun Soul": sun,
  "Way of Mercy": mercy,
  "Way of the Astral Self": astral,
  "Way of the Long Death": longDeath,
};
