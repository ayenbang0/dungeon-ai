"""Extractor for unit lore-ravnica-mtof-volo: setting/lore content of
Guildmasters' Guide to Ravnica, Mordenkainen's Tome of Foes (lore chapters),
Volo's Guide to Monsters (ch. 1 ecology essays), EEPC (Elemental Evil framing),
DMG (ch. 1-2 planar/divine cosmology) and the Tortle Package (Snout of Omgar).

Entries (name/kind/page) are curated from each book's Contents pages and the
chapter headings themselves, INDEPENDENT of the summaries file. Condensed
own-words prose comes from summaries/lore-ravnica-mtof-volo.json. Any entry
missing there is skipped with a warning so validate_unit catches it via
`expected`.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit

GGR = "guildmasters-guide-to-ravnica"
MTOF = "mordenkainen-s-tome-of-foes"
VOLO = "volo-s-guide-to-monsters"
EEPC = "elemental-evil-player-s-companion"
DMG = "dungeon-master-s-guide"
TORTLE = "the-tortle-package"

# (name, kind, setting, book, page) in book order.
META = [
    # ---- Ravnica: setting overview ----
    ("Ravnica, City of Guilds", "setting", "ravnica", GGR, 6),
    ("History of Ravnica", "history", "ravnica", GGR, 7),
    ("The Guildpact", "other", "ravnica", GGR, 7),
    ("Life in the Big City", "culture", "ravnica", GGR, 8),
    # ---- Ravnica: the ten guilds ----
    ("Azorius Senate", "faction", "ravnica", GGR, 32),
    ("Boros Legion", "faction", "ravnica", GGR, 38),
    ("House Dimir", "faction", "ravnica", GGR, 45),
    ("Golgari Swarm", "faction", "ravnica", GGR, 51),
    ("Gruul Clans", "faction", "ravnica", GGR, 58),
    ("Izzet League", "faction", "ravnica", GGR, 64),
    ("Orzhov Syndicate", "faction", "ravnica", GGR, 71),
    ("Cult of Rakdos", "faction", "ravnica", GGR, 77),
    ("Selesnya Conclave", "faction", "ravnica", GGR, 84),
    ("Simic Combine", "faction", "ravnica", GGR, 91),
    # ---- Ravnica: guildmasters ----
    ("Isperia the Infallible", "npc", "ravnica", GGR, 33),
    ("Aurelia", "npc", "ravnica", GGR, 39),
    ("Lazav", "npc", "ravnica", GGR, 50),
    ("Jarad vod Savo", "npc", "ravnica", GGR, 52),
    ("Borborygmos", "npc", "ravnica", GGR, 59),
    ("Niv-Mizzet", "npc", "ravnica", GGR, 65),
    ("The Obzedat", "npc", "ravnica", GGR, 72),
    ("Rakdos", "npc", "ravnica", GGR, 78),
    ("Trostani", "npc", "ravnica", GGR, 85),
    ("Zegana", "npc", "ravnica", GGR, 92),
    # ---- Ravnica: geography ----
    ("The Tenth District", "region", "ravnica", GGR, 99),
    ("Precinct One", "settlement", "ravnica", GGR, 103),
    ("Precinct Two", "settlement", "ravnica", GGR, 106),
    ("Precinct Three", "settlement", "ravnica", GGR, 109),
    ("Precinct Four", "settlement", "ravnica", GGR, 112),
    ("Precinct Five", "settlement", "ravnica", GGR, 115),
    ("Precinct Six", "settlement", "ravnica", GGR, 119),
    ("Beneath the Streets", "location", "ravnica", GGR, 100),
    # ---- Ravnica: planeswalkers, adventures ----
    ("Planeswalkers on Ravnica", "other", "ravnica", GGR, 8),
    ("Guild-Based Adventures", "other", "ravnica", GGR, 123),
    ("Krenko's Way", "other", "ravnica", GGR, 161),
    # ---- MToF: Blood War ----
    ("The Blood War", "plane", "general", MTOF, 6),
    ("Asmodeus", "deity", "general", MTOF, 10),
    ("Zariel", "npc", "general", MTOF, 11),
    ("Dispater", "npc", "general", MTOF, 12),
    ("Mammon", "npc", "general", MTOF, 13),
    ("Fierna and Belial", "npc", "general", MTOF, 13),
    ("Levistus", "npc", "general", MTOF, 14),
    ("Glasya", "npc", "general", MTOF, 15),
    ("Geryon", "npc", "general", MTOF, 15),
    ("Baalzebul", "npc", "general", MTOF, 16),
    ("Mephistopheles", "npc", "general", MTOF, 17),
    ("Baphomet", "npc", "general", MTOF, 28),
    ("Demogorgon", "npc", "general", MTOF, 28),
    ("Fraz-Urb'luu", "npc", "general", MTOF, 29),
    ("Graz'zt", "npc", "general", MTOF, 29),
    ("Juiblex", "npc", "general", MTOF, 30),
    ("Orcus", "npc", "general", MTOF, 30),
    ("Yeenoghu", "npc", "general", MTOF, 30),
    ("Zuggtmoy", "npc", "general", MTOF, 30),
    # ---- MToF: elves, dwarves, gith, small folk ----
    ("The Elven Diaspora", "history", "general", MTOF, 36),
    ("Living in Reverie", "culture", "general", MTOF, 36),
    ("The Seldarine", "other", "general", MTOF, 43),
    ("The Drow", "creature-lore", "general", MTOF, 51),
    ("The Raven Queen and the Shadar-kai", "deity", "general", MTOF, 59),
    ("The Deep Roots of War", "history", "general", MTOF, 66),
    ("Dwarven Religion", "other", "general", MTOF, 73),
    ("The Duergar", "creature-lore", "general", MTOF, 78),
    ("The Gith and Their Endless War", "history", "general", MTOF, 86),
    ("The Githyanki", "creature-lore", "general", MTOF, 88),
    ("The Githzerai", "creature-lore", "general", MTOF, 94),
    ("Halflings", "culture", "general", MTOF, 100),
    ("Halfling Gods", "other", "general", MTOF, 103),
    ("Gnomes", "culture", "general", MTOF, 107),
    ("Gnome Gods", "other", "general", MTOF, 111),
    # ---- Volo ch. 1 ecology essays ----
    ("Beholders", "creature-lore", "forgotten-realms", VOLO, 6),
    ("Giants of the Realms", "creature-lore", "forgotten-realms", VOLO, 19),
    ("Gnolls", "creature-lore", "forgotten-realms", VOLO, 33),
    ("Goblinoids", "creature-lore", "forgotten-realms", VOLO, 40),
    ("Hags", "creature-lore", "forgotten-realms", VOLO, 52),
    ("Kobolds", "creature-lore", "forgotten-realms", VOLO, 63),
    ("Mind Flayers", "creature-lore", "forgotten-realms", VOLO, 71),
    ("Orcs", "creature-lore", "forgotten-realms", VOLO, 82),
    ("Yuan-ti", "creature-lore", "forgotten-realms", VOLO, 92),
    # ---- EEPC elemental lore ----
    ("Elemental Evil", "other", "forgotten-realms", EEPC, 2),
    ("Olhydra", "npc", "forgotten-realms", EEPC, 2),
    ("Imix", "npc", "forgotten-realms", EEPC, 2),
    ("Ogremoch", "npc", "forgotten-realms", EEPC, 2),
    # ---- DMG cosmology ----
    ("The Multiverse", "plane", "general", DMG, 43),
    ("The Material Plane", "plane", "general", DMG, 44),
    ("The Ethereal Plane", "plane", "general", DMG, 48),
    ("The Feywild", "plane", "general", DMG, 48),
    ("The Shadowfell", "plane", "general", DMG, 51),
    ("The Inner Planes", "plane", "general", DMG, 52),
    ("The Astral Plane", "plane", "general", DMG, 47),
    ("The Outer Planes", "plane", "general", DMG, 57),
    ("The Nine Hells", "plane", "general", DMG, 64),
    ("The Abyss", "plane", "general", DMG, 62),
    ("Gods and Pantheons", "other", "general", DMG, 10),
    ("Sigil, the City of Doors", "location", "general", DMG, 67),
    # ---- Tortle Package ----
    ("The Snout of Omgar", "region", "forgotten-realms", TORTLE, 2),
    ("Tortle Customs and Beliefs", "culture", "forgotten-realms", TORTLE, 3),
    ("Tortle Guides", "npc", "forgotten-realms", TORTLE, 4),
    ("Dangwaru", "location", "forgotten-realms", TORTLE, 10),
    ("Ahoyhoy", "settlement", "forgotten-realms", TORTLE, 8),
    # ---- MToF lore sections added from the book's own headings ----
    ("Diabolical Cults", "organization", "general", MTOF, 19),
    ("Princes of the Abyss", "history", "general", MTOF, 25),
    ("Fiendish Cults", "organization", "general", MTOF, 35),
    ("The Elven Outlook", "culture", "general", MTOF, 40),
]

BOOKS = [GGR, MTOF, VOLO, EEPC, DMG, TORTLE]


def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")


def main():
    sums = load_summaries("lore-ravnica-mtof-volo")
    entries = []
    missing = []
    for name, kind, setting, book, page in META:
        s = sums.get(name)
        if not s:
            missing.append(name)
            continue
        details = [{"name": a, "text": b} for a, b in s.get("d", [])]
        entries.append({
            "id": slug(name), "name": name, "kind": kind,
            "setting": setting, "summary": s["s"],
            "details": details, "tags": s.get("t", []),
            "source": ({"book": s["src"][0], "page": s["src"][1]} if s.get("src")
                       else {"book": book, "page": page}),
            "also": [{"book": b, "page": pg} for b, pg in s.get("a", [])],
        })
    if missing:
        print(f"WARNING: {len(missing)} entries without summaries: {missing}")
    expected = [name for name, _, _, _, _ in META]
    # Some entries cite a book outside BOOKS as their source (e.g. MM stat-block lore).
    books = BOOKS + sorted({e["source"]["book"] for e in entries} - set(BOOKS))
    write_unit("lore", "lore-ravnica-mtof-volo", books, expected, entries)


if __name__ == "__main__":
    main()
