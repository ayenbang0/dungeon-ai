"""Builder for unit rules-phb-core (category rules, book player-s-handbook).

Covers PHB Chapter 1 (steps, ability scores incl. point buy and standard array, hit points, advancement),
Chapter 4 (character details, height and weight, alignment, languages, inspiration), Chapter 5 (wealth,
starting wealth by class, armor rules and don/doff, weapon proficiency and properties, improvised/silvered/
special weapons, adventuring gear rules, packs, container capacity, expenses with lifestyle tables, trade
goods, services, trinkets), Chapter 6 (multiclassing prerequisites, hit points, proficiencies, class
features, spellcasting slot table; feats intro) and Chapter 7 (Using Ability Scores through Saving Throws).
A summary entry may carry inline "tables" (transcribed from page images) and "also" (extra source pages).

Free text: tools/extract/summaries/rules-phb-core.json (own words, mechanics exact).
Tables: transcribed below from the raw page text (OCR cells cleaned: 'O' -> 0, 'l' -> 1 in numbers).
Run: python tools/extract/rules-phb-core.py   (rewrites data/rules/rules-phb-core.json)
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import write_unit, load_summaries  # noqa: E402

BOOK = "player-s-handbook"
UNIT = "rules-phb-core"
CATEGORY = "rules"


def table(name, columns, rows):
    """Builds one RuleSection table; every row must match the column count."""
    for r in rows:
        assert len(r) == len(columns), f"{name}: row {r} has {len(r)} cells, expected {len(columns)}"
    return {"name": name, "columns": columns, "rows": rows}


def advancement_table():
    # Raw p.12 Character Advancement table.
    xp = [(0, 1, "+2"), (300, 2, "+2"), (900, 3, "+2"), (2700, 4, "+2"), (6500, 5, "+3"),
          (14000, 6, "+3"), (23000, 7, "+3"), (34000, 8, "+3"), (48000, 9, "+4"), (64000, 10, "+4"),
          (85000, 11, "+4"), (100000, 12, "+4"), (120000, 13, "+5"), (140000, 14, "+5"),
          (165000, 15, "+5"), (195000, 16, "+5"), (225000, 17, "+6"), (265000, 18, "+6"),
          (305000, 19, "+6"), (355000, 20, "+6")]
    return table("Character Advancement", ["Experience Points", "Level", "Proficiency Bonus"],
                 [[f"{x:,}", str(lv), pb] for x, lv, pb in xp])


def ability_modifiers_table():
    # Raw p.174 Ability Scores and Modifiers table.
    rows = [("1", "-5"), ("2-3", "-4"), ("4-5", "-3"), ("6-7", "-2"), ("8-9", "-1"), ("10-11", "+0"),
            ("12-13", "+1"), ("14-15", "+2"), ("16-17", "+3"), ("18-19", "+4"), ("20-21", "+5"),
            ("22-23", "+6"), ("24-25", "+7"), ("26-27", "+8"), ("28-29", "+9"), ("30", "+10")]
    return table("Ability Scores and Modifiers", ["Score", "Modifier"], [list(r) for r in rows])


def skills_table():
    # Raw p.175 skills list, grouped by ability.
    rows = [
        ["Strength", "Athletics"],
        ["Dexterity", "Acrobatics, Sleight of Hand, Stealth"],
        ["Constitution", "-"],
        ["Intelligence", "Arcana, History, Investigation, Nature, Religion"],
        ["Wisdom", "Animal Handling, Insight, Medicine, Perception, Survival"],
        ["Charisma", "Deception, Intimidation, Performance, Persuasion"],
    ]
    return table("Skills by Ability", ["Ability", "Skills"], rows)


def exchange_table():
    # Raw p.144 Standard Exchange Rates table.
    cols = ["Coin", "cp", "sp", "ep", "gp", "pp"]
    rows = [
        ["Copper (cp)", "1", "1/10", "1/50", "1/100", "1/1,000"],
        ["Silver (sp)", "10", "1", "1/5", "1/10", "1/100"],
        ["Electrum (ep)", "50", "5", "1", "1/2", "1/20"],
        ["Gold (gp)", "100", "10", "2", "1", "1/10"],
        ["Platinum (pp)", "1,000", "100", "20", "10", "1"],
    ]
    return table("Standard Exchange Rates", cols, rows)


# Section id -> (table name, builder). A summary's "table" key must name the matching table.
TABLE_BUILDERS = {
    "beyond-1st-level": ("advancement", advancement_table),
    "ability-scores-and-modifiers": ("ability-modifiers", ability_modifiers_table),
    "skills": ("skills-by-ability", skills_table),
    "wealth": ("exchange-rates", exchange_table),
}


def build_entries():
    summaries = load_summaries(UNIT)
    entries = []
    for sid, s in summaries.items():
        tables = [table(t["name"], t["columns"], t["rows"]) for t in s.get("tables", [])]
        if sid in TABLE_BUILDERS:
            key, builder = TABLE_BUILDERS[sid]
            assert s.get("table", key) == key, f"{sid}: summary table {s.get('table')} != {key}"
            tables.append(builder())
        elif "table" in s:
            raise AssertionError(f"{sid}: summary names table {s['table']} but no builder exists")
        entries.append({
            "id": sid,
            "title": s["title"],
            "tags": s.get("tags", []),
            "text": s["text"],
            "tables": tables,
            "source": {"book": BOOK, "page": s["page"]},
            "also": s.get("also", []),
        })
    return entries


if __name__ == "__main__":
    entries = build_entries()
    expected = [e["title"] for e in entries]
    write_unit(CATEGORY, UNIT, [BOOK], expected, entries)
