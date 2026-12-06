# monsters-mtof notes

Mordenkainen's Tome of Foes, chapter 6 bestiary, PDF pages 117-253 (Abyssal wretch through Yagnoloth).
Parser: `tools/extract/monsters-mtof.py` (method in its docstring). Own-words text: `summaries/monsters-mtof.json`.

## Counts
- Entries: 139. Expected: 140 names (book index of stat blocks, PDF p4, united with the appendix creature lists,
  PDF pp254-255; OCR names canonicalised: Mcazel -> Meazel, Constructs Bronze scout -> Bronze scout, Winter cladrin ->
  Winter eladrin, Howlcr -> Howler, Oucrgar warlord -> Duergar warlord, Ducrgar xarrorn -> Duergar xarrorn,
  Femalesteeder -> Female steeder). All 140 matched.
- Independent count: 140 "Armor Class" lines in the stat stream = 140 names in NAMES (the run stops if they differ).
- Withheld (name kept in expected, entry left out): **Sacred statue** (p195). The page prints no Challenge line (the
  statue is a vessel for an eidolon), so cr/xp would have to be invented. Its type line ("Large construct, as the
  eidolon's alignment") is recorded in TYPE_LINES for when the schema allows a block without a challenge.
- Added this pass (read from the page images): **Elder tempest** (p201: INT 2, WIS 21 are absent from the text layer;
  the rest of the header and every item checked on the image) and **Skulk** (p228: type line "Medium humanoid,
  chaotic neutral" absent from the text layer; AC 14, HP 18 (4d8), CR 1/2 (100 XP) checked on the image).
- Every entry has a summary and own-words text for every trait/action/bonus action/reaction/legendary/lair item
  (937 items). CHECK reports 0 problems.

## Checks (every run)
Header: ability score vs printed modifier, HP dice average and CON bonus, hit die vs size, CR -> XP, saves and skills
vs ability mod + PB (or 2 x PB), passive Perception = 10 + Perception (or WIS mod).
Items: every number in authored text occurs in the raw slice; parsed save DC occurs in the text; to-hit = PB + STR/DEX
(or casting mod for spell attacks); save DC = 8 + PB + some ability mod; damage averages match their dice; melee
attacks have a reach and ranged attacks a range; a trait whose printed name carries a usage ("3/Day",
"Recharge 5-6") states it in its text (traits have no recharge field); spell save DC = 8 + PB + casting mod and spell
attack = PB + casting mod. Anything that fails is fixed or listed as a printed oddity (checked on the page image).
Speed, AC and sense ranges have no formula: an audit of every "Speed"/"Armor Class"/"Senses"/"Languages" line for
OCR digit confusions (S/O/l inside numbers, split numbers) found Zariel's fly speed (fixed, below); the speed values
of both units were also listed and the outliers read on the page.

## Page-image repairs and overrides
- VERIFIED_ABILITY_FIXES: Elder tempest INT 2, WIS 21 (p201). TYPE_LINES: Sacred statue (p195), Skulk (p228).
- Items printed on the page but missing from the text layer, authored from the image ("absent"): Hydroloth Magic
  Resistance, Magic Weapons, Secure Memory (p250).
- SIDEBARS (dropped from the stat stream): Graz'zt madness table p150, Orcus madness table p154, Zuggtmoy madness
  table p158, Amnizu devil-summoning variant p165, Geryon "Sound the Horn" variant p174, drow inquisitor
  yochlol-summoning variant p186, drow shadowblade shadow-demon variant p188, Githzerai enlightened lore p209,
  Nightwalker lore p217.
- BLOCK_LINES (OCR blocks that interleave both columns, re-placed line by line): Wastrilith p140 (one garbled line read
  from the image), Zuggtmoy p158, drow arachnomancer p183, drow favored consort p184, duergar stone guard p192, Oinoloth p252 (Languages/Challenge
  vs ACTIONS/Multiattack). SPLITS: p163 (green and red abishai share both columns).
- KIND_OVERRIDE / ITALIC_S_MAX: lines whose font size misclassifies them (p136, p140, p168, p170, p174, p180, p186,
  p214). Running heads and page numbers (< 7 pt in the page margins) are dropped.
- Text-layer repairs (RE_SUBS, each read on the image): e.g. "spellcast ing" p207, "non detection" p209, "within S feet"
  and "S feet" -> 5 (pp. 207-213, 228), "DC 1 S" -> DC 15 p219, "a l 5th-level" and "fireball,jly" p216, "Hjt:" p216,
  "+6 to it" -> to hit (The Lost p234, a printed typo), "spell save DC 161 +8" -> DC 16, +8 (larva mage p236), "(SdlO)" ->
  5d10 (pp. 237, 240), "cold, lire" -> fire (Oinoloth p252), "in a l 5-foot cube" (venom troll p246), "Ateack" p231,
  "fly 1 SO ft." -> fly 150 ft. (Zariel p181).
- Parser fixes this pass: spell lists split on commas outside parentheses (Retriever plane shift p223); "DC18" with no
  space (skull lord p231); ranged spell attack "range 120 feet" (star spawn seer p237); ACTIONS heading spaced as
  "A CTIONS" (p225) or "ACTION S" (p243); damage clauses joined by "while" kept whole (sorrowsworn pp232-234).

## Printed oddities (kept as printed; each checked on the page image)
Red abishai Bite "22 (5d10 + 6)" (p163); Deathlock mastermind Grave Bolts DC 16 (p130); Amnizu Taskmaster Whip +11
(p165); Hellfire engine Lightning Flail +11 (p166); Geryon Infernal Glare DC 23 (p174); Moloch Many-Tailed Whip DC 24
(p178); Zariel javelin printed with no reach (p181); drow arachnomancer Bite +7 (p183); drow favored consort hand
crossbow poison DC 13 (p184); drow matron mother Tentacle Rod +9 (p187); duergar despot innate DC 12 (p189); duergar
soulblade innate DC 12 / +4 (p191); Giff Musket "7 (1d12 + 2)" and Fragmentation Grenade DC 15 (p205); githyanki
supreme commander Silver Greatsword +12 (p207); ogre chain brute Fist "reach ft." with no number (p222); frost
salamander Freezing Breath DC 17 (p224); star spawn seer Comet Staff +11 (p237); Zaratan Spit Rock "31 (6d8 + 10)"
(p202); Choker CR 1 printed with 100 XP (p124); Orcus Arcana/Perception +12 and Wand +19 (p154); Yeenoghu CON 23 (+8),
INT 15 (+3) and the HP/Con save that follow the +8 (p156); drow inquisitor STR 11 (+1) and Death Lance +10 (p185);
summer eladrin passive Perception 9 (p197); water elemental myrmidon CON 15 (+3) and HP 127 (17d8 + 51) (p204); Howler
passive Perception 15 (p211); oblex spawn passive Perception 12 (p218); soul monger WIS 15 (+3) and its Wis save and
Perception (p227); stone cursed HP 19 (3d8 + 4) (p241); Oinoloth Medium with d10 hit dice and 126 (12d10 + 60) (p252).

## Changes against the committed data (HEAD), with pages
Whole-unit change: every free-text field was raw PDF text; it is now own-words text, with structured mechanics parsed
from the page. Entries added: Elder tempest (p201), Skulk (p228). None removed. expected unchanged (140).

Header values that changed (format-only changes are listed after):
- p120 Balhannoth, passivePerception: 12 -> 16
- p121 Berbalang, hp: {"average": 38, "dice": "1d8-11"} -> {"average": 38, "dice": "11d8-11"}
- p122 Boneclaw, saves: {"dex": 7, "con": 6} -> {"dex": 7, "con": 6, "wis": 6}
- p244 Dire troll, alignment: "chaotic evil ," -> "chaotic evil"
- p183 Drow arachnomancer, passivePerception: 12 -> 17
- p189 Duergar despot, alignment: "lawful evil .. > .. - •" -> "lawful evil"
- p224 Frost salamander, type: "elememal" -> "elemental"
- p224 Frost salamander, saves: {"con": 8} -> {"con": 8, "wis": 4}
- p208 Githzerai anarch, alignment: "lawful neutral .a" -> "lawful neutral"
- p150 Graz'zt, tags: ["demon, shapechanger"] -> ["demon", "shapechanger"]
- p150 Graz'zt, saves: {} -> {"dex": 9, "con": 12, "wis": 12}
- p211 Howler, alignment: "chaotic evil •" -> "chaotic evil"
- p250 Hydroloth, alignment: "neutral evil ,.,,," -> "neutral evil"
- p178 Moloch, saves: {"con": 13, "wis": 11, "cha": 13} -> {"dex": 11, "con": 13, "wis": 11, "cha": 13}
- p169 Nupperibo, alignment: "lawful evil ." -> "lawful evil"
- p218 Oblex spawn, alignment: "lawful evil .~ ,.. .. ." -> "lawful evil"
- p252 Oinoloth, passivePerception: 13 -> 17
- p163 Red abishai, speed: {"walk": 30} -> {"walk": 30, "fly": 50}
- p245 Spirit troll, alignment: (OCR junk) "chaotic evil ..." -> "chaotic evil"
- p242 Sword wraith warrior, alignment: (OCR junk) "lawful evil ..." -> "lawful evil"
- p233 The Lonely, alignment: "neutral evil .. ii>" -> "neutral evil"
- p180 Titivilus, saves: {"dex": 11, "con": 8, "wis": 11} -> {"dex": 11, "con": 8, "wis": 11, "cha": 13}
- p181 Zariel, speed: {} -> {"walk": 50, "fly": 150} (text layer "SO ft., fly 1 SO ft.")
- p128 Corpse flower: condition immunities "deafened passive Perception 12" -> "deafened"; senses [] -> blindsight 120 ft.
  (blind beyond this radius).
- p120 Balhannoth: senses [] -> blindsight 500 ft. (blind beyond this radius).
- p189 Duergar despot: condition immunities [] -> charmed, exhaustion, frightened, paralyzed, poisoned; senses [] ->
  darkvision 120 ft.
- p137 Rutterkin: resistances [] -> cold, fire, lightning; immunities [] -> poison; condition immunities [] -> charmed,
  frightened, poisoned; senses [] -> darkvision 120 ft.
- p242 Sword wraith commander: condition immunities + unconscious; resistances "and" -> "bludgeoning, piercing, and
  slashing from nonmagical attacks".
- p224 Frost salamander: vulnerabilities/immunities/senses/languages OCR junk removed (fire / cold / darkvision 60 ft.,
  tremorsense 60 ft. / Primordial); skills + Perception +4.
- p252 Oinoloth: resistances "lire" -> fire.
- Skills: Adult oblex "or religion" -> Religion +7 (p219); Elder oblex + Perception +5, Religion +10 (p220); Moloch +
  Perception +11 (p178); Nupperibo + Perception +1 (p169); Star spawn mangler + Stealth +7 (p237); Tortle druid "ing"
  -> Animal Handling +4 (p243). All other skill changes are key capitalisation only (89 entries).
- Languages with new content: Amnizu telepathy 1,000 ft (p165); Fraz-Urb'luu all, telepathy 120 ft (p147); Nagpa Common
  plus up to five other languages (p216); Tortle Aquan, Common (p243); White abishai Draconic, Infernal, telepathy
  120 ft (p164) (Fraz-Urb'luu, Nagpa, Tortle and White abishai had their languages parsed into senses); Fire elemental myrmidon "lgnan" -> Ignan (p204); OCR junk
  removed (Dire troll p244, Leviathan p199, Ogre bolt launcher p221, Tortle druid p243, Zaratan p202).
Format-only: skill keys capitalised; the "bludgeoning, piercing, and slashing ..." clause kept whole instead of split
into three (resistances on 64 entries, immunities on 18); "all, telepathy 120 ft." split into two languages; stray OCR
characters, "languages ..." and "ACTIONS" removed from senses; environments [] -> absent.

Item mechanics that changed value (old -> new). "Two-handed" or other alternate dice moved from the damage list to the
attack's rider; conditional damage moved to the save effect or rider:
- p219 Adult oblex / Pseudopod: reach None -> 5 ft.; damage [1d6+4 bludgeoning] -> [1d6+4 bludgeoning, 2d4 psychic]
- p196 Autumn eladrin / Longsword: damage [1d10+1 slashing, 4d8 psychic] -> [1d8+1 slashing, 4d8 psychic]
- p171 Bael / Attack: legendary cost None -> 2
- p171 Bael / Hellish Morningstar: damage [2d8+7 piercing] -> [2d8+7 piercing, 3d8 necrotic]
- p121 Berbalang / Bite: reach None -> 5 ft.
- p121 Berbalang / Claws: reach None -> 5 ft.
- p161 Black abishai / Bite: reach None -> 5 ft.
- p122 Boneclaw / Piercing Claw: reach None -> 15 ft.
- p132 Bulezau / Barbed Tail: reach None -> 5 ft.
- p248 Canoloth / Tongue: range None -> 30 ft.
- p128 Corpse flower / Tentacle: damage [2d6+2 bludgeoning, 4d6 poison] -> [2d6+2 bludgeoning]
- p130 Deathlock wight / Life Drain: reach None -> 5 ft.
- p187 Drow matron mother / Demon Staff: damage [1d6+4 bludgeoning] -> [1d6+4 bludgeoning, 4d6 psychic]
- p190 Duergar kavalrachni / War Pick: reach None -> 5 ft.
- p190 Duergar mind master / Mind-Poison Dagger: damage [1d4+3 piercing] -> [1d4+3 piercing, 3d6 psychic]
- p174 Geryon / Claws: damage [4d6+9 slashing, 6d8 slashing] -> [4d6+9 slashing]
- p174 Geryon / Stinger: damage [2d4+9 piercing, 2d12 poison] -> [2d4+9 piercing]
- p205 Giff / Longsword: damage [1d8+4 slashing, 1d10+4 slashing] -> [1d8+4 slashing]
- p206 Githyanki gish / Longsword: damage [1d8+3 slashing, 1d10+3 slashing, 4d8 psychic] -> [1d8+3 slashing, 4d8 psychic]
- p208 Githzerai anarch / Unarmed Strike: reach None -> 5 ft.; damage [2d8+5 bludgeoning] -> [2d8+5 bludgeoning, 4d8 psychic]
- p209 Githzerai enlightened / Unarmed Strike: damage [2d8+4 bludgeoning] -> [2d8+4 bludgeoning, 3d8 psychic]
- p225 Gloom weaver / Shadow Spear: damage [1d6+4 piercing] -> [1d6+4 piercing, 4d12 necrotic]
- p210 Gray render / Claws: damage [2d8+4 slashing, 2d6 bludgeoning] -> [2d8+4 slashing]
- p176 Hutijin / Mace: toHit 5 -> 15
- p178 Moloch / Many-Tailed Whip: damage [2d4+8 slashing] -> [2d4+8 slashing, 2d10 lightning]
- p135 Molydeus / Demonic Weapon: reach None -> 15 ft.
- p127 Oaken bolter / Harpoon: damage [1d10+4 piercing, 1d10 slashing] -> [1d10+4 piercing]
- p170 Orthon / Infernal Dagger: reach None -> 5 ft.
- p138 Sibriex / Bite: reach None -> 5 ft.
- p197 Spring eladrin / Longsword: damage [1d8+2 slashing, 1d10+2 slashing, 1d8 psychic] -> [1d8+2 slashing, 1d8 psychic]
- p237 Star spawn seer / Psychic Orb: range None -> 120 ft.
- p237 Star spawn seer / Comet Staff: reach None -> 5 ft.; damage [1d6+6 bludgeoning, 1d8+6 bludgeoning, 4d8 psychic] -> [1d6+6 bludgeoning, 4d8 psychic]
- p197 Summer eladrin / Longsword: reach None -> 5 ft.; damage [2d8+4 slashing, 2d10+4 slashing, 1d8 fire] -> [2d8+4 slashing, 1d8 fire]
- p242 Sword wraith commander / Longsword: damage [1d8+4 slashing, 1d10+4 slashing] -> [1d8+4 slashing]
- p242 Sword wraith warrior / Longsword: damage [1d8+4 slashing, 1d10+4 slashing] -> [1d8+4 slashing]
- p234 The Wretched / Bite: reach None -> 5 ft.; damage [1d10+1 piercing, 1d10+1 necrotic] -> [1d10+1 piercing]
- p243 Tortle / Quarterstaff: damage [1d6+2 bludgeoning, 1d8+2 bludgeoning] -> [1d6+2 bludgeoning]
- p243 Tortle druid / Quarterstaff: damage [1d6+2 bludgeoning, 1d8+2 bludgeoning] -> [1d6+2 bludgeoning]
- p246 Venom troll / Claws: reach None -> 5 ft.
- p204 Water elemental myrmidon / Trident: damage [1d6+4 piercing, 1d8+4 piercing] -> [1d6+4 piercing]
- p164 White abishai / Bite: reach None -> 5 ft.; damage [1d6 cold] -> [1d4+3 piercing, 1d6 cold]
- p164 White abishai / Longsword: reach None -> 5 ft.; damage [1d8+3 slashing, 1d10+3 slashing] -> [1d8+3 slashing]
- p198 Winter eladrin / Longsword: damage [1d8 slashing, 1d10 slashing] -> [1d8 slashing]
- p181 Zariel / Longsword: damage [2d8+8 slashing, 2d10+8 slashing, 8d8 fire] -> [2d8+8 slashing, 8d8 fire]
Other item changes: 50 attacks and 14 saves were added where the old file had none; 17 spurious saves (text that is not
a saving throw of that item) removed; 33 trait recharges removed (traits carry their usage in the text, e.g. "Three
times per day"); 14 recharge strings normalised; 170 items added / 117 removed, mostly OCR-garbled names replaced by the
printed ones (e.g. "Innate Spe/lcasting"), variant-box items no longer attached, and items the old parser missed.

## Spot checks (field by field against the page images)
Skulk p228, Elder tempest p201 (all header fields, every trait/action/legendary action), Oinoloth p252 (header, saves
Con +8 Wis +7, PP 17, spell list, actions), Giff p205, Frost salamander p224, Zariel p181 (header; speed fixed), plus
the per-page image checks of every stat block from p117 to p253 made while fixing the formula failures and spell lists
(spell lists of every spellcaster were compared with the page).

## Known limits / uncertain
- Sacred statue withheld (no challenge printed).
- Item names "King's Knife (Shortsword)" (Duergar stone guard p192) and "Wave of Sorrow (Greatsword)" (Graz'zt p150) keep
  the printed weapon in parentheses; they are names, not usage notes (the same style as other units' "Greatsword
  (Hazirawn)").
- Raw slices used by the number check can include stray lore text where the OCR placed it inside a block; this only
  widens the set of numbers the check accepts, it does not change any parsed value.
- `notes/_scratch_mtof_raw.txt` is a tracked scratch file from an earlier pass; left in place.

## Fix pass (2026-12-06)
- **Sacred statue (p195).** The block prints no challenge rating, only "the same as the ... it represents".
  It is stored under the existing NO_CHALLENGE convention: CR "0", XP 0, with a note.
- **Fire elemental myrmidon, Water Susceptibility (p204).**
  - The trait was missing. It is set in a different font size, so the block was classed wrong;
    KIND_OVERRIDE now marks it as a trait.
  - An OCR fix restores "5 feet ... in 1 foot", read on the image.
  - Summary added: 1d4 cold per 5 feet moved through water 1 foot deep or deeper.
- **Per-day uses with lowercase "day".** The recharge pattern now accepts "1/day".
  - Giff Fragmentation Grenade (p205) gains "1/day".
  - Zuggtmoy Infestation Spores (p158) gains "3/day".
- **Spot checks against the page image:** Duergar hammerer p189, Venom troll p246, Sibriex p138, Merrenoloth
  p251, Elder oblex p220. Each field matches.
