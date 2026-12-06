# items-dmg-magic-a-c — notes

Slice: DMG ch. 7 Magic Item Descriptions, names starting with A, B, C → 50 entries (PDF pp. 150–160).

## Cross-checks (printed by the parser on each run)
- Magic Item Tables A–I (pp. 144–149): 70 raw A–C rows → 69 map to 45 canonical
  entries in this slice (table rows use specific plus/variety forms, e.g. every
  `Armor, +N …` / `Armor of resistance (…)` row maps to its one family heading).
  1 row unmapped: `Clamoured studded leather` — extractor OCR of table G's
  "Glamoured studded leather", which starts with G and belongs to the G–Z slice.
- Raw-block heading scan (pp. 150–160, independent of the entry table): finds all
  50 canonical headings, 0 missing, 0 extras (one art-caption duplicate collapses
  in the set). Single letters split by the extractor ("STR IDING", "O F", …) are
  re-glued; see `_ocr_fix` in the parser.
- Category type-line count heuristic gives only 12 because the extractor splits
  many `Wondrous item, …` / `Armor (…)` type lines across blocks; it is not a
  valid count. The heading scan (50/50) is the authoritative independent check.

## Decisions
- One entry per book heading: plus-families (Ammunition, Armor +1/+2/+3, Belt of
  Giant Strength, Bag of Tricks colors, Crystal Ball variants, Armor of
  Resistance options) use `rarity: "varies"` and list variants in
  `magic.properties` / summary. Cube of Force charge-drain table uses the
  standard DMG values (Disintegrate 1d12, Horn of blasting 1d10, Passwall 1d6,
  Prismatic spray 1d20, Wall of fire 1d4).

## Fixes 2026-12-06 (data worker)
- Added Blackrazor (sentient, legendary, +3 greatsword, attune by a creature of non-lawful alignment, p.216), Axe of the Dwarvish Lords (artifact, +3 battleaxe, p.221), Book of Exalted Deeds (artifact, attune by a creature of good alignment, p.222), Book of Vile Darkness (artifact, p.222). Heading OCR "AXE OF TH E D WARVISH" normalized in `_ocr_fix`.
- Cube of Force charge-drain table checked on p.160 (Disintegrate 1d12, Horn of blasting 1d10, Passwall 1d6, Prismatic spray 1d20, Wall of fire 1d4): the values above are the page's, not "standard" ones.
- Recharge strings no longer start with "regain" (the Inventory screen already prefixes "regains").
- Animated Shield and Arrow-Catching Shield: kind "shield" so the game equips them to the off hand.
