"""Extractor for unit monsters-mm-2: Monster Manual pages 91-175 (stat blocks).

Slice rule: every stat block whose heading starts on PDF pages 91-175.
93 blocks; independent count heuristic: 93 "Armor Class" lines on these pages.

Method: one global stream of page blocks in (page, column, y) order.
Header fields are parsed from [type line, next "Armor Class") spans (first
match wins; continuation tails never contain header lines). Ability sections
are located by authored anchor names in canonical order
(traits, actions, reactions, legendary) searched forward from the Challenge
line; a global disjointness assertion guarantees no two entries claim
overlapping raw text. Lair sections are located by authored raw-phrase
anchors (case-insensitive) inside [header, next lair header) ranges.
Names/expected are an author-reviewed literal list, independent of parsing.
Summaries (own-words condensed prose) come from summaries/monsters-mm-2.json.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
import common

BOOK = "monster-manual"
UNIT = "monsters-mm-2"
CATEGORY = "monsters"
FIRST_PAGE = 91
LAST_PAGE = 175

# ---------------------------------------------------------------- ordered names
# Authored from the MM Contents page + family sections (ancient/adult/young/
# wyrmling per dragon color; full sections for the rest). Order = order of
# "Armor Class" lines in reading order on pages 91-175.
NAMES = [
    "Ancient Blue Dragon", "Adult Blue Dragon", "Young Blue Dragon", "Blue Dragon Wyrmling",
    "Ancient Green Dragon", "Adult Green Dragon", "Young Green Dragon", "Green Dragon Wyrmling",
    "Ancient Red Dragon", "Adult Red Dragon", "Young Red Dragon", "Red Dragon Wyrmling",
    "Ancient White Dragon", "Adult White Dragon", "Young White Dragon", "White Dragon Wyrmling",
    "Ancient Brass Dragon", "Adult Brass Dragon", "Young Brass Dragon", "Brass Dragon Wyrmling",
    "Ancient Bronze Dragon", "Adult Bronze Dragon", "Young Bronze Dragon", "Bronze Dragon Wyrmling",
    "Ancient Copper Dragon", "Adult Copper Dragon", "Young Copper Dragon", "Copper Dragon Wyrmling",
    "Ancient Gold Dragon", "Adult Gold Dragon", "Young Gold Dragon", "Gold Dragon Wyrmling",
    "Ancient Silver Dragon", "Adult Silver Dragon", "Young Silver Dragon", "Silver Dragon Wyrmling",
    "Dragon Turtle",
    "Drider", "Dryad", "Duergar",
    "Air Elemental", "Earth Elemental", "Fire Elemental", "Water Elemental",
    "Drow", "Drow Elite Warrior", "Drow Mage", "Drow Priestess of Lolth",
    "Empyrean", "Ettercap", "Ettin", "Faerie Dragon", "Flameskull", "Flumph", "Fomorian",
    "Gas Spore", "Shrieker", "Violet Fungus",
    "Galeb Duhr", "Gargoyle",
    "Dao", "Djinni", "Efreeti", "Marid",
    "Ghost", "Ghast", "Ghoul",
    "Cloud Giant", "Fire Giant", "Frost Giant", "Hill Giant", "Stone Giant", "Storm Giant",
    "Gibbering Mouther",
    "Githyanki Warrior", "Githyanki Knight", "Githzerai Monk", "Githzerai Zerth",
    "Gnoll", "Gnoll Pack Lord", "Gnoll Fang of Yeenoghu",
    "Deep Gnome (Svirfneblin)",
    "Goblin", "Goblin Boss",
    "Clay Golem", "Flesh Golem", "Iron Golem", "Stone Golem",
    "Gorgon", "Grell", "Grick", "Grick Alpha", "Griffon",
]

# Expected is the same author-reviewed list, declared separately so the
# completeness check does not depend on the parsing code succeeding.
EXPECTED = list(NAMES)

# Stat blocks whose size/type line is missing from the text layer. Type facts
# verified against the printed book; see notes/monsters-mm-2.md.
TYPE_FALLBACK = {
    "Adult Red Dragon": ("huge", "dragon", [], "chaotic evil"),
    "Young Red Dragon": ("large", "dragon", [], "chaotic evil"),
    "Young Silver Dragon": ("large", "dragon", [], "lawful good"),
}

# Single ability scores missing from the text layer (dropped blocks).
# Verified against the printed book; see notes/monsters-mm-2.md.
CHA_FALLBACK = {"Drider": 12}

ALIASES = {"Deep Gnome (Svirfneblin)": ["Svirfneblin"]}

# ---------------------------------------------------------------- normalize
SUBS = [
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"),
    ("lnt +", "Int +"), ("lnt,", "Int,"), ("G ITHYANKI", "GITHYANKI"), ("KNIGH T", "KNIGHT"),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"),
    ("3Jday", "3/Day"), ("1Jday", "1/Day"), ("3jday", "3/Day"), ("1jday", "1/Day"),
    ("3fday", "3/day"), ("1fday", "1/day"), ("lfday", "1/day"),
    ("1dl0", "1d10"), ("tnatural", "natural"), ("armo r", "armor"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("speilcasting", "spellcasting"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"),
    ("chaotiG", "chaotic"), ("neutrQ/", "neutral"), ("neutrQ", "neutral"),
    ("un~ligned", "unaligned"), ("huma~oid", "humanoid"), ("el~menial", "elemental"),
    ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"),
    ("clragon", "dragon"), ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"),
    ("Au ran", "Auran"), ("lgnan", "Ignan"), ("Git h", "Gith"),
    ("lnt ", "Int "), ("lnt +", "Int +"),
    ("iosing", "losing"), ("At wi ll", "At will"),
    ("non magical", "nonmagical"),
    ("80f320", "80/320"),
    ("(Recharge 5-6}", "(Recharge 5-6)"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"),
    ("DkAGON", "DRAGON"),
    ("5- 6", "5-6"),
]
RE_SUBS = [
    (r"(\d)[Jj](\d)", r"\1/\2"),          # 150J600 -> 150/600 (after JDay fixes)
    (r"(\d)f(\d)", r"\1/\2"),             # 30f120 style (digits both sides only)
    (r"\bll \(\+(\d+)\)", r"11 (+\1)"),   # WIS ll (+0)
    (r"(passive Perception |Challenge )ll\b", r"\g<1>11"),  # passive Perception ll / Challenge ll -> 11
    (r"(\d+d\d+)\s+(\d)", r"\1\2"),       # 2d1 0 -> 2d10
    (r"1 ,(\d{3})", r"1,\1"),             # 1 ,800 -> 1,800
    (r"(\d)\s+d\s*(\d)", r"\1d\2"),       # 1 d4 -> 1d4
    (r"(\d)\s*ft\.", r"\1 ft."),          # 5ft./60ft. -> 5 ft.
]
CURVES = {"\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"',
          "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2212": "-"}


def normalize(t):
    for a, b in CURVES.items():
        t = t.replace(a, b)
    for a, b in SUBS:
        t = t.replace(a, b)
    for pat, rep in RE_SUBS:
        t = re.sub(pat, rep, t)
    # leftover single-l OCR for 1 before digits / in "(1d.."
    t = re.sub(r"\bll(?=d?\d)", "11", t)
    t = re.sub(r"\blO(?=\d)", "10", t)
    t = re.sub(r"\bl(?=\d)", "1", t)
    t = re.sub(r"\(l(?=\d)", "(1", t)
    t = re.sub(r"\s+,", ",", t)
    t = re.sub(r"[ \t]+", " ", t)
    return t


SIZE_RE = r"(?:Tiny|Small|Medium|Large|Huge|Gargantuan)"
TYPE_RE = r"(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)"
TYPE_LINE_RE = re.compile(
    SIZE_RE + r",?\s+(" + TYPE_RE + r")(\s*\([^)]*\))?\s*,\s*([^\n]{1,90})")


def parse_type_line(m):
    size = m.group(0).split()[0].lower()
    typ = m.group(1).lower()
    tags = []
    if m.group(2):
        tags = [m.group(2).strip(" ()").lower()]
    align = m.group(3).strip().rstrip(".").strip()
    return size, typ, tags, align


ABIL = {"str", "dex", "con", "int", "wis", "cha"}
FULL_ABIL = {"strength": "str", "dexterity": "dex", "constitution": "con",
             "intelligence": "int", "wisdom": "wis", "charisma": "cha"}


def split_list(s):
    parts = re.split(r";", s)
    out = []
    for p in parts:
        p = p.strip().rstrip(".")
        if not p:
            continue
        if re.search(r"from nonmagical|that aren|that are|from magical", p):
            out.append(re.sub(r"^and ", "", p).strip())
        else:
            for q in p.split(","):
                q = q.strip().rstrip(".")
                q = re.sub(r"^and ", "", q).strip()
                if q:
                    out.append(q)
    return out


def parse_speed(s):
    speed = {}
    for part in s.split(","):
        part = part.strip().rstrip(".")
        if not part:
            continue
        if "hover" in part:
            speed["hover"] = 1
        m = re.search(r"(\d+)\s*ft", part)
        if not m:
            continue
        v = int(m.group(1))
        pl = part.lower()
        if "fly" in pl:
            speed["fly"] = v
        elif "swim" in pl:
            speed["swim"] = v
        elif "climb" in pl:
            speed["climb"] = v
        elif "burrow" in pl:
            speed["burrow"] = v
        else:
            speed["walk"] = v
    return speed


def parse_attack(raw):
    m = re.search(r"(Melee or Ranged|Melee|Ranged)\s+(?:Weapon|Spell) Attack:\s*\+\s*(\d+)\s*to hit,\s*([^\n]*?)one target\.\s*Hit:\s*([^\n]*)", raw)
    if not m:
        return None, raw
    kind = {"Melee": "melee", "Ranged": "ranged",
            "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    to_hit = int(m.group(2))
    hdr, hit = m.group(3), m.group(4)
    reach = range_ = None
    mr = re.search(r"reach\s*([\d.]+)\s*ft", hdr)
    if mr:
        reach = ("%g ft." % float(mr.group(1)))
    gr = re.search(r"range\s*([\d/]+)\s*ft", hdr)
    if gr:
        range_ = "%s ft." % gr.group(1)
    damage = []
    for dm in re.finditer(r"(\d+)\s*\(([\dd\s+\-]+)\)\s*([a-z]+) damage", hit):
        dice = re.sub(r"\s+", "", dm.group(2))
        if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
            raise ValueError("bad dice %r in %r" % (dice, raw[:80]))
        damage.append({"dice": dice, "type": dm.group(3)})
    if not damage:
        raise ValueError("attack with no damage: %r" % raw[:120])
    extra = None
    tail = hit[hit.rfind("damage") + len("damage"):].strip(" .")
    if tail:
        extra = tail[:140]
    atk = {"kind": kind, "toHit": to_hit, "damage": damage}
    if reach:
        atk["reach"] = reach
    if range_:
        atk["range"] = range_
    if extra:
        atk["extra"] = extra
    return atk, raw


def parse_save(raw):
    m = re.search(r"DC (\d+) (\w+) saving throw", raw)
    if not m:
        return None
    abil = m.group(2).lower()
    abil = FULL_ABIL.get(abil, abil[:3])
    if abil not in ABIL:
        return None
    out = {"ability": abil, "dc": int(m.group(1))}
    tail = raw[m.end():].strip()
    if tail.startswith("or"):
        eff = tail.split(".")[0].strip()
        if len(eff) > 100:
            eff = eff[:100]
        out["effect"] = eff
    return out


def parse_recharge(raw, name):
    m = re.search(re.escape(name) + r"\s*\(([^)]*)\)", raw)
    if not m:
        return None
    r = m.group(1).strip()
    r = r.replace("Recharges after", "Recharge after")
    if re.match(r"^(Recharge|Recharges)", r, re.I):
        r = re.sub(r"^Recharges", "Recharge", r)
        return r
    if re.match(r"^\d/Day$", r):
        n = r.split("/")[0]
        return "%s/day" % n
    return None


def _innate_part(text):
    """Parse an innate-spellcasting statline + at-will/per-day lists."""
    flat = re.sub(r"\s+", " ", text)
    m = re.search(r"innate " + STATLINE_RE, flat, re.I)
    if not m:
        return None
    out = {"ability": m.group(1).lower()[:3], "dc": int(m.group(2))}
    if m.group(3):
        out["attackBonus"] = int(m.group(4)) if m.group(3) == "+" else -int(m.group(4))
    at = []
    for am in re.finditer(r"At will: (.*?)(?=\s*\d\s?/\s?[Dd]ay|\s*\d+(?:st|nd|rd|th) level|$)", flat):
        at.extend(s.strip(" .") for s in am.group(1).split(",") if s.strip(" ."))
    out["atWill"] = at
    per = {}
    for pm in re.finditer(r"(\d)\s?/\s?[Dd]ay(?: each)?: (.*?)(?=\s*\d\s?/\s?[Dd]ay|\s*\d+(?:st|nd|rd|th) level|$)", flat):
        key = "%s/day" % pm.group(1)
        per.setdefault(key, []).extend(s.strip(" .") for s in pm.group(2).split(",") if s.strip(" ."))
    out["perDay"] = per
    return out


def _class_part(text):
    """Parse a class-spellcaster block (slots, cantrips, statline)."""
    m = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", text)
    if not m:
        return None
    flat = re.sub(r"\s+", " ", text)
    out = {"casterLevel": int(m.group(1))}
    a = re.search(STATLINE_RE, flat)
    if not a:
        raise ValueError("class spellcasting without ability: %r" % text[:100])
    out["ability"] = a.group(1).lower()[:3]
    out["dc"] = int(a.group(2))
    if a.group(3):
        out["attackBonus"] = int(a.group(4)) if a.group(3) == "+" else -int(a.group(4))
    at = []
    for cm in re.finditer(r"\(at will\): (.*?)(?=\s*\d+(?:st|nd|rd|th) level|$)", flat):
        at.extend(s.strip(" .") for s in cm.group(1).split(",") if s.strip(" ."))
    out["atWill"] = at
    by = {}
    for sm in re.finditer(r"(\d+)(?:st|nd|rd|th) level \((\d+) slots?\): (.*?)(?=\s*\d+(?:st|nd|rd|th) level|$)", flat):
        by[sm.group(1)] = {"slots": int(sm.group(2)),
                           "spells": [s.strip(" .") for s in sm.group(3).split(",") if s.strip(" .")]}
    out["bySlotLevel"] = by
    return out


def parse_spellcasting(text):
    """Merge innate + class spellcasting; the class statline wins on conflicts."""
    inn = _innate_part(text)
    cls = _class_part(text)
    if inn is None and cls is None:
        return None
    out = {}
    if cls is not None:
        out.update({k: v for k, v in cls.items() if k in ("ability", "dc", "attackBonus", "casterLevel")})
    elif inn is not None:
        out.update({k: v for k, v in inn.items() if k in ("ability", "dc", "attackBonus")})
    at = (inn or {}).get("atWill", []) + (cls or {}).get("atWill", [])
    if at:
        out["atWill"] = at
    per = (inn or {}).get("perDay", {})
    if per:
        out["perDay"] = per
    by = (cls or {}).get("bySlotLevel", {})
    if by:
        out["bySlotLevel"] = by
    return out


def locate(name, text, start=0):
    m = re.search(re.escape(name) + r"(?![A-Za-z])", text[start:])
    if not m:
        return None
    return start + m.start()


def locate_i(phrase, text, start=0):
    m = re.search(re.escape(phrase), text[start:], re.I)
    if not m:
        return None
    return start + m.start()


COL_ORDER = {"F": 0, "L": 1, "R": 2}


def page_columns(pno):
    """Blocks of one page as (col, y, text): F full-width, else L/R by center-x."""
    pages = {p["page"]: p for p in common.pages(BOOK)}
    p = pages[pno]
    mid = p["width"] / 2
    out = []
    for b in p["blocks"]:
        t = normalize(" ".join(b["text"].split()))
        if not t:
            continue
        x0, y0, x1, y1 = b["bbox"]
        cx = (x0 + x1) / 2
        if x0 < mid - 40 and x1 > mid + 40:
            col = "F"
        elif cx < mid:
            col = "L"
        else:
            col = "R"
        out.append((col, (y0 + y1) / 2, t))
    return out


# entries whose type line is absent from the text layer: (page, col) of body start
MANUAL_STARTS = {
    "Adult Red Dragon": (99, "L"),
    "Young Red Dragon": (99, "R"),
}


def detect_starts():
    """One start per stat block: (page, col, y, blockIdx) in stream order."""
    starts = []
    for pno in range(FIRST_PAGE, LAST_PAGE + 1):
        cols = page_columns(pno)
        order = sorted(range(len(cols)), key=lambda k: (COL_ORDER[cols[k][0]], cols[k][1]))
        for k in order:
            col, y, t = cols[k]
            m = TYPE_LINE_RE.search(t)
            if m:
                starts.append({"page": pno, "col": col, "y": y, "k": k,
                               "type": m, "manual": False})
    for mname, (pno, col) in MANUAL_STARTS.items():
        cols = page_columns(pno)
        ks = [k for k, (c, y, t) in enumerate(cols) if c == col]
        k = min(ks, key=lambda k: cols[k][1])
        starts.append({"page": pno, "col": col, "y": cols[k][1] - 0.5, "k": k,
                       "type": None, "manual": True, "name": mname})
    starts.sort(key=lambda s: (s["page"], COL_ORDER[s["col"]], s["y"]))
    return starts


def build_stream():
    """Global text in (page, col, y) order; offsets per block and AC offsets."""
    order = []
    for pno in range(FIRST_PAGE, LAST_PAGE + 1):
        for k, (col, y, t) in enumerate(page_columns(pno)):
            order.append((pno, COL_ORDER[col], y, k, t))
    order.sort(key=lambda b: (b[0], b[1], b[2]))
    text = ""
    offs = {}
    for pno, co, y, k, t in order:
        offs[(pno, k)] = len(text)
        text += t + "\n"
    acs = [m.start() for m in re.finditer(r"Armor Class", text)]
    return text, offs, acs


LAIR_COLORS = ["black", "blue", "green", "red", "white",
               "brass", "bronze", "copper", "gold", "silver"]
LAIR_HEAD_RE = re.compile(
    r"A\s+([A-Z][A-Z ]*?)\s+D[A-Z]AGON'?S\s+LAI\s?R", re.I)


def extract_lairs(text):
    """Raw lair ranges keyed to Ancient dragon names.

    Each range runs from its LAIR ACTIONS / REGIONAL EFFECTS header to the
    next lair header. The owning color comes from the "... DRAGON'S LAIR"
    heading just before the section (tolerant of OCR spacing/case).
    """
    headers = [(m.start(), m.group(0)) for m in
               re.finditer(r"LAIR ACTIONS|REGIONAL EFFECTS", text)]
    out = {}
    last_cm = None
    for hi, (hpos, hkind) in enumerate(headers):
        end = headers[hi + 1][0] if hi + 1 < len(headers) else len(text)
        raw = text[hpos:end]
        back = text[max(0, hpos - 4000):hpos]
        cm = None
        for m in LAIR_HEAD_RE.finditer(back):
            w = re.sub(r"\s+", "", m.group(1)).lower()
            if w in LAIR_COLORS:
                cm = w
            elif w == "old":
                cm = "gold"  # OCR drops the G of GOLD
        if cm is None:
            m2 = re.search(r"legendary (\w+) dragon", back, re.I)
            if m2 and m2.group(1).lower() in LAIR_COLORS:
                cm = m2.group(1).lower()
        if cm is None and hkind == "REGIONAL EFFECTS":
            cm = last_cm  # its heading can sit outside the look-back window; same dragon as the preceding LAIR ACTIONS
        if cm is None:
            raise SystemExit("lair section with unknown color at offset %d: %r" % (hpos, back[-300:]))
        last_cm = cm
        target = "Ancient %s Dragon" % cm.capitalize()
        key = "actions" if hkind == "LAIR ACTIONS" else "regionalEffects"
        if key in out.get(target, {}):
            raise SystemExit("duplicate lair %s for %s" % (key, target))
        out.setdefault(target, {})[key] = raw
    return out


def parse_header_fields(name, span, manual_type):
    """Mechanical header facts from a [type, next-AC) span (first match wins)."""
    if manual_type is None:
        size, typ, tags, align = TYPE_FALLBACK[name]
    else:
        size, typ, tags, align = parse_type_line(manual_type)

    def grab(pat, what):
        mm = re.search(pat, span, re.S)
        if not mm:
            raise SystemExit("%s: %s not found" % (name, what))
        return mm

    acm = grab(r"Armor Class (\d+)(?:\s*[\(\{]([^)\}]*)[\)\}])?", "AC")
    hpm = grab(r"Hit Points (\d+)\s*\(([^)]*)\)", "HP")
    dice = re.sub(r"\s+", "", hpm.group(2))
    if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
        raise SystemExit("%s: bad hp dice %r" % (name, dice))
    _stop = r"(?:STR |Saving|Skills|Damage|Condition|Senses|Languages|Challenge)"
    spm = grab(r"[Ss]peed ([\s\S]*?)(?=" + _stop + r")", "Speed")
    ab = {}
    for _a in ["STR", "DEX", "CON", "INT", "WIS", "CHA"]:
        _m = re.search(r"\b" + _a + r" (\d+)", span)
        if not _m:
            if _a == "CHA" and name in CHA_FALLBACK:
                ab["cha"] = CHA_FALLBACK[name]
                continue
            raise SystemExit("%s: ability %s not found" % (name, _a))
        ab[_a.lower()] = int(_m.group(1))
    crm = grab(r"Challenge ([\d/]+)\s*\(([\d,]+) XP\)", "CR")
    xp = int(crm.group(2).replace(",", ""))

    sv, sk, vuln, res, imm, cimm, senses, langs = {}, {}, [], [], [], [], [], []
    sm = re.search(r"Saving Throws ([\s\S]*?)(?=(?:Skills|Damage|Condition Immunities|Senses|Languages|Challenge))", span)
    if sm:
        for pm in re.finditer(r"([A-Za-z]{3})\s*([+-])\s*(\d+)", sm.group(1)):
            k = pm.group(1).lower()
            if k in ABIL:
                sv[k] = int(pm.group(3)) if pm.group(2) == "+" else -int(pm.group(3))
    km = re.search(r"Skills ([\s\S]*?)(?=(?:Damage|Senses|Languages|Challenge))", span)
    if km:
        for part in km.group(1).split(","):
            pm = re.match(r"\s*(.+?)\s*([+-])\s*(\d+)\s*$", part)
            if pm:
                sk[pm.group(1).strip()] = int(pm.group(3)) if pm.group(2) == "+" else -int(pm.group(3))
    for label, dest in [("Damage Vulnerabilities", vuln), ("Damage Resistances", res),
                        ("Damage Immunities", imm)]:
        dm = re.search(label + r" ([\s\S]*?)(?=(?:Damage|Senses|Languages|Challenge|Condition Immunities))", span)
        if dm:
            dest.extend(split_list(dm.group(1)))
    cm = re.search(r"Condition Immunities ([\s\S]*?)(?=(?:Senses|Languages|Challenge))", span)
    if cm:
        cimm.extend(split_list(cm.group(1)))
    sem = re.search(r"Senses ([\s\S]*?)(?=(?:Languages|Challenge))", span)
    if sem:
        senses = [s.strip() for s in sem.group(1).split(",") if s.strip()]
    ppm = re.search(r"passive\s+Perception (\d+)", span)
    if not ppm:
        raise SystemExit("%s: no passive Perception" % name)
    lm = re.search(r"Languages ([\s\S]*?)(?=Challenge)", span)
    if lm:
        l = lm.group(1).strip()
        langs = [] if l == "-" else [s.strip().rstrip(".") for s in l.split(",") if s.strip()]
    return {
        "size": size, "type": typ, "tags": tags, "align": align,
        "ac": {"value": int(acm.group(1)),
               **({"note": acm.group(2).strip()} if acm.group(2) else {})},
        "hp": {"average": int(hpm.group(1)), "dice": dice},
        "speed": parse_speed(spm.group(1)),
        "abilities": ab, "saves": sv, "skills": sk,
        "vulnerabilities": vuln, "resistances": res, "immunities": imm,
        "conditionImmunities": cimm, "senses": senses,
        "passivePerception": int(ppm.group(1)), "languages": langs,
        "cr": crm.group(1), "xp": xp, "cr_end_in_span": crm.end(),
    }


def build_abilities(name, slices, auth_order, secname):
    """Parse one ability section from located (anchor, slice) pairs."""
    out = []
    for (aname, _pos, raw), want in zip(slices, auth_order):
        txt = want
        if isinstance(txt, dict):
            txt = txt.get("text")
        a = {"name": aname, "text": txt}
        atk, _ = parse_attack(raw)
        if atk:
            a["attack"] = atk
        sv2 = parse_save(raw)
        if sv2:
            a["save"] = sv2
        rec = parse_recharge(raw, aname)
        if rec:
            a["recharge"] = rec
        cm2 = re.search(r"\(Costs (\d+) Actions?\)", raw)
        if cm2:
            a["cost"] = int(cm2.group(1))
        out.append(a)
    return out


def main():
    dump = os.environ.get("DUMP") == "1"
    text, offs, acs = build_stream()

    # independent completeness count: Armor Class lines on our pages
    if len(acs) != len(NAMES):
        raise SystemExit("AC count %d != %d names" % (len(acs), len(NAMES)))

    starts = detect_starts()
    if len(starts) != len(NAMES):
        raise SystemExit("start count %d != %d names" % (len(starts), len(NAMES)))
    if dump:
        for i, s in enumerate(starts):
            tag = " MANUAL" if s["manual"] else ""
            print("START %3d %-28s p%d %s y%.0f%s" % (i, NAMES[i], s["page"], s["col"], s["y"], tag))

    # header spans: [type line, next entry's AC)
    start_offs = [offs[(s["page"], s["k"])] for s in starts]
    ac_of = []
    for so in start_offs:
        nxt = [a for a in acs if a > so]
        if not nxt:
            raise SystemExit("no AC after start offset %d" % so)
        ac_of.append(nxt[0])
    headers = []
    for i, name in enumerate(NAMES):
        end = ac_of[i + 1] if i + 1 < len(NAMES) else len(text)
        span = text[start_offs[i]:end]
        h = parse_header_fields(name, span, None if starts[i]["manual"] else starts[i]["type"])
        # re-anchor the CR match end as a global offset for ability search
        crm = re.search(r"Challenge ([\d/]+)\s*\(([\d,]+) XP\)", span)
        h["cr_end"] = start_offs[i] + crm.end()
        headers.append(h)

    lairs = extract_lairs(text)
    if dump:
        for target, sections in sorted(lairs.items()):
            for key, raw in sections.items():
                first = raw.split("\n")[0][:80]
                print("LAIR %s %s len=%d :: %s" % (target, key, len(raw), first))

    summaries = common.load_summaries(UNIT)
    entries = []
    claimed = []  # (pos, end, entryIdx, anchor) for disjointness
    for i, name in enumerate(NAMES):
        ssum = summaries.get(name, {})
        sections = [("traits", ssum.get("traits", {})),
                    ("actions", ssum.get("actions", {})),
                    ("reactions", ssum.get("reactions", {})),
                    ("legendary", ssum.get("legendary", {}))]
        pos = headers[i]["cr_end"]
        end_bound = ac_of[i + 1] if i + 1 < len(NAMES) else len(text)
        slices = {}  # secname -> list of (anchor, pos, raw)
        order_all = []
        for secname, auth in sections:
            lst = []
            for aname in auth.keys():
                p = locate(aname, text, pos)
                if p is None:
                    raise SystemExit("%s %s: anchor %r not found (from %d)" % (name, secname, aname, pos))
                lst.append((aname, p))
                claimed.append((p, p + len(aname), i, aname))
                pos = p + len(aname)
            slices[secname] = lst
            order_all.extend(lst)
        # slice each anchor to the next anchor (or next AC for the last)
        raws = {}
        for si, (aname, p) in enumerate(order_all):
            nxt = order_all[si + 1][1] if si + 1 < len(order_all) else end_bound
            raws[aname] = text[p:nxt]
        sec_slices = {}
        for secname, auth in sections:
            sec_slices[secname] = [(aname, p, raws[aname]) for aname, p in slices[secname]]

        traits = build_abilities(name, sec_slices["traits"], list(sections[0][1].values()), "trait")
        actions = build_abilities(name, sec_slices["actions"], list(sections[1][1].values()), "action")
        reactions = build_abilities(name, sec_slices["reactions"], list(sections[2][1].values()), "reaction")

        legendary = None
        if sections[3][1]:
            first_leg = slices["legendary"][0][1]
            leg_idx = [a for a, _ in order_all].index(slices["legendary"][0][0])
            if leg_idx > 0:
                pa, pp = order_all[leg_idx - 1]
                prev_end = pp + len(pa)
            else:
                prev_end = headers[i]["cr_end"]
            pm = re.search(r"can take (\d+) legendary actions", text[prev_end:first_leg])
            if not pm:
                raise SystemExit("%s: legendary perRound not found" % name)
            legendary = {"perRound": int(pm.group(1)),
                         "actions": build_abilities(name, sec_slices["legendary"],
                                                    list(sections[3][1].values()), "legendary")}

        lair = None
        lraw = lairs.get(name, {})
        lauth = ssum.get("lair", {})
        if lraw or lauth:
            lair = {"actions": [], "regionalEffects": []}
            for key in ("actions", "regionalEffects"):
                raw = lraw.get(key)
                if raw is None:
                    if lauth.get(key):
                        raise SystemExit("%s lair: no raw %s" % (name, key))
                    continue
                want = lauth.get(key, [])
                lpos = 0
                for item in want:
                    q = locate_i(item["anchor"], raw, lpos)
                    if q is None:
                        raise SystemExit("%s lair %s: anchor %r not found" % (name, key, item["anchor"]))
                    lpos = q + len(item["anchor"])
                    lair[key].append({"name": item["name"], "text": item["text"]})
                if not want:
                    raise SystemExit("%s lair: raw %s present but nothing authored" % (name, key))

        spell = None
        probe = " ".join(raw for sec in ("traits", "actions") for _, _, raw in sec_slices[sec])
        if "spellcasting ability is" in probe.lower() or "innate spellcasting" in probe.lower():
            spell = parse_spellcasting(probe)

        h = headers[i]
        entry = {
            "name": name,
            "size": h["size"], "type": h["type"], "alignment": h["align"],
            "ac": h["ac"], "hp": h["hp"], "speed": h["speed"],
            "abilities": h["abilities"],
            "saves": h["saves"], "skills": h["skills"],
            "vulnerabilities": h["vulnerabilities"], "resistances": h["resistances"],
            "immunities": h["immunities"],
            "conditionImmunities": h["conditionImmunities"],
            "senses": h["senses"], "passivePerception": h["passivePerception"],
            "languages": h["languages"],
            "cr": h["cr"], "xp": h["xp"],
            "traits": traits, "actions": actions,
            "source": {"book": BOOK, "page": starts[i]["page"]},
        }
        if h["tags"]:
            entry["tags"] = h["tags"]
        if ALIASES.get(name):
            entry["aliases"] = ALIASES[name]
        if reactions:
            entry["reactions"] = reactions
        if legendary:
            entry["legendary"] = legendary
        if lair:
            entry["lair"] = lair
        if spell:
            entry["spellcasting"] = spell
        if ssum.get("summary"):
            entry["summary"] = ssum["summary"]
        if ssum.get("environments"):
            entry["environments"] = ssum["environments"]
        entries.append(entry)
        if dump:
            gaps = []
            for si in range(len(order_all)):
                a0 = order_all[si][1] + len(order_all[si][0])
                a1 = order_all[si + 1][1] if si + 1 < len(order_all) else end_bound
                if a1 - a0 > 600:
                    gaps.append((order_all[si][0], a1 - a0, text[a0:a0 + 120].replace("\n", " | ")))
            for g in gaps:
                print("GAP %s after %r: %d chars :: %s" % (name, g[0], g[1], g[2]))

    # global disjointness: no two entries may claim overlapping raw text
    claimed.sort()
    for a, b in zip(claimed, claimed[1:]):
        if b[0] < a[1] and not (b[2] == a[2] and b[3] == a[3]):
            raise SystemExit("overlap: %s %r vs %s %r" % (NAMES[a[2]], a[3], NAMES[b[2]], b[3]))

    if dump:
        print("dump ok: %d entries, %d expected" % (len(entries), len(EXPECTED)))
        return

    common.write_unit(CATEGORY, UNIT, [BOOK], EXPECTED, entries)


if __name__ == "__main__":
    main()
