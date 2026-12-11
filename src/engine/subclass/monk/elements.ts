/**
 * Way of the Four Elements (PHB p.80-81): the elemental disciplines the engine can express.
 *
 * Known disciplines: `disciplines` on the character when set (the game has no screen to choose them yet), else by level: Water Whip
 * (3rd), Fist of Unbroken Air (6th), Flames of the Phoenix (11th), Breath of Winter (17th). Elemental Attunement is always known and is
 * not combat.
 *
 * Wired: Fangs of the Fire Snake, Fist of Four Thunders (thunderwave), Fist of Unbroken Air, Sweeping Cinder Strike (burning hands),
 * Water Whip, Clench of the North Wind (hold person), Gong of the Summit (shatter), Flames of the Phoenix (fireball), Breath of Winter
 * (cone of cold). Left undone: Rush of the Gale Spirits, Shape the Flowing River, Eternal Mountain Defense, Mist Stance, Ride the Wind,
 * River of Hungry Flame and Wave of Rolling Earth (the engine does not resolve gust of wind, stoneskin, gaseous form, fly, wall of fire
 * or wall of stone, nor reshaped water).
 */
import type { Character } from "../../character.js";
import { type AttackOption, type Combatant, type CombatState, addCondition, alive, canSee, creatureType, distance, enemiesOf, hasCondition, log, pushAway } from "../../combat.js";
import type { Pos } from "../../environment.js";
import { hasLineOfSight } from "../../environment.js";
import { resolveTargeting } from "../../spellcast.js";
import { dealDamage, fx, hasF, hostile, lvl, spend } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { subInfo } from "../index.js";
import {
  actionOk, bonusOk, castWithKi, companionReady, foesWithin, ki, kiOk, kiSaveDamage, need, optedIn, payAction, payBonus, pullToward, switchRow,
  toggleFlag, unarmedOpt,
} from "./common.js";

/** Disciplines that cast a spell: the spell, its base ki cost, whether it is aimed at a point (else at a creature), and whether it can be raised. */
const SPELLS: Record<string, { spell: string; cost: number; point: boolean; upcast: boolean }> = {
  "Fist of Four Thunders": { spell: "Thunderwave", cost: 2, point: true, upcast: true },
  "Sweeping Cinder Strike": { spell: "Burning Hands", cost: 2, point: true, upcast: true },
  // Hold person's higher-level casting adds targets, which this cast does not choose: it is cast at its own level only.
  "Clench of the North Wind": { spell: "Hold Person", cost: 3, point: false, upcast: false },
  "Gong of the Summit": { spell: "Shatter", cost: 3, point: true, upcast: true },
  "Flames of the Phoenix": { spell: "Fireball", cost: 4, point: true, upcast: true },
  "Breath of Winter": { spell: "Cone of Cold", cost: 6, point: true, upcast: true },
};
const ALL = [
  "Fangs of the Fire Snake", "Fist of Four Thunders", "Fist of Unbroken Air", "Rush of the Gale Spirits", "Shape the Flowing River", "Sweeping Cinder Strike", "Water Whip",
  "Clench of the North Wind", "Gong of the Summit", "Eternal Mountain Defense", "Flames of the Phoenix", "Mist Stance", "Ride the Wind", "Breath of Winter",
  "River of Hungry Flame", "Wave of Rolling Earth",
];
/** Level a discipline becomes available (PHB p.81). */
const MIN_LEVEL: Record<string, number> = {
  "Clench of the North Wind": 6, "Gong of the Summit": 6, "Eternal Mountain Defense": 11, "Flames of the Phoenix": 11, "Mist Stance": 11, "Ride the Wind": 11,
  "Breath of Winter": 17, "River of Hungry Flame": 17, "Wave of Rolling Earth": 17,
};
const DEFAULTS = ["Water Whip", "Fist of Unbroken Air", "Flames of the Phoenix", "Breath of Winter"];

/** Disciplines known besides Elemental Attunement: one at 3rd, two at 6th, three at 11th, four at 17th (PHB p.80). */
export function knownDisciplines(level: number, chosen?: readonly string[]): string[] {
  const n = level >= 17 ? 4 : level >= 11 ? 3 : level >= 6 ? 2 : level >= 3 ? 1 : 0;
  const ok = (d: string): boolean => ALL.includes(d) && level >= (MIN_LEVEL[d] ?? 3);
  const picked = (chosen ?? []).filter(ok);
  return [...new Set(picked.length ? picked : DEFAULTS.filter(ok))].slice(0, n);
}

/** Spells and Ki Points (PHB p.81): the most ki one discipline spell may take, its base cost included. */
export const kiCap = (level: number): number => (level >= 17 ? 6 : level >= 13 ? 5 : level >= 9 ? 4 : level >= 5 ? 3 : 2);

const knows = (h: Combatant, d: string): boolean => h.effects.includes(`monk-disc:${d}`);
const spellRow = (d: string, k: number): string => `sub-disc-${d.toLowerCase().replace(/[^a-z]+/g, "-")}-${k}`;
const parseSpellRow = (id: string): { d: string; k: number } | undefined => {
  for (const d of Object.keys(SPELLS)) { const m = new RegExp(`^${spellRow(d, 0).slice(0, -1)}(\\d+)$`).exec(id); if (m) return { d, k: Number(m[1]) }; }
  return undefined;
};

// ---------------------------------------------------------------- Fangs of the Fire Snake

const FANGS = "fangs-orig:";
function fangsOn(h: Combatant): void {
  const u = unarmedOpt(h) as AttackOption;
  h.effects.push(`${FANGS}${u.reach}:${u.damage[0]?.type ?? "bludgeoning"}`);
  // Fangs of the Fire Snake (PHB p.81): +10 ft of reach for unarmed strikes for this Attack action and the rest of the turn; they deal fire.
  u.reach += 10;
  const d = u.damage[0];
  if (d) d.type = "fire";
}
function fangsOff(h: Combatant): void {
  const t = h.effects.find((e) => e.startsWith(FANGS));
  if (!t) return;
  const [reach, type] = t.slice(FANGS.length).split(":") as [string, string];
  const u = unarmedOpt(h);
  if (u) { u.reach = Number(reach); const d = u.damage[0]; if (d) d.type = type; }
  h.effects = h.effects.filter((e) => e !== t);
}
const fangsActive = (h: Combatant): boolean => h.effects.some((e) => e.startsWith(FANGS));

/** Creatures within 30 ft the monk can see (Fist of Unbroken Air, Water Whip). */
const inThirty = (s: CombatState, h: Combatant): Combatant[] => enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && distance(h.pos, e.pos) <= 30 && canSee(s, h, e) && hasLineOfSight(s.env, h.pos, e.pos));

/** Extra ki a 3d10 discipline can take now (1d10 each): what is left after its 2 ki. */
const extraKi = (h: Combatant): number => Math.max(0, ki(h) - 2);

export const elements: SubclassHooks = {
  tags: (data, ch) => {
    const info = subInfo(data, ch);
    if (!info || !info.features.includes("Disciple of the Elements")) return [];
    return knownDisciplines(info.level, (ch as Character & { disciplines?: string[] }).disciplines).map((d) => `monk-disc:${d}`);
  },

  rows: (_ctx, _s, h, why) => {
    const rows = [];
    const cap = kiCap(lvl(h));
    if (knows(h, "Fangs of the Fire Snake")) {
      rows.push({ id: "sub-fangs", name: "Fangs of the Fire Snake", cost: "free" as const, target: "none" as const, detail: "1 ki, as you take the Attack action: unarmed strikes reach 10 ft farther and deal fire this turn", blocked: why(actionOk(h), kiOk(h, 1), [!fangsActive(h), "already burning"]) });
      rows.push(switchRow("sub-fangs-fire", "Fangs of the Fire Snake: +1d10 fire", optedIn(h, "fangs-fire"), "1 ki on each fiery unarmed hit: +1d10 fire", why));
    }
    if (knows(h, "Fist of Unbroken Air")) {
      for (let x = 0; x <= extraKi(h) || x === 0; x++) rows.push({ id: `sub-unbroken-air-${x}`, name: `Fist of Unbroken Air (${2 + x} ki)`, cost: "action" as const, target: "foe" as const, detail: `30 ft: Str save or ${3 + x}d10 bludgeoning, pushed 20 ft and prone; half on a success`, blocked: why(actionOk(h), kiOk(h, 2 + x)) });
      rows.push(switchRow("sub-unbroken-push", "Fist of Unbroken Air: push", optedIn(h, "unbroken-push"), "push the creature 20 ft as well as knocking it prone", why));
    }
    if (knows(h, "Water Whip")) {
      for (let x = 0; x <= extraKi(h) || x === 0; x++) rows.push({ id: `sub-water-whip-${x}`, name: `Water Whip (${2 + x} ki)`, cost: "bonus" as const, target: "foe" as const, detail: `30 ft: Dex save or ${3 + x}d10 bludgeoning and ${optedIn(h, "whip-pull") ? "pulled 25 ft closer" : "knocked prone"}; half on a success`, blocked: why(bonusOk(h), kiOk(h, 2 + x)) });
      rows.push(switchRow("sub-whip-pull", "Water Whip: pull", optedIn(h, "whip-pull"), "pull the creature up to 25 ft closer instead of knocking it prone", why));
    }
    for (const [d, sp] of Object.entries(SPELLS)) {
      if (!knows(h, d)) continue;
      const top = sp.upcast ? Math.max(sp.cost, cap) : sp.cost;
      for (let k = sp.cost; k <= top; k++) rows.push({ id: spellRow(d, k), name: `${d} (${k} ki)`, cost: "action" as const, target: sp.point ? "point" as const : "foe" as const, detail: `cast ${sp.spell.toLowerCase()}${k > sp.cost ? ` at a higher level (+${k - sp.cost})` : ""}`, blocked: why(actionOk(h), kiOk(h, k), [k <= cap, `at most ${cap} ki on one discipline spell at your level`]) });
    }
    return rows;
  },

  targets: (s, h, id) => {
    if (id.startsWith("sub-unbroken-air-") || id.startsWith("sub-water-whip-")) return inThirty(s, h);
    const sp = parseSpellRow(id);
    if (sp && !SPELLS[sp.d]?.point) return enemiesOf(s, h).filter((e) => alive(e) && e.hp > 0 && distance(h.pos, e.pos) <= 60 && canSee(s, h, e));
    return [];
  },

  use: (ctx, s, h, id, target, aim) => {
    if (id === "sub-fangs") {
      need(h.turn.action, "take it as you take the Attack action");
      need(!fangsActive(h), "already burning");
      spend(h, "Ki", 1);
      fangsOn(h);
      log(s, `Fiery tendrils lash from ${h.name}'s fists and feet (Fangs of the Fire Snake, 1 ki).`, "info");
      fx(s, h, "Fangs of the Fire Snake", "buff", { target: h, outcome: "buffed", damageType: "fire" });
      return;
    }
    if (id === "sub-fangs-fire") { const on = toggleFlag(h, "on:fangs-fire"); log(s, `Fangs of the Fire Snake extra fire ${on ? "on" : "off"}.`, "system"); return; }
    if (id === "sub-unbroken-push") { const on = toggleFlag(h, "on:unbroken-push"); log(s, `Fist of Unbroken Air push ${on ? "on" : "off"}.`, "system"); return; }
    if (id === "sub-whip-pull") { const on = toggleFlag(h, "on:whip-pull"); log(s, `Water Whip ${on ? "pulls" : "knocks prone"}.`, "system"); return; }
    let m = /^sub-unbroken-air-(\d+)$/.exec(id);
    if (m) {
      const x = Number(m[1]);
      const t = target as Combatant;
      need(ki(h) >= 2 + x, `needs ${2 + x} ki`);
      payAction(h);
      spend(h, "Ki", 2 + x);
      log(s, `${h.name} strikes the air at ${t.name} (Fist of Unbroken Air, ${2 + x} ki).`, "info");
      // Fist of Unbroken Air (PHB p.81): Strength save; failed: 3d10 (+1d10 per extra ki) bludgeoning, pushed up to 20 ft and knocked
      // prone; success: half damage only.
      const r = kiSaveDamage(ctx, s, h, t, `${3 + x}d10`, "bludgeoning", "Fist of Unbroken Air", "str", true);
      fx(s, h, "Fist of Unbroken Air", "strike", { target: t, outcome: r.saved ? "saved" : "failed-save" });
      if (!r.saved && alive(t) && t.hp > 0) {
        const push = h.kind === "pc" && optedIn(h, "unbroken-push");
        if (push) { const f = pushAway(s, h.pos, t, 20); if (f) log(s, `${t.name} is pushed ${f} ft.`, "move"); }
        if (addCondition(t, { name: "prone", sourceId: h.id })) log(s, `${t.name} is knocked prone.`, "condition");
      }
      return;
    }
    m = /^sub-water-whip-(\d+)$/.exec(id);
    if (m) {
      const x = Number(m[1]);
      const t = target as Combatant;
      need(ki(h) >= 2 + x, `needs ${2 + x} ki`);
      payBonus(h);
      spend(h, "Ki", 2 + x);
      log(s, `${h.name} lashes ${t.name} with a whip of water (Water Whip, ${2 + x} ki).`, "info");
      // Water Whip (PHB p.81, bonus action per the errata): Dexterity save; failed: 3d10 (+1d10 per extra ki) bludgeoning and knocked
      // prone or pulled up to 25 ft closer; success: half damage only.
      const r = kiSaveDamage(ctx, s, h, t, `${3 + x}d10`, "bludgeoning", "Water Whip", "dex", true);
      fx(s, h, "Water Whip", "strike", { target: t, outcome: r.saved ? "saved" : "failed-save" });
      if (!r.saved && alive(t) && t.hp > 0) {
        const pull = h.kind === "pc" ? optedIn(h, "whip-pull") : distance(h.pos, t.pos) > 5;
        if (pull) { const f = pullToward(s, h.pos, t, 25); log(s, `${t.name} is pulled ${f} ft closer.`, "move"); }
        else if (addCondition(t, { name: "prone", sourceId: h.id })) log(s, `${t.name} is knocked prone.`, "condition");
      }
      return;
    }
    const sp = parseSpellRow(id);
    if (sp) {
      const def = SPELLS[sp.d] as (typeof SPELLS)[string];
      const spell = ctx.data.spells.require(def.spell);
      need(sp.k <= kiCap(lvl(h)), `at most ${kiCap(lvl(h))} ki on one discipline spell at your level`);
      if (def.point) {
        need(aim.point !== undefined, "choose a point");
        castWithKi(ctx, s, h, spell.name, spell.level + sp.k - def.cost, sp.k, sp.d, { point: aim.point as Pos });
      } else {
        const t = target as Combatant;
        // Hold person (PHB p.251) holds a humanoid; the engine's spell does not check the creature type, so the discipline does.
        need(creatureType(ctx, t).includes("humanoid"), `${t.name} is not a humanoid`);
        castWithKi(ctx, s, h, spell.name, spell.level, sp.k, sp.d, { targetIds: [t.id] });
      }
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  // Fangs of the Fire Snake: 1 more ki when a fiery unarmed strike hits for +1d10 fire.
  onHit: (ctx, s, h, attacker, target, opt, info) => {
    if (attacker.id !== h.id || opt.name !== "Unarmed Strike" || !fangsActive(h) || ki(h) < 1 || !hostile(h, target)) return 0;
    if (!(h.kind === "pc" ? optedIn(h, "fangs-fire") : h.kind === "companion" && ki(h) >= 3)) return 0;
    spend(h, "Ki", 1);
    return dealDamage(ctx, s, h, target, "1d10", "fire", "Fangs of the Fire Snake", { crit: info.crit, halve: info.halve, magical: true });
  },
  turnEnd: (_ctx, _s, h) => fangsOff(h),

  aiBefore: (ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    // A discipline spell whose area catches two or more foes and no friend, keeping 2 ki for Flurry of Blows when it can.
    for (const [d, def] of Object.entries(SPELLS)) {
      if (!def.point || !knows(h, d) || !usable(spellRow(d, def.cost)) || ki(h) < def.cost) continue;
      const spell = ctx.data.spells.require(def.spell);
      let best: Pos | undefined;
      let n = 1;
      for (const e of enemiesOf(s, h).filter((o) => alive(o) && o.hp > 0)) {
        try {
          const caught = resolveTargeting(s, h, spell, { point: e.pos }).targets.filter((o) => o.id !== h.id && alive(o));
          if (caught.some((o) => !hostile(h, o))) continue;
          if (caught.length > n) { n = caught.length; best = e.pos; }
        } catch { /* out of range or unseen */ }
      }
      if (best && tryUse(spellRow(d, def.cost), { point: best })) return true;
    }
    // Fist of Unbroken Air at a foe out of reach.
    if (foesWithin(s, h, 5).length === 0 && usable("sub-unbroken-air-0") && ki(h) >= 4) {
      const t = inThirty(s, h)[0];
      if (t && tryUse("sub-unbroken-air-0", { targetId: t.id })) return true;
    }
    // Fangs of the Fire Snake when the nearest foe is beyond 5 ft but within 15 ft.
    if (!fangsActive(h) && foesWithin(s, h, 5).length === 0 && foesWithin(s, h, 15).length > 0 && usable("sub-fangs") && ki(h) >= 3) tryUse("sub-fangs");
    return false;
  },
  aiAfter: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h) || !usable("sub-water-whip-0") || hasCondition(h, "prone")) return;
    // Water Whip when Flurry of Blows has no foe in reach: pull a foe in, or topple one.
    if (foesWithin(s, h, 5).length > 0 && h.flags.includes("turn:attacked")) return;
    const t = inThirty(s, h)[0];
    if (t) tryUse("sub-water-whip-0", { targetId: t.id });
  },
};
