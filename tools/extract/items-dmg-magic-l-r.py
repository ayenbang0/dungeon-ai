"""Extractor for unit items-dmg-magic-l-r.

Slice: every magic item described in DMG chapter 7 whose NAME starts with
L through R inclusive, including the sentient sample Moonblade and the
artifact Orb of Dragonkind. One entry per book heading.
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries

UNIT = "items-dmg-magic-l-r"
BOOK = "dungeon-master-s-guide"

CATS = ("Wondrous item", "Weapon", "Armor", "Shield", "Ring", "Rod",
        "Staff", "Wand", "Potion", "Scroll", "Spell scroll", "Ammunition")

SINGLE_RX = re.compile(r"^(.+?)\s*\n\s*(Wondrous ite\w*|Weapon|Armor|Shield|Ring|Rod|Staff|Wand|Potion|Scroll|Spell scroll|Ammunition)\b(.*)$", re.S)
CATONLY_RX = re.compile(r"^(Wondrous ite\w*|Weapon|Armor|Shield|Ring|~od|Rod|Staff|Wand|Potion|Scroll|Spell scroll|Ammunition)\b(.*)$", re.S)
RARITY_RX = re.compile(r"\bvery rare\b|\blegendary\b|\bartifact\b|\buncommon\b|\bcommon\b|\brare\b|\bvaries\b|\bby figurine\b", re.I)
TABLE_DROP = {"Magic armor (roll d12)", "Plate armor of resistance",
               "Bronze griffon", "Ebony fly", "Golden lions", "Ivory goats",
               "Marble elephant", "Onyx dog", "Serpentine owl"}

# Garbled heading name -> canonical display name (from visual inspection of blocks).
NAME_OVERRIDES = {
    "m ac e of terror": "Mace of Terror",
    "loun s t one": "Ioun Stone",
    "m anual of quickness of action": "Manual of Quickness of Action",
    "m ariner's armor": "Mariner's Armor",
    "m edallion of thoughts": "Medallion of Thoughts",
    "m irror of life trapping": "Mirror of Life Trapping",
    "necklace of a daptation": "Necklace of Adaptation",
    "necklace of prayer b eads": "Necklace of Prayer Beads",
    "0athbow": "Oathbow",
    "pearl of power": "Pearl of Power",
    "r obe of useful items": "Robe of Useful Items",
    "r od of absorption": "Rod of Absorption",
    "ron of alertness": "Rod of Alertness",
    "ron of lordly might": "Rod of Lordly Might",
    "r on of the pact keeper": "Rod of the Pact Keeper",
    "on of resurrection": "Rod of Resurrection",
    "on of rulership": "Rod of Rulership",
    "r o n of security": "Rod of Security",
    "m oonblade": "Moonblade",
    "o rb of dragonk ind": "Orb of Dragonkind",
    "o rb of dragonkind": "Orb of Dragonkind",
    "quaal's feather token": "Quaal's Feather Token",
    "stone of controlling earth elementals": "Stone of Controlling Earth Elementals",
    "ring of j umping": "Ring of Jumping",
}

SMALL_WORDS = {"of", "the", "a", "an", "and"}


def title_case(name):
    words = name.split()
    out = []
    for i, w in enumerate(words):
        if i > 0 and w.lower() in SMALL_WORDS:
            out.append(w.lower())
        else:
            out.append(w[:1].upper() + w[1:].lower() if w else w)
    # keep +N / NdN tokens as-is
    return " ".join(out)


def clean_name(raw):
    s = raw.replace("\n", " ")
    s = re.sub(r"\s+", " ", s).strip(" ~•.")
    key = s.lower()
    if key in NAME_OVERRIDES:
        return NAME_OVERRIDES[key]
    # fix leading zero-for-O OCR glitch
    if re.match(r"0[A-Z]", s):
        s = "O" + s[1:]
    if re.search(r"[a-z]", s) and sum(1 for c in s if c.isupper()) < 2:
        pass
    return title_case(s)


def is_name_block(t):
    s = t.strip()
    if not (3 <= len(s) <= 80):
        return False
    letters = [c for c in s if c.isalpha()]
    if len(letters) < 3:
        return False
    up = sum(1 for c in letters if c.isupper())
    return up / len(letters) > 0.8


def detect_headings(pgs):
    """Return list of (page_idx, block_idx, name, cat_rest, page)."""
    heads = []
    for pi, p in enumerate(pgs):
        if not (150 <= p["page"] <= 227):
            continue
        bl = page_blocks_reading_order(p)
        for i, b in enumerate(bl):
            t = b["text"].strip()
            m = SINGLE_RX.match(t)
            if m and len(m.group(1)) < 90:
                rest = (m.group(2) + m.group(3)).replace("\n", " ")
                if RARITY_RX.search(rest) and re.match(r"^(Wondrous ite\w*|Weapon|Armor|Shield|Ring|Rod|Staff|Wand|Potion|Scroll|Spell scroll|Ammunition)\s*[,(:]", rest):
                    heads.append({"page": p["page"], "bi": (p["page"], i),
                                  "name": clean_name(m.group(1)), "cat": rest})
                continue
            m2 = CATONLY_RX.match(t)
            if m2 and RARITY_RX.search(t) and re.match(r"^(Wondrous ite\w*|Weapon|Armor|Shield|Ring|~od|Rod|Staff|Wand|Potion|Scroll|Spell scroll|Ammunition)\s*[,(:]", t.replace("\n", " ")):
                for j in range(i - 1, max(i - 4, -1), -1):
                    if is_name_block(bl[j]["text"]):
                        name = clean_name(bl[j]["text"])
                        heads.append({"page": p["page"], "bi": (p["page"], i),
                                      "name": name, "cat": t.replace("\n", " ")})
                        break
    # Deduplicate (same page+name twice from both methods).
    seen = set()
    out = []
    for h in heads:
        k = (h["page"], h["name"])
        if k in seen:
            continue
        seen.add(k)
        out.append(h)
    return out


def in_scope(name):
    if name in ("Moonblade", "Orb of Dragonkind"):
        return True
    c = name[:1].upper()
    return c in "LMNOPQR"


KIND_MAP = {"Wondrous": "wondrous", "Potion": "potion", "Ring": "ring",
            "Rod": "rod", "Staff": "staff", "Wand": "wand", "Scroll": "scroll",
            "Spell": "scroll", "Weapon": "magic-weapon", "Armor": "magic-armor",
            "Shield": "magic-armor", "Ammunition": "magic-weapon"}


def parse_cat(cat, name):
    cat = cat.replace("iteni", "item").replace("~od", "Rod").strip()
    first = re.sub(r"[^A-Za-z]", "", cat.split()[0]) if cat.split() else ""
    kind = KIND_MAP.get(first, "other")
    rarities = {r.lower() for r in RARITY_RX.findall(cat)}
    if "very rare" in rarities:
        rarities.discard("rare")
    rarity = None if not rarities else (next(iter(rarities)) if len(rarities) == 1 else "varies")
    att = None
    if re.search(r"requires attunement", cat, re.I):
        by = None
        m = re.search(r"requires attunement\s*(?:by\s+)?([^)]*)", cat, re.I)
        if m:
            tail = m.group(1).strip(" ,)")
            if tail and tail.lower() not in ("", "requires"):
                # 'by X' captured without 'by'; only keep if original had 'by'
                if re.search(r"requires attunement\s+by\b", cat, re.I):
                    by = re.sub(r"\s+", " ", tail).rstrip(")")
        att = {"required": True}
        if by:
            att["by"] = by
    base = None
    if kind in ("magic-weapon", "magic-armor"):
        for m in re.finditer(r"\(([^)]*)\)", cat):
            inner = m.group(1).strip()
            if re.search(r"requir", inner, re.I) or re.fullmatch(r"\+\d", inner):
                continue  # attunement note or +N marker, not a base item
            base = inner.lower()
            break
    return kind, rarity, att, base


def parse_mechanics(body, kind):
    bonus = None
    m = re.search(r"(?:grants?|gives? you|you gain|you have) a \+(\d) bonus to (?:attack and damage rolls|Armor Class|\bAC\b|attack rolls and saving throws|saving throws)", body, re.I)
    if m:
        bonus = int(m.group(1))
    else:
        m = re.search(r"functions? as a \+(\d)\b", body)
        if m:
            bonus = int(m.group(1))
    charges = None
    m = re.search(r"(?:has|with) (\d+) charges", body)
    if m:
        ch = {"max": int(m.group(1))}
        m2 = re.search(r"regains? ([^.]*?)daily at dawn", body)
        if m2:
            ch["recharge"] = re.sub(r"\s+", " ", m2.group(1)).strip(" ,;.")
        charges = ch
    return bonus, charges


def collect_bodies(pgs):
    heads = detect_headings(pgs)
    order = {}
    for pi, p in enumerate(pgs):
        if 150 <= p["page"] <= 227:
            bl = page_blocks_reading_order(p)
            for i in range(len(bl)):
                order[(p["page"], i)] = (pi, i)
    heads.sort(key=lambda h: order[h["bi"]])
    # body blocks per page in reading order
    blocks_by_page = {}
    for p in pgs:
        if 150 <= p["page"] <= 227:
            blocks_by_page[p["page"]] = page_blocks_reading_order(p)
    entries_raw = []
    for hi, h in enumerate(heads):
        nxt = order[heads[hi + 1]["bi"]] if hi + 1 < len(heads) else (10 ** 9, 0)
        cur = order[h["bi"]]
        texts = []
        for pi, p in enumerate(pgs):
            if not (150 <= p["page"] <= 227):
                continue
            bl = blocks_by_page[p["page"]]
            for i, b in enumerate(bl):
                if (pi, i) <= cur:
                    continue
                if (pi, i) >= nxt:
                    break
                t = b["text"].strip()
                if not t:
                    continue
                if re.match(r"^(CHAPTER 7|.*TREASURE!?)\s*\d*$", t.replace("\n", " ").strip()) or re.match(r"^I?2?\d{2,3}\s*$", t):
                    continue
                if re.match(r"^CHAPTER 7", t):
                    continue
                texts.append(t)
        entries_raw.append((h, "\n".join(texts)))
    return entries_raw


def norm_first(name):
    for c in name:
        if c.isalpha():
            return c.upper()
    return "?"


def build_expected(pgs):
    """Independent completeness source: Magic Item Tables A-I + headings.
    Tables are row blocks ('01-15 \\nPotion of ...') on p144 and dice/name
    column blocks on pp145-149; rows are rebuilt by pairing dice lines with
    the name lines that follow them."""
    DICE_RX = re.compile(r"^\d{1,2}\s*(?:-\s*\d{1,2})?$")
    INLINE_RX = re.compile(r"^(\d{1,2}\s*(?:-\s*\d{1,2})?)\s+([A-Z].*)$")
    JUNK_RX = re.compile(r"^d[l1]\s*o+\s*$|^Magic Item$|^Result$|^MAGIC ITEM TABLE.*|^CHAPTER.*|.*TREASURE.*|^T?\d{1,3}$", re.I)
    ROW_RX = re.compile(r"^[A-Z][a-z][A-Za-z0-9 ,'\-+()]*$")
    TABLE_FIX = {"Oath bow": "Oathbow",  # table H p.148 prints "Oathbow" (image-checked)
                 "Rod of the pact keeper, + 1": "Rod of the pact keeper, +1",
                 "Potion of invu lnerabil ity": "Potion of Invulnerability",
                 "Potion of fl ying": "Potion of Flying",
                 "Magic armor (roll dl2)": "Magic armor (roll d12)"}
    DROP_N = {re.sub(r"[^a-z0-9]+", " ", t.lower()).strip() for t in TABLE_DROP}
    table_names = []
    def ok(s):
        return bool(ROW_RX.match(s)) and not JUNK_RX.match(s) and not re.search(r"[A-Z]{3,}", s)
    for p in pgs:
        if not 144 <= p["page"] <= 149:
            continue
        for b in p["blocks"]:
            bl = [s.strip() for s in b["text"].splitlines() if s.strip()]
            if not bl:
                continue
            if any(DICE_RX.match(s) for s in bl):
                # row block(s): pair each dice line with following name lines
                pending = False
                for s in bl:
                    if DICE_RX.match(s):
                        pending = True
                    elif INLINE_RX.match(s):
                        nm = INLINE_RX.match(s).group(2).strip()
                        if ok(nm):
                            table_names.append(TABLE_FIX.get(nm, nm))
                        pending = False
                    elif pending and ok(s):
                        table_names.append(TABLE_FIX.get(s, s))
                    elif pending and not JUNK_RX.match(s) and re.search(r"[A-Za-z]", s):
                        if table_names:
                            table_names[-1] += " " + s
                    elif not pending and ok(s):
                        table_names.append(TABLE_FIX.get(s, s))
            else:
                for s in bl:
                    if ok(s):
                        table_names.append(TABLE_FIX.get(s, s))
    heads = [h["name"] for h in detect_headings(pgs) if in_scope(h["name"])]
    names = [n for n in table_names
             if norm_first(n) in "LMNOPQR"
             and re.sub(r"[^a-z0-9]+", " ", n.lower()).strip() not in DROP_N]
    return sorted(set(names) | set(heads), key=str.lower)


# Variant entries for the table-listed versions of one heading (rarity/score/bonus from the
# heading's own table or type line). Each copies the parent's kind and attunement; summary and
# properties come from summaries/items-dmg-magic-l-r.json under the variant name.
# Potion of Healing p.188 table; Potion of Giant Strength p.187 table (image-checked);
# Ring of Elemental Command p.190-191; Rod of the Pact Keeper p.197 type line.
VARIANTS = {
    "Potion of Greater Healing": {"parent": "Potion of Healing", "rarity": "uncommon"},
    "Potion of Superior Healing": {"parent": "Potion of Healing", "rarity": "rare"},
    "Potion of Supreme Healing": {"parent": "Potion of Healing", "rarity": "very rare"},
    "Potion of Hill Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "uncommon"},
    "Potion of Frost Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "rare"},
    "Potion of Stone Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "rare"},
    "Potion of Fire Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "rare"},
    "Potion of Cloud Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "very rare"},
    "Potion of Storm Giant Strength": {"parent": "Potion of Giant Strength", "rarity": "legendary"},
    "Ring of Air Elemental Command": {"parent": "Ring of Elemental Command", "rarity": "legendary"},
    "Ring of Earth Elemental Command": {"parent": "Ring of Elemental Command", "rarity": "legendary"},
    "Ring of Fire Elemental Command": {"parent": "Ring of Elemental Command", "rarity": "legendary"},
    "Ring of Water Elemental Command": {"parent": "Ring of Elemental Command", "rarity": "legendary"},
    "Rod of the Pact Keeper, +1": {"parent": "Rod of the Pact Keeper", "rarity": "uncommon", "bonus": 1},
    "Rod of the Pact Keeper, +2": {"parent": "Rod of the Pact Keeper", "rarity": "rare", "bonus": 2},
    "Rod of the Pact Keeper, +3": {"parent": "Rod of the Pact Keeper", "rarity": "very rare", "bonus": 3},
}
# The plain "Potion of healing" row of the Potions of Healing table (p.188) is the common
# 2d4 + 2 potion; the stronger rows are VARIANTS above.
RARITY_OVERRIDE = {"Potion of Healing": "common"}

# p.197 rod type lines are garbled; read from the page image. The Pact Keeper's attunement
# wraps onto a second line ("requires attunement by a warlock)").
ROD_CAT = {"Rod of the Pact Keeper": "Rod, uncommon (+1), rare (+2), or very rare (+3) (requires attunement by a warlock)",
           "Rod of Resurrection": "Rod, legendary (requires attunement by a cleric, druid, or paladin)",
           "Rod of Rulership": "Rod, rare (requires attunement)"}


def main():
    pgs = pages(BOOK)
    raw = collect_bodies(pgs)
    sums = load_summaries(UNIT)
    entries = []
    for h, body in raw:
        if not in_scope(h["name"]):
            continue
        name = h["name"]
        s = sums.get(name, {})
        cat = ROD_CAT.get(name, h["cat"])
        kind, rarity, att, base = parse_cat(cat, name)
        if name == "Orb of Dragonkind":
            kind, rarity = "artifact", "artifact"
        if name == "Moonblade":
            kind = "sentient"
        rarity = RARITY_OVERRIDE.get(name, rarity)
        bonus, charges = parse_mechanics(body, kind)
        if "bonus" in s:
            bonus = s["bonus"]
        if "base" in s:
            base = s["base"]
        if "charges" in s:
            charges = s["charges"]
        magic = {}
        if bonus is not None:
            magic["bonus"] = bonus
        if base:
            magic["baseItem"] = base
        if charges:
            magic["charges"] = charges
        props = s.get("properties", [])
        if props:
            magic["properties"] = props
        entry = {"name": name, "kind": kind}
        if s.get("aliases"):
            entry["aliases"] = s["aliases"]
        if rarity:
            entry["rarity"] = rarity
        if att:
            entry["attunement"] = att
        if magic:
            entry["magic"] = magic
        entry["summary"] = s.get("summary", "TODO")
        entry["source"] = {"book": BOOK, "page": h["page"]}
        entries.append(entry)
    by_name = {e["name"]: e for e in entries}
    for vname, v in VARIANTS.items():
        par = by_name[v["parent"]]
        s = sums[vname]
        ve = {"name": vname, "kind": par["kind"], "rarity": v["rarity"]}
        if "attunement" in par:
            ve["attunement"] = dict(par["attunement"])
        magic = {}
        if "bonus" in v:
            magic["bonus"] = v["bonus"]
        if par.get("magic", {}).get("charges"):
            magic["charges"] = dict(par["magic"]["charges"])
        if s.get("properties"):
            magic["properties"] = s["properties"]
        if magic:
            ve["magic"] = magic
        ve["summary"] = s["summary"]
        ve["source"] = dict(par["source"])
        entries.append(ve)
    expected = build_expected(pgs)
    # table-only redirects with no heading are documented, not expected
    expected = [e for e in expected if e not in ("Magic armor (roll d12)", "Plate armor of resistance")]
    write_unit("items", UNIT, [BOOK], expected, entries)


if __name__ == "__main__":
    main()
