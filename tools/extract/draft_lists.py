"""Draft parser v2: clean-book class spell lists (XGTe/EEPC/Tasha/SCAG) -> review fragments."""
import sys, json, re
sys.path.insert(0, "C:/Users/welov/Desktop/Projects/games/dungeon-gm/tools/extract")
import common

LVLN = {"CANTRIP": 0, "1ST": 1, "2ND": 2, "3RD": 3, "4TH": 4, "5TH": 5,
        "6TH": 6, "7TH": 7, "8TH": 8, "9TH": 9}
CLASSES = ["BARD", "CLERIC", "DRUID", "PALADIN", "RANGER", "SORCERER",
           "WARLOCK", "WIZARD", "ARTIFICER"]
CLSRE = re.compile(r"^(?:additional\s+)?(bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)\s+spells?\b\s*(.*)$", re.I)
SCHOOLS = r"abjur|conj|divin|enchant|evoc|illus|necro|transm"

def norm(t):
    t = t.replace("\xad", "").replace("ﬁ", "fi").replace("ﬂ", "fl")
    t = re.sub(r"[{}]", lambda m: "(" if m.group(0) == "{" else ")", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t

def compact(t):
    return re.sub(r"[^a-z0-9()]", "", t.lower())

def header_test(line):
    """Return ('level', n) / ('suspect', None) / ('class', [names], tail) / None."""
    c = compact(line)
    if re.match(r"^(can|an)?trips?\(?[o0]level\)?$", c):
        return ("level", 0)
    m = re.match(r"^((?:1st|2nd|3rd|[4-9]th)level)$", c)
    if m:
        for k, v in LVLN.items():
            if k == m.group(1).upper():
                return ("level", v)
    if c in ("thlevel", "hlevel", "level", "]thlevel"):
        return ("suspect", None)
    ms = CLSRE.match(line.strip())
    if ms:
        return ("class", [ms.group(1).capitalize()], ms.group(2))
    ms2 = re.findall(r"(?i)\b(bard|cleric|druid|paladin|ranger|sorcerer|warlock|wizard|artificer)\s+spells?\b", line)
    if len(ms2) >= 2:
        return ("class", [m.capitalize() for m in ms2], "")
    return None


def clean_name(s):
    s = norm(s)
    s = re.sub(r"\(.*$", "", s).strip()
    s = s.replace("\u2019", "'").replace("\u2018", "'").replace("`", "'")
    s = s.strip(" '\"*\u2019,;:.!|-–—").strip()
    s = re.sub(r"\s+", " ", s)
    s = s.replace("Greenjlame", "Green-flame")
    return s

def entry_test(line):
    """Return name if line looks like a spell entry (with or without school)."""
    l = norm(line)
    m = re.match(r"^(.+?)\s*\((?:%s)[^)]*\)\s*[\*'\";,.\-!|]*$" % SCHOOLS, l, re.I)
    if m:
        return clean_name(m.group(1))
    if "(" in l or ")" in l:
        return None
    if len(l) > 42 or len(l) < 3:
        return None
    if not re.match(r"^[A-Za-z'’` /.-]+$", l):
        return None
    if len(l.split()) > 5:
        return None
    return clean_name(l)

def fragments(book, pages):
    pgmap = {p["page"]: p for p in common.pages(book)}
    frags = []
    for pg in pages:
        p = pgmap[pg]
        W = p["width"]
        cands = []
        for b in p["blocks"]:
            raw = [l for l in b["text"].split("\n")]
            lines = [norm(l) for l in raw if norm(l)]
            if not lines:
                continue
            ht = any(header_test(l) for l in lines)
            hits = sum(1 for l in lines
                       if header_test(l) or re.search(r"\(?(?:%s)" % SCHOOLS, l, re.I)
                       or entry_test(l))
            if ht or (hits * 2 >= len(lines) and len(lines) >= 2):
                x0, x1 = b["bbox"][0], b["bbox"][2]
                cands.append((x0, x1, round(b["bbox"][1]), round(b["bbox"][3]), b["size"], lines))
        if not cands:
            frags.append((pg, -1, "EMPTY", ""))
            continue
        starts = sorted(c[0] for c in cands if c[1] - c[0] < W * 0.45)
        bounds = []
        for s in starts:
            if not bounds or s - bounds[-1] > 40:
                bounds.append(s)
        if not bounds:
            bounds = [min(c[0] for c in cands)]
        streams = {}
        for (x0, x1, y0, y1, sz, lines) in cands:
            si = max([i for i, s in enumerate(bounds) if s <= x0 + 10] or [0])
            if (x1 - x0 > W * 0.50 and len(lines) > 4):
                si2 = min(si + 1, len(bounds) - 1)
                for i, l in enumerate(lines):
                    streams.setdefault(si if i % 2 == 0 else si2, []).append((y0, l))
            else:
                for l in lines:
                    streams.setdefault(si, []).append((y0, l))
        # join wrapped school fragments: line that is only "(...)" appends to prev
        for si in sorted(streams):
            joined = []
            for (y0, l) in streams[si]:
                if re.match(r"^\((?:%s)[^)]*\)[\*'\";,.\-!|]*$" % SCHOOLS, l, re.I) and joined:
                    joined[-1] = (joined[-1][0], joined[-1][1] + " " + l)
                else:
                    joined.append((y0, l))
            for (y0, l) in joined:
                frags.append((pg, si, "LINE", l))
    return frags

def parse_stream(frags):
    cls, lvl = None, None
    res = []
    for (pg, si, k, l) in frags:
        if k == "EMPTY":
            res.append((pg, si, "EMPTY", None, ""))
            continue
        h = header_test(l)
        if h and h[0] == "class":
            names, tail = h[1], h[2] if len(h) > 2 else ""
            if len(names) == 1:
                cls = names[0]
                res.append((pg, si, "CLASS", cls, l))
            else:
                for j, nm in enumerate(names):
                    res.append((pg, si + j, "CLASS", nm, l + " [part %d]" % j))
                cls = names[0]
            if tail:
                h2 = header_test(tail)
                if h2 and h2[0] == "level":
                    lvl = h2[1]
                    res.append((pg, si, "LEVEL", lvl, tail))
                else:
                    nm0 = entry_test(tail)
                    if nm0 and lvl is not None:
                        res.append((pg, si, "ENTRY", (cls, lvl, nm0), tail))
                    elif tail.strip():
                        res.append((pg, si, "RESIDUE", (cls, lvl), tail))
            continue
        if h and h[0] == "level":
            lvl = h[1]
            res.append((pg, si, "LEVEL", lvl, l))
            continue
        if h and h[0] == "suspect":
            res.append((pg, si, "SUSPECT", (cls, lvl), l))
            continue
        nm = entry_test(l)
        if nm and cls is not None and lvl is not None:
            res.append((pg, si, "ENTRY", (cls, lvl, nm), l))
        else:
            res.append((pg, si, "RESIDUE", (cls, lvl), l))
    return res

if __name__ == "__main__":
    jobs = {
        "xgte": ("xanathar-s-guide-to-everything", [148, 149, 150]),
        "eepc": ("elemental-evil-player-s-companion", [12, 13, 14]),
        "tasha-add": ("tasha-s-cauldron-of-everything", [28, 31, 36, 53, 58, 66, 71, 76]),
        "tasha-art": ("tasha-s-cauldron-of-everything", [13]),
        "scag": ("sword-coast-adventurer-s-guide", [143, 144, 145]),
    }
    for name, (book, pgs) in jobs.items():
        print("=" * 30, name, book, pgs)
        frags = fragments(book, pgs)
        parsed = parse_stream(frags)
        n_entry = sum(1 for r in parsed if r[2] == "ENTRY")
        n_res = sum(1 for r in parsed if r[2] == "RESIDUE")
        print("lines:%d entries:%d residue:%d" % (len(frags), n_entry, n_res))
        for r in parsed:
            if r[2] in ("CLASS", "LEVEL"):
                print("  p%d s%d %s %s :: %s" % (r[0], r[1], r[2], r[3], r[4][:60]))
        print("--- RESIDUE:")
        for r in parsed:
            if r[2] == "RESIDUE":
                print("  p%d s%d cls=%s lvl=%s :: %r" % (r[0], r[1], r[3][0], r[3][1], r[4][:100]))
