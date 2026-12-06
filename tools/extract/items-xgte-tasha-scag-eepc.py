"""Extractor for unit items-xgte-tasha-scag-eepc (category items).

Slice: every NEW item printed in these four books:
- Xanathar's Guide (Common Magic Items, pp.137-141; expected from the
  MINOR ITEMS, COMMON table p.141 minus DMG reprints owned by the DMG slice)
- Tasha's Cauldron (Magic Items chapter pp.120-138; expected from the MAGIC
  ITEMS table pp.118-119, a different code path from the entry parser)
- SCAG (Spiked Armor sidebar p.122 + Musical Instruments pp.124-125)
- EEPC (no items exist; book listed with empty expected)
Entries come from description headings; expected comes from the tables, so the
completeness check can catch parser misses.
"""
import os
import re
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", ".."))
from tools.extract.common import pages, text, write_unit, load_summaries  # noqa: E402

UNIT = "items-xgte-tasha-scag-eepc"
BOOKS = ["xanathar-s-guide-to-everything", "tasha-s-cauldron-of-everything",
         "sword-coast-adventurer-s-guide", "elemental-evil-player-s-companion"]

TYPE_RE = re.compile(r"^(Wondrous item|Armor\b|Weapon\b|Staff\b|Wand\b|Potion\b|Scroll\b|Ring\b|Rod\b)")
CAP_LINE_RE = re.compile(r"^[A-Z0-9'’!.,()&\-/ ]+$")


def is_cap(ln):
    """All-caps heading line, tolerating single-lowercase-letter OCR noise
    (e.g. 'DEMONOMICON OF lGGWILV'); rejects real prose (2+ lowercase in a row)."""
    if len(ln) <= 3:
        return False
    if CAP_LINE_RE.match(ln):
        return True
    return bool(CAP_LINE_RE.match(ln.upper())) and not re.search(r"[a-z]{2,}", ln)

# OCR fixes applied to raw headings before canonicalization.
FIX = {
    "B OOT S OF FALSE TRACKS": "BOOTS OF FALSE TRACKS",
    "REWARD'S HANDY SPICE POUCH": "HEWARD'S HANDY SPICE POUCH",
    "ORB OFT!ME": "ORB OF TIME",
    "UNBREAKABL E ARROW": "UNBREAKABLE ARROW",
    "UN BR E AKABLE A RROW S": "UNBREAKABLE ARROWS",
    "STAFF OF F LOWERS": "STAFF OF FLOWERS",
    "BARRIER TATTQO": "BARRIER TATTOO",
    "PLANECALLER1S CODEX": "PLANECALLER'S CODEX",
    "MIGHTY SERVANT OF LEUK-0": "MIGHTY SERVANT OF LEUK-O",
    "TEETH OF DAH LVER-NAR": "TEETH OF DAHLVER-NAR",
    "A T L A S O F": "ATLAS OF ENDLESS HORIZONS",
    "EN DLESS LIORLIONS": "",
    "C AULDRON OF R E B I RT H": "CAULDRON OF REBIRTH",
    "LU BA'S TAROKKA OF SOULS": "LUBA'S TAROKKA OF SOULS",
    "0EMONOMICON OF LGGW I LV": "DEMONOMICON OF IGGWILV",
    "DEMONOMICON OF lGGWILV": "DEMONOMICON OF IGGWILV",
    "LGGWILV": "IGGWILV",
    "LLLUMINATOR'S TATTOO": "ILLUMINATOR'S TATTOO",
    "ELE M E NTAL ESSE NCE SHAR DS": "",
    "SOU LS OF TH E TAROKKA": "",
    "MOTHER LUBA AND THE VISTANI": "",
    "LEFT TO R I G H T . FAR": "",
    "REALM, FEYW ILD, A N D": "",
    "S HADOW F E L L SHARDS": "",
    "OUTER ESSENCE SHARDS": "",
    "SPELLWROUGHT TATTOO": "SPELLWROUGHT TATTOO",
    "A TOOTH OF": "",
    "TEETH OF DAH LVER-NAR": "TEETH OF DAHLVER-NAR",
    "M 1GHTV SERVANT OF LEUK-O": "MIGHTY SERVANT OF LEUK-O",
    "CROOK OF RAO": "CROOK OF RAO",
    "CRYSTALLINE CHRONICLE": "CRYSTALLINE CHRONICLE",
    "DEVOTEE'S CENSER": "DEVOTEE'S CENSER",
    "NATURE'S MANTLE": "NATURE'S MANTLE",
}
# Fixes for table-extracted (title case) expected names.
TITLE_FIX = {
    "llluminator's Tattoo": "Illuminator's Tattoo",
    "Demonomicon of lggwilv": "Demonomicon of Iggwilv",
    "Planecaller1s Codex": "Planecaller's Codex",
    "Baba Yaga's Mortar and": "Baba Yaga's Mortar and Pestle",
    "Mighty Servant of Leuk-0": "Mighty Servant of Leuk-o",
    "Teeth of Dah Lver-Nar": "Teeth of Dahlver-Nar",
    "Heward's handy spice": "Heward's Handy Spice Pouch",
    "pouch": None,  # wrapped continuation line, drop
    "languages": None,  # stray wrapped word on XGE p.142, drop
}

SMALL = {"of", "the", "a", "an", "and", "in", "on", "for", "with", "de"}


def canon(raw):
    """ALL-CAPS raw heading -> Title Case display name."""
    r = FIX.get(raw.strip(), raw.strip())
    if r == "":
        return ""
    r = r.replace("\u2019", "'")
    words = r.lower().split(" ")
    out = []
    for i, w in enumerate(words):
        parts = w.split("-")
        parts = [p if (p in SMALL and i > 0) or len(p) == 1 else p[:1].upper() + p[1:] for p in parts]
        out.append("-".join(parts))
    return " ".join(out)


def scan_entries(book, first, last):
    """Parse description entries via headings (method B). Returns list of dicts
    with raw name, type line, body, page."""
    from tools.extract.common import pages as _pages, page_blocks_reading_order
    out = []
    for p in _pages(book):
        if not (first <= p["page"] <= last):
            continue
        blocks = page_blocks_reading_order(p)
        prev_tail = []  # trailing all-caps lines of previous block
        for b in blocks:
            lines = [ln.strip() for ln in b["text"].split("\n")]
            # find type-line positions in this block
            for j, ln in enumerate(lines):
                if not TYPE_RE.match(ln):
                    continue
                # heading = up to 2 preceding all-caps lines (same block or prev tail)
                cands = []
                k = j - 1
                while k >= 0 and len(cands) < 2 and is_cap(lines[k]):
                    cands.insert(0, lines[k])
                    k -= 1
                if not cands:
                    for tln in reversed(prev_tail):
                        if is_cap(tln) and len(cands) < 2:
                            cands.insert(0, tln)
                        else:
                            break
                if not cands:
                    continue
                if len(cands) == 2 and " " not in cands[1]:
                    name_raw = (cands[0] + " " + cands[1]).strip()
                else:
                    name_raw = cands[-1]
                body_lines = lines[j + 1:]
                out.append({"page": p["page"], "name_raw": name_raw,
                            "typeline": ln, "body": "\n".join(body_lines),
                            "block_idx": len(out)})
            # body continuation blocks (no heading/type) get appended later; store tail
            tail = []
            for ln in reversed(lines):
                if is_cap(ln):
                    tail.insert(0, ln)
                else:
                    break
            prev_tail = tail[-2:]
    # attach continuation bodies: walk blocks again, appending non-heading blocks
    # to the most recent entry on the same page.
    cur = None  # carried across pages: an entry's text often continues on the next page
    for p in _pages(book):
        if not (first <= p["page"] <= last):
            continue
        blocks = page_blocks_reading_order(p)
        # map entries by page in order
        page_entries = [e for e in out if e["page"] == p["page"]]
        ei = 0
        for b in blocks:
            lines = [ln.strip() for ln in b["text"].split("\n")]
            has_type = any(TYPE_RE.match(ln) for ln in lines)
            if has_type:
                # advance cur past entries already assigned... entries are in scan order;
                # find next entry whose typeline appears in this block
                while ei < len(page_entries) and page_entries[ei]["typeline"] not in b["text"]:
                    ei += 1
                if ei < len(page_entries):
                    cur = page_entries[ei]
                    ei += 1
                else:
                    cur = None
            elif cur is not None:
                # skip chapter footers / section headers
                if re.match(r"^CHAPTER", lines[0]):
                    continue  # running footer: the entry goes on after it (e.g. Crook of Rao p.124-125)
                if re.match(r"^(CREATING|MAGIC ITEM|COMMON MAGIC|MAGIC TATTOO|MINOR ITEM|MAJOR ITEM|Item\s*$)", lines[0]):
                    cur = None
                    continue
                if len(lines) == 1 and is_cap(lines[0]):
                    # caption or header, not body
                    continue
                cur["body"] += "\n" + b["text"]
    return out


def clean(s):
    s = s.replace("\xad", "").replace("¬\n", "")
    s = re.sub(r"-\n", "", s)
    s = re.sub(r"\s*\n\s*", " ", s)
    s = re.sub(r"[ \t]+", " ", s)
    return s.strip()


def _loose(word):
    """Regex for a word that OCR may split with stray spaces ('r egains', 'cha rges')."""
    return r"\s?".join(re.escape(c) for c in word)


RECHARGE_RE = re.compile(
    _loose("regain") + r"s?\s+(all|[l1]\s*d\s*\d+(?:\s*\+\s*\d+)?|\d+)\s+" + _loose("expended")
    + r"\s+" + _loose("charge") + r"s?\s+" + _loose("daily") + r"\s+at\s+dawn")


def recharge_of(body):
    """'1d6 + 1 expended charges daily at dawn' / 'all expended charges daily at dawn' from the
    item's own regain sentence (OCR 'ld6' -> '1d6'); None when the item states no dawn regain."""
    m = RECHARGE_RE.search(body)
    if not m:
        return None
    amt = re.sub(r"\s+", "", m.group(1)).replace("l", "1") if m.group(1) != "all" else "all"
    amt = amt.replace("+", " + ")
    return f"{amt} expended charges daily at dawn"


def full_typeline(typeline, body):
    """Type lines often wrap ('...(requires attunement by a' / 'wizard)'): pull the rest of the
    parenthesis from the body. Returns (typeline, body-without-that-continuation)."""
    tl, rest = typeline, body
    while tl.count("(") > tl.count(")") and rest:
        nxt, _, rest = rest.partition("\n")
        tl = tl.rstrip() + " " + nxt.strip()
    return tl, rest


def parse_type(name, typeline, body):
    tl = clean(typeline).replace("m edium", "medium").replace("’", "'").replace("comm on", "common")
    kind_word = TYPE_RE.match(tl).group(1)
    rarity = None
    if re.search(r"rarity varies", tl, re.I):
        rarity = "varies"
    elif re.search(r"\(\+\d\)", tl.replace("(+l)", "(+1)")):
        rarity = "varies"
    else:
        m = re.search(r"\b(very rare|common|uncommon|rare|legendary|artifact)\b", tl, re.I)
        if m:
            rarity = m.group(1).lower()
    att = None
    if "requires attunement" in tl:
        m = re.search(r"requires attunement by ([^)]+)", tl)
        by = None
        if m:
            by = re.sub(r"^(a|an|the) ", "", m.group(1).strip())
        att = {"required": True}
        if by:
            att["by"] = by
    magic = {}
    base = None
    pm = re.search(r"(?:Armor|Weapon)\s*\(([^)]+)\)", tl)
    if pm:
        inner = pm.group(1).strip().lower()
        if inner not in ("tattoo", "holy symbol"):
            base = re.sub(r"\s+", " ", inner)
    if base:
        magic["baseItem"] = base
    b2 = body.replace("+l", "+1").replace("＋", "+")
    ch = re.search(r"has\s+([\d ]+)\s+charges?\b", b2)
    if ch:
        try:
            magic["charges"] = {"max": int(ch.group(1).replace(" ", ""))}
            rc = recharge_of(b2)
            if rc:
                magic["charges"]["recharge"] = rc
        except ValueError:
            pass
    bo = re.search(r"(?:gain|grants) a \+(\d) bonus to attack", b2)
    if bo:
        magic["bonus"] = int(bo.group(1))
    return kind_word, rarity, att, magic


# Items whose charges belong to individual parts, not the item (Teeth of Dahlver-Nar p.137:
# each tooth has its own charge count), so no item-level charges are recorded.
PER_PART_CHARGES = {"Teeth of Dahlver-Nar"}

BOOK_DEFAULT_ARMOR = {"xanathar-s-guide-to-everything": "magic-armor",
                      "tasha-s-cauldron-of-everything": "magic-armor"}


def kind_for(book, kind_word):
    if kind_word == "Wondrous item":
        return "wondrous"
    if kind_word == "Armor":
        return BOOK_DEFAULT_ARMOR.get(book, "armor")
    if kind_word == "Weapon":
        return "magic-weapon"
    if kind_word == "Staff":
        return "staff"
    if kind_word == "Wand":
        return "wand"
    return "other"


def expected_xge():
    """From the MINOR ITEMS, COMMON table (pp.141-142), independent of entries."""
    t = text("xanathar-s-guide-to-everything", 141, 142)
    t = t.replace(" \n", "\n")
    t = t.replace("Wond rous item", "Wondrous item")
    t = t.replace("Reward's handy spice\npouch", "Heward's handy spice pouch")
    t = t.replace("Heward's handy spice\npouch", "Heward's handy spice pouch")
    t = t.replace("Potion of fire giant strength Potion", "Potion of fire giant strength\nPotion")
    t = t.replace("Ammunition , +l", "Ammunition, +1")
    t = t.replace("Wondrous item No", "Wondrous item\nNo")
    t = t.replace("MINOR ITE M S, UNCOMMON", "MINOR ITEMS, UNCOMMON")
    start = t.find("MINOR ITEMS, COMMON")
    end = t.find("MINOR ITEMS, UNCOMMON")
    seg = t[start:end]
    rows = re.findall(
        r"(?m)^([A-Z][^\n]*?)\n(Armor|Wondrous item|Weapon|Potion|Scroll|Staff|Wand)\n(No|Yes[^\n]*)$", seg)
    names = []
    for name, _typ, _at in rows:
        name = TITLE_FIX.get(name.strip(), name.strip())
        if name is None:
            continue
        names.append(name)
    # DMG reprints in the same table belong to the DMG slice, not this unit.
    skip = {"Potion of climbing", "Potion of healing", "Spell scroll (cantrip)",
            "Spell scroll (1st level)"}
    # Uncommon-rarity DMG items from the two-column-interleaved MINOR ITEMS,
    # UNCOMMON table (none is common, none has an XGE description heading).
    skip |= {"Ammunition, +1", "Ammunition, +2", "Bag of beans", "Bead of force",
             "Chime of opening", "Elixir of health", "Folding boat",
             "Heward's handy haversack", "Horseshoes of speed", "Necklace of fireballs"}
    return [n for n in names if n not in skip]


def expected_tasha():
    """From the MAGIC ITEMS table (pp.118-119), independent of entries."""
    t = text("tasha-s-cauldron-of-everything", 118, 119)
    lines = [ln.strip().replace("’", "'") for ln in t.split("\n")]
    junk = {"Magic Tattoos", "Yes", "No", "Item", "Type", "Attune?", "Attunement", "Rarity",
            "Tattoo Rarity", "Area Covered"}
    rar = {"Common", "Uncommon", "Rare", "Very Rare", "Legendary", "Artifact"}
    names = []
    for i, ln in enumerate(lines):
        if re.match(r"^(Yes|No)(\s|\(|$)", ln) and i > 0:
            # step back over interleaved rarity/coverage-table words to the
            # item name (tolerates a lowercase OCR first letter, e.g. llluminator's)
            k = i - 1
            while k > 0 and (lines[k] in rar or lines[k] in junk
                             or not re.match(r"^[A-Za-z][A-Za-z'\- ]+$", lines[k])):
                k -= 1
            fixed = TITLE_FIX.get(lines[k], lines[k])
            if fixed and re.match(r"^[A-Z][A-Za-z'\- ]+$", fixed) and len(fixed) > 3 \
                    and fixed not in junk:
                names.append(fixed)
    return names


INSTRUMENTS = ["Birdpipes", "Glaur", "Hand Drum", "Longhorn", "Shawm", "Songhorn",
               "Tantan", "Thelarr", "Tocken", "Wargong", "Yarting", "Zulkoon"]


def expected_scag():
    return ["Spiked Armor"] + INSTRUMENTS


def build():
    summaries = load_summaries(UNIT)
    entries = []
    expected = []

    # ---- XGE + Tasha via heading scan ----
    for book, first, last in [("xanathar-s-guide-to-everything", 137, 141),
                              ("tasha-s-cauldron-of-everything", 120, 138)]:
        raw = scan_entries(book, first, last)
        # dedupe by canonical name, keep longest body
        by_name = {}
        for e in raw:
            name = canon(e["name_raw"])
            if not name:
                continue
            if name not in by_name or len(e["body"]) > len(by_name[name]["body"]):
                by_name[name] = e
        for name, e in by_name.items():
            typeline, rawbody = full_typeline(e["typeline"], e["body"])
            body = clean(rawbody)
            kind_word, rarity, att, magic = parse_type(name, typeline, body)
            if name in PER_PART_CHARGES:
                magic.pop("charges", None)
            if name not in summaries:
                raise SystemExit(f"missing summary for {name!r}")
            kind = kind_for(book, kind_word)
            if magic.get("baseItem") == "shield":
                kind = "shield"  # shields equip to the off hand in the game (character.ts)
            ent = {"name": name, "kind": kind,
                   "summary": summaries[name], "source": {"book": book, "page": e["page"]}}
            if rarity:
                ent["rarity"] = rarity
            if att:
                ent["attunement"] = att
            if magic:
                ent["magic"] = magic
            entries.append(ent)
        # drop figure-caption dupes that lack real descriptions (tiny bodies handled by
        # longest-wins; drop any accidental non-item headings)
    expected += expected_xge()
    expected += expected_tasha()
    expected += expected_scag()
    # EEPC has no items (races + spells only): expected stays empty for it.

    # ---- SCAG spiked armor (sidebar p.122) ----
    scag = text("sword-coast-adventurer-s-guide", 122, 122)
    m = re.search(r"Cost:\s*(\d+)\s*gp.*?AC:\s*(\d+).*?Dexterity modifier \(max (\d+)\).*?Weight:\s*(\d+)\s*lb", scag, re.S)
    if not m:
        raise SystemExit("spiked armor sidebar not found")
    if "Spiked Armor" not in summaries:
        raise SystemExit("missing summary for 'Spiked Armor'")
    entries.append({"name": "Spiked Armor", "kind": "armor",
                    "cost": {"amount": int(m.group(1)), "unit": "gp"},
                    "weight": int(m.group(4)),
                    "armor": {"category": "medium", "baseAc": int(m.group(2)),
                              "dexCap": int(m.group(3)), "stealthDisadvantage": True},
                    "summary": summaries["Spiked Armor"],
                    "source": {"book": "sword-coast-adventurer-s-guide", "page": 122}})

    # ---- SCAG instruments (pp.124-125) ----
    itext = text("sword-coast-adventurer-s-guide", 124, 125)
    for inst in INSTRUMENTS:
        if inst not in summaries:
            raise SystemExit(f"missing summary for {inst!r}")
        # find PDF page holding the 'Name:' line
        pg = None
        for p in pages("sword-coast-adventurer-s-guide"):
            if p["page"] < 124 or p["page"] > 125:
                continue
            if re.search(r"(?<![A-Za-z])" + re.escape(inst) + r"\s*:", "\n".join(b["text"] for b in p["blocks"])):
                pg = p["page"]
                break
        entries.append({"name": inst, "kind": "instrument",
                        "summary": summaries[inst],
                        "source": {"book": "sword-coast-adventurer-s-guide", "page": pg or 124}})

    # drop any accidental non-item headings from the scan
    entries = [e for e in entries if e["name"] in summaries]
    write_unit("items", UNIT, BOOKS, expected, entries)


if __name__ == "__main__":
    build()
