# spells-phb-e-l — notes

Slice: PHB chapter 11 spells E–L. Parser: `tools/extract/spells-phb-e-l.py`.

## Completeness self-check
- Method A (heading blocks size 8.2–8.6 + tolerance, E–L): 97 headings.
- Method B (independent: raw page-text scan for `Casting Time:`): 80 — undercounts
  because many spell bodies live wholly inside one page block without a repeated
  `Casting Time:` line; the WARN line `reverse gravity 273` is an out-of-slice
  (R) heading picked up by the scan, excluded correctly.
- `expected` built from the PHB class spell lists (pp. 207–211) filtered E–L,
  unioned across classes: 97 names, all matched. `list-scan missing: []`.

## Deliberate mechanics omissions (schema cannot express them)
- Healing Word: healing `1d4 + modifier` — Dice regex has no variable term; omitted.
- Hunter's Mark: extra `1d6` of the weapon's own type — no fixed type; omitted.
- Flame Blade: `+1d6` per *two* slot levels — perSlotLevelDice implies per-level; omitted.
- Lesser Restoration / Freedom of Movement: end conditions rather than impose them;
  `conditions` means "can impose", so dropped to avoid lying.
- Earthquake: `save: dex` + `half damage` reflect the collapse-rubble save; the Con
  save (vs losing concentration) is described in the summary instead.

## Approximations
- Areas for wall/terrain spells condensed to short strings (e.g. Entangle
  "20-foot square starting on ground"); full geometry is in the summary.
- Greater Restoration: heading OCR reads "Restoratlon"; normalized in parser.
- All summaries/higherLevels are condensed paraphrases (≤60 words), never verbatim.
