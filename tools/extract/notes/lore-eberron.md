# lore-eberron notes

## Coverage checks (independent of entry parsing)
- Nation `Capital:` lines on PDF pp. 22-38: 15 lines for 16 nation sections.
  The Shadow Marches section has no Capital line; every other nation section
  (incl. Demon Wastes `None`) has one. Entries cover all 16 sections plus a
  separate Mournland entry (Cyre's section is titled `Cyre (The Mournland)`).
- Plane headers on PDF pp. 56-58: 13 unique `X: The Y` headers, matching the
  13 plane entries (Daanvi, Dal Quor, Dolurrh, Fernia, Irian, Kythri,
  Lamannia, Mabar, Risia, Shavarath, Syrania, Thelanis, Xoriat).
- `expected` is the curated TOC/chapter-heading list (Contents pp. 3-4 plus
  named chapter headings); every expected name has an entry by construction.

## Ambiguities and approximations
- Dragonmarked houses have no separate chapter: house lore lives inside the
  ch. 4 mark sections (pp. 96-108), so each house entry's `source.page` is
  its mark's section page. The Twelve entry uses p. 90 (character creation).
- Faith subsection pages (Sovereign Host through Cults) are not in the TOC;
  pages 48-52 assigned from chapter order. Mark powers/mechanics and the
  ch. 4 rules material are left to the rules/race slices.
- Ch. 6 names only 5 quarter sections in the TOC (Central Plateau, Dura,
  Menthis Plateau, Northedge, Tavick's Landing); Skyway, the Cogs, and the
  City of the Dead are covered via `Sharn: Above and Below` (p. 140) with
  Skyway/Cogs as details and City of the Dead as its own entry.
- `A Quick Sharn Story` (p. 155) is a fiction example, summarized as such.
- Skipped as other slices' content: Sharn Backgrounds (p. 124, backgrounds
  unit), mark powers/mechanics (rules/race units), Appendix A reading lists
  and Appendix B/C glossary/crests (reference, not lore topics).
- The Sharn symbol-font blocks (pp. 131-140) are partly garbled in the text
  layer; quarter/tower summaries use TOC glosses plus readable passages.

## 2026-12 audit pass (fix brief)
Text layer is garbled; pages read via the dedup reader and rendered images.
Rewritten to remove claims not on the page (PDF pages): Aberrant Dragonmarks
(p111, also 112), Aundair details (p23), Daughters of Sora Kell and Sora Kell
(p28, also 41, 84), House Deneith (p104), House Tarkanan (p146), Lamannia
(p57, also 56), Lord of Blades (p25, also 18), Silver Flame (p49, also 36, 58),
Thrane (p36).
