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

## Fix pass
- Warlock expanded spells (Archfey, Fiend, Great Old One; PHB PDF pp.109-111) are printed by spell
  level; grantedSpells now uses the warlock class level at which each spell level opens (1/3/5/7/9),
  like every other subclass unit (parser: 2n-1 for className Warlock).
- Circle of the Land: the eight terrain lists (PHB PDF p.69, image-checked) are a choice that
  grantedSpells ({level, spells}) cannot express, so grantedSpells is now [] (it used to merge all
  terrains into one list). The per-terrain lists are written in the Circle Spells feature text and kept
  in the parser's LAND_SPELLS (each spell asserted present in the page text and in the feature text).
  Schema change wanted: an optional `option` string on grantedSpells items for such choices.
  data/spells/subclass-spells.json (another unit) already splits Land per terrain.
- Granted spells compared with page images: Knowledge, Life, Light, Nature, Tempest, Trickery, War
  domains; Devotion, Ancients, Vengeance oaths; Archfey, Fiend, Great Old One; all match. Way of Shadow
  (minor illusion; darkness, darkvision, pass without trace, silence) checked against the page text.
- Feature levels of all PHB subclasses checked against the headings/level lines; no mismatch.
