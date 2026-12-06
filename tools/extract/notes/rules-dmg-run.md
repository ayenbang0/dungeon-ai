# rules-dmg-run: notes

Status: validate exits 0; 53 entries, 33 expected names, 0 missing.

## Fixes (this pass)
- Spell Damage table moved from Creating a Magic Item to Creating a Spell (checked on the p283-284 images).
- System Shock table and the morale text moved out of Creating a Monster into new Massive Damage and Morale entries (p273).
- Appendix C: Maps text corrected: it only holds sample maps (p310). Appendix D corrected to a reading list (p316).
- Appendix A (Random Dungeons) removed from this unit. It lives only in rules-dmg-world. Removed summary keys: appendix-a-random-dungeons, starting-area, doors, chambers, stairs, connecting-areas, stocking-a-dungeon. Also removed those names from EXPECTED.

## Added (all tables checked row by row on rendered page images)
- Combat Options split into entries:
  - Initiative Variants, with Speed Factor modifier tables (p270-271).
  - Action Options (p271-272).
  - Hitting Cover (p272).
  - Cleaving through Creatures (p272).
  - Injuries, with the Lingering Injuries d20 table (p272-273).
  - Massive Damage, with System Shock (p273).
  - Morale (p273).
- Creating Quick Monster Stats: Monster Statistics by CR (CR 0-30) and XP by CR (p274-275).
- Creating a Monster Stat Block: the steps, Hit Dice by Size and the Effective HP multipliers (p275-279).
- Monster Features: the full table, 91 rows (p280-281).
- Objects: Object Armor Class and Object Hit Points (p246-247).
- Chases: Escape Factors, Urban Chase Complications and Wilderness Chase Complications (p252-254).
- Madness: full Short-Term, Long-Term and Indefinite tables (p258-260). The flaw quotes are lightly paraphrased.
- Appendix B: Monster Lists: 11 environment tables (p302-305), columns CR / XP / Monsters.
  - Names were cross-checked against data/monsters.
  - Book variant names are kept as printed: faerie dragon (yellow or younger / green or older), panther (leopard/cougar), polar bear (cave bear), "Spellcaster or warrior vampire", "succubus or incubus". The Kraken's XP is kept as printed: 23 (50,000 XP).
- Parser now reads per-entry title, tags and also from the summary (dict form).

## Still open
- Monsters by CR list (p306-309) is not transcribed (Appendix B entry has the environment lists only).
- Using Ability Scores: the "Ability Used for Saving Throws" table has 4 rows; not re-checked against p237-238.
- Not re-verified in this pass:
  - Travel pace and tracking DC details.
  - Poison durations.
  - Honor and Sanity, Hero Points, Fear and Horror, Skill Variants, Alien Technology.
