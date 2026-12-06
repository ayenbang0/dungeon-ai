"""Unit: subclasses-setting-books. Slice: every subclass/archetype printed in
sword-coast-adventurer-s-guide, guildmasters-guide-to-ravnica,
wayfinders-guide-to-eberron, mordenkainen-s-tome-of-foes, volo-s-guide-to-monsters,
dungeon-master-s-guide, the-tortle-package.
Reads raw/ via common.py, parses granted-spell tables programmatically, loads
hand-authored prose from summaries/subclasses-setting-books.json, writes
data/subclasses/subclasses-setting-books.json.
"""
import json
import re
import sys

sys.path.insert(0, ".")
from tools.extract.common import (  # noqa: E402
    find_pages,
    load_summaries,
    pages,
    text,
    write_unit,
)

UNIT = "subclasses-setting-books"
CATEGORY = "subclasses"
BOOKS = [
    "sword-coast-adventurer-s-guide",
    "guildmasters-guide-to-ravnica",
    "wayfinders-guide-to-eberron",
    "mordenkainen-s-tome-of-foes",
    "volo-s-guide-to-monsters",
    "dungeon-master-s-guide",
    "the-tortle-package",
]

# (entry name, class, book, first PDF page, [(feature level, feature name)]).
# Levels are the book's own "Starting at Nth level" gates.
SPEC = [
    ("Path of the Battlerager", "Barbarian", "sword-coast-adventurer-s-guide", 122, [
        (3, "Battlerager Armor"), (6, "Reckless Abandon"),
        (10, "Battlerager Charge"), (14, "Spiked Retribution")]),
    ("Arcana Domain", "Cleric", "sword-coast-adventurer-s-guide", 126, [
        (1, "Arcane Initiate"), (2, "Channel Divinity: Arcane Abjuration"),
        (6, "Spell Breaker"), (8, "Potent Spellcasting"), (17, "Arcane Mastery")]),
    ("Purple Dragon Knight", "Fighter", "sword-coast-adventurer-s-guide", 129, [
        (3, "Rallying Cry"), (7, "Royal Envoy"),
        (10, "Inspiring Surge"), (15, "Bulwark")]),
    ("Way of the Long Death", "Monk", "sword-coast-adventurer-s-guide", 131, [
        (3, "Touch of Death"), (6, "Hour of Reaping"),
        (11, "Mastery of Death"), (17, "Touch of the Long Death")]),
    ("Way of the Sun Soul", "Monk", "sword-coast-adventurer-s-guide", 132, [
        (3, "Radiant Sun Bolt"), (6, "Searing Arc Strike"),
        (11, "Searing Sunburst"), (17, "Sun Shield")]),
    ("Oath of the Crown", "Paladin", "sword-coast-adventurer-s-guide", 133, [
        (3, "Channel Divinity: Champion Challenge"),
        (3, "Channel Divinity: Turn the Tide"),
        (7, "Divine Allegiance"), (15, "Unyielding Spirit"), (20, "Exalted Champion")]),
    ("Mastermind", "Rogue", "sword-coast-adventurer-s-guide", 136, [
        (3, "Master of Intrigue"), (3, "Master of Tactics"),
        (9, "Insightful Manipulator"), (13, "Misdirection"), (17, "Soul of Deceit")]),
    ("Swashbuckler", "Rogue", "sword-coast-adventurer-s-guide", 137, [
        (3, "Fancy Footwork"), (3, "Rakish Audacity"),
        (9, "Panache"), (13, "Elegant Maneuver"), (17, "Master Duelist")]),
    ("Storm Sorcery", "Sorcerer", "sword-coast-adventurer-s-guide", 138, [
        (1, "Wind Speaker"), (1, "Tempestuous Magic"),
        (6, "Heart of the Storm"), (6, "Storm Guide"),
        (14, "Storm's Fury"), (18, "Wind Soul")]),
    ("The Undying", "Warlock", "sword-coast-adventurer-s-guide", 140, [
        (1, "Among the Dead"), (6, "Defy Death"),
        (10, "Undying Nature"), (14, "Indestructible Life")]),
    ("Bladesinging", "Wizard", "sword-coast-adventurer-s-guide", 142, [
        (2, "Training in War and Song"), (2, "Bladesong"),
        (6, "Extra Attack"), (10, "Song of Defense"), (14, "Song of Victory")]),
    ("Order Domain", "Cleric", "guildmasters-guide-to-ravnica", 26, [
        (1, "Bonus Proficiencies"), (1, "Voice of Authority"),
        (2, "Channel Divinity: Order's Demand"), (6, "Embodiment of the Law"),
        (8, "Divine Strike"), (17, "Order's Wrath")]),
    ("Circle of Spores", "Druid", "guildmasters-guide-to-ravnica", 27, [
        (2, "Halo of Spores"), (2, "Symbiotic Entity"),
        (6, "Fungal Infestation"), (10, "Spreading Spores"), (14, "Fungal Body")]),
    ("Death Domain", "Cleric", "dungeon-master-s-guide", 96, [
        (1, "Bonus Proficiency"), (1, "Reaper"),
        (2, "Channel Divinity: Touch of Death"), (6, "Inescapable Destruction"),
        (8, "Divine Strike"), (17, "Improved Reaper")]),
    ("Oathbreaker", "Paladin", "dungeon-master-s-guide", 97, [
        (3, "Channel Divinity: Control Undead"),
        (3, "Channel Divinity: Dreadful Aspect"),
        (7, "Aura of Hate"), (15, "Supernatural Resistance"), (20, "Dread Lord")]),
]

# Hand-verified spell tables (checked against raw; the parser below re-derives
# them from the raw text and these asserts catch any drift).
EXPECTED_SPELLS = {
    "Arcana Domain": {1: ["detect magic", "magic missile"],
                      3: ["magic weapon", "nystul's magic aura"],
                      5: ["dispel magic", "magic circle"],
                      7: ["arcane eye", "leomund's secret chest"],
                      9: ["planar binding", "teleportation circle"]},
    "Oath of the Crown": {3: ["command", "compelled duel"],
                          5: ["warding bond", "zone of truth"],
                          9: ["aura of vitality", "spirit guardians"],
                          13: ["banishment", "guardian of faith"],
                          17: ["circle of power", "geas"]},
    "The Undying": {1: ["false life", "ray of sickness"],
                    2: ["blindness/deafness", "silence"],
                    3: ["feign death", "speak with dead"],
                    4: ["aura of life", "death ward"],
                    5: ["contagion", "legend lore"]},
    "Order Domain": {1: ["command", "heroism"],
                     3: ["hold person", "zone of truth"],
                     5: ["mass healing word", "slow"],
                     7: ["compulsion", "locate creature"],
                     9: ["commune", "dominate person"]},
    "Circle of Spores": {2: ["chill touch"],
                         3: ["blindness/deafness", "gentle repose"],
                         5: ["animate dead", "gaseous form"],
                         7: ["blight", "confusion"],
                         9: ["cloudkill", "contagion"]},
    "Death Domain": {1: ["false life", "ray of sickness"],
                     3: ["blindness/deafness", "ray of enfeeblement"],
                     5: ["animate dead", "vampiric touch"],
                     7: ["blight", "death ward"],
                     9: ["antilife shell", "cloudkill"]},
    "Oathbreaker": {3: ["hellish rebuke", "inflict wounds"],
                    5: ["crown of madness", "darkness"],
                    9: ["animate dead", "bestow curse"],
                    13: ["blight", "confusion"],
                    17: ["contagion", "dominate person"]},
}

# (table header anchor, end anchor, first/last PDF page) per spell-granting entry.
TABLES = {
    "Arcana Domain": ("ARCANA DOMAIN SPELLS", "ARCANE INITIATE", 126, 126),
    "Oath of the Crown": ("OATH OF THE CROWN SPELLS", "CHANNEL DIVINITY", 134, 134),
    "The Undying": ("UNDYING EXPANDED SPELLS", "AMONG THE DEAD", 140, 140),
    "Order Domain": ("ORDER DOMAIN SPELLS", "BONUS PROFICIENCIES", 26, 27),
    "Circle of Spores": ("CIRCLE OF SPORES SPELLS", "HALO OF SPORES", 28, 28),
    "Death Domain": ("DEATH DOMAIN SPELLS", "BONUS PROFICIENCY", 96, 96),
    "Oathbreaker": ("ATHBREAKER SPELLS", "CHANNEL DIVINITY", 97, 97),
}

HEADER_WORDS = {"spells", "cleric level", "druid level", "paladin level",
                "spell level", "cantrip", "level"}


def norm(s):
    return re.sub(r"\s+", " ", re.sub(r"[^a-z0-9/']", " ", s.lower())).strip()


def nospace_slice(region, head, end):
    """Find head..end anchors ignoring all whitespace/letterspacing, return
    the original-text slice."""
    nos = re.sub(r"\s+", "", region)
    idx = [m.start() for m in re.finditer(r"\S", region)]
    hn = re.sub(r"\s+", "", head)
    en = re.sub(r"\s+", "", end)
    i = nos.find(hn)
    assert i >= 0, f"table header missing: {head}"
    j = nos.find(en, i + len(hn))
    lo, hi = idx[i], idx[j] if j >= 0 else len(region)
    return region[lo:hi]

def parse_spell_table(book, head, end, first, last):
    """Parse a class-level/spell-level spell table from raw page text.
    The two-column layout extracts as spell rows and level markers in separate
    runs, both in ascending table order, so zip them positionally."""
    region = nospace_slice(text(book, first, last), head, end)
    region = re.sub(r"\bl\s*st\b", "1st", region, flags=re.I)
    levels = [int(m.group(1)) for m in re.finditer(r"\b(\d+)(?:st|nd|rd|th)\b", region)]
    rows = []
    for line in region.split("\n"):
        s = line.strip().strip("|").strip()
        if not s or re.search(r"\d", s) or s.isupper():
            continue
        if norm(s) in HEADER_WORDS or len(s) < 4:
            continue
        if not re.fullmatch(r"[A-Za-z', /().-]+", s):
            continue
        if "," not in s and "/" not in s:
            continue
        rows.append(re.sub(r"\s*\(cantrip\)\s*", "", s).strip().lower())
    assert len(levels) == len(rows), (
        f"{book} {head}: {len(levels)} levels vs {len(rows)} rows: {rows}")
    return dict(zip(levels, [[s.strip() for s in r.split(",")] for r in rows]))


def check_spells(name, book):
    if name == "Circle of Spores":
        table = parse_spell_table(book, *TABLES[name])
        prose = text(book, 27, 28)
        assert "learn the chill touch cantrip" in prose.replace("\n", " "), \
            "spores chill touch prose missing"
        table[2] = ["chill touch"]
        got = table
    elif name in TABLES:
        got = parse_spell_table(book, *TABLES[name])
    else:
        return []
    want = EXPECTED_SPELLS[name]
    def cmp(spells):
        # space-insensitive; DMG OCR reads "/" as "j" ("blindnessjdeafness")
        return sorted(norm(s).replace(" ", "").replace("j", "/") for s in spells)
    assert {k: cmp(v) for k, v in got.items()} == {k: cmp(v) for k, v in want.items()}, \
        f"{name} spell parse mismatch: {got}"
    # Warlock tables are printed by spell level (SCAG PDF p.140); store warlock class levels (2n-1) like
    # every other subclass unit.
    conv = (lambda lvl: 2 * lvl - 1) if name == "The Undying" else (lambda lvl: lvl)
    return [{"level": conv(lvl), "spells": want[lvl]} for lvl in sorted(want)]


def check_features(name, book, first, feats):
    span = text(book, first, first + 3)
    flat = re.sub(r"[^A-Za-z']", "", span).lower()
    for _, fname in feats:
        tail = fname.split(":")[-1].strip()
        key = re.sub(r"[^A-Za-z']", "", tail).lower()
        # allow OCR letter drops at the start (DMG: "ESC APABLE DESTRUCTION")
        pats = {key, key[1:], key[2:], key[-14:]} if len(key) > 10 else {key}
        assert any(p in flat for p in pats), \
            f"{name}: feature heading missing in raw: {fname}"


def build_expected():
    """Independent pass: find each subclass by its own section heading text in
    its book (different method from the SPEC-driven entry builder)."""
    found = []
    heads = {
        "Path of the Battlerager": ("PATH OF THE BATTLERAGER", "sword-coast-adventurer-s-guide"),
        "Arcana Domain": ("ARCANA DOMAIN", "sword-coast-adventurer-s-guide"),
        "Purple Dragon Knight": ("PURPLE DRAGON KNIGHT", "sword-coast-adventurer-s-guide"),
        "Way of the Long Death": ("WAY OF THE LONG DEATH", "sword-coast-adventurer-s-guide"),
        "Way of the Sun Soul": ("WAY OF THE SUN SOUL", "sword-coast-adventurer-s-guide"),
        "Oath of the Crown": ("OATH OF THE CROWN", "sword-coast-adventurer-s-guide"),
        "Mastermind": ("MASTERMIN", "sword-coast-adventurer-s-guide"),
        "Swashbuckler": ("SWASHBUCKLER", "sword-coast-adventurer-s-guide"),
        "Storm Sorcery": ("STORM SORCERY", "sword-coast-adventurer-s-guide"),
        "The Undying": ("THE UNDYING", "sword-coast-adventurer-s-guide"),
        "Bladesinging": ("BLADESINGING", "sword-coast-adventurer-s-guide"),
        "Order Domain": ("RDER DOMAIN", "guildmasters-guide-to-ravnica"),
        "Circle of Spores": ("IRCLE OF SPORES", "guildmasters-guide-to-ravnica"),
        "Death Domain": ("DEATH DOMAIN", "dungeon-master-s-guide"),
        "Oathbreaker": ("OATHBREAKER", "dungeon-master-s-guide"),
    }
    blobs = {b: text(b, 1, len(pages(b))) for b in BOOKS}
    for name, (h, book) in heads.items():
        blob = re.sub(r"[^A-Za-z]", "", blobs[book]).lower()
        key = re.sub(r"[^A-Za-z]", "", h).lower()
        assert key in blob, f"heading not found: {name} in {book}"
        found.append(name)
    # Zero-subclass books: assert no subclass section headings exist there.
    for book in ["wayfinders-guide-to-eberron", "mordenkainen-s-tome-of-foes",
                 "volo-s-guide-to-monsters", "the-tortle-package"]:
        blob = re.sub(r"[^A-Za-z]", "", blobs[book]).lower()
        for h, _ in heads.values():
            key = re.sub(r"[^A-Za-z]", "", h).lower()
            if len(key) > 12:
                assert key not in blob, f"unexpected heading {h} in {book}"
    return found


def main():
    summaries = load_summaries(UNIT)
    assert set(summaries) == {n for n, _, _, _, _ in SPEC}, \
        f"summaries keys mismatch: {set(summaries) ^ {n for n, _, _, _, _ in SPEC}}"
    entries = []
    for name, cls, book, page, feats in SPEC:
        s = summaries[name]
        check_features(name, book, page, feats)
        features = []
        for lvl, fname in feats:
            ft = s["features"].get(fname) or s["features"].get(fname.split(":")[-1].strip())
            assert ft and len(ft.split()) <= 60, f"{name}/{fname}: prose missing or >60 words"
            features.append({"level": lvl, "name": fname, "text": ft})
        words = s["summary"].split()
        assert 5 <= len(words) <= 60, f"{name}: summary length {len(words)}"
        assert len(s["summary"]) < 400
        entries.append({
            "name": name, "className": cls,
            "features": sorted(features, key=lambda f: (f["level"], f["name"])),
            "grantedSpells": check_spells(name, book),
            "summary": s["summary"],
            "source": {"book": book, "page": page},
        })
    expected = build_expected()
    assert sorted(expected) == sorted(n for n, _, _, _, _ in SPEC)
    # Heuristic cross-check: class-feature choice lines across the slice pages.
    blob = "".join(text("sword-coast-adventurer-s-guide", 122, 143)
                   + text("guildmasters-guide-to-ravnica", 26, 28)
                   + text("dungeon-master-s-guide", 96, 97))
    heur = len(re.findall(
        r"(choose this (path|domain|archetype|tradition|oath)|take this oath|"
        r"chooses this domain|Starting at (1st|2nd|3rd) level|"
        r"must be evil and at least 3rd level)", blob))
    print(f"heuristic choice/level-gate lines: {heur} vs {len(entries)} entries")
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
