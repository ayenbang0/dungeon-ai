# monsters-mm-4: Monster Manual, PDF pages 261-354

## Status
The quality pass is done. Regenerate the unit with `python3 tools/extract/monsters-mm-4.py`. A second run gives a byte-identical file.

- **File:** `data/monsters/monsters-mm-4.json`, with 177 entries, 177 expected names and 0 missing. The parser reports `problems=0`.
- **Previous state:** the committed file before this pass (HEAD) had 156 entries and did not validate. This pass adds 21 entries, listed at the end.
- **`expected`:** 177 names. That is the 171 index names whose stat blocks fall on pp. 261-354, plus 6 variants. The variants are Cave Bear (p335, a variant of Polar Bear) and Poltergeist (p280, a variant of Specter). The other four are Swarm of Beetles, Swarm of Centipedes, Swarm of Spiders and Swarm of Wasps (p339, variants of Swarm of Insects).
- **Index fix:** the index line "Ultroloth, 314" is garbled in the text layer as "Ultrolot h. 31~". `INDEX_LINE_FIXES` repairs it, read from the p353 image.
- **Independent count:** pp. 261-354 have 171 "Armor Class" lines. Adding the 6 variants gives 177, which agrees.
- **Validator:** `npx tsx tools/validate_unit.ts data/monsters/monsters-mm-4.json` prints `177 entries, 177 expected, 0 missing` and exits 0.
- **Tests:** `npx vitest run` passes 12 test files and 124 tests.
- **Summaries:** `tools/extract/summaries/monsters-mm-4.json` has 171 monsters, 8 anchors, 4 lairs and 6 variants.
  - All 177 entries carry a `summary` in my own words.
  - Every trait, action, reaction, legendary action and lair text is condensed in my own words.
  - Numbers in text are exact. A number guard checks every authored number against the monster's raw text slice.

## No silent defaults
The parser now raises an error instead of defaulting:
- a missing ability score (unless `VERIFIED_ABILITY_FIXES` holds it);
- a missing passive Perception;
- a missing Challenge line;
- a missing type line;
- a missing legendary count.

These are the gaps the earlier notes listed, now resolved:

| Gap | Pages | Resolution |
|---|---|---|
| Roc abilities | p261 | 28/10/20/3/10/9, from the text layer. Checked on the image. |
| Rhinoceros and Riding Horse passive Perception | p337 | 11 and 10, from the text layer. Checked on the image. |
| Abilities missing from the text layer | pp. 318-334 | Read from the page images (`VERIFIED_ABILITY_FIXES`), all re-checked this pass: Awakened Tree CHA 7 (p318), Deer CHA 5 (p322), Giant Boar CHA 5 (p324), Giant Rat CHA 4 (p328), Giant Wasp CHA 3 (p330), Jackal WIS 12 (p332) and Owl CHA 7 (p334). |
| Legendary counts | — | Androsphinx, Gynosphinx, Unicorn and Vampire each take 3, parsed from each block's "can take 3 legendary actions" line. No default is used. |
| Roper Tendril | p262 | Full text: +7 to hit, reach 50 ft., grapple escape DC 15, restrained. The schema requires at least one damage entry for a structured `attack`, so this action is kept as text only. |
| Druid Quarterstaff | p347 | Attack +2, 1d6 bludgeoning. The `extra` field holds the shillelagh +4 / 1d8 rider. |

## Formula checks (same set as monsters-mm-2.py)
The parser checks these formulas:
- to-hit
- save and spell DCs
- saves and skills against mod + PB
- passive Perception
- CR against XP
- HP average and hit die against size

Each failure was checked against the page image. It was then either fixed in a VERIFIED_* table with a page comment, or kept in `PRINTED_AS_IS` as a printed oddity. An unused accept is itself a problem.

Accepted as printed, with pages:

| Monster | Page | Kept as printed |
|---|---|---|
| Gray Slaad | p278 | Perception +6 |
| Gynosphinx | p283 | spell DC 17 and +9 to hit; Claw +9; Arcana, History, Perception and Religion |
| Sprite | p284 | Longsword +2 |
| Tarrasque | p287 | Tail DC 20; Swallow DC 20 (its own save) |
| Troll | p292 | Perception +1 |
| Umber Hulk | p293 | Confusing Gaze DC 15 |
| Arcanaloth | p314 | Deception and Insight +9 |
| Bat | p319 | Bite +0 |
| Black Bear | p319 | +3 |
| Brown Bear | p320 | +5 |
| Cat | p321 | Claws +0 |
| Crab | p321 | Claw +0 |
| Elephant | p323 | Trampling Charge DC 12 |
| Frog | p323 | Challenge 0 (0 XP) |
| Giant Wasp | p330 | Sting DC 11 |
| Lizard | p333 | Bite +0 |
| Rat | p336 | Bite +0 |
| Sea Horse | p338 | Challenge 0 (0 XP) |
| Warhorse | p341 | Hooves +4 |
| Acolyte | p343 | passive Perception 10 |
| Assassin | p344 | the whole block is built on PB +4: +7, DC 15, Sneak Attack 13 (4d6), saves and skills |
| Cult Fanatic | p346 | passive Perception 10 |
| Noble | p349 | passive Perception 10 |
| Priest | p349 | Religion +4 |

Other printed oddities kept:
- Will-o'-Wisp Invisibility (p302) refers to "Life Drain". The authored text flags this as printed.
- Riding Horse (p337) prints +2 to hit, which fits DEX, not STR 16.
- Gynosphinx Teleport (p283) prints "12 feet".
- Scout (p350) prints "ranged 150/600 ft."; this was normalised to "range".

## Parser mechanisms added in this pass
- **`SEG_STOP`** ends a body where the book runs straight into other text:
  - Stirge (p285), before the Succubus lore;
  - Swarm of Bats (p338), before "The Nature of Swarms";
  - Swarm of Poisonous Snakes (p339), before the insect-swarm sidebar;
  - Giant Poisonous Snake (p328), before the Diseased Giant Rats sidebar.
- **`SEG_DROP`** removes the vampire warrior/spellcaster sidebar from the Vampire Spawn column (p299).
- **`SEG_CONTINUE`** follows a stat block into the next column for the Tarrasque (p287) and the Umber Hulk (p293).
- **`KEEP_SMALL`** keeps two tiny hidden OCR blocks (<6.5pt) that hold real stat text:
  - Elk Charge (p323): the OCR text, repaired.
  - Constrictor Snake Constrict (p321): the full text, read from the image, because the OCR was garbled.
- **`VERIFIED_BODY_INSERT`:** the Giant Bat's Echolocation and Keen Hearing traits (p324) have no text layer at all, so they were read from the image.
- **`VERIFIED_TYPE_LINES`:** Zombie (p317).
- **`VERIFIED_CHALLENGE`:** Giant Bat 1/4 (50 XP) (p324).
- **`RE_BODY_SUBS` OCR repairs.** This block is shared verbatim with monsters-mm-3.py.
  - Number and dice fixes:
    - Sprite "for 1 minute" and "DC 10" (p284)
    - Umber Hulk "7 or 8" (p293)
    - Yuan-ti Malison "DC 13" (p310)
    - Abomination "one target." (p309)
    - Archmage "(1 slot)" (p343)
    - Spy "(1/Turn)" (p350)
  - Spell-list fixes:
    - Arcanaloth (p314)
    - Ultroloth (p315)
    - Archmage (p343)
    - Mage (p348)
    - Priest "light" (p349)
  - Name and format fixes:
    - Knight "Greatsword" (p348)
    - Giant Lizard "Weapon"
    - Bandit range format

## Spot checks against the page image (this pass)
Each of these was checked field by field, and all match the image:
- Frog (p323)
- Water Weird (p300): AC 13, where the old file had 131
- Druid (p347)
- Tarrasque (p287): AC 25, HP 676 (33d20+330), speed 40, abilities 30/11/30/3/11/11, saves Int +5, Wis +9, Cha +9, immunities, condition immunities, blindsight 120 ft., passive Perception 10, CR 30 (155,000 XP)
- Giant Bat (p324): header, traits and Bite
- Roc (p261): header
- Rhinoceros and Riding Horse (p337): header
- Ability rows of the 7 `VERIFIED_ABILITY_FIXES` beasts
- Bat, Black Bear and Brown Bear abilities and to-hit (pp. 319-320)

## Not extracted / limits
- **Sidebars with no index entry, not in `expected`:**
  - the vampire warrior/spellcaster variants (p299)
  - Diseased Giant Rats (p328)
  - the Giant Lizard variant traits (p327)
  - the Mage familiar sidebar (p348)
  - the Thri-kreen weapons sidebar (p289)
- **Arcanaloth (p314):** the structured `spellcasting` holds the class spell list (Int, DC 17, +9). Its innate spells appear only in the trait text.
- **Variants:** the swarm variants and the Poltergeist and Cave Bear are built from their base entries plus the sidebar text. Their own fields come from the sidebars on pp. 339, 280 and 335.
- **Skill key case:** skill keys are capitalised (`Perception`), as in mm-1 and mm-2. mm-3 uses lowercase. The engine lowercases them.

## Changes in this pass vs. the previous committed file
Some changes are counted here and not listed one by one:
- Format-only changes:
  - `vulnerabilities` changed from null to [] on 147 entries.
  - Attack reach and range text was cleaned on 162 entries ("reach 5 ft." became "5 ft."; "range80/320" became "80/320 ft.").
  - Save effects were condensed on 30 entries.
  - Language formatting changed on 11 entries.
  - AC note formatting changed on 2 entries.
- Every entry gained a `summary` and condensed text.
- `"-"` languages became [].
- Trait and action names with OCR errors were repaired. Each repair shows below as a removal (−) and an addition (+).

Every other change is listed with its page:

- **Androsphinx** p282: entry added
- **Awakened Tree** p318: entry added
- **Bandit** p344: entry added
- **Boar** p320: entry added
- **Crocodile** p321: entry added
- **Deer** p322: entry added
- **Giant Boar** p324: entry added
- **Giant Crocodile** p325: entry added
- **Giant Frog** p326: entry added
- **Giant Rat** p328: entry added
- **Giant Wasp** p330: entry added
- **Gladiator** p347: entry added
- **Gynosphinx** p283: entry added
- **Killer Whale** p332: entry added
- **Owl** p334: entry added
- **Swarm of Bats** p338: entry added
- **Tiger** p340: entry added
- **Tribal Warrior** p351: entry added
- **Unicorn** p295: entry added
- **Vampire** p298: entry added
- **Worg** p342: entry added
- **Abominable Yeti** p307: alignment ",chaotic evil" → "chaotic evil"; skills {} → {"Perception": 5, "Stealth": 4}; immunities [] → ["cold"]; traits − Chilling Gaze; traits − Claw; traits − Cold Breath (Recharge 6); traits − Multiattack; actions + Chilling Gaze; actions + Claw; actions + Cold Breath; actions + Multiattack
- **Acolyte** p343: traits + Spellcasting; spellcasting slot lists changed
- **Ape** p318: languages ["-"] → []; Rock attack {"kind": "ranged", "toHit": 5, "damage": [{"dice": "1d6+3", "type": "bludgeoning"}], "range": "range25/50ft"} → {"kind": "ranged", "toHit": 5, "range": "25/50ft", "damage": [{"dice": "1d6+3", "type": "bludgeoning"}]}
- **Arcanaloth** p314: saves {} → {"dex": 5, "int": 9, "wis": 7, "cha": 7}; resistances [] → ["cold", "fire", "lightning", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits + Innate Spellcasting; spellcasting.ability cha → int; spellcasting.dc 15 → 17; spellcasting.attackBonus None → 9; spellcasting.casterLevel None → 16; spellcasting slot lists changed
- **Archmage** p343: saves {"Int": 9, "Wis": 6} → {"int": 9, "wis": 6}; skills {} → {"Arcana": 13, "History": 13}; resistances [] → ["damage from spells", "nonmagical bludgeoning, piercing, and slashing (from stoneskin)"]; traits + Spellcasting; Dagger attack {"kind": "melee-or-ranged", "toHit": 6, "damage": [{"dice": "1d4+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 6, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d4+2", "type": "piercing"}]}; spellcasting slot lists changed
- **Assassin** p344: saves {} → {"dex": 7, "int": 5}; Light Crossbow attack {"kind": "ranged", "toHit": 7, "damage": [{"dice": "1d8+3", "type": "piercing"}], "range": "range80/320ft"} → {"kind": "ranged", "toHit": 7, "range": "80/320ft", "damage": [{"dice": "1d8+3", "type": "piercing"}, {"dice": "7d6", "type": "poison"}]}; Shortsword attack {"kind": "melee", "toHit": 7, "damage": [{"dice": "1d6+3", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 7, "reach": "5ft", "damage": [{"dice": "1d6+3", "type": "piercing"}, {"dice": "7d6", "type": "poison"}]}
- **Awakened Shrub** p318: vulnerabilities null → ["fire"]
- **Axe Beak** p318: languages ["-"] → []
- **Baboon** p319: languages ["-"] → []
- **Badger** p319: languages ["-"] → []
- **Bandit Captain** p345: alignment "any non\u00b7lawful alignment" → "any non-lawful alignment"; saves {"Str": 4, "Dex": 5, "Wis": 2} → {"str": 4, "dex": 5, "wis": 2}; Dagger attack {"kind": "melee-or-ranged", "toHit": 5, "damage": [{"dice": "1d4+3", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 5, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d4+3", "type": "piercing"}]}
- **Bat** p319: languages ["-"] → []; traits − Bite; actions + Bite
- **Beholder Zombie** p317: saves {} → {"wis": 2}; conditionImmunities [] → ["poisoned"]; languages ["understands Deep Speech and Undercommon but\ncan't speak"] → ["understands Deep Speech and Undercommon but can't speak"]; Eye Ray save con 14 → None None
- **Black Bear** p319: skills {} → {"Perception": 3}; languages ["-"] → []
- **Blink Dog** p319: actions + Teleport; actions − Teleport (Recharge 4-6)
- **Blood Hawk** p320: skills {} → {"Perception": 4}; languages ["-"] → []
- **Blue Slaad** p277: skills {} → {"Perception": 1}
- **Brown Bear** p320: skills {} → {"Perception": 3}; languages ["-"] → []
- **Camel** p321: languages ["-"] → []
- **Cat** p321: languages ["-"] → []
- **Cave Bear** p335: skills {} → {"Perception": 3}; languages ["-"] → []
- **Constrictor Snake** p321: languages ["-"] → []; actions + Constrict
- **Crab** p321: skills {} → {"Stealth": 2}; languages ["-"] → []
- **Cult Fanatic** p346: traits + Spellcasting; Dagger attack {"kind": "melee-or-ranged", "toHit": 4, "damage": [{"dice": "1d4+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 4, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d4+2", "type": "piercing"}]}; spellcasting slot lists changed
- **Death Dog** p322: skills {} → {"Perception": 5, "Stealth": 4}; languages ["-"] → []
- **Death Slaad** p279: skills {} → {"Arcana": 6, "Perception": 8}; traits + Innate Spellcasting; actions + Bite (Slaad Form Only); actions + Claws (Slaad Form Only); actions − Bite (Siaad Form Only); actions − Claws (Siaad Form Only)
- **Dire Wolf** p322: languages ["-"] → []
- **Draft Horse** p322: languages ["-"] → []
- **Druid** p347: traits + Spellcasting; spellcasting slot lists changed
- **Eagle** p323: skills {} → {"Perception": 4}; languages ["-"] → []
- **Elephant** p323: languages ["-"] → []
- **Elk** p323: languages ["-"] → []; traits + Charge
- **Fire Snake** p266: resistances [] → ["bludgeoning, piercing, and slashing from nonmagical weapons"]; vulnerabilities null → ["cold"]; languages ["understands lgnan but can't speak"] → ["understands Ignan but can't speak"]
- **Flying Snake** p323: languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 6, "damage": [{"dice": "1", "type": "piercing"}, {"dice": "3d4", "type": "poison"}], "reach": "5ft"} → {"kind": "melee", "toHit": 6, "reach": "5ft", "damage": [{"dice": "3d4", "type": "poison"}]}
- **Frog** p323: skills {} → {"Perception": 1, "Stealth": 3}; xp 10 → 0; languages ["-"] → []; traits − A frog has no effective attacks
- **Giant Ape** p324: languages ["-"] → []; Rock attack {"kind": "ranged", "toHit": 9, "damage": [{"dice": "7d6+6", "type": "bludgeoning"}], "range": "range50/100ft"} → {"kind": "ranged", "toHit": 9, "range": "50/100ft", "damage": [{"dice": "7d6+6", "type": "bludgeoning"}]}
- **Giant Badger** p324: type "giant" → "beast"; alignment "badger medium beast, unaligned" → "unaligned"; languages ["-"] → []
- **Giant Bat** p324: type "giant" → "beast"; alignment "bat large beast, unaligned" → "unaligned"; languages ["-"] → []; traits + Echolocation; traits + Keen Hearing
- **Giant Centipede** p324: type "giant" → "beast"; alignment "centipede small beast, unaligned" → "unaligned"; languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 4, "damage": [{"dice": "1d4+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d4+2", "type": "piercing"}, {"dice": "3d6", "type": "poison"}]}
- **Giant Constrictor Snake** p325: type "giant" → "beast"; alignment "constrictor snake huge beast, unaligned" → "unaligned"; skills {} → {"Perception": 2}; languages ["-"] → []
- **Giant Crab** p325: type "giant" → "beast"; alignment "crab medium beast, unaligned" → "unaligned"; skills {} → {"Stealth": 4}; languages ["-"] → []
- **Giant Eagle** p325: type "giant" → "beast"; alignment "eagle large beast, neutral good" → "neutral good"; skills {} → {"Perception": 4}; languages ["Giant Eagle", "understands Common and Auran but\ncan't speak them"] → ["Giant Eagle", "understands Common and Auran but can't speak them"]
- **Giant Elk** p326: type "giant" → "beast"; alignment "elk huge beast, unaligned" → "unaligned"; skills {} → {"Perception": 4}; languages ["Giant Elk", "understands Common", "Elvish", "and Sylvan\nbut can't speak them"] → ["Giant Elk", "understands Common, Elvish, and Sylvan but can't speak them"]
- **Giant Fire Beetle** p326: type "giant" → "beast"; alignment "fire beetle small beast, unaligned" → "unaligned"; languages ["-"] → []
- **Giant Goat** p327: type "giant" → "beast"; alignment "goat large beast, unaligned" → "unaligned"; languages ["-"] → []
- **Giant Hyena** p327: type "giant" → "beast"; alignment "hyena large beast, unaligned" → "unaligned"; skills {} → {"Perception": 3}; languages ["-"] → []
- **Giant Lizard** p327: type "giant" → "beast"; alignment "lizard large beast, unaligned" → "unaligned"; languages ["-"] → []; traits − Bite; actions + Bite
- **Giant Octopus** p327: type "giant" → "beast"; alignment "octopus large beast, unaligned" → "unaligned"; skills {} → {"Perception": 4, "Stealth": 5}; languages ["-"] → []; actions + Ink Cloud (Recharges after a Short or Long Rest); Tentacles recharge Recharge after a short or long rest → None
- **Giant Owl** p328: type "giant" → "beast"; alignment "owl large beast,\" neutral" → "neutral"; skills {} → {"Perception": 5, "Stealth": 4}; languages ["Giant Owl", "understands Common", "Elvish", "and\nSylvan but can't speak them"] → ["Giant Owl", "understands Common, Elvish, and Sylvan but can't speak them"]
- **Giant Poisonous Snake** p328: type "giant" → "beast"; alignment "poisonous snake medium beast, unaligned" → "unaligned"; skills {} → {"Perception": 2}; languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 6, "damage": [{"dice": "1d4+4", "type": "piercing"}], "reach": "10ft"} → {"kind": "melee", "toHit": 6, "reach": "10ft", "damage": [{"dice": "1d4+4", "type": "piercing"}, {"dice": "3d6", "type": "poison"}]}
- **Giant Scorpion** p328: type "giant" → "beast"; alignment "scorpion large beast, unaligned" → "unaligned"; languages ["-"] → []; Sting attack {"kind": "melee", "toHit": 4, "damage": [{"dice": "1d10+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d10+2", "type": "piercing"}, {"dice": "4d10", "type": "poison"}]}
- **Giant Sea Horse** p329: type "giant" → "beast"; alignment "sea horse large beast, unaligned" → "unaligned"; languages ["-"] → []
- **Giant Shark** p329: type "giant" → "beast"; alignment "shark huge beast, unaligned" → "unaligned"; skills {} → {"Perception": 3}; languages ["-"] → []
- **Giant Spider** p329: type "giant" → "beast"; alignment "spider large beast, unaligned" → "unaligned"; skills {} → {"Stealth": 7}; languages ["-"] → []; actions + Web; Bite attack {"kind": "melee", "toHit": 5, "damage": [{"dice": "1d8+3", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 5, "reach": "5ft", "damage": [{"dice": "1d8+3", "type": "piercing"}, {"dice": "2d8", "type": "poison"}]}
- **Giant Toad** p330: type "giant" → "beast"; alignment "toad large beast, unaligned" → "unaligned"; languages ["-"] → []
- **Giant Vulture** p330: type "giant" → "beast"; alignment "vulture large beast, neutral evil" → "neutral evil"; skills {} → {"Perception": 3}
- **Giant Weasel** p330: type "giant" → "beast"; alignment "weasel medium beast, unaligned" → "unaligned"; skills {} → {"Perception": 3, "Stealth": 5}; languages ["-"] → []
- **Giant Wolf Spider** p331: type "giant" → "beast"; alignment "wolf spider medium beast, unaligned" → "unaligned"; skills {} → {"Perception": 3, "Stealth": 7}; languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 3, "damage": [{"dice": "1d6+1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 3, "reach": "5ft", "damage": [{"dice": "1d6+1", "type": "piercing"}, {"dice": "2d6", "type": "poison"}]}
- **Goat** p331: languages ["-"] → []
- **Gray Slaad** p278: skills {} → {"Arcana": 5, "Perception": 6}; traits + Innate Spellcasting; actions + Bite (Slaad Form Only); actions + Claws (Slaad Form Only); actions − Bite (Siaad Form Only); actions − Claws (Siaad Form Only)
- **Green Slaad** p278: skills {} → {"Arcana": 3, "Perception": 2}; traits + Innate Spellcasting; actions + Bite (Slaad Form Only); actions + Claw (Slaad Form Only); actions − Bite (Siaad Form Only); actions − Claw (Siaad Form Only); Hurl Flame attack {"kind": "ranged", "toHit": 4, "damage": [{"dice": "3d6", "type": "fire"}], "range": "range60ft"} → {"kind": "ranged", "toHit": 4, "range": "60ft", "damage": [{"dice": "3d6", "type": "fire"}]}
- **Guard** p348: skills {} → {"Perception": 2}; Spear attack {"kind": "melee-or-ranged", "toHit": 3, "damage": [{"dice": "1d6+1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 3, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d6+1", "type": "piercing"}]}
- **Hawk** p331: skills {} → {"Perception": 4}; languages ["-"] → []
- **Hunter Shark** p331: skills {} → {"Perception": 2}; languages ["-"] → []
- **Hyena** p332: skills {} → {"Perception": 3}; languages ["-"] → []
- **Jackal** p332: skills {} → {"Perception": 3}; languages ["-"] → []
- **Knight** p348: saves {"Con": 4, "Wis": 2} → {"con": 4, "wis": 2}; actions + Greatsword; actions + Leadership (Recharges after a Short or Long Rest); actions − Creatsword; Heavy Crossbow attack {"kind": "ranged", "toHit": 2, "damage": [{"dice": "1d10", "type": "piercing"}]} → {"kind": "ranged", "toHit": 2, "range": "100/400ft", "damage": [{"dice": "1d10", "type": "piercing"}]}; Heavy Crossbow recharge Recharge after a short or long rest → None
- **Lion** p332: languages ["-"] → []
- **Lizard** p333: languages ["-"] → []
- **Mage** p348: saves {"Int": 6, "Wis": 4} → {"int": 6, "wis": 4}; traits + Spellcasting; Dagger attack {"kind": "melee-or-ranged", "toHit": 5, "damage": [{"dice": "1d4+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 5, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d4+2", "type": "piercing"}]}; spellcasting slot lists changed
- **Mammoth** p333: languages ["-"] → []; traits + Trampling Charge
- **Mastiff** p333: alignment "'unaligned" → "unaligned"; skills {} → {"Perception": 3}; languages ["-"] → []
- **Mezzoloth** p314: skills {} → {"Perception": 3}; resistances [] → ["cold", "fire", "lightning", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits + Innate Spellcasting; traits − ACTIONS j Multiattack; traits − Claws; traits − Teleport; actions + Claws; actions + Multiattack; actions + Teleport; actions + Trident
- **Minotaur Skeleton** p274: immunities [] → ["poison"]; vulnerabilities null → ["bludgeoning"]
- **Mule** p334: languages ["-"] → []
- **Noble** p349: actions − Parry; reactions + Parry
- **Nycaloth** p315: resistances [] → ["cold", "fire", "lightning", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits + Innate Spellcasting
- **Octopus** p334: skills {} → {"Perception": 2, "Stealth": 4}; languages ["-"] → []; actions + Ink Cloud (Recharges after a Short or Long Rest); Tentacles recharge Recharge after a short or long rest → None
- **Ogre Zombie** p317: saves {} → {"wis": 0}; conditionImmunities [] → ["poisoned"]
- **Panther** p334: languages ["-"] → []
- **Phase Spider** p335: skills {} → {"Stealth": 6}; languages ["-"] → []; traits + Ethereal Jaunt; traits − Ethereal jaunt; Bite attack {"kind": "melee", "toHit": 4, "damage": [{"dice": "1d10+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d10+2", "type": "piercing"}, {"dice": "4d8", "type": "poison"}]}
- **Poisonous Snake** p335: languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 5, "damage": [{"dice": "1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 5, "reach": "5ft", "damage": [{"dice": "2d4", "type": "poison"}]}
- **Polar Bear** p335: skills {} → {"Perception": 3}; languages ["-"] → []
- **Poltergeist** p280: resistances [] → ["acid", "cold", "fire", "lightning", "thunder", "bludgeoning, piercing, and slashing from nonmagical weapons"]; conditionImmunities [] → ["charmed", "exhaustion", "grappled", "paralyzed", "petrified", "poisoned", "prone", "restrained", "unconscious"]; languages ["understands all languages it knew in life but\ncan't speak"] → ["understands all languages it knew in life but can't speak"]; traits + Sunlight Sensitivity; Forceful Slam attack {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "2d6", "type": "force"}]} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "3d6", "type": "force"}]}
- **Pony** p336: languages ["-"] → []
- **Priest** p349: skills {"Med icine": 7, "Persuasion": 3, "Religion": 4} → {"Medicine": 7, "Persuasion": 3, "Religion": 4}; traits + Spellcasting; spellcasting slot lists changed
- **Quipper** p336: languages ["-"] → []
- **Rat** p336: languages ["-"] → []
- **Raven** p336: skills {} → {"Perception": 3}; languages ["-"] → []
- **Red Slaad** p277: skills {} → {"Perception": 1}
- **Reef Shark** p337: skills {} → {"Perception": 2}; languages ["-"] → []
- **Rhinoceros** p337: languages ["-"] → []
- **Riding Horse** p337: languages ["-"] → []
- **Roc** p261: saves {"Dex": 4, "Con": 9, "Wis": 4, "Cha": 3} → {"dex": 4, "con": 9, "wis": 4, "cha": 3}; languages ["-"] → []
- **Roper** p262: skills {} → {"Perception": 6, "Stealth": 5}; languages ["-"] → []
- **Rust Monster** p263: languages ["-"] → []
- **Saber-Toothed Tiger** p337: languages ["-"] → []
- **Sahuagin** p264: skills {} → {"Perception": 5}; Spear attack {"kind": "melee-or-ranged", "toHit": 3, "damage": [{"dice": "1d6+1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 3, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d6+1", "type": "piercing"}]}
- **Sahuagin Baron** p265: alignment ") , lawful evil" → "lawful evil"; saves {"Dex": 5, "Con": 6, "Int": 5, "Wis": 4} → {"dex": 5, "con": 6, "int": 5, "wis": 4}; traits + Limited Amphibiousness; Trident attack {"kind": "melee-or-ranged", "toHit": 7, "damage": [{"dice": "2d6+4", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 7, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "2d6+4", "type": "piercing"}]}
- **Sahuagin Priestess** p265: skills {} → {"Perception": 6, "Religion": 3}; traits + Spellcasting; traits − Bite; traits − Claws; traits − Multiattack; actions + Bite; actions + Claws; actions + Multiattack; spellcasting slot lists changed
- **Salamander** p267: resistances [] → ["bludgeoning, piercing, and slashing from nonmagical weapons"]; vulnerabilities null → ["cold"]; languages ["lgnan"] → ["Ignan"]; Spear attack {"kind": "melee-or-ranged", "toHit": 7, "damage": [{"dice": "2d6+4", "type": "piercing"}, {"dice": "1d6", "type": "fire"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 7, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "2d6+4", "type": "piercing"}, {"dice": "1d6", "type": "fire"}]}
- **Satyr** p268: Shortbow attack {"kind": "ranged", "toHit": 5, "damage": [{"dice": "1d6+3", "type": "piercing"}], "range": "range80/320ft"} → {"kind": "ranged", "toHit": 5, "range": "80/320ft", "damage": [{"dice": "1d6+3", "type": "piercing"}]}
- **Scarecrow** p269: resistances [] → ["bludgeoning, piercing, and slashing from nonmagical weapons"]; vulnerabilities null → ["fire"]; conditionImmunities [] → ["charmed", "exhaustion", "frightened", "paralyzed", "poisoned", "unconscious"]; languages ["understands the languages of its creator but\ncan't speak"] → ["understands the languages of its creator but can't speak"]; traits − Claw; traits − Multiattack; traits − Terrifying Glare; actions + Claw; actions + Multiattack; actions + Terrifying Glare
- **Scorpion** p338: languages ["-"] → []; Sting attack {"kind": "melee", "toHit": 2, "damage": [{"dice": "1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 2, "reach": "5ft", "damage": [{"dice": "1d8", "type": "poison"}]}
- **Scout** p350: Longbow attack {"kind": "ranged", "toHit": 4, "damage": [{"dice": "1d8+2", "type": "piercing"}]} → {"kind": "ranged", "toHit": 4, "range": "150/600ft", "damage": [{"dice": "1d8+2", "type": "piercing"}]}
- **Sea Horse** p338: xp 10 → 0; languages ["-"] → []
- **Shadow** p270: skills {} → {"Stealth": 4}; resistances [] → ["acid", "cold", "fire", "lightning", "thunder", "bludgeoning, piercing, and slashing from nonmagical weapons"]; immunities [] → ["necrotic", "poison"]; vulnerabilities null → ["radiant"]; conditionImmunities [] → ["exhaustion", "frightened", "grappled", "paralyzed", "petrified", "poisoned", "prone", "restrained"]; languages ["-"] → []
- **Shambling Mound** p271: skills {} → {"Stealth": 2}; immunities [] → ["lightning"]; languages ["-"] → []; actions + Engulf; Slam save con 14 → None None
- **Shield Guardian** p272: conditionImmunities [] → ["charmed", "exhaustion", "frightened", "paralyzed", "poisoned"]; senses ["blindsight 10 ft.", "darkvision 60 ft.", "Damage Immunities poison Condition Immunities charmed", "exhaustion", "frightened", "paralyzed", "poisoned"] → ["blindsight 10 ft.", "darkvision 60 ft."]; languages ["understands commands given in any language but\ncan't speak"] → ["understands commands given in any language but can't speak"]
- **Skeleton** p273: vulnerabilities null → ["bludgeoning"]; conditionImmunities [] → ["exhaustion", "poisoned"]; languages ["understands all languages it knew in life but\ncan't speak"] → ["understands all languages it knew in life but can't speak"]; traits − Shortbow; traits − Shortsword; actions + Shortbow; actions + Shortsword
- **Slaad Tadpole** p277: skills {} → {"Stealth": 4}
- **Specter** p280: resistances [] → ["acid", "cold", "fire", "lightning", "thunder", "bludgeoning, piercing, and slashing from nonmagical weapons"]; conditionImmunities [] → ["charmed", "exhaustion", "grappled", "paralyzed", "petrified", "poisoned", "prone", "restrained", "unconscious"]; languages ["understands all languages it knew in life but\ncan't speak"] → ["understands all languages it knew in life but can't speak"]
- **Spider** p338: skills {} → {"Stealth": 4}; languages ["-"] → []; Bite attack {"kind": "melee", "toHit": 4, "damage": [{"dice": "1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d4", "type": "poison"}]}
- **Sprite** p284: Shortbow attack {"kind": "ranged", "toHit": 6, "damage": [{"dice": "1", "type": "piercing"}], "range": "range40/160ft"} → {"kind": "ranged", "toHit": 6, "range": "40/160ft", "damage": [{"dice": "1", "type": "piercing"}]}
- **Spy** p350: skills {} → {"Deception": 5, "Insight": 4, "Investigation": 5, "Perception": 6, "Persuasion": 5, "Sleight of Hand": 4, "Stealth": 4}; traits + Sneak Attack (1/Turn); traits − Sneak Attack (1jTurn); Hand Crossbow attack {"kind": "ranged", "toHit": 4, "damage": [{"dice": "1d6+2", "type": "piercing"}], "range": "range30/120ft"} → {"kind": "ranged", "toHit": 4, "range": "30/120ft", "damage": [{"dice": "1d6+2", "type": "piercing"}]}
- **Stirge** p285: speed {"walk": 0, "fly": 40} → {"walk": 10, "fly": 40}; languages ["-"] → []; traits − Blood Drain; actions + Blood Drain
- **Succubus/Incubus** p286: skills {} → {"Deception": 9, "Insight": 5, "Perception": 5, "Persuasion": 9, "Stealth": 7}; resistances [] → ["cold", "fire", "lightning", "poison", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits − Charm; traits − Claw (Fiend Form Only); traits − Draining Kiss; traits − Etherealness; actions + Charm; actions + Claw (Fiend Form Only); actions + Draining Kiss; actions + Etherealness
- **Swarm of Beetles** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of insects medium swarm of tiny beasts, unaligned" → "unaligned"; speed {"walk": 20, "climb": 20} → {"walk": 20, "climb": 20, "burrow": 5}; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []; traits − Burrowing
- **Swarm of Centipedes** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of insects medium swarm of tiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []; traits + Centipede Poison; traits − Poisonous Swarm
- **Swarm of Insects** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of insects medium swarm of tiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []
- **Swarm of Poisonous Snakes** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of poisonous snakes medium swarm of tiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []; actions − Spider Climb; actions − Swarm of Beetles; actions − Swarm of Centipedes; actions − Swarm of Spiders; actions − Swarm of Wasps; actions − Web Sense; actions − Web Walker
- **Swarm of Quippers** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of quippers medium swarm oftiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []
- **Swarm of Rats** p340: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of rats medium swarm of tiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; senses ["darkvision 30 ft.", "languages -"] → ["darkvision 30 ft."]
- **Swarm of Ravens** p340: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of ravens medium swarm of tiny beasts, unaligned" → "unaligned"; skills {} → {"Perception": 5}; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; senses ["languages-"] → []
- **Swarm of Spiders** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of insects medium swarm of tiny beasts, unaligned" → "unaligned"; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []; traits + Spider Climb; traits + Web Sense; traits + Web Walker; traits − Spider Traits
- **Swarm of Wasps** p339: type "swarm" → "beast"; tags [] → ["swarm"]; alignment "of insects medium swarm of tiny beasts, unaligned" → "unaligned"; speed {"walk": 20, "climb": 20} → {"walk": 5, "fly": 30}; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "petrified", "prone", "restrained", "stunned"]; languages ["-"] → []; traits − Flying Swarm
- **Tarrasque** p287: saves {} → {"int": 5, "wis": 9, "cha": 9}; immunities [] → ["fire", "poison", "bludgeoning, piercing, and slashing from nonmagical weapons"]; conditionImmunities [] → ["charmed", "frightened", "paralyzed", "poisoned"]; languages ["-"] → []; traits + Legendary Resistance (3/Day); traits − Legendary Resistance (3/day); actions + Claw; actions + Frightful Presence; actions + Horns; actions + Swallow; actions + Tail; legendary perRound None → 3; legendary actions [] → ['Attack', 'Chomp', 'Move']
- **Thug** p351: skills {} → {"Intimidation": 2}; Heavy Crossbow attack {"kind": "ranged", "toHit": 2, "damage": [{"dice": "1d10", "type": "piercing"}], "range": "range100/400ft"} → {"kind": "ranged", "toHit": 2, "range": "100/400ft", "damage": [{"dice": "1d10", "type": "piercing"}]}
- **Treant** p290: resistances ["bludgeoning", "piercing Damage Vulnerabilities fire"] → ["bludgeoning", "piercing"]; vulnerabilities null → ["fire"]; actions + Animate Trees (1/Day); actions − Animate Trees (1/day); Rock attack {"kind": "ranged", "toHit": 10, "damage": [{"dice": "4d10+6", "type": "bludgeoning"}], "range": "range60/180ft"} → {"kind": "ranged", "toHit": 10, "range": "60/180ft", "damage": [{"dice": "4d10+6", "type": "bludgeoning"}]}
- **Troglodyte** p291: skills {} → {"Stealth": 2}
- **Troll** p292: skills {} → {"Perception": 1}
- **Ultroloth** p315: speed {} → {"walk": 30, "fly": 60}; resistances [] → ["cold", "fire", "lightning", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits + Innate Spellcasting
- **Umber Hulk** p293: traits + Tunneler; actions + Claw; actions + Mandibles; actions + Multiattack
- **Vampire Spawn** p299: saves {"Dex": 6, "Wis": 3} → {"dex": 6, "wis": 3}; skills {} → {"Perception": 3, "Stealth": 6}; resistances [] → ["necrotic", "bludgeoning, piercing, and slashing from nonmagical weapons"]; traits − Forbiddance; traits − Greatsword; traits − Multiattack; traits − Spel/casting; traits − Stake to the Heart; traits − Sunlight Hypersensitivity
- **Veteran** p351: Heavy Crossbow attack {"kind": "ranged", "toHit": 3, "damage": [{"dice": "1d10", "type": "piercing"}], "range": "range100/400ft"} → {"kind": "ranged", "toHit": 3, "range": "100/400ft", "damage": [{"dice": "1d10", "type": "piercing"}]}
- **Vulture** p340: skills {} → {"Perception": 3}; senses ["languages -"] → []
- **Warhorse** p341: languages ["-"] → []
- **Warhorse Skeleton** p274: immunities [] → ["poison"]; vulnerabilities null → ["bludgeoning"]; languages ["-"] → []
- **Water Weird** p300: ac {"value": 131} → {"value": 13}; resistances [] → ["fire", "bludgeoning, piercing, and slashing from nonmagical weapons"]; conditionImmunities [] → ["exhaustion", "grappled", "paralyzed", "poisoned", "restrained", "prone", "unconscious"]
- **Weasel** p341: languages ["-"] → []
- **Wight** p301: skills {} → {"Perception": 3, "Stealth": 4}; resistances [] → ["necrotic", "bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered"]; Longbow attack {"kind": "ranged", "toHit": 4, "damage": [{"dice": "1d8+2", "type": "piercing"}], "range": "range150/600ft"} → {"kind": "ranged", "toHit": 4, "range": "150/600ft", "damage": [{"dice": "1d8+2", "type": "piercing"}]}
- **Will-o'-Wisp** p302: resistances [] → ["acid", "cold", "fire", "necrotic", "thunder", "bludgeoning, piercing, and slashing from nonmagical weapons"]; immunities [] → ["lightning", "poison"]; conditionImmunities [] → ["exhaustion", "grappled", "paralyzed", "poisoned", "prone", "restrained", "unconscious"]
- **Winter Wolf** p341: skills {} → {"Perception": 5, "Stealth": 3}; actions + Cold Breath; actions − Cold Breath (Recharge 5-6)
- **Wolf** p342: languages ["-"] → []
- **Wraith** p303: resistances [] → ["acid", "cold", "fire", "lightning", "thunder", "bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered"]; conditionImmunities [] → ["charmed", "exhaustion", "grappled", "paralyzed", "petrified", "poisoned", "prone", "restrained"]
- **Wyvern** p304: skills {} → {"Perception": 4}; languages ["-"] → []
- **Xorn** p305: skills {} → {"Perception": 6, "Stealth": 3}; resistances [] → ["piercing and slashing from nonmagical weapons that aren't adamantine"]
- **Yeti** p306: immunities [] → ["cold"]
- **Yuan-ti Abomination** p309: skills {} → {"Perception": 5, "Stealth": 6}; conditionImmunities [] → ["poisoned"]; traits + Innate Spellcasting (Abomination Form Only); traits + Magic Resistance; Longbow (Abomination Form Only) attack {"kind": "ranged", "toHit": 6, "damage": [{"dice": "2d8+3", "type": "piercing"}, {"dice": "3d6", "type": "poison"}], "range": "range150/600ft"} → {"kind": "ranged", "toHit": 6, "range": "150/600ft", "damage": [{"dice": "2d8+3", "type": "piercing"}, {"dice": "3d6", "type": "poison"}]}
- **Yuan-ti Malison** p310: skills {} → {"Deception": 5, "Stealth": 4}; conditionImmunities [] → ["poisoned"]; traits + Innate Spellcasting (Yuan-ti Form Only); traits − Bite; traits − Bite (Snake Form Only); traits − Constrict; traits − Longbow (Yuan-ti Form Only); traits − Multiattack (Yuan-ti Form Only); traits − Scimitar (Yuan-ti Form Only); actions + Bite (Type 1); actions + Bite (Type 2); actions + Bite (Type 3, Snake Form Only); actions + Constrict (Type 3); actions + Longbow (Type 1, Yuan-ti Form Only); actions + Longbow (Type 3, Yuan-ti Form Only); actions + Multiattack (Type 1, Yuan-ti Form Only); actions + Multiattack (Type 2, Yuan-ti Form Only); actions + Multiattack (Type 3, Yuan-ti Form Only); actions + Scimitar (Type 1, Yuan-ti Form Only); actions + Scimitar (Type 3, Yuan-ti Form Only); spellcasting.dc 1 → 13
- **Yuan-ti Pureblood** p311: skills {} → {"Deception": 6, "Perception": 3, "Stealth": 3}; traits + Innate Spellcasting; Shortbow attack {"kind": "ranged", "toHit": 3, "damage": [{"dice": "1d6+1", "type": "piercing"}, {"dice": "2d6", "type": "poison"}], "range": "range80/320ft"} → {"kind": "ranged", "toHit": 3, "range": "80/320ft", "damage": [{"dice": "1d6+1", "type": "piercing"}, {"dice": "2d6", "type": "poison"}]}
- **Zombie** p317: saves {} → {"wis": 0}; conditionImmunities [] → ["poisoned"]; languages ["understands the languages it knew in life but\ncan't speak"] → ["understands the languages it knew in life but can't speak"]


## Fix pass (2026-12-06)
- **AC regex.** The AC regex now accepts a stray "." between the number and "(". Xorn (p305) gains its
  "natural armor" note. Trailing text after the parenthesis joins the note, as in mm-1.
- **Save-only damage.** The hit's damage clause stops at the save clause, so poison dice that apply only on a
  failed save left `damage` and remain in `extra`. Affected attacks:
  - Assassin (Shortsword and Light Crossbow);
  - Giant Centipede;
  - Giant Poisonous Snake;
  - Giant Scorpion (Sting);
  - Giant Spider (p329, image-checked);
  - Giant Wasp;
  - Giant Wolf Spider;
  - Phase Spider;
  - Poisonous Snake;
  - Scorpion and Spider (p338, image-checked).
  The Poisonous Snake, Scorpion and Spider print a flat "1 piercing damage" on a hit. Those now store damage
  dice "1" piercing; before, the save dice had been taken as their hit damage.
- **Spot checks against the page image:** Satyr p268, Skeleton p273, Wight p301, Killer Whale p332, Warhorse
  Skeleton p274. Each field matches.
