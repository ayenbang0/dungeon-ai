# monsters-ravnica

- Output: data/monsters/monsters-ravnica.json, 78 entries, 78 expected, 0 missing (validator).
- Book: guildmasters-guide-to-ravnica. Source: the 150-dpi scanned PDF with an OCR text layer.
  The printed page number is the PDF page minus 1. `page` in the data is the 1-based PDF page.
- `expected`: parsed from the book's own contents page (PDF p5, chapter 6 "Friends and Foes"
  creature list). One OCR name fix is applied (INDEX_NAME_FIX). The parser also checks that every
  block's page equals the index's printed page + 1.
- Independent count: "Armor Class" appears 79 times in the text layer. One of those (PDF p19)
  is prose, not a stat block, so the count is 78 stat blocks. No stat blocks exist outside chapter 6.

## Method
- The text layer is unreliable. It has two-column pages, sidebars mixed into stat blocks, and
  garbled names and stat lines. That is why the earlier attempt (monsters-other-books.md) failed.
- I transcribed every block into the RAW string embedded in tools/extract/monsters-ravnica.py.
  The transcription started from the OCR text. I then corrected it against page images
  (half-page renders, plus 300-dpi zooms for disputed digits). Blocks that the OCR mangled beyond
  repair were typed from the images:
  - Jarad Vod Savo
  - the four Blastseekers
  - Obzedat Ghost
  - Rakdos
  - Rakdos Performer
  - the Lazav continuation
- The parser reads RAW, and every number comes from it. The parser re-runs through
  common.write_unit. The /tmp helper scripts used to build RAW are not part of the repo and are
  not needed to rerun the parser.
- Checks, copied and extended from monsters-mm-2.py:
  - ability modifier vs score;
  - CR vs XP;
  - HP average and CON bonus;
  - hit die vs size;
  - saves and skills = mod + PB (or 2×PB for expertise);
  - passive Perception;
  - to-hit = PB + STR/DEX (any ability for spell attacks);
  - damage bonus = an ability mod;
  - every "N (dice)" average;
  - save DC = 8 + PB + a mod;
  - spell DC and spell attack vs the spellcasting ability.
- Printed inconsistencies stay as printed. Each one is listed in ACCEPT, and the parser reports
  an ACCEPT entry that no longer fires.
- Summaries and the condensed trait and action text are in my own words, in
  tools/extract/summaries/monsters-ravnica.json. Plain attacks and stock traits use generated text.
  Spell lists are exact.

## Printed inconsistencies kept as printed (ACCEPT)
- Kraul Warrior: WIS 11 is printed with +1, and passive Perception 11 (formula gives 10).
- Mind Mage: STR 10 is printed with +1.
- Isperia: spell attack +14 does not match DC 23.
- Conclave Dryad: Vine Staff to-hit +9.
- Soldier: Longsword damage bonus.
- Arclight Phoenix: Arclight Touch damage line.
- Hybrid Poisoner: Toxic Touch damage line.
- Skyswimmer: Bite DC 18.
- Wurm: Bite DC 21.
- Trostani: STR 19 is printed with +5, and Constrict to-hit +11.
- Blistercoil Weird: Slam is printed "11 (2d8+3)" (the average would be 12).
- Golgari Shaman: Quarterstaff to-hit +4.
- Jarad Vod Savo: Staff of Svogthir to-hit +12.
- Obzedat Ghost: Life Drain to-hit +8 and DC 13.
- Zegana: Prime Speaker's Trident to-hit +10.
- Horncaller: spell DC 14 does not fit WIS.

## Other book oddities kept verbatim
- Druid of the Old Ways lists "produce fire" (probably a typo for produce flame).
- Jarad and Rakdos refer to an "exhausted" condition.
- Jarad's text says "he starts its turn".
- Reckoner has guiding bolt in a wizard spell list.
- Fluxcharger's slam deals fire damage.

## Not included as entries / simplifications
- Krasis adaptation tables: not entries (only the printed stat blocks are).
- Golgari group lair actions are not included.
- The Obzedat per-ghost traits are folded into the Council of Five text.
- Rakdos Performer variant action sections are stored as separate actions with a type suffix,
  for example "Dagger (Blade Juggler)" and "Multiattack (Blade Juggler)". The engine only treats
  an exact "Multiattack" as a multiattack, so it skips the variants.

## Spot checks
- All 78 blocks were compared against page images while RAW was being corrected.
- Field by field (AC, HP, speed, abilities, saves, skills, senses, CR, every action number and
  spell list) for at least these:
  - Aurelia
  - Firefist
  - Frontline Medic
  - Reckoner
  - Lazav
  - Mind Mage
  - Thought Spy
  - Jarad Vod Savo
  - Borborygmos
  - Niv-Mizzet
  - the four Blastseekers
  - Obzedat Ghost
  - Rakdos
  - Trostani
  - Zegana
  - Biomancer
- Zoom crops were used for the digits on PDF pp 208, 214, 234, 253 and 254.

## Fix pass (2026-12-06)
- **Dash languages.** A languages line printed as a hyphen-dash now stores [] like the em dash. On the image the
  line is a dash. Affected: Shadow Horror (p206) and Wurm (p226). Before, these stored ["-"].
- **Spot checks against the page image:** Winged Thrull p222, Skyswimmer p221, Horncaller p254. Each field
  matches.
- **Open concern:** the parser carries a transcription of the book's stat blocks. That may conflict with the
  "no book-text dumps" rule, so a repo-level decision is needed. The same applies to the volo, lmop and
  toa-tyranny parsers.
