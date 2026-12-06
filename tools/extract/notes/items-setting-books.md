# items-setting-books: INCOMPLETE

Status: 24 entries, 12 expected names, validate exit 0. The slice is NOT complete.

## Covered
- ancestral-weapons-final-v1-2: 4 example weapons x 4 rarity tiers = 16 entries (PDF pages 26-29). Expected = Ch. 6 contents list.
- volo-s-guide-to-monsters: Mind Blade, Mind Carapace Armor, Mind Lash, Shield of Far Sight (p.82). Expected = the magic-item headings on p.82.
- mordenkainen-s-tome-of-foes: Greater Silver Sword (p.90), Silver Sword (p.90, prose, no rarity printed), Infernal Tack (p.168), Wand of Orcus (p.154, statblock).

## Gaps (not extracted)
- guildmasters-guide-to-ravnica: Chapter 5 Treasures (PDF pp.173-186): Guild charms, Izzet/Golgari/Orzhov/Rakdos/Simic/Boros/Azorius/Selesnya/Gruul item tables and blocks (e.g. Alchemy jug, Mizzium apparatus, Mooddmark paint, Cleansing stone, Band of Loyalty, Wand of Wonder, Staff of Thunder and Lightning). NOT done.
- wayfinders-guide-to-eberron: Chapter 5 Magic Items (PDF pp.113-123): dragonshards, dragonmark foci, weapons, Wand of Animal Harmony-style items, etc. Several pages have a corrupted embedded font (PUA glyphs, e.g. p.114-123, p.60 table). Item names/text were not reliably recoverable. NOT done.
- volo-s-guide-to-monsters: mind flayer augmentation gear (Flensing Claws and similar) is nonmagical gear on p.82-83; not extracted.
- the-tortle-package: no magic items found in the text layer; p.18 text is garbled, not verified.
- mordenkainen-s-tome-of-foes: any other item blocks not found by heading search; the search was keyword-based, not exhaustive.

## Notes
- Mechanical facts (rarity, bonus, attunement, base item, charges) are entered as constants in items-setting-books.py from the printed stat blocks, not parsed from raw text. Prose is in summaries/items-setting-books.json.
- Base weapon categories (martial/simple) are PHB base item values, applied as printed by the base item name.
- Weapon damage dice and properties are not set: those are base-item values not printed in these books.
- Ancestral tiers share a name; entries are named "X (Tier)" with the base name as an alias so validate matches.
