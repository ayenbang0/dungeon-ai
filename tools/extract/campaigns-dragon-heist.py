"""Campaigns: Waterdeep: Dragon Heist (whole adventure, one Campaign entry).

Section list (TOC) is hardcoded from the printed contents page (raw PDF page 4) and is the
source of `expected`. Each TOC section must have an authored entry in
summaries/campaigns-dragon-heist.json; a missing one is a hard error (no silent drops).
Free prose and mechanics per section live in the summaries file (paraphrase rule).
Writes data/campaigns/campaigns-dragon-heist.json.
"""
import os
import sys

from tools.extract import common as C

UNIT = "campaigns-dragon-heist"
BOOK = "waterdeep-dragon-heist"
TITLE = "Waterdeep: Dragon Heist"

# (id, title, PDF page). Pages are PDF page numbers (printed page + 1).
TOC = [
    ("front-pronunciation-guide", "Pronunciation Guide", 5),
    ("front-introduction", "Introduction", 6),
    ("front-story-overview", "Story Overview", 6),
    ("front-choose-your-villain", "Choose Your Villain", 7),
    ("front-seasons", "Seasons", 8),
    ("front-running-the-adventure", "Running the Adventure", 8),
    ("front-adventure-structure", "Adventure Structure", 11),
    ("front-life-in-waterdeep", "Life in Waterdeep", 11),
    ("front-adventure-flowchart", "Adventure Flowchart", 12),
    ("front-villain-lairs", "Villain Lairs", 12),
    ("front-adventure-background", "Adventure Background", 12),
    ("front-character-creation", "Character Creation", 13),
    ("front-character-advancement", "Character Advancement", 15),
    ("front-factions-in-waterdeep", "Factions in Waterdeep", 15),
    ("front-the-yawning-portal", "The Yawning Portal", 21),
    ("ch1-a-friend-in-need", "A Friend In Need", 22),
    ("ch1-where-to-start", "Where to Start", 22),
    ("ch1-zhentarim-hideout", "Zhentarim Hideout", 25),
    ("ch1-the-watch-arrives", "The Watch Arrives", 28),
    ("ch1-tracking-floon", "Tracking Floon", 28),
    ("ch1-xanathar-guild-hideout", "Xanathar Guild Hideout", 29),
    ("ch1-completing-volos-quest", "Completing Volo's Quest", 31),
    ("ch1-level-advancement", "Level Advancement (Chapter 1)", 31),
    ("ch2-troll-skull-alley", "Troll Skull Alley", 32),
    ("ch2-joining-factions", "Joining Factions", 35),
    ("ch2-open-for-business", "Open for Business?", 42),
    ("ch2-level-advancement", "Level Advancement", 43),
    ("ch3-fireball", "Fireball", 44),
    ("ch3-whats-happening-here", "What's Happening Here?", 44),
    ("ch3-the-crime-scene", "The Crime Scene", 45),
    ("ch3-after-the-blast", "After the Blast", 45),
    ("ch3-nims-secret", "Nim's Secret", 47),
    ("ch3-what-renaer-knows", "What Renaer Knows", 50),
    ("ch3-gralhund-villa", "Gralhund Villa", 51),
    ("ch3-aftermath", "Aftermath", 56),
    ("ch3-loose-ends", "Loose Ends", 57),
    ("ch3-level-advancement", "Level Advancement (Chapter 3)", 57),
    ("ch4-dragon-season", "Dragon Season", 58),
    ("ch4-setting-the-stage", "Setting the Stage", 58),
    ("ch4-encounter-chains", "Encounter Chains", 59),
    ("ch4-encounter-chains-by-season", "Encounter Chains by Season", 60),
    ("ch4-encounter-1-alley", "Encounter 1: Alley", 62),
    ("ch4-encounter-2-mistshore", "Encounter 2: Mistshore", 66),
    ("ch4-encounter-3-street-chase", "Encounter 3: Street Chase", 69),
    ("ch4-encounter-4-mausoleum", "Encounter 4: Mausoleum", 70),
    ("ch4-encounter-5-rooftop-chase", "Encounter 5: Rooftop Chase", 73),
    ("ch4-encounter-6-theater", "Encounter 6: Theater", 74),
    ("ch4-encounter-7-old-tower", "Encounter 7: Old Tower", 77),
    ("ch4-encounter-8-courthouse", "Encounter 8: Courthouse", 81),
    ("ch4-encounter-9-cellar-complex", "Encounter 9: Cellar Complex", 84),
    ("ch4-encounter-10-converted-windmill", "Encounter 10: Converted Windmill", 87),
    ("ch4-vault-keys", "Vault Keys", 91),
    ("ch4-vault-of-dragons", "Vault of Dragons", 95),
    ("ch4-adventure-conclusion", "Adventure Conclusion", 99),
    ("ch5-spring-madness", "Spring Madness", 100),
    ("ch5-facing-xanathar", "Facing Xanathar", 100),
    ("ch5-foiling-xanathars-operation", "Foiling Xanathar's Operation", 101),
    ("ch5-xanathars-lair", "Xanathar's Lair", 101),
    ("ch5-special-events", "Special Events (Chapter 5)", 115),
    ("ch6-hell-of-a-summer", "Hell of a Summer", 116),
    ("ch6-court-of-asmodeus", "Court of Asmodeus", 116),
    ("ch6-facing-the-cassalanters", "Facing the Cassalanters", 118),
    ("ch6-cassalanter-villa", "Cassalanter Villa", 118),
    ("ch6-temple-of-asmodeus", "Temple of Asmodeus", 126),
    ("ch6-special-events", "Special Events (Chapter 6)", 131),
    ("ch7-maestros-fall", "Maestro's Fall", 132),
    ("ch7-facing-jarlaxle", "Facing Jarlaxle", 132),
    ("ch7-sea-maidens-faire", "Sea Maidens Faire", 133),
    ("ch7-scarlet-marpenoth", "Scarlet Marpenoth", 142),
    ("ch7-special-events", "Special Events (Chapter 7)", 146),
    ("ch8-winter-wizardry", "Winter Wizardry", 148),
    ("ch8-facing-manshoon", "Facing Manshoon", 148),
    ("ch8-kolat-towers", "Kolat Towers", 149),
    ("ch8-extradimensional-sanctum", "Extradimensional Sanctum", 158),
    ("ch8-special-events", "Special Events (Chapter 8)", 162),
    ("ch9-volos-waterdeep-enchiridion", "Volo's Waterdeep Enchiridion", 164),
    ("ch9-entering-waterdeep", "Entering Waterdeep", 165),
    ("ch9-a-long-history", "A Long History (in Brief)", 165),
    ("ch9-surviving-in-the-city", "Surviving in the City", 168),
    ("ch9-the-wards-of-waterdeep", "The Wards of Waterdeep", 175),
    ("ch9-the-citys-splendors", "The City's Splendors", 181),
    ("app-parting-words", "Parting Words", 189),
    ("app-a-magic-items", "App. A: Magic Items", 190),
    ("app-b-monsters-and-npcs", "App. B: Monsters and NPCs", 194),
    ("app-c-handouts", "App. C: Handouts", 222),
    ("app-yawning-portal-friendly-faces", "Yawning Portal Friendly Faces", 222),
    ("app-the-code-legal", "The Code Legal", 223),
    ("app-trollskull-manor-and-tavern", "Trollskull Manor and Tavern", 224),
    ("app-key-to-the-yawning-portal", "Key to the Yawning Portal", 225),
]

S = C.load_summaries(UNIT)


def section(sid):
    """Returns the authored summaries entry for TOC section `sid`; raises if absent (no silent drops)."""
    if sid not in S["sections"]:
        raise KeyError(f"no authored summaries entry for section {sid}")
    return S["sections"][sid]


def enc(e):
    e = dict(e)
    e["monsters"] = [{"name": n, "count": c} for n, c in e.get("monsters", [])]
    return e


def build_chapter(sid, title, page):
    d = section(sid)
    return {
        "id": sid,
        "title": title,
        "page": page,
        "summary": d["summary"],
        "levelRange": d.get("levelRange"),
        "plotBeats": d.get("plotBeats", []),
        "locations": d.get("locations", []),
        "npcs": d.get("npcs", []),
"encounters": [enc(e) for e in d.get("encounters", [])],
        "quests": d.get("quests", []),
        "keyItems": d.get("keyItems", []),
    }


def main():
    chapters = [build_chapter(*t) for t in TOC]
    campaign = {
        "id": UNIT,
        "title": TITLE,
        "book": BOOK,
        "levelRange": S["levelRange"],
        "premise": S["premise"],
        "chapters": chapters,
        "villains": S.get("villains", []),
        "endings": S.get("endings", []),
    }
    expected = [TITLE] + [t for _, t, _ in TOC]
    C.write_unit("campaigns", UNIT, [BOOK], expected, [campaign])


if __name__ == "__main__":
    main()
