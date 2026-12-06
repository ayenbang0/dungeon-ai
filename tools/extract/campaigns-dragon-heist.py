"""Campaigns: Waterdeep: Dragon Heist (whole adventure as one Campaign entry).

Run from the repo root:  python3 tools/extract/campaigns-dragon-heist.py

Sources
  * raw/waterdeep-dragon-heist/pages.jsonl (text of the PDF, one line per 1-based PDF page).
  * The book's contents page (PDF page 4), transcribed from the page image into CONTENTS below.
    Contents page numbers are printed page numbers; PDF page = printed page + 1 (checked below
    against the raw text: every contents heading is looked up on its PDF page).
  * tools/extract/summaries/campaigns-dragon-heist.json: own-words summaries written from the
    raw text and page images (numbers and mechanics exact). Every chapter in TOC must have an
    authored entry there; a missing one is a hard error (no silent drops, no defaults).

Shape: one Campaign entry with 25 chapters. The top-level parts of the contents page are chapters,
and so are the ten chapter 4 encounters and the Vault of Dragons (each of those has its own
season variants / areas). `expected` = the campaign title + those 25 chapter titles. The other
contents subheadings are mapped to the chapter that covers them (coverage check below).

Independent cross-check: the season-variant headings of the chapter 4 encounters
("ALLEY: SPRING" etc.) are counted straight from pages.jsonl and must match, one to one and page
for page, the season encounter ids in the summaries (enc<N>-<name>-<season>).
"""
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
from tools.extract import common as C  # noqa: E402

UNIT = "campaigns-dragon-heist"
BOOK = "waterdeep-dragon-heist"
TITLE = "Waterdeep: Dragon Heist"
OFFSET = 1  # PDF page = printed page + 1

# (chapter id, title as printed in the contents, printed page, summaries key)
TOC = [
    ("pronunciation-guide", "Pronunciation Guide", 4, "pronunciation-guide"),
    ("introduction", "Introduction", 5, "introduction"),
    ("ch1-a-friend-in-need", "Ch. 1: A Friend in Need", 21, "ch1"),
    ("ch2-trollskull-alley", "Ch. 2: Trollskull Alley", 31, "ch2"),
    ("ch3-fireball", "Ch. 3: Fireball", 43, "ch3"),
    ("ch4-dragon-season", "Ch. 4: Dragon Season", 57, "ch4"),
    ("ch4-encounter-1-alley", "Encounter 1: Alley", 61, "enc1"),
    ("ch4-encounter-2-mistshore", "Encounter 2: Mistshore", 65, "enc2"),
    ("ch4-encounter-3-street-chase", "Encounter 3: Street Chase", 68, "enc3"),
    ("ch4-encounter-4-mausoleum", "Encounter 4: Mausoleum", 69, "enc4"),
    ("ch4-encounter-5-rooftop-chase", "Encounter 5: Rooftop Chase", 72, "enc5"),
    ("ch4-encounter-6-theater", "Encounter 6: Theater", 73, "enc6"),
    ("ch4-encounter-7-old-tower", "Encounter 7: Old Tower", 76, "enc7"),
    ("ch4-encounter-8-courthouse", "Encounter 8: Courthouse", 80, "enc8"),
    ("ch4-encounter-9-cellar-complex", "Encounter 9: Cellar Complex", 83, "enc9"),
    ("ch4-encounter-10-converted-windmill", "Encounter 10: Converted Windmill", 86, "enc10"),
    ("ch4-vault-of-dragons", "Vault of Dragons", 94, "vault"),
    ("ch5-spring-madness", "Ch. 5: Spring Madness", 99, "ch5"),
    ("ch6-hell-of-a-summer", "Ch. 6: Hell of a Summer", 115, "ch6"),
    ("ch7-maestros-fall", "Ch. 7: Maestro's Fall", 131, "ch7"),
    ("ch8-winter-wizardry", "Ch. 8: Winter Wizardry", 147, "ch8"),
    ("ch9-volos-waterdeep-enchiridion", "Ch. 9: Volo's Waterdeep Enchiridion", 163, "ch9"),
    ("app-a-magic-items", "App. A: Magic Items", 189, "appa"),
    ("app-b-monsters-and-npcs", "App. B: Monsters and NPCs", 193, "appb"),
    ("app-c-handouts", "App. C: Handouts", 221, "appc"),
]

# Every line of the contents page (transcribed from the image of PDF page 4), printed pages.
# (heading, printed page, chapter id that covers it)
CONTENTS = [
    ("Pronunciation Guide", 4, "pronunciation-guide"),
    ("Introduction", 5, "introduction"),
    ("Story Overview", 5, "introduction"),
    ("Choose Your Villain", 6, "introduction"),
    ("Seasons", 7, "introduction"),
    ("Running the Adventure", 7, "introduction"),
    ("Adventure Structure", 10, "introduction"),
    ("Life in Waterdeep", 10, "introduction"),
    ("Adventure Flowchart", 11, "introduction"),
    ("Villain Lairs", 11, "introduction"),
    ("Adventure Background", 11, "introduction"),
    ("Character Creation", 12, "introduction"),
    ("Character Advancement", 14, "introduction"),
    ("Factions in Waterdeep", 14, "introduction"),
    ("The Yawning Portal", 20, "introduction"),
    ("A Friend in Need", 21, "ch1-a-friend-in-need"),
    ("Where to Start", 21, "ch1-a-friend-in-need"),
    ("Zhentarim Hideout", 24, "ch1-a-friend-in-need"),
    ("The Watch Arrives", 27, "ch1-a-friend-in-need"),
    ("Tracking Floon", 27, "ch1-a-friend-in-need"),
    ("Xanathar Guild Hideout", 28, "ch1-a-friend-in-need"),
    ("Completing Volo's Quest", 30, "ch1-a-friend-in-need"),
    ("Level Advancement", 30, "ch1-a-friend-in-need"),
    ("Trollskull Alley", 31, "ch2-trollskull-alley"),
    ("Joining Factions", 34, "ch2-trollskull-alley"),
    ("Open for Business?", 41, "ch2-trollskull-alley"),
    ("Level Advancement", 42, "ch2-trollskull-alley"),
    ("Fireball", 43, "ch3-fireball"),
    ("What's Happening Here?", 43, "ch3-fireball"),
    ("The Crime Scene", 44, "ch3-fireball"),
    ("After the Blast", 44, "ch3-fireball"),
    ("Nim's Secret", 46, "ch3-fireball"),
    ("What Renaer Knows", 49, "ch3-fireball"),
    ("Gralhund Villa", 50, "ch3-fireball"),
    ("Aftermath", 55, "ch3-fireball"),
    ("Loose Ends", 56, "ch3-fireball"),
    ("Level Advancement", 56, "ch3-fireball"),
    ("Dragon Season", 57, "ch4-dragon-season"),
    ("Setting the Stage", 57, "ch4-dragon-season"),
    ("Encounter Chains", 58, "ch4-dragon-season"),
    ("Encounter Chains by Season", 59, "ch4-dragon-season"),
    ("Encounter 1: Alley", 61, "ch4-encounter-1-alley"),
    ("Encounter 2: Mistshore", 65, "ch4-encounter-2-mistshore"),
    ("Encounter 3: Street Chase", 68, "ch4-encounter-3-street-chase"),
    ("Encounter 4: Mausoleum", 69, "ch4-encounter-4-mausoleum"),
    ("Encounter 5: Rooftop Chase", 72, "ch4-encounter-5-rooftop-chase"),
    ("Encounter 6: Theater", 73, "ch4-encounter-6-theater"),
    ("Encounter 7: Old Tower", 76, "ch4-encounter-7-old-tower"),
    ("Encounter 8: Courthouse", 80, "ch4-encounter-8-courthouse"),
    ("Encounter 9: Cellar Complex", 83, "ch4-encounter-9-cellar-complex"),
    ("Encounter 10: Converted Windmill", 86, "ch4-encounter-10-converted-windmill"),
    ("Vault Keys", 90, "ch4-dragon-season"),
    ("Vault of Dragons", 94, "ch4-vault-of-dragons"),
    ("Adventure Conclusion", 98, "ch4-vault-of-dragons"),
    ("Spring Madness", 99, "ch5-spring-madness"),
    ("Facing Xanathar", 99, "ch5-spring-madness"),
    ("Foiling Xanathar's Operation", 100, "ch5-spring-madness"),
    ("Xanathar's Lair", 100, "ch5-spring-madness"),
    ("Special Events", 114, "ch5-spring-madness"),
    ("Hell of a Summer", 115, "ch6-hell-of-a-summer"),
    ("Cult of Asmodeus", 115, "ch6-hell-of-a-summer"),
    ("Facing the Cassalanters", 117, "ch6-hell-of-a-summer"),
    ("Cassalanter Villa", 117, "ch6-hell-of-a-summer"),
    ("Temple of Asmodeus", 125, "ch6-hell-of-a-summer"),
    ("Special Events", 130, "ch6-hell-of-a-summer"),
    ("Maestro's Fall", 131, "ch7-maestros-fall"),
    ("Facing Jarlaxle", 131, "ch7-maestros-fall"),
    ("Sea Maidens Faire", 132, "ch7-maestros-fall"),
    ("Scarlet Marpenoth", 141, "ch7-maestros-fall"),
    ("Special Events", 145, "ch7-maestros-fall"),
    ("Winter Wizardry", 147, "ch8-winter-wizardry"),
    ("Facing Manshoon", 147, "ch8-winter-wizardry"),
    ("Kolat Towers", 148, "ch8-winter-wizardry"),
    ("Extradimensional Sanctum", 157, "ch8-winter-wizardry"),
    ("Special Events", 161, "ch8-winter-wizardry"),
    ("Volo's Waterdeep Enchiridion", 163, "ch9-volos-waterdeep-enchiridion"),
    ("Entering Waterdeep", 164, "ch9-volos-waterdeep-enchiridion"),
    ("A Long History (in Brief)", 164, "ch9-volos-waterdeep-enchiridion"),
    ("Surviving in the City", 167, "ch9-volos-waterdeep-enchiridion"),
    ("The Wards of Waterdeep", 174, "ch9-volos-waterdeep-enchiridion"),
    ("The City's Splendors", 180, "ch9-volos-waterdeep-enchiridion"),
    ("Parting Words", 188, "ch9-volos-waterdeep-enchiridion"),
    ("Magic Items", 189, "app-a-magic-items"),
    ("Monsters and NPCs", 193, "app-b-monsters-and-npcs"),
    ("Handouts", 221, "app-c-handouts"),
    ("Yawning Portal Friendly Faces", 221, "app-c-handouts"),
    ("The Code Legal", 222, "app-c-handouts"),
    ("Trollskull Manor and Tavern", 223, "app-c-handouts"),
    ("Key to the Yawning Portal", 224, "app-c-handouts"),
]

SEASONS = ("spring", "summer", "autumn", "winter")
# chapter 4 encounter heading word (as printed, spaces removed) -> summaries key
ENC_HEADINGS = {
    "ALLEY": "enc1", "MISTSHORE": "enc2", "STREETCHASE": "enc3", "MAUSOLEUM": "enc4",
    "ROOFTOPCHASE": "enc5", "THEATER": "enc6", "OLDTOWER": "enc7", "COURTHOUSE": "enc8",
    "CELLARCOMPLEX": "enc9", "CONVERTEDWINDMILL": "enc10",
}


def squash(s):
    """Uppercase letters/digits only: makes OCR-spaced headings ("O L D TOWER") comparable."""
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def load_pages():
    return {p["page"]: p for p in C.pages(BOOK)}


def page_text(pages, pg):
    return "\n".join(b["text"] for b in pages.get(pg, {"blocks": []})["blocks"])


def check_contents(pages):
    """Each contents heading should occur in the raw text of PDF page printed+OFFSET (or the next page)."""
    missing = []
    for head, printed, _ in CONTENTS:
        pdf = printed + OFFSET
        key = squash(head)
        if not any(key in squash(page_text(pages, p)) for p in (pdf, pdf + 1)):
            missing.append((head, printed, pdf))
    return missing


def season_headings(pages):
    """Independent count: chapter 4 season headings found at the start of a text block."""
    rx = re.compile(r"(" + "|".join(ENC_HEADINGS) + r"):(" + "|".join(s.upper() for s in SEASONS) + r")")
    found = {}
    for pg in range(61 + OFFSET, 94 + OFFSET):
        for b in pages.get(pg, {"blocks": []})["blocks"]:
            if b["size"] <= 9.0:
                continue
            m = rx.match(re.sub(r"\s+", "", b["text"]).upper())
            if m:
                found.setdefault((ENC_HEADINGS[m.group(1)], m.group(2).lower()), pg)
    return found


def build_chapter(cid, title, printed, key, S):
    if key not in S["chapters"]:
        raise KeyError(f"no authored summaries entry '{key}' for chapter {title}")
    d = S["chapters"][key]
    if d["title"] != title or d["page"] != printed + OFFSET:
        raise ValueError(f"summaries entry {key} title/page {d['title']!r}/{d['page']} != contents {title!r}/{printed + OFFSET}")
    for field in ("summary", "plotBeats", "locations", "npcs", "encounters", "quests", "keyItems"):
        if field not in d:
            raise KeyError(f"summaries entry {key} lacks {field}")
    ch = {
        "id": cid, "title": title, "summary": d["summary"], "plotBeats": d["plotBeats"],
        "locations": d["locations"], "npcs": d["npcs"], "encounters": d["encounters"],
        "quests": d["quests"], "keyItems": d["keyItems"], "page": printed + OFFSET,
    }
    if d.get("levelRange"):
        ch["levelRange"] = d["levelRange"]
    return ch


def main():
    S = C.load_summaries(UNIT)
    if not S or "chapters" not in S:
        raise SystemExit(f"missing tools/extract/summaries/{UNIT}.json")
    for k in ("levelRange", "premise", "villains", "endings"):
        if k not in S:
            raise KeyError(f"summaries lack {k}")
    pages = load_pages()

    ids = {t[0] for t in TOC}
    for head, _, cid in CONTENTS:
        if cid not in ids:
            raise ValueError(f"contents line {head} mapped to unknown chapter {cid}")
    missing = check_contents(pages)

    chapters = [build_chapter(*t, S) for t in TOC]
    extra = set(S["chapters"]) - {t[3] for t in TOC}
    if extra:
        raise ValueError(f"summaries entries not in the contents: {sorted(extra)}")

    # Encounter sanity: unique ids, positive integer counts, pages inside the book.
    seen = set()
    for ch in chapters:
        for e in ch["encounters"]:
            if e["id"] in seen:
                raise ValueError(f"duplicate encounter id {e['id']}")
            seen.add(e["id"])
            for m in e["monsters"]:
                if not (isinstance(m["count"], int) and m["count"] > 0):
                    raise ValueError(f"bad monster count in {e['id']}: {m}")
            if not 1 <= e["page"] <= max(pages):
                raise ValueError(f"page out of range in {e['id']}")

    # Independent cross-check of the season variants.
    heads = season_headings(pages)
    season_ids = {}
    for ch in chapters:
        for e in ch["encounters"]:
            m = re.match(r"^(enc\d+)-.*-(spring|summer|autumn|winter)$", e["id"])
            if m:
                season_ids[(m.group(1), m.group(2))] = e["page"]
    if set(heads) != set(season_ids):
        raise ValueError(f"season variants differ: only in book {sorted(set(heads) - set(season_ids))}, "
                         f"only in summaries {sorted(set(season_ids) - set(heads))}")
    wrong_page = {k: (heads[k], season_ids[k]) for k in heads if heads[k] != season_ids[k]}
    if wrong_page:
        raise ValueError(f"season variant pages differ (book, summaries): {wrong_page}")

    campaign = {
        "id": UNIT, "title": TITLE, "book": BOOK, "levelRange": S["levelRange"],
        "premise": S["premise"], "chapters": chapters,
        "villains": S["villains"], "endings": S["endings"],
    }
    expected = [TITLE] + [t[1] for t in TOC]
    C.write_unit("campaigns", UNIT, [BOOK], expected, [campaign])

    n_enc = sum(len(c["encounters"]) for c in chapters)
    n_loc = sum(len(c["locations"]) for c in chapters)
    n_npc = sum(len(c["npcs"]) for c in chapters)
    print(f"{UNIT}: 1 campaign, {len(chapters)} chapters (expected {len(expected)} names), "
          f"{n_enc} encounters, {n_loc} locations, {n_npc} npcs")
    print(f"season variants: {len(heads)} headings in book == {len(season_ids)} season encounter ids")
    print(f"contents lines: {len(CONTENTS)}; not found on PDF page printed+{OFFSET} (or next): {len(missing)}")
    for m in missing:
        print("   ", m)


if __name__ == "__main__":
    main()
