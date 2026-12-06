"""Extractor for unit spells-phb-e-l (PHB chapter 11 spells, names E-L).
Reads raw/pages.jsonl only; prose summaries come from summaries/spells-phb-e-l.json.
"""
import difflib
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries
import phb_class_lists as PL

BOOK = "player-s-handbook"
UNIT = "spells-phb-e-l"
PAGES = (212, 290)
LETTERS = set("EFGHIJKL")
SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment",
           "evocation", "illusion", "necromancy", "transmutation"]
SCHOOL_TOL = (r"(abjur\w*|eonjur\w*|eorij\w*|conjur\w*|conjum\w*|divin\w*|"
              r"enchant\w*|enchane\w*|enehant\w*|evoc\w*|evoe\w*|evac\w*|"
              r"[il1][l1i][l1i]us\w*|illus\w*|necrom\w*|neero\w*|nccro\w*|"
              r"transmut\w*|trallsmut\w*|eonj\w*)")
LVL_TOL = r"(?P<lvl>cantrip|c[ao]lltrip|[1-9il][\s.]*(?:st|nd|rd|th|s[t1~]|/st|t-))"
LVLNOUN = r"[il]?e?ve[l1i]"
SEP = r"\s*[.\-~/ ]*\s*"
HEAD_PRE_FIXES = [
    (r"/st(?=[\-.~ ])", "1st"),
    (r"5thj", "5th-"),
    (r"jevel", "level"),
    (r"jevei", "level"),
    (r"vej\b", "vel"),
]
HEAD = re.compile(r"^(?P<name>.+?)\s+" + LVL_TOL + SEP + LVLNOUN +
                  r"\s*(?P<school>[a-z1li/]+?)\s*(\([^)]*\))?$", re.I)
CANTRIP_HEAD = re.compile(r"^(?P<name>.+?)\s+(?P<school>[a-z1li/]+?)\s*"
                           r"(?:cantrip|c[ao]lltrip|eantrip|antrip)\s*$", re.I)
LVLONLY = re.compile(r"^(" + LVL_TOL + SEP + LVLNOUN +
                     r"\s*([a-z1li/]+?)|([a-z1li/]+?)\s*(?:cantrip|c[ao]lltrip|eantrip|antrip))"
                     r"\s*(\([^)]*\))?$", re.I)


def fix_school(s):
    s = re.sub(r"[^a-z]", "", s.lower().replace(" ", ""))
    if re.fullmatch(SCHOOL_TOL, s):
        for v in SCHOOLS:
            if s in v or v.startswith(s[:5]):
                return v
    best, br = None, 0.0
    for v in SCHOOLS:
        r = difflib.SequenceMatcher(None, s, v).ratio()
        if r > br:
            best, br = v, r
    return best if br >= 0.55 else None


def fix_lvl(s):
    s = s.lower().replace(" ", "").replace(".", "")
    if s.startswith("c"):
        return 0
    d = "1" if s[0] in "il" else s[0]
    return int(d)


NAME_FIX = {
    "detect evil ano gooo": "detect evil and good",
    "magicjar": "magic jar",
    "planarally": "planar ally",
    "magearmor": "mage armor",
    "ar ms of hadar": "arms of hadar",
    "fino familiar": "find familiar",
    "fino steeo": "find steed",
    "fino the path": "find the path",
    "finge r of death": "finger of death",
    "gustofwind": "gust of wind",
    "spider cumb": "spider climb",
    "leomuno's tiny hut": "leomund's tiny hut",
    "protectlon from poison": "protection from poison",
    "reslstance": "resistance",
}


def strip_head_prefix(t):
    toks = t.split()
    out = []
    dropped = False
    for i, w in enumerate(toks):
        c = re.sub(r"[^a-z]", "", w.lower())
        if not dropped and (not c or c.isdigit() or c in
                            ("part", "i", "ii", "spells", "spell", "spells",
                             "spfls", "spflis", "s", "ells")):
            continue
        dropped = True
        out = toks[i:]
        break
    return " ".join(out)


def clean_name(raw):
    n = re.sub(r"\s+", " ", raw.replace("\n", " ").strip().lower())
    n = NAME_FIX.get(n, n)
    n = re.sub(r"otl+[iu]ke's", "otiluke's", n)
    n = n.replace("protectlon", "protection")
    return n


def title_name(n):
    t = n.title().replace("'S", "'s")
    t = re.sub(r"\bOf\b", "of", t)
    t = re.sub(r"\bAnd\b", "and", t)
    t = re.sub(r"\bOr\b", "or", t)
    t = re.sub(r"\bThe\b", "the", t)
    return t


def try_head(text, text2=None):
    t = re.sub(r"\s+", " ", text.replace("\n", " ").strip().lower())
    if text2 is not None:
        t = t + " " + re.sub(r"\s+", " ",
                             text2.replace("\n", " ").strip().lower())
    t = strip_head_prefix(t)
    for pat, rep in HEAD_PRE_FIXES:
        t = re.sub(pat, rep, t)
    t = re.sub(r"\belevoc\w*", "evel evocation", t)
    t = re.sub(r"j[ce]\.-", "", t)
    m = HEAD.match(t) or CANTRIP_HEAD.match(t)
    if not m:
        return None
    gl = m.groupdict().get("lvl")
    try:
        lvl = fix_lvl(gl) if gl else 0
    except Exception:
        return None
    school = fix_school(m.group("school"))
    if school is None:
        return None
    name = clean_name(m.group("name"))
    if not name or len(name) > 60 or re.search(r"[.!?;,]", name):
        return None
    ritual = "(ritual)" in t
    return name, lvl, school, ritual


FOOT = re.compile(
    r"^(part\s*3.*|spells\s*\d*|\d{2,3}|[-–—\s.,;]*|2[I1l]l?)$", re.I)


def iter_blocks():
    des_y = None
    for p in pages(BOOK):
        if not (PAGES[0] <= p["page"] <= PAGES[1]):
            continue
        if p["page"] == 212 and des_y is None:
            for b in p["blocks"]:
                if "SPELL DESCRIPTIONS" in b["text"]:
                    des_y = b["bbox"][1]
        mid = p["width"] / 2
        bl = p["blocks"]
        if p["page"] == 212:
            bl = [b for b in bl if b["bbox"][0] >= 250
                  or b["bbox"][1] >= (des_y or 1e9)]
            bl = [b for b in bl if b["bbox"][1] >= (des_y or 0)]
        left = [b for b in bl if (b["bbox"][0] + b["bbox"][2]) / 2 < mid]
        right = [b for b in bl if (b["bbox"][0] + b["bbox"][2]) / 2 >= mid]
        left.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))
        right.sort(key=lambda b: (b["bbox"][1], b["bbox"][0]))
        for b in left + right:
            yield p["page"], b["bbox"][0], b["bbox"][1], b["text"]


def enumerate_headings():
    seq = list(iter_blocks())
    heads = []
    seen = set()
    i = 0
    while i < len(seq):
        r = try_head(seq[i][3])
        if r:
            name, lvl, school, ritual = r
            if name not in seen:
                seen.add(name)
                heads.append({"idx": i, "page": seq[i][0], "name": name,
                              "level": lvl, "school": school,
                              "ritual": ritual, "nh": 1})
            i += 1
            continue
        if i + 1 < len(seq) and seq[i + 1][0] == seq[i][0]:
            t2 = re.sub(r"\s+", " ",
                        seq[i + 1][3].replace("\n", " ").strip().lower())
            t1 = re.sub(r"\s+", " ",
                        seq[i][3].replace("\n", " ").strip().lower())
            if (LVLONLY.match(t2) and len(t1) < 60
                    and re.match(r"^[a-z'/\-. ]+$", t1)):
                r2 = try_head(seq[i][3], seq[i + 1][3])
                if r2:
                    name, lvl, school, ritual = r2
                    if name not in seen:
                        seen.add(name)
                        heads.append({"idx": i, "page": seq[i][0],
                                      "name": name, "level": lvl,
                                      "school": school, "ritual": ritual,
                                      "nh": 2})
                    i += 2
                    continue
        i += 1
    return seq, heads


# ---------------- field parsing ----------------
def clean_body(t):
    t = t.replace("\n", " ")
    t = re.sub(r"\s+", " ", t).strip()
    return t


STAT_FIXES = [
    (r"(?i)cast\w*\s*time", "Casting Time"),
    (r"(?i)\bcasling\b", "Casting"),
    (r"(?i)\bdura[lt][^:\s]{0,4}:", "Duration:"),
    (r"(?i)compone\w*\s*:", "Components:"),
    (r"\bactioo\b", "action"),
    (r"\baclion\b|\baetion\b|\baelion\b", "action"),
    (r"\bSeI f\b|\b5elf\b|\bSeIf\b|\bSe]f\b|\b5ef\b", "Self"),
    (r"\bfe+l\b|\bfe+t\b|\bfeet\b", "feet"),
    (r"(?i)\bminules\b|\bmlnutes\b|\bmlnu\w*\b|\bmioutes\b", "minutes"),
    (r"\bminule\b|\bminuie\b", "minute"),
    (r"(?i)\bh[o0]ll+r(s?)\b", r"hour\1"),
    (r"(?i)\br[o0]ll+n?d\b", "round"),
    (r"(?i)\bhou\s*r\b", "hour"),
    (r"(?i)\bconcen[a-z]*tion\b", "Concentration"),
    (r"(?i)\b[il1]?nstan\w*\b", "Instantaneous"),
    (r"(?i)\binslan\w*\b", "Instantaneous"),
    (r"(?i)\bup lo\b", "up to"),
    (r"\bISO\b", "150"),
    (r"\blOO\b", "100"),
    (r"\\O\b", "10"),
    (r"\bla(?=\s*minutes?\b)", "10"),
    (r"\bone minute\b", "1 minute"),
    (r"V,5", "V, S"),
    (r"\blO\b", "10"),
    (r"lO-foot", "10-foot"),
    (r"IO-foot", "10-foot"),
    (r"(\d)\.foot", r"\1-foot"),
    (r"M\(", "M ("),
    (r"\bI (action|minute|minutes|hour|hours|day|days|bonus action|reaction|round)\b", r"1 \1"),
]


def fix_val(v):
    v = v.strip().rstrip(",;")
    for pat, rep in STAT_FIXES:
        v = re.sub(pat, rep, v)
    v = re.sub(r"(?<=[a-z])1(?=[a-z])", "l", v)
    v = re.sub(r"(?<=[a-z])0(?=[a-z])", "o", v)
    v = re.sub(r"\bdirl\b", "dirt", v)
    v = v.replace("Toueh", "Touch").replace("Sei f", "Self")
    v = v.replace("Cancenlration", "Concentration")
    v = v.replace("Concenlralion", "Concentration")
    v = v.replace("Coneentration", "Concentration")
    v = v.replace("YOII", "You").replace("bya ", "by a ")
    v = re.sub(r"^[\[\(]+", "", v)
    v = re.sub(r"\s+", " ", v).strip()
    return v
DUR_GRAMMAR = re.compile(
    r"(concentration[.,]?\s*(up to|up lo)\s+\d+\s*\w+"
    r"|instantaneous"
    r"|until dispelled(?: or triggered)?"
    r"|special"
    r"|\d+\s*(?:minute|hour|day|round)s?)", re.I)




def parse_stat_region(full):
    """Split joined spell text into (info_text, body)."""
    work = full
    for pat, rep in STAT_FIXES:
        work = re.sub(pat, rep, work)
    low = work.lower()
    mc = re.search(r"casting time\s*:", low)
    if not mc:
        return None, work
    after_cast = work[mc.start():]
    md = re.search(r"duration\s*:", after_cast.lower())
    if not md:
        return None, work
    dur_zone = after_cast[md.end():md.end() + 120]
    g = DUR_GRAMMAR.search(dur_zone)
    if not g:
        return None, work
    dur_end = md.end() + g.end()
    info_text = after_cast[:dur_end]
    body = after_cast[dur_end:].strip()
    body = re.sub(r"^[\s.,;:–—-]+", "", body)
    return info_text, body


def parse_casting(info):
    info = info.replace("Duratioo", "Duration")
    def grab(label, nxt):
        m = re.search(label + r"\s*(.*?)(?=" + nxt + r"|$)", info,
                      re.S | re.I)
        return m.group(1).strip() if m else ""
    casting = fix_val(grab(r"casting time\s*:", r"range\s*:"))
    rng = fix_val(grab(r"range\s*:", r"components?\s*:"))
    comps = grab(r"components?\s*:", r"duration\s*:").strip()
    md = re.search(r"duration\s*:(.*)", info, re.S | re.I)
    dur = fix_val(md.group(1)) if md else ""
    head = comps.split("(")[0]
    head = re.sub(r"\b5\b", "S", head)
    has_v = bool(re.search(r"\bV\b", head))
    has_s = bool(re.search(r"\bS\b", head))
    mmat = re.search(r"\((.*)", comps, re.S)
    mstr = fix_val(mmat.group(1).rstrip(")").rstrip(".")) if mmat else None
    if mstr == "":
        mstr = None
    conc = "concentration" in dur.lower()
    return casting, rng, has_v, has_s, mstr, dur, conc


ABIL = {"strength": "str", "dexterity": "dex", "constitution": "con",
        "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
DMG = ["acid", "bludgeoning", "cold", "fire", "force", "lightning",
       "necrotic", "piercing", "poison", "psychic", "radiant", "slashing",
       "thunder"]
CONDS = ["blinded", "charmed", "deafened", "frightened", "grappled",
        "incapacitated", "invisible", "paralyzed", "petrified", "poisoned",
        "prone", "restrained", "stunned", "unconscious", "exhaustion"]


def fix_dice(d):
    d = re.sub(r"\b[lI](?=d)", "1", d)
    d = re.sub(r"(?<=d)[lI](?=\d|[oO])", "1", d)
    d = re.sub(r"(?<=d\d)O\b", "0", d)
    d = re.sub(r"(\d)dO\b", r"\1d10", d)
    d = re.sub(r"\bdlO\b", "d10", d)
    d = re.sub(r"[lI]", "1", d)
    d = re.sub(r"[oO]", "0", d)
    d = re.sub(r"\s+", "", d)
    return d


def fix_body(s):
    s = s.replace("Vou", "You").replace("VOU", "YOU").replace("vou", "you")
    s = re.sub(r"\bleve[Ii]\b", "level", s)
    s = re.sub(r"\bleveJ\b", "level", s)
    s = s.replace("sueeeed", "succeed").replace("sueess", "success")
    s = s.replace("suecess", "success")
    s = s.replace("atlack", "attack").replace("allack", "attack")
    s = s.replace("attaek", "attack")
    s = s.replace("speIl", "spell").replace("spel1", "spell")
    s = re.sub(r"\btire\b", "fire", s)
    s = re.sub(r"/ire\b", "fire", s)
    s = re.sub(r"\beold\b", "cold", s)
    s = re.sub(r"\baeid\b", "acid", s)
    s = re.sub(r"\bforee\b", "force", s)
    s = re.sub(r"\bneerotic\b", "necrotic", s)
    s = re.sub(r"\bdarnage\b", "damage", s)
    s = re.sub(r"\blO-foot\b", "10-foot", s)
    s = re.sub(r"(\d)\.foot", r"\1-foot", s)
    s = re.sub(r"\bmueh\b", "much", s)
    s = s.replace("thraw", "throw").replace("lhrow", "throw")
    s = re.sub(r"[Dd]exlerily", "dexterity", s)
    s = s.replace("5trength", "strength")
    s = s.replace("Iightning", "lightning")
    s = re.sub(r"\bire\b", "fire", s)
    s = s.replace("Sd8", "5d8")
    s = s.replace("radianl", "radiant")
    s = re.sub(r"\breslores\b", "restores", s)
    s = re.sub(r"\bhil\b", "hit", s)
    s = re.sub(r"\bpoinl\b", "point", s)
    s = re.sub(r"\bEaling\b", "Eating", s)
    s = re.sub(r"\beaeh\b", "each", s)
    return s


def parse_mechanics(body):
    low = body.lower()
    mech = {}
    if re.search(r"melee spell attack", low):
        mech["attack"] = "melee"
    elif re.search(r"ranged spell attack", low):
        mech["attack"] = "ranged"
    ms = re.findall(
        r"(?:succeed on a|must succeed on a|make a|must make a|"
        r"fails? a|must fail a)\s+(?:dc\s*\d+\s+)?"
        r"(strength|dexterity|constitution|intelligence|wisdom|charisma)"
        r"\s+saving throw", low)
    if not ms:
        ms = re.findall(
            r"(strength|dexterity|constitution|intelligence|wisdom|charisma)"
            r"\s+saving throw", low)
    if ms:
        mech["save"] = ABIL[ms[0]]
        if re.search(r"half (as much|damage)|half the damage", low):
            mech["saveEffect"] = "half damage"
        elif re.search(r"no effect|takes no|takes none|negates|unaffected",
                       low):
            mech["saveEffect"] = "negates"
    dmg = []
    for dm in re.finditer(
            r"([\dlI]+\s*d\s*[\dlIoO]+(?:\s*[+-]\s*\d+)?)\s*(acid|bludgeoning|cold|fire|"
            r"force|lightning|necrotic|piercing|poison|psychic|radiant|"
            r"slashing|thunder)\b", low):
        dd = {"dice": fix_dice(dm.group(1)), "type": dm.group(2)}
        if dd not in dmg:
            dmg.append(dd)
    if dmg:
        mech["damage"] = dmg
    mh = re.search(
        r"(?:regains?|restores?)\s+(?:a number of hit points equal to\s+)?"
        r"([\dlI]+\s*d\s*[\dlIoO]+(?:\s*[+-]\s*\d+)?|\d+)\s*hit points?", low)
    if mh:
        mech["healing"] = fix_dice(mh.group(1))
    ma = re.search(
        r"(\d+\s*-\s*foot[-\s]?(?:radius|cone|cube|line|cylinder|sphere|"
        r"square|hemisphere)[-\w\s]*?)(?:,|\.|;|sphere|centered|$)", low)
    if ma:
        mech["area"] = fix_val(ma.group(1))
    conds = sorted({c for c in CONDS if re.search(r"\b" + c + r"\b", low)})
    if conds:
        mech["conditions"] = conds
    return mech


def parse_higher(body):
    m = re.search(r"at higher\s+[a-z1li/]+\.\s*(.*)", body, re.S | re.I)
    if not m:
        return None, body
    return m.group(1).strip(), body[:m.start()].strip()


# ---------------- classes + expected from the book's own lists ----------------
# CLASS_MAP is the old hand list; it had errors (see notes) and is no longer used for `classes`, which now come
# from phb_class_lists.phb_classes (image-verified PHB lists, PDF pp.208-212).
CLASS_MAP = {
    # E
    "earthquake": ["Druid", "Sorcerer", "Wizard"],
    "eldritch blast": ["Warlock"],
    "elemental weapon": ["Paladin"],
    "enhance ability": ["Bard", "Cleric", "Druid", "Sorcerer"],
    "enlarge/reduce": ["Sorcerer", "Wizard"],
    "ensnaring strike": ["Ranger"],
    "entangle": ["Druid", "Ranger"],
    "enthrall": ["Bard", "Warlock"],
    "etherealness": ["Bard", "Cleric", "Druid", "Sorcerer", "Warlock",
                     "Wizard"],
    "evard's black tentacles": ["Warlock", "Wizard"],
    "expeditious retreat": ["Sorcerer", "Warlock", "Wizard"],
    "eyebite": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    # F
    "fabricate": ["Wizard"],
    "faerie fire": ["Bard", "Druid"],
    "false life": ["Sorcerer", "Wizard"],
    "fear": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "feather fall": ["Bard", "Sorcerer", "Wizard"],
    "feeblemind": ["Bard", "Druid", "Warlock", "Wizard"],
    "feign death": ["Bard", "Cleric", "Druid", "Wizard"],
    "find familiar": ["Wizard"],
    "find steed": ["Paladin"],
    "find the path": ["Bard", "Cleric", "Druid"],
    "find traps": ["Cleric", "Druid", "Ranger"],
    "finger of death": ["Sorcerer", "Warlock", "Wizard"],
    "fireball": ["Sorcerer", "Wizard"],
    "fire bolt": ["Sorcerer", "Wizard"],
    "fire shield": ["Wizard"],
    "fire storm": ["Cleric", "Druid", "Sorcerer"],
    "flame blade": ["Druid"],
    "flame strike": ["Cleric", "Druid"],
    "flaming sphere": ["Druid", "Wizard"],
    "flesh to stone": ["Warlock", "Wizard"],
    "fly": ["Sorcerer", "Warlock", "Wizard"],
    "fog cloud": ["Druid", "Ranger", "Sorcerer", "Wizard"],
    "forbiddance": ["Cleric"],
    "forcecage": ["Warlock", "Wizard"],
    "foresight": ["Bard", "Druid", "Warlock", "Wizard"],
    "freedom of movement": ["Bard", "Cleric", "Druid", "Ranger"],
    "friends": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    # G
    "gaseous form": ["Sorcerer", "Warlock", "Wizard"],
    "gate": ["Cleric", "Sorcerer", "Wizard"],
    "geas": ["Bard", "Cleric", "Druid", "Paladin", "Wizard"],
    "gentle repose": ["Cleric", "Wizard"],
    "giant insect": ["Druid"],
    "glibness": ["Bard", "Warlock"],
    "globe of invulnerability": ["Sorcerer", "Wizard"],
    "glyph of warding": ["Bard", "Cleric", "Wizard"],
    "goodberry": ["Druid", "Ranger"],
    "grasping vine": ["Druid", "Ranger"],
    "grease": ["Wizard"],
    "greater invisibility": ["Bard", "Sorcerer", "Wizard"],
    "greater restoration": ["Bard", "Cleric", "Druid"],
    "guardian of faith": ["Cleric"],
    "guards and wards": ["Bard", "Wizard"],
    "guidance": ["Cleric", "Druid"],
    "guiding bolt": ["Cleric"],
    "gust of wind": ["Druid", "Sorcerer", "Wizard"],
    # H
    "hail of thorns": ["Ranger"],
    "hallow": ["Cleric"],
    "hallucinatory terrain": ["Bard", "Druid", "Warlock", "Wizard"],
    "harm": ["Cleric", "Druid"],
    "haste": ["Sorcerer", "Wizard"],
    "heal": ["Cleric", "Druid"],
    "healing word": ["Bard", "Cleric", "Druid"],
    "heat metal": ["Bard", "Druid"],
    "hellish rebuke": ["Warlock"],
    "heroes' feast": ["Cleric", "Druid"],
    "heroism": ["Bard", "Paladin"],
    "hex": ["Warlock"],
    "hold monster": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "hold person": ["Bard", "Cleric", "Druid", "Sorcerer", "Warlock",
                    "Wizard"],
    "holy aura": ["Cleric"],
    "hunger of hadar": ["Warlock"],
    "hunter's mark": ["Ranger"],
    "hypnotic pattern": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    # I
    "ice storm": ["Druid", "Sorcerer", "Wizard"],
    "identify": ["Bard", "Wizard"],
    "illusory script": ["Bard", "Warlock", "Wizard"],
    "imprisonment": ["Warlock", "Wizard"],
    "incendiary cloud": ["Sorcerer", "Wizard"],
    "inflict wounds": ["Cleric"],
    "insect plague": ["Cleric", "Druid", "Sorcerer"],
    "invisibility": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    # J K
    "jump": ["Druid", "Ranger", "Sorcerer", "Wizard"],
    "knock": ["Bard", "Sorcerer", "Wizard"],
    # L
    "legend lore": ["Bard", "Cleric", "Wizard"],
    "leomund's secret chest": ["Wizard"],
    "leomund's tiny hut": ["Bard", "Wizard"],
    "lesser restoration": ["Bard", "Cleric", "Druid", "Paladin", "Ranger"],
    "levitate": ["Sorcerer", "Wizard"],
    "light": ["Bard", "Cleric", "Sorcerer", "Wizard"],
    "lightning arrow": ["Ranger"],
    "lightning bolt": ["Sorcerer", "Wizard"],
    "locate animals or plants": ["Bard", "Druid", "Ranger"],
    "locate creature": ["Bard", "Cleric", "Druid", "Paladin", "Ranger",
                        "Wizard"],
    "locate object": ["Bard", "Cleric", "Druid", "Paladin", "Ranger",
                      "Wizard"],
    "longstrider": ["Bard", "Druid", "Ranger", "Wizard"],
}

LIST_PAGES = (208, 211)

def norm_list_text(s):
    s = s.lower()
    s = re.sub(r"[^a-z]", "", s)
    s = s.replace("i", "l")
    return s




def list_blob():
    """Whole text of the class-list pages, minus intro/footers (no
    attribution; superset used for entry->list presence checks)."""
    parts = []
    for p in pages(BOOK):
        if not (LIST_PAGES[0] <= p["page"] <= LIST_PAGES[1]):
            continue
        for b in p["blocks"]:
            t = b["text"].replace("\n", " ").strip()
            if p["page"] == 208 and b["bbox"][1] < 150:
                continue  # chapter intro band
            if re.fullmatch(
                    r"(part\s*3.*|spells\s*\d*|\d{2,3}|[-–—\s.,;]*|2[I1l]l?|"
                    r"2°9)", t, re.I):
                continue  # footers / page numbers
            parts.append(t)
    return norm_list_text(" ".join(parts))


def _fuzzy_in(key, blob):
    if key in blob:
        return True
    n = len(blob)
    k = len(key)
    if k < 5 or n < k:
        return False
    big = key[:2]
    for delta in (-1, 0, 1):
        w = k + delta
        if w < 4 or w > n:
            continue
        for j in range(n - w + 1):
            if blob[j:j + 2] == big:
                if difflib.SequenceMatcher(
                        None, key, blob[j:j + w]).ratio() >= 0.9:
                    return True
    return False


def build_expected(entries):
    blob = list_blob()
    expected, missing = [], []
    for e in entries:
        key = norm_list_text(e["name"])
        if key and _fuzzy_in(key, blob):
            expected.append(e["name"])
        else:
            missing.append(e["name"])
    return expected, missing


def line_scan_names():
    """Independent heading scan (method B): raw text lines of description
    pages, no block geometry. Returns {name: (page, level, school)}."""
    from common import RAW
    import os as _os
    out = {}
    with open(_os.path.join(RAW, BOOK, "text.txt"), encoding="utf-8") as f:
        txt = f.read()
    for m in re.finditer(r"=== PAGE (\d+) ===\n(.*?)(?==== PAGE |\Z)",
                         txt, re.S):
        pg = int(m.group(1))
        if not (PAGES[0] <= pg <= PAGES[1]):
            continue
        raw = [ln.rstrip() for ln in m.group(2).split("\n")]
        segs = [re.split(r" {5,}", ln.strip()) for ln in raw]
        cands = []
        for i, ss in enumerate(segs):
            for s in ss:
                if s.strip():
                    cands.append((i, _clean_seg(s)))
        for ci in range(len(cands)):
            i, s = cands[ci]
            nxt = [cands[cj][1] for cj in range(ci + 1, len(cands))
                   if cands[cj][0] == i + 1][:2]
            nxt2 = [cands[cj][1] for cj in range(ci + 1, len(cands))
                    if cands[cj][0] == i + 2][:2]
            tries = [s]
            for n in nxt:
                tries.append(s + " " + n)
                for n2 in nxt2:
                    tries.append(s + " " + n + " " + n2)
            for t in tries:
                t2 = re.sub(r"\s+", " ", t.lower())
                for pat, rep in HEAD_PRE_FIXES:
                    t2 = re.sub(pat, rep, t2)
                m2 = HEAD.match(t2) or CANTRIP_HEAD.match(t2)
                if not m2:
                    continue
                gd = m2.groupdict()
                try:
                    lvl = fix_lvl(gd.get("lvl")) if gd.get("lvl") else 0
                except Exception:
                    continue
                school = fix_school(
                    gd.get("school") or (m2.groups()[-2] or ""))
                if school is None:
                    continue
                name = clean_name(gd.get("name") or t2.split()[0])
                if not name or len(name) > 60 or re.search(
                        r"[.!?;,]", name):
                    continue
                if len(name.split()) > 4:
                    continue  # body fragment, not a heading
                key = re.sub(r"\s+", " ",
                             re.sub(r"[^a-z ]", "", name)).strip()
                if key and key not in out:
                    out[key] = (pg, lvl, school)
                break
    return out


def _clean_seg(s):
    return re.sub(r"\s+", " ", s.strip())

def build_entries():
    seq, heads = enumerate_headings()
    sums = load_summaries(UNIT)
    entries = []
    for k, h in enumerate(heads):
        start = h["idx"] + h["nh"]
        end = heads[k + 1]["idx"] if k + 1 < len(heads) else len(seq)
        chunks = []
        for j in range(start, end):
            t = seq[j][3]
            if FOOT.match(t.replace("\n", " ").strip()):
                continue
            chunks.append(t.replace("\n", " "))
        full = clean_body(" ".join(chunks))
        info_text, body = parse_stat_region(full)
        if not info_text:
            print("WARN no casting block:", h["name"], h["page"])
            continue
        casting, rng, vv, ss, mstr, dur, conc = parse_casting(info_text)
        body = fix_body(body)
        hb_raw, desc = parse_higher(body)
        mech = parse_mechanics(desc + " " + (hb_raw or ""))
        if hb_raw:
            hl = hb_raw.lower()
            pm = re.search(
                r"([\dliI]+\s*d\s*[\dliIoO ]+?(?:\s*[+-]\s*\d+)?)\s+for ea?[cs]h s[l1i]o[tl1i] ?"
                r"leve[l1li]+ above", hl)
            if pm:
                mech.setdefault("scaling", {})["perSlotLevelDice"] = \
                    fix_dice(pm.group(1).replace("i", "1"))
            if h["level"] == 0:
                tiers = [fix_dice(t) for t in
                         re.findall(r"\(([\dlI]+\s*d\s*[\dlIoO\s]+)\)", hl)]
                if not tiers:
                    tiers = [fix_dice(t) for t in
                             re.findall(r"by ([\dlI]+\s*d\s*[\dlIoO\s]+)", hl)]
                if tiers:
                    mech.setdefault("scaling", {})["cantripTiers"] = tiers
        tname = title_name(h["name"])
        tname = tname.replace("Restoratlon", "Restoration")
        sm = sums.get(tname, sums.get(tname.lower(), {}))
        entry = {
            "name": tname,
            "level": h["level"],
            "school": h["school"],
            "castingTime": casting,
            "ritual": h["ritual"],
            "range": rng,
            "components": {"v": vv, "s": ss,
                           **({"m": mstr} if mstr else {})},
            "duration": dur,
            "concentration": conc,
            "classes": PL.phb_classes(tname),
            "summary": sm.get("summary", "TODO"),
            "mechanics": mech,
            "source": {"book": BOOK, "page": h["page"]},
        }
        for k in sm.get("drop", []):
            mech.pop(k, None)
        for k, v in sm.get("mechanics", {}).items():
            mech[k] = v
        if sm.get("higher"):
            entry["higherLevels"] = sm["higher"]
        # Verified stat-line corrections (summaries "stats"; pages in notes/spells-phb-e-l.md).
        for k2, v2 in sm.get("stats", {}).items():
            if k2 == "m":
                entry["components"]["m"] = v2
            else:
                entry[k2] = v2
        entry["concentration"] = entry["duration"].lower().startswith("concentration")
        entries.append(entry)
    entries = [e for e in entries if e["name"][:1].upper() in LETTERS]
    return entries


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "probe":
        seq, heads = enumerate_headings()
        el = [h for h in heads if title_name(h["name"])[:1] in LETTERS]
        print("headings total:", len(heads), "E-L:", len(el))
        ct_all = sum(1 for _, _, _, t in seq
                     if re.sub(r"\s+", " ", t.replace("\n", " ")
                               .strip().lower()).startswith("casting time"))
        print("casting-time blocks (all 212-290):", ct_all)
        for h in el:
            print(h["page"], "|", title_name(h["name"]), "|",
                  h["level"], h["school"], "ritual" if h["ritual"] else "")
    elif len(sys.argv) > 1 and sys.argv[1] == "dump":
        seq, heads = enumerate_headings()
        el = [h for h in heads if title_name(h["name"])[:1] in LETTERS]
        out = []
        for h in el:
            k = heads.index(h)
            start = h["idx"] + h["nh"]
            end = heads[k + 1]["idx"] if k + 1 < len(heads) else len(seq)
            chunks = []
            for j in range(start, end):
                t = seq[j][3]
                if FOOT.match(t.replace("\n", " ").strip()):
                    continue
                chunks.append(t.replace("\n", " "))
            full = clean_body(" ".join(chunks))
            out.append(f"===== {title_name(h['name'])} (p{h['page']}, "
                       f"lvl{h['level']} {h['school']}"
                       f"{' ritual' if h['ritual'] else ''}) =====\n"
                       f"{full}\n")
        dp = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                          "e-l-bodies.txt")
        with open(dp, "w", encoding="utf-8") as f:
            f.write("\n".join(out))
        print("wrote", dp, len(out))
    else:
        entries = build_entries()
        seq, heads = enumerate_headings()
        el = [h for h in heads if title_name(h["name"])[:1] in LETTERS]
        anorm = {}
        for h in el:
            key = re.sub(r"\s+", " ", re.sub(
                r"[^a-z ]", "", title_name(h["name"]).lower())).strip()
            anorm[key] = title_name(h["name"])
        bscan = line_scan_names()
        bnb = {n for n in bscan if n[:1].upper() in LETTERS}
        only_a = sorted(anorm[k] for k in set(anorm) - bnb)
        only_b = sorted(bnb - set(anorm))
        print("method A (blocks):", len(anorm),
              "method B (lines):", len(bnb))
        if only_a:
            print("only-A:", only_a)
        if only_b:
            print("only-B:", only_b)
        expected, missing = build_expected(entries)
        print("list-scan missing:", missing)
        write_unit("spells", UNIT, [BOOK], expected, entries)
