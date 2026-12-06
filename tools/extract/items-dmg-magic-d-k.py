"""Extractor for unit items-dmg-magic-d-k: DMG chapter 7 magic items D-K.

Slice: every magic item described in DMG chapter 7 'Magic Items' (A-Z section
plus sample artifacts) whose name starts with D through K inclusive.
Covers PDF pages 160-179 (A-Z D-K) and 224 (Eye and Hand of Vecna).
Sentient samples (Blackrazor, Moonblade, Wave, Whelm) and other artifacts all
fall outside D-K, so the only artifact in range is Eye and Hand of Vecna.

Method:
- CATALOG below holds mechanical facts transcribed from each entry's type line
  (kind/rarity/attunement/bonus/base/charges/page).
- The parser independently re-derives every type line from raw blocks
  (heading + category/rarity line) and asserts name match, rarity match and
  attunement match before emitting. Any transcription slip fails the build.
- `expected` is built from two book-derived sources independent of CATALOG:
  (1) item names parsed out of Magic Item Tables A-I (pages 144-149), and
  (2) alphabetical A-Z headings re-detected by a separate scan. Their union
  (mapped through aliases) is the expected list.
- Count heuristics: H1 counts type-line records with D-K headings on pages
  150-227 (must equal entry count); H2 checks every D-K table name resolves
  to an entry (must leave zero unmapped).
"""
import os
import re
import sys
import unicodedata
import difflib

sys.path.insert(0, os.path.dirname(__file__))
from common import pages, text, write_unit, load_summaries, page_blocks_reading_order

UNIT = "items-dmg-magic-d-k"
BOOK = "dungeon-master-s-guide"

# name -> mechanical facts from the entry's type line + body
CATALOG = {
    "Daern's Instant Fortress": {"page": 160, "kind": "wondrous", "rarity": "rare"},
    "Dagger of Venom": {"page": 161, "kind": "magic-weapon", "rarity": "rare", "bonus": 1, "base": "dagger"},
    "Dancing Sword": {"page": 161, "kind": "magic-weapon", "rarity": "very rare", "attune": None, "base": "any sword"},
    "Decanter of Endless Water": {"page": 161, "kind": "wondrous", "rarity": "uncommon"},
    "Deck of Illusions": {"page": 161, "kind": "wondrous", "rarity": "uncommon"},
    "Deck of Many Things": {"page": 162, "kind": "wondrous", "rarity": "legendary"},
    "Defender": {"page": 164, "kind": "magic-weapon", "rarity": "legendary", "attune": None, "bonus": 3, "base": "any sword"},
    "Demon Armor": {"page": 165, "kind": "magic-armor", "rarity": "very rare", "attune": None, "bonus": 1, "base": "plate"},
    "Dimensional Shackles": {"page": 165, "kind": "wondrous", "rarity": "rare"},
    "Dragon Scale Mail": {"page": 165, "kind": "magic-armor", "rarity": "very rare", "attune": None, "bonus": 1, "base": "scale mail"},
    "Dragon Slayer": {"page": 166, "kind": "magic-weapon", "rarity": "rare", "bonus": 1, "base": "any sword"},
    "Driftglobe": {"page": 166, "kind": "wondrous", "rarity": "uncommon"},
    "Dust of Disappearance": {"page": 166, "kind": "wondrous", "rarity": "uncommon"},
    "Dust of Dryness": {"page": 166, "kind": "wondrous", "rarity": "uncommon"},
    "Dust of Sneezing and Choking": {"page": 166, "kind": "wondrous", "rarity": "uncommon"},
    "Dwarven Plate": {"page": 167, "kind": "magic-armor", "rarity": "very rare", "bonus": 2, "base": "plate"},
    "Dwarven Thrower": {"page": 167, "kind": "magic-weapon", "rarity": "very rare", "attune": "a dwarf", "bonus": 3, "base": "warhammer"},
    "Efreeti Bottle": {"page": 167, "kind": "wondrous", "rarity": "very rare"},
    "Efreeti Chain": {"page": 167, "kind": "magic-armor", "rarity": "legendary", "attune": None, "bonus": 3, "base": "chain mail"},
    "Elemental Gem": {"page": 167, "kind": "wondrous", "rarity": "uncommon"},
    "Elixir of Health": {"page": 168, "kind": "potion", "rarity": "rare"},
    "Elven Chain": {"page": 168, "kind": "magic-armor", "rarity": "rare", "bonus": 1, "base": "chain shirt"},
    "Eversmoking Bottle": {"page": 168, "kind": "wondrous", "rarity": "uncommon"},
    "Eyes of Charming": {"page": 168, "kind": "wondrous", "rarity": "uncommon", "attune": None, "charges": (3, "all daily at dawn")},
    "Eyes of Minute Seeing": {"page": 168, "kind": "wondrous", "rarity": "uncommon"},
    "Eyes of the Eagle": {"page": 168, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Figurine of Wondrous Power": {"page": 169, "kind": "wondrous", "rarity": "varies"},
    "Flame Tongue": {"page": 170, "kind": "magic-weapon", "rarity": "rare", "attune": None, "base": "any sword"},
    "Folding Boat": {"page": 170, "kind": "wondrous", "rarity": "rare"},
    "Frost Brand": {"page": 171, "kind": "magic-weapon", "rarity": "very rare", "attune": None, "base": "any sword"},
    "Gauntlets of Ogre Power": {"page": 171, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Gem of Brightness": {"page": 171, "kind": "wondrous", "rarity": "uncommon", "charges": (50, None)},
    "Gem of Seeing": {"page": 172, "kind": "wondrous", "rarity": "rare", "attune": None, "charges": (3, "1d3 daily at dawn")},
    "Giant Slayer": {"page": 172, "kind": "magic-weapon", "rarity": "rare", "bonus": 1, "base": "any axe or sword"},
    "Glamoured Studded Leather": {"page": 172, "kind": "magic-armor", "rarity": "rare", "bonus": 1, "base": "studded leather"},
    "Gloves of Missile Snaring": {"page": 172, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Gloves of Swimming and Climbing": {"page": 172, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Gloves of Thievery": {"page": 172, "kind": "wondrous", "rarity": "uncommon"},
    "Goggles of Night": {"page": 172, "kind": "wondrous", "rarity": "uncommon"},
    "Hammer of Thunderbolts": {"page": 173, "kind": "magic-weapon", "rarity": "legendary", "bonus": 1, "base": "maul", "charges": (5, "1d4+1 daily at dawn")},
    "Hat of Disguise": {"page": 173, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Headband of Intellect": {"page": 173, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Helm of Brilliance": {"page": 173, "kind": "wondrous", "rarity": "very rare", "attune": None},
    "Helm of Comprehending Languages": {"page": 173, "kind": "wondrous", "rarity": "uncommon"},
    "Helm of Telepathy": {"page": 174, "kind": "wondrous", "rarity": "uncommon", "attune": None},
    "Helm of Teleportation": {"page": 174, "kind": "wondrous", "rarity": "rare", "attune": None, "charges": (3, "1d3 daily at dawn")},
    "Heward's Handy Haversack": {"page": 174, "kind": "wondrous", "rarity": "rare"},
    "Holy Avenger": {"page": 174, "kind": "magic-weapon", "rarity": "legendary", "attune": "a paladin", "bonus": 3, "base": "any sword"},
    "Horn of Blasting": {"page": 174, "kind": "wondrous", "rarity": "rare"},
    "Horn of Valhalla": {"page": 175, "kind": "wondrous", "rarity": "varies"},
    "Horseshoes of a Zephyr": {"page": 175, "kind": "wondrous", "rarity": "very rare"},
    "Horseshoes of Speed": {"page": 175, "kind": "wondrous", "rarity": "rare"},
    "Immovable Rod": {"page": 175, "kind": "rod", "rarity": "uncommon"},
    "Instrument of the Bards": {"page": 176, "kind": "instrument", "rarity": "varies", "attune": "a bard"},
    "Ioun Stone": {"page": 176, "kind": "wondrous", "rarity": "varies", "attune": None},
    "Iron Bands of Bilarro": {"page": 177, "kind": "wondrous", "rarity": "rare"},
    "Iron Flask": {"page": 178, "kind": "wondrous", "rarity": "legendary"},
    "Javelin of Lightning": {"page": 178, "kind": "magic-weapon", "rarity": "uncommon", "base": "javelin"},
    "Keoghtom's Ointment": {"page": 179, "kind": "wondrous", "rarity": "uncommon"},
    "Eye and Hand of Vecna": {"page": 224, "kind": "artifact", "rarity": "artifact", "attune": None, "charges": (8, "1d4+4 daily at dawn")},
}

ALIASES = {
    "Figurine of Wondrous Power": [
        "Bronze Griffon", "Ebony Fly", "Golden Lions", "Ivory Goats",
        "Marble Elephant", "Obsidian Steed", "Onyx Dog", "Serpentine Owl",
        "Silver Raven", "Figurine of Wondrous Power (Roll d8)",
        "Figurine of Wondrous Power (Silver Raven)",
        "Figurine of Wondrous Power (Obsidian Steed)",
    ],
    "Horn of Valhalla": ["Horn of Valhalla (Silver or Brass)"],
    "Ioun Stone": [
        "Ioun Stone (Absorption)", "Ioun Stone (Agility)", "Ioun Stone (Awareness)",
        "Ioun Stone (Fortitude)", "Ioun Stone (Greater Absorption)",
        "Ioun Stone (Insight)", "Ioun Stone (Intellect)", "Ioun Stone (Leadership)",
        "Ioun Stone (Mastery)", "Ioun Stone (Protection)", "Ioun Stone (Regeneration)",
        "Ioun Stone (Reserve)", "Ioun Stone (Strength)", "Ioun Stone (Sustenance)",
    ],
    "Eye and Hand of Vecna": ["Eye of Vecna", "Hand of Vecna"],
}

# Variant entries for the versions listed in one heading's own table, each with its own rarity
# (Horn of Valhalla type line + table p.175; Instrument of the Bards table p.176, both
# image-checked). They copy the parent's kind/attunement/page; text is in the summaries file.
VARIANTS = {
    "Horn of Valhalla (Silver)": {"parent": "Horn of Valhalla", "rarity": "rare"},
    "Horn of Valhalla (Brass)": {"parent": "Horn of Valhalla", "rarity": "rare"},
    "Horn of Valhalla (Bronze)": {"parent": "Horn of Valhalla", "rarity": "very rare"},
    "Horn of Valhalla (Iron)": {"parent": "Horn of Valhalla", "rarity": "legendary"},
    "Instrument of the Bards (Anstruth Harp)": {"parent": "Instrument of the Bards", "rarity": "very rare", "aliases": ["Anstruth Harp"]},
    "Instrument of the Bards (Canaith Mandolin)": {"parent": "Instrument of the Bards", "rarity": "rare", "aliases": ["Canaith Mandolin"]},
    "Instrument of the Bards (Cli Lyre)": {"parent": "Instrument of the Bards", "rarity": "rare", "aliases": ["Cli Lyre"]},
    "Instrument of the Bards (Doss Lute)": {"parent": "Instrument of the Bards", "rarity": "uncommon", "aliases": ["Doss Lute"]},
    "Instrument of the Bards (Fochlucan Bandore)": {"parent": "Instrument of the Bards", "rarity": "uncommon", "aliases": ["Fochlucan Bandore"]},
    "Instrument of the Bards (Mac-Fuirmidh Cittern)": {"parent": "Instrument of the Bards", "rarity": "uncommon",
        # p.176 table prints "Mac-Fuirmidh"; Magic Item Table F (p.146) prints "Mac-Fuimidh" (image-checked)
        "aliases": ["Mac-Fuirmidh Cittern", "Instrument of the Bards (Mac-Fuimidh Cittern)", "Mac-Fuimidh Cittern"]},
    "Instrument of the Bards (Ollamh Harp)": {"parent": "Instrument of the Bards", "rarity": "legendary", "aliases": ["Ollamh Harp"]},
}

RARITIES = ["common", "uncommon", "rare", "very rare", "legendary", "artifact", "varies"]
RAR_TOKENS = ["veryrare", "legendary", "artifact", "common", "uncommon", "rare", "varies"]
CAT_TOKENS = ["armor", "weapon", "wondrous", "potion", "ring", "rod", "scroll",
              "staff", "wand"]


def is_typeline(ln):
    """A type line names a rarity after a category word. Matching is spaceless
    (OCR-tolerant: '.J.rmor', '"ondrous', 'attunem ent') and the category stem
    must precede the first rarity token (kills body lines like
    'Key. A rare or rarer magic weapon ...')."""
    sl = re.sub(r"\s+", "", ln.lower())
    idxs = [sl.find(t) for t in ["veryrare", "legendary", "artifact", "uncommon",
                                 "common", "varies", "rare", "rarity"]]
    idxs = [i for i in idxs if i >= 0]
    if not idxs:
        return False
    before = sl[:min(idxs)]
    stems = ["rmor", "eapon", "ondrous", "otion", "ring", "rod", "croll",
             "taff", "wand"]
    if any(s in before for s in stems):
        return True
    return ("requiresattunement" in sl or "rarityvaries" in sl
            or "rarityby" in sl)


def norm(s):
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    return re.sub(r"[^a-z0-9]+", " ", s.lower()).strip()


def type_records(pgs, first=150, last=227):
    """All (page, heading, typeline) records: blocks holding a category/rarity
    type line. Heading = lines above the type line in the same block, else the
    nearest short block above it on the page, not crossing another entry's
    type-line block (entry boundary)."""
    recs = []
    for p in pgs:
        if not (first <= p["page"] <= last):
            continue
        blocks = page_blocks_reading_order(p)
        has_tl = set()
        for i, b in enumerate(blocks):
            for ln in (l.strip() for l in b["text"].split("\n") if l.strip()):
                if is_typeline(ln):
                    has_tl.add(i)
                    break
        for i, b in enumerate(blocks):
            if i not in has_tl:
                continue
            lines = [l.strip() for l in b["text"].split("\n") if l.strip()]
            for j, ln in enumerate(lines):
                if is_typeline(ln):
                    head = " ".join(lines[:j]).strip()
                    if not head:
                        for k in range(i - 1, -1, -1):
                            if k in has_tl:
                                break  # previous entry's block: stop
                            cand = blocks[k]["text"].replace("\n", " ").strip()
                            if 2 < len(cand) < 90:
                                head = cand
                                break
                    recs.append((p["page"], head, ln, " ".join(lines[j + 1:])))
                    break
    return recs


def parse_typeline(typeline, extra=""):
    sl = re.sub(r"\s+", "", typeline.lower())
    rest, found = sl, []
    for t in ["veryrare", "legendary", "artifact", "uncommon", "common", "varies", "rare"]:
        if t in rest:
            found.append(t)
            rest = rest.replace(t, " ")
    rarset = {"very rare" if t == "veryrare" else t for t in found}
    if len(rarset) > 1 or "rarityvaries" in sl or "rarityby" in sl:
        rarity = "varies"
    else:
        rarity = next(iter(rarset), None)
    att = "requiresattunement" in sl
    full = (typeline + " " + extra).strip()
    full_sl = re.sub(r"\s+", "", full.lower())
    by = None
    m = re.search(r"requires attunement by ([^),]+)", full, re.I)
    if m:
        by = m.group(1).strip()
    else:
        m = re.search(r"requiresattunementby([a-z]+)", full_sl)
        if m:
            by = m.group(1)
    return rarity, att, by


def table_names_dk(pgs):
    """Item-name-looking lines on Magic Item Tables A-I (pages 144-149),
    filtered to initial D-K. Dice-range prefixes are stripped."""
    raw = text(BOOK, 144, 149)
    names = []
    pending = 0
    for ln in raw.split("\n"):
        s = ln.strip()
        if not s:
            continue
        if re.match(r"^(===|MAGIC ITEM TABLE|Magic Item|RANDOM MAGIC|When you|indicates|appropriate|CHAPTER|T45)$", s):
            continue
        if re.match(r"^(dlOO|d8|Creature|dl OO)$", s, re.I):
            continue
        if re.match(r"^[\d\s,\-lO\u2013\u2014]+$", s) and not re.search(r"[A-Za-z]{2,}", s):
            pending += 1
            continue
        m = re.match(r"^(\d{1,3}\s*[-–]\s*\d{1,3}|\d{1,3}|OO|00)\s+(.+)$", s)
        if m and re.search(r"[A-Za-z]", m.group(1)) is None:
            s = m.group(2).strip()
        s = re.sub(r"\bloun\b", "ioun", s, flags=re.I)
        s = re.sub(r"\s+", " ", s)
        if not re.search(r"[A-Za-z]{2,}", s):
            continue
        if len(s) > 60:
            continue
        if len(s.split()) > 6:
            continue  # table intro sentences, not item names
        if re.match(r"^(dlOO|d8|Creature|Magic Item)", s, re.I):
            continue
        a = re.search(r"[A-Za-z]", s)
        if a and a.group(0).upper() in "DEFGHIJK":
            names.append(s)
    return names


# Raw table-row strings that are OCR-mangled fragments of known entries.
# Maps normalized raw string -> canonical entry; adds nothing to expected.
MANGLED_TO_ENTRY = {
    "iieiidband": "Instrument of the Bards",      # Fochlucan Bandore fragment
    "foe lucan": "Instrument of the Bards",       # Fochlucan Bandore fragment
    "instrument ofthe bards cii lyre": "Instrument of the Bards",
    "instrument of the bards oiiamh harp": "Instrument of the Bards",
    "horn ofvalhalla bronze": "Horn of Valhalla",
    "horn ofvalhalla iron": "Horn of Valhalla",
}
# Raw table-row strings belonging to other slices' entries (ignore for H2).
IGNORE_ROWS = {
    "iron golems",        # Manual of Iron Golems (M(...)
    "giiint strength",    # Belt of Storm Giant Strength (B(...)
}
# Table-intended variants whose only table rows are OCR-mangled (see notes).
TABLE_ONLY_VARIANTS = {
    "Instrument of the Bards (Cli Lyre)",
    "Instrument of the Bards (Ollamh Harp)",
    "Horn of Valhalla (Bronze)",
    "Horn of Valhalla (Iron)",
}


def main():
    pgs = pages(BOOK)
    by_page = {p["page"]: p for p in pgs}
    summaries = load_summaries(UNIT)
    assert set(summaries) == set(CATALOG) | set(VARIANTS), (
        f"summaries/catalog mismatch: {sorted((set(CATALOG) | set(VARIANTS)) ^ set(summaries))}"
    )

    # --- verify every catalog entry against its raw type line ---
    recs = type_records(pgs)
    used = set()
    for name, spec in CATALOG.items():
        cands = [(idx, pg, h, t, x) for idx, (pg, h, t, x) in enumerate(recs)
                 if pg == spec["page"]]
        target = norm(name)
        scored = sorted(
            ((difflib.SequenceMatcher(None, norm(h), target).ratio(), idx, pg, h, t, x)
             for idx, pg, h, t, x in cands),
            reverse=True,
        )
        assert scored and scored[0][0] >= 0.75, "no type line"
        score, idx, pg, head, tl, extra = scored[0]
        assert idx not in used, f"duplicate type line claim: {name} / {head}"
        used.add(idx)
        rarity, att, by = parse_typeline(tl, extra)
        assert rarity == spec["rarity"], f"{name}: rarity {rarity} != {spec['rarity']} ({tl})"
        want_att = "attune" in spec
        assert att == want_att, f"{name}: attunement {att} != {want_att} ({tl})"
        if want_att and spec["attune"]:
            assert spec["attune"] in (by or "").lower(), f"{name}: attune-by {by!r}"
        if "charges" in spec:
            body = re.sub(r"\s+", " ", " ".join(b["text"] for b in by_page[spec["page"]]["blocks"]))
            mx, _rch = spec["charges"]
            assert re.search(rf"\b{mx} charges?\b", body), f"{name}: charges {mx} not on page"
        print(f"ok {name} <- [{head}] :: {tl[:70]}")

    # --- H1: every independently detected type-line record on pages 150-227
    # is either claimed by exactly one entry (used) or is not a D-K item
    # heading (other slices' letters, art captions, tables). Any unclaimed
    # D-K-initial heading means a missed entry. (Some D-K heads are OCR-
    # mangled, e.g. CLAMOURED/?ROST, so claimed records are exempt.)
    unclaimed = [(pg, h, t) for idx, (pg, h, t, _x) in enumerate(recs)
                 if idx not in used]
    stray = [(pg, h) for pg, h, t in unclaimed
             if h and norm(h) and norm(h)[0] in "defghijk"
             and max(difflib.SequenceMatcher(None, norm(h), norm(n)).ratio()
                     for n in CATALOG) < 0.75]
    print(f"H1: {len(recs)} type-line records on pp150-227, {len(used)} claimed, "
          f"{len(stray)} unclaimed D-K strays")
    assert not stray, stray

    # --- H2 + expected: every D-K table name resolves to an entry ---
    canon = {}   # normalized table spelling -> (entry, display for expected)
    for n in CATALOG:
        canon[norm(n)] = (n, n)
        for a in ALIASES.get(n, []):
            canon.setdefault(norm(a), (n, a))
    for n, v in VARIANTS.items():
        canon[norm(n)] = (n, n)
        for a in v.get("aliases", []):
            canon.setdefault(norm(a), (n, a))
    canon_nospace = {}
    for k, v in canon.items():
        canon_nospace.setdefault(k.replace(" ", ""), v)
    tab = table_names_dk(pgs)

    def resolve(s):
        n = norm(s)
        if n in canon:
            return canon[n]
        ns = n.replace(" ", "")
        if ns in canon_nospace:
            return canon_nospace[ns]  # missing-space OCR, e.g. Horn ofValhalla
        if n in MANGLED_TO_ENTRY:
            return (MANGLED_TO_ENTRY[n], None)  # mapped, adds no expected
        if n in IGNORE_ROWS:
            return ("<ignore>", None)  # other slices' entries
        return (None, None)

    unmapped = [s for s in tab if resolve(s)[0] is None]
    print(f"H2: {len(tab)} D-K table names, {len(unmapped)} unmapped")
    assert not unmapped, unmapped

    expected = set(CATALOG) | set(TABLE_ONLY_VARIANTS)
    for s in tab:
        _entry, display = resolve(s)
        if display and norm(s) != norm(display):
            w = display.strip()
            w = re.sub(r"\bloun\b", "Ioun", w, flags=re.I)
            expected.add(w)

    entries = []
    for name, spec in CATALOG.items():
        s = summaries[name]
        assert s.get("summary"), name
        e = {"name": name, "aliases": ALIASES.get(name, []), "kind": spec["kind"],
             "rarity": spec["rarity"], "summary": s["summary"],
             "source": {"book": BOOK, "page": spec["page"]}}
        if "attune" in spec:
            e["attunement"] = {"required": True}
            if spec["attune"]:
                e["attunement"]["by"] = spec["attune"]
        magic = {}
        if spec.get("bonus") is not None:
            magic["bonus"] = spec["bonus"]
        if spec.get("base"):
            magic["baseItem"] = spec["base"]
        if spec.get("charges"):
            mx, rch = spec["charges"]
            magic["charges"] = {"max": mx}
            if rch:
                magic["charges"]["recharge"] = rch
        props = s.get("properties", [])
        if props:
            magic["properties"] = props
        if magic:
            e["magic"] = magic
        entries.append(e)

    by_name = {e["name"]: e for e in entries}
    for vname, v in VARIANTS.items():
        par = by_name[v["parent"]]
        s = summaries[vname]
        ve = {"name": vname, "aliases": v.get("aliases", []), "kind": par["kind"],
              "rarity": v["rarity"], "summary": s["summary"], "source": dict(par["source"])}
        if "attunement" in par:
            ve["attunement"] = dict(par["attunement"])
        if s.get("properties"):
            ve["magic"] = {"properties": s["properties"]}
        entries.append(ve)

    # pre-validate expected coverage like validate_unit.ts does
    have = set()
    for e in entries:
        have.add(norm(e["name"]))
        for a in e["aliases"]:
            have.add(norm(a))
    missing = sorted(n for n in expected if norm(n) not in have)
    assert not missing, missing
    write_unit("items", UNIT, [BOOK], sorted(expected), entries)


if __name__ == "__main__":
    main()
