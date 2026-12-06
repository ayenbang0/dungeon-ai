"""Extractor for unit monsters-other-books. Reads raw/* via common, writes data/monsters/monsters-other-books.json.

Stat blocks are anchored on their line-start "Armor Class <n>" line. The name is the nearest
heading above the type line; mechanical fields are parsed from the joined block text.
Free text comes from tools/extract/summaries/monsters-other-books.json (own-words condensation).
Contract: deterministic; same raw input gives the same output. Throws on missing mandatory fields.
"""
import os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

UNIT = "monsters-other-books"
CATEGORY = "monsters"
BOOKS = ["dungeon-master-s-guide", "xanathar-s-guide-to-everything", "tasha-s-cauldron-of-everything",
         "guildmasters-guide-to-ravnica", "the-tortle-package", "player-s-handbook"]
# Page ranges (PDF page numbers) that hold this slice's stat blocks in each book.
RANGES = {
    "dungeon-master-s-guide": (62, 64),
    "xanathar-s-guide-to-everything": (169, 171),
    "tasha-s-cauldron-of-everything": (17, 170),
    "guildmasters-guide-to-ravnica": (167, 258),
    "the-tortle-package": (21, 23),
    "player-s-handbook": (305, 312),
}
SIZES = ("tiny", "small", "medium", "large", "huge", "gargantuan")
AC_LINE = re.compile(r"^(?:Armor|Armar|Armo[rl])\s*(?:Class|C1ass)\s*(\d+)\s*(\((.*)\))?", re.I)
TYPE_LINE = re.compile(r"^(%s)\s+([a-z]+)\b\s*(\(([^)]*)\))?,?\s*(.*)$" % "|".join(SIZES), re.I)

# Garbled PDF text fixes applied to each line before parsing.
OCR_FIX = [("Armar", "Armor"), ("Hil Poinls", "Hit Points"), ("Hil Points", "Hit Points"),
           ("beasl", "beast"), ("beost", "beast"), ("una/igned", "unaligned"), ("unaJigned", "unaligned"),
           ("neulral", "neutral"), ("nalural", "natural"), ("chaotlC evll", "chaotic evil"),
           ("chaotlC", "chaotic"), ("c1imb", "climb"), ("Chalienge", "Challenge"), ("Ieather", "leather"),
           ("SlR", "STR"), ("INl", "INT"), ("INI", "INT"), ("fI.", "ft."), ("Kl", "")]

ABIL = re.compile(r"\b(STR|DEX|CON|INT|WIS|CHA)\s*(\d+)\s*\(([+-]\d+)\)")
DAMAGE = re.compile(r"Hit:\s*(\d+)\s*\((\d+d\d+(?:\s*[+-]\s*\d+)?|\d+)\)\s*([a-z]+)\s+damage", re.I)
TO_HIT = re.compile(r"(Melee|Ranged|Melee or Ranged) (?:Weapon|Spell) Attack:\s*([+-]\s*\d+)\s*to hit", re.I)
SECTION = re.compile(r"^(TRAITS|ACTIONS|BONUS ACTIONS|REACTIONS|LEGENDARY ACTIONS|LAIR ACTIONS)\b", re.I)
ACTION_HEAD = re.compile(r"^([A-Z][A-Za-z'\- ]{1,44}?)\.\s")


def clean(t):
    for a, b in [("\xad", ""), ("\u2013", "-"), ("\u2014", "-"), ("\u2019", "'"), ("\u201c", '"'),
                  ("\u201d", '"'), ("\ufb01", "fi"), ("\ufb02", "fl")]:
        t = t.replace(a, b)
    return t


def fix(line):
    for a, b in OCR_FIX:
        line = line.replace(a, b)
    return line


def book_lines(book, first, last):
    """(pdf_page, line) for every text line in [first, last], in reading order, OCR-fixed."""
    out = []
    for p in common.pages(book):
        if not (first <= p["page"] <= last):
            continue
        for b in common.page_blocks_reading_order(p):
            for ln in clean(b["text"]).split("\n"):
                ln = ln.strip()
                if ln:
                    out.append((p["page"], fix(ln)))
    return out


def norm(s):
    return re.sub(r"[^A-Z0-9]", "", s.upper())


def heading_like(s):
    s = s.strip(" .")
    if not (1 <= len(s) <= 40) or any(c.isdigit() for c in s) or any(c in s for c in ":;()\"'.,"):
        return False
    alpha = [c for c in s if c.isalpha()]
    if len(alpha) < 3:
        return False
    if norm(s) in {"STR", "DEX", "CON", "INT", "WIS", "CHA", "ACTIONS", "REACTIONS", "TRAITS", "LEGENDARYACTIONS"}:
        return False
    upper = sum(1 for c in alpha if c.isupper()) / len(alpha)
    return upper >= 0.8 or all(w[:1].isupper() or w.lower() in ("of", "the", "and", "a", "to") for w in s.split())


def title_case(s):
    return " ".join(w.capitalize() if w.isupper() else w for w in s.split())


def find_anchors(lines, first_idx_guard=0):
    """Indices of Armor Class lines that open a stat block, with their name and type line index."""
    anchors = []
    for i, (pg, ln) in enumerate(lines):
        if AC_LINE.match(ln):
            anchors.append(i)
    return anchors


def name_and_type(lines, ac_i):
    """Walks back from the AC line to find the type line and the heading above it."""
    type_i = None
    for j in range(ac_i - 1, max(-1, ac_i - 8), -1):
        if TYPE_LINE.match(lines[j][1]):
            type_i = j
            break
    if type_i is None:
        return None, None
    name = None
    for j in range(type_i - 1, max(-1, type_i - 5), -1):
        cand = lines[j][1]
        if heading_like(cand) and not TYPE_LINE.match(cand):
            name = cand.strip(" .")
            break
    return name, type_i


def block_text(lines, start, end):
    return " ".join(l for _, l in lines[start:end])


def parse_cr(text):
    m = re.search(r"Challenge\s*([0-9/]+)\s*\(([\d,]+)\s*XP\)", text, re.I)
    if not m:
        return None, None
    cr = m.group(1)
    if cr == "1/8" or cr == "1/4" or cr == "1/2" or cr.isdigit():
        return cr, int(m.group(2).replace(",", ""))
    return None, None


def parse_attacks(body):
    """Yields (name, attack dict or None) for each Name. text paragraph in an action section."""
    return None


def parse_entry(lines, ac_i, type_i, name, end):
    """Builds a Monster dict from a stat block whose AC line is at ac_i and type line at type_i.
    Returns None if the block lacks mandatory fields (reported by caller)."""
    text = block_text(lines, type_i, end)
    m_type = TYPE_LINE.match(lines[type_i][1])
    size = m_type.group(1).lower()
    mtype = m_type.group(2).lower()
    tags_raw = m_type.group(4) or ""
    align = (m_type.group(5) or "").strip()
    m_ac = AC_LINE.match(lines[ac_i][1])
    ac = int(m_ac.group(1))
    m_hp = re.search(r"Hit Points\s*(\d+)\s*\(([^)]+)\)", text)
    if not m_hp:
        raise ValueError(f"{name}: no Hit Points")
    hp_avg = int(m_hp.group(1))
    dice = m_hp.group(2).replace(" ", "")
    abilities = {a.lower(): int(v) for a, v, _ in ABIL.findall(text)}
    if set(abilities) != {"str", "dex", "con", "int", "wis", "cha"}:
        raise ValueError(f"{name}: abilities {sorted(abilities)}")
    cr, xp = parse_cr(text)
    if cr is None:
        raise ValueError(f"{name}: no Challenge/XP")
    m_pp = re.search(r"passive Perception\s*(\d+)", text)
    if not m_pp:
        raise ValueError(f"{name}: no passive Perception")
    return {
        "size": size, "type": mtype, "tags": [t.strip().lower() for t in tags_raw.split(",") if t.strip()],
        "alignment": align, "ac": ac, "hp": {"average": hp_avg, "dice": dice},
        "abilities": abilities, "cr": cr, "xp": xp, "passivePerception": int(m_pp.group(1)),
        "text": text,
    }


def main():
    summaries = common.load_summaries(UNIT)
    entries, expected, problems = [], [], []
    for book in BOOKS:
        first, last = RANGES[book]
        lines = book_lines(book, first, last)
        ac_idx = [i for i, (_, l) in enumerate(lines) if AC_LINE.match(l)]
        expected.extend([])  # filled below from line counts per book
        for k, ac_i in enumerate(ac_idx):
            name, type_i = name_and_type(lines, ac_i)
            if type_i is None or name is None:
                problems.append(f"{book} p{lines[ac_i][0]}: no name/type for AC line '{lines[ac_i][1]}'")
                continue
            end = ac_idx[k + 1] if k + 1 < len(ac_idx) else len(lines)
            # Trim the next block's name/type lines off the end of this block.
            nxt = name_and_type(lines, ac_idx[k + 1]) if k + 1 < len(ac_idx) else (None, None)
            if nxt[1] is not None:
                end = nxt[1]
                # the next block's heading sits above its type line; cut it off too
                while end > ac_i and not heading_like(lines[end - 1][1]):
                    break
                if end - 1 > ac_i and heading_like(lines[end - 1][1]):
                    end -= 1
            try:
                entries.append((book, name, lines[type_i][0], parse_entry(lines, ac_i, type_i, name, end)))
            except ValueError as err:
                problems.append(f"{book} p{lines[ac_i][0]}: {err}")
    print(f"parsed {len(entries)} blocks; {len(problems)} problems")
    for p in problems:
        print("  PROBLEM", p)
    return entries, problems


if __name__ == "__main__":
    e, p = main()
    for book, name, page, d in e:
        print(book, page, name, d["ac"], d["hp"], d["cr"], d["abilities"])
