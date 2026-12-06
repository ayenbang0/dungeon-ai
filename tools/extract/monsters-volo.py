"""Extractor for unit monsters-volo: every stat block in Volo's Guide to Monsters (chapter 3 bestiary,
appendix A beasts, appendix B NPCs; PDF pages 123-221) plus the variants the book defines by listing changes
to a stat block (mind flayer lich, shadow mastiff alpha, ox, rothe, stench kow, xvart speaker).

Method (as monsters-lmop / monsters-mm-2)
- The text layer of these pages is OCR with column breaks, art noise and letter-for-digit swaps (ld8, S ft., (+O)).
  A draft of every stat block was generated from the text layer (column/y order, stat-size fonts, OCR digit repairs)
  and then curated by hand into RAW below (one stat line, trait, action or spell-list line per line), reading the
  rendered page images (raw/_img/volo-p<N>.png) wherever the text layer was garbled, split or ambiguous.
- Guard against curation typos: every number in a RAW line must occur in the OCR text of the stat block's page(s)
  after the same digit repairs; numbers read from the page image where the text layer has none are listed per
  monster in summaries "_imageNumbers" (each checked on the image).
- Formula checks (from monsters-mm-2): printed ability modifier vs score, HP average vs dice, HP bonus vs CON x dice,
  hit die vs size, CR vs XP, saves and skills vs ability + proficiency (or double), passive Perception, attack to-hit vs
  PB + STR/DEX (any ability for spell attacks), damage averages vs dice, save DCs vs 8 + PB + an ability modifier,
  spell save DC / spell attack vs the spellcasting ability. Book values that legitimately break a formula are accepted
  one by one in summaries/monsters-volo.json "_accept" (each was checked on the page image).
- Prose (summary, trait/action text) is own-words text from summaries/monsters-volo.json; every number in it must
  occur in the RAW item it condenses. Attack actions without authored text (null) get text generated from the parsed
  mechanics plus an authored rider.
- expected: Volo's own appendix C list "Stat Blocks by Creature Type" (PDF p. 222).
Run: python3 tools/extract/monsters-volo.py    (CHECK=1: print problems, write /tmp/volo_check.json, no unit file;
RAWFILE=<path>: read RAW from a file instead of the embedded copy, for curation).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "volo-s-guide-to-monsters"
UNIT = "monsters-volo"
CATEGORY = "monsters"

CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
         "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
         "28": 120000, "29": 135000, "30": 155000}
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int",
             "wisdom": "wis", "charisma": "cha"}
SKILL_ABIL = {"Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str",
              "Deception": "cha", "History": "int", "Insight": "wis", "Intimidation": "cha",
              "Investigation": "int", "Medicine": "wis", "Nature": "int", "Perception": "wis",
              "Performance": "cha", "Persuasion": "cha", "Religion": "int", "Sleight of Hand": "dex",
              "Stealth": "dex", "Survival": "wis"}
STAT_KEYS = ("Armor Class", "Hit Points", "Speed", "STR", "Saving Throws", "Skills", "Damage Vulnerabilities",
             "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages", "Challenge")
SECTIONS = {"ACTIONS": "actions", "REACTIONS": "reactions", "LEGENDARY ACTIONS": "legendary",
            "LAIR ACTIONS": "lairActions", "REGIONAL EFFECTS": "regionalEffects"}
TYPE_RE = re.compile(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan) (swarm of Tiny beasts|[a-z]+)(?: \(([^)]*)\))?, (.+)$")
ITEM_RE = re.compile(r"^([A-Z0-9][A-Za-z0-9' ,\-/]*?(?: \([^)]*\))?)\. (.*)$")


def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


def dice_avg(d):
    m = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def num_tokens(s):
    return set(re.findall(r"\d+", s.replace(",", "")))


# ---------------------------------------------------------------- OCR text of the book (for the number guard)
def ocr_norm(t):
    """The digit repairs used when drafting RAW (letter-for-digit swaps next to digits)."""
    t = t.replace("­", "")
    t = re.sub(r"[{]([+-]?\s*[\dlOSI]+)\s*[)}J]", r"(\1)", t)
    t = re.sub(r"\(([+-]?\s*[\dlOSI]+)\s*[}J]", r"(\1)", t)
    t = re.sub(r"(?<![A-Za-z])[lIJ](?=[\dO])", "1", t)
    t = re.sub(r"(?<=\d)[lI]", "1", t)
    t = re.sub(r"(?<=\d)d\s*[lI]", "d1", t)
    t = re.sub(r"(?<=[\d(+ ])O(?=[\d)])", "0", t)
    t = re.sub(r"(?<=d1)O", "0", t)
    t = re.sub(r"(?<![A-Za-z])l(?=d\d)", "1", t)
    t = re.sub(r"\(\s*\+\s*[lI]\s*\)", "(+1)", t)
    t = re.sub(r"\(\s*[+-]?\s*O\s*\)", "(+0)", t)
    t = re.sub(r"(?<![A-Za-z])[S](?=[\d\s]*(?:\(|ft|to hit|\)|XP|,\d|d\d))", "5", t)
    t = re.sub(r"(?<=\d)S|S(?=\d)", "5", t)
    t = re.sub(r"(?<![A-Za-z])[O](?=\s*(?:ft|XP|to hit|\)|hit\s+points))", "0", t)
    t = re.sub(r"(?<=\+)O(?!\w)", "0", t)
    t = re.sub(r"(?<=\d)O|O(?=\d)", "0", t)
    t = re.sub(r"(?<=[\d+])B|B(?=d\d)", "8", t)
    t = re.sub(r"\b[lI](?=/[Dd]ay)", "1", t)
    t = re.sub(r"\(([\dlOSI,\s]+)\s*XP\)", lambda m: "(" + m.group(1).translate(str.maketrans("lOSI", "1051")).replace(" ", "") + " XP)", t)
    t = re.sub(r"\b[lI]\s?[S5]\b", "15", t)
    t = re.sub(r"\b[lI][lI]\b", "11", t)
    return t


_OCR = None


_OTHER = {}


def page_numbers(pages):
    """Number tokens on the given pages. A page is a Volo's PDF page number, or (book, page) for the one
    composed block that also draws on another book (the mind flayer lich, built on the Monster Manual lich)."""
    global _OCR
    if _OCR is None:
        _OCR = {p["page"]: num_tokens(ocr_norm("\n".join(b["text"] for b in p["blocks"]))) for p in common.pages(BOOK)}
    out = set()
    for p in pages:
        if isinstance(p, tuple):
            if p not in _OTHER:
                pg = next(x for x in common.pages(p[0]) if x["page"] == p[1])
                _OTHER[p] = num_tokens(ocr_norm("\n".join(b["text"] for b in pg["blocks"])))
            out |= _OTHER[p]
        else:
            out |= _OCR.get(p, set())
    return out


# ---------------------------------------------------------------- RAW parsing
def split_raw(raw):
    blocks = []
    for part in raw.split("\n=== ")[1:]:
        head, *lines = part.rstrip("\n").split("\n")
        name, pages = [x.strip() for x in head.split("|")]
        pages = [(x.split(":")[0], int(x.split(":")[1])) if ":" in x else int(x) for x in pages.split(",")]
        blocks.append({"name": name, "pages": pages, "lines": [l for l in lines if l.strip()]})
    return blocks


def split_list(s):
    """Damage/condition/language list on ';' and ','; a clause with 'from'/'that'/'but can't' stays whole."""
    out = []
    for part in s.split(";"):
        part = " ".join(part.split()).strip().rstrip(".")
        if not part:
            continue
        if re.search(r"\bfrom\b|\bthat\b|but can't|\bexcept\b", part):
            out.append(re.sub(r"^and ", "", part))
        else:
            for q in part.split(","):
                q = re.sub(r"^and ", "", q.strip()).strip().rstrip(".")
                if q:
                    out.append(q)
    return out


def parse_speed(s):
    """'30 ft., climb 30 ft.' -> {walk: 30, climb: 30}; a parenthesised other-form speed such as
    '(20 ft. and swim 40 ft. in hybrid form)' becomes walkHybridForm / swimHybridForm."""
    sp = {}
    alt = re.match(r"^(.*?)\s*\((.+) in (\w+) form\)$", s)
    if alt:
        s = alt.group(1)
        for part in alt.group(2).split(" and "):
            pm = re.match(r"^(?:(fly|swim|climb|burrow) )?(\d+) ft\.$", part.strip())
            if not pm:
                raise ValueError("form speed part %r" % part)
            sp["%s%sForm" % (pm.group(1) or "walk", alt.group(3).capitalize())] = int(pm.group(2))
    for part in s.split(","):
        pm = re.match(r"^(?:(fly|swim|climb|burrow) )?(\d+) ft\.( \(hover\))?$", part.strip())
        if not pm:
            raise ValueError("speed part %r" % part)
        sp[pm.group(1) or "walk"] = int(pm.group(2))
        if pm.group(3):
            sp["hover"] = 1
    return sp


def need(m, what, val):
    if not m:
        raise ValueError("cannot read %s: %r" % (what, val))
    return m


def parse_header(stat, typeline):
    m = TYPE_RE.match(typeline)
    if not m:
        raise ValueError("type line %r" % typeline)
    if not re.match(r"^(?:(?:lawful|neutral|chaotic) (?:good|neutral|evil)|neutral|unaligned|any alignment"
                    r"|any (?:chaotic|evil|non-good|non-lawful) alignment)$", m.group(4)):
        raise ValueError("alignment %r" % m.group(4))
    e = {"size": m.group(1).lower(), "type": m.group(2), "tags": [t.strip() for t in m.group(3).split(",")] if m.group(3) else [],
         "alignment": m.group(4)}
    am = need(re.match(r"^(\d+)(?: \((.+)\))?$", stat["Armor Class"]), "AC", stat["Armor Class"])
    e["ac"] = {"value": int(am.group(1))}
    if am.group(2):
        e["ac"]["note"] = am.group(2)
    hm = need(re.match(r"^(\d+) \((\d+d\d+(?: [+-] \d+)?)\)$", stat["Hit Points"]), "HP", stat["Hit Points"])
    e["hp"] = {"average": int(hm.group(1)), "dice": hm.group(2).replace(" ", "")}
    e["speed"] = parse_speed(stat["Speed"])
    ab, errs = {}, []
    for a in ABILS:
        m2 = need(re.search(r"\b%s (\d+) \(([+-]\d+)\)" % a.upper(), "STR " + stat["STR"]), a, stat["STR"])
        ab[a] = int(m2.group(1))
        if mod(ab[a]) != int(m2.group(2)):
            errs.append("ability %s %d printed mod %s" % (a, ab[a], m2.group(2)))
    e["abilities"] = ab
    e["saves"] = {}
    for pm in re.finditer(r"([A-Z][a-z]{2}) ([+-]\d+)", stat.get("Saving Throws", "")):
        e["saves"][pm.group(1).lower()] = int(pm.group(2))
    e["skills"] = {}
    for pm in re.finditer(r"([A-Z][a-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)?) ([+-]\d+)", stat.get("Skills", "")):
        e["skills"][pm.group(1)] = int(pm.group(2))
    for key, pat in (("Saving Throws", r"[A-Z][a-z]{2} [+-]\d+"),
                     ("Skills", r"[A-Z][a-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)? [+-]\d+")):
        left = re.sub(pat, "", stat.get(key, "")).replace(",", "").strip()
        if left:
            raise ValueError("unread text in %s: %r" % (key, stat[key]))
    e["vulnerabilities"] = split_list(stat.get("Damage Vulnerabilities", ""))
    e["resistances"] = split_list(stat.get("Damage Resistances", ""))
    e["immunities"] = split_list(stat.get("Damage Immunities", ""))
    e["conditionImmunities"] = split_list(stat.get("Condition Immunities", ""))
    sen = stat["Senses"]
    pp = need(re.search(r"passive Perception (\d+)$", sen), "senses", sen)
    e["passivePerception"] = int(pp.group(1))
    rest = sen[:pp.start()].strip().rstrip(",")
    e["senses"] = [x.strip() for x in re.split(r",\s*(?![^()]*\))", rest) if x.strip()]
    lang = re.sub(r"(but can't speak), (telepathy)", r"\1; \2", stat["Languages"])
    e["languages"] = [] if lang == "-" else split_list(lang)
    cm = need(re.match(r"^([\d/]+) \(([\d,]+) XP\)$", stat["Challenge"]), "challenge", stat["Challenge"])
    e["cr"], e["xp"] = cm.group(1), int(cm.group(2).replace(",", ""))
    return e, errs


def check_header(e):
    errs = []
    if CR_XP.get(e["cr"]) != e["xp"]:
        errs.append("CR %s vs XP %s" % (e["cr"], e["xp"]))
    n, d, bonus = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", e["hp"]["dice"]).groups()
    n, d, bonus = int(n), int(d), int(bonus or 0)
    if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
        errs.append("hp avg %d vs %s" % (e["hp"]["average"], e["hp"]["dice"]))
    if bonus != n * mod(e["abilities"]["con"]):
        errs.append("hp bonus %d vs %d x con mod" % (bonus, n))
    hd = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}[e["size"]]
    if d != hd:
        errs.append("hit die d%d vs size %s" % (d, e["size"]))
    pb = prof_for_cr(e["cr"])
    for a, val in e["saves"].items():
        if val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append("save %s %+d vs mod %+d pb %d" % (a, val, mod(e["abilities"][a]), pb))
    for s, val in e["skills"].items():
        a = SKILL_ABIL.get(s)
        if a is None:
            errs.append("unknown skill %r" % s)
        elif val not in (mod(e["abilities"][a]) + pb, mod(e["abilities"][a]) + 2 * pb):
            errs.append("skill %s %+d vs mod %+d pb %d" % (s, val, mod(e["abilities"][a]), pb))
    want_pp = 10 + e["skills"].get("Perception", mod(e["abilities"]["wis"]))
    if want_pp != e["passivePerception"]:
        errs.append("passive Perception %d vs %d" % (e["passivePerception"], want_pp))
    return errs


def parse_attack(raw):
    m = re.search(r"(Melee or Ranged|Melee|Ranged) (Weapon|Spell) Attack(?: \([^)]*\))?: ([+-]\d+) to hit, (.*?)Hit: (.*)", raw)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[m.group(1)]
    hdr, hit = m.group(4), m.group(5)
    atk = {"kind": kind, "toHit": int(m.group(3))}
    rm = re.search(r"reach (\d+) ft", hdr)
    if rm:
        atk["reach"] = "%s ft." % rm.group(1)
    gm = re.search(r"range (\d+)(?:/(\d+))? ft", hdr)
    if gm:
        atk["range"] = "%s/%s ft." % (gm.group(1), gm.group(2)) if gm.group(2) else "%s ft." % gm.group(1)
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0]
    first = re.split(r",\s*or\s", first, maxsplit=1)[0]
    dmg = []
    for dm in re.finditer(r"(\d+) \((\d+d\d+(?: [+-] \d+)?)\) ([a-z]+) damage", first):
        dmg.append({"dice": dm.group(2).replace(" ", ""), "type": dm.group(3), "avg": int(dm.group(1))})
    if not dmg:  # flat damage: "Hit: 1 piercing damage"
        fm = re.match(r"(\d+) ([a-z]+) damage", first)
        if fm:
            dmg.append({"dice": fm.group(1), "type": fm.group(2), "avg": int(fm.group(1))})
    atk["damage"] = dmg
    return atk, m.group(2) == "Spell", hit


def parse_save(raw):
    m = re.search(r"DC (\d+) (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma) saving throw", raw)
    return {"ability": ABIL_FULL[m.group(2).lower()], "dc": int(m.group(1))} if m else None


def split_name(raw_name):
    """'Bite (Recharge 5-6)' -> ('Bite', '5-6', cost)."""
    m = re.match(r"^(.*?) \(([^)]*)\)$", raw_name)
    if not m:
        return raw_name, None, None
    inner = m.group(2)
    if "; " in inner:  # 'Psychic Screech (Hybrid Form Only; Recharges after a Short or Long Rest)'
        keep, rest = inner.split("; ", 1)
        nm, rech, cost = split_name("%s (%s)" % (m.group(1), rest))
        return "%s (%s)" % (nm, keep), rech, cost
    cm = re.match(r"(?:Costs )?(\d) Actions$", inner)
    if cm:
        return m.group(1), None, int(cm.group(1))
    rm = re.match(r"Recharge (\d(?:-\d)?)$", inner)
    if rm:
        return m.group(1), rm.group(1), None
    if re.match(r"Recharges? after a Short or Long Rest$", inner):
        return m.group(1), "Recharge after a short or long rest", None
    dm = re.match(r"(\d)/Day$", inner)
    if dm:
        return m.group(1), "%s/day" % dm.group(1), None
    return raw_name, None, None  # e.g. "Multiattack (Anathema Form Only)": part of the name


SPELL_HEAD = re.compile(r"^(At will|\d/day(?: each)?|Cantrips? \(at will\)|\d(?:st|nd|rd|th) level \(\d slots?\)|1st-\d\w\w level \(\d \d\w\w-level slots?\)): (.*)$")


def parse_spell_lines(sc, lines):
    for ln in lines:
        m = SPELL_HEAD.match(ln)
        if not m:
            raise ValueError("spell line %r" % ln)
        lab = m.group(1)
        # a trailing '*' marks the school's spells (evoker, transmuter...); the mark is not part of the name
        names = [s.strip().rstrip("*").strip() for s in re.split(r",\s*(?![^()]*\))", m.group(2)) if s.strip()]
        if lab in ("At will", "Cantrips (at will)", "Cantrip (at will)"):
            sc["atWill"] += names
        elif "/day" in lab:
            sc["perDay"].setdefault(lab.split(" ")[0], []).extend(names)
        elif lab.startswith("1st-"):  # warlock pact slots: all slots are of the highest level
            pm = re.match(r"1st-\d\w\w level \((\d) (\d)\w\w-level slots?\)", lab)
            sc["bySlotLevel"][pm.group(2)] = {"slots": int(pm.group(1)), "spells": names}
        else:
            pm = re.match(r"(\d)\w\w level \((\d) slots?\)", lab)
            sc["bySlotLevel"][pm.group(1)] = {"slots": int(pm.group(2)), "spells": names}


def spell_header(text):
    out = {}
    am = re.search(r"spellcasting ability is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)", text)
    if am:
        out["ability"] = ABIL_FULL[am.group(1).lower()]
    dm = re.search(r"\b(?:spell )?save DC (\d+)", text)
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"([+-]\d+) to hit with spell attacks", text)
    if tm:
        out["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-level spellcaster", text)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    return out


def attack_text(atk, spell):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join("%s %s" % (d["dice"], d["type"]) for d in atk["damage"])
    t = "%s %s attack, %+d to hit, %s. Hit: %s damage." % (kind, "spell" if spell else "weapon", atk["toHit"],
                                                          " or ".join(w.rstrip(".") for w in where), dmg)
    if atk.get("extra"):
        t += " " + atk["extra"][0].upper() + atk["extra"][1:].rstrip(".") + "."
    return t


def parse_block(block, S, problems):
    name, lines = block["name"], block["lines"]
    spec = S.get("monsters", {}).get(name)
    accept = set((spec or {}).get("_accept", []))
    P = lambda msg: problems.append("%s: %s" % (name, msg)) if msg not in accept else None
    # number guard
    nums = page_numbers(block["pages"]) | set(str(x) for x in (spec or {}).get("_imageNumbers", []))
    for ln in lines:
        bad = sorted(num_tokens(ln) - nums, key=int)
        if bad:
            P("RAW numbers %s not in page text: %r" % (bad, ln[:90]))
    stat, section = {}, "traits"
    groups = {k: [] for k in ("traits", "actions", "reactions", "legendary", "lairActions", "regionalEffects")}
    intro = {}
    for ln in lines[1:]:
        if ln in SECTIONS:
            section = SECTIONS[ln]
            continue
        if ln.startswith("INTRO: "):
            intro[section] = ln[7:]
            continue
        if ln.startswith("  "):
            if not groups[section]:
                raise ValueError("continuation without item: %r" % ln)
            groups[section][-1][2].append(ln.strip())
            continue
        key = next((k for k in STAT_KEYS if ln.startswith(k + " ")), None)
        if key is not None and section == "traits" and not groups["traits"]:
            if key in stat:
                raise ValueError("duplicate %s" % key)
            stat[key] = ln[len(key) + 1:]
            continue
        m = ITEM_RE.match(ln)
        if not m:
            raise ValueError("unparsed line %r" % ln)
        groups[section].append([m.group(1), m.group(2), []])
    for req in ("Armor Class", "Hit Points", "Speed", "STR", "Senses", "Languages", "Challenge"):
        if req not in stat:
            raise ValueError("missing %s" % req)
    e, errs = parse_header(stat, lines[0])
    for x in errs + check_header(e):
        P(x)
    entry = {"name": name, "aliases": (spec or {}).get("aliases", [])}
    entry.update(e)
    entry["source"] = {"book": BOOK, "page": block["pages"][0]}
    other = [{"book": p[0], "page": p[1]} for p in block["pages"] if isinstance(p, tuple)]
    if other:
        entry["also"] = other
    if spec is None:
        P("no summaries entry")
        entry["_groups"] = {k: [g[0] for g in v] for k, v in groups.items()}
        return entry
    texts = spec.get("text", {})
    pb = prof_for_cr(e["cr"])
    mods = {mod(v) for v in e["abilities"].values()}
    sc = None
    for sec in ("traits", "actions", "reactions", "legendary"):
        out = []
        for raw_name, raw, cont in groups[sec]:
            nm, rech, cost = split_name(raw_name)
            if sec == "traits":  # a trait has no recharge field: keep its usage limit in the name
                nm, rech = raw_name, None
            full = raw + " " + " ".join(cont)
            if re.match(r"(Innate )?Spellcasting", nm):
                sc = sc or {"atWill": [], "perDay": {}, "bySlotLevel": {}}
                hdr = spell_header(raw)
                for k, v in hdr.items():
                    if nm.startswith("Spellcasting") or k not in sc:
                        sc[k] = v
                if hdr.get("dc") is not None and hdr.get("ability") and hdr["dc"] != 8 + pb + mod(e["abilities"][hdr["ability"]]):
                    P("spell DC %d vs 8+%d+%s (%s)" % (hdr["dc"], pb, hdr["ability"], nm))
                if hdr.get("attackBonus") is not None and hdr["attackBonus"] != pb + mod(e["abilities"][hdr["ability"]]):
                    P("spell attack %+d vs %d+%s (%s)" % (hdr["attackBonus"], pb, hdr["ability"], nm))
                parse_spell_lines(sc, cont)
            a = {"name": nm}
            if rech:
                a["recharge"] = rech
            if cost:
                a["cost"] = cost
            key = "%s|%s" % (sec, raw_name)
            opts = spec.get("opts", {}).get(key, {})
            atk = parse_attack(raw) if sec != "traits" and not opts.get("noAttack") else None
            if not atk and sec != "traits" and not opts.get("noAttack") and re.search(r"(Weapon|Spell) Attack", raw):
                P("%s: attack wording but no attack parsed" % nm)
            spell_atk = False
            if atk:
                atk, spell_atk, hit = atk
                for d in atk["damage"]:
                    av = d.pop("avg")
                    if dice_avg(d["dice"]) != av:
                        P("%s: damage avg %d vs %s" % (nm, av, d["dice"]))
                if opts.get("damage"):
                    atk["damage"] = opts["damage"]
                if not atk["damage"]:
                    P("%s: attack without damage (set opts damage or noAttack)" % nm)
                if opts.get("extra"):
                    atk["extra"] = opts["extra"]
                ok = {pb + mod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
                if atk["toHit"] not in ok:
                    P("_hit %s %+d" % (nm, atk["toHit"]))
                if (atk["kind"] != "ranged" and not atk.get("reach")) or (atk["kind"] != "melee" and not atk.get("range")):
                    P("%s: %s attack lacks reach/range" % (nm, atk["kind"]))
                a["attack"] = atk
            sv = parse_save(full) if sec != "traits" and not opts.get("noSave") else None
            if sv:
                if opts.get("saveEffect"):
                    sv["effect"] = opts["saveEffect"]
                a["save"] = sv
            for dcm in re.finditer(r"DC (\d+) (\w+) saving throw", full):
                if int(dcm.group(1)) - 8 - pb not in mods:
                    P("_dc %s %s" % (nm, dcm.group(1)))
            txt = texts.get(key, "MISSING")
            if txt == "MISSING":
                P("no text for %s" % key)
                continue
            if txt is None:
                if not atk:
                    P("%s: null text but no attack" % nm)
                    continue
                txt = attack_text(atk, spell_atk)
            a["text"] = txt
            bad = sorted(num_tokens(txt) - num_tokens(raw_name + " " + full) - set(opts.get("nums", [])) - {"1"})
            if bad:
                P("%s: text numbers %s not in RAW item" % (nm, bad))
            if sv and str(sv["dc"]) not in num_tokens(txt):
                P("%s: DC %d not in text" % (nm, sv["dc"]))
            out.append(a)
        if sec == "traits":
            entry["traits"] = [{"name": a["name"], "text": a["text"]} for a in out]
        elif sec == "legendary":
            if out:
                lm = re.search(r"can take (\d) legendary actions", intro.get("legendary", ""))
                if not lm:
                    P("legendary intro missing")
                entry["legendary"] = {"perRound": int(lm.group(1)) if lm else 0, "actions": out}
                if spec.get("legendaryIntro"):
                    entry["legendary"]["intro"] = spec["legendaryIntro"]
        else:
            entry[sec] = out
    entry["bonusActions"] = []
    if groups["lairActions"] or groups["regionalEffects"]:
        lair = {"actions": [], "regionalEffects": []}
        for sec, k in (("lairActions", "actions"), ("regionalEffects", "regionalEffects")):
            for raw_name, raw, cont in groups[sec]:
                key = "%s|%s" % (sec, raw_name)
                txt = texts.get(key, "MISSING")
                if txt in ("MISSING", None):
                    P("no text for %s" % key)
                    continue
                bad = sorted(num_tokens(txt) - num_tokens(raw + " " + " ".join(cont)) - {"1"})
                if bad:
                    P("%s: text numbers %s not in RAW" % (key, bad))
                lair[k].append({"name": raw_name, "text": txt})
        entry["lair"] = lair
    if spec.get("spellAdd"):  # spells the book grants in prose ("can innately cast mage armor (self only) at will")
        sc = sc or {"atWill": [], "perDay": {}, "bySlotLevel": {}}
        for k, v in spec["spellAdd"].items():
            if k == "atWill":
                sc["atWill"] += v
            elif k == "perDay":
                for kk, vv in v.items():
                    sc["perDay"].setdefault(kk, []).extend(vv)
            else:
                sc[k] = v
    if sc:
        entry["spellcasting"] = {k: sc[k] for k in ("ability", "dc", "attackBonus", "casterLevel", "atWill", "perDay", "bySlotLevel") if k in sc}
    if spec.get("summary"):
        entry["summary"] = spec["summary"]
        bad = sorted(num_tokens(spec["summary"]) - set(str(x) for x in spec.get("summaryNums", [])) - {"1"})
        if bad:
            P("summary numbers %s (list them in summaryNums after checking the lore text)" % bad)
    else:
        P("no summary")
    if spec.get("environments"):
        entry["environments"] = spec["environments"]
    used = {"%s|%s" % (sec, g[0]) for sec in groups for g in groups[sec]}
    for k in texts:
        if k not in used:
            P("authored text key %r matches no RAW item" % k)
    for k in spec.get("opts", {}):
        if k not in used:
            P("opts key %r matches no RAW item" % k)
    return entry


# ---------------------------------------------------------------- variants defined as changes to a stat block
def apply_variant(base, v):
    ve = json.loads(json.dumps(base))
    ve["name"], ve["aliases"] = v["name"], v.get("aliases", [])
    for k, val in v.get("set", {}).items():
        ve[k] = val
    for sec, items in v.get("add", {}).items():
        ve.setdefault(sec, []).extend(items)
    for sec, names in v.get("remove", {}).items():
        ve[sec] = [x for x in ve.get(sec, []) if x["name"] not in names]
    ve["source"] = {"book": BOOK, "page": v["page"]}
    if v.get("also"):
        ve["also"] = v["also"]
    ve["summary"] = v["summary"]
    return ve


# ---------------------------------------------------------------- expected names (appendix C, by creature type)
INDEX_FIX = {"Hadro!saurus": "Hadrosaurus", "NeogL": "Neogi", "Flind..": "Flind", "Flail snail...": "Flail snail",
             "Martialartsadept": "Martial arts adept", "Ore Blade ofllneval": "Orc Blade of Ilneval",
             "Ore Claw of Luthic": "Orc Claw of Luthic", "Ore Hand ofYurtrus": "Orc Hand of Yurtrus",
             "Ore Nurtured One ofYurtrus": "Orc Nurtured One of Yurtrus",
             "Ore Red Fang of Shargaas": "Orc Red Fang of Shargaas"}


def expected_names():
    """Entries of 'Stat Blocks by Creature Type' (PDF p. 222). The one garbled entry in the text layer
    ('Storm g·a t q · t s ... 151') is the storm giant quintessent (read on the page image)."""
    p = next(x for x in common.pages(BOOK) if x["page"] == 222)
    t = "\n".join(b["text"] for b in p["blocks"])
    t = t.split("STAT BLOCKS BY CHALLENGE RATING")[0]
    out = []
    for m in re.finditer(r"([A-Z][A-Za-z'!(), \-]+?)\s*(?:[.,_~\- ]|\.\.)*\.{3,}[.,_~\- ]*([\dlI]{3})\b", t):
        nm = INDEX_FIX.get(m.group(1).strip(), m.group(1).strip()).rstrip(". ")
        out.append(nm)
    out.append("Storm giant quintessent")
    return out


INDEX_TO_ENTRY = {"Cow (ox, rothe, stench kow)": "Cow", "Firenewt": "Firenewt Warrior",
                  "Mind flayer lich (alhoon variant)": "Mind Flayer Lich"}


def main():
    check = os.environ.get("CHECK") == "1"
    raw = open(os.environ["RAWFILE"]).read() if os.environ.get("RAWFILE") else RAW
    S = common.load_summaries(UNIT)
    problems, entries = [], []
    blocks = split_raw(raw)
    for b in blocks:
        try:
            entries.append(parse_block(b, S, problems))
        except Exception as ex:  # noqa: BLE001 - report every block's failure in one run
            problems.append("%s: PARSE %s: %s" % (b["name"], type(ex).__name__, ex))
    byname = {e["name"]: e for e in entries}
    for v in S.get("variants", []):
        if v["of"] in byname:
            entries.append(apply_variant(byname[v["of"]], v))
        else:
            problems.append("variant %s: base %s missing" % (v["name"], v["of"]))
    ac_lines = sum(1 for p in common.pages(BOOK) if 123 <= p["page"] <= 221
                   for b in p["blocks"] for _ in re.finditer(r"A\s*[rn]\s*[mn]\s*o\s*r\s*[CdO]\s*\w*ass", b["text"]))
    exp = expected_names()
    names_norm = {re.sub(r"[^a-z0-9]", "", n.lower()) for e in entries for n in [e["name"]] + e.get("aliases", [])}
    for n in exp:
        tgt = INDEX_TO_ENTRY.get(n, n)
        if re.sub(r"[^a-z0-9]", "", tgt.lower()) not in names_norm:
            problems.append("expected %r has no entry" % n)
    for p in problems:
        print("PROBLEM", p)
    print("stat blocks %d, entries %d, 'Armor Class' lines in text layer %d, index names %d, problems %d"
          % (len(blocks), len(entries), ac_lines, len(exp), len(problems)))
    if check:
        json.dump(entries, open("/tmp/volo_check.json", "w"), indent=1)
        return
    if problems:
        raise SystemExit("%d problems; not writing" % len(problems))
    expected = [INDEX_TO_ENTRY.get(n, n) for n in exp]
    common.write_unit(CATEGORY, UNIT, [BOOK], expected, entries)


RAW = """
=== Banderhobb | 123
Large monstrosity, neutral evil
Armor Class 15 (natural armor)
Hit Points 84 (8d10 + 40)
Speed 30 ft.
STR 20 (+5) DEX 12 (+1) CON 20 (+5) INT 11 (+0) WIS 14 (+2) CHA 8 (-1)
Skills Athletics +8, Stealth +7
Condition Immunities charmed, frightened
Senses darkvision 120 ft., passive Perception 12
Languages understands Common and the languages of its creator, but can't speak
Challenge 5 (1,800 XP)
Resonant Connection. If the banderhobb has even a tiny piece of a creature or an object in its possession, such as a lock of hair or a splinter of wood, it knows the most direct route to that creature or object if it is within 1 mile of the banderhobb.
Shadow Stealth. While in dim light or darkness, the banderhobb can take the Hide action as a bonus action.
ACTIONS
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 22 (5d6 + 5) piercing damage, and the target is grappled (escape DC 15) if it is a Large or smaller creature. Until this grapple ends, the target is restrained, and the banderhobb can't use its bite attack or tongue attack on another target.
Tongue. Melee Weapon Attack: +8 to hit, reach 15 ft., one creature. Hit: 10 (3d6) necrotic damage, and the target must make a DC 15 Strength saving throw. On a failed save, the target is pulled to a space within 5 feet of the banderhobb, which can use a bonus action to make a bite attack against the target.
Swallow. The banderhobb makes a bite attack against a Medium or smaller creature it is grappling. If the attack hits, the creature is swallowed, and the grapple ends. The swallowed creature is blinded and restrained, it has total cover against attacks and other effects outside the banderhobb, and it takes 10 (3d6) necrotic damage at the start of each of the banderhobb's turns. A creature reduced to 0 hit points in this way stops taking the necrotic damage and becomes stable. The banderhobb can have only one creature swallowed at a time. While the banderhobb isn't incapacitated, it can regurgitate the creature at any time (no action required) in a space within 5 feet of it. The creature exits prone. If the banderhobb dies, it likewise regurgitates a swallowed creature.
Shadow Step. The banderhobb magically teleports up to 30 feet to an unoccupied space of dim light or darkness that it can see. Before or after teleporting, it can make a bite or tongue attack.
=== Barghest | 124
Large fiend (shapechanger), neutral evil
Armor Class 17 (natural armor)
Hit Points 90 (12d10 + 24)
Speed 60 ft. (30 ft. in goblin form)
STR 19 (+4) DEX 15 (+2) CON 14 (+2) INT 13 (+1) WIS 12 (+1) CHA 14 (+2)
Skills Deception +4, Intimidation +4, Perception +5, Stealth +4
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities acid, poison
Condition Immunities poisoned
Senses blindsight 60 ft., darkvision 60 ft., passive Perception 15
Languages Abyssal, Common, Goblin, Infernal, telepathy 60 ft.
Challenge 4 (1,100 XP)
Shapechanger. The barghest can use its action to polymorph into a Small goblin or back into its true form. Other than its size and speed, its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. The barghest reverts to its true form if it dies.
Fire Banishment. When the barghest starts its turn engulfed in flames that are at least 10 feet high or wide, it must succeed on a DC 15 Charisma saving throw or be instantly banished to Gehenna. Instantaneous bursts of flame (such as a red dragon's breath or a fireball spell) don't have this effect on the barghest.
Keen Smell. The barghest has advantage on Wisdom (Perception) checks that rely on smell.
Innate Spellcasting. The barghest's innate spellcasting ability is Charisma (spell save DC 12). The barghest can innately cast the following spells, requiring no material components:
  At will: levitate, minor illusion, pass without trace
  1/day each: charm person, dimension door, suggestion
ACTIONS
Bite. Melee Weapon Attack (true form only): +6 to hit, reach 5 ft., one target. Hit: 13 (2d8 + 4) piercing damage.
Claws. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage.
=== Death Kiss | 125
Large aberration, neutral evil
Armor Class 16 (natural armor)
Hit Points 161 (17d10 + 68)
Speed 0 ft., fly 30 ft. (hover)
STR 18 (+4) DEX 14 (+2) CON 18 (+4) INT 10 (+0) WIS 12 (+1) CHA 10 (+0)
Saving Throws Con +8, Wis +5
Skills Perception +5
Damage Immunities lightning
Condition Immunities prone
Senses darkvision 120 ft., passive Perception 15
Languages Deep Speech, Undercommon
Challenge 10 (5,900 XP)
Lightning Blood. A creature within S feet of the death kiss takes 5 (1d10) lightning damage whenever it hits the death kiss with a melee attack that deals piercing or slashing damage.
ACTIONS
Multiattack. The death kiss makes three tentacle attacks. Up to three of these attacks can be replaced by Blood Drain, one replacement per tentacle grappling a creature.
Tentacle. Melee Weapon Attack: +8 to hit, reach 20 ft., one target. Hit: 14 (3d6 + 4) piercing damage, and the target is grappled (escape DC 14) if it is a Huge or smaller creature. Until this grapple ends, the target is restrained, and the death kiss can't use the same tentacle on another target. The death kiss has ten tentacles.
Blood Drain. One creature grappled by a tentacle of the death kiss must make a DC 16 Constitution saving throw. On a failed save, the target takes 22 (4d10) lightning damage, and the death kiss regains half as many hit points.
=== Gauth | 126
Medium aberration, lawful evil
Armor Class 15 (natural armor)
Hit Points 67 (9d8 + 27)
Speed 0 ft., fly 20 ft. (hover)
STR 10 (+0) DEX 14 (+2) CON 16 (+3) INT 15 (+2) WIS 15 (+2) CHA 13 (+1)
Saving Throws Int +5, Wis +5, Cha +4
Skills Perception +5
Condition Immunities prone
Senses darkvision 120 ft., passive Perception 15
Languages Deep Speech, Undercommon
Challenge 6 (2,300 XP)
Stunning Gaze. When a creature that can see the gauth's central eye starts its turn within 30 feet of the gauth, the gauth can force it to make a DC 14 Wisdom saving throw if the gauth isn't incapacitated and can see the creature. A creature that fails the save is stunned until the start of its next turn. Unless surprised, a creature can avert its eyes at the start of its turn to avoid the saving throw. If the creature does so, it can't see the gauth until the start of its next turn, when it can avert its eyes again. If the creature looks at the gauth in the meantime, it must immediately make the save.
Death Throes. When the gauth dies, the magical energy within it explodes, and each creature within 10 feet of it must make a DC 14 Dexterity saving throw, taking 13 (3d8) force damage on a failed save, or half as much damage on a successful one.
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 9 (2d8) piercing damage.
Eye Rays. The gauth shoots three of the following magical eye rays at random (reroll duplicates), choosing one to three targets it can see within 120 feet of it:
  1. Devour Magic Ray. The targeted creature must succeed on a DC 14 Dexterity saving throw or have one of its magic items lose all magical properties until the start of the gauth's next turn. If the object is a charged item, it also loses 1d4 charges. Determine the affected item randomly, ignoring single-use items such as potions and scrolls.
  2. Enervation Ray. The targeted creature must make a DC 14 Constitution saving throw, taking 18 (4d8) necrotic damage on a failed save, or half as much damage on a successful one.
  3. Pushing Ray. The targeted creature must succeed on a DC 14 Strength saving throw or be pushed up to 15 feet directly away from the gauth and have its speed halved until the start of the gauth's next turn.
  4. Fire Ray. The targeted creature must succeed on a DC 14 Dexterity saving throw or take 22 (4d10) fire damage.
  5. Paralyzing Ray. The targeted creature must succeed on a DC 14 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
  6. Sleep Ray. The targeted creature must succeed on a DC 14 Wisdom saving throw or fall asleep and remain unconscious for 1 minute. The target awakens if it takes damage or another creature takes an action to wake it. This ray has no effect on constructs and undead.
=== Gazer | 127
Tiny aberration, neutral evil
Armor Class 13
Hit Points 13 (3d4 + 6)
Speed 0 ft., fly 30 ft. (hover)
STR 3 (-4) DEX 17 (+3) CON 14 (+2) INT 3 (-4) WIS 10 (+0) CHA 7 (-2)
Saving Throws Wis +2
Skills Perception +4, Stealth +5
Condition Immunities prone
Senses darkvision 60 ft., passive Perception 14
Languages -
Challenge 1/2 (100 XP)
Aggressive. As a bonus action, the gazer can move up to its speed toward a hostile creature that it can see.
Mimicry. The gazer can mimic simple sounds of speech it has heard, in any language. A creature that hears the sounds can tell they are imitations with a successful DC 10 Wisdom (Insight) check.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 1 piercing damage.
Eye Rays. The gazer shoots two of the following magical eye rays at random (reroll duplicates), choosing one or two targets it can see within 60 feet of it:
  1. Dazing Ray. The targeted creature must succeed on a DC 12 Wisdom saving throw or be charmed until the start of the gazer's next turn. While the target is charmed in this way, its speed is halved, and it has disadvantage on attack rolls.
  2. Fear Ray. The targeted creature must succeed on a DC 12 Wisdom saving throw or be frightened until the start of the gazer's next turn.
  3. Frost Ray. The targeted creature must succeed on a DC 12 Dexterity saving throw or take 10 (3d6) cold damage.
  4. Telekinetic Ray. If the target is a creature that is Medium or smaller, it must succeed on a DC 12 Strength saving throw or be moved up to 30 feet directly away from the gazer. If the target is an object weighing 10 pounds or less that isn't being worn or carried, the gazer moves it up to 30 feet in any direction. The gazer can also exert fine control on objects with this ray, such as manipulating a simple tool or opening a container.
=== Bodak | 128
Medium undead, chaotic evil
Armor Class 15 (natural armor)
Hit Points 58 (9d8 + 18)
Speed 30 ft.
STR 15 (+2) DEX 16 (+3) CON 15 (+2) INT 7 (-2) WIS 12 (+1) CHA 12 (+1)
Skills Perception +4, Stealth +6
Damage Resistances cold, fire, necrotic; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities lightning, poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 120 ft., passive Perception 14
Languages Abyssal, the languages it knew in life
Challenge 6 (2,300 XP)
Aura of Annihilation. The bodak can activate or deactivate this feature as a bonus action. While active, the aura deals 5 necrotic damage to any creature that ends its turn within 30 feet of the bodak. Undead and fiends ignore this effect.
Death Gaze. When a creature that can see the bodak's eyes starts its turn within 30 feet of the bodak, the bodak can force it to make a DC 13 Constitution saving throw if the bodak isn't incapacitated and can see the creature. If the saving throw fails by 5 or more, the creature is reduced to 0 hit points, unless it is immune to the frightened condition. Otherwise, a creature takes 16 (3d10) psychic damage on a failed save. Unless surprised, a creature can avert its eyes to avoid the saving throw at the start of its turn. If the creature does so, it has disadvantage on attack rolls against the bodak until the start of its next turn. If the creature looks at the bodak in the meantime, it must immediately make the saving throw.
Sunlight Hypersensitivity. The bodak takes 5 radiant damage when it starts its turn in sunlight. While in sunlight, it has disadvantage on attack rolls and ability checks.
ACTIONS
Fist. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage plus 9 (2d8) necrotic damage.
Withering Gaze. One creature that the bodak can see within 60 feet of it must make a DC 13 Constitution saving throw, taking 22 (4d10) necrotic damage on a failed save, or half as much damage on a successful one.
=== Boggle | 129
Small fey, chaotic neutral
Armor Class 14
Hit Points 18 (4d6 + 4)
Speed 30 ft., climb 30 ft.
STR 8 (-1) DEX 18 (+4) CON 13 (+1) INT 6 (-2) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Sleight of Hand +6, Stealth +6
Damage Resistances fire
Senses darkvision 60 ft., passive Perception 13
Languages Sylvan
Challenge 1/8 (25 XP)
Boggle Oil. The boggle excretes nonflammable oil from its pores. The boggle chooses whether the oil is slippery or sticky and can change the oil on its skin from one consistency to another as a bonus action. Slippery Oil: While coated in slippery oil, the boggle gains advantage on Dexterity (Acrobatics) checks made to escape bonds, squeeze through narrow spaces, and end grapples. Sticky Oil: While coated in sticky oil, the boggle gains advantage on Strength (Athletics) checks made to grapple and any ability check made to maintain a hold on another creature, a surface, or an object. The boggle can also climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
Dimensional Rift. As a bonus action, the boggle can create an invisible and immobile rift within an opening or frame it can see within 5 feet of it, provided that the space is no bigger than 10 feet on any side. The dimensional rift bridges the distance between that space and any point within 30 feet of it that the boggle can see or specify by distance and direction (such as "30 feet straight up"). While next to the rift, the boggle can see through it and is considered to be next to the destination as well, and anything the boggle puts through the rift (including a portion of its body) emerges at the destination. Only the boggle can use the rift, and it lasts until the end of the boggle's next turn.
Uncanny Smell. The boggle has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Pummel. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage.
Oil Puddle. The boggle creates a puddle of oil that is either slippery or sticky (boggle's choice). The puddle is 1 inch deep and covers the ground in the boggle's space. The puddle is difficult terrain for all creatures except boggles and lasts for 1 hour. If the oil is slippery, any creature that enters the puddle's area or starts its turn there must succeed on a DC 11 Dexterity saving throw or fall prone. If the oil is sticky, any creature that enters the puddle's area or starts its turn there must succeed on a DC 11 Strength saving throw or be restrained. On its turn, a creature can use an action to try to extricate itself from the sticky puddle, ending the effect and moving into the nearest safe unoccupied space with a successful DC 11 Strength check.
=== Catoblepas | 130
Large monstrosity, unaligned
Armor Class 14 (natural armor)
Hit Points 84 (8d10 + 40)
Speed 30 ft.
STR 19 (+4) DEX 12 (+1) CON 21 (+5) INT 3 (-4) WIS 14 (+2) CHA 8 (-1)
Senses darkvision 60 ft., passive Perception 12
Languages -
Challenge 5 (1,800 XP)
Keen Smell. The catoblepas has advantage on Wisdom (Perception) checks that rely on smell.
Stench. Any creature other than a catoblepas that starts its turn within 10 feet of the catoblepas must succeed on a DC 16 Constitution saving throw or be poisoned until the start of the creature's next turn. On a successful saving throw, the creature is immune to the stench of any catoblepas for 1 hour.
ACTIONS
Tail. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 21 (5d6 + 4) bludgeoning damage, and the target must succeed on a DC 16 Constitution saving throw or be stunned until the start of the catoblepas's next turn.
Death Ray (Recharge 5-6). The catoblepas targets a creature that it can see within 30 feet of it. The target must make a DC 16 Constitution saving throw, taking 36 (8d8) necrotic damage on a failed save, or half as much damage on a successful one. If the saving throw fails by 5 or more, the target instead takes 64 necrotic damage. The target dies if reduced to 0 hit points by this ray.
=== Cave Fisher | 131
Medium monstrosity, unaligned
Armor Class 16 (natural armor)
Hit Points 58 (9d8 + 18)
Speed 20 ft., climb 20 ft.
STR 16 (+3) DEX 13 (+1) CON 14 (+2) INT 3 (-4) WIS 10 (+0) CHA 3 (-4)
Skills Perception +2, Stealth +5
Senses blindsight 60 ft., passive Perception 12
Languages -
Challenge 3 (700 XP)
Adhesive Filament. The cave fisher can use its action to extend a sticky filament up to 60 feet, and the filament adheres to anything that touches it. A creature adhered to the filament is grappled by the cave fisher (escape DC 13), and ability checks made to escape this grapple have disadvantage. The filament can be attacked (AC 15; 5 hit points; immunity to poison and psychic damage), but a weapon that fails to sever it becomes stuck to it, requiring an action and a successful DC 13 Strength check to pull free. Destroying the filament deals no damage to the cave fisher, which can extrude a replacement filament on its next turn.
Flammable Blood. If the cave fisher drops to half its hit points or fewer, it gains vulnerability to fire damage.
Spider Climb. The cave fisher can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Multiattack. The cave fisher makes two attacks with its claws.
Claw. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) slashing damage.
Filament. One creature grappled by the cave fisher's adhesive filament must make a DC 13 Strength saving throw, provided that the target weighs 200 pounds or less. On a failure, the target is pulled into an unoccupied space within 5 feet of the cave fisher, and the cave fisher makes a claw attack against it as a bonus action. Reeling up the target releases anyone else who was attached to the filament. Until the grapple ends on the target, the cave fisher can't extrude another filament.
=== Chitine | 132
Small monstrosity, chaotic evil
Armor Class 14 (hide armor)
Hit Points 18 (4d6 + 4)
Speed 30 ft., climb 30 ft.
STR 10 (+0) DEX 14 (+2) CON 12 (+1) INT 10 (+0) WIS 10 (+0) CHA 7 (-2)
Skills Athletics +4, Stealth +4
Senses darkvision 60 ft., passive Perception 10
Languages Undercommon
Challenge 1/2 (100 XP)
Fey Ancestry. The chitine has advantage on saving throws against being charmed, and magic can't put the chitine to sleep.
Sunlight Sensitivity. While in sunlight, the chitine has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
Web Sense. While in contact with a web, the chitine knows the exact location of any other creature in contact with the same web.
Web Walker. The chitine ignores movement restrictions caused by webbing.
ACTIONS
Multiattack. The chitine makes three attacks with its daggers.
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Choldrith | 133
Medium monstrosity, chaotic evil
Armor Class 15 (studded leather armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft., climb 30 ft.
STR 12 (+1) DEX 16 (+3) CON 12 (+1) INT 11 (+0) WIS 14 (+2) CHA 10 (+0)
Skills Athletics +5, Religion +2, Stealth +5
Senses darkvision 60 ft., passive Perception 12
Languages Undercommon
Challenge 3 (700 XP)
Fey Ancestry. The choldrith has advantage on saving throws against being charmed, and magic can't put the choldrith to sleep.
Spellcasting. The choldrith is a 4th-level spellcaster. Its spellcasting ability is Wisdom (save DC 12, +4 to hit with spell attacks). The choldrith has the following cleric spells prepared:
  Cantrips (at will): guidance, mending, resistance, thaumaturgy
  1st level (4 slots): bane, healing word, sanctuary, shield of faith
  2nd level (3 slots): hold person, spiritual weapon (dagger)
Spider Climb. The choldrith can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
Sunlight Sensitivity. While in sunlight, the choldrith has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
Web Sense. While in contact with a web, the choldrith knows the exact location of any other creature in contact with the same web.
Web Walker. The choldrith ignores movement restrictions caused by webbing.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage plus 10 (3d6) poison damage.
Web (Recharge 5-6). Ranged Weapon Attack: +5 to hit, range 30/60 ft., one Large or smaller creature. Hit: The target is restrained by webbing. As an action, the restrained target can make a DC 11 Strength check, bursting the webbing on a success. The webbing can also be attacked and destroyed (AC 10; 5 hit points; vulnerability to fire damage; immunity to bludgeoning, poison, and psychic damage).
=== Cranium Rat | 134
Tiny beast, lawful evil
Armor Class 12
Hit Points 2 (1d4)
Speed 30 ft.
STR 2 (-4) DEX 14 (+2) CON 10 (+0) INT 4 (-3) WIS 11 (+0) CHA 8 (-1)
Senses darkvision 30 ft., passive Perception 10
Languages telepathy 30 ft.
Challenge 0 (10 XP)
Illumination. As a bonus action, the cranium rat can shed dim light from its brain in a 5-foot radius or extinguish the light.
Telepathic Shroud. The cranium rat is immune to any effect that would sense its emotions or read its thoughts, as well as to all divination spells.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage.
=== Swarm of Cranium Rats | 134
Medium swarm of Tiny beasts, lawful evil
Armor Class 12
Hit Points 36 (8d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 10 (+0) INT 15 (+2) WIS 11 (+0) CHA 14 (+2)
Damage Resistances bludgeoning, piercing, slashing
Condition Immunities charmed, frightened, grappled, paralyzed, petrified, prone, restrained, stunned
Senses darkvision 30 ft., passive Perception 10
Languages telepathy 30 ft.
Challenge 5 (1,800 XP)
Illumination. As a bonus action, the swarm can shed dim light from its brains in a 5-foot radius, increase the illumination to bright light in a 5- to 20-foot radius (and dim light for an additional number offeet equal to the chosen radius), or extinguish the light.
Innate Spellcasting (Psionics). The swarm's innate spellcasting ability is Intelligence (spell save DC 13). As long as it has more than half of its hit points remaining, the swarm can innately cast the following spells, requiring no components:
  At will: command, comprehend languages, detect thoughts
  1/day each: confusion, dominate monster
Swarm. The swarm can occupy another creature's space and vice versa, and the swarm can move through any opening large enough for a Tiny rat. The swarm can't regain hit points or gain temporary hit points.
Telepathic Shroud. The swarm is immune to any effect that would sense its emotions or read its thoughts, as well as to all divination spells.
ACTIONS
Bites. Melee Weapon Attack: +5 to hit, reach 0 ft., one target in the swarm's space. Hit: 14 (4d6) piercing damage, or 7 (2d6) piercing damage if the swarm has half of its hit points or fewer.
=== Darkling | 135
Small fey, chaotic neutral
Armor Class 14 (leather armor)
Hit Points 13 (3d6 + 3)
Speed 30 ft.
STR 9 (-1) DEX 16 (+3) CON 12 (+1) INT 10 (+0) WIS 12 (+1) CHA 10 (+0)
Skills Acrobatics +5, Deception +2, Perception +5, Stealth +7
Senses blindsight 30 ft., darkvision 120 ft., passive Perception 15
Languages Elvish, Sylvan
Challenge 1/2 (100 XP)
Death Flash. When the darkling dies, nonmagical light flashes out from it in a 10-foot radius as its body and possessions, other than metal or magic objects, burn to ash. Any creature in that area and able to see the bright light must succeed on a DC 10 Constitution saving throw or be blinded until the end of the creature's next turn.
Light Sensitivity. While in bright light, the darkling has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage. If the darkling has advantage on the attack roll, the attack deals an extra 7 (2d6) piercing damage.
=== Darkling Elder | 135
Medium fey, chaotic neutral
Armor Class 15 (studded leather armor)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 13 (+1) DEX 17 (+3) CON 12 (+1) INT 10 (+0) WIS 14 (+2) CHA 13 (+1)
Skills Acrobatics +5, Deception +3, Perception +6, Stealth +7
Senses blindsight 30 ft., darkvision 120 ft., passive Perception 16
Languages Elvish, Sylvan
Challenge 2 (450 XP)
Death Burn. When the darkling elder dies, magical light flashes out from it in a 10-foot radius as its body and possessions, other than metal or magic objects, burn to ash. Any creature in that area must make a DC 11 Constitution saving throw. On a failure, the creature takes 7 (2d6) radiant damage and, if the creature can see the light, is blinded until the end of its next turn. If the saving throw is successful, the creature takes half the damage and isn't blinded.
ACTIONS
Multiattack. The darkling elder makes two melee attacks.
Shortsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage. If the darkling elder had advantage on the attack roll, the attack deals an extra 10 (3d6) piercing damage.
Darkness (Recharges after a Short or Long Rest). The darkling elder casts darkness without any components. Wisdom is its spellcasting ability.
=== Deep Scion | 136
Medium humanoid (shapechanger), neutral evil
Armor Class 11
Hit Points 67 (9d8 + 27)
Speed 30 ft. (20 ft. and swim 40 ft. in hybrid form)
STR 18 (+4) DEX 13 (+1) CON 16 (+3) INT 10 (+0) WIS 12 (+1) CHA 14 (+2)
Saving Throws Wis +3, Cha +4
Skills Deception +6, Insight +3, Sleight of Hand +3, Stealth +3
Senses darkvision 120 ft., passive Perception 11
Languages Aquan, Common, thieves' cant
Challenge 3 (700 XP)
Shapechanger. The deep scion can use its action to polymorph into a humanoid-piscine hybrid form, or back into its true form. Its statistics, other than its speed, are the same in each form. Any equipment it is wearing or carrying isn't transformed. The deep scion reverts to its true form if it dies.
Amphibious (Hybrid Form Only). The deep scion can breathe air and water.
ACTIONS
Multiattack. In humanoid form, the deep scion makes two melee attacks. In hybrid form, the deep scion makes three attacks: one with its bite and two with its claws.
Battleaxe (Humanoid Form Only). Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage, or 9 (1d10 + 4) slashing damage if used with two hands.
Bite (Hybrid Form Only). Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 6 (1d4 + 4) piercing damage.
Claw (Hybrid Form Only). Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) slashing damage.
Psychic Screech (Hybrid Form Only; Recharges after a Short or Long Rest). The deep scion emits a terrible scream audible within 300 feet. Creatures within 30 feet of the deep scion must succeed on a DC 13 Wisdom saving throw or be stunned until the end of the deep scion's next turn. In water, the psychic screech also telepathically transmits the deep scion's memories of the last 24 hours to its master, regardless of distance, so long as it and its master are in the same body of water.
=== Babau | 137
Medium fiend (demon), chaotic evil
Armor Class 16 (natural armor)
Hit Points 82 (11d8 + 33)
Speed 40 ft.
STR 19 (+4) DEX 16 (+3) CON 16 (+3) INT 11 (+0) WIS 12 (+1) CHA 13 (+1)
Skills Perception +5, Stealth +5
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 15
Languages Abyssal
Challenge 4 (1,100 XP)
Innate Spellcasting. The babau's innate spellcasting ability is Wisdom (spell save DC 11). The babau can innately cast the following spells, requiring no material components:
  At will: darkness, dispel magic, fear, heat metal, levitate
ACTIONS
Multiattack. The babau makes two melee attacks. It can also use Weakening Gaze before or after making these attacks.
Claw. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) slashing damage.
Spear. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 7 (1d6 + 4) piercing damage, or 8 (1d8 + 4) piercing damage when used with two hands to make a melee attack.
Weakening Gaze. The babau targets one creature that it can see within 20 feet of it. The target must make a DC 13 Constitution saving throw. On a failed save, the target deals only half damage with weapon attacks that use Strength for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Maw Demon | 138
Medium fiend (demon), chaotic evil
Armor Class 13 (natural armor)
Hit Points 33 (6d8 + 6)
Speed 30 ft.
STR 14 (+2) DEX 8 (-1) CON 13 (+1) INT 5 (-3) WIS 8 (-1) CHA 5 (-3)
Damage Resistances cold, fire, lightning
Damage Immunities poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 60 ft., passive Perception 9
Languages understands Abyssal but can't speak
Challenge 1 (200 XP)
Rampage. When it reduces a creature to 0 hit points with a melee attack on its turn, the maw demon can take a bonus action to move up to half its speed and make a bite attack.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 11 (2d8 + 2) piercing damage.
=== Shoosuva | 138
Large fiend (demon), chaotic evil
Armor Class 14 (natural armor)
Hit Points 110 (13d10 + 39)
Speed 40 ft.
STR 18 (+4) DEX 13 (+1) CON 17 (+3) INT 7 (-2) WIS 14 (+2) CHA 9 (-1)
Saving Throws Dex +4, Con +6, Wis +5
Damage Resistances cold, fire, lightning; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities poison
Condition Immunities charmed, frightened, poisoned
Senses darkvision 60 ft., passive Perception 12
Languages Abyssal, Gnoll, telepathy 120 ft.
Challenge 8 (3,900 XP)
Rampage. When it reduces a creature to 0 hit points with a melee attack on its turn, the shoosuva can take a bonus action to move up to half its speed and make a bite attack.
ACTIONS
Multiattack. The shoosuva makes two attacks: one with its bite and one with its tail stinger.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 26 (4d10 + 4) piercing damage.
Tail Stinger. Melee Weapon Attack: +7 to hit, reach 15 ft., one creature. Hit: 13 (2d8 + 4) piercing damage, and the target must succeed on a DC 14 Constitution saving throw or become poisoned. While poisoned, the target is also paralyzed. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Devourer | 139
Large fiend, chaotic evil
Armor Class 16 (natural armor)
Hit Points 178 (17d10 + 85)
Speed 30 ft.
STR 20 (+5) DEX 12 (+1) CON 20 (+5) INT 13 (+1) WIS 10 (+0) CHA 16 (+3)
Damage Resistances cold, fire, lightning
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 10
Languages Abyssal, telepathy 120 ft.
Challenge 13 (10,000 XP)
ACTIONS
Multiattack. The devourer makes two claw attacks and can use either Imprison Soul or Soul Rend.
Claw. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) slashing damage plus 21 (6d6) necrotic damage.
Imprison Soul. The devourer chooses a living humanoid with 0 hit points that it can see within 30 feet of it. That creature is teleported inside the devourer's ribcage and imprisoned there. A creature imprisoned in this manner has disadvantage on death saving throws. If it dies while imprisoned, the devourer regains 25 hit points, immediately recharges Soul Rend, and gains an additional action on its next turn. Additionally, at the start of its next turn, the devourer regurgitates the slain creature as a bonus action, and the creature becomes an undead. If the victim had 2 or fewer Hit Dice, it becomes a zombie. If it had 3 to 5 Hit Dice, it becomes a ghoul. Otherwise, it becomes a wight. A devourer can imprison only one creature at a time.
Soul Rend (Recharge 6). The devourer creates a vortex of life-draining energy in a 20-foot radius centered on itself. Each humanoid in that area must make a DC 18 Constitution saving throw, taking 44 (8d10) necrotic damage on a failed save, or half as much damage on a successful one. Increase the damage by 10 for each living humanoid with 0 hit points in that area.
=== Dimetrodon | 140
Medium beast, unaligned
Armor Class 12 (natural armor)
Hit Points 19 (3d8 + 6)
Speed 30 ft., swim 20 ft.
STR 14 (+2) DEX 10 (+0) CON 15 (+2) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages -
Challenge 1/4 (50 XP)
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) piercing damage.
=== Brontosaurus | 140
Gargantuan beast, unaligned
Armor Class 15 (natural armor)
Hit Points 121 (9d20 + 27)
Speed 30 ft.
STR 21 (+5) DEX 9 (-1) CON 17 (+3) INT 2 (-4) WIS 10 (+0) CHA 7 (-2)
Saving Throws Con +6
Senses passive Perception 10
Languages -
Challenge 5 (1,800 XP)
ACTIONS
Stomp. Melee Weapon Attack: +8 to hit, reach 20 ft., one target. Hit: 27 (5d8 + 5) bludgeoning damage, and the target must succeed on a DC 14 Strength saving throw or be knocked prone.
Tail. Melee Weapon Attack: +8 to hit, reach 20 ft., one target. Hit: 32 (6d8 + 5) bludgeoning damage.
=== Deinonychus | 140
Medium beast, unaligned
Armor Class 13 (natural armor)
Hit Points 26 (4d8 + 8)
Speed 40 ft.
STR 15 (+2) DEX 15 (+2) CON 14 (+2) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3
Senses passive Perception 13
Languages -
Challenge 1 (200 XP)
Pounce. If the deinonychus moves at least 20 feet straight toward a creature and then hits it with a claw attack on the same turn, that target must succeed on a DC 12 Strength saving throw or be knocked prone. If the target is prone, the deinonychus can make one bite attack against it as a bonus action. 
ACTIONS
Multiattack. The deinonychus makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
Claw. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage.

=== Hadrosaurus | 141
Large beast, unaligned
Armor Class 11 (natural armor)
Hit Points 19 (3d10 + 3)
Speed 40 ft.
STR 15 (+2) DEX 10 (+0) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages -
Challenge 1/4 (50 XP)
ACTIONS
Tail. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (1d10 + 2) bludgeoning damage.
=== Quetzalcoatlus | 141
Huge beast, unaligned
Armor Class 13 (natural armor)
Hit Points 30 (4d12 + 4)
Speed 10 ft., fly 80 ft.
STR 15 (+2) DEX 13 (+1) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 5 (-3)
Skills Perception +2
Senses passive Perception 12
Languages -
Challenge 2 (450 XP)
Dive Attack. If the quetzalcoatlus is flying and dives at least 30 feet toward a target and then hits with a bite attack, the attack deals an extra 10 (3d6) damage to the target.
Flyby. The quetzalcoatlus doesn't provoke an opportunity attack when it flies out of an enemy's reach.
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 10 ft., one creature. Hit: 12 (3d6 + 2) piercing damage.
=== Stegosaurus | 141
Huge beast, unaligned
Armor Class 13 (natural armor)
Hit Points 76 (8d12 + 24)
Speed 40 ft.
STR 20 (+5) DEX 9 (-1) CON 17 (+3) INT 2 (-4) WIS 11 (+0) CHA 5 (-3)
Senses passive Perception 10
Languages -
Challenge 4 (1,100 XP)
ACTIONS
Tail. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 26 (6d6 + 5) piercing damage.
=== Velociraptor | 141
Tiny beast, unaligned
Armor Class 13 (natural armor)
Hit Points 10 (3d4 + 3)
Speed 30 ft.
STR 6 (-2) DEX 14 (+2) CON 13 (+1) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Skills Perception +3
Senses passive Perception 13
Languages -
Challenge 1/4 (50 XP)
Pack Tactics. The velociraptor has advantage on an attack roll against a creature if at least one of the velociraptor's allies is within 5 feet of the creature and the ally isn't incapacitated.
ACTIONS
Multiattack. The velociraptor makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one creature. Hit: 5 (1d6 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage.
=== Draegloth | 142
Large fiend (demon), chaotic evil
Armor Class 15 (natural armor)
Hit Points 123 (13d10 + 52)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 18 (+4) INT 13 (+1) WIS 11 (+0) CHA 11 (+0)
Skills Perception +3, Stealth +5
Damage Resistances cold, fire, lightning
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft., passive Perception 13
Languages Abyssal, Elvish, Undercommon
Challenge 7 (2,900 XP)
Fey Ancestry. The draegloth has advantage on saving throws against being charmed, and magic can't put it to sleep.
Innate Spellcasting. The draegloth's innate spellcasting ability is Charisma (spell save DC 11). The draegloth can innately cast the following spells, requiring no material components:
  At will: darkness
  1/day each: confusion, dancing lights, faerie fire
ACTIONS
Multiattack. The draegloth makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one creature. Hit: 16 (2d10 + 5) piercing damage.
Claws. Melee Weapon Attack: +8 to hit, reach 10 ft., one target. Hit: 16 (2d10 + 5) slashing damage.
=== Firenewt Warrior | 143
Medium humanoid (firenewt), neutral evil
Armor Class 16 (chain shirt, shield)
Hit Points 22 (4d8 + 4)
Speed 30 ft.
STR 10 (+0) DEX 13 (+1) CON 12 (+1) INT 7 (-2) WIS 11 (+0) CHA 8 (-1)
Damage Immunities fire
Senses passive Perception 10
Languages Draconic, Ignan
Challenge 1/2 (100 XP)
Amphibious. The firenewt can breathe air and water.
ACTIONS
Multiattack. The firenewt makes two attacks with its scimitar.
Scimitar. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) slashing damage.
Spit Fire (Recharges after a Short or Long Rest). The firenewt spits fire at a creature within 10 feet of it. The creature must make a DC 11 Dexterity saving throw, taking 9 (2d8) fire damage on a failed save, or half as much damage on a successful one.
=== Giant Strider | 144
Large monstrosity, neutral evil
Armor Class 14 (natural armor)
Hit Points 22 (3d10 + 6)
Speed 50 ft.
STR 18 (+4) DEX 13 (+1) CON 14 (+2) INT 4 (-3) WIS 12 (+1) CHA 6 (-2)
Damage Immunities fire
Senses passive Perception 11
Languages -
Challenge 1 (200 XP)
Fire Absorption. Whenever the giant strider is subjected to fire damage, it takes no damage and regains a number of hit points equal to half the fire damage dealt.
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Fire Burst (Recharge 5-6). The giant strider hurls a gout of flame at a point it can see within 60 feet of it. Each creature in a 10-foot-radius sphere centered on that point must make a DC 12 Dexterity saving throw, taking 14 (4d6) fire damage on a failed save, or half as much damage on a successful one. The fire spreads around corners, and it ignites flammable objects in that area that aren't being worn or carried.
=== Firenewt Warlock of Imix | 144
Medium humanoid (firenewt), neutral evil
Armor Class 10 (13 with mage armor)
Hit Points 33 (6d8 + 6)
Speed 30 ft.
STR 13 (+1) DEX 11 (+0) CON 12 (+1) INT 9 (-1) WIS 11 (+0) CHA 14 (+2)
Damage Immunities fire
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 10
Languages Draconic, Ignan
Challenge 1 (200 XP)
Amphibious. The firenewt can breathe air and water.
Innate Spellcasting. The firenewt's innate spellcasting ability is Charisma. It can innately cast mage armor (self only) at will, requiring no material components.
Spellcasting. The firenewt is a 3rd-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): fire bolt, guidance, light, mage hand, prestidigitation
  1st-2nd level (2 2nd-level slots): burning hands, flaming sphere, hellish rebuke, scorching ray
Imix's Blessing. When the firenewt reduces an enemy to 0 hit points, the firenewt gains 5 temporary hit points.
ACTIONS
Morningstar. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 5 (1d8 + 1) piercing damage.
=== Flail Snail | 145
Large elemental, unaligned
Armor Class 16 (natural armor)
Hit Points 52 (5d10 + 25)
Speed 10 ft.
STR 17 (+3) DEX 5 (-3) CON 20 (+5) INT 3 (-4) WIS 10 (+0) CHA 5 (-3)
Damage Immunities fire, poison
Condition Immunities poisoned
Senses darkvision 60 ft., tremorsense 60 ft., passive Perception 10
Languages -
Challenge 3 (700 XP)
Antimagic Shell. The snail has advantage on saving throws against spells, and any creature making a spell attack against the snail has disadvantage on the attack roll. If the snail succeeds on its saving throw against a spell or a spell attack misses it, an additional effect might occur, as determined by rolling a d6:
  1-2. If the spell affects an area or has multiple targets, it fails and has no effect. If the spell targets only the snail, it has no effect on the snail and is reflected back at the caster, using the spell slot level, spell save DC, attack bonus, and spellcasting ability of the caster.
  3-4. No additional effect.
  5-6. The snail's shell converts some of the spell's energy into a burst of destructive force. Each creature within 30 feet of the snail must make a DC 15 Constitution saving throw, taking 1d6 force damage per level of the spell on a failed save, or half as much damage on a successful one.
Flail Tentacles. The flail snail has five flail tentacles. Whenever the snail takes 10 damage or more on a single turn, one of its tentacles dies. If even one tentacle remains, the snail regrows all dead ones within 1d4 days. If all its tentacles die, the snail retracts into its shell, gaining total cover, and it begins wailing, a sound that can be heard for 600 feet, stopping only when it dies 5d6 minutes later. Healing magic that restores limbs, such as the regenerate spell, can halt this dying process.
ACTIONS
Multiattack. The flail snail makes as many Flail Tentacle attacks as it has flail tentacles, all against the same target.
Flail Tentacle. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage.
Scintillating Shell (Recharges after a Short or Long Rest). The snail's shell emits dazzling, colored light until the end of the snail's next turn. During this time, the shell sheds bright light in a 30-foot radius and dim light for an additional 30 feet, and creatures that can see the snail have disadvantage on attack rolls against it. In addition, any creature within the bright light and able to see the snail when this power is activated must succeed on a DC 15 Wisdom saving throw or be stunned until the light ends.
Shell Defense. The flail snail withdraws into its shell, gaining a +4 bonus to AC until it emerges. It can emerge from its shell as a bonus action on its turn.
=== Froghemoth | 146
Huge monstrosity, unaligned
Armor Class 14 (natural armor)
Hit Points 184 (16d12 + 80)
Speed 30 ft., swim 30 ft.
STR 23 (+6) DEX 13 (+1) CON 20 (+5) INT 2 (-4) WIS 12 (+1) CHA 5 (-3)
Saving Throws Con +9, Wis +5
Skills Perception +9, Stealth +5
Damage Resistances fire, lightning
Senses darkvision 60 ft., passive Perception 19
Languages -
Challenge 10 (5,900 XP)
Amphibious. The froghemoth can breathe air and water.
Shock Susceptibility. If the froghemoth takes lightning damage, it suffers several effects until the end of its next turn: its speed is halved, it takes a -2 penalty to AC and Dexterity saving throws, it can't use reactions or Multiattack, and on its turn, it can use either an action or a bonus action, not both.
ACTIONS
Multiattack. The froghemoth makes two attacks with its tentacles. It can also use its tongue or bite.
Tentacle. Melee Weapon Attack: +10 to hit, reach 20 ft., one target. Hit: 19 (3d8 + 6) bludgeoning damage, and the target is grappled (escape DC 16) if it is a Huge or smaller creature. Until the grapple ends, the froghemoth can't use this tentacle on another target. The froghemoth has four tentacles.
Bite. Melee Weapon Attack: +10 to hit, reach 5 ft., one target. Hit: 22 (3d10 + 6) piercing damage, and the target is swallowed if it is a Medium or smaller creature. A swallowed creature is blinded and restrained, has total cover against attacks and other effects outside the froghemoth, and takes 10 (3d6) acid damage at the start of each of the froghemoth's turns. The froghemoth's gullet can hold up to two creatures at a time. If the froghemoth takes 20 damage or more on a single turn from a creature inside it, the froghemoth must succeed on a DC 20 Constitution saving throw at the end of that turn or regurgitate all swallowed creatures, each of which falls prone in a space within 10 feet of the froghemoth. If the froghemoth dies, a swallowed creature is no longer restrained by it and can escape from the corpse using 10 feet of movement, exiting prone.
Tongue. The froghemoth targets one Medium or smaller creature that it can see within 20 feet of it. The target must make a DC 18 Strength saving throw. On a failed save, the target is pulled into an unoccupied space within 5 feet of the froghemoth, and the froghemoth can make a bite attack against it as a bonus action.
=== Cloud Giant Smiling One | 147
Huge giant (cloud giant), chaotic neutral
Armor Class 15 (natural armor)
Hit Points 262 (21d12 + 126)
Speed 40 ft.
STR 26 (+8) DEX 12 (+1) CON 22 (+6) INT 15 (+2) WIS 16 (+3) CHA 17 (+3)
Saving Throws Con +10, Int +6, Cha +7
Skills Deception +11, Insight +7, Perception +7, Sleight of Hand +9
Senses passive Perception 17
Languages Common, Giant
Challenge 11 (7,200 XP)
Innate Spellcasting. The giant's innate spellcasting ability is Charisma (spell save DC 15). It can innately cast the following spells, requiring no material components:
  At will: detect magic, fog cloud, light
  3/day each: feather fall, fly, misty step, telekinesis
  1/day each: control weather, gaseous form
Spellcasting. The giant is a 5th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). The giant has the following bard spells prepared:
  Cantrips (at will): minor illusion, prestidigitation, vicious mockery
  1st level (4 slots): cure wounds, disguise self, silent image, Tasha's hideous laughter
  2nd level (3 slots): invisibility, suggestion
  3rd level (2 slots): major image, tongues
Keen Smell. The giant has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Multiattack. The giant makes two attacks with its morningstar.
Morningstar. Melee Weapon Attack: +12 to hit, reach 10 ft., one target. Hit: 21 (3d8 + 8) bludgeoning damage. The attack deals an extra 14 (4d6) damage if the giant has advantage on the attack roll.
Rock. Ranged Weapon Attack: +12 to hit, range 60/240 ft., one target. Hit: 30 (4d10 + 8) bludgeoning damage. The attack deals an extra 14 (4d6) damage if the giant has advantage on the attack roll.
Change Shape. The giant magically polymorphs into a beast or humanoid it has seen, or back into its true form. Any equipment the giant is wearing or carrying is absorbed by the new form . Its statistics, other than its size, are the same in each form. It reverts to its true form if it dies.
=== Fire Giant Dreadnought | 148
Huge giant (fire giant), lawful evil
Armor Class 21 (plate, shields)
Hit Points 187 (15d12 + 90)
Speed 30 ft.
STR 27 (+8) DEX 9 (-1) CON 23 (+6) INT 8 (-1) WIS 10 (+0) CHA 11 (+0)
Saving Throws Dex +4, Con +11, Cha +5
Skills Athletics +13, Perception +5
Damage Immunities fire
Senses passive Perception 15
Languages Giant
Challenge 14 (11,500 XP)
Dual Shields. The giant carries two shields, each of which is accounted for in the giant's AC. The giant must stow or drop one of its shields to hurl rocks.
ACTIONS
Multiattack. The giant makes two fireshield attacks.
Fireshield. Melee Weapon Attack: +13 to hit, reach 5 ft., one target. Hit: 22 (4d6 + 8) bludgeoning damage plus 7 (2d6) fire damage plus 7 (2d6) piercing damage.
Rock. Ranged Weapon Attack: +13 to hit, range 60/240 ft., one target. Hit: 30 (4d10 + 8) bludgeoning damage.
Shield Charge. The giant moves up to 30 feet in a straight line and can move through the space of any creature smaller than Huge. The first time it enters a creature's space during this move, it makes a fireshield attack against that creature. If the attack hits, the target must also succeed on a DC 21 Strength saving throw or be pushed ahead of the giant for the rest of this move. If a creature fails the save by 5 or more, it is also knocked prone and takes 18 (3d6 + 8) bludgeoning damage, or 29 (6d6 + 8) bludgeoning damage if it was already prone.
=== Frost Giant Everlasting One | 149
Huge giant (frost giant), chaotic evil
Armor Class 15 (patchwork armor)
Hit Points 189 (14d12 + 98)
Speed 40 ft.
STR 25 (+7) DEX 9 (-1) CON 24 (+7) INT 9 (-1) WIS 10 (-0) CHA 12 (+1)
Saving Throws Str +11, Con +11, Wis +4
Skills Athletics +11, Perception +4
Damage Immunities cold
Senses darkvision 60 ft., passive Perception 14
Languages Giant
Challenge 12 (8,400 XP)
Extra Heads. The giant has a 25 percent chance of having more than one head. If it has more than one, it has advantage on Wisdom (Perception) checks and on saving throws against being blinded, charmed, deafened, frightened, stunned, or knocked unconscious.
Regeneration. The giant regains 10 hit points at the start of its turn. If the giant takes acid or fire damage, this trait doesn't function at the start of its next turn. The giant dies only if it starts its turn with 0 hit points and doesn't regenerate.
Vaprak's Rage (Recharges after a Short or Long Rest). As a bonus action, the giant can enter a rage at the start of its turn. The rage lasts for 1 minute or until the giant is incapacitated. While raging, the giant gains the following benefits: , The giant has advantage on Strength checks and Strength saving throws , When it makes a melee weapon attack, the giant gains a +4 bonus to the damage roll. , The giant has resistance to bludgeoning, piercing, and slashing damage.
ACTIONS
Multiattack. The giant makes two attacks with its greataxe.
Greataxe. Melee Weapon Attack: +11 to hit, reach 10 ft., one target. Hit: 26 (3d12 + 7) slashing damage, or 30 (3d12 + 11) slashing damage while raging.
Rock. Ranged Weapon Attack: +11 to hit, range 60/240 ft., one target. Hit: 29 (4d10 + 7) bludgeoning damage.
=== Mouth of Grolantor | 150
Huge giant (hill giant), chaotic evil
Armor Class 14 (natural armor)
Hit Points 105 (10d12 + 40)
Speed 50 ft.
STR 21 (+5) DEX 10 (+0) CON 18 (+4) INT 5 (-3) WIS 7 (-2) CHA 5 (-3)
Skills Perception +1
Condition Immunities frightened
Senses passive Perception 11
Languages Giant
Challenge 6 (2,300 XP)
Mouth of Madness. The giant is immune to confusion spells and similar magic. On each of its turns, the giant uses all its movement to move toward the nearest creature or whatever else it might perceive as food. Roll a d10 at the start of each of the giant's turns to determine its action for that turn:
  1-3. The giant makes three attacks with its fists against one random target within its reach. If no other creatures are within its reach, the giant flies into a rage and gains advantage on all attack rolls until the end of its next turn.
  4-5. The giant makes one attack with its fist against every creature within its reach. If no other creatures are within its reach, the giant makes one fist attack against itself.
  6-7. The giant makes one attack with its bite against one random target within its reach. If no other creatures are within its reach, its eyes glaze over and it becomes stunned until the start of its next turn.
  8-10. The giant makes three attacks against one random target within its reach: one attack with its bite and two with its fists. If no other creatures are within its reach, the giant flies into a rage and gains advantage on all attack rolls until the end of its next turn.
ACTIONS
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one creature. Hit: 15 (3d6 + 5) piercing damage, and the giant magically regains hit points equal to the damage dealt.
Fist. Melee Weapon Attack: +8 to hit, reach 10 ft., one target. Hit: 18 (3d8 + 5) bludgeoning damage.
=== Stone Giant Dreamwalker | 151
Huge giant (stone giant), chaotic neutral
Armor Class 18 (natural armor)
Hit Points 161 (14d12 + 70)
Speed 40 ft.
STR 23 (+6) DEX 14 (+2) CON 21 (+5) INT 10 (+0) WIS 8 (-1) CHA 12 (+1)
Saving Throws Dex +6, Con +9, Wis +3
Skills Athletics +14, Perception +3
Condition Immunities charmed, frightened
Senses darkvision 60 ft., passive Perception 13
Languages Common, Giant
Challenge 10 (5,900 XP)
Dreamwalker's Charm. An enemy that starts its turn within 30 feet of the giant must make a DC 13 Charisma saving throw, provided that the giant isn't incapacitated. On a failed save, the creature is charmed by the giant. A creature charmed in this way can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. Once it succeeds on the saving throw, the creature is immune to this giant's Dreamwalker's Charm for 24 hours.
ACTIONS
Multiattack. The giant makes two attacks with its greatclub.
Greatclub. Melee Weapon Attack: +10 to hit, reach 15 ft., one target. Hit: 19 (3d8 + 6) bludgeoning damage.
Petrifying Touch. The giant touches one Medium or smaller creature within 10 feet of it that is charmed by it. The target must make a DC 17 Constitution saving throw. On a failed save, the target becomes petrified, and the giant can adhere the target to its stony body. Greater restoration spells and other magic that can undo petrification have no effect on a petrified creature on the giant unless the giant is dead, in which case the magic works normally, freeing the petrified creature as well as ending the petrified condition on it.
Rock. Ranged Weapon Attack: +10 to hit, range 60/240 ft., one target. Hit: 28 (4d10 + 6) bludgeoning damage. If the target is a creature, it must succeed on a DC 17 Strength saving throw or be knocked prone.
=== Storm Giant Quintessent | 152
Huge giant (storm giant), chaotic good
Armor Class 12
Hit Points 230 (20d12 + 100)
Speed 50 ft., fly 50 ft. (hover), swim 50 ft.
STR 29 (+9) DEX 14 (+2) CON 20 (+5) INT 17 (+3) WIS 20 (+5) CHA 19 (+4)
Saving Throws Str +14, Con +10, Wis +10, Cha +9
Skills Arcana +8, History +8, Perception +10
Damage Resistances cold; bludgeoning, piercing, and slashing from nonmagical attacks
Damage Immunities lightning, thunder
Senses truesight 60 ft., passive Perception 20
Languages Common, Giant
Challenge 16 (15,000 XP)
Amphibious. The giant can breathe air and water.
ACTIONS
Multiattack. The giant makes two Lightning Sword attacks or uses Wind Javelin twice.
Lightning Sword. Melee Weapon Attack: +14 to hit, reach 15 ft., one target. Hit: 40 (9d6 + 9) lightning damage.
Wind Javelin. The giant coalesces wind into a javelin-like form and hurls it at a creature it can see within 600 feet of it. The javelin is considered a magic weapon and deals 19 (3d6 + 9) piercing damage to the target, striking unerringly. The javelin disappears after it hits.
LEGENDARY ACTIONS
INTRO: The giant can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The giant regains spent legendary actions at the start of its turn.
Gust. The giant targets a creature it can see within 60 feet of it and creates a magical gust of wind around it. The target must succeed on a DC 18 Strength saving throw or be pushed up to 20 feet in any horizontal direction the giant chooses.
Thunderbolt (2 Actions). The giant hurls a thunderbolt at a creature it can see within 600 feet of it. The target must make a DC 18 Dexterity saving throw, taking 22 (4d10) thunder damage on a failed save, or half as much damage on a successful one.
One with the Storm (3 Actions). The giant vanishes, dispersing itself into the storm surrounding its lair. The giant can end this effect at the start of any of its turns, becoming a giant once more and appearing in any location it chooses within its lair. While dispersed, the giant can't take any actions other than lair actions, and it can't be targeted by attacks, spells, or other effects. The giant can't use this ability outside its lair, nor can it use this ability if another creature is using a control weather spell or similar magic to quell the storm.
LAIR ACTIONS
INTRO: A storm giant quintessent can use lair actions in giant form and while transformed into a storm. On initiative count 20 (losing initiative ties), the giant can take a lair action to cause one of the following effects; the giant can't use the same effect two rounds in a row.
Thunderclap. The giant creates a thunderclap centered on a point anywhere in its lair. Each creature within 20 feet of that point must succeed on a DC 18 Constitution saving throw or be deafened until the end of its next turn.
Fog Sphere. The giant creates a 20-foot-radius sphere of fog (or murky water within water) centered on a point anywhere in its lair. The sphere spreads around corners, and its area is heavily obscured. The fog lasts until the giant disperses it (no action required), and it can't be dispersed by wind.
Wind Line. The giant creates a 60-foot-long, 10-foot-wide line of strong wind (or strong current within water) originating from a point anywhere in its lair. Each creature in that line must succeed on a DC 18 Strength saving throw or be pushed 15 feet in the direction the wind is blowing. The gust disperses gas or vapor, and it extinguishes candles, torches, and similar unprotected flames in its area. Protected flames, such as those of lanterns, have a 50 percent chance of being extinguished.
REGIONAL EFFECTS
High Wind. High wind blows within 1 mile of the lair, making it impossible to light a fire unless the location where the fire is lit is protected from the wind.
Constant Precipitation. Rain, snow, or blowing dust or sand (whichever is most appropriate) is constant within 1 mile of the lair. Rain causes rivers and streams to fill or overflow their banks; snow, dust, or sand form deep drifts or dunes.
Lightning and Thunder. Flashes of lightning and peals of thunder are continual, day and night, within 5 miles of the lair.

=== Girallon | 153
Large monstrosity, unaligned
Armor Class 13
Hit Points 59 (7d10 + 21)
Speed 40 ft., climb 40 ft.
STR 18 (+4) DEX 16 (+3) CON 16 (+3) INT 5 (-3) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3, Stealth +5
Senses darkvision 60 ft., passive Perception 13
Languages -
Challenge 4 (1,100 XP)
Aggressive. As a bonus action, the girallon can move up to its speed toward a hostile creature that it can see.
Keen Smell. The girallon has advantage on Wisdom (Perception) checks that rely on smell.
ACTIONS
Multiattack. The girallon makes five attacks: one with its bite and four with its claws.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 7 (1d6 + 4) piercing damage.
Claw. Melee Weapon Attack: +6 to hit, reach 10 ft., one target. Hit: 7 (1d6 + 4) slashing damage.
=== Flind | 154
Medium humanoid (gnoll), chaotic evil
Armor Class 16 (chain mail)
Hit Points 127 (15d8 + 60)
Speed 30 ft.
STR 20 (+5) DEX 10 (+0) CON 19 (+4) INT 11 (+0) WIS 13 (+1) CHA 12 (+1)
Saving Throws Con +8, Wis +5
Skills Intimidation +5, Perception +5
Senses darkvision 60 ft., passive Perception 15
Languages Gnoll, Abyssal
Challenge 9 (5,000 XP)
Aura of Blood Thirst. If the flind isn't incapacitated, any creature with the Rampage trait can make a bite attack as a bonus action while within 10 feet of the flind.
ACTIONS
Multiattack. The flind makes three attacks: one with each of its different flail attacks or three with its longbow.
Flail of Madness. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 10 (1d10 + 5) bludgeoning damage, and the target must make a DC 16 Wisdom saving throw. On a failed save, the target must make a melee attack against a random target within its reach on its next turn. If it has no targets within its reach even after moving, it loses its action on that turn.
Flail of Pain. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 10 (1d10 + 5) bludgeoning damage plus 22 (4d10) psychic damage.
Flail of Paralysis. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 10 (1d10 + 5) bludgeoning damage, and the target must succeed on a DC 16 Constitution saving throw or be paralyzed until the end of its next turn.
Longbow. Ranged Weapon Attack: +4 to hit, range 150/600 ft., one target. Hit: 4 (1d8) piercing damage.
=== Gnoll Flesh Gnawer | 155
Medium humanoid (gnoll), chaotic evil
Armor Class 14 (studded leather)
Hit Points 22 (4d8 + 4)
Speed 30 ft.
STR 12 (+1) DEX 14 (+2) CON 12 (+1) INT 8 (-1) WIS 10 (+0) CHA 8 (-1)
Saving Throws Dex +4
Senses darkvision 60 ft., passive Perception 10
Languages Gnoll
Challenge 1 (200 XP)
Rampage. When the gnoll reduces a creature to 0 hit points with a melee attack on its turn, the gnoll can take a bonus action to move up to half its speed and make a bite attack.
ACTIONS
Multiattack. The gnoll makes three attacks: one with its bite and two with its shortsword.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Sudden Rush. Until the end of the turn, the gnoll's speed increases by 60 feet and it doesn't provoke opportunity attacks.

=== Gnoll Hunter | 155
Medium humanoid (gnoll), chaotic evil
Armor Class 13 (leather armor)
Hit Points 22 (4d8 + 4)
Speed 30 ft.
STR 14 (+2) DEX 14 (+2) CON 12 (+1) INT 8 (-1) WIS 12 (+1) CHA 8 (-1)
Skills Perception +3, Stealth +4
Senses darkvision 60 ft., passive Perception 13
Languages Gnoll
Challenge 1/2 (100 XP)
Rampage. When the gnoll reduces a creature to 0 hit points with a melee attack on its turn, the gnoll can take a bonus action to move up to half its speed and make a bite attack.
ACTIONS
Multiattack. The gnoll makes two melee attacks with its spear or two ranged attacks with its longbow.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Spear. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage when used with two hands to make a melee attack.
Longbow. Ranged Weapon Attack: +4 to hit, range 150/600 ft., one target. Hit: 6 (1d8 + 2) piercing damage, and the target's speed is reduced by 10 feet until the end of its next turn.
=== Gnoll Witherling | 156
Medium undead, chaotic evil
Armor Class 12 (natural armor)
Hit Points 11 (2d8 + 2)
Speed 30 ft.
STR 14 (+2) DEX 8 (-1) CON 12 (+1) INT 5 (-3) WIS 5 (-3) CHA 5 (-3)
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 7
Languages understands Gnoll but can't speak
Challenge 1/4 (50 XP)
Rampage. When the witherling reduces a creature to 0 hit points with a melee attack on its turn, it can take a bonus action to move up to half its speed and make a bite attack.
ACTIONS
Multiattack. The witherling makes two attacks: one with its bite and one with its club, or two with its club.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Club. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
REACTIONS
Vengeful Strike. In response to a gnoll being reduced to 0 hit points within 30 feet of the witherling, the witherling makes a melee attack.
=== Grung | 157
Small humanoid (grung), lawful evil
Armor Class 12
Hit Points 11 (2d6 + 4)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 14 (+2) CON 15 (+2) INT 10 (+0) WIS 11 (+0) CHA 10 (+0)
Saving Throws Dex +4
Skills Athletics +2, Perception +2, Stealth +4, Survival +2
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 12
Languages Grung
Challenge 1/4 (50 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
=== Grung Elite Warrior | 158
Small humanoid (grung), lawful evil
Armor Class 13
Hit Points 49 (9d6 + 18)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 16 (+3) CON 15 (+2) INT 10 (+0) WIS 11 (+0) CHA 12 (+1)
Saving Throws Dex +5
Skills Athletics +2, Perception +2, Stealth +5, Survival +2
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 12
Languages Grung
Challenge 2 (450 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Shortbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Mesmerizing Chirr (Recharge 6). The grung makes a chirring noise to which grungs are immune. Each humanoid or beast that is within 15 feet of the grung and able to hear it must succeed on a DC 12 Wisdom saving throw or be stunned until the end of the grung's next turn.
=== Grung Wildling | 158
Small humanoid (grung), lawful evil
Armor Class 13 (16 with barkskin)
Hit Points 27 (5d6 + 10)
Speed 25 ft., climb 25 ft.
STR 7 (-2) DEX 16 (+3) CON 15 (+2) INT 10 (+0) WIS 15 (+2) CHA 11 (+0)
Saving Throws Dex +5
Skills Athletics +2, Perception +4, Stealth +5, Survival +4
Damage Immunities poison
Condition Immunities poisoned
Senses passive Perception 14
Languages Grung
Challenge 1 (200 XP)
Amphibious. The grung can breathe air and water.
Poisonous Skin. Any creature that grapples the grung or otherwise comes into direct contact with the grung's skin must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A poisoned creature no longer in direct contact with the grung can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Spellcasting. The grung is a 9th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). It knows the following ranger spells:
  1st level (4 slots): cure wounds, jump
  2nd level (3 slots): barkskin, spike growth
  3rd level (2 slots): plant growth
Standing Leap. The grung's long jump is up to 25 feet and its high jump is up to 15 feet, with or without a running start.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
Shortbow. Ranged Weapon Attack: +5 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage, and the target must succeed on a DC 12 Constitution saving throw or take 5 (2d4) poison damage.
=== Guard Drake | 159
Medium dragon, unaligned
Armor Class 14 (natural armor)
Hit Points 52 (7d8 + 21)
Speed 30 ft.
STR 16 (+3) DEX 11 (+0) CON 16 (+3) INT 4 (-3) WIS 10 (+0) CHA 7 (-2)
Skills Perception +2
Senses darkvision 60 ft., passive Perception 12
Languages understands Draconic but can't speak
Challenge 2 (450 XP)
ACTIONS
Multiattack. The guard drake makes two attacks: one with its bite and one with its tail.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) piercing damage.
Tail. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) bludgeoning damage.
=== Annis Hag | 160
Large fey, chaotic evil
Armor Class 17 (natural armor)
Hit Points 75 (10d10 + 20)
Speed 40 ft.
STR 21 (+5) DEX 12 (+1) CON 14 (+2) INT 13 (+1) WIS 14 (+2) CHA 15 (+2)
Saving Throws Con +5
Skills Deception +5, Perception +5
Damage Resistances cold; bludgeoning, piercing, and slashing from nonmagical attacks
Senses darkvision 60 ft., passive Perception 15
Languages Common, Giant, Sylvan
Challenge 6 (2,300 XP)
Innate Spellcasting. The hag's innate spellcasting ability is Charisma (spell save DC 13). She can innately cast the following spells:
  3/day each: disguise self (including the form of a Medium humanoid), fog cloud
ACTIONS
Multiattack. The annis makes three attacks: one with her bite and two with her claws.
Bite. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 15 (3d6 + 5) piercing damage.
Claw. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 15 (3d6 + 5) slashing damage.
Crushing Hug. Melee Weapon Attack: +8 to hit, reach 5 ft., one target. Hit: 36 (9d6 + 5) bludgeoning damage, and the target is grappled (escape DC 15) if it is a Large or smaller creature. Until the grapple ends, the target takes 36 (9d6 + 5) bludgeoning damage at the start of each of the hag's turns. The hag can't make attacks while grappling a creature in this way.
=== Bheur Hag | 161
Medium fey, chaotic evil
Armor Class 17 (natural armor)
Hit Points 91 (14d8 + 28)
Speed 30 ft.
STR 13 (+1) DEX 16 (+3) CON 14 (+2) INT 12 (+1) WIS 13 (+1) CHA 16 (+3)
Saving Throws Wis +4
Skills Nature +4, Perception +4, Stealth +6, Survival +4
Damage Immunities cold
Senses darkvision 60 ft., passive Perception 14
Languages Auran, Common, Giant
Challenge 7 (2,900 XP)
Graystaff Magic. The hag carries a graystaff, a length of gray wood that is a focus for her inner power. She can ride the staff as if it were a broom of flying. While holding the staff, she can cast additional spells with her Innate Spellcasting trait (these spells are marked with an asterisk). If the staff is lost or destroyed, the hag must craft another, which takes a year and a day. Only a bheur hag can use a graystaff.
Ice Walk. The hag can move across and climb icy surfaces without needing to make an ability check. Additionally, difficult terrain composed of ice or snow doesn't cost her extra moment.
Innate Spellcasting. The hag's innate spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). She can innately cast the following spells, requiring no material components:
  At will: hold person*, ray of frost
  3/day each: cone of cold*, ice storm*, wall of ice*
  1/day each: control weather
ACTIONS
Slam. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 10 (2d8 + 1) bludgeoning damage plus 3 (1d6) cold damage.
Maddening Feast. The hag feasts on the corpse of one enemy within 5 feet of her that died within the past minute. Each creature of the hag's choice that is within 60 feet of her and able to see her must succeed on a DC 15 Wisdom saving throw or be frightened of her for 1 minute. While frightened in this way, a creature is incapacitated, can't understand what others say, can't read, and speaks only in gibberish; the OM controls the creature's movement, which is erratic. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature is immune to the hag's Maddening Feast for the next 24 hours.
=== Hobgoblin Devastator | 162
Medium humanoid (goblinoid), lawful evil
Armor Class 13 (studded leather)
Hit Points 45 (7d8 + 14)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 14 (+2) INT 16 (+3) WIS 13 (+1) CHA 11 (+0)
Skills Arcana +5
Senses darkvision 60 ft., passive Perception 11
Languages Common, Goblin
Challenge 4 (1,100 XP)
Arcane Advantage. Once per turn, the hobgoblin can deal an extra 7 (2d6) damage to a creature it hits with a damaging spell attack if that target is within 5 feet of an ally of the hobgoblin and that ally isn't incapacitated.
Army Arcana. When the hobgoblin casts a spell that causes damage or that forces other creatures to make a saving throw, it can choose itself and any number of allies to be immune to the damage caused by the spell and to succeed on the required saving throw.
Spellcasting. The hobgoblin is a 7th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 13, +5 to hit with spell attacks). It has the following wizard spells prepared:
  Cantrips (at will): acid splash, fire bolt, ray of frost, shocking grasp
  1st level (4 slots): fog cloud, magic missile, thunderwave
  2nd level (3 slots): gust of wind, Melf's acid arrow, scorching ray
  3rd level (3 slots): fireball, fly, lightning bolt
  4th level (1 slot): ice storm
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 4 (1d6 + 1) bludgeoning damage, or 5 (1d8 + 1) bludgeoning damage if used with two hands.
=== Hobgoblin Iron Shadow | 163
Medium humanoid (goblinoid), lawful evil
Armor Class 15
Hit Points 32 (5d8 + 10)
Speed 40 ft.
STR 14 (+2) DEX 16 (+3) CON 15 (+2) INT 14 (+2) WIS 15 (+2) CHA 11 (+0)
Skills Acrobatics +5, Athletics +4, Stealth +5
Senses darkvision 60 ft., passive Perception 12
Languages Common, Goblin
Challenge 2 (450 XP)
Spellcasting. The hobgoblin is a 2nd-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 12, +4 to hit with spell attacks). It has the following wizard spells prepared:
  Cantrips (at will): minor illusion, prestidigitation, true strike
  1st level (3 slots): charm person, disguise self, expeditious retreat, silent image
Unarmored Defense. While the hobgoblin is wearing no armor and wielding no shield, its AC includes its Wisdom modifier.
ACTIONS
Multiattack. The hobgoblin makes four attacks, each of which can be an unarmed strike or a dart attack. It can also use Shadow Jaunt once, either before or after one of the attacks.
Unarmed Strike. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) bludgeoning damage.
Dart. Ranged Weapon Attack: +5 to hit, range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
Shadow Jaunt. The hobgoblin magically teleports, along with any equipment it is wearing or carrying, up to 30 feet to an unoccupied space it can see. Both the space it is leaving and its destination must be in dim light or darkness.
=== Ki-rin | 164
Huge celestial, lawful good
Armor Class 20 (natural armor)
Hit Points 152 (16d12 + 48)
Speed 60 ft., fly 120 ft. (hover)
STR 21 (+5) DEX 16 (+3) CON 16 (+3) INT 19 (+4) WIS 20 (+5) CHA 20 (+5)
Skills Perception +9, Insight +9, Religion +8
Damage Immunities poison
Condition Immunities poisoned
Senses blindsight 30 ft., darkvision 120 ft., passive Perception 19
Languages all, telepathy 120 ft.
Challenge 12 (8,400 XP)
Innate Spellcasting. The ki-rin's innate spellcasting ability is Charisma (spell save DC 17). The ki-rin can innately cast the following spells, requiring no material components:
  At will: gaseous form, major image (6th-level version), wind walk
  1/day: create food and water
Legendary Resistance (3/Day). If the ki-rin fails a saving throw, it can choose to succeed instead.
Magic Resistance. The ki-rin has advantage on saving throws against spells and other magical effects.
Magic Weapons. The ki-rin's weapon attacks are magical.
Spellcasting. The ki-rin is a 18th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 17, +9 to hit with spell attacks). It has the following cleric spells prepared:
  Cantrips (at will): light, mending, sacred flame, spare the dying, thaumaturgy
  1st level (4 slots): command, cure wounds, detect evil and good, protection from evil and good, sanctuary
  2nd level (3 slots): calm emotions, lesser restoration, silence
  3rd level (3 slots): dispel magic, remove curse, sending
  4th level (3 slots): banishment, freedom of movement, guardian of faith
  5th level (3 slots): greater restoration, mass cure wounds, scrying
  6th level (1 slot): heroes' feast, true seeing
  7th level (1 slot): etherealness, plane shift
  8th level (1 slot): control weather
  9th level (1 slot): true resurrection
ACTIONS
Multiattack. The ki-rin makes three attacks: two with its hooves and one with its horn.
Hoof. Melee Weapon Attack: +9 to hit, reach 15 ft., one target. Hit: 10 (2d4 + 5) bludgeoning damage.
Horn. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 14 (2d8 + 5) piercing damage.
LEGENDARY ACTIONS
INTRO: The ki-rin can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The ki-rin regains spent legendary actions at the start of its turn.
Detect. The ki-rin makes a Wisdom (Perception) check or a Wisdom (Insight) check.
Smite. The ki-rin makes a hoof attack or casts sacred flame.
Move. The ki-rin moves up to its half speed without provoking opportunity attacks.
REGIONAL EFFECTS
Pure Water. Water flows pure within 3 miles of a ki-rin's lair. Any purposeful corruption of the water lasts for no longer than 3 minutes.
Vigor. Animals, plants, and good creatures within 3 miles of the ki-rin's lair gain vigor as they evolve toward an idealized form. Such creatures are rarely aggressive toward others that aren't normally prey. Evil creatures can't tolerate the holy atmosphere within the same distance, and usually choose to live much farther from the domain of a ki-rin.
Suppressed Afflictions. Curses, diseases, and poisons affecting good-aligned creatures are suppressed when those creatures are within 3 miles of the lair.
Weather Control. A ki-rin can cast control weather while it is within 3 miles of its lair. The spell's point of origin is always the point outdoors closest to the center of its lair. The ki-rin doesn't need to maintain a clear path to the sky or to concentrate for the change in weather to persist.
Buoying Winds. Within 3 miles of the lair, winds buoy non-evil creatures that fall due to no act of the ki-rin or its allies. Such creatures descend at a rate of 60 feet per round and take no falling damage.
Effects End. When the ki-rin dies, all these effects disappear immediately, although the invigorating effect on flora and fauna remains for 3 years.

=== Kobold Dragonshield | 166
Small humanoid (kobold), lawful evil
Armor Class 15 (leather, shield)
Hit Points 44 (8d6 + 16)
Speed 20 ft.
STR 12 (+1) DEX 15 (+2) CON 14 (+2) INT 8 (-1) WIS 9 (-1) CHA 10 (+0)
Skills Perception +1
Damage Resistances see Dragon's Resistance below
Senses darkvision 60 ft., passive Perception 11
Languages Common, Draconic
Challenge 1 (200 XP)
Dragon's Resistance. The kobold has resistance to a type of damage based on the color of dragon that invested it with power (choose or roll a d10): 1-2, acid (black); 3-4, cold (white); 5-6, fire (red); 7-8, lightning (blue); 9-10, poison (green).
Heart of the Dragon. If the kobold is frightened or paralyzed by an effect that allows a saving throw, it can repeat the save at the start of its turn to end the effect on itself and all kobolds within 30 feet of it. Any kobold that benefits from this trait (including the dragonshield) has advantage on its next attack roll.
Pack Tactics. The kobold has advantage on an attack roll against a creature if at least one of the kobold's allies is within 5 feet of the creature and the ally isn't incapacitated.
Sunlight Sensitivity. While in sunlight, the kobold has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Multiattack. The kobold makes two melee attacks.
Spear. Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d6 + 1) piercing damage, or 5 (1d8 + 1) piercing damage if used with two hands to make a melee attack.
=== Kobold Inventor | 167
Small humanoid (kobold), lawful evil
Armor Class 12
Hit Points 13 (3d6 + 3)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 12 (+1) INT 8 (-1) WIS 7 (-2) CHA 8 (-1)
Skills Perception +0
Senses darkvision 60 ft., passive Perception 10
Languages Common, Draconic
Challenge 1/4 (50 XP)
Pack Tactics. The kobold has advantage on an attack roll against a creature if at least one of the kobold's allies is within 5 feet of the creature and the ally isn't incapacitated.
Sunlight Sensitivity. While in sunlight, the kobold has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Sling. Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
Weapon Invention. The kobold uses one of the following options (roll a d8 or choose one); the kobold can use each one no more than once per day:
  1. Acid. The kobold hurls a flask of acid. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: 7 (2d6) acid damage.
  2. Alchemist's Fire. The kobold throws a flask of alchemist's fire. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: 2 (1d4) fire damage at the start of each of the target's turns. A creature can end this damage by using its action to make a DC 10 Dexterity check to extinguish the flames.
  3. Basket of Centipedes. The kobold throws a small basket into a 5-foot-square space within 20 feet of it. A swarm of insects (centipedes) with 11 hit points emerges from the basket and rolls initiative. At the end of each of the swarm's turns, there's a 50 percent chance that the swarm disperses.
  4. Green Slime Pot. The kobold throws a clay pot full of green slime at the target, and it breaks open on impact. Ranged Weapon Attack: +4 to hit, range 5/20 ft., one target. Hit: The target is covered in a patch of green slime (see chapter 5 of the Dungeon Master's Guide). Miss: A patch of green slime covers a randomly determined 5-foot-square section of wall or floor within 5 feet of the target.
  5. Rot Grub Pot. The kobold throws a clay pot into a 5-foot-square space within 20 feet of it, and it breaks open on impact. A swarm of rot grubs (see appendix A) emerges from the shattered pot and remains a hazard in that square.
  6. Scorpion on a Stick. The kobold makes a melee attack with a scorpion tied to the end of a 5-foot-long pole. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 1 piercing damage, and the target must make a DC 9 Constitution saving throw, taking 4 (1d8) poison damage on a failed save, or half as much damage on a successful one.
  7. Skunk in a Cage. The kobold releases a skunk into an unoccupied space within 5 feet of it. The skunk has a walking speed of 20 feet, AC 10, 1 hit point, and no effective attacks. It rolls initiative and, on its turn, uses its action to spray musk at a random creature within 5 feet of it. The target must make a DC 9 Constitution saving throw. On a failed save, the target retches and can't take actions for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. A creature that doesn't need to breathe or is immune to poison automatically succeeds on the saving throw. Once the skunk has sprayed its musk, it can't do so again until it finishes a short or long rest.
  8. Wasp Nest in a Bag. The kobold throws a small bag into a 5-foot-square space within 20 feet of it. A swarm of insects (wasps) with 11 hit points emerges from the bag and rolls initiative. At the end of each of the swarm's turns, there's a 50 percent chance that the swarm disperses.
=== Kobold Scale Sorcerer | 168
Small humanoid (kobold), lawful evil
Armor Class 15 (natural armor)
Hit Points 27 (5d6 + 10)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 9 (-1) CHA 14 (+2)
Skills Arcana +2, Medicine +1
Senses darkvision 60 ft., passive Perception 9
Languages Common, Draconic
Challenge 1 (200 XP)
Spellcasting. The kobold is a 3rd-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It has the following sorcerer spells prepared:
  Cantrips (at will): fire bolt, mage hand, mending, poison spray
  1st level (4 slots): charm person, chromatic orb, expeditious retreat
  2nd level (2 slots): scorching ray
Sorcery Points. The kobold has 3 sorcery points. It can spend 1 or more sorcery points as a bonus action to gain one of the following benefits:
  Heightened Spell: When it casts a spell that forces a creature to make a saving throw to resist the spell's effects, the kobold can spend 3 sorcery points to give one target of the spell disadvantage on its first saving throw against the spell.
  Subtle Spell: When the kobold casts a spell, it can spend 1 sorcery point to cast the spell without any somatic or verbal components.
Pack Tactics. The kobold has advantage on an attack roll against a creature if at least one of the kobold's allies is within 5 feet of the creature and the ally isn't incapacitated.
Sunlight Sensitivity. While in sunlight, the kobold has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.

=== Korred | 169
Small fey, chaotic neutral
Armor Class 17 (natural armor)
Hit Points 102 (12d6 + 60)
Speed 30 ft., burrow 30 ft.
STR 23 (+6) DEX 14 (+2) CON 20 (+5) INT 10 (+0) WIS 15 (+2) CHA 9 (-1)
Skills Athletics +9, Perception +5, Stealth +5
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Senses darkvision 120 ft., tremorsense 120 ft., passive Perception 15
Languages Dwarvish, Gnomish, Sylvan, Terran, Undercommon
Challenge 7 (2,900 XP)
Command Hair. The korred has at least one 50-foot-long rope woven out of its hair. As a bonus action, the korred commands one such rope within 30 feet of it to move up to 20 feet and entangle a Large or smaller creature that the korred can see. The target must succeed on a DC 13 Dexterity saving throw or become grappled by the rope (escape DC 13). Until this grapple ends, the target is restrained. The korred can use a bonus action to release the target, which is also freed if the korred dies or becomes incapacitated.
  A rope of korred hair has AC 20 and 20 hit points. It regains 1 hit point at the start of each of the korred's turns while it has at least 1 hit point and the korred is alive. If the rope drops to 0 hit points, it is destroyed.
Innate Spellcasting. The korred's innate spellcasting ability is Wisdom (save DC 13). It can innately cast the following spells, requiring no components:
  At will: commune with nature, meld into stone, stone shape
  1/day each: conjure elemental (as 6th-level spell; galeb duhr, gargoyle, earth elemental, or xorn only), Otto's irresistible dance
Stone Camouflage. The korred has advantage on Dexterity (Stealth) checks made to hide in rocky terrain.
Stone's Strength. While on the ground, the korred deals 2 extra dice of damage with any weapon attack (included in its attacks).
ACTIONS
Multiattack. The korred makes two attacks with its greatclub or hurls two rocks.
Greatclub. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 10 (1d8 + 6) bludgeoning damage, or 19 (3d8 + 6) bludgeoning damage if the korred is on the ground.
Rock. Ranged Weapon Attack: +9 to hit, range 60/120 ft., one target. Hit: 15 (2d8 + 6) bludgeoning damage, or 24 (4d8 + 6) bludgeoning damage if the korred is on the ground.
=== Leucrotta | 170
Large monstrosity, chaotic evil
Armor Class 14 (natural armor)
Hit Points 67 (9d10 + 18)
Speed 50 ft.
STR 18 (+4) DEX 14 (+2) CON 15 (+2) INT 9 (-1) WIS 12 (+1) CHA 6 (-2)
Skills Deception +2, Perception +3
Senses darkvision 60 ft., passive Perception 13
Languages Abyssal, Gnoll
Challenge 3 (700 XP)
Keen Smell. The leucrotta has advantage on Wisdom (Perception) checks that rely on smell.
Kicking Retreat. If the leucrotta attacks with its hooves, it can take the Disengage action as a bonus action.
Mimicry. The leucrotta can mimic animal sounds and humanoid voices. A creature that hears the sounds can tell they are imitations with a successful DC 14 Wisdom (Insight) check.
Rampage. When the leucrotta reduces a creature to 0 hit points with a melee attack on its turn, it can take a bonus action to move up to half its speed and make an attack with its hooves.
ACTIONS
Multiattack. The leucrotta makes two attacks: one with its bite and one with its hooves.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage. If the leucrotta scores a critical hit, it rolls the damage dice three times, instead of twice.
Hooves. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) bludgeoning damage.
=== Meenlock | 171
Small fey, neutral evil
Armor Class 15 (natural armor)
Hit Points 31 (7d6 + 7)
Speed 30 ft.
STR 7 (-2) DEX 15 (+2) CON 12 (+1) INT 11 (+0) WIS 10 (+0) CHA 8 (-1)
Skills Perception +4, Stealth +6, Survival +2
Condition Immunities frightened
Senses darkvision 120 ft., passive Perception 14
Languages telepathy 120 ft.
Challenge 2 (450 XP)
Fear Aura. Any beast or humanoid that starts its turn within 10 feet of the meenlock must succeed on a DC 11 Wisdom saving throw or be frightened until the start of the creature's next turn.
Light Sensitivity. While in bright light, the meenlock has disadvantage on attack rolls, as well as on Wisdom (Perception) checks that rely on sight.
Shadow Teleport (Recharge 5-6). As a bonus action, the meenlock can teleport to an unoccupied space within 30 feet of it, provided that both the space it's teleporting from and its destination are in dim light or darkness. The destination need not be within line of sight.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 7 (2d4 + 2) slashing damage, and the target must succeed on a DC 11 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Alhoon | 173
Medium undead, any evil alignment
Armor Class 15 (natural armor)
Hit Points 120 (16d8 + 48)
Speed 30 ft.
STR 11 (+0) DEX 12 (+1) CON 16 (+3) INT 19 (+4) WIS 17 (+3) CHA 17 (+3)
Saving Throws Con +7, Int +8, Wis +7, Cha +7
Skills Arcana +8, Deception +7, History +8, Insight +7, Perception +7, Stealth +5
Damage Resistances cold, lightning, necrotic
Damage Immunities poison; bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities charmed, exhaustion, frightened, paralyzed, poisoned
Senses truesight 120 ft., passive Perception 17
Languages Deep Speech, Undercommon, telepathy 120 ft.
Challenge 10 (5,900 XP)
Magic Resistance. The alhoon has advantage on saving throws against spells and other magical effects.
Innate Spellcasting (Psionics). The alhoon's innate spellcasting ability is Intelligence (spell save DC 16). It can innately cast the following spells, requiring no components:
  At will: detect thoughts, levitate
  1/day each: dominate monster, plane shift (self only)
Spellcasting. The alhoon is a 12th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). The alhoon has the following wizard spells prepared:
  Cantrips (at will): chill touch, dancing lights, mage hand, prestidigitation, shocking grasp
  1st level (4 slots): detect magic, disguise self, magic missile, shield
  2nd level (3 slots): invisibility, mirror image, scorching ray
  3rd level (3 slots): counterspell, fly, lightning bolt
  4th level (3 slots): confusion, Evard's black tentacles, phantasmal killer
  5th level (2 slots): modify memory, wall of force
  6th level (1 slot): disintegrate, globe of invulnerability
Turn Resistance. The alhoon has advantage on saving throws against any effect that turns undead.
ACTIONS
Chilling Grasp. Melee Spell Attack: +8 to hit, reach 5 ft., one target. Hit: 10 (3d6) cold damage.
Mind Blast (Recharge 5-6). The alhoon magically emits psychic energy in a 60-foot cone. Each creature in that area must succeed on a DC 16 Intelligence saving throw or take 22 (4d8 + 4) psychic damage and be stunned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Mind Flayer Lich | 173,monster-manual:203
Medium undead, any evil alignment
Armor Class 17 (natural armor)
Hit Points 135 (18d8 + 54)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 16 (+3) INT 20 (+5) WIS 14 (+2) CHA 16 (+3)
Saving Throws Con +10, Int +12, Wis +9
Skills Arcana +18, History +12, Insight +9, Perception +9
Damage Resistances cold, lightning, necrotic
Damage Immunities poison; bludgeoning, piercing, and slashing from nonmagical weapons
Condition Immunities charmed, exhaustion, frightened, paralyzed, poisoned
Senses truesight 120 ft., passive Perception 19
Languages Deep Speech, Undercommon, telepathy 120 ft.
Challenge 22 (41,000 XP)
Legendary Resistance (3/Day). If the lich fails a saving throw, it can choose to succeed instead.
Rejuvenation. If it has a phylactery, a destroyed lich gains a new body in 1d10 days, regaining all its hit points and becoming active again. The new body appears within 5 feet of the phylactery.
Spellcasting. The lich is an 18th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 20, +12 to hit with spell attacks). The lich has the following wizard spells prepared:
  Cantrips (at will): mage hand, prestidigitation, ray of frost
  1st level (4 slots): detect magic, magic missile, shield, thunderwave
  2nd level (3 slots): detect thoughts, invisibility, Melf's acid arrow, mirror image
  3rd level (3 slots): animate dead, counterspell, dispel magic, fireball
  4th level (3 slots): blight, dimension door
  5th level (3 slots): cloudkill, scrying
  6th level (1 slot): disintegrate, globe of invulnerability
  7th level (1 slot): finger of death, plane shift
  8th level (1 slot): dominate monster, power word stun
  9th level (1 slot): power word kill
Turn Resistance. The lich has advantage on saving throws against any effect that turns undead.
Magic Resistance. The lich has advantage on saving throws against spells and other magical effects.
Innate Spellcasting (Psionics). The lich's innate spellcasting ability is Intelligence (spell save DC 20). It can innately cast the following spells, requiring no components.
  At will: detect thoughts, levitate
  1/day each: dominate monster, plane shift (self only)
ACTIONS
Paralyzing Touch. Melee Spell Attack: +12 to hit, reach 5 ft., one creature. Hit: 10 (3d6) cold damage. The target must succeed on a DC 18 Constitution saving throw or be paralyzed for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Tentacles. Melee Weapon Attack: +12 to hit, reach 5 ft., one creature. Hit: 21 (3d10 + 5) psychic damage. If the target is Large or smaller, it is grappled (escape DC 15) and must succeed on a DC 20 Intelligence saving throw or be stunned until this grapple ends.
Extract Brain. Melee Weapon Attack: +12 to hit, reach 5 ft., one incapacitated humanoid grappled by the lich. Hit: 55 (10d10) piercing damage. If this damage reduces the target to 0 hit points, the lich kills the target by extracting and devouring its brain.
Mind Blast (Recharge 5-6). The lich magically emits psychic energy in a 60-foot cone. Each creature in that area must succeed on a DC 18 Intelligence saving throw or take 27 (5d8 + 5) psychic damage and be stunned for 1 minute. A creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
LEGENDARY ACTIONS
INTRO: The lich can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The lich regains spent legendary actions at the start of its turn.
Tentacles. The lich makes one attack with its tentacles.
Extract Brain (Costs 2 Actions). The lich uses Extract Brain.
Mind Blast (Costs 3 Actions). The lich recharges its Mind Blast and uses it.
Cast Spell (Costs 1-3 Actions). The lich uses a spell slot to cast a 1st-, 2nd-, or 3rd-level spell that it has prepared. Doing so costs 1 legendary action per level of the spell.
=== Elder Brain | 175
Large aberration, lawful evil
Armor Class 10
Hit Points 210 (20d10 + 100)
Speed 5 ft., swim 10 ft.
STR 15 (+2) DEX 10 (+0) CON 20 (+5) INT 21 (+5) WIS 19 (+4) CHA 24 (+7)
Saving Throws Int +10, Wis +9, Cha +12
Skills Arcana +10, Deception +12, Insight +14, Intimidation +12, Persuasion +12
Senses blindsight 120 ft., passive Perception 14
Languages understands Common, Deep Speech, and Undercommon but can't speak, telepathy 5 miles
Challenge 14 (11,500 XP)
Creature Sense. The elder brain is aware of the presence of creatures within 5 miles of it that have an Intelligence score of 4 or higher. It knows the distance and direction to each creature, as well as each one's Intelligence score, but can't sense anything else about it. A creature protected by a mind blank spell, a nondetection spell, or similar magic can't be perceived in this manner.
Innate Spellcasting (Psionics). The elder brain's innate spellcasting ability is Intelligence (spell save DC 18). It can innately cast the following spells, requiring no components:
  At will: detect thoughts, levitate
  1/day each: dominate monster, plane shift (self only)
Legendary Resistance (3/Day). If the elder brain fails a saving throw, it can choose to succeed instead.
Magic Resistance. The elder brain has advantage on saving throws against spells and other magical effects.
Telepathic Hub. The elder brain can use its telepathy to initiate and maintain telepathic conversations with up to ten creatures at a time. The elder brain can let those creatures telepathically hear each other while connected in this way.
ACTIONS
Tentacle. Melee Weapon Attack: +7 to hit, reach 30 ft., one target. Hit: 20 (4d8 + 2) bludgeoning damage. If the target is a Huge or smaller creature, it is grappled (escape DC 15) and takes 9 (1d8 + 5) psychic damage at the start of each of its turns until the grapple ends. The elder brain can have up to four targets grappled at a time.
Mind Blast (Recharge 5-6). The elder brain magically emits psychic energy. Creatures of the elder brain's choice within 60 feet of it must succeed on a DC 18 Intelligence saving throw or take 32 (5d10 + 5) psychic damage and be stunned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Psychic Link. The elder brain targets one incapacitated creature it can perceive with its Creature Sense trait and establishes a psychic link with that creature. Until the psychic link ends, the elder brain can perceive everything the target senses. The target becomes aware that something is linked to its mind once it is no longer incapacitated, and the elder brain can terminate the link at any time (no action required). The target can use an action on its turn to attempt to break the psychic link, doing so with a successful DC 18 Charisma saving throw. On a successful save, the target takes 10 (3d6) psychic damage. The psychic link also ends if the target and the elder brain are more than 5 miles apart, with no consequences to the target. The elder brain can form psychic links with up to ten creatures at a time.
Sense Thoughts. The elder brain targets a creature with which it has a psychic link. The elder brain gains insight into the target's reasoning, its emotional state, and thoughts that loom large in its mind (including things the target worries about, loves, or hates). The elder brain can also make a Charisma (Deception) check with advantage to deceive the target's mind into thinking it believes one idea or feels a particular emotion. The target contests this attempt with a Wisdom (Insight) check. If the elder brain succeeds, the mind believes the deception for 1 hour or until evidence of the lie is presented to the target.
LEGENDARY ACTIONS
INTRO: The elder brain can take 3 legendary actions, choosing from the options below. It can take only one legendary action at a time and only at the end of another creature's turn. The elder brain regains spent legendary actions at the start of its turn.
Tentacle. The elder brain makes a tentacle attack.
Break Concentration. The elder brain targets a creature within 120 feet of it with which it has a psychic link. The elder brain breaks the creature's concentration on a spell it has cast. The creature also takes 1d4 psychic damage per level of the spell.
Psychic Pulse. The elder brain targets a creature within 120 feet of it with which it has a psychic link. Enemies of the elder brain within 10 feet of that creature take 10 (3d6) psychic damage.
Sever Psychic Link. The elder brain targets a creature within 120 feet of it with which it has a psychic link. The elder brain ends the link, causing the creature to have disadvantage on all ability checks, attack rolls, and saving throws until the end of the creature's next turn.
LAIR ACTIONS
INTRO: When fighting inside its lair, an elder brain can use lair actions. On initiative count 20 (losing initiative ties), an elder brain can take one lair action to cause one of the following effects; the elder brain can't use the same lair action two rounds in a row.
Wall of Force. The elder brain casts wall of force.
Flash of Inspiration. The elder brain targets one friendly creature it can sense within 120 feet of it. The target has a flash of inspiration and gains advantage on one attack roll, ability check, or saving throw it makes before the end of its next turn. If the target doesn't or can't use this benefit in that time, the inspiration is lost.
Anchoring Will. The elder brain targets one creature it can sense within 120 feet of it and anchors it by sheer force of will. The target must succeed on a DC 18 Charisma saving throw or be unable to leave its current space. It can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
REGIONAL EFFECTS
Paranoia. Creatures within 5 miles of an elder brain feel as if they are being followed, even when they are not.
Eavesdropping. The elder brain can overhear any telepathic conversation happening within 5 miles of it. The creature that initiated the telepathic conversation makes a DC 18 Wisdom (Insight) check when telepathic contact is first established. If the check succeeds, the creature is aware that something is eavesdropping on the conversation. The nature of the eavesdropper isn't revealed, and the elder brain can't participate in the telepathic conversation unless it has formed a psychic link with the creature that initiated it.
Whispers. Any creature with which the elder brain has formed a psychic link hears faint, incomprehensible whispers in the deepest recesses of its mind. This psychic detritus consists of the elder brain's stray thoughts commingled with those of other creatures to which it is linked.
Effects End. If the elder brain dies, these effects immediately end.

=== Ulitharid | 176
Large aberration, lawful evil
Armor Class 15 (breastplate)
Hit Points 127 (17d10 + 34)
Speed 30 ft.
STR 15 (+2) DEX 12 (+1) CON 15 (+2) INT 21 (+5) WIS 19 (+4) CHA 21 (+5)
Saving Throws Int +9, Wis +8, Cha +9
Skills Arcana +9, Insight +8, Perception +8, Stealth +5
Senses darkvision 120 ft., passive Perception 18
Languages Deep Speech, Undercommon, telepathy 2 miles
Challenge 9 (5,000 XP)
Creature Sense. The ulitharid is aware of the presence of creatures within 2 miles of it that have an Intelligence score of 4 or higher. It knows the distance and direction to each creature, as well as each creature's Intelligence score, but can't sense anything else about it. A creature protected by a mind blank spell, a nondetection spell, or similar magic can't be perceived in this manner.
Magic Resistance. The ulitharid has advantage on saving throws against spells and other magical effects.
Psionic Hub. If an elder brain establishes a psychic link with the ulitharid, the elder brain can form a psychic link with any other creature the ulitharid can detect using its Creature Sense. Any such link ends if the creature falls outside the telepathy ranges of both the ulitharid and the elder brain. The ulitharid can maintain its psychic link with the elder brain regardless of the distance between them, so long as they are both on the same plane of existence. If the ulitharid is more than 5 miles away from the elder brain, it can end the psychic link at any time (no action required).
Innate Spellcasting (Psionics). The ulitharid's innate spellcasting ability is Intelligence (spell save DC 17). It can innately cast the following spells, requiring no components:
  At will: detect thoughts, levitate
  1/day each: confusion, dominate monster, eyebite, feeblemind, mass suggestion, plane shift (self only), project image, scrying, telekinesis
ACTIONS
Tentacles. Melee Weapon Attack: +9 to hit, reach 10 ft., one creature. Hit: 27 (4d10 + 5) psychic damage. If the target is Large or smaller, it is grappled (escape DC 14) and must succeed on a DC 17 Intelligence saving throw or be stunned until this grapple ends.
Extract Brain. Melee Weapon Attack: +9 to hit, reach 5 ft., one incapacitated humanoid grappled by the ulitharid. Hit: 55 (10d10) piercing damage. If this damage reduces the target to 0 hit points, the ulitharid kills the target by extracting and devouring its brain.
Mind Blast (Recharge 5-6). The ulitharid magically emits psychic energy in a 60-foot cone. Each creature in that area must succeed on a DC 17 Intelligence saving throw or take 31 (4d12 + 5) psychic damage and be stunned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Mindwitness | 177
Large aberration, lawful evil
Armor Class 15 (natural armor)
Hit Points 75 (10d10 + 20)
Speed 0 ft., fly 20 ft. (hover)
STR 10 (+0) DEX 14 (+2) CON 14 (+2) INT 15 (+2) WIS 15 (+2) CHA 10 (+0)
Saving Throws Int +5, Wis +5
Skills Perception +8
Condition Immunities prone
Senses darkvision 120 ft., passive Perception 18
Languages Deep Speech, Undercommon, telepathy 600 ft.
Challenge 5 (1,800 XP)
Telepathic Hub. When the mindwitness receives a telepathic message, it can telepathically share that message with up to seven other creatures within 600 feet of it that it can see.
ACTIONS
Multiattack. The mindwitness makes two attacks: one with its tentacles and one with its bite.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 16 (4d6 + 2) piercing damage.
Tentacles. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 20 (4d8 + 2) psychic damage. If the target is Large or smaller, it is grappled (escape DC 13) and must succeed on a DC 13 Intelligence saving throw or be stunned until this grapple ends.
Eye Rays. The mindwitness shoots three of the following magical eye rays at random (reroll duplicates), choosing one to three targets it can see within 120 feet of it:
  1. Aversion Ray. The targeted creature must make a DC 13 Charisma saving throw. On a failed save, the target has disadvantage on attack rolls for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
  2. Fear Ray. The targeted creature must succeed on a DC 13 Wisdom saving throw or be frightened for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
  3. Psychic Ray. The target must succeed on a DC 13 Intelligence saving throw or take 27 (6d8) psychic damage.
  4. Slowing Ray. The targeted creature must make a DC 13 Dexterity saving throw. On a failed save, the target's speed is halved for 1 minute. In addition, the creature can't take reactions, and it can take either an action or a bonus action on its turn but not both. The creature can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
  5. Stunning Ray. The targeted creature must succeed on a DC 13 Constitution saving throw or be stunned for 1 minute. The target can repeat the saving throw at the start of each of its turns, ending the effect on itself on a success.
  6. Telekinetic Ray. If the target is a creature, it must make a DC 13 Strength saving throw. On a failed save, the mindwitness moves it up to 30 feet in any direction, and it is restrained by the ray's telekinetic grip until the start of the mindwitness's next turn or until the mindwitness is incapacitated. If the target is an object weighing 300 pounds or less that isn't being worn or carried, it is telekinetically moved up to 30 feet in any direction. The mindwitness can also exert fine control on objects with this ray, such as manipulating a simple tool or opening a door or a container.

=== Morkoth | 179
Medium aberration, chaotic evil
Armor Class 17 (natural armor)
Hit Points 130 (20d8 + 40)
Speed 25 ft., swim 50 ft.
STR 14 (+2) DEX 14 (+2) CON 14 (+2) INT 20 (+5) WIS 15 (+2) CHA 13 (+1)
Saving Throws Dex +6, Int +9, Wis +6
Skills Arcana +9, History +9, Perception +10, Stealth +6
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Senses blindsight 30 ft., darkvision 120 ft., passive Perception 20
Languages telepathy 120 ft.
Challenge 11 (7,200 XP)
Amphibious. The morkoth can breathe air and water.
Spellcasting. The morkoth is an 11th-level spellcaster. Its spellcasting ability is Intelligence (save DC 17, +9 to hit with spell attacks). The morkoth has the following wizard spells prepared:
  Cantrips (at will): acid splash, mage hand, mending, ray of frost, shocking grasp
  1st level (4 slots): detect magic, identify, shield, witch bolt
  2nd level (3 slots): darkness, detect thoughts, shatter
  3rd level (3 slots): dispel magic, lightning bolt, sending
  4th level (3 slots): dimension door, Evard's black tentacles
  5th level (3 slots): geas, scrying
  6th level (1 slot): chain lightning
ACTIONS
Multiattack. The morkoth makes three attacks: two with its bite and one with its tentacles or three with its bite.
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 9 (2d6 + 2) slashing damage.
Tentacles. Melee Weapon Attack: +6 to hit, reach 15 ft., one target. Hit: 15 (3d8 + 2) bludgeoning damage, and the target is grappled (escape DC 14) if it is a Large or smaller creature. Until this grapple ends, the target is restrained and takes 15 (3d8 + 2) bludgeoning damage at the start of each of the morkoth's turns, and the morkoth can't use its tentacles on another target.
Hypnosis. The morkoth projects a 30-foot cone of magical energy. Each creature in that area must make a DC 17 Wisdom saving throw. On a failed save, the creature is charmed by the morkoth for 1 minute. While charmed in this way, the target tries to get as close to the morkoth as possible, using its actions to Dash until it is within 5 feet of the morkoth. A charmed target can repeat the saving throw at the end of each of its turns and whenever it takes damage, ending the effect on itself on a success. If a creature's saving throw is successful or the effect ends for it, the creature has advantage on saving throws against the morkoth's Hypnosis for 24 hours.
REACTIONS
Spell Reflection. If the morkoth makes a successful saving throw against a spell, or a spell attack misses it, the morkoth can choose another creature (including the spellcaster) it can see within 120 feet of it. The spell targets the chosen creature instead of the morkoth. If the spell forced a saving throw, the chosen creature makes its own save. If the spell was an attack, the attack roll is rerolled against the chosen creature.
LAIR ACTIONS
INTRO: On initiative count 20 (losing initiative ties), the morkoth takes a lair action to cause one of the effects described below.
Remote Hypnosis. The morkoth uses its Hypnosis action, originating at a point within 120 feet of itself. It doesn't need to see the effect's point of origin.
Lair Magic. The morkoth casts darkness, dispel magic, or misty step, using Intelligence as its spellcasting ability and without expending a spell slot.
REGIONAL EFFECTS
Island Awareness. The morkoth is aware of any new arrival, whether an object or a creature, on its island or in its sanctum. As an action, the morkoth can locate any one creature or object on the island. Visitors to the island feel as though they are being watched, even when they aren't.
Misplaced Possessions. Each time a creature that has been on the island for less than a year finishes a short or long rest, it must make a DC 10 Intelligence (Investigation) check. On a failure, the creature has misplaced one possession (chosen by the player, if the creature is that player's character). The possession remains nearby but concealed for a short time, so it can be recovered with a successful DC 15 Wisdom (Perception) check. An object that is misplaced but not recovered ends up in the morkoth's lair 1 hour later. If the creature later goes to the morkoth's lair, its lost possessions stand out in its perception and are easily recovered.
Luring Entrances. Entrances to the morkoth's lair have an enchantment that the morkoth can activate or suppress at any time while it's in its lair and not incapacitated. Any creature within 30 feet of such an entrance and able to see it must make a DC 15 Wisdom saving throw. On a failed save, the creature feels an intense urge to use its movement on each of its turns to enter the lair and to move toward the morkoth's location (the target doesn't realize it's heading toward a creature). The target moves toward the morkoth by the most direct route. As soon as it can see the morkoth, the target can repeat the saving throw, ending the effect on itself on a success. It can also repeat the saving throw at the end of each of its turns and every time it takes damage.
Water Control. With a thought (no action required), the morkoth can initiate a change in the water within its lair that takes effect 1 minute later. The water can be as breathable and clear as air, or it can be normal water (ranging in clarity from murky to clear).
Effects End. If the morkoth dies, these regional effects end immediately.
=== Neogi Hatchling | 180
Tiny aberration, lawful evil
Armor Class 11
Hit Points 7 (3d4)
Speed 20 ft., climb 20 ft.
STR 3 (-4) DEX 13 (+1) CON 10 (+0) INT 6 (-2) WIS 10 (+0) CHA 9 (-1)
Senses darkvision 60 ft., passive Perception 10
Languages -
Challenge 1/8 (25 XP)
Mental Fortitude. The hatchling has advantage on saving throws against being charmed or frightened, and magic can't put the hatchling to sleep.
Spider Climb. The hatchling can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d4 + 1) piercing damage plus 7 (2d6) poison damage, and the target must succeed on a DC 10 Constitution saving throw or become poisoned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Neogi | 181
Small aberration, lawful evil
Armor Class 15 (natural armor)
Hit Points 33 (6d6 + 12)
Speed 30 ft., climb 30 ft.
STR 6 (-2) DEX 16 (+3) CON 14 (+2) INT 13 (+1) WIS 12 (+1) CHA 15 (+2)
Skills Intimidation +4, Perception +3
Senses darkvision 60 ft., passive Perception 13
Languages Common, Deep Speech, Undercommon
Challenge 3 (700 XP)
Mental Fortitude. The neogi has advantage on saving throws against being charmed or frightened, and magic can't put the neogi to sleep.
Spider Climb. The neogi can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Multiattack. The neogi makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 14 (4d6) poison damage, and the target must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Claws. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (2d4 + 3) slashing damage.
Enslave (Recharges after a Short or Long Rest). The neogi targets one creature it can see within 30 feet of it. The target must succeed on a DC 14 Wisdom saving throw or be magically charmed by the neogi for 1 day, or until the neogi dies or is more than 1 mile from the target. The charmed target obeys the neogi's commands and can't take reactions, and the neogi and the target can communicate telepathically with each other at a distance of up to 1 mile. Whenever the charmed target takes damage, it can repeat the saving throw, ending the effect on itself on a success.
=== Neogi Master | 181
Medium aberration, lawful evil
Armor Class 15 (natural armor)
Hit Points 71 (13d6 + 26)
Speed 30 ft., climb 30 ft.
STR 6 (-2) DEX 16 (+3) CON 14 (+2) INT 16 (+3) WIS 12 (+1) CHA 18 (+4)
Saving Throws Wis +3
Skills Arcana +5, Deception +6, Intimidation +6, Perception +3, Persuasion +6
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 13
Languages Common, Deep Speech, Undercommon, telepathy 30 ft.
Challenge 4 (1,100 XP)
Mental Fortitude. The neogi has advantage on saving throws against being charmed or frightened, and magic can't put the neogi to sleep.
Spellcasting. The neogi is a 7th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spe(ls:
  Cantrips (at will): eldritch blast (range 300 ft., +4 bonus to each damage roll), guidance, mage hand, minor illusion, prestidigitation, vicious mockery
  1st-4th level (2 4th-level slots): arms of Hadar, counterspell, dimension door, fear, hold person, hunger of Hadar, invisibility, unseen servant
Spider Climb. The neogi can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Multiattack. The neogi makes two attacks: one with its bite and one with its claws.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) piercing damage plus 14 (4d6) poison damage, and the target must succeed on a DC 12 Constitution saving throw or become poisoned for 1 minute. A target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Claws. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (2d4 + 3) piercing damage.
Enslave (Recharges after a Short or Long Rest). The neogi targets one creature it can see within 30 feet of it. The target must succeed on a DC 14 Wisdom saving throw or be magically charmed by the neogi for 1 day, or until the neogi dies or is more than 1 mile from the target. The charmed target obeys the neogi's commands and can't take reactions, and the neogi and the target can communicate telepathically with each other at a distance of up to 1 mile. Whenever the charmed target takes damage, it can repeat the saving throw, ending the effect on itself on a success.
=== Neothelid | 182
Gargantuan aberration, chaotic evil
Armor Class 16 (natural armor)
Hit Points 325 (21d20 + 105)
Speed 30 ft.
STR 27 (+8) DEX 7 (-2) CON 21 (+5) INT 3 (-4) WIS 16 (+3) CHA 12 (+1)
Saving Throws Int +1, Wis +8, Cha +6
Senses blindsight 120 ft., passive Perception 13
Languages -
Challenge 13 (10,000 XP)
Creature Sense. The neothelid is aware of the presence of creatures within 1 mile of it that have an Intelligence score of 4 or higher. It knows the distance and direction to each creature, as well as each creature's Intelligence score, but can't sense anything else about it. A creature protected by a mind blank spell, a nondetection spell, or similar magic can't be perceived in this manner.
Innate Spellcasting (Psionics). The neothelid's innate spellcasting ability is Wisdom (spell save DC 16). It can innately cast the following spells, requiring no components:
  At will: levitate
  1/day each: confusion, feeblemind, telekinesis
Magic Resistance. The neothelid has advantage on saving throws against spells and other magical effects.
ACTIONS
Tentacles. Melee Weapon Attack: +13 to hit, reach 15 ft., one target. Hit: 21 (3d8 + 8) bludgeoning damage plus 13 (3d8) psychic damage. If the target is a Large or smaller creature, it must succeed on a DC 18 Strength saving throw or be swallowed by the neothelid. A swallowed creature is blinded and restrained, it has total cover against attacks and other effects outside the neothelid, and it takes 35 (10d6) acid damage at the start of each of the neothelid's turns. If the neothelid takes 30 damage or more on a single turn from a creature inside it, the neothelid must succeed on a DC 18 Constitution saving throw at the end of that turn or regurgitate all swallowed creatures, which fall prone in a space within 10 feet of the neothelid. If the neothelid dies, a swallowed creature is no longer restrained by it and can escape from the corpse by using 20 feet of movement, exiting prone.
Acid Breath (Recharge 5-6). The neothelid exhales acid in a 60foot cone. Each creature in that area must make a DC 18 Dexterity saving throw, taking 35 (10d6) acid damage on a failed save, or half as much damage on a successful one.
=== Nilbog | 183
Small humanoid (goblinoid), chaotic evil
Armor Class 13 (leather armor)
Hit Points 7 (2d6)
Speed 30 ft.
STR 8 (-1) DEX 14 (+2) CON 10 (+0) INT 10 (+0) WIS 8 (-1) CHA 15 (+2)
Skills Stealth +6
Senses darkvision 60 ft., passive Perception 9
Languages Common, Goblin
Challenge 1 (200 XP)
Innate Spellcasting. The nilbog's innate spellcasting ability is Charisma (spell save DC 12). It can innately cast the following spells, requiring no material components:
  At will: mage hand, Tasha's hideous laughter, vicious mockery
  1/day: confusion
Nilbogism. Any creature that attempts to damage the nilbog must first succeed on a DC 12 Charisma saving throw or be charmed until the end of the creature's next turn. A creature charmed in this way must use its action praising the nilbog. The nilbog can't regain hit points, including through magical healing, except through its Reversal of Fortune reaction.
Nimble Escape. The nilbog can take the Disengage or Hide action as a bonus action on each of its turns.
ACTIONS
Fool's Scepter. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
REACTIONS
Reversal of Fortune. In response to another creature dealing damage to the nilbog, the nilbog reduces the damage to 0 and regains 1d6 hit points.

=== Orc Blade of Ilneval | 184
Medium humanoid (orc), chaotic evil
Armor Class 18 (chain mail, shield)
Hit Points 60 (8d8 + 24)
Speed 30 ft.
STR 17 (+3) DEX 11 (+0) CON 17 (+3) INT 10 (+0) WIS 12 (+1) CHA 14 (+2)
Saving Throws Wis +3
Skills Perception +3, Insight +3, Intimidation +4
Senses darkvision 60 ft., passive Perception 13
Languages Common, Orc
Challenge 4 (1,100 XP)
Aggressive. As a bonus action, the orc can move up to its speed toward a hostile creature that it can see.
Foe Smiter of Ilneval. The orc deals an extra die of damage when it hits with a longsword attack (included in the attack).
ACTIONS
Multiattack. The orc makes two melee attacks with its longsword or two ranged attacks with its javelins. If Ilneval's Command is available to use, the orc can use it after these attacks.
Longsword. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 12 (2d8 + 3) slashing damage, or 14 (2d10 + 3) slashing damage when used with two hands.
Javelin. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 30/120 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
Ilneval's Command (Recharge 4-6). Up to three allied orcs within 120 feet of this orc that can hear it can use their reactions to each make one weapon attack.
=== Orc Claw of Luthic | 184
Medium humanoid (orc), chaotic evil
Armor Class 14 (hide armor)
Hit Points 45 (6d8 + 18)
Speed 30 ft.
STR 14 (+2) DEX 15 (+2) CON 16 (+3) INT 10 (+0) WIS 15 (+2) CHA 11 (+0)
Skills Intimidation +2, Medicine +4, Survival +4
Senses darkvision 60 ft., passive Perception 12
Languages Common, Orc
Challenge 2 (450 XP)
Aggressive. As a bonus action, the orc can move up to its speed toward a hostile creature that it can see.
Spellcasting. The orc is a 5th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). The orc has the following cleric spells prepared:
  Cantrips (at will): guidance, mending, resistance, thaumaturgy
  1st level (4 slots): bane, cure wounds, guiding bolt
  2nd level (3 slots): augury, warding bond
  3rd level (2 slots): bestow curse, create food and water
ACTIONS
Multiattack. The orc makes two claw attacks, or four claw attacks if it has fewer than half of its hit points remaining.
Claw. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) slashing damage.
=== Orc Hand of Yurtrus | 185
Medium humanoid (orc), chaotic evil
Armor Class 12 (hide armor)
Hit Points 30 (4d8 + 12)
Speed 30 ft.
STR 12 (+1) DEX 11 (+0) CON 16 (+3) INT 11 (+0) WIS 14 (+2) CHA 9 (-1)
Skills Arcana +2, Intimidation +1, Medicine +4, Religion +2
Senses darkvision 60 ft., passive Perception 12
Languages understands Common and Orc but can't speak
Challenge 2 (450 XP)
Aggressive. As a bonus action, the orc can move up to its speed toward a hostile creature that it can see.
Spellcasting. The orc is a 4th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 12, +4 to hit with spell attacks). It requires no verbal components to cast its spells. The orc has the following cleric spells prepared:
  Cantrips (at will): guidance, mending, resistance, thaumaturgy
  1st level (4 slots): bane, detect magic, inflict wounds, protection from evil and good
  2nd level (3 slots): blindness/deafness, silence
ACTIONS
Touch of the White Hand. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 9 (2d8) necrotic damage.
=== Orc Nurtured One of Yurtrus | 185
Medium humanoid (orc), chaotic evil
Armor Class 9
Hit Points 30 (4d8 + 12)
Speed 30 ft.
STR 15 (+2) DEX 8 (-1) CON 16 (+3) INT 7 (-2) WIS 11 (+0) CHA 7 (-2)
Senses darkvision 60 ft., passive Perception 10
Languages Common, Orc
Challenge 1/2 (100 XP)
Aggressive. As a bonus action, the orc can move up to its speed toward a hostile creature that it can see.
Corrupted Carrier. When the orc is reduced to 0 hit points, it explodes, and any creature within 10 feet of it must make a DC 13 Constitution saving throw. On a failed save, the creature takes 14 (4d6) poison damage and becomes poisoned. On a success, the creature takes half as much damage and isn't poisoned. A creature poisoned by this effect can repeat the save at the end of each of its turn, ending the effect on itself on a success. While poisoned by this effect, a creature can't regain hit points.
Nurtured One of Yurtrus. The orc has advantage on saving throws against poison and disease.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) slashing damage plus 2 (1d4) necrotic damage.
Corrupted Vengeance. The orc reduces itself to 0 hit points, triggering its Corrupted Carrier trait.
=== Orc Red Fang of Shargaas | 186
Medium humanoid (orc), chaotic evil
Armor Class 15 (studded leather)
Hit Points 52 (8d8 + 16)
Speed 30 ft.
STR 11 (+0) DEX 16 (+3) CON 15 (+2) INT 9 (-1) WIS 11 (+0) CHA 9 (-1)
Skills Intimidation +1, Perception +2, Stealth +5
Senses darkvision 60 ft., passive Perception 12
Languages Common, Orc
Challenge 3 (700 XP)
Cunning Action. On each of its turns, the orc can use a bonus action to take the Dash, Disengage, or Hide action.
Hand of Shargaas. The orc deals an 2 extra dice of damage when it hits a target with a weapon attack (included in its attacks).
Shargaas's Sight. Magical darkness doesn't impede the orc's darkvision.
Slayer. In the first round of a combat, the orc has advantage on attack rolls against any creature that hasn't taken a turn yet. If the orc hits a creature that round who was surprised, the hit is automatically a critical hit.
ACTIONS
Multiattack. The orc makes two scimitar or dart attacks.
Scimitar. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 13 (3d6 + 3) slashing damage.
Dart. Ranged Weapon Attack: +5 to hit, range 20/60 ft., one target. Hit: 10 (3d4 + 3) piercing damage.
Veil of Shargaas (Recharges after a Short or Long Rest). The orc casts darkness without any components. Wisdom is its spellcasting ability.
=== Tanarukk | 187
Medium fiend (demon, orc), chaotic evil
Armor Class 14 (natural armor)
Hit Points 95 (10d8 + 50)
Speed 30 ft.
STR 18 (+4) DEX 13 (+1) CON 20 (+5) INT 9 (-1) WIS 9 (-1) CHA 9 (-1)
Skills Intimidation +2, Perception +2
Damage Resistances fire, poison
Senses darkvision 60 ft., passive Perception 12
Languages Abyssal, Common, Orc
Challenge 5 (1,800 XP)
Aggressive. As a bonus action, the tanarukk can move up to its speed toward a hostile creature that it can see.
Magic Resistance. The tanarukk has advantage on saving throws against spells and other magical effects.
ACTIONS
Multiattack. The tanarukk makes two attacks: one with its bite and one with its greatsword.
Bite. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
Greatsword. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) slashing damage.
REACTIONS
Unbridled Fury. In response to being hit by a melee attack, the tanarukk can make one melee weapon attack with advantage against the attacker.
=== Quickling | 188
Tiny fey, chaotic evil
Armor Class 16
Hit Points 10 (3d4 + 3)
Speed 120 ft.
STR 4 (-3) DEX 23 (+6) CON 13 (+1) INT 10 (+0) WIS 12 (+1) CHA 7 (-2)
Skills Acrobatics +8, Sleight of Hand +8, Stealth +8, Perception +5
Senses darkvision 60 ft., passive Perception 15
Languages Common, Sylvan
Challenge 1 (200 XP)
Blurred Movement. Attack rolls against the quickling have disadvantage unless the quickling is incapacitated or restrained.
Evasion. If the quickling is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, it instead takes no damage if it succeeds on the saving throw, and only half damage if it fails.
ACTIONS
Multiattack. The quickling makes three dagger attacks.
Dagger. Melee or Ranged Weapon Attack: +8 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 8 (1d4 + 6) piercing damage.
=== Redcap | 189
Small fey, chaotic evil
Armor Class 13 (natural armor)
Hit Points 45 (6d6 + 24)
Speed 25 ft.
STR 18 (+4) DEX 13 (+1) CON 18 (+4) INT 10 (+0) WIS 12 (+1) CHA 9 (-1)
Skills Athletics +6, Perception +3
Senses darkvision 60 ft., passive Perception 13
Languages Common, Sylvan
Challenge 3 (700 XP)
Iron Boots. While moving, the redcap has disadvantage on Dexterity (Stealth) checks.
Outsize Strength. While grappling, the redcap is considered to be Medium. Also, wielding a heavy weapon doesn't impose disadvantage on its attack rolls.
ACTIONS
Multiattack. The redcap makes three attacks with its wicked sickle.
Wicked Sickle. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 9 (2d4 + 4) slashing damage.
Ironbound Pursuit. The redcap moves up to its speed to a creature it can see and kicks with its iron boots. The target must succeed on a DC 14 Dexterity saving throw or take 20 (3d10 + 4) bludgeoning damage and be knocked prone.
=== Sea Spawn | 190
Medium humanoid, neutral evil
Armor Class 11 (natural armor)
Hit Points 32 (5d8 + 10)
Speed 20 ft., swim 30 ft.
STR 15 (+2) DEX 8 (-1) CON 15 (+2) INT 6 (-2) WIS 10 (+0) CHA 8 (-1)
Senses darkvision 120 ft., passive Perception 10
Languages understands Aquan and Common but can't speak
Challenge 1 (200 XP)
Limited Amphibiousness. The sea spawn can breathe air and water, but needs to be submerged in the sea at least once a day for 1 minute to avoid suffocating.
ACTIONS
Multiattack. The sea spawn makes three attacks: two unarmed strikes and one with its Piscine Anatomy.
Unarmed Strike. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
Piscine Anatomy. The sea spawn has one or more of the following attack options, provided it has the appropriate anatomy:
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
Poison Quills. Melee Weapon Attack: +5 to hit, reach 5 ft., one creature. Hit: 3 (1d6) poison damage, and the target must succeed on a DC 12 Constitution saving throw or be poisoned for 1 minute. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
Tentacle. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage, and the target is grappled (escape DC 12) if it is a Medium or smaller creature. Until this grapple ends, the sea spawn can't use this tentacle on another target.

=== Shadow Mastiff | 191
Medium monstrosity, neutral evil
Armor Class 12
Hit Points 33 (6d8 + 6)
Speed 40 ft.
STR 16 (+3) DEX 14 (+2) CON 13 (+1) INT 5 (-3) WIS 12 (+1) CHA 5 (-3)
Skills Perception +3, Stealth +6
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks while in dim light or darkness
Senses darkvision 60 ft., passive Perception 13
Languages -
Challenge 2 (450 XP)
Ethereal Awareness. The shadow mastiff can see ethereal creatures and objects.
Keen Hearing and Smell. The shadow mastiff has advantage on Wisdom (Perception) checks that rely on hearing or smell.
Shadow Blend. While in dim light or darkness, the shadow mastiff can use a bonus action to become invisible, along with anything it is wearing or carrying. The invisibility lasts until the shadow mastiff uses a bonus action to end it or until the shadow mastiff attacks, is in bright light, or is incapacitated.
Sunlight Weakness. While in bright light created by sunlight, the shadow mastiff has disadvantage on attack rolls, ability checks, and saving throws.
ACTIONS
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) piercing damage. If the target is a creature, it must succeed on a DC 13 Strength saving throw or be knocked prone.
=== Slithering Tracker | 192
Medium ooze, chaotic evil
Armor Class 14
Hit Points 32 (5d8 + 10)
Speed 30 ft., climb 30 ft., swim 30 ft.
STR 16 (+3) DEX 19 (+4) CON 15 (+2) INT 10 (+0) WIS 14 (+2) CHA 11 (+0)
Skills Stealth +8
Damage Vulnerabilities cold, fire
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Condition Immunities blinded, deafened, exhaustion, grappled, paralyzed, petrified, prone, restrained, unconscious
Senses blindsight 120 ft., passive Perception 12
Languages understands languages it knew in its previous form but can't speak
Challenge 3 (700 XP)
Ambusher. In the first round of a combat, the slithering tracker has advantage on attack rolls against any creature it surprised.
Damage Transfer. While grappling a creature, the slithering tracker takes only half the damage dealt to it, and the creature it is grappling takes the other half.
False Appearance. While the slithering tracker remains motionless, it is indistinguishable from a puddle, unless an observer succeeds on a DC 18 Intelligence (Investigation) check.
Keen Tracker. The slithering tracker has advantage on Wisdom checks to track prey.
Liquid Form. The slithering tracker can enter an enemy's space and stop there. It can also move through a space as narrow as 1 inch wide without squeezing.
Spider Climb. The slithering tracker can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
Watery Stealth. While underwater, the slithering tracker has advantage on Dexterity (Stealth) checks made to hide, and it can take the Hide action as a bonus action.
ACTIONS
Slam. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 8 (1d10 + 3) bludgeoning damage.
Life Leech. One Large or smaller creature that the slithering tracker can see within 5 feet of it must succeed on a DC 13 Dexterity saving throw or be grappled (escape DC 13). Until this grapple ends, the target is restrained and unable to breathe unless it can breathe water. In addition, the grappled target takes 16 (3d10) necrotic damage at the start of each of its turns. The slithering tracker can grapple only one target at a time.
=== Spawn of Kyuss | 193
Medium undead, chaotic evil
Armor Class 10
Hit Points 76 (9d8 + 36)
Speed 30 ft.
STR 16 (+3) DEX 11 (+0) CON 18 (+4) INT 5 (-3) WIS 7 (-2) CHA 3 (-4)
Saving Throws Wis +1
Damage Immunities poison
Condition Immunities exhaustion, poisoned
Senses darkvision 60 ft., passive Perception 8
Languages understands the languages it knew in life but can't speak
Challenge 5 (1,800 XP)
Regeneration. The spawn of Kyuss regains 10 hit points at the start of its turn if it has at least 1 hit point and isn't in sunlight or a body of running water. If the spawn takes acid, fire, or radiant damage, this trait doesn't function at the start of the spawn's next turn. The spawn is destroyed only if it starts its turn with 0 hit points and doesn't regenerate.
Worms. If the spawn of Kyuss is targeted by an effect that cures disease or removes a curse, all the worms infesting it wither away, and it loses its Burrowing Worm action.
ACTIONS
Multiattack. The spawn of Kyuss makes two attacks with its claws and uses Burrowing Worm.
Burrowing Worm. A worm launches from the spawn of Kyuss at one humanoid that the spawn can see within 10 feet of it. The worm latches onto the target's skin unless the target succeeds on a DC 11 Dexterity saving throw. The worm is a Tiny undead with AC 6, 1 hit point, a 2 (-4) in every ability score, and a speed of 1 foot. While on the target's skin, the worm can be killed by normal means or scraped off using an action (the spawn can use this action to launch a scraped-off worm at a humanoid it can see within 10 feet of the worm). Otherwise, the worm burrows under the target's skin at the end of the target's next turn, dealing 1 piercing damage to it. At the end of each of its turns thereafter, the target takes 7 (2d6) necrotic damage per worm infesting it (maximum of 10d6). A worm-infested target dies if it drops to 0 hit points, then rises 10 minutes later as a spawn of Kyuss. If a worm-infested creature is targeted by an effect that cures disease or removes a curse, all the worms infesting it wither away.
Claw. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage plus 7 (2d6) necrotic damage.
=== Tlincalli | 194
Large monstrosity, neutral evil
Armor Class 15 (natural armor)
Hit Points 85 (10d10 + 30)
Speed 40 ft.
STR 16 (+3) DEX 13 (+1) CON 16 (+3) INT 8 (-1) WIS 12 (+1) CHA 8 (-1)
Skills Perception +4, Stealth +4, Survival +4
Senses darkvision 60 ft., passive Perception 13
Languages Tlincalli
Challenge 5 (1,800 XP)
ACTIONS
Multiattack. The tlincalli makes two attacks: one with its longsword or spiked chain, and one with its sting.
Longsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) slashing damage, or 8 (1d10 + 3) slashing damage if used with two hands.
Spiked Chain. Melee Weapon Attack: +6 to hit, reach 10 ft., one target. Hit: 6 (1d6 + 3) piercing damage, and the target is grappled (escape DC 11) if it is a Large or smaller creature. Until this grapple ends, the target is restrained, and the tlincalli can't use the spiked chain against another target.
Sting. Melee Weapon Attack: +6 to hit, reach 5 ft., one creature. Hit: 6 (1d6 + 3) piercing damage plus 14 (4d6) poison damage, and the target must succeed on a DC 14 Constitution saving throw or be poisoned for 1 minute. If it fails the saving throw by 5 or more, the target is also paralyzed while poisoned. The target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Trapper | 195
Large monstrosity, unaligned
Armor Class 13 (natural armor)
Hit Points 85 (10d10 + 30)
Speed 10 ft., climb 10 ft.
STR 17 (+3) DEX 10 (+0) CON 17 (+3) INT 2 (-4) WIS 13 (+1) CHA 4 (-3)
Skills Stealth +2
Senses blindsight 30 ft., darkvision 60 ft., passive Perception 11
Languages -
Challenge 3 (700 XP)
False Appearance. While the trapper is attached to a ceiling, floor, or wall and remains motionless, it is almost indistinguishable from an ordinary section of ceiling, floor, or wall. A creature that can see it and succeeds on a DC 20 Intelligence (Investigation) or Intelligence (Nature) check can discern its presence.
Spider Climb. The trapper can climb difficult surfaces, including upside down on ceilings, without needing to make an ability check.
ACTIONS
Smother. One Large or smaller creature within 5 feet of the trapper must succeed on a DC 14 Dexterity saving throw or be grappled (escape DC 14). Until the grapple ends, the target takes 17 (4d6 + 3) bludgeoning damage plus 3 (1d6) acid damage at the start of each of its turns. While grappled in this way, the target is restrained, blinded, and at risk of suffocating. The trapper can smother only one creature at a time.

=== Vargouille | 196
Tiny fiend, chaotic evil
Armor Class 12
Hit Points 13 (3d4 + 6)
Speed 5 ft., fly 40 ft.
STR 6 (-2) DEX 14 (+2) CON 14 (+2) INT 4 (-3) WIS 7 (-2) CHA 2 (-4)
Damage Resistances cold, fire, lightning
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 8
Languages understands Abyssal, Infernal, and any languages it knew before becoming a vargouille but can't speak
Challenge 1 (200 XP)
ACTIONS
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage plus 10 (3d6) poison damage.
Kiss. The vargouille kisses one incapacitated humanoid within 5 feet of it. The target must succeed on a DC 12 Charisma saving throw or become cursed. The cursed target loses 1 point of Charisma after each hour, as its head takes on fiendish aspects. The curse doesn't advance while the target is in sunlight or the area of a daylight spell; don't count that time. When the cursed target's Charisma becomes 2, it dies, and its head tears from its body and becomes a new vargouille. Casting remove curse, greater restoration, or a similar spell on the target before the transformation is complete can end the curse. Doing so undoes the changes made to the target by the curse.
Stunning Shriek. The vargouille shrieks. Each humanoid and beast within 30 feet of the vargouille and able to hear it must succeed on a DC 12 Wisdom saving throw or be frightened until the end of the vargouille's next turn. While frightened in this way, a target is stunned. If a target's saving throw is successful or the effect ends for it, the target is immune to the Stunning Shriek of all vargouilles for 1 hour.

=== Vegepygmy | 197
Small plant, neutral
Armor Class 13 (natural armor)
Hit Points 9 (2d6 + 2)
Speed 30 ft.
STR 7 (-2) DEX 14 (+2) CON 13 (+1) INT 6 (-2) WIS 11 (+0) CHA 7 (-2)
Skills Perception +2, Stealth +4
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 12
Languages Vegepygmy
Challenge 1/4 (50 XP)
Plant Camouflage. The vegepygmy has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The vegepygmy regains 3 hit points at the start of its turn. lf ittakes cold, fire, or necrotic damage, this trait doesn't function at the start of the vegepygmy's next turn. The vegepygmy dies only if it starts its turn with 0 hit points and doesn't regenerate.
ACTIONS
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Sling. Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
=== Vegepygmy Chief | 198
Small plant, neutral
Armor Class 14 (natural armor)
Hit Points 33 (6d6 + 12)
Speed 30 ft.
STR 14 (+2) DEX 14 (+2) CON 14 (+2) INT 7 (-2) WIS 12 (+1) CHA 9 (-1)
Skills Perception +3, Stealth +4
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 13
Languages Vegepygmy
Challenge 2 (450 XP)
Plant Camouflage. The vegepygmy has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The vegepygmy regains 5 hit points at the start of its turn. If it takes cold, fire, or necrotic damage, this trait doesn't function at the start of the vegepygmy's next turn. The vegepygmy dies only if it starts its turn with 0 hit points and doesn't regenerate.
ACTIONS
Multiattack. The vegepygmy makes two attacks with its claws or two melee attacks with its spear.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Spear. Melee or Ranged Weapon Attack: +4 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 5 (1d6 + 2) piercing damage, or 6 (1d8 + 2) piercing damage if used with two hands to make a melee attack.
Spores (1/Day). A 15-foot-radius cloud of toxic spores extends out from the vegepygmy. The spores spread around corners. Each creature in that area that isn't a plant must succeed on a DC 12 Constitution saving throw or be poisoned. While poisoned in this way, a target takes 9 (2d8) poison damage at the start of each of its turns. A target can repeat the saving throw at the end of each of its hlrns, ending the effect on itself on a SlJccess.
=== Thorny | 198
Medium plant, neutral
Armor Class 14 (natural armor)
Hit Points 27 (5d8 + 5)
Speed 30 ft.
STR 13 (+1) DEX 12 (+1) CON 13 (+1) INT 2 (-4) WIS 10 (+0) CHA 6 (-2)
Skills Perception +4, Stealth +3
Damage Resistances lightning, piercing
Senses darkvision 60 ft., passive Perception 14
Languages -
Challenge 1 (200 XP)
Plant Camouflage. The thorny has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The thorny regains 5 hit points at the start of its turn. If it takes cold, fire, or necrotic damage, this trait doesn't function at the start of the thorny's next turn. The thorny dies only if it starts its turn with 0 hit points and doesn't regenerate.
Thorny Body. At the start of its turn, the thorny deals 2 (1d4) piercing damage to any creature grappling it.
ACTIONS
Bite. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 8 (2d6 + 1) piercing damage.

=== Wood Woad | 199
Medium plant, lawful neutral
Armor Class 18 (natural armor, shield)
Hit Points 75 (10d8 + 30)
Speed 30 ft., climb 30 ft.
STR 18 (+4) DEX 12 (+1) CON 16 (+3) INT 10 (+0) WIS 13 (+1) CHA 8 (-1)
Skills Athletics +7, Perception +4, Stealth +4
Damage Vulnerabilities fire
Damage Resistances bludgeoning, piercing
Condition Immunities charmed, frightened
Senses darkvision 60 ft., passive Perception 14
Languages Sylvan
Challenge 5 (1,800 XP)
Magic Club. In the wood woad's hand, its club is magical and deals 7 (3d4) extra damage (included in its attacks).
Plant Camouflage. The wood woad has advantage on Dexterity (Stealth) checks it makes in any terrain with ample obscuring plant life.
Regeneration. The wood woad regains 10 hit points at the start of its turn if it is in contact with the ground. If the wood woad takes fire damage, this trait doesn't function at the start of the wood woad's next turn. The wood woad dies only if it starts its turn with 0 hit points and doesn't regenerate.
Tree Stride. Once on each of its turns, the wood woad can use 10 feet of its movement to step magically into one living tree within 5 feet of it and emerge from a second living tree within 60 feet of it that it can see, appearing in an unoccupied space within 5 feet of the second tree. Both trees must be Large or bigger.
ACTIONS
Multiattack. The wood woad makes two attacks with its club.
Club. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 14 (4d4 + 4) bludgeoning damage.
=== Xvart | 201
Small humanoid (xvart), chaotic evil
Armor Class 13 (leather armor)
Hit Points 7 (2d6)
Speed 30 ft.
STR 8 (-1) DEX 14 (+2) CON 10 (+0) INT 8 (-1) WIS 7 (-2) CHA 7 (-2)
Skills Stealth +4
Senses darkvision 30 ft., passive Perception 8
Languages Abyssal
Challenge 1/8 (25 XP)
Low Cunning. The xvart can take the Disengage action as a bonus action on each of its turns.
Overbearing Pack. The xvart has advantage on Strength (Athletics) checks to shove a creature if at least one of the xvart's allies is within 5 feet of the target and the ally isn't incapacitated.
Raxivort's Tongue. The xvart can communicate with ordinary bats and rats, as well as giant bats and giant rats.
ACTIONS
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Sling. Ranged Weapon Attack: +4 to hit, range 30/120 ft., one target. Hit: 4 (1d4 + 2) bludgeoning damage.
=== Xvart Warlock of Raxivort | 201
Small humanoid (xvart), chaotic evil
Armor Class 12 (15 with mage armor)
Hit Points 22 (5d6 + 5)
Speed 30 ft.
STR 8 (-1) DEX 14 (+2) CON 12 (+1) INT 8 (-1) WIS 11 (+0) CHA 12 (+1)
Skills Stealth +3
Senses darkvision 30 ft., passive Perception 10
Languages Abyssal
Challenge 1 (200 XP)
Innate Spellcasting. The xvart's innate spellcasting ability is Charisma. It can innately cast the following spells, requiring no material components:
  At will: detect magic, mage armor (self only)
Spellcasting. The xvart is a 3rd-level spellcaster. Its spellcasting ability is Charisma (spell save DC 11, +3 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): eldritch blast, mage hand, minor illusion, poison spray, prestidigitation
  1st-2nd level (2 2nd-level slots): burning hands, expeditious retreat, invisibility, scorching ray
Low Cunning. The xvart can take the Disengage action as a bonus action on each of its turns.
Raxivort's Blessing. When the xvart reduces an enemy to 0 hit points, the xvart gains 4 temporary hit points.
Raxivort's Tongue. The xvart can communicate with ordinary bats and rats, as well as giant bats and giant rats.
ACTIONS
Scimitar. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.

=== Yeth Hound | 202
Large fey, neutral evil
Armor Class 14 (natural armor)
Hit Points 51 (6d10 + 18)
Speed 40 ft., fly 40 ft. (hover)
STR 18 (+4) DEX 17 (+3) CON 16 (+3) INT 5 (-3) WIS 12 (+1) CHA 7 (-2)
Damage Immunities bludgeoning, piercing, and slashing from nonmagical attacks not made with silvered weapons
Condition Immunities charmed, exhaustion, frightened
Senses darkvision 60 ft., passive Perception 11
Languages understands Common, Elvish, and Sylvan but can't speak
Challenge 4 (1,100 XP)
Keen Hearing and Smell. The yeth hound has advantage on Wisdom (Perception) checks that rely on hearing or smell.
Sunlight Banishment. If the yeth hound starts its turn in sunlight, it is transported to the Ethereal Plane. While sunlight shines on the spot from which it vanished, the hound must remain in the Deep Ethereal. After sunset, it returns to the Border Ethereal at the same spot, whereupon it typically sets out to find its pack or its master. The hound is visible on the Material Plane while it is in the Border Ethereal, and vice versa, but it can't affect or be affected by anything on the other plane. Once it is adjacent to its master or a pack mate that is on the Material Plane, a yeth hound in the Border Ethereal can return to the Material Plane as an action.
Telepathic Bond. While the yeth hound is on the same plane of existence as its master, it can magically convey what it senses to its master, and the two can communicate telepathically with each other.
ACTIONS
Bite. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 11 (2d6 + 4) piercing damage, plus 14 (4d6) psychic damage if the target is frightened.
Baleful Baying. The yeth hound bays magically. Every enemy within 300 feet of the hound that can hear it must succeed on a DC 13 Wisdom saving throw or be frightened until the end of the hound's next turn or until the hound is incapacitated. A frightened target that starts its turn within 30 feet of the hound must use all its movement on that turn to get as far from the hound as possible, must finish the move before taking an action, and must take the most direct route, even if hazards lie that way. A target that successfully saves is immune to the baying of all yeth hounds for the next 24 hours.
=== Yuan-ti Anathema | 203
Huge monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 16 (natural armor)
Hit Points 189 (18d12 + 72)
Speed 40 ft., climb 30 ft., swim 30 ft.
STR 23 (+6) DEX 13 (+1) CON 19 (+4) INT 19 (+4) WIS 17 (+3) CHA 20 (+5)
Skills Perception +7, Stealth +5
Damage Resistances acid, fire, lightning
Damage Immunities poison
Condition Immunities poisoned
Senses blindsight 30 ft., darkvision 60 ft., passive Perception 17
Languages Abyssal, Common, Draconic
Challenge 12 (8,400 XP)
Innate Spellcasting (Anathema Form Only). The anathema's innate spellcasting ability is Charisma (spell save DC 17). It can innately cast the following spells, requiring no material components:
  At will: animal friendship (snakes only)
  3/day each: darkness, entangle, fear, haste, suggestion, polymorph
  1/day: divine word
Magic Resistance. The anathema has advantage on saving throws against spells and other magical effects.
Ophidiophobia Aura. Any creature of the anathema's choice, other than a snake or a yuan-ti, that starts its turn within 30 feet of the anathema and can see or hear it must succeed on a DC 17 Wisdom saving throw or become frightened of snakes and yuan-ti. A frightened target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success. If a target's saving throw is successful or the effect ends for it, the target is immune to this aura for the next 24 hours.
Shapechanger. The anathema can use its action to polymorph into a Huge giant constrictor snake, or back into its true form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed.
Six Heads. The anathema has advantage on Wisdom (Perception) checks and on saving throws against being blinded, charmed, deafened, frightened, stunned, or knocked unconscious.
ACTIONS
Multiattack (Anathema Form Only). The anathema makes two claw attacks, one constrict attack, and one Flurry of Bites attack.
Claw (Anathema Form Only). Melee Weapon Attack: +10 to hit, reach 10 ft., one target. Hit: 13 (2d6 + 6) slashing damage.
Constrict. Melee Weapon Attack: +10 to hit, reach 15 ft., one Large or smaller creature. Hit: 16 (3d6 + 6) bludgeoning damage plus 7 (2d6) acid damage, and the target is grappled (escape DC 16). Until this grapple ends, the target is restrained and takes 16 (3d6 + 6) bludgeoning damage plus 7 (2d6) acid damage at the start of each of its turns, and the anathema can't constrict another target.
Flurry of Bites. Melee Weapon Attack: +10 to hit, reach 10 ft., one creature. Hit: 27 (6d6 + 6) piercing damage plus 14 (4d6) poison damage.
=== Yuan-ti Broodguard | 204
Medium humanoid (yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 45 (7d8 + 14)
Speed 30 ft.
STR 15 (+2) DEX 14 (+2) CON 14 (+2) INT 6 (-2) WIS 11 (+0) CHA 4 (-3)
Saving Throws Str +4, Dex +4, Wis +2
Skills Perception +2
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 60 ft., passive Perception 12
Languages Abyssal, Common, Draconic
Challenge 2 (450 XP)
Mental Resistance. The broodguard has advantage on saving throws against being charmed, and magic can't paralyze it.
Reckless. At the start of its turn, the broodguard can gain advantage on all melee weapon attack rolls it makes during that turn, but attack rolls against it have advantage until the start of its next turn.
ACTIONS
Multiattack. The broodguard makes three attacks: one with its bite and two with its claws.
Bite. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 6 (1d8 + 2) piercing damage.
Claws. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
=== Yuan-ti Mind Whisperer | 205
Medium monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 71 (13d8 + 13)
Speed 30 ft.
STR 16 (+3) DEX 14 (+2) CON 13 (+1) INT 14 (+2) WIS 12 (+2) CHA 16 (+3)
Saving Throws Wis +4, Cha +5
Skills Deception +5, Stealth +4
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 12
Languages Abyssal, Common, Draconic
Challenge 4 (1,100 XP)
Shapechanger. The yuan-ti can use its action to polymorph into a Medium snake or back into its true form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. If it dies, it stays in its current form.
Innate Spellcasting (Yuan-ti Form Only). The yuan-ti's innate spellcasting ability is Charisma (spell save DC 13). The yuan-ti can innately cast the following spells, requiring no material components:
  At will: animal friendship (snakes only)
  3/day: suggestion
Magic Resistance. The yuan-ti has advantage on saving throws against spells and other magical effects.
Mind Fangs (2/Day). The first time the yuan-ti hits with a melee attack on its turn, it can deal an extra 16 (3d10) psychic damage to the target.
Spellcasting (Yuan-ti Form Only). The yuan-ti is a 6th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): eldritch blast (range 300 ft., +3 bonus to each damage roll), friends, message, minor illusion, poison spray, prestidigitation
  1st-3rd level (2 3rd-level slots): charm person, crown of madness, detect thoughts, expeditious retreat, fly, hypnotic pattern, illusory script
Sseth's Blessing. When the yuan-ti reduces an enemy to 0 hit points, the yuan-ti gains 9 temporary hit points.
ACTIONS
Multiattack (Yuan-ti Form Only). The yuan-ti makes one bite attack and one scimitar attack.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage plus 7 (2d6) poison damage.
Scimitar (Yuan-ti Form Only). Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
=== Yuan-ti Nightmare Speaker | 206
Medium monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 71 (13d8 + 13)
Speed 30 ft.
STR 16 (+3) DEX 14 (+2) CON 13 (+1) INT 14 (+2) WIS 12 (+1) CHA 16 (+3)
Saving Throws Wis +3, Cha +5
Skills Deception +5, Stealth +4
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 11
Languages Abyssal, Common, Draconic
Challenge 4 (1,100 XP)
Shapechanger. The yuan-ti can use its action to polymorph into a Medium snake or back into its true form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. If it dies, it stays in its current form.
Death Fangs (2/Day). The first time the yuan-ti hits with a melee attack on its turn, it can deal an extra 16 (3d10) necrotic damage to the target.
Innate Spellcasting (Yuan-ti Form Only). The yuan-ti's innate spellcasting ability is Charisma (spell save DC 13). The yuan-ti can innately cast the following spells, requiring no material components:
  At will: animal friendship (snakes only)
  3/day: suggestion
Magic Resistance. The yuan-ti has advantage on saving throws against spells and other magical effects.
Spellcasting (Yuan-ti Form Only). The yuan-ti is a 6th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrip (at will): chill touch, eldritch blast (range 300 ft., +3 bonus to each damage roll), mage hand, message, poison spray, prestidigitation
  1st-3rd level (2 3rd-level slots): arms of Hadar, darkness, fear, hex, hold person, hunger of Hadar, witch bolt
ACTIONS
Multiattack (Yuan-ti Form Only). The yuan-ti makes one constrict attack and one scimitar attack.
Constrict. Melee Weapon Attack: +5 to hit, reach 10 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage, and the target is grappled (escape DC 14) if it is a Large or smaller creature. Until this grapple ends, the target is restrained, and the yuan-ti can't constrict another target.
Scimitar (Yuan-ti Form Only). Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 6 (1d6 + 3) slashing damage.
Invoke Nightmare (Recharges after a Short or Long Rest). The yuan-ti taps into the nightmares of a creature it can see within 60 feet of it and creates an illusory, immobile manifestation of the creature's deepest fears, visible only to that creature. The target must make a DC 13 Intelligence saving throw. On a failed save, the target takes 11 (2d10) psychic damage and is frightened of the manifestation, believing it to be real. The yuan-ti must concentrate to maintain the illusion (as if concentrating on a spell), which lasts for up to 1 minute and can't be harmed. The target can repeat the saving throw at the end of each of its turns, ending the illusion on a success, or taking 11 (2d10) psychic damage on a failure.
=== Yuan-ti Pit Master | 207
Medium monstrosity (shapechanger, yuan-ti), neutral evil
Armor Class 14 (natural armor)
Hit Points 88 (16d8 + 16)
Speed 30 ft.
STR 16 (+3) DEX 14 (+2) CON 13 (+1) INT 14 (+2) WIS 12 (+1) CHA 16 (+3)
Saving Throws Wis +3, Cha +5
Skills Deception +5, Stealth +4
Damage Immunities poison
Condition Immunities poisoned
Senses darkvision 120 ft. (penetrates magical darkness), passive Perception 11
Languages Abyssal, Common, Draconic
Challenge 5 (1,800 XP)
Shapechanger. The yuan-ti can use its action to polymorph into a Medium snake or back into its true form. Its statistics are the same in each form. Any equipment it is wearing or carrying isn't transformed. It doesn't change form if it dies.
Innate Spellcasting (Yuan-ti Form Only). The yuan-ti's innate spellcasting ability is Charisma (spell save DC 13). The yuan-ti can innately cast the following spells, requiring no material components:
  At will: animal friendship (snakes only)
  3/day: suggestion
Magic Resistance. The yuan-ti has advantage on saving throws against spells and other magical effects.
Poison's Disciple (2/Day). The first time the yuan-ti hits with a melee attack on its turn, it can deal an extra 16 (3d10) poison damage to the target.
Spellcasting (Yuan-ti Form Only). The yuan-ti is a 6th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): eldritch blast (range 300 ft., +3 bonus to each damage roll), friends, guidance, mage hand, message, poison spray
  1st-3rd level (2 3rd-level slots): command, counterspell, hellish rebuke, invisibility, misty step, unseen servant, vampiric touch
ACTIONS
Multiattack (Yuan-ti Form Only). The yuan-ti makes two bite attacks using its snake arms.
Bite. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 5 (1d4 + 3) piercing damage plus 7 (2d6) poison damage.
Merrshaulk's Slumber (1/Day). The yuan-ti targets up to five creatures that it can see within 60 feet of it. Each target must succeed on a DC 13 Constitution saving throw or fall into a magical sleep and be unconscious for 10 minutes. A sleeping target awakens if it takes damage or if someone uses an action to shake or slap it awake. This magical sleep has no effect on a creature immune to being charmed.
=== Aurochs | 208
Large beast, unaligned
Armor Class 11 (natural armor)
Hit Points 38 (4d10 + 16)
Speed 50 ft.
STR 20 (+5) DEX 10 (+0) CON 19 (+4) INT 2 (-4) WIS 12 (+1) CHA 5 (-3)
Senses passive Perception 11
Languages -
Challenge 2 (450 XP)
Charge. If the aurochs moves at least 20 feet straight toward a target and then hits it with a gore attack on the same turn, the target takes an extra 9 (2d8) piercing damage. If the target is a creature, it must succeed on a DC 15 Strength saving throw or be knocked prone.
ACTIONS
Gore. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 14 (2d8 + 5) piercing damage.
=== Cow | 208
Large beast, unaligned
Armor Class 10
Hit Points 15 (2d10 + 4)
Speed 30 ft.
STR 18 (+4) DEX 10 (+0) CON 14 (+2) INT 2 (-4) WIS 10 (+0) CHA 4 (-3)
Senses passive Perception 10
Languages -
Challenge 1/4 (50 XP)
Charge. If the cow moves at least 20 feet straight toward a target and then hits it with a gore attack on the same turn, the target takes an extra 7 (2d6) piercing damage.
ACTIONS
Gore. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
=== Dolphin | 209
Medium beast, unaligned
Armor Class 12 (natural armor)
Hit Points 11 (2d8 + 2)
Speed 0 ft., swim 60 ft.
STR 14 (+2) DEX 13 (+1) CON 13 (+1) INT 6 (-2) WIS 12 (+1) CHA 7 (-2)
Skills Perception +3
Senses blindsight 60 ft., passive Perception 13
Languages -
Challenge 1/8 (25 XP)
Charge. If the dolphin moves at least 30 feet straight toward a target and then hits it with a slam attack on the same turn, the target takes an extra 3 (1d6) bludgeoning damage.
Hold Breath. The dolphin can hold its breath for 20 minutes.
ACTIONS
Slam. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) bludgeoning damage.
=== Swarm of Rot Grubs | 209
Medium swarm of Tiny beasts, unaligned
Armor Class 8
Hit Points 22 (5d8)
Speed 5 ft., climb 5 ft.
STR 2 (-4) DEX 7 (-2) CON 10 (+0) INT 1 (-5) WIS 2 (-4) CHA 1 (-5)
Damage Resistances piercing, slashing
Condition Immunities charmed, frightened, grappled, paralyzed, petrified, prone, restrained
Senses blindsight 10 ft., passive Perception 6
Languages -
Challenge 1/2 (100 XP)
Swarm. The swarm can occupy another creature's space and vice versa, and the swarm can move through any opening large enough for a Tiny maggot. The swarm can't regain hit points or gain temporary hit points.
ACTIONS
Bites. Melee Weapon Attack: +0 to hit, reach 0 ft., one creature in the swarm's space. Hit: The target is infested by 1d4 rot grubs. At the start of each of the target's turns, the target takes 1d6 piercing damage per rot grub infesting it. Applying fire to the bite wound before the end of the target's next turn deals 1 fire damage to the target and kills these rot grubs. After this time, these rot grubs are too far under the skin to be burned. If a target infested by rot grubs ends its turn with 0 hit points, it dies as the rot grubs burrow into its heart and kill it. Any effect that cures disease kills all rot grubs infesting the target.
=== Abjurer | 210
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 14 (+2) INT 18 (+4) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +8, Wis +5
Skills Arcana +8, History +8
Senses passive Perception 11
Languages any four languages
Challenge 9 (5,000 XP)
Spellcasting. The abjurer is a 13th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 16, +8 to hit with spell attacks). The abjurer has the following wizard spells prepared:
  Cantrips (at will): blade ward, dancing lights, mending, message, ray of frost
  1st level (4 slots): alarm*, mage armor*, magic missile, shield*
  2nd level (3 slots): arcane lock*, invisibility
  3rd level (3 slots): counterspell*, dispel magic*, fireball
  4th level (3 slots): banishment*, stoneskin*
  5th level (2 slots): cone of cold, wall of force
  6th level (1 slot): flesh to stone, globe of invulnerability*
  7th level (1 slot): symbol*, teleport
Arcane Ward. The abjurer has a magical ward that has 30 hit points. Whenever the abjurer takes damage, the ward takes the damage instead. If the ward is reduced to 0 hit points, the abjurer takes any remaining damage. When the abjurer casts an abjuration spell of 1st level or higher, the ward regains a number of hit points equal to twice the level of the spell.
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== Apprentice Wizard | 210
Medium humanoid (any race), any alignment
Armor Class 10
Hit Points 9 (2d8)
Speed 30 ft.
STR 10 (+0) DEX 10 (+0) CON 10 (+0) INT 14 (+2) WIS 10 (+0) CHA 11 (+0)
Skills Arcana +4, History +4
Senses passive Perception 10
Languages any one language (usually Common)
Challenge 1/4 (50 XP)
Spellcasting. The apprentice is a 1st-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 12, +4 to hit with spell attacks). It has the following wizard spells prepared:
  Cantrips (at will): fire bolt, mending, prestidigitation
  1st level (2 slots): burning hands, disguise self, shield
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +2 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 2 (1d4) piercing damage.
=== Archdruid | 211
Medium humanoid (any race), any alignment
Armor Class 16 (hide armor, shield)
Hit Points 132 (24d8 + 24)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 12 (+1) INT 12 (+1) WIS 20 (+5) CHA 11 (+0)
Saving Throws Int +5, Wis +9
Skills Medicine +9, Nature +5, Perception +9
Senses passive Perception 19
Languages Druidic plus any two languages
Challenge 12 (8,400 XP)
Spellcasting. The archdruid is an 18th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 17, +9 to hit with spell attacks). It has the following druid spells prepared:
  Cantrips (at will): druidcraft, mending, poison spray, produce flame
  1st level (4 slots): cure wounds, entangle, faerie fire, speak with animals
  2nd level (3 slots): animal messenger, beast sense, hold person
  3rd level (3 slots): conjure animals, meld into stone, water breathing
  4th level (3 slots): dominate beast, locate creature, stoneskin, wall of fire
  5th level (3 slots): commune with nature, mass cure wounds, tree stride
  6th level (1 slot): heal, heroes' feast, sunbeam
  7th level (1 slot): fire storm
  8th level (1 slot): animal shapes
  9th level (1 slot): foresight
ACTIONS
Scimitar. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) slashing damage.
Change Shape (2/Day). The archdruid magically polymorphs into a beast or elemental with a challenge rating of 6 or less, and can remain in this form for up to 9 hours. The archdruid can choose whether its equipment falls to the ground, melds with its new form, or is worn by the new form. The archdruid reverts to its true form if it dies or falls unconscious. The archdruid can revert to its true form using a bonus action on its turn. While in a new form, the archdruid retains its game statistics and ability to speak, but its AC, movement modes, Strength, and Dexterity are replaced by those of the new form, and it gains any special senses, proficiencies, traits, actions, and reactions (except class features, legendary actions, and lair actions) that the new form has but that it lacks. It can cast its spells with verbal or somatic components in its new form. The new form's attacks count as magical for the purpose of overcoming resistances and immunity to nonmagical attacks.
=== Archer | 211
Medium humanoid (any race), any alignment
Armor Class 16 (studded leather)
Hit Points 75 (10d8 + 30)
Speed 30 ft.
STR 11 (+0) DEX 18 (+4) CON 16 (+3) INT 11 (+0) WIS 13 (+1) CHA 10 (+0)
Skills Acrobatics +6, Perception +5
Senses passive Perception 15
Languages any one language (usually Common)
Challenge 3 (700 XP)
Archer's Eye (3/Day). As a bonus action, the archer can add 1d10 to its next attack or damage roll with a longbow or shortbow.
ACTIONS
Multiattack. The archer makes two attacks with its longbow.
Shortsword. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Longbow. Ranged Weapon Attack: +6 to hit, range 150/600 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
=== Bard | 212
Medium humanoid (any race), any alignment
Armor Class 15 (chain shirt)
Hit Points 44 (8d8 + 8)
Speed 30 ft.
STR 11 (+0) DEX 14 (+2) CON 12 (+1) INT 10 (+0) WIS 13 (+1) CHA 14 (+2)
Saving Throws Dex +4, Wis +3
Skills Acrobatics +4, Perception +5, Performance +6
Senses passive Perception 15
Languages any two languages
Challenge 2 (450 XP)
Spellcasting. The bard is a 4th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 12, +4 to hit with spell attacks). It has the following bard spells prepared:
  Cantrips (at will): friends, mage hand, vicious mockery
  1st level (4 slots): charm person, healing word, heroism, sleep, thunderwave
  2nd level (3 slots): invisibility, shatter
Song of Rest. The bard can perform a song while taking a short rest. Any ally who hears the song regains an extra 1d6 hit points if it spends any Hit Dice to regain hit points at the end of that rest. The bard can confer this benefit on itself as well.
Taunt (2/Day). The bard can use a bonus action on its turn to target one creature within 30 feet of it. If the target can hear the bard, the target must succeed on a DC 12 Charisma saving throw or have disadvantage on ability checks, attack rolls, and saving throws until the start of the bard's next turn.
ACTIONS
Shortsword. Melee Weapon Attack: +4 to hit, reach 5 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Shortbow. Ranged Weapon Attack: +4 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
=== Blackguard | 212
Medium humanoid (any race), any non-good alignment
Armor Class 18 (plate)
Hit Points 153 (18d8 + 72)
Speed 30 ft.
STR 18 (+4) DEX 11 (+0) CON 18 (+4) INT 11 (+0) WIS 14 (+2) CHA 15 (+2)
Saving Throws Wis +5, Cha +5
Skills Athletics +7, Deception +5, Intimidation +5
Senses passive Perception 12
Languages any one language (usually Common)
Challenge 8 (3,900 XP)
Spellcasting. The blackguard is a 10th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 13, +5 to hit with spell attacks). It has the following paladin spells prepared:
  1st level (4 slots): command, protection from evil and good, thunderous smite
  2nd level (3 slots): branding smite, find steed
  3rd level (2 slots): blinding smite, dispel magic
ACTIONS
Multiattack. The blackguard makes three attacks with its glaive or its shortbow.
Glaive. Melee Weapon Attack: +7 to hit, reach 10 ft., one target. Hit: 9 (1d10 + 4) slashing damage.
Shortbow. Ranged Weapon Attack: +3 to hit, range 80/320 ft., one target. Hit: 5 (1d6 + 2) piercing damage.
Dreadful Aspect (Recharges after a Short or Long Rest). The blackguard exudes magical menace. Each enemy within 30 feet of the blackguard must succeed on a DC 13 Wisdom saving throw or be frightened for 1 minute. If a frightened target ends its turn more than 30 feet away from the blackguard, the target can repeat the saving throw, ending the effect on itself on a success.
=== Champion | 213
Medium humanoid (any race), any alignment
Armor Class 18 (plate)
Hit Points 143 (22d8 + 44)
Speed 30 ft.
STR 20 (+5) DEX 15 (+2) CON 14 (+2) INT 10 (+0) WIS 14 (+2) CHA 12 (+1)
Saving Throws Str +9, Con +6
Skills Athletics +9, Intimidation +5, Perception +6
Senses passive Perception 16
Languages any one language (usually Common)
Challenge 9 (5,000 XP)
Indomitable (2/Day). The champion rerolls a failed saving throw.
Second Wind (Recharges after a Short or Long Rest). As a bonus action, the champion can regain 20 hit points.
ACTIONS
Multiattack. The champion makes three attacks with its greatsword or its shortbow.
Greatsword. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) slashing damage, plus 7 (2d6) slashing damage if the champion has more than half of its total hit points remaining.
Light Crossbow. Ranged Weapon Attack: +6 to hit, range 80/320 ft., one target. Hit: 6 (1d8 + 2) piercing damage, plus 7 (2d6) piercing damage if the champion has more than half of its total hit points remaining.
=== Conjurer | 213
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 40 (9d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +6, Wis +4
Skills Arcana +6, History +6
Senses passive Perception 11
Languages any four languages
Challenge 6 (2,300 XP)
Spellcasting. The conjurer is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The conjurer has the following wizard spells prepared:
  Cantrips (at will): acid splash*, mage hand*, poison spray*, prestidigitation
  1st level (4 slots): mage armor, magic missile, unseen servant*
  2nd level (3 slots): cloud of daggers*, misty step*, web*
  3rd level (3 slots): fireball, stinking cloud*
  4th level (3 slots): Evard's black tentacles*, stoneskin
  5th level (2 slots): cloudkill*, conjure elemental*
Benign Transportation (Recharges after the Conjurer Casts a Conjuration Spell of 1st Level or Higher). As a bonus action, the conjurer teleports up to 30 feet to an unoccupied space that it can see. If it instead chooses a space within range that is occupied by a willing Small or Medium creature, they both teleport, swapping places.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Diviner | 214
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 67 (15d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 18 (+4) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +7, Wis +4
Skills Arcana +7, History +7
Senses passive Perception 11
Languages any four languages
Challenge 8 (3,900 XP)
Spellcasting. The diviner is a 15th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). The diviner has the following wizard spells prepared:
  Cantrips (at will): fire bolt, light, mage hand, message, true strike
  1st level (4 slots): detect magic*, feather fall, mage armor
  2nd level (3 slots): detect thoughts*, locate object*, scorching ray
  3rd level (3 slots): clairvoyance*, fly, fireball
  4th level (3 slots): arcane eye*, ice storm, stoneskin
  5th level (2 slots): Rary's telepathic bond*, scrying*
  6th level (1 slot): mass suggestion, true seeing*
  7th level (1 slot): delayed blast fireball, teleport
  8th level (1 slot): maze
Portent (Recharges after the Diviner Casts a Divination Spell of 1st Level or Higher). When the diviner or a creature it can see makes an attack roll, a saving throw, or an ability check, the diviner can roll a d20 and choose to use this roll in place of the attack roll, saving throw, or ability check.
ACTIONS
Quarterstaff. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== Enchanter | 214
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 40 (9d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +6, Wis +4
Skills Arcana +6, History +6
Senses passive Perception 11
Languages any four languages
Challenge 5 (1,800 XP)
Spellcasting. The enchanter is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The enchanter has the following wizard spells prepared:
  Cantrips (at will): friends, mage hand, mending, message
  1st level (4 slots): charm person*, mage armor, magic missile
  2nd level (3 slots): hold person*, invisibility, suggestion*
  3rd level (3 slots): fireball, haste, tongues
  4th level (3 slots): dominate beast*, stoneskin
  5th level (2 slots): hold monster*
ACTIONS
Quarterstaff. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
REACTIONS
Instinctive Charm (Recharges after the Enchanter Casts an Enchantment Spell of 1st Level or Higher). The enchanter tries to magically divert an attack made against it, provided that the attacker is within 30 feet of it and visible to it. The enchanter must decide to do so before the attack hits or misses.
  The attacker must make a DC 14 Wisdom saving throw. On a failed save, the attacker targets the creature closest to it, other than the enchanter or itself. If multiple creatures are closest, the attacker chooses which one to target.
=== Evoker | 215
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 12 (+1) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +7, Wis +5
Skills Arcana +7, History +7
Senses passive Perception 11
Languages any four languages
Challenge 9 (5,000 XP)
Spellcasting. The evoker is a 12th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). The evoker has the following wizard spells prepared:
  Cantrips (at will): fire bolt*, light*, prestidigitation, ray of frost*
  1st level (4 slots): burning hands*, mage armor, magic missile*
  2nd level (3 slots): mirror image, misty step, shatter*
  3rd level (3 slots): counterspell, fireball*, lightning bolt*
  4th level (3 slots): ice storm*, stoneskin
  5th level (2 slots): Bigby's hand*, cone of cold*
  6th level (1 slot): chain lightning*, wall of ice*
Sculpt Spells. When the evoker casts an evocation spell that forces other creatures it can see, it can choose a number of them equal to 1 + the spell's level. These creatures automatically succeed on their saving throws against the spell. If a successful save means a chosen creature would take half damage from the spell, it instead takes no damage from it.
ACTIONS
Quarterstaff. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== Illusionist | 215
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 38 (7d8 + 7)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 13 (+1) INT 16 (+3) WIS 11 (+0) CHA 12 (+1)
Saving Throws Int +5, Wis +2
Skills Arcana +5, History +5
Senses passive Perception 10
Languages any four languages
Challenge 3 (700 XP)
Spellcasting. The illusionist is a 7th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 13, +5 to hit with spell attacks). The illusionist has the following wizard spells prepared:
  Cantrips (at will): dancing lights, mage hand, minor illusion, poison spray
  1st level (4 slots): color spray*, disguise self*, mage armor, magic missile
  2nd level (3 slots): invisibility*, mirror image*, phantasmal force*
  3rd level (3 slots): major image*, phantom steed*
  4th level (1 slot): phantasmal killer*
Displacement (Recharges after the Illusionist Casts an Illusion Spell of 1st Level or Higher). As a bonus action, the illusionist projects an illusion that makes the illusionist appear to be standing in a place a few inches from its actual location, causing any creature to have disadvantage on attack rolls against the illusionist. The effect ends if the illusionist takes damage, it is incapacitated, or its speed becomes 0.
ACTIONS
Quarterstaff. Melee Weapon Attack: +1 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== Kraken Priest | 216
Medium humanoid (any race), any evil alignment
Armor Class 10
Hit Points 75 (10d8 + 30)
Speed 30 ft., swim 30 ft.
STR 12 (+1) DEX 10 (+0) CON 16 (+3) INT 10 (+0) WIS 15 (+2) CHA 14 (+2)
Skills Perception +5
Damage Resistances bludgeoning, piercing, and slashing from nonmagical attacks
Senses passive Perception 15
Languages any two languages
Challenge 5 (1,800 XP)
Amphibious. The priest can breathe air and water.
Innate Spellcasting. The priest's spellcasting ability is Wisdom (spell save DC 13, +5 to hit with spell attacks). It can innately cast the following spells, requiring no material components:
  At will: command, create or destroy water
  3/day each: control water, darkness, water breathing, water walk
  1/day each: call lightning, Evard's black tentacles
ACTIONS
Thunderous Touch. Melee Spell Attack: +5 to hit, reach 5 ft., one creature. Hit: 27 (5d10) thunder damage.
Voice of the Kraken (Recharges after a Short or Long Rest). A kraken speaks through the priest with a thunderous voice audible within 300 feet. Creatures of the priest's choice that can hear the kraken's words (which are spoken in Abyssal, Infernal, or Primordial) must succeed on a DC 14 Charisma saving throw or be frightened for 1 minute. A frightened target can repeat the saving throw at the end of each of its turns, ending the effect on itself on a success.
=== Martial Arts Adept | 217
Medium humanoid (any race), any alignment
Armor Class 16
Hit Points 60 (11d8 + 11)
Speed 40 ft.
STR 11 (+0) DEX 17 (+3) CON 13 (+1) INT 11 (+0) WIS 16 (+3) CHA 10 (+0)
Skills Acrobatics +5, Insight +5, Stealth +5
Senses passive Perception 13
Languages any one language (usually Common)
Challenge 3 (700 XP)
Unarmored Defense. While the adept is wearing no armor and wielding no shield, its AC includes its Wisdom modifier.
ACTIONS
Multiattack. The adept makes three unarmed strikes or three dart attacks.
Unarmed Strike. Melee Weapon Attack: +5 to hit, reach 5 ft., one target. Hit: 7 (1d8 + 3) bludgeoning damage. If the target is a creature, the adept can choose one of the following additional effects:
  - The target must succeed on a DC 13 Strength saving throw or drop one item it is holding (adept's choice).
  - The target must succeed on a DC 13 Dexterity saving throw or be knocked prone.
  - The target must succeed on a DC 13 Constitution saving throw or be stunned until the end of the adept's next turn.
Dart. Ranged Weapon Attack: +5 to hit, range 20/60 ft., one target. Hit: 5 (1d4 + 3) piercing damage.
REACTIONS
Deflect Missile. In response to being hit by a ranged weapon attack, the adept deflects the missile. The damage it takes from the attack is reduced by 1d10 + 3. If the damage is reduced to 0, the adept catches the missile if it's small enough to hold in one hand and the adept has a hand free.
=== Master Thief | 217
Medium humanoid (any race), any alignment
Armor Class 16 (studded leather)
Hit Points 84 (13d8 + 26)
Speed 30 ft.
STR 11 (+0) DEX 18 (+4) CON 14 (+2) INT 11 (+0) WIS 11 (+0) CHA 12 (+1)
Saving Throws Dex +7, Int +3
Skills Acrobatics +7, Athletics +3, Perception +3, Sleight of Hand +7, Stealth +7
Senses passive Perception 13
Languages any one language (usually Common) plus thieves' cant
Challenge 5 (1,800 XP)
Cunning Action. On each of its turns, the thief can use a bonus action to take the Dash, Disengage, or Hide action.
Evasion. If the thief is subjected to an effect that allows it to make a Dexterity saving throw to take only half damage, the thief instead takes no damage if it succeeds on the saving throw, and only half damage if it fails.
Sneak Attack (1/Turn). The thief deals an extra 14 (4d6) damage when it hits a target with a weapon attack and has advantage on the attack roll, or when the target is within 5 feet of an ally of the thief that isn't incapacitated and the thief doesn't have disadvantage on the attack roll.
ACTIONS
Multiattack. The thief makes three attacks with its shortsword.
Shortsword. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 7 (1d6 + 4) piercing damage.
Light Crossbow. Ranged Weapon Attack: +7 to hit, range 80/320 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
REACTIONS
Uncanny Dodge. The thief halves the damage that it takes from an attack that hits it. The thief must be able to see the attacker.

=== Necromancer | 218
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 12 (+1) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +7, Wis +5
Skills Arcana +7, History +7
Damage Resistances necrotic
Senses passive Perception 11
Languages any four languages
Challenge 9 (5,000 XP)
Spellcasting. The necromancer is a 12th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 15, +7 to hit with spell attacks). The necromancer has the following wizard spells prepared:
  Cantrips (at will): chill touch, dancing lights, mage hand, mending
  1st level (4 slots): false life*, mage armor, ray of sickness*
  2nd level (3 slots): blindness/deafness*, ray of enfeeblement*, web
  3rd level (3 slots): animate dead*, bestow curse*, vampiric touch*
  4th level (3 slots): blight*, dimension door, stoneskin
  5th level (2 slots): Bigby's hand, cloudkill
  6th level (1 slot): circle of death*
Grim Harvest (1/Turn). When necromancer kills a creature that is neither a construct nor undead with a spell of 1st level or higher, the necromancer regains hit points equal to twice the spell's level, or three times if it is a necromancy spell.
ACTIONS
Withering Touch. Melee Spell Attack: +7 to hit, reach 5 ft., one creature. Hit: 5 (2d4) necrotic damage.
=== Swashbuckler | 218
Medium humanoid (any race), any non-lawful alignment
Armor Class 17 (leather armor)
Hit Points 66 (12d8 + 12)
Speed 30 ft.
STR 12 (+1) DEX 18 (+4) CON 12 (+1) INT 14 (+2) WIS 11 (+0) CHA 15 (+2)
Skills Acrobatics +8, Athletics +5, Persuasion +6
Senses passive Perception 10
Languages any one language (usually Common)
Challenge 3 (700 XP)
Lightfooted. The swashbuckler can take the Dash or Disengage action as a bonus action on each of its turns.
Suave Defense. While the swashbuckler is wearing light or no armor and wielding no shield, its AC includes its Charisma modifier.
ACTIONS
Multiattack. The swashbuckler makes three attacks: one with a dagger and two with its rapier.
Dagger. Melee or Ranged Weapon Attack: +6 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 6 (1d4 + 4) piercing damage.
Rapier. Melee Weapon Attack: +6 to hit, reach 5 ft., one target. Hit: 8 (1d8 + 4) piercing damage.
=== Transmuter | 219
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 40 (9d8)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 11 (+0) INT 17 (+3) WIS 12 (+1) CHA 11 (+0)
Saving Throws Int +6, Wis +4
Skills Arcana +6, History +6
Senses passive Perception 11
Languages any four languages
Challenge 5 (1,800 XP)
Spellcasting. The transmuter is a 9th-level spellcaster. Its spellcasting ability is Intelligence (spell save DC 14, +6 to hit with spell attacks). The transmuter has the following wizard spells prepared:
  Cantrips (at will): light, mending, prestidigitation, ray of frost
  1st level (4 slots): chromatic orb, expeditious retreat*, mage armor
  2nd level (3 slots): alter self*, hold person, knock*
  3rd level (3 slots): blink*, fireball, slow*
  4th level (3 slots): polymorph*, stoneskin
  5th level (1 slot): telekinesis*
Transmuter's Stone. The transmuter carries a magic stone it crafted that grants its bearer one of the following effects: • Darkvision out to a range of 60 feet • An extra 10 feet of speed while the bearer is unencumbered • Proficiency with Constitution saving throws • Resistance to acid, cold, fire, lightning, or thunder damage (transmuter's choice whenever the transmuter chooses this benefit) If the transmuter has the stone and casts a transmutation spell of 1st level or higher, it can change the effect of the stone.
ACTIONS
Quarterstaff. Melee Weapon Attack: +2 to hit, reach 5 ft., one target. Hit: 2 (1d6 - 1) bludgeoning damage, or 3 (1d8 - 1) bludgeoning damage if used with two hands.
=== War Priest | 219
Medium humanoid (any race), any alignment
Armor Class 18 (plate)
Hit Points 117 (18d8 + 36)
Speed 30 ft.
STR 16 (+3) DEX 10 (+0) CON 14 (+2) INT 11 (+0) WIS 17 (+3) CHA 13 (+1)
Saving Throws Con +6, Wis +7
Skills Intimidation +5, Religion +4
Senses passive Perception 13
Languages any two languages
Challenge 9 (5,000 XP)
Spellcasting. The priest is a 9th-level spellcaster. Its spellcasting ability is Wisdom (spell save DC 15, +7 to hit with spell attacks). It has the following cleric spells prepared:
  Cantrips (at will): light, mending, sacred flame, spare the dying
  1st level (4 slots): divine favor, guiding bolt, healing word, shield of faith
  2nd level (3 slots): lesser restoration, magic weapon, prayer of healing, silence, spiritual weapon
  3rd level (3 slots): beacon of hope, crusader's mantle, dispel magic, revivify, spirit guardians, water walk
  4th level (3 slots): banishment, freedom of movement, guardian of faith, stoneskin
  5th level (1 slot): flame strike, mass cure wounds, hold monster
ACTIONS
Multiattack. The priest makes two melee attacks.
Maul. Melee Weapon Attack: +7 to hit, reach 5 ft., one target. Hit: 10 (2d6 + 3) bludgeoning damage.
REACTIONS
Guided Strike (Recharges after a Short or Long Rest). The priest grants a +10 bonus to an attack roll made by itself or another creature within 30 feet of it. The priest can make this choice after the roll is made but before it hits or misses.
=== Warlock of the Archfey | 220
Medium humanoid (any race), any alignment
Armor Class 11 (14 with mage armor)
Hit Points 49 (11d8)
Speed 30 ft.
STR 9 (-1) DEX 13 (+1) CON 11 (+0) INT 11 (+0) WIS 12 (+1) CHA 18 (+4)
Saving Throws Wis +3, Cha +6
Skills Arcana +2, Deception +6, Nature +2, Persuasion +6
Condition Immunities charmed
Senses passive Perception 11
Languages any two languages (usually Sylvan)
Challenge 4 (1,100 XP)
Innate Spellcasting. The warlock's innate spellcasting ability is Charisma. It can innately cast the following spells (spell save DC 15), requiring no material components:
  At will: disguise self, mage armor (self only), silent image, speak with animals
  1/day: conjure fey
Spellcasting. The warlock is an 11th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 14, +6 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): dancing lights, eldritch blast, friends, mage hand, minor illusion, prestidigitation, vicious mockery
  1st-5th level (3 5th-level slots): blink, charm person, dimension door, dominate beast, faerie fire, fear, hold monster, misty step, phantasmal force, seeming, sleep
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +3 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
REACTIONS
Misty Escape (Recharges after a Short or Long Rest). In response to taking damage, the warlock turns invisible and teleports up to 60 feet to an unoccupied space it can see. It remains invisible until the start of its next turn or until it attacks, makes a damage roll, or casts a spell.
=== Warlock of the Fiend | 220
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 78 (12d8 + 24)
Speed 30 ft.
STR 10 (+0) DEX 14 (+2) CON 15 (+2) INT 12 (+1) WIS 12 (+1) CHA 18 (+4)
Saving Throws Wis +4, Cha +7
Skills Arcana +4, Deception +7, Persuasion +7, Religion +4
Damage Resistances slashing damage from nonmagical attacks not made with silvered weapons
Senses darkvision 60 ft., passive Perception 11
Languages any two languages (usually Abyssal or Infernal)
Challenge 7 (2,900 XP)
Innate Spellcasting. The warlock's innate spellcasting ability is Charisma. It can innately cast the following spells (spell save DC 15), requiring no material components:
  At will: alter self, false life, levitate (self only), mage armor (self only), silent image
  1/day each: feeblemind, finger of death, plane shift
Spellcasting. The warlock is a 17th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): eldritch blast, fire bolt, friends, mage hand, minor illusion, prestidigitation, shocking grasp
  1st-5th level (4 5th-level slots): banishment, burning hands, flame strike, hellish rebuke, magic circle, scorching ray, scrying, stinking cloud, suggestion, wall of fire
Dark One's Own Luck (Recharges after a Short or Long Rest). When the warlock makes an ability check or saving throw, it can add a d10 to the roll. It can do this after the roll is made but before any of the roll's effects occur.
ACTIONS
Mace. Melee Weapon Attack: +3 to hit, reach 5 ft., one target. Hit: 3 (1d6) bludgeoning damage plus 10 (3d6) fire damage.
=== Warlock of the Great Old One | 221
Medium humanoid (any race), any alignment
Armor Class 12 (15 with mage armor)
Hit Points 91 (14d8 + 28)
Speed 30 ft.
STR 9 (-1) DEX 14 (+2) CON 15 (+2) INT 12 (+1) WIS 12 (+1) CHA 18 (+4)
Saving Throws Wis +4, Cha +7
Skills Arcana +4, History +4
Damage Resistances psychic
Senses darkvision 60 ft., passive Perception 11
Languages any two languages, telepathy 30 ft.
Challenge 6 (2,300 XP)
Innate Spellcasting. The warlock's innate spellcasting ability is Charisma. It can innately cast the following spells (spell save DC 15), requiring no material components:
  At will: detect magic, jump, levitate, mage armor (self only), speak with dead
  1/day each: arcane gate, true seeing
Spellcasting. The warlock is a 14th-level spellcaster. Its spellcasting ability is Charisma (spell save DC 15, +7 to hit with spell attacks). It regains its expended spell slots when it finishes a short or long rest. It knows the following warlock spells:
  Cantrips (at will): chill touch, eldritch blast, guidance, mage hand, minor illusion, prestidigitation, shocking grasp
  1st-5th level (3 5th-level slots): armor of Agathys, arms of Hadar, crown of madness, clairvoyance, contact other plane, detect thoughts, dimension door, dissonant whispers, dominate beast, telekinesis, vampiric touch
Whispering Aura. At the start of each of the warlock's turns, each creature of its choice within 5 feet of it must succeed on a DC 15 Wisdom saving throw or take 10 (3d6) psychic damage, provided that the warlock isn't incapacitated.
ACTIONS
Dagger. Melee or Ranged Weapon Attack: +5 to hit, reach 5 ft. or range 20/60 ft., one target. Hit: 4 (1d4 + 2) piercing damage.
=== Warlord | 221
Medium humanoid (any race), any alignment
Armor Class 18 (plate)
Hit Points 229 (27d8 + 108)
Speed 30 ft.
STR 20 (+5) DEX 16 (+3) CON 18 (+4) INT 12 (+1) WIS 12 (+1) CHA 18 (+4)
Saving Throws Str +9, Dex +7, Con +8
Skills Athletics +9, Intimidation +8, Perception +5, Persuasion +8
Senses passive Perception 15
Languages any two languages
Challenge 12 (8,400 XP)
Indomitable (3/Day). The warlord can reroll a saving throw it fails. It must use the new roll.
Survivor. The warlord regains 10 hit points at the start of its turn if it has at least 1 hit point but fewer hit points than half its hit point maximum.
ACTIONS
Multiattack. The warlord makes two weapon attacks.
Greatsword. Melee Weapon Attack: +9 to hit, reach 5 ft., one target. Hit: 12 (2d6 + 5) slashing damage.
Shortbow. Ranged Weapon Attack: +7 to hit, range 80/320 ft., one target. Hit: 6 (1d6 + 3) piercing damage.
LEGENDARY ACTIONS
INTRO: The warlord can take 3 legendary actions, choosing from the options below. Only one legendary action option can be used at a time and only at the end of another creature's turn. The warlord regains spent legendary actions at the start of its turn.
Weapon Attack. The warlord makes a weapon attack.
Command Ally. The warlord targets one ally it can see within 30 feet of it. If the target can see and hear the warlord, the target can make one weapon attack as a reaction and gains advantage on the attack roll.
Frighten Foe (Costs 2 Actions). The warlord targets one enemy it can see within 30 feet of it. If the target can see and hear it, the target must succeed on a DC 16 Wisdom saving throw or be frightened until the end of warlord's next turn.
"""

if __name__ == "__main__":
    main()
