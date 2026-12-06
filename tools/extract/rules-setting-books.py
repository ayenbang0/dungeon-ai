"""Builds data/rules/rules-setting-books.json (rules sections: mechanics, options, tables, procedures) for the
setting books SCAG, EEPC, Volo's, MToF, GGtR, WGtE, The Tortle Package and Ancestral Weapons, plus the Chult
wilderness rules of Tomb of Annihilation (weather, travel, navigation, dehydration, diseases, App B encounter tables).

Entries are authored in tools/extract/summaries/rules-setting-books.json ("sections": own-words condensed text,
tables copied exactly and checked against the page text / page images; page numbers are 1-based PDF pages).

`expected` is built independently of the entries:
  * summaries["expected"][book]["names"]: rules-type section names taken from each book's own contents page /
    heading list (sidebars included), with a qualifier in parentheses where the same name occurs in several books;
  * Ancestral Weapons upgrade names are parsed here straight from the book's Upgrade List (PDF pp.8-9) in
    raw/ancestral-weapons-final-v1-2/pages.jsonl; a name repeated in a later tier list gets " [Tier N]";
    upgrades described in the book but missing from that list are added from AW_DESCRIBED_NOT_LISTED.
The ToA App B wilderness encounter tables are read from the PDF by toa_wilderness_tables() (see there).
Re-running reproduces the same output."""
import os, re, sys
import pymupdf
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit, pages, ROOT

UNIT = "rules-setting-books"
CATEGORY = "rules"
BOOKS = ["sword-coast-adventurer-s-guide", "elemental-evil-player-s-companion", "volo-s-guide-to-monsters",
         "mordenkainen-s-tome-of-foes", "guildmasters-guide-to-ravnica", "wayfinders-guide-to-eberron",
         "the-tortle-package", "ancestral-weapons-final-v1-2", "tomb-of-annihilation"]

def aw_upgrade_list():
    """Upgrade names from the Ancestral Weapons 'Upgrade List' (Chapter 2 summary, PDF pp.8-9)."""
    names, seen, tier, started = [], set(), 0, False
    for p in pages("ancestral-weapons-final-v1-2"):
        if p["page"] not in (8, 9):
            continue
        mid = p["width"] / 2
        blocks = sorted(p["blocks"], key=lambda b: ((b["bbox"][0] + b["bbox"][2]) / 2 > mid, b["bbox"][1]))
        for b in blocks:
            t = b["text"].strip()
            if t == "Upgrade Descriptions":
                return names
            m = re.match(r"Tier (\d):", t)
            if m and round(b["size"]) == 14:
                tier, started = int(m.group(1)), True
                continue
            if not started or round(b["size"]) != 9 or "Bookmania" not in b["font"]:
                continue
            for line in t.split("\n"):
                n = re.sub(r"\(\s*", " (", line.strip().replace("’", "'"))
                n = re.sub(r"\s+", " ", n).strip()
                if not n or n.isdigit() or n == "ANCESTRAL WEAPONS":
                    continue
                key = n.lower()
                names.append(n if key not in seen else f"{n} [Tier {tier}]")
                seen.add(key)
    return names

# Upgrades that have a description in the book's "Upgrade Descriptions" chapter but are missing from its
# Upgrade List (checked against the page images): Vicious (level 2) is described under Tier 4 (PDF p.18).
AW_DESCRIBED_NOT_LISTED = ["Vicious (level 2)"]

# ---- Tomb of Annihilation, App B "Wilderness Encounters" (PDF pp.195-196) ----
# One grid: encounter name, then a d100 range (or a dash) for each of nine terrain columns. It is read from the PDF's
# word layer: column centres come from the header words, each number goes to the nearest centre, and a line with no
# numbers continues the previous name when that ends in "," or "and" (two-line names). Every column must cover 01-00
# exactly once. Each column becomes its own d100 table. Checked cell by cell against the page images.
TOA_PDF = "sources/Campaigns/D&D 5E - Tomb of Annihilation.pdf"
TOA_TERRAINS = ["Beach", "Jungle (No Undead)", "Jungle (Lesser Undead)", "Jungle (Greater Undead)", "Mountains",
                "Rivers", "Ruins", "Swamp", "Wasteland"]
# Names the text layer garbles, as printed on the page images.
TOA_NAME_FIX = {"Eblls": "Eblis", "Dinosaurs, veloclraptor": "Dinosaurs, velociraptor", "Gira I Ions": "Girallons",
                "Statue of U btao": "Statue of Ubtao", "Fire newts": "Firenewts"}

def toa_wilderness_tables():
    doc = pymupdf.open(os.path.join(ROOT, TOA_PDF))
    digits = str.maketrans("OoSsIl", "005511")
    rows = []
    for pno in (195, 196):
        ws = doc[pno - 1].get_text("words")
        cx = []
        for w in sorted((w for w in ws if 72 < w[1] < 82 and w[4] != "Encounter"), key=lambda w: w[0]):
            c = (w[0] + w[2]) / 2
            if cx and c - cx[-1] < 15: cx[-1] = (cx[-1] + c) / 2
            else: cx.append(c)
        if len(cx) != 9: raise SystemExit(f"ToA p{pno}: {len(cx)} terrain columns")
        namex = cx[0] - 25
        lines = []
        for w in sorted((w for w in ws if 84 < w[1] < 735), key=lambda w: (w[1], w[0])):
            if lines and abs(w[1] - lines[-1][0]) < 4: lines[-1][1].append(w)
            else: lines.append([w[1], [w]])
        for _, lw in lines:
            lw.sort(key=lambda w: w[0])
            name = " ".join(w[4] for w in lw if w[2] < namex)
            cells = [""] * 9
            for w in lw:
                if w[0] >= namex:
                    cells[min(range(9), key=lambda i: abs((w[0] + w[2]) / 2 - cx[i]))] += w[4].translate(digits)
            if not any(cells) and rows and re.search(r"(,| and)$", rows[-1][0]): rows[-1][0] += " " + name
            else: rows.append([name, cells])
    tables = []
    for i, terrain in enumerate(TOA_TERRAINS):
        out, cover = [], []
        for name, cells in rows:
            v = cells[i]
            if not v: continue
            m = re.fullmatch(r"(\d\d)(?:-(\d\d))?", v)
            if not m: raise SystemExit(f"ToA {terrain}: bad cell {v!r} for {name}")
            lo, hi = int(m.group(1)) or 100, int(m.group(2) or m.group(1)) or 100
            cover += range(lo, hi + 1)
            out.append((lo, v, TOA_NAME_FIX.get(name, name)))
        if sorted(cover) != list(range(1, 101)): raise SystemExit(f"ToA {terrain}: rolls do not cover 01-00 once")
        tables.append({"name": f"Wilderness Encounters: {terrain}", "columns": ["d100", "Encounter"],
                       "rows": [[v, n] for _, v, n in sorted(out)]})
    used = {TOA_NAME_FIX.get(n, n) for n, _ in rows}
    if not set(TOA_NAME_FIX.values()) <= used: raise SystemExit("ToA: unused name fix")
    return tables

def main():
    data = load_summaries(UNIT)
    entries = [{
        "id": s["id"], "title": s["title"], "tags": s["tags"], "text": s["text"], "tables": s.get("tables", []),
        "source": {"book": s["book"], "page": s["page"]}, "also": s.get("also", []),
    } for s in data["sections"]]
    for e in entries:
        if e["id"] == "toa-wilderness-encounters": e["tables"] = e["tables"] + toa_wilderness_tables()
    ids = [e["id"] for e in entries]
    dup = {i for i in ids if ids.count(i) > 1}
    if dup:
        raise SystemExit(f"duplicate ids: {sorted(dup)}")
    expected = []
    for book, ex in data["expected"].items():
        assert book in BOOKS, book
        expected.extend(ex["names"])
    expected.extend(aw_upgrade_list())
    expected.extend(n for n in AW_DESCRIBED_NOT_LISTED if n not in expected)
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)

if __name__ == "__main__":
    main()
