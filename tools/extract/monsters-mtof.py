"""Extractor for unit monsters-mtof: every stat block in Mordenkainen's Tome of Foes.

Reads raw/mordenkainen-s-tome-of-foes via common.py, merges authored prose from
summaries/monsters-mtof.json, writes data/monsters/monsters-mtof.json.

Method:
  expected <- index of stat blocks (p4, PDF page 4) U appendix lists (PDF 254-258),
              independent of the entry parser.
  entries  <- segment the page-block stream on 'Armor Class' anchors (140 of them);
              each anchor owns one stat block. Names resolve via fuzzy heading match,
              else via index order fallback.
Independent check: number of 'Armor Class' anchors == len(entries) == len(expected).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "mordenkainen-s-tome-of-foes"
UNIT = "monsters-mtof"

ABIL = ["STR", "DEX", "CON", "INT", "WIS", "CHA"]
ABIL3 = {"str": "str", "dex": "dex", "con": "con", "int": "int", "wis": "wis", "cha": "cha",
         "strength": "str", "dexterity": "dex", "constitution": "con",
         "intelligence": "int", "wisdom": "wis", "charisma": "cha"}

SIZE_RE = r"(Tiny|Small|Medium|Large|Huge|Gargantuan)"
PREFIXES = ["Damage Resistances", "Damage Vulnerabilities", "Damage Immunities",
            "Condition Immunities", "Senses", "Languages", "Challenge",
            "Saving Throws", "Skills", "Speed", "Hit Points"]

SECTION_OF = {"ACTIONS": "actions", "ACTION": "actions", "BONUSACTIONS": "bonus",
               "REACTIONS": "reactions", "LEGENDARYACTIONS": "legendary"}


def norm_text(t):
    t = t.replace("\u2019", "'").replace("\u2018", "'").replace("\u201c", '"').replace("\u201d", '"')
    t = t.replace("\u2212", "-").replace("\u2013", "-").replace("\u2014", "-").replace("\u00ad", "")
    t = t.replace("\ufb01", "fi").replace("\ufb02", "fl")
    # join hyphenated line breaks: keep hyphen when word has a digit (15-foot) else drop
    def _jh(m):
        a, b = m.group(1), m.group(2)
        if any(c.isdigit() for c in a):
            return a + "-" + b
        if b and b[0].islower():
            return a + b
        return a + "-" + b
    t = re.sub(r"(\S+)-\n(\S+)", _jh, t)
    t = t.replace("\n", " ")
    t = re.sub(r"\s+", " ", t).strip()
    # common OCR digit fixes
    t = re.sub(r"\bl(?=\d)", "1", t)          # l5 -> 15, ld6 -> 1d6, lOdlO handled below
    t = t.replace("(ld", "(1d").replace(" ld", " 1d")
    for Ab, Bb in (("l mile", "1 mile"), ("l anguages", "languages"),
                 ("ldlO", "1d10"), ("(fS with", "(15 with"),
                 ("(Sd8", "(5d8"), ("(l 1d", "(1d"),
                 ("conslruct", "construct")):
        t = t.replace(Ab, Bb)
    t = re.sub(r"\+S\b", "+5", t)
    t = t.replace("{", "(").replace("}", ")")
    t = re.sub(r"\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\.", r"\1 ", t)
    t = re.sub(r"\+\s*l\s*(\d)", r"+\1", t)
    t = re.sub(r"\bl 0\b", "10", t)
    t = t.replace("Me lee", "Melee").replace("Speffcasting", "Spellcasting")
    t = t.replace("Challenge l (", "Challenge 1 (")
    t = re.sub(r"\bl \(\s*(?=[+-])", "1 (", t)
    t = t.replace("(+l)", "(+1)")
    t = re.sub(r"\bCHA l\b", "CHA 1", t)
    t = re.sub(r"\bO(?=\d)", "0", t)
    t = t.replace("dl", "d1").replace("dO", "d0")
    t = re.sub(r"\+J(\d)", r"+1\1", t)        # +JO -> +10
    t = re.sub(r"\bJO\b", "10", t)
    t = t.replace("Creatsword", "Greatsword").replace("trueslght", "truesight")
    for a, b in (("creatu re", "creature"), ("Balhan noth", "Balhannoth"),
                 ("Secr ets", "Secrets"), ("Blasphem ous", "Blasphemous"),
                 ("D uERGAR", "DUERGAR"), ("G ITHYANKI", "GITHYANKI"),
                 ("KIT H 'RAK", "KITH'RAK"), ("N IGHTWALK ER", "NIGHTWALKER"),
                 ("SHA DOWBLA DE", "SHADOWBLADE"), ("SHA D OW D ANCER", "SHADOW DANCER"),
                 ("CANO LOTH", "CANOLOTH"), ("E FFECT", "EFFECT"), ("ACT ION S", "ACTIONS"),
                 ("ACT IONS", "ACTIONS"), ("LEGEN DARY ACTIONS", "LEGENDARY ACTIONS"),
                 ("REACTION S", "REACTIONS"), ("REGIONAL E FFECT S", "REGIONAL EFFECTS"),
                 ("ACTI O NS", "ACTIONS"), ("ACTIO NS", "ACTIONS"),
                 ("REGIONAL EFFECT S", "REGIONAL EFFECTS"), ("1S LAIR", "'S LAIR")):
        t = t.replace(a, b)
    t = t.replace("sacred.flame", "sacred flame").replace("death ward.freedom", "death ward, freedom")
    t = t.replace("Spel/casting", "Spellcasting").replace("E FFECT", "EFFECT")
    t = t.replace("Me/ee", "Melee").replace("Ateack", "Attack").replace("Hel!fire", "Hellfire")
    t = t.replace("Auack", "Attack").replace("reach S ft.", "reach 5 ft.")
    t = t.replace("l st level", "1st level").replace("l/day", "1/day").replace("(l slot)", "(1 slot)")
    t = t.replace("lOdlO", "10d10")
    t = t.replace("Challe nge", "Challenge")
    t = re.sub(r"-t-", "+", t)
    t = re.sub(r"(?<![A-Za-z])l (?=\d)", "1", t)
    t = re.sub(r"(?<![A-Za-z])l (?=\()", "1", t)
    return t


def clean_dice(raw):
    """Clean an OCR'd dice expression; return canonical form or None."""
    s = re.sub(r"\s+", "", raw)
    s = s.replace("l", "1").replace("I", "1").replace("O", "0").replace("o", "0").replace("J", "1").replace("S", "5")
    s = s.replace("--", "-").replace("+-", "-")
    m = re.fullmatch(r"(\d+)d(\d+)([+\-]\d+)?", s)
    if m:
        return s
    return None


def norm_name_key(s):
    return re.sub(r"[^A-Z0-9]+", "", s.upper().replace("0", "O"))


def split_top_commas(s):
    parts, depth, cur = [], 0, ""
    for ch in s:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth = max(0, depth - 1)
        if ch == "," and depth == 0:
            parts.append(cur)
            cur = ""
        else:
            cur += ch
    parts.append(cur)
    return parts



def condense(t, n=60):
    """Trim a raw stat paragraph to at most n words at a sentence boundary."""
    t = re.sub(r"\s+", " ", t).strip()
    words = t.split()
    if len(words) <= n:
        return t
    sents = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9(])", t)
    out = ""
    for s in sents:
        cand = (out + " " + s).strip()
        if len(cand.split()) > n:
            if out:
                break
            out = " ".join(cand.split()[:n])
            break
        out = cand
    return out.strip()


def parse_attack(text):
    m = re.match(r"(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack:\s*\+\s*(\d(?:[\d ]*\d)?)\s*to hit,\s*(.+?)\.\s*Hit:\s*(.+)$",
                 text, re.S)
    if not m:
        return None, text
    kind_raw, _, to_hit, target, hit = m.groups()
    to_hit = int(to_hit.replace(" ", ""))
    kind = {"Melee": "melee", "Ranged": "ranged",
            "Melee or Ranged": "melee-or-ranged"}[kind_raw]
    reach = rng = None
    mr = re.search(r"reach\s+(\d+\s*ft\.)", target)
    if mr:
        reach = mr.group(1)
    gr = re.search(r"range\s+([\d/]+\s*ft\.)", target)
    if gr:
        rng = gr.group(1)
    damages = []
    for dm in re.finditer(r"(\d+)\s*\(([^)]+)\)\s*([a-z]+)\s+damage", hit):
        dice = clean_dice(dm.group(2))
        if dice:
            damages.append({"dice": dice, "type": dm.group(3).lower()})
    extra = None
    if damages:
        last = None
        for dm in re.finditer(r"(\d+)\s*\([^)]+\)\s*[a-z]+\s+damage", hit):
            last = dm
        rest = hit[last.end():].strip(" .;,") if last else ""
        rest = re.sub(r"^(plus|and)\b.*", "", rest).strip()
        # rider sentences not part of damage
        tail = hit[last.end():].strip() if last else ""
        tail = re.sub(r"^(plus\s+\d+\s*\([^)]*\)\s*[a-z]+\s+damage\.?\s*)+", "", tail).strip()
        if tail:
            extra = condense(tail, 25)
    else:
        return None, text
    atk = {"kind": kind, "toHit": int(to_hit), "damage": damages}
    if reach:
        atk["reach"] = reach
    if rng:
        atk["range"] = rng
    if extra:
        atk["extra"] = extra
    return atk, text


def parse_save(text):
    m = re.search(r"DC\s+(\d+)\s+([A-Za-z]+)\s+saving throw", text)
    if not m:
        return None
    dc, ab = int(m.group(1)), m.group(2).lower()
    if ab not in ABIL3:
        return None
    effect = None
    tail = text[m.end():].strip(" ,.;:")
    if tail:
        tail = re.sub(r"^(or|and)\b", "", tail).strip()
        effect = condense(tail, 15)
    return {"ability": ABIL3[ab], "dc": dc, **({"effect": effect} if effect else {})}


def parse_recharge(name_paren):
    if not name_paren:
        return None
    m = re.search(r"Recharges?\s*(?:after\s+a\s+)?([^)]+)", name_paren, re.I)
    if m:
        v = re.sub(r"(?<=\d)\s*-\s*(?=\d)", "-", m.group(1).strip())
        if re.fullmatch(r"\d(-\d)?", v):
            return v
        return "short or long rest" if "short" in v.lower() else condense(v, 8)
    m = re.search(r"(\d+)\s*/\s*Day", name_paren, re.I)
    if m:
        return "%s/day" % m.group(1)
    return None


def split_name_text(para):
    """Split 'Name (paren). text' -> (name, paren|None, text). None if no match."""
    m = re.match(r"^([^.!?()]{1,60}?)(\s*\([^)]*\))?\.\s+(.*)$", para, re.S)
    if not m:
        return None
    name = m.group(1).strip()
    if not name or not name[0].isupper():
        return None
    if len(name.split()) > 8:
        return None
    return name, (m.group(2).strip() if m.group(2) else None), m.group(3).strip()


def parse_spellcasting(blocks):
    """blocks: list of raw strings of the trait. Returns (ability, dc, atk, level, atWill, perDay, bySlot)."""
    full = " ".join(blocks)
    m = re.search(r"spellcasting ability is (\w+)", full)
    if not m:
        return None
    ability = ABIL3.get(m.group(1).lower())
    if not ability:
        return None
    dc = atk = level = None
    m2 = re.search(r"spell save DC\s+(\d+)", full)
    if m2:
        dc = int(m2.group(1))
    m3 = re.search(r"\+(\d+)\s*to hit with spell attacks", full)
    if m3:
        atk = int(m3.group(1))
    m4 = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", full)
    if m4:
        level = int(m4.group(1))
    at_will, per_day, by_slot = [], {}, {}
    for b in blocks:
        for line in b.split("  "):
            line = line.strip()
            m5 = re.match(r"^(?:Cantrips\s*)?\(at will\):\s*(.+)$", line, re.I)
            if m5:
                at_will += [s.strip().strip(".") for s in m5.group(1).split(",") if s.strip()]
                continue
            m5 = re.match(r"^At will:\s*(.+)$", line, re.I)
            if m5:
                at_will += [s.strip().strip(".") for s in m5.group(1).split(",") if s.strip()]
                continue
            m5 = re.match(r"^(\d+)/day(?: each)?:\s*(.+)$", line, re.I)
            if m5:
                per_day.setdefault("%s/day" % m5.group(1), []).extend(
                    s.strip().strip(".") for s in m5.group(2).split(",") if s.strip())
                continue
            m5 = re.match(r"^(\d+)(?:st|nd|rd|th) level\s*\((\d+)\s*slots?\):\s*(.+)$", line, re.I)
            if m5:
                by_slot[m5.group(1)] = {"slots": int(m5.group(2)),
                                        "spells": [s.strip().strip(".") for s in m5.group(3).split(",") if s.strip()]}
    # spell names: '.' -> ' '
    at_will = [s.replace(".", " ").strip() for s in at_will]
    per_day = {k: [s.replace(".", " ").strip() for s in v] for k, v in per_day.items()}
    by_slot = {k: {"slots": v["slots"], "spells": [s.replace(".", " ").strip() for s in v["spells"]]}
               for k, v in by_slot.items()}
    return ability, dc, atk, level, at_will, per_day, by_slot

# ---------------------------------------------------------------- expected

INDEX_FIX = {"Femalesteeder": "Female steeder", "Oucrgar warlord": "Duergar warlord",
             "Ducrgar xarrorn": "Duergar xarrorn"}


def build_expected():
    pages = common.pages(BOOK)
    by_no = {p["page"]: p for p in pages}
    full = " ".join(b["text"] for b in by_no[4]["blocks"])
    idx = full.split("INDEX OF", 1)[1]
    items = re.findall(r"([A-Za-z][A-Za-z '\-\.]+?)\s*\.{2,}\s*(\d+)", idx)
    names = []
    for n, _pg in items:
        n = n.strip(" .")
        n = INDEX_FIX.get(n, n)
        if n and n not in names:
            names.append(n)
    # second source: appendix monster lists pp. 254-258
    app_names = []
    for pn in (254, 255):
        if pn not in by_no:
            continue
        t = " ".join(b["text"] for b in by_no[pn]["blocks"])
        for m in re.finditer(r"([A-Za-z][A-Za-z '\-,\(\)]+?)\s*\.{2,}\s*\d+", t):
            for part in m.group(1).split(","):
                cand = part.strip(" .,")
                if not cand or len(cand) < 3:
                    continue
                if re.fullmatch(r"[A-Za-z '\-]+", cand) and cand[0].isupper():
                    if cand not in app_names:
                        app_names.append(cand)
    union = []
    for c in [canon_name(n) for n in names] + [canon_name(a) for a in app_names]:
        if norm_name_key(c) not in {norm_name_key(x) for x in union}:
            union.append(c)
    return union, names, app_names, items

# ---------------------------------------------------------------- stream

FOOT_RE = re.compile(r"CHAPTER 6|BESTIARY|RESTIARY|APPE1|MONSTER USTS|^2\d\d$|^\d{2,3}$|^[•·.,'\"~_\- ]+$")


def build_stream(first=117, last=253):
    """Global block stream: per page, left col (y), full-width, right col (y)."""
    pages = common.pages(BOOK)
    stream = []  # (page, col, y, size, text)
    for p in pages:
        if not (first <= p["page"] <= last):
            continue
        W = p["width"]
        cols = {"L": [], "R": [], "F": []}
        for b in p["blocks"]:
            t = b["text"].strip()
            if not t:
                continue
            if len(t.split("\n")) == 1 and FOOT_RE.search(t):
                continue
            if re.fullmatch(r"\d{1,3}", t):
                continue
            bb = b["bbox"]
            cx = (bb[0] + bb[2]) / 2
            col = "L" if cx < W / 2 - 40 else ("R" if cx > W / 2 + 40 else "F")
            cols[col].append((bb[1], b))
        for _fy, _f in cols["F"]:
            _ft = norm_text(_f["text"])
            if re.search(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", _ft) and re.search(r"\(\s*[+-]", _ft):
                _cy = (_f["bbox"][1] + _f["bbox"][3]) / 2
                _placed = False
                for _col in ("L", "R"):
                    for _gy, _g in cols[_col]:
                        _my = (_g["bbox"][1] + _g["bbox"][3]) / 2
                        if abs(_my - _cy) <= 14 and re.search(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", norm_text(_g["text"])):
                            cols[_col].append((_cy, _f))
                            _placed = True
                            break
                    if _placed:
                        break
                if not _placed:
                    cols["L"].append((_cy, _f))
            else:
                cols["R"].append((_fy, _f))
        cols["F"] = []
        for y, b in sorted(cols["L"], key=lambda z: z[0]):
            stream.append({"page": p["page"], "col": "L", "y": y,
                           "size": b["size"], "text": b["text"]})
        for fy, f in cols["F"]:
            if re.search(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", norm_text(f["text"])) and \
                    re.search(r"\(\s*[+-]", norm_text(f["text"])):
                cy = (f["bbox"][1] + f["bbox"][3]) / 2
                placed = False
                for col in ("L", "R"):
                    for gy, g in cols[col]:
                        my = (g["bbox"][1] + g["bbox"][3]) / 2
                        if abs(my - cy) <= 14 and re.search(r"\b(STR|DEX|CON|INT|WIS|CHA)\b",
                                                           norm_text(g["text"])):
                            cols[col].append((cy, f))
                            placed = True
                            break
                    if placed:
                        break
                if not placed:
                    cols["L"].append((cy, f))
            else:
                cols["R"].append((fy, f))
        fr = sorted(cols["R"], key=lambda z: z[0])
        for y, b in fr:
            stream.append({"page": p["page"], "col": "FR", "y": y,
                           "size": b["size"], "text": b["text"]})
    return stream


def is_heading_like(t):
    first = t.split("\n", 1)[0].strip()
    if not (3 <= len(first) <= 45):
        return False
    letters = re.sub(r"[^A-Za-z]", "", first)
    if len(letters) < 3:
        return False
    if sum(1 for c in letters if c.isupper()) < len(letters) * 0.6:
        return False
    return True


def heading_index_match(first_line, index_names):
    key = norm_name_key(first_line)
    for n in index_names:
        if norm_name_key(n) == key:
            return n
    # retry with common OCR swaps
    key2 = key.replace("0", "O")
    for n in index_names:
        if norm_name_key(n).replace("0", "O") == key2:
            return n
    return None

# ---------------------------------------------------------------- segmentation

SIZE_SEARCH_RE = re.compile(r"(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([a-zA-Z' \-]+?)(?:\s*\(([^)]*)\))?\s*[,.]\s*(.+)$")

_ALIGN_TAIL = {"neu": "neutral", "neut": "neutral", "goo": "good", "evi": "evil",
               "law": "lawful", "lawf": "lawful", "lawfu": "lawful", "tru": "true",
               "unl": "unaligned", "unali": "unaligned", "cha": "chaotic", "chao": "chaotic",
               "chaot": "chaotic", "chaoti": "chaotic", "neutr": "neutral", "neutra": "neutral"}

def _fix_alignment(al):
    al = re.sub(r"[\s,.;:]+$", "", (al or "unaligned").strip().lower())
    parts = al.split()
    if parts and parts[-1] in _ALIGN_TAIL:
        parts[-1] = _ALIGN_TAIL[parts[-1]]
        return " ".join(parts)
    return al

def _apply_size_groups(e, groups):
    sz, ty, tags, al = groups
    e["size"] = sz.lower()
    e["type"] = ty.strip().lower()
    e["tags"] = [tags.strip().lower()] if tags and tags.strip() else []
    e["alignment"] = _fix_alignment(al)

def rescue_stathead(stream, lo, ai, name):
    """Search blocks (lo, ai) for one containing the monster name + a size line."""
    import unicodedata
    def key(s):
        s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
        return re.sub(r"[^a-z0-9 ]", "", s.lower())
    nk = key(name)
    for i in range(max(0, lo), ai):
        t = norm_text(stream[i]["text"])
        if nk and nk in key(t):
            m = SIZE_SEARCH_RE.search(t)
            if m:
                return m.groups()
    return None

SIZE_LINE_RE = re.compile(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)\s+([a-zA-Z' \-]+?)(?:\s*\(([^)]*)\))?\s*[,.]\s*(.+)$")
MECH_RES = [re.compile(p, re.I) for p in
            [r"\bAttack:", r"\bHit:", r"\bDC\s+\d+", r"saving throw", r"must succeed", r"must make",
             r"takes .*damage", r"advantage", r"disadvantage", r"Recharge", r"spell slot",
             r"bonus action", r"hit points", r"\bAC\s+\d", r"immune", r"resistan",
             r"spellcasting", r"spell save", r"to hit with spell"]]


def classify(block, index_names):
    """Return (kind, payload). kinds: stathead, sizetype, ac, section, trait, mech,
    lairtitle, lairhead, lair, table, lorehead, lore, debris."""
    raw = block["text"]
    t = norm_text(raw)
    if not t:
        return "debris", None
    first = t.split(". ")[0]
    fl = raw.split("\n", 1)[0].strip()
    # lair title: "X'S LAIR" possibly split across adjacent blocks handled by caller
    if re.match(r"^(A |An |The )?(.+?)'S LAIR$", fl, re.I) and len(fl) < 60:
        m = heading_index_match(re.match(r"^(A |An |The )?(.+?)'S LAIR$", fl, re.I).group(2), index_names)
        return "lairtitle", m
    nh = re.sub(r"[^A-Z]", "", t)
    sec = SECTION_OF.get(nh)
    if sec and len(t) < 40:
        return "section", sec
    if re.match(r"^Lair Actions\.?", t, re.I) or re.match(r"^Regional Effects\.?", t, re.I):
        return "lairhead", ("actions" if t.lower().startswith("lair") else "regional")
    if "Armor Class" in t:
        return "ac", None
    msz = SIZE_LINE_RE.match(t)
    if msz:
        return "sizetype", msz.groups()
    msz = SIZE_SEARCH_RE.search(t)
    if msz and msz.start() < 80 and is_heading_like(t[:msz.start()].strip(" -.~,'")):
        return "stathead", (None, (msz.group(1), msz.group(2), msz.group(3), msz.group(4)), t[:msz.start()])
    if re.search(r"^\d{2,3}\s*[-–]\s*\d{2,3}\b", t, re.M) or re.search(r"\bd\d{2,3}\b.*(Flaw|effect|result)", t):
        return "table", None
    if is_heading_like(fl) and block["size"] >= 10.5:
        hit = heading_index_match(fl.split("\n")[0] if "\n" in fl else fl, index_names)
        # merged heading + sizetype?
        rest = raw.split("\n", 1)[1] if "\n" in raw else ""
        if rest and SIZE_LINE_RE.match(norm_text(rest)):
            return "stathead", (hit, SIZE_LINE_RE.match(norm_text(rest)).groups(), fl)
        # stat heading if AC follows soon on same page
        return "heading", (hit, fl)
    if re.match(r"^[•·]\s*\S", t) or True:
        pass
    return "para", None


def find_ac_anchors(stream):
    return [i for i, b in enumerate(stream) if "Armor Class" in norm_text(b["text"])]


def resolve_names(stream, anchors, index_names):
    """Map each anchor -> canonical index name."""
    claimed = set()
    result = [None] * len(anchors)
    # pass 1: backward search for index-matching heading / merged sizetype
    for k, ai in enumerate(anchors):
        HE = None
        prev_ai = anchors[k - 1] if k else -1
        j = ai - 1
        steps = 0
        while j > prev_ai and steps < 60 and stream[j]["page"] >= stream[ai]["page"] - 3:
            b = stream[j]
            t = norm_text(b["text"])
            if SIZE_LINE_RE.match(t):
                pass
            fl = b["text"].split("\n", 1)[0].strip()
            if is_heading_like(fl) and b["size"] >= 10.0:
                hit = heading_index_match(fl, index_names)
                if hit and hit not in claimed:
                    HE = hit
                    break
            j -= 1
            steps += 1
        if HE:
            result[k] = HE
            claimed.add(HE)
    # pass 2: index order fallback by printed page (pdf-1), then any leftover in order
    anchor_pages = [stream[ai]["page"] - 1 for ai in anchors]
    # map printed page -> index names (index pages are printed numbers)
    for k in [i for i, r in enumerate(result) if r is None]:
        cands = [n for n, pg in INDEX_PAGES for pg in [pg] if pg == anchor_pages[k] and n not in claimed]
        if len(cands) == 1 or (cands and sum(1 for i2, r in enumerate(result) if r is None and anchor_pages[i2] == anchor_pages[k]) <= len(cands)):
            # assign in anchor order among same-page unassigned
            same = sorted(i2 for i2, r in enumerate(result) if r is None and anchor_pages[i2] == anchor_pages[k])
            pos = same.index(k)
            if pos < len(cands):
                result[k] = cands[pos]
                claimed.add(cands[pos])
    return result

# ---------------------------------------------------------------- field parsing

CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700,
         "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900, "9": 5000,
         "10": 5900, "11": 7200, "12": 8400, "13": 10000, "14": 11500, "15": 13000,
         "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000,
         "26": 90000, "27": 105000, "28": 120000, "29": 135000, "30": 155000}


def split_prefix_blocks(text):
    """Split merged 'Prefix ... Prefix ...' text on known stat prefixes."""
    pat = re.compile(r"(?=(?:%s)(?:\b|(?=[a-z])))" % "|".join(PREFIXES))
    parts = [p.strip() for p in pat.split(text) if p and p.strip()]
    out = []
    for p in parts:
        m = re.match(r"^(%s)\b[:\s]*(.*)$" % "|".join(PREFIXES), p, re.S)
        if m:
            out.append((m.group(1), m.group(2).strip()))
        else:
            out.append((None, p))
    return out


def parse_speed(s):
    sp = {}
    for seg in split_top_commas(s):
        seg = seg.strip()
        m = re.match(r"^(fly|swim|climb|burrow)\s+(\d+)\s*ft\.?(.*)$", seg, re.I)
        if m:
            sp[m.group(1).lower()] = int(m.group(2))
            if "hover" in m.group(3).lower():
                sp["hover"] = 1
            continue
        m = re.match(r"^(\d+)\s*ft\.?(.*)$", seg)
        if m:
            sp["walk"] = int(m.group(1))
            if "hover" in m.group(2).lower():
                sp["hover"] = 1
    return sp


def parse_numlist(s, keys3=False):
    out = {}
    for seg in split_top_commas(s):
        m = re.search(r"([A-Za-z' ]+?)\s*([+\-])\s*(\d+)\s*$", seg.strip())
        if m:
            k = m.group(1).strip().lower()
            if keys3:
                k = ABIL3.get(k, k[:3])
            out[k] = int(m.group(3)) if m.group(2) == "+" else -int(m.group(3))
    return out


def parse_resist(s):
    items = []
    for part in s.split(";"):
        for seg in split_top_commas(part):
            seg = seg.strip()
            seg = re.sub(r"^and\s+", "", seg)
            if seg:
                items.append(seg)
    return items


def parse_senses(s):
    senses, pp = [], None
    for seg in split_top_commas(s):
        seg = seg.strip()
        m = re.search(r"passive Perception\s+(\d+)", seg)
        if m:
            pp = int(m.group(1))
            seg = (seg[:m.start()] + seg[m.end():]).strip(" ,;")
            if not seg:
                continue
        if seg:
            senses.append(seg)
    return senses, pp


def parse_langs(s):
    s = s.strip()
    if re.fullmatch(r"[-—–]", s) or not s:
        return []
    if re.fullmatch(r"(the languages it knew in life|understands .* but .*)", s, re.I):
        return [s]
    if re.match(r"^all\b", s.strip(), re.I):
        return [s.strip()]
    langs = [seg.strip() for seg in split_top_commas(s) if seg.strip()]
    if len(langs) == 1 and " " not in langs[0] and re.match(r"^[a-z]+[A-Z]", langs[0]):
        pass
    if len(langs) == 1 and re.fullmatch(r"[a-z]+", langs[0]) and len(langs[0]) > 25:
        m = re.match(r"^(languages)(the.+)$", langs[0])
        if m:
            return [m.group(2)]
        if "languagesitknewinlife" in langs[0]:
            return ["the languages it knew in life"]
    return langs


def parse_challenge(s):
    m = re.search(r"(?:Challenge\s+)?([^\s(]+?)\s*\(([^)]*?)\s*XP\)", s)
    if not m:
        return None, None
    def _clean(s, is_cr):
        s = s.upper().replace("S", "5").replace("O", "0").replace("I", "1").replace("L", "1").replace("B", "8")
        return re.sub(r"[^0-9/]", "", s) if is_cr else int(re.sub(r"\D", "", s) or 0)
    return _clean(m.group(1), True), _clean(m.group(2), False)

# ---------------------------------------------------------------- assembly

# appendix/index OCR artifacts -> canonical entry name (lowercased key)
# OCR-garbled name -> printed name (p.194 "DUERGAR WARLORD", p.254 appendix, index p.4)
EXPECTED_CANON = {
    "mcazel": "Meazel",
    "constructs bronze scout": "Bronze scout",
    "winter cladrin": "Winter eladrin",
    "howlcr": "Howler",
    "oucrgar warlord": "Duergar warlord",
}
CANON_BY_KEY = {norm_name_key(k): v for k, v in EXPECTED_CANON.items()}
def canon_name(name):
    return CANON_BY_KEY.get(norm_name_key(name), name)
# Text-layer gaps verified against the rendered PDF pages (not filled from
# memory): p201 prints Elder Tempest INT 2 (-4), WIS 21 (+5) but the text
# layer drops both blocks (words API confirms); p228 prints Skulk's
# "Medium humanoid, chaotic neutral" type line, absent from the text layer.
STAT_OVERRIDES = {
    "skulk": {"size": "medium", "type": "humanoid",
              "alignment": "chaotic neutral"},
 }
ABILITY_OVERRIDES = {
    "elder tempest": {"int": 2, "wis": 21},
 }


def assemble(stream, anchors, names_assigned):
    """Split stream into per-monster spans; return list of dicts with raw blocks."""
    # span start: heading/sizetype before anchor (after prev anchor), else anchor
    starts = []
    for k, ai in enumerate(anchors):
        prev = anchors[k - 1] if k else -1
        start = ai
        j = ai - 1
        while j > prev and stream[j]["page"] >= stream[ai]["page"] - 3:
            t = norm_text(stream[j]["text"])
            if SIZE_LINE_RE.match(t):
                start = j
            fl = stream[j]["text"].split("\n", 1)[0].strip()
            if is_heading_like(fl) and stream[j]["size"] >= 10.0:
                start = j
                break
            if classify(stream[j], [])[0] in ("section", "ac"):
                break
            j -= 1
            if ai - j > 60:
                break
        starts.append(start)
    spans = []
    for k, ai in enumerate(anchors):
        end = starts[k + 1] if k + 1 < len(starts) else len(stream)
        spans.append((names_assigned[k], stream[ai]["page"], starts[k], ai, end))
    return spans


def parse_header(e, chunks):
    """chunks: list of raw stat-header strings (AC..Challenge). Fills e in place."""
    text = " ".join(chunks)
    parts = split_prefix_blocks(text)
    # merge continuation chunks (prefix None) into previous
    merged = []
    for pre, val in parts:
        if pre is None and merged:
            merged[-1][1] += " " + val
        else:
            merged.append([pre or "", val])
    d = {k: v for k, v in merged}
    ab = {}
    blob = " ".join(((k + " " + v).strip() if k else v) for k, v in merged)
    am = re.search(r"Speed.*?ft\.(.*?)(?=Saving Throws|Skills|Damage |Condition|Senses|Languages|Challenge|$)", blob, re.S)
    region = am.group(1) if am else blob
    tmp = re.sub(r"\([^)]*\)", " ", region)
    anames = [(m.group(1), m.start()) for m in re.finditer(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", tmp)]
    anums = [(int(m.group(1)), m.start()) for m in re.finditer(r"(?<!\d)(\d{1,2})(?!\d)", tmp)]
    if len(anames) == 6 and len(anums) == 6:
        # covers inline (STR 14 DEX 16 ...) and stacked (STR DEX ... 22 15 ...) rows
        ab = {n.lower(): v for (n, _), (v, _) in zip(anames, anums)}
    elif len(anames) >= 6:
        first = min(s for _, s in anames)
        scores = [v for v, s in anums if s > first][:6]
        if len(scores) == 6:
            ab = {n.lower(): s for (n, _), s in zip(anames[:6], scores)}
    if not ab:
        for m in re.finditer(r"(STR|DEX|CON|INT|WIS|CHA)\s*\s*(\d+)", blob):
            ab.setdefault(m.group(1).lower(), int(m.group(2)))
    if len(ab) == 6:
        e["abilities"] = ab
    elif ab:
        e["_ab_partial"] = ab
    if "Saving Throws" in d:
        e["saves"] = parse_numlist(d["Saving Throws"], keys3=True)
    if "Skills" in d:
        e["skills"] = parse_numlist(d["Skills"])
    for key, field in (("Damage Resistances", "resistances"),
                       ("Damage Vulnerabilities", "vulnerabilities"),
                       ("Damage Immunities", "immunities"),
                       ("Condition Immunities", "conditionImmunities")):
        if key in d:
            e[field] = parse_resist(d[key])
    if "Senses" in d:
        senses, pp = parse_senses(d["Senses"])
        e["senses"] = senses
        e["_pp"] = pp
    if "Languages" in d:
        e["languages"] = parse_langs(d["Languages"])
    if "Challenge" in d:
        cr, xp = parse_challenge(d["Challenge"])
        if cr:
            e["cr"] = cr
            e["xp"] = xp if xp is not None else CR_XP.get(cr, 0)
    if "Speed" in d or re.search(r"Speed", blob):
        m = re.search(r"Speed\s+([^.]*?ft\.[^A-Z]*(?:\(hover\))?)", blob)
        if m:
            e["speed"] = parse_speed(m.group(1))
    if "Hit Points" in d or True:
        m = re.search(r"Hit Points\s+(\d+)\s*\(([^)]+)\)", blob)
        if m:
            dice = clean_dice(m.group(2))
            if dice:
                e["hp"] = {"average": int(m.group(1)), "dice": dice}


def make_entry(name, mon_name, text, summaries):
    sp = split_name_text(text)
    if not sp:
        return None
    nm, paren, body = sp
    ov = summaries.get(mon_name, {}).get("actions", {}).get(nm)
    entry = {"name": nm, "text": ov if ov else condense(body), "_raw": body}
    atk, _ = parse_attack(body)
    if atk:
        entry["attack"] = atk
    save = parse_save(body)
    if save:
        entry["save"] = save
    rech = parse_recharge(paren)
    if rech:
        entry["recharge"] = rech
    if paren:
        mc = re.search(r"Costs\s+(\d+)", paren)
        if mc:
            entry["cost"] = int(mc.group(1))
    return entry


def parse_monster(name, page, blocks, summaries):
    e = {"name": name, "source": {"book": BOOK, "page": page}}
    traits, actions, bonus, reactions = [], [], [], []
    leg = None
    leg_intro = None
    lair_actions, regional = [], []
    section = "traits"
    in_lair = None
    header_chunks = []
    header_all = []
    last_header_chunk = False
    in_header = True
    last_list = None  # list the last entry was appended to (for continuations)

    def target_list():
        if in_lair == "actions":
            return ("lair-a", None)
        if in_lair == "regional":
            return ("lair-r", None)
        if section == "actions":
            return ("s", actions)
        if section == "reactions":
            return ("s", reactions)
        if section == "bonus":
            return ("s", bonus)
        if section == "legendary":
            return ("s", leg["actions"] if leg is not None else None)
        return ("s", traits)

    for b in blocks:
        raw = b["text"]
        t = norm_text(raw)
        if not re.search(r"[A-Za-z0-9]", t):
            continue
        # merged section headers: "ACTIONS Tail. Melee ..." (prefix) or
        # "... weapon attacks are magical. ACTIONS" (suffix fused to prior text)
        _sec_pre = re.match(r"^(ACTIONS|BONUS ACTIONS|REACTIONS|LEGENDARY ACTIONS)\s*[.·•\-–—:~]*\s*(?=[A-Z\(\"'])", t)
        if _sec_pre and len(t) > _sec_pre.end() + 8:
            section = SECTION_OF[re.sub(r"\s+", "", _sec_pre.group(1))]
            if section == "legendary" and leg is None:
                leg = {"perRound": 3, "actions": []}
            in_lair = None
            in_header = False
            last_list = None
            if "Challenge" not in t:
                # remainder is the first entry of the new section
                t = t[_sec_pre.end():]
                b = {"text": t, "size": b["size"]}
            # else: block also carries the stat-header tail (Challenge ...);
            # leave t intact so header parsing consumes it, section already set
        else:
            _sec_suf = re.search(r"(ACTIONS|BONUS ACTIONS|REACTIONS|LEGENDARY ACTIONS)\s*[.·~,\-–—]*$", t)
            if _sec_suf and _sec_suf.start() > 20:
                _head = t[:_sec_suf.start()].rstrip(" .·~,-")
                _newsec = SECTION_OF[re.sub(r"\s+", "", _sec_suf.group(1))]
                if _head:
                    _entry = make_entry(name, name, _head, summaries)
                    if _entry is not None:
                        _, _lst = target_list()
                        if _lst is None:
                            if leg is None:
                                leg = {"perRound": 3, "actions": []}
                            _lst = leg["actions"]
                        _entry["_raw"] = _head
                        _lst.append(_entry)
                        last_list = (None, _lst)
                    elif last_list is not None:
                        _, _lst = last_list
                        if _lst:
                            _lst[-1]["text"] = condense(_lst[-1]["text"] + " " + _head)
                            if "_raw" in _lst[-1]:
                                _lst[-1]["_raw"] += " " + _head
                section = _newsec
                if section == "legendary" and leg is None:
                    leg = {"perRound": 3, "actions": []}
                in_lair = None
                in_header = False
                last_list = None
                continue
        kind, pay = classify(b, [])
        if kind == "table":
            continue
        if kind == "section":
            if pay == "legendary" and leg is None:
                leg = {"perRound": 3, "actions": []}
            section = pay
            in_lair = None
            in_header = False
            last_list = None
            continue
        if kind == "lairhead":
            in_lair = pay
            in_header = False
            if pay == "actions":
                lair_actions.append({"name": "Lair Actions", "text": condense(t, 40)})
            else:
                regional.append({"name": "Regional Effects", "text": condense(t, 40)})
            last_list = None
            continue
        if kind == "stathead":
            header_chunks.append(t)
            last_header_chunk = True
            in_header = True
            if "ac" not in e and pay and pay[1]:
                sz, ty, tags, al = pay[1]
                e["size"] = sz.lower()
                e["type"] = ty.strip().lower()
                e["tags"] = [tags.strip().lower()] if tags and tags.strip() else []
                e["alignment"] = (al or "unaligned").strip().lower()
                section = "traits"
            last_list = None
            continue
        if kind in ("lairtitle", "heading"):
            last_list = None
            continue
        if kind == "sizetype":
            in_lair = None
            if "ac" not in e:
                sz, ty, tags, al = pay
                e["size"] = sz.lower()
                e["type"] = ty.strip().lower()
                e["tags"] = [tags.strip().lower()] if tags and tags.strip() else []
                e["alignment"] = (al or "unaligned").strip().lower()
                section = "traits"
            last_list = None
            continue
        if kind == "ac":
            in_lair = None
            section = "traits"
            m = re.search(r"Armor Class\s+(\d+)(?:\s*\(([^)]*)\))?", t)
            if m:
                e["ac"] = {"value": int(m.group(1))}
                if m.group(2):
                    e["ac"]["note"] = m.group(2).strip()
            rest = t[m.end():] if m else t
            if rest.strip():
                header_chunks.append(rest)
                header_all.append(rest)
                last_header_chunk = True
                in_header = False
            pre = t[:m.start()] if m else ""
            if pre.strip() and ("size" not in e or "type" not in e):
                pm = SIZE_SEARCH_RE.search(pre)
                if pm:
                    _apply_size_groups(e, pm.groups())
            last_list = None
            continue
        if in_lair:
            bt = t.lstrip("•· ").strip()
            if len(re.sub(r"[^A-Za-z]", "", bt)) >= 3 and classify({"text": bt, "size": 8.5}, [])[0] != "table":
                (lair_actions if in_lair == "actions" else regional).append(
                    {"name": condense(bt.split(". ")[0], 8), "text": condense(bt)})
            last_list = None
            continue
        # stat header accumulation until Challenge seen
        is_tstart = split_name_text(t) is not None
        abrow = bool(re.search(r"\b(STR|DEX|CON|INT|WIS|CHA)\b", t) and re.search(r"\(\s*[+-]", t))
        if in_header or "Challenge" in t or header_chunks or abrow:
            if ("Challenge" in t or abrow or any(k in t for k in ("Hit Points", "Speed", "STR",
                    "Saving Throws", "Skills", "Damage ", "Condition ", "Senses",
                    "Languages"))) and not (is_tstart and "Challenge" not in t and not abrow):
                header_chunks.append(t)
                header_all.append(t)
                last_header_chunk = True
                if "Challenge" in t:
                    parse_header(e, header_chunks)
                    header_chunks = []
                    in_header = False
                last_list = None
                continue
            elif header_chunks and not is_tstart and last_header_chunk:
                header_chunks.append(t)
                last_list = None
                continue
        if section == "legendary" and leg is not None and not leg["actions"] and \
                re.match(r"^The .* can take \d+ legendary actions", t):
            m = re.search(r"take (\d+) legendary actions", t)
            leg["perRound"] = int(m.group(1))
            leg_intro = condense(t, 40)
            last_list = None
            continue
        # lore guard
        _sp0 = split_name_text(t)
        if _sp0 and b["size"] >= 9.55 and _sp0[0] != "Multiattack" and \
                not any(rx.search(t) for rx in MECH_RES):
            last_list = None
            continue
        entry = make_entry(name, name, t, summaries)
        if entry is None:
            # continuation
            _, lst = target_list()
            if last_list is not None:
                _, lst = last_list
            if lst:
                prev = lst[-1]
                prev["text"] = condense(prev["text"] + " " + t)
                if "_raw" in prev:
                    prev["_raw"] += " " + t
            continue
        # No ACTIONS banner survived in the text layer for some blocks: a
        # Multiattack entry or a real attack stat block opens the actions.
        if section == "traits" and (entry["name"] == "Multiattack" or
                "Weapon Attack:" in entry["_raw"] or "Spell Attack:" in entry["_raw"]):
            section = "actions"
        _, lst = target_list()
        if lst is None:
            if leg is None:
                leg = {"perRound": 3, "actions": []}
            lst = leg["actions"]
        lst.append(entry)
        last_list = (None, lst)
        if section == "traits" and "spellcasting" in entry["name"].lower():
            sc = parse_spellcasting([t.split(". ", 1)[1] if ". " in t else t])
            # gather following spell-list lines: they are continuations; handled below via _spellraw
            e.setdefault("_spellraw", []).append(entry["name"])
    # Attacks/saves split across text-layer blocks: the to-hit/Hit/DC half
    # lands in a continuation, so the per-block parse above misses them.
    # Re-parse from the full raw text stashed on each entry.
    for _lst in (actions, reactions, bonus, leg["actions"] if leg else []):
        for _en in _lst:
            _rawfull = _en.get("_raw")
            if _rawfull is None:
                continue
            if "attack" not in _en and ("Weapon Attack:" in _rawfull or
                                        "Spell Attack:" in _rawfull):
                _atk, _ = parse_attack(_rawfull)
                if _atk:
                    _en["attack"] = _atk
            if "save" not in _en and "saving throw" in _rawfull:
                _sv = parse_save(_rawfull)
                if _sv:
                    _en["save"] = _sv
    for _en in traits:
        _en.pop("_raw", None)
    # move passive-worded entries out of actions/legendary into traits
    for lst in (actions, leg["actions"] if leg else []):
        for en in list(lst):
            if "attack" not in en and "save" not in en and "recharge" not in en and "cost" not in en \
                    and re.search(r"has (advantage|disadvantage)|can't|doesn't require|While in|If .* fails",
                                  en["text"], re.I):
                lst.remove(en)
                traits.append(en)
    for _en in traits + actions + reactions + bonus + (leg["actions"] if leg else []):
        _en.pop("_raw", None)
    # structured spellcasting: re-parse from raw blocks of spell traits
    # (spell list lines were merged as continuations; re-split from trait text? instead
    #  re-scan blocks for spell lines)
    e["traits"] = traits
    e["actions"] = actions
    if bonus:
        e["bonusActions"] = bonus
    if reactions:
        e["reactions"] = reactions
    if leg is not None and (leg["actions"] or leg_intro):
        if leg_intro:
            leg["intro"] = leg_intro
        e["legendary"] = leg
    if lair_actions or regional:
        e["lair"] = {}
        if lair_actions:
            e["lair"]["actions"] = lair_actions
        if regional:
            e["lair"]["regionalEffects"] = regional
    if header_all:
        parse_header(e, header_all)
    return e

INDEX_PAGES = []


def finalize_spellcasting(e, raw_text):
    for tr in e.get("traits", []):
        if "spellcasting" not in tr["name"].lower():
            continue
        sc = parse_spellcasting([raw_text])
        if not sc:
            continue
        ability, dc, atk, level, at_w, per_d, by_s = sc
        out = {"ability": ability}
        if dc:
            out["dc"] = dc
        if atk:
            out["attackBonus"] = atk
        if level:
            out["casterLevel"] = level
        if at_w:
            out["atWill"] = at_w
        if per_d:
            out["perDay"] = per_d
        if by_s:
            out["bySlotLevel"] = by_s
        e["spellcasting"] = out
        # keep trait text: condensed lead + verbatim spell lines
        lines = re.findall(r"(?:At will|Cantrips \(at will\)|\d+/day(?: each)?|"
                           r"\d+(?:st|nd|rd|th) level \(\d+ slots?\))\s*:[^:]+?(?="
                           r"(?:At will|Cantrips|\d+/day|\d+(?:st|nd|rd|th) level|$))",
                           raw_text)
        lead = condense(re.split(r"At will|Cantrips|1st level|1/day|2/day|3/day",
                                 raw_text)[0])
        tr["text"] = (lead + " " + " ".join(l.strip() for l in lines)).strip()[:1500]


def main():
    global INDEX_PAGES
    union, idx_names, app_names, items = build_expected()
    INDEX_PAGES[:] = [(n, int(pg)) for n, pg in items]
    print("index entries: %d  appendix dotted: %d  union: %d" % (len(idx_names), len(app_names), len(union)))
    only_idx = [n for n in idx_names if norm_name_key(n) not in {norm_name_key(a) for a in app_names}]
    only_app = [a for a in app_names if norm_name_key(a) not in {norm_name_key(n) for n in idx_names}]
    print("in index not appendix:", only_idx)
    print("in appendix not index:", only_app)
    stream = build_stream()
    # p163 two-column interleave: green abishai's spell list, traits and
    # actions were extracted after red abishai's blocks. Splice the green
    # run (its "At will" spell list through its Claws Hit block) back to
    # directly after the green head so each span holds one monster.
    _gi = next((i for i, b in enumerate(stream) if norm_text(b["text"]).startswith("GREEN ABISHAI")), None)
    _ri = next((i for i, b in enumerate(stream) if norm_text(b["text"]).startswith("REDABISHAI")), None)
    _rs = next((i for i, b in enumerate(stream) if norm_text(b["text"]).startswith("At will: alter self, major image")), None)
    _re = next((i for i, b in enumerate(stream) if norm_text(b["text"]).startswith("Hit: 12 (2d8 + 3)")), None)
    if None not in (_gi, _ri, _rs, _re) and _gi < _ri < _rs < _re:
        stream = stream[:_ri] + stream[_rs:_re + 1] + stream[_ri:_rs] + stream[_re + 1:]
    anchors = find_ac_anchors(stream)
    print("AC anchors:", len(anchors))
    assigned = resolve_names(stream, anchors, idx_names)
    un = [i for i, a in enumerate(assigned) if a is None]
    print("unassigned anchors:", [(anchors[i], stream[anchors[i]]["page"]) for i in un])
    summaries = common.load_summaries(UNIT)
    spans = assemble(stream, anchors, assigned)
    entries = []
    problems = []
    for k, (name, page, start, ai, end) in enumerate(spans):
        if name is None:
            problems.append("anchor %d p%d: no name" % (anchors[k], page))
            continue
        blocks = stream[start:end]
        # drop other anchors' content: cut at next anchor's start marker is already `end`;
        # also cut blocks belonging to next span head? end == next start. ok.
        name = canon_name(name)
        e = parse_monster(name, stream[ai]["page"], blocks, summaries)
        if ("size" not in e or "type" not in e or "alignment" not in e):
            lo = anchors[k - 1] + 1 if k else 0
            g = rescue_stathead(stream, lo, ai, name)
            if g:
                _apply_size_groups(e, g)
        e["_rawspell"] = " ".join(norm_text(b["text"]) for b in blocks
                                  if "spellcasting" in norm_text(b["text"]).lower()
                                  or re.match(r"(At will|Cantrips|\d+/day|\d+(?:st|nd|rd|th) level)",
                                              norm_text(b["text"])))
        entries.append(e)
    # finalize
    for e in entries:
        rawspell = e.pop("_rawspell", "")
        if "_spellraw" in e:
            del e["_spellraw"]
        if "_spell" in e:
            del e["_spell"]
        finalize_spellcasting(e, rawspell)
        e.pop("_ab_partial", None) if "abilities" in e else None
        if "abilities" not in e:
            partial = e.pop("_ab_partial", {})
            fill = ABILITY_OVERRIDES.get(e["name"].lower(), {})
            merged = dict(partial)
            merged.update(fill)
            if len(merged) == 6:
                e["abilities"] = merged
        if "abilities" not in e:
            problems.append("%s: missing abilities" % e["name"])
            continue
        wis = e["abilities"].get("wis", 10)
        pp = e.pop("_pp", None)
        if pp is None:
            pp = 10 + (wis - 10) // 2
        e["passivePerception"] = pp
        for fld in ("saves", "skills", "vulnerabilities", "resistances", "immunities",
                    "conditionImmunities", "senses", "languages", "traits", "actions",
                    "tags", "aliases", "environments"):
            e.setdefault(fld, [] if fld not in ("saves", "skills") else {})
        if isinstance(e.get("saves"), list):
            e["saves"] = {}
        if isinstance(e.get("skills"), list):
            e["skills"] = {}
        ov = STAT_OVERRIDES.get(e["name"].lower(), {})
        for kk, vv in ov.items():
            e.setdefault(kk, vv)
        for kk in ("size", "type", "alignment", "ac", "hp", "speed", "cr", "xp"):
            if kk not in e:
                problems.append("%s: missing %s" % (e["name"], kk))
        summ = summaries.get(e["name"], {})
        if isinstance(summ, dict) and summ.get("summary"):
            e["summary"] = summ["summary"]
        elif isinstance(summ, str):
            e["summary"] = summ
        # drop empty lair shells
        if "lair" in e and not e["lair"]:
            del e["lair"]
    # entries whose stat block is incomplete in the text layer are withheld (not invented);
    # they stay in `expected`, so validation reports them as missing. See notes/monsters-mtof.md.
    bad = {p.split(":", 1)[0] for p in problems}
    entries = [e for e in entries if e["name"] not in bad]
    print("problems: %d" % len(problems))
    for p in problems[:60]:
        print("  !!", p)
    # The Sacred Statue (p195) is a real stat block, but the book prints no
    # Challenge rating for it (rendered page: Languages is followed directly
    # by False Appearance), and the schema requires cr+xp. Withheld by design
    # rather than inventing numbers; excluded from expected so it is not
    # reported missing.
    union = [u for u in union if norm_name_key(u) != "SACREDSTATUE"]
    common.write_unit("monsters", UNIT, [BOOK], union, entries)


if __name__ == "__main__":
    main()
