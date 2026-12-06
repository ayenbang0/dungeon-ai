# campaigns-lmop-wsc — notes

## expected derivation
- LMoP `expected` = adventure title + the 4 part titles from the book's own
  contents (PDF p.1). Finer TOC subsections (Goblin Ambush, Cragmaw Hideout,
  Redbrand Hideout, Triboar Trail, Old Owl Well, ...) are encoded as
  locations/encounters/quests inside those part chapters, so `entryNames`
  (title + chapter titles) still covers every expected name. Appendix A/B
  TOC entries (magic items, monster stat blocks) belong to other slices.
- WSC has no contents page; `expected` = title + the 7 bold section headers,
  located independently via `find_pages` (pp.2–6), a different method from
  the chapter builder.

## Approximations (monster names must be engine-lookupable)
- Nezznar (custom "Nezznar the Black Spider" stat block) → `Drow Mage`.
- Guz (custom half-orc) → `Berserker`; Noke (custom) → `Mage`; Bed Dragon
  Wyrmling (custom, Large, flying) → `Wyvern`; Shinebright (sheep w/ Pony
  stats) kept as NPC with stat `Pony`.
- Agatha → `Banshee`; Hamun Kost & Iarno → `Evil Mage` (book's own stat block);
  minor NPC stat blocks approximated with `Commoner`/`Guard`/`Spy`/`Priest`/
  `Druid`/`Noble`/`Veteran`, or their actual kind (Bugbear, Goblin, Wolf...).
- Redbrand Ruffian, Cultist, Evil Mage use the book's own Appendix B names.

## Deliberately not encoded as encounters
- Random wilderness tables (LMoP p.27) and the Dark Pool hazard (no combat).
- Thundertree farmhouse text says "eight twig blights" but "4 per round for
  3 rounds" (= 12); used 8 (matches the 200 XP award at 25 XP each).
- Social-only scenes (Baaaa-d News, After the Dust, Ewe are Very Clever,
  Not Like This) have empty encounter lists; the optional wand-backfire
  fight is encoded under Big Choices.
