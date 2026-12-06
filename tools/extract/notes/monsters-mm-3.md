# monsters-mm-3: Monster Manual, PDF pages 176-260

## Status
Done; quality pass complete. Regenerate with `python3 tools/extract/monsters-mm-3.py`. A second run produces a byte-identical file.

- File: `data/monsters/monsters-mm-3.json`: **92 entries, 92 expected, 0 missing**. The parser reports `problems=0`.
- **`expected`** has 92 names: the 89 stat-block names on pp. 176-260, plus three variants. The variants are Mind Flayer Arcanist (p223), Quaggoth Thonot (p257) and Psychic Gray Ooze (p241).
- **Independent count:** 89 "Armor Class" lines on pp. 176-260, plus the three variants, which have no AC line of their own, gives 92. This agrees with the 92 entries.
- **Validator:** `npx tsx tools/validate_unit.ts data/monsters/monsters-mm-3.json` prints `92 entries, 92 expected, 0 missing` and exits 0.
- **`npx vitest run`:** 12 test files and 124 tests pass.
- **Summaries:** `tools/extract/summaries/monsters-mm-3.json` holds 89 monsters, 12 anchors, 3 lairs and 3 variants. All 92 entries carry an own-words `summary`. Every trait, action, reaction, legendary action and lair text is condensed in my own words.
- **Number guard:** every number in authored text must also occur in that monster's raw text slice. Where duplicate numbers need it, `nums` is listed explicitly.

## Formula checks (same set as monsters-mm-2.py)
The parser checks these and reports a problem for every failure:
- to-hit = PB + STR or DEX mod. For spell attacks, any mod is allowed.
- save and spell DCs = 8 + PB + mod.
- each save and skill = mod + PB, or mod + 2×PB.
- passive Perception = 10 + Perception (or WIS mod).
- CR agrees with XP.
- HP average matches its dice.
- the hit die matches the creature's size.

Each failure was checked against the rendered page image. It was then either fixed in a VERIFIED_* table with a page comment, or accepted in `PRINTED_AS_IS` as a printed book oddity. Each accepted value carries a page comment, and an accept that goes unused is itself reported as a problem.

Accepted as printed:
- Night Hag (p179): spell DC 13 and +5, Deception, Insight, Perception and Stealth.
- Half-Red Dragon Veteran (p181): its to-hit values and DC 15.
- Hobgoblin Warlord (p188): +9 to hit.
- Kraken (p198): its to-hit, DCs and saves.
- Kuo-toa Archpriest and Kuo-toa Whip (p201): Religion.
- Lich (p203): Arcana +18.
- Weretiger (p211): DC 14.
- Merrow (p220): passive Perception 12.
- Mind Flayer (p223): +7 to hit, which is INT-based.
- Purple Worm (p256): +9 to hit and DC 21.
- Quaggoth and Quaggoth Thonot (p257): passive Perception 10.
- Remorhaz (p259): DC 15.
- Young Remorhaz (p259): +6 to hit.

Two other printed oddities are kept as printed:
- Hobgoblin Captain (p187): the greatsword damage is printed as "piercing".
- Psychic Gray Ooze (p241): DC 10.

## Values read from the page image
- `MANUAL_TYPE` covers the 12 entries whose size, type and alignment line is missing from the text layer: Harpy, Invisible Stalker, Jackalwere, Kenku, Kobold, Kuo-toa Archpriest, Lizard King/Queen, Medusa, Ice Mephit, Magma Mephit, Ochre Jelly and Orc. In this pass I re-checked all 12 against the images of pp. 182-247 and all match.
- `MANUAL_STATS`:
  - Kenku (p195): AC 13, HP 13 (3d8), speed 30.
  - Myconid Sprout (p231): AC 10, HP 7 (2d6), speed 10.
- `VERIFIED_FIXES`: Owlbear (p250) HP dice 7d10+21. The text layer reads 7d10+11.
- `VERIFIED_ABILITY_FIXES`:
  - Otyugh (p249): STR 16.
  - Pentadrone (p227): CHA 13.
  - Intellect Devourer (p192): 6/14/13/12/11/10.
  - Pseudodragon (p255): 6/15/13/10/12/10.
- `CUT_AT` cuts the Mind Flayer and Quaggoth spans at their VARIANT sidebars. The variant entries are built from the sidebar text.
- `RE_BODY_SUBS` and `BODY_SUBS` repair OCR in the body text. This block is shared, word for word, with monsters-mm-4.py.

## Lairs
Lair data is authored in my own words for three monsters. The number guard checks each lair against its raw lair pages.
- **Kraken (pp. 197-198):** three lair actions and the regional effects.
- **Lich (p204):** three lair actions. The earlier notes said the MM has no Lich lair. That was wrong: p204 prints LAIR ACTIONS.
- **Mummy Lord (pp. 229-230):** three lair actions and the regional effects. The wracking-pain damage is 1d6 necrotic per spell level, DC 16 Constitution, read from the page.

## Spot checks (field by field against the page image, this pass)
All fields matched the image:
- Kenku (p195)
- Myconid Sprout (p231)
- Owlbear (p250)
- Kraken (p198): header and saves.
- Purple Worm (p256): header and saves.

The type lines of the 12 `MANUAL_TYPE` entries were also checked, as listed above.

## Known limits and uncertainties
- **Bone Naga (p234):** the structured `spellcasting` holds only the guardian-naga option (Wisdom, cleric list). The spirit-naga option (Intelligence, wizard list) appears only in the trait text, because the schema allows a single spellcasting block.
- **Mind Flayer and Mind Flayer Arcanist:** psionic innate spells appear only in the trait text. For the Arcanist, the structured `spellcasting` holds the wizard list.
- **Kuo-toa Monitor (p199 sidebar):** not extracted. It has no index entry and is not in `expected`.
- **Skill keys** in this unit are lowercase (`perception`), as they already were before this pass. mm-1, mm-2 and mm-4 capitalise them. The engine lowercases skill keys (`src/engine/combat.ts`), so behaviour is unaffected. I did not change it.
- **Myconid Sprout** prints Challenge 0 (10 XP). This is the book's value for CR 0 and is kept.

## Changes in this pass vs. the previous committed file
Only format changes were made to these fields; they are counted here, not listed:

| Field | Change | Count |
|---|---|---|
| senses | spacing and "ft." | 69 |
| AC notes | parentheses dropped | 65 |
| attack reach/range | format | 49 |
| save effects | condensed | 41 |
| immunities | format | 9 |
| languages | format | 8 |
| resistances | format | 7 |

Two other kinds of change are not listed one by one:
- Every entry gained a `summary` and condensed own-words text.
- Trait and action names had OCR repairs, for example "Innate Spe/lcasting (1jDay)" became "Innate Spellcasting (1/Day)". These show as a remove and an add in the list below.

All other changes, each with its page:

- **Bone Naga** p234: traits + Spellcasting; spellcasting.casterLevel None → 5; spellcasting slot lists changed
- **Dust Mephit** p216: traits + Innate Spellcasting (1/Day); traits − Innate Spe/lcasting (1jDay); spellcasting.ability None → cha
- **Gelatinous Cube** p243: traits + Transparent; actions + Engulf; Pseudopod save dex 12 → None None
- **Green Hag** p178: traits + Innate Spellcasting
- **Guardian Naga** p235: traits + Spellcasting; spellcasting slot lists changed
- **Half-Ogre** p239: actions + Javelin; Battleaxe attack {"kind": "melee", "toHit": 5, "damage": [{"dice": "2d8+3", "type": "slashing"}, {"dice": "2d6+3", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 5, "reach": "5ft", "damage": [{"dice": "2d8+3", "type": "slashing"}]}
- **Hobgoblin Warlord** p188: actions + Javelin; Shield Bash attack {"kind": "melee", "toHit": 9, "damage": [{"dice": "1d4+3", "type": "bludgeoning"}, {"dice": "1d6+3", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 9, "reach": "5ft", "damage": [{"dice": "1d4+3", "type": "bludgeoning"}]}
- **Homunculus** p189: immunities ["poison -----", "i", "l4"] → ["poison"]; Bite attack null → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1", "type": "piercing"}]}
- **Hydra** p191: traits + Multiple Heads; traits − Multiattack; actions + Multiattack; actions − Multiple Heads
- **Ice Mephit** p216: traits + Innate Spellcasting (1/Day); traits − Innate Spellcasting (1jDay); spellcasting.ability None → cha
- **Intellect Devourer** p192: abilities {"int": 12, "wis": 6, "str": 14, "dex": 13, "con": 11, "cha": 10} → {"str": 6, "dex": 14, "con": 13, "int": 12, "wis": 11, "cha": 10}
- **Invisible Stalker** p193: traits − Multiattack; actions + Multiattack
- **Jackalwere** p194: tags ["human", "shapechanger"] → ["shapechanger"]; actions + Bite (Jackal or Hybrid Form Only)
- **Kenku** p195: tags [] → ["kenku"]; alignment "neutral evil" → "chaotic neutral"; hp {"average": 13, "dice": "3d6"} → {"average": 13, "dice": "3d8"}
- **Kraken** p198: saves {"str": 18, "dex": 8, "con": 15, "int": 14} → {"str": 18, "dex": 8, "con": 15, "int": 14, "wis": 12}; Bite attack {"kind": "melee", "toHit": 18, "damage": [{"dice": "3d8+10", "type": "piercing"}, {"dice": "12d6", "type": "acid"}], "reach": "5ft"} → {"kind": "melee", "toHit": 18, "reach": "5ft", "damage": [{"dice": "3d8+10", "type": "piercing"}]}; Bite save con 25 → None None; legendary actions ['Lightning Storm', 'Tentacle Attack or Fling'] → ['Ink Cloud', 'Lightning Storm', 'Tentacle Attack or Fling']
- **Kuo-toa** p200: traits + Slippery; traits − Ethereal Plane; actions − Slippery
- **Kuo-toa Archpriest** p201: traits + Spellcasting; traits − Ethereal Plane
- **Kuo-toa Whip** p201: traits + Spellcasting; traits − Ethereal Plane
- **Lamia** p202: traits + Innate Spellcasting
- **Lich** p203: traits + Legendary Resistance (3/Day); traits + Spellcasting; traits − Legendary Resistance (3JDay); traits − Paralyzing Touch; actions + Paralyzing Touch; legendary actions ['Cantrip', 'Paralyzing Touch'] → ['Cantrip', 'Disrupt Life', 'Frightening Gaze', 'Paralyzing Touch']; spellcasting slot lists changed; lair added
- **Lizardfolk** p205: actions + Javelin; Heavy Club attack {"kind": "melee", "toHit": 4, "damage": [{"dice": "1d6+2", "type": "bludgeoning"}, {"dice": "1d6+2", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d6+2", "type": "bludgeoning"}]}
- **Lizardfolk Shaman** p206: Claws (Lizardfolk Form Only) attack null → {"kind": "melee", "toHit": 4, "reach": "5ft", "damage": [{"dice": "1d4+2", "type": "slashing"}]}; spellcasting.ability None → wis; spellcasting.dc None → 12; spellcasting.attackBonus None → 4; spellcasting.casterLevel None → 5
- **Magma Mephit** p217: languages ["lgnan", "Terran"] → ["Ignan", "Terran"]; traits + Innate Spellcasting (1/Day); traits − Fire Breath (Recharge 6); traits − Innate Spellcasting (1JDay); actions + Fire Breath; spellcasting.ability None → cha; spellcasting.dc None → 10
- **Mind Flayer** p223: traits + Innate Spellcasting (Psionics)
- **Mind Flayer Arcanist** p223: traits + Innate Spellcasting (Psionics); traits + Spellcasting; traits − Variant: Arcanist
- **Monodrone** p225: actions + Javelin
- **Mummy Lord** p230: traits + Spellcasting; Rotting Fist attack {"kind": "melee", "toHit": 9, "damage": [{"dice": "3d6+4", "type": "bludgeoning"}], "reach": "5ft"} → {"kind": "melee", "toHit": 9, "reach": "5ft", "damage": [{"dice": "3d6+4", "type": "bludgeoning"}, {"dice": "6d6", "type": "necrotic"}]}; legendary actions ['Attack'] → ['Attack', 'Blasphemous Word', 'Blinding Dust', 'Channel Negative Energy', 'Whirlwind of Sand']
- **Myconid Adult** p233: traits − Pacifying Spores (3fDay); actions + Pacifying Spores
- **Myconid Sovereign** p233: actions + Animating Spores; actions − Animating Spores (3fDay)
- **Myconid Sprout** p231: ac {"value": 12, "note": "natural armor"} → {"value": 10}; hp {"average": 11, "dice": "2d6"} → {"average": 7, "dice": "2d6"}; speed {"walk": 20} → {"walk": 10}; cr "1/4" → "0"; xp 50 → 10; actions + Rapport Spores; actions − Rapport Spores (3jDay); Fist attack null → {"kind": "melee", "toHit": 1, "reach": "5ft", "damage": [{"dice": "1d4-1", "type": "bludgeoning"}, {"dice": "1d4", "type": "poison"}]}
- **Night Hag** p179: traits + Innate Spellcasting
- **Nothic** p237: traits − Multiattack; traits − Weird Insight; actions + Multiattack; actions + Weird Insight
- **Ogre** p238: actions + Javelin; Greatclub attack {"kind": "melee", "toHit": 6, "damage": [{"dice": "2d8+4", "type": "bludgeoning"}, {"dice": "2d6+4", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 6, "reach": "5ft", "damage": [{"dice": "2d8+4", "type": "bludgeoning"}]}
- **Oni** p240: traits + Innate Spellcasting
- **Orc** p247: actions + Javelin
- **Orc Eye of Gruumsh** p248: traits + Spellcasting; Spear attack {"kind": "melee-or-ranged", "toHit": 5, "damage": [{"dice": "2d8+3", "type": "piercing"}], "reach": "5ft", "range": "20/60ft"} → {"kind": "melee-or-ranged", "toHit": 5, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d6+3", "type": "piercing"}, {"dice": "1d8", "type": "piercing"}]}
- **Orc War Chief** p247: actions + Battle Cry; actions − Battle Cry (1JDay); Greataxe attack null → {"kind": "melee", "toHit": 6, "reach": "5ft", "damage": [{"dice": "1d12+4", "type": "slashing"}, {"dice": "1d8", "type": "slashing"}]}; Spear attack {"kind": "melee-or-ranged", "toHit": 6, "damage": [{"dice": "2d8+4", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee-or-ranged", "toHit": 6, "reach": "5ft", "range": "20/60ft", "damage": [{"dice": "1d6+4", "type": "piercing"}, {"dice": "1d8", "type": "piercing"}]}
- **Orog** p248: actions + Javelin; Greataxe attack {"kind": "melee", "toHit": 6, "damage": [{"dice": "1d12+4", "type": "slashing"}, {"dice": "1d6+4", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 6, "reach": "5ft", "damage": [{"dice": "1d12+4", "type": "slashing"}]}
- **Owlbear** p250: hp {"average": 59, "dice": "7d10+11"} → {"average": 59, "dice": "7d10+21"}
- **Pentadrone** p227: traits + Disintegration; Paralysis Gas save None None → con 11; Paralysis Gas recharge None → 5-6
- **Piercer** p253: languages ["- \""] → []; Drop attack {"kind": "melee", "toHit": 3, "damage": [{"dice": "1d6", "type": "piercing"}]} → {"kind": "melee", "toHit": 3, "damage": [{"dice": "1d6", "type": "piercing"}], "reach": "directlyunderneath"}
- **Pixie** p254: traits + Innate Spellcasting; traits − Innate Spe/lcasting; spellcasting.ability None → cha; spellcasting.dc None → 12
- **Pseudodragon** p255: abilities {"str": 15, "dex": 13, "con": 10, "int": 12, "wis": 10, "cha": 6} → {"str": 6, "dex": 15, "con": 13, "int": 10, "wis": 12, "cha": 10}
- **Purple Worm** p256: saves {"wis": 4} → {"con": 11, "wis": 4}; Bite attack {"kind": "melee", "toHit": 9, "damage": [{"dice": "3d8+9", "type": "piercing"}, {"dice": "6d6", "type": "acid"}], "reach": "10ft"} → {"kind": "melee", "toHit": 9, "reach": "10ft", "damage": [{"dice": "3d8+9", "type": "piercing"}]}
- **Quadrone** p227: Shortbow attack {"kind": "ranged", "toHit": 4, "damage": [{"dice": "1d6+2", "type": "piercing"}]} → {"kind": "ranged", "toHit": 4, "range": "80/320ft", "damage": [{"dice": "1d6+2", "type": "piercing"}]}
- **Rakshasa** p258: spellcasting.ability None → cha; spellcasting.dc None → 18; spellcasting.attackBonus None → 10
- **Remorhaz** p259: Bite attack null → {"kind": "melee", "toHit": 11, "reach": "10ft", "damage": [{"dice": "6d10+7", "type": "piercing"}, {"dice": "3d6", "type": "fire"}]}; Swallow save con 15 → None None
- **Smoke Mephit** p218: languages ["Au ran", "lgnan"] → ["Auran", "Ignan"]; traits + Innate Spellcasting (1/Day); traits − Innate Spellcasting (1JDay); spellcasting.ability None → cha
- **Spirit Naga** p235: traits + Spellcasting
- **Steam Mephit** p218: languages ["Aquan", "lgnan"] → ["Aquan", "Ignan"]; traits + Innate Spellcasting (1/Day); traits − Innate Spellcasting (1JDay); spellcasting.ability None → cha
- **Tridrone** p226: actions + Javelin; Fist attack {"kind": "melee", "toHit": 3, "damage": [{"dice": "1d4+1", "type": "bludgeoning"}, {"dice": "1d6+1", "type": "piercing"}], "reach": "5ft"} → {"kind": "melee", "toHit": 3, "reach": "5ft", "damage": [{"dice": "1d4+1", "type": "bludgeoning"}]}
- **Werebear** p209: traits + Keen Smell
- **Wereboar** p210: traits + Charge (Boar or Hybrid Form Only); traits + Relentless (Recharges after a Short or Long Rest)
- **Winged Kobold** p196: Dropped Rock attack {"kind": "ranged", "toHit": 5, "damage": [{"dice": "1d6+3", "type": "bludgeoning"}]} → {"kind": "ranged", "toHit": 5, "damage": [{"dice": "1d6+3", "type": "bludgeoning"}], "range": "directlybelow"}


## Fix pass (2026-12-06)
- **Rejoined save abbreviations** (as in mm-1). No mm-3 value changed.
- **Save-only damage.** The hit's damage clause stops at the save clause. Poison dice that apply only on a
  failed save were removed from `damage` (they remain in `extra`):
  - Guardian Naga Bite (p235);
  - Spirit Naga Bite (p235);
  - Purple Worm Tail Stinger (p256).
- **Guardian Naga Spit Poison (p235).** This is a ranged attack whose hit only forces the DC 15 Con save
  (10d8 poison, half on a success). The schema requires at least one damage entry, so the summaries spec keeps
  10d8 poison in `attack.damage` and the save text in `extra`.
  - The engine therefore deals 10d8 on every hit and ignores the save. The full damage is a known
    overstatement.
  - Fixing it needs a hit-then-save attack shape (schema/engine).
- **Spot checks against the page image:** Oni p240, Smoke Mephit p218, Medusa p215, Grimlock p176. Each field
  matches.
