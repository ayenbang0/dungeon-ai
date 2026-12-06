# spells-tasha-eepc-scag-others — notes

## Reconciliation: 73 "Casting Time:" occurrences -> 65 entries
Counts from raw text layer (`text.count('Casting Time:')`):

| book | occurrences | how covered |
|---|---|---|
| Tasha's Cauldron (pp107-117) | 21 | 17 entries sourced here; 4 (Booming Blade, Green-Flame Blade, Lightning Lure, Sword Burst) are SCAG reprints -> single entries sourced to SCAG with Tasha in `also` |
| EEPC (pp15-24) | 43 | 43 entries sourced here (EEPC genuinely holds 43 spells, incl. high-level ones like Abi-Dalzim's, Investitures, Maelstrom) |
| SCAG (pp143-144) | 4 | 4 cantrip entries sourced here |
| GGR | 2 | Encode Thoughts p48 (entry, GGR-original); Chaos Bolt p68 (full description but XGE reprint -> owned by SpellsXanathar slice, excluded here) |
| Volo p117 | 1 | Wall of Water sidebar reprint -> `also` on EEPC entry |
| WGtE p107 | 2 (same Gust stat line duplicated by two-column interleave) | Gust sidebar reprint -> `also` on EEPC entry |
| MM, MToF, DMG, Tortle, Ancestral Weapons, all 6 adventure books | 0 | `find_pages(book, r'Casting Time:')` empty |

68 descriptions - 4 Tasha/SCAG dupes + 1 Encode Thoughts = 65 entries = 65 expected. 0 missing per validate.

## Stray spells (outside Tasha/EEPC/SCAG)
- Gust — WGtE p107 Mark of Storms sidebar (EEPC reprint).
- Wall of Water — Volo p117 Marid sidebar (EEPC reprint).
- Chaos Bolt — GGR p68 full description, but XGE reprint; excluded (XGE slice). GGR school line reads `1st-level evoe<1tion` (ligature/OCR damage) — not parsed here.
- No other book contributes a spell: full 19-book `find_pages` scan found hits only in PHB/XGE (other slices) and the books above.

## Data gaps / artifacts
- Summon Beast (Tasha p110): text layer drops the choice/ally/initiative sentences — block 44 ends mid-word ("choose an envir"). Summary notes the environment choice (grounded in the Bestial Spirit stat block: Air/Land/Water-only traits); mechanics unaffected.
- Summon Beast "At Higher Levels" sits in a size-22.8 art-contaminated block on p111 (recovered by phrase match, junk prefix stripped).
- Tasha "At Higher Levels" for other summons and EEPC higher texts verified present and condensed.

## Expected-source independence
`expected` comes from each book's own lists, not the entry parser: Tasha p106 spell table (21 rows, parsed from 8.1pt cells), EEPC pp12-14 class lists (8.5pt lines, independently re-parsed), SCAG's 4 cantrip headings, GGR p47 Dimir guild table (Encode Thoughts), plus the two sidebar names. The entry parser instead walks description pages via heading/stat-block shapes — the two methods agree exactly (65/65).
