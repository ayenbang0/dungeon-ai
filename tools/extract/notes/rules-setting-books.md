# rules-setting-books: COMPLETE (with the listed exclusions)

Output: data/rules/rules-setting-books.json, 315 entries, 315 expected names, 0 missing; validator exits 0.
Entries are authored in tools/extract/summaries/rules-setting-books.json and built by tools/extract/rules-setting-books.py.
Page numbers are 1-based PDF pages. Offsets: GGtR, Volo's, MToF and SCAG are printed page + 1; WGtE has no offset.

## Per-book counts (entries = expected)
| Book | Entries | Where `expected` comes from |
|---|---|---|
| ancestral-weapons-final-v1-2 | 161 (27 chapter or sidebar sections + 134 upgrades) | Contents p.3 + Upgrade List pp.8-9 (133 names parsed from raw text) + 1 upgrade that is described but not listed (Vicious (level 2), p.18) |
| guildmasters-guide-to-ravnica | 57 | Contents pp.3-4 + each guild's Guild Spells and Rank and Renown headings |
| volo-s-guide-to-monsters | 40 | Contents p.4 + chapter 1-2 heading lists |
| wayfinders-guide-to-eberron | 22 | Contents p.3 + chapter heading lists (page images) |
| mordenkainen-s-tome-of-foes | 15 | Contents p.4 |
| sword-coast-adventurer-s-guide | 14 | Contents p.4 (page image; text layer garbled) |
| the-tortle-package | 5 | Heading list pp.2-21 (no contents page) |
| elemental-evil-player-s-companion | 1 | Contents p.2 (Spell Lists only; races and spells are in other units) |

The 15 original entries are kept unchanged (GGtR Guild Membership through Losing Renown, AW overview sections, Tortle Random Encounters, WGtE Powers of the Mark, Intuition Dice, Dragonmark Appearance).

## Independent cross-checks
- AW: the Upgrade List has 133 names; the descriptions chapter has 134 upgrades. Vicious (level 2) (Tier 4, p.18, 4 spirit points, extra 4d6 on a natural 20) has a description but no list entry, so it is added to expected through AW_DESCRIBED_NOT_LISTED in the build script.
- GGtR: 10 guild spell tables and 10 rank and renown sections, one per guild. There are 56 chapter 4 tables (adventure locations, villains, assignments, hooks and range tables), whose row counts were read line by line from page images. The unit holds 95 GGtR tables in all.
- WGtE: 3 original sections + 19 new ones = 22.
- No duplicate ids. Every table row has as many cells as its table has columns.

## Spot-checks (field by field against page images or raw text)
- GGtR p.94, Simic Guild Spells: every row matches.
- GGtR p.13, Random Height and Weight: all 6 rows match, including the Simic hybrid row "as humanoid base option".
- WGtE p.47: the Schema Creation Requirements, Magic Item Ingredients, and Magic Item Crafting Time and Cost tables match, including the asterisk footnote.
- WGtE p.110, Greater Dragonmarks Benefits: all 12 rows match, including the Leomund's secret chest note.
- Volo's p.91, Orc Trophies: all 10 rows and the context text match.
- MToF p.64, Elven Trinkets: all 8 rows match (the OCR reads "l" for 1 and "S" for 5).

## Printed quirks kept as printed
- WGtE p.47: the Legendary crafting time is printed as 20 workweeks (XGtE gives 50). This is noted in the entry text.
- WGtE p.11, Debts table row 10: printed "you're lover's problem".
- GGtR p.13: the weight formula is printed as (base weight + height modifier in pounds) × weight modifier. The entry gives this and also the usual reading.
- GGtR Simic Rank and Renown: the Clade Leader prerequisite is printed as "Rank 2 and renown 50+".
- AW: two upgrades are printed with the same name, Spell Storing (level 4), and the Tier 4 one describes a 5th-level spell. The Volcanic Blade example says the extra fire damage is d4, but Infusion (level 1) grants d6, and the example lists Proficient (level 1) at 1 point although it costs 2. The Sunstaff total is printed as 12, but its parts add up to 13.
- SCAG: month 9 is printed as "Elient".
- MToF: the Githyanki Ideals column is labelled "Trait" and the Githzerai Personality Traits column is labelled "Flaw" as printed.

## Excluded (lore, graphics, or content in other units)
- GGtR: the "What's Important to Me?" flowchart questionnaire (a graphic), Ravnica's Calendar, guild lore and Enemies and Allies, the Krenko's Way adventure (TOC "Guildless Villains"), campaign villain prose, and the contacts tables (backgrounds unit).
- WGtE: the Calendar of Galifar, Names in the Five Nations, All About the Houses, the Mourning prose (pp.14-16 hold no mechanics, so the "Mournland effects" in the brief are lore only), the Greater Dragonmark and Aberrant Dragonmark lore (pp.109, 111), and the Sharn districts. Races, feats (Greater and Aberrant Dragonmark), backgrounds (House Agent) and magic items belong to other units.
- WGtE pp.157-163, The Streets of Sharn: three 2d20 flavour tables (rows 2-40). The text layer is garbled, so the tables were left out as flavour. The lore unit does not have them either, so this is an open gap.
- WGtE p.8, Hero Points: covered only as a pointer to the DMG chapter 9 rule, inside Optional Rule: Environmental Elements.

## Gaps noticed in other units (not fixed here; their files were not touched)
- Backgrounds: GGtR guild backgrounds lack guild spells, suggested characteristics and contacts. The Simic Research Options table (p.94) is background content.
- Items: the GGtR items (keyrunes, signets and others), the WGtE items (Imbued Wood, Orb of Shielding, common items, eldritch machines) and the AW example items are missing.
- Feats: Greater Dragonmark and Aberrant Dragonmark are summaries only. The Greater Dragonmarks Benefits table is in this unit.
- lore-eberron has lore-only entries for Magewrights, Magic in Khorvaire, The Magical Economy and Wandslingers. The rules versions here use different titles (Magewright Spellcasting, Wide Magic, Not High Magic, Magical Services in Khorvaire, Wandslinger Characters).
- lore-ravnica-mtof-volo also has an entry called "Guild-Based Adventures" (a short lore summary). This unit's entry of the same name has the GGtR p.124 tables.
