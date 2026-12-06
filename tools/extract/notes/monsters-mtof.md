# monsters-mtof notes

Status: 137 entries written, 140 expected names. `validate_unit.ts` exits 1 with 3 missing.

## Missing (withheld, not invented)
- Elder tempest (p.201): text layer has STR/DEX/CON/CHA only; INT and WIS absent.
- Sacred statue (p.195): no "Large construct, unaligned" line, no CR/XP in text layer.
- Skulk (p.228): no size/type/alignment line in text layer (heading then AC).
Fill these from page images/manual check; do not derive from outside knowledge.

## Counts
- "Armor Class" occurrences in book: 140. Expected names: 140 (index + appendix, OCR-canonicalised: Mcazel->Meazel, Constructs Bronze scout->Bronze scout, Winter cladrin->Winter eladrin, Howlcr->Howler, Oucrgar warlord->Duergar warlord).

## Gaps
- `summaries/monsters-mtof.json` NOT authored. Entry `text` fields are parser-condensed raw sentences, not own-words paraphrase. Paraphrase pass still required.
- Passive Perception is derived (10 + WIS mod) when Senses line lacks it.
- Spellcasting structure is best-effort; verify spell lists on spellcasting monsters.
