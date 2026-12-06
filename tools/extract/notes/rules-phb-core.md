# rules-phb-core: status (PHB pp.12-181)

Output: data/rules/rules-phb-core.json, 52 entries, 52 expected, 0 missing; validator exits 0.
Built by tools/extract/rules-phb-core.py from tools/extract/summaries/rules-phb-core.json. Tables that the text layer garbles were typed by hand from page images into the summaries file; the parser copies them in, so a re-run reproduces them.
Page numbers are 1-based PDF pages: PHB PDF page = printed page + 1.

## Page fixes (source.page held the printed page; it now holds the PDF page)
beyond-1st-level 15->16, charisma 180->179 (the CHARISMA heading is on PDF p179), expenses 157->158, feats 165->166, multiclassing 163->164, wealth 143->144.

## Added (25 entries)
- Character creation: Determine Ability Scores (p14; Ability Score Point Cost, Standard Array, Ability Score Summary), Hit Points and Hit Dice (p13), Proficiency Bonus (Character Creation) (p13).
- Chapter 4: Height and Weight (p122), Alignment (p123), Languages (p124; Standard and Exotic Languages).
- Chapter 5: Starting Wealth by Class (p144), Armor Rules (p145; Donning and Doffing Armor), Variant: Equipment Sizes (p145), Weapon Proficiency and Weapon Properties (p147), Improvised Weapons (p148), Silvered Weapons and Special Weapons (p149), Adventuring Gear Rules (p149), Equipment Packs (p152), Container Capacity (p154), Trade Goods (p158), Services (p160), Trinkets (d100, pp.160-162).
- Chapter 6 multiclassing (pp.164-165): Multiclassing Prerequisites, Multiclassing Proficiencies, Multiclassing Hit Points and Hit Dice, Multiclassing Class Features, Multiclass Spellcasting (20-row slot table).
- Expenses (p158) gained the Lifestyle Expenses and Food, Drink, and Lodging tables.

## Verification
- Every table's numbers were compared with the PDF text of its page and the neighbouring pages. All numbers are present except in Random Height and Weight (p122), whose text layer lacks 7 values.
- Checked row by row against page images: Random Height and Weight (p122, all 12 rows), Multiclassing Prerequisites (p164, all 12 rows; its text layer is garbled), Multiclassing Proficiencies (p165, all 12 rows).
- Trinkets: 100 rows covering 01-100.

## Not in this unit
- The Ch1 steps "Choose a Race", "Choose a Class", "Describe Your Character", "Choose Equipment" and "Come Together" (pp.12-16) have no entries of their own; Step-by-Step Characters gives the outline.
- Ch4 Personality Traits, Ideals, Bonds, Flaws and the Backgrounds rules (pp.123-127). Individual backgrounds are in the backgrounds unit.
- Individual armor, weapons, gear, tools, mounts and vehicles are items (data/items/items-phb-equipment.json). Individual feats are in the feats unit.
