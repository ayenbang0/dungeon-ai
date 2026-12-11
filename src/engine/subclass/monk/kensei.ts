/**
 * Way of the Kensei (XGtE p.34-35): Path of the Kensei (kensei weapons, Agile Parry, Kensei's Shot), One with the Blade (Magic Kensei
 * Weapons, Deft Strike), Sharpen the Blade, Unerring Accuracy. Way of the Brush and the tool proficiency are not combat.
 *
 * Kensei weapons: the game has no screen to pick weapon types, so they are the qualifying weapons the monk holds (main hand first):
 * simple or martial, without the heavy or special property (a longbow is allowed); one melee and one ranged at 3rd level, then 3, 4 and
 * 5 in all at 6th, 11th and 17th (XGtE p.34).
 */
import type { Character } from "../../character.js";
import { proficiency } from "../../character.js";
import { type AttackOption, type Combatant, type CombatState, distance, isIncapacitated, log, resolveAttack } from "../../combat.js";
import type { GameData } from "../../data.js";
import { combatEffects } from "../../featureRules.js";
import { parseDice } from "../../dice.js";
import { abilityMod } from "../../tables.js";
import { dealDamage, hasF, hostile, isTurnOf, oncePerTurn, spend, usedThisTurn } from "../kit.js";
import type { SubclassHooks } from "../hooks.js";
import { hasSubFeature, subInfo } from "../index.js";
import { addModifier, bonusOk, companionReady, foesWithin, ki, kiOk, maDie, need, optedIn, payBonus, switchRow, toggleFlag, withModifier } from "./common.js";

const baseName = (o: AttackOption): string => o.name.replace(/ \(off hand\)$/, "");

/** A weapon that can be a kensei weapon (XGtE p.34), with whether it is a melee weapon. */
function qualifies(data: GameData, name: string): { name: string; melee: boolean } | undefined {
  const item = data.items.find(name);
  const w = item?.weapon;
  if (!item || !w || !["simple", "martial"].includes(String(w.category).toLowerCase())) return undefined;
  if (/^longbow$/i.test(item.name)) return { name: item.name, melee: false };
  if (w.properties.some((p) => /\b(heavy|special)\b/i.test(p))) return undefined;
  return { name: item.name, melee: w.melee };
}

/** The monk's kensei weapons (see the module note). */
export function kenseiWeapons(data: GameData, ch: Character): { name: string; melee: boolean }[] {
  const level = subInfo(data, ch)?.level ?? 0;
  if (level < 3) return [];
  const total = level >= 17 ? 5 : level >= 11 ? 4 : level >= 6 ? 3 : 2;
  const held = [ch.equipment.mainHand, ch.equipment.offHand].filter((n): n is string => Boolean(n)).map((n) => qualifies(data, n)).filter((q): q is { name: string; melee: boolean } => q !== undefined);
  const out: { name: string; melee: boolean }[] = [];
  for (const q of held) {
    if (out.some((o) => o.name === q.name)) continue;
    // At 3rd level the two types are one melee and one ranged weapon.
    if (level < 6 && out.some((o) => o.melee === q.melee)) continue;
    if (out.length < total) out.push(q);
  }
  return out;
}

const isKensei = (h: Combatant, o: AttackOption): boolean => h.effects.includes(`kensei:${baseName(o)}`);
/** A monk weapon (not an unarmed strike) for Unerring Accuracy. */
const monkWeapon = (h: Combatant, o: AttackOption): boolean => o.kind === "attack" && o.weapon === true && o.name !== "Unarmed Strike" && (o.monk === true || isKensei(h, o));
/** A ranged attack with the option right now (a thrown melee weapon beyond its reach counts). */
const rangedNow = (h: Combatant, t: Combatant, o: AttackOption): boolean => o.ranged && !(o.melee && distance(h.pos, t.pos) <= o.reach);

function weaponProficient(data: GameData, ch: Character, itemName: string): boolean {
  const profs = data.classes.require(ch.className).weaponProficiencies.map((p) => p.toLowerCase());
  const item = data.items.require(itemName);
  const cat = item.weapon?.category;
  if (cat && profs.some((p) => p.includes(cat))) return true;
  return profs.some((p) => p.includes(item.name.toLowerCase()) || item.name.toLowerCase().includes(p.replace(/s$/, "")));
}

// ---------------------------------------------------------------- Sharpen the Blade

const sharpened = (h: Combatant): { name: string; n: number; until: number } | undefined => {
  const t = h.effects.find((e) => e.startsWith("sharpen:"));
  if (!t) return undefined;
  const [, name, n, until] = t.split(":") as [string, string, string, string];
  return { name, n: Number(n), until: Number(until) };
};
function unsharpen(s: CombatState, h: Combatant, why: string): void {
  const cur = sharpened(h);
  if (!cur) return;
  h.effects = h.effects.filter((e) => !e.startsWith("sharpen:"));
  const o = h.attacks.find((a) => a.name === cur.name);
  if (o) { o.toHit -= cur.n; const d = o.damage[0]; if (d) d.dice = addModifier(d.dice, -cur.n); }
  log(s, `${h.name}'s ${cur.name} is no longer sharpened (${why}).`, "info");
}
/** The kensei weapon Sharpen the Blade would touch: the first one held that is not a magic weapon with its own bonus. */
const sharpenable = (h: Combatant): AttackOption | undefined => h.attacks.find((a) => a.kind === "attack" && !a.offHand && isKensei(h, a) && !h.effects.includes(`kensei-plus:${a.name}`));

/** Stashed one-shot attack advantages, restored when Unerring Accuracy rerolls (Help and hiding are spent by the first roll). */
const stash = new WeakMap<Combatant, { helpedBy?: string; hidden?: number }>();

export const kensei: SubclassHooks = {
  tags: (data, ch) => {
    const k = kenseiWeapons(data, ch);
    const tags = k.map((w) => `kensei:${w.name}`);
    for (const w of k) if ((data.items.find(w.name)?.magic?.bonus ?? 0) > 0) tags.push(`kensei-plus:${w.name}`);
    // Agile Parry needs a melee kensei weapon in hand.
    if (k.some((w) => w.melee)) tags.push("kensei-parry");
    return tags;
  },

  // Kensei weapons (XGtE p.34) are monk weapons the monk is proficient with: Dexterity or Strength, the Martial Arts die when larger,
  // and (One with the Blade, p.35) magical.
  attackOptions: (data, ch, out) => {
    const k = kenseiWeapons(data, ch);
    if (!k.length) return;
    const tags = combatEffects(data, ch);
    const die = tags.find((t) => t.startsWith("martial-arts:"))?.split(":")[1];
    const armorWorn = Boolean(ch.equipment.armor && data.items.find(ch.equipment.armor)?.armor);
    const martial = die !== undefined && !armorWorn && !tags.includes("shield");
    const str = abilityMod(ch.abilities.str), dex = abilityMod(ch.abilities.dex);
    const magic = hasSubFeature(data, ch, "One with the Blade");
    for (const o of out) {
      if (o.kind !== "attack" || !k.some((w) => w.name === baseName(o))) continue;
      if (!weaponProficient(data, ch, baseName(o))) o.toHit += proficiency(ch);
      if (magic) o.magical = true;
      if (!martial) continue;
      // Martial Arts (PHB p.78): Dexterity instead of Strength, and the Martial Arts die in place of a smaller weapon die.
      // A ranged weapon keeps Dexterity; a melee weapon (thrown or not) takes the better of the two.
      const before = o.ability === "dex" ? dex : str;
      const best = o.melee ? Math.max(str, dex) : before;
      const ability = o.melee && dex > str ? "dex" : o.ability ?? "str";
      const d = o.damage[0];
      if (d) {
        const p = parseDice(d.dice);
        let dice = d.dice;
        if (die && p.count <= 1 && parseDice(`1${die}`).sides > p.sides) dice = withModifier(`1${die}`, p.modifier);
        if (!o.offHand) dice = addModifier(dice, best - before);
        d.dice = dice;
      }
      o.toHit += best - before;
      o.ability = ability;
      o.monk = true;
    }
    // With Extra Attack: one attack with a held melee kensei weapon and one unarmed strike, so Agile Parry can be used with the Attack action.
    const melee = k.find((w) => w.melee && out.some((o) => o.name === w.name));
    const extra = ch.features.some((f) => /^extra attack/i.test(f));
    if (melee && extra) out.push({ name: `${melee.name} and Unarmed Strike`, kind: "multiattack", melee: true, ranged: false, reach: 0, rangeNormal: 0, rangeLong: 0, toHit: 0, damage: [], magical: false, plan: [{ option: melee.name, count: 1 }, { option: "Unarmed Strike", count: 1 }] });
  },

  rows: (_ctx, _s, h, why) => {
    const rows = [];
    if (hasF(h, "Path of the Kensei")) rows.push({ id: "sub-kensei-shot", name: "Kensei's Shot", cost: "bonus" as const, target: "none" as const, detail: "this turn, ranged hits with a kensei weapon deal +1d4", blocked: why(bonusOk(h), [h.attacks.some((a) => isKensei(h, a) && a.ranged), "no ranged kensei weapon in hand"], [!h.flags.includes("turn:kensei-shot"), "already in use this turn"]) });
    if (hasF(h, "One with the Blade")) rows.push(switchRow("sub-deft-strike", "Deft Strike", optedIn(h, "deft"), `once on each of your turns, 1 ki: a kensei weapon hit deals +1${maDie(h)}`, why));
    if (hasF(h, "Sharpen the Blade")) {
      const w = sharpenable(h);
      for (const n of [1, 2, 3]) rows.push({ id: `sub-sharpen-${n}`, name: `Sharpen the Blade (+${n})`, cost: "bonus" as const, target: "none" as const, detail: `${n} ki: +${n} to attack and damage rolls with ${w?.name ?? "a kensei weapon"} for 1 minute`, blocked: why(bonusOk(h), kiOk(h, n), [w !== undefined, "no kensei weapon in hand that it can improve"]) });
    }
    return rows;
  },

  use: (_ctx, s, h, id) => {
    if (id === "sub-kensei-shot") { payBonus(h); h.flags.push("turn:kensei-shot"); log(s, `${h.name} steadies their aim (Kensei's Shot).`, "info"); return; }
    if (id === "sub-deft-strike") { const on = toggleFlag(h, "on:deft"); log(s, `Deft Strike ${on ? "on" : "off"}.`, "system"); return; }
    const m = /^sub-sharpen-(\d)$/.exec(id);
    if (m) {
      const n = Number(m[1]);
      const w = sharpenable(h);
      need(w !== undefined, "no kensei weapon in hand that it can improve");
      need(ki(h) >= n, `needs ${n} ki`);
      payBonus(h);
      spend(h, "Ki", n);
      unsharpen(s, h, "sharpened again");
      // Sharpen the Blade (XGtE p.35): +1 to +3 to attack and damage rolls for 1 minute (10 rounds), or until used again.
      const o = w as AttackOption;
      o.toHit += n;
      const d = o.damage[0];
      if (d) d.dice = addModifier(d.dice, n);
      h.effects.push(`sharpen:${o.name}:${n}:${s.round + 10}`);
      log(s, `${h.name} channels ${n} ki into their ${o.name} (Sharpen the Blade, +${n}).`, "info");
      return;
    }
    throw new Error(`unknown feature ${id}`);
  },

  turnStart: (_ctx, s, h) => { const cur = sharpened(h); if (cur && s.round >= cur.until) unsharpen(s, h, "1 minute has passed"); },

  // Agile Parry (XGtE p.34): an unarmed strike as part of the Attack action on the monk's turn while holding a melee kensei weapon:
  // +2 AC until the start of its next turn (the turn-start cleanup removes "until-turn" AC tags), while not incapacitated.
  toHit: (_ctx, s, h, attacker, t, opt) => {
    if (t.id === h.id) dropParry(h);
    if (attacker.id !== h.id || opt.name !== "Unarmed Strike" || !hasF(h, "Path of the Kensei") || !h.effects.includes("kensei-parry")) return 0;
    if (!isTurnOf(s, h) || h.turn.action || ["flurry", "martial-arts-strike", "opportunity"].some((f) => h.flags.includes(f))) return 0;
    if (h.effects.some((e) => e.startsWith("ac+2:agile-parry"))) return 0;
    h.ac += 2;
    h.effects.push("ac+2:agile-parry:until-turn");
    log(s, `${h.name} keeps their blade up to parry (Agile Parry, +2 AC).`, "info");
    return 0;
  },
  // Agile Parry ends when the monk is incapacitated.
  anyTurnStart: (_ctx, _s, h) => { dropParry(h); },
  anyTurnEnd: (_ctx, _s, h) => { dropParry(h); },
  afterDamage: (_ctx, _s, h, target) => { if (target.id === h.id) dropParry(h); },

  onHit: (ctx, s, h, attacker, target, opt, info) => {
    if (attacker.id !== h.id || !isKensei(h, opt) || !hostile(h, target)) return 0;
    let dealt = 0;
    const type = opt.damage[0]?.type ?? "slashing";
    // Kensei's Shot (XGtE p.34): +1d4 of the weapon's type on ranged hits with a kensei weapon this turn.
    if (h.flags.includes("turn:kensei-shot") && rangedNow(h, target, opt)) dealt += dealDamage(ctx, s, h, target, "1d4", type, "Kensei's Shot", { crit: info.crit, halve: info.halve, magical: opt.magical });
    // Deft Strike (XGtE p.35): once on each of the monk's turns, 1 ki for extra damage of the Martial Arts die.
    if (hasF(h, "One with the Blade") && isTurnOf(s, h) && !usedThisTurn(s, h, "deft-strike") && ki(h) >= 1 && !target.dead && target.hp > 0) {
      const want = h.kind === "pc" ? optedIn(h, "deft") : h.kind === "companion" && ki(h) >= 3;
      if (want) {
        oncePerTurn(s, h, "deft-strike");
        spend(h, "Ki", 1);
        log(s, `${h.name} strikes deftly (Deft Strike, 1 ki).`, "info");
        dealt += dealDamage(ctx, s, h, target, `1${maDie(h)}`, type, "Deft Strike", { crit: info.crit, halve: info.halve, magical: opt.magical });
      }
    }
    return dealt;
  },

  beforeRoll: (_ctx, s, h, attacker, _t, opt) => {
    if (attacker.id === h.id && hasF(h, "Unerring Accuracy") && isTurnOf(s, h) && monkWeapon(h, opt)) stash.set(h, { helpedBy: h.turn.helpedBy, hidden: h.hiddenStealth });
  },
  // Unerring Accuracy (XGtE p.35): once on each of the monk's turns, a missed attack roll with a monk weapon is rolled again.
  onMiss: (ctx, s, h, attacker, target, opt) => {
    if (attacker.id !== h.id || !hasF(h, "Unerring Accuracy") || !isTurnOf(s, h) || !monkWeapon(h, opt) || s.over) return;
    if (!oncePerTurn(s, h, "unerring-accuracy")) return;
    const st = stash.get(h);
    if (st?.helpedBy !== undefined) h.turn.helpedBy = st.helpedBy;
    if (st?.hidden !== undefined) h.hiddenStealth = st.hidden;
    stash.delete(h);
    log(s, `${h.name} rerolls the attack (Unerring Accuracy).`, "info");
    resolveAttack(ctx, s, h, target, opt);
  },

  aiBefore: (_ctx, s, h, usable, tryUse) => {
    if (!companionReady(h)) return false;
    // Kensei's Shot when no foe is in reach (no flurry to lose) and a ranged kensei weapon can shoot.
    const bow = h.attacks.find((a) => a.kind === "attack" && isKensei(h, a) && a.ranged && !a.melee);
    if (bow && foesWithin(s, h, 5).length === 0 && foesWithin(s, h, bow.rangeNormal).length > 0 && usable("sub-kensei-shot")) tryUse("sub-kensei-shot");
    // Sharpen the Blade once, keeping 2 ki for Flurry of Blows.
    if (!sharpened(h) && foesWithin(s, h, 30).length > 0) {
      const n = Math.min(3, ki(h) - 2);
      if (n >= 1 && usable(`sub-sharpen-${n}`)) tryUse(`sub-sharpen-${n}`);
    }
    return false;
  },
};

function dropParry(h: Combatant): void {
  if (!isIncapacitated(h) && !h.dead && h.hp > 0) return;
  for (const e of h.effects.filter((x) => x.startsWith("ac+2:agile-parry"))) { h.ac -= 2; h.effects.splice(h.effects.indexOf(e), 1); }
}