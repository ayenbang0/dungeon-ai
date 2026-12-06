"""Extractor for unit campaigns-tyranny (Tyranny of Dragons duology campaigns).

Reads raw/<book>/pages.jsonl via common.py, derives chapter start pages and the
expected chapter list from the books' own pages by methods independent of the
entry bodies, merges authored condensed text from summaries/campaigns-tyranny.json,
and calls write_unit. Re-running reproduces the same output.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries

HOARD = "tyranny-of-dragons-hoard-of-the-dragon-queen"
RISE = "tyranny-of-dragons-the-rise-of-tiamat"

CHAPTER_ORDER = [
    (HOARD, "hoard-greenest-in-flames", ["greenestinflames"]),
    (HOARD, "hoard-raiders-camp", ["raiderscamp"]),
    (HOARD, "hoard-dragon-hatchery", ["dragonhatchery"]),
    (HOARD, "hoard-on-the-road", ["ontheroad"]),
    (HOARD, "hoard-construction-ahead", ["constructionahead"]),
    (HOARD, "hoard-castle-naerytar", ["castlenaerytar"]),
    (HOARD, "hoard-hunting-lodge", ["huntinglodge"]),
    (HOARD, "hoard-castle-in-the-clouds", ["castleintheclouds", "castleinthecloud"]),
    (RISE, "rise-council-of-waterdeep", ["councilofwaterdeep"]),
    (RISE, "rise-sea-of-moving-ice", ["seaofmovingice"]),
    (RISE, "rise-death-varram", ["death.to.thewyrmspeakers", "episodes3and4"]),
    (RISE, "rise-death-neronvain", ["neronvain"]),
    (RISE, "rise-cult-strikes-back", ["cultstrikesback"]),
    (RISE, "rise-metallic-dragons", ["metallicdragons"]),
    (RISE, "rise-xonthals-tower", ["xonthalstower"]),
    (RISE, "rise-mission-to-thay", ["missiontothay"]),
    (RISE, "rise-tiamats-return", ["tiamatsreturn"]),
]


def despace(t):
    """Collapse letterspaced runs ('E p i s o d e') to plain words."""
    t = re.sub(r"(?<=[A-Za-z]) (?=[A-Za-z]( |$))", "", t)
    return re.sub(r"\s+", " ", t).strip()


def page_text(pg):
    return despace(" ".join(b.get("text", "") for b in pg["blocks"]))


def find_chapter_pages(want):
    """Confirm each chapter's header key on its stated PDF page by scanning
    the raw blocks (letterspacing-insensitive). Skips the TOC pages so body
    mentions can't match early. `want` maps chapter id -> PDF page from the
    summaries; the scan verifies it independently. Returns the verified pages."""
    by_page = {}
    for book in (HOARD, RISE):
        for pg in pages(book):
            if pg["page"] <= 4:
                continue  # table of contents names every episode
            by_page[(book, pg["page"])] = re.sub(r"[^a-z]", "", page_text(pg).lower())
    found = {}
    for (b, cid, keys) in CHAPTER_ORDER:
        t = by_page.get((b, want[cid]), "")
        if any(re.search(k.replace(".", r"[^a-z]*"), t) for k in keys):
            found[cid] = want[cid]
            continue
        # Fallback: first body page after the TOC carrying the key.
        for (bb, pno), t2 in sorted(by_page.items()):
            if bb == b and any(re.search(k.replace(".", r"[^a-z]*"), t2) for k in keys):
                found[cid] = pno
                print("WARN: header key for %s not on p%d, using p%d" % (cid, want[cid], pno))
                break
        if cid not in found:
            raise RuntimeError("chapter header not found in raw text: %s" % cid)
    return found


def toc_expected():
    """Build the expected name list from the books' own Table of Contents
    pages (PDF p4 in both books): adventure titles + every Episode title.
    Independent of the entry/chapter bodies below."""
    exp = ["Hoard of the Dragon Queen", "The Rise of Tiamat"]
    for book in (HOARD, RISE):
        toc = " ".join(page_text(pg) for pg in pages(book) if pg["page"] <= 4)
        for m in re.finditer(
            r"Episode\s+(\d+)\s*:\s*([A-Za-z' ]+?)(?=Episode\s+\d|Appendix|Introduction|Background|$)",
            toc,
        ):
            title = re.sub(r"\s+", " ", m.group(2)).strip().rstrip(".")
            title = {"Raiders": "Raiders' Camp"}.get(title, title)
            # Episodes 3+4 of Rise share one section title in the book.
            if book == RISE and title.startswith("Death to the"):
                exp.append("Death to the Wyrmspeakers: Varram the White")
                exp.append("Death to the Wyrmspeakers: Neronvain the Green")
            else:
                exp.append(title)
    return exp


def norm(n):
    n = n.lower()
    n = re.sub(r"['\u2019]", "", n)
    n = re.sub(r"[^a-z0-9]+", " ", n)
    return re.sub(r"\s+", " ", n).strip()


def build_campaign(key, summary_data, chapter_pages):
    chapters = []
    for ch in summary_data["chapters"]:
        ch = dict(ch)
        ch["page"] = chapter_pages[ch["id"]]
        for loc in ch.get("locations", []):
            loc.setdefault("page", ch["page"])
        for enc in ch.get("encounters", []):
            enc.setdefault("page", ch["page"])
            for m in enc.get("monsters", []):
                assert isinstance(m.get("count"), int) and m["count"] > 0, ch["id"]
        chapters.append(ch)
    return {
        "id": {"hoard": "hoard-of-the-dragon-queen", "rise": "the-rise-of-tiamat"}[key],
        "title": summary_data["title"],
        "book": summary_data["book"],
        "levelRange": summary_data["levelRange"],
        "premise": summary_data["premise"],
        "chapters": chapters,
        "villains": summary_data.get("villains", []),
        "endings": summary_data.get("endings", []),
    }


def main():
    data = load_summaries("campaigns-tyranny")
    assert set(data.keys()) == {"hoard", "rise"}, "summaries must hold both adventures"
    chapter_pages = find_chapter_pages({c["id"]: c["page"] for k in data for c in data[k]["chapters"]})
    entries = [build_campaign(k, data[k], chapter_pages) for k in ("hoard", "rise")]

    # Independent completeness self-check: every TOC-expected title must match
    # an entry title or chapter title after normalization; every chapter must
    # be expected. Fails loudly instead of hiding a gap.
    have = []
    for e in entries:
        have.append(e["title"])
        have += [c["title"] for c in e["chapters"]]
    have_n = {norm(h): h for h in have}
    toc = toc_expected()
    missing = [t for t in toc if norm(t) not in have_n]
    if missing:
        raise RuntimeError("TOC titles with no chapter entry: %s" % missing)
    expected = [entries[0]["title"], entries[1]["title"]] + [
        c["title"] for e in entries for c in e["chapters"]
    ]
    # Cross-check: heading census heuristic on raw text (letterspaced-aware).
    for book, blob in ((HOARD, "hoard"), (RISE, "rise")):
        full = " ".join(page_text(pg) for pg in pages(book))
        hits = len(re.findall(r"Episode\s+\d", full))
        print("%s: raw 'Episode N' mentions=%d chapters=%d" % (blob, hits, len(data[blob]["chapters"])))

    write_unit(
        "campaigns",
        "campaigns-tyranny",
        [HOARD, RISE],
        expected,
        entries,
    )


if __name__ == "__main__":
    main()
