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
- Fathomless expanded spells (PDF p.73): the table is printed by spell level (1st-5th); grantedSpells
  stores the warlock class level at which each spell level opens (1/3/5/7/9), like every subclass unit,
  plus Evard's black tentacles at warlock level 10 (Grasping Tentacles, always prepared).
- Genie expanded spells (PDF p.74, image-checked): grantedSpells holds ONLY the common column (detect evil
  and good, phantasmal force, create food and water, phantasmal killer, creation; wish at warlock level 17).
  The per-kind spells (Dao, Djinni, Efreeti, Marid) are a choice, which grantedSpells ({level, spells})
  cannot express, so they are written out in the "Expanded Spell List" feature text and kept in the
  parser's GENIE_KIND_SPELLS (each spell asserted present in the page text). Schema change wanted: an
  optional `option` string on grantedSpells items (e.g. {"level":1,"option":"Dao","spells":["sanctuary"]})
  for Genie kinds and Circle of the Land terrains. (data/spells/subclass-spells.json, another unit,
  already splits them per kind.) Genie kind<->element mapping (dao/bludgeoning, djinni/thunder,
  efreeti/fire, marid/cold) is in the same text and in Genie's Vessel / Elemental Gift prose.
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

## Fix pass
- Granted spells of every Tasha subclass with a spell table were compared with page images: Aberrant
  Mind, Armorer, Clockwork Soul, Oath of Glory, Order Domain, Fathomless, Peace Domain, Genie (all match);
  Circle of Stars (guidance, guiding bolt) and Spores/Wildfire checked against the page text.
- Feature levels of all Tasha subclasses were checked against the "Nth-level <Subclass> feature" lines;
  no mismatch.
- Circle of Spores and Order Domain also appear in subclasses-setting-books (GGR originals) and
  Bladesinging there too (SCAG): reprints in two books, both units keep their own entry; the
  catalog keeps the first and lists the other as a duplicate. Not changed (pre-existing).
