# Notes: subclasses-tasha (Tasha's Cauldron of Everything)

30 subclasses extracted, all from the book's TOC (PDF p.4) and chapter 1
(PDF pp.14-79). Validate: `npx tsx tools/validate_unit.ts
data/subclasses/subclasses-tasha.json` -> 30 entries, 30 expected, 0 missing.

## Completeness cross-checks
- `expected` is parsed from the book's own Table of Contents (PDF p.4),
  independent of the entry parser; every canonical name matched there.
- Independent heuristic: 168 "Nth-level <subclass> feature" headings found
  in the scan ranges, each required to match a canonical feature.
  168 = 176 canonical features minus 8 entries with no level line
  (Tenets of Glory, Tenets of the Watchers, 6 rune sub-features), which are
  verified by direct text probe instead. No unaccounted headings.
- TOC lines that look subclass-ish but are NOT subclasses (correctly out of
  scope): "Beast Master Companions" (ranger companion-stat appendix, not a
  subclass), "Battle Master Builds" (fighter advice), "Artificer Infusions",
  "Fighting Style Options"/"Maneuver Options"/"Eldritch Invocation Options"
  (all optional-feature menus). The ranger "Primal Companion" (PDF p.62,
  Beast Master feature) is likewise a base-class feature, not a subclass.

## Table reconstructions (columns verified by cell coordinates where needed)
- Peace Domain spells (PDF p.33-34): row labels print only as "3rd/5th/9th";
  levels corrected to cleric 3/5/7/9 from spell levels (aid 2nd, beacon 3rd,
  aura of purity 4th, greater restoration 5th).
- Fathomless expanded spells (PDF p.73): rows are labeled by WARLOCK level
  (1st/2nd/3rd/4th/10th), not spell level (create or destroy water is 1st,
  gust of wind 2nd, lightning bolt 3rd, control water 4th, Evard's 4th);
  grantedSpells uses those warlock levels (incl. 10 for Evard's).
- Genie expanded spells (PDF p.74-76): the 5 kind columns (genie/dao/djinni/
  efreeti/marid) are unioned per warlock level (common + kind spells);
  9th-level "wish" is common to all kinds. Genie kind<->element mapping
  (dao/bludgeoning, djinni/thunder, efreeti/fire, marid/cold) folded into
  Genie's Vessel / Elemental Gift prose.
- Spores table (PDF p.37): "cloudki//" and Fathomless "passwa/I" are glyph
  damage for cloudkill / passwall; aliased in the parser.

## Other PDF artifacts handled (parser aliases + tolerant regexes)
- "Me/f's acid arrow", "1st-leve"/"6th-leve.l" level lines, "J8th-level" for
  18th (Telekinetic Master), "Ps10N1c SPELLS" heading, "Rune KniSht",
  "DEATH 'S FRIEND", split cell "create food and \nmeld into stone \nwater".

## Optional / variant class features (NOT entries here; separate agent)
Artificer: none labeled optional (new class: features + infusions + the 4
specialists above). Barbarian: Primal Knowledge (3rd), Instinctive Pounce
(7th). Bard: Additional Bard Spells, Magical Inspiration (2nd), Bardic
Versatility (4th). Cleric: Additional Cleric Spells, Harness Divine Power
(2nd), Cantrip Versatility (4th), Blessed Strikes (8th). Druid: Additional
Druid Spells, Wild Companion (2nd), Cantrip Versatility (4th). Fighter:
Fighting Style Options (1st), Martial Versatility (4th), Maneuver Options
and Battle Master Builds. Monk: Dedicated Weapon (2nd), Ki-Fueled Attack
(3rd), Quickened Healing (4th), Focused Aim (5th). Paladin: Additional
Paladin Spells, Fighting Style Options (2nd), Harness Divine Power (3rd),
Martial Versatility (4th). Ranger: Deft Explorer, Favored Foe,
Additional Ranger Spells, Fighting Style Options, Spellcasting Focus,
Primal Awareness (3rd), Martial Versatility (4th), Nature's Veil (10th),
Primal Companion (Beast Master). Rogue: Steady Aim (3rd). Sorcerer:
Additional Sorcerer Spells, Metamagic Options (Seeking, Transmuted),
Sorcerous Versatility (4th), Magical Guidance (5th). Warlock: Additional
Warlock Spells, Pact Boon Option - Pact of the Talisman (3rd), Eldritch
Versatility (4th), Eldritch Invocation Options. Wizard: Additional Wizard
Spells, Cantrip Formulas (3rd).
