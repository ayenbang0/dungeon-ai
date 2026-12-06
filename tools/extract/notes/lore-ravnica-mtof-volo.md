# lore-ravnica-mtof-volo — coverage notes

## Method
`expected` = curated headings from each book's Contents page and chapter
headings (GGR pp. 4-5, MToF p. 4, Volo pp. 4-6, EEPC p. 2, DMG ch. 2
pp. 43-67, Tortle Package full text), independent of the entry parser.
Cross-check: Volo ch. 1 lists exactly 9 ecology essays — all 9 present.
MToF ch. 1 covers 10 archdevils (incl. Asmodeus) + 8 demon princes —
all 18 present. Ravnica's 10 guilds + 10 guildmasters + 6 precincts —
all present.

## Known thin spots (all extracted anyway, flagged honestly)
- EEPC contains almost no prince lore beyond the Preface framing
  ("Princes of the Apocalypse", p. 2) plus elemental-plane ties in the
  genasi/race text. The 4 prince entries (Olhydra, Yan-C-Bin, Imix,
  Ogremoch) are sourced to EEPC p. 2 as the book's elemental-evil
  framing; full prince lore lives in the adventure book, out of slice.
- MToF "Giants, Dragons?" from the task: MToF has NO giant or dragon
  lore chapters (those live in books outside this slice). Giant lore is
  covered via Volo's "Giants of the Realms" essay instead.
- Orzhov leadership: the text layer names the Obzedat council clearly
  (pp. 72-77); Kaya's post-Obzedat role is not legible in the dump, so
  the entry is "The Obzedat" with Kaya noted in details.
- GGR text layer is noisy (ligature/encoding damage on pp. 2-3, 71+);
  page numbers above come from the Contents table, verified against
  chapter-start pages found by keyword search.
- Volo "Giants" essay start p. 19 confirmed ("GIANTS:" heading found p. 19).

## 2026-12 audit pass (fix brief)
- Yan-C-Bin removed: no book in `raw/` names it (grep of every text.txt), and
  no src/ or tests/ reference. Olhydra, Imix and Ogremoch re-sourced to the
  pages that actually describe them (MM p197; Volo p143 + ToA pp63, 220;
  MM p141 + EEPC p4 + MToF p112). The "thin spots" note above about EEPC p2
  sourcing is superseded.
- Sigil source page 67 -> 68; Dangwaru 8 -> 10 (also 2, 11).
- Rewritten for unsupported claims: Beneath the Streets, Dwarven Religion,
  Elemental Evil, Glasya, Kobolds, Orcs, Planeswalkers on Ravnica,
  The Shadowfell, The Snout of Omgar (Tortle pp2, 5), Tortle Customs and
  Beliefs (p3), Tortle Guides (pp4-5), Krenko's Way (GGR pp161-162; removed an
  invented "hires then betrays" claim).
- Tortle text is +8-shifted; decoded before reading.
- Added: Ahoyhoy (Tortle pp8-9), Diabolical Cults (MToF pp19-22), Princes of
  the Abyss (MToF pp25-27), Fiendish Cults (MToF p35), The Elven Outlook (MToF
  pp40-41). `write_unit` books now include every book an entry cites.
- Not done: Volo per-monster lore tables; GGR ch. 3/4 beyond existing entries;
  MToF race-lore tables (duergar clan names p85, gith p98, halfling p106,
  gnome p115). MToF Diaspora / Reverie / Seldarine headings appear on PDF
  37/37/44 vs META 36/36/43 (possible off-by-one, unchanged, needs a check).
