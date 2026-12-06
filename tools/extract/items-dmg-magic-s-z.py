"""Extractor for unit items-dmg-magic-s-z (DMG ch.7 magic items, S-Z + artifacts).

Method: heading segmentation on pages 150-227 (size>=7.5 Times/Bold heads whose
block or the next block carries the item-category line), a literal transcribed
heading list for S-Z, table-name parsing on pages 144-149 for `expected`,
and per-entry mechanical parsing (kind/rarity/attunement/charges/bonus).
Condensed prose comes from summaries/items-dmg-magic-s-z.json (own words).
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit  # noqa: E402

BOOK = "dungeon-master-s-guide"
UNIT = "items-dmg-magic-s-z"

SMALL = {"of", "the", "and", "or", "a", "an", "to", "in", "on", "for", "with"}


def title_case(u):
    words = u.split(" ")
    out = []
    for i, w in enumerate(words):
        if i and w.lower() in SMALL:
            out.append(w.lower())
        else:
            out.append(w.capitalize() if w.isupper() or w.islower() else w)
    return " ".join(out)


HEAD_FIX = {
    "TENTACLE RON": "TENTACLE ROD",
    "TALISMAN OF PURE GOON": "TALISMAN OF PURE GOOD",
    "SPHERE OF ANNIH ILATION": "SPHERE OF ANNIHILATION",
    "STONE OF GOOD LUCK (LUCKSTONE)": "STONE OF GOOD LUCK",
    "WAND OF 0RCUS": "WAND OF ORCUS",
}

def norm_head(first_line):
    u = first_line.strip().upper()
    u = re.sub(r"^[^A-Z0-9]+", "", u)  # drop bullets: "- AND" -> "AND"
    # drop-cap W lost entirely: "AND OF LIGHTNING BOLTS" -> "WAND OF ..."
    u = re.sub(r"^AND OF\b", "WAND OF", u)
    # glue drop-cap/island single letters detached at a word START:
    # "S CARAB" -> "SCARAB", "A DDER" -> "ADDER", "S H IELD" -> "SHIELD"
    u = re.sub(r"\b([A-Z]) (?=[A-Z])", r"\1", u)
    # ... or stranded at the very end: "ATTRACTIO N" -> "ATTRACTION"
    u = re.sub(r"(?<=[A-Z]) ([A-Z])\s*$", r"\1", u)
    u = u.replace("- ", "").replace("  ", " ")
    u = re.sub(r"\s+,", ",", u)
    u = re.sub(r"\s+", " ", u).strip()
    return HEAD_FIX.get(u, u)


CAT_FIX_RES = [
    (re.compile(r"^[TV]ondrous"), "Wondrous"),
    (re.compile(r"^Veapon"), "Weapon"),
    (re.compile(r"^IVand\b"), "Wand"),
    (re.compile(r"^[{\u00b7\u00b7\u2022\u00b7·]?\s*and\b"), "Wand"),
    (re.compile(r"^land\b"), "Wand"),
]

CATRX = re.compile(
    r"^(Wondrous item|Weapon|Armor|Shield|Ring|Rod|Staff|Wand|Potion|Scroll|Figurine|Instrument)\b"
)


def catfix(s):
    s = s.strip()
    s = re.sub(r"^[^A-Za-z]+", "", s)  # "-land" -> "land", "{and" -> "and"
    for rx, rep in CAT_FIX_RES:
        if rx.search(s):
            return rx.sub(rep, s, count=1)
    return s


def is_head_block(b, nxt):
    if b["size"] < 7.5:
        return False
    t = b["text"]
    first = t.split("\n")[0].strip()
    if len(first) > 45 or "CHAPTER" in first:
        return False
    if not re.search(r"[A-Za-z]", first):
        return False
    rest = " ".join(l.strip() for l in t.split("\n")[1:3])
    if CATRX.match(catfix(rest)):
        return True
    if nxt is not None:
        nf = nxt["text"].split("\n")[0].strip()
        if CATRX.match(catfix(nf)):
            return True
    return False


def drop_label_lines(text, heading_uppers):
    """Remove illustration-label lines interleaved inside body blocks:
    any line that is itself a known heading (or two consecutive lines
    that join to one, e.g. 'STAFF OF' + 'CHARMING')."""
    out = []
    lines = text.split("\n")
    i = 0
    while i < len(lines):
        one = norm_head(lines[i])
        two = norm_head(lines[i] + " " + lines[i + 1]) if i + 1 < len(lines) else ""
        if one in heading_uppers or (two in heading_uppers and len(lines[i].strip()) > 1):
            i += 2 if (two in heading_uppers and one not in heading_uppers) else 1
            continue
        out.append(lines[i])
        i += 1
    return "\n".join(out)



# Independent transcription of the chapter's S-Z alphabetical headings
# (read page by page off the raw dump) plus the two S-Z artifacts.
HEADINGS = [
    "Saddle of the Cavalier", "Scarab of Protection", "Scimitar of Speed",
    "Scroll of Protection", "Sending Stones", "Sentinel Shield",
    "Shield, +1, +2, or +3", "Shield of Missile Attraction",
    "Slippers of Spider Climbing", "Sovereign Glue", "Spell Scroll",
    "Spellguard Shield", "Sphere of Annihilation", "Staff of Charming",
    "Staff of Fire", "Staff of Frost", "Staff of Healing", "Staff of Power",
    "Staff of Striking", "Staff of Swarming Insects", "Staff of the Adder",
    "Staff of the Magi", "Staff of the Python", "Staff of the Woodlands",
    "Staff of Thunder and Lightning", "Staff of Withering",
    "Stone of Controlling Earth Elementals", "Stone of Good Luck", "Sun Blade",
    "Sword of Answering", "Sword of Life Stealing", "Sword of Sharpness",
    "Sword of Vengeance", "Sword of Wounding", "Talisman of Pure Good",
    "Talisman of the Sphere", "Talisman of Ultimate Evil", "Tentacle Rod",
    "Tome of Clear Thought", "Tome of Leadership and Influence",
    "Tome of the Stilled Tongue", "Tome of Understanding",
    "Trident of Fish Command", "Universal Solvent", "Vicious Weapon",
    "Vorpal Sword", "Wand of Binding", "Wand of Enemy Detection",
    "Wand of Fear", "Wand of Fireballs", "Wand of Lightning Bolts",
    "Wand of Magic Detection", "Wand of Magic Missiles", "Wand of Paralysis",
    "Wand of Polymorph", "Wand of Secrets",
    "Wand of the War Mage, +1, +2, or +3", "Wand of Web", "Wand of Wonder",
    "Weapon, +1, +2, or +3", "Weapon of Warning", "Well of Many Worlds",
    "Wind Fan", "Winged Boots", "Wings of Flying", "Wave", "Whelm",
    "Sword of Kas", "Wand of Orcus",
]
TABLE_ENTRIES = [
    "Minor Beneficial Properties", "Major Beneficial Properties",
    "Minor Detrimental Properties", "Major Detrimental Properties",
]

ALIASES = {
    "Shield, +1, +2, or +3": ["Shield, +1", "Shield, +2", "Shield, +3"],
    "Weapon, +1, +2, or +3": ["Weapon, +1", "Weapon, +2", "Weapon, +3"],
    "Wand of the War Mage, +1, +2, or +3": [
        "Wand of the War Mage, +1", "Wand of the War Mage, +2",
        "Wand of the War Mage, +3"],
    "Spell Scroll": ["Spell Scroll (Cantrip)", "Spell Scroll (1st Level)",
                     "Spell Scroll (2nd Level)", "Spell Scroll (3rd Level)",
                     "Spell Scroll (4th Level)", "Spell Scroll (5th Level)",
                     "Spell Scroll (6th Level)", "Spell Scroll (7th Level)",
                     "Spell Scroll (8th Level)", "Spell Scroll (9th Level)"],
    "Stone of Good Luck": ["Luckstone"],
}

KIND_OVERRIDE = {"Wave": "sentient", "Whelm": "sentient",
                 "Sword of Kas": "artifact", "Wand of Orcus": "artifact"}
KIND_MAP = {"Wondrous": "wondrous", "Weapon": "magic-weapon",
            "Armor": "magic-armor", "Shield": "shield", "Ring": "ring",
            "Rod": "rod", "Staff": "staff", "Wand": "wand",
            "Potion": "potion", "Scroll": "scroll"}

RARERX = re.compile(r"common|uncommon|rare|very rare|legendary|artifact|varies")


def parse_cat(cat, name=""):
    kind = None
    m = CATRX.match(catfix(cat))
    if m:
        kind = KIND_MAP.get(m.group(1))
    if kind is None:
        # category line detached entirely ("Shield, +1, +2, or +3"):
        # fall back to the name's first word
        m2 = CATRX.match(name)
        if m2:
            kind = KIND_MAP.get(m2.group(1))
    if "(shield)" in cat.lower():
        kind = "shield"
    rarity = None
    if re.search(r"\+\s*1.{0,20}\+\s*2.{0,20}\+\s*3", cat + " " + name):
        rarity = "varies"
    else:
        m = RARERX.search(cat.lower())
        if m:
            rarity = m.group(0)
    att = None
    # OCR truncates the word ("attunemenc", "attunem", "attunemer")
    if re.search(r"[Rr]equires attun\w*", cat):
        att = {"required": True}
        m = re.search(r"[Rr]equires attun\w* by ([^).]+)", cat)
        if m:
            by = re.sub(r"\s+", " ", m.group(1)).strip(" .")
            if by:
                att["by"] = by
    return kind, rarity, att


def parse_body(body):
    # collapse line/block breaks and fix recurrent OCR damage so the
    # regain sentence matches even when split across blocks
    bt = re.sub(r"\s+", " ", body)
    bt = re.sub(r"[·•]\s*aily\b", "daily", bt)  # "· aily at dawn"
    bt = re.sub(r"\ba[·•] ", "at ", bt)  # "daily a· dawn"
    bt = re.sub(r"\bdaily at [Gg]awn\b", "daily at dawn", bt)
    charges = None
    m = re.search(r"(\d+) charges", bt)
    if m:
        charges = {"max": int(m.group(1))}
        r = re.search(r"[Rr]egains? ([^.]*daily at dawn)", bt)
        if r:
            rec = r.group(1).strip()
            rec = re.sub(r"\b[lL][dD](\d)", r"1d\1", rec)  # "ld6" -> "1d6"
            rec = re.sub(r"\b[Gg]awn\b", "dawn", rec)
            charges["recharge"] = rec
    bonus = None
    found = set(re.findall(r"\+(\d) bonus to attack and damage", bt))
    if len(found) == 1:
        bonus = int(found.pop())
    return charges, bonus


def main():
    import json
    sump = os.path.join(os.path.dirname(os.path.abspath(__file__)),
                        "summaries", UNIT + ".json")
    summaries = json.load(open(sump, encoding="utf-8"))

    pgs = {p["page"]: p for p in pages(BOOK)}
    heading_uppers = {h.upper() for h in HEADINGS}

    # ---- segmentation over pages 150-227 ----
    order = []
    for n in range(150, 228):
        for b in pgs[n]["blocks"]:
            order.append((n, b))
    segs = []  # (page, head_upper, cat_text, body_text)
    i = 0
    while i < len(order):
        n, b = order[i]
        nxt = order[i + 1][1] if i + 1 < len(order) else None
        t = b["text"]
        first = t.split("\n")[0].strip()
        head = is_head_block(b, nxt) or (
            b["size"] >= 7.5 and norm_head(first) in heading_uppers)
        if head:
            u = norm_head(first)
            # category text: rest of head block, else next block
            rest = " ".join(l.strip() for l in t.split("\n")[1:4])
            if CATRX.match(catfix(rest)):
                cat = rest
                j = i + 1
            elif nxt is not None and CATRX.match(
                    catfix(nxt["text"].split("\n")[0].strip())):
                cat = " ".join(l.strip()
                                for l in nxt["text"].split("\n")[:3])
                j = i + 2
            else:
                cat = ""
                j = i + 1
            body_parts = []
            k = j
            while k < len(order):
                _, bk = order[k]
                nk = order[k + 1][1] if k + 1 < len(order) else None
                bf = bk["text"].split("\n")[0].strip()
                if is_head_block(bk, nk) or (
                        bk["size"] >= 7.5
                        and norm_head(bf) in heading_uppers):
                    break
                body_parts.append(drop_label_lines(bk["text"], heading_uppers))
                k += 1
            segs.append((n, u, cat, "\n".join(body_parts)))
            i = j if k == j else k
        else:
            i += 1

    print(f"segments total: {len(segs)}")
    # independent count heuristic: category-line blocks on pp150-227
    catcount = 0
    for n in range(150, 228):
        for b in pgs[n]["blocks"]:
            if b["size"] < 7.5:
                continue
            for ln in b["text"].split("\n")[:2]:
                if CATRX.match(catfix(ln.strip())):
                    catcount += 1
                    break
    print(f"category-line blocks: {catcount}")

    entries = []
    seen = {}
    for (n, u, cat, body) in segs:
        if u not in heading_uppers:
            continue
        name = title_case(u)
        prev = seen.get(name)
        # illustration-label blocks can mimic a head; keep the segment that
        # actually carries the item-category line (longer cat wins, ties: first)
        if prev is not None and len(cat) <= len(prev[0]):
            print("DUP SKIP:", name)
            continue
        if prev is not None:
            print("DUP REPLACE:", name)
            entries = [e for e in entries if e["name"] != name]
        seen[name] = (cat, n)
        s = summaries.get(name)
        if s is None:
            print("NO SUMMARY:", name)
            continue
        kind, rarity, att = parse_cat(cat, name)
        if name in KIND_OVERRIDE:
            kind = KIND_OVERRIDE[name]
        if kind is None:
            kind = "wondrous"
        charges, bonus = parse_body(cat + "\n" + body)
        magic = {}
        if bonus is not None:
            magic["bonus"] = bonus
        if charges is not None:
            magic["charges"] = charges
        if s.get("props"):
            magic["properties"] = [
                {"name": p["name"], "text": p["text"]} for p in s["props"]]
        e = {"name": name, "aliases": ALIASES.get(name, []), "kind": kind,
             "summary": s["summary"],
             "source": {"book": BOOK, "page": n}}
        if rarity is not None:
            e["rarity"] = rarity
        if att is not None:
            e["attunement"] = att
        if magic:
            e["magic"] = magic
        entries.append(e)

    # ---- artifact property tables (pp219-221, reading order) ----
    blocks = []
    for n in (219, 220, 221):
        blocks += page_blocks_reading_order(pgs[n])
    full = "\n".join(b["text"] for b in blocks)
    marks = ["MINOR BENEFICIAL PROPERTIES", "MAJOR BENEFICIAL PROPERTIES",
             "MINOR DETRIMENTAL PROPERTIES", "MAJOR DETRIMENTAL PROPERTIES",
             "DESTROYING ARTIFACTS"]
    idx = {}
    for mk in marks:
        m = re.search(mk, full)
        assert m, mk
        idx[mk] = m.start()
    spans = [("Minor Beneficial Properties", idx["MINOR BENEFICIAL PROPERTIES"],
              idx["MAJOR BENEFICIAL PROPERTIES"], 219),
             ("Major Beneficial Properties", idx["MAJOR BENEFICIAL PROPERTIES"],
              idx["MINOR DETRIMENTAL PROPERTIES"], 219),
             ("Minor Detrimental Properties",
              idx["MINOR DETRIMENTAL PROPERTIES"],
              idx["MAJOR DETRIMENTAL PROPERTIES"], 220),
             ("Major Detrimental Properties",
              idx["MAJOR DETRIMENTAL PROPERTIES"],
              idx["DESTROYING ARTIFACTS"], 220)]
    BOUNDS = {
        "Minor Beneficial Properties":
            ["01-20", "21-30", "31-40", "41-50", "51-60", "61-70",
             "71-80", "81-90", "91-00"],
        "Major Beneficial Properties":
            ["01-20", "21-30", "31-40", "41-50", "51-60", "61-70",
             "71-80", "81-90", "91-00"],
        "Minor Detrimental Properties":
            ["01-05", "06-10", "11-15", "16-20", "21-30", "31-35",
             "36-40", "41-45", "46-50", "51-55", "56-60", "61-65",
             "66-70", "71-80", "81-85", "86-90", "91-95", "96-00"],
        "Major Detrimental Properties":
            ["01-05", "06-10", "11-15", "16-20", "21-25", "26-30",
             "31-35", "36-40", "41-45", "46-50", "51-60", "61-65",
             "66-70", "71-75", "76-80", "81-85", "86-90", "91-95",
             "96-00"],
    }
    for name, a, b2, pg in spans:
        chunk = re.sub(r"\s+", " ", full[a:b2])
        chunk = re.sub(r"\bOl-", "01-", chunk)  # OCR: Ol-20 -> 01-20
        chunk = chunk.replace("51-ss-", "51-55")  # OCR: 51-ss- -> 51-55
        # glue leading digits detached by column breaks: "2 1- 30" -> "21-30"
        chunk = re.sub(r"\b(\d)\s+(?=\d\s*[-\u2013\u2014])", r"\1", chunk)
        chunk = re.sub(r"\s*[-\u2013\u2014]\s*", "-", chunk)
        chunk = re.sub(r"\s+", " ", chunk)
        toks = [(m.group(1), m.start(), m.end())
                for m in re.finditer(r"\b(\d{2}-\d{2})\b", chunk)]
        bounds = BOUNDS[name]
        found = []
        for val, s, e in toks:
            # in-text cross-refs ("As 61-70 above") name earlier rows; only
            # accept each expected boundary once, in order
            if len(found) < len(bounds) and val == bounds[len(found)]:
                found.append((val, s, e))
        assert len(found) == len(bounds), (name, len(found),
                                           [v for v, _, _ in toks])
        props = []
        for i, (val, s, e) in enumerate(found):
            end = found[i + 1][1] if i + 1 < len(found) else len(chunk)
            txt = re.sub(r"\s+", " ", chunk[e:end]).strip(" .")
            txt = txt.replace("l-5", "1-5").replace("l d4", "1d4")
            props.append({"name": val, "text": txt})
        s = summaries[name]
        # The printed rows are OCR-damaged book text ("OM" for DM, "ld6", split words), so each
        # row's text comes from the summaries file in condensed own words (numbers checked
        # against pp.219-220); the parsed row ranges must match the summary's row keys exactly.
        rows = s.get("rows")
        assert rows is not None and list(rows) == [p["name"] for p in props], name
        props = [{"name": p["name"], "text": rows[p["name"]]} for p in props]
        entries.append({"name": name, "aliases": [], "kind": "other",
                        "summary": s["summary"],
                        "source": {"book": BOOK, "page": pg},
                        "magic": {"properties": props}})
        print(name, len(props), "rows:", [p["name"] for p in props])
    # ---- expected from tables A-I (pp144-149), independent of segmentation ----
    SKIP = {"magic item", "d100", "dlo0", "property", "effect", "result",
            "creature type", "special", "spell level", "rarity", "save dc",
            "attack bonus", "table"}
    DICERX = re.compile(r"^(\d+)\s*[-\u2013\u2014xX]\s*(\d*)\s*(.*)$")
    table_names = []
    for n in range(144, 150):
        for b in pgs[n]["blocks"]:
            if b["size"] < 7:
                continue
            for ln in b["text"].split("\n"):
                s = re.sub(r"\s+", " ", ln).strip(" .")
                if not s or len(s) > 70:
                    continue
                s = re.sub(r",\s*\+\s*", ", +", s)
                s = re.sub(r"\+\s+(\d)", r"+\1", s)
                dm = DICERX.match(s)
                cand = dm.group(3).strip(" .") if dm else s
                if not cand or not re.search(r"[A-Za-z]", cand):
                    continue
                if cand.lower() in SKIP:
                    continue
                if re.match(r"^\d+\s*[-\u2013\u2014]\s*$", s):
                    continue
                if dm and not dm.group(3).strip():
                    continue
                if not dm and re.match(r"^\d", s):
                    continue
                if re.match(r"^(When|Roll on|See |Use )\b", cand):
                    continue
                if len(cand) < 5:
                    continue
                table_names.append(cand)
    entry_uppers = {e["name"].upper() for e in entries}
    alias_to_entry = {}
    for ename, alist in ALIASES.items():
        for a in alist:
            alias_to_entry[a.upper()] = ename
    mapped, unmapped, excluded = set(), [], []
    for raw in table_names:
        u = norm_head(raw)
        if not u or u[0] not in "STUVWXYZ":
            continue
        if u in entry_uppers:
            mapped.add(title_case(u))
        elif u in alias_to_entry:
            mapped.add(alias_to_entry[u])
        elif u.startswith("FIGURINE") or u == "SERPENTINE OWL":
            excluded.append(raw)
        else:
            unmapped.append(raw)
    print("table S-Z mapped:", len(mapped), "excluded:", excluded)
    print("UNMAPPED:", unmapped)
    assert not unmapped, unmapped

    only_headings = [h for h in HEADINGS if h not in mapped]
    print("headings not in tables (expected: lists-only + artifacts):",
          only_headings)
    expected = sorted(set(mapped) | set(HEADINGS) | set(TABLE_ENTRIES),
                      key=str.lower)
    missing = [h for h in HEADINGS if h not in {e["name"] for e in entries}]
    print("headings with no entry:", missing)
    assert not missing, missing

    write_unit("items", UNIT, [BOOK], expected, entries)


main()
