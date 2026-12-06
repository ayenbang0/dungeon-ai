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

XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450,
      "3": 700, "4": 1100, "5": 1800, "6": 2300, "7": 2900, "8": 3900,
      "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
      "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000,
      "19": 22000, "20": 25000, "21": 33000, "22": 41000, "23": 50000,
      "24": 62000, "30": 155000}

# Single CHA scores missing from the PDF text layer (dropped cells; the word
# layer has no CHA column for these five). Values verified against the
# rendered printed pages (crop renders in _verify/ at time of fix).
CHA_FALLBACK = {"Awakened Tree": 7, "Giant Boar": 5, "Giant Rat": 4,
                "Giant Wasp": 3, "Owl": 7}

ABILITY = {"strength": "str", "dexterity": "dex", "constitution": "con",
           "intelligence": "int", "wisdom": "wis", "charisma": "cha",
           "str": "str", "dex": "dex", "con": "con", "int": "int",
           "wis": "wis", "cha": "cha"}

WARN = []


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
    ("Sen~es", "Senses"), ("W~a#on", "Weapon"), ("Weap'on", "Weapon"),
    ("lnt +", "Int +"), ("lmmunity", "Immunity"), ("lmmunities", "Immunities"),
    ("lfday", "1/day"), ("SO XP", "50 XP"),
    ("(;t-0)", "(+0)"), ("(:tO)", "(+0)"),
]


def fix(s):
    s = (s.replace("\u2019", "'").replace("\u2018", "'")
          .replace("\u201c", '"').replace("\u201d", '"')
          .replace("\u2013", "-").replace("\u2014", "-")
          .replace("\u2212", "-").replace("ﬁ", "fi").replace("ﬂ", "fl"))
    for a, b in FIXES:
        s = s.replace(a, b)
    # CHA 3 (L4) is CHA 3 (-4): the minus OCR'd as 'L' (Giant Frog, verified
    # against the rendered book page).
    s = re.sub(r"\(\s*L(\d)\s*\)", r"(-\1)", s)
    # Deer CHA 's r-3)': score 5 OCR'd as 's', the paren as 'r'.
    s = re.sub(r"\b[Ss]\s+r(-\d+)\)", r"5 (\1)", s)
    # Gladiator STR '18 (+4i': the closing paren OCR'd as 'i'.
    s = re.sub(r"\(\s*\+(\d)\s*i\b", r"(+\1)", s)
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


def split_items(blocks):
    """Split trait/action-region blocks into (name, raw_text) items."""
    items = []
    cur = None
    hdr = re.compile(r"^([A-Z][A-Za-z0-9'\-/() ]{1,38}?)\.\s+(?=[A-Z0-9\"(])")
    for b in blocks:
        if float(b.get("size", 9) or 9) < 6.5:
            continue  # garbled drop-cap debris, never stat text
        t = fix(b["text"].replace("\n", " "))
        if not t or re.fullmatch(r"\d+", t):
            continue
        if t.startswith("VARIANT"):
            # Variant sidebars sit at the end of an entry; nothing after
            # them belongs to the base stat block.
            if cur:
                items.append(cur)
                cur = None
            break
        if re.match(r"^(STR|DEX|CON|INT|WIS|CHA)\b", t):
            continue  # split ability-score row, handled in stat lines
        m = hdr.match(t)
        if m and (len(items) == 0 or cur is not None):
            if cur:
                items.append(cur)
            cur = [m.group(1).strip(), t]
        elif cur is None:
            warn(f"orphan block before first item: {t[:80]}")
        else:
            cur[1] += " " + t
    if cur:
        items.append(cur)
    return [(n, t) for n, t in items]


ATT_RE = re.compile(r"(Melee or Ranged|Melee|Ranged) (?:Weapon|Spell) Attack:"
                    r"\s*\+([\d\slI|]+?)\s*to hit(?:\s*\([^)]*\))?,\s*(.*?)\.\s*(?:Hit:\s*)?(.+)$", re.S)
DMG_RE = re.compile(r"(?:(\d+)\s*)?(?:\(([^)]+)\))?\s*([A-Za-z][\w ]*?)?\s*damage")
# "N (±M)" ability pair, tolerant of OCR spaces ("- 4") and digit lookalikes.
ABIL_PAIR_RE = re.compile(r"(?<![A-Za-z])([\dlIO|]{1,2})\s*[.,]?\s*[,;]?\s*\(([^()\n]{1,8}?)[)\]}]")
ABIL_MOD_CHARS_RE = re.compile(r"[+\-~,.\dlIO|Ss\s]+")


def parse_ability_pair(score_txt, mod_txt, name):
    """Return the ability score for one printed "N (±M)" pair.

    The score must be 1..30 and the printed modifier must equal (score-10)//2.
    OCR often garbles the sign ("~ 3" for "-3"); then only the digit magnitude
    is checked against the rule. Anything else is a parse failure.
    """
    score = grab_int(score_txt)
    if score is None or not 1 <= score <= 30:
        raise ValueError(f"{name}: ability score {score_txt!r} out of range")
    expected = (score - 10) // 2
    body = mod_txt.replace(" ", "")
    if re.fullmatch(r"[+\-]?\d+", body):
        mod = int(body)
        if mod != expected:
            raise ValueError(f"{name}: ability {score} ({mod:+d}) modifier mismatch")
        return score
    if not ABIL_MOD_CHARS_RE.fullmatch(mod_txt):
        raise ValueError(f"{name}: unreadable ability modifier {mod_txt!r}")
    magnitude = grab_int(re.sub(r"^[+\-~,.]+", "", body))
    if magnitude is None or magnitude != abs(expected):
        raise ValueError(f"{name}: ability {score} modifier {mod_txt!r} magnitude mismatch")
    warn(f"{name}: ability {score} modifier OCR {mod_txt!r}; sign taken from score ({expected:+d})")
    return score

def parse_attack(text):
    m = ATT_RE.search(text)
    if not m:
        return None, None, None
    kind = {"Melee": "melee", "Ranged": "ranged",
            "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    to_hit = grab_int(m.group(2))
    head, hit = m.group(3), m.group(4)
    reach = re.search(r"reach\s*([\d lI|]+)\s*ft", head)
    rng = re.search(r"range\s*([\d /lI|]+)\s*ft", head)
    dmg = []
    for chunk in re.split(r"\s+plus\s+", hit):
        dm = DMG_RE.search(chunk)
        if not dm or (not dm.group(1) and not dm.group(2)):
            continue
        dice = (clean_dice(dm.group(2)) if dm.group(2)
                else str(grab_int(dm.group(1))))
        if dice is None or not dm.group(3):
            continue
        dmg.append({"dice": dice, "type": dm.group(3).lower()})
    atk = {"kind": kind, "toHit": to_hit, "damage": dmg} if dmg else None
    parts = [f"+{to_hit} to hit"]
    if reach:
        parts.append(f"reach {grab_int(reach.group(1))} ft.")
        atk_reach = f"reach {grab_int(reach.group(1))} ft."
    else:
        atk_reach = None
    if rng:
        parts.append(f"range {rng.group(1).replace(' ', '')} ft.")
        atk_range = f"range {rng.group(1).replace(' ', '')} ft."
    else:
        atk_range = None
    if not dmg:
        # Attack line with no damage dice (e.g. grapple-only Tendril): no
        # schema-legal `attack` object, but keep the to-hit line for the text.
        return None, f"{'; '.join(parts)}.", dmg
    if atk_reach:
        atk["reach"] = atk_reach
    if atk_range:
        atk["range"] = atk_range
    tail = hit
    for dm in DMG_RE.finditer(hit):
        tail = tail.replace(dm.group(0), "|", 1)
    rest = " ".join(p for p in tail.split("|")[1:] if p.strip()).strip()
    rest = re.sub(r"^(and|or)\s+", "", rest)
    sent = rest.split(". ")[0].strip().rstrip(".")
    if sent and len(sent) <= 140:
        atk["extra"] = sent
    dtxt = ", ".join(f"{d['dice']} {d['type']}" for d in dmg)
    return atk, f"{'; '.join(parts)}; {dtxt}.", dmg


SAVE_RE = re.compile(r"DC\s*([\d lI|]+)\s*([A-Za-z]+) saving throw")


def parse_save(text):
    m = SAVE_RE.search(text)
    if not m:
        return None
    ab = m.group(2).lower()
    if ab not in ABILITY:
        return None
    return {"ability": ABILITY[ab], "dc": grab_int(m.group(1))}


def parse_recharge(text):
    m = re.search(r"\(Recharge\s*(\d(?:\s*-\s*\d)?)\)", text)
    if m:
        return m.group(1).replace(" ", "")
    if "Recharges after a Short or Long Rest" in text:
        return "Recharge after a short or long rest"
    m = re.search(r"\((\d)\s*/\s*[Dd]ay\)", text)
    if m:
        return f"{grab_int(m.group(1))}/day"
    return None


def mech_text(name, atk, atk_txt, save, raw):
    if atk:
        return f"{name}: {atk_txt}"
    if atk_txt:
        return f"{name}: {atk_txt}"
    if save:
        m = re.search(r"taking\s+(.+?)\s+on a failed save", raw)
        if m:
            return (f"{name}: DC {save['dc']} {save['ability']} save; "
                    f"{m.group(1).strip()}, half on success.")
        return f"{name}: DC {save['dc']} {save['ability']} save."
    return None


def parse_spellcasting(blocks, mname):
    joined = " ".join(blocks)
    m = re.search(r"spellcasting ability is (\w+)", joined)
    if not m or m.group(1).lower() not in ABILITY:
        warn(f"{mname}: spellcasting without ability: {joined[:100]}")
        return None
    out = {"ability": ABILITY[m.group(1).lower()]}
    dc = re.search(r"spell save DC\s*([\d lI|]+)", joined)
    atk = re.search(r"\+([\d lI|]+) to hit with spell attacks", joined)
    if dc:
        out["dc"] = grab_int(dc.group(1))
    if atk:
        out["attackBonus"] = grab_int(atk.group(1))
    cl = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", joined)
    if cl:
        out["casterLevel"] = grab_int(cl.group(1))
    at, per, slots = [], {}, {}
    for ln in re.split(r"(?<=\))\s*(?=(?:Cantrips|At will|\d+(?:st|nd|rd|th) level|\d+/day))",
                       joined):
        ln = ln.strip(" .")
        if m2 := re.match(r"(?:Cantrips \(at will\)|At will):\s*(.+)$", ln):
            at += split_spells(m2.group(1))
        elif m2 := re.match(r"(\d+)/day(?: each)?:\s*(.+)$", ln):
            per.setdefault(f"{m2.group(1)}/day", []).extend(
                split_spells(m2.group(2)))
        elif m2 := re.match(r"(\d+)(?:st|nd|rd|th) level \((\d+) slots?\):\s*(.+)$",
                            ln):
            slots[m2.group(1)] = {"slots": grab_int(m2.group(2)),
                                   "spells": split_spells(m2.group(3))}
    out["atWill"] = at
    out["perDay"] = per
    out["bySlotLevel"] = slots
    return out


def split_spells(s):
    out = []
    for p in s.split(","):
        p = p.strip(" .*'\u2019")
        p = re.sub(r"\s*\(.*?\)\s*", "", p).strip()
        p = p.strip(" .")
        if p and "spellcasting" not in p.lower() and "spell save" not in p.lower():
            out.append(p)
    return out


def parse_stat(seg_blocks, name, page, summ):
    txt = [fix(b["text"].replace("\n", " ")) for b in seg_blocks]
    full = "\n".join(txt)
    e = {"name": name, "source": {"book": BOOK, "page": page}}
    if name == "Succubus/Incubus":
        e["aliases"] = ["Succubus", "Incubus"]
    tl = next((t for t in txt if TYPE_RE.search(t) or TYPE_FALLBACK_RE.search(t)),
              None)
    if tl is None and name == "Zombie":
        # Heading/type lines lost in extraction (p316 ends with lore, p317
        # starts at the AC line); base zombie is Medium undead, neutral evil.
        tl = "Medium undead, neutral evil"
    if tl is None:
        raise ValueError(f"{name} p{page}: no type line")
    m = TYPE_RE.search(tl)
    if not m:
        m2 = TYPE_FALLBACK_RE.search(tl)
        size, rest = "medium", tl
        tm = re.match(r".*?\b(aberration|beast|celestial|construct|dragon|elemental|"
                      r"fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)\b\s*"
                      r"(\(.*?\))?\s*,?\s*(.*)$", rest, re.I | re.S)
    else:
        size = m.group(1).lower()
        tm = re.match(r".*?\b(aberration|beast|celestial|construct|dragon|elemental|"
                      r"fey|fiend|giant|humanoid|monstrosity|ooze|plant|swarm|undead)"
                      r"\b\s*(\(.*?\))?\s*,?\s*(.*)$", tl, re.I | re.S)
    e["size"] = size
    e["type"] = tm.group(1).lower()
    tags = []
    if tm.group(2):
        tags = [p.strip().lower() for p in
                re.split(r",|\band\b", tm.group(2).strip("() ")) if p.strip()]
    align = tm.group(3).strip().rstrip(".").lower()
    e["tags"] = tags
    e["alignment"] = align

    acm = re.search(r"Armor Class\s*([\d lI|]+)\s*(?:\((.+?)\))?", full)
    e["ac"] = {"value": grab_int(acm.group(1))}
    if acm.group(2):
        e["ac"]["note"] = acm.group(2).strip()
    hpm = re.search(r"Hit Points\s*([\d lI|]+)\s*\((.+?)\)", full)
    dice = clean_dice(hpm.group(2))
    if dice is None:
        raise ValueError(f"{name}: bad HP dice {hpm.group(2)!r}")
    e["hp"] = {"average": grab_int(hpm.group(1)), "dice": dice}
    spm = re.search(r"Speed\s*(.+?)(?=(?:STR|DEX|CON|INT|WIS|CHA)\b|Saving Throws"
                    r"|Skills|Damage|Senses|Languages|Challenge)", full, re.S)
    e["speed"] = parse_speed(spm.group(1) if spm else "")
    # Ability scores are "N (±M)" pairs in STR..CHA order; OCR splits labels from
    # values, so match the pairs themselves. Each modifier must equal (score-10)//2.
    pairs = []
    for m in ABIL_PAIR_RE.finditer(full):
        if not ABIL_MOD_CHARS_RE.fullmatch(m.group(2)):
            continue  # not an "N (±M)" pair (e.g. "11 (natural armor)", "7 (2d6)")
        pairs.append(parse_ability_pair(m.group(1), m.group(2), name))
    if len(pairs) == 5 and name in CHA_FALLBACK and not re.search(r"\bCHA\b", full):
        # Dropped CHA cell (see CHA_FALLBACK); the five found pairs are
        # STR..WIS in order, each already modifier-checked above.
        pairs.append(CHA_FALLBACK[name])
        warn(f"{name}: CHA {CHA_FALLBACK[name]} from fallback (cell missing in text layer)")
    if len(pairs) < 6:
        raise ValueError(f"{name}: found {len(pairs)} ability pairs, need 6")
    e["abilities"] = dict(zip(["str", "dex", "con", "int", "wis", "cha"], pairs[:6]))
    svm = re.search(r"Saving Throws\s*(.+?)(?=Skills|Damage|Senses|Languages|"
                    r"Challenge|$)", full)
    e["saves"] = parse_bonus_list(svm.group(1) if svm else "")
    skm = re.search(r"Skills\s*(.+?)(?=Damage|Senses|Languages|Challenge|$)", full)
    e["skills"] = parse_bonus_list(skm.group(1) if skm else "")
    e["resistances"] = split_dmg(re.search(r"Damage Resistances?\s*(.+?)(?="
        r"Damage Imm|Senses|Languages|Challenge|Condition|$)", full))
    e["immunities"] = split_dmg(re.search(r"Damage Immunities\s*(.+?)(?="
        r"Condition|Senses|Languages|Challenge|$)", full))
    cim = re.search(r"Condition Immunities\s*(.+?)(?=Senses|Languages|"
                    r"Challenge|$)", full)
    e["conditionImmunities"] = split_dmg(cim)
    senses, pp = parse_senses(full)
    e["senses"] = senses
    if pp is None:
        raise ValueError(f"{name}: no passive Perception")
    e["passivePerception"] = pp
    lgm = re.search(r"Languages\s*(.+?)\s*Challenge", full, re.S)
    e["languages"] = ([p.strip() for p in lgm.group(1).split(",") if p.strip()]
                      if lgm else [])
    crm = re.search(r"Challenge\s*([\d/ lI|]+)", full)
    cr = crm.group(1).replace(" ", "").replace("l", "1").replace("I", "1") if crm else None
    cr = {"1": "1"}.get(cr, cr)
    if cr not in XP:
        raise ValueError(f"{name}: bad CR {crm.group(0)!r}" if crm else
                         f"{name}: no Challenge")
    e["cr"] = cr
    e["xp"] = XP[cr]

    # An "ACTIONS" header is sometimes merged into the first action item by
    # the text layer ("ACTIONS j Multiattack. ...", Mezzoloth p314): split it
    # back into a header block plus the item block.
    widened = []
    for b in seg_blocks:
        t = fix(b["text"].replace("\n", " "))
        m = re.match(r"(?i)^ACTIONS\s*[:.\-]?\s*\S+\s+", t)
        if (m and m.end() < len(t) and
                re.match(r"^[A-Z][A-Za-z0-9'\-/() ]{1,38}?\.\s+(?=[A-Z0-9\"(])",
                         t[m.end():])):
            hb = dict(b)
            hb["text"] = "ACTIONS"
            cb = dict(b)
            cb["text"] = t[m.end():]
            widened += [hb, cb]
        else:
            widened.append(b)
    seg_blocks = widened
    txt = [fix(b["text"].replace("\n", " ")) for b in seg_blocks]
    # region split
    ch_idx = next((i for i, t in enumerate(txt)
                   if re.search(r"Challenge\s*[\d/ ]", t)), len(txt))
    ai = next((i for i, t in enumerate(txt)
               if re.sub(r"\s+", "", t).upper() in ("ACTIONS", "ACTIONS:")), None)
    leg = next((i for i, t in enumerate(txt)
                if "LEGENDARY ACTIONS" in t.upper()), None)
    lair_i = next((i for i, t in enumerate(txt) if "LAIR ACTIONS" in t.upper()),
                  None)
    reg_i = next((i for i, t in enumerate(txt)
                  if "REGIONAL EFFECTS" in t.upper()), None)
    rea = next((i for i, t in enumerate(txt)
                if re.sub(r"\s+", "", t).upper().startswith("REACTIONS")), None)
    body_end = min([x for x in [ai, leg, lair_i, rea] if x is not None]
                   + [len(txt)])
    trait_blocks = [b for b in seg_blocks[ch_idx + 1:body_end]]
    spell_lines, trait_items, intro_leg = [], [], None
    sp_start = next((i for i, t in enumerate(
        [fix(b["text"].replace("\n", " ")) for b in trait_blocks])
        if "Spellcasting" in t and ("spellcaster" in t or "spellcasting ability" in t
                                    or "innately cast" in t)), None)
    if sp_start is not None:
        acc, depth = [], 0
        for t in [fix(b["text"].replace("\n", " ")) for b in trait_blocks][sp_start:]:
            acc.append(t)
            if re.match(r"^(At will|Cantrips|At wi|\d+/day|\d+(?:st|nd|rd|th) level)",
                        t):
                depth += 1
                continue
            if re.match(r"^[A-Z][A-Za-z'\-/() ]{1,38}?\.\s+(?=[A-Z0-9\"(])", t):
                break
        spell_lines = acc
        trait_items = split_items(
            [b for b in trait_blocks if fix(b["text"].replace("\n", " ")) not in
             set(acc)])
    else:
        trait_items = split_items(trait_blocks)
    action_items = None
    if ai is None:
        # No ACTIONS header in this segment (prints omit it for several
        # entries: Skeleton, Stirge, Scarecrow, ...). The action items are
        # still present as head blocks: everything from the first
        # Multiattack or attack item on is actions, the rest is traits.
        cut = None
        for j, (n, raw) in enumerate(trait_items):
            if n.lower().startswith("multiattack"):
                cut = j
                break
            atk0, _, _ = parse_attack(raw)
            if atk0 is not None:
                cut = j
                break
        if cut is not None:
            action_items = trait_items[cut:]
            trait_items = trait_items[:cut]
    for n, raw in trait_items:
        e.setdefault("traits", []).append(
            {"name": n, "text": trait_text(name, n, raw, summ)})
    if spell_lines:
        sc = parse_spellcasting(spell_lines, name)
        if sc:
            e["spellcasting"] = sc

    def build(items, summ_key):
        out = []
        for n, raw in items:
            atk, atk_txt, _dmg = parse_attack(raw)
            save = parse_save(raw)
            rech = parse_recharge(raw)
            cost = None
            cm = re.search(r"\(Costs?\s*(\d+)\s*Actions?\)", raw)
            if cm:
                cost = grab_int(cm.group(1))
            key = f"{summ_key}/{n}" if summ_key else n
            ov = lookup(summ, name, key, n)
            text = ov or mech_text(n, atk, atk_txt, save, raw)
            if text is None:
                text = trait_text(name, n, raw, summ)
                if atk_txt is None and save is None and "Attack:" in raw:
                    warn(f"{name}: ATTACK PARSE FAIL {n}: {raw[:110]}")
            a = {"name": n, "text": text}
            if atk:
                a["attack"] = atk
            if save:
                sv = dict(save)
                if "half as much damage on a successful one" in raw:
                    sv["effect"] = "half damage on success"
                a["save"] = sv
            if rech:
                a["recharge"] = rech
            if cost:
                a["cost"] = cost
            out.append(a)
        return out

    if ai is not None:
        a_end = min([x for x in [leg, lair_i, rea] if x is not None and x > ai]
                    + [len(txt)])
        e["actions"] = build(split_items(seg_blocks[ai + 1:a_end]), None)
    elif action_items:
        e["actions"] = build(action_items, None)
    if rea is not None:
        r_end = min([x for x in [leg, lair_i] if x is not None and x > rea]
                    + [len(txt)])
        e["reactions"] = build(split_items(seg_blocks[rea + 1:r_end]), None)
    if leg is not None:
        l_end = min([x for x in [lair_i] if x is not None and x > leg]
                    + [len(txt)])
        litems = split_items(seg_blocks[leg + 1:l_end])
        # The intro sentence has no "Name." header, so split_items drops it; read it
        # from the raw segment text instead.
        intro_leg = next((t for t in txt[leg + 1:l_end]
                          if re.search(r"take\s*\d+\s*legendary", t, re.I)), None)
        e["legendary"] = {"perRound": parse_legend_per_round(
            intro_leg or "", name),
            "actions": build(litems, "legendary")}
    lair = None
    if lair_i is not None:
        l_end = reg_i if reg_i is not None else len(txt)
        first = re.sub(r"(?i)^.*?\bLAIR ACTIONS\b\s*", "", txt[lair_i]).strip()
        region = list(seg_blocks[lair_i + 1:l_end])
        if first:
            # The "On initiative count 20 ..." rule would otherwise be
            # dropped with the header; keep it as the first lair entry.
            region = [{"text": "Lair Rule. " + first, "size": 8.6,
                       "bbox": [0, 0, 0, 0], "font": ""}] + region
        lair = {"actions": lair_texts(summ, name, "lair",
                                     split_items(region))}
    if reg_i is not None:
        lair = lair or {}
        lair["regionalEffects"] = lair_texts(
            summ, name, "regional", split_items(seg_blocks[reg_i + 1:]))
    if lair:
        e["lair"] = lair
    ms = lookup(summ, name, "summary", None)
    if ms:
        e["summary"] = ms
    else:
        warn(f"{name}: no summary authored")
    return e


def lookup(summ, monster, key, name):
    m = summ.get(monster, {})
    if isinstance(m, dict):
        if key in m and isinstance(m[key], str):
            return m[key]
        for section in ("traits", "actions", "legendary", "lair", "regional"):
            if isinstance(m.get(section), dict) and name in m[section]:
                return m[section][name]
    return None


def lair_texts(summ, monster, kind, items):
    m = summ.get(monster, {})
    auth = m.get(kind) if isinstance(m, dict) else None
    out = []
    if isinstance(auth, list):
        return auth
    if isinstance(auth, dict):
        items = [(n, auth.get(n, t)) for n, t in items]
    for i, (n, t) in enumerate(items):
        if isinstance(t, dict):
            out.append(t)
        else:
            out.append({"name": n if len(n) < 40 else f"Effect {i + 1}",
                        "text": t})
    return out


def parse_legend_per_round(intro, name):
    m = re.search(r"take\s*(\d+)\s*legendary", intro)
    if m:
        return grab_int(m.group(1))
    raise ValueError(f"{name}: legendary intro has no 'take N legendary actions' count")


def trait_text(monster, name, raw, summ):
    ov = lookup(summ, monster, f"traits/{name}", name)
    if ov:
        return ov
    first = raw.split(". ")[0].strip()
    if not first.endswith("."):
        first += "."
    first = re.sub(rf"^The {re.escape(monster.split('/')[0])}s?\b", "It", first)
    first = re.sub(r"^The [\w'\- ]+?\b(has|can|is|deals|regains|ignores|needs|"
                    r"doesn't|gains|uses|makes)\b", r"It \1", first)
    first = first.replace("has advantage on", "has advantage on")
    if len(first) > 300:
        warn(f"{monster}/{name}: long trait text kept ({len(first)} ch)")
    return first


def parse_speed(s):
    out = {}
    parts = [p.strip() for p in s.split(",") if p.strip()]
    first = True
    for p in parts:
        m = re.search(r"(\d+)\s*ft", p)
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
    pm = re.search(r"passive\s*" + r"\s*".join("Perception") + r"\s*([\d lI|]+)", s)
    if pm:
        pp = grab_int(pm.group(1))
        s = s[:pm.start()] + s[pm.end():]
    senses = [p.strip().rstrip(".") for p in s.split(",") if p.strip().rstrip(".")]
    senses = [re.sub(r"(\d)\s*ft", r"\1 ft.", s) for s in senses]
    return senses, pp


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
                # The lore cut above can also drop this entry's own action
                # region when lore sits between stats and actions in file
                # order (Umber Hulk p293). If the segment has no ACTIONS
                # header but the tail does, recover the tail minus lore
                # (lore runs at size >= 9.0; items run smaller).
                if not any(re.sub(r"\s+", "", fix(
                        b["text"].replace("\n", " "))).upper() in
                        ("ACTIONS", "ACTIONS:") for b in seg):
                    stop = len(blocks)
                    found = None
                    for i in range(end, len(blocks)):
                        if is_anchor(blocks[i]):
                            stop = i
                            break
                        if found is None and re.sub(r"\s+", "", fix(
                                blocks[i]["text"].replace("\n", " ")
                                )).upper() in ("ACTIONS", "ACTIONS:"):
                            found = i
                    if found is not None:
                        seg = seg + [b for b in blocks[end:stop]
                                   if float(b.get("size", 0) or 0) < 9.0]
            if k + 1 < len(anchors):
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
            segs[name] = (page, seg)
    # The shared "A Sphinx's Lair" sidebar sits on p281 ahead of both
    # sphinx stat blocks; attach it to each so lair actions are kept.
    lair281 = [b for b in d[281]["blocks"][18:]]
    for nm in ("Androsphinx", "Gynosphinx"):
        if nm in segs:
            pg, sg = segs[nm]
            segs[nm] = (pg, sg + lair281)
    return segs


def parse_index(pgs):
    names = []
    # Canonical slice names with spaces removed, for rescuing index lines
    # whose page digits are OCR-garbled ("Ultrolot h. 31~ ").
    slice_names = {n.replace(" ", "").lower()
                   for ns in NAMES.values() for n in ns}
    for p in pgs:
        if p["page"] not in (352, 353):
            continue
        for b in p["blocks"]:
            for line in b["text"].split("\n"):
                line = line.strip()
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
                if not nm:
                    continue
                if pgc and 260 <= int(pgc) <= 350:
                    names.append(nm)
                elif nm.replace(" ", "").lower() in slice_names:
                    # Page digits lost to OCR, but the name is unambiguously
                    # one of this slice's stat blocks (verified in the index).
                    names.append(nm)
    return names


def main():
    pgs = pages(BOOK)
    by_page = {p["page"]: p for p in pgs}
    # independent AC-line count check
    ac_pages = {}
    for page in range(FIRST, LAST + 1):
        n = sum(1 for b in by_page[page]["blocks"]
                if re.search(r"Armor Class\s*[\d lI]",
                              fix(b["text"].replace("\n", " "))))
        ac_pages[page] = n
    print("AC lines per page:",
          {p: n for p, n in ac_pages.items() if n > 0})
    print("total AC lines:", sum(ac_pages.values()))

    expected_raw = parse_index(pgs)
    print(f"index names in range: {len(expected_raw)}")

    segs = build_segments(pgs)
    summ_all = {}
    for fn in sorted(os.listdir(os.path.join(os.path.dirname(
            os.path.abspath(__file__)), "summaries"))):
        if fn.startswith("mm4-") and fn.endswith(".json"):
            with open(os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                   "summaries", fn), encoding="utf-8") as f:
                summ_all.update(json.load(f))
    summ = summ_all

    entries = []
    for name, (page, seg) in segs.items():
        try:
            entries.append(parse_stat(seg, name, page, summ))
        except Exception as ex:
            warn(f"PARSE FAIL {name} p{page}: {ex}")
    # constructed variant entries
    entries += build_variants(entries, summ)

    # OCR splits index words ("Arch mage", "Swa rm of Quippers"); map each
    # expected name to the entry whose name matches once spaces are removed.
    by_squashed = {e["name"].replace(" ", "").lower(): e["name"] for e in entries}
    exp = []
    for n in expected_raw:
        if n == "Diseased Giant Rat":
            continue
        sq = n.replace(" ", "").lower()
        hits = [v for k, v in by_squashed.items()
                if k == sq or k.endswith(sq) or sq in k.split("/")]
        if sq in by_squashed:
            exp.append(by_squashed[sq])
        elif len(hits) == 1:
            exp.append(hits[0])  # index omits a "Swarm of" prefix
        else:
            exp.append(n)
    write_unit("monsters", UNIT, [BOOK], exp, entries)
    print(f"entries={len(entries)} expected={len(exp)}")
    for w in WARN:
        print("WARN:", w)


def build_variants(entries, summ):
    out = []
    by_name = {e["name"]: e for e in entries}
    pb = by_name.get("Polar Bear")
    if pb:
        cb = json.loads(json.dumps(pb))
        cb["name"] = "Cave Bear"
        cb["senses"] = ["darkvision 60 ft.",
                        *[s for s in cb["senses"] if "darkvision" not in s]]
        cb["source"] = {"book": BOOK, "page": 335}
        ms = (summ.get("Cave Bear", {}) or {}).get("summary")
        if ms:
            cb["summary"] = ms
        out.append(cb)
    sp = by_name.get("Specter")
    if sp:
        pg = json.loads(json.dumps(sp))
        pg["name"] = "Poltergeist"
        pg["cr"] = "2"
        pg["xp"] = 450
        pg["traits"] = [t for t in pg["traits"]
                        if t["name"] != "Sunlight Sensitivity"] + [
            {"name": "Invisibility",
             "text": lookup(summ, "Poltergeist", "traits/Invisibility",
                             "Invisibility") or "Invisible."}]
        acts = [a for a in pg["actions"] if a["name"] != "Life Drain"]
        acts += [
            {"name": "Forceful Slam",
             "text": lookup(summ, "Poltergeist", "actions/Forceful Slam",
                             "Forceful Slam") or "Forceful slam attack.",
             "attack": {"kind": "melee", "toHit": 4, "reach": "reach 5 ft.",
                        "damage": [{"dice": "2d6", "type": "force"}]}},
            {"name": "Telekinetic Thrust",
             "text": lookup(summ, "Poltergeist", "actions/Telekinetic Thrust",
                             "Telekinetic Thrust") or "Hurls a creature or object."},
        ]
        pg["actions"] = acts
        pg["source"] = {"book": BOOK, "page": 280}
        ms = (summ.get("Poltergeist", {}) or {}).get("summary")
        if ms:
            pg["summary"] = ms
        out.append(pg)
    si = by_name.get("Swarm of Insects")
    if si:
        # Variant sidebars on p339 each add traits to the Swarm of Insects block.
        variants = [
            ("Swarm of Beetles", "Burrowing",
             "The swarm gains a burrowing speed of 5 feet."),
            ("Swarm of Centipedes", "Poisonous Swarm",
             "A creature reduced to 0 hit points by the swarm is stable but poisoned for 1 hour, even after regaining hit points, and paralyzed while poisoned this way."),
            ("Swarm of Spiders", "Spider Traits",
             "The swarm can climb difficult surfaces upside down on ceilings, senses creatures in contact with the same web, and ignores webbing movement restrictions."),
            ("Swarm of Wasps", "Flying Swarm",
             "The swarm has a walking speed of 5 feet and a flying speed of 30 feet, with no climbing speed."),
        ]
        for vname, tname, ttext in variants:
            vv = json.loads(json.dumps(si))
            vv["name"] = vname
            vv["source"] = {"book": BOOK, "page": 339}
            vv["traits"] = vv["traits"] + [{"name": tname, "text": ttext}]
            out.append(vv)
    return out


if __name__ == "__main__":
    main()
