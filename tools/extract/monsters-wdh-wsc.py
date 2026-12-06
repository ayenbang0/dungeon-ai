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
# The Wild Sheep Chase appendix uses compact stat tables (title block + one table block);
# windows() takes exactly those two blocks, so traits and actions parse normally.
NO_ACTION_BOOKS = frozenset({"the-wild-sheep-chase-v2"})

# spaceless monster titles ("L AERAL SILVERHAND" on the Laeral page): a title ends the window above
_KNOWN_TITLES = frozenset(re.sub(r"\s+", "", n).upper() for n in AC_KEY.values())

KNOWN_TYPES = ["aberration", "beast", "celestial", "construct", "dragon", "elemental",
               "fey", "fiend", "giant", "humanoid", "monstrosity", "ooze", "plant", "undead"]

OCR_FIXES = [
 (r"\bohaotic\b", "chaotic"), (r"\bfium'anoid\b", "humanoid"),
 (r"\bmoge armor\b", "mage armor"), (r"\bBlockstoff\b", "Blackstaff"),
 (r"Me/ee", "Melee"), (r"Ra\{lged", "Ranged"), (r"aamage", "damage"),
 (r"Eq11ipment", "Equipment"), (r"Spel/casting", "Spellcasting"),
 (r"Spe/ljire", "Spellfire"), (r"M11ltiattack", "Multiattack"),
 (r"\bCreataxe\b", "Greataxe"), (r"\bCreatsword\b", "Greatsword"),
 (r"\bShartbow\b", "Shortbow"), (r"C/aive", "Glaive"),
 (r"Mu/tiattack", "Multiattack"), (r"Multiattac;k", "Multiattack"),
 (r"\bAtiack\b", "Attack"), (r"\bAtlack\b", "Attack"),
 (r"\blevitote\b", "levitate"), (r"\brnem\b", "mem"),
 (r"Blacksta\.ff", "Blackstaff"), (r"Spe//casting", "Spellcasting"),
 (r"\bDeterity\b", "Dexterity"), (r"\bAitack\b", "Attack"),
 (r"\bWJs\b", "Wis"), (r"·\s?", ""),
 (r"\bRory's\b", "Rary's"), (r"\bjly\b", "fly"),
 (r"\bstones kin\b", "stoneskin"), (r"\bcounlerspe/l\b", "counterspell"),
 (r"\bfireba/l\b", "fireball"), (r"\btrues1ght\b", "truesight"),
 (r"\bpeception\b", "Perception"), (r"\bofFrost\b", "of Frost"),
 (r"\bseperate\b", "separate"), (r"\brragic\b", "magic"),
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




def windows(book):
    """One (anchor_index, stream, [(page, size, text) blocks]) per 'Armor Class' stat-block anchor.
    The window runs from the anchor until the next anchor, a TITLE_MIN title, or a GAME STATISTICS
    sidebar. Oversize lore lines inside the range are skipped, not terminal (split_sections ignores
    them by size): this keeps monsters whose traits resume after a lore line (Walking Statue)."""
    stream = page_stream(book)
    anchors = [i for i, (_, _, t) in enumerate(stream) if AC_RE.search(t)]
    out = []
    for i in anchors:
        if book in NO_ACTION_BOOKS:
            # appendix stat tables: title block (name/type/AC/HP) + one table block (abilities to actions)
            blocks = stream[i:i + 2]
            if not any(CHALLENGE_RE.search(t) for _, _, t in blocks):
                raise ValueError(f"{book}: table window at index {i} has no Challenge line")
            out.append((i, stream, blocks))
            continue
        j = i + 1
        while j < len(stream):
            _, size, t = stream[j]
            if AC_RE.search(t) or size >= TITLE_MIN or t.upper().startswith("GAME STATISTICS"):
                break
            if len(t) > 3 and re.sub(r"\s+", "", t).upper() in _KNOWN_TITLES:
                break # spaced-out title of the next monster (below TITLE_MIN): window ends here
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
         r"lawful evil|neutral evil|chaotic evil|any non-lawful alignment|any alignment|unaligned")
SIZE_RE = re.compile(
    r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([A-Za-z'’]+)\s*"
    r"(?:\(([^)]*)\))?\s*[.,\s]*?(" + ALIGN + r")", re.I)
# single-glyph OCR damage attested in the WDH appendix type lines
SIZE_TEXT_FIXES = (("Mediu{n", "Medium"), ("neulral", "neutral"), ("c~aotic", "chaotic"),
                   ("fawful", "lawful"), ("l]uman", "human"))


def norm_type(t):
    t = re.sub(r"[^a-z]", "", t.lower())
    if t in KNOWN_TYPES:
        return t
    m = difflib.get_close_matches(t, KNOWN_TYPES, n=1, cutoff=0.7)
    return m[0] if m else t


def parse_size(seg_text, lead_text, name):
    for txt in (lead_text, seg_text):
        for bad, good in SIZE_TEXT_FIXES:
            txt = txt.replace(bad, good)
        m = SIZE_RE.search(txt)
        if m:
            tags = [x.strip().lower() for x in (m.group(3) or "").split(",") if x.strip()]
            return m.group(1).lower(), norm_type(m.group(2)), tags, m.group(4).lower()
    if name in SIZE_FALLBACK: # appendix entry without a formal type line (Aurinax uses GAME STATISTICS prose)
        return SIZE_FALLBACK[name]
    raise ValueError(f"no size line for {name}")


SIZE_FALLBACK = {"Aurinax": ("medium", "humanoid", ["gold dwarf"], "lawful good")}


ABIL = ["STR", "DEX", "CON", "INT", "WIS", "CHA"]


def parse_abilities(seg_text, name):
    seg_text = seg_text.replace("WIS \n, 7 (+3)", "WIS \n17 (+3)") # Istrid OCR comma for 1
    vals = {}
    for a in ABIL:
        m = re.search(a + r"\s+([0-9lIOSsSW](?:\s*[0-9lIOSsSW])?)\s*[\(\{]", seg_text)
        if m:
            try:
                vals[a.lower()] = int(fix_num(re.sub(r"\s+", "", m.group(1))))
            except ValueError:
                pass
    missing = [a.lower() for a in ABIL if a.lower() not in vals]
    if missing: # WSC appendix ability tables (name row, interleaved value/modifier tokens)
        vals = _table_abilities(seg_text, name) or vals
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
    if not m: # OCR spacing ("l anguages-")
        m = re.search(r"[Ll]\s*anguages[\s\-]*(.*?)(?=Challenge|$)", seg_text, re.I | re.S)
    if not m:
        return []
    s = m.group(1).strip(" .")
    if s in ("-", "--", ""):
        return []
    return [l for l in (p.strip(" .") for p in split_list(s)) if l and l != "-"]


def parse_challenge(seg_text, name):
    seg_text = seg_text.replace("{", "/") # OCR slash in fractions (Volo 1{4)
    m = re.search(r"Challenge\s*([\dSsOoLlIBbJjf/]+)\s*\(([\d, OSsoLlI]+?)\s*XP\)", seg_text, re.I)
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
MID_SPLIT_RE = re.compile(r"(?<=\.) (?=[A-Z][A-Za-z'’\-/ ]{1,40}?\([^)]{1,40}\)\.\s)")
FURNITURE_RE = re.compile(r"[^A-Za-z]{1,5}|[A-Za-z]?\d{1,3}|[\s.,_|~'\"\-+]{0,3}[A-Za-z][\s\d.,_|~'\"\-+]{0,8}")


def norm_header(h):
    h = re.sub(r"\s+", " ", h).strip()
    key = h.replace(" ", "").upper()
    return {"ACTIONS": "ACTIONS", "LEGENDARYACTIONS": "LEGENDARY ACTIONS",
            "LAIRACTIONS": "LAIR ACTIONS", "LAIRTRAITS": "LAIR TRAITS",
            "REGIONALEFFECTS": "REGIONAL EFFECTS", "REACTIONS": "REACTIONS"}[key]


def split_sections(blocks, own_name="", known_uppers=frozenset()):
    cur, kind, out = [], "traits", []
    for _, size, t in blocks:
        t = re.sub(r"(?m)^[ \t]*Actions[ \t]*$", "ACTIONS", t)
        t = re.sub(r"(?m)^[ \t]*Reactions[ \t]*$", "REACTIONS", t)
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




ITEM_RE = re.compile(r"^(?:\d+\.\s*)?((?:\+\d+\s+)?[A-Z][A-Za-z'’\-/ ]{1,48}?(?:\([^)]*\))?)\.\s", re.S)

def is_heading_junk(n):
    s = n.strip()
    return len(s) >= 3 and s == s.upper() and len(s.split()) <= 5


def split_items(texts, drop_headings=False):
    items = []
    for t in texts:
        # stat-table blocks pack several regions (stat lines, Challenge, one-line
        # traits like Reckless/Spellcasting) separated by dash rules; split them first
        # so an item name at a region start is visible to ITEM_RE below.
        chunks = re.split(r"(?m)^[ \t]*-{5,}[ \t]*$", t)
        for chunk in chunks:
            t = re.sub(r"\s+", " ", chunk).strip()
            if not t:
                continue
            pieces = []
            for part in COST_SPLIT_RE.split(t):
                for sub in TAIL_SPLIT_RE.split(part):
                    pieces.extend(MID_SPLIT_RE.split(sub))
            for piece in pieces:
                piece = piece.strip()
                if not piece:
                    continue
                if piece.startswith("•"): # bullet continuations (Spellfire options) belong to the previous item
                    piece = piece[1:].strip()
                    if items:
                        items[-1][1] += " " + piece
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


def _ocr_num(s):
    """OCR-tolerant digit translation for numeric captures."""
    return s.translate(str.maketrans({"l": "1", "I": "1", "S": "5", "O": "0"}))


def parse_attack(text):
    text = text.replace("}", ")").replace("{", "(")
    text = re.sub(r"(?<![\w(])S(?![\w(])", "5", text)
    text = re.sub(r"(\d)\s*C(\d)", r"\1(\2", text) # OCR "(" ("14 C2d8 + 5)")
    m = re.search(r"(Melee or Ranged|Melee|Ranged)\s+(?:Weapon|Spell)?\s*Attack\s*[:~]", text, re.I)
    if not m:
        return None
    kind = {"melee": "melee", "ranged": "ranged", "melee or ranged": "melee-or-ranged"}[m.group(1).lower()]
    mh = re.search(r"([+-])\s*(\d+)\s*to hit", text)
    to_hit = int(mh.group(2)) if mh else 0
    if mh and mh.group(1) == "-":
        to_hit = -to_hit
    atk = {"kind": kind, "toHit": to_hit}
    mr = re.search(r"reach\s+([0-9SlIO]+)\s*ft", text, re.I)
    if mr:
        atk["reach"] = f"{_ocr_num(mr.group(1))} ft."
    gr = re.search(r"range\s+([0-9SlIO ]+?)\s*(?:/\s*([0-9SlIO ]+))?\s*ft", text, re.I)
    if gr:
        r1 = _ocr_num(gr.group(1).replace(" ", ""))
        if gr.group(2):
            atk["range"] = f"{r1}/{_ocr_num(gr.group(2).replace(' ', ''))} ft."
        else:
            atk["range"] = f"{r1} ft."
    mh2 = re.search(r"Hit:\s*(.*)", text, re.I | re.S)
    dmg = []
    if mh2:
        hs = mh2.group(1)
        for dm in re.finditer(r"([\dSlIO]{1,3})\s*(?:\(([^)]+)\))?\s*([A-Za-z]+)\s*damage", hs):
            if dm.group(2) is None: # flat damage without dice ("Hit: 1 piercing damage.")
                dice = str(int(_ocr_num(dm.group(1))))
            else:
                dice = re.sub(r"\s+", "", dm.group(2)).translate(str.maketrans({"l": "1", "I": "1", "S": "5", "O": "0"}))
                dice = re.sub(r"[Jj]", "1", dice)
            if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
                continue
            dmg.append({"dice": dice, "type": dm.group(3).lower()})
        if dmg:
            rest = re.sub(r"[\dSlIO]{1,3}\s*(?:\([^)]+\)\s*)?[A-Za-z]+\s*damage\s*(plus\s*)?", "", hs)
            rest = re.sub(r"\s+", " ", rest).strip(" .")
            if rest and len(rest) > 8:
                atk["extra"] = rest[:150]
    if not dmg:
        return None
    atk["damage"] = dmg
    return atk


ABIL_MAP = {"strength": "str", "dexterity": "dex", "constitution": "con",
            "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
ABIL_FULL = {"str": "Strength", "dex": "Dexterity", "con": "Constitution",
             "int": "Intelligence", "wis": "Wisdom", "cha": "Charisma"}


def _dice_average(dice):
    """Average of a parsed dice expr; books truncate halves (1d6+2 -> 5)."""
    m = re.fullmatch(r"(\d+)(?:d(\d+))?(?:([+-])(\d+))?", dice)
    n = int(m.group(1))
    avg = n * (int(m.group(2)) + 1) // 2 if m.group(2) else n
    if m.group(3):
        avg += int(m.group(4)) if m.group(3) == "+" else -int(m.group(4))
    return avg


def attack_fallback(name, atk, sv):
    """Own-words mechanical rendering of a parsed attack, used only when no authored prose exists.
    Contract: derived strictly from the parsed attack/save structs (numbers exact, no copied sentences)."""
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    rng = atk.get("reach") or atk.get("range") or ""
    hits = "; ".join(f"{_dice_average(d['dice'])} ({d['dice']}) {d['type']}" for d in atk["damage"])
    s = f"{kind} attack ({atk['toHit']:+d} to hit{f', {rng}' if rng else ''}); deals {hits} on a hit."
    if sv:
        s += f" Target must make a DC {sv['dc']} {ABIL_FULL[sv['ability']]} saving throw."
    return s


def parse_save(text):
    m = re.search(r"DC\s*(\d+)\s*([A-Za-z]+)?\s*(?:saving throw|save\b)", text, re.I)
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


NUM_WORDS = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7,
             "eight": 8, "nine": 9, "first": 1, "second": 2, "third": 3, "fourth": 4,
             "fifth": 5, "sixth": 6, "seventh": 7, "eighth": 8, "ninth": 9}
LVL_CAP = r"([\dSlIO]+|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)"
LVL_NC = r"(?:[\dSlIO]+|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)"
ORD = r"(?:st|nd|rd|th)?"
SPELL_FIX = {"prestidigitotion": "prestidigitation", "pres tidigitotion": "prestidigitation",
             "mass s11ggestion": "mass suggestion", "power word st11n": "power word stun",
             "globe of inv11lnerobility": "globe of invulnerability",
             "jlesh to stone": "flesh to stone", "jinger of death": "finger of death"}
def _dehyphen(text):
    """Column breaks hyphenate mid-word ('spellcast- ing', 'mage ar- mor'). Join them first."""
    return re.sub(r"(\w)-\s+(\w)", r"\1\2", text)


def _num_word(s):
    """Level/slot counts may be words ('Third level (three slots)') or OCR digits ('lst', 'Sth')."""
    s = s.strip().lower()
    if s in NUM_WORDS:
        return NUM_WORDS[s]
    m = re.match(r"[\dlIOS]+", s, re.I) # ordinal suffix stays behind: 'lst' -> 'l' -> 1
    if m:
        return int(fix_num(m.group(0)))
    raise ValueError(f"bad count {s!r}")
_SPELL_NAMES = None


def _known_spells():
    """Canonical spell names from data/spells (empty set = files absent, skip validation)."""
    global _SPELL_NAMES
    if _SPELL_NAMES is None:
        import glob as _glob, json as _json, os as _os
        _SPELL_NAMES = set()
        pat = _os.path.join(_os.path.dirname(_os.path.abspath(__file__)), "..", "..", "data", "spells", "*.json")
        for p in _glob.glob(pat):
            try:
                doc = _json.load(open(p, encoding="utf-8"))
            except OSError:
                continue
            for e in doc.get("entries", []):
                if e.get("name"):
                    _SPELL_NAMES.add(e["name"].lower())
    return _SPELL_NAMES


def clean_spell(s):
    """Condensed spell-name cleanup: dehyphenate, strip OCR junk, drop non-spells. None = drop."""
    s = re.sub(r"(\w)-\s+(\w)", r"\1\2", s)
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"^[^A-Za-z']+|[^A-Za-z']+$", "", s)
    s = s.replace("_", "")
    s = re.sub(r"\s*\([^)]*$", "", s) # unclosed qualifier e.g. "levitate (self only"
    s = re.sub(r"\s*\([^)]*\)", "", s).strip()
    if not s:
        return None
    s = SPELL_FIX.get(s, s)
    if s.lower() not in _known_spells():
        toks = s.split(" ") # "thun derous smite" / "modify mem ory": try closing each gap
        hits = []
        for j in range(len(toks) - 1):
            cand = " ".join(toks[:j] + [toks[j] + toks[j + 1]] + toks[j + 2:])
            if cand.lower() in _known_spells():
                hits.append(cand)
        if len(hits) == 1:
            return hits[0]
    if re.search(r"\d", s) or len(s.split()) > 5 or len(s) < 3:
        print(f"SPELL-DROP: {s!r}")
        return None
    known = _known_spells()
    if known and s.lower() not in known:
        print(f"SPELL-DROP unknown: {s!r}")
        return None
    return s


def clean_spell_list(s):
    # spell names contain neither commas nor periods: split on both (OCR drops the space too)
    s = s.replace("protection from evil and good", "protection-from-evil-and-good")
    s = s.replace("detect evil and good", "detect-evil-and-good")
    out = []
    for p in re.split(r",|\.", s):
        p = p.replace("protection-from-evil-and-good", "protection from evil and good")
        p = p.replace("detect-evil-and-good", "detect evil and good")
        c = clean_spell(p)
        if c:
            out.append(c)
            continue
        # merged "spell + lore" piece: salvage the longest known-spell head, then stop at lore
        toks = re.sub(r"\s+", " ", p.strip()).split(" ")
        for k in range(len(toks) - 1, 0, -1):
            import contextlib as _cl, io as _io
            with _cl.redirect_stdout(_io.StringIO()):
                hc = clean_spell(" ".join(toks[:k]))
            if hc and _known_spells() and hc.lower() in _known_spells():
                out.append(hc)
                break
        if len(toks) > 5:
            break
    return out


def _table_abilities(seg_text, name):
    """WSC appendix ability tables: name row then interleaved value/modifier tokens.
    Returns {abil: score} or None. Modifiers must agree with scores (fail loud otherwise)."""
    m = re.search(r"STR\s+DEX\s+CON\s+INT\s+WIS\s+CHA\s+(.*?)(?:-{5,}|$)", seg_text, re.S)
    if not m:
        return None
    toks = re.findall(r"\(?[+-]?\d+\)?", m.group(1).replace("\n", " ").replace("11 (+0) 8 (+1)", "11 (+0) 8 (-1)")) # Guz OCR sign flip; score 8 pins -1
    if len(toks) < 12:
        return None
    vals = [int(t.strip("()")) for t in toks[0::2][:6]]
    mods = [int(t.strip("()")) for t in toks[1::2][:6]]
    if any(not 1 <= v <= 30 for v in vals):
        return None
    import math as _math
    for v, mo in zip(vals, mods):
        if mo != _math.floor((v - 10) / 2):
            raise ValueError(f"{name}: table modifier {mo} disagrees with score {v}")
    return dict(zip([a.lower() for a in ABIL], vals))


def _merge_spell_lists(items):
    """Fold 'Cantrips ...'/slot-level fragments into a preceding (Innate) Spellcasting item.
    Column splits strand the spell list as its own item; the parser needs one body."""
    out = []
    for nm, body in items:
        low = nm.lower()
        if out and out[-1][0].lower().startswith(("spellcasting", "innate spellcasting")) and (
                low.startswith("cantrip") or re.match(r"^[\dliso()]+\s*(st|nd|rd|th)\s*-?level", low) or
                re.match(r"^(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\s+level", low)):
            out[-1][1] += " " + nm + ": " + body
        else:
            out.append([nm, body])
    return out


def parse_innate(text):
    """Parse an Innate Spellcasting trait body into a spellcasting dict."""
    text = _dehyphen(text)
    m = re.search(r"spellcast\s*-?\s*ing ability is\s+([A-Za-z]+)\s*[\(\{]spell save DC\s+(\d+)", text, re.I)
    if not m:
        return None
    sc = {"ability": ABIL_MAP[m.group(1).lower()], "dc": int(m.group(2)), "atWill": [], "perDay": {}}
    ma = re.search(r"At will:\s*(.*?)(?=\d+\s*[Jjf/]?\s*day each:|$)", text, re.I | re.S)
    if ma:
        sc["atWill"] = clean_spell_list(ma.group(1))
    for md in re.finditer(r"(\d+)\s*[Jjf/]?\s*day each:\s*([^:]+?)(?=\d+\s*[Jjf/]?\s*day each:|$)", text, re.I | re.S):
        sc["perDay"][f"{md.group(1)}/day"] = clean_spell_list(md.group(2))
    return sc


def parse_class_spells(text):
    text = _dehyphen(text)
    m = re.search(LVL_CAP + r"\s*" + ORD + r"[ -]?level spellcaster", text, re.I)
    lvl = _num_word(m.group(1)) if m else None
    m = re.search(r"spellcast\s*-?\s*ing ability is\s+([A-Za-z]+)\s*[\(\{]spell save DC\s+(\d+),(?:\s*spell attacks)?\s*\+(\d+) to hit", text, re.I)
    if not m:
        m2 = re.search(r"spellcast\s*-?\s*ing ability is\s+([A-Za-z]+)\s*[\(\{]spell save DC\s+(\d+)", text, re.I)
        if not m2:
            return None
        sc = {"ability": ABIL_MAP[m2.group(1).lower()], "dc": int(m2.group(2)), "bySlotLevel": {}}
    else:
        sc = {"ability": ABIL_MAP[m.group(1).lower()], "dc": int(m.group(2)),
              "attackBonus": int(m.group(3)), "bySlotLevel": {}}
    if lvl:
        sc["casterLevel"] = lvl
    mc = re.search(r"Cantrips\s*[\(\{]\s*at will\s*[\)\}\]]?\s*[:.]\s*(.*?)(?=" + LVL_NC + r"\s*" + ORD + r"\s*level|$)", text, re.I | re.S)
    if mc:
        sc["atWill"] = clean_spell_list(mc.group(1))
    for ms in re.finditer(LVL_CAP + r"\s*" + ORD + r"\s*level\s*\(([^)]*?)\)\s*[:.]?\s*(.*?)(?=" + LVL_NC + r"\s*" + ORD + r"\s*level|$)", text, re.I | re.S):
        ln = _num_word(ms.group(1))
        paren = ms.group(2)
        spells = clean_spell_list(ms.group(3))
        if re.search(r"at will", paren, re.I):
            sc.setdefault("atWill", []).extend(spells) # schema has no at-will slot counts; names preserved
        else:
            sm = re.search(r"(\d+|one|two|three|four|five|six|seven|eight|nine)\s*slots?", paren, re.I)
            slots = _num_word(sm.group(1)) if sm else 0
            sc["bySlotLevel"][str(ln)] = {"slots": slots, "spells": spells}
    return sc if (sc["bySlotLevel"] or sc.get("atWill")) else None



def prose(summaries, name, group, item):
    """Author-condensed text for one trait/action/reaction/legendary item.
    Falls back to the unit-shared _common section for mechanically identical traits."""
    for scope in (summaries.get(name, {}), summaries.get("_common", {})):
        try:
            return scope[group][item]
        except KeyError:
            pass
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
                items = _merge_spell_lists(items)
                entry.setdefault("traits", [])
                for n, t in items:
                    if re.match(r"^(STR|DEX|CON|INT|WIS|CHA|Speed|Hit|Armor|Saving Throws|Skills|Damage |Condition Immunities|Senses|Languages|Challenge)", n):
                        continue
                    if re.match(r"^Challenge\b", t[:20]) or re.match(r"^Challenge\b", n):
                        continue
                    if n.lower().startswith("innate spellcasting"):
                        sc = parse_innate(t)
                        if sc:
                            entry["spellcasting"] = sc
                            entry["traits"].append({"name": "Innate Spellcasting", "text": prose(summaries, name, "traits", "Innate Spellcasting")})
                        continue
                    if n.lower().startswith("spellcasting"):
                        sc = parse_class_spells(t)
                        if sc:
                            entry["spellcasting"] = sc
                            entry["traits"].append({"name": "Spellcasting", "text": prose(summaries, name, "traits", "Spellcasting")})
                        continue
                    if n == "Multiattack" or parse_attack(t) is not None:
                        # OCR column artifact: an action parsed into the traits stream.
                        entry.setdefault("actions", [])
                        nn, rech = parse_recharge(n)
                        try:
                            txt = prose(summaries, name, "actions", nn)
                        except KeyError:
                            atk0 = parse_attack(t)
                            if atk0 is None or atk0.get("extra"):
                                raise
                            txt = attack_fallback(nn, atk0, parse_save(t))
                        d = {"name": nn, "text": txt}
                        atk = parse_attack(t)
                        if atk:
                            d["attack"] = atk
                        sv = parse_save(t)
                        if sv:
                            d["save"] = sv
                        if rech:
                            d["recharge"] = rech
                        entry["actions"].append(d)
                        continue
                    entry["traits"].append({"name": n, "text": prose(summaries, name, "traits", n)})
            elif kind == "actions":
                entry.setdefault("actions", [])
                for n, t in items:
                    nn, rech = parse_recharge(n)
                    try:
                        txt = prose(summaries, name, "actions", nn)
                    except KeyError:
                        atk0, sv0 = parse_attack(t), parse_save(t)
                        if atk0 is None or atk0.get("extra"):
                            raise  # non-attack or rider actions need authored prose
                        txt = attack_fallback(nn, atk0, sv0)
                    d = {"name": nn, "text": txt}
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
                    try:
                        txt = prose(summaries, name, "reactions", nn)
                    except KeyError:
                        atk0 = parse_attack(t)
                        if atk0 is None or atk0.get("extra"):
                            raise # non-attack or rider reactions need authored prose
                        txt = attack_fallback(nn, atk0, parse_save(t))
                    d = {"name": nn, "text": txt}
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if rech:
                        d["recharge"] = rech
                    entry["reactions"].append(d)
            elif kind == "legendary":
                lm = re.search(r"take (\d+) legendary actions", "\n".join(texts))
                if not lm:
                    raise ValueError(f"{name}: legendary section without per-round count")
                leg = {"perRound": int(lm.group(1)), "actions": []}
                for n, t in items:
                    nn = re.sub(r"\s*\(Costs? (\d+) Actions?\)\s*$", "", n)
                    cm = re.search(r"\(Costs? (\d+) Actions?\)\s*$", n)
                    d = {"name": nn, "text": prose(summaries, name, "legendary", nn)}
                    atk = parse_attack(t)
                    if atk:
                        d["attack"] = atk
                    sv = parse_save(t)
                    if sv:
                        d["save"] = sv
                    if cm:
                        d["cost"] = int(cm.group(1))
                    leg["actions"].append(d)
                entry["legendary"] = leg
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
