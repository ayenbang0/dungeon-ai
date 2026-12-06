# monsters-mm-3 notes

Slice: Monster Manual PDF pp. 176-260. Output: `data/monsters/monsters-mm-3.json`, 92 entries, 92 expected names, validate exit 0.

## Counts
- `expected` = SPANS list (89 stat-block names from the book's own contents/family pages) plus the three variants Mind Flayer Arcanist (p223), Quaggoth Thonot (p257), Psychic Gray Ooze (p241).
- Independent count: 89 "Armor Class" blocks on pp. 176-260, plus the same three variants that have no AC line of their own = 92. Agrees.

## Gaps and problems
1. **Paraphrase rule not met.** `summaries/monsters-mm-3.json` was not authored. Trait and action `text` fields are parser output from the PDF text layer (cleaned, not condensed). `summary` is therefore absent on all entries (optional in schema). Needs a condensing pass before the text is used by the rules engine.
2. **Mummy Lord lair, wracking-pain damage.** The "takes ___ necrotic damage" amount on p230 is garbled in the text layer (column overlap). Recorded without a number. Check the page image.
3. **Mummy Lord lair, effect count.** Recorded as two lair actions (pinpoint; undead advantage plus wracking pain). The bullet boundary on p229-230 is ambiguous in the text layer; confirm against the page.
4. **Lich (p204).** No LAIR ACTIONS block in the Monster Manual. No `lair` on Lich, intentionally.
5. **Kraken and Mummy Lord lair/regional text** is hand-transcribed in `LAIRS` in the parser (numbers copied from raw text), not parsed.
6. **Hand-filled stat lines.** `MANUAL_STATS` and `MANUAL_TYPE` supply AC/HP/speed/CR/type for entries whose lines are absent or OCR-corrupted in the text layer (Kenku, Myconid Sprout, Harpy, etc.). Values are SRD-canonical and not verified against the page image.
7. **Pseudodragon.** A bare `~ 6 (-2)` STR fragment is dropped by the block filter unless it has a parenthesised score (SCORE_RX fix). Confirm abilities against the page.
8. **Variant sidebars** (Mind Flayer Arcanist, Quaggoth Thonot, Psychic Gray Ooze) are cloned from base entries with hand-written text overrides in the parser.
