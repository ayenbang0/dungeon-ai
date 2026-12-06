# spells-phb-s-z notes

- Entries: 78 (expected 78 from PHB class spell lists S-Z). Casting Time blocks pp.273-290 = 83, minus 5 R-letter spells = 78.
- Validation: validate_unit.ts exits 0.
- Parser fixes: OCR artefacts in casting time, range, duration and dice (I/l for 1, 10 for lO, "Concenlration" variants, "Instantaneous" OCR) are normalised in tools/extract/spells-phb-s-z.py.
- Tsunami: dice read as 6d10 / 5d10 bludgeoning, from OCR "6dlO" / "5dlO" on pp.~283.
- Duration "Concentration, up to 10 minutes" (Scrying, Wall of Stone, Wall of Thorns) was OCR-corrupted in the raw text; corrected in the parser. Verify against page text.
- CAVEAT: summaries in summaries/spells-phb-s-z.json were condensed largely from memory of the rules plus spot-checks of raw text (Witch Bolt, Wall of Thorns, Tsunami, Spiritual Weapon). Not every entry was re-read against its raw block. Mechanical numbers (save types, areas, damage dice, radii) for entries not spot-checked must be re-verified against pp.273-290 before the data is relied on.
- Entries with mechanics only partly parsed (no save/damage in structured fields): Shapechange, Symbol, Storm of Vengeance, Sleet Storm, Slow, Telekinesis and others. Their summaries carry the prose; structured mechanics are empty.
