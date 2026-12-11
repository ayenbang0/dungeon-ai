/**
 * Inquisitive (XGtE p.45-46). In a fight:
 * - Insightful Fighting (3rd): a bonus action pits the rogue's Wisdom (Insight) against the Charisma (Deception) of a creature it
 *   can see that is not incapacitated; on a win the rogue may Sneak Attack that creature without advantage (never with
 *   disadvantage) for 1 minute, or until it wins this contest against another target.
 * - Eye for Weakness (17th): Sneak Attack against that creature deals an extra 3d6.
 * The mark is "insight:<id>:<round>" on the rogue; it fades as the rogue's turn comes round ten rounds later.
 */
import { type Combatant, type CombatState, alive, canSee, enemiesOf, isIncapacitated, log } from "../../combat.js";
import { contest } from "../../classFeatureCombat.js";
import type { SubclassHooks } from "../hooks.js";
import { dropTags, fx, hasF, tag, weaponTargets } from "../kit.js";

const MARK = "insight:";
const markedId = (h: Combatant): string | undefined => tag(h, MARK)?.split(":")[0];

const insightTargets = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && canSee(s, h, e) && !isIncapacitated(e));

export const inquisitive: SubclassHooks = {
  turnStart(_ctx, s, h) {
    const t = tag(h, MARK);
    if (t && s.round >= Number(t.split(":")[1])) { dropTags(h, (e) => e.startsWith(MARK)); log(s, `${h.name}'s Insightful Fighting fades.`, "info"); }
  },
  sneakAttack(_s, h, target) {
    if (!hasF(h, "Insightful Fighting") || markedId(h) !== target.id) return undefined;
    // Eye for Weakness (XGtE p.46): 3d6 more Sneak Attack damage against the creature read by Insightful Fighting.
    return { allow: true, dice: hasF(h, "Eye for Weakness") ? 3 : 0 };
  },
  rows(_ctx, s, h, why) {
    if (!hasF(h, "Insightful Fighting")) return [];
    const on = markedId(h);
    const who = on ? s.combatants.find((c) => c.id === on)?.name : undefined;
    return [{
      id: "sub-insightful-fighting", name: "Insightful Fighting", cost: "bonus", target: "foe",
      detail: `Insight vs Deception: Sneak Attack it without advantage for 1 minute${hasF(h, "Eye for Weakness") ? ", +3d6" : ""}${who ? ` (now: ${who})` : ""}`,
      blocked: why([h.turn.bonus, "no bonus action left"], [insightTargets(s, h).length > 0, "no creature you can see"]),
    }];
  },
  targets(s, h, id) { return id === "sub-insightful-fighting" ? insightTargets(s, h) : []; },
  use(ctx, s, h, id, target) {
    if (id !== "sub-insightful-fighting") throw new Error(`unknown feature ${id}`);
    const t = target as Combatant;
    h.turn.bonus = false;
    const won = contest(ctx, s, h, ["insight"], t, ["deception"], 0);
    fx(s, h, "Insightful Fighting", "other", { target: t, outcome: won ? "hit" : "miss" });
    if (!won) { log(s, `${h.name} cannot read ${t.name}'s next move.`, "info"); return; }
    // A win against a new target ends the old one; the minute runs until the rogue's turn ten rounds from now.
    dropTags(h, (e) => e.startsWith(MARK));
    h.effects.push(`${MARK}${t.id}:${s.round + 10}`);
    log(s, `${h.name} reads ${t.name}'s tactics (Insightful Fighting).`, "info");
  },
  aiBefore(_ctx, s, h, usable, tryUse) {
    if (!usable("sub-insightful-fighting")) return false;
    const on = markedId(h);
    const marked = on ? s.combatants.find((c) => c.id === on) : undefined;
    if (marked && alive(marked) && marked.hp > 0) return false;
    // Read the foe the rogue is about to strike: one in reach now, else the nearest one it can see.
    const reach = new Set(weaponTargets(s, h).map((t) => t.id));
    const t = insightTargets(s, h).sort((a, b) => Number(reach.has(b.id)) - Number(reach.has(a.id)) || Math.abs(a.pos.x - h.pos.x) + Math.abs(a.pos.y - h.pos.y) - (Math.abs(b.pos.x - h.pos.x) + Math.abs(b.pos.y - h.pos.y)))[0];
    if (t) tryUse("sub-insightful-fighting", { targetId: t.id });
    return false;
  },
};
