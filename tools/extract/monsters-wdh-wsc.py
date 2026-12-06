"""Extractor for unit monsters-wdh-wsc (Waterdeep: Dragon Heist App. B, PDF pp 194-220;
The Wild Sheep Chase pp 2-5). Stat blocks are segmented on 'Armor Class' anchors, numbers are parsed
from the raw text (helpers adapted from monsters-mm-1.py), names are assigned by (book page, AC) keys
from the census in notes/monsters-wdh-wsc.md, and author-condensed prose is merged from
summaries/monsters-wdh-wsc.json. Writes data/monsters/monsters-wdh-wsc.json."""
import difflib
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries  # noqa: E402

UNIT = "monsters-wdh-wsc"
CATEGORY = "monsters"
BOOKS = ["waterdeep-dragon-heist", "the-wild-sheep-chase-v2"]
RANGES = {"waterdeep-dragon-heist": (194, 220), "the-wild-sheep-chase-v2": (2, 5)}

# (book, pdf page of the 'Armor Class' line, armor class) -> monster name. Verified against the raw dump.
AC_KEY = {
    ("waterdeep-dragon-heist", 194, 18): "Ahmaergo",
    ("waterdeep-dragon-heist", 194, 12): "Ammalia Cassalanter",
    ("waterdeep-dragon-heist", 195, 10): "Apprentice Wizard",
    ("waterdeep-dragon-heist", 196, 15): "Aurinax",
    ("waterdeep-dragon-heist", 196, 10): "Barnibus Blastwind",
    ("waterdeep-dragon-heist", 197, 16): "Black Viper",
    ("waterdeep-dragon-heist", 198, 17): "Griffon Cavalry Rider",
    ("waterdeep-dragon-heist", 200, 15): "Davil Starsong",
    ("waterdeep-dragon-heist", 200, 18): "Istrid Horn",
    ("waterdeep-dragon-heist", 201, 12): "Skeemo Weirdbottle",
    ("waterdeep-dragon-heist", 201, 18): "Tashlyn Yafeera",
    ("waterdeep-dragon-heist", 202, 17): "Ziraj the Hunter",
    ("waterdeep-dragon-heist", 202, 18): "Drow Gunslinger",
    ("waterdeep-dragon-heist", 204, 16): "Durnan",
    ("waterdeep-dragon-heist", 204, 13): "Gazer",
    ("waterdeep-dragon-heist", 205, 22): "H'lam",
    ("waterdeep-dragon-heist", 206, 12): "Hrabbaz",
    ("waterdeep-dragon-heist", 206, 18): "Jalester Silvermane",
    ("waterdeep-dragon-heist", 207, 24): "Jarlaxle Baenre",
    ("waterdeep-dragon-heist", 208, 18): "Laeral Silverhand",
    ("waterdeep-dragon-heist", 210, 19): "Manshoon",
    ("waterdeep-dragon-heist", 210, 16): "Martial Arts Adept",
    ("waterdeep-dragon-heist", 211, 18): "Meloon Wardragon",
    ("waterdeep-dragon-heist", 212, 16): "Mirt",
    ("waterdeep-dragon-heist", 213, 18): "Nimblewright",
    ("waterdeep-dragon-heist", 215, 12): "Remallia Haventree",
    ("waterdeep-dragon-heist", 217, 17): "Swashbuckler",
    ("waterdeep-dragon-heist", 218, 14): "Vajra Safahr",
    ("waterdeep-dragon-heist", 219, 15): "Victoro Cassalanter",
    ("waterdeep-dragon-heist", 219, 11): "Volothamp Geddarm",
    ("waterdeep-dragon-heist", 220, 17): "Walking Statue of Waterdeep",
    ("the-wild-sheep-chase-v2", 2, 14): "Guz",
    ("the-wild-sheep-chase-v2", 5, 16): "Bed Dragon Wyrmling",
    ("the-wild-sheep-chase-v2", 5, 12): "Ahmed Noke",
}

# The Wild Sheep Chase gives its three stat blocks no Traits or Actions sections: the block ends at its Challenge line.
NO_ACTION_BOOKS = frozenset({"the-wild-sheep-chase-v2"})

KNOWN_TYPES = ["aberration", "beast", "celestial", "construct", "dragon", "elemental",
               "fey", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead"]

OCR_FIXES = [
    (r"\bohaotic\b", "chaotic"), (r"\bfium'anoid\b", "humanoid"),
    (r"\bmoge armor\b", "mage armor"), (r"\bBlockstoff\b", "Blackstaff"),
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


STAT_MIN, STAT_MAX = 7.5, 9.35  # stat-block body 8.0-9.3 pt; page headers are 7.0 pt and drop out here; prose and lore run 9.4+
TITLE_MIN = 10.5  # monster titles are 10.5+ pt; a title ends the stat block above it


def page_stream(book):
    """Reading-order (page, size, text) for every non-marginal block in the book's range."""
    first, last = RANGES[book]
    out = []
    for p in pages(book):
        if not (first <= p["page"] <= last):
            continue
        for b in page_blocks_reading_order(p, 2):
            t = clean(b["text"]).strip()
            if t and re.search(r"[A-Za-z0-9]", t) and b["size"] >= STAT_MIN:
                out.append((p["page"], round(b["size"], 2), t))
    return out


CHALLENGE_RE = re.compile(r"Challenge\s*\d+[^\n]*\(")


def ends_window(size, text):
    """True when a block cannot belong to a stat block: a title, prose (9.4+ pt), a section footer."""
    up = text.upper()
    return size > STAT_MAX or size >= TITLE_MIN or up.startswith("GAME STATISTICS")


def windows(book):
    """One (anchor_index, stream, [(page, size, text) blocks]) per 'Armor Class' stat-block anchor.
    The window runs from the anchor until a block that ends_window or the next anchor."""
    stream = page_stream(book)
    anchors = [i for i, (_, _, t) in enumerate(stream) if AC_RE.search(t)]
    out = []
    for i in anchors:
        j = i + 1
        while j < len(stream) and not ends_window(stream[j][1], stream[j][2]) and not AC_RE.search(stream[j][2]):
            if book in NO_ACTION_BOOKS and CHALLENGE_RE.search(stream[j - 1][2]):
                break
            j += 1
        out.append((i, stream, stream[i:j]))
    return out


DICE_SIDES = (4, 6, 8, 10, 12, 20, 100)


def resolve_hp_dice(raw, avg):
    """Hit dice expression from the OCR'd stat block, checked against the printed HP average.
    Contract: returns 'NdS', 'NdS+M' or 'NdS-M' whose floor(average) == avg; raises otherwise.
    The OCR sometimes drops the modifier sign ('15d845' is 15d8+45)."""
    raw = raw.replace("±", "+").replace("|", "+")
    m = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", raw)
    if m is None:
        raise ValueError(f"hit dice {raw!r} unparseable")
    if m.group(3) or int(m.group(2)) in DICE_SIDES:
        cands = [raw]
    else:
        # sign dropped by OCR: the digits after 'd' split into sides + modifier
        n, digits = m.group(1), m.group(2)
        cands = [f"{n}d{digits[:k]}+{digits[k:]}" for k in range(1, len(digits))
                 if int(digits[:k]) in DICE_SIDES]
    ok = [c for c in cands if _dice_average(c) == avg]
    if len(ok) != 1:
        raise ValueError(f"hit dice {raw!r} do not resolve to average {avg} (candidates {cands})")
    return ok[0]


def _dice_average(expr):
    m = re.fullmatch(r"(\d+)d(\d+)([+-]\d+)?", expr)
    n, s = int(m.group(1)), int(m.group(2))
    mod = int(m.group(3)) if m.group(3) else 0
    return int(n * (s + 1) / 2 + mod)


def parse_hp_ac(seg_text):
    m = re.search(r"class\s+(\d+)\s*(\([^)}]*[)}])?", seg_text, re.I)
    ac_val = int(m.group(1)) if m else 0
    note = m.group(2).strip("(){} ") if m and m.group(2) else None
    if note:
        note = re.sub(r"\s+", " ", note).strip()
    m2 = re.search(r"Hit Point[s.]*\s+([\d ]+)\s*\(([^)}]*)[)}]", seg_text, re.I)
    avg = int(m2.group(1).replace(" ", "")) if m2 else 0
    if not m2:
        raise ValueError("no Hit Points line")
    dice = resolve_hp_dice(re.sub(r"\s+", "", m2.group(2)).translate(str.maketrans({"l": "1", "I": "1", "S": "5", "O": "0"})).replace("J", "1").replace("j", "1"), avg)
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



def prose(summaries, name, group, item):
    """Author-condensed text for one trait/action/reaction/legendary item. Missing prose is a hard error."""
    try:
        return summaries[name][group][item]
    except KeyError:
        raise KeyError(f"no authored {group} text for {name} :: {item!r} in summaries/{UNIT}.json")


def book_entries(book, summaries, known_uppers, problems):
    out = []
    for aidx, stream, blocks in windows(book):
        page = blocks[0][0]
        seg_text = "\n".join(t for _, _, t in blocks)
        ac_val, note, avg, dice = parse_hp_ac(seg_text)
        name = AC_KEY.get((book, page, ac_val))
        if name is None:
            problems.append(f"{book} page {page} AC {ac_val}: no name in AC_KEY")
            continue
        lead = "\n".join(t for _, _, t in stream[max(0, aidx - 3):aidx])
        size, typ, tags, align = parse_size(seg_text, lead, name)
        cr, xp = parse_challenge(seg_text, name)
        dmg = parse_damage_lines(seg_text)
        senses, pp = parse_senses(seg_text)
        entry = {
            "name": name,
            "size": size, "type": typ, "tags": tags, "alignment": align,
            "ac": {"value": ac_val} | ({"note": note} if note else {}),
            "hp": {"average": avg, "dice": dice},
            "speed": parse_speed(seg_text), "abilities": parse_abilities(seg_text, name),
            "saves": parse_saves(seg_text), "skills": parse_skills(seg_text),
            "vulnerabilities": dmg["vulnerabilities"], "resistances": dmg["resistances"],
            "immunities": dmg["immunities"], "conditionImmunities": dmg["conditionImmunities"],
            "senses": senses, "passivePerception": pp, "languages": parse_languages(seg_text),
            "cr": cr, "xp": xp,
            "source": {"book": book, "page": page},
        }
        sm = summaries.get(name, {})
        if "summary" not in sm:
            raise KeyError(f"no authored summary for {name}")
        entry["summary"] = sm["summary"]
        for kind, texts in split_sections(blocks, own_name=name, known_uppers=known_uppers):
            items = split_items(texts, drop_headings=True)
            if kind == "traits":
                entry.setdefault("traits", [])
                for n, t in items:
                    if re.match(r"^(STR|DEX|CON|INT|WIS|CHA|Speed|Hit|Armor|Saving Throws|Skills|Damage |Condition Immunities|Senses|Languages|Challenge)", n):
                        continue
                    if re.match(r"^Challenge\b", t[:20]) or re.match(r"^Challenge\b", n):
                        continue
                    if n.lower().startswith("spellcasting"):
                        sc = parse_class_spells(t)
                        if sc:
                            entry["spellcasting"] = sc
                            entry["traits"].append({"name": "Spellcasting", "text": prose(summaries, name, "traits", "Spellcasting")})
                        continue
                    entry["traits"].append({"name": n, "text": prose(summaries, name, "traits", n)})
            elif kind == "actions":
                entry.setdefault("actions", [])
                for n, t in items:
                    nn, rech = parse_recharge(n)
                    d = {"name": nn, "text": prose(summaries, name, "actions", nn)}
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
                    d = {"name": nn, "text": prose(summaries, name, "reactions", nn)}
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if rech:
                        d["recharge"] = rech
                    entry["reactions"].append(d)
        out.append(entry)
    return out


def main():
    summaries = load_summaries(UNIT)
    known_uppers = frozenset(n.upper() for n in AC_KEY.values())  # sidebar headings from both books
    problems = []
    entries = []
    for book in BOOKS:
        entries += book_entries(book, summaries, known_uppers, problems)
    for p in problems:
        print("PROBLEM:", p)
    if problems:
        raise SystemExit(1)
    expected = sorted(set(AC_KEY.values()))
    names = [e["name"] for e in entries]
    print(f"parsed {len(entries)} entries; expected {len(expected)}")
    assert len(names) == len(set(names)), "duplicate entry names"
    assert set(names) == set(expected), (sorted(set(names) ^ set(expected)))
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
