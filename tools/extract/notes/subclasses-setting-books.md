# subclasses-setting-books — gaps and ambiguities

## expected derivation
None of the 7 books prints a consolidated "subclass list", so `expected` is built
by an independent pass (`build_expected`): each entry's own section heading is
searched in the book's full raw text (whitespace-insensitive), and the four
zero-subclass books are asserted to contain none of the 15 headings.

## Heuristic cross-check
Independent count of choice/level-gate lines ("choose this path/domain/archetype/
tradition/oath at Nth", "Starting at 1st/2nd/3rd level", etc.) in the slice page
ranges = 20 vs 15 entries. Difference is expected: several entries carry 2+ such
lines (e.g. Arcana Domain: "choose at 1st" + "Starting at 2nd"; Crown: "take this
oath at 3rd" + "Starting at 3rd level" for Turn the Tide). All 15 headings found;
no extra subclass headings exist in the ranges.

## Deliberate exclusions (not entries)
- SCAG Elk/Tiger options (p123): expansions of the PHB Path of the Totem Warrior,
  not standalone subclasses.
- SCAG "Banneret" (p129): generic name for Purple Dragon Knight, same entry (noted).
- GGR ch1 class-by-guild tables: all non-PHB rows are marked as Xanathar reprints,
  belonging to another slice; only Order Domain + Circle of Spores originate here.
- WGE dragonmarks (ch1 feats?/race options) are feats/race-variant mechanics, not
  subclasses; no Artificer subclass appears in WGE (matches its 2019 pre-Tasha text).
- DMG Eladrin/Aasimar examples are race options, not subclasses.
- MToF, Volo, Tortle Package: zero subclass-type headings (verified by scan).
- SCAG has no new Ranger or Bard subclasses.

## OCR notes
- DMG Death table: "blindnessjdeafness" (/ read as j), "anti life shell",
  "cloud kill" — normalized in parser comparison.
- DMG "INESCAPABLE DESTRUCTION" extracted as "ESC APABLE DESTRUCTION"; fuzzy
  heading check tolerates leading-letter OCR drops.
- GGR headers are letterspaced ("ORDER D O M AIN SPELLS"); anchors match
  whitespace-insensitively.

## Fix pass
- The Undying expanded spells (SCAG PDF p.140) are printed by spell level; grantedSpells now uses
  warlock class levels 1/3/5/7/9 (parser converts at return of check_spells), like the other units.
- Granted spells compared with page images: Arcana Domain (SCAG), Death Domain and Oathbreaker (DMG),
  Oath of the Crown (SCAG), Order Domain (GGR), The Undying; all match. Death Domain feature levels
  (Inescapable Destruction 6, Divine Strike 8, Improved Reaper 17) checked on the DMG p.97 image.
