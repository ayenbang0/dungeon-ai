# campaigns-tyranny notes

Rebuilt from the book text, episode by episode. This replaces the earlier
templated version, which had 3 locations and 3 encounters per episode and
failed the audit's spot checks.

## Method
- Each episode was read in full, from its header page to the next episode.
- Locations, encounters, NPCs, quests and key items were written per episode,
  in the summaries file `summaries/campaigns-tyranny.json`.
- Free text is condensed in our own words. Creature names, counts, DCs, damage
  and treasure are copied exactly from the page.
- Every encounter creature name and every monsterStatBlock resolves against
  `data/monsters` (117 distinct names, all OK). Stand-ins are used only where
  the book itself says to use those statistics:
  - Red Wizards are `mage`.
  - Scrags and ice trolls are `troll`.
  - Sled dogs are `wolf`.
  - The garden flowers in Xonthal's Tower are `otyugh`.
  - Chuth is an `adult green dragon` (p51).
  - Arauthator is an `adult white dragon` (p37).
  - Lennithon is an `adult blue dragon` (p75).
- `campaigns-tyranny.py` keeps its chapter-page and TOC checks and now also
  runs `cross_check()` against the raw pages. It fails loudly on any gap:
  1. Every encounter creature name, or its plural, appears on the encounter's
     page (plus or minus one) or elsewhere in the episode.
  2. Every location and encounter page lies inside its episode's page span.
     The Council chapter starts at p5 so that it can hold the RoT
     introduction.
  3. Heading census: every keyed area heading (a bold or large block starting
     with a key like `12.` or `1A,`) in the episode span has a location
     carrying that key.
  A negative test confirmed that the checks catch gaps: removing area 3 from
  the Neronvain episode, or adding a fake creature, makes the run fail.
- Re-running the parser reproduces the same output byte for byte.
- Episodes 3 and 4 of Rise ("Death to the Wyrmspeakers", p39) stay as two
  chapters, Varram at p39 and Neronvain at p49, as before.

## Counts (locations / encounters / NPCs / quests / key items)
- Hoard of the Dragon Queen: 8 villains, 3 endings.
  | Episode | Locations | Encounters | NPCs | Quests | Key items |
  |---|---|---|---|---|---|
  | Greenest in Flames | 6 | 18 | 9 | 8 | 0 |
  | Raiders' Camp | 7 | 5 | 5 | 2 | 1 |
  | Dragon Hatchery | 16 | 21 | 5 | 2 | 2 |
  | On the Road | 9 | 6 | 27 | 3 | 1 |
  | Construction Ahead | 11 | 11 | 6 | 1 | 2 |
  | Castle Naerytar | 72 | 41 | 8 | 2 | 4 |
  | Hunting Lodge | 24 | 8 | 8 | 2 | 3 |
  | Castle in the Clouds | 28 | 24 | 11 | 3 | 4 |
- The Rise of Tiamat: 11 villains, 2 endings.
  | Episode | Locations | Encounters | NPCs | Quests | Key items |
  |---|---|---|---|---|---|
  | Council of Waterdeep (with the intro) | 4 | 5 | 19 | 8 | 3 |
  | The Sea of Moving Ice | 25 | 17 | 9 | 2 | 3 |
  | Varram the White | 24 | 17 | 5 | 2 | 2 |
  | Neronvain the Green | 14 | 11 | 7 | 2 | 2 |
  | The Cult Strikes Back | 3 | 3 | 0 | 1 | 0 |
  | Metallic Dragons, Arise | 2 | 0 | 5 | 1 | 1 |
  | Xonthal's Tower | 24 | 15 | 5 | 2 | 3 |
  | Mission to Thay | 4 | 1 | 4 | 1 | 2 |
  | Tiamat's Return | 31 | 17 | 5 | 3 | 3 |
- Totals: 304 locations, 220 encounters, 138 NPCs.

## Conventions
- **Dice and per-character counts.** `monsters[].count` must be a positive
  integer, so creatures whose count is dice (for example 1d4+1) or scaled to
  the party (for example "three lizardfolk for every two characters", "one
  cultist plus one guard per character") are left out of `monsters`. The exact
  wording goes in the encounter summary.
- **Empty monster lists.** 18 encounters have empty `monsters`. They are:
  - the dice and party-scaled encounters above;
  - the 3 Cult Strikes Back attacks, which give only an XP menu with no
    counts, so the menu is in the summary;
  - a few hazards or unguarded rooms.
- **Random-encounter tables** are one encounter per table row, titled with the
  roll (for example "d20 roll 15").
- **The RoT introduction** (villains, allies, additional encounters, pp5-18) is
  folded into the Council of Waterdeep chapter:
  - The five additional encounters on pp7-8 are kept at their own pages.
  - The allies' pledged resources (pp12-18) are on the NPCs.
  - Fallen Hero (Cylanestriel) and Death at the Council (succubus, Field Ward)
    are included.
  No chapters were added, because `src/game/explore.ts` maps floors to
  chapters by index.
- **Council scorecard (App C).** The scoring rules on p24 are recorded as a
  Council plotBeat:
  - Each faction has a column.
  - Marks are + (+1), - (-1), +/+ (+2) and -/- (-2).
  - Asterisked HotDQ events count as happened if HotDQ wasn't played.
  - Three rows mark only the affected factions.
  - Sir Isteval and Laeral Silverhand give a respect bonus.
  - Neverember is easier to sway and Connerad harder.
  The grid itself on pp97-98 is an image with no text layer, and p95 has only
  the heading. So the per-faction icons and the "Score Needed For Support"
  values could not be read and are not included.
- **Episode level ranges.** HotDQ states a level for each episode. RoT gives
  levels only for the start (p5, 8th level) and the finale (p79, 14th or 15th
  level); the episodes in between level up by milestone (p7), so they have no
  levelRange.

## PDF pages read and checked
- HotDQ: 7-13, 14-20, 21-28, 29-39, 40-43, 44-62, 63-72, 73-87; App A p88.
- RoT: 5-18 (intro), 19-24, 25-38, 39-48, 49-54, 55-58, 59-62, 63-75, 76-78,
  79-89; App C 95-98.
- Field-by-field spot checks (all match the page):
  1. RoT Forest Ambush, p51: 3 ettercaps and 7 giant spiders. The rest flee
     after two ettercaps or five spiders are slain. This was the audit's
     failed check: "4 on p49" was wrong.
  2. RoT Varram's Bearded Devils, area 10, p45: 5 bearded devils. 100 gp in
     gems buys more information. They attack when the party comes out of
     area 11. The yuan-ti malisons are separate encounters.
  3. HotDQ Construction Ahead, pp40-43:
     - The episode is the Carnath Roadhouse.
     - d20 table rows 15-22, with +2 on days 8-10.
     - Trapdoor DC 10.
     - Three lizardfolk for every two characters.
     - Grudge match against a veteran; twelve guards if others join.
     There is no "Mere Patrol" in this episode.
  4. HotDQ Spider Woods, p37: 3 ettercaps and 2 giant spiders. 3 rounds per
     horse, DC 10 Wisdom (Survival), 6 rounds before the spiders return.
  5. HotDQ Glazhael, pp86-87: adult white dragon, flees below 40 hit points.
     Hoard: 500,000 cp, 100,000 sp, 5,000 gp, a chest with 800 pp and 21
     sapphires (300 gp each), potion of gaseous form, +1 longsword, +1
     longbow, +1 leather armor, bracers of defense.
  6. RoT Tiamat's Return, pp82-89:
     - Gates 1A-1C: 3 dragonwings, 3 dragonclaws, 2 guard drakes.
     - Gate 2C: 1 dragonfang, 3 dragonwings, 5 dragonclaws, 3 guard drakes.
     - Area 15: 3 dragonwings and 9 dragonclaws.
     - Draakhorn: DC 15 Constitution, 27 (6d8) thunder damage.
     - Ritual: 10 rounds with at least five Red Wizards.
     - Tiamat's five penalties are as printed on p89.
  7. RoT Sea of Moving Ice, area 13, p36: 11 ice toads.
  8. RoT Mission to Thay, p77: Eseldra Yeth with 10 Red Wizards (mage) and 5
     wights.
  9. RoT Xonthal's Tower garden, p68: twelve flowers using otyugh statistics.
- Wording fixed during review:
  - Ep5 table summaries now state the table rows exactly.
  - Glazhael's attitude to visitors.
  - The Tiamat's Return key items now use only text from pp79-89.

## Book inconsistencies (kept as printed)
- HotDQ:
  - Ep3: 2 dragonclaws vs 4 guards.
  - Ep4: five vs three wagons; Golden Hind/High Holy Day vs Golden
    Stag/Payback; "the other two flee" with only two doppelgangers.
  - Ep5: trapdoor DC 10 vs 15.
  - Ep6: twelve vs ten guards; a duplicate 2R key; six specters vs three
    bodies; table row "1".
  - Ep7: shutter DC 10 vs 12.
  - Ep8: Wigluf/Hulde (p78) vs Wiglof/Hulda (p79).
- RoT:
  - Ep3 area 11: 4 specters vs three cultists and three yuan-ti.
  - Header "Melandragh" vs Melandrach in the text.
  - "Marshall" Ravengard; "Conneerad" on p21.
  - The advancement list on p7 is out of order.
  - Ep8 calls a Charisma check a "saving throw".

## Undone or needs schema
- Dice counts can't be stored as data. Proposed schema change: an optional
  `countDice: string` on encounter monsters, so that 1d4+1 and per-character
  counts can be represented.
- App C scorecard values are image-only. See above.
- The Mission to Thay vampire spellcaster uses plain `vampire`.
- Galvan and Varram have no stat block in the catalog, so they are left
  without `monsterStatBlock`.
- The HotDQ App A backgrounds (p88) belong to another unit and are not stored
  here.
