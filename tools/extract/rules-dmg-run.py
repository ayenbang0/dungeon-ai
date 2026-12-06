"""Extractor for unit rules-dmg-run: DMG Chapter 8 (Running the Game), Chapter 9 (Dungeon Master's Workshop)
and Appendices A-D. Entries are the condensed own-words sections authored in
tools/extract/summaries/rules-dmg-run.json (keys = slug, values carry page + text + exact tables copied from
raw/dungeon-master-s-guide blocks). Expected names are the DMG table-of-contents headings (PDF page 3), independent
of the summaries. Re-running reproduces the same output."""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import write_unit, load_summaries

UNIT = "rules-dmg-run"
BOOK = "dungeon-master-s-guide"

TITLES = {
    "adventuring-options": "Adventuring Options",
    "fear-and-horror": "Fear and Horror",
    "alien-technology": "Alien Technology",
    "plot-points": "Plot Points",
    "combat-options": "Combat Options",
    "creating-a-monster": "Creating a Monster",
    "creating-a-spell": "Creating a Spell",
    "creating-a-magic-item": "Creating a Magic Item",
    "creating-new-character-options": "Creating New Character Options",
    "appendix-a-random-dungeons": "Appendix A: Random Dungeons",
    "starting-area": "Starting Area",
    "doors": "Doors",
    "chambers": "Chambers",
    "stairs": "Stairs",
    "connecting-areas": "Connecting Areas",
    "stocking-a-dungeon": "Stocking a Dungeon",
    "appendix-b-monster-lists": "Appendix B: Monster Lists",
    "appendix-c-maps": "Appendix C: Maps",
    "appendix-d-dungeon-master-inspiration": "Appendix D: Dungeon Master Inspiration",
    "table-rules": "Table Rules", "the-role-of-dice": "The Role of Dice", "using-ability-scores": "Using Ability Scores",
    "difficulty-class": "Difficulty Class", "exploration": "Exploration", "social-interaction": "Social Interaction",
    "objects": "Objects", "combat": "Combat", "tracking-initiative": "Tracking Initiative",
    "tracking-monster-hit-points": "Tracking Monster Hit Points", "using-and-tracking-conditions": "Using and Tracking Conditions",
    "monsters-and-critical-hits": "Monsters and Critical Hits", "improvising-damage": "Improvising Damage",
    "damage-severity-and-level": "Damage Severity and Level", "adjudicating-areas-of-effect": "Adjudicating Areas of Effect",
    "handling-mobs": "Handling Mobs", "using-miniatures": "Using Miniatures", "chases": "Chases",
    "siege-equipment": "Siege Equipment", "diseases": "Diseases", "cackle-fever": "Cackle Fever",
    "sewer-plague": "Sewer Plague", "sight-rot": "Sight Rot", "poisons": "Poisons", "madness": "Madness",
    "experience-points": "Experience Points", "ability-options": "Ability Options", "proficiency-dice": "Proficiency Dice",
    "skill-variants": "Skill Variants", "honor-and-sanity": "Honor and Sanity", "hero-points": "Hero Points",
}

# DMG table of contents (PDF p.3): chapter 8 and 9 headings, plus Appendix A-D headings.
EXPECTED = [
    "Table Rules", "The Role of Dice", "Using Ability Scores", "Exploration", "Social Interaction", "Objects",
    "Combat", "Chases", "Siege Equipment", "Diseases", "Poisons", "Madness", "Experience Points",
    "Ability Options", "Adventuring Options", "Combat Options", "Creating a Monster", "Creating a Spell",
    "Creating a Magic Item", "Creating New Character Options",
    "Appendix B: Monster Lists", "Appendix C: Maps", "Appendix D: Dungeon Master Inspiration",
    # Combat Options subsections (DMG PDF p270-273) and Creating a Monster subsections (p274-281).
    "Initiative Variants", "Action Options", "Hitting Cover", "Cleaving through Creatures", "Injuries",
    "Massive Damage", "Morale", "Creating Quick Monster Stats", "Creating a Monster Stat Block", "Monster Features",
]
# Appendix A (Random Dungeons) lives only in rules-dmg-world; it was duplicated here before (see notes).


def build():
    summaries = load_summaries(UNIT)
    entries = []
    for key, s in summaries.items():
        title = s.get("title") or TITLES[key]
        entries.append({
            "id": key,
            "title": title,
            "tags": s.get("tags", ["running-the-game"]),
            "text": s["text"],
            "tables": s.get("tables", []),
            "source": {"book": BOOK, "page": s["page"]},
            "also": [{"book": BOOK, "page": p} for p in s.get("also", [])],
        })
    return entries


if __name__ == "__main__":
    write_unit("rules", UNIT, [BOOK], EXPECTED, build())
