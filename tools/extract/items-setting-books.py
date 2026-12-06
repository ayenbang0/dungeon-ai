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
BOOKS = ["ancestral-weapons-final-v1-2", "volo-s-guide-to-monsters", "mordenkainen-s-tome-of-foes"]
ANCESTRAL = "ancestral-weapons-final-v1-2"
VOLO = "volo-s-guide-to-monsters"
MORD = "mordenkainen-s-tome-of-foes"

# (summary key, name, aliases, kind, rarity, attunement, weapon-or-armor, magic dict, source book, pdf page)
ENTRIES = [
    ("Griffon's Rest (Uncommon)", "Griffon's Rest (Uncommon)", ["Griffon's Rest"], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Rare)", "Griffon's Rest (Rare)", ["Griffon's Rest"], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Very Rare)", "Griffon's Rest (Very Rare)", ["Griffon's Rest"], "magic-weapon", "very rare",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 1, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Griffon's Rest (Legendary)", "Griffon's Rest (Legendary)", ["Griffon's Rest"], "magic-weapon", "legendary",
     {"required": True}, {"category": "martial", "melee": True}, {"bonus": 3, "baseItem": "longsword"}, ANCESTRAL, 26),
    ("Keshykiin Ilmaa (Uncommon)", "Keshykiin Ilmaa (Uncommon)", ["Keshykiin Ilmaa"], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Rare)", "Keshykiin Ilmaa (Rare)", ["Keshykiin Ilmaa"], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Very Rare)", "Keshykiin Ilmaa (Very Rare)", ["Keshykiin Ilmaa"], "magic-weapon", "very rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Keshykiin Ilmaa (Legendary)", "Keshykiin Ilmaa (Legendary)", ["Keshykiin Ilmaa"], "magic-weapon", "legendary",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "glaive"}, ANCESTRAL, 27),
    ("Staff of the Homing Tree (Uncommon)", "Staff of the Homing Tree (Uncommon)", ["Staff of the Homing Tree"],
     "magic-weapon", "uncommon", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Rare)", "Staff of the Homing Tree (Rare)", ["Staff of the Homing Tree"],
     "magic-weapon", "rare", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Very Rare)", "Staff of the Homing Tree (Very Rare)", ["Staff of the Homing Tree"],
     "magic-weapon", "very rare", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("Staff of the Homing Tree (Legendary)", "Staff of the Homing Tree (Legendary)", ["Staff of the Homing Tree"],
     "magic-weapon", "legendary", {"required": True}, {"category": "simple", "melee": True},
     {"baseItem": "quarterstaff"}, ANCESTRAL, 28),
    ("The Windblade (Uncommon)", "The Windblade (Uncommon)", ["The Windblade", "Windblade"], "magic-weapon", "uncommon",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Rare)", "The Windblade (Rare)", ["The Windblade", "Windblade"], "magic-weapon", "rare",
     {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Very Rare)", "The Windblade (Very Rare)", ["The Windblade", "Windblade"], "magic-weapon",
     "very rare", {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("The Windblade (Legendary)", "The Windblade (Legendary)", ["The Windblade", "Windblade"], "magic-weapon",
     "legendary", {"required": True}, {"category": "martial", "melee": True}, {"baseItem": "shortsword"}, ANCESTRAL, 29),
    ("Mind Blade", "Mind Blade", [], "magic-weapon", "rare",
     {"required": True, "by": "a specific mind flayer or one of its thralls"}, {"category": "martial", "melee": True},
     {"baseItem": "any sword"}, VOLO, 82),
    ("Mind Carapace Armor", "Mind Carapace Armor", [], "magic-armor", "uncommon",
     {"required": True, "by": "a specific mind flayer or one of its thralls"}, None,
     {"baseItem": "any heavy armor"}, VOLO, 82),
    ("Mind Lash", "Mind Lash", [], "magic-weapon", "rare",
     {"required": True, "by": "a mind flayer"}, {"category": "martial", "melee": True}, {"baseItem": "whip"}, VOLO, 82),
    ("Shield of Far Sight", "Shield of Far Sight", [], "magic-armor", "rare", None, None,
     {"baseItem": "shield"}, VOLO, 82),
    ("Greater Silver Sword", "Greater Silver Sword", [], "magic-weapon", "legendary",
     {"required": True, "by": "a creature that has psionic ability"}, {"category": "martial", "melee": True},
     {"bonus": 3, "baseItem": "greatsword"}, MORD, 90),
    ("Silver Sword", "Silver Sword", [], "magic-weapon", None, None, {"category": "martial", "melee": True},
     {"bonus": 3, "baseItem": "greatsword"}, MORD, 90),
    ("Infernal Tack", "Infernal Tack", [], "wondrous", "legendary",
     {"required": True, "by": "a creature of evil alignment"}, None, None, MORD, 168),
    ("Wand of Orcus", "Wand of Orcus", [], "wand", None, None, None,
     {"charges": {"max": 7, "recharge": "1d4+3 at dawn"}}, MORD, 154),
]

EXPECTED = [
    # Ancestral Weapons Ch. 6 contents: four example weapons
    "Griffon's Rest", "Keshykiin Ilmaa", "Staff of the Homing Tree", "The Windblade",
    # Volo's magic items: headings on p.82 ("MIND BLADE", "MIND CARAPACE ARMOR", "MIND LASH", "SHIELD OF FAR SIGHT")
    "Mind Blade", "Mind Carapace Armor", "Mind Lash", "Shield of Far Sight",
    # Mordenkainen's magic-item headings: "MAGIC ITEM: GREATER SILVER SWORD" (p.90), "MAGIC ITEM: INFERNAL TACK" (p.168),
    # "SILVER SWORDS" (p.90), "Wand of Orcus" statblock (p.154)
    "Greater Silver Sword", "Silver Sword", "Infernal Tack", "Wand of Orcus",
]


def build():
    summaries = load_summaries(UNIT)
    entries = []
    for key, name, aliases, kind, rarity, attunement, weapon, magic, book, page in ENTRIES:
        summary = summaries[key]["summary"]
        e = {"name": name, "aliases": aliases, "kind": kind, "summary": summary,
             "source": {"book": book, "page": page}, "also": []}
        if rarity:
            e["rarity"] = rarity
        if attunement:
            e["attunement"] = attunement
        if weapon:
            e["weapon"] = {**weapon, "properties": []}
        if magic:
            e["magic"] = {**magic, "properties": []}
        entries.append(e)
    write_unit("items", UNIT, BOOKS, EXPECTED, entries)


if __name__ == "__main__":
    build()
