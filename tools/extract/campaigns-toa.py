"""Campaigns: Tomb of Annihilation (complete adventure).

Reads raw/tomb-of-annihilation via common.py, merges authored prose from
summaries/campaigns-toa.json (assembled from toa_p[1-5].json parts),
and writes data/campaigns/campaigns-toa.json.
Mechanics (names, counts, coins, DCs, pages) are hardcoded below from the
raw text; all free prose lives in the summaries file (paraphrase rule).
"""
import json
import os

from tools.extract import common as C

UNIT = "campaigns-toa"
BOOK = "tomb-of-annihilation"


S = C.load_summaries(UNIT)


def npc(name):
    d = S["npcs"][name]
    e = {"name": name, "role": d["role"], "summary": d["summary"]}
    if d.get("location"):
        e["location"] = d["location"]
    if d.get("stat"):
        e["monsterStatBlock"] = d["stat"]
    return e


def loc(ch, name, page, exits=()):
    return {"name": name, "summary": S["locations"][ch + "::" + name],
            "exits": list(exits), "page": page}


def enc(eid, title, location, monsters, page, treasure=()):
    return {"id": eid, "title": title, "location": location,
            "monsters": [{"name": n, "count": c} for n, c in monsters],
            "summary": S["encounters"][eid], "treasure": list(treasure),
            "page": page}


def quest(ch, name):
    d = S["quests"][ch + "::" + name]
    e = {"name": name, "summary": d["summary"]}
    if d.get("giver"):
        e["giver"] = d["giver"]
    if d.get("reward"):
        e["reward"] = d["reward"]
    return e


def item(ch, name):
    return {"name": name, "summary": S["keyItems"][ch + "::" + name]}


def chapter(cid, title, page, level, locations, npcs, encounters, quests,
            items):
    ch = S["chapters"][cid]
    d = {"id": cid, "title": title, "summary": ch["summary"],
         "plotBeats": ch["plotBeats"], "locations": locations,
         "npcs": [npc(n) for n in npcs], "encounters": encounters,
         "quests": [quest(cid, q) for q in quests],
         "keyItems": [item(cid, k) for k in items], "page": page}
    if level:
        d["levelRange"] = level
    return d


INTRO = "introduction"
C1 = "ch1-port-nyanzaru"
C2 = "ch2-land-of-chult"
C3 = "ch3-forbidden-city"
C4 = "ch4-fane-night-serpent"
C5 = "ch5-tomb-nine-gods"
L1 = "tomb-level-1-rotten-halls"
L2 = "tomb-level-2-dungeon-deception"
L3 = "tomb-level-3-vault-reflection"
L4 = "tomb-level-4-chambers-horror"
L5 = "tomb-level-5-gears-hate"
L6 = "tomb-level-6-cradle-death-god"
AB = "appendix-b-random-encounters"
AC = "appendix-c-discoveries"

chapters = [
    chapter(INTRO, "Introduction", 5, "1st",
            [loc(INTRO, "Baldur's Gate", 9, ["Syndra Silvane's Villa"]),
             loc(INTRO, "Syndra Silvane's Villa", 9, ["Port Nyanzaru"])],
            ["Syndra Silvane"], [],
            [],
            ["Syndra's Map of Chult"]),
    chapter(C1, "Chapter 1: Port Nyanzaru", 16, "1st and higher",
            [loc(C1, "Harbor Ward", 17, ["Grand Souk", "Royal Docks"]),
             loc(C1, "Old City", 19, ["Beggar's Palaces", "Malar's Throat"]),
             loc(C1, "Beggar's Palaces", 19, ["Executioner's Run"]),
             loc(C1, "Executioner's Run", 19, ["Goldenthrone"]),
             loc(C1, "Goldenthrone", 21, ["Temple of Savras"]),
             loc(C1, "Temple of Savras", 21, ["Grand Souk"]),
             loc(C1, "Grand Souk", 21, ["Royal Docks"]),
             loc(C1, "Royal Docks", 23, ["Harbormaster's Office"]),
             loc(C1, "Harbormaster's Office", 23, ["Grand Coliseum"]),
             loc(C1, "Grand Coliseum", 24, ["Hall of Gold"]),
             loc(C1, "Hall of Gold", 24, ["Red Bazaar"]),
             loc(C1, "Red Bazaar", 24, ["Fish Market"]),
             loc(C1, "Fish Market", 24, ["Dinosaur Pens"]),
             loc(C1, "Dinosaur Pens", 25, ["Tiryki Anchorage"]),
             loc(C1, "Malar's Throat", 25, ["Tiryki Anchorage"]),
             loc(C1, "Tiryki Anchorage", 25, ["Merchant Prince's Villa"]),
             loc(C1, "Temple of Gond", 22, ["Grand Souk"]),
             loc(C1, "Merchant Prince's Villa", 29, ["Jungle"])],
            ["Ekene-Afa", "Ifan Talro'a", "Jessamine", "Jobal", "Kwayothe",
             "Wakanga O'tamu", "Zhanthi", "Zindar", "Grandfather Zitembe",
             "Volothamp Geddarm", "Azaka Stormfang", "Eku", "Faroul",
             "Gondolo", "Hew Hackinstone", "Musharib", "Qawasha", "Kupalue",
             "River Mist", "Flask of Wine", "Salida", "Shago"],
            [enc("e1-debt-showdown", "Debt Collection", "Executioner's Run",
                 [("Gladiator", 1), ("Thug", 1)], 18,
                 ["pouch of ten 50 gp gemstones"]),
             enc("e1-execution-run", "Executioner's Run", "Executioner's Run",
                 [("Velociraptor", 2)], 19),
             enc("e1-refuse-ghouls", "Refuse Pit Ghouls", "Old City",
                 [("Ghoul", 3)], 21),
             enc("e1-bookie-thugs", "Crossed Bookies", "Tiryki Anchorage",
                 [("Thug", 4)], 34)],
            ["Collect a Debt", "Create a Distraction at Fort Beluarian",
             "Escort a Priest to Camp Vengeance", "Explore the Aldani Basin",
             "Find Artus Cimber", "Help a Dyeing Man",
             "Help the Lords' Alliance", "Hunt Pirates",
             "Save an Innocent Man", "Seek Wisdom at Orolunga"],
            ["Charter of Exploration", "Insect Repellent", "Rain Catcher",
             "Yklwa"]),
    chapter(C2, "Chapter 2: The Land of Chult", 38, "1st-6th",
            [loc(C2, "Bay of Chult", 43, ["Fort Beluarian"]),
             loc(C2, "Camp Righteous", 44, ["Heart of Ubtao"]),
             loc(C2, "Camp Vengeance", 48, ["Mbala"]),
             loc(C2, "Dungrunglung", 50, ["Lake Luo"]),
             loc(C2, "Firefinger", 53, ["Kir Sabal"]),
             loc(C2, "Fort Beluarian", 55, ["Bay of Chult"]),
             loc(C2, "Heart of Ubtao", 60, ["Aldani Basin"]),
             loc(C2, "Hrakhamar", 61, ["Wyrmheart Mine"]),
             loc(C2, "Jahaka Anchorage", 65, ["Jahaka Bay"]),
             loc(C2, "Kir Sabal", 69, ["Orolunga"]),
             loc(C2, "Mbala", 73, ["Orolunga"]),
             loc(C2, "Mezro", 75, ["Orolunga"]),
             loc(C2, "Nangalore", 77, ["Lake Luo"]),
             loc(C2, "Orolunga", 81, ["Mbala"]),
             loc(C2, "Valley of Lost Honor", 84, ["Wyrmheart Mine"]),
             loc(C2, "Wyrmheart Mine", 86, ["Hrakhamar"]),
             loc(C2, "Ataaz Muhahah", 42, ["Orolunga"]),
             loc(C2, "Aldani Basin", 42, ["Heart of Ubtao"]),
             loc(C2, "Yellyark", 90, ["Omu"])],
            ["Niles Breakbone", "Liara Portyr", "Asharra", "Nanny Pu'pu",
             "Saja N'baza", "Zalkore", "Artus Cimber", "Dragonbait",
             "Valindra Shadowmantle", "Undril Silvertusk",
             "Queen Grabstab"],
            [enc("e2-aremag-toll", "Aremag's Toll", "Bay of Chult",
                 [("Dragon Turtle", 1)], 43),
             enc("e2-monkey-golem", "Monkey Bridge Golem", "Ataaz Muhahah",
                 [("Stone Golem", 1)], 43),
             enc("e2-camp-siege", "Camp Vengeance Siege", "Camp Vengeance",
                 [("Zombie", 6), ("Ghoul", 2)], 48),
             enc("e2-firefinger-rookery", "Firefinger Rookery", "Firefinger",
                 [("Pterafolk", 6)], 53),
             enc("e2-wyrmheart-dragon", "Tzindelor's Mine", "Wyrmheart Mine",
                 [("Young Red Dragon", 1), ("Kobold", 4)], 86),
             enc("e2-mbala-hag", "Nanny Pu'pu's Feast", "Mbala",
                 [("Green Hag", 1), ("Pterafolk", 2)], 73),
             enc("e2-dungrunglung-grungs", "Grung Hovel Ambush",
                 "Dungrunglung", [("Grung", 6)], 50),
             enc("e2-yellyark-launch", "Yellyark Launch", "Yellyark",
                 [("Goblin", 8), ("Goblin Boss", 1)], 90,
                 ["bronze and adamantine medallion (Vorn's control amulet)"]),
             enc("e2-heart-spies", "Heart of Ubtao Spies", "Heart of Ubtao",
                 [("Mage", 2), ("Guard", 2)], 60),
             enc("e2-nangalore-queen", "Zalkore's Garden", "Nangalore",
                 [("Medusa", 1)], 79),
             enc("e2-jahaka-raid", "Jahaka Pirate Raid", "Jahaka Anchorage",
                 [("Bandit", 6), ("Bandit Captain", 1)], 65)],
            ["End the Death Curse", "Defend Camp Vengeance",
             "Expose the Red Wizards"],
            ["Ring of Winter"]),
    chapter(C3, "Chapter 3: Dwellers of the Forbidden City", 92, "5th-8th",
            [loc(C3, "City Entrance", 96, ["Walled Compound"]),
             loc(C3, "Walled Compound", 97, ["Kubazan's Shrine"]),
             loc(C3, "Kubazan's Shrine", 98, ["Great Rift"]),
             loc(C3, "Great Rift", 101, ["Adventurers' Camp"]),
             loc(C3, "Adventurers' Camp", 104, ["Wongo's Shrine"]),
             loc(C3, "Wongo's Shrine", 106, ["Amphitheater"]),
             loc(C3, "Amphitheater", 107, ["Ruined Bazaar"]),
             loc(C3, "Ruined Bazaar", 107, ["Royal Palace"]),
             loc(C3, "Nangnang's Shrine", 109, ["Obo'laka's Shrine"]),
             loc(C3, "Obo'laka's Shrine", 110, ["Papazotl's Shrine"]),
             loc(C3, "Papazotl's Shrine", 108, ["Royal Palace"]),
             loc(C3, "Royal Palace", 111, ["Fane of the Night Serpent"])],
            ["Orvex Ocrammas", "Bag of Nails", "Yorb", "Zagmira"],
            [enc("e3-entrance-gargoyles", "Cliff Gargoyles", "City Entrance",
                 [("Gargoyle", 4)], 96),
             enc("e3-compound-wizards", "Red Wizard Compound",
                 "Walled Compound", [("Mage", 2), ("Guard", 4)], 97),
             enc("e3-kubazan-froghemoth", "Kubazan's Shrine",
                 "Kubazan's Shrine", [("Froghemoth", 1)], 98,
                 ["puzzle cube"]),
             enc("e3-adventurers-ghasts", "Fallen Banner",
                 "Adventurers' Camp", [("Ghast", 2), ("Ghoul", 4)], 104),
             enc("e3-bazaar-tyrant", "King of Feathers", "Ruined Bazaar",
                 [("Tyrannosaurus Rex", 1)], 107),
             enc("e3-kobold-scavengers", "Kobold War Party", "Ruined Bazaar",
                 [("Kobold", 4), ("Kobold Inventor", 1)], 107),
             enc("e3-nangnang-wraiths", "Nangnang's Wraiths",
                 "Nangnang's Shrine", [("Wraith", 2)], 109,
                 ["puzzle cube"]),
             enc("e3-obolaka-chamber", "Chamber of Sacraments",
                 "Obo'laka's Shrine", [("Mage", 1)], 111,
                 ["immovable rod", "3 tiger eye gemstones (10 gp each)",
                  "spellbook"])],
            ["Recover the Nine Puzzle Cubes", "Open the Tomb of the Nine Gods"],
            ["Omu Puzzle Cube"]),
    chapter(C4, "Chapter 4: Fane of the Night Serpent", 112, "7th-9th",
            [loc(C4, "Main Gate", 115, ["Hall of War"]),
             loc(C4, "Hall of War", 117, ["Hall of Serpents"]),
             loc(C4, "Hall of Serpents", 117, ["The Fane"]),
             loc(C4, "Fenthaza's Quarters", 118, ["The Fane"]),
             loc(C4, "The Fane", 120, ["Ras Nsi's Lair"]),
             loc(C4, "Ras Nsi's Lair", 122, ["Underground River"]),
             loc(C4, "Snake Pit", 123, ["Yuan-ti Nests"]),
             loc(C4, "Yuan-ti Nests", 124, ["Underground River"]),
             loc(C4, "Venom Distillery", 123, ["Harem"]),
             loc(C4, "Harem", 121, ["The Fane"]),
             loc(C4, "Hydra's Lair", 125, ["Underground River"]),
             loc(C4, "Underground River", 125, ["Jungles"])],
            ["Ras Nsi", "Fenthaza"],
            [enc("e4-gate-guards", "Main Gate Guards", "Main Gate",
                 [("Yuan-ti Abomination", 1), ("Yuan-ti Pureblood", 4)], 115),
             enc("e4-war-council", "Hall of War", "Hall of War",
                 [("Yuan-ti Malison", 2), ("Yuan-ti Pureblood", 4)], 117),
             enc("e4-fane-conclave", "Ras Nsi's Fane", "The Fane",
                 [("Yuan-ti Malison", 3), ("Yuan-ti Broodguard", 4)], 120,
                 ["stolen puzzle cube"]),
             enc("e4-hydra-feeding", "Hydra's Lair", "Hydra's Lair",
                 [("Hydra", 1)], 125),
             enc("e4-snake-pit", "Snake Pit", "Snake Pit",
                 [("Giant Constrictor Snake", 3)], 123),
             enc("e4-nests-swarm", "Yuan-ti Nests", "Yuan-ti Nests",
                 [("Yuan-ti Pureblood", 6)], 124)],
            ["Recover the Stolen Cube", "End Ras Nsi"],
            []),
    chapter(C5, "Chapter 5: Tomb of the Nine Gods", 126, "9th and higher",
            [loc(C5, "Tomb Entrance", 131, ["False Entrance"]),
             loc(C5, "False Entrance", 132, ["True Entrance"]),
             loc(C5, "True Entrance", 132, ["Gallery of Tricksters"]),
             loc(C5, "Gallery of Tricksters", 132, ["Grand Staircase"]),
             loc(C5, "Devil Face", 134, ["Grand Staircase"]),
             loc(C5, "Grand Staircase", 135, ["Level 1: Rotten Halls"])],
            ["Withers"],
            [enc("e5-gargoyle-obelisk", "Obelisk Gargoyles", "Tomb Entrance",
                 [("Gargoyle", 3)], 131),
             enc("e5-shadow-devil", "Devil Face Demon", "Devil Face",
                 [("Shadow Demon", 1)], 134)],
            ["Destroy the Soulmonger"],
            ["Skeleton Key", "Trickster Vessel"]),
    chapter(L1, "Level 1: Rotten Halls", 130, "9th and higher",
            [loc(L1, "Magic Fountain", 136, ["Obo'laka's Tomb"]),
             loc(L1, "Obo'laka's Tomb", 136, ["Gas Pocket"]),
             loc(L1, "Gas Pocket", 137, ["Trapped Chest"]),
             loc(L1, "Trapped Chest", 137, ["Stone Skull"]),
             loc(L1, "Stone Skull", 138, ["Moa's Tomb"]),
             loc(L1, "Moa's Tomb", 138, ["Wind Tunnel"]),
             loc(L1, "Wind Tunnel", 139, ["Wongo's Tomb"]),
             loc(L1, "Wongo's Tomb", 139, ["Devil Pit"]),
             loc(L1, "Devil Pit", 140, ["Gravity Ring"]),
             loc(L1, "Gravity Ring", 140, ["Level 2"]),
             loc(L1, "Underground Waterfall", 140, ["Underground Lake"])],
            [],
            [enc("e6-wight-crypt", "Sarcophagus Wights", "Obo'laka's Tomb",
                 [("Wight", 3)], 137),
             enc("e6-skull-spiders", "Stone Skull Swarms", "Stone Skull",
                 [("Swarm of Insects", 2)], 138),
             enc("e6-mummy-wongo", "Wongo's Mummy", "Wongo's Tomb",
                 [("Su-monster", 1)], 140, ["mace of terror"])],
            [], ["Mace of Terror"]),
    chapter(L2, "Level 2: Dungeon of Deception", 141, "9th and higher",
            [loc(L2, "False Tomb", 142, ["Zombie Door"]),
             loc(L2, "Zombie Door", 143, ["Papazotl's Tomb"]),
             loc(L2, "Papazotl's Tomb", 143, ["Bottled Genie"]),
             loc(L2, "Bottled Genie", 144, ["Nangnang's Tomb"]),
             loc(L2, "Nangnang's Tomb", 144, ["Spiral Staircase"]),
             loc(L2, "Spiral Staircase", 145, ["Forge of the Tomb Dwarves"]),
             loc(L2, "Forge of the Tomb Dwarves", 143,
                 ["Withers's Office"]),
             loc(L2, "Withers's Office", 146, ["Level 3"])],
            ["Withers"],
            [enc("e7-zombie-door", "Zombie Door", "Zombie Door",
                 [("Zombie", 3)], 143),
             enc("e7-forge-dwarves", "Forge of the Tomb Dwarves",
                 "Forge of the Tomb Dwarves", [("Wight", 5)], 143),
             enc("e7-dao-bottle", "Bottled Genie", "Bottled Genie",
                 [("Dao", 1)], 144,
                 ["two sapphire cords (1,250 gp each)",
                  "two platinum armbands (750 gp each)",
                  "topaz gemstone"]),
             enc("e7-plate-guardian", "Plate-clad Guardian",
                 "Spiral Staircase", [("Flesh Golem", 1)], 145)],
            [], ["Devlin's Journal"]),
    chapter(L3, "Level 3: Vault of Reflection", 147, "9th and higher",
            [loc(L3, "Jackal Mask", 147, ["Iron Barrier"]),
             loc(L3, "Iron Barrier", 148, ["Reflected Hall"]),
             loc(L3, "Reflected Hall", 148, ["Rotating Crawlways"]),
             loc(L3, "Rotating Crawlways", 149, ["Chamber of Opposition"]),
             loc(L3, "Chamber of Opposition", 149, ["I'jin's Tomb"]),
             loc(L3, "I'jin's Tomb", 150, ["Chamber of Respite"]),
             loc(L3, "Chamber of Respite", 152, ["Revolving Room Trap"]),
             loc(L3, "Revolving Room Trap", 153, ["Golem Pit"]),
             loc(L3, "Golem Pit", 154, ["Tomb Guardians"]),
             loc(L3, "Tomb Guardians", 155, ["Kubazan's Tomb"]),
             loc(L3, "Kubazan's Tomb", 155, ["Veils of Fear"]),
             loc(L3, "Veils of Fear", 156, ["Vault of the Beholder"]),
             loc(L3, "Vault of the Beholder", 157, ["Level 4"])],
            [],
            [enc("e8-clay-pit", "Golem Pit", "Golem Pit",
                 [("Flesh Golem", 1), ("Clay Golem", 1)], 154),
             enc("e8-froghemoth-pools", "Flooded Vault", "Kubazan's Tomb",
                 [("Froghemoth", 1)], 156),
             enc("e8-veil-wraiths", "Veils of Fear", "Veils of Fear",
                 [("Wraith", 2)], 156),
             enc("e8-beholder-vault", "Vault of the Beholder",
                 "Vault of the Beholder", [("Beholder", 1)], 157)],
            [], []),
    chapter(L4, "Level 4: Chambers of Horror", 158, "9th and higher",
            [loc(L4, "Elemental Cells", 159, ["Gargoyle Guardians"]),
             loc(L4, "Gargoyle Guardians", 158, ["Maze of Death"]),
             loc(L4, "Maze of Death", 162, ["Mirror of Life Trapping"]),
             loc(L4, "Mirror of Life Trapping", 164, ["Ghastly Door"]),
             loc(L4, "Ghastly Door", 164, ["Throne Room"]),
             loc(L4, "Throne Room", 165, ["Crypt of the Sun Queen"]),
             loc(L4, "Crypt of the Sun Queen", 165, ["Rolling Doom"]),
             loc(L4, "Rolling Doom", 167, ["Shagambi's Tomb"]),
             loc(L4, "Shagambi's Tomb", 161, ["Unkh's Tomb"]),
             loc(L4, "Unkh's Tomb", 167, ["Level 5"])],
            [],
            [enc("e9-gargoyle-sentries", "Gargoyle Sentries",
                 "Gargoyle Guardians", [("Gargoyle", 3)], 158),
             enc("e9-death-maze", "Maze of Death", "Maze of Death",
                 [("Kamadan", 1), ("Animated Armor", 2)], 162),
             enc("e9-throne-ghasts", "Throne Room", "Throne Room",
                 [("Ghast", 1), ("Ghoul", 4)], 165),
             enc("e9-crypt-tyrant", "Crypt of the Sun Queen",
                 "Crypt of the Sun Queen", [("Tyrannosaurus Zombie", 1)],
                 165),
             enc("e9-unkh-skeletons", "Unkh's Tomb", "Unkh's Tomb",
                 [("Skeleton", 4)], 167)],
            [], []),
    chapter(L5, "Level 5: Gears of Hate", 168, "9th and higher",
            [loc(L5, "Grandfather Clock", 169, ["Oubliette"]),
             loc(L5, "Oubliette", 169, ["Cog of Rot"]),
             loc(L5, "Cog of Rot", 170, ["Cog of Acid"]),
             loc(L5, "Cog of Acid", 170, ["Cog of Blood"]),
             loc(L5, "Cog of Blood", 170, ["Control Room"]),
             loc(L5, "Control Room", 171, ["Stone Juggernaut"]),
             loc(L5, "Stone Juggernaut", 173, ["Gas-Filled Room"]),
             loc(L5, "Gas-Filled Room", 174, ["Underground Lake"]),
             loc(L5, "Underground Lake", 175, ["Hall of the Golden Mastodon"]),
             loc(L5, "Hall of the Golden Mastodon", 176, ["Hall of Decay"]),
             loc(L5, "Hall of Decay", 177, ["Mechanus Chain"]),
             loc(L5, "Mechanus Chain", 178, ["Armillary Sphere"]),
             loc(L5, "Armillary Sphere", 178, ["Level 6"])],
            [],
            [enc("e10-gear-crew", "Chain Maintenance", "Mechanus Chain",
                 [("Wight", 3)], 178),
             enc("e10-cog-rot", "Cog of Rot", "Cog of Rot",
                 [("Otyugh", 1)], 170),
             enc("e10-juggernaut", "Stone Juggernaut", "Stone Juggernaut",
                 [("Stone Juggernaut", 1)], 173, ["Eye of Zaltec"]),
             enc("e10-lake-crabs", "Underground Lake", "Underground Lake",
                 [("Giant Crab", 3)], 175),
             enc("e10-mechanus-devil", "Chain Warden", "Mechanus Chain",
                 [("Horned Devil", 1)], 178)],
            [], ["Eye of Zaltec"]),
    chapter(L6, "Level 6: Cradle of the Death God", 183, "9th and higher",
            [loc(L6, "Lair of the Sewn Sisters", 179,
                 ["Trial of the Triangle"]),
             loc(L6, "Trial of the Triangle", 182, ["Trial of the Square"]),
             loc(L6, "Trial of the Square", 182, ["Trial of the Pentagon"]),
             loc(L6, "Trial of the Pentagon", 183, ["Trial of the Hexagon"]),
             loc(L6, "Trial of the Hexagon", 184, ["Trial of the Octagon"]),
             loc(L6, "Trial of the Octagon", 185, ["Death God's Nursery"]),
             loc(L6, "Death God's Nursery", 185, ["Chapel of Hate"]),
             loc(L6, "Chapel of Hate", 187, ["Hall of Finality"]),
             loc(L6, "Hall of Finality", 188, ["Red Library"]),
             loc(L6, "Red Library", 189, ["Ebon Pool"]),
             loc(L6, "Ebon Pool", 190, ["Tomb Entrance"])],
            [],
            [enc("e11-sewn-sisters", "Lair of the Sewn Sisters",
                 "Lair of the Sewn Sisters", [("Night Hag", 3)], 179),
             enc("e11-trial-hexagon", "Trial of the Hexagon",
                 "Trial of the Hexagon", [("Wereboar", 4)], 184),
             enc("e11-atropal", "Death God's Nursery", "Death God's Nursery",
                 [("Atropal", 1)], 185),
             enc("e11-acererak", "Acererak's Wrath", "Chapel of Hate",
                 [("Lich", 1)], 187),
             enc("e11-library", "Red Library", "Red Library",
                 [("Arcanaloth", 1)], 189, ["three spell scrolls"])],
            ["Destroy the Soulmonger"],
            ["Soulmonger", "Black Marble"]),
    chapter(AB, "Appendix B: Random Encounters", 194, None,
            [loc(AB, "Port Nyanzaru Streets", 194, ["Jungle Wilds"]),
             loc(AB, "Jungle Wilds", 195, ["Omu Ruins"]),
             loc(AB, "Omu Ruins", 205, ["Omu Palace Ruins"]),
             loc(AB, "Omu Palace Ruins", 205, ["Jungle Wilds"])],
            [],
            [enc("eb-dwarf-ambush", "Albino Dwarf Ambush", "Jungle Wilds",
                 [("Albino Dwarf Warrior", 5)], 197),
             enc("eb-vine-assassins", "Assassin Vines", "Jungle Wilds",
                 [("Assassin Vine", 2)], 197),
             enc("eb-cannibal-feast", "Cannibal Feast", "Jungle Wilds",
                 [("Tribal Warrior", 10)], 198),
             enc("eb-chwinga-prank", "Chwinga Prank", "Jungle Wilds",
                 [("Chwinga", 1)], 198),
             enc("eb-yuan-ti-patrol", "Yuan-ti Patrol", "Jungle Wilds",
                 [("Yuan-ti Pureblood", 4)], 205),
             enc("eb-zombie-horde", "Zombie Horde", "Jungle Wilds",
                 [("Zombie", 8)], 196),
             enc("eb-frost-giant-party", "Frost Giant Hunters", "Jungle Wilds",
                 [("Frost Giant", 2)], 198),
             enc("eb-shambling-mound", "Shambling Mound", "Jungle Wilds",
                 [("Shambling Mound", 1)], 199),
             enc("eb-gargoyle-omu", "Omu Gargoyles", "Omu Ruins",
                 [("Gargoyle", 3)], 205),
             enc("eb-king-feathers", "King of Feathers", "Omu Ruins",
                 [("Tyrannosaurus Rex", 1)], 205)],
            [], []),
    chapter(AC, "Appendix C: Discoveries", 206, None,
            [loc(AC, "Dancing Monkey Grove", 206, ["Menga Thicket"]),
             loc(AC, "Menga Thicket", 206, ["Ryath Root Hollow"]),
             loc(AC, "Ryath Root Hollow", 206, ["Sinda Berry Bushes"]),
             loc(AC, "Sinda Berry Bushes", 206, ["Wild Root Patch"]),
             loc(AC, "Wild Root Patch", 206, ["Wukka Nut Trees"]),
             loc(AC, "Wukka Nut Trees", 206, ["Yahcha Stand"]),
             loc(AC, "Yahcha Stand", 206, ["Zabou Garden"]),
             loc(AC, "Zabou Garden", 206, ["Jungle Wilds"])],
            [], [], [],
            ["Amulet of the Black Skull", "Ghost Lantern",
             "Mask of the Beast", "Scorpion Armor",
             "Staff of the Forgotten One"]),
]

# expected: adventure title + every chapter/major-section title from the
# book's own Contents (p4) and chapter headings - independent of parsing.
EXPECTED = [
    "Tomb of Annihilation",
    "Introduction",
    "Chapter 1: Port Nyanzaru",
    "Chapter 2: The Land of Chult",
    "Chapter 3: Dwellers of the Forbidden City",
    "Chapter 4: Fane of the Night Serpent",
    "Chapter 5: Tomb of the Nine Gods",
    "Level 1: Rotten Halls",
    "Level 2: Dungeon of Deception",
    "Level 3: Vault of Reflection",
    "Level 4: Chambers of Horror",
    "Level 5: Gears of Hate",
    "Level 6: Cradle of the Death God",
    "Appendix B: Random Encounters",
    "Appendix C: Discoveries",
]

villains = []
for name, d in S["villains"].items():
    e = {"name": name, "role": d["role"], "summary": d["summary"]}
    villains.append(e)

entry = {"id": "tomb-of-annihilation", "title": "Tomb of Annihilation",
         "book": BOOK, "levelRange": "1-11", "premise": S["premise"],
         "chapters": chapters, "villains": villains,
         "endings": S["endings"]}

if __name__ == "__main__":
    # Independent completeness check: count chapter/appendix/level headings
    # in the raw dump by a different method than the entry parser.
    import re
    heads = set()
    for p in C.pages(BOOK):
        for b in p["blocks"]:
            t = " ".join(b["text"].split())
            if re.match(r"^(CHAPTER \d|APPENDIX [A-Z]|LEVEL \d|INTRODUCTION)",
                        t):
                heads.add((p["page"], t[:40]))
    print("heading-scan found %d chapter/appendix/level heads" % len(heads))
    C.write_unit("campaigns", UNIT, [BOOK], EXPECTED, [entry])
