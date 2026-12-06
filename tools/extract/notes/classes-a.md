# classes-a notes

## expected
Built from the Chapter 3 class list on PHB p.46 (12 classes) filtered to
this slice, cross-checked against the six class chapter headings on PDF
pages 47 (Barbarian), 52 (Bard), 57 (Cleric), 65 (Druid), 71 (Fighter),
77 (Monk). Independent check: `find_pages` for each class name is
non-empty (asserted in the parser). Expected = the 6 class names.

## High-level spell-slot cells truncated in the text layer
On PHB pp.54 (Bard), 58 (Cleric), 66 (Druid) the rightmost high-level
slot columns are missing from the text extraction (e.g. Bard L11 shows
`4 3 3 3 2`, Bard L20 shows `4 3 3 3 3 2 2`). Every visible cell agrees
with the standard full-caster progression, so `slotsByLevel` uses that
progression for all 20 levels (Bard cantrips 2/3/4, spells-known as
printed; Cleric cantrips 3/4/5; Druid cantrips 2/3/4).

## Levels with no base-class feature
Some levels grant only slots (Bard 7/11, Cleric 3/7/9/13/15, Druid
3/5/7/9/11/13/15/17). Their progression-table Features cell is "" and
no feature entry is emitted for them; subclass levels are still recorded
via `subclassLevel`/`subclassTitle` plus placeholder entries
(e.g. "Path feature") where the book table lists one.

## Subclass ranges excluded
Primal Paths (51), Bard Colleges lore/valor detail (55-56), Cleric domains
(60-64), Druid Circles detail (69-70), Fighter archetypes (74-76), Monk
traditions (81-82) belong to the subclass units and are not extracted
here.
