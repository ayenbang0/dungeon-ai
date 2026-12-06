# monsters-other-books: status BLOCKED (no data file written)

## Independent counts (line-start "Armor Class <n>" lines in my page ranges)
- dungeon-master-s-guide: 3 (p63 Larva, p164 Avatar of Death, p169 Giant Fly)
- xanathar-s-guide-to-everything: 1 (p170 Tiny Servant)
- tasha-s-cauldron-of-everything: 18
- guildmasters-guide-to-ravnica: 78
- the-tortle-package: 5 (Decapus, Geonid, Topi, Tortle, Tortle Druid)
- player-s-handbook: 25 (appendix D, pp305-312)
- sword-coast-adventurer-s-guide, elemental-evil-player-s-companion, wayfinders-guide-to-eberron, ancestral-weapons-final-v1-2: 0 hits (no stat blocks found by this anchor; not verified by reading)
Total: 130.

## Why no data file
- `tools/extract/monsters-other-books.py` runs, but the block parser is unreliable. On its last run it parsed 10 blocks and reported 118 problems. Several parsed blocks have wrong fields (e.g. BAT and FROG abilities/HP mixed with neighbouring blocks).
- Ravnica (78 blocks, pp167-257): two-column pages with font-encoded sidebars. Names and stat lines are garbled, so the raw text cannot be parsed reliably.
- Tasha's spell-summoned blocks (pp110-116, 133, 168): HP and ability lines are split across columns; several HP lines are missing.
- PHB appendix D (pp305-312): column interleave and OCR corruption (e.g. "~UASIT", "Armar Class").
- Tortle p21 Decapus block is preceded by a font-encoded sidebar; the summary text is unreadable.
- Summaries (`summaries/monsters-other-books.json`) not authored: none of the free-text fields (traits, actions) were condensed.

## Needed to finish
- A block-level reading pass per book (page-by-page, manual confirmation of each block's fields) or a parser that works from the PDF layer for those pages.
- Authored summaries for every trait and action.
- An `expected` list built from each book's own index (Ravnica index p4/p257, PHB appendix D list) rather than from the parser.
