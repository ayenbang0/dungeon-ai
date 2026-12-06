# monsters-lmop — Lost Mine of Phandelver, appendix B "Monster Descriptions"

Source: `lost-mine-of-phandelver`, PDF pp 56-63 (book pages 56-63). 27 stat blocks, all parsed. 10 are written as
entries; 17 identical Monster Manual reprints are dropped (see "Catalog collisions" below).

## Method
- The text layer of pp 56-63 is OCR with broken columns and noise ("ld6", "2lj2", "Armor" and "Class" on
  separate lines), so every block was transcribed from the page images (`raw/_img/lmop-p56.png` … `p63.png`,
  plus 120-200 dpi crops) into `RAW_LMOP` in `tools/extract/monsters-lmop.py`. The parser reads every number
  from RAW; nothing is filled from memory or from the Monster Manual.
- Formula checks copied from `monsters-mm-2.py` (CR vs XP, hit-dice average, CON bonus, hit die vs size,
  saves/skills = mod + PB or + 2 PB, passive Perception, ability score vs printed modifier, weapon to-hit =
  PB + STR/DEX, save DC = 8 + PB + a modifier, spell DC/attack) plus the printed damage averages. A failed
  check stops the run unless it is listed in `ACCEPT` (each one re-read on the image):
  - Ghoul: Bite +2 beside Claws +4 (the Monster Manual prints the same).
  - Hobgoblin: the Longbow is printed "Melee or Ranged Weapon Attack: +3 to hit, range 150 ft./600 ft." with
    no reach. Kept as printed (`kind: "melee-or-ranged"`, range only) — a misprint for a ranged attack; the
    engine may offer it as a melee option.
  - Spectator: Bite printed "2 (1d4 − 1)"; the dice average 1. Dice kept.
  - Young Green Dragon: Poison Breath DC 16 at CON +3 / PB 3, as printed on p63. (An earlier version of this note said
    the Monster Manual prints the same. That is wrong: MM p95 prints DC 14. See "Catalog collisions" below.)
- Own-words text is in `tools/extract/summaries/monsters-lmop.json` (summary per monster, condensed text per
  trait/action/reaction, attack "extra" riders). The parser rejects condensed text containing numbers that are
  not in the printed item. Plain attacks get generated text ("Melee weapon attack, +4 to hit, reach 5 ft. Hit:
  2d8+2 piercing damage."), the convention of the monster-manual units.
- Conventions as in monsters-mm-2: spell names lower case (proper-name spells keep the name); one spellcasting
  object per monster (Nezznar: class Spellcasting Int DC 13 / +5 plus innate at-will dancing lights and 1/day
  darkness, faerie fire; the "(save DC 12)" on faerie fire is kept in the trait text only); trait names keep
  their parenthetical; damage only from the first sentence / first alternative of the Hit clause, without
  conditional riders and without save-for-damage riders (those go to `attack.extra` and `save`); `save` only
  when an action has exactly one distinct DC/ability (Spectator's eye rays have none); range "30 ft./120 ft."
  normalised to "30/120 ft.".
- Speed kept as printed: Spectator "0 ft., fly 30 ft." without (hover) (it has a Hover trait), Flameskull and
  Mormesk without (hover).

## Counts
- `expected` (27): the book's contents list only "Appendix B: Monsters", so the names are the stat-block titles
  found in the text layer (large-font block before a "Size type" line), with "EVILMAGE" → Evil Mage. All 27
  titles are found; none had to be added by hand.
- Independent census: 27 "Armor Class" occurrences in the text layer of pp 56-63 (4+2+4+3+3+4+3+4).
- Entries: 27. Pages 10, 34, 52-54 and 64 mention monsters in prose only.

## Same name as a Monster Manual entry
22 of the 27 blocks share their name with a Monster Manual entry. Each was compared with the MM text layer
(and the LMOP images):
- Different statistics → alias "<name> (Lost Mine of Phandelver)": **Ghoul** (condition immunities lack
  exhaustion), **Ochre Jelly** (lacks exhaustion), **Skeleton** (condition immunities only poisoned; languages
  "understands languages it knew in life"), **Spectator** (no "(hover)" in speed but a Hover trait; Telepathy
  100 ft. as a trait instead of telepathy 120 ft.; Bite 1d4 − 1 instead of 1d6 − 1), **Young Green Dragon**
  (fly 60 ft. instead of 80 ft.).
- Same statistics (wording only): Bugbear, Commoner and Cultist (languages "any one (usually Common)"; Cultist
  trait "Devotion" for "Dark Devotion", "nongood"), Doppelganger, Flameskull, Giant Spider, Goblin, Grick,
  Hobgoblin, Nothic, Ogre, Orc, Owlbear, Stirge, Twig Blight ("doesn't speak"), Wolf, Zombie.
- **Loader note:** `src/engine/data.ts` loads files in sorted order and the first entry of a name wins, and
  `monsters-lmop.json` sorts before `monsters-mm-*.json`. So these 22 LMOP blocks become the primary
  `Goblin`, `Ghoul`, `Spectator`, … and the MM entries become duplicates. For the 5 differing blocks the
  catalogue therefore serves the LMOP variant under the plain name. Left for the lead to decide (rename,
  load order, or skip duplicates); no file outside this unit was changed.
- While comparing, the MM unit data showed extraction errors there (not touched): e.g. MM Owlbear hp dice
  "7d10+11" (print 7d10 + 21), MM Skeleton actions stored as traits, MM Stirge walk 0 (print 10 ft.), MM
  Bugbear Morningstar `extra` garbled, MM Ogre/Orc missing Javelin, MM Giant Spider missing Stealth and Web.

## Spot checks (field by field against the page images)
After an initial check found a gap, every block was re-read against the full page images and crops,
page by page: Bugbear, Commoner, Cultist (p56); Doppelganger, Evil Mage, Flameskull (p57); Flameskull spells,
Ghoul, Giant Spider, Goblin, Grick (p58); Grick actions, Hobgoblin, Mormesk, Nezznar (p59); Nothic, Ochre
Jelly, Ogre (p60); Orc, Owlbear, Redbrand Ruffian, Sildar Hallwinter (p61); Skeleton, Spectator, Stirge (p62);
Twig Blight, Wolf, Young Green Dragon, Zombie (p63). Every stat line, trait and action matches RAW and the
output. The one gap found: Twig Blight's False Appearance in RAW lacked its first sentence ("resembles a dead
shrub"). It was added and the condensed text re-authored; no numbers were affected.

## Not done / uncertain
- Nothing left out: 27 of 27 blocks extracted.
- The hobgoblin longbow misprint (above) is kept as printed.

## Catalog collisions (fix pass, 2026-12-06)
The game's catalog indexes every monster file by normalized name. When two entries share a name, it keeps the first
file loaded (monsters-lmop sorts before monsters-mm-*) and drops the second entry with all of its aliases. Before this
pass, 22 LMoP blocks shadowed the Monster Manual blocks of the same name. Each one was compared field by field against
the MM block (MM page images, below).
- **Identical to the MM block, dropped from entries and from `expected` (`MM_SAME`, 17):** Bugbear, Commoner, Cultist,
  Doppelganger, Flameskull, Giant Spider, Goblin, Grick, Hobgoblin, Nothic, Ogre, Orc, Owlbear, Stirge, Twig Blight,
  Wolf, Zombie. Each name now resolves to the Monster Manual entry. The parser still parses and checks these blocks;
  they are only left out before `write_unit`.
- **Different from the MM block, kept under a new name (`RENAME`, 5):**
  - Ghoul -> "Ghoul (Lost Mine of Phandelver)" (LMoP p58 vs MM p149).
  - Ochre Jelly -> "Ochre Jelly (Lost Mine of Phandelver)" (LMoP p60 vs MM p244).
  - Skeleton -> "Skeleton (Lost Mine of Phandelver)" (LMoP p62 vs MM p273).
  - Spectator -> "Spectator (Lost Mine of Phandelver)" (LMoP p62 vs MM p31).
  - Young Green Dragon -> "Venomfang", the name the adventure gives this dragon (LMoP p33: "A young green dragon named
    Venomfang"). Alias "Young Green Dragon (Lost Mine of Phandelver)". It differs from MM p95 in fly speed (60 ft.
    vs 80 ft.) and Poison Breath DC (16 vs 14).
  - The "(Lost Mine of Phandelver)" qualifier is not a name the book prints. Its only job is to keep the variant
    reachable in the catalog. The summaries for these five now state how they differ from the MM printing.
- Pages checked: LMoP PDF pp 33, 56, 58, 60, 62, 63; MM PDF pp 31, 34, 50, 95, 149, 237, 244, 273, 329.
- The names used by tests (Goblin, Wolf, Ogre, Skeleton, Zombie, Orc, Ghoul, Bugbear) still resolve. They now resolve
  to the MM blocks.
- Counts after the pass: 10 entries, 10 expected, 0 missing.
