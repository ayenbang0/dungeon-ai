"""Extractor for unit monsters-mm-1 (Monster Manual, stat blocks starting on PDF pp 1-90).

Reads raw/monster-manual via tools.extract.common, segments stat blocks on
'Armor Class' anchors, parses mechanics with regexes, overlays author-condensed
prose from summaries/monsters-mm-1.json, and writes data/monsters/monsters-mm-1.json.

Name assignment is deterministic: each anchor is identified by (page, hpAverage),
which is unique across the 75 blocks in range (see HP_KEY).
"""
import difflib
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries

BOOK = "monster-manual"
UNIT = "monsters-mm-1"
CATEGORY = "monsters"
FIRST, LAST = 13, 90

# (pdf page of the 'Armor Class' line, hp average) -> monster name.
# hpAverage is unique per page in this range; verified against the raw dump.
HP_KEY = {
    (13, 13): "Aarakocra",
    (14, 135): "Aboleth",
    (17, 136): "Deva",
    (18, 200): "Planetar",
    (19, 243): "Solar",
    (20, 33): "Animated Armor",
    (21, 17): "Flying Sword",
    (21, 33): "Rug of Smothering",
    (22, 39): "Ankheg",
    (23, 39): "Azer",
    (24, 58): "Banshee",
    (25, 52): "Basilisk",
    (26, 168): "Behir",
    (29, 180): "Beholder",
    (30, 187): "Death Tyrant",
    (31, 39): "Spectator",
    (33, 11): "Needle Blight",
    (33, 4): "Twig Blight",
    (33, 26): "Vine Blight",
    (34, 27): "Bugbear",
    (34, 65): "Bugbear Chief",
    (35, 94): "Bulette",
    (36, 11): "Bullywug",
    (37, 82): "Cambion",
    (38, 51): "Carrion Crawler",
    (39, 45): "Centaur",
    (40, 114): "Chimera",
    (41, 93): "Chuul",
    (42, 78): "Cloaker",
    (43, 27): "Cockatrice",
    (44, 97): "Couatl",
    (45, 2): "Crawling Claw",
    (46, 138): "Cyclops",
    (47, 22): "Darkmantle",
    (48, 180): "Death Knight",
    (49, 80): "Demilich",
    (56, 262): "Balor",
    (57, 68): "Barlgura",
    (58, 84): "Chasme",
    (58, 18): "Dretch",
    (59, 157): "Glabrezu",
    (60, 310): "Goristro",
    (61, 136): "Hezrou",
    (61, 9): "Manes",
    (62, 189): "Marilith",
    (63, 184): "Nalfeshnee",
    (64, 7): "Quasit",
    (65, 66): "Shadow Demon",
    (65, 104): "Vrock",
    (66, 136): "Yochlol",
    (71, 110): "Barbed Devil",
    (71, 52): "Bearded Devil",
    (72, 142): "Bone Devil",
    (73, 85): "Chain Devil",
    (74, 153): "Erinyes",
    (75, 178): "Horned Devil",
    (76, 180): "Ice Devil",
    (77, 10): "Imp",
    (77, 13): "Lemure",
    (78, 300): "Pit Fiend",
    (79, 22): "Spined Devil",
    (80, 51): "Allosaurus",
    (80, 68): "Ankylosaurus",
    (81, 68): "Plesiosaurus",
    (81, 13): "Pteranodon",
    (81, 95): "Triceratops",
    (81, 136): "Tyrannosaurus Rex",
    (82, 85): "Displacer Beast",
    (83, 52): "Doppelganger",
    (85, 225): "Adult Blue Dracolich",
    (86, 178): "Young Red Shadow Dragon",
    (88, 367): "Ancient Black Dragon",
    (89, 195): "Adult Black Dragon",
    (89, 127): "Young Black Dragon",
    (89, 33): "Black Dragon Wyrmling",
}

# Stat-block lines missing from the text layer (verified absent); flagged in notes.
PATCH_SIZE = {
    "Azer": ("medium", "elemental", [], "lawful neutral"),
    "Flying Sword": ("small", "construct", [], "unaligned"),
    "Cambion": ("medium", "fiend", [], "lawful evil"),
    "Carrion Crawler": ("large", "monstrosity", [], "unaligned"),
    "Rug of Smothering": ("large", "construct", [], "unaligned"),
    "Manes": ("small", "fiend", ["demon"], "chaotic evil"),
    "Glabrezu": ("huge", "fiend", ["demon"], "chaotic evil"),
}
PATCH_ABIL = {
    "Azer": {"str": 17},
    "Chimera": {"int": 3, "wis": 14},
    "Adult Black Dragon": {"int": 14, "wis": 13, "cha": 17},
    "Lemure": {"str": 10},
}

KNOWN_TYPES = ["aberration", "beast", "celestial", "construct", "dragon", "elemental",
               "fey", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead"]

OCR_FIXES = [
    (r"fro m\b", "from"), (r"\bAu ran\b", "Auran"), (r"\blgnan\b", "Ignan"),
    (r"\bohaotic\b", "chaotic"), (r"r;1atural", "natural"), (r"1;1atural", "natural"),
    (r"\bfium'anoid\b", "humanoid"),
]


def clean(s):
    s = s.replace("­", "").replace("ﬁ", "fi").replace("ﬂ", "fl")
    s = s.replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')
    s = s.replace("−", "-").replace("–", "-").replace("—", "-")
    for pat, rep in OCR_FIXES:
        s = re.sub(pat, rep, s)
    s = re.sub(r"[ \t]+", " ", s)
    if s.strip() in ("~0", "~O", "~Q"):
        return "ACTIONS"
    return s


AC_RE = re.compile(r"a\s*r\s*m\s*o\s*\.?\s*r?\s*class", re.I)

NUM_FIX = str.maketrans({"l": "1", "I": "1", "S": "5", "s": "5", "O": "0", "o": "0",
                         "J": "/", "j": "/", "f": "/"})


def fix_num(s):
    return s.translate(NUM_FIX)


STAT_MIN, STAT_MAX = 6.0, 8.95  # stat-block font sizes; lore is 9.0+, marginalia below 6.0


SIDEBAR_STOP_RE = re.compile(r"^(?:[A-Z0-9'&.,-]{2,}\s+){3,}")


def stream_blocks(uppers=()):
    upper_set = set(uppers)
    out = []
    for p in pages(BOOK):
        if not (FIRST <= p["page"] <= LAST):
            continue
        for b in page_blocks_reading_order(p, 2):
            t = clean(b["text"]).strip()
            if not t:
                continue
            s = round(b["size"], 2)
            if STAT_MIN <= s <= STAT_MAX:
                out.append((p["page"], s, t))
            elif LAIR_OWNER_RE.search(t.upper()) or t.split("\n")[0].strip().upper() in upper_set:
                out.append((p["page"], s, t))
    return out


def split_segments(stream):
    idx = [i for i, (_, _, t) in enumerate(stream) if AC_RE.search(t)]
    segs = []
    for k, i in enumerate(idx):
        j = idx[k + 1] if k + 1 < len(idx) else len(stream)
        segs.append((stream[i][0], stream[i:j]))
    return idx, segs


def parse_hp_ac(seg_text):
    m = re.search(r"class\s+(\d+)\s*(\([^)]*\))?", seg_text, re.I)
    ac_val = int(m.group(1)) if m else 0
    note = m.group(2).strip("() ") if m and m.group(2) else None
    if note:
        note = re.sub(r"\s+", " ", note).strip()
    m2 = re.search(r"Hit Points\s+([\d ]+)\s*\(([^)]*)\)", seg_text, re.I)
    avg = int(m2.group(1).replace(" ", "")) if m2 else 0
    if m2:
        dice = re.sub(r"\s+", "", m2.group(2)).translate(str.maketrans({"l": "1", "I": "1", "S": "5", "O": "0"}))
        dice = re.sub(r"[Jj]", "1", dice)
    else:
        dice = "1d8"
    return ac_val, note, avg, dice


ALIGN = (r"lawful good|neutral good|chaotic good|lawful neutral|neutral|chaotic neutral|"
         r"lawful evil|neutral evil|chaotic evil|any alignment|unaligned")
SIZE_RE = re.compile(
    r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([A-Za-z'’]+)\s*"
    r"(?:\(([^)]*)\))?\s*[.,\s]*?(" + ALIGN + r")", re.I)


def norm_type(t):
    t = re.sub(r"[^a-z]", "", t.lower())
    if t in KNOWN_TYPES:
        return t
    m = difflib.get_close_matches(t, KNOWN_TYPES, n=1, cutoff=0.7)
    return m[0] if m else t


def parse_size(seg_text, lead_text, name):
    if name in PATCH_SIZE:
        return PATCH_SIZE[name]
    for txt in (lead_text, seg_text):
        m = SIZE_RE.search(txt)
        if m:
            tags = [x.strip().lower() for x in (m.group(3) or "").split(",") if x.strip()]
            return m.group(1).lower(), norm_type(m.group(2)), tags, m.group(4).lower()
    raise ValueError(f"no size line for {name}")


ABIL = ["STR", "DEX", "CON", "INT", "WIS", "CHA"]


def parse_abilities(seg_text, name):
    vals = {}
    for a in ABIL:
        m = re.search(a + r"\s+([0-9lIOSsSW]{1,2})\s*[\(\{]", seg_text)
        if m:
            try:
                vals[a.lower()] = int(fix_num(m.group(1)))
            except ValueError:
                pass
    vals.update(PATCH_ABIL.get(name, {}))
    missing = [a.lower() for a in ABIL if a.lower() not in vals]
    if missing:
        raise ValueError(f"{name}: missing abilities {missing}")
    return vals


def parse_saves(seg_text):
    m = re.search(r"Saving Throws\s+(.*?)(?=Skills|Senses|Damage|Condition|Languages|Challenge|$)", seg_text.replace("lnt", "Int"), re.I | re.S)
    out = {}
    if m:
        for part in re.split(r",", m.group(1)):
            mm = re.search(r"(Str|Dex|Con|Int|Wis|Cha)[a-z]*\s*\+?\s*(\d+)", part, re.I)
            if mm:
                out[mm.group(1).lower()] = int(mm.group(2))
    return out


def parse_skills(seg_text):
    m = re.search(r"Skills\s+(.*?)(?=Senses|Damage|Condition|Languages|Challenge|$)", seg_text, re.I | re.S)
    out = {}
    if m:
        for part in re.split(r",", m.group(1)):
            mm = re.search(r"([A-Z][a-z]+(?: [a-z]+)*)\s*\+?\s*(\d+)", part)
            if mm:
                out[mm.group(1)] = int(mm.group(2))
    return out


def split_list(s):
    s = s.replace(" and ", ", ")
    return [re.sub(r"^and ", "", p.strip()).strip(" .") for p in s.split(",") if p.strip(" .")]


def parse_damage_lines(seg_text):
    out = {"vulnerabilities": [], "resistances": [], "immunities": [], "conditionImmunities": []}
    pats = [("vulnerabilities", r"Damage Vulnerabilities\s+(.*?)(?=Damage Resistances|Damage Immunities|Condition|Senses|Languages|Challenge|$)"),
            ("resistances", r"Damage Resistances\s+(.*?)(?=Damage Immunities|Condition Immunities|Senses|Languages|Challenge|$)"),
            ("immunities", r"Damage Immunities\s+(.*?)(?=Condition Immunities|Senses|Languages|Challenge|$)"),
            ("conditionImmunities", r"Condition Immunities\s+(.*?)(?=Senses|Languages|Challenge|$)")]
    for key, pat in pats:
        m = re.search(pat, seg_text, re.I | re.S)
        if m:
            out[key] = split_list(m.group(1))
    return out


def parse_senses(seg_text):
    senses, pp = [], 10
    m = re.search(r"Senses\s+(.*?)(?=Languages|Challenge|$)", seg_text, re.I | re.S)
    if m:
        s = m.group(1)
        mp = re.search(r"passive Perception\s+([\d ]+)", s, re.I)
        if mp:
            pp = int(mp.group(1).replace(" ", ""))
            s = s[: mp.start()]
        senses = [p.strip(" .") for p in s.split(",") if p.strip(" .")]
    return senses, pp


def parse_languages(seg_text):
    m = re.search(r"Languages\s+(.*?)(?=Challenge|$)", seg_text, re.I | re.S)
    if not m:
        return []
    s = m.group(1).strip(" .")
    if s in ("-", "--", ""):
        return []
    return [l for l in (p.strip(" .") for p in split_list(s)) if l and l != "-"]


def parse_challenge(seg_text, name):
    m = re.search(r"Challenge\s*(\d+(?:[Jjf/]\d+)?)\s*\(([\d, OSsoLlI]+?)\s*XP\)", seg_text, re.I)
    if not m:
        raise ValueError(f"{name}: no challenge line")
    xp = re.sub(r"[^\d]", "", m.group(2).translate(str.maketrans({"S": "5", "s": "5", "O": "0", "o": "0", "L": "1", "l": "1", "I": "1"})))
    return fix_num(m.group(1)), int(xp)


def parse_speed(seg_text):
    m = re.search(r"Speed\s+(.*?)(?=STR|DEX|CON|INT|WIS|CHA|Saving|Skills|Senses|Damage|Condition|Languages|Challenge|$)", seg_text, re.I | re.S)
    out = {}
    if m:
        parts = re.split(r",", m.group(1).translate(str.maketrans({"S": "5", "O": "0"})))
        first = True
        for part in parts:
            mm = re.search(r"(\d+)\s*ft", part)
            low = part.lower()
            if "(hover)" in low:
                out["hover"] = 1
            if not mm:
                continue
            v = int(mm.group(1))
            if "fly" in low:
                out["fly"] = v
            elif "swim" in low:
                out["swim"] = v
            elif "climb" in low:
                out["climb"] = v
            elif "burrow" in low:
                out["burrow"] = v
            elif first:
                out["walk"] = v
            first = False
    return out


def _spaced(word):
    return r"\s*".join(ch for ch in word)


HEADER_RE = re.compile(
    r"\b(" + _spaced("LEGENDARY") + r"\s+" + _spaced("ACTIONS") + r"|" + _spaced("ACTIONS") + r"|"
    + _spaced("LAIR") + r"\s+" + _spaced("ACTIONS") + r"|" + _spaced("LAIR") + r"\s+" + _spaced("TRAITS")
    + r"|" + _spaced("REGIONAL") + r"\s*" + _spaced("EFFECTS") + r"|" + _spaced("REACTIONS") + r")\b")
HEADER_KIND = {"ACTIONS": "actions", "LEGENDARY ACTIONS": "legendary", "LAIR ACTIONS": "lair",
               "LAIR TRAITS": "regional", "REGIONAL EFFECTS": "regional", "REACTIONS": "reactions"}

COST_SPLIT_RE = re.compile(r"(?<=[.!?;:]\s)(?=[A-Z][A-Za-z'’\- ]{1,40}? \(Costs? \d+ Actions?\)\.)")
TAIL_SPLIT_RE = re.compile(r"(?<=\.) (?=(?:Tail Attack|Tail Swipe|Wing Attack)\.)")
FURNITURE_RE = re.compile(r"[^A-Za-z]{1,5}|[A-Za-z]?\d{1,3}")


def norm_header(h):
    h = re.sub(r"\s+", " ", h).strip()
    key = h.replace(" ", "").upper()
    return {"ACTIONS": "ACTIONS", "LEGENDARYACTIONS": "LEGENDARY ACTIONS",
            "LAIRACTIONS": "LAIR ACTIONS", "LAIRTRAITS": "LAIR TRAITS",
            "REGIONALEFFECTS": "REGIONAL EFFECTS", "REACTIONS": "REACTIONS"}[key]


def split_sections(blocks, own_name="", known_uppers=frozenset()):
    cur, kind, out = [], "traits", []
    for _, size, t in blocks:
        if not (STAT_MIN <= size <= STAT_MAX):
            continue
        if FURNITURE_RE.fullmatch(t.strip()):
            continue
        up = t.split("\n")[0].strip().upper()
        if up in known_uppers and up != own_name.upper():
            out.append((kind, cur))
            cur, kind = [], "lore"
            continue
        if up == own_name.upper():
            continue
        if kind in ("traits", "actions") and re.search(r"can take \d+ legendary actions", t, re.I):
            # headerless legendary section (the solar, p19): switch kind here
            out.append((kind, cur))
            cur, kind = [t], "legendary"
            continue
        parts = HEADER_RE.split(t)
        if len(parts) == 1:
            first = t.split("\n")[0].strip()
            if first == first.upper() and re.fullmatch(r"[A-Z'&.,\-:;!? ]{6,44}", first):
                # lore/sidebar heading ("FALLEN ANGELS", "ACERERAK AND HIS DISCIPLES ...")
                if kind != "lore":
                    out.append((kind, cur))
                    cur, kind = [], "lore"
                else:
                    cur.append(t)
                continue
            cur.append(t)
        else:
            if parts[0].strip():
                cur.append(parts[0])
            for h, body in zip(parts[1::2], parts[2::2]):
                out.append((kind, cur))
                cur = [body] if body.strip() else []
                kind = HEADER_KIND[norm_header(h)]
    out.append((kind, cur))
    return out


ITEM_RE = re.compile(r"^(?:\d+\.\s*)?([A-Z][A-Za-z'’\-/ ]{1,48}?(?:\([^)]*\))?)\.\s", re.S)


def is_heading_junk(n):
    s = n.strip()
    return len(s) >= 3 and s == s.upper() and len(s.split()) <= 5


def split_items(texts, drop_headings=False):
    items = []
    for t in texts:
        t = re.sub(r"\s+", " ", t).strip()
        if not t:
            continue
        pieces = []
        for part in COST_SPLIT_RE.split(t):
            pieces.extend(TAIL_SPLIT_RE.split(part))
        for piece in pieces:
            piece = piece.strip()
            if not piece:
                continue
            m = ITEM_RE.match(piece)
            if m and len(piece) > len(m.group(0)) + 2:
                nm = m.group(1).strip()
                if drop_headings and is_heading_junk(nm):
                    continue
                if items and re.fullmatch(r"(Tiny|Small|Medium|Large|Huge|Gargantuan) or smaller creature", nm):
                    # sentence continuation ("Large or smaller creature. Hit: ...") of the previous action
                    items[-1][1] += " " + piece
                    continue
                items.append([nm, piece[m.end():].strip()])
            elif items:
                items[-1][1] += " " + piece
    return items


def parse_attack(text):
    text = re.sub(r"(?<![\w(])S(?![\w(])", "5", text)
    m = re.search(r"(Melee or Ranged|Melee|Ranged)\s+(Weapon|Spell)\s+Attack:", text, re.I)
    if not m:
        return None
    kind = {"melee": "melee", "ranged": "ranged", "melee or ranged": "melee-or-ranged"}[m.group(1).lower()]
    mh = re.search(r"([+-])\s*(\d+)\s*to hit", text)
    to_hit = int(mh.group(2)) if mh else 0
    if mh and mh.group(1) == "-":
        to_hit = -to_hit
    atk = {"kind": kind, "toHit": to_hit}
    mr = re.search(r"reach\s+(\d+)\s*ft", text, re.I)
    if mr:
        atk["reach"] = f"{mr.group(1)} ft."
    gr = re.search(r"range\s+(\d+)\s*(?:/\s*(\d+))?\s*ft", text, re.I)
    if gr:
        atk["range"] = f"{gr.group(1)}/{gr.group(2)} ft." if gr.group(2) else f"{gr.group(1)} ft."
    mh2 = re.search(r"Hit:\s*(.*)", text, re.I | re.S)
    dmg = []
    if mh2:
        hs = mh2.group(1)
        for dm in re.finditer(r"(\d+)\s*\(([^)]+)\)\s*([A-Za-z]+)\s*damage", hs):
            dice = re.sub(r"\s+", "", dm.group(2)).translate(str.maketrans({"l": "1", "I": "1", "S": "5", "O": "0"}))
            dice = re.sub(r"[Jj]", "1", dice)
            if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
                continue
            dmg.append({"dice": dice, "type": dm.group(3).lower()})
        if dmg:
            rest = re.sub(r"(\d+)\s*\([^)]+\)\s*[A-Za-z]+\s*damage\s*(plus\s*)?", "", hs)
            rest = re.sub(r"\s+", " ", rest).strip(" .")
            if rest and len(rest) > 8:
                atk["extra"] = rest[:150]
    if not dmg:
        return None
    atk["damage"] = dmg
    return atk


ABIL_MAP = {"strength": "str", "dexterity": "dex", "constitution": "con",
            "intelligence": "int", "wisdom": "wis", "charisma": "cha"}


def parse_save(text):
    m = re.search(r"DC\s+(\d+)\s*([A-Za-z]+)?\s*saving throw", text, re.I)
    if not m or (m.group(2) or "").lower() not in ABIL_MAP:
        return None
    return {"ability": ABIL_MAP[m.group(2).lower()], "dc": int(fix_num(m.group(1)))}


def parse_recharge(name):
    m = re.search(r"\(([^)]*)\)\s*$", name)
    if not m:
        return name, None
    tag = m.group(1)
    mr = re.search(r"[Rr]echarge\s+([\d\-–]+)", tag)
    if mr:
        return name[: m.start()].strip(), mr.group(1).replace("–", "-")
    mr = re.search(r"(\d+)\s*[Jjf/]\s*[Dd]ay", tag)
    if mr:
        return name[: m.start()].strip(), f"{fix_num(mr.group(1))}/day"
    if re.search(r"[Rr]echarge", tag):
        return name[: m.start()].strip(), re.sub(r"\s+", " ", tag).strip()
    return name, None


def parse_innate(text):
    """Parse an Innate Spellcasting trait body into a spellcasting dict."""
    m = re.search(r"spellcasting ability is\s+([A-Za-z]+)\s*\(spell save DC\s+(\d+)", text, re.I)
    if not m:
        return None
    sc = {"ability": ABIL_MAP[m.group(1).lower()], "dc": int(m.group(2)), "atWill": [], "perDay": {}}
    ma = re.search(r"At will:\s*(.*?)(?=\d+\s*[Jjf/]?\s*day each:|$)", text, re.I | re.S)
    if ma:
        sc["atWill"] = [s.strip(" .") for s in split_list(ma.group(1)) if s.strip(" .")]
    for md in re.finditer(r"(\d+)\s*[Jjf/]?\s*day each:\s*([^:]+?)(?=\d+\s*[Jjf/]?\s*day each:|$)", text, re.I | re.S):
        sc["perDay"][f"{md.group(1)}/day"] = [s.strip(" .") for s in split_list(md.group(2)) if s.strip(" .")]
    return sc


def parse_class_spells(text):
    m = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", text, re.I)
    lvl = int(m.group(1)) if m else None
    m = re.search(r"spellcasting ability is\s+([A-Za-z]+)\s*\(spell save DC\s+(\d+),\s*\+(\d+) to hit", text, re.I)
    if not m:
        m2 = re.search(r"spellcasting ability is\s+([A-Za-z]+)\s*\(spell save DC\s+(\d+)", text, re.I)
        if not m2:
            return None
        sc = {"ability": ABIL_MAP[m2.group(1).lower()], "dc": int(m2.group(2)), "bySlotLevel": {}}
    else:
        sc = {"ability": ABIL_MAP[m.group(1).lower()], "dc": int(m.group(2)),
              "attackBonus": int(m.group(3)), "bySlotLevel": {}}
    if lvl:
        sc["casterLevel"] = lvl
    for ms in re.finditer(r"(\d+)(?:st|nd|rd|th) level\s*\((\d+) slots?\):\s*([^:]*?)(?=\d+(?:st|nd|rd|th) level|$)", text, re.I | re.S):
        sc["bySlotLevel"][ms.group(1)] = {"slots": int(ms.group(2)),
                                          "spells": [s.strip(" .") for s in split_list(ms.group(3)) if s.strip(" .")]}
    return sc if sc["bySlotLevel"] else None

def page21_surgery(segs):
    """Kept for history: PDF p21 needs no surgery. Block 0 (AC 17) sorts first, so the
    Flying Sword span (blocks 0-13) and Rug of Smothering span (14-26) are already
    correct; only OCR fixes (XP numbers, '~0' ACTIONS header) were needed."""
    return segs


def main():
    HP_KEY  # noqa: ensure HP table built before streaming (module import does this)
    known_uppers = frozenset(n.upper() for n in HP_KEY.values())
    stream = stream_blocks(known_uppers)
    anchors, segs = split_segments(stream)
    print(f"segments: {len(segs)}")
    assert len(segs) == 75, f"expected 75 AC anchors, got {len(segs)}"
    summaries = load_summaries(UNIT)
    missing_prose = []
    _DUMP = []
    entries = []
    problems = []

    def prose(mon, group, name, raw):
        sm = summaries.get(mon, {}).get(group, {}).get(name)
        if sm is None:
            missing_prose.append(f"{mon}::{group}::{name}")
            _DUMP.append((mon, group, name, raw))
            return raw[:300]
        return sm

    segs = page21_surgery(segs)
    for (page, blocks), aidx in zip(segs, anchors):
        seg_text = "\n".join(t for _, _, t in blocks)
        ac_val, note, avg, dice = parse_hp_ac(seg_text)
        name = HP_KEY.get((page, avg))
        if name is None:
            cands = [n for (pg, hp), n in HP_KEY.items() if hp == avg and abs(pg - page) <= 1]
            name = cands[0] if len(cands) == 1 else None
        if name is None:
            problems.append(f"page {page} hp {avg}: UNNAMED")
            continue
        lead = "\n".join(t for _, _, t in stream[max(0, aidx - 2):aidx])
        try:
            size, typ, tags, align = parse_size(seg_text, lead, name)
            abils = parse_abilities(seg_text, name)
            cr, xp = parse_challenge(seg_text, name)
        except ValueError as e:
            problems.append(str(e))
            continue
        speed = parse_speed(seg_text)
        dmg = parse_damage_lines(seg_text)
        senses, pp = parse_senses(seg_text)
        langs = parse_languages(seg_text)
        entry = {
            "name": name,
            "size": size, "type": typ, "tags": tags, "alignment": align,
            "ac": {"value": ac_val} | ({"note": note} if note else {}),
            "hp": {"average": avg, "dice": dice},
            "speed": speed, "abilities": abils,
            "saves": parse_saves(seg_text), "skills": parse_skills(seg_text),
            "vulnerabilities": dmg["vulnerabilities"], "resistances": dmg["resistances"],
            "immunities": dmg["immunities"], "conditionImmunities": dmg["conditionImmunities"],
            "senses": senses, "passivePerception": pp, "languages": langs,
            "cr": cr, "xp": xp,
            "source": {"book": BOOK, "page": page},
        }
        sm = summaries.get(name, {})
        if "summary" in sm:
            entry["summary"] = sm["summary"]
        else:
            missing_prose.append(f"{name}::summary")
        sections = split_sections(blocks, own_name=name, known_uppers=known_uppers)
        for kind, texts in sections:
            items = split_items(texts, drop_headings=True)
            if kind == "traits":
                entry.setdefault("traits", [])
                for n, t in items:
                    if re.match(r"^(STR|DEX|CON|INT|WIS|CHA|Speed|Hit|Armor|Saving Throws|Skills|Damage |Condition Immunities|Senses|Languages|Challenge)", n):
                        continue
                    if re.match(r"^Challenge\b", t[:20]) or re.match(r"^Challenge\b", n):
                        continue
                    lown = n.lower()
                    if "innate spellcasting" in lown:
                        sc = parse_innate(t)
                        if sc:
                            entry["spellcasting"] = sc
                            entry["traits"].append({"name": "Innate Spellcasting",
                                                    "text": prose(name, "traits", "Innate Spellcasting", t)})
                        continue
                    if lown.startswith("spellcasting"):
                        sc = parse_class_spells(t)
                        if sc:
                            entry["spellcasting"] = sc
                            entry["traits"].append({"name": "Spellcasting",
                                                    "text": prose(name, "traits", "Spellcasting", t)})
                        continue
                    if n == "Multiattack" or re.search(r"(Melee|Ranged) (Weapon|Spell) Attack", t):
                        # stat-block action filed under traits by the header split (dragons, Spectator)
                        entry.setdefault("actions", [])
                        entry["actions"].append({"name": n, "text": prose(name, "actions", n, t)})
                        continue
                    nn, _rech = parse_recharge(n)
                    entry["traits"].append({"name": nn, "text": prose(name, "traits", nn, t)})
            elif kind == "actions":
                entry.setdefault("actions", [])
                for n, t in items:
                    nn, rech = parse_recharge(n)
                    if any(a["name"] == nn for a in entry["actions"]):
                        # second stat-block variant of the same action (e.g. Ice Devil spear Multiattack)
                        nn = f"{nn} (Variant)"
                    d = {"name": nn, "text": prose(name, "actions", nn, t)}
                    atk = parse_attack(t)
                    if atk:
                        d["attack"] = atk
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if rech:
                        d["recharge"] = rech
                    entry["actions"].append(d)
            elif kind == "lore":
                # sidebar variant content (e.g. demilich Trap Soul): rescue items that
                # mention this monster and carry combat mechanics, if not already present
                seen = {a["name"].lower() for a in entry.get("traits", [])} | \
                    {a["name"].lower() for a in entry.get("actions", [])}
                entry.setdefault("actions", [])
                for n, t in items:
                    nn, rech = parse_recharge(n)
                    if nn.lower() in seen:
                        continue
                    if name.lower() not in t.lower().replace("’", "'"):
                        continue
                    if not (parse_attack(t) or parse_save(t)):
                        continue
                    d = {"name": nn, "text": prose(name, "actions", nn, t)}
                    atk = parse_attack(t)
                    if atk:
                        d["attack"] = atk
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if rech:
                        d["recharge"] = rech
                    entry["actions"].append(d)
            elif kind == "reactions":
                entry.setdefault("reactions", [])
                for n, t in items:
                    nn, rech = parse_recharge(n)
                    d = {"name": nn, "text": prose(name, "reactions", nn, t)}
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if rech:
                        d["recharge"] = rech
                    entry["reactions"].append(d)
            elif kind == "legendary":
                leg = entry.setdefault("legendary", {"perRound": 3, "actions": []})
                intro_set = False
                for n, t in items:
                    if (n.lower().startswith("the ") and "legendary action" in t.lower()) or \
                       ("legendary action" in n.lower() and not intro_set and not parse_attack(t)):
                        mp = re.search(r"take (\d+) legendary actions", t, re.I)
                        if mp:
                            leg["perRound"] = int(mp.group(1))
                        key = "legendaryIntro"
                        sm2 = summaries.get(name, {}).get(key)
                        if sm2 is None:
                            missing_prose.append(f"{name}::legendaryIntro")
                            leg["intro"] = t[:200]
                        else:
                            leg["intro"] = sm2
                        intro_set = True
                        continue
                    nn = n
                    cost = None
                    mc = re.search(r"\(Costs?\s+(\d+)\s+Actions?\)", n, re.I)
                    if mc:
                        cost = int(mc.group(1))
                        nn = re.sub(r"\s*\(Costs?[^)]*\)", "", n, flags=re.I).strip()
                    nn, rech = parse_recharge(nn)
                    d = {"name": nn, "text": prose(name, "legendary", nn, t)}
                    atk = parse_attack(t)
                    if atk:
                        d["attack"] = atk
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if cost:
                        d["cost"] = cost
                    if rech:
                        d["recharge"] = rech
                    leg["actions"].append(d)
                if not intro_set:
                    # intro was a bare paragraph; find it in section raw text
                    for t in texts:
                        mp = re.search(r"take (\d+) legendary actions", t, re.I)
                        if mp:
                            leg["perRound"] = int(mp.group(1))
                            sm2 = summaries.get(name, {}).get("legendaryIntro")
                            if sm2 is None:
                                missing_prose.append(f"{name}::legendaryIntro")
                                leg["intro"] = t[:200]
                            else:
                                leg["intro"] = sm2
                            break
        entries.append(entry)

    # lair / regional sections live on lore pages: attribute by nearest 'S LAIR' owner
    attach_lair(stream, entries, summaries, missing_prose, problems)

    expected = build_expected()
    for p in problems:
        print("PROBLEM:", p)
    print(f"parsed {len(entries)} entries; prose missing: {len(missing_prose)}")
    import os, json as _j
    if os.environ.get("MM1_DUMP"):
        with open(os.environ["MM1_DUMP"], "w", encoding="utf-8") as _f:
            for mon, group, name, raw in _DUMP:
                _f.write(_j.dumps({"k": [mon, group, name], "raw": raw}, ensure_ascii=False) + "\n")
    for m in missing_prose[:20]:
        print("NOPROSE:", m)
    if os.environ.get("MM1_FULL"):
        for m in missing_prose:
            print("NOPROSE-FULL:", m)
    entry_names = {e["name"] for e in entries}
    print("in entries not expected:", sorted(entry_names - set(expected)))
    print("in expected not entries:", sorted(set(expected) - entry_names))
    write_unit(CATEGORY, UNIT, [BOOK], expected, entries)


LAIR_OWNER_RE = re.compile(r"A ([A-Z][A-Z' \-]+?)'S LAIR")


def attach_lair(stream, entries, summaries, missing_prose, problems):
    by_name = {e["name"]: e for e in entries}
    uppers = {n.upper(): n for n in by_name}
    owner, cur_kind, buf = None, None, []

    def flush():
        if owner and cur_kind and buf and owner in by_name:
            e = by_name[owner]
            lair = e.setdefault("lair", {})
            grp = "lair" if cur_kind == "lair" else "regional"
            key = "actions" if cur_kind == "lair" else "regionalEffects"
            lst = lair.setdefault(key, [])
            sm = summaries.get(owner, {}).get(grp, {})
            for n, t in split_items(buf):
                if "initiative" in t.lower() and "can't repeat" in t.lower():
                    continue
                txt = sm.get(n)
                if txt is None:
                    missing_prose.append(f"{owner}::{grp}::{n}")
                    txt = t[:300]
                lst.append({"name": n, "text": txt})
            if not lst:
                # paragraph-style effects: one authored entry
                txt = sm.get("_intro")
                if txt is None:
                    missing_prose.append(f"{owner}::{grp}::_intro")
                    txt = " ".join(buf)[:300]
                lst.append({"name": "Lair Traits" if cur_kind == "regional" else "Lair Actions",
                            "text": txt})
            # (paragraph-style fallback handled above)

    for _page, _size, t in stream:
        mo = LAIR_OWNER_RE.match(t.upper().lstrip("'\"-–—>. "))
        if mo:
            flush()
            cand = mo.group(1).strip().title().replace("'S", "'s")
            # map variants
            if "Beholder" in cand and "Death" not in cand:
                owner = "Beholder"
            elif "Death Tyrant" in cand:
                owner = "Death Tyrant"
            elif "Demilich" in cand:
                owner = "Demilich"
            elif "Aboleth" in cand:
                owner = "Aboleth"
            else:
                owner = None
            cur_kind, buf = None, []
            continue
        if t.split("\n")[0].strip().upper() in uppers:
            # a monster display heading becomes the lair owner candidate
            flush()
            owner, cur_kind, buf = uppers[t.split("\n")[0].strip().upper()], None, []
            continue
        if FURNITURE_RE.fullmatch(t.strip()):
            continue
        parts = HEADER_RE.split(t)
        if len(parts) > 1:
            for h, body in zip(parts[1::2], parts[2::2]):
                flush()
                k = HEADER_KIND[norm_header(h)]
                if k in ("lair", "regional") and owner in by_name:
                    cur_kind, buf = k, [body] if body.strip() else []
                else:
                    cur_kind, buf = None, []
                    if k not in ("lair", "regional"):
                        # non-lair section ends lair ownership only if a new stat block begins;
                        # lair sections come before stats here, so keep owner
                        pass
            # trailing text after last header belongs to last section
            continue
        if cur_kind and owner:
            if AC_RE.search(t):
                flush()
                cur_kind, buf = None, []
                continue
            if SIDEBAR_STOP_RE.match(t):
                flush()
                owner, cur_kind, buf = None, None, []
                continue
            buf.append(t)
    flush()


def build_expected():
    """Independent list: Index of Stat Blocks (PDF pp 352-353), printed number <= 89
    (printed = PDF - 1 in this range). Excludes Acererak (sidebar, no stat block)
    and the two template entries (no stat block of their own)."""
    texts = []
    for p in pages(BOOK):
        if p["page"] in (352, 353):
            for b in p["blocks"]:
                texts.append(" ".join(b["text"].split()))
    full = " // ".join(texts)
    pat = re.compile("([A-Z][A-Za-z'\\-., ]+?)[,.]\\s*(\\d(?:[\\d ]{0,3}))(\\s|$|//)")
    names = []
    for m in pat.finditer(full):
        nm = re.sub(r"\s+", " ", m.group(1)).strip(" .")
        pg = int(m.group(2).replace(" ", ""))
        if pg <= 89 and len(nm) >= 3 and "See " not in nm:
            names.append(nm)
    fix = {"I lee Devil": "Ice Devil", "Behir": "Behir", "Couatl": "Couatl",
           "Cambion": "Cambion", "Crawling Claw": "Crawling Claw",
           "Chuul": "Chuul", "Nalfeshnee": "Nalfeshnee", "Quasit": "Quasit",
           "Yochlol": "Yochlol", "Vrock": "Vrock", "Dretch": "Dretch",
           "Manes": "Manes", "Hezrou": "Hezrou", "Marilith": "Marilith",
           "Chasme": "Chasme", "Barlgura": "Barlgura", "Balor": "Balor",
           "Glabrezu": "Glabrezu", "Goristro": "Goristro"}
    out = []
    for nm in names:
        nm = fix.get(nm, nm)
        if nm == "Acererak":
            continue
        out.append(nm)
    seen, final = set(), []
    for nm in out:
        if nm not in seen:
            seen.add(nm)
            final.append(nm)
    return final


if __name__ == "__main__":
    main()
