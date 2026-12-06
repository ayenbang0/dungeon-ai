"""Extracts the `backgrounds` unit: every full background + variant background.

Books with full backgrounds (verified by scanning all 19 books for
"Skill Proficiencies" blocks; hits elsewhere are class/sidekick/NPC rules):
  player-s-handbook (pp128-143): 13 backgrounds + 5 variants
  sword-coast-adventurer-s-guide (pp146-155): 12 backgrounds + Investigator variant
  guildmasters-guide-to-ravnica: 10 guild backgrounds (BACKGROUND: markers)
  tomb-of-annihilation (pp192-193): Anthropologist, Archaeologist (+ Dust Digger option)
No full backgrounds in: WGE, Tasha's, XGtE, DMG (creation guidance only),
Volo, MToF, EEPC, Tortle, LMoP, WHSv2, HotDQ, RoT, Dragon Heist.

Method (two passes over raw/ via common.py):
  Pass A (expected): heading discovery from reading-order LINES
    (all-caps short lines followed by body text; Ravnica via BACKGROUND: markers).
  Pass B (entries): label-regex field extraction (Skill/Tool/Languages/
    Equipment/FEATURE spans) inside each heading-to-heading span.
Independent check: count of "Skill Proficiencies" label occurrences per book
must equal the number of non-variant entries (variants share the base block).
Free prose (summary + feature text) is authored in summaries/backgrounds.json.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(__file__))
from common import pages, page_blocks_reading_order, write_unit, load_summaries  # noqa: E402

UNIT = "backgrounds"

# Broad windows containing each book's background content.
WINDOWS = {
    "player-s-handbook": (128, 143),
    "sword-coast-adventurer-s-guide": (146, 155),
    "guildmasters-guide-to-ravnica": (33, 97),
    "tomb-of-annihilation": (192, 193),
}

# Backgrounds whose page text layer is unusable (WGtE duplicates/drops lines),
# transcribed by hand from the rendered page image (raw/_img/, PDF pp94-95).
# Field values are the book's own lists; see notes/backgrounds.md.
MANUAL = [
    {"name": "House Agent", "book": "wayfinders-guide-to-eberron", "source_page": 94,
     "variant_of": None,
     "skills": ["Investigation", "Persuasion"],
     "tools": ["Two tools set by your house: Cannith alchemist's supplies and tinker's tools; "
               "Deneith one gaming set and vehicles (land); Ghallanda brewer's supplies and cook's utensils; "
               "Jorasco alchemist's supplies and herbalism kit; Kundarak tinker's tools and thieves' tools; "
               "Lyrandar vehicles (sea/air) and navigator's tools; Medani thieves' tools and disguise kit; "
               "Orien vehicles (land) and one gaming set; Phiarlan disguise kit and one musical instrument; "
               "Sivis calligrapher's tools and forgery kit; Tharashk thieves' tools and one gaming set; "
               "Thuranni poisoner's kit and one musical instrument; Vadalis vehicles (land) and herbalism kit"],
     "languages": "",
     "equipment": ["A set of fine clothes", "House signet ring", "ID papers", "A purse containing 20 gp"],
     "feature_name": "House Connections"},
]

# Normalized titles that look like all-caps headings but are sidebars/tables/
# feature fragments/footers, never background entries.
STOPS = {
    "SUGGESTED", "CHARACTERISTICS", "SUGGESTED CHARACTERISTICS",
    "SHELTER", "OF THE", "FAITHFUL", "FALSE IDENTITY",
    "CONTACT", "SPECIALTY", "ROUTINES", "DEMAND", "RUSTIC HOSPITALITY",
    "DEFINING", "EVENT", "GUILD", "BUSINESS", "MEMBERSHIP", "DISCOVERY",
    "POSITION", "OF PRIVILEGE", "RETAINERS", "BAD", "REPUTATION",
    "PASSAGE", "RESEARCHER", "MILITARY", "RANK", "CITY SECRETS",
    "FAVORITE", "SCHEMES", "ORIGIN", "LIFE OF SECLUSION", "OTHER",
    "HERMITS", "CULTU RAL CHAMELEON", "ADOPTED CULTURE", "SIGNATURE ITEM",
    "INHERITANCE", "KNIGHTLY ORDERS OF FAERUN", "MERCENARIES OF THE NORTH",
    "BARBARIAN TRIBES OF FAERUN", "PERSONALITY TRAIT", "IDEALS", "BONDS",
    "FLAWS", "WHY ARE YOU HERE?", "WHERE ARE YOU FROM?",
    "FACTIONS OF THE SWORD COAST",
}


def is_feature_line(s):
    return norm(s).upper().replace(" ", "").startswith("FEATURE")


def rl_lines(book, a, z):
    """(page, stripped line) in column reading order for pages a..z."""
    out = []
    for p in pages(book):
        if a <= p["page"] <= z:
            for b in page_blocks_reading_order(p):
                for ln in b["text"].split("\n"):
                    s = ln.strip()
                    if s:
                        out.append([p["page"], s])
    return out


def norm(s):
    return re.sub(r"\s+", " ", s).strip()


def caps_ratio(s):
    letters = [c for c in s if c.isalpha()]
    if len(letters) < 3:
        return 0.0
    return sum(1 for c in letters if c.isupper()) / len(letters)


def is_caps_line(s):
    s = norm(s)
    return 4 <= len(s) <= 26 and caps_ratio(s) >= 0.75


def is_footer(s):
    s = norm(s)
    return bool(re.search(r"BACKGROUN|PERSONALITY|KGROU|APPENDIX|CHAPTER|PART [IV1]|^\d+$", s))


def has_lower(s):
    return bool(re.search(r"[a-z]", s))


def discover_text(book, a, z):
    """Heading discovery for PHB/SCAG/ToA. Returns list of dicts in order:
    {page, name, variant_of or None}."""
    lines = rl_lines(book, a, z)
    found = []
    i = 0
    n = len(lines)

    def nxt(j):
        while j < n and not lines[j][1]:
            j += 1
        return j if j < n else None

    while i < n:
        pg, s = lines[i]
        ns = norm(s)
        # Feature headers (incl. "VARIANT FEATURE: ...") belong to the
        # current span, never new entries.
        if is_feature_line(ns):
            i += 1
            continue
        if re.match(r"^VARIANT\b", ns):
            # Form 1: "VARIANT: NAME" (SCAG Investigator; base = prior entry).
            m = re.match(r"^VARIANT:\s*(.+)$", ns)
            if m:
                base = found[-1]["name"] if found else ""
                found.append({"page": pg, "name": name_to_title(m.group(1)),
                              "variant_of": base, "li": i})
                i += 1
                continue
            # Form 2: "VARIANT BASE:" + name on next line(s).
            m = re.match(r"^VARIANT\s+(.+):$", ns)
            if m:
                base = norm(m.group(1))
                name, j = consume_name(lines, nxt(i + 1), n)
                found.append({"page": pg, "name": name_to_title(name),
                              "variant_of": name_to_title(base), "li": i})
                i = j
                continue
            # Form 3: bare "VARIANT", base run on following caps lines.
            j = nxt(i + 1)
            base_parts = []
            while j is not None and is_caps_line(lines[j][1]):
                base_parts.append(norm(lines[j][1]))
                if norm(lines[j][1]).endswith(":"):
                    j = nxt(j + 1)
                    break
                j = nxt(j + 1)
            base = " ".join(base_parts).rstrip(":")
            if "FEATURE" in base.upper():
                # Variant *feature* header (Retainers, Bad Reputation): skip.
                i = j if j is not None else n
                continue
            name, j = consume_name(lines, j, n)
            found.append({"page": pg, "name": name_to_title(name),
                          "variant_of": name_to_title(base), "li": i})
            i = j
            continue
        if is_caps_line(s) and not ns.endswith(":") and not is_footer(ns) \
                and norm(ns).upper() not in STOPS:
            j = nxt(i + 1)
            if j is not None and has_lower(lines[j][1]) \
                    and not is_feature_line(lines[j][1]):
                found.append({"page": pg, "name": name_to_title(ns),
                              "variant_of": None, "li": i})
        i += 1
    if book == "tomb-of-annihilation":
        # The book presents Dust Digger as a variant of Archaeologist.
        for f in found:
            if f["name"] == "Dust Digger":
                f["variant_of"] = "Archaeologist"
    return found, lines


def consume_name(lines, j, n):
    """Join consecutive all-caps lines (split two-word names like
    GUILD/MERCHANT); returns (name, next index)."""
    def nxt(k):
        while k < n and not lines[k][1]:
            k += 1
        return k if k < n else None
    parts = []
    while j is not None:
        t = norm(lines[j][1])
        if not t or t.startswith("===") or is_feature_line(t):
            break
        if not is_caps_line(t):
            if not parts:
                parts.append(t)
                j = nxt(j + 1)
            break
        parts.append(t)
        j = nxt(j + 1)
    return " ".join(parts), (j if j is not None else n)


def name_to_title(s):
    s = norm(s).replace("  ", " ")
    # Fix common OCR splits in headings.
    s = s.replace("A RCHAEOLOGIST", "ARCHAEOLOGIST").replace("D usT D IGGER", "DUST DIGGER")
    s = s.replace("CULTU RAL CHAMELEON", "CULTURAL CHAMELEON")
    s = s.replace("GUlLD", "GUILD").replace("GULLD", "GUILD")
    s = s.replace("HIST ORICAL", "HISTORICAL")
    t = s.title()
    for a, b in ((" Of ", " of "), (" The ", " the "), (" And ", " and "),
                 (" To ", " to "), (" In ", " in ")):
        t = t.replace(a, b)
    t = t.replace("'S ", "'s ")
    return t

def discover_ravnica():
    book = "guildmasters-guide-to-ravnica"
    lines = rl_lines(book, *WINDOWS[book])
    found = []
    i = 0
    while i < len(lines):
        pg, s = lines[i]
        ns = norm(s)
        if "BACKGROUND:" in ns:
            name = ns.split("BACKGROUND:")[1].strip()
            # Name may continue on the next line (AZORIUS / FUNCTIONARY).
            if i + 1 < len(lines):
                t = norm(lines[i + 1][1])
                if 2 <= len(t) <= 20 and caps_ratio(t) >= 0.8 and not has_lower(t):
                    name += " " + t
                    i += 1
            name = {"AZORIUS FUNCTIONARY": "Azorius Functionary",
                    "BOROS LEGIONNAIRE": "Boros Legionnaire",
                    "DIMIR OPERATIVE": "Dimir Operative",
                    "GOLGARIAGENT": "Golgari Agent",
                    "GOLGARI AGENT": "Golgari Agent",
                    "GRUUL ANARCH": "Gruul Anarch",
                    "L ZZET ENGINEER": "Izzet Engineer",
                    "I ZZET ENGINEER": "Izzet Engineer",
                    "0 RZHOV REPRESENTATIVE": "Orzhov Representative",
                    "ORZHOV REPRESENTATIVE": "Orzhov Representative",
                    "RAKDOS CULTIST": "Rakdos Cultist",
                    "SELESNYA INITIATE": "Selesnya Initiate",
                    "SIMIC SCIENTIST": "Simic Scientist"}.get(
                        re.sub(r"\s+", " ", name).upper(), name_to_title(name))
            found.append({"page": pg, "name": name, "variant_of": None, "li": i})
        i += 1
    return found, lines


# ---------------- field extraction ----------------

OCR_FIXES = [
    ("Equiprnent:", "Equipment:"),
    ("Ski1l", "Skill"),
    ("TooI Proficiencies", "Tool Proficiencies"),
    ("Too! Proficiencies", "Tool Proficiencies"),
    ("Toal Proficiencies", "Tool Proficiencies"),
    # Specific before general: "FEATURE:\<yen>ANDERER" must become WANDERER.
    ("\\¥ANDERER", "WANDERER"),
    ("FEATURE:\\¥", "FEATURE:"),
    ("FEATURE: \\¥", "FEATURE:"),
    ("FEATU RE:", "FEATURE:"),
    ("\\¥", ""),
    ("UNDERCIT Y", "UNDERCITY"),
    ("R EFUGE", "REFUGE"),
    ("RESEARCH ER", "RESEARCHER"),
    ("1-lerbalism kit", "Herbalism kit"),
    ("lnvestigation", "Investigation"),
    ("Kraut", "Kraul"),  # see notes/backgrounds.md
    ("lelter", "letter"),
    ("sweet, red juice", "sweet red juice"),  # line-break OCR comma
    ("(dub)", "(club)"),
    ("(Iand)", "(land)"),
    ("beIt", "belt"),
    ("Bell pouch", "Belt pouch"),
    ("bell pouch", "belt pouch"),
    ("conlaining", "containing"),
    ("lype", "type"),
    ("seI", "set"),
    ("lhieves'", "thieves'"),
    ("lools", "tools"),
    ("c1othes", "clothes"),
    ("clolhes", "clothes"),
    ("dothes", "clothes"),
    ("e1othes", "clothes"),
    (" af ", " of "),
    ("fram", "from"),
    ("vehides", "vehicles"),
    ("instrumenl", "instrument"),
    ("ofyour", "of your"),
    ("quil!", "quill"),
    ("iran pot", "iron pot"),
    ("traveler·s", "traveler's"),
]

SKILLS_CLOSED = ["Acrobatics", "Animal Handling", "Arcana", "Athletics",
                 "Deception", "History", "Insight", "Intimidation",
                 "Investigation", "Medicine", "Nature", "Perception",
                 "Performance", "Persuasion", "Religion", "Sleight of Hand",
                 "Stealth", "Survival"]
OCR_SKILL = {"Deceplion": "Deception", "Slealth": "Stealth",
             "lnsight": "Insight", "lnsigh": "Insight", "SurvivaI": "Survival"}


def clean_span(s):
    s = s.replace("\u00ad", "")  # soft hyphen
    for old, new in OCR_FIXES:
        s = s.replace(old, new)
    # Re-split words where a line break was lost ("orVedalken").
    s = re.sub(r"\bor([A-Z][a-z])", r"or \1", s)
    # Rejoin words hyphenated across a line break ("con- taining").
    # Genuine hyphens ("beast-hide") never carry a following space.
    s = re.sub(r"(\w)-\s+(\w)", r"\1\2", s)
    # Join labels split across lines.
    s = re.sub(r"(Skill|Tool)\s*\n\s*Proficiencies:", r"\1 Proficiencies:", s)
    s = re.sub(r"Languages\s*\n\s*:", "Languages:", s)
    s = re.sub(r"Equipment\s*\n\s*:", "Equipment:", s)
    return s


def seg(span, label, stops):
    m = re.search(re.escape(label) + r"\s*", span)
    if not m:
        return ""
    rest = span[m.end():]
    cut = len(rest)
    for st in stops:
        k = rest.find(st)
        if k != -1:
            cut = min(cut, k)
    return re.sub(r"\s+", " ", rest[:cut]).strip()


def fix_skill_word(w):
    w = w.strip().strip(",.;")
    if w in OCR_SKILL:
        return OCR_SKILL[w]
    for sk in SKILLS_CLOSED:
        if w.lower() == sk.lower():
            return sk
    return w


def parse_skills(raw):
    t = norm(raw)
    if not t:
        return []
    m = re.match(r"^Insight and one (Intelligence.*)$", t, re.I)
    if m:
        return ["Insight", "one " + norm(m.group(1))]
    m = re.match(r"^(.*?),?\s*plus (?:your choice of )?one\s*(?:from among\s*)?(.*)$",
                 t, re.I)
    if m:
        fixed = [fix_skill_word(x) for x in m.group(1).split(",") if x.strip()]
        return fixed + ["one of " + norm(m.group(2))]
    m = re.match(r"^Choose two from among\s*(.*)$", t, re.I)
    if m:
        return ["Two of " + norm(m.group(1))]
    parts = [fix_skill_word(x) for x in re.split(r",|\band\b", t) if x.strip()]
    return [p for p in parts if p]


def parse_tools(raw):
    t = norm(raw)
    if not t:
        return []
    m = re.match(r"^Choose two from among\s*(.*)$", t, re.I)
    if m:
        return ["Two of " + norm(m.group(1))]
    m = re.match(r"^(Your choice of .*)$", t, re.I)
    if m:
        return [norm(m.group(1))]
    parts = re.split(r",(?![^()]*\))", t)
    out = []
    for p in parts:
        p = norm(re.sub(r"^(and|or)\s+", "", p))
        if not p:
            continue
        # A lowercase continuation after "... of your choice" is one item
        # ("... of your choice, likely something native to your homeland").
        if out and p[0].islower() and out[-1].endswith("choice"):
            out[-1] = out[-1] + ", " + p
        else:
            out.append(p)
    return out


def split_equipment(raw):
    t = norm(raw)
    if not t:
        return []
    t = re.sub(r"\s+", " ", t)
    out = []
    # OCR sometimes turns the comma between items into a period.
    for sent in re.split(r"\.\s+", t):
        for p in re.split(r",(?![^()]*\))", sent):
            p = re.sub(r"^(and|or)\s+", "", norm(p))
            # "A set of fine clothes and a pouch containing 5 gp" packs the
            # money-pouch tail without a comma.
            m = re.match(r"^(.*?\S)\s+and\s+(a (?:pouch|purse) containing .*)$",
                         p, re.I)
            if m and not re.search(r"[()]", m.group(1)[-20:]):
                out.append(m.group(1))
                p = m.group(2)
            if p:
                out.append(p[0].upper() + p[1:] if p[0].islower() else p)
    return [x for x in out if x]


def fix_lang(t):
    t = norm(t)
    t = re.sub(r"^Languages?:?\s*", "", t, flags=re.I)
    return t


def is_feature_name_line(ln):
    # Feature names may contain short words ("BAD REPUTATION"); table rows
    # ("d8", "1 Blackmailer") always carry lowercase letters or digits only.
    return len(ln) >= 2 and caps_ratio(ln) >= 0.75 and not ln.endswith(":")


def parse_feature(span):
    m = re.search(r"FEATURE:\s*(.*?)SUGGESTED", span, re.S)
    if not m:
        m = re.search(r"FEATURE:\s*(.*)$", span, re.S)
        if not m:
            return "", ""
    body = m.group(1)
    lines = [norm(x) for x in body.split("\n") if norm(x)]
    name_parts = []
    k = 0
    for ln in lines:
        if is_feature_name_line(ln):
            name_parts.append(ln)
            k += 1
        else:
            break
    name = " ".join(name_parts)
    text = norm(" ".join(lines[k:]))
    # Cut trailing page furniture.
    text = re.split(r"CHAPTER \d|APPENDIX|PART [I1]", text)[0].strip()
    name = name_to_title(name)
    return name, text


def extract_equipment(span):
    """Equipment block cut at the next sidebar/table/feature header line.
    The proficiencies block ends with the last item; sidebars (Favorite
    Schemes, Guild Business, ...) always open with an all-caps header line
    or a known stop label, while item text never does."""
    lines = [norm(x) for x in span.split("\n")]
    start = None
    tail = ""
    for i, ln in enumerate(lines):
        if "Equipment:" in ln:
            start = i
            tail = ln.split("Equipment:", 1)[1]
            break
    if start is None:
        return []
    acc = [tail]
    for ln in lines[start + 1:]:
        if not ln or ln.startswith("==="):
            break
        if is_feature_line(ln) or ln.startswith("SUGGESTED") \
                or ln.startswith("VARIANT"):
            break
        if is_caps_line(ln) or ln.upper() in STOPS:
            break
        acc.append(ln)
    text = re.sub(r"\s+", " ", " ".join(acc)).strip()
    text = re.split(r"CHAPTER \d|APPENDIX|PART [I1]", text)[0].strip()
    return split_equipment(text)


def parse_entry(name, span, source_page, book):
    span = clean_span(span)
    stops = ["Tool Proficiencies:", "Languages:", "Equipment:", "FEATURE:",
             "SUGGESTED", "VARIANT"]
    skills = parse_skills(seg(span, "Skill Proficiencies:", stops))
    tools = parse_tools(seg(span, "Tool Proficiencies:",
                            ["Languages:", "Equipment:", "FEATURE:",
                             "SUGGESTED", "VARIANT"]))
    langs = fix_lang(seg(span, "Languages:", ["Tool Proficiencies:",
                                              "Equipment:", "FEATURE:",
                                              "SUGGESTED", "VARIANT"]))
    equip = extract_equipment(span)
    feat_name, feat_raw = parse_feature(span)
    return {"name": name, "skills": skills, "tools": tools,
            "languages": langs, "equipment": equip,
            "feature_name": feat_name, "feature_raw": feat_raw,
            "source_page": source_page, "book": book}


def build_spans(found, lines):
    """Map each found heading to its text span using the line index recorded
    at discovery (robust against repeated VARIANT/feature header lines)."""
    order = sorted(found, key=lambda f: f["li"])
    idxs = [f["li"] for f in order] + [len(lines)]
    spans = []
    for f, s, e in zip(order, idxs, idxs[1:]):
        spans.append((f, "\n".join(t for _, t in lines[s:e])))
    return spans


def suggested(e):
    m = {"Acolyte": "d8 personality traits; d6 ideals, bonds, flaws shaped by temple life.",
         "Charlatan": "d6 favorite schemes plus d8/d6 personality, ideal, bond, flaw tables.",
         "Criminal": "d6 specialties plus d8/d6 personality, ideal, bond, flaw tables.",
         "Entertainer": "d10 routines plus d8/d6 personality, ideal, bond, flaw tables.",
         "Folk Hero": "d10 defining events plus d8/d6 personality, ideal, bond, flaw tables.",
         "Guild Artisan": "d20 guild businesses plus d8/d6 personality, ideal, bond, flaw tables.",
         "Hermit": "d8 life-of-seclusion reasons plus d8/d6 personality, ideal, bond, flaw tables.",
         "Noble": "d6/d6 personality, ideal, bond, flaw tables of aristocratic life.",
         "Outlander": "d6 origins plus d8/d6 personality, ideal, bond, flaw tables.",
         "Sage": "d8 specialties plus d8/d6 personality, ideal, bond, flaw tables.",
         "Sailor": "d8 shipboard roles plus d8/d6 personality, ideal, bond, flaw tables.",
         "Soldier": "d6 specialties plus d8/d6 personality, ideal, bond, flaw tables.",
         "Urchin": "d8/d6 personality, ideal, bond, flaw tables of street life."}
    if e["name"] in m:
        return m[e["name"]]
    if e["name"] == "Far Traveler":
        return ("Three d6 tables in the book (why you are here, where you are "
                "from, what you left behind); if random homeland fits poorly, "
                "choose or invent one with your DM.")
    if e.get("variant_of") and e["variant_of"] in m:
        return m[e["variant_of"]] + " (variant uses the same tables)."
    if e["book"] == "sword-coast-adventurer-s-guide":
        base = {"City Watch": "soldier", "Investigator": "soldier",
                "Clan Crafter": "guild artisan", "Cloistered Scholar": "sage",
                "Courtier": "guild artisan", "Faction Agent": "acolyte",
                "Inheritor": "folk hero", "Knight of the Order": "soldier",
                "Mercenary Veteran": "soldier",
                "Urban Bounty Hunter": "criminal",
                "Uthgardt Tribe Member": "outlander",
                "Waterdhavian Noble": "noble"}.get(e["name"], "")
        return "Use the %s background tables (Player's Handbook), adapted." % base
    if e["book"] == "guildmasters-guide-to-ravnica":
        return "Guild-specific d8/d6 personality, ideal, bond, flaw tables in the book."
    if e["name"] == "House Agent":
        return "d8 house roles and d8 personality traits plus d6 ideal, bond, flaw tables in the book."
    if e["book"] == "tomb-of-annihilation":
        return "d6/d6 personality, ideal, bond, flaw tables in the book."
    return ""


def main():
    summaries = load_summaries(UNIT)
    books = sorted(WINDOWS)
    found_all = {}
    lines_all = {}
    for book in books:
        a, z = WINDOWS[book]
        if book == "guildmasters-guide-to-ravnica":
            found, lines = discover_ravnica()
        else:
            found, lines = discover_text(book, a, z)
        found_all[book] = found
        lines_all[book] = lines
        print("%s: discovered %d headings" % (book, len(found)))
        for f in found:
            print("   p%d %s%s" % (f["page"], f["name"],
                  (" (variant of " + f["variant_of"] + ")" if f.get("variant_of") else "")))
    for book in books:
        full = clean_span("\n".join(t for _, t in lines_all[book]))
        cnt = len(re.findall(r"Skill Proficiencies:", full))
        base = sum(1 for f in found_all[book] if not f.get("variant_of"))
        print("%s: Skill Proficiencies labels=%d base entries=%d"
              % (book, cnt, base))
        assert cnt == base, "count mismatch for %s" % book
    entries = []
    for book in books:
        found = found_all[book]
        spans = build_spans(found, lines_all[book])
        by_name = {}
        todo = []
        for f, span in spans:
            e = parse_entry(f["name"], span, f["page"], book)
            e["variant_of"] = f.get("variant_of")
            by_name[e["name"]] = e
            todo.append(e)
        for e in todo:
            if e.get("variant_of"):
                b = by_name.get(e["variant_of"])
                assert b is not None, "base missing for %r" % (e["name"],)
                for k in ("skills", "tools", "languages", "equipment"):
                    if not e[k]:
                        e[k] = list(b[k]) if isinstance(b[k], list) else b[k]
                if not e["feature_name"]:
                    e["feature_name"] = b["feature_name"]
                # Layouts like ToA print the shared feature after the variant
                # block: propagate a variant-span feature up to an empty base.
                if not b["feature_name"] and e["feature_name"]:
                    b["feature_name"] = e["feature_name"]
        # Variant deltas printed as prose in the variant block: the variant
        # keeps all parsed base mechanics except these overrides.
        deltas = {"Investigator": {"skills": ["Insight", "Investigation"]},
                  "Knight": {"feature_name": "Retainers"},
                  # PHB p134: a guild merchant may take navigator's tools or an
                  # extra language instead of artisan's tools, and a mule and
                  # cart instead of the artisan's tools in the equipment.
                  "Guild Merchant": {
                      "tools": ["One type of artisan's tools, or navigator's tools or one extra language instead"],
                      "equipment": ["A set of artisan's tools (one of your choice), or a mule and a cart instead",
                                    "A letter of introduction from your guild",
                                    "A set of traveler's clothes", "A belt pouch containing 15 gp"]},
                  }
        # Equipment the label parser splits or misses (see notes/backgrounds.md).
        equip_fix = {
            # SCAG p152: "a signet, banner or seal representing your place or
            # rank" is one item; the comma split made it two.
            "Knight of the Order": [("A signet", None),
                                    ("Banner or seal representing your place or rank in the order",
                                     "A signet, banner, or seal representing your place or rank in the order")],
        }
        for e in todo:
            for old_item, new_item in equip_fix.get(e["name"], []):
                assert old_item in e["equipment"], (e["name"], old_item)
                i = e["equipment"].index(old_item)
                if new_item is None:
                    del e["equipment"][i]
                else:
                    e["equipment"][i] = new_item
        # PHB p132: a gladiator may replace the musical instrument with an
        # inexpensive but unusual weapon.
        for e in todo:
            if e["name"] == "Gladiator":
                k = e["equipment"].index("A musical instrument (one of your choice)")
                e["equipment"] = list(e["equipment"])
                e["equipment"][k] = ("A musical instrument (one of your choice), or an inexpensive "
                                     "but unusual weapon such as a trident or net instead")
        # ToA p193: a dust digger also keeps one signature item (d8 table).
        for e in todo:
            if e["name"] == "Dust Digger":
                e["equipment"] = list(e["equipment"]) + [
                    "A signature item rolled or chosen from the book's d8 Signature Item table"]
        for e in todo:
            for k, v in deltas.get(e["name"], {}).items():
                e[k] = list(v) if isinstance(v, list) else v
        entries.extend(todo)
    for m in MANUAL:
        entries.append(dict(m))
    out = []
    for e in entries:
        name = e["name"]
        if name not in summaries:
            raise AssertionError("no summary authored for %r" % (name,))
        feat_text = summaries[name]["feature"]
        assert feat_text and len(feat_text.split()) <= 60, name
        summ = summaries[name]["summary"]
        assert summ and len(summ.split()) <= 60, name
        entry = {"name": name, "skills": e["skills"], "tools": e["tools"],
                 "equipment": e["equipment"],
                 "feature": {"name": e["feature_name"], "text": feat_text},
                 "summary": summ,
                 "source": {"book": e["book"], "page": e["source_page"]},
                 "also": []}
        if e["languages"]:
            entry["languages"] = e["languages"]
        if e.get("variant_of"):
            entry["variantOf"] = e["variant_of"]
        sc = suggested(e)
        if sc:
            entry["suggestedCharacteristics"] = sc
        out.append(entry)
    expected = []
    for book in books:
        expected.extend(f["name"] for f in found_all[book])
    expected.extend(m["name"] for m in MANUAL)
    books = sorted(set(books) | {m["book"] for m in MANUAL})
    write_unit("backgrounds", UNIT, books, expected, out)


if __name__ == "__main__":
    main()
