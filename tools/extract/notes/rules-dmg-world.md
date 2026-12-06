# rules-dmg-world notes

Status: validate exits 0; 173 entries, 173 expected names, 0 missing.

## How the unit is built
- SECTIONS in the parser give the overview entries. Plain-string summaries keep the 75-word limit.
- A summary in dict form can carry text, tables, also, tags and page, with a 350-word limit.
- Summary keys that are not in SECTIONS but have a "title" become extra entries.
- All authored tables added in this pass live in summaries/rules-dmg-world.json (dict entries). The tables already in the parser stay there.

## Fixes (checked on page images)
- Chamber Exits (p291): rows were wrong. Now: 1-3 0/0; 4-5 0/1; 6-8 1/1; 9-11 1/2; 12-13 2/2; 14-15 2/3; 16-17 3/3; 18 3/4; 19 4/5; 20 4/6.
- The Chamber table now has an "Exits Column" (Normal/Large) from the book's footnotes. Rows 1-12 and 16 use Normal; 13-15 and 17-20 use Large.
- Passage and Passage Width tables moved from Starting Area to Passages (p290). Stairs is now its own entry (p291).
- Dungeon: Maze 13-14 row restored in full: "...to keep the complex in working order" (p293).
- Potion Miscibility (p140): the rows were shifted by one result and 26-35 was a placeholder. All 8 rows were re-entered.
- Old summaries replaced because they were wrong:
  - Astral Plane: it claimed slow ageing and a cord that "snaps in legend".
  - Training: it described the p231 reward, not the p131 rule. That reward is now in Marks of Prestige.
- Appendix A now lives only in this unit; the duplicate in rules-dmg-run was removed.

## Added (tables checked on page images; die coverage machine-checked)
- App A Stocking a Dungeon (p292-301):
  - Chamber Purpose: all 10 tables.
  - Current Chamber State, Chamber Contents, Monsters and Motivations.
  - Random Dungeon Hazards, Random Obstacles.
  - Random Traps: trigger, severity, effects.
  - Random Tricks: objects, tricks.
  - Dungeon Dressing: 10 tables.
- Dungeon hazards (p105): Dungeon Hazards, Brown Mold, Green Slime, Webs, Yellow Mold.
- Wilderness (p109-112):
  - Weird Locales.
  - Weather: temperature, wind and precipitation, with the extreme cold/heat, strong wind and heavy precipitation rules.
  - High Altitude.
  - Wilderness Hazards: desecrated ground, frigid water, quicksand, razorvine, slippery ice, thin ice.
  - Foraging, Becoming Lost.
- Settlements (p112-114): Random Settlements (12 tables) and the Urban Encounters d12+d8 table.
- Traps (p121-123): Complex Traps (DMG) and Sample Traps.
  - The title "Complex Traps (DMG)" avoids shadowing the rules-xgte-tasha "Complex Traps" entry.
  - The game's floor.ts reads "Damage Severity by Level" and "Trap Save DCs". No new table name matches those patterns.
- Planes:
  - Astral Plane (color pools; p46-47), Psychic Wind (p47-48).
  - Ethereal Plane (curtains; p48-49), Ether Cyclones (p49).
  - Feywild Magic (memory loss, time warp; p50), Shadowfell Despair (p52).
  - Psychic Dissonance (p59), River Styx (p58).
  - Outer Plane Traits: every optional rule from Mount Celestia to Arcadia (p59-67; p64, p66 and p67 checked on the clean text layer).
  - Abyssal Corruption (p62).
- Villains (p94-96): scheme, methods (nested sub-rolls as Category/Sub-roll/Result rows) and weakness.
- Villainous Class Options: spell lists and Oathbreaker atonement (p96-97). The full subclasses are in data/subclasses.
- Between Adventures (p126-131):
  - Recurring Expenses (Maintenance Costs).
  - Carousing, Running a Business.
  - Selling Magic Items (both tables).
  - Sowing Rumors, Training (Training to Gain Levels).
- Treasure: Scroll Mishaps (p140), Special Features (4 tables; p141-143), Sentient Magic Items (4 tables plus conflict rules; p214, 216).
- Other Rewards (p227-232): Blessings, Charms, Marks of Prestige, Epic Boons (all 26).

## Older notes
- Trap damage table (DMG p. 121), verified from rendered image: 1st-4th 1d10/2d10/4d10; 5th-10th 2d10/4d10/10d10; 11th-16th 4d10/10d10/18d10; 17th-20th 10d10/18d10/24d10 (Setback/Dangerous/Deadly). Parser output matches.
- Known Worlds of the Material Plane is on p. 68 (sidebar of the Sigil page). p. 69 is the Part 2 art page; no text.
- Gate-town table (Outlands, p. 67) is not included as a table; the column layout is interleaved in the text layer.

## Still open
- Treasure Hoard and Individual Treasure tables (p133-139) and Magic Item Tables A-I were not re-checked in this pass.
- Elemental-plane details (p52-57) are lore only; no tables exist there.
- Title collisions that already existed with other units, where this unit wins because its file loads first alphabetically:
  - Carousing, Downtime Activities, Training, Urban Encounters (with rules-xgte-tasha).
  - Demiplanes, Inner/Outer/Other Planes, Planar Travel, The Far Realm (with rules-phb-play).
  - Random Encounters (with rules-setting-books).
