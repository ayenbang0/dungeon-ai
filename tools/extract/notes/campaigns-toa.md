# campaigns-toa notes

Status: validate exits 0; 15 expected names, 0 missing; 67 encounters, all list monsters; 14 chapters; 147 locations.

Gaps and caveats:
- `expected` is built from the book's contents page and chapter/level/appendix headings. The independent heading scan in the parser matches 127 raw heading lines, because page running headers repeat each chapter name. The heading scan is not a true count; the 15 expected names are the contents-level sections.
- Not every location, encounter, or quest was re-read against raw text one by one. Several summaries were authored from block samples and may contain inaccurate prose or mechanics; re-check against the PDF text before relying on them.
- Appendix B random-encounter tables (d100 rows by terrain) are not extracted as table rows. Only the named encounter entries are included.
- Appendix C item stats (Amulet, Ghost Lantern, Mask, Scorpion Armor, Staff) are recorded only as summaries, not full item mechanics.
- Several levelRange values and page numbers were set by hand from heading positions and not checked.
- Summaries assembled from tools/extract/toa_p1–p5.json into summaries/campaigns-toa.json; the parser reads the merged file via common.load_summaries.
