/**
 * The hook points a subclass plugs into. Each class module (barbarian.ts, bard.ts...) maps subclass names to a SubclassHooks object;
 * index.ts finds the hooks of a character or combatant by its subclass and calls them from the engine (combat.ts, spellcast.ts,
 * features.ts, featureRules.ts, character.ts).
 *
 * Conventions:
 * - `h` is the combatant holding the subclass. Hooks that can matter to other creatures (auras, reactions, saves) are called for
 *   every holder on the battlefield, so a hook checks for itself whether `h` is the attacker, the target, or a nearby ally.
 * - Character-level hooks (pools, tags, armorClass...) run outside combat too and get the Character.
 * - Feature rows use ids that start with "sub-" so features.ts can route them here.
 */
import type { Character } from "../character.js";
import type { AttackContext, AttackOption, Combatant, CombatState, Ctx } from "../combat.js";
import type { GameData } from "../data.js";
import type { Ability, Spell } from "../../data/schema.js";
import type { Pool } from "../featureRules.js";
import type { FeatureRow } from "../features.js";
import type { Pos } from "../environment.js";

/** The subclass a combatant fights with: the class, the subclass name, the class level and the subclass features reached. */
export interface SubInfo { cls: string; name: string; level: number; features: string[] }

export interface DamageInfo { crit?: boolean; magical?: boolean; source?: string; carried?: boolean; by?: Combatant }

export interface HitInfo {
  crit: boolean;
  /** The attack roll's total. */
  total: number;
  /** A melee weapon attack against a target within reach. */
  meleeWeapon: boolean;
  /** Damage of this hit is halved (Uncanny Dodge). */
  halve: boolean;
  /** The attack is a spell attack (castAttackRoll), not a weapon or natural attack. */
  spell?: Spell;
  /** Damage the attack dealt so far (whenHit only). */
  damage?: number;
}

export interface RollInfo { d20: number; total: number; ac: number; hit: boolean; crit: boolean }
export interface RollChange {
  add?: number;
  cancelCrit?: boolean;
  /** Fighter (Runic Shield): the attacker rerolls the d20 and must use this new roll (crit and natural 1 follow the new roll). */
  d20?: number;
}

export interface SaveInfo {
  dc: number; magic?: boolean; against: readonly string[]; label: string;
  /** Fighter (Bulwark of Force): origin of an area effect, when the save gets cover against it (SaveOptions.coverFrom). */
  coverFrom?: Pos;
}
export interface SaveFail { add?: number; reroll?: boolean; note?: string }

export interface SpellSaveChange {
  /** The target succeeds automatically (Sculpt Spells). */
  autoSuccess?: boolean;
  /** A successful save takes no damage instead of half (Sculpt Spells). */
  noneOnSuccess?: boolean;
  /** A successful save against a cantrip still takes half damage (Potent Cantrip). */
  halfOnSuccess?: boolean;
  /** The target saves with disadvantage (Magical Ambush, Eldritch Strike, Corona of Light). */
  disadvantage?: boolean;
  /** Rogue (Spell Thief): what shields the target, for the log line of an automatic success. */
  note?: string;
}

export interface CastInfo { slotLevel: number; targets: readonly Combatant[]; kind: "action" | "bonus" | "reaction"; slotUsed: number | null }

export type Why = (...checks: [boolean, string][]) => string | undefined;
export interface Aim { targetId?: string; point?: Pos }
export type Usable = (id: string) => boolean;
export type TryUse = (id: string, aim?: Aim) => boolean;

export interface SubclassHooks {
  // ---------------------------------------------------------------- character level (outside combat too)
  /** Limited-use pools ("Wrath of the Storm": Wis mod per long rest). Merged into featurePools. */
  pools?(data: GameData, ch: Character): Record<string, Pool>;
  /** Passive tags the combatant carries into a fight (see Combatant.effects). */
  tags?(data: GameData, ch: Character): string[];
  /** Spells always prepared or known beyond the subclass's grantedSpells table. */
  spells?(data: GameData, ch: Character): string[];
  /** Armor class after the base calculation (Soul of the Forge, Draconic Resilience). */
  armorClass?(data: GameData, ch: Character, ac: number): number;
  /** Changes the character's attack options (Hex Warrior, Battle Ready, Kensei weapons). */
  attackOptions?(data: GameData, ch: Character, out: AttackOption[]): void;
  /** Walking speed bonus. */
  speedBonus?(data: GameData, ch: Character): number;
  /** Final touches on the combatant built from the character (resistances, senses, fly speed). */
  build?(data: GameData, ch: Character, c: Combatant): void;

  // ---------------------------------------------------------------- turns
  /** Added to the holder's initiative roll. */
  initiative?(ctx: Ctx, s: CombatState, h: Combatant): number;
  /** The holder rolls initiative with advantage. */
  initiativeAdvantage?(h: Combatant): boolean;
  /** Start of the holder's own turn. */
  turnStart?(ctx: Ctx, s: CombatState, h: Combatant): void;
  /** End of the holder's own turn (before conditions expire). */
  turnEnd?(ctx: Ctx, s: CombatState, h: Combatant): void;
  /** Start of anyone's turn (`actor`), for every holder. */
  anyTurnStart?(ctx: Ctx, s: CombatState, h: Combatant, actor: Combatant): void;
  /** End of anyone's turn (`actor`), for every holder. */
  anyTurnEnd?(ctx: Ctx, s: CombatState, h: Combatant, actor: Combatant): void;

  // ---------------------------------------------------------------- attacks (weapon, natural and spell attacks)
  /** Advantage/disadvantage reasons for an attack. */
  attackMods?(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): { adv?: string[]; dis?: string[] } | void;
  /** Flat bonus to the attack roll, decided before rolling. */
  toHit?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): number;
  /** A reaction before the roll (Warding Flare); may change `m`. */
  beforeRoll?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption, m: AttackContext): void;
  /** After the d20 is known but before the outcome (Cutting Words, Guided Strike, Sentinel at Death's Door). */
  afterRoll?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption, r: RollInfo): RollChange | void;
  /** The target or an ally reacts to a hit before damage (reduce the damage or halve it). */
  defend?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): { reduce?: number; halve?: boolean } | void;
  /** On a hit, after the attack's own damage: extra damage and riders. Returns damage dealt. */
  onHit?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption, info: HitInfo): number;
  /** After a hit has fully resolved: retaliation and reactions to being hit. */
  whenHit?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption, info: HitInfo): void;
  /** After a miss. */
  onMiss?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): void;

  // ---------------------------------------------------------------- damage
  /** The target resists this damage (Bear Totem, Shielding Storm). */
  resists?(s: CombatState, h: Combatant, target: Combatant, type: string, info: DamageInfo): boolean;
  /** This damage ignores the target's resistance (Inescapable Destruction, Elemental Affinity at 18th...). */
  pierces?(s: CombatState, h: Combatant, target: Combatant, type: string, info: DamageInfo): boolean;
  /** Damage after resistance, before temporary hit points: may reduce it (Spirit Shield, Arcane Ward) or raise it. */
  damageTaken?(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, amount: number, type: string, info: DamageInfo): number;
  /** After damage was applied (Retaliation needs it to have been dealt). */
  afterDamage?(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, dealt: number, type: string, info: DamageInfo): void;
  /** A creature dropped to 0 hit points or died (`by` dealt the damage, if known). */
  onDrop?(ctx: Ctx, s: CombatState, h: Combatant, victim: Combatant, by: Combatant | undefined): void;
  /** The holder would drop to 0: return true to stay up (it has set its own hit points). */
  shrugOff?(ctx: Ctx, s: CombatState, h: Combatant): boolean;

  // ---------------------------------------------------------------- saves
  saveAdvantage?(s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo): boolean;
  saveDisadvantage?(s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo): boolean;
  /** Flat modifier always applied to the save (auras; negative for penalties like Unsettling Words). */
  saveMod?(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo): number;
  /** A failed save (not a natural 1): add to the total, or reroll it once (Fanatical Focus). */
  saveFail?(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo & { total: number }): SaveFail | void;

  // ---------------------------------------------------------------- spells
  /** How a target saves against the caster's spell. Called for every holder. */
  spellSave?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, target: Combatant): SpellSaveChange | void;
  /** Flat damage added to a spell's first damage part against one target (Potent Spellcasting, Empowered Evocation). */
  spellDamage?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, target: Combatant, type: string): number;
  /** Spell damage dice of `type` deal maximum damage instead of being rolled (Destructive Wrath). Decided once per cast. */
  spellMaxDamage?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, type: string): boolean;
  /** A healing spell: maximize its dice and/or add to it (Supreme Healing, Disciple of Life). */
  healing?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, target: Combatant, slotLevel: number): { max?: boolean; add?: number } | void;
  /** After a spell resolved. */
  afterCast?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, info: CastInfo): void;
  /** Change a spell's casting time this cast (Embodiment of the Law): return "bonus" to cast it as a bonus action. */
  castKind?(s: CombatState, h: Combatant, spell: Spell, kind: "action" | "bonus" | "reaction"): "action" | "bonus" | "reaction";

  // ---------------------------------------------------------------- feature actions (ids start with "sub-")
  rows?(ctx: Ctx, s: CombatState, h: Combatant, why: Why): FeatureRow[];
  targets?(s: CombatState, h: Combatant, id: string): Combatant[];
  use?(ctx: Ctx, s: CombatState, h: Combatant, id: string, target: Combatant | undefined, aim: Aim): void;
  /** Companion: before acting. Return true when it spent its action. */
  aiBefore?(ctx: Ctx, s: CombatState, h: Combatant, usable: Usable, tryUse: TryUse): boolean;
  /** Companion: after acting (bonus actions). */
  aiAfter?(ctx: Ctx, s: CombatState, h: Combatant, usable: Usable, tryUse: TryUse): void;

  // ---------------------------------------------------------------- added for the Druid circles (subclass/druid.ts)
  /** A creature moved one space under its own power (walking, a reaction move) from `from` to `mover.pos`. Called for every
   * holder (Druid: Halo of Spores, Spreading Spores, Cauterizing Flames). */
  moved?(ctx: Ctx, s: CombatState, h: Combatant, mover: Combatant, from: Pos): void;
  /** Before the attack roll: return true and the attack automatically misses, with no roll (Druid: Nature's Sanctuary). Called for
   * every holder. */
  autoMiss?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): boolean;
  // ---------------------------------------------------------------- rage (added for the Barbarian module, barbarian.ts)
  /** Own-only. The holder has just entered its rage (features.ts "rage", rage tags already on): "when you rage" features such as
   * Frenzy, Storm Aura, Wild Surge, Form of the Beast and Call the Hunt. */
  rageStart?(ctx: Ctx, s: CombatState, h: Combatant): void;
  /** Own-only. The holder's rage has just ended, for any reason (combat.ts endRage, features.ts "end-rage"): what lasts "until
   * your rage ends" is cleaned up here (Frenzy's exhaustion, natural weapons, Mindless Rage's suspended conditions...). */
  rageEnd?(s: CombatState, h: Combatant): void;
  // ---------------------------------------------------------------- Monk (added for subclass/monk.ts)
  /**
   * Monk: Flurry of Blows was just used (its ki and bonus action are paid), before its strikes; while they resolve the holder carries
   * the flag "flurry" (Open Hand Technique, Hand of Harm). Return true when the hook made the strikes itself (Intoxicated Frenzy).
   * Own-only. `target` is the creature the flurry was aimed at, if any.
   */
  flurry?(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant | undefined): boolean;
  // ---------------------------------------------------------------- added for the Bard subclasses (bard.ts)
  /**
   * Bard (Mote of Potential, Unfailing Inspiration, Infectious Inspiration): a creature (`user`) just rolled a Bardic Inspiration die
   * it held to add to an attack roll or a saving throw. Called for every holder; `use.giver` is the id of the bard whose die it was.
   * Return `{ keep: true }` to let the creature keep the die.
   */
  inspirationUsed?(ctx: Ctx, s: CombatState, h: Combatant, user: Combatant, use: InspirationUse): { keep?: boolean } | void;
  /**
   * Bard (Unbreakable Majesty): `attacker` tries to attack `target` (weapon, natural or spell attack), before anything is rolled.
   * Called for every holder. Return a reason to waste the attack: it is not rolled and has no effect.
   */
  attackWasted?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): string | void;
  // ---------------------------------------------------------------- added for Ranger subclasses (ranger.ts)
  /**
   * Ranger (Horizon Walker's Planar Warrior): the damage type every part of this hit's weapon damage becomes (undefined: unchanged).
   * Called once per hit that deals damage, after defensive reactions and before the damage is rolled, for every holder; the first
   * answer wins.
   */
  attackDamageType?(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): string | undefined;
  /** Ranger (Monster Slayer's Slayer's Counter): just before `c` rolls a save; return true when the save succeeds automatically. */
  beforeSave?(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo): boolean;
  /** Ranger (Fey Wanderer's Beguiling Twist): after a save is decided (success or failure), for every holder. */
  afterSave?(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo & { success: boolean; total: number }): void;
  /**
   * Ranger (Monster Slayer's Magic-User's Nemesis): a spell has just been cast and paid for (action and slot spent); return true to
   * make it fail and be wasted, with no effect. Called for every holder.
   */
  spellFails?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell): boolean;
  // ---------------------------------------------------------------- movement (Fighter)
  /**
   * Fighter (Hold the Line, Vigilant Defender, Ferocious Charger, Grasping Arrow): `mover` is about to step from `from` into the
   * adjacent cell `to` while walking (its own move or a reaction move; not teleports or pushes), after the ordinary opportunity
   * attacks of that step. `provokes`: this move can provoke opportunity attacks from `h` (false when Disengaged). Called for every
   * holder, the mover included. Return true to stop the mover where it stands (speed reduced to 0, knocked down).
   */
  moveStep?(ctx: Ctx, s: CombatState, h: Combatant, mover: Combatant, from: Pos, to: Pos, provokes: boolean): boolean | void;
  // ---------------------------------------------------------------- added by the Cleric module
  /**
   * Cleric (Peace Domain, Protective Bond): `target` is about to take `amount` damage of `type` (before immunity, resistance and
   * temporary hit points). Return true when the holder's feature had another creature take it instead; the hook applies that damage
   * itself (with applyDamage) and the target takes none. Called for every holder; the first that returns true wins.
   */
  interceptDamage?(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, amount: number, type: string, info: DamageInfo): boolean;
  // ---------------------------------------------------------------- added for the Sorcerer (subclass/sorcerer.ts)
  /**
   * Sorcerer: the dice just rolled for a spell's damage or healing (one damage part, or the healing roll), before they are totalled.
   * Return the dice to keep: rerolled dice (Empowered Healing), or one more die appended (Spell Bombardment). Called for every holder,
   * each seeing the dice as left by the ones before it. A save spell rolls its damage once for every target (`target` absent then).
   */
  spellDice?(ctx: Ctx, s: CombatState, h: Combatant, caster: Combatant, spell: Spell, roll: SpellDiceRoll): number[] | void;
  /** Sorcerer: a d20 below this number counts as this number on a saving throw of `c` (Trance of Order). Called for every holder. */
  saveMinD20?(s: CombatState, h: Combatant, c: Combatant, ability: Ability, info: SaveInfo): number | void;
  /** Sorcerer: a d20 below this number counts as this number on an attack roll of `attacker` (Trance of Order). Called for every holder. */
  attackMinD20?(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): number | void;
  // ---------------------------------------------------------------- added for the Wizard (subclass/wizard.ts)
  /** Wizard: the d20 of an attack roll or saving throw, set before it is rolled (Portent; Illusory Self's automatic miss sets a 1).
   * Called for every holder before `roller` rolls; the first number returned is the d20 (no advantage or disadvantage, no Lucky). */
  presetD20?(ctx: Ctx, s: CombatState, h: Combatant, roller: Combatant, r: PresetRoll): number | undefined;
  /** Wizard: an attack about to be made against `target` is made against another creature instead (Instinctive Charm; Rogue: Misdirection, the holder paying its own reaction). Called for
   * every holder, only for an attack that is legal against `target`; return the new target (it must be a legal target too). */
  redirectAttack?(ctx: Ctx, s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): Combatant | undefined;
  /** Wizard, Warlock: damage cannot break the holder's concentration right now (Focused Conjuration, Grasping Tentacles). Own-only.
   * The hook logs why when it returns true. */
  keepConcentration?(ctx: Ctx, s: CombatState, h: Combatant, dmg: number): boolean;
  // ---------------------------------------------------------------- added for the Warlock subclasses (warlock.ts)
  /** Lowest natural d20 that is a critical hit on this attack roll, weapon or spell (Hexblade's Curse: 19 against the cursed
   * creature). Called for every holder; the lowest answer wins. Return nothing for no change. */
  critRange?(s: CombatState, h: Combatant, attacker: Combatant, target: Combatant, opt: AttackOption): number | void;
  /** Own-only: after the holder's own death saving throw; `success` for a roll of 10 or higher (Defy Death). */
  afterDeathSave?(ctx: Ctx, s: CombatState, h: Combatant, success: boolean, natural: number): void;
  // ---------------------------------------------------------------- added for the Rogue subclasses (rogue.ts)
  /**
   * Rogue, own-only: the holder's Sneak Attack (combat.ts sneakAttack) on a finesse or ranged weapon hit without disadvantage.
   * `allow`: it applies without advantage or an ally next to the target (Rakish Audacity, Insightful Fighting); `dice`: extra d6s
   * rolled with it (Eye for Weakness).
   */
  sneakAttack?(s: CombatState, h: Combatant, target: Combatant, opt: AttackOption, mode: "normal" | "advantage" | "disadvantage"): { allow?: boolean; dice?: number } | void;
  /** Rogue, own-only: right after the holder dealt its Sneak Attack damage to `target` (Wails from the Grave, Rend Mind, Sudden Strike). */
  afterSneakAttack?(ctx: Ctx, s: CombatState, h: Combatant, target: Combatant, opt: AttackOption, info: { crit: boolean; dealt: number }): void;
  /** Rogue, every holder: true keeps `enemy` from making an opportunity attack against `mover` (Fancy Footwork, Panache). */
  blocksOpportunity?(s: CombatState, h: Combatant, enemy: Combatant, mover: Combatant): boolean;
  /** Rogue, own-only: the holder's Stealth check to Hide has advantage (Supreme Sneak). */
  stealthAdvantage?(s: CombatState, h: Combatant): boolean;
  /** Rogue, own-only: the holder's check in a contest (grapple, escape) with `skill` has advantage (Elegant Maneuver; Paladin: Peerless
   * Athlete); may use the effect up. */
  checkAdvantage?(s: CombatState, h: Combatant, skill: string): boolean;
  // ---------------------------------------------------------------- added for the Paladin module (paladin.ts)
  /** Paladin: `c` is about to take one step of a willing move (moveTo, reactionMove) from `from` to `to`. Return a short reason to
   * stop it before that step, or undefined (Champion Challenge, Aura of Conquest's speed 0). Called for every holder. */
  moveBlocked?(s: CombatState, h: Combatant, c: Combatant, from: Pos, to: Pos): string | undefined;
  /** Paladin: added to any combatant's initiative roll, for every holder (Aura of the Sentinel reaches allies). */
  initiativeAura?(ctx: Ctx, s: CombatState, h: Combatant, c: Combatant): number;
  /** Paladin: `c` rolls its death saving throw with advantage (Exalted Champion's allies). Called for every holder. */
  deathSaveAdvantage?(s: CombatState, h: Combatant, c: Combatant): boolean;
}

/** Sorcerer: dice of a spell's damage part or healing roll (spellDice). */
export interface SpellDiceRoll { kind: "damage" | "healing"; rolls: readonly number[]; sides: number; target?: Combatant; type?: string }

export type SubclassModule = Record<string, SubclassHooks>;

/** A Bardic Inspiration die just rolled (inspirationUsed). Added for the Bard subclasses. */
export interface InspirationUse {
  /** The die ("d8"). */
  die: string;
  /** Id of the bard who gave it. */
  giver: string;
  /** The number rolled. */
  rolled: number;
  /** The roll succeeds now (the attack hits, the save succeeds). */
  success: boolean;
  roll: "attack" | "save";
  /** The attack's target (attack rolls only). */
  target?: Combatant;
}
/** Wizard: a roll about to be made, for `presetD20`. `mod` is the modifier known before the roll (an attack's to-hit bonus without
 * Bless or subclass bonuses; a save's full modifier). */
export type PresetRoll =
  | { kind: "attack"; target: Combatant; opt: AttackOption; mod: number }
  | { kind: "save"; ability: Ability; dc: number; mod: number; info: SaveInfo };
