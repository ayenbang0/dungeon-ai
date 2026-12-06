"""Extractor for unit `spells-xgte`: every new spell described in Xanathar's
Guide to Everything (descriptions chapter, PDF pp. 151-172).

Method (two independent passes, cross-checked):
  1. `expected` + per-class spell lists are parsed from the class spell lists
     (PDF pp. 148-150), column-aware (3 columns/page, headers route classes).
  2. Entries are parsed from the alphabetical spell descriptions
     (PDF pp. 151-172) by splitting on the 95 `Casting Time:` blocks.
The two passes are cross-checked: entry count must equal the number of
`Casting Time:` occurrences, description order must equal the expected
names sorted alphabetically, and level/school/ritual must agree between
the lists and the descriptions.
Own-words summaries + mechanics corrections live in
tools/extract/summaries/spells-xgte.json (see load_summaries).
Re-running this script reproduces data/spells/spells-xgte.json.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..")))
from tools.extract.common import pages, page_blocks_reading_order, write_unit, load_summaries  # noqa: E402

BOOK = "xanathar-s-guide-to-everything"
UNIT = "spells-xgte"

SCHOOLS = ["abjuration", "conjuration", "divination", "enchantment",
           "evocation", "illusion", "necromancy", "transmutation"]
ABILITIES = ["strength", "dexterity", "constitution", "intelligence", "wisdom", "charisma"]

# Canonical display names for list entries whose PDF text drops punctuation.
CANON_NAMES = {
    "Melfs minute meteors": "Melf's minute meteors",
}

# Description-order slots whose PDF heading is too mangled for exact
# matching (verified by hand against the raw text); value is the expected
# normalized name at that slot.
KNOWN_MANGLED = {
    2: "aganazzarsscorcher",   # "1S SCORCHER" + "AGANAZZAR" ('S dropped)
    51: "melfsminutemeteors",  # "1S MINUTE METEORS" + "MELF"
    81: "tidalwave",           # "1)DAL WAVE"
}


# Display names: the class lists print names in sentence case ("Melf's minute
# meteors"); output uses title case ("Melf's Minute Meteors", "Bones of the Earth").
# Summary keys stay in list (sentence) case.
SMALL_WORDS = {"of", "the", "a", "an", "and", "or", "to", "in", "on", "for", "with"}


def title_name(n):
    out = []
    for i, w in enumerate(n.split(" ")):
        if i > 0 and w.lower() in SMALL_WORDS:
            out.append(w.lower())
        else:
            out.append("-".join(p[:1].upper() + p[1:] for p in w.split("-")))
    return " ".join(out)


# Spells first printed elsewhere and reprinted in XGtE. The XGtE entry is the one
# kept (see notes/spells-xgte.md); the earlier printing is listed in `also`.
# EEPC pages: the 1-based PDF page of each spell's description in EEPC pp15-24
# (description headings, cross-checked with the EEPC parse in
# spells-tasha-eepc-scag-others.py, which no longer emits these spells).
EEPC = "elemental-evil-player-s-companion"
EEPC_PAGE = {
    "abi-dalzim's horrid wilting": 15, "absorb elements": 15, "aganazzar's scorcher": 15,
    "beast bond": 15, "bones of the earth": 15, "catapult": 15, "control flames": 16,
    "control winds": 16, "create bonfire": 16, "dust devil": 17, "earth tremor": 17,
    "earthbind": 17, "elemental bane": 17, "erupting earth": 17, "flame arrows": 18,
    "frostbite": 18, "gust": 19, "ice knife": 19, "immolation": 19,
    "investiture of flame": 19, "investiture of ice": 19, "investiture of stone": 19,
    "investiture of wind": 20, "maelstrom": 20, "magic stone": 20,
    "maximilian's earthen grasp": 20, "melf's minute meteors": 20, "mold earth": 21,
    "primordial ward": 21, "pyrotechnics": 21, "shape water": 21, "skywrite": 22,
    "snilloc's snowball swarm": 22, "storm sphere": 22, "thunderclap": 22,
    "tidal wave": 22, "transmute rock": 22, "vitriolic sphere": 23, "wall of sand": 23,
    "wall of water": 23, "warding wind": 23, "watery sphere": 23, "whirlwind": 24,
}
OTHER_ALSO = {
    "gust": [{"book": "wayfinders-guide-to-eberron", "page": 107}],          # sidebar, p107
    "wall of water": [{"book": "volo-s-guide-to-monsters", "page": 117}],    # sidebar, p117
    "chaos bolt": [{"book": "guildmasters-guide-to-ravnica", "page": 68}],   # "Spell: Chaos Bolt", p68
}


def also_of(name):
    k = name.lower()
    out = []
    if k in EEPC_PAGE:
        out.append({"book": EEPC, "page": EEPC_PAGE[k]})
    out.extend(OTHER_ALSO.get(k, []))
    return out


def norm(s):
    """Lowercase letters-only key used for alphabetical ordering/matching."""
    return re.sub(r"[^a-z]", "", s.lower())


def col_of(block):
    cx = (block["bbox"][0] + block["bbox"][2]) / 2
    return 0 if cx < 200 else (1 if cx < 380 else 2)


def parse_class_lists(all_pages):
    """Returns (expected_names, classes) from pp. 148-150.

    classes: name -> {"classes": [...], "level": n, "school": s, "ritual": bool}
    """
    by_page = {p["page"]: p for p in all_pages}
    classes = {}
    order = []
    cur = [None]
    lvl = [None]

    def setclass(c):
        cur[0] = c
        if c not in classes:
            classes[c] = {}
            order.append(c)

    def entry(name, school, ritual):
        name = " ".join(name.split())
        name = CANON_NAMES.get(name, name)
        if len(name) < 3 or "LEVEL" in name.upper():
            return
        school = school.replace(" ", "")
        if school not in SCHOOLS:
            return
        classes.setdefault(cur[0], {}).setdefault(
            name, {"level": lvl[0], "school": school, "ritual": bool(ritual)})

    seeds = {148: ["BARD", "CLERIC", "DRUID"]}
    pending = [None]  # trailing line of previous block (split "Name (...)")
    for n in (148, 149, 150):
        blocks = sorted(by_page[n]["blocks"],
                        key=lambda b: (b["bbox"][1], b["bbox"][0]))
        cols = [[], [], []]
        for b in blocks:
            cols[col_of(b)].append(b)
        for ci, column in enumerate(cols):
            if n in seeds:
                setclass(seeds[n][ci])
            for b in column:
                t = " ".join(b["text"].split())
                if re.search(r"BARD SPELLS", t) and re.search(r"DRUID SPELLS", t):
                    continue  # combined 3-column header; seeds already set
                h = re.match(r"^(BARD|CLERIC|DRUID|SORCERER|WARLOCK|PALADI\s*N|RANGER|WIZARD)\s+SPELLS", t)
                if h:
                    setclass(h.group(1).replace("PALADI N", "PALADIN").replace(" ", ""))
                    pending[0] = None
                    continue
                if "SPELLS" in t and ("CHAPTER" in t or "Cll1" in t or "PTFR" in t):
                    pending[0] = None
                    continue
                nospace = re.sub(r"\s+", "", t)
                m = re.match(r"^[\(\[]?(CANTRIPS|ANTRIPS|NTRIPS|1ST|LST|IST|2ND|3RD|4TH|5TH|STH|6TH|7TH|\]TH|8TH|9TH)", nospace, re.I)
                if m:
                    lv = m.group(1).upper()
                    lv = {"ANTRIPS": "CANTRIPS", "NTRIPS": "CANTRIPS",
                          "STH": "5TH", "]TH": "7TH", "LST": "1ST", "IST": "1ST"}.get(lv, lv)
                    lvl[0] = 0 if lv.startswith("C") else int(lv[0])
                # OCR reads one opening parenthesis as "{" ("Warding wind {evocation)" in the
                # Wizard 2nd-level run, p150); checked against the page image.
                text = b["text"].replace("{", "(")
                if pending[0] and re.match(r"^\s*\(", text):
                    text = pending[0] + " " + text
                    pending[0] = None
                else:
                    lines = [ln for ln in text.split("\n") if ln.strip()]
                    if lines and not re.search(r"\)\s*$", lines[-1]) and "LEVEL" not in lines[-1]:
                        pending[0] = lines[-1]
                    else:
                        pending[0] = None
                for em in re.finditer(r"([A-Za-z][A-Za-z '\-\.]*?)\s*\(\s*([a-z]+(?:\s+[a-z]+)?)\s*(,\s*ritual\s*)?\)", text):
                    entry(em.group(1), em.group(2), em.group(3))
    # union
    per_spell = {}
    for c in order:
        for name, info in classes[c].items():
            per_spell.setdefault(name, {"classes": [], "level": info["level"],
                                       "school": info["school"], "ritual": info["ritual"]})
            per_spell[name]["classes"].append(c.title())
    return sorted(per_spell), per_spell


def full_text(all_pages, first, last):
    by_page = {p["page"]: p for p in all_pages}
    out = []
    for n in range(first, last + 1):
        out.append("\n".join(b["text"] for b in page_blocks_reading_order(by_page[n])))
    return "\n".join(out)


def parse_level_line(win):
    """Closest (latest) level/cantrip line before a Casting Time block.
    Only accepts a tight `-level <school>` line, so ordinals inside body
    text ("slot of 2nd level or higher", "17th level (4d6)") never match.
    """
    w = re.sub(r"\bStli\b", "5th ", win)  # same length: keeps offsets valid
    w = re.sub(r"\bSth\b", "5th", w)
    w = re.sub(r"/eve/", "level", w)  # Ceremony: OCR "1st-level" as "l st-/eve/"
    cands = []
    for m in re.finditer(r"([A-Za-z]+)\s+can\s*tri\w*", w, re.I):
        sch = re.sub(r"[^a-z]", "", m.group(1).lower())
        if sch in SCHOOLS:
            cands.append((m.start(), {"level": 0, "school": sch,
                                     "ritual": False, "span": m.span()}))
    for om in re.finditer(r"(\d|l|I)\s*(st|nd|rd|th)\s*-\s*level\s+([a-z]+(?: [a-z]+)?)", w, re.I):
        sch = re.sub(r"[^a-z]", "", om.group(3).lower())
        if sch in SCHOOLS:
            d = om.group(1)
            dig = int(d) if d.isdigit() else 1
            seg = w[om.start():om.end() + 20]
            cands.append((om.start(), {"level": dig, "school": sch,
                                       "ritual": "(ritual)" in seg,
                                       "span": (om.start(), om.end())}))
    if not cands:
        return None
    cands.sort(key=lambda c: c[0])
    return cands[-1][1]


FOOT = re.compile(r"^(CHAPTER|C[Jl]?l?APTER|Cll1|PTFR|=== PAGE).*", re.I)


def repair_for_parse(t):
    """Repairs for the mechanics-parsing copy only (never verbatim output)."""
    t = re.sub(r"\s+", " ", t)
    # hyphenated line breaks: letter-hyphen -> drop hyphen, digit-hyphen -> keep
    t = re.sub(r"([A-Za-z])-\s+([a-z])", r"\1\2", t)
    t = re.sub(r"(\d)-\s+([a-z])", r"\1-\2", t)
    for a, b in [("s pell", "spell"), ("ra nged", "ranged"), ("mel ee", "melee"),
                 ("da mage", "damage"), ("ha lf", "half"),
                 ("s uccessful", "successful"),
                 ("a nd", "and"), ("a ny", "any"),
                 ("th e", "the"), ("wit h", "with"), ("o f", "of"),
                 ("o n", "on"), ("t o", "to"), ("i n", "in"),
                 ("yo u", "you"), ("tha t", "that"), ("thi s", "this"),
                 ("mus t", "must"), ("on e", "one"), ("on ly", "only"),
                 ("an y", "any"), ("fro m", "from"), ("fo r", "for"),
                 ("wit hin", "within"), ("crea ture", "creature")]:
        t = re.sub(r"\b" + re.escape(a) + r"\b", b, t)
    for ab in ABILITIES:
        pat = r"\s*".join(list(ab))
        t = re.sub(pat, ab, t, flags=re.I)
    return t


def fix_dice(d):
    d = d.replace(" ", "")
    m = re.match(r"^([lI1-9Ss]\d*|[O0])d([lI0-9O]+)((?:[+-]\d+)?)$", d)
    if not m:
        return None
    a = m.group(1).replace("l", "1").replace("I", "1").replace("S", "5").replace("O", "0")
    b = m.group(2).replace("l", "1").replace("I", "1").replace("O", "0")
    return "%sd%s%s" % (a, b, m.group(3) or "")


DT = "acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|thunder|bludgeoning|piercing|slashing"


def parse_mechanics(main, higher, level):
    mech = {}
    if re.search(r"melee spell attack", main, re.I):
        mech["attack"] = "melee"
    elif re.search(r"ranged spell attack", main, re.I):
        mech["attack"] = "ranged"
    sm = re.search(r"(strength|dexterity|constitution|intelligence|wisdom|charisma) saving throw", main, re.I)
    if sm:
        ctx = main[max(0, sm.start() - 40):sm.start()].lower()
        if "advantage" not in ctx and "automatically succeed" not in ctx:
            mech["save"] = sm.group(1)[:3].lower()
    if re.search(r"half as much damage", main, re.I):
        mech["saveEffect"] = "half damage"
    dmgs = []
    seen = set()
    for dm in re.finditer(r"([lIS\d]\d*\s*d\s*[lI\dO]+(?:\s*[+-]\s*\d+)?)\s+(?:nonmagical\s+)?(%s)\s+damage" % DT, main):
        dd = fix_dice(dm.group(1))
        if dd and (dd, dm.group(2)) not in seen:
            seen.add((dd, dm.group(2)))
            dmgs.append({"dice": dd, "type": dm.group(2)})
    if dmgs:
        mech["damage"] = dmgs
    ar = re.search(r"(\d+)-foot-(radius|cube|line|sphere|cylinder|square)", main)
    if ar:
        mech["area"] = "%s-foot %s" % (ar.group(1), ar.group(2))
    if higher:
        pm = re.search(r"(?:increases?|extra)\s+(?:damage\s+)?by\s+([lIS\d]\d*\s*d\s*[lI\dO]+(?:\s*[+-]\s*\d+)?)\s*,?\s*(?:for each|of the type)", higher)
        if pm:
            dd = fix_dice(pm.group(1))
            if dd:
                mech.setdefault("scaling", {})["perSlotLevelDice"] = dd
    if level == 0 and higher is None:
        pass
    if level == 0:
        cm = re.search(r"5th level\s*\(([^)]+)\),\s*11th level\s*\(([^)]+)\),\s*and 17th level\s*\(([^)]+)\)", main)
        if cm:
            tiers = []
            for g in cm.groups():
                dd = fix_dice(re.split(r"\s+or\s+", g)[0])
                if dd:
                    tiers.append(dd)
            if tiers:
                mech.setdefault("scaling", {})["cantripTiers"] = tiers
    hm = re.search(r"(?:restore[sd]?|regains?|heals?)\s+(?:up to\s+)?([lIS\d]\d*\s*d\s*[lI\dO]+(?:\s*[+-]\s*\d+)?)\s+hit points", main)
    if hm:
        dd = fix_dice(hm.group(1))
        if dd:
            mech["healing"] = dd
    conds = []
    for c in ["blinded", "charmed", "deafened", "frightened", "grappled",
              "incapacitated", "invisible", "paralyzed", "petrified",
              "poisoned", "prone", "restrained", "stunned", "unconscious",
              "exhaustion"]:
        for cm in re.finditer(r"\b%s\b" % c, main):
            ctx = main[max(0, cm.start() - 60):cm.end() + 20].lower()
            wide = main[max(0, cm.start() - 60):cm.end() + 40].lower()
            if "immune" in ctx or "no benefit" in wide or "nearly" in ctx:
                continue
            if re.search(r"\b(is|are|become?s?|gains?|inflict|knock|fall|falls|render|turns?|put|while|until|or|suffer|suffers|takes?|half)\b", ctx):
                conds.append(c)
                break
    if conds:
        mech["conditions"] = sorted(set(conds))
    return mech


def clean_stat(v):

    """Single stat value: first line + lowercase continuations (drops stray
    caps fragments like the split AGANAZZAR/MELF heading parts)."""
    lines = [ln.strip() for ln in v.split("\n") if ln.strip()]
    if not lines:
        return ""
    kept = [lines[0]]
    for ln in lines[1:]:
        if ln and (ln[0].islower() or ln[0].isdigit()):
            kept.append(ln)
        else:
            break
    return " ".join(kept)


STAT_FIXES = [("Instanta neous", "Instantaneous"), ("instantaneous", "Instantaneous"),
              ("S elf", "Self"), ("s pell", "spell"), ("a nd", "and"),
              ("con- sumes", "consumes"), ("con- s", "cons"),
              ("black s ilk", "black silk"),
              ("R ange", "Range"), (" , ", ", "), ("Y, S, M (a living flea)", "V, S, M (a living flea)")]


def fix_stat(s):
    s = re.sub(r"\s+", " ", s).strip()
    s = re.sub(r"([A-Za-z])-\s+([a-z])", r"\1\2", s)
    for a, b in STAT_FIXES:
        s = s.replace(a, b)
    s = re.sub(r"^l\b", "1", s)
    s = re.sub(r"\s+,", ",", s)
    s = re.sub(r",\s*,", ",", s)
    return s.strip()


def main():
    all_pages = pages(BOOK)
    expected, listed = parse_class_lists(all_pages)
    assert len(expected) == 95, "expected %d spells from lists, want 95: %s" % (
        len(expected), sorted(expected))

    text = full_text(all_pages, 151, 172)
    matches = list(re.finditer(r"Casting Time\s*:", text))
    assert len(matches) == 95, "Casting Time blocks: %d" % len(matches)

    # locate level lines + heading starts
    infos = []
    for m in matches:
        winstart = max(0, m.start() - 500)
        win = text[winstart:m.start()]
        lv = parse_level_line(win)
        assert lv is not None, "no level line before offset %d: %r" % (m.start(), win[-200:])
        infos.append((m, winstart, win, lv))

    hstarts = []
    for (m, winstart, win, lv) in infos:
        s = lv["span"][0]
        rawlines = win[:s].split("\n")
        while rawlines and not rawlines[-1].strip():
            rawlines.pop()
        j = len(rawlines) - 1
        n = 0
        while j >= 0 and n < 2 and re.match(r"^[A-Z0-9' \.\-\)\(\]/]{1,45}$", rawlines[j].strip()) \
                and "CHAPTER" not in rawlines[j]:
            j -= 1
            n += 1
        assert n >= 1, "no heading lines at offset %d" % m.start()
        # raw (unstripped) join: exact round-trip offset of the heading start
        off = winstart + len("\n".join(rawlines[:j + 1])) + (1 if j + 1 > 0 else 0)
        hstarts.append(off)
    # name assignment: description order == letters-only sorted expected
    exp_sorted = sorted(expected, key=norm)
    assert [norm(e) for e in exp_sorted] == sorted(norm(e) for e in expected)
    names = []
    for i, (m, winstart, win, lv) in enumerate(infos):
        s, e = lv["span"]
        pre = [ln.strip() for ln in win[:s].split("\n") if ln.strip()]
        post = [ln.strip() for ln in win[e:].split("\n") if ln.strip()]
        before = pre[-1] if pre else ""
        after = post[0] if post else ""
        opts = {norm(before), norm(after), norm(before + " " + after),
                norm(after + " " + before)}
        want = norm(exp_sorted[i])
        if want not in opts:
            assert KNOWN_MANGLED.get(i) == want, \
                "slot %d: heading %r/%r does not match %r" % (i, before, after, exp_sorted[i])
        names.append(exp_sorted[i])

    # stats + bodies
    summaries = load_summaries(UNIT)
    entries = []
    for i, (m, winstart, win, lv) in enumerate(infos):
        seg = text[m.start():m.start() + 1500]

        def grab(a, b):
            mm = re.search(re.escape(a) + r"\s*:\s*(.*?)\s*" + re.escape(b) + r"\s*:", seg, re.S)
            return mm.group(1) if mm else None

        ct = fix_stat(clean_stat(grab("Casting Time", "Range") or ""))
        rg = fix_stat(clean_stat(grab("Range", "Components") or ""))
        cp_raw = fix_stat(clean_stat(grab("Components", "Duration") or ""))
        dm = re.search(r"Duration\s*:\s*([^\n]+(?:\n(?![A-Z])[^\n]+)?)", seg)
        du = fix_stat(clean_stat(dm.group(1) if dm else ""))
        assert ct and rg and cp_raw and du, "stats fail slot %d (%s)" % (i, names[i])

        vm = re.search(r"\bV\b", cp_raw)
        sm_ = re.search(r"\bS\b", cp_raw)
        mm_ = re.search(r"\bM\b", cp_raw)
        if names[i] == "Infestation":
            vm = True  # OCR "Y, S, M": Components are V, S, M (a living flea)
        mmat = re.search(r"M\s*\((.*)\)", cp_raw, re.S)
        components = {"v": bool(vm), "s": bool(sm_)}
        if mm_:
            components["m"] = re.sub(r"\s+", " ", (mmat.group(1) if mmat else "")).strip()

        du_raw = (dm.group(1) if dm else "").split("\n")[0]
        dur_end = text.find("\n", text.find(du_raw, m.start())) + 1
        bend = hstarts[i + 1] if i + 1 < len(hstarts) else len(text)
        body_lines = []
        for ln in text[dur_end:bend].split("\n"):
            st = ln.strip()
            if not st or FOOT.match(st):
                continue
            body_lines.append(st)
        body = " ".join(body_lines)
        hm = re.search(r"At Higher Levels[\.\-—]\s*", body)
        higher_raw = body[hm.end():].strip() if hm else None
        body_main = body[:hm.start()].strip() if hm else body

        parsed = repair_for_parse(body_main)
        hparsed = repair_for_parse(higher_raw) if higher_raw else None
        mech = parse_mechanics(parsed, hparsed, lv["level"])

        # cross-check lists vs descriptions
        li = listed[names[i]]
        assert li["level"] == lv["level"], "%s: list L%d != desc L%d" % (names[i], li["level"], lv["level"])
        assert li["school"] == lv["school"], "%s: list %s != desc %s" % (names[i], li["school"], lv["school"])
        assert li["ritual"] == lv["ritual"], "%s: ritual mismatch" % names[i]

        ssum = summaries.get(names[i], {})
        for k, v in (ssum.get("mech") or {}).items():
            if v is None:
                mech.pop(k, None)
            else:
                mech[k] = v
        for k, v in (ssum.get("fix") or {}).items():
            if k == "castingTime":
                ct = v
            elif k == "range":
                rg = v
            elif k == "duration":
                du = v
            elif k == "components":
                components = v

        # source page filled in after the loop
        entries.append({
            "name": title_name(names[i]),
            "level": lv["level"],
            "school": lv["school"],
            "castingTime": ct,
            "ritual": lv["ritual"],
            "range": rg,
            "components": components,
            "duration": du,
            "concentration": "Concentration" in du,
            "classes": sorted(li["classes"]),
            "summary": ssum.get("summary", ""),
            "mechanics": mech,
            "source": {"book": BOOK, "page": 0},  # filled in below
            "also": also_of(names[i]),
        })
        if higher_raw and ssum.get("higher"):
            entries[-1]["higherLevels"] = ssum["higher"]
    # real page numbers from offsets
    by_page = {p["page"]: p for p in all_pages}
    bounds = []
    acc = 0
    for n in range(151, 173):
        bounds.append((acc, n))
        acc += len("\n".join(b["text"] for b in page_blocks_reading_order(by_page[n]))) + 1
    for e, (m, _, _, _) in zip(entries, infos):
        e["source"]["page"] = max(n for (off, n) in bounds if off <= m.start())

    for e in entries:
        assert e["summary"], "missing summary for %s" % e["name"]
        assert len(e["summary"].split()) <= 60, "summary too long for %s" % e["name"]
        if "higherLevels" in e:
            assert len(e["higherLevels"].split()) <= 60, "higher too long for %s" % e["name"]
    assert len(EEPC_PAGE) == 43
    assert all(k in {n.lower() for n in names} for k in list(EEPC_PAGE) + list(OTHER_ALSO))
    write_unit("spells", UNIT,
               [BOOK, EEPC, "guildmasters-guide-to-ravnica", "volo-s-guide-to-monsters",
                "wayfinders-guide-to-eberron"],
               [title_name(n) for n in expected], entries)


if __name__ == "__main__":
    main()
