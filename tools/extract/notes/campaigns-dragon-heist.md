# campaigns-dragon-heist

Status: data/campaigns/campaigns-dragon-heist.json written by `python3 tools/extract/campaigns-dragon-heist.py`
(run from the repo root) and validated: `1 entries, 26 expected, 0 missing`. Uncertain items and gaps are listed below.

## Sources and method
- Book: `sources/Campaigns/D&D 5E - Waterdeep - Dragon Heist.pdf`, raw text in `raw/waterdeep-dragon-heist/pages.jsonl`.
  Pages in the data are 1-based PDF pages. PDF page = printed page + 1. This was checked against the
  contents headings in the raw text: 86 of the 89 contents lines are found on PDF page printed+1, or on the next page.
  The parser lists the three it misses. In each case the heading is OCR-garbled or set as title art:
  "N1M's SECRET" (p47), "Dragon Season" (chapter title art on p58) and "Voto's Waterdeep Enchiridion" (p164).
- The earlier memory-based summaries were discarded. All text in tools/extract/summaries/campaigns-dragon-heist.json was
  written from the raw text, using page images wherever the two-column text was garbled (tables, contents, rosters).
- `expected` comes from the contents page (PDF p4), transcribed from the page image.
  - Expected names: campaign title + 25 chapter titles.
  - The 25 chapters are the contents' top-level parts (Pronunciation Guide, Introduction, Ch. 1-9, App. A-C), plus the
    ten chapter 4 encounters and the Vault of Dragons as their own chapters.
  - Every other contents line is mapped in the parser (CONTENTS) to the chapter that covers it.
- Each chapter 4 season variant is its own encounter id (`enc<N>-<name>-<season>`).
- Where the book gives a dice roll for a number of creatures, the roll is kept in the summary text and is never used as a
  `count`. Examples: 2d6 Watch veterans when digging under the Kolat Towers force field; 1d4 carnies.

## Independent cross-check
- The parser counts the chapter 4 season headings straight from pages.jsonl. It looks for a block that starts with
  "<ENCOUNTER>: <SEASON>" after whitespace is removed, with font size > 9.
- It finds 32, which match the 32 season encounter ids one to one, page for page. A mismatch is a hard error.
- Variants that don't exist in the book are absent, as printed:
  - Mistshore summer
  - Street Chase autumn
  - Mausoleum autumn
  - Rooftop Chase spring
  - Theater summer
  - Courthouse spring and winter
  - Cellar Complex winter
  - (Alley, Old Tower and Converted Windmill have all four seasons.)
- Totals: 141 encounters, 286 locations, 199 NPC entries, 4 villains, 4 endings.

## Spot-checks against page images (field by field)
- p63 alley spring/summer
- p67 Mistshore spring
- p73 Rooftop Chase Complications d20 table, plus rooftop autumn and winter
- p80 Old Tower autumn and winter
- p87 cellar autumn Xanathar Guild roster
- p90 Painting Subjects d12
- p97-98 Aurinax and Leaving the Vault (all four villains)
- p103-105 X6 arena occupants and X7 cell occupants
- p122 C10 kitchen (ten flying-sword knives, six chefs)
- p143 gnome engineer name: "Breena Bafflestone" (the OCR reads "Baffiestone")
- p157 K20-K22 (flying books, spectator + 4 flying snakes, chest 1)
- p177 Major Temples table
- p187-189 city celebrations calendar
- p223 The Code Legal (all fines are gp)

Raw-text re-checks in the final pass:
- Mistshore winter (p68-69)
- Mausoleum winter (p71-72)
- Theater winter (p77)
- Old Tower spring and summer (p79)
- Cellar Complex spring (p86)
- Converted Windmill summer (p89)
- Adventure Conclusion (p98-99)

## Corrections made in the final pass (errors found by re-checking)
- Mistshore winter: the summary said the stone had gone with Yevette. In the book, Agorn gave it to Amath Sercent; the
  driver Rowan Evenwood knows Amath went to Yellowspire.
- Cellar Complex spring: kenku count raised from 4 to 5 (three in B7, one in B8, one fleeing with the stone).
- Monster names normalised to stat-block names: "apprentice wizard" (Grum'shar), "mind flayer" (Nihiloor),
  "drow gunslinger" (Soluun), "martial arts adept", "poltergeist".
- Courthouse summer has two veteran groups in the book: 12 arresting Watch plus 2 garrison veterans. They are stored as
  one entry, veteran 14; the summary keeps both groups.

## Uncertain / not done
- Random urban encounter tables: the book has none. The street chases send the DM to the DMG's Urban Chase
  Complications table, which the book does not reprint.
- The dice tables the book does print are transcribed exactly:
  - Rooftop Chase Complications d20
  - Store goods d20 (alley)
  - Old Tower Treasure d4
  - Painting Subjects d12
  - Vault Keys d6
  - Xanathar's, Ammalia's and Victoro's location d100
- App. C "Key to the Yawning Portal": the list of about 80 numbered figures is NOT transcribed. Only what the handout is
  for is stated.
- App. B is referenced by name only, as the assignment asks; the stat blocks themselves belong to the monsters unit.
  - Some encounters name App. B blocks, e.g. "Manshoon simulacrum", "Urstul Floxin", "Ahmaergo"; the monsters unit
    must contain them.
  - Grum'shar has no App. B entry and was not listed there.
- Non-hostile creatures present at an encounter are not in its `monsters` list. Examples:
  - Remallia at the winter theater
  - Losser Mirklav cowering in the cellar
  - Shan Chien (shackled captive)
  - the ghost Malkolm Brizzenbright
  - Wishes the faerie dragon
  - Samara Strongbones in the arena
- At the winter Mausoleum, the treant's "two nearby trees" (Animate Trees) are not counted as monsters, since the book
  gives no separate stat block or count beyond "two trees". This is noted only in the summary.
- The book's own inconsistencies are kept as printed:
  - The Major Temples table lists the Tower of Luck in the Castle Ward and Selune's temple as the "Tower of the Moon".
    Volo's prose describes the Tower of Luck under the Sea Ward and calls Selune's temple the "House of the Moon".
  - The Code Legal lists "using magic to influence an official without consent" under both sections I and II.
- (Resolved in the fix pass, see below.) The season encounters that had not been re-checked are now checked.
- Chapter 1-3 and 5-8 location and NPC details were written from the raw text. They were image-checked only at the pages
  listed above.

## Fix pass: remaining season encounters re-checked against the raw text
Every field (creatures and counts, DCs, treasure, page, location, summary facts) was compared with the book:
- Street Chase spring and summer (p69), winter (p70)
- Mausoleum spring (p70-71), summer (p71)
- Theater spring (p75-76), autumn (p76-77)
- Courthouse summer (p82-83), autumn (p83-84)
- Cellar Complex summer (p86-87)
- Converted Windmill spring (p89)

All counts, DCs, treasure and pages matched. One summary was incomplete and was fixed in the summaries file (not by a
manual JSON edit): Theater spring now states that Wishes the faerie dragon demands a share of at least 5,000 gp and
tips off the City Watch if refused.

Conditional creatures stay out of the counts and appear only in summaries:
- the second kenku (Street Chase spring)
- the imp in raven form (Street Chase summer)
- Wishes the faerie dragon (Theater spring)
- Fenerus Stormcastle (Courthouse autumn)

Mausoleum summer, Theater spring and Courthouse autumn have no monsters because the book gives no fight there.

status.py lists this unit as TODO with "missing=25". That flag is false:
- status.py matches the expected names only against top-level entry titles.
- Campaign units list chapter titles as expected names.
- validate_unit.ts checks the chapter titles too, and reports 0 missing.

