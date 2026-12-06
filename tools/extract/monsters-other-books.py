"""Extractor for unit monsters-other-books: every creature stat block in the Dungeon Master's Guide, Xanathar's
Guide to Everything, Tasha's Cauldron of Everything, The Tortle Package, the Player's Handbook (appendix D) and
Wayfinder's Guide to Eberron. Guildmasters' Guide to Ravnica is a separate unit (monsters-ravnica).
Sword Coast Adventurer's Guide, Elemental Evil Player's Companion and Ancestral Weapons contain no stat block
(checked on full-page contact sheets, see notes/monsters-other-books.md).

The text layers of these books are unreliable (OCR noise in the PHB/DMG, scrambled ability rows in Tasha's,
a font-encoded cipher in the Tortle Package, dropped labels in Wayfinder's), so every stat block was
transcribed from rendered page images (raw/_img/) into the RAW_* strings below: one line per stat line, trait
or action; spell lists continue on lines indented by two spaces. '@' lines are extractor directives, not book
text:
  @base spell=N [ac=..] [hp=..]   summon-spell spirit (Tasha's ch. 3): store AC/HP at the spell's base level N;
                                  hp= picks one printed form value where the block prints several
  @class <class>=<lvl> pb=<n> hp=<n> [ac=<n>] [intmod=0]   class companion: store AC/HP at the class level where
                                  the feature is gained (checked against the printed formula); intmod=0 marks a
                                  block whose hit points add "your Intelligence modifier": the stored number
                                  leaves that term out (adds 0), and the Scaling Statistics trait says so.
                                  Saves/skills printed "+N plus PB" / "+N plus PB x 2" and passive Perception
                                  "10 + (PB x 2)" are stored with the @class pb.
  @speed k=v; ...                 speeds of blocks whose Speed line has form-only modes ('fly (Air only)')
  @pb N                           printed proficiency bonus of a block without a challenge rating
  @nochallenge                    the block prints no Challenge line
  @skip <reason>                  block transcribed but not stored (a required number cannot be fixed)
Numbers are parsed from RAW and checked with the monster-manual formula checks (CR/XP, hit dice, saves, skills,
passive Perception, to-hit, save DCs, spell DC/attack). Own-words text comes from
summaries/monsters-other-books.json. PHB appendix D blocks whose printed stats equal the Monster Manual's are
parsed and checked but not stored (PHB_SAME_AS_MM); the others are stored with the alias
"<name> (Player's Handbook)".
`expected` = each book's own list: stat-block titles in the text layer, Tasha's "<X> stat block" references,
the PHB index's "See creature statistics" headwords. The script also prints an independent census per book
('Armor Class' lines and 'Size type' lines in the text layer of the stat-block pages).
Writes data/monsters/monsters-other-books.json. Run: python3 tools/extract/monsters-other-books.py
"""
import glob
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

UNIT = "monsters-other-books"
CATEGORY = "monsters"
DMG, XGTE, TCE, TORTLE, PHB, WGTE = ("dungeon-master-s-guide", "xanathar-s-guide-to-everything",
                                     "tasha-s-cauldron-of-everything", "the-tortle-package",
                                     "player-s-handbook", "wayfinders-guide-to-eberron")
BOOKS = [DMG, XGTE, TCE, TORTLE, PHB, WGTE]
BOOK_LABEL = {PHB: "Player's Handbook"}
# stat-block pages (1-based PDF pages) and the independent text-layer census on them:
# (pages, 'Armor Class' lines, 'Size type' lines, blocks counted on the page images)
CENSUS = {
    DMG: ([63, 164, 169], 3, 3, 3),
    XGTE: ([170], 1, 1, 1),
    TCE: ([20, 23, 30, 41, 62, 110, 111, 112, 113, 114, 115, 133, 168], 18, 18, 18),
    TORTLE: ([21, 22, 23], 5, 5, 5),
    PHB: (list(range(305, 313)), 29, 27, 31),   # the PHB text layer lost 2 AC lines and 4 type lines (OCR)
    WGTE: ([81], 0, 1, 1),                      # Wayfinder's text layer drops the 'Armor Class' labels
}
# PHB appendix D blocks whose printed numbers, traits and actions match the Monster Manual block (checked
# against the MM page images; see the notes for the list of extraction defects found in the MM units)
# Catalog collisions (2026-12-06): src/engine/data.ts indexes every monster file by normalized name (+ aliases);
# the first file in sorted order wins and a later entry with a taken primary name is dropped as a duplicate.
# - SAME_AS_MTOF: the Tortle Package blocks reprinted with the same statistics in Mordenkainen's Tome of Foes
#   (monsters-mtof, p243; compared field by field incl. spell lists). Not stored; their names leave `expected`.
# - PHB blocks that differ from the Monster Manual are stored under the primary name "<name> (Player's Handbook)"
#   (the book names no individual), which replaces the printed title in `expected`, so the plain name stays the
#   Monster Manual's (monsters-mm-* sort first) and the PHB variant is reachable.
SAME_AS_MTOF = {"Tortle", "Tortle Druid"}
PHB_SAME_AS_MM = {"Bat", "Black Bear", "Brown Bear", "Cat", "Dire Wolf", "Frog", "Giant Spider", "Hawk (Falcon)",
                  "Imp", "Lion", "Mastiff", "Panther", "Poisonous Snake", "Quasit", "Rat", "Raven", "Reef Shark",
                  "Riding Horse", "Skeleton", "Sprite", "Warhorse", "Wolf", "Zombie"}
# kept (printed differences from the Monster Manual block): Boar (Relentless works differently), Constrictor
# Snake and Crocodile (grapples print no escape DC), Giant Eagle (languages), Mule (Sure-Footed), Owl (Keen Sight
# instead of Keen Hearing and Sight), Pseudodragon (Sting's sleep threshold), Tiger (no darkvision)
# stat-block titles as the text layer prints them -> name
TITLE_FIX = {"MIGHTY SERVANT OF LEUK-0": "Mighty Servant of Leuk-o",
             "CLAWFOOT LAWFOOT R RAPTOR APTOR": "Clawfoot Raptor",
             "BLACKBEAR": "Black Bear", "GIANTEAGLE": "Giant Eagle", "~UASIT . .": "Quasit"}
TITLE_SUFFIX_FIX = {"Decapus": "Decapus"}  # the Tortle title run starts with cipher text
# titles the text layer lost, read on the page images
# (the PHB index line for the crocodile is garbled in the text layer, but appendix D's title for it is readable)
MANUAL_TITLES = {TCE: ["Celestial Spirit"]}   # p111 title merged into the running footer
# PHB index headwords as the OCR prints them -> stat-block name
PHB_INDEX_FIX = {"bear, bfack": "Black Bear", "bear, brown": "Brown Bear", "eat": "Cat", "Morse, riding": "Riding Horse",
                 "Iion": "Lion", "ral": "Rat", "shark, reef": "Reef Shark", "snake, constrictor": "Constrictor Snake",
                 "snake, poisonous": "Poisonous Snake", "spider, giant": "Giant Spider", "wolf, dire": "Dire Wolf",
                 "hawk": "Hawk (Falcon)"}
# index headwords with no stat block in appendix D (index error)
PHB_INDEX_NO_BLOCK = {"centipede, giant"}
# printed values that fail a formula check, each re-read on the page image (all in PHB blocks that the Monster
# Manual prints the same way, so they are checked but not stored)
ACCEPT = {
    "Bat": {"to-hit Bite +0"},
    "Black Bear": {"to-hit Bite +3", "to-hit Claws +3"},
    "Brown Bear": {"to-hit Bite +5", "to-hit Claws +5"},
    "Cat": {"to-hit Claws +0"},
    "Frog": {"CR 0 vs XP 0"},
    "Quasit": {"to-hit Claws (Bite in Beast Form) +4"},
    "Rat": {"to-hit Bite +0"},
    "Sprite": {"to-hit Longsword +2"},
    "Warhorse": {"to-hit Hooves +4"},
}

RAW_TCE = r"""
=== Aberrant Spirit | tasha-s-cauldron-of-everything | 110
Medium aberration
Armor Class 11 + the level of the spell (natural armor)
Hit Points 40 + 10 for each spell level above 4th
Speed 30 ft.; fly 30 ft. (hover) (Beholderkin only)
STR 16 (+3) DEX 10 (+0) CON 15 (+2) INT 16 (+3) WIS 10 (+0) CHA 6 (-2)
Damage Immunities psychic
Senses darkvision 60 ft., passive Perception 10
Languages Deep Speech, understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Regeneration (Slaad Only). The aberration regains 5 hit points at the start of its turn if it has at least 1 hit point.
Whispering Aura (Star Spawn Only). At the start of each of the aberration's turns, each creature within 5 feet of the aberration must succeed on a Wisdom saving throw against your spell save DC or take 2d6 psychic damage, provided that the aberration isn't incapacitated.
ACTIONS
Multiattack. The aberration makes a number of attacks equal to half this spell's level (rounded down).
Claws (Slaad Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d10 + 3 + the spell's level slashing damage. If the target is a creature, it can't regain hit points until the start of the aberration's next turn.
Eye Ray (Beholderkin Only). Ranged Spell Attack: your spell attack modifier to hit, range 150 ft., one creature. Hit: 1d8 + 3 + the spell's level psychic damage.
Psychic Slam (Star Spawn Only). Melee Spell Attack: your spell attack modifier to hit, reach 5 ft., one creature. Hit: 1d8 + 3 + the spell's level psychic damage.
@base spell=4 ac=15 hp=40
@speed walk=30; fly (Beholderkin only)=30; hover (Beholderkin only)=1
=== Bestial Spirit | tasha-s-cauldron-of-everything | 110
Small beast
Armor Class 11 + the level of the spell (natural armor)
Hit Points 20 (Air only) or 30 (Land and Water only) + 5 for each spell level above 2nd
Speed 30 ft.; climb 30 ft. (Land only); fly 60 ft. (Air only); swim 30 ft. (Water only)
STR 18 (+4) DEX 11 (+0) CON 16 (+3) INT 4 (-3) WIS 14 (+2) CHA 5 (-3)
Senses darkvision 60 ft., passive Perception 12
Languages understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Flyby (Air Only). The beast doesn't provoke opportunity attacks when it flies out of an enemy's reach.
Pack Tactics (Land and Water Only). The beast has advantage on an attack roll against a creature if at least one of the beast's allies is within 5 feet of the creature and the ally isn't incapacitated.
Water Breathing (Water Only). The beast can breathe only underwater.
ACTIONS
Multiattack. The beast makes a number of attacks equal to half this spell's level (rounded down).
Maul. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d8 + 4 + the spell's level piercing damage.
@base spell=2 ac=13 hp=30
@speed walk=30; climb (Land only)=30; fly (Air only)=60; swim (Water only)=30
=== Celestial Spirit | tasha-s-cauldron-of-everything | 111
Large celestial
Armor Class 11 + the level of the spell (natural armor) + 2 (Defender only)
Hit Points 40 + 10 for each spell level above 5th
Speed 30 ft., fly 40 ft.
STR 16 (+3) DEX 14 (+2) CON 16 (+3) INT 10 (+0) WIS 14 (+2) CHA 16 (+3)
Damage Resistances radiant
Condition Immunities charmed, frightened
Senses darkvision 60 ft., passive Perception 12
Languages Celestial, understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
ACTIONS
Multiattack. The celestial makes a number of attacks equal to half this spell's level (rounded down).
Radiant Bow (Avenger Only). Ranged Weapon Attack: your spell attack modifier to hit, range 150/600 ft., one target. Hit: 2d6 + 2 + the spell's level radiant damage.
Radiant Mace (Defender Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d10 + 3 + the spell's level radiant damage, and the celestial can choose itself or another creature it can see within 10 feet of the target. The chosen creature gains 1d10 temporary hit points.
Healing Touch (1/Day). The celestial touches another creature. The target magically regains hit points equal to 2d8 + the spell's level.
@base spell=5 ac=16 hp=40
@speed walk=30; fly=40
=== Construct Spirit | tasha-s-cauldron-of-everything | 112
Medium construct
Armor Class 13 + the level of the spell (natural armor)
Hit Points 40 + 15 for each spell level above 3rd
Speed 30 ft.
STR 18 (+4) DEX 10 (+0) CON 18 (+4) INT 14 (+2) WIS 11 (+0) CHA 5 (-3)
Damage Resistances poison
Condition Immunities charmed, exhaustion, frightened, incapacitated, paralyzed, petrified, poisoned
Senses darkvision 60 ft., passive Perception 10
Languages understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Heated Body (Metal Only). A creature that touches the construct or hits it with a melee attack while within 5 feet of it takes 1d10 fire damage.
Stony Lethargy (Stone Only). When a creature the construct can see starts its turn within 10 feet of the construct, the construct can force it to make a Wisdom saving throw against your spell save DC. On a failed save, the target can't use reactions and its speed is halved until the start of its next turn.
ACTIONS
Multiattack. The construct makes a number of attacks equal to half this spell's level (rounded down).
Slam. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d8 + 4 + the spell's level bludgeoning damage.
REACTIONS
Berserk Lashing (Clay Only). When the construct takes damage, it makes a slam attack against a random creature within 5 feet of it. If no creature is within reach, the construct moves up to half its speed toward an enemy it can see, without provoking opportunity attacks.
@base spell=4
@speed walk=30
=== Elemental Spirit | tasha-s-cauldron-of-everything | 112
Medium elemental
Armor Class 11 + the level of the spell (natural armor)
Hit Points 50 + 10 for each spell level above 4th
Speed 40 ft.; burrow 40 ft. (Earth only); fly 40 ft. (hover) (Air only); swim 40 ft. (Water only)
STR 18 (+4) DEX 15 (+2) CON 17 (+3) INT 4 (-3) WIS 10 (+0) CHA 16 (+3)
Damage Resistances acid (Water only); lightning and thunder (Air only); piercing and slashing (Earth only)
Damage Immunities poison; fire (Fire only)
Condition Immunities exhaustion, paralyzed, petrified, poisoned, unconscious
Senses darkvision 60 ft., passive Perception 10
Languages Primordial, understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Amorphous Form (Air, Fire, and Water Only). The elemental can move through a space as narrow as 1 inch wide without squeezing.
ACTIONS
Multiattack. The elemental makes a number of attacks equal to half this spell's level (rounded down).
Slam. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d10 + 4 + the spell's level bludgeoning damage (Air, Earth, and Water only) or fire damage (Fire only).
@base spell=4
@speed walk=40; burrow (Earth only)=40; fly (Air only)=40; hover (Air only)=1; swim (Water only)=40
=== Fey Spirit | tasha-s-cauldron-of-everything | 113
Small fey
Armor Class 12 + the level of the spell (natural armor)
Hit Points 30 + 10 for each spell level above 3rd
Speed 40 ft.
STR 13 (+1) DEX 16 (+3) CON 14 (+2) INT 14 (+2) WIS 11 (+0) CHA 16 (+3)
Condition Immunities charmed
Senses darkvision 60 ft., passive Perception 10
Languages Sylvan, understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
ACTIONS
Multiattack. The fey makes a number of attacks equal to half this spell's level (rounded down).
Shortsword. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d6 + 3 + the spell's level piercing damage + 1d6 force damage.
BONUS ACTIONS
Fey Step. The fey magically teleports up to 30 feet to an unoccupied space it can see. Then one of the following effects occurs, based on the fey's chosen mood: Fuming. The fey has advantage on the next attack roll it makes before the end of this turn. Mirthful. The fey can force one creature it can see within 10 feet of it to make a Wisdom saving throw against your spell save DC. Unless the save succeeds, the target is charmed by you and the fey for 1 minute or until the target takes any damage. Tricksy. The fey can fill a 5-foot cube within 5 feet of it with magical darkness, which lasts until the end of its next turn.
@base spell=3
@speed walk=40
=== Fiendish Spirit | tasha-s-cauldron-of-everything | 113
Large fiend
Armor Class 12 + the level of the spell (natural armor)
Hit Points 50 (Demon only) or 40 (Devil only) or 60 (Yugoloth only) + 15 for each spell level above 6th
Speed 40 ft.; climb 40 ft. (Demon only); fly 60 ft. (Devil only)
STR 13 (+1) DEX 16 (+3) CON 15 (+2) INT 10 (+0) WIS 10 (+0) CHA 16 (+3)
Damage Resistances fire
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 10
Languages Abyssal, Infernal, telepathy 60 ft.
Challenge —
Proficiency Bonus equals your bonus
Death Throes (Demon Only). When the fiend drops to 0 hit points or the spell ends, the fiend explodes, and each creature within 10 feet of it must make a Dexterity saving throw against your spell save DC. A creature takes 2d10 + this spell's level fire damage on a failed save, or half as much damage on a successful one.
Devil's Sight (Devil Only). Magical darkness doesn't impede the fiend's darkvision.
Magic Resistance. The fiend has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The fiend makes a number of attacks equal to half this spell's level (rounded down).
Bite (Demon Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d12 + 3 + the spell's level necrotic damage.
Claws (Yugoloth Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d8 + 3 + the spell's level slashing damage. Immediately after the attack hits or misses, the fiend can magically teleport up to 30 feet to an unoccupied space it can see.
Hurl Flame (Devil Only). Ranged Spell Attack: your spell attack modifier to hit, range 150 ft., one target. Hit: 2d6 + 3 + the spell's level fire damage. If the target is a flammable object that isn't being worn or carried, it also catches fire.
@base spell=6 hp=50
@speed walk=40; climb (Demon only)=40; fly (Devil only)=60
=== Shadow Spirit | tasha-s-cauldron-of-everything | 115
Medium monstrosity
Armor Class 11 + the level of the spell (natural armor)
Hit Points 35 + 15 for each spell level above 3rd
Speed 40 ft.
STR 13 (+1) DEX 16 (+3) CON 15 (+2) INT 4 (-3) WIS 10 (+0) CHA 16 (+3)
Damage Resistances necrotic
Condition Immunities frightened
Senses darkvision 120 ft., passive Perception 10
Languages understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Terror Frenzy (Fury Only). The spirit has advantage on attack rolls against frightened creatures.
Weight of Sorrow (Despair Only). Any creature, other than you, that starts its turn within 5 feet of the spirit has its speed reduced by 20 feet until the start of that creature's next turn.
ACTIONS
Multiattack. The spirit makes a number of attacks equal to half this spell's level (rounded down).
Chilling Rend. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d12 + 3 + the spell's level cold damage.
Dreadful Scream (1/Day). The spirit screams. Each creature within 30 feet of it must succeed on a Wisdom saving throw against your spell save DC or be frightened of the spirit for 1 minute. The frightened creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
BONUS ACTIONS
Shadow Stealth (Fear Only). While in dim light or darkness, the spirit takes the Hide action.
@base spell=3
@speed walk=40
=== Undead Spirit | tasha-s-cauldron-of-everything | 115
Medium undead
Armor Class 11 + the level of the spell (natural armor)
Hit Points 30 (Ghostly and Putrid only) or 20 (Skeletal only) + 10 for each spell level above 3rd
Speed 30 ft.; fly 40 ft. (hover) (Ghostly only)
STR 12 (+1) DEX 16 (+3) CON 15 (+2) INT 4 (-3) WIS 10 (+0) CHA 9 (-1)
Damage Immunities necrotic, poison
Condition Immunities exhaustion, frightened, paralyzed, poisoned
Senses darkvision 60 ft., passive Perception 10
Languages understands the languages you speak
Challenge —
Proficiency Bonus equals your bonus
Festering Aura (Putrid Only). Any creature, other than you, that starts its turn within 5 feet of the spirit must succeed on a Constitution saving throw against your spell save DC or be poisoned until the start of its next turn.
Incorporeal Passage (Ghostly Only). The spirit can move through other creatures and objects as if they were difficult terrain. If it ends its turn inside an object, it is shunted to the nearest unoccupied space and takes 1d10 force damage for every 5 feet traveled.
ACTIONS
Multiattack. The spirit makes a number of attacks equal to half this spell's level (rounded down).
Deathly Touch (Ghostly Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one creature. Hit: 1d8 + 3 + the spell's level necrotic damage, and the creature must succeed on a Wisdom saving throw against your spell save DC or be frightened of the undead until the end of the target's next turn.
Grave Bolt (Skeletal Only). Ranged Spell Attack: your spell attack modifier to hit, range 150 ft., one target. Hit: 2d4 + 3 + the spell's level necrotic damage.
Rotting Claw (Putrid Only). Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d6 + 3 + the spell's level slashing damage. If the target is poisoned, it must succeed on a Constitution saving throw against your spell save DC or be paralyzed until the end of its next turn.
@base spell=3 hp=30
@speed walk=30; fly (Ghostly only)=40; hover (Ghostly only)=1
=== Steel Defender | tasha-s-cauldron-of-everything | 20
Medium construct
Armor Class 15 (natural armor)
Hit Points 2 + your Intelligence modifier + five times your artificer level (the defender has a number of Hit Dice [d8s] equal to your artificer level)
Speed 40 ft.
STR 14 (+2) DEX 12 (+1) CON 14 (+2) INT 4 (-3) WIS 10 (+0) CHA 6 (-2)
Saving Throws Dex +1 plus PB, Con +2 plus PB
Skills Athletics +2 plus PB, Perception +0 plus PB x 2
Damage Immunities poison
Condition Immunities charmed, exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 10 + (PB x 2)
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Vigilant. The defender can't be surprised.
ACTIONS
Force-Empowered Rend. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target you can see. Hit: 1d8 + PB force damage.
Repair (3/Day). The magical mechanisms inside the defender restore 2d8 + PB hit points to itself or to one construct or object within 5 feet of it.
REACTIONS
Deflect Attack. The defender imposes disadvantage on the attack roll of one creature it can see that is within 5 feet of it, provided the attack roll is against a creature other than the defender.
@class artificer=3 pb=2 hp=17 intmod=0
=== Homunculus Servant | tasha-s-cauldron-of-everything | 23
Tiny construct
Armor Class 13 (natural armor)
Hit Points 1 + your Intelligence modifier + your artificer level (the homunculus has a number of Hit Dice [d4s] equal to your artificer level)
Speed 20 ft., fly 30 ft.
STR 4 (-3) DEX 15 (+2) CON 12 (+1) INT 10 (+0) WIS 10 (+0) CHA 7 (-2)
Saving Throws Dex +2 plus PB
Skills Perception +0 plus PB x 2, Stealth +2 plus PB
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 10 + (PB x 2)
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Evasion. If the homunculus is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, it instead takes no damage if it succeeds on the saving throw, and only half damage if it fails. It can't use this trait if it's incapacitated.
ACTIONS
Force Strike. Ranged Weapon Attack: your spell attack modifier to hit, range 30 ft., one target you can see. Hit: 1d4 + PB force damage.
REACTIONS
Channel Magic. The homunculus delivers a spell you cast that has a range of touch. The homunculus must be within 120 feet of you.
@class artificer=2 pb=2 hp=3 intmod=0
=== Dancing Item | tasha-s-cauldron-of-everything | 30
Large or smaller construct
Armor Class 16 (natural armor)
Hit Points 10 + five times your bard level
Speed 30 ft., fly 30 ft. (hover)
STR 18 (+4) DEX 14 (+2) CON 16 (+3) INT 4 (-3) WIS 10 (+0) CHA 6 (-2)
Damage Immunities poison, psychic
Condition Immunities charmed, exhaustion, poisoned, frightened
Senses darkvision 60 ft., passive Perception 10
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Immutable Form. The item is immune to any spell or effect that would alter its form.
Irrepressible Dance. When any creature starts its turn within 10 feet of the item, the item can increase or decrease (your choice) the walking speed of that creature by 10 feet until the end of the turn, provided the item isn't incapacitated.
ACTIONS
Force-Empowered Slam. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target you can see. Hit: 1d10 + PB force damage.
@class bard=6 pb=3 hp=40
@speed walk=30; fly=30; hover=1
=== Wildfire Spirit | tasha-s-cauldron-of-everything | 41
Small elemental
Armor Class 13 (natural armor)
Hit Points 5 + five times your druid level
Speed 30 ft., fly 30 ft. (hover)
STR 10 (+0) DEX 14 (+2) CON 14 (+2) INT 13 (+1) WIS 15 (+2) CHA 11 (+0)
Damage Immunities fire
Condition Immunities charmed, frightened, grappled, prone, restrained
Senses darkvision 60 ft., passive Perception 12
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
ACTIONS
Flame Seed. Ranged Weapon Attack: your spell attack modifier to hit, range 60 ft., one target you can see. Hit: 1d6 + PB fire damage.
Fiery Teleportation. The spirit and each willing creature of your choice within 5 feet of it teleport up to 15 feet to unoccupied spaces you can see. Then each creature within 5 feet of the space that the spirit left must succeed on a Dexterity saving throw against your spell save DC or take 1d6 + PB fire damage.
@class druid=2 pb=2 hp=15
@speed walk=30; fly=30; hover=1
=== Beast of the Land | tasha-s-cauldron-of-everything | 62
Medium beast
Armor Class 13 + PB (natural armor)
Hit Points 5 + five times your ranger level (the beast has a number of Hit Dice [d8s] equal to your ranger level)
Speed 40 ft., climb 40 ft.
STR 14 (+2) DEX 14 (+2) CON 15 (+2) INT 8 (-1) WIS 14 (+2) CHA 11 (+0)
Senses darkvision 60 ft., passive Perception 12
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Charge. If the beast moves at least 20 feet straight toward a target and then hits it with a maul attack on the same turn, the target takes an extra 1d6 slashing damage. If the target is a creature, it must succeed on a Strength saving throw against your spell save DC or be knocked prone.
Primal Bond. You can add your proficiency bonus to any ability check or saving throw that the beast makes.
ACTIONS
Maul. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d8 + 2 + PB slashing damage.
@class ranger=3 pb=2 hp=20 ac=15
@speed walk=40; climb=40
=== Beast of the Sea | tasha-s-cauldron-of-everything | 62
Medium beast
Armor Class 13 + PB (natural armor)
Hit Points 5 + five times your ranger level (the beast has a number of Hit Dice [d8s] equal to your ranger level)
Speed 5 ft., swim 60 ft.
STR 14 (+2) DEX 14 (+2) CON 15 (+2) INT 8 (-1) WIS 14 (+2) CHA 11 (+0)
Senses darkvision 60 ft., passive Perception 12
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Amphibious. The beast can breathe both air and water.
Primal Bond. You can add your proficiency bonus to any ability check or saving throw that the beast makes.
ACTIONS
Binding Strike. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d6 + 2 + PB piercing or bludgeoning damage (your choice), and the target is grappled (escape DC equals your spell save DC). Until this grapple ends, the beast can't use this attack on another target.
@class ranger=3 pb=2 hp=20 ac=15
@speed walk=5; swim=60
=== Beast of the Sky | tasha-s-cauldron-of-everything | 62
Small beast
Armor Class 13 + PB (natural armor)
Hit Points 4 + four times your ranger level (the beast has a number of Hit Dice [d6s] equal to your ranger level)
Speed 10 ft., fly 60 ft.
STR 6 (-2) DEX 16 (+3) CON 13 (+1) INT 8 (-1) WIS 14 (+2) CHA 11 (+0)
Senses darkvision 60 ft., passive Perception 12
Languages understands the languages you speak
Challenge —
Proficiency Bonus (PB) equals your bonus
Flyby. The beast doesn't provoke opportunity attacks when it flies out of an enemy's reach.
Primal Bond. You can add your proficiency bonus to any ability check or saving throw that the beast makes.
ACTIONS
Shred. Melee Weapon Attack: your spell attack modifier to hit, reach 5 ft., one target. Hit: 1d4 + 3 + PB slashing damage.
@class ranger=3 pb=2 hp=16 ac=15
@speed walk=10; fly=60
=== Mighty Servant of Leuk-o | tasha-s-cauldron-of-everything | 133
Huge construct
Armor Class 22 (natural armor)
Hit Points 310 (27d12 + 135)
Speed 60 ft.
STR 30 (+10) DEX 14 (+2) CON 20 (+5) INT 1 (-5) WIS 14 (+2) CHA 10 (+0)
Saving Throws Wis +9, Cha +7
Skills Perception +9
Damage Resistances piercing, slashing
Damage Immunities acid, bludgeoning, cold, fire, lightning, necrotic, poison, psychic, radiant
Condition Immunities all conditions but invisible and prone
Senses blindsight 120 ft., passive Perception 19
Languages understands the languages of creatures attuned to it but can't speak
Challenge —
Proficiency Bonus +7
Immutable Existence. The servant is immune to any spell or effect that would alter its form or send it to another plane of existence.
Magic Resistant Construction. The servant has advantage on saving throws against spells and other magical effects, and spell attacks made against it have disadvantage.
Regeneration. The servant regains 10 hit points at the start of its turn. If it is reduced to 0 hit points, this trait doesn't function until an attuned creature spends 24 hours repairing the artifact or until the artifact is subjected to lightning damage.
Standing Leap. The servant's long jump is up to 50 feet and its high jump is up to 25 feet, with or without a running start.
Unusual Nature. The servant doesn't require air, food, drink, or sleep.
ACTIONS
Destructive Fist. Melee or Ranged Weapon Attack: +17 to hit, reach 10 ft. or range 120 ft., one target. Hit: 36 (4d12 + 10) force damage. If the target is an object, it takes triple damage.
Crushing Leap. If the servant jumps at least 25 feet as part of its movement, it can then use this action to land on its feet in a space that contains one or more other creatures. Each of those creatures is pushed to an unoccupied space within 5 feet of the servant and must make a DC 25 Dexterity saving throw. On a failed save, a creature takes 26 (4d12) bludgeoning damage and is knocked prone. On a successful save, a creature takes half as much damage and isn't knocked prone.
@pb 7
=== Juvenile Mimic | tasha-s-cauldron-of-everything | 168
Tiny monstrosity (shapechanger)
Armor Class 11
Hit Points 7 (2d4 + 2)
Speed 10 ft., climb 10 ft.
STR 1 (-5) DEX 12 (+1) CON 13 (+1) INT 10 (+0) WIS 13 (+1) CHA 10 (+0)
Skills Stealth +3
Damage Immunities acid
Condition Immunities prone
Senses darkvision 60 ft., passive Perception 11
Languages Common, Undercommon, telepathy 120 ft.
Challenge 0 (10 XP)
Proficiency Bonus +2
False Appearance (Object Form Only). While the mimic remains motionless, it is indistinguishable from an ordinary object.
Spider Climb. The mimic can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 1 piercing damage plus 2 (1d4) acid damage.
Shape-Shift. The mimic polymorphs into an object or back into its true, amorphous form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. It reverts to its true form if it dies.
"""

RAW_MISC = r"""
=== Larva | dungeon-master-s-guide | 63
Medium fiend, neutral evil
Armor Class 9
Hit Points 9 (2d8)
Speed 20 ft.
STR 9 (-1) DEX 9 (-1) CON 10 (+0) INT 6 (-2) WIS 10 (+0) CHA 2 (-4)
Senses passive Perception 10
Languages understands the languages it knew in life but can't speak
Challenge 0 (10 XP)
ACTIONS
Bite. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 1 (1d4 - 1) piercing damage.
=== Avatar of Death | dungeon-master-s-guide | 164
Medium undead, neutral evil
Armor Class 20
Hit Points half the hit point maximum of its summoner
Speed 60 ft., fly 60 ft. (hover)
STR 16 (+3) DEX 16 (+3) CON 16 (+3) INT 16 (+3) WIS 16 (+3) CHA 16 (+3)
Damage Immunities necrotic, poison
Condition Immunities charmed, frightened, paralyzed, petrified, poisoned, unconscious
Senses darkvision 60 ft., truesight 60 ft., passive Perception 13
Languages all languages known to its summoner
Challenge — (0 XP)
Incorporeal Movement. The avatar can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object.
Turning Immunity. The avatar is immune to features that turn undead.
ACTIONS
Reaping Scythe. The avatar sweeps its spectral scythe through a creature within 5 feet of it, dealing 7 (1d8 + 3) slashing damage plus 4 (1d8) necrotic damage.
@skip Hit points are half the hit point maximum of whoever drew the Skull card, so there is no number to store.
=== Giant Fly | dungeon-master-s-guide | 169
Large beast, unaligned
Armor Class 11
Hit Points 19 (3d10 + 3)
Speed 30 ft., fly 60 ft.
STR 14 (+2) DEX 13 (+1) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 3 (-4)
Senses darkvision 60 ft., passive Perception 10
Languages —
@nochallenge
=== Tiny Servant | xanathar-s-guide-to-everything | 170
Tiny construct, unaligned
Armor Class 15 (natural armor)
Hit Points 10 (4d4)
Speed 30 ft., climb 30 ft.
STR 4 (-3) DEX 16 (+3) CON 10 (+0) INT 2 (-4) WIS 10 (+0) CHA 1 (-5)
Damage Immunities poison, psychic
Condition Immunities blinded, charmed, deafened, exhaustion, frightened, paralyzed, petrified, poisoned
Senses blindsight 60 ft. (blind beyond this radius), passive Perception 10
Languages —
ACTIONS
Slam. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) bludgeoning damage.
@nochallenge
=== Clawfoot Raptor | wayfinders-guide-to-eberron | 81
Medium beast, unaligned
Armor Class 14 (natural armor)
Hit Points 16 (3d8 + 3)
Speed 50 ft.
STR 17 (+3) DEX 17 (+3) CON 13 (+1) INT 2 (-4) WIS 12 (+1) CHA 10 (+0)
Skills Athletics +5, Perception +5, Stealth +5
Senses passive Perception 15
Languages —
Challenge 1/2 (100 XP)
Pounce. If the clawfoot moves at least 30 feet straight toward a creature and then hits it with a claw attack on the same turn, that target must succeed on a DC 13 Strength saving throw or be knocked prone. If the target is prone, the clawfoot can make one bite attack against it as a bonus action.
ACTIONS
Claws. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (2d4 + 3) piercing damage.
"""

RAW_TORTLE = r"""
=== Decapus | the-tortle-package | 21
Large monstrosity, unaligned
Armor Class 14 (natural)
Hit Points 75 (10d10 + 20)
Speed 15 ft., climb 30 ft.
STR 15 (+2) DEX 14 (+2) CON 14 (+2) INT 4 (-3) WIS 10 (+0) CHA 7 (-2)
Skills Athletics +4, Perception +2, Stealth +4
Senses darkvision 60 ft., passive Perception 12
Languages —
Challenge 4 (1,100 XP)
ACTIONS
Multiattack. The decapus makes two attacks: one with its bite and one with its tentacles.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature grappled by the decapus. Hit: 7 (2d4 + 2) piercing damage.
Tentacles. Melee Weapon Attack: +4 to hit, reach 10 ft., one target. Hit: 24 (9d4 + 2) bludgeoning damage, or 14 (5d4 + 2) bludgeoning damage if the decapus is grappling a creature other than the target or if the decapus is on the ground or floor. The target is also grappled (escape DC 14) unless the decapus is already grappling a creature. Until this grapple ends, the target is restrained.
=== Geonid | the-tortle-package | 22
Small elemental, neutral
Armor Class 17 (natural)
Hit Points 26 (4d6 + 12)
Speed 30 ft.
STR 12 (+1) DEX 10 (+0) CON 16 (+3) INT 9 (-1) WIS 14 (+2) CHA 11 (+0)
Skills Perception +4, Stealth +2
Senses darkvision 60 ft., tremorsense 30 ft., passive Perception 14
Languages Terran
Challenge 1/4 (50 XP)
Boulder Guise. While fully withdrawn into its shell, the geonid can't see and is indistinguishable from a small boulder.
ACTIONS
Club. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d4 + 1) bludgeoning damage.
Stone Tell. The geonid touches a stone object or surface and knows what types of creatures have been within 10 feet of that stone in the past 24 hours. The geonid can also determine the number of creatures of each type, but not their identities.
=== Topi | the-tortle-package | 22
Small undead, chaotic evil
Armor Class 13 (natural)
Hit Points 13 (3d6 + 3)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 12 (+1) INT 6 (-2) WIS 10 (+0) CHA 5 (-3)
Damage Resistances bludgeoning
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 10
Languages understands the languages it knew in life but can't speak
Challenge 1/2 (100 XP)
Turn Resistance. The topi has advantage on saving throws against any effect that turns undead.
Undead Fortitude. If damage reduces the topi to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the topi drops to 1 hit point instead.
ACTIONS
Venomous Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage plus 2 (1d4) poison damage, and the target must succeed on a DC 11 Constitution saving throw or be poisoned until the end of the target's next turn.
=== Tortle | the-tortle-package | 23
Medium humanoid (tortle), lawful good
Armor Class 17 (natural)
Hit Points 22 (4d8 + 4)
Speed 30 ft.
STR 15 (+2) DEX 10 (+0) CON 12 (+1) INT 11 (+0) WIS 13 (+1) CHA 12 (+1)
Skills Athletics +4, Survival +3
Senses passive Perception 11
Languages Aquan, Common
Challenge 1/4 (50 XP)
Hold Breath. The tortle can hold its breath for 1 hour.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage.
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage when used with two hands.
Light Crossbow. Ranged Weapon Attack: +2 to hit, range 80/320 ft., one target. Hit: 4 (1d8) piercing damage.
Shell Defense. The tortle withdraws into its shell. Until it emerges, it gains a +4 bonus to AC and has advantage on Strength and Constitution saving throws. While in its shell, the tortle is prone, its speed is 0 and can't increase, it has disadvantage on Dexterity saving throws, it can't take reactions, and the only action it can take is a bonus action to emerge.
=== Tortle Druid | the-tortle-package | 23
Medium humanoid (tortle), lawful neutral
Armor Class 17 (natural)
Hit Points 33 (6d8 + 6)
Speed 30 ft.
STR 14 (+2) DEX 10 (+0) CON 12 (+1) INT 11 (+0) WIS 15 (+2) CHA 12 (+1)
Skills Animal Handling +4, Nature +2, Survival +4
Senses passive Perception 12
Languages Aquan, Common
Challenge 2 (450 XP)
Hold Breath. The tortle can hold its breath for 1 hour.
Spellcasting. The tortle is a 4th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). It has the following druid spells prepared:
  Cantrips (at will): druidcraft, guidance, produce flame
  1st level (4 slots): animal friendship, cure wounds, speak with animals, thunderwave
  2nd level (3 slots): darkvision, hold person
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage.
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage when used with two hands.
Shell Defense. The tortle withdraws into its shell. Until it emerges, it gains a +4 bonus to AC and has advantage on Strength and Constitution saving throws. While in its shell, the tortle is prone, its speed is 0 and can't increase, it has disadvantage on Dexterity saving throws, it can't take reactions, and the only action it can take is a bonus action to emerge.
"""

RAW_PHB = r"""
=== Bat | player-s-handbook | 305
Tiny beast, unaligned
Armor Class 12
Hit Points 1 (1d4 - 1)
Speed 5 ft., fly 30 ft.
STR 2 (-4) DEX 15 (+2) CON 8 (-1) INT 2 (-4) WIS 12 (+1) CHA 4 (-3)
Senses blindsight 60 ft., passive Perception 11
Languages —
Challenge 0 (10 XP)
Echolocation. While it can't hear, the bat has no blindsight.
Keen Hearing. The bat has advantage on Wisdom (Perception) checks that rely on hearing.
ACTIONS
Bite. Melee Weapon Attack: +0 to hit, reach 5 ft., one creature. Hit: 1 piercing damage.
=== Black Bear | player-s-handbook | 305
Medium beast, unaligned
Armor Class 11 (natural armor)
Hit Points 19 (3d8 + 6)
Speed 40 ft., climb 30 ft.
STR 15 (+2) DEX 10 (+0) CON 14 (+2) INT 2 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 1/2 (100 XP)
Keen Smell. The bear has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Multiattack. The bear makes two attacks, one with its bite and one with its claws.
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Claws. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage.
=== Boar | player-s-handbook | 305
Medium beast, unaligned
Armor Class 11 (natural armor)
Hit Points 11 (2d8 + 2)
Speed 40 ft.
STR 13 (+1) DEX 11 (+0) CON 12 (+1) INT 2 (-4) WIS 9 (-1) CHA 5 (-3)
Senses passive Perception 9
Languages —
Challenge 1/4 (50 XP)
Charge. If the boar moves at least 20 feet straight toward a creature right before hitting it with a tusk attack, the target takes an extra 3 (1d6) slashing damage and must succeed on a DC 11 Strength saving throw or be knocked prone.
Relentless (Recharges after the Boar Finishes a Short or Long Rest). If the boar takes damage that reduces it to 0 hit points, unless the damage is 7 or more or from a critical hit, it drops to 1 hit point instead.
ACTIONS
Tusk. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.
=== Brown Bear | player-s-handbook | 305
Large beast, unaligned
Armor Class 11 (natural armor)
Hit Points 34 (4d10 + 12)
Speed 40 ft., climb 30 ft.
STR 19 (+4) DEX 10 (+0) CON 16 (+3) INT 2 (-4) WIS 13 (+1) CHA 7 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
Keen Smell. The bear has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Multiattack. The bear makes two attacks, one with its bite and one with its claws.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Claws. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.
=== Cat | player-s-handbook | 306
Tiny beast, unaligned
Armor Class 12
Hit Points 2 (1d4)
Speed 40 ft., climb 30 ft.
STR 3 (-4) DEX 15 (+2) CON 10 (+0) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Stealth +4
Senses passive Perception 13
Languages —
Challenge 0 (10 XP)
Keen Smell. The cat has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Claws. Melee Weapon Attack: +0 to hit, reach 5 ft., one target. Hit: 1 slashing damage.
=== Constrictor Snake | player-s-handbook | 306
Large beast, unaligned
Armor Class 12
Hit Points 13 (2d10 + 2)
Speed 30 ft., swim 30 ft.
STR 15 (+2) DEX 14 (+2) CON 12 (+1) INT 1 (-5) WIS 10 (+0) CHA 3 (-4)
Senses blindsight 10 ft., passive Perception 10
Languages —
Challenge 1/4 (50 XP)
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) piercing damage.
Constrict. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 6 (1d8 + 2) bludgeoning damage, and the target is grappled. Until this grapple ends, the creature is restrained, and the snake can't constrict another target.
=== Crocodile | player-s-handbook | 306
Large beast, unaligned
Armor Class 12 (natural armor)
Hit Points 19 (3d10 + 3)
Speed 20 ft., swim 30 ft.
STR 15 (+2) DEX 10 (+0) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Stealth +2
Senses passive Perception 10
Languages —
Challenge 1/2 (100 XP)
Hold Breath. The crocodile can hold its breath for 15 minutes.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (1d10 + 2) piercing damage, and the target is grappled. Until this grapple ends, the target is restrained, and the crocodile can't bite another target.
=== Dire Wolf | player-s-handbook | 306
Large beast, unaligned
Armor Class 14 (natural armor)
Hit Points 37 (5d10 + 10)
Speed 50 ft.
STR 17 (+3) DEX 15 (+2) CON 15 (+2) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Stealth +4
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
Keen Hearing and Smell. The wolf has advantage on Wisdom (Perception) checks that rely on hearing or smell.
Pack Tactics. The wolf has advantage on attack rolls against a creature if at least one of the wolf's allies is within 5 feet of the creature and isn't incapacitated.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage. If the target is a creature, it must succeed on a DC 13 Strength saving throw or be knocked prone.
=== Frog | player-s-handbook | 306
Tiny beast, unaligned
Armor Class 11
Hit Points 1 (1d4 - 1)
Speed 20 ft., swim 20 ft.
STR 1 (-5) DEX 13 (+1) CON 8 (-1) INT 1 (-5) WIS 8 (-1) CHA 3 (-4)
Skills Perception +1, Stealth +3
Senses darkvision 30 ft., passive Perception 11
Languages —
Challenge 0 (0 XP)
Amphibious. The frog can breathe air and water.
Standing Leap. As part of its movement and without a running start, the frog can long jump up to 10 feet and high jump up to 5 feet.
=== Giant Eagle | player-s-handbook | 307
Large beast, neutral good
Armor Class 13
Hit Points 26 (4d10 + 4)
Speed 10 ft., fly 80 ft.
STR 16 (+3) DEX 17 (+3) CON 13 (+1) INT 8 (-1) WIS 14 (+2) CHA 10 (+0)
Skills Perception +4
Senses passive Perception 14
Languages Giant Eagle, understands Common but doesn't speak it
Challenge 1 (200 XP)
Keen Sight. The eagle has advantage on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The eagle makes two attacks, one with its beak and one with its talons.
Beak. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
Talons. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.
=== Giant Spider | player-s-handbook | 307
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
Web Walker. The spider ignores movement restrictions caused by webbing.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 7 (1d8 + 3) piercing damage, and the target must make a DC 11 Constitution saving throw, taking 9 (2d8) poison damage on a failed save, or half as much damage on a successful one. If the poison damage reduces the target to 0 hit points, the target is stable but poisoned for 1 hour, and paralyzed while poisoned in this way.
Web (Recharge 5-6). Ranged Weapon Attack: +5 to hit, range 30/60 ft., one creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 12 Strength check, bursting the webbing on a success. The webbing can also be attacked and destroyed (AC 10; hp 5; vulnerability to fire damage; immunity to bludgeoning, poison, and psychic damage).
=== Hawk (Falcon) | player-s-handbook | 307
Tiny beast, unaligned
Armor Class 13
Hit Points 1 (1d4 - 1)
Speed 10 ft., fly 60 ft.
STR 5 (-3) DEX 16 (+3) CON 8 (-1) INT 2 (-4) WIS 14 (+2) CHA 6 (-2)
Skills Perception +4
Senses passive Perception 14
Languages —
Challenge 0 (10 XP)
Keen Sight. The hawk has advantage on Wisdom (Perception) checks that rely on sight.
ACTIONS
Talons. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 slashing damage.
=== Imp | player-s-handbook | 307
Tiny fiend (devil, shapechanger), lawful evil
Armor Class 13
Hit Points 10 (3d4 + 3)
Speed 20 ft., fly 40 ft. (20 ft. in rat form; 20 ft., fly 60 ft. in raven form; 20 ft., climb 20 ft. in spider form)
STR 6 (-2) DEX 17 (+3) CON 13 (+1) INT 11 (+0) WIS 12 (+1) CHA 14 (+2)
Skills Deception +4, Insight +3, Persuasion +4, Stealth +5
Damage Resistances cold; bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered
Damage Immunities fire, poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 11
Languages Infernal, Common
Challenge 1 (200 XP)
Shapechanger. The imp can use its action to polymorph into the beast form of a rat, a raven, or a spider, or into its devil form. Its statistics are the same in each form, although its attack is different in some of them. Any equipment it carries is not transformed. If slain, the imp reverts to its devil form.
Devil's Sight. Magical darkness doesn't impede the imp's darkvision.
Magic Resistance. The imp has advantage on saving throws against spells and other magical effects.
ACTIONS
Sting (Bite in Beast Form). Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 5 (1d4 + 3) piercing damage, and the target must make on a DC 11 Constitution saving throw, taking 10 (3d6) poison damage on a failed save, or half as much damage on a successful one.
Invisibility. The imp turns invisible until it attacks or until its concentration ends. Anything the invisible imp is carrying or wearing is invisible as long as it remains in contact with the imp.
=== Lion | player-s-handbook | 308
Large beast, unaligned
Armor Class 12
Hit Points 26 (4d10 + 4)
Speed 50 ft.
STR 17 (+3) DEX 15 (+2) CON 13 (+1) INT 3 (-4) WIS 12 (+1) CHA 8 (-1)
Skills Perception +3, Stealth +6
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
Keen Smell. The lion has advantage on Wisdom (Perception) checks that rely on smell.
Pack Tactics. The lion has advantage on attack rolls against a creature if at least one of the lion's allies is within 5 feet of the creature and isn't incapacitated.
Pounce. If the lion moves at least 20 feet straight toward a target right before hitting it with a claw attack, the target must succeed on a DC 13 Strength saving throw or be knocked prone. If the target is prone, the lion can take a bonus action to make one bite attack against it.
Running Leap. As part of its movement and after a 10-foot running start, the lion can long jump up to 25 feet.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
=== Mastiff | player-s-handbook | 308
Medium beast, unaligned
Armor Class 12
Hit Points 5 (1d8 + 1)
Speed 40 ft.
STR 13 (+1) DEX 14 (+2) CON 12 (+1) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 1/8 (25 XP)
Keen Hearing and Smell. The mastiff has advantage on Wisdom (Perception) checks that rely on hearing or smell.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.
=== Mule | player-s-handbook | 308
Medium beast, unaligned
Armor Class 10
Hit Points 11 (2d8 + 2)
Speed 40 ft.
STR 14 (+2) DEX 10 (+0) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Senses passive Perception 10
Languages —
Challenge 1/8 (25 XP)
Beast of Burden. The mule is considered to be a Large animal for the purpose of determining its carrying capacity.
Sure-Footed. Whenever the mule would be knocked prone, it stays on its feet if it succeeds on a DC 10 Dexterity saving throw.
ACTIONS
Hooves. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
=== Owl | player-s-handbook | 309
Tiny beast, unaligned
Armor Class 11
Hit Points 1 (1d4 - 1)
Speed 5 ft., fly 60 ft.
STR 3 (-4) DEX 13 (+1) CON 8 (-1) INT 2 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Stealth +3
Senses darkvision 120 ft., passive Perception 13
Languages —
Challenge 0 (10 XP)
Flyby. The owl provokes no opportunity attacks when it flies out of an enemy's reach.
Keen Sight. The owl has advantage on Wisdom (Perception) checks that rely on sight.
ACTIONS
Talons. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 1 slashing damage.
=== Panther | player-s-handbook | 309
Medium beast, unaligned
Armor Class 12
Hit Points 13 (3d8)
Speed 50 ft., climb 40 ft.
STR 14 (+2) DEX 15 (+2) CON 10 (+0) INT 3 (-4) WIS 14 (+2) CHA 7 (-2)
Skills Perception +4, Stealth +6
Senses passive Perception 14
Languages —
Challenge 1/4 (50 XP)
Keen Smell. The panther has advantage on Wisdom (Perception) checks that rely on smell.
Pounce. If the panther moves at least 20 feet straight toward a creature right before hitting it with a claw attack, the target must succeed on a DC 12 Strength saving throw or be knocked prone. If the target is prone, the panther can take a bonus action to make one bite attack against it.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Claw. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage.
=== Poisonous Snake | player-s-handbook | 309
Tiny beast, unaligned
Armor Class 13
Hit Points 2 (1d4)
Speed 30 ft., swim 30 ft.
STR 2 (-4) DEX 16 (+3) CON 11 (+0) INT 1 (-5) WIS 10 (+0) CHA 3 (-4)
Senses blindsight 10 ft., passive Perception 10
Languages —
Challenge 1/8 (25 XP)
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 piercing damage, and the target must make a DC 10 Constitution saving throw, taking 5 (2d4) poison damage on a failed save, or half as much damage on a successful one.
=== Pseudodragon | player-s-handbook | 309
Tiny dragon, neutral good
Armor Class 13 (natural armor)
Hit Points 7 (2d4 + 2)
Speed 15 ft., fly 60 ft.
STR 6 (-2) DEX 15 (+2) CON 13 (+1) INT 10 (+0) WIS 12 (+1) CHA 10 (+0)
Skills Perception +3, Stealth +4
Senses blindsight 10 ft., darkvision 60 ft., passive Perception 13
Languages understands Common and Draconic but doesn't speak
Challenge 1/4 (50 XP)
Keen Senses. The pseudodragon has advantage on Wisdom (Perception) checks that rely on sight, hearing, or smell.
Magic Resistance. The pseudodragon has advantage on saving throws against spells and other magical effects.
Limited Telepathy. The pseudodragon can communicate simple ideas, emotions, and images telepathically with any creature within 100 feet of it that can understand a language.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Sting. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 4 (1d4 + 2) piercing damage, and the target must succeed on a DC 11 Constitution saving throw or become poisoned for 1 hour. If its saving throw result is 6 or lower, the target falls unconscious for the same duration, or until it takes damage or another creature uses an action to wake it.
=== Quasit | player-s-handbook | 310
Tiny fiend (demon, shapechanger), chaotic evil
Armor Class 13
Hit Points 7 (3d4)
Speed 40 ft. (10 ft., fly 40 ft. in bat form; 40 ft., climb 40 ft. in centipede form; 40 ft., swim 40 ft. in toad form)
STR 5 (-3) DEX 17 (+3) CON 10 (+0) INT 7 (-2) WIS 10 (+0) CHA 10 (+0)
Skills Stealth +5
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical weapons
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 10
Languages Abyssal, Common
Challenge 1 (200 XP)
Shapechanger. The quasit can use its action to polymorph into the beast form of a bat, centipede, or toad, or into its demon form. Its statistics are the same in each form, although its attack is different in some of them. Any equipment it carries is not transformed. If slain, the quasit reverts to its demon form.
Magic Resistance. The quasit has advantage on saving throws against spells and other magical effects.
ACTIONS
Claws (Bite in Beast Form). Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage. If the target is a creature, it must succeed on a DC 10 Constitution saving throw or take 5 (2d4) poison damage and become poisoned for 1 minute. The creature can repeat the saving throw at the end of each of its turns, ending the effect early on a success.
Scare (1/Day). One creature of the quasit's choice within 20 feet of it must succeed on a DC 10 Wisdom saving throw or be frightened for 1 minute. The target can repeat the saving throw at the end of each of its turns, with disadvantage if the quasit is within line of sight, ending the effect early on a success.
Invisibility. The quasit turns invisible until it attacks or uses Scare, or until its concentration ends. Anything the invisible quasit is carrying or wearing is invisible as long as it remains in contact with the quasit.
=== Rat | player-s-handbook | 310
Tiny beast, unaligned
Armor Class 10
Hit Points 1 (1d4 - 1)
Speed 20 ft.
STR 2 (-4) DEX 11 (+0) CON 9 (-1) INT 2 (-4) WIS 10 (+0) CHA 4 (-3)
Senses darkvision 30 ft., passive Perception 10
Languages —
Challenge 0 (10 XP)
Keen Smell. The rat has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Bite. Melee Weapon Attack: +0 to hit, reach 5 ft., one target. Hit: 1 piercing damage.
=== Raven | player-s-handbook | 310
Tiny beast, unaligned
Armor Class 12
Hit Points 1 (1d4 - 1)
Speed 10 ft., fly 50 ft.
STR 2 (-4) DEX 14 (+2) CON 8 (-1) INT 2 (-4) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 0 (10 XP)
Mimicry. The raven can mimic simple sounds it has heard, such as a person whispering, a baby crying, or an animal chittering. A creature that hears the sounds can tell they are imitations with a successful DC 10 Wisdom (Insight) check.
ACTIONS
Beak. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage.
=== Reef Shark | player-s-handbook | 310
Medium beast, unaligned
Armor Class 12 (natural armor)
Hit Points 22 (4d8 + 4)
Speed 0 ft., swim 40 ft.
STR 14 (+2) DEX 13 (+1) CON 13 (+1) INT 1 (-5) WIS 10 (+0) CHA 4 (-3)
Skills Perception +2
Senses blindsight 30 ft., passive Perception 12
Languages —
Challenge 1/2 (100 XP)
Pack Tactics. The shark has advantage on attack rolls against a creature if at least one of the shark's allies is within 5 feet of the creature and isn't incapacitated.
Water Breathing. The shark can breathe only while underwater.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
=== Riding Horse | player-s-handbook | 311
Large beast, unaligned
Armor Class 10
Hit Points 13 (2d10 + 2)
Speed 60 ft.
STR 16 (+3) DEX 10 (+0) CON 12 (+1) INT 2 (-4) WIS 11 (+0) CHA 7 (-2)
Senses passive Perception 10
Languages —
Challenge 1/4 (50 XP)
ACTIONS
Hooves. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 8 (2d4 + 3) bludgeoning damage.
=== Skeleton | player-s-handbook | 311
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
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Sprite | player-s-handbook | 311
Tiny fey, neutral good
Armor Class 15 (leather armor)
Hit Points 2 (1d4)
Speed 10 ft., fly 40 ft.
STR 3 (-4) DEX 18 (+4) CON 10 (+0) INT 14 (+2) WIS 13 (+1) CHA 11 (+0)
Skills Perception +3, Stealth +8 (the check is made with disadvantage if the sprite is flying)
Senses passive Perception 13
Languages Common, Elvish, Sylvan
Challenge 1/4 (50 XP)
ACTIONS
Longsword. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 1 slashing damage.
Shortbow. Ranged Weapon Attack: +6 to hit, range 40/160 ft., one target. Hit: 1 piercing damage. If the target is a creature, it must succeed on a DC 10 Constitution saving throw or become poisoned for 1 minute. If its saving throw result is 5 or lower, the target falls unconscious for the same duration, or until it takes damage or another creature uses an action to wake it.
Heart Sight. The sprite touches a creature and knows the creature's current emotional state. If the target fails a DC 10 Charisma saving throw, the sprite also knows the creature's alignment. Celestials, fiends, and undead automatically fail the saving throw.
Invisibility. The sprite turns invisible until it attacks or casts a spell, or until its concentration ends. Anything the invisible sprite is carrying or wearing is invisible as long as it remains in contact with the sprite.
=== Tiger | player-s-handbook | 312
Large beast, unaligned
Armor Class 12
Hit Points 37 (5d10 + 10)
Speed 40 ft.
STR 17 (+3) DEX 15 (+2) CON 14 (+2) INT 3 (-4) WIS 12 (+1) CHA 8 (-1)
Skills Perception +3, Stealth +6
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
Keen Smell. The tiger has advantage on Wisdom (Perception) checks that rely on smell.
Pounce. If the tiger moves at least 20 feet straight toward a creature right before hitting it with a claw attack, the target must succeed on a DC 13 Strength saving throw or be knocked prone. If the target is prone, the tiger can take a bonus action to make one bite attack against it.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) piercing damage.
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage.
=== Warhorse | player-s-handbook | 312
Large beast, unaligned
Armor Class 11
Hit Points 19 (3d10 + 3)
Speed 60 ft.
STR 18 (+4) DEX 12 (+1) CON 13 (+1) INT 2 (-4) WIS 12 (+1) CHA 7 (-2)
Senses passive Perception 11
Languages —
Challenge 1/2 (100 XP)
Trampling Charge. If the horse moves at least 20 feet straight toward a creature right before hitting it with a hooves attack, the target must succeed on a DC 14 Strength saving throw or be knocked prone. If the target is prone, the horse can take a bonus action to make another attack with its hooves against the target.
ACTIONS
Hooves. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) bludgeoning damage.
=== Wolf | player-s-handbook | 312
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
Pack Tactics. The wolf has advantage on attack rolls against a creature if at least one of the wolf's allies is within 5 feet of the creature and isn't incapacitated.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage. If the target is a creature, it must succeed on a DC 11 Strength saving throw or be knocked prone.
=== Zombie | player-s-handbook | 312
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
Undead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Slam. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage.
"""
RAWS = [RAW_MISC, RAW_TCE, RAW_TORTLE, RAW_PHB]

# ====================================================================== parser (adapted from monsters-lmop.py)
ABBR = {"Strength": "str", "Dexterity": "dex", "Constitution": "con",
        "Intelligence": "int", "Wisdom": "wis", "Charisma": "cha"}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills",
             "Damage Vulnerabilities", "Damage Resistances", "Damage Immunities",
             "Condition Immunities", "Senses", "Languages", "Challenge", "Proficiency Bonus")
SECTIONS = {"ACTIONS": "actions", "BONUS ACTIONS": "bonusActions", "REACTIONS": "reactions"}
SIZE_WORDS = "Tiny|Small|Medium|Large|Huge|Gargantuan"
KIND_RE = re.compile(r"((?:" + SIZE_WORDS + r")(?: or smaller)?) (\w+)(?: \(([^)]+)\))?", re.I)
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
TIMES = {"four": 4, "five": 5}
SPELL_LINE_RE = re.compile(
    r"^(?P<label>Cantrips? \(at will\)|At will|(?P<per>\d)/day(?: each)?"
    r"|(?P<lvl>\d)(?:st|nd|rd|th) level \((?P<slots>\d+) slots?\))"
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
    """RAW -> [{name, book, page, lines, directives}]; '=== Name | book | page' starts a block."""
    out = []
    for raw_line in raw.splitlines():
        line = raw_line.rstrip()
        if not line.strip():
            continue
        if line.startswith("=== "):
            name, book, page = [x.strip() for x in line[4:].split(" | ")]
            if book not in BOOKS:
                raise SystemExit(f"{name}: unknown book {book!r}")
            out.append({"name": name, "book": book, "page": int(page), "lines": [], "dir": {}})
        elif not out:
            raise SystemExit(f"text before first block header: {line!r}")
        elif line.startswith("@"):
            key, _, val = line[1:].partition(" ")
            out[-1]["dir"][key] = val.strip()
        else:
            out[-1]["lines"].append(line)
    return out


def parse_directive_kv(s):
    out = {}
    for part in s.split():
        k, _, v = part.partition("=")
        out[k] = int(v)
    return out


def parse_kind(line, name):
    if ", " in line:
        kind_part, align = line.rsplit(", ", 1)
    else:
        kind_part, align = line, "unspecified"  # Tasha's summoned/companion blocks print no alignment
    m = KIND_RE.fullmatch(kind_part)
    if not m:
        raise SystemExit(f"{name}: unparsed size/type line {line!r}")
    tags = [t.strip().lower() for t in m.group(3).split(",")] if m.group(3) else []
    return m.group(1).lower(), m.group(2).lower(), tags, align


def parse_ac(s, name, d):
    m = re.fullmatch(r"(\d+)(?: \((.+)\))?", s)
    if m:
        ac = {"value": int(m.group(1))}
        if m.group(2):
            ac["note"] = m.group(2)
        return ac, None
    m = re.fullmatch(r"(\d+) \+ (the level of the spell|PB) \(([^)]+)\)(.*)", s)
    if not m:
        raise SystemExit(f"{name}: unparsed Armor Class {s!r}")
    if m.group(2) == "PB":
        value = int(m.group(1)) + d["pb"]
    else:
        value = int(m.group(1)) + d["spell"]
    if "ac" in d and d["ac"] != value:
        problem(f"{name}: @ ac={d['ac']} but the printed formula gives {value}")
    return {"value": value, "note": m.group(3) + "; base value, see Scaling Statistics"}, s


def parse_hp(s, name, d):
    m = re.fullmatch(r"(\d+) \(([^)]+)\)", s)
    if m:
        return {"average": int(m.group(1)), "dice": m.group(2).replace(" ", "")}, None
    m = re.fullmatch(r"(?P<alts>.+?) \+ (?P<per>\d+) for each spell level above (?P<lvl>\d)(?:st|nd|rd|th)", s)
    if m and "spell" in d:
        alts = [int(x) for x in re.findall(r"(?:^|or )(\d+)", m.group("alts"))]
        over = max(0, d["spell"] - int(m.group("lvl")))
        cands = [a + int(m.group("per")) * over for a in alts]
        if "hp" in d:
            if d["hp"] not in cands:
                problem(f"{name}: @ hp={d['hp']} is not one of the printed values {cands}")
            value = d["hp"]
        elif len(cands) == 1:
            value = cands[0]
        else:
            raise SystemExit(f"{name}: several printed hit-point values {cands}; give @base hp=")
        return {"average": value, "dice": str(value)}, s
    # 'N + your Intelligence modifier + [five times] your artificer level': stored without the Intelligence term
    m = re.match(r"(\d+) \+ your Intelligence modifier \+ (?:(four|five) times )?your (\w+) level", s)
    if m and "class" in d:
        if d.get("intmod") != 0:
            problem(f"{name}: hit points add the Intelligence modifier; mark the block @class ... intmod=0")
        if m.group(3) != d["class"][0]:
            problem(f"{name}: hit points scale with {m.group(3)} level but @class names {d['class'][0]}")
        value = int(m.group(1)) + TIMES.get(m.group(2), 1) * d["class"][1]
        if d.get("hp") != value:
            problem(f"{name}: @class hp={d.get('hp')} but the printed formula (Intelligence term left out) gives {value}")
        return {"average": value, "dice": str(value)}, s
    m = re.match(r"(\d+) \+ (four|five) times your (\w+) level", s)
    if m and "class" in d:
        if m.group(3) != d["class"][0]:
            problem(f"{name}: hit points scale with {m.group(3)} level but @class names {d['class'][0]}")
        value = int(m.group(1)) + TIMES[m.group(2)] * d["class"][1]
        if d.get("hp") != value:
            problem(f"{name}: @class hp={d.get('hp')} but the printed formula gives {value}")
        return {"average": value, "dice": str(value)}, s
    raise SystemExit(f"{name}: unparsed Hit Points {s!r}")


def parse_speed(s, name, directive):
    if directive:
        out = {}
        for part in directive.split(";"):
            k, _, v = part.strip().rpartition("=")
            out[k.strip()] = int(v)
        return out, None
    note = None
    pm = re.fullmatch(r"(.*?) \((.* form)\)", s)
    if pm:  # PHB imp/quasit: per-form speeds after the main ones
        s, note = pm.group(1), pm.group(2)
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
    return out, note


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


def plus_pb(m, name, pb, part):
    """value of '+N', '+N plus PB' or '+N plus PB x 2' (group 2 = N, group 3 = ' plus PB...' or None)."""
    v = int(m.group(2))
    if m.group(3):
        if pb is None:
            raise SystemExit(f"{name}: {part!r} needs a proficiency bonus (@class pb=)")
        v += pb * (2 if m.group(3).endswith("x 2") else 1)
    return v


def parse_mod_list(s, name, pb=None):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z]+) ([+-]\d+)( plus PB(?: x 2)?)?", part)
        if not m:
            raise SystemExit(f"{name}: unparsed modifier {part!r}")
        out[m.group(1)[:3].lower()] = plus_pb(m, name, pb, part)
    return out


def parse_skills(s, name, pb=None):
    out, note = {}, None
    pm = re.fullmatch(r"(.*?) \(([^)]*)\)", s)
    if pm:  # PHB sprite: 'Stealth +8 (the check is made with disadvantage if the sprite is flying)'
        s, note = pm.group(1), pm.group(2)
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z ]+?) ([+-]\d+)( plus PB(?: x 2)?)?", part)
        if not m:
            raise SystemExit(f"{name}: unparsed skill {part!r}")
        out[m.group(1)] = plus_pb(m, name, pb, part)
    return out, note


def split_items(s):
    """';' separates groups; 'bludgeoning, piercing, and slashing ...' stays one item; a group carrying a
    form qualifier ('lightning and thunder (Air only)') stays one item; other groups split on commas."""
    out = []
    for group in s.split(";"):
        group = group.strip()
        if not group:
            continue
        if "bludgeoning, piercing, and slashing" in group or re.search(r"\([A-Z][a-z]+ only\)$", group):
            out.append(group)
        else:
            out += [p.strip() for p in group.split(", ") if p.strip()]
    return out


def parse_senses(s, name, pb=None):
    m = re.search(r"(?:^|, )passive Perception (\d+)( \+ \(PB x 2\))?$", s)
    if not m:
        raise SystemExit(f"{name}: no passive Perception in {s!r}")
    rest = s[: m.start()]
    pp = int(m.group(1))
    if m.group(2):
        if pb is None:
            raise SystemExit(f"{name}: passive Perception formula needs @class pb=")
        pp += 2 * pb
    return ([p.strip() for p in rest.split(", ")] if rest else []), pp


def parse_languages(s):
    return [] if s == "—" else [p.strip() for p in s.split(", ")]


def parse_challenge(s, name):
    """'—' (Tasha's summons/companions) or no Challenge line: stored as cr '0' with xp 0 (see notes)."""
    if s is None or s == "—":
        return "0", 0, True
    m = re.fullmatch(r"(\d+|\d+/\d+) \(([\d,]+) XP\)", s)
    if not m:
        raise SystemExit(f"{name}: unparsed Challenge {s!r}")
    return m.group(1), int(m.group(2).replace(",", "")), False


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
    return None


def parse_attack(text):
    """As monsters-lmop.py: damage = the first sentence of the Hit clause, first alternative only."""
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
        if dice_avg(dice) != int(dm.group(1)):
            problem(f"damage average {dm.group(1)} does not match {dice} in {text[:60]!r}")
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


def parse_spell_trait(text, name):
    first, *rest = text.split("\n")
    out = {"atWill": [], "perDay": {}, "bySlotLevel": {}}
    am = re.search(r"(Intelligence|Wisdom|Charisma)", first)
    if am:
        out["ability"] = ABBR[am.group(1)]
    dm = re.search(r"spell save DC (\d+)", first)
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"\+(\d+) to hit with spell attacks", first)
    if tm:
        out["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", first)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    for line in rest:
        m = SPELL_LINE_RE.match(line.strip())
        if not m:
            raise SystemExit(f"{name}: unparsed spell line {line!r}")
        spells = [x.strip().lower() for x in m.group("spells").split(", ")]
        if m.group("per"):
            out["perDay"].setdefault(f"{m.group('per')}/day", []).extend(spells)
        elif m.group("lvl"):
            out["bySlotLevel"][m.group("lvl")] = {"slots": int(m.group("slots")), "spells": spells}
        else:
            out["atWill"] += spells
    if "ability" not in out:
        raise SystemExit(f"{name}: spellcasting without an ability")
    return out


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


def check_header(e, pb, no_cr, accept):
    errs = []
    if not no_cr and e["xp"] != CR_XP.get(e["cr"]):
        errs.append(f"CR {e['cr']} vs XP {e['xp']}")
    hm = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", e["hp"]["dice"])
    if hm:  # flat (formula-based) hit points have no dice to check
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
            errs.append(f"hp avg {e['hp']['average']} vs {e['hp']['dice']}")
        if bonus != n * mod(e["abilities"]["con"]):
            errs.append(f"hp bonus {bonus} vs {n} x con mod")
        if d != HIT_DIE.get(e["size"]):
            errs.append(f"hit die d{d} vs size {e['size']}")
    if pb is not None:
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


def parse_block(block, summ, accept, aliases):
    """-> (entry, extras); extras keeps what the stored entry cannot hold (form speeds, skill notes)."""
    name, lines, dirs = block["name"], block["lines"], block["dir"]
    if summ is None:
        problem(f"{name}: no summaries entry")
        summ = {}
    d = {}
    if "base" in dirs:
        d.update(parse_directive_kv(dirs["base"]))
    if "class" in dirs:
        kv = parse_directive_kv(dirs["class"])
        cls = [k for k in kv if k not in ("pb", "hp", "ac", "intmod")][0]
        d["class"] = (cls, kv[cls])
        d.update({k: v for k, v in kv.items() if k in ("pb", "hp", "ac", "intmod")})
    size, typ, tags, align = parse_kind(lines[0], name)
    stat, items = {}, []
    section = "traits"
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
        m = ITEM_RE.match(line)
        if not m:
            raise SystemExit(f"{name}: unparsed line {line!r}")
        items.append({"section": section, "raw": m.group(1), "text": m.group(2)})
    for required in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages"):
        if required not in stat:
            raise SystemExit(f"{name}: missing stat line {required}")
    if ("Challenge" in stat) == ("nochallenge" in dirs):
        raise SystemExit(f"{name}: needs exactly one of a Challenge line and @nochallenge")
    cr, xp, no_cr = parse_challenge(stat.get("Challenge"), name)
    pbline = stat.get("Proficiency Bonus")
    if "pb" in dirs:
        d["pb"] = int(dirs["pb"])
        if pbline != f"+{d['pb']}":
            problem(f"{name}: @pb {d['pb']} but the block prints Proficiency Bonus {pbline!r}")
    elif pbline and re.fullmatch(r"\+\d", pbline):
        d["pb"] = int(pbline[1:])
    if not no_cr:
        if d.get("pb", prof_for_cr(cr)) != prof_for_cr(cr):
            problem(f"{name}: printed proficiency bonus {d['pb']} vs CR {cr}")
        d["pb"] = prof_for_cr(cr)
    pb = d.get("pb")  # None for the spell-scaled spirits ('equals your bonus')
    senses, pp = parse_senses(stat["Senses"], name, pb)
    ac, ac_formula = parse_ac(stat["Armor Class"], name, d)
    hp, hp_formula = parse_hp(stat["Hit Points"], name, d)
    speed, speed_note = parse_speed(stat["Speed"], name, dirs.get("speed"))
    skills, skill_note = parse_skills(stat["Skills"], name, pb) if "Skills" in stat else ({}, None)
    e = {"name": name, "aliases": list(aliases), "size": size, "type": typ, "tags": tags, "alignment": align,
         "ac": ac, "hp": hp, "speed": speed, "abilities": parse_abilities("STR " + stat["STR"], name, accept),
         "saves": parse_mod_list(stat["Saving Throws"], name, pb) if "Saving Throws" in stat else {},
         "skills": skills,
         "vulnerabilities": split_items(stat.get("Damage Vulnerabilities", "")),
         "resistances": split_items(stat.get("Damage Resistances", "")),
         "immunities": split_items(stat.get("Damage Immunities", "")),
         "conditionImmunities": split_items(stat.get("Condition Immunities", "")),
         "senses": senses, "passivePerception": pp, "languages": parse_languages(stat["Languages"]),
         "cr": cr, "xp": xp}
    check_header(e, pb, no_cr, accept)
    groups = {"traits": [], "actions": [], "bonusActions": [], "reactions": []}
    texts, extras = summ.get("text", {}), summ.get("extra", {})
    scaling = summ.get("scaling")
    if no_cr and "challenge rating" not in summ.get("summary", ""):
        problem(f"{name}: the block has no challenge rating; the summary must say so")
    if ac_formula or hp_formula:
        if not scaling:
            problem(f"{name}: no 'scaling' text for a block with formula AC/HP")
        else:
            src = " ".join([stat["Armor Class"], stat["Hit Points"], stat.get("Proficiency Bonus", ""),
                            dirs.get("base", ""), dirs.get("class", "")])
            bad = sorted(num_tokens(scaling) - num_tokens(src) - {str(ac["value"]), str(hp["average"]), "0"})
            if bad:
                problem(f"{name}: scaling text numbers {bad} are not in the printed formulas")
            groups["traits"].append({"name": "Scaling Statistics", "text": scaling})
    elif scaling:
        problem(f"{name}: scaling text for a block without formula statistics")
    spell = None
    for it in items:
        sec, raw_name, raw_text = it["section"], it["raw"], it["text"]
        authored = texts.get(raw_name)
        if sec == "traits":
            if raw_name == "Spellcasting":
                spell = parse_spell_trait(raw_text, name)
            if authored is None:
                problem(f"{name}: no text for trait {raw_name!r}")
                continue
            groups["traits"].append({"name": raw_name, "text": authored})
        else:
            base, paren = split_paren(raw_name)
            a = {"name": base if recharge_of(paren) else raw_name}
            atk, hit, is_spell = parse_attack(raw_text)
            if atk:
                if raw_name in extras:
                    atk["extra"] = extras[raw_name]
                a["attack"] = atk
                ok_hit = pb is not None and {pb + mod(v) for k, v in e["abilities"].items() if is_spell or k in ("str", "dex")}
                if pb is not None and atk["toHit"] not in ok_hit and f"to-hit {raw_name} {atk['toHit']:+d}" not in accept:
                    problem(f"{name} {raw_name}: to-hit {atk['toHit']:+d} not PB+STR/DEX {sorted(ok_hit)}; "
                            f"accept as 'to-hit {raw_name} {atk['toHit']:+d}'")
                if (atk["kind"] != "ranged" and "reach" not in atk) or (atk["kind"] != "melee" and "range" not in atk):
                    problem(f"{name} {raw_name}: {atk['kind']} attack lacks reach/range")
                if authored is None and hit_rest(hit, atk) and raw_name not in extras:
                    problem(f"{name} {raw_name}: Hit clause says more than the damage ({hit!r}); "
                            f"author text or extra")
            elif ATTACK_RE.search(raw_text) and "damage" in re.split(r"\.\s+", hit)[0]:
                problem(f"{name} {raw_name}: attack roll with no damage parsed")
            sv = parse_save(raw_text)
            if sv:
                if raw_name in summ.get("saveEffect", {}):
                    sv["effect"] = summ["saveEffect"][raw_name]
                a["save"] = sv
                if pb is not None and sv["dc"] - 8 - pb not in {mod(v) for v in e["abilities"].values()} \
                        and f"dc {raw_name} {sv['dc']}" not in accept:
                    problem(f"{name} {raw_name}: DC {sv['dc']} not 8+PB+any mod; accept as 'dc {raw_name} {sv['dc']}'")
            rec = recharge_of(paren)
            if rec:
                a["recharge"] = rec
            if authored is None:
                if "attack" not in a:
                    problem(f"{name}: no text for {sec} {raw_name!r}")
                    continue
                authored = attack_text(a["attack"], is_spell, a["attack"].get("extra"))
            if "save" in a and not summ.get("checkOnly") and str(a["save"]["dc"]) not in num_tokens(authored):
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
    for k in ("traits", "actions", "bonusActions", "reactions"):
        e[k] = groups[k]
    if spell:
        e["spellcasting"] = spell
        sm = mod(e["abilities"][spell["ability"]])
        if spell.get("dc") != 8 + pb + sm or spell.get("attackBonus") != pb + sm:
            problem(f"{name}: spell DC/attack {spell.get('dc')}/{spell.get('attackBonus')} vs PB {pb} + {sm}")
    if summ.get("summary"):
        e["summary"] = summ["summary"]
    else:
        problem(f"{name}: no summary")
    e["environments"] = []
    e["source"] = {"book": block["book"], "page": block["page"]}
    e["also"] = []
    return e, {"speed_note": speed_note, "skill_note": skill_note}


# ---------------------------------------------------------------- expected names and the independent census
def title_case(s):
    small = {"of", "the", "and"}
    return " ".join(w.lower() if i and w.lower() in small else w[:1].upper() + w[1:].lower()
                    for i, w in enumerate(s.split()))


TYPE_WORDS = ("aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|"
              "plant|undead")
TYPE_START_RE = re.compile(r"\b(?:" + SIZE_WORDS + r")(?: or smaller)? (?:" + TYPE_WORDS + r")\b", re.I)
AC_LINE_RE = re.compile(r"(?:^|\n)\s*Ar\w{1,3}\s*C[il1]ass")


def ocr_type(s):
    return re.sub(r"beas[lt]", "beast", s)


def stat_block_titles(book, pages):
    """Large-font text right before a 'Size type' line (same block or the previous block)."""
    out = []
    for p in common.pages(book):
        if p["page"] not in pages:
            continue
        bl = p["blocks"]
        for i, b in enumerate(bl):
            if b["size"] < 8.5:
                continue
            flat = " ".join(b["text"].split())
            m = TYPE_START_RE.search(ocr_type(flat))
            if m and m.start() > 0:
                title = flat[: m.start()].strip()
            elif not m and i + 1 < len(bl) and TYPE_START_RE.match(ocr_type(" ".join(bl[i + 1]["text"].split()))):
                title = flat
            else:
                continue
            if "CHAPTER" in title:
                continue
            for suffix, fixed in TITLE_SUFFIX_FIX.items():
                if title.endswith(" " + suffix):
                    title = fixed
            title = TITLE_FIX.get(title, title)
            if title.isupper():
                title = title_case(title)
            if 0 < len(title) <= 40 and title not in out:
                out.append(title)
    return out


def tasha_references():
    """Tasha's '<Name> stat block' references; ones that point to another book ('... in the Monster Manual')
    are dropped."""
    out = []
    for p in common.pages(TCE):
        t = " ".join(" ".join(b["text"].split()) for b in p["blocks"])
        for m in re.finditer(r"((?:juvenile |the )?(?:[A-Z][\w-]+)(?: (?:of the|[A-Z][\w-]+))*) stat block( in the Monster Manual)?", t):
            if m.group(2):
                continue
            n = re.sub(r"^the ", "", m.group(1))
            n = n[0].upper() + n[1:]
            if n not in out:
                out.append(n)
    return out


def phb_index():
    out = []
    for p in common.pages(PHB):
        if p["page"] < 313:
            continue
        t = " ".join(" ".join(b["text"].split()) for b in p["blocks"])
        for m in re.finditer(r"([A-Za-z]+(?:,\s*[A-Za-z]+)?)\.\s*See\s+[a-z]{1,3}ea[a-z]{0,2}ure\b", t):
            out.append(m.group(1))
    return out


def census(book, pages):
    ac, kinds = 0, set()
    for p in common.pages(book):
        if p["page"] not in pages:
            continue
        for b in p["blocks"]:
            ac += len(AC_LINE_RE.findall(b["text"]))
            for line in b["text"].split("\n"):
                if TYPE_START_RE.match(ocr_type(line.strip())):
                    kinds.add((p["page"], round(b["bbox"][1] / 20), line.strip()))
    return ac, len(kinds)


def book_list(book, pages):
    """The book's own list of stat blocks, as names."""
    titles = stat_block_titles(book, pages) + MANUAL_TITLES.get(book, [])
    if book == TCE:
        refs = tasha_references()
        print(f"{book}: 'stat block' references: {refs}")
        titles += [r for r in refs if r not in titles]
    if book == PHB:
        idx = phb_index()
        print(f"{book}: index headwords: {idx}")
        for h in idx:
            if h in PHB_INDEX_NO_BLOCK:
                continue
            n = PHB_INDEX_FIX.get(h, h[:1].upper() + h[1:])
            if n not in titles:
                titles.append(n)
    return titles


def dummy_summary(b):
    """Item texts for a block that is parsed only to be checked (PHB blocks equal to the MM): the item names."""
    t = {}
    for line in b["lines"][1:]:
        m = ITEM_RE.match(line)
        if m and not any(line.startswith(k + " ") for k in STAT_KEYS):
            t[m.group(1)] = m.group(1)
    return {"summary": "-", "text": t, "scaling": None, "checkOnly": True}


def mm_index():
    mm = {}
    for path in sorted(glob.glob(os.path.join(common.DATA, "monsters", "monsters-mm-*.json"))):
        for x in json.load(open(path, encoding="utf-8"))["entries"]:
            mm.setdefault(x["name"].lower(), x)
    return mm


def mm_differences(e, mm):
    x = mm.get(e["name"].lower()) or mm.get(split_paren(e["name"])[0].lower())
    if not x:
        return None, ["no Monster Manual entry"]
    diffs = []
    for k in ("size", "type", "alignment", "ac", "hp", "speed", "abilities", "saves", "skills",
              "vulnerabilities", "resistances", "immunities", "conditionImmunities", "senses",
              "passivePerception", "languages", "cr", "xp"):
        if json.dumps(e.get(k), sort_keys=True) != json.dumps(x.get(k), sort_keys=True):
            diffs.append(f"{k}: {json.dumps(e.get(k))} (MM data {json.dumps(x.get(k))})")
    sig = lambda acts: [(a["name"], a.get("attack", {}).get("toHit"),
                         [dd["dice"] for dd in a.get("attack", {}).get("damage", [])],
                         a.get("save", {}).get("dc")) for a in acts]
    if sig(e["actions"]) != sig(x.get("actions", [])):
        diffs.append(f"actions: {sig(e['actions'])} (MM data {sig(x.get('actions', []))})")
    tn = [t["name"] for t in e["traits"]]
    tm = [t["name"] for t in x.get("traits", [])]
    if tn != tm:
        diffs.append(f"traits: {tn} (MM data {tm})")
    return x, diffs


def phb_name(n):
    return f"{n} ({BOOK_LABEL[PHB]})"


def main():
    summaries = common.load_summaries(UNIT).get("monsters", {})
    blocks = []
    for raw in RAWS:
        blocks += split_blocks(raw)
    names = [b["name"] for b in blocks]
    if len(set(names)) != len(names):
        raise SystemExit("duplicate stat block names in RAW")
    entries, skipped, phb_same = [], [], []
    mm = mm_index()
    for b in blocks:
        if "skip" in b["dir"]:
            skipped.append(b["name"])
            continue
        if b["book"] == PHB and b["name"] in PHB_SAME_AS_MM:
            e, _ = parse_block(b, dummy_summary(b), ACCEPT.get(b["name"], set()), [])
            phb_same.append(b["name"])
            continue
        if b["book"] == TORTLE and b["name"] in SAME_AS_MTOF:
            skipped.append(b["name"] + " (same as MToF)")
            continue
        e, extra = parse_block(b, summaries.get(b["name"]), ACCEPT.get(b["name"], set()), [])
        if b["book"] == PHB:
            e["name"] = phb_name(b["name"])
        if extra["speed_note"] or extra["skill_note"]:
            problem(f"{b['name']}: printed {extra} cannot be stored in the entry fields")
        entries.append(e)
    extra_summ = set(summaries) - {e["name"] for e in entries} - {n for n in names if phb_name(n) in
                                                                  {e["name"] for e in entries}} - SAME_AS_MTOF
    if extra_summ:
        problem(f"summaries for monsters not stored: {sorted(extra_summ)}")
    expected = []
    for book, (pages, n_ac, n_kind, n_img) in CENSUS.items():
        listed = book_list(book, pages)
        in_raw = [b["name"] for b in blocks if b["book"] == book]
        unmatched = [t for t in listed if t not in in_raw]
        if unmatched:
            problem(f"{book}: listed names with no RAW block: {unmatched}")
        unlisted = [n for n in in_raw if n not in listed]
        if unlisted:
            problem(f"{book}: RAW blocks missing from the book's list: {unlisted}")
        ac, kinds = census(book, pages)
        if (ac, kinds, len(in_raw)) != (n_ac, n_kind, n_img):
            problem(f"{book}: census {ac} AC lines / {kinds} type lines / {len(in_raw)} RAW blocks, "
                    f"expected {n_ac}/{n_kind}/{n_img}")
        print(f"{book}: {len(listed)} listed, {len(in_raw)} RAW blocks, census {ac} AC lines / {kinds} type lines")
        expected += [phb_name(n) if book == PHB else n for n in listed
                     if not (book == PHB and n in PHB_SAME_AS_MM) and not (book == TORTLE and n in SAME_AS_MTOF)]
    if os.environ.get("MMDIFF") == "1":
        for b in blocks:
            if b["book"] != PHB:
                continue
            e, _ = parse_block(b, dummy_summary(b), ACCEPT.get(b["name"], set()), [])
            x, diffs = mm_differences(e, mm)
            print(f"== {b['name']} (MM {x['source']['page'] if x else '-'})", "" if diffs else "SAME AS MM DATA")
            for dd in diffs:
                print("   ", dd)
        return
    print(f"skipped (@skip): {skipped}")
    print(f"PHB blocks equal to the Monster Manual, not stored: {len(phb_same)} {phb_same}")
    if PROBLEMS:
        for p in PROBLEMS:
            print("PROBLEM", p)
        raise SystemExit(f"{len(PROBLEMS)} problems; not writing")
    common.write_unit(CATEGORY, UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
