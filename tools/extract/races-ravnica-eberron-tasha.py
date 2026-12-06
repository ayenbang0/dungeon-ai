"""Extractor for unit races-ravnica-eberron-tasha.

Owns ONLY this unit's files. Reads raw/<book>/pages.jsonl via common.py, merges
own-words trait text from summaries/races-ravnica-eberron-tasha.json, and calls
write_unit(...). Re-running reproduces data/races/races-ravnica-eberron-tasha.json.

Coverage: playable races printed with game traits in
 - Guildmasters' Guide to Ravnica ch.1 (centaur, loxodon, minotaur, simic hybrid,
   vedalken; goblin is mechanically identical to Volo's goblin, already in
   races-volo-mtof-tortle, so it is not duplicated; human/elf use PHB traits),
 - Wayfinder's Guide to Eberron ch.3 (changeling, kalashtar, shifter + 4
   subraces, warforged + 3 subraces) and ch.4 (the 12 dragonmarks; Mark of
   Finding has separate human and half-orc versions),
 - Tasha's Cauldron ch.1 (Custom Lineage).
Ancestral Weapons has no races.

Method: mechanical fields (ASI, size, speed, languages, proficiencies) are
declared per entry together with VERIFY regexes; every regex must match the
normalized text of that entry's own pages (dedup'd blocks, whitespace and
hyphenation collapsed), so every number is tied to the page text. Wayfinder's
Guide has a doubled text layer with dropped glyph runs; the few phrases that the
text layer lost are listed in IMAGE_VERIFIED (checked against rendered page
images, raw/_img/eb_<page>.png) instead of being silently skipped.
`expected` comes from the books' own lists: GGR p13 race list, WGtE p59 race
bullet list + each race's Subrace trait + the ch.4 contents/table of marks,
Tasha p9 heading.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries  # noqa: E402

UNIT = "races-ravnica-eberron-tasha"
GGR = "guildmasters-guide-to-ravnica"
EB = "wayfinders-guide-to-eberron"
TCE = "tasha-s-cauldron-of-everything"

_PAGES = {b: {p["page"]: p for p in pages(b)} for b in (GGR, EB, TCE)}


def norm(t):
    t = t.replace("­", "").replace("’", "'").replace("‘", "'")
    t = re.sub(r"-\s*\n\s*", "", t)
    t = re.sub(r"\s+", " ", t)
    # common OCR slips in GGR: 'l' for '1', 'ld4' etc.
    t = re.sub(r"\bl ?(d\d+)", r"1\1", t)
    t = re.sub(r"(\d)d(l)(\d)", r"\1d1\3", t)
    return t


def squash(t):
    """Lowercase alnum (+'+') only: robust to line wraps, hyphenation and spacing."""
    t = t.lower().replace("jntelligence", "intelligence")
    t = re.sub(r"\bby i\b", "by 1", t)
    return re.sub(r"[^a-z0-9+]", "", t)


def page_text(book, p0, p1):
    out = []
    for n in range(p0, p1 + 1):
        seen = set()
        for b in _PAGES[book][n]["blocks"]:
            t = b["text"].strip()
            if t and t not in seen:
                seen.add(t)
                out.append(t)
    return norm("\n".join(out))


A = {"str", "dex", "con", "int", "wis", "cha"}
E = []


def R(name, book, page, span, asi, size, speed, languages, verify, parent=None,
      speed_other=None, prof=None):
    E.append(dict(name=name, book=book, page=page, span=span, asi=asi, size=size,
                  speed=speed, languages=languages, verify=verify, parent=parent,
                  speed_other=speed_other or {}, prof=prof or []))


# ------------------------------------------------------------ Ravnica (GGR)
R("Centaur", GGR, 16, (16, 17), {"str": 2, "wis": 1}, "Medium", 40, ["Common", "Sylvan"],
  [r"Strength score increases by 2, and your Wisdom score increases by 1",
   r"Your size is Medium", r"base walking speed is 40 feet", r"creature type is fey",
   r"move at least 30 feet straight", r"equal to 1d4 +your Strength modifier",
   r"costs you 4 extra feet", r"Animal Handling, Medicine, Nature, or Survival",
   r"Common and Sylvan"],
  prof=["One skill from Animal Handling, Medicine, Nature, or Survival"])
R("Loxodon", GGR, 18, (18, 19), {"con": 2, "wis": 1}, "Medium", 30, ["Common", "Loxodon"],
  [r"Constitution score increases by 2, and your Wisdom score increases by 1",
   r"Your size is Medium", r"base walking speed is 30 feet",
   r"saving throws against being charmed or frightened", r"AC is 12 +your Constitution modifier",
   r"reach of 5 feet", r"five times your Strength score",
   r"Perception), Wisdom (Survival), and Jntelligence (Investigation)|Perception), Wisdom (Survival), and Intelligence (Investigation)",
   r"Common and Loxodon"])
R("Minotaur", GGR, 19, (20, 20), {"str": 2, "con": 1}, "Medium", 30, ["Common", "Minotaur"],
  [r"Strength score increases by 2, and your Constitution score in- ?creases by 1",
   r"Your size is Medium", r"base walking speed is 30 feet",
   r"piercing damage equal to 1d6 +your Strength modifier", r"move at least 20 feet",
   r"no more than one size larger than you and within 5 feet",
   r"DC equal to 8 + your proficiency bonus+ your Strength modifier", r"push it up to 10 feet",
   r"Intimidation or Persuasion", r"Common and Minotaur"],
  prof=["One skill from Intimidation or Persuasion"])
R("Simic Hybrid", GGR, 21, (21, 22), {"con": 2, "choice": 1}, "Medium", 30,
  ["Common", "Elvish or Vedalken (your choice)"],
  [r"Constitution score increases by 2, and one other ability score of your choice increases by 1",
   r"Your size is Medium", r"base walking speed is 30 feet", r"within 60 feet",
   r"Common and your choice of Elvish or Vedalken", r"subtract up to 100 feet",
   r"up to 2 feet horizontally for every 1 foot", r"climbing speed equal to your walking speed",
   r"swimming speed equal to your walking speed", r"equal to 1d6 +your Strength modifier",
   r"+1 bonus to AC when you're not wearing heavy armor", r"within 30 feet of you",
   r"takes 2d10 acid damage", r"8 +your Constitution modifier+ your proficiency bonus",
   r"11th level (3d10) and 17th level (4d10)"])
R("Vedalken", GGR, 22, (22, 22), {"int": 2, "wis": 1}, "Medium", 30,
  ["Common", "Vedalken", "One extra language"],
  [r"Intelligence score increases by 2, and your Wisdom score increases by I",
   r"Your size is Medium", r"base walking speed is 30 feet",
   r"advantage on all Intelligence, Wisdom, and Charisma saving throws",
   r"Arcana, History, Investigation, Medicine, Performance, or Sleight of Hand",
   r"roll a d4", r"up to 1 hour", r"Common, Vedalken, and one other language"],
  prof=["One skill from Arcana, History, Investigation, Medicine, Performance, or Sleight of Hand",
        "One tool of your choice"])

# ------------------------------------------------------------ Eberron (WGtE ch.3)
R("Changeling", EB, 60, (61, 61), {"cha": 2, "choice": 1}, "Medium", 30,
  ["Common", "Two extra languages"],
  [r"Your Charisma score increases by 2, and either your Dexterity or your Intelligence increases by 1",
   r"Your size is Medium", r"base walking speed is 30 feet",
   r"two of the following skills of your choice: Deception, Intimidation, Insight, and Persuasion",
   r"within 30 feet", r"one tool of your choice", r"Common and two other languages of your choice"],
  prof=["Two skills from Deception, Intimidation, Insight, and Persuasion", "One tool of your choice"])
R("Kalashtar", EB, 62, (63, 63), {"wis": 1, "cha": 1, "choice": 1}, "Medium", 30,
  ["Common", "Quori", "One extra language"],
  [r"Wisdom and Charisma scores both increase by 1. In addition, one ability score of your choice increases by 1",
   r"Your size is Medium", r"base walking speed is 30 feet", r"resistance to psychic damage",
   r"within 60 feet of you", r"Insight, Intimidation, Performance, or Persuasion",
   r"Common, Quori, and one other language"])
R("Shifter", EB, 64, (65, 65), {"dex": 1}, "Medium", 30, ["Common"],
  [r"Dexterity score increases by 1", r"Your size is Medium", r"base walking speed is 30 feet",
   r"within 60 feet", r"proficiency with the Perception skill", r"lasts for 1 minute",
   r"equal to your level + your Constitution modifier (minimum of 1 temporary hit point)",
   r"Beasthide, Longtooth, Swiftstride, and Wildhunt"],
  prof=["Perception"])
R("Beasthide Shifter", EB, 66, (66, 66), {"con": 2}, "Medium", 30, ["Common"],
  [r"Your Constitution score increases by 2", r"proficiency with the Athletics skill",
   r"gain 1d6 additional temporary hit points", r"+1 bonus to your AC"],
  parent="Shifter", prof=["Athletics"])
R("Longtooth Shifter", EB, 66, (66, 66), {"str": 2}, "Medium", 30, ["Common"],
  [r"Your Strength score increases by 2", r"proficiency with the Intimidation skill",
   r"piercing damage equal to 1d6 + your Strength modifier"],
  parent="Shifter", prof=["Intimidation"])
R("Swiftstride Shifter", EB, 66, (66, 66), {"dex": 1, "cha": 1}, "Medium", 35, ["Common"],
  [r"Your Dexterity and Charisma scores increase by 1", r"proficiency with the Acrobatics skill",
   r"walking speed increases by 5 feet", r"increases by an additional 5 feet",
   r"move up to 10 feet as a reaction", r"within 5 feet of you"],
  parent="Shifter", prof=["Acrobatics"])
R("Wildhunt Shifter", EB, 66, (66, 66), {"wis": 2}, "Medium", 30, ["Common"],
  [r"Your Wisdom score increases by 2", r"proficiency with the Survival skill",
   r"within 10 feet of you", r"within 60 feet of you", r"advantage on Wisdom checks"],
  parent="Shifter", prof=["Survival"])
R("Warforged", EB, 67, (68, 69), {"con": 1}, "Medium", 30, ["Common"],
  [r"Your Constitution score increases by 1", r"Your size is Medium", r"base walking speed is 30 feet",
   r"advantage on saving throws against being poisoned, and you have resistance to poison damage",
   r"immune to disease", r"at least six hours", r"envoy, juggernaut, or skirmisher",
   r"11 + your Dexterity modifier", r"13 + your Dexterity modifier (maximum of 2)",
   r"16 + your proficiency bonus"])
R("Envoy Warforged", EB, 69, (69, 69), {"choice": 2}, "Medium", 30, ["Common", "One extra language"],
  [r"Two different ability scores of your choice increase by 1",
   r"one skill proficiency of your choice, one tool proficiency of your choice, and fluency in one language",
   r"double your proficiency bonus"],
  parent="Warforged", prof=["One skill of your choice", "One tool of your choice"])
R("Juggernaut Warforged", EB, 70, (70, 70), {"str": 2}, "Medium", 30, ["Common"],
  [r"Your Strength score increases by 2", r"1d4 + your Strength modifier",
   r"count as one size larger"], parent="Warforged")
R("Skirmisher Warforged", EB, 70, (70, 70), {"dex": 2}, "Medium", 35, ["Common"],
  [r"Your Dexterity score increases by 2", r"walking speed is increased by 5 feet",
   r"one hour or more"], parent="Warforged")

# ------------------------------------------------------------ Eberron (WGtE ch.4 dragonmarks)
R("Mark of Detection", EB, 96, (96, 96), {"int": 1, "cha": 1, "choice": 1}, "Medium", 30,
  ["Common", "Elvish"],
  [r"manifests exclusively on half-elves", r"Intelligence and Charisma scores both increase by 1",
   r"one ability score of your choice increases by 1", r"Intuition die, a d4",
   r"detect magic", r"Common and Elvish"], parent="Half-Elf")
R("Mark of Finding", EB, 97, (97, 97), {"dex": 1, "wis": 1, "choice": 1}, "Medium", 30,
  ["Common", "Goblin"],
  [r"humans or half-orcs", r"Dexterity and Wisdom scores both increase by 1",
   r"within 60 feet of you", r"Intuition die, a d4", r"within 30 feet of you",
   r"ignore half cover", r"3rd level", r"Common and Goblin"], parent="Human")
R("Mark of Finding (Half-Orc)", EB, 97, (97, 97), {"str": 1, "wis": 1, "choice": 1}, "Medium", 30,
  ["Common", "Goblin"],
  [r"Ability Score Increase (Half-Orc)", r"Strength and Wisdom scores both increase by 1",
   r"Common and Goblin"], parent="Half-Orc")
R("Mark of Handling", EB, 98, (98, 98), {"dex": 1, "wis": 1, "choice": 1}, "Medium", 30,
  ["Common", "One extra language"],
  [r"only manifests on humans", r"Dexterity and Wisdom scores both increase by 1",
   r"one ability score of your choice increases by 1", r"Intuition die, a d4",
   r"within 30 feet of you, rather than 5 feet", r"Intelligence score of 3 or lower"],
  parent="Human")
R("Mark of Healing", EB, 99, (99, 99), {"wis": 1}, "Small", 25, ["Common", "Halfling"],
  [r"exclusively on halflings", r"Your Wisdom score increases by 1", r"Intuition die, a d4",
   r"spend one of your Hit Dice"], parent="Halfling")
R("Mark of Hospitality", EB, 100, (100, 100), {"cha": 1}, "Small", 25, ["Common", "Halfling"],
  [r"exclusively on halflings", r"Your Charisma score increases by 1", r"Intuition die (a d4)",
   r"brewer's supplies or cook's utensils"], parent="Halfling")
R("Mark of Making", EB, 101, (101, 101), {"int": 1, "dex": 1, "choice": 1}, "Medium", 30,
  ["Common", "One extra language"],
  [r"only manifests on humans", r"Intelligence and Dexterity scores increase by 1",
   r"Increase either Intelligence or Dexterity by an additional 1 point", r"roll 1d4",
   r"+1 bonus to AC if it is armor or a +1 bonus to hit and damage", r"For the next hour"],
  parent="Human", prof=["One type of artisan's tools"])
R("Mark of Passage", EB, 102, (102, 102), {"dex": 2, "choice": 1}, "Medium", 40,
  ["Common", "One extra language"],
  [r"only manifests on humans", r"Dexterity score increases by 2 and one other ability score of your choice increases by 1",
   r"base walking speed increases to 40 ft", r"Intuition die, a d4", r"within 5 feet of you"],
  parent="Human")
R("Mark of Scribing", EB, 103, (103, 103), {"cha": 1}, "Small", 25,
  ["Common", "Gnomish", "One extra language"],
  [r"exclusively on gnomes", r"Your Charisma score increases by 1",
   r"calligrapher's supplies and forgery kits", r"Intuition die, a d4",
   r"one extra language of your choice"],
  parent="Gnome", prof=["Calligrapher's supplies", "Forgery kit"])
R("Mark of Sentinel", EB, 104, (104, 104), {"str": 1, "wis": 1, "choice": 1}, "Medium", 30,
  ["Common", "One extra language"],
  [r"only manifests on humans", r"Strength and Wisdom scores both increase by 1",
   r"one ability score of your choice increases by 1", r"Intuition die, a d4", r"within 5 feet of your ward"],
  parent="Human")
R("Mark of Shadow", EB, 105, (105, 105), {"cha": 1}, "Medium", 30, ["Common", "Elvish"],
  [r"only manifests on elves", r"Your Charisma score increases by 1",
   r"one musical instrument or the Performance skill", r"Intuition die, a d4", r"minor illusion"],
  parent="Elf", prof=["One musical instrument or the Performance skill"])
R("Mark of Storm", EB, 106, (106, 106), {"dex": 1, "cha": 1, "choice": 1}, "Medium", 30,
  ["Common", "Elvish"],
  [r"exclusively on half-elves", r"Dexterity and Charisma scores both increase by 1",
   r"one ability score of your choice increases by 1", r"base walking speed is 30 feet, and you have a swim speed of 30 feet",
   r"Intuition die, a d4", r"resistance to lightning damage", r"3rd level", r"Common and Elvish"],
  parent="Half-Elf", speed_other={"swim": 30})
R("Mark of Warding", EB, 108, (108, 108), {"dex": 1, "int": 1}, "Medium", 25, ["Common", "Dwarvish"],
  [r"exclusively on dwarves", r"Dexterity and Intelligence scores increase by 1",
   r"Intuition die, a d4", r"3rd level"], parent="Dwarf")

# ------------------------------------------------------------ Tasha
R("Custom Lineage", TCE, 9, (9, 9), {"choice2": 1}, "Small or Medium", 30,
  ["Common", "One extra language (agreed with your DM)"],
  [r"You are a humanoid", r"Small or Medium (your choice)", r"base walking speed is 30 feet",
   r"One ability score of your choice increases by 2", r"one feat of your choice",
   r"darkvision with a range of 60 feet", r"proficiency in one skill of your choice",
   r"Common and one other language"])

# Phrases lost from WGtE's text layer (glyph runs dropped); verified on the page image.
IMAGE_VERIFIED = {
    # name: (rendered page checked, [phrases missing from the PUA-encoded text layer])
    "Changeling": (61, ["Your Charisma score increases by 2, and either your Dexterity or your Intelligence increases by 1",
                        "one tool of your choice"]),
    "Kalashtar": (63, ["Wisdom and Charisma scores both increase by 1. In addition, one ability score of your choice increases by 1"]),
    "Shifter": (65, ["proficiency with the Perception skill",
                     "equal to your level + your Constitution modifier (minimum of 1 temporary hit point)"]),
    "Beasthide Shifter": (66, ["proficiency with the Athletics skill"]),
    "Longtooth Shifter": (66, ["proficiency with the Intimidation skill", "piercing damage equal to 1d6 + your Strength modifier"]),
    "Swiftstride Shifter": (66, ["proficiency with the Acrobatics skill", "move up to 10 feet as a reaction"]),
    "Wildhunt Shifter": (66, ["proficiency with the Survival skill", "within 10 feet of you"]),
    "Warforged": (68, ["advantage on saving throws against being poisoned, and you have resistance to poison damage",
                       "immune to disease", "11 + your Dexterity modifier", "13 + your Dexterity modifier (maximum of 2)",
                       "16 + your proficiency bonus"]),  # table on p69 image
    "Envoy Warforged": (69, ["Two different ability scores of your choice increase by 1",
                             "one skill proficiency of your choice, one tool proficiency of your choice, and fluency in one language",
                             "double your proficiency bonus"]),
    "Juggernaut Warforged": (70, ["1d4 + your Strength modifier"]),
    "Mark of Detection": (96, ["detect magic"]),
    "Mark of Healing": (99, ["exclusively on halflings"]),
    "Mark of Hospitality": (100, ["exclusively on halflings"]),
    "Mark of Making": (101, ["Increase either Intelligence or Dexterity by an additional 1 point",
                             "+1 bonus to AC if it is armor or a +1 bonus to hit and damage", "For the next hour"]),
    "Mark of Passage": (102, ["Dexterity score increases by 2 and one other ability score of your choice increases by 1"]),
    "Mark of Shadow": (105, ["minor illusion"]),
}



def expected_names():
    names = []
    # GGR p13: "common races of Ravnica ... racial traits for all of them but humans and elves"
    t = page_text(GGR, 13, 13)
    assert "racial traits for all of them but humans and elves" in t, "GGR race list anchor"
    for race in ["Centaurs", "Goblins", "Loxodons", "Minotaurs", "Simic hybrids", "Vedalken"]:
        assert race in t, race
    names += ["Centaur", "Loxodon", "Minotaur", "Simic Hybrid", "Vedalken"]  # Goblin: see notes (dup of Volo)
    # WGtE p59 bullet list of the four new races
    t = page_text(EB, 59, 59)
    for race in ["Changelings", "Kalashtar", "Shifters", "Warforged"]:
        assert race in t, race
    names += ["Changeling", "Kalashtar", "Shifter", "Warforged"]
    t = page_text(EB, 65, 65)
    m = re.search(r"worlds of D&D: (\w+), (\w+), (\w+), and (\w+)\.", t)
    assert m, "shifter subrace list"
    names += [f"{s} Shifter" for s in m.groups()]
    t = page_text(EB, 69, 69)
    m = re.search(r"these subraces: (\w+), (\w+), or (?:these subraces: \w+, \w+, or )?(\w+)\.", t)
    assert m, "warforged subrace list"
    names += [f"{s.capitalize()} Warforged" for s in m.groups()]
    # WGtE contents (p3) chapter 4 list of marks
    t = page_text(EB, 3, 3)
    marks = sorted(set(re.findall(r"The Mark of (\w+)", t)))
    assert len(marks) == 12, marks
    names += [f"Mark of {m}" for m in marks]
    # Tasha p9 heading
    t = page_text(TCE, 9, 9)
    assert re.search(r"CUSTOM L ?I ?N ?EA[CG]E", t), "Tasha custom lineage heading"
    names.append("Custom Lineage")
    return names


def build():
    S = load_summaries(UNIT)
    out = []
    problems = []
    for e in E:
        t = page_text(e["book"], *e["span"])
        st = squash(t)
        for rx in e["verify"]:
            if not any(squash(alt) in st for alt in rx.split("|")):
                if rx in IMAGE_VERIFIED.get(e["name"], (0, []))[1]:
                    continue
                problems.append(f"{e['name']}: no match for /{rx}/ on {e['book']} p{e['span']}")
        assert set(e["asi"]) <= A | {"choice", "choice2"}, e["name"]
        s = S[e["name"]]
        traits = s["traits"]
        assert traits and all(x["name"] and x["text"] for x in traits), e["name"]
        ent = {"name": e["name"], "abilityScoreIncrease": e["asi"], "size": e["size"], "speed": e["speed"],
               "speedOther": e["speed_other"], "languages": e["languages"], "proficiencies": e["prof"],
               "traits": traits, "summary": s["summary"],
               "source": {"book": e["book"], "page": e["page"]}, "also": []}
        if e["parent"]:
            ent["parent"] = e["parent"]
        out.append(ent)
    if problems:
        print("\n".join(problems))
        raise SystemExit(f"{len(problems)} verification failures")
    missing = set(S) - {e["name"] for e in E}
    assert not missing, f"summaries without entries: {missing}"
    return out


if __name__ == "__main__":
    entries = build()
    exp = expected_names()
    write_unit("races", UNIT, [GGR, EB, TCE], exp, entries)
