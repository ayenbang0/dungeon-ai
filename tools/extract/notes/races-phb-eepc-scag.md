# races-phb-eepc-scag — notes

## Page numbers
All `source.page` values are PDF page numbers (the `=== PAGE n ===` separators in
`raw/<book>/text.txt`), not printed book page numbers.

## Count heuristic
- PHB pp.19-44 prints 20 "Ability Score Increase" mentions for 19 entries: the
  Variant Human sidebar (PDF p.32) names the human ASI line it replaces.
- EEPC pp.3-11 prints 8 ASI lines for 8 entries (Aarakocra, Deep Gnome, Genasi,
  Air/Earth/Fire/Water Genasi, Goliath).
- SCAG pp.104-121 prints only 3 ASI lines (Duergar p.105, Svirfneblin p.116,
  Ghostwise p.111). Shield/Gold Dwarf, Moon/Sun Elf, Lightfoot/Strongheart
  Halfling, Forest/Rock Gnome, Wood Elf, Drow, Half-Elf, Half-Orc, Tiefling,
  Dragonborn, Human reuse PHB mechanics by reference ("have the racial traits
  of ... in the Player's Handbook"); they are still extracted as entries (Shield,
  Gold, Moon, Sun, Strongheart are new Faerun names) with mechanics copied
  from their PHB equivalents.
- DMG pp.285-287 prints 2 ASI lines (Eladrin p.286, Aasimar p.286).

## Merges / scoping decisions
- "Deep Gnome" (EEPC p.7) and SCAG "Deep Gnome (Svirfneblin)" (p.116) are one
  entry (EEPC source, SCAG in `also`); mechanics are identical (Dex +1, superior
  darkvision 120, stone camouflage, Undercommon).
- "Strongheart Halfling" (SCAG p.110) is the Faerun name for PHB Stout Halfling
  mechanics; kept as its own entry with parent Halfling.
- "Shield Dwarf" = PHB Mountain Dwarf mechanics; "Gold Dwarf" = PHB Hill Dwarf
  mechanics; "Moon Elf"/"Sun Elf" = PHB High Elf mechanics (SCAG text).
- PHB p.21 "Duergar" gray-box is lore only (not playable in PHB); playability
  comes from SCAG p.105, hence the "Duergar" entry is sourced to SCAG.
- Avariel, Lythari, Sea Elves, Star Elves, Wild Elves (SCAG p.107 sidebar) are
  lore mentions with no traits; not extracted.
- SCAG Half-Elf Variants (p.117: Keen Senses / elf-trait swaps / swim speed in
  place of Skill Versatility) and Tiefling Variants (p.119: Feral, Devil's
  Tongue, Hellfire, Winged) are options replacing base traits, not named
  subraces; covered by the base Half-Elf/Tiefling entries, not separate entries.
- Aasimar (DMG p.286) and Eladrin (DMG p.286) are "example" race/subrace builds
  but are the only playable versions of those races in these four books.
- Nine PHB human ethnicities (Calishite..Turami) and SCAG ethnicities/languages
  (pp.111-113) are naming/culture tables, not subraces; not extracted.
