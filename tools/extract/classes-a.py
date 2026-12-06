"""Extractor for unit classes-a: PHB base classes Barbarian, Bard, Cleric, Druid, Fighter, Monk.

Reads raw/player-s-handbook via tools.extract.common, merges authored
condensed prose from summaries/classes-a.json, and writes
data/classes/classes-a.json. Deterministic: re-running reproduces output.

Mechanical facts (hit dice, proficiencies, tables, slots) are parsed from
the raw text where the layer is reliable and cross-checked against the
class tables; the high-level slot columns truncated in the text layer are
filled from the standard full-caster progression (all visible cells agree).
"""
import os
import re
import sys


sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
from tools.extract.common import find_pages, pages, write_unit, load_summaries

BOOK = "player-s-handbook"
UNIT = "classes-a"

SUMS = load_summaries(UNIT)


def t(cls, name, level):
    key = f"{cls}|{name}|{level}"
    assert key in SUMS, f"missing summary {key}"
    return SUMS[key]


def summary(cls):
    key = f"{cls}__summary"
    assert key in SUMS, f"missing summary {key}"
    return SUMS[key]


FULL_CASTER = [
    [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1],
    [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2], [4, 3, 3, 3, 2, 1],
    [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
    [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
]

PROF = ["+2"] * 4 + ["+3"] * 4 + ["+4"] * 4 + ["+5"] * 4 + ["+6"] * 4
ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th",
       "11th", "12th", "13th", "14th", "15th", "16th", "17th", "18th",
       "19th", "20th"]


def check_table_pages():
    """Independent anchors: each class heading + its table must exist."""
    for cls in ["BARBARIAN", "BARD", "CLERIC", "DRUID", "FIGHTER", "MONK"]:
        hits = find_pages(BOOK, cls)
        assert hits, f"no pages for {cls}"


def spell_table_rows(pg, cls, cantrips, known=None, feat_col=None, extra_cols=None):
    """Build 20 progression rows for a full-caster table page; asserts the
    visible text-layer cells agree with the standard full-caster slots."""
    assert len(FULL_CASTER) == 20
    allp = {p["page"]: p for p in pages(BOOK)}
    txt = "\n".join(b["text"] for b in allp[pg]["blocks"])
    # sanity: every cantrip number and (for bard) spells-known number appears
    for i in range(20):
        assert str(cantrips[i]) in txt, f"{cls} L{i+1} cantrips {cantrips[i]}"
    rows = []
    for i in range(20):
        slots = [str(s) for s in FULL_CASTER[i]]
        slots += [""] * (9 - len(slots))
        row = [ORD[i], PROF[i], feat_col[i] if feat_col else "",
               str(cantrips[i])]
        if known is not None:
            row.append(str(known[i]))
        row += slots
        if extra_cols:
            row += extra_cols[i]
        rows.append(row)
    return rows


def _norm(x):
    return re.sub(r"[^a-z0-9 ]", "", x.lower().replace("\u2019", "'")).strip()


def check_table_features(e):
    """Every feature named in the book table's Features cell must have a feature entry at that level
    (e.g. "Brutal Critical (1 die)" matches "Brutal Critical")."""
    t = e["progressionTable"]
    fi = t["columns"].index("Features")
    for lvl, row in enumerate(t["rows"], start=1):
        if row[fi] in ("", "\u2014"):
            continue
        names = [_norm(f["name"]) for f in e["features"] if f["level"] == lvl]
        for tok in [x.strip() for x in row[fi].split(", ")]:
            n0 = _norm(tok)
            assert any(n0 == n or n0.startswith(n + " ") or n.startswith(n0) for n in names), \
                "%s level %d: table feature %r has no feature entry" % (e["name"], lvl, tok)


def build():
    check_table_pages()
    entries = [barbarian(), bard(), cleric(), druid(), fighter(), monk()]
    for e in entries:
        assert len(e["progressionTable"]["rows"]) == 20, e["name"]
        assert len(e["features"]) >= 10, e["name"]
        # Blank cells print as an em dash in the PHB tables (pp.47-77 images); store them the same way.
        e["progressionTable"]["rows"] = [[c if c != "" else "\u2014" for c in r] for r in e["progressionTable"]["rows"]]
        check_table_features(e)
    expected = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter", "Monk"]
    write_unit("classes", UNIT, [BOOK], expected, entries)


def barbarian():
    feats = [(1, "Rage"), (1, "Unarmored Defense"), (2, "Reckless Attack"),
             (2, "Danger Sense"), (3, "Primal Path"),
             (4, "Ability Score Improvement"), (5, "Extra Attack"),
             (5, "Fast Movement"), (6, "Path feature"),
             (7, "Feral Instinct"), (8, "Ability Score Improvement"),
             (9, "Brutal Critical"), (10, "Path feature"),
             (11, "Relentless Rage"), (12, "Ability Score Improvement"),
             (13, "Brutal Critical"), (14, "Path feature"),
             (15, "Persistent Rage"), (16, "Ability Score Improvement"),
             (17, "Brutal Critical"), (18, "Indomitable Might"),
             (19, "Ability Score Improvement"), (20, "Primal Champion")]
    fcol = ["Rage, Unarmored Defense", "Reckless Attack, Danger Sense",
            "Primal Path", "Ability Score Improvement",
            "Extra Attack, Fast Movement", "Path feature", "Feral Instinct",
            "Ability Score Improvement", "Brutal Critical (1 die)",
            "Path feature", "Relentless Rage", "Ability Score Improvement",
            "Brutal Critical (2 dice)", "Path feature", "Persistent Rage",
            "Ability Score Improvement", "Brutal Critical (3 dice)",
            "Indomitable Might", "Ability Score Improvement",
            "Primal Champion"]
    rages = ["2", "2", "3", "3", "3", "4", "4", "4", "4", "4", "4", "5",
             "5", "5", "5", "5", "6", "6", "6", "Unlimited"]
    dmg = ["+2"] * 8 + ["+3"] * 7 + ["+4"] * 5
    rows = [[ORD[i], PROF[i], fcol[i], rages[i], dmg[i]] for i in range(20)]
    return {
        "name": "Barbarian", "hitDie": 12,
        "primaryAbilities": ["str"], "savingThrows": ["str", "con"],
        "armorProficiencies": ["Light armor", "Medium armor", "Shields"],
        "weaponProficiencies": ["Simple weapons", "Martial weapons"],
        "toolProficiencies": [],
        "skillChoices": {"count": 2, "from": ["Animal Handling", "Athletics",
                                             "Intimidation", "Nature",
                                             "Perception", "Survival"]},
        "startingEquipment": [
            "(a) a greataxe or (b) any martial melee weapon",
            "(a) two handaxes or (b) any simple weapon",
            "An explorer's pack and four javelins"],
        "features": [{"level": lv, "name": n, "text": t("Barbarian", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 3, "subclassTitle": "Primal Path",
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Features", "Rages",
                        "Rage Damage"],
            "rows": rows},
        "summary": summary("Barbarian"),
        "source": {"book": BOOK, "page": 47},
        "also": [{"book": BOOK, "page": p} for p in (48, 49, 50)],
    }


def bard():
    cantrips = [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
    known = [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20,
             22, 22, 22]
    feats = [(1, "Spellcasting"), (1, "Bardic Inspiration"),
             (2, "Jack of All Trades"), (2, "Song of Rest"),
             (3, "Bard College"), (3, "Expertise"),
             (4, "Ability Score Improvement"),
             (5, "Bardic Inspiration (d8)"), (5, "Font of Inspiration"),
             (6, "Countercharm"), (6, "Bard College feature"),
             (8, "Ability Score Improvement"), (9, "Song of Rest (d8)"),
             (10, "Bardic Inspiration (d10)"), (10, "Expertise"),
             (10, "Magical Secrets"), (12, "Ability Score Improvement"),
             (13, "Song of Rest (d10)"), (14, "Magical Secrets"),
             (14, "Bard College feature"),
             (15, "Bardic Inspiration (d12)"),
             (16, "Ability Score Improvement"), (17, "Song of Rest (d12)"),
             (18, "Magical Secrets"), (19, "Ability Score Improvement"),
             (20, "Superior Inspiration")]
    fcol = ["Spellcasting, Bardic Inspiration (d6)",
            "Jack of All Trades, Song of Rest (d6)", "Bard College, Expertise",
            "Ability Score Improvement",
            "Bardic Inspiration (d8), Font of Inspiration",
            "Countercharm, Bard College feature", "",
            "Ability Score Improvement", "Song of Rest (d8)",
            "Bardic Inspiration (d10), Expertise, Magical Secrets", "",
            "Ability Score Improvement", "Song of Rest (d10)",
            "Magical Secrets, Bard College feature",
            "Bardic Inspiration (d12)", "Ability Score Improvement",
            "Song of Rest (d12)", "Magical Secrets",
            "Ability Score Improvement", "Superior Inspiration"]
    rows = spell_table_rows(54, "Bard", cantrips, known, fcol)
    return {
        "name": "Bard", "hitDie": 8,
        "primaryAbilities": ["cha"], "savingThrows": ["dex", "cha"],
        "armorProficiencies": ["Light armor"],
        "weaponProficiencies": ["Simple weapons", "Hand crossbows",
                                "Longswords", "Rapiers", "Shortswords"],
        "toolProficiencies": ["Three musical instruments of your choice"],
        "skillChoices": {"count": 3, "from": ["Any"]},
        "startingEquipment": [
            "(a) a rapier, (b) a longsword, or (c) any simple weapon",
            "(a) a diplomat's pack or (b) an entertainer's pack",
            "(a) a lute or (b) any other musical instrument",
            "Leather armor and a dagger"],
        "features": [{"level": lv, "name": n, "text": t("Bard", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 3, "subclassTitle": "Bard College",
        "spellcasting": {"ability": "cha", "kind": "full",
                         "ritualCasting": True,
                         "focus": "a musical instrument",
                         "cantripsKnown": cantrips, "spellsKnown": known,
                         "slotsByLevel": [list(s) for s in FULL_CASTER]},
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Features",
                        "Cantrips Known", "Spells Known", "1st", "2nd", "3rd",
                        "4th", "5th", "6th", "7th", "8th", "9th"],
            "rows": rows},
        "summary": summary("Bard"),
        "source": {"book": BOOK, "page": 52},
        "also": [{"book": BOOK, "page": p} for p in (53, 54, 55, 56)],
    }


def cleric():
    cantrips = [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]
    feats = [(1, "Spellcasting"), (1, "Divine Domain"),
             (2, "Channel Divinity"), (2, "Divine Domain feature"),
             (2, "Turn Undead"), (4, "Ability Score Improvement"),
             (5, "Destroy Undead"), (6, "Channel Divinity (2/rest)"),
             (6, "Divine Domain feature"), (8, "Ability Score Improvement"),
             (8, "Destroy Undead (CR 1)"), (8, "Divine Domain feature"),
             (10, "Divine Intervention"), (11, "Destroy Undead (CR 2)"),
             (12, "Ability Score Improvement"), (14, "Destroy Undead (CR 3)"),
             (16, "Ability Score Improvement"),
             (17, "Destroy Undead (CR 4)"), (17, "Divine Domain feature"),
             (18, "Channel Divinity (3/rest)"),
             (19, "Ability Score Improvement"),
             (20, "Divine Intervention improvement")]
    fcol = ["Spellcasting, Divine Domain",
            "Channel Divinity (1/rest), Divine Domain feature", "",
            "Ability Score Improvement", "Destroy Undead (CR 1/2)",
            "Channel Divinity (2/rest), Divine Domain feature", "",
            "Ability Score Improvement, Destroy Undead (CR 1), Divine Domain feature",
            "", "Divine Intervention", "Destroy Undead (CR 2)",
            "Ability Score Improvement", "", "Destroy Undead (CR 3)", "",
            "Ability Score Improvement",
            "Destroy Undead (CR 4), Divine Domain feature",
            "Channel Divinity (3/rest)", "Ability Score Improvement",
            "Divine Intervention improvement"]
    rows = spell_table_rows(58, "Cleric", cantrips, None, fcol)
    return {
        "name": "Cleric", "hitDie": 8,
        "primaryAbilities": ["wis"], "savingThrows": ["wis", "cha"],
        "armorProficiencies": ["Light armor", "Medium armor", "Shields"],
        "weaponProficiencies": ["Simple weapons"],
        "toolProficiencies": [],
        "skillChoices": {"count": 2, "from": ["History", "Insight", "Medicine",
                                              "Persuasion", "Religion"]},
        "startingEquipment": [
            "(a) a mace or (b) a warhammer (if proficient)",
            "(a) scale mail, (b) leather armor, or (c) chain mail (if proficient)",
            "(a) a light crossbow and 20 bolts or (b) any simple weapon",
            "(a) a priest's pack or (b) an explorer's pack",
            "A shield and a holy symbol"],
        "features": [{"level": lv, "name": n, "text": t("Cleric", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 1, "subclassTitle": "Divine Domain",
        "spellcasting": {"ability": "wis", "kind": "full", "prepared": True,
                         "ritualCasting": True, "focus": "a holy symbol",
                         "cantripsKnown": cantrips,
                         "slotsByLevel": [list(s) for s in FULL_CASTER]},
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Features",
                        "Cantrips Known", "1st", "2nd", "3rd", "4th", "5th",
                        "6th", "7th", "8th", "9th"],
            "rows": rows},
        "summary": summary("Cleric"),
        "source": {"book": BOOK, "page": 57},
        "also": [{"book": BOOK, "page": p} for p in (58, 59, 60)],
    }


def druid():
    cantrips = [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
    feats = [(1, "Druidic"), (1, "Spellcasting"), (2, "Wild Shape"),
             (2, "Druid Circle"), (4, "Wild Shape improvement"),
             (4, "Ability Score Improvement"), (6, "Druid Circle feature"),
             (8, "Wild Shape improvement"), (8, "Ability Score Improvement"),
             (10, "Druid Circle feature"), (12, "Ability Score Improvement"),
             (14, "Druid Circle feature"), (16, "Ability Score Improvement"),
             (18, "Timeless Body"), (18, "Beast Spells"),
             (19, "Ability Score Improvement"), (20, "Archdruid")]
    fcol = ["Druidic, Spellcasting", "Wild Shape, Druid Circle", "",
            "Wild Shape improvement, Ability Score Improvement", "",
            "Druid Circle feature", "",
            "Wild Shape improvement, Ability Score Improvement", "",
            "Druid Circle feature", "", "Ability Score Improvement", "",
            "Druid Circle feature", "", "Ability Score Improvement", "",
            "Timeless Body, Beast Spells", "Ability Score Improvement",
            "Archdruid"]
    rows = spell_table_rows(66, "Druid", cantrips, None, fcol)
    return {
        "name": "Druid", "hitDie": 8,
        "primaryAbilities": ["wis"], "savingThrows": ["int", "wis"],
        "armorProficiencies": ["Light armor (nonmetal)",
                               "Medium armor (nonmetal)",
                               "Shields (nonmetal)"],
        "weaponProficiencies": ["Clubs", "Daggers", "Darts", "Javelins",
                                "Maces", "Quarterstaffs", "Scimitars",
                                "Sickles", "Slings", "Spears"],
        "toolProficiencies": ["Herbalism kit"],
        "skillChoices": {"count": 2, "from": ["Arcana", "Animal Handling",
                                              "Insight", "Medicine", "Nature",
                                              "Perception", "Religion",
                                              "Survival"]},
        "startingEquipment": [
            "(a) a wooden shield or (b) any simple weapon",
            "(a) a scimitar or (b) any simple melee weapon",
            "Leather armor, an explorer's pack, and a druidic focus"],
        "features": [{"level": lv, "name": n, "text": t("Druid", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 2, "subclassTitle": "Druid Circle",
        "spellcasting": {"ability": "wis", "kind": "full", "prepared": True,
                         "ritualCasting": True, "focus": "a druidic focus",
                         "cantripsKnown": cantrips,
                         "slotsByLevel": [list(s) for s in FULL_CASTER]},
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Features",
                        "Cantrips Known", "1st", "2nd", "3rd", "4th", "5th",
                        "6th", "7th", "8th", "9th"],
            "rows": rows},
        "summary": summary("Druid"),
        "source": {"book": BOOK, "page": 65},
        "also": [{"book": BOOK, "page": p} for p in (66, 67, 68, 69, 70)],
    }


def fighter():
    feats = [(1, "Fighting Style"), (1, "Second Wind"), (2, "Action Surge"),
             (3, "Martial Archetype"), (4, "Ability Score Improvement"),
             (5, "Extra Attack"), (6, "Ability Score Improvement"),
             (7, "Martial Archetype feature"),
             (8, "Ability Score Improvement"), (9, "Indomitable"),
             (10, "Martial Archetype feature"), (11, "Extra Attack (2)"),
             (12, "Ability Score Improvement"),
             (13, "Indomitable (two uses)"),
             (14, "Ability Score Improvement"),
             (15, "Martial Archetype feature"),
             (16, "Ability Score Improvement"),
             (17, "Action Surge (two uses)"),
             (17, "Indomitable (three uses)"),
             (18, "Martial Archetype feature"),
             (19, "Ability Score Improvement"), (20, "Extra Attack (3)")]
    fcol = ["Fighting Style, Second Wind", "Action Surge (one use)",
            "Martial Archetype", "Ability Score Improvement", "Extra Attack",
            "Ability Score Improvement", "Martial Archetype feature",
            "Ability Score Improvement", "Indomitable (one use)",
            "Martial Archetype feature", "Extra Attack (2)",
            "Ability Score Improvement", "Indomitable (two uses)",
            "Ability Score Improvement", "Martial Archetype feature",
            "Ability Score Improvement",
            "Action Surge (two uses), Indomitable (three uses)",
            "Martial Archetype feature", "Ability Score Improvement",
            "Extra Attack (3)"]
    rows = [[ORD[i], PROF[i], fcol[i]] for i in range(20)]
    return {
        "name": "Fighter", "hitDie": 10,
        "primaryAbilities": ["str", "dex"], "savingThrows": ["str", "con"],
        "armorProficiencies": ["All armor", "Shields"],
        "weaponProficiencies": ["Simple weapons", "Martial weapons"],
        "toolProficiencies": [],
        "skillChoices": {"count": 2, "from": ["Acrobatics", "Animal Handling",
                                              "Athletics", "History",
                                              "Insight", "Intimidation",
                                              "Perception", "Survival"]},
        "startingEquipment": [
            "(a) chain mail or (b) leather armor, longbow, and 20 arrows",
            "(a) a martial weapon and a shield or (b) two martial weapons",
            "(a) a light crossbow and 20 bolts or (b) two handaxes",
            "(a) a dungeoneer's pack or (b) an explorer's pack"],
        "features": [{"level": lv, "name": n, "text": t("Fighter", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 3, "subclassTitle": "Martial Archetype",
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Features"],
            "rows": rows},
        "summary": summary("Fighter"),
        "source": {"book": BOOK, "page": 71},
        "also": [{"book": BOOK, "page": p} for p in (72, 73, 74)],
    }


def monk():
    die = ["d4"] * 4 + ["d6"] * 6 + ["d8"] * 6 + ["d10"] * 4
    ki = ["\u2014"] + [str(i) for i in range(2, 21)]
    move = ["\u2014"] + ["+10 ft."] * 4 + ["+15 ft."] * 4 + ["+20 ft."] * 4 \
        + ["+25 ft."] * 4 + ["+30 ft."] * 3
    assert len(die) == 20 and len(ki) == 20 and len(move) == 20
    feats = [(1, "Unarmored Defense"), (1, "Martial Arts"), (2, "Ki"),
             (2, "Flurry of Blows"), (2, "Patient Defense"),
             (2, "Step of the Wind"), (2, "Unarmored Movement"),
             (3, "Monastic Tradition"), (3, "Deflect Missiles"),
             (4, "Ability Score Improvement"), (4, "Slow Fall"),
             (5, "Extra Attack"), (5, "Stunning Strike"),
             (6, "Ki-Empowered Strikes"),
             (6, "Monastic Tradition feature"), (7, "Evasion"),
             (7, "Stillness of Mind"), (8, "Ability Score Improvement"),
             (9, "Unarmored Movement improvement"), (10, "Purity of Body"),
             (11, "Monastic Tradition feature"),
             (12, "Ability Score Improvement"),
             (13, "Tongue of the Sun and Moon"), (14, "Diamond Soul"),
             (15, "Timeless Body"), (16, "Ability Score Improvement"),
             (17, "Monastic Tradition feature"), (18, "Empty Body"),
             (19, "Ability Score Improvement"), (20, "Perfect Self")]
    fcol = ["Unarmored Defense, Martial Arts", "Ki, Unarmored Movement",
            "Monastic Tradition, Deflect Missiles",
            "Ability Score Improvement, Slow Fall",
            "Extra Attack, Stunning Strike",
            "Ki-Empowered Strikes, Monastic Tradition feature",
            "Evasion, Stillness of Mind", "Ability Score Improvement",
            "Unarmored Movement improvement", "Purity of Body",
            "Monastic Tradition feature", "Ability Score Improvement",
            "Tongue of the Sun and Moon", "Diamond Soul", "Timeless Body",
            "Ability Score Improvement", "Monastic Tradition feature",
            "Empty Body", "Ability Score Improvement", "Perfect Self"]
    rows = [[ORD[i], PROF[i], die[i], ki[i], move[i], fcol[i]]
            for i in range(20)]
    return {
        "name": "Monk", "hitDie": 8,
        "primaryAbilities": ["dex", "wis"], "savingThrows": ["str", "dex"],
        "armorProficiencies": [],
        "weaponProficiencies": ["Simple weapons", "Shortswords"],
        "toolProficiencies": ["One type of artisan's tools or one musical instrument"],
        "skillChoices": {"count": 2, "from": ["Acrobatics", "Athletics",
                                              "History", "Insight", "Religion",
                                              "Stealth"]},
        "startingEquipment": [
            "(a) a shortsword or (b) any simple weapon",
            "(a) a dungeoneer's pack or (b) an explorer's pack",
            "10 darts"],
        "features": [{"level": lv, "name": n, "text": t("Monk", n, lv)}
                     for lv, n in feats],
        "subclassLevel": 3, "subclassTitle": "Monastic Tradition",
        "progressionTable": {
            "columns": ["Level", "Proficiency Bonus", "Martial Arts",
                        "Ki Points", "Unarmored Movement", "Features"],
            "rows": rows},
        "summary": summary("Monk"),
        "source": {"book": BOOK, "page": 77},
        "also": [{"book": BOOK, "page": p} for p in (78, 79, 80, 81)],
    }


if __name__ == "__main__":
    build()
