# spell-lists: INCOMPLETE

Parsed: Xanathar's Guide to Everything pp.148-150 (additions for Bard, Cleric, Druid, Paladin, Ranger, Sorcerer, Warlock, Wizard). 236 entries, 0 residue, 94 distinct names.

Not parsed (gaps, the unit is not complete):
- Player's Handbook pp.208-215 (full class lists). The text layer is garbled: OCR-style errors (e.g. "IlIusion", "Animais"), class headings mid-column, wrapped names. Needs geometry-based line reconstruction and per-column class assignment.
- Tasha's Cauldron of Everything (class additions), EEPC, SCAG (Cleric/Paladin/Ranger/Bard/Wizard additions), Wayfinder's Guide to Eberron (Artificer), Guildmaster's Guide to Ravnica (lists if any). Not yet inspected.
- Artificer list: none parsed.
- subclass-spells.json: empty (not parsed).

XGtE warlock L3 raw order is unsorted; the name set is unaffected.
Validation: `validate_unit.ts` reports 94 missing because entries are empty (expected for this unit); no schema errors.
