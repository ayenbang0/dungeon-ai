"""Spells slice: Tasha's + SCAG + GGR Encode Thoughts.

Owns every spell fully described in these books. Reprints get a single entry
(source = first/primary book) with the other book in `also`.

EEPC, Volo (Wall of Water) and WGtE (Gust) spells are NOT emitted here any more:
all 43 EEPC spells (and both sidebars) are reprinted in Xanathar's, and the game
catalog keys spells by name, so only the XGtE entry is kept (unit spells-xgte,
with the EEPC/Volo/WGtE pages in its `also`). This parser still reads the EEPC
descriptions and asserts that each one is in REPRINTED_IN_XGTE, so a new or
renamed EEPC spell cannot silently disappear. Chaos Bolt (GGR p68) is likewise
Xanathar-owned. See notes/spells-tasha-eepc-scag-others.md.
"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common
from common import pages, page_blocks_reading_order, write_unit, load_summaries

UNIT = "spells-tasha-eepc-scag-others"

COMBINED_HEAD = re.compile(
    r"^(?:SPELL:\s*)?(.+?)\s*\n\s*((\d)(?:st|nd|rd|th)-level\s+([a-z]+)"
    r"|([A-Z][a-z]+)\s+cantrip)(\s*\(ritual\))?\s*$", re.S)
LVL_LINE = re.compile(
    r"^(\d)(?:st|nd|rd|th)-level\s+([a-z]+)(\s*\(ritual\))?\s*$"
    r"|^([A-Z][a-z]+)\s+cantrip\s*$", re.S)
FOOT = re.compile(r"Chapter \d|CHAPTER \d|^\d+\s*\n| \| Spells$")
ABIL = {"strength": "str", "dexterity": "dex", "constitution": "con",
        "intelligence": "int", "wisdom": "wis", "charisma": "cha"}
CONDS = ["blinded", "charmed", "deafened", "exhaustion", "frightened",
         "grappled", "incapacitated", "invisible", "paralyzed", "petrified",
         "poisoned", "prone", "restrained", "stunned", "unconscious"]
DTYPES = ("acid|cold|fire|force|lightning|necrotic|poison|psychic|radiant|"
          "thunder|bludgeoning|piercing|slashing")


def clean(t):
    t = t.replace("\xad\n", "").replace("\xad", "")
    t = t.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    out = []
    for line in t.split("\n"):
        s = line.strip()
        if s and (not out or out[-1] != s):
            out.append(s)
    return "\n".join(out)


def fixdice(t):
    t = re.sub(r"\bl(\d)", r"1\1", t)      # l8 -> 18 (OCR lowercase L)
    t = re.sub(r"\bl[dD](\d)", r"1d\1", t)  # ld8 -> 1d8
    t = re.sub(r"\bl\s*d\s*(\d)", r"1d\1", t)  # l d8 -> 1d8
    t = re.sub(r"(\dd)l(\d)", r"\g<1>1\g<2>", t)  # 8dl2 -> 8d12
    t = re.sub(r"\bldlO\b", "1d10", t)
    t = re.sub(r"\bO hit points\b", "0 hit points", t)
    t = re.sub(r"(\d) (1\dth|\dth)", r"\1\2", t)  # 1 1th -> 11th
    return t


def norm_name(h):
    return re.sub(r"\s+", " ", h.replace("’", "'")).strip()


def is_caps_name(t):
    if len(t) > 64 or "." in t or "CHAPTER" in t:
        return False
    letters = re.sub(r"[^A-Za-z]", "", t)
    if not letters or any(c.islower() for c in letters):
        return False
    return True


def parse_sections(book, first, last, lo=8.0, hi=10.1, stops=()):
    raw = []
    cur = None

    def flush():
        nonlocal cur
        if cur and "Range:" in cur["stat"]:
            raw.append(cur)
        cur = None

    for p in pages(book):
        if not (first <= p["page"] <= last):
            continue
        blks = page_blocks_reading_order(p)
        i = 0
        while i < len(blks):
            b = blks[i]
            t = clean(b["text"])
            nxt = clean(blks[i + 1]["text"]) if i + 1 < len(blks) else ""
            m = COMBINED_HEAD.match(t)
            if m and m.group(1).strip() and len(m.group(1).strip()) < 70:
                flush()
                cur = {"page": p["page"], "head": m.group(1).strip(),
                       "lvl": m.group(2).strip(), "stat": "", "body": []}
                i += 1
                continue
            if is_caps_name(t) and LVL_LINE.match(nxt):
                flush()
                cur = {"page": p["page"], "head": t.strip(),
                       "lvl": nxt.strip(), "stat": "", "body": []}
                i += 2
                continue
            if cur is not None and re.search(r"At Higher Levels\.", t):
                hm = re.search(r"At Higher Levels\..*", t, re.S)
                cur["body"].append(clean(" " + hm.group(0).replace("­", "")))
                i += 1
                continue
            if cur is not None:
                if any(t.startswith(s) for s in stops):
                    flush()
                elif FOOT.search(t):
                    pass  # page footer mid-spell: ignore, spell may continue
                elif lo <= b["size"] <= hi or (t.startswith("•") and b["size"] >= 2.5):
                    need = ("Casting Time:" in cur["stat"] and "Range:" in cur["stat"]
                            and "Components:" in cur["stat"] and "Duration:" in cur["stat"])
                    if not need and ("Casting Time:" in t or cur["stat"]):
                        cur["stat"] += ("\n" if cur["stat"] else "") + t
                    elif need:
                        cur["body"].append(t)
                    # else: pre-stat non-stat block (intro/sidebar) -> ignore
                # else: wrong-size block (sidebar art text etc.) -> ignore
            i += 1
    flush()
    return raw


def split_stat(sp):
    st = fixdice(sp["stat"])
    st = re.sub(r"\s+", " ", st)
    out = {}
    for label, nxt in [("Casting Time", "Range"), ("Range", "Components"),
                       ("Components", "Duration"), ("Duration", None)]:
        pat = re.escape(label) + r":\s*(.*?)" + (r"(?=\s*" + nxt + r":)" if nxt else r"$")
        m = re.search(pat, st)
        out[label] = m.group(1).strip() if m else ""
    return out


def parse_components(s):
    v = bool(re.search(r"\bV\b", s))
    som = bool(re.search(r"\bS\b", s))
    m = re.search(r"M\s*\((.*)\)", s)
    return v, som, (m.group(1).strip() if m else None)


def mechanics_of(desc, higher):
    m = {}
    low = desc.lower()
    if "make a ranged spell attack" in low or "ranged spell attacks" in low:
        m["attack"] = "ranged"
    elif "make a melee spell attack" in low or "melee spell attacks" in low:
        m["attack"] = "melee"
    sm = re.search(r"(strength|dexterity|constitution|intelligence|wisdom|charisma)"
                   r" saving throw", low)
    if sm:
        m["save"] = ABIL[sm.group(1)]
        if "half as much damage" in low or "half damage" in low:
            m["saveEffect"] = "half damage"
        elif re.search(r"(takes no damage|is unaffected|negates|no effect)", low):
            m["saveEffect"] = "negates"
    seen = []
    for dm in re.finditer(r"(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+(" + DTYPES + r") damage", low):
        dice = re.sub(r"\s+", "", dm.group(1))
        if [dice, dm.group(2)] not in seen:
            seen.append([dice, dm.group(2)])
    # reversed order: "takes <type> damage equal to <dice>" (e.g. Magic Stone)
    for dm in re.finditer(r"(" + DTYPES + r") damage equal to (\d+d\d+)", low):
        if [dm.group(2), dm.group(1)] not in seen:
            seen.append([dm.group(2), dm.group(1)])
    if seen:
        m["damage"] = [{"dice": d, "type": t} for d, t in seen]
    hm = re.search(r"(?:regain|restore|heal)[^.]{0,80}?(\d+d\d+)", low)
    if hm:
        m["healing"] = hm.group(1)
    am = re.search(r"(\d+)-foot (radius|cube|line|sphere|cone|cylinder|square)", low)
    if am:
        m["area"] = "%s-foot %s" % (am.group(1), am.group(2))
    else:
        am = re.search(r"line (\d+) feet long", low)
        if am:
            m["area"] = "%s-foot line" % am.group(1)
    per = re.search(r"(\d+d\d+) for each slot level above", (higher or "").lower())
    cant = []
    if higher:
        for pm in re.finditer(r"\(([^)]*)\)", higher):
            for d in re.findall(r"\d+d\d+", pm.group(1)):
                if d not in cant:
                    cant.append(d)
    if per or cant:
        sc = {}
        if per:
            sc["perSlotLevelDice"] = per.group(1)
        if cant:
            sc["cantripTiers"] = cant
        m["scaling"] = sc
    conds = [c for c in CONDS if re.search(r"\b" + c + r"\b", low)]
    if conds:
        m["conditions"] = conds
    return m


def entry_from(sp, book, page, classes, also):
    name = norm_name(sp["head"])
    if not re.search(r"[a-z]", name):
        name = name.title()  # Tasha/SCAG/GGR headings print in all caps
        name = re.sub(r"\bOf\b", "of", name)
        name = re.sub(r"\bThe\b", "the", name)
        name = re.sub(r"'S\b", "'s", name)
    lvl_txt = sp["lvl"]
    mm = re.match(r"^(\d)(?:st|nd|rd|th)-level\s+([a-z]+)", lvl_txt)
    mc = re.match(r"^([A-Z][a-z]+)\s+cantrip", lvl_txt)
    level, school = (int(mm.group(1)), mm.group(2)) if mm else (0, mc.group(1).lower())
    ritual = "(ritual)" in lvl_txt
    st = split_stat(sp)
    assert st["Casting Time"] and st["Range"] and st["Duration"], (name, st)
    v, s, mat = parse_components(st["Components"])
    body = fixdice(" ".join(re.sub(r"\s+", " ", x) for x in sp["body"]))
    parts = re.split(r"At Higher Levels\.\s*", body, maxsplit=1)
    desc = re.split(r"Armor Class|Hit Points|Challenge -|Damage Immunit|Damage Resist|Condition Immunit|Senses darkvision|Languages |Multiattack|Melee Weapon Attack|Ranged Spell Attack|Speed \d+ ft\.", parts[0], maxsplit=1)[0]
    if name.startswith("Summon "):  # spirit stat-block fragments leak into reading order
        desc = re.split(r"Shortsword|hit, reach|one target|Hit: |Mirthful|Fuming|Tricksy|Fey Step|Death Throes|Devil.s Sight|Magic Resistance|Hurl Flame|Deathly Touch|Grave Bolt|Rotting Claw|Festering Aura|Incorporeal Passage|Chilling Rend|Dreadful Scream|Shadow Stealth|Terror Frenzy|Weight of Sorrow|Whispering Aura|Regeneration|Claws|Eye Ray|Psychic Slam|Radiant Bow|Radiant Mace|Healing Touch|Berserk Lashing|Heated Body|Stony Lethargy|Amorphous Form|Flyby|Pack Tactics|Water Breathing|Maul\.|Slam|Senses |Languages |Challenge |Proficiency Bonus|Damage |Condition |incapacitated,|Speed \d", desc, maxsplit=1)[0]
        desc = re.sub(r",? (and |but )?it takes its turn immediately after yours\.?\s*$", ".", desc)
        desc = re.sub(r"shares your initiative\s*$", "shares your initiative count.", desc)
    desc = re.sub(r"BON ?U ?S ?A ?C ?T ?I ?O ?N ?S", " ", desc)  # floating table headers
    desc = re.sub(r"A ?C ?T ?I ?O ?N ?S", " ", desc)
    desc = re.sub(r"\s+", " ", desc).strip()
    higher = fixdice(parts[1]).strip() if len(parts) > 1 else None
    if higher:
        higher = re.split(r"Armor Class|Hit Points|Challenge -|Damage Immunit|Senses darkvision|Languages |Multiattack|Melee Weapon Attack|Ranged Spell Attack", higher, maxsplit=1)[0]
        higher = re.sub(r"BON ?U ?S ?A ?C ?T ?I ?O ?N ?S", " ", higher)
        higher = re.sub(r"A ?C ?T ?I ?O ?N ?S", " ", higher)
        higher = re.sub(r"\s+", " ", higher).strip()
    e = {
        "name": name, "aliases": [], "level": level, "school": school,
        "castingTime": st["Casting Time"], "ritual": ritual,
        "range": st["Range"],
        "components": {"v": v, "s": s, **({"m": mat} if mat else {})},
        "duration": st["Duration"],
        "concentration": st["Duration"].lower().startswith("concentration"),
        "classes": classes, "summary": "",
        "mechanics": mechanics_of(desc, higher),
        "source": {"book": book, "page": page}, "also": also,
    }
    return e, desc, higher


# ---------------- book-specific drivers ----------------

def eepc_classes():
    """Invert EEPC chapter spell lists (pp12-14) into spell -> classes."""
    classes = {}
    cur = "Bard"  # first list on p12 precedes any class heading: Bard's list
    for p in pages("elemental-evil-player-s-companion"):
        if not 12 <= p["page"] <= 14:
            continue
        for b in page_blocks_reading_order(p):
            t = clean(b["text"])
            mh = re.match(r"^(Bard|Cleric|Druid|Paladin|Ranger|Sorcerer|Warlock|Wizard) Spells$", t)
            if mh:
                cur = mh.group(1)
                continue
            if abs(b["size"] - 8.5) < 0.01:
                for line in t.split("\n"):
                    nm = norm_name(re.sub(r"\s*\(.*\)\s*$", "", line))
                    if nm and "Level" not in nm:
                        classes.setdefault(nm.lower(), set()).add(cur)
    return {k: sorted(v) for k, v in classes.items()}


def tasha_table():
    """Independent table parse of Tasha p106: (row names, rituals, classes)."""
    p106 = {p["page"]: p for p in pages("tasha-s-cauldron-of-everything")}[106]
    vals = [clean(b["text"]) for b in p106["blocks"] if abs(b["size"] - 8.1) < 0.01]
    rows, rit, kls = [], [], []
    for t in vals:
        if re.match(r"^(0|l st|\dth|\dnd|\drd|\dst)\s*\n", t):
            rows.append(t.split("\n")[1].strip())
        elif t in ("Yes", "No"):
            rit.append(t)
        else:
            kls.append(t)
    assert len(rows) == 21, rows
    assert len(rit) == 21 and len(kls) == 21, (len(rit), len(kls))
    return rows, rit, kls


def eepc_expected():
    """Independent: spell names from EEPC chapter lists (pp12-14)."""
    out = set()
    for p in pages("elemental-evil-player-s-companion"):
        if not 12 <= p["page"] <= 14:
            continue
        for b in page_blocks_reading_order(p):
            if abs(b["size"] - 8.5) < 0.01:
                for line in clean(b["text"]).split("\n"):
                    nm = norm_name(re.sub(r"\s*\(.*\)\s*$", "", line))
                    if nm and "Level" not in nm:
                        out.add(nm)
    return out


# EEPC spells, all reprinted in XGtE pp151-171 (emitted by spells-xgte.py).
REPRINTED_IN_XGTE = {
    "abi-dalzim's horrid wilting", "absorb elements", "aganazzar's scorcher", "beast bond",
    "bones of the earth", "catapult", "control flames", "control winds", "create bonfire",
    "dust devil", "earth tremor", "earthbind", "elemental bane", "erupting earth",
    "flame arrows", "frostbite", "gust", "ice knife", "immolation", "investiture of flame",
    "investiture of ice", "investiture of stone", "investiture of wind", "maelstrom",
    "magic stone", "maximilian's earthen grasp", "melf's minute meteors", "mold earth",
    "primordial ward", "pyrotechnics", "shape water", "skywrite", "snilloc's snowball swarm",
    "storm sphere", "thunderclap", "tidal wave", "transmute rock", "vitriolic sphere",
    "wall of sand", "wall of water", "warding wind", "watery sphere", "whirlwind",
}
TASHA_ALSO_PAGE = {"booming blade": 107, "green-flame blade": 108,
                     "lightning lure": 108, "sword burst": 116}
CLASSES = ["Artificer", "Bard", "Cleric", "Druid", "Paladin", "Ranger",
           "Sorcerer", "Warlock", "Wizard"]


def build():
    sums = load_summaries(UNIT)
    bykey = {}

    def add(e, desc, higher):
        s = sums.get(e["name"], {})
        e["summary"] = s.get("summary", "")
        if higher is not None:
            e["higherLevels"] = s.get("higher", "")
        e.pop("_higher_raw", None)
        assert e["name"].lower() not in bykey, e["name"]
        bykey[e["name"].lower()] = (e, desc, higher)

    # ---- EEPC: read pp15-24 only to check every spell is an XGtE reprint ----
    eepc_names = {norm_name(sp["head"]).lower()
                  for sp in parse_sections("elemental-evil-player-s-companion", 15, 24)}
    assert eepc_names == REPRINTED_IN_XGTE, sorted(eepc_names ^ REPRINTED_IN_XGTE)
    assert {n.lower() for n in eepc_expected()} == REPRINTED_IN_XGTE

    # ---- Tasha table (independent expected source) + descriptions ----
    t_rows, t_rit, t_kls = tasha_table()
    tasha_raw = parse_sections("tasha-s-cauldron-of-everything", 107, 117,
                               stops=("PERSONALIZING SPELLS",))
    assert len(tasha_raw) == 21, len(tasha_raw)
    tasha_by_name = {norm_name(sp["head"]).lower(): sp for sp in tasha_raw}
    scag_raw = parse_sections("sword-coast-adventurer-s-guide", 143, 144)
    assert len(scag_raw) == 4, len(scag_raw)
    for sp in scag_raw:
        key = norm_name(sp["head"]).lower()
        e, d, h = entry_from(sp, "sword-coast-adventurer-s-guide", sp["page"],
                             ["Sorcerer", "Warlock", "Wizard"],
                             [{"book": "tasha-s-cauldron-of-everything",
                               "page": TASHA_ALSO_PAGE[key]}])
        add(e, d, h)
    for row, rit, kls in zip(t_rows, t_rit, t_kls):
        if row.lower() in TASHA_ALSO_PAGE:
            # SCAG reprint: single entry sourced to SCAG. Tasha's p106 table is the
            # later class list for these four cantrips and adds Artificer to SCAG's
            # Sorcerer/Warlock/Wizard (checked on the p106 page image), so the entry
            # gets the union, as XGtE's lists win over EEPC's for its reprints.
            e = bykey[row.lower()][0]
            extra = [c.strip().capitalize() for c in kls.split(",")]
            assert all(c in CLASSES for c in extra), extra
            e["classes"] = sorted(set(e["classes"]) | set(extra))
            continue
        sp = tasha_by_name[row.lower()]
        classes = [c.strip().capitalize() for c in kls.split(",")]
        assert all(c in CLASSES for c in classes), classes
        e, d, h = entry_from(sp, "tasha-s-cauldron-of-everything", sp["page"],
                             classes, [])
        assert rit == ("Yes" if e["ritual"] else "No"), (row, rit)
        add(e, d, h)

    # ---- GGR Encode Thoughts (p48 sidebar); Chaos Bolt excluded (XGE-owned) ----
    ggr_raw = parse_sections("guildmasters-guide-to-ravnica", 48, 48,
                             stops=("SUGGESTED CHARACTERISTICS",))
    assert len(ggr_raw) == 1, len(ggr_raw)
    e, d, h = entry_from(ggr_raw[0], "guildmasters-guide-to-ravnica", 48, [], [])
    assert e["name"] == "Encode Thoughts", e["name"]
    add(e, d, h)

    entries = [v[0] for v in bykey.values()]

    # ---- authored mechanics corrections (summaries "mech": key -> value, None drops the key);
    # each is checked against the page, see notes ----
    for e in entries:
        for k, v in (sums.get(e["name"], {}).get("mech") or {}).items():
            if v is None:
                e["mechanics"].pop(k, None)
            else:
                e["mechanics"][k] = v

    # ---- expected: built from each book's OWN lists, not the entry parser ----
    raw_exp = (list(t_rows)                       # Tasha p106 table column
               + ["Booming Blade", "Green-Flame Blade", "Lightning Lure",
                  "Sword Burst"]                 # SCAG cantrip section headings
               + ["Encode Thoughts"])            # GGR Dimir guild table p47
    seen, expected = set(), []  # case-insensitive dedupe (EEPC: 'Wall of water')
    for n in raw_exp:
        if n.lower() not in seen:
            seen.add(n.lower())
            expected.append(n)
    write_unit("spells", UNIT,
               ["tasha-s-cauldron-of-everything",
                "sword-coast-adventurer-s-guide",
                "guildmasters-guide-to-ravnica"],
               expected, entries)


if __name__ == "__main__":
    build()
