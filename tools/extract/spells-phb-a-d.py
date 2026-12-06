"""Extractor for unit spells-phb-a-d (PHB chapter 11 spells, names A-D).

Reads raw/<book>/pages.jsonl via common.py; merges authored prose/classes from
summaries/spells-phb-a-d.json; writes data/spells/spells-phb-a-d.json.

Source pages: descriptions PDF pp.212-237; class lists PDF pp.208-212top.
EXPECTED below was transcribed by hand from the class-list pages (independent
of the description parser); classes per spell likewise. See notes/spells-phb-a-d.md.
"""

import json, os, re, sys

CT_RE = re.compile(r"(?i)c?as[lt]ing time")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries
import phb_class_lists as PL

BOOK = "player-s-handbook"
UNIT = "spells-phb-a-d"
CATEGORY = "spells"

SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment",
           "evocation", "illusion", "necromancy", "transmutation"]

FOOT = re.compile(r'PART.*SP|^2[I1l]l?$|^[,\.\-\u2014;]+$|\bSP[F\u00a3]L', re.I)

# Hand-transcribed from the class spell lists, pp.208-212top (union A-D).
EXPECTED = [
"Acid Splash", "Aid", "Alarm", "Alter Self", "Animal Friendship", "Animal Messenger",
"Animal Shapes", "Animate Dead", "Animate Objects", "Antilife Shell", "Antimagic Field",
"Antipathy/Sympathy", "Arcane Eye", "Arcane Gate", "Arcane Lock", "Armor of Agathys",
"Arms of Hadar", "Astral Projection", "Augury", "Aura of Life", "Aura of Purity",
"Aura of Vitality", "Awaken", "Bane", "Banishing Smite", "Banishment", "Barkskin",
"Beacon of Hope", "Beast Sense", "Bestow Curse", "Bigby's Hand", "Blade Barrier",
"Blade Ward", "Bless", "Blight", "Blinding Smite", "Blindness/Deafness", "Blink",
"Blur", "Branding Smite", "Burning Hands", "Call Lightning", "Calm Emotions",
"Chain Lightning", "Charm Person", "Chill Touch", "Chromatic Orb", "Circle of Death",
"Circle of Power", "Clairvoyance", "Clone", "Cloud of Daggers", "Cloudkill",
"Color Spray", "Command", "Commune", "Commune with Nature", "Compelled Duel",
"Comprehend Languages", "Compulsion", "Cone of Cold", "Confusion", "Conjure Animals",
"Conjure Barrage", "Conjure Celestial", "Conjure Elemental", "Conjure Fey",
"Conjure Minor Elementals", "Conjure Volley", "Conjure Woodland Beings",
"Contact Other Plane", "Contagion", "Contingency", "Continual Flame", "Control Water",
"Control Weather", "Cordon of Arrows", "Counterspell", "Create Food and Water",
"Create or Destroy Water", "Create Undead", "Creation", "Crown of Madness",
"Crusader's Mantle", "Cure Wounds", "Dancing Lights", "Darkness", "Darkvision",
"Daylight", "Death Ward", "Delayed Blast Fireball", "Demiplane", "Destructive Wave", "Detect Evil and Good", "Detect Magic", "Detect Poison and Disease",
"Detect Thoughts", "Dimension Door", "Disguise Self", "Disintegrate",
"Dispel Evil and Good", "Dispel Magic", "Dissonant Whispers", "Divination",
"Divine Favor", "Divine Word", "Dominate Beast", "Dominate Monster", "Dominate Person",
"Drawmij's Instant Summons", "Dream", "Druidcraft",
]


def norm_level_line(s):
    L = s.lower()
    L = re.sub(r"ca[l1i|]+trip", "cantrip", L)
    L = L.replace("antrip", "cantrip")
    L = re.sub(r"\bi+[l1]+usion\b", "illusion", L)
    L = L.replace("iiiusion", "illusion")
    L = L.replace("evei", "evel").replace("evej", "evel")
    L = L.replace("/st", "1st").replace("ls~level", "1st-level").replace("ls-level", "1st-level")
    L = re.sub(r"\b[il|]st\b", "1st", L)
    return L


def is_level_line(s):
    L = norm_level_line(s.strip())
    return bool(re.search(r"(cantrip|1st|2nd|3rd|[4-9]th|0th|\d\s*(st|nd|rd|th))", L))


ORDINAL_ONLY = re.compile(r"[\d/\s]*(st|nd|rd|th)?\s*(level|cantrip)?$", re.I)


def first_line_upper(s):
    fl = [ln.strip() for ln in s.split("\n") if ln.strip()]
    if not fl:
        return False
    letters = [c for c in fl[0] if c.isalpha()]
    return len(letters) >= 2 and sum(1 for c in letters if c.isupper()) / len(letters) > 0.8


def iter_stream():
    out = []
    for p in pages(BOOK):
        if 212 <= p["page"] <= 238:
            for b in page_blocks_reading_order(p):
                t = b["text"].strip()
                if t and not FOOT.match(t):
                    out.append((p["page"], t, b["size"]))
    return out


def find_headings(stream):
    heads = []
    i = 0
    while i < len(stream):
        pg, t, _sz = stream[i]
        lines = [ln.strip() for ln in t.split("\n") if ln.strip()]
        lv_idx = len(lines) - 1
        if lv_idx > 0 and lines[lv_idx].startswith("(") and is_level_line(lines[lv_idx - 1]):
            lv_idx -= 1
        if (len(t) < 220 and lines and is_level_line(lines[lv_idx])
                and first_line_upper(t) and not CT_RE.search(t)):
            pre = " ".join(lines[:-1]).strip()
            if pre and not ORDINAL_ONLY.fullmatch(pre):
                heads.append((i, "single"))
                i += 1
                continue
        if lines and first_line_upper(t) and CT_RE.search(t):
            for k in range(min(6, len(lines))):
                if is_level_line(lines[k]):
                    heads.append((i, "merged"))
                    i += 1
                    break
            else:
                i += 1
                continue
            continue
        stripped = t.strip()
        letters = [c for c in stripped if c.isalpha()]
        if (len(stripped) < 60 and letters
                and sum(1 for c in letters if c.isupper()) / len(letters) > 0.85
                and "\n\n" not in t):
            if ORDINAL_ONLY.fullmatch(re.sub(r"\s+", " ", stripped)):
                i += 1
                continue
            if i + 1 < len(stream):
                t2 = stream[i + 1][1]
                l2 = [ln.strip() for ln in t2.split("\n") if ln.strip()]
                if l2 and is_level_line(l2[0]) and len(t2) < 160:
                    heads.append((i, "double"))
                    i += 2
                    continue
        i += 1
    return heads


def clean_stat(s):
    s = s.replace("Casling Time", "Casting Time").replace("Casting lime", "Casting Time")
    s = re.sub(r"Casting\s*\n?\s*Time", "Casting Time", s)
    s = re.sub(r"Comp\s*\n?\s*onents", "Components", s)
    return s


def split_stat(text):
    parts = re.split(r"(Casting Time|Range|Components|Duration)\s*:", text)
    out = {}
    for k in range(1, len(parts) - 1, 2):
        out[parts[k]] = parts[k + 1].strip()
    return out


def parse_components(comp):
    c = (comp or "").replace("\n", " ")
    cl = c.lower()
    v = bool(re.search(r"(?<!\w)v(?!\w)", cl))
    s = bool(re.search(r"(?<!\w)s(?!\w)", cl))
    mtext = None
    m = re.search(r"\bm\b\s*(.*)", cl)
    if m and m.group(1).strip(" ()"):
        mtext = re.sub(r"\s+", " ", m.group(1).strip(" ()"))
    return v, s, mtext


def fuzzy_school(low):
    for sc in SCHOOLS:
        if sc[:6] in low or sc in low:
            return sc
    for stem, sc in [("abjur", "abjuration"), ("conjur", "conjuration"),
                     ("eonjur", "conjuration"), ("divin", "divination"),
                     ("ench", "enchantment"), ("eneh", "enchantment"),
                     ("evoc", "evocation"), ("evoe", "evocation"),
                     ("illus", "illusion"), ("il/usion", "illusion"),
                     ("necro", "necromancy"), ("neero", "necromancy"),
                     ("nccro", "necromancy"), ("transm", "transmutation"),
                     ("transn", "transmutation")]:
        if stem in low:
            return sc
    return None


def parse_level_school(head_text_all, kind, stream, idx):
    if kind == "double":
        lvl_text = stream[idx + 1][1]
    elif kind == "merged":
        lines = [ln.strip() for ln in stream[idx][1].split("\n") if ln.strip()]
        k = next(k for k, l in enumerate(lines) if is_level_line(l))
        lvl_text = "\n".join(lines[k:k + 2])
    else:
        lines = [ln.strip() for ln in stream[idx][1].split("\n") if ln.strip()]
        _, lvl_text = split_single(lines, single_lv_idx(lines))
    L = norm_level_line(lvl_text)
    if "cantrip" in L or "antrip" in L:
        level = 0
    else:
        m = re.search(r"(\d+)\s*(?:st|nd|rd|th)", L)
        level = int(m.group(1)) if m else 9
    ritual = "ritual" in L
    low = L
    school = None
    for sc in SCHOOLS:
        if sc in low:
            school = sc
            break
    if school is None:
        for stem, sc in [("abjur", "abjuration"), ("conj", "conjuration"), ("divin", "divination"),
                         ("ench", "enchantment"), ("evoc", "evocation"), ("illu", "illusion"),
                         ("necr", "necromancy"), ("neero", "necromancy"),
                         ("nccro", "necromancy"), ("njur", "conjuration"),
                         ("ljur", "conjuration"), ("eneh", "enchantment"),
                         ("evoe", "evocation"), ("il/usion", "illusion"),
                         ("tran", "transmutation"), ("transn", "transmutation")]:
            if stem in low:
                school = sc
                break
    if school is None:
        raise ValueError("no school in " + repr(lvl_text))
    return level, school, ritual


def split_single(lines, lv_idx):
    """Split single-kind heading lines into (name_lines, level_text)."""
    level_text = lines[lv_idx]
    if lv_idx < len(lines) - 1:
        level_text = level_text + " " + " ".join(lines[lv_idx + 1:])
    name_lines = list(lines[:lv_idx])
    if not fuzzy_school(level_text) and len(name_lines) >= 2:
        last = name_lines[-1]
        letters = [c for c in last if c.isalpha()]
        if letters and not all(c.isupper() for c in letters) and fuzzy_school(norm_level_line(last.lower())):
            level_text = last + " " + level_text
            name_lines = name_lines[:-1]
    return name_lines, level_text


def single_lv_idx(lines):
    lv_idx = len(lines) - 1
    if lv_idx > 0 and lines[lv_idx].startswith("(") and is_level_line(lines[lv_idx - 1]):
        lv_idx -= 1
    return lv_idx


def canon_name(kind, stream, idx):
    if kind == "double":
        raw = stream[idx][1]
    elif kind == "merged":
        lines = [ln.strip() for ln in stream[idx][1].split("\n") if ln.strip()]
        raw = "\n".join(lines[:next(k for k, l in enumerate(lines) if is_level_line(l))])
    else:
        lines = [ln.strip() for ln in stream[idx][1].split("\n") if ln.strip()]
        name_lines, _ = split_single(lines, single_lv_idx(lines))
        raw = "\n".join(name_lines)
    return raw


CLEAN_NAMES = {
    "AR MS OF HADAR": "Arms of Hadar",
    "ANTIPATHy/SYMPATHY": "Antipathy/Sympathy",
    "Detect Evil Ano Gooo": "Detect Evil and Good",
    "Detect Poison Ano Disease": "Detect Poison and Disease",
    "Dispel Magie": "Dispel Magic",
}

SMALL_WORDS = {"of", "and", "or", "the", "a", "an", "with", "from", "to"}


def title_name(raw):
    key = raw.strip()
    if key in CLEAN_NAMES:
        return CLEAN_NAMES[key]
    words = re.sub(r"\s+", " ", key.replace("\n", " ")).strip().split(" ")
    out = []
    for w in words:
        lw = w.lower()
        if lw in SMALL_WORDS and out:
            out.append(lw)
        elif "/" in w:
            out.append("/".join(x[:1].upper() + x[1:].lower() if x else x for x in w.split("/")))
        elif "'" in w:
            parts = w.split("'")
            out.append(parts[0][:1].upper() + parts[0][1:].lower() + "'" + "'".join(parts[1:]).lower())
        else:
            out.append(w[:1].upper() + w[1:].lower())
    return CLEAN_NAMES.get(" ".join(out), " ".join(out))
ABIL_MAP = {"strength": "str", "dexterity": "dex", "constitution": "con",
            "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
CONDITIONS = ["blinded", "charmed", "deafened", "frightened", "grappled",
              "paralyzed", "petrified", "poisoned", "prone", "restrained",
              "stunned", "unconscious"]


def fix_body(s):
    s = clean_stat(s)
    s = s.replace("Vou", "You").replace("VOU", "YOU")
    s = s.replace("lhe", "the").replace("lhat", "that").replace("lhan", "than")
    s = s.replace("Duralion", "Duration").replace("Concenlralion", "Concentration")
    s = s.replace("Componenls", "Components").replace("lnstantaneous", "Instantaneous")
    s = s.replace("Conslitution", "Constitution").replace("Se]f", "Self").replace("5elf", "Self")
    s = s.replace("fee!", "feet")
    s = s.replace("OI'", "or ").replace("01'", "or ")
    s = s.replace("up lO", "up to")
    s = s.replace("ISO feel", "150 feet").replace("IS-foot", "15-foot")
    s = s.replace(".radius", "-radius").replace("IOd", "10d")
    s = s.replace("5pecial", "Special").replace("crealure", "creature")
    s = s.replace("lIashes", "flashes").replace("lIat", "flat")
    s = s.replace("doar", "door").replace("Casling", "Casting")
    s = s.replace("Sei f", "Self").replace("aetion", "action")
    s = s.replace("liny", "tiny").replace("bal guano", "bat guano")
    s = s.replace("statuetle", "statuette").replace("tilled", "filled")
    s = s.replace("erushed", "crushed").replace("leveI", "level")
    s = s.replace("levei", "level").replace("Inlelligence", "Intelligence")
    s = re.sub(r"\bInslanlaneous\b|\bInslantaneous\b", "Instantaneous", s).replace("sacrifieial", "sacrificial")
    s = s.replace("coai", "coal").replace("heIm", "helm")
    s = s.replace("thraw", "throw").replace("lhrow", "throw")
    s = s.replace("aviaI", "a vial").replace("I cubic inch", "1 cubic inch")
    s = s.replace("Leveis", "Levels").replace("LeveIs", "Levels").replace("Leve/s", "Levels").replace("lntelligence", "Intelligence")
    s = s.replace("Dexlerily", "Dexterity").replace("Dexlerity", "Dexterity")
    s = re.sub(r"\bar\b", "or", s)
    s = re.sub(r"d1[oO0](?!\[0-9])", "d10", s)
    s = re.sub(r"cube (\d+)\s+feet\s+on\s*each\s+side", r"\1-foot cube", s)
    s = s.replace("foot.high", "foot-tall")
    s = re.sub(r"\bPA\s+RT\b", "PART", s)
    s = re.sub(r"SPELI\.?S", "SPELLS", s)
    s = re.sub(r"\bPART\s*3\s*I?\s*SPELLS?\s*\d*", "", s)
    s = re.sub(r"\bPAR\s*r\s*3\s*SPELL\b", "", s)
    s = re.sub(r"[ \t]{2,}", " ", s)
    s = s.replace('aclion', 'action').replace('act ion', 'action')
    s = s.replace('minule', 'minute').replace('fect', 'feet')
    s = s.replace('necrotie', 'necrotic').replace('lighlning', 'lightning')
    s = s.replace('Hil1her', 'Higher').replace('SeI f', 'Self')
    s = re.sub(r'(\d+)\s*feel\b', r'\1 feet', s)
    s = re.sub(r'(\d+)\.fool\b', r'\1-foot', s)
    s = re.sub(r'(\d+)\.(foot|feet)\b', r'\1-\2', s)
    s = re.sub(r'\blOd(\d)', r'10d\1', s)
    s = re.sub(r'\blO\b', '10', s)
    s = re.sub(r'\bld(\d)', r'1d\1', s)
    s = re.sub(r'\bId(\d)', r'1d\1', s)
    s = re.sub(r'd[lI][oO0](?!\w)', 'd10', s)
    s = s.replace('!nstantaneous', 'Instantaneous').replace('!ire', 'fire')
    s = re.sub(r"\bor(?=\s+[a-z])", "or", s)
    s = s.replace("ar e", "are")
    s = re.sub(r"\bI (action|attack|minute|hour|bonus|reaction)\b", r"1 \1", s)
    return s


def collapse(s):
    return re.sub(r"\s+", " ", s).strip()


def parse_stat(text):
    i = CT_RE.search(text)
    if not i:
        raise ValueError("no Casting Time in " + repr(text[:80]))
    i = i.start()
    j = re.search(r"\nRange\s*:", text[i:])
    k = re.search(r"\nComponen\w*\s*:", text[i:])
    l = re.search(r"\nDuration\s*:", text[i:])
    if not (j and k and l):
        raise ValueError("stat keywords missing in " + repr(text[i:i + 200]))
    j, k, l = i + j.start(), i + k.start(), i + l.start()
    casting = collapse(text[text.find(":", i) + 1:j])
    rng = collapse(text[text.find(":", j) + 1:k])
    comp = collapse(text[text.find(":", k) + 1:l])
    after = text[text.find(":", l) + 1:]
    dlines = [ln.strip() for ln in after.split("\n") if ln.strip()]
    duration = dlines[0]
    m2 = re.match(r"\s*(.*?)\n\s*(up to [^.\n]{1,40})", after, re.S | re.I)
    if duration.lower() == "concentration," and m2:
        duration = collapse(duration + " " + m2.group(2))
        rest = after[m2.end():]
    else:
        rest = after.split(dlines[0], 1)[1] if dlines[0] in after else after
    rest = rest.strip()
    mm = re.search(r"\bM\s*\((.*)\)\s*$", comp, re.S)
    mtext = collapse(mm.group(1)) if mm else None
    base = comp[:mm.start()] if mm else comp
    toks = [t.strip().lower().rstrip('.') for t in re.split(r"[,\s.]+", base) if t.strip()]
    toks = ['s' if t == '5' else t for t in toks]
    v, ss = "v" in toks, "s" in toks
    concentration = duration.lower().startswith("concentration")
    return {"castingTime": casting, "range": rng, "v": v, "s": ss, "m": mtext,
            "duration": duration, "concentration": concentration, "rest": rest}


def norm_dice(d):
    return re.sub(r"\s+", "", d)


DICE_TYPE_RE = re.compile(
    r"(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?)\s*(acid|cold|fire|force|lightning|necrotic|poison|"
    r"psychic|radiant|thunder|bludgeoning|piercing|slashing)\s+damage")
OR_DAMAGE_RE = re.compile(
    r"(\d+\s*d\s*\d+(?:\s*[+-]\s*\d+)?)\s+(acid|cold|fire|force|lightning|necrotic|poison|"
    r"psychic|radiant|thunder|bludgeoning|piercing|slashing)\s+or\s+"
    r"(acid|cold|fire|force|lightning|necrotic|poison|"
    r"psychic|radiant|thunder|bludgeoning|piercing|slashing)\s+damage")


def extract_mech(base, higher, level):
    mech = {}
    low = base.lower()
    if "melee spell attack" in low:
        mech["attack"] = "melee"
    elif "ranged spell attack" in low:
        mech["attack"] = "ranged"
    ms = re.search(r"(strength|stength|dexterity|dexlerity|constitution|conslitution|conslilution|intelligence|inlelligence|lntelligence|wisdom|charisma|charisrna)\s+sav\w*\s+thr\w*",
                   base, re.I)
    if ms:
        mech["save"] = ABIL_MAP[ms.group(1).lower()]
        if re.search(r"half\s+as\s+much\s+damage", low) or re.search(r"takes\s+half\s+damage", low):
            mech["saveEffect"] = "half damage"
        elif re.search(r"\bno effect\b|takes no damage|is negated|\bnegated\b", low):
            mech["saveEffect"] = "negates"
    seen = set()
    dmg = []
    for m in OR_DAMAGE_RE.finditer(base):
        for t in (m.group(2), m.group(3)):
            key = (norm_dice(m.group(1)), t)
            if key not in seen:
                seen.add(key)
                dmg.append({"dice": norm_dice(m.group(1)), "type": t})
    for m in DICE_TYPE_RE.finditer(base):
        key = (norm_dice(m.group(1)), m.group(2))
        if key not in seen:
            seen.add(key)
            dmg.append({"dice": norm_dice(m.group(1)), "type": m.group(2)})
    if dmg:
        mech["damage"] = dmg
    mh = re.search(r"(?:regains?|heals?)\s+(?:[^.]{0,80}?)?(\d+\s*d\s*\d+)", base, re.I)
    if mh and "hit point" in base[mh.start():mh.start() + 120].lower():
        h = norm_dice(mh.group(1))
        if re.fullmatch(r"\d+(d\d+)?([+-]\d+)?", h):
            mech["healing"] = h
    am = re.search(r"\d+\s*-\s*foot\s*-?\s*\w*\s*(?:radius(?:\s+sphere|[.,]\s*\d+\s*-\s*foot\s*-\s*tall\s*cylinder)?|cone|cube|cylinder|line|sphere)", base, re.I)
    if am:
        area = collapse(am.group(0))
        area = area.replace("- ", "-")
        area = re.sub(r"(radius).\s*(\d)", r"\1, \2", area)
        area = re.sub(r"(\d+-foot)-(cube|cylinder|cone|line|sphere)\b", r"\1 \2", area)
        area = re.sub(r"\s+", " ", area).strip()
        mech["area"] = area
    else:
        rm = re.search(r"\(([^)]*(?:cone|cube|cylinder|line|radius|sphere)[^)]*)\)", base)
        if rm:
            inner = re.search(r"\d+\s*-\s*foot\s*-?\s*\w*\s*(?:radius|cylinder|cone|cube|line|sphere)",
                              rm.group(1), re.I)
            if inner:
                mech["area"] = collapse(inner.group(0))
    if level and level > 0 and higher:
        mi = re.search(r"increases\s+by\s+([\dIl]+\s*d\s*[\dIlO]+)\s+for\s+each", higher, re.I)
        if mi:
            d = re.sub(r"[Il]", "1", norm_dice(mi.group(1)))
            mech["scaling"] = {"perSlotLevelDice": re.sub(r"(?<=\d)O", "0", d)}
    if level == 0:
        mi = re.search(r"increases\s+by\s+(\d+\s*d\s*\d+)", base + " " + (higher or ""), re.I)
        if mi and dmg:
            b = re.fullmatch(r"(\d+)d(\d+)", norm_dice(dmg[0]["dice"]))
            inc = re.fullmatch(r"(\d+)d(\d+)", norm_dice(mi.group(1)))
            if b and inc and b.group(2) == inc.group(2):
                # Tiers are the totals at caster levels 5, 11 and 17 (src/engine/spellcast.ts reads index 0 at 5th).
                mech["scaling"] = {"cantripTiers": [
                    f"{int(b.group(1)) + int(inc.group(1)) * i}d{b.group(2)}" for i in range(1, 4)]}
    lowc = low.replace("blindsight", " ")
    conds = sorted({c for c in CONDITIONS if re.search(r"\b" + c + r"\b", lowc)})
    if conds:
        mech["conditions"] = conds
    return mech


def apply_stats(e, stats):
    """Verified corrections to stat-line fields the OCR text layer garbles (summaries <unit>.json "stats";
    each value was read off the page image or text layer, page noted in notes/spells-phb-a-d.md).
    Keys: castingTime, range, duration, concentration, m (material component text)."""
    for k, v in (stats or {}).items():
        if k == "m":
            e["components"]["m"] = v
        else:
            e[k] = v
    e["concentration"] = e["duration"].lower().startswith("concentration")


def main():
    stream = iter_stream()
    heads = find_headings(stream)
    names = [title_name(canon_name(k, stream, h)) for h, k in heads]
    print("heads:", len(heads), "first:", names[0], "last:", names[-1])
    eq = names.index("Earthquake")
    names = names[:eq]
    print("A-D slice:", len(names), "first:", names[0], "last:", names[-1])
    ct = sum(1 for _, t, _ in stream if CT_RE.search(t))
    print("casting-time blocks (all pages 212-238):", ct)
    summ = load_summaries(UNIT)
    missing = [n for n in names if n not in summ]
    if missing:
        raise SystemExit("missing summaries: " + " | ".join(missing))
    entries = []
    for pos in range(eq):
        (h, k), name = heads[pos], names[pos]
        h2 = heads[pos + 1][0]
        body = "\n".join(t for _, t, _ in stream[h:h2])
        level, school, ritual = parse_level_school(canon_name(k, stream, h), k, stream, h)
        st = parse_stat(fix_body(body))
        parts = re.split(r"(?i)at higher levels\.", st["rest"])
        base_text, higher_text = parts[0], parts[1] if len(parts) > 1 else None
        mech = extract_mech(base_text, higher_text or "", level)
        s = summ[name]
        if s.get("mech"):
            mech = {k: v for k, v in {**mech, **s["mech"]}.items() if v is not None}
        comp = {"v": st["v"], "s": st["s"]}
        if st["m"]:
            comp["m"] = st["m"]
        e = {"name": name, "level": level, "school": school,
             "castingTime": st["castingTime"], "ritual": ritual, "range": st["range"],
             "components": comp, "duration": st["duration"],
             "concentration": st["concentration"], "classes": PL.phb_classes(name),
             "summary": s["summary"], "mechanics": mech,
             "source": {"book": BOOK, "page": stream[h][0]}}
        if s.get("higherLevels"):
            e["higherLevels"] = s["higherLevels"]
        apply_stats(e, s.get("stats"))
        entries.append(e)
    write_unit(category=CATEGORY, unit=UNIT, books=[BOOK], expected=EXPECTED, entries=entries)


if __name__ == "__main__":
    main()
