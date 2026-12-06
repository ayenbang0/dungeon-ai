# spell-lists: class lists + subclass tables COMPLETE; spell-lists.json intentionally empty (see decision)

Parser: `tools/extract/spell-lists.py` (imports `tools/extract/phb_class_lists.py`). Re-run: `python3 tools/extract/spell-lists.py`.

## Outputs
- `data/spells/class-lists.json`: `{"<Class>": {"0".."9": [names]}}`, 9 classes, union over every book below,
  names spelled as in the spell units, sorted. Keys are capitalized because `src/engine/loadout.ts` looks lists up by
  the class entry's name ("Wizard"); the previous file used lowercase keys, so lookups silently fell back to
  `spell.classes`. Counts: Artificer 95, Bard 147, Cleric 121, Druid 166, Paladin 53, Ranger 69, Sorcerer 205,
  Warlock 130, Wizard 316.
- `data/spells/subclass-spells.json`: 55 tables. Key `"<Class>: <Subclass>"` (subclass names as in
  data/subclasses), with a variant in parentheses for Circle of the Land terrains and the four Genie kinds.
  Inner keys: `"class N"` = gained at class level N; `"spell N"` = warlock expanded list, spell level N.
  The engine types this file as `Record<string, Record<string, string[]>>` and does not read it yet.
- `data/spells/spell-lists.json`: UnitFile with `entries: []`, `expected: []`.
  DECISION (flag for the lead): a unit in the spells category may only hold Spell entries. The list data is not
  Spell data, and duplicate Spell entries here would shadow the real units (files load in sorted order and
  "spell-lists.json" sorts before "spells-*.json"; the first copy wins). The old `expected` (94 XGtE names) made the
  validator fail by design. The list data lives in class-lists.json / subclass-spells.json instead.

## Sources (PDF pages), all transcribed from page images and re-checked against the text layer
- PHB pp.208-212 full lists (images phb-208..212.png): 846 rows, 362 names, see phb_class_lists.py.
- XGtE pp.148-150 additions (8 classes). The old block parser missed Maximilian's Earthen Grasp (Sorcerer 2,
  Wizard 2) and Warding Wind (Wizard 2); fixed by transcription.
- EEPC pp.12-14 additions (Bard, Druid, Ranger, Sorcerer, Warlock, Wizard).
- SCAG p.143 ("These cantrips are on the sorcerer, warlock, and wizard spell lists"): Booming Blade,
  Green-Flame Blade, Lightning Lure, Sword Burst.
- Tasha p.13 full Artificer list; "Additional <Class> Spells" pp.28, 31, 36, 53, 58, 66, 71, 76.
- Subclass tables: PHB pp.60-64 (domains), 69 (Land terrains), 87-89 (oaths), 109-111 (patrons); DMG pp.96-97
  (Death, Oathbreaker); XGtE pp.19, 21, 39, 40, 43, 44, 55, 56; SCAG pp.126, 134, 140; Tasha pp.15, 16, 18, 20,
  32, 34, 35, 37, 41, 54, 56, 59, 61, 68, 69, 73, 74; GGR pp.26 (Order), 27-28 (Spores). Tables printed in two
  books (Order Domain, Circle of Spores) must agree or the run stops; they agree.

Verification: every transcribed name must occur (OCR-tolerant) on the page it was read from. 11 pass only across a
line wrap. 32 cannot be confirmed by the text layer and were confirmed on the page images instead:
PHB subclass pages with a damaged layer (Light, Nature, Knowledge, Life, Tempest, Trickery, Devotion, Land, Archfey,
Fiend, Great Old One: images phb-60..64, 69, 87, 109, 110, 111) and Tasha p.76 "Summon shadowspawn" (split by the
layout). Run output lists each one.

Consistency checks run on the result: every class-list name's level equals that spell's level in its unit
(0 mismatches); every warlock expanded spell's level equals its row; every subclass spell is castable at its row.

## Judgement calls
- PHB p.209 Paladin 5th level prints "Destructive Smite". No spell of that name exists; mapped to Destructive Wave
  (PHB p.232, 5th-level evocation). Recorded in `RENAME`.
- Genie (Tasha p.74): each kind's table = the shared "Genie Spells" column + that kind's column; 9th row is Wish.
- Circle of Spores: chill touch listed at class level 2 (Tasha prints it in the table; GGR says it in the text).
- Not encoded (not class-list additions or not tables): Tasha Ranger "Primal Awareness" spells (class feature),
  Fey Wanderer's Fey Reinforcements (summon fey), Fathomless Grasping Tentacles (Evard's), Divine Soul affinity
  spells, Circle of Dreams / Stars / Shadow Magic / Way of Shadow feature spells. data/subclasses lists some of
  these in grantedSpells; that is the only difference between those units and these tables.
- Ravnica: its guild spell lists are conditional on guild membership/background, not additions to a class list;
  not merged. Wayfinder's Guide to Eberron (this repo's copy) prints no artificer spell list; the Artificer list
  comes from Tasha.

## Cross-check (task 3): list names with no spell entry in any data/spells/spells-*.json unit
- Trap the Soul (PHB Wizard 8th; PHB chapter 11). Missing from spells-phb-s-z. Not my unit, not added.
Everything else on every class list and subclass table resolves.

## Found in other units (not edited; reported)
- `classes` errors versus the PHB list images in spells-phb-a-d / e-l / s-z (see the lead report).
- 43 spells exist in both spells-xgte and spells-tasha-eepc-scag-others (EEPC reprints); the catalog keeps the
  first and records the rest as duplicates.

## 2026-12-06 re-check
PHB pp.208-212 re-rendered (raw/_img/phb-208..212-h0/h1.png, 170 dpi half pages) and compared list by list with
phb_class_lists.PHB_LISTS: no differences. Re-running spell-lists.py reproduces class-lists.json, subclass-spells.json
and spell-lists.json byte for byte. Added phb_class_lists.phb_classes(name) (case-insensitive, maps Destructive Wave to
the printed "Destructive Smite"); the PHB spell units use it for `classes`. classes_of() is unchanged.
spell-lists.json stays an empty UnitFile by design (see DECISION above): status.py shows 0 entries / no summaries for it,
which is expected; its data is class-lists.json + subclass-spells.json (not UnitFiles, so validate_unit.ts rejects them).
