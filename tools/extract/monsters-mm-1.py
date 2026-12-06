"""Extractor for unit monsters-mm-1: Monster Manual stat blocks on PDF pages 13-90 (Aarakocra through the Black
Dragon lair page). monsters-mm-2 starts at PDF 91 (Ancient Blue Dragon), so the slices meet with no gap or overlap.

Method
- Stream: every text block on pp. 13-90 whose font is stat-block sized (< 9.05 pt) or heading sized (>= 10.5 pt), in
  (page, column, y) order. Body prose (9.05-10.5 pt) stays out of the stat stream (a check confirms no body block holds
  stat-block keywords); the full stream feeds the lair sections. SIDEBARS drops the variant boxes on pp. 72, 74, 76.
- Segmentation: one stat block per "Armor Class" line; the "<Size> <type>, <alignment>" line just before it gives
  size/type/alignment (TYPE_LINES supplies the lines the text layer lacks or garbles, read from the page images).
  Names come from the ordered list NAMES (book order); the count must equal the number of "Armor Class" lines.
- Header fields are parsed from the text layer and checked for internal consistency: ability score vs printed
  modifier (a disagreeing or unreadable score is refused unless VERIFIED_ABILITY_FIXES gives the value read from the
  page image), HP dice average and CON bonus, hit die vs size, CR->XP, CR proficiency vs saves and skills, passive
  Perception (10 + Perception or WIS mod).
- Traits/actions/bonus actions/reactions/legendary actions: names and order are authored in
  summaries/monsters-mm-1.json (checked against the page). Each name is located in the stream ("anchors" maps
  OCR-garbled spellings), its raw slice runs to the next name, and mechanics (attack kind, to-hit, reach/range, damage
  dice and type, save DC and ability, recharge, legendary cost) are parsed from that slice. Free text is the authored
  own-words text. Checks on every item: every number in the authored text occurs in the raw slice; a parsed save DC
  occurs in the text; to-hit = PB + STR or DEX mod, or PB + spellcasting mod; save DC = 8 + PB + a mod; each damage
  average matches its dice; attacks have a reach (melee) and a range (ranged); a trait whose printed name carries a usage ("3/Day", "Recharge 5-6") states it
  in its text; spell save DC = 8 + PB + casting mod and spell attack = PB + casting mod. Values that break a formula but
  are printed that way were checked on the page images and are listed in PRINTED_ODDITIES (kept as printed).
- Spellcasting lists are parsed from the text layer and were checked against the page images.
- Acererak (p50 sidebar) is a variant of the demilich: the demilich's block with the sidebar's challenge and Trap Soul.
- expected: index of stat blocks (PDF pp. 352-353), entries whose printed page is at most 89 (PDF = printed + 1).
Run: python3 tools/extract/monsters-mm-1.py      CHECK=1 prints diagnostics and writes /tmp/mm1_check.json only
(CHECK_OUT overrides the path).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "monster-manual"
UNIT = "monsters-mm-1"
CATEGORY = "monsters"
FIRST_PAGE, LAST_PAGE = 13, 90

DRAGON_COLORS = ["Black"]
NAMES = [
    "Aarakocra", "Aboleth", "Deva", "Planetar", "Solar", "Animated Armor", "Flying Sword", "Rug of Smothering",
    "Ankheg", "Azer", "Banshee", "Basilisk", "Behir", "Beholder", "Death Tyrant", "Spectator",
    "Needle Blight", "Twig Blight", "Vine Blight", "Bugbear", "Bugbear Chief", "Bulette", "Bullywug", "Cambion",
    "Carrion Crawler", "Centaur", "Chimera", "Chuul", "Cloaker", "Cockatrice", "Couatl", "Crawling Claw", "Cyclops",
    "Darkmantle", "Death Knight", "Demilich", "Balor", "Barlgura", "Chasme", "Dretch", "Glabrezu", "Goristro",
    "Hezrou", "Manes", "Marilith", "Nalfeshnee", "Quasit", "Shadow Demon", "Vrock", "Yochlol",
    "Barbed Devil", "Bearded Devil", "Bone Devil", "Chain Devil", "Erinyes", "Horned Devil", "Ice Devil", "Imp",
    "Lemure", "Pit Fiend", "Spined Devil", "Allosaurus", "Ankylosaurus", "Plesiosaurus", "Triceratops",
    "Pteranodon", "Tyrannosaurus Rex", "Displacer Beast", "Doppelganger", "Adult Blue Dracolich",
    "Young Red Shadow Dragon", "Ancient Black Dragon", "Adult Black Dragon", "Young Black Dragon",
    "Black Dragon Wyrmling",
]
ALIASES = {}

# Stat blocks whose "<Size> <type>, <alignment>" line is missing from the text layer:
# name -> (page, column, type line as printed on the page image).
# Type lines ("<Size> <type> (<tags>), <alignment>") that are missing from or unreadable in the text layer,
# read from the rendered page images (raw/_img/mm1_<page>.png).
TYPE_LINES = {
    "Flying Sword": "Small construct, unaligned",  # p21
    "Rug of Smothering": "Large construct, unaligned",  # p21
    "Azer": "Medium elemental, lawful neutral",  # p23
    "Behir": "Huge monstrosity, neutral evil",  # p26
    "Bullywug": "Medium humanoid (bullywug), neutral evil",  # p36 (text layer: "Medium fium'anoid ...")
    "Cambion": "Medium fiend, any evil alignment",  # p37
    "Carrion Crawler": "Large monstrosity, unaligned",  # p38
    "Chimera": "Large monstrosity, chaotic evil",  # p40
    "Cloaker": "Large aberration, chaotic neutral",  # p42
    "Goristro": "Huge fiend (demon), chaotic evil",  # p60
    "Manes": "Small fiend (demon), chaotic evil",  # p61
    "Quasit": "Tiny fiend (demon, shapechanger), chaotic evil",  # p64
    "Imp": "Tiny fiend (devil, shapechanger), lawful evil",  # p77
    "Spined Devil": "Small fiend (devil), lawful evil",  # p79 (read at 5x zoom)
    "Doppelganger": "Medium monstrosity (shapechanger), neutral",  # p83
    "Young Black Dragon": "Large dragon, chaotic evil",  # p89
}
# Ability scores the text layer drops or misreads (the parser refuses any score whose printed modifier disagrees, or
# that it cannot read); values read from the rendered page images.
VERIFIED_ABILITY_FIXES = {
    "Azer": {"str": 17},  # p23: STR 17 (+3), absent from the text layer
    "Chimera": {"int": 3, "wis": 14},  # p40: text layer stacks "INT WIS 3 (-4) 14 (+2)"
    "Lemure": {"str": 10},  # p77: STR 10 (+0), text layer "W(+O)"
    "Adult Black Dragon": {"int": 14, "wis": 13, "cha": 17},  # p89: absent from the text layer
}
# Other header values the text layer gets wrong; read from the page images.
VERIFIED_HEADER_FIXES = {}
# Values that break a formula but are printed that way (each checked on the page image); kept as printed.
PRINTED_ODDITIES = {
    "Carrion Crawler": ["_hit Tentacles +8"],  # p38: +8 printed (STR/DEX would give +4)
    "Couatl": ["_hit Bite +8", "_hit Constrict +6"],  # p44: as printed
    "Quasit": ["_hit Claws (Bite in Beast Form) +4"],  # p64: printed +4 (DEX 17, PB 2 gives +5)
    # p50: the sidebar gives Acererak only a higher challenge (21, PB 7) and Trap Soul; the other numbers are the
    # demilich's as printed (PB 6), including its "80 (20d4)" hit points
    "Acererak": ["hp avg 80 vs 20d4", "save con +6 vs mod +0 pb 7", "save int +11 vs mod +5 pb 7", "save wis +9 vs mod +3 pb 7", "save cha +11 vs mod +5 pb 7"],
    "Chain Devil": ["_hit Chain +8", "_dc Unnerving Mask 14"],  # p73: +8 and DC 14 printed (STR 18, CHA 14, PB 3)
    "Lemure": ["_hit Fist +3"],  # p77: +3 printed (STR 10, PB 2)
    "Ankylosaurus": ["_hit Tail +7"],  # p80: +7 printed (STR 19, PB 2)
    "Demilich": ["hp avg 80 vs 20d4",  # p49: "Hit Points 80 (20d4)"
                 "_dc Howl 15", "_dc Cloud of Dust 15", "_dc Energy Drain 15", "_dc Vile Curse 15"],  # p49: DC 15 printed
    "Solar": ["_dc Slaying Longbow 15", "_dc Blinding Gaze 15"],  # p19: both DC 15 as printed
    "Ankheg": ["_avg Bite 9"],  # p22: "9 (2d6 + 3) slashing damage"
    # p31: the spectator's four eye rays print DC 13 (8 + PB 2 + its best mod +2 would be 12)
    "Spectator": ["_dc Confusion Ray 13", "_dc Paralyzing Ray 13", "_dc Fear Ray 13", "_dc Wounding Ray 13"],
    "Deva": ["skill Insight +7 vs mod +5 pb 4"],  # p17
    "Banshee": ["save cha +4 vs mod +3 pb 2"],  # p24
    "Horned Devil": ["hp avg 178 vs 17d10+55", "hp bonus 55 vs 17 x con mod"],  # p75: "178 (17d10 + 55)"
    # p85: the dracolich template raised the CR (and proficiency bonus) of the adult blue dragon, but the printed
    # saves and skills are the dragon's
    "Adult Blue Dracolich": ["save dex +5 vs mod +0 pb 6", "save con +11 vs mod +6 pb 6", "save wis +7 vs mod +2 pb 6",
                             "save cha +9 vs mod +4 pb 6", "skill Perception +12 vs mod +2 pb 6",
                             "skill Stealth +5 vs mod +0 pb 6", "_hit Bite +12", "_hit Claw +12", "_hit Tail +12"],
    # p86: same for the shadow dragon template on a young red dragon (Stealth +8 as printed)
    "Young Red Shadow Dragon": ["save dex +4 vs mod +0 pb 5", "save con +9 vs mod +5 pb 5", "save wis +4 vs mod +0 pb 5",
                                "save cha +8 vs mod +4 pb 5", "skill Perception +8 vs mod +0 pb 5",
                                "skill Stealth +8 vs mod +0 pb 5", "_hit Bite +10", "_hit Claw +10"],
}


def fixes_for(name, from_summaries):
    fx = json.loads(json.dumps(from_summaries.get(name, {})))
    if name in VERIFIED_ABILITY_FIXES:
        fx.setdefault("abilities", {}).update(VERIFIED_ABILITY_FIXES[name])
    for k, v in VERIFIED_HEADER_FIXES.get(name, {}).items():
        fx[k] = v
    fx["_accept"] = fx.get("_accept", []) + PRINTED_ODDITIES.get(name, [])
    return fx


AC_RE = re.compile(r"Armo\.?r\s*Cl")

CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
         "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
         "28": 120000, "29": 135000, "30": 155000}
# XP printed in this Monster Manual for CR 20-24 (consistent across all stat blocks of that CR on these pages).
MM_XP = {"20": 24500, "21": 27500, "22": 30000, "23": 32500, "24": 36500}

# ---------------------------------------------------------------- text normalisation (OCR repairs)
SUBS = [
    ("Armo.r Class", "Armor Class"), ("slash ing", "slashing"), ("reaah", "reach"), ("{", "("), ("}", ")"), ("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"'), ("–", "-"), ("—", "-"),
    ("‐", "-"), ("−", "-"), ("·", ""),
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"), ("(1Sd6)", "(15d6)"), ("c/oudki/1", "cloudkill"), ("anima/friendship", "animal friendship"),
    ("lesserrestoratlon", "lesser restoration"), ("enlargejreduce", "enlarge/reduce"), ("feather fall,jly", "feather fall, fly"), ("blindnessjdeafness", "blindness/deafness"), ("reach ,.0 ft.", "reach 10 ft."), ("10 f.t.", "10 ft."),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"), ("2fDay", "2/Day"),
    ("3Jday", "3/day"), ("1Jday", "1/day"), ("3jday", "3/day"), ("1jday", "1/day"), ("3fday", "3/day"),
    ("1fday", "1/day"), ("lfday", "1/day"), ("lJday", "1/day"), ("lJDay", "1/Day"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("Acti9ns", "Actions"), ("fail ed", "failed"),
    ("non magical", "nonmagical"), ("(Recharge 5-6}", "(Recharge 5-6)"), ("5- 6", "5-6"),
    ("bludgeon ing", "bludgeoning"), ("blind sight", "blindsight"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"), ("DkAGON", "DRAGON"), ("chaotiG", "chaotic"),
    ("neutrQ/", "neutral"), ("neutrQ", "neutral"), ("un~ligned", "unaligned"), ("huma~oid", "humanoid"),
    ("el~menial", "elemental"), ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"), ("clragon", "dragon"),
    ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"), ("Au ran", "Auran"), ("lgnan", "Ignan"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"), ("tnatural", "natural"), ("armo r", "armor"),
    ("iosing", "losing"),
    # mm-1 text-layer repairs, each read on the page image: Barlgura fist p57, Glabrezu spells p59, Goristro hoof and Charge DC p60
    ("(ldlO", "(1d10"), ("confusion,jly", "confusion, fly"), ("Hoof Melee Weapon", "Hoof. Melee Weapon"),
    ("DC 2~ St~ength saving thww", "DC 21 Strength saving throw"),
    ("+1 2 to hit", "+12 to hit"), ("/4it:", "Hit:"),  # Adult Blue Dracolich claw p85 (page image)
    ("(3dJO", "(3d10"), ("range 1 SOJ600", "range 150/600"),  # Pit Fiend tail p78, Erinyes longbow p74 (page images)
    ("fro m ", "from "), ("bludgeoni ng", "bludgeoning"), ("bl udgeon ing", "bludgeoning"), ("fi re, lightning", "fire, lightning"), ("Immunities fi re", "Immunities fire"),
    ("ohaotic", "chaotic"), ("r;latural", "natural"), ("l;latural", "natural"), ("r;1atural", "natural"), ("1;1atural", "natural"),
    ("At wi ll", "At will"), ("lnt ", "Int "), ("lnt,", "Int,"), ("darkvision GO ft", "darkvision 60 ft"),
]
RE_SUBS = [
    (r"(\d)\s*[Jjf]\s*(\d)", r"\1/\2"),          # 80f320 / 150J600 -> 80/320
    (r"\bl(?=d\d)", "1"),                         # ld10 -> 1d10
    (r"\b[l1]\s*[fjJ/]\s*([dD])ay", r"1/\1ay"),     # lfday / 1fDay -> 1/day
    (r"\b(\d)\s*[fjJ]\s*([dD])ay", r"\1/\2ay"),     # 3jDay -> 3/Day
    (r"\blst level", "1st level"), (r"\blOth-level", "10th-level"),
    (r"\b1 5-foot", "15-foot"),                   # Copper Dragon Wyrmling "1 5-foot cone"
    (r"(\d)-\s+foot", r"\1-foot"),                # "90- foot cone"
    (r"(\d)foot\b", r"\1-foot"),                   # "120foot line"
    (r"(?<=\d)d\s*l(\d)", r"d1\1"),              # 2dl0 -> 2d10
    (r"\bll\b", "11"), (r"\blO\b", "10"),
    (r"\b(\d+)\s*d\s*(\d+)\s+(\d)\b(?=\s*[+)])", r"\1d\2\3"),  # 2d1 0 + -> 2d10 +
    (r"(\d)\s*d\s+(\d)", r"\1d\2"),               # 1 d4 / 1d 4 -> 1d4
    (r"\(\s*l\s+d\s*(\d)", r"(1d\1"),              # (l d8 -> (1d8
    (r"\((\d+)\s+d\s*(\d)", r"(\1d\2"),             # (1 d4 -> (1d4
    (r"(\d)\s*ft\.", r"\1 ft."),                 # 5ft. -> 5 ft.
    (r"\+\s+(\d)", r"+\1"), (r"(?<=[( ])-\s+(\d)", r"-\1"),
    (r"(\d) ,(\d{3})", r"\1,\2"),
    (r"[ \t]+", " "),
    (r"range 1 50/600", "range 150/600"),         # Gnoll Pack Lord longbow (checked on the page image)
    (r"(?m)^languages ", "Languages "),
    # mm-1 pages: OCR 'S'/'s' for 5 and 'O' for 0 inside numbers (each repair is re-checked by the header formulas)
    (r"(?<![A-Za-z])S(?=\d|O\b|\s*ft\.|d\d| \(\d)", "5"), (r"(?<=\d)S\b", "5"), (r"(?<=\d)O\b", "0"),
    (r"(?<=\d)O(?=\d)", "0"), (r"\(\s*-\s*S\s*\)", "(-5)"), (r"\+S\b", "+5"), (r"(?m)^s \((?=\s*-)", "5 ("),
    (r"(Hit Points \d+) (\d)(?=\s*\()", r"\1\2"), (r"(Challenge \d+ \()(\d) (\d)", r"\1\2\3"),
    (r"(\d+) ,(\d{3}) XP", r"\1,\2 XP"),
]


def _ell_digits(m):
    tok = m.group(1)
    return tok.replace("l", "1") if "l" in tok else tok


def normalize(t):
    for a, b in SUBS:
        t = t.replace(a, b)
    # OCR 'l' for '1' inside numbers: l3, lld8, (+l), ll
    t = re.sub(r"(?<![A-Za-z])([0-9l]*[0-9][0-9l]*|l+(?=d\d)|l{1,2}(?=\s*\(|\)))(?!(?!d\d)[A-Za-z])", _ell_digits, t)
    t = re.sub(r"(?<![A-Za-z])(l+)(?=d\d)", lambda m: "1" * len(m.group(1)), t)
    for pat, rep in RE_SUBS:
        t = re.sub(pat, rep, t)
    return t


# ---------------------------------------------------------------- page stream
_PAGES = None


def all_pages():
    global _PAGES
    if _PAGES is None:
        _PAGES = {p["page"]: p for p in common.pages(BOOK)}
    return _PAGES


COL_ORDER = {"F": 0, "L": 1, "R": 2}
# Pages where two stat blocks start in the left column and both run on into the right column:
# page -> (y where the second block starts in the left column, y where its continuation starts in the right column).
# Read from the page images (the right column's second part begins with the second block's first trait/action).
SPLITS = {}


# Stat-block lines the OCR gave a body-text font size (a stray glyph enlarged the line): (page, first 16 chars) -> kind.
KIND_OVERRIDE = {}


# "VARIANT: ..." sidebars set in stat-block type: page -> (column, y from, y to). Their text would otherwise land inside
# the neighbouring stat block (Drider spellcasting, drow magic gear, ettercap web garrote, genie powers).
SIDEBARS = {72: ("L", 380, 500), 74: ("L", 395, 470), 76: ("R", 240, 400)}  # p72 bone devil polearm, p74 erinyes rope, p76 ice devil spear (page images)


# OCR blocks that merge text from both columns: (page, block start) -> [(marker, column, y), ...]; the block is cut at
# each later marker and each piece is placed in the given column at the given y (read from the page image).
BLOCK_SPLITS = {}
BLOCK_SPLITS_END = {}


def page_blocks(pno):
    """Blocks of one page: col (F/L/R), y, x, size, kind (S stat / H heading / B body), normalised text."""
    p = all_pages()[pno]
    mid = p["width"] / 2
    out = []
    blocks = []
    for b in p["blocks"]:
        sp = next((v for (pg, head), v in BLOCK_SPLITS.items() if pg == pno and b["text"].startswith(head)), None)
        if not sp:
            blocks.append((b, None))
            continue
        text = b["text"]
        cuts = [text.index(m) for m, _, _ in sp[1:]] + [len(text)]
        starts = [0] + cuts[:-1]
        for (m, col, y), a, z in zip(sp, starts, cuts):
            part = dict(b, text=text[a:z])
            if m == sp[-1][0] and sp[-1][0] != sp[0][0] and "end" in BLOCK_SPLITS_END.get(pno, {}):
                part["text"] = part["text"][:part["text"].index(BLOCK_SPLITS_END[pno]["end"]) + len(BLOCK_SPLITS_END[pno]["end"])]
            blocks.append((part, (col, y)))
    for b, forced in blocks:
        x0, y0, x1, y1 = b["bbox"]
        col = "F" if (x0 < mid - 40 and x1 > mid + 40) else ("L" if (x0 + x1) / 2 < mid else "R")
        if forced:
            col, y0 = forced
        s = b["size"]
        kind = "S" if s < 9.05 else ("H" if s >= 10.5 else "B")
        kind = KIND_OVERRIDE.get((pno, b["text"][:16]), kind)
        sb = SIDEBARS.get(pno)
        if sb and col == sb[0] and sb[1] <= y0 < sb[2]:
            kind = "V"  # variant-rule sidebar: not part of any stat block (read separately into the notes)
        out.append({"page": pno, "col": col, "y": y0, "x": x0, "size": s, "kind": kind,
                    "text": normalize(b["text"]).strip()})
    out.sort(key=lambda b: (COL_ORDER[b["col"]], b["y"], b["x"]))
    if pno in SPLITS:
        # two stat blocks start in the left column and both continue in the right column:
        # read L(first) -> R(top part) -> L(second) -> R(bottom part)
        yl, yr = SPLITS[pno]
        grp = lambda b: (0 if b["col"] == "F" else 1 if b["col"] == "L" and b["y"] < yl else
                         2 if b["col"] == "R" and b["y"] < yr else 3 if b["col"] == "L" else 4)
        out.sort(key=lambda b: (grp(b), b["y"], b["x"]))
    return out


def build_stream(kinds):
    """Concatenated text of the blocks of the given kinds; returns (text, [(offset, block)])."""
    text, index = "", []
    for pno in range(FIRST_PAGE, LAST_PAGE + 1):
        for b in page_blocks(pno):
            if b["kind"] in kinds and b["text"]:
                index.append((len(text), b))
                text += b["text"] + "\n"
    return text, index


def block_at(index, off):
    lo = None
    for o, b in index:
        if o <= off:
            lo = b
        else:
            break
    return lo


# ---------------------------------------------------------------- header parsing
SIZE_RE = r"(Tiny|Small|Medium|Large|Huge|Gargantuan)"
TYPE_RE = r"(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)"
TYPE_LINE_RE = re.compile(SIZE_RE + r",?\s+" + TYPE_RE + r"(\s*\([^)]*\))?\s*,\s*([^\n]{1,90})")

LABELS = ["Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities",
          "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages", "Challenge",
          "STR", "DEX", "CON", "INT", "WIS", "CHA"]
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int",
             "wisdom": "wis", "charisma": "cha"}
SKILL_ABIL = {"Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str",
              "Deception": "cha", "History": "int", "Insight": "wis", "Intimidation": "cha",
              "Investigation": "int", "Medicine": "wis", "Nature": "int", "Perception": "wis",
              "Performance": "cha", "Persuasion": "cha", "Religion": "int", "Sleight of Hand": "dex",
              "Stealth": "dex", "Survival": "wis"}


def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def label_values(span):
    """{label: raw value text} for the header labels found in span (each value runs to the next label)."""
    hits = []
    for lab in LABELS:
        rx = r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])"
        m = re.search(rx, span)
        if m:
            hits.append((m.start(), m.end(), lab))
    hits.sort()
    out = {}
    for i, (s, e, lab) in enumerate(hits):
        nxt = hits[i + 1][0] if i + 1 < len(hits) else len(span)
        out[lab] = span[e:nxt].strip()
    return out


def split_list(s):
    """Splits a damage/condition/language list on ';' and ','; a clause with 'from'/'that'/'but can't' stays whole."""
    out = []
    for part in s.split(";"):
        part = " ".join(part.split()).strip().rstrip(".")
        if not part:
            continue
        if re.search(r"\bfrom\b|\bthat\b|but can't", part):
            out.append(re.sub(r"^and ", "", part))
        else:
            for q in part.split(","):
                q = re.sub(r"^and ", "", q.strip()).strip().rstrip(".")
                if q:
                    out.append(q)
    return [" ".join(x.split()) for x in out]


def parse_header(name, span, typeline):
    errs = []
    v = label_values(span)
    m = TYPE_LINE_RE.search(typeline)
    if not m:
        raise SystemExit("%s: type line unreadable: %r" % (name, typeline))
    e = {"size": m.group(1).lower(), "type": m.group(2).lower(),
         "tags": [t.strip() for t in m.group(3).strip(" ()").split(",")] if m.group(3) else [],
         "alignment": m.group(4).strip(" .")}
    am = re.match(r"(\d+)\s*(?:[({]\s*([^)}]*)[)}])?", v.get("Armor Class", ""))
    e["ac"] = {"value": int(am.group(1))} if am else None
    if am and am.group(2):
        e["ac"]["note"] = " ".join(am.group(2).split())
    # printed text after the AC's parenthesis (e.g. Ankheg ", 11 while prone", MM p22) joins the note after "; "
    ac_rest = " ".join(v.get("Armor Class", "")[am.end():].split()).strip(" ,;") if am else ""
    if re.search(r"[a-z]{3}", ac_rest):  # stray OCR marks (Rug of Smothering) are not text
        e["ac"]["note"] = (e["ac"]["note"] + "; " if e["ac"].get("note") else "") + ac_rest
    hm = re.match(r"(\d+)\s*\(([^)]*)\)", v.get("Hit Points", ""))
    e["hp"] = {"average": int(hm.group(1)), "dice": re.sub(r"\s+", "", hm.group(2))} if hm else None
    sp = {}
    for part in v.get("Speed", "").split(","):
        pm = re.search(r"(\d+)\s*ft", part)
        if not pm:
            continue
        kind = next((k for k in ("fly", "swim", "climb", "burrow") if k in part.lower()), "walk")
        sp[kind] = int(pm.group(1))
        if "hover" in part.lower():
            sp["hover"] = 1
    e["speed"] = sp
    ab = {}
    for a in ABILS:
        m2 = re.match(r"\s*(\d+)\s*\.?\s*\(\s*([+-])?\s*(\d+)\s*\)", v.get(a.upper(), ""))
        if m2:
            ab[a] = int(m2.group(1))
            pmod = int(m2.group(3)) * (-1 if m2.group(2) == "-" else 1)
            if mod(ab[a]) != pmod:
                errs.append("ability %s %d printed mod %+d" % (a, ab[a], pmod))
        else:
            errs.append("ability %s unreadable: %r" % (a, v.get(a.upper(), "")[:20]))
    e["abilities"] = ab
    sv = {}
    # the text layer can split an abbreviation ("I nt +11", Demilich, MM p49 image), so rejoin "X yz" first
    for pm in re.finditer(r"([A-Za-z]{3})\s*([+-])\s*(\d+)", re.sub(r"\b([A-Z]) ([a-z]{2})\b", r"\1\2", v.get("Saving Throws", ""))):
        if pm.group(1).lower() in ABILS:
            sv[pm.group(1).lower()] = int(pm.group(3)) * (-1 if pm.group(2) == "-" else 1)
    e["saves"] = sv
    sk = {}
    for pm in re.finditer(r"([A-Z][a-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)?)\s*([+-])\s*(\d+)", v.get("Skills", "")):
        sk[pm.group(1)] = int(pm.group(3)) * (-1 if pm.group(2) == "-" else 1)
    e["skills"] = sk
    e["vulnerabilities"] = split_list(v.get("Damage Vulnerabilities", ""))
    e["resistances"] = split_list(v.get("Damage Resistances", ""))
    e["immunities"] = split_list(v.get("Damage Immunities", ""))
    e["conditionImmunities"] = split_list(v.get("Condition Immunities", ""))
    sen = " ".join(v.get("Senses", "").split())
    pp = re.search(r"passive Perception (\d+)", sen)
    e["passivePerception"] = int(pp.group(1)) if pp else None
    e["senses"] = [re.sub(r"\bft$", "ft.", s.strip().rstrip(".").strip()) for s in sen[:pp.start() if pp else len(sen)].split(",") if s.strip()]
    lang = re.sub(r",\s*(telepathy \d+ ft)\.?", r"; \1.", " ".join(v.get("Languages", "").split()))
    e["languages"] = [] if lang in ("-", "") else split_list(lang)
    cm = re.match(r"\s*([\d/]+)\s*\(([\d,]+)\s*XP\)", v.get("Challenge", ""))
    e["cr"] = cm.group(1) if cm else None
    e["xp"] = int(cm.group(2).replace(",", "")) if cm else None
    return e, errs


def check_header(e):
    """Internal-consistency checks; returns a list of problems (empty = consistent)."""
    errs = [("missing " + k) for k in ("ac", "hp", "cr", "xp", "passivePerception") if e.get(k) is None]
    if errs:
        return errs
    if e["xp"] not in (CR_XP.get(e["cr"]), MM_XP.get(e["cr"])):
        errs.append("CR %s vs XP %s" % (e["cr"], e["xp"]))
    hm = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", e["hp"]["dice"])
    if not hm:
        errs.append("bad hp dice %r" % e["hp"]["dice"])
    else:
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
            errs.append("hp avg %d vs %s" % (e["hp"]["average"], e["hp"]["dice"]))
        if len(e["abilities"]) == 6 and bonus != n * mod(e["abilities"]["con"]):
            errs.append("hp bonus %d vs %d x con mod" % (bonus, n))
        hd = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}[e["size"]]
        if d != hd:
            errs.append("hit die d%d vs size %s" % (d, e["size"]))
    if len(e["abilities"]) == 6:
        pb = prof_for_cr(e["cr"])
        for a, val in e["saves"].items():
            if val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
                errs.append("save %s %+d vs mod %+d pb %d" % (a, val, mod(e["abilities"][a]), pb))
        for s, val in e["skills"].items():
            a = SKILL_ABIL.get(s)
            if a is None:
                errs.append("unknown skill %r" % s)
            elif val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
                errs.append("skill %s %+d vs mod %+d pb %d" % (s, val, mod(e["abilities"][a]), pb))
        want_pp = 10 + e["skills"].get("Perception", mod(e["abilities"]["wis"]))
        if want_pp != e["passivePerception"]:
            errs.append("passive Perception %d vs %d" % (e["passivePerception"], want_pp))
    return errs


# ---------------------------------------------------------------- ability mechanics
def dice_avg(d):
    m = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def parse_attack(raw):
    m = re.search(r"(Melee\s+or\s+Ranged|Melee|Ranged)\s+(Weapon|Spell)\s+Attack\s*:\s*([+-])\s*(\d+)\s*to\s*hit,?\s*"
                  r"(.*?)Hit\s*:\s*(.*)", raw, re.S)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[" ".join(m.group(1).split())]
    spell = m.group(2) == "Spell"
    hdr, hit = " ".join(m.group(5).split()), " ".join(m.group(6).split())
    atk = {"kind": kind, "toHit": int(m.group(4)) * (-1 if m.group(3) == "-" else 1)}
    rm = re.search(r"reach (\d+) ft", hdr)
    if rm:
        atk["reach"] = "%s ft." % rm.group(1)
    gm = re.search(r"range (\d+)(?:/(\d+))? ft", hdr)
    if gm:
        atk["range"] = "%s/%s ft." % (gm.group(1), gm.group(2)) if gm.group(2) else "%s ft." % gm.group(1)
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0]
    first = re.split(r",\s*or\s", first, maxsplit=1)[0]  # "..., or 8 (1d10 + 3) slashing damage if used with two hands" is an alternative
    # damage dealt only through a saving throw ("..., and the target must make a DC 11 Constitution saving throw, taking
    # 10 (3d6) poison damage on a failed save") is not hit damage: it stays in the rider (same rule as mm-4; Imp p77)
    first = re.split(r",?\s*(?:and\s+)?(?:the\s+target|each\s+creature|that\s+creature)\s+(?:must|makes)\b|\bsaving\s+throw\b", first, maxsplit=1)[0]
    dmg = []
    for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage", first):
        dmg.append({"dice": re.sub(r"\s+", "", dm.group(2)), "type": dm.group(3), "avg": int(dm.group(1))})
    atk["damage"] = dmg
    atk["_hit"] = hit
    atk["_spell"] = spell
    return atk


def parse_save(raw):
    m = re.search(r"DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw", raw)
    if not m:
        return None
    return {"ability": ABIL_FULL[m.group(2).lower()], "dc": int(m.group(1))}


def parse_name_paren(paren):
    m = re.search(r"(Recharge[s]? [^)]*|\d/Day[^)]*)", paren)
    if not m:
        return None
    r = m.group(1)
    dm = re.match(r"(\d)/Day", r)
    if dm:
        return "%s/day" % dm.group(1)
    rm = re.match(r"Recharge (\d(?:\s*-\s*\d)?)$", r.strip())
    if rm:  # engine convention: a recharge roll is stored as "5-6" / "6"
        return re.sub(r"\s+", "", rm.group(1))
    return r.replace("Recharges after a", "Recharge after a").strip()


# ---------------------------------------------------------------- spellcasting
SPELL_HEAD = re.compile(r"(At will|\d/day(?: each)?|Cantrips? \(at will\)|\d+(?:st|nd|rd|th) level \(\d+ slots?\))\s*:", re.I)


def parse_spellcasting(raw):
    flat = " ".join(raw.split())
    am = re.search(r"spe[il]{2}\s*casting ability is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)", flat)
    if not am:
        return None
    out = {"ability": ABIL_FULL[am.group(1).lower()]}
    dm = re.search(r"(?:spell )?save DC (\d+)", flat)
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"([+-]\d+) to hit wit[hn] spell attacks", flat)
    if tm:
        out["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level spell\s*caster", flat)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    out.update({"atWill": [], "perDay": {}, "bySlotLevel": {}})
    heads = list(SPELL_HEAD.finditer(flat))
    for i, h in enumerate(heads):
        body = flat[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(flat)]
        names = [s.strip(" .*") for s in body.split(",") if s.strip(" .*")]
        lab = h.group(1).lower()
        if lab in ("at will", "cantrips (at will)", "cantrip (at will)"):
            out["atWill"] += names
        elif "/day" in lab:
            out["perDay"].setdefault(lab.split(" ")[0], []).extend(names)
        else:
            sm = re.match(r"(\d+)\w\w level \((\d+) slots?\)", lab)
            out["bySlotLevel"][sm.group(1)] = {"slots": int(sm.group(2)), "spells": names}
    return out


def compare_spells(parsed, spec):
    out = []
    norm = lambda l: [re.sub(r"[^a-z ]", "", s.lower()).strip() for s in l]
    for k in ("ability", "dc", "attackBonus", "casterLevel"):
        if parsed.get(k) != spec.get(k):
            out.append("%s %r vs %r" % (k, parsed.get(k), spec.get(k)))
    if norm(parsed.get("atWill", [])) != norm(spec.get("atWill", [])):
        out.append("atWill %r vs %r" % (parsed.get("atWill"), spec.get("atWill")))
    for k in sorted(set(parsed.get("perDay", {})) | set(spec.get("perDay", {}))):
        if norm(parsed.get("perDay", {}).get(k, [])) != norm(spec.get("perDay", {}).get(k, [])):
            out.append("perDay %s %r vs %r" % (k, parsed.get("perDay", {}).get(k), spec.get("perDay", {}).get(k)))
    for k in sorted(set(parsed.get("bySlotLevel", {})) | set(spec.get("bySlotLevel", {}))):
        a, b = parsed.get("bySlotLevel", {}).get(k), spec.get("bySlotLevel", {}).get(k)
        if not a or not b or a["slots"] != b["slots"] or norm(a["spells"]) != norm(b["spells"]):
            out.append("slot %s %r vs %r" % (k, a, b))
    return out


# ---------------------------------------------------------------- dragon lairs
def lair_sections(full_text):
    """Raw LAIR ACTIONS / REGIONAL EFFECTS text per dragon colour (colour from the nearest preceding lair heading)."""
    out = {}
    heads = [(m.start(), m.group(1).upper()) for m in
             re.finditer(r"(LAIR\s*A[Cc]TION[Ss]|REGIONAL\s*EFFECTS?)", full_text)]
    colour = None
    for i, (pos, kind) in enumerate(heads):
        back = full_text[max(0, pos - 3000):pos]
        for m in re.finditer(r"legendary (\w+) dragon's lair|A\s*(\w[\w ]*?)\s*D[A-Za-z]{2}GON'?S\s+LAI\s?R", back, re.I):
            w = (m.group(1) or m.group(2) or "").replace(" ", "").lower()
            w = "gold" if w == "old" else w
            if w.capitalize() in DRAGON_COLORS:
                colour = w
        end = heads[i + 1][0] if i + 1 < len(heads) else len(full_text)
        key = "actions" if kind.startswith("LAIR") else "regionalEffects"
        out.setdefault(colour, {}).setdefault(key, full_text[pos:end])
    return out


# Lairs of non-dragon monsters: name -> (start words, end words) of the lore text that holds the monster's lair
# section (its challenge rating in the lair, lair actions, regional effects or lair traits), located in the full stream.
# The authored lair (summaries "lairs"[name]) is number-checked against that slice.
GENERIC_LAIRS = {
    "Aboleth": ("Aboleths lair in subterranean", "over the course of 3d10 days."),  # p15
    "Beholder": ("A beholder encountered in its lair", "over the course of 1d10 days."),  # p28
    "Death Tyrant": ("A death tyrant encountered in its lair", "over the course of 1d10 days."),  # p28
    "Demilich": ("A demilich in its lair has", "over the course of 10 days."),  # p50
}


def words_slice(full_text, a, z):
    """Text from the first occurrence of the words a through the next occurrence of the words z ('' if not found)."""
    words = lambda t: r"\s+".join(re.escape(w) for w in t.split())
    ma = re.search(words(a), full_text)
    if not ma:
        return ""
    mz = re.search(words(z), full_text[ma.start():])
    return full_text[ma.start():ma.start() + mz.end()] if mz else ""


def generic_lair_raw(full_text, name):
    return words_slice(full_text, *GENERIC_LAIRS[name])


# ---------------------------------------------------------------- expected names (book index)
INDEX_NAME_FIX = {"Adult S ilver Dragon": "Adult Silver Dragon", "Copper Dragon Wyfmling": "Copper Dragon Wyrmling",
                  "Draw Elite Warrior": "Drow Elite Warrior", "Draw Priestess of Lolth": "Drow Priestess of Lolth",
                  "Githzcrai Monk": "Githzerai Monk", "Gnoll Fang ofYeenoghu": "Gnoll Fang of Yeenoghu",
                  "Red Dragon \\.Vyrmlin g": "Red Dragon Wyrmling", "S tone Giant": "Stone Giant",
                  "S torm Giant": "Storm Giant", "White Dragon Wyrmlin g": "White Dragon Wyrmling",
                  "You ng Blue Dragon": "Young Blue Dragon", "You ng Bronze Dragon": "Young Bronze Dragon",
                  "lee Devil": "Ice Devil"}
# Index entries that are templates (rules for changing another stat block), not stat blocks; the book's worked examples
# (Adult Blue Dracolich p85, Young Red Shadow Dragon p86) are entries of this unit.
INDEX_NOT_STAT_BLOCKS = {"Dracolich (template)", "Shadow Dragon (template)"}


def expected_names():
    """Entries of the book's 'Index of Stat Blocks' (PDF 352-353) whose printed page is at most 89 (= PDF 90 or less)."""
    P = all_pages()
    t = "\n".join(b["text"] for pg in (352, 353) for b in P[pg]["blocks"])
    out = []
    for line in t.split("\n"):
        m = re.match(r"^\s*(.+?)[,.]\s*([0-9IliSs][0-9IliSs ]{0,4})\s*$", line)
        if not m:
            continue
        q = m.group(2).replace(" ", "").translate(str.maketrans("Ilis", "1115")).replace("S", "5")
        if q.isdigit() and int(q) <= 89 and m.group(1).strip() not in INDEX_NOT_STAT_BLOCKS:
            out.append(INDEX_NAME_FIX.get(m.group(1).strip(), m.group(1).strip()))
    return out


# ---------------------------------------------------------------- main
def num_tokens(s):
    return set(re.findall(r"\d+", s))


def attack_text(atk, spell=False):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join("%s %s" % (d["dice"], d["type"]) for d in atk["damage"])
    t = "%s %s attack, %+d to hit, %s. Hit: %s damage." % (kind, "spell" if spell else "weapon", atk["toHit"], " or ".join(w.rstrip(".") for w in where), dmg)
    if atk.get("extra"):
        t += " " + atk["extra"][0].upper() + atk["extra"][1:].rstrip(".") + "."
    return t


def main():
    check = os.environ.get("CHECK") == "1"
    stat_text, stat_index = build_stream("SH")
    full_text, _ = build_stream("SHB")
    body_text, _ = build_stream("B")
    for kw in ("Armor Class", "Hit Points", "Weapon Attack", "Challenge"):
        if kw in body_text:
            raise SystemExit("body text holds stat keyword %r" % kw)
    acs = [m.start() for m in AC_RE.finditer(stat_text)]
    ac_count = len(acs)
    if ac_count != len(NAMES):
        for i, o in enumerate(acs):
            b = block_at(stat_index, o)
            print("AC %3d p%d%s %s" % (i, b["page"], b["col"], stat_text[o:o + 60].replace("\n", " | ")))
        raise SystemExit("AC lines %d, names %d" % (ac_count, len(NAMES)))
    # each stat block starts at its "<Size> <type>, <alignment>" line just before its Armor Class line; where the text
    # layer lacks that line, the block starts at the Armor Class line and the type line comes from TYPE_LINES
    # (read from the page image).
    starts = []
    for i, o in enumerate(acs):
        lo = max(acs[i - 1] if i else 0, o - 400)
        tl = list(TYPE_LINE_RE.finditer(stat_text, lo, o))
        if NAMES[i] in TYPE_LINES:
            if tl:
                raise SystemExit("%s: TYPE_LINES entry but text layer has %r" % (NAMES[i], tl[-1].group(0)))
            starts.append((o, TYPE_LINES[NAMES[i]]))
        elif tl:
            starts.append((tl[-1].start(), tl[-1].group(0)))
        else:
            b = block_at(stat_index, o)
            raise SystemExit("%s (p%d): no type line in text layer and none in TYPE_LINES" % (NAMES[i], b["page"]))
    if os.environ.get("STARTS") == "1":
        for i, (o, t) in enumerate(starts):
            b = block_at(stat_index, o)
            hpm = re.search(r"Hit Points\s*(\d+)", stat_text[acs[i]:acs[i] + 200])
            print("START %3d %-28s p%d%s hp=%s %s" % (i, NAMES[i], b["page"], b["col"], hpm and hpm.group(1), t[:60]))

    S = common.load_summaries(UNIT)
    monsters, fixes, anchors = S.get("monsters", {}), S.get("fixes", {}), S.get("anchors", {})
    lairs_raw = lair_sections(full_text)
    entries, problems = [], []
    only = os.environ.get("ONLY")
    for i, name in enumerate(NAMES):
        if only and name not in only.split(","):
            continue
        so = starts[i][0]
        eo = starts[i + 1][0] if i + 1 < len(starts) else len(stat_text)
        seg = stat_text[so:eo]
        page = block_at(stat_index, so)["page"]
        cm = re.search(r"Challenge\s*[\d/]+\s*\([\d,]+\s*XP\)", seg)
        if os.environ.get("HDR") and name in os.environ["HDR"].split(","):
            print("HDR", name, repr(seg[:(cm.end() if cm else 900)]))
        if not cm:
            problems.append("%s: no Challenge line" % name)
            continue
        h, errs = parse_header(name, seg[:cm.end()], starts[i][1])
        fx = fixes_for(name, fixes)
        for k, val in fx.items():
            if k.startswith("_"):
                continue
            if k == "speed_replace":
                h["speed"] = val
            else:
                h[k] = dict(h[k], **val) if k in ("abilities", "saves", "skills", "speed") else val
        errs = [x for x in errs if not (x.startswith("ability ") and x.split()[1] in fx.get("abilities", {}))]
        errs += check_header(h)
        problems += ["%s: %s" % (name, x) for x in errs if x not in fx.get("_accept", [])]
        body = seg[cm.end():]
        e = {"name": name, "aliases": ALIASES.get(name, [])}
        e.update(h)
        e["source"] = {"book": BOOK, "page": page}
        sm = monsters.get(name)
        if sm is None:
            problems.append("%s: no summaries entry" % name)
            if check:
                e["_body"] = body
                entries.append(e)
            continue
        pos, located = 0, []
        for sec in ("traits", "actions", "bonusActions", "reactions", "legendary"):
            for spec in sm.get(sec, []):
                anc = anchors.get("%s|%s" % (name, spec[0]), spec[0])
                if len(spec) > 2 and spec[2].get("absent"):
                    # printed on the page but missing from the text layer (checked on the page image): no raw slice
                    located.append((sec, spec, pos, pos, ""))
                    continue
                mm = re.search(re.escape(anc).replace(r"\ ", r"\s+") + r"\s*(\([^)]*\))?\s*\.", body[pos:])
                if not mm:
                    problems.append("%s: %s %r not found" % (name, sec, anc))
                    continue
                located.append((sec, spec, pos + mm.start(), pos + mm.end(), mm.group(1) or ""))
                pos += mm.end()
        secs = {k: [] for k in ("traits", "actions", "bonusActions", "reactions", "legendary")}
        sc_parsed = {}
        for j, (sec, spec, st, ne, paren) in enumerate(located):
            nxt = [x for x in located[j + 1:] if not (x[1][2:] and x[1][2].get("absent"))]
            end = nxt[0][2] if nxt else len(body)
            raw = "" if spec[2:] and spec[2].get("absent") else body[ne:end]
            raw = re.split(r"\n\s*(?:LEGENDARY\s*ACT\s*IONS|REACTIONS|ACTIONS)\s*\n", raw, flags=re.I)[0]
            raw = re.split(r"\n[A-Z][A-Za-z'.:]*[A-Z](?: [A-Z][A-Za-z'.:]*[A-Z]){0,6}\s*\n", "\n" + raw)[0]
            raw = re.split(r"VARIANT\s*:", raw)[0]  # sidebars (variant rules) that the column order put inside a block
            nm, txt = spec[0], spec[1]
            opts = spec[2] if len(spec) > 2 else {}
            disp = opts.get("display", nm)
            a = {"name": disp}
            rec = opts.get("recharge") or parse_name_paren(paren)
            if rec:
                a["recharge"] = rec
                if sec == "traits" and txt and not re.search(r"(?i)per day|a day|once|twice|three times|short or long rest|recharge", txt):
                    problems.append("%s trait %s: printed usage %r not stated in the text (traits have no recharge field)" % (name, nm, paren))
            cost = re.search(r"Costs (\d) Actions", paren)
            if cost:
                a["cost"] = int(cost.group(1))
            atk = parse_attack(raw) if sec != "traits" and not opts.get("noAttack") else None
            if atk:
                hit = atk.pop("_hit")
                spell_atk = atk.pop("_spell")
                for d in atk["damage"]:
                    av = d.pop("avg")
                    if dice_avg(d["dice"]) != av and "_avg %s %d" % (nm, av) not in fx.get("_accept", []):
                        problems.append("%s %s: damage avg %d vs %s" % (name, nm, av, d["dice"]))
                atk.update(opts.get("attack", {}))
                if not atk["damage"]:
                    problems.append("%s %s: attack without damage: %r" % (name, nm, hit[:120]))
                if opts.get("extra"):
                    atk["extra"] = opts["extra"]
                a["attack"] = atk
                pb = prof_for_cr(e["cr"])
                ok_hit = {pb + mod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
                if atk["toHit"] not in ok_hit and "_hit %s %+d" % (nm, atk["toHit"]) not in fx.get("_accept", []):
                    problems.append("%s %s: to-hit %+d not PB+STR/DEX (%s); accept as '_hit %s %+d'" % (name, nm, atk["toHit"], sorted(ok_hit), nm, atk["toHit"]))
                if atk["kind"] != "ranged" and not atk.get("reach") or atk["kind"] != "melee" and not atk.get("range"):
                    problems.append("%s %s: %s attack lacks reach/range" % (name, nm, atk["kind"]))
            sv = parse_save(raw)
            if sv and sec != "traits" and not opts.get("noSave"):
                if opts.get("saveEffect"):
                    sv["effect"] = opts["saveEffect"]
                a["save"] = sv
            if txt is None:
                if not atk:
                    problems.append("%s %s: no text" % (name, nm))
                    continue
                txt = attack_text(atk, spell_atk)
            a["text"] = txt
            bad = sorted(num_tokens(txt) - num_tokens(raw) - num_tokens(paren) - set(opts.get("nums", [])) - {"1"})
            if bad:
                problems.append("%s %s: text numbers %s not in raw slice" % (name, nm, bad))
            if sv and "save" in a:
                pb = prof_for_cr(e["cr"])
                if sv["dc"] - 8 - pb not in {mod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, sv["dc"]) not in fx.get("_accept", []):
                    problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, sv["dc"], nm, sv["dc"]))
            if sv and "save" in a and str(sv["dc"]) not in num_tokens(txt):
                problems.append("%s %s: parsed DC %d not in text" % (name, nm, sv["dc"]))
            if nm in ("Spellcasting", "Innate Spellcasting"):
                for k2, v2 in (parse_spellcasting(raw) or {}).items():
                    if isinstance(v2, list):
                        sc_parsed.setdefault(k2, []).extend(v2)
                    elif isinstance(v2, dict):
                        sc_parsed.setdefault(k2, {}).update(v2)
                    elif nm == "Spellcasting":  # the regular trait's ability / DC / bonus win over the innate one's
                        sc_parsed[k2] = v2
                    else:
                        sc_parsed.setdefault(k2, v2)
            if check:
                a["_raw"] = " ".join(raw.split())[:700]
            secs[sec].append(a)
        e["traits"] = [{"name": a["name"], "text": a["text"]} for a in secs["traits"]]
        e["actions"] = secs["actions"]
        e["bonusActions"] = secs["bonusActions"]
        e["reactions"] = secs["reactions"]
        if secs["legendary"]:
            lm = re.search(r"can take (\d) legendary actions", " ".join(body.split()))
            if not lm:
                problems.append("%s: legendary count not found" % name)
            e["legendary"] = {"perRound": int(lm.group(1)) if lm else 0, "actions": secs["legendary"]}
            if sm.get("legendaryIntro"):
                e["legendary"]["intro"] = sm["legendaryIntro"]
        if sm.get("spellcasting") or sc_parsed:
            if not sm.get("spellcasting"):
                problems.append("%s: spellcasting not authored; text layer gives %s" % (name, json.dumps(sc_parsed)))
            else:
                for d in compare_spells(sc_parsed, sm["spellcasting"]):
                    if d not in sm.get("_spellAccept", []):
                        problems.append("%s: spells differ from text layer: %s" % (name, d))
                e["spellcasting"] = sm["spellcasting"]
                # spell save DC = 8 + PB + the stated ability's modifier; spell attack = PB + that modifier
                sc, pb = sm["spellcasting"], prof_for_cr(e["cr"])
                am = mod(e["abilities"][sc["ability"]])
                if "dc" in sc and sc["dc"] != 8 + pb + am and "_sdc %d" % sc["dc"] not in fx.get("_accept", []):
                    problems.append("%s: spell save DC %d not 8+PB+%s (%d); accept as '_sdc %d'" % (name, sc["dc"], sc["ability"], 8 + pb + am, sc["dc"]))
                if "attackBonus" in sc and sc["attackBonus"] != pb + am and "_sab %+d" % sc["attackBonus"] not in fx.get("_accept", []):
                    problems.append("%s: spell attack %+d not PB+%s (%+d); accept as '_sab %+d'" % (name, sc["attackBonus"], sc["ability"], pb + am, sc["attackBonus"]))
        if sm.get("summary"):
            e["summary"] = sm["summary"]
        else:
            problems.append("%s: no summary" % name)
        if sm.get("environments"):
            e["environments"] = sm["environments"]
        if name in GENERIC_LAIRS:
            raw_l = generic_lair_raw(full_text, name)
            la = S.get("lairs", {}).get(name)
            if not raw_l or not la:
                problems.append("%s: lair raw=%s authored=%s" % (name, bool(raw_l), bool(la)))
            else:
                rn = num_tokens(raw_l)
                lair = {"actions": [], "regionalEffects": []}
                for key in ("actions", "regionalEffects"):
                    for item in la.get(key, []):
                        bad = sorted(num_tokens(item[1]) - rn - {"1"})
                        if bad:
                            problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
                        lair[key].append({"name": item[0], "text": item[1]})
                e["lair"] = lair
                if check:
                    e["_lairraw"] = " ".join(raw_l.split())
        elif name.split()[0] in ("Ancient", "Adult") and name.split()[1] in DRAGON_COLORS:
            # the book's lair section is for "a legendary <colour> dragon", i.e. the adult and the ancient
            lr = lairs_raw.get(name.split()[1].lower(), {})
            la = S.get("lairs", {}).get(name.split()[1].lower())
            if not lr or not la:
                problems.append("%s: lair raw=%s authored=%s" % (name, bool(lr), bool(la)))
            else:
                lair = {"actions": [], "regionalEffects": []}
                for key in ("actions", "regionalEffects"):
                    rn = num_tokens(lr.get(key, ""))
                    for item in la.get(key, []):
                        bad = sorted(num_tokens(item[1]) - rn - {"1"})
                        if bad:
                            problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
                        lair[key].append({"name": item[0], "text": item[1]})
                e["lair"] = lair
                if check:
                    e["_lairraw"] = {k: " ".join(v.split()) for k, v in lr.items()}
        if check:
            e["_body"] = body
        entries.append(e)

    # variant entries the book prints inside another stat block (e.g. a second challenge rating for older colours)
    for vname, v in S.get("variants", {}).items():
        base = next((x for x in entries if x["name"] == v["of"]), None)
        if base is None:
            if not only:
                problems.append("variant %s: base %s missing" % (vname, v["of"]))
            continue
        ve = json.loads(json.dumps(base))
        ve["name"], ve["aliases"] = vname, v.get("aliases", [])
        for k, val in v.get("set", {}).items():
            ve[k] = val
        for tn, tt in v.get("traitText", {}).items():
            hit = [t for t in ve["traits"] if t["name"] == tn]
            if not hit:
                problems.append("variant %s: no trait %s" % (vname, tn))
            for t in hit:
                t["text"] = tt
        if v.get("addActions"):
            # extra actions printed in a lore sidebar (located by its first and last words); number-checked there
            raw_v = words_slice(full_text, *v["rawSpan"])
            if not raw_v:
                problems.append("variant %s: sidebar text not found" % vname)
            for spec in v["addActions"]:
                bad = sorted(num_tokens(spec[1]) - num_tokens(raw_v) - {"1"})
                if bad:
                    problems.append("variant %s %s: numbers %s not in sidebar" % (vname, spec[0], bad))
                act = {"name": spec[0]}
                act.update(spec[2] if len(spec) > 2 else {})
                act["text"] = spec[1]
                ve["actions"].append(act)
        if v.get("lairIntro"):
            # the variant's own challenge in its lair, from the same sidebar
            raw_v = words_slice(full_text, *v["rawSpan"])
            bad = sorted(num_tokens(v["lairIntro"]) - num_tokens(raw_v) - num_tokens(ve["lair"]["actions"][0]["text"]) - {"1"})
            if bad:
                problems.append("variant %s lair intro: numbers %s not in sidebar" % (vname, bad))
            ve["lair"]["actions"][0]["text"] = v["lairIntro"]
        acc = PRINTED_ODDITIES.get(vname, [])
        problems += ["variant %s: %s" % (vname, x) for x in check_header(ve) if x not in acc]
        entries.append(ve)

    exp = expected_names()
    have = NAMES + list(S.get("variants", {}))
    missing = [n for n in exp if n not in have]
    if missing or len(set(exp)) != len(have):
        problems.append("index names not matched: %s (index %d, names %d)" % (missing, len(set(exp)), len(have)))
    for p in problems:
        print("PROBLEM", p)
    if check:
        json.dump(entries, open(os.environ.get("CHECK_OUT", "/tmp/mm1_check.json"), "w"), indent=1)
        print("check: %d entries, %d problems, AC lines %d, index names %d" % (len(entries), len(problems), ac_count, len(set(exp))))
        return
    if problems:
        raise SystemExit("%d problems; not writing" % len(problems))
    common.write_unit(CATEGORY, UNIT, [BOOK], exp, entries)


if __name__ == "__main__":
    main()
