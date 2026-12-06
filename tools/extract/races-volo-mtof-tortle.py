"""Extractor for unit races-volo-mtof-tortle.

Owns ONLY this unit's files. Reads raw/<book>/pages.jsonl via common.py,
merges authored prose from summaries/races-volo-mtof-tortle.json, and calls
write_unit(...). Re-running reproduces data/races/races-volo-mtof-tortle.json.

Coverage: every playable race/subrace printed in Volo's Guide to Monsters
ch.2, Mordenkainen's Tome of Foes (duergar, eladrin, sea elf, shadar-kai,
githyanki, githzerai, deep gnome, nine archdevil tiefling subraces) and
The Tortle Package (tortle).

Method: flowing text (common.text) is sliced into per-entry spans with
unique literal anchors; ASI/size/speed/languages are parsed from those
spans with regexes (numbers come from the raw text, never hand-typed).
Trait prose and summaries are authored own-words condensations from
summaries/<unit>.json. `expected` is a literal list transcribed from the
books' own race lists, cross-checked by an independent block-heading scan.
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, text, write_unit, load_summaries  # noqa: E402

UNIT = "races-volo-mtof-tortle"

VOLO = "volo-s-guide-to-monsters"
MTOF = "mordenkainen-s-tome-of-foes"
TORTLE = "the-tortle-package"

# ---------------------------------------------------------------- helpers

def dehyphen(t):
    """Clean PDF text artifacts: drop soft hyphen line-breaks, join lines."""
    t = t.replace("-\n", "")
    t = t.replace("\n", " ")
    t = re.sub(r"\s+", " ", t)
    return t


ABILITY = {"strength": "str", "dexterity": "dex", "constitution": "con",
           "intelligence": "int", "wisdom": "wis", "charisma": "cha"}


def parse_asi(section):
    """Parse {'str': 2, ...} from 'Your X score increases by N' sentences."""
    asi = {}
    # OCR splits words with a middle dot at line ends ("in\u00b7 creases", MToF Sea Elf p63).
    section = re.sub(r"(\w)[\u00b7-]\s+(\w)", r"\1\2", section)
    for m in re.finditer(r"(\w+)\s+score\s+increases\s+by\s+(\d+)", section, re.I):
        asi[ABILITY[m.group(1).lower()]] = int(m.group(2))
    for m in re.finditer(r"(\w+)\s+score\s+is\s+reduced\s+by\s+(\d+)", section, re.I):
        asi[ABILITY[m.group(1).lower()]] = -int(m.group(2))
    m = re.search(r"Your ([\w\s,]+?) scores each increase by (\d+)", section, re.I)
    if m:
        for name in re.split(r",|and", m.group(1)):
            name = name.strip().lower()
            if name in ABILITY:
                asi[ABILITY[name]] = int(m.group(2))
    return asi


def parse_speed(section):
    m = re.search(r"base walking speed is (\d+)", section, re.I)
    return int(m.group(1)) if m else None


def parse_speed_other(section):
    out = {}
    m = re.search(r"swimming speed of (\d+)", section, re.I)
    if m:
        out["swim"] = int(m.group(1))
    m = re.search(r"climbing speed of (\d+)", section, re.I)
    if m:
        out["climb"] = int(m.group(1))
    return out


LANG_FIX = {"ore": "Orc", "auran": "Auran", "aquan": "Aquan",
            "celestial": "Celestial", "draconic": "Draconic",
            "common": "Common", "goblin": "Goblin", "giant": "Giant",
            "elvish": "Elvish", "primordial": "Primordial",
            "abyssal": "Abyssal", "gith": "Gith", "undercommon": "Undercommon",
            "dwarvish": "Dwarvish", "gnomish": "Gnomish", "infernal": "Infernal"}


def parse_languages(section):
    """Parse the 'speak, read, and write X (and Y)' sentence; drop open choices."""
    m = re.search(r"speak, read, and write ([^.]+)", section, re.I)
    if not m:
        m = re.search(r"read and write ([\w ,]+?)(?:, but|\.)", section, re.I)
    if not m:
        return []
    langs = []
    for part in re.split(r",|\band\b", m.group(1)):
        p = part.strip().lower()
        if not p:
            continue
        if "choice" in p:
            # "one other language of your choice" (Tabaxi): keep the open pick like the PHB unit does.
            if "one" in p and "One extra language" not in langs:
                langs.append("One extra language")
            continue
        langs.append(LANG_FIX.get(p, part.strip()))
    return langs


def norm_block(t):
    return re.sub(r"[^A-Z]", "", t.upper())


def find_span(book_text, start, end):
    i = book_text.find(start)
    assert i >= 0, f"anchor missing: {start!r}"
    j = book_text.find(end, i + len(start)) if end else len(book_text)
    assert j >= 0, f"end anchor missing: {end!r}"
    return dehyphen(book_text[i:j])


# PHB base facts referenced by MToF ("the dwarf/gnome/elf/tiefling traits in
# the Player's Handbook"). Merged for single-valued fields only; traits[] and
# proficiencies[] hold this slice's own grants, merged via `parent`.
BASE_ASI = {"Elf": {"dex": 2}, "Dwarf": {"con": 2}, "Gnome": {"int": 2},
            "Tiefling": {"cha": 2, "int": 1}}
BASE_KEY = {"Elf": "dex", "Dwarf": "con", "Gnome": "int", "Tiefling": "cha"}
BASE_LANGS = {"Elf": ["Common", "Elvish"], "Dwarf": ["Common", "Dwarvish"],
              "Gnome": ["Common", "Gnomish"], "Tiefling": ["Common", "Infernal"]}
BASE_SIZE = {"Elf": "Medium", "Dwarf": "Medium", "Gnome": "Small",
             "Tiefling": "Medium"}
BASE_SPEED = {"Elf": 30, "Dwarf": 25, "Gnome": 25, "Tiefling": 30}

# ---------------------------------------------------------------- tortle cipher
# The Tortle Package sets trait body text in a custom-encoded Bookmania
# subset: bytes are Caesar-shifted +8 (case-preserving for the glyphs used),
# 0x18 is the word space, and three codepoints are ligatures/punctuation
# (0xCC apostrophe, 0xD5 'fi', U+05E5 'ff'). Trait headings and flavor
# sentences stay plain on the same lines: on a line holding 0x18, the text
# before the first 0x18 is the plain heading, the rest decodes with +8.
# Only page 4 up to the "Tortle Guides" heading holds mechanics.

LIGATURES = {"\u00cc": "\u2019", "\u00d5": "fi", "\u05e5": "ff",
             "\u00c9": "\u201c", "\u00ca": "\u201d"}


def _plus8(s):
    out = []
    for c in s:
        o = ord(c)
        if 0x18 <= o <= 0x7e:
            out.append(chr(o + 8))
        else:
            out.append(c)
    return "".join(out)


def decode_tortle(blocks):
    raw = "\n".join(b["text"] for b in blocks)
    raw = raw.split("Tortle Guides")[0]
    raw = "".join(LIGATURES.get(c, c) for c in raw)
    # Hyphenated line breaks glue directly; every other line break is a space.
    parts, cur = [], ""
    for ln in raw.split("\n"):
        if cur.endswith("-"):
            nxt = ln[:1]
            assert nxt and nxt in "abcdefghijklmnopqrstuvwxyz`'\"([{", (
                f"bad hyphen join: {cur[-20:]!r} + {ln[:20]!r}")
            cur = cur[:-1] + ln
        else:
            if cur:
                parts.append(cur)
            cur = ln
    if cur:
        parts.append(cur)
    # Per line, text before the first 0x18 is the plain heading; the rest is
    # +8 cipher. A heading may carry a cipher suffix (dehyphenated word) or
    # be a pure-letter cipher word: split at the first cipher-only char, and
    # for all-letter heads pick the more English-looking decoding.
    tiny = {"the", "your", "you", "a", "an", "and", "to", "of", "is", "are",
            "with", "for", "can", "all", "in", "on", "as", "it", "its", "by",
            "or", "at", "be", "this", "that", "they", "them", "their"}
    lines = []
    for ln in parts:
        if "\x18" not in ln:
            assert re.fullmatch(r"[ A-Za-z0-9.,;:'\"()!?&/$%+-]*", ln), (
                f"suspicious plain tortle line: {ln[:80]!r}")
            lines.append(ln)
            continue
        i = ln.index("\x18")
        head, tail = ln[:i], _plus8(ln[i:])
        m = re.search(r"[\[\]\\^_`{|}~$*#0-9]", head)
        if m:
            lines.append(head[:m.start()] + _plus8(head[m.start():]) + tail)
        else:
            plain_hits = sum(w in tiny for w in
                             re.findall(r"[A-Za-z]+", head.lower()))
            cipher_hits = sum(w in tiny for w in
                              re.findall(r"[A-Za-z]+", _plus8(head).lower()))
            lines.append(head + tail if plain_hits >= cipher_hits
                         else _plus8(head) + tail)
    text = re.sub(r"\s+", " ", " ".join(lines)).strip()
    for probe in ("base AC of 17", "1d4 + your Strength",
                  "speak, read, and write Aquan", "Shell Defense",
                  "Your size is Medium", "survival instincts"):
        assert probe in text, f"tortle decode failed on {probe!r}"
    assert "\x18" not in text
    return text
def _norm_block(s):
    return re.sub(r"[^A-Z]", "", s.upper())


def check_discovery(discovery):
    """Names whose heading prefix is not found in raw blocks on the given
    page range. Uses raw blocks, a different signal than flowing-text spans."""
    missing = []
    for name, (book, first, last, prefix) in discovery.items():
        found = False
        for p in pages(book):
            if not (first <= p["page"] <= last):
                continue
            for b in p["blocks"]:
                if _norm_block(b["text"][:60]).startswith(prefix):
                    found = True
                    break
            if found:
                break
        if not found:
            missing.append(name)
    return missing


# Race-chapter page ranges scanned for trait headings the specs might miss.
EXTRA_RANGES = [
    (VOLO, 104, 122),
    (MTOF, 60, 66),    # elves: eladrin, sea elf, shadar-kai
    (MTOF, 80, 84),    # duergar
    (MTOF, 96, 98),    # gith
    (MTOF, 112, 116),  # deep gnome
    (TORTLE, 1, 28),
]
NON_ENTRY_TRAITS = {
    "GITHYANKIPERSONALITYTRAITS",
    "GITHZERAIPERSONALITYTRAITS",
    "GITHYANKIIDEALS",
    "GITHYANKIBONDS",
    "GITHYANKIFLAWS",
    # Real trait sections that are not separate entries: the shared gith
    # base (consumed via base_span), the p119 monstrous-race rules header,
    # and a deep-gnome personality table.
    "GITHTRAITS",
    "RACIALTRAITS",
    "GNOMEPERSONALITYTRAITS",
}


def check_discovery_extra(discovery):
    """Every X-TRAITS heading in the race chapters, normalized. Entries
    missing from EXPECTED/SPECS show up here as unlisted names."""
    covered = {_norm_block(v[3]) for v in discovery.values()}
    found = set()
    for book, first, last in EXTRA_RANGES:
        for p in pages(book):
            if not (first <= p["page"] <= last):
                continue
            for b in p["blocks"]:
                head = _norm_block(b["text"].split("\n")[0])
                if head.endswith("TRAITS") and len(head) < 45:
                    found.add(head)
    return sorted(n for n in found
                  if n not in NON_ENTRY_TRAITS and not any(
                      n == c or c.startswith(n) or n.startswith(c) for c in covered))


# ---------------------------------------------------------------- entry specs
# name, book, span anchors (ordered), page, parent/base, proficiencies.
SPECS = [
    # Volo's Guide to Monsters, ch. 2 (in document order)
    dict(name="Aasimar", book=VOLO, start="AASIMAR TRAITS", end="PROTECTOR AASIMAR", page=105, profs=[]),
    dict(name="Protector Aasimar", book=VOLO, start="PROTECTOR AASIMAR", end="SCOURGE AASIMAR", page=106, parent="Aasimar", profs=[]),
    dict(name="Scourge Aasimar", book=VOLO, start="SCOURGE AASIMAR", end="FALLEN AASIMAR", page=106, parent="Aasimar", profs=[]),
    dict(name="Fallen Aasimar", book=VOLO, start="FALLEN AASIMAR", end="FIRBOLG TRAITS", page=106, parent="Aasimar", profs=[]),
    dict(name="Firbolg", book=VOLO, start="FIRBOLG TRAITS", end="GOLIATH TRAITS", page=108, profs=[]),
    dict(name="Goliath", book=VOLO, start="GOLIATH TRAITS", end="KENKU TRAITS", page=110, profs=["Athletics"]),
    dict(name="Kenku", book=VOLO, start="KENKU TRAITS", end="IZARDFOLK TRAITS", page=112, profs=[]),
    dict(name="Lizardfolk", book=VOLO, start="IZARDFOLK TRAITS", end="ABAXI TRAITS", page=114, profs=[]),
    dict(name="Tabaxi", book=VOLO, start="ABAXI TRAITS", end="TRITON TRAITS", page=116, profs=["Perception", "Stealth"]),
    dict(name="Triton", book=VOLO, start="TRITON TRAITS", end="MONSTROUS ADVENTURERS", page=118, profs=[]),
    dict(name="Bugbear", book=VOLO, start="BUGBEAR TRAITS", end="GOBLIN TRAITS", page=120, profs=["Stealth"]),
    dict(name="Goblin", book=VOLO, start="GOBLIN TRAITS", end="HOBGOBLIN TRAITS", page=120, profs=[]),
    dict(name="Hobgoblin", book=VOLO, start="HOBGOBLIN TRAITS", end="KOBOLD TRAITS", page=120, profs=["light armor", "Two martial weapons of your choice"]),
    dict(name="Kobold", book=VOLO, start="KOBOLD TRAITS", end="0RC TRAITS", page=120, profs=[]),
    dict(name="Orc", book=VOLO, start="0RC TRAITS", end="YUAN-TI PUREBLOOD TRAITS", page=121, profs=["Intimidation"]),
    dict(name="Yuan-ti Pureblood", book=VOLO, start="YUAN-TI PUREBLOOD TRAITS", end="HEIGHT AND WEIGHT", page=121, profs=[]),
    # Mordenkainen's Tome of Foes: nine archdevil tiefling subraces, ch.1
    dict(name="Asmodeus Tiefling", book=MTOF, start="connected to Nessus command the power",
         end="The crumbling realm of Maladomini", page=22, parent="Tiefling", base="Tiefling", phb_ref=True, profs=[]),
    dict(name="Baalzebul Tiefling", book=MTOF, start="The crumbling realm of Maladomini",
         end="The great city of Dis occupies", page=22, parent="Tiefling", profs=[]),
    dict(name="Dispater Tiefling", book=MTOF, start="The great city of Dis occupies",
         end="A master manipulator, Fierna", page=22, parent="Tiefling", profs=[]),
    dict(name="Fierna Tiefling", book=MTOF, start="A master manipulator, Fierna",
         end="criminal mastermind", page=22, parent="Tiefling", profs=[]),
    dict(name="Glasya Tiefling", book=MTOF, start="criminal mastermind",
         end="Frozen Stygia", page=23, parent="Tiefling", profs=[]),
    dict(name="Levistus Tiefling", book=MTOF, start="Frozen Stygia",
         end="great miser Mammon", page=23, parent="Tiefling", profs=[]),
    dict(name="Mammon Tiefling", book=MTOF, start="great miser Mammon",
         end="frozen realm of Cania", page=23, parent="Tiefling", profs=[]),
    dict(name="Mephistopheles Tiefling", book=MTOF, start="frozen realm of Cania",
         end="blood tie to Zariel", page=24, parent="Tiefling", profs=[]),
    dict(name="Zariel Tiefling", book=MTOF, start="blood tie to Zariel",
         end="DEVIL CUSTOMIZATION", page=24, parent="Tiefling", profs=[]),
    # MToF elves, ch.2
    dict(name="Eladrin", book=MTOF, start="ELADRIN TRAITS", end="Sea elves fell in love",
         page=63, parent="Elf", base="Elf", profs=[]),
    dict(name="Sea Elf", book=MTOF, start="SEA ELF TRAITS", end="Sworn to the Raven Queen",
         page=63, parent="Elf", base="Elf",
         profs=["spear", "trident", "light crossbow", "net"]),
    dict(name="Shadar-kai", book=MTOF, start="Sworn to the Raven Queen", end="ELF TABLES",
         page=64, parent="Elf", base="Elf", profs=[]),
    # MToF duergar, ch.3
    dict(name="Duergar", book=MTOF, start="DUERGAR TRAITS", end="DWARF TABLES",
         page=82, parent="Dwarf", base="Dwarf", profs=[]),
    # MToF gith, ch.4 (base section shared by both subraces)
    dict(name="Githyanki", book=MTOF, start="The brutal githyanki are trained",
         end="In their fortresses within Limbo", page=97, parent="Gith",
         base_span=("G ITH TRAITS", "The brutal githyanki are trained"),
         profs=["light armor", "medium armor", "shortsword", "longsword", "greatsword"]),
    dict(name="Githzerai", book=MTOF, start="In their fortresses within Limbo",
         end="RANDOM HEIGHT AND WEIGHT", page=97, parent="Gith",
         base_span=("G ITH TRAITS", "The brutal githyanki are trained"), profs=[]),
    # MToF deep gnome, ch.5
    dict(name="Deep Gnome", book=MTOF, start="EEP GNOME TRAITS", end="O PTIONAL DEEP GNOME FEAT",
         page=114, parent="Gnome", base="Gnome", profs=[]),
    # The Tortle Package (decoded separately)
    dict(name="Tortle", book=TORTLE, start=None, end=None, page=4, profs=["Survival"]),
]

LANG_EXTRA = {"Githyanki": ["One extra language"]}
SIZE_OVERRIDE = {"Aasimar": "Medium", "Githyanki": "Medium", "Githzerai": "Medium"}

# Transcribed from the books' own lists: Volo ch.2 intro (p.104) names the
# seven; the MONSTROUS ADVENTURERS section (pp.119-121) adds the six;
# MToF's TIEFLING SUBRACES list (p.22) names the nine; MToF elf/dwarf/gith/
# gnome chapters name their subraces; the Tortle Package presents the tortle.
EXPECTED = [
    "Aasimar", "Protector Aasimar", "Scourge Aasimar", "Fallen Aasimar",
    "Firbolg", "Goliath", "Kenku", "Lizardfolk", "Tabaxi", "Triton",
    "Bugbear", "Goblin", "Hobgoblin", "Kobold", "Orc", "Yuan-ti Pureblood",
    "Asmodeus Tiefling", "Baalzebul Tiefling", "Dispater Tiefling",
    "Fierna Tiefling", "Glasya Tiefling", "Levistus Tiefling",
    "Mammon Tiefling", "Mephistopheles Tiefling", "Zariel Tiefling",
    "Eladrin", "Sea Elf", "Shadar-kai",
    "Duergar", "Githyanki", "Githzerai", "Deep Gnome",
    "Tortle",
]

# Independent cross-check: (book, first page, last page, heading prefix) for
# the trait-section heading of each entry; resolved by scanning raw blocks,
# a different signal than the flowing-text anchor slicing above.
DISCOVERY = {
    "Aasimar": (VOLO, 105, 105, "AASIMARTRAITS"),
    "Protector Aasimar": (VOLO, 106, 106, "PROTECTOR"),
    "Scourge Aasimar": (VOLO, 106, 106, "SCOURGE"),
    "Fallen Aasimar": (VOLO, 106, 106, "FALLEN"),
    "Firbolg": (VOLO, 108, 108, "FIRBOLGTRAITS"),
    "Goliath": (VOLO, 110, 110, "GOLIATHTRAITS"),
    "Kenku": (VOLO, 112, 112, "KENKUTRAITS"),
    "Lizardfolk": (VOLO, 114, 114, "LIZARDFOLKTRAITS"),
    "Tabaxi": (VOLO, 116, 116, "TABAXITRAITS"),
    "Triton": (VOLO, 118, 118, "TRITONTRAITS"),
    "Bugbear": (VOLO, 120, 120, "BUGBEARTRAITS"),
    "Goblin": (VOLO, 120, 120, "GOBLINTRAITS"),
    "Hobgoblin": (VOLO, 120, 120, "HOBGOBLINTRAITS"),
    "Kobold": (VOLO, 120, 120, "KOBOLDTRAITS"),
    "Orc": (VOLO, 121, 121, "RCTRAITS"),
    "Yuan-ti Pureblood": (VOLO, 121, 121, "YUANTIPUREBLOODTRAITS"),
    "Asmodeus Tiefling": (MTOF, 22, 22, "ASMODEUS"),
    "Baalzebul Tiefling": (MTOF, 22, 22, "BAALZEBUL"),
    "Dispater Tiefling": (MTOF, 22, 22, "DISPATER"),
    "Fierna Tiefling": (MTOF, 22, 23, "FIERNA"),
    "Glasya Tiefling": (MTOF, 23, 23, "GLASYA"),
    "Levistus Tiefling": (MTOF, 23, 23, "LEVISTUS"),
    "Mammon Tiefling": (MTOF, 23, 23, "MAMMON"),
    "Mephistopheles Tiefling": (MTOF, 24, 24, "MEPHISTOPHELES"),
    "Zariel Tiefling": (MTOF, 24, 24, "ZARIEL"),
    "Eladrin": (MTOF, 63, 63, "ELADRINTRAITS"),
    "Sea Elf": (MTOF, 63, 63, "SEAELFTRAITS"),
    "Shadar-kai": (MTOF, 63, 64, "SHADAR"),
    "Duergar": (MTOF, 82, 82, "DUERGARTRAITS"),
    "Githyanki": (MTOF, 97, 97, "GITHYANKI"),
    "Githzerai": (MTOF, 97, 97, "GITHZERAI"),
    "Deep Gnome": (MTOF, 114, 114, "DEEPGNOME"),
    "Tortle": (TORTLE, 4, 4, "TORTLETRAITS"),
}


def main():
    summaries = load_summaries(UNIT)
    assert len(summaries) == 33, f"summaries has {len(summaries)} entries, want 33"

    texts = {VOLO: text(VOLO, 104, 122), MTOF: text(MTOF, 1, 258)}

    tp4 = [p for p in pages(TORTLE) if p["page"] == 4][0]
    tortle_text = decode_tortle(tp4["blocks"])
    for probe in ("base AC of 17", "1d4 + your Strength",
                  "speak, read, and write Aquan", "Shell Defense"):
        assert probe in tortle_text, f"tortle decode failed on {probe!r}"

    entries = []
    for spec in SPECS:
        name = spec["name"]
        sm = summaries[name]
        book = spec["book"]
        if book == TORTLE:
            section = tortle_text
        else:
            bt = texts[book]
            if "base_span" in spec:
                b0, b1 = spec["base_span"]
                section = find_span(bt, b0, b1) + " " + find_span(bt, spec["start"], spec["end"])
            else:
                section = find_span(bt, spec["start"], spec["end"])

        asi = parse_asi(section)
        base = spec.get("base") or (spec.get("parent")
                                   if spec.get("parent") in BASE_ASI else None)
        if base:
            # Variant sections restating the base's key ability give the
            # complete ASI (Dispater Cha+2/Dex+1 replaces Int+1); sections
            # naming only the delta merge over the PHB base (Eladrin Cha+1).
            if BASE_KEY[base] not in asi:
                asi = {**BASE_ASI[base], **asi}
        assert asi, f"no ASI parsed for {name}"
        # Subrace entries with a parent (Protector/Scourge/Fallen Aasimar)
        # inherit size/speed/languages from the already-built parent entry.
        # Other parents (Tiefling/Elf/...) are PHB bases, not entries here.
        pref = None
        if spec.get("parent"):
            pref = next((e for e in entries if e["name"] == spec["parent"]),
                        None)
        if pref and not base:
            # Aasimar subraces state only their +1; the base Cha+2 lives in
            # the parent entry built above, so the entry carries the full ASI.
            asi = {**pref["abilityScoreIncrease"], **asi}

        speed = parse_speed(section) or (BASE_SPEED[base] if base else None) or (pref["speed"] if pref else None)
        assert speed, f"no speed for {name}"
        if base and not parse_speed(section) and spec.get("phb_ref"):
            assert ("traits in the Player" in section
                    or "traits they share with other" in section
                    or "replace the tiefling" in section), f"PHB base ref missing for {name}"

        m = re.search(r"Your size is (\w+)", section)
        size = (m.group(1) if m else
                SIZE_OVERRIDE.get(name) or (BASE_SIZE[base] if base else None)
                or (pref["size"] if pref else None))
        assert size, f"no size for {name}"

        if base:
            langs = BASE_LANGS[base] + [l for l in parse_languages(section)
                                        if l not in BASE_LANGS[base]]
        else:
            langs = parse_languages(section) or (pref["languages"] if pref else [])
        assert langs, f"no languages for {name}"
        # Githyanki Decadent Mastery grants a free language outside the Languages sentence (MToF p97).
        for extra in LANG_EXTRA.get(name, []):
            if extra not in langs:
                langs.append(extra)

        slow = dehyphen(section).lower()
        for p in spec["profs"]:
            assert all(w in slow for w in p.lower().split()), (
                f"proficiency {p!r} not in raw text for {name}")

        entry = {
            "name": name,
            "abilityScoreIncrease": asi,
            "size": size,
            "speed": speed,
            "speedOther": parse_speed_other(section),
            "languages": langs,
            "proficiencies": spec["profs"],
            "traits": sm["traits"],
            "summary": sm["summary"],
            "source": {"book": book, "page": spec["page"]},
        }
        if spec.get("parent"):
            entry["parent"] = spec["parent"]
        entries.append(entry)

    # Spot checks: parsed numbers must equal the book's exact values.
    by_name = {e["name"]: e for e in entries}
    assert by_name["Tortle"]["abilityScoreIncrease"] == {"str": 2, "wis": 1}
    assert by_name["Kobold"]["abilityScoreIncrease"] == {"dex": 2, "str": -2}
    assert by_name["Orc"]["abilityScoreIncrease"] == {"str": 2, "con": 1, "int": -2}
    assert by_name["Triton"]["abilityScoreIncrease"] == {"str": 1, "con": 1, "cha": 1}
    assert by_name["Githyanki"]["abilityScoreIncrease"] == {"int": 1, "str": 2}
    assert by_name["Githzerai"]["abilityScoreIncrease"] == {"int": 1, "wis": 2}
    assert by_name["Fallen Aasimar"]["abilityScoreIncrease"] == {"cha": 2, "str": 1}
    assert by_name["Duergar"]["abilityScoreIncrease"] == {"con": 2, "str": 1}
    assert by_name["Deep Gnome"]["abilityScoreIncrease"] == {"int": 2, "dex": 1}
    assert by_name["Eladrin"]["abilityScoreIncrease"] == {"dex": 2, "cha": 1}
    assert by_name["Zariel Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "str": 1}
    assert by_name["Levistus Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "con": 1}
    assert by_name["Mammon Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "int": 1}
    assert by_name["Glasya Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "dex": 1}
    assert by_name["Baalzebul Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "int": 1}
    assert by_name["Dispater Tiefling"]["abilityScoreIncrease"] == {"cha": 2, "dex": 1}
    assert by_name["Sea Elf"]["speedOther"] == {"swim": 30}
    assert by_name["Tortle"]["speed"] == 30
    assert by_name["Tortle"]["size"] == "Medium"
    assert by_name["Tortle"]["languages"] == ["Aquan", "Common"]
    assert by_name["Duergar"]["speed"] == 25
    assert by_name["Kenku"]["languages"] == ["Common", "Auran"]
    assert "Common" in by_name["Tabaxi"]["languages"]
    assert by_name["Githyanki"]["proficiencies"] == [
        "light armor", "medium armor", "shortsword", "longsword", "greatsword"]
    assert by_name["Hobgoblin"]["proficiencies"] == ["light armor", "Two martial weapons of your choice"]
    assert by_name["Sea Elf"]["abilityScoreIncrease"] == {"dex": 2, "con": 1}
    assert by_name["Tabaxi"]["languages"] == ["Common", "One extra language"]
    assert by_name["Protector Aasimar"]["languages"] == ["Common", "Celestial"]
    assert by_name["Fallen Aasimar"]["speed"] == 30
    assert by_name["Fallen Aasimar"]["size"] == "Medium"

    # Independent cross-check: scan raw blocks for each trait heading.
    missing = check_discovery(DISCOVERY)
    assert not missing, f"discovery found no heading for: {missing}"
    extra = sorted(set(check_discovery_extra(DISCOVERY)) - set(EXPECTED))
    assert not extra, f"unexpected extra trait headings: {extra}"

    write_unit("races", UNIT, [VOLO, MTOF, TORTLE], EXPECTED, entries)


if __name__ == "__main__":
    main()
