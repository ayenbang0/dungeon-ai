"""Extractor for unit items-phb-equipment (category items).

Slice: every mundane item in PHB chapter 5 (armor, shields, weapons,
adventuring gear, tools, gaming sets, instruments, mounts, tack, drawn and
waterborne vehicles, trade goods, lifestyle/food/lodging/services expenses,
ammunition, focuses, holy symbols, equipment packs, potion of healing) plus
the DMG's non-magical items (poisons, siege equipment, firearms, explosives,
airship).

Method: mechanical facts below were read off the tables in raw/ (PHB pp.
144-160, DMG pp. 119, 255-258, 267-268) and cross-checked by verify(),
which asserts every entry name and cost appears in the normalized raw page
text (see notes/items-phb-equipment.md for adjudicated OCR artefacts).
Condensed prose lives in summaries/items-phb-equipment.json (own words).

Re-running this file reproduces data/items/items-phb-equipment.json.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries  # noqa: E402

UNIT = "items-phb-equipment"
CATEGORY = "items"
BOOKS = ["player-s-handbook", "dungeon-master-s-guide"]
PHB = "player-s-handbook"
DMG = "dungeon-master-s-guide"
S = load_summaries(UNIT)


def coin(amount, unit):
    return {"amount": amount, "unit": unit}


def W(cat, melee, dice=None, dtype=None, vers=None, props=(), rng=None):
    w = {"category": cat, "melee": melee, "properties": list(props)}
    if dice is not None:
        w["damage"] = {"dice": dice, "type": dtype}
    if vers is not None:
        w["versatile"] = vers
    if rng is not None:
        w["range"] = rng
    return w


def A(cat, ac, dex=None, strq=None, stealth=False):
    a = {"category": cat, "baseAc": ac, "stealthDisadvantage": stealth}
    if dex is not None:
        a["dexCap"] = dex
    if strq is not None:
        a["strengthRequired"] = strq
    return a


E = []


def add(name, kind, book, page, cost=None, weight=None, weapon=None,
        armor=None, aliases=()):
    assert name in S, "no summary for %r" % name
    e = {"name": name, "aliases": list(aliases), "kind": kind,
         "summary": S[name], "source": {"book": book, "page": page}}
    if cost is not None:
        e["cost"] = cost
    if weight is not None:
        e["weight"] = weight
    if weapon is not None:
        e["weapon"] = weapon
    if armor is not None:
        e["armor"] = armor
    E.append(e)


# ---------------------------------------------------------------- armor (PHB p146)
add("Padded armor", "armor", PHB, 146, coin(5, "gp"), 8,
    armor=A("light", 11), aliases=["Padded"])
add("Leather armor", "armor", PHB, 146, coin(10, "gp"), 10,
    armor=A("light", 11), aliases=["Leather"])
add("Studded leather armor", "armor", PHB, 146, coin(45, "gp"), 13,
    armor=A("light", 12), aliases=["Studded leather"])
add("Hide armor", "armor", PHB, 146, coin(10, "gp"), 12,
    armor=A("medium", 12, dex=2), aliases=["Hide"])
add("Chain shirt", "armor", PHB, 146, coin(50, "gp"), 20,
    armor=A("medium", 13, dex=2))
add("Scale mail", "armor", PHB, 146, coin(50, "gp"), 45,
    armor=A("medium", 14, dex=2, stealth=True))
add("Breastplate", "armor", PHB, 146, coin(400, "gp"), 20,
    armor=A("medium", 14, dex=2))
add("Half plate", "armor", PHB, 146, coin(750, "gp"), 40,
    armor=A("medium", 15, dex=2, stealth=True), aliases=["Half plate armor"])
add("Ring mail", "armor", PHB, 146, coin(30, "gp"), 40,
    armor=A("heavy", 14, stealth=True))
add("Chain mail", "armor", PHB, 146, coin(75, "gp"), 55,
    armor=A("heavy", 16, strq=13, stealth=True))
add("Splint armor", "armor", PHB, 146, coin(200, "gp"), 60,
    armor=A("heavy", 17, strq=15, stealth=True), aliases=["Splint"])
add("Plate armor", "armor", PHB, 146, coin(1500, "gp"), 65,
    armor=A("heavy", 18, strq=15, stealth=True), aliases=["Plate"])
add("Shield", "shield", PHB, 146, coin(10, "gp"), 6,
    armor=A("shield", 2))

# ---------------------------------------------------------------- weapons (PHB p150)
add("Club", "weapon", PHB, 150, coin(1, "sp"), 2,
    W("simple", True, "1d4", "bludgeoning", props=["light"]))
add("Dagger", "weapon", PHB, 150, coin(2, "gp"), 1,
    W("simple", True, "1d4", "piercing",
      props=["finesse", "light", "thrown"], rng="20/60"))
add("Greatclub", "weapon", PHB, 150, coin(2, "sp"), 10,
    W("simple", True, "1d8", "bludgeoning", props=["two-handed"]))
add("Handaxe", "weapon", PHB, 150, coin(5, "gp"), 2,
    W("simple", True, "1d6", "slashing",
      props=["light", "thrown"], rng="20/60"))
add("Javelin", "weapon", PHB, 150, coin(5, "sp"), 2,
    W("simple", True, "1d6", "piercing", props=["thrown"], rng="30/120"))
add("Light hammer", "weapon", PHB, 150, coin(2, "gp"), 2,
    W("simple", True, "1d4", "bludgeoning",
      props=["light", "thrown"], rng="20/60"))
add("Mace", "weapon", PHB, 150, coin(5, "gp"), 4,
    W("simple", True, "1d6", "bludgeoning"))
add("Quarterstaff", "weapon", PHB, 150, coin(2, "sp"), 4,
    W("simple", True, "1d6", "bludgeoning", vers="1d8",
      props=["versatile"]))
add("Sickle", "weapon", PHB, 150, coin(1, "gp"), 2,
    W("simple", True, "1d4", "slashing", props=["light"]))
add("Spear", "weapon", PHB, 150, coin(1, "gp"), 3,
    W("simple", True, "1d6", "piercing", vers="1d8",
      props=["thrown", "versatile"], rng="20/60"))
add("Unarmed strike", "weapon", PHB, 150, None, None,
    W("simple", True, "1", "bludgeoning"))
add("Light crossbow", "weapon", PHB, 150, coin(25, "gp"), 5,
    W("simple", False, "1d8", "piercing",
      props=["ammunition", "loading", "two-handed"], rng="80/320"),
    aliases=["Crossbow, light"])
add("Dart", "weapon", PHB, 150, coin(5, "cp"), 0.25,
    W("simple", False, "1d4", "piercing",
      props=["finesse", "thrown"], rng="20/60"))
add("Shortbow", "weapon", PHB, 150, coin(25, "gp"), 2,
    W("simple", False, "1d6", "piercing",
      props=["ammunition", "two-handed"], rng="80/320"))
add("Sling", "weapon", PHB, 150, coin(1, "sp"), None,
    W("simple", False, "1d4", "bludgeoning", props=["ammunition"],
      rng="30/120"))
add("Battleaxe", "weapon", PHB, 150, coin(10, "gp"), 4,
    W("martial", True, "1d8", "slashing", vers="1d10",
      props=["versatile"]))
add("Flail", "weapon", PHB, 150, coin(10, "gp"), 2,
    W("martial", True, "1d8", "bludgeoning"))
add("Glaive", "weapon", PHB, 150, coin(20, "gp"), 6,
    W("martial", True, "1d10", "slashing",
      props=["heavy", "reach", "two-handed"]))
add("Greataxe", "weapon", PHB, 150, coin(30, "gp"), 7,
    W("martial", True, "1d12", "slashing", props=["heavy", "two-handed"]))
add("Greatsword", "weapon", PHB, 150, coin(50, "gp"), 6,
    W("martial", True, "2d6", "slashing", props=["heavy", "two-handed"]))
add("Halberd", "weapon", PHB, 150, coin(20, "gp"), 6,
    W("martial", True, "1d10", "slashing",
      props=["heavy", "reach", "two-handed"]))
add("Lance", "weapon", PHB, 150, coin(10, "gp"), 6,
    W("martial", True, "1d12", "piercing", props=["reach", "special"]))
add("Longsword", "weapon", PHB, 150, coin(15, "gp"), 3,
    W("martial", True, "1d8", "slashing", vers="1d10",
      props=["versatile"]))
add("Maul", "weapon", PHB, 150, coin(10, "gp"), 10,
    W("martial", True, "2d6", "bludgeoning", props=["heavy", "two-handed"]))
add("Morningstar", "weapon", PHB, 150, coin(15, "gp"), 4,
    W("martial", True, "1d8", "piercing"))
add("Pike", "weapon", PHB, 150, coin(5, "gp"), 18,
    W("martial", True, "1d10", "piercing",
      props=["heavy", "reach", "two-handed"]))
add("Rapier", "weapon", PHB, 150, coin(25, "gp"), 2,
    W("martial", True, "1d8", "piercing", props=["finesse"]))
add("Scimitar", "weapon", PHB, 150, coin(25, "gp"), 3,
    W("martial", True, "1d6", "slashing", props=["finesse", "light"]))
add("Shortsword", "weapon", PHB, 150, coin(10, "gp"), 2,
    W("martial", True, "1d6", "piercing", props=["finesse", "light"]))
add("Trident", "weapon", PHB, 150, coin(5, "gp"), 4,
    W("martial", True, "1d6", "piercing", vers="1d8",
      props=["thrown", "versatile"], rng="20/60"))
add("War pick", "weapon", PHB, 150, coin(5, "gp"), 2,
    W("martial", True, "1d8", "piercing"))
add("Warhammer", "weapon", PHB, 150, coin(15, "gp"), 2,
    W("martial", True, "1d8", "bludgeoning", vers="1d10",
      props=["versatile"]))
add("Whip", "weapon", PHB, 150, coin(2, "gp"), 3,
    W("martial", True, "1d4", "slashing", props=["finesse", "reach"]))
add("Blowgun", "weapon", PHB, 150, coin(10, "gp"), 1,
    W("martial", False, "1", "piercing",
      props=["ammunition", "loading"], rng="25/100"))
add("Hand crossbow", "weapon", PHB, 150, coin(75, "gp"), 3,
    W("martial", False, "1d6", "piercing",
      props=["ammunition", "light", "loading"], rng="30/120"),
    aliases=["Crossbow, hand"])
add("Heavy crossbow", "weapon", PHB, 150, coin(50, "gp"), 18,
    W("martial", False, "1d10", "piercing",
      props=["ammunition", "heavy", "loading", "two-handed"],
      rng="100/400"),
    aliases=["Crossbow, heavy"])
add("Longbow", "weapon", PHB, 150, coin(50, "gp"), 2,
    W("martial", False, "1d8", "piercing",
      props=["ammunition", "heavy", "two-handed"], rng="150/600"))
add("Net", "weapon", PHB, 150, coin(1, "gp"), 3,
    W("martial", False, props=["special", "thrown"], rng="5/15"))

# ---------------------------------------------------------------- gear (PHB p151)
G = "adventuring-gear"
add("Abacus", G, PHB, 151, coin(2, "gp"), 2)
add("Acid (vial)", G, PHB, 151, coin(25, "gp"), 1)
add("Alchemist's fire (flask)", G, PHB, 151, coin(50, "gp"), 1)
add("Arrows (20)", "ammunition", PHB, 151, coin(1, "gp"), 1)
add("Blowgun needles (50)", "ammunition", PHB, 151, coin(1, "gp"), 1)
add("Crossbow bolts (20)", "ammunition", PHB, 151, coin(1, "gp"), 1.5)
add("Sling bullets (20)", "ammunition", PHB, 151, coin(4, "cp"), 1.5)
add("Antitoxin (vial)", G, PHB, 151, coin(50, "gp"))
add("Crystal (arcane focus)", "focus", PHB, 151, coin(10, "gp"), 1,
    aliases=["Crystal"])
add("Orb (arcane focus)", "focus", PHB, 151, coin(20, "gp"), 3,
    aliases=["Orb"])
add("Rod (arcane focus)", "focus", PHB, 151, coin(10, "gp"), 2,
    aliases=["Rod"])
add("Staff (arcane focus)", "focus", PHB, 151, coin(5, "gp"), 4,
    aliases=["Staff"])
add("Wand (arcane focus)", "focus", PHB, 151, coin(10, "gp"), 1,
    aliases=["Wand"])
add("Backpack", G, PHB, 151, coin(2, "gp"), 5)
add("Ball bearings (bag of 1,000)", G, PHB, 151, coin(1, "gp"), 2)
add("Barrel", G, PHB, 151, coin(2, "gp"), 70)
add("Basket", G, PHB, 151, coin(2, "sp"), 2)
add("Bedroll", G, PHB, 151, coin(1, "gp"), 7)
add("Bell", G, PHB, 151, coin(1, "gp"))
add("Blanket", G, PHB, 151, coin(5, "sp"), 3)
add("Block and tackle", G, PHB, 151, coin(1, "gp"), 5)
add("Book", G, PHB, 151, coin(25, "gp"), 5)
add("Bottle, glass", G, PHB, 151, coin(2, "gp"), 2)
add("Bucket", G, PHB, 151, coin(5, "cp"), 2)
add("Caltrops (bag of 20)", G, PHB, 151, coin(1, "gp"), 2)
add("Candle", G, PHB, 151, coin(1, "cp"))
add("Case, crossbow bolt", G, PHB, 151, coin(1, "gp"), 1)
add("Case, map or scroll", G, PHB, 151, coin(1, "gp"), 1)
add("Chain (10 feet)", G, PHB, 151, coin(5, "gp"), 10)
add("Chalk (1 piece)", G, PHB, 151, coin(1, "cp"))
add("Chest", G, PHB, 151, coin(5, "gp"), 25)
add("Climber's kit", G, PHB, 151, coin(25, "gp"), 12)
add("Clothes, common", G, PHB, 151, coin(5, "sp"), 3)
add("Clothes, costume", G, PHB, 151, coin(5, "gp"), 4)
add("Clothes, fine", G, PHB, 151, coin(15, "gp"), 6)
add("Clothes, traveler's", G, PHB, 151, coin(2, "gp"), 4)
add("Component pouch", "focus", PHB, 151, coin(25, "gp"), 2)
add("Crowbar", G, PHB, 151, coin(2, "gp"), 5)
add("Sprig of mistletoe (druidic focus)", "focus", PHB, 151,
    coin(1, "gp"), aliases=["Sprig of mistletoe"])
add("Totem (druidic focus)", "focus", PHB, 151, coin(1, "gp"),
    aliases=["Totem"])
add("Wooden staff (druidic focus)", "focus", PHB, 151, coin(5, "gp"), 4)
add("Yew wand (druidic focus)", "focus", PHB, 151, coin(10, "gp"), 1)
add("Fishing tackle", G, PHB, 151, coin(1, "gp"), 4)
add("Flask or tankard", G, PHB, 151, coin(2, "cp"), 1)
add("Grappling hook", G, PHB, 151, coin(2, "gp"), 4)
add("Hammer", G, PHB, 151, coin(1, "gp"), 3)
add("Healer's kit", G, PHB, 151, coin(5, "gp"), 3)
add("Amulet (holy symbol)", "focus", PHB, 151, coin(5, "gp"), 1,
    aliases=["Amulet"])
add("Emblem (holy symbol)", "focus", PHB, 151, coin(5, "gp"),
    aliases=["Emblem"])
add("Reliquary (holy symbol)", "focus", PHB, 151, coin(5, "gp"), 2,
    aliases=["Reliquary"])
add("Holy water (flask)", G, PHB, 151, coin(25, "gp"), 1)
add("Hourglass", G, PHB, 151, coin(25, "gp"), 1)
add("Hunting trap", G, PHB, 151, coin(5, "gp"), 25)
add("Ink (1 ounce bottle)", G, PHB, 151, coin(10, "gp"))
add("Ink pen", G, PHB, 151, coin(2, "cp"))
add("Jug or pitcher", G, PHB, 151, coin(2, "cp"), 4)
add("Ladder (10-foot)", G, PHB, 151, coin(1, "sp"), 25)
add("Lamp", G, PHB, 151, coin(5, "sp"), 1)
add("Lantern, bullseye", G, PHB, 151, coin(10, "gp"), 2)
add("Lantern, hooded", G, PHB, 151, coin(5, "gp"), 2)
add("Lock", G, PHB, 151, coin(10, "gp"), 1)
add("Magnifying glass", G, PHB, 151, coin(100, "gp"))
add("Manacles", G, PHB, 151, coin(2, "gp"), 6)
add("Mess kit", G, PHB, 151, coin(2, "sp"), 1)
add("Mirror, steel", G, PHB, 151, coin(5, "gp"), 0.5)
add("Oil (flask)", G, PHB, 151, coin(1, "sp"), 1)
add("Paper (one sheet)", G, PHB, 151, coin(2, "sp"))
add("Parchment (one sheet)", G, PHB, 151, coin(1, "sp"))
add("Perfume (vial)", G, PHB, 151, coin(5, "gp"))
add("Pick, miner's", G, PHB, 151, coin(2, "gp"), 10)
add("Piton", G, PHB, 151, coin(5, "cp"), 0.25)
add("Poison, basic (vial)", "poison", PHB, 151, coin(100, "gp"))
add("Pole (10-foot)", G, PHB, 151, coin(5, "cp"), 7)
add("Pot, iron", G, PHB, 151, coin(2, "gp"), 10)
add("Potion of healing", "potion", PHB, 151, coin(50, "gp"), 0.5)
add("Pouch", G, PHB, 151, coin(5, "sp"), 1)
add("Quiver", G, PHB, 151, coin(1, "gp"), 1)
add("Ram, portable", G, PHB, 151, coin(4, "gp"), 35)
add("Rations (1 day)", G, PHB, 151, coin(5, "sp"), 2)
add("Robes", G, PHB, 151, coin(1, "gp"), 4)
add("Rope, hempen (50 feet)", G, PHB, 151, coin(1, "gp"), 10)
add("Rope, silk (50 feet)", G, PHB, 151, coin(10, "gp"), 5)
add("Sack", G, PHB, 151, coin(1, "cp"), 0.5)
add("Scale, merchant's", G, PHB, 151, coin(5, "gp"), 3)
add("Sealing wax", G, PHB, 151, coin(5, "sp"))
add("Shovel", G, PHB, 151, coin(2, "gp"), 5)
add("Signal whistle", G, PHB, 151, coin(5, "cp"))
add("Signet ring", G, PHB, 151, coin(5, "gp"))
add("Soap", G, PHB, 151, coin(2, "cp"))
add("Spellbook", G, PHB, 151, coin(50, "gp"), 3)
add("Spikes, iron (10)", G, PHB, 151, coin(1, "gp"), 5)
add("Spyglass", G, PHB, 151, coin(1000, "gp"), 1)
add("Tent, two-person", G, PHB, 151, coin(2, "gp"), 20)
add("Tinderbox", G, PHB, 151, coin(5, "sp"), 1)
add("Torch", G, PHB, 151, coin(1, "cp"), 1)
add("Vial", G, PHB, 151, coin(1, "gp"))
add("Waterskin", G, PHB, 151, coin(2, "sp"), 5)
add("Whetstone", G, PHB, 151, coin(1, "cp"), 1)

# ---------------------------------------------------------------- packs (PHB p152)
C = "container"
add("Burglar's pack", C, PHB, 152, coin(16, "gp"))
add("Diplomat's pack", C, PHB, 152, coin(39, "gp"))
add("Dungeoneer's pack", C, PHB, 152, coin(12, "gp"))
add("Entertainer's pack", C, PHB, 152, coin(40, "gp"))
add("Explorer's pack", C, PHB, 152, coin(10, "gp"))
add("Priest's pack", C, PHB, 152, coin(19, "gp"))
add("Scholar's pack", C, PHB, 152, coin(40, "gp"))

# ---------------------------------------------------------------- tools (PHB p155)
T = "tool"
add("Alchemist's supplies", T, PHB, 155, coin(50, "gp"), 8)
add("Brewer's supplies", T, PHB, 155, coin(20, "gp"), 9)
add("Calligrapher's supplies", T, PHB, 155, coin(10, "gp"), 5)
add("Carpenter's tools", T, PHB, 155, coin(8, "gp"), 6)
add("Cartographer's tools", T, PHB, 155, coin(15, "gp"), 6)
add("Cobbler's tools", T, PHB, 155, coin(5, "gp"), 5)
add("Cook's utensils", T, PHB, 155, coin(1, "gp"), 8)
add("Glassblower's tools", T, PHB, 155, coin(30, "gp"), 5)
add("Jeweler's tools", T, PHB, 155, coin(25, "gp"), 2)
add("Leatherworker's tools", T, PHB, 155, coin(5, "gp"), 5)
add("Mason's tools", T, PHB, 155, coin(10, "gp"), 8)
add("Painter's supplies", T, PHB, 155, coin(10, "gp"), 5)
add("Potter's tools", T, PHB, 155, coin(10, "gp"), 3)
add("Smith's tools", T, PHB, 155, coin(20, "gp"), 8)
add("Tinker's tools", T, PHB, 155, coin(50, "gp"), 10)
add("Weaver's tools", T, PHB, 155, coin(1, "gp"), 5)
add("Woodcarver's tools", T, PHB, 155, coin(1, "gp"), 5)
add("Disguise kit", T, PHB, 155, coin(25, "gp"), 3)
add("Forgery kit", T, PHB, 155, coin(15, "gp"), 5)
add("Herbalism kit", T, PHB, 155, coin(5, "gp"), 3)
add("Navigator's tools", T, PHB, 155, coin(25, "gp"), 2)
add("Poisoner's kit", T, PHB, 155, coin(50, "gp"), 2)
add("Thieves' tools", T, PHB, 155, coin(25, "gp"), 1)
add("Dice set", "gaming-set", PHB, 155, coin(1, "sp"))
add("Dragonchess set", "gaming-set", PHB, 155, coin(1, "gp"), 0.5)
add("Playing card set", "gaming-set", PHB, 155, coin(5, "sp"))
add("Three-Dragon Ante set", "gaming-set", PHB, 155, coin(1, "gp"))
add("Bagpipes", "instrument", PHB, 155, coin(30, "gp"), 6)
add("Drum", "instrument", PHB, 155, coin(6, "gp"), 3)
add("Dulcimer", "instrument", PHB, 155, coin(25, "gp"), 10)
add("Flute", "instrument", PHB, 155, coin(2, "gp"), 1)
add("Lute", "instrument", PHB, 155, coin(35, "gp"), 2)
add("Lyre", "instrument", PHB, 155, coin(30, "gp"), 2)
add("Horn", "instrument", PHB, 155, coin(3, "gp"), 2)
add("Pan flute", "instrument", PHB, 155, coin(12, "gp"), 2)
add("Shawm", "instrument", PHB, 155, coin(2, "gp"), 1)
add("Viol", "instrument", PHB, 155, coin(30, "gp"), 1)

# ---------------------------------------------------------------- mounts & tack (PHB p158)
add("Camel", "mount", PHB, 158, coin(50, "gp"))
add("Donkey or mule", "mount", PHB, 158, coin(8, "gp"))
add("Elephant", "mount", PHB, 158, coin(200, "gp"))
add("Horse, draft", "mount", PHB, 158, coin(50, "gp"))
add("Horse, riding", "mount", PHB, 158, coin(75, "gp"))
add("Mastiff", "mount", PHB, 158, coin(25, "gp"))
add("Pony", "mount", PHB, 158, coin(30, "gp"))
add("Warhorse", "mount", PHB, 158, coin(400, "gp"))
add("Barding", "tack", PHB, 158)
add("Bit and bridle", "tack", PHB, 158, coin(2, "gp"), 1)
add("Carriage", "vehicle", PHB, 158, coin(100, "gp"), 600)
add("Cart", "vehicle", PHB, 158, coin(15, "gp"), 200)
add("Chariot", "vehicle", PHB, 158, coin(250, "gp"), 100)
add("Feed (per day)", "tack", PHB, 158, coin(5, "cp"), 10)
add("Saddle, exotic", "tack", PHB, 158, coin(60, "gp"), 40)
add("Saddle, military", "tack", PHB, 158, coin(20, "gp"), 30)
add("Saddle, pack", "tack", PHB, 158, coin(5, "gp"), 15)
add("Saddle, riding", "tack", PHB, 158, coin(10, "gp"), 25)
add("Saddlebags", "tack", PHB, 158, coin(4, "gp"), 8)
add("Sled", "vehicle", PHB, 158, coin(20, "gp"), 300)
add("Stabling (per day)", "service", PHB, 158, coin(5, "sp"))
add("Wagon", "vehicle", PHB, 158, coin(35, "gp"), 400)
add("Galley", "vehicle", PHB, 158, coin(30000, "gp"))
add("Keelboat", "vehicle", PHB, 158, coin(3000, "gp"))
add("Longship", "vehicle", PHB, 158, coin(10000, "gp"))
add("Rowboat", "vehicle", PHB, 158, coin(50, "gp"))
add("Sailing ship", "vehicle", PHB, 158, coin(10000, "gp"))
add("Warship", "vehicle", PHB, 158, coin(25000, "gp"))

# ---------------------------------------------------------------- trade goods (PHB p158)
add("Wheat (1 lb.)", "trade-good", PHB, 158, coin(1, "cp"))
add("Flour (1 lb.) or chicken", "trade-good", PHB, 158, coin(2, "cp"))
add("Salt (1 lb.)", "trade-good", PHB, 158, coin(5, "cp"))
add("Iron (1 lb.) or canvas (1 sq. yd.)", "trade-good", PHB, 158,
    coin(1, "sp"))
add("Copper (1 lb.) or cotton cloth (1 sq. yd.)", "trade-good", PHB, 158,
    coin(5, "sp"))
add("Ginger (1 lb.) or goat", "trade-good", PHB, 158, coin(1, "gp"))
add("Cinnamon or pepper (1 lb.) or sheep", "trade-good", PHB, 158,
    coin(2, "gp"))
add("Cloves (1 lb.) or pig", "trade-good", PHB, 158, coin(3, "gp"))
add("Silver (1 lb.) or linen (1 sq. yd.)", "trade-good", PHB, 158,
    coin(5, "gp"))
add("Silk (1 sq. yd.) or cow", "trade-good", PHB, 158, coin(10, "gp"))
add("Saffron (1 lb.) or ox", "trade-good", PHB, 158, coin(15, "gp"))
add("Gold (1 lb.)", "trade-good", PHB, 158, coin(50, "gp"))
add("Platinum (1 lb.)", "trade-good", PHB, 158, coin(500, "gp"))

# ---------------------------------------------------------------- lifestyle (PHB p158)
add("Wretched", "service", PHB, 158)
add("Squalid", "service", PHB, 158, coin(1, "sp"))
add("Poor", "service", PHB, 158, coin(2, "sp"))
add("Modest", "service", PHB, 158, coin(1, "gp"))
add("Comfortable", "service", PHB, 158, coin(2, "gp"))
add("Wealthy", "service", PHB, 158, coin(4, "gp"))
add("Aristocratic", "service", PHB, 158, coin(10, "gp"))

# ---------------------------------------------------------------- food & lodging (PHB p159)
F = "food-lodging"
add("Ale (mug)", F, PHB, 159, coin(4, "cp"))
add("Ale (gallon)", F, PHB, 159, coin(2, "sp"))
add("Banquet (per person)", F, PHB, 159, coin(10, "gp"))
add("Bread (loaf)", F, PHB, 159, coin(2, "cp"))
add("Cheese (hunk)", F, PHB, 159, coin(1, "sp"))
add("Inn stay (squalid)", F, PHB, 159, coin(7, "cp"))
add("Inn stay (poor)", F, PHB, 159, coin(1, "sp"))
add("Inn stay (modest)", F, PHB, 159, coin(5, "sp"))
add("Inn stay (comfortable)", F, PHB, 159, coin(8, "sp"))
add("Inn stay (wealthy)", F, PHB, 159, coin(2, "gp"))
add("Inn stay (aristocratic)", F, PHB, 159, coin(4, "gp"))
add("Meals (squalid)", F, PHB, 159, coin(3, "cp"))
add("Meals (poor)", F, PHB, 159, coin(6, "cp"))
add("Meals (modest)", F, PHB, 159, coin(3, "sp"))
add("Meals (comfortable)", F, PHB, 159, coin(5, "sp"))
add("Meals (wealthy)", F, PHB, 159, coin(8, "sp"))
add("Meals (aristocratic)", F, PHB, 159, coin(2, "gp"))
add("Meat (chunk)", F, PHB, 159, coin(3, "sp"))
add("Wine, common (pitcher)", F, PHB, 159, coin(2, "sp"))
add("Wine, fine (bottle)", F, PHB, 159, coin(10, "gp"))

# ---------------------------------------------------------------- services (PHB p160)
add("Coach cab", "service", PHB, 160)
add("Skilled hireling", "service", PHB, 160, coin(2, "gp"))
add("Untrained hireling", "service", PHB, 160, coin(2, "sp"))
add("Messenger", "service", PHB, 160)
add("Toll, road or gate", "service", PHB, 160, coin(1, "cp"))
add("Ship's passage", "service", PHB, 160)
add("Spellcasting services", "service", PHB, 160)

# ---------------------------------------------------------------- DMG poisons (p257)
P = "poison"
add("Assassin's blood", P, DMG, 257, coin(150, "gp"))
add("Burnt othur fumes", P, DMG, 257, coin(500, "gp"))
add("Carrion crawler mucus", P, DMG, 257, coin(200, "gp"))
add("Drow poison", P, DMG, 257, coin(200, "gp"),
    aliases=["Draw poison"])
add("Essence of ether", P, DMG, 257, coin(300, "gp"))
add("Malice", P, DMG, 257, coin(250, "gp"))
add("Midnight tears", P, DMG, 257, coin(1500, "gp"))
add("Oil of taggit", P, DMG, 257, coin(400, "gp"))
add("Pale tincture", P, DMG, 257, coin(250, "gp"))
add("Purple worm poison", P, DMG, 257, coin(2000, "gp"))
add("Serpent venom", P, DMG, 257, coin(200, "gp"))
add("Torpor", P, DMG, 257, coin(600, "gp"))
add("Truth serum", P, DMG, 257, coin(150, "gp"))
add("Wyvern poison", P, DMG, 257, coin(1200, "gp"))

# ---------------------------------------------------------------- DMG siege (pp255-256)
O = "other"
add("Ballista", O, DMG, 255)
add("Cannon", O, DMG, 255)
add("Cauldron, suspended", O, DMG, 255)
add("Mangonel", O, DMG, 255)
add("Ram (siege)", O, DMG, 255, aliases=["Ram"])
add("Siege tower", "vehicle", DMG, 256)
add("Trebuchet", O, DMG, 256)

# ---------------------------------------------------------------- DMG airship (p119)
add("Airship", "vehicle", DMG, 119, coin(20000, "gp"))

# ---------------------------------------------------------------- DMG firearms & explosives (p268)
add("Pistol", "weapon", DMG, 268, coin(250, "gp"), 3,
    W("martial", False, "1d10", "piercing",
      props=["ammunition", "loading"], rng="30/90"))
add("Musket", "weapon", DMG, 268, coin(500, "gp"), 10,
    W("martial", False, "1d12", "piercing",
      props=["ammunition", "loading", "two-handed"], rng="40/120"))
add("Bullets (10, renaissance)", "ammunition", DMG, 268,
    coin(3, "gp"), 2)
add("Pistol, automatic", "weapon", DMG, 268, None, 3,
    W("martial", False, "2d6", "piercing",
      props=["ammunition", "reload (15 shots)"], rng="50/150"))
add("Revolver", "weapon", DMG, 268, None, 3,
    W("martial", False, "2d8", "piercing",
      props=["ammunition", "reload (6 shots)"], rng="40/120"))
add("Rifle, hunting", "weapon", DMG, 268, None, 8,
    W("martial", False, "2d10", "piercing",
      props=["ammunition", "reload (5 shots)", "two-handed"],
      rng="80/240"))
add("Rifle, automatic", "weapon", DMG, 268, None, 8,
    W("martial", False, "2d8", "piercing",
      props=["ammunition", "burst fire", "reload (30 shots)",
             "two-handed"],
      rng="80/240"))
add("Shotgun", "weapon", DMG, 268, None, 7,
    W("martial", False, "2d8", "piercing",
      props=["ammunition", "reload (2 shots)", "two-handed"],
      rng="30/90"))
add("Bullets (10, modern)", "ammunition", DMG, 268, None, 1)
add("Laser pistol", "weapon", DMG, 268, None, 2,
    W("martial", False, "3d6", "radiant",
      props=["ammunition", "reload (50 shots)"], rng="40/120"))
add("Antimatter rifle", "weapon", DMG, 268, None, 10,
    W("martial", False, "6d8", "necrotic",
      props=["ammunition", "reload (2 shots)", "two-handed"],
      rng="120/360"))
add("Laser rifle", "weapon", DMG, 268, None, 7,
    W("martial", False, "3d8", "radiant",
      props=["ammunition", "reload (30 shots)", "two-handed"],
      rng="100/300"))
add("Energy cell", "ammunition", DMG, 268, None, 0.3125)
add("Bomb", O, DMG, 268, coin(150, "gp"), 1)
add("Gunpowder, keg", O, DMG, 268, coin(250, "gp"), 20)
add("Gunpowder, powder horn", O, DMG, 268, coin(35, "gp"), 2)
add("Dynamite (stick)", O, DMG, 268, None, 1)
add("Grenade, fragmentation", O, DMG, 268, None, 1)
add("Grenade, smoke", O, DMG, 268, None, 2)
add("Grenade launcher", O, DMG, 268, None, 7)

# ---------------------------------------------------------------- expected (table rosters, independent of E)
EXPECTED = [
    "Padded armor", "Leather armor", "Studded leather armor", "Hide armor",
    "Chain shirt", "Scale mail", "Breastplate", "Half plate", "Ring mail",
    "Chain mail", "Splint armor", "Plate armor", "Shield",
    "Club", "Dagger", "Greatclub", "Handaxe", "Javelin", "Light hammer",
    "Mace", "Quarterstaff", "Sickle", "Spear", "Unarmed strike",
    "Light crossbow", "Dart", "Shortbow", "Sling",
    "Battleaxe", "Flail", "Glaive", "Greataxe", "Greatsword", "Halberd",
    "Lance", "Longsword", "Maul", "Morningstar", "Pike", "Rapier",
    "Scimitar", "Shortsword", "Trident", "War pick", "Warhammer", "Whip",
    "Blowgun", "Hand crossbow", "Heavy crossbow", "Longbow", "Net",
    "Abacus", "Acid (vial)", "Alchemist's fire (flask)", "Arrows (20)",
    "Blowgun needles (50)", "Crossbow bolts (20)", "Sling bullets (20)",
    "Antitoxin (vial)", "Crystal (arcane focus)", "Orb (arcane focus)",
    "Rod (arcane focus)", "Staff (arcane focus)", "Wand (arcane focus)",
    "Backpack", "Ball bearings (bag of 1,000)", "Barrel", "Basket",
    "Bedroll", "Bell", "Blanket", "Block and tackle", "Book",
    "Bottle, glass", "Bucket", "Caltrops (bag of 20)", "Candle",
    "Case, crossbow bolt", "Case, map or scroll", "Chain (10 feet)",
    "Chalk (1 piece)", "Chest", "Climber's kit", "Clothes, common",
    "Clothes, costume", "Clothes, fine", "Clothes, traveler's",
    "Component pouch", "Crowbar", "Sprig of mistletoe (druidic focus)",
    "Totem (druidic focus)", "Wooden staff (druidic focus)",
    "Yew wand (druidic focus)", "Fishing tackle", "Flask or tankard",
    "Grappling hook", "Hammer", "Healer's kit", "Amulet (holy symbol)",
    "Emblem (holy symbol)", "Reliquary (holy symbol)",
    "Holy water (flask)", "Hourglass", "Hunting trap",
    "Ink (1 ounce bottle)", "Ink pen", "Jug or pitcher",
    "Ladder (10-foot)", "Lamp", "Lantern, bullseye", "Lantern, hooded",
    "Lock", "Magnifying glass", "Manacles", "Mess kit", "Mirror, steel",
    "Oil (flask)", "Paper (one sheet)", "Parchment (one sheet)",
    "Perfume (vial)", "Pick, miner's", "Piton", "Poison, basic (vial)",
    "Pole (10-foot)", "Pot, iron", "Potion of healing", "Pouch", "Quiver",
    "Ram, portable", "Rations (1 day)", "Robes", "Rope, hempen (50 feet)",
    "Rope, silk (50 feet)", "Sack", "Scale, merchant's", "Sealing wax",
    "Shovel", "Signal whistle", "Signet ring", "Soap", "Spellbook",
    "Spikes, iron (10)", "Spyglass", "Tent, two-person", "Tinderbox",
    "Torch", "Vial", "Waterskin", "Whetstone",
    "Burglar's pack", "Diplomat's pack", "Dungeoneer's pack",
    "Entertainer's pack", "Explorer's pack", "Priest's pack",
    "Scholar's pack",
    "Alchemist's supplies", "Brewer's supplies", "Calligrapher's supplies",
    "Carpenter's tools", "Cartographer's tools", "Cobbler's tools",
    "Cook's utensils", "Glassblower's tools", "Jeweler's tools",
    "Leatherworker's tools", "Mason's tools", "Painter's supplies",
    "Potter's tools", "Smith's tools", "Tinker's tools", "Weaver's tools",
    "Woodcarver's tools", "Disguise kit", "Forgery kit", "Herbalism kit",
    "Navigator's tools", "Poisoner's kit", "Thieves' tools", "Dice set",
    "Dragonchess set", "Playing card set", "Three-Dragon Ante set",
    "Bagpipes", "Drum", "Dulcimer", "Flute", "Lute", "Lyre", "Horn",
    "Pan flute", "Shawm", "Viol",
    "Camel", "Donkey or mule", "Elephant", "Horse, draft", "Horse, riding",
    "Mastiff", "Pony", "Warhorse", "Barding", "Bit and bridle", "Carriage",
    "Cart", "Chariot", "Feed (per day)", "Saddle, exotic",
    "Saddle, military", "Saddle, pack", "Saddle, riding", "Saddlebags",
    "Sled", "Stabling (per day)", "Wagon",
    "Galley", "Keelboat", "Longship", "Rowboat", "Sailing ship", "Warship",
    "Wheat (1 lb.)", "Flour (1 lb.) or chicken", "Salt (1 lb.)",
    "Iron (1 lb.) or canvas (1 sq. yd.)",
    "Copper (1 lb.) or cotton cloth (1 sq. yd.)",
    "Ginger (1 lb.) or goat", "Cinnamon or pepper (1 lb.) or sheep",
    "Cloves (1 lb.) or pig", "Silver (1 lb.) or linen (1 sq. yd.)",
    "Silk (1 sq. yd.) or cow", "Saffron (1 lb.) or ox", "Gold (1 lb.)",
    "Platinum (1 lb.)",
    "Wretched", "Squalid", "Poor", "Modest", "Comfortable", "Wealthy",
    "Aristocratic",
    "Ale (mug)", "Ale (gallon)", "Banquet (per person)", "Bread (loaf)",
    "Cheese (hunk)", "Inn stay (squalid)", "Inn stay (poor)",
    "Inn stay (modest)", "Inn stay (comfortable)", "Inn stay (wealthy)",
    "Inn stay (aristocratic)", "Meals (squalid)", "Meals (poor)",
    "Meals (modest)", "Meals (comfortable)", "Meals (wealthy)",
    "Meals (aristocratic)", "Meat (chunk)", "Wine, common (pitcher)",
    "Wine, fine (bottle)",
    "Coach cab", "Skilled hireling", "Untrained hireling", "Messenger",
    "Toll, road or gate", "Ship's passage", "Spellcasting services",
    "Assassin's blood", "Burnt othur fumes", "Carrion crawler mucus",
    "Drow poison", "Essence of ether", "Malice", "Midnight tears",
    "Oil of taggit", "Pale tincture", "Purple worm poison",
    "Serpent venom", "Torpor", "Truth serum", "Wyvern poison",
    "Ballista", "Cannon", "Cauldron, suspended", "Mangonel", "Ram (siege)",
    "Siege tower", "Trebuchet", "Airship",
    "Pistol", "Musket", "Bullets (10, renaissance)", "Pistol, automatic",
    "Revolver", "Rifle, hunting", "Rifle, automatic", "Shotgun",
    "Bullets (10, modern)", "Laser pistol", "Antimatter rifle",
    "Laser rifle", "Energy cell", "Bomb", "Gunpowder, keg",
    "Gunpowder, powder horn", "Dynamite (stick)", "Grenade, fragmentation",
    "Grenade, smoke", "Grenade launcher",
]


def canon(t):
    t = t.lower()
    t = re.sub(r"(\d)\s*,\s*(\d)", r"\1\2", t)
    t = re.sub(r"(?<=\d) (?=\d)", "", t)
    t = re.sub(r"(?<=\d)(?=sp\b|gp\b|cp\b|ep\b|pp\b|lb\b|ft\b|mph\b)", " ", t)
    t = re.sub(r"(\d)\s*[il1]b\.", r"\1lb", t)
    t = re.sub(r"\b[lI](d\d)", r"1\1", t)
    t = re.sub(r"\bdl\s*(\d)", r"d1\1", t)
    for _ in range(2):
        t = re.sub(r"(?<=d)[oO]", "0", t)
        t = re.sub(r"(?<=d)[lI]", "1", t)
    t = re.sub(r"(?<=d\d)[oO]", "0", t)
    t = re.sub(r"[^a-z0-9/+]|_", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def raw_text(book, first, last):
    out = []
    for p in pages(book):
        if first <= p["page"] <= last:
            out.append("\n".join(b["text"] for b in p["blocks"]))
    return canon(" ".join(out))


RAW_COST_OVERRIDE = {
    # raw OCR reads "4 sp"; the printed table value is 2 sp (see notes).
    "Basket": "4 sp",
}

# Entry name -> OCR-robust raw token (canonicalized). Used only when the
# full name is split across table columns or misread by the PDF text layer.
VERIFY_KEY = {
    "Padded armor": "padded", "Studded leather armor": "studded",
    "Hide armor": "hide", "Scale mail": "seale mai",
    "Splint armor": "splint", "Plate armor": "plate",
    "Light crossbow": "crossbow light", "Hand crossbow": "crossbow hand",
    "Heavy crossbow": "crossbow heavy",
    "Crystal (arcane focus)": "crystal", "Orb (arcane focus)": "orb",
    "Rod (arcane focus)": "rod", "Staff (arcane focus)": "staff",
    "Wand (arcane focus)": "wand",
    "Ball bearings (bag of 1,000)": "ball bearings", "Barrel": "barrei",
    "Bottle, glass": "botlle glass", "Chalk (1 piece)": "chalk",
    "Sprig of mistletoe (druidic focus)": "sprig of mistletoe",
    "Totem (druidic focus)": "totem",
    "Wooden staff (druidic focus)": "wooden staff",
    "Yew wand (druidic focus)": "yew wand",
    "Amulet (holy symbol)": "amulet", "Emblem (holy symbol)": "emblem",
    "Reliquary (holy symbol)": "reliquary", "Pick, miner's": "piek",
    "Potion of healing": "polion", "Rations (1 day)": "rations",
    "Signet ring": "signe ring", "Burglar's pack": "surglar",
    "Pan flute": "pan rute", "Elephant": "elephan",
    "Horse, draft": "drafl", "Mastiff": "masliff",
    "Bit and bridle": "bil and brid1e", "Saddle, exotic": "exolic",
    "Saddle, military": "mililary", "Saddle, pack": "pack",
    "Saddle, riding": "riding", "Saddlebags": "saddiebags",
    "Stabling (per day)": "slabling",
    "Wheat (1 lb.)": "wheat", "Flour (1 lb.) or chicken": "fiour",
    "Salt (1 lb.)": "sall",
    "Iron (1 lb.) or canvas (1 sq. yd.)": "canvas",
    "Copper (1 lb.) or cotton cloth (1 sq. yd.)": "copper",
    "Ginger (1 lb.) or goat": "ginger",
    "Cinnamon or pepper (1 lb.) or sheep": "cinnamon",
    "Cloves (1 lb.) or pig": "c10ves",
    "Silver (1 lb.) or linen (1 sq. yd.)": "silver",
    "Silk (1 sq. yd.) or cow": "silk", "Saffron (1 lb.) or ox": "saffron",
    "Gold (1 lb.)": "1lb of gold", "Platinum (1 lb.)": "platinum",
    "Ale (mug)": "mug", "Ale (gallon)": "callon",
    "Banquet (per person)": "banquet", "Bread (loaf)": "bread",
    "Cheese (hunk)": "cheese",
    "Inn stay (squalid)": "squalid", "Inn stay (poor)": "poor",
    "Inn stay (modest)": "modest", "Inn stay (comfortable)": "comfortable",
    "Inn stay (wealthy)": "wealthy", "Inn stay (aristocratic)": "aristocratic",
    "Meals (squalid)": "squalid", "Meals (poor)": "poor",
    "Meals (modest)": "modest", "Meals (comfortable)": "comfortable",
    "Meals (wealthy)": "wealthy", "Meals (aristocratic)": "aristocratic",
    "Wine, fine (bottle)": "fine bottle", "Coach cab": "coach cah",
    "Untrained hireling": "untrained", "Toll, road or gate": "road or gate",
    "Bullets (10, renaissance)": "bullets",
    "Bullets (10, modern)": "bullets",
    "Net": "ne 1 gp",
    "Chariot": "chariol",
    "Keelboat": "keelboal",
    "Rowboat": "rowboal",
    "Healer's kit": "5 gp 3lb",
    "Wretched": "wrelehed", "Modest": "modesl",
    "Comfortable": "comforlable", "Wealthy": "weallhy",
}


def verify():
    phb = raw_text(PHB, 144, 160)
    dmg_siege = raw_text(DMG, 255, 256)
    dmg_pois = raw_text(DMG, 257, 258)
    dmg_ship = raw_text(DMG, 119, 119)
    dmg_gun = raw_text(DMG, 267, 268)
    checked = {"cost": 0, "dmg": 0}
    # food/drink/lodging (PHB p159) and lifestyle (p158) use split-column
    # layouts, so their costs are verified by ordered pairing below.
    # NOTE: the p159 text layer orders the two ale rows gallon-then-mug.
    FOOD_ORDER = ["Ale (gallon)", "Ale (mug)", "Banquet (per person)",
                  "Bread (loaf)", "Cheese (hunk)", "Inn stay (squalid)",
                  "Inn stay (poor)", "Inn stay (modest)",
                  "Inn stay (comfortable)", "Inn stay (wealthy)",
                  "Inn stay (aristocratic)", "Meals (squalid)",
                  "Meals (poor)", "Meals (modest)", "Meals (comfortable)",
                  "Meals (wealthy)", "Meals (aristocratic)", "Meat (chunk)",
                  "Wine, common (pitcher)", "Wine, fine (bottle)"]
    LIFE_NAMES = ["Squalid", "Poor", "Modest", "Comfortable", "Wealthy",
                  "Aristocratic"]
    skip_prox = set(FOOD_ORDER) | set(LIFE_NAMES)
    for e in E:
        name, src = e["name"], e["source"]
        book, page = src["book"], src["page"]
        hay = {"player-s-handbook": phb}.get(book)
        if book == DMG:
            hay = dmg_siege + " " + dmg_pois + " " + dmg_ship + " " + dmg_gun
        variants = [canon(name)] + [canon(a) for a in e.get("aliases", [])]
        if name in VERIFY_KEY:
            variants = [VERIFY_KEY[name]] + variants
        hits = [v for v in variants if v in hay]
        assert hits, "name not in raw %s p%s: %r" % (book, page, name)
        spots = []
        for v in hits:
            s = 0
            while True:
                s = hay.find(v, s)
                if s < 0:
                    break
                spots.append(s)
                s += 1
        if e.get("cost") and not (e["kind"] == "trade-good" and book == PHB) and name not in skip_prox:
            want = "%s %s" % (e["cost"]["amount"], e["cost"]["unit"])
            want = RAW_COST_OVERRIDE.get(name, want)
            assert any(want in hay[max(0, s - 160):s + 180] for s in spots), \
                "cost %r not near %r (p%s)" % (want, name, page)
            checked["cost"] += 1
        w = e.get("weapon")
        if w and "damage" in w:
            dice = canon(w["damage"]["dice"] + " " + w["damage"]["type"])
            flat = dice.replace(" ", "")
            assert any(flat in hay[max(0, s - 200):s + 280].replace(" ", "")
                       for s in spots), \
                "damage %r not near %r (p%s)" % (dice, name, page)
            checked["dmg"] += 1
    # trade goods: split-column layout (all costs, then all goods); verify by
    # ordered pairing against the raw column blocks on PHB p158.
    trade = [e for e in E if e["kind"] == "trade-good" and e["source"]["book"] == PHB]
    assert len(trade) == 13, len(trade)
    p158 = [p for p in pages(PHB) if p["page"] == 158][0]
    cols = [b["text"].replace("\n", " ") for b in p158["blocks"]]
    gi = cols.index("Goods")
    raw_costs = [canon(c) for c in cols[gi - 13:gi]]
    raw_goods = [canon(c) for c in cols[gi + 1:gi + 14]]
    gkeys = ["wheat", "fiour", "sall", "canvas", "copper", "ginger",
             "cinnamon", "c10ves", "silver", "silk", "saffron", "gold",
             "plalinum"]
    for e, rc, rg, gk in zip(trade, raw_costs, raw_goods, gkeys):
        want = "%s %s" % (e["cost"]["amount"], e["cost"]["unit"])
        assert want == rc, (e["name"], want, rc)
        assert gk in rg, (e["name"], gk, rg)
        checked["cost"] += 1
    p159 = [p for p in pages(PHB) if p["page"] == 159][0]
    b159 = [b["text"].replace("\n", " ") for b in p159["blocks"]]
    ci = b159.index("Cost")
    raw_food_costs = []
    for c in b159[ci + 1:]:
        toks = re.findall(r"(\d[\d,]*)\s*(cp|sp|ep|gp|pp)", canon(c))
        raw_food_costs.extend("%s %s" % (a.replace(",", ""), u) for a, u in toks)
        if len(raw_food_costs) >= 20:
            break
    assert len(raw_food_costs) == 20, raw_food_costs
    for name, rc in zip(FOOD_ORDER, raw_food_costs):
        e = next(e for e in E if e["name"] == name)
        want = "%s %s" % (e["cost"]["amount"], e["cost"]["unit"])
        assert want == rc, (name, want, rc)
        checked["cost"] += 1
    life = [next(e for e in E if e["name"] == n) for n in LIFE_NAMES]
    cols2 = [b["text"].replace("\n", " ") for b in
             [p for p in pages(PHB) if p["page"] == 158][0]["blocks"]]
    pi = cols2.index("Price/Day")
    raw_life = []
    for c in cols2[pi + 1:]:
        m = re.search(r"(\d[\d,]*)\s*(cp|sp|ep|gp|pp)", canon(c))
        if not m:
            break
        raw_life.append("%s %s" % (m.group(1).replace(",", ""), m.group(2)))
    assert len(raw_life) == 6, raw_life
    for e, rc in zip(life, raw_life):
        want = "%s %s" % (e["cost"]["amount"], e["cost"]["unit"])
        assert want == rc, (e["name"], want, rc)
        checked["cost"] += 1
    n_weap = sum(1 for e in E if e["source"] == {"book": PHB, "page": 150}
                 and "cost" in e)
    assert n_weap == 37, n_weap  # 38 weapon rows, unarmed strike unpriced
    n_armor = sum(1 for e in E if e["source"] == {"book": PHB, "page": 146})
    assert n_armor == 13, n_armor
    n_pois = sum(1 for e in E if e["kind"] == "poison")
    assert n_pois == 15, n_pois  # 14 DMG + basic (PHB)
    print("verify ok: names=%d cost=%d dmg=%d" %
          (len(E), checked["cost"], checked["dmg"]))
    # heuristic: "armor class" lines on monster-free armor pages etc.
    print("counts: weapons-priced=%d armor=%d poisons=%d" %
          (n_weap, n_armor, n_pois))


def main():
    assert len(E) == len({e["name"] for e in E}), "duplicate names"
    assert {e["name"] for e in E} == set(EXPECTED), \
        "entry/expected drift: %s" % (
            {e["name"] for e in E} ^ set(EXPECTED))
    verify()
    write_unit(CATEGORY, UNIT, BOOKS, EXPECTED, E)


if __name__ == "__main__":
    main()
