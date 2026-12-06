# items-phb-equipment — extraction notes

Slice: every mundane item in PHB chapter 5 (pp. 144-160) + DMG non-magical
items (siege p255-256, poison p257-258, airship p119, firearms/explosives
p267-268). Output: 310 entries, 310 expected, validator exits 0.

## Adjudicated OCR / text-layer artefacts (verified by block coordinates)

- Basket: text layer reads "4 sp"; printed table value is 2 sp (entry keeps
  2 sp; verify matches the raw "4 sp" via RAW_COST_OVERRIDE).
- Healer's kit: the name is absent from the p151 text layer (only its
  "5 gp / 3 lb" row data survives); entry verified via that cost+weight
  anchor. All other 100 gear rows verified by name.
- Ale rows: text layer orders them gallon-then-mug ("Callon" = gallon);
  FOOD_ORDER pairs costs in layer order. "Mug" block is the "(mug)"
  qualifier of row 1.
- Cheese (hunk) is 1 sp: y-aligned (name y511.2 vs cost "1 sp" y510.6).
- Hirelings table says "Untrained" (2 sp/day), not "unskilled"; entry named
  accordingly. "Toll" OCRs as "1011" ("Road or gate 1011").
- Drow poison table row OCRs as "Draw poison" (kept as alias).
- Per-mile/per-day rates have no schema field: Coach cab (1 cp in-city,
  3 cp/mile between towns), Messenger (2 cp/mile), Ship's passage (1 sp/mile)
  carry the rate in the summary and no flat cost. Wretched lifestyle and
  spellcasting services likewise unpriced.
- Grenade launcher weight 7 lb is printed in the "Ammunition (range...)"
  line as "7 lb." on p268; modern/futuristic firearms list no prices or
  weights in the book, so those entries have no cost (launchers keep
  listed weights).

## Coverage / overlap

- Inn/Meals tier keys are single words (squalid/poor/...) shared across the
  two p159 tables; each entry's cost is additionally pinned by the ordered
  FOOD_ORDER pairing, and lifestyle costs by the ordered Price/Day pairing.
- Poison count heuristic: 15 = 14 DMG table rows + basic poison (PHB gear).
  Weapon heuristic: 37 priced rows on p150 (unarmed strike unpriced).
  Armor: 13 rows on p146 (12 + shield).
- Potion of healing (PHB gear table, 50 gp) is included here; the DMG magic
  slice may also list it — overlap is intentional from the PHB table side.
- Trinkets table (p160-161) is flavor-only with no costs/weights and is
  outside the equipment-table scope; not included.
