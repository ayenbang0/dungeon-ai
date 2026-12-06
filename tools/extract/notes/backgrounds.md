# backgrounds: notes

Counts: 44 entries, 44 expected names, validate exits 0.
Per-book "Skill Proficiencies:" label counts match base entries (PHB 13, SCAG 12, Ravnica 10, ToA 2 base + 2 variants).

Known gaps and ambiguities:
- Far Traveler (SCAG p149): the three d6 tables are not parsed; `suggestedCharacteristics` is a pointer, not table data.
- Faction Agent / Cloistered Scholar / Inheritor / Urban Bounty Hunter / Knight of the Order: skill and tool choices are prose ("one of Arcana, History, Nature, and Religion, as appropriate..."), kept as written in `skills`/`tools`.
- Variant deltas applied by hand in `main()`: Investigator (City Watch variant, Investigation instead of Athletics), Knight (Noble variant, Retainers feature). Spy, Gladiator, Pirate, Dust Digger, Guild Merchant, Anthropologist-family variants inherit mechanics from the base entry when their span has none.
- Ravnica guild-specific equipment items are kept with their OCR-cleaned parenthetical notes (e.g. "Azorius-minted 1-zino coins").
- Source page 137 Knight is printed inside the Noble VARIANT block; `source.page` is the variant's heading page.
- Equipment for Charlatan's "Tools of the con" item keeps its full parenthetical as one item.
- OCR fixes live in `OCR_FIXES`; any word not in that list would appear misspelled in `equipment`/`languages` text. Re-check if the raw text changes.
