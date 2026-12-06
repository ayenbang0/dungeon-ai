"""Extractor: DMG magic items A-C. Reads raw/ via common, merges summaries, writes data unit."""
import re, sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

UNIT = "items-dmg-magic-a-c"
BOOK = "dungeon-master-s-guide"

# Canonical facts transcribed from the type lines + bodies, pages 150-160 (PDF pages).
# kind/rarity/attunement/magic fields; page = heading PDF page.
FACTS = [
    ("Adamantine Armor", "magic-armor", "uncommon", False, None, dict(baseItem="medium or heavy armor (not hide)"), 150),
    ("Alchemy Jug", "wondrous", "uncommon", False, None, dict(), 150),
    ("Ammunition, +1, +2, or +3", "magic-weapon", "varies", False, None, dict(baseItem="any ammunition", properties=[{"name": "Bonus by rarity", "text": "+1 (uncommon), +2 (rare), +3 (very rare) to attack and damage"}]), 150),
    ("Amulet of Health", "wondrous", "rare", True, None, dict(), 150),
    ("Amulet of Proof against Detection and Location", "wondrous", "uncommon", True, None, dict(), 150),
    ("Amulet of the Planes", "wondrous", "very rare", True, None, dict(), 150),
    ("Animated Shield", "shield", "very rare", True, None, dict(baseItem="shield"), 151),
    ("Apparatus of Kwalish", "wondrous", "legendary", False, None, dict(), 151),
    ("Armor, +1, +2, or +3", "magic-armor", "varies", False, None, dict(baseItem="light, medium, or heavy armor", properties=[{"name": "Bonus by rarity", "text": "+1 (rare), +2 (very rare), +3 (legendary) to AC"}]), 152),
    ("Armor of Invulnerability", "magic-armor", "legendary", True, None, dict(baseItem="plate"), 152),
    ("Armor of Resistance", "magic-armor", "rare", True, None, dict(baseItem="light, medium, or heavy armor", properties=[{"name": "Damage options", "text": "One of acid, cold, fire, force, lightning, necrotic, poison, psychic, radiant, thunder"}]), 152),
    ("Armor of Vulnerability", "magic-armor", "rare", True, None, dict(baseItem="plate"), 152),
    ("Arrow-Catching Shield", "shield", "rare", True, None, dict(baseItem="shield"), 152),
    ("Arrow of Slaying", "magic-weapon", "very rare", False, None, dict(baseItem="arrow"), 152),
    ("Bag of Beans", "wondrous", "rare", False, None, dict(), 152),
    ("Bag of Devouring", "wondrous", "very rare", False, None, dict(), 153),
    ("Bag of Holding", "wondrous", "uncommon", False, None, dict(), 153),
    ("Bag of Tricks", "wondrous", "uncommon", False, None, dict(properties=[{"name": "Color varieties", "text": "Gray, rust, or tan; each has its own d8 creature table"}]), 154),
    ("Bead of Force", "wondrous", "rare", False, None, dict(), 154),
    ("Belt of Dwarvenkind", "wondrous", "rare", True, None, dict(), 155),
    ("Belt of Giant Strength", "wondrous", "varies", True, None, dict(properties=[{"name": "Strength by variety", "text": "Hill 21 (rare); stone/frost 23 (very rare); fire 25 (very rare); cloud 27 (legendary); storm 29 (legendary)"}]), 155),
    ("Berserker Axe", "magic-weapon", "rare", True, None, dict(baseItem="any axe", bonus=1), 155),
    ("Boots of Elvenkind", "wondrous", "uncommon", False, None, dict(), 155),
    ("Boots of Levitation", "wondrous", "rare", True, None, dict(), 155),
    ("Boots of Speed", "wondrous", "rare", True, None, dict(), 155),
    ("Boots of Striding and Springing", "wondrous", "uncommon", True, None, dict(), 156),
    ("Boots of the Winterlands", "wondrous", "uncommon", True, None, dict(), 156),
    ("Bowl of Commanding Water Elementals", "wondrous", "rare", False, None, dict(), 156),
    ("Bracers of Archery", "wondrous", "uncommon", True, None, dict(), 156),
    ("Bracers of Defense", "wondrous", "rare", True, None, dict(), 156),
    ("Brazier of Commanding Fire Elementals", "wondrous", "rare", False, None, dict(), 156),
    ("Brooch of Shielding", "wondrous", "uncommon", True, None, dict(), 156),
    ("Broom of Flying", "wondrous", "uncommon", False, None, dict(), 156),
    ("Candle of Invocation", "wondrous", "very rare", True, None, dict(), 157),
    ("Cap of Water Breathing", "wondrous", "uncommon", False, None, dict(), 157),
    ("Cape of the Mountebank", "wondrous", "rare", False, None, dict(), 157),
    ("Carpet of Flying", "wondrous", "very rare", False, None, dict(properties=[{"name": "Sizes", "text": "3x5 ft (80 ft., 200 lb.); 4x6 ft (60 ft., 400 lb.); 5x7 ft (40 ft., 600 lb.); 6x9 ft (30 ft., 800 lb.)"}]), 157),
    ("Censer of Controlling Air Elementals", "wondrous", "rare", False, None, dict(), 158),
    ("Chime of Opening", "wondrous", "rare", False, None, dict(), 158),
    ("Circlet of Blasting", "wondrous", "uncommon", False, None, dict(), 158),
    ("Cloak of Arachnida", "wondrous", "very rare", True, None, dict(), 158),
    ("Cloak of Displacement", "wondrous", "rare", True, None, dict(), 158),
    ("Cloak of Elvenkind", "wondrous", "uncommon", True, None, dict(), 158),
    ("Cloak of Invisibility", "wondrous", "legendary", True, None, dict(), 158),
    ("Cloak of Protection", "wondrous", "uncommon", True, None, dict(), 159),
    ("Cloak of the Bat", "wondrous", "rare", True, None, dict(), 159),
    ("Cloak of the Manta Ray", "wondrous", "uncommon", False, None, dict(), 159),
    ("Crystal Ball", "wondrous", "varies", True, None, dict(properties=[{"name": "Rarity by version", "text": "Very rare (standard scrying); legendary Mind Reading, Telepathy, True Seeing variants"}]), 159),
    ("Cube of Force", "wondrous", "rare", True, None, dict(charges={"max": 36, "recharge": "1d20 expended charges daily at dawn"}), 159),
    ("Cubic Gate", "wondrous", "legendary", False, None, dict(charges={"max": 3, "recharge": "1d3 expended charges daily at dawn"}), 160),
    # Sample sentient item (p.216-217) and sample artifacts (pp.221-224) whose names fall in A-C.
    ("Blackrazor", "sentient", "legendary", True, "a creature of non-lawful alignment", dict(baseItem="greatsword", bonus=3), 216),
    ("Axe of the Dwarvish Lords", "artifact", "artifact", True, None, dict(baseItem="battleaxe", bonus=3), 221),
    ("Book of Exalted Deeds", "artifact", "artifact", True, "a creature of good alignment", dict(), 222),
    ("Book of Vile Darkness", "artifact", "artifact", True, None, dict(), 222),
]

ALIASES = {
    "Ammunition, +1, +2, or +3": ["Ammunition +1", "Ammunition +2", "Ammunition +3", "Ammunition"],
    "Armor, +1, +2, or +3": ["Armor +1", "Armor +2", "Armor +3", "Armor"],
    "Bag of Tricks": ["Bag of Tricks (Gray)", "Bag of Tricks (Rust)", "Bag of Tricks (Tan)"],
    "Belt of Giant Strength": ["Belt of Hill Giant Strength", "Belt of Stone Giant Strength", "Belt of Frost Giant Strength", "Belt of Fire Giant Strength", "Belt of Cloud Giant Strength", "Belt of Storm Giant Strength"],
    "Crystal Ball": ["Crystal Ball of Mind Reading", "Crystal Ball of Telepathy", "Crystal Ball of True Seeing"],
    "Armor of Resistance": ["Armor of Cold Resistance"],
}

def table_names():
    """Independent source 1: parse Magic Item Tables A-I (PDF pp. 144-149) for A-C names.
    Table rows put the d100 range and the item on separate lines, so track ranges."""
    txt = common.text(BOOK, 144, 149)
    names = set()
    prev_range = False
    for line in txt.splitlines():
        s = line.strip()
        if re.match(r"^(?:\d{2}(?:-\d{2}| or higher)?|00)\s*$", s):
            prev_range = True
            continue
        if prev_range and s and not re.match(r"^(dlOO|Magic Item|MAGIC ITEM|CHAPTER)", s):
            if re.match(r"^[A-Ca-c]", s):
                names.add(s)
        prev_range = False
    return names


def norm(s):
    s = s.lower()
    s = re.sub(r"[^a-z0-9+ ]", "", s)
    return re.sub(r"\s+", " ", s).strip()


CANON = {norm(n): n for n, *_ in FACTS}
for n, als in ALIASES.items():
    for a in als:
        CANON.setdefault(norm(a), n)
CANON[norm("Cube afforce")] = "Cube of Force"  # OCR spacing artifact in Table G


def map_table_name(t):
    """Map a raw table row to its canonical entry (table rows use specific
    plus/variety forms; the book gives one heading per family)."""
    base = re.sub(r"\s*\(.*\)\s*", "", t).strip()
    c = CANON.get(norm(base)) or CANON.get(norm(t))
    if c:
        return c
    n = norm(base)
    if re.match(r"armor[+ ]", n) or n == "armor":
        return "Armor, +1, +2, or +3"
    if n.startswith("armor of resistance"):
        return "Armor of Resistance"
    if "giant strength" in n:
        return "Belt of Giant Strength"
    if n.startswith("ammunition"):
        return "Ammunition, +1, +2, or +3"
    if n.startswith("bag of tricks"):
        return "Bag of Tricks"
    if n.startswith("crystal ball"):
        return "Crystal Ball"
    return None


def _ocr_fix(t):
    t = t.replace('"', "").replace("\u2022", " ")
    # Glue letters split by the extractor ("STR IDING" -> "STRIDING").
    for _ in range(4):
        t = re.sub(r"\b([A-Z]) ([A-Z])\b", r"\1\2", t)
        t = re.sub(r"\b([A-Z]) ([A-Z][A-Z]+)", r"\1\2", t)
        t = re.sub(r"\b([A-Z][A-Z]+) ([A-Z])\b", r"\1\2", t)
    t = t.replace("ARMO ROF", "ARMOR OF").replace("INVULNERA BILITY", "INVULNERABILITY").replace("HEA LTH", "HEALTH")
    t = t.replace("C LOAK", "CLOAK").replace(" A ND ", " AND ")
    t = re.sub(r"\bBRA.?LIER\b", "BRAZIER", t)
    t = re.sub(r"AXE OF ?TH ?E ?D ?WARVISH", "AXE OF THE DWARVISH", t, flags=re.I)
    return re.sub(r"\s+", " ", t).strip()


def _canon_head(t):
    t = _ocr_fix(t)
    key = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z0-9+, ]", "", t)).strip()
    c = CANON.get(norm(key))
    if c:
        return c
    n = norm(key)
    if re.match(r"armor[+, ]", n) or n == "armor":
        return "Armor, +1, +2, or +3"
    if n.startswith("armor of resistance"):
        return "Armor of Resistance"
    if "giant strength" in n:
        return "Belt of Giant Strength"
    if n.startswith("ammunition"):
        return "Ammunition, +1, +2, or +3"
    return None


def heading_names():
    """Independent source 2: A-Z heading scan pp. 150-160 by a different method
    than the entry parser: raw PDF block order (not reading order); a heading is
    a mostly-uppercase block followed by an italic type line, or a block that
    merges heading + type line. Two-line headings split across blocks are tried
    as pairs only when the single block maps to nothing."""
    TYPE = r"(Wondrous item|Armor \(|Armor, \+|Weapon \()"
    def is_up(t, frac=0.7):
        letters = [ch for ch in t if ch.isalpha()]
        return bool(letters) and sum(1 for ch in letters if ch.isupper()) >= frac * len(letters)
    found = []
    for p in common.pages(BOOK):
        if not (150 <= p["page"] <= 160 or p["page"] in (216, 221, 222)):
            continue
        texts = [" ".join(b["text"].split()) for b in p["blocks"]]
        for i, t in enumerate(texts):
            if "CHAPTER" in t:
                continue
            m = re.match(r"^(.+?)" + TYPE, t)
            if m and len(m.group(1).strip()) >= 4:
                head = m.group(1).strip()
                if is_up(head, 0.6) and re.match(r"^[A-C]", head):
                    c = _canon_head(head)
                    found.append(c or ("?" + _ocr_fix(head).title()))
                continue
            if len(t) < 4 or len(t) > 60 or not is_up(t) or not re.match(r"^[A-C]", t):
                continue
            # Look ahead for the type line; art-caption blocks may sit between
            # a heading and its type line in raw order. Stop at another block
            # that is itself a mapped heading (figure labels are never mapped).
            ok = False
            for j in range(i + 1, min(i + 6, len(texts))):
                bj = texts[j]
                if re.match(r"^" + TYPE, bj):
                    ok = True
                    break
                if len(bj) <= 60 and is_up(bj) and re.match(r"^[A-C]", bj) and _canon_head(bj):
                    break
            if not ok:
                continue
            c = _canon_head(t)
            if c is None and i + 1 < len(texts) and is_up(texts[i + 1]) and len(texts[i + 1]) <= 60:
                c = _canon_head(t + " " + texts[i + 1])
            found.append(c or ("?" + _ocr_fix(t).title()))
    return found


def count_heuristic():
    """Independent count check: category type-lines on pp. 150-160 starting A-C region."""
    n = 0
    for p in common.pages(BOOK):
        if 150 <= p["page"] <= 160:
            for b in p["blocks"]:
                t = " ".join(b["text"].split())
                if re.match(r"^(Wondrous item|Armor \(|Weapon \()", t):
                    n += 1
    return n


def main():
    sums = common.load_summaries(UNIT)
    missing_sum = [n for n, *_ in FACTS if n not in sums]
    if missing_sum:
        raise SystemExit(f"missing summaries for: {missing_sum}")
    entries = []
    for (name, kind, rarity, att, by, magic, page) in FACTS:
        s = sums[name]
        props = list(magic.get("properties", [])) + list(s.get("props", []))
        m = {"properties": props}
        if "baseItem" in magic:
            m["baseItem"] = magic["baseItem"]
        if "bonus" in magic:
            m["bonus"] = magic["bonus"]
        if "charges" in magic:
            m["charges"] = magic["charges"]
        e = {"name": name, "aliases": ALIASES.get(name, []), "kind": kind,
             "rarity": rarity, "summary": s["summary"],
             "source": {"book": BOOK, "page": page}}
        if att or by:
            e["attunement"] = {"required": att}
            if by:
                e["attunement"]["by"] = by
        if len(m["properties"]) or "baseItem" in m or "bonus" in m or "charges" in m:
            e["magic"] = m
        entries.append(e)

    tnames = table_names()
    mapped = set()
    unmapped = []
    for t in tnames:
        c = map_table_name(t)
        if c:
            mapped.add(c)
        else:
            unmapped.append(t)
    heads = heading_names()
    canon = {n for n, *_ in FACTS}
    missing_heads = sorted(canon - set(heads))
    extra_heads = sorted(set(heads) - canon)
    expected = sorted(canon)
    print(f"tables A-C raw names: {len(tnames)}, mapped to canonical: {len(mapped)}")
    print(f"unmapped table names (out of slice, see notes): {sorted(unmapped)[:40]}")
    print(f"heading scan: {len(heads)} A-C headings; canonical not in scan: {missing_heads}")
    print(f"scan extras (non-entry A-C headings): {extra_heads}; type-line heuristic: {count_heuristic()}")
    common.write_unit("items", UNIT, [BOOK], expected, entries)



if __name__ == "__main__":
    main()
