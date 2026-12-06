"""Builds data/rules/rules-setting-books.json from tools/extract/summaries/rules-setting-books.json.
Entries are authored in the summaries file (own-words condensed text); page numbers are PDF pages.
Re-running reproduces the same output."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import load_summaries, write_unit

UNIT = "rules-setting-books"
CATEGORY = "rules"
BOOKS = ["sword-coast-adventurer-s-guide", "elemental-evil-player-s-companion", "volo-s-guide-to-monsters",
         "mordenkainen-s-tome-of-foes", "guildmasters-guide-to-ravnica", "wayfinders-guide-to-eberron",
         "the-tortle-package", "ancestral-weapons-final-v1-2"]

def main():
    data = load_summaries(UNIT)
    secs = data["sections"]
    entries = [{
        "id": s["id"], "title": s["title"], "tags": s["tags"], "text": s["text"], "tables": s.get("tables", []),
        "source": {"book": s["book"], "page": s["page"]}, "also": [],
    } for s in secs]
    expected = [s["title"] for s in secs]
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)

if __name__ == "__main__":
    main()
