"""Extractor for unit lore-scag: all setting/lore content of the Sword Coast
Adventurer's Guide that is not a class/race/background/spell/rule entry.

Entries (name/kind/page) are curated from the book's Contents pages and the
setting-chapter headings (ch. 1 pp. 8-42, ch. 2 pp. 44-102), i.e. INDEPENDENT
of the summaries file. Condensed own-words prose comes from
summaries/lore-scag.json. Any entry missing there is skipped with a warning so
validate_unit catches it via `expected`.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit

BOOK = "sword-coast-adventurer-s-guide"

# (name, kind, page) in book order. kind per schema; setting is forgotten-realms.
META = [
    # ---- setting / regions: ch.1 Toril and its lands ----
    ("The Sword Coast and the North", "region", 8),
    ("The Western Heartlands", "region", 8),
    ("The Savage Frontier", "region", 8),
    ("Toril", "setting", 10),
    ("Faerun", "setting", 10),
    ("Amn", "region", 10),
    ("Calimshan", "region", 10),
    ("Chult", "region", 10),
    ("Dambrath", "region", 11),
    ("Elfharrow", "region", 11),
    ("Halruaa", "region", 11),
    ("The Lake of Steam", "location", 12),
    ("Luiren", "region", 12),
    ("Tethyr", "region", 12),
    ("Aglarond", "region", 12),
    ("Chessenta", "region", 12),
    ("Cormyr", "region", 12),
    ("The Cold Lands", "region", 12),
    ("The Dalelands", "region", 13),
    ("The Hordelands", "region", 13),
    ("Impiltur", "region", 13),
    ("The Moonsea", "region", 13),
    ("Mulhorand", "region", 13),
    ("Rashemen", "region", 13),
    ("Sembia", "region", 13),
    ("Thay", "region", 14),
    ("Thesk", "region", 14),
    ("Turmish", "region", 14),
    ("Tymanther", "region", 14),
    ("Unther", "region", 15),
    ("Westgate", "settlement", 15),
    ("Kara-Tur", "region", 15),
    ("Zakhara", "region", 15),
    ("Beyond the Trackless Sea", "other", 15),
    ("Regions of the Realms", "other", 12),
    ("Coin of the Realms", "other", 14),
    # ---- history ----
    ("The Days of Thunder", "history", 16),
    ("The First Flowering", "history", 17),
    ("The First Sundering", "history", 17),
    ("The Crown Wars", "history", 17),
    ("The Descent of the Drow", "history", 17),
    ("The Age of Humanity", "history", 17),
    ("The Rise and Fall of Netheril", "history", 17),
    ("The Great Cities", "history", 17),
    ("The Present Age", "history", 18),
    ("The Time of Troubles", "history", 18),
    ("The Return of Netheril", "history", 18),
    ("The Spellplague", "history", 18),
    ("The Second Sundering", "history", 18),
    ("Time in the Realms", "history", 15),
    ("Special Calendar Days", "history", 15),
    ("The Shifting of the Seasons", "history", 16),
    ("Ruined Kingdoms of the North", "history", 49),
    ("The Legend of Knucklebones, Skull Bowling, and the Empty Throne", "history", 32),
    ("The Legend of Tyche and Her Twin Daughters", "history", 41),
    # ---- magic / religion lore ----
    ("Magic in the Realms", "other", 19),
    ("The Weave", "other", 19),
    ("Supernatural Powers and Psionics", "other", 19),
    ("Magic Items", "other", 19),
    ("Mythals", "other", 20),
    ("Weave-Affecting Magic", "other", 20),
    ("Religion in the Realms", "other", 20),
    ("Forms of Worship", "other", 20),
    ("The Afterlife", "other", 21),
    ("Religious Institutions", "other", 21),
    ("Divine Magic", "other", 24),
    ("The Gods of Faerun", "other", 24),
    ("The Gods of Mulhorand", "other", 42),
    # ---- deities (Faerunian pantheon table p. 22 + sections pp. 25-42) ----
    ("Akadi", "deity", 22),
    ("Amaunator", "deity", 25),
    ("Asmodeus", "deity", 25),
    ("Auril", "deity", 26),
    ("Azuth", "deity", 26),
    ("Bane", "deity", 27),
    ("Beshaba", "deity", 27),
    ("Bhaal", "deity", 28),
    ("Chauntea", "deity", 28),
    ("Cyric", "deity", 28),
    ("Deneir", "deity", 29),
    ("Eldath", "deity", 29),
    ("Gond", "deity", 29),
    ("Grumbar", "deity", 22),
    ("Gwaeron Windstrom", "deity", 30),
    ("Helm", "deity", 30),
    ("Hoar", "deity", 30),
    ("Ilmater", "deity", 31),
    ("Istishia", "deity", 22),
    ("Jergal", "deity", 31),
    ("Kelemvor", "deity", 32),
    ("Kossuth", "deity", 22),
    ("Lathander", "deity", 33),
    ("Leira", "deity", 33),
    ("Lliira", "deity", 34),
    ("Loviatar", "deity", 34),
    ("Malar", "deity", 34),
    ("Mask", "deity", 34),
    ("Mielikki", "deity", 35),
    ("Milil", "deity", 35),
    ("Myrkul", "deity", 36),
    ("Mystra", "deity", 36),
    ("Oghma", "deity", 36),
    ("The Red Knight", "deity", 37),
    ("Savras", "deity", 37),
    ("Selune", "deity", 37),
    ("Shar", "deity", 37),
    ("Silvanus", "deity", 38),
    ("Sune", "deity", 38),
    ("Talona", "deity", 39),
    ("Talos", "deity", 39),
    ("Tempus", "deity", 39),
    ("Torm", "deity", 40),
    ("Tymora", "deity", 40),
    ("Tyr", "deity", 41),
    ("Umberlee", "deity", 41),
    ("Valkur", "deity", 22),
    ("Waukeen", "deity", 42),
    ("The Faerunian Pantheon", "other", 22),
    ("The Dwarven Pantheon", "other", 23),
    ("The Elven Pantheon", "other", 24),
    ("The Drow Pantheon", "other", 24),
    ("The Halfling Pantheon", "other", 24),
    # ---- factions ----
    ("The Lords' Alliance", "faction", 44),
    ("The Harpers", "faction", 124),
    ("The Moonstars", "organization", 125),
    ("The Emerald Enclave", "faction", 128),
    ("The Order of the Gauntlet", "faction", 148),
    ("The Zhentarim", "faction", 79),
    # ---- ch.2 settlements / locations ----
    ("Amphail", "settlement", 44),
    ("Baldur's Gate", "settlement", 46),
    ("Daggerford", "settlement", 48),
    ("Longsaddle", "settlement", 49),
    ("Everbright", "location", 51),
    ("Mirabar", "settlement", 51),
    ("Neverwinter", "settlement", 52),
    ("Silverymoon", "settlement", 54),
    ("Waterdeep", "settlement", 56),
    ("Yartar", "settlement", 58),
    ("Dwarfholds of the North", "region", 59),
    ("Citadel Adbar", "settlement", 60),
    ("Citadel Felbarr", "settlement", 61),
    ("Gauntlgrym", "settlement", 62),
    ("Ironmaster", "settlement", 63),
    ("Mithral Hall", "settlement", 64),
    ("Sundabar", "settlement", 65),
    ("Thornhold", "location", 66),
    ("Island Kingdoms", "region", 67),
    ("Mintarn", "location", 67),
    ("The Moonshaes", "region", 68),
    ("The Northlander Isles", "region", 70),
    ("Orlumbor", "location", 71),
    ("The Southern Isles", "region", 71),
    ("Evermeet", "location", 73),
    ("Independent Realms", "region", 74),
    ("Boareskyr Bridge", "location", 74),
    ("Candlekeep", "location", 75),
    ("Darkhold", "location", 78),
    ("Elturgard", "region", 80),
    ("Fort Morninglord", "location", 81),
    ("Elturel", "settlement", 82),
    ("Evereska", "settlement", 83),
    ("The Fields of the Dead", "location", 84),
    ("Dragonspear Castle", "location", 84),
    ("The Trollclaws", "location", 84),
    ("Hartsvale", "region", 85),
    ("Helm's Hold", "settlement", 86),
    ("The High Forest", "location", 87),
    ("The High Moor", "location", 87),
    ("Najara", "region", 89),
    ("The Serpent Hills", "location", 90),
    ("Marsh of Chelimber", "location", 90),
    ("The Forest of Wyrms", "location", 91),
    ("The Trielta Hills", "location", 91),
    ("Hardbuckler", "settlement", 92),
    ("Uthgardt Lands", "region", 93),
    ("The Uthgardt", "culture", 93),
    ("Lost Tribes of the Uthgardt", "history", 95),
    ("Warlock's Crypt", "location", 95),
    ("Luskan", "settlement", 96),
    ("Icewind Dale", "region", 99),
    ("The Underdark", "region", 100),
    ("Gracklstugh", "settlement", 100),
    ("Mantol-Derith", "location", 101),
    ("Menzoberranzan", "settlement", 102),
    ("Blingdenstone", "settlement", 102),
    # ---- peoples / creature lore ----
    ("Peoples of the Underdark", "culture", 100),
    ("Orcs of Many-Arrows", "creature-lore", 9),
    ("The Ogres of Hartsvale", "creature-lore", 85),
    # ---- notable NPCs ----
    ("Laeral Silverhand", "npc", 8),
    ("Dagult Neverember", "npc", 8),
    ("Taern Hornblade", "npc", 8),
    ("Ulder Ravengard", "npc", 8),
    ("Lady Morwen", "npc", 48),
    ("Alustriel Silverhand", "npc", 55),
    ("Khelben Blackstaff", "npc", 125),
    ("The Pereghost", "npc", 79),
    ("Szass Tam", "npc", 14),
    ("King Jarant", "npc", 90),
    ("Dhosun Silverscale", "npc", 90),
    ("Thavus Kreeg", "npc", 81),
    ("King Grauman", "npc", 85),
    # ---- sidebars ----
    ("Note to the DM: Making the Realms Yours", "other", 45),
    # ---- ch.4 class lore: Faerunian orders and groups ----
    ("Bardic Colleges", "organization", 124),
    ("Druid Circles", "organization", 127),
    ("Monastic Orders", "organization", 130),
    ("Paladin Orders", "organization", 133),
    ("Wizardly Groups", "organization", 141),
]

ALSO = {
    "Laeral Silverhand": [55, 56, 58, 125],
    "The Harpers": [148],
    "The Emerald Enclave": [148],
    "The Order of the Gauntlet": [32],
    "The Zhentarim": [148],
    "The Lords' Alliance": [148],
    "Kossuth": [126],
    "Bardic Colleges": [125],
    "Druid Circles": [128],
    "Monastic Orders": [131],
    "Wizardly Groups": [142],
}


def slug(name):
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s


def main():
    sums = load_summaries("lore-scag")
    entries = []
    missing = []
    for name, kind, page in META:
        s = sums.get(name)
        if not s:
            missing.append(name)
            continue
        entries.append({
            "id": slug(name),
            "name": name,
            "kind": kind,
            "setting": "forgotten-realms",
            "summary": s["summary"],
            "details": s.get("details", []),
            "tags": s.get("tags", []),
            "source": {"book": BOOK, "page": page},
            "also": [{"book": BOOK, "page": p} for p in ALSO.get(name, [])],
        })
    if missing:
        print(f"WARNING: {len(missing)} entries without summaries: {missing}")
    expected = [name for name, _, _ in META]
    write_unit("lore", "lore-scag", [BOOK], expected, entries)


if __name__ == "__main__":
    main()
