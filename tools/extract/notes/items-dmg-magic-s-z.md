# Notes — items-dmg-magic-s-z (DMG ch.7 Magic Items, S–Z + S–Z artifacts)

Slice: 69 alphabetical S–Z entries + 4 artifact-property tables = 73 entries.
Excluded by slice rule (belong to sibling A–R units, skipped even when seen):
Serpentine owl (table-only row, figurine), all A–R artifacts and their tables
(Axe of the Dwarvish Lords, Book of Exalted Deeds, Book of Vile Darkness,
Eye and Hand of Vecna, Orb of Dragonkind, Moonblade + its properties table).

## Expected derivation (independent of entry parser)
- 65 names: every Magic Item Table A–I row (pp144–149) matching a case-insensitive
  S–Z headword, mapped through the same OCR normalizer. Only exclusion:
  "Serpentine owl" (F-unit). Verified: UNMAPPED empty, excluded list = [Serpentine owl].
- Headings-only (in chapter, not on tables): Wave, Whelm, Sword of Kas, Wand of Orcus.
- 4 headed random tables: Minor/Major Beneficial/Detrimental Properties
  (row counts 9/9/18/19 verified against printed d100 ranges, not the parser).
- Count heuristic: 299 category-line blocks on pp150–227 vs 73 entries
  (many blocks are multi-line cats, sentient-personality subheads, table headers).
- "Destroying Artifacts" (p221) and "Sample Artifacts" (p221) are prose sections,
  not property tables: intentionally not entries.

## OCR / layout traps handled (see parser for exact rules)
- Drop caps destroy head starts: "AND OF LIGHTNING BOLTS" (=WAND...),
  "S CARAB", "A DDER", "S H IELD", "TH E SPHERE", trailing "ATTRACTIO N".
- Zero-for-O: "WAND OF 0RCUS". Hyphen/bullet prefixes on category lines:
  "-land, rare", "{and, uncommon", "·ahtning". Truncated "attunement"
  ("attunem", "attunemenc", "attunemer") — Whelm's attunement depended on this.
- 5.x-pt art labels ("WAND oF LIGHTNING BoLTS") mimic heads and interleave
  INSIDE body blocks, shredding regain sentences; stripped line-by-line.
- Regain sentences split across blocks ("daily at \nGawn", "a· dawn",
  "· aily at dawn") are re-joined before parsing.
- Detached category lines: "Shield, +1, +2, or +3" head carries no category
  block; kind/rarity fall back to the name. "(shield)" cats map to kind shield.

## Genuinely chargeless / rechargeless (verified against raw text)
- Scarab of Protection (12 charges, crumbles — never regains).
- Talisman of Pure Good / Ultimate Evil (no regain sentence on p207).
- Sword of Kas has no charges entry (1/day-style abilities, no charge pool).

## Fixes 2026-12-06 (data worker)
- Artifact property tables (Minor/Major Beneficial/Detrimental, pp.219-220): row texts were OCR-damaged verbatim book text ("OM" for DM, "ld6", "yo ur", a prose paragraph glued to Minor Beneficial 91-00). Row texts now come from `rows` in the summaries file, condensed in own words with every number checked on the page; the parser still finds the row ranges in the page text and asserts they equal the summary's keys.
