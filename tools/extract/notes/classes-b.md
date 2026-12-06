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
Eldritch Invocations feature text (~78 words) exceeds the ~60-word cap to
preserve the complete 21-invocation PHB list. Infuse Item (~55 words) lists
all 14 Tasha's infusions for the same reason.

## expected derivation
`expected` = the 7 slice names filtered by presence of the book's own
chapter-opening big heading (size>=12 block): PHB pp.83/90/95/100/106/113,
TCE p.10. All 7 found. Independent count check: 7 "Hit Dice" lines across
PHB pp.83-120 + TCE pp.10-16 (after OCR fixes dS->d8, Diee->Dice, Hil->Hit).
