"""Extractor for unit monsters-lmop (Lost Mine of Phandelver, Appendix B 'Monster Descriptions', PDF pp 56-63).

The text layer for these two-column stat-block pages is scrambled (broken columns, OCR noise such as
'ld6' and '2lj2'), so every stat block was transcribed from the rendered page image
raw/_img/lost-mine-of-phandelver-p<N>.png into RAW below, one line per stat line or action/trait.
Numbers are parsed from RAW by the functions in this file and checked (ability modifiers vs scores).
Prose comes from summaries/monsters-lmop.json (own words; missing prose raises).
Writes data/monsters/monsters-lmop.json.

Dedup policy: 22 of the 27 appendix blocks reprint Monster Manual stat blocks under the same name
(SKIP below). They are transcribed and census-checked but NOT emitted, so data/monsters keeps one
canonical entry per name. The MM entries may gain an `also` pointer to the LMoP page (owned by the
MM units, not this file): Bugbear p56, Commoner p56, Cultist p56, Doppelganger p56, Flameskull p57,
Ghoul p58, Giant Spider p58, Goblin p58, Grick p58, Hobgoblin p59, Nothic p60, Ochre Jelly p60,
Ogre p60, Orc p61, Owlbear p61, Skeleton p62, Spectator p62, Stirge p62, Twig Blight p63,
Wolf p63, Young Green Dragon p63, Zombie p63.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import write_unit, load_summaries

BOOK = "lost-mine-of-phandelver"
UNIT = "monsters-lmop"
CATEGORY = "monsters"
# 'Armor Class' lines in the text layer of PDF pp 56-63: 4+2+4+3+3+4+3+4. Pages 10, 34, 52-54, 64 mention
# armor class in prose only and carry no stat block.
CENSUS_AC = 27
# Same-name Monster Manual reprints: transcribed and census-checked, but skipped (see docstring).
SKIP = frozenset({
    "Bugbear", "Commoner", "Cultist", "Doppelganger", "Flameskull", "Ghoul",
    "Giant Spider", "Goblin", "Grick", "Hobgoblin", "Nothic", "Ochre Jelly",
    "Ogre", "Orc", "Owlbear", "Skeleton", "Spectator", "Stirge", "Twig Blight",
    "Wolf", "Young Green Dragon", "Zombie",
})
PAGES = range(56, 64)

ABBR = {"Strength": "str", "Dexterity": "dex", "Constitution": "con",
        "Intelligence": "int", "Wisdom": "wis", "Charisma": "cha"}
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills",
             "Damage Vulnerabilities", "Damage Resistances", "Damage Immunities",
             "Condition Immunities", "Senses", "Languages", "Challenge")
KIND_RE = re.compile(r"(Tiny|Small|Medium|Large|Huge|Gargantuan) (\w+)(?: \(([^)]+)\))?")
ITEM_RE = re.compile(r"^([A-Z][A-Za-z' \-]*?(?: \([^)]*\))?)\. (.*)$")
RECHARGE_RE = re.compile(r"^(.*?) \(Recharge (\d-\d|\d)\)$")
ATTACK_RE = re.compile(r"(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack: ([+-]\d+) to hit, ")
SAVE_RE = re.compile(r"DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw")
CASTER_RE = re.compile(r"is an? (\d)(?:st|nd|rd|th)-level spellcaster that uses (\w+) as (?:its|his|her) "
                       r"spellcasting ability \(spell save DC (\d+); \+(\d+) to hit")
SLOT_RE = re.compile(r"(\d)(?:st|nd|rd|th) level \((\d+) slots?\): (.*)$")

RAW = """
=== Bugbear | 56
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
=== Commoner | 56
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
=== Cultist | 56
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
=== Doppelganger | 56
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
=== Evil Mage | 57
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
Spellcasting. The mage is a 4th-level spellcaster that uses Intelligence as its spellcasting ability (spell save DC 13; +5 to hit with spell attacks). The mage knows the following spells from the wizard's spell list: Cantrips (at will): light, mage hand, shocking grasp; 1st level (4 slots): charm person, magic missile; 2nd level (3 slots): hold person, misty step.
ACTIONS
Quarterstaff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 3 (1d8 - 1) bludgeoning damage.
=== Flameskull | 57
Tiny undead, neutral evil
Armor Class 13
Hit Points 40 (9d4 + 18)
Speed 0 ft., fly 40 ft.
STR 1 (-5) DEX 17 (+3) CON 14 (+2) INT 16 (+3) WIS 10 (+0) CHA 11 (+0)
Skills Arcana +5, Perception +2
Damage Resistances lightning; necrotic; piercing
Damage Immunities cold; fire; poison
Condition Immunities charmed, frightened, paralyzed, poisoned
Senses darkvision 60 ft., passive Perception 12
Languages Common
Challenge 4 (1,100 XP)
Illumination. The flameskull sheds either dim light in a 15-foot radius, or bright light in a 15-foot radius and dim light for an additional 15 feet. It can switch between the options as an action.
Magic Resistance. The flameskull has advantage on saving throws against spells and other magical effects.
Rejuvenation. If the flameskull is destroyed, it regains all its hit points in 1 hour unless holy water is sprinkled on its remains or a dispel magic or remove curse spell is cast on them.
Spellcasting. The flameskull is a 5th-level spellcaster that uses Intelligence as its spellcasting ability (spell save DC 13; +5 to hit with spell attacks). It needs only verbal components to cast its spells. The flameskull knows the following spells from the wizard's spell list: Cantrip (at will): mage hand; 1st level (3 slots): magic missile, shield; 2nd level (2 slots): blur, flaming sphere; 3rd level (1 slot): fireball.
ACTIONS
Multiattack. The flameskull makes two attacks with its Fire Ray.
Fire Ray. Ranged Spell Attack: +5 to hit, range 30 ft., one target. Hit: 10 (3d6) fire damage.
=== Ghoul | 58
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
=== Giant Spider | 58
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
=== Goblin | 58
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
=== Grick | 58
Medium monstrosity, neutral
Armor Class 14 (natural armor)
Hit Points 27 (6d8)
Speed 30 ft., climb 30 ft.
STR 14 (+2) DEX 14 (+2) CON 11 (+0) INT 3 (-4) WIS 14 (+2) CHA 5 (-3)
Damage Resistances bludgeoning, piercing, and slashing damage from nonmagical weapons;
Senses darkvision 60 ft., passive Perception 12
Languages —
Challenge 2 (450 XP)
Stone Camouflage. The grick has advantage on Dexterity (Stealth) checks made to hide in rocky terrain.
ACTIONS
Multiattack. The grick makes one attack with its tentacles. If that attack hits, the grick can make one beak attack against the same target.
Tentacles. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) slashing damage.
Beak. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Hobgoblin | 59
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
=== Mormesk the Wraith | 59
Medium undead, neutral evil
Armor Class 13
Hit Points 45 (6d8 + 18)
Speed 0 ft., fly 60 ft.
STR 6 (-2) DEX 16 (+3) CON 16 (+3) INT 12 (+1) WIS 14 (+2) CHA 15 (+2)
Damage Resistances acid; cold; fire; lightning; thunder; bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered
Damage Immunities necrotic; poison
Condition Immunities charmed, grappled, paralyzed, petrified, poisoned, prone, restrained
Senses darkvision 60 ft., passive Perception 12
Languages Common, Infernal
Challenge 3 (700 XP)
Incorporeal Movement. The wraith can move through an object or another creature, but can't stop there.
Sunlight Sensitivity. While in sunlight, the wraith has disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight.
ACTIONS
Life Drain. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 16 (3d8 + 3) necrotic damage, and the target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. If this attack reduces the target's hit point maximum to 0, the target dies. This reduction to the target's hit point maximum lasts until the target finishes a long rest.
=== Nezznar the Black Spider | 59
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
Innate Spellcasting. Nezznar can innately cast the following spells, requiring no material components: at will: dancing lights; 1/day each: darkness, faerie fire (save DC 12).
Spellcasting. Nezznar is a 4th-level spellcaster that uses Intelligence as his spellcasting ability (spell save DC 13; +5 to hit with spell attacks). Nezznar has the following spells prepared from the wizard's spell list: Cantrips (at will): mage hand, ray of frost, shocking grasp; 1st level (4 slots): mage armor, magic missile, shield; 2nd level (3 slots): invisibility, suggestion.
ACTIONS
Spider Staff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage plus 3 (1d6) poison damage.
=== Nothic | 60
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
=== Ochre Jelly | 60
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
=== Ogre | 60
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
=== Orc | 61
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
=== Owlbear | 61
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
=== Redbrand Ruffian | 61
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
=== Sildar Hallwinter | 61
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
=== Skeleton | 62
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
=== Spectator | 62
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
Telepathy. The spectator can communicate telepathically with any creature within 100 feet of it that can understand a language.
Hover. The spectator hovers as long as it is alive.
ACTIONS
Bite. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d4 - 1) piercing damage.
Eye Rays. The spectator uses two of the following eye rays. It can use each ray only once per turn. Each ray targets a creature the spectator can see within 90 feet of it. Confusion Ray. The target must succeed on a DC 13 Wisdom saving throw, or it can't take reactions until the end of its next turn. On its turn, the target can't move, and it uses its action to make a melee or ranged attack against a randomly determined creature within range. If the target can't attack, it does nothing on its turn. Paralyzing Ray. The target must succeed on a DC 13 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect early on a success. Fear Ray. The target must succeed on a DC 13 Wisdom saving throw or be frightened for 1 minute. The target can repeat the saving throw at the end of each of its turns, with disadvantage if the spectator is visible to the target, ending the effect early on a success. Wounding Ray. The target must make a DC 13 Constitution saving throw, taking 16 (3d10) necrotic damage on a failed save, or half as much damage on a successful one.
Create Food and Water. The spectator creates enough food and water to sustain itself for 24 hours.
REACTIONS
Spell Reflection. If the spectator makes a successful saving throw against a spell, or a spell misses it, the spectator can choose another creature within 30 feet of it that it can see. The spell affects the chosen creature instead of the spectator.
=== Stirge | 62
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
=== Twig Blight | 63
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
False Appearance. While the blight remains motionless among vegetation, it can hide without being out of sight.
ACTIONS
Claws. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d4 + 1) piercing damage.
=== Wolf | 63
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
=== Young Green Dragon | 63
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
=== Zombie | 63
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


def split_blocks():
    """Splits RAW into blocks {name, page, lines}; each '=== Name | page' line starts a block."""
    out = []
    for raw_line in RAW.splitlines():
        line = raw_line.rstrip()
        if not line:
            continue
        if line.startswith("=== "):
            name, page = line[4:].rsplit(" | ", 1)
            out.append({"name": name.strip(), "page": int(page), "lines": []})
        else:
            if not out:
                raise ValueError(f"text before first block header: {line!r}")
            out[-1]["lines"].append(line)
    return out


def parse_kind(line, name):
    """'Medium humanoid (goblinoid), chaotic evil' -> (size, type, tags, alignment)."""
    kind_part, align = line.rsplit(", ", 1)
    m = KIND_RE.fullmatch(kind_part)
    if not m:
        raise ValueError(f"{name}: unparsed size/type line {line!r}")
    tags = [t.strip() for t in m.group(3).split(",")] if m.group(3) else []
    return m.group(1).lower(), m.group(2).lower(), tags, align


def parse_ac(s, name):
    m = re.fullmatch(r"(\d+)(?: \((.+)\))?", s)
    if not m:
        raise ValueError(f"{name}: unparsed Armor Class {s!r}")
    ac = {"value": int(m.group(1))}
    if m.group(2):
        ac["note"] = m.group(2)
    return ac


def parse_hp(s, name):
    m = re.fullmatch(r"(\d+) \(([^)]+)\)", s)
    if not m:
        raise ValueError(f"{name}: unparsed Hit Points {s!r}")
    return {"average": int(m.group(1)), "dice": m.group(2).replace(" ", "")}


def parse_speed(s, name):
    out = {}
    for i, part in enumerate(s.split(", ")):
        m = re.fullmatch(r"(?:(fly|swim|climb|burrow) )?(\d+) ft\.", part)
        if not m:
            raise ValueError(f"{name}: unparsed speed part {part!r}")
        kind = m.group(1) or ("walk" if i == 0 else None)
        if kind is None:
            raise ValueError(f"{name}: speed part without a kind {part!r}")
        out[kind] = int(m.group(2))
    return out


def parse_abilities(s, name):
    found = re.findall(r"(STR|DEX|CON|INT|WIS|CHA) (\d+) \(([+-]\d+)\)", s)
    if [f[0] for f in found] != ["STR", "DEX", "CON", "INT", "WIS", "CHA"]:
        raise ValueError(f"{name}: ability line incomplete: {s!r}")
    out = {}
    for ab, score, mod in found:
        score, mod = int(score), int(mod)
        if (score - 10) // 2 != mod:
            raise ValueError(f"{name}: {ab} {score} does not match modifier {mod}")
        out[ab.lower()] = score
    return out


def parse_mod_list(s, name):
    """'Int +5, Wis +3' -> {'int': 5, 'wis': 3}; saving-throw abbreviations are first three letters."""
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z]+) \+(\d+)", part)
        if not m:
            raise ValueError(f"{name}: unparsed modifier {part!r}")
        out[m.group(1)[:3].lower()] = int(m.group(2))
    return out


def parse_skills(s, name):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z]+) \+(\d+)", part)
        if not m:
            raise ValueError(f"{name}: unparsed skill {part!r}")
        out[m.group(1)] = int(m.group(2))
    return out


def split_items(s):
    """Damage and condition lists: ';' separates items when present (items may contain commas), else ', '."""
    parts = s.split(";") if ";" in s else s.split(", ")
    return [p.strip() for p in parts if p.strip()]


def parse_senses(s, name):
    m = re.search(r"(?:^|, )passive Perception (\d+)$", s)
    if not m:
        raise ValueError(f"{name}: no passive Perception in {s!r}")
    rest = s[: m.start()]
    return ([p.strip() for p in rest.split(", ")] if rest else []), int(m.group(1))


def parse_languages(s):
    if s == "—":
        return []
    return [p.strip() for p in s.split(", ")]


def parse_challenge(s, name):
    m = re.fullmatch(r"(\d+|\d+/\d+) \(([\d,]+) XP\)", s)
    if not m:
        raise ValueError(f"{name}: unparsed Challenge {s!r}")
    return m.group(1), int(m.group(2).replace(",", ""))


def split_recharge(name):
    m = RECHARGE_RE.match(name)
    if m:
        return m.group(1), m.group(2)
    return name, None


def parse_attack(text, name):
    """Attack with damage from the first 'Hit:' clause only (before ' or ', ', and ' or a sentence end).
    Returns None for actions without a damaging attack roll."""
    m = ATTACK_RE.search(text)
    if not m:
        return None
    head, _, hit = text.partition("Hit: ")
    seg = re.split(r" or |, and |\. ", hit)[0] if hit else ""
    dmg = [{"dice": d.replace(" ", ""), "type": t.lower()}
           for _, d, t in re.findall(r"(\d+) \(([^)]+)\) (\w+) damage", seg)]
    if not dmg:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    atk = {"kind": kind, "toHit": int(m.group(3))}
    mr = re.search(r"reach (\d+) ft\.", head)
    if mr:
        atk["reach"] = f"{mr.group(1)} ft."
    mg = re.search(r"range (\d+) ft\.(?:/(\d+) ft\.)?", head)
    if mg:
        atk["range"] = f"{mg.group(1)}/{mg.group(2)} ft." if mg.group(2) else f"{mg.group(1)} ft."
    atk["damage"] = dmg
    return atk


def parse_save(text):
    """The single DC save in an action; None when there is none or several (multi-ray actions)."""
    found = SAVE_RE.findall(text)
    if len(found) != 1:
        return None
    dc, ability = found[0]
    return {"ability": ABBR[ability], "dc": int(dc)}


def spell_name(s):
    return " ".join(w if w in ("of", "the") else w.capitalize() for w in s.split())


def parse_spellcasting(text, name):
    m = CASTER_RE.search(text)
    if not m:
        raise ValueError(f"{name}: Spellcasting trait without caster line")
    level, ability, dc, bonus = m.groups()
    sc = {"ability": ABBR[ability], "dc": int(dc), "attackBonus": int(bonus),
          "casterLevel": int(level), "atWill": [], "bySlotLevel": {}}
    spell_part = text.split("spell list: ", 1)[1].rstrip(".")
    for piece in spell_part.split("; "):
        if piece.startswith("Cantrip"):
            sc["atWill"] = [spell_name(s) for s in piece.split(": ", 1)[1].split(", ")]
            continue
        ms = SLOT_RE.fullmatch(piece)
        if not ms:
            raise ValueError(f"{name}: unparsed spell list piece {piece!r}")
        sc["bySlotLevel"][ms.group(1)] = {"slots": int(ms.group(2)),
                                          "spells": [spell_name(s) for s in ms.group(3).split(", ")]}
    if not sc["bySlotLevel"]:
        raise ValueError(f"{name}: no leveled spells parsed")
    return sc


def prose(summ, group, item, name):
    try:
        return summ[group][item]
    except KeyError:
        raise KeyError(f"summaries/{UNIT}.json: missing {group} text for {name} / {item}")


def parse_block(block, summaries):
    name, page, lines = block["name"], block["page"], block["lines"]
    summ = summaries.get(name)
    if summ is None:
        raise KeyError(f"summaries/{UNIT}.json: no entry for {name}")
    size, typ, tags, align = parse_kind(lines[0], name)
    stat, groups = {}, {"traits": [], "actions": [], "reactions": []}
    section = "traits"
    for line in lines[1:]:
        if line == "ACTIONS":
            section = "actions"
            continue
        if line == "REACTIONS":
            section = "reactions"
            continue
        key = next((k for k in STAT_KEYS if line.startswith(k + " ")), None)
        if key is not None:
            if key in stat:
                raise ValueError(f"{name}: duplicate stat line {key}")
            # The STR line carries all six scores; keep its prefix for parse_abilities.
            stat[key] = line if key == "STR" else line[len(key) + 1:]
            continue
        m = ITEM_RE.match(line)
        if not m:
            raise ValueError(f"{name}: unparsed line {line!r}")
        groups[section].append((m.group(1), m.group(2)))
    for required in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages", "Challenge"):
        if required not in stat:
            raise ValueError(f"{name}: missing stat line {required}")

    cr, xp = parse_challenge(stat["Challenge"], name)
    senses, pp = parse_senses(stat["Senses"], name)
    entry = {
        "name": name, "aliases": [], "size": size, "type": typ, "tags": tags, "alignment": align,
        "ac": parse_ac(stat["Armor Class"], name), "hp": parse_hp(stat["Hit Points"], name),
        "speed": parse_speed(stat["Speed"], name), "abilities": parse_abilities(stat["STR"], name),
        "saves": parse_mod_list(stat["Saving Throws"], name) if "Saving Throws" in stat else {},
        "skills": parse_skills(stat["Skills"], name) if "Skills" in stat else {},
        "vulnerabilities": split_items(stat.get("Damage Vulnerabilities", "")),
        "resistances": split_items(stat.get("Damage Resistances", "")),
        "immunities": split_items(stat.get("Damage Immunities", "")),
        "conditionImmunities": split_items(stat.get("Condition Immunities", "")),
        "senses": senses, "passivePerception": pp, "languages": parse_languages(stat["Languages"]),
        "cr": cr, "xp": xp, "source": {"book": BOOK, "page": page},
    }
    entry["traits"] = []
    spellcasting = None
    for item, text in groups["traits"]:
        entry["traits"].append({"name": item, "text": prose(summ, "traits", item, name)})
        if item == "Spellcasting":
            spellcasting = parse_spellcasting(text, name)
    entry["actions"] = []
    for raw_name, text in groups["actions"]:
        item, rech = split_recharge(raw_name)
        d = {"name": item, "text": prose(summ, "actions", item, name)}
        atk = parse_attack(text, name)
        if atk:
            d["attack"] = atk
        sv = parse_save(text)
        if sv:
            d["save"] = sv
        if rech:
            d["recharge"] = rech
        entry["actions"].append(d)
    entry["reactions"] = []
    for raw_name, text in groups["reactions"]:
        item, rech = split_recharge(raw_name)
        d = {"name": item, "text": prose(summ, "reactions", item, name)}
        sv = parse_save(text)
        if sv:
            d["save"] = sv
        if rech:
            d["recharge"] = rech
        entry["reactions"].append(d)
    if spellcasting:
        entry["spellcasting"] = spellcasting
    entry["summary"] = summ["summary"] if "summary" in summ else prose({"summary": None}, "x", "x", name) if False else _summary(summ, name)
    return entry


def _summary(summ, name):
    if "summary" not in summ:
        raise KeyError(f"summaries/{UNIT}.json: no summary for {name}")
    return summ["summary"]


def main():
    blocks = split_blocks()
    if len(blocks) != CENSUS_AC:
        raise SystemExit(f"parsed {len(blocks)} stat blocks; text-layer census expects {CENSUS_AC}")
    names = [b["name"] for b in blocks]
    if len(set(names)) != len(names):
        raise SystemExit("duplicate stat block names in RAW")
    summaries = load_summaries(UNIT)
    kept = [b for b in blocks if b["name"] not in SKIP]
    skipped = sorted(set(names) - {b["name"] for b in kept})
    print(f"skipped {len(skipped)} same-name MM reprints: {', '.join(skipped)}")
    entries = [parse_block(b, summaries) for b in kept]
    expected = [b["name"] for b in kept]
    write_unit(CATEGORY, UNIT, [BOOK], expected, entries)
    print(f"stat blocks: {len(entries)}; pages {min(PAGES)}-{max(PAGES)}")


if __name__ == "__main__":
    main()
