/**
 * Path of the Totem Warrior (PHB p.50-51). The animal of Totem Spirit and of Totemic Attunement is chosen when the feature is
 * gained (common.ts barbarianChoice; Bear until one is recorded) and travels into the fight as the tags "bb-totem:" and
 * "bb-attune:".
 *
 * - Totem Spirit, while raging. Bear: resistance to all damage but psychic. Eagle (not in heavy armor): other creatures have
 *   disadvantage on opportunity attacks against the barbarian, and it can Dash as a bonus action. Wolf: its friends have advantage
 *   on melee attack rolls against a creature hostile to it within 5 ft of it.
 * - Totemic Attunement, while raging. Bear: a hostile creature within 5 ft has disadvantage on attack rolls against targets other
 *   than the barbarian or another character with this feature, unless it cannot see or hear the barbarian or cannot be
 *   frightened. Eagle: a flying speed equal to the walking speed; it falls at the end of its turn if still in the air (here: a
 *   player's barbarian flies during its own turns and lands at the end of each, suffering what its cell does to a creature
 *   entering it; companions keep to the ground, since their pathing would not weigh the fall). Wolf: when it hits a Large or
 *   smaller creature with a melee weapon attack on its turn, a bonus action knocks it prone (no save); on by default, a toggle
 *   turns it off.
 * - Spirit Seeker, Aspect of the Beast, Spirit Walker: rituals, carrying, tracking and senses outside a fight.
 */
import { type Combatant, addCondition, applyEnterEffects, canSee, effectiveSpeed, hasCondition, log } from "../../combat.js";
import type { FeatureRow } from "../../features.js";
import type { SubclassHooks } from "../hooks.js";
import { feet, fx, hasF, hostile, isTurnOf } from "../kit.js";
import { barbarianChoice, choiceOf, flip, isOn, pay, raging, toggleRow } from "./common.js";

const SMALL_ENOUGH = ["tiny", "small", "medium", "large"];
const spirit = (h: Combatant): string | undefined => (hasF(h, "Totem Spirit") ? choiceOf(h, "totem") : undefined);
const attune = (h: Combatant): string | undefined => (hasF(h, "Totemic Attunement") ? choiceOf(h, "attune") : undefined);
const heavy = (h: Combatant): boolean => h.effects.includes("heavy-armor");

/** Eagle Totemic Attunement: airborne on its own turn while raging (player characters). The flag keeps the old flying speed and
 * the cell it took off from. */
function takeWing(h: Combatant): void {
  if (h.kind !== "pc" || attune(h) !== "eagle" || !raging(h) || h.flying) return;
  h.flags.push(`bb-eagle:${h.flySpeed}:${h.pos.x},${h.pos.y}`);
  h.flySpeed = Math.max(h.flySpeed, h.speed);
  h.flying = true;
}
/** Back on the ground. Returns true when it moved while flying by the attunement (the landing cell then acts on it). */
function land(h: Combatant): boolean {
  const f = h.flags.find((x) => x.startsWith("bb-eagle:"));
  if (!f) return false;
  const [fly, from] = f.slice("bb-eagle:".length).split(":") as [string, string];
  h.flySpeed = Number(fly);
  h.flying = false;
  h.flags = h.flags.filter((x) => x !== f);
  return from !== `${h.pos.x},${h.pos.y}`;
}

export const totemWarrior: SubclassHooks = {
  tags(_data, ch) {
    const out = [`bb-totem:${barbarianChoice(ch, "Totem Spirit").toLowerCase()}`];
    out.push(`bb-attune:${barbarianChoice(ch, "Totemic Attunement").toLowerCase()}`);
    return out;
  },

  // Bear Totem Spirit: resistance to every damage type but psychic while raging.
  resists(_s, h, target, type) {
    return target.id === h.id && spirit(h) === "bear" && raging(h) && type !== "psychic";
  },

  attackMods(s, h, attacker, target, opt) {
    if (!raging(h)) return;
    const adv: string[] = [], dis: string[] = [];
    // Eagle Totem Spirit: opportunity attacks against the raging barbarian have disadvantage.
    if (target.id === h.id && spirit(h) === "eagle" && !heavy(h) && attacker.flags.includes("opportunity")) dis.push("eagle totem");
    // Wolf Totem Spirit: friends' melee attacks against a foe next to the barbarian have advantage.
    if (spirit(h) === "wolf" && attacker.id !== h.id && attacker.side === h.side && opt.melee && feet(attacker, target) <= opt.reach && hostile(h, target) && feet(h, target) <= 5) adv.push(`${h.name}'s wolf totem`);
    // Bear Totemic Attunement: a foe next to the barbarian hampers its attacks on anyone else.
    if (attune(h) === "bear" && hostile(attacker, h) && feet(attacker, h) <= 5 && target.id !== h.id && !(attune(target) === "bear" && target.sub?.cls.toLowerCase() === "barbarian")
      && (canSee(s, attacker, h) || !hasCondition(attacker, "deafened")) && !attacker.conditionImmune.some((c) => c.includes("frightened"))) dis.push(`${h.name}'s bear spirit`);
    return { adv, dis };
  },

  rows(_ctx, _s, h, why) {
    const rows: FeatureRow[] = [];
    if (spirit(h) === "eagle") rows.push({ id: "sub-eagle-dash", name: "Eagle Spirit: Dash", cost: "bonus", target: "none", detail: "Dash as a bonus action while raging", blocked: why([h.turn.bonus, "no bonus action left"], [raging(h), "only while raging"], [!heavy(h), "not in heavy armor"]) });
    if (attune(h) === "wolf") rows.push(toggleRow(h, "sub-wolf-prone", "Wolf Attunement: knock prone", "wolf", true, "while raging, a melee weapon hit on your turn spends your bonus action to knock a Large or smaller creature prone"));
    return rows;
  },

  use(_ctx, s, h, id) {
    if (id === "sub-wolf-prone") { flip(s, h, "wolf", true, "Wolf Attunement knockdown"); return; }
    if (id === "sub-eagle-dash") {
      pay(h, "bonus");
      h.turn.movement += effectiveSpeed(h);
      log(s, `${h.name} dashes on eagle's wings.`, "move");
      fx(s, h, "Eagle Spirit", "move");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  // Wolf Totemic Attunement: a bonus action knocks the creature just hit prone.
  whenHit(_ctx, s, h, attacker, target, _opt, info) {
    if (attacker.id !== h.id || attune(h) !== "wolf" || !raging(h) || !info.meleeWeapon || !isTurnOf(s, h) || !h.turn.bonus || !isOn(h, "wolf", true)) return;
    if (target.dead || target.hp <= 0 || hasCondition(target, "prone") || !SMALL_ENOUGH.includes(target.size)) return;
    h.turn.bonus = false;
    if (addCondition(target, { name: "prone" })) log(s, `${h.name} bowls ${target.name} over (wolf spirit).`, "condition");
  },

  rageStart(_ctx, _s, h) { takeWing(h); },
  turnStart(_ctx, _s, h) { takeWing(h); },
  // Eagle Totemic Attunement: whoever ends the turn in the air falls (PHB p.51); the cell's effects apply on landing.
  turnEnd(ctx, s, h) {
    const flew = h.flags.includes("bb-eagle-down") || h.flags.some((x) => x.startsWith("bb-eagle:"));
    if (!flew) return;
    const moved = h.flags.includes("bb-eagle-down") || land(h);
    h.flags = h.flags.filter((x) => x !== "bb-eagle-down");
    log(s, `${h.name} comes back to the ground.`, "move");
    if (moved && !h.dead) applyEnterEffects(ctx, s, h);
  },
  rageEnd(_s, h) { if (land(h)) h.flags.push("bb-eagle-down"); },
};
