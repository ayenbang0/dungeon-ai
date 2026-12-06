"""Extractor for unit subclasses-xgte: every subclass in Xanathar's ch.1.

Reads raw/xanathar-s-guide-to-everything via common.py, merges the
hand-authored condensed prose in summaries/subclasses-xgte.json, and
calls write_unit. Re-running reproduces data/subclasses/subclasses-xgte.json.

expected comes from the SUBCLASSES table on PDF p.8 (the chapter's own
introduction list), independent of the entry parser below.
"""
import re
import sys

sys.path.insert(0, ".")
from tools.extract import common as C

UNIT = "subclasses-xgte"
BOOK = "xanathar-s-guide-to-everything"

# The chapter's own SUBCLASSES table (PDF p.8): (subclass, class) in table order.
EXPECTED_TABLE = [
    ("Path of the Ancestral Guardian", "Barbarian"),
    ("Path of the Storm Herald", "Barbarian"),
    ("Path of the Zealot", "Barbarian"),
    ("College of Glamour", "Bard"),
    ("College of Swords", "Bard"),
    ("College of Whispers", "Bard"),
    ("Forge Domain", "Cleric"),
    ("Grave Domain", "Cleric"),
    ("Circle of Dreams", "Druid"),
    ("Circle of the Shepherd", "Druid"),
    ("Arcane Archer", "Fighter"),
    ("Cavalier", "Fighter"),
    ("Samurai", "Fighter"),
    ("Way of the Drunken Master", "Monk"),
    ("Way of the Kensei", "Monk"),
    ("Way of the Sun Soul", "Monk"),
    ("Oath of Conquest", "Paladin"),
    ("Oath of Redemption", "Paladin"),
    ("Gloom Stalker", "Ranger"),
    ("Horizon Walker", "Ranger"),
    ("Monster Slayer", "Ranger"),
    ("Inquisitive", "Rogue"),
    ("Mastermind", "Rogue"),
    ("Scout", "Rogue"),
    ("Swashbuckler", "Rogue"),
    ("Divine Soul", "Sorcerer"),
    ("Shadow Magic", "Sorcerer"),
    ("Storm Sorcery", "Sorcerer"),
    ("The Celestial", "Warlock"),
    ("The Hexblade", "Warlock"),
    ("War Magic", "Wizard"),
]

def main():
    sums = C.load_summaries(UNIT)
    # Independent check: every expected subclass named in the p.8 table text
    # (spaceless: the PDF layer splits words like "Horizon Wal ker").
    p8_nospace = norm(C.text(BOOK, 8, 8)).replace(" ", "")
    missing_table = [n for n, _ in EXPECTED_TABLE if norm(n).replace(" ", "") not in p8_nospace]
    if missing_table:
        raise SystemExit(f"expected names missing from p.8 table text: {missing_table}")
    raw_full = C.text(BOOK, 1, 200)
    raw_norm = norm(raw_full)
    raw_nospace = nospace(raw_full)
    entries = []
    for name, cls in EXPECTED_TABLE:
        if name not in sums:
            raise SystemExit(f"no summary authored for {name}")
        s = sums[name]
        if s["class"] != cls:
            raise SystemExit(f"class mismatch for {name}: {s['class']} != {cls}")
        feats = []
        for level, fname, ftext in s["features"]:
            if len(ftext.split()) > 75:
                raise SystemExit(f"feature text too long (>75w): {name}/{fname}")
            if nospace(fname) not in raw_nospace:
                raise SystemExit(f"feature heading not found in raw text: {name}/{fname}")
            feats.append({"level": level, "name": fname, "text": ftext})
        gspells = []
        for lvl, spells in s.get("spells", []):
            for sp in spells:
                if nospace(sp) not in raw_nospace:
                    raise SystemExit(f"spell not found in raw text: {name}/{sp}")
            # Warlock expanded-spell tables (XGtE PDF p.55-56) are printed by spell level; store the warlock
            # class level at which that spell level opens (2n-1), as every other subclass unit does.
            gspells.append({"level": 2 * lvl - 1 if cls == "Warlock" else lvl, "spells": spells})
        if len(s["summary"].split()) > 75:
            raise SystemExit(f"summary too long: {name}")
        entries.append({
            "name": name,
            "className": cls,
            "features": feats,
            "grantedSpells": gspells,
            "summary": s["summary"],
            "source": {"book": BOOK, "page": s["page"]},
            "also": [],
        })
    C.write_unit("subclasses", UNIT, [BOOK], [n for n, _ in EXPECTED_TABLE], entries)
def norm(s):
    s = s.lower()
    s = re.sub(r"[^a-z0-9 ]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def nospace(s):
    return norm(s).replace(" ", "")


if __name__ == "__main__":
    main()
