# rules-xgte-tasha: status (INCOMPLETE, not validated)

No data/rules/rules-xgte-tasha.json written. No summaries/rules-xgte-tasha.json exists.

Blockers found:
- Registry page ranges (R(...) p0/p1) overlap heavily: many entries (ch2 sidebars, tools, rivals) share the same page span, so per-entry text from page ranges is the whole span, not the entry. Entry text cannot be attributed correctly until ranges are re-derived from heading blocks (size/bold) per entry.
- EXPECTED_T (Tasha headings) is empty; must be built from Tasha TOC (pages 3-4 contents, pages 8-23 chapter 1 headings).
- EXPECTED_X has 135 names; not reconciled against XGE TOC/heading lists.
- 294 registry entries need own-words condensed text (summaries) before the driver can write the unit; driver aborts with missing summary list.
- Table extractors (beasts, DC, tiers, patron, grid) were written but not run end to end; beasts parser rewritten and unverified.
- Rarity table (XGE p136) OCR has a missing "Minor" 5-10 cell and a "l" for "1"; needs manual check before trusting.
- Tiers: XGE random-encounter headers have OCR noise ("C O ASTAL", "UNOERDARK", "LEVELS l]-20").
