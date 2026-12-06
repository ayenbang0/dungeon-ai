"""Extractor for unit rules-xgte-tasha (category rules).

Sources (read-only): the XGtE and Tasha PDFs under sources/Manuals, read with pymupdf
(get_text('dict') lines with positions; span texts joined without spaces). Both books
are OCR'd scans, so:
  * entry boundaries come from the books' contents pages and the heading lines on each
    page; every entry's title is checked to occur on its page or the next (main(),
    OCR-tolerant key of letters and digits; HEADING_OCR lists garbled headings).
    `expected` = every entry title + NOT_DONE (in-scope contents names with no entry);
  * roll tables (d4..d100) are read automatically by walk_roll(): a row starts at a line
    with a range cell, an indented line without one continues it, and the walk ends
    when the die's whole range (1..N, 00 = 100) is covered exactly once. A table whose
    ranges do not cover 1..N exactly fails the run;
  * other tables (DC lists, price grids, multi-column tables) are read by walk_grid()
    or transcribed by hand from page images into the summaries file; every number in
    a hand table must also appear in the OCR text of its page (check_numbers);
  * OCR slips are repaired by the explicit WORDFIX list plus a vocabulary-based join of
    split words (vocabulary = words of the other units' data and the PHB/DMG/MM text);
    CELL_FIX / TABLE_TEXT_FIX hold cell corrections checked against page images.
  * tool DC tables are the 26 'Activity || DC' grids on XGtE p80-86, matched to the tool
    entries in order; the 42 random-encounter tables are found by their headings.
Own-words text, tags and hand tables live in summaries/rules-xgte-tasha.json, keyed by
entry id. Run: python3 tools/extract/rules-xgte-tasha.py
"""
import collections, glob, json, os, re, sys
import pymupdf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import write_unit, load_summaries, ROOT

UNIT = "rules-xgte-tasha"
BOOK = {"x": "xanathar-s-guide-to-everything", "t": "tasha-s-cauldron-of-everything"}
PDF = {"x": "sources/Manuals/D&D 5E - Xanathar's Guide to Everything.pdf",
       "t": "sources/Manuals/D&D 5E - Tasha’s Cauldron of Everything.pdf"}

# ---------------------------------------------------------------- page lines
_docs, _cache = {}, {}
def doc(b):
    if b not in _docs: _docs[b] = pymupdf.open(os.path.join(ROOT, PDF[b]))
    return _docs[b]

def page_lines(b, pno):
    """Lines of one PDF page in column order; spans on the same baseline are cells."""
    k = (b, pno)
    if k in _cache: return _cache[k]
    pg = doc(b)[pno - 1]; mid = pg.rect.width / 2; L = []
    for bl in pg.get_text("dict")["blocks"]:
        for l in bl.get("lines", []):
            sp = [s for s in l["spans"] if s["text"].strip()]
            if not sp: continue
            t = "".join(s["text"] for s in sp).strip(); x0, y0, x1, y1 = l["bbox"]
            L.append([int((x0 + x1) / 2 >= mid), y0, x0, max(s["size"] for s in sp), t])
    L.sort(key=lambda r: (r[0], r[1], r[2])); rows = []
    for c, y, x, sz, t in L:
        if rows and rows[-1]["c"] == c and abs(rows[-1]["y"] - y) <= 3:
            rows[-1]["cells"].append((x, t)); rows[-1]["sz"] = max(rows[-1]["sz"], sz)
        else: rows.append(dict(p=pno, c=c, y=y, sz=sz, cells=[(x, t)]))
    for r in rows:
        r["cells"].sort(); r["x"] = r["cells"][0][0]; r["t"] = " || ".join(t for _, t in r["cells"])
    _cache[k] = rows; return rows

def page_text(b, pno): return " ".join(r["t"] for r in page_lines(b, pno))
def key(s): return re.sub(r"[^a-z0-9]", "", s.lower().replace("l]", "17").replace("{", "("))

# ---------------------------------------------------------------- OCR repair
RANGE = re.compile(r"^(\d{1,3})(?:-(\d{1,3}))?(\+)?$")
def fix_range(s):
    s = s.strip().replace("l]", "17")
    if len(s) > 9 or not re.fullmatch(r"[\dOoSslI\]\s\-–—+]+", s) or s in ("I", "l", "-", "s", "S", "o", "O"): return None
    s = re.sub(r"\s+", "", s.replace("O", "0").replace("o", "0").replace("S", "5").replace("s", "5").replace("]", "1"))
    s = re.sub(r"[lI]", "1", s).replace("–", "-").replace("—", "-")
    return s if RANGE.match(s) else None

SINGLE = {"l": "1", "I": "1", "]": "1", "|": "1", "i": "1", "S": "5", "s": "5", "B": "8", "G": "6", "Z": "2", "z": "2", "O": "0", "o": "0"}
def is_footer(t): return bool(re.match(r"^(CHAPTER \d|C ?H ?APTER|-+$|\W*$|\d{2,3}$)", t)) and not re.fullmatch(r"\d{1,2}", t.strip())
def junk(t):
    t = re.sub(r"[>'\u2022~/*]+$", "", t)
    return "#" in t or len(re.findall(r"[~\\•{}<>]|\.\.\.|\"\"", t)) >= 2

_vocab = _hyset = None
def vocab():
    global _vocab, _hyset
    if _vocab is None:
        c = collections.Counter(); _hyset = set()
        for f in glob.glob(os.path.join(ROOT, "data", "*", "*.json")):
            if UNIT in f: continue
            s = open(f, encoding="utf-8").read()
            c.update(w.lower() for w in re.findall(r"[A-Za-z]+", s))
            _hyset.update(w.lower() for w in re.findall(r"[A-Za-z]+-[A-Za-z]+", s))
        for bk in ("player-s-handbook", "dungeon-master-s-guide", "monster-manual"):
            c.update(w.lower() for w in re.findall(r"[A-Za-z]+", open(os.path.join(ROOT, "raw", bk, "text.txt"), encoding="utf-8").read()))
        _vocab = {w for w, n in c.items() if n >= 2}
    return _vocab

def _dice(m):
    a = m.group(1).replace("l", "1").replace("I", "1"); b = m.group(2).replace("l", "1").replace("I", "1").replace("O", "0")
    return a + "d" + b
WORDFIX = [
    (r"(^|\s)\)d(\d)", r"\g<1>1d\2"), (r"\bof(\d)", r"of \1"), (r"\b(\d?)d1 ([O02])\b", lambda m: m.group(1) + "d1" + m.group(2).replace("O", "0")),
    (r"half\.ore\b", "half-orc"), (r"\bS(d[l\dO])", r"5\1"), (r"\b(\d)\s?d (\d)\b", r"\1d\2"),
    (r"\b([lI1\d])\s?(?:d|cl|cf)([lI1O0-9]{1,3})\b", _dice), (r"\bd([lI][lIO0-9]{0,2})\b", lambda m: "d" + m.group(1).replace("l", "1").replace("I", "1").replace("O", "0")), (r"(\dd\d+)(?=[a-z])", r"\1 "),
    (r"\+(\d)", r"+ \1"), (r"\{", "("), (r"\b[fl]izardfo[fl]k", "lizardfolk"), (r"\bAowers\b", "flowers"),
    (r"\bSO-(foot|feet)", r"50-\1"), (r"\bl 00\b", "100"), (r"\bofa\b", "of a"), (r"\bfo r\b", "for"), (r"\byo_ung\b", "young"),
    (r"\broes\b", "rocs"), (r"\broe\b", "roc"), (r"\boffeet\b", "of feet"), (r"\bdl\s?OO\b|\bdl ?00\b", "d100"),
    (r"\bores\b", "orcs"), (r"\b(\d) ore\b", r"\1 orc"), (r"\bore (Eyes?)\b", r"orc \1"), (r"half-ore\b", "half-orc"),
    (r"\bOre\b", "Orc"), (r"\bof([A-Z])", r"of \1"), (r"\bowl bears\b", "owlbears"), (r"half\.ogre", "half-ogre"),
    (r"\bl\s?d(\d)", r"1d\1"), (r"\bl(?= [a-z])", "1"), (r"/'$", ".*"), (r"\(\+ ?O\)", "(+0)"), (r"\(([+-]) (\d)", r"(\1\2"), (r"(\d)- (\d)", r"\1-\2"), (r"\bha lf\b", "half"), (r"\ban ore\b", "an orc"), (r"\bHalf-ore\b", "Half-orc"), (r"\bo ne\b", "one"), (r"\bm e\b", "me"), (r"\bst~mbled\b", "stumbled"), (r"\s*CH\S{0,3}PTER [I1] [I|] [A-Z' ]+\S*$", ""), (r"\bl(?=-\d)", "1"), (r"\bl(?= ?,(?:\s|$))", "1"), (r"\bl (\d)\b", r"1\1"), (r"\bi n\b", "in"), (r"\bi\.t\b", "it"), (r"\b(\d) ?d ?[lI1] ?[0O]\b", r"\1d10"), (r"(\([^()]*?)\}", r"\1)"), (r"(\d)- (foot|feet|mile|pound|gallon|day|hour|minute|round|inch)", r"\1-\2"), (r"\bDC ([1-3]) ?([0-9])\b", r"DC \1\2"), (r"\bDC [lI] ?[S5]\b", "DC 15"), (r"\bDC [lI] ?([0-9])\b", r"DC 1\1"), (r"\b[lI1][O0]d[lI1][O0]\b", "10d10"), (r"(?<=[a-z])_(?=[a-z])", ""), (r"\s*C ?H ?A ?P ?T ?E ?R \d+ [I|] [A-Z' ]+$", ""), (r"\+ l\b", "+ 1"), (r"\bl(\d)", r"1\1"), (r"(\d)l\b", r"\g<1>1"),
    (r"\bdl(\d)", r"d1\1"), (r"\bl0\b", "10"), (r"\bfi re\b", "fire"), (r"\bSleightof", "Sleight of"),
    (r"\.\s?(?:'~|/'|'\*|\*'|~|1'|\"'|'|>'\u2022|>'|\u2022)$", ".*"), (r"\bo r\b", "or"), (r"\bdo n't\b", "don't"), (r"(\w) '(s)\b", r"\1'\2"), (r"\b([A-Za-z]{2,}) ([b-hj-z])\b", lambda m: m.group(1) + m.group(2) if (m.group(1) + m.group(2)).lower() in vocab() and m.group(1).lower() + m.group(2) not in ("ass",) else m.group(0)), (r"\ba nd\b", "and"), (r"\bcal ling\b", "calling"), (r"\b([a-z]+) - ([a-z]+)\b", lambda m: m.group(1) + m.group(2) if (m.group(1) + m.group(2)).lower() in vocab() else m.group(0)), (r"'\s+s\b", "'s"), (r"\s+([,.;:])", r"\1"), (r"\s{2,}", " "),
]
WORDFIX += [
    (r"(\d|\))\s?x\s?(\(?\d)", "\\1 \u00d7 \\2"), (r"\bLdG\b", "1d6"), (r"\bEa rnings\b", "Earnings"), (r"week\+ (\d)", r"week + \1"),
    (r"\bSO gp\b", "50 gp"), (r"\bSo gp\b", "50 gp"), (r"^1 S$", "15"), (r"^2S$", "25"), (r"^so$", "50"), (r"^Lst$", "1st"), (r"^l$", "1"),
    (r"\bsue-?ceed", "succeed"), (r"Price\"'$", "Price*"), (r"(\d|\))\s?x\s?(\(?\d)", "\\1 \u00d7 \\2"), (r"[\u2022~']+$(?<=Workweeks \u2022~)", "*"),
]
def clean(s, extra=()):
    s = s.replace("\xad ", "").replace("\xad", "")
    vocab(); s = re.sub(r"(\w)· (\w)", r"\1- \2", s)
    def dh(m):
        a, b = m.group(1), m.group(2)
        if (a + "-" + b).lower() in _hyset: return a + "-" + b
        if (a + b).lower() in vocab() or re.fullmatch(r"(ing|ed|er|ers|es|ly|tion|tions|ment|ness|able|ous|ive|al)", b): return a + b
        if (len(a) > 2 and len(b) > 2 and a.lower() in vocab() and b.lower() in vocab()): return a + "-" + b
        if False or (len(a) > 2 and len(b) > 2 and a.lower() in vocab() and b.lower() in vocab()): return a + "-" + b
        return a + b
    s = re.sub(r"([A-Za-z]+)- ([A-Za-z]+)", dh, s)
    for a, b in WORDFIX + list(extra): s = re.sub(a, b, s)
    out = []
    for t in s.split(" "):
        if out:
            a, bb = re.sub(r"\W", "", out[-1]), re.sub(r"\W", "", t)
            if a.isalpha() and bb.isalpha() and (a + bb).lower() in vocab() and (bb.lower() not in vocab() or a.lower() not in vocab()) \
               and re.match(r"^[\w']*$", out[-1].lstrip("(\"")):
                out[-1] += t; continue
        out.append(t)
    s = " ".join(out).strip()
    return s[:1].upper() + s[1:] if s[:1].islower() and not re.match(r"^\d*d\d", s) else s

# ---------------------------------------------------------------- table walkers
def _start(b, page, title, nth=0):
    """Index of the nth line on `page` whose key equals or starts with key(title)."""
    for i, r in enumerate(page_lines(b, page)):
        if key(r["t"]) == key(title) or (len(key(title)) > 8 and key(r["t"]).startswith(key(title))):
            if nth == 0: return i
            nth -= 1
    raise SystemExit(f"table title not found: {title!r} on {b} p{page}")

def _stream(b, page, i0, maxpages=3):
    first = True
    for p in range(page, page + maxpages):
        lines = page_lines(b, p)
        for r in (lines[i0 + 1:] if first else lines):
            # printed page numbers ("152", "1 5 1", "|| 1 5 5") sit near the page's own number
            num = re.sub(r"[\s|]", "", r["t"])
            if num.isdigit() and abs(int(num) - p) <= 2 and int(num) > (9 if b == "t" else 100): continue
            pn = lambda c: (lambda n: n.isdigit() and abs(int(n) - p) <= 2 and int(n) > (9 if b == "t" else 100))(re.sub(r"\s", "", c))
            if any(pn(c) for _, c in r["cells"]):
                r = dict(r, cells=[(x, c) for x, c in r["cells"] if not pn(c)])
                r["t"] = " || ".join(c for _, c in r["cells"])
                if not r["cells"]: continue
            yield r
        first = False

def walk_check(b, page, title, maxpages=2, nth=0, hdr_first=False, header=None, skip=()):
    """Check-total tables ('Check' over 'Total || Result'): rows keyed by ranges such as 1-5, 21+;
    the walk ends at the first line that is neither a row nor an indented continuation."""
    i0 = _start(b, page, title, nth); hdr = None; rows = []; last = None
    skip = {key(k) for k in skip}
    for r in _stream(b, page, i0, maxpages):
        cells = [(x, c) for x, c in r["cells"] if not junk(c)]
        if not cells or key(r["t"]) in skip: continue
        if hdr is None:
            if header and key(r["t"]) != key(title): hdr = list(header)
            elif hdr_first and key(r["t"]) != key(title): hdr = [c for _, c in cells]
            elif key(cells[0][1]) == "total": hdr = ["Check Total"] + [c for _, c in cells[1:]]
            if not header: continue
        if is_footer(r["t"]): continue
        if len(cells) >= 2 and re.fullmatch(r"[\dlO]+ or (lower|higher|more|less)", cells[0][1]):
            cells[0] = (cells[0][0], re.sub(r"^[\dlO]+", lambda q: q.group(0).replace("l", "1").replace("O", "0"), cells[0][1]))
            last = dict(cells=[cells[0][1]] + [c for _, c in cells[1:]], x=r["x"]); rows.append(last); continue
        if len(cells) >= 2 and fix_range(cells[0][1].replace(" ", "")):
            last = dict(cells=[fix_range(cells[0][1].replace(" ", ""))] + [c for _, c in cells[1:]], x=r["x"]); rows.append(last); continue
        if last and len(cells) == 1 and r["x"] > last["x"] + 15: last["cells"][-1] += " " + cells[0][1]; continue
        if rows: break
    if not rows: raise SystemExit(f"check table {title!r} p{page}: no rows")
    return [h if header else clean(h) for h in hdr], [[r["cells"][0]] + [clean(c) for c in r["cells"][1:]] for r in rows]

def walk_roll(b, page, title, die=None, maxpages=3, nth=0):
    """Rows [range, text...] of the roll table titled `title`; stops when 1..die is covered."""
    i0 = _start(b, page, title, nth); hdr = None; rows = []; last = None
    for r in _stream(b, page, i0, maxpages):
        cells = [(x, c) for x, c in r["cells"] if not junk(c) and (len(c) > 1 or fix_range(c) or c in SINGLE)]
        if not cells: continue
        if hdr is not None and len(cells[0][1]) == 1 and not fix_range(cells[0][1]):
            # a lone OCR'd glyph standing for the next expected roll (l/I/] = 1, S/s = 5, ...)
            nxt = str(max(_nums(rows, die), default=0) + 1) if rows else str(_lohi(die)[0])
            if SINGLE.get(cells[0][1]) == nxt and (len(cells) >= 2 or r["sz"] < 13): cells[0] = (cells[0][0], nxt)
        cells = [(x, c) for x, c in cells if len(c) > 1 or fix_range(c)]
        if not cells: continue
        t = " || ".join(c for _, c in cells)
        if hdr is None and key(t) == key(title): continue
        if hdr is None:
            hdr = [c for _, c in cells]; hx = cells[0][0]
            if die is None:
                h0 = hdr[0].replace("dlOO", "d100").replace("dl 00", "d100").replace("dl OO", "d100").replace("l", "1")
                h0 = re.sub(r"(d\d)\s+([\dO]{1,2})\b", r"\1\2", h0)
                m = re.search(r"(\d?)\s?d\s?([\dO]{1,3})", h0)
                if not m: raise SystemExit(f"roll table {title!r} p{page}: no die in header {hdr}")
                n, sides = int(m.group(1) or 1), int(m.group(2).replace("O", "0"))
                die = sides if n == 1 else (n, n * sides)
            continue
        if key(t) == key(" || ".join(hdr)) or (is_footer(t) and not any(fix_range(c) for _, c in cells)): continue
        rng = [(x, c) for x, c in cells if fix_range(c)]
        if not rows and not rng and len(cells) == 1 and cells[0][0] > hx + 15 and r["sz"] < 13:
            # the "1" of a table's first row is often lost by the OCR: an indented text line
            # straight after the header is row 1 (coverage still has to come out exact)
            rng = [(hx, str(_lohi(die)[0]))]; cells = rng + cells; r = dict(r, x=hx)
        done = _covered(rows, die)
        if rng and not done and r["sz"] < 13:
            x, c = rng[0]; rest = [cc for xx, cc in cells if (xx, cc) != (x, c) and not (len(cc) == 1 and fix_range(cc))]
            last = dict(cells=[fix_range(c)] + (rest or [""]), x=r["x"], c=r["c"], p=r["p"], segs=[])
            rows.append(last); continue
        if last and last["c"] == r["c"] and last["p"] == r["p"] and cells[0][0] > last["x"] + 15 and len(cells) == 1 and not is_footer(t):
            if last["cells"][-1]: last["cells"][-1] += " " + t; last["segs"].append(t)
            else: last["cells"][-1] = t
            continue
        if done: break
        last = None
    for i, r in enumerate(rows):   # a range printed on its own line takes the previous row's last continuation
        if not r["cells"][-1] and i and rows[i - 1]["segs"]:
            seg = rows[i - 1]["segs"].pop(); rows[i - 1]["cells"][-1] = rows[i - 1]["cells"][-1][: -len(seg) - 1]; r["cells"][-1] = seg
    if not _covered(rows, die) or _overlap(rows, die):
        raise SystemExit(f"roll table {title!r} p{page}: ranges do not cover 1..{die} exactly: {[r['cells'][0] for r in rows]}")
    hdr = [clean(h) for h in hdr]
    if len(hdr) == 1 and re.match(r"\d*d\d+ ", hdr[0]): hdr = hdr[0].split(" ", 1)
    return hdr, [[r["cells"][0]] + [clean(c) for c in r["cells"][1:]] for r in rows]

def _lohi(die): return die if isinstance(die, tuple) else (1, die)
def _nums(rows, die):
    lo, hi = _lohi(die); out = []
    for r in rows:
        a, _, b = r["cells"][0].rstrip("+").partition("-")
        a = int(a) or hi; b = (int(b) if b else a) or hi
        if r["cells"][0].endswith("+"): b = hi
        out += list(range(a, b + 1))
    return out
def _covered(rows, die): lo, hi = _lohi(die); return sorted(set(_nums(rows, die))) == list(range(lo, hi + 1))
def _overlap(rows, die): n = _nums(rows, die); return len(n) != len(set(n))

def walk_grid(b, page, title, ncols=None, maxrows=40, numeric_first=False, nth=0, i0=None):
    """Rows of a plain grid table: header line, then lines with the same number of cells.
    Indented single-cell lines continue the previous row's last cell; anything else ends it."""
    i0 = _start(b, page, title, nth) if i0 is None else i0; hdr = None; rows = []; last = None
    for r in _stream(b, page, i0, 2):
        cells = [c for _, c in r["cells"] if not junk(c)]
        if hdr is None: hdr = cells; ncols = ncols or len(cells); continue
        if " || ".join(cells) == " || ".join(hdr) or is_footer(r["t"]): continue
        if len(cells) == ncols:
            last = dict(cells=cells, x=r["x"], c=r["c"], p=r["p"]); rows.append(last)
            if len(rows) >= maxrows: break
            continue
        if last and len(cells) == 1 and r["x"] > last["x"] + 15 and (r["c"], r["p"]) == (last["c"], last["p"]): last["cells"][-1] += " " + cells[0]; continue
        break
    return [clean(h) for h in hdr], [[clean(c) for c in r["cells"]] for r in rows]

# ---------------------------------------------------------------- checks
def check_numbers(b, pages, table):
    """Every number token of a hand table must occur in the OCR text of its pages."""
    txt = " ".join(clean(page_text(b, p)) for p in pages)
    have = set(re.findall(r"\d+", txt.replace(",", "")))
    miss = []
    for row in [table["columns"]] + table["rows"]:
        for c in row:
            for n in re.findall(r"\d+", str(c).replace(",", "")):
                if n not in have: miss.append(n)
    return miss

# ---------------------------------------------------------------- table specs
# (entry id, kind, pdf page, title as printed, options). kind: roll | check | grid.
# options: name (table name), header (column override), nth, die, maxpages, rowfix {row index: [cells]}.
R, C, G = "roll", "check", "grid"
ORIGIN_TABLES = [
    ("x", R, 63, "PARENTS", dict(name="Parents")),
    ("x", R, 63, "HALF- ELF PARENTS", dict(name="Half-Elf Parents")),
    ("x", R, 63, "HALF- 0RC PARENTS", dict(name="Half-Orc Parents")),
    ("x", R, 63, "TIEFLING PARENTS", dict(name="Tiefling Parents")),
    ("x", R, 63, "BIRTHPLACE", dict(name="Birthplace", nth=1, header=["d100", "Location"])),
    ("x", C, 64, "NUMBER OF SIBLINGS", dict(name="Number of Siblings", header=["d10", "Siblings"])),
    ("x", R, 64, "BIRTH ORDER", dict(name="Birth Order")),
    ("x", R, 64, "FAMILY", dict(name="Family", header=["d100", "Family"])),
    ("x", R, 64, "ABSENT PARENT", dict(name="Absent Parent")),
    ("x", R, 64, "FAMILY LIFESTYLE", dict(name="Family Lifestyle", header=["3d6", "Lifestyle (modifier to Childhood Home roll)"])),
    ("x", C, 65, "CHILDHOOD HOME", dict(name="Childhood Home", header=["d100 + Family Lifestyle modifier", "Home"])),
    ("x", C, 65, "CHILDHOOD MEMORIES", dict(name="Childhood Memories", header=["3d6 + Cha modifier", "Memory"], skip=["3d6 +", "Cha mod Memory"])),
]
BACKGROUNDS = [(65, "ACOLYTE", "Acolyte"), (65, "CHARLATAN", "Charlatan"), (66, "CRIMINAL", "Criminal"), (66, "ENTERTAIN ER", "Entertainer"),
               (66, "FOLK HERO", "Folk Hero"), (66, "GUILD ARTISAN", "Guild Artisan"), (66, "HERMIT", "Hermit"), (66, "NOBLE", "Noble"),
               (66, "OUTLANDER", "Outlander"), (67, "S AGE", "Sage"), (67, "SAILOR", "Sailor"), (67, "SO LDIER", "Soldier"), (67, "URCHIN", "Urchin")]
CLASSES = [(67, "BARBARIAN", "Barbarian"), (67, "BARD", "Bard"), (68, "CLERIC", "Cleric"), (68, "DRUID", "Druid"), (68, "FIGHTER", "Fighter"),
           (68, "MONK", "Monk"), (69, "PALADIN", "Paladin"), (69, "RANGER", "Ranger"), (69, "ROGUE", "Rogue"), (69, "SORCERER", "Sorcerer"),
           (69, "WARLOCK", "Warlock"), (70, "WIZARD", "Wizard")]
LIFE_TABLES = [(70, "LIFE EVENTS BY AGE", "Life Events by Age", dict(header=["d100", "Current Age", "Life Events"])),
               (70, "LIFE EVENTS", "Life Events", dict(nth=2, header=["d100", "Event"])),
               (71, "ADVENTURES", "Adventures", dict(header=["d100", "Outcome"])), (71, "ARCANE MATTERS", "Arcane Matters", {}),
               (71, "BOONS", "Boons", {}), (71, "CRIME", "Crime", {}), (71, "PUNISHMENT", "Punishment", {}),
               (72, "SUPERNATURAL EVENTS", "Supernatural Events", {}), (72, "TRAGEDIES", "Tragedies", dict(header=["d12", "Tragedy"])),
               (72, "WAR", "War", {}), (73, "W EIR D STUFF", "Weird Stuff", {})]
SUPP_TABLES = [(73, "A LI GNME NT", "Alignment", {}), (73, "CAUSE O F DEATH", "Cause of Death", dict(header=["d12", "Cause of Death"])),
               (73, "CLASS", "Class", {}), (73, "OCCUPATION", "Occupation", dict(header=["d100", "Occupation"])), (74, "RACE", "Race", {}),
               (74, "RELATIONSHIP", "Relationship", {}), (74, "STATUS", "Status", {})]

SPECS = {"xgte-origins": ORIGIN_TABLES,
         "xgte-personal-decisions": [("x", R, p, t, dict(name=n, header=["d6", f"I became a{'n' if n[0] in 'AEIOU' else ''} {n.lower()} because..."])) for p, t, n in BACKGROUNDS + CLASSES],
         "xgte-life-events": [("x", R, p, t, dict(o, name=n)) for p, t, n, o in LIFE_TABLES],
         "xgte-supplemental-tables": [("x", R, p, t, dict(o, name=n)) for p, t, n, o in SUPP_TABLES],
         "xgte-rivals": [("x", R, 125, "EXAMPLE RIVALS", dict(name="Example Rivals")),
                         ("x", G, 126, "MARINA'S PLANS", dict(name="Marina's Plans")), ("x", G, 126, "CHELDAR'S PLANS", dict(name="Cheldar's Plans"))],
         "xgte-buying-a-magic-item": [("x", C, 127, "BUYING MAGIC ITEMS", dict(name="Buying Magic Items")),
                                      ("x", G, 127, "MAGIC ITEM PRICE", dict(name="Magic Item Price")),
                                      ("x", R, 127, "MAGIC ITEM PURCHASE COMPLICATIONS", dict(name="Magic Item Purchase Complications"))],
         "xgte-carousing": [("x", C, 128, "CAROU SI N G", dict(name="Carousing")),
                            ("x", R, 129, "LOWER-CLASS CAROUSING COMPLICATIONS", dict(name="Lower-Class Carousing Complications")),
                            ("x", R, 129, "MIDDLE-CLASS CAROUSING COMPLICATIONS", dict(name="Middle-Class Carousing Complications")),
                            ("x", R, 129, "UPPER-CLASS CAROUSING COMPLICATIONS", dict(name="Upper-Class Carousing Complications"))],
         "xgte-crafting-an-item": [("x", G, 129, "Proficiency || Items", dict(name="Crafting Examples")),
                                   ("x", G, 130, "MAGIC ITEM INGREDIENTS", dict(name="Magic Item Ingredients")),
                                   ("x", R, 130, "CRAFTING COMPLICATIONS", dict(name="Crafting Complications")),
                                   ("x", G, 131, "POT IO N O F HEALI N G CREATION", dict(name="Potion of Healing Creation"))],
         "xgte-crime": [("x", G, 131, "L OOT V AL UE", dict(name="Loot Value")), ("x", R, 131, "CR IM E COMPLICATIONS", dict(name="Crime Complications"))],
         "xgte-gambling": [("x", G, 131, "GAMBLING RESULTS", dict(name="Gambling Results")), ("x", R, 132, "GA M BLING CO MPLICAT ION S", dict(name="Gambling Complications"))],
         "xgte-pit-fighting": [("x", G, 132, "PIT FIGHTING RESULT S", dict(name="Pit Fighting Results")), ("x", R, 132, "P IT FIGHTI N G COM PLIC AT I O N S", dict(name="Pit Fighting Complications"))],
         "xgte-religious-service": [("x", C, 133, "R ELIGIOUS S ERV IC E", dict(name="Religious Service")), ("x", R, 133, "R ELIG IOUS S ERV ICE CO M PLICAT IONS", dict(name="Religious Service Complications"))],
         "xgte-research": [("x", C, 133, "RESEARCH OUTCOMES", dict(name="Research Outcomes")), ("x", R, 134, "RESEARCH COMPLICATIONS", dict(name="Research Complications"))],
         "xgte-scribing-a-spell-scroll": [("x", G, 134, "SPELL SCROLL COSTS", dict(name="Spell Scroll Costs")), ("x", R, 134, "SCRIBE A SCROLL COMPLICATIONS", dict(name="Scribe a Scroll Complications"))],
         "xgte-selling-a-magic-item": [("x", G, 134, "MAGIC ITEM BASE PRICES", dict(name="Magic Item Base Prices")), ("x", C, 134, "MAGIC ITEM OFFER", dict(name="Magic Item Offer")),
                                       ("x", R, 135, "MAGIC ITEM SALE COMPLICAT IONS", dict(name="Magic Item Sale Complications"))],
         "xgte-training": [("x", R, 135, "TRAI N ING CO M PLICATIONS", dict(name="Training Complications"))],
         "xgte-work": [("x", C, 135, "WAGES", dict(name="Wages")), ("x", R, 135, "WOR K COMPLICATIONS", dict(name="Work Complications"))],
         "xgte-awarding-magic-items": [("x", G, 136, "Level || Minor Items || Major Items || All Items", dict(name="Magic Items Awarded by Tier", header=["Character Level", "Minor Items", "Major Items", "All Items"]))],
         # Tasha
         "tce-customizing-your-origin": [("t", G, 8, "PROFICIENCY SWAPS", dict(name="Proficiency Swaps"))],
         "tce-session-zero": [("t", R, 140, "PARTY ORIGIN", dict(name="Party Origin"))],
         "tce-sidekick-spellcaster": [("t", G, 145, "SPELLCASTI N G", dict(name="Spellcaster Roles", nth=1))],
         "tce-parleying-with-monsters": [("t", G, 149, "MONSTER RESEARCH", dict(name="Monster Research", nth=1))] +
             [("t", R, p, t, dict(name=f"Monsters' Desires: {n}")) for p, t, n in [
                 (149, "ABERRATIONS", "Aberrations"), (149, "BEASTS", "Beasts"), (149, "CELESTIALS", "Celestials"), (149, "CONSTRUCTS", "Constructs"),
                 (149, "DRAGONS", "Dragons"), (149, "ELEM E NTALS", "Elementals"), (149, "FEY", "Fey"), (149, "FI E N DS", "Fiends"), (150, "GIANTS", "Giants"),
                 (150, "HUMANOIDS", "Humanoids"), (150, "MONSTROSITIES", "Monstrosities"), (150, "OOZES", "Oozes"), (150, "PLANTS", "Plants"), (150, "U N DEAD", "Undead")]],
         "tce-blessed-radiance": [("t", R, 151, "BLESSED RADIANCE EFFECTS", dict(name="Blessed Radiance Effects", maxpages=4))],
         "tce-far-realm": [("t", R, 153, "FAR REALM EFFECTS", dict(name="Far Realm Effects", maxpages=4))],
         "tce-haunted": [("t", R, 155, "HAU NTED EFFECTS", dict(name="Haunted Effects", maxpages=4))],
         "tce-infested": [("t", R, 157, "I N FESTED EFFECTS", dict(name="Infested Effects", maxpages=4, header=["d100", "Effect"]))],
         "tce-mirror-zone": [("t", R, 159, "M I RROR ZON E EFFECTS", dict(name="Mirror Zone Effects", maxpages=4))],
         "tce-psychic-resonance": [("t", R, 161, "PSYCHIC RESONANCE EFFECTS", dict(name="Psychic Resonance Effects", maxpages=4))],
         "tce-unraveling-magic": [("t", R, 162, "UN RAVELI NG MAGIC EFFECTS", dict(name="Unraveling Magic Effects", maxpages=4))],
         "tce-enchanted-springs": [("t", R, 166, "ENCHANTED SPR I N G EFFECTS", dict(name="Enchanted Spring Effects"))],
         "tce-magic-mushrooms": [("t", R, 167, "MAGIC MUSH ROOM EFFECTS", dict(name="Magic Mushroom Effects", header=["d10", "Effect"]))],
         "tce-primal-fruit": [("t", R, 170, "PRI MAL FRUIT EFFECTS", dict(name="Primal Fruit Effects"))],
         "tce-unearthly-roads": [("t", R, 170, "U N EARTHLY ROAD KEYS", dict(name="Unearthly Road Keys"))],
         "tce-spell-equivalents-of-natural-hazards": [("t", G, 171, "SPELLS AS NATURAL HAZARDS", dict(name="Spells as Natural Hazards"))],
         "tce-personalizing-spells": [("t", R, 118, "MAGIC TH E M ES", dict(name="Magic Themes"))],
         "tce-patron-academy": [("t", R, 85, "ACADEMY TYPE", dict(name="Academy Types", header=["d6", "Academy Type"])), ("t", R, 86, "ACADEMY CONTACT", dict(name="Academy Contact", nth=1)), ("t", R, 87, "ACADEMY QUESTS", dict(name="Academy Quests", nth=1))],
         "tce-patron-ancient-being": [("t", R, 87, "ANCIENT BEING", dict(name="Ancient Being Types", nth=1)), ("t", R, 88, "ANCIENT BEING CONTACT", dict(name="Ancient Being Contact", nth=1)), ("t", R, 89, "ANCIENT BEING QU ESTS", dict(name="Ancient Being Quests", nth=1))],
         "tce-patron-aristocrat": [("t", R, 90, "ARISTOCRAT TYPES", dict(name="Aristocrat Types")), ("t", R, 91, "ARISTOCRAT CONTACT", dict(name="Aristocrat Contact", nth=1)), ("t", R, 91, "ARISTOCRAT QU ESTS", dict(name="Aristocrat Quests", nth=1))],
         "tce-patron-criminal-syndicate": [("t", R, 92, "SYN D ICATE TYPES", dict(name="Syndicate Types")), ("t", R, 93, "SYN D ICATE CONTACT", dict(name="Syndicate Contact")), ("t", R, 94, "CRI M I NAL SYN DICATE QU ESTS", dict(name="Criminal Syndicate Quests", nth=1))],
         "tce-patron-guild": [("t", R, 94, "G U I LD TYPES", dict(name="Guild Types")), ("t", R, 96, "G U I LD CONTACT", dict(name="Guild Contact")), ("t", R, 96, "GUILD QU ESTS", dict(name="Guild Quests", nth=1))],
         "tce-patron-military-force": [("t", R, 97, "MI LITARY FORCE TYPES", dict(name="Military Force Types", header=["d6", "Military Organization"])), ("t", R, 98, "COM MANDING OFFICER", dict(name="Commanding Officer"))],
         "tce-patron-religious-order": [("t", R, 99, "RELIGIOUS ORDER TYPES", dict(name="Religious Order Types")), ("t", R, 100, "RELIGIOUS ORDER CONTACT", dict(name="Religious Order Contact", nth=1)), ("t", R, 101, "RELIGIOUS ORDER QUESTS", dict(name="Religious Order Quests", nth=1))],
         "tce-patron-sovereign": [("t", R, 102, "SOVEREIGN TYPES", dict(name="Sovereign Types")), ("t", R, 103, "SOVEREIGN CONTACT", dict(name="Sovereign Contact", nth=1)), ("t", R, 103, "SOVEREIGN QU ESTS", dict(name="Sovereign Quests", nth=1))],
}
# Cells read wrong by the OCR and checked against the page image (entry id, table name, row, col) -> value.
CELL_FIX = {
    ("xgte-life-events", "Life Events by Age", 0, 2): "1",     # "1" in the Life Events column of row 01-20 is lost; image p70
}

ENV_ORDER = ["Arctic", "Coastal", "Desert", "Forest", "Grassland", "Hill", "Mountain", "Swamp", "Underdark", "Underwater", "Urban"]

def encounter_tables():
    """All 'X ENCOUNTERS (LEVELS a-b)' d100 tables on XGtE p93-113, grouped by environment."""
    out = collections.defaultdict(list)
    for p in range(93, 114):
        for r in page_lines("x", p):
            t = r["t"]
            if not re.search(r"ENCOUNTERS\s*[({]\s*LEVELS", t.replace(" ", " ")): continue
            k = key(t)
            env = next((e for e in ENV_ORDER if k.startswith(key(e)) or k.startswith(key(e).replace("d", "o"))), None)
            if env is None and k.startswith("unoerdark"): env = "Underdark"
            if env is None: raise SystemExit(f"encounter table with unknown environment: {t!r} p{p}")
            lv = re.search(r"LEVELS?\s*([\dlI\]]+)\s*[-–]\s*([\dlI\]]+)", t.replace("l]", "17"))
            a, b = (x.replace("l", "1").replace("I", "1").replace("]", "1") for x in lv.groups())
            hdr, rows = walk_roll("x", p, t, maxpages=3)
            out[env].append(dict(name=f"{env} Encounters (Levels {a}-{b})", columns=["d100", "Encounter"], rows=rows, page=p))
    return out

def tool_dc_tables():
    """The 26 'Activity || DC' tables of the tool descriptions, in page order."""
    out = []
    for p in range(80, 87):
        L = page_lines("x", p)
        for i, r in enumerate(L):
            if len(r["cells"]) == 2 and key(r["cells"][0][1]) == "activity" and key(r["cells"][1][1]) == "dc":
                hdr, rows = walk_grid("x", p, None, i0=i - 1)
                rows = [[c[0][:1].upper() + c[0][1:], c[1]] for c in rows]
                out.append(dict(columns=["Activity", "DC"], rows=rows, page=p))
    return out

def build(spec):
    b, kind, page, title, o = spec
    o = dict(o); name = o.pop("name"); header = o.pop("header", None)
    if kind == R:
        hdr, rows = walk_roll(b, page, title, **{k: v for k, v in o.items() if k in ("die", "maxpages", "nth")})
    elif kind == C:
        hdr, rows = walk_check(b, page, title, header=header, **{k: v for k, v in o.items() if k in ("maxpages", "nth", "skip")})
    else:
        if "||" in title:  # a header line given directly: start on the line before it
            i = next(i for i, r in enumerate(page_lines(b, page)) if key(r["t"]) == key(title))
            hdr, rows = walk_grid(b, page, None, i0=i - 1)
        else:
            hdr, rows = walk_grid(b, page, title, nth=o.get("nth", 0))
    cols = header or hdr
    if len(cols) == 1 and re.match(r"\d*[dD]\s?\d+ ", cols[0]): cols = cols[0].split(" ", 1)
    width = max(len(r) for r in rows)
    if len(cols) != width: raise SystemExit(f"{name}: {len(cols)} columns {cols} but rows have {width}")
    return dict(name=name, columns=cols, rows=rows)

# ---------------------------------------------------------------- magic item tables (XGtE p141-146)
MIT_TYPES = r"(Armor|Wondrous item|Weapon|Potion|Scroll|Staff|Wand|Rod|Ring)"
MIT_NAMEFIX = [(r"\s+,", ","), (r"\+\s?[lI]\b", "+1"), (r"\+ (\d)", r"+\1"), (r"Peria pt", "Periapt"), (r"\bloun\b", "Ioun"),
               (r"\bof(?=[a-z])", "of "), (r"Pot ion", "Potion"), (r"Wou nd", "Wound"), (r"wou nd", "wound"), (r"Mant le", "Mantle"),
               (r"flyi ng", "flying"), (r"ai r\b", "air"), (r"Demon arm or", "Demon armor"), (r"\bOath bow\b", "Oathbow"),
               (r"ofValhalla", "of Valhalla"), (r"Cast-of f\b", "Cast-off")]
# Major Items, Very Rare (end) and Major Items, Legendary on XGtE PDF p146: the OCR text layer is unreadable there,
# so these rows are transcribed from the page image (raw/_img/xgte-146.png).
MIT_P146_VERY_RARE = [("Shield, +3", "Armor", "No"), ("Spellguard shield", "Armor", "Yes"), ("Staff of fire", "Staff", "Yes (druid, sorcerer, warlock, or wizard)"),
    ("Staff of frost", "Staff", "Yes (druid, sorcerer, warlock, or wizard)"), ("Staff of power", "Staff", "Yes (sorcerer, warlock, or wizard)"),
    ("Staff of striking", "Staff", "Yes"), ("Staff of thunder and lightning", "Staff", "Yes"), ("Sword of sharpness", "Weapon", "Yes"),
    ("Tome of clear thought", "Wondrous item", "No"), ("Tome of leadership and influence", "Wondrous item", "No"),
    ("Tome of understanding", "Wondrous item", "No"), ("Wand of polymorph", "Wand", "Yes (spellcaster)"),
    ("Wand of the war mage, +3", "Wand", "Yes (spellcaster)"), ("Weapon, +3", "Weapon", "No")]
MIT_P146_LEGENDARY = [("Apparatus of Kwalish", "Wondrous item", "No"), ("Armor of invulnerability", "Armor", "Yes"), ("Armor, +3", "Armor", "No"),
    ("Belt of cloud giant strength", "Wondrous item", "Yes"), ("Belt of storm giant strength", "Wondrous item", "Yes"),
    ("Cloak of invisibility", "Wondrous item", "Yes"), ("Crystal ball (legendary)", "Wondrous item", "Yes"), ("Cubic gate", "Wondrous item", "No"),
    ("Deck of many things", "Wondrous item", "No"), ("Defender", "Weapon", "Yes"), ("Efreeti chain", "Armor", "Yes"),
    ("Hammer of thunderbolts", "Weapon", "Yes (Giant's Bane)"), ("Holy avenger", "Weapon", "Yes (paladin)"), ("Horn of Valhalla (iron)", "Wondrous item", "No"),
    ("Instrument of the bards (Ollamh harp)", "Wondrous item", "Yes (bard)"), ("Ioun stone (greater absorption)", "Wondrous item", "Yes"),
    ("Ioun stone (mastery)", "Wondrous item", "Yes"), ("Ioun stone (regeneration)", "Wondrous item", "Yes"), ("Iron flask", "Wondrous item", "No"),
    ("Luck blade", "Weapon", "Yes"), ("Plate armor of etherealness", "Armor", "Yes"), ("Ring of air elemental command", "Ring", "Yes"),
    ("Ring of djinni summoning", "Ring", "Yes"), ("Ring of earth elemental command", "Ring", "Yes"), ("Ring of fire elemental command", "Ring", "Yes"),
    ("Ring of invisibility", "Ring", "Yes"), ("Ring of spell turning", "Ring", "Yes"), ("Ring of three wishes", "Ring", "No"),
    ("Ring of water elemental command", "Ring", "Yes"), ("Robe of the archmagi", "Wondrous item", "Yes (sorcerer, warlock, or wizard)"),
    ("Rod of lordly might", "Rod", "Yes"), ("Rod of resurrection", "Rod", "Yes (cleric, druid, or paladin)"), ("Scarab of protection", "Wondrous item", "Yes"),
    ("Sphere of annihilation", "Wondrous item", "No"), ("Staff of the magi", "Staff", "Yes (sorcerer, warlock, or wizard)"),
    ("Sword of answering", "Weapon", "Yes (creature of same alignment as sword)"), ("Talisman of pure good", "Wondrous item", "Yes (creature of good alignment)"),
    ("Talisman of the sphere", "Wondrous item", "Yes"), ("Talisman of ultimate evil", "Wondrous item", "Yes (creature of evil alignment)"),
    ("Tome of the stilled tongue", "Wondrous item", "Yes (wizard)"), ("Vorpal sword", "Weapon", "Yes"), ("Well of many worlds", "Wondrous item", "No")]
MIT_GROUPS = [("Minor Items, Common", 141), ("Minor Items, Uncommon", 142), ("Minor Items, Rare", 142), ("Minor Items, Very Rare", 142),
              ("Minor Items, Legendary", 143), ("Major Items, Uncommon", 143), ("Major Items, Rare", 143), ("Major Items, Very Rare", 145),
              ("Major Items, Legendary", 146)]

# ---------------------------------------------------------------- character names (XGtE App B, p176-193)
NAME_TABLES = ["Dragonborn, Female", "Dragonborn, Male", "Dragonborn, Clan", "Dwarf, Female", "Dwarf, Male", "Dwarf, Clan",
    "Elf, Child", "Elf, Female Adult", "Elf, Male Adult", "Elf, Family", "Gnome, Female", "Gnome, Male", "Gnome, Clan",
    "Halfling, Female", "Halfling, Male", "Halfling, Family", "Half-Orc, Female", "Half-Orc, Male",
    "Tiefling, Female", "Tiefling, Male", "Tiefling, Virtue",
    "Arabic, Female", "Arabic, Male", "Celtic, Female", "Celtic, Male", "Chinese, Female", "Chinese, Male",
    "Egyptian, Female", "Egyptian, Male", "English, Female", "English, Male", "French, Female", "French, Male",
    "German, Female", "German, Male", "Greek, Female", "Greek, Male", "Indian, Female", "Indian, Male",
    "Japanese, Female", "Japanese, Male", "Mesoamerican, Female", "Mesoamerican, Male",
    "Niger-Congo, Female", "Niger-Congo, Male", "Norse, Female", "Norse, Male", "Polynesian, Female", "Polynesian, Male",
    "Roman, Female", "Roman, Male", "Slavic, Female", "Slavic, Male", "Spanish, Female", "Spanish, Male"]
# Names the text layer misreads, each checked on a zoomed page image (table, roll -> printed name).
NAME_FIX = {("Dragonborn, Male", "07-08"): "Balasar", ("Elf, Female Adult", "97-98"): "Valna",
    ("Elf, Male Adult", "23-24"): "Carric", ("Elf, Family", "63-64"): "Naïlo", ("Gnome, Male", "13-14"): "Brocc",
    ("Gnome, Male", "33-34"): "Fablen", ("Gnome, Male", "51-52"): "Jabble", ("Halfling, Female", "77-78"): "Saral",
    ("Halfling, Male", "59-60"): "Merric", ("Halfling, Family", "79-80"): "Tenpenny", ("Half-Orc, Male", "13-14"): "Dren",
    ("Tiefling, Male", "19-20"): "Caim", ("Arabic, Female", "25-26"): "Gamila", ("French, Female", "11-12"): "Amée",
    ("German, Male", "49-50"): "Karll", ("Greek, Female", "73-74"): "Klytië", ("Japanese, Female", "13-14"): "Bunko",
    ("Mesoamerican, Female", "85-86"): "Tlaco", ("Mesoamerican, Female", "91-92"): "Tlalli",
    ("Mesoamerican, Male", "17-18"): "Cuauhtémoc", ("Mesoamerican, Male", "49-50"): "Mazatl",
    ("Mesoamerican, Male", "99-00"): "Yaotl", ("Norse, Male", "45-46"): "Frode", ("Polynesian, Male", "43-44"): "Hû'eu",
    ("Spanish, Male", "35-36"): "Ettor", ("Spanish, Male", "79-80"): "Porico"}

def _name_clean(s):
    """Repair the text layer's habits in name cells: split words, l/) for I/J, I for l inside a word, 1 for l."""
    s = re.sub(r"\s*[)/]$", "", s.strip()).replace(" ", "").replace(".", "").replace("1", "l")
    if s[:1] == "l": s = "I" + s[1:]
    if s[:1] in ")j": s = "J" + s[1:]
    s = re.sub(r"Iii$", "lli", s)
    return re.sub(r"(?<=[a-z])I", "l", s)

def character_name_tables():
    """XGtE App B: 55 d100 name tables in four narrow columns per page (p176-193). Rows are read from the word layer
    (range token at the column's left edge, name to its right); a table starts at '01-02' and must cover 01..00 in
    50 two-number rows. Tables come in reading order and are named by NAME_TABLES (headings checked by hand)."""
    rng = re.compile(r"^([0-9lIO](?:\s?[0-9lIO])?)\s?-\s?([0-9lIO]{1,2})\s*(.*)$")
    num = lambda s: int(s.replace(" ", "").replace("l", "1").replace("I", "1").replace("O", "0"))
    items = []
    for pno in range(176, 194):
        ws = [w for w in doc("x")[pno - 1].get_text("words") if 60 < w[1] < 745]
        xs = sorted(w[0] for w in ws if re.match(r"^[0-9l]{1,2}-", w[4]) or w[4] in ("dlOO", "dl"))
        cols = []
        for x in xs:
            if cols and x - cols[-1][-1] <= 40: cols[-1].append(x)
            else: cols.append([x])
        starts = [min(c) for c in cols if len(c) >= 3]
        def colof(x): return max([i for i, s in enumerate(starts) if x >= s - 8] or [0])
        bycol = collections.defaultdict(list)
        for w in ws: bycol[colof(w[0])].append(w)
        for c, cw in sorted(bycol.items()):
            cw.sort(key=lambda w: (w[1], w[0])); lines = []
            for w in cw:
                if lines and abs(w[1] - lines[-1][0]) < 5: lines[-1][1].append(w)
                else: lines.append([w[1], [w]])
            for y, lw in lines:
                m = rng.match(" ".join(w[4] for w in sorted(lw, key=lambda w: w[0])))
                if m: items.append((pno, c, y, num(m.group(1)), num(m.group(2)), m.group(3)))
    items.sort(key=lambda i: (i[0], i[1], i[2])); tabs = []
    for pno, c, y, lo, hi, name in items:
        if lo == 1: tabs.append([])
        tabs[-1].append([f"{lo:02d}-{hi % 100:02d}", _name_clean(name)])
    if len(tabs) != len(NAME_TABLES): raise SystemExit(f"character names: {len(tabs)} tables, expected {len(NAME_TABLES)}")
    out, used = [], set()
    for tn, rows in zip(NAME_TABLES, tabs):
        if [r[0] for r in rows] != [f"{i:02d}-{(i + 1) % 100:02d}" for i in range(1, 100, 2)]:
            raise SystemExit(f"character names: {tn} rolls do not run 01-02..99-00")
        for r in rows:
            if (tn, r[0]) in NAME_FIX: r[1] = NAME_FIX[(tn, r[0])]; used.add((tn, r[0]))
            if not re.fullmatch(r"[A-Z][a-zïëéû]*([-'][A-Za-z][a-z]*)*|Kana'I", r[1]):
                raise SystemExit(f"character names: odd name {r[1]!r} in {tn} {r[0]}")
        out.append(dict(name=tn, columns=["d100", "Name"], rows=rows))
    if used != set(NAME_FIX): raise SystemExit(f"character names: unused fixes {set(NAME_FIX) - used}")
    return out

def magic_item_tables():
    """XGtE p141-146 'Minor/Major Items, <rarity>' lists (Item, Type, Attune?). p141-145 are read from the text layer
    (a row is 'name || type || attune'; a line without a type continues the name, or the Attune? cell when it sits in
    that column); p146 is hand-transcribed above."""
    heads = {key(n): n for n, _ in MIT_GROUPS}
    out = collections.OrderedDict((n, []) for n, _ in MIT_GROUPS)
    cur = None
    for p in range(141, 146):
        for r in page_lines("x", p):
            k = key(r["t"])
            if k in heads: cur = heads[k]; col_x = None; continue
            if cur is None or is_footer(r["t"]) or k == key("Item || Type || Attune?"): continue
            if k.startswith("recharging") or r["sz"] < 7.5: continue
            if p == 145 and r["c"] == 0: continue  # sidebar column
            if p == 141 and r["c"] == 0: continue  # item descriptions
            flat = re.sub(r"\s*\|\|\s*", " ", r["t"]).strip()
            m = re.match(r"^(.*?)\s+" + MIT_TYPES + r"\s+(Yes.*|No)$", flat.replace("Wond rous", "Wondrous").replace("Wo ndrous", "Wondrous"))
            if m:
                out[cur].append([m.group(1), m.group(2), m.group(3)]); col_x = r["x"]; continue
            if not out[cur]: raise SystemExit(f"magic item tables: stray line {r['t']!r} p{p}")
            if r["x"] - (col_x or r["x"]) > 120: out[cur][-1][2] += " " + flat
            else: out[cur][-1][0] += " " + flat
    out["Major Items, Very Rare"] += [list(t) for t in MIT_P146_VERY_RARE]
    out["Major Items, Legendary"] += [list(t) for t in MIT_P146_LEGENDARY]
    tabs = []
    for n, rows in out.items():
        for row in rows:
            for a, b in MIT_NAMEFIX: row[0] = re.sub(a, b, row[0])
            row[0] = re.sub(r"(\w)- (\w)", r"\1\2", row[0]).strip()
            row[2] = re.sub(r"(\w)- (\w)", r"\1\2", row[2]).strip()
        tabs.append(dict(name=n, columns=["Item", "Type", "Attune?"], rows=rows))
    return tabs

TABLE_TEXT_FIX = [  # exact OCR slips inside auto tables, each confirmed on the page image
    ("Loot Value", r"^S0$|^So$|^so$", "50"), ("Loot Value", r"^1 ?S$|^lS$", "15"),
]

def main():
    S = load_summaries(UNIT)
    entries, problems = [], []
    tools = tool_dc_tables()
    tool_ids = [k for k in S if k.startswith("xgte-tool-") and k not in ("xgte-tool-proficiencies", "xgte-tool-descriptions")]
    if len(tools) != len(tool_ids): raise SystemExit(f"{len(tools)} tool DC tables for {len(tool_ids)} tool entries")
    enc = encounter_tables()
    for eid, e in S.items():
        tables = [dict(t) for t in e.get("tables", [])]
        for t in tables:
            miss = check_numbers(e["book"], [e["page"], e["page"] + 1, e["page"] + 2], t)
            if miss and (eid, t["name"]) not in IMAGE_VERIFIED: problems.append(f"{eid}: hand table {t['name']!r} numbers not in OCR text: {sorted(set(miss))}")
        for spec in SPECS.get(eid, []): tables.append(build(spec))
        if eid == "xgte-magic-item-tables": tables += magic_item_tables()
        if eid == "xgte-character-names": tables += character_name_tables()
        if eid in tool_ids:
            t = tools[tool_ids.index(eid)]
            if abs(t["page"] - e["page"]) > 1: problems.append(f"{eid}: DC table on p{t['page']} far from entry p{e['page']}")
            tables.append(dict(name=e["title"], columns=t["columns"], rows=t["rows"]))
        for t in tables:
            for tn, pat, rep in TABLE_TEXT_FIX:
                if t["name"] == tn: t["rows"] = [[re.sub(pat, rep, c) for c in r] for r in t["rows"]]
            for (fid, tn, ri, ci), v in CELL_FIX.items():
                if fid == eid and tn == t["name"] and ri is not None:
                    while len(t["rows"][ri]) <= ci: t["rows"][ri].append("")
                    if t["rows"][ri][ci] == "": t["rows"][ri][ci] = v
        # heading check: the title must occur on the entry's page or the one after
        near = key(" ".join(page_text(e["book"], p) for p in (e["page"], e["page"] + 1)))
        if key(e["title"]) not in near and key(HEADING_OCR.get(eid, "-")) not in near:
            problems.append(f"{eid}: title {e['title']!r} not found on p{e['page']}-{e['page'] + 1}")
        entries.append(dict(id=eid, title=e["title"], tags=e["tags"], text=e["text"], tables=tables,
                            source=dict(book=BOOK[e["book"]], page=e["page"]), also=[]))
    for env in ENV_ORDER:
        first = min(t["page"] for t in enc[env])
        tabs = [{k: v for k, v in t.items() if k != "page"} for t in enc[env]]
        tiers = ", ".join(t["name"].split("(")[1].rstrip(")") for t in tabs)
        entries.append(dict(id=f"xgte-{env.lower()}-encounters", title=f"{env} Encounters", tags=["random-encounters", "environment", env.lower()],
                            text=f"Random encounter tables for {env.lower()} environments, one d100 table per level band ({tiers}). Bold names in the book refer to Monster Manual stat blocks. See Random Encounters: A World of Possibilities for how to use them.",
                            tables=tabs, source=dict(book=BOOK["x"], page=first), also=[]))
    expected = [e["title"] for e in entries] + NOT_DONE
    for p in problems: print("PROBLEM:", p)
    write_unit("rules", UNIT, [BOOK["x"], BOOK["t"]], expected, entries)
    return entries, problems

# Hand tables whose numbers the OCR text lacks but which were read off the page image.
IMAGE_VERIFIED = {("xgte-designing-simple-traps", "Damage Severity by Level"), ("tce-puzzle-handouts", "Puzzle Handouts")}
# Headings the OCR garbles; the check looks for the garbled form instead.
HEADING_OCR = {"xgte-this-is-your-life": "THrs Is YouR LIFE"}

# Names from the two tables of contents (and section headings) that belong to this unit but have no entry; see the notes.
# Tasha chapter 1's option sections (Optional Class Features, Artificer Infusions, Maneuver Options,
# Battle Master Builds, Beast Master Companions, Eldritch Invocation Options) are covered option by option
# in data/rules/rules-class-options.json, so they are not expected here.
NOT_DONE: list[str] = []

if __name__ == "__main__":
    main()
