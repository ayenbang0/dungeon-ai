# spells-phb-m-r: COMPLETE (74 / 74)

Unit: `data/spells/spells-phb-m-r.json`. Parser: `tools/extract/spells-phb-m-r.py`. Text: `tools/extract/summaries/spells-phb-m-r.json`.
Source: Player's Handbook chapter 11, PDF pages 257-273 (Mage Armor .. Rope Trick).

## Counts
- entries 74, expected 74 (every PHB class-list name starting M-R, from `phb_class_lists.py`), 0 missing.
- Independent count: 74 "Casting Time:" blocks between the MAGE ARMOR and SACRED FLAME titles (pp.257-273).
- Validator: `data/spells/spells-phb-m-r.json: 74 entries, 74 expected, 0 missing` (exit 0).

## How it is built
- Stat fields (level, school, casting time, range, components, duration, concentration, ritual) are authored in the
  summaries file after reading every description, and the parser re-parses every stat block from the text layer and
  compares field by field (`compare()`); any mismatch stops the run. Material text is compared after an OCR fold
  (`ocr_fold`: "ar"->"or", "doak"->"cloak", glyph swaps 1/i/t->l, c->e, 0->o, 5->s ...). All 74 agree.
- `classes` = the PHB chapter 11 class lists only (same convention as the other spells-phb-* units). Later-book
  additions (XGtE, Tasha, EEPC, SCAG, Artificer) are in `data/spells/class-lists.json`, which the engine uses first.
- `source.page` = PDF page of the spell's title.
- Summaries, higher-level text and mechanics are condensed in my own words from the page text.

## Fixes made in this pass (the earlier parser did not run)
- Mage Armor and Mage Hand were skipped (slice started too late); Rope Trick's text ran into Sacred Flame.
- Faithful Hound school: OCR "eorijuration" was mapped to abjuration; the page says conjuration.
- Stat parsing: "5" printed for S in components, "actioo" for action.
- Summaries corrected after re-reading: Rary's Telepathic Bond (no touch), Resurrection (taxing, not ageing),
  Protection from Evil and Good, Prismatic Wall (Con save / blinded layer), Poison Spray, Produce Flame, Ray of Frost
  (cantrip scaling added). Mechanics added or fixed: Meld into Stone (6d6 / 50 bludgeoning), Regenerate (4d8+15),
  Prismatic Wall, Plane Shift, Magic Jar, Magic Circle, Modify Memory, Otto's Irresistible Dance (Wis save only),
  Plant Growth, Purify Food and Drink, Reverse Gravity, Mass Suggestion, Otiluke's Resilient Sphere.

## Spot-checked field by field against the page images/text
Magic Missile (p258), Meteor Swarm (p260), Moonbeam (p262), Mordenkainen's Faithful Hound (p262), Prismatic Wall
(p268), Raise Dead (p271), Rary's Telepathic Bond (p271), Resurrection (p273). All stat fields of all 74 are also
compared programmatically on every run.

## Caveats
- Faithful Hound `mechanics.attack = "melee"` describes the hound's bite (4d8 piercing), not the caster's attack.
- Magic Missile `scaling` is empty: it adds darts per slot level, not dice.
- Meteor Swarm area is recorded as "four 40-foot-radius spheres" (each sphere's radius).
