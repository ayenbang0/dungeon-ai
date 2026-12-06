"""Builds data/rules/rules-setting-books.json (rules sections: mechanics, options, tables, procedures) for the
setting books SCAG, EEPC, Volo's, MToF, GGtR, WGtE, The Tortle Package and Ancestral Weapons.

Entries are authored in tools/extract/summaries/rules-setting-books.json ("sections": own-words condensed text,
tables copied exactly and checked against the page text / page images; page numbers are 1-based PDF pages).

`expected` is built independently of the entries:
  * summaries["expected"][book]["names"]: rules-type section names taken from each book's own contents page /
    heading list (sidebars included), with a qualifier in parentheses where the same name occurs in several books;
  * Ancestral Weapons upgrade names are parsed here straight from the book's Upgrade List (PDF pp.8-9) in
    raw/ancestral-weapons-final-v1-2/pages.jsonl; a name repeated in a later tier list gets " [Tier N]";
    upgrades described in the book but missing from that list are added from AW_DESCRIBED_NOT_LISTED.
Re-running reproduces the same output."""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit, pages

UNIT = "rules-setting-books"
CATEGORY = "rules"
BOOKS = ["sword-coast-adventurer-s-guide", "elemental-evil-player-s-companion", "volo-s-guide-to-monsters",
         "mordenkainen-s-tome-of-foes", "guildmasters-guide-to-ravnica", "wayfinders-guide-to-eberron",
         "the-tortle-package", "ancestral-weapons-final-v1-2"]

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

def main():
    data = load_summaries(UNIT)
    entries = [{
        "id": s["id"], "title": s["title"], "tags": s["tags"], "text": s["text"], "tables": s.get("tables", []),
        "source": {"book": s["book"], "page": s["page"]}, "also": s.get("also", []),
    } for s in data["sections"]]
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
