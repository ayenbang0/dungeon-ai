# spells-tasha-eepc-scag-others — notes

## Current scope: 22 entries (Tasha 17 + SCAG 4 + GGR Encode Thoughts)
Since the duplicates fix (below) this unit no longer emits the EEPC spells or the
Volo/WGtE sidebars. Its `books` list is now Tasha, SCAG and GGR (the books its
entries' `source`/`also` cite). The top-level unit shape is unchanged.

## Duplicates fix: EEPC spells now live only in spells-xgte
All 43 EEPC spells (pp15-24), including the Wall of Water (Volo p117) and Gust
(WGtE p107) sidebar reprints, are reprinted in Xanathar's Guide. Both units used to
emit them, and the engine's catalog keys spells by normalized name, so the second
copy was dropped silently (this unit loads first, so the EEPC text won).
- Kept: ONE entry per name, the XGtE version (spells-xgte.json). It lists the
  EEPC page (and Volo p117 / WGtE p107 / GGR p68 where they apply) in `also`.
  XGtE's class lists (pp148-150) are the later ones; they add classes EEPC lacks
  (e.g. Sorcerer on Absorb Elements, Tidal Wave, Whirlwind).
- Removed here: the 43 entries and their 43 names in `expected` (the validator
  checks `expected` against this unit's own entries, so the names had to go).
  The 43 own-words summaries were removed from summaries/<unit>.json too.
- Guard: the parser still reads EEPC pp15-24 and pp12-14 and asserts that the
  spells found equal REPRINTED_IN_XGTE, so a parse change can't drop one unnoticed.
- No code or test uses these names; src/ui/theme.ts only maps the EEPC book id to
  its abbreviation, which still appears via `also`.

## Classes
- Tasha's 17 entries: the p106 Spells table, checked against the rendered page
  (Tasha PDF page 106). All match.
- SCAG cantrips (Booming Blade, Green-Flame Blade, Lightning Lure, Sword Burst):
  SCAG gives Sorcerer, Warlock, Wizard; the Tasha p106 table (the later list for
  the same spells) adds Artificer. The entry now has the union (4 entries changed),
  like XGtE winning over EEPC.
- Encode Thoughts (GGR): no class list in GGR (guild spell table only), so classes stay empty.

## Mechanics fixes (8), via the new summaries "mech" override (key -> value, null drops the key)
Convention as in the PHB units: `damage` = parts dealt together by the cast's own
attack/save; alternatives collapse to one part; later triggers go to the summary.
- Blade of Disaster (Tasha p107): damage only 4d12 force per hit; the 8d12/12d12 were the crit bonus/total (crit on 18+; in the summary).
- Green-Flame Blade (SCAG p144): removed damage; at base level the leap deals only your spellcasting modifier, the 1d8 starts at 5th level.
- Intellect Fortress (Tasha p108): removed `save` (it grants advantage on saves; no save is made).
- Lightning Lure (SCAG p144), Mind Sliver (Tasha p109), Sword Burst (SCAG p144): added cantripTiers [2d8,3d8,4d8] / [2d6,3d6,4d6] / [2d6,3d6,4d6].
- Spirit Shroud (Tasha p109): added damage 1d8 "radiant, necrotic, or cold (chosen)" (extra damage on hits within 10 feet).
- Tasha's Otherworldly Guise (Tasha p117): removed conditions (charmed/poisoned are immunities it grants, not imposed).
Summaries with numbers added: Blade of Disaster, Spirit Shroud, Lightning Lure, Sword Burst.

## Stats
Level, school, casting time, range, components, duration, concentration and ritual of
all 22 compared with the page text: no mismatch.

## Stray spells (outside Tasha/SCAG)
- Encode Thoughts — GGR p48 sidebar (entry here).
- Chaos Bolt — GGR p68, reprinted in XGtE p152; owned by spells-xgte (GGR p68 in its `also`).
- Gust — WGtE p107; Wall of Water — Volo p117: XGtE-owned (see above).
- No other book contributes a spell: full 19-book `find_pages` scan found hits only in PHB/XGE (other units) and the books above.

## Data gaps / artifacts
- Summon Beast (Tasha p110): text layer drops the choice/ally/initiative sentences — block 44 ends mid-word ("choose an envir"). Summary notes the environment choice (grounded in the Bestial Spirit stat block: Air/Land/Water-only traits); mechanics unaffected.
- Summon Beast "At Higher Levels" sits in a size-22.8 art-contaminated block on p111 (recovered by phrase match, junk prefix stripped).
- Booming Blade: the 1d8 thunder is a movement trigger, not cast damage; kept in mechanics as printed (no attack/save, so the engine treats it as narrative).

## Expected-source independence
`expected` comes from each book's own lists, not the entry parser: Tasha p106 spell table (21 rows), SCAG's 4 cantrip headings, GGR p47 Dimir guild table (Encode Thoughts). 21 + 4 + 1 - 4 SCAG/Tasha overlaps = 22 = entries.
