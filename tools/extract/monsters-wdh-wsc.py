"""Extractor for unit monsters-wdh-wsc: the stat blocks printed in Waterdeep: Dragon Heist (appendix B "Monsters
and NPCs", PDF pp 194-220; the rest of the book only points at Monster Manual / appendix B blocks) and in
The Wild Sheep Chase (v2, PDF pp 2 and 5).

The text layer of the WDH appendix is OCR with broken columns and noise ('Creataxe', '1Sd8', 'S' for 5), so
every stat block was transcribed from the rendered page images (raw/_img/wdh-p<N>.png, 110 dpi, with 150 dpi
crops for Jarlaxle, Laeral and Victoro) into RAW_WDH below, one line per stat line / trait / action;
continuation lines (spell lists, numbered rays, bullet options) are indented two spaces. The Wild Sheep Chase
has a clean text layer; RAW_WSC copies it with spacing/capitalisation normalised (see notes).
Numbers are parsed from RAW and checked with the monster-manual formula checks (CR/XP, hit dice, saves,
skills, passive Perception, to-hit, save DCs, spell DC/attack); every printed inconsistency must be listed in
ACCEPT (each was re-read on the page image). Own-words text comes from summaries/monsters-wdh-wsc.json; numbers
in it must occur in the printed text. `expected` = stat-block titles found in the text layer (+ the three
titles the text layer garbled, read on the images); the census counts 'Armor Class' lines.
Writes data/monsters/monsters-wdh-wsc.json. Run: python3 tools/extract/monsters-wdh-wsc.py
"""
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

UNIT = "monsters-wdh-wsc"
CATEGORY = "monsters"
BOOKS = {"wdh": "waterdeep-dragon-heist", "wsc": "the-wild-sheep-chase-v2"}
BOOK_LABEL = {"waterdeep-dragon-heist": "Waterdeep: Dragon Heist", "the-wild-sheep-chase-v2": "The Wild Sheep Chase"}
# book key -> (stat-block pages, number of 'Armor Class' lines in the text layer of those pages). WDH: no other
# page of the book has a stat block (p8 legend, p192 prose, pp 55/115/123 only modify existing blocks).
# WSC: pp 1, 3, 4, 6 only point at Monster Manual creatures (wolves, brown bear, pony, apes, gibbering mouther).
CENSUS = {"wdh": (range(194, 221), 31), "wsc": (range(1, 7), 3)}
ALIASES = {"Volothamp Geddarm": ['Volothamp "Volo" Geddarm', "Volo"]}
# text-layer title -> book name (OCR noise in the large title font)
TITLE_FIX = {
    "B ARNIBUS B LASTWIND": "Barnibus Blastwind", "H LAM": "Hlam", "jALESTER S ILVERMANE": "Jalester Silvermane",
    "j ARLAXLE BAENRE": "Jarlaxle Baenre", "WALKING STATUE OF WAT ERDEEP": "Walking Statue of Waterdeep",
    'VoLOTHAMP "VoLo" GEDDARM': 'Volothamp "Volo" Geddarm',
}
# titles whose text-layer block is too garbled to pair with its type line ('BARD' sits apart from its block,
# '!STRID HORN' / 'Mediu{n humanoid', Manshoon's title is missing); read on the page images 196, 200, 210
MANUAL_TITLES = {"wdh": ["Bard", "Istrid Horn", "Manshoon"]}
# Catalog collisions (2026-12-06). src/engine/data.ts indexes every monster file by normalized name (+ aliases) and
# the first file in sorted order wins. These blocks are printed with the same statistics in another book and are not
# stored here (their titles leave `expected`); the other unit's entry serves the name. Compared field by field
# (stat line, every attack's to-hit/reach/range/damage, save DCs, spellcasting, trait and action names):
# - Volo's Guide to Monsters (monsters-volo): Apprentice Wizard (WDH p195 / Volo p210), Bard (p196 / p212),
#   Gazer (p204 / p127, both images read), Martial Arts Adept (p210 / p217), Swashbuckler (p217 / p218);
# - Tomb of Annihilation (monsters-toa-tyranny, which now carries the aliases "Volothamp Geddarm" and "Volo"):
#   Volothamp Geddarm (WDH p219 / ToA p236).
SAME_ELSEWHERE = {"Apprentice Wizard": "monsters-volo", "Bard": "monsters-volo", "Gazer": "monsters-volo",
                  "Martial Arts Adept": "monsters-volo", "Swashbuckler": "monsters-volo",
                  "Volothamp Geddarm": "monsters-toa-tyranny"}
# printed values that fail a formula check; each was re-read on the page image and is kept as printed
# no block of these two books shares its name with a Monster Manual entry
MM_DIFFERS = {}
MM_SAME = set()
ACCEPT = {
    # +3 rapier: DEX 6 + PB 5 + 3 magic
    "Jarlaxle Baenre": {"to-hit +3 Rapier +14"},
    # silver hair attacks with Intelligence (+5 + PB 6); robe of the archmagi adds 2 to her spell DC / attack
    "Laeral Silverhand": {"to-hit Silver Hair +11", "dc Spellfire (Recharges after a Long Rest) 21",
                          "spell dc 21", "spell attack +13"},
    # robe of the archmagi + staff of power bonuses are folded into saves, spell DC and attack; the Metal Fist
    # bonus (+6) fits neither STR nor DEX at PB 5
    "Manshoon": {"save str +2", "save dex +4", "save con +3", "save int +13", "save wis +9", "save cha +5",
                 "to-hit Metal Fist +6", "spell dc 21", "spell attack +15"},
    # +1 longsword / +1 dagger: STR or DEX 4 + PB 4 + 1
    "Mirt": {"to-hit +1 Longsword +9", "to-hit +1 Dagger +9"},
    # the Blackstaff's +2 is folded into saves and spell attack (spell DC 18 = 8 + 5 + 5 has no bonus)
    "Vajra Safahr": {"save str +2", "save dex +4", "save con +3", "save int +12", "save wis +7", "save cha +5",
                     "spell attack +12"},
    # The Wild Sheep Chase is a community adventure whose blocks do not follow the formulas: kept as printed
    "Guz": {"ability cha +1", "skill Intimidation +2"},
    "Bed Dragon Wyrmling": {"hit die d8 vs size large", "skill Perception +2", "skill Stealth +5"},
    "Ahmed Noke": {"save wis +4", "skill Arcana +6", "to-hit Dagger +5", "spell dc 14", "spell attack +6"},
}

RAW_WDH = r"""
=== Ahmaergo | wdh | 194
Medium humanoid (dwarf), lawful evil
Armor Class 18 (plate)
Hit Points 143 (22d8 + 44)
Speed 25 ft.
STR 20 (+5) DEX 15 (+2) CON 14 (+2) INT 15 (+2) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +9, Con +6
Skills Athletics +9, Intimidation +5, Perception +6
Damage Resistances poison
Senses darkvision 60 ft., passive Perception 16
Languages Common, Dwarvish, Undercommon
Challenge 9 (5,000 XP)
Dwarven Resilience. Ahmaergo has advantage on saving throws against being poisoned.
Indomitable (2/Day). Ahmaergo can reroll a saving throw that he fails. He must use the new roll.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, Ahmaergo can regain 20 hit points.
ACTIONS
Multiattack. Ahmaergo makes three attacks with his greataxe.
Greataxe. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 11 (1d12 + 5) slashing damage, plus 7 (2d6) slashing damage if Ahmaergo has more than half his hit points remaining.
Heavy Crossbow. Ranged Weapon Attack: +6 to hit, range 100/400 ft., one target. Hit: 7 (1d10 + 2) piercing damage.
=== Ammalia Cassalanter | wdh | 194
Medium humanoid (human), lawful evil
Armor Class 12 (15 with mage armor)
Hit Points 45 (10d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 17 (+3) WIS 12 (+1) CHA 15 (+2)
Saving Throws Int +6, Wis +4
Skills Arcana +6, History +6, Insight +4, Persuasion +5
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 11
Languages Common, Draconic, Elvish, Infernal
Challenge 5 (1,800 XP)
Spellcasting. Ammalia is a 9th-level spellcaster. Her spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). She has the following wizard spells prepared:
  Cantrips (at will): friends, mage hand, mending, message
  1st level (4 slots): charm person, mage armor, magic missile
  2nd level (3 slots): hold person, invisibility, suggestion
  3rd level (3 slots): fireball, haste, tongues
  4th level (3 slots): confusion, stoneskin
  5th level (1 slot): hold monster
ACTIONS
Quarterstaff. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== Apprentice Wizard | wdh | 195
Medium humanoid (any race), any alignment
Armor Class 10
Hit Points 9 (2d8)
Speed 30 ft.
STR 10 (+0) DEX 10 (+0) CON 10 (+0) INT 14 (+2) WIS 10 (+0) CHA 11 (+0)
Skills Arcana +4, History +4
Senses passive Perception 10
Languages any one language (usually Common)
Challenge 1/4 (50 XP)
Spellcasting. The apprentice is a 1st-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 12, +4 to hit with spell attacks). It has the following wizard spells prepared:
  Cantrips (at will): fire bolt, mending, prestidigitation
  1st level (2 slots): burning hands, disguise self, shield
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +2 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 2 (1d4) piercing damage.
=== Bard | wdh | 196
Medium humanoid (any race), any alignment
Armor Class 15 (chain shirt)
Hit Points 44 (8d8 + 8)
Speed 30 ft.
STR 11 (+0) DEX 14 (+2) CON 12 (+1) INT 10 (+0) WIS 13 (+1) CHA 14 (+2)
Saving Throws Dex +4, Wis +3
Skills Acrobatics +4, Perception +5, Performance +6
Senses passive Perception 15
Languages any two languages
Challenge 2 (450 XP)
Spellcasting. The bard is a 4th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It has the following bard spells prepared:
  Cantrips (at will): friends, mage hand, vicious mockery
  1st level (4 slots): charm person, healing word, heroism, sleep, thunderwave
  2nd level (3 slots): invisibility, shatter
Song of Rest. The bard can perform a song while taking a short rest. Any ally who hears the song regains an extra 1d6 hit points if it spends any Hit Dice to regain hit points at the end of that rest. The bard can confer this benefit on itself as well.
Taunt (2/Day). The bard can use a bonus action on its turn to target one creature within 30 feet of it. If the target can hear the bard, the target must succeed on a DC 12 Charisma saving throw or have disadvantage on ability checks, attack rolls, and saving throws until the start of the bard's next turn.
ACTIONS
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Barnibus Blastwind | wdh | 196
Medium humanoid (human), lawful good
Armor Class 10 (13 with mage armor)
Hit Points 24 (7d8 - 7)
Speed 30 ft.
STR 9 (-1) DEX 10 (+0) CON 9 (-1) INT 17 (+3) WIS 15 (+2) CHA 11 (+0)
Saving Throws Int +5, Wis +4
Skills Arcana +5, Insight +6, Investigation +7, Perception +4
Senses passive Perception 14
Languages Common, Draconic, Dwarvish, Halfling
Challenge 2 (450 XP)
Special Equipment. Barnibus carries a wand of magic detection.
Spellcasting. Barnibus is a 7th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 13, +5 to hit with spell attacks). He has the following wizard spells prepared:
  Cantrips (at will): blade ward, light, mage hand, message
  1st level (4 slots): comprehend languages, identify, mage armor, shield
  2nd level (3 slots): detect thoughts, suggestion
  3rd level (3 slots): clairvoyance, sending
  4th level (1 slot): locate creature, Otiluke's resilient sphere
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +2 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 2 (1d4) piercing damage.
=== Black Viper | wdh | 197
Medium humanoid (human), chaotic neutral
Armor Class 16 (studded leather)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 11 (+0) DEX 18 (+4) CON 14 (+2) INT 11 (+0) WIS 11 (+0) CHA 12 (+1)
Saving Throws Dex +7, Int +3
Skills Acrobatics +7, Athletics +3, Perception +3, Sleight of Hand +7, Stealth +7
Senses passive Perception 13
Languages Common, thieves' cant
Challenge 5 (1,800 XP)
Cunning Action. On each of her turns, the Black Viper can use a bonus action to take the Dash, Disengage, or Hide action.
Evasion. If the Black Viper is subjected to an effect that allows her to make a Dexterity saving throw to take only half damage, she instead takes no damage if she succeeds on the saving throw, and only half damage if she fails. She can't use this trait if she's incapacitated.
Sneak Attack (1/Turn). The Black Viper deals an extra 14 (4d6) damage when she hits a target with a weapon attack and has advantage on the attack roll, or when the target is within 5 feet of an ally of the Black Viper that isn't incapacitated and the Black Viper doesn't have disadvantage on the attack roll.
ACTIONS
Multiattack. The Black Viper makes three attacks with her rapier.
Rapier. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Hand Crossbow. Ranged Weapon Attack: +7 to hit, range 30/120 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
REACTIONS
Uncanny Dodge. The Black Viper halves the damage that she takes from an attack that hits her. She must be able to see the attacker.
=== Griffon Cavalry Rider | wdh | 198
Medium humanoid (any race), any alignment
Armor Class 17 (half plate)
Hit Points 58 (9d8 + 18)
Speed 30 ft.
STR 14 (+2) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 12 (+1) CHA 10 (+0)
Skills Animal Handling +3, Athletics +4, Perception +3
Senses passive Perception 13
Languages any one language (usually Common)
Challenge 2 (450 XP)
ACTIONS
Lance. Melee Weapon Attack: +4 to hit (with disadvantage against a target within 5 ft.), reach 10 ft., one target. Hit: 8 (1d12 + 2) piercing damage, or 11 (1d12 + 5) piercing damage while mounted.
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Light Crossbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
REACTIONS
Feather Fall. The rider wears a magic ring with which it can cast the feather fall spell on itself once as a reaction to falling. After the spell is cast, the ring becomes nonmagical.
=== Davil Starsong | wdh | 200
Medium humanoid (elf), neutral
Armor Class 15 (chain shirt)
Hit Points 82 (15d8 + 15)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 12 (+1) INT 16 (+3) WIS 12 (+1) CHA 17 (+3)
Saving Throws Dex +5, Cha +6
Skills Arcana +6, History +6, Insight +4, Perception +4, Performance +6
Senses darkvision 60 ft., passive Perception 14
Languages Common, Draconic, Dwarvish, Elvish
Challenge 6 (2,300 XP)
Fey Ancestry. Davil has advantage on saving throws against being charmed, and magic can't put him to sleep.
Spellcasting. Davil is a 12th-level spellcaster. His spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). He has the following bard spells prepared:
  Cantrips (at will): mage hand, mending, minor illusion, vicious mockery
  1st level (4 slots): cure wounds, disguise self, sleep
  2nd level (3 slots): crown of madness, invisibility, suggestion
  3rd level (3 slots): nondetection, sending, tongues
  4th level (3 slots): compulsion, freedom of movement, polymorph
  5th level (2 slots): dominate person, greater restoration
  6th level (1 slot): Otto's irresistible dance
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Istrid Horn | wdh | 200
Medium humanoid (dwarf), neutral evil
Armor Class 18 (plate)
Hit Points 117 (18d8 + 36)
Speed 25 ft.
STR 12 (+1) DEX 10 (+0) CON 14 (+2) INT 11 (+0) WIS 17 (+3) CHA 13 (+1)
Saving Throws Con +5, Wis +6
Skills Intimidation +4, Religion +3
Damage Resistances poison
Senses darkvision 60 ft., passive Perception 13
Languages Common, Dwarvish
Challenge 8 (3,900 XP)
Dwarven Resilience. Istrid has advantage on saving throws against being poisoned.
Spellcasting. Istrid is a 9th-level spellcaster. Her spellcasting ability is Wisdom (spell save DC 14, +6 to hit with spell attacks). She has the following cleric spells prepared:
  Cantrips (at will): light, mending, sacred flame, spare the dying
  1st level (4 slots): divine favor, guiding bolt, healing word, shield of faith
  2nd level (3 slots): lesser restoration, magic weapon, hold person, silence, spiritual weapon
  3rd level (3 slots): beacon of hope, crusader's mantle, dispel magic, revivify, spirit guardians, water walk
  4th level (3 slots): banishment, freedom of movement, guardian of faith, stoneskin
  5th level (1 slot): flame strike, mass cure wounds, hold monster
ACTIONS
Multiattack. Istrid makes two melee attacks.
Maul. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 8 (2d6 + 1) bludgeoning damage.
Treasure Sense (3/Day). Istrid magically pinpoints precious metals and stones, such as coins and gems, within 60 feet of her.
=== Skeemo Weirdbottle | wdh | 201
Small humanoid (gnome), neutral evil
Armor Class 12 (15 with mage armor)
Hit Points 72 (16d6 + 16)
Speed 25 ft.
STR 9 (-1) DEX 14 (+2) CON 12 (+1) INT 17 (+3) WIS 12 (+1) CHA 15 (+2)
Saving Throws Int +6, Wis +4
Skills Arcana +6, History +6, Perception +4, Performance +5
Senses darkvision 60 ft., passive Perception 14
Languages Abyssal, Common, Gnomish, Undercommon
Challenge 6 (2,300 XP)
Gnome Cunning. Skeemo has advantage on Intelligence, Wisdom, and Charisma saving throws against magic.
Spellcasting. Skeemo is a 9th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). He has the following wizard spells prepared:
  Cantrips (at will): fire bolt, light, mage hand, prestidigitation
  1st level (4 slots): detect magic, mage armor, magic missile, shield
  2nd level (3 slots): misty step, suggestion
  3rd level (3 slots): counterspell, fireball, fly
  4th level (3 slots): greater invisibility, ice storm
  5th level (1 slot): cone of cold
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Tashlyn Yafeera | wdh | 201
Medium humanoid (human), neutral
Armor Class 18 (plate)
Hit Points 149 (23d8 + 46)
Speed 30 ft.
STR 18 (+4) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +8, Con +6
Skills Athletics +8, Intimidation +5, Perception +6
Senses passive Perception 16
Languages Common
Challenge 9 (5,000 XP)
Indomitable (2/Day). Tashlyn can reroll a saving throw that she fails. She must use the new roll.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, Tashlyn can regain 20 hit points.
ACTIONS
Multiattack. Tashlyn makes three attacks with her greatsword or her shortbow.
Greatsword. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage, plus 7 (2d6) slashing damage if Tashlyn has more than half her hit points remaining.
Shortbow. Ranged Weapon Attack: +6 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage, plus 7 (2d6) piercing damage if Tashlyn has more than half her hit points remaining.
=== Ziraj the Hunter | wdh | 202
Medium humanoid (half-orc), neutral evil
Armor Class 17 (+2 leather armor)
Hit Points 153 (18d8 + 72)
Speed 30 ft.
STR 18 (+4) DEX 18 (+4) CON 18 (+4) INT 11 (+0) WIS 14 (+2) CHA 15 (+2)
Saving Throws Wis +5, Cha +5
Skills Athletics +7, Intimidation +5, Stealth +7, Survival +5
Senses darkvision 60 ft., passive Perception 12
Languages Common, Orc
Challenge 8 (3,900 XP)
Spellcasting. Ziraj is a 10th-level spellcaster. His spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). He has the following paladin spells prepared:
  1st level (4 slots): command, protection from evil and good, thunderous smite
  2nd level (3 slots): branding smite, find steed
  3rd level (2 slots): blinding smite, dispel magic
ACTIONS
Multiattack. Ziraj makes three attacks with his glaive or with his oversized longbow.
Glaive. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 9 (1d10 + 4) slashing damage.
Oversized Longbow. Ranged Weapon Attack: +7 to hit, range 150/600 ft., one target. Hit: 11 (2d6 + 4) piercing damage.
Dreadful Aspect (Recharges after a Short or Long Rest). Ziraj exudes magical menace. Each enemy within 30 feet of him must succeed on a DC 13 Wisdom saving throw or be frightened of Ziraj for 1 minute. If a frightened enemy ends its turn more than 30 feet away from Ziraj, the enemy can repeat the saving throw, ending the effect on itself on a success.
=== Drow Gunslinger | wdh | 202
Medium humanoid (elf), any alignment
Armor Class 18 (studded leather, shield)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 13 (+1) DEX 18 (+4) CON 14 (+2) INT 11 (+0) WIS 13 (+1) CHA 14 (+2)
Saving Throws Dex +6, Con +4, Wis +3
Skills Perception +3, Stealth +8
Senses darkvision 120 ft., passive Perception 13
Languages Elvish, Undercommon
Challenge 4 (1,100 XP)
Fey Ancestry. The drow has advantage on saving throws against being charmed, and magic can't put the drow to sleep.
Gunslinger. Being within 5 feet of a hostile creature or attacking at long range doesn't impose disadvantage on the drow's ranged attack rolls with a pistol. In addition, the drow ignores half cover and three-quarters cover when making ranged attacks with a pistol.
Innate Spellcasting. The drow's spellcasting ability is Charisma (spell save DC 12). It can innately cast the following spells, requiring no material components:
  At will: dancing lights
  1/day each: darkness, faerie fire, levitate (self only)
Sunlight Sensitivity. While in sunlight, the drow has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The drow makes two shortsword attacks.
Shortsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Poisonous Pistol. Ranged Weapon Attack: +6 to hit, range 30/90 ft., one target. Hit: 9 (1d10 + 4) piercing damage plus 11 (2d10) poison damage.
=== Durnan | wdh | 204
Medium humanoid (human), neutral
Armor Class 16 (elven chain)
Hit Points 144 (17d8 + 68)
Speed 30 ft.
STR 18 (+4) DEX 15 (+2) CON 18 (+4) INT 13 (+1) WIS 12 (+1) CHA 10 (+0)
Saving Throws Str +8, Con +8
Skills Athletics +8, Perception +5
Senses passive Perception 15
Languages Common, Dwarvish
Challenge 9 (5,000 XP)
Special Equipment. Durnan wields a sword of sharpness (greatsword) called Grimvault. He wears boots of striding and springing, elven chain, and a ring of spell turning.
Indomitable (Recharges after a Long Rest). Durnan can reroll a saving throw that he fails. He must use the new roll.
Spell Turning. While wearing his ring of spell turning, Durnan has advantage on saving throws against any spell that targets only him (not in an area of effect). If Durnan rolls a 20 for the save and the spell is 7th level or lower, the spell has no effect on him and instead targets the caster, using the slot level, spell save DC, attack bonus, and spellcasting ability of the caster.
ACTIONS
Multiattack. Durnan makes four melee weapon attacks.
Grimvault. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage. If the target is an object, the hit instead deals 16 slashing damage. If the target is a creature and Durnan rolls a 20 on the d20 for the attack roll, the target takes an extra 14 slashing damage, and Durnan rolls another d20. On a roll of 20, he lops off one of the target's limbs, or some other part of its body if it is limbless.
Double Crossbow. Ranged Weapon Attack: +6 to hit, range 60/240 ft., one target. Hit: 13 (2d10 + 2) piercing damage.
=== Gazer | wdh | 204
Tiny aberration, neutral evil
Armor Class 13
Hit Points 13 (3d4 + 6)
Speed 0 ft., fly 30 ft. (hover)
STR 3 (-4) DEX 17 (+3) CON 14 (+2) INT 3 (-4) WIS 10 (+0) CHA 7 (-2)
Saving Throws Wis +2
Skills Perception +4, Stealth +5
Condition Immunities prone
Senses darkvision 60 ft., passive Perception 14
Languages —
Challenge 1/2 (100 XP)
Aggressive. As a bonus action, the gazer can move up to its speed toward a hostile creature that it can see.
Mimicry. The gazer can mimic simple sounds of speech it has heard, in any language. A creature that hears the sounds can tell they are imitations with a successful DC 10 Wisdom (Insight) check.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 piercing damage.
Eye Rays. The gazer shoots two of the following magical eye rays at random (reroll duplicates), choosing one or two targets it can see within 60 feet of it:
  1. Dazing Ray. The targeted creature must succeed on a DC 12 Wisdom saving throw or be charmed until the start of the gazer's next turn. While the target is charmed in this way, its speed is halved, and it has disadvantage on attack rolls.
  2. Fear Ray. The targeted creature must succeed on a DC 12 Wisdom saving throw or be frightened until the start of the gazer's next turn.
  3. Frost Ray. The targeted creature must succeed on a DC 12 Dexterity saving throw or take 10 (3d6) cold damage.
  4. Telekinetic Ray. If the target is a creature that is Medium or smaller, it must succeed on a DC 12 Strength saving throw or be moved up to 30 feet directly away from the gazer. If the target is an object weighing 10 pounds or less that isn't being worn or carried, the gazer moves it up to 30 feet in any direction. The gazer can also exert fine control on objects with this ray, such as manipulating a simple tool or opening a container.
=== Hlam | wdh | 205
Medium humanoid (human), lawful good
Armor Class 22 (Unarmored Defense)
Hit Points 137 (25d8 + 25)
Speed 60 ft.
STR 11 (+0) DEX 24 (+7) CON 13 (+1) INT 14 (+2) WIS 21 (+5) CHA 14 (+2)
Saving Throws Str +5, Dex +12
Skills Athletics +5, Religion +7
Damage Immunities poison
Condition Immunities charmed, frightened, poisoned
Senses passive Perception 15
Languages all spoken languages
Challenge 16 (15,000 XP)
Spellcasting. Hlam is a 5th-level spellcaster. His spellcasting ability is Wisdom (spell save DC 18, +10 to hit with spell attacks). He has the following cleric spells prepared:
  Cantrips (at will): guidance, light, sacred flame, spare the dying
  1st level (4 slots): detect evil and good, healing word, sanctuary, shield of faith
  2nd level (3 slots): calm emotions, prayer of healing, silence
  3rd level (2 slots): protection from energy, remove curse, sending
Evasion. If Hlam is subjected to an effect that allows him to make a Dexterity saving throw to take only half damage, he instead takes no damage if he succeeds on the saving throw, and only half damage if he fails. He can't use this trait if he's incapacitated.
Magic Unarmed Strikes. Hlam's unarmed strikes are magical.
Unarmored Defense. While Hlam is wearing no armor and wielding no shield, his AC includes his Wisdom modifier.
ACTIONS
Multiattack. Hlam attacks three times using his unarmed strike, darts, or both.
Unarmed Strike. Melee Weapon Attack: +12 to hit, reach 5 ft., one target. Hit: 12 (1d10 + 7) bludgeoning damage. If the target is a creature, Hlam can choose one of the following additional effects:
  • The target must succeed on a DC 18 Strength saving throw or drop one item it is holding (Hlam's choice).
  • The target must succeed on a DC 18 Dexterity saving throw or be knocked prone.
  • The target must succeed on a DC 18 Constitution saving throw or be stunned until the end of Hlam's next turn.
Dart. Ranged Weapon Attack: +12 to hit, range 20/60 ft., one target. Hit: 9 (1d4 + 7) piercing damage.
Quivering Palm (Recharge 6). Melee Weapon Attack: +12 to hit, reach 5 ft., one creature. Hit: The target must make a DC 18 Constitution saving throw. On a failed save, the target is reduced to 0 hit points. On a successful save, the target takes 55 (10d10) necrotic damage.
Wholeness of Body (Recharges after a Long Rest). Hlam regains 60 hit points.
REACTIONS
Deflect Missile. In response to being hit by a ranged weapon attack, Hlam deflects the missile. The damage he takes from the attack is reduced by 1d10 + 27. If the damage is reduced to 0, Hlam catches the missile if it's small enough to hold in one hand and he has a hand free.
Slow Fall. Hlam reduces the bludgeoning damage he takes from a fall by 100.
LEGENDARY ACTIONS
Hlam can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Hlam regains spent legendary actions at the start of his turn.
Quick Step. Hlam moves up to his speed without provoking opportunity attacks.
Unarmed Strike (Costs 2 Actions). Hlam makes one unarmed strike.
Invisibility (Costs 3 Actions). Hlam becomes invisible until the end of his next turn. The effect ends if Hlam attacks or casts a spell.
=== Hrabbaz | wdh | 206
Medium humanoid (half-orc), neutral evil
Armor Class 12
Hit Points 112 (15d8 + 45)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 17 (+3) INT 10 (+0) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +8, Con +6
Skills Athletics +8, Intimidation +4, Perception +5
Senses darkvision 60 ft., passive Perception 15
Languages Common, Orc
Challenge 5 (1,800 XP)
Indomitable (2/Day). Hrabbaz can reroll a saving throw that he fails. He must use the new roll.
Relentless Endurance (Recharges after a Long Rest). When Hrabbaz is reduced to 0 hit points but not killed outright, he drops to 1 hit point instead.
ACTIONS
Multiattack. Hrabbaz makes three attacks with his morningstar.
Morningstar. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 9 (1d8 + 5) piercing damage, plus 3 (1d6) piercing damage if Hrabbaz has more than half his hit points remaining.
=== Jalester Silvermane | wdh | 206
Medium humanoid (human), lawful good
Armor Class 18 (chain mail, badge of the Watch)
Hit Points 71 (13d8 + 13)
Speed 30 ft.
STR 14 (+2) DEX 14 (+2) CON 13 (+1) INT 12 (+1) WIS 14 (+2) CHA 13 (+1)
Saving Throws Str +4, Con +3
Skills Athletics +4, Survival +4
Senses passive Perception 12
Languages Common, Elvish
Challenge 4 (1,100 XP)
Special Equipment. Jalester carries a badge of the Watch.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, Jalester can regain 16 (1d10 + 11) hit points.
ACTIONS
Multiattack. Jalester makes two weapon attacks.
Longsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage when used with two hands.
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
REACTIONS
Riposte. When a creature that Jalester can see misses him with a melee attack, he can use his reaction to make a melee weapon attack against that creature. On a hit, the target takes an extra 4 damage from the weapon.
=== Jarlaxle Baenre | wdh | 207
Medium humanoid (elf), chaotic neutral
Armor Class 24 (+3 leather armor, Suave Defense)
Hit Points 123 (19d8 + 38)
Speed 30 ft.
STR 12 (+1) DEX 22 (+6) CON 14 (+2) INT 20 (+5) WIS 16 (+3) CHA 19 (+4)
Saving Throws Dex +11, Wis +8
Skills Acrobatics +11, Athletics +6, Deception +14, Perception +8, Sleight of Hand +11, Stealth +16
Senses darkvision 120 ft., passive Perception 18
Languages Abyssal, Common, Draconic, Dwarvish, Elvish, Undercommon
Challenge 15 (13,000 XP)
Special Equipment. Jarlaxle wears +3 leather armor, a hat of disguise, a bracer of flying daggers (see appendix A), a cloak of invisibility, a knave's eye patch (see appendix A), and a ring of truth telling (see appendix A). He wields a +3 rapier and carries a portable hole and a wand of web. His hat is adorned with a feather of diatryma summoning (see appendix A).
Evasion. If he is subjected to an effect that allows him to make a Dexterity saving throw to take only half damage, Jarlaxle instead takes no damage if he succeeds on the saving throw, and only half damage if he fails. He can't use this trait if he's incapacitated.
Fey Ancestry. Jarlaxle has advantage on saving throws against being charmed, and magic can't put him to sleep.
Innate Spellcasting. Jarlaxle's innate spellcasting ability is Charisma (spell save DC 17, +9 to hit with spell attacks). He can innately cast the following spells, requiring no material components:
  At will: dancing lights
  1/day each: darkness, faerie fire, levitate (self only)
Legendary Resistance (1/Day). If Jarlaxle fails a saving throw, he can choose to succeed instead.
Master Attuner. Jarlaxle can attune to up to five magic items, and he can attune to magic items that normally require attunement by a sorcerer, warlock, or wizard.
Sneak Attack (1/Turn). Jarlaxle deals an extra 24 (7d6) damage when he hits a target with a weapon attack and has advantage on the attack roll, or when the target is within 5 feet of an ally of Jarlaxle's that isn't incapacitated and Jarlaxle doesn't have disadvantage on the attack roll.
Suave Defense. While Jarlaxle is wearing light or no armor and wielding no shield, his AC includes his Charisma modifier.
Sunlight Sensitivity. When not wearing his knave's eye patch, Jarlaxle has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. Jarlaxle makes three attacks with his +3 rapier or two attacks with daggers created by his bracer of flying daggers.
+3 Rapier. Melee Weapon Attack: +14 to hit, reach 5 ft., one target. Hit: 13 (1d8 + 9) piercing damage.
Flying Dagger. Ranged Weapon Attack: +11 to hit, range 20/60 ft., one target. Hit: 8 (1d4 + 6) piercing damage.
LEGENDARY ACTIONS
Jarlaxle can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Jarlaxle regains spent legendary actions at the start of his turn.
Quick Step. Jarlaxle moves up to his speed without provoking opportunity attacks.
Attack (Costs 2 Actions). Jarlaxle makes one attack with his +3 rapier or two attacks with daggers created by his bracer of flying daggers.
=== Laeral Silverhand | wdh | 208
Medium humanoid (human), chaotic good
Armor Class 18 (robe of the archmagi)
Hit Points 228 (24d8 + 120)
Speed 30 ft.
STR 13 (+1) DEX 17 (+3) CON 20 (+5) INT 20 (+5) WIS 20 (+5) CHA 19 (+4)
Saving Throws Int +11, Wis +11
Skills Arcana +17, History +17, Insight +11, Perception +11, Persuasion +10
Damage Resistances fire
Damage Immunities poison
Condition Immunities poisoned
Senses truesight 60 ft., passive Perception 21
Languages Common, Draconic, Dwarvish, Elvish, Giant, Infernal
Challenge 17 (18,000 XP)
Special Equipment. Laeral wears a white robe of the archmagi (accounted for in her statistics). She wields a flame tongue longsword.
Magic Resistance. While wearing her robe of the archmagi, Laeral has advantage on saving throws against spells and other magical effects.
Spellcasting. Laeral is a 19th-level spellcaster. Her spellcasting ability is Intelligence (spell save DC 21, +13 to hit with spell attacks). Laeral has the following wizard spells prepared:
  Cantrips (at will): light, mage hand, minor illusion, prestidigitation, ray of frost
  1st level (at will): detect magic, disguise self, magic missile, shield
  2nd level (at will): detect thoughts, invisibility, misty step
  3rd level (3 slots): counterspell, fly, sending, tongues
  4th level (3 slots): banishment, greater invisibility, Otiluke's resilient sphere
  5th level (3 slots): cone of cold, geas, Rary's telepathic bond
  6th level (2 slots): globe of invulnerability, mass suggestion
  7th level (1 slot): prismatic spray, teleport
  8th level (1 slot): feeblemind, power word stun
  9th level (1 slot): time stop
ACTIONS
Multiattack. Laeral makes three attacks with her silver hair and flame tongue, in any combination. She can cast one of her cantrips or 1st-level spells before or after making these attacks.
Silver Hair. Melee Weapon Attack: +11 to hit, reach 5 ft., one target. Hit: 7 (2d6) force damage, and the target must succeed on a DC 19 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Flame Tongue. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage plus 7 (2d6) fire damage, or 6 (1d10 + 1) slashing damage plus 7 (2d6) fire damage when used with two hands.
Spellfire (Recharges after a Long Rest). Magical, heatless, silver fire harmlessly erupts from Laeral and surrounds her until she is incapacitated or until she uses an action to quench it. She gains one of the following benefits of her choice, which lasts until the silver fire ends:
  • She can breathe underwater.
  • She can survive without food and water.
  • She is immune to magic that would ascertain her thoughts, truthfulness, alignment, or creature type.
  • She gains resistance to cold damage, and she is unharmed by temperatures as low as -50 degrees Fahrenheit.
  While the silver fire is present, she has the following additional action options:
  • Cast the cure wounds spell. The target regains 1d8 + 5 hit points. After Laeral takes this action, roll a d6. On a roll of 1, the silver fire disappears.
  • Cast the revivify spell without material components. After Laeral takes this action, roll a d6. On a roll of 1-2, the silver fire disappears.
  • Release a 60-foot line of silver fire that is 5 feet wide or a 30-foot cone of silver fire. Objects in the area that aren't being worn or carried take 26 (4d12) fire damage. Each creature in the area must succeed on a DC 21 Dexterity saving throw, taking 26 (4d12) fire damage on a failed save, or half as much damage on a successful one. After Laeral takes this action, roll a d6. On a roll of 1-3, the silver fire disappears.
=== Manshoon | wdh | 210
Medium humanoid (human), lawful evil
Armor Class 19 (robe of the archmagi, staff of power)
Hit Points 126 (23d8 + 23)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 12 (+1) INT 23 (+6) WIS 15 (+2) CHA 16 (+3)
Saving Throws Str +2, Dex +4, Con +3, Int +13, Wis +9, Cha +5
Skills Arcana +11, History +11
Senses darkvision 60 ft., passive Perception 12
Languages Common, Draconic, Goblin, Infernal, Orc, Undercommon
Challenge 13 (10,000 XP)
Special Equipment. Manshoon wears a black robe of the archmagi and wields a staff of power (both accounted for in his statistics). Roll 2d10 to determine how many charges the staff has remaining.
Magic Resistance. While wearing his robe of the archmagi, Manshoon has advantage on saving throws against spells and other magical effects.
Spellcasting. Manshoon is an 18th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 21, +15 to hit with spell attacks). He has the following wizard spells prepared:
  Cantrips (at will): fire bolt, light, mage hand, prestidigitation, shocking grasp
  1st level (4 slots): detect magic, mage armor, magic missile, shield
  2nd level (3 slots): detect thoughts, mirror image, misty step
  3rd level (3 slots): counterspell, lightning bolt, sending
  4th level (3 slots): fire shield, greater invisibility, polymorph
  5th level (3 slots): Bigby's hand, scrying, wall of force
  6th level (1 slot): flesh to stone, globe of invulnerability
  7th level (1 slot): finger of death, simulacrum
  8th level (1 slot): feeblemind, mind blank
  9th level (1 slot): imprisonment, power word kill
ACTIONS
Metal Fist. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
Staff of Power. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage when used with two hands. Manshoon can expend 1 of the staff's charges to deal an extra 3 (1d6) force damage on a hit.
=== Martial Arts Adept | wdh | 210
Medium humanoid (any race), any alignment
Armor Class 16
Hit Points 60 (11d8 + 11)
Speed 40 ft.
STR 11 (+0) DEX 17 (+3) CON 13 (+1) INT 11 (+0) WIS 16 (+3) CHA 10 (+0)
Skills Acrobatics +5, Insight +5, Stealth +5
Senses passive Perception 13
Languages any one language (usually Common)
Challenge 3 (700 XP)
Unarmored Defense. While the adept is wearing no armor and wielding no shield, its AC includes its Wisdom modifier.
ACTIONS
Multiattack. The adept makes three unarmed strikes or three dart attacks.
Unarmed Strike. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) bludgeoning damage. If the target is a creature, the adept can choose one of the following additional effects:
  • The target must succeed on a DC 13 Strength saving throw or drop one item it is holding (adept's choice).
  • The target must succeed on a DC 13 Dexterity saving throw or be knocked prone.
  • The target must succeed on a DC 13 Constitution saving throw or be stunned until the end of the adept's next turn.
Dart. Ranged Weapon Attack: +5 to hit, range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
REACTIONS
Deflect Missile. In response to being hit by a ranged weapon attack, the adept deflects the missile. The damage it takes from the attack is reduced by 1d10 + 3. If the damage is reduced to 0, the adept catches the missile if it's small enough to hold in one hand and the adept has a hand free.
=== Meloon Wardragon | wdh | 211
Medium humanoid (human), neutral evil
Armor Class 18 (plate)
Hit Points 143 (22d8 + 44)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 14 (+2) CHA 15 (+2)
Saving Throws Str +9, Con +6
Skills Athletics +9, Survival +6
Senses darkvision 60 ft., passive Perception 12
Languages Common, Deep Speech, telepathy 60 ft.
Challenge 9 (5,000 XP)
Special Equipment. Meloon wields Azuredge (see appendix A) but can't attune to it, and thus gains none of its benefits.
Indomitable (2/Day). Meloon can reroll a saving throw that he fails. He must use the new roll.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, Meloon can regain 20 hit points.
ACTIONS
Multiattack. Meloon makes four attacks with Azuredge.
Azuredge. Melee Attack: +9 to hit, reach 5 ft., one target. Hit: 11 (1d12 + 5) slashing damage.
=== Mirt | wdh | 212
Medium humanoid (human), chaotic good
Armor Class 16 (bracers of defense)
Hit Points 153 (18d8 + 72)
Speed 30 ft.
STR 18 (+4) DEX 18 (+4) CON 18 (+4) INT 15 (+2) WIS 12 (+1) CHA 15 (+2)
Saving Throws Dex +8, Wis +5
Skills Acrobatics +8, Athletics +8, Perception +5, Persuasion +6, Stealth +8
Senses passive Perception 15
Languages Common, Dwarvish
Challenge 9 (5,000 XP)
Special Equipment. Mirt wears bracers of defense and a ring of regeneration. He wields a +1 longsword and a +1 dagger.
Brute. A melee weapon deals one extra die of its damage when Mirt hits with it (included in the attacks below).
Evasion. If he is subjected to an effect that allows him to make a Dexterity saving throw to take only half damage, Mirt instead takes no damage if he succeeds on the saving throw, and only half damage if he fails. He can't use this trait if he's incapacitated.
Sneak Attack (1/Turn). Mirt deals an extra 14 (4d6) damage when he hits a target with a weapon attack and has advantage on the attack roll, or when the target is within 5 feet of an ally of Mirt's that isn't incapacitated and Mirt doesn't have disadvantage on the attack roll.
ACTIONS
Multiattack. Mirt makes three attacks: two with his +1 longsword and one with his +1 dagger.
+1 Longsword. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 14 (2d8 + 5) slashing damage, or 16 (2d10 + 5) slashing damage when used with two hands.
+1 Dagger. Melee or Ranged Weapon Attack: +9 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 10 (2d4 + 5) piercing damage when used as a melee weapon, or 7 (1d4 + 5) piercing damage when used as a ranged weapon.
REACTIONS
Parry. Mirt adds 2 to his AC against one melee attack that would hit him. To do so, Mirt must see the attacker and be wielding a melee weapon.
=== Nimblewright | wdh | 213
Medium construct, unaligned
Armor Class 18 (natural armor)
Hit Points 45 (6d8 + 18)
Speed 60 ft.
STR 12 (+1) DEX 18 (+4) CON 17 (+3) INT 8 (-1) WIS 10 (+0) CHA 6 (-2)
Saving Throws Dex +6
Skills Acrobatics +8, Perception +2
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities exhaustion, frightened, petrified, poisoned
Senses darkvision 60 ft., passive Perception 12
Languages understands one language known to its creator but can't speak
Challenge 4 (1,100 XP)
Magic Resistance. The nimblewright has advantage on saving throws against spells and other magical effects.
Magic Weapons. The nimblewright's weapon attacks are magical.
Repairable. As long as it has at least 1 hit point remaining, the nimblewright regains 1 hit point when a mending spell is cast on it.
Sure-Footed. The nimblewright has advantage on Strength and Dexterity saving throws made against effects that would knock it prone.
ACTIONS
Multiattack. The nimblewright makes three attacks: two with its rapier and one with its dagger.
Rapier. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Dagger. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 6 (1d4 + 4) piercing damage.
REACTIONS
Parry. The nimblewright adds 2 to its AC against one melee attack that would hit it. To do so, the nimblewright must see the attacker and be wielding a melee weapon.
=== Remallia Haventree | wdh | 215
Medium humanoid (elf), chaotic good
Armor Class 12 (15 with mage armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 13 (+1) INT 18 (+4) WIS 15 (+2) CHA 17 (+3)
Saving Throws Int +8, Wis +6
Skills Arcana +8, Deception +7, History +8, Persuasion +7
Senses darkvision 60 ft., passive Perception 12
Languages Common, Draconic, Dwarvish, Elvish, Halfling
Challenge 9 (5,000 XP)
Special Equipment. Remallia has a figurine of wondrous power (silver raven).
Fey Ancestry. Remallia has advantage on saving throws against being charmed, and magic can't put her to sleep.
Spellcasting. Remallia is a 13th-level spellcaster. Her spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). She has the following wizard spells prepared:
  Cantrips (at will): dancing lights, mage hand, mending, message, ray of frost
  1st level (4 slots): alarm,* mage armor,* magic missile, shield*
  2nd level (3 slots): arcane lock,* invisibility
  3rd level (3 slots): counterspell,* dispel magic,* fireball
  4th level (3 slots): banishment,* stoneskin*
  5th level (2 slots): cone of cold, wall of force
  6th level (1 slot): flesh to stone, globe of invulnerability*
  7th level (1 slot): symbol,* teleport
  *Abjuration spell of 1st level or higher
Arcane Ward. Remallia has a magical ward that has 30 hit points. Whenever she takes damage, the ward takes the damage instead. If the ward is reduced to 0 hit points, Remallia takes any remaining damage. When Remallia casts an abjuration spell of 1st level or higher, the ward regains a number of hit points equal to twice the level of the spell.
ACTIONS
Dagger. Melee Weapon Attack: +6 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Swashbuckler | wdh | 217
Medium humanoid (any race), any non-lawful alignment
Armor Class 17 (leather armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft.
STR 12 (+1) DEX 18 (+4) CON 12 (+1) INT 14 (+2) WIS 11 (+0) CHA 15 (+2)
Skills Acrobatics +8, Athletics +5, Persuasion +6
Senses passive Perception 10
Languages any one language (usually Common)
Challenge 3 (700 XP)
Lightfooted. The swashbuckler can take the Dash or Disengage action as a bonus action on each of its turns.
Suave Defense. While the swashbuckler is wearing light or no armor and wielding no shield, its AC includes its Charisma modifier.
ACTIONS
Multiattack. The swashbuckler makes three attacks: one with a dagger and two with its rapier.
Dagger. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 6 (1d4 + 4) piercing damage.
Rapier. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
=== Vajra Safahr | wdh | 218
Medium humanoid (human), lawful neutral
Armor Class 14 (Blackstaff; 17 with mage armor)
Hit Points 126 (23d8 + 23)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 12 (+1) INT 20 (+5) WIS 11 (+0) CHA 16 (+3)
Saving Throws Str +2, Dex +4, Con +3, Int +12, Wis +7, Cha +5
Skills Arcana +10, History +10
Senses passive Perception 10
Languages Common, Dwarvish, Elvish, Giant, Halfling, Undercommon
Challenge 13 (10,000 XP)
Special Equipment. Vajra wields the Blackstaff (see appendix A), accounted for in her statistics. Roll 2d10 to determine how many charges the staff has remaining.
Magic Resistance. Vajra has advantage on saving throws against spells and other magical effects.
Spellcasting. Vajra is an 18th-level spellcaster. Her spellcasting ability is Intelligence (spell save DC 18, +12 to hit with spell attacks). She has the following wizard spells prepared:
  Cantrips (at will): fire bolt, light, mage hand, message, prestidigitation
  1st level (4 slots): detect magic, identify, mage armor, thunderwave
  2nd level (3 slots): invisibility, misty step, web
  3rd level (3 slots): counterspell, fly, sending
  4th level (3 slots): banishment, fire shield, stoneskin
  5th level (3 slots): Bigby's hand, geas, telekinesis
  6th level (1 slot): chain lightning, globe of invulnerability
  7th level (1 slot): forcecage, prismatic spray
  8th level (1 slot): antimagic field, power word stun
  9th level (1 slot): imprisonment
ACTIONS
Blackstaff. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage when used with two hands. Vajra can expend 1 of the staff's charges to deal an extra 3 (1d6) force damage on a hit.
=== Victoro Cassalanter | wdh | 219
Medium humanoid (half-elf), lawful evil
Armor Class 15 (glamoured studded leather, ring of protection)
Hit Points 97 (15d8 + 30)
Speed 30 ft.
STR 13 (+1) DEX 13 (+1) CON 14 (+2) INT 16 (+3) WIS 17 (+3) CHA 18 (+4)
Saving Throws Con +6, Wis +7
Skills History +7, Insight +7, Persuasion +8, Religion +7
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 13
Languages Common, Draconic, Elvish, Infernal
Challenge 10 (5,900 XP)
Special Equipment. Victoro wears a ring of protection and glamoured studded leather disguised to look like fine clothing. He carries a rod of rulership shaped like a ruby-tipped cane.
Fey Ancestry. Victoro has advantage on saving throws against being charmed, and magic can't put him to sleep.
Spellcasting. Victoro is a 15th-level spellcaster. His spellcasting ability is Wisdom (spell save DC 15, +7 to hit with spell attacks). Victoro has the following cleric spells prepared:
  Cantrips (at will): guidance, light, mending, spare the dying, thaumaturgy
  1st level (4 slots): charm person, command, detect magic, disguise self, protection from evil and good, sanctuary
  2nd level (3 slots): augury, lesser restoration, mirror image, pass without trace, spiritual weapon
  3rd level (3 slots): blink, clairvoyance, dispel magic, magic circle, protection from energy
  4th level (3 slots): banishment, dimension door, divination, freedom of movement, polymorph
  5th level (2 slots): dominate person, flame strike, modify memory, insect plague
  6th level (1 slot): heal
  7th level (1 slot): divine word
  8th level (1 slot): earthquake
ACTIONS
Multiattack. Victoro makes two attacks with his rapier.
Rapier. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) piercing damage.
Cloak of Shadows (2/Day). Victoro becomes invisible until the end of his next turn. He becomes visible early immediately after he attacks or casts a spell.
Summon Devil (Recharges after 9 Days). Victoro summons a barbed devil. The devil appears in an unoccupied space within 30 feet of Victoro, acts as Victoro's ally, and can't summon other devils. It remains for 1 minute, until it or Victoro dies, or until Victoro dismisses it as an action.
=== Volothamp Geddarm | wdh | 219
Medium humanoid (human), chaotic good
Armor Class 11
Hit Points 31 (7d8)
Speed 30 ft.
STR 9 (-1) DEX 12 (+1) CON 10 (+0) INT 15 (+2) WIS 11 (+0) CHA 16 (+3)
Saving Throws Con +2, Wis +2
Skills Animal Handling +4, Arcana +4, Deception +5, History +4, Insight +2, Investigation +4, Perception +2, Performance +7, Persuasion +7, Sleight of Hand +3, Survival +2
Senses passive Perception 12
Languages Common, Dwarvish, Elvish
Challenge 1/4 (50 XP)
Spellcasting. Volo is a 1st-level spellcaster. His spellcasting ability is Intelligence (spell save DC 12, +4 to hit with spell attacks). He has the following wizard spells prepared:
  Cantrips (at will): friends, mending, prestidigitation
  1st level (2 slots): comprehend languages, detect magic, disguise self
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 3 (1d4 + 1) piercing damage.
=== Walking Statue of Waterdeep | wdh | 220
Gargantuan construct, unaligned
Armor Class 17 (natural armor)
Hit Points 314 (17d20 + 136)
Speed 60 ft.
STR 30 (+10) DEX 8 (-1) CON 27 (+8) INT 1 (-5) WIS 10 (+0) CHA 1 (-5)
Saving Throws Con +14
Damage Immunities cold, fire, poison, psychic; bludgeoning, piercing, and slashing from nonmagical attacks not made with adamantine weapons
Condition Immunities charmed, exhaustion, frightened, paralyzed, petrified, poisoned, stunned
Senses truesight 120 ft., passive Perception 10
Languages —
Challenge 18 (20,000 XP)
Crumbling Colossus. When the statue drops to 0 hit points, it crumbles and is destroyed. Any creature on the ground within 30 feet of the crumbling statue must make a DC 22 Dexterity saving throw, taking 22 (4d10) bludgeoning damage on a failed save, or half as much damage on a successful one.
Immutable Form. The statue is immune to any spell or effect that would alter its form.
Magic Resistance. The statue has advantage on saving throws against spells and other magical effects.
Siege Monster. The statue deals double damage to objects and structures.
ACTIONS
Multiattack. The statue makes two melee attacks.
Slam. Melee Weapon Attack: +16 to hit, reach 5 ft., one target. Hit: 29 (3d12 + 10) bludgeoning damage.
Hurled Stone. Ranged Weapon Attack: +16 to hit, range 200/800 ft., one target. Hit: 43 (6d10 + 10) bludgeoning damage.
"""

RAW_WSC = r"""
=== Guz | wsc | 2
Medium humanoid (half-orc), chaotic neutral
Armor Class 14 (leather armour)
Hit Points 67 (9d8 + 27)
Speed 30 ft.
STR 16 (+3) DEX 12 (+1) CON 17 (+3) INT 8 (-1) WIS 11 (+0) CHA 8 (+1)
Skills Intimidation +2
Senses passive Perception 10
Languages Common, Orc
Challenge 2 (450 XP)
Reckless. Guz can choose to gain advantage on all melee weapon attacks during his turn, but in return all attack rolls against him also have advantage until the start of his next turn.
ACTIONS
Whirling Greatsword. Melee Weapon Attack: +5 to hit, reach 5 ft., two seperate targets. Hit: 10 (2d6 + 3) slashing damage.
=== Bed Dragon Wyrmling | wsc | 5
Large dragon, chaotic neutral
Armor Class 16 (natural armor)
Hit Points 75 (10d8 + 30)
Speed 30 ft., climb 30 ft., fly 30 ft.
STR 19 (+4) DEX 14 (+2) CON 17 (+3) INT 8 (-1) WIS 8 (-1) CHA 4 (-3)
Skills Perception +2, Stealth +5
Damage Vulnerabilities fire
Senses passive Perception 12
Languages —
Challenge 4 (1,100 XP)
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one targets. Hit: 15 (2d10 + 4) piercing damage.
Splinter Breath (Recharge 5-6). The Bed Dragon Wyrmling send out a shower of wooden splinters in a 15-foot cone. Each creature in that area must make a DC 13 Dexterity saving throw, taking 24 (7d6) piercing damage on a failed save, or half as much damage on a successful one.
=== Ahmed Noke | wsc | 5
Medium humanoid (human), neutral evil
Armor Class 12
Hit Points 55 (10d8 + 10)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 12 (+1) INT 16 (+3) WIS 12 (+1) CHA 10 (+0)
Saving Throws Intelligence +5, Wisdom +4
Skills Arcana +6
Senses passive Perception 11
Languages Common, Elven, Draconic
Challenge 2 (450 XP)
Spellcasting. Noke is a 7th level spellcaster. His spellcasting ability is Intelligence (spell save DC 14, spell attacks +6 to hit). He has the following spells prepared:
  Cantrips (at will): Ray of Frost, Mending, Prestidigitation, Message
  First level (four slots): Expeditious Retreat, Jump, Thunderwave
  Second level (three slots): Enlarge/Reduce, Levitate
  Third level (three slots): Haste, Slow
  Fourth level (one slot): Polymorph
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
"""
RAWS = [RAW_WDH, RAW_WSC]

# ====================================================================== parser (shared by monsters-lmop.py and
# monsters-wdh-wsc.py; the two files carry identical copies of everything below this line)
ABBR = {"Strength": "str", "Dexterity": "dex", "Constitution": "con",
        "Intelligence": "int", "Wisdom": "wis", "Charisma": "cha"}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills",
             "Damage Vulnerabilities", "Damage Resistances", "Damage Immunities",
             "Condition Immunities", "Senses", "Languages", "Challenge")
SECTIONS = {"ACTIONS": "actions", "BONUS ACTIONS": "bonusActions", "REACTIONS": "reactions",
            "LEGENDARY ACTIONS": "legendary"}
SIZE_WORDS = "Tiny|Small|Medium|Large|Huge|Gargantuan"
KIND_RE = re.compile(r"(" + SIZE_WORDS + r") (\w+)(?: \(([^)]+)\))?", re.I)
ITEM_RE = re.compile(r"^([+0-9A-Z][A-Za-z0-9'+\- ]*?(?: \([^)]*\))?)\. (.*)$")
ATTACK_RE = re.compile(r"(Melee or Ranged|Melee|Ranged)(?: (Weapon|Spell))? Attack: ([+-]\d+) to hit", re.I)
SAVE_RE = re.compile(r"DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw")
DMG_RE = re.compile(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\) ([a-z]+) damage")
FLAT_DMG_RE = re.compile(r"^(\d+) ([a-z]+) damage")
CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
         "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
         "28": 120000, "29": 135000, "30": 155000}
SKILL_ABIL = {"Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str",
              "Deception": "cha", "History": "int", "Insight": "wis", "Intimidation": "cha",
              "Investigation": "int", "Medicine": "wis", "Nature": "int", "Perception": "wis",
              "Performance": "cha", "Persuasion": "cha", "Religion": "int", "Sleight of Hand": "dex",
              "Stealth": "dex", "Survival": "wis"}
HIT_DIE = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}
ORDINAL_WORDS = {"First": 1, "Second": 2, "Third": 3, "Fourth": 4, "Fifth": 5, "Sixth": 6, "Seventh": 7,
                 "Eighth": 8, "Ninth": 9}
COUNT_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5}
SPELL_LINE_RE = re.compile(
    r"^(?P<label>Cantrips? \(at will\)|At will|(?P<per>\d)/day(?: each)?"
    r"|(?P<lvl>\d)(?:st|nd|rd|th) level \((?:(?P<slots>\d+) slots?|(?P<atwill>at will))\)"
    r"|(?P<wlvl>First|Second|Third|Fourth|Fifth|Sixth|Seventh|Eighth|Ninth) level \((?P<wslots>\w+) slots?\))"
    r": (?P<spells>.+)$")

PROBLEMS = []


def problem(msg):
    PROBLEMS.append(msg)


def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def split_blocks(raw):
    """RAW -> [{name, book, page, lines}]; '=== Name | bookkey | page' starts a block. Lines indented by two
    spaces continue the previous trait/action (spell lists, numbered rays, bullet options)."""
    out = []
    for raw_line in raw.splitlines():
        line = raw_line.rstrip()
        if not line.strip():
            continue
        if line.startswith("=== "):
            name, book, page = [x.strip() for x in line[4:].split(" | ")]
            out.append({"name": name, "book": book, "page": int(page), "lines": []})
        elif not out:
            raise SystemExit(f"text before first block header: {line!r}")
        else:
            out[-1]["lines"].append(line)
    return out


def parse_kind(line, name):
    kind_part, align = line.rsplit(", ", 1)
    m = KIND_RE.fullmatch(kind_part)
    if not m:
        raise SystemExit(f"{name}: unparsed size/type line {line!r}")
    tags = [t.strip().lower() for t in m.group(3).split(",")] if m.group(3) else []
    return m.group(1).lower(), m.group(2).lower(), tags, align


def parse_ac(s, name):
    m = re.fullmatch(r"(\d+)(?: \((.+)\))?", s)
    if not m:
        raise SystemExit(f"{name}: unparsed Armor Class {s!r}")
    ac = {"value": int(m.group(1))}
    if m.group(2):
        ac["note"] = m.group(2)
    return ac


def parse_hp(s, name):
    m = re.fullmatch(r"(\d+) \(([^)]+)\)", s)
    if not m:
        raise SystemExit(f"{name}: unparsed Hit Points {s!r}")
    return {"average": int(m.group(1)), "dice": m.group(2).replace(" ", "")}


def parse_speed(s, name):
    out = {}
    for i, part in enumerate(s.split(", ")):
        m = re.fullmatch(r"(?:(fly|swim|climb|burrow) )?(\d+) ft\.( \(hover\))?", part)
        if not m:
            raise SystemExit(f"{name}: unparsed speed part {part!r}")
        kind = m.group(1) or ("walk" if i == 0 else None)
        if kind is None:
            raise SystemExit(f"{name}: speed part without a kind {part!r}")
        out[kind] = int(m.group(2))
        if m.group(3):
            out["hover"] = 1
    return out


def parse_abilities(s, name, accept):
    found = re.findall(r"(STR|DEX|CON|INT|WIS|CHA) (\d+) \(([+-]\d+)\)", s)
    if [f[0] for f in found] != ["STR", "DEX", "CON", "INT", "WIS", "CHA"]:
        raise SystemExit(f"{name}: ability line incomplete: {s!r}")
    out = {}
    for ab, score, pm in found:
        score, pm = int(score), int(pm)
        if mod(score) != pm and f"ability {ab.lower()} {pm:+d}" not in accept:
            problem(f"{name}: {ab} {score} printed with modifier {pm:+d}; accept as 'ability {ab.lower()} {pm:+d}'")
        out[ab.lower()] = score
    return out


def parse_mod_list(s, name):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z]+) ([+-]\d+)", part)
        if not m:
            raise SystemExit(f"{name}: unparsed modifier {part!r}")
        out[m.group(1)[:3].lower()] = int(m.group(2))
    return out


def parse_skills(s, name):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z ]+) ([+-]\d+)", part)
        if not m:
            raise SystemExit(f"{name}: unparsed skill {part!r}")
        out[m.group(1)] = int(m.group(2))
    return out


def split_items(s):
    """Damage/condition lists: ';' separates groups; a 'bludgeoning, piercing, and slashing ...' phrase stays one
    item, other groups split on commas (the convention of the monster-manual units)."""
    out = []
    for group in s.split(";"):
        group = group.strip()
        if not group:
            continue
        if "bludgeoning, piercing, and slashing" in group:
            out.append(group)
        else:
            out += [p.strip() for p in group.split(", ") if p.strip()]
    return out


def parse_senses(s, name):
    m = re.search(r"(?:^|, )passive Perception (\d+)$", s)
    if not m:
        raise SystemExit(f"{name}: no passive Perception in {s!r}")
    rest = s[: m.start()]
    return ([p.strip() for p in rest.split(", ")] if rest else []), int(m.group(1))


def parse_languages(s):
    return [] if s == "—" else [p.strip() for p in s.split(", ")]


def parse_challenge(s, name):
    m = re.fullmatch(r"(\d+|\d+/\d+) \(([\d,]+) XP\)", s)
    if not m:
        raise SystemExit(f"{name}: unparsed Challenge {s!r}")
    return m.group(1), int(m.group(2).replace(",", ""))


def split_paren(raw_name):
    m = re.fullmatch(r"(.*?) \(([^)]*)\)", raw_name)
    return (m.group(1), m.group(2)) if m else (raw_name, "")


def recharge_of(paren):
    if not paren:
        return None
    m = re.fullmatch(r"Recharge (\d(?:-\d)?)", paren)
    if m:
        return m.group(1)
    m = re.fullmatch(r"(\d)/Day", paren, re.I)
    if m:
        return f"{m.group(1)}/day"
    if paren.startswith("Recharges after") or paren.startswith("Recharge after"):
        return "Recharge after" + paren.split("after", 1)[1]
    return None


def parse_attack(text, where="", accept=()):
    """Attack roll of an action. Damage = the damage expressions of the first sentence of the Hit clause, first
    alternative only (', or ...' alternatives dropped), skipping conditional riders ('... damage if ...') and
    anything after the target 'must' save. Returns (attack|None, hit_clause, spell?)."""
    m = ATTACK_RE.search(text)
    if not m:
        return None, "", False
    head, _, hit = text[m.end():].partition("Hit: ")
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0].rstrip(".")
    first = re.split(r",? or \d", first, maxsplit=1)[0]
    first = first.split(" must ", 1)[0]
    dmg = []
    fm = FLAT_DMG_RE.match(first)
    if fm:
        dmg.append({"dice": fm.group(1), "type": fm.group(2)})
    for dm in DMG_RE.finditer(first):
        if first[dm.end():].startswith(" if "):
            continue
        dice = dm.group(2).replace(" ", "")
        if dice_avg(dice) != int(dm.group(1)) and f"damage avg {dm.group(1)} {dice}" not in accept:
            problem(f"{where}: printed damage average {dm.group(1)} does not match {dice}; "
                    f"accept as 'damage avg {dm.group(1)} {dice}'")
        dmg.append({"dice": dice, "type": dm.group(3)})
    kind = {"melee": "melee", "ranged": "ranged", "melee or ranged": "melee-or-ranged"}[m.group(1).lower()]
    atk = {"kind": kind, "toHit": int(m.group(3))}
    mr = re.search(r"reach (\d+) ?ft", head)
    if mr:
        atk["reach"] = f"{mr.group(1)} ft."
    mg = re.search(r"range (\d+)(?: ?ft\.)?(?:/(\d+))? ?ft", head)
    if mg:
        atk["range"] = f"{mg.group(1)}/{mg.group(2)} ft." if mg.group(2) else f"{mg.group(1)} ft."
    if not dmg:
        return None, hit, (m.group(2) or "").lower() == "spell"
    atk["damage"] = dmg
    return atk, hit, (m.group(2) or "").lower() == "spell"


def hit_rest(hit, atk):
    """True when the Hit clause says more than the parsed damage (alternatives, riders, conditions)."""
    n = len(DMG_RE.findall(hit)) + (1 if FLAT_DMG_RE.match(hit) else 0)
    resid = FLAT_DMG_RE.sub("", DMG_RE.sub("", hit))
    resid = re.sub(r"\bplus\b|[\s,.]", "", resid)
    return n != len(atk["damage"]) or bool(resid)


def parse_save(text):
    found = sorted(set(SAVE_RE.findall(text)))
    if len(found) != 1:
        return None
    dc, ability = found[0]
    out = {"ability": ABBR[ability], "dc": int(dc)}
    if "half as much damage" in text:
        out["effect"] = "half damage on a successful save"
    return out


def clean_spell(s):
    s = re.sub(r" \(save DC \d+\)$", "", s.strip().rstrip(".*").strip())
    words = s.split(" ")
    if words[0].endswith("'s") and words[0][0].isupper():  # proper-name spells keep the name: Otiluke's, Bigby's
        return " ".join([words[0]] + [w.lower() for w in words[1:]])
    return s.lower()


def parse_spell_trait(item_name, text, name):
    """Ability/DC/attack/caster level and the spell lists of a Spellcasting or Innate Spellcasting trait."""
    first, *rest = text.split("\n")
    out = {"atWill": [], "perDay": {}, "bySlotLevel": {}}
    am = re.search(r"(Intelligence|Wisdom|Charisma)", first)
    if am:
        out["ability"] = ABBR[am.group(1)]
    dm = re.search(r"(?:spell )?save DC (\d+)", first)
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"\+(\d+) to hit with spell attacks|spell attacks \+(\d+) to hit", first)
    if tm:
        out["attackBonus"] = int(tm.group(1) or tm.group(2))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)[- ]level spellcaster", first)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    for line in rest:
        line = line.strip()
        if line.startswith("*"):  # footnote under the list (Remallia's abjuration marker)
            continue
        m = SPELL_LINE_RE.match(line)
        if not m:
            raise SystemExit(f"{name}: unparsed spell line {line!r}")
        spells = [clean_spell(x) for x in m.group("spells").split(", ")]
        if m.group("per"):
            out["perDay"].setdefault(f"{m.group('per')}/day", []).extend(spells)
        elif m.group("lvl") and m.group("atwill"):
            out["atWill"] += spells  # 'Nth level (at will)': castable at will, so listed with the at-will spells
        elif m.group("lvl"):
            out["bySlotLevel"][m.group("lvl")] = {"slots": int(m.group("slots")), "spells": spells}
        elif m.group("wlvl"):
            out["bySlotLevel"][str(ORDINAL_WORDS[m.group("wlvl")])] = {
                "slots": COUNT_WORDS[m.group("wslots")], "spells": spells}
        else:
            out["atWill"] += spells
    return out


def merge_spellcasting(parts, name):
    """One spellcasting object per monster: the class Spellcasting trait's ability/DC/attack win; innate at-will
    spells join atWill and innate N/day lists join perDay."""
    main = parts.get("Spellcasting") or parts.get("Innate Spellcasting")
    sc = {"ability": main.get("ability")}
    for k in ("dc", "attackBonus", "casterLevel"):
        if k in main:
            sc[k] = main[k]
    sc["atWill"], sc["perDay"], sc["bySlotLevel"] = [], {}, {}
    for key in ("Innate Spellcasting", "Spellcasting"):
        p = parts.get(key)
        if not p:
            continue
        sc["atWill"] += [s for s in p["atWill"] if s not in sc["atWill"]]
        for k, v in p["perDay"].items():
            sc["perDay"].setdefault(k, []).extend(v)
        sc["bySlotLevel"].update(p["bySlotLevel"])
    if not sc["ability"]:
        raise SystemExit(f"{name}: spellcasting without an ability")
    return sc


def attack_text(atk, spell, extra):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join(f"{d['dice']} {d['type']}" for d in atk["damage"])
    t = f"{kind} {'spell' if spell else 'weapon'} attack, {atk['toHit']:+d} to hit, " \
        f"{' or '.join(where).rstrip('.')}. Hit: {dmg} damage."
    if extra:
        t += " " + extra[0].upper() + extra[1:].rstrip(".") + "."
    return t


def num_tokens(s):
    return set(re.findall(r"\d+", s))


def check_header(e, accept):
    errs = []
    if e["xp"] != CR_XP.get(e["cr"]):
        errs.append(f"CR {e['cr']} vs XP {e['xp']}")
    hm = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", e["hp"]["dice"])
    n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
    if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
        errs.append(f"hp avg {e['hp']['average']} vs {e['hp']['dice']}")
    if bonus != n * mod(e["abilities"]["con"]):
        errs.append(f"hp bonus {bonus} vs {n} x con mod")
    if d != HIT_DIE[e["size"]]:
        errs.append(f"hit die d{d} vs size {e['size']}")
    pb = prof_for_cr(e["cr"])
    for a, val in e["saves"].items():
        if val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append(f"save {a} {val:+d}")
    for s, val in e["skills"].items():
        a = SKILL_ABIL.get(s)
        if a is None:
            errs.append(f"unknown skill {s!r}")
        elif val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append(f"skill {s} {val:+d}")
    want_pp = 10 + e["skills"].get("Perception", mod(e["abilities"]["wis"]))
    if want_pp != e["passivePerception"]:
        errs.append(f"passive Perception {e['passivePerception']} vs {want_pp}")
    for x in errs:
        if x not in accept:
            problem(f"{e['name']}: {x}; accept as {x!r}")


def check_spellcasting(e, accept):
    sc = e.get("spellcasting")
    if not sc:
        return
    pb, m = prof_for_cr(e["cr"]), mod(e["abilities"][sc["ability"]])
    if "dc" in sc and sc["dc"] != 8 + pb + m and f"spell dc {sc['dc']}" not in accept:
        problem(f"{e['name']}: spell save DC {sc['dc']} vs 8+{pb}+{m}; accept as 'spell dc {sc['dc']}'")
    if "attackBonus" in sc and sc["attackBonus"] != pb + m and f"spell attack {sc['attackBonus']:+d}" not in accept:
        problem(f"{e['name']}: spell attack {sc['attackBonus']:+d} vs {pb}+{m}; "
                f"accept as 'spell attack {sc['attackBonus']:+d}'")


def parse_block(block, summ, accept, aliases):
    name, lines = block["name"], block["lines"]
    if summ is None:
        problem(f"{name}: no summaries entry")
        summ = {}
    size, typ, tags, align = parse_kind(lines[0], name)
    stat, items = {}, []
    section, legendary_intro = "traits", None
    for line in lines[1:]:
        if line in SECTIONS:
            section = SECTIONS[line]
            continue
        if line.startswith("  "):
            if not items:
                raise SystemExit(f"{name}: continuation line without an item: {line!r}")
            items[-1]["text"] += "\n" + line.strip()
            continue
        key = next((k for k in STAT_KEYS if line.startswith(k + " ")), None)
        if key is not None and section == "traits" and not items:
            if key in stat:
                raise SystemExit(f"{name}: duplicate stat line {key}")
            stat[key] = line[len(key) + 1:]
            continue
        if section == "legendary" and re.search(r"can take \d legendary actions", line):
            legendary_intro = line
            continue
        m = ITEM_RE.match(line)
        if not m:
            raise SystemExit(f"{name}: unparsed line {line!r}")
        items.append({"section": section, "raw": m.group(1), "text": m.group(2)})
    for required in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages", "Challenge"):
        if required not in stat:
            raise SystemExit(f"{name}: missing stat line {required}")

    cr, xp = parse_challenge(stat["Challenge"], name)
    senses, pp = parse_senses(stat["Senses"], name)
    e = {"name": name, "aliases": list(aliases), "size": size, "type": typ, "tags": tags, "alignment": align,
         "ac": parse_ac(stat["Armor Class"], name), "hp": parse_hp(stat["Hit Points"], name),
         "speed": parse_speed(stat["Speed"], name), "abilities": parse_abilities("STR " + stat["STR"], name, accept),
         "saves": parse_mod_list(stat["Saving Throws"], name) if "Saving Throws" in stat else {},
         "skills": parse_skills(stat["Skills"], name) if "Skills" in stat else {},
         "vulnerabilities": split_items(stat.get("Damage Vulnerabilities", "")),
         "resistances": split_items(stat.get("Damage Resistances", "")),
         "immunities": split_items(stat.get("Damage Immunities", "")),
         "conditionImmunities": split_items(stat.get("Condition Immunities", "")),
         "senses": senses, "passivePerception": pp, "languages": parse_languages(stat["Languages"]),
         "cr": cr, "xp": xp}
    check_header(e, accept)
    pb = prof_for_cr(cr)
    groups = {"traits": [], "actions": [], "bonusActions": [], "reactions": [], "legendary": []}
    spell_parts = {}
    texts, extras = summ.get("text", {}), summ.get("extra", {})
    for it in items:
        sec, raw_name, raw_text = it["section"], it["raw"], it["text"]
        authored = texts.get(raw_name)
        if sec == "traits":
            if raw_name in ("Spellcasting", "Innate Spellcasting"):
                spell_parts[raw_name] = parse_spell_trait(raw_name, raw_text, name)
            if authored is None:
                problem(f"{name}: no text for trait {raw_name!r}")
                continue
            groups["traits"].append({"name": raw_name, "text": authored})
        else:
            base, paren = split_paren(raw_name)
            a = {"name": base if paren and (recharge_of(paren) or paren.startswith("Costs")) else raw_name}
            atk, hit, spell = parse_attack(raw_text, f"{name} {raw_name}", accept)
            if atk:
                if f"no attack {raw_name}" in accept:
                    atk = None
                else:
                    if raw_name in extras:
                        atk["extra"] = extras[raw_name]
                    a["attack"] = atk
                    ok_hit = {pb + mod(v) for k, v in e["abilities"].items() if spell or k in ("str", "dex")}
                    if atk["toHit"] not in ok_hit and f"to-hit {raw_name} {atk['toHit']:+d}" not in accept:
                        problem(f"{name} {raw_name}: to-hit {atk['toHit']:+d} not PB+STR/DEX {sorted(ok_hit)}; "
                                f"accept as 'to-hit {raw_name} {atk['toHit']:+d}'")
                    if (atk["kind"] != "ranged" and "reach" not in atk) or (atk["kind"] != "melee" and "range" not in atk):
                        if f"reach/range {raw_name}" not in accept:
                            problem(f"{name} {raw_name}: {atk['kind']} attack lacks reach/range; "
                                    f"accept as 'reach/range {raw_name}'")
                    if authored is None and hit_rest(hit, atk) and raw_name not in extras:
                        problem(f"{name} {raw_name}: Hit clause says more than the damage ({hit!r}); "
                                f"author text or extra")
            sv = parse_save(raw_text)
            if sv and f"no save {raw_name}" not in accept:
                if raw_name in summ.get("saveEffect", {}):
                    sv["effect"] = summ["saveEffect"][raw_name]
                a["save"] = sv
                if sv["dc"] - 8 - pb not in {mod(v) for v in e["abilities"].values()} \
                        and f"dc {raw_name} {sv['dc']}" not in accept:
                    problem(f"{name} {raw_name}: DC {sv['dc']} not 8+PB+any mod; accept as 'dc {raw_name} {sv['dc']}'")
            rec = recharge_of(paren)
            if rec:
                a["recharge"] = rec
            cm = re.fullmatch(r"Costs (\d) Actions", paren)
            if cm:
                a["cost"] = int(cm.group(1))
            if authored is None:
                if "attack" not in a:
                    problem(f"{name}: no text for {sec} {raw_name!r}")
                    continue
                authored = attack_text(a["attack"], spell, a["attack"].get("extra"))
            if "save" in a and str(a["save"]["dc"]) not in num_tokens(authored):
                problem(f"{name} {raw_name}: save DC {a['save']['dc']} not in the condensed text")
            a["text"] = authored
            groups[sec].append(a)
        bad = sorted(num_tokens(authored) - num_tokens(raw_text) - num_tokens(raw_name) - {"1"}
                     - set(summ.get("nums", {}).get(raw_name, [])))
        if bad:
            problem(f"{name} {raw_name}: condensed text numbers {bad} are not in the printed text")
    unused = set(texts) - {it["raw"] for it in items}
    if unused:
        problem(f"{name}: summaries text for items not in RAW: {sorted(unused)}")
    e["traits"] = groups["traits"]
    e["actions"] = groups["actions"]
    e["bonusActions"] = groups["bonusActions"]
    e["reactions"] = groups["reactions"]
    if groups["legendary"]:
        lm = re.search(r"can take (\d) legendary actions", legendary_intro or "")
        if not lm:
            problem(f"{name}: legendary actions without a count line")
        e["legendary"] = {"perRound": int(lm.group(1)) if lm else 0, "actions": groups["legendary"]}
        if summ.get("legendaryIntro"):
            e["legendary"]["intro"] = summ["legendaryIntro"]
    if spell_parts:
        e["spellcasting"] = merge_spellcasting(spell_parts, name)
        check_spellcasting(e, accept)
    if summ.get("summary"):
        e["summary"] = summ["summary"]
    else:
        problem(f"{name}: no summary")
    e["source"] = {"book": BOOKS[block["book"]], "page": block["page"]}
    return e


# ---------------------------------------------------------------- expected names and the independent census
def title_case(s):
    small = {"of", "the", "and"}
    words = s.split()
    return " ".join(w.lower() if i and w.lower() in small else w[:1].upper() + w[1:].lower()
                    for i, w in enumerate(words))


TYPE_WORDS = ("aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|"
              "plant|undead")
TYPE_START_RE = re.compile(r"\b(" + SIZE_WORDS + r") (" + TYPE_WORDS + r")\b", re.I)


def stat_block_titles(book, pages):
    """Stat-block titles from the text layer: the large-font text right before a 'Size type' line, in the same
    block or as the whole previous block. Returns titles as printed (OCR noise included), each once."""
    out = []
    for p in common.pages(book):
        if p["page"] not in pages:
            continue
        bl = p["blocks"]
        for i, b in enumerate(bl):
            if b["size"] < 10.5:
                continue
            flat = " ".join(b["text"].split())
            m = TYPE_START_RE.search(flat)
            if m and m.start() > 0:
                title = flat[: m.start()].strip()
            elif not m and i + 1 < len(bl) and TYPE_START_RE.match(" ".join(bl[i + 1]["text"].split())):
                title = flat
            else:
                continue
            if 0 < len(title) <= 40 and title not in out:
                out.append(title)
    return out


def census(book, pages):
    """Independent count: 'Armor Class' occurrences in the text layer of the stat-block pages (the OCR sometimes
    breaks 'Armor' and 'Class' onto two lines, so whitespace between them may be a newline)."""
    return sum(len(re.findall(r"Armor\s+Class", b["text"]))
               for p in common.pages(book) if p["page"] in pages for b in p["blocks"])


def mm_differences(entries):
    """Entries whose name is also a monster-manual entry: list the printed differences."""
    mm = {}
    for path in sorted(glob.glob(os.path.join(common.DATA, "monsters", "monsters-mm-*.json"))):
        for x in json.load(open(path, encoding="utf-8"))["entries"]:
            mm[x["name"].lower()] = x
    out = {}
    for e in entries:
        x = mm.get(e["name"].lower())
        if not x:
            continue
        diffs = []
        for k in ("size", "type", "alignment", "ac", "hp", "speed", "abilities", "saves", "skills",
                  "vulnerabilities", "resistances", "immunities", "conditionImmunities", "senses",
                  "passivePerception", "languages", "cr", "xp"):
            if json.dumps(e.get(k), sort_keys=True) != json.dumps(x.get(k), sort_keys=True):
                diffs.append(f"{k}: {json.dumps(e.get(k))} (MM {json.dumps(x.get(k))})")
        mine = [(a["name"], a.get("attack", {}).get("toHit"), [d["dice"] for d in a.get("attack", {}).get("damage", [])])
                for a in e["actions"]]
        theirs = [(a["name"], a.get("attack", {}).get("toHit"), [d["dice"] for d in a.get("attack", {}).get("damage", [])])
                  for a in x.get("actions", [])]
        if mine != theirs:
            diffs.append(f"actions: {mine} (MM {theirs})")
        tn = [t["name"] for t in e["traits"]]
        tm = [t["name"] for t in x.get("traits", [])]
        if tn != tm:
            diffs.append(f"traits: {tn} (MM {tm})")
        out[e["name"]] = (x["source"]["page"], diffs)
    return out


def main():
    summaries = common.load_summaries(UNIT)
    blocks = []
    for raw in RAWS:
        blocks += split_blocks(raw)
    names = [b["name"] for b in blocks]
    if len(set(names)) != len(names):
        raise SystemExit("duplicate stat block names in RAW")
    entries = []
    for b in blocks:
        entries.append(parse_block(b, summaries["monsters"].get(b["name"]), ACCEPT.get(b["name"], set()),
                                   ALIASES.get(b["name"], [])))
    extra_summ = set(summaries["monsters"]) - set(names)
    if extra_summ:
        problem(f"summaries for monsters not in RAW: {sorted(extra_summ)}")
    # same name as a monster-manual entry: keep the adventure's block; one whose statistics differ from the
    # Monster Manual print gets a distinguishing alias (MM_DIFFERS, checked against the MM page text/images)
    mm_names = mm_differences(entries)
    for e in entries:
        if e["name"] in MM_DIFFERS:
            alias = f"{e['name']} ({BOOK_LABEL[e['source']['book']]})"
            if alias not in e["aliases"]:
                e["aliases"].append(alias)
        if e["name"] in mm_names and e["name"] not in MM_DIFFERS and e["name"] not in MM_SAME:
            problem(f"{e['name']}: also a Monster Manual entry; list it in MM_DIFFERS or MM_SAME")
    for n in set(MM_DIFFERS) | set(MM_SAME):
        if n not in mm_names:
            problem(f"{n}: listed as a Monster Manual namesake but no such entry/block")
    # expected: stat-block titles from the text layer (+ titles the text layer lost, read on the page images)
    expected = []
    for key, (pages, n_census) in CENSUS.items():
        book = BOOKS[key]
        titles = [TITLE_FIX.get(t, title_case(t)) for t in stat_block_titles(book, pages)]
        titles += [t for t in MANUAL_TITLES.get(key, []) if t not in titles]
        in_raw = sorted(b["name"] for b in blocks if b["book"] == key)
        known = {n.lower(): n for n in in_raw}
        for b in blocks:
            for a in ALIASES.get(b["name"], []):
                known[a.lower()] = b["name"]
        unmatched = [t for t in titles if t.lower() not in known]
        if unmatched:
            problem(f"{book}: text-layer titles with no RAW block: {unmatched}")
        missing = sorted(set(in_raw) - {known.get(t.lower()) for t in titles})
        if missing:
            problem(f"{book}: RAW blocks with no text-layer title: {missing}")
        count = census(book, pages)
        if count != n_census or len(in_raw) != n_census:
            problem(f"{book}: census {count} Armor Class lines, {len(in_raw)} RAW blocks, expected {n_census}")
        print(f"{book}: {len(in_raw)} blocks, {count} 'Armor Class' lines, {len(titles)} titles")
        expected += [t for t in titles if known.get(t.lower()) not in SAME_ELSEWHERE]
    if PROBLEMS:
        for p in PROBLEMS:
            print("PROBLEM", p)
        raise SystemExit(f"{len(PROBLEMS)} problems; not writing")
    if os.environ.get("MMDIFF") == "1":
        for n, (pg, diffs) in mm_differences(entries).items():
            print(f"== {n} (MM p{pg})", "IDENTICAL" if not diffs else "")
            for d in diffs:
                print("   ", d)
    missing = set(SAME_ELSEWHERE) - set(names)
    if missing:
        raise SystemExit(f"SAME_ELSEWHERE names with no block: {sorted(missing)}")
    entries = [e for e in entries if e["name"] not in SAME_ELSEWHERE]
    print(f"not stored (same statistics in another unit): {len(SAME_ELSEWHERE)}")
    common.write_unit(CATEGORY, UNIT, list(BOOKS.values()), expected, entries)


if __name__ == "__main__":
    main()
