"""Extractor for unit monsters-mm-4 (Monster Manual pp. 261-351, PDF pages).

Slice: every stat block whose heading starts on PDF pages 261-351 inclusive:
the tail of the bestiary (Roc .. Ultroloth), Appendix A (all beasts), Appendix B
(all NPCs). Plus two fully-determined indexed variants: Poltergeist (p280) and
Cave Bear (p335). Revenant (heading on p260) belongs to the previous slice.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries  # noqa: E402
import json

BOOK = "monster-manual"
UNIT = "monsters-mm-4"
FIRST, LAST = 261, 351

# Canonical names per PDF page, in stat-block order (verified against raw blocks).
NAMES = {
    261: ["Roc"], 262: ["Roper"], 263: ["Rust Monster"], 264: ["Sahuagin"],
    265: ["Sahuagin Priestess", "Sahuagin Baron"], 266: ["Fire Snake"],
    267: ["Salamander"], 268: ["Satyr"], 269: ["Scarecrow"], 270: ["Shadow"],
    271: ["Shambling Mound"], 272: ["Shield Guardian"], 273: ["Skeleton"],
    274: ["Minotaur Skeleton", "Warhorse Skeleton"],
    277: ["Red Slaad", "Slaad Tadpole", "Blue Slaad"],
    278: ["Green Slaad", "Gray Slaad"], 279: ["Death Slaad"], 280: ["Specter"],
    282: ["Androsphinx"], 283: ["Gynosphinx"], 284: ["Sprite"], 285: ["Stirge"],
    286: ["Succubus/Incubus"], 287: ["Tarrasque"], 289: ["Thri-kreen"],
    290: ["Treant"], 291: ["Troglodyte"], 292: ["Troll"], 293: ["Umber Hulk"],
    295: ["Unicorn"], 298: ["Vampire"], 299: ["Vampire Spawn"],
    300: ["Water Weird"], 301: ["Wight"], 302: ["Will-o'-Wisp"],
    303: ["Wraith"], 304: ["Wyvern"], 305: ["Xorn"], 306: ["Yeti"],
    307: ["Abominable Yeti"], 309: ["Yuan-ti Abomination"],
    310: ["Yuan-ti Malison"], 311: ["Yuan-ti Pureblood"],
    314: ["Arcanaloth", "Mezzoloth"], 315: ["Nycaloth", "Ultroloth"],
    317: ["Zombie", "Ogre Zombie", "Beholder Zombie"],
    318: ["Ape", "Awakened Shrub", "Awakened Tree", "Axe Beak"],
    319: ["Baboon", "Badger", "Bat", "Black Bear", "Blink Dog"],
    320: ["Blood Hawk", "Boar", "Brown Bear"],
    321: ["Camel", "Cat", "Constrictor Snake", "Crab", "Crocodile"],
    322: ["Death Dog", "Deer", "Dire Wolf", "Draft Horse"],
    323: ["Eagle", "Elephant", "Elk", "Flying Snake", "Frog"],
    324: ["Giant Ape", "Giant Badger", "Giant Bat", "Giant Boar",
           "Giant Centipede"],
    325: ["Giant Constrictor Snake", "Giant Crab", "Giant Crocodile",
           "Giant Eagle"],
    326: ["Giant Elk", "Giant Fire Beetle", "Giant Frog"],
    327: ["Giant Goat", "Giant Hyena", "Giant Lizard", "Giant Octopus"],
    328: ["Giant Owl", "Giant Poisonous Snake", "Giant Rat", "Giant Scorpion"],
    329: ["Giant Sea Horse", "Giant Shark", "Giant Spider"],
    330: ["Giant Toad", "Giant Vulture", "Giant Wasp", "Giant Weasel"],
    331: ["Giant Wolf Spider", "Goat", "Hawk", "Hunter Shark"],
    332: ["Hyena", "Jackal", "Killer Whale", "Lion"],
    333: ["Lizard", "Mammoth", "Mastiff"],
    334: ["Mule", "Octopus", "Owl", "Panther"],
    335: ["Phase Spider", "Poisonous Snake", "Polar Bear"],
    336: ["Pony", "Quipper", "Rat", "Raven"],
    337: ["Reef Shark", "Rhinoceros", "Riding Horse", "Saber-Toothed Tiger"],
    338: ["Scorpion", "Sea Horse", "Spider", "Swarm of Bats"],
    339: ["Swarm of Insects", "Swarm of Poisonous Snakes", "Swarm of Quippers"],
    340: ["Swarm of Rats", "Swarm of Ravens", "Tiger", "Vulture"],
    341: ["Warhorse", "Weasel", "Winter Wolf"],
    342: ["Wolf", "Worg"],
    343: ["Acolyte", "Archmage"], 344: ["Assassin", "Bandit"],
    345: ["Bandit Captain", "Berserker"], 346: ["Commoner", "Cultist",
                                                "Cult Fanatic"],
    347: ["Druid", "Gladiator"], 348: ["Guard", "Knight", "Mage"],
    349: ["Noble", "Priest"], 350: ["Scout", "Spy"],
    351: ["Thug", "Tribal Warrior", "Veteran"],
}

WARN = []

# Lair / regional-effect pages per monster (raw text for the number guard of the authored lair text).
LAIR_PAGES = {"Androsphinx": [281], "Gynosphinx": [281], "Unicorn": [294], "Vampire": [297]}
VARIANT_NAMES = ["Cave Bear", "Poltergeist", "Swarm of Beetles", "Swarm of Centipedes", "Swarm of Spiders",
                 "Swarm of Wasps"]

# Type lines missing from the text layer, read from the page image.
VERIFIED_TYPE_LINES = {
    "Zombie": "Medium undead, neutral evil",  # p317: heading and type line absent from the text layer
}
# Challenge lines the text layer garbles, read from the page image: name -> (cr, xp).
VERIFIED_CHALLENGE = {
    "Giant Bat": ("1/4", 50),  # p324: text layer reads "Challenge 1/4 (5~ .. XP)"
}
# passive Perception values missing from the text layer, read from the page image.
VERIFIED_PASSIVE_PERCEPTION = {
}
# "can take N legendary actions" counts missing from the text layer, read from the page image.
VERIFIED_LEGENDARY_COUNT = {
}
# Whole header fields replaced by the page-image value: name -> {field: value} (page in comment).
VERIFIED_FIXES = {
}
# Formula-check failures that are printed that way in the book (checked on the page image) and kept as printed:
# name -> {problem string: "pNNN: note"}.
PRINTED_AS_IS = {
    "Warhorse": {"_hit Hooves +4": "p341 image prints +4 with STR 18 (+4), PB 2 gives +6; kept as printed"},
    "Rat": {"_hit Bite +0": "p336 image prints +0 (STR 2/DEX 11, PB 2 give -2/+2); kept as printed"},
    "Lizard": {"_hit Bite +0": "p333 image prints +0 (STR 2/DEX 11, PB 2 give -2/+2); kept as printed"},
    "Giant Wasp": {"_dc Sting 11": "p330 image prints DC 11 (8+PB 2+DEX 2 gives 12, +0 mods give 10); kept as printed"},
    "Elephant": {"_dc Trampling Charge 12": "p323 image prints DC 12 (8+PB 2+STR 6 gives 16); kept as printed"},
    "Crab": {"_hit Claw +0": "p321 image prints +0 (STR 2/DEX 11, PB 2 give -2/+2); kept as printed"},
    "Cat": {"_hit Claws +0": "p321 image prints +0 (STR 3/DEX 15, PB 2 give -2/+4); kept as printed"},
    "Brown Bear": {"_hit Bite +5": "p320 image prints +5 with STR 19 (+4), PB 2 gives +6; kept as printed",
                   "_hit Claws +5": "p320 image prints +5; kept as printed"},
    "Black Bear": {"_hit Bite +3": "p319 image prints +3 with STR 15 (+2), PB 2 gives +4; kept as printed",
                   "_hit Claws +3": "p319 image prints +3; kept as printed"},
    "Bat": {"_hit Bite +0": "p319 image prints +0 (STR 2/DEX 15 with PB 2 give -2/+4); kept as printed"},
    "Umber Hulk": {"_dc Confusing Gaze 15": "p293 image prints DC 15 Charisma (8+PB 3+mods gives 11-16 but not 15); kept as printed"},
    "Tarrasque": {"_dc Tail 20": "p287 image prints DC 20 Strength (8+PB 9+mod gives 17 or 27); kept as printed",
                  "_dc Swallow 20": "p287 image: DC 20 Constitution is the tarrasque own save to keep swallowed creatures, not its save DC"},
    "Sprite": {"_hit Longsword +2": "p284 image prints +2 (STR 3/DEX 18 give -2/+6); kept as printed"},
    "Gray Slaad": {"skill perception +6 vs mod -1 pb 4": "p278: printed Perception +6 (passive 16) with WIS 8"},
    "Gynosphinx": {"_dc Spellcasting 17": "p283: printed spell save DC 17 (INT 18, CR 11)",
                   "spell DC 17 vs 8+pb 4+int mod +4": "p283: printed spell save DC 17",
                   "spell attack +9 vs pb 4+int mod +4": "p283: printed +9 to hit with spell attacks",
                   "_hit Claw +9": "p283: printed +9 to hit (STR 18, CR 11)",
                   "skill arcana +14 vs mod +4 pb 4": "p283: printed Arcana +14",
                   "skill history +14 vs mod +4 pb 4": "p283: printed History +14",
                   "skill perception +9 vs mod +4 pb 4": "p283: printed Perception +9 (passive 19)",
                   "skill religion +9 vs mod +4 pb 4": "p283: printed Religion +9"},
    "Troll": {"skill perception +1 vs mod -1 pb 3": "p292: printed Perception +1 (passive 11)"},
    "Arcanaloth": {"skill deception +9 vs mod +3 pb 4": "p314: printed Deception +9",
                   "skill insight +9 vs mod +3 pb 4": "p314: printed Insight +9"},
    "Frog": {"CR 0 vs XP 0": "p323: printed Challenge 0 (0 XP)"},
    "Sea Horse": {"CR 0 vs XP 0": "p338: printed Challenge 0 (0 XP)"},
    "Acolyte": {"passive Perception 10 vs 12": "p343: printed passive Perception 10 with WIS 14"},
    "Assassin": {"_avg Sneak Attack (1/Turn) 13": "p344 image prints 13 (4d6) (average is 14); kept as printed",
                 "_hit Shortsword +7": "p344 image prints +7 (DEX 16, PB 3 gives +6; the block uses +4 throughout); kept as printed",
                 "_dc Shortsword 15": "p344 image prints DC 15; kept as printed",
                 "_hit Light Crossbow +7": "p344 image prints +7; kept as printed",
                 "_dc Light Crossbow 15": "p344 image prints DC 15; kept as printed",
                 "save dex +7 vs mod +3 pb 3": "p344: printed Dex +7 (CR 8)",
                 "save int +5 vs mod +1 pb 3": "p344: printed Int +5",
                 "skill acrobatics +7 vs mod +3 pb 3": "p344: printed Acrobatics +7",
                 "skill deception +4 vs mod +0 pb 3": "p344: printed Deception +4",
                 "skill perception +4 vs mod +0 pb 3": "p344: printed Perception +4 (passive 14)",
                 "skill stealth +11 vs mod +3 pb 3": "p344: printed Stealth +11"},
    "Cult Fanatic": {"passive Perception 10 vs 11": "p346: printed passive Perception 10 with WIS 13"},
    "Noble": {"passive Perception 10 vs 12": "p349: printed passive Perception 10 with WIS 14"},
    "Priest": {"skill religion +4 vs mod +1 pb 2": "p349: printed Religion +4 with INT 13"},
}

# Ability scores that the text layer lacks or misreads, read from the rendered page image (PDF page in comment).
VERIFIED_ABILITY_FIXES = {
    "Awakened Tree": {"cha": 7},    # p318: "7 (-2)" missing
    "Deer": {"cha": 5},             # p322: "5 (-3)" missing (smudged)
    "Giant Boar": {"cha": 5},       # p324: "5 (-3)" missing
    "Giant Rat": {"cha": 4},        # p328: "4 (-3)" missing
    "Giant Wasp": {"cha": 3},       # p330: "3 (-4)" missing
    "Jackal": {"wis": 12},          # p332: "12 (+1)" missing
    "Owl": {"cha": 7},              # p334: "7 (-2)" missing
}


def warn(msg):
    WARN.append(msg)


FIXES = [
    ("beas\"t", "beast"), ("beas't", "beast"), ("un~ligned", "unaligned"),
    ("unaligi;led", "unaligned"), ("fi.lledium", "medium"),
    ("numanoid", "humanoid"), ("ohaotic", "chaotic"),
    ("chaotic' evil", "chaotic evil"), (",chaotic' evil", ", chaotic evil"),
    ("~ahuagin", "(sahuagin)"), ("(<thri-kreen)", "(thri-kreen)"),
    ("yuan·ti", "yuan-ti"), ("YUAN -TI", "YUAN-TI"),
    ("YUAN-TIPUREBLOOD", "YUAN-TI PUREBLOOD"),
    ("shapechonger", "shapechanger"), ("ab e rratio~", "aberration"),
    ("magica l", "magical"), ("spe lls", "spells"), ("spe ll", "spell"),
    ("fireba/1", "fireball"), ("pie rcing", "piercing"),
    ("Perceptio n", "Perception"), ("mammot h", "mammoth"),
    ("At wi ll", "At will"), ("at wi ll", "at will"),
    ("bludgeon ing", "bludgeoning"), ("slash ing", "slashing"),
    ("p}ercing", "piercing"), ("pierc ing", "piercing"),
    ("Sen~es", "Senses"), ("W~a#on", "Weapon"),
    ("lnt +", "Int +"), ("lmmunity", "Immunity"), ("lmmunities", "Immunities"),
    ("lfday", "1/day"), ("SO XP", "50 XP"), ("SP.eed", "Speed"),
]


def fix(s):
    s = (s.replace("\u2019", "'").replace("\u2018", "'")
          .replace("\u201c", '"').replace("\u201d", '"')
          .replace("\u2013", "-").replace("\u2014", "-")
          .replace("\u2212", "-").replace("ﬁ", "fi").replace("ﬂ", "fl"))
    for a, b in FIXES:
        s = s.replace(a, b)
    s = re.sub(r"(\d)\s*[jJfF]\s*[Dd]\s*ay\b", r"\1/day", s)
    s = re.sub(r"(\d)\s*/\s*[Dd]ay\b", r"\1/day", s)
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def grab_int(s):
    s = s.replace(" ", "")
    t = "".join({"l": "1", "I": "1", "|": "1", "O": "0", "o": "0",
                  "S": "5", "s": "5", "B": "8", "A": "4"}.get(c, c)
                 for c in s)
    m = re.search(r"\d+", t)
    return int(m.group(0)) if m else None


def clean_dice(s):
    s = s.replace(" ", "")
    t = "".join({"l": "1", "I": "1", "|": "1", "O": "0", "o": "0",
                  "S": "5", "s": "5", "B": "8"}.get(c, c) for c in s)
    t = t.replace("D", "d")
    if re.fullmatch(r"\d+(d\d+)?([+-]\d+)?", t):
        return t
    return None


TYPE_RE = re.compile(
    r"\b(tiny|small|medium|large|huge|gargantuan)\b.{0,50}?"
    r"\b(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|"
    r"giant|humanoid|monstrosity|ooze|plant|swarm|undead)\b.{0,80}?"
    r"\b(lawful|neutral|chaotic|unaligned|good|evil|any)\b", re.I)
# Comma is required: bare "Elemental Evil" in lore must not anchor.
TYPE_FALLBACK_RE = re.compile(
    r"\b(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|"
    r"giant|humanoid|monstrosity|ooze|plant|swarm|undead)\b.{0,60}?,"
    r"\s*\b(lawful|neutral|chaotic|unaligned|good|evil|any)\b", re.I)


def is_anchor(block):
    t = fix(block["text"].replace("\n", " "))
    if len(t) > 220:
        return False
    return bool(TYPE_RE.search(t) or TYPE_FALLBACK_RE.search(t))


# Lenient "score (mod)" token: OCR turns "+" into "t"/".+"/";t", "-" into "~"/"L", "5" into "S", "0" into "O".
ABIL_TOK_RE = re.compile(r"\b(STR|DEX|CON|INT|WIS|CHA)\b|([\dlIOS|]{1,3})\s*[.,]?\s*\(\s*([^)\d]{0,3}?)\s*([\dlIOS|]{1,2})\s*[)}\]i]")
ABIL_ORDER = ["str", "dex", "con", "int", "wis", "cha"]


def _abil_num(tok):
    return int("".join({"l": "1", "I": "1", "|": "1", "O": "0", "S": "5"}.get(c, c) for c in tok))


def parse_abilities(seg_blocks, name):
    """Six ability scores read label by label. Labels and "score (mod)" pairs are streamed in block order; each pair
    goes to the oldest label still waiting for one (the text layer splits the row into blocks in varying ways, e.g.
    "STR" | "11 (+0) DEX 16 (+3) CON ..." or "STR DEX CON INT WIS 28 (+9) 10 (+0) ..."). A score whose printed
    modifier disagrees is refused unless VERIFIED_ABILITY_FIXES holds the page-image value; missing scores must come
    from that table too."""
    got, pending = {}, []
    for b in seg_blocks:
        t = fix(b["text"].replace("\n", " "))
        for m in ABIL_TOK_RE.finditer(t):
            if m.group(1):
                if m.group(1).lower() not in got and m.group(1).lower() not in pending:
                    pending.append(m.group(1).lower())
            elif pending:
                neg = bool(re.search(r"[-~L]", m.group(3))) and "+" not in m.group(3)
                got[pending.pop(0)] = (_abil_num(m.group(2)), _abil_num(m.group(4)) * (-1 if neg else 1))
        if len(got) == 6:
            break
    fixes = VERIFIED_ABILITY_FIXES.get(name, {})
    out = {}
    for a in ABIL_ORDER:
        if a in fixes:
            out[a] = fixes[a]
            continue
        if a not in got:
            raise ValueError(f"{name}: ability {a} unreadable in the text layer; add it to VERIFIED_ABILITY_FIXES from the page image")
        score, pmod = got[a]
        if (score - 10) // 2 != pmod:
            raise ValueError(f"{name}: ability {a} read as {score} ({pmod:+d}); score and printed modifier disagree (OCR?)")
        out[a] = score
    stale = [a for a in fixes if a in got and got[a][0] == fixes[a]]
    if stale:
        warn(f"{name}: VERIFIED_ABILITY_FIXES {stale} equal the text layer now; drop them")
    return out


def parse_stat(seg_blocks, name, page):
    """Header fields of one stat block (everything up to the Challenge line) plus the raw body text after it."""
    txt = [fix(b["text"].replace("\n", " ")) for b in seg_blocks]
    ch_idx = next((i for i, t in enumerate(txt) if re.search(r"Challenge\s*[\d/ lI]+\s*\(", t)), None)
    if ch_idx is None:
        raise ValueError(f"{name} p{page}: no Challenge line")
    abil_only = lambda t: bool(re.fullmatch(r"(?:\s*(?:STR|DEX|CON|INT|WIS|CHA)\b|\s*[\dlIOS|]{1,3}\s*[.,]?\s*[({][^)}\]]{0,6}[)}\]i]?)+\s*", t))
    head_txt = txt[:ch_idx + 1] + [t for t in txt[ch_idx + 1:] if abil_only(t)]
    full = "\n".join(head_txt)
    e = {"name": name, "aliases": ["Succubus", "Incubus"] if name == "Succubus/Incubus" else []}
    tl = next((t for t in txt if TYPE_RE.search(t) or TYPE_FALLBACK_RE.search(t)), None)
    if tl is None and name in VERIFIED_TYPE_LINES:
        tl = VERIFIED_TYPE_LINES[name]
    if tl is None:
        raise ValueError(f"{name} p{page}: no type line")
    # "<Size> <type> (<tags>), <alignment>", read from the size word on (the display heading may be merged in front,
    # e.g. "GIANT OWL Large beast, neutral"). "Medium swarm of Tiny beasts" is stored as type beast, tag swarm.
    tm = re.search(r"\b(tiny|small|medium|large|huge|gargantuan)[\s']+(?:(swarm)\s*of\s*tiny\s+beasts|"
                   r"(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|"
                   r"ooze|plant|undead))\s*(\(([^)]*)\))?\s*,?\s*(.+)$", tl, re.I | re.S)
    if not tm:
        raise ValueError(f"{name} p{page}: unreadable type line {tl!r}")
    e["size"] = tm.group(1).lower()
    e["type"] = "beast" if tm.group(2) else tm.group(3).lower()
    tags = ["swarm"] if tm.group(2) else []
    if tm.group(5):
        tags += [p.strip(" ()").lower() for p in re.split(r",|\band\b", tm.group(5)) if p.strip(" ()")]
    e["tags"] = tags
    e["alignment"] = re.sub(r"\s+", " ", tm.group(6).replace("\u00b7", "-")).strip(" .,()\"'").lower()
    acm = re.search(r"Armor Class\s*([\dlI](?: ?[\dlI])?)(?![\d])[\s.]*(?:\((.+?)\))?", full)
    e["ac"] = {"value": grab_int(acm.group(1))}
    if acm.group(2):
        e["ac"]["note"] = clean_ac_note(acm.group(2))
    # printed text after the AC's parenthesis, up to "Hit Points", joins the note after "; " (same rule as mm-1/mm-2)
    ac_rest = clean_ac_note(full[acm.end():full.find("Hit Points", acm.end())]).strip(" ,;")
    if re.search(r"[a-z]{3}", ac_rest):  # stray OCR marks (Baboon, Water Weird, Wyvern) are not text
        e["ac"]["note"] = (e["ac"]["note"] + "; " if e["ac"].get("note") else "") + ac_rest
    hpm = re.search(r"Hit Points\s*([\d lI|]+)\s*\((.+?)\)", full)
    dice = clean_dice(hpm.group(2))
    if dice is None:
        raise ValueError(f"{name}: bad HP dice {hpm.group(2)!r}")
    e["hp"] = {"average": grab_int(hpm.group(1)), "dice": dice}
    spm = re.search(r"Speed\s*(.+?)(?=(?:STR|DEX|CON|INT|WIS|CHA)\b|Saving Throws"
                    r"|Skills|Damage|Senses|Languages|Challenge|$)", full, re.S)
    e["speed"] = parse_speed(spm.group(1) if spm else "")
    e["abilities"] = parse_abilities(seg_blocks, name)
    svm = re.search(r"Saving Throws\s*(.+?)(?=Skills|Damage|Condition|Senses|Languages|Challenge|$)", full, re.S)
    e["saves"] = {}
    for k, v in parse_bonus_list(svm.group(1) if svm else "").items():
        k2 = re.sub(r"[^a-z]", "", k.lower().replace("l", "i") if k.lower().startswith("l") else k.lower())[:3]
        if k2 not in ("str", "dex", "con", "int", "wis", "cha"):
            raise ValueError(f"{name}: unreadable saving throw {k!r}")
        e["saves"][k2] = v
    skm = re.search(r"Skills\s*(.+?)(?=Damage|Condition|Senses|Languages|Challenge|$)", full, re.S)
    e["skills"] = {}
    for k, v in parse_bonus_list(skm.group(1) if skm else "").items():
        k2 = SKILL_NAMES.get(re.sub(r"[^a-z]", "", k.lower()))
        if k2 is None:
            raise ValueError(f"{name}: unreadable skill {k!r}")
        e["skills"][k2] = v
    e["vulnerabilities"] = split_dmg(re.search(r"Damage Vulnerabilities\s*(.+?)(?="
        r"Damage|Senses|Languages|Challenge|Condition|$)", full, re.S))
    e["resistances"] = split_dmg(re.search(r"Damage Resistances?\s*(.+?)(?="
        r"Damage Imm|Senses|Languages|Challenge|Condition|$)", full, re.S))
    e["immunities"] = split_dmg(re.search(r"Damage Immunities\s*(.+?)(?="
        r"Condition|Senses|Languages|Challenge|$)", full, re.S))
    cim = re.search(r"Condition Immunities\s*(.+?)(?=Senses|Languages|Challenge|$)", full, re.S)
    e["conditionImmunities"] = split_dmg(cim)
    senses, pp = parse_senses(full)
    e["senses"] = senses
    e["passivePerception"] = pp if pp is not None else VERIFIED_PASSIVE_PERCEPTION.get(name)
    if e["passivePerception"] is None:
        raise ValueError(f"{name}: passive Perception unreadable; add it to VERIFIED_PASSIVE_PERCEPTION from the page image")
    if pp is not None and name in VERIFIED_PASSIVE_PERCEPTION:
        warn(f"{name}: VERIFIED_PASSIVE_PERCEPTION not needed any more")
    e.update(header_lists(body_normalize(full)))
    lgm = None
    crm = re.search(r"Challenge\s*([\d/ lI|]+?)\s*\(\s*([\dlIOS ,.]+?)\s*XP\s*\)", full)
    if name in VERIFIED_CHALLENGE:
        if crm:
            warn(f"{name}: VERIFIED_CHALLENGE not needed any more")
        e["cr"], e["xp"] = VERIFIED_CHALLENGE[name]
    elif not crm:
        raise ValueError(f"{name}: Challenge line unreadable; add it to VERIFIED_CHALLENGE from the page image")
    else:
        e["cr"] = re.sub(r"\s", "", crm.group(1)).replace("l", "1").replace("I", "1").replace("|", "1")
        e["xp"] = grab_int(re.sub(r"[ ,.]", "", crm.group(2)))
    # body: the rest of the Challenge block and every later block except ability-score fragments and drop-cap debris
    body = [re.split(r"XP\s*\)", txt[ch_idx], maxsplit=1)[-1].strip()]
    for b, t in zip(seg_blocks[ch_idx + 1:], txt[ch_idx + 1:]):
        if float(b.get("size", 9) or 9) < 6.5:
            for rx, vtext in KEEP_SMALL:
                km = re.search(rx, t)
                if km:
                    body.append(vtext or t[km.start():])  # stat-block text that only exists as a tiny hidden OCR block
                    break
            continue
        if abil_only(t) or re.fullmatch(r"\d+", t):
            continue
        body.append(t)
    if name in VERIFIED_BODY_INSERT:
        body.insert(1, VERIFIED_BODY_INSERT[name])  # just after the Challenge line, before ACTIONS
    return e, "\n".join(x for x in body if x)


SKILL_NAMES = {k.replace(" ", ""): k.title().replace(" Of ", " of ") for k in (
    "acrobatics", "animal handling", "arcana", "athletics", "deception", "history", "insight", "intimidation",
    "investigation", "medicine", "nature", "perception", "performance", "persuasion", "religion", "sleight of hand",
    "stealth", "survival")}


def parse_speed(s):
    out = {}
    parts = [p.strip() for p in s.split(",") if p.strip()]
    first = True
    for p in parts:
        m = re.search(r"(\d(?: ?\d)*)\s*ft", p)
        if not m:
            continue
        v = grab_int(m.group(1))
        k = next((k for k in ["fly", "swim", "climb", "burrow"] if k in p.lower()),
                 None)
        if k is None and first:
            k = "walk"
        if k:
            out[k] = v
        first = False
    if "(hover)" in s:
        out["hover"] = 1
    if "walk" not in out and out:
        out["walk"] = 0
    return out


def parse_bonus_list(s):
    out = {}
    for p in re.split(r",|\band\b", s):
        m = re.search(r"([A-Za-z() /]+?)\s*\+([\d ]+)", p)
        if m:
            out[m.group(1).strip()] = grab_int(m.group(2))
    return out


def split_dmg(m):
    if not m:
        return []
    s = (m.group(1) if hasattr(m, "group") else m)
    s = re.sub(r";\s*", ";", s)
    out = []
    for chunk in s.split(";"):
        for p in re.split(r",|\band\b", chunk):
            p = p.strip().rstrip(".")
            if not p or p.lower() in ("languages",):
                continue
            pm = re.match(r"^(nonmagical|non magical)\s+(.+)$", p, re.I)
            if pm:
                p = f"{pm.group(2).strip()} (nonmagical)"
            if p:
                out.append(p)
    return out


def parse_senses(full):
    m = re.search(r"Senses\s*(.+?)(?=Languages|Challenge|$)", full, re.S)
    if not m:
        return [], None
    s = re.split(r"\n(?=(?:STR|DEX|CON|INT|WIS|CHA|ACTIONS|LEGENDARY|LAIR|REGIONAL|REACTIONS|Languages|Challenge|VARIANT)\b)", m.group(1), maxsplit=1)[0]
    pp = None
    # OCR splits words inside "passive Perception" ("Pe rce ption"); allow spaces between letters.
    pm = re.search(r"passive\s*" + r"\s*".join("Perception") + r"\s*([\dlI]{1,2})(?![\w])", s)
    if pm:
        pp = grab_int(pm.group(1))
        s = s[:pm.start()] + s[pm.end():]
    senses = [p.strip().rstrip(".") for p in s.split(",") if p.strip().rstrip(".")]
    senses = [re.sub(r"(\d)\s*ft", r"\1 ft.", s) for s in senses]
    return senses, pp


# Stat blocks whose text continues in the page's other column below a run of lore text, so the block-order
# segmentation stops early (each checked against the rendered page image): the segment is cut at the first block
# matching `stop` (an art caption) and extended with the blocks from the first one matching `cont` to the page end.
VERIFIED_BODY_INSERT = {  # stat-block text that is missing from the text layer altogether, read from the page image
    # p324: the top of the right column (Giant Bat traits) has no text layer
    "Giant Bat": "Echolocation. The bat can't use its blindsight while deafened.\nKeen Hearing. The bat has advantage on Wisdom (Perception) checks that rely on hearing.",
}
KEEP_SMALL = [  # tiny (<6.5pt) hidden-OCR blocks that hold real stat-block text: (regex, None = keep the OCR text from the match | text read from the page image)
    (r"Charge\.\s*\S?\s*[lI]f the e\S?k moves", None),  # Elk Charge, p323 (OCR repaired in RE_BODY_SUBS, checked on the page image)
    # Constrictor Snake, p321: two overlapping garbled OCR blocks; the second ("1 (,ld8 + 2) ...") is dropped and this text is read from the image
    (r"Constrict: Melee Weapon Attack: \+4", "Constrict. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 6 (1d8 + 2) bludgeoning damage, and the target is grappled (escape DC 14). Until this grapple ends, the creature is restrained, and the snake can't constrict another target."),
]
SEG_STOP = {  # stat block bodies that run straight into the next monster's lore text
    "Stirge": r"^Succubi and incubi inhabit",  # p285: Succubus/Incubus lore follows Blood Drain
    "Swarm of Bats": r"^THE NATURE OF SWARMS",  # p338: swarm lore sidebar
    "Swarm of Poisonous Snakes": r"^Different kinds of insects",  # p339: insect-swarm variant sidebar (extracted as variants of Swarm of Insects)
    "Giant Poisonous Snake": r"^VARIANT: DISEASED GIANT RATS",  # p328: Giant Rat variant sidebar (no index entry; not extracted)
}
SEG_DROP = {  # sidebar blocks that sit inside a stat block's column: drop [start, end)
    "Vampire Spawn": (r"^VAMinRES", r"^Vampire Weaknesses"),  # p299: vampire warrior/spellcaster variant sidebar (no index entry; not extracted)
}
SEG_CONTINUE = {
    "Tarrasque": (r"^TARRASQ\.UE$", r"^Claw\. Melee Weapon Attack"),  # p287: Claw..Chomp sit in the right column
    "Umber Hulk": (r"^UM.ER HULK", r"^nothing\. On a 5"),          # p293: Confusing Gaze ends, Tunneler/actions in the right column
}


def build_segments(pgs):
    d = {p["page"]: p for p in pgs}
    segs = {}
    for page in range(FIRST, LAST + 1):
        if page not in NAMES or not NAMES[page]:
            continue
        blocks = d[page]["blocks"]
        if page == 317:
            # The Zombie template's heading/type lines were lost in
            # extraction (p316 ends with lore, p317 starts with its AC
            # line); Ogre Zombie's heading is likewise missing. The three
            # stat blocks tile p317 with no gaps.
            zb = next(i for i, b in enumerate(blocks)
                      if re.search(r"Armor Class\s*8\b", fix(
                          b["text"].replace("\n", " "))))
            og = next(i for i, b in enumerate(blocks)
                      if re.match(r"^Large undead", fix(
                          b["text"].replace("\n", " ")).strip()))
            beh = next(i for i, b in enumerate(blocks)
                        if "BEHOLDER ZOMBIE" in fix(
                            b["text"].replace("\n", " ")))
            segs["Zombie"] = (page, blocks[zb:og])
            segs["Ogre Zombie"] = (page, blocks[og:beh - 1])
            segs["Beholder Zombie"] = (page, blocks[beh - 1:])
            continue
        anchors = [i for i, b in enumerate(blocks) if is_anchor(b)]
        if len(anchors) != len(NAMES[page]):
            warn(f"p{page}: {len(anchors)} anchors for {NAMES[page]}")
            print(f"ANCHOR MISMATCH p{page}: got {anchors}")
            for i, b in enumerate(blocks):
                t = fix(b["text"].replace("\n", " "))
                print(f"   [{i}] {t[:90]}")
            continue
        ch_idx = [next((i for i in range(a, len(blocks))
                        if re.search(r"Challenge\s*[\d/ ]", fix(
                            blocks[i]["text"].replace("\n", " ")))),
                       None) for a in anchors]
        for k, name in enumerate(NAMES[page]):
            start = anchors[k]
            if k + 1 < len(anchors):
                end = anchors[k + 1]
                pb = blocks[end - 1]
                pt = fix(pb["text"].replace("\n", " "))
                if float(pb.get("size", 9) or 9) >= 11.0 and len(pt) < 60:
                    end -= 1  # next entry's display heading, not our text
            else:
                end = len(blocks)
                j = ch_idx[k]
                if j is not None:
                    for i in range(j + 1, len(blocks)):
                        t = fix(blocks[i]["text"].replace("\n", " "))
                        if float(blocks[i]["size"]) >= 9.3:
                            end = i
                            break
            seg = blocks[start:end]
            if k + 1 == len(anchors) and page < LAST and NAMES.get(page + 1) is not None:
                nb = d[page + 1]["blocks"]
                na = [i for i, b in enumerate(nb) if is_anchor(b)]
                lim = na[0] if na else len(nb)
                extra = []
                for i in range(lim):
                    t = fix(nb[i]["text"].replace("\n", " "))
                    if re.fullmatch(r"\d+", t) or len(t) < 4:
                        continue
                    if float(nb[i]["size"]) >= 9.0:
                        break
                    extra.append(nb[i])
                seg = seg + extra
            if name in SEG_CONTINUE:
                stop, cont = SEG_CONTINUE[name]
                ftxt = [fix(b["text"].replace("\n", " ")).strip() for b in blocks]
                si = next(i for i, b in enumerate(seg) if re.match(stop, fix(b["text"].replace("\n", " ")).strip()))
                ci = next(i for i, x in enumerate(ftxt) if re.match(cont, x))
                seg = seg[:si] + [b for b, x in zip(blocks[ci:], ftxt[ci:])
                                  if not re.fullmatch(r"\d+", x) and float(b.get("size", 9) or 9) < 9.3]
            if name in SEG_DROP:
                a_rx, b_rx = SEG_DROP[name]
                st = [fix(b["text"].replace("\n", " ")).strip() for b in seg]
                ai = next(i for i, x in enumerate(st) if re.match(a_rx, x))
                bi = next(i for i, x in enumerate(st) if i > ai and re.match(b_rx, x))
                seg = seg[:ai] + seg[bi:]
            if name in SEG_STOP:
                si = next(i for i, b in enumerate(seg) if re.match(SEG_STOP[name], fix(b["text"].replace("\n", " ")).strip()))
                seg = seg[:si]
            segs[name] = (page, seg)
    return segs


INDEX_LINE_FIXES = {  # index lines the text layer garbles, read from the page image
    "Ultrolot h. 31~": "Ultroloth, 314",  # p353 image: "Ultroloth, 314"
}


def parse_index(pgs):
    names = []
    for p in pgs:
        if p["page"] not in (352, 353):
            continue
        for b in p["blocks"]:
            for line in b["text"].split("\n"):
                line = INDEX_LINE_FIXES.get(line.strip(), line.strip())
                if "," in line:
                    nm, pg = line.rsplit(",", 1)
                else:
                    # OCR sometimes renders the separator as a period
                    # ("Lion. 33 1"); require trailing page digits.
                    m = re.match(r"^(.+?)\.\s*([\d][\d ]*)$", line)
                    if not m:
                        continue
                    nm, pg = m.group(1), m.group(2)
                nm = fix(nm).strip(" .")
                pgc = pg.replace(" ", "").replace("l", "1").replace("I", "1")
                pgc = re.sub(r"[^0-9]", "", pgc)
                if not nm or not pgc:
                    continue
                if 260 <= int(pgc) <= 350:
                    names.append(nm)
    return names


# ==== shared check/body code: kept identical in monsters-mm-3.py and monsters-mm-4.py (adapted from monsters-mm-2.py) ====
BODY_SUBS = [  # OCR repairs for stat-block body text (from monsters-mm-2.py, plus entries for these pages)
    ("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"'), ("–", "-"), ("—", "-"),
    ("‐", "-"), ("−", "-"), ("·", ""),
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"), ("(1Sd6)", "(15d6)"), ("c/oudki/1", "cloudkill"), ("anima/friendship", "animal friendship"),
    ("lesserrestoratlon", "lesser restoration"), ("enlargejreduce", "enlarge/reduce"), ("feather fall,jly", "feather fall, fly"), ("blindnessjdeafness", "blindness/deafness"), ("reach ,.0 ft.", "reach 10 ft."), ("10 f.t.", "10 ft."),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"), ("2fDay", "2/Day"),
    ("3Jday", "3/day"), ("1Jday", "1/day"), ("3jday", "3/day"), ("1jday", "1/day"), ("3fday", "3/day"),
    ("1fday", "1/day"), ("lfday", "1/day"), ("lJday", "1/day"), ("lJDay", "1/Day"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("Acti9ns", "Actions"), ("fail ed", "failed"), ("Me/f's", "Melf's"), ("Spe/lcasting", "Spellcasting"), ("(Siaad Form Only)", "(Slaad Form Only)"), ("regains l 0 hit points", "regains 10 hit points"), ("fireba /1", "fireball"), ("(ldlO", "(1d10"), ("cloudki/1", "cloudkill"), ("12thlevel", "12th-level"), ("(lOdlO)", "(10d10)"), ("banishment,Jreedom", "banishment, freedom"), ("Engulf The cube", "Engulf. The cube"), ("Engulf The shambling", "Engulf. The shambling"), ("dominate person,jly", "dominate person, fly"), ("innate.spellcasting ability i's", "innate spellcasting ability is"), ("(ldl2", "(1d12"), ("Sthlevel", "5th-level"),
    ("non magical", "nonmagical"), ("(Recharge 5-6}", "(Recharge 5-6)"), ("5- 6", "5-6"),
    ("bludgeon ing", "bludgeoning"), ("blind sight", "blindsight"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"), ("DkAGON", "DRAGON"), ("chaotiG", "chaotic"),
    ("neutrQ/", "neutral"), ("neutrQ", "neutral"), ("un~ligned", "unaligned"), ("huma~oid", "humanoid"),
    ("el~menial", "elemental"), ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"), ("clragon", "dragon"),
    ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"), ("Au ran", "Auran"), ("lgnan", "Ignan"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"), ("tnatural", "natural"), ("armo r", "armor"),
    ("iosing", "losing"), ("At wi ll", "At will"), ("lnt ", "Int "), ("lnt,", "Int,"), ("darkvision GO ft", "darkvision 60 ft"),
]
RE_BODY_SUBS = [
    (r"(\d)\s*[Jjf]\s*(\d)", r"\1/\2"),          # 80f320 / 150J600 -> 80/320
    (r"\bl(?=d\d)", "1"),                         # ld10 -> 1d10
    (r"\b[l1]\s*[fjJ/]\s*([dD])ay", r"1/\1ay"),     # lfday / 1fDay -> 1/day
    (r"\b(\d)\s*[fjJ]\s*([dD])ay", r"\1/\2ay"),     # 3jDay -> 3/Day
    (r"\blst level", "1st level"), (r"\blOth-level", "10th-level"),
    (r"\b1 5-foot", "15-foot"),                   # Copper Dragon Wyrmling "1 5-foot cone"
    (r"(\d)-\s+foot", r"\1-foot"),                # "90- foot cone"
    (r"(\d)foot\b", r"\1-foot"),                   # "120foot line"
    (r"(?<=\d)d\s*l(\d)", r"d1\1"),              # 2dl0 -> 2d10
    (r"\bll\b", "11"), (r"\blO\b", "10"),
    (r"\b(\d+)\s*d\s*(\d+)\s+(\d)\b(?=\s*[+)])", r"\1d\2\3"),  # 2d1 0 + -> 2d10 +
    (r"(\d)\s*d\s+(\d)", r"\1d\2"),               # 1 d4 / 1d 4 -> 1d4
    (r"\(\s*l\s+d\s*(\d)", r"(1d\1"),              # (l d8 -> (1d8
    (r"\((\d+)\s+d\s*(\d)", r"(\1d\2"),             # (1 d4 -> (1d4
    (r"(\d)\s*ft\.", r"\1 ft."),                 # 5ft. -> 5 ft.
    (r"\+\s+(\d)", r"+\1"), (r"(?<=[( ])-\s+(\d)", r"-\1"),
    (r"(\d) ,(\d{3})", r"\1,\2"),
    (r"[ \t]+", " "),
    (r"(\d+d\d+\s*[+-]\s*\d) (\d)\)", r"\1\2)"),       # (3d8 +1 0) -> (3d8 +10)
    (r"\b(slash|pierc|bludgeon|light|poison)\s(ing|ning|ous)\b", r"\1\2"),  # "slash ing damage"
    (r"\babi\s?lity\b", "ability"),
    (r"range 1 50/600", "range 150/600"),
    (r"range (\d+)\((\d+) ft\.,", r"range \1/\2 ft.,"),  # "range 80(320 ft." (Quadrone, Orc, Orc War Chief; images show '/')
    (r"Recharge \.5-6", "Recharge 5-6"),
    (r"one target\.\s+(11 \(2d6 ?\+ ?4\) bludgeoning)", r"one target. Hit: \1"),  # Shield Guardian fist: "Hit:" absent from text layer (p272 image)            # Pentadrone Paralysis Gas (p227 image)
    (r"(?s)plus 21 \(6d6\)\s*Hi\?.*?necrotic damage", "plus 21 (6d6) necrotic damage"),  # Mummy Lord: art overlay junk (p230)         # Gnoll Pack Lord longbow (checked on the page image)
    (r"(?m)^languages ", "Languages "),
    (r"for l minute", "for 1 minute"),  # Sprite shortbow (p284 image)
    (r"DC\s+l 0 Charisma", "DC 10 Charisma"),  # Sprite Heart Sight (p284 image)
    (r"On a '1 or 8", "On a 7 or 8"),  # Umber Hulk Confusing Gaze (p293 image)
    (r"spell save DC 1\.3\)", "spell save DC 13)"),  # Yuan-ti Malison (p310 image)
    (r"one target Hit:", "one target. Hit:"),  # Yuan-ti Abomination constrict (p309 image)
    (r"counterspeiiJear,fireball", "counterspell, fear, fireball"),  # Arcanaloth (p314 image)
    (r"\): ?\.(fire bolt|finger of death)", r"): \1"),  # Arcanaloth (p314 image)
    (r"dimension door,fear", "dimension door, fear"),  # Ultroloth (p315)
    (r"Weap'on Attack", "Weapon Attack"),  # Giant Lizard (p327)
    (r"mage armor,1' magic missile", "mage armor*, magic missile"),  # Archmage (p343 image)
    (r"counterspeii,Jly", "counterspell, fly"),  # Archmage (p343 image)
    (r"stoneskin'~", "stoneskin*"),  # Archmage (p343 image)
    (r"6th level \.\(1 slot\)", "6th level (1 slot)"),  # Archmage (p343 image)
    (r"\(l slot\)", "(1 slot)"),
    (r"range 80 ft\./320 ft\.", "range 80/320 ft."),  # Bandit light crossbow: book writes "80 ft./320 ft." (p344)
    (r"to hit, ranged 150/600 ft\.", "to hit, range 150/600 ft."),  # Scout longbow: book prints "ranged" (p350 image)
    (r"(?m)^Creatsword\.", "Greatsword."),  # Knight (p348 image)
    (r"counterspell,fireball,jly", "counterspell, fireball, fly"),  # Mage (p348 image)
    (r"\(at will\): fight, sacred flame", "(at will): light, sacred flame"),  # Priest (p349 image)
    (r"Sneak Attack \(1jTurn\)", "Sneak Attack (1/Turn)"),  # Spy (p350)
    (r"mind blank1< ", "mind blank* "),  # Archmage (p343 image)
    (r"1<The archmage casts", "*The archmage casts"),  # Archmage (p343 image)
    (r"Charge\.\s*\S?\s*[lI]f the ejk moves(.*?)then bits it", r"Charge. If the elk moves\1then hits it"),  # Elk (p323 image)
]


def _body_ell_digits(m):
    tok = m.group(1)
    return tok.replace("l", "1") if "l" in tok else tok


def body_normalize(t):
    for a, b in BODY_SUBS:
        t = t.replace(a, b)
    # OCR 'l' for '1' inside numbers: l3, lld8, (+l), ll
    t = re.sub(r"(?<![A-Za-z])([0-9l]*[0-9][0-9l]*|l+(?=d\d)|l{1,2}(?=\s*\(|\)))(?!(?!d\d)[A-Za-z])", _body_ell_digits, t)
    t = re.sub(r"(?<![A-Za-z])(l+)(?=d\d)", lambda m: "1" * len(m.group(1)), t)
    for pat, rep in RE_BODY_SUBS:
        t = re.sub(pat, rep, t)
    return t


HDR_LABELS = ["Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities",
              "Damage Resistances", "Damage Resistance", "Damage Immunities", "Condition Immunities", "Senses",
              "Languages", "Challenge"]
HDR_SUBS = [("fi re", "fire"), ("lightn ing", "lightning"), ("armo r", "armor"), ("natu ral", "natural"),
            ("Com mon", "Common"), ("Au ran", "Auran"), ("lgnan", "Ignan"), ("blind sight", "blindsight"),
            ("frighten ed", "frightened"), ("non magical", "nonmagical"),
            ("Pe rce ption", "Perception"), ("Pe rception", "Perception"), (" ,", ","), ("..", ".")]


def split_list(s):
    """Splits a damage/condition/language list on ';' and ','; a clause with 'from'/'that'/'but can't'/'while' stays
    whole (e.g. "bludgeoning, piercing, and slashing from nonmagical weapons")."""
    out = []
    for part in s.split(";"):
        part = " ".join(part.split()).strip().rstrip(".")
        if not part:
            continue
        if re.search(r"\bfrom\b|\bthat\b|but can't|but doesn't|\bwhile\b", part):
            m = re.match(r"(.*?),\s*(understands .*)$", part)
            if m:  # "Giant Eagle, understands Common ... but can't speak them": the leading languages are separate
                out.extend(x.strip() for x in m.group(1).split(",") if x.strip())
                part = m.group(2)
            out.append(re.sub(r"^and ", "", part))
        else:
            for q in re.split(r",\s*(?![^()]*\))", part):
                q = re.sub(r"^and ", "", q.strip()).strip().rstrip(".")
                q = re.sub(r"\s*[-.,;:~]{2,}.*$", "", q)
                if re.search(r"[A-Za-z]{3}", q):
                    out.append(q)
    return [" ".join(x.split()) for x in out]


def header_lists(text):
    """Vulnerabilities, resistances, immunities, condition immunities, senses and languages from the header text
    (each value runs to the next header label, so ability-score fragments the text layer interleaves are cut off)."""
    t = text
    for a, b in HDR_SUBS:
        t = t.replace(a, b)
    t = re.sub(r"(\d)\s*ft\b\.?", r"\1 ft.", t)
    t = re.sub(r"(?m)^languages\b", "Languages", t)
    # ability-score labels and "score (mod)" pairs that the text layer interleaves with the header lines
    t = re.sub(r"\b(STR|DEX|CON|INT|WIS|CHA)\b|\b[\dlIOS]{1,3}\s*[.,]?\s*[({]\s*[^)\d\s]{0,3}\s*[\dlIOS]{1,2}\s*[)}\]i]", " ", t)
    hits = []
    for lab in HDR_LABELS:
        for m in re.finditer(r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])", t):
            hits.append((m.start(), m.end(), lab))
    hits.sort()
    v = {}
    for i, (s0, e0, lab) in enumerate(hits):
        nxt = hits[i + 1][0] if i + 1 < len(hits) else len(t)
        v.setdefault(lab, t[e0:nxt].strip())
    out = {"vulnerabilities": split_list(v.get("Damage Vulnerabilities", "")),
           "resistances": split_list(v.get("Damage Resistances", v.get("Damage Resistance", ""))),
           "immunities": split_list(v.get("Damage Immunities", "")),
           "conditionImmunities": split_list(v.get("Condition Immunities", ""))}
    sen = " ".join(v.get("Senses", "").split())
    pp = re.search(r"passive\s*Perception", sen)
    sen = sen[:pp.start()] if pp else sen
    out["senses"] = []
    for x in re.split(r",\s*(?![^()]*\))", sen):
        x = re.sub(r"\.+", ".", x.strip(" ,"))
        if x.strip(" ."):
            out["senses"].append(x)
    lang = " ".join(v.get("Languages", "").split()).strip(" .")
    lang = re.sub(r"^[-\u2014\"' ]+$", "", lang)
    out["languages"] = split_list(re.sub(r",\s*(telepathy \d+ ft)\.?", r"; \1.", lang)) if lang else []
    return out


CR_XP_TABLE = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
               "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
               "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
               "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
               "28": 120000, "29": 135000, "30": 155000}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int",
             "wisdom": "wis", "charisma": "cha"}
SKILL_ABIL = {"acrobatics": "dex", "animal handling": "wis", "arcana": "int", "athletics": "str",
              "deception": "cha", "history": "int", "insight": "wis", "intimidation": "cha",
              "investigation": "int", "medicine": "wis", "nature": "int", "perception": "wis",
              "performance": "cha", "persuasion": "cha", "religion": "int", "sleight of hand": "dex",
              "stealth": "dex", "survival": "wis"}
HIT_DIE = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}


def amod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def clean_ac_note(n):
    for a, b in HDR_SUBS:
        n = n.replace(a, b)
    n = re.sub(r"(\d) (\d)", r"\1\2", n)
    n = re.sub(r"\)[\s\u00b7.'l]*$", ")", " ".join(n.split()))
    return re.sub(r"^[\s(\u00b7']+|[\s)\u00b7'.]+$", "", n)


def check_header(e):
    """Formula checks on the header fields of a finished entry; returns problem strings (empty = consistent)."""
    errs = [("missing " + k) for k in ("ac", "hp", "cr", "xp", "passivePerception") if e.get(k) is None]
    if errs or len(e.get("abilities", {})) != 6:
        return errs or ["abilities incomplete"]
    ab = e["abilities"]
    if e["xp"] != CR_XP_TABLE.get(e["cr"]):
        errs.append("CR %s vs XP %s" % (e["cr"], e["xp"]))
    hm = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", e["hp"]["dice"])
    if not hm:
        errs.append("bad hp dice %r" % e["hp"]["dice"])
    else:
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
            errs.append("hp avg %d vs %s" % (e["hp"]["average"], e["hp"]["dice"]))
        if bonus != n * amod(ab["con"]):
            errs.append("hp bonus %+d vs %d x con mod %+d" % (bonus, n, amod(ab["con"])))
        if d != HIT_DIE.get(e["size"]):
            errs.append("hit die d%d vs size %s" % (d, e["size"]))
    pb = prof_for_cr(e["cr"])
    for k, val in e["saves"].items():
        a = k.lower()
        if a not in ab:
            errs.append("unknown save %r" % k)
        elif val not in (amod(ab[a]) + pb, amod(ab[a]) + 2 * pb):
            errs.append("save %s %+d vs mod %+d pb %d" % (a, val, amod(ab[a]), pb))
    for k, val in e["skills"].items():
        a = SKILL_ABIL.get(k.lower())
        if a is None:
            errs.append("unknown skill %r" % k)
        elif val not in (amod(ab[a]) + pb, amod(ab[a]) + 2 * pb):
            errs.append("skill %s %+d vs mod %+d pb %d" % (k.lower(), val, amod(ab[a]), pb))
    perc = {k.lower(): v for k, v in e["skills"].items()}.get("perception", amod(ab["wis"]))
    if 10 + perc != e["passivePerception"]:
        errs.append("passive Perception %d vs %d" % (e["passivePerception"], 10 + perc))
    sc = e.get("spellcasting")
    if sc:
        m = amod(ab[sc["ability"]])
        if sc.get("dc") is not None and sc["dc"] != 8 + pb + m:
            errs.append("spell DC %d vs 8+pb %d+%s mod %+d" % (sc["dc"], pb, sc["ability"], m))
        if sc.get("attackBonus") is not None and sc["attackBonus"] != pb + m:
            errs.append("spell attack %+d vs pb %d+%s mod %+d" % (sc["attackBonus"], pb, sc["ability"], m))
    return errs


def parse_attack_raw(raw):
    """Attack mechanics from a raw action slice: kind, to-hit, reach/range, damage dice/type (printed average checked)."""
    m = re.search(r"(Melee or Ranged|Melee|Ranged)\s+(Weapon|Spell)\s+Attack\s*:\s*([+-])\s*(\d+)\s*to\s*hit,?\s*"
                  r"(.*?)Hit\s*:\s*(.*)", raw, re.S)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    hdr, hit = " ".join(m.group(5).split()), " ".join(m.group(6).split())
    atk = {"kind": kind, "toHit": int(m.group(4)) * (-1 if m.group(3) == "-" else 1)}
    rm = re.search(r"reach (\d+) ft", hdr)
    if rm:
        atk["reach"] = "%s ft." % rm.group(1)
    gm = re.search(r"range (\d+)(?:/(\d+))? ft", hdr)
    if gm:
        atk["range"] = "%s/%s ft." % (gm.group(1), gm.group(2)) if gm.group(2) else "%s ft." % gm.group(1)
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0]
    first = re.split(r",\s*or\s", first, maxsplit=1)[0]  # "..., or 8 (1d10 + 3) slashing damage if used with two hands"
    # damage dealt only through a saving throw ("..., and the target must make a DC 11 Constitution saving throw, taking
    # 9 (2d8) poison damage on a failed save") is not hit damage: it stays in the rider (Giant Spider p328, Scorpion p337)
    first = re.split(r",?\s*(?:and\s+)?(?:the\s+target|each\s+creature|that\s+creature)\s+(?:must|makes)\b|\bsaving\s+throw\b", first, maxsplit=1)[0]
    dmg = []
    for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage", first):
        dmg.append({"dice": re.sub(r"\s+", "", dm.group(2)), "type": dm.group(3), "avg": int(dm.group(1))})
    if not dmg:  # flat damage, e.g. "Hit: 1 piercing damage"
        fm = re.match(r"\s*(\d+)\s+([a-z]+)\s+damage", first)
        if fm:
            dmg.append({"dice": fm.group(1), "type": fm.group(2), "avg": int(fm.group(1))})
    atk["damage"] = dmg
    vm = re.search(r",\s*or\s+\d+\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage\s+if\s+used\s+with\s+two\s+hands", hit)
    if vm:  # versatile weapon: the two-handed damage becomes the attack's rider text
        atk["_versatile"] = "or %s %s damage if used with two hands" % (re.sub(r"\s+", "", vm.group(1)), vm.group(2))
    atk["_hit"] = hit
    atk["_spell"] = m.group(2) == "Spell"
    return atk


def parse_save_raw(raw):
    m = re.search(r"DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw", raw)
    if not m:
        return None
    return {"ability": ABIL_FULL[m.group(2).lower()], "dc": int(m.group(1))}


def parse_name_paren(paren):
    m = re.search(r"(Recharge[s]? [^)]*|\d/Day[^)]*)", paren, re.I)
    if not m:
        return None
    r = m.group(1)
    dm = re.match(r"(\d)/Day", r, re.I)
    if dm:
        return "%s/day" % dm.group(1)
    rm = re.match(r"Recharge (\d(?:\s*-\s*\d)?)$", r.strip())
    if rm:  # engine convention: a recharge roll is stored as "5-6" / "6"
        return re.sub(r"\s+", "", rm.group(1))
    return r.replace("Recharges after a", "Recharge after a").strip()


SPELL_HEAD = re.compile(r"(At will|\d/day(?: each)?|Can\s?trips? \(at[ -]will\)|\d+(?:st|nd|rd|th) level \(\d+ slots?\))\s*:", re.I)


def parse_spells_raw(raw):
    flat = " ".join(raw.split())
    am = re.search(r"spe[il]{2}\s*casting ability is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)", flat)
    if not am:
        return None
    out = {"ability": ABIL_FULL[am.group(1).lower()]}
    dm = re.search(r"(?:spell )?save DC (\d+)", flat)
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"([+-]\d+) to hit wit[hn] spell attacks", flat)
    if tm:
        out["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level spell\s*caster", flat)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    out.update({"atWill": [], "perDay": {}, "bySlotLevel": {}})
    heads = list(SPELL_HEAD.finditer(flat))
    for i, h in enumerate(heads):
        body = flat[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(flat)]
        names = [s.strip(" .*") for s in body.split(",") if s.strip(" .*")]
        lab = h.group(1).lower()
        if lab == "at will" or re.match(r"can\s?trips? \(at[ -]will\)", lab):
            out["atWill"] += names
        elif "/day" in lab:
            out["perDay"].setdefault(lab.split(" ")[0], []).extend(names)
        else:
            sm = re.match(r"(\d+)\w\w level \((\d+) slots?\)", lab)
            out["bySlotLevel"][sm.group(1)] = {"slots": int(sm.group(2)), "spells": names}
    return out


def compare_spells(parsed, spec):
    out = []
    norm = lambda l: [re.sub(r"[^a-z]", "", s.lower()) for s in l]  # letters only: the text layer splits words ("flam e")
    for k in ("ability", "dc", "attackBonus", "casterLevel"):
        if parsed.get(k) != spec.get(k):
            out.append("%s %r vs %r" % (k, parsed.get(k), spec.get(k)))
    if norm(parsed.get("atWill", [])) != norm(spec.get("atWill", [])):
        out.append("atWill %r vs %r" % (parsed.get("atWill"), spec.get("atWill")))
    for k in sorted(set(parsed.get("perDay", {})) | set(spec.get("perDay", {}))):
        if norm(parsed.get("perDay", {}).get(k, [])) != norm(spec.get("perDay", {}).get(k, [])):
            out.append("perDay %s %r vs %r" % (k, parsed.get("perDay", {}).get(k), spec.get("perDay", {}).get(k)))
    for k in sorted(set(parsed.get("bySlotLevel", {})) | set(spec.get("bySlotLevel", {}))):
        a, b = parsed.get("bySlotLevel", {}).get(k), spec.get("bySlotLevel", {}).get(k)
        if not a or not b or a["slots"] != b["slots"] or norm(a["spells"]) != norm(b["spells"]):
            out.append("slot %s %r vs %r" % (k, a, b))
    return out


def num_tokens(s):
    return set(re.findall(r"\d+", s))


def attack_text(atk, spell=False):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join("%s %s" % (d["dice"], d["type"]) for d in atk["damage"])
    t = "%s %s attack, %+d to hit, %s. Hit: %s damage." % (kind, "spell" if spell else "weapon", atk["toHit"],
                                                         " or ".join(w.rstrip(".") for w in where), dmg)
    if atk.get("extra", "").startswith("or "):
        t = t[:-1] + ", " + atk["extra"].rstrip(".") + "."
    elif atk.get("extra"):
        t += " " + atk["extra"][0].upper() + atk["extra"][1:].rstrip(".") + "."
    return t


SECTIONS = ("traits", "actions", "bonusActions", "reactions", "legendary")


def build_body(name, body, sm, e, anchors, accept, problems):
    """Traits/actions/reactions/legendary actions of entry `e` from its raw stat-block body text, following the authored
    spec `sm` (summaries file): each authored item name is located in order in `body`, its raw slice runs to the next
    name, mechanics (attack, save, recharge, legendary cost) are parsed from the slice, and the free text is the authored
    own-words text (attack text without authored text is generated from the mechanics plus the authored rider).
    Typo guard: every number in authored text must occur in the item's raw slice (or its opts "nums")."""
    pos, located = 0, []
    for sec in SECTIONS:
        for spec in sm.get(sec, []):
            anc = anchors.get("%s|%s" % (name, spec[0]), spec[0])
            mm = re.search(re.escape(anc).replace(r"\ ", r"\s+") + r"\s*(\([^)]*\))?\s*[.:]", body[pos:])
            if not mm:
                problems.append("%s: %s %r not found" % (name, sec, anc))
                continue
            located.append((sec, spec, pos + mm.start(), pos + mm.end(), mm.group(1) or ""))
            pos += mm.end()
    secs = {k: [] for k in SECTIONS}
    pb = prof_for_cr(e["cr"])
    for j, (sec, spec, st, ne, paren) in enumerate(located):
        end = located[j + 1][2] if j + 1 < len(located) else len(body)
        raw = re.split(r"\n\s*(?:LEGENDARY\s*ACTIONS|REACTIONS|ACTIONS|LAIR\s*ACTIONS|REGIONAL\s*EFFECTS)\s*\n", body[ne:end], flags=re.I)[0]
        raw = re.split(r"VARIANT\s*:", raw)[0]
        nm, txt = spec[0], spec[1]
        opts = spec[2] if len(spec) > 2 else {}
        a = {"name": opts.get("display", nm)}
        rec = opts.get("recharge") or parse_name_paren(paren)
        if rec:
            a["recharge"] = rec
        cost = re.search(r"Costs (\d) Actions", paren)
        if cost:
            a["cost"] = int(cost.group(1))
        atk = parse_attack_raw(raw) if sec != "traits" and not opts.get("noAttack") else None
        spell_atk = False
        if atk:
            atk.pop("_hit")
            spell_atk = atk.pop("_spell")
            versatile = atk.pop("_versatile", None)
            for d in atk["damage"]:
                av = d.pop("avg")
                if dice_avg(d["dice"]) != av and "_avg %s %d" % (nm, av) not in accept:
                    problems.append("%s %s: damage avg %d vs %s; accept as '_avg %s %d'" % (name, nm, av, d["dice"], nm, av))
            atk.update(opts.get("attack", {}))
            if not atk["damage"]:
                problems.append("%s %s: attack without damage" % (name, nm))
            if opts.get("extra") or versatile:
                atk["extra"] = opts.get("extra") or versatile
            a["attack"] = atk
            ok_hit = {pb + amod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
            if atk["toHit"] not in ok_hit and "_hit %s %+d" % (nm, atk["toHit"]) not in accept:
                problems.append("%s %s: to-hit %+d not PB+%s (%s); accept as '_hit %s %+d'" % (
                    name, nm, atk["toHit"], "any" if spell_atk else "STR/DEX", sorted(ok_hit), nm, atk["toHit"]))
            if atk["kind"] != "ranged" and not atk.get("reach") or atk["kind"] != "melee" and not atk.get("range"):
                problems.append("%s %s: %s attack lacks reach/range" % (name, nm, atk["kind"]))
        elif sec != "traits" and re.search(r"Weapon\s+Attack|Spell\s+Attack", raw) and not opts.get("noAttack"):
            problems.append("%s %s: attack text not parsed: %r" % (name, nm, " ".join(raw.split())[:140]))
        sv = parse_save_raw(raw) if sec != "traits" and not opts.get("noSave") else None
        if sv:
            if opts.get("saveEffect"):
                sv["effect"] = opts["saveEffect"]
            a["save"] = sv
            if sv["dc"] - 8 - pb not in {amod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, sv["dc"]) not in accept:
                problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, sv["dc"], nm, sv["dc"]))
        for dcm in re.finditer(r"DC\s*(\d+)", raw):  # every DC printed in the slice (escape DCs, trait saves)
            dc = int(dcm.group(1))
            if "escape DC" in raw[max(0, dcm.start() - 7):dcm.end()]:
                continue
            if re.match(r"\s*[A-Z][a-z]+\s*(?:\([A-Za-z ]+\)\s*)?check", raw[dcm.end():]):
                continue  # an ability check DC (e.g. "DC 20 Intelligence (Investigation) check"), not a save DC
            if dc - 8 - pb not in {amod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, dc) not in accept:
                problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, dc, nm, dc))
        for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)", raw):
            dice = re.sub(r"\s+", "", dm.group(2))
            if dice_avg(dice) != int(dm.group(1)) and "_avg %s %s" % (nm, dm.group(1)) not in accept:
                problems.append("%s %s: printed average %s vs %s; accept as '_avg %s %s'" % (name, nm, dm.group(1), dice, nm, dm.group(1)))
        if txt is None:
            if not atk:
                problems.append("%s %s: no text" % (name, nm))
                continue
            txt = attack_text(atk, spell_atk)
        a["text"] = txt
        bad = sorted(num_tokens(txt) - num_tokens(raw) - num_tokens(paren) - set(opts.get("nums", [])) - {"1"})
        if bad:
            problems.append("%s %s: text numbers %s not in raw slice %r" % (name, nm, bad, " ".join(raw.split())[:160]))
        if sv and str(sv["dc"]) not in num_tokens(txt):
            problems.append("%s %s: parsed DC %d not in text" % (name, nm, sv["dc"]))
        a["_raw"] = " ".join(raw.split())
        secs[sec].append(a)
    e["traits"] = [{"name": a["name"], "text": a["text"], "_raw": a["_raw"]} for a in secs["traits"]]
    e["actions"] = secs["actions"]
    e["bonusActions"] = secs["bonusActions"]
    e["reactions"] = secs["reactions"]
    if secs["legendary"]:
        lm = re.search(r"can\s+take\s+(\d)\s+legendary\s+actions", " ".join(body.split()))
        per = VERIFIED_LEGENDARY_COUNT.get(name) or (int(lm.group(1)) if lm else None)
        if per is None:
            problems.append("%s: legendary count not found; add it to VERIFIED_LEGENDARY_COUNT from the page image" % name)
            per = 0
        e["legendary"] = {"perRound": per, "actions": secs["legendary"]}
        if sm.get("legendaryIntro"):
            e["legendary"]["intro"] = sm["legendaryIntro"]
    elif "legendary" in e:
        del e["legendary"]
    sc_parsed = {}
    for a in secs["traits"]:
        if re.match(r"(Innate )?Spellcasting", a["name"]):
            for k2, v2 in (parse_spells_raw(a["_raw"]) or {}).items():
                if isinstance(v2, list):
                    sc_parsed.setdefault(k2, []).extend(v2)
                elif isinstance(v2, dict):
                    sc_parsed.setdefault(k2, {}).update(v2)
                elif a["name"].startswith("Spellcasting"):
                    sc_parsed[k2] = v2
                else:
                    sc_parsed.setdefault(k2, v2)
    if sm.get("spellcasting") or sc_parsed:
        if not sm.get("spellcasting"):
            problems.append("%s: spellcasting not authored; text layer gives %s" % (name, json.dumps(sc_parsed)))
        else:
            for d in compare_spells(sc_parsed, sm["spellcasting"]):
                if d not in sm.get("_spellAccept", []):
                    problems.append("%s: spells differ from text layer: %s" % (name, d))
            sc = json.loads(json.dumps(sm["spellcasting"]))
            for k in ("atWill", "perDay", "bySlotLevel"):
                sc.setdefault(k, [] if k == "atWill" else {})
            e["spellcasting"] = sc
    elif "spellcasting" in e:
        del e["spellcasting"]
    if sm.get("summary"):
        e["summary"] = sm["summary"]
    else:
        problems.append("%s: no summary" % name)
    if sm.get("environments"):
        e["environments"] = sm["environments"]


def build_lair(name, lair_raw, la, problems):
    """Authored lair actions / regional effects; numbers in the text must occur in the raw lair text."""
    rn = num_tokens(lair_raw)
    out = {"actions": [], "regionalEffects": []}
    for key in ("actions", "regionalEffects"):
        for item in la.get(key, []):
            bad = sorted(num_tokens(item[1]) - rn - {"1"})
            if bad:
                problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
            out[key].append({"name": item[0], "text": item[1]})
    return out


def strip_private(e):
    for sec in SECTIONS:
        items = e.get("legendary", {}).get("actions", []) if sec == "legendary" else e.get(sec, [])
        for a in items:
            a.pop("_raw", None)
    return e
# ==== end of shared code ====


class _Accept:
    """PRINTED_AS_IS entries of one monster; remembers which were used so stale ones are reported."""
    def __init__(self, name):
        self.name, self.items, self.used = name, PRINTED_AS_IS.get(name, {}), set()

    def __contains__(self, k):
        if k in self.items:
            self.used.add(k)
            return True
        return False


def page_text(by_page, pnos):
    return body_normalize("\n".join(fix(b["text"].replace("\n", " ")) for p in pnos for b in by_page[p]["blocks"]))


def main():
    check = os.environ.get("CHECK") == "1"
    pgs = pages(BOOK)
    by_page = {p["page"]: p for p in pgs}
    # independent count: "Armor Class" lines on the slice's pages (p343 holds one in the NPC customising text)
    ac_lines = sum(1 for page in range(FIRST, LAST + 1) for b in by_page[page]["blocks"]
                   if re.search(r"Armor Class\s*[\d lI]", fix(b["text"].replace("\n", " "))))
    expected_raw = parse_index(pgs)
    segs = build_segments(pgs)
    S = load_summaries(UNIT)
    monsters, anchors, lairs = S.get("monsters", {}), S.get("anchors", {}), S.get("lairs", {})
    entries, problems, accepts = [], [], []
    only = os.environ.get("ONLY")
    for name, (page, seg) in segs.items():
        if only and name not in only.split(","):
            continue
        try:
            e, body = parse_stat(seg, name, page)
        except ValueError as ex:
            problems.append(f"PARSE FAIL {name} p{page}: {ex}")
            continue
        for k, v in VERIFIED_FIXES.get(name, {}).items():
            e[k] = v
        e["source"] = {"book": BOOK, "page": page}
        body = body_normalize(body)
        acc = _Accept(name)
        accepts.append(acc)
        problems += [f"{name}: {x}" for x in check_header(e) if x not in acc]
        sm = monsters.get(name)
        if sm is None:
            problems.append(f"{name}: no summaries entry")
            if check:
                e["_body"] = body
                entries.append(e)
            continue
        build_body(name, body, sm, e, anchors, acc, problems)
        problems += [f"{name}: {x}" for x in check_header(e) if x.startswith("spell ") and x not in acc]
        if name in LAIR_PAGES:
            if name not in lairs:
                problems.append(f"{name}: lair not authored")
            else:
                e["lair"] = build_lair(name, page_text(by_page, LAIR_PAGES[name]), lairs[name], problems)
        if check:
            e["_body"] = body
        entries.append(e)
    if not only:
        entries += build_variants(entries, S, problems, by_page)
    for acc in accepts:
        for k in sorted(set(acc.items) - acc.used):
            problems.append(f"{acc.name}: PRINTED_AS_IS entry {k!r} no longer needed")

    # OCR splits index words ("Arch mage", "Swa rm of Quippers"); map each expected name to the entry whose name
    # matches once spaces are removed. "Diseased Giant Rat" is a variant paragraph inside Giant Rat (no stat block).
    by_squashed = {re.sub(r"[^a-z]", "", n.lower()): n for n in [x for v in NAMES.values() for x in v] + VARIANT_NAMES}
    exp = []
    for n in expected_raw:
        sq = re.sub(r"[^a-z]", "", n.lower())
        if sq == "diseasedgiantrat":
            continue
        hits = [by_squashed[sq]] if sq in by_squashed else [v for k, v in by_squashed.items() if k.endswith(sq)]
        if sq in ("succubus", "incubus"):
            hits = ["Succubus/Incubus"]
        if len(hits) != 1:
            problems.append(f"index name {n!r} matches {hits}")
        else:
            exp.append(hits[0])
    for p in problems:
        print("PROBLEM", p)
    print(f"entries={len(entries)} index names={len(set(exp))} stat blocks (AC lines)={ac_lines - 1} problems={len(problems)}")
    for w in WARN:
        print("WARN:", w)
    if check:
        json.dump(entries, open(os.environ.get("CHECK_OUT", "/tmp/mm4_check.json"), "w"), indent=1)
        return
    if problems:
        raise SystemExit(f"{len(problems)} problems; not writing")
    write_unit("monsters", UNIT, [BOOK], exp, [strip_private(e) for e in entries])


def build_variants(entries, S, problems, by_page):
    """Entries the book prints as a variant of another stat block (summaries "variants"): the base entry is cloned,
    header fields in "set" replace the base values (read from the variant text on "page"), and traits/actions are
    dropped or added. Numbers in added text must occur on the variant's page."""
    out = []
    by_name = {e["name"]: e for e in entries}
    for vname, v in S.get("variants", {}).items():
        base = by_name.get(v["of"])
        if base is None:
            problems.append(f"variant {vname}: base {v['of']} missing")
            continue
        raw = page_text(by_page, [v["page"]])
        ve = json.loads(json.dumps(base))
        ve["name"], ve["aliases"] = vname, v.get("aliases", [])
        ve["source"] = {"book": BOOK, "page": v["page"]}
        for k, val in v.get("set", {}).items():
            ve[k] = val
        for sec in ("traits", "actions"):
            drop = set(v.get("drop" + sec.title(), []))
            missing = drop - {t["name"] for t in ve[sec]}
            if missing:
                problems.append(f"variant {vname}: no {sec} {sorted(missing)} to drop")
            ve[sec] = [t for t in ve[sec] if t["name"] not in drop]
            for item in v.get("add" + sec.title(), []):
                nm, txt = item[0], item[1]
                opts = item[2] if len(item) > 2 else {}
                bad = sorted(num_tokens(txt) - num_tokens(raw) - set(opts.get("nums", [])) - {"1"})
                if bad:
                    problems.append(f"variant {vname} {nm}: numbers {bad} not on p{v['page']}")
                a = {"name": nm, "text": txt}
                for k in ("attack", "save", "recharge"):
                    if k in opts:
                        a[k] = opts[k]
                ve[sec].append(a if sec == "actions" else {"name": nm, "text": txt})
        acc = _Accept(vname)
        problems.extend(f"variant {vname}: {x}" for x in check_header(ve) if x not in acc)
        out.append(ve)
    return out


if __name__ == "__main__":
    main()
