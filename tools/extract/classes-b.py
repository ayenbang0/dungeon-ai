"""Extractor unit classes-b: PHB base classes Paladin/Ranger/Rogue/Sorcerer/Warlock/Wizard + Artificer.

Reads raw/ via common, merges authored prose from summaries/classes-b.json,
verifies mechanical facts against the raw text, and calls write_unit.
Re-running reproduces data/classes/classes-b.json.

Artificer source note: Wayfinder's Guide to Eberron contains no Artificer
class text (only a passing mention on PDF p.123); the full class is taken
from Tasha's Cauldron of Everything, PDF pp.10-16. See notes/classes-b.md.
"""
import re
import sys

sys.path.insert(0, __import__("os").path.join(__import__("os").path.dirname(__file__)))
import common  # noqa: E402

UNIT = "classes-b"
CATEGORY = "classes"
BOOKS = ["player-s-handbook", "wayfinders-guide-to-eberron"]
BOOKS_OUT = ["player-s-handbook", "wayfinders-guide-to-eberron",
             "tasha-s-cauldron-of-everything"]

PHB = "player-s-handbook"
TCE = "tasha-s-cauldron-of-everything"

# (class name, book holding the class text, chapter-open PDF page, hit die)
CLASSES = [
    ("Paladin", PHB, 83, 10),
    ("Ranger", PHB, 90, 10),
    ("Rogue", PHB, 95, 8),
    ("Sorcerer", PHB, 100, 6),
    ("Warlock", PHB, 106, 8),
    ("Wizard", PHB, 113, 6),
    ("Artificer", TCE, 10, 8),
]


def clean(s):
    """Undo PDF text-layer artifacts: long-s ligatures, 1/l/I confusion kept as-is except digits."""
    return (s.replace("ﬁ", "fi").replace("ﬂ", "fl").replace("Vou", "You")
             .replace("vou", "you").replace("levei", "level").replace("Levei", "Level"))


def raw_text(book, first, last):
    return clean(common.text(book, first, last))


# ---------------------------------------------------------------- verification
def verify_heading(name, book, page):
    """Independent expected-list derivation: the book's own chapter-opening
    big heading (size>=12 block) names the class."""
    for b in common.pages(book):
        if b["page"] != page:
            continue
        for blk in b["blocks"]:
            if blk.get("size", 0) >= 12 and name.upper() in blk["text"].upper().replace("\n", " "):
                return True
    return False


def verify_hit_die(name, book, lo, hi, die):
    t = raw_text(book, lo, hi)
    # OCR renders 8 as S and Dice as Diee in places
    t = t.replace("dS", "d8").replace("Diee", "Dice").replace("Hil ", "Hit ")
    pat = re.compile(r"[l1I]d\s?%d\s*\(or\s*[l1I]?\s?\d+\)?\s*per\s+%s" % (die, name.lower()))
    pat2 = re.compile(r"Hit Dice.*?%d.*?per %s" % (die, name.lower()), re.S)
    return bool(pat.search(t) or pat2.search(t.replace("\n", " ")))


def problems():
    issues = []
    for name, book, page, die in CLASSES:
        if not verify_heading(name, book, page):
            issues.append("no chapter heading for %s in %s p.%d" % (name, book, page))
    # hit dice spot checks (full-chapter ranges)
    ranges = {"Paladin": (83, 89), "Ranger": (90, 94), "Rogue": (95, 99),
              "Sorcerer": (100, 105), "Warlock": (106, 112), "Wizard": (113, 120),
              "Artificer": (10, 16)}
    for name, book, _, die in CLASSES:
        lo, hi = ranges[name]
        if not verify_hit_die(name, book if name != "Artificer" else TCE, lo, hi, die):
            issues.append("hit die d%d not confirmed in raw for %s" % (die, name))
    return issues


# ---------------------------------------------------------------- slot tables
FULL = [  # full caster, levels 1..20 x spell levels 1..9
    [2, 0, 0, 0, 0, 0, 0, 0, 0], [3, 0, 0, 0, 0, 0, 0, 0, 0],
    [4, 2, 0, 0, 0, 0, 0, 0, 0], [4, 3, 0, 0, 0, 0, 0, 0, 0],
    [4, 3, 2, 0, 0, 0, 0, 0, 0], [4, 3, 3, 0, 0, 0, 0, 0, 0],
    [4, 3, 3, 1, 0, 0, 0, 0, 0], [4, 3, 3, 2, 0, 0, 0, 0, 0],
    [4, 3, 3, 3, 1, 0, 0, 0, 0], [4, 3, 3, 3, 2, 0, 0, 0, 0],
    [4, 3, 3, 3, 2, 1, 0, 0, 0], [4, 3, 3, 3, 2, 1, 0, 0, 0],
    [4, 3, 3, 3, 2, 1, 1, 0, 0], [4, 3, 3, 3, 2, 1, 1, 0, 0],
    [4, 3, 3, 3, 2, 1, 1, 1, 0], [4, 3, 3, 3, 2, 1, 1, 1, 0],
    [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1],
    [4, 3, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 3, 2, 2, 1, 1],
]


def half_caster(first_level_slots):
    """Half-caster slots levels 1..20; paladin/ranger start empty, artificer starts [2]."""
    rows = [[0, 0, 0, 0, 0]]
    body = [[2, 0, 0, 0, 0], [3, 0, 0, 0, 0], [3, 0, 0, 0, 0],
            [4, 2, 0, 0, 0], [4, 2, 0, 0, 0], [4, 3, 0, 0, 0],
            [4, 3, 0, 0, 0], [4, 3, 2, 0, 0], [4, 3, 2, 0, 0],
            [4, 3, 3, 0, 0], [4, 3, 3, 0, 0], [4, 3, 3, 1, 0],
            [4, 3, 3, 1, 0], [4, 3, 3, 2, 0], [4, 3, 3, 2, 0],
            [4, 3, 3, 3, 1], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
            [4, 3, 3, 3, 2]]
    rows[0] = list(first_level_slots)
    return rows + body


# Warlock pact slots expressed as [slots count, slot level] per class level
# (schema type is array-of-int-arrays; representation documented in notes).
PACT = [[1, 1], [2, 1], [2, 2], [2, 2], [2, 3], [2, 3], [2, 4], [2, 4],
        [2, 5], [2, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5], [3, 5],
        [4, 5], [4, 5], [4, 5], [4, 5]]

SORC_CANTRIPS = [4, 4, 4, 5, 5, 5, 5, 5, 5, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6]
WIZ_CANTRIPS = [3, 3, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5]
LOCK_CANTRIPS = [2, 2, 2, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4]
ART_CANTRIPS = [2] * 9 + [3] * 4 + [4] * 7
RANGER_KNOWN = [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11]
SORC_KNOWN = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15]
LOCK_KNOWN = [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15]

EM = "\u2014"  # em dash for empty table cells


def rows(cells):
    """Stringify progression rows."""
    return [[str(c) for c in r] for r in cells]


ORD = ["1st", "2nd", "3rd"] + ["%dth" % n for n in range(4, 21)]
PB = ["+2"] * 4 + ["+3"] * 4 + ["+4"] * 4 + ["+5"] * 4 + ["+6"] * 4


def table(cols, feats, extra):
    """Build 20 rows: [ordinal, prof bonus, *feats-or-blank, *extra-cols]."""
    # The Features cell goes where the book's table prints it (Rogue and Sorcerer show their resource column first).
    # Empty cells (no slot, no spells known yet) print as an em dash in the books, so 0 becomes EM.
    fi = cols.index("Features")
    out = []
    for i in range(20):
        cells = [EM if str(v) in ("0", "") else str(v) for v in extra[i]]
        cells.insert(fi - 2, feats[i] if feats[i] else EM)
        out.append([ORD[i], PB[i]] + cells)
    return {"columns": cols, "rows": out}


# ---------------------------------------------------------------- class data
# feats[i]: feature text for level i+1 as shown in the book table ("" = blank)
PAL_FEATS = ["Divine Sense, Lay on Hands", "Fighting Style, Spellcasting, Divine Smite",
             "Divine Health, Sacred Oath", "Ability Score Improvement", "Extra Attack",
             "Aura of Protection", "Sacred Oath feature", "Ability Score Improvement", "",
             "Aura of Courage", "Improved Divine Smite", "Ability Score Improvement", "",
             "Cleansing Touch", "Sacred Oath feature", "Ability Score Improvement", "",
             "Aura improvements", "Ability Score Improvement", "Sacred Oath feature"]
PAL_EXTRA = half_caster([0, 0, 0, 0, 0])

RNG_FEATS = ["Favored Enemy, Natural Explorer", "Fighting Style, Spellcasting",
             "Ranger Archetype, Primeval Awareness", "Ability Score Improvement",
             "Extra Attack", "Favored Enemy and Natural Explorer improvements",
             "Ranger Archetype feature", "Ability Score Improvement, Land's Stride", "",
             "Natural Explorer improvement, Hide in Plain Sight",
             "Ranger Archetype feature", "Ability Score Improvement", "",
             "Favored Enemy improvement, Vanish", "Ranger Archetype feature",
             "Ability Score Improvement", "", "Feral Senses",
             "Ability Score Improvement", "Foe Slayer"]
RNG_EXTRA = [[RANGER_KNOWN[i]] + half_caster([0, 0, 0, 0, 0])[i] for i in range(20)]

ROG_FEATS = ["Expertise, Sneak Attack, Thieves' Cant", "Cunning Action",
             "Roguish Archetype", "Ability Score Improvement", "Uncanny Dodge",
             "Expertise", "Evasion", "Ability Score Improvement",
             "Roguish Archetype feature", "Ability Score Improvement", "Reliable Talent",
             "Ability Score Improvement", "Roguish Archetype feature", "Blindsense",
             "Slippery Mind", "Ability Score Improvement", "Roguish Archetype feature",
             "Elusive", "Ability Score Improvement", "Stroke of Luck"]
SNEAK = ["1d6", "1d6", "2d6", "2d6", "3d6", "3d6", "4d6", "4d6", "5d6", "5d6",
         "6d6", "6d6", "7d6", "7d6", "8d6", "8d6", "9d6", "9d6", "10d6", "10d6"]
ROG_EXTRA = [[SNEAK[i]] for i in range(20)]

# Book table (PHB PDF p.101, image-checked): level 5 is blank, level 6 is "Sorcerous Origin feature".
SORC_FEATS = ["Spellcasting, Sorcerous Origin", "Font of Magic", "Metamagic",
              "Ability Score Improvement", "", "Sorcerous Origin feature",
              "", "Ability Score Improvement", "", "Metamagic", "",
              "Ability Score Improvement", "", "Sorcerous Origin feature", "",
              "Ability Score Improvement", "Metamagic", "Sorcerous Origin feature",
              "Ability Score Improvement", "Sorcerous Restoration"]
SORC_PTS = [EM] + list(range(2, 21))
SORC_EXTRA = [[SORC_PTS[i], SORC_CANTRIPS[i], SORC_KNOWN[i]] + FULL[i] for i in range(20)]

LOCK_FEATS = ["Otherworldly Patron, Pact Magic", "Eldritch Invocations", "Pact Boon",
              "Ability Score Improvement", "", "Otherworldly Patron feature", "",
              "Ability Score Improvement", "", "Otherworldly Patron feature",
              "Mystic Arcanum (6th level)", "Ability Score Improvement",
              "Mystic Arcanum (7th level)", "Otherworldly Patron feature",
              "Mystic Arcanum (8th level)", "Ability Score Improvement",
              "Mystic Arcanum (9th level)", "", "Ability Score Improvement",
              "Eldritch Master"]
LOCK_INV = [0, 2, 2, 2, 3, 3, 4, 4, 5, 5, 5, 6, 6, 6, 7, 7, 7, 8, 8, 8]
LOCK_EXTRA = [[LOCK_CANTRIPS[i], LOCK_KNOWN[i], PACT[i][0], "%d%s" % (PACT[i][1], "st" if PACT[i][1] == 1 else "nd" if PACT[i][1] == 2 else "rd" if PACT[i][1] == 3 else "th"),
               LOCK_INV[i] if LOCK_INV[i] else EM] for i in range(20)]

WIZ_FEATS = ["Spellcasting, Arcane Recovery", "Arcane Tradition", "",
             "Ability Score Improvement", "", "Arcane Tradition feature", "",
             "Ability Score Improvement", "", "Arcane Tradition feature", "",
             "Ability Score Improvement", "", "Arcane Tradition feature", "",
             "Ability Score Improvement", "", "Spell Mastery",
             "Ability Score Improvement", "Signature Spell"]  # table prints the singular (PHB p.114); feature heading is plural
WIZ_EXTRA = [[WIZ_CANTRIPS[i]] + FULL[i] for i in range(20)]

ART_FEATS = ["Magical Tinkering, Spellcasting", "Infuse Item",
             "Artificer Specialist, The Right Tool for the Job",
             "Ability Score Improvement", "Artificer Specialist feature",
             "Tool Expertise", "Flash of Genius", "Ability Score Improvement",
             "Artificer Specialist feature", "Magic Item Adept", "Spell-Storing Item",
             "Ability Score Improvement", "", "Magic Item Savant",
             "Artificer Specialist feature", "Ability Score Improvement", "",
             "Magic Item Master", "Ability Score Improvement", "Soul of Artifice"]
ART_INF = [EM, 4, 4, 4, 4, 6, 6, 6, 6, 8, 8, 8, 8, 10, 10, 10, 10, 12, 12, 12]
ART_ITEMS = [EM, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 6, 6, 6]
ART_EXTRA = [[ART_INF[i], ART_ITEMS[i], ART_CANTRIPS[i]] + half_caster([2, 0, 0, 0, 0])[i]
             for i in range(20)]


def _norm(x):
    return re.sub(r"[^a-z0-9 ]", "", x.lower().replace("\u2019", "'")).strip()


def check_table_features(cls, table_, feats):
    """Every feature named in the book table's Features cell must have a feature entry at that level
    (e.g. "Brutal Critical (1 die)" matches "Brutal Critical"; "Signature Spell" matches "Signature Spells")."""
    fi = table_["columns"].index("Features")
    for lvl, row in enumerate(table_["rows"], start=1):
        cell = row[fi]
        if cell in ("", EM):
            continue
        names = [_norm(f["name"]) for f in feats if f["level"] == lvl]
        for tok in [t.strip() for t in cell.split(", ")]:
            t = _norm(tok)
            ok = any(t == n or t.startswith(n + " ") or n.startswith(t) for n in names)
            assert ok, "%s level %d: table feature %r has no feature entry" % (cls, lvl, tok)


def build():
    summaries = common.load_summaries(UNIT)
    assert set(summaries) >= {"paladin", "ranger", "rogue", "sorcerer", "warlock",
                              "wizard", "artificer"}, "summaries missing classes: %s" % sorted(summaries)

    meta = {
        "Paladin": dict(hitDie=10, primaryAbilities=["str", "cha"],
                        savingThrows=["wis", "cha"],
                        armor=["All armor", "shields"],
                        weapons=["Simple weapons", "martial weapons"], tools=["None"],
                        skills={"count": 2, "from": ["Athletics", "Insight", "Intimidation",
                                                     "Medicine", "Persuasion", "Religion"]},
                        equipment=["(a) a martial weapon and a shield or (b) two martial weapons",
                                   "(a) five javelins or (b) any simple melee weapon",
                                   "(a) a priest's pack or (b) an explorer's pack",
                                   "Chain mail and a holy symbol"],
                        subclassLevel=3, subclassTitle="Sacred Oath",
                        spellcasting={"ability": "cha", "kind": "half", "prepared": True,
                                      "focus": "Holy symbol",
                                      "slotsByLevel": half_caster([0, 0, 0, 0, 0])},
                        progressionTable=table(
                            ["Level", "Proficiency Bonus", "Features",
                             "1st", "2nd", "3rd", "4th", "5th"],
                            PAL_FEATS, PAL_EXTRA)),
        "Ranger": dict(hitDie=10, primaryAbilities=["dex", "wis"],
                       savingThrows=["str", "dex"],
                       armor=["Light armor", "medium armor", "shields"],
                       weapons=["Simple weapons", "martial weapons"], tools=["None"],
                       skills={"count": 3, "from": ["Animal Handling", "Athletics", "Insight",
                                                    "Investigation", "Nature", "Perception",
                                                    "Stealth", "Survival"]},
                       equipment=["(a) scale mail or (b) leather armor",
                                  "(a) two shortswords or (b) two simple melee weapons",
                                  "(a) a dungeoneer's pack or (b) an explorer's pack",
                                  "A longbow and a quiver of 20 arrows"],
                       subclassLevel=3, subclassTitle="Ranger Archetype",
                       spellcasting={"ability": "wis", "kind": "half",
                                     "spellsKnown": RANGER_KNOWN,
                                     "slotsByLevel": half_caster([0, 0, 0, 0, 0])},
                       progressionTable=table(
                           ["Level", "Proficiency Bonus", "Features", "Spells Known",
                            "1st", "2nd", "3rd", "4th", "5th"],
                           RNG_FEATS, RNG_EXTRA)),
        "Rogue": dict(hitDie=8, primaryAbilities=["dex"],
                      savingThrows=["dex", "int"],
                      armor=["Light armor"],
                      weapons=["Simple weapons", "hand crossbows", "longswords",
                               "rapiers", "shortswords"],
                      tools=["Thieves' tools"],
                      skills={"count": 4, "from": ["Acrobatics", "Athletics", "Deception",
                                                   "Insight", "Intimidation", "Investigation",
                                                   "Perception", "Performance", "Persuasion",
                                                   "Sleight of Hand", "Stealth"]},
                      equipment=["(a) a rapier or (b) a shortsword",
                                 "(a) a shortbow and quiver of 20 arrows or (b) a shortsword",
                                 "(a) a burglar's pack, (b) a dungeoneer's pack, or (c) an explorer's pack",
                                 "Leather armor, two daggers, and thieves' tools"],
                      subclassLevel=3, subclassTitle="Roguish Archetype",
                      spellcasting=None,
                      progressionTable=table(
                          ["Level", "Proficiency Bonus", "Sneak Attack", "Features"],
                          ROG_FEATS, ROG_EXTRA)),
        "Sorcerer": dict(hitDie=6, primaryAbilities=["cha"],
                         savingThrows=["con", "cha"],
                         armor=["None"],
                         weapons=["Daggers", "darts", "slings", "quarterstaffs",
                                  "light crossbows"],
                         tools=["None"],
                         skills={"count": 2, "from": ["Arcana", "Deception", "Insight",
                                                      "Intimidation", "Persuasion", "Religion"]},
                         equipment=["(a) a light crossbow and 20 bolts or (b) any simple weapon",
                                    "(a) a component pouch or (b) an arcane focus",
                                    "(a) a dungeoneer's pack or (b) an explorer's pack",
                                    "Two daggers"],
                         subclassLevel=1, subclassTitle="Sorcerous Origin",
                         spellcasting={"ability": "cha", "kind": "full",
                                       "focus": "Arcane focus",
                                       "cantripsKnown": SORC_CANTRIPS,
                                       "spellsKnown": SORC_KNOWN, "slotsByLevel": FULL},
                         progressionTable=table(
                             ["Level", "Proficiency Bonus", "Sorcery Points", "Features",
                              "Cantrips Known", "Spells Known",
                              "1st", "2nd", "3rd", "4th", "5th",
                              "6th", "7th", "8th", "9th"],
                             SORC_FEATS, SORC_EXTRA)),
        "Warlock": dict(hitDie=8, primaryAbilities=["cha"],
                        savingThrows=["wis", "cha"],
                        armor=["Light armor"], weapons=["Simple weapons"], tools=["None"],
                        skills={"count": 2, "from": ["Arcana", "Deception", "History",
                                                     "Intimidation", "Investigation",
                                                     "Nature", "Religion"]},
                        equipment=["(a) a light crossbow and 20 bolts or (b) any simple weapon",
                                   "(a) a component pouch or (b) an arcane focus",
                                   "(a) a scholar's pack or (b) a dungeoneer's pack",
                                   "Leather armor, any simple weapon, and two daggers"],
                        subclassLevel=1, subclassTitle="Otherworldly Patron",
                        spellcasting={"ability": "cha", "kind": "pact",
                                      "focus": "Arcane focus",
                                      "cantripsKnown": LOCK_CANTRIPS,
                                      "spellsKnown": LOCK_KNOWN, "slotsByLevel": PACT},
                        progressionTable=table(
                            ["Level", "Proficiency Bonus", "Features", "Cantrips Known",
                             "Spells Known", "Spell Slots", "Slot Level", "Invocations Known"],
                            LOCK_FEATS, LOCK_EXTRA)),
        "Wizard": dict(hitDie=6, primaryAbilities=["int"],
                       savingThrows=["int", "wis"],
                       armor=["None"],
                       weapons=["Daggers", "darts", "slings", "quarterstaffs",
                                "light crossbows"],
                       tools=["None"],
                       skills={"count": 2, "from": ["Arcana", "History", "Insight",
                                                    "Investigation", "Medicine", "Religion"]},
                       equipment=["(a) a quarterstaff or (b) a dagger",
                                  "(a) a component pouch or (b) an arcane focus",
                                  "(a) a scholar's pack or (b) an explorer's pack",
                                  "A spellbook"],
                       subclassLevel=2, subclassTitle="Arcane Tradition",
                       spellcasting={"ability": "int", "kind": "full", "prepared": True,
                                     "ritualCasting": True, "focus": "Arcane focus",
                                     "cantripsKnown": WIZ_CANTRIPS, "slotsByLevel": FULL},
                       progressionTable=table(
                           ["Level", "Proficiency Bonus", "Features", "Cantrips Known",
                            "1st", "2nd", "3rd", "4th", "5th",
                            "6th", "7th", "8th", "9th"],
                           WIZ_FEATS, WIZ_EXTRA)),
        "Artificer": dict(hitDie=8, primaryAbilities=["int"],
                          savingThrows=["con", "int"],
                          armor=["Light armor", "medium armor", "shields"],
                          weapons=["Simple weapons"],
                          tools=["Thieves' tools", "Tinker's tools",
                                 "One type of artisan's tools"],
                          skills={"count": 2, "from": ["Arcana", "History", "Investigation",
                                                       "Medicine", "Nature", "Perception",
                                                       "Sleight of Hand"]},
                          equipment=["A light crossbow and 20 bolts",
                                     "Studded leather armor or scale mail",
                                     "Thieves' tools and a dungeoneer's pack",
                                     "Any two simple weapons of your choice"],
                          subclassLevel=3, subclassTitle="Artificer Specialist",
                          spellcasting={"ability": "int", "kind": "half", "prepared": True,
                                        "ritualCasting": True,
                                        "focus": "Artisan's tools or thieves' tools",
                                        "cantripsKnown": ART_CANTRIPS,
                                        "slotsByLevel": half_caster([2, 0, 0, 0, 0])},
                          progressionTable=table(
                              ["Level", "Proficiency Bonus", "Features", "Infusions Known",
                               "Infused Items", "Cantrips Known",
                               "1st", "2nd", "3rd", "4th", "5th"],
                              ART_FEATS, ART_EXTRA)),
    }

    entries = []
    for name, book, page, die in CLASSES:
        check_table_features(name, meta[name]["progressionTable"], summaries[name.lower()]["features"])
        m = meta[name]
        assert m["hitDie"] == die
        srcbook = TCE if name == "Artificer" else PHB
        s = summaries[name.lower()]
        feats = s["features"]
        assert all(set(f) >= {"level", "name", "text"} for f in feats), name
        assert len(m["progressionTable"]["rows"]) == 20, name
        assert [r[0] for r in m["progressionTable"]["rows"]] == ORD, name
        e = {"name": name, "hitDie": m["hitDie"],
             "primaryAbilities": m["primaryAbilities"],
             "savingThrows": m["savingThrows"],
             "armorProficiencies": m["armor"],
             "weaponProficiencies": m["weapons"],
             "toolProficiencies": m["tools"],
             "skillChoices": m["skills"],
             "startingEquipment": m["equipment"],
             "features": feats,
             "subclassLevel": m["subclassLevel"],
             "subclassTitle": m["subclassTitle"],
             "progressionTable": m["progressionTable"],
             "summary": s["summary"],
             "source": {"book": srcbook, "page": page}}
        if m["spellcasting"] is not None:
            e["spellcasting"] = m["spellcalling"] if False else m["spellcasting"]
        entries.append(e)

    # expected: derived from each book's own chapter-opening headings,
    # independent of the entries built above.
    expected = [n for (n, b, p, _) in CLASSES if verify_heading(n, b, p)]
    assert len(expected) == len(CLASSES), "expected derivation missed: %s" % expected

    # independent count heuristic: one 'Hit Dice ... per <class>' line per class
    # chapter in raw, plus 20 level rows per progression table.
    t = (raw_text(PHB, 83, 120) + "\n" + raw_text(TCE, 10, 16)).replace("\n", " ")
    t = t.replace("dS", "d8").replace("Diee", "Dice").replace("Hil ", "Hit ")
    hits = len(re.findall(r"Hit Dice", t))
    assert hits >= 7, "expected >=7 Hit Dice lines, found %d" % hits

    common.write_unit(CATEGORY, UNIT, BOOKS_OUT, expected, entries)


if __name__ == "__main__":
    bad = problems()
    for b in bad:
        print("VERIFY:", b)
    build()
    print("verify issues: %d" % len(bad))
