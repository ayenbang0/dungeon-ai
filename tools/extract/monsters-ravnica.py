"""Extractor for unit monsters-ravnica: every stat block in Guildmasters' Guide to Ravnica (78 blocks, chapter 6
"Friends and Foes", PDF pages 168-257).

Method
- The PDF is a 150-dpi scan with an OCR text layer. The OCR is close but not reliable for numbers (l/1, S/5, O/0,
  dropped spaces), headings are often lost, and two-column blocks continue into the next column or page next to
  sidebars and tables. So, as in monsters-lmop.py, the stat blocks are kept below as a RAW transcription: drafted
  from the text layer, then corrected line by line against rendered page images (150 dpi half-page crops, 300-400
  dpi zooms where a digit was unclear). Blocks the text layer garbled too badly were typed from the images.
- RAW format: '=== Name | <PDF page><column>' (column L/R where the block starts), the type line, one line per
  stat label (abilities on one line), then 'Name. text' items; section lines ACTIONS / REACTIONS /
  LEGENDARY ACTIONS (first line after it = the legendary intro) and, for the Rakdos performer, '<TYPE> ACTIONS'
  for its per-type action sets. Spell lists are kept inline in the trait line. A line that does not start with an
  item name continues the previous item.
- Every number is parsed from RAW and checked with the formula checks of monsters-mm-2.py: printed ability
  modifiers, CR vs XP, hit dice average / CON bonus / hit die vs size, saves and skills = mod + PB (or 2 x PB),
  passive Perception, damage averages vs dice, to-hit = PB + STR/DEX (any ability for spell attacks), save DC =
  8 + PB + some ability mod. Mismatches that the page images confirm are printed that way in the book are listed
  in ACCEPT (with the reason); anything else stops the run.
- expected = the book's own "Index of Stat Blocks" (PDF p5), whose printed page + 1 must equal each block's PDF
  page. Census: "Armor Class" occurs 79 times in the text layer; one is prose (PDF p19), leaving 78 stat blocks.
- Free text (summary, trait and action text) is own-words condensation from tools/extract/summaries/<unit>.json.
  Plain weapon attacks and a few stock traits get mechanical text built from the parsed numbers.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "guildmasters-guide-to-ravnica"
UNIT = "monsters-ravnica"
CATEGORY = "monsters"
CENSUS_AC = 79          # "Armor Class" matches in the whole text layer
CENSUS_AC_PROSE = {19}  # PDF pages where "Armor Class" is ordinary prose, not a stat block
INDEX_PAGE = 5

INDEX_NAME_FIX = {"lsperia": "Isperia", "Kraut Death Priest": "Kraul Death Priest", "Kraut Warrior": "Kraul Warrior",
                  "Sire of lnsanity": "Sire of Insanity", "Blood fray Giant": "Bloodfray Giant",
                  "ConclaveDryad": "Conclave Dryad", "Niv-Mizzet.": "Niv-Mizzet", "Troslani": "Trostani",
                  "Cosmotronic Blaslseeker": "Cosmotronic Blastseeker", "Nivix Cyctops": "Nivix Cyclops",
                  "Undercily Medusa": "Undercity Medusa", "Indentured Spirit...": "Indentured Spirit"}

# Printed values that fail a formula check; each was re-read on the page image (zoomed where noted).
ACCEPT = {
    "Kraul Warrior": ["ability wis 11 printed mod +1", "passive Perception 11 vs 10"],                       # p214 zoom: "11 (+1)"; passive Perception 11 matches +1
    "Mind Mage": ["ability str 10 printed mod +1"],                           # p234 zoom: "10 (+1)"
    "Isperia": ["spellcasting: attack bonus +14 vs DC 23"],                   # printed "+14 to hit", DC 23 implies +15
    "Conclave Dryad": ["Vine Staff: to-hit +9"],                              # CHA-based weapon attack as printed
    "Soldier": ["Longsword: damage bonus 1d8+2"],                             # printed +3 to hit (STR +1) but 1d8 + 2 damage
    "Arclight Phoenix": ["Arclight Touch: damage bonus 6d8"],                 # weapon attack printed with no damage modifier
    "Hybrid Poisoner": ["Toxic Touch: damage bonus 2d6"],                     # weapon attack printed with no damage modifier
    "Skyswimmer": ["Bite: DC 18"],                                            # second DC (regurgitation) as printed; first is DC 19
    "Wurm": ["Bite: DC 21"],                                                  # second DC (regurgitation) as printed; first is DC 20
    "Trostani": ["ability str 19 printed mod +5", "Constrict: to-hit +11"],   # p253 zoom: "19 (+5)"; +11 and 3d6 + 5 follow the +5
    "Blistercoil Weird": ["Slam: printed 11 (2d8+3)"],                        # p208 zoom: "11 (2d8 + 3)" (average is 12)
    "Golgari Shaman": ["Quarterstaff: to-hit +4"],                            # printed +4 (STR +0, DEX +2, PB +3)
    "Jarad Vod Savo": ["Staff of Svogthir: to-hit +12"],                      # INT-based weapon attack (+5 + PB 7) as printed
    "Obzedat Ghost": ["Life Drain: to-hit +8", "Life Drain: DC 13"],          # WIS-based weapon attack; DC 13 fits no ability
    "Zegana": ["Prime Speaker's Trident: to-hit +10"],                        # INT-based weapon attack as printed
    "Horncaller": ["spellcasting: DC 14 vs WIS"],                             # p254 zoom: "spell save DC 14" (8 + 2 + 2 = 12)
}

RAW = r"""
=== Goblin Gang Member | 168L
Small humanoid (goblinoid), neutral evil
Armor Class 14 (leather armor)
Hit Points 10 (3d6)
Speed 30 ft.
STR 8 (-1) DEX 16 (+3) CON 10 (+0) INT 10 (+0) WIS 10 (+0) CHA 8 (-1)
Skills Stealth +5
Senses darkvision 60 ft., passive Perception 10
Languages Common, Goblin
Challenge 1/4 (50 XP)
Nimble Escape. The goblin can take the Disengage or Hide action as a bonus action on each of its turns.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
Light Crossbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
=== Krenko | 169L
Small humanoid (goblinoid), neutral evil
Armor Class 17 (chain shirt, shield)
Hit Points 21 (6d6)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 10 (+0) INT 10 (+0) WIS 8 (-1) CHA 14 (+2)
Skills Deception +4, Persuasion +4, Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1 (200 XP)
Nimble Escape. Krenko can take the Disengage or Hide action as a bonus action on each of his turns.
ACTIONS
Multiattack. Krenko makes two attacks with his scimitar.
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage plus 2 (1d4) poison damage.
Light Crossbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
REACTIONS
Redirect Attack. When a creature Krenko can see targets him with an attack, Krenko chooses another goblin within 5 feet of him. The two goblins swap places, and the chosen goblin becomes the target instead.
=== Loading Rig | 171L
Large construct, unaligned
Armor Class 18 (natural armor)
Hit Points 39 (6d10 + 6)
Speed 25 ft.
STR 18 (+4) DEX 11 (+0) CON 13 (+1) INT 1 (-5) WIS 3 (-4) CHA 1 (-5)
Damage Immunities poison, psychic
Condition Immunities blinded, charmed, deafened, exhaustion, frightened, paralyzed, petrified, poisoned
Senses blindsight 60 ft. (blind beyond this radius), passive Perception 6
Languages —
Challenge 1 (200 XP)
Antimagic Susceptibility. The rig is incapacitated while in the area of an antimagic field. If targeted by dispel magic, the rig must succeed on a Constitution saving throw against the caster's spell save DC or fall unconscious for 1 minute.
Unstable. If the rig takes damage, it must succeed on a DC 10 Constitution saving throw or be incapacitated with a speed of 0 until a creature activates it with a successful DC 10 Intelligence (Arcana) check made as an action.
ACTIONS
Multiattack. The armor makes two melee attacks.
Slam. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) bludgeoning damage.
=== Battleforce Angel | 190R
Medium celestial, lawful good
Armor Class 18 (plate)
Hit Points 66 (12d8 + 12)
Speed 30 ft., fly 90 ft.
STR 16 (+3) DEX 12 (+1) CON 13 (+1) INT 11 (+0) WIS 17 (+3) CHA 18 (+4)
Saving Throws Wis +6, Cha +7
Skills Investigation +3, Perception +6
Damage Resistances fire, radiant
Condition Immunities charmed, exhaustion, frightened
Senses darkvision 120 ft., truesight 120 ft., passive Perception 16
Languages all
Challenge 5 (1,800 XP)
Flyby. The angel doesn't provoke an opportunity attack when it flies out of an enemy's reach.
Magic Resistance. The angel has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The angel makes two melee attacks. It also uses Battlefield Inspiration.
Longsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands, plus 18 (4d8) radiant damage. If the target is within 5 feet of any of the angel's allies, the target takes an extra 2 (1d4) radiant damage.
Battlefield Inspiration. The angel chooses up to three creatures it can see within 30 feet of it. Until the end of the angel's next turn, each target can add a d4 to its attack rolls and saving throws.
=== Firemane Angel | 191L
Medium celestial, chaotic good
Armor Class 18 (plate)
Hit Points 135 (18d8 + 54)
Speed 40 ft., fly 120 ft.
STR 22 (+6) DEX 15 (+2) CON 17 (+3) INT 12 (+1) WIS 14 (+2) CHA 23 (+6)
Saving Throws Str +10, Wis +6, Cha +10
Skills Insight +6, Perception +6
Damage Resistances fire, radiant; bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities charmed, exhaustion, frightened
Senses truesight 120 ft., passive Perception 16
Languages all
Challenge 12 (8,400 XP)
Flyby. The angel doesn't provoke an opportunity attack when it flies out of an enemy's reach.
Innate Spellcasting. The angel's innate spellcasting ability is Charisma (spell save DC 18, +10 to hit with spell attacks). The angel can innately cast the following spells, requiring no material components: 3/day each: compelled duel, guiding bolt (as a 5th-level spell) 1/day each: daylight, fireball (as a 6th-level spell)
Magic Resistance. The angel has advantage on saving throws against spells and other magical effects.
Relentless (Recharges after a Short or Long Rest). If the angel takes 21 damage or less that would reduce it to 0 hit points, it is reduced to 1 hit point instead.
ACTIONS
Multiattack. The angel makes two melee attacks.
Longsword. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 10 (1d8 + 6) slashing damage, or 11 (1d10 + 6) slashing damage if used with two hands, plus 22 (5d8) fire or radiant damage (angel's choice).
=== Deathpact Angel | 192R
Medium celestial, lawful evil
Armor Class 18 (natural armor)
Hit Points 175 (27d8 + 54)
Speed 30 ft., fly 90 ft.
STR 16 (+3) DEX 18 (+4) CON 14 (+2) INT 19 (+4) WIS 20 (+5) CHA 23 (+6)
Saving Throws Int +9, Wis +10, Cha +11
Skills Insight +10, Intimidation +11, Perception +10, Persuasion +11
Damage Resistances necrotic, radiant; bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities charmed, exhaustion, frightened
Senses truesight 120 ft., passive Perception 20
Languages all
Challenge 14 (11,500 XP)
Exploitation of the Debtors. As a bonus action, the angel targets a creature charmed by it that it can see within 30 feet of it. The angel deals 11 (2d10) necrotic damage to the target, and the angel gains temporary hit points equal to the damage dealt.
Flyby. The angel doesn't provoke an opportunity attack when it flies out of an enemy's reach.
Innate Spellcasting. The angel's innate spellcasting ability is Charisma (spell save DC 19, +11 to hit with spell attacks). The angel can innately cast the following spells, requiring no material components: At will: command (as a 2nd-level spell), detect evil and good 3/day each: charm person (as a 5th-level spell), darkness, suggestion 1/day: raise dead
Magic Resistance. The angel has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The angel makes two attacks with its scythe. It can substitute Chains of Obligation for one of these attacks.
Scythe. Melee Weapon Attack: +9 to hit, reach 10 ft., one target. Hit: 9 (2d4 + 4) slashing damage plus 27 (6d8) necrotic damage.
Chains of Obligation. The angel targets one creature charmed by it that it can see within 90 feet of it. The target must succeed on a DC 19 Charisma saving throw or become paralyzed for 1 minute or until it takes any damage.
=== Archon of the Triumvirate | 193L
Medium celestial, lawful neutral
Armor Class 18 (plate)
Hit Points 144 (17d8 + 68)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 19 (+4) INT 15 (+2) WIS 21 (+5) CHA 18 (+4)
Saving Throws Con +9, Wis +10, Cha +9
Skills Insight +10, Perception +10
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities charmed, exhaustion, frightened
Senses darkvision 120 ft., passive Perception 20
Languages all
Challenge 14 (11,500 XP)
Eye of the Law. As a bonus action, the archon can target a creature it can see within 120 feet of it and determine which laws that creature has broken in the last 24 hours.
Innate Spellcasting. The archon's innate spellcasting ability is Wisdom (spell save DC 18, +10 to hit with spell attacks). The archon can innately cast the following spells, requiring no material components: At will: calm emotions, command, compelled duel
Mount. If the archon isn't mounted, it can use a bonus action to magically teleport onto the creature serving as its mount, provided the archon and its mount are on the same plane of existence. When it teleports, the archon appears astride the mount along with any equipment it is wearing or carrying. While mounted and not incapacitated, the archon can't be surprised, and both it and its mount gain advantage on Dexterity saving throws. If the archon is reduced to 0 hit points while riding its mount, the mount is reduced to 0 hit points as well.
ACTIONS
Multiattack. The archon makes two Hammer of Justice attacks.
Hammer of Justice. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) bludgeoning damage plus 18 (4d8) force damage. If the target is a creature, it must succeed on a DC 18 Strength saving throw or be knocked prone.
Pacifying Presence. Each creature of the archon's choice that the archon can see within 120 feet of it must succeed on a DC 18 Wisdom saving throw, or else the target drops any weapons it is holding, ends its concentration on any spells or other effects, and becomes charmed by the archon for 1 minute. The charmed creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to the archon's Pacifying Presence for the next 24 hours.
LEGENDARY ACTIONS
The archon can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The archon regains spent legendary actions at the start of its turn.
Rejoin Mount. If the archon isn't mounted, it magically teleports to its steed and mounts it as long as the archon and its steed are on the same plane of existence.
Smite (Costs 2 Actions). The archon makes a Hammer of Justice attack, and then its mount can use its reaction to make a melee weapon attack.
Detention (Costs 3 Actions). The archon targets a creature it can see within 60 feet of it. The target must succeed on a DC 18 Charisma saving throw or be magically teleported to a harmless demiplane until the end of the archon's next turn, whereupon the target reappears in the space it left or the nearest unoccupied space if that space is occupied.
=== Arclight Phoenix | 194L
Medium elemental, chaotic neutral
Armor Class 16
Hit Points 142 (19d8 + 57)
Speed 0 ft., fly 120 ft.
STR 15 (+2) DEX 22 (+6) CON 17 (+3) INT 5 (-3) WIS 12 (+1) CHA 7 (-2)
Saving Throws Dex +10
Damage Resistances thunder; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities lightning, poison
Condition Immunities exhaustion, grappled, paralyzed, petrified, poisoned, restrained, unconscious
Senses darkvision 60 ft., passive Perception 11
Languages —
Challenge 12 (8,400 XP)
Flyby. The arclight phoenix doesn't provoke an opportunity attack when it flies out of an enemy's reach.
Grounded Lightning. The first time on a turn that the arclight phoenix touches the ground, it takes 11 (2d10) force damage.
Illumination. The arclight phoenix sheds bright light in a 15-foot radius and dim light for an additional 15 feet.
Lightning Form. The arclight phoenix can move through a space as narrow as 1 inch wide without squeezing. A creature that touches the phoenix or hits it with a melee attack while within 5 feet of it takes 9 (2d8) lightning damage. In addition, the arclight phoenix can enter a hostile creature's space and stop there. The first time it enters a creature's space on a turn, that creature takes 9 (2d8) lightning damage.
Crackling Death. When the arclight phoenix dies, it explodes. Each creature within 30 feet of it must make a DC 18 Dexterity saving throw, taking 36 (8d8) lightning damage on a failed save, or half as much damage on a successful one. The explosion destroys the phoenix but leaves behind a Tiny, warm egg with a mizzium shell.
The egg contains the embryo of a new arclight phoenix. It hatches when it is in the area of a spell that deals lightning damage, or if a creature touches the egg and expends spell slots whose combined levels equal 13 or more. When it hatches, the egg releases a new arclight phoenix that appears in the egg's space.
ACTIONS
Arclight Touch. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 27 (6d8) lightning damage, and lightning jumps from the target to one creature of the phoenix's choice that it can see within 30 feet of the target. That second creature must succeed on a DC 18 Dexterity saving throw or take 27 (6d8) lightning damage.
=== Conclave Dryad | 195L
Medium fey, lawful good
Armor Class 16 (natural armor)
Hit Points 143 (22d8 + 44)
Speed 30 ft.
STR 12 (+1) DEX 19 (+4) CON 14 (+2) INT 19 (+4) WIS 20 (+5) CHA 21 (+5)
Saving Throws Int +8, Wis +9, Cha +9
Skills Arcana +8, Nature +8, Perception +9
Senses darkvision 60 ft., passive Perception 19
Languages Common, Elvish, Sylvan
Challenge 9 (5,000 XP)
Innate Spellcasting. The dryad's innate spellcasting ability is Charisma (spell save DC 17). The dryad can innately cast the following spells, requiring no material components: At will: druidcraft 3/day each: dispel magic, entangle, plant growth, spike growth 1/day each: moonbeam, grasping vine, wall of thorns
Magic Resistance. The dryad has advantage on saving throws against spells and other magical effects.
Speak with Beasts and Plants. The dryad can communicate with beasts and plants as if they and the dryad shared a language.
ACTIONS
Multiattack. The dryad makes three attacks, using its vine staff, its longbow, or both.
Vine Staff. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) bludgeoning damage. If the target is a creature, it must succeed on a DC 17 Dexterity saving throw or become restrained by twisting vines for 1 minute. A target restrained in this way can use an action to make a DC 17 Strength (Athletics) or Dexterity (Acrobatics) check, ending the effect on itself on a success.
Longbow. Ranged Weapon Attack: +8 to hit, range 150/600 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Summon Mount (1/Day). The dryad magically summons a mount, which appears in an unoccupied space within 60 feet of the dryad. The mount remains for 8 hours, until it or the dryad dies, or until the dryad dismisses it as an action. The mount uses the stat block of an elk (see the Monster Manual) with these changes: it is a plant instead of a beast, it has an Intelligence of 6, and it understands Sylvan but can't speak. While within 1 mile of the mount, the dryad can communicate with it telepathically.
Suppress Magic (Recharge 5-6). The dryad targets one magic item it can see within 120 feet of it. If the magic item isn't an artifact, its magical properties are suppressed for 10 minutes, until the dryad is incapacitated or dies, or until the dryad uses a bonus action to end the effect.
=== Cackler | 196R
Small fiend (demon), chaotic evil
Armor Class 15 (natural armor)
Hit Points 10 (3d6)
Speed 30 ft.
STR 9 (-1) DEX 16 (+3) CON 11 (+0) INT 11 (+0) WIS 7 (-2) CHA 12 (+1)
Skills Deception +3, Perception +0, Performance +3
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 10
Languages Abyssal, Common
Challenge 1/2 (100 XP)
Innate Spellcasting. The cackler's innate spellcasting ability is Charisma (spell save DC 11, +3 to hit with spell attacks). The cackler can innately cast the following spells, requiring no material components: At will: fire bolt 1/day: Tasha's hideous laughter
Last Laugh. When the cackler dies, it releases a dying laugh that scars the minds of other nearby creatures. Each creature within 10 feet of the cackler must succeed on a DC 11 Wisdom saving throw or take 2 (1d4) psychic damage.
Mimicry. The cackler can mimic any sounds it has heard, including voices. A creature that hears the sounds can tell they are imitations with a successful DC 11 Wisdom (Insight) check.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
Spiked Chain. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
=== Master of Cruelties | 197R
Large fiend (demon), chaotic evil
Armor Class 18 (plate)
Hit Points 127 (15d10 + 45)
Speed 30 ft.
STR 18 (+4) DEX 17 (+3) CON 16 (+3) INT 19 (+4) WIS 16 (+3) CHA 21 (+5)
Saving Throws Con +7, Int +8, Wis +7, Cha +9
Skills Deception +9, Intimidation +9, Performance +9, Persuasion +9
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities poisoned
Senses truesight 120 ft., passive Perception 13
Languages Abyssal, Common, telepathy 120 ft.
Challenge 9 (5,000 XP)
Aura of Blood Lust. When any other creature starts its turn within 30 feet of the master, that creature must succeed on a DC 17 Wisdom saving throw, or it must immediately take the Attack action, making one melee attack against a random creature within reach. If no creatures are within reach, it makes a ranged attack against a random creature within range, throwing its weapon if necessary.
Feed on the Crowd. Whenever a creature within 60 feet of the master dies, the master gains 15 temporary hit points and has advantage on all attack rolls, ability checks, and saving throws until the end of its next turn.
Innate Spellcasting. The master's innate spellcasting ability is Charisma (spell save DC 17). The master can innately cast the following spells, requiring no material components: At will: charm person (as a 3rd-level spell), crown of madness 1/day: dominate person
Magic Resistance. The master has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The master makes two melee attacks with its spear.
Spear. Melee or Ranged Weapon Attack: +8 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 11 (2d6 + 4) piercing damage, or 13 (2d8 + 4) piercing damage if used with two hands to make a melee attack, plus 13 (3d8) psychic damage.
Captivating Presence (Recharge 6). Each creature within 120 feet of the master must succeed on a DC 17 Wisdom saving throw or be charmed by the master for 1 hour. While charmed in this way, a creature's speed is 0. If the charmed creature takes damage, it can repeat the saving throw, ending the effect on itself on a success. A target that succeeds on the saving throw is immune to the Captivating Presence of all masters of cruelties for the next 24 hours.
=== Sire of Insanity | 198L
Huge fiend (demon), chaotic evil
Armor Class 17 (natural armor)
Hit Points 157 (15d12 + 60)
Speed 40 ft.
STR 23 (+6) DEX 6 (-2) CON 19 (+4) INT 14 (+2) WIS 19 (+4) CHA 22 (+6)
Saving Throws Con +8, Int +6, Wis +8, Cha +10
Skills Deception +10, Intimidation +10
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities poisoned
Senses truesight 120 ft., passive Perception 14
Languages Abyssal, Common, telepathy 120 ft.
Challenge 12 (8,400 XP)
Aura of Mind Erosion. Any creature that starts its turn within 30 feet of the sire must make a DC 18 Wisdom saving throw. On a successful save, the creature is immune to this aura for the next 24 hours. On a failed save, the creature has disadvantage for 1 minute on Wisdom and Charisma checks and on Wisdom and Charisma saves. At the start of each of its turns, the sire can suppress this aura until the start of its next turn.
Innate Spellcasting. The sire's innate spellcasting ability is Charisma (spell save DC 18, +10 to hit with spell attacks). The sire can innately cast the following spells, requiring no material components: At will: clairvoyance, crown of madness, major image, suggestion 1/day each: confusion, mass suggestion
Magic Resistance. The sire has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The sire makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +10 to hit, reach 5 ft., one creature. Hit: 25 (3d12 + 6) piercing damage plus 16 (3d10) psychic damage.
Claws. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 10 (1d8 + 6) slashing damage plus 9 (2d8) psychic damage.
=== Devkarin Lich | 199L
Medium undead, neutral evil
Armor Class 14 (natural armor)
Hit Points 97 (15d8 + 30)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 14 (+2) INT 19 (+4) WIS 16 (+3) CHA 15 (+2)
Saving Throws Con +7, Int +9, Wis +8
Skills Arcana +14, Insight +8, Perception +8
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, exhaustion, frightened, paralyzed, poisoned
Senses truesight 120 ft., passive Perception 18
Languages Common, Elvish, Kraul
Challenge 14 (11,500 XP)
Legendary Resistance (3/Day). If the lich fails a saving throw, it can choose to succeed instead.
Regeneration. The lich regains 10 hit points at the start of its turn. If the lich takes fire or radiant damage, this trait doesn't function at the start of the lich's next turn. The lich dies only if it starts its turn with 0 hit points and doesn't regenerate.
Spellcasting. The lich is a 14th-level Golgari spellcaster. Its spellcasting ability is Intelligence (spell save DC 17, +9 to hit with spell attacks). The lich has the following wizard spells prepared: Cantrips (at will): acid splash, chill touch, mage hand, poison spray, prestidigitation 1st level (4 slots): chromatic orb, magic missile, ray of sickness 2nd level (3 slots): Melf's acid arrow, ray of enfeeblement, spider climb, web 3rd level (3 slots): animate dead, bestow curse, fear, vampiric touch 4th level (3 slots): blight, Evard's black tentacles 5th level (2 slots): cloudkill, insect plague 6th level (1 slot): circle of death, create undead 7th level (1 slot): finger of death
Turn Resistance. The lich has advantage on saving throws against any effect that turns undead.
Undead Fortitude. If damage reduces the lich to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the lich drops to 1 hit point instead.
ACTIONS
Noxious Touch. Melee Spell Attack: +9 to hit, reach 5 ft., one creature. Hit: 14 (4d6) poison damage, and the target must succeed on a DC 17 Constitution saving throw or be poisoned for 1 minute. The poisoned target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
LEGENDARY ACTIONS
The lich can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The lich regains spent legendary actions at the start of its turn.
Cantrip. The lich casts one of its cantrips.
Noxious Touch (Costs 2 Actions). The lich uses Noxious Touch.
Disrupt Life (Costs 3 Actions). Each creature within 30 feet of the lich must make a DC 17 Constitution saving throw, taking 21 (6d6) necrotic damage on a failed save, or half as much damage on a successful one.
=== Bloodfray Giant | 201R
Huge giant, chaotic evil
Armor Class 14 (natural armor)
Hit Points 103 (9d12 + 45)
Speed 40 ft.
STR 23 (+6) DEX 9 (-1) CON 20 (+5) INT 7 (-2) WIS 8 (-1) CHA 9 (-1)
Saving Throws Str +9, Con +8, Wis +2
Skills Athletics +9, Perception +2
Senses passive Perception 12
Languages Giant
Challenge 6 (2,300 XP)
ACTIONS
Chain. Melee Weapon Attack: +9 to hit, reach 20 ft., one target. Hit: 16 (3d6 + 6) bludgeoning damage. If the target is a creature, it is grappled (escape DC 17). Until the grapple ends, the target is restrained, and the giant can't use this attack on anyone else.
Rock. Ranged Weapon Attack: +9 to hit, range 60/240 ft., one target. Hit: 16 (3d6 + 6) bludgeoning damage.
REACTIONS
Furious Defense. After a creature the giant can see is dealt damage by a foe within 20 feet of the giant, the giant makes a chain attack against that foe.
=== Guardian Giant | 202R
Huge giant, lawful neutral
Armor Class 19 (half plate, shield)
Hit Points 137 (11d12 + 66)
Speed 40 ft.
STR 24 (+7) DEX 17 (+3) CON 22 (+6) INT 10 (+0) WIS 18 (+4) CHA 12 (+1)
Saving Throws Dex +6, Wis +7
Skills Insight +7, Perception +10
Senses passive Perception 20
Languages Common, Giant
Challenge 8 (3,900 XP)
Vigilant. The giant can't be surprised.
ACTIONS
Multiattack. The giant makes three spear attacks.
Spear. Melee or Ranged Weapon Attack: +10 to hit, reach 10 ft. or range 60/240 ft., one target. Hit: 17 (3d6 + 7) piercing damage, or 20 (3d8 + 7) piercing damage if used with two hands to make a melee attack.
REACTIONS
Protection. When an attacker the giant can see makes an attack roll against a creature within 10 feet of the giant, the giant can impose disadvantage on the attack roll.
=== Orzhov Giant | 203L
Large giant, lawful evil
Armor Class 18 (plate)
Hit Points 84 (8d10 + 40)
Speed 40 ft.
STR 23 (+6) DEX 13 (+1) CON 21 (+5) INT 12 (+1) WIS 13 (+1) CHA 8 (-1)
Saving Throws Dex +4, Con +8, Wis +4
Senses darkvision 60 ft., passive Perception 11
Languages Common, Giant
Challenge 6 (2,300 XP)
Focus. As a bonus action, the giant can target a creature it can see within 30 feet of it and make that creature its focus. The target remains the giant's focus for 1 minute, or until either the target or the giant drops to 0 hit points. When the giant makes an attack roll against its focus, it adds a d4 to its attack roll. If the giant attacks a different target while it has a focus, it subtracts a d4 from its attack roll.
ACTIONS
Multiattack. The giant makes two greataxe attacks.
Greataxe. Melee Weapon Attack: +9 to hit, reach 10 ft., one target. Hit: 25 (3d12 + 6) slashing damage. If the Orzhov giant scores a critical hit, it rolls the damage dice three times, instead of twice.
Rock. Ranged Weapon Attack: +9 to hit, range 60/240 ft., one target. Hit: 28 (4d10 + 6) bludgeoning damage.
=== Sunder Shaman | 203R
Huge giant, chaotic neutral
Armor Class 20 (stone armor)
Hit Points 138 (12d12 + 60)
Speed 40 ft.
STR 23 (+6) DEX 15 (+2) CON 21 (+5) INT 10 (+0) WIS 12 (+1) CHA 9 (-1)
Saving Throws Dex +6, Con +9, Wis +5
Skills Athletics +10, Perception +5
Senses darkvision 60 ft., passive Perception 15
Languages Giant
Challenge 10 (5,900 XP)
Reckless. At the start of its turn, the giant can gain advantage on all melee weapon attack rolls it makes during that turn, but attack rolls against it have advantage until the start of its next turn.
Siege Monster. The giant deals double damage to objects and structures.
Stone Camouflage. The giant has advantage on Dexterity (Stealth) checks made to hide in rocky terrain.
ACTIONS
Multiattack. The giant makes two slam attacks. The first of those attacks that hits deals an extra 18 (4d8) damage if the giant has taken damage since its last turn.
Slam. Melee Weapon Attack: +10 to hit, reach 15 ft., one target. Hit: 24 (4d8 + 6) bludgeoning damage.
Rock. Ranged Weapon Attack: +10 to hit, range 60/240 ft., one target. Hit: 28 (4d10 + 6) bludgeoning damage. If the target is a creature, it must succeed on a DC 18 Strength saving throw or be knocked prone.
=== Flying Horror | 204R
Medium aberration, neutral evil
Armor Class 16 (natural armor)
Hit Points 49 (9d8 + 9)
Speed 30 ft., fly 60 ft.
STR 9 (-1) DEX 20 (+5) CON 12 (+1) INT 2 (-4) WIS 15 (+2) CHA 16 (+3)
Skills Perception +4, Stealth +7
Damage Vulnerabilities radiant
Condition Immunities frightened
Senses darkvision 120 ft., passive Perception 14
Languages —
Challenge 3 (700 XP)
Fear Frenzy. The horror has advantage on attack rolls against frightened creatures.
Sunlight Sensitivity. While in sunlight, the horror has disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight.
ACTIONS
Claws. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 8 (1d6 + 5) slashing damage plus 14 (4d6) psychic damage.
Frightening Screech (Recharge 5-6). The horror screeches. Each creature within 30 feet of it that can hear it must succeed on a DC 13 Wisdom saving throw or be frightened of it for 1 minute. The frightened creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to the horror's Frightening Screech for the next 24 hours.
=== Shadow Horror | 206L
Large aberration, neutral evil
Armor Class 13
Hit Points 120 (16d10 + 32)
Speed 40 ft.
STR 12 (+1) DEX 16 (+3) CON 14 (+2) INT 2 (-4) WIS 17 (+3) CHA 18 (+4)
Skills Perception +7, Stealth +11
Damage Vulnerabilities radiant
Condition Immunities frightened
Senses darkvision 120 ft., passive Perception 17
Languages -
Challenge 9 (5,000 XP)
Incorporeal Movement. The horror can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object.
Shadow Stealth. While in dim light or darkness, the horror can take the Hide action as a bonus action.
Shadow Stride. As a bonus action, the horror can step into a shadow within 5 feet of it and magically appear in an unoccupied space within 5 feet of a second shadow that is up to 60 feet away. Both shadows must be cast by a Small or larger creature or object.
Sunlight Sensitivity. While in sunlight, the horror has disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The horror makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 21 (4d8 + 3) piercing damage.
Claw. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 13 (3d6 + 3) slashing damage, and the target must succeed on a DC 16 Wisdom saving throw or be frightened of the horror until the end of the target's next turn.
Lashing Shadows (Recharge 5-6). Each creature within 60 feet of the horror, except other horrors, must succeed on a DC 16 Dexterity saving throw or take 27 (6d8) necrotic damage.
=== Skittering Horror | 206R
Huge aberration, neutral evil
Armor Class 17 (natural armor)
Hit Points 228 (24d12 + 72)
Speed 40 ft., climb 40 ft.
STR 22 (+6) DEX 16 (+3) CON 17 (+3) INT 2 (-4) WIS 14 (+2) CHA 18 (+4)
Skills Perception +7, Stealth +8
Damage Vulnerabilities radiant
Condition Immunities frightened
Senses darkvision 120 ft., passive Perception 17
Languages —
Challenge 15 (13,000 XP)
Spider Climb. The horror can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
Sunlight Sensitivity. While in sunlight, the horror has disadvantage on attack rolls and on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The horror can use its Maddening Presence and make three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 28 (4d10 + 6) piercing damage.
Claws. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 24 (4d8 + 6) slashing damage.
Maddening Presence. The horror targets one creature it can see within 30 feet of it. If the target can see or hear the horror, the target must make a DC 17 Wisdom saving throw. On a failed saving throw, the target becomes paralyzed until the end of its next turn. If a creature's saving throw is successful, the creature is immune to the horror's Maddening Presence for the next 24 hours.
=== Indentured Spirit | 207R
Medium undead, any alignment
Armor Class 11
Hit Points 13 (3d8)
Speed 0 ft., fly 40 ft. (hover)
STR 7 (-2) DEX 13 (+1) CON 10 (+0) INT 10 (+0) WIS 12 (+1) CHA 11 (+0)
Damage Resistances acid, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities cold, necrotic, poison
Condition Immunities charmed, exhaustion, frightened, grappled, paralyzed, petrified, poisoned, prone, restrained
Senses passive Perception 11
Languages the languages it knew in life
Challenge 1 (200 XP)
Incorporeal Movement. The spirit can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object.
ACTIONS
Withering Touch. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 10 (3d6) necrotic damage.
=== Fluxcharger | 209R
Large elemental, chaotic neutral
Armor Class 16 (natural armor)
Hit Points 60 (8d10 + 16)
Speed 0 ft., fly 60 ft.
STR 15 (+2) DEX 18 (+4) CON 15 (+2) INT 6 (-2) WIS 10 (+0) CHA 7 (-2)
Damage Resistances thunder; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities lightning, poison
Condition Immunities exhaustion, grappled, paralyzed, petrified, poisoned, prone, restrained, unconscious
Senses darkvision 60 ft., passive Perception 10
Languages Draconic
Challenge 7 (2,900 XP)
Amplify Lightning. Whenever a spell that deals lightning damage includes one or more fluxchargers in its area, the spell deals an extra 9 (2d8) lightning damage.
ACTIONS
Multiattack. The fluxcharger makes two slam attacks or uses Arc Lightning twice.
Slam. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 13 (2d8 + 4) bludgeoning damage plus 10 (3d6) fire damage.
Arc Lightning. Ranged Spell Attack: +7 to hit, range 30 ft., one target. Hit: 16 (3d10) lightning damage, and lightning jumps from the target to one creature of the fluxcharger's choice that it can see within 30 feet of the target. That second creature must succeed on a DC 15 Dexterity saving throw or take 13 (3d8) lightning damage. Hit or Miss: The fluxcharger takes 5 (1d10) force damage after resolving the attack.
=== Galvanice Weird | 210L
Medium elemental, chaotic neutral
Armor Class 12 (natural armor)
Hit Points 22 (3d8 + 9)
Speed 30 ft.
STR 14 (+2) DEX 10 (+0) CON 17 (+3) INT 3 (-4) WIS 10 (+0) CHA 5 (-3)
Damage Resistances cold, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities exhaustion, grappled, paralyzed, petrified, poisoned, prone, restrained, unconscious
Senses darkvision 60 ft., passive Perception 10
Languages —
Challenge 1 (200 XP)
Death Burst. When the galvanice weird dies, it explodes in a burst of ice and lightning. Each creature within 10 feet of the exploding weird must make a DC 13 Dexterity saving throw, taking 7 (2d6) lightning damage on a failed save, or half as much damage on a successful one.
ACTIONS
Slam. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage plus 5 (2d4) lightning damage. If the target is a creature, it must succeed on a DC 13 Constitution saving throw or lose the ability to use reactions until the start of the weird's next turn.
=== Category 1 Krasis | 211R
Medium monstrosity, unaligned
Armor Class 15 (natural armor)
Hit Points 19 (3d8 + 6)
Speed 30 ft.
STR 16 (+3) DEX 15 (+2) CON 14 (+2) INT 2 (-4) WIS 13 (+1) CHA 8 (-1)
Senses passive Perception 11
Languages —
Challenge 1 (200 XP)
Amphibious. The krasis can breathe air and water.
ACTIONS
Multiattack. The krasis makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 8 (1d10 + 3) piercing damage.
Claws. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage.
=== Category 2 Krasis | 212R
Large monstrosity, unaligned
Armor Class 15 (natural armor)
Hit Points 136 (16d10 + 48)
Speed 40 ft.
STR 18 (+4) DEX 14 (+2) CON 16 (+3) INT 2 (-4) WIS 13 (+1) CHA 8 (-1)
Senses passive Perception 11
Languages —
Challenge 6 (2,300 XP)
Amphibious. The krasis can breathe air and water.
ACTIONS
Multiattack. The krasis makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one creature. Hit: 17 (2d12 + 4) piercing damage.
Claws. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 17 (2d12 + 4) slashing damage.
=== Category 3 Krasis | 213L
Huge monstrosity, unaligned
Armor Class 16 (natural armor)
Hit Points 287 (25d12 + 125)
Speed 40 ft.
STR 23 (+6) DEX 12 (+1) CON 21 (+5) INT 2 (-4) WIS 13 (+1) CHA 8 (-1)
Senses passive Perception 11
Languages —
Challenge 16 (15,000 XP)
Amphibious. The krasis can breathe air and water.
ACTIONS
Multiattack. The krasis makes three attacks: one with its bite, one with its claws, and one with its tail.
Bite. Melee Weapon Attack: +11 to hit, reach 10 ft., one creature. Hit: 27 (6d6 + 6) piercing damage.
Claws. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 22 (3d10 + 6) slashing damage.
Tail. Melee Weapon Attack: +11 to hit, reach 15 ft., one target. Hit: 33 (6d8 + 6) bludgeoning damage. If the target is a creature, it must succeed on a DC 19 Strength saving throw or be knocked prone.
=== Nightveil Specter | 216L
Medium undead, neutral evil
Armor Class 17 (natural armor)
Hit Points 105 (14d8 + 42)
Speed 30 ft.
STR 18 (+4) DEX 19 (+4) CON 16 (+3) INT 6 (-2) WIS 17 (+3) CHA 11 (+0)
Saving Throws Dex +8, Wis +7
Skills Insight +7, Perception +7, Stealth +8
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, exhaustion, frightened, poisoned
Senses darkvision 120 ft., passive Perception 17
Languages understands Common but can't speak
Challenge 10 (5,900 XP)
Mount. If the specter isn't mounted, it can use a bonus action to magically teleport onto its gloamwing mount, provided the specter and the gloamwing are on the same plane of existence. When it teleports, the specter appears astride the gloamwing along with any equipment it is wearing or carrying. While mounted and not incapacitated, the specter can't be surprised, and both it and its mount gain advantage on Dexterity saving throws.
ACTIONS
Multiattack. The specter makes two scythe attacks.
Scythe. Melee Weapon Attack: +8 to hit, reach 10 ft., one target. Hit: 11 (2d6 + 4) slashing damage plus 13 (3d8) psychic damage.
Mind Twist (Recharge 5-6). The specter magically emits psychic energy in a 60-foot cone. Each creature in that area must succeed on a DC 15 Wisdom saving throw or take 22 (5d8) psychic damage and be stunned for 1 minute. The stunned creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Reap Memory (3/Day). The specter touches one incapacitated creature and chooses 1 hour from among the past 24. Unless the creature succeeds on a DC 15 Intelligence saving throw, the creature loses all memory of that hour. The creature regains the memory only if the specter dies within the next 24 hours.
=== Gloamwing | 216R
Large undead, neutral evil
Armor Class 16 (natural armor)
Hit Points 136 (16d10 + 48)
Speed 30 ft., fly 60 ft.
STR 20 (+5) DEX 16 (+3) CON 17 (+3) INT 2 (-4) WIS 11 (+0) CHA 6 (-2)
Saving Throws Str +8, Dex +6
Skills Perception +3, Stealth +6
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, exhaustion, frightened, poisoned
Senses darkvision 120 ft., passive Perception 13
Languages understands Common
Challenge 8 (3,900 XP)
Death Link. If its specter rider is reduced to 0 hit points, the gloamwing is destroyed.
Flyby. The gloamwing doesn't provoke an opportunity attack when it flies out of an enemy's reach.
Sunlight Sensitivity. While in sunlight, the gloamwing has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The gloamwing makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 18 (3d8 + 5) piercing damage.
Claws. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 15 (3d6 + 5) slashing damage.
=== Skyswimmer | 221L
Gargantuan monstrosity, unaligned
Armor Class 18 (natural armor)
Hit Points 216 (16d20 + 48)
Speed 10 ft., fly 60 ft.
STR 23 (+6) DEX 15 (+2) CON 16 (+3) INT 7 (-2) WIS 12 (+1) CHA 6 (-2)
Saving Throws Con +8
Skills Perception +6
Senses passive Perception 16
Languages —
Challenge 13 (10,000 XP)
Amphibious. The skyswimmer can breathe air and water.
ACTIONS
Multiattack. The skyswimmer makes three attacks: one with its bite and two with its slam.
Bite. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 22 (3d10 + 6) piercing damage. If the target is a Large or smaller creature, it must succeed on a DC 19 Dexterity saving throw or be swallowed by the skyswimmer. A swallowed creature is blinded and restrained, it has total cover against attacks and other effects outside the skyswimmer, and it takes 21 (6d6) acid damage at the start of each of the skyswimmer's turns. If the skyswimmer takes 30 damage or more on a single turn from the swallowed creature, the skyswimmer must succeed on a DC 18 Constitution saving throw at the end of that turn or regurgitate the creature, which falls prone in a space within 10 feet of the skyswimmer. If the skyswimmer dies, a swallowed creature is no longer restrained by it and can escape from the corpse by using 15 feet of movement, exiting prone.
Slam. Melee Weapon Attack: +11 to hit, reach 30 ft., one target. Hit: 19 (2d12 + 6) bludgeoning damage.
=== Servitor Thrull | 222L
Small construct, unaligned
Armor Class 11
Hit Points 22 (4d6 + 8)
Speed 30 ft.
STR 11 (+0) DEX 13 (+1) CON 14 (+2) INT 6 (-2) WIS 6 (-2) CHA 3 (-4)
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 8
Languages understands Common but can't speak
Challenge 1/4 (50 XP)
ACTIONS
Claws. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage.
REACTIONS
Self-Sacrifice. When a creature within 5 feet of the thrull is hit by an attack, the thrull swaps places with that creature and is hit instead.
=== Winged Thrull | 222R
Small construct, unaligned
Armor Class 12
Hit Points 31 (7d6 + 7)
Speed 30 ft., fly 30 ft.
STR 9 (-1) DEX 15 (+2) CON 12 (+1) INT 8 (-1) WIS 9 (-1) CHA 8 (-1)
Saving Throws Dex +4
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 9
Languages understands Common but can't speak
Challenge 1/2 (100 XP)
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage.
Rock. Ranged Weapon Attack: +4 to hit, range 20/60 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage.
REACTIONS
Self-Sacrifice. When a creature within 5 feet of the thrull is hit by an attack, the thrull swaps places with that creature and is hit instead.
=== Blood Drinker Vampire | 224R
Medium undead, lawful evil
Armor Class 16 (natural armor)
Hit Points 90 (12d8 + 36)
Speed 40 ft., fly 40 ft. (hover)
STR 16 (+3) DEX 18 (+4) CON 17 (+3) INT 16 (+3) WIS 13 (+1) CHA 19 (+4)
Saving Throws Dex +7, Con +6, Wis +4
Skills Intimidation +7, Perception +4, Stealth +7
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Senses darkvision 60 ft., passive Perception 14
Languages the languages it knew in life
Challenge 8 (3,900 XP)
ACTIONS
Multiattack. The vampire makes three melee attacks, only one of which can be a bite attack.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 7 (1d6 + 4) piercing damage plus 7 (2d6) necrotic damage. If the target is humanoid, it must succeed on a DC 15 Charisma saving throw or be charmed by the vampire for 1 minute. While charmed in this way, the target is infatuated with the vampire. The target's hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if its hit point maximum is reduced to 0.
Rapier. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Unarmed Strike. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) bludgeoning damage. The vampire can also grapple the target (escape DC 14) if it is a creature and the vampire has a hand free.
REACTIONS
Parry. The vampire adds 3 to its AC against one melee attack that would hit it. To do so, the vampire must see the attacker and be wielding a melee weapon.
=== Mind Drinker Vampire | 225R
Medium undead, neutral evil
Armor Class 14
Hit Points 55 (10d8 + 10)
Speed 30 ft., fly 30 ft. (hover)
STR 16 (+3) DEX 18 (+4) CON 12 (+1) INT 19 (+4) WIS 13 (+1) CHA 14 (+2)
Saving Throws Dex +6, Int +6, Wis +3
Skills Deception +4, Insight +3, Perception +3, Stealth +6
Damage Resistances necrotic
Senses darkvision 60 ft., passive Perception 13
Languages the languages it knew in life
Challenge 4 (1,100 XP)
Innate Spellcasting (Psionics). The vampire's innate spellcasting ability is Intelligence (spell save DC 14). It can innately cast the following spells, requiring no components: At will: message 3/day each: charm person, hold person, mirror image, sleep 1/day each: gaseous form, major image
Shadow Stealth. While in dim light or darkness, the vampire can take the Hide action as a bonus action.
Sunlight Sensitivity. While in sunlight, the vampire has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The vampire makes two attacks, only one of which can be a bite attack.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one willing creature, or a creature that is grappled by the vampire, incapacitated, or restrained. Hit: 7 (1d6 + 4) piercing damage plus 7 (2d6) necrotic damage. The target's hit point maximum is reduced by an amount equal to the necrotic damage taken, and the vampire regains hit points equal to that amount. The reduction lasts until the target finishes a long rest. The target dies if its hit point maximum is reduced to 0.
Unarmed Strike. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) bludgeoning damage. The vampire can also grapple the target (escape DC 13) if it is a creature and the vampire has a hand free.
Mind Siphon (Recharge 5-6). The vampire targets a creature it can see within 30 feet of it. The target must make a DC 14 Intelligence saving throw, with disadvantage if the vampire has previously consumed the target's blood. On a failed save, the target takes 28 (8d6) psychic damage, and the vampire discerns the target's surface emotions and thoughts. On a successful save, the target takes half as much damage, and the vampire discerns the target's general emotional state but not its thoughts.
=== Wurm | 226L
Huge monstrosity, unaligned
Armor Class 18 (natural armor)
Hit Points 200 (16d12 + 96)
Speed 50 ft., burrow 30 ft.
STR 24 (+7) DEX 10 (+0) CON 22 (+6) INT 3 (-4) WIS 12 (+1) CHA 4 (-3)
Saving Throws Con +11, Wis +6
Senses blindsight 60 ft., tremorsense 60 ft., passive Perception 11
Languages -
Challenge 14 (11,500 XP)
Earth Tremors. The wurm creates earth tremors as it moves overland or underground. Any creature that comes within 30 feet of the moving wurm for the first time on a turn must succeed on a DC 20 Dexterity saving throw or take 10 (3d6) bludgeoning damage and fall prone. Any structure or object anchored to the ground that comes within 30 feet of the moving wurm for the first time on a turn takes 10 (3d6) force damage.
Siege Monster. The wurm deals double damage to objects and structures.
Tunneler. The wurm can burrow through solid rock at half its burrow speed and leaves a 10-foot-diameter tunnel in its wake.
ACTIONS
Bite. Melee Weapon Attack: +12 to hit, reach 10 ft., one target. Hit: 24 (5d6 + 7) piercing damage. If the target is a Medium or smaller creature, it must succeed on a DC 20 Dexterity saving throw or be swallowed by the wurm. A swallowed creature is blinded and restrained, has total cover against attacks and other effects outside the wurm, and takes 17 (5d6) acid damage at the start of each of the wurm's turns. If the wurm takes 30 damage or more on a single turn from a creature inside it, the wurm must succeed on a DC 21 Constitution saving throw at the end of that turn or regurgitate all swallowed creatures, which fall prone in a space within 10 feet of the wurm. If the wurm dies, a swallowed creature is no longer restrained by it and can escape from the corpse by using 20 feet of movement, exiting prone.
=== Soldier | 227L
Medium humanoid (any race), any alignment
Armor Class 18 (chain mail, shield)
Hit Points 16 (3d8 + 3)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 12 (+1) INT 10 (+0) WIS 11 (+0) CHA 11 (+0)
Skills Perception +2, Athletics +3
Senses passive Perception 12
Languages any one language (usually Common)
Challenge 1/2 (100 XP)
Formation Tactics. The soldier has advantage on saving throws against being charmed, frightened, grappled, or restrained while it is within 5 feet of at least one ally.
ACTIONS
Multiattack. The soldier makes two melee attacks.
Longsword. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage, or 7 (1d10 + 2) slashing damage if used with two hands.
=== Isperia | 228L
Gargantuan monstrosity, lawful neutral
Armor Class 17 (natural armor)
Hit Points 261 (18d20 + 72)
Speed 40 ft., fly 60 ft.
STR 20 (+5) DEX 14 (+2) CON 18 (+4) INT 23 (+6) WIS 26 (+8) CHA 20 (+5)
Saving Throws Dex +9, Con +11, Int +13, Wis +15
Skills Arcana +13, History +13, Insight +15, Perception +15
Damage Immunities psychic; bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities charmed, frightened
Senses truesight 120 ft., passive Perception 25
Languages Common, Sphinx
Challenge 21 (33,000 XP)
Innate Spellcasting. Isperia's innate spellcasting ability is Wisdom (spell save DC 23). Isperia can innately cast imprisonment twice per day, requiring no material components.
Inscrutable. Isperia is immune to any effect that would sense her emotions or read her thoughts, as well as any divination spell that she refuses. Wisdom (Insight) checks made to ascertain her intentions or sincerity have disadvantage.
Legendary Resistance (3/Day). If Isperia fails a saving throw, she can choose to succeed instead.
Magic Resistance. Isperia has advantage on saving throws against spells and other magical effects.
Spellcasting. Isperia is a 15th-level Azorius spellcaster. Her spellcasting ability is Wisdom (spell save DC 23, +14 to hit with spell attacks). Isperia has the following cleric spells prepared: Cantrips (at will): guidance, light, resistance, sacred flame, thaumaturgy 1st level (4 slots): command, detect evil and good, ensnaring strike, sanctuary, shield of faith 2nd level (3 slots): arcane lock, augury, calm emotions, hold person, silence, zone of truth 3rd level (3 slots): bestow curse, clairvoyance, counterspell, dispel magic, tongues 4th level (3 slots): divination, locate creature 5th level (2 slots): dispel evil and good, scrying 6th level (1 slot): word of recall 7th level (1 slot): divine word 8th level (1 slot): antimagic field
ACTIONS
Multiattack. Isperia makes two claw attacks. She can cast a spell with a casting time of 1 action in place of one claw attack.
Claw. Melee Weapon Attack: +12 to hit, reach 5 ft., one target. Hit: 21 (3d10 + 5) slashing damage. If the target is a creature, it must succeed on a DC 23 Wisdom saving throw or take 14 (4d6) psychic damage after each attack it makes against Isperia before the start of her next turn.
Supreme Legal Authority. Isperia chooses up to three creatures she can see within 90 feet of her. Each target must succeed on a DC 23 Intelligence saving throw or Isperia chooses an action for that target: Attack, Cast a Spell, Dash, Disengage, Dodge, Help, Hide, Ready, Search, or Use an Object. The affected target can't take that action for 1 minute. At the end of each of the target's turns, it can end the effect on itself with a successful DC 23 Intelligence saving throw. A target that succeeds on the saving throw becomes immune to Isperia's Supreme Legal Authority for 24 hours.
LEGENDARY ACTIONS
Isperia can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Isperia regains spent legendary actions at the start of her turn.
Claw Attack. Isperia makes one claw attack.
Cast a Spell (Costs 2 Actions). Isperia casts a spell of 3rd level or lower from her list of prepared spells, using a spell slot as normal.
Supreme Legal Authority (Costs 3 Actions). Isperia uses Supreme Legal Authority.
=== Lawmage | 229L
Medium humanoid (any race), lawful neutral
Armor Class 15 (breastplate)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 14 (+2) INT 17 (+3) WIS 14 (+2) CHA 13 (+1)
Saving Throws Int +6, Wis +5
Skills Arcana +6, Perception +5, Persuasion +4
Senses passive Perception 15
Languages Common plus any one language
Challenge 6 (2,300 XP)
Spellcasting. The lawmage is an 8th-level Azorius spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The lawmage has the following wizard spells prepared: Cantrips (at will): fire bolt, friends, light, message 1st level (4 slots): alarm, expeditious retreat, shield 2nd level (3 slots): arcane lock, detect thoughts, hold person 3rd level (3 slots): clairvoyance, dispel magic, slow 4th level (2 slots): locate creature, stoneskin
ACTIONS
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage, or 5 (1d8 + 1) bludgeoning damage if used with two hands.
=== Precognitive Mage | 229R
Medium humanoid (any race), lawful neutral
Armor Class 11 (14 with mage armor)
Hit Points 63 (14d8)
Speed 30 ft.
STR 9 (-1) DEX 13 (+1) CON 10 (+0) INT 18 (+4) WIS 13 (+1) CHA 11 (+0)
Saving Throws Int +6, Wis +3
Skills Perception +3
Senses truesight 120 ft., passive Perception 13
Languages Common plus any one language
Challenge 3 (700 XP)
Innate Spellcasting. The mage's innate spellcasting ability is Intelligence (spell save DC 14). It can cast the following spells, requiring no material components: 3/day: detect thoughts, mage armor 1/day each: clairvoyance, locate object
ACTIONS
Quarterstaff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
Glimpse the Temporal Flood (Recharge 5-6). The mage targets one creature within 120 feet of it that it can see. The target takes 18 (4d8) psychic damage, and it must succeed on a DC 14 Intelligence saving throw or be stunned until the end of its next turn.
REACTIONS
Precognitive Insight (3/Day). When the mage or a creature it can see makes an attack roll, a saving throw, or an ability check, the mage can cause the roll to be made with advantage or disadvantage.
=== Aurelia | 231L
Medium celestial (angel), lawful good
Armor Class 22 (natural armor)
Hit Points 287 (25d8 + 175)
Speed 50 ft., fly 150 ft.
STR 26 (+8) DEX 24 (+7) CON 25 (+7) INT 17 (+3) WIS 25 (+7) CHA 30 (+10)
Saving Throws Dex +14, Con +14, Cha +17
Skills Insight +14, Perception +14
Damage Resistances necrotic, radiant; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, exhaustion, frightened, paralyzed, poisoned
Senses truesight 120 ft., passive Perception 24
Languages all
Challenge 23 (50,000 XP)
Legendary Resistance (3/Day). If Aurelia fails a saving throw, she can choose to succeed instead.
Magic Resistance. Aurelia has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. Aurelia makes three longsword attacks and uses Leadership.
Longsword. Melee Weapon Attack: +15 to hit, reach 5 ft., one target. Hit: 12 (1d8 + 8) slashing damage, or 13 (1d10 + 8) slashing damage when used with two hands, plus 27 (6d8) radiant damage.
Leadership. Aurelia utters a few inspiring words to one creature she can see within 30 feet of her. If the creature can hear her, it can add a d10 to one attack roll or saving throw it makes before the start of Aurelia's next turn.
Warleader's Helix (Recharge 5-6). Ranged Spell Attack: +17 to hit, range 60 ft., one creature. Hit: 54 (12d8) radiant damage, and Aurelia can choose another creature she can see within 10 feet of the target. The second creature regains 27 (6d8) hit points.
REACTIONS
Parry. Aurelia adds 7 to her AC against one melee attack that would hit her. To do so, Aurelia must see the attacker and be wielding a melee weapon.
Unyielding. When Aurelia is subjected to an effect that would move her, knock her prone, or both, she can use her reaction to be neither moved nor knocked prone.
LEGENDARY ACTIONS
Aurelia can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Aurelia regains spent legendary actions at the start of her turn.
Command Allies. Aurelia chooses up to three creatures she can see within 30 feet of her. If a chosen creature can see or hear Aurelia, it can immediately use its reaction to make one weapon attack, with advantage on the attack roll.
Longsword Attack (Costs 2 Actions). Aurelia makes one longsword attack.
Frighten Foes (Costs 3 Actions). Aurelia targets up to five creatures she can see within 30 feet of her. Each target must succeed on a DC 25 Wisdom saving throw or be frightened of her until the end of her next turn. Any target within 5 feet of Aurelia has disadvantage on the saving throw.
=== Firefist | 232L
Medium humanoid (any race), lawful good
Armor Class 18 (plate)
Hit Points 117 (18d8 + 36)
Speed 30 ft.
STR 16 (+3) DEX 10 (+0) CON 14 (+2) INT 11 (+0) WIS 17 (+3) CHA 13 (+1)
Saving Throws Con +5, Wis +6
Skills Intimidation +4, Religion +3
Senses passive Perception 13
Languages any one language (usually Common)
Challenge 7 (2,900 XP)
Spellcasting. The firefist is a 9th-level Boros spellcaster. Its spellcasting ability is Wisdom (spell save DC 14, +6 to hit with spell attacks). It has the following cleric spells prepared: Cantrips (at will): fire bolt, light, sacred flame, spare the dying 1st level (4 slots): guiding bolt, healing word, heroism, shield of faith 2nd level (3 slots): lesser restoration, scorching ray 3rd level (3 slots): blinding smite, crusader's mantle, revivify 4th level (3 slots): banishment, wall of fire 5th level (1 slot): flame strike
ACTIONS
Multiattack. The firefist makes two greatsword attacks.
Greatsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.
REACTIONS
Guided Attack (Recharges after a Short or Long Rest). When the firefist or one creature it can see within 30 feet of it makes an attack roll, the firefist grants a +10 bonus to that roll.
=== Frontline Medic | 232R
Medium humanoid (any race), lawful good
Armor Class 20 (plate, shield)
Hit Points 19 (3d8 + 6)
Speed 30 ft.
STR 15 (+2) DEX 10 (+0) CON 14 (+2) INT 10 (+0) WIS 13 (+1) CHA 12 (+1)
Skills Medicine +5, Perception +3
Senses passive Perception 13
Languages any one language (usually Common)
Challenge 1/4 (50 XP)
Spellcasting. The medic is a 3rd-level Boros spellcaster. Its spellcasting ability is Wisdom (spell save DC 11). The medic has the following cleric spells prepared: Cantrips (at will): mending, resistance, spare the dying 1st level (4 slots): cure wounds, sanctuary 2nd level (2 slots): aid, lesser restoration
ACTIONS
Spear. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.
=== Reckoner | 232R
Medium humanoid (any race), lawful neutral
Armor Class 18 (plate)
Hit Points 52 (8d8 + 16)
Speed 30 ft.
STR 16 (+3) DEX 12 (+1) CON 15 (+2) INT 15 (+2) WIS 12 (+1) CHA 10 (+0)
Skills Arcana +4, Intimidation +2, Perception +3
Senses passive Perception 13
Languages Common plus any one language
Challenge 4 (1,100 XP)
First Strike. The reckoner has advantage on initiative rolls.
Spellcasting. The reckoner is a 5th-level Boros spellcaster. Its spellcasting ability is Intelligence (spell save DC 12, +4 to hit with spell attacks). The reckoner has the following wizard spells prepared: Cantrips (at will): blade ward, light, message, shocking grasp 1st level (4 slots): guiding bolt, shield, thunderwave, witch bolt 2nd level (3 slots): blur, levitate 3rd level (2 slots): lightning bolt
ACTIONS
Longsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.
REACTIONS
Lightning Backlash (Recharge 5-6). When a creature hits the reckoner with an attack, the attacker takes lightning damage equal to half the damage dealt by the attack.
=== Lazav | 233L
Medium monstrosity (shapechanger), neutral evil
Armor Class 18 (natural armor)
Hit Points 204 (24d8 + 96)
Speed 40 ft.
STR 16 (+3) DEX 24 (+7) CON 18 (+4) INT 22 (+6) WIS 20 (+5) CHA 22 (+6)
Saving Throws Dex +13, Int +12, Wis +11, Cha +12
Skills Deception +18, Insight +11, Perception +11, Stealth +19
Damage Resistances necrotic, psychic
Damage Immunities poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 120 ft., passive Perception 21
Languages Common, thieves' cant
Challenge 17 (18,000 XP)
Elusive. No attack roll has advantage against Lazav unless he is incapacitated.
Innate Spellcasting. Lazav's innate spellcasting ability is Intelligence (spell save DC 20). He can innately cast the following spells, requiring no material components: At will: detect thoughts, encode thoughts (see chapter 2), freedom of movement, vicious mockery (4d4 psychic damage) 3/day each: blur, confusion, mirror image 1/day each: modify memory, Rary's telepathic bond
Legendary Resistance (3/Day). If Lazav fails a saving throw, he can choose to succeed instead.
Shapechanger Savant. Lazav can use a bonus action to polymorph into a Small or Medium humanoid he has seen. His statistics, other than his size, are the same in each form. Any equipment he is wearing or carrying isn't transformed.
Psychic Defenses. Unless Lazav is incapacitated, he is immune to magic that allows other creatures to read his thoughts, determine whether he is lying, know his alignment, or know his creature type. Creatures can telepathically communicate with Lazav only if he allows it.
ACTIONS
Multiattack. Lazav makes three shortsword attacks.
Shortsword. Melee Weapon Attack: +13 to hit, reach 5 ft., one target. Hit: 10 (1d6 + 7) piercing damage plus 10 (3d6) psychic damage, and the target has disadvantage on the next attack roll it makes before Lazav's next turn.
LEGENDARY ACTIONS
Lazav can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Lazav regains spent legendary actions at the start of his turn.
Attack. Lazav makes a weapon attack.
Cast a Spell (Costs 2 Actions). Lazav casts one of his innate spells.
Shifting Nightmare (Costs 3 Actions). Lazav rapidly takes the form of several nightmarish creatures, lashing out at all nearby. Each creature within 10 feet of Lazav must succeed on a DC 21 Dexterity saving throw or take 18 (4d8) damage of a type chosen by Lazav: acid, cold, fire, lightning, or necrotic.
=== Mind Mage | 234L
Medium humanoid (any race), neutral evil
Armor Class 12 (15 with mage armor)
Hit Points 49 (11d8)
Speed 30 ft.
STR 10 (+1) DEX 14 (+2) CON 10 (+0) INT 20 (+5) WIS 15 (+2) CHA 16 (+3)
Saving Throws Int +8, Wis +5
Skills Arcana +8, Deception +6, Insight +5, Persuasion +6
Senses passive Perception 12
Languages Common plus any four languages
Challenge 5 (1,800 XP)
Special Equipment. The mage wears a spies' murmur (see chapter 5).
Innate Spellcasting (Psionics). The mage's spellcasting ability is Intelligence (spell save DC 16). It can innately cast the following spells, requiring no components: At will: encode thoughts (see chapter 2), friends 3/day each: charm person, detect thoughts, mage armor, sleep, suggestion 1/day each: dominate person, mass suggestion, modify memory
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Thought Spy | 234R
Medium humanoid (any race), neutral evil
Armor Class 13 (leather armor)
Hit Points 27 (6d8)
Speed 30 ft.
STR 11 (+0) DEX 14 (+2) CON 10 (+0) INT 16 (+3) WIS 13 (+1) CHA 14 (+2)
Skills Deception +6, Insight +3, Investigation +5, Perception +3, Sleight of Hand +4, Stealth +4
Senses darkvision 30 ft., passive Perception 13
Languages Common plus any one language
Challenge 1 (200 XP)
Cunning Action. On each of its turns, the thought spy can use a bonus action to take the Dash, Disengage, or Hide action.
Innate Spellcasting (Psionics). The thought spy's innate spellcasting ability is Intelligence (spell save DC 13). The thought spy can innately cast the following spells, requiring no components: At will: charm person, disguise self, encode thoughts (see chapter 2) 1/day each: blur, detect thoughts, gaseous form
ACTIONS
Multiattack. The thought spy makes two melee attacks, or it makes three ranged attacks with its daggers.
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Rapier. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
=== Golgari Shaman | 237L
Medium humanoid (elf), neutral evil
Armor Class 14 (hide armor)
Hit Points 88 (16d8 + 16)
Speed 30 ft.
STR 11 (+0) DEX 15 (+2) CON 12 (+1) INT 12 (+1) WIS 17 (+3) CHA 16 (+3)
Saving Throws Con +4, Wis +6
Skills Arcana +4, Insight +6, Nature +4, Religion +4
Senses darkvision 60 ft., passive Perception 13
Languages Common, Elvish
Challenge 5 (1,800 XP)
Fey Ancestry. The shaman has advantage on saving throws against being charmed, and magic can't put it to sleep.
Spellcasting. The shaman is an 8th-level Golgari spellcaster. Its spellcasting ability is Wisdom (spell save DC 14, +6 to hit with spell attacks). The shaman has the following druid spells prepared: Cantrips (at will): poison spray, shillelagh, thorn whip 1st level (4 slots): cure wounds, entangle, ray of sickness 2nd level (3 slots): pass without trace, ray of enfeeblement, spike growth 3rd level (3 slots): animate dead, dispel magic, plant growth 4th level (2 slots): blight, giant insect
ACTIONS
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage if used with two hands.
Fungal Rot. Melee Spell Attack: +6 to hit, reach 5 ft., one target. Hit: 9 (2d8) necrotic damage, and the target must make a DC 14 Constitution saving throw, taking 18 (4d8) poison damage on a failed save, or half as much damage on a successful one.
REACTIONS
Feed on Death. When a creature within 30 feet of the shaman drops to 0 hit points, the shaman gains 5 (1d10) temporary hit points.
=== Borborygmos | 239L
Huge giant, chaotic neutral
Armor Class 14 (natural armor)
Hit Points 270 (20d12 + 140)
Speed 40 ft.
STR 24 (+7) DEX 11 (+0) CON 24 (+7) INT 8 (-1) WIS 17 (+3) CHA 16 (+3)
Saving Throws Str +13, Con +13, Wis +9
Skills Athletics +13, Insight +9, Survival +9
Damage Resistances poison, psychic
Condition Immunities charmed, frightened
Senses tremorsense 60 ft., passive Perception 13
Languages Common, Giant
Challenge 18 (20,000 XP)
Legendary Resistance (3/Day). If Borborygmos fails a saving throw, he can choose to succeed instead.
Poor Depth Perception. Borborygmos has disadvantage on any attack roll against a target more than 30 feet away.
Siege Monster. Borborygmos deals double damage to objects and structures.
ACTIONS
Multiattack. Borborygmos can use his Frightful Presence. He also makes two attacks: one with his maul and one with his stomp.
Maul. Melee Weapon Attack: +13 to hit, reach 10 ft., one target. Hit: 28 (6d6 + 7) bludgeoning damage. If the target is a creature, it must succeed on a DC 21 Strength saving throw or be knocked prone.
Stomp. Melee Weapon Attack: +13 to hit, reach 5 ft., one target. Hit: 18 (2d10 + 7) bludgeoning damage.
Rock. Ranged Weapon Attack: +13 to hit, range 30/120 ft., one target. Hit: 29 (4d10 + 7) bludgeoning damage.
Frightful Presence. Each creature of Borborygmos's choice that is within 60 feet of him and can see or hear him must succeed on a DC 17 Wisdom saving throw or become frightened of him for 1 minute. The frightened creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to Borborygmos's Frightful Presence for the next 24 hours.
LEGENDARY ACTIONS
Borborygmos can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Borborygmos regains spent legendary actions at the start of his turn.
Attack. Borborygmos makes a weapon attack.
Bellow (Costs 2 Actions). Borborygmos yells menacingly at one creature he can see within 60 feet of him. That creature must succeed on a DC 17 Wisdom saving throw or become frightened of him for 1 minute. If the creature is already frightened, it becomes stunned instead. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to Borborygmos's Bellow for the next 24 hours.
Wide Berth (Costs 3 Actions). Borborygmos moves up to half his speed and can move through the space of any creature smaller than Huge. The first time Borborygmos enters a creature's space during this move, the creature must make a DC 21 Dexterity saving throw. If the saving throw succeeds, the creature is pushed 5 feet away from Borborygmos. If the saving throw fails, that creature is knocked prone, and Borborygmos can make a stomp attack against it.
=== Anarch | 240L
Small or Medium humanoid (any race), chaotic neutral
Armor Class 13 (hide armor)
Hit Points 11 (2d8 + 2)
Speed 30 ft.
STR 14 (+2) DEX 13 (+1) CON 12 (+1) INT 9 (-1) WIS 11 (+0) CHA 10 (+0)
Skills Perception +2, Survival +2
Senses passive Perception 12
Languages any one language (usually Common)
Challenge 1/4 (50 XP)
Aggressive. As a bonus action, the anarch can move up to its speed toward a hostile creature it can see.
Siege Monster. The anarch deals double damage to objects and structures.
ACTIONS
Spiked Club. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage, or 7 (1d10 + 2) piercing damage if used with two hands.
=== Druid of the Old Ways | 240L
Medium humanoid (any race), chaotic neutral
Armor Class 14 (hide armor)
Hit Points 90 (12d8 + 36)
Speed 30 ft.
STR 11 (+0) DEX 15 (+2) CON 16 (+3) INT 10 (+0) WIS 20 (+5) CHA 14 (+2)
Saving Throws Dex +5, Con +6, Wis +8
Skills Nature +3, Perception +8, Survival +8
Senses passive Perception 18
Languages Common, Druidic
Challenge 7 (2,900 XP)
Siege Monster. The druid deals double damage to objects and structures.
Speak with Beasts and Plants. The druid can communicate with beasts and plants as if they shared a language.
Spellcasting. The druid is a 12th-level Gruul spellcaster. Its spellcasting ability is Wisdom (spell save DC 16, +8 to hit with spell attacks). It has the following druid spells prepared: Cantrips (at will): druidcraft, produce fire, resistance, thorn whip 1st level (4 slots): cure wounds, faerie fire, thunderwave 2nd level (3 slots): beast sense, flame blade, pass without trace 3rd level (3 slots): conjure animals, dispel magic, plant growth 4th level (3 slots): dominate beast, freedom of movement, wall of fire 5th level (2 slots): commune with nature, conjure elemental, scrying 6th level (1 slot): transport via plants, wall of thorns
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage, or 4 (1d8) bludgeoning damage if used with two hands.
=== Rubblebelt Stalker | 240R
Medium humanoid (any race), chaotic neutral
Armor Class 14 (piecemeal armor)
Hit Points 11 (2d8 + 2)
Speed 30 ft., climb 30 ft.
STR 10 (+0) DEX 15 (+2) CON 12 (+1) INT 10 (+0) WIS 14 (+2) CHA 8 (-1)
Skills Athletics +2, Perception +4, Stealth +4
Senses passive Perception 14
Languages any one language (usually Common)
Challenge 1/2 (100 XP)
Ambusher. In the first round of a combat, the stalker has advantage on attack rolls against any creature that hasn't taken a turn yet.
Nimble Escape. The stalker can take the Disengage or Hide action as a bonus action on each of its turns.
Ruin Dweller. The stalker has advantage on Dexterity (Stealth) checks made to hide in ruins, and its speed is not reduced in difficult terrain composed of rubble.
Siege Monster. The stalker deals double damage to objects and structures.
ACTIONS
Multiattack. The stalker makes three attacks with its shortsword.
Shortsword. Melee Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Niv-Mizzet | 242L
Gargantuan dragon, chaotic neutral
Armor Class 22 (natural armor)
Hit Points 370 (19d20 + 171)
Speed 40 ft., climb 30 ft., fly 80 ft.
STR 29 (+9) DEX 14 (+2) CON 29 (+9) INT 30 (+10) WIS 17 (+3) CHA 25 (+7)
Saving Throws Con +17, Int +18, Wis +11
Skills Arcana +18, Insight +11, Perception +11
Damage Resistances cold, psychic, thunder
Damage Immunities fire, lightning
Condition Immunities charmed
Senses blindsight 60 ft., darkvision 120 ft., passive Perception 21
Languages Common, Draconic
Challenge 26 (90,000 XP)
Legendary Resistance (3/Day). If Niv-Mizzet fails a saving throw, he can choose to succeed instead.
Locus of the Firemind. Niv-Mizzet can maintain concentration on two different spells at the same time. In addition, he has advantage on saving throws to maintain concentration on spells.
Magic Resistance. Niv-Mizzet has advantage on saving throws against spells and other magical effects.
Master Chemister. When Niv-Mizzet casts a spell that deals damage, he can change the spell's damage to cold, fire, force, lightning, or thunder.
Spellcasting. Niv-Mizzet is a 20th-level Izzet spellcaster. His spellcasting ability is Intelligence (spell save DC 26, +18 to hit with spell attacks). He has the following wizard spells prepared: Cantrips (at will): fire bolt, light, prestidigitation, ray of frost, shocking grasp 1st level (4 slots): detect magic, magic missile, shield, thunderwave, unseen servant 2nd level (3 slots): blur, enlarge/reduce, flaming sphere, scorching ray 3rd level (3 slots): counterspell, fireball, hold person, lightning bolt, slow 4th level (3 slots): confusion, dimension door, fabricate 5th level (2 slots): conjure elemental, polymorph, wall of fire, wall of force 6th level (1 slot): chain lightning, disintegrate, true seeing 7th level (1 slot): project image, reverse gravity, teleport 8th level (1 slot): control weather, maze, power word stun 9th level (1 slot): prismatic wall
ACTIONS
Multiattack. Niv-Mizzet makes three attacks: one with his bite and two with his claws.
Bite. Melee Weapon Attack: +17 to hit, reach 15 ft., one target. Hit: 18 (2d8 + 9) piercing damage plus 14 (4d6) fire damage.
Claw. Melee Weapon Attack: +17 to hit, reach 10 ft., one target. Hit: 14 (2d4 + 9) slashing damage.
Tail. Melee Weapon Attack: +17 to hit, reach 20 ft., one target. Hit: 16 (2d6 + 9) bludgeoning damage.
Fire Breath (Recharge 5-6). Niv-Mizzet exhales fire in a 90-foot cone. Each creature in that area must make a DC 25 Dexterity saving throw, taking 91 (26d6) fire damage on a failed save, or half as much damage on a successful one.
LEGENDARY ACTIONS
Niv-Mizzet can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Niv-Mizzet regains spent legendary actions at the start of his turn.
Cantrip. Niv-Mizzet casts one of his cantrips.
Tail Attack. Niv-Mizzet makes a tail attack.
Wing Attack (Costs 2 Actions). Niv-Mizzet beats his wings. Each creature within 15 feet of him must succeed on a DC 25 Dexterity saving throw or take 14 (2d4 + 9) bludgeoning damage and be knocked prone. Niv-Mizzet can then fly up to half his flying speed.
Dracogenius (Costs 3 Actions). Niv-Mizzet regains a spell slot of 3rd level or lower.
=== Scorchbringer Guard | 244R
Medium humanoid (any race), chaotic neutral
Armor Class 16 (breastplate)
Hit Points 11 (2d8 + 2)
Speed 30 ft.
STR 13 (+1) DEX 14 (+2) CON 12 (+1) INT 10 (+0) WIS 9 (-1) CHA 10 (+0)
Senses passive Perception 9
Languages any one language (usually Common)
Challenge 1/2 (100 XP)
Explosive Tank. When the guard dies, or if it rolls a 1 when checking whether its Scorchbringer action recharges, the tank on its back explodes in a 10-foot radius sphere. Each creature in that area must make a DC 12 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one. The explosion ignites flammable objects that aren't being worn or carried, and it destroys the scorchbringer.
ACTIONS
Light Hammer. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
Scorchbringer (Recharge 4-6). The guard's scorchbringer spouts a stream of flame in a line that is 30 feet long and 5 feet wide. Each creature in the line must make a DC 12 Dexterity saving throw, taking 7 (2d6) fire damage on a failed save, or half as much damage on a successful one.
=== Blood Witch | 249L
Medium humanoid (any race), chaotic evil
Armor Class 12 (15 with mage armor)
Hit Points 78 (12d8 + 24)
Speed 30 ft.
STR 16 (+3) DEX 14 (+2) CON 15 (+2) INT 13 (+1) WIS 9 (-1) CHA 19 (+4)
Saving Throws Wis +2, Cha +7
Skills Arcana +4, Intimidation +7, Perception +2, Stealth +5
Damage Resistances psychic
Senses darkvision 120 ft., passive Perception 12
Languages Abyssal plus any one language (usually Common)
Challenge 7 (2,900 XP)
Blood Witch Dance. The witch can use a bonus action to control the movement of one creature cursed by its hex spell that it can see within 30 feet of it. The creature must succeed on a DC 15 Charisma saving throw or use its reaction to move up to 30 feet in a direction of the witch's choice.
Devil's Sight. Magical darkness doesn't impede the witch's darkvision.
Innate Spellcasting. The witch's innate spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). The witch can innately cast the following spells, requiring no material components: At will: alter self, detect magic, eldritch blast (at 11th level), false life, levitate (self only), mage armor (self only) 1/day each: circle of death, enthrall, suggestion 3/day each: hellish rebuke, hex, scorching ray (at 3rd level)
ACTIONS
Multiattack. The witch makes two attacks: one with its longsword and one with its shortsword.
Longsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage.
Shortsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
=== Rakdos Lampooner | 249R
Medium humanoid (any race), chaotic evil
Armor Class 12 (leather armor)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 11 (+0) DEX 12 (+1) CON 13 (+1) INT 12 (+1) WIS 9 (-1) CHA 18 (+4)
Skills Deception +6, Performance +6
Senses passive Perception 9
Languages Common plus any one language
Challenge 2 (450 XP)
Spellcasting. The lampooner is a 4th-level Rakdos spellcaster. Its spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). It knows the following bard spells: Cantrips (at will): dancing lights, minor illusion, vicious mockery 1st level (4 slots): bane, dissonant whispers, silent image, Tasha's hideous laughter, thunderwave 2nd level (3 slots): crown of madness, enthrall, suggestion
ACTIONS
Club. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d4) bludgeoning damage.
=== Trostani | 253L
Large fey, neutral good
Armor Class 17 (natural armor)
Hit Points 252 (24d10 + 120)
Speed 30 ft.
STR 19 (+5) DEX 14 (+2) CON 20 (+5) INT 16 (+3) WIS 30 (+10) CHA 25 (+7)
Saving Throws Con +11, Wis +16, Cha +13
Skills Arcana +9, Insight +16, Nature +9, Perception +16, Persuasion +13
Condition Immunities charmed, grappled
Senses darkvision 120 ft., passive Perception 26
Languages Common, Druidic, Elvish, Sylvan
Challenge 18 (20,000 XP)
Innate Spellcasting. Trostani's innate spellcasting ability is Wisdom (spell save DC 24). She can innately cast the following spells, requiring no material components: At will: dispel magic, druidcraft 3/day each: bless, conjure animals, giant insect, moonbeam, plant growth, spike growth, suggestion 1/day each: conjure fey, mass cure wounds
Legendary Resistance (3/Day). If Trostani fails a saving throw, she can choose to succeed instead.
Magic Resistance. Trostani has advantage on saving throws against spells and other magical effects.
Magic Weapons. Trostani's weapon attacks are magical.
Speak with Beasts and Plants. Trostani can communicate with beasts and plants as if they shared a language.
Tree Stride. Once on her turn, Trostani can use 10 feet of her movement to step magically into one living tree within her reach and emerge from a second living tree within 60 feet of the first tree, appearing in an unoccupied space within 5 feet of the second tree. Both trees must be Large or bigger.
ACTIONS
Multiattack. Trostani takes three actions: she uses Constrict and Touch of Order, and she casts a spell with a casting time of 1 action.
Constrict. Melee Weapon Attack: +11 to hit, reach 5 ft., one creature. Hit: 15 (3d6 + 5) bludgeoning damage, and the target is grappled (escape DC 19). Until this grapple ends, the target is restrained. Trostani can grapple no more than three targets at a time.
Touch of Order. Melee Spell Attack: +16 to hit, reach 5 ft., one creature. Hit: 23 (3d8 + 10) radiant damage, and Trostani can choose one magic item she can see in the target's possession. Unless it's an artifact, the item's magic is suppressed until the start of Trostani's next turn.
Wrath of Mat'Selesnya (Recharge 5-6). Trostani conjures a momentary whirl of branches and vines at a point she can see within 60 feet of her. Each creature in a 30-foot cube on that point must make a DC 24 Dexterity saving throw, taking 21 (6d6) bludgeoning damage and 21 (6d6) slashing damage on a failed save, or half as much damage on a successful one.
LEGENDARY ACTIONS
Trostani can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Trostani regains spent legendary actions at the start of her turn.
Voice of Harmony. Trostani makes one melee attack, with advantage on the attack roll.
Voice of Life. Trostani bestows 20 temporary hit points on another creature she can see within 120 feet of her.
Voice of Order. Trostani casts dispel magic.
Chorus of the Conclave (Costs 2 Actions). Trostani casts suggestion. This counts as one of her daily uses of the spell.
Awaken Grove Guardians (Costs 3 Actions). Trostani animates one or two trees she can see within 120 feet of her, causing them to uproot themselves and become awakened trees (see the Monster Manual for their stat blocks) for 1 minute or until Trostani uses a bonus action to end the effect. These trees understand Druidic and obey Trostani's spoken commands, but can't speak. If she issues no commands to them, the trees do nothing but follow her and take the Dodge action.
=== Horncaller | 254L
Medium humanoid (any race), lawful good
Armor Class 13 (hide armor)
Hit Points 39 (6d8 + 12)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 14 (+2) INT 10 (+0) WIS 14 (+2) CHA 13 (+1)
Skills Animal Handling +4, Nature +2, Perception +4
Senses passive Perception 14
Languages Common plus any one language
Challenge 1 (200 XP)
Innate Spellcasting. The horncaller's innate spellcasting ability is Wisdom (spell save DC 14). The horncaller can innately cast the following spells, requiring no material components: 1/day each: bless, conjure animals
Speak with Beasts. The horncaller can communicate with beasts as if they shared a language.
ACTIONS
Multiattack. The horncaller makes two melee attacks with its staff and uses One with the Worldsoul.
Staff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) bludgeoning damage if used with two hands.
One with the Worldsoul. The horncaller chooses one beast it can see within 30 feet of it. If the beast can hear the horncaller, the beast uses its reaction to make one melee attack against a target that the horncaller can see.
=== Zegana | 256L
Medium humanoid (merfolk), lawful neutral
Armor Class 16 (natural armor)
Hit Points 130 (20d8 + 40)
Speed 30 ft., swim 40 ft.
STR 11 (+0) DEX 14 (+2) CON 14 (+2) INT 20 (+5) WIS 18 (+4) CHA 16 (+3)
Saving Throws Int +10, Wis +9
Skills Insight +9, Nature +10, Perception +9
Damage Resistances cold, poison
Senses darkvision 60 ft., passive Perception 19
Languages Common, Elvish, Merfolk
Challenge 16 (15,000 XP)
Amphibious. Zegana can breathe air and water.
Legendary Resistance (3/Day). If Zegana fails a saving throw, she can choose to succeed instead.
Magic Resistance. Zegana has advantage on saving throws against spells and other magical effects.
Spellcasting. Zegana is a 15th-level Simic spellcaster. Her spellcasting ability is Intelligence (spell save DC 18, +10 to hit with spell attacks). She has the following wizard spells prepared: Cantrips (at will): acid splash, druidcraft, ray of frost, shape water 1st level (4 slots): color spray, expeditious retreat, fog cloud, shield 2nd level (3 slots): enlarge/reduce, gust of wind 3rd level (3 slots): counterspell, fly, slow 4th level (3 slots): control water, ice storm, polymorph 5th level (2 slots): conjure elemental, creation 6th level (1 slot): move earth, wall of ice 7th level (1 slot): prismatic spray, teleport 8th level (1 slot): control weather, dominate monster
ACTIONS
Prime Speaker's Trident. Melee or Ranged Weapon Attack: +10 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 12 (2d6 + 5) piercing damage, and the trident emits a thunderous boom. Each creature in a 15-foot cube originating from the prongs of the trident must make a DC 18 Constitution saving throw. On a failed save, the creature takes 9 (2d8) thunder damage and is pushed 10 feet away from Zegana. If the creature is underwater, the damage is increased to 13 (3d8). On a successful save, the creature takes half as much damage and isn't pushed.
Deluge (Recharge 4-6). Zegana conjures a wave of water that crashes down on an area within 120 feet of her. The area can be up to 30 feet long, up to 10 feet wide, and up to 10 feet tall. Each creature in that area must make a DC 18 Dexterity saving throw. On a failed save, a creature takes 18 (4d8) bludgeoning damage and is knocked prone. On a successful save, a creature takes half as much damage and isn't knocked prone. The water spreads out across the ground, extinguishing unprotected flames it comes in contact with, and then vanishes.
LEGENDARY ACTIONS
Zegana can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Zegana regains spent legendary actions at the start of her turn.
Adaptive Skin. Zegana gains resistance to one damage type of her choice—acid, fire, lightning, or thunder—until the start of her next turn.
Trident. Zegana makes one melee attack with the Prime Speaker's Trident.
Enlarge (Costs 2 Actions). Zegana casts enlarge/reduce on herself, using the enlarge option, without expending a spell slot.
Deluge (Costs 3 Actions). Zegana uses Deluge, if available.
=== Biomancer | 257L
Medium humanoid (any race), neutral good
Armor Class 17 (splint)
Hit Points 110 (17d8 + 34)
Speed 30 ft.
STR 10 (+0) DEX 15 (+2) CON 14 (+2) INT 20 (+5) WIS 14 (+2) CHA 15 (+2)
Saving Throws Int +9, Wis +6
Skills Arcana +9, Nature +9
Senses passive Perception 12
Languages Common plus any one language
Challenge 10 (5,900 XP)
Bolstering Presence. The biomancer magically emanates life-giving energy within 30 feet of itself. Any ally of the biomancer that starts its turn there regains 5 (1d10) hit points.
Magic Resistance. The biomancer has advantage on saving throws against spells and other magical effects.
Spellcasting. The biomancer is a 16th-level Simic spellcaster. Its spellcasting ability is Intelligence (spell save DC 17, +9 to hit with spell attacks). The biomancer has the following wizard spells prepared: Cantrips (at will): acid splash, light, mending, poison spray, shocking grasp 1st level (4 slots): detect magic, grease, shield 2nd level (3 slots): alter self, darkvision, enlarge/reduce, hold person 3rd level (3 slots): counterspell, dispel magic, haste, protection from energy 4th level (3 slots): confusion, conjure minor elementals, polymorph 5th level (2 slots): cone of cold, creation, hold monster 6th level (1 slot): move earth, wall of ice 7th level (1 slot): prismatic spray 8th level (1 slot): control weather
ACTIONS
Scimitar. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
=== Felidar | 200L
Large celestial, lawful neutral
Armor Class 17 (natural armor)
Hit Points 93 (11d10 + 33)
Speed 40 ft.
STR 19 (+4) DEX 16 (+3) CON 17 (+3) INT 10 (+0) WIS 17 (+3) CHA 14 (+2)
Saving Throws Dex +6, Wis +6, Cha +5
Skills Insight +6, Perception +6
Senses truesight 120 ft., passive Perception 16
Languages understands Celestial and Common but can't speak
Challenge 5 (1,800 XP)
Bonding. The felidar can magically bond with one creature it can see, right after spending at least 1 hour observing that creature while within 30 feet of it. The bond lasts until the felidar bonds with a different creature or until the bonded creature dies. This bond has the following effects: • The felidar and the bonded creature can communicate telepathically with each other at a distance of up to 100 feet. • The felidar can sense the direction and distance to the bonded creature if they're on the same plane of existence. • As an action, the felidar or the bonded creature can sense what the other sees and hears, during which time it loses its own sight and hearing. This effect lasts until the start of its next turn.
Keen Hearing and Sight. The felidar has advantage on Wisdom (Perception) checks that rely on hearing or sight.
Pounce. If the felidar moves at least 20 feet straight toward a creature and hits it with a claw attack on the same turn, that target must succeed on a DC 15 Strength saving throw or be knocked prone. If the target is prone, the felidar can make one claw attack against it as a bonus action.
ACTIONS
Multiattack. The felidar makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 17 (3d8 + 4) piercing damage.
Claws. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 14 (3d6 + 4) slashing damage.
=== Blistercoil Weird | 208L
Medium elemental, chaotic neutral
Armor Class 13
Hit Points 45 (7d8 + 14)
Speed 40 ft., swim 60 ft.
STR 16 (+3) DEX 16 (+3) CON 15 (+2) INT 5 (-3) WIS 10 (+0) CHA 7 (-2)
Damage Resistances cold, fire; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities exhaustion, grappled, paralyzed, petrified, poisoned, prone, restrained, unconscious
Senses darkvision 60 ft., passive Perception 10
Languages Draconic
Challenge 4 (1,100 XP)
Feed on Fire. If the weird takes fire damage from a spell or other magical effect, its size increases by one category. If there isn't enough room for the weird to increase in size, it attains the maximum size possible in the space available. While the weird is Large or bigger, it makes Strength checks and saving throws with advantage. If the weird starts its turn at Gargantuan size, the weird releases energy in an explosion. Each creature within 30 feet of the weird must make a DC 12 Dexterity saving throw, taking 28 (8d6) fire damage on a failed save, or half as much damage on a successful one. The explosion ignites flammable objects in the area that aren't being worn or carried. The weird's size then becomes Medium.
Form of Fire and Water. The weird can move through a space as narrow as 1 inch wide without squeezing. In addition, the weird can enter a hostile creature's space and stop there. The first time the weird enters another creature's space on a turn, that creature takes 5 (1d10) fire damage and catches fire; until someone takes an action to douse the fire, the burning creature takes 5 (1d10) fire damage at the start of each of its turns.
Heated Body. A creature that touches the weird or hits it with a melee attack while within 5 feet of it takes 5 (1d10) fire damage.
Illumination. The weird sheds bright light in a 30-foot radius and dim light for an additional 30 feet.
ACTIONS
Slam. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) bludgeoning damage plus 7 (2d6) fire damage, or 11 (2d8 + 3) bludgeoning damage plus 14 (4d6) fire damage if the weird is Large or bigger.
=== Kraul Warrior | 214R
Medium humanoid (kraul), neutral evil
Armor Class 18 (natural armor)
Hit Points 27 (5d8 + 5)
Speed 30 ft., climb 30 ft.
STR 15 (+2) DEX 12 (+1) CON 13 (+1) INT 10 (+0) WIS 11 (+1) CHA 8 (-1)
Senses darkvision 60 ft., passive Perception 11
Languages Kraul, understands Common but can't speak it
Challenge 1/2 (100 XP)
Hive Mind. The kraul is immune to the charmed and frightened conditions while within 30 feet of at least one other kraul.
Pack Tactics. The kraul has advantage on an attack roll against a creature if at least one of the kraul's allies is within 5 feet of the creature and the ally isn't incapacitated.
Spider Climb. The kraul can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Spear. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.
=== Kraul Death Priest | 215L
Medium humanoid (kraul), neutral evil
Armor Class 18 (natural armor)
Hit Points 65 (10d8 + 20)
Speed 30 ft., climb 30 ft., fly 40 ft.
STR 16 (+3) DEX 12 (+1) CON 14 (+2) INT 12 (+1) WIS 15 (+2) CHA 10 (+0)
Saving Throws Con +4, Wis +4
Skills Insight +4, Nature +3, Religion +3
Senses darkvision 60 ft., passive Perception 12
Languages Common, Kraul
Challenge 4 (1,100 XP)
Feed on Death. When a creature within 30 feet of the kraul drops to 0 hit points, the kraul or another creature of its choice within 30 feet of it gains 5 (1d10) temporary hit points, provided the kraul isn't incapacitated.
Hive Mind. The kraul is immune to the charmed and frightened conditions while within 30 feet of at least one other kraul.
Innate Spellcasting. The kraul's innate spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). The kraul can innately cast the following spells, requiring no material components: At will: chill touch, poison spray 3/day each: ray of enfeeblement, ray of sickness 1/day each: animate dead, blight, vampiric touch
Pack Tactics. The kraul has advantage on an attack roll against a creature if at least one of the kraul's allies is within 5 feet of the creature and the ally isn't incapacitated.
Spider Climb. The kraul can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Multiattack. The kraul makes one attack with its quarterstaff and casts one of its spells with a casting time of 1 action.
Quarterstaff. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage, or 7 (1d8 + 3) bludgeoning damage if used with two hands.
=== Hybrid Brute | 218L
Medium humanoid (Simic hybrid), neutral good
Armor Class 18 (natural armor)
Hit Points 52 (8d8 + 16)
Speed 30 ft.
STR 18 (+4) DEX 11 (+0) CON 15 (+2) INT 8 (-1) WIS 11 (+0) CHA 9 (-1)
Senses passive Perception 10
Languages Common plus any one language
Challenge 2 (450 XP)
Amphibious. The hybrid can breathe air and water.
ACTIONS
Multiattack. The hybrid makes two claw attacks.
Claw. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) slashing damage.
=== Hybrid Flier | 218L
Medium humanoid (Simic hybrid), neutral good
Armor Class 13
Hit Points 39 (6d8 + 12)
Speed 30 ft., fly 40 ft.
STR 12 (+1) DEX 16 (+3) CON 14 (+2) INT 11 (+0) WIS 10 (+0) CHA 11 (+0)
Damage Resistances acid
Senses passive Perception 10
Languages Common plus any one language
Challenge 2 (450 XP)
ACTIONS
Multiattack. The hybrid makes two javelin attacks. It can replace one javelin attack with Spit Acid.
Javelin. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
Spit Acid. Ranged Weapon Attack: +5 to hit, range 20/60 ft., one target. Hit: 10 (4d4) acid damage.
=== Hybrid Poisoner | 218R
Medium humanoid (Simic hybrid), neutral good
Armor Class 14
Hit Points 26 (4d8 + 8)
Speed 40 ft.
STR 12 (+1) DEX 19 (+4) CON 14 (+2) INT 12 (+1) WIS 13 (+1) CHA 12 (+1)
Saving Throws Dex +6, Con +4
Skills Athletics +3, Perception +3, Stealth +6
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 30 ft., passive Perception 13
Languages Common plus any one language
Challenge 1 (200 XP)
Assassinate. During its first turn, the hybrid poisoner has advantage on attack rolls against any creature that hasn't taken a turn. Any hit the hybrid scores against a surprised creature is a critical hit.
Poisonous Skin. Any creature that touches the hybrid or hits it with a melee attack while within 5 feet of it takes 3 (1d6) poison damage.
ACTIONS
Toxic Touch. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (2d6) bludgeoning damage, and the target must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. At the end of each of the poisoned target's turns, it must repeat the save, taking 3 (1d6) poison damage on a failed save, or ending the effect on itself on a successful one.
=== Hybrid Shocker | 219L
Medium humanoid (Simic hybrid), neutral good
Armor Class 12
Hit Points 39 (6d8 + 12)
Speed 30 ft.
STR 13 (+1) DEX 14 (+2) CON 14 (+2) INT 10 (+0) WIS 12 (+1) CHA 9 (-1)
Damage Immunities lightning
Senses passive Perception 11
Languages Common plus any one language
Challenge 1 (200 XP)
Electrified Body. Any creature that touches the hybrid or hits it with a melee attack while within 5 feet of it takes 5 (1d10) lightning damage.
Illumination. The hybrid sheds bright light in a 10-foot radius and dim light for an additional 10 feet.
ACTIONS
Multiattack. The hybrid makes two attacks: one with its shocking touch and one with its tentacles.
Shocking Touch. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d8) lightning damage.
Tentacles. Melee Weapon Attack: +4 to hit, reach 15 ft., one creature. Hit: The target is grappled (escape DC 11), and the hybrid pulls the target up to 15 feet straight toward it. Until this grapple ends, the target takes 5 (1d10) lightning damage at the start of each of its turns, and the hybrid shocker can't use its tentacles on another creature.
=== Hybrid Spy | 219R
Medium humanoid (Simic hybrid), neutral good
Armor Class 13
Hit Points 22 (4d8 + 4)
Speed 30 ft., climb 30 ft.
STR 11 (+0) DEX 17 (+3) CON 12 (+1) INT 13 (+1) WIS 14 (+2) CHA 9 (-1)
Skills Perception +4, Stealth +5
Senses darkvision 60 ft., passive Perception 14
Languages Common plus any one language
Challenge 1/2 (100 XP)
Chameleon Skin. The hybrid has advantage on Dexterity (Stealth) checks made to hide.
Spider Climb. The hybrid can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Multiattack. The hybrid makes two shortsword attacks.
Shortsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
=== Skyjek Roc | 220R
Large monstrosity, unaligned
Armor Class 15 (breastplate)
Hit Points 37 (5d10 + 10)
Speed 20 ft., fly 90 ft.
STR 20 (+5) DEX 13 (+1) CON 14 (+2) INT 3 (-4) WIS 10 (+0) CHA 8 (-1)
Saving Throws Dex +3, Wis +2
Skills Perception +2
Senses passive Perception 12
Languages —
Challenge 2 (450 XP)
Keen Sight. The roc has advantage on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The roc makes two attacks: one with its beak and one with its talons.
Beak. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 9 (1d8 + 5) piercing damage.
Talons. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 10 (2d4 + 5) slashing damage.
=== Nivix Cyclops | 217L
Large giant, unaligned
Armor Class 14 (half plate)
Hit Points 115 (10d10 + 60)
Speed 30 ft.
STR 24 (+7) DEX 9 (-1) CON 22 (+6) INT 7 (-2) WIS 10 (+0) CHA 9 (-1)
Saving Throws Con +9, Wis +3
Damage Immunities poison, psychic
Condition Immunities charmed, exhaustion, frightened, paralyzed, petrified, poisoned
Senses darkvision 60 ft., passive Perception 10
Languages Common, Giant
Challenge 8 (3,900 XP)
Magic Resistance. The cyclops has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The cyclops makes two slam attacks.
Slam. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 23 (3d10 + 7) bludgeoning damage.
REACTIONS
Spell Vitalization. Immediately after a creature casts a spell of 1st level or higher within 120 feet of the cyclops, the cyclops can move up to twice its speed without provoking opportunity attacks. It can then make one slam attack against a target of its choice.
=== Undercity Medusa | 223L
Medium monstrosity, neutral evil
Armor Class 16 (natural armor)
Hit Points 120 (16d8 + 48)
Speed 30 ft.
STR 16 (+3) DEX 18 (+4) CON 16 (+3) INT 17 (+3) WIS 12 (+1) CHA 15 (+2)
Skills Deception +5, Insight +4, Perception +4, Stealth +7
Senses darkvision 60 ft., passive Perception 14
Languages Common, Elvish
Challenge 6 (2,300 XP)
Innate Spellcasting. The medusa's innate spellcasting ability is Intelligence (spell save DC 14). The medusa can innately cast the following spells, requiring no material components: 1/day each: expeditious retreat, fog cloud, misty step
Magic Resistance. The medusa has advantage on saving throws against spells and other magical effects.
Surprise Attack. During the first round of combat, the medusa has advantage on attack rolls against any creature that is surprised, and it deals an extra 10 (3d6) damage each time it hits such a creature with an attack.
ACTIONS
Multiattack. The medusa makes two claw attacks. It can also use Petrifying Gaze before or after making these attacks.
Claw. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) slashing damage.
Petrifying Gaze. The medusa fixes its gaze on one creature within 60 feet of it that it can see and that can see its eyes. The target must make a DC 14 Constitution saving throw. If the saving throw fails by 5 or more, the creature is instantly petrified. Otherwise, a creature that fails the save begins to turn to stone and is restrained. The restrained creature must repeat the saving throw at the end of its next turn, becoming petrified on a failure or ending the effect on a success. The petrification lasts until the creature is freed by a greater restoration spell or similar magic.
=== Jarad Vod Savo | 236L
Medium undead, neutral evil
Armor Class 17 (natural armor)
Hit Points 180 (24d8 + 72)
Speed 30 ft.
STR 14 (+2) DEX 16 (+3) CON 16 (+3) INT 20 (+5) WIS 16 (+3) CHA 15 (+2)
Saving Throws Con +10, Int +12, Wis +10
Skills Arcana +12, Insight +10, Perception +10
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, exhausted, frightened, paralyzed, poisoned
Senses darkvision 120 ft., passive Perception 20
Languages Common, Elvish, Kraul
Challenge 22 (41,000 XP)
Legendary Resistance (3/Day). If Jarad fails a saving throw, he can choose to succeed instead.
Magic Resistance. Jarad has advantage on saving throws against spells and other magical effects.
Regeneration. Jarad regains 25 hit points at the start of his turn. If he takes fire or radiant damage, this trait doesn't function at the start of his next turn. He dies only if he starts its turn with 0 hit points and doesn't regenerate.
Spellcasting. Jarad is a 14th-level Golgari spellcaster. His spellcasting ability is Intelligence (spell save DC 20, +12 to hit with spell attacks). Jarad has the following wizard spells prepared: Cantrips (at will): acid splash, chill touch, mage hand, poison spray, prestidigitation 1st level (4 slots): entangle, ray of sickness, sleep 2nd level (3 slots): Melf's acid arrow, ray of enfeeblement, spider climb, web 3rd level (3 slots): animate dead, plant growth, vampiric touch 4th level (3 slots): blight, giant insect, grasping vine 5th level (2 slots): cloudkill, insect plague 6th level (1 slot): circle of death, create undead 7th level (1 slot): finger of death, forcecage
Spore Infusion. Jarad is surrounded by a cloud of spores. As a bonus action, he can cause the spores to deal 11 (2d10) poison damage to a creature he can see within 10 feet of him.
Turn Resistance. Jarad has advantage on saving throws against any effect that turns undead.
Undead Fortitude. If damage reduces Jarad to 0 hit points, he must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, he drops to 1 hit point instead.
ACTIONS
Multiattack. Jarad makes two attacks: one with his Noxious Touch and one with his Staff of Svogthir. He can cast a spell with a casting time of 1 action in place of one of these attacks.
Noxious Touch. Melee Spell Attack: +12 to hit, reach 5 ft., one creature. Hit: 28 (8d6) poison damage, and the target must succeed on a DC 20 Constitution saving throw or be poisoned for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Staff of Svogthir. Melee Weapon Attack: +12 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) bludgeoning damage plus 13 (3d8) poison damage and 13 (3d8) necrotic damage.
LEGENDARY ACTIONS
Jarad can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Jarad regains spent legendary actions at the start of his turn.
Cantrip. Jarad casts one of his cantrips.
Noxious Touch (Costs 2 Actions). Jarad uses Noxious Touch.
Disrupt Life (Costs 3 Actions). Each creature within 30 feet of Jarad must make a DC 20 Constitution saving throw, taking 35 (10d6) necrotic damage on a failed save, or half as much damage on a successful one.
=== Cosmotronic Blastseeker | 243L
Medium humanoid (any race), chaotic neutral
Armor Class 15 (chain shirt)
Hit Points 37 (5d8 + 15)
Speed 30 ft.
STR 14 (+2) DEX 15 (+2) CON 16 (+3) INT 18 (+4) WIS 9 (-1) CHA 12 (+1)
Saving Throws Dex +4, Con +5
Skills Arcana +6, Intimidation +3, Perception +1
Senses passive Perception 11
Languages any one language (usually Common)
Challenge 4 (1,100 XP)
Empowered Spell (3/Day). When the blastseeker rolls damage for a spell, it can reroll up to four dice of damage. It must use the new dice.
Innate Spellcasting. The blastseeker's innate spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The blastseeker can innately cast the following spells, requiring no components other than its Izzet gear, which doesn't function for others: 3/day each: scorching ray, shield, thunderwave 2/day: fireball
Tides of Chaos (1/Day). The blastseeker makes one attack roll, ability check, or saving throw with advantage.
ACTIONS
Warhammer. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) bludgeoning damage, or 7 (1d10 + 2) bludgeoning damage if used with two hands.
=== Counterflux Blastseeker | 243L
Medium humanoid (any race), chaotic neutral
Armor Class 13 (16 with mage armor)
Hit Points 39 (6d8 + 12)
Speed 30 ft.
STR 13 (+1) DEX 16 (+3) CON 15 (+2) INT 18 (+4) WIS 11 (+0) CHA 14 (+2)
Saving Throws Con +4, Wis +2
Skills Arcana +6, Perception +2
Senses passive Perception 12
Languages Common plus any one language
Challenge 2 (450 XP)
Counterflux Overcast (Recharge 5-6). The blastseeker can create an additional effect immediately after casting a spell. Roll a d6 to determine the effect: 1-3. The blastseeker creates a 15-foot-radius invisible sphere centered on itself that lasts until the end of its next turn. Creatures in the sphere have disadvantage on saving throws against spells and other magical effects. 4-6. The blastseeker creates a 15-foot-radius invisible sphere centered on itself that lasts until the end of its next turn. Creatures in the sphere have advantage on saving throws against spells and other magical effects.
Innate Spellcasting. The blastseeker's innate spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The blastseeker can innately cast the following spells, requiring no components other than its Izzet gear, which doesn't function for others: 3/day each: enlarge/reduce, mage armor (self only), scorching ray 1/day each: counterspell, dispel magic, protection from energy
ACTIONS
Rapier. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
=== Flux Blastseeker | 243L
Medium humanoid (any race), chaotic neutral
Armor Class 12 (15 with mage armor)
Hit Points 55 (10d8 + 10)
Speed 30 ft.
STR 10 (+0) DEX 15 (+2) CON 12 (+1) INT 20 (+5) WIS 9 (-1) CHA 14 (+2)
Saving Throws Dex +5, Int +8
Skills Arcana +8, Perception +2
Senses passive Perception 12
Languages Common plus any one language
Challenge 5 (1,800 XP)
Fluxbending Overcast (Recharge 5-6). The blastseeker can create an additional effect immediately after casting a spell. Roll a d6 to determine the effect: 1-3. The blastseeker teleports, swapping places with a creature it can see within 30 feet of it. 4-6. The blastseeker and each creature within 10 feet of it must succeed on a DC 16 Constitution saving throw or take 11 (2d10) thunder damage.
Innate Spellcasting. The blastseeker's innate spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). The blastseeker can innately cast the following spells, requiring no components other than its Izzet gear, which doesn't function for others: 3/day each: mage armor (self only), scorching ray 1/day each: banishment, cone of cold, dimension door, fireball, ice storm
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage, or 4 (1d8) bludgeoning damage if used with two hands.
=== Galvanic Blastseeker | 244L
Medium humanoid (any race), chaotic neutral
Armor Class 13
Hit Points 52 (8d8 + 16)
Speed 30 ft.
STR 10 (+0) DEX 17 (+3) CON 14 (+2) INT 19 (+4) WIS 10 (+0) CHA 13 (+1)
Saving Throws Dex +6
Skills Acrobatics +6, Arcana +7, Perception +3
Damage Resistances lightning, thunder
Senses passive Perception 13
Languages Common and Primordial, plus any one language
Challenge 5 (1,800 XP)
Galvanic Overcast (Recharge 5-6). When the blastseeker casts lightning bolt or thunderwave, it can roll a die. On an odd number, the blastseeker takes 9 (2d8) force damage. On an even number, the spell also deals 9 (2d8) lightning damage to each target that fails its saving throw.
Heart of the Storm. When the blastseeker casts lightning bolt or thunderwave, all other creatures within 10 feet of the blastseeker each take 3 lightning damage.
Innate Spellcasting. The blastseeker's innate spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). The blastseeker can innately cast the following spells, requiring no components other than its Izzet gear, which doesn't function for others: 3/day each: levitate, lightning bolt, thunderwave 1/day: stoneskin
Gust-Propelled Leap. The blastseeker can use a bonus action to fly up to 10 feet without provoking opportunity attacks.
ACTIONS
Spear. Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 3 (1d6) piercing damage, or 4 (1d8) piercing damage if used with two hands to make a melee attack.
=== Obzedat Ghost | 246L
Medium undead, lawful evil
Armor Class 14 (natural armor) plus 1 for each other Obzedat ghost within 30 feet of it
Hit Points 110 (20d8 + 20)
Speed 0 ft., fly 30 ft. (hover)
STR 10 (+0) DEX 10 (+0) CON 13 (+1) INT 18 (+4) WIS 20 (+5) CHA 17 (+3)
Saving Throws Int +7, Wis +8
Skills Insight +8, Perception +8
Damage Resistances acid, cold, fire, lightning, thunder; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities necrotic, poison
Condition Immunities charmed, exhaustion, grappled, paralyzed, petrified, poisoned, prone, restrained
Senses darkvision 60 ft., passive Perception 18
Languages Common
Challenge 8 (3,900 XP)
Council of Five. The ghost has a trait based on who it is, as shown below: Enezesku: Enfeebling Ray. Enezesku's Innate Spellcasting trait includes ray of enfeeblement, which he can cast at will. Fautomni: Undead Fortitude. If damage reduces Fautomni to 0 hit points, he must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, Fautomni drops to 1 hit point instead. Karlov: Unnatural Vigor. When Karlov regains hit points, he has advantage on attack rolls he makes on his next turn. Vuliev: Teleportation. Vuliev's Innate Spellcasting trait includes misty step, which he can cast at will. Xil Xaxosz: Lingering Spite. When Xil Xaxosz is reduced to 0 hit points, his incorporeal form explodes in a burst of necrotic energy. Each creature within 5 feet of him must make a DC 16 Constitution saving throw, taking 14 (4d6) necrotic damage on a failed save, or half as much damage on a successful one.
Ethereal Sight. The ghost can see 60 feet into the Ethereal Plane when it is on the Material Plane, and vice versa.
Incorporeal Movement. The ghost can move through other creatures and objects as if they were difficult terrain. It takes 5 (1d10) force damage if it ends its turn inside an object.
Innate Spellcasting. The ghost's innate spellcasting ability is Wisdom (spell save DC 16, +8 to hit with spell attacks). It can innately cast the following spells, requiring no components: At will: chill touch (at 5th level, and the ghost regains hit points equal to half the amount of damage the target takes) 1/day each: sanctuary, spirit guardians (at 4th level)
Legendary Resistance (1/Day). If the ghost fails a saving throw, it can choose to succeed instead.
ACTIONS
Life Drain. Melee Weapon Attack: +8 to hit, reach 5 ft., one creature. Hit: 18 (4d8) necrotic damage, and the ghost regains hit points equal to half the amount of damage the target takes. The target must succeed on a DC 13 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. The target dies if its hit point maximum is reduced to 0. This reduction to the target's hit point maximum lasts until the target finishes a long rest.
Convene the Ghost Council. The ghost summons the other four members of the Obzedat. At the start of the ghost's next turn, the other members appear in unoccupied spaces within 30 feet of the summoner. The ghosts each roll initiative when they appear.
LEGENDARY ACTIONS
If five Obzedat ghosts are all within 30 feet of each other, they can collectively take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time, and only at the end of another creature's turn. Obzedat ghosts regain spent legendary actions at the start of the turn of the ghost with the highest initiative.
Forced Obedience. A target that all of the Obzedat ghosts can see must succeed on a DC 16 Wisdom saving throw or bow until the end of its next turn. Until this bow ends, the target can't take actions or reactions, and its speed is 0 and can't be increased.
Indentured Spirits (Costs 3 Actions). The Obzedat ghosts conjure 1d6 indentured spirits (described in this chapter) within 60 feet of one of them.
=== Rakdos | 248L
Huge fiend (demon), chaotic evil
Armor Class 20 (natural armor)
Hit Points 300 (24d12 + 144)
Speed 40 ft., fly 80 ft.
STR 26 (+8) DEX 15 (+2) CON 22 (+6) INT 14 (+2) WIS 18 (+4) CHA 30 (+10)
Saving Throws Str +15, Con +13, Wis +11, Cha +17
Skills Intimidation +17, Performance +17, Persuasion +17
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities fire, poison
Condition Immunities charmed, exhausted, frightened, poisoned
Senses truesight 120 ft., passive Perception 14
Languages Abyssal, Common
Challenge 24 (62,000 XP)
Captivating Presence. Any creature that starts its turn within 30 feet of Rakdos must make a DC 25 Wisdom saving throw. On a failed save, the creature becomes charmed by Rakdos for 1 minute or until the creature is farther than 30 feet away from him. On a successful save, the creature becomes immune to Rakdos's Captivating Presence for 24 hours.
Cruel Entertainment. When a creature Rakdos can see within 60 feet of him is reduced to 0 hit points, Rakdos gains 25 temporary hit points.
Innate Spellcasting. Rakdos's spellcasting ability is Charisma (spell save DC 25). He can innately cast hellish rebuke (at 5th level) at will, requiring no material components.
Legendary Resistance (3/Day). If Rakdos fails a saving throw, he can choose to succeed instead.
Magic Resistance. Rakdos has advantage on saving throws against spells and other magical effects.
Magic Weapons. Rakdos's weapon attacks are magical.
ACTIONS
Multiattack. Rakdos makes two attacks with his Curtain-Call Scythe or his claws.
Curtain-Call Scythe. Melee Weapon Attack: +15 to hit, reach 10 ft., one target. Hit: 24 (3d10 + 8) slashing damage plus 13 (3d8) fire damage.
Claw. Melee Weapon Attack: +15 to hit, reach 10 ft., one target. Hit: 17 (2d8 + 8) slashing damage.
LEGENDARY ACTIONS
Rakdos can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Rakdos regains spent legendary actions at the start of his turn.
Sadistic Revelry. Each creature within 60 feet of Rakdos that is his ally or is charmed by him must use its reaction to move up to half its speed toward the creature closest to it that it can see, provided it isn't already within 5 feet of that creature. It then must make one melee attack against that creature if it is able to do so.
Scythe (Costs 2 Actions). Rakdos uses Curtain-Call Scythe.
Touch of Pain (Costs 3 Actions). Rakdos makes a claw attack against one creature within 10 feet of him. The target must succeed on a DC 25 Constitution saving throw or be poisoned for 1 minute. While poisoned in this way, the creature can't maintain concentration on a spell or any other effect that requires concentration. The poisoned creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Rakdos Performer | 250L
Medium humanoid (any race), chaotic evil
Armor Class 13
Hit Points 22 (4d8 + 4)
Speed 40 ft., climb 30 ft.
STR 13 (+1) DEX 17 (+3) CON 12 (+1) INT 10 (+0) WIS 8 (-1) CHA 15 (+2)
Saving Throws Dex +5, Cha +4
Skills Acrobatics +7, Performance +4
Senses passive Perception 9
Languages any one language (usually Common)
Challenge 1 (200 XP)
Nimble. The performer can take the Disengage action as a bonus action on each of its turns.
Performer Type. The performer is one of the following types: blade juggler, fire eater, or high-wire acrobat. The performer's type determines its action options, presented below.
BLADE JUGGLER ACTIONS
Multiattack. The juggler makes three dagger attacks.
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
FIRE EATER ACTIONS
Multiattack. The fire eater makes two attacks with its bladed chain.
Bladed Chain. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Spew Flame (Recharge 4-6). The fire eater exhales flames. Each creature in a 15-foot cone must make a DC 13 Dexterity saving throw, taking 9 (2d8) fire damage on a failed save, or half as much damage on a successful one.
HIGH-WIRE ACROBAT ACTIONS
Multiattack. The acrobat makes two attacks with its barbed pole.
Barbed Pole. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage, and the acrobat can jump up to 20 feet. This movement doesn't provoke opportunity attacks.
"""


ABBR = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills", "Damage Vulnerabilities",
             "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages", "Challenge")
SKILL_ABIL = {"Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str",
              "Deception": "cha", "History": "int", "Insight": "wis", "Intimidation": "cha",
              "Investigation": "int", "Medicine": "wis", "Nature": "int", "Perception": "wis",
              "Performance": "cha", "Persuasion": "cha", "Religion": "int", "Sleight of Hand": "dex",
              "Stealth": "dex", "Survival": "wis"}
CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
         "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
         "28": 120000, "29": 135000, "30": 155000}
HIT_DIE = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}
KIND_RE = re.compile(r"((?:Small or Medium|Tiny|Small|Medium|Large|Huge|Gargantuan)) (\w+)(?: \(([^)]+)\))?")
CONNECT = {"of", "the", "with", "and", "a", "on", "to", "in", "for", "after", "or"}
ATTACK_RE = re.compile(r"(Melee or Ranged|Melee|Ranged) (?:(Weapon|Spell) )?Attack: ([+-]\d+) to hit, (.*?)Hit: (.*)")
SAVE_RE = re.compile(r"DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw")
SPELL_HEAD = re.compile(r"(At will|\d/day(?: each)?|Cantrips \(at will\)|\d(?:st|nd|rd|th) level \(\d+ slots?\)):\s*")


def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def split_blocks():
    out = []
    for line in RAW.splitlines():
        line = line.rstrip()
        if not line:
            continue
        if line.startswith("=== "):
            name, where = line[4:].rsplit(" | ", 1)
            m = re.fullmatch(r"(\d+)([LR])", where)
            out.append({"name": name.strip(), "page": int(m.group(1)), "col": m.group(2), "lines": []})
        else:
            out[-1]["lines"].append(line)
    return out


def item_split(line):
    """'Name (paren). text' -> (name, paren, text), or None when the line does not open a named item."""
    m = re.match(r"^([A-Z][\w'’\-]*(?: [\w'’\-]+){0,6}?)(?: \(([^)]*)\))?\. (.*)$", line)
    if not m:
        return None
    words = m.group(1).split(" ")
    if not all(w[0].isupper() or w in CONNECT for w in words) or words[-1] in CONNECT:
        return None
    return m.group(1), m.group(2) or "", m.group(3)


def split_list(s):
    parts = s.split(";") if ";" in s else [s]
    out = []
    for p in parts:
        p = p.strip()
        if re.search(r"\bfrom\b", p):
            out.append(p)
        else:
            out += [q.strip() for q in p.split(",") if q.strip()]
    return out


def split_outside_parens(s):
    out, depth, cur = [], 0, ""
    for ch in s:
        depth += ch == "("
        depth -= ch == ")"
        if ch == "," and depth == 0:
            out.append(cur)
            cur = ""
        else:
            cur += ch
    out.append(cur)
    return [x.strip() for x in out if x.strip()]


def parse_header(name, typeline, stat, problems):
    kind, align = typeline.rsplit(", ", 1)
    m = KIND_RE.fullmatch(kind)
    if not m:
        raise SystemExit(f"{name}: type line {typeline!r}")
    e = {"size": m.group(1).lower(), "type": m.group(2), "tags": [t.strip() for t in m.group(3).split(",")] if m.group(3) else [],
         "alignment": align}
    am = re.fullmatch(r"(\d+)(?: \((.+)\))?( plus .*)?", stat["Armor Class"])
    e["ac"] = {"value": int(am.group(1))}
    note = "; ".join(x for x in (am.group(2), (am.group(3) or "").strip()) if x)
    if note:
        e["ac"]["note"] = note
    hm = re.fullmatch(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\)", stat["Hit Points"])
    e["hp"] = {"average": int(hm.group(1)), "dice": hm.group(2).replace(" ", "")}
    sp = {}
    for i, part in enumerate(stat["Speed"].split(", ")):
        pm = re.fullmatch(r"(?:(fly|swim|climb|burrow) )?(\d+) ft\.( \(hover\))?", part)
        if not pm or (pm.group(1) is None and i > 0):
            raise SystemExit(f"{name}: speed part {part!r}")
        sp[pm.group(1) or "walk"] = int(pm.group(2))
        if pm.group(3):
            sp["hover"] = 1
    e["speed"] = sp
    found = re.findall(r"(STR|DEX|CON|INT|WIS|CHA) (\d+) \(([+-]\d+)\)", "STR " + stat["STR"])
    if [f[0] for f in found] != ["STR", "DEX", "CON", "INT", "WIS", "CHA"]:
        raise SystemExit(f"{name}: ability line {stat['STR']!r}")
    e["abilities"] = {}
    for ab, score, pm in found:
        e["abilities"][ab.lower()] = int(score)
        if mod(int(score)) != int(pm):
            problems.append(f"ability {ab.lower()} {score} printed mod {pm}")
    e["saves"] = {}
    for part in stat.get("Saving Throws", "").split(", ") if "Saving Throws" in stat else []:
        pm = re.fullmatch(r"(Str|Dex|Con|Int|Wis|Cha) ([+-]\d+)", part)
        if not pm:
            raise SystemExit(f"{name}: save {part!r}")
        e["saves"][pm.group(1).lower()] = int(pm.group(2))
    e["skills"] = {}
    for part in stat.get("Skills", "").split(", ") if "Skills" in stat else []:
        pm = re.fullmatch(r"([A-Z][a-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)?) ([+-]\d+)", part)
        if not pm or pm.group(1) not in SKILL_ABIL:
            raise SystemExit(f"{name}: skill {part!r}")
        e["skills"][pm.group(1)] = int(pm.group(2))
    e["vulnerabilities"] = split_list(stat.get("Damage Vulnerabilities", ""))
    e["resistances"] = split_list(stat.get("Damage Resistances", ""))
    e["immunities"] = split_list(stat.get("Damage Immunities", ""))
    e["conditionImmunities"] = split_list(stat.get("Condition Immunities", ""))
    sm = re.fullmatch(r"(?:(.*), )?passive Perception (\d+)", stat["Senses"])
    if not sm:
        raise SystemExit(f"{name}: senses {stat['Senses']!r}")
    e["senses"] = [s.strip() for s in sm.group(1).split(", ")] if sm.group(1) else []
    e["passivePerception"] = int(sm.group(2))
    lang = stat["Languages"]
    e["languages"] = [] if lang.strip() in ("—", "-", "–") else [x.strip() for x in re.split(r", (?![^(]*\))", lang)]  # "-" too: Shadow Horror (p206 image prints a dash) and Wurm
    cm = re.fullmatch(r"(\d+|1/[248]) \(([\d,]+) XP\)", stat["Challenge"])
    if not cm:
        raise SystemExit(f"{name}: challenge {stat['Challenge']!r}")
    e["cr"], e["xp"] = cm.group(1), int(cm.group(2).replace(",", ""))
    # formula checks (as monsters-mm-2.py)
    if CR_XP[e["cr"]] != e["xp"]:
        problems.append(f"CR {e['cr']} vs XP {e['xp']}")
    hd = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", e["hp"]["dice"])
    n, d, bonus = int(hd.group(1)), int(hd.group(2)), int(hd.group(3) or 0)
    if dice_avg(e["hp"]["dice"]) != e["hp"]["average"]:
        problems.append(f"hp avg {e['hp']['average']} vs {e['hp']['dice']}")
    if bonus != n * mod(e["abilities"]["con"]):
        problems.append(f"hp bonus {bonus} vs {n} x con mod")
    if d != HIT_DIE.get(e["size"], 8 if e["size"] == "small or medium" else 0) and not (e["size"] == "small or medium" and d in (6, 8)):
        problems.append(f"hit die d{d} vs size {e['size']}")
    pb = prof_for_cr(e["cr"])
    for a, v in e["saves"].items():
        if v not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            problems.append(f"save {a} {v:+d}")
    for s, v in e["skills"].items():
        if v not in (mod(e["abilities"][SKILL_ABIL[s]]) + pb, mod(e["abilities"][SKILL_ABIL[s]]) + 2 * pb):
            problems.append(f"skill {s} {v:+d}")
    want = 10 + e["skills"].get("Perception", mod(e["abilities"]["wis"]))
    if want != e["passivePerception"]:
        problems.append(f"passive Perception {e['passivePerception']} vs {want}")
    return e


def parse_attack(text):
    m = ATTACK_RE.search(text)
    if not m:
        return None, None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    atk = {"kind": kind, "toHit": int(m.group(3))}
    head, hit = m.group(4), m.group(5)
    rm = re.search(r"reach (\d+) ft\.", head)
    if rm:
        atk["reach"] = f"{rm.group(1)} ft."
    gm = re.search(r"range (\d+)(?:/(\d+))? ft\.", head)
    if gm:
        atk["range"] = f"{gm.group(1)}/{gm.group(2)} ft." if gm.group(2) else f"{gm.group(1)} ft."
    first = re.split(r"\.(?: |$)", hit, maxsplit=1)[0]
    first = re.sub(r",? or \d+ \([^)]*\) \w+ damage (?:if|when) used with two hands(?: to make a melee attack)?", "", first)
    first = re.split(r", and |, or ", first, maxsplit=1)[0]
    dmg, avgs = [], []
    for av, dice, typ in re.findall(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\) (\w+) damage", first):
        dmg.append({"dice": dice.replace(" ", ""), "type": typ})
        avgs.append(int(av))
    atk["damage"] = dmg
    return atk, {"spell": m.group(2) == "Spell", "avgs": avgs, "hit": hit}


def parse_paren(paren):
    """('Recharge 5-6' | '3/Day' | 'Costs 2 Actions' | 'Recharges after a Short or Long Rest') -> (recharge, cost)."""
    rec, cost = None, None
    m = re.fullmatch(r"Recharge (\d(?:-\d)?)", paren)
    if m:
        rec = m.group(1)
    m = re.fullmatch(r"(\d)/Day", paren)
    if m:
        rec = f"{m.group(1)}/day"
    if paren.startswith("Recharges after"):
        rec = "Recharge after a short or long rest"
    m = re.fullmatch(r"Costs (\d) Actions", paren)
    if m:
        cost = int(m.group(1))
    return rec, cost


def parse_spells(name, text):
    """Spellcasting / Innate Spellcasting trait -> (spellcasting dict, notes list)."""
    am = re.search(r"spellcasting ability is (\w+)", text)
    sc = {"ability": ABBR[am.group(1).lower()]}
    dm = re.search(r"spell save DC (\d+)", text)
    if dm:
        sc["dc"] = int(dm.group(1))
    tm = re.search(r"([+-]\d+) to hit with spell attacks", text)
    if tm:
        sc["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level (?:\w+ )?spellcaster", text)
    if lm:
        sc["casterLevel"] = int(lm.group(1))
    sc.update({"atWill": [], "perDay": {}, "bySlotLevel": {}})
    notes = []

    def names(body):
        out = []
        for s in split_outside_parens(body):
            pm = re.fullmatch(r"(.+?) \((.+)\)", s)
            if pm:
                notes.append(f"{pm.group(1)} ({pm.group(2)})")
                s = pm.group(1)
            out.append(s)
        return out
    heads = list(SPELL_HEAD.finditer(text))
    if not heads:
        im = re.search(r"innately cast (.+?) at will", text)
        tm2 = re.search(r"innately cast (.+?) twice per day", text)
        if im:
            sc["atWill"] = names(im.group(1))
        elif tm2:
            sc["perDay"]["2/day"] = names(tm2.group(1))
        else:
            raise SystemExit(f"{name}: spell list not found")
    for i, h in enumerate(heads):
        body = text[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(text)].strip()
        lab = h.group(1)
        if "at will" in lab.lower():
            sc["atWill"] += names(body)
        elif "/day" in lab:
            sc["perDay"].setdefault(lab.split(" ")[0], []).extend(names(body))
        else:
            sm = re.match(r"(\d)\w\w level \((\d+) slots?\)", lab)
            sc["bySlotLevel"][sm.group(1)] = {"slots": int(sm.group(2)), "spells": names(body)}
    for k in ("atWill", "perDay", "bySlotLevel"):
        if not sc[k]:
            del sc[k]
    return sc, notes


def num_tokens(s):
    return set(re.findall(r"\d+", s))


def attack_text(atk, spell):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = " or ".join(x for x in ((f"reach {atk['reach']}" if atk.get("reach") else ""),
                                     (f"range {atk['range']}" if atk.get("range") else "")) if x)
    dmg = " plus ".join(f"{d['dice']} {d['type']}" for d in atk["damage"])
    return f"{kind} {'spell' if spell else 'weapon'} attack, {atk['toHit']:+d} to hit, {where.rstrip('.')}. Hit: {dmg} damage."


def stock_trait(nm, paren, text):
    """Mechanical text for boilerplate traits (numbers come from the RAW line)."""
    if nm == "Legendary Resistance":
        n = re.fullmatch(r"(\d)/Day", paren).group(1)
        return f"{n} time{'s' if n != '1' else ''} per day it can turn a failed saving throw into a success."
    if nm == "Magic Resistance":
        return "Advantage on saving throws against spells and other magical effects."
    if nm == "Siege Monster":
        return "Deals double damage to objects and structures."
    if nm == "Magic Weapons":
        return "Its weapon attacks are magical."
    if nm == "Amphibious":
        return "Breathes both air and water."
    if nm == "Flyby":
        return "Leaving an enemy's reach while flying does not provoke opportunity attacks."
    return None


def parse_block(b, summ, problems):
    name = b["name"]
    probs = []
    lines = b["lines"]
    stat, items, section, variant = {}, [], "traits", None
    legendary_intro = None
    for line in lines[1:]:
        if line in ("ACTIONS", "REACTIONS", "LEGENDARY ACTIONS"):
            section = {"ACTIONS": "actions", "REACTIONS": "reactions", "LEGENDARY ACTIONS": "legendary"}[line]
            variant = None
            continue
        vm = re.fullmatch(r"([A-Z][A-Z\- ]+) ACTIONS", line)
        if vm:
            section, variant = "actions", vm.group(1).title()
            continue
        key = next((k for k in STAT_KEYS if line.startswith(k + " ")), None)
        if key and section == "traits" and not items:
            stat[key] = line[len(key) + 1:]
            continue
        if section == "legendary" and legendary_intro is None:
            legendary_intro = line
            continue
        it = item_split(line)
        if it:
            nm, paren, text = it
            if variant:
                nm = f"{nm} ({variant})"
            items.append({"section": section, "name": nm, "paren": paren, "text": text})
        elif items:
            items[-1]["text"] += " " + line
        else:
            raise SystemExit(f"{name}: unparsed line {line!r}")
    missing = [k for k in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages", "Challenge") if k not in stat]
    if missing:
        raise SystemExit(f"{name}: missing {missing}")
    e = {"name": name, "aliases": []}
    e.update(parse_header(name, lines[0], stat, probs))
    pb = prof_for_cr(e["cr"])
    mods = {mod(v) for v in e["abilities"].values()}
    sm = summ.get(name)
    if sm is None:
        problems.append(f"{name}: no summaries entry")
        sm = {}
    secs = {"traits": [], "actions": [], "reactions": [], "legendary": []}
    spell = None
    for it in items:
        nm, paren, text, sec = it["name"], it["paren"], it["text"], it["section"]
        rec, cost = parse_paren(paren)
        for av, dice in re.findall(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\)", text):
            if dice_avg(dice.replace(" ", "")) != int(av):
                probs.append(f"{nm}: printed {av} ({dice.replace(' ', '')})")
        keep_paren = paren and rec is None and cost is None and not re.fullmatch(r"\d/Day", paren)
        disp = f"{nm} ({paren})" if keep_paren else nm
        a = {"name": disp}
        authored = sm.get(sec, {}).get(disp)
        if sec == "traits":
            if "Spellcasting" in nm:
                sc, notes = parse_spells(name, text)
                if spell is None or nm == "Spellcasting":
                    base = spell
                    spell = sc
                    if base:  # keep the other trait's lists too
                        for k in ("atWill",):
                            spell[k] = spell.get(k, []) + base.get(k, [])
                        for k in ("perDay", "bySlotLevel"):
                            spell[k] = {**base.get(k, {}), **spell.get(k, {})}
                else:
                    spell.setdefault("atWill", []).extend(sc.get("atWill", []))
                    for k, v in sc.get("perDay", {}).items():
                        spell.setdefault("perDay", {})[k] = spell.get("perDay", {}).get(k, []) + v
                if "dc" in sc and sc["dc"] - 8 - pb != mod(e["abilities"][sc["ability"]]):
                    probs.append(f"spellcasting: DC {sc['dc']} vs {sc['ability'].upper()}")
                if "attackBonus" in sc and "dc" in sc and sc["attackBonus"] != sc["dc"] - 8:
                    probs.append(f"spellcasting: attack bonus {sc['attackBonus']:+d} vs DC {sc['dc']}")
                if authored is None:
                    authored = spell_text(nm, sc, notes, text)
            if authored is None:
                authored = stock_trait(nm, paren, text)
            if rec and not authored:
                pass
            if authored is None:
                problems.append(f"{name}: no text for trait {disp!r}: {text[:200]}")
                continue
            if rec and nm != "Legendary Resistance" and not (re.search(r"\b(%s)\b" % {"1": "1|once|one", "2": "2|twice|two", "3": "3|three"}[rec[0]], authored, re.I) if rec.endswith("/day") else (rec in authored or "short or long rest" in authored.lower())):
                problems.append(f"{name}: trait {disp} text lacks its limit {rec}")
            secs["traits"].append({"name": disp, "text": authored})
            check_numbers(name, disp, authored, text + " " + paren, problems)
            continue
        if rec:
            a["recharge"] = rec
        if cost:
            a["cost"] = cost
        atk, info = parse_attack(text)
        if atk:
            for d, av in zip(atk["damage"], info["avgs"]):
                if dice_avg(d["dice"]) != av:
                    probs.append(f"{disp}: damage avg {av} vs {d['dice']}")
            if not atk["damage"]:
                atk = None  # e.g. a grab whose damage only comes later: no attack object, text carries it
        if atk:
            ok = {pb + mod(v) for k, v in e["abilities"].items() if info["spell"] or k in ("str", "dex")}
            if atk["toHit"] not in ok:
                probs.append(f"{disp}: to-hit {atk['toHit']:+d}")
            if not info["spell"] and atk["damage"]:
                dm = re.search(r"[+-]\d+$", atk["damage"][0]["dice"])
                if (int(dm.group(0)) if dm else 0) not in mods:
                    probs.append(f"{disp}: damage bonus {atk['damage'][0]['dice']}")
            ext = sm.get("extra", {}).get(disp)
            if ext:
                atk["extra"] = ext
            a["attack"] = atk
        svs = SAVE_RE.findall(text)
        if svs:
            dc, ab = svs[0]
            a["save"] = {"ability": ABBR[ab.lower()], "dc": int(dc)}
            if "half as much damage" in text:
                a["save"]["effect"] = "half damage on a success"
            for dc2, _ in svs:
                if int(dc2) - 8 - pb not in mods:
                    probs.append(f"{disp}: DC {dc2}")
        if authored is None and atk and plain_attack(info["hit"]):
            authored = attack_text(atk, info["spell"])
        if authored is None:
            problems.append(f"{name}: no text for {sec} {disp!r}: {text[:300]}")
            continue
        a["text"] = authored
        check_numbers(name, disp, authored, text + " " + paren, problems)
        if "save" in a and str(a["save"]["dc"]) not in authored:
            problems.append(f"{name} {disp}: DC {a['save']['dc']} missing from text")
        secs[sec].append(a)
    e["traits"] = secs["traits"]
    e["actions"] = secs["actions"]
    e["bonusActions"] = []
    e["reactions"] = secs["reactions"]
    if secs["legendary"] or legendary_intro:
        lm = re.search(r"can (?:collectively )?take (\d) legendary actions", legendary_intro or "")
        if not lm:
            problems.append(f"{name}: legendary intro {legendary_intro!r}")
        e["legendary"] = {"perRound": int(lm.group(1)) if lm else 0, "intro": sm.get("legendaryIntro") or stock_intro(legendary_intro), "actions": secs["legendary"]}
    if spell:
        e["spellcasting"] = spell
    if sm.get("summary"):
        e["summary"] = sm["summary"]
    else:
        problems.append(f"{name}: no summary")
    e["environments"] = []
    e["source"] = {"book": BOOK, "page": b["page"]}
    acc = ACCEPT.get(name, [])
    for p in probs:
        if p not in acc:
            problems.append(f"{name}: {p}")
    for p in acc:
        if p not in probs:
            problems.append(f"{name}: ACCEPT entry no longer needed: {p}")
    return e


def stock_intro(intro):
    if intro and re.fullmatch(r".+ can take \d legendary actions, choosing from the options below\. Only one legendary action option can be used at a time and only at the end of another creature's turn\. .+ regains spent legendary actions at the start of (?:his|her|its) turn\.", intro):
        return "Uses one option at a time, only at the end of another creature's turn; spent actions return at the start of its turn."
    return None


def plain_attack(hit):
    """True when the Hit clause is only damage (optionally a two-handed alternative) with no rider."""
    rest = re.sub(r"\d+ \(\d+d\d+(?: [+-] \d+)?\) \w+ damage", "D", hit)
    rest = re.sub(r",? or D (?:if|when) used with two hands(?: to make a melee attack)?", "", rest)
    return re.fullmatch(r"D(?:,? plus D)*\.?", rest.strip()) is not None


def spell_text(nm, sc, notes, raw):
    ab = {"str": "Strength", "dex": "Dexterity", "con": "Constitution", "int": "Intelligence", "wis": "Wisdom", "cha": "Charisma"}[sc["ability"]]
    bits = [f"save DC {sc['dc']}"] if "dc" in sc else []
    if "attackBonus" in sc:
        bits.append(f"{sc['attackBonus']:+d} to hit with spells")
    lvl = None
    if "casterLevel" in sc:
        n = sc["casterLevel"]
        lvl = f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}-level caster"
    head = ("Innate caster" if nm.startswith("Innate") else "Spellcaster") + f" using {ab}" + (f" ({lvl})" if lvl else "") + (", " + ", ".join(bits) if bits else "") + "."
    if "no components" in raw:
        head += " Needs no components" + (" except its Izzet gear, which only works for it" if "Izzet gear" in raw else "") + "."
    elif "no material components" in raw:
        head += " Needs no material components."
    head += " Spell list in spellcasting."
    if notes:
        head += " Notes: " + "; ".join(notes) + "."
    return head


def check_numbers(name, item, authored, raw, problems):
    bad = sorted(num_tokens(authored) - num_tokens(raw) - {"1"})
    if bad:
        problems.append(f"{name} {item}: text numbers {bad} not in the RAW line")


def expected_names():
    pg = [p for p in common.pages(BOOK) if p["page"] == INDEX_PAGE][0]
    txt = "\n".join(b["text"] for b in pg["blocks"])
    out = {}
    for m in re.finditer(r"([A-Za-z][A-Za-z0-9' \-.]*?)\s?\.{3,}\s*\.*\s*(\d{3})", txt):
        nm = " ".join(m.group(1).split())
        nm = INDEX_NAME_FIX.get(nm, nm)
        out[nm] = int(m.group(2))
    return out


def census():
    n, pages = 0, set()
    for p in common.pages(BOOK):
        k = len(re.findall(r"Armor Class", "\n".join(b["text"] for b in p["blocks"])))
        n += k
        if k:
            pages.add(p["page"])
    return n, pages


def main():
    check = os.environ.get("CHECK") == "1"
    blocks = split_blocks()
    names = [b["name"] for b in blocks]
    problems = []
    if len(set(names)) != len(names):
        problems.append("duplicate names in RAW")
    n_ac, ac_pages = census()
    if n_ac != CENSUS_AC or n_ac - len(CENSUS_AC_PROSE) != len(blocks):
        problems.append(f"census: {n_ac} 'Armor Class' in text layer, {len(blocks)} RAW blocks")
    exp = expected_names()
    for nm, printed in exp.items():
        b = next((x for x in blocks if x["name"] == nm), None)
        if b is None:
            problems.append(f"index name {nm!r} has no RAW block")
        elif b["page"] != printed + 1:
            problems.append(f"{nm}: RAW page {b['page']} vs index printed page {printed} (+1)")
    for nm in names:
        if nm not in exp:
            problems.append(f"RAW block {nm!r} not in the index")
    summ = common.load_summaries(UNIT)
    entries = [parse_block(b, summ, problems) for b in blocks]
    for nm in summ:
        if nm not in names and not nm.startswith("_"):
            problems.append(f"summaries entry {nm!r} matches no block")
    for p in problems:
        print("PROBLEM", p)
    if check:
        json.dump(entries, open("/tmp/rav/check.json", "w"), indent=1, ensure_ascii=False)
        print(f"check: {len(entries)} entries, {len(problems)} problems, index {len(exp)}, census {n_ac}")
        return
    if problems:
        raise SystemExit(f"{len(problems)} problems; not writing")
    common.write_unit(CATEGORY, UNIT, [BOOK], list(exp), entries)
    print(f"stat blocks: {len(entries)}; index names {len(exp)}; 'Armor Class' census {n_ac} ({len(CENSUS_AC_PROSE)} prose)")


if __name__ == "__main__":
    main()
