# backgrounds: notes

Counts: 45 entries (44 + House Agent), 45 expected names, validate exits 0.
Per-book "Skill Proficiencies:" label counts match base entries (PHB 13, SCAG 12, Ravnica 10, ToA 2 base + 2 variants).

Known gaps and ambiguities:
- Far Traveler (SCAG p149): the three d6 tables are not parsed; `suggestedCharacteristics` is a pointer, not table data.
- Faction Agent / Cloistered Scholar / Inheritor / Urban Bounty Hunter / Knight of the Order: skill and tool choices are prose ("one of Arcana, History, Nature, and Religion, as appropriate..."), kept as written in `skills`/`tools`.
- Variant deltas applied by hand in `main()`: Investigator (City Watch variant, Investigation instead of Athletics), Knight (Noble variant, Retainers feature). Spy, Gladiator, Pirate, Dust Digger, Guild Merchant, Anthropologist-family variants inherit mechanics from the base entry when their span has none.
- Ravnica guild-specific equipment items are kept with their OCR-cleaned parenthetical notes (e.g. "Azorius-minted 1-zino coins").
- Source page 137 Knight is printed inside the Noble VARIANT block; `source.page` is the variant's heading page.
- Equipment for Charlatan's "Tools of the con" item keeps its full parenthetical as one item.
- OCR fixes live in `OCR_FIXES`; any word not in that list would appear misspelled in `equipment`/`languages` text. Re-check if the raw text changes.

## 2026-12 audit pass (fix brief)
All 44 earlier entries checked against PDF pages: PHB 128-142, SCAG 146-155,
GGR 33-97, ToA 192-193.
- Added House Agent (WGtE p94, image) as a `MANUAL` entry in the parser:
  Investigation + Persuasion; tool pair by house (one string); equipment fine
  clothes, house signet ring, ID papers, purse with 20 gp; feature House
  Connections. Characteristics: WGtE p95.
- Guild Merchant (PHB p134): tools/equipment deltas (navigator's tools or a
  language instead of artisan's tools; mule and cart instead of artisan's tools).
- Knight of the Order (SCAG p152): merged split "A signet" + "Banner or seal"
  into one item.
- Gladiator (PHB p132): instrument item notes the unusual-weapon swap.
- Dust Digger (ToA p193): adds the d8 Signature Item table item.
- Features rewritten for accuracy: Boros Legionnaire, Rakdos Cultist,
  Entertainer, Gladiator; summaries: Guild Merchant, Knight.
- Not entries, need a schema place:
  - HotDQ App A (p88) has no full backgrounds: only a bond table and two
    optional replacement features.
  - WGtE "Sharn Backgrounds" (pp124-130) are d4 Sharn story-hook tables for
    the 13 PHB backgrounds, with no mechanics.
