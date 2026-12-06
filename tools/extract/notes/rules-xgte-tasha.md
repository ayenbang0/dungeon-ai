# rules-xgte-tasha: status

Written: `data/rules/rules-xgte-tasha.json`, plus `tools/extract/rules-xgte-tasha.py` (re-runnable: `python3 tools/extract/rules-xgte-tasha.py`) and `tools/extract/summaries/rules-xgte-tasha.json` (own-words text, tags and hand tables keyed by entry id).

Validator: `data/rules/rules-xgte-tasha.json: 161 entries, 161 expected, 0 missing`. The 6 Tasha chapter 1 option sections listed under NOT DONE below were moved out of `expected` by the lead: rules-class-options.json covers them option by option.

## Counts

- 161 entries: 104 from XGtE and 57 from Tasha.
- 290 tables, 5,914 rows.
- `expected` holds every entry title plus 6 in-scope contents names that have no entry.

## Cross-checks (independent counts)

- **Contents pages.** I took 112 in-scope names from the two contents pages: XGtE p4, items 61-140 (Racial Feats left out), and Tasha p4, chapter 1 origin options, chapter 2 patrons, chapter 4 and Personalizing Spells. Every name has an entry or is on the NOT DONE list, except three chapter titles (Character Options, Group Patrons and Dungeon Master's Tools) and "Artificer" (a class). "Group Patrons" is covered by the "How Patrons Work" entry.
- **XGtE p62-74 (This Is Your Life).** The pages hold 54 all-caps headings followed by a die header line. I extracted 55 tables; the one extra is WAR, whose 3-letter title is shorter than the heading scan's length filter.
- **XGtE random encounters.** There are 42 "... ENCOUNTERS (LEVELS a-b)" headings on p93-113, and 42 tables were extracted.
  - Every table covers its die range exactly; the extractor fails otherwise.
  - Tiers are as printed: Grassland is 1-5 and 6-10 (checked on the p101 image), and Swamp and Underwater have a combined 11-20 table.
- **Tasha p84-190.** The pages hold 54 die-headed tables. 50 were extracted as roll tables, plus 4 grids (Proficiency Swaps, Spellcaster Roles, Monster Research, Spells as Natural Hazards).
  - Every in-scope die-headed table is extracted.
  - Left out, because they are magic-item tables from chapter 3 (items data): Extraplanar Reversal, Elemental Essence Shards, Souls of the Tarokka, Outer Essence Shards, and the Teeth of Dahlver-Nar table.
- **Tool tables.** There are 26 "Activity || DC" tables on XGtE p80-86, one per tool entry. They are matched in page order, and the run fails if the counts differ.

## Image-verified

Each item below was read on the page image and compared with the data.

**Hand tables (XGtE):**
- Solo Monster Challenge Rating.
- The four Multiple Monsters tables (p91).
- Monster Personality and Monster Relationships (p92).
- Quick Matchups.
- Magic Item Crafting Time and Cost.
- Magic Items Awarded by Rarity (p136).
- Trap Save DCs and Attack Bonuses, Damage Severity by Level and Spell Equivalent by Level (p117).
- Complex Trap Experience Awards (p119).

**Auto-extracted cells and tables:**
- Life Events by Age: row 01-20 has "1" life event. The OCR lost it; it is restored through CELL_FIX (p70).
- Childhood Home (p65).
- Magic Item Price: the uncommon row reads "1d6 × 100 gp".
- Loot Value: values 50 and 15.

**Entry text (spot checks):**
1. `tce-avalanches` (p170): 300/150/30 ft, initiative counts 10 and 0, 300 ft per move, DC 15 Strength save, 1d10.
2. `tce-sidekick-expert`, `-spellcaster`, `-warrior`: Ability Score Improvement levels.
   - Expert: 4/8/10/12/16/19.
   - Spellcaster: 4/8/12/16/18.
   - Warrior: 4/8/12/14/16/19.
   - Checked on images of p145 and p147.
3. `tce-patron-guild` (p95): 15 gp annual dues replacing 5 gp per month, rooms at 5 sp per day.
4. `tce-unearthly-roads` (p170): 21 miles per 1 mile. The OCR reads "2 1"; the image shows 21.
5. `xgte-origins`: the Childhood Home rows and the Family Lifestyle modifiers.
6. `xgte-random-encounters-a-world-of-possibilities` and the Grassland tier heading.

Tempest Effects (d6) was checked only by check_numbers, not against an image.

## Added in the coverage-fix pass

- **Magic Item Tables** (`xgte-magic-item-tables`, XGtE PDF pp.141-146). Nine tables, columns Item / Type / Attune?: Minor Items Common 52, Uncommon 39, Rare 25, Very Rare 16, Legendary 4; Major Items Uncommon 56, Rare 86, Very Rare 58, Legendary 42. Pages 141-145 are parsed from the text layer and repaired by MIT_NAMEFIX (split words, "+l" for "+1", "loun" for "Ioun" and similar). The p146 text layer is unreadable, so the end of Major Very Rare (14 rows) and all 42 rows of Major Legendary are typed from the page image (MIT_P146_VERY_RARE, MIT_P146_LEGENDARY in the parser).
- **Creating Additional Common Items** (`xgte-creating-additional-common-items`, p141). Own-words summary of the sidebar, no table.
- **Puzzle Handouts** (`tce-puzzle-handouts`, Tasha PDF p190). A 6-row hand table typed from the page image. It is in IMAGE_VERIFIED because its numbers are not in the text layer.
- **Character Names** (`xgte-character-names`, XGtE App B, PDF pp.176-193). 55 d100 tables of 50 rows each (01-02 to 99-00), from Dragonborn, Female to Spanish, Male. They are parsed from word positions. The run fails unless there are 55 tables, every table runs 01-02..99-00, every name passes a name-shape check, and every NAME_FIX entry is used. NAME_FIX holds 26 names whose OCR is wrong, each read on a zoomed page image (for example Balasar, Naïlo, Klytië, Cuauhtémoc, Hû'eu, Tenpenny).
- **tce-unraveling-magic.** One OCR slip ("sueceed") in its table is now fixed by WORDFIX ("succeed").

### Uncertain readings (page images, kept as read)
- Polynesian, Male 61-62 is printed "Kana'I" (p191). The last glyph could be a capital I or a lowercase l; the data keeps "Kana'I".
- Norse, Female 79-80 (p190) prints a glitched small-capital R: read as "Sigrunn".
- Halfling, Family 79-80 (p180) has a stray glyph between n and p: read as "Tenpenny".

## NOT DONE (kept in `expected`, no entry)

- **Optional Class Features, Artificer Infusions, Maneuver Options, Battle Master Builds, Beast Master Companions, Eldritch Invocation Options** (Tasha chapter 1). The individual options now live in another worker's unit, data/rules/rules-class-options.json (131 entries, for example Primal Companion, Replicate Magic Item, Superior Technique and the Tasha invocations). That unit does not use these 6 section titles. Whether to drop these names from this unit's `expected` or add 6 overview entries here is a lead decision; nothing was removed.

## Partial, simplified or uncertain

- **Sidekicks.** The per-level class tables (proficiency bonus, spell slots, cantrips and spells known) are not reproduced. The features are summarized by level.
- **Juvenile mimic.** The stat block (Mimic Colonies) is not reproduced.
- **Puzzles.**
  - Each puzzle entry gives its difficulty and premise only.
  - Solutions, hint checks and customization notes are not summarized; the entries say so.
  - The difficulty for each puzzle comes from the line after its heading.
- **Group patrons.**
  - The staff sections (Academy Factotums, Ancient Being Operatives, Aristocrat Retainers, Criminal Syndicate Members, Guild Representatives, Military Force Envoys, Religious Order Members) are not summarized. They are not die tables.
  - Military Force has no Quests table among the extracted tables; its quest section was not checked.
  - The Academy "Training" perk text is cut after "half the normal cost". A further sentence beginning "In addition, you can gai..." was not read.
- **Supernatural region triggers.** These are summarized "for example" from the lines I read. They are not complete lists.
- **Custom Lineage** (Tasha p8) is already in data/races/races-ravnica-eberron-tasha.json. It is mentioned in the Customizing Your Origin entry, not duplicated.
- **OCR text.** Auto-extracted table text is verbatim OCR repaired by WORDFIX rules. A scan for typical OCR debris (stray glyphs, split words, "1"/"l" swaps, footer text) finds no remaining hits except true words ("iron ore", contractions). Not every row was compared with an image.
- **Downtime complication tables.** A trailing "*" marks complications that might involve a rival, as the footnote "*Might involve a rival" on p132 shows. One OCR "/'" was normalized to ".*".
- **Earlier summaries.** The XGtE chapter 2 summaries (simultaneous effects through common magic items) were written in an earlier session of this task. Unverified claims were removed then, but this session did not re-read them line by line.
- **Out of scope.** XGtE chapter 1 "Racial Feats" and "Learning Beast Shapes" belong to feats and classes.
