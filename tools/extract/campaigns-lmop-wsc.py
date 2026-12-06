"""Campaigns: Lost Mine of Phandelver + The Wild Sheep Chase.

Reads raw/<book>/pages via common.py, merges authored prose from
summaries/campaigns-lmop-wsc.json, and writes data/campaigns/campaigns-lmop-wsc.json.
All mechanics (counts, coins, DCs, pages) are hardcoded below from the raw text;
all free prose lives in the summaries file (paraphrase rule).
"""
from tools.extract import common as C

UNIT = "campaigns-lmop-wsc"
BOOKS = ["lost-mine-of-phandelver", "the-wild-sheep-chase-v2"]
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


P1 = "p1-goblin-arrows"
p1 = chapter(P1, "Part 1: Goblin Arrows", 6, "1-2",
    [loc(P1, "Triboar Trail Ambush Site", 6, ["Cragmaw Trail"]),
     loc(P1, "Cragmaw Trail", 6, ["Cragmaw Hideout — Cave Mouth"]),
     loc(P1, "Cragmaw Hideout — Cave Mouth", 8, ["Cragmaw Hideout — Goblin Den", "Cragmaw Hideout — Twin Pools Cave"]),
     loc(P1, "Cragmaw Hideout — Goblin Den", 10, ["Cragmaw Hideout — Twin Pools Cave"]),
     loc(P1, "Cragmaw Hideout — Twin Pools Cave", 11, ["Cragmaw Hideout — Klarg's Cave"]),
     loc(P1, "Cragmaw Hideout — Klarg's Cave", 12, [])],
    ["Gundren Rockseeker", "Sildar Hallwinter", "Klarg", "Yeemik", "Droop", "Ripper"],
    [enc("e-ambush", "Goblin Ambush", "Triboar Trail Ambush Site", [("Goblin", 4)], 6,
         ["empty leather map case (map gone)"]),
     enc("e-blind", "Goblin Blind", "Cragmaw Hideout — Cave Mouth", [("Goblin", 2)], 8),
     enc("e-kennel", "Kennel Wolves", "Cragmaw Hideout — Cave Mouth", [("Wolf", 3)], 8),
     enc("e-overpass", "Overpass Sentry", "Cragmaw Hideout — Cave Mouth", [("Goblin", 1)], 10),
     enc("e-den", "Goblin Den", "Cragmaw Hideout — Goblin Den", [("Goblin", 6)], 10),
     enc("e-pools", "Twin Pools Cave", "Cragmaw Hideout — Twin Pools Cave", [("Goblin", 3)], 11),
     enc("e-klarg", "Klarg's Cave", "Cragmaw Hideout — Klarg's Cave",
         [("Bugbear", 1), ("Wolf", 1), ("Goblin", 2)], 12,
         ["600 cp", "110 sp", "2 potions of healing", "jade frog statuette (40 gp)",
          "stolen Lionshield goods"])],
    ["Deliver the Supplies", "Rescue Gundren and Sildar", "Clear the Hideout"],
    ["Gundren's Map"])

P2 = "p2-phandalin"
p2 = chapter(P2, "Part 2: Phandalin", 14, "2-3",
    [loc(P2, "Stonehill Inn", 16, ["Barthen's Provisions", "Townmaster's Hall"]),
     loc(P2, "Barthen's Provisions", 16, ["Stonehill Inn", "Lionshield Coster"]),
     loc(P2, "Edermath Orchard", 17, ["Stonehill Inn"]),
     loc(P2, "Lionshield Coster", 17, ["Barthen's Provisions"]),
     loc(P2, "Phandalin Miner's Exchange", 17, ["Townmaster's Hall"]),
     loc(P2, "Alderleaf Farm", 18, ["Stonehill Inn"]),
     loc(P2, "Shrine of Luck", 18, ["Stonehill Inn"]),
     loc(P2, "Townmaster's Hall", 18, ["Stonehill Inn"]),
     loc(P2, "Sleeping Giant", 19, ["Tresendar Manor Ruins"]),
     loc(P2, "Tresendar Manor Ruins", 20, ["Redbrand Hideout — Cellar"]),
     loc(P2, "Redbrand Hideout — Cellar", 20, ["Redbrand Hideout — Barracks", "Redbrand Hideout — Tresendar Crypts"]),
     loc(P2, "Redbrand Hideout — Barracks", 21, ["Redbrand Hideout — Slave Pens"]),
     loc(P2, "Redbrand Hideout — Tresendar Crypts", 22, ["Redbrand Hideout — Slave Pens"]),
     loc(P2, "Redbrand Hideout — Slave Pens", 22, ["Redbrand Hideout — Crevasse"]),
     loc(P2, "Redbrand Hideout — Crevasse", 23, ["Redbrand Hideout — Bugbear Barracks", "Redbrand Hideout — Common Room"]),
     loc(P2, "Redbrand Hideout — Bugbear Barracks", 24, ["Redbrand Hideout — Common Room"]),
     loc(P2, "Redbrand Hideout — Common Room", 24, ["Redbrand Hideout — Glasstaff's Quarters"]),
     loc(P2, "Redbrand Hideout — Glasstaff's Quarters", 25, [])],
    ["Toblen Stonehill", "Elsa", "Narth", "Lanar", "Trilena", "Pip", "Freda", "Elmar Barthen",
     "Ander and Thistle", "Daran Edermath", "Linene Graywind", "Halia Thornton",
     "Qelline Alderleaf", "Carp Alderleaf", "Sister Garaele", "Harbin Wester",
     "Iarno Albrek", "Grista", "Mirna Dendrar", "Nars Dendrar", "Nilsa Dendrar",
     "Thel Dendrar", "Mosk", "Droop"],
    [enc("e-sleeping-giant", "Sleeping Giant Ruffians", "Sleeping Giant",
         [("Redbrand Ruffian", 4)], 19),
     enc("e-barracks", "Redbrand Barracks", "Redbrand Hideout — Barracks",
         [("Redbrand Ruffian", 3)], 21),
     enc("e-crypts", "Tresendar Crypts", "Redbrand Hideout — Tresendar Crypts",
         [("Skeleton", 3)], 22, ["3 platinum signet rings (50 gp each)"]),
     enc("e-pens", "Slave Pens", "Redbrand Hideout — Slave Pens",
         [("Redbrand Ruffian", 2)], 22),
     enc("e-crevasse", "The Nothic's Crevasse", "Redbrand Hideout — Crevasse",
         [("Nothic", 1)], 23,
         ["160 sp", "120 gp", "5 malachite gems (15 gp each)", "2 potions of healing",
          "scroll of augury", "Talon (+1 longsword)"]),
     enc("e-guard-barracks", "Bugbear Barracks", "Redbrand Hideout — Bugbear Barracks",
         [("Bugbear", 3), ("Goblin", 1)], 24,
         ["belt pouch with 33 sp", "jeweled eye patch (50 gp)", "iron key to slave pen"]),
     enc("e-common", "Common Room", "Redbrand Hideout — Common Room",
         [("Redbrand Ruffian", 4)], 24,
         ["75 cp", "55 sp", "22 ep", "15 gp", "gold earring with tiny ruby (30 gp)"]),
     enc("e-glasstaff", "Glasstaff's Quarters", "Redbrand Hideout — Glasstaff's Quarters",
         [("Evil Mage", 1)], 25,
         ["180 sp", "130 gp", "5 carnelians (10 gp each)", "2 peridots (15 gp each)",
          "pearl (100 gp)", "scroll of charm person", "scroll of fireball", "staff of defense"])],
    ["Find Iarno Albrek", "Find Cragmaw Castle", "Deal with the Redbrands", "Old Owl Trouble",
     "Halia's Job", "The Banshee's Bargain", "Reidoth the Druid", "Mirna's Heirloom"],
    ["Spider's Orders", "Talon", "Staff of Defense", "Scroll of Fireball"])

P3 = "p3-spiders-web"
p3 = chapter(P3, "Part 3: The Spider's Web", 27, "3-4",
    [loc(P3, "Agatha's Lair", 28, []),
     loc(P3, "Old Owl Well", 29, []),
     loc(P3, "Thundertree", 30, ["Reidoth's Cottage", "Venomfang's Tower"]),
     loc(P3, "Venomfang's Tower", 33, ["Thundertree"]),
     loc(P3, "Reidoth's Cottage", 34, ["Thundertree"]),
     loc(P3, "Wyvern Tor", 35, []),
     loc(P3, "Cragmaw Castle — Gatehouse", 36, ["Cragmaw Castle — Ruined Barracks", "Cragmaw Castle — Banquet Hall"]),
     loc(P3, "Cragmaw Castle — Ruined Barracks", 37, ["Cragmaw Castle — Banquet Hall"]),
     loc(P3, "Cragmaw Castle — Banquet Hall", 38, ["Cragmaw Castle — Dark Hall", "Cragmaw Castle — Goblin Shrine"]),
     loc(P3, "Cragmaw Castle — Dark Hall", 38, ["Cragmaw Castle — King's Quarters"]),
     loc(P3, "Cragmaw Castle — Goblin Shrine", 39, ["Cragmaw Castle — Owlbear Tower"]),
     loc(P3, "Cragmaw Castle — Owlbear Tower", 40, ["Cragmaw Castle — Guard Barracks"]),
     loc(P3, "Cragmaw Castle — Guard Barracks", 40, ["Cragmaw Castle — King's Quarters"]),
     loc(P3, "Cragmaw Castle — King's Quarters", 40, [])],
    ["Agatha", "Reidoth", "Hamun Kost", "Favric", "Brughor Axe-Biter", "Gog",
     "King Grol", "Vyerith", "Targor Bloodsword", "Yegg", "Lhupo", "Snarl",
     "Gundren Rockseeker", "Sildar Hallwinter"],
    [enc("e-owl-well", "Old Owl Well", "Old Owl Well", [("Evil Mage", 1), ("Zombie", 12)], 29,
         ["35 sp", "20 ep", "20 gp", "5 pp", "pearl (100 gp)", "potion of healing",
          "scroll of darkness", "tiny jeweled box (25 gp)", "ring of protection"]),
     enc("e-thundertree-1", "Westernmost Cottage", "Thundertree", [("Twig Blight", 2)], 30),
     enc("e-thundertree-2", "Blighted Cottages", "Thundertree", [("Twig Blight", 6)], 30,
         ["700 cp", "160 sp", "90 gp"]),
     enc("e-brown-horse", "The Brown Horse", "Thundertree", [("Zombie", 4)], 31),
     enc("e-spiders", "Ruined Store", "Thundertree", [("Giant Spider", 2)], 32,
         ["studded leather armor", "shortsword", "potion of healing", "23 gp", "35 sp"]),
     enc("e-venomfang", "Dragon's Tower", "Venomfang's Tower", [("Young Green Dragon", 1)], 33,
         ["800 sp", "150 gp", "4 silver goblets with moonstones (60 gp each)",
          "scroll of misty step", "scroll of lightning bolt", "Hew"]),
     enc("e-smithy", "Old Smithy", "Thundertree", [("Zombie", 2)], 33),
     enc("e-garrison", "Old Garrison", "Thundertree", [("Zombie", 5)], 34),
     enc("e-weaver", "Weaver's Cottage", "Thundertree", [("Twig Blight", 6)], 34),
     enc("e-farmhouse", "Blighted Farmhouse", "Thundertree", [("Twig Blight", 8)], 32),
     enc("e-cultists", "Dragon Cultists", "Thundertree", [("Cultist", 6)], 35,
         ["3 diamonds (100 gp each)", "potion of flying"]),
     enc("e-wyvern", "Orc Camp at Wyvern Tor", "Wyvern Tor", [("Orc", 7), ("Ogre", 1)], 35,
         ["750 cp", "180 sp", "62 ep", "30 gp", "3 vials of perfume (10 gp each)"]),
     enc("e-castle-archers", "Archer Posts", "Cragmaw Castle — Gatehouse", [("Goblin", 4)], 36),
     enc("e-castle-barracks", "Ruined Barracks", "Cragmaw Castle — Ruined Barracks",
         [("Goblin", 3)], 37),
     enc("e-castle-hobgoblins", "Hobgoblin Barracks", "Cragmaw Castle — Ruined Barracks",
         [("Hobgoblin", 4)], 38),
     enc("e-castle-banquet", "Banquet Hall", "Cragmaw Castle — Banquet Hall",
         [("Goblin", 8)], 38),
     enc("e-castle-grick", "Dark Hall", "Cragmaw Castle — Dark Hall", [("Grick", 1)], 38,
         ["gold sun-elf statuette (100 gp)"]),
     enc("e-castle-shrine", "Goblin Shrine", "Cragmaw Castle — Goblin Shrine",
         [("Goblin", 3)], 39, ["chalice (150 gp)", "knife (60 gp)", "censer (120 gp)"]),
     enc("e-castle-owlbear", "Owlbear Tower", "Cragmaw Castle — Owlbear Tower",
         [("Owlbear", 1)], 40,
         ["90 ep", "120 gp", "potion of healing", "scroll of silence", "scroll of revivify"]),
     enc("e-castle-guard", "Guard Barracks", "Cragmaw Castle — Guard Barracks",
         [("Hobgoblin", 2)], 40),
     enc("e-castle-king", "King's Quarters", "Cragmaw Castle — King's Quarters",
         [("Bugbear", 1), ("Wolf", 1), ("Doppelganger", 1)], 40,
         ["220 sp", "160 ep", "3 potions of healing", "Gundren's map to Wave Echo Cave"]),
     enc("e-warband", "Returning War Band", "Triboar Trail", [("Hobgoblin", 3), ("Wolf", 2)], 41)],
    ["Rescue Gundren", "Orc Trouble", "Chase Off Venomfang", "Agatha's Answer"],
    ["Ring of Protection", "Hew", "Potion of Flying"])

P4 = "p4-wave-echo-cave"
p4 = chapter(P4, "Part 4: Wave Echo Cave", 42, "4-5",
    [loc(P4, "Mine Tunnels", 44, ["Old Entrance"]),
     loc(P4, "Old Entrance", 44, ["Old Guardroom"]),
     loc(P4, "Old Guardroom", 44, ["South Barracks"]),
     loc(P4, "South Barracks", 45, ["Great Cavern"]),
     loc(P4, "Great Cavern", 46, ["Dark Pool", "North Barracks"]),
     loc(P4, "Dark Pool", 46, ["Smelter Cavern"]),
     loc(P4, "North Barracks", 46, ["Smelter Cavern"]),
     loc(P4, "Smelter Cavern", 46, ["Wizards' Quarters"]),
     loc(P4, "Wizards' Quarters", 47, ["Forge of Spells"]),
     loc(P4, "Forge of Spells", 48, ["Collapsed Cavern", "Temple of Dumathoin"]),
     loc(P4, "Collapsed Cavern", 49, ["Temple of Dumathoin"]),
     loc(P4, "Temple of Dumathoin", 49, [])],
    ["Mormesk", "Nundro Rockseeker", "Tharden Rockseeker", "Gundren Rockseeker"],
    [enc("e-wec-jelly", "Mine Tunnels", "Mine Tunnels", [("Ochre Jelly", 1)], 44),
     enc("e-wec-entry", "Old Entrance", "Old Entrance", [("Stirge", 10)], 44),
     enc("e-wec-guardroom", "Old Guardroom", "Old Guardroom", [("Skeleton", 9)], 44),
     enc("e-wec-barracks", "South Barracks", "South Barracks", [("Ghoul", 3)], 45),
     enc("e-wec-great", "Great Cavern", "Great Cavern", [("Ghoul", 7)], 46),
     enc("e-wec-north", "North Barracks", "North Barracks", [("Bugbear", 5)], 46,
         ["15 cp", "13 ep", "potion of vitality"]),
     enc("e-wec-smelter", "Smelter Cavern", "Smelter Cavern",
         [("Zombie", 8), ("Flameskull", 1)], 46),
     enc("e-wec-wraith", "Wizards' Quarters", "Wizards' Quarters", [("Wraith", 1)], 47,
         ["1,100 cp", "160 sp", "50 ep", "3 diamonds (100 gp each)",
          "pipe with platinum filigree (150 gp)"]),
     enc("e-wec-forge", "Forge of Spells", "Forge of Spells", [("Spectator", 1)], 48,
         ["Lightbringer (+1 mace)", "Dragonguard (breastplate)"]),
     enc("e-wec-collapsed", "Collapsed Cavern", "Collapsed Cavern",
         [("Bugbear", 3), ("Doppelganger", 1)], 49, ["gauntlets of ogre power"]),
     enc("e-wec-temple", "Temple of Dumathoin", "Temple of Dumathoin",
         [("Drow Mage", 1), ("Giant Spider", 4)], 49,
         ["190 ep", "130 gp", "15 pp", "9 gemstones (10 gp each)",
          "electrum ale mug (100 gp)", "spider staff", "potion of healing"])],
    ["Rescue Nundro", "Reclaim the Forge"],
    ["Lightbringer", "Dragonguard", "Wand of Magic Missiles", "Gauntlets of Ogre Power",
     "Spider Staff"])

W1 = "wsc-baaad-news"
w1 = chapter(W1, "Baaaa-d News", 2, "4-5",
    [loc(W1, "Village Street", 2, [])],
    ["Finethir Shinebright"], [], [], ["Scroll of Speak with Animals"])
W2 = "wsc-shepherds-crooks"
w2 = chapter(W2, "Shepherds, Crooks", 2, "4-5",
    [loc(W2, "Village Street Ambush", 2, ["Village Street Aftermath"])],
    ["Guz", "Finethir Shinebright"],
    [enc("w-guz", "Guz's Ambush", "Village Street Ambush",
         [("Berserker", 1), ("Wolf", 3), ("Brown Bear", 1)], 2)],
    [], [])
W3 = "wsc-after-dust"
w3 = chapter(W3, "After the Dust Settles", 3, "4-5",
    [loc(W3, "Village Street Aftermath", 3, ["Forest Trail"])],
    ["Finethir Shinebright"], [],
    ["Cure the Sheep"], [])
W4 = "wsc-house-woods"
w4 = chapter(W4, "The House in the Woods", 4, "4-5",
    [loc(W4, "Forest Trail", 4, ["Noke's Tower"]),
     loc(W4, "Noke's Tower", 4, [])],
    ["Ahmed Noke", "Finethir Shinebright"],
    [enc("w-tower", "Tower Guards", "Noke's Tower", [("Ape", 3), ("Brown Bear", 1)], 4),
     enc("w-noke", "Noke's Last Stand", "Noke's Tower",
         [("Mage", 1), ("Wyvern", 1), ("Gibbering Mouther", 1)], 5,
         ["wand of true polymorph (1 charge left, damaged)"])],
    [], ["Wand of True Polymorph"])
W5 = "wsc-ewe-clever"
w5 = chapter(W5, "Ewe are Very Clever...", 5, "4-5",
    [loc(W5, "Woods Ambush Site", 5, ["Noke's Tower"])],
    ["Ahmed Noke"], [], [], [])
W6 = "wsc-big-choices"
w6 = chapter(W6, "Big Choices", 6, "4-5",
    [loc(W6, "Noke's Tower Aftermath", 6, [])],
    ["Finethir Shinebright"],
    [enc("w-backfire", "Wand Backfire (optional)", "Noke's Tower Aftermath",
         [("Gibbering Mouther", 1)], 6)],
    ["Spend the Last Charge"], [])
W7 = "wsc-not-like-this"
w7 = chapter(W7, "Not Like This...", 6, "4-5",
    [loc(W7, "Noke's Bedchamber", 6, [])],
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
        "book": "lost-mine-of-phandelver", "levelRange": "1-5",
        "premise": S["premise"]["lmop"], "chapters": [p1, p2, p3, p4],
        "villains": villains(["Nezznar the Black Spider", "Iarno Albrek", "King Grol",
                              "Klarg", "Venomfang"]),
        "endings": S["endings"]["lmop"]}
wsc = {"id": "the-wild-sheep-chase", "title": "The Wild Sheep Chase",
       "book": "the-wild-sheep-chase-v2", "levelRange": "4-5",
       "premise": S["premise"]["wsc"], "chapters": [w1, w2, w3, w4, w5, w6, w7],
       "villains": villains(["Ahmed Noke"]), "endings": S["endings"]["wsc"]}

EXPECTED = ["Lost Mine of Phandelver", "Part 1: Goblin Arrows", "Part 2: Phandalin",
            "Part 3: The Spider's Web", "Part 4: Wave Echo Cave",
            "The Wild Sheep Chase", "Baaaa-d News", "Shepherds, Crooks",
            "After the Dust Settles", "The House in the Woods", "Ewe are Very Clever...",
            "Big Choices", "Not Like This..."]

if __name__ == "__main__":
    C.write_unit("campaigns", UNIT, BOOKS, EXPECTED, [lmop, wsc])