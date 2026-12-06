# items-setting-books: INCOMPLETE

Status: 24 entries, 12 expected names, validate exit 0. The slice is NOT complete.

## Covered
- ancestral-weapons-final-v1-2: 4 example weapons x 4 rarity tiers = 16 entries (PDF pages 26-29). Expected = Ch. 6 contents list.
- volo-s-guide-to-monsters: Mind Blade, Mind Carapace Armor, Mind Lash, Shield of Far Sight (p.82). Expected = the magic-item headings on p.82.
- mordenkainen-s-tome-of-foes: Greater Silver Sword (p.90), Silver Sword (p.90, prose, no rarity printed), Infernal Tack (p.168), Wand of Orcus (p.154, statblock).

- guildmasters-guide-to-ravnica ch.5 Treasures (added 2026-12-06): Guild Keyrune (p.178, rarity "varies") plus the ten guild keyrunes as their own entries (Azorius-Izzet p.178, Orzhov-Simic p.179; rarities from each paragraph header), Guild Signet (p.179), Illusionist's Bracers (p.179), Mizzium Apparatus/Armor/Mortar (p.180), Moodmark Paint, Pariah's Shield, Peregrine Mask, Pyroconverger, Rakdos Riteknife (p.181), Skyblinder Staff, Spies' Murmur, Sunforger, Sword of the Paruns, Voyager Staff (p.182). Type lines, bonuses, charges and recharge read from the text layer (clean on pp.178-182; "+l" is OCR for "+1"). Expected = GGR-sourced rows of the guild item tables (pp.176-178, image-checked) and the General Items table (p.175); rows marked DMG in those tables are DMG items and belong to the DMG units. Pages are PDF pages (printed page + 1 here: printed 177 = PDF 178).
- GGR guild charms (pp.174-175) are "Other Rewards" (supernatural gifts), not items: not added, listed in the report.
- wayfinders-guide-to-eberron ch.5 Magic Items (added 2026-12-06): pp.114-122 text layer is garbled (corrupted embedded font), so every type line and number was read from page images rendered to raw/_img/Wayfinders_<page>.png. Imbued Wood, Orb of Shielding (p.114); Band of Loyalty, Cleansing Stone, Everbright Lantern, Feather Token, Glamerweave, Shiftweave, Spellshard (p.115); Bag of Bounty, Inquisitive's Goggles, Keycharm (p.116); Rings of Shared Suffering, Scribe's Pen, Wheel of Wind and Water (p.117); eldritch machines Dimensional Seal, Mabaran Resonator (p.118), Master's Call, Spell Sink, Storm Spire (p.119) as kind "other"; Armblade, Docent (p.120, intelligent item -> kind "sentient"), Wand Sheath (p.122). Expected = these headings. Dragonshards (p.113) are materials, not items. Dragonmark-focus "requires a mark" for unattuned items (Bag of Bounty, Keycharm, Scribe's Pen, Wheel) is described in the summary only, since attunement isn't printed for them.
- Shield of Far Sight and Pariah's Shield use kind "shield" (the game equips kind "shield" to the off hand; "magic-armor" would go to the armor slot).
- Mizzium Apparatus weight 8 lb (p.180) via EXTRA; per-item property lists come from the "properties" arrays in the summaries file.

## Gaps (not extracted)
- volo-s-guide-to-monsters: mind flayer augmentation gear (Flensing Claws and similar) is nonmagical gear on p.82-83; not extracted.
- the-tortle-package: no magic items found in the text layer; p.18 text is garbled, not verified.
- mordenkainen-s-tome-of-foes: any other item blocks not found by heading search; the search was keyword-based, not exhaustive.

## Notes
- Mechanical facts (rarity, bonus, attunement, base item, charges) are entered as constants in items-setting-books.py from the printed stat blocks, not parsed from raw text. Prose is in summaries/items-setting-books.json.
- Base weapon categories (martial/simple) are PHB base item values, applied as printed by the base item name.
- Weapon damage dice and properties are not set: those are base-item values not printed in these books.
- Ancestral tiers share a name; entries are named "X (Tier)" with the base name as an alias so validate matches.
