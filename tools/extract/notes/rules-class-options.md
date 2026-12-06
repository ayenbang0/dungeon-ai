# rules-class-options notes

Status: done. 131 entries, 131 expected, validator clean.

## Contents (PDF pages)
- Eldritch Invocations, 54: PHB pp.111-112 (32), XGtE pp.57-58 (14), Tasha pp.71-72 (8). Tag
  `eldritch-invocation`.
- Metamagic options, 10: PHB p.103 (8), Tasha p.67 (Seeking Spell, Transmuted Spell). Tag `metamagic`.
- Tasha fighting style options, 7 (fighter pp.42-43; the paladin p.53-54 and ranger p.58 reprints
  are `also` sources). Tag `fighting-style` plus the classes that may take each style.
- Tasha maneuver options, 7 (p.43). Tag `maneuver`.
- Tasha optional class features, 36, one per class feature (pp.25-77), plus Pact of the Talisman (p.71)
  and the Beast Master's Primal Companion (p.62). Tag `optional-class-feature` plus the class.
  Features that two or three classes share get the class in the title: Harness Divine Power
  (Cleric/Paladin), Cantrip Versatility (Cleric/Druid), Martial Versatility (Fighter/Paladin/Ranger),
  Spellcasting Focus (Ranger).
- Artificer infusions, 16 (Tasha pp.21-24), with the Homunculus Servant stat block and the four
  Replicable Items tables. Tag `artificer-infusion`.

Not here on purpose: PHB Battle Master maneuvers (level-3 features of Battle Master in
subclasses-phb), PHB fighting styles (Fighting Style feature texts in classes-a/b and
src/engine/featureRules.ts), PHB pact boons (classes-b Pact Boon feature).

## Overlap with rules-xgte-tasha (another worker's unit)
Its `expected` list carries "Eldritch Invocation Options", "Maneuver Options", "Optional Class
Features", "Artificer Infusions" and "Beast Master Companions" with no entries. This unit now holds
that content option by option, under the options' own names (no title clashes with any other rules
unit, checked). The owner of rules-xgte-tasha should drop those names from its `expected` or point
them here, rather than add duplicate entries.

## Schema
RuleSection has no field for a prerequisite or a cost, so they open the text: "Prerequisite: 7th level
(warlock). ..." and "Cost: 2 sorcery points. ...". Schema change I would want (not made): optional
`prerequisites: string[]` and `cost: string` on RuleSection, or a dedicated ClassOption schema
{name, kind: invocation|metamagic|maneuver|fighting-style|infusion|optional-feature, className,
level, prerequisites, cost, text}. PHB level prerequisites are warlock levels (XGtE p.57 says so for
its own list; Tasha writes "Nth-level warlock").

## Checks the parser runs (any failure stops it)
1. Each title (without a "(Class)" qualifier) is found in its page's text; HEADING_OCR covers
   "Qu1cK Toss" (Quick Toss) and "UICKENED HEALING" (Quickened Healing; the drop-cap Q is missing).
2. Every digit in an entry's text and tables occurs in the OCR text of its page, the next page or an
   `also` page (OCR repairs: ld8/ldlO -> 1d8/1d10, "]TH" -> 7th, "1 3" -> 13).
3. Metamagic costs: the number after "spend ... sorcery point" following the option's heading on the
   page must equal the "Cost:" in the text (Twinned: "a number of" = spell level).
4. Coverage, which gives `expected`: on every page listed in PAGES, every heading-size line in capitals
   must belong to an entry title on that page, unless IGNORE lists it (other content on the page, with
   reasons in the parser). Tested by dropping entries one at a time (Witch Sight, Quick Toss,
   Quickened Healing, Mind Sharpener, Subtle Spell, Ascendant Step): each drop failed the run.
   Wrong numbers (Devil's Sight 130 ft, Homunculus fly 35, Favored Foe 1d12, Heightened cost 4) also
   failed the run.
5. Spell names in the added-spell tables are looked up in data/spells (warning only); all found.

## Independent counts
- PHB invocations: 32 headings on pp.111-112 (the classes-b Eldritch Invocations feature lists the same
  32). XGtE: 14 headings after "ELDRITCH INVOCATIONS" on pp.57-58. Tasha: 8 after "ELDRITCH INVOCATION
  OPTIONS" on pp.71-72.
- Metamagic: 8 headings on PHB p.103 (Careful, Distant, Empowered, Extended, Heightened, Quickened,
  Subtle, Twinned) and 2 on Tasha p.67.
- Infusions: 16 headings on Tasha pp.21-24 (matches the Infuse Item feature).

## Checked against page images (raw/_img/clsw-*.png)
- All eight Tasha added-spell lists (bard p.28, cleric p.31, druid p.36, paladin p.53, ranger p.58,
  sorcerer p.66, warlock p.71, wizard p.76 with schools).
- Primal Companion stat blocks (p.62), Homunculus Servant stat block (p.23), the four Replicable Items
  tables with attunement (p.24).
Spot-checked field by field against the page text: Tomb of Levistus, Eldritch Smite, Book of Ancient
Secrets, Twinned Spell, Superior Technique, Bait and Switch, Deft Explorer, Harness Divine Power
(Cleric: 2nd/6th/18th; Paladin: 3rd/7th/15th), Radiant Weapon, Arcane Propulsion Armor.

## Representation
- Added-spell tables mark Tasha's new spells "(new)" (the book's asterisk) and keep "(ritual)" tags;
  wizard schools are in brackets.
- Primal Companion's three beasts are one table (AC, HP, speed, ability scores, trait, attack); shared
  lines (darkvision 60 ft., passive Perception 12, languages, Primal Bond) are in the text.
