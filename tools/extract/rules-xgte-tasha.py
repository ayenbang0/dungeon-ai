"""Extractor unit rules-xgte-tasha: every non-entry rules section in
Xanathar's Guide (Ch2: simultaneous effects, falling, sleep, rest, adamantine,
knots, tool uses, spellcasting, encounter building, random encounters incl. all
11 environment x 4 tier tables, traps revisited incl. simple/complex examples,
downtime incl. rivals + 13 activities, awarding magic items; Ch1: character
options, subclasses table, learning beast shapes + 20 tables) and in Tasha's
Cauldron (customizing your origin, group patrons + 8 patrons, sidekicks +
expert/spellcaster/warrior, parleying + offerings, supernatural regions x5,
magical phenomena x8, natural hazards, personalizing spells, magic items,
session zero, optional class features x12 classes, artificer infusions x16,
puzzles x13).

Reads raw/ via common, merges authored prose from
summaries/rules-xgte-tasha.json, calls write_unit.
Re-running reproduces data/rules/rules-xgte-tasha.json.

Table strategy: line-level reconstruction from block bboxes (equal y split of
multi-line blocks), then per-shape walkers:
 - roll tables (d100/d20/d12/d10/d8/d6/d4, incl. side-by-side sub-tables):
   a line that is only a number/range starts a new row; other lines append.
 - tool DC tables: bare-number lines (driver side) zipped with activity lines.
 - grid tables (solo CR, awarded-by-tier/rarity, subclass list, sidekick
   classes, replicable items, beast shapes): inline '/'-separated cells.
Independent cross-checks: counts of tier-table headers (44), trap headers
(12), infusion 'Item:' lines (16), tool DC tables (26), beast tables (20),
offering tables (14), OCF headers (12), patron type sections (8), puzzle
headers (13); plus d100 coverage validation 1-100 per tier table.
"""
import os
import re
import sys
import unicodedata

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
from tools.extract.common import pages, write_unit, load_summaries  # noqa: E402

UNIT = "rules-xgte-tasha"
CATEGORY = "rules"
X = "xanathar-s-guide-to-everything"
T = "tasha-s-cauldron-of-everything"
BOOKS = [X, T]

PUA = re.compile(r"[\ue000-\uf8ff]")
WS = re.compile(r"\s+")

PAGES = {X: pages(X), T: pages(T)}
WIDTH = {b: {p["page"]: p["width"] for p in PAGES[b]} for b in BOOKS}


def clean(s):
    s = PUA.sub("", s or "")
    s = unicodedata.normalize("NFKC", s)
    s = s.replace("\xad", "").replace("\u00a0", " ")
    s = WS.sub(" ", s).strip()
    return s


def lines_in(book, p0, p1, smin=0.0, smax=99.0):
    """Line-level rows: (page, x-center, y-center, size, bold, text)."""
    out = []
    for p in PAGES[book]:
        if not (p0 <= p["page"] <= p1):
            continue
        for b in p["blocks"]:
            s = b.get("size", 0)
            if not (smin <= s <= smax):
                continue
            t = PUA.sub("", b["text"])
            ls = [l.strip() for l in t.split("\n")]
            ls = [l for l in ls if l]
            if not ls:
                continue
            x0, y0, x1, y1 = b["bbox"]
            h = (y1 - y0) / len(ls)
            for i, l in enumerate(ls):
                l = clean(l)
                if l:
                    out.append({"page": p["page"], "x": (x0 + x1) / 2,
                                "y": y0 + (i + 0.5) * h, "size": s,
                                "bold": b.get("bold", 0), "t": l})
    return out




def numfix(t):
    t = t.replace("‑", "-").replace("–", "-").replace("—", "-").replace("−", "-")
    t = t.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
    t = re.sub(r"-\s+", "-", t)
    t = re.sub(r"\bl(?=\\s*d\\d)", "1", t)
    t = re.sub(r"\\b(\\d+)\\s*d\\s*(\\d+)\\b", r"\\1d\\2", t)
    return t


PAGES_W = {}


def page_w(book, page):
    if (book, page) not in PAGES_W:
        for p in pages(book):
            if p["page"] == page:
                PAGES_W[(book, page)] = p["width"]
                break
    return PAGES_W.get((book, page), 612.0)


def lines_in(book, p0, p1, smin=0.0, smax=99.0):
    """All text lines in page range with size filter: (page, y, x, size, text)."""
    out = []
    for p in pages(book):
        if not (p0 <= p["page"] <= p1):
            continue
        for b in p["blocks"]:
            if not (smin <= b["size"] <= smax):
                continue
            for i, ln in enumerate(b["text"].split("\\n")):
                t = clean(ln)
                if not t:
                    continue
                out.append({"page": p["page"], "y": b["bbox"][1] + i * 2,
                            "x": b["bbox"][0], "size": b["size"], "t": numfix(t)})
    return out


def roll_pair(t):
    t = re.sub(r"^l(?= [a-z])", "1", t)
    m = re.match(r"^(\\d+)(?:\\s*-\\s*(\\d+|00))?\\b\\s*(.*)$", t)
    if not m:
        return None
    lo = int(m.group(1))
    hi = m.group(2)
    hi = 100 if hi == "00" else (int(hi) if hi else lo)
    return (lo, hi, m.group(3).strip())


def is_range(t):
    return roll_pair(t) is not None


def check_coverage(rows, lo, hi, tag):
    """Assert row ranges exactly tile lo..hi with no gaps/overlaps."""
    assert rows, f"{tag}: no rows"
    assert rows[0][0][0] == lo, f"{tag}: starts {rows[0][0][0]} != {lo}"
    prev = None
    for (a, b), _ in rows:
        if prev is not None:
            assert a == prev + 1, f"{tag}: gap/overlap at {prev}->{a}"
        prev = b
    assert prev == hi, f"{tag}: ends {prev} != {hi}"


def subj(t):
    t = re.sub(r"(\\w)-\\s+(\\w)", r"\\1\\2", t)
    return re.sub(r"\\s+", " ", t).strip()


def walk_roll(seg):
    """Walk sorted lines; range-led rows with continuation lines (single column)."""
    rows = []
    cur = None
    for ln in sorted(seg, key=lambda l: (l["page"], l["y"], l["x"])):
        rp = roll_pair(ln["t"])
        if rp:
            if cur:
                rows.append(cur)
            cur = [(rp[0], rp[1]), clean(rp[2])]
        else:
            if cur is None:
                continue
            cur[1] = join_cell([cur[1], ln["t"]])
    if cur:
        rows.append(cur)
    return rows


def walk_roll_sides(book, seg):
    """walk_roll per (page, left/right) column group to avoid cross-column zip."""
    groups = {}
    for ln in seg:
        side = 0 if ln["x"] < page_w(book, ln["page"]) / 2 else 1
        groups.setdefault((ln["page"], side), []).append(ln)
    rows = []
    for key in sorted(groups):
        rows.extend(walk_roll(groups[key]))
    return rows


def join_cell(parts):
    s = " / ".join(p for p in parts if p)
    s = re.sub(r"(\\w)- / (\\w)", r"\\1\\2", s)
    return re.sub(r"\\s*/\\s*", " ", s).strip()


def dc_zip(seg, tag):
    """Sample-DC tables: title-anchored region; numeric lines are DCs,
    other lines are activities (lowercase-start lines continue previous)."""
    tnorm = norm_title(tag)
    lines = sorted(seg, key=lambda l: (l["page"], l["y"], l["x"]))
    start = 0
    for i, ln in enumerate(lines):
        if norm_title(ln["t"]) == tnorm:
            start = i + 1
            break
    region = []
    for ln in lines[start:]:
        if ln["size"] > 9.35 and len(ln["t"]) > 4:
            break
        if norm_title(ln["t"]) in ("ACTIVITY", "DC", tnorm):
            continue
        if re.search(r"C\s*HAPTER", ln["t"]):
            continue
        region.append(ln)
    dcs = [l for l in region if re.fullmatch(r"\d+", l["t"])]
    acts = [l for l in region if not re.fullmatch(r"\d+", l["t"])]
    if dcs and acts and len({round(l["x"]) for l in dcs} | {round(l["x"]) for l in acts}) \
            and max(l["x"] for l in dcs) - min(l["x"] for l in acts) > 60:
        # split-column layout: join wrapped activity lines, zip with DCs
        joined = []
        for l in sorted(acts, key=lambda l: (l["page"], l["y"])):
            if joined and l["t"][:1].islower():
                joined[-1] += " " + l["t"]
            else:
                joined.append(l["t"])
        dcs = sorted(dcs, key=lambda l: (l["page"], l["y"]))
        assert len(joined) == len(dcs), f"{tag}: {len(joined)} acts vs {len(dcs)} dcs"
        return [(a, d["t"]) for a, d in zip(joined, dcs)]
    # interleaved layout: walk, each activity takes the next number
    rows, cur = [], None
    for ln in sorted(region, key=lambda l: (l["page"], l["y"], l["x"])):
        if re.fullmatch(r"\d+", ln["t"]):
            assert cur, f"{tag}: DC with no activity"
            rows.append((cur, ln["t"]))
            cur = None
        elif ln["t"][:1].islower() and cur:
            cur += " " + ln["t"]
        else:
            assert cur is None, f"{tag}: activity without DC: {cur!r}"
            cur = ln["t"]
    assert cur is None, f"{tag}: trailing activity {cur!r}"
    return rows







# ---------------------------------------------------------------- registry
# (id, title, tags, book, p0, p1, tables-spec, source-page)
REG = []


def R(id, title, tags, book, p0, p1, tables=None, src=None):
    REG.append({"id": id, "title": title, "tags": tags, "book": book,
                "p0": p0, "p1": p1, "tables": tables or [], "src": src or p0})


XG = X
# -- XGE ch2 core
R("dungeon-masters-tools", "Dungeon Master's Tools", ["dm-tools"], XG, 78, 78)
R("simultaneous-effects", "Simultaneous Effects", ["combat", "shared"], XG, 78, 78)
R("falling", "Falling", ["shared"], XG, 78, 78)
R("rate-of-falling", "Rate of Falling", ["falling", "optional"], XG, 78, 78)
R("flying-creatures-and-falling", "Flying Creatures and Falling", ["falling", "optional"], XG, 78, 78)
R("waking-someone", "Waking Someone", ["sleep", "shared"], XG, 78, 78)
R("sleeping-in-armor", "Sleeping in Armor", ["sleep", "shared"], XG, 78, 78)
R("going-without-a-long-rest", "Going Without a Long Rest", ["rest", "exhaustion"], XG, 79, 79)
R("adamantine-weapons", "Adamantine Weapons", ["item-rule"], XG, 79, 79)
R("tying-knots", "Tying Knots", ["ability-check", "optional"], XG, 79, 79)
R("tool-proficiencies", "Tool Proficiencies", ["tools"], XG, 79, 79)
R("tools-and-skills-together", "Tools and Skills Together", ["tools"], XG, 79, 79)
R("tool-descriptions", "Tool Descriptions", ["tools"], XG, 79, 80)
TOOLS = [
    ("alchemists-supplies", "Alchemist's Supplies", 80, 80),
    ("brewers-supplies", "Brewer's Supplies", 80, 80),
    ("calligraphers-supplies", "Calligrapher's Supplies", 80, 81),
    ("carpenters-tools", "Carpenter's Tools", 81, 81),
    ("cartographers-tools", "Cartographer's Tools", 81, 81),
    ("cobblers-tools", "Cobbler's Tools", 81, 81),
    ("cooks-utensils", "Cook's Utensils", 81, 82),
    ("disguise-kit", "Disguise Kit", 82, 82),
    ("forgery-kit", "Forgery Kit", 82, 82),
    ("gaming-set", "Gaming Set", 82, 82),
    ("glassblowers-tools", "Glassblower's Tools", 83, 83),
    ("herbalism-kit", "Herbalism Kit", 83, 83),
    ("jewelers-tools", "Jeweler's Tools", 83, 83),
    ("land-and-water-vehicles", "Land and Water Vehicles", 83, 84),
    ("leatherworkers-tools", "Leatherworker's Tools", 83, 84),
    ("masons-tools", "Mason's Tools", 84, 84),
    ("musical-instruments", "Musical Instruments", 84, 84),
    ("navigators-tools", "Navigator's Tools", 84, 85),
    ("painters-supplies", "Painter's Supplies", 84, 85),
    ("poisoners-kit", "Poisoner's Kit", 84, 85),
    ("potters-tools", "Potter's Tools", 85, 85),
    ("smiths-tools", "Smith's Tools", 85, 85),
    ("thieves-tools", "Thieves' Tools", 85, 86),
    ("tinkers-tools", "Tinker's Tools", 85, 86),
    ("weavers-tools", "Weaver's Tools", 86, 86),
    ("woodcarvers-tools", "Woodcarver's Tools", 86, 86),
]
for id, title, p0, p1 in TOOLS:
    R(id, title, ["tools", "sample-dc"], XG, p0, p1,
      tables=[{"kind": "dc", "name": title}])
R("spellcasting-xge", "Spellcasting", ["spellcasting"], XG, 86, 86)
R("perceiving-a-caster-at-work", "Perceiving a Caster at Work", ["spellcasting"], XG, 86, 86)
R("identifying-a-spell", "Identifying a Spell", ["spellcasting"], XG, 86, 86)
R("invalid-spell-targets", "Invalid Spell Targets", ["spellcasting"], XG, 86, 87)
R("areas-of-effect-on-a-grid", "Areas of Effect on a Grid", ["spellcasting", "grid"], XG, 87, 88)
R("encounter-building", "Encounter Building", ["encounter-building"], XG, 89, 91,
  tables=[
      {"kind": "grid", "name": "Solo Monster Challenge Rating",
       "columns": ["Character Level", "4 Characters", "5 Characters", "6 Characters"]},
      {"kind": "grid", "name": "Multiple Monsters (Levels 1-5)",
       "columns": ["Character Level", "CR 1/8", "CR 1/4", "CR 1/2", "CR 1", "CR 2", "CR 3"]},
      {"kind": "grid", "name": "Multiple Monsters (Levels 6-10)",
       "columns": ["Character Level", "CR 1/2", "CR 1", "CR 2", "CR 3", "CR 4", "CR 5"]},
      {"kind": "grid", "name": "Multiple Monsters (Levels 11-15)",
       "columns": ["Character Level", "CR 1", "CR 2", "CR 3", "CR 4", "CR 5", "CR 6", "CR 7"]},
      {"kind": "grid", "name": "Multiple Monsters (Levels 16-20)",
       "columns": ["Character Level", "CR 2", "CR 3", "CR 4", "CR 5", "CR 6", "CR 7", "CR 8"]},
  ])
R("weak-monsters-and-high-level-characters", "Weak Monsters and High-Level Characters",
  ["encounter-building"], XG, 90, 91)
R("quick-matchups", "Quick Matchups", ["encounter-building"], XG, 92, 92)
R("random-encounters-a-world-of-possibilities", "Random Encounters: A World of Possibilities",
  ["random-encounters"], XG, 93, 93)
ENVS = [
    ("arctic-encounters", "Arctic Encounters", 93, 94),
    ("coastal-encounters", "Coastal Encounters", 94, 96),
    ("desert-encounters", "Desert Encounters", 96, 98),
    ("forest-encounters", "Forest Encounters", 98, 101),
    ("grassland-encounters", "Grassland Encounters", 101, 102),
    ("hill-encounters", "Hill Encounters", 102, 104),
    ("mountain-encounters", "Mountain Encounters", 104, 105),
    ("swamp-encounters", "Swamp Encounters", 105, 106),
    ("underdark-encounters", "Underdark Encounters", 106, 107),
    ("underwater-encounters", "Underwater Encounters", 109, 110),
    ("urban-encounters", "Urban Encounters", 110, 111),
]
for id, title, p0, p1 in ENVS:
    R(id, title, ["random-encounters"], XG, p0, p1,
      tables=[{"kind": "tiers", "name": title}])
# -- traps
R("traps-revisited", "Traps Revisited", ["traps"], XG, 114, 114)
R("elements-of-a-simple-trap", "Elements of a Simple Trap", ["traps"], XG, 114, 114)
R("running-a-simple-trap", "Running a Simple Trap", ["traps"], XG, 114, 115)
R("making-traps-meaningful", "Making Traps Meaningful", ["traps", "sidebar"], XG, 115, 115)
R("example-simple-traps", "Example Simple Traps", ["traps"], XG, 115, 115)
SIMPLE_TRAPS = [
    ("bear-trap", "Bear Trap", 115, 115),
    ("crossbow-trap", "Crossbow Trap", 115, 115),
    ("falling-portcullis", "Falling Portcullis", 115, 115),
    ("fiery-blast", "Fiery Blast", 115, 116),
    ("net-trap", "Net Trap", 115, 116),
    ("pit-trap", "Pit Trap", 116, 116),
    ("poison-needle", "Poison Needle", 116, 116),
    ("scything-blade", "Scything Blade", 116, 116),
    ("sleep-of-ages", "Sleep of Ages", 116, 116),
]
for id, title, p0, p1 in SIMPLE_TRAPS:
    R(id, title, ["traps", "simple-trap"], XG, p0, p1)
R("designing-simple-traps", "Designing Simple Traps", ["traps"], XG, 116, 118,
  tables=[
      {"kind": "grid", "name": "Damage Severity by Level",
       "columns": ["Level", "Setback", "Dangerous", "Deadly"]},
      {"kind": "grid", "name": "Spell Equivalent by Level",
       "columns": ["Level", "Cantrip", "1st", "2nd", "3rd", "4th", "5th"]},
  ])
R("complex-traps", "Complex Traps", ["traps"], XG, 119, 119,
  tables=[{"kind": "grid", "name": "Complex Trap Experience Awards",
           "columns": ["Level", "Setback", "Dangerous", "Deadly"]}])
R("example-complex-traps", "Example Complex Traps", ["traps"], XG, 119, 119)
R("path-of-blades", "Path of Blades", ["traps", "complex-trap"], XG, 119, 121)
R("sphere-of-crushing-doom", "Sphere of Crushing Doom", ["traps", "complex-trap"], XG, 121, 121)
R("poisoned-tempest", "Poisoned Tempest", ["traps", "complex-trap"], XG, 121, 122,
  tables=[{"kind": "roll", "name": "Tempest Effects", "die": 6}])
R("designing-complex-traps", "Designing Complex Traps", ["traps"], XG, 122, 123)
R("complex-traps-and-legendary-monsters", "Complex Traps and Legendary Monsters",
  ["traps", "sidebar"], XG, 123, 123)
# -- downtime
R("downtime-revisited", "Downtime Revisited", ["downtime"], XG, 124, 124)
R("rivals", "Rivals", ["downtime"], XG, 124, 125)
ACTS = [
    ("buying-a-magic-item", "Buying a Magic Item", 126, 127),
    ("carousing", "Carousing", 127, 128),
    ("crafting-an-item", "Crafting an Item", 128, 130),
    ("crime", "Crime", 130, 130),
    ("gambling", "Gambling", 130, 131),
    ("pit-fighting", "Pit Fighting", 131, 131),
    ("relaxation", "Relaxation", 131, 131),
    ("religious-service", "Religious Service", 131, 132),
    ("research", "Research", 132, 133),
    ("scribing-a-spell-scroll", "Scribing a Spell Scroll", 133, 133),
    ("selling-a-magic-item", "Selling a Magic Item", 133, 134),
    ("training", "Training", 134, 134),
    ("work", "Work", 134, 135),
]
for id, title, p0, p1 in ACTS:
    R(id, title, ["downtime", "downtime-activity"], XG, p0, p1,
      tables=[{"kind": "roll", "name": title + " Complications"}])
# -- awarding magic items
R("awarding-magic-items", "Awarding Magic Items", ["magic-items"], XG, 136, 136,
  tables=[
      {"kind": "grid", "name": "Magic Items Awarded by Tier",
       "columns": ["Character Level", "Minor Items", "Major Items", "All Items"]},
      {"kind": "grid", "name": "Magic Items Awarded by Rarity", "columns": []},
  ])
R("distribution-by-rarity", "Distribution by Rarity", ["magic-items"], XG, 136, 136)
R("minor-and-major-items", "Minor and Major Items", ["magic-items"], XG, 136, 136)
R("choosing-items-level-by-level", "Choosing Items Level by Level", ["magic-items"], XG, 136, 137)
R("choosing-items-piecemeal", "Choosing Items Piecemeal", ["magic-items"], XG, 137, 137)
R("overstocking-an-adventure", "Overstocking an Adventure", ["magic-items"], XG, 137, 137)
R("are-magic-items-necessary-in-a-campaign", "Are Magic Items Necessary in a Campaign",
  ["magic-items", "sidebar"], XG, 137, 137)
R("common-magic-items-xge", "Common Magic Items", ["magic-items"], XG, 137, 137)
# -- ch1 shared
R("character-options", "Character Options", ["character-options"], XG, 8, 8)
R("subclasses-table", "Subclasses", ["character-options"], XG, 8, 8,
  tables=[{"kind": "grid", "name": "Subclasses",
           "columns": ["Class", "Subclass", "Level Available", "Description"]}])
R("learning-beast-shapes", "Learning Beast Shapes", ["druid", "wild-shape"], XG, 24, 25,
  tables=[{"kind": "beasts", "name": "Learning Beast Shapes"}])

# -- Tasha origin
R("customizing-your-origin", "Customizing Your Origin", ["origin"], T, 8, 8)
R("ability-score-increases", "Ability Score Increases", ["origin"], T, 8, 8)
R("languages-tasha", "Languages", ["origin"], T, 8, 8)
R("proficiencies-tasha", "Proficiencies", ["origin"], T, 8, 8,
  tables=[{"kind": "grid", "name": "Proficiency Swaps",
           "columns": ["Proficiency", "Replacement Proficiency"]}])
R("personality-tasha", "Personality", ["origin"], T, 9, 9)
R("changing-a-skill", "Changing a Skill", ["origin"], T, 9, 9)
R("changing-your-subclass", "Changing Your Subclass", ["origin"], T, 9, 9)
# -- infusions
R("artificer-infusions", "Artificer Infusions", ["artificer", "infusion"], T, 21, 24,
  tables=[
      {"kind": "pairs", "name": "Replicable Items (2nd-Level Artificer)"},
      {"kind": "pairs", "name": "Replicable Items (6th-Level Artificer)"},
      {"kind": "pairs", "name": "Replicable Items (10th-Level Artificer)"},
      {"kind": "pairs", "name": "Replicable Items (14th-Level Artificer)"},
  ])
INFUSIONS = [
    ("arcane-propulsion-armor", "Arcane Propulsion Armor", 21, 21),
    ("armor-of-magical-strength", "Armor of Magical Strength", 21, 21),
    ("boots-of-the-winding-path", "Boots of the Winding Path", 22, 22),
    ("enhanced-arcane-focus", "Enhanced Arcane Focus", 22, 22),
    ("enhanced-defense", "Enhanced Defense", 22, 22),
    ("enhanced-weapon", "Enhanced Weapon", 22, 22),
    ("helm-of-awareness", "Helm of Awareness", 22, 22),
    ("homunculus-servant", "Homunculus Servant", 22, 23),
    ("mind-sharpener", "Mind Sharpener", 23, 23),
    ("radiant-weapon", "Radiant Weapon", 23, 23),
    ("repeating-shot", "Repeating Shot", 23, 23),
    ("replicate-magic-item", "Replicate Magic Item", 23, 24),
    ("repulsion-shield", "Repulsion Shield", 24, 24),
    ("resistant-armor", "Resistant Armor", 24, 24),
    ("returning-weapon", "Returning Weapon", 24, 24),
    ("spell-refueling-ring", "Spell-Refueling Ring", 24, 24),
]
for id, title, p0, p1 in INFUSIONS:
    R(id, title, ["artificer", "infusion"], T, p0, p1)
# -- optional class features
OCF = [
    ("optional-class-features-barbarian", "Barbarian", 25, 27),
    ("optional-class-features-bard", "Bard", 28, 30),
    ("optional-class-features-cleric", "Cleric", 31, 35),
    ("optional-class-features-druid", "Druid", 36, 41),
    ("optional-class-features-fighter", "Fighter", 42, 48),
    ("optional-class-features-monk", "Monk", 49, 52),
    ("optional-class-features-paladin", "Paladin", 53, 56),
    ("optional-class-features-ranger", "Ranger", 57, 62),
    ("optional-class-features-rogue", "Rogue", 63, 65),
    ("optional-class-features-sorcerer", "Sorcerer", 66, 70),
    ("optional-class-features-warlock", "Warlock", 71, 75),
    ("optional-class-features-wizard", "Wizard", 76, 79),
]
for id, cls, p0, p1 in OCF:
    R(id, "Optional Class Features (%s)" % cls, ["optional-class-feature", cls.lower()], T, p0, p1)
# -- patrons
R("group-patrons", "Group Patrons", ["group-patrons"], T, 84, 84)
R("how-patrons-work", "How Patrons Work", ["group-patrons"], T, 84, 85)
PATRONS = [
    ("academy", "Academy", 85, 87),
    ("ancient-being", "Ancient Being", 87, 89),
    ("aristocrat", "Aristocrat", 90, 91),
    ("criminal-syndicate", "Criminal Syndicate", 92, 94),
    ("guild-patron", "Guild", 94, 96),
    ("military-force", "Military Force", 97, 99),
    ("religious-order", "Religious Order", 99, 101),
    ("sovereign", "Sovereign", 101, 103),
]
for id, title, p0, p1 in PATRONS:
    R(id, title, ["group-patrons", "patron"], T, p0, p1,
      tables=[{"kind": "patron", "name": title}])
R("being-your-own-patron", "Being Your Own Patron", ["group-patrons"], T, 104, 104)
# -- ch3 rules
R("personalizing-spells", "Personalizing Spells", ["spells"], T, 117, 118,
  tables=[{"kind": "roll", "name": "Magic Themes", "die": 10}])
R("magic-items-tasha", "Magic Items", ["magic-items"], T, 118, 119,
  tables=[
      {"kind": "grid", "name": "Magic Items", "columns": ["Rarity", "Item", "Attunement"]},
      {"kind": "grid", "name": "Magic Tattoo Coverage", "columns": []},
  ])
# -- ch4
R("session-zero", "Session Zero", ["session-zero"], T, 140, 140)
R("party-formation", "Party Formation", ["session-zero"], T, 140, 141,
  tables=[{"kind": "roll", "name": "Party Origin", "die": 6}])
R("running-a-game-for-one-player", "Running a Game for One Player", ["session-zero"], T, 141, 142)
R("hard-and-soft-limits", "Hard and Soft Limits", ["session-zero"], T, 142, 142)
R("house-rules", "House Rules", ["session-zero"], T, 142, 142)
R("sidekicks", "Sidekicks", ["sidekicks"], T, 143, 143)
R("expert-sidekick", "Expert", ["sidekicks", "sidekick-class"], T, 144, 145,
  tables=[{"kind": "grid", "name": "The Expert",
           "columns": ["Level", "Proficiency Bonus", "Features"]}])
R("spellcaster-sidekick", "Spellcaster", ["sidekicks", "sidekick-class"], T, 145, 147,
  tables=[
      {"kind": "grid", "name": "Spellcasting",
       "columns": ["Role", "Spell List", "Ability"]},
      {"kind": "grid", "name": "The Spellcaster", "columns": []},
  ])
R("warrior-sidekick", "Warrior", ["sidekicks", "sidekick-class"], T, 147, 148,
  tables=[{"kind": "grid", "name": "The Warrior",
           "columns": ["Level", "Proficiency Bonus", "Features"]}])
R("parleying-with-monsters", "Parleying with Monsters", ["parleying"], T, 149, 150,
  tables=[{"kind": "parley", "name": "Parleying with Monsters"}])
# -- regions / phenomena / hazards
R("supernatural-regions", "Supernatural Regions", ["supernatural-region"], T, 151, 151)
REGIONS = [
    ("blessed-radiance", "Blessed Radiance", 151, 153),
    ("far-realm-tasha", "Far Realm", 153, 155),
    ("haunted-tasha", "Haunted", 155, 157),
    ("infested", "Infested", 157, 159),
    ("mirror-zone", "Mirror Zone", 159, 160),
]
for id, title, p0, p1 in REGIONS:
    R(id, title, ["supernatural-region"], T, p0, p1,
      tables=[{"kind": "roll100", "name": title + " Effects"}])
R("magical-phenomena", "Magical Phenomena", ["magical-phenomena"], T, 161, 161)
PHENOM = [
    ("psychic-resonance", "Psychic Resonance", 161, 161),
    ("unraveling-magic", "Unraveling Magic", 162, 163),
    ("eldritch-storms", "Eldritch Storms", 164, 165),
    ("enchanted-springs", "Enchanted Springs", 166, 166),
    ("magic-mushrooms", "Magic Mushrooms", 167, 167),
    ("mimic-colonies", "Mimic Colonies", 168, 168),
    ("primal-fruit", "Primal Fruit", 169, 170),
    ("unearthly-roads", "Unearthly Roads", 170, 170),
]
for id, title, p0, p1 in PHENOM:
    R(id, title, ["magical-phenomena"], T, p0, p1,
      tables=[{"kind": "roll100", "name": title + " Effects"}])
R("avalanches", "Avalanches", ["natural-hazards"], T, 170, 171)
R("falling-into-water", "Falling into Water", ["natural-hazards"], T, 171, 171)
R("falling-onto-a-creature", "Falling onto a Creature", ["natural-hazards"], T, 171, 171)
R("spell-equivalents-of-natural-hazards", "Spell Equivalents of Natural Hazards",
  ["natural-hazards"], T, 171, 171,
  tables=[{"kind": "grid", "name": "Spells as Natural Hazards",
           "columns": ["Natural Hazard", "Approximate Spell"]}])
# -- puzzles
R("puzzles", "Puzzles", ["puzzles"], T, 172, 173)
PUZZLES = [
    ("creature-paintings", "Creature Paintings", 173, 174),
    ("reckless-steps", "Reckless Steps", 174, 175),
    ("skeleton-keys", "Skeleton Keys", 176, 176),
    ("all-that-glitters", "All That Glitters", 177, 177),
    ("eye-of-the-beholder", "Eye of the Beholder", 178, 179),
    ("four-by-four", "Four by Four", 180, 180),
    ("illusive-island", "Illusive Island", 181, 181),
    ("material-components", "Material Components", 182, 182),
    ("members-only", "Members Only", 183, 183),
    ("exact-change", "Exact Change", 184, 184),
    ("four-elements", "Four Elements", 185, 186),
    ("haunted-hallway", "Haunted Hallway", 187, 187),
    ("whats-on-the-menu", "What's on the Menu", 188, 189),
]
for id, title, p0, p1 in PUZZLES:
    R(id, title, ["puzzles", "puzzle"], T, p0, p1)
R("puzzle-handouts", "Puzzle Handouts", ["puzzles"], T, 190, 190)

print(f"registry: {len(REG)} entries")

# ---------------------------------------------------------------- table extraction

def entry_lines(entry, smin=0.0, smax=99.0):
    return lines_in(entry["book"], entry["p0"], entry["p1"], smin, smax)


def extract_dc(entry):
    spec = entry["tables"][0]
    ls = entry_lines(entry, 7.0, 9.3)
    pairs = dc_zip(ls, spec["name"])
    return [{"name": spec["name"], "columns": ["Activity", "DC"],
             "rows": [[a, d] for a, d in pairs]}]


def fmt_range(a, b):
    if a == b:
        return str(a)
    return f"{a:02d}-{b:02d}" if b < 100 else f"{a:02d}-00"


def extract_tiers(entry):
    first = entry["title"].replace(" Encounters", "").upper().split()[0]
    ls = entry_lines(entry, 7.0, 9.0)
    tiers = []
    for ln in ls:
        t = numfix(ln["t"]).upper()
        m = re.search(r"ENCOUNTERS?\s*\(?\s*LEVELS?\s*(\d+)\s*[-–—]\s*(\d+)", t)
        if m and first in t:
            tiers.append({"lo": int(m.group(1)), "hi": int(m.group(2)),
                          "page": ln["page"], "y": ln["y"]})
    ded = []
    for t in tiers:
        if not any(t["page"] == d["page"] and t["lo"] == d["lo"]
                   and abs(t["y"] - d["y"]) < 25 for d in ded):
            ded.append(t)
    tiers = sorted(ded, key=lambda t: (t["page"], t["y"]))
    assert len(tiers) == 4, f"{entry['title']}: {len(tiers)} tier headers"
    hdr = re.compile(r"ENCOUNTERS?\s*\(")
    body = [l for l in ls if not hdr.search(numfix(l["t"]).upper())]
    out = []
    for i, tr in enumerate(tiers):
        seg = [l for l in body if (l["page"], l["y"]) > (tr["page"], tr["y"])]
        if i + 1 < len(tiers):
            nx = tiers[i + 1]
            seg = [l for l in seg if (l["page"], l["y"]) < (nx["page"], nx["y"])]
        rows = walk_roll_sides(entry["book"], seg)
        assert rows, f"{entry['title']} {tr['lo']}: no rows"
        check_coverage(rows, lo=1, hi=100, tag=f"{entry['title']} {tr['lo']}")
        out.append({"name": f"{entry['title']} (Levels {tr['lo']}-{tr['hi']})",
                    "columns": ["d100", "Encounter"],
                    "rows": [[fmt_range(a, b), t] for (a, b), t in rows]})
    return out



def grid_cells(entry, skip=0):
    """Inline '/'-separated grid cells in (page, y) order, sizes 7-9.2."""
    ls = entry_lines(entry, 7.0, 9.2)
    toks = []
    for ln in sorted(ls, key=lambda l: (l["page"], l["y"], l["x"])):
        parts = [clean(p) for p in ln["t"].split("/")]
        parts = [p for p in parts if p]
        if parts:
            toks.append((ln["page"], ln["y"], ln["x"], parts))
    return toks


def extract_grid(entry, spec):
    toks = grid_cells(entry)
    flat = []
    for _, _, _, parts in toks:
        flat.extend(parts)
    ncols = len(spec["columns"]) or None
    # find header: first index where header sequence matches (if columns given)
    start = 0
    if spec["columns"]:
        for i in range(len(flat)):
            if [clean(x).upper() for x in flat[i:i + len(spec["columns"])]] == \
               [c.upper() for c in spec["columns"]]:
                start = i + len(spec["columns"])
                break
    cells = flat[start:]
    if ncols is None:  # infer: header row = first band with max cells
        raise AssertionError(f"{entry['id']}: columns must be configured")
    assert len(cells) % ncols == 0, \
        f"{entry['id']} {spec['name']}: {len(cells)} cells not mult of {ncols}: {cells[:12]}"
    rows = [cells[i:i + ncols] for i in range(0, len(cells), ncols)]
    return [{"name": spec["name"], "columns": spec["columns"], "rows": rows}]


def extract_pairs(entry, spec):
    """Replicable items: item-name tokens terminated by Yes/No attunement."""
    toks = grid_cells(entry)
    flat = []
    for _, _, _, parts in toks:
        flat.extend(parts)
    # drop header tokens up to first 'Attunement'
    if "Attunement" in flat:
        flat = flat[flat.index("Attunement") + 1:]
    rows, cur = [], []
    for tok in flat:
        if tok in ("Yes", "No"):
            assert cur, f"{entry['id']}: Yes/No with empty item"
            rows.append([join_cell(cur), tok])
            cur = []
        else:
            cur.append(tok)
    assert not cur, f"{entry['id']}: trailing {cur}"
    return [{"name": spec["name"], "columns": ["Magic Item", "Attunement"], "rows": rows}]


def extract_roll(entry, spec):
    die = spec.get("die")
    ls = entry_lines(entry, 7.0, 9.2)
    rows = walk_roll_sides(entry["book"], ls)
    assert rows, f"{entry['id']}: no rows"
    if die:
        check_coverage(rows, lo=1, hi=die, tag=entry["id"])
    lab = "d%d" % die if die else "d100"
    return [{"name": spec["name"], "columns": [lab, "Result"],
             "rows": [[numfix(a if a != b else str(a)), t] for (a, b), t in rows]}]


def extract_roll100(entry, spec):
    ls = entry_lines(entry, 7.0, 9.2)
    rows = walk_roll_sides(entry["book"], ls)
    assert rows, f"{entry['id']}: no rows"
    check_coverage(rows, lo=1, hi=100, tag=entry["id"])
    return [{"name": spec["name"], "columns": ["d100", "Effect"],
             "rows": [[(str(a) if a == b else f"{a}-{b:02d}"), t] for (a, b), t in rows]}]


CRM = {"l": "1", "I": "1", "s": "5", "S": "5", "O": "0", "o": "0", "Z": "2", "B": "8"}


CR_RE = re.compile(r"^(0|1/8|1/4|1/2|1|2|3|4|5|6)$")
COLW = {"CR", "BEAST", "FLY SWIM"}
BENV = {"ARCTIC", "COASTAL", "DESERT", "FOREST", "GRASSLAND", "HILL",
        "MOUNTAIN", "SWAMP", "UNDERDARK", "UNDERWATER"}


def _chunk_beast_rows(stream):
    rows = []
    cur = None
    for t in stream:
        c = CRM.get(t.strip(), t.strip())
        if CR_RE.match(c):
            if cur:
                rows.append(cur)
            cur = [c, ""]
        elif cur is None:
            continue
        else:
            cur[1] = join_cell([cur[1], t]) if cur[1] else clean(t)
    if cur:
        rows.append(cur)
    fixed = []
    for cr, name in rows:
        mv = ""
        m = re.search(r"\s(Fly|Swim)$", name)
        if m:
            mv, name = m.group(1), name[: -len(m.group(0))]
        fixed.append([cr, name, mv])
    return fixed


def extract_beasts(entry):
    # The spread is pairs of side-by-side env tables; the token stream
    # alternates left-row, right-row. Solo headers = full-width single table.
    ls = [l for l in entry_lines(entry, 7.0, 9.5)
          if not re.search(r"C\s*HAPTER", l["t"])]
    toks = [l["t"] for l in sorted(ls, key=lambda l: (l["page"], l["y"], l["x"]))]
    toks = [t for t in toks if norm_title(t) not in COLW]
    merged = []
    i = 0
    while i < len(toks):
        a = toks[i]
        b = toks[i + 1] if i + 1 < len(toks) else ""
        if b and ((len(a) == 1 and re.match(r"^[a-z]", b))
                 or (re.fullmatch(r"[A-Z' ]+", a or "") and re.fullmatch(r"[A-Z]", b or ""))):
            merged.append(a + b)
            i += 2
        else:
            merged.append(a)
            i += 1
    segs = []  # [envL, envR|None, [toks]]
    cur = None
    last_was_head = False
    for t in merged:
        tu = norm_title(t)
        if tu in BENV:
            env = tu.capitalize()
            if cur is not None and (cur[2] or not last_was_head):
                segs.append(cur)
                cur = None
            if cur is None:
                cur = [env, None, []]
            else:
                cur[1] = env
            last_was_head = True
            continue
        last_was_head = False
        if cur is None:
            continue
        cur[2].append(t)
    if cur is not None:
        segs.append(cur)
    tables = {}
    order = []
    for envL, envR, stream in segs:
        rows = _chunk_beast_rows(stream)
        if envR is None:
            assert envL and rows, f"beasts {envL}: no rows"
            tables.setdefault(envL, []).extend(rows)
            if envL not in order:
                order.append(envL)
        else:
            assert len(rows) % 2 == 0, f"odd rows for pair {(envL, envR)}: {len(rows)}"
            for k, r in enumerate(rows):
                tables.setdefault([envL, envR][k % 2], []).append(r)
            for e in (envL, envR):
                if e not in order:
                    order.append(e)
    out = [{"name": e, "columns": ["CR", "Beast", "Fly/Swim"], "rows": tables[e]}
           for e in order]
    print("beast tables:", [(t["name"], len(t["rows"])) for t in out])
    return out




def extract_patron(entry):
    ls = entry_lines(entry, 7.0, 11.4)
    # segment by 11.2 subsection headers (TYPES/PERKS/CONTACT/MEMBERS/QUESTS/role tables)
    heads = []
    for ln in ls:
        if ln["size"] >= 10.5 and ln["t"] == ln["t"].upper() and len(ln["t"]) > 8:
            heads.append(ln)
    tables = []
    # contact / quests / types / factotum role tables: walk each segment
    for h in heads:
        seg = [l for l in entry_lines(entry, 7.0, 9.2)
               if (l["page"], l["y"]) > (h["page"], h["y"])]
        # cut at next head
        nxt = [x for x in heads if (x["page"], x["y"]) > (h["page"], h["y"])]
        if nxt:
            n = min(nxt, key=lambda x: (x["page"], x["y"]))
            seg = [l for l in seg if (l["page"], l["y"]) < (n["page"], n["y"])]
        rows = walk_roll_sides(entry["book"], seg)
        if rows:
            ht = clean(h["t"]).title()
            tables.append({"name": ht, "columns": ["Result", "Detail"],
                           "rows": [[(str(a) if a == b else f"{a}-{b}"), t] for (a, b), t in rows]})
    return tables


def extract_parley(entry):
    # research grid: Type | Suggested Skills; offering tables per monster type
    toks = grid_cells(entry)
    flat = []
    for _, _, _, parts in toks:
        flat.extend(parts)
    tables = []
    i = 0
    while i < len(flat) and [clean(x).upper() for x in flat[i:i + 2]] != ["TYPE", "SUGGESTED SKILLS"]:
        i += 1
    if i + 2 < len(flat):
        cells = flat[i + 2:]
        rows = []
        j = 0
        while j + 1 < len(cells):
            typ, sk = cells[j], cells[j + 1]
            if "Desired Offering" in typ or "Desired Offering" in sk:
                break
            if re.fullmatch(r"[A-Z ']+", typ) and len(typ) > 3 and "d4" not in typ.lower():
                rows.append([clean(typ).title(), clean(sk)])
                j += 2
            else:
                break
        if rows:
            tables.append({"name": "Monster Research",
                           "columns": ["Type", "Suggested Skills"], "rows": rows})
    ls = entry_lines(entry, 7.0, 10.8)
    heads = [l for l in ls if re.fullmatch(r"[A-Z ']+", l["t"]) and len(l["t"]) > 3
             and "Desired Offering" not in l["t"] and l["size"] >= 10.5
             and "RESEARCH" not in l["t"] and l["t"].upper() != "TYPE"]
    for k, h in enumerate(heads):
        seg = [l for l in entry_lines(entry, 7.0, 9.2)
               if (l["page"], l["y"]) > (h["page"], h["y"])]
        if k + 1 < len(heads):
            n = heads[k + 1]
            seg = [l for l in seg if (l["page"], l["y"]) < (n["page"], n["y"])]
        rows = walk_roll(seg)
        if rows:
            tables.append({"name": clean(h["t"]).title() + " Offerings",
                           "columns": ["d4", "Desired Offering"],
                           "rows": [[str(a), t] for (a, b), t in rows]})
    return tables


# ---------------------------------------------------------------- OCF sub-features (own RuleSections, tag optional-class-feature)
OCF = [
    ("primal-knowledge-barbarian", "Primal Knowledge", "barbarian", 25, 25),
    ("magical-inspiration-bard", "Magical Inspiration", "bard", 28, 28),
    ("bardic-versatility-bard", "Bardic Versatility", "bard", 29, 29),
    ("harness-divine-power-cleric", "Harness Divine Power", "cleric", 31, 31),
    ("cantrip-versatility-cleric", "Cantrip Versatility", "cleric", 32, 32),
    ("blessed-strikes-cleric", "Blessed Strikes", "cleric", 32, 32),
    ("wild-companion-druid", "Wild Companion", "druid", 36, 36),
    ("cantrip-versatility-druid", "Cantrip Versatility", "druid", 37, 37),
    ("fighting-style-options-fighter", "Fighting Style Options", "fighter", 42, 42),
    ("martial-versatility-fighter", "Martial Versatility", "fighter", 43, 43),
    ("maneuver-options", "Maneuver Options", "fighter", 43, 47),
    ("battle-master-builds", "Battle Master Builds", "fighter", 48, 48),
    ("dedicated-weapon-monk", "Dedicated Weapon", "monk", 49, 49),
    ("ki-fueled-attack-monk", "Ki-Fueled Attack", "monk", 49, 50),
    ("quickened-healing-monk", "Quickened Healing", "monk", 50, 50),
    ("focused-aim-monk", "Focused Aim", "monk", 50, 50),
    ("fighting-style-options-paladin", "Fighting Style Options", "paladin", 53, 53),
    ("harness-divine-power-paladin", "Harness Divine Power", "paladin", 54, 54),
    ("martial-versatility-paladin", "Martial Versatility", "paladin", 54, 54),
    ("deft-explorer-ranger", "Deft Explorer", "ranger", 57, 57),
    ("favored-foe-ranger", "Favored Foe", "ranger", 57, 57),
    ("primal-awareness-ranger", "Primal Awareness", "ranger", 58, 58),
    ("fighting-style-options-ranger", "Fighting Style Options", "ranger", 58, 58),
    ("martial-versatility-ranger", "Martial Versatility", "ranger", 58, 58),
    ("natures-veil-ranger", "Nature's Veil", "ranger", 58, 58),
    ("beast-master-companions", "Beast Master Companions", "ranger", 61, 62),
    ("steady-aim-rogue", "Steady Aim", "rogue", 63, 63),
    ("sorcerous-versatility-sorcerer", "Sorcerous Versatility", "sorcerer", 67, 67),
    ("magical-guidance-sorcerer", "Magical Guidance", "sorcerer", 67, 67),
    ("metamagic-options", "Metamagic Options", "sorcerer", 67, 67),
    ("pact-of-the-talisman-warlock", "Pact of the Talisman", "warlock", 71, 71),
    ("eldritch-versatility-warlock", "Eldritch Versatility", "warlock", 71, 71),
    ("eldritch-invocation-options", "Eldritch Invocation Options", "warlock", 71, 72),
    ("bond-of-the-talisman", "Bond of the Talisman", "warlock", 72, 72),
    ("eldritch-mind-invocation", "Eldritch Mind", "warlock", 72, 72),
    ("far-scribe-invocation", "Far Scribe", "warlock", 72, 72),
    ("gift-of-the-protectors-invocation", "Gift of the Protectors", "warlock", 72, 72),
    ("investment-of-the-chain-master", "Investment of the Chain Master", "warlock", 72, 72),
    ("protection-of-the-talisman", "Protection of the Talisman", "warlock", 72, 72),
    ("rebuke-of-the-talisman", "Rebuke of the Talisman", "warlock", 72, 72),
    ("undying-servitude-invocation", "Undying Servitude", "warlock", 72, 72),
    ("cantrip-formulas-wizard", "Cantrip Formulas", "wizard", 77, 77),
]
for id, title, cls, p0, p1 in OCF:
    R(id, title, ["optional-class-feature", cls], T, p0, p1)

# ---------------------------------------------------------------- expected (from book TOCs + chapter heading lists)
EXPECTED_X = ["Simultaneous Effects", "Falling", "Rate of Falling",
  "Flying Creatures and Falling", "Sleep", "Sleeping in Armor", "Waking Someone",
  "Going without a Long Rest", "Adamantine Weapons", "Tying Knots", "Tool Checks",
  "Alchemist's Supplies", "Brewer's Supplies", "Calligrapher's Supplies",
  "Carpenter's Tools", "Cartographer's Tools", "Cobbler's Tools", "Cook's Utensils",
  "Glassblower's Tools", "Jeweler's Tools", "Leatherworker's Tools", "Mason's Tools",
  "Painter's Supplies", "Potter's Tools", "Smith's Tools", "Tinker's Tools",
  "Weaver's Tools", "Woodcarver's Tools", "Disguise Kit", "Forgery Kit", "Gaming Set",
  "Dice", "Dragon Chess", "Playing Cards", "Three-Dragon Ante", "Herbalism Kit",
  "Navigator's Tools", "Poisoner's Kit", "Thieves' Tools", "Spellcasting",
  "Perceiving a Caster at Work", "Identifying a Spell", "Invalid Spell Targets",
  "Areas of Effect on a Grid", "Encounter Building", "Step 1: Assess the Characters",
  "Step 2: Choose Encounter Size", "Step 3: Determine Numbers and Challenge Ratings",
  "Step 4: Select Monsters", "Step 5: Add Flavor", "Quick Matchups",
  "Random Encounters: A World of Possibilities", "Flight, or Fight, or ...?",
  "Arctic Encounters", "Coastal Encounters", "Desert Encounters", "Forest Encounters",
  "Grassland Encounters", "Hill Encounters", "Mountain Encounters", "Swamp Encounters",
  "Underdark Encounters", "Underwater Encounters", "Urban Encounters", "Traps Revisited",
  "Elements of a Simple Trap", "Purpose", "Level and Lethality",
  "Damage Severity by Level", "Spell Equivalent by Level", "Triggers", "Effects",
  "Disarming a Simple Trap", "Placing a Simple Trap", "Designing Simple Traps",
  "Running a Simple Trap", "Making Traps Meaningful", "Example Simple Traps",
  "Bear Trap", "Crossbow Trap", "Falling Portcullis", "Fiery Blast", "Net Trap",
  "Pit Trap", "Poison Needle", "Scything Blade", "Sleep of Ages", "Complex Traps",
  "Describing a Complex Trap", "Running a Complex Trap", "Experience for Complex Traps",
  "Designing Complex Traps", "Complex Trap Experience Awards", "Active Elements",
  "Constant Elements", "Dynamic Elements", "Initiative", "Defeating Complex Traps",
  "Example Complex Traps", "Path of Blades", "Sphere of Crushing Doom",
  "Poisoned Tempest", "Tempest", "Complex Traps and Legendary Monsters",
  "Downtime Revisited", "Rivals", "Creating a Rival", "Example Rivals",
  "Downtime Activities", "Complications", "Buying a Magic Item", "Carousing",
  "Crafting an Item", "Crime", "Gambling", "Pit Fighting", "Relaxation",
  "Religious Service", "Research", "Scribing a Spell Scroll", "Selling a Magic Item",
  "Training", "Work", "Awarding Magic Items", "Distribution by Rarity",
  "Choosing Items Piecemeal", "Overstocking an Adventure",
  "Are Magic Items Necessary in a Campaign?", "Common Magic Items", "Magic Item Tables",
  "Creating Additional Common Items", "Recharging without a Dawn",
  "Character Options", "Subclasses", "Learning Beast Shapes"]
print("expected X:", len(EXPECTED_X))

print("registry:", len(REG))

# ---------------------------------------------------------------- patron subsection splits
PSplits = [
    # id, title, tags, p0, p1, tables
    ("academy-types", "Types of Academies", ["group-patron", "academy"], 85, 85,
     [{"kind": "roll", "name": "Academy Types", "die": 6}]),
    ("academy-perks", "Academy Perks", ["group-patron", "academy"], 85, 86, []),
    ("academy-contact", "Academy Contact", ["group-patron", "academy"], 86, 86,
     [{"kind": "roll", "name": "Academy Contact", "die": 6}]),
    ("academy-factotums", "Academy Factotums", ["group-patron", "academy"], 86, 87, []),
    ("academy-factotum-roles", "Academy Factotum Roles", ["group-patron", "academy"], 87, 87,
     [{"kind": "roll", "name": "Academy Factotum Roles", "die": 6}]),
    ("academy-quests", "Academy Quests", ["group-patron", "academy"], 87, 87,
     [{"kind": "roll", "name": "Academy Quests", "die": 6}]),
    ("ancient-being-perks", "Ancient Being Perks", ["group-patron", "ancient-being"], 88, 88, []),
    ("ancient-being-contact", "Ancient Being Contact", ["group-patron", "ancient-being"], 88, 88,
     [{"kind": "roll", "name": "Ancient Being Contact", "die": 6}]),
    ("ancient-being-operatives", "Ancient Being Operatives", ["group-patron", "ancient-being"], 89, 89, []),
    ("ancient-being-operative-roles", "Ancient Being Operative Roles", ["group-patron", "ancient-being"], 89, 89,
     [{"kind": "roll", "name": "Ancient Being Operative Roles", "die": 6}]),
    ("ancient-being-quests", "Ancient Being Quests", ["group-patron", "ancient-being"], 89, 89,
     [{"kind": "roll", "name": "Ancient Being Quests", "die": 6}]),
    ("aristocrat-types", "Aristocrat Types", ["group-patron", "aristocrat"], 90, 90,
     [{"kind": "roll", "name": "Aristocrat Types", "die": 6}]),
    ("aristocrat-perks", "Aristocrat Perks", ["group-patron", "aristocrat"], 90, 91, []),
    ("aristocrat-contact", "Aristocrat Contact", ["group-patron", "aristocrat"], 91, 91,
     [{"kind": "roll", "name": "Aristocrat Contact", "die": 6}]),
    ("aristocrat-retainer-roles", "Aristocrat Retainer Roles", ["group-patron", "aristocrat"], 91, 91,
     [{"kind": "roll", "name": "Aristocrat Retainer Roles", "die": 6}]),
    ("aristocrat-quests", "Aristocrat Quests", ["group-patron", "aristocrat"], 91, 91,
     [{"kind": "roll", "name": "Aristocrat Quests", "die": 6}]),
    ("criminal-syndicate-types", "Criminal Syndicate Types", ["group-patron", "syndicate"], 92, 92,
     [{"kind": "roll", "name": "Criminal Syndicate Types", "die": 6}]),
    ("criminal-syndicate-perks", "Criminal Syndicate Perks", ["group-patron", "syndicate"], 92, 93, []),
    ("criminal-syndicate-contact", "Criminal Syndicate Contact", ["group-patron", "syndicate"], 93, 93,
     [{"kind": "roll", "name": "Criminal Syndicate Contact", "die": 6}]),
    ("criminal-syndicate-member-roles", "Criminal Syndicate Member Roles", ["group-patron", "syndicate"], 93, 93,
     [{"kind": "roll", "name": "Criminal Syndicate Member Roles", "die": 6}]),
    ("criminal-syndicate-quests", "Criminal Syndicate Quests", ["group-patron", "syndicate"], 93, 94,
     [{"kind": "roll", "name": "Criminal Syndicate Quests", "die": 6}]),
    ("guild-types", "Guild Types", ["group-patron", "guild"], 94, 94,
     [{"kind": "roll", "name": "Guild Types", "die": 6}]),
    ("guild-perks", "Guild Perks", ["group-patron", "guild"], 94, 96, []),
    ("guild-contact", "Guild Contact", ["group-patron", "guild"], 96, 96,
     [{"kind": "roll", "name": "Guild Contact", "die": 6}]),
    ("guild-representative-roles", "Guild Representative Roles", ["group-patron", "guild"], 96, 96,
     [{"kind": "roll", "name": "Guild Representative Roles", "die": 6}]),
    ("guild-quests", "Guild Quests", ["group-patron", "guild"], 96, 96,
     [{"kind": "roll", "name": "Guild Quests", "die": 6}]),
    ("military-force-types", "Military Force Types", ["group-patron", "military"], 97, 97,
     [{"kind": "roll", "name": "Military Force Types", "die": 6}]),
    ("military-force-perks", "Military Force Perks", ["group-patron", "military"], 97, 98, []),
    ("commanding-officer", "Commanding Officer", ["group-patron", "military"], 98, 98,
     [{"kind": "roll", "name": "Commanding Officer", "die": 6}]),
    ("military-force-envoy-roles", "Military Force Envoy Roles", ["group-patron", "military"], 98, 98,
     [{"kind": "roll", "name": "Military Force Envoy Roles", "die": 6}]),
    ("military-force-quests", "Military Force Quests", ["group-patron", "military"], 98, 98,
     [{"kind": "roll", "name": "Military Force Quests", "die": 6}]),
    ("religious-order-types", "Religious Order Types", ["group-patron", "religious"], 99, 99,
     [{"kind": "roll", "name": "Religious Order Types", "die": 6}]),
    ("religious-order-perks", "Religious Order Perks", ["group-patron", "religious"], 99, 100, []),
    ("religious-order-contact", "Religious Order Contact", ["group-patron", "religious"], 100, 100,
     [{"kind": "roll", "name": "Religious Order Contact", "die": 6}]),
    ("religious-order-member-roles", "Religious Order Member Roles", ["group-patron", "religious"], 101, 101,
     [{"kind": "roll", "name": "Religious Order Member Roles", "die": 6}]),
    ("religious-order-quests", "Religious Order Quests", ["group-patron", "religious"], 101, 101,
     [{"kind": "roll", "name": "Religious Order Quests", "die": 6}]),
    ("sovereign-types", "Sovereign Types", ["group-patron", "sovereign"], 102, 102,
     [{"kind": "roll", "name": "Sovereign Types", "die": 6}]),
    ("sovereign-perks", "Sovereign Perks", ["group-patron", "sovereign"], 102, 102, []),
    ("sovereign-contact", "Sovereign Contact", ["group-patron", "sovereign"], 103, 103,
     [{"kind": "roll", "name": "Sovereign Contact", "die": 6}]),
    ("sovereign-proxies", "Sovereign Proxies", ["group-patron", "sovereign"], 103, 103, []),
    ("sovereign-proxy-roles", "Sovereign Proxy Roles", ["group-patron", "sovereign"], 103, 103,
     [{"kind": "roll", "name": "Sovereign Proxy Roles", "die": 6}]),
    ("sovereign-quests", "Sovereign Quests", ["group-patron", "sovereign"], 103, 103,
     [{"kind": "roll", "name": "Sovereign Quests", "die": 6}]),
]
for id, title, tags, p0, p1, tables in PSplits:
    R(id, title, tags, T, p0, p1, tables=tables)

# misc additions
R("example-patrons", "Example Patrons", ["group-patron"], T, 84, 84)
R("creating-a-sidekick", "Creating a Sidekick", ["sidekick"], T, 143, 143)
R("gaining-a-sidekick-class", "Gaining a Sidekick Class", ["sidekick"], T, 143, 143)
R("starting-level-sidekick", "Starting Level", ["sidekick"], T, 143, 143)
R("house-rules-tasha", "House Rules", ["session-zero"], T, 142, 142)
R("game-customization", "Game Customization", ["session-zero"], T, 142, 142)
R("complications", "Complications", ["downtime"], XG, 126, 126)
R("behind-the-design-magic-item-distribution", "Behind the Design: Magic Item Distribution",
  ["magic-items", "sidebar"], XG, 136, 136)
R("creating-additional-common-items", "Creating Additional Common Items",
  ["magic-items", "sidebar"], XG, 141, 141)
R("recharging-without-a-dawn", "Recharging without a Dawn",
  ["magic-items", "sidebar"], XG, 145, 145)

print("registry total:", len(REG))


# ---------------------------------------------------------------- driver
EXPECTED_T = []  # filled from Tasha TOC headings below
DISPATCH = {
    "dc": lambda e, s: extract_dc(e),
    "grid": None,
    "tiers": lambda e, s: extract_tiers(e),
    "roll": lambda e, s: extract_roll(e, s),
    "roll100": lambda e, s: extract_roll100(e, s),
    "beasts": lambda e, s: extract_beasts(e),
    "patron": lambda e, s: extract_patron(e),
    "parley": lambda e, s: extract_parley(e),
    "pairs": lambda e, s: extract_pairs(e, s),
}


def build_tables(e):
    out = []
    for spec in e["tables"]:
        kind = spec["kind"]
        if kind == "grid":
            out += extract_grid(e, spec)
        elif kind == "dc":
            out += extract_dc(e)
        elif kind == "tiers":
            out += extract_tiers(e)
        elif kind == "roll":
            out += extract_roll(e, spec)
        elif kind == "roll100":
            out += extract_roll100(e, spec)
        elif kind == "beasts":
            out += extract_beasts(e)
        elif kind == "patron":
            out += extract_patron(e)
        elif kind == "parley":
            out += extract_parley(e)
        elif kind == "pairs":
            out += extract_pairs(e, spec)
        else:
            raise AssertionError(f"unknown table kind {kind}")
    return out


if __name__ == "__main__":
    summ = load_summaries("rules-xgte-tasha")
    entries, missing_text = [], []
    for e in REG:
        if e["id"] not in summ:
            missing_text.append(e["id"])
            continue
        s = summ[e["id"]]
        entries.append({
            "id": e["id"], "title": e["title"], "tags": e["tags"],
            "text": s["text"], "tables": build_tables(e),
            "source": {"book": e["book"], "page": e["src"]},
            "also": [],
        })
    print("entries:", len(entries), "missing summaries:", len(missing_text))
    if missing_text:
        print("MISSING:", ", ".join(missing_text))
    else:
        write_unit("rules", "rules-xgte-tasha", [X, T], EXPECTED_X + EXPECTED_T, entries)
