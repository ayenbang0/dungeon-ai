"""Builds data/items/items-setting-books.json.

Mechanical facts (rarity, bonus, attunement, page, base item) are entered from the printed
stat blocks on the listed PDF pages; condensed prose comes from summaries/items-setting-books.json.
Re-running reproduces the same output. Scope is limited to the books and pages listed in notes/items-setting-books.md.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import load_summaries, write_unit  # noqa: E402

UNIT = "items-setting-books"
BOOKS = ["ancestral-weapons-final-v1-2", "volo-s-guide-to-monsters", "mordenkainen-s-tome-of-foes",
         "guildmasters-guide-to-ravnica", "wayfinders-guide-to-eberron"]
ANCESTRAL = "ancestral-weapons-final-v1-2"
VOLO = "volo-s-guide-to-monsters"
MORD = "mordenkainen-s-tome-of-foes"
GGR = "guildmasters-guide-to-ravnica"
WGE = "wayfinders-guide-to-eberron"

# (summary key, name, aliases, kind, rarity, attunement, weapon-or-armor, magic dict, source book, pdf page)
ENTRIES = [
    ("Griffon's Rest (Uncommon)", "Griffon's Rest (Uncommon)", [], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Rare)", "Griffon's Rest (Rare)", [], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Very Rare)", "Griffon's Rest (Very Rare)", [], "magic-weapon", "very rare",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Legendary)", "Griffon's Rest (Legendary)", [], "magic-weapon", "legendary",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 3, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Keshykiin Ilmaa (Uncommon)", "Keshykiin Ilmaa (Uncommon)", [], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Rare)", "Keshykiin Ilmaa (Rare)", [], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Very Rare)", "Keshykiin Ilmaa (Very Rare)", [], "magic-weapon", "very rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Legendary)", "Keshykiin Ilmaa (Legendary)", [], "magic-weapon", "legendary",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Staff of the Homing Tree (Uncommon)", "Staff of the Homing Tree (Uncommon)", [],
     "magic-weapon", "uncommon", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Rare)", "Staff of the Homing Tree (Rare)", [],
     "magic-weapon", "rare", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Very Rare)", "Staff of the Homing Tree (Very Rare)", [],
     "magic-weapon", "very rare", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Legendary)", "Staff of the Homing Tree (Legendary)", [],
     "magic-weapon", "legendary", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("The Windblade (Uncommon)", "The Windblade (Uncommon)", [], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Rare)", "The Windblade (Rare)", [], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Very Rare)", "The Windblade (Very Rare)", [], "magic-weapon",
     "very rare", {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Legendary)", "The Windblade (Legendary)", [], "magic-weapon",
     "legendary", {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    # Base entries for the four example weapons (each heading prints four tier versions, pp.26-29)
    ("Griffon's Rest", "Griffon's Rest", [], "magic-weapon", "varies",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "longsword"}, ANCESTRAL, 26),
    ("Keshykiin Ilmaa", "Keshykiin Ilmaa", [], "magic-weapon", "varies",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Staff of the Homing Tree", "Staff of the Homing Tree", [], "magic-weapon", "varies",
     {"required": True}, {"category": "simple", "melee": True}, {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("The Windblade", "The Windblade", ["Windblade"], "magic-weapon", "varies",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("Mind Blade", "Mind Blade", [], "magic-weapon", "rare",
     {"required": True, "by": "a specific mind flayer or one of its thralls"}, {"category": "martial", "melee": True},
     {"baseItem": "any sword"}, VOLO, 82),
    ("Mind Carapace Armor", "Mind Carapace Armor", [], "magic-armor", "uncommon",
     {"required": True, "by": "a specific mind flayer or one of its thralls"}, None,
     {"baseItem": "any heavy armor"}, VOLO, 82),
    ("Mind Lash", "Mind Lash", [], "magic-weapon", "rare",
     {"required": True, "by": "a mind flayer"}, {"category": "martial", "melee": True}, {"baseItem": "whip"}, VOLO, 82),
    ("Shield of Far Sight", "Shield of Far Sight", [], "shield", "rare", None, None,
     {"baseItem": "shield"}, VOLO, 82),
    ("Greater Silver Sword", "Greater Silver Sword", [], "magic-weapon", "legendary",
     {"required": True, "by": "a creature that has psionic ability"}, {"category": "martial", "melee": True},
     {"bonus": 3, "baseItem": "greatsword"}, MORD, 90),
    ("Silver Sword", "Silver Sword", [], "magic-weapon", None, None, {"category": "martial", "melee": True},
     {"bonus": 3, "baseItem": "greatsword"}, MORD, 90),
    ("Infernal Tack", "Infernal Tack", [], "wondrous", "legendary",
     {"required": True, "by": "a creature of evil alignment"}, None, None, MORD, 168),
    ("Wand of Orcus", "Wand of Orcus", [], "wand", None, None, None,
     {"charges": {"max": 7, "recharge": "1d4 + 3 charges daily at dawn"}}, MORD, 154),
    # ---- Guildmasters' Guide to Ravnica ch.5 "Magic Item Descriptions" (PDF pp.178-182; type lines read from the text layer)
    ("Guild Keyrune", "Guild Keyrune", [], "wondrous", "varies",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Azorius Keyrune", "Azorius Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Boros Keyrune", "Boros Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Dimir Keyrune", "Dimir Keyrune", [], "wondrous", "very rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Golgari Keyrune", "Golgari Keyrune", [], "wondrous", "very rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Gruul Keyrune", "Gruul Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Izzet Keyrune", "Izzet Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 178),
    ("Orzhov Keyrune", "Orzhov Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 179),
    ("Rakdos Keyrune", "Rakdos Keyrune", [], "wondrous", "uncommon",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 179),
    ("Selesnya Keyrune", "Selesnya Keyrune", [], "wondrous", "rare",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 179),
    ("Simic Keyrune", "Simic Keyrune", [], "wondrous", "uncommon",
     {"required": True, "by": "a member of the keyrune's guild"}, None, None, GGR, 179),
    ("Guild Signet", "Guild Signet", [], "ring", "uncommon", {"required": True}, None,
     {"charges": {"max": 3, "recharge": "1d3 expended charges daily at dawn"}}, GGR, 179),
    ("Illusionist's Bracers", "Illusionist's Bracers", [], "wondrous", "very rare",
     {"required": True, "by": "a spellcaster"}, None, None, GGR, 179),
    ("Mizzium Apparatus", "Mizzium Apparatus", [], "wondrous", "uncommon",
     {"required": True, "by": "a sorcerer, warlock, or wizard"}, None, None, GGR, 180),
    ("Mizzium Armor", "Mizzium Armor", [], "magic-armor", "rare", None, None,
     {"baseItem": "any medium or heavy, but not hide"}, GGR, 180),
    ("Mizzium Mortar", "Mizzium Mortar", [], "wondrous", "rare", None, None,
     {"charges": {"max": 4, "recharge": "1d4 expended charges daily at dawn"}}, GGR, 180),
    ("Moodmark Paint", "Moodmark Paint", [], "wondrous", "common", None, None, None, GGR, 181),
    ("Pariah's Shield", "Pariah's Shield", [], "shield", "rare", {"required": True}, None,
     {"baseItem": "shield"}, GGR, 181),
    ("Peregrine Mask", "Peregrine Mask", [], "wondrous", "very rare", {"required": True}, None, None, GGR, 181),
    ("Pyroconverger", "Pyroconverger", [], "wondrous", "uncommon", {"required": True}, None, None, GGR, 181),
    ("Rakdos Riteknife", "Rakdos Riteknife", [], "magic-weapon", "legendary", {"required": True},
     {"category": "simple", "melee": True}, {"bonus": 1, "baseItem": "dagger"}, GGR, 181),
    ("Skyblinder Staff", "Skyblinder Staff", [], "staff", "uncommon", {"required": True}, None,
     {"bonus": 1}, GGR, 182),
    ("Spies' Murmur", "Spies' Murmur", [], "wondrous", "uncommon", {"required": True}, None, None, GGR, 182),
    ("Sunforger", "Sunforger", [], "magic-weapon", "rare", {"required": True},
     {"category": "martial", "melee": True}, {"bonus": 2, "baseItem": "warhammer"}, GGR, 182),
    ("Sword of the Paruns", "Sword of the Paruns", [], "magic-weapon", "very rare", {"required": True},
     {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, GGR, 182),
    ("Voyager Staff", "Voyager Staff", [], "staff", "very rare", {"required": True, "by": "a spellcaster"}, None,
     {"bonus": 1, "charges": {"max": 10, "recharge": "1d6 + 4 expended charges daily at dawn"}}, GGR, 182),
    # ---- Wayfinder's Guide to Eberron ch.5 (PDF pp.114-122; text layer garbled, read from page images)
    ("Imbued Wood", "Imbued Wood", [], "wondrous", "common", {"required": True}, None, None, WGE, 114),
    ("Orb of Shielding", "Orb of Shielding", [], "wondrous", "common", {"required": True}, None, None, WGE, 114),
    ("Band of Loyalty", "Band of Loyalty", [], "ring", "common", {"required": True}, None, None, WGE, 115),
    ("Cleansing Stone", "Cleansing Stone", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Everbright Lantern", "Everbright Lantern", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Feather Token", "Feather Token", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Glamerweave", "Glamerweave", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Shiftweave", "Shiftweave", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Spellshard", "Spellshard", [], "wondrous", "common", None, None, None, WGE, 115),
    ("Bag of Bounty", "Bag of Bounty", [], "wondrous", "uncommon", None, None, None, WGE, 116),
    ("Inquisitive's Goggles", "Inquisitive's Goggles", [], "wondrous", "uncommon",
     {"required": True, "by": "a creature with the Mark of Finding"}, None, None, WGE, 116),
    ("Keycharm", "Keycharm", [], "wondrous", "common", None, None, None, WGE, 116),
    ("Rings of Shared Suffering", "Rings of Shared Suffering", ["Ring of Shared Suffering"], "ring", "uncommon",
     {"required": True}, None, None, WGE, 117),
    ("Scribe's Pen", "Scribe's Pen", [], "wondrous", "common", None, None, None, WGE, 117),
    ("Wheel of Wind and Water", "Wheel of Wind and Water", [], "wondrous", "uncommon", None, None, None, WGE, 117),
    ("Dimensional Seal", "Dimensional Seal", [], "other", "legendary", None, None, None, WGE, 118),
    ("Mabaran Resonator", "Mabaran Resonator", [], "other", "legendary", {"required": True}, None, None, WGE, 118),
    ("Master's Call", "Master's Call", [], "other", "legendary", None, None, None, WGE, 119),
    ("Spell Sink", "Spell Sink", [], "other", "legendary", None, None, None, WGE, 119),
    ("Storm Spire", "Storm Spire", [], "other", "very rare",
     {"required": True, "by": "a creature with the Greater Mark of Storms"}, None, None, WGE, 119),
    ("Armblade", "Armblade", [], "magic-weapon", "common", {"required": True, "by": "a warforged"}, None,
     {"baseItem": "any one-handed melee weapon"}, WGE, 120),
    ("Docent", "Docent", [], "sentient", "rare", {"required": True, "by": "a warforged"}, None, None, WGE, 120),
    ("Wand Sheath", "Wand Sheath", [], "wondrous", "common", {"required": True, "by": "a warforged"}, None, None, WGE, 122),
]

EXPECTED = [
    # Ancestral Weapons Ch. 6 contents: four example weapons
    "Griffon's Rest", "Keshykiin Ilmaa", "Staff of the Homing Tree", "The Windblade",
    # Volo's magic items: headings on p.82 ("MIND BLADE", "MIND CARAPACE ARMOR", "MIND LASH", "SHIELD OF FAR SIGHT")
    "Mind Blade", "Mind Carapace Armor", "Mind Lash", "Shield of Far Sight",
    # Mordenkainen's magic-item headings: "MAGIC ITEM: GREATER SILVER SWORD" (p.90), "MAGIC ITEM: INFERNAL TACK" (p.168),
    # "SILVER SWORDS" (p.90), "Wand of Orcus" statblock (p.154)
    "Greater Silver Sword", "Silver Sword", "Infernal Tack", "Wand of Orcus",
    # GGR ch.5: the guild item tables (pp.176-178, by guild) and General Items table (p.175)
    "Azorius Keyrune", "Boros Keyrune", "Dimir Keyrune", "Golgari Keyrune", "Gruul Keyrune", "Izzet Keyrune",
    "Orzhov Keyrune", "Rakdos Keyrune", "Selesnya Keyrune", "Simic Keyrune", "Guild Signet",
    "Illusionist's Bracers", "Mizzium Apparatus", "Mizzium Armor", "Mizzium Mortar", "Moodmark Paint",
    "Pariah's Shield", "Peregrine Mask", "Pyroconverger", "Rakdos Riteknife", "Skyblinder Staff", "Spies' Murmur",
    "Sunforger", "Sword of the Paruns", "Voyager Staff",
    # Wayfinder's Guide ch.5 item headings, pp.114-122 (read from page images)
    "Imbued Wood", "Orb of Shielding", "Band of Loyalty", "Cleansing Stone", "Everbright Lantern", "Feather Token",
    "Glamerweave", "Shiftweave", "Spellshard", "Bag of Bounty", "Inquisitive's Goggles", "Keycharm",
    "Rings of Shared Suffering", "Scribe's Pen", "Wheel of Wind and Water", "Dimensional Seal",
    "Mabaran Resonator", "Master's Call", "Spell Sink", "Storm Spire", "Armblade", "Docent", "Wand Sheath",
]

# Extra fields printed on the page (GGR p.180: the apparatus "weighs 8 pounds").
EXTRA = {"Mizzium Apparatus": {"weight": 8}}


def build():
    summaries = load_summaries(UNIT)
    entries = []
    for key, name, aliases, kind, rarity, attunement, weapon, magic, book, page in ENTRIES:
        summary = summaries[key]["summary"]
        props = summaries[key].get("properties", [])
        e = {"name": name, "aliases": aliases, "kind": kind, "summary": summary,
             "source": {"book": book, "page": page}, "also": []}
        if rarity:
            e["rarity"] = rarity
        if attunement:
            e["attunement"] = attunement
        if weapon:
            e["weapon"] = {**weapon, "properties": []}
        if magic or props:
            e["magic"] = {**(magic or {}), "properties": props}
        e.update(EXTRA.get(name, {}))
        entries.append(e)
    write_unit("items", UNIT, BOOKS, EXPECTED, entries)


if __name__ == "__main__":
    build()
