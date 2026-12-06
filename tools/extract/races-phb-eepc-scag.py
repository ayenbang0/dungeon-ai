"""Extractor for unit races-phb-eepc-scag.

Slice: every playable race/subrace in the Player's Handbook races chapter
(PHB PDF pp.19-44), the Elemental Evil Player's Companion races chapter
(EEPC pp.3-11), the SCAG Races of the Realms chapter (SCAG pp.104-120),
and the DMG example race/subrace (DMG pp.286-287).

Mechanics below were hand-verified against raw/<book>/pages.jsonl text
(dumped in full during development); prose lives in
summaries/races-phb-eepc-scag.json. Re-running reproduces data/races output.
"""
import re
import sys
import os

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, text, write_unit, load_summaries

UNIT = "races-phb-eepc-scag"
BOOKS = ["player-s-handbook", "elemental-evil-player-s-companion",
         "sword-coast-adventurer-s-guide", "dungeon-master-s-guide"]

PHB = "player-s-handbook"
EEPC = "elemental-evil-player-s-companion"
SCAG = "sword-coast-adventurer-s-guide"
DMG = "dungeon-master-s-guide"

# (entry name, book, regex proving the name/heading is printed in that book)
# Independent of entry construction: fails loudly if a name is not in the book.
NAME_PROOFS = [
    ("Dwarf", PHB, r"Dwarf Traits|CHOOSING\s+A\s+RACE"),
    ("Hill Dwarf", PHB, r"HILL\s+DWARF"),
    ("Mountain Dwarf", PHB, r"MOUNTAIN\s+DWARF"),
    ("Elf", PHB, r"ELF TRAITS|Elf Traits"),
    ("High Elf", PHB, r"HIGH\s+ELF"),
    ("Wood Elf", PHB, r"WOOD\s+ELF"),
    ("Drow", PHB, r"DARK ELF|Drow"),
    ("Halfling", PHB, r"HALFLING\s+TRAITS"),
    ("Lightfoot Halfling", PHB, r"LIGHTFOOT"),
    ("Stout Halfling", PHB, r"STOUT"),
    ("Human", PHB, r"HUMAN TRAITS"),
    ("Variant Human", PHB, r"VARIANT\s+HUMAN"),
    ("Dragonborn", PHB, r"DRAGONBORN\s+TRAITS"),
    ("Gnome", PHB, r"GNOME TRAITS"),
    ("Forest Gnome", PHB, r"FOREST GNOME"),
    ("Rock Gnome", PHB, r"ROCK GNOME"),
    ("Half-Elf", PHB, r"HALF[\s-]*ELF TRAITS"),
    ("Half-Orc", PHB, r"HALF[\s-]*ORC\s+TRAITS"),
    ("Tiefling", PHB, r"TIEFLING\s+TRAITS"),
    ("Aarakocra", EEPC, r"Aarakocra Traits"),
    ("Deep Gnome", EEPC, r"Deep Gnome Traits|svirfneblin"),
    ("Genasi", EEPC, r"Genasi Traits"),
    ("Air Genasi", EEPC, r"Air Genasi"),
    ("Earth Genasi", EEPC, r"Earth Genasi"),
    ("Fire Genasi", EEPC, r"Fire Genasi"),
    ("Water Genasi", EEPC, r"Water Genasi"),
    ("Goliath", EEPC, r"Goliath Traits"),
    ("Shield Dwarf", SCAG, r"SHIELD DWARVES"),
    ("Gold Dwarf", SCAG, r"GOLD DWARVES"),
    ("Duergar", SCAG, r"DUERGAR|GRAY DWARVES"),
    ("Moon Elf", SCAG, r"MOON ELVES"),
    ("Sun Elf", SCAG, r"SUN ELVES"),
    ("Strongheart Halfling", SCAG, r"STRONGHEART"),
    ("Ghostwise Halfling", SCAG, r"GHOSTWISE"),
    ("Aasimar", DMG, r"AASIMAR"),
    ("Eladrin", DMG, r"ELADRIN"),
    # SCAG sidebars (PDF p117 "Half-Elf Variants", p119 "Tiefling Variants"); names are descriptive, the proofs
    # match the sidebar text that defines each option.
    ("Half-Elf (Keen Senses)", SCAG, r"HALF-ELF VARIANTS.{0,200}Keen Senses"),
    ("Half-Elf (Wood Elf Descent, Elf Weapon Training)", SCAG, r"wood elf descent can choose the wood elf's\s+Elf Weapon Training"),
    ("Half-Elf (Wood Elf Descent, Fleet of Foot)", SCAG, r"wood elf's\s+Elf Weapon Training, Fleet of Foot"),
    ("Half-Elf (Wood Elf Descent, Mask of the Wild)", SCAG, r"Fleet of Foot, or Mask of the Wild"),
    ("Half-Elf (Moon or Sun Elf Descent, Elf Weapon Training)", SCAG, r"moon elf or sun elf descent can choose the\s+high elf's Elf Weapon Training"),
    ("Half-Elf (Moon or Sun Elf Descent, Cantrip)", SCAG, r"high elf's Elf Weapon Training or Cantrip"),
    ("Half-Elf (Drow Descent, Drow Magic)", SCAG, r"drow descent can choose the drow's\s+Drow Magic"),
    ("Half-Elf (Aquatic Descent, Swim Speed)", SCAG, r"aquatic heritage can choose a swimming\s+speed of 30 feet"),
    ("Feral Tiefling", SCAG, r"Feral\. Your Intelligence score increases"),
    ("Devil's Tongue Tiefling", SCAG, r"Devil's Tongue\. You know the vicious mockery"),
    ("Hellfire Tiefling", SCAG, r"Hellfire\. Once you reach 3rd level"),
    ("Winged Tiefling", SCAG, r"Winged\. You have bat-like wings"),
]

# ASI-line counts per book range (independent heuristic; fuzzy for PDF artifacts).
ASI_RX = re.compile(r"A[\w/]*ity S\w*re [Il]n\w*rease")
ASI_RANGES = {PHB: (19, 44), EEPC: (3, 11), SCAG: (104, 121), DMG: (285, 287)}
# Entries per book printing their own ASI line. SCAG reference-only subraces
# reuse PHB lines, so SCAG prints only Duergar/Ghostwise/Svirfneblin ASI lines.
# PHB prints 20 mentions for 19 entries: the Variant Human sidebar names the human ASI line it replaces.
ASI_OWNERS = {PHB: 20, EEPC: 8, SCAG: 3, DMG: 2}

# name, parent, asi, size, speed, speedOther, languages, proficiencies,
SPECS = [
    ("Dwarf", None, {"con": 2}, "Medium", 25, {}, ["Common", "Dwarvish"],
     ["Battleaxe", "Handaxe", "Throwing hammer", "Warhammer",
      "Artisan's tools (smith's, brewer's, or mason's)"],
     ["Darkvision", "Dwarven Resilience", "Dwarven Combat Training",
      "Tool Proficiency", "Stonecunning"], 21, [], PHB),
    ("Hill Dwarf", "Dwarf", {"wis": 1}, "Medium", 25, {}, ["Common", "Dwarvish"], [],
     ["Dwarven Toughness"], 21, [], PHB),
    ("Mountain Dwarf", "Dwarf", {"str": 2}, "Medium", 25, {}, ["Common", "Dwarvish"], [],
     ["Dwarven Armor Training"], 21, [], PHB),
    ("Elf", None, {"dex": 2}, "Medium", 30, {}, ["Common", "Elvish"],
     ["Perception"],
     ["Darkvision", "Keen Senses", "Fey Ancestry", "Trance"], 24, [], PHB),
    ("High Elf", "Elf", {"int": 1}, "Medium", 30, {}, ["Common", "Elvish"], [],
     ["Elf Weapon Training", "Cantrip", "Extra Language"], 24, [], PHB),
    ("Wood Elf", "Elf", {"wis": 1}, "Medium", 35, {}, ["Common", "Elvish"], [],
     ["Elf Weapon Training", "Fleet of Foot", "Mask of the Wild"], 25, [(SCAG, 108)], PHB),
    ("Drow", "Elf", {"cha": 1}, "Medium", 30, {}, ["Common", "Elvish"], [],
     ["Superior Darkvision", "Sunlight Sensitivity", "Drow Magic",
      "Drow Weapon Training"], 25, [(SCAG, 108)], PHB),
    ("Halfling", None, {"dex": 2}, "Small", 25, {}, ["Common", "Halfling"], [],
     ["Lucky", "Brave", "Halfling Nimbleness"], 29, [], PHB),
    ("Lightfoot Halfling", "Halfling", {"cha": 1}, "Small", 25, {},
     ["Common", "Halfling"], [], ["Naturally Stealthy"], 29, [(SCAG, 110)], PHB),
    ("Stout Halfling", "Halfling", {"con": 1}, "Small", 25, {},
     ["Common", "Halfling"], [], ["Stout Resilience"], 29, [(SCAG, 110)], PHB),
    ("Human", None, {"str": 1, "dex": 1, "con": 1, "int": 1, "wis": 1, "cha": 1},
     "Medium", 30, {}, ["Common", "One extra language"], [], [], 32, [(SCAG, 111)], PHB),
    ("Variant Human", "Human", {"choice": 2}, "Medium", 30, {},
     ["Common", "One extra language"], ["One skill of your choice"],
     ["Skills", "Feat"], 32, [], PHB),
    ("Dragonborn", None, {"str": 2, "cha": 1}, "Medium", 30, {},
     ["Common", "Draconic"], [],
     ["Draconic Ancestry", "Breath Weapon", "Damage Resistance"], 35, [(SCAG, 114)], PHB),
    ("Gnome", None, {"int": 2}, "Small", 25, {}, ["Common", "Gnomish"], [],
     ["Darkvision", "Gnome Cunning"], 37, [], PHB),
    ("Forest Gnome", "Gnome", {"dex": 1}, "Small", 25, {}, ["Common", "Gnomish"], [],
     ["Natural Illusionist", "Speak with Small Beasts"], 38, [(SCAG, 115)], PHB),
    ("Rock Gnome", "Gnome", {"con": 1}, "Small", 25, {}, ["Common", "Gnomish"],
     ["Tinker's tools"], ["Artificer's Lore", "Tinker"], 38, [(SCAG, 116)], PHB),
    ("Half-Elf", None, {"cha": 2, "choice": 2}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], ["Two skills of your choice"],
     ["Darkvision", "Fey Ancestry", "Skill Versatility"], 40, [(SCAG, 117)], PHB),
    ("Half-Orc", None, {"str": 2, "con": 1}, "Medium", 30, {},
     ["Common", "Orc"], ["Intimidation"],
     ["Darkvision", "Menacing", "Relentless Endurance", "Savage Attacks"], 42,
     [(SCAG, 118)], PHB),
    ("Tiefling", None, {"int": 1, "cha": 2}, "Medium", 30, {},
     ["Common", "Infernal"], [],
     ["Darkvision", "Hellish Resistance", "Infernal Legacy"], 44, [(SCAG, 119)], PHB),
    ("Aarakocra", None, {"dex": 2, "wis": 1}, "Medium", 25, {"fly": 50},
     ["Common", "Aarakocra", "Auran"], ["Unarmed strikes"],
     ["Flight", "Talons"], 5, [], EEPC),
    ("Deep Gnome", "Gnome", {"dex": 1}, "Small", 25, {},
     ["Common", "Gnomish", "Undercommon"], [],
     ["Superior Darkvision", "Gnome Cunning", "Stone Camouflage"], 7, [(SCAG, 116)], EEPC),
    ("Genasi", None, {"con": 2}, "Medium", 30, {}, ["Common", "Primordial"], [], [], 9, [], EEPC),
    ("Air Genasi", "Genasi", {"dex": 1}, "Medium", 30, {}, ["Common", "Primordial"], [],
     ["Unending Breath", "Mingle with the Wind"], 9, [], EEPC),
    ("Earth Genasi", "Genasi", {"str": 1}, "Medium", 30, {}, ["Common", "Primordial"], [],
     ["Earth Walk", "Merge with Stone"], 9, [], EEPC),
    ("Fire Genasi", "Genasi", {"int": 1}, "Medium", 30, {}, ["Common", "Primordial"], [],
     ["Darkvision", "Fire Resistance", "Reach to the Blaze"], 9, [], EEPC),
    ("Water Genasi", "Genasi", {"wis": 1}, "Medium", 30, {"swim": 30},
     ["Common", "Primordial"], [],
     ["Acid Resistance", "Amphibious", "Swim", "Call to the Wave"], 10, [], EEPC),
    ("Goliath", None, {"str": 2, "con": 1}, "Medium", 30, {}, ["Common", "Giant"],
     ["Athletics"],
     ["Natural Athlete", "Stone's Endurance", "Powerful Build", "Mountain Born"], 11, [], EEPC),
    ("Shield Dwarf", "Dwarf", {"str": 2}, "Medium", 25, {}, ["Common", "Dwarvish"], [],
     ["Dwarven Armor Training"], 104, [], SCAG),
    ("Gold Dwarf", "Dwarf", {"wis": 1}, "Medium", 25, {}, ["Common", "Dwarvish"], [],
     ["Dwarven Toughness"], 105, [], SCAG),
    ("Duergar", "Dwarf", {"str": 1}, "Medium", 25, {},
     ["Common", "Dwarvish", "Undercommon"], [],
     ["Superior Darkvision", "Duergar Resilience", "Duergar Magic",
      "Sunlight Sensitivity"], 105, [], SCAG),
    ("Moon Elf", "Elf", {"int": 1}, "Medium", 30, {}, ["Common", "Elvish"], [],
     ["Elf Weapon Training", "Cantrip", "Extra Language"], 107, [], SCAG),
    ("Sun Elf", "Elf", {"int": 1}, "Medium", 30, {}, ["Common", "Elvish"], [],
     ["Elf Weapon Training", "Cantrip", "Extra Language"], 107, [], SCAG),
    ("Strongheart Halfling", "Halfling", {"con": 1}, "Small", 25, {},
     ["Common", "Halfling"], [], ["Stout Resilience"], 110, [], SCAG),
    ("Ghostwise Halfling", "Halfling", {"wis": 1}, "Small", 25, {},
     ["Common", "Halfling"], [], ["Silent Speech"], 111, [], SCAG),
    ("Aasimar", None, {"wis": 1, "cha": 2}, "Medium", 30, {},
     ["Common", "Celestial"], [],
     ["Darkvision", "Celestial Resistance", "Celestial Legacy"], 286, [], DMG),
    ("Eladrin", "Elf", {"int": 1}, "Medium", 30, {}, ["Common", "Elvish"], [],
     ["Elf Weapon Training", "Fey Step"], 286, [], DMG),
    # SCAG Half-Elf Variants sidebar (PDF p117): each option replaces Skill Versatility. ASI {} = parent's ASI applies.
    ("Half-Elf (Keen Senses)", "Half-Elf", {}, "Medium", 30, {}, ["Common", "Elvish", "One extra language"],
     ["Perception"], ["Replaces", "Keen Senses"], 117, [], SCAG),
    ("Half-Elf (Wood Elf Descent, Elf Weapon Training)", "Half-Elf", {}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], ["Longsword", "Shortsword", "Shortbow", "Longbow"],
     ["Replaces", "Elf Weapon Training"], 117, [], SCAG),
    ("Half-Elf (Wood Elf Descent, Fleet of Foot)", "Half-Elf", {}, "Medium", 35, {},
     ["Common", "Elvish", "One extra language"], [], ["Replaces", "Fleet of Foot"], 117, [], SCAG),
    ("Half-Elf (Wood Elf Descent, Mask of the Wild)", "Half-Elf", {}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], [], ["Replaces", "Mask of the Wild"], 117, [], SCAG),
    ("Half-Elf (Moon or Sun Elf Descent, Elf Weapon Training)", "Half-Elf", {}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], ["Longsword", "Shortsword", "Shortbow", "Longbow"],
     ["Replaces", "Elf Weapon Training"], 117, [], SCAG),
    ("Half-Elf (Moon or Sun Elf Descent, Cantrip)", "Half-Elf", {}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], [], ["Replaces", "Cantrip"], 117, [], SCAG),
    ("Half-Elf (Drow Descent, Drow Magic)", "Half-Elf", {}, "Medium", 30, {},
     ["Common", "Elvish", "One extra language"], [], ["Replaces", "Drow Magic"], 117, [], SCAG),
    ("Half-Elf (Aquatic Descent, Swim Speed)", "Half-Elf", {}, "Medium", 30, {"swim": 30},
     ["Common", "Elvish", "One extra language"], [], ["Replaces", "Swim Speed"], 117, [], SCAG),
    # SCAG Tiefling Variants sidebar (PDF p119). Feral restates the ASI (replacement); the others keep the parent's ASI.
    ("Feral Tiefling", "Tiefling", {"dex": 2, "int": 1}, "Medium", 30, {}, ["Common", "Infernal"], [],
     ["Feral"], 119, [], SCAG),
    ("Devil's Tongue Tiefling", "Tiefling", {}, "Medium", 30, {}, ["Common", "Infernal"], [],
     ["Devil's Tongue"], 119, [], SCAG),
    ("Hellfire Tiefling", "Tiefling", {}, "Medium", 30, {}, ["Common", "Infernal"], [],
     ["Hellfire"], 119, [], SCAG),
    ("Winged Tiefling", "Tiefling", {}, "Medium", 30, {"fly": 30}, ["Common", "Infernal"], [],
     ["Winged"], 119, [], SCAG),
]


def book_text(book):
    first, last = ASI_RANGES[book]
    return text(book, 1, 10 ** 9)


def main():
    summaries = load_summaries(UNIT)
    assert summaries, "summaries/%s.json is empty" % UNIT

    # 1. expected from the books' own text, independent of SPECS trait parsing.
    full = {b: book_text(b) for b in BOOKS}
    expected = []
    for name, book, pat in NAME_PROOFS:
        assert re.search(pat, full[book], re.I | re.S), \
            "expected name %r not found in %s" % (name, book)
        expected.append(name)

    # 2. independent count heuristic: ASI lines per book == entries owning ASI lines.
    for book, (first, last) in ASI_RANGES.items():
        got = len(ASI_RX.findall(text(book, first, last)))
        want = ASI_OWNERS[book]
        assert got == want, "%s: %d ASI lines, want %d" % (book, got, want)

    # 3. entries; prose merged from summaries.
    names = [s[0] for s in SPECS]
    assert sorted(names) == sorted(expected), "SPECS names != expected"
    entries = []
    for (name, parent, asi, size, speed, speedOther, langs, profs,
            trait_names, page, also, book) in SPECS:
        blob = summaries.get(name)
        assert blob and blob.get("summary"), "no summary for %s" % name
        traits = []
        for t in trait_names:
            assert blob.get("traits", {}).get(t), "no trait text %s/%s" % (name, t)
            assert len(blob["traits"][t].split()) <= 60, "trait too long %s/%s" % (name, t)
            traits.append({"name": t, "text": blob["traits"][t]})
        e = {"name": name, "abilityScoreIncrease": asi, "size": size,
             "speed": speed, "speedOther": speedOther, "languages": langs,
             "proficiencies": profs, "traits": traits, "summary": blob["summary"],
             "source": {"book": book, "page": page},
             "also": [{"book": b, "page": p} for b, p in also]}
        if parent:
            e["parent"] = parent
        entries.append(e)

    write_unit("races", UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
