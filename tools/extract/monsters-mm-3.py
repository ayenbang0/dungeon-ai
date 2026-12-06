"""Extractor for unit monsters-mm-3: Monster Manual stat blocks whose headings
start on PDF pages 176-260 (Grimlock through Revenant).

Strategy: page -> named column spans are mapped explicitly below (MANUAL_SPANS),
derived from the book's Index of Stat Blocks (PDF pp. 352-353) and the Contents
table. Each span is parsed by generic stat-block field parsers. Three entries
without full stat blocks in the index (Mind Flayer Arcanist, Quaggoth Thonot,
Psychic Gray Ooze) are built as variants of their base entry. Lair data for
Kraken/Lich/Mummy Lord is parsed from the adjacent lair pages.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries

BOOK = "monster-manual"
UNIT = "monsters-mm-3"

# ---------------------------------------------------------------------------
# Text helpers

LIG = {"\uFB00": "ff", "\uFB01": "fi", "\uFB02": "fl", "\uFB03": "ffi",
       "\uFB04": "ffl", "\uFB05": "st", "\uFB06": "st",
       "\u2018": "'", "\u2019": "'", "\u201A": "'", "\u201B": "'",
       "\u201C": '"', "\u201D": '"', "\u201E": '"',
       "\u2013": "-", "\u2014": "-", "\u2212": "-", "\u00AD": "",
       "{": "(", "}": ")", "\u00A0": " "}


def clean(t: str) -> str:
    for a, b in LIG.items():
        t = t.replace(a, b)
    return t


def squash(t: str) -> str:
    """Collapse all whitespace to single spaces."""
    return re.sub(r"\s+", " ", t).strip()


def fix_type_ocr(t: str) -> str:
    return (t.replace("hu:nanoid", "humanoid").replace("el~mental", "elemental")
             .replace("obaotic", "chaotic").replace("Meaium", "Medium")
             .replace("Mi;dium", "Medium").replace("lizardjolk", "lizardfolk")
             .replace("Madron", "Modron").replace("DusTMEPHIT", "Dust Mephit")
             .replace("Mun MEPHIT", "Mud Mephit").replace("IcE MEPHIT", "Ice Mephit")
             .replace("lOth-level", "10th-level").replace("Sth-level", "5th-level")
             .replace("el~", "el"))

# Entries whose "Size type (tags), alignment" line is absent from the PDF text layer; each value was read from the
# rendered page image (PDF page in comment).
MANUAL_TYPE = {
    "Harpy": ("medium", "monstrosity", [], "chaotic evil"),  # p182
    "Invisible Stalker": ("medium", "elemental", [], "neutral"),  # p193
    "Jackalwere": ("medium", "humanoid", ["shapechanger"], "chaotic evil"),  # p194
    "Kenku": ("medium", "humanoid", ["kenku"], "chaotic neutral"),  # p195
    "Kobold": ("small", "humanoid", ["kobold"], "lawful evil"),  # p196
    "Kuo-toa Archpriest": ("medium", "humanoid", ["kuo-toa"], "neutral evil"),  # p201
    "Lizard King/Queen": ("medium", "humanoid", ["lizardfolk"], "chaotic evil"),  # p206
    "Medusa": ("medium", "monstrosity", [], "lawful evil"),  # p215
    "Ice Mephit": ("small", "elemental", [], "neutral evil"),  # p216
    "Magma Mephit": ("small", "elemental", [], "neutral evil"),  # p217
    "Ochre Jelly": ("large", "ooze", [], "unaligned"),  # p244
    "Orc": ("medium", "humanoid", ["orc"], "chaotic evil"),  # p247
}


DICE_RX = re.compile(r"\b[lI\d][\doOlI]*\s*[dDaA]\s*[\doOlI]+")


def fix_dice_token(tok: str) -> str:
    tok = re.sub(r"[lI]", "1", tok)
    tok = re.sub(r"[oO]", "0", tok)
    tok = re.sub(r"[aA]", "d", tok)
    tok = re.sub(r"^[Ss]", "5", tok)  # Sd8 -> 5d8
    tok = re.sub(r"(?<=[+-])[iIl]", "1", tok)  # +i1 -> +11
    return tok.replace(" ", "")


def fix_dice_text(t: str) -> str:
    return DICE_RX.sub(lambda m: fix_dice_token(m.group(0)), t)


def norm_xp_text(t: str) -> str:
    t = t.replace("SO XP", "50 XP")
    t = re.sub(r"(\d)\s*,\s*(\d)", r"\1,\2", t)
    t = re.sub(r"(\d)\.\s*(\d{3})", r"\1,\2", t)  # 2.300 -> 2,300
    t = re.sub(r"\(\s*l\s*,", "(1,", t)
    t = re.sub(r"\bChallenge(\d|1/)", r"Challenge \1", t)  # Challenge4
    t = re.sub(r"(\d)XP\)", r"\1 XP)", t)  # (1,100XP)
    t = re.sub(r"(\d)\{(\d)", r"\1/\2", t)  # range 20{60 ft.
    t = re.sub(r"\b[Oo]re\b", lambda m: "Orc" if m.group(0)[0] == "O" else "orc", t)
    t = re.sub(r"\bt0 hit\b", "to hit", t)
    t = re.sub(r"\bSf(\d)", r"5/\1", t)
    t = re.sub(r"(\d)f(\d)", r"\1/\2", t)
    t = re.sub(r"\bof (\d) (\d)\b", r"of \1\2", t)
    t = re.sub(r"\bI (\dth level)", r"\1", t)  # I 4th level
    t = re.sub(r"\blOth-level", "10th-level", t)
    t = re.sub(r"\blst level", "1st level", t)
    t = re.sub(r"Spel/casting", "Spellcasting", t)
    t = re.sub(r"enlargejreduce", "enlarge/reduce", t)
    return t


def clean_spell(s: str) -> str:
    return squash(s).strip(" ,;.").rstrip(".,;:")

def norm_day(t: str) -> str:
    # 1JDay / 2jday / 3fDay / 1 fday -> 1/day
    return re.sub(r"\(?\b(\d)\s*[jJfF/]+\s*[Dd][Aa][Yy]\b\)?",
                 lambda m: m.group(0)[0] + "/day" if False else m.group(1) + "/day", t)


CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450,
         "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900,
         "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000,
         "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000,
         "24": 62000}


TYPE_RX = re.compile(r"\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\s")
NO_LETTERS_RX = re.compile(r"^[\W\d_~]+$")
SCORE_RX = re.compile(r"\(\s*[+-]?\s*\d+\s*\)")
FOOT_RX = re.compile(r"^[Il~]?\s?\d+[\s\d]*[A-Za-z~]?$")
STATFRAG_RX = re.compile(
    r"STR|DEX|CON|INT|WIS|CHA|Speed|Hit Points|Armor Class|Challenge|"
    r"Immunit|Resist|Vulnerab|Senses|Saving|spell|slot|level \(|attack|"
    r"damage|succeed|DC \d|\(\s*[^\w\s]?\s*\d", re.I)


def keep_block(t: str, size: float) -> bool:
    # A bare "~ 6 (-2)" ability score fragment has no letters but is stat data.
    if (NO_LETTERS_RX.match(t) and not SCORE_RX.search(t)) or FOOT_RX.match(t):
        return False
    if TYPE_RX.search(t):
        return True
    if size <= 8.95:
        return True
    return size < 7.0 and bool(STATFRAG_RX.search(t))


def col_texts(page):
    mid = page["width"] / 2
    L = [b for b in page["blocks"] if (b["bbox"][0] + b["bbox"][2]) / 2 < mid]
    R = [b for b in page["blocks"] if (b["bbox"][0] + b["bbox"][2]) / 2 >= mid]
    L.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))
    R.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))

    def tx(blocks):
        lines = []
        for b in blocks:
            t = clean(" ".join(b["text"].split()))
            if not t:
                continue
            o = fix_type_ocr(t)
            if keep_block(o, b["size"]):
                lines.append(o)
                continue
            # Merged title+type heading (e.g. "QUAGGOTH Meaium humanoid ...",
            # "PSEUDODRAGQN Tiny dragon ..."): dropped by size, but salvage
            # the stat line from the size word onward.
            m = TYPE_RX.search(o)
            if m and (b["bold"] or b["size"] >= 10.0) and b["size"] < 20.0:
                lines.append(o[m.start():])
        return "\n".join(lines)
    return tx(L), tx(R)


def dehyphen(t: str) -> str:
    return re.sub(r"(\w)-\s+(\w)", r"\1\2", t)


# ---------------------------------------------------------------------------
# Span map: entry name -> (pdf page, column L/R/F, optional start marker).
# Column order on multi-block pages was verified against the raw blocks:
# left column first, then right column.

SPANS = [
    ("Grimlock", 176, "F", None),
    ("Green Hag", 178, "F", None),
    ("Night Hag", 179, "F", None),
    ("Sea Hag", 180, "F", None),
    ("Half-Red Dragon Veteran", 181, "F", None),
    ("Harpy", 182, "F", None),
    ("Hell Hound", 183, "F", None),
    ("Helmed Horror", 184, "F", None),
    ("Hippogriff", 185, "F", None),
    ("Hobgoblin", 187, "L", None),
    ("Hobgoblin Captain", 187, "R", None),
    ("Hobgoblin Warlord", 188, "F", None),
    ("Homunculus", 189, "F", None),
    ("Hook Horror", 190, "F", None),
    ("Hydra", 191, "F", None),
    ("Intellect Devourer", 192, "F", None),
    ("Invisible Stalker", 193, "F", None),
    ("Jackalwere", 194, "F", None),
    ("Kenku", 195, "F", None),
    ("Winged Kobold", 196, "L", None),
    ("Kobold", 196, "R", None),
    ("Kraken", 198, "F", None),
    ("Kuo-toa", 200, "F", None),
    ("Kuo-toa Archpriest", 201, "L", None),
    ("Kuo-toa Whip", 201, "R", None),
    ("Lamia", 202, "F", None),
    ("Lich", 203, "F", None),
    ("Lizardfolk", 205, "F", None),
    ("Lizardfolk Shaman", 206, "L", None),
    ("Lizard King/Queen", 206, "R", None),
    ("Werebear", 209, "F", None),
    ("Wereboar", 210, "L", None),
    ("Wererat", 210, "R", None),
    ("Weretiger", 211, "F", None),
    ("Werewolf", 212, "F", None),
    ("Magmin", 213, "F", None),
    ("Manticore", 214, "F", None),
    ("Medusa", 215, "F", None),
    ("Dust Mephit", 216, "L", None),
    ("Ice Mephit", 216, "R", None),
    ("Magma Mephit", 217, "L", None),
    ("Mud Mephit", 217, "R", None),
    ("Smoke Mephit", 218, "L", None),
    ("Steam Mephit", 218, "R", None),
    ("Merfolk", 219, "F", None),
    ("Merrow", 220, "F", None),
    ("Mimic", 221, "F", None),
    ("Mind Flayer", 223, "F", None),
    ("Minotaur", 224, "F", None),
    ("Monodrone", 225, "F", None),
    ("Duodrone", 226, "L", None),
    ("Tridrone", 226, "R", None),
    ("Quadrone", 227, "L", None),
    ("Pentadrone", 227, "R", None),
    ("Mummy", 229, "F", None),
    ("Mummy Lord", 230, "F", None),
    ("Myconid Sprout", 231, "L", None),
    ("Quaggoth Spore Servant", 231, "R", "QUAGGOTH SPORE SERVANT"),
    ("Myconid Adult", 233, "L", None),
    ("Myconid Sovereign", 233, "R", None),
    ("Bone Naga", 234, "F", None),
    ("Spirit Naga", 235, "L", None),
    ("Guardian Naga", 235, "R", None),
    ("Nightmare", 236, "F", None),
    ("Nothic", 237, "F", None),
    ("Ogre", 238, "F", None),
    ("Half-Ogre", 239, "F", None),
    ("Oni", 240, "F", None),
    ("Black Pudding", 242, "F", None),
    ("Gelatinous Cube", 243, "F", None),
    ("Gray Ooze", 244, "L", None),
    ("Ochre Jelly", 244, "R", None),
    ("Orc", 247, "L", None),
    ("Orc War Chief", 247, "R", None),
    ("Orc Eye of Gruumsh", 248, "L", None),
    ("Orog", 248, "R", None),
    ("Otyugh", 249, "F", None),
    ("Owlbear", 250, "F", None),
    ("Pegasus", 251, "F", None),
    ("Peryton", 252, "F", None),
    ("Piercer", 253, "F", None),
    ("Pixie", 254, "F", None),
    ("Pseudodragon", 255, "F", None),
    ("Purple Worm", 256, "F", None),
    ("Quaggoth", 257, "F", None),
    ("Rakshasa", 258, "F", None),
    ("Young Remorhaz", 259, "L", None),
    ("Remorhaz", 259, "R", None),
    ("Revenant", 260, "F", None),
]

# Entries whose AC/HP/Speed lines are absent from the PDF text layer (missing in pages.jsonl and text.txt); values
# read from the rendered page image (PDF page in comment).
MANUAL_STATS = {
    "Kenku": {"ac": 13, "ac_note": None, "hp": 13, "hp_dice": "3d8", "speed": {"walk": 30}},  # p195
    "Myconid Sprout": {"ac": 10, "ac_note": None, "hp": 7, "hp_dice": "2d6", "speed": {"walk": 10}},  # p231
}

# Ability scores whose text layer is garbled, read from the page image (PDF page in comment).
LAIR_PAGES = {"Kraken": [197, 198], "Lich": [204], "Mummy Lord": [229, 230]}
# Whole header fields replaced by the page-image value: name -> {field: value} (page in comment).
VERIFIED_FIXES = {
    "Owlbear": {"hp": {"average": 59, "dice": "7d10+21"}},  # p250: text layer reads "7d10 + 11", image shows 7d10 + 21
}
# "can take N legendary actions" counts missing from the text layer, read from the page image.
VERIFIED_LEGENDARY_COUNT = {
}
# Formula-check failures printed that way in the book (checked on the page image), kept as printed:
# name -> {problem string: "pNNN: note"}.
PRINTED_AS_IS = {
    "Quaggoth Thonot": {"passive Perception 10 vs 11": "p257: inherits the Quaggoth block's printed passive Perception 10 (WIS 12)"},
    "Remorhaz": {"_dc Swallow 15": "p259: printed DC 15 for the remorhaz's own regurgitation save (CON 21, CR 11)"},
    "Young Remorhaz": {"_hit Bite +6": "p259: printed +6 to hit (STR 18, CR 5)"},
    "Purple Worm": {"_hit Bite +9": "p256: printed +9 to hit (STR 28, CR 15)",
                    "_dc Bite 21": "p256: printed DC 21 for the worm's own regurgitation save",
                    "_hit Tail Stinger +9": "p256: printed +9"},
    "Mind Flayer": {"_hit Tentacles +7": "p223: printed +7 (Int-based: INT 19, CR 7)",
                    "_hit Extract Brain +7": "p223: printed +7 (Int-based)"},
    "Weretiger": {"_dc Pounce (Tiger or Hybrid Form Only) 14": "p211: printed DC 14 (STR 17, CR 4)"},
    "Hobgoblin Warlord": {"_hit Longsword +9": "p188: printed +9 to hit (STR 16, CR 6)",
                          "_hit Shield Bash +9": "p188: printed +9",
                          "_hit Javelin +9": "p188: printed +9"},
    "Night Hag": {"_hit Claws (Hag Form Only) +6": "p179: printed +6 to hit (STR 18, CR 5)",
                  "spell DC 13 vs 8+pb 3+cha mod +3": "p179: printed spell save DC 13",
                  "spell attack +5 vs pb 3+cha mod +3": "p179: printed +5 to hit with spell attacks",
                  "skill deception +7 vs mod +3 pb 3": "p179: printed Deception +7",
                  "skill insight +6 vs mod +2 pb 3": "p179: printed Insight +6",
                  "skill perception +6 vs mod +2 pb 3": "p179: printed Perception +6 (passive 16)",
                  "skill stealth +6 vs mod +2 pb 3": "p179: printed Stealth +6"},
    "Half-Red Dragon Veteran": {"_hit Longsword +5": "p181: printed +5 (STR 16, CR 5)",
                                "_hit Shortsword +5": "p181: printed +5",
                                "_hit Heavy Crossbow +3": "p181: printed +3 (DEX 13)",
                                "_dc Fire Breath 15": "p181: printed DC 15",
                                "save str +5 vs mod +3 pb 3": "p181: printed Str +5 (CR 5)",
                                "save con +4 vs mod +2 pb 3": "p181: printed Con +4",
                                "skill athletics +5 vs mod +3 pb 3": "p181: printed Athletics +5",
                                "skill perception +2 vs mod +0 pb 3": "p181: printed Perception +2 (passive 12)"},
    "Kraken": {"_dc Fling 18": "p198: printed DC 18 (CR 23)",
               "_dc Lightning Storm 23": "p198: printed DC 23",
               "_dc Ink Cloud 23": "p198: printed DC 23",
               "_hit Bite +18": "p198: printed +18 to hit (STR 30, CR 23)",
               "_hit Tentacle +18": "p198: printed +18",
               "save str +18 vs mod +10 pb 7": "p198: printed Str +18 (CR 23)",
               "save dex +8 vs mod +0 pb 7": "p198: printed Dex +8",
               "save con +15 vs mod +7 pb 7": "p198: printed Con +15",
               "save int +14 vs mod +6 pb 7": "p198: printed Int +14",
               "save wis +12 vs mod +4 pb 7": "p198: printed Wis +12"},
    "Kuo-toa Archpriest": {"skill religion +6 vs mod +1 pb 3": "p201: printed Religion +6"},
    "Kuo-toa Whip": {"skill religion +4 vs mod +1 pb 2": "p201: printed Religion +4"},
    "Lich": {"skill arcana +18 vs mod +5 pb 7": "p203: printed Arcana +18"},
    "Merrow": {"passive Perception 12 vs 10": "p220: printed passive Perception 12 with WIS 10"},
    "Quaggoth": {"passive Perception 10 vs 11": "p257: printed passive Perception 10 with WIS 12"},
}

VERIFIED_ABILITY_FIXES = {
    "Otyugh": {"str": 16},  # p249: text layer reads "116 (+3)", image shows 16 (+3)
    "Pentadrone": {"cha": 13},  # p227: text layer reads "3 (+1)", image shows 13 (+1)
    # p192: the ability row is split into blocks whose y order scrambles label/value order; image: 6 14 13 12 11 10
    "Intellect Devourer": {"str": 6, "dex": 14, "con": 13, "int": 12, "wis": 11, "cha": 10},
    # p255: the "6 (-2)" STR block sits below the rest in the text layer; image: 6 15 13 10 12 10
    "Pseudodragon": {"str": 6, "dex": 15, "con": 13, "int": 10, "wis": 12, "cha": 10},
}

# Variant sidebars printed inside a base entry's span (pp. 223, 257): cut the
# span here so the variant text does not pollute the base entry; the remainder
# feeds the variant clone builders below.
CUT_AT = {"Mind Flayer": "VARIANT", "Quaggoth": "VARIANT"}

# Lenient "score (mod)" token: OCR turns "+" into "t"/".+", "-" into "~"/"L", "5" into "S", "0" into "O", ")" into "}"/"i".
ABIL_TOK_RE = re.compile(r"\b(STR|DEX|CON|INT|WIS|CHA)\b|([\dlIOS|]{1,3})\s*[.,]?\s*[({]\s*([^)\d]{0,3}?)\s*([\dlIOS|]{1,2})\s*[)}\]i]")


def _abil_num(tok):
    return int("".join({"l": "1", "I": "1", "|": "1", "O": "0", "S": "5"}.get(c, c) for c in tok))


ABILITY_FULL = {"STR": "str", "DEX": "dex", "CON": "con", "INT": "int",
                "WIS": "wis", "CHA": "cha"}


def norm_section_headers(t: str) -> str:
    lines = []
    for ln in t.split("\n"):
        s = re.sub(r"[^A-Za-z]", "", ln)
        if s == "ACTIONS":
            lines.append("ACTIONS")
        elif s == "REACTIONS":
            lines.append("REACTIONS")
        elif s == "LEGENDARYACTIONS":
            lines.append("LEGENDARY ACTIONS")
        elif s == "LAIRACTIONS":
            lines.append("LAIR ACTIONS")
        elif s == "REGIONALEFFECTS":
            lines.append("REGIONAL EFFECTS")
        else:
            lines.append(ln)
    return "\n".join(lines)


def split_sections(span: str):
    span = norm_section_headers(span)
    labels = ["LEGENDARY ACTIONS", "LAIR ACTIONS", "REGIONAL EFFECTS",
              "REACTIONS", "ACTIONS"]
    pos = {}
    for lab in labels:
        idx = [m.start() for m in re.finditer(r"(?m)^" + lab + r"$", span)]
        if idx:
            pos[lab] = idx[0]
    order = sorted(pos.items(), key=lambda kv: kv[1])
    # ACTIONS must precede REACTIONS/LEGENDARY; keep document order
    segs = {}
    for i, (lab, st) in enumerate(order):
        en = order[i + 1][1] if i + 1 < len(order) else len(span)
        segs[lab] = span[st + len(lab):en]
    head = span[:order[0][1]] if order else span
    return head, segs


def parse_header_block(head: str, name: str):
    h = fix_dice_text(norm_xp_text(fix_type_ocr(dehyphen(head))))
    flat = re.sub(r"\s+", " ", h)
    out = {}
    # type line (may wrap across lines/blocks, so search flattened text)
    anchor = 0
    mt = None
    for cand in re.finditer(r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+"
                            r"(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|"
                            r"giant|humanoid|monstrosity|ooze|plant|undead|swarm)[\s\S]{0,80}?,?\s*"
                            r"(neutral evil|neutral good|chaotic evil|chaotic good|chaotic neutral|"
                            r"lawful evil|lawful good|lawful neutral|neutral|unaligned|"
                            r"any evil alignment|any chaotic alignment|any alignment|any good alignment)",
                            flat, re.I):
        if len(cand.group(0)) > 120:
            continue
        if name in MANUAL_STATS or re.search(r"Armor Class\s+\d+", flat[cand.start():cand.start() + 400]):
            mt = cand
            break
    if mt:
        out["size"] = mt.group(1).lower()
        out["type"] = mt.group(2).lower()
        tags = re.search(r"\(([^)]*)\)", mt.group(0))
        out["tags"] = [squash(s).lower() for s in tags.group(1).split(",")] if tags else []
        out["alignment"] = mt.group(3).lower()
        anchor = flat.find(mt.group(0))
    elif name in MANUAL_TYPE:
        out["size"], out["type"], out["tags"], out["alignment"] = MANUAL_TYPE[name]
        ma0 = re.search(r"Armor Class|Hit Points|Speed", flat)
        anchor = ma0.start() if ma0 else 0
    else:
        raise ValueError(f"type line not found for {name}: {flat[:200]!r}")
    h = flat[anchor:]
    # AC
    ma = re.search(r"Armor Class\s+(\d+)(.*?)(?=Hit Points|$)", h, re.S)
    if not ma:
        if name in MANUAL_STATS and MANUAL_STATS[name]["ac"] is not None:
            ms = MANUAL_STATS[name]
            out["ac"] = {"value": ms["ac"]}
            if ms["ac_note"]:
                out["ac"]["note"] = ms["ac_note"]
        else:
            raise ValueError(f"AC not found for {name}")
    else:
        out["ac"] = {"value": int(ma.group(1))}
        note = squash(ma.group(2)).strip(" ,;.-")
        if note:
            out["ac"]["note"] = note
    # HP
    mh = re.search(r"Hit Points\s+(\d+)\s*\(([^)]+)\)", h)
    if not mh:
        if name in MANUAL_STATS:
            ms = MANUAL_STATS[name]
            out["hp"] = {"average": ms["hp"], "dice": ms["hp_dice"]}
        else:
            raise ValueError(f"HP not found for {name}")
    else:
        dice = fix_dice_token(mh.group(2).replace(" ", ""))
        out["hp"] = {"average": int(mh.group(1)), "dice": dice}
    # speed
    ms2 = re.search(r"Speed\s+([^\n]+)", h)
    speed = {}
    if ms2:
        st = ms2.group(1)
        nums = re.findall(r"(\d+)\s*ft", st)
        if nums:
            speed["walk"] = int(nums[0])
        for k in ("fly", "swim", "climb", "burrow"):
            km = re.search(k + r"\s+(\d+)\s*ft", st)
            if km:
                speed[k] = int(km.group(1))
        if "(hover)" in st:
            speed["hover"] = 1
    if not speed and name in MANUAL_STATS:
        speed = dict(MANUAL_STATS[name]["speed"])
    if not speed:
        raise ValueError(f"speed not found for {name}")
    out["speed"] = speed
    # abilities: labels and "score (mod)" pairs streamed in text order; each pair goes to the oldest label still
    # waiting for one. A score whose printed modifier disagrees is refused unless VERIFIED_ABILITY_FIXES holds the
    # page-image value; a score missing from the text layer must come from that table too.
    got, pending = {}, []
    for tm in ABIL_TOK_RE.finditer(h):
        if tm.group(1):
            lab = ABILITY_FULL[tm.group(1)]
            if lab not in got and lab not in pending:
                pending.append(lab)
        elif pending:
            neg = bool(re.search(r"[-~L]", tm.group(3))) and "+" not in tm.group(3)
            got[pending.pop(0)] = (_abil_num(tm.group(2)), _abil_num(tm.group(4)) * (-1 if neg else 1))
        if len(got) == 6:
            break
    fixes = VERIFIED_ABILITY_FIXES.get(name, {})
    abil = {}
    for a in ("str", "dex", "con", "int", "wis", "cha"):
        if a in fixes:
            abil[a] = fixes[a]
        elif a not in got:
            raise ValueError(f"{name}: ability {a} unreadable in the text layer; add it to VERIFIED_ABILITY_FIXES from the page image")
        elif (got[a][0] - 10) // 2 != got[a][1]:
            raise ValueError(f"{name} {a}: score {got[a][0]} does not match printed modifier {got[a][1]:+d} (OCR?)")
        else:
            abil[a] = got[a][0]
    out["abilities"] = abil
    # saves
    saves = {}
    msv = re.search(r"Saving Throws\s+(.*?)(?=Skills|Senses|Damage|Languag|Challenge|$)", h, re.S)
    if msv:
        # rejoin an abbreviation the text layer split ("I nt"), as in mm-1/mm-2
        for sm in re.finditer(r"(Str|Dex|Con|Int|Wis|Cha|lnt)\s*\+\s*(\d+)", re.sub(r"\b([A-Zl]) ([a-z]{2})\b", r"\1\2", msv.group(1))):
            k = {"str": "str", "dex": "dex", "con": "con", "int": "int",
                 "wis": "wis", "cha": "cha", "lnt": "int"}[sm.group(1).lower()]
            saves[k] = int(sm.group(2))
    out["saves"] = saves
    # skills
    skills = {}
    msk = re.search(r"Skills\s+(.*?)(?=Senses|Damage|Languag|Challenge|$)", h, re.S)
    if msk:
        for sm in re.finditer(r"([A-Za-z]+(?: [A-Za-z]+){0,2})\s*\+\s*(\d+)", msk.group(1)):
            skills[sm.group(1).strip().lower()] = int(sm.group(2))
    out["skills"] = skills

    def lst(key):
        out[key] = []
        mm = re.search(key + r"\s+(.*?)(?=Senses|Damage|Languag|Challenge|Skills|Condition|"
                       r"Saving|$)", h, re.S)
        if mm:
            seg = squash(mm.group(1))
            for part in re.split(r"[;]", seg):
                for sub in part.split(","):
                    s = squash(re.sub(r"^and\s+", "", sub)).rstrip(".")
                    if s:
                        out[key].append(s)
        return out[key]

    lst("Damage Resistances")
    out["resistances"] = out.pop("Damage Resistances")
    lst("Damage Immunities")
    out["immunities"] = out.pop("Damage Immunities")
    lst("Damage Vulnerabilities")
    out["vulnerabilities"] = out.pop("Damage Vulnerabilities")
    lst("Condition Immunities")
    out["conditionImmunities"] = out.pop("Condition Immunities")
    # senses + passive perception
    senses = []
    pp = None
    msen = re.search(r"Senses\s+(.*?)(?=Languag|Challenge|$)", h, re.S)
    if msen:
        seg = squash(msen.group(1))
        mp = re.search(r"passive Perception\s+(\d+)", seg)
        if mp:
            pp = int(mp.group(1))
            seg = seg[:mp.start()]
        for sub in seg.split(","):
            s = squash(sub).rstrip(".")
            s = re.sub(r"(\d)ft\.", r"\1 ft.", s)
            if s and s != "-":
                senses.append(s)
    out["senses"] = senses
    if pp is None:
        pp = 10 + (out["abilities"]["wis"] - 10) // 2
    out["passivePerception"] = pp
    # languages
    langs = []
    ml = re.search(r"Languages\s+(.*?)(?=Challenge|$)", h, re.S)
    if ml:
        seg = squash(ml.group(1)).rstrip(".")
        if seg and seg != "-":
            for sub in re.split(r",\s*(?![^()]*\))", seg):
                s = squash(sub)
                if s and s != "-":
                    langs.append(s)
    out["languages"] = langs
    # CR + XP
    mc = re.search(r"Challenge\s+(0|1/8|1/4|1/2|\d+)\s*\(([\d,]+)\s*XP\)", h)
    if not mc:
        raise ValueError(f"CR not found for {name}: {h[-300:]!r}")
    out["cr"] = mc.group(1)
    out["xp"] = int(mc.group(2).replace(",", ""))
    if name in MANUAL_STATS and "cr" in MANUAL_STATS[name]:
        out["cr"] = MANUAL_STATS[name]["cr"]
        out["xp"] = MANUAL_STATS[name]["xp"]
    if out["cr"] in CR_XP and CR_XP[out["cr"]] != out["xp"]:
        raise ValueError(f"XP mismatch for {name}: CR {out['cr']} -> {out['xp']}")
    return out


# ==== shared check/body code: kept identical in monsters-mm-3.py and monsters-mm-4.py (adapted from monsters-mm-2.py) ====
BODY_SUBS = [  # OCR repairs for stat-block body text (from monsters-mm-2.py, plus entries for these pages)
    ("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"'), ("–", "-"), ("—", "-"),
    ("‐", "-"), ("−", "-"), ("·", ""),
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"), ("(1Sd6)", "(15d6)"), ("c/oudki/1", "cloudkill"), ("anima/friendship", "animal friendship"),
    ("lesserrestoratlon", "lesser restoration"), ("enlargejreduce", "enlarge/reduce"), ("feather fall,jly", "feather fall, fly"), ("blindnessjdeafness", "blindness/deafness"), ("reach ,.0 ft.", "reach 10 ft."), ("10 f.t.", "10 ft."),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"), ("2fDay", "2/Day"),
    ("3Jday", "3/day"), ("1Jday", "1/day"), ("3jday", "3/day"), ("1jday", "1/day"), ("3fday", "3/day"),
    ("1fday", "1/day"), ("lfday", "1/day"), ("lJday", "1/day"), ("lJDay", "1/Day"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("Acti9ns", "Actions"), ("fail ed", "failed"), ("Me/f's", "Melf's"), ("Spe/lcasting", "Spellcasting"), ("(Siaad Form Only)", "(Slaad Form Only)"), ("regains l 0 hit points", "regains 10 hit points"), ("fireba /1", "fireball"), ("(ldlO", "(1d10"), ("cloudki/1", "cloudkill"), ("12thlevel", "12th-level"), ("(lOdlO)", "(10d10)"), ("banishment,Jreedom", "banishment, freedom"), ("Engulf The cube", "Engulf. The cube"), ("Engulf The shambling", "Engulf. The shambling"), ("dominate person,jly", "dominate person, fly"), ("innate.spellcasting ability i's", "innate spellcasting ability is"), ("(ldl2", "(1d12"), ("Sthlevel", "5th-level"),
    ("non magical", "nonmagical"), ("(Recharge 5-6}", "(Recharge 5-6)"), ("5- 6", "5-6"),
    ("bludgeon ing", "bludgeoning"), ("blind sight", "blindsight"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"), ("DkAGON", "DRAGON"), ("chaotiG", "chaotic"),
    ("neutrQ/", "neutral"), ("neutrQ", "neutral"), ("un~ligned", "unaligned"), ("huma~oid", "humanoid"),
    ("el~menial", "elemental"), ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"), ("clragon", "dragon"),
    ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"), ("Au ran", "Auran"), ("lgnan", "Ignan"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"), ("tnatural", "natural"), ("armo r", "armor"),
    ("iosing", "losing"), ("At wi ll", "At will"), ("lnt ", "Int "), ("lnt,", "Int,"), ("darkvision GO ft", "darkvision 60 ft"),
]
RE_BODY_SUBS = [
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
    (r"(\d+d\d+\s*[+-]\s*\d) (\d)\)", r"\1\2)"),       # (3d8 +1 0) -> (3d8 +10)
    (r"\b(slash|pierc|bludgeon|light|poison)\s(ing|ning|ous)\b", r"\1\2"),  # "slash ing damage"
    (r"\babi\s?lity\b", "ability"),
    (r"range 1 50/600", "range 150/600"),
    (r"range (\d+)\((\d+) ft\.,", r"range \1/\2 ft.,"),  # "range 80(320 ft." (Quadrone, Orc, Orc War Chief; images show '/')
    (r"Recharge \.5-6", "Recharge 5-6"),
    (r"one target\.\s+(11 \(2d6 ?\+ ?4\) bludgeoning)", r"one target. Hit: \1"),  # Shield Guardian fist: "Hit:" absent from text layer (p272 image)            # Pentadrone Paralysis Gas (p227 image)
    (r"(?s)plus 21 \(6d6\)\s*Hi\?.*?necrotic damage", "plus 21 (6d6) necrotic damage"),  # Mummy Lord: art overlay junk (p230)         # Gnoll Pack Lord longbow (checked on the page image)
    (r"(?m)^languages ", "Languages "),
    (r"for l minute", "for 1 minute"),  # Sprite shortbow (p284 image)
    (r"DC\s+l 0 Charisma", "DC 10 Charisma"),  # Sprite Heart Sight (p284 image)
    (r"On a '1 or 8", "On a 7 or 8"),  # Umber Hulk Confusing Gaze (p293 image)
    (r"spell save DC 1\.3\)", "spell save DC 13)"),  # Yuan-ti Malison (p310 image)
    (r"one target Hit:", "one target. Hit:"),  # Yuan-ti Abomination constrict (p309 image)
    (r"counterspeiiJear,fireball", "counterspell, fear, fireball"),  # Arcanaloth (p314 image)
    (r"\): ?\.(fire bolt|finger of death)", r"): \1"),  # Arcanaloth (p314 image)
    (r"dimension door,fear", "dimension door, fear"),  # Ultroloth (p315)
    (r"Weap'on Attack", "Weapon Attack"),  # Giant Lizard (p327)
    (r"mage armor,1' magic missile", "mage armor*, magic missile"),  # Archmage (p343 image)
    (r"counterspeii,Jly", "counterspell, fly"),  # Archmage (p343 image)
    (r"stoneskin'~", "stoneskin*"),  # Archmage (p343 image)
    (r"6th level \.\(1 slot\)", "6th level (1 slot)"),  # Archmage (p343 image)
    (r"\(l slot\)", "(1 slot)"),
    (r"range 80 ft\./320 ft\.", "range 80/320 ft."),  # Bandit light crossbow: book writes "80 ft./320 ft." (p344)
    (r"to hit, ranged 150/600 ft\.", "to hit, range 150/600 ft."),  # Scout longbow: book prints "ranged" (p350 image)
    (r"(?m)^Creatsword\.", "Greatsword."),  # Knight (p348 image)
    (r"counterspell,fireball,jly", "counterspell, fireball, fly"),  # Mage (p348 image)
    (r"\(at will\): fight, sacred flame", "(at will): light, sacred flame"),  # Priest (p349 image)
    (r"Sneak Attack \(1jTurn\)", "Sneak Attack (1/Turn)"),  # Spy (p350)
    (r"mind blank1< ", "mind blank* "),  # Archmage (p343 image)
    (r"1<The archmage casts", "*The archmage casts"),  # Archmage (p343 image)
    (r"Charge\.\s*\S?\s*[lI]f the ejk moves(.*?)then bits it", r"Charge. If the elk moves\1then hits it"),  # Elk (p323 image)
]


def _body_ell_digits(m):
    tok = m.group(1)
    return tok.replace("l", "1") if "l" in tok else tok


def body_normalize(t):
    for a, b in BODY_SUBS:
        t = t.replace(a, b)
    # OCR 'l' for '1' inside numbers: l3, lld8, (+l), ll
    t = re.sub(r"(?<![A-Za-z])([0-9l]*[0-9][0-9l]*|l+(?=d\d)|l{1,2}(?=\s*\(|\)))(?!(?!d\d)[A-Za-z])", _body_ell_digits, t)
    t = re.sub(r"(?<![A-Za-z])(l+)(?=d\d)", lambda m: "1" * len(m.group(1)), t)
    for pat, rep in RE_BODY_SUBS:
        t = re.sub(pat, rep, t)
    return t


HDR_LABELS = ["Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities",
              "Damage Resistances", "Damage Resistance", "Damage Immunities", "Condition Immunities", "Senses",
              "Languages", "Challenge"]
HDR_SUBS = [("fi re", "fire"), ("lightn ing", "lightning"), ("armo r", "armor"), ("natu ral", "natural"),
            ("Com mon", "Common"), ("Au ran", "Auran"), ("lgnan", "Ignan"), ("blind sight", "blindsight"),
            ("frighten ed", "frightened"), ("non magical", "nonmagical"),
            ("Pe rce ption", "Perception"), ("Pe rception", "Perception"), (" ,", ","), ("..", ".")]


def split_list(s):
    """Splits a damage/condition/language list on ';' and ','; a clause with 'from'/'that'/'but can't'/'while' stays
    whole (e.g. "bludgeoning, piercing, and slashing from nonmagical weapons")."""
    out = []
    for part in s.split(";"):
        part = " ".join(part.split()).strip().rstrip(".")
        if not part:
            continue
        if re.search(r"\bfrom\b|\bthat\b|but can't|but doesn't|\bwhile\b", part):
            m = re.match(r"(.*?),\s*(understands .*)$", part)
            if m:  # "Giant Eagle, understands Common ... but can't speak them": the leading languages are separate
                out.extend(x.strip() for x in m.group(1).split(",") if x.strip())
                part = m.group(2)
            out.append(re.sub(r"^and ", "", part))
        else:
            for q in re.split(r",\s*(?![^()]*\))", part):
                q = re.sub(r"^and ", "", q.strip()).strip().rstrip(".")
                q = re.sub(r"\s*[-.,;:~]{2,}.*$", "", q)
                if re.search(r"[A-Za-z]{3}", q):
                    out.append(q)
    return [" ".join(x.split()) for x in out]


def header_lists(text):
    """Vulnerabilities, resistances, immunities, condition immunities, senses and languages from the header text
    (each value runs to the next header label, so ability-score fragments the text layer interleaves are cut off)."""
    t = text
    for a, b in HDR_SUBS:
        t = t.replace(a, b)
    t = re.sub(r"(\d)\s*ft\b\.?", r"\1 ft.", t)
    t = re.sub(r"(?m)^languages\b", "Languages", t)
    # ability-score labels and "score (mod)" pairs that the text layer interleaves with the header lines
    t = re.sub(r"\b(STR|DEX|CON|INT|WIS|CHA)\b|\b[\dlIOS]{1,3}\s*[.,]?\s*[({]\s*[^)\d\s]{0,3}\s*[\dlIOS]{1,2}\s*[)}\]i]", " ", t)
    hits = []
    for lab in HDR_LABELS:
        for m in re.finditer(r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])", t):
            hits.append((m.start(), m.end(), lab))
    hits.sort()
    v = {}
    for i, (s0, e0, lab) in enumerate(hits):
        nxt = hits[i + 1][0] if i + 1 < len(hits) else len(t)
        v.setdefault(lab, t[e0:nxt].strip())
    out = {"vulnerabilities": split_list(v.get("Damage Vulnerabilities", "")),
           "resistances": split_list(v.get("Damage Resistances", v.get("Damage Resistance", ""))),
           "immunities": split_list(v.get("Damage Immunities", "")),
           "conditionImmunities": split_list(v.get("Condition Immunities", ""))}
    sen = " ".join(v.get("Senses", "").split())
    pp = re.search(r"passive\s*Perception", sen)
    sen = sen[:pp.start()] if pp else sen
    out["senses"] = []
    for x in re.split(r",\s*(?![^()]*\))", sen):
        x = re.sub(r"\.+", ".", x.strip(" ,"))
        if x.strip(" ."):
            out["senses"].append(x)
    lang = " ".join(v.get("Languages", "").split()).strip(" .")
    lang = re.sub(r"^[-\u2014\"' ]+$", "", lang)
    out["languages"] = split_list(re.sub(r",\s*(telepathy \d+ ft)\.?", r"; \1.", lang)) if lang else []
    return out


CR_XP_TABLE = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
               "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
               "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
               "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
               "28": 120000, "29": 135000, "30": 155000}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int",
             "wisdom": "wis", "charisma": "cha"}
SKILL_ABIL = {"acrobatics": "dex", "animal handling": "wis", "arcana": "int", "athletics": "str",
              "deception": "cha", "history": "int", "insight": "wis", "intimidation": "cha",
              "investigation": "int", "medicine": "wis", "nature": "int", "perception": "wis",
              "performance": "cha", "persuasion": "cha", "religion": "int", "sleight of hand": "dex",
              "stealth": "dex", "survival": "wis"}
HIT_DIE = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}


def amod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def clean_ac_note(n):
    for a, b in HDR_SUBS:
        n = n.replace(a, b)
    n = re.sub(r"(\d) (\d)", r"\1\2", n)
    n = re.sub(r"\)[\s\u00b7.'l]*$", ")", " ".join(n.split()))
    return re.sub(r"^[\s(\u00b7']+|[\s)\u00b7'.]+$", "", n)


def check_header(e):
    """Formula checks on the header fields of a finished entry; returns problem strings (empty = consistent)."""
    errs = [("missing " + k) for k in ("ac", "hp", "cr", "xp", "passivePerception") if e.get(k) is None]
    if errs or len(e.get("abilities", {})) != 6:
        return errs or ["abilities incomplete"]
    ab = e["abilities"]
    if e["xp"] != CR_XP_TABLE.get(e["cr"]):
        errs.append("CR %s vs XP %s" % (e["cr"], e["xp"]))
    hm = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", e["hp"]["dice"])
    if not hm:
        errs.append("bad hp dice %r" % e["hp"]["dice"])
    else:
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
            errs.append("hp avg %d vs %s" % (e["hp"]["average"], e["hp"]["dice"]))
        if bonus != n * amod(ab["con"]):
            errs.append("hp bonus %+d vs %d x con mod %+d" % (bonus, n, amod(ab["con"])))
        if d != HIT_DIE.get(e["size"]):
            errs.append("hit die d%d vs size %s" % (d, e["size"]))
    pb = prof_for_cr(e["cr"])
    for k, val in e["saves"].items():
        a = k.lower()
        if a not in ab:
            errs.append("unknown save %r" % k)
        elif val not in (amod(ab[a]) + pb, amod(ab[a]) + 2 * pb):
            errs.append("save %s %+d vs mod %+d pb %d" % (a, val, amod(ab[a]), pb))
    for k, val in e["skills"].items():
        a = SKILL_ABIL.get(k.lower())
        if a is None:
            errs.append("unknown skill %r" % k)
        elif val not in (amod(ab[a]) + pb, amod(ab[a]) + 2 * pb):
            errs.append("skill %s %+d vs mod %+d pb %d" % (k.lower(), val, amod(ab[a]), pb))
    perc = {k.lower(): v for k, v in e["skills"].items()}.get("perception", amod(ab["wis"]))
    if 10 + perc != e["passivePerception"]:
        errs.append("passive Perception %d vs %d" % (e["passivePerception"], 10 + perc))
    sc = e.get("spellcasting")
    if sc:
        m = amod(ab[sc["ability"]])
        if sc.get("dc") is not None and sc["dc"] != 8 + pb + m:
            errs.append("spell DC %d vs 8+pb %d+%s mod %+d" % (sc["dc"], pb, sc["ability"], m))
        if sc.get("attackBonus") is not None and sc["attackBonus"] != pb + m:
            errs.append("spell attack %+d vs pb %d+%s mod %+d" % (sc["attackBonus"], pb, sc["ability"], m))
    return errs


def parse_attack_raw(raw):
    """Attack mechanics from a raw action slice: kind, to-hit, reach/range, damage dice/type (printed average checked)."""
    m = re.search(r"(Melee or Ranged|Melee|Ranged)\s+(Weapon|Spell)\s+Attack\s*:\s*([+-])\s*(\d+)\s*to\s*hit,?\s*"
                  r"(.*?)Hit\s*:\s*(.*)", raw, re.S)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    hdr, hit = " ".join(m.group(5).split()), " ".join(m.group(6).split())
    atk = {"kind": kind, "toHit": int(m.group(4)) * (-1 if m.group(3) == "-" else 1)}
    rm = re.search(r"reach (\d+) ft", hdr)
    if rm:
        atk["reach"] = "%s ft." % rm.group(1)
    gm = re.search(r"range (\d+)(?:/(\d+))? ft", hdr)
    if gm:
        atk["range"] = "%s/%s ft." % (gm.group(1), gm.group(2)) if gm.group(2) else "%s ft." % gm.group(1)
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0]
    first = re.split(r",\s*or\s", first, maxsplit=1)[0]  # "..., or 8 (1d10 + 3) slashing damage if used with two hands"
    # damage dealt only through a saving throw ("..., and the target must make a DC 11 Constitution saving throw, taking
    # 10 (3d6) poison damage on a failed save") is not hit damage: it stays in the rider (same rule as mm-4; Imp p77)
    first = re.split(r",?\s*(?:and\s+)?(?:the\s+target|each\s+creature|that\s+creature)\s+(?:must|makes)\b|\bsaving\s+throw\b", first, maxsplit=1)[0]
    dmg = []
    for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage", first):
        dmg.append({"dice": re.sub(r"\s+", "", dm.group(2)), "type": dm.group(3), "avg": int(dm.group(1))})
    if not dmg:  # flat damage, e.g. "Hit: 1 piercing damage"
        fm = re.match(r"\s*(\d+)\s+([a-z]+)\s+damage", first)
        if fm:
            dmg.append({"dice": fm.group(1), "type": fm.group(2), "avg": int(fm.group(1))})
    atk["damage"] = dmg
    vm = re.search(r",\s*or\s+\d+\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage\s+if\s+used\s+with\s+two\s+hands", hit)
    if vm:  # versatile weapon: the two-handed damage becomes the attack's rider text
        atk["_versatile"] = "or %s %s damage if used with two hands" % (re.sub(r"\s+", "", vm.group(1)), vm.group(2))
    atk["_hit"] = hit
    atk["_spell"] = m.group(2) == "Spell"
    return atk


def parse_save_raw(raw):
    m = re.search(r"DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw", raw)
    if not m:
        return None
    return {"ability": ABIL_FULL[m.group(2).lower()], "dc": int(m.group(1))}


def parse_name_paren(paren):
    m = re.search(r"(Recharge[s]? [^)]*|\d/Day[^)]*)", paren, re.I)
    if not m:
        return None
    r = m.group(1)
    dm = re.match(r"(\d)/Day", r, re.I)
    if dm:
        return "%s/day" % dm.group(1)
    rm = re.match(r"Recharge (\d(?:\s*-\s*\d)?)$", r.strip())
    if rm:  # engine convention: a recharge roll is stored as "5-6" / "6"
        return re.sub(r"\s+", "", rm.group(1))
    return r.replace("Recharges after a", "Recharge after a").strip()


SPELL_HEAD = re.compile(r"(At will|\d/day(?: each)?|Can\s?trips? \(at[ -]will\)|\d+(?:st|nd|rd|th) level \(\d+ slots?\))\s*:", re.I)


def parse_spells_raw(raw):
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
        if lab == "at will" or re.match(r"can\s?trips? \(at[ -]will\)", lab):
            out["atWill"] += names
        elif "/day" in lab:
            out["perDay"].setdefault(lab.split(" ")[0], []).extend(names)
        else:
            sm = re.match(r"(\d+)\w\w level \((\d+) slots?\)", lab)
            out["bySlotLevel"][sm.group(1)] = {"slots": int(sm.group(2)), "spells": names}
    return out


def compare_spells(parsed, spec):
    out = []
    norm = lambda l: [re.sub(r"[^a-z]", "", s.lower()) for s in l]  # letters only: the text layer splits words ("flam e")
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


def num_tokens(s):
    return set(re.findall(r"\d+", s))


def attack_text(atk, spell=False):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join("%s %s" % (d["dice"], d["type"]) for d in atk["damage"])
    t = "%s %s attack, %+d to hit, %s. Hit: %s damage." % (kind, "spell" if spell else "weapon", atk["toHit"],
                                                         " or ".join(w.rstrip(".") for w in where), dmg)
    if atk.get("extra", "").startswith("or "):
        t = t[:-1] + ", " + atk["extra"].rstrip(".") + "."
    elif atk.get("extra"):
        t += " " + atk["extra"][0].upper() + atk["extra"][1:].rstrip(".") + "."
    return t


SECTIONS = ("traits", "actions", "bonusActions", "reactions", "legendary")


def build_body(name, body, sm, e, anchors, accept, problems):
    """Traits/actions/reactions/legendary actions of entry `e` from its raw stat-block body text, following the authored
    spec `sm` (summaries file): each authored item name is located in order in `body`, its raw slice runs to the next
    name, mechanics (attack, save, recharge, legendary cost) are parsed from the slice, and the free text is the authored
    own-words text (attack text without authored text is generated from the mechanics plus the authored rider).
    Typo guard: every number in authored text must occur in the item's raw slice (or its opts "nums")."""
    pos, located = 0, []
    for sec in SECTIONS:
        for spec in sm.get(sec, []):
            anc = anchors.get("%s|%s" % (name, spec[0]), spec[0])
            mm = re.search(re.escape(anc).replace(r"\ ", r"\s+") + r"\s*(\([^)]*\))?\s*[.:]", body[pos:])
            if not mm:
                problems.append("%s: %s %r not found" % (name, sec, anc))
                continue
            located.append((sec, spec, pos + mm.start(), pos + mm.end(), mm.group(1) or ""))
            pos += mm.end()
    secs = {k: [] for k in SECTIONS}
    pb = prof_for_cr(e["cr"])
    for j, (sec, spec, st, ne, paren) in enumerate(located):
        end = located[j + 1][2] if j + 1 < len(located) else len(body)
        raw = re.split(r"\n\s*(?:LEGENDARY\s*ACTIONS|REACTIONS|ACTIONS|LAIR\s*ACTIONS|REGIONAL\s*EFFECTS)\s*\n", body[ne:end], flags=re.I)[0]
        raw = re.split(r"VARIANT\s*:", raw)[0]
        nm, txt = spec[0], spec[1]
        opts = spec[2] if len(spec) > 2 else {}
        a = {"name": opts.get("display", nm)}
        rec = opts.get("recharge") or parse_name_paren(paren)
        if rec:
            a["recharge"] = rec
        cost = re.search(r"Costs (\d) Actions", paren)
        if cost:
            a["cost"] = int(cost.group(1))
        atk = parse_attack_raw(raw) if sec != "traits" and not opts.get("noAttack") else None
        spell_atk = False
        if atk:
            atk.pop("_hit")
            spell_atk = atk.pop("_spell")
            versatile = atk.pop("_versatile", None)
            for d in atk["damage"]:
                av = d.pop("avg")
                if dice_avg(d["dice"]) != av and "_avg %s %d" % (nm, av) not in accept:
                    problems.append("%s %s: damage avg %d vs %s; accept as '_avg %s %d'" % (name, nm, av, d["dice"], nm, av))
            atk.update(opts.get("attack", {}))
            if not atk["damage"]:
                problems.append("%s %s: attack without damage" % (name, nm))
            if opts.get("extra") or versatile:
                atk["extra"] = opts.get("extra") or versatile
            a["attack"] = atk
            ok_hit = {pb + amod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
            if atk["toHit"] not in ok_hit and "_hit %s %+d" % (nm, atk["toHit"]) not in accept:
                problems.append("%s %s: to-hit %+d not PB+%s (%s); accept as '_hit %s %+d'" % (
                    name, nm, atk["toHit"], "any" if spell_atk else "STR/DEX", sorted(ok_hit), nm, atk["toHit"]))
            if atk["kind"] != "ranged" and not atk.get("reach") or atk["kind"] != "melee" and not atk.get("range"):
                problems.append("%s %s: %s attack lacks reach/range" % (name, nm, atk["kind"]))
        elif sec != "traits" and re.search(r"Weapon\s+Attack|Spell\s+Attack", raw) and not opts.get("noAttack"):
            problems.append("%s %s: attack text not parsed: %r" % (name, nm, " ".join(raw.split())[:140]))
        sv = parse_save_raw(raw) if sec != "traits" and not opts.get("noSave") else None
        if sv:
            if opts.get("saveEffect"):
                sv["effect"] = opts["saveEffect"]
            a["save"] = sv
            if sv["dc"] - 8 - pb not in {amod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, sv["dc"]) not in accept:
                problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, sv["dc"], nm, sv["dc"]))
        for dcm in re.finditer(r"DC\s*(\d+)", raw):  # every DC printed in the slice (escape DCs, trait saves)
            dc = int(dcm.group(1))
            if "escape DC" in raw[max(0, dcm.start() - 7):dcm.end()]:
                continue
            if re.match(r"\s*[A-Z][a-z]+\s*(?:\([A-Za-z ]+\)\s*)?check", raw[dcm.end():]):
                continue  # an ability check DC (e.g. "DC 20 Intelligence (Investigation) check"), not a save DC
            if dc - 8 - pb not in {amod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, dc) not in accept:
                problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, dc, nm, dc))
        for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)", raw):
            dice = re.sub(r"\s+", "", dm.group(2))
            if dice_avg(dice) != int(dm.group(1)) and "_avg %s %s" % (nm, dm.group(1)) not in accept:
                problems.append("%s %s: printed average %s vs %s; accept as '_avg %s %s'" % (name, nm, dm.group(1), dice, nm, dm.group(1)))
        if txt is None:
            if not atk:
                problems.append("%s %s: no text" % (name, nm))
                continue
            txt = attack_text(atk, spell_atk)
        a["text"] = txt
        bad = sorted(num_tokens(txt) - num_tokens(raw) - num_tokens(paren) - set(opts.get("nums", [])) - {"1"})
        if bad:
            problems.append("%s %s: text numbers %s not in raw slice %r" % (name, nm, bad, " ".join(raw.split())[:160]))
        if sv and str(sv["dc"]) not in num_tokens(txt):
            problems.append("%s %s: parsed DC %d not in text" % (name, nm, sv["dc"]))
        a["_raw"] = " ".join(raw.split())
        secs[sec].append(a)
    e["traits"] = [{"name": a["name"], "text": a["text"], "_raw": a["_raw"]} for a in secs["traits"]]
    e["actions"] = secs["actions"]
    e["bonusActions"] = secs["bonusActions"]
    e["reactions"] = secs["reactions"]
    if secs["legendary"]:
        lm = re.search(r"can\s+take\s+(\d)\s+legendary\s+actions", " ".join(body.split()))
        per = VERIFIED_LEGENDARY_COUNT.get(name) or (int(lm.group(1)) if lm else None)
        if per is None:
            problems.append("%s: legendary count not found; add it to VERIFIED_LEGENDARY_COUNT from the page image" % name)
            per = 0
        e["legendary"] = {"perRound": per, "actions": secs["legendary"]}
        if sm.get("legendaryIntro"):
            e["legendary"]["intro"] = sm["legendaryIntro"]
    elif "legendary" in e:
        del e["legendary"]
    sc_parsed = {}
    for a in secs["traits"]:
        if re.match(r"(Innate )?Spellcasting", a["name"]):
            for k2, v2 in (parse_spells_raw(a["_raw"]) or {}).items():
                if isinstance(v2, list):
                    sc_parsed.setdefault(k2, []).extend(v2)
                elif isinstance(v2, dict):
                    sc_parsed.setdefault(k2, {}).update(v2)
                elif a["name"].startswith("Spellcasting"):
                    sc_parsed[k2] = v2
                else:
                    sc_parsed.setdefault(k2, v2)
    if sm.get("spellcasting") or sc_parsed:
        if not sm.get("spellcasting"):
            problems.append("%s: spellcasting not authored; text layer gives %s" % (name, json.dumps(sc_parsed)))
        else:
            for d in compare_spells(sc_parsed, sm["spellcasting"]):
                if d not in sm.get("_spellAccept", []):
                    problems.append("%s: spells differ from text layer: %s" % (name, d))
            sc = json.loads(json.dumps(sm["spellcasting"]))
            for k in ("atWill", "perDay", "bySlotLevel"):
                sc.setdefault(k, [] if k == "atWill" else {})
            e["spellcasting"] = sc
    elif "spellcasting" in e:
        del e["spellcasting"]
    if sm.get("summary"):
        e["summary"] = sm["summary"]
    else:
        problems.append("%s: no summary" % name)
    if sm.get("environments"):
        e["environments"] = sm["environments"]


def build_lair(name, lair_raw, la, problems):
    """Authored lair actions / regional effects; numbers in the text must occur in the raw lair text."""
    rn = num_tokens(lair_raw)
    out = {"actions": [], "regionalEffects": []}
    for key in ("actions", "regionalEffects"):
        for item in la.get(key, []):
            bad = sorted(num_tokens(item[1]) - rn - {"1"})
            if bad:
                problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
            out[key].append({"name": item[0], "text": item[1]})
    return out


def strip_private(e):
    for sec in SECTIONS:
        items = e.get("legendary", {}).get("actions", []) if sec == "legendary" else e.get(sec, [])
        for a in items:
            a.pop("_raw", None)
    return e
# ==== end of shared code ====


def build_header(name, span, page):
    """Header fields (type line .. Challenge) and the raw body text after the Challenge line."""
    hspan = dehyphen(norm_xp_text(fix_dice_text(span)))
    head, _ = split_sections(hspan)
    e = {"name": name, "aliases": []}
    e.update(parse_header_block(head, name))
    e.update(header_lists(body_normalize(head)))
    if e["ac"].get("note"):
        e["ac"]["note"] = clean_ac_note(e["ac"]["note"])
    e["source"] = {"book": BOOK, "page": page}
    # body from the lightly cleaned span (no digit-joining dehyphen, which would turn "Recharge 5- 6" into 56)
    bspan = norm_section_headers(re.sub(r"([a-z])-\s+([a-z])", r"\1\2", norm_xp_text(span)))
    m = re.search(r"Challenge\s+(?:0|1/8|1/4|1/2|\d+)\s*\([\d,]+\s*XP\)", bspan)
    if not m:
        raise ValueError(f"{name}: no Challenge line in body text")
    return e, body_normalize(bspan[m.end():])


class _Accept:
    """PRINTED_AS_IS entries of one monster; remembers which were used so stale ones are reported."""
    def __init__(self, name):
        self.name, self.items, self.used = name, PRINTED_AS_IS.get(name, {}), set()

    def __contains__(self, k):
        if k in self.items:
            self.used.add(k)
            return True
        return False


def page_text(by, pnos):
    return body_normalize("\n".join(clean(b["text"]) for p in pnos for b in by[p]["blocks"]))


def main():
    check = os.environ.get("CHECK") == "1"
    only = os.environ.get("ONLY")
    allp = pages(BOOK)
    by = {p["page"]: p for p in allp}
    cols = {n: col_texts(by[n]) for n in range(176, 261)}
    S = load_summaries(UNIT)
    monsters, anchors, lairs = S.get("monsters", {}), S.get("anchors", {}), S.get("lairs", {})
    entries, problems, accepts = [], [], []
    for name, page, col, marker in SPANS:
        if only and name not in only.split(","):
            continue
        L, R = cols[page]
        span = (L + "\n" + R) if col == "F" else (L if col == "L" else R)
        if marker:
            idx = span.find(marker)
            if idx < 0:
                raise ValueError(f"marker {marker!r} not found on p{page}")
            span = span[idx:]
        if name in CUT_AT:
            idx = span.find(CUT_AT[name])
            if idx < 0:
                raise ValueError(f"cut marker {CUT_AT[name]!r} missing for {name}")
            span = span[:idx]
        try:
            e, body = build_header(name, span, page)
        except ValueError as ex:
            problems.append(f"PARSE FAIL {name}: {ex}")
            continue
        for k, v in VERIFIED_FIXES.get(name, {}).items():
            e[k] = v
        acc = _Accept(name)
        accepts.append(acc)
        problems += [f"{name}: {x}" for x in check_header(e) if x not in acc]
        sm = monsters.get(name)
        if sm is None:
            problems.append(f"{name}: no summaries entry")
            if check:
                e["_body"] = body
                entries.append(e)
            continue
        build_body(name, body, sm, e, anchors, acc, problems)
        problems += [f"{name}: {x}" for x in check_header(e) if x.startswith("spell ") and x not in acc]
        if name in LAIR_PAGES:
            if name not in lairs:
                problems.append(f"{name}: lair not authored")
            else:
                e["lair"] = build_lair(name, page_text(by, LAIR_PAGES[name]), lairs[name], problems)
        if check:
            e["_body"] = body
        entries.append(e)
    if not only:
        entries += build_variants(entries, S, problems, by, accepts)
    for acc in accepts:
        for k in sorted(set(acc.items) - acc.used):
            problems.append(f"{acc.name}: PRINTED_AS_IS entry {k!r} no longer needed")
    expected = [n for n, _, _, _ in SPANS] + list(S.get("variants", {}))
    for p in problems:
        print("PROBLEM", p)
    ac_lines = sum(len(re.findall(r"Armor\s*Class", "\n".join(b["text"] for b in by[n]["blocks"]))) for n in range(176, 261))
    print(f"entries={len(entries)} expected={len(expected)} 'Armor Class' occurrences pp176-260={ac_lines} problems={len(problems)}")
    if check:
        json.dump(entries, open(os.environ.get("CHECK_OUT", "/tmp/mm3_check.json"), "w"), indent=1)
        return
    if problems:
        raise SystemExit(f"{len(problems)} problems; not writing")
    write_unit("monsters", UNIT, [BOOK], expected, [strip_private(e) for e in entries])


def build_variants(entries, S, problems, by, accepts):
    """Entries the book prints as a variant sidebar of another stat block (summaries "variants"): the base entry is
    cloned, header fields in "set" replace the base values (read from the sidebar on "page"), and traits/actions are
    dropped or added. Numbers in added text must occur on the variant's page."""
    out = []
    by_name = {e["name"]: e for e in entries}
    for vname, v in S.get("variants", {}).items():
        base = by_name.get(v["of"])
        if base is None:
            problems.append(f"variant {vname}: base {v['of']} missing")
            continue
        raw = page_text(by, [v["page"]])
        ve = json.loads(json.dumps(base))
        ve["name"], ve["aliases"] = vname, v.get("aliases", [])
        ve["source"] = {"book": BOOK, "page": v["page"]}
        for k, val in v.get("set", {}).items():
            ve[k] = val
        for sec in ("traits", "actions"):
            drop = set(v.get("drop" + sec.title(), []))
            missing = drop - {t["name"] for t in ve[sec]}
            if missing:
                problems.append(f"variant {vname}: no {sec} {sorted(missing)} to drop")
            ve[sec] = [t for t in ve[sec] if t["name"] not in drop]
            for item in v.get("add" + sec.title(), []):
                nm, txt = item[0], item[1]
                opts = item[2] if len(item) > 2 else {}
                bad = sorted(num_tokens(txt) - num_tokens(raw) - set(opts.get("nums", [])) - {"1"})
                if bad:
                    problems.append(f"variant {vname} {nm}: numbers {bad} not on p{v['page']}")
                a = {"name": nm, "text": txt}
                for k in ("attack", "save", "recharge"):
                    if k in opts:
                        a[k] = opts[k]
                ve[sec].append(a if sec == "actions" else {"name": nm, "text": txt})
        acc = _Accept(vname)
        accepts.append(acc)
        problems.extend(f"variant {vname}: {x}" for x in check_header(ve) if x not in acc)
        out.append(ve)
    return out



if __name__ == "__main__":
    main()
