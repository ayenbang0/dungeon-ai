# items-dmg-magic-d-k — extractor notes

60 entries (DMG pp. 160-179 + p. 224), 64 expected. Validator: 0 missing.

## Modeling decisions
- Hammer of Thunderbolts: type line is `Weapon (maul), legendary` with NO
  attunement; attunement is required only for the Giant's Bane property
  (belt + gauntlets). So `attunement` is omitted; the property text notes it.
- Eye and Hand of Vecna (p. 224): one combined entry (kind `artifact`),
  matching the book's single heading. Its table row lists the pair together.
- Dusts/eyes/gloves: separate headings = separate entries (Dust of
  Disappearance, Dryness, Sneezing and Choking; Eyes of Charming, Minute
  Seeing, Eagle; Gloves of Missile Snaring, Swimming and Climbing, Thievery).
- Figurine/Ioun/Instrument/Horn variants listed under one heading stay one
  entry; table variant spellings go in `expected` via aliases.

## Table evidence gaps (all in Magic Item Tables, pp. 144-149)
Four table rows exist ONLY as OCR-mangled text, so they enter `expected`
via TABLE_ONLY_VARIANTS rather than parsed rows:
- `Instrument of the bards (Cii lyre)` = Cli Lyre (cf. clean `Cli lyre` in
  the instrument detail table, p. 176)
- `Instrument of the bards (OIIamh harp)` = Ollamh Harp (cf. the 7-harp
  closed set; other 6 rows are clean)
- `Horn ofValhalla (bronze)` / `(iron)` (missing space; clean Silver-or-Brass
  row exists)
Fragments `iiEIIDBAND` / `Foe>< LUCAN` (= Fochlucan Bandore captions) map to
Instrument without adding expected names; `IRoN GoLEMs` (Manual of Iron
Golems) and `GIIINT STRENGTH` (Belt of Storm Giant Strength) belong to other
slices and are ignored for H2.

## OCR notes
Heading/type lines with mangled category words (`.J.rmor`, `"ondrous`,
`Veapon`, `attunem ent`) are matched spaceless in the parser; see
`is_typeline`. Split heading/type across columns (Dwarven Thrower) uses
column-aware reading order. H1 counts 280 records, 60 claimed, 0 stray D-K.

## Fixes 2026-12-06 (data worker)
- Variant entries added (were alias-only): Horn of Valhalla (Silver) rare, (Brass) rare, (Bronze) very rare, (Iron) legendary (p.175 table, berserkers 2d4+2 / 3d4+3 / 4d4+4 / 5d4+5); Instrument of the Bards (Anstruth Harp) very rare, (Canaith Mandolin) rare, (Cli Lyre) rare, (Doss Lute) uncommon, (Fochlucan Bandore) uncommon, (Mac-Fuirmidh Cittern) uncommon, (Ollamh Harp) legendary with their spell lists (p.176). Table F (p.146) prints "Mac-Fuimidh", p.176 prints "Mac-Fuirmidh" (both image-checked): the table spelling is kept as an alias.
