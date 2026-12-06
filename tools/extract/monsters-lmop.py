"""Extractor for unit monsters-lmop: the 27 stat blocks of Lost Mine of Phandelver, appendix B "Monster
Descriptions" (PDF pp 56-63). Other pages of the book (10, 34, 52-54, 64) mention monsters in prose only.

The text layer of these two-column pages is OCR with broken columns and noise ('ld6', '2lj2'), so every stat
block was transcribed from the rendered page images (raw/_img/lmop-p<N>.png) into RAW_LMOP below, one line per
stat line / trait / action; continuation lines (spell lists, eye rays) are indented two spaces.
Numbers are parsed from RAW and checked with the monster-manual formula checks (CR/XP, hit dice, saves,
skills, passive Perception, to-hit, save DCs, spell DC/attack); every printed inconsistency must be listed in
ACCEPT (each was re-read on the page image). Own-words text comes from summaries/monsters-lmop.json; numbers in
it must occur in the printed text. `expected` = stat-block titles found in the text layer (the book's contents
list only "Appendix B: Monsters"), plus titles the text layer lost, read on the images; the census counts
'Armor Class' lines. Blocks that share a name with a Monster Manual entry but differ from it get the alias
"<name> (Lost Mine of Phandelver)" (see notes/monsters-lmop.md for the differences).
Writes data/monsters/monsters-lmop.json. Run: python3 tools/extract/monsters-lmop.py
"""
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

UNIT = "monsters-lmop"
CATEGORY = "monsters"
BOOKS = {"lmop": "lost-mine-of-phandelver"}
BOOK_LABEL = {"lost-mine-of-phandelver": "Lost Mine of Phandelver"}
# 'Armor Class' lines in the text layer of PDF pp 56-63: 4+2+4+3+3+4+3+4
CENSUS = {"lmop": (range(56, 64), 27)}
ALIASES = {}
TITLE_FIX = {"EVILMAGE": "Evil Mage"}
MANUAL_TITLES = {"lmop": []}
# Blocks that share their name with a Monster Manual entry. The adventure's block is kept either way; where
# its statistics differ from the Monster Manual print (checked against the MM text layer and the LMOP images)
# it gets the alias "<name> (Lost Mine of Phandelver)".
MM_DIFFERS = {
    "Ghoul": "condition immunities charmed, poisoned (MM adds exhaustion)",
    "Ochre Jelly": "condition immunities lack exhaustion (MM has it)",
    "Skeleton": "condition immunities only poisoned (MM: exhaustion, poisoned); languages worded "
                "'understands languages it knew in life' (MM: 'all languages')",
    "Spectator": "speed without (hover) but a Hover trait; telepathy is a 100-foot trait (MM: telepathy 120 ft. "
                 "in languages); bite 2 (1d4 - 1) (MM: 2 (1d6 - 1))",
    "Young Green Dragon": "fly 60 ft. (MM: fly 80 ft.); Poison Breath DC 16 (MM p95: DC 14)",
}
# Catalog collisions (src/engine/data.ts indexes all monster files by normalized name; this file sorts before
# monsters-mm-*, so a same-named block here would shadow the Monster Manual entry). Resolution (2026-12-06):
# - MM_SAME blocks are not stored (the Monster Manual entry serves the name) and leave `expected`;
# - MM_DIFFERS blocks are stored under a distinct primary name, used in `expected` in place of the printed
#   title: the dragon's name from the adventure text (p33: "A young green dragon named Venomfang"), otherwise
#   the printed title qualified with the book (the book names no individual for these).
RENAME = {
    "Ghoul": "Ghoul (Lost Mine of Phandelver)",
    "Ochre Jelly": "Ochre Jelly (Lost Mine of Phandelver)",
    "Skeleton": "Skeleton (Lost Mine of Phandelver)",
    "Spectator": "Spectator (Lost Mine of Phandelver)",
    "Young Green Dragon": "Venomfang",
}
RENAME_ALIASES = {"Young Green Dragon": ["Young Green Dragon (Lost Mine of Phandelver)"]}
# same statistics as the Monster Manual (wording differences only: Commoner/Cultist languages 'any one (usually
# Common)', Cultist trait 'Devotion' for 'Dark Devotion' and 'nongood', Twig Blight "doesn't speak")
MM_SAME = {"Bugbear", "Commoner", "Cultist", "Doppelganger", "Flameskull", "Giant Spider", "Goblin", "Grick",
           "Hobgoblin", "Nothic", "Ogre", "Orc", "Owlbear", "Stirge", "Twig Blight", "Wolf", "Zombie"}
ACCEPT = {
    # Bite +2 beside Claws +4 (the Monster Manual ghoul prints the same pair)
    "Ghoul": {"to-hit Bite +2"},
    # the longbow is printed as a "Melee or Ranged Weapon Attack" with a range and no reach
    "Hobgoblin": {"reach/range Longbow"},
    # bite printed "2 (1d4 - 1)"; the dice average to 1
    "Spectator": {"damage avg 2 1d4-1"},
    # DC 16 breath at CON +3 / PB 3 (the Monster Manual young green dragon prints DC 14, MM p95)
    "Young Green Dragon": {"dc Poison Breath (Recharge 5-6) 16"},
}

RAW_LMOP = r"""
=== Bugbear | lmop | 56
Medium humanoid (goblinoid), chaotic evil
Armor Class 16 (hide armor, shield)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 15 (+2) DEX 14 (+2) CON 13 (+1) INT 8 (-1) WIS 11 (+0) CHA 9 (-1)
Skills Stealth +6, Survival +2
Senses darkvision 60 ft., passive Perception 10
Languages Common, Goblin
Challenge 1 (200 XP)
Brute. When the bugbear hits with a melee weapon attack, the attack deals one extra die of the weapon's damage to the target (included below).
Surprise Attack. If the bugbear surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack.
ACTIONS
Morningstar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 11 (2d8 + 2) piercing damage.
Javelin. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 30 ft./120 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 9 (2d6 + 2) piercing damage in melee.
=== Commoner | lmop | 56
Medium humanoid (any race), any alignment
Armor Class 10
Hit Points 4 (1d8)
Speed 30 ft.
STR 10 (+0) DEX 10 (+0) CON 10 (+0) INT 10 (+0) WIS 10 (+0) CHA 10 (+0)
Senses passive Perception 10
Languages any one (usually Common)
Challenge 0 (10 XP)
ACTIONS
Club. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d4) bludgeoning damage.
=== Cultist | lmop | 56
Medium humanoid (any race), any nongood alignment
Armor Class 12 (leather armor)
Hit Points 9 (2d8)
Speed 30 ft.
STR 11 (+0) DEX 12 (+1) CON 10 (+0) INT 10 (+0) WIS 11 (+0) CHA 10 (+0)
Skills Deception +2, Religion +2
Senses passive Perception 10
Languages any one (usually Common)
Challenge 1/8 (25 XP)
Devotion. The cultist has advantage on saving throws against being charmed or frightened.
ACTIONS
Scimitar. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.
=== Doppelganger | lmop | 56
Medium monstrosity (shapechanger), neutral
Armor Class 14
Hit Points 52 (8d8 + 16)
Speed 30 ft.
STR 11 (+0) DEX 18 (+4) CON 14 (+2) INT 11 (+0) WIS 12 (+1) CHA 14 (+2)
Skills Deception +6, Insight +3
Condition Immunities charmed
Senses darkvision 60 ft., passive Perception 11
Languages Common
Challenge 3 (700 XP)
Shapechanger. The doppelganger can use its action to polymorph into a Small or Medium humanoid it has seen, or back into its natural form. Its statistics, other than its size, are the same in each form. Its equipment is not transformed. If slain, the doppelganger reverts to its natural form.
Ambusher. The doppelganger has advantage on attack rolls against any creature it has surprised.
Surprise Attack. If the doppelganger surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 10 (3d6) damage from the attack.
ACTIONS
Multiattack. The doppelganger makes two melee attacks.
Slam. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) bludgeoning damage.
Read Thoughts. The doppelganger magically reads the surface thoughts of one creature within 60 feet of it. The effect can penetrate barriers, but 3 feet of wood or dirt, 2 feet of stone, 2 inches of metal, or a thin sheet of lead blocks it. While the target is within range, the doppelganger can continue reading its thoughts as long as the doppelganger's concentration isn't broken. While reading the target's mind, the doppelganger has advantage on Wisdom (Insight) and Charisma (Deception, Intimidation, and Persuasion) checks against the target.
=== Evil Mage | lmop | 57
Medium humanoid (human), lawful evil
Armor Class 12
Hit Points 22 (5d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +5, Wis +3
Skills Arcana +5, History +5
Senses passive Perception 11
Languages Common, Draconic, Dwarvish, Elvish
Challenge 1 (200 XP)
Spellcasting. The mage is a 4th-level spellcaster that uses Intelligence as its spellcasting ability (spell save DC 13; +5 to hit with spell attacks). The mage knows the following spells from the wizard's spell list:
  Cantrips (at will): light, mage hand, shocking grasp
  1st level (4 slots): charm person, magic missile
  2nd level (3 slots): hold person, misty step
ACTIONS
Quarterstaff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 3 (1d8 - 1) bludgeoning damage.
=== Flameskull | lmop | 57
Tiny undead, neutral evil
Armor Class 13
Hit Points 40 (9d4 + 18)
Speed 0 ft., fly 40 ft.
STR 1 (-5) DEX 17 (+3) CON 14 (+2) INT 16 (+3) WIS 10 (+0) CHA 11 (+0)
Skills Arcana +5, Perception +2
Damage Resistances lightning, necrotic, piercing
Damage Immunities cold, fire, poison
Condition Immunities charmed, frightened, paralyzed, poisoned
Senses darkvision 60 ft., passive Perception 12
Languages Common
Challenge 4 (1,100 XP)
Illumination. The flameskull sheds either dim light in a 15-foot radius, or bright light in a 15-foot radius and dim light for an additional 15 feet. It can switch between the options as an action.
Magic Resistance. The flameskull has advantage on saving throws against spells and other magical effects.
Rejuvenation. If the flameskull is destroyed, it regains all its hit points in 1 hour unless holy water is sprinkled on its remains or a dispel magic or remove curse spell is cast on them.
Spellcasting. The flameskull is a 5th-level spellcaster that uses Intelligence as its spellcasting ability (spell save DC 13; +5 to hit with spell attacks). It needs only verbal components to cast its spells. The flameskull knows the following spells from the wizard's spell list:
  Cantrip (at will): mage hand
  1st level (3 slots): magic missile, shield
  2nd level (2 slots): blur, flaming sphere
  3rd level (1 slot): fireball
ACTIONS
Multiattack. The flameskull makes two attacks with its Fire Ray.
Fire Ray. Ranged Spell Attack: +5 to hit, range 30 ft., one target. Hit: 10 (3d6) fire damage.
=== Ghoul | lmop | 58
Medium undead, chaotic evil
Armor Class 12
Hit Points 22 (5d8)
Speed 30 ft.
STR 13 (+1) DEX 15 (+2) CON 10 (+0) INT 7 (-2) WIS 10 (+0) CHA 6 (-2)
Damage Immunities poison
Condition Immunities charmed, poisoned
Senses darkvision 60 ft., passive Perception 10
Languages Common
Challenge 1 (200 XP)
ACTIONS
Bite. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage. If the target is a creature other than an elf or undead, it must succeed on a DC 10 Constitution saving throw or be paralyzed for 1 minute. The creature can repeat the saving throw at the end of each of its turns, ending the effect early on a success.
=== Giant Spider | lmop | 58
Large beast, unaligned
Armor Class 14 (natural armor)
Hit Points 26 (4d10 + 4)
Speed 30 ft., climb 30 ft.
STR 14 (+2) DEX 16 (+3) CON 12 (+1) INT 2 (-4) WIS 11 (+0) CHA 4 (-3)
Skills Stealth +7
Senses blindsight 10 ft., darkvision 60 ft., passive Perception 10
Languages —
Challenge 1 (200 XP)
Spider Climb. The spider can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
Web Sense. While in contact with a web, the spider knows the exact location of any other creature in contact with the same web.
Web Walker. The spider ignores movement restrictions caused by webbing of any sort.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, and paralyzed while poisoned in this way.
Web (Recharge 5-6). Ranged Weapon Attack: +5 to hit, range 30 ft./60 ft., one creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 12 Strength check, bursting the webbing on a success. The webbing can also be attacked and destroyed (AC 10; hp 5; vulnerable to fire damage; immune to bludgeoning, poison, and psychic damage).
=== Goblin | lmop | 58
Small humanoid (goblinoid), neutral evil
Armor Class 15 (leather armor, shield)
Hit Points 7 (2d6)
Speed 30 ft.
STR 8 (-1) DEX 14 (+2) CON 10 (+0) INT 10 (+0) WIS 8 (-1) CHA 8 (-1)
Skills Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus action on each of its turns.
ACTIONS
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80 ft./320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Grick | lmop | 58
Medium monstrosity, neutral
Armor Class 14 (natural armor)
Hit Points 27 (6d8)
Speed 30 ft., climb 30 ft.
STR 14 (+2) DEX 14 (+2) CON 11 (+0) INT 3 (-4) WIS 14 (+2) CHA 5 (-3)
Damage Resistances bludgeoning, piercing, and slashing damage from nonmagical weapons
Senses darkvision 60 ft., passive Perception 12
Languages —
Challenge 2 (450 XP)
Stone Camouflage. The grick has advantage on Dexterity (Stealth) checks made to hide in rocky terrain.
ACTIONS
Multiattack. The grick makes one attack with its tentacles. If that attack hits, the grick can make one beak attack against the same target.
Tentacles. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) slashing damage.
Beak. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Hobgoblin | lmop | 59
Medium humanoid (goblinoid), lawful evil
Armor Class 18 (chain mail, shield)
Hit Points 11 (2d8 + 2)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 12 (+1) INT 10 (+0) WIS 10 (+0) CHA 9 (-1)
Senses darkvision 60 ft., passive Perception 10
Languages Common, Goblin
Challenge 1/2 (100 XP)
Martial Advantage. Once per turn, the hobgoblin can deal an extra 7 (2d6) damage to a creature it hits with a weapon attack if that creature is within 5 feet of an ally of the hobgoblin that isn't incapacitated.
ACTIONS
Longsword. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage.
Longbow. Melee or Ranged Weapon Attack: +3 to hit, range 150 ft./600 ft., one target. Hit: 5 (1d8 + 1) piercing damage.
=== Mormesk the Wraith | lmop | 59
Medium undead, neutral evil
Armor Class 13
Hit Points 45 (6d8 + 18)
Speed 0 ft., fly 60 ft.
STR 6 (-2) DEX 16 (+3) CON 16 (+3) INT 12 (+1) WIS 14 (+2) CHA 15 (+2)
Damage Resistances acid, cold, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered
Damage Immunities necrotic, poison
Condition Immunities charmed, grappled, paralyzed, petrified, poisoned, prone, restrained
Senses darkvision 60 ft., passive Perception 12
Languages Common, Infernal
Challenge 3 (700 XP)
Incorporeal Movement. The wraith can move through an object or another creature, but can't stop there.
Sunlight Sensitivity. While in sunlight, the wraith has disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight.
ACTIONS
Life Drain. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 16 (3d8 + 3) necrotic damage, and the target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. If this attack reduces the target's hit point maximum to 0, the target dies. This reduction to the target's hit point maximum lasts until the target finishes a long rest.
=== Nezznar the Black Spider | lmop | 59
Medium humanoid (elf), neutral evil
Armor Class 11 (14 with mage armor)
Hit Points 27 (6d8)
Speed 30 ft.
STR 9 (-1) DEX 13 (+1) CON 10 (+0) INT 16 (+3) WIS 14 (+2) CHA 13 (+1)
Saving Throws Int +5, Wis +4
Skills Arcana +5, Perception +4, Stealth +3
Senses darkvision 120 ft., passive Perception 14
Languages Elvish, Undercommon
Challenge 2 (450 XP)
Special Equipment. Nezznar has a spider staff.
Fey Ancestry. Nezznar has advantage on saving throws against being charmed, and magic can't put him to sleep.
Sunlight Sensitivity. Nezznar has disadvantage on attack rolls when he or his target is in sunlight.
Innate Spellcasting. Nezznar can innately cast the following spells, requiring no material components:
  At will: dancing lights
  1/day each: darkness, faerie fire (save DC 12)
Spellcasting. Nezznar is a 4th-level spellcaster that uses Intelligence as his spellcasting ability (spell save DC 13; +5 to hit with spell attacks). Nezznar has the following spells prepared from the wizard's spell list:
  Cantrips (at will): mage hand, ray of frost, shocking grasp
  1st level (4 slots): mage armor, magic missile, shield
  2nd level (3 slots): invisibility, suggestion
ACTIONS
Spider Staff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage plus 3 (1d6) poison damage.
=== Nothic | lmop | 60
Medium aberration, neutral evil
Armor Class 15 (natural armor)
Hit Points 45 (6d8 + 18)
Speed 30 ft.
STR 14 (+2) DEX 16 (+3) CON 16 (+3) INT 13 (+1) WIS 10 (+0) CHA 8 (-1)
Skills Arcana +3, Insight +4, Perception +2, Stealth +5
Senses truesight 120 ft., passive Perception 12
Languages Undercommon
Challenge 2 (450 XP)
Keen Sight. The nothic has advantage on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The nothic makes two attacks with its claws.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Rotting Gaze. The nothic chooses one creature within 30 feet of it that it can see. The target must succeed on a DC 12 Constitution saving throw against this magic or take 10 (3d6) necrotic damage.
Weird Insight. The nothic chooses one creature within 30 feet of it that it can see. The target must contest its Charisma (Deception) check against the nothic's Wisdom (Insight) check. If the nothic wins, it magically learns one fact or secret about the creature.
=== Ochre Jelly | lmop | 60
Large ooze, unaligned
Armor Class 8
Hit Points 45 (6d10 + 12)
Speed 10 ft., climb 10 ft.
STR 15 (+2) DEX 6 (-2) CON 14 (+2) INT 2 (-4) WIS 6 (-2) CHA 1 (-5)
Damage Resistances acid
Damage Immunities lightning, slashing
Condition Immunities blinded, charmed, deafened, frightened, prone
Senses blindsight 60 ft. (blind beyond this radius), passive Perception 8
Languages —
Challenge 2 (450 XP)
Amorphous. The jelly can move through a space as narrow as 1 inch wide without squeezing.
Spider Climb. The jelly can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Pseudopod. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) bludgeoning damage plus 3 (1d6) acid damage.
REACTIONS
Split. When a jelly that is Medium or larger is subjected to lightning or slashing damage, it splits into two new jellies if it has at least 10 hit points. Each new jelly has hit points equal to half the original jelly's, rounded down. New jellies are one size smaller than the original jelly.
=== Ogre | lmop | 60
Large giant, chaotic evil
Armor Class 11 (hide armor)
Hit Points 59 (7d10 + 21)
Speed 40 ft.
STR 19 (+4) DEX 8 (-1) CON 16 (+3) INT 5 (-3) WIS 7 (-2) CHA 7 (-2)
Senses darkvision 60 ft., passive Perception 8
Languages Common, Giant
Challenge 2 (450 XP)
ACTIONS
Greatclub. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage.
Javelin. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 30 ft./120 ft., one target. Hit: 11 (2d6 + 4) piercing damage.
=== Orc | lmop | 61
Medium humanoid (orc), chaotic evil
Armor Class 13 (hide armor)
Hit Points 15 (2d8 + 6)
Speed 30 ft.
STR 16 (+3) DEX 12 (+1) CON 16 (+3) INT 7 (-2) WIS 11 (+0) CHA 10 (+0)
Skills Intimidation +2
Senses darkvision 60 ft., passive Perception 10
Languages Common, Orc
Challenge 1/2 (100 XP)
Aggressive. As a bonus action, the orc can move up to its speed toward a hostile creature that it can see.
ACTIONS
Greataxe. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 9 (1d12 + 3) slashing damage.
Javelin. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 30 ft./120 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
=== Owlbear | lmop | 61
Large monstrosity, unaligned
Armor Class 13 (natural armor)
Hit Points 59 (7d10 + 21)
Speed 40 ft.
STR 20 (+5) DEX 12 (+1) CON 17 (+3) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3
Senses darkvision 60 ft., passive Perception 13
Languages —
Challenge 3 (700 XP)
Keen Sight and Smell. The owlbear has advantage on Wisdom (Perception) checks that rely on sight or smell.
ACTIONS
Multiattack. The owlbear makes two attacks, one with its beak and one with its claws.
Beak. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 10 (1d10 + 5) piercing damage.
Claws. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 14 (2d8 + 5) slashing damage.
=== Redbrand Ruffian | lmop | 61
Medium humanoid (human), neutral evil
Armor Class 14 (studded leather armor)
Hit Points 16 (3d8 + 3)
Speed 30 ft.
STR 11 (+0) DEX 14 (+2) CON 12 (+1) INT 9 (-1) WIS 9 (-1) CHA 11 (+0)
Skills Intimidation +2
Senses passive Perception 9
Languages Common
Challenge 1/2 (100 XP)
ACTIONS
Multiattack. The ruffian makes two melee attacks.
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Sildar Hallwinter | lmop | 61
Medium humanoid (human), neutral good
Armor Class 16 (chain mail)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 13 (+1) DEX 10 (+0) CON 12 (+1) INT 10 (+0) WIS 11 (+0) CHA 10 (+0)
Saving Throws Str +3, Con +3
Skills Perception +2
Senses passive Perception 12
Languages Common
Challenge 1 (200 XP)
ACTIONS
Multiattack. Sildar makes two melee attacks.
Longsword. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage.
Heavy Crossbow. Ranged Weapon Attack: +2 to hit, range 100 ft./400 ft., one target. Hit: 5 (1d10) piercing damage.
REACTIONS
Parry. When an attacker hits Sildar with a melee attack and Sildar can see the attacker, he can roll 1d6 and add the number rolled to his AC against the triggering attack, provided that he's wielding a melee weapon.
=== Skeleton | lmop | 62
Medium undead, lawful evil
Armor Class 13 (armor scraps)
Hit Points 13 (2d8 + 4)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 15 (+2) INT 6 (-2) WIS 8 (-1) CHA 5 (-3)
Damage Vulnerabilities bludgeoning
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 9
Languages understands languages it knew in life but can't speak
Challenge 1/4 (50 XP)
ACTIONS
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80 ft./320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Spectator | lmop | 62
Medium aberration, lawful neutral
Armor Class 14 (natural armor)
Hit Points 39 (6d8 + 12)
Speed 0 ft., fly 30 ft.
STR 8 (-1) DEX 14 (+2) CON 14 (+2) INT 13 (+1) WIS 14 (+2) CHA 11 (+0)
Skills Perception +6
Condition Immunities prone
Senses darkvision 120 ft., passive Perception 16
Languages Deep Speech, Undercommon
Challenge 3 (700 XP)
Hover. The spectator hovers as long as it is alive.
Telepathy. The spectator can communicate telepathically with any creature within 100 feet of it that can understand a language.
ACTIONS
Bite. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d4 - 1) piercing damage.
Eye Rays. The spectator uses two of the following eye rays. It can use each ray only once per turn. Each ray targets a creature the spectator can see within 90 feet of it.
  1. Confusion Ray. The target must succeed on a DC 13 Wisdom saving throw, or it can't take reactions until the end of its next turn. On its turn, the target can't move, and it uses its action to make a melee or ranged attack against a randomly determined creature within range. If the target can't attack, it does nothing on its turn.
  2. Paralyzing Ray. The target must succeed on a DC 13 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect early on a success.
  3. Fear Ray. The target must succeed on a DC 13 Wisdom saving throw or be frightened for 1 minute. The target can repeat the saving throw at the end of each of its turns, with disadvantage if the spectator is visible to the target, ending the effect early on a success.
  4. Wounding Ray. The target must make a DC 13 Constitution saving throw, taking 16 (3d10) necrotic damage on a failed save, or half as much damage on a successful one.
Create Food and Water. The spectator creates enough food and water to sustain itself for 24 hours.
REACTIONS
Spell Reflection. If the spectator makes a successful saving throw against a spell, or a spell misses it, the spectator can choose another creature within 30 feet of it that it can see. The spell affects the chosen creature instead of the spectator.
=== Stirge | lmop | 62
Tiny beast, unaligned
Armor Class 14 (natural armor)
Hit Points 2 (1d4)
Speed 10 ft., fly 40 ft.
STR 4 (-3) DEX 16 (+3) CON 11 (+0) INT 2 (-4) WIS 8 (-1) CHA 6 (-2)
Senses darkvision 60 ft., passive Perception 9
Languages —
Challenge 1/8 (25 XP)
ACTIONS
Blood Drain. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 5 (1d4 + 3) piercing damage, and the stirge attaches to the target. While attached, the stirge doesn't attack. Instead, at the start of each of the stirge's turns, the target loses 5 (1d4 + 3) hit points due to blood loss. The stirge can detach itself by spending 5 feet of its movement. It does so after it drains 10 hit points of blood from the target or the target dies. A creature, including the target, can use its action to detach the stirge.
=== Twig Blight | lmop | 63
Small plant, neutral evil
Armor Class 13 (natural armor)
Hit Points 4 (1d6 + 1)
Speed 20 ft.
STR 6 (-2) DEX 13 (+1) CON 12 (+1) INT 4 (-3) WIS 8 (-1) CHA 3 (-4)
Skills Stealth +3
Damage Vulnerabilities fire
Condition Immunities blinded, deafened
Senses blindsight 60 ft. (blind beyond this radius), passive Perception 9
Languages understands Common but doesn't speak
Challenge 1/8 (25 XP)
False Appearance. The blight resembles a dead shrub. While it remains motionless among vegetation, it can hide without being out of sight.
ACTIONS
Claws. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d4 + 1) piercing damage.
=== Wolf | lmop | 63
Medium beast, unaligned
Armor Class 13 (natural armor)
Hit Points 11 (2d8 + 2)
Speed 40 ft.
STR 12 (+1) DEX 15 (+2) CON 12 (+1) INT 3 (-4) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3, Stealth +4
Senses passive Perception 13
Languages —
Challenge 1/4 (50 XP)
Keen Hearing and Smell. The wolf has advantage on Wisdom (Perception) checks that rely on hearing or smell.
Pack Tactics. The wolf has advantage on an attack roll against a creature if at least one of the wolf's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.
=== Young Green Dragon | lmop | 63
Large dragon, lawful evil
Armor Class 18 (natural armor)
Hit Points 136 (16d10 + 48)
Speed 40 ft., fly 60 ft., swim 40 ft.
STR 19 (+4) DEX 12 (+1) CON 17 (+3) INT 16 (+3) WIS 13 (+1) CHA 15 (+2)
Saving Throws Dex +4, Con +6, Wis +4, Cha +5
Skills Deception +5, Perception +7, Stealth +4
Damage Immunities poison
Condition Immunities poisoned
Senses blindsight 30 ft., darkvision 120 ft., passive Perception 17
Languages Common, Draconic
Challenge 8 (3,900 XP)
Amphibious. The dragon can breathe air and water.
ACTIONS
Multiattack. The dragon makes three attacks, one with its bite and two with its claws.
Bite. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 15 (2d10 + 4) piercing damage plus 7 (2d6) poison damage.
Claw. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.
Poison Breath (Recharge 5-6). The dragon breathes poisonous gas in a 30-foot cone. Each creature in the cone must make a DC 16 Constitution saving throw, taking 42 (12d6) poison damage on a failed save, or half as much damage on a successful one.
=== Zombie | lmop | 63
Medium undead, neutral evil
Armor Class 8
Hit Points 22 (3d8 + 9)
Speed 20 ft.
STR 13 (+1) DEX 6 (-2) CON 16 (+3) INT 3 (-4) WIS 6 (-2) CHA 5 (-3)
Saving Throws Wis +0
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 8
Languages understands the languages it knew in life but can't speak
Challenge 1/4 (50 XP)
Undead Fortitude. If damage reduces the zombie to 0 hit points, it can make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Slam. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage.
"""
RAWS = [RAW_LMOP]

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
        expected += titles
    if PROBLEMS:
        for p in PROBLEMS:
            print("PROBLEM", p)
        raise SystemExit(f"{len(PROBLEMS)} problems; not writing")
    if os.environ.get("MMDIFF") == "1":
        for n, (pg, diffs) in mm_differences(entries).items():
            print(f"== {n} (MM p{pg})", "IDENTICAL" if not diffs else "")
            for d in diffs:
                print("   ", d)
    # catalog collisions with the Monster Manual units (see RENAME above)
    if set(RENAME) != set(MM_DIFFERS):
        raise SystemExit("RENAME must cover exactly MM_DIFFERS")
    entries = [e for e in entries if e["name"] not in MM_SAME]
    for e in entries:
        if e["name"] in RENAME:
            e["aliases"] = [a for a in RENAME_ALIASES.get(e["name"], []) if a not in e["aliases"]] + e["aliases"]
            e["name"] = RENAME[e["name"]]
    expected = [RENAME.get(t, t) for t in expected if t not in MM_SAME]
    print(f"dropped {len(MM_SAME)} blocks equal to the Monster Manual; renamed {len(RENAME)}")
    common.write_unit(CATEGORY, UNIT, list(BOOKS.values()), expected, entries)


if __name__ == "__main__":
    main()
