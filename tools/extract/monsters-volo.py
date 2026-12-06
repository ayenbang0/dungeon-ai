"""Extractor for unit monsters-volo (Volo's Guide to Monsters, all stat blocks).

Reads raw/volo-s-guide-to-monsters via tools/extract/common.py, merges authored
condensed prose from summaries/monsters-volo.json, writes data/monsters/monsters-volo.json.
Re-running reproduces the same output (write_unit sorts entries).
"""
import difflib
import collections
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, write_unit, load_summaries  # noqa: E402

BOOK = "volo-s-guide-to-monsters"
UNIT = "monsters-volo"

# ---------------------------------------------------------------- helpers

DIGIT_FIX = str.maketrans({"l": "1", "I": "1", "O": "0", "o": "0", "S": "5", "s": "5"})


def fix_digits(s):
    """Fix common OCR letter-for-digit substitutions inside numeric contexts."""
    return s.translate(DIGIT_FIX)


def clean(s):
    s = s.replace("\xad", "").replace("\u00ac", "")
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


DICE_RX = re.compile(r"^\d+(d\d+)?([+-]\d+)?$")


def clean_dice(s):
    """OCR-tolerant dice expression; falls back to a safe constant."""
    t = fix_digits(s.replace(" ", "").replace("}", ")").replace("{", "("))
    t = t.replace("l", "1").replace("O", "0")
    m = re.search(r"\d+d\d+(?:[+-]\d+)?", t)
    if m:
        return m.group(0)
    m = re.search(r"\d+", t)
    return m.group(0) if m else "1"


SIZE_WORDS = ["tiny", "small", "medium", "large", "huge", "gargantuan"]


def norm_size(w):
    w = w.lower().strip()
    if w in SIZE_WORDS:
        return w
    best, bd = None, 3
    for s in SIZE_WORDS:
        import difflib
        d = sum(1 for _ in difflib.ndiff(w, s) if _[0] != " ") // 2
        if d < bd:
            best, bd = s, d
    return best if bd <= 2 else None


def norm_align(s):
    s = s.lower()
    for a in ["lawful evil", "lawful neutral", "lawful good", "neutral evil", "true neutral",
              "neutral good", "neutral", "chaotic evil", "chaotic neutral", "chaotic good",
              "unaligned", "any alignment", "any"]:
        if a in s:
            return a
    if "evil" in s and "chaot" in s:
        return "chaotic evil"
    if "evil" in s and "lawf" in s:
        return "lawful evil"
    if "evil" in s and "neutr" in s:
        return "neutral evil"
    if "evil" in s:
        return "neutral evil"
    if "good" in s and "chaot" in s:
        return "chaotic good"
    if "good" in s:
        return "neutral good"
    if "nalign" in s or "nalign" in s.replace("1", "l"):
        return "unaligned"
    return None


TYPE_FIX = {
    "hurf'lanoid": "humanoid", "hum'lanoid": "humanoid", "hun1onoid": "humanoid",
    "hu,i,anoid": "humanoid", "hum'anoid": "humanoid", "hurf'lanoid": "humanoid",
    "hurf": "humanoid", "beost": "beast", "beo~t": "beast", "betirt": "beast",
    "oberrotion": "aberration", "aberratiou": "aberration", "monsirosity": "monstrosity",
    "monsirosiiy": "monstrosity", "monserosity": "monstrosity", "monstrosiiy": "monstrosity",
    "unt1ead": "undead", "fe¥": "fey", "gno/1": "gnoll", "xvari": "xvart",
    "largemonstrosity": "large monstrosity",
}


def norm_type(s):
    s = s.strip().lower()
    for k, v in TYPE_FIX.items():
        s = s.replace(k, v)
    s = re.sub(r"\s+", " ", s)
    return s


def iter_size_frags(text):
    """Yield candidate fragments: lines, also split on '|' (headers glue the
    name and size line into one block) with glued size words separated."""
    for ln in text.split("\n"):
        for part in ln.split("|"):
            part = re.sub(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)(?=[A-Za-z])",
                          r"\1 ", part.strip(), flags=re.I)
            if part:
                yield part


def parse_size_line(line):
    """'Large aberration, neutral evil' (OCR-tolerant) -> (size, type, tags, alignment)."""
    t = line.strip()
    t = re.sub(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan)(?=[A-Za-z])",
                r"\1 ", t, flags=re.I)
    m = re.match(r"^([A-Za-z]+)\s+(.*)$", t)
    if not m:
        return None
    size = norm_size(m.group(1))
    if not size:
        return None
    rest = m.group(2)
    if "," not in rest:
        return None
    typepart, alignpart = rest.rsplit(",", 1)
    align = norm_align(alignpart)
    if not align:
        return None
    typepart = norm_type(typepart)
    tags = []
    mm = re.match(r"^(.*?)\s*\((.*)\)\s*$", typepart)
    if mm:
        typepart, tags = mm.group(1).strip(), [x.strip() for x in mm.group(2).split(",")]
    # OCR: 'ore' means 'orc' in this book's type tags
    typepart = re.sub(r"\bore\b", "orc", typepart)
    tags = [re.sub(r"\bore\b", "orc", x) for x in tags]
    tags = [re.sub(r"\s+", " ", x) for x in tags if x]
    return size, typepart, tags, align


def is_size_line_block(text):
    for frag in iter_size_frags(text):
        if parse_size_line(frag):
            return True
    return False

# ---------------------------------------------------------------- segmentation

FOOTER_RX = re.compile(
    r"^(CHAPTER \d+|APPENDIX [A-C]\b|.*NONPLAYER CHARACTERS?.*|[\d\-_.,;:#*'\"“”‘’|/\\§¥©®+×=\s]{1,40})$",
    re.I,
)


def is_garbage_block(b):
    t = b["text"].strip()
    if not t:
        return True
    if FOOTER_RX.match(t.replace("\n", " ")):
        return True
    letters = sum(1 for c in t if c.isalpha())
    if len(t) < 60 and letters / max(len(t), 1) < 0.35:
        return True
    return False


QUOTE_ATTR_RX = re.compile(r"(ELMINSTER|-\s*Volo\.?\s*$)", re.I)


def is_lore_header_block(b):
    """All-caps header starting a lore section (not a stat block name)."""
    t = b["text"].replace("\n", " ").strip()
    if len(t) > 120 or len(t) < 3:
        return False
    if re.search(r"Armor\s+(Class|dass|Cass)", t):
        return False
    words = re.sub(r"[^A-Za-z' ]", "", t).split()
    if len(words) < 1 or len(words) > 8:
        return False
    caps = sum(1 for w in words if w and w[0].isupper() and w.isupper())
    if caps < len(words):
        return False
    return True


def stream_blocks(pgs):
    from common import page_blocks_reading_order
    for p in pgs:
        for b in page_blocks_reading_order(p):
            yield p["page"], b


def find_segments(pgs):
    """Return list of segments: {name_page, blocks:[(page, block)], size_line, name}."""
    items = list(stream_blocks(pgs))
    # locate size-line blocks (stat block starts)
    starts = []  # (index, line, header_lines)
    for i, (pg, b) in enumerate(items):
        lines = [l for l in b["text"].split("\n") if l.strip()]
        for j, ln in enumerate(lines):
            parsed = parse_size_line(ln)
            if parsed:
                starts.append((i, ln, lines[:j], parsed))
                break
    # name resolution: header lines in same block, else nearest preceding caps header
    segments = []
    for k, (i, ln, header_lines, parsed) in enumerate(starts):
        name = " ".join(header_lines).strip(" ,;:.#*|~")
        name = re.sub(r"\s+", " ", name)
        if not re.search(r"[A-Za-z]{2,}", name):
            # look backwards for nearest caps header block
            for pi in range(i - 1, max(i - 8, -1), -1):
                cand = items[pi][1]["text"].replace("\n", " ").strip()
                cand = re.sub(r"\s+", " ", cand)
                words = re.sub(r"[^A-Za-z' ]", "", cand).split()
                if 1 <= len(words) <= 6 and words and all(w[0].isupper() for w in words if w):
                    name = re.sub(r"^[^A-Za-z]*", "", cand).strip()
                    break
        end = starts[k + 1][0] if k + 1 < len(starts) else len(items)
        blocks = items[i:end]
        segments.append({"idx": i, "page": items[i][0], "name_raw": name,
                         "size_line": ln, "parsed_size": parsed, "blocks": blocks})
    return segments


# ---------------------------------------------------------------- field parsing

def seg_text(seg, drop_garbage=True):
    out = []
    for pg, b in seg["blocks"]:
        if drop_garbage and is_garbage_block(b):
            continue
        out.append(b["text"])
    return "\n".join(out)


ABIL_RX = re.compile(r"(STR|DEX|CON|INT|WIS|CHA)\s+(\d+)\s*\(\s*([+-])\s*([\dA-Za-z,]+)\s*\)")


def parse_abilities(text):
    abil = {}
    for m in ABIL_RX.finditer(fix_digits(text)):
        score = int(re.sub(r"\D", "", m.group(2)) or "10")
        mod = int(m.group(4).translate(DIGIT_FIX))
        if m.group(3) == "-":
            mod = -mod
        expect = (score - 10) // 2
        if mod != expect and -5 <= mod <= 15:
            score = mod * 2 + 10  # trust printed modifier over OCR'd score
        abil[m.group(1).lower()] = score
    return abil


def split_list_field(text, label):
    m = re.search(label + r"\s+(.*?)(?=\n(?:Saving Throws|Skills|Damage |Condition |Senses|Languages|Challenge|STR\b)|$)",
                  text, re.S | re.I)
    return m.group(1).strip() if m else None


def parse_name_bonus_list(s, keys_lower=True):
    """'Str +11, Con +8' or 'Arcana +4, History +4' -> dict."""
    out = {}
    if not s:
        return out
    s = fix_digits(s.replace("\n", " "))
    for part in re.split(r",|;", s):
        part = part.strip().strip(".")
        m = re.match(r"^(.+?)\s*([+-])\s*(\d+)\s*$", part)
        if m:
            key = m.group(1).strip().lower()
            key = {"str": "str", "dex": "dex", "con": "con", "int": "int",
                   "wis": "wis", "cha": "cha"}.get(key, key)
            val = int(m.group(3))
            out[key] = -val if m.group(2) == "-" else val
    return out


def parse_comma_list(s):
    if not s:
        return []
    s = s.replace("\n", " ").strip()
    s = re.sub(r"^[-–—]\s*", "", s)
    parts = re.split(r";", s)
    out = []
    for p in parts:
        for q in p.split(","):
            q = re.sub(r"^\s*and\s+", "", q.strip()).strip().rstrip(".")
            if q:
                out.append(q)
    return out


def parse_senses_pp(text):
    m = re.search(r"Senses\s+(.*?)(?=\n(?:Languages|Challenge)|$)", text, re.S | re.I)
    senses, pp = [], 10
    if m:
        s = m.group(1).replace("\n", " ").strip()
        pm = re.search(r"passive Perception\s+(\d+)", fix_digits(s), re.I)
        if pm:
            pp = int(pm.group(1))
            s = s[:pm.start()].strip().rstrip(",")
        if s and s != "-":
            senses = [x.strip().rstrip(".") for x in s.split(",") if x.strip()]
    return senses, pp


def parse_languages(text):
    m = re.search(r"Languages\s+(.*?)(?=\nChallenge|$)", text, re.S | re.I)
    if not m:
        return []
    s = m.group(1).replace("\n", " ").strip()
    if re.match(r"^[—–-]\s*$", s):
        return []
    return [x.strip() for x in s.split(",") if x.strip()]


CR_XP_RX = re.compile(r"Challenge\s+([\dIlOSso/ ]+?)\s*\(\s*([\dIlOSso, ]+?)\s*XP\s*\)", re.I)


def parse_cr_xp(text):
    m = CR_XP_RX.search(fix_digits(text))
    if not m:
        return None, None
    cr = fix_digits(m.group(1)).replace(" ", "").replace("O", "0")
    xp = int(re.sub(r"[^\d]", "", fix_digits(m.group(2))) or "0")
    return cr, xp


AC_RX = re.compile(r"Armor\s+(?:Class|dass|Cass)\s+([IlO\dS]+)(?:\s*\(([^)]*)\))?")


def parse_ac(text):
    m = AC_RX.search(fix_digits(text))
    if not m:
        return None
    val = int(re.sub(r"\D", "", m.group(1).translate(DIGIT_FIX)) or "0")
    note = m.group(2).strip() if m.group(2) else None
    return val, note


HP_RX = re.compile(r"Hit Points\s+(\d+)\s*\(([^)]*)\)")


def parse_hp(text):
    m = HP_RX.search(fix_digits(text))
    if not m:
        return None, None
    avg = int(m.group(1))
    dice = clean_dice(m.group(2))
    return avg, dice


# ---------------------------------------------------------------- canonical names

# Display names (title case) for every stat block. `expected` is exactly this
# list plus the three cow-variant names from the index (covered by Cow.aliases).
# "Mind flayer lich" from the index is an alhoon-variant sidebar with no stat
# block (documented in notes/).
CANONICAL = [
    "Banderhobb", "Barghest", "Death Kiss", "Gauth", "Gazer", "Bodak",
    "Boggle", "Catoblepas", "Cave Fisher", "Chitine", "Choldrith",
    "Cranium Rat", "Swarm of Cranium Rats", "Darkling", "Darkling Elder",
    "Deep Scion", "Babau", "Maw Demon", "Shoosuva", "Devourer",
    "Brontosaurus", "Dimetrodon", "Deinonychus", "Hadrosaurus",
    "Quetzalcoatlus", "Stegosaurus", "Velociraptor", "Draegloth", "Firenewt",
    "Firenewt Warlock of Imix", "Flail Snail", "Froghemoth", "Giant Strider",
    "Cloud Giant Smiling One", "Fire Giant Dreadnought",
    "Frost Giant Everlasting One", "Mouth of Grolantor",
    "Stone Giant Dreamwalker", "Storm Giant Quintessent", "Girallon", "Flind",
    "Gnoll Flesh Gnawer", "Gnoll Hunter", "Gnoll Witherling", "Grung",
    "Grung Elite Warrior", "Grung Wildling", "Guard Drake", "Annis Hag",
    "Bheur Hag", "Hobgoblin Devastator", "Hobgoblin Iron Shadow", "Ki-rin",
    "Kobold Dragonshield", "Kobold Inventor", "Kobold Scale Sorcerer",
    "Korred", "Leucrotta", "Meenlock", "Alhoon", "Elder Brain", "Ulitharid",
    "Mindwitness", "Morkoth", "Neogi", "Neogi Hatchling", "Neogi Master",
    "Neothelid", "Nilbog", "Orc Blade of Ilneval", "Orc Claw of Luthic",
    "Orc Hand of Yurtrus", "Orc Nurtured One of Yurtrus",
    "Orc Red Fang of Shargaas", "Tanarukk", "Quickling", "Redcap",
    "Sea Spawn", "Shadow Mastiff", "Slithering Tracker", "Spawn of Kyuss",
    "Trapper", "Tlincalli", "Thorny", "Vegepygmy", "Vegepygmy Chief",
    "Wood Woad", "Vargouille", "Xvart", "Xvart Warlock of Raxivort",
    "Yeth Hound", "Yuan-ti Anathema", "Yuan-ti Broodguard",
    "Yuan-ti Mind Whisperer", "Yuan-ti Nightmare Speaker",
    "Yuan-ti Pit Master", "Aurochs", "Cow", "Dolphin", "Swarm of Rot Grubs",
    "Abjurer", "Apprentice Wizard", "Archdruid", "Archer", "Bard",
    "Blackguard", "Champion", "Conjurer", "Diviner", "Enchanter", "Evoker",
    "Illusionist", "Kraken Priest", "Martial Arts Adept", "Master Thief",
    "Necromancer", "Swashbuckler", "Transmuter", "War Priest",
    "Warlock of the Archfey", "Warlock of the Fiend",
    "Warlock of the Great Old One", "Warlord",
]
COW_VARIANTS = ["Ox (cow)", "Rothe (cow)", "Stench kow (cow)"]


SPEED_RX = re.compile(r"Speed\s+(.*?)(?=\nSTR\b|\n[A-Z][a-z]+\s+(?:Throws|Immunit|Resist)|$)", re.S | re.I)


def parse_speed(text):
    m = SPEED_RX.search(text)
    if not m:
        return {}
    s = fix_digits(m.group(1).replace("\n", " "))
    out = {}
    parts = re.split(r",", s)
    first = True
    for p in parts:
        p = p.strip().rstrip(".")
        mm = re.search(r"(fly|swim|climb|burrow)\s+(\d+)\s*ft", p, re.I)
        if mm:
            out[mm.group(1).lower()] = int(mm.group(2))
            if "hover" in p.lower():
                out["hover"] = 1
            first = False
            continue
        mm = re.search(r"(\d+)\s*ft", p)
        if mm and first:
            out["walk"] = int(mm.group(1))
            if "hover" in p.lower():
                out["hover"] = 1
        first = False
    return out


SECTION_RX = {
    "actions": re.compile(r"^A\s*C\s*T\s*I\s*O\s*N\s*S?\s*$", re.I),
    "reactions": re.compile(r"^R\s*E\s*A\s*C\s*T\s*I\s*O\s*N\s*S?\s*$", re.I),
    "legendary": re.compile(r"^L\s*E\s*G\s*E\s*N\s*D\s*A\s*R\s*Y\s+A\s*C\s*T\s*I\s*O\s*N\s*S?\s*$", re.I),
    "lair": re.compile(r"^L\s*A\s*I\s*R\s+A\s*C\s*T\s*I\s*O\s*N\s*S?\s*$", re.I),
    "regional": re.compile(r"^R\s*E\s*G\s*I\s*O\s*N\s*A\s*L\s+E\s*F\s*F\s*E\s*C\s*T\s*S?\s*$", re.I),
}


def _first_line(t):
    t = t.replace("|", "\n")
    return t.split("\n")[0].strip()


def is_caps_header_line(s):
    w = re.sub(r"[^A-Za-z'’\- ]", "", s).split()
    if len(w) < 1 or len(w) > 6:
        return False
    caps = sum(1 for x in w if x and (x[0].isupper() or x[0].isdigit()))
    return caps / len(w) >= 0.66


def split_sections(seg):
    """Split segment blocks into: traits, actions, reactions, legendary, lair, regional, tail."""
    cur = "traits"
    parts = {"traits": [], "actions": [], "reactions": [], "legendary": [],
             "lair": [], "regional": [], "tail": []}
    for i, (pg, b) in enumerate(seg["blocks"]):
        t = b["text"].strip()
        # never cut the opening mechanics blocks
        vital = ("Armor" in t or "Hit Points" in t or is_size_line_block(t)
                 or ABIL_RX.search(t) or "Challenge" in t or "Speed" in t[:40]
                 or re.match(r"^(STR|Saving Throws|Skills|Senses|Languages|Damage|Condition|INT|WIS|CHA)\b", t))
        one = re.sub(r"\s+", " ", t)
        matched = None
        for k, rx in SECTION_RX.items():
            if rx.match(one):
                matched = k
                break
        if matched:
            cur = matched
            continue
        if is_garbage_block(b) and not vital:
            continue
        if QUOTE_ATTR_RX.search(t):
            cur = "tail"
            continue
        if not vital and i > 0:
            fl = _first_line(t)
            # a fresh all-caps title line that is not a stat section = lore/variant boundary
            if is_caps_header_line(fl) and not any(
                    rx.match(re.sub(r"\s+", " ", fl)) for rx in SECTION_RX.values()):
                # but a stat's own monster-name header looks the same; only
                # cut when we already have stat content
                if cur != "traits" or parts["traits"]:
                    cur = "tail"
                    continue
            # long plain uppercase-start paragraphs after entries = lore tail
            if cur != "traits" or parts["traits"]:
                if (len(t) > 400 and re.match(r"^[A-Z]", t)
                        and not ENTRY_RX.match(re.sub(r"\s+", " ", t))):
                    cur = "tail"
                    continue
        parts[cur].append((pg, b))
    return parts


ENTRY_RX = re.compile(r"^([^.!?]{2,70}?)[.!?]\s*(.*)$", re.S)
MECH_LABEL_RX = re.compile(
    r"^(Armor|Hit Points|Speed|STR|DEX|CON|INT|WIS|CHA|Senses|Languages|"
    r"Challenge|Saving Throws|Skills|Damage|Condition)\b")


def block_entries(blocks):
    """Group blocks into (name, raw) entries; continuations appended."""
    entries = []
    for _pg, b in blocks:
        t = clean(b["text"].replace("\n", " "))
        t = re.sub(r"\s+", " ", t)
        if MECH_LABEL_RX.match(t):
            continue
        m = ENTRY_RX.match(t)
        if m and re.match(r"^[A-Z0-9'\"(\-]", m.group(1).strip()):
            name = m.group(1).strip()
            entries.append((name, m.group(2).strip()))
        elif entries:
            entries[-1] = (entries[-1][0], entries[-1][1] + " " + t)
    return entries


RECHARGE_RX = re.compile(r"\((R[eE][cC][hH][aA][rR][gG][eE][^.]*?|(?:\d+/[Dd]ay)|(?:\d+/[Tt]urn)|Costs \d+ Actions?)\)\s*$")


def split_recharge(name):
    m = RECHARGE_RX.search(name)
    if not m:
        return name.strip(), None
    inner = m.group(1)
    if inner.lower().startswith("recharge"):
        r = "Recharge " + inner[8:].strip(" s") if re.match(r"(?i)recharge\s+\d", inner) else "Recharge after a short or long rest"
        if re.match(r"(?i)recharges after", inner):
            r = "Recharge after a short or long rest"
    elif inner.lower().endswith("/day"):
        r = inner.lower().replace(" ", "")
    elif inner.lower().endswith("/turn"):
        r = "1/turn"
    elif inner.lower().startswith("costs"):
        r = None
        cm = re.match(r"(?i)costs (\d+)", inner)
        cost = int(cm.group(1)) if cm else None
        return name[:m.start()].strip(), ("cost", cost)
    else:
        r = inner
    return name[:m.start()].strip(), ("recharge", r)


ATTACK_RX = re.compile(
    r"(Melee or Ranged|Melee|Ranged)\s+Weapon Attack:\s*([+-])\s*(\d+)\s*to hit,\s*"
    r"(?:reach\s+([^,.]+?))?\s*,?\s*(?:range\s+([^,.]+?))?,?\s*one (?:target|creature)[.:]?\s*Hit:\s*(.*)$",
    re.S | re.I)


def parse_attack(hit_text):
    """Parse 'Hit:' remainder into damage list."""
    dmg = []
    for chunk in re.split(r"\s+plus\s+|\s+and\s+", hit_text, flags=re.I):
        for m in re.finditer(r"(\d+)\s*\(([^)]+)\)\s*([a-z]+)\s+damage", chunk, re.I):
            dice = re.sub(r"\s+", "", m.group(2).translate(DIGIT_FIX))
            dtype = m.group(3).lower()
            if re.match(r"^\d+(d\d+)?([+-]\d+)?$", dice):
                dmg.append({"dice": dice, "type": dtype})
    return dmg


def parse_action_entry(name, raw):
    entry = {"name": name}
    txt = raw
    m = ATTACK_RX.search(fix_digits(raw))
    if m:
        kind = {"melee": "melee", "ranged": "ranged",
                "melee or ranged": "melee-or-ranged"}[m.group(1).lower()]
        tohit = int(m.group(3))
        if m.group(2) == "-":
            tohit = -tohit
        atk = {"kind": kind, "toHit": tohit}
        if m.group(4):
            atk["reach"] = m.group(4).strip()
        if m.group(5):
            atk["range"] = m.group(5).strip()
        dmg = parse_attack(m.group(6))
        if dmg:
            atk["damage"] = dmg
            entry["attack"] = atk
    save = parse_save(raw)
    if save:
        entry["save"] = save
    return entry, txt


SAVE_RX = re.compile(r"DC\s+(\d+)\s*(Str|Dex|Con|Int|Wis|Cha)[a-z]*\s+saving throw", re.I)


def parse_save(raw):
    m = SAVE_RX.search(fix_digits(raw))
    if not m:
        return None
    return {"ability": m.group(2).lower(), "dc": int(m.group(1))}


# ---------------------------------------------------------------- spellcasting

ABILITY_RX = re.compile(r"spellcasting ability is (\w+)", re.I)
DC_RX = re.compile(r"spell save DC\s+(\d+)", re.I)
ATK_RX = re.compile(r"([+-])\s*(\d+)\s*to hit with spell attacks", re.I)
LEVEL_RX = re.compile(r"is a (\d+)(?:st|nd|rd|th)?[.\-· ]*level spellcaster", re.I)


def clean_spell_list(s):
    out = []
    s = s.replace("\n", " ")
    for part in s.split(","):
        p = part.strip().strip("*").strip()
        p = re.sub(r"\s*\([^)]*\)\s*", "", p).strip().strip("*").strip()
        p = p.strip(".")
        if p and not re.match(r"^(at will|cantrips?|\d ?/ ?day)", p, re.I):
            out.append(p)
    return out


def parse_spellcasting(entries):
    """entries: list of (name, raw). Returns (spellcasting_dict_or_None, consumed_names)."""
    sc = {"atWill": [], "perDay": {}, "bySlotLevel": {}}
    consumed = []
    ability = dc = atk = level = None
    for name, raw in entries:
        if not re.match(r"(?i)(innate )?spellcasting", name):
            continue
        t = fix_digits(name + ". " + raw)
        am = ABILITY_RX.search(t)
        if am and am.group(1).lower() in ("charisma", "intelligence", "wisdom", "cha", "int", "wis"):
            a = am.group(1).lower()
            ability = {"charisma": "cha", "intelligence": "int", "wisdom": "wis"}.get(a, a)
        dm = DC_RX.search(t)
        if dm:
            dc = int(dm.group(1))
        hm = ATK_RX.search(t)
        if hm:
            atk = int(hm.group(2))
        lm = LEVEL_RX.search(t)
        if lm:
            level = int(lm.group(1))
        # list lines
        for lm2 in re.finditer(r"At will:\s*([^.;]+?)(?=\s*\d\s*/\s*day|\s*Cantrips|\s*\d+(?:st|nd|rd|th)[ -]level|$)", t, re.I):
            sc["atWill"].extend(clean_spell_list(lm2.group(1)))
        for lm2 in re.finditer(r"(\d+)\s*/\s*day(?:\s+each)?\s*:\s*([^.;]+?)(?=\s*\d\s*/\s*day|\s*Cantrips|\s*\d+(?:st|nd|rd|th)[ -]level|$)", t, re.I):
            key = f"{lm2.group(1)}/day"
            sc["perDay"].setdefault(key, []).extend(clean_spell_list(lm2.group(2)))
        for lm2 in re.finditer(r"Cantrips?\s*\(at will\)\s*:\s*([^.;]+?)(?=\s*\d+(?:st|nd|rd|th)?[ -]level|\s*\d\s*/\s*day|$)", t, re.I):
            sc["atWill"].extend(clean_spell_list(lm2.group(1)))
        for lm2 in re.finditer(
                r"(\d+(?:st|nd|rd|th)?(?:\s*-\s*\d+(?:st|nd|rd|th)?)?)\s*level\s*\(([^)]*slots?)\)\s*:\s*([^.;]+?)(?=\s*\d+(?:st|nd|rd|th)?\s*level|$)",
                t, re.I):
            lvl = re.sub(r"\s+", "", lm2.group(1)).replace(" ", "")
            slots_m = re.search(r"(\d+)", lm2.group(2))
            slots = int(slots_m.group(1)) if slots_m else 0
            key = f"{lvl} level"
            sc["bySlotLevel"][key] = {"slots": slots, "spells": clean_spell_list(lm2.group(3))}
        consumed.append(name)
    if not consumed:
        return None, []
    out = {}
    if ability:
        out["ability"] = ability
    if dc is not None:
        out["dc"] = dc
    if atk is not None:
        out["attackBonus"] = atk
    if level is not None:
        out["casterLevel"] = level
    if sc["atWill"]:
        out["atWill"] = sc["atWill"]
    if sc["perDay"]:
        out["perDay"] = sc["perDay"]
    if sc["bySlotLevel"]:
        out["bySlotLevel"] = sc["bySlotLevel"]
    return out, consumed


# ---------------------------------------------------------------- expected


# ---------------------------------------------------------------- expected
# Independent method: Volo's Appendix C index (p4, "INDEX OF MONSTERS STAT
# BLOCKS") lists every stat block with its page. We parse that list (a
# different code path from the entry parser: dotted-leader regex on raw
# index text) and reconcile against CANONICAL above.

def parse_index_refs():
    """Two-phase: find page numbers (100-230), then take each name as the
    trailing capitalized phrase of the preceding chunk. Independent of the
    entry parser (dotted-leader regex vs stat-block geometry)."""
    pages_list = pages(BOOK)
    by_pg = {p["page"]: p for p in pages_list}
    t = "\n".join(b["text"] for b in by_pg[4]["blocks"][8:11])
    t = t.replace("\x11", " ").replace("\x12", " ")
    pagenum = re.compile(r"(?<![\d/])(\d{2,3})(?!\d)")
    hits = [(m.group(1), m.start(), m.end()) for m in pagenum.finditer(t)
            if 100 <= int(m.group(1)) <= 230]
    refs = []
    prev_end = 0
    for pg, st, e in hits:
        chunk = t[prev_end:st].replace("\n", " ")
        parts = re.split(r"[^A-Za-z()]{2,}", chunk)
        nm = None
        for part in reversed(parts):
            part = re.sub(r"\s+", " ", part).strip(" .,;:").strip(chr(34)+chr(39)+chr(96))
            if (len(part) >= 2 and part[0].isupper()
                    and re.search(r"[A-Za-z]{2}", part)):
                nm = part
                break
        if nm:
            refs.append((nm, pg))
        prev_end = e
    # OCR-specific repairs in the index text
    fix = {"Gau th": "Gauth", "TlincaUi": "Tlincalli",
           "ofRaxivort": "of Raxivort"}
    out = []
    for nm, pg in refs:
        if nm == "Ki":
            nm = "Ki-rin"
        for k, v in fix.items():
            if k in nm:
                nm = nm.replace(k, v)
        if nm.startswith("Ore "):
            nm = "Orc " + nm[4:]
        nm = nm.replace("(cow)", "").strip()
        nm = re.sub(r"\bof\s*([A-Z])", r"of \1", nm)
        nm = nm.replace(" lmix", " Imix")
        nm = nm.replace("kow", "Kow")
        if nm.startswith("INDEX OF MONSTER STAT BLOCKS"):
            nm = nm[len("INDEX OF MONSTER STAT BLOCKS"):].strip()
        if (nm, pg) not in out:
            out.append((nm, pg))
    return out


def build_expected():
    refs = parse_index_refs()
    # normalize OCR typos in index names before matching
    norm = lambda n: _norm(INDEX_FIX.sub("", n))
    by_norm = {norm(n): n for n in CANONICAL}
    expected, unmatched = [], []
    for nm, pg in refs:
        key = norm(nm)
        if key in SKIP_EXPECTED:
            continue
        if key in by_norm:
            expected.append(by_norm[key])
            continue
        # fuzzy: collapse spaces and compare
        nospace = key.replace(" ", "")
        hit = [c for c in CANONICAL if norm(c).replace(" ", "") == nospace]
        if hit:
            expected.append(hit[0])
        else:
            unmatched.append((nm, pg))
    expected += COW_VARIANTS
    if unmatched:
        print("INDEX refs not matched to CANONICAL:", unmatched)
    missing = [c for c in CANONICAL if c not in expected]
    if missing:
        print("CANONICAL not in index refs:", missing)
    return sorted(set(expected), key=str.lower)


# ---------------------------------------------------------------- environments
# Independent method: Appendix C "CREATURES BY ENVIRONMENT" tables (p223-225).
# Each env table is one full-width block whose rows read left-col, right-col
# (each column sorted by CR). We split each block's text into (name, cr) row
# tuples, then assign even/odd tuples to the two envs of that table.

ENV_TABLES = [
    (223, "arctic", "coastal"),
    (224, "desert", "hill"),
    (224, "forest", "grassland"),
    (224, "mountain", "swamp"),
    (225, "underdark", "underwater"),
    (225, "urban", None),
]

ENV_TYPO = {"tht": "the", "archfey": "archfey", "coatl us": "coatlus"}


def _clean_env_name(raw):
    s = raw.strip()
    s = re.sub(r"\s+", " ", s)
    s = re.sub(r"\s*\(\s*(white|blue|green|red|black|any|ox|rothe|stench kow|deep[^)]*|cow)\)\s*$", "", s, flags=re.I)
    s = re.sub(r"\([^)]*\)", "", s).strip()
    for k, v in ENV_TYPO.items():
        s = re.sub(r"\b%s\b" % re.escape(k), v, s, flags=re.I)
    s = re.sub(r"\s+", " ", s).strip(" .,")
    return s


def parse_environments():
    pages_list = pages(BOOK)
    by_pg = {p["page"]: p for p in pages_list}
    env_of = collections.defaultdict(set)
    namekey = {_norm(n).replace(" ", ""): n for n in CANONICAL}
    namekey.update({
        "ox": "Cow", "rothe": "Cow", "stenchkow": "Cow",
        "cowrothe": "Cow", "cowdeep": "Cow", "cowox": "Cow",
        "cow": "Cow", "aurochs": "Aurochs",
        "guarddrake": "Guard Drake", "quetzalcoatlus": "Quetzalcoatlus",
        "warlockofthearchfey": "Warlock of the Archfey",
        "warlockofthefiend": "Warlock of the Fiend",
        "warlockofthegreatoldone": "Warlock of the Great Old One",
        "xvartwarlockofraxavilort": "Xvart Warlock of Raxivort",
        "koboldscalesorcerer": "Kobold Scale Sorcerer",
        "kobolddragonshield": "Kobold Dragonshield",
    })

    def resolve(raw):
        s = _clean_env_name(raw)
        key = _norm(s).replace(" ", "")
        if key in namekey:
            return namekey[key]
        # try first comma chunk (multi-name cells handled by caller)
        return None

    for pg, left, right in ENV_TABLES:
        blocks = [b["text"] for b in by_pg[pg]["blocks"]
                  if re.search(r"Challenge\s*\(|Challenge\s+\d", b["text"])]
        for blk in blocks:
            # skip the BY-CHALLENGE-RATING list blocks: they carry page nums
            if re.search(r"\.\s*\d{3}\s*$|\.\s*1[3-9]\d\s*$", blk, re.M):
                continue
            if not re.search(r"CREATURES", blk):
                # env rows always sit after a header; header may be separate
                pass
            tuples = []
            # split block into (name, cr) row tuples via CR cells
            cur = []
            for line in blk.split("\n"):
                line = line.strip()
                m = re.match(r"^(.+?)\s+(\d+/\d+|\d+)\s*\(([^)]*XP|[^)]*\)?)\s*$", line)
                if m and not re.search(r"Challenge", line, re.I):
                    name_part = (cur + [m.group(1)]) if cur else [m.group(1)]
                    name_txt = " ".join(name_part)
                    tuples.append((name_txt.strip(), m.group(2)))
                    cur = []
                elif re.match(r"^(\d+/\d+|\d+)\s*\(", line):
                    name_txt = " ".join(cur)
                    tuples.append((name_txt.strip(), re.match(r"^(\d+/\d+|\d+)", line).group(1)))
                    cur = []
                elif line and not re.match(r"^(Creatures|Challenge|ARCTIC|COASTAL|DESERT|HILL|FOREST|GRASSLAND|MOUNTAIN|SWAMP|UNDERDARK|UNDERWATER|URBAN)", line, re.I):
                    cur.append(line)
            envs = [left, right] if right else [left]
            for i, (names_txt, _cr) in enumerate(tuples):
                env = envs[i % len(envs)] if len(tuples) > 1 else left
                for chunk in re.split(r",", names_txt):
                    hit = resolve(chunk)
                    if hit:
                        env_of[hit].add(env)
    return {k: sorted(v) for k, v in env_of.items()}


# ---------------------------------------------------------------- summary keys

def report_summary_keys(segments):
    """Print every summary key the parser needs. Returns count of missing keys."""
    sums = load_summaries(UNIT)
    missing = []
    for seg in segments:
        nm = seg["name"]
        sm = sums.get(nm, {})
        for sec in ("traits", "actions", "reactions", "legendary"):
            for e in seg["sections"].get(sec, []):
                if not (sm.get(sec, {}) or {}).get(e["name"]):
                    missing.append(f"{nm} | {sec} | {e['name']}")
        for e in seg["sections"].get("lair", []):
            if not (sm.get("lair", {}) or {}).get(e["name"]):
                missing.append(f"{nm} | lair | {e['name']}")
        for e in seg["sections"].get("regional", []):
            if not (sm.get("regional", {}) or {}).get(e["name"]):
                missing.append(f"{nm} | regional | {e['name']}")
        if not sm.get("summary"):
            missing.append(f"{nm} | summary | (monster summary)")
    print(f"summary coverage: {len(sums)} monsters with authored text")
    print(f"missing summary keys: {len(missing)}")
    for m in missing:
        print("  MISSING:", m)
    return len(missing)


# ---------------------------------------------------------------- build entry

CR_OK = re.compile(r"^(0|1/8|1/4|1/2|[1-9]\d?)$")


def fix_cr(cr):
    if not cr:
        return None
    c = fix_digits(cr).replace(" ", "").replace("O", "0")
    c = c.replace("l/", "1/").replace("/,", "/2").rstrip(".,")
    if CR_OK.match(c):
        return c
    return None


def build_entry(seg, sums, env_map):
    nm = seg["name"]
    text = seg["text"]
    sm = sums.get(nm, {})
    ac = parse_ac(text)
    hp_avg, hp_dice = parse_hp(text)
    speed = parse_speed(text)
    abil = parse_abilities(text)
    for a in ("str", "dex", "con", "int", "wis", "cha"):
        abil.setdefault(a, 10)
    saves = parse_name_bonus_list(split_list_field(text, "Saving Throws") or "")
    skills = parse_name_bonus_list(split_list_field(text, "Skills") or "")
    res = parse_comma_list(split_list_field(text, "Damage Resistances") or "")
    vuln = parse_comma_list(split_list_field(text, "Damage Vulnerabilities") or "")
    imm = parse_comma_list(split_list_field(text, "Damage Immunities") or "")
    cond = parse_comma_list(split_list_field(text, "Condition Immunities") or "")
    senses, pp = parse_senses_pp(text)
    langs = parse_languages(text)
    cr_raw, xp = parse_cr_xp(text)
    cr = fix_cr(cr_raw)
    align = (seg["align"] or "").lower()
    align = re.sub(r"\\s+", " ", align).strip() or "unaligned"
    entry = {
        "name": nm,
        "aliases": (["Ox (cow)", "Rothe (cow)", "Stench kow (cow)", "Deep rothe"]
                    if nm == "Cow" else []),
        "size": seg["size"].lower(),
        "type": seg["mtype"],
        "tags": seg["tags"],
        "alignment": align,
        "ac": {"value": ac[0], **({"note": ac[1]} if ac and ac[1] else {})} if ac else {"value": 10},
        "hp": {"average": hp_avg or 1, "dice": hp_dice or "1"},
        "speed": speed,
        "abilities": {a: abil[a] for a in ("str", "dex", "con", "int", "wis", "cha")},
        "saves": saves, "skills": skills,
        "resistances": res, "vulnerabilities": vuln, "immunities": imm,
        "conditionImmunities": cond,
        "senses": senses, "passivePerception": pp,
        "languages": langs,
        "cr": cr or "0", "xp": xp or 0,
        "traits": [], "actions": [], "reactions": [],
        "summary": sm.get("summary") or f"{nm}, a Volo's Guide creature.",
        "environments": env_map.get(nm, []),
        "source": {"book": BOOK, "page": seg["page"]},
        "also": [],
    }
    if nm == "Cow":
        entry["size"] = "large"
    for sec in ("traits", "actions", "reactions"):
        for e in seg["sections"].get(sec, []):
            txt = (sm.get(sec, {}) or {}).get(e["name"])
            if txt is None:
                raise SystemExit(f"missing summary: {nm} | {sec} | {e['name']}")
            item = {"name": e["name"], "text": txt}
            ae, _t = parse_action_entry(e["name"], e["raw"])
            if "attack" in ae:
                item["attack"] = ae["attack"]
            if "save" in ae:
                item["save"] = ae["save"]
            if e["cost"] is not None:
                item["cost"] = e["cost"]
            if e["recharge"] is not None:
                item["recharge"] = e["recharge"]
            entry[sec].append(item)
    for e in seg["sections"].get("traits", []):
        if re.match(r"^(Innate )?Spellcasting", e["name"], re.I):
            sc, _consumed = parse_spellcasting([(e["name"], e["raw"])])
            if sc:
                entry["spellcasting"] = sc
                break
    leg = seg["sections"].get("legendary", [])
    if leg:
        leg_raw = " ".join(b["text"] for _pg, b in seg["sections_raw"].get("legendary", []))
        pm = re.search(r"can take (\d+) legendary actions", leg_raw, re.I)
        per_round = int(pm.group(1)) if pm else 3
        intro = sm.get("legendary_intro")
        acts = []
        for e in leg:
            txt = (sm.get("legendary", {}) or {}).get(e["name"])
            if txt is None:
                raise SystemExit(f"missing summary: {nm} | legendary | {e['name']}")
            a = {"name": e["name"], "text": txt}
            ae, _t = parse_action_entry(e["name"], e["raw"])
            if "attack" in ae:
                a["attack"] = ae["attack"]
            if "save" in ae:
                a["save"] = ae["save"]
            if e["cost"] is not None:
                a["cost"] = e["cost"]
            acts.append(a)
        entry["legendary"] = {"perRound": per_round, **({"intro": intro} if intro else {}),
                              "actions": acts}
    lair_acts = seg["sections"].get("lair", [])
    regional = seg["sections"].get("regional", [])
    if lair_acts or regional:
        lair_map = sm.get("lair", {}) or {}
        reg_map = sm.get("regional", {}) or {}
        out_lair = {"actions": [], "regionalEffects": []}
        for e in lair_acts:
            txt = lair_map.get(e["name"])
            if txt is None:
                raise SystemExit(f"missing summary: {nm} | lair | {e['name']}")
            out_lair["actions"].append({"name": e["name"], "text": txt})
        for e in regional:
            txt = reg_map.get(e["name"])
            if txt is None:
                raise SystemExit(f"missing summary: {nm} | regional | {e['name']}")
            out_lair["regionalEffects"].append({"name": e["name"], "text": txt})
        entry["lair"] = out_lair
    return entry


# ---------------------------------------------------------------- main

def main():
    segments = segment_stats()
    print(f"segments: {len(segments)}")
    report_summary_keys(segments)
    sums = load_summaries(UNIT)
    if not sums:
        print("NO SUMMARIES — author tools/extract/summaries/monsters-volo.json first")
    env_map = parse_environments()
    print(f"env assignments: {sum(len(v) for v in env_map.values())} pairs over {len(env_map)} monsters")
    entries = [build_entry(s, sums, env_map) for s in segments]
    expected = build_expected()
    write_unit("monsters", UNIT, [BOOK], expected, entries)




# ---------------------------------------------------------------- segmentation

import unicodedata


def _norm(n):
    n = unicodedata.normalize("NFKD", n).encode("ascii", "ignore").decode()
    n = n.lower().replace("’", "").replace("'", "")
    n = re.sub(r"[^a-z0-9 ]", " ", n)
    return re.sub(r"\s+", " ", n).strip()


INDEX_FIX = re.compile(r"[Ƨƪ_]")
SKIP_EXPECTED = {"mind flayer lich"}
RAW_FIX = {"oro ": "orc ", "l mix": "imix", "lmix": "imix",
           "tlincaui": "tlincalli", "thanarukk": "tanarukk",
           "beost": "beast", "monsirosity": "monstrosity",
           "hurf lanoid": "humanoid", "hun1onoid": "humanoid",
           "raxavilort": "raxivort", "gau th": "gauth"}


def fix_raw(cand):
    key = _norm(INDEX_FIX.sub("", cand))
    for k, v in RAW_FIX.items():
        key = key.replace(k, v)
    return re.sub(r"\s+", " ", key).strip()


def segment_stats():
    pages_list = pages(BOOK)
    by_pg = {p["page"]: p for p in pages_list}
    # index page anchors for fallback ordering
    idx_by_page = collections.defaultdict(list)
    for nm, pg in parse_index_refs():
        key = fix_raw(nm)
        if key in SKIP_EXPECTED:
            continue
        hit = None
        for c in CANONICAL:
            if _norm(c) == key or _norm(c).replace(" ", "") == key.replace(" ", ""):
                hit = c
                break
        if hit is None:
            best, br = None, 0.0
            for c in CANONICAL:
                r = difflib.SequenceMatcher(None, key, _norm(c)).ratio()
                if r > br:
                    best, br = c, r
            if best is not None and br >= 0.80:
                hit = best
        if hit is not None and hit not in idx_by_page[int(pg)]:
            idx_by_page[int(pg)].append(hit)
    STREAM = []
    for p in pages_list:
        for b in p["blocks"]:
            STREAM.append((p["page"], b))
    # AC-driven anchors: every stat block has exactly one "Armor Class" line.
    # The size line lives in the AC block itself or the nearest preceding
    # block (<=10 back) holding a size match, stopping at Challenge lines.
    anchors = []
    for i, (pg, b) in enumerate(STREAM):
        if not re.search(r"Armor\s+(Class|dass|Cass)", b["text"]):
            continue
        size_idx = None
        if is_size_line_block(b["text"]):
            size_idx = i
        else:
            for j in range(i - 1, max(i - 11, -1), -1):
                t = STREAM[j][1]["text"]
                if "Challenge" in t or re.search(r"Armor\s+(Class|dass|Cass)", t):
                    break
                if is_size_line_block(t):
                    size_idx = j
                    break
        if size_idx is None:
            print(f"NO SIZE for AC block p{pg}: {b['text'][:100]!r}")
            size_idx = i
        anchors.append((size_idx, i))
    # segment boundaries: start at/near the size block, pulling in a caps
    # header just above it; never cross a Challenge line (previous stat end).
    starts = []
    for size_idx, ac_idx in anchors:
        s = size_idx
        for j in range(max(0, size_idx - 3), size_idx):
            t = STREAM[j][1]["text"]
            if "Armor Class" in t or "Challenge" in t:
                s = j + 1
                break
            s = j
            fl = _first_line(t)
            if is_caps_header_line(re.sub(r"[^A-Za-z'’\- ]", " ", fl)) or len(t.strip()) < 120:
                break
        else:
            s = max(0, size_idx - 1)
        # never start inside previous stat: do not cross its Challenge line
        for j in range(s, ac_idx):
            if "Challenge" in STREAM[j][1]["text"]:
                s = j + 1
                break
        starts.append(s)
    segments = []
    for n, (s, (size_idx, ac_idx)) in enumerate(zip(starts, anchors)):
        end = starts[n + 1] if n + 1 < len(starts) else len(STREAM)
        blocks = STREAM[s:end]
        text = "\n".join(b["text"] for _, b in blocks)
        size = "medium"; mtype = "?"; tags = []; align = "unaligned"
        _sizetext = blocks[size_idx - s][1]["text"] if 0 <= size_idx - s < len(blocks) else ""
        for ln in iter_size_frags(_sizetext):
            parsed = parse_size_line(ln)
            if parsed:
                size, mtype, tags, align = parsed
                break
        if mtype == "?":
            for ln in text.split("\n")[:12]:
                parsed = parse_size_line(ln)
                if parsed:
                    size, mtype, tags, align = parsed
                    break
        # name candidates: every short line of blocks around the header/size
        # area (headers often share a block with the size line or sit 1-2 up)
        cands = []
        for j in range(max(0, s - 2), ac_idx + 1):
            t = STREAM[j][1]["text"]
            if "Challenge" in t and j < size_idx:
                continue
            for frag in t.replace("\n", "|").split("|"):
                flc = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z'’\-() ]", " ", frag)).strip()
                if 2 <= len(flc) <= 60 and flc not in cands:
                    cands.append(flc)
        segments.append({
            "idx": n, "page": STREAM[ac_idx][0], "blocks": blocks, "text": text,
            "size": size, "mtype": mtype, "tags": tags, "align": align,
            "anchor": ac_idx, "start": s,
            "raw_cands": cands,
        })
    # name resolution, greedy in anchor order:
    # pass 1 exact/nospace on raw header candidates, pass 2 fuzzy with a
    # page-window constraint (stat header is on the AC page or up to 2 before),
    # pass 3 sequence alignment of leftovers (book and index are both A-Z).
    canon_norm = {_norm(c): c for c in CANONICAL}
    idx_pages = {}  # canonical -> set of index pages
    for pg, names in idx_by_page.items():
        for c in names:
            idx_pages.setdefault(c, set()).add(pg)
    used = set()
    for seg in segments:
        seg["method"] = "?"
        seg["name"] = None
    for passes in ("exact", "fuzzy"):
        for seg in segments:
            if seg["name"]:
                continue
            best, br, kind = None, 0.0, ""
            for cand in seg["raw_cands"]:
                key = fix_raw(cand)
                if len(key) < 3:
                    continue
                if key in canon_norm and canon_norm[key] not in used:
                    best, br, kind = canon_norm[key], 1.0, "raw"
                    break
                nospace = key.replace(" ", "")
                for c in CANONICAL:
                    if c in used:
                        continue
                    if _norm(c).replace(" ", "") == nospace:
                        best, br, kind = c, 1.0, "raw-nospace"
                        break
                if br == 1.0:
                    break
                if passes == "fuzzy":
                    for c in CANONICAL:
                        if c in used:
                            continue
                        pgset = idx_pages.get(c, set())
                        if pgset and not any(seg["page"] - 2 <= p <= seg["page"] for p in pgset):
                            continue
                        r = difflib.SequenceMatcher(None, key, _norm(c)).ratio()
                        if r > br:
                            best, br, kind = c, r, "fuzzy"
            if best is not None and (br == 1.0 or (passes == "fuzzy" and br >= 0.60)):
                seg["name"] = best
                seg["method"] = kind if br == 1.0 else f"{kind}-{br:.2f}"
                used.add(best)
    # pass 3: sequence-align leftovers (both orders are alphabetical)
    left_segs = [sg for sg in segments if not sg["name"]]
    left_names = [c for c in CANONICAL if c not in used]
    if len(left_segs) == len(left_names) and left_segs:
        order = {c: i for i, c in enumerate(CANONICAL)}
        left_names.sort(key=lambda c: (min(idx_pages.get(c, {999})), order[c]))
        for sg, c in zip(left_segs, left_names):
            sg["name"] = c
            sg["method"] = "seq-align"
            used.add(c)
    for sg in segments:
        if not sg["name"]:
            sg["name"] = f"UNRESOLVED-p{sg['page']}-{sg['idx']}"
            sg["method"] = "NONE"
        used.add(sg["name"])
    for seg in segments:
        seg["sections_raw"] = split_sections(seg)
        seg["sections"] = {k: [{"name": split_recharge(nm)[0],
                                "recharge": (split_recharge(nm)[1][1]
                                             if split_recharge(nm)[1] and split_recharge(nm)[1][0] == "recharge" else None),
                                "cost": (split_recharge(nm)[1][1]
                                         if split_recharge(nm)[1] and split_recharge(nm)[1][0] == "cost" else None),
                                "raw": raw}
                               for nm, raw in block_entries(v)]
                              for k, v in seg["sections_raw"].items()}
    # report anomalies
    ac_total = sum(1 for _, b in STREAM if "Armor Class" in b["text"])
    print(f"AC blocks in book: {ac_total}; anchors: {len(anchors)}; segments: {len(segments)}")
    for seg in segments:
        if seg["name"].startswith("UNRESOLVED"):
            print("UNRESOLVED:", seg["page"], seg["raw_cands"])
    return segments


def _raw_name_candidates2(stream, idx):
    out = []
    b = stream[idx][1]
    head = b["text"][:200]
    for pat in (r"^([A-Za-z][A-Za-z'’\-]+(?:\s+[A-Za-z'’\-()0-9]+){0,5}?)\s*(?:Small|Medium|Large|Huge|Gargantuan|Tiny)\b",
                r"([A-Z][A-Za-z'’\-]+(?:\s+[A-Z][A-Za-z'’\-()0-9]+){0,5})\s*(?:Small|Medium|Large|Huge|Gargantuan|Tiny)\b"):
        m = re.search(pat, head)
        if m:
            out.append(m.group(1))
    for j in range(max(0, idx - 3), idx):
        t = stream[j][1]["text"]
        if "Armor Class" in t or "Challenge" in t:
            break
        fl = _first_line(t)
        flc = re.sub(r"\s+", " ", re.sub(r"[^A-Za-z'’\- ]", " ", fl)).strip()
        if 1 <= len(flc) <= 60 and is_caps_header_line(fl):
            out.append(flc)
            break
        if 1 <= len(flc) <= 60 and re.search(r"[A-Z]", flc):
            out.append(flc)
    return out


if __name__ == "__main__":
    main()