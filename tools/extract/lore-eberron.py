"""Extractor for unit lore-eberron: all setting/lore content of the
Wayfinder's Guide to Eberron not covered by class/race/spell/item/feat/
rules/monster units.

Entries (name, kind, page) are curated from the book's own Contents
pages (PDF pp. 3-4) plus named chapter headings, INDEPENDENT of the body
parse. Condensed own-words prose comes from
tools/extract/summaries/lore-eberron.json. Re-running reproduces output.
"""
import re
import sys
import os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit

BOOK = "wayfinders-guide-to-eberron"

# (name, kind, page) in book order. kind per schema; setting is eberron.
META = [
    # --- chapter 1: what is Eberron (6-20)
    ("A Magical World", "setting", 6),
    ("Pulp Adventure", "other", 7),
    ("Neo-Noir Intrigue", "other", 9),
    ("The Last War", "history", 12),
    ("The Mourning", "history", 14),
    ("Ancient Mysteries", "history", 17),
    ("Draconic Prophecy", "other", 17),
    ("There's A Place for It in Eberron", "other", 19),
    # --- nations of Khorvaire (22-38)
    ("Nations of Eberron", "region", 22),
    ("Aundair", "region", 23),
    ("Queen Aurala", "npc", 23),
    ("Breland", "region", 24),
    ("King Boranel", "npc", 24),
    ("Cyre (The Mournland)", "region", 25),
    ("Lord of Blades", "npc", 25),
    ("Darguun", "region", 26),
    ("The Demon Wastes", "region", 27),
    ("Droaam", "region", 28),
    ("Sora Kell", "npc", 28),
    ("Daughters of Sora Kell", "organization", 28),
    ("The Eldeen Reaches", "region", 29),
    ("Karrnath", "region", 30),
    ("King Kaius III", "npc", 30),
    ("The Lhazaar Principalities", "region", 31),
    ("The Mror Holds", "region", 32),
    ("Q'barra", "region", 33),
    ("The Shadow Marches", "region", 34),
    ("The Talenta Plains", "region", 35),
    ("Thrane", "region", 36),
    ("Jaela Daran", "npc", 36),
    ("Valenar", "region", 37),
    ("Zilargo", "region", 38),
    ("Trust of Zilargo", "organization", 38),
    # --- everyday life & magic (39-47)
    ("Everyday Life in Khorvaire", "culture", 39),
    ("Magic in Khorvaire", "culture", 41),
    ("Magewrights", "culture", 42),
    ("Wandslingers", "culture", 43),
    ("The Magical Economy", "culture", 44),
    # --- faiths (48-52)
    ("Faiths of Khorvaire", "culture", 48),
    ("Sovereign Host", "culture", 48),
    ("Aurum", "organization", 48),
    ("The Chamber", "organization", 48),
    ("Lords of Dust", "organization", 48),
    ("Dark Six", "culture", 49),
    ("Silver Flame", "culture", 49),
    ("Blood of Vol", "culture", 50),
    ("Emerald Claw", "organization", 50),
    ("Path of Light", "culture", 51),
    ("Undying Court", "culture", 51),
    ("Cults of the Dragon Below", "culture", 52),
    # --- distant lands (52-55)
    ("Distant Lands", "region", 52),
    ("Aerenal", "region", 52),
    ("Argonnessen", "region", 53),
    ("Everice and the Frostfell", "region", 54),
    ("Sarlona", "region", 54),
    ("Riedra", "region", 54),
    ("Adar", "region", 54),
    ("Xen'drik", "region", 55),
    ("Stormreach", "settlement", 55),
    # --- above and beyond (55-58)
    ("Eberron: Above and Beyond", "setting", 55),
    ("Material Plane", "plane", 55),
    ("Daanvi: The Perfect Order", "plane", 56),
    ("Dal Quor: The Region of Dreams", "plane", 56),
    ("Dolurrh: The Realm of the Dead", "plane", 56),
    ("Fernia: The Sea of Fire", "plane", 57),
    ("Irian: The Eternal Dawn", "plane", 57),
    ("Kythri: The Churning Chaos", "plane", 57),
    ("Lamannia: The Twilight Forest", "plane", 57),
    ("Mabar: The Endless Night", "plane", 57),
    ("Risia: The Plain of Ice", "plane", 57),
    ("Shavarath: The Battleground", "plane", 57),
    ("Syrania: The Azure Sky", "plane", 57),
    ("Thelanis: The Faerie Court", "plane", 57),
    ("Xoriat: The Realm of Madness", "plane", 58),
    ("Celestials, Gods, and Fiends", "other", 58),
    ("Overlords", "creature-lore", 58),
    # --- dragonmarked houses, ch. 4 (mark section page carries house lore)
    ("House Medani", "organization", 96),
    ("House Tharashk", "organization", 97),
    ("House Vadalis", "organization", 98),
    ("House Jorasco", "organization", 99),
    ("House Ghallanda", "organization", 100),
    ("House Cannith", "organization", 101),
    ("House Orien", "organization", 102),
    ("House Sivis", "organization", 103),
    ("House Deneith", "organization", 104),
    ("House Phiarlan", "organization", 105),
    ("House Thuranni", "organization", 105),
    ("House Lyrandar", "organization", 106),
    ("House Kundarak", "organization", 108),
    ("Greater Dragonmarks", "other", 109),
    ("Aberrant Dragonmarks", "other", 111),
    ("War of the Mark", "history", 111),
    ("The Twelve", "organization", 90),
    # --- Sharn, ch. 6 (123-157)
    ("Sharn: City of Towers", "settlement", 123),
    ("The Shape of Sharn", "location", 131),
    ("Central Plateau Quarter", "location", 134),
    ("Dura Quarter", "location", 135),
    ("Menthis Plateau Quarter", "location", 136),
    ("Northedge Quarter", "location", 137),
    ("Tavick's Landing Quarter", "location", 138),
    ("Sharn: Above and Below", "location", 140),
    ("City of the Dead", "location", 140),
    ("Things to Do in Sharn", "other", 141),
    ("Criminal Activities in Sharn", "other", 144),
    ("Boromar Clan", "organization", 145),
    ("Daask", "organization", 145),
    ("House Tarkanan", "organization", 146),
    ("The Tyrants", "organization", 146),
    ("Starting Points", "other", 147),
    ("Callestan", "location", 148),
    ("Clifftop", "location", 150),
    ("Morgrave University", "location", 152),
    ("A Quick Sharn Story", "other", 155),
]


def slug(name):
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "entry"


def main():
    sums = load_summaries("lore-eberron")
    entries = []
    missing = []
    for name, kind, page in META:
        s = sums.get(slug(name))
        if not s:
            missing.append(name)
            continue
        details = [{"name": d["name"], "text": d["text"]}
                   for d in s.get("details", [])]
        entries.append({
            "id": slug(name), "name": name, "kind": kind,
            "setting": "eberron", "summary": s["summary"],
            "details": details, "tags": s.get("tags", []),
            "source": {"book": BOOK, "page": page},
            "also": [{"book": BOOK, "page": a} for a in s.get("also", [])],
        })
    if missing:
        print(f"MISSING {len(missing)} summaries: {missing}")
    expected = [name for name, _, _ in META]
    write_unit("lore", "lore-eberron", [BOOK], expected, entries)
    if missing:
        sys.exit(1)


if __name__ == "__main__":
    main()
