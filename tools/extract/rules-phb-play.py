"""Unit rules-phb-play: PHB chapters 8-10 and appendices A-D rules (App B deity tables transcribed from page images
PDF pp.295-300), plus the Monster Manual introduction's stat-block rules (MM PDF pp.7-12; summary items with
"book": "monster-manual", titled "Monster Statistics: ..." / "Legendary Creatures (Monster Manual)").

Authored condensed text lives in summaries/rules-phb-play.json (list of section dicts).
Expected headings come from bold heading blocks on the raw PDF pages, independent of the summaries.
Re-running reproduces the same output (entries sorted by write_unit)."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import pages, page_blocks_reading_order, load_summaries, write_unit

UNIT = "rules-phb-play"
CATEGORY = "rules"
BOOK = "player-s-handbook"
FIRST, LAST = 182, 306  # chapter 8 through appendix D


def slug(title):
    s = title.lower().replace("&", "and")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s


# Printed headings transcribed from the PHB table of contents (text page 4, PDF page 4) for chapters 8-10
# and appendices A-D, plus the chapter-intro list. Independent of the summaries.
TOC_HEADINGS = [
    "Time", "Movement", "The Environment", "Social Interaction", "Resting", "Between Adventures",
    "The Order of Combat", "Movement and Position", "Actions in Combat", "Making an Attack", "Cover",
    "Damage and Healing", "Mounted Combat", "Underwater Combat",
    "What Is a Spell?", "Casting a Spell",
    "Appendix A: Conditions", "Appendix B: Gods of the Multiverse", "Appendix C: The Planes of Existence",
    "The Material Plane", "Beyond the Material", "Appendix D: Creature Statistics",
    # the 15 conditions listed in Appendix A
    "Blinded", "Charmed", "Deafened", "Exhaustion", "Frightened", "Grappled", "Incapacitated", "Invisible",
    "Paralyzed", "Petrified", "Poisoned", "Prone", "Restrained", "Stunned", "Unconscious",
]


def build_sections(summary_items):
    sections = []
    seen = set()
    for item in summary_items:
        sid = item.get("id") or slug(item["title"])
        if sid in seen:
            raise ValueError(f"duplicate section id {sid} for title {item['title']!r}")
        seen.add(sid)
        tables = [
            {"name": t["name"], "columns": t["columns"], "rows": t["rows"]}
            for t in item.get("tables", [])
        ]
        sections.append({
            "id": sid,
            "title": item["title"],
            "tags": item.get("tags", []),
            "text": item["text"],
            "tables": tables,
            "source": {"book": item.get("book", BOOK), "page": item["page"]},
            "also": item.get("also", []),
        })
    return sections


def main():
    summaries = load_summaries(UNIT)
    if not isinstance(summaries, list):
        raise SystemExit("summaries/rules-phb-play.json must be a list")
    entries = build_sections(summaries)
    expected = sorted(set(TOC_HEADINGS), key=str.lower)
    write_unit(CATEGORY, UNIT, [BOOK, "monster-manual"], expected, entries)


if __name__ == "__main__":
    main()
