# classes-b notes

## Artificer source
Wayfinder's Guide to Eberron has NO Artificer class text: the only hit for
"Artificer" is a passing mention on PDF p.123 ("A Cannith artificer ...").
The full class (table + features + infusions) was extracted from
Tasha's Cauldron of Everything, PDF pp.10-16 (chapter-open heading
"ARTIFICER" on p.10, class table on p.11). `books` lists all three books;
the Artificer entry's `source` points at Tasha's.

## Table extraction gaps (filled from standard progression, cross-checked)
- Paladin table (PHB p.84): raw blocks truncate the 4th/5th-level slot
  columns for most rows (bbox ends at x=449 while the header runs to 518).
  Filled with the standard half-caster progression; visible cells
  (2nd:2, 5th:4/2, 7th:4/3, 9th:4/3/2, 11th:4/3/3) all agree.
- Artificer table (TCE p.11): rows 13/14/17/18 drop a trailing single
  4th-level slot ("1") the same way (13th shows `4 3 4 3 3`, 14th `5 4 4 3 3`).
  Filled per the half-caster pattern; rows ending in 2 (15/16/19/20) and all
  infusions/infused-items/cantrips columns are fully present in raw and agree.
- Rogue (PHB p.96), Sorcerer (p.101), Wizard (p.114), Ranger (p.91),
  Warlock (pp.107-108) tables are fully present in raw and match the output.

## Warlock pact slots
`spellcasting.slotsByLevel` rows are `[slot count, slot level]` pairs
(e.g. level 11 = `[3,5]`), not per-spell-level arrays, since pact slots are a
single level. Schema type (array of int arrays) still holds.

## Word-count overflow
Eldritch Invocations feature text exceeds the ~60-word cap to keep the complete list of the 32 PHB
invocations (PDF pp.111-112, checked against the headings). Infuse Item lists all 16 Tasha's
infusions (PDF pp.21-24; the old text said "fourteen" and missed Arcane Propulsion Armor and Helm of
Awareness). Each invocation, Metamagic option and infusion is also its own entry in
data/rules/rules-class-options.json.

## expected derivation
`expected` = the 7 slice names filtered by presence of the book's own
chapter-opening big heading (size>=12 block): PHB pp.83/90/95/100/106/113,
TCE p.10. All 7 found. Independent count check: 7 "Hit Dice" lines across
PHB pp.83-120 + TCE pp.10-16 (after OCR fixes dS->d8, Diee->Dice, Hil->Hit).

## Fix pass (class tables re-checked against page images)
- Tables compared with rendered images: PHB PDF pp.84 Paladin, 91 Ranger, 96 Rogue, 101 Sorcerer,
  107 Warlock, 114 Wizard, and Tasha p.11 Artificer. All slot, cantrip, spells-known, sorcery-point,
  invocation and infusion numbers matched.
- Sorcerer: the table rows for 5th and 6th level were swapped in the parser (5th had "Sorcerous
  Origin feature"); now 5th is empty and 6th is "Sorcerous Origin feature" (PHB p.101 image).
- Added the feature entries the tables list but the data lacked: Paladin Sacred Oath feature 7/15/20
  and Aura improvements 18; Ranger Favored Enemy and Natural Explorer improvements 6, Ranger Archetype
  feature 7/11/15, Natural Explorer improvement 10, Favored Enemy improvement 14; Rogue Roguish
  Archetype feature 9/13/17; Sorcerer Sorcerous Origin feature 6/14/18, Metamagic 10/17; Warlock
  Otherworldly Patron feature 6/10/14, Mystic Arcanum (7th/8th/9th level) at 13/15/17; Wizard Arcane
  Tradition feature 6/10/14; Artificer Artificer Specialist feature 5/9/15.
- Wizard 20th-level table cell reads "Signature Spell" as printed (the feature heading is "Signature
  Spells"). Ranger 1st-level Spells Known cell is "—".
- Empty table cells ("" / "0") are written as "—"; the parser asserts (check_table_features) that every
  name in a table's Features cell has a feature entry at that level.
- Artificer features and infusions re-read on Tasha PDF pp.12-15 and 21-24 (task 2): Infuse Item text
  rewritten (16 infusions, infusing rules); infusion mechanics are in rules-class-options, checked
  against the page text and, for the Homunculus stat block and Replicable Items tables, page images.
