"""Extractor for unit monsters-toa-tyranny: every stat block printed in Tomb of Annihilation (Appendix D,
PDF pp 210-242), Hoard of the Dragon Queen (Appendix B, PDF pp 89-94) and The Rise of Tiamat (Appendix A,
PDF pp 90-93).

The ToA text layer is OCR of a scanned book: ability rows land in the wrong blocks, digits turn into
letters ('l d6', 'S ft.') and columns are interleaved. The HotDQ / RoT text layers are cleaner but split
headings into spaced letters and merge sidebars into blocks. So every stat block was transcribed from the
rendered page image (raw/_img/tt/<book>-p<N>.png) into RAW_TOA / RAW_HOTDQ / RAW_ROT below:

  === Name | <PDF page>
  <size type (tags), alignment>
  <stat lines: Armor Class, Hit Points, Speed, STR..CHA, Saving Throws, Skills, Damage ..., Senses, ...>
  <Item name>. <item text>            (traits, then ACTIONS / REACTIONS / LEGENDARY ACTIONS sections)
  INTRO: <legendary preamble>         (holds the per-round count)
  NOTE: <footnote printed under the block>
  spell list lines ('Cantrips (at will): ...', '1st level (4 slots): ...', 'At will: ...', '3/day each: ...')
  follow their Spellcasting / Innate Spellcasting item.

Numbers are parsed from RAW and checked by formula (ability modifiers, HP average and CON bonus, hit die
vs size, CR->XP, saves/skills vs proficiency bonus, passive Perception, to-hit, save DCs, every printed
'avg (dice)' pair). Printed book values that break a formula are listed in ACCEPT with the reason; any
other failure stops the run. Own-words text comes from summaries/monsters-toa-tyranny.json (a missing
text raises) and may only contain numbers that occur in the raw item text.

`expected` is read independently of RAW: ToA from the 'Stat Blocks' list on the contents page (PDF p4),
HotDQ / RoT from the stat-block heading blocks of their appendix pages (no creature list is printed in
those books). An independent census counts 'Challenge N (' lines in each book's whole text layer.
Writes data/monsters/monsters-toa-tyranny.json via common.write_unit.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common  # noqa: E402

UNIT = "monsters-toa-tyranny"
CATEGORY = "monsters"
TOA = "tomb-of-annihilation"
HOTDQ = "tyranny-of-dragons-hoard-of-the-dragon-queen"
ROT = "tyranny-of-dragons-the-rise-of-tiamat"
BOOKS = [TOA, HOTDQ, ROT]

RAW_TOA = r"""
=== Acererak | 210
Medium undead, neutral evil
Armor Class 21 (natural armor)
Hit Points 285 (30d8 + 150)
Speed 30 ft.
STR 13 (+1) DEX 16 (+3) CON 20 (+5) INT 27 (+8) WIS 21 (+5) CHA 20 (+5)
Saving Throws Con +12, Int +15, Wis +12
Skills Arcana +22, History +22, Insight +12, Perception +12, Religion +15
Damage Resistances cold, lightning
Damage Immunities necrotic, poison; bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities blinded, charmed, deafened, exhaustion, frightened, paralyzed, petrified, poisoned, stunned
Senses truesight 120 ft., passive Perception 22
Languages Abyssal, Common, Draconic, Dwarvish, Elvish, Giant, Infernal, Primordial, Undercommon
Challenge 23 (50,000 XP)
Special Equipment. Acererak carries the Staff of the Forgotten One (see appendix C). He wears a talisman of the sphere and has a sphere of annihilation under his control.
Legendary Resistance (3/Day). If Acererak fails a saving throw, he can choose to succeed instead.
Rejuvenation. Acererak's body turns to dust when he drops to 0 hit points, and his equipment is left behind. Acererak gains a new body after 1d10 days, regaining all his hit points and becoming active again. The new body appears within 5 feet of Acererak's phylactery, the location of which is hidden.
Spellcasting. Acererak is a 20th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 23, +15 to hit with spell attacks). Acererak has the following wizard spells prepared:
Cantrips (at will): mage hand, ray of frost, shocking grasp
1st level (at will): ray of sickness, shield
2nd level (at will): arcane lock, knock
3rd level (at will): animate dead, counterspell
4th level (3 slots): blight, ice storm, phantasmal killer
5th level (3 slots): cloudkill, hold monster, wall of force
6th level (3 slots): chain lightning, circle of death, disintegrate
7th level (3 slots): finger of death, plane shift, teleport
8th level (2 slots): maze, mind blank
9th level (2 slots): power word kill, time stop
Turn Resistance. Acererak has advantage on saving throws against any effect that turns undead.
ACTIONS
Paralyzing Touch. Melee Spell Attack: +8 to hit, reach 5 ft., one creature. Hit: 10 (3d6) cold damage, and the target must succeed on a DC 20 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Staff (+3 Quarterstaff). Melee Weapon Attack: +11 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) bludgeoning damage plus 10 (3d6) necrotic damage, or 8 (1d8 + 4) bludgeoning damage plus 10 (3d6) necrotic damage when used with two hands.
Invoke Curse. While holding the Staff of the Forgotten One, Acererak expends 1 charge from it and targets one creature he can see within 60 feet of him. The target must succeed on a DC 23 Constitution saving throw or be cursed. Until the curse is ended, the target can't regain hit points and has vulnerability to necrotic damage. Greater restoration, remove curse, or similar magic ends the curse on the target.
LEGENDARY ACTIONS
INTRO: Acererak can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Acererak regains spent legendary actions at the start of his turn.
At-Will Spell. Acererak casts one of his at-will spells.
Melee Attack. Acererak uses Paralyzing Touch or makes one melee attack with his staff.
Frightening Gaze (Costs 2 Actions). Acererak fixes his gaze on one creature he can see within 10 feet of him. The target must succeed on a DC 20 Wisdom saving throw against this magic or become frightened for 1 minute. The frightened target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a target's saving throw is successful or the effect ends for it, the target is immune to Acererak's gaze for the next 24 hours.
Talisman of the Sphere (Costs 2 Actions). Acererak uses his talisman of the sphere to move the sphere of annihilation under his control up to 90 feet.
Disrupt Life (Costs 3 Actions). Each creature within 20 feet of Acererak must make a DC 20 Constitution saving throw against this magic, taking 42 (12d6) necrotic damage on a failed save, or half as much damage on a successful one.
=== Albino Dwarf Warrior | 211
Medium humanoid (dwarf), any alignment
Armor Class 13 (hide armor)
Hit Points 30 (4d8 + 12)
Speed 25 ft.
STR 13 (+1) DEX 13 (+1) CON 17 (+3) INT 12 (+1) WIS 14 (+2) CHA 11 (+0)
Skills Perception +4, Stealth +3, Survival +4
Damage Resistances poison
Senses darkvision 60 ft., passive Perception 14
Languages Common, Dwarvish
Challenge 1/4 (50 XP)
Dwarven Resilience. The dwarf has advantage on saving throws against poison.
ACTIONS
Handaxe. Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d6 + 1) slashing damage.
=== Aldani (Lobsterfolk) | 211
Medium monstrosity, lawful neutral
Armor Class 14 (natural armor)
Hit Points 49 (9d8 + 9)
Speed 20 ft., swim 30 ft.
STR 13 (+1) DEX 8 (-1) CON 12 (+1) INT 10 (+0) WIS 14 (+2) CHA 10 (+0)
Skills Perception +4, Survival +4
Senses darkvision 60 ft., passive Perception 14
Languages Common
Challenge 1 (200 XP)
Amphibious. The aldani can breathe air and water.
ACTIONS
Multiattack. The aldani makes two attacks with its claws.
Claw. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) slashing damage, and the target is grappled (escape DC 11). The aldani has two claws, each of which can grapple only one target.
=== Almiraj | 212
Small beast, unaligned
Armor Class 13
Hit Points 3 (1d6)
Speed 50 ft.
STR 2 (-4) DEX 16 (+3) CON 10 (+0) INT 2 (-4) WIS 14 (+2) CHA 10 (+0)
Skills Perception +4, Stealth +5
Senses darkvision 30 ft., passive Perception 14
Languages —
Challenge 0 (10 XP)
Keen Senses. The almiraj has advantage on Wisdom (Perception) checks that rely on hearing or sight.
ACTIONS
Horn. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
=== Artus Cimber | 213
Medium humanoid (human), neutral good
Armor Class 14 (studded leather)
Hit Points 82 (15d8 + 15)
Speed 30 ft.
STR 10 (+0) DEX 15 (+2) CON 13 (+1) INT 17 (+3) WIS 16 (+3) CHA 18 (+4)
Saving Throws Dex +5, Cha +7
Skills Deception +7, History +9, Insight +6, Survival +9
Damage Immunities cold (while wearing the Ring of Winter)
Senses passive Perception 13
Languages Common, Draconic, Dwarvish, Goblin
Challenge 7 (2,900 XP)
Special Equipment. Artus wears the Ring of Winter. He and the ring can't be targeted by divination magic or perceived through magical scrying sensors. While attuned to and wearing the ring, Artus ceases to age and is immune to cold damage and the effects of extreme cold. Artus wields Bookmark, a +3 dagger with additional magical properties. As a bonus action, Artus can activate any one of the following properties while attuned to the dagger, provided he has the weapon drawn: • Cause a blue gem set into the dagger's pommel to shed bright light in a 20-foot radius and dim light for an additional 20 feet, or make the gem go dark. • Turn the dagger into a compass that, while resting on Artus's palm, points north. • Cast dimension door from the dagger. Once this property is used, it can't be used again until the next dawn. • Cast compulsion (save DC 15) from the dagger. The range of the spell increases to 90 feet, but the spell targets only spiders that are beasts. Once this property is used, it can't be used again until the next dawn.
ACTIONS
Multiattack. Artus makes three attacks with Bookmark or his longbow.
Bookmark (+3 Dagger). Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 7 (1d4 + 5) piercing damage.
Longbow. Ranged Weapon Attack: +5 to hit, range 150/600 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
Ring of Winter. The Ring of Winter has 12 charges and regains all its expended charges daily at dawn. While attuned to and wearing the ring, Artus can expend the necessary number of charges to activate one of the following properties: • Artus can expend 1 charge and use the ring to lower the temperature in a 120-foot-radius sphere centered on a point he can see within 300 feet of him. The temperature in that area drops 20 degrees per minute, to a minimum of -30 degrees Fahrenheit. Frost and ice begin to form on surfaces once the temperature drops below 32 degrees. This effect is permanent unless Artus uses the ring to end the effect as an action, at which point the temperature in the area returns to normal at a rate of 10 degrees per minute. • Artus can cast one of the following spells from the ring (spell save DC 17) by expending the necessary number of charges: Bigby's hand (2 charges; the hand is made of ice, is immune to cold damage, and deals bludgeoning damage instead of force damage as a clenched fist), cone of cold (2 charges), flesh to ice (3 charges; as flesh to stone except that the target turns to solid ice with the density and durability of stone), ice storm (2 charges), Otiluke's freezing sphere (3 charges), sleet storm (1 charge), spike growth (1 charge; the spikes are made of ice), or wall of ice (2 charges). • Artus can expend the necessary number of charges and use the ring to create either an inanimate ice object (2 charges) or an animated ice creature (4 charges). The ice object can't have any moving parts, must be able to fit inside a 10-foot cube, and has the density and durability of metal or stone (Artus's choice). The ice creature must be modeled after a beast with a challenge rating of 2 or less. The ice creature has the same statistics as the beast it models, with the following changes: the creature is a construct with vulnerability to fire damage, immunity to cold and poison damage, and immunity to the following conditions: charmed, exhaustion, frightened, paralyzed, petrified, and poisoned. The ice creature obeys only its creator's commands. The ice object or creature appears in an unoccupied space within 60 feet of Artus. It melts into a pool of normal water after 24 hours or when it drops to 0 hit points. In extreme heat, it loses 5 (1d10) hit points per minute as it melts. Use the guidelines in chapter 8 of the Dungeon Master's Guide to determine the hit points of an inanimate object if they become necessary.
=== Assassin Vine | 214
Large plant, unaligned
Armor Class 13 (natural armor)
Hit Points 85 (10d10 + 30)
Speed 5 ft., climb 5 ft.
STR 18 (+4) DEX 10 (+0) CON 16 (+3) INT 1 (-5) WIS 10 (+0) CHA 1 (-5)
Damage Resistances cold, fire
Condition Immunities blinded, deafened, exhaustion, prone
Senses blindsight 30 ft., passive Perception 10
Languages —
Challenge 3 (700 XP)
False Appearance. While the assassin vine remains motionless, it is indistinguishable from a normal plant.
ACTIONS
Constrict. Melee Weapon Attack: +6 to hit, reach 20 ft., one creature. Hit: The target takes 11 (2d6 + 4) bludgeoning damage, and it is grappled (escape DC 14). Until this grapple ends, the target is restrained, and it takes 21 (6d6) poison damage at the start of each of its turns. The vine can constrict only one target at a time.
Entangling Vines. The assassin vine can animate normal vines and roots on the ground in a 15-foot square within 30 feet of it. These plants turn the ground in that area into difficult terrain. A creature in that area when the effect begins must succeed on a DC 13 Strength saving throw or be restrained by entangling vines and roots. A creature restrained by the plants can use its action to make a DC 13 Strength (Athletics) check, freeing itself on a successful check. The effect ends after 1 minute or when the assassin vine dies or uses Entangling Vines again.
=== Atropal | 215
Huge undead (titan), neutral evil
Armor Class 7
Hit Points 225 (18d12 + 108)
Speed 0 ft., fly 50 ft. (hover)
STR 19 (+4) DEX 5 (-3) CON 22 (+6) INT 25 (+7) WIS 19 (+4) CHA 24 (+7)
Saving Throws Con +11, Wis +9
Damage Vulnerabilities radiant
Damage Immunities cold, necrotic; bludgeoning, piercing, and slashing damage from nonmagical attacks
Condition Immunities exhaustion, frightened, paralyzed, poisoned, prone
Senses darkvision 120 ft., truesight 120 ft., passive Perception 14
Languages understands Celestial but utters only obscene nonsense
Challenge 13 (10,000 XP)
Magic Resistance. The atropal has advantage on saving throws against spells and other magical effects.
Negative Energy Aura. Creatures within 30 feet of the atropal can't regain hit points, and any creature that starts its turn within 30 feet of the atropal takes 10 (3d6) necrotic damage. If the atropal is struck by a vorpal sword, the wielder can cut the atropal's umbilical cord instead of dealing damage. If its umbilical cord is cut, the atropal loses this feature.
Turn Resistance Aura. The atropal and any other undead creature within 30 feet of it has advantage on saving throws against any effect that turns undead.
ACTIONS
Touch. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 10 (3d6) necrotic damage.
Ray of Cold. Ranged Spell Attack: +12 to hit, range 120 ft., one target. Hit: 21 (6d6) cold damage.
Life Drain. The atropal targets one creature it can see within 120 feet of it. The target must succeed on a DC 19 Constitution saving throw, taking 36 (8d8) necrotic damage on a failed save, or half as much damage on a successful one. The atropal regains a number of hit points equal to half the amount of damage dealt.
Summon Wraith (Recharge 6). The atropal summons a wraith, which materializes within 30 feet of it in an unoccupied space it can see. The wraith obeys its summoner's commands and can't be controlled by any other creature. The wraith vanishes when it drops to 0 hit points or when its summoner dies.
LEGENDARY ACTIONS
INTRO: The atropal can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The atropal regains spent legendary actions at the start of its turn.
Touch. The atropal makes a touch attack.
Ray of Cold (Costs 2 Actions). The atropal uses its Ray of Cold.
Wail (Costs 3 Actions). The atropal lets out a withering wail. Any creature within 120 feet of the atropal that can hear the wail must succeed on a DC 19 Constitution saving throw or gain 1 level of exhaustion.
=== Bodak | 216
Medium undead, chaotic evil
Armor Class 15 (natural armor)
Hit Points 58 (9d8 + 18)
Speed 30 ft.
STR 15 (+2) DEX 16 (+3) CON 15 (+2) INT 7 (-2) WIS 12 (+1) CHA 12 (+1)
Skills Perception +4, Stealth +6
Damage Resistances cold, fire, necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities lightning, poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 120 ft., passive Perception 14
Languages Abyssal, the languages it knew in life
Challenge 6 (2,300 XP)
Aura of Annihilation. The bodak can activate or deactivate this feature as a bonus action. While active, the aura deals 5 necrotic damage to any creature that ends its turn within 30 feet of the bodak. Undead and fiends ignore this effect.
Death Gaze. When a creature that can see the bodak's eyes starts its turn within 30 feet of the bodak, the bodak can force it to make a DC 13 Constitution saving throw if the bodak isn't incapacitated and can see the creature. If the saving throw fails by 5 or more, the creature is reduced to 0 hit points, unless it is immune to the frightened condition. Otherwise, a creature takes 16 (3d10) psychic damage on a failed save. Unless surprised, a creature can avert its eyes to avoid the saving throw at the start of its turn. If the creature does so, it has disadvantage on attack rolls against the bodak until the start of its next turn. If the creature looks at the bodak in the meantime, it must immediately make the saving throw.
Sunlight Hypersensitivity. The bodak takes 5 radiant damage when it starts its turn in sunlight. While in sunlight, it has disadvantage on attack rolls and ability checks.
ACTIONS
Fist. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage plus 9 (2d8) necrotic damage.
Withering Gaze. One creature that the bodak can see within 60 feet of it must make a DC 13 Constitution saving throw, taking 22 (4d10) necrotic damage on a failed save, or half as much damage on a successful one.
=== Brontosaurus | 216
Gargantuan beast, unaligned
Armor Class 15 (natural armor)
Hit Points 121 (9d20 + 27)
Speed 30 ft.
STR 21 (+5) DEX 9 (-1) CON 17 (+3) INT 2 (-4) WIS 10 (+0) CHA 7 (-2)
Saving Throws Con +6
Senses passive Perception 10
Languages —
Challenge 5 (1,800 XP)
ACTIONS
Stomp. Melee Weapon Attack: +8 to hit, reach 20 ft., one target. Hit: 27 (5d8 + 5) bludgeoning damage, and the target must succeed on a DC 14 Strength saving throw or be knocked prone.
Tail. Melee Weapon Attack: +8 to hit, reach 20 ft., one target. Hit: 32 (6d8 + 5) bludgeoning damage.
=== Champion | 217
Medium humanoid (any race), any alignment
Armor Class 18 (plate)
Hit Points 143 (22d8 + 44)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +9, Con +6
Skills Athletics +9, Intimidation +5, Perception +6
Senses passive Perception 16
Languages any one language (usually Common)
Challenge 9 (5,000 XP)
Indomitable (2/Day). The champion rerolls a failed saving throw.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, the champion can regain 20 hit points.
ACTIONS
Multiattack. The champion makes three attacks with its greatsword or its shortbow.
Greatsword. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) slashing damage, plus 7 (2d6) slashing damage if the champion has more than half of its total hit points remaining.
Shortbow. Ranged Weapon Attack: +6 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage, plus 7 (2d6) piercing damage if the champion has more than half its total hit points remaining.
=== Chwinga | 217
Tiny elemental, neutral
Armor Class 15
Hit Points 5 (2d4)
Speed 20 ft., climb 20 ft., swim 20 ft.
STR 1 (-5) DEX 20 (+5) CON 10 (+0) INT 14 (+2) WIS 16 (+3) CHA 16 (+3)
Skills Acrobatics +7, Perception +7, Stealth +7
Senses blindsight 60 ft., passive Perception 17
Languages —
Challenge 0 (0 XP)
Evasion. When the chwinga is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, it instead takes no damage if it succeeds on the saving throw, and only half damage if it fails.
Innate Spellcasting. The chwinga's innate spellcasting ability is Wisdom. It can innately cast the following spells, requiring no material or verbal components:
At will: druidcraft, guidance, pass without trace, resistance
ACTIONS
Magical Gift (1/Day). The chwinga targets a humanoid it can see within 5 feet of it. The target gains a supernatural charm of the DM's choice. See chapter 7 of the Dungeon Master's Guide for more information on supernatural charms.
Natural Shelter. The chwinga magically takes shelter inside a rock, a living plant, or a natural source of fresh water in its space. The chwinga can't be targeted by any attack, spell, or other effect while inside this shelter, and the shelter doesn't impair the chwinga's blindsight. The chwinga can use its action to emerge from a shelter. If its shelter is destroyed, the chwinga is forced out and appears in the shelter's space, but is otherwise unharmed.
=== Deinonychus | 218
Medium beast, unaligned
Armor Class 13 (natural armor)
Hit Points 26 (4d8 + 8)
Speed 40 ft.
STR 15 (+2) DEX 15 (+2) CON 14 (+2) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
Pounce. If the deinonychus moves at least 20 feet straight toward a creature and then hits it with a claw attack on the same turn, that target must succeed on a DC 12 Strength saving throw or be knocked prone. If the target is prone, the deinonychus can make one bite attack against it as a bonus action.
ACTIONS
Multiattack. The deinonychus makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
Claw. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage.
=== Dimetrodon | 218
Medium beast, unaligned
Armor Class 12 (natural armor)
Hit Points 19 (3d8 + 6)
Speed 30 ft., swim 20 ft.
STR 14 (+2) DEX 10 (+0) CON 15 (+2) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages —
Challenge 1/4 (50 XP)
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) piercing damage.
=== Dragonbait | 219
Medium humanoid (saurial), lawful good
Armor Class 17 (breastplate, shield)
Hit Points 120 (16d8 + 48)
Speed 30 ft.
STR 15 (+2) DEX 13 (+1) CON 17 (+3) INT 14 (+2) WIS 16 (+3) CHA 18 (+4)
Saving Throws Wis +6, Cha +7
Skills Athletics +5, Medicine +6
Senses passive Perception 13
Languages understands Common but can't speak
Challenge 5 (1,800 XP)
Divine Health. Dragonbait is immune to disease.
Magic Resistance Aura. While holding his holy avenger, Dragonbait creates an aura in a 10-foot radius around him. While this aura is active, Dragonbait and all creatures friendly to him in the aura have advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. Dragonbait makes two melee weapon attacks.
Holy Avenger (+3 Longsword). Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 9 (1d8 + 5) slashing damage, or 10 (1d10 + 5) slashing damage when used with two hands. If the target is a fiend or an undead, it takes an extra 11 (2d10) radiant damage.
Sense Alignment. Dragonbait chooses one creature he can see within 60 feet of him and determines its alignment, as long as the creature isn't hidden from divination magic by a spell or other magical effect.
=== Eblis | 220
Large monstrosity, neutral evil
Armor Class 13
Hit Points 26 (4d10 + 4)
Speed 30 ft., fly 40 ft.
STR 11 (+0) DEX 16 (+3) CON 12 (+1) INT 12 (+1) WIS 14 (+2) CHA 11 (+0)
Skills Perception +4
Senses passive Perception 14
Languages Auran, Common
Challenge 1 (200 XP)
Innate Spellcasting. The eblis's innate spellcasting ability is Intelligence (spell save DC 11). It can innately cast the following spells, requiring no material components:
1/day each: blur, hypnotic pattern, minor illusion
ACTIONS
Multiattack. The eblis attacks twice with its beak.
Beak. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
=== Firenewt Warrior | 220
Medium humanoid (firenewt), neutral evil
Armor Class 16 (chain shirt, shield)
Hit Points 22 (4d8 + 4)
Speed 30 ft.
STR 10 (+0) DEX 13 (+1) CON 12 (+1) INT 7 (-2) WIS 11 (+0) CHA 8 (-1)
Damage Immunities fire
Senses passive Perception 10
Languages Draconic, Ignan
Challenge 1/2 (100 XP)
Amphibious. The firenewt can breathe air and water.
ACTIONS
Multiattack. The firenewt makes two attacks with its scimitar.
Scimitar. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.
Spit Fire (Recharges after a Short or Long Rest). The firenewt spits fire at a creature within 10 feet of it. The creature must make a DC 11 Dexterity saving throw, taking 9 (2d8) fire damage on a failed save, or half as much damage on a successful one.
=== Firenewt Warlock of Imix | 220
Medium humanoid (firenewt), neutral evil
Armor Class 10 (13 with mage armor)
Hit Points 33 (6d8 + 6)
Speed 30 ft.
STR 13 (+1) DEX 11 (+0) CON 12 (+1) INT 9 (-1) WIS 11 (+0) CHA 14 (+2)
Damage Immunities fire
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 10
Languages Draconic, Ignan
Challenge 1 (200 XP)
Amphibious. The firenewt can breathe air and water.
Innate Spellcasting. The firenewt's innate spellcasting ability is Charisma. It can innately cast mage armor (self only) at will, requiring no material components.
Spellcasting. The firenewt is a 3rd-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
Cantrips (at will): fire bolt, guidance, light, mage hand, prestidigitation
1st-2nd level (2 2nd-level slots): burning hands, flaming sphere, hellish rebuke, scorching ray
Imix's Blessing. When the firenewt reduces an enemy to 0 hit points, the firenewt gains 5 temporary hit points.
ACTIONS
Morningstar. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) piercing damage.
=== Flail Snail | 221
Large elemental, unaligned
Armor Class 16 (natural armor)
Hit Points 52 (5d10 + 25)
Speed 10 ft.
STR 17 (+3) DEX 5 (-3) CON 20 (+5) INT 3 (-4) WIS 10 (+0) CHA 5 (-3)
Damage Immunities fire, poison
Condition Immunities poisoned
Senses darkvision 60 ft., tremorsense 60 ft., passive Perception 10
Languages —
Challenge 3 (700 XP)
Antimagic Shell. The snail has advantage on saving throws against spells, and any creature making a spell attack against the snail has disadvantage on the attack roll. If the snail succeeds on its saving throw against a spell or a spell attack misses it, an additional effect might occur, as determined by rolling a d6: 1-2. If the spell affects an area or has multiple targets, it fails and has no effect. If the spell targets only the snail, it has no effect on the snail and is reflected back at the caster, using the spell slot level, spell save DC, attack bonus, and spellcasting ability of the caster. 3-4. No additional effect. 5-6. The snail's shell converts some of the spell's energy into a burst of destructive force. Each creature within 30 feet of the snail must make a DC 15 Constitution saving throw, taking 1d6 force damage per level of the spell on a failed save, or half as much damage on a successful one.
Flail Tentacles. The flail snail has five flail tentacles. Whenever the snail takes 10 damage or more on a single turn, one of its tentacles dies. If even one tentacle remains, the snail regrows all dead ones within 1d4 days. If all its tentacles die, the snail retracts into its shell, gaining total cover, and it begins wailing, a sound that can be heard for 600 feet, stopping only when it dies 5d6 minutes later. Healing magic that restores limbs, such as the regenerate spell, can halt this dying process.
ACTIONS
Multiattack. The flail snail makes as many Flail Tentacle attacks as it has flail tentacles, all against the same target.
Flail Tentacle. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage.
Scintillating Shell (Recharges after a Short or Long Rest). The snail's shell emits dazzling, colored light until the end of the snail's next turn. During this time, the shell sheds bright light in a 30-foot radius and dim light for an additional 30 feet, and creatures that can see the snail have disadvantage on attack rolls against it. In addition, any creature within the bright light and able to see the snail when this power is activated must succeed on a DC 15 Wisdom saving throw or be stunned until the light ends.
Shell Defense. The flail snail withdraws into its shell, gaining a +4 bonus to AC until it emerges. It can emerge from its shell as a bonus action on its turn.
=== Flying Monkey | 221
Small beast, unaligned
Armor Class 12
Hit Points 3 (1d6)
Speed 20 ft., climb 20 ft., fly 30 ft.
STR 8 (-1) DEX 14 (+2) CON 11 (+0) INT 5 (-3) WIS 12 (+1) CHA 6 (-2)
Senses passive Perception 11
Languages —
Challenge 0 (10 XP)
Pack Tactics. The flying monkey has advantage on an attack roll against a creature if at least one of the monkey's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Bite. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 1 (1d4 - 1) piercing damage.
=== Froghemoth | 222
Huge monstrosity, unaligned
Armor Class 14 (natural armor)
Hit Points 184 (16d12 + 80)
Speed 30 ft., swim 30 ft.
STR 23 (+6) DEX 13 (+1) CON 20 (+5) INT 2 (-4) WIS 12 (+1) CHA 5 (-3)
Saving Throws Con +9, Wis +5
Skills Perception +9, Stealth +5
Damage Resistances fire, lightning
Senses darkvision 60 ft., passive Perception 19
Languages —
Challenge 10 (5,900 XP)
Amphibious. The froghemoth can breathe air and water.
Shock Susceptibility. If the froghemoth takes lightning damage, it suffers several effects until the end of its next turn: its speed is halved, it takes a -2 penalty to AC and Dexterity saving throws, it can't use reactions or Multiattack, and on its turn, it can use either an action or a bonus action, not both.
ACTIONS
Multiattack. The froghemoth makes two attacks with its tentacles. It can also use its tongue or bite.
Tentacle. Melee Weapon Attack: +10 to hit, reach 20 ft., one target. Hit: 19 (3d8 + 6) bludgeoning damage, and the target is grappled (escape DC 16) if it is a Huge or smaller creature. Until the grapple ends, the froghemoth can't use this tentacle on another target. The froghemoth has four tentacles.
Bite. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 22 (3d10 + 6) piercing damage, and the target is swallowed if it is a Medium or smaller creature. A swallowed creature is blinded and restrained, has total cover against attacks and other effects outside the froghemoth, and takes 10 (3d6) acid damage at the start of each of the froghemoth's turns. The froghemoth's gullet can hold up to two creatures at a time. If the froghemoth takes 20 damage or more on a single turn from a creature inside it, the froghemoth must succeed on a DC 20 Constitution saving throw at the end of that turn or regurgitate all swallowed creatures, each of which falls prone in a space within 10 feet of the froghemoth. If the froghemoth dies, a swallowed creature is no longer restrained by it and can escape from the corpse using 10 feet of movement, exiting prone.
Tongue. The froghemoth targets one Medium or smaller creature that it can see within 20 feet of it. The target must make a DC 18 Strength saving throw. On a failed save, the target is pulled into an unoccupied space within 5 feet of the froghemoth, and the froghemoth can make a bite attack against it as a bonus action.
=== Giant Four-Armed Gargoyle | 222
Large elemental, chaotic evil
Armor Class 17 (natural armor)
Hit Points 147 (14d10 + 70)
Speed 30 ft., fly 60 ft.
STR 19 (+4) DEX 11 (+0) CON 20 (+5) INT 6 (-2) WIS 11 (+0) CHA 9 (-1)
Saving Throws Wis +4
Skills Perception +4
Damage Resistances bludgeoning, piercing, and slashing damage from nonmagical attacks not made with adamantine weapons
Damage Immunities poison
Condition Immunities exhaustion, petrified, poisoned
Senses darkvision 60 ft., passive Perception 14
Languages Terran
Challenge 10 (5,900 XP)
False Appearance. While the gargoyle remains motionless, it is indistinguishable from an inanimate statue.
ACTIONS
Multiattack. The gargoyle makes five attacks: one with its bite and four with its claws.
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) piercing damage.
Claw. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 9 (2d4 + 4) slashing damage.
=== Giant Snapping Turtle | 223
Large beast, unaligned
Armor Class 17 (natural armor), 12 while prone
Hit Points 75 (10d10 + 20)
Speed 30 ft., swim 40 ft.
STR 19 (+4) DEX 10 (+0) CON 14 (+2) INT 2 (-4) WIS 12 (+1) CHA 5 (-3)
Senses darkvision 60 ft., passive Perception 11
Languages —
Challenge 3 (700 XP)
Amphibious. The turtle can breathe air and water.
Stable. Whenever an effect knocks the turtle prone, it can make a DC 10 Constitution saving throw to avoid being knocked prone. A prone turtle is upside down. To stand up, it must succeed on a DC 10 Dexterity check on its turn and then use all its movement for that turn.
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 18 (4d6 + 4) slashing damage.
=== Giant Strider | 223
Large monstrosity, neutral evil
Armor Class 14 (natural armor)
Hit Points 22 (3d10 + 6)
Speed 50 ft.
STR 18 (+4) DEX 13 (+1) CON 14 (+2) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Damage Immunities fire
Senses passive Perception 11
Languages —
Challenge 1 (200 XP)
Fire Absorption. Whenever the giant strider is subjected to fire damage, it takes no damage and regains a number of hit points equal to half the fire damage dealt.
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Fire Burst (Recharge 5-6). The giant strider hurls a gout of flame at a point it can see within 60 feet of it. Each creature in a 10-foot-radius sphere centered on that point must make a DC 12 Dexterity saving throw, taking 14 (4d6) fire damage on a failed save, or half as much damage on a successful one. The fire spreads around corners, and it ignites flammable objects in that area that aren't being worn or carried.
=== Girallon | 223
Large monstrosity, unaligned
Armor Class 13
Hit Points 59 (7d10 + 21)
Speed 40 ft., climb 40 ft.
STR 18 (+4) DEX 16 (+3) CON 16 (+3) INT 5 (-3) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Stealth +5
Senses darkvision 60 ft., passive Perception 13
Languages —
Challenge 4 (1,100 XP)
Aggressive. As a bonus action, the girallon can move up to its speed toward a hostile creature that it can see.
Keen Smell. The girallon has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Multiattack. The girallon makes five attacks: one with its bite and four with its claws.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 7 (1d6 + 4) piercing damage.
Claw. Melee Weapon Attack: +6 to hit, reach 10 ft., one target. Hit: 7 (1d6 + 4) slashing damage.
=== Grung | 224
Small humanoid (grung), lawful evil
Armor Class 12
Hit Points 11 (2d6 + 4)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 14 (+2) CON 15 (+2) INT 10 (+0) WIS 11 (+0) CHA 10 (+0)
Saving Throws Dex +4
Skills Athletics +2, Perception +2, Stealth +4, Survival +2
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 12
Languages Grung
Challenge 1/4 (50 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
=== Grung Elite Warrior | 224
Small humanoid (grung), lawful evil
Armor Class 13
Hit Points 49 (9d6 + 18)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 16 (+3) CON 15 (+2) INT 10 (+0) WIS 11 (+0) CHA 12 (+1)
Saving Throws Dex +5
Skills Athletics +2, Perception +2, Stealth +5, Survival +2
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 12
Languages Grung
Challenge 2 (450 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Shortbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Mesmerizing Chirr (Recharge 6). The grung makes a chirring noise to which grungs are immune. Each humanoid or beast that is within 15 feet of the grung and able to hear it must succeed on a DC 12 Wisdom saving throw or be stunned until the end of the grung's next turn.
=== Grung Wildling | 225
Small humanoid (grung), lawful evil
Armor Class 13 (16 with barkskin)
Hit Points 27 (5d6 + 10)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 16 (+3) CON 15 (+2) INT 10 (+0) WIS 15 (+2) CHA 11 (+0)
Saving Throws Dex +5
Skills Athletics +2, Perception +4, Stealth +5, Survival +4
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 14
Languages Grung
Challenge 1 (200 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Spellcasting. The grung is a 9th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). It knows the following ranger spells:
1st level (4 slots): cure wounds, jump
2nd level (3 slots): barkskin, spike growth
3rd level (2 slots): plant growth
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Shortbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
=== Hadrosaurus | 225
Large beast, unaligned
Armor Class 11 (natural armor)
Hit Points 19 (3d10 + 3)
Speed 40 ft.
STR 15 (+2) DEX 10 (+0) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages —
Challenge 1/4 (50 XP)
ACTIONS
Tail. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (1d10 + 2) bludgeoning damage.
=== Jaculi | 226
Large beast, unaligned
Armor Class 14 (natural armor)
Hit Points 16 (3d10)
Speed 30 ft., climb 20 ft.
STR 15 (+2) DEX 14 (+2) CON 11 (+0) INT 2 (-4) WIS 8 (-1) CHA 3 (-4)
Skills Athletics +4, Perception +1, Stealth +4
Senses blindsight 30 ft., passive Perception 11
Languages —
Challenge 1/2 (100 XP)
Camouflage. The jaculi has advantage on Dexterity (Stealth) checks made to hide.
Keen Smell. The jaculi has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) piercing damage.
Spring. The jaculi springs up to 30 feet in a straight line and makes a bite attack against a target within its reach. This attack has advantage if the jaculi springs at least 10 feet. If the attack hits, the bite deals an extra 7 (2d6) piercing damage.
=== Kamadan | 226
Large monstrosity, unaligned
Armor Class 13
Hit Points 67 (9d10 + 18)
Speed 30 ft.
STR 16 (+3) DEX 16 (+3) CON 14 (+2) INT 3 (-4) WIS 14 (+2) CHA 10 (+0)
Skills Perception +4, Stealth +7
Senses passive Perception 14
Languages —
Challenge 4 (1,100 XP)
Keen Smell. The kamadan has advantage on Wisdom (Perception) checks that rely on smell.
Pounce. If the kamadan moves at least 20 feet straight toward a creature and then hits it with a claw attack on the same turn, that target must succeed on a DC 13 Strength saving throw or be knocked prone. If the target is knocked prone, the kamadan can make two attacks—one with its bite and one with its snakes—against it as a bonus action.
ACTIONS
Multiattack. The kamadan makes two attacks: one with its bite or claw and one with its snakes.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Snakes. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 6 (1d6 + 3) piercing damage, and the target must make a DC 12 Constitution saving throw, taking 21 (6d6) poison damage on a failed save, or half as much damage on a successful one.
Sleep Breath (Recharges after a Short or Long Rest). The kamadan exhales sleep gas in a 30-foot cone. Each creature in that area must succeed on a DC 12 Constitution saving throw or fall unconscious for 10 minutes. This effect ends for a creature if it takes damage or someone uses an action to wake it.
=== Kobold Inventor | 227
Small humanoid (kobold), lawful evil
Armor Class 12
Hit Points 13 (3d6 + 3)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 12 (+1) INT 8 (-1) WIS 7 (-2) CHA 8 (-1)
Skills Perception +0
Senses darkvision 60 ft., passive Perception 10
Languages Common, Draconic
Challenge 1/4 (50 XP)
Pack Tactics. The kobold has advantage on an attack roll against a creature if at least one of the kobold's allies is within 5 feet of the creature and the ally isn't incapacitated.
Sunlight Sensitivity. While in sunlight, the kobold has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Sling. Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
Weapon Invention. The kobold uses one of the following options (roll a d8 or choose one); the kobold can use each one no more than once per day: (1) Acid. The kobold hurls a flask of acid. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: 7 (2d6) acid damage. (2) Alchemist's Fire. The kobold throws a flask of alchemist's fire. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: 2 (1d4) fire damage at the start of each of the target's turns. A creature can end this damage by using its action to make a DC 10 Dexterity check to extinguish the flames. (3) Basket of Centipedes. The kobold throws a small basket into a 5-foot-square space within 20 feet of it. A swarm of insects (centipedes) with 11 hit points emerges from the basket and rolls initiative. At the end of each of the swarm's turns, there's a 50 percent chance that the swarm disperses. (4) Green Slime Pot. The kobold throws a clay pot full of green slime at the target, and it breaks open on impact. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: The target is covered in a patch of green slime. Miss: A patch of green slime covers a randomly determined 5-foot-square section of wall or floor within 5 feet of the target. (5) Rot Grub Pot. The kobold throws a clay pot into a 5-foot-square space within 20 feet of it, and it breaks open on impact. A swarm of rot grubs emerges from the shattered pot and remains a hazard in that square. (6) Scorpion on a Stick. The kobold makes a melee attack with a scorpion tied to the end of a 5-foot-long pole. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage, and the target must make a DC 9 Constitution saving throw, taking 4 (1d8) poison damage on a failed save, or half as much damage on a successful one. (7) Skunk in a Cage. The kobold releases a skunk into an unoccupied space within 5 feet of it. The skunk has a walking speed of 20 feet, AC 10, 1 hit point, and no effective attacks. It rolls initiative and, on its turn, uses its action to spray musk at a random creature within 5 feet of it. The target must make a DC 9 Constitution saving throw. On a failed save, the target retches and can't take actions for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. A creature that doesn't need to breathe or is immune to poison automatically succeeds on the saving throw. Once the skunk has sprayed its musk, it can't do so again until it finishes a short or long rest. (8) Wasp Nest in a Bag. The kobold throws a small bag into a 5-foot-square space within 20 feet of it. A swarm of insects (wasps) with 11 hit points emerges from the bag and rolls initiative. At the end of each of the swarm's turns, there's a 50 percent chance that the swarm disperses.
=== Kobold Scale Sorcerer | 227
Small humanoid (kobold), lawful evil
Armor Class 15 (natural armor)
Hit Points 27 (5d6 + 10)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 9 (-1) CHA 14 (+2)
Skills Arcana +2, Medicine +1
Senses darkvision 60 ft., passive Perception 9
Languages Common, Draconic
Challenge 1 (200 XP)
Spellcasting. The kobold is a 3rd-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It has the following sorcerer spells prepared:
Cantrips (at will): fire bolt, mage hand, mending, poison spray
1st level (4 slots): charm person, chromatic orb, expeditious retreat
2nd level (2 slots): scorching ray
Sorcery Points. The kobold has 3 sorcery points. It regains all its spent sorcery points when it finishes a long rest. It can spend its sorcery points on the following options: Heightened Spell: When it casts a spell that forces a creature to make a saving throw to resist the spell's effects, the kobold can spend 3 sorcery points to give one target of the spell disadvantage on its first saving throw against the spell. Subtle Spell: When the kobold casts a spell, it can spend 1 sorcery point to cast the spell without any somatic or verbal components.
Pack Tactics. The kobold has advantage on an attack roll against a creature if at least one of the kobold's allies is within 5 feet of the creature and the ally isn't incapacitated.
Sunlight Sensitivity. While in sunlight, the kobold has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Liara Portyr | 228
Medium humanoid (human), lawful evil
Armor Class 15 (studded leather, shield)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 16 (+3) DEX 12 (+1) CON 15 (+2) INT 14 (+2) WIS 14 (+2) CHA 16 (+3)
Saving Throws Con +4, Wis +4
Skills Athletics +5, Deception +5, Insight +4, Intimidation +5
Senses passive Perception 12
Languages Common, Draconic, Dwarvish
Challenge 4 (1,100 XP)
Brave. Liara has advantage on saving throws against being frightened.
Flaming Fury. Once per turn, when Liara hits a creature with a melee weapon, she can cause fire to magically erupt from her weapon and deal an extra 10 (3d6) fire damage to the target.
ACTIONS
Multiattack. Liara makes three melee attacks.
Battleaxe. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage when used with two hands.
Heavy Crossbow. Ranged Weapon Attack: +3 to hit, range 100/400 ft., one target. Hit: 6 (1d10 + 1) piercing damage.
=== Mantrap | 228
Large plant, unaligned
Armor Class 12
Hit Points 45 (7d10 + 7)
Speed 5 ft.
STR 15 (+2) DEX 14 (+2) CON 12 (+1) INT 1 (-5) WIS 10 (+0) CHA 2 (-4)
Condition Immunities blinded, deafened, exhaustion, prone
Senses tremorsense 30 ft., passive Perception 10
Languages —
Challenge 1 (200 XP)
Attractive Pollen (1/Day). When the mantrap detects any creatures nearby, it can use its reaction to release pollen out to a radius of 30 feet. Any beast or humanoid within the area must succeed on a DC 11 Wisdom saving throw or be forced to use all its movement on its turns to get as close to the mantrap as possible. An affected target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
False Appearance. While the mantrap remains motionless, it is indistinguishable from an ordinary tropical plant.
ACTIONS
Engulf. Melee Weapon Attack: +4 to hit, reach 5 ft., one Medium or smaller creature. Hit: The target is trapped inside the mantrap's leafy jaws. While trapped in this way, the target is blinded and restrained, has total cover from attacks and other effects outside the mantrap, and takes 14 (4d6) acid damage at the start of each of the target's turns. If the mantrap dies, the creature inside it is no longer restrained by it. A mantrap can engulf only one creature at a time.
=== Mwaxanaré | 229
Medium humanoid (human), lawful neutral
Armor Class 10
Hit Points 13 (3d8)
Speed 30 ft.
STR 6 (-2) DEX 10 (+0) CON 11 (+0) INT 13 (+1) WIS 12 (+1) CHA 16 (+3)
Skills Deception +5, Nature +3, Persuasion +5, Religion +3
Senses passive Perception 11
Languages Auran, Common, telepathy 30 ft.
Challenge 1/8 (25 XP)
Spellcasting. Mwaxanaré is a 2nd-level spellcaster. Her spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). She regains her expended spell slots when she finishes a short or long rest. She knows the following warlock spells:
Cantrips (at will): eldritch blast, mage hand
1st level (2 slots): charm person, protection from evil and good, unseen servant
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +2 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 2 (1d4) piercing damage.
=== Pterafolk | 230
Large monstrosity, neutral evil
Armor Class 12 (natural armor)
Hit Points 26 (4d10 + 4)
Speed 30 ft., fly 50 ft.
STR 15 (+2) DEX 13 (+1) CON 12 (+1) INT 9 (-1) WIS 10 (+0) CHA 11 (+0)
Skills Perception +2, Survival +2
Senses passive Perception 12
Languages Common
Challenge 1 (200 XP)
Terror Dive. If the pterafolk is flying and dives at least 30 feet straight toward a target, and then hits that target with a melee weapon attack, the target is frightened until the end of its next turn.
ACTIONS
Multiattack. The pterafolk makes three attacks: one with its bite and two with its claws. Alternatively, it makes two melee attacks with its javelin.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) piercing damage.
Claw. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Javelin. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 9 (2d6 + 2) piercing damage.
=== Quetzalcoatlus | 231
Huge beast, unaligned
Armor Class 13 (natural armor)
Hit Points 30 (4d12 + 4)
Speed 10 ft., fly 80 ft.
STR 15 (+2) DEX 13 (+1) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages —
Challenge 2 (450 XP)
Dive Attack. If the quetzalcoatlus is flying and dives at least 30 feet toward a target and then hits with a bite attack, the attack deals an extra 10 (3d6) damage to the target.
Flyby. The quetzalcoatlus doesn't provoke an opportunity attack when it flies out of an enemy's reach.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 10 ft., one creature. Hit: 12 (3d6 + 2) piercing damage.
=== Ras Nsi | 231
Medium monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 15 (bracers of defense)
Hit Points 127 (17d8 + 51) reduced to 107; subtract 1 for each day that passes during the adventure
Speed 30 ft.
STR 17 (+3) DEX 16 (+3) CON 17 (+3) INT 18 (+4) WIS 18 (+4) CHA 21 (+5)
Saving Throws Con +6, Wis +7
Skills Deception +8, Persuasion +8, Religion +7, Stealth +6
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 14
Languages Abyssal, Common, Draconic
Challenge 7 (2,900 XP)
Special Equipment. Ras Nsi wears bracers of defense, wields a flame tongue longsword, and carries a sending stone matched to one carried by the guide Salida (see chapter 1).
Shapechanger. Ras Nsi can use his action to polymorph into a Medium snake or back into his yuan-ti form. His statistics are the same in each form. Any equipment he is wearing or carrying isn't transformed. He doesn't change form if he dies.
Innate Spellcasting. Ras Nsi's innate spellcasting ability is Charisma (spell save DC 16). He can innately cast the following spells, requiring no material components:
At will: animal friendship (snakes only)
3/day: suggestion
Spellcasting. Ras Nsi is an 11th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). Ras Nsi has the following wizard spells prepared:
Cantrips (at will): chill touch, fire bolt, mage hand, mending, poison spray
1st level (4 slots): expeditious retreat, false life, magic missile, shield
2nd level (3 slots): blindness/deafness, hold person, misty step
3rd level (3 slots): animate dead, counterspell, fireball
4th level (3 slots): blight, polymorph
5th level (2 slots): contact other plane, geas
6th level (1 slot): create undead
Magic Resistance. Ras Nsi has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. Ras Nsi makes three melee attacks, but can use Constrict only once.
Bite (Snake Form Only). Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage plus 7 (2d6) poison damage.
Constrict. Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 10 (2d6 + 3) bludgeoning damage, and the target is grappled (escape DC 14). Until this grapple ends, the target is restrained, and Ras Nsi can't constrict another target.
Flame Tongue Longsword (Yuan-ti Form Only). Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage when used with two hands, plus 7 (2d6) fire damage.
=== Stegosaurus | 232
Huge beast, unaligned
Armor Class 13 (natural armor)
Hit Points 76 (8d12 + 24)
Speed 40 ft.
STR 20 (+5) DEX 9 (-1) CON 17 (+3) INT 2 (-4) WIS 11 (+0) CHA 5 (-3)
Senses passive Perception 10
Languages —
Challenge 4 (1,100 XP)
ACTIONS
Tail. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 26 (6d6 + 5) piercing damage.
=== Stone Juggernaut | 232
Large construct, unaligned
Armor Class 15 (natural armor)
Hit Points 157 (15d10 + 75)
Speed 50 ft. (in one direction chosen at the start of its turn)
STR 22 (+6) DEX 1 (-5) CON 21 (+5) INT 2 (-4) WIS 11 (+0) CHA 3 (-4)
Damage Immunities poison; bludgeoning, piercing, and slashing damage from nonmagical attacks not made with adamantine weapons
Condition Immunities blinded, charmed, deafened, exhaustion, frightened, paralyzed, petrified, poisoned, prone
Senses blindsight 120 ft., passive Perception 10
Languages —
Challenge 12 (8,400 XP)
Devastating Roll. The juggernaut can move through the space of a prone creature. A creature whose space the juggernaut enters for the first time on a turn must make a DC 17 Dexterity saving throw, taking 55 (10d10) bludgeoning damage on a failed save, or half as much damage on a successful one.
Immutable Form. The juggernaut is immune to any spell or effect that would alter its form.
Regeneration. As long as it has 1 hit point left, the juggernaut magically regains all its hit points daily at dawn. The juggernaut is destroyed and doesn't regenerate if it drops to 0 hit points.
Siege Monster. The juggernaut deals double damage to objects and structures.
ACTIONS
Slam. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 25 (3d12 + 6) bludgeoning damage. If the target is a Large or smaller creature, it must succeed on a DC 17 Strength saving throw or be knocked prone.
=== Su-monster | 233
Medium monstrosity, chaotic evil
Armor Class 12
Hit Points 27 (5d8 + 5)
Speed 30 ft., climb 30 ft.
STR 14 (+2) DEX 15 (+2) CON 12 (+1) INT 9 (-1) WIS 13 (+1) CHA 9 (-1)
Skills Athletics +6, Perception +3
Senses passive Perception 13
Languages —
Challenge 1 (200 XP)
ACTIONS
Multiattack. The su-monster makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage, or 12 (4d4 + 2) slashing damage if the su-monster is hanging by its tail and all four of its limbs are free.
Psychic Crush (Recharge 5-6). The su-monster targets one creature it can see within 30 feet of it. The target must succeed on a DC 11 Wisdom saving throw or take 17 (5d6) psychic damage and be stunned for 1 minute. The stunned target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Tabaxi Hunter | 233
Medium humanoid (tabaxi), chaotic good
Armor Class 14 (leather armor)
Hit Points 40 (9d8)
Speed 30 ft., climb 20 ft.
STR 10 (+0) DEX 17 (+3) CON 11 (+0) INT 13 (+1) WIS 14 (+2) CHA 15 (+2)
Skills Athletics +2, Perception +4, Stealth +5, Survival +6
Senses darkvision 60 ft., passive Perception 14
Languages Common plus any one language
Challenge 1 (200 XP)
Feline Agility. When the tabaxi moves on its turn in combat, it can double its speed until the end of the turn. Once it uses this ability, the tabaxi can't use it again until it moves 0 feet on one of its turns.
ACTIONS
Multiattack. The tabaxi makes two attacks with its claws, its shortsword, or its shortbow.
Claws. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d4) slashing damage.
Shortsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Shortbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
=== Tabaxi Minstrel | 234
Medium humanoid (tabaxi), chaotic good
Armor Class 12
Hit Points 22 (5d8)
Speed 30 ft., climb 20 ft.
STR 10 (+0) DEX 15 (+2) CON 11 (+0) INT 14 (+2) WIS 12 (+1) CHA 16 (+3)
Skills Perception +3, Performance +7, Persuasion +5, Stealth +4
Senses darkvision 60 ft., passive Perception 13
Languages Common plus any two languages
Challenge 1/4 (50 XP)
Feline Agility. When the tabaxi moves on its turn in combat, it can double its speed until the end of the turn. Once it uses this ability, the tabaxi can't use it again until it moves 0 feet on one of its turns.
Inspire (1/Day). While taking a short rest, the tabaxi can spend 1 minute singing, playing an instrument, telling a story, or reciting a poem to soothe and inspire creatures other than itself. Up to five creatures of the tabaxi's choice that can see and hear its performance gain 8 temporary hit points at the end of the tabaxi's short rest.
ACTIONS
Multiattack. The tabaxi makes two claws attacks or two dart attacks.
Claws. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d4) slashing damage.
Dart. Ranged Weapon Attack: +4 to hit, range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Thorny | 234
Medium plant, neutral
Armor Class 14 (natural armor)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 6 (-2)
Skills Perception +4, Stealth +3
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 14
Languages —
Challenge 1 (200 XP)
Plant Camouflage. The thorny has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The thorny regains 5 hit points at the start of its turn. If it takes cold, fire, or necrotic damage, this trait doesn't function at the start of the thorny's next turn. The thorny dies only if it starts its turn with 0 hit points and doesn't regenerate.
Thorny Body. At the start of its turn, the thorny deals 2 (1d4) piercing damage to any creature grappling it.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 8 (2d6 + 1) piercing damage.
=== Tri-flower Frond | 235
Medium plant, unaligned
Armor Class 10
Hit Points 11 (2d8 + 2)
Speed 5 ft.
STR 1 (-5) DEX 10 (+0) CON 12 (+1) INT 1 (-5) WIS 10 (+0) CHA 1 (-5)
Condition Immunities blinded, deafened, exhaustion, prone
Senses blindsight 30 ft., passive Perception 10
Languages —
Challenge 1/2 (100 XP)
ACTIONS
Multiattack. The tri-flower frond uses its orange blossom, then its yellow blossom, and then its red blossom.
Orange Blossom. The tri-flower frond chooses one creature it can see within 5 feet of it. The target must succeed on a DC 11 Constitution saving throw or be poisoned for 1 hour. While poisoned in this way, the target is unconscious. At the end of each minute, the poisoned target can repeat the saving throw, ending the effect on itself on a success.
Yellow Blossom. The tri-flower frond chooses one creature it can see within 5 feet of it. The target must succeed on a DC 11 Dexterity saving throw, or it is covered with corrosive sap and takes 5 acid damage at the start of each of its turns. Dousing the target with water reduces the acid damage by 1 point per pint or flask of water used.
Red Blossom. Melee Weapon Attack: +2 to hit, reach 5 ft., one creature. Hit: 2 (1d4) piercing damage, and the target is grappled (escape DC 11). Until this grapple ends, the target takes 5 (2d4) poison damage at the start of each of its turns. The red blossom can grapple only one target at a time. Another creature within reach of the tri-flower frond can use its action to end the grapple on the target.
=== Vegepygmy | 235
Small plant, neutral
Armor Class 13 (natural armor)
Hit Points 9 (2d6 + 2)
Speed 30 ft.
STR 7 (-2) DEX 14 (+2) CON 13 (+1) INT 6 (-2) WIS 11 (+0) CHA 7 (-2)
Skills Perception +2, Stealth +4
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 12
Languages Vegepygmy
Challenge 1/4 (50 XP)
Plant Camouflage. The vegepygmy has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The vegepygmy regains 3 hit points at the start of its turn. If it takes cold, fire, or necrotic damage, this trait doesn't function at the start of the vegepygmy's next turn. The vegepygmy dies only if it starts its turn with 0 hit points and doesn't regenerate.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Sling. Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
=== Vegepygmy Chief | 236
Small plant, neutral
Armor Class 14 (natural armor)
Hit Points 33 (6d6 + 12)
Speed 30 ft.
STR 14 (+2) DEX 14 (+2) CON 14 (+2) INT 7 (-2) WIS 12 (+1) CHA 9 (-1)
Skills Perception +3, Stealth +4
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 13
Languages Vegepygmy
Challenge 2 (450 XP)
Plant Camouflage. The vegepygmy has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The vegepygmy regains 5 hit points at the start of its turn. If it takes cold, fire, or necrotic damage, this trait doesn't function at the start of the vegepygmy's next turn. The vegepygmy dies only if it starts its turn with 0 hit points and doesn't regenerate.
ACTIONS
Multiattack. The vegepygmy makes two attacks with its claws or two melee attacks with its spear.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Spear. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.
Spores (1/Day). A 15-foot-radius cloud of toxic spores extends out from the vegepygmy. The spores spread around corners. Each creature in that area that isn't a plant must succeed on a DC 12 Constitution saving throw or be poisoned. While poisoned in this way, a target takes 9 (2d8) poison damage at the start of each of its turns. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Velociraptor | 236
Tiny beast, unaligned
Armor Class 13 (natural armor)
Hit Points 10 (3d4 + 3)
Speed 30 ft.
STR 6 (-2) DEX 14 (+2) CON 13 (+1) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3
Senses passive Perception 13
Languages —
Challenge 1/4 (50 XP)
Pack Tactics. The velociraptor has advantage on an attack roll against a creature if at least one of the velociraptor's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The velociraptor makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage.
=== Volothamp "Volo" Geddarm | 236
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
=== Xandala | 237
Medium humanoid (half-elf), neutral evil
Armor Class 13 (natural armor)
Hit Points 71 (11d8 + 22)
Speed 30 ft.
STR 10 (+0) DEX 11 (+0) CON 14 (+2) INT 18 (+4) WIS 16 (+3) CHA 18 (+4)
Saving Throws Int +7, Wis +6
Skills Arcana +7, Deception +10, History +7, Insight +6, Survival +6
Senses passive Perception 13
Languages Common, Draconic, Dwarvish, Elvish, Halfling
Challenge 7 (2,900 XP)
Spellcasting. Xandala is a 9th-level spellcaster. Her spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). Xandala has the following sorcerer spells prepared:
Cantrips (at will): acid splash, fire bolt, light, mage hand, ray of frost
1st level (4 slots): chromatic orb, feather fall, shield
2nd level (4 slots): invisibility, misty step
3rd level (3 slots): fireball, fly
4th level (3 slots): ice storm, polymorph
5th level (1 slot): dominate person
Quickened Spell (3/Day). When she casts a spell that has a casting time of 1 action, Xandala changes the casting time to 1 bonus action for that casting.
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage, or 4 (1d8) bludgeoning damage when used with two hands.
=== Yellow Musk Creeper | 238
Medium plant, unaligned
Armor Class 6
Hit Points 60 (11d8 + 11)
Speed 5 ft., climb 5 ft.
STR 12 (+1) DEX 3 (-4) CON 12 (+1) INT 1 (-5) WIS 10 (+0) CHA 3 (-4)
Condition Immunities blinded, deafened, exhaustion, prone
Senses blindsight 30 ft., passive Perception 10
Languages —
Challenge 2 (450 XP)
False Appearance. While the creeper remains motionless, it is indistinguishable from an ordinary flowering vine.
Regeneration. The creeper regains 10 hit points at the start of its turn. If the creeper takes fire, necrotic, or radiant damage, this trait doesn't function at the start of its next turn. The creeper dies only if it starts its turn with 0 hit points and doesn't regenerate.
ACTIONS
Touch. Melee Weapon Attack: +3 to hit, reach 5 ft., one creature. Hit: 13 (3d8) psychic damage. If the target is a humanoid that drops to 0 hit points as a result of this damage, it dies and is implanted with a yellow musk creeper bulb. Unless the bulb is destroyed, the corpse animates as a yellow musk zombie after being dead for 24 hours. The bulb is destroyed if the creature is raised from the dead before it can transform into a yellow musk zombie, or if the corpse is targeted by a remove curse spell or similar magic before it animates.
Yellow Musk (3/Day). The creeper's flowers release a strong musk that targets all humanoids within 30 feet of it. Each target must succeed on a DC 11 Wisdom saving throw or be charmed by the creeper for 1 minute. A creature charmed in this way does nothing on its turn except move as close as it can to the creeper. A creature charmed by the creeper can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Yellow Musk Zombie | 238
Medium undead, unaligned
Armor Class 9
Hit Points 33 (6d8 + 6)
Speed 20 ft.
STR 13 (+1) DEX 9 (-1) CON 12 (+1) INT 1 (-5) WIS 6 (-2) CHA 3 (-4)
Condition Immunities charmed, exhaustion
Senses blindsight 30 ft., passive Perception 8
Languages —
Challenge 1/4 (50 XP)
Undead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is fire or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Slam. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) bludgeoning damage.
=== Yuan-ti Broodguard | 239
Medium humanoid (yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 45 (7d8 + 14)
Speed 30 ft.
STR 15 (+2) DEX 14 (+2) CON 14 (+2) INT 6 (-2) WIS 11 (+0) CHA 4 (-3)
Saving Throws Str +4, Dex +4, Wis +2
Skills Perception +2
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 12
Languages Abyssal, Common, Draconic
Challenge 2 (450 XP)
Mental Resistance. The broodguard has advantage on saving throws against being charmed, and magic can't paralyze it.
Reckless. At the start of its turn, the broodguard can gain advantage on all melee weapon attack rolls it makes during that turn, but attack rolls against it have advantage until the start of its next turn.
ACTIONS
Multiattack. The broodguard makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
=== Yuan-ti Nightmare Speaker | 240
Medium monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 71 (13d8 + 13)
Speed 30 ft.
STR 16 (+3) DEX 14 (+2) CON 13 (+1) INT 14 (+2) WIS 12 (+1) CHA 16 (+3)
Saving Throws Wis +3, Cha +5
Skills Deception +5, Stealth +4
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 11
Languages Abyssal, Common, Draconic
Challenge 4 (1,100 XP)
Shapechanger. The yuan-ti can use its action to polymorph into a Medium snake or back into its true form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. If it dies, it stays in its current form.
Death Fangs (2/Day). The first time the yuan-ti hits with a melee attack on its turn, it can deal an extra 16 (3d10) necrotic damage to the target.
Innate Spellcasting (Yuan-ti Form Only). The yuan-ti's innate spellcasting ability is Charisma (spell save DC 13). The yuan-ti can innately cast the following spells, requiring no material components:
At will: animal friendship (snakes only)
3/day: suggestion
Magic Resistance. The yuan-ti has advantage on saving throws against spells and other magical effects.
Spellcasting (Yuan-ti Form Only). The yuan-ti is a 6th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
Cantrip (at will): chill touch, eldritch blast (range 300 ft., +3 bonus to each damage roll), mage hand, message, poison spray, prestidigitation
1st-3rd level (2 3rd-level slots): arms of Hadar, darkness, fear, hex, hold person, hunger of Hadar, witch bolt
ACTIONS
Multiattack (Yuan-ti Form Only). The yuan-ti makes one constrict attack and one scimitar attack.
Constrict. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage, and the target is grappled (escape DC 14) if it is a Large or smaller creature. Until this grapple ends, the target is restrained, and the yuan-ti can't constrict another target.
Scimitar (Yuan-ti Form Only). Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Invoke Nightmare (Recharges after a Short or Long Rest). The yuan-ti taps into the nightmares of a creature it can see within 60 feet of it and creates an illusory, immobile manifestation of the creature's deepest fears, visible only to that creature. The target must make a DC 13 Intelligence saving throw. On a failed save, the target takes 11 (2d10) psychic damage and is frightened of the manifestation, believing it to be real. The yuan-ti must concentrate to maintain the illusion (as if concentrating on a spell), which lasts for up to 1 minute and can't be harmed. The target can repeat the saving throw at the end of each of its turns, ending the illusion on a success, or taking 11 (2d10) psychic damage on a failure.
=== Zindar | 240
Medium humanoid (half-dragon), lawful good
Armor Class 13 (natural armor)
Hit Points 110 (17d8 + 34)
Speed 30 ft.
STR 14 (+2) DEX 10 (+0) CON 14 (+2) INT 16 (+3) WIS 15 (+2) CHA 18 (+4)
Saving Throws Con +5, Wis +5
Skills Arcana +6, History +9, Insight +5, Investigation +9
Damage Resistances fire
Senses blindsight 10 ft., darkvision 60 ft., passive Perception 12
Languages Common, Draconic, Dwarvish, Primordial
Challenge 8 (3,900 XP)
Spellcasting. Zindar is a 14th-level spellcaster. His spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). Zindar knows the following sorcerer spells:
Cantrips (at will): fire bolt, friends, light, mage hand, mending, message
1st level (6 slots): magic missile, shield, sleep
2nd level (4 slots): detect thoughts, knock
3rd level (3 slots): clairvoyance, tongues
4th level (3 slots): dominate beast, stoneskin
5th level (3 slots): hold monster, telekinesis
6th level (1 slot): true seeing
7th level (1 slot): fire storm
Dragon Wings. As a bonus action on his turn, Zindar can sprout a pair of dragon wings from his back, gaining a flying speed of 30 feet until he dismisses them as a bonus action.
ACTIONS
Quarterstaff. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, or 6 (1d8 + 2) bludgeoning damage when used with two hands.
Breath Weapon (Recharge 5-6). Zindar uses one of the following options: Fire Breath: Zindar exhales fire in a 15-foot cone. Each creature in that area must make a DC 15 Dexterity saving throw, taking 22 (4d10) fire damage on a failed save, or half as much damage on a successful one. Weakening Breath: Zindar exhales gas in a 15-foot cone. Each creature in that area must succeed on a DC 15 Strength saving throw or have disadvantage on Strength-based attack rolls, Strength checks, and Strength saving throws for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Ankylosaurus Zombie | 241
Huge undead, unaligned
Armor Class 14 (natural armor)
Hit Points 68 (8d12 + 16)
Speed 20 ft.
STR 19 (+4) DEX 9 (-1) CON 15 (+2) INT 2 (-4) WIS 6 (-2) CHA 3 (-4)
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 8
Languages —
Challenge 3 (700 XP)
Undead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Tail. Melee Weapon Attack: +6 to hit, reach 10 ft., one target. Hit: 18 (4d6 + 4) bludgeoning damage. If the target is a creature, it must succeed on a DC 14 Strength saving throw or be knocked prone.
=== Girallon Zombie | 241
Large undead, chaotic evil
Armor Class 11 (natural armor)
Hit Points 59 (7d10 + 21)
Speed 30 ft., climb 30 ft.
STR 18 (+4) DEX 12 (+1) CON 16 (+3) INT 3 (-4) WIS 7 (-2) CHA 5 (-3)
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 8
Languages —
Challenge 3 (700 XP)
Aggressive. As a bonus action, the zombie can move up to its speed toward a hostile creature that it can see.
Undead Fortitude. If damage reduces the zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Multiattack. The zombie makes five attacks: one with its bite and four with its claws.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Claw. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 6 (1d4 + 4) slashing damage.
=== Tyrannosaurus Zombie | 242
Huge undead, unaligned
Armor Class 11 (natural armor)
Hit Points 136 (13d12 + 52)
Speed 40 ft.
STR 25 (+7) DEX 6 (-2) CON 19 (+4) INT 1 (-5) WIS 3 (-4) CHA 5 (-3)
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 6
Languages —
Challenge 8 (3,900 XP)
Disgorge Zombie. As a bonus action, the tyrannosaurus zombie can disgorge a normal zombie, which appears in an unoccupied space within 10 feet of it. The disgorged zombie acts on its own initiative count. After a zombie is disgorged, roll a d6. On a roll of 1, the tyrannosaurus zombie runs out of zombies to disgorge and loses this trait. If the tyrannosaurus zombie still has this trait when it dies, 1d4 normal zombies erupt from its corpse at the start of its next turn. These zombies act on their own initiative count.
Undead Fortitude. If damage reduces the tyrannosaurus zombie to 0 hit points, it must make a Constitution saving throw with a DC of 5 + the damage taken, unless the damage is radiant or from a critical hit. On a success, the zombie drops to 1 hit point instead.
ACTIONS
Multiattack. The tyrannosaurus zombie makes two attacks: one with its bite and one with its tail. It can't make both attacks against the same target.
Bite. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 33 (4d12 + 7) piercing damage. If the target is a Medium or smaller creature, it is grappled (escape DC 17). Until this grapple ends, the target is restrained and the tyrannosaurus zombie can't bite another target or disgorge zombies.
Tail. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 20 (3d8 + 7) bludgeoning damage.
=== Zorbo | 242
Small monstrosity, unaligned
Armor Class 10 (see Natural Armor feature)
Hit Points 27 (6d6 + 6)
Speed 30 ft., climb 30 ft.
STR 13 (+1) DEX 11 (+0) CON 13 (+1) INT 3 (-4) WIS 12 (+1) CHA 7 (-2)
Skills Athletics +3
Senses passive Perception 11
Languages —
Challenge 1/2 (100 XP)
Magic Resistance. The zorbo has advantage on saving throws against spells and other magical effects.
Natural Armor. The zorbo magically absorbs the natural strength of its surroundings, adjusting its Armor Class based on the material it is standing or climbing on: AC 15 for wood or bone, AC 17 for earth or stone, or AC 19 for metal. If the zorbo isn't in contact with any of these substances, its AC is 10.
ACTIONS
Destructive Claws. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 8 (2d6 + 1) slashing damage, and if the target is a creature wearing armor, carrying a shield, or in possession of a magic item that improves its AC, it must make a DC 11 Dexterity saving throw. On a failed save, one such item worn or carried by the creature (the target's choice) magically deteriorates, taking a permanent and cumulative -1 penalty to the AC it offers, and the zorbo gains a +1 bonus to AC until the start of its next turn. Armor reduced to an AC of 10 or a shield or magic item that drops to a 0 AC increase is destroyed.
"""

RAW_HOTDQ = r"""
=== Ambush Drake | 89
Medium dragon, unaligned
Armor Class 13 (natural armor)
Hit Points 22 (4d6 + 8)
Speed 30 ft.
STR 13 (+1) DEX 15 (+2) CON 14 (+2) INT 4 (-3) WIS 11 (+0) CHA 6 (-2)
Skills Perception +4, Stealth +4
Damage Resistances poison
Senses darkvision 60 ft., passive Perception 14
Languages understands Draconic but can't speak it
Challenge 1/2 (100 XP)
Pack Tactics. The drake has advantage on an attack roll against a creature if at least one of the drake's allies is within 5 feet of the creature and the ally isn't incapacitated.
Surprise Attack. If the drake surprises a creature and hits it with an attack during the first round of combat, the target takes an extra 7 (2d6) damage from the attack.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) piercing damage.
=== Azbara Jos | 89
Medium humanoid (human), lawful evil
Armor Class 13 (16 with mage armor)
Hit Points 39 (6d8 + 12)
Speed 30 ft.
STR 9 (-1) DEX 16 (+3) CON 14 (+2) INT 16 (+3) WIS 13 (+1) CHA 11 (+0)
Saving Throws Int +5, Wis +3
Skills Arcana +5, Deception +2, Insight +3, Stealth +5
Senses passive Perception 11
Languages Common, Draconic, Infernal, Primordial, Thayan
Challenge 4 (1,100)
Special Equipment. Azbara has two scrolls of mage armor.
Potent Cantrips. When Azbara casts an evocation cantrip and misses, or the target succeeds on its saving throw, the target still takes half the cantrip's damage but suffers no other effect.
Sculpt Spells. When Azbara casts an evocation spell that affects other creatures that he can see, he can choose a number of them equal to 1 + the spell's level to succeed on their saving throws against the spell. Those creatures take no damage if they would normally take half damage from the spell.
Spellcasting. Azbara is a 6th-level spellcaster that uses Intelligence as his spellcasting ability (spell save DC 13, +5 to hit with spell attacks). Azbara has the following spells prepared from the wizard spell list:
Cantrips (at will): mage hand, prestidigitation, ray of frost, shocking grasp
1st level (4 slots): fog cloud, magic missile, shield, thunderwave
2nd level (3 slots): invisibility, misty step, scorching ray
3rd level (3 slots): counterspell, dispel magic, fireball
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
=== Blagothkus | 90
Huge giant (cloud giant), neutral evil
Armor Class 17 (splint)
Hit Points 138 (12d12 + 60)
Speed 40 ft.
STR 26 (+8) DEX 13 (+1) CON 20 (+5) INT 16 (+3) WIS 15 (+2) CHA 15 (+2)
Saving Throws Con +9, Wis +6, Cha +6
Skills Arcana +7, Insight +6, Intimidation +6, Perception +6
Senses passive Perception 16
Languages Common, Draconic, Giant
Challenge 9 (5,000 XP)
Keen Smell. Blagothkus has advantage on Wisdom (Perception) checks that rely on smell.
Innate Spellcasting. Blagothkus can innately cast the following spells (spell save DC 15), requiring no material components:
3/day each: fog cloud, levitate
Spellcasting. Blagothkus is a 5th-level spellcaster that uses Intelligence as his spellcasting ability (spell save DC 15, +7 to hit with spell attacks). Blagothkus has the following spells prepared from the wizard spell list:
Cantrips (at will): light, mage hand, prestidigitation
1st level (4 slots): detect magic, identify, magic missile, shield
2nd level (3 slots): gust of wind, misty step, shatter
3rd level (2 slots): fly, lightning bolt
ACTIONS
Multiattack. Blagothkus attacks twice with his morningstar.
Morningstar. Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 21 (3d8 + 8) piercing damage.
=== Captain Othelstan | 90
Medium humanoid (human), lawful evil
Armor Class 19 (splint, shield)
Hit Points 93 (11d10 + 33)
Speed 30 ft.
STR 19 (+4) DEX 10 (+0) CON 16 (+3) INT 13 (+1) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +7, Con +6
Skills Athletics +7, Intimidation +4, Perception +5, Religion +4
Senses passive Perception 15
Languages Common, Draconic, Giant
Challenge 5 (1,800)
Action Surge (Recharges when Othelstan Finishes a Short or Long Rest). On his turn, Othelstan can take one additional action.
Tiamat's Blessing of Retribution. When Othelstan takes damage that reduces him to 0 hit points, he immediately regains 20 hit points. If he has 20 hit points or fewer at the end of his next turn, he dies.
ACTIONS
Multiattack. Othelstan attacks twice with his flail or spear, or makes two ranged attacks with his spears.
Flail. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) bludgeoning damage.
Spear. Melee or Ranged Weapon Attack: +7 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
=== Dragonclaw | 90
Medium humanoid (human), neutral evil
Armor Class 14 (leather armor)
Hit Points 16 (3d8 + 3)
Speed 30 ft.
STR 9 (-1) DEX 16 (+3) CON 13 (+1) INT 11 (+0) WIS 10 (+0) CHA 12 (+1)
Saving Throws Wis +2
Skills Deception +3, Stealth +5
Senses passive Perception 10
Languages Common, Draconic
Challenge 1 (200 XP)
Dragon Fanatic. The dragonclaw has advantage on saving throws against being charmed or frightened. While the dragonclaw can see a dragon or higher-ranking Cult of the Dragon cultist friendly to it, the dragonclaw ignores the effects of being charmed or frightened.
Fanatical Advantage. Once per turn, if the dragonclaw makes a weapon attack with advantage on the attack roll and hits, it deals an extra 7 (2d6) damage.
Pack Tactics. The dragonclaw has advantage on an attack roll against a creature if at least one of the dragonclaw's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The dragonclaw attacks twice with its scimitar.
Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
=== Dralmorrer Borngray | 91
Medium humanoid (high-elf), neutral evil
Armor Class 16 (studded leather armor, shield)
Hit Points 52 (7d10 + 14)
Speed 30 ft.
STR 18 (+4) DEX 14 (+2) CON 14 (+2) INT 16 (+3) WIS 10 (+0) CHA 8 (-1)
Saving Throws Str +6, Con +4
Skills Arcana +5, Deception +1, Insight +2, Perception +2, Religion +5
Senses darkvision 60 ft., passive Perception 12
Languages Common, Bullywug, Draconic, Elvish, Goblin, Sylvan
Challenge 3 (700 XP)
Fey Ancestry. Dralmorrer has advantage on saving throws against being charmed, and magic can't put him to sleep.
Spellcasting. Dralmorrer is a 7th-level spellcaster that uses Intelligence as his spellcasting ability (spell save DC 13, +5 to hit with spell attacks). Dralmorrer has the following spells prepared from the wizard spell list:
Cantrips (at will): fire bolt, prestidigitation, shocking grasp
1st level (4 slots): longstrider, magic missile, shield, thunderwave
2nd level (2 slots): magic weapon, misty step
War Magic. When Dralmorrer uses his action to cast a cantrip, he can also take a bonus action to make one weapon attack.
Weapon Bond. Provided his longsword is on the same plane, Dralmorrer can take a bonus action to teleport it to his hand.
ACTIONS
Multiattack. Dralmorrer attacks twice, either with his longsword or dagger.
Longsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage.
Dagger. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 6 (1d4 + 4) piercing damage.
=== Frulam Mondath | 91
Medium humanoid (human), lawful evil
Armor Class 16 (chain mail)
Hit Points 44 (8d8 + 8)
Speed 30 ft.
STR 14 (+2) DEX 10 (+0) CON 13 (+1) INT 11 (+0) WIS 18 (+4) CHA 15 (+2)
Saving Throws Wis +6, Cha +4
Skills Deception +4, History +2, Religion +2
Senses passive Perception 14
Languages Common, Draconic, Infernal
Challenge 2 (450 XP)
Spellcasting. Frulam is a 5th-level spellcaster that uses Wisdom as her spellcasting ability (spell save DC 14, +6 to hit with spell attacks). Frulam has the following spells prepared from the cleric spell list:
Cantrips (at will): light, sacred flame, thaumaturgy
1st level (4 slots): command, cure wounds, healing word, sanctuary
2nd level (3 slots): calm emotions, hold person, spiritual weapon
3rd level (2 slots): mass healing word, spirit guardians
ACTIONS
Multiattack. Frulam attacks twice with her halberd.
Halberd. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 7 (1d10 + 2) bludgeoning damage.
=== Guard Drake | 92
Medium dragon, unaligned
Armor Class 14 (natural armor)
Hit Points 52 (7d8 + 21)
Speed 30 ft.
STR 16 (+3) DEX 11 (+0) CON 16 (+3) INT 4 (-3) WIS 10 (+0) CHA 7 (-2)
Skills Perception +2
Damage Resistances lightning
Senses darkvision 60 ft., passive Perception 12
Languages understands Draconic but can't speak it
Challenge 2 (450 XP)
ACTIONS
Multiattack. The drake attacks twice, once with its bite and once with its tail.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
Tail. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage.
=== Jamna Gleamsilver | 92
Small humanoid (gnome), neutral
Armor Class 15 (leather armor)
Hit Points 22 (4d6 + 8)
Speed 25 ft.
STR 8 (-1) DEX 17 (+3) CON 14 (+2) INT 15 (+2) WIS 10 (+0) CHA 12 (+1)
Saving Throws Dex +5, Int +4
Skills Acrobatics +5, Deception +3, Insight +2, Perception +4, Persuasion +3, Stealth +7
Senses darkvision 60 ft., passive Perception 14
Languages Common, Gnomish, Goblin, Sylvan
Challenge 1 (200 XP)
Cunning Action. Jamna can take a bonus action to take the Dash, Disengage, or Hide action.
Gnome Cunning. Jamna has advantage on Intelligence, Wisdom, and Charisma saving throws against magic.
Spellcasting. Jamna is a 4th-level spellcaster that uses Intelligence as her spellcasting ability (spell save DC 12, +4 to hit with spell attacks). Jamna has the following spells prepared from the wizard spell list:
Cantrips (at will): mage hand, minor illusion, prestidigitation, ray of frost
1st level (3 slots): charm person, color spray, disguise self, longstrider
ACTIONS
Multiattack. Jamna attacks twice with her shortswords.
Shortsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage, or 9 (1d6 + 3 plus 1d6) piercing damage if the target is Medium or larger.
=== Langdedrosa Cyanwrath | 92
Medium humanoid (half-dragon), lawful evil
Armor Class 17 (splint)
Hit Points 57 (6d12 + 18)
Speed 30 ft.
STR 19 (+4) DEX 13 (+1) CON 16 (+3) INT 10 (+0) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +6, Con +5
Skills Athletics +6, Intimidation +3, Perception +4
Damage Resistances lightning
Senses blindsight 10 ft., darkvision 60 ft., passive Perception 14
Languages Common, Draconic
Challenge 4 (1,100 XP)
Action Surge (Recharges when Langdedrosa Finishes a Short or Long Rest). On his turn, Langdedrosa can take one additional action.
Improved Critical. Langdedrosa's weapon attacks score a critical hit on a roll of 19 or 20.
ACTIONS
Multiattack. Langdedrosa attacks twice, either with his greatsword or spear.
Greatsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.
Spear. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Lightning Breath (Recharge 5-6). Langdedrosa breathes lightning in a 30-foot line that is 5 feet wide. Each creature in the line must make a DC 13 Dexterity saving throw, taking 22 (4d10) lightning damage on a failed save, or half as much damage on a successful one.
=== Pharblex Spattergoo | 92
Medium humanoid (bullywug), chaotic evil
Armor Class 15 (studded leather armor, shield)
Hit Points 59 (7d8 + 28)
Speed 20 ft., swim 40 ft.
STR 15 (+2) DEX 12 (+1) CON 18 (+4) INT 11 (+0) WIS 16 (+3) CHA 7 (-2)
Saving Throws Str +4, Con +6
Skills Perception +5, Religion +2, Stealth +3
Senses passive Perception 15
Languages Common, Bullywug
Challenge 3 (700 XP)
Amphibious. Pharblex can breathe air and water.
Poison Strike (3/Day). Once per turn, when Pharblex hits with a melee attack, he can expend a use of this trait to deal an extra 9 (2d8) poison damage.
Spellcasting. Pharblex is a 6th-level spellcaster that uses Wisdom as his spellcasting ability (spell save DC 13, +5 to hit with spell attacks). Pharblex has the following spells prepared from the druid spell list:
Cantrips (at will): druidcraft, guidance, poison cloud
1st level (4 slots): cure wounds, entangle, healing word, thunderwave
2nd level (3 slots): barkskin, beast sense, spike growth
3rd level (3 slots): plant growth, water walk
Standing Leap. As part of his movement and without a running start, Pharblex can long jump up to 20 feet and high jump up to 10 feet.
Swamp Camouflage. Pharblex has advantage on Dexterity (Stealth) checks made to hide in swampy terrain.
ACTIONS
Multiattack. Pharblex attacks twice, once with his bite and once with his spear.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Spear. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Rath Modar | 93
Medium humanoid (human), lawful evil
Armor Class 13 (16 with mage armor)
Hit Points 71 (11d8 + 22)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 14 (+2) INT 18 (+4) WIS 14 (+2) CHA 10 (+0)
Saving Throws Int +7, Wis +5
Skills Arcana +7, Deception +3, Insight +5, Stealth +6
Senses passive Perception 12
Languages Common, Draconic, Infernal, Primordial, Thayan
Challenge 6 (2,300 XP)
Special Equipment. Rath has a staff of fire, and scrolls of dimension door, feather fall, and fireball.
Spellcasting. Rath is an 11th-level spellcaster who uses Intelligence as his spellcasting ability (spell save DC 15, +7 to hit with spell attacks). Rath has the following spells prepared from the wizard spell list:
Cantrips (at will): fire bolt, minor illusion, prestidigitation, shocking grasp
1st level (4 slots): chromatic orb, color spray, mage armor, magic missile
2nd level (3 slots): detect thoughts, mirror image, phantasmal force
3rd level (3 slots): counterspell, fireball, major image
4th level (3 slots): confusion, greater invisibility
5th level (2 slots): mislead, seeming
6th level (1 slot): globe of invulnerability
ACTIONS
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d8) bludgeoning damage.
REACTIONS
Illusory Self (Recharges when Rath Finishes a Short or Long Rest). When a creature Rath can see makes an attack roll against him, he can interpose an illusory duplicate between the attacker and him. The attack automatically misses Rath, then the illusion dissipates.
=== Rezmir | 94
Medium humanoid (half-black dragon), neutral evil
Armor Class 13 (15 with the Black Dragon Mask)
Hit Points 90 (12d8 + 36)
Speed 30 ft.
STR 18 (+4) DEX 16 (+3) CON 16 (+3) INT 15 (+2) WIS 12 (+1) CHA 14 (+2)
Saving Throws Dex +6, Wis +4
Skills Arcana +5, Stealth +9
Damage Immunities acid
Condition Immunities charmed, frightened
Senses blindsight 10 ft., darkvision 120 ft., passive Perception 11
Languages Common, Draconic, Infernal, Giant, Netherese
Challenge 7 (2,900 XP)
Special Equipment. Rezmir has the Black Dragon Mask, Hazirawn, and an insignia of claws (see appendix C for all items).
Amphibious. Rezmir can breathe air and water.
Dark Advantage. Once per turn, Rezmir can deal an extra 10 (3d6) damage when she hits with a weapon attack, provided Rezmir has advantage on the attack roll.
Draconic Majesty. While wearing no armor and wearing the Black Dragon Mask, Rezmir adds her Charisma bonus to her AC (included).
Immolation. When Rezmir is reduced to 0 hit points, her body disintegrates into a pile of ash.
Legendary Resistance (1/Day). If Rezmir fails a saving throw while wearing the Black Dragon Mask, she can choose to succeed instead.
ACTIONS
Greatsword (Hazirawn). Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 13 (2d6 + 6) slashing damage plus 7 (2d6) necrotic damage. If the target is a creature, it can't regain hit points for 1 minute. The target can make a DC 15 Constitution saving throw at the end of each of its turns, ending this effect early on a success.
Caustic Bolt. Ranged Spell Attack: +8 to hit, range 90 ft., one target. Hit: 18 (4d8) acid damage.
Acid Breath (Recharge 5-6). Rezmir breathes acid in a 30-foot line that is 5 feet wide. Each creature in the line must make a DC 14 Dexterity saving throw, taking 22 (5d8) acid damage on a failed save, or half as much damage on a successful one.
LEGENDARY ACTIONS
INTRO: If she is wearing the Black Dragon Mask, Rezmir can take up to two legendary actions between each of her turns, taking the actions all at once or spreading them over the round. A legendary action can be taken only at the start or end of a turn. Rezmir has the following legendary action options, some of which expend more than one action when taken:
2 Actions. A 15-foot radius of magical darkness extends from a point Rezmir can see within 60 feet of her and spreads around corners. The darkness lasts as long as Rezmir maintains concentration, up to 1 minute. A creature with darkvision can't see through this darkness, and no natural light can illuminate it. If any of the area overlaps with an area of light created by a spell of 2nd level or lower, the spell creating the light is dispelled.
1 Action. Rezmir makes one melee attack.
1 Action. Rezmir takes the Hide action.
=== Talis the White | 94
Medium humanoid (half-elf), lawful evil
Armor Class 18 (+1 scale mail, shield)
Hit Points 58 (9d8 + 18)
Speed 30 ft.
STR 14 (+2) DEX 12 (+1) CON 14 (+2) INT 10 (+0) WIS 16 (+3) CHA 16 (+3)
Saving Throws Wis +6, Cha +6
Skills Deception +6, Insight +6, Perception +6, Persuasion +6
Senses darkvision 60 ft., passive Perception 16
Languages Common, Draconic, Elvish, Infernal
Challenge 5 (1,800 XP)
Special Equipment. Talis has +1 scale mail and a wand of winter (see appendix C).
Fey Ancestry. Talis has advantage on saving throws against being charmed, and magic can't put her to sleep.
Spellcasting. Talis is a 9th-level spellcaster that uses Wisdom as her spellcasting ability (spell save DC 14, +6 to hit with spell attacks). Talis has the following spells prepared from the cleric spell list:
Cantrips (at will): guidance, resistance, thaumaturgy
1st level (4 slots): command, cure wounds, healing word, inflict wounds
2nd level (3 slots): blindness/deafness, lesser restoration, spiritual weapon (spear)
3rd level (3 slots): dispel magic, mass healing word, sending
4th level (3 slots): death ward, freedom of movement
5th level (1 slot): insect plague
Winter Strike (3/Day). Once per turn, when Talis hits with a melee attack, she can expend a use of this trait to deal an extra 9 (2d8) cold damage.
ACTIONS
Spear. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or ranged 20 ft./60 ft., one target. Hit: 6 (1d6 + 2) piercing damage.
"""

RAW_ROT = r"""
=== Dragonclaw | 90
Medium humanoid (human), neutral evil
Armor Class 14 (leather armor)
Hit Points 16 (3d8 + 3)
Speed 30 ft.
STR 9 (-1) DEX 16 (+3) CON 13 (+1) INT 11 (+0) WIS 10 (+0) CHA 12 (+1)
Saving Throws Wis +2
Skills Deception +3, Stealth +5
Senses passive Perception 10
Languages Common, Draconic
Challenge 1 (200 XP)
Dragon Fanatic. The dragonclaw has advantage on saving throws against being charmed or frightened. While the dragonclaw can see a dragon or higher-ranking Cult of the Dragon cultist friendly to it, the dragonclaw ignores the effects of being charmed or frightened.
Fanatic Advantage. Once per turn, if the dragonclaw makes a weapon attack with advantage on the attack roll and hits, the target takes an extra 7 (2d6) damage.
Pack Tactics. The dragonclaw has advantage on an attack roll against a creature if at least one of the dragonclaw's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The dragonclaw attacks twice with its scimitar.
Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
=== Dragonfang | 90
Medium humanoid (human), neutral evil
Armor Class 15 (studded leather)
Hit Points 78 (12d8 + 24)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 14 (+2) INT 12 (+1) WIS 12 (+1) CHA 14 (+2)
Saving Throws Wis +3
Skills Deception +4, Stealth +5
Damage Resistances one of the following: acid, cold, fire, lightning, or poison
Senses passive Perception 11
Languages Common, Draconic, Infernal
Challenge 5 (1,800 XP)
Dragon Fanatic. The dragonfang has advantage on saving throws against being charmed or frightened. While the dragonfang can see a dragon or higher-ranking Cult of the Dragon cultist friendly to it, the dragonfang ignores the effects of being charmed or frightened.
Fanatic Advantage. Once per turn, if the dragonfang makes a weapon attack with advantage on the attack roll and hits, the target takes an extra 10 (3d6) damage.
Limited Flight. The dragonfang can use a bonus action to gain a flying speed of 30 feet until the end of its turn.
Pack Tactics. The dragonfang has advantage on an attack roll against a creature if at least one of the dragonfang's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The dragonfang attacks twice with its shortsword.
Shortsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 7 (2d6) damage of the type to which the dragonfang has damage resistance.
Orb of Dragon's Breath (2/Day). Ranged Spell Attack: +5 to hit, range 90 ft., one target. Hit: 22 (5d8) damage of the type to which the dragonfang has damage resistance.
=== Dragonsoul | 90
Medium humanoid (human), neutral evil
Armor Class 16 (studded leather)
Hit Points 110 (17d8 + 34)
Speed 30 ft.
STR 11 (+0) DEX 18 (+4) CON 14 (+2) INT 13 (+1) WIS 12 (+1) CHA 16 (+3)
Saving Throws Wis +4
Skills Deception +6, Stealth +7
Damage Resistances one of the following: acid, cold, fire, lightning, or poison
Senses passive Perception 11
Languages Common, Draconic, Infernal
Challenge 7 (2,900 XP)
Dragon Fanatic. The dragonsoul has advantage on saving throws against being charmed or frightened. While the dragonsoul can see a dragon or higher-ranking Cult of the Dragon cultist friendly to it, the dragonsoul ignores the effects of being charmed or frightened.
Fanatic Advantage. Once per turn, if the dragonsoul makes a weapon attack with advantage on the attack roll and hits, the target takes an extra 10 (3d6) damage.
Limited Flight. The dragonsoul can use a bonus action to gain a flying speed of 30 feet until the end of its turn.
Pack Tactics. The dragonsoul has advantage on an attack roll against a creature if at least one of the dragonsoul's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The dragonsoul attacks twice with its shortsword.
Shortsword. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 10 (3d6) damage of the type to which the dragonsoul has damage resistance.
Orb of Dragon's Breath (3/Day). Ranged Spell Attack: +7 to hit, range 90 ft., one target. Hit: 27 (6d8) damage of the type to which the dragonsoul has damage resistance.
=== Dragonwing | 91
Medium humanoid (human), neutral evil
Armor Class 14 (leather armor)
Hit Points 33 (6d8 + 6)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 13 (+1) INT 11 (+0) WIS 11 (+0) CHA 13 (+1)
Saving Throws Wis +2
Skills Deception +3, Stealth +5
Damage Resistances one of the following: acid, cold, fire, lightning, or poison
Senses passive Perception 10
Languages Common, Draconic
Challenge 2 (450 XP)
Dragon Fanatic. The dragonwing has advantage on saving throws against being charmed or frightened. While the dragonwing can see a dragon or higher-ranking Cult of the Dragon cultist friendly to it, the dragonwing ignores the effects of being charmed or frightened.
Fanatical Advantage. Once per turn, if the dragonwing makes a weapon attack with advantage on the attack roll and hits, the target takes an extra 7 (2d6) damage.
Limited Flight. The dragonwing can use a bonus action to gain a flying speed of 30 feet until the end of its turn.
Pack Tactics. The dragonwing has advantage on an attack roll against a creature if at least one of the dragonwing's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The dragonwing attacks twice with its scimitar.
Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage plus 3 (1d6) damage of the type to which the cultist has damage resistance.
=== Guard Drake | 91
Medium dragon, unaligned
Armor Class 14 (natural armor)
Hit Points 52 (7d8 + 21)
Speed 30 ft.
STR 16 (+3) DEX 11 (+0) CON 16 (+3) INT 4 (-3) WIS 10 (+0) CHA 7 (-2)
Skills Perception +2
Damage Resistances lightning
Senses darkvision 60 ft., passive Perception 12
Languages understands Draconic but can't speak it
Challenge 2 (450 XP)
ACTIONS
Multiattack. The drake makes two attacks: one with its bite and one with its tail.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
Tail. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage.
=== Ice Toad | 91
Medium monstrosity, neutral
Armor Class 12 (natural armor)
Hit Points 32 (5d8+10)
Speed 30 ft., swim 30 ft.
STR 13 (+1) DEX 10 (+0) CON 14 (+2) INT 8 (-1) WIS 10 (+0) CHA 6 (-2)
Skills Perception +2
Damage Immunities cold
Senses darkvision 60 ft., passive Perception 12
Languages Ice Toad
Challenge 1 (200 XP)
Amphibious. The toad can breathe air and water.
Cold Aura. Any creature that starts its turn within 5 feet of the toad takes 3 (1d6) cold damage.
Standing Leap. The toad's long jump is up to 20 feet and its high jump is up to 10 feet, with or without a running start.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) piercing damage plus 4 (1d8) cold damage. If the target is a Medium or smaller creature, it is grappled (escape DC 11). Until this grapple ends, the toad can't bite another target.
=== Naergoth Bladelord | 91
Medium undead, neutral evil
Armor Class 18 (plate)
Hit Points 135 (18d8 + 54)
Speed 30 ft.
STR 20 (+5) DEX 12 (+1) CON 16 (+3) INT 12 (+1) WIS 14 (+2) CHA 16 (+3)
Saving Throws Dex +5, Wis +6
Skills Perception +6, Stealth +5
Damage Resistances necrotic; bludgeoning, piercing, and slashing from nonmagical weapons that aren't silvered
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 16
Languages Common, Draconic
Challenge 11 (7,200 XP)
Sunlight Sensitivity. While in sunlight, Naergoth has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. Naergoth makes three attacks, either with his longsword or longbow. He can use Life Drain in place of one longsword attack.
Life Drain. Melee Weapon Attack: +9 to hit, reach 5 ft., one creature. Hit: 20 (5d6 + 3) necrotic damage. The target must succeed on a DC 15 Constitution saving throw or its hit point maximum is reduced by an amount equal to the damage taken. This reduction lasts until the target finishes a long rest. The target dies if this effect reduces its hit point maximum to 0. A humanoid slain by this attack rises 24 hours later as a zombie under Naergoth's control, unless the humanoid is restored to life or its body is destroyed. Naergoth can have no more than twelve zombies under his control at one time.
Longsword. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 9 (1d8 + 5) slashing damage, or 10 (1d10 + 5) slashing damage if used with two hands, plus 10 (3d6) necrotic damage.
Longbow. Ranged Weapon Attack: +5 to hit, range 150/600 ft., one target. Hit: 5 (1d8 + 1) piercing damage plus 10 (3d6) necrotic damage.
=== Neronvain | 92
Medium humanoid (elf), neutral evil
Armor Class 17
Hit Points 117 (18d8 + 36)
Speed 30 ft.
STR 8 (-1) DEX 17 (+3) CON 15 (+2) INT 16 (+3) WIS 13 (+1) CHA 18 (+4)
Saving Throws Constitution +6, Wisdom +5
Skills Arcana +7, Perception +5
Damage Immunities poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 60 ft., passive Perception 15
Languages Common, Draconic, Elvish, Infernal
Challenge 9 (5,000 XP)
Draconic Majesty. Neronvain adds his Charisma bonus to his AC (included).
Fey Ancestry. Magic can't put Neronvain to sleep.
ACTIONS
Multiattack. Neronvain makes two attacks, either with his shortsword or Eldritch Arrow.
Shortsword. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 13 (3d8) poison damage.
Eldritch Arrow. Ranged Spell Attack: +7 to hit, range 120 ft., one target. Hit: 11 (2d10) force damage plus 9 (2d8) poison damage.
Poisonous Cloud (2/Day). Poison gas fills a 20-foot-radius sphere centered on a point Neronvain can see within 50 feet of him. The gas spreads around corners and remains until the start of Neronvain's next turn. Each creature that starts its turn in the gas must succeed on a DC 16 Constitution saving throw or be poisoned for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Rath Modar | 92
Medium humanoid (human), lawful evil
Armor Class 13 (16 with mage armor)
Hit Points 71 (11d8 + 22)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 14 (+2) INT 18 (+4) WIS 14 (+2) CHA 10 (+0)
Saving Throws Int +7, Wis +5
Skills Arcana +7, Deception +3, Insight +5, Stealth +6
Senses passive Perception 12
Languages Common, Draconic, Infernal, Primordial, Thayan
Challenge 6 (2,300 XP)
Special Equipment. Rath has a staff of fire and three scrolls: dimension door, feather fall, and fireball.
Spellcasting. Rath is an 11th-level spellcaster. His spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). He has the following wizard spells prepared:
Cantrips (at will): fire bolt, minor illusion, prestidigitation, shocking grasp
1st level (4 slots): chromatic orb, color spray, mage armor, magic missile
2nd level (3 slots): detect thoughts, mirror image, phantasmal force
3rd level (3 slots): counterspell, fireball, major image
4th level (3 slots): confusion, greater invisibility
5th level (2 slots): mislead, seeming
6th level (1 slot): globe of invulnerability
ACTIONS
Quarterstaff. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage, or 4 (1d8) bludgeoning damage when used with two hands.
REACTIONS
Illusory Self (Recharges after a Short or Long Rest). When a creature Rath can see makes an attack roll against him, he can interpose an illusory duplicate between the attacker and himself. The attack automatically misses Rath, then the illusion dissipates.
=== Severin | 93
Medium humanoid (human), neutral evil
Armor Class 16
Hit Points 150 (20d8 + 60)
Speed 30 ft.
STR 10 (+0) DEX 13 (+1) CON 16 (+3) INT 17 (+3) WIS 12 (+1) CHA 20 (+5)
Saving Throws Dexterity +5, Wisdom +5
Skills Arcana +7, Religion +7
Damage Immunities* fire
Damage Resistances* acid, cold, lightning, poison; bludgeoning, piercing, and slashing damage from nonmagical weapons
Condition Immunities* charmed, frightened, poisoned
Senses darkvision 60 ft.,* passive Perception 11
Languages Common, Draconic, Infernal
Challenge 11 (7,200 XP)
NOTE: *Severin has these features while wearing the Mask of the Dragon Queen.
Special Equipment. Severin has the Mask of the Dragon Queen.
Draconic Majesty. Severin adds his Charisma bonus to his AC (included).
Ignite Enemy. If Severin deals fire damage to a creature while wearing the Mask of the Dragon Queen, the target catches fire. At the start of each of its turns, the burning target takes 5 (1d10) fire damage. A creature within reach of the fire can use an action to extinguish it.
Legendary Resistance (5/Day). While wearing the Mask of the Dragon Queen, if Severin fails a saving throw, he can choose to succeed instead.
ACTIONS
Burning Touch. Melee Spell Attack: +5 to hit, reach 5 ft., one target. Hit: 18 (4d8) fire damage.
Flaming Orb. Ranged Spell Attack: +5 to hit, range 90 ft., one target. Hit: 40 (9d8) fire damage.
Scorching Burst. Severin chooses a point he can see within 60 feet of him. Each creature within 5 feet of that point must make a DC 17 Dexterity saving throw, taking 18 (4d8) fire damage on a failed save, or half as much damage on a successful one.
LEGENDARY ACTIONS
INTRO: If Severin is wearing the Mask of the Dragon Queen, he can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Severin regains spent legendary actions at the start of his turn.
Attack. Severin makes one attack.
Fiery Teleport (Costs 2 Actions). Severin, along with any objects he is wearing or carrying, teleports up to 60 feet to an unoccupied space he can see. Each creature within 5 feet of Severin before he teleports takes 5 (1d10) fire damage.
Hellish Chains (Costs 3 Actions). Severin targets one creature he can see within 30 feet of him. The target is wrapped in magical chains of fire and restrained. The restrained target takes 21 (6d6) fire damage at the start of each of its turns. At the end of its turns, the target can make a DC 17 Strength saving throw, ending the effect on itself on a success.
=== Tiamat | 93
Gargantuan fiend, chaotic evil
Armor Class 25 (natural armor)
Hit Points 615 (30d20 + 300)
Speed 60 ft., fly 120 ft.
STR 30 (+10) DEX 10 (+0) CON 30 (+10) INT 26 (+8) WIS 26 (+8) CHA 28 (+9)
Saving Throws Strength +19, Dexterity +9, Wisdom +17
Skills Arcana +17, Perception +26, Religion +17
Damage Immunities acid, cold, fire, lightning, poison; bludgeoning, piercing, and slashing from nonmagical weapons
Condition Immunities blinded, charmed, deafened, frightened, poisoned, stunned
Senses darkvision 240 ft., truesight 120 ft., passive Perception 36
Languages Common, Draconic, Infernal
Challenge 30 (155,000 XP)
Discorporation. When Tiamat drops to 0 hit points or dies, her body is destroyed but her essence travels back to her domain in the Nine Hells, and she is unable to take physical form for a time.
Innate Spellcasting (3/Day). Tiamat can innately cast divine word (spell save DC 26). Her spellcasting ability is Charisma.
Legendary Resistance (5/Day). If Tiamat fails a saving throw, she can choose to succeed instead.
Limited Magic Immunity. Unless she wishes to be affected, Tiamat is immune to spells of 6th level or lower. She has advantage on saving throws against all other spells and magical effects.
Magic Weapons. Tiamat's weapon attacks are magical.
Multiple Heads. Tiamat can take one reaction per turn, rather than only one per round. She also has advantage on saving throws against being knocked unconscious. If she fails a saving throw against an effect that would stun a creature, one of her unspent legendary actions is spent.
Regeneration. Tiamat regains 30 hit points at the start of her turn.
ACTIONS
Multiattack. Tiamat can use her Frightful Presence. She then makes three attacks: two with her claws and one with her tail.
Claw. Melee Weapon Attack: +19 to hit, reach 15 ft., one target. Hit: 24 (4d6 + 10) slashing damage.
Tail. Melee Weapon Attack: +19 to hit, reach 25 ft., one target. Hit: 28 (4d8 + 10) piercing damage.
Frightful Presence. Each creature of Tiamat's choice that is within 240 feet of Tiamat and aware of her must succeed on a DC 26 Wisdom saving throw or become frightened for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to Tiamat's Frightful Presence for the next 24 hours.
LEGENDARY ACTIONS
INTRO: Tiamat can take 5 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. Tiamat regains spent legendary actions at the start of her turn. Tiamat's legendary action options are associated with her five dragon heads (a bite and a breath weapon for each). Once Tiamat chooses a legendary action option for one of her heads, she can't choose another one associated with that head until the start of her next turn.
Bite. Melee Weapon Attack: +19 to hit, reach 20 ft., one target. Hit: 32 (4d10 + 10) slashing damage plus 14 (4d6) acid damage (black dragon head), lightning damage (blue dragon head), poison damage (green dragon head), fire damage (red dragon head), or cold damage (white dragon head).
Black Dragon Head: Acid Breath (Costs 2 Actions). Tiamat breathes acid in a 120-foot line that is 10 feet wide. Each creature in that line must make a DC 27 Dexterity saving throw, taking 67 (15d8) acid damage on a failed save, or half as much damage on a successful one.
Blue Dragon Head: Lightning Breath (Costs 2 Actions). Tiamat breathes lightning in a 120-foot line that is 10 feet wide. Each creature in that line must make a DC 27 Dexterity saving throw, taking 88 (16d10) lightning damage on a failed save, or half as much damage on a successful one.
Green Dragon Head: Poison Breath (Costs 2 Actions). Tiamat breathes poisonous gas in a 90-foot cone. Each creature in that area must make a DC 27 Constitution saving throw, taking 77 (22d6) poison damage on a failed save, or half as much damage on a successful one.
Red Dragon Head: Fire Breath (Costs 2 Actions). Tiamat breathes fire in a 90-foot cone. Each creature in that area must make a DC 27 Dexterity saving throw, taking 91 (26d6) fire damage on a failed save, or half as much damage on a successful one.
White Dragon Head: Cold Breath (Costs 2 Actions). Tiamat breathes an icy blast in a 90-foot cone. Each creature in that area must make a DC 27 Dexterity saving throw, taking 72 (16d8) cold damage on a failed save, or half as much damage on a successful one.
"""


# ---------------------------------------------------------------- configuration
ABBR = {"Strength": "str", "Dexterity": "dex", "Constitution": "con",
        "Intelligence": "int", "Wisdom": "wis", "Charisma": "cha"}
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
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills",
             "Damage Vulnerabilities", "Damage Resistances", "Damage Immunities",
             "Condition Immunities", "Senses", "Languages", "Challenge")
SECTIONS = {"ACTIONS": "actions", "REACTIONS": "reactions", "LEGENDARY ACTIONS": "legendary"}
KIND_RE = re.compile(r"(Tiny|Small|Medium|Large|Huge|Gargantuan) (\w+)(?: \(([^)]+)\))?")
ITEM_RE = re.compile(r"^([A-Z0-9][^.()]*(?: \([^)]*\))?)\. (.*)$")
SPELL_LINE_RE = re.compile(r"^(Cantrips? \(at will\)|\d(?:st|nd|rd|th)(?:-\d(?:st|nd|rd|th))? level \([^)]*\)"
                           r"|At will|\d/day(?: each)?): (.*)$")
AVG_RE = re.compile(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\)")
SAVE_RE = re.compile(r"DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw")
ATTACK_RE = re.compile(r"(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack: ([+-]\d+) to hit, ")
# Damage whose type the creature chooses (Dragonfang / Dragonsoul / Neronvain riders): stored under this type.
VARIES = "varies (the creature's chosen resistance type)"

# Same-book name clashes: the RoT Rath Modar block differs from the HotDQ one (quarterstaff damage), so it is
# kept under its own name. Dragonclaw and Guard Drake are printed in both books with identical numbers and
# become one entry (HotDQ source, RoT in `also`); main() verifies the numbers really are identical.
RENAME = {(ROT, "Rath Modar"): "Rath Modar (Rise of Tiamat)"}
MERGE = {(ROT, "Dragonclaw"), (ROT, "Guard Drake")}

# Catalog collisions (2026-12-06). src/engine/data.ts indexes every monster file by normalized name (+ aliases) and
# the first file in sorted order wins; this file sorts before monsters-volo and monsters-wdh-wsc, after monsters-mm-*.
# - SAME_AS_VOLO: printed with the same statistics in Volo's Guide to Monsters (structured fields compared with the
#   monsters-volo entries; Quetzalcoatlus checked on ToA p231 and Volo p141 images). Not stored here: the Volo entry
#   (the bestiary) serves the name. Their names leave `expected`.
# - COLLISION_RENAME: different statistics from a same-named block in another unit; stored under a distinct
#   primary name (used in `expected` in place of the printed title). The books name no individual for these, so
#   the printed title is qualified with the book:
#   Acererak: ToA p210 archlich block (CR 23) vs the Monster Manual demilich variant "Acererak" (p50, monsters-mm-1);
#   Champion: ToA p217 has a shortbow (1d6 + 2) where Volo p213 has a light crossbow (1d8 + 2);
#   Guard Drake: HotDQ p92 (= RoT) has lightning resistance, Volo p159 has none.
# - COLLISION_ALIASES: aliases another unit used to carry for a block stored only here (Volo in monsters-wdh-wsc,
#   the same statistics as WDH p219; that copy is no longer stored).
SAME_AS_VOLO = {"Bodak", "Brontosaurus", "Deinonychus", "Dimetrodon", "Firenewt Warlock of Imix", "Firenewt Warrior",
                "Flail Snail", "Froghemoth", "Giant Strider", "Girallon", "Grung", "Grung Elite Warrior",
                "Grung Wildling", "Hadrosaurus", "Kobold Inventor", "Kobold Scale Sorcerer", "Quetzalcoatlus",
                "Stegosaurus", "Thorny", "Vegepygmy", "Vegepygmy Chief", "Velociraptor", "Yuan-ti Broodguard",
                "Yuan-ti Nightmare Speaker"}
COLLISION_RENAME = {"Acererak": "Acererak (Tomb of Annihilation)", "Champion": "Champion (Tomb of Annihilation)",
                    "Guard Drake": "Guard Drake (Tyranny of Dragons)"}
COLLISION_ALIASES = {'Volothamp "Volo" Geddarm': ["Volothamp Geddarm", "Volo"]}

# Per-item parsing overrides: (monster, item) -> options.
#   noAttack / noSave: the item text holds several alternative attacks or saves (option lists).
OVERRIDES = {
    ("Kobold Inventor", "Weapon Invention"): {"noAttack": True, "noSave": True},
    ("Zindar", "Breath Weapon"): {"noSave": True},
    # The bite's DC 20 Constitution save is the froghemoth's own save to keep swallowed creatures down.
    ("Froghemoth", "Bite"): {"noSave": True},
    # extra: rider text stored on the parsed attack.
    ("Champion", "Greatsword"): {"extra": "plus 2d6 slashing damage while the champion has more than half its hit points"},
    ("Champion", "Shortbow"): {"extra": "plus 2d6 piercing damage while the champion has more than half its hit points"},
    ("Tiamat", "Bite"): {"extra": "the 4d6 rider is acid (black head), lightning (blue), poison (green), fire (red) "
                                  "or cold (white); the first printed type is stored"},
}

# Printed values that break a stat-block formula, each re-checked against the page image (book anomalies,
# not transcription errors). Key = monster name, value = {problem string: reason}.
MAGIC3 = "printed bonus includes the weapon's +3 enchantment"
PB3 = "book uses proficiency +3 here although CR 2-3 gives +2 (printed value re-read from the page image)"
ACCEPT = {
    "Acererak": {"Staff (+3 Quarterstaff): to-hit +11": MAGIC3},
    "Artus Cimber": {"Bookmark (+3 Dagger): to-hit +8": MAGIC3},
    "Dragonbait": {"Holy Avenger (+3 Longsword): to-hit +8": MAGIC3},
    "Ambush Drake": {"hit die d6 vs size medium": "printed 4d6 + 8 for a Medium dragon"},
    "Captain Othelstan": {"hit die d10 vs size medium": "printed 11d10 + 33 for a Medium humanoid"},
    "Dralmorrer Borngray": {"hit die d10 vs size medium": "printed 7d10 + 14 for a Medium humanoid"},
    "Langdedrosa Cyanwrath": {"hit die d12 vs size medium": "printed 6d12 + 12 for a Medium humanoid"},
    "Blagothkus": {"Morningstar: to-hit +10": "printed +10; PB 4 + STR 8 would be +12"},
    "Frulam Mondath": {"Halberd: to-hit +5": PB3},
    "Pharblex Spattergoo": {"Bite: to-hit +5": PB3, "Spear: to-hit +5": PB3},
    "Rath Modar": {"Quarterstaff: to-hit +4": "printed +4; PB 3 + STR 0 would be +3"},
    "Rath Modar (Rise of Tiamat)": {"Quarterstaff: to-hit +4": "printed +4; PB 3 + STR 0 would be +3"},
    "Rezmir": {"Greatsword (Hazirawn): to-hit +9": "printed +9 (Hazirawn is magical); PB 3 + STR 4 = +7",
               "Caustic Bolt: to-hit +8": "printed +8; no PB 3 + ability combination gives it"},
    "Talis the White": {"actions Spear: average 6 vs 1d6+2": "printed '6 (1d6 + 2)'; the dice are kept as printed"},
    "Dragonfang": {"save wis +3": "CR 5 block printed with proficiency +2 values",
                   "skill Deception +4": "CR 5 block printed with proficiency +2 values",
                   "skill Stealth +5": "CR 5 block printed with proficiency +2 values",
                   "Shortsword: to-hit +5": "CR 5 block printed with proficiency +2 values"},
}

# ToA contents-page OCR repairs (PDF p4 'Stat Blocks' list).
TOA_CONTENTS_FIX = {"Firenewt Warlock of !mix": "Firenewt Warlock of Imix", "Tri·flower Frond": "Tri-flower Frond",
                    "Veloclraptor": "Velociraptor",
                    # the text layer drops the accent; the contents page image (PDF p4) prints "Mwaxanaré"
                    "Mwaxanare": "Mwaxanaré"}
# HotDQ / RoT heading repairs after de-spacing ('T a l is t h e W h it e', 'D r a g On w in g').
HEADING_FIX = {"Talisthe White": "Talis the White", "Drag Onwing": "Dragonwing"}


# ---------------------------------------------------------------- small helpers
def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def num_tokens(s):
    return set(re.findall(r"\d+", s))


SMALL_WORDS = {"of", "the", "and", "from", "to", "with", "a"}


def spell_name(s):
    """Spell name as printed (lower case, proper names kept: 'arms of Hadar'), the convention of the other monster
    units; qualifiers in parentheses ('(snakes only)', '(self only)') are dropped and kept in the trait text."""
    s = re.sub(r"\s*\([^)]*\)", "", s).strip()
    return s[:1].lower() + s[1:] if not re.match(r"[A-Z][a-z]+'s ", s) else s


def split_spells(s):
    """Comma list that ignores commas inside parentheses."""
    out, depth, cur = [], 0, ""
    for ch in s:
        depth += ch == "("
        depth -= ch == ")"
        if ch == "," and depth == 0:
            out.append(cur.strip())
            cur = ""
        else:
            cur += ch
    if cur.strip():
        out.append(cur.strip())
    return out


# ---------------------------------------------------------------- block parsing
def split_blocks(raw, book):
    out = []
    for raw_line in raw.splitlines():
        line = raw_line.rstrip()
        if not line:
            continue
        if line.startswith("=== "):
            name, page = line[4:].rsplit(" | ", 1)
            out.append({"name": name.strip(), "page": int(page), "book": book, "lines": []})
        else:
            if not out:
                raise ValueError(f"text before first block header: {line!r}")
            out[-1]["lines"].append(line)
    return out


def parse_kind(line, name):
    kind_part, align = line.rsplit(", ", 1)
    m = KIND_RE.fullmatch(kind_part)
    if not m:
        raise ValueError(f"{name}: unparsed size/type line {line!r}")
    tags = [t.strip() for t in m.group(3).split(",")] if m.group(3) else []
    return m.group(1).lower(), m.group(2).lower(), tags, align


def parse_ac(s, name):
    m = re.fullmatch(r"(\d+)(?: (.+))?", s)
    if not m:
        raise ValueError(f"{name}: unparsed Armor Class {s!r}")
    ac = {"value": int(m.group(1))}
    if m.group(2):
        note = m.group(2)
        inner = re.fullmatch(r"\(([^()]*)\)", note)
        ac["note"] = inner.group(1) if inner else note.replace("(", "").replace(")", "")
    return ac


def parse_hp(s, name):
    m = re.fullmatch(r"(\d+) \(([^)]+)\)(.*)", s)
    if not m:
        raise ValueError(f"{name}: unparsed Hit Points {s!r}")
    return {"average": int(m.group(1)), "dice": m.group(2).replace(" ", "")}, m.group(3).strip()


def parse_speed(s, name):
    out, note = {}, ""
    pm = re.search(r" \((in [^)]*)\)$", s)
    if pm:
        note, s = pm.group(1), s[: pm.start()]
    for i, part in enumerate(s.split(", ")):
        m = re.fullmatch(r"(?:(fly|swim|climb|burrow) )?(\d+) ft\.( \(hover\))?", part)
        if not m:
            raise ValueError(f"{name}: unparsed speed part {part!r}")
        kind = m.group(1) or ("walk" if i == 0 else None)
        if kind is None:
            raise ValueError(f"{name}: speed part without a kind {part!r}")
        out[kind] = int(m.group(2))
        if m.group(3):
            out["hover"] = 1
    return out, note


def parse_abilities(s, name):
    found = re.findall(r"(STR|DEX|CON|INT|WIS|CHA) (\d+) \(([+-]\d+)\)", s)
    if [f[0] for f in found] != ["STR", "DEX", "CON", "INT", "WIS", "CHA"]:
        raise ValueError(f"{name}: ability line incomplete: {s!r}")
    out = {}
    for ab, score, md in found:
        if mod(int(score)) != int(md):
            raise ValueError(f"{name}: {ab} {score} does not match modifier {md}")
        out[ab.lower()] = int(score)
    return out


def parse_mod_list(s, name):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z]+) ([+-]\d+)", part)
        if not m:
            raise ValueError(f"{name}: unparsed saving throw {part!r}")
        out[m.group(1)[:3].lower()] = int(m.group(2))
    return out


def parse_skills(s, name):
    out = {}
    for part in s.split(", "):
        m = re.fullmatch(r"([A-Za-z ]+) ([+-]\d+)", part)
        if not m or m.group(1) not in SKILL_ABIL:
            raise ValueError(f"{name}: unparsed skill {part!r}")
        out[m.group(1)] = int(m.group(2))
    return out


def split_items(s):
    if s.startswith("one of the following:"):  # chosen resistance (Dragonfang / Dragonsoul): keep whole
        return [s]
    out = []
    for part in s.split(";"):  # 'acid, cold; bludgeoning, piercing, and slashing from nonmagical attacks'
        part = part.strip()
        if re.search(r"\b(from|magical|weapons|attacks)\b", part):
            out.append(part)  # qualified physical-damage clause stays one item
        else:
            out.extend(p.strip() for p in part.split(", ") if p.strip())
    return out


def parse_senses(s, name):
    s = s.replace("*", "")
    m = re.search(r"(?:^|, ?)passive Perception (\d+)$", s)
    if not m:
        raise ValueError(f"{name}: no passive Perception in {s!r}")
    rest = s[: m.start()].strip().rstrip(",")
    return ([p.strip() for p in rest.split(", ")] if rest else []), int(m.group(1))


def parse_languages(s):
    return [] if s == "—" else [p.strip() for p in s.split(", ")]


def parse_challenge(s, name):
    m = re.fullmatch(r"(\d+|\d+/\d+) \(([\d,]+)( XP)?\)", s)
    if not m:
        raise ValueError(f"{name}: unparsed Challenge {s!r}")
    return m.group(1), int(m.group(2).replace(",", "")), not m.group(3)


def split_paren(raw_name):
    """'Acid Breath (Recharge 5-6)' -> ('Acid Breath', '5-6', None); '(Costs 2 Actions)' -> cost 2;
    other parentheses ('(Snake Form Only)', '(Hazirawn)') stay in the name."""
    m = re.fullmatch(r"(.*?) \(([^)]*)\)", raw_name)
    if not m:
        return raw_name, None, None
    base, paren = m.groups()
    rm = re.fullmatch(r"Recharge (\d-\d|\d)", paren)
    if rm:
        return base, rm.group(1), None
    if paren.startswith("Recharges") or re.fullmatch(r"\d/Day", paren):
        return base, paren, None
    cm = re.fullmatch(r"Costs (\d) Actions", paren)
    if cm:
        return base, None, int(cm.group(1))
    return raw_name, None, None


def parse_damage(seg):
    """[(avg, dice, type)] for 'N (dice) type damage' and 'N (dice) damage of the type ...' in seg."""
    out = []
    for avg, dice, typ in re.findall(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\) (?:(\w+) damage|damage of the type)", seg):
        out.append((int(avg), dice.replace(" ", ""), typ.lower() if typ else VARIES))
    return out


def parse_attack(text):
    """Attack roll with damage from the first 'Hit:' clause only (up to ' or ', ', and ', ', or a sentence end)."""
    m = ATTACK_RE.search(text)
    if not m:
        return None, False
    head, _, hit = text[m.start():].partition("Hit: ")
    seg = re.split(r" or |, and |\. ", hit)[0] if hit else ""
    # a conditional rider (', plus 7 (2d6) slashing damage if the champion has more than half ...') stays in the
    # text only, like the other conditional riders
    seg = re.split(r",? plus (?=\d+ \([^)]*\) \w+ damage (?:if|when|while|against) )", seg)[0]
    dmg = parse_damage(seg)
    # 'X slashing, or Y slashing [when|if] used with two hands, plus Z fire damage': the rider applies to both grips
    rider = re.search(r"with two hands, plus (\d+ \([^)]*\) \w+ damage)", hit.split(". ")[0]) if hit else None
    if dmg and rider:
        dmg += parse_damage(rider.group(1))
    if not dmg:
        return None, False
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    atk = {"kind": kind, "toHit": int(m.group(3))}
    mr = re.search(r"reach (\d+) ft\.", head)
    if mr:
        atk["reach"] = f"{mr.group(1)} ft."
    mg = re.search(r"ranged? (\d+)(?: ft\.)?(?:/(\d+))? ft\.", head)
    if mg:
        atk["range"] = f"{mg.group(1)}/{mg.group(2)} ft." if mg.group(2) else f"{mg.group(1)} ft."
    atk["damage"] = [{"dice": d, "type": t} for _, d, t in dmg]
    return atk, m.group(2) == "Spell"


def parse_save(text):
    found = set(SAVE_RE.findall(text))
    if len(found) != 1:
        return None
    dc, ability = found.pop()
    return {"ability": ABBR[ability], "dc": int(dc)}


def parse_spellcasting(item, text, lines, name):
    """One Spellcasting or Innate Spellcasting trait -> partial spellcasting dict."""
    sc = {"atWill": [], "perDay": {}, "bySlotLevel": {}}
    am = (re.search(r"spellcasting ability is (\w+)", text) or re.search(r"uses (\w+) as (?:its|his|her) spellcasting", text))
    if am:
        sc["ability"] = ABBR[am.group(1)]
    dm = re.search(r"spell save DC (\d+)", text)
    if dm:
        sc["dc"] = int(dm.group(1))
    bm = re.search(r"([+-]\d+) to hit with spell attacks", text)
    if bm:
        sc["attackBonus"] = int(bm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", text)
    if lm:
        sc["casterLevel"] = int(lm.group(1))
    for label, spells in lines:
        names = [spell_name(s) for s in split_spells(spells)]
        if label.startswith("Cantrip") or label == "At will" or label.endswith("(at will)"):
            sc["atWill"] += names
        elif re.fullmatch(r"\d/day(?: each)?", label):
            sc["perDay"][label.split()[0]] = names
        else:
            m1 = re.fullmatch(r"(\d)(?:st|nd|rd|th) level \((\d+) slots?\)", label)
            m2 = re.fullmatch(r"1st-(\d)(?:st|nd|rd|th) level \((\d+) \d(?:st|nd|rd|th)-level slots\)", label)
            m = m1 or m2
            if not m:
                raise ValueError(f"{name}: unparsed spell line label {label!r}")
            sc["bySlotLevel"][m.group(1)] = {"slots": int(m.group(2)), "spells": names}
    if not lines:  # single-spell innate traits written inline
        im = re.search(r"can innately cast (.+?) \((?:spell save|self only)", text)
        if not im:
            raise ValueError(f"{name}: {item} has no spell list")
        spell = spell_name(im.group(1))
        if "at will" in text:
            sc["atWill"].append(spell)
        else:
            pm = re.search(r"\((\d)/Day\)", item)
            sc["perDay"][f"{pm.group(1)}/day"] = [spell]
    return sc


def merge_spellcasting(parts, name):
    """Regular Spellcasting supplies ability / DC / bonus / level; innate lists are added to the same object."""
    regular = [p for kind, p in parts if kind == "regular"]
    innate = [p for kind, p in parts if kind == "innate"]
    base = regular[0] if regular else innate[0]
    out = {k: base[k] for k in ("ability", "dc", "attackBonus", "casterLevel") if k in base}
    if "ability" not in out:
        other = innate[0] if regular else None
        if other and "ability" in other:
            out["ability"] = other["ability"]
        else:
            raise ValueError(f"{name}: spellcasting ability not printed")
    out.update({"atWill": [], "perDay": {}, "bySlotLevel": {}})
    for _, p in parts:
        out["atWill"] += [s for s in p["atWill"] if s not in out["atWill"]]
        for k, v in p["perDay"].items():
            out["perDay"].setdefault(k, []).extend(v)
        out["bySlotLevel"].update(p["bySlotLevel"])
    return out


def parse_block(block):
    """RAW block -> (entry without prose, item records, problems). Item records keep raw text for checks."""
    name, lines = block["name"], block["lines"]
    size, typ, tags, align = parse_kind(lines[0], name)
    stat, starred, items, notes, intro = {}, [], [], [], None
    section = "traits"
    for line in lines[1:]:
        if line in SECTIONS:
            section = SECTIONS[line]
            continue
        if line.startswith("INTRO: "):
            intro = line[7:]
            continue
        if line.startswith("NOTE: "):
            notes.append(line[6:])
            continue
        km = re.match(r"^(" + "|".join(map(re.escape, STAT_KEYS)) + r")(\*)? (.*)$", line)
        if km and not items:
            if km.group(1) in stat:
                raise ValueError(f"{name}: duplicate stat line {km.group(1)}")
            stat[km.group(1)] = (km.group(1) + " " + km.group(3)) if km.group(1) == "STR" else km.group(3)
            if km.group(2):
                starred.append(km.group(1))
            continue
        sm = SPELL_LINE_RE.match(line)
        if sm:
            if not items or "Spellcasting" not in items[-1]["raw_name"]:
                raise ValueError(f"{name}: spell line outside a spellcasting item: {line!r}")
            items[-1]["spell_lines"].append((sm.group(1), sm.group(2)))
            items[-1]["text"] += " " + line
            continue
        m = ITEM_RE.match(line)
        if not m:
            raise ValueError(f"{name}: unparsed line {line!r}")
        items.append({"section": section, "raw_name": m.group(1), "text": m.group(2), "spell_lines": []})
    for required in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages", "Challenge"):
        if required not in stat:
            raise ValueError(f"{name}: missing stat line {required}")
    cr, xp, no_xp_word = parse_challenge(stat["Challenge"], name)
    senses, pp = parse_senses(stat["Senses"], name)
    hp, hp_rest = parse_hp(stat["Hit Points"], name)
    speed, speed_note = parse_speed(stat["Speed"], name)
    e = {
        "name": name, "aliases": [], "size": size, "type": typ, "tags": tags, "alignment": align,
        "ac": parse_ac(stat["Armor Class"], name), "hp": hp, "speed": speed,
        "abilities": parse_abilities(stat["STR"], name),
        "saves": parse_mod_list(stat["Saving Throws"], name) if "Saving Throws" in stat else {},
        "skills": parse_skills(stat["Skills"], name) if "Skills" in stat else {},
        "vulnerabilities": split_items(stat.get("Damage Vulnerabilities", "")),
        "resistances": split_items(stat.get("Damage Resistances", "")),
        "immunities": split_items(stat.get("Damage Immunities", "")),
        "conditionImmunities": split_items(stat.get("Condition Immunities", "")),
        "senses": senses, "passivePerception": pp, "languages": parse_languages(stat["Languages"]),
        "cr": cr, "xp": xp, "source": {"book": block["book"], "page": block["page"]}, "also": [],
    }
    extra = {"hp_rest": hp_rest, "speed_note": speed_note, "starred": starred, "notes": notes,
             "intro": intro, "no_xp_word": no_xp_word, "stat_raw": " ".join(stat.values())}
    return e, items, extra


# ---------------------------------------------------------------- formula checks
def check_header(e):
    errs = []
    if CR_XP.get(e["cr"]) != e["xp"] and not (e["cr"] == "0" and e["xp"] == 0):
        errs.append(f"CR {e['cr']} vs XP {e['xp']}")
    hm = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", e["hp"]["dice"])
    if not hm:
        errs.append(f"bad hp dice {e['hp']['dice']!r}")
    else:
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if dice_avg(e["hp"]["dice"]) != e["hp"]["average"]:
            errs.append(f"hp avg {e['hp']['average']} vs {e['hp']['dice']}")
        if bonus != n * mod(e["abilities"]["con"]):
            errs.append(f"hp bonus {bonus} vs {n} x con mod {mod(e['abilities']['con'])}")
        if d != HIT_DIE[e["size"]]:
            errs.append(f"hit die d{d} vs size {e['size']}")
    pb = prof_for_cr(e["cr"])
    for a, val in e["saves"].items():
        if val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append(f"save {a} {val:+d}")
    for s, val in e["skills"].items():
        a = SKILL_ABIL[s]
        if val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append(f"skill {s} {val:+d}")
    want_pp = 10 + e["skills"].get("Perception", mod(e["abilities"]["wis"]))
    if want_pp != e["passivePerception"]:
        errs.append(f"passive Perception {e['passivePerception']} vs {want_pp}")
    return errs


def check_averages(label, text):
    errs = []
    for avg, dice in AVG_RE.findall(text):
        d = dice.replace(" ", "")
        if dice_avg(d) != int(avg):
            errs.append(f"{label}: average {avg} vs {d}")
    return errs


# ---------------------------------------------------------------- entry assembly
PLAIN_ATTACK_RE = re.compile(r"(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack: [+-]\d+ to hit, [^:]*?"
                             r"(one|two) (target|creature)s?\. Hit: \d+ \([^)]*\) \w+ damage(?: plus \d+ \([^)]*\) \w+ damage)?\.")


def attack_text(atk, spell):
    """Generated own-words line for a plain attack (no rider), built only from parsed numbers."""
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [w for w in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if w]
    dmg = " plus ".join(f"{d['dice']} {d['type']}" for d in atk["damage"])
    return f"{kind} {'spell' if spell else 'weapon'} attack, {atk['toHit']:+d} to hit, {' or '.join(where).rstrip('.')}. Hit: {dmg} damage."


def prose(summ, group, key, name, shared=None):
    """Own-words text from the summaries file. A trait missing from the monster's own entry may come from the
    '_shared' boilerplate map (Pack Tactics, Keen Smell, ...); its numbers are still checked against the raw text."""
    try:
        return summ[group][key]
    except KeyError:
        if shared and key in shared:
            return shared[key]
        raise KeyError(f"summaries/{UNIT}.json: missing {group} text for {name} / {key}")


def build_entry(block, summaries):
    e, items, extra = parse_block(block)
    name = e["name"]
    problems = check_header(e)
    problems += check_averages("stat lines", extra["stat_raw"])
    summ = summaries.get(name)
    if summ is None:
        raise KeyError(f"summaries/{UNIT}.json: no entry for {name}")
    display = summ.get("display", {})
    pb = prof_for_cr(e["cr"])
    any_mod = {mod(v) for v in e["abilities"].values()}
    groups = {"traits": [], "actions": [], "reactions": [], "legendary": []}
    sc_parts, seen = [], {}
    for it in items:
        sec, raw_name, text = it["section"], it["raw_name"], it["text"]
        key = raw_name
        seen[(sec, raw_name)] = seen.get((sec, raw_name), 0) + 1
        if seen[(sec, raw_name)] > 1:
            key = f"{raw_name} #{seen[(sec, raw_name)]}"
        if sec != "traits" and key not in summ.get(sec, {}):  # actions may be keyed without '(Recharge ...)'
            base0 = split_paren(raw_name)[0]
            if base0 in summ.get(sec, {}) and base0 != raw_name:
                key = base0 + key[len(raw_name):]
        own = prose(summ, sec, key, name, summaries.get("_shared") if sec == "traits" else None)
        if own is None:  # null in the summaries file: generated from the parsed numbers of a plain attack
            atk0, spell0 = parse_attack(text)
            if not atk0 or not PLAIN_ATTACK_RE.fullmatch(text):
                raise ValueError(f"{name} / {key}: null text is only allowed for a plain attack")
            own = attack_text(atk0, spell0)
        problems += check_averages(f"{sec} {key}", text)
        bad = sorted(num_tokens(own) - num_tokens(text) - num_tokens(raw_name) - {"1"})
        if bad:
            problems.append(f"{sec} {key}: own-words numbers {bad} not in raw text")
        if sec == "traits":
            groups["traits"].append({"name": display.get(key, raw_name), "text": own})
            if "Spellcasting" in raw_name:
                kind = "innate" if raw_name.startswith("Innate") else "regular"
                sc_parts.append((kind, parse_spellcasting(raw_name, text, it["spell_lines"], name)))
            continue
        base, rech, cost = split_paren(raw_name)
        lm = re.fullmatch(r"(\d) Actions?", base)
        if sec == "legendary" and lm:  # Rezmir's options are titled only by their cost
            cost, base = int(lm.group(1)), None
        a = {"name": display.get(key, base)}
        if a["name"] is None:
            raise KeyError(f"summaries/{UNIT}.json: {name} / {key} needs a display name")
        a["text"] = own
        opts = OVERRIDES.get((name, base or key), {})
        atk, spell_atk = (None, False) if opts.get("noAttack") else parse_attack(text)
        if atk:
            ok_hit = {pb + mod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
            if atk["toHit"] not in ok_hit:
                problems.append(f"{key}: to-hit {atk['toHit']:+d}")
            if opts.get("extra"):
                atk["extra"] = opts["extra"]
            a["attack"] = atk
        sv = None if opts.get("noSave") else parse_save(text)
        if sv:
            if sv["dc"] - 8 - pb not in any_mod:
                problems.append(f"{key}: DC {sv['dc']}")
            if str(sv["dc"]) not in num_tokens(own):
                problems.append(f"{key}: DC {sv['dc']} missing from own-words text")
            a["save"] = sv
        if rech:
            a["recharge"] = rech
        if cost:
            a["cost"] = cost
        groups[sec].append(a)
    e["traits"] = groups["traits"]
    e["actions"] = groups["actions"]
    e["bonusActions"] = []
    e["reactions"] = groups["reactions"]
    if groups["legendary"]:
        intro = extra["intro"]
        lm = re.search(r"can take (\d|up to two) legendary actions", intro or "")
        if not lm:
            raise ValueError(f"{name}: legendary actions without a per-round count")
        e["legendary"] = {"perRound": 2 if lm.group(1) == "up to two" else int(lm.group(1)),
                          "intro": prose({"x": summ}, "x", "legendary_intro", name),
                          "actions": groups["legendary"]}
    elif extra["intro"]:
        raise ValueError(f"{name}: INTRO without legendary actions")
    if sc_parts:
        e["spellcasting"] = merge_spellcasting(sc_parts, name)
    e["summary"] = prose({"x": summ}, "x", "summary", name)
    for k in ("speed_note", "hp_rest"):  # printed riders with no schema field must be in the summary
        if extra[k] and not num_tokens(extra[k]) <= num_tokens(e["summary"]) | {"1"}:
            problems.append(f"{k} {extra[k]!r} not reflected in summary")
    accepted = ACCEPT.get(name, {})
    unaccepted = [p for p in problems if p not in accepted]
    unused = [p for p in accepted if p not in problems]
    return e, unaccepted, unused, extra


def same_numbers(a, b):
    keys = ("size", "type", "alignment", "ac", "hp", "speed", "abilities", "saves", "skills", "immunities",
            "resistances", "conditionImmunities", "senses", "passivePerception", "languages", "cr", "xp")
    diff = [k for k in keys if a[k] != b[k]]
    for ga, gb in ((a["actions"], b["actions"]), (a["reactions"], b["reactions"])):
        if [(x["name"], x.get("attack"), x.get("save")) for x in ga] != [(x["name"], x.get("attack"), x.get("save")) for x in gb]:
            diff.append("actions")
    return diff


# ---------------------------------------------------------------- independent lists
def toa_contents_names():
    """'Stat Blocks' names on the ToA contents page (PDF p4): dot-leader lines pointing at pp 209-241."""
    out = []
    for line in common.text(TOA, 4, 4).splitlines():
        for nm, pg in re.findall(r"([A-Z][^.]*?)\s*(?:\.\s*){3,}\s*(\d+)", line):
            nm = nm.strip()
            if 209 <= int(pg) <= 241 and ":" not in nm:  # skips the 'App. D: Monsters and NPCs' heading
                out.append(TOA_CONTENTS_FIX.get(nm, nm))
    return out


def heading_names(book, first, last, size_range):
    """Stat-block heading blocks (bold, ~11 pt) of an appendix, with the letter spacing removed."""
    out = []
    for p in common.pages(book):
        if first <= p["page"] <= last:
            for b in p["blocks"]:
                if b["bold"] and size_range[0] <= b["size"] < size_range[1]:
                    squeezed = b["text"].split("\n")[0].replace(" ", "")
                    nm = re.sub(r"(?<=[a-z])(?=[A-Z])", " ", squeezed)
                    out.append(HEADING_FIX.get(nm, nm))
    return out


def census(book):
    """'Challenge N (' lines anywhere in the book's text layer, OCR-tolerant ('Challenie 0 (0 XP)', 'Chall@nge 4',
    'Challenge l3', 'Challenge S'); prose such as 'Treasure Hoard: Challenge 0- 4 table' doesn't match."""
    n, pages_hit = 0, set()
    for p in common.pages(book):
        t = "\n".join(b["text"] for b in p["blocks"])
        k = len(re.findall(r"\bChal\s*l\S{4}\s+[\dOlIS][\dOlIS/ ]*[({]", t))
        if k:
            n += k
            pages_hit.add(p["page"])
    return n, sorted(pages_hit)


# ---------------------------------------------------------------- main
def main():
    summaries = common.load_summaries(UNIT)
    raw_by_book = {TOA: RAW_TOA, HOTDQ: RAW_HOTDQ, ROT: RAW_ROT}
    expected = {TOA: toa_contents_names(),
                HOTDQ: heading_names(HOTDQ, 89, 94, (11.0, 12.0)),
                ROT: heading_names(ROT, 90, 93, (10.5, 12.0))}
    entries, by_name, problems = [], {}, []
    for book, raw in raw_by_book.items():
        blocks = split_blocks(raw, book)
        n_census, census_pages = census(book)
        print(f"{book}: {len(blocks)} transcribed blocks, census {n_census} (pages {census_pages[0]}-{census_pages[-1]}), "
              f"expected list {len(expected[book])}")
        if n_census != len(blocks) or len(expected[book]) != len(blocks):
            raise SystemExit(f"{book}: count mismatch blocks {len(blocks)} census {n_census} expected {len(expected[book])}")
        for block in blocks:
            if (book, block["name"]) in MERGE:
                e, _, _, _ = build_entry(dict(block), summaries)  # numbers compared below; prose reused
                first = by_name[block["name"]]
                diff = same_numbers(first, e)
                if diff:
                    raise SystemExit(f"{block['name']}: {book} block differs from the first printing in {diff}")
                first["also"].append(e["source"])
                continue
            block["name"] = RENAME.get((book, block["name"]), block["name"])
            if block["name"] in by_name:
                raise SystemExit(f"duplicate name {block['name']}")
            e, errs, unused, _ = build_entry(block, summaries)
            problems += [f"{e['name']}: {x}" for x in errs]
            problems += [f"{e['name']}: ACCEPT entry no longer needed: {x}" for x in unused]
            by_name[e["name"]] = e
            entries.append(e)
    if problems:
        print("\n".join(problems))
        raise SystemExit(f"{len(problems)} unaccepted formula problems")
    names = {common_norm(e["name"]) for e in entries}
    all_expected = [n for book in BOOKS for n in expected[book]]
    missing = [n for n in all_expected if common_norm(n) not in names]
    if missing:
        raise SystemExit(f"expected names without an entry: {missing}")
    extra = sorted(e["name"] for e in entries if common_norm(e["name"]) not in {common_norm(n) for n in all_expected})
    print(f"entries {len(entries)}; expected names {len(set(all_expected))}; entries not in expected: {extra}")
    # catalog collisions (see SAME_AS_VOLO / COLLISION_RENAME above)
    for n in SAME_AS_VOLO | set(COLLISION_RENAME) | set(COLLISION_ALIASES):
        if n not in by_name:
            raise SystemExit(f"collision list names {n}, which has no entry")
    entries = [e for e in entries if e["name"] not in SAME_AS_VOLO]
    for e in entries:
        e["aliases"] += [a for a in COLLISION_ALIASES.get(e["name"], []) if a not in e["aliases"]]
        e["name"] = COLLISION_RENAME.get(e["name"], e["name"])
    all_expected = [COLLISION_RENAME.get(n, n) for n in all_expected if n not in SAME_AS_VOLO]
    print(f"dropped {len(SAME_AS_VOLO)} blocks equal to Volo's Guide; renamed {len(COLLISION_RENAME)}")
    common.write_unit(CATEGORY, UNIT, BOOKS, all_expected, entries)


def common_norm(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^a-z0-9]+", " ", re.sub(r"['’`]", "", s)).strip()


if __name__ == "__main__":
    main()
