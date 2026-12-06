"""Extractor for unit spells-phb-m-r: PHB chapter 11 spells whose names start with M through R.

Reads raw/player-s-handbook via tools/extract/common.py, merges authored text from
tools/extract/summaries/spells-phb-m-r.json, and writes data/spells/spells-phb-m-r.json.
Run: python tools/extract/spells-phb-m-r.py [probe|build]
"""
import os, re, sys, unicodedata

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
try:
    from tools.extract import common as C
except ImportError:
    import common as C

UNIT = "spells-phb-m-r"
CATEGORY = "spells"
BOOK = "player-s-handbook"
BOOKS = [BOOK]
SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment", "evocation",
           "illusion", "necromancy", "transmutation"]
# Description pages (PDF numbering) that hold the M-R spell entries, and the class-list pages.
DESC_FIRST, DESC_LAST = 257, 273
CLASS_LIST_PAGES = range(207, 213)

# Canonical M-R spell names (PHB chapter 11 description titles). Titles on the pages are matched to this set.
CANONICAL_MR = [
 "Mage Armor", "Mage Hand",
 "Magic Circle", "Magic Jar", "Magic Missile", "Magic Mouth", "Magic Weapon", "Major Image",
 "Mass Cure Wounds", "Mass Heal", "Mass Healing Word", "Mass Suggestion", "Maze",
 "Meld into Stone", "Melf's Acid Arrow", "Mending", "Message", "Meteor Swarm", "Mind Blank",
 "Minor Illusion", "Mirage Arcane", "Mirror Image", "Mislead", "Misty Step", "Modify Memory",
 "Moonbeam", "Mordenkainen's Faithful Hound", "Mordenkainen's Magnificent Mansion",
 "Mordenkainen's Private Sanctum", "Mordenkainen's Sword", "Move Earth", "Nondetection",
 "Nystul's Magic Aura", "Otiluke's Freezing Sphere", "Otiluke's Resilient Sphere",
 "Otto's Irresistible Dance", "Pass without Trace", "Passwall", "Phantasmal Force",
 "Phantasmal Killer", "Phantom Steed", "Planar Ally", "Planar Binding", "Plane Shift",
 "Plant Growth", "Poison Spray", "Polymorph", "Power Word Heal", "Power Word Kill",
 "Power Word Stun", "Prayer of Healing", "Prestidigitation", "Prismatic Spray", "Prismatic Wall",
 "Produce Flame", "Programmed Illusion", "Project Image", "Protection from Energy",
 "Protection from Evil and Good", "Protection from Poison", "Purify Food and Drink", "Raise Dead",
 "Rary's Telepathic Bond", "Ray of Enfeeblement", "Ray of Frost", "Ray of Sickness", "Regenerate",
 "Reincarnate", "Remove Curse", "Resistance", "Resurrection", "Reverse Gravity", "Revivify",
 "Rope Trick",
]

# Title-block fixes where the PDF glyphs defeat both the level and school regexes. Each value is
# read off the printed subtitle line of that entry (PHB p.257-273) and is checked against the raw text.
SUBTITLE_OVERRIDES = {}  # filled only from subtitle lines read off the page; see notes

ALIASES_PRINTED = {"magicjar": "Magic Jar", "magearmor": "Mage Armor"}


def norm_apos(s):
    return s.replace("\u2019", "'").replace("\u2018", "'").replace("\u201b", "'").replace("`", "'")


def norm(s):
    s = unicodedata.normalize("NFKD", norm_apos(s))
    return "".join(c for c in s if not unicodedata.combining(c)).lower()


def edit_dist(a, b):
    if a == b:
        return 0
    prev = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        cur = [i]
        for j in range(1, len(b) + 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1])))
        prev = cur
    return prev[-1]


CANON_NORM = {norm(n): n for n in CANONICAL_MR}


def map_title(raw):
    """Map a parsed title line to a canonical M-R name; None if no canonical name is within 2 edits."""
    key = norm(raw).strip()
    key = re.sub(r"\s+", " ", key)
    key = ALIASES_PRINTED.get(key.replace(" ", ""), key)
    if key in CANON_NORM:
        return CANON_NORM[key]
    best, bd = None, 99
    for cn, orig in CANON_NORM.items():
        d = edit_dist(key, cn)
        if d < bd:
            best, bd = orig, d
    return best if bd <= 2 else None


TITLE_SUB_CUT = re.compile(r"\s+(?:[0-9I]\s*(?:st|nd|rd|th)\b.*|[A-Za-z]*\s*cantrip.*)$", re.I)


def is_title_block(b):
    """Title blocks are ~8.2-8.5pt, mostly capitals, and not page furniture."""
    t = b["text"].strip()
    if not t:
        return False
    if not (7.5 <= (b.get("size") or 0) <= 8.6):
        return False
    first = t.split("\n")[0].strip()
    if len(first) < 4 or first.isdigit():
        return False
    letters = [c for c in first if c.isalpha()]
    if len(letters) < 4:
        return False
    return sum(c.isupper() for c in letters) / len(letters) >= 0.8


def split_title(block_text):
    """Return (title, glued_subtitle) from a title block whose subtitle may share the block."""
    title = " ".join(l.strip() for l in block_text.split("\n")).strip()
    m = TITLE_SUB_CUT.search(title)
    if m and len(title[:m.start()]) >= 4:
        return title[:m.start()].strip(), m.group(0).strip()
    return title, ""


LVLRE = re.compile(r"([0-9I])\s*(?:st|nd|rd|th)\s*[.\-/J]*\s*[l1iI]?(?:eve[l1iI]|-)", re.I)


def fuzzy_school(tl):
    best, bd = None, 99
    words = [w.replace("1", "l") for w in re.findall(r"[a-z1]+", tl)]
    for s in SCHOOLS:
        for w in words:
            if len(w) < 6:
                continue
            d = edit_dist(w, s)
            if d < bd:
                best, bd = s, d
    return best if bd <= 2 else None


def subtitle_info(sub):
    """'2nd-level abjuration (ritual)' / 'Conjuration cantrip' -> (level, school, ritual)."""
    tl = norm_apos(sub).lower()
    # OCR damage seen in the raw subtitle lines of this slice (verified on the page text)
    for bad, good in (("eorijuration", "abjuration"), ("elevocalion", "evocation"), ("iI1usion", "illusion"), ("illusion", "illusion"), ("Je.-", ""), ("je.-", "")):
        tl = tl.replace(bad.lower(), good)
    ritual = "(ritual)" in tl
    if "cantrip" in tl:
        lvl = 0
    else:
        m = LVLRE.search(tl)
        lvl = (1 if m.group(1) in ("I", "i") else int(m.group(1))) if m else None
    return lvl, fuzzy_school(tl), ritual


UNIT_BY_PREFIX = {"min": "minute", "h": "hour", "d": "day", "r": "round", "y": "year"}


def _unit(word, n):
    """Normalises an OCR'd duration unit word ('minutes', 'hOllrs', 'days') to singular, pluralised by n."""
    w = word.lower()
    base = next((v for k, v in UNIT_BY_PREFIX.items() if w.startswith(k)), None)
    if base is None:
        raise ValueError(f"unknown duration unit {word!r}")
    return base if n == 1 else base + "s"


# Values read off the printed Duration lines whose OCR text the parser cannot place (verified on the page).
DURATION_FIXES = {
    "Produce Flame": "10 minutes",
    "Resistance": "Concentration, up to 1 minute",
    "Resurrection": "Instantaneous",
    "Reverse Gravity": "Concentration, up to 1 minute",
    "Revivify": "Instantaneous",
}


def clean_duration(du):
    """Returns the duration value alone (the text after 'Duration:' runs on into the description body).
    Contract: raises ValueError on anything it cannot place as Instantaneous, Until dispelled, Special,
    Concentration up to N unit, or N unit(s)."""
    du = clean_stat_text(du).strip()
    if re.match(r"^[1lI]nstant", du, re.I):
        return "Instantaneous"
    if re.match(r"^Until\s+dispel", du, re.I):
        return "Until dispelled"
    m = re.match(r"^Concentration[,.]?\s*up to\s*(\d+)\s*(\w+)", du, re.I)
    if m:
        n = int(m.group(1))
        return f"Concentration, up to {n} {_unit(m.group(2), n)}"
    m = re.match(r"^Up to\s*(\d+)\s*(\w+)", du, re.I)
    if m:
        n = int(m.group(1))
        return f"Up to {n} {_unit(m.group(2), n)}"
    m = re.match(r"^(\d+)\s*(\w+)", du)
    if m:
        n = int(m.group(1))
        return f"{n} {_unit(m.group(2), n)}"
    raise ValueError(f"unrecognised duration text: {du[:60]!r}")


def clean_stat_text(t):
    t = norm_apos(t)
    for a, b in [("aclion", "action"), ("Componenls", "Components"), ("Concenlralion", "Concentration"),
                 ("Concentralion", "Concentration"), ("pieee", "piece"), ("minialure", "miniature"),
                 ("wilh", "with"), ("feel", "feet"), ("minule", "minute"), ("SeI f", "Self"),
                 ("seIf", "Self"), ("Cancentration", "Concentration"), ("spel1", "spell"),
                 ("f1eece", "fleece"), ("lnstantaneous", "Instantaneous"),
                 ("spellconsumes", "spell consumes"), ("lnstant", "Instant"), ("5elf", "Self"),
                 ("5ight", "Sight"), ("aetion", "action"), ("aclion", "action"), ("actioo", "action"),
                 ("Coneentration", "Concentration"), ("\\O minutes", "10 minutes"), ("1nstant", "Instant"),
                 ("Concentration.", "Concentration,")]:
        t = t.replace(a, b)
    t = re.sub(r"\bV\.\s?S\.?", "V, S", t)
    t = re.sub(r"\bI\b", "1", t)  # OCR "I" for "1" in the stat line
    return t


DURATION_STOP = re.compile(r"^(Vou|You|When|The|A|An|Each|If|At|While|Choose|Once|Until you|Make|As|This)\b")


def take_stat_block(full):
    """Return the 'Casting Time ... Duration <value>' block, with duration values wrapped over lines kept."""
    i = full.find("Casting Time:")
    if i < 0:
        return ""
    lines = full[i:].split("\n")
    out = [lines[0]]
    j = 1
    seen_dur = False
    while j < len(lines):
        ln = lines[j]
        if seen_dur:
            if not ln.strip() or DURATION_STOP.match(ln.strip()):
                break
            out.append(ln)
            if re.search(r"(hour|minute|day|round|year|Instantaneous|dispelled|triggered|trigger|Special|until)s?\.?$", ln.strip(), re.I) \
               or re.search(r"\d\s*(hours?|minutes?|days?|rounds?|years?)\s*$", ln.strip()):
                break
        else:
            out.append(ln)
            if ln.strip().startswith("Duration:"):
                seen_dur = True
                # the value may sit on the same line
        j += 1
    return "\n".join(out)


def parse_stat(stat):
    """Parse the printed stat block into fields. Returns (ct, rg, v, s, material, duration, concentration)."""
    flat = " ".join(clean_stat_text(stat).split())
    ct = re.search(r"Casting Time:\s*(.*?)\s*Range:", flat)
    rg = re.search(r"Range:\s*(.*?)\s*Components:", flat)
    cp = re.search(r"Components:\s*(.*?)\s*Duration:", flat)
    du = re.search(r"Duration:\s*(.*)$", flat)
    if not (ct and rg and cp and du):
        raise ValueError(f"unparseable stat block: {flat[:200]!r}")
    ct, rg, cp, du = ct.group(1).strip(), rg.group(1).strip(), cp.group(1).strip(), du.group(1).strip()
    cp = re.sub(r"\b5\b", "S", cp)  # OCR "5" for "S" in the Components line (a bare 5 is never a quantity here)
    v = bool(re.match(r"^(V|V,)", cp) or re.search(r"(^|[ ,])V([ ,.]|$)", cp.split("(")[0]))
    s = bool(re.search(r"(^|[ ,.])S([ ,.]|$)", cp.split("(")[0]))
    m = re.search(r"\((.*)\)\s*$", cp)
    material = m.group(1).strip() if m and "M" in cp.split("(")[0] else None
    conc = "concentration" in du.lower()
    return ct, rg, v, s, material, du, conc


def build_entries():
    pages = {p["page"]: p for p in C.pages(BOOK)}
    ro = {n: C.page_blocks_reading_order(pages[n], columns=2) for n in range(DESC_FIRST, DESC_LAST + 2)}
    # 1) title blocks in reading order
    titles = []
    for n in range(DESC_FIRST, DESC_LAST + 1):
        for ri, b in enumerate(ro[n]):
            t = b["text"].strip()
            if not t or not is_title_block(b):
                continue
            if re.search(r"PART\s*3|SPELLS\s*2\d\d", t):
                continue
            raw_title, glued = split_title(t)
            name = map_title(raw_title)
            if name is None:
                # outside the M-R slice (titles A-L, S-Z); not an error
                continue
            titles.append({"n": n, "ri": ri, "name": name, "subtitle": glued, "block": t})
    # 2) keep the M-R slice: from Mage Armor to Rope Trick inclusive
    names = [t["name"] for t in titles]
    i0, i1 = names.index("Mage Armor"), names.index("Rope Trick")
    seq = titles[i0:i1 + 1]
    print(f"description titles in M-R slice: {len(seq)}")
    entries = []
    for idx, t in enumerate(seq):
        n, ri = t["n"], t["ri"]
        if idx + 1 < len(seq):
            n2, ri2 = seq[idx + 1]["n"], seq[idx + 1]["ri"]
        else:
            n2, ri2 = DESC_LAST + 1, -1
        chunks = []
        pn = n
        while pn <= n2 and pn in ro:
            for rj, bb in enumerate(ro[pn]):
                if pn == n and rj <= ri:
                    continue
                if pn == n2 and rj >= ri2:
                    break
                chunks.append(bb["text"])
            pn += 1
        full = "\n".join(chunks)
        head_sub = t["subtitle"] + "\n" + full.split("Casting Time:")[0]
        lvl, school, ritual = subtitle_info(head_sub)
        if t["name"] in SUBTITLE_OVERRIDES:
            lvl, school, ritual = SUBTITLE_OVERRIDES[t["name"]]
        stat = take_stat_block(full)  # NOTE: a spell whose duration is not recognised raises in clean_duration
        ct, rg, v, s, material, du, conc = parse_stat(stat)
        try:
            du = clean_duration(du)
        except ValueError:
            # OCR-damaged value: fixed by hand from the printed text (see DURATION_FIXES); unlisted names raise
            du = DURATION_FIXES[t["name"]]
        body = full.split(stat, 1)[1] if stat and stat in full else full
        body = re.sub(r"PART\s*3\s*[lI1]?\s*SPELLS\s*\d+\s*", " ", body)
        body = re.sub(r"\s+", " ", body).strip()
        hl = None
        hm = re.search(r"At Higher Levels?\.(.*)", body, re.S | re.I)
        if hm:
            hl = hm.group(1).strip()
            body = body[:hm.start()].strip()
        entries.append({"name": t["name"], "page": n, "level": lvl, "school": school, "ritual": ritual,
                        "castingTime": ct, "range": rg, "v": v, "s": s, "material": material,
                        "duration": du, "concentration": conc, "body": body, "higher_raw": hl})
    return entries


CLASS_HDR = re.compile(r"\b(BARD|CLERIC|DRUID|PALADIN|RANGER|SORCERER|WARLOCK|WIZARD)\s*SPELLS\b")


def list_blob():
    """Whole text of the class-list pages (dump pp. 208-211; dump p. 207 is
    empty in raw, so bard rows printed on PHB p. 207 are absent here)."""
    pages = {p["page"]: p for p in C.pages(BOOK)}
    parts = []
    for n in CLASS_LIST_PAGES:
        for b in sorted(pages[n]["blocks"], key=lambda b: (b["bbox"][1], b["bbox"][0])):
            parts.append(b["text"])
    return "\n".join(parts)


def ocr_key(t):
    """Comparison key tolerant of OCR confusions (I/l/1, 0/o) and of spacing, hyphens and punctuation."""
    t = norm(t).lower()
    t = t.replace("1", "l").replace("i", "l").replace("0", "o")
    return re.sub(r"[^a-z]", "", t)


# Class lists (PHB pp. 207-211) read off the printed pages: the raw text layer
# wraps names across row blocks ("Protection" / "from Evil ..."), so raw
# substring hits only prove presence, not attribution. Every name below with a
# clean raw hit is presence-checked in build_unit; WRAPPED names are absent
# from raw by construction (verified: zero ocr_key hits in the list blob).
WRAPPED = {
    "Magic Jar", "Mordenkainen's Faithful Hound", "Mordenkainen's Magnificent Mansion",
    "Mordenkainen's Private Sanctum", "Otiluke's Freezing Sphere", "Otiluke's Resilient Sphere",
    "Otto's Irresistible Dance", "Phantasmal Killer", "Prismatic Wall",
    "Protection from Evil and Good", "Rary's Telepathic Bond",
}
CLASS_MAP = {
    "mage armor": ["Sorcerer", "Wizard"],
    "mage hand": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "magic circle": ["Cleric", "Paladin", "Warlock", "Wizard"],
    "magic jar": ["Wizard"],
    "magic missile": ["Sorcerer", "Wizard"],
    "magic mouth": ["Bard", "Wizard"],
    "magic weapon": ["Paladin", "Wizard"],
    "major image": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "mass cure wounds": ["Bard", "Cleric", "Druid"],
    "mass heal": ["Cleric"],
    "mass healing word": ["Cleric"],
    "mass suggestion": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "maze": ["Wizard"],
    "meld into stone": ["Cleric", "Druid"],
    "melf's acid arrow": ["Sorcerer", "Wizard"],
    "mending": ["Bard", "Cleric", "Druid", "Sorcerer", "Wizard"],
    "message": ["Bard", "Sorcerer", "Wizard"],
    "meteor swarm": ["Sorcerer", "Wizard"],
    "mind blank": ["Bard", "Wizard"],
    "minor illusion": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "mirage arcane": ["Bard", "Druid", "Wizard"],
    "mirror image": ["Sorcerer", "Warlock", "Wizard"],
    "mislead": ["Bard", "Wizard"],
    "misty step": ["Sorcerer", "Warlock", "Wizard"],
    "modify memory": ["Bard", "Wizard"],
    "moonbeam": ["Druid"],
    "mordenkainen's faithful hound": ["Wizard"],
    "mordenkainen's magnificent mansion": ["Bard", "Wizard"],
    "mordenkainen's private sanctum": ["Wizard"],
    "mordenkainen's sword": ["Bard", "Wizard"],
    "move earth": ["Druid", "Sorcerer", "Wizard"],
    "nondetection": ["Bard", "Ranger", "Wizard"],
    "nystul's magic aura": ["Wizard"],
    "otiluke's freezing sphere": ["Sorcerer", "Wizard"],
    "otiluke's resilient sphere": ["Wizard"],
    "otto's irresistible dance": ["Bard", "Wizard"],
    "pass without trace": ["Druid", "Ranger"],
    "passwall": ["Sorcerer", "Warlock", "Wizard"],
    "phantasmal force": ["Bard", "Sorcerer", "Wizard"],
    "phantasmal killer": ["Wizard"],
    "phantom steed": ["Sorcerer", "Wizard"],
    "planar ally": ["Cleric"],
    "planar binding": ["Bard", "Cleric", "Druid", "Sorcerer", "Wizard"],
    "plane shift": ["Cleric", "Druid", "Sorcerer", "Warlock", "Wizard"],
    "plant growth": ["Bard", "Druid", "Ranger"],
    "poison spray": ["Druid", "Sorcerer", "Warlock", "Wizard"],
    "polymorph": ["Bard", "Druid", "Sorcerer", "Wizard"],
    "power word heal": ["Bard", "Cleric", "Druid"],
    "power word kill": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "power word stun": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "prayer of healing": ["Cleric"],
    "prestidigitation": ["Bard", "Sorcerer", "Warlock", "Wizard"],
    "prismatic spray": ["Bard", "Sorcerer", "Wizard"],
    "prismatic wall": ["Wizard"],
    "produce flame": ["Druid"],
    "programmed illusion": ["Bard", "Wizard"],
    "project image": ["Bard", "Wizard"],
    "protection from energy": ["Cleric", "Druid", "Ranger", "Sorcerer", "Wizard"],
    "protection from evil and good": ["Cleric", "Paladin", "Warlock", "Wizard"],
    "protection from poison": ["Cleric", "Druid", "Paladin", "Ranger"],
    "purify food and drink": ["Cleric", "Druid", "Paladin"],
    "raise dead": ["Bard", "Cleric", "Paladin"],
    "rary's telepathic bond": ["Wizard"],
    "ray of enfeeblement": ["Warlock", "Wizard"],
    "ray of frost": ["Sorcerer", "Wizard"],
    "ray of sickness": ["Cleric", "Sorcerer", "Wizard"],
    "regenerate": ["Bard", "Cleric", "Druid"],
    "reincarnate": ["Druid"],
    "remove curse": ["Cleric", "Paladin", "Warlock", "Wizard"],
    "resistance": ["Cleric", "Druid"],
    "resurrection": ["Bard", "Cleric"],
    "reverse gravity": ["Druid", "Sorcerer", "Wizard"],
    "revivify": ["Cleric", "Paladin"],
    "rope trick": ["Wizard"],
}


def build_unit(es):
    """Join raw-parsed entries with authored summaries and class lists, then write the unit file.
    Every stat transcribed in the summary is cross-checked against the raw parse; any drift fails."""
    sums = C.load_summaries(UNIT)
    have = {e["name"] for e in es}
    assert have == set(sums), f"summaries/parse mismatch: {sorted(set(sums) ^ have)}"
    assert set(n.lower() for n in have) == set(CLASS_MAP), "CLASS_MAP coverage drift"
    blob = ocr_key(list_blob())
    for n in have:
        if n in WRAPPED:
            assert ocr_key(n) not in blob, f"{n}: unexpectedly present in raw"
        else:
            assert ocr_key(n) in blob, f"{n}: absent from class lists"
    entries = []
    for e in es:
        sm = sums[e["name"]]
        for k in ("level", "school", "castingTime", "range", "duration",
                  "concentration", "ritual"):
            assert e[k] == sm[k], (e["name"], k, repr(e[k]), repr(sm[k]))
        assert e["v"] == sm["components"].get("v", False) and \
            e["s"] == sm["components"].get("s", False), (e["name"], e["v"], e["s"], sm["components"])
        comps = {"v": e["v"], "s": e["s"]}
        if sm["components"].get("m"):
            comps["m"] = sm["components"]["m"]  # free text is hand-transcribed; raw has OCR noise
        assert ("m" in comps) == (e["material"] is not None), (e["name"], e["material"])
        entry = {
            "name": e["name"], "level": e["level"], "school": e["school"],
            "castingTime": e["castingTime"], "ritual": e["ritual"], "range": e["range"],
            "components": comps, "duration": e["duration"],
            "concentration": e["concentration"],
            "classes": CLASS_MAP[e["name"].lower()],
            "summary": sm["summary"], "mechanics": sm.get("mechanics", {}),
            "source": {"book": BOOK, "page": e["page"]},
        }
        if sm.get("higherLevels"):
            entry["higherLevels"] = sm["higherLevels"]
        entries.append(entry)
    # expected = the book's own chapter-11 description titles in the M-R slice
    C.write_unit(CATEGORY, UNIT, BOOKS, sorted(have), entries)


if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "build"
    es = build_entries()
    print(f"entries: {len(es)}")
    bad = [e for e in es if e["level"] is None or not e["school"] or not e["castingTime"] or not e["duration"]]
    print(f"bad: {len(bad)}")
    for e in bad:
        print("BAD", e["name"], e["level"], e["school"], repr(e["castingTime"]), repr(e["duration"]))
    if mode == "probe":
        print("names missing from slice:", [n for n in CANONICAL_MR if n not in {e["name"] for e in es}])
        blob = ocr_key(list_blob())
        print("absent from lists:", sorted(n for n in CANONICAL_MR if ocr_key(n) not in blob))
    else:
        build_unit(es)
