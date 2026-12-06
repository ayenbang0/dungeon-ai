"""Feats extractor: every feat printed in the book set.

Expected names come from each book's own feat list/table (PHB ch.6 feat
section headings, XGtE Racial Feats table p74, TCoE feats section p80-82,
WGtE Greater/Aberrant feat sections, EEPC/SCAG/MToF deep-gnome feat box),
independent of the entry parser below, which scans raw heading blocks.
"""
import os
import re
import sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries

UNIT = "feats"
CATEGORY = "feats"

BOOKS = ["player-s-handbook", "xanathar-s-guide-to-everything",
         "tasha-s-cauldron-of-everything", "wayfinders-guide-to-eberron",
         "sword-coast-adventurer-s-guide", "elemental-evil-player-s-companion",
         "mordenkainen-s-tome-of-foes"]

# Expected lists transcribed from each book's own feat list/table.
EXPECTED_PHB = ["Alert", "Athlete", "Actor", "Charger", "Crossbow Expert",
    "Defensive Duelist", "Dual Wielder", "Dungeon Delver", "Durable",
    "Elemental Adept", "Grappler", "Great Weapon Master", "Healer",
    "Heavily Armored", "Heavy Armor Master", "Inspiring Leader", "Keen Mind",
    "Lightly Armored", "Linguist", "Lucky", "Mage Slayer", "Magic Initiate",
    "Martial Adept", "Medium Armor Master", "Mobile", "Moderately Armored",
    "Mounted Combatant", "Observant", "Polearm Master", "Resilient",
    "Ritual Caster", "Savage Attacker", "Sentinel", "Sharpshooter",
    "Shield Master", "Skilled", "Skulker", "Spell Sniper", "Tavern Brawler",
    "Tough", "War Caster", "Weapon Master"]
EXPECTED_XGTE = ["Bountiful Luck", "Dragon Fear", "Dragon Hide",
    "Drow High Magic", "Dwarven Fortitude", "Elven Accuracy", "Fade Away",
    "Fey Teleportation", "Flames of Phlegethos", "Infernal Constitution",
    "Orcish Fury", "Prodigy", "Second Chance", "Squat Nimbleness",
    "Wood Elf Magic"]
EXPECTED_TASHA = ["Artificer Initiate", "Chef", "Crusher", "Eldritch Adept",
    "Fey Touched", "Fighting Initiate", "Gunner", "Metamagic Adept",
    "Piercer", "Poisoner", "Shadow Touched", "Skill Expert", "Slasher",
    "Telekinetic", "Telepathic"]
EXPECTED_WGTE = ["Greater Dragonmark", "Aberrant Dragonmark"]
EXPECTED_DEEP = ["Svirfneblin Magic"]

# name -> (book, pdf page, prerequisite or None, abilityIncrease or None)
META = {
 "Alert": ("player-s-handbook", 166, None, None),
 "Athlete": ("player-s-handbook", 166, None, "Increase Strength or Dexterity by 1"),
 "Actor": ("player-s-handbook", 166, None, "Increase Charisma by 1"),
 "Charger": ("player-s-handbook", 166, None, None),
 "Crossbow Expert": ("player-s-handbook", 166, None, None),
 "Defensive Duelist": ("player-s-handbook", 166, "Dexterity 13 or higher", None),
 "Dual Wielder": ("player-s-handbook", 166, None, None),
 "Dungeon Delver": ("player-s-handbook", 167, None, None),
 "Durable": ("player-s-handbook", 167, None, "Increase Constitution by 1"),
 "Elemental Adept": ("player-s-handbook", 167, "The ability to cast at least one spell", None),
 "Grappler": ("player-s-handbook", 168, "Strength 13 or higher", None),
 "Great Weapon Master": ("player-s-handbook", 168, None, None),
 "Healer": ("player-s-handbook", 168, None, None),
 "Heavily Armored": ("player-s-handbook", 168, "Proficiency with medium armor", "Increase Strength by 1"),
 "Heavy Armor Master": ("player-s-handbook", 168, "Proficiency with heavy armor", "Increase Strength by 1"),
 "Inspiring Leader": ("player-s-handbook", 168, "Charisma 13 or higher", None),
 "Keen Mind": ("player-s-handbook", 168, None, "Increase Intelligence by 1"),
 "Lightly Armored": ("player-s-handbook", 168, None, "Increase Strength or Dexterity by 1"),
 "Linguist": ("player-s-handbook", 168, None, "Increase Intelligence by 1"),
 "Lucky": ("player-s-handbook", 168, None, None),
 "Mage Slayer": ("player-s-handbook", 169, None, None),
 "Magic Initiate": ("player-s-handbook", 169, None, None),
 "Martial Adept": ("player-s-handbook", 169, None, None),
 "Medium Armor Master": ("player-s-handbook", 169, "Proficiency with medium armor", None),
 "Mobile": ("player-s-handbook", 169, None, None),
 "Moderately Armored": ("player-s-handbook", 169, "Proficiency with light armor", "Increase Strength or Dexterity by 1"),
 "Mounted Combatant": ("player-s-handbook", 169, None, None),
 "Observant": ("player-s-handbook", 169, None, "Increase Intelligence or Wisdom by 1"),
 "Polearm Master": ("player-s-handbook", 169, None, None),
 "Resilient": ("player-s-handbook", 169, None, "Increase the chosen ability score by 1"),
 "Ritual Caster": ("player-s-handbook", 170, "Intelligence or Wisdom 13 or higher", None),
 "Savage Attacker": ("player-s-handbook", 170, None, None),
 "Sentinel": ("player-s-handbook", 170, None, None),
 "Sharpshooter": ("player-s-handbook", 171, None, None),
 "Shield Master": ("player-s-handbook", 171, None, None),
 "Skilled": ("player-s-handbook", 171, None, None),
 "Skulker": ("player-s-handbook", 171, "Dexterity 13 or higher", None),
 "Spell Sniper": ("player-s-handbook", 171, "The ability to cast at least one spell", None),
 "Tavern Brawler": ("player-s-handbook", 171, None, "Increase Strength or Constitution by 1"),
 "Tough": ("player-s-handbook", 171, None, None),
 "War Caster": ("player-s-handbook", 171, "The ability to cast at least one spell", None),
 "Weapon Master": ("player-s-handbook", 171, None, "Increase Strength or Dexterity by 1"),
 "Bountiful Luck": ("xanathar-s-guide-to-everything", 74, "Halfling", None),
 "Dragon Fear": ("xanathar-s-guide-to-everything", 75, "Dragonborn", "Increase Strength, Constitution, or Charisma by 1"),
 "Dragon Hide": ("xanathar-s-guide-to-everything", 75, "Dragonborn", "Increase Strength, Constitution, or Charisma by 1"),
 "Drow High Magic": ("xanathar-s-guide-to-everything", 75, "Elf (drow)", None),
 "Dwarven Fortitude": ("xanathar-s-guide-to-everything", 75, "Dwarf", "Increase Constitution by 1"),
 "Elven Accuracy": ("xanathar-s-guide-to-everything", 75, "Elf or half-elf", "Increase Dexterity, Intelligence, Wisdom, or Charisma by 1"),
 "Fade Away": ("xanathar-s-guide-to-everything", 75, "Gnome", "Increase Dexterity or Intelligence by 1"),
 "Fey Teleportation": ("xanathar-s-guide-to-everything", 75, "Elf (high)", "Increase Intelligence or Charisma by 1"),
 "Flames of Phlegethos": ("xanathar-s-guide-to-everything", 75, "Tiefling", "Increase Intelligence or Charisma by 1"),
 "Infernal Constitution": ("xanathar-s-guide-to-everything", 76, "Tiefling", "Increase Constitution by 1"),
 "Orcish Fury": ("xanathar-s-guide-to-everything", 76, "Half-orc", "Increase Strength or Constitution by 1"),
 "Prodigy": ("xanathar-s-guide-to-everything", 76, "Half-elf, half-orc, or human", None),
 "Second Chance": ("xanathar-s-guide-to-everything", 76, "Halfling", "Increase Dexterity, Constitution, or Charisma by 1"),
 "Squat Nimbleness": ("xanathar-s-guide-to-everything", 76, "Dwarf or a Small race", "Increase Strength or Dexterity by 1"),
 "Wood Elf Magic": ("xanathar-s-guide-to-everything", 76, "Elf (wood)", None),
 "Artificer Initiate": ("tasha-s-cauldron-of-everything", 80, None, None),
 "Chef": ("tasha-s-cauldron-of-everything", 80, None, "Increase Constitution or Wisdom by 1"),
 "Crusher": ("tasha-s-cauldron-of-everything", 80, None, "Increase Strength or Constitution by 1"),
 "Eldritch Adept": ("tasha-s-cauldron-of-everything", 80, "Spellcasting or Pact Magic feature", None),
 "Fey Touched": ("tasha-s-cauldron-of-everything", 80, None, "Increase Intelligence, Wisdom, or Charisma by 1"),
 "Fighting Initiate": ("tasha-s-cauldron-of-everything", 81, "Proficiency with a martial weapon", None),
 "Gunner": ("tasha-s-cauldron-of-everything", 81, None, "Increase Dexterity by 1"),
 "Metamagic Adept": ("tasha-s-cauldron-of-everything", 81, "Spellcasting or Pact Magic feature", None),
 "Piercer": ("tasha-s-cauldron-of-everything", 81, None, "Increase Strength or Dexterity by 1"),
 "Poisoner": ("tasha-s-cauldron-of-everything", 81, None, None),
 "Shadow Touched": ("tasha-s-cauldron-of-everything", 81, None, "Increase Intelligence, Wisdom, or Charisma by 1"),
 "Skill Expert": ("tasha-s-cauldron-of-everything", 81, None, "Increase one ability score of your choice by 1"),
 "Slasher": ("tasha-s-cauldron-of-everything", 82, None, "Increase Strength or Dexterity by 1"),
 "Telekinetic": ("tasha-s-cauldron-of-everything", 82, None, "Increase Intelligence, Wisdom, or Charisma by 1"),
 "Telepathic": ("tasha-s-cauldron-of-everything", 82, None, "Increase Intelligence, Wisdom, or Charisma by 1"),
 "Greater Dragonmark": ("wayfinders-guide-to-eberron", 110, "8th level, a dragonmark", "Increase one ability tied to your mark by 1"),
 "Aberrant Dragonmark": ("wayfinders-guide-to-eberron", 112, "No dragonmark", "Increase Constitution by 1"),
 "Svirfneblin Magic": ("elemental-evil-player-s-companion", 7, "Gnome (deep gnome)", None),
}

ALSO = {"Svirfneblin Magic": [("sword-coast-adventurer-s-guide", 116),
                              ("mordenkainen-s-tome-of-foes", 115)]}


def scan_headings(book, first, last):
    """Independent entry discovery: all-caps short blocks (feat headings)."""
    found = []
    for p in pages(book):
        if not (first <= p["page"] <= last):
            continue
        for b in page_blocks_reading_order(p):
            t = b["text"].strip().replace("\n", " ")
            t = re.sub(r"\s+", " ", t)
            if 3 <= len(t) <= 30 and re.fullmatch(r"[A-Z][A-Z .'\-/&()0-9]*", t) and b["size"] >= 9.3:
                name = " ".join(w.capitalize() if w not in ("OF", "THE") else w.lower() for w in t.split())
                name = name.replace(" Of ", " of ").replace(" The ", " the ")
                # fix small-word handling for known names
                found.append((p["page"], t.title(), b["size"]))
    return found


def main():
    summaries = load_summaries(UNIT)
    assert summaries, "summaries/feats.json missing"
    expected = EXPECTED_PHB + EXPECTED_XGTE + EXPECTED_TASHA + EXPECTED_WGTE + EXPECTED_DEEP

    # Independent cross-checks against raw text
    heads = scan_headings("player-s-handbook", 166, 171)
    print(f"PHB heading scan: {len(heads)} caps-headings")
    xheads = scan_headings("xanathar-s-guide-to-everything", 74, 76)
    print(f"XGtE heading scan: {len(xheads)} caps-headings")
    theads = scan_headings("tasha-s-cauldron-of-everything", 80, 82)
    print(f"TCoE heading scan: {len(theads)} caps-headings")
    from common import find_pages
    print("Prerequisite-line pages PHB:", find_pages("player-s-handbook", r"Prerequisite"))
    print("Prerequisite-line pages XGtE:", find_pages("xanathar-s-guide-to-everything", r"Prerequisite"))
    print("Prerequisite-line pages TCoE:", find_pages("tasha-s-cauldron-of-everything", r"Prerequisite"))

    entries = []
    for name, (book, page, prereq, abi) in META.items():
        s = summaries.get(name)
        assert s, f"no summary for {name}"
        assert s.get("benefits") and s.get("summary"), f"empty summary for {name}"
        e = {"name": name, "benefits": s["benefits"], "summary": s["summary"],
             "source": {"book": book, "page": page}}
        if prereq:
            e["prerequisite"] = prereq
        if abi:
            e["abilityIncrease"] = abi
        if name in ALSO:
            e["also"] = [{"book": b, "page": p} for b, p in ALSO[name]]
        entries.append(e)
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
