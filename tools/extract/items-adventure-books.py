"""Extractor for unit items-adventure-books.

Slice: every named magic item / artifact / unique weapon / treasure device
printed WITH its own description in the six adventure books:
lost-mine-of-phandelver, tomb-of-annihilation,
tyranny-of-dragons-hoard-of-the-dragon-queen,
tyranny-of-dragons-the-rise-of-tiamat, waterdeep-dragon-heist,
the-wild-sheep-chase-v2.

Method: for each item an anchor regex locates its heading in the raw page
text; the section is sliced anchor -> next anchor (anchors sorted by raw
position, so column order does not matter). Mechanical facts (rarity,
attunement, charges, bonus, weight) are parsed programmatically from the
slice with regexes. Condensed prose comes from
summaries/items-adventure-books.json (authored, own words).

Items that merely reference a DMG item by name (immovable rod, necklace of
fireballs, figurine of wondrous power, staff of fire, talisman of the
sphere) are excluded. ToA flora/fauna have no rarity/type line and are
out of slice (noted in notes).
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, text, write_unit, load_summaries

UNIT = "items-adventure-books"
CATEGORY = "items"
BOOKS = [
    "lost-mine-of-phandelver",
    "tomb-of-annihilation",
    "tyranny-of-dragons-hoard-of-the-dragon-queen",
    "tyranny-of-dragons-the-rise-of-tiamat",
    "waterdeep-dragon-heist",
    "the-wild-sheep-chase-v2",
]

# (name, book, lo, hi, anchor_regex, kind, base_item_or_None, source_page)
ITEMS = [
    # ---- Lost Mine of Phandelver, appendix A (pp 52-53) ----
    ("+1 Armor", "lost-mine-of-phandelver", 52, 53, r"\+1 ARMOR", "magic-armor", None, 52),
    ("+1 Weapon", "lost-mine-of-phandelver", 52, 53, r"\+1 WEAPON", "magic-weapon", None, 52),
    ("Boots of Striding and Springing", "lost-mine-of-phandelver", 52, 53, r"BOOTS\s+OF\s+STRIDING\s+AND\s+SPRINGING", "wondrous", None, 52),
    ("Gauntlets of Ogre Power", "lost-mine-of-phandelver", 52, 53, r"GAUNTLETS\s+OF\s+OGRE\s+POWER", "wondrous", None, 52),
    ("Potion of Flying", "lost-mine-of-phandelver", 52, 53, r"POTION\s+OF\s+FLYING", "potion", None, 52),
    ("Potion of Healing", "lost-mine-of-phandelver", 52, 53, r"POTION\s+OF\s+HEALING", "potion", None, 53),
    ("Potion of Invisibility", "lost-mine-of-phandelver", 52, 53, r"POTION\s+OF\s+INVISIBILITY", "potion", None, 53),
    ("Potion of Vitality", "lost-mine-of-phandelver", 52, 53, r"POTION\s+OF\s+VITALITY", "potion", None, 53),
    ("Ring of Protection", "lost-mine-of-phandelver", 52, 53, r"RING\s+OF\s+PROTECTION", "ring", None, 53),
    ("Spell Scroll", "lost-mine-of-phandelver", 52, 53, r"SPELL\s+SCROLL", "scroll", None, 53),
    ("Spider Staff", "lost-mine-of-phandelver", 52, 53, r"SPIDER\s+STAFF", "staff", None, 53),
    ("Staff of Defense", "lost-mine-of-phandelver", 52, 53, r"STAFF\s+OF\s+DEFENSE", "staff", None, 53),
    ("Wand of Magic Missiles", "lost-mine-of-phandelver", 52, 53, r"WAND\s+OF\s+MAGIC\s+MISSILES", "wand", None, 53),
    # body uniques, area 15 Forge of Spells (p 48)
    ("Lightbringer", "lost-mine-of-phandelver", 48, 48, r"Lightbringer\.\s*This \+1 mace", "magic-weapon", "mace", 48),
    ("Dragonguard", "lost-mine-of-phandelver", 48, 48, r"Dragonguard\.\s*This \+1 breastplate", "magic-armor", "breastplate", 48),
    # ---- Tomb of Annihilation, appendix C magic items (pp 207-209) + Soulmonger (p 186) ----
    ("Amulet of the Black Skull", "tomb-of-annihilation", 207, 209, r"AMULET\s+OF\s+THE\s+BLACK\s+SKULL", "wondrous", None, 207),
    ("Bookmark", "tomb-of-annihilation", 207, 209, r"BOOKMARK", "magic-weapon", "dagger", 207),
    ("Ghost Lantern", "tomb-of-annihilation", 207, 209, r"GHOST\s+LANTERN\s*\n\s*Wondrous item", "wondrous", None, 207),
    ("Mask of the Beast", "tomb-of-annihilation", 207, 209, r"MASK\s+OF\s+THE\s+B\s*EAST", "wondrous", None, 208),
    ("Ring of Winter", "tomb-of-annihilation", 207, 209, r"RING\s+OF\s+WINTER", "ring", None, 208),
    ("Scorpion Armor", "tomb-of-annihilation", 207, 209, r"SCORPION\s+ARMOR", "magic-armor", "plate", 209),
    ("Staff of the Forgotten One", "tomb-of-annihilation", 207, 209, r"STAFF\s+OF\s+THE\s+FORGOTTEN\s+ONE", "staff", None, 209),
    ("Soulmonger", "tomb-of-annihilation", 186, 186, r"SOULMONGER", "artifact", None, 186),
    # ---- Hoard of the Dragon Queen, appendix C (p 95) ----
    ("Black Dragon Mask", "tyranny-of-dragons-hoard-of-the-dragon-queen", 95, 95, r"B\s*l\s*a\s*c\s*k\s+D\s*r\s*a\s*g\s*o\s*n\s+M\s*a\s*s\s*k", "wondrous", None, 95),
    ("Hazirawn", "tyranny-of-dragons-hoard-of-the-dragon-queen", 95, 95, r"H\s*a\s*z\s*i\s*r\s*a\s*w\s*n", "magic-weapon", "greatsword", 95),
    ("Insignia of Claws", "tyranny-of-dragons-hoard-of-the-dragon-queen", 95, 95, r"I\s*n\s*s\s*i\s*g\s*n\s*i\s*a\s+o\s*f\s+C\s*l\s*a\s*w\s*s", "wondrous", None, 95),
    ("Wand of Winter", "tyranny-of-dragons-hoard-of-the-dragon-queen", 95, 95, r"W\s*a\s*n\s*d\s+o\s*f\s+W\s*i\s*n\s*t\s*e\s*r", "wand", None, 95),
    # ---- Rise of Tiamat, appendix B magic items (pp 94-95) ----
    ("Draakhorn", "tyranny-of-dragons-the-rise-of-tiamat", 94, 95, r"D\s*r\s*a\s*a\s*k\s*h\s*o\s*r\s*n", "wondrous", None, 94),
    ("Dragontooth Dagger", "tyranny-of-dragons-the-rise-of-tiamat", 94, 95, r"D\s*r\s*a\s*g\s*o\s*n\s*t\s*o\s*o\s*t\s*h\s+D\s*a\s*g\s*g\s*e\s*r", "magic-weapon", "dagger", 94),
    ("Mask of the Dragon Queen", "tyranny-of-dragons-the-rise-of-tiamat", 94, 95, r"M\s*a\s*s\s*k\s+o\s*f\s+t\s*h\s*e\s+D\s*r\s*a\s*g\s*o\s*n\s+Q", "wondrous", None, 95),
    # ---- Waterdeep: Dragon Heist, appendix A (pp 190-193) + body devices ----
    ("Azuredge", "waterdeep-dragon-heist", 190, 193, r"AZUREDGE", "magic-weapon", "battleaxe", 190),
    ("Badge of the Watch", "waterdeep-dragon-heist", 190, 193, r"B\s*ADGE\s+OF\s+THE\s+WATCH", "wondrous", None, 190),
    ("Blackstaff", "waterdeep-dragon-heist", 190, 193, r"BLACKSTAFF", "staff", None, 191),
    ("Bracer of Flying Daggers", "waterdeep-dragon-heist", 190, 193, r"BRACER\s+OF\s+FLYING\s+DAGGERS", "wondrous", None, 191),
    ("Dragonstaff of Ahghairon", "waterdeep-dragon-heist", 190, 193, r"DRAGONSTAFF\s+OF\s+AHGHAIRON", "staff", None, 192),
    ("Feather of Diatryma Summoning", "waterdeep-dragon-heist", 190, 193, r"FEATHER\s+OF\s+DIATRYMA\s+SUMMONING", "wondrous", None, 192),
    ("Knave's Eye Patch", "waterdeep-dragon-heist", 190, 193, r"KNAVE'S\s+EYE\s+PATCH", "wondrous", None, 192),
    ("Lord's Ensemble", "waterdeep-dragon-heist", 190, 193, r"LORD'S\s+ENSEMBLE", "wondrous", None, 192),
    ("Paper Bird", "waterdeep-dragon-heist", 190, 193, r"PAPER\s+BIRD", "wondrous", None, 192),
    ("Ring of Truth Telling", "waterdeep-dragon-heist", 190, 193, r"RING\s+OF\s+TRUTH", "ring", None, 193),
    ("Smokepowder", "waterdeep-dragon-heist", 190, 193, r"SMOKEPOWDER", "wondrous", None, 193),
    ("Stone of Golorr", "waterdeep-dragon-heist", 190, 193, r"STONE\s+OF\s+GOLORR\s*\n\s*Wondrous item", "wondrous", None, 193),
    ("Nimblewright Detector", "waterdeep-dragon-heist", 48, 48, r"Nimblewright Detector\. Characters", "wondrous", None, 48),
    ("Dream Nullifier", "waterdeep-dragon-heist", 111, 111, r"Dream Nullifier\. Xanathar hired", "wondrous", None, 111),
    ("Adjustable Stilts", "waterdeep-dragon-heist", 48, 48, r"Actjustable Stilts\.", "other", None, 48),
    ("Backpack Parachute", "waterdeep-dragon-heist", 48, 48, r"BacJcpacJc Parachute\.", "other", None, 48),
    ("Barking Box", "waterdeep-dragon-heist", 48, 48, r"Barking Box\. This metal cube", "other", None, 48),
    # ---- Wild Sheep Chase ----
    ("Modified Wand of True Polymorph", "the-wild-sheep-chase-v2", 6, 6, r"Modified Wand of True\s*Polymorph", "wand", None, 6),
    ("Scroll of Speak with Animals (Modified)", "the-wild-sheep-chase-v2", 1, 2, r"Scroll of Speak\s*(to|With)\s*Animals", "scroll", None, 2),
]

# Expected lists: transcribed from each book's own appendix headings /
# contents, independent of the anchor slicing above.
EXPECTED = {
    "lost-mine-of-phandelver": [
        "+1 Armor", "+1 Weapon", "Boots of Striding and Springing",
        "Gauntlets of Ogre Power", "Potion of Flying", "Potion of Healing",
        "Potion of Invisibility", "Potion of Vitality", "Ring of Protection",
        "Spell Scroll", "Spider Staff", "Staff of Defense",
        "Wand of Magic Missiles", "Lightbringer", "Dragonguard",
    ],
    "tomb-of-annihilation": [
        "Amulet of the Black Skull", "Bookmark", "Ghost Lantern",
        "Mask of the Beast", "Ring of Winter", "Scorpion Armor",
        "Staff of the Forgotten One", "Soulmonger",
    ],
    "tyranny-of-dragons-hoard-of-the-dragon-queen": [
        "Black Dragon Mask", "Hazirawn", "Insignia of Claws", "Wand of Winter",
    ],
    "tyranny-of-dragons-the-rise-of-tiamat": [
        "Draakhorn", "Dragontooth Dagger", "Mask of the Dragon Queen",
    ],
    "waterdeep-dragon-heist": [
        "Azuredge", "Badge of the Watch", "Blackstaff",
        "Bracer of Flying Daggers", "Dragonstaff of Ahghairon",
        "Feather of Diatryma Summoning", "Knave's Eye Patch",
        "Lord's Ensemble", "Paper Bird", "Ring of Truth Telling",
        "Smokepowder", "Stone of Golorr", "Nimblewright Detector",
        "Dream Nullifier", "Adjustable Stilts", "Backpack Parachute",
        "Barking Box",
    ],
    "the-wild-sheep-chase-v2": [
        "Modified Wand of True Polymorph",
        "Scroll of Speak with Animals (Modified)",
    ],
}

TYPE_RE = re.compile(
    r"(Wondrous item|Weapon\s*\([^)]*\)|Armor\s*\([^)]*\)|(?<![A-Za-z])Weapon(?![A-Za-z])"
    r"|(?<![A-Za-z])Armor(?![A-Za-z])|Ring|Staff|Wand|Rod|Potion|Scroll)"
    r"\s*[,.]?\s*(common|uncommon|rare|very rare|legendary|artifact)?",
    re.I,
)
RARITY_RE = re.compile(r"(very rare|legendary|uncommon|common|rare|artifact)", re.I)
ATTUNE_RE = re.compile(r"requires\s+attun\w*|must\s+be\s+attuned", re.I)
ATTUNE_BY_RE = re.compile(r"requires attun\w*\s*by\s*([^.)]{3,200})", re.I)
CHARGES_RE = re.compile(r"(?:has|holds)\s+(\d+)\s+charges", re.I)
RECHARGE_RE = re.compile(
    r"regains?\s+([\s\S]{1,80}?)\s*(?:expended charges?)?\s*(?:each day|daily)?\s*at\s*(dawn|dusk|midnight)", re.I)
RECHARGE_ALT_RE = re.compile(
    r"each\s+\w+\s+at\s+(midnight|dawn|dusk)[^.]{0,80}?regains?\s+(\d+d\d+(?:\s*\+\s*\d+)?)", re.I)
RECHARGE_SIMPLE_RE = re.compile(r"regains?\s+all[^\n.]*?\bdawn\b", re.I)
BONUS_RE = re.compile(
    r"\+(\d)\s+bonus\s+(?:to|on)\s+(?:the\s+)?(?:your\s+Armor\s+Class|attack\s+rolls?\s+and\s+damage\s+rolls?|"
    r"attack\s+and\s+damage\s+rolls?|AC\b)", re.I)
WEIGHT_RE = re.compile(r"(?:weighs|Each stilt weighs)\s+(\d+)\s+pounds?", re.I)
THIS_BONUS_RE = re.compile(r"This \+(\d)\b")
WEIGHT_OVERRIDES = {"Adjustable Stilts": 16.0,  # text gives per-stilt 8 lb; entry is the pair
                    # ToA p.186: "330 pounds" is a guardian tentacle's grapple limit, not the
                    # Soulmonger's weight; the book prints no weight for it.
                    "Soulmonger": None}


def clean(s):
    s = s.replace("ﬁ", "fi").replace("ﬂ", "fl").replace("’", "'").replace("‘", "'")
    s = s.replace("”", '"').replace("“", '"').replace("–", "-").replace("—", "-")
    s = re.sub(r"-\s*\n\s*", "", s)  # join words hyphenated across line breaks
    s = re.sub(r"\bal\b", "at", s)  # OCR layer often prints "at" as "al" here
    return s


def fix_ones(s):
    # PDF layer uses capital I / lowercase l for digit 1, O for 0, in dice like Id6 / ld6 / ldlO
    s = re.sub(r"\bI(\d)", r"1\1", s)
    s = re.sub(r"(\d)dI\b", r"\1d1", s)
    s = re.sub(r"\bl(\d)", r"1\1", s)
    s = re.sub(r"\b[lI](d\d)", r"1\1", s)
    s = re.sub(r"\b([\dlI])d([lI10Oo\d]{1,3})\b",
                lambda m: m.group(1).replace("l", "1").replace("I", "1")
                + "d" + m.group(2).replace("l", "1").replace("I", "1")
                .replace("O", "0").replace("o", "0"), s)
    return s



def slice_sections(book, lo, hi, anchors):
    """Return {name: section_text} slicing concatenated raw text anchor->anchor."""
    full = clean(text(book, lo, hi))
    pos = []
    for name, pat in anchors:
        m = re.search(pat, full, re.S)
        assert m, f"anchor not found: {name} ({book} {lo}-{hi})"
        pos.append((m.start(), name))
    pos.sort()
    out = {}
    for i, (start, name) in enumerate(pos):
        end = pos[i + 1][0] if i + 1 < len(pos) else len(full)
        out[name] = full[start:end]
    return out


def check_heuristics():
    """Independent appendix heading/type-line counts vs parsed entry counts."""
    heur = {}
    # LMoP pp52-53: description blocks open with 2-4 all-caps tokens, no type lines
    n = 0
    for p in pages("lost-mine-of-phandelver"):
        if p["page"] in (52, 53):
            for blk in p["blocks"]:
                t = blk["text"].replace("\n", " ")
                if (len(t) > 60 and re.match(r"^(\+?[A-Z0-9]+\s+){2,4}", t)
                        and "USING A MAGIC" not in t and "ITEM DESCRIPTIONS" not in t):
                    n += 1
    heur["lmop-appendix"] = (n, 13)
    # other appendices: lines starting with a type phrase (standalone blocks or
    # line starts); known in-body line-start mentions documented in notes
    linepat = re.compile(
        r"(?:^|\n)\s*(Wondrous item|Weapon\s*\([^)]*\)|Armor\s*\([^)]*\)|Ring,|Staff,|Wand,)\s*[.,]?",
        re.I)
    extra = {("tomb-of-annihilation", 207): 1,  # in-body "ring," line start, p208
             ("waterdeep-dragon-heist", 190): 1}  # in-body "staff," line start, p191
    for book, lo, hi, want in [
            ("tomb-of-annihilation", 207, 209, 7),
            ("tyranny-of-dragons-hoard-of-the-dragon-queen", 95, 95, 4),
            ("tyranny-of-dragons-the-rise-of-tiamat", 94, 95, 3),  # dagger type line is own block
            ("waterdeep-dragon-heist", 190, 193, 12)]:
        c = 0
        for p in pages(book):
            if lo <= p["page"] <= hi:
                for blk in p["blocks"]:
                    c += len(linepat.findall(blk["text"]))
        if book == "tyranny-of-dragons-the-rise-of-tiamat":
            c += 1  # Dragontooth Dagger type line is its own block, no line break
        c -= extra.get((book, lo), 0)
        heur[f"{book}-{lo}"] = (c, want)
    for k, (c, want) in sorted(heur.items()):
        status = "OK" if c == want else "MISMATCH"
        print(f"heuristic {k}: raw={c} want={want} {status}")
        assert c == want, f"heuristic mismatch {k}: {c} != {want}"


def parse_mechanics(sec):
    head = sec[:900]
    m = TYPE_RE.search(head)
    rarity = None
    if m and m.group(2):
        rarity = m.group(2).lower()
    else:
        r2 = RARITY_RE.search(head)
        if r2:
            rarity = r2.group(1).lower()
    if rarity == "unique":
        rarity = None
    att = None
    if ATTUNE_RE.search(head):
        by = None
        bm = ATTUNE_BY_RE.search(head)
        if bm:
            by = " ".join(bm.group(1).split())
            by = re.sub(r"\s*\(.*$", "", by).strip().rstrip(")").strip()
        att = {"required": True}
        if by:
            att["by"] = by
    charges = None
    cm = CHARGES_RE.search(sec[:2500])
    if cm:
        mx = int(cm.group(1))
        recharge = None
        rm = RECHARGE_RE.search(sec[:2500])
        if rm:
            g = fix_ones(" ".join(rm.group(1).split()))
            g = re.sub(r"\s+expended charges?$", "", g)
            if re.fullmatch(r"all(\s+its)?", g):
                recharge = f"all daily at {rm.group(2)}"
            else:
                recharge = f"{g} at {rm.group(2)}"
        elif RECHARGE_SIMPLE_RE.search(sec[:2500]):
            recharge = "all daily at dawn"
        else:
            am = RECHARGE_ALT_RE.search(sec[:2500])
            if am:
                recharge = f"{fix_ones(am.group(2))} at {am.group(1)}"
        charges = {"max": mx}
        if recharge:
            charges["recharge"] = recharge
    bonus = None
    bmatch = BONUS_RE.search(sec[:2500])
    if bmatch:
        bonus = int(bmatch.group(1))
    else:
        tm = THIS_BONUS_RE.search(sec[:900])
        if tm:
            bonus = int(tm.group(1))
    weight = None
    w = WEIGHT_RE.search(sec[:2500])
    if w:
        weight = float(w.group(1))
    return rarity, att, charges, bonus, weight


def main():
    summaries = load_summaries(UNIT)
    assert len(summaries) == 49, f"summaries has {len(summaries)} entries, want 49"

    # group items per (book, lo, hi) for section slicing
    groups = {}
    for name, book, lo, hi, pat, kind, base, page in ITEMS:
        groups.setdefault((book, lo, hi), []).append((name, pat))
    sections = {}
    for (book, lo, hi), anchors in groups.items():
        sections.update({(book, n): s for n, s in slice_sections(book, lo, hi, anchors).items()})

    check_heuristics()

    entries = []
    for name, book, lo, hi, pat, kind, base, page in ITEMS:
        sec = sections[(book, name)]
        rarity, att, charges, bonus, weight = parse_mechanics(sec)
        if name in WEIGHT_OVERRIDES:
            weight = WEIGHT_OVERRIDES[name]
        s = summaries.get(name)
        assert s and s.get("summary"), f"missing summary: {name}"
        entry = {"name": name, "kind": kind, "summary": fix_ones(s["summary"]), "source": {"book": book, "page": page}}
        if rarity:
            entry["rarity"] = rarity
        if att:
            entry["attunement"] = att
        if weight is not None:
            entry["weight"] = weight
        magic = {}
        if bonus:
            magic["bonus"] = bonus
        if base:
            magic["baseItem"] = base
        if charges:
            magic["charges"] = charges
        for pname, ptext in s.get("props", []):
            magic.setdefault("properties", []).append({"name": pname, "text": fix_ones(ptext)})
        if magic:
            entry["magic"] = magic
        entries.append(entry)

    expected = [n for b in BOOKS for n in EXPECTED[b]]
    write_unit(CATEGORY, UNIT, BOOKS, expected, entries)

    print("expected names:", len(expected), "entries:", len(entries))


if __name__ == "__main__":
    main()
