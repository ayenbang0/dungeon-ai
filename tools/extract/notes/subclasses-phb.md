# subclasses-phb — extraction notes

## Coverage
- 40 subclasses extracted, one per PHB-printed subclass across all 12 classes
  (Barbarian 2, Bard 2, Cleric 7, Druid 2, Fighter 3, Monk 3, Paladin 3,
  Ranger 2, Rogue 3, Sorcerer 2, Warlock 3, Wizard 8).
- `expected` = the 40 names; an independent check (scan of large/bold title
  headings on PHB class-chapter pages) finds exactly these 40 titles, and
  every entry's feature names + granted-spell names were asserted present
  (modulo documented OCR quirks) in the raw text of that subclass's pages.

## EEPC
- elemental-evil-player-s-companion contains no subclasses (spells + races
  only). Scan of large headings for path/college/domain/circle/archetype/
  tradition/oath/origin/patron/school/bloodline finds nothing. `books`
  still lists both slugs per the task; all entries source to the PHB.

## PDF extraction quirks (handled via alias fragments in the parser)
- Warlock patrons' spell tables span page breaks; Archfey section is
  pages 109-110 (title on 109, features on 110).
- Archfey feature is "Beguiling Defenses" (plural) per the heading.
- Single-character OCR drops/garbling in spell-table rows, e.g.
  "nondeteetion", "po/ymorph" (missing l), "plont growth" (Archfey/Warlock
  table only; Land table row reads "pike growth"), "WAFOFSTONE",
  "PHANTASMAFORCE" (GOO) vs "phantosmal" (Archfey), "MINORIJLUSION",
  "SIENCE", "Tasha's hideous /aughter" (missing l), "c/oudki//".

## Paraphrase
- All `summary`/`text` prose is condensed original wording (<=60 words);
  spell names, levels, dice/DCs and other mechanics transcribed exactly.
