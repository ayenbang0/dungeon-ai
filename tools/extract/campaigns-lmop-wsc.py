"""Campaigns: Lost Mine of Phandelver + The Wild Sheep Chase.

Reads raw/<book>/pages via common.py, merges own-words prose from
summaries/campaigns-lmop-wsc.json, and writes data/campaigns/campaigns-lmop-wsc.json.
All mechanics (creature counts, coins, gems, items, pages) are set below, each checked
against the book text (2026-12-06 re-verification; pages are 1-based PDF pages, see
notes/campaigns-lmop-wsc.md). Free prose lives in the summaries file.

Encounter `page` = the page that states the encounter's creatures and numbers.
Monster names are stat-block names the engine's monster catalog can look up.
Creatures given only as a dice roll (random tables) are kept in location/summary text,
never as a `count`.
"""
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
from tools.extract import common as C  # noqa: E402

UNIT = "campaigns-lmop-wsc"
BOOKS = ["lost-mine-of-phandelver", "the-wild-sheep-chase-v2"]
LMOP, WSC = BOOKS
S = C.load_summaries(UNIT)


def npc(name):
    d = S["npcs"][name]
    e = {"name": name, "role": d["role"], "location": d["location"], "summary": d["summary"]}
    if d.get("stat"):
        e["monsterStatBlock"] = d["stat"]
    return e


def loc(ch, name, page, exits=()):
    return {"name": name, "summary": S["locations"][ch + "::" + name],
            "exits": list(exits), "page": page}


def enc(eid, title, location, monsters, page, treasure=()):
    return {"id": eid, "title": title, "location": location,
            "monsters": [{"name": n, "count": c} for n, c in monsters],
            "summary": S["encounters"][eid], "treasure": list(treasure), "page": page}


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


def chapter(cid, title, page, level, locations, npcs, encounters, quests, items):
    ch = S["chapters"][cid]
    return {"id": cid, "title": title, "levelRange": level, "summary": ch["summary"],
            "plotBeats": ch["plotBeats"], "locations": locations,
            "npcs": [npc(n) for n in npcs], "encounters": encounters,
            "quests": [quest(cid, q) for q in quests],
            "keyItems": [item(cid, k) for k in items], "page": page}


# ------------------------------------------------------------------ Part 1
P1 = "p1-goblin-arrows"
H = "Cragmaw Hideout — "
p1 = chapter(P1, "Part 1: Goblin Arrows", 6, "1-2",
    [loc(P1, "Triboar Trail Ambush Site", 6, ["Goblin Trail"]),
     loc(P1, "Goblin Trail", 7, [H + "Cave Mouth"]),
     loc(P1, H + "Cave Mouth", 8, [H + "Goblin Blind", H + "Kennel", H + "Steep Passage"]),
     loc(P1, H + "Goblin Blind", 8, [H + "Cave Mouth"]),
     loc(P1, H + "Kennel", 8, [H + "Cave Mouth", H + "Klarg's Cave"]),
     loc(P1, H + "Steep Passage", 9, [H + "Cave Mouth", H + "Overpass"]),
     loc(P1, H + "Overpass", 10, [H + "Steep Passage", H + "Twin Pools Cave"]),
     loc(P1, H + "Goblin Den", 10, []),
     loc(P1, H + "Twin Pools Cave", 11, [H + "Klarg's Cave"]),
     loc(P1, H + "Klarg's Cave", 12, [H + "Twin Pools Cave", H + "Kennel"])],
    ["Gundren Rockseeker", "Sildar Hallwinter", "Klarg", "Yeemik", "Ripper"],
    [enc("e-ambush", "Goblin Ambush", "Triboar Trail Ambush Site", [("Goblin", 4)], 6),
     enc("e-blind", "Goblin Blind", H + "Goblin Blind", [("Goblin", 2)], 8),
     enc("e-kennel", "Kennel", H + "Kennel", [("Wolf", 3)], 8),
     enc("e-overpass", "Overpass", H + "Overpass", [("Goblin", 1)], 10),
     enc("e-den", "Goblin Den", H + "Goblin Den", [("Goblin", 6)], 10,
         ["Yeemik's pouch: three gold teeth (1 gp each) and 15 sp"]),
     enc("e-pools", "Twin Pools Cave", H + "Twin Pools Cave", [("Goblin", 3)], 11),
     enc("e-klarg", "Klarg's Cave", H + "Klarg's Cave",
         [("Bugbear", 1), ("Wolf", 1), ("Goblin", 2)], 12,
         ["600 cp", "110 sp", "2 potions of healing",
          "jade frog statuette with tiny golden eyes (40 gp)",
          "stolen Lionshield Coster provisions (50 gp reward from Linene)"])],
    ["Meet Me in Phandalin", "Escort Sildar to Phandalin"],
    ["Gundren's Map"])

# ------------------------------------------------------------------ Part 2
P2 = "p2-phandalin"
R = "Redbrand Hideout — "
p2 = chapter(P2, "Part 2: Phandalin", 14, "2-3",
    [loc(P2, "Phandalin", 14),
     loc(P2, "Stonehill Inn", 15),
     loc(P2, "Barthen's Provisions", 16),
     loc(P2, "Edermath Orchard", 16),
     loc(P2, "Lionshield Coster", 16),
     loc(P2, "Phandalin Miner's Exchange", 17),
     loc(P2, "Alderleaf Farm", 18),
     loc(P2, "Shrine of Luck", 18),
     loc(P2, "The Sleeping Giant", 18),
     loc(P2, "Townmaster's Hall", 18),
     loc(P2, "Tresendar Manor", 19, [R + "Cellar"]),
     loc(P2, R + "Cellar", 20, [R + "Barracks", R + "Trapped Hall"]),
     loc(P2, R + "Barracks", 20, [R + "Cellar"]),
     loc(P2, R + "Trapped Hall", 21, [R + "Cellar", R + "Tresendar Crypts"]),
     loc(P2, R + "Tresendar Crypts", 22, [R + "Slave Pens", R + "Armory"]),
     loc(P2, R + "Slave Pens", 22, [R + "Tresendar Crypts"]),
     loc(P2, R + "Armory", 22, [R + "Tresendar Crypts", R + "Storeroom and Work Area"]),
     loc(P2, R + "Storeroom and Work Area", 22,
         [R + "Armory", R + "Crevasse", R + "Glasstaff's Quarters"]),
     loc(P2, R + "Crevasse", 23, [R + "Storeroom and Work Area", R + "Cellar"]),
     loc(P2, R + "Guard Barracks", 24, []),
     loc(P2, R + "Common Room", 24, []),
     loc(P2, R + "Wizard's Workshop", 25, [R + "Glasstaff's Quarters"]),
     loc(P2, R + "Glasstaff's Quarters", 25, [R + "Wizard's Workshop", R + "Storeroom and Work Area"])],
    ["Toblen Stonehill", "Trilena", "Pip", "Narth", "Elsa", "Lanar", "Freda", "Elmar Barthen",
     "Ander and Thistle", "Daran Edermath", "Linene Graywind", "Halia Thornton",
     "Qelline Alderleaf", "Carp Alderleaf", "Sister Garaele", "Harbin Wester", "Grista",
     "Sildar Hallwinter", "Mirna Dendrar", "Nars Dendrar", "Nilsa Dendrar", "Mosk", "Droop",
     "Iarno Albrek", "Nothic"],
    [enc("e-ruffians", "Redbrand Ruffians", "The Sleeping Giant", [("Redbrand Ruffian", 4)], 19),
     enc("e-barracks", "Redbrand Barracks", R + "Barracks", [("Redbrand Ruffian", 3)], 21,
         ["pouch: 16 sp and 7 gp", "pouch: 12 sp and 5 gp", "pouch: 15 ep and two garnets (10 gp each)"]),
     enc("e-crypts", "Tresendar Crypts", R + "Tresendar Crypts", [("Skeleton", 3)], 22,
         ["3 platinum signet rings (50 gp each), one in each sarcophagus"]),
     enc("e-pens", "Slave Pens", R + "Slave Pens", [("Redbrand Ruffian", 2)], 22),
     enc("e-crevasse", "Crevasse", R + "Crevasse", [("Nothic", 1)], 23,
         ["160 sp", "120 gp", "5 malachite gems (15 gp each)", "2 potions of healing",
          "scroll of augury", "Talon (+1 longsword)"]),
     enc("e-guard-barracks", "Guard Barracks", R + "Guard Barracks",
         [("Bugbear", 3), ("Goblin", 1)], 24,
         ["Mosk's belt pouch: 33 sp", "Mosk's jeweled black leather eye patch (50 gp)",
          "Mosk's iron key to every door in the hideout"]),
     enc("e-common", "Common Room", R + "Common Room", [("Redbrand Ruffian", 4)], 25,
         ["75 cp", "55 sp", "22 ep", "15 gp", "gold earring with a tiny ruby (30 gp)"]),
     enc("e-glasstaff", "Glasstaff's Quarters", R + "Glasstaff's Quarters",
         [("Evil Mage", 1)], 25,
         ["180 sp", "130 gp", "5 carnelians (10 gp each)", "2 peridots (15 gp each)",
          "pearl (100 gp)", "scroll of charm person", "scroll of fireball",
          "staff of defense", "Black Spider's letter"])],
    ["Recover the Lionshield Goods", "Old Owl Trouble", "Halia's Job Offer",
     "The Banshee's Bargain", "Reidoth the Druid", "Orc Trouble", "Finding Cragmaw Castle",
     "Finding Iarno", "Mirna's Heirloom"],
    ["Black Spider's Letter", "Talon", "Staff of Defense", "Iarno's Getaway Satchel",
     "Urmon's Journal"])

# ------------------------------------------------------------------ Part 3
P3 = "p3-spiders-web"
T = "Thundertree — "
K = "Cragmaw Castle — "
p3 = chapter(P3, "Part 3: The Spider's Web", 27, "3-4",
    [loc(P3, "Triboar Trail", 27),
     loc(P3, "Agatha's Lair", 28),
     loc(P3, "Old Owl Well", 29),
     loc(P3, "Thundertree", 30),
     loc(P3, T + "Westernmost Cottage", 30, [T + "Blighted Cottages"]),
     loc(P3, T + "Blighted Cottages", 30, [T + "Westernmost Cottage"]),
     loc(P3, T + "The Brown Horse", 30),
     loc(P3, T + "Druid's Watch", 31),
     loc(P3, T + "Blighted Farmhouse", 32, [T + "Ruined Store"]),
     loc(P3, T + "Ruined Store", 32, [T + "Blighted Farmhouse", T + "Dragon's Tower"]),
     loc(P3, T + "Dragon's Tower", 32),
     loc(P3, T + "Old Smithy", 33),
     loc(P3, T + "Herbalist's Shop", 33),
     loc(P3, T + "Town Square", 34),
     loc(P3, T + "Old Garrison", 34, [T + "Town Square"]),
     loc(P3, T + "Weaver's Cottage", 34, [T + "Cultists' Farmhouse"]),
     loc(P3, T + "Cultists' Farmhouse", 34, [T + "Weaver's Cottage"]),
     loc(P3, "Wyvern Tor — Orc Camp", 35),
     loc(P3, "Cragmaw Castle", 35, [K + "Castle Entrance", K + "Postern Gate", K + "Ruined Tower"]),
     loc(P3, K + "Castle Entrance", 36, [K + "Trapped Hall"]),
     loc(P3, K + "Trapped Hall", 36, [K + "Castle Entrance", K + "Archer Posts", K + "Ruined Barracks",
                                      K + "Hobgoblin Barracks", K + "Dark Hall"]),
     loc(P3, K + "Archer Posts", 36, [K + "Trapped Hall"]),
     loc(P3, K + "Ruined Barracks", 37, [K + "Trapped Hall"]),
     loc(P3, K + "Storeroom", 37),
     loc(P3, K + "Hobgoblin Barracks", 37, [K + "Trapped Hall"]),
     loc(P3, K + "Banquet Hall", 38),
     loc(P3, K + "Dark Hall", 38, [K + "Trapped Hall", K + "Goblin Shrine"]),
     loc(P3, K + "Goblin Shrine", 39, [K + "Dark Hall"]),
     loc(P3, K + "Postern Gate", 39),
     loc(P3, K + "Ruined Tower", 39),
     loc(P3, K + "Guard Barracks", 39, [K + "King's Quarters"]),
     loc(P3, K + "Owlbear Tower", 40),
     loc(P3, K + "King's Quarters", 40, [K + "Guard Barracks"])],
    ["Agatha", "Hamun Kost", "Reidoth", "Favric", "Brughor Axe-Biter", "Gog", "King Grol",
     "Snarl", "Vyerith", "Yegg", "Lhupo", "Targor Bloodsword", "Gundren Rockseeker"],
    [enc("e-owl-well", "Old Owl Well", "Old Owl Well", [("Evil Mage", 1), ("Zombie", 12)], 29,
         ["35 sp", "20 ep", "20 gp", "5 pp", "pearl (100 gp)", "potion of healing",
          "scroll of darkness in a bone tube", "tiny jeweled box (25 gp)",
          "ring of protection (in the jeweled box)"]),
     enc("e-thundertree-1", "Westernmost Cottage", T + "Westernmost Cottage", [("Twig Blight", 2)], 30),
     enc("e-thundertree-2", "Blighted Cottages", T + "Blighted Cottages", [("Twig Blight", 6)], 30,
         ["hidden merchant's chest: 700 cp, 160 sp and 90 gp"]),
     enc("e-brown-horse", "The Brown Horse", T + "The Brown Horse", [("Zombie", 4)], 31),
     enc("e-farmhouse", "Blighted Farmhouse", T + "Blighted Farmhouse", [("Twig Blight", 8)], 32),
     enc("e-spiders", "Ruined Store", T + "Ruined Store", [("Giant Spider", 2)], 32,
         ["studded leather armor", "shortsword", "potion of healing", "23 gp", "35 sp"]),
     enc("e-venomfang", "Dragon's Tower", T + "Dragon's Tower", [("Young Green Dragon", 1)], 33,
         ["800 sp", "150 gp", "4 silver goblets set with moonstones (60 gp each)",
          "scroll of misty step", "scroll of lightning bolt", "Hew (+1 battleaxe)"]),
     enc("e-smithy", "Old Smithy", T + "Old Smithy", [("Zombie", 2)], 33),
     enc("e-garrison", "Old Garrison", T + "Old Garrison", [("Zombie", 5)], 34),
     enc("e-weaver", "Weaver's Cottage", T + "Weaver's Cottage", [("Twig Blight", 6)], 34),
     enc("e-cultists", "Dragon Cultists", T + "Cultists' Farmhouse", [("Cultist", 6)], 35,
         ["coffer of tribute: 3 diamonds (100 gp each)", "potion of flying (Favric)"]),
     enc("e-wyvern", "Orc Camp at Wyvern Tor", "Wyvern Tor — Orc Camp", [("Orc", 8), ("Ogre", 1)], 35,
         ["750 cp", "180 sp", "62 ep", "30 gp", "3 vials of perfume (10 gp each)"]),
     enc("e-castle-archers", "Archer Posts", K + "Archer Posts", [("Goblin", 4)], 36),
     enc("e-castle-barracks", "Ruined Barracks", K + "Ruined Barracks", [("Goblin", 3)], 37),
     enc("e-castle-hobgoblins", "Hobgoblin Barracks", K + "Hobgoblin Barracks", [("Hobgoblin", 4)], 38,
         ["5 spears", "4 longswords", "3 morningstars", "2 greatswords",
          "feather-engraved quarterstaff (10 gp)"]),
     enc("e-castle-banquet", "Banquet Hall", K + "Banquet Hall", [("Goblin", 8)], 38),
     enc("e-castle-grick", "Dark Hall", K + "Dark Hall", [("Grick", 1)], 38,
         ["gold sun elf statuette (100 gp; one augury question)"]),
     enc("e-castle-shrine", "Goblin Shrine", K + "Goblin Shrine", [("Goblin", 3)], 39,
         ["golden chalice (150 gp)", "golden knife (60 gp)", "golden censer (120 gp)"]),
     enc("e-castle-guard", "Guard Barracks", K + "Guard Barracks", [("Hobgoblin", 2)], 40),
     enc("e-castle-owlbear", "Owlbear Tower", K + "Owlbear Tower", [("Owlbear", 1)], 40,
         ["90 ep", "120 gp", "potion of healing", "scroll of silence", "scroll of revivify"]),
     enc("e-castle-king", "King's Quarters", K + "King's Quarters",
         [("Bugbear", 1), ("Wolf", 1), ("Doppelganger", 1)], 40,
         ["220 sp", "160 ep", "3 potions of healing", "Gundren's map to Wave Echo Cave"]),
     enc("e-warband", "Returning War Band", "Cragmaw Castle", [("Hobgoblin", 4), ("Wolf", 2)], 41)],
    ["Hamun Kost's Requests", "Chase Off the Dragon", "Rescue Gundren"],
    ["Jeweled Silver Comb", "Ring of Protection", "Hew", "Emerald Necklace", "Sun Elf Statuette"])

# ------------------------------------------------------------------ Part 4
P4 = "p4-wave-echo-cave"
V = "Wave Echo Cave — "
p4 = chapter(P4, "Part 4: Wave Echo Cave", 42, "4-5",
    [loc(P4, V + "Cave Entrance", 44, [V + "Mine Tunnels", V + "Old Entrance"]),
     loc(P4, V + "Mine Tunnels", 44, [V + "Cave Entrance"]),
     loc(P4, V + "Old Entrance", 44, [V + "Cave Entrance"]),
     loc(P4, V + "Old Guardroom", 44),
     loc(P4, V + "Assayers' Office", 44),
     loc(P4, V + "South Barracks", 45),
     loc(P4, V + "Ruined Storeroom", 45),
     loc(P4, V + "Fungi Cavern", 45),
     loc(P4, V + "Great Cavern", 46),
     loc(P4, V + "Dark Pool", 46, [V + "Collapsed Cavern"]),
     loc(P4, V + "North Barracks", 46),
     loc(P4, V + "Smelter Cavern", 46),
     loc(P4, V + "Starry Cavern", 47, [V + "Wizards' Quarters", V + "Forge of Spells"]),
     loc(P4, V + "Wizards' Quarters", 47, [V + "Starry Cavern"]),
     loc(P4, V + "Forge of Spells", 48, [V + "Starry Cavern"]),
     loc(P4, V + "Booming Cavern", 48),
     loc(P4, V + "Old Streambed", 49, [V + "Collapsed Cavern", V + "Booming Cavern"]),
     loc(P4, V + "Collapsed Cavern", 49, [V + "Dark Pool"]),
     loc(P4, V + "Temple of Dumathoin", 49, [V + "Priests' Quarters"]),
     loc(P4, V + "Priests' Quarters", 50, [V + "Temple of Dumathoin"])],
    ["Tharden Rockseeker", "Mormesk", "Vhalak", "Nundro Rockseeker", "Gundren Rockseeker"],
    [enc("e-wec-jelly", "Mine Tunnels", V + "Mine Tunnels", [("Ochre Jelly", 1)], 44),
     enc("e-wec-entry", "Old Entrance", V + "Old Entrance", [("Stirge", 10)], 44),
     enc("e-wec-guardroom", "Old Guardroom", V + "Old Guardroom", [("Skeleton", 9)], 44),
     enc("e-wec-barracks", "South Barracks", V + "South Barracks", [("Ghoul", 3)], 45),
     enc("e-wec-great", "Great Cavern", V + "Great Cavern", [("Ghoul", 7)], 46),
     enc("e-wec-north", "North Barracks", V + "North Barracks", [("Bugbear", 5)], 46,
         ["15 cp", "13 ep", "potion of vitality"]),
     enc("e-wec-smelter", "Smelter Cavern", V + "Smelter Cavern",
         [("Zombie", 8), ("Flameskull", 1)], 46),
     enc("e-wec-wraith", "Wizards' Quarters", V + "Wizards' Quarters", [("Mormesk the Wraith", 1)], 47,
         ["1,100 cp", "160 sp", "50 ep", "3 diamonds (100 gp each)",
          "wooden pipe with platinum filigree (150 gp)", "book with a hidden map in its cover"]),
     enc("e-wec-forge", "Forge of Spells", V + "Forge of Spells", [("Spectator", 1)], 48,
         ["Lightbringer (+1 mace)", "Dragonguard (+1 breastplate)"]),
     enc("e-wec-collapsed", "Collapsed Cavern", V + "Collapsed Cavern",
         [("Bugbear", 3), ("Doppelganger", 1)], 49, ["gauntlets of ogre power (buried in the rift)"]),
     enc("e-wec-temple", "Temple of Dumathoin", V + "Temple of Dumathoin",
         [("Nezznar the Black Spider", 1), ("Giant Spider", 4)], 49,
         ["potion of healing", "spider staff", "anvil-headed iron key", "190 ep", "130 gp", "15 pp",
          "9 small gemstones (10 gp each)", "hammered electrum dwarven ale mug (100 gp)"])],
    ["Rescue Nundro", "Stop the Black Spider"],
    ["Boots of Striding and Springing", "Wand of Magic Missiles", "Lightbringer", "Dragonguard",
     "Gauntlets of Ogre Power", "Spider Staff", "Anvil Key"])

# ------------------------------------------------------------------ The Wild Sheep Chase
W1, W2, W3, W4, W5, W6, W7 = ("wsc-baaad-news", "wsc-shepherds-crooks", "wsc-after-dust",
                              "wsc-house-woods", "wsc-ewe-clever", "wsc-big-choices", "wsc-not-like-this")
NT = "Noke's Tower — "
w1 = chapter(W1, "Baaaa-d News", 2, "4-5", [loc(W1, "Town Resting Place", 2)],
             ["Finethir Shinebright"], [], [], ["Scroll of Speak with Animals (Modified)"])
w2 = chapter(W2, "Shepherds, Crooks", 2, "4-5", [loc(W2, "Town Street or Inn", 2)],
             ["Guz", "Finethir Shinebright"],
             [enc("w-guz", "Noke's Goons", "Town Street or Inn",
                  [("Guz", 1), ("Wolf", 3), ("Brown Bear", 1)], 2)], [], [])
w3 = chapter(W3, "After the Dust Settles", 3, "4-5", [loc(W3, "Town Street or Inn", 3)],
             ["Finethir Shinebright", "Guz"], [], ["Restore Shinebright"], [])
w4 = chapter(W4, "The House in the Woods", 4, "4-5",
             [loc(W4, "Path to Noke's Tower", 4, [NT + "Garden Platform"]),
              loc(W4, NT + "Garden Platform", 4, ["Path to Noke's Tower", NT + "Central Platform"]),
              loc(W4, NT + "Central Platform", 4, [NT + "Garden Platform", NT + "Bedroom Platform"]),
              loc(W4, NT + "Bedroom Platform", 5, [NT + "Central Platform"]),
              loc(W4, NT + "Huts and Outhouse", 4)],
             ["Ahmed Noke", "Finethir Shinebright"],
             [enc("w-lawn", "Battle at the Tree House", NT + "Garden Platform",
                  [("Ape", 3), ("Brown Bear", 1), ("Ahmed Noke", 1)], 4),
              enc("w-bed-dragon", "The Bed Dragon", NT + "Central Platform",
                  [("Ahmed Noke", 1), ("Bed Dragon Wyrmling", 1)], 5),
              enc("w-mouther", "Noke's Last Polymorph", NT + "Central Platform",
                  [("Gibbering Mouther", 1)], 5)],
             [], [])
w5 = chapter(W5, "Ewe are Very Clever...", 5, "4-5", [loc(W5, "Away from the Tower", 5)],
             ["Ahmed Noke"],
             [enc("w-lure", "Noke Lured Out", "Away from the Tower",
                  [("Ahmed Noke", 1), ("Bed Dragon Wyrmling", 1)], 5)], [], [])
w6 = chapter(W6, "Big Choices", 6, "4-5", [loc(W6, NT + "Central Platform", 6)],
             ["Finethir Shinebright"],
             [enc("w-backfire", "Wand Backfire", NT + "Central Platform", [("Gibbering Mouther", 1)], 6)],
             [], ["Modified Wand of True Polymorph"])
w7 = chapter(W7, "Not Like This...", 6, "4-5", [loc(W7, "Noke's Tower", 6)],
             ["Ahmed Noke"], [], [], [])


def villains(names):
    out = []
    for n in names:
        d = S["villains"][n]
        e = {"name": n, "role": d["role"], "location": d["location"], "summary": d["summary"]}
        if d.get("stat"):
            e["monsterStatBlock"] = d["stat"]
        out.append(e)
    return out


lmop = {"id": "lost-mine-of-phandelver", "title": "Lost Mine of Phandelver",
        "book": LMOP, "levelRange": "1-5",
        "premise": S["premise"]["lmop"], "chapters": [p1, p2, p3, p4],
        "villains": villains(["Nezznar the Black Spider", "Iarno Albrek", "King Grol",
                              "Klarg", "Venomfang"]),
        "endings": S["endings"]["lmop"]}
wsc = {"id": "the-wild-sheep-chase", "title": "The Wild Sheep Chase",
       "book": WSC, "levelRange": "4-5",
       "premise": S["premise"]["wsc"], "chapters": [w1, w2, w3, w4, w5, w6, w7],
       "villains": villains(["Ahmed Noke"]), "endings": S["endings"]["wsc"]}

# expected: LMoP contents page (PDF p1) part titles; WSC has no contents page, so its scene
# headings are located independently in the raw text by check().
EXPECTED = ["Lost Mine of Phandelver", "Part 1: Goblin Arrows", "Part 2: Phandalin",
            "Part 3: The Spider's Web", "Part 4: Wave Echo Cave",
            "The Wild Sheep Chase", "Baaaa-d News", "Shepherds, Crooks",
            "After the Dust Settles", "The House in the Woods", "Ewe are Very Clever...",
            "Big Choices", "Not Like This..."]


def check():
    """Independent cross-checks against the raw text; raises on mismatch."""
    for title in EXPECTED[7:]:
        rx = re.escape(title.rstrip(".")).replace(r"\ ", r"\s+")
        assert C.find_pages(WSC, rx), "WSC heading not found: " + title
    # every encounter page must mention at least one of its creatures (in the book's words)
    alias = {"Evil Mage": "mage", "Redbrand Ruffian": "ruffian", "Mormesk the Wraith": "wraith",
             "Nezznar the Black Spider": "nezznar", "Young Green Dragon": "dragon",
             "Bed Dragon Wyrmling": "wyrmling", "Gibbering Mouther": "mouther",
             "Twig Blight": "blight", "Zombie": "zombie", "Giant Spider": "spider"}
    for camp, book in ((lmop, LMOP), (wsc, WSC)):
        text = {p["page"]: "\n".join(b["text"] for b in p["blocks"]).lower() for p in C.pages(book)}
        for ch in camp["chapters"]:
            for e in ch["encounters"]:
                words = [alias.get(m["name"], m["name"]).lower() for m in e["monsters"]]
                assert any(w in text[e["page"]] for w in words), (e["id"], e["page"], words)


if __name__ == "__main__":
    check()
    C.write_unit("campaigns", UNIT, BOOKS, EXPECTED, [lmop, wsc])
