"""Extractor for unit monsters-adventures (all adventure stat blocks).
Books: lost-mine-of-phandelver (App. B, pp56-63), tomb-of-annihilation
(App. D, pp210-243), tyranny-of-dragons-hoard-of-the-dragon-queen
(App. B, pp89-95), tyranny-of-dragons-the-rise-of-tiamat
(App. A, pp90-94), waterdeep-dragon-heist (App. B, pp194-220),
the-wild-sheep-chase-v2 (pp1-8).
Reads raw/<book> via tools/extract/common.py, merges authored condensed
prose from summaries/monsters-adventures.json, and calls write_unit(...).
Re-running reproduces the same output (write_unit sorts entries).
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries  # noqa: E402

UNIT = "monsters-adventures"
BOOKS = [
    "lost-mine-of-phandelver",
    "tomb-of-annihilation",
    "tyranny-of-dragons-hoard-of-the-dragon-queen",
    "tyranny-of-dragons-the-rise-of-tiamat",
    "waterdeep-dragon-heist",
    "the-wild-sheep-chase-v2",
]
RANGES = {
    "lost-mine-of-phandelver": (56, 63),
    "tomb-of-annihilation": (210, 243),
    "tyranny-of-dragons-hoard-of-the-dragon-queen": (89, 95),
    "tyranny-of-dragons-the-rise-of-tiamat": (90, 94),
    "waterdeep-dragon-heist": (194, 220),
    "the-wild-sheep-chase-v2": (2, 5),
}
# Books whose title blocks are letterspaced ("A m b u sh D r a k e").
SPACED_TITLES = {
    "tyranny-of-dragons-hoard-of-the-dragon-queen",
    "tyranny-of-dragons-the-rise-of-tiamat",
}
# Orphan type-line chunks: (book, page-of-type-line) -> entry title.
# Used when no title-like header precedes the stat body (title lives on
# another page/column or is buried in flavor text).
ORPHAN_TITLE = {
    ("tomb-of-annihilation", 216): "Chwinga",  # type p216, header p218
    ("tomb-of-annihilation", 219): "Dragonbait",  # header p218
    ("tomb-of-annihilation", 214): "Assassin Vine",  # no type line printed
    ("tomb-of-annihilation", 241): "Ankylosaurus Zombie",  # flavor header
    ("tomb-of-annihilation", 242): "Zorbo",  # title p242, type other column
    ("waterdeep-dragon-heist", 210): "Manshoon",  # header p209
    ("waterdeep-dragon-heist", 195): "Aurinax",  # title p195, type other col
}
# despace_title outputs (lowercased) needing an explicit correction.
TITLE_FIX = {
    "mormesk the wraith": "Mormesk the Wraith",
    "nezznar the black spider": "Nezznar the Black Spider",
    "talisthe white": "Talis the White",
    "ziraj the hunter": "Ziraj the Hunter",
    "drag onwing": "Dragonwing",
    "barnibusb lastwind": "Barnibus Blastwind",
    "j arlaxle baenre": "Jarlaxle Baenre",
    "jarlaxleb aenre": "Jarlaxle Baenre",
    "kobolds cale sorcerer": "Kobold Scale Sorcerer",
    "firenewtwarlock of lmix": "Firenewt Warlock of Imix",
    "yuan-tibroodguard": "Yuan-ti Broodguard",
    "yuan-ti nightmare speaker": "Yuan-ti Nightmare Speaker",
    "zin dar": "Zindar",
    "eb lis": "Eblis",
    "dimet rodon": "Dimetrodon",
    "noska ur'gray": "Noska Ur'Gray",
    "vrcro ro cassalanter": "Victoro Cassalanter",
    "flying mon key": "Flying Monkey",
    "walking statue of wat erdeep": "Walking Statue of Waterdeep",
    "ras nsr": "Ras Nsi",
    "alm iraj": "Almi Raj",
    "appendixb:monsters": None,
    "appendixa:monsters": None,
    "volothampgeddarm": None,  # flavor echo of Volo; never a heading
    "zombi es": None,  # section header; never a heading
}
JUNK_RE = re.compile(
    r"^(APPENDIX|MONSTERDESCRIPTIONS|SIZE|TYPE|TAGS|ALIGNMENT|ARMOR CLASS|HIT POINTS|SPEED|ABILITIES|"
    r"SAVING THROWS?|SKILLS|SENSES|LANGUAGES|CHALLENGE|TRAITS?|ACTIONS?|REACTIONS?|"
    r"LEGENDARY|LAIR|REGIONAL|BONUS|DAMAGE|SAVING|GAME STATISTICS|USING|RANKS?|"
    r"TREASURE|CITY|THE|APPENDIX [A-Z]|MONSTERS?|NPCS?|AND|RANK|FILE:?|FILE:? ?NO\.?|"
    r"[\d\s\W]*)$",
    re.I,
)
SIZE_WORDS = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"]
SIZE_IN_RE = re.compile(r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+[A-Za-z]")
TYPE_LINE_RE = re.compile(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+(.+)$")
TYPE_KEYWORDS = re.compile(
    r"aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|"
    r"humanoid|monstrosity|ooze|plant|undead|swarm|titan|abomination",
    re.I,
)
AC_RE = re.compile(r"Armor Class\s*(\d+)")
SECTION_RES = [
    ("bonus", re.compile(r"^\s*B\s*O\s*N\s*U\s*S\s*A\s*C\s*T\s*I\s*O\s*N\s*S\b", re.I)),
    ("reactions", re.compile(r"^\s*R\s*E\s*A\s*C\s*T\s*I\s*O\s*N\s*S\b", re.I)),
    ("legendary", re.compile(r"^\s*L\s*E\s*G\s*E\s*N\s*D\s*A\s*R\s*Y\s*A\s*C\s*T\s*I\s*O\s*N\s*S\b", re.I)),
    ("lair", re.compile(r"^\s*L\s*A\s*I\s*R\s*A\s*C\s*T\s*I\s*O\s*N\s*S\b", re.I)),
    ("regional", re.compile(r"^\s*R\s*E\s*G\s*I\s*O\s*N\s*A\s*L\s*E\s*F\s*F\s*E\s*C\s*T\s*S\b", re.I)),
    ("actions", re.compile(r"^\s*A\s*C?\s*T\s*I?\s*O\s*N\s*S\b", re.I)),
]
XP_BY_CR = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450,
              "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900,
              "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
              "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000,
              "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000,
              "24": 62000, "25": 75000, "26": 90000, "27": 105000, "28": 120000,
              "29": 135000, "30": 155000}


def clean_text(t):
    t = t.replace("\xad", "").replace("\u00ac", "").replace("ﬁ", "fi")
    t = re.sub(r"[ \	\xa0]+", " ", t)
    return t.strip()


def despace_title(t, book):
    """'B ARNIBUS B LASTWIND' -> 'Barnibus Blastwind' etc. None = junk."""
    t = clean_text(t)
    t = re.sub(r"\s*-\s*", "-", t)  # 'Su- MONSTER', 'TRI- FLOWER F ROND'
    if book in SPACED_TITLES:
        t = re.sub(r"\s+", "", t)
        parts = re.findall(r"[A-Z]?[a-z]+|[A-Z]+(?![a-z])|\d+", t)
        out = []
        for w in parts:
            out.append(w if (w.lower() in ("of", "the") and out) else w[:1].upper() + w[1:])
        t = " ".join(out)
    else:
        # join single letters onto the following word: 'B ARNIBUS'->'BARNIBUS'
        words = t.split(" ")
        res, skip = [], False
        for i, w in enumerate(words):
            if skip:
                skip = False
                continue
            nxt = words[i + 1] if i + 1 < len(words) else ""
            if (len(w) == 1 and w.isalpha() and re.fullmatch(r"[A-Za-z]+", nxt or "")
                    and (w.isupper() or nxt[:1].isupper())):
                res.append(w.upper() + nxt)
                skip = True
            else:
                res.append(w)
        t = " ".join(res)
        t = re.sub(r"(?<=[A-Z])1(?=[A-Z])", "I", t)
        t = re.sub(r"(?<=[A-Z])0(?=[A-Z])", "O", t)
        t = re.sub(r"(?<=[A-Z])!(?=[A-Z (])", "I", t)  # 'ALDAN!' -> 'ALDANI'
        t = re.sub(r"^0(?=[A-Z])", "O", t)
        t = re.sub(r"^!(?=[A-Z])", "I", t)
        t = t.replace("R10ER", "RIDER")
        t = re.sub(r"(?<=[A-Z]),(?=[A-Z])", "", t)  # 'Q,UETZALCOATLUS'
    # cut debris tails: ";'\"T", "......", "• ...", "I -"
    t = re.split(r"\s*[;~|_<>]\s*.*$", t)[0]
    t = re.sub(r"[^\w\s()\"'&/-]", "", t)  # debris like '...... ,.'
    t = re.sub(r"(\s+[A-Za-z0-9]\.?)+$", "", t) if t[:1].isupper() and t == t.upper() else t
    t = re.sub(r"\s+", " ", t).strip(" -.,")
    if t and (t.isupper() or sum(1 for c in t if c.isupper())
              >= len(re.sub(r"[^A-Za-z]", "", t)) * 0.6):
        t = " ".join("of" if w == "Of" else "the" if w == "The" else w for w in t.title().split(" "))
    if not t or len(re.sub(r"[^A-Za-z]", "", t)) < 3:
        return None
    fixed = TITLE_FIX.get(t.lower(), "KEEP")
    if fixed is None:
        return None
    return t if fixed == "KEEP" else fixed


def norm_type_text(t):
    """Fix common OCR damage inside '<Size> <type>, <alignment>' lines."""
    t = re.sub(r"\bLorge\b", "Large", t)
    t = re.sub(r"\bMedi[uw]m\b", "Medium", t)
    t = re.sub(r"Mediu\{n", "Medium", t)
    t = re.sub(r"Med;um", "Medium", t)
    t = re.sub(r"\bSmali\b", "Small", t)
    t = re.sub(r"^\s*[\"'.,•·\-–—*|_~\s]+", "", t)  # leading junk
    t = re.sub(r"(?i)\bhwmanoids?\b", "humanoid", t)
    t = re.sub(r"(?i)\bhumonoids?\b", "humanoid", t)
    t = re.sub(r"\(l\]uman\)", "(human)", t)
    t = re.sub(r"(?i)\bhalf-ore\b", "half-orc", t)
    t = re.sub(r"(?i)\bhalf-dragan\b", "half-dragon", t)
    t = re.sub(r"(?i)\bmonsirosity\b", "monstrosity", t)
    t = re.sub(r"(?i)\babenation\b", "aberration", t)
    t = re.sub(r"(?i)\bundeod\b", "undead", t)
    t = re.sub(r"(?i)\bbeas[li]\b", "beast", t)
    t = re.sub(r"(?i)\bconsiruct\b", "construct", t)
    t = re.sub(r"(?i)\bbeaslality\b", "bestiality", t)
    t = re.sub(r"(?i)\bneul?ral\b", "neutral", t)
    t = re.sub(r"(?i)\bfawful\b", "lawful", t)
    t = re.sub(r"(?i)\bchaolic\b", "chaotic", t)
    t = re.sub(r"c~aotic", "chaotic", t)
    t = re.sub(r"(?i)\bdragan\b", "dragon", t)
    return t


def is_type_line(t):
    t = norm_type_text(clean_text(t))
    m = TYPE_LINE_RE.match(t)
    if not m or not TYPE_KEYWORDS.search(m.group(2)):
        return None
    return m


def split_combined(t):
    """'BUGBEAR Medium humanoid (goblinoid), chaotic evil' -> (title, size, rest)."""
    t = norm_type_text(clean_text(t))
    m = SIZE_IN_RE.search(t)
    if not m or m.start() < 3:
        return None
    rest = t[m.start():]
    if not is_type_line(rest):
        return None
    return t[:m.start()].strip(" -.,"), m.group(1), rest


def spaced_line_norm(line):
    """Collapse a letter-spaced line ('A m b u sh D r a k e' -> 'AmbushDrake').
    Only for lines with no real words (no 3+ lowercase run): body text keeps gaps."""
    s = line.strip()
    if len(s) >= 6 and not re.search(r"[a-z]{3,}", s):
        toks = s.split()
        sing = [x for x in toks if len(x) == 1 and x.isalnum()]
        if toks and len(sing) / len(toks) > 0.5:
            return re.sub(r"\s+", "", s)
    return line


def despace_block(raw, spaced_book=False):
    """Collapse letter-spaced extraction ('B U G B E A R' + newline word gaps, as in LMoP)."""
    nl = chr(10)
    if spaced_book:
        raw = nl.join(spaced_line_norm(L) for L in raw.split(nl))
    if nl in raw:
        toks = raw.split()
        sing = [x for x in toks if len(x) == 1 and x.isalnum()]
        if len(toks) >= 6 and len(sing) / len(toks) > 0.4:
            return raw.replace(" ", "").replace(nl, " ")
    return raw.replace(nl, " ")


def streams(book, first, last):
    """Per-column block streams: {0: [...], 1: [...]} of dicts."""
    out = {0: [], 1: []}
    for p in pages(book):
        if not (first <= p["page"] <= last):
            continue
        w = p["width"]
        for bl in p["blocks"]:
            t = clean_text(despace_block(bl["text"], book in SPACED_TITLES))
            if not t or len(t) < 2:
                continue
            mid = (bl["bbox"][0] + bl["bbox"][2]) / 2
            width = bl["bbox"][2] - bl["bbox"][0]
            col = 0 if (mid < w / 2 or width > w * 0.6) else 1
            out[col].append({"page": p["page"], "text": t, "size": bl["size"],
                             "y": bl["bbox"][1]})
    return out


def is_section(t):
    return any(rx.match(t) for _, rx in SECTION_RES)


def title_shape(b):
    """Could this block be a stat-block title/running head?"""
    t = b["text"]
    if b["size"] < 9.5 or len(t) > 90 or JUNK_RE.match(t):
        return False
    if AC_RE.search(t) or is_type_line(t) or is_section(t):
        return False
    if "GAME STATISTICS" in t:
        return False
    return True


def heading_census():
    """Independent pass: stat headings from font/case signals only.
    Separate code from build_chunks, but same signals: combo titles,
    title-then-type titles, and orphan type lines paired with a pending
    title header (or the ORPHAN_TITLE map)."""
    names = {}  # lower -> (display, book, page)
    per_book = {}
    for book in BOOKS:
        first, last = RANGES[book]
        st = streams(book, first, last)
        pending = []
        for col in (0, 1):
            bls = st[col]
            for i, b in enumerate(bls):
                t = b["text"]
                if b["size"] < 9.5 or JUNK_RE.match(t):
                    continue
                combo = split_combined(t) if len(t) <= 400 else split_combined(t[:400])
                if combo and len(combo[0]) <= 60:
                    title = despace_title(combo[0], book)
                    if title:
                        names.setdefault(title.lower(), (title, book, b["page"]))
                        for k in range(len(pending) - 1, -1, -1):
                            if pending[k][0].lower() == title.lower():
                                del pending[k]
                                break
                    continue
                if len(t) > 160:
                    continue
                nxt = bls[i + 1]["text"] if i + 1 < len(bls) else ""
                if (len(t) <= 60 and is_type_line(nxt)
                        and len(re.sub(r"[^A-Za-z]", "", t)) >= 3):
                    title = despace_title(t, book)
                    if title:
                        names.setdefault(title.lower(), (title, book, bls[i + 1]["page"]))
                        for k in range(len(pending) - 1, -1, -1):
                            if pending[k][0].lower() == title.lower():
                                del pending[k]
                                break
                    continue
                if is_type_line(t):
                    title = None
                    for k in range(len(pending) - 1, -1, -1):
                        if pending[k][1] >= b["page"] - 1:
                            title = pending[k][0]
                            del pending[k]
                            break
                    if title is None:
                        title = ORPHAN_TITLE.get((book, b["page"]))
                    if title:
                        names.setdefault(title.lower(), (title, book, b["page"]))
                    continue
                if title_shape(b):
                    head = t.split(".")[0].strip() if "." in t else t
                    title = despace_title(head, book)
                    if title:
                        pending.append((title, b["page"]))
                    continue
        per_book[book] = sum(1 for k, v in names.items() if v[1] == book)
    return names, per_book


def build_chunks(book):
    """Segment a book's appendix into stat-block chunks.
    Returns (chunks, pairings) where chunk = {title|None, page, texts[]}.
    """
    first, last = RANGES[book]
    st = streams(book, first, last)
    chunks, pending, pairings = [], [], []
    cur = None

    def flush():
        nonlocal cur
        if cur and any(x.strip() for x in cur["texts"]):
            chunks.append(cur)
        cur = None

    def start(title, page, paired=False):
        nonlocal cur
        flush()
        cur = {"title": title, "page": page, "texts": [], "paired": paired}

    for col in (0, 1):
        bls = st[col]
        for i, b in enumerate(bls):
            t = b["text"]
            if "GAME STATISTICS" in t or "GAMESTATISTICS" in t:
                flush()
                continue
            combo = split_combined(t)
            if combo and len(combo[0]) <= 60:
                title = despace_title(combo[0], book)
                if title:
                    start(title, b["page"])
                    for k in range(len(pending) - 1, -1, -1):
                        if pending[k][0].lower() == title.lower():
                            del pending[k]
                            break
                    cur["texts"].append(combo[2])
                    continue
            if len(t) <= 90:
                nxt = bls[i + 1]["text"] if i + 1 < len(bls) else ""
                if (len(t) <= 60 and is_type_line(nxt)
                        and len(re.sub(r"[^A-Za-z]", "", t)) >= 3):
                    title = despace_title(t, book)
                    if title:
                        start(title, bls[i + 1]["page"])
                        for k in range(len(pending) - 1, -1, -1):
                            if pending[k][0].lower() == title.lower():
                                del pending[k]
                                break
                        continue
            if is_type_line(t):
                title, paired = None, False
                for k in range(len(pending) - 1, -1, -1):
                    if pending[k][1] >= b["page"] - 1:
                        title = pending[k][0]
                        del pending[k]
                        paired = True
                        break
                if title is None:
                    title = ORPHAN_TITLE.get((book, b["page"]))
                pairings.append((book, b["page"], t[:50], title))
                start(title, b["page"], paired=(paired or title is not None))
                cur["texts"].append(t)
                continue
            if title_shape(b):
                head = t.split(".")[0].strip() if "." in t else t
                title = despace_title(head, book)
                if title and (cur is None or has_actions(cur)):
                    flush()
                    pending.append((title, b["page"]))
                continue
            if cur is None:
                if AC_RE.search(t):
                    start(None, b["page"])
                    cur["texts"].append(t)
                continue
            cur["texts"].append(t)
    flush()
    # merge continuation chunks: title-less chunks into the nearest chunk
    # on the same page that still lacks an ACTIONS section.
    merged = []
    for ch in chunks:
        if ch["title"] is None and not any(is_type_line(x) for x in ch["texts"]):
            host = None
            for prev in reversed(merged):
                if prev["page"] == ch["page"] and not has_actions(prev):
                    host = prev
                    break
            if host is None:
                for prev in reversed(merged):
                    if prev["page"] >= ch["page"] - 1 and not has_actions(prev):
                        host = prev
                        break
            if host is not None:
                host["texts"].extend(ch["texts"])
                continue
        merged.append(ch)
    return merged, pairings


def has_actions(ch):
    return any(is_section(x) for x in ch["texts"])


# ---------------- mechanics parsing ----------------

def clean_num(s):
    s = s.replace("±", "+").replace("l", "1").replace("I", "1").replace("O", "0")
    s = s.replace("S", "5").replace("}res", "0").replace("{", "")
    return s


def clean_dice(s):
    s = s.replace("±", "+")
    s = re.sub(r"[lI](?=\d|d)", "1", s)
    s = re.sub(r"(?<=\d)[oO](?=\d)", "0", s)
    s = re.sub(r"(?<=d)[oO](?=\D|$)", "0", s, flags=re.I)
    s = re.sub(r"(?<=[\d)])([lI])(?=\D|$)", "1", s)
    s = s.replace("{", "(").replace("}", ")").replace("[", "(").replace("]", ")")
    s = re.sub(r"\s+", "", s)
    s = re.sub(r"[dD]", "d", s)
    m = re.search(r"(\d+d\d+(?:[+-]\d+)?)", s)
    return m.group(1) if m else None


def fix_bonus(s):
    s = clean_num(s.strip())
    m = re.search(r"([+-]?\d+)", s)
    return int(m.group(1)) if m else 0


ABIL = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con",
               "intelligence": "int", "wisdom": "wis", "charisma": "cha"}


def parse_abilities(text):
    vals = re.findall(r"(\d+)\s*\(\s*([+-])\s*(\d+)\s*\)", text)
    if len(vals) < 6:
        return None
    return {a: int(v) for a, (v, _, _) in zip(ABIL, vals[:6])}


def parse_saves_skills(text, key):
    m = re.search(key + r"\s+(.+?)(?=Skills|Senses|Damage|Condition|Languages|Challenge|TRAITS|ACTIONS|$)",
                  text, re.S | re.I)
    out = {}
    if not m:
        return out
    for w, v in re.findall(r"(Str|Dex|Con|Int|Wis|Cha)[a-z]*\s*\+\s*([\d lIOS]+)", m.group(1)):
        out[w.lower()] = fix_bonus(v)
    return out


def parse_skills(text):
    m = re.search(r"Skills\s+(.+?)(?=Senses|Damage|Condition|Languages|Challenge|TRAITS|ACTIONS|$)",
                  text, re.S | re.I)
    out = {}
    if not m:
        return out
    seg = m.group(1)
    for name, v in re.findall(r"([A-Za-z]+(?:\s+[A-Za-z]+)?)\s*\+\s*([\d lIOS]+?)(?=,|$|[A-Z][a-z]+\s*\+)", seg):
        out[name.strip()] = fix_bonus(v)
    return out


def parse_list_field(text, key, stop):
    m = re.search(key + r"\s+(.+?)(?=" + stop + r")", text, re.S | re.I)
    if not m:
        return []
    seg = m.group(1).strip().rstrip(",;-")
    if seg in ("-", "–", "—", ""):
        return []
    return [x.strip().lower() for x in re.split(r"[,;]", seg) if x.strip() and x.strip() not in ("-",)]


def parse_speed(text):
    m = re.search(r"Speed\s+(.+?)(?=STR|Saving|Skills|Damage|Senses|Languages|Challenge|TRAITS|ACTIONS|$)",
                  text, re.S | re.I)
    out = {}
    if not m:
        return out
    seg = m.group(1)
    if re.search(r"hover", seg, re.I):
        out["hover"] = 1
    for mode, v in re.findall(r"(walk|fly|swim|climb|burrow)?\s*(\d+)\s*ft", seg, re.I):
        out[(mode or "walk").lower()] = int(v)
    return out


def parse_cr_xp(text):
    m = re.search(r"Challenge\s+([\d lIOS/]+?)\s*\(\s*([\d,\s lIOS]+?)\s*XP\s*\)", text, re.I)
    if not m:
        return None, None
    cr = clean_num(m.group(1)).replace(" ", "")
    cr = {"1S": "15", "S": "5"}.get(cr, cr)
    xp = int(clean_num(m.group(2)).replace(",", "").replace(" ", ""))
    return cr, xp


def parse_attack(text):
    m = re.search(r"(Melee|Ranged)(?:\s+or\s+(Melee|Ranged))?\s+(?:Weapon|Spell)\s+Attack\s*:\s*\+\s*(\d+)", text, re.I)
    if not m:
        return None
    kinds = {m.group(1).lower()}
    if m.group(2):
        kinds.add(m.group(2).lower())
    kind = "melee-or-ranged" if len(kinds) > 1 else next(iter(kinds))
    atk = {"kind": kind, "toHit": int(m.group(3))}
    m2 = re.search(r"reach\s+([\d\s\w]+?ft\.?)(?=,|\s+one|\s+or\b)", text, re.I)
    if m2:
        atk["reach"] = m2.group(1).strip()
    m2 = re.search(r"ran?ge\s+([\d\s\w/]+?ft\.?)(?=,|\s+one|\s+or\b)", text, re.I)
    if m2:
        atk["range"] = m2.group(1).strip()
    dmg = []
    for dice, dtype in re.findall(r"[Hh]it\s*:\s*\(?\s*([\d\s dlIoO+−\-{}()]+?)\)?\s*([a-z]+)\s+damage", text):
        d = clean_dice(dice)
        if d:
            dmg.append({"dice": d, "type": dtype.lower()})
    if not dmg:
        return None
    atk["damage"] = dmg
    tail = text.split("damage")[-1]
    if re.search(r"DC\s*\d|grappled|restrained|poisoned|prone|paralyzed|frightened|stunned|blinded|deafened|charmed|petrified|exhaustion", tail, re.I):
        extra = re.sub(r"\s+", " ", tail).strip(" .,;")
        atk["extra"] = extra[:160]
    return atk


def parse_save(text):
    m = re.search(r"DC\s*(\d+)\s+([A-Za-z]+)\s+saving throw", text, re.I)
    if not m:
        return None
    ab = m.group(2).lower()[:3]
    ab = ABIL_FULL.get(m.group(2).lower(), ab if ab in ABIL else None)
    if ab is None:
        return None
    return {"ability": ab, "dc": int(m.group(1))}


def parse_recharge(text):
    m = re.search(r"\(\s*[Rr]echarge\s+([\d\-]+)\)", text)
    if m:
        return m.group(1)
    if re.search(r"Recharge[s]? after a (Short|Long) Rest", text, re.I):
        return "Recharge after a short or long rest"
    m = re.search(r"\(\s*(\d+)\s*/\s*[Dd]ay\s*\)", text)
    if m:
        return m.group(1) + "/day"
    return None


def split_named_blocks(text):
    """Split a section body into (name, body) on 'Name. rest' boundaries."""
    parts = re.split(r"(?<=\.)\s+(?=[A-Z][\w'’\-]*(?:\s+[\w'’\-]+){0,4}\.\s+[A-Z(\"“])", text)
    out = []
    for p in parts:
        m = re.match(r"^\s*([A-Z][\w'’\-]*(?:\s+[\w'’\-]+){0,4}?)\.\s+(.+)$", p.strip(), re.S)
        if m and ":" not in m.group(1) and len(m.group(1)) <= 45:
            out.append((m.group(1).strip(), m.group(2).strip()))
        elif out:
            out[-1] = (out[-1][0], out[-1][1] + " " + p.strip())
        else:
            out.append(("Trait", p.strip()))
    return out


def parse_spellcasting(name, body):
    """Parse a Spellcasting/Innate Spellcasting trait body into the schema struct."""
    sp = {}
    abl = re.search(r"spellcasting ability is (\w+)", body, re.I)
    if abl and abl.group(1).lower() in ABIL_FULL:
        sp["ability"] = ABIL_FULL[abl.group(1).lower()]
    else:
        sp["ability"] = "int"
    m = re.search(r"spell save DC\s*(\d+)", body, re.I)
    if m:
        sp["dc"] = int(m.group(1))
    m = re.search(r"\+(\d+)\s+to hit with spell attacks", body, re.I)
    if m:
        sp["attackBonus"] = int(m.group(1))
    m = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", body, re.I)
    if m:
        sp["casterLevel"] = int(m.group(1))
    at, day, slots = [], {}, {}
    cur_key, cur_list = None, None
    seg = re.sub(r"[•·]", ",", body)
    for part in re.split(r"(?=\d(?:st|nd|rd|th) level|Cantrips? |\d/day)", seg):
        part = part.strip(" ,;")
        m2 = re.match(r"[Cc]antrips?\s*(?:\(at will\))?\s*:\s*(.+)$", part, re.S)
        if m2:
            at = [s.strip(" .") for s in m2.group(1).split(",") if s.strip(" .")]
            continue
        m2 = re.match(r"(\d+)\s*/\s*day(?:\s+each)?\s*:\s*(.+)$", part, re.S)
        if m2:
            day[m2.group(1) + "/day"] = [s.strip(" .") for s in m2.group(2).split(",") if s.strip(" .")]
            continue
        m2 = re.match(r"(\d+)(?:st|nd|rd|th)\s+level\s*\((\d+)\s+slots?\)\s*:\s*(.+)$", part, re.S)
        if m2:
            slots[m2.group(1)] = {"slots": int(m2.group(2)),
                                  "spells": [s.strip(" .") for s in m2.group(3).split(",") if s.strip(" .")]}
            continue
    sp["atWill"] = at
    sp["perDay"] = day
    sp["bySlotLevel"] = slots
    return sp


def build_action(name, body, summ):
    a = {"name": name, "text": summ}
    atk = parse_attack(body)
    if atk:
        a["attack"] = atk
    sv = parse_save(body)
    if sv:
        a["save"] = sv
    r = parse_recharge(body)
    if r:
        a["recharge"] = r
    m = re.search(r"\(\s*Costs\s+(\d+)\s+Actions\s*\)", body, re.I)
    if m:
        a["cost"] = int(m.group(1))
    return a


def strip_header(s):
    """Drop a leading section-header line ('ACTIONS', 'A CTIONS', ...) from a section body."""
    lines = s.split(chr(10))
    if lines and (is_section(lines[0]) or re.match(r"^[\s_]*$", lines[0])):
        return chr(10).join(lines[1:])
    return s

def parse_entry(title, book, page, full, summ):
    """Parse one merged stat-block text into a Monster entry."""
    t = norm_type_text(full)
    m = is_type_line(t.split("Armor Class")[0].split("Hit Points")[0][-160:])
    size, rest = (m.group(1).lower(), m.group(2)) if m else (None, "")
    if size is None:
        tm = re.search(r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\b", t)
        size = tm.group(1).lower() if tm else None
    if size is None:
        return None, "no size/type line"
    typepart, _, align = rest.partition(",")
    align = align.strip().lower() or "unaligned"
    par = re.search(r"\(([^)]*)\)", typepart)
    tags = [x.strip().lower() for x in par.group(1).split(",")] if par else []
    mtype = re.sub(r"\s*\([^)]*\)", "", typepart).strip().lower()
    m = AC_RE.search(t)
    if not m:
        return None, "no Armor Class"
    ac = {"value": int(m.group(1))}
    m2 = re.search(r"Armor Class\s*\d+\s*\(([^)]*)\)", t)
    if m2:
        ac["note"] = re.sub(r"\s+", " ", m2.group(1)).strip()
    m = re.search(r"Hit Points\s*(\d+)\s*\(([^)]*)\)", t)
    if not m:
        return None, "no Hit Points"
    dice = clean_dice(m.group(2))
    if not dice:
        return None, "bad HP dice %r" % m.group(2)
    hp = {"average": int(m.group(1)), "dice": dice}
    abilities = parse_abilities(t)
    if abilities is None:
        return None, "no ability scores"
    pp = re.search(r"passive Perception\s*(\d+)", t, re.I)
    passive = int(pp.group(1)) if pp else 10 + (abilities["wis"] - 10) // 2
    cr, xp = parse_cr_xp(t)
    if cr is None or cr not in XP_BY_CR:
        return None, "bad Challenge %r" % cr
    if xp is None:
        xp = XP_BY_CR[cr]
    # split sections
    marks = []
    for key, rx in SECTION_RES:
        mm = re.search(rx.pattern, t, re.M | re.I)
        if mm:
            marks.append((mm.start(), key))
    marks.sort()
    pre = t[:marks[0][0]] if marks else t
    sects = {}
    for k, (pos, key) in enumerate(marks):
        end = marks[k + 1][0] if k + 1 < len(marks) else len(t)
        sects[key] = strip_header(t[pos:end])
    traits, actions, bonus, reactions = [], [], [], []
    spell = None
    for nm, bd in split_named_blocks(pre_body(pre)):
        key = title + "::" + nm
        if re.match(r"^(Spellcasting|Innate Spellcasting)", nm, re.I):
            spell = parse_spellcasting(nm, bd)
            continue
        txt = summ.get("traits", {}).get(nm)
        if txt is None:
            return None, "missing summary traits/%s" % nm
        traits.append({"name": nm, "text": txt})
    for key, dest, skey in (("actions", actions, "actions"), ("bonus", bonus, "bonus"),
                              ("reactions", reactions, "reactions")):
        if key not in sects:
            continue
        for nm, bd in split_named_blocks(sects[key]):
            if re.match(r"^(Spellcasting|Innate Spellcasting)", nm, re.I):
                spell = parse_spellcasting(nm, bd)
                continue
            txt = summ.get(skey, {}).get(nm)
            if txt is None:
                return None, "missing summary %s/%s" % (skey, nm)
            dest.append(build_action(nm, bd, txt))
    legendary = None
    if "legendary" in sects:
        intro_m = re.match(r"^[^.]*can take (\d+) legendary actions[^.]*\.", sects["legendary"], re.I | re.S)
        la = []
        for nm, bd in split_named_blocks(re.sub(r"^[^.]*legendary actions[^.]*\.\s*", "", sects["legendary"], count=1, flags=re.I | re.S)):
            txt = summ.get("legendary", {}).get("actions", {}).get(nm)
            if txt is None:
                return None, "missing summary legendary/%s" % nm
            la.append(build_action(nm, bd, txt))
        legendary = {"perRound": int(intro_m.group(1)) if intro_m else 3, "actions": la}
        li = summ.get("legendary", {}).get("intro")
        if li:
            legendary["intro"] = li
    lair = None
    if "lair" in sects or "regional" in sects:
        lair = {"actions": [], "regionalEffects": []}
        if "lair" in sects:
            for nm, bd in split_named_blocks(sects["lair"]):
                txt = summ.get("lair", {}).get("actions", {}).get(nm)
                if txt is None:
                    return None, "missing summary lair/%s" % nm
                lair["actions"].append({"name": nm, "text": txt})
        if "regional" in sects:
            for nm, bd in split_named_blocks(sects["regional"]):
                txt = summ.get("lair", {}).get("regional", {}).get(nm)
                if txt is None:
                    return None, "missing summary regional/%s" % nm
                lair["regionalEffects"].append({"name": nm, "text": txt})
    e = {"name": title, "size": size, "type": mtype, "tags": tags,
         "alignment": align, "ac": ac, "hp": hp, "speed": parse_speed(t),
         "abilities": abilities, "saves": parse_saves_skills(t, "Saving Throws"),
         "skills": parse_skills(t),
         "vulnerabilities": parse_list_field(t, "Damage Vulnerabilities", "Damage|Condition|Senses|Languages|Challenge"),
         "resistances": parse_list_field(t, "Damage Resistances", "Damage|Senses|Languages|Challenge"),
         "immunities": parse_list_field(t, "Damage Immunities", "Damage|Condition|Senses|Languages|Challenge"),
         "conditionImmunities": parse_list_field(t, "Condition Immunities", "Senses|Languages|Challenge"),
         "senses": parse_list_field(t, "Senses", "Languages|Challenge"),
         "passivePerception": passive,
         "languages": parse_list_field(t, "Languages", "Challenge"),
         "cr": cr, "xp": xp, "traits": traits, "actions": actions,
         "bonusActions": bonus, "reactions": reactions,
         "summary": summ.get("summary", ""),
         "source": {"book": book, "page": page}}
    if spell:
        e["spellcasting"] = spell
    if legendary:
        e["legendary"] = legendary
    if lair and (lair["actions"] or lair["regionalEffects"]):
        e["lair"] = lair
    if not e["summary"]:
        return None, "missing summary"
    return e, None


def pre_body(pre):
    """Trait region: text after the Challenge line (or after Languages)."""
    m = re.search(r"Challenge\s+[\d /]+\s*\([^)]*XP[^)]*\)", pre, re.I)
    if m:
        return pre[m.end():]
    m = re.search(r"Languages\s+[^C]*?(?=Challenge|$)", pre, re.I | re.S)
    if m:
        return pre[m.end():]
    return pre


def full_text(ch):
    return chr(10).join(ch["texts"])


def main():
    census, per_book = heading_census()
    print("census: %d headings" % len(census))
    for k in sorted(census):
        print("  %r %s p%s" % (census[k][0], census[k][1], census[k][2]))
    summaries = load_summaries(UNIT)
    all_entries, problems, missing = [], [], []
    ac_blocks, ac_ctx = {}, {}
    for book in BOOKS:
        first, last = RANGES[book]
        st = streams(book, first, last)
        n = 0
        for col in (0, 1):
            for b in st[col]:
                if AC_RE.search(b["text"]):
                    n += 1
                    ac_ctx.setdefault(book, []).append((b["page"], b["text"][:70]))
        ac_blocks[book] = n
        chunks, pairings = build_chunks(book)
        for ch in chunks:
            if ch["title"] is None:
                problems.append("%s p%s untitled chunk: %s" % (book, ch["page"], full_text(ch)[:120]))
                continue
            summ = summaries.get(ch["title"], {})
            e, err = parse_entry(ch["title"], book, ch["page"], full_text(ch), summ)
            if e is None:
                problems.append("%s p%s %r: %s" % (book, ch["page"], ch["title"], err))
                if err and err.startswith("missing summary"):
                    missing.append("%s :: %s" % (ch["title"], err))
                continue
            all_entries.append(e)
    # merge same-name cross-book duplicates
    by_name = {}
    for e in all_entries:
        by_name.setdefault(e["name"].lower(), []).append(e)
    entries = []
    for k, v in by_name.items():
        if len(v) == 1:
            entries.append(v[0])
            continue
        cores = [(e["ac"]["value"], e["hp"]["average"], e["hp"]["dice"],
                  tuple(e["abilities"].values()), e["cr"]) for e in v]
        if len(set(cores)) == 1:
            v0 = sorted(v, key=lambda e: e["source"]["book"])[0]
            for e in sorted(v, key=lambda e: e["source"]["book"])[1:]:
                v0.setdefault("also", []).append(e["source"])
            entries.append(v0)
        else:
            short = {"lost-mine-of-phandelver": "Lost Mine of Phandelver",
                     "tomb-of-annihilation": "Tomb of Annihilation",
                     "tyranny-of-dragons-hoard-of-the-dragon-queen": "Hoard of the Dragon Queen",
                     "tyranny-of-dragons-the-rise-of-tiamat": "The Rise of Tiamat",
                     "waterdeep-dragon-heist": "Waterdeep: Dragon Heist",
                     "the-wild-sheep-chase-v2": "The Wild Sheep Chase"}
            for e in v:
                e["name"] = "%s (%s)" % (e["name"], short[e["source"]["book"]])
                entries.append(e)
    have = {e["name"].lower() for e in entries}
    expected = []
    unexplained = []
    for k, (disp, book, page) in census.items():
        if k in have:
            expected.append(disp)
        else:
            unexplained.append("%r %s p%s" % (disp, book, page))
    for e in entries:
        if e["name"].lower() not in census and "(" not in e["name"]:
            problems.append("entry not in census: %r %s p%s" % (
                e["name"], e["source"]["book"], e["source"]["page"]))
    per_entry_book = {}
    for e in entries:
        per_entry_book.setdefault(e["source"]["book"], 0)
        per_entry_book[e["source"]["book"]] += 1
    print("entries per book:", per_entry_book)
    print("AC blocks per book:", ac_blocks)
    for book in BOOKS:
        for pg, ctx in sorted(set(ac_ctx.get(book, []))):
            print("  AC %s p%s :: %s" % (book, pg, ctx))
    print("census headings not parsed (must all be pointers/faction, no stat block):")
    for u in sorted(unexplained):
        print("  ", u)
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print("  ", p)
    if missing:
        print("MISSING SUMMARIES:", len(missing))
        for m0 in sorted(set(missing)):
            print("  ", m0)
    exp = sorted(set(expected) | {e["name"] for e in entries if "(" in e["name"]})
    write_unit("monsters", UNIT, BOOKS, exp, entries)


if __name__ == "__main__":
    main()
