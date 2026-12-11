/**
 * Sacred Oaths in a fight. Each oath's hooks live in ./paladin/ by book; this file names them after the subclasses in the game data.
 * Every oath's build hook remembers the game data, which hooks without a ctx (attack modifiers, resistances, saves) need to tell
 * creature types and spells apart.
 */
import type { SubclassHooks, SubclassModule } from "./hooks.js";
import { remember } from "./paladin/common.js";
import { ancients, devotion, vengeance } from "./paladin/phb.js";
import { crown, oathbreaker } from "./paladin/other.js";
import { glory, watchers } from "./paladin/tce.js";
import { conquest, redemption } from "./paladin/xgte.js";

const oath = (h: SubclassHooks): SubclassHooks => ({ ...h, build: (data, ch, c) => { remember(data); h.build?.(data, ch, c); } });

export const paladin: SubclassModule = {
  "Oath of Devotion": oath(devotion),
  "Oath of the Ancients": oath(ancients),
  "Oath of Vengeance": oath(vengeance),
  "Oath of Conquest": oath(conquest),
  "Oath of Redemption": oath(redemption),
  "Oath of Glory": oath(glory),
  "Oath of the Watchers": oath(watchers),
  "Oath of the Crown": oath(crown),
  "Oathbreaker": oath(oathbreaker),
};
