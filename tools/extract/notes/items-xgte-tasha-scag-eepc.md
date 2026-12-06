# items-xgte-tasha-scag-eepc — extraction notes

Slice: every new item in Xanathar's (Common Magic Items, pp.137-141),
Tasha's (Magic Items ch.3, pp.120-138), SCAG (spiked armor sidebar p.122 +
12 instruments pp.124-125). EEPC has no items (25pp: races + spells only;
zero "gp"/"magic item" hits) so it contributes no entries/expected.

## Completeness
- `expected` is built from the books' own alphabetical tables by a code path
  independent of the entry parser (table row-triples for XGE; Yes/No-anchored
  walk for Tasha; fixed sidebar/instrument lists for SCAG).
- Result: 108 entries / 108 expected, 0 missing (XGE 48, Tasha 47, SCAG 13).
- Raw "type-line" grep is NOT a clean independent counter here: XGE table
  cells repeat bare `Wondrous item` per row (102 bare cells pp.137-142),
  Tasha type-lines wrap mid-line (`...attunement by a` x17), and captions
  reprint type-lines — so the tables above are the authoritative check.

## Deliberate exclusions (other slices own them)
- XGE MINOR ITEMS, COMMON table also lists 4 common DMG reprints (Potion of
  climbing/healing, Spell scroll cantrip/1st) — owned by the DMG slice.
- The same two-column table interleaves 10 uncommon+ DMG items from the
  MINOR ITEMS, UNCOMMON table (Ammunition +1/+2, Bag of beans, Bead of force,
  Chime of opening, Elixir of health, Folding boat, Heward's handy haversack,
  Horseshoes of speed, Necklace of fireballs) — excluded: none is common,
  none has an XGE description heading, all are DMG items.

## OCR/page quirks handled in the parser
- XGE: `B OOT S OF FALSE TRACKS`, `REWARD'S HANDY SPICE POUCH`,
  `ORB OFT!ME`, `Wond rous item`, `MINOR ITE M S, UNCOMMON`, wrapped
  `...spice/pouch`, `Pipe of smoke monsters` missing newline, `Ammunition , +l`.
- Tasha: `llluminator's Tattoo` (lowercase-L OCR), `DEMONOMICON OF lGGWILV`,
  `0EMONOMICON` caption dup, `PLANECALLER1S CODEX`, `MIGHTY SERVANT OF LEUK-0`,
  `TEETH OF DAH LVER-NAR`, rarity/coverage-table column interleave on p.119
  (step-back over rarity words to the name).
- SCAG spiked armor: Cost 75gp / AC14 / Dex max 2 / 45lb parsed from sidebar.
