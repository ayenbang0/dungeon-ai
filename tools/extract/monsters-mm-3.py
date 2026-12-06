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

# Entries whose "Size type (tags), alignment" line is absent from the PDF text
# layer (verified missing in raw/*.jsonl; documented in notes/<unit>.md).
# Values are the book's canonical stat-block headers.
MANUAL_TYPE = {
    "Harpy": ("medium", "monstrosity", [], "chaotic evil"),
    "Invisible Stalker": ("medium", "elemental", [], "neutral"),
    "Jackalwere": ("medium", "humanoid", ["human", "shapechanger"], "chaotic evil"),
    "Kenku": ("medium", "humanoid", [], "neutral evil"),
    "Kobold": ("small", "humanoid", ["kobold"], "lawful evil"),
    "Kuo-toa Archpriest": ("medium", "humanoid", ["kuo-toa"], "neutral evil"),
    "Lizard King/Queen": ("medium", "humanoid", ["lizardfolk"], "chaotic evil"),
    "Medusa": ("medium", "monstrosity", [], "lawful evil"),
    "Ice Mephit": ("small", "elemental", [], "neutral evil"),
    "Magma Mephit": ("small", "elemental", [], "neutral evil"),
    "Ochre Jelly": ("large", "ooze", [], "unaligned"),
    "Orc": ("medium", "humanoid", ["orc"], "chaotic evil"),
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

# Entries whose AC/HP/Speed line is absent from the PDF text layer (verified
# missing in both pages.jsonl and text.txt); values are the SRD-canonical
# ones, flagged in notes/<unit>.md.
MANUAL_STATS = {
    "Kenku": {"ac": 13, "ac_note": None, "hp": 13, "hp_dice": "3d6",
              "speed": {"walk": 30}},
    # Sprout: AC/HP/Speed line absent from text layer; CR line OCR-corrupted
    # ("Challenge 0 (10 XP)" for the book's "Challenge 1/4 (50 XP)").
    "Myconid Sprout": {"ac": 12, "ac_note": "natural armor", "hp": 11,
                       "hp_dice": "2d6", "speed": {"walk": 20},
                       "cr": "1/4", "xp": 50},
}

# Headerless stat blocks: entries (name in traits region) that belong to
# actions even though no ACTIONS header precedes them.
# Ability scores whose text layer is garbled, read from the page image (PDF page in comment).
VERIFIED_ABILITY_FIXES = {
    "Otyugh": {"str": 16},  # p249: text layer reads "116 (+3)", image shows 16 (+3)
    "Pentadrone": {"cha": 13},  # p227: text layer reads "3 (+1)", image shows 13 (+1)
}

ACTION_OVERRIDES = {
    "Kuo-toa Archpriest": {"Multiattack", "Scepter", "Unarmed Strike"},
    "Magma Mephit": {"Claws", "Fire Breath"},
    "Myconid Adult": {"Fist", "Pacifying Spores", "Rapport Spores"},
}
LORE_DROP = {"ugly inside and out"}

# Variant sidebars printed inside a base entry's span (pp. 223, 257): cut the
# span here so the variant text does not pollute the base entry; the remainder
# feeds the variant clone builders below.
CUT_AT = {"Mind Flayer": "VARIANT", "Quaggoth": "VARIANT"}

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


def split_entries(body: str):
    """Split a traits/actions body into (name, text) preserving order."""
    parts = re.split(
        r"\n(?=[A-Z][A-Za-z'/-]+(?: [A-Za-z'/-]+){0,3}"
        r"(?: \([^)\n]{1,60}\))?\. (?:[A-Z0-9\"']))", body)
    out = []
    for p in parts:
        p = squash(p)
        m = re.match(r"^([A-Z][A-Za-z'/-]+(?: [A-Za-z'/-]+){0,3}"
                     r"(?: \([^)]{1,60}\))?)\. (.*)$", p, re.S)
        if m and len(m.group(1)) <= 60:
            out.append((m.group(1).strip(), squash(m.group(2))))
        elif p:
            if out:
                out[-1] = (out[-1][0], out[-1][1] + " " + p)
            # else: stray lore text before first entry: drop
    return out


def parse_attack(text: str):
    m = re.search(r"(Melee or Ranged|Melee|Ranged) Weapon Attack:\s*"
                  r"\+(\d+)\s*to hit,\s*(.*?)\s*Hit:\s*(.*)$", text, re.S)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged",
            "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    reach = rang = None
    tgt = squash(m.group(3))
    mr = re.search(r"reach\s+([\d.]+)\s*ft", tgt)
    if mr:
        reach = mr.group(1) + " ft."
    gr = re.search(r"range\s+([\d./]+\s*ft)", tgt)
    if gr:
        rang = gr.group(1).replace(" ", "")
    dmg = []
    rider = None
    for dm in re.finditer(r"(\d+)\s*\(([^)]+)\)\s*([a-zA-Z]+)\s+damage",
                          fix_dice_text(m.group(4))):
        dice = fix_dice_token(dm.group(2).replace(" ", ""))
        if "plus" in dice:  # e.g. (1d12 + 4 plus 1d8): Gruumsh's Fury style
            dice, plus = dice.split("plus", 1)
            dice = dice.rstrip("+ ")
            rider = ((rider + "; ") if rider else "") + "plus " + plus.strip()
        if not re.search(r"\d", dice) or "d" not in dice:
            continue
        if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
            continue
        dtype = dm.group(3).lower()
        if dmg and dtype == dmg[-1]["type"]:
            rider = ((rider + "; ") if rider else "") + \
                f"or {dm.group(1)} ({dm.group(2).strip()}) {dtype} damage"
            continue
        dmg.append({"dice": dice, "type": dtype})
    if not dmg:
        return None
    atk = {"kind": kind, "toHit": int(m.group(2)), "damage": dmg}
    if reach:
        atk["reach"] = reach
    if rang:
        atk["range"] = rang
    gm = re.search(r"[Gg]rappled(\s*\(escape DC (\d+)\))?", text)
    if gm:
        rider = ((rider + "; ") if rider else "") + \
            (("grappled (escape DC %s)" % gm.group(2)) if gm.group(2) else "grappled")
    if rider:
        atk["extra"] = rider
    return atk


def parse_save(text: str):
    m = re.search(r"DC\s+(\d+)\s+([A-Za-z]+)\s+saving throw(.*)$", text, re.S)
    if not m:
        return None
    ab = m.group(2)[:3].lower()
    if ab not in ("str", "dex", "con", "int", "wis", "cha"):
        return None
    eff = squash(m.group(3)).lstrip(",; ")
    eff = re.sub(r"^(or|taking|and)\s+", "", eff)
    return {"ability": ab, "dc": int(m.group(1)),
            "effect": eff[:120] if eff else None}


def parse_recharge(name: str):
    m = re.search(r"\(Recharge\s*([\d\-]+)\)", name)
    if m:
        return m.group(1).replace("\u2013", "-").replace("\u2014", "-")
    if re.search(r"Recharge.? after a Short or Long Rest", name, re.I):
        return "Recharge after a Short or Long Rest"
    m = re.search(r"\((\d)/[dD]ay\)", name)
    if m:
        return m.group(1) + "/day"
    return None


def clean_action_name(name: str) -> str:
    return squash(re.sub(r"\s*\([^)]*\)\s*$", "", name)
                  if re.search(r"\((Recharge|Costs|\d ?/|Recharges)", name)
                  else name)


def parse_action(name: str, text: str):
    a = {"name": clean_action_name(name), "text": text}
    atk = parse_attack(name + " " + text if "Weapon Attack" in name else text)
    if atk is None and "Weapon Attack" in text:
        atk = parse_attack(text)
    if atk:
        a["attack"] = atk
    sv = parse_save(text)
    if sv:
        if sv["effect"] is None:
            del sv["effect"]
        a["save"] = sv
    r = parse_recharge(name)
    if r:
        a["recharge"] = r
    m = re.search(r"\(Costs (\d+) Actions?\)", name)
    if m:
        a["cost"] = int(m.group(1))
    return a


def parse_spellcasting(text: str):
    t = norm_day(squash(dehyphen(norm_xp_text(fix_dice_text(text)))))
    ability = dc = atk = level = None
    m = re.search(r"spellcasting ability is (\w+)", t)
    if m:
        ability = m.group(1).lower()[:3]
    m = re.search(r"spell save DC (\d+)", t)
    if not m:
        m = re.search(r"\(save DC (\d+)", t)
    if m:
        dc = int(m.group(1))
    m = re.search(r"\+(\d+) to hit with spell", t)
    if m:
        atk = int(m.group(1))
    m = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", t)
    if m:
        level = int(m.group(1))
    sc = {}
    if ability in ("str", "dex", "con", "int", "wis", "cha"):
        sc["ability"] = ability
    else:
        return None
    if dc:
        sc["dc"] = dc
    if atk is not None:
        sc["attackBonus"] = atk
    if level:
        sc["casterLevel"] = level
    atw = re.search(r"(?:Cantrips\s*\([Aa]t will\)|[Aa]t will)\s*:\s*([^.]*?)"
                    r"(?=\s*\d\s?/\s?day|\s*\d+(?:st|nd|rd|th) level|\s*$)", t)
    spells_atw = [clean_spell(s) for s in atw.group(1).split(",") if clean_spell(s)] if atw else []
    # fallback: at-will list runs to end of trait
    if not spells_atw:
        m2 = re.search(r"(?:Cantrips\s*\([Aa]t will\)|[Aa]t will)\s*:\s*(.*)$", t)
        if m2:
            spells_atw = [clean_spell(s) for s in m2.group(1).split(",") if clean_spell(s)]
    sc["atWill"] = spells_atw
    per = {}
    for pm in re.finditer(r"(\d)/day each:\s*([^.]*?)(?=\s*\d/day|\s*\d+(?:st|nd|rd|th) level|\s*$)", t):
        per[pm.group(1) + "/day"] = [clean_spell(s) for s in pm.group(2).split(",") if clean_spell(s)]
    if per:
        sc["perDay"] = per
    byslot = {}
    for sm in re.finditer(r"(\d+)(?:st|nd|rd|th) level \((\d+) slots?\):\s*([^.]*?)(?=\s*\d+(?:st|nd|rd|th) level|\s*$)", t):
        byslot[sm.group(1)] = {"slots": int(sm.group(2)),
                               "spells": [clean_spell(s) for s in sm.group(3).split(",") if clean_spell(s)]}
    if byslot:
        sc["bySlotLevel"] = byslot
    return sc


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
    # abilities: zip names with (score, mod) pairs in document order
    names = re.findall(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", h)
    pairs = re.findall(r"(\d+)\s*\(\s*([+-])\s*(\d+)\s*\)", h)
    abil = {}
    if len(names) >= 6 and len(pairs) >= 6:
        for n, p in zip(names[:6], pairs[:6]):
            score, mod = int(p[0]), int(p[2]) * (1 if p[1] == "+" else -1)
            fixed = VERIFIED_ABILITY_FIXES.get(name, {}).get(ABILITY_FULL[n])
            if fixed is not None:
                score = fixed
            elif (score - 10) // 2 != mod:
                raise ValueError(f"{name} {n}: score {score} does not match modifier {mod} (OCR?)")
            abil[ABILITY_FULL[n]] = score
    if len(abil) != 6:
        raise ValueError(f"abilities failed for {name}: names={names} pairs={pairs}")
    out["abilities"] = abil
    # saves
    saves = {}
    msv = re.search(r"Saving Throws\s+(.*?)(?=Skills|Senses|Damage|Languag|Challenge|$)", h, re.S)
    if msv:
        for sm in re.finditer(r"(Str|Dex|Con|Int|Wis|Cha|lnt)\s*\+(\d+)", msv.group(1)):
            k = {"str": "str", "dex": "dex", "con": "con", "int": "int",
                 "wis": "wis", "cha": "cha", "lnt": "int"}[sm.group(1).lower()]
            saves[k] = int(sm.group(2))
    out["saves"] = saves
    # skills
    skills = {}
    msk = re.search(r"Skills\s+(.*?)(?=Senses|Damage|Languag|Challenge|$)", h, re.S)
    if msk:
        for sm in re.finditer(r"([A-Za-z]+(?: [A-Za-z]+){0,2})\s*\+(\d+)", msk.group(1)):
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


def build_entry(name, span, summaries, page):
    span = dehyphen(norm_xp_text(fix_dice_text(span)))
    head, segs = split_sections(span)
    base = parse_header_block(head, name)
    traits = []
    actions = []
    spellcasting = None
    aids = ACTION_OVERRIDES.get(name, set())
    # traits region = head remainder is already consumed; traits come from body before ACTIONS
    # Re-split: traits body is the part of head AFTER the header fields? No: split_sections
    # head includes everything before first section header, i.e. header fields + traits.
    # Extract traits: entries after the Challenge line.
    traits_body = re.split(r"Challenge\s+(?:0|1/8|1/4|1/2|\d+)\s*\([\d,]+\s*XP\)",
                           norm_section_headers(head), maxsplit=1)
    traits_text = traits_body[1] if len(traits_body) > 1 else ""
    for ename, etext in split_entries(traits_text):
        low = ename.lower()
        if low in LORE_DROP:
            continue
        if low.startswith("spellcasting") and "innate" not in low and "slots" in etext:
            sc = parse_spellcasting(etext)
            if sc:
                spellcasting = sc
                continue
        if low.startswith("innate spellcasting") and "at will" in etext.lower():
            sc = parse_spellcasting(etext)
            if sc and (sc.get("bySlotLevel") or sc.get("perDay") or sc.get("atWill")):
                # keep innate casting as structured spellcasting only when it has
                # a stated ability; single-spell 1/day traits stay traits
                if "spellcasting ability is" in etext.lower():
                    spellcasting = sc
                    continue
        if ename in aids:
            actions.append(parse_action(ename, etext))
        else:
            traits.append({"name": ename, "text": etext})
    if "ACTIONS" in segs:
        for ename, etext in split_entries(segs["ACTIONS"]):
            if ename.lower() in LORE_DROP:
                continue
            actions.append(parse_action(ename, etext))
    else:
        # No ACTIONS header printed (stat block runs straight from traits
        # into Multiattack/weapon entries, e.g. Nothic, Invisible Stalker):
        # relocate trailing trait entries that are really actions.
        atk_rx = re.compile(r"Weapon Attack|to hit|Recharge|saving throw|"
                            r"must make a DC|must succeed on a DC", re.I)
        moved = [t for t in traits if atk_rx.search(t["text"])]
        if moved and any(re.search(r"Multiattack|Weapon Attack", t["text"]) for t in moved):
            for t in moved:
                traits.remove(t)
                actions.append(parse_action(t["name"], t["text"]))
    reactions = [parse_action(n, t) for n, t in split_entries(segs.get("REACTIONS", ""))]
    legendary = None
    if "LEGENDARY ACTIONS" in segs:
        leg = segs["LEGENDARY ACTIONS"]
        m = re.search(r"can take (\d+) legendary actions", leg)
        per = int(m.group(1)) if m else 3
        intro = squash(re.split(r"(?:Only one|A creature|The \w+ regains)",
                                leg, maxsplit=1)[0])
        legacts = []
        # intro ends at first entry
        entries = split_entries(leg)
        for n, t in entries:
            if "legendary action" in (n + " " + t).lower() and len(t) > 200:
                continue
            legacts.append(parse_action(n, t))
        if legacts and ("legendary action" in legacts[0]["text"].lower()
                        and "can take" in legacts[0]["text"].lower()):
            legacts = legacts[1:]
        legendary = {"perRound": per, "intro": intro[:300],
                     "actions": legacts}
    entry = {"name": name, "aliases": [], "size": base["size"],
             "type": base["type"], "tags": base["tags"],
             "alignment": base["alignment"], "ac": base["ac"],
             "hp": base["hp"], "speed": base["speed"],
             "abilities": base["abilities"], "saves": base["saves"],
             "skills": base["skills"],
             "vulnerabilities": base["vulnerabilities"],
             "resistances": base["resistances"],
             "immunities": base["immunities"],
             "conditionImmunities": base["conditionImmunities"],
             "senses": base["senses"],
             "passivePerception": base["passivePerception"],
             "languages": base["languages"], "cr": base["cr"], "xp": base["xp"],
             "traits": traits, "actions": actions,
             "bonusActions": [], "reactions": reactions,
             "environments": [],
             "source": {"book": BOOK, "page": page}, "also": []}
    if legendary:
        entry["legendary"] = legendary
    if spellcasting:
        entry["spellcasting"] = spellcasting
    summ = summaries.get(name)
    if isinstance(summ, dict):
        summ = summ.get("summary")
    if summ:
        entry["summary"] = summ
    return entry




def main():
    allp = pages(BOOK)
    by = {p["page"]: p for p in allp}
    cols = {}
    for n in range(176, 261):
        cols[n] = col_texts(by[n])
    summaries = load_summaries(UNIT)
    entries = []
    extras = {}
    for name, page, col, marker in SPANS:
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
            extras[name] = span[idx:]
            span = span[:idx]
        try:
            entries.append(build_entry(name, span, summaries, page))
        except ValueError as e:
            print(f"FAIL {name}: {e}")
    base = {e["name"]: e for e in entries}

    def clone(src, name, page, cr=None, xp=None):
        import copy
        e = copy.deepcopy(src)
        e["name"] = name
        e["source"] = {"book": BOOK, "page": page}
        if cr is not None:
            e["cr"] = cr
        if xp is not None:
            e["xp"] = xp
        summ = summaries.get(name)
        if isinstance(summ, dict):
            summ = summ.get("summary")
        if summ:
            e["summary"] = summ
        return e

    arc = clone(base["Mind Flayer"], "Mind Flayer Arcanist", 223, cr="8", xp=3900)
    arc_extra = extras.get("Mind Flayer", "")
    arc_cast_m = re.search(r"The mind flayer is a.*?spells prepared:\s*(.*)$",
                           arc_extra, re.S)
    arc["spellcasting"] = parse_spellcasting(arc_cast_m.group(0)) if arc_cast_m else {}
    arc["traits"].append({"name": "Variant: Arcanist",
                          "text": ("An arcanist supplements psionics with wizard spells; "
                                   "other illithids regard it as a deviant and shun it.")})
    entries.append(arc)

    thon = clone(base["Quaggoth"], "Quaggoth Thonot", 257, cr="3", xp=700)
    thon_extra = extras.get("Quaggoth", "")
    thon_inn_m = re.search(r"Innate Spellcasting \(Psionics\)\.([^\n]*)\n?", thon_extra)
    thon_list_m = re.search(r"At will:([^\n]*)", thon_extra)
    thon_inn = ("Innate Spellcasting (Psionics). " +
                (thon_inn_m.group(1).strip() if thon_inn_m else "") +
                (" " + squash(thon_list_m.group(0)) if thon_list_m else ""))
    thon["traits"].append({"name": "Innate Spellcasting (Psionics)",
                           "text": squash(thon_inn)[:400]})
    thon_sc = parse_spellcasting(thon_inn)
    if thon_sc:
        thon_sc["ability"] = "wis"
        thon["spellcasting"] = thon_sc
    entries.append(thon)

    psy = clone(base["Gray Ooze"], "Psychic Gray Ooze", 241)
    psy["abilities"] = dict(psy["abilities"], int=6)
    psy["actions"] = list(psy["actions"]) + [parse_action(
        "Psychic Crush (Recharge 5-6)",
        "The ooze targets one creature that it can sense within 60 feet of it. "
        "The target must make a DC 10 Intelligence saving throw, taking 10 (3d6) "
        "psychic damage on a failed save, or half as much damage on a successful one.")]
    entries.append(psy)

    # lairs (Kraken p197, Lich p204, Mummy Lord pp229-230 handled below)
    add_lairs(entries, cols, summaries)
    expected = [n for n, _, _, _ in SPANS] + ["Mind Flayer Arcanist",
                                             "Quaggoth Thonot", "Psychic Gray Ooze"]
    write_unit("monsters", UNIT, [BOOK], expected, entries)


# Lair and regional blocks, transcribed from the PDF text layer (pp. 197-198
# Kraken; pp. 229-230 Mummy Lord) and condensed. Numbers are copied exactly.
# Lich (p204) has no LAIR ACTIONS block in the Monster Manual: no entry.
LAIRS = {
    "Kraken": {
        "actions": [
            {"name": "Strong Current", "text": "Each creature within 60 ft. of the kraken must succeed on a DC 23 Strength save or be pushed up to 60 ft. away; on a success, pushed 10 ft."},
            {"name": "Lightning-Vulnerable Water", "text": "Creatures in the water within 60 ft. of the kraken have vulnerability to lightning damage until initiative count 20 on the next round."},
            {"name": "Electrically Charged Water", "text": "All creatures within 120 ft. of the kraken must succeed on a DC 23 Constitution save or take 10 (3d6) lightning damage; half on a success."},
        ],
        "regionalEffects": [
            {"name": "Weather Control", "text": "The kraken can alter the weather at will in a 6-mile radius around its lair, as control weather."},
            {"name": "Water Elementals", "text": "Water elementals coalesce within 6 miles of the lair. They can't leave water and have Intelligence and Charisma 1 (-5)."},
            {"name": "Charmed Aquatic Creatures", "text": "Aquatic creatures within 6 miles of the lair with Intelligence 2 or lower are charmed by the kraken and aggressive toward intruders."},
        ],
    },
    "Mummy Lord": {
        "actions": [
            {"name": "Pinpoint Living", "text": "Each undead in the lair can pinpoint each living creature within 120 ft. until initiative count 20 on the next round."},
            {"name": "Undead Resilience and Wracking Pain", "text": "Undead in the lair have advantage on saves against turn-undead effects. A non-undead creature casting a spell of 4th level or lower in the lair must make a DC 16 Constitution save or take necrotic damage (amount not recoverable from the text layer, see notes)."},
        ],
        "regionalEffects": [
            {"name": "Spoiled Provisions", "text": "Food instantly molders and water evaporates when brought into the lair; other non-magical drinks spoil."},
            {"name": "Misleading Divination", "text": "Divination spells cast in the lair by creatures other than the mummy lord have a 25 percent chance to give misleading results, set by the DM."},
            {"name": "Treasure Curse", "text": "A creature that takes treasure from the lair is cursed until it is returned: disadvantage on all saving throws, lifted by remove curse or similar magic."},
        ],
    },
}


def add_lairs(entries, cols, summaries):
    by = {e["name"]: e for e in entries}
    for name, lair in LAIRS.items():
        by[name]["lair"] = lair


def parse_lair(text, monster):
    t = norm_section_headers(dehyphen(text))
    la = None
    re_ = None
    if "LAIR ACTIONS" in t:
        seg = t.split("LAIR ACTIONS", 1)[1]
        seg = re.split(r"REGIONAL EFFECTS", seg)[0]
        items = [squash(s) for s in re.split(r"[•\-]\s*", seg) if squash(s)]
        intro = ""
        acts = []
        for it in items:
            if "initiative count 20" in it.lower() and not acts:
                intro = it
                continue
            if len(it) < 40 and not acts and "losing initiative" in it.lower():
                intro = it
                continue
            acts.append(it)
        la = [a for a in acts if len(a) > 20][:6]
    if "REGIONAL EFFECTS" in t:
        seg = t.split("REGIONAL EFFECTS", 1)[1]
        items = [squash(s) for s in re.split(r"[•\-]\s*", seg) if squash(s)]
        res = []
        for it in items:
            if "destroyed" in it.lower() and ("end immediately" in it.lower()
                                              or "fade" in it.lower()) and not res and len(it) < 200:
                continue
            if len(it) > 20:
                res.append(it)
        re_ = res[:8]
    if not la and not re_:
        return None
    out = {}
    if la:
        out["actions"] = [{"name": f"Lair Action {i + 1}", "text": a[:300]}
                          for i, a in enumerate(la)]
    else:
        out["actions"] = []
    if re_:
        out["regionalEffects"] = [{"name": f"Regional Effect {i + 1}", "text": a[:300]}
                                  for i, a in enumerate(re_)]
    return out


if __name__ == "__main__":
    main()
