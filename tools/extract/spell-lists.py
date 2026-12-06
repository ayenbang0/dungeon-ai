"""spell-lists: class spell lists and subclass spell tables printed in the books.

Every list below was transcribed from rendered page images (raw/_img/*.png, pymupdf) because several of these pages
have a damaged or column-interleaved text layer. `verify()` re-checks each transcription against the PDF text layer of
the page(s) it was read from (OCR-tolerant spaceless match, see phb_class_lists._flat); names the layer cannot confirm
are printed and listed in notes/spell-lists.md as image-only.

Sources (PDF page numbers, 1-based, as in raw/<book>/pages.jsonl):
  PHB    pp.208-212  full class lists (tools/extract/phb_class_lists.py)
  XGtE   pp.148-150  additions for Bard, Cleric, Druid, Paladin, Ranger, Sorcerer, Warlock, Wizard
  EEPC   pp.12-14    additions for Bard, Druid, Ranger, Sorcerer, Warlock, Wizard
  SCAG   p.143       four cantrips added to the Sorcerer, Warlock and Wizard lists
  Tasha  p.13        full Artificer list; pp.28/31/36/53/58/66/71/76 "Additional <Class> Spells"
  Subclass tables: PHB, DMG, XGtE, SCAG, Tasha, GGR (see SUBCLASS_TABLES).

Outputs (deterministic):
  data/spells/class-lists.json      {"Bard": {"0": [...], ..., "9": [...]}, ...}  union over all books, one name per
                                    spell (spell-unit spelling), capitalized class keys (src/engine/loadout.ts looks
                                    lists up by the class entry's name, e.g. "Wizard").
  data/spells/subclass-spells.json  {"<Class>: <Subclass>[ (<variant>)]": {"class N" | "spell N": [...]}}
                                    "class N" = gained at class level N; "spell N" = warlock expanded list, spell level N.
  data/spells/spell-lists.json      UnitFile with entries [] and expected [] (see notes: the spells category can only
                                    hold Spell entries, and duplicates here would shadow the real spell units).
Prints the cross-check: every list name must resolve to an entry in some data/spells/spells-*.json unit.
"""
import sys, json, re, os, glob, unicodedata
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
import phb_class_lists as PL

PHB, DMG, XGTE = "player-s-handbook", "dungeon-master-s-guide", "xanathar-s-guide-to-everything"
EEPC, SCAG, TCE, GGR = ("elemental-evil-player-s-companion", "sword-coast-adventurer-s-guide",
                        "tasha-s-cauldron-of-everything", "guildmasters-guide-to-ravnica")

INVEST = "Investiture of flame, Investiture of ice, Investiture of stone, Investiture of wind"


def L(spec):
    """'0: a, b; 1: c' -> {0: ['a', 'b'], 1: ['c']}"""
    out = {}
    for part in spec.split(";"):
        if not part.strip():
            continue
        lvl, names = part.split(":", 1)
        out[int(lvl)] = [n.strip() for n in names.replace("INVEST", INVEST).split(",") if n.strip()]
    return out


# ---------------------------------------------------------------- class list additions (book, pages, class, lists)
ADDITIONS = [
 # XGtE pp.148-150 (images xgte-148..150.png)
 (XGTE, [148], "Bard", L("0: Thunderclap; 1: Earth tremor; 2: Pyrotechnics, Skywrite, Warding wind; 3: Catnap, Enemies abound;"
                         "4: Charm monster; 5: Skill empowerment, Synaptic static; 9: Mass polymorph, Psychic scream")),
 (XGTE, [148], "Cleric", L("0: Toll the dead, Word of radiance; 1: Ceremony; 3: Life transference; 5: Dawn, Holy weapon;"
                           "7: Temple of the gods")),
 (XGTE, [148, 149], "Druid", L(
     "0: Control flames, Create bonfire, Frostbite, Gust, Infestation, Magic stone, Mold earth, Primal savagery, Shape water,"
     " Thunderclap; 1: Absorb elements, Beast bond, Earth tremor, Ice knife, Snare;"
     "2: Dust devil, Earthbind, Healing spirit, Skywrite, Warding wind; 3: Erupting earth, Flame arrows, Tidal wave, Wall of water;"
     "4: Charm monster, Elemental bane, Guardian of nature, Watery sphere; 5: Control winds, Maelstrom, Transmute rock, Wrath of nature;"
     "6: Bones of the earth, Druid grove, INVEST, Primordial ward; 7: Whirlwind")),
 (XGTE, [149], "Paladin", L("1: Ceremony; 4: Find greater steed; 5: Holy weapon")),
 (XGTE, [149], "Ranger", L("1: Absorb elements, Beast bond, Snare, Zephyr strike; 2: Healing spirit; 3: Flame arrows;"
                           "4: Guardian of nature; 5: Steel wind strike, Wrath of nature")),
 (XGTE, [149], "Sorcerer", L(
     "0: Control flames, Create bonfire, Frostbite, Gust, Infestation, Mold earth, Shape water, Thunderclap;"
     "1: Absorb elements, Catapult, Chaos bolt, Earth tremor, Ice knife;"
     "2: Aganazzar's scorcher, Dragon's breath, Dust devil, Earthbind, Maximilian's earthen grasp, Mind spike, Pyrotechnics,"
     " Shadow blade, Snilloc's snowball swarm, Warding wind;"
     "3: Catnap, Enemies abound, Erupting earth, Flame arrows, Melf's minute meteors, Thunder step, Tidal wave, Wall of water;"
     "4: Charm monster, Sickening radiance, Storm sphere, Vitriolic sphere, Watery sphere;"
     "5: Control winds, Enervation, Far step, Immolation, Skill empowerment, Synaptic static, Wall of light;"
     "6: INVEST, Mental prison, Scatter; 7: Crown of stars, Power word pain, Whirlwind; 8: Abi-Dalzim's horrid wilting;"
     "9: Mass polymorph, Psychic scream")),
 (XGTE, [149, 150], "Warlock", L(
     "0: Create bonfire, Frostbite, Infestation, Magic stone, Thunderclap, Toll the dead; 1: Cause fear;"
     "2: Earthbind, Mind spike, Shadow blade; 3: Enemies abound, Thunder step, Summon lesser demons;"
     "4: Charm monster, Elemental bane, Shadow of moil, Sickening radiance, Summon greater demon;"
     "5: Danse macabre, Enervation, Far step, Infernal calling, Negative energy flood, Synaptic static, Wall of light;"
     "6: INVEST, Mental prison, Scatter, Soul cage; 7: Crown of stars, Power word pain; 8: Maddening darkness;"
     "9: Psychic scream")),
 (XGTE, [150], "Wizard", L(
     "0: Control flames, Create bonfire, Frostbite, Gust, Infestation, Mold earth, Shape water, Thunderclap, Toll the dead;"
     "1: Absorb elements, Catapult, Cause fear, Earth tremor, Ice knife, Snare;"
     "2: Aganazzar's scorcher, Dragon's breath, Dust devil, Earthbind, Maximilian's earthen grasp, Mind spike, Pyrotechnics,"
     " Shadow blade, Skywrite, Snilloc's snowball swarm, Warding wind;"
     "3: Catnap, Enemies abound, Erupting earth, Flame arrows, Life transference, Melf's minute meteors, Summon lesser demons,"
     " Thunder step, Tidal wave, Tiny servant, Wall of sand, Wall of water;"
     "4: Charm monster, Elemental bane, Sickening radiance, Storm sphere, Summon greater demon, Vitriolic sphere, Watery sphere;"
     "5: Control winds, Danse macabre, Dawn, Enervation, Far step, Immolation, Infernal calling, Negative energy flood,"
     " Skill empowerment, Steel wind strike, Synaptic static, Transmute rock, Wall of light;"
     "6: Create homunculus, INVEST, Mental prison, Scatter, Soul cage, Tenser's transformation;"
     "7: Crown of stars, Power word pain, Whirlwind;"
     "8: Abi-Dalzim's horrid wilting, Illusory dragon, Maddening darkness, Mighty fortress;"
     "9: Invulnerability, Mass polymorph, Psychic scream")),
 # EEPC pp.12-14 (clean text layer; images eepc-12/13.png)
 (EEPC, [12], "Bard", L("0: Thunderclap; 1: Earth tremor; 2: Pyrotechnics, Skywrite, Warding wind")),
 (EEPC, [12], "Druid", L(
     "0: Create bonfire, Control flames, Frostbite, Gust, Magic stone, Mold earth, Shape water, Thunderclap;"
     "1: Absorb elements, Beast bond, Ice knife, Earth tremor; 2: Dust devil, Earthbind, Skywrite, Warding wind;"
     "3: Erupting earth, Flame arrows, Tidal wave, Wall of water; 4: Elemental bane, Watery sphere;"
     "5: Control winds, Maelstrom, Transmute rock; 6: Bones of the earth, INVEST, Primordial ward; 7: Whirlwind")),
 (EEPC, [12], "Ranger", L("1: Absorb elements, Beast bond; 3: Flame arrows")),
 (EEPC, [12, 13], "Sorcerer", L(
     "0: Create bonfire, Control flames, Frostbite, Gust, Mold earth, Shape water, Thunderclap;"
     "1: Catapult, Ice knife, Earth tremor;"
     "2: Aganazzar's scorcher, Dust devil, Earthbind, Maximilian's earthen grasp, Pyrotechnics, Snilloc's snowball swarm,"
     " Warding wind; 3: Erupting earth, Flame arrows, Melf's minute meteors, Wall of water;"
     "4: Storm sphere, Vitriolic sphere, Watery sphere; 5: Control winds, Immolation; 6: INVEST;"
     "8: Abi-Dalzim's horrid wilting")),
 (EEPC, [13], "Warlock", L("0: Create bonfire, Frostbite, Magic stone, Thunderclap; 2: Earthbind; 4: Elemental bane; 6: INVEST")),
 (EEPC, [13, 14], "Wizard", L(
     "0: Create bonfire, Control flames, Frostbite, Gust, Mold earth, Shape water, Thunderclap;"
     "1: Absorb elements, Catapult, Ice knife, Earth tremor;"
     "2: Aganazzar's scorcher, Dust devil, Earthbind, Maximilian's earthen grasp, Pyrotechnics, Skywrite,"
     " Snilloc's snowball swarm; 3: Erupting earth, Flame arrows, Melf's minute meteors, Tidal wave, Wall of sand, Wall of water;"
     "4: Elemental bane, Storm sphere, Vitriolic sphere, Watery sphere; 5: Control winds, Immolation, Transmute rock;"
     "6: INVEST; 7: Whirlwind; 8: Abi-Dalzim's horrid wilting")),
 # SCAG p.143: "These cantrips are on the sorcerer, warlock, and wizard spell lists"
 (SCAG, [143, 144], "Sorcerer", L("0: Booming Blade, Green-Flame Blade, Lightning Lure, Sword Burst")),
 (SCAG, [143, 144], "Warlock", L("0: Booming Blade, Green-Flame Blade, Lightning Lure, Sword Burst")),
 (SCAG, [143, 144], "Wizard", L("0: Booming Blade, Green-Flame Blade, Lightning Lure, Sword Burst")),
 # Tasha p.13: the full Artificer spell list
 (TCE, [13], "Artificer", L(
     "0: Acid splash, Booming blade, Create bonfire, Dancing lights, Fire bolt, Frostbite, Green-flame blade, Guidance, Light,"
     " Lightning lure, Mage hand, Magic stone, Mending, Message, Poison spray, Prestidigitation, Ray of frost, Resistance,"
     " Shocking grasp, Spare the dying, Sword burst, Thorn whip, Thunderclap;"
     "1: Absorb elements, Alarm, Catapult, Cure wounds, Detect magic, Disguise self, Expeditious retreat, Faerie fire,"
     " False life, Feather fall, Grease, Identify, Jump, Longstrider, Purify food and drink, Sanctuary, Snare,"
     " Tasha's caustic brew;"
     "2: Aid, Alter self, Arcane lock, Blur, Continual flame, Darkvision, Enhance ability, Enlarge/reduce, Heat metal,"
     " Invisibility, Lesser restoration, Levitate, Magic mouth, Magic weapon, Protection from poison, Pyrotechnics, Rope trick,"
     " See invisibility, Skywrite, Spider climb, Web;"
     "3: Blink, Catnap, Create food and water, Dispel magic, Elemental weapon, Flame arrows, Fly, Glyph of warding, Haste,"
     " Intellect fortress, Protection from energy, Revivify, Tiny servant, Water breathing, Water walk;"
     "4: Arcane eye, Elemental bane, Fabricate, Freedom of movement, Leomund's secret chest, Mordenkainen's faithful hound,"
     " Mordenkainen's private sanctum, Otiluke's resilient sphere, Stone shape, Stoneskin, Summon construct;"
     "5: Animate objects, Bigby's hand, Creation, Greater restoration, Skill empowerment, Transmute rock, Wall of stone")),
 # Tasha "Additional <Class> Spells" tables
 (TCE, [28], "Bard", L("1: Color spray, Command; 2: Aid, Enlarge/reduce, Mirror image; 3: Intellect fortress, Mass healing word,"
                       " Slow; 4: Phantasmal killer; 5: Rary's telepathic bond; 6: Heroes' feast;"
                       "7: Dream of the blue veil, Prismatic spray; 8: Antipathy/sympathy; 9: Prismatic wall")),
 (TCE, [31], "Cleric", L("3: Aura of vitality, Spirit shroud; 4: Aura of life, Aura of purity; 5: Summon celestial;"
                         "6: Sunbeam; 8: Sunburst; 9: Power word heal")),
 (TCE, [36], "Druid", L("1: Protection from evil and good; 2: Augury, Continual flame, Enlarge/reduce, Summon beast;"
                        "3: Aura of vitality, Elemental weapon, Revivify, Summon fey; 4: Divination, Fire shield, Summon elemental;"
                        "5: Cone of cold; 6: Flesh to stone; 7: Symbol; 8: Incendiary cloud")),
 (TCE, [53], "Paladin", L("2: Gentle repose, Prayer of healing, Warding bond; 3: Spirit shroud; 5: Summon celestial")),
 (TCE, [58], "Ranger", L("1: Entangle, Searing smite; 2: Aid, Enhance ability, Gust of wind, Magic weapon, Summon beast;"
                         "3: Elemental weapon, Meld into stone, Revivify, Summon fey; 4: Dominate beast, Summon elemental;"
                         "5: Greater restoration")),
 (TCE, [66], "Sorcerer", L("0: Booming blade, Green-flame blade, Lightning lure, Mind sliver, Sword burst;"
                           "1: Grease, Tasha's caustic brew; 2: Flame blade, Flaming sphere, Magic weapon, Tasha's mind whip;"
                           "3: Intellect fortress, Vampiric touch; 4: Fire shield; 5: Bigby's hand;"
                           "6: Flesh to stone, Otiluke's freezing sphere, Tasha's otherworldly guise; 7: Dream of the blue veil;"
                           "8: Demiplane; 9: Blade of disaster")),
 (TCE, [71], "Warlock", L("0: Booming blade, Green-flame blade, Lightning lure, Mind sliver, Sword burst;"
                          "3: Intellect fortress, Spirit shroud, Summon fey, Summon shadowspawn, Summon undead;"
                          "4: Summon aberration; 5: Mislead, Planar binding, Teleportation circle;"
                          "6: Summon fiend, Tasha's otherworldly guise; 7: Dream of the blue veil; 9: Blade of disaster, Gate, Weird")),
 (TCE, [76], "Wizard", L("0: Booming blade, Green-flame blade, Lightning lure, Mind sliver, Sword burst; 1: Tasha's caustic brew;"
                         "2: Augury, Enhance ability, Tasha's mind whip;"
                         "3: Intellect fortress, Speak with dead, Spirit shroud, Summon fey, Summon shadowspawn, Summon undead;"
                         "4: Divination, Summon aberration, Summon construct, Summon elemental;"
                         "6: Summon fiend, Tasha's otherworldly guise; 7: Dream of the blue veil; 9: Blade of disaster")),
]

# ---------------------------------------------------------------- subclass tables
# (book, pages, key, kind, {level: [names]}); kind "class" = class level, "spell" = spell level (warlock expanded lists).
LAND = "Druid: Circle of the Land"
SUBCLASS_TABLES = [
 (PHB, [60], "Cleric: Knowledge Domain", "class", L("1: command, identify; 3: augury, suggestion; 5: nondetection, speak with dead;"
                                                   "7: arcane eye, confusion; 9: legend lore, scrying")),
 (PHB, [61], "Cleric: Life Domain", "class", L("1: bless, cure wounds; 3: lesser restoration, spiritual weapon;"
                                              "5: beacon of hope, revivify; 7: death ward, guardian of faith; 9: mass cure wounds, raise dead")),
 (PHB, [62], "Cleric: Light Domain", "class", L("1: burning hands, faerie fire; 3: flaming sphere, scorching ray; 5: daylight, fireball;"
                                               "7: guardian of faith, wall of fire; 9: flame strike, scrying")),
 (PHB, [62], "Cleric: Nature Domain", "class", L("1: animal friendship, speak with animals; 3: barkskin, spike growth;"
                                                "5: plant growth, wind wall; 7: dominate beast, grasping vine; 9: insect plague, tree stride")),
 (PHB, [63], "Cleric: Tempest Domain", "class", L("1: fog cloud, thunderwave; 3: gust of wind, shatter; 5: call lightning, sleet storm;"
                                                 "7: control water, ice storm; 9: destructive wave, insect plague")),
 (PHB, [64], "Cleric: Trickery Domain", "class", L("1: charm person, disguise self; 3: mirror image, pass without trace;"
                                                  "5: blink, dispel magic; 7: dimension door, polymorph; 9: dominate person, modify memory")),
 (PHB, [64], "Cleric: War Domain", "class", L("1: divine favor, shield of faith; 3: magic weapon, spiritual weapon;"
                                                 "5: crusader's mantle, spirit guardians; 7: freedom of movement, stoneskin;"
                                                 "9: flame strike, hold monster")),
 (PHB, [69], LAND + " (Arctic)", "class", L("3: hold person, spike growth; 5: sleet storm, slow; 7: freedom of movement, ice storm;"
                                            "9: commune with nature, cone of cold")),
 (PHB, [69], LAND + " (Coast)", "class", L("3: mirror image, misty step; 5: water breathing, water walk;"
                                           "7: control water, freedom of movement; 9: conjure elemental, scrying")),
 (PHB, [69], LAND + " (Desert)", "class", L("3: blur, silence; 5: create food and water, protection from energy;"
                                            "7: blight, hallucinatory terrain; 9: insect plague, wall of stone")),
 (PHB, [69], LAND + " (Forest)", "class", L("3: barkskin, spider climb; 5: call lightning, plant growth;"
                                            "7: divination, freedom of movement; 9: commune with nature, tree stride")),
 (PHB, [69], LAND + " (Grassland)", "class", L("3: invisibility, pass without trace; 5: daylight, haste;"
                                               "7: divination, freedom of movement; 9: dream, insect plague")),
 (PHB, [69], LAND + " (Mountain)", "class", L("3: spider climb, spike growth; 5: lightning bolt, meld into stone;"
                                              "7: stone shape, stoneskin; 9: passwall, wall of stone")),
 (PHB, [69], LAND + " (Swamp)", "class", L("3: darkness, Melf's acid arrow; 5: water walk, stinking cloud;"
                                           "7: freedom of movement, locate creature; 9: insect plague, scrying")),
 (PHB, [69], LAND + " (Underdark)", "class", L("3: spider climb, web; 5: gaseous form, stinking cloud;"
                                               "7: greater invisibility, stone shape; 9: cloudkill, insect plague")),
 (PHB, [87], "Paladin: Oath of Devotion", "class", L("3: protection from evil and good, sanctuary; 5: lesser restoration, zone of truth;"
                                                     "9: beacon of hope, dispel magic; 13: freedom of movement, guardian of faith;"
                                                     "17: commune, flame strike")),
 (PHB, [88], "Paladin: Oath of the Ancients", "class", L("3: ensnaring strike, speak with animals; 5: moonbeam, misty step;"
                                                         "9: plant growth, protection from energy; 13: ice storm, stoneskin;"
                                                         "17: commune with nature, tree stride")),
 (PHB, [89], "Paladin: Oath of Vengeance", "class", L("3: bane, hunter's mark; 5: hold person, misty step;"
                                                      "9: haste, protection from energy; 13: banishment, dimension door;"
                                                      "17: hold monster, scrying")),
 (PHB, [109], "Warlock: The Archfey", "spell", L("1: faerie fire, sleep; 2: calm emotions, phantasmal force;"
                                                 "3: blink, plant growth; 4: dominate beast, greater invisibility;"
                                                 "5: dominate person, seeming")),
 (PHB, [110], "Warlock: The Fiend", "spell", L("1: burning hands, command; 2: blindness/deafness, scorching ray;"
                                               "3: fireball, stinking cloud; 4: fire shield, wall of fire; 5: flame strike, hallow")),
 (PHB, [111], "Warlock: The Great Old One", "spell", L("1: dissonant whispers, Tasha's hideous laughter;"
                                                       "2: detect thoughts, phantasmal force; 3: clairvoyance, sending;"
                                                       "4: dominate beast, Evard's black tentacles; 5: dominate person, telekinesis")),
 (DMG, [96], "Cleric: Death Domain", "class", L("1: false life, ray of sickness; 3: blindness/deafness, ray of enfeeblement;"
                                               "5: animate dead, vampiric touch; 7: blight, death ward; 9: antilife shell, cloudkill")),
 (DMG, [97], "Paladin: Oathbreaker", "class", L("3: hellish rebuke, inflict wounds; 5: crown of madness, darkness;"
                                               "9: animate dead, bestow curse; 13: blight, confusion; 17: contagion, dominate person")),
 (XGTE, [19], "Cleric: Forge Domain", "class", L("1: identify, searing smite; 3: heat metal, magic weapon;"
                                                "5: elemental weapon, protection from energy; 7: fabricate, wall of fire;"
                                                "9: animate objects, creation")),
 (XGTE, [21], "Cleric: Grave Domain", "class", L("1: bane, false life; 3: gentle repose, ray of enfeeblement; 5: revivify, vampiric touch;"
                                                "7: blight, death ward; 9: antilife shell, raise dead")),
 (XGTE, [39], "Paladin: Oath of Conquest", "class", L("3: armor of Agathys, command; 5: hold person, spiritual weapon;"
                                                      "9: bestow curse, fear; 13: dominate beast, stoneskin; 17: cloudkill, dominate person")),
 (XGTE, [40], "Paladin: Oath of Redemption", "class", L("3: sanctuary, sleep; 5: calm emotions, hold person;"
                                                        "9: counterspell, hypnotic pattern; 13: Otiluke's resilient sphere, stoneskin;"
                                                        "17: hold monster, wall of force")),
 (XGTE, [43], "Ranger: Gloom Stalker", "class", L("3: disguise self; 5: rope trick; 9: fear; 13: greater invisibility; 17: seeming")),
 (XGTE, [43], "Ranger: Horizon Walker", "class", L("3: protection from evil and good; 5: misty step; 9: haste; 13: banishment;"
                                                   "17: teleportation circle")),
 (XGTE, [44], "Ranger: Monster Slayer", "class", L("3: protection from evil and good; 5: zone of truth; 9: magic circle;"
                                                   "13: banishment; 17: hold monster")),
 (XGTE, [55], "Warlock: The Celestial", "spell", L("1: cure wounds, guiding bolt; 2: flaming sphere, lesser restoration;"
                                                   "3: daylight, revivify; 4: guardian of faith, wall of fire;"
                                                   "5: flame strike, greater restoration")),
 (XGTE, [56], "Warlock: The Hexblade", "spell", L("1: shield, wrathful smite; 2: blur, branding smite; 3: blink, elemental weapon;"
                                                  "4: phantasmal killer, staggering smite; 5: banishing smite, cone of cold")),
 (SCAG, [126], "Cleric: Arcana Domain", "class", L("1: detect magic, magic missile; 3: magic weapon, Nystul's magic aura;"
                                                  "5: dispel magic, magic circle; 7: arcane eye, Leomund's secret chest;"
                                                  "9: planar binding, teleportation circle")),
 (SCAG, [134], "Paladin: Oath of the Crown", "class", L("3: command, compelled duel; 5: warding bond, zone of truth;"
                                                        "9: aura of vitality, spirit guardians; 13: banishment, guardian of faith;"
                                                        "17: circle of power, geas")),
 (SCAG, [140], "Warlock: The Undying", "spell", L("1: false life, ray of sickness; 2: blindness/deafness, silence;"
                                                  "3: feign death, speak with dead; 4: aura of life, death ward;"
                                                  "5: contagion, legend lore")),
 (TCE, [15], "Artificer: Alchemist", "class", L("3: healing word, ray of sickness; 5: flaming sphere, Melf's acid arrow;"
                                               "9: gaseous form, mass healing word; 13: blight, death ward; 17: cloudkill, raise dead")),
 (TCE, [16], "Artificer: Armorer", "class", L("3: magic missile, thunderwave; 5: mirror image, shatter;"
                                             "9: hypnotic pattern, lightning bolt; 13: fire shield, greater invisibility;"
                                             "17: passwall, wall of force")),
 (TCE, [18], "Artificer: Artillerist", "class", L("3: shield, thunderwave; 5: scorching ray, shatter; 9: fireball, wind wall;"
                                                 "13: ice storm, wall of fire; 17: cone of cold, wall of force")),
 (TCE, [20], "Artificer: Battle Smith", "class", L("3: heroism, shield; 5: branding smite, warding bond;"
                                                  "9: aura of vitality, conjure barrage; 13: aura of purity, fire shield;"
                                                  "17: banishing smite, mass cure wounds")),
 (TCE, [32], "Cleric: Order Domain", "class", L("1: command, heroism; 3: hold person, zone of truth; 5: mass healing word, slow;"
                                               "7: compulsion, locate creature; 9: commune, dominate person")),
 (GGR, [26], "Cleric: Order Domain", "class", L("1: command, heroism; 3: hold person, zone of truth; 5: mass healing word, slow;"
                                               "7: compulsion, locate creature; 9: commune, dominate person")),
 (TCE, [34], "Cleric: Peace Domain", "class", L("1: heroism, sanctuary; 3: aid, warding bond; 5: beacon of hope, sending;"
                                               "7: aura of purity, Otiluke's resilient sphere; 9: greater restoration, Rary's telepathic bond")),
 (TCE, [35], "Cleric: Twilight Domain", "class", L("1: faerie fire, sleep; 3: moonbeam, see invisibility;"
                                                  "5: aura of vitality, Leomund's tiny hut; 7: aura of life, greater invisibility;"
                                                  "9: circle of power, mislead")),
 (TCE, [37], "Druid: Circle of Spores", "class", L("2: chill touch; 3: blindness/deafness, gentle repose; 5: animate dead, gaseous form;"
                                                  "7: blight, confusion; 9: cloudkill, contagion")),
 (GGR, [27, 28], "Druid: Circle of Spores", "class", L("2: chill touch; 3: blindness/deafness, gentle repose;"
                                                      "5: animate dead, gaseous form; 7: blight, confusion; 9: cloudkill, contagion")),
 (TCE, [41], "Druid: Circle of Wildfire", "class", L("2: burning hands, cure wounds; 3: flaming sphere, scorching ray;"
                                                    "5: plant growth, revivify; 7: aura of life, fire shield;"
                                                    "9: flame strike, mass cure wounds")),
 (TCE, [54], "Paladin: Oath of Glory", "class", L("3: guiding bolt, heroism; 5: enhance ability, magic weapon;"
                                                 "9: haste, protection from energy; 13: compulsion, freedom of movement;"
                                                 "17: commune, flame strike")),
 (TCE, [56], "Paladin: Oath of the Watchers", "class", L("3: alarm, detect magic; 5: moonbeam, see invisibility;"
                                                        "9: counterspell, nondetection; 13: aura of purity, banishment;"
                                                        "17: hold monster, scrying")),
 (TCE, [59], "Ranger: Fey Wanderer", "class", L("3: charm person; 5: misty step; 9: dispel magic; 13: dimension door; 17: mislead")),
 (TCE, [61], "Ranger: Swarmkeeper", "class", L("3: faerie fire, mage hand; 5: web; 9: gaseous form; 13: arcane eye; 17: insect plague")),
 (TCE, [68], "Sorcerer: Aberrant Mind", "class", L("1: arms of Hadar, dissonant whispers, mind sliver; 3: calm emotions, detect thoughts;"
                                                  "5: hunger of Hadar, sending; 7: Evard's black tentacles, summon aberration;"
                                                  "9: Rary's telepathic bond, telekinesis")),
 (TCE, [69], "Sorcerer: Clockwork Soul", "class", L("1: alarm, protection from evil and good; 3: aid, lesser restoration;"
                                                   "5: dispel magic, protection from energy; 7: freedom of movement, summon construct;"
                                                   "9: greater restoration, wall of force")),
 (TCE, [73], "Warlock: The Fathomless", "spell", L("1: create or destroy water, thunderwave; 2: gust of wind, silence;"
                                                   "3: lightning bolt, sleet storm; 4: control water, summon elemental;"
                                                   "5: Bigby's hand, cone of cold")),
]
# The Genie table (Tasha p.74) has a shared "Genie Spells" column plus one column per genie kind; each kind's list is
# the shared column plus that kind's column (the 9th-level row is Wish; the kind columns print a dash there).
GENIE_COMMON = {1: ["detect evil and good"], 2: ["phantasmal force"], 3: ["create food and water"], 4: ["phantasmal killer"],
                5: ["creation"], 9: ["wish"]}
GENIE_KINDS = {
 "Dao": {1: ["sanctuary"], 2: ["spike growth"], 3: ["meld into stone"], 4: ["stone shape"], 5: ["wall of stone"]},
 "Djinni": {1: ["thunderwave"], 2: ["gust of wind"], 3: ["wind wall"], 4: ["greater invisibility"], 5: ["seeming"]},
 "Efreeti": {1: ["burning hands"], 2: ["scorching ray"], 3: ["fireball"], 4: ["fire shield"], 5: ["flame strike"]},
 "Marid": {1: ["fog cloud"], 2: ["blur"], 3: ["sleet storm"], 4: ["control water"], 5: ["cone of cold"]},
}
for kind, extra in GENIE_KINDS.items():
    SUBCLASS_TABLES.append((TCE, [74], f"Warlock: The Genie ({kind})", "spell",
                            {lv: GENIE_COMMON.get(lv, []) + extra.get(lv, []) for lv in sorted(set(GENIE_COMMON) | set(extra))}))

# Printed-name corrections, each confirmed against the book itself (see notes).
RENAME = {
    # PHB p.209 Paladin 5th level prints "Destructive Smite"; no spell of that name exists in any book here. The only
    # match is Destructive Wave (PHB p.232, 5th-level evocation).
    "destructive smite": "Destructive Wave",
}

# Known text-layer damage on the subclass pages, checked on the page images (applied before PL._flat folding).
EXTRA_OCR = [("greenjlame", "greenflame"), ("summonfe(", "summonfey"), ("me/f", "melf"), ("passwa/i", "passwall"), ("cloudki//", "cloudkill"),
             ("waf/", "wall"), ("c/oud", "cloud"), ("c/imb", "climb")]


def nkey(name):
    """Python twin of src/data/schema.ts normalizeName."""
    s = unicodedata.normalize("NFKD", name)
    s = "".join(ch for ch in s if not unicodedata.combining(ch)).lower()
    s = re.sub(r"[’'`]", "", s)
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def flat(s):
    s = s.lower()
    for a, b in EXTRA_OCR:
        s = s.replace(a, b)
    return PL._flat(s)


_PAGES = {}
def page_text(book, pages):
    if book not in _PAGES:
        _PAGES[book] = {p["page"]: p for p in common.pages(book)}
    return "".join(flat("\n".join(b["text"] for b in _PAGES[book][p]["blocks"])) for p in pages if p in _PAGES[book])


def verify():
    """Each transcribed name must occur on the page(s) it was read from. Returns (wrapped, image_only):
    wrapped = every 3+ letter word found but not as one run (line wraps); image_only = not confirmed by the text layer."""
    wrapped, image_only = [], []
    jobs = [(b, pg, f"{b}:{c}", lists) for b, pg, c, lists in ADDITIONS] + \
           [(b, pg, f"{b}:{k}", lists) for b, pg, k, _kind, lists in SUBCLASS_TABLES]
    for book, pages, label, lists in jobs:
        txt = page_text(book, pages)
        for lvl, names in lists.items():
            for n in names:
                if flat(n) in txt:
                    continue
                if all(flat(w) in txt for w in re.split(r"[\s/-]+", n) if len(w) >= 3):
                    wrapped.append((label, lvl, n))
                else:
                    image_only.append((label, lvl, n))
    return wrapped, image_only


def spell_index():
    """normalized name/alias -> (canonical entry name, unit) over every data/spells/spells-*.json unit."""
    idx = {}
    for path in sorted(glob.glob(os.path.join(common.DATA, "spells", "spells-*.json"))):
        unit = json.load(open(path, encoding="utf-8"))
        for e in unit["entries"]:
            for n in [e["name"], *e.get("aliases", [])]:
                idx.setdefault(nkey(n), (e["name"], unit["unit"]))
    return idx


def resolve(name, idx):
    n = RENAME.get(nkey(name), name)
    hit = idx.get(nkey(n))
    return (hit[0], True) if hit else (n[0].upper() + n[1:], False)


def main():
    wrapped, image_only = verify()
    print(f"verify: {len(wrapped)} names confirmed across a line wrap; {len(image_only)} names image-only "
          f"(text layer cannot confirm):")
    for x in image_only:
        print("   image-only", x)

    idx = spell_index()
    unresolved = defaultdict(set)   # printed name -> {(book, list label)}
    # ---- class lists
    merged = defaultdict(lambda: defaultdict(dict))   # class -> level -> nkey -> name
    srcs = [(PHB, cls, lists) for cls, lists in PL.PHB_LISTS.items()] + \
           [(b, cls, lists) for b, _pg, cls, lists in ADDITIONS]
    for book, cls, lists in srcs:
        for lvl, names in lists.items():
            for n in names:
                name, ok = resolve(n, idx)
                if not ok:
                    unresolved[name].add((book, f"{cls} {lvl}"))
                merged[cls][int(lvl)].setdefault(nkey(name), name)
    class_lists = {cls: {str(l): sorted(merged[cls][l].values(), key=str.lower) for l in sorted(merged[cls])}
                   for cls in sorted(merged)}
    # ---- subclass tables (books that reprint a table must agree)
    sub, seen = {}, {}
    for book, _pg, key, kind, lists in SUBCLASS_TABLES:
        table = {}
        for lvl, names in sorted(lists.items()):
            out = []
            for n in names:
                name, ok = resolve(n, idx)
                if not ok:
                    unresolved[name].add((book, key))
                out.append(name)
            table[f"{kind} {lvl}"] = out
        if key in sub:
            if sub[key] != table:
                raise SystemExit(f"{key}: {book} disagrees with {seen[key]}")
            continue
        sub[key], seen[key] = table, book

    spells_dir = os.path.join(common.DATA, "spells")
    with open(os.path.join(spells_dir, "class-lists.json"), "w", encoding="utf-8") as f:
        json.dump(class_lists, f, ensure_ascii=False, indent=1); f.write("\n")
    with open(os.path.join(spells_dir, "subclass-spells.json"), "w", encoding="utf-8") as f:
        json.dump(dict(sorted(sub.items())), f, ensure_ascii=False, indent=1); f.write("\n")
    common.write_unit("spells", "spell-lists", [PHB, XGTE, EEPC, SCAG, TCE, DMG, GGR], [], [])

    for cls, lv in class_lists.items():
        print(f"  {cls}: {sum(len(v) for v in lv.values())} spells over levels {', '.join(lv)}")
    print(f"  subclass tables: {len(sub)}")
    print(f"cross-check: {len(unresolved)} list names with no entry in any data/spells/spells-*.json unit:")
    for n in sorted(unresolved, key=str.lower):
        print(f"   MISSING {n}  <- {sorted(unresolved[n])}")


if __name__ == "__main__":
    main()
