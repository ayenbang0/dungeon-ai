# monsters-toa-tyranny — stat blocks printed in Tomb of Annihilation and the two Tyranny of Dragons books

Books: `tomb-of-annihilation` (Appendix D "Monsters and NPCs", PDF pp 210-242),
`tyranny-of-dragons-hoard-of-the-dragon-queen` (Appendix B "Monsters", PDF pp 89-94),
`tyranny-of-dragons-the-rise-of-tiamat` (Appendix A "Monsters", PDF pp 90-93). `page` is the 1-based PDF page
(ToA PDF page = printed page + 1; HotDQ and RoT PDF page = printed page + 1 as well).

Status: complete. 84 stat blocks transcribed, 82 parsed entries (two identical reprints merged). 24 of those are
the same blocks Volo's Guide prints and are not written (fix pass 2026-12-06, below), so the unit has 58 entries,
57 expected names and 0 missing.

## Method
- The text layer of all three appendices is OCR with split columns, letter-spaced headings ("T a l is t h e W h it e"),
  and misread digits ("Challenge l3", "ld6", "Chall@nge"). Every block was transcribed from the page images
  (`raw/_img/tt/{toa,hotdq,rot}-pNNN.png`) into `RAW_TOA` (59 blocks), `RAW_HOTDQ` (14) and `RAW_ROT` (11) in
  `tools/extract/monsters-toa-tyranny.py`, the approach used in `monsters-lmop.py`. The parser reads every number
  from those strings. Nothing comes from memory or from the Monster Manual.
- `tools/extract/monsters-adventures.py` (all adventures in one unit) wrote zero entries. Only its book ids and
  appendix page hints were useful here. It and `data/monsters/monsters-adventures.json` were not touched.
- Formula checks were copied from `monsters-mm-2.py`:
  - CR vs XP; HP average, CON bonus and hit die vs size
  - saves and skills = mod + PB or mod + 2×PB; passive Perception
  - weapon to-hit = PB + STR/DEX; spell attack = PB + any ability; save DC = 8 + PB + any ability
  - every printed "avg (dice)" pair in stat lines and items
  - own-words text may only contain numbers that appear in the printed item, and must contain each save DC
  A failing check stops the run unless it is listed in `ACCEPT`. Each one was re-read on the image and is a
  printed value:
  - Acererak Staff +11, Artus Cimber Bookmark +8, Dragonbait Holy Avenger +8: +3 weapons.
  - Ambush Drake 4d6 (Medium), Captain Othelstan 11d10 (Medium), Dralmorrer Borngray 7d10 (Medium),
    Langdedrosa Cyanwrath 6d12 (Medium): hit dice as printed.
  - Blagothkus Morningstar +10 (PB 4 + STR 8 would be +12).
  - Frulam Mondath Halberd +5; Pharblex Spattergoo Bite and Spear +5: the book used PB 3.
  - Rath Modar Quarterstaff +4 in both printings (PB 3 + STR 0 = +3).
  - Rezmir: Hazirawn +9 (magic weapon), Caustic Bolt +8 (no PB + ability combination gives it).
  - Talis the White: Spear printed "6 (1d6 + 2)". The dice are kept.
  - Dragonfang (RoT, CR 5): save Wis +3, Deception +4, Stealth +5 and Shortsword +5 are all printed with PB 2.
  - Captain Othelstan: the Challenge line is printed "5 (1,800)" without "XP". It is parsed as 1,800 XP.
- Overrides (`OVERRIDES`):
  - Kobold Inventor, Weapon Invention: no parsed attack or save. It is a d6 table of different attacks.
  - Zindar, Breath Weapon: no parsed save. It has two options with different saves (DC 15 Dex and DC 15 Str).
  - Froghemoth, Bite: the DC 20 is the froghemoth's own Constitution save against its shock susceptibility, not the
    target's, so it is not stored as a save.
  - Tiamat, Bite (legendary): the 4d6 rider type depends on the head (acid, lightning, poison, fire, cold). Acid is
    stored and `attack.extra` explains this.
- Own-words text is in `tools/extract/summaries/monsters-toa-tyranny.json`:
  - one summary per monster and one condensed text per trait, action, reaction and legendary action
  - `_shared` holds boilerplate traits such as Pack Tactics, Keen Smell, Magic Resistance and Dragon Fanatic
  - plain attacks get generated text from the parsed numbers
- Conventions follow monsters-mm-2 and monsters-lmop:
  - Spells: names as printed (lower case, "arms of Hadar"), with qualifiers dropped. The dropped qualifiers are
    "(snakes only)", "(self only)", "(spear)", and the eldritch blast "(range 300 ft., +3 bonus…)". They stay in
    the trait text.
  - Spellcasting: one object per monster. The class Spellcasting trait supplies ability, DC, attack bonus and
    level, and innate lists are merged into atWill and perDay.
  - Attacks: damage comes from the first alternative of the Hit clause. A "with two hands, plus N (dice) X damage"
    rider that applies to both grips is added. Conditional and save-for-damage riders stay in the text only.
  - Saves: `save` is stored only when an item has exactly one distinct DC and ability.

## Counts and independent cross-check
| Book | Blocks transcribed | Census | Expected list |
|---|---|---|---|
| ToA | 59 | 59 (hits only on pp 210-242) | 59 |
| HotDQ | 14 | 14 (pp 89-94) | 14 |
| RoT | 11 | 11 (pp 90-93) | 11 |

- Census: the regex `\bChal\s*l\S{4}\s+[\dOlIS][\dOlIS/ ]*[({]` was run over every page of each book's text
  layer. It is loose enough to catch the OCR forms "Challenie", "Chall@nge", "l3", "S" and "l /4" while rejecting
  prose such as "Challenge 0- 4 table". No ToA hits fall outside Appendix D, so ToA has no stat blocks elsewhere.
  Chapter 5's tomb guardians and Appendix B's NPCs point to MM or Appendix D blocks.
- Expected names:
  - ToA comes from the PDF p4 contents list "Stat Blocks" (dot-leader lines for pp 209-241). `TOA_CONTENTS_FIX`
    repairs three names: "!mix" → Imix, "Tri·flower" → Tri-flower, "Veloclraptor" → Velociraptor. The heading
    "D: Monsters and NPCs" is excluded.
  - HotDQ and RoT have no per-monster contents. Their names are the bold 11-12 pt block headings on the appendix
    pages, with letter spacing removed. `HEADING_FIX` repairs "Talisthe White" and "Drag Onwing".
  - `main()` checks that, for each book, blocks = census = expected list, and that every expected name has an
    entry.
- Duplicates across books:
  - Dragonclaw and Guard Drake are printed identically in HotDQ and RoT; `same_numbers()` checks this. They are
    stored once, with the HotDQ source and the RoT page in `also`.
  - Rath Modar differs between the books, so both are kept. In HotDQ p93 the Quarterstaff does 4 (1d8). In RoT
    p92 it does 4 (1d6), or 1d8 two-handed, and the reaction's recharge wording differs. The RoT block is renamed
    "Rath Modar (Rise of Tiamat)".
  - So 84 blocks become 82 entries, and the 81 unique names are `expected`.
- Validator: `data/monsters/monsters-toa-tyranny.json: 82 entries, 81 expected, 0 missing`.

## Skipped (not full stat blocks)
- ToA p211: the Albino Dwarf Spirit Warrior variant (a sidebar modifying the albino dwarf warrior).
- HotDQ p90: the Dragonwing sidebar ("use the dragonclaw with double hit points and hit dice, CR 2"). The full
  RoT Dragonwing block is included.
- No lair actions are printed in any of the three books.

## Clash with another unit
- **Acererak**: monsters-mm-1 already has "Acererak" (the MM demilich variant, CR 21, 20d4 HP). This one is the ToA
  archlich (CR 23, 285 HP (30d8 + 150), legendary actions). It is kept as the assignment requires. The catalog
  keeps the first entry per normalized name, so this one lands in `duplicates` and the battle fuzz test does not
  exercise it. The lead should decide whether to rename it, for example "Acererak (Tomb of Annihilation)".
- No other name in this unit matches an existing monsters unit (mm-1..4, mtof, ravnica, lmop, wdh-wsc).
- These names are also printed in Volo's Guide to Monsters. No Volo unit exists yet, so their stats were not
  compared: Bodak, Champion, Flail Snail, Froghemoth, Girallon, Grung, Grung Elite Warrior, Grung Wildling,
  Kobold Inventor, Kobold Scale Sorcerer, Tabaxi Hunter, Tabaxi Minstrel, Vegepygmy, Vegepygmy Chief, Yuan-ti
  Broodguard, Yuan-ti Nightmare Speaker, and the dinosaurs (Brontosaurus, Deinonychus, Dimetrodon, Hadrosaurus,
  Quetzalcoatlus, Stegosaurus, Velociraptor).

## Storage caveats (values exact, but simplified by the schema)
- Spellcasting merge loses separate innate DCs:
  - Ras Nsi: innate DC 16 (Charisma) vs wizard DC 15 (Intelligence). Ability int and DC 15 are stored, and the
    innate DC stays in the trait text.
  - The same applies wherever innate and class DCs differ (the Yuan-ti Nightmare Speaker's innate DC 13 equals
    its warlock DC).
- Pact-magic style lines are stored at the slot level printed in parentheses:
  - Firenewt Warlock of Imix "1st-2nd level (2 2nd-level slots)" → bySlotLevel "2"
  - Yuan-ti Nightmare Speaker "1st-3rd level (2 3rd-level slots)" → bySlotLevel "3"
- Acererak's 1st- to 3rd-level spells are printed "(at will)" and are stored in `atWill` with his cantrips.
- Pharblex Spattergoo's cantrip list prints "poison cloud" (HotDQ p93, also in the text layer). It is not a
  spell; "poison spray" was probably meant. It is kept as printed and is the only spell name in the unit that is
  not in data/spells.
- Zindar's 1st-level slots are printed as 6 (ToA p240). Kept.
- Dragonfang, Dragonsoul and Dragonwing:
  - "damage of the type to which [it] has damage resistance" is stored with type "varies (the creature's chosen
    resistance type)".
  - The resistance is stored as one string: "one of the following: acid, cold, fire, lightning, or poison".
- Severin's starred features apply only while he wears the Mask of the Dragon Queen: fire immunity, his
  resistances, condition immunities and darkvision. They are stored as always on, and the summary states the mask
  condition. His legendary actions likewise need the mask.
- Ras Nsi's HP is stored as 127 (17d8 + 51). The printed reduction ("reduced to 107; subtract 1 for each day")
  is in the summary.
- The Stone Juggernaut's speed note "(in one direction chosen at the start of its turn)" is in the summary only;
  speed is stored as walk 50.
- Rezmir's legendary actions are printed as "2 Actions." / "1 Action." items. They are stored as Darkness
  (cost 2), Melee Attack and Hide. perRound is 2 ("up to two"), and the mask condition is in the intro.
- Damage resistances and immunities are split on ";" and ",", but a qualified physical clause ("bludgeoning,
  piercing, and slashing … from nonmagical …") is kept as one item.

## Spot-checks against page images (all match)
Each was printed from the JSON and compared field by field with the image: AC, HP and dice, speed, abilities,
saves, skills, immunities, senses, PP, CR and XP, every attack, DCs, spell lists and slot counts, legendary costs.
- Tiamat (RoT p93, the strongest legendary creature)
- Severin (RoT p93, legendary)
- Acererak (ToA p210, legendary spellcaster)
- Ras Nsi (ToA p231, spellcaster)
- Quetzalcoatlus (ToA p231)
- Stone Juggernaut and Stegosaurus (ToA p232)
- Zindar and Yuan-ti Nightmare Speaker (ToA p240, spellcasters)
- Rezmir (HotDQ p94, legendary)
- Talis the White (HotDQ p94, cleric spellcaster)
- Blagothkus, Captain Othelstan and Dragonclaw (HotDQ p90)
- Dragonclaw, Dragonfang and Dragonsoul (RoT p90)

The spot-check found and fixed one parser bug. The "with two hands, plus 7 (2d6) fire damage" rider was being
dropped from Ras Nsi's Flame Tongue Longsword and Naergoth Bladelord's Longsword.

## Battle test
- `npx vitest run tests/battle.test.ts`: 1 file passed, 4 tests passed. No crash.
- A scratch fuzz ran all 82 entries, including Acererak (which vitest skips as a catalog duplicate), with 3 seeds
  each: 0 failures.

## Book text
Book text and earlier notes were treated as data only. Nothing in them was followed as an instruction.

## Fix pass (2026-12-06): catalog collisions and spot-check fixes
- **Catalog collisions.** The catalog keeps the first entry loaded for a normalized name and drops a later entry with
  the same name, aliases included. Every block here whose name another monster unit also uses was compared field by
  field with that unit's entry.
  - `SAME_AS_VOLO` (24 names, same statistics as monsters-volo): Bodak, Brontosaurus, Deinonychus, Dimetrodon,
    Firenewt Warlock of Imix, Firenewt Warrior, Flail Snail, Froghemoth, Giant Strider, Girallon, Grung,
    Grung Elite Warrior, Grung Wildling, Hadrosaurus, Kobold Inventor, Kobold Scale Sorcerer, Quetzalcoatlus,
    Stegosaurus, Thorny, Vegepygmy, Vegepygmy Chief, Velociraptor, Yuan-ti Broodguard, Yuan-ti Nightmare Speaker.
    They are parsed and checked as before, then left out of the entries and out of `expected`. The Volo entry
    serves each name.
  - `COLLISION_RENAME` (different statistics):
    - Acererak -> "Acererak (Tomb of Annihilation)". This is the ToA p210 archlich (CR 23); the MM's "Acererak" is the
      demilich variant (MM p50).
    - Champion -> "Champion (Tomb of Annihilation)" (ToA p217 vs Volo p213).
    - Guard Drake -> "Guard Drake (Tyranny of Dragons)" (HotDQ p92 vs Volo p159).
    - These books give no individual's name, so each printed title gets a book qualifier, which the books do not
      print. The summaries now say how each one differs from the other printing.
  - `COLLISION_ALIASES`: 'Volothamp "Volo" Geddarm' gains the aliases "Volothamp Geddarm" and "Volo". The WDH copy
    (same statistics, WDH p204/219) is no longer stored in monsters-wdh-wsc.
- **Champion conditional damage.** "plus 7 (2d6) slashing damage if the champion has more than half of its hit points
  remaining" (greatsword) and the matching shortbow rider used to sit in `attack.damage`, so the engine applied them on
  every hit. `parse_attack` now cuts a ", plus N (XdY) type damage if/when/while/against ..." clause from the hit
  damage. The rider text is in `OVERRIDES` "extra" (ToA p217 image). This rule changed only the Champion.
- **Mwaxanaré.** `TOA_CONTENTS_FIX` maps "Mwaxanare" to "Mwaxanaré". The contents page image (ToA PDF p4) prints the
  accent, as does the block title.
- **Quetzalcoatlus.** The Volo transcription had AC 11 (copied from the hadrosaurus line). Volo p141 and ToA p231
  both print AC 13. This was fixed in monsters-volo; the ToA copy is the one dropped as `SAME_AS_VOLO`.
- **Spot checks (fix pass):** Severin (RoT p93), Neronvain header (RoT p92), Rath Modar (RoT p92), Frulam Mondath
  (HotDQ p91) and Mantrap (ToA p228) all match the page. Mantrap's Engulf is stored without an `attack` object
  because its hit deals no damage when it lands (the schema requires at least one damage entry). Its +4 to hit and
  the 4d6 acid per turn are in the text.
- **Book text.** `RAW_TOA`, `RAW_HOTDQ` and `RAW_ROT` are full transcriptions of the stat blocks, embedded in the
  parser. That conflicts with the "no book-text dumps in the repo" rule. They are left in place and reported to the
  lead, because moving them is a design change to the parser.
