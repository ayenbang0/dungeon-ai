"""Extractor for unit rules-class-options (category rules): class options that are picked from lists.

Contents (one RuleSection per option):
  * Eldritch Invocations: PHB PDF p111-112 (32), XGtE PDF p57-58 (14), Tasha PDF p71-72 (8);
  * Metamagic options: PHB PDF p103 (8), Tasha PDF p67 (2);
  * Tasha fighting style options (PDF p42-43, also p53-54 paladin and p58 ranger) and maneuver options (p43);
  * Tasha optional class features for every class (PDF p25-77), the Pact of the Talisman (p71) and the Beast
    Master's Primal Companion (p62);
  * the 16 artificer infusions (Tasha PDF p21-24).
PHB Battle Master maneuvers and PHB fighting styles are NOT repeated here: they already live in the subclass /
class feature texts (data/subclasses/subclasses-phb.json, data/classes/*.json).

Own-words text, tags and hand tables live in summaries/rules-class-options.json keyed by entry id
({title, book p|x|t, page, tags, text, tables?, also?}). Prerequisites and sorcery-point costs have no schema
field, so they open the text ("Prerequisite: ...", "Cost: ...").

Checks made on every run (any failure stops the run, nothing is written):
  1. title: the title (without a trailing "(Class)" qualifier) occurs, OCR-tolerantly, in the text of its page;
  2. numbers: every digit run in the entry text and tables occurs in the OCR text of its page, the next page, or an
     `also` page (OCR repairs: l/I -> 1 and O -> 0 inside dice, digits split by one space joined);
  3. coverage (the `expected` list): on every page in PAGES, each heading-size line (font size in the page's range,
     mostly capitals) must be part of the title of an entry placed on that page, unless it is listed in IGNORE
     (headings of other content on the same page: subclass features, umbrella headings, footers). So a heading the
     book lists but this unit lacks fails the run. `expected` = the titles whose headings were found this way.
Spell names in the spell-list tables are also looked up in data/spells (warning only; another unit's data).
Run: python3 tools/extract/rules-class-options.py
"""
import glob, json, os, re, sys
import pymupdf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import write_unit, load_summaries, ROOT

UNIT = "rules-class-options"
BOOK = {"p": "player-s-handbook", "x": "xanathar-s-guide-to-everything", "t": "tasha-s-cauldron-of-everything"}
PDF = {"p": "sources/Manuals/D&D 5E - Player's Handbook.pdf",
       "x": "sources/Manuals/D&D 5E - Xanathar's Guide to Everything.pdf",
       "t": "sources/Manuals/D&D 5E - Tasha’s Cauldron of Everything.pdf"}

# Heading font-size range per (book, PDF page) for the coverage check.
PAGES = {
    ("p", 103): (8.0, 9.0), ("p", 111): (8.0, 9.0), ("p", 112): (8.0, 9.0),
    ("x", 57): (8.8, 9.6), ("x", 58): (8.8, 9.6),
    ("t", 21): (9.0, 9.5), ("t", 22): (9.0, 9.5), ("t", 23): (9.0, 9.5), ("t", 24): (9.0, 9.5),
    ("t", 25): (9.5, 10.0), ("t", 28): (9.5, 10.0), ("t", 29): (9.5, 10.0), ("t", 31): (9.5, 10.0),
    ("t", 32): (9.5, 10.0), ("t", 36): (9.5, 10.0), ("t", 37): (9.5, 10.0),
    ("t", 42): (9.0, 10.0), ("t", 43): (9.0, 10.0), ("t", 49): (9.0, 10.0), ("t", 50): (9.5, 10.0),
    ("t", 53): (9.0, 10.0), ("t", 54): (9.0, 10.0), ("t", 57): (9.5, 10.0), ("t", 58): (9.0, 10.0),
    ("t", 62): (9.0, 9.5), ("t", 63): (9.5, 10.0), ("t", 66): (9.5, 10.0), ("t", 67): (9.0, 10.0),
    ("t", 71): (9.5, 11.5), ("t", 72): (11.0, 11.5), ("t", 76): (9.5, 10.0), ("t", 77): (9.5, 10.0),
}
# Heading keys on those pages that belong to other content (with the reason), so they are not options.
IGNORE = {
    ("p", 103): ["dragonancestor", "draconic", "resilience", "elementalaffinity"],      # Draconic Bloodline features
    ("p", 111): ["greatolo", "one", "expanoeo", "expandedspelllist", "thought", "shield",  # Great Old One table/features
                 "awakenedmind", "entropicward", "createthrall", "spells"],
    ("x", 57): ["accursedspecter", "armorofhexes", "masterofhexes"],                      # Hexblade features
    ("t", 21): ["extraattack", "arcanejolt", "improveddefender"],                          # Battle Smith features
    ("t", 25): ["pathofthebeast"], ("t", 29): ["collegeofcreation"], ("t", 32): ["orderdomain"],
    ("t", 37): ["circleofspores"], ("t", 42): ["fightingstyleoptions"],                    # umbrella heading
    ("t", 43): ["psiwarrior"], ("t", 50): ["wayofmercy"], ("t", 53): ["fightingstyleoptions"],
    ("t", 54): ["oathofglory", "tenetsofglory", "oathspells"], ("t", 58): ["fightingstyleoptions"],
    ("t", 57): ["canny1stlevel", "roving6thlevel", "tireless10thlevel"],                  # parts of Deft Explorer
    ("t", 63): ["phantom"], ("t", 67): ["metamagicoptions", "aberrantmind"], ("t", 71): ["pactboonoption"],
    ("t", 77): ["bladesinging"],
}
# Headings whose OCR text differs from the title (checked against the page images raw/_img/clsw-*.png).
HEADING_OCR = {"Quick Toss": "qu1cktoss", "Quickened Healing": "uickenedhealing"}


def key(s): return re.sub(r"[^a-z0-9]", "", s.lower())
def base(title): return re.sub(r"\s*\([A-Z][a-z]+\)$", "", title)

_docs = {}
def page(b, p):
    if b not in _docs: _docs[b] = pymupdf.open(os.path.join(ROOT, PDF[b]))
    return _docs[b][p - 1]

def page_text(b, p): return page(b, p).get_text()

def norm_numbers(t):
    """Digit runs of an OCR page text, after repairing dice (ld8, ldlO -> 1d8, 1d10) and digits split by a space."""
    t = re.sub(r"\](?=TH\b)", "7", t)                                         # "]TH LEVEL" = 7th (images)
    t = re.sub(r"\b[lI](?=d[\dlIO])", "1", t)
    t = re.sub(r"(?<=\dd)[\dlIO]+|(?<=\bd)[\dlIO]+", lambda m: m.group(0).replace("l", "1").replace("I", "1").replace("O", "0"), t)
    t = re.sub(r"(?<=[ (])[lI](?=\d)", "1", t)
    runs = set(re.findall(r"\d+", t)) | set(re.findall(r"\d+", re.sub(r"(\d) (\d)", r"\1\2", t)))
    return runs

def heading_lines(b, p, lo, hi):
    out = []
    for bl in page(b, p).get_text("dict")["blocks"]:
        for l in bl.get("lines", []):
            sp = [s for s in l["spans"] if s["text"].strip()]
            if not sp: continue
            t = "".join(s["text"] for s in sp).strip()
            # small-caps headings print their first letter in a bigger span ("Q" of Quick Toss): size of the rest
            sz = max([s["size"] for s in sp if len(s["text"].strip()) > 1] or [s["size"] for s in sp])
            letters = re.sub(r"[^A-Za-z]", "", t)
            if not (lo <= sz <= hi) or len(letters) < 3: continue
            if sum(c.isupper() for c in letters) / len(letters) < 0.6 and key(t) not in HEADING_OCR.values(): continue
            if re.match(r"^C ?H ?A ?P ?T ?E ?R", t): continue                       # running footer
            out.append(t)
    return out

def build():
    S = load_summaries(UNIT)
    errors, entries, on_page, found = [], [], {}, set()
    for eid, s in S.items():
        b, p = s["book"], s["page"]
        pages = [(b, p), (b, p + 1)] + [(a[0], a[1]) for a in s.get("also", [])]
        for pg in pages[:1] + pages[2:]:
            on_page.setdefault(pg, []).append(s["title"])
        # 1. title on its page
        tkey = HEADING_OCR.get(base(s["title"]), key(base(s["title"])))
        if tkey not in key(page_text(b, p)):
            errors.append(f"{eid}: title {s['title']!r} not on {b} p{p}")
        for a in s.get("also", []):
            if tkey not in key(page_text(a[0], a[1])):
                errors.append(f"{eid}: title not on also page {a}")
        # 2. numbers
        runs = set().union(*(norm_numbers(page_text(*pg)) for pg in pages))
        blob = s["text"] + " " + json.dumps([t["rows"] for t in s.get("tables", [])])
        blob = re.sub(r"\b(1st|2nd|3rd|\d+th)\b", lambda m: re.match(r"\d+", m.group(0)).group(0), blob)
        for n in re.findall(r"\d+", blob):
            if n not in runs:
                errors.append(f"{eid}: number {n} not on {pages}")
        e = {"id": eid, "title": s["title"], "tags": s["tags"], "text": s["text"],
             "tables": s.get("tables", []), "source": {"book": BOOK[b], "page": p}}
        if s.get("also"): e["also"] = [{"book": BOOK[a[0]], "page": a[1]} for a in s["also"]]
        if not re.fullmatch(r"[a-z0-9-]+", eid): errors.append(f"bad id {eid}")
        entries.append(e)
    # 2b. sorcery-point costs: the "spend N sorcery point(s)" after the option's heading in the page text
    for eid, s in S.items():
        if not eid.startswith("meta-"): continue
        flat = re.sub(r"\s+", " ", page_text(s["book"], s["page"]))
        words = base(s["title"]).upper().split()
        m = re.search(r"\s*".join(map(re.escape, words)) + r"(.{0,500}?)spend (\d+ ?|a number of )sorcery", flat)
        want = re.match(r"Cost: (\d+|sorcery points equal)", s["text"])
        got = m and m.group(2).strip()
        if not (m and want and (got == want.group(1) or (got == "a number of" and want.group(1) == "sorcery points equal"))):
            errors.append(f"{eid}: cost {want and want.group(1)!r} vs page {got!r}")
    # 3. coverage of the book's headings
    for (b, p), (lo, hi) in PAGES.items():
        titles = on_page.get((b, p), [])
        tkeys = [HEADING_OCR.get(base(t), key(base(t))) for t in titles]
        page_keys = key(" ".join(heading_lines(b, p, lo, hi)))
        for t, k in zip(titles, tkeys):
            # the title must be made of heading-size text on this page (split headings are joined in reading order;
            # PHB p111 is read in a scrambled order, so there each word only has to be a heading line itself)
            if k in page_keys or all(key(w) in page_keys for w in base(t).split()):
                found.add(t)
            else:
                errors.append(f"{t!r}: no heading on {b} p{p}")
        for h in heading_lines(b, p, lo, hi):
            hk = key(h)
            if hk in IGNORE.get((b, p), []) or any(hk in k for k in tkeys):
                continue
            errors.append(f"unclaimed heading on {b} p{p}: {h!r}")
    titles = [e["title"] for e in entries]
    if len(set(map(key, titles))) != len(titles): errors.append("duplicate titles")
    if errors:
        raise SystemExit("\n".join(errors))
    return entries, sorted(found)

def spell_names():
    names = set()
    for f in glob.glob(os.path.join(ROOT, "data", "spells", "*.json")):
        for e in json.load(open(f, encoding="utf-8")).get("entries", []):
            if e.get("name"): names.add(key(e["name"]))
    return names

def main():
    entries, expected = build()
    known = spell_names()
    for e in entries:
        for t in e["tables"]:
            if t["columns"][-1] not in ("Spells", "Spell"): continue
            for r in t["rows"]:
                for sp in r[-1].split(", "):
                    sp = re.sub(r"\s*(\(new\)|\(ritual\)|\[[a-z]+\])", "", sp)
                    if known and key(sp) not in known: print(f"warning: spell {sp!r} ({e['title']}) not in data/spells")
    write_unit("rules", UNIT, sorted(BOOK.values()), expected, entries)

if __name__ == "__main__":
    main()
