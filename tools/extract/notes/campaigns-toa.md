# campaigns-toa notes

Status: validate exits 0; 15 expected names, 0 missing. 14 chapters, 108 encounters, 151 locations, 56 NPCs, 4 villains (each with monsterStatBlock). Every encounter monster name and every NPC/villain stat block resolves in the monster catalog.

## Rebuild (fix pass)

The earlier data was largely unverified and much of it was wrong (invented encounters such as refuse-pit ghouls, bookie thugs, a camp siege, Jahaka pirate raid, Heart of Ubtao spies, Cog of Rot otyugh, lake crabs, gear crew, froghemoth pools, death maze, mummy of Wongo; wrong counts; invented location exits). The whole unit was rebuilt:

- `tools/extract/campaigns-toa.py` rewritten. Every creature name and count, treasure line, DC and page in it was checked against the book text. Pages are 1-based PDF pages (book page + 1).
- `tools/extract/summaries/campaigns-toa.json` rewritten in own words from the book text. Mechanics in prose (DCs, damage, hit points, prices) were each checked.
- No manual edits to `data/campaigns/campaigns-toa.json`; it is produced by the parser.
- `tools/extract/toa_p1.json`, `toa_p2a.json`, `toa_p2b.json`, `toa_p3.json`, `toa_p4.json`, `toa_p5.json` are stale (the old, partly invented prose). The parser no longer reads them.

Specific fixes requested in the audit:
- Trial of the Hexagon (area 75, p184): 3 wereboars, summoned once only, and only if the false (south) lever is pulled after all six candles are lit and "piggy" is said three times. Survivors later join the hags. No "bone horns".
- Bottled Genie (area 23, p143-144): the dao Keshma al-Wazir is trapped in a stoppered bottle. She orders, then bargains; freed, she keeps her promise and plane shifts, landing in area 57. Treasure: two sapphire cords (1,250 gp each), two platinum armbands (750 gp each), topaz (500 gp).
- Yuan-ti Patrol (App B, p205): the group size is dice (1d6 + 1 purebloods, or 1d4 type 1 malisons within 25 miles of Omu). It is not an encounter and is described in the Appendix B chapter summary instead.

## Pages checked (PDF)

- Intro p6-10.
- Ch1 p16-25, 34.
- Ch2 p38-91.
- Ch3 p92-111.
- Ch4 p112-125.
- Ch5 overview p126-131.
- Level 1: p131-140.
- Level 2: p140-147.
- Level 3: p147-158.
- Level 4: p158-169. The oubliette (area 57, p169) sits in the level 4 section before the "Level 5" heading.
- Level 5: p169-179.
- Level 6: p179-191.
- Conclusion p190-191.
- App B p194-205.
- App C p206-209.
- Level boundaries were taken from where the level headings fall in the text. The Devil Pit (area 18, p140) is on level 2. The Underground Waterfall (area 17) is on level 1.

## Rules followed

- Dice-sized groups are text only, never a count. These are not encounters:
  - App B: yuan-ti patrol 1d6+1, crocodiles 1d4+1, goblins 2d6+3, ghouls 2d6, skeletons 3d6, Zhentarim 2d6 thugs, and similar entries
  - Ch1: bookie thugs 1d4+1, refuse pit ghouls (no fixed count)
  - Level 5: the lake's 1d4 + 1 tomb dwarves
  - App B Explorers keep their fixed mage, priest and scout. The 1d6 tribal warriors are in the summary only.
- Encounters whose creature has no catalog stat block are not listed as encounters; they are described in the location summary instead:
  - Lord of the Feast (area 43)
  - the Sun Queen's golden sun trap (area 53)
- Named creatures use their catalog stat block:
  - Withers and the tomb dwarves are Wight.
  - Tomb guardians are Flesh Golem (the area 41 pair have AC 17, CR 6, +2d6 piercing; noted in text).
  - Sekelok is Champion.
  - Nahth, Issar and Yahru are Yuan-ti Malison.
  - Xopal and Soakosh are Yuan-ti Pureblood.
  - Belchorzh is Beholder. G'lyh'rul is Aboleth. Keshma is Dao.
  - The blind artists in area 52 (0 XP zombies) are not listed.
- Location exits are empty arrays. The book shows connections on maps, not as a usable adjacency list, and the old exits were invented. Nothing in src/ reads exits.
- Area 41 (Hall of Tomb Guardians), Blood Baths, Sauna, Storeroom and Snapping Turtle Bay were added as locations so that encounters point at real places.

## Not done / caveats

- The Appendix B d100 tables are skipped by instruction (the rules worker owns them). Only fixed-count named entries are encounters.
- App C items are summaries only, not full item mechanics.
- Not every tomb area is a location. Each level lists its main rooms, all tombs of the nine gods, and every area that has an encounter.
- Treasure lists cover the encounter areas. Treasure in areas with no encounter (for example Devlin's gear in area 19, crystal eyes in areas 31-37, Lord Brixton's sword in area 63) is mentioned in key items or summaries where it matters, not as encounter treasure.
- `expected` lists the 15 contents-level sections. The parser's heading scan (127 raw lines) counts repeated running headers and is only a sanity print.
