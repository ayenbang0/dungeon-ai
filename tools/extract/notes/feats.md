# feats — notes

## Coverage
75 unique feats. Sources checked with `find_pages(book, r'Prerequisite:')`:
- player-s-handbook pp166-171: 42 feats (PHB ch.6 feat section; every heading extracted).
- xanathar-s-guide-to-everything pp74-76: 15 racial feats (from the Racial Feats table p74).
- tasha-s-cauldron-of-everything pp80-82: 15 feats (FEATS section).
- wayfinders-guide-to-eberron p110 (Greater Dragonmark) + p112 (Aberrant Dragonmark).
- element-al-evil-player-s-companion p7: Svirfneblin Magic (origin); reprinted in
  sword-coast-adventurer-s-guide p116 and mordenkainen-s-tome-of-foes p115 (listed in `also`).
- volo-s-guide-to-monsters, guildmasters-guide-to-ravnica (its Prerequisite hits are
  guild-spell lists, not feats), all six adventure books, tortle/ancestral packages: no feats.

## Independent count check
- PHB caps-heading scan pp166-171: 43 = 42 feats + "FEATS" header. Agrees.
- TCoE caps-heading scan pp80-82: 16 = 15 feats + "FEATS" header. Agrees.
- XGtE caps-heading scan pp74-76: 13 + table header; 3 headings missed by the strict
  caps regex due to OCR glyphs in raw ("DWARVEN FORTITUDE" split across columns,
  "0RCISH FURY" with digit-zero, "Woon ELF MAGIC" ligature). All three verified
  present by reading pp75-76 text directly and are in `expected` from the p74
  Racial Feats table, so no entry is missing.
- Prerequisite-line page sets match the feat pages in each book (other hits are
  class prerequisites / infusion prerequisites, excluded by page range).

## Prerequisite strings
Cleaned from OCR (e.g. "Proliciency" -> "Proficiency", "ar higher" -> "or higher").
Aberrant Dragonmark prerequisite is "No dragonmark" (must not already have one),
per WGtE p112 feat text.
Greater Dragonmark prerequisite is "8th level, a dragonmark" (WGtE p110, image).

## 2026-12 audit pass (fix brief)
All 75 feats: numbers checked with a script against page text, then wording
read: PHB pp166-171, XGtE pp74-76, TCoE pp80-82, EEPC p7, WGtE pp110, 112
(images). Remaining featnum hits are OCR "ld4"/split headings/garbled WGtE text,
each checked by eye.
Fixed in summaries/feats.json: Grappler benefit 3 (target no larger than one
size larger, PHB p168); Dragon Fear benefit 2 (XGtE p75); Second Chance
benefit 2 (regain on initiative or short/long rest, XGtE p76); Flames of
Phlegethos benefit 3 (XGtE p75); Martial Adept summary "Battle Master".
TCoE fixes: Crusher (move to an unoccupied space; crit advantage lasts until the
start of your next turn, p80), Slasher (both effects end at the start of your
next turn, p82), Poisoner (adds poisoner's kit proficiency and "1 minute or
until you hit", p81).
