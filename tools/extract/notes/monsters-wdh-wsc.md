# monsters-wdh-wsc — Waterdeep: Dragon Heist appendix B and The Wild Sheep Chase

Sources:
- `waterdeep-dragon-heist`, appendix B "Monsters and NPCs", PDF pp 194-220: 31 stat blocks.
- `the-wild-sheep-chase-v2`, PDF pp 2 and 5: 3 stat blocks (Guz, Bed Dragon Wyrmling, Ahmed Noke).

All 34 blocks are extracted. No other page of either book prints a stat block. WDH p8 is the legend, p192 is
prose, and pp 55, 115 and 123 only modify existing blocks. WSC pp 1, 3, 4 and 6 only point at Monster Manual
creatures (wolves, brown bear, pony, apes, gibbering mouther).

## Method
- The WDH text layer is OCR with broken columns and noise ("Creataxe", "1Sd8", "S" for 5). Every WDH block
  was therefore transcribed from the page images (`raw/_img/wdh-p<N>.png`, with 150 dpi crops for Jarlaxle,
  Laeral and Victoro) into `RAW_WDH` in `tools/extract/monsters-wdh-wsc.py`. This replaces the earlier
  text-layer parser in that file, which was unreliable.
- WSC has a clean text layer. `RAW_WSC` copies it with these normalisations only:
  - "30ft." → "30 ft."
  - "passive perception" → "passive Perception"
  - "DC13 Deterity Save" → "DC 13 Dexterity saving throw"
  - "melee or ranged weapon attack" capitalised as usual
  - "9d8 +27" → "9d8 + 27"
- The parser and formula checks are shared with monsters-lmop and copied from `monsters-mm-2.py`. The checks
  cover CR vs XP, hit-dice average, the CON bonus, hit die vs size, saves and skills = mod + PB or mod + 2 PB,
  passive Perception, printed modifiers, weapon to-hit, save DC = 8 + PB + a modifier, spell DC and attack,
  and printed damage averages. Any failure stops the run unless it is in `ACCEPT`.
- Own-words summaries and condensed text are in `tools/extract/summaries/monsters-wdh-wsc.json`. Authored
  text may not contain numbers that are absent from the printed item. Spell lists are copied exactly.

## ACCEPT: printed values that fail a formula (each re-read on the image, kept as printed)
- Jarlaxle Baenre: +3 Rapier +14 (DEX + PB + 3 magic).
- Laeral Silverhand:
  - Silver Hair +11 uses Intelligence.
  - Spellfire DC 21 and spell DC 21 / attack +13 include her robe of the archmagi bonus.
- Manshoon:
  - All six saves, spell DC 21 and attack +15 include the robe of the archmagi and staff of power bonuses.
  - Metal Fist +6 fits neither STR nor DEX.
- Mirt: +1 Longsword and +1 Dagger, both +9 (+1 magic).
- Vajra Safahr: all six saves and spell attack +12 include the Blackstaff's +2. Spell DC 18 has no bonus.
- WSC is a community adventure, and its blocks do not follow the formulas:
  - Guz: CHA modifier and Intimidation.
  - Bed Dragon Wyrmling: d8 hit dice on a Large creature; Perception and Stealth.
  - Ahmed Noke: Wis save, Arcana, Dagger to-hit, spell DC 14 and attack +6.

## Counts
- `expected` (34):
  - WDH 31: the stat-block titles in the text layer, after OCR title fixes (`TITLE_FIX`), plus Bard, Istrid
    Horn and Manshoon. Those three titles are too garbled or detached in the text layer to pair with their
    type line, so they were read on images pp 196, 200 and 210.
  - WSC 3.
- Independent census of "Armor Class" occurrences in the text layer: WDH pp 194-220 = 31, WSC pp 1-6 = 3.
- Entries: 34 (WDH 31, WSC 3).

## Decisions
- Laeral's "1st level (at will)" and "2nd level (at will)" spells go into `atWill`.
- Remallia Haventree's dagger is printed as a melee weapon attack with a range. Kept as printed.
- Meloon Wardragon's attack is printed "Melee Attack:" with no "Weapon". Kept as a melee attack.
- Hlam:
  - Quivering Palm has no attack object, only a Con DC 18 save.
  - The Unarmed Strike lists options with several DCs, so it has no single `save`.
- The Martial Arts Adept's Unarmed Strike also has several DCs, so it has no single `save`.
- Conditional riders go in `attack.extra`, such as extra damage while below half HP and two-handed options.
- Spellfire gets a Dex DC 21 save (half damage on a success).
- Volo's printed title `Volothamp "Volo" Geddarm` becomes name "Volothamp Geddarm", with aliases for the full
  title and "Volo".
- No lair actions are printed in either book. Legendary actions are printed for two blocks, both extracted:
  Hlam (3 per round, 3 options) and Jarlaxle Baenre (3 per round, 2 options).

## Appendix B headings with no stat block of their own (not entries)
These point at other blocks, mostly Monster Manual ones:
- Aurinax: adult gold dragon.
- City Guard: guards and veterans.
- City Watch: veterans and knights.
- Doom Raiders: a group heading.
- Fel'rekt Lafeen, Krebbyg Masq'il'yr and Soluun Xibrindas: drow gunslinger variants.
- Floon Blagmaar and Thorvin Twinbeard: commoners.
- Manshoon Simulacrum: a variant of Manshoon.
- Nar'l Xibrindas: drow mage.
- Nihiloor: mind flayer.
- Noska Ur'gray: thug.
- Orond Gralhund and Yalah Gralhund: nobles.
- Osvaldo Cassalanter: chain devil.
- Ott Steeltoes: cultist.
- Renaer Neverember: swashbuckler variant.
- Saeth Cromley: veteran.
- Urstul Floxin: assassin.
- Xanathar: beholder.

WSC likewise only refers to Monster Manual creatures besides its three blocks.

## Name collisions
- No block of these two books shares a name with a Monster Manual entry.
- monsters-toa-tyranny has its own entry named `Volothamp "Volo" Geddarm` (Tomb of Annihilation p236). Its AC,
  HP, CR and ability scores are the same as this unit's. That unit sorts first, so the full-title alias
  resolves to the ToA entry, while "Volothamp Geddarm" and "Volo" resolve to this one. Both stay primary
  entries because their primary names differ.
- Bard, Apprentice Wizard, Martial Arts Adept, Swashbuckler and Gazer also appear in Volo's Guide. If a Volo's
  unit is added later, the loader's first-name-wins rule decides which one is primary. Volo's versions may
  differ, so compare them then.

## Spot checks (field by field against the page images)
- WDH: Walking Statue of Waterdeep (p220), Durnan and Gazer (p204), Victoro Cassalanter and Volothamp Geddarm
  (p219), Remallia Haventree (p215). Jarlaxle, Laeral and Victoro were also transcribed from 150 dpi crops.
- WSC: Bed Dragon Wyrmling and Ahmed Noke (image p5); Guz against the clean text layer.

Everything matches the output.

## Not done / uncertain
- Nothing left out: 34 of 34 blocks extracted.

## Fix pass (2026-12-06): catalog collisions
This replaces the "Name collisions" section above, which describes the state before this pass.
- **Six blocks are no longer stored** (`SAME_ELSEWHERE` in the parser; their titles left `expected`). Each was
  compared field by field with another unit's block: stat line, every attack's to-hit, reach/range and damage,
  save DCs, spellcasting, and trait and action names. They are printed with the same statistics there.
  - Served by monsters-volo:
    - Apprentice Wizard (WDH p195 / Volo p210);
    - Bard (p196 / p212);
    - Gazer (p204 / p127; both images read);
    - Martial Arts Adept (p210 / p217);
    - Swashbuckler (p217 / p218).
  - Served by monsters-toa-tyranny: Volothamp Geddarm (WDH p219 / ToA p236). That unit now carries the aliases
    "Volothamp Geddarm" and "Volo".
- The unit now has 28 entries and 28 expected; all 34 blocks are still transcribed. `ALIASES` still lists
  Volothamp's aliases, but the entry is no longer stored, so they have no effect.
- **Spot checks against the page image:** Davil Starsong p200, Ziraj the Hunter p202, Griffon Cavalry Rider p198.
  Each field matches.
