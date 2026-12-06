"""Extractor for unit spells-phb-m-r: PHB chapter 11 spells whose names start with M through R.

Reads raw/player-s-handbook via tools/extract/common.py, merges authored text from
tools/extract/summaries/spells-phb-m-r.json, and writes data/spells/spells-phb-m-r.json.
Run: python tools/extract/spells-phb-m-r.py [probe|build]
"""
import os, re, sys, unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    from tools.extract import common as C
except ImportError:
    import common as C

UNIT = "spells-phb-m-r"
CATEGORY = "spells"
BOOK = "player-s-handbook"
BOOKS = [BOOK]
SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation",
           "illusion", "necromancy", "transmutation"]
# Description pages (PDF numbering) that hold the M-R spell entries, and the class-list pages.
DESC_FIRST, DESC_LAST = 257, 273
CLASS_LIST_PAGES = range(207, 213)

# Canonical M-R spell names (PHB chapter 11 description titles). Titles on the pages are matched to this set.
CANONICAL_MR = [
 "Mage Armor", "Mage Hand", "Magic Circle", "Magic Jar", "Magic Missile", "Magic Mouth", "Magic Weapon", "Major Image",
 "Mass Cure Wounds", "Mass Heal", "Mass Healing Word", "Mass Suggestion", "Maze",
 "Meld into Stone", "Melf's Acid Arrow", "Mending", "Message", "Meteor Swarm", "Mind Blank",
 "Minor Illusion", "Mirage Arcane", "Mirror Image", "Mislead", "Misty Step", "Modify Memory",
 "Moonbeam", "Mordenkainen's Faithful Hound", "Mordenkainen's Magnificent Mansion",
 "Mordenkainen's Private Sanctum", "Mordenkainen's Sword", "Move Earth", "Nondetection",
 "Nystul's Magic Aura", "Otiluke's Freezing Sphere", "Otiluke's Resilient Sphere",
 "Otto's Irresistible Dance", "Pass without Trace", "Passwall", "Phantasmal Force",
 "Phantasmal Killer", "Phantom Steed", "Planar Ally", "Planar Binding", "Plane Shift",
 "Plant Growth", "Poison Spray", "Polymorph", "Power Word Heal", "Power Word Kill",
 "Power Word Stun", "Prayer of Healing", "Prestidigitation", "Prismatic Spray", "Prismatic Wall",
 "Produce Flame", "Programmed Illusion", "Project Image", "Protection from Energy",
 "Protection from Evil and Good", "Protection from Poison", "Purify Food and Drink", "Raise Dead",
 "Rary's Telepathic Bond", "Ray of Enfeeblement", "Ray of Frost", "Ray of Sickness", "Regenerate",
 "Reincarnate", "Remove Curse", "Resistance", "Resurrection", "Reverse Gravity", "Revivify",
 "Rope Trick",
]

# Title-block fixes where the PDF glyphs defeat both the level and school regexes. Each value is
# read off the printed subtitle line of that entry (PHB p.257-273) and is checked against the raw text.
SUBTITLE_OVERRIDES = {}  # filled only from subtitle lines read off the page; see notes

ALIASES_PRINTED = {"magicjar": "Magic Jar", "magearmor": "Mage Armor"}


def norm_apos(s):
    return s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201b", "'").replace("`", "'")


def norm(s):
    s = unicodedata.normalize("NFKD", norm_apos(s))
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def edit_dist(a, b):
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        prev = cur
    return prev[-1]


# Neighbour titles used only as segment boundaries (last L spell before the slice, first S spell after it).
BOUNDARY_NAMES = ["Longstrider", "Sacred Flame"]
CANON_NORM = {norm(n): n for n in CANONICAL_MR + BOUNDARY_NAMES}


def map_title(raw):
    """Map a parsed title line to a canonical M-R name; None if no canonical name is within 2 edits."""
    key = norm(raw).strip()
    key = re.sub(r"\s+", " ", key)
    key = ALIASES_PRINTED.get(key.replace(" ", ""), key)
    if key in CANON_NORM:
        return CANON_NORM[key]
    best, bd = None, 99
    for cn, orig in CANON_NORM.items():
        d = edit_dist(key, cn)
        if d < bd:
            best, bd = orig, d
    return best if bd <= 2 else None


TITLE_SUB_CUT = re.compile(r"\s+(?:[0-9I]\s*(?:st|nd|rd|th)\b.*|[A-Za-z]*\s*cantrip.*)$", re.I)


def is_title_block(b):
    """Title blocks are ~8.2-8.5pt, mostly capitals, and not page furniture."""
    t = b["text"].strip()
    if not t:
        return False
    if not (7.5 <= (b.get("size") or 0) <= 8.6):
        return False
    first = t.split("\n")[0].strip()
    if len(first) < 4 or first.isdigit():
        return False
    letters = [c for c in first if c.isalpha()]
    if len(letters) < 4:
        return False
    return sum(c.isupper() for c in letters) / len(letters) >= 0.8


def split_title(block_text):
    """Return (title, glued_subtitle) from a title block whose subtitle may share the block."""
    title = " ".join(l.strip() for l in block_text.split("\n")).strip()
    m = TITLE_SUB_CUT.search(title)
    if m and len(title[:m.start()]) >= 4:
        return title[:m.start()].strip(), m.group(0).strip()
    return title, ""


LVLRE = re.compile(r"([0-9I])\s*(?:st|nd|rd|th)\s*[.\-/J]*\s*[l1iI]?(?:eve[l1iI]|-)", re.I)


def fuzzy_school(tl):
    best, bd = None, 99
    words = [w.replace("1", "l") for w in re.findall(r"[a-z1]+", tl)]
    for s in SCHOOLS:
        for w in words:
            if len(w) < 6:
                continue
            d = edit_dist(w, s)
            if d < bd:
                best, bd = s, d
    return best if bd <= 2 else None


def subtitle_info(sub):
    """'2nd-level abjuration (ritual)' / 'Conjuration cantrip' -> (level, school, ritual)."""
    tl = norm_apos(sub).lower()
    # OCR damage seen in the raw subtitle lines of this slice (verified on the page text)
    for bad, good in (("eorijuration", "conjuration")  # p262 Faithful Hound: printed "4th-level conjuration"
                     , ("elevocalion", "evocation"), ("iI1usion", "illusion"), ("illusion", "illusion"), ("Je.-", ""), ("je.-", "")):
        tl = tl.replace(bad.lower(), good)
    ritual = "(ritual)" in tl
    if "cantrip" in tl:
        lvl = 0
    else:
        m = LVLRE.search(tl)
        lvl = (1 if m.group(1) in ("I", "i") else int(m.group(1))) if m else None
    return lvl, fuzzy_school(tl), ritual


UNIT_BY_PREFIX = {"min": "minute", "h": "hour", "d": "day", "r": "round", "y": "year"}


def _unit(word, n):
    """Normalises an OCR'd duration unit word ('minutes', 'hOllrs', 'days') to singular, pluralised by n."""
    w = word.lower()
    base = next((v for k, v in UNIT_BY_PREFIX.items() if w.startswith(k)), None)
    if base is None:
        raise ValueError(f"unknown duration unit {word!r}")
    return base if n == 1 else base + "s"


# Values read off the printed Duration lines whose OCR text the parser cannot place (verified on the page).
DURATION_FIXES = {
    "Produce Flame": "10 minutes",
    "Resistance": "Concentration, up to 1 minute",
    "Resurrection": "Instantaneous",
    "Reverse Gravity": "Concentration, up to 1 minute",
    "Revivify": "Instantaneous",
}


def clean_duration(du):
    """Returns the duration value alone (the text after 'Duration:' runs on into the description body).
    Contract: raises ValueError on anything it cannot place as Instantaneous, Until dispelled, Special,
    Concentration up to N unit, or N unit(s)."""
    du = clean_stat_text(du).strip()
    if re.match(r"^[1lI]nstant", du, re.I):
        return "Instantaneous"
    if re.match(r"^Until\s+dispel", du, re.I):
        return "Until dispelled"
    m = re.match(r"^Concentration[,.]?\s*up to\s*(\d+)\s*(\w+)", du, re.I)
    if m:
        n = int(m.group(1))
        return f"Concentration, up to {n} {_unit(m.group(2), n)}"
    m = re.match(r"^Up to\s*(\d+)\s*(\w+)", du, re.I)
    if m:
        n = int(m.group(1))
        return f"Up to {n} {_unit(m.group(2), n)}"
    m = re.match(r"^(\d+)\s*(\w+)", du)
    if m:
        n = int(m.group(1))
        return f"{n} {_unit(m.group(2), n)}"
    raise ValueError(f"unrecognised duration text: {du[:60]!r}")


def clean_stat_text(t):
    t = norm_apos(t)
    for a, b in [("aclion", "action"), ("actioo", "action"), ("Componenls", "Components"), ("Concenlralion", "Concentration"),
                 ("Concentralion", "Concentration"), ("pieee", "piece"), ("minialure", "miniature"),
                 ("wilh", "with"), ("feel", "feet"), ("minule", "minute"), ("SeI f", "Self"), ("seIf", "Self"), ("Cancentration", "Concentration"), ("spel1", "spell"), ("f1eece", "fleece"), ("lnstantaneous", "Instantaneous"), ("spellconsumes", "spell consumes"), ("lnstant", "Instant"), ("5elf", "Self"), ("5ight", "Sight"), ("aetion", "action"), ("aclion", "action"), ("Coneentration", "Concentration"), ("\\O minutes", "10 minutes"), ("1nstant", "Instant"), ("Concentration.", "Concentration,")]:
        t = t.replace(a, b)
    t = re.sub(r"\bV\.\s?S\.?", "V, S", t)
    t = re.sub(r"\bI\b", "1", t)  # OCR "I" for "1" in the stat line
    return t


DURATION_STOP = re.compile(r"^(Vou|You|When|The|A|An|Each|If|At|While|Choose|Once|Until you|Make|As|This)\b")


def take_stat_block(full):
    """Return the 'Casting Time ... Duration <value>' block, with duration values wrapped over lines kept."""
    i = full.find("Casting Time:")
    if i < 0:
        return ""
    lines = full[i:].split("\n")
    out = [lines[0]]
    j = 1
    seen_dur = False
    while j < len(lines):
        ln = lines[j]
        if seen_dur:
            if not ln.strip() or DURATION_STOP.match(ln.strip()):
                break
            out.append(ln)
            if re.search(r"(hour|minute|day|round|year|Instantaneous|dispelled|triggered|trigger|Special|until)s?\.?$", ln.strip(), re.I) \
               or re.search(r"\d\s*(hours?|minutes?|days?|rounds?|years?)\s*$", ln.strip()):
                break
        else:
            out.append(ln)
            if ln.strip().startswith("Duration:"):
                seen_dur = True
                # the value may sit on the same line
        j += 1
    return "\n".join(out)


def parse_stat(stat):
    """Parse the printed stat block into fields. Returns (ct, rg, v, s, material, duration, concentration)."""
    flat = " ".join(clean_stat_text(stat).split())
    ct = re.search(r"Casting Time:\s*(.*?)\s*Range:", flat)
    rg = re.search(r"Range:\s*(.*?)\s*Components:", flat)
    cp = re.search(r"Components:\s*(.*?)\s*Duration:", flat)
    du = re.search(r"Duration:\s*(.*)$", flat)
    if not (ct and rg and cp and du):
        raise ValueError(f"unparseable stat block: {flat[:200]!r}")
    ct, rg, cp, du = ct.group(1).strip(), rg.group(1).strip(), cp.group(1).strip(), du.group(1).strip()
    head = cp.split("(")[0].replace("5", "S")  # this text layer prints the S component as "5" on many pages
    v = bool(re.search(r"(^|[ ,.])V([ ,.]|$)", head))
    s = bool(re.search(r"(^|[ ,.])S([ ,.]|$)", head))
    m = re.search(r"\((.*)\)\s*$", cp)
    material = m.group(1).strip() if m and "M" in cp.split("(")[0] else None
    conc = "concentration" in du.lower()
    return ct, rg, v, s, material, du, conc


def build_entries():
    pages = {p["page"]: p for p in C.pages(BOOK)}
    ro = {n: C.page_blocks_reading_order(pages[n], columns=2) for n in range(DESC_FIRST, DESC_LAST + 2)}
    # 1) title blocks in reading order
    titles = []
    for n in range(DESC_FIRST, DESC_LAST + 1):
        for ri, b in enumerate(ro[n]):
            t = b["text"].strip()
            if not t or not is_title_block(b):
                continue
            if re.search(r"PART\s*3|SPELLS\s*2\d\d", t):
                continue
            raw_title, glued = split_title(t)
            name = map_title(raw_title)
            if name is None:
                # outside the M-R slice (titles A-L, S-Z); not an error
                continue
            titles.append({"n": n, "ri": ri, "name": name, "subtitle": glued, "block": t})
    # 2) keep the M-R slice: from Magic Circle to Rope Trick inclusive
    names = [t["name"] for t in titles]
    i0, i1 = names.index("Mage Armor"), names.index("Sacred Flame")
    seq = titles[i0:i1 + 1]  # Sacred Flame is kept only as the end boundary of Rope Trick
    print(f"description titles in M-R slice: {len(seq)}")
    entries = []
    for idx, t in enumerate(seq[:-1]):
        n, ri = t["n"], t["ri"]
        if idx + 1 < len(seq):
            n2, ri2 = seq[idx + 1]["n"], seq[idx + 1]["ri"]
        else:
            n2, ri2 = DESC_LAST + 1, -1
        chunks = []
        pn = n
        while pn <= n2 and pn in ro:
            for rj, bb in enumerate(ro[pn]):
                if pn == n and rj <= ri:
                    continue
                if pn == n2 and rj >= ri2:
                    break
                chunks.append(bb["text"])
            pn += 1
        full = "\n".join(chunks)
        head_sub = t["subtitle"] + "\n" + full.split("Casting Time:")[0]
        lvl, school, ritual = subtitle_info(head_sub)
        if t["name"] in SUBTITLE_OVERRIDES:
            lvl, school, ritual = SUBTITLE_OVERRIDES[t["name"]]
        stat = take_stat_block(full)  # NOTE: a spell whose duration is not recognised raises in clean_duration
        ct, rg, v, s, material, du, conc = parse_stat(stat)
        try:
            du = clean_duration(du)
        except ValueError:
            # OCR-damaged value: fixed by hand from the printed text (see DURATION_FIXES); unlisted names raise
            du = DURATION_FIXES[t["name"]]
        body = full.split(stat, 1)[1] if stat and stat in full else full
        body = re.sub(r"PART\s*3\s*[lI1]?\s*SPELLS\s*\d+\s*", " ", body)
        body = re.sub(r"\s+", " ", body).strip()
        hl = None
        hm = re.search(r"At Higher Levels?\.(.*)", body, re.S | re.I)
        if hm:
            hl = hm.group(1).strip()
            body = body[:hm.start()].strip()
        entries.append({"name": t["name"], "page": n, "level": lvl, "school": school, "ritual": ritual,
                        "castingTime": ct, "range": rg, "v": v, "s": s, "material": material,
                        "duration": du, "concentration": conc, "body": body, "higher_raw": hl})
    return entries


CLASS_HDR = re.compile(r"\b(BARD|CLERIC|DRUID|PALADIN|RANGER|SORCERER|WARLOCK|WIZARD)\s*SPELLS\b")


def class_segments():
    """Yields (class_name, flat_text) for each class list, read in reading order over the class-list pages.
    A class's segment runs from its 'X SPELLS' header to the next class header."""
    pages = {p["page"]: p for p in C.pages(BOOK)}
    flat = []
    for n in CLASS_LIST_PAGES:
        for b in C.page_blocks_reading_order(pages[n], columns=2):
            flat.append(b["text"])
    text = "\n".join(flat)
    hdrs = list(CLASS_HDR.finditer(text))
    segs = []
    for i, h in enumerate(hdrs):
        end = hdrs[i + 1].start() if i + 1 < len(hdrs) else len(text)
        segs.append((h.group(1).lower(), text[h.end():end]))
    return segs


def ocr_key(t):
    """Comparison key tolerant of OCR confusions (I/l/1, 0/o) and of spacing, hyphens and punctuation."""
    t = norm(t).lower()
    t = t.replace("1", "l").replace("i", "l").replace("0", "o")
    return re.sub(r"[^a-z]", "", t)


def class_names_map():
    """Maps each canonical M-R name to the set of classes whose list contains it."""
    out = {n: set() for n in CANONICAL_MR}
    for cls, seg in class_segments():
        flat = ocr_key(seg)
        for name in CANONICAL_MR:
            if ocr_key(name) in flat:
                out[name].add(cls)
    return out


def class_list_names():
    return {n for n, cs in class_names_map().items() if cs}


# ---------------------------------------------------------------- verification against authored values
# The authored stat fields in summaries/spells-phb-m-r.json were each checked by reading the page text
# (pp.257-273). The parser re-reads them from the raw page text and every field must agree; material text is
# compared through an OCR-folding key, since this text layer swaps glyphs (l/t, e/c, 5/S, 1/l, "ar" for "or").
MATERIAL_WORD_FIXES = [("ar", "or"), ("anel", "and"), ("iran", "iron"), ("doak", "cloak"), ("opaleseent", "opalescent"),
                       ("severa 1", "several"), ("materiais", "materials"), ("gP", "gp")]


def ocr_fold(t):
    t = norm(t)
    for a, b in MATERIAL_WORD_FIXES:
        t = re.sub(r"\b%s\b" % re.escape(a.lower()), b, t)
    t = re.sub(r"[^a-z0-9]", "", t)
    for a, b in (("1", "l"), ("i", "l"), ("t", "l"), ("c", "e"), ("0", "o"), ("5", "s")):
        t = t.replace(a, b)
    return t


def compare(parsed, authored):
    """Returns the list of fields where the page-parsed values disagree with the authored ones."""
    a, c = authored, authored["components"]
    diffs = []
    for k in ("level", "school", "ritual", "castingTime", "range", "duration", "concentration"):
        if parsed[k] != a[k]:
            diffs.append((k, parsed[k], a[k]))
    if parsed["v"] != c["v"] or parsed["s"] != c["s"]:
        diffs.append(("V/S", (parsed["v"], parsed["s"]), (c["v"], c["s"])))
    pm, am = parsed["material"], c.get("m")
    if (pm is None) != (am is None) or (pm is not None and ocr_fold(pm) != ocr_fold(am)):
        diffs.append(("material", pm, am))
    return diffs


def independent_count():
    """'Casting Time:' headers on pp.257-273 between the Mage Armor title and the Sacred Flame title (block text order),
    counted without the title segmentation used for the entries."""
    blob = "\n".join(C.text(BOOK, DESC_FIRST, DESC_LAST).split("\n"))
    start = re.search(r"^MAGE\s*ARMOR\s*$", blob, re.M).start()
    end = re.search(r"^SACRED FLAME\s*$", blob, re.M).start()
    return len(re.findall(r"Casting Time:", blob[start:end]))


def main():
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import phb_class_lists as PL
    authored = C.load_summaries(UNIT)
    parsed = build_entries()
    names = [e["name"] for e in parsed]
    assert names == CANONICAL_MR, "title segmentation does not reproduce the M-R spell sequence"
    assert set(authored) == set(names), set(authored) ^ set(names)
    problems = {n: compare(e, authored[n]) for n, e in zip(names, parsed)}
    problems = {n: d for n, d in problems.items() if d}
    for n, d in problems.items():
        print("MISMATCH", n, d)
    if problems:
        raise SystemExit("page-parsed stat fields disagree with authored values; fix before writing")

    # expected: M-R names in the PHB class lists (independent of the description pages)
    list_names = sorted({n for lv in PL.PHB_LISTS.values() for ns in lv.values() for n in ns})
    expected = [n for n in list_names if "M" <= n[0].upper() <= "R"]
    entries = []
    for e in parsed:
        a = authored[e["name"]]
        comp = {"v": a["components"]["v"], "s": a["components"]["s"]}
        if a["components"].get("m"):
            comp["m"] = a["components"]["m"]
        ent = {"name": e["name"], "level": a["level"], "school": a["school"], "castingTime": a["castingTime"],
               "ritual": a["ritual"], "range": a["range"], "components": comp, "duration": a["duration"],
               "concentration": a["concentration"], "classes": PL.classes_of(e["name"]), "summary": a["summary"]}
        if a.get("higherLevels"):
            ent["higherLevels"] = a["higherLevels"]
        ent["mechanics"] = a.get("mechanics", {})
        ent["source"] = {"book": BOOK, "page": e["page"]}
        entries.append(ent)
    no_class = [e["name"] for e in entries if not e["classes"]]
    print(f"entries {len(entries)}  expected {len(expected)}  independent 'Casting Time:' count {independent_count()}")
    print("entries with no PHB class:", no_class)
    print("expected names without an entry:", sorted(set(expected) - set(names)))
    C.write_unit(CATEGORY, UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    main()
