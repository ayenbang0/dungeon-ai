"""Extractor for unit monsters-mm-2: Monster Manual pages 91-175 (stat blocks).

Strategy (block-based, like monsters-mm-3):
- Raw page blocks in (page, column, y) order; each block normalized.
- Keep stat content (block size <= 8.8, footer/garbage dropped); lore is
  9.1+ and drops out; lair material routes into a lair map by color.
- Entry starts: "Size type, alignment" lines (first match) plus two manual
  starts whose type line is absent from the text layer. Starts must match
  the author-reviewed NAMES list 1:1 in order, and Armor Class blocks must
  alternate with starts (catches false-positive type lines in lore).
- Sections split on ACTIONS/REACTIONS/LEGENDARY ACTIONS header lines;
  entries split on "Name. Rest" block starts. Headerless entries (Young
  Silver Dragon, Drider) relocate attack-like traits into actions.
- Summaries (own-words one-liners) come from summaries/monsters-mm-2.json.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "monster-manual"
UNIT = "monsters-mm-2"
CATEGORY = "monsters"
FIRST_PAGE = 91
LAST_PAGE = 175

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

EXPECTED = list(NAMES)

TYPE_FALLBACK = {
    "Adult Red Dragon": ("huge", "dragon", [], "chaotic evil"),
    "Young Red Dragon": ("large", "dragon", [], "chaotic evil"),
    "Young Silver Dragon": ("large", "dragon", [], "lawful good"),
}

CHA_FALLBACK = {"Drider": 12}

XP_FIX = {"Ancient Blue Dragon": 50000, "Ancient Green Dragon": 41000,
          "Ancient Red Dragon": 62000, "Ancient White Dragon": 25000,
          "Ancient Brass Dragon": 25000, "Ancient Bronze Dragon": 41000,
          "Ancient Copper Dragon": 33000, "Ancient Gold Dragon": 62000,
          "Ancient Silver Dragon": 50000, "Empyrean": 50000}

ALIASES = {"Deep Gnome (Svirfneblin)": ["Svirfneblin"]}

# ---------------------------------------------------------------------------
# Text helpers

SUBS = [
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"),
    ("lnt +", "Int +"), ("lnt,", "Int,"), ("G ITHYANKI", "GITHYANKI"), ("KNIGH T", "KNIGHT"),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"),
    ("3Jday", "3/Day"), ("1Jday", "1/Day"), ("3jday", "3/Day"), ("1jday", "1/Day"),
    ("3fday", "3/day"), ("1fday", "1/day"), ("lfday", "1/day"),
    ("1dl0", "1d10"), ("tnatural armor)", "(natural armor)"), ("armo r", "armor"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("speilcasting", "spellcasting"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"),
    ("chaotiG", "chaotic"), ("neutrQ/", "neutral"), ("neutrQ", "neutral"),
    ("un~ligned", "unaligned"), ("huma~oid", "humanoid"), ("el~menial", "elemental"),
    ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"),
    ("clragon", "dragon"), ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"),
    ("Au ran", "Auran"), ("lgnan", "Ignan"),
    ("lnt ", "Int "), ("lnt +", "Int +"),
    ("iosing", "losing"), ("At wi ll", "At will"),
    ("non magical", "nonmagical"), ("spell caster", "spellcaster"),
    ("80f320", "80/320"),
    ("(Recharge 5-6}", "(Recharge 5-6)"), ("(Recharge 5- 6)", "(Recharge 5-6)"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"), ("DkAGON", "DRAGON"),
    ("5- 6", "5-6"),
]
RE_SUBS = [
    (r"(\d)[Jj](\d)", r"\1/\2"),
    (r"(\d)f(\d)", r"\1/\2"),
    (r"\bll \(\+(\d+)\)", r"11 (+\1)"),
    (r"(passive Perception |Challenge )ll\b", r"\g<1>11"),
    (r"(\d+d\d+)\s+(\d)", r"\1\2"),
    (r"1 ,(\d{3})", r"1,\1"),
    (r"(\d)\s+d\s*(\d)", r"\1d\2"),
    (r"(\d)\s*ft\.", r"\1 ft."),
]
CURVES = {"\u2019": "'", "\u2018": "'", "\u201c": '"', "\u201d": '"',
          "\u2013": "-", "\u2014": "-", "\u2010": "-", "\u2212": "-",
          "\u00AD": "", "\u00A0": " "}


def normalize(t):
    for a, b in CURVES.items():
        t = t.replace(a, b)
    for a, b in SUBS:
        t = t.replace(a, b)
    for pat, rep in RE_SUBS:
        t = re.sub(pat, rep, t)
    t = re.sub(r"\s+", " ", t)
    t = t.replace("Acti9ns", "Actions")
    t = re.sub(r"\bl[Jj]day\b", "1/day", t)
    t = re.sub(r"\bljday\b", "1/day", t)
    t = re.sub(r"\b0n\b", "on", t)
    t = re.sub(r"regair[:~]+s", "regains", t)
    return t.strip()
DICE_RX = re.compile(r"\b[lI\d][\doOlI]*\s*[dDaA]\s*[\doOlI]+")


def fix_dice_token(tok):
    tok = re.sub(r"[lI]", "1", tok)
    tok = re.sub(r"[oO]", "0", tok)
    tok = re.sub(r"[aA]", "d", tok)
    tok = re.sub(r"^[Ss]", "5", tok)
    tok = re.sub(r"(?<=[+-])[iIl]", "1", tok)
    return tok.replace(" ", "")


def fix_dice_text(t):
    return DICE_RX.sub(lambda m: fix_dice_token(m.group(0)), t)


def norm_day(t):
    return re.sub(r"\(?\b(\d)\s*[jJfF/]+\s*[Dd][Aa][Yy]\b\)?",
                  lambda m: m.group(1) + "/day", t)


def clean_spell(s):
    return re.sub(r"\s+", " ", s).strip(" ,;.:r")


SIZE_RE = r"(?:Tiny|Small|Medium|Large|Huge|Gargantuan)"
TYPE_RE = r"(?:aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)"
TYPE_LINE_RE = re.compile(
    SIZE_RE + r",?\s+(" + TYPE_RE + r")(\s*\([^)]*\))?\s*,\s*([^\n]{1,90})")

ABIL = {"str", "dex", "con", "int", "wis", "cha"}
FULL_ABIL = {"strength": "str", "dexterity": "dex", "constitution": "con",
             "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450,
         "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900,
         "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000,
         "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000,
         "24": 62000, "30": 155000}

# ---------------------------------------------------------------------------
# Block stream

COL_ORDER = {"F": 0, "L": 1, "R": 2}


TRIO_RX = re.compile(
    r"^(Detect\. [\s\S]*?)(Tail Attack\. [\s\S]*?)"
    r"(Wing Attack \(Costs 2 Actions\)\. [\s\S]*)$")


def ordered_blocks():
    """(page, col, y, block, text) in reading order, text normalized."""
    out = []
    for p in common.pages(BOOK):
        if not FIRST_PAGE <= p["page"] <= LAST_PAGE:
            continue
        mid = p["width"] / 2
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
            out.append((p["page"], col, (y0 + y1) / 2, b, t))
    out.sort(key=lambda r: (r[0], COL_ORDER[r[1]], r[2]))
    # The text layer glues each dragon's legendary trio (Detect / Tail
    # Attack / Wing Attack) into one single-line block with no whitespace
    # left to split on. Unglue the rigid shape into three blocks; anything
    # Detect-led that is not this shape fails loudly below at split time.
    ung = []
    for (page, col, y, b, t) in out:
        m = TRIO_RX.match(t) if t.startswith("Detect. ") else None
        if t.startswith("Detect. ") and "Tail Attack." in t and not m:
            raise SystemExit("unrecognized Detect-led block p%d%s: %r"
                             % (page, col, t[:100]))
        if m:
            if os.environ.get("DUMP") == "1":
                print("UNGLUE p%d%s trio" % (page, col))
            for k, part in enumerate(m.groups()):
                ung.append((page, col, y + 0.01 * k, b, part))
        else:
            ung.append((page, col, y, b, t))
    return ung


FOOT_RX = re.compile(r"^[Il~]?\s?\d+[\s\d]*[A-Za-z~]?$")
NO_LETTERS_RX = re.compile(r"^[\W\d_~]+$")
SCORE_RX = re.compile(r"\(\s*[+-]?\s*\d+\s*\)")
STATFRAG_RX = re.compile(
    r"STR|DEX|CON|INT|WIS|CHA|Speed|Hit Points|Armor Class|Challenge|"
    r"Immunit|Resist|Vulnerab|Senses|Saving|spell|slot|level \(|attack|"
    r"damage|succeed|DC \d|\(\s*[^\w\s]?\s*\d", re.I)
TYPE_WORD_RX = re.compile(r"\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\s")
# Sidebar headers whose following small blocks are sidebar continuations.
CUT_PREFIXES = ("VARIANT", "SHARDS OF ELEMENTAL EVIL")
BANNED_PHRASES = ("VARIANT", "Ogremoch", "SHARDS OF ELEMENTAL EVIL")
# A large-size block carrying one of these is a stat line at an odd size
# (e.g. Adult Gold's size-12.4 Frightful tail), not lore: keep it.
STAT_SAVE_RX = re.compile(
    r"Melee Weapon Attack|Ranged Weapon Attack|\(Recharge|Hit:|"
    r"Frightful Presence|Legendary Resistance|Multiattack\.|"
    r"Amphibious\.|Ice Walk\.|Spellcasting|saving throw")


def header_kind(text):
    """(kind, rest) if some line starts with a section header (letters-only
    prefix + uppercase/end boundary, so 'LAIR ACTIONS On ...' and OCR-spaced
    'LEG ENDARY ACT IONS' both match). rest = text after the header."""
    lines = text.split("\n")
    for key in ("LAIR ACTIONS", "REGIONAL EFFECTS", "LEGENDARY ACTIONS",
                "REACTIONS", "ACTIONS"):
        want = re.sub(r"[^A-Za-z]", "", key)
        for li, ln in enumerate(lines):
            # OCR sometimes lowercases a header's first letter ('lEGENDARY
            # ACTIONS'): match case-insensitively, boundary on the uppercase.
            s = re.sub(r"[^A-Za-z]", "", ln)
            su = s.upper()
            if su.startswith(want) and (len(su) == len(want)
                                       or su[len(want)].isupper()
                                       or su[len(want)].isdigit()):
                # consume the header words from the raw line (OCR spaces ok)
                count = 0
                cut = len(ln)
                for j, ch in enumerate(ln):
                    if ch.isalpha():
                        count += 1
                    if count == len(want):
                        cut = j + 1
                        break
                rest = (ln[cut:] + "\n" + "\n".join(lines[li + 1:])).strip()
                return key, rest
    return None, ""


def is_footer(text):
    if NO_LETTERS_RX.match(text) and not SCORE_RX.search(text):
        return True
    if FOOT_RX.match(text):
        return True
    if len(text) <= 6 and re.search(r"\d", text) and not re.search(r"[a-z]{2,}", text):
        return True  # page numbers like g8, 1I9, T34
    if re.match(r"^[IVXLivxl1!|~\s.]{1,6}$", text):
        return True  # roman-numeral page numbers like III
    return False


def classify(text, size, font=""):
    """keep | title | title-type | cut | drop — headers via header_kind."""
    if "Hidden" in (font or ""):
        return "drop"  # HiddenHorzOCR blocks are always OCR garbage dupes
    if is_footer(text):
        return "drop"
    if text.startswith(CUT_PREFIXES):
        return "cut"
    if size >= 10:
        return "title"
    if TYPE_LINE_RE.search(text):
        return "title-type"
    if size <= 8.8:
        return "keep"
    if size < 7.0 and STATFRAG_RX.search(text):
        return "keep"
    return "drop"


def salvage_name(text):
    """Stray oversize stat block (e.g. 'J Cold Breath. ...'): strip up to two
    leading junk chars plus a possible single-letter OCR prefix ('J ') and
    accept if it matches the ability-name pattern."""
    t2 = re.sub(r"^[^A-Za-z]{0,3}", "", text)
    t2 = re.sub(r"^[A-Z] (?=[A-Z])", "", t2)
    m = re.match(r"^([A-Z][A-Za-z'/-]+(?: [A-Za-z'/-]+){0,3}"
                 r"(?: \([^)]{1,60}\))?)\. ([A-Z0-9].*)$", t2, re.S)
    if m and len(m.group(1)) <= 60:
        return m.group(1), m.group(2)
    return None


LAIR_HEAD_RE = re.compile(r"A\s+([A-Z][A-Z ]*?)\s+D[A-Z]AGON'?S\s+LAI\s?R", re.I)
LAIR_COLORS = ["black", "blue", "green", "red", "white",
               "brass", "bronze", "copper", "gold", "silver"]


def lair_color(back):
    for m in LAIR_HEAD_RE.finditer(back):
        w = re.sub(r"\s+", "", m.group(1)).lower()
        if w in LAIR_COLORS:
            return w
        if w == "old":
            return "gold"
    m = re.search(r"legendary (\w+) dragon", back, re.I)
    if m and m.group(1).lower() in LAIR_COLORS:
        return m.group(1).lower()
    return None


# entries whose type line is absent from the text layer: (page, col)
MANUAL_STARTS = {
    "Adult Red Dragon": (99, "L"),
    "Young Red Dragon": (99, "R"),
}

# Title-less columns shared by two entries' continuations: (page, col) ->
# [(entry, y_lo, y_hi)]; every block must fall in exactly one range.
SHARED_SPLIT = {
    (95, "R"): [("Adult Green Dragon", 0, 500),
                ("Young Green Dragon", 500, 10000)],
    (102, "R"): [("Adult White Dragon", 0, 570),
                 ("Young White Dragon", 570, 10000)],
    (106, "R"): [("Adult Brass Dragon", 0, 478),
                 ("Young Brass Dragon", 478, 10000)],
    (109, "R"): [("Adult Bronze Dragon", 0, 477),
                 ("Young Bronze Dragon", 477, 10000)],
    (112, "R"): [("Adult Copper Dragon", 0, 473),
                 ("Young Copper Dragon", 473, 10000)],
}


def find_starts(blocks):
    starts = []
    for i, (page, col, y, b, t) in enumerate(blocks):
        if TYPE_LINE_RE.search(t):
            starts.append(i)
    for name, (pno, col) in MANUAL_STARTS.items():
        ks = [i for i, (p, c, y, b, t) in enumerate(blocks)
              if p == pno and c == col]
        k = min(ks, key=lambda i: blocks[i][2])
        starts.append(k)
        MANUAL_STARTS[name] = (pno, col, k)
    starts.sort()
    if len(starts) != len(NAMES):
        raise SystemExit("start count %d != %d names" % (len(starts), len(NAMES)))
    # Every interval [start_i, start_{i+1}) must hold exactly one AC block.
    acs = [i for i, (p, c, y, b, t) in enumerate(blocks) if "Armor Class" in t]
    if len(acs) != len(NAMES):
        raise SystemExit("AC block count %d != %d names" % (len(acs), len(NAMES)))
    for i, s in enumerate(starts):
        nxt = starts[i + 1] if i + 1 < len(starts) else len(blocks)
        owned = [a for a in acs if s <= a < nxt]
        if len(owned) != 1:
            raise SystemExit("start %d (%s): %d AC blocks in interval"
                             % (i, NAMES[i], len(owned)))
    return starts

TITLE_WORDS = {}
for _n in NAMES:
    TITLE_WORDS.setdefault(tuple(sorted(re.sub(r"[^A-Z ]", "", _n.upper()).split())), _n)

# ---------------------------------------------------------------------------
# Field parsers

def parse_type_line(m):
    size = m.group(0).split()[0].lower()
    typ = m.group(1).lower()
    tags = [m.group(2).strip(" ()").lower()] if m.group(2) else []
    align = m.group(3).strip().rstrip(".").strip()
    return size, typ, tags, align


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
    m = re.search(r"(Melee or Ranged|Melee|Ranged) (?:Weapon|Spell) Attack:\s*"
                  r"\+\s*(\d+)\s*to hit,\s*([^\n]*?)\s*Hit:\s*([^\n]*)", raw)
    if not m:
        return None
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
    for dm in re.finditer(r"(\d+)\s*\(([^)]+)\)\s*([a-zA-Z]+) damage",
                          fix_dice_text(hit)):
        dice = fix_dice_token(dm.group(2).replace(" ", ""))
        if "plus" in dice:
            dice = dice.split("plus", 1)[0].rstrip("+ ")
        if not re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
            continue
        dtype = dm.group(3).lower()
        if damage and dtype == damage[-1]["type"]:
            continue
        damage.append({"dice": dice, "type": dtype})
    if not damage:
        # Genuine no-damage rider (e.g. Ettercap Web restrains with no
        # damage): text-only action. But a dice-like Hit: that failed to
        # parse is OCR damage, not a rider: fail loudly.
        if re.search(r"[\dlI]+\s*\(", hit):
            raise ValueError("attack with no damage: %r" % raw[:120])
        return None
    extra = None
    tail = hit[hit.rfind("damage") + len("damage"):]
    tail = re.sub(r"^\s*(plus\s+\d+\s*\([^)]*\)\s*[a-zA-Z]+\s*damage\.?)?", "", tail).strip(" .")
    if tail:
        extra = tail[:140]
    atk = {"kind": kind, "toHit": to_hit, "damage": damage}
    if reach:
        atk["reach"] = reach
    if range_:
        atk["range"] = range_
    if extra:
        atk["extra"] = extra
    return atk


def parse_save(text):
    m = re.search(r"DC\s+(\d+)\s+([A-Za-z]+)\s+saving throw(.*)$", text, re.S)
    if not m:
        return None
    ab = m.group(2)[:3].lower()
    if ab not in ABIL:
        return None
    eff = re.sub(r"\s+", " ", m.group(3)).strip().lstrip(",; ")
    eff = re.sub(r"^(or|taking|and)\s+", "", eff)
    out = {"ability": ab, "dc": int(m.group(1))}
    if eff:
        out["effect"] = eff[:120]
    return out


def parse_recharge(name, text=""):
    for blob in (name, text):
        m = re.search(r"\(Recharge\s*([\d\-–;|lI]+)\s*[)}]", blob)
        if m:
            return m.group(1).replace("|", "-").replace("l", "-").replace("I", "-")
    if re.search(r"Recharge.? after a Short or Long Rest", name, re.I):
        return "Recharge after a Short or Long Rest"
    m = re.search(r"\((\d)/[dD]ay\)", name)
    if m:
        return m.group(1) + "/day"
    return None


def clean_action_name(name):
    return re.sub(r"\s+", " ",
                  re.sub(r"\s*\([^)]*\)\s*$", "", name)
                  if re.search(r"\((Recharge|Recharges|Costs|\d ?/|Recharges)", name)
                  else name).strip()


def parse_action(name, text):
    a = {"name": clean_action_name(name), "text": text}
    atk = parse_attack(name + " " + text if "Weapon Attack" in name else text)
    if atk is None and "Weapon Attack" in text:
        atk = parse_attack(text)
    if atk:
        a["attack"] = atk
    sv = parse_save(text)
    if sv:
        a["save"] = sv
    r = parse_recharge(name, text)
    if r:
        a["recharge"] = r
    m = re.search(r"\(Costs (\d+) Actions?\)", name)
    if m:
        a["cost"] = int(m.group(1))
    return a


def parse_spellcasting(text):
    t = norm_day(re.sub(r"\s+", " ", fix_dice_text(text)))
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
    if ability not in ABIL:
        return None
    sc = {"ability": ability}
    if dc:
        sc["dc"] = dc
    if atk is not None:
        sc["attackBonus"] = atk
    if level:
        sc["casterLevel"] = level
    atw = re.search(r"(?:Cantrips\s*\([Aa]t will\)|[Aa]t will)\s*:\s*([^.]*?)"
                    r"(?=\s*\d\s?/\s?day|\s*\d+(?:st|nd|rd|th) level|\s*$)", t)
    spells_atw = [clean_spell(s) for s in atw.group(1).split(",") if clean_spell(s)] if atw else []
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


def split_entries(body):
    # strip OCR junk prefixes on continuation lines ('-. j Magic Resistance.')
    body = re.sub(r"(?m)^[^A-Za-z]{1,3}[a-z] ", "", body)
    parts = re.split(
        r"\n(?=[A-Z][A-Za-z'/-]+(?: [A-Za-z'/-]+){0,3}"
        r"(?: \([^)\n]{1,60}\))?\. (?:[A-Z0-9\"']))", body)
    out = []
    for p in parts:
        p = re.sub(r"\s+", " ", p).strip()
        m = re.match(r"^([A-Z][A-Za-z'/-]+(?: [A-Za-z'/-]+){0,3}"
                     r"(?: \([^)]{1,60}\))?)\. (.*)$", p, re.S)
        if m and len(m.group(1)) <= 60:
            out.append((m.group(1).strip(), re.sub(r"\s+", " ", m.group(2)).strip()))
        elif p:
            if out:
                out[-1] = (out[-1][0], out[-1][1] + " " + p)
    return out
def mid_split(text, names):
    """Insert block boundaries at mid-line sentence starts that reuse a
    known entry name (text-layer gluing destroys within-block newlines).
    Only genuine sentence boundaries ('. Name. ') qualify, so possessive
    mentions ('use its Frightful Presence') never match; block starts
    (after newline) are left for split_entries. Unknown names never
    split, so prose inventions ('Large or smaller creature') are safe."""
    for nm in sorted(names, key=len, reverse=True):
        if len(nm) < 3:
            continue
        text = re.sub(r"(?<!\n)\. (%s)\. (?=[A-Z0-9\"'])" % re.escape(nm),
                      r".\n%s. " % nm, text)
    return text


def split_pre(content, name="", dump=False):
    """Split pre-Challenge head from the traits body (with the lowercase
    first-word OCR repair). Shared by discovery and build."""
    pre = "\n".join(content["pre"])
    m = re.search(r"Challenge (?:0|1/8|1/4|1/2|\d+)\s*\([\d,]+\s*XP\)", pre)
    if not m:
        raise SystemExit("%s: Challenge line missing from head" % name)
    traits_text = pre[m.end():]
    m0 = re.match(r"^(\s*)([a-z][A-Za-z'/-]*)(\.)", traits_text)
    if m0:
        traits_text = (m0.group(1) + m0.group(2).capitalize() + m0.group(3)
                       + traits_text[m0.end():])
        if dump:
            print("LOWERCASE-REPAIR %s: %r" % (name, m0.group(2)))
    return pre, m.end(), traits_text


def parse_header_fields(name, head, manual_type):
    if manual_type is None:
        size, typ, tags, align = TYPE_FALLBACK[name]
    else:
        size, typ, tags, align = parse_type_line(manual_type)

    def grab(pat, what):
        mm = re.search(pat, head, re.S)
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
        # Values suffer OCR letter/digit confusion ('l3' for 13); convert a
        # small class and let the modifier-agreement check below arbitrate.
        _m = re.search(r"\b" + _a + r"\s+([lI\d][\dlI]*)\s*\(\s*([+-])\s*([lI\d]+)\s*\)", head)
        if not _m:
            if _a == "CHA" and name in CHA_FALLBACK:
                ab["cha"] = CHA_FALLBACK[name]
                continue
            raise SystemExit("%s: ability %s not found" % (name, _a))
        val = int(_m.group(1).replace("l", "1").replace("I", "1"))
        if not 1 <= val <= 30:
            raise SystemExit("%s: ability %s=%d out of range" % (name, _a, val))
        mod = int(_m.group(3).replace("l", "1").replace("I", "1"))
        mod = mod if _m.group(2) == "+" else -mod
        if (val - 10) // 2 != mod:
            raise SystemExit("%s: ability %s=%d disagrees with modifier %s%s"
                             % (name, _a, val, _m.group(2), _m.group(3)))
        ab[_a.lower()] = val
    crm = grab(r"Challenge ([\d/]+)\s*\(([\d,]+) XP\)", "CR")
    # Raw text-layer OCR errors in the XP figure (CRs verified correct; XP
    # restored from the standard CR table): p91 Ancient Blue 50000,
    # p94 Ancient Green 41000, p98 Ancient Red 62000, p101 Ancient White
    # 25000, p105 Ancient Brass 25000, p108 Ancient Bronze 41000,
    # p111 Ancient Copper 33000, p114 Ancient Gold 62000,
    # p117 Ancient Silver 50000, p131 Empyrean 50000.
    xp = XP_FIX.get(name, int(crm.group(2).replace(",", "")))

    sv, sk, vuln, res, imm, cimm, senses, langs = {}, {}, [], [], [], [], [], []
    sm = re.search(r"Saving Throws ([\s\S]*?)(?=(?:Skills|Damage|Condition Immunities|Senses|Languages|Challenge))", head)
    if sm:
        for pm in re.finditer(r"([A-Za-z]{3})\s*([+-])\s*([lI\d]+)", sm.group(1)):
            k = pm.group(1).lower()
            if k in ABIL:
                _v = int(pm.group(3).replace("l", "1").replace("I", "1"))
                sv[k] = _v if pm.group(2) == "+" else -_v
    km = re.search(r"Skills ([\s\S]*?)(?=(?:Damage|Senses|Languages|Challenge))", head)
    if km:
        for part in km.group(1).split(","):
            pm = re.match(r"\s*(.+?)\s*([+-])\s*([lI\d]+)\s*$", part)
            if pm:
                _v = int(pm.group(3).replace("l", "1").replace("I", "1"))
                sk[pm.group(1).strip()] = _v if pm.group(2) == "+" else -_v
    for label, dest in [("Damage Vulnerabilities", vuln), ("Damage Resistances", res),
                        ("Damage Immunities", imm)]:
        dm = re.search(label + r" ([\s\S]*?)(?=(?:Damage|Senses|Languages|Challenge|Condition Immunities))", head)
        if dm:
            dest.extend(split_list(dm.group(1)))
    cm = re.search(r"Condition Immunities ([\s\S]*?)(?=(?:Senses|Languages|Challenge))", head)
    if cm:
        cimm.extend(split_list(cm.group(1)))
    sem = re.search(r"Senses ([\s\S]*?)(?=(?:Languages|Challenge))", head, re.I)
    if sem:
        senses = [s.strip() for s in sem.group(1).split(",") if s.strip()]
    ppm = re.search(r"passive\s+Perception (\d+)", head)
    if not ppm:
        raise SystemExit("%s: no passive Perception" % name)
    lm = re.search(r"Languages ([\s\S]*?)(?=Challenge)", head, re.I)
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
        "cr": crm.group(1), "xp": xp,
    }


ATTACK_LIKE_RX = re.compile(
    r"Weapon Attack|Multiattack|\(Recharge|DC \d+.*saving throw", re.I)


# ---------------------------------------------------------------------------
# Main

def route(blocks, starts, dump):
    """Assign content blocks to entries; lair blocks to the lair map.

    Layout problem: big stat blocks are threaded across the column break
    (entry A's left part, entry B's title+left part, A's right part, B's
    right part on one page). So each (page, col) column is first split
    into segments at entry-start blocks; title-less head segments
    (continuations) are attributed to entries left open on the previous
    column (oldest first on R columns, youngest on L/F columns after a
    page break). Shared title-less columns holding two entries need an
    explicit y-range split in SHARED_SPLIT. Lair headers/content are
    claimed in global flow order first and excluded from entry streams.
    Returns (contents, lairs, title_warn).
    """
    n = len(NAMES)
    contents = [{"head_type": None, "pre": [], "traits": [], "actions": [],
                 "reactions": [], "legendary": []} for _ in range(n)]
    lairs = {}
    start_of = {s: i for i, s in enumerate(starts)}
    full_text = "\n".join(t for _, _, _, _, t in blocks)
    offs = []
    pos = 0
    for _, _, _, _, t in blocks:
        offs.append(pos)
        pos += len(t) + 1
    # ---- pass A: claim lair blocks in global flow order ----
    lair_claimed = set()
    lair_color_now = None
    lair_bucket = None
    in_lair = False
    for bi, (page, col, y, b, t) in enumerate(blocks):
        hk, rest = header_kind(t)
        if hk == "LAIR ACTIONS" or hk == "REGIONAL EFFECTS":
            back = full_text[max(0, offs[bi] - 4000):offs[bi]]
            c = lair_color(back)
            if c is None:
                c = lair_color(t)
            if c is None:
                raise SystemExit("lair section with unknown color at block %d (p%d)" % (bi, page))
            lair_color_now = c
            in_lair = True
            lair_bucket = "actions" if hk == "LAIR ACTIONS" else "regional"
            lairs.setdefault(c, {"actions": [], "regional": []})
            lair_claimed.add(bi)
            if hk == "REGIONAL EFFECTS" and rest:
                lairs[c]["regional"].append(" ".join(rest.split("\n")))
            if dump:
                print("LAIR %s %s p%d" % (c, lair_bucket, page))
            continue
        if bi in start_of:
            in_lair = False
            continue
        if hk is not None and in_lair:
            # an ability header ends the lair section
            in_lair = False
            continue
        if in_lair:
            size = b.get("size") or 0
            if (not is_footer(t) and 7.0 <= size < 10.5
                    and not t.startswith(CUT_PREFIXES)):
                lairs[lair_color_now][lair_bucket].append(t)
            lair_claimed.add(bi)
    # ---- pass B: split columns into segments at starts and titles ----
    # seg entries: int (start), ("title", i), ("void",), None (continuation)
    col_keys = []
    col_segs = {}  # (page, col) -> list of [entry|None, [bi...]]
    for bi, (page, col, y, b, t) in enumerate(blocks):
        if bi in lair_claimed:
            continue
        key = (page, col)
        if key not in col_segs:
            col_segs[key] = []
            col_keys.append(key)
        seg = col_segs[key]
        if bi in start_of:
            seg.append([start_of[bi], [bi]])
            continue
        size = b.get("size") or 0
        words = tuple(sorted(re.sub(r"[^A-Z ]", "", t.upper()).split()))
        if size >= 9.5 and words in TITLE_WORDS and not TYPE_LINE_RE.search(t):
            seg.append([("title", NAMES.index(TITLE_WORDS[words])), [bi]])
            continue
        if (size >= 9.5 and not TYPE_LINE_RE.search(t)
                and re.sub(r"[^A-Za-z]", "", t)
                and (t.upper() == t or len(t) < 60)):
            seg.append([("void",), [bi]])
            continue
        # Blocks after a lore void start a fresh continuation segment; the
        # void must not swallow the stat flow resuming below it (p115R).
        if not seg or (isinstance(seg[-1][0], tuple)
                       and seg[-1][0] == ("void",)):
            seg.append([None, []])
        seg[-1][1].append(bi)
    # ---- pass C: attribute continuation heads ----
    owned = [[] for _ in range(n)]  # entry -> [bi] in flow order
    col_tail = {}  # (page, col) -> entries owning content, in order
    title_warn = []
    def has_stat(e, pk):
        for b_ in owned[e]:
            p2, c2, _y2, b2, t2 = blocks[b_]
            if (p2, c2) != pk:
                continue
            sz = b2.get("size") or 0
            hk2, _r2 = header_kind(t2)
            if 7.0 <= sz < 9.0 or hk2 is not None or TYPE_LINE_RE.search(t2):
                return True
        return False

    for ci, key in enumerate(col_keys):
        page, col = key
        segs = col_segs[key]
        prev_entries = []
        prev_key = None
        for pj in range(ci - 1, -1, -1):
            if col_tail[col_keys[pj]]:
                prev_key = col_keys[pj]
                prev_entries = col_tail[prev_key]
                break
        starts_here = {ent for (ent, _bis) in segs if isinstance(ent, int)}
        for si, (ent, bis) in enumerate(segs):
            if isinstance(ent, int):
                owned[ent].extend(bis)
                continue
            if isinstance(ent, tuple) and ent and ent[0] == "title":
                owned[ent[1]].extend(bis)
                continue
            if isinstance(ent, tuple):
                # void (lore header): dropped, dump-visible
                if dump and bis:
                    print("VOID p%d%s %r" % (page, col, blocks[bis[0]][4][:50]))
                continue
            # title-less head: continuation of a previous-column entry
            if not bis:
                continue
            if key in SHARED_SPLIT:
                ranges = SHARED_SPLIT[key]
                for b_ in bis:
                    yy = blocks[b_][2]
                    hit = [nm for (nm, lo, hi) in ranges if lo <= yy < hi]
                    if len(hit) != 1:
                        raise SystemExit("shared split ambiguity p%d%s y=%d" % (page, col, yy))
                    owned[NAMES.index(hit[0])].append(b_)
                if dump:
                    print("SHARED p%d%s %d blocks" % (page, col, len(bis)))
                continue
            if not prev_entries:
                if dump:
                    print("PRE-UNIT p%d%s %d blocks dropped" % (page, col, len(bis)))
                continue
            if starts_here:
                # an entry starts in this column: the head is the oldest
                # open entry's interrupted tail (its continuation is explicit)
                chosen = prev_entries[0]
            else:
                # head-only column: the newest prev entry still holding
                # stat in the previous column. Ambiguity raises only when
                # the head itself holds stat (a lore head drops whoever
                # owns it); otherwise the newest candidate takes it.
                cands = [e for e in prev_entries if has_stat(e, prev_key)]
                head_stat = False
                for b_ in bis:
                    _p2, _c2, _y2, b2_, t2_ = blocks[b_]
                    sz2 = b2_.get("size") or 0
                    hk2_, _r2_ = header_kind(t2_)
                    if (7.0 <= sz2 < 9.0 or hk2_ is not None
                            or TYPE_LINE_RE.search(t2_)):
                        head_stat = True
                        break
                if len(cands) == 1:
                    chosen = cands[0]
                elif not cands or not head_stat:
                    chosen = cands[-1] if cands else prev_entries[-1]
                else:
                    raise SystemExit(
                        "ambiguous continuation p%d%s [%s]: add SHARED_SPLIT"
                        % (page, col, ",".join(NAMES[e] for e in cands)))
            if dump:
                print("CONT p%d%s -> %s (prev %s)" % (
                    page, col, NAMES[chosen],
                    ",".join(NAMES[e] for e in prev_entries)))
        # tail: start-segment entries in order, plus head-title entries
        # whose start follows in the same column (genuine head titles).
        # Stray lore-titles (no start here) and voids never count.
        tail = []
        for ent, bis in segs:
            if isinstance(ent, int):
                if ent not in tail:
                    tail.append(ent)
            elif (isinstance(ent, tuple) and ent and ent[0] == "title"
                    and ent[1] in starts_here and ent[1] not in tail):
                tail.append(ent[1])
            elif ent is None and bis and prev_entries:
                if starts_here:
                    if prev_entries[0] not in tail:
                        tail.append(prev_entries[0])
                else:
                    cands = [e for e in prev_entries if has_stat(e, prev_key)]
                    pick = cands[-1] if cands else prev_entries[-1]
                    if pick not in tail:
                        tail.append(pick)
        # shared splits add their entries to the tail in range order
        if key in SHARED_SPLIT:
            for nm, _lo, _hi in SHARED_SPLIT[key]:
                e = NAMES.index(nm)
                if e not in tail:
                    tail.append(e)
        col_tail[key] = tail
    # ---- pass D: route each entry's stream through section logic ----
    for i in range(n):
        name = NAMES[i]
        cur_stream = sorted(owned[i])
        mode_section = "pre"
        skip_micro = False
        for bi in cur_stream:
            page, col, y, b, t = blocks[bi]
            size = b.get("size") or 0
            hk, rest = header_kind(t)
            if hk is not None:
                mode_section = {"ACTIONS": "actions", "REACTIONS": "reactions",
                                "LEGENDARY ACTIONS": "legendary"}[hk]
                if rest:
                    t = rest
                else:
                    continue
            if mode_section == "pre" and contents[i]["head_type"] is None:
                m = TYPE_LINE_RE.search(t)
                if m:
                    contents[i]["head_type"] = m
            if skip_micro:
                if size < 8.8 and hk is None:
                    if dump:
                        print("CUT-CONT %s p%d" % (name, page))
                    continue
                skip_micro = False
            font = b.get("font") or ""
            cls = classify(t, size, font)
            if cls == "cut":
                skip_micro = True
                if dump:
                    print("CUT %s p%d %r" % (name, page, t[:60]))
                continue
            if cls == "title-type":
                continue
            # Micro-OCR junk (<7pt) is never stat body (stat runs 7.7+).
            if hk is None and size < 7.0:
                if dump:
                    print("MICRO-DROP %s p%d%s sz=%.1f %r" % (
                        name, page, col, size, t[:60].replace("\n", " | ")))
                continue
            # Lore bodies are set ~1pt larger than stat text; drop them —
            # unless the text carries stat-continuation markers (an odd-size
            # stat line like Adult Gold's size-12.4 Frightful tail, p115R).
            # Headers (hk) are exempt. Every drop is dump-visible.
            if hk is None and size >= 9.0 and not STAT_SAVE_RX.search(t):
                if dump:
                    print("LORE-DROP %s p%d%s sz=%.1f %r" % (
                        name, page, col, size, t[:60].replace("\n", " | ")))
                continue
            if hk is None and size >= 9.0 and dump:
                print("STAT-SAVE %s p%d%s sz=%.1f %r" % (
                    name, page, col, size, t[:60].replace("\n", " | ")))
            if cls == "keep" or (hk is None and size >= 9.0):
                # second disjunct: STAT-SAVE block (lore already continued)
                contents[i]["pre" if mode_section == "pre" else mode_section].append(t)
                continue
            if font.find("Italic") < 0:
                sv = salvage_name(t)
                if sv is not None:
                    contents[i]["pre" if mode_section == "pre" else mode_section].append(
                        sv[0] + ". " + sv[1])
                    if dump:
                        print("SALVAGE %s p%d %r" % (name, page, sv[0]))
                    continue
            if cls == "title" and size >= 10.5 and not TYPE_LINE_RE.search(t):
                words = set(re.sub(r"[^A-Z ]", "", t.upper()).split())
                want = set(re.sub(r"[^A-Z ]", "", name.upper()).split())
                if words and words != want:
                    title_warn.append((name, page, t[:70]))
            # drop / title-type / unmatched title: ignore
    # every non-lair block is owned exactly once (except pre-unit heads)
    seen = {}
    for i in range(n):
        for _b in owned[i]:
            seen[_b] = seen.get(_b, 0) + 1
    for b_, c_ in seen.items():
        if c_ > 1:
            raise SystemExit("block %d owned twice" % b_)
    return contents, lairs, title_warn


def build_entry(name, content, summaries, page, dump, glue_names=()):
    head_text = ""
    if content["head_type"] is not None:
        head_text = content["head_type"].group(0) + "\n"
    pre, head_end, traits_text = split_pre(content, name, dump)
    head_text += pre[:head_end]
    base = parse_header_fields(
        name, fix_dice_text(head_text),
        None if content["head_type"] is None else content["head_type"])
    if base["cr"] in CR_XP and CR_XP[base["cr"]] != base["xp"]:
        raise SystemExit("%s: XP mismatch for CR %s: %d"
                         % (name, base["cr"], base["xp"]))

    chunks = split_entries(mid_split(traits_text, glue_names))
    if not chunks:
        raw = re.sub(r"\s+", " ", traits_text).strip()
        if raw:
            raise SystemExit("%s: unparseable traits text: %r" % (name, raw[:120]))

    traits = []
    actions = []
    spellcasting = None
    for ename, etext in chunks:
        low = ename.lower()
        if low.startswith("spellcasting") and "innate" not in low and "slots" in etext:
            sc = parse_spellcasting(etext)
            if sc:
                spellcasting = sc
                continue
        if low.startswith("innate spellcasting") and "at will" in etext.lower():
            sc = parse_spellcasting(etext)
            if sc and (sc.get("bySlotLevel") or sc.get("perDay") or sc.get("atWill")):
                if "spellcasting ability is" in etext.lower():
                    if spellcasting:
                        for k in ("ability", "dc", "attackBonus", "casterLevel"):
                            if k in sc:
                                spellcasting[k] = sc[k]
                        spellcasting.setdefault("atWill", []).extend(sc.get("atWill", []))
                        for k, v in sc.get("perDay", {}).items():
                            spellcasting.setdefault("perDay", {}).setdefault(k, []).extend(v)
                        for k, v in sc.get("bySlotLevel", {}).items():
                            spellcasting.setdefault("bySlotLevel", {})[k] = v
                    else:
                        spellcasting = sc
                    continue
        traits.append(parse_action(ename, etext) if ATTACK_LIKE_RX.search(etext) else
                      {"name": ename, "text": etext})
    # actions section
    for ename, etext in split_entries(
            mid_split("\n".join(content["actions"]), glue_names)):
        actions.append(parse_action(ename, etext))
    if not content["actions"]:
        moved = [t for t in traits if ATTACK_LIKE_RX.search(t["text"])]
        if moved and any("ttack" in t["text"] or "Multiattack" in t["text"]
                         for t in moved):
            if dump:
                print("RELOCATE %s: %s" % (name, [t["name"] for t in moved]))
            for t in moved:
                traits.remove(t)
                actions.append(t)
    reactions = [parse_action(n, t) for n, t in
                 split_entries(mid_split("\n".join(content["reactions"]),
                                         glue_names))]
    legendary = None
    if content["legendary"]:
        leg = "\n".join(content["legendary"])
        m = re.search(r"can take (\d+) legendary actions", leg)
        per = int(m.group(1)) if m else 3
        intro = re.sub(r"\s+", " ", re.split(r"(?:Only one|The \w+ regains)",
                                             leg, maxsplit=1)[0]).strip()
        entries = split_entries(mid_split(leg, glue_names))
        legacts = []
        for n_, t_ in entries:
            if "legendary action" in (n_ + " " + t_).lower() and len(t_) > 200:
                continue
            legacts.append(parse_action(n_, t_))
        if legacts and ("legendary action" in legacts[0]["text"].lower()
                        and "can take" in legacts[0]["text"].lower()):
            legacts = legacts[1:]
        legendary = {"perRound": per, "actions": legacts}
        # White dragons print the Ice Walk trait after the legendary block;
        # restore it to traits.
        for a in [x for x in legacts if x["name"] == "Ice Walk"]:
            legacts.remove(a)
            if not any(t["name"] == "Ice Walk" for t in traits):
                traits.append({"name": a["name"], "text": a["text"]})
            if dump:
                print("ICEWALK %s" % name)
        if intro and len(intro) < 400:
            legendary["intro"] = intro

    # every Weapon Attack action must have parsed attack data, unless its
    # Hit: holds no dice at all (genuine no-damage rider: text-only)
    for a in actions + reactions + (legendary["actions"] if legendary else []):
        if ("Weapon Attack" in a["text"] and "attack" not in a
                and re.search(r"Hit:[^\n]*[\dlI]+\s*\(", a["text"])):
            raise SystemExit("%s: attack parse failed for %r" % (name, a["name"]))
        if "(Recharge" in a["name"] and "recharge" not in a:
            raise SystemExit("%s: recharge parse failed for %r" % (name, a["name"]))
        if "(Costs" in a["name"] and "cost" not in a:
            raise SystemExit("%s: cost parse failed for %r" % (name, a["name"]))
        for banned in BANNED_PHRASES:
            blob = a["name"] + " " + a["text"]
            if banned in blob:
                raise SystemExit("%s: sidebar leak in %r" % (name, a["name"]))
    for t_ in traits:
        for banned in BANNED_PHRASES:
            if banned in t_["name"] + " " + t_["text"]:
                raise SystemExit("%s: sidebar leak in trait %r" % (name, t_["name"]))
    # Coherence: no duplicate ability names (catches cross-entry pollution).
    # Dragon sub-breaths are expanded later; wrappers are exempt here.
    for label, lst in (("trait", traits), ("action", actions),
                       ("reaction", reactions),
                       ("legendary", legendary["actions"] if legendary else [])):
        seen = set()
        for a in lst:
            if a["name"] in seen and a["name"] != "Breath Weapons":
                raise SystemExit("%s: duplicate %s %r" % (name, label, a["name"]))
            seen.add(a["name"])

    # Breath-weapon layouts: (a) wrapper + sub-breaths in one block, (b) each
    # in its own block (sub-breaths share the wrapper's Recharge 5-6), (c) a
    # sub-breath name glued mid-text ('...much damage. Paralyzing Breath. ...').
    # (a) same-block wrapper split
    expanded = []
    for a in actions:
        m = re.match(r"(?i)^breath weapons(.*?)following breath weapons\.\s*(.*)$",
                     a["name"] + ". " + a["text"], re.S)
        if m and re.search(r"[A-Z][a-z]+ Breath\. ", m.group(2)):
            subs = re.split(r"(?=([A-Z][a-z]+ Breath)\. )", m.group(2))
            kids = []
            for s in subs:
                s = s.strip()
                if re.match(r"^[A-Z][a-z]+ Breath$", s) or not s:
                    continue
                mm = re.match(r"^([A-Z][a-z]+ Breath)\. (.*)$", s, re.S)
                if mm:
                    kids.append(parse_action(mm.group(1), mm.group(1) + ". " + mm.group(2)))
                elif kids:
                    kids[-1]["text"] += " " + s
                    sv2 = parse_save(kids[-1]["text"])
                    if sv2:
                        kids[-1]["save"] = sv2
            if kids:
                for k in kids:
                    k.setdefault("recharge", a.get("recharge", "5-6"))
                    expanded.append(k)
                if dump:
                    print("BREATH-SPLIT %s: %s" % (name, [k["name"] for k in kids]))
                continue
        expanded.append(a)
    actions = expanded
    # (b) mid-text sub-breath glued into a previous breath's text
    t2 = []
    for a in actions:
        m = re.search(r"\. ([A-Z][a-z]+ Breath)\. ", a["text"])
        if m and not a["name"].lower().startswith("breath weapons"):
            head, tail = a["text"].split(m.group(0), 1)
            a["text"] = head.strip()
            sv = parse_save(a["text"])
            if sv:
                a["save"] = sv
            nb = parse_action(m.group(1), m.group(1) + ". " + tail.strip())
            if "recharge" not in nb and "recharge" in a:
                nb["recharge"] = a["recharge"]
            t2.append(a)
            t2.append(nb)
            if dump:
                print("BREATH-UNGLUE %s: %r" % (name, m.group(1)))
        else:
            t2.append(a)
    actions = t2
    # (c) wrapper recharge propagates to following recharge-less sub-breaths
    for i, a in enumerate(actions):
        if re.match(r"(?i)breath weapons", a["name"]) and "recharge" in a:
            for b_ in actions[i + 1:]:
                if re.search(r"(?i)breath$", b_["name"]) and "recharge" not in b_:
                    b_["recharge"] = a["recharge"]
                else:
                    break
    # (d) lone dragon breath without a recharge tag: every MM dragon breath
    # is Recharge 5-6, so default it (loud in dump for review).
    for a in actions:
        if (re.match(r"(?i)^[a-z]+ breath$", a["name"]) and "recharge" not in a
                and base["type"] == "dragon"):
            a["recharge"] = "5-6"
            if dump:
                print("BREATH-DEFAULT %s: %r" % (name, a["name"]))

    entry = {
        "name": name,
        "size": base["size"], "type": base["type"], "alignment": base["align"],
        "ac": base["ac"], "hp": base["hp"], "speed": base["speed"],
        "abilities": base["abilities"],
        "saves": base["saves"], "skills": base["skills"],
        "vulnerabilities": base["vulnerabilities"], "resistances": base["resistances"],
        "immunities": base["immunities"],
        "conditionImmunities": base["conditionImmunities"],
        "senses": base["senses"], "passivePerception": base["passivePerception"],
        "languages": base["languages"],
        "cr": base["cr"], "xp": base["xp"],
        "traits": traits, "actions": actions,
        "source": {"book": BOOK, "page": page},
    }
    if base["tags"]:
        entry["tags"] = base["tags"]
    if ALIASES.get(name):
        entry["aliases"] = ALIASES[name]
    if reactions:
        entry["reactions"] = reactions
    if legendary:
        entry["legendary"] = legendary
    if spellcasting:
        entry["spellcasting"] = spellcasting
    summ = summaries.get(name, {})
    if isinstance(summ, dict) and summ.get("summary"):
        entry["summary"] = summ["summary"]
    return entry


def assemble_lairs(lairs, dump):
    out = {}
    for color, secs in lairs.items():
        target = "Ancient %s Dragon" % color.capitalize()
        # actions: block groups; continuation blocks start lowercase/digit
        acts = []
        for blk in secs["actions"]:
            if acts and re.match(r"^[a-z0-9]", blk.strip()):
                acts[-1] += " " + blk
            else:
                acts.append(blk)
        actions = [{"name": "Lair Action %d" % (i + 1),
                    "text": re.sub(r"\s+", " ", a).strip()}
                   for i, a in enumerate(acts) if a.strip()]
        regtext = " ".join(secs["regional"])
        regional = [{"name": "Regional Effect %d" % (i + 1),
                     "text": re.sub(r"\s+", " ", it).strip()}
                    for i, it in enumerate(re.split(r"•", regtext))
                    if it.strip()]
        if dump:
            print("LAIR-OUT %s: %d actions %d regional" % (target, len(actions), len(regional)))
        out[target] = {"actions": actions, "regionalEffects": regional}
    return out


def main():
    dump = os.environ.get("DUMP") == "1"
    blocks = ordered_blocks()
    if dump:
        print("blocks: %d" % len(blocks))
    starts = find_starts(blocks)
    contents, lairs_raw, title_warn = route(blocks, starts, dump)
    for w in title_warn:
        print("TITLE-WARN %s p%d %r" % w)
    lairs = assemble_lairs(lairs_raw, dump)
    # Only lair sections inside pp91-175 exist (black's lair is below p91).
    # Every found lair must have both actions and regional effects, and every
    # adult-or-older chromatic/metallic in range must have one.
    for target, secs in lairs.items():
        if not secs["actions"] or not secs["regionalEffects"]:
            raise SystemExit("lair missing/incomplete for %s" % target)
    for i, name in enumerate(NAMES):
        if name.startswith("Ancient "):
            if name == "Ancient Black Dragon":
                continue  # lair section is below p91, out of unit range
            if name not in lairs:
                raise SystemExit("expected lair for %s" % name)

    summaries = common.load_summaries(UNIT)
    # Pass 1: block-boundary entry names, so pass 2 can split mid-line
    # gluings at sentence starts reusing a known name (mid_split).
    glue_names = set()
    for i, name in enumerate(NAMES):
        _pre, _end, traits_body = split_pre(contents[i], name)
        bodies = [traits_body, "\n".join(contents[i]["actions"]),
                  "\n".join(contents[i]["reactions"]),
                  "\n".join(contents[i]["legendary"])]
        for body in bodies:
            for ename, _etext in split_entries(body):
                glue_names.add(ename)
    if dump:
        print("glue names: %d" % len(glue_names))
    entries = []
    for i, name in enumerate(NAMES):
        page = blocks[starts[i]][0]
        entries.append(build_entry(name, contents[i], summaries, page, dump,
                                   glue_names))
        if dump:
            c = contents[i]
            print("ENTRY %s p%d pre=%d traits=%d actions=%d reactions=%d leg=%d" % (
                name, page, len(c["pre"]), len(c["traits"]), len(c["actions"]),
                len(c["reactions"]), len(c["legendary"])))
    for i, name in enumerate(NAMES):
        if lairs.get(name):
            entries[i]["lair"] = lairs[name]

    if dump:
        print("dump ok: %d entries" % len(entries))
        return
    common.write_unit(CATEGORY, UNIT, [BOOK], EXPECTED, entries)


if __name__ == "__main__":
    main()
