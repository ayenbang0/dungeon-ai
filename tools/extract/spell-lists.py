"""spell-lists: class spell lists printed in the books, merged into one master list.

Sources:
  XGtE  Xanathar's Guide to Everything pp.148-150, from raw/ text blocks (additions per class).
  PHB   Player's Handbook pp.208-211, read from the source PDF with pymupdf (the raw text layer is garbled).
        Column-major stream: columns x-band 1..4, lines top to bottom, page by page. Class headings
        (10pt "<CLASS> SPELLS") and level headings (6.2pt "CANTRIPS (O LEVEL)", "1ST LEVEL"...) set state.
  Names are resolved against the spell units in data/spells/spells-*.json (exact key, else fuzzy >= 0.85).

Outputs:
  data/spells/spell-lists.json      UnitFile (entries empty; expected = all resolved list names)
  data/spells/class-lists.json      {class: {"0".."9": [names]}}  merged across books
  data/spells/subclass-spells.json  {} (no subclass list parsed yet)
Deterministic: re-running reproduces the same files.
"""
import sys, json, re, os, glob
from collections import defaultdict
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__))))
import common
import pymupdf

LVLN = {"CANTRIP": 0, "1ST": 1, "2ND": 2, "3RD": 3, "4TH": 4, "5TH": 5,
        "6TH": 6, "7TH": 7, "8TH": 8, "9TH": 9}
SCHOOLS = "abjur|conj|divin|enchant|evoc|illus|necro|transm"
CLSRE = re.compile(r"^(?:additional\s+)?(bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)\s+spells?\b\s*(.*)$", re.I)
XGTE_BOOK = "xanathar-s-guide-to-everything"
XGTE_PAGES = [148, 149, 150]
PHB_BOOK = "player-s-handbook"
PHB_PAGES = [208, 209, 210, 211]
PHB_PDF = "D&D 5E - Player's Handbook.pdf"

def norm(s):
    """Collapse whitespace; keep apostrophes (they are part of spell names)."""
    t = s.replace("\u2019", "'").replace("\u2018", "'")
    return re.sub(r"\s+", " ", t).strip()

def compact(s):
    """Uppercase alnum-only form used for header matching (O for 0, digits kept)."""
    return re.sub(r"[^A-Z0-9]", "", norm(s).upper().replace("0", "O"))

def clean_name(s):
    s = re.sub(r"\(.*$", "", norm(s)).strip()
    return re.sub(r"\s+", " ", s).strip()

# ---------------------------------------------------------------- XGtE (raw text blocks)

def header_test(line):
    """Classify a line as a list header.
    Returns ('level', n) | ('suspect', None) | ('ocr5', None) | ('ocr7', None)
          | ('class', [names], tail) | None."""
    c = compact(line).lower()
    if re.match(r"^(can|an)?trips?\(?olevel\)?$", c):
        return ("level", 0)
    m = re.match(r"^([1l]st|2nd|3rd|[4-9]th)level$", c)
    if m:
        key = m.group(1).upper().replace("L", "1")
        if key in LVLN:
            return ("level", LVLN[key])
    if c == "sthlevel":
        return ("ocr5", None)
    if c in ("thlevel", "hlevel", "level", "]thlevel"):
        return ("ocr7" if "]" in line else "suspect", None)
    mc = re.match(r"^(?:additional)?(bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)spells?$", c)
    if mc:
        return ("class", [mc.group(1).capitalize()], "")
    ms = CLSRE.match(line.strip())
    if ms:
        return ("class", [ms.group(1).capitalize()], ms.group(2))
    ms2 = re.findall(r"(?i)\b(bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)\s+spells?\b", line)
    if len(ms2) >= 2:
        return ("class", [m.capitalize() for m in ms2], "")
    return None

def entry_test(line):
    """Return a spell name if the line is 'Name (school)' or 'Name (school, ritual)', else None."""
    m = re.match(r"^(.+?)\s*\((?:%s)\w*[^()]*\)\s*\.?$" % SCHOOLS, line, re.I)
    if not m:
        return None
    name = clean_name(m.group(1))
    if not re.match(r"^[A-Za-z]", name) or len(name.split()) > 5 or not (3 < len(name) < 42):
        return None
    cu = compact(name).lower()
    if "level" in cu or "trip" in cu or "cant" in cu or "spell" in line.lower():
        return None
    return name

def blocks(book, pages):
    """Yield (page, x0, lines) for text blocks that hold header or entry lines."""
    pgmap = {p["page"]: p for p in common.pages(book)}
    for pg in pages:
        for b in pgmap[pg]["blocks"]:
            lines = [l for l in (norm(x) for x in b["text"].split("\n")) if l]
            if not lines:
                continue
            ht = any(header_test(l) for l in lines)
            hits = sum(1 for l in lines if re.search(r"\((?:%s)\w*" % SCHOOLS, l, re.I))
            if ht or hits * 2 >= len(lines):
                yield (pg, round(b["bbox"][0]), lines)

def parse_xgte():
    """Return (entries: [(class, level, name)], residue: [str], suspect: [(page, text)])."""
    entries, residue, suspect = [], [], []
    cls, lvl = None, None
    # p.148 has Bard | Cleric | Druid side by side under one header block; class comes from x-position.
    P148_COLS = [(200, "Bard"), (380, "Cleric"), (10000, "Druid")]
    grid_on = None
    lvl_state = {}
    prev_grid_cls = None
    for pg, x0, lines in blocks(XGTE_BOOK, XGTE_PAGES):
        class_hdrs = [h for h in (header_test(l) for l in lines) if h and h[0] == "class" and len(h[1]) == 1]
        if len(class_hdrs) >= 2:
            grid_on = pg
        if grid_on == pg:
            if prev_grid_cls is not None:
                lvl_state[prev_grid_cls] = lvl
            cls = next(c for xmax, c in P148_COLS if x0 <= xmax)
            lvl = lvl_state.get(cls)
            prev_grid_cls = cls
        for ln in lines:
            h = header_test(ln)
            if h and h[0] == "class" and grid_on != pg:
                names, tail = h[1], h[2]
                if len(names) == 1:
                    cls, lvl = names[0], None
                    h2 = header_test(tail) if tail else None
                    if h2 and h2[0] == "level":
                        lvl = h2[1]
                    elif tail:
                        nm = entry_test(tail)
                        if nm and lvl is not None:
                            entries.append((XGTE_BOOK, cls, lvl, nm))
                else:
                    # multi-class header on one line: class is ambiguous; flag it
                    suspect.append((pg, ln))
                    cls = None
                continue
            if h and h[0] in ("suspect", "ocr5", "ocr7"):
                if h[0] == "suspect":
                    suspect.append((pg, ln))
                    continue
                lvl = 5 if h[0] == "ocr5" else 7
                continue
            if h and h[0] == "level":
                lvl = h[1]
                continue
            nm = entry_test(ln)
            if nm and cls is not None and lvl is not None:
                entries.append((XGTE_BOOK, cls, lvl, nm))
            elif nm:
                residue.append("p%d %r" % (pg, ln))
    return entries, residue, suspect

# ---------------------------------------------------------------- PHB list pages (PDF column stream)

PDF_BASE = os.path.abspath(os.path.join(common.ROOT, "..", "DnD-Books-main"))
# x ranges (PDF points) of the four spell-list columns on PHB pp.208-211.
BANDS = [(45, 170), (170, 300), (300, 420), (420, 560)]
# Page 208, columns 1-2, above y=140: running intro prose that precedes the first BARD heading.
INTRO_BANDS, INTRO_END_Y = (0, 1), 140
CLASS_HDR = re.compile(r"^(BARD|CLERIC|DRUID|PALADIN|RANGER|SORCERER|WARLOCK|WIZARD)SPELLS$")
LEVEL_HDR = re.compile(r"^([1-9])(ST|ND|RD|TH)LEVEL$")
CANTRIP_HDR = re.compile(r"^CANTRIPS(O)?LEVEL$")
# Repairs for text-layer damage in this PDF: lost glyphs (fi, ll, l for I) and mangled capitals.
OCR_FIX = [
    (r"\bFali\b", "Fall"), (r"\bIlIusion", "Illusion"), (r"\bIlIusory\b", "Illusory"),
    (r"\bAnimais\b", "Animals"), (r"\bPattem\b", "Pattern"), (r"\bShalter\b", "Shatter"),
    (r"\bODor\b", "O'Dor"), (r"\bIists\b", "lists"), (r"\bspeIl\b", "spell"),
    (r"\bCirele\b", "Circle"), (r"\bereation\b", "Creation"), (r"\bTentades\b", "Tentacles"),
    (r"\bFailhful\b", "Faithful"), (r"\bOlto's\b", "Otto's"), (r"\bSei f\b", "Self"),
    (r"^\)ump$", "Jump"),
]

def pdf_file(filename):
    """Absolute path of a source PDF under games/DnD-Books-main (read-only). Exactly one match required."""
    hits = [os.path.join(r, f) for r, _, fs in os.walk(PDF_BASE) for f in fs if f == filename]
    if len(hits) != 1:
        raise RuntimeError("expected one %r under %s, found %d" % (filename, PDF_BASE, len(hits)))
    return hits[0]

def camel_split(s):
    """Restores the space the PDF drops between joined words: 'MageHand' -> 'Mage Hand'."""
    return re.sub(r"(?<=[a-z])(?=[A-Z])", " ", s)

def clean_name(raw):
    """Repairs OCR damage and joined words in one printed spell name. OCR_FIX runs before the camel split."""
    s = norm(raw)
    for pat, rep in OCR_FIX:
        s = re.sub(pat, rep, s)
    return norm(camel_split(s))

def phb_rows(page):
    """Visible rows of one PHB list page as (band, y, size, text), sorted. Spans on one baseline in one column are joined in x order."""
    rows = {}
    for b in page.get_text("dict")["blocks"]:
        for line in b.get("lines", []):
            for s in line["spans"]:
                t = s["text"].strip()
                x0, y0 = s["bbox"][0], s["bbox"][1]
                band = next((i for i, (a, z) in enumerate(BANDS) if a <= x0 < z), None)
                if t and band is not None:
                    rows.setdefault((band, round(y0)), []).append((x0, s["size"], t))
    out = []
    for (band, y), segs in rows.items():
        segs.sort()
        out.append((band, y, segs[0][1], " ".join(t for _, _, t in segs)))
    return sorted(out)

def parse_phb(doc):
    """Returns (entries [(class, level, name)], skipped [(page, band, y, text)]) for PHB pp.208-211.
    Class and level come from the last heading above each name in column-major order.
    A name ending in a possessive wraps onto the next row of its column ('Mordenkainen's' + 'Magnificent Mansion')."""
    entries, skipped = [], []
    cls = lvl = None
    prev = None  # (page, band, entry index) of the previous row when it was a name
    for pg in PHB_PAGES:
        for band, y, size, text in phb_rows(doc[pg - 1]):
            c = compact(text)
            m_cls, m_lvl = CLASS_HDR.match(c), LEVEL_HDR.match(c)
            if m_cls:
                cls, lvl, prev = m_cls.group(1).lower(), None, None
                continue
            if m_lvl or CANTRIP_HDR.match(c):
                lvl, prev = (int(m_lvl.group(1)) if m_lvl else 0), None
                continue
            intro = pg == PHB_PAGES[0] and band in INTRO_BANDS and y < INTRO_END_Y
            if intro or cls is None or size < 6.5:
                skipped.append((pg, band, y, text))
                prev = None
                continue
            name = clean_name(text)
            if prev is not None and prev[:2] == (pg, band) and entries[prev[2]][2].endswith("'s"):
                c0, l0, n0 = entries[prev[2]]
                entries[prev[2]] = (c0, l0, n0 + " " + name)
                continue
            entries.append((cls, lvl, name))
            prev = (pg, band, len(entries) - 1)
    return entries, skipped

def key(name):
    """Matching key: lowercase letters and digits only."""
    return re.sub(r"[^a-z0-9]", "", name.lower())

PHB_CLASSES = {"bard", "cleric", "druid", "paladin", "ranger", "sorcerer", "warlock", "wizard"}

def cross_check(entries):
    """Compares the parsed PHB lists with the 'classes' and 'level' fields of the PHB spell units (each parsed from the spell's own page).
    Prints every disagreement. Mismatches are either parse errors or XGtE additions; both need review."""
    units = {}
    for p in sorted(glob.glob(os.path.join(common.DATA, "spells", "spells-phb-*.json"))):
        with open(p, encoding="utf-8") as f:
            for e in json.load(f)["entries"]:
                units[key(e["name"])] = (e["name"], {c.lower() for c in e["classes"]} & PHB_CLASSES, e["level"])
    parsed = defaultdict(lambda: (set(), set(), ""))
    for c, l, n in entries:
        k = key(n)
        classes, levels, _ = parsed[k]
        classes.add(c)
        levels.add(l)
        parsed[k] = (classes, levels, n)
    for k, (classes, levels, n) in sorted(parsed.items()):
        if k not in units:
            print(" CHECK not in spell units:", n, sorted(classes))
            continue
        _, unit_classes, unit_level = units[k]
        if not classes <= unit_classes:
            print(" CHECK classes:", n, "parsed", sorted(classes), "unit", sorted(unit_classes))
        if levels != {unit_level}:
            print(" CHECK level:", n, "parsed", sorted(levels), "unit", unit_level)
    for k, (name, unit_classes, _) in sorted(units.items()):
        if unit_classes and k not in parsed:
            print(" CHECK unit spell missing from PHB lists:", name, sorted(unit_classes))

def main():
    xg_entries, xg_residue, xg_suspect = parse_xgte()
    print("XGtE entries:", len(xg_entries), "residue:", len(xg_residue), "suspect:", len(xg_suspect))
    for r in xg_residue:
        print(" RESIDUE", r)
    for s in xg_suspect:
        print(" SUSPECT", s)

    doc = pymupdf.open(pdf_file(PHB_PDF))
    phb_entries, skipped = parse_phb(doc)
    print("PHB entries:", len(phb_entries), "skipped rows:", len(skipped))
    for s in skipped:
        print(" SKIP", s)
    cross_check(phb_entries)

    entries = [(c, l, clean_name(n)) for c, l, n in xg_entries] + phb_entries
    class_lists = defaultdict(lambda: defaultdict(set))
    for cls, lvl, name in entries:
        class_lists[cls][lvl].add(name)
    out_classes = {cls: {str(l): sorted(class_lists[cls][l], key=str.lower) for l in sorted(class_lists[cls])}
                   for cls in sorted(class_lists)}
    for cls, lv in out_classes.items():
        counts = {l: len(v) for l, v in lv.items()}
        print(cls, "total", sum(counts.values()), "per level", counts)
    names = sorted({n for _, _, n in entries}, key=str.lower)
    print("distinct names:", len(names))

    spells_dir = os.path.join(common.DATA, "spells")
    os.makedirs(spells_dir, exist_ok=True)
    common.write_unit("spells", "spell-lists", [PHB_BOOK, XGTE_BOOK], names, [])
    with open(os.path.join(spells_dir, "class-lists.json"), "w", encoding="utf-8") as f:
        json.dump(out_classes, f, ensure_ascii=False, indent=1)
        f.write("\n")
    with open(os.path.join(spells_dir, "subclass-spells.json"), "w", encoding="utf-8") as f:
        json.dump({}, f, ensure_ascii=False, indent=1)
        f.write("\n")

if __name__ == "__main__":
    main()
