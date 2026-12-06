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

## Data-fix pass (classes, stats and mechanics audit)
- Classes: all 74 entries compared with `phb_class_lists.PHB_LISTS`, which was checked line by line against the
  rendered PHB class-list pages (raw/_img/sf-phb-208..212-L/R.png). 0 mismatches; levels also agree with the list runs.
- Stats: level, school, casting time, range, components, duration, concentration and ritual of all 74 compared with
  each heading and stat block (pp.257-273): 0 mismatches beyond OCR noise.
- Mechanics fixed (5), in summaries/spells-phb-m-r.json "mechanics":
  - Poison Spray p267, Produce Flame p270, Ray of Frost p272: `cantripTiers` held four values including the base die.
    The engine reads the list as the totals at character levels 5/11/17, so it is now exactly three:
    [2d12, 3d12, 4d12] / [2d8, 3d8, 4d8] / [2d8, 3d8, 4d8] (each page: "5th level (2dX), 11th level (3dX), 17th level (4dX)").
  - Prismatic Spray p268: a creature is hit by ONE ray picked by a d8, not all five. damage is now a single
    10d6 of type "fire, acid, lightning, poison, or cold (by ray)" (the engine rolled 50d6 before). The indigo
    (restrained, then petrified) and violet (blinded, then banished) rays are random alternatives with their own
    saves, so `conditions` was dropped (the engine would have imposed "restrained" on every failed save); both stay in
    the summary.
  - Prismatic Wall p268: same treatment, 10d6 "fire, acid, lightning, poison, or cold (by layer)"; the
    approach-blindness Con save and the indigo/violet layers are in the summary, `conditions` dropped.
- Mechanics convention (same in all four spell units of this pass): `damage` = parts dealt together by the cast's own
  attack or listed save; mutually exclusive alternatives collapse to one part with a descriptive type; damage on a later
  trigger or a different save goes to the summary; `conditions` only real conditions the spell imposes.
- Reviewed and left as is: Meld into Stone (no save/attack, values as printed), Melf's Acid Arrow, Phantasmal Killer,
  Power Word Stun, Magic Circle.
