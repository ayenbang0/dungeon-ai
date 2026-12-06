"""Extractor for unit monsters-mtof: Mordenkainen's Tome of Foes bestiary (chapter 6), stat blocks on PDF pages
117-253 (Abyssal wretch through Yagnoloth).

Method
- Stream: every text block on pp. 117-253, in (page, column, y) order, classed by font size: stat block (< 9.55 pt,
  or italic up to ITALIC_S_MAX on pages whose stat block is set larger), heading (>= 10.5 pt) or body prose. Body
  prose stays out of the stat stream (a check confirms no body block holds stat-block keywords); the full stream feeds
  the lair sections. Tiny margin text (< 7 pt in the top/bottom margin: running heads, page numbers) and the
  SIDEBARS regions (variant boxes, madness tables, lore set inside a stat block's column) are dropped. KIND_OVERRIDE,
  SPLITS and BLOCK_LINES repair blocks the OCR mis-sized, mis-ordered or merged across both columns (each read from the
  page image). SUBS / RE_SUBS repair OCR misreads of the text layer, each checked on the page image.
- Segmentation: one stat block per "Armor Class" line; the "<Size> <type>, <alignment>" line just before it gives
  size/type/alignment (TYPE_LINES supplies the lines the text layer lacks, read from the page images). Names come from
  the ordered list NAMES (book order); the count must equal the number of "Armor Class" lines (140).
- Header fields are parsed from the text layer and checked for internal consistency: ability score vs printed
  modifier (a disagreeing or unreadable score is refused unless VERIFIED_ABILITY_FIXES gives the value read from the
  page image), HP dice average and CON bonus, hit die vs size, CR->XP, CR proficiency vs saves and skills, passive
  Perception (10 + Perception or WIS mod).
- Traits/actions/bonus actions/reactions/legendary actions: names and order are authored in
  summaries/monsters-mtof.json (checked against the page). Each name is located in the stream ("anchors" maps
  OCR-garbled spellings), its raw slice runs to the next name, and mechanics (attack kind, to-hit, reach/range, damage
  dice and type, save DC and ability, recharge, legendary cost) are parsed from that slice. Free text is the authored
  own-words text. Items printed on the page but missing from the text layer are authored from the image and marked
  "absent" (no raw slice to check). Checks on every item: every number in the authored text occurs in the raw slice;
  a parsed save DC occurs in the text; to-hit = PB + STR or DEX mod, or PB + spellcasting mod; save DC = 8 + PB + a
  mod; each damage average matches its dice; attacks have a reach (melee) and a range (ranged); a trait whose printed
  name carries a usage ("3/Day", "Recharge 5-6") states it in its text; spell save DC = 8 + PB + casting mod and spell
  attack = PB + casting mod. Values that break a formula but are printed that way were checked on the page images and
  are listed in PRINTED_ODDITIES (kept as printed).
- Spellcasting lists are parsed from the text layer and were checked against the page images.
- WITHHELD: stat blocks the book prints without a value the schema requires (the name stays in expected).
- expected: the book's index of stat blocks (PDF p4) united with the appendix creature lists (PDF pp. 254-255),
  OCR-garbled names canonicalised by INDEX_FIX / EXPECTED_CANON.
Run: python3 tools/extract/monsters-mtof.py      CHECK=1 prints diagnostics and writes /tmp/mtof_check.json only
(CHECK_OUT overrides the path; ONLY=name,name limits the run).
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common

BOOK = "mordenkainen-s-tome-of-foes"
UNIT = "monsters-mtof"
CATEGORY = "monsters"
FIRST_PAGE, LAST_PAGE = 117, 253

DRAGON_COLORS = []
# Stat-block text is set at 8.0-9.5 pt in this book; lore prose at 9.6 pt and up (KIND_OVERRIDE fixes the exceptions).
S_MAX = 9.55

ALIASES = {}

# Stat blocks in book order (the order of their "Armor Class" lines in the stream); names as in the book's appendix.
NAMES = [
    "Allip", "Astral dreadnought", "Balhannoth", "Berbalang", "Boneclaw", "Cadaver collector", "Choker",
    "Bronze scout", "Iron cobra", "Oaken bolter", "Stone defender", "Corpse flower", "Death lock",
    "Deathlock mastermind", "Deathlock wight", "Alkilith", "Armanite", "Bulezau", "Dybbuk", "Maurezhi", "Molydeus",
    "Nabassu", "Rutterkin", "Abyssal wretch", "Sibriex", "Wastrilith", "Baphomet", "Demogorgon", "Fraz-Urb'luu",
    "Graz'zt", "Juiblex", "Orcus", "Yeenoghu", "Zuggtmoy", "Derro", "Derro savant", "Black abishai", "Blue abishai",
    "Green abishai", "Red abishai", "White abishai", "Amnizu", "Hellfire engine", "Merregon", "Narzugon", "Nupperibo",
    "Orthon", "Bael", "Geryon", "Hutijin", "Moloch", "Titivilus", "Zariel", "Drow arachnomancer",
    "Drow favored consort", "Drow house captain", "Drow inquisitor", "Drow matron mother", "Drow shadowblade",
    "Duergar despot", "Duergar hammerer", "Duergar kavalrachni", "Duergar mind master", "Duergar screamer",
    "Duergar soulblade", "Duergar stone guard", "Duergar warlord", "Duergar xarrorn", "Eidolon", "Sacred statue",
    "Autumn eladrin", "Spring eladrin", "Summer eladrin", "Winter eladrin", "Leviathan", "Phoenix", "Elder tempest",
    "Zaratan", "Air elemental myrmidon", "Earth elemental myrmidon", "Fire elemental myrmidon",
    "Water elemental myrmidon", "Giff", "Githyanki gish", "Githyanki kith'rak", "Githyanki supreme commander",
    "Githzerai anarch", "Githzerai enlightened", "Gray render", "Howler", "Young kruthik", "Adult kruthik",
    "Kruthik hive lord", "Marut", "Meazel", "Nagpa", "Nightwalker", "Oblex spawn", "Adult oblex", "Elder oblex",
    "Ogre battering ram", "Ogre bolt launcher", "Ogre chain brute", "Ogre howdah", "Retriever", "Frost salamander",
    "Gloom weaver", "Shadow dancer", "Soul monger", "Skulk", "Skull lord", "The Angry", "The Hungry", "The Lonely",
    "The Lost", "The Wretched", "Star spawn grue", "Star spawn hulk", "Star spawn larva mage", "Star spawn mangler",
    "Star spawn seer", "Female steeder", "Male steeder", "Steel predator", "Stone cursed", "Sword wraith commander",
    "Sword wraith warrior", "Tortle", "Tortle druid", "Dire troll", "Rot troll", "Spirit troll", "Venom troll",
    "Vampiric mist", "Canoloth", "Dhergoloth", "Hydroloth", "Merrenoloth", "Oinoloth", "Yagnoloth",
]

# Type lines the text layer lacks, read from the page images.
TYPE_LINES = {
    "Sacred statue": "Large construct, as the eidolon's alignment",  # p195
    "Skulk": "Medium humanoid, chaotic neutral",  # p228
}

# Ability scores the text layer garbles (the printed modifier disagrees, or the score is unreadable); read from the
# rendered page images.
VERIFIED_ABILITY_FIXES = {
    "Elder tempest": {"int": 2, "wis": 21},  # p201: INT 2 (-4), WIS 21 (+5); the text layer lacks both
}
# Other header values the text layer gets wrong; read from the page images.
VERIFIED_HEADER_FIXES = {}
# Values that break a formula but are printed that way (each checked on the page image); kept as printed.
PRINTED_ODDITIES = {
    "Red abishai": ["_avg Bite 22"],  # p163: "22 (5d10 + 6)" printed; 5d10 + 6 averages 33
    "Deathlock mastermind": ["_dc Grave Bolts 16"],  # p130: DC 16 printed; 8 + PB 3 + CHA +3 would be 14
    "Amnizu": ["_hit Taskmaster Whip +11"],  # p165: +11 printed (STR +0, DEX +1, PB +6; matches INT +5)
    "Hellfire engine": ["_hit Lightning Flail +11"],  # p166: +11 printed; STR +5 + PB +5 would be +10
    "Geryon": ["_dc Infernal Glare 23"],  # p174: DC 23 printed; 8 + PB 7 + CHA +6 would be 21
    "Moloch": ["_dc Many-Tailed Whip 24"],  # p178: DC 24 printed; 8 + PB 7 + STR +8 would be 23
    "Zariel": ["_reachrange Javelin"],  # p181: "Melee or Ranged Weapon Attack ... range 30/120 ft." printed with no reach
    "Drow arachnomancer": ["_hit Bite +7"],  # p183: +7 printed; STR +0 / DEX +3 with PB +5 give +5 / +8
    "Drow favored consort": ["_dc Hand Crossbow 13"],  # p184: the standard drow poison DC 13 printed (fixed, not 8+PB+mod)
    "Drow matron mother": ["_hit Tentacle Rod +9"],  # p187: +9 printed; DEX +4 with PB +6 would be +10
    "Duergar despot": ["_sdc 12"],  # p189: innate spell save DC 12 printed; 8 + PB 4 + INT +2 would be 14
    "Duergar soulblade": ["_sdc 12", "_sab +4"],  # p191: innate DC 12, +4 printed; 8 + PB 2 + WIS +0 would be 10 / +2
    "Giff": ["_avg Musket 7", "_dc Fragmentation Grenade 15"],  # p205: musket "7 (1d12 + 2)" (averages 8); grenade DC 15 (8 + PB 2 + best mod STR +4 = 14)
    "Githyanki supreme commander": ["_hit Silver Greatsword +12"],  # p207: +12 printed; PB 5 + STR +4 = +9
    "Ogre chain brute": ["_reachrange Fist"],  # p222: "reach ft." printed with no number; no reach recorded
    "Frost salamander": ["_dc Freezing Breath 17"],  # p224: DC 17 printed; 8 + PB 4 + CON +4 = 16
    "Star spawn seer": ["_hit Comet Staff +11"],  # p237: +11 printed (and 1d6 + 6): PB 5 + INT +6; STR/DEX give +7/+6
    "Zaratan": ["_avg Spit Rock 31"],  # p202: "31 (6d8 + 10)" printed; 6d8+10 averages 37
    "Choker": ["CR 1 vs XP 100"],  # p124: "Challenge 1 (100 XP)"
    "Orcus": ["skill Arcana +12 vs mod +5 pb 8", "skill Perception +12 vs mod +5 pb 8",
              "_hit Wand of Orcus +19"],  # p154 (wand +19 printed; STR +8 and PB +8 give +16)
    # p156: "CON 23 (+8)" and "INT 15 (+3)"; HP 333 (23d12 + 184) and Con save +15 follow the +8
    "Yeenoghu": ["ability con 23 printed mod +8", "ability int 15 printed mod +3", "hp bonus 184 vs 23 x con mod",
                 "save con +15 vs mod +6 pb 7"],
    "Drow inquisitor": ["ability str 11 printed mod +1", "_hit Death Lance +10"],  # p185: "11 (+1)"; Death Lance +10 printed (STR +0 / DEX +2 with PB +5 give +5 / +7)
    "Summer eladrin": ["passive Perception 9 vs 11"],  # p197: WIS 12 (+1), "passive Perception 9"
    # p204: "CON 15 (+3)", HP 127 (17d8 + 51)
    "Water elemental myrmidon": ["ability con 15 printed mod +3", "hp bonus 51 vs 17 x con mod"],
    "Howler": ["passive Perception 15 vs 18"],  # p211: Perception +8, "passive Perception 15"
    "Oblex spawn": ["passive Perception 12 vs 10"],  # p218: WIS 11, no Perception skill, "passive Perception 12"
    # p227: "WIS 15 (+3)"; Wis save +7 and Perception +7 follow the +3
    "Soul monger": ["ability wis 15 printed mod +3", "save wis +7 vs mod +2 pb 4", "skill Perception +7 vs mod +2 pb 4"],
    "Stone cursed": ["hp avg 19 vs 3d8+4", "hp bonus 4 vs 3 x con mod"],  # p241: "19 (3d8 + 4)", CON 14 (+2)
    # p252: "Medium fiend (yugoloth)" with "126 (12d10 + 60)" and CON 18 (+4)
    "Oinoloth": ["hp bonus 60 vs 12 x con mod", "hit die d10 vs size medium"],
}
# Stat blocks the book prints without a value the schema requires; left out of the entries (name kept in expected).
WITHHELD = {}
# Blocks printed without a Challenge line. Stored as cr "0" / xp 0, the convention of monsters-other-books for
# blocks with no challenge rating (the schema has no "none"; xp 0 keeps them out of random encounters); the
# summary must say so. The header is read up to the Languages line. "pb" is the proficiency bonus the printed
# numbers use, for the formula checks only (it is not stored).
NO_CHALLENGE = {
    # p195: the statue is an object until an eidolon (CR 12, PB +4) inhabits it; Wis +8 and the +8 attacks
    # are WIS/STR +4 plus PB 4
    "Sacred statue": {"pb": 4},
}


def fixes_for(name, from_summaries):
    fx = json.loads(json.dumps(from_summaries.get(name, {})))
    if name in VERIFIED_ABILITY_FIXES:
        fx.setdefault("abilities", {}).update(VERIFIED_ABILITY_FIXES[name])
    for k, v in VERIFIED_HEADER_FIXES.get(name, {}).items():
        fx[k] = v
    fx["_accept"] = fx.get("_accept", []) + PRINTED_ODDITIES.get(name, [])
    return fx


AC_RE = re.compile(r"Armo\.?r\s*Cl")

CR_XP = {"0": 10, "1/8": 25, "1/4": 50, "1/2": 100, "1": 200, "2": 450, "3": 700, "4": 1100, "5": 1800,
         "6": 2300, "7": 2900, "8": 3900, "9": 5000, "10": 5900, "11": 7200, "12": 8400, "13": 10000,
         "14": 11500, "15": 13000, "16": 15000, "17": 18000, "18": 20000, "19": 22000, "20": 25000,
         "21": 33000, "22": 41000, "23": 50000, "24": 62000, "25": 75000, "26": 90000, "27": 105000,
         "28": 120000, "29": 135000, "30": 155000}
# XP printed in this Monster Manual for CR 20-24 (consistent across all stat blocks of that CR on these pages).
MM_XP = {"20": 24500, "21": 27500, "22": 30000, "23": 32500, "24": 36500}

# ---------------------------------------------------------------- text normalisation (OCR repairs)
SUBS = [
    ("Armo.r Class", "Armor Class"), ("slash ing", "slashing"), ("reaah", "reach"), ("{", "("), ("}", ")"), ("’", "'"), ("‘", "'"), ("“", '"'), ("”", '"'), ("–", "-"), ("—", "-"),
    ("‐", "-"), ("−", "-"), ("·", ""),
    ("Perceptio n", "Perception"), ("Spel/casting", "Spellcasting"), ("Git h", "Gith"), ("(1Sd6)", "(15d6)"), ("c/oudki/1", "cloudkill"), ("anima/friendship", "animal friendship"),
    ("lesserrestoratlon", "lesser restoration"), ("enlargejreduce", "enlarge/reduce"), ("feather fall,jly", "feather fall, fly"), ("blindnessjdeafness", "blindness/deafness"), ("reach ,.0 ft.", "reach 10 ft."), ("10 f.t.", "10 ft."),
    ("3JDay", "3/Day"), ("1JDay", "1/Day"), ("3fDay", "3/Day"), ("1fDay", "1/Day"), ("2fDay", "2/Day"),
    ("3Jday", "3/day"), ("1Jday", "1/day"), ("3jday", "3/day"), ("1jday", "1/day"), ("3fday", "3/day"),
    ("1fday", "1/day"), ("lfday", "1/day"), ("lJday", "1/day"), ("lJDay", "1/Day"),
    ("reacl:1", "reach"), ("darkvlsion", "darkvision"), ("Acti9ns", "Actions"), ("fail ed", "failed"),
    ("non magical", "nonmagical"), ("(Recharge 5-6}", "(Recharge 5-6)"), ("5- 6", "5-6"),
    ("bludgeon ing", "bludgeoning"), ("blind sight", "blindsight"),
    ("t.a r.ge", "Large"), ("DR.A:GON", "DRAGON"), ("DkAGON", "DRAGON"), ("chaotiG", "chaotic"),
    ("neutrQ/", "neutral"), ("neutrQ", "neutral"), ("un~ligned", "unaligned"), ("huma~oid", "humanoid"),
    ("el~menial", "elemental"), ("monstrosi~y", "monstrosity"), ("gno/1", "gnoll"), ("clragon", "dragon"),
    ("drag0n", "dragon"), ("dtagon", "dragon"), ("d ragan", "dragon"), ("Au ran", "Auran"), ("lgnan", "Ignan"),
    ("R EGIONAL EFFECT S", "REGIONAL EFFECTS"), ("tnatural", "natural"), ("armo r", "armor"),
    ("iosing", "losing"),
    # mm-1 text-layer repairs, each read on the page image: Barlgura fist p57, Glabrezu spells p59, Goristro hoof and Charge DC p60
    ("(ldlO", "(1d10"), ("confusion,jly", "confusion, fly"), ("Hoof Melee Weapon", "Hoof. Melee Weapon"),
    ("DC 2~ St~ength saving thww", "DC 21 Strength saving throw"),
    ("+1 2 to hit", "+12 to hit"), ("/4it:", "Hit:"),  # Adult Blue Dracolich claw p85 (page image)
    ("(3dJO", "(3d10"), ("range 1 SOJ600", "range 150/600"),  # Pit Fiend tail p78, Erinyes longbow p74 (page images)
    ("fro m ", "from "), ("bludgeoni ng", "bludgeoning"), ("bl udgeon ing", "bludgeoning"), ("fi re, lightning", "fire, lightning"), ("Immunities fi re", "Immunities fire"),
    ("ohaotic", "chaotic"), ("r;latural", "natural"), ("l;latural", "natural"), ("r;1atural", "natural"), ("1;1atural", "natural"),
    ("At wi ll", "At will"),
    # MToF type lines, read on the page images: Cadaver Collector p123, Wastrilith p140, Hutijin p176,
    # Githzerai Enlightened p209, Frost Salamander p224
    ("Large conslruct, lawful", "Large construct, lawful"), ("(demon). chaotic evil", "(demon), chaotic evil"),
    ("Large.fiend (devil)", "Large fiend (devil)"), ("(gith). lawful neutral", "(gith), lawful neutral"),
    ("Huge elememal, unaligned", "Huge elemental, unaligned"),
    # MToF header repairs read on the page images: Amnizu p165, Death lock p129, Balhannoth p120, Baphomet p144
    ("telepathy l ,000 ft", "telepathy 1,000 ft"), ("(fS with mage armor)", "(15 with mage armor)"),
    ("Me/ee Weapon", "Melee Weapon"), ("Weapon Auack", "Weapon Attack"), ("detect thoughts.fear", "detect thoughts, fear"), ("disguise self. expeditious", "disguise self, expeditious"), ("Weapon AUack", "Weapon Attack"), ("Spe/fcasting", "Spellcasting"), ("dispel magic.fear", "dispel magic, fear"), ("telepathy l mile", "telepathy 1 mile"), ("trueslght", "truesight"),
    ("lst- Sth level (25th-level slots)", "1st-5th level (2 5th-level slots)"), ("disguise self. mage armor", "disguise self, mage armor"),  # Deathlock mastermind p130 ("lnt ", "Int "), ("lnt,", "Int,"), ("darkvision GO ft", "darkvision 60 ft"),
]
RE_SUBS = [
    (r"\(\s*\+\s*O\s*\)", "(+0)"), (r"\(\s*\+\s*l\s*\)", "(+1)"), (r"\(\s*l\s+(\d)", r"(1\1"),
    (r"(\d)\s*d\s*l\s*(\d)", r"\1d1\2"),
    # MToF challenge lines (each checked against the page image): "(l,100 XP)", "(S,900 XP)", "(8.400 XP)", "l/4"
    (r"Challe\s?nge\s+([\dlS/]+)\s*\(\s*([\dlS][\dlS]?[\dlS]?)\s*[,.]\s*(\d{3})\s*XP\)",
     lambda m: "Challenge %s (%s,%s XP)" % (m.group(1).replace("l", "1").replace("S", "5"),
                                             m.group(2).replace("l", "1").replace("S", "5"), m.group(3))),
    (r"Challe\s?nge\s+l/(\d)", r"Challenge 1/\1"), (r"Challe nge", "Challenge"),
    (r"Hit Points l 53", "Hit Points 153"),  # Star spawn seer p237 (page image)
    (r"\blOdlO\b", "10d10"), (r"\s?-t-\s?", " +"), (r"\(\s*\+(\d)\)", r"(+\1)"),  # Orthon hp p170, Tortle hp and CHA p243 (page images)
    (r"Skills Perception \+l\b", "Skills Perception +1"),  # Nupperibo p169 (page image)
    (r"\bldlO days", "1d10 days"),  # demon lord / archdevil lair fade lines, pp144-182 (page images p144, p174)
    # generic MToF OCR repairs: (+O), (l 1d8, 12dl2
    (r"(\d)\s*[Jjf]\s*(\d)", r"\1/\2"),          # 80f320 / 150J600 -> 80/320
    (r"\bl(?=d\d)", "1"),                         # ld10 -> 1d10
    (r"\b[l1]\s*[fjJ/]\s*([dD])ay", r"1/\1ay"),     # lfday / 1fDay -> 1/day
    (r"\b(\d)\s*[fjJ]\s*([dD])ay", r"\1/\2ay"),     # 3jDay -> 3/Day
    (r"\blst level", "1st level"), (r"\blOth-level", "10th-level"),
    (r"\b1 5-foot", "15-foot"),                   # Copper Dragon Wyrmling "1 5-foot cone"
    (r"(\d)-\s+foot", r"\1-foot"),                # "90- foot cone"
    (r"(\d)foot\b", r"\1-foot"),                   # "120foot line"
    (r"(?<=\d)d\s*l(\d)", r"d1\1"),              # 2dl0 -> 2d10
    (r"\bll\b", "11"), (r"\blO\b", "10"),
    (r"\b(\d+)\s*d\s*(\d+)\s+(\d)\b(?=\s*[+)])", r"\1d\2\3"),  # 2d1 0 + -> 2d10 +
    (r"(\d)\s*d\s+(\d)", r"\1d\2"),               # 1 d4 / 1d 4 -> 1d4
    (r"\(\s*l\s+d\s*(\d)", r"(1d\1"),              # (l d8 -> (1d8
    (r"\((\d+)\s+d\s*(\d)", r"(\1d\2"),             # (1 d4 -> (1d4
    (r"(\d)\s*ft\.", r"\1 ft."),                 # 5ft. -> 5 ft.
    (r"\+\s+(\d)", r"+\1"), (r"(?<=[( ])-\s+(\d)", r"-\1"),
    (r"(\d) ,(\d{3})", r"\1,\2"),
    (r"[ \t]+", " "),
    (r"range 1 50/600", "range 150/600"),         # Gnoll Pack Lord longbow (checked on the page image)
    (r"fly 1 SO ft\.", "fly 150 ft."),  # Zariel p181 "Speed 50 ft., fly 150 ft." (page image)
    (r"(?m)^languages ", "Languages "),
    # mm-1 pages: OCR 'S'/'s' for 5 and 'O' for 0 inside numbers (each repair is re-checked by the header formulas)
    (r"(?<![A-Za-z])S(?=\d|O\b|\s*ft\.|d\d| \(\d)", "5"), (r"(?<=\d)S\b", "5"), (r"(?<=\d)O\b", "0"),
    (r"(?<=\d)O(?=\d)", "0"), (r"\(\s*-\s*S\s*\)", "(-5)"), (r"\+S\b", "+5"), (r"(?m)^s \((?=\s*-)", "5 ("),
    (r"(Hit Points \d+) (\d)(?=\s*\()", r"\1\2"), (r"(Challenge \d+ \()(\d) (\d)", r"\1\2\3"),
    (r"(\d+) ,(\d{3}) XP", r"\1,\2 XP"),
    # MToF 'l' for '1' in body text (Berbalang bite p121, Boneclaw p122, Cadaver collector p123: page images)
    (r"\bl\s?d\s?l\s?O\b", "1d10"), (r"\bldlO\b", "1d10"), (r"\b(reach|within|range) l\s?(\d)", r"\1 1\2"),
    (r"\bl (mile|minute|hour|round|hit point|charge|level|creature|target)", r"1 \1"),
    (r"\(3d6 \+3 necrotic damage\)", "(3d6 +3) necrotic damage"), (r"reach S ft \.\. one", "reach 5 ft., one"),  # Deathlock mastermind claw p130 prints the bracket after 'damage'
    (r"Cha\s+risma", "Charisma"),  # Demogorgon p145 "Cha-/risma" across a line break
    (r"\+l to hit", "+1 to hit"),  # Derro savant quarterstaff p160
    (r"within S feet", "within 5 feet"),  # White abishai Vicious Reprisal p164
    (r"For every S feet the myrmidon moves in l\s", "For every 5 feet the myrmidon moves in 1 "),  # fire elemental myrmidon p204 (image)
    (r"sleep\s+Jl'l\s", "sleep\n"),  # Derro savant p160: scan speck after the 1st-level list
    (r"\+\s?S\)", "+5)"), (r"reach\s+1 (\d) ft", r"reach 1\1 ft"), (r"\+1 (\d) to hit", r"+1\1 to hit"), (r"reach S ft \.", "reach 5 ft."),
    (r"\+\s?l\s?(\d) to hit", r"+1\1 to hit"), (r"\bl 0 \((\d)", r"10 (\1"), (r"\blS \((\d)", r"15 (\1"), (r"\bMe lee Weapon", "Melee Weapon"),  # Hutijin p176, Zariel p181 (page images)
    (r"counterspel/", "counterspell"), (r"alter self\. animate", "alter self, animate"),  # Bael p171, Titivilus p180
    (r"counterspell,firebal/", "counterspell, fireball"), (r"e/dritch blast", "eldritch blast"), (r"\bldl(\d)\b", r"1d1\1"), (r"\bld(\d{1,2})\b", r"1d\1"), (r"darkness\.faerie[. ]fire", "darkness, faerie fire"), (r"\(selfonly\)", "(self only)"),
    # githyanki / githzerai / kruthik pp207-213 (page images)
    (r"spellcast\s+ing ability", "spellcasting ability"), (r"\bnon detection\b", "nondetection"),
    (r"expeditious retreat\.feather", "expeditious retreat, feather"), (r"within\s+S feet", "within 5 feet"),
    # meazel .. frost salamander pp215-224 (page images)
    (r"DC 1 S Wisdom", "DC 15 Wisdom"), (r"dominate person\.fear", "dominate person, fear"), (r"push the target S feet", "push the target 5 feet"),
    (r"\ba l 5th-level", "a 15th-level"), (r"fireball,jly", "fireball, fly"), (r"\bIn\s+telligence\b", "Intelligence"),
    (r"\+6 to it,", "+6 to hit,"),  # The Lost Embrace p234 prints "to it"
    (r"spending S feet of its movement", "spending 5 feet of its movement"),
    (r"invisibility\.fear", "invisibility, fear"), (r"Weapon Ateack", "Weapon Attack"), (r"5 ft \.\. one", "5 ft., one"),  # gloom weaver p225, skull lord p231
    (r"spell save DC 161 \+8", "spell save DC 16, +8"), (r"\(SdlO\)", "(5d10)"),  # larva mage p236; seer p237, steel predator p240
    (r"dimension door \(self only\)\. plane shift", "dimension door (self only), plane shift"),  # steel predator p240
    (r"cold, lire, lightning", "cold, fire, lightning"),  # oinoloth resistances p252
    (r"in a l 5-foot cube", "in a 15-foot cube"), (r"range 30 ft_\., one t\.arget", "range 30 ft., one target"),  # venom troll p246, canoloth p248
    (r"darkness\.fear", "darkness, fear"), (r"crown of madness\.fear", "crown of madness, fear"),  # dhergoloth p249, hydroloth p250
    (r"\bHjt:", "Hit:"), (r"impersonate 2d6 \+ l\b", "impersonate 2d6 + 1"),
    (r"fails by S or more", "fails by 5 or more"), (r"\+JO to hit", "+10 to hit"), (r"\bl st\b", "1st"), (r"\(l slot\)", "(1 slot)"),
    (r"costs l legendary", "costs 1 legendary"), (r"sacred\.flame", "sacred flame"), (r"(death ward|divination)\.freedom", r"\1, freedom"),
    (r"blindness/deafness\. silence", "blindness/deafness, silence"),  # drow pp183-187 (page images)
    (r"(?<=[a-z])-\s+(?=[a-z])", ""),  # words hyphenated at a line break: "pierc- ing", "spell- casting"
]


def _ell_digits(m):
    tok = m.group(1)
    return tok.replace("l", "1") if "l" in tok else tok


def normalize(t):
    for a, b in SUBS:
        t = t.replace(a, b)
    # OCR 'l' for '1' inside numbers: l3, lld8, (+l), ll
    t = re.sub(r"(?<![A-Za-z])([0-9l]*[0-9][0-9l]*|l+(?=d\d)|l{1,2}(?=\s*\(|\)))(?!(?!d\d)[A-Za-z])", _ell_digits, t)
    t = re.sub(r"(?<![A-Za-z])(l+)(?=d\d)", lambda m: "1" * len(m.group(1)), t)
    for pat, rep in RE_SUBS:
        t = re.sub(pat, rep, t)
    return t


# ---------------------------------------------------------------- page stream
_PAGES = None


def all_pages():
    global _PAGES
    if _PAGES is None:
        _PAGES = {p["page"]: p for p in common.pages(BOOK)}
    return _PAGES


COL_ORDER = {"F": 0, "L": 1, "R": 2}
# Pages where two stat blocks start in the left column and both run on into the right column:
# page -> (y where the second block starts in the left column, y where its continuation starts in the right column).
# Read from the page images (the right column's second part begins with the second block's first trait/action).
SPLITS = {
    163: (390, 385),  # Green abishai (left top) and Red abishai (left bottom) both continue in the right column (page image)
}


# Stat-block lines the OCR gave a body-text font size (a stray glyph enlarged the line): (page, first 16 chars) -> kind.
KIND_OVERRIDE = {(136, "Languages Abyssa"): "S", (168, "Terrifying Comma"): "S",
                 (174, "Regional Effects"): "B", (186, "Each drow noble "): "B",
                 (214, "Word Is Law. Ine"): "B",
                 (204, "Water Susceptibi"): "S"}  # p204 fire elemental myrmidon's last trait is OCR-sized 10.0 (image: same size as its other traits); p174 Geryon's lair text, p186 drow house captain lore, p214 marut lore paragraph set in a heading-sized italic: not stat block
# Pages where the stat block's italic trait/action paragraphs are set at up to this size (lore italics are larger).
ITALIC_S_MAX = {140: 9.75, 170: 9.65, 180: 9.65}


# "VARIANT: ..." sidebars set in stat-block type: page -> (column, y from, y to). Their text would otherwise land inside
# the neighbouring stat block (Drider spellcasting, drow magic gear, ettercap web garrote, genie powers).
SIDEBARS = {
    150: ("R", 55, 300),  # Madness of Graz'zt table above the end of his Innate Spellcasting (page image)
    165: ("L", 245, 365),  # "Variant: Devil Summoning" box (Amnizu Summon Devil), not part of the stat block (page image)
    174: ("R", 210, 318),  # "Variant: Sound the Horn" box (Geryon), printed above the end of his Regeneration (page image)
    186: ("R", 570, 700),  # "Variant: Yochlol Summoning" box (Drow inquisitor Summon Demon), on the lore page (page image)
    188: ("R", 285, 425),  # "Variant: Shadow Demon Summoning" box (Drow shadowblade), above the end of Shadow Step (page image)
    209: ("R", 405, 492),  # "Githzerai Enlightened" lore heading and paragraph above the end of its Innate Spellcasting (page image)
    217: ("R", 30, 455),  # Nightwalker lore (Mighty Spawn, Beings of Anti-Life, Undead Nature) above the end of Annihilating Aura (page image)
    154: ("R", 160, 300),  # Madness of Orcus table above the end of his Innate Spellcasting (page image)
    158: ("R", 60, 255),  # Madness of Zuggtmoy table, printed above the end of her Infestation Spores (page image)
}


# OCR blocks that merge text from both columns: (page, block start) -> [(marker, column, y), ...]; the block is cut at
# each later marker and each piece is placed in the given column at the given y (read from the page image).
BLOCK_SPLITS = {}
BLOCK_SPLITS_END = {}
# OCR blocks whose lines alternate between the two columns: (page, block start) -> [(column, y, [line numbers or
# literal lines]), ...]; literal lines replace text the scan garbled (read from the page image).
BLOCK_LINES = {
    # p140 (Wastrilith): Claws/Grasping Spout (right column) are interleaved line by line with Corrupt Water (left column)
    (140, "Claws. Me/ee"): [("R", 595, [0, 1, 3, 5, 7, 9, 11, 13, 15]),
                            ("L", 620, [2, 4, 6, 8, 10, 12, 14, 16, "poisoned for 1 minute. At the end of this time, the poisoned"])],
    # p158 (Zuggtmoy): the bottom of both columns (actions on the left, legendary actions on the right) merged line by line
    (158, "Zuggtmoy can take 3"): [("R", 612, [0, 1, 2, 4]), ("L", 645, [3])],
    (158, "Pseudopod. Melee"): [("L", 655, [0, 2, 4, 7, 10]), ("R", 660, [1, 3, 5, 6, 8])],
    # p183 (Drow arachnomancer): left-column traits interleaved line by line with the right-column actions
    (183, "ACTI O NS"): [("L", 462, [1, 2, 4, 6, 8, 10, 11, 14]), ("R", 462, [0, 3, 5, 7, 9, 12, 13])],
    (183, "ment. It reverts"): [("L", 552, [0, 3, 4, 7, 9, 11]), ("R", 552, [1, 2, 5, 6, 8, 10, 12])],
    (183, "At will: dancing lights"): [("L", 628, [0]), ("R", 628, [1])],
    (183, "1/day each: darkness"): [("L", 645, [0]), ("R", 645, [1])],
    (183, "Spellcasting. The drow is a 16th"): [("L", 657, [0, 2, 4, 6]), ("R", 657, [1, 3, 5, 7, 9])],
    (183, "~c::"): [("R", 711, ["poison, and psychic damage)."])],  # last line of Web under a smeared rule (page image)
    # p184 (Drow favored consort): left-column traits interleaved line by line with the right-column actions
    (184, "Multiattack. The drow makes three scimitar"): [("L", 562, [1, 2, 5, 7, 9]), ("R", 562, [0, 3, 4, 6, 8, 10])],
    (184, "At will: dancing lights"): [("L", 638, [0, 2, 4, 6]), ("R", 638, [1, 3, 5, 7])],
    (184, "attacks). It has the following wizard"): [("L", 682, [0, 3]), ("R", 682, [1, 2, 4])],
    (184, "c::=g=ro"): [("L", 711, ["grasp, ray of frost"])],  # end of the cantrip line under a smeared rule (page image)
    # p192 (Duergar stone guard): its last trait runs into the smeared bottom rule and was read as a full-width block
    # p252 (Oinoloth): one block holds the left column's Languages/Challenge lines and the right column's ACTIONS + Multiattack
    (252, "ACTIONS"): [("L", 419, [1, 2]), ("R", 412, [0]), ("R", 413, [4, 5])],
    (192, "Sunlight Sensitivity. While in sunlight, the duergar has"): [("L", 690, [0, 2])],
    (192, "C:::::(=Pe"): [("L", 713, ["(Perception) checks that rely on sight."])],
}


def page_blocks(pno):
    """Blocks of one page: col (F/L/R), y, x, size, kind (S stat / H heading / B body), normalised text."""
    p = all_pages()[pno]
    mid = p["width"] / 2
    out = []
    blocks = []
    for b in p["blocks"]:
        bl = next((v for (pg, head), v in BLOCK_LINES.items() if pg == pno and b["text"].startswith(head)), None)
        if bl:
            lines = b["text"].split("\n")
            for col, y, picks in bl:
                txt = "\n".join(lines[k] if isinstance(k, int) else k for k in picks)
                blocks.append((dict(b, text=txt), (col, y)))
            continue
        sp = next((v for (pg, head), v in BLOCK_SPLITS.items() if pg == pno and b["text"].startswith(head)), None)
        if not sp:
            blocks.append((b, None))
            continue
        text = b["text"]
        cuts = [text.index(m) for m, _, _ in sp[1:]] + [len(text)]
        starts = [0] + cuts[:-1]
        for (m, col, y), a, z in zip(sp, starts, cuts):
            part = dict(b, text=text[a:z])
            if m == sp[-1][0] and sp[-1][0] != sp[0][0] and "end" in BLOCK_SPLITS_END.get(pno, {}):
                part["text"] = part["text"][:part["text"].index(BLOCK_SPLITS_END[pno]["end"]) + len(BLOCK_SPLITS_END[pno]["end"])]
            blocks.append((part, (col, y)))
    for b, forced in blocks:
        x0, y0, x1, y1 = b["bbox"]
        col = "F" if (x0 < mid - 40 and x1 > mid + 40) else ("L" if (x0 + x1) / 2 < mid else "R")
        if forced:
            col, y0 = forced
        s = b["size"]
        kind = "S" if s < S_MAX else ("H" if s >= 10.5 else "B")
        if kind == "B" and "Italic" in b.get("font", "") and s < ITALIC_S_MAX.get(pno, 0):
            kind = "S"  # pages whose whole stat block is set larger (checked on the page images)
        kind = KIND_OVERRIDE.get((pno, b["text"][:16]), kind)
        if s < 7.0 and (y0 < 100 or y0 > 740):
            kind = "V"  # tiny running heads / page numbers in the margins (e.g. "GITHZERAI ANARCH" atop p209)
        sb = SIDEBARS.get(pno)
        if sb and col == sb[0] and sb[1] <= y0 < sb[2]:
            kind = "V"  # variant-rule sidebar: not part of any stat block (read separately into the notes)
        out.append({"page": pno, "col": col, "y": y0, "x": x0, "size": s, "kind": kind,
                    "text": normalize(b["text"]).strip()})
    out.sort(key=lambda b: (COL_ORDER[b["col"]], b["y"], b["x"]))
    if pno in SPLITS:
        # two stat blocks start in the left column and both continue in the right column:
        # read L(first) -> R(top part) -> L(second) -> R(bottom part)
        yl, yr = SPLITS[pno]
        grp = lambda b: (0 if b["col"] == "F" else 1 if b["col"] == "L" and b["y"] < yl else
                         2 if b["col"] == "R" and b["y"] < yr else 3 if b["col"] == "L" else 4)
        out.sort(key=lambda b: (grp(b), b["y"], b["x"]))
    return out


def build_stream(kinds):
    """Concatenated text of the blocks of the given kinds; returns (text, [(offset, block)])."""
    text, index = "", []
    for pno in range(FIRST_PAGE, LAST_PAGE + 1):
        for b in page_blocks(pno):
            if b["kind"] in kinds and b["text"]:
                index.append((len(text), b))
                text += b["text"] + "\n"
    return text, index


def block_at(index, off):
    lo = None
    for o, b in index:
        if o <= off:
            lo = b
        else:
            break
    return lo


# ---------------------------------------------------------------- header parsing
SIZE_RE = r"(Tiny|Small|Medium|Large|Huge|Gargantuan)"
TYPE_RE = r"(aberration|beast|celestial|construct|dragon|elemental|fey|fiend|giant|humanoid|monstrosity|ooze|plant|undead)"
TYPE_LINE_RE = re.compile(SIZE_RE + r",?\s+" + TYPE_RE + r"(\s*\([^)]*\))?\s*,\s*([^\n]{1,90})")

LABELS = ["Armor Class", "Hit Points", "Speed", "Saving Throws", "Skills", "Damage Vulnerabilities",
          "Damage Resistances", "Damage Immunities", "Condition Immunities", "Senses", "Languages", "Challenge",
          "STR", "DEX", "CON", "INT", "WIS", "CHA"]
ABILS = ["str", "dex", "con", "int", "wis", "cha"]
ABIL_FULL = {"strength": "str", "dexterity": "dex", "constitution": "con", "intelligence": "int",
             "wisdom": "wis", "charisma": "cha"}
SKILL_ABIL = {"Acrobatics": "dex", "Animal Handling": "wis", "Arcana": "int", "Athletics": "str",
              "Deception": "cha", "History": "int", "Insight": "wis", "Intimidation": "cha",
              "Investigation": "int", "Medicine": "wis", "Nature": "int", "Perception": "wis",
              "Performance": "cha", "Persuasion": "cha", "Religion": "int", "Sleight of Hand": "dex",
              "Stealth": "dex", "Survival": "wis"}


def mod(score):
    return (score - 10) // 2


def prof_for_cr(cr):
    c = 1 if "/" in cr or cr == "0" else int(cr)
    return 2 + max(0, (c - 1) // 4)


ABIL_VAL = r"\d+\s*\(\s*[+-]?\s*[\dlO]+\s*\)"


def fix_ability_rows(span):
    """The text layer often gives the ability table as a row of labels followed by a row of values
    ("STR DEX CON 14 (+2) 17 (+3) 14 (+2)"); pair each label with its value."""
    def rep(m):
        labs, vals = m.group(1).split(), re.findall(ABIL_VAL, m.group(2))
        if len(labs) != len(vals):
            return m.group(0)
        return " ".join("%s %s" % (lab, val) for lab, val in zip(labs, vals)) + " "
    return re.sub(r"((?:\b(?:STR|DEX|CON|INT|WIS|CHA)\b[\s.,'\"•]+){2,6})((?:%s\s*){2,6})" % ABIL_VAL, rep, span)


def label_values(span):
    """{label: raw value text} for the header labels found in span (each value runs to the next label)."""
    hits = []
    for lab in LABELS:
        rx = r"(?<![A-Za-z])" + re.escape(lab) + r"(?![A-Za-z])"
        m = re.search(rx, span)
        if m:
            hits.append((m.start(), m.end(), lab))
    hits.sort()
    out = {}
    for i, (s, e, lab) in enumerate(hits):
        nxt = hits[i + 1][0] if i + 1 < len(hits) else len(span)
        out[lab] = span[e:nxt].strip()
    return out


JUNK_CH = "•~_\\!|'\"-.,;:()^`*" + "•"


def dejunk(s):
    """Drops OCR specks from a header list value: whole lines with no word of 3+ letters, no 2-digit
    number and no 'ft', plus stray punctuation at line ends (MToF pages scan dust as '• ~ _ J' etc.)."""
    keep = []
    for line in s.split("\n"):
        t = line.strip()
        if not re.search(r"[A-Za-z]{3,}|\d{2,}|\bft\b", t):
            continue
        t = re.sub(r"^[^A-Za-z0-9(]+", "", t)
        t = re.sub(r"(?:\s+[^A-Za-z0-9\s]{1,4}|\s+[JIl1t](?=\s|$))+\s*$", "", t)
        keep.append(t)
    return "\n".join(keep)


def split_list(s):
    """Splits a damage/condition/language list on ';' and ','; a clause with 'from'/'that'/'but can't' stays whole."""
    out = []
    for part in s.split(";"):
        part = " ".join(part.split()).strip().rstrip(".")
        if not part:
            continue
        if re.search(r"\bfrom\b|\bthat\b|but can't|\bwhile\b", part):  # sorrowsworn "... slashing while in dim light or darkness" (pp232-234)
            out.append(re.sub(r"^and ", "", part))
        else:
            for q in re.split(r",(?!\d{3})", part):
                q = re.sub(r"^and ", "", q.strip()).strip().rstrip(".")
                if q:
                    out.append(q)
    return [" ".join(x.split()) for x in out]


def parse_header(name, span, typeline):
    errs = []
    v = label_values(fix_ability_rows(span))
    m = TYPE_LINE_RE.search(typeline)
    if not m:
        raise SystemExit("%s: type line unreadable: %r" % (name, typeline))
    e = {"size": m.group(1).lower(), "type": m.group(2).lower(),
         "tags": [t.strip() for t in m.group(3).strip(" ()").split(",")] if m.group(3) else [],
         "alignment": m.group(4).strip(" .")}
    am = re.match(r"(\d+)\s*(?:[({]\s*([^)}]*)[)}])?", v.get("Armor Class", ""))
    e["ac"] = {"value": int(am.group(1))} if am else None
    if am and am.group(2):
        e["ac"]["note"] = " ".join(am.group(2).split())
    hm = re.match(r"(\d+)\s*\(([^)]*)\)", v.get("Hit Points", ""))
    e["hp"] = {"average": int(hm.group(1)), "dice": re.sub(r"\s+", "", hm.group(2))} if hm else None
    sp = {}
    for part in v.get("Speed", "").split(","):
        pm = re.search(r"(\d+)\s*ft", part)
        if not pm:
            continue
        kind = next((k for k in ("fly", "swim", "climb", "burrow") if k in part.lower()), "walk")
        sp[kind] = int(pm.group(1))
        if "hover" in part.lower():
            sp["hover"] = 1
    e["speed"] = sp
    ab = {}
    for a in ABILS:
        m2 = re.match(r"\s*(\d+)\s*\.?\s*\(\s*([+-])?\s*(\d+)\s*\)", v.get(a.upper(), ""))
        if m2:
            ab[a] = int(m2.group(1))
            pmod = int(m2.group(3)) * (-1 if m2.group(2) == "-" else 1)
            if mod(ab[a]) != pmod:
                errs.append("ability %s %d printed mod %+d" % (a, ab[a], pmod))
        else:
            errs.append("ability %s unreadable: %r" % (a, v.get(a.upper(), "")[:20]))
    e["abilities"] = ab
    sv = {}
    for pm in re.finditer(r"([A-Za-z]{3})\s*([+-])\s*(\d+)", v.get("Saving Throws", "")):
        if pm.group(1).lower() in ABILS:
            sv[pm.group(1).lower()] = int(pm.group(3)) * (-1 if pm.group(2) == "-" else 1)
    e["saves"] = sv
    sk = {}
    for pm in re.finditer(r"([A-Z][a-z]+(?: of [A-Z][a-z]+| [A-Z][a-z]+)?)\s*([+-])\s*(\d+)", v.get("Skills", "")):
        sk[pm.group(1)] = int(pm.group(3)) * (-1 if pm.group(2) == "-" else 1)
    e["skills"] = sk
    e["vulnerabilities"] = split_list(dejunk(v.get("Damage Vulnerabilities", "")))
    e["resistances"] = split_list(dejunk(v.get("Damage Resistances", "")))
    e["immunities"] = split_list(dejunk(v.get("Damage Immunities", "")))
    e["conditionImmunities"] = split_list(dejunk(v.get("Condition Immunities", "")))
    sen = " ".join(dejunk(v.get("Senses", "")).split())
    pp = re.search(r"passive Perception (\d+)", sen)
    e["passivePerception"] = int(pp.group(1)) if pp else None
    e["senses"] = [re.sub(r"\bft$", "ft.", s.strip().rstrip(".").strip()) for s in sen[:pp.start() if pp else len(sen)].split(",") if s.strip()]
    lang = re.sub(r",\s*(telepathy [\d,]+ ft)\.?", r"; \1.", " ".join(dejunk(v.get("Languages", "")).split()))
    lang = lang.replace("all, but rarely speaks", "all but rarely speaks")  # Berbalang p121 prints the comma; kept as one item like Marut p214
    e["languages"] = [] if lang in ("-", "") else split_list(lang)
    cm = re.match(r"\s*([\d/]+)\s*\(([\d,]+)\s*XP\)", v.get("Challenge", ""))
    e["cr"] = cm.group(1) if cm else None
    e["xp"] = int(cm.group(2).replace(",", "")) if cm else None
    return e, errs


def check_header(e, no_cr=None):
    """Internal-consistency checks; returns a list of problems (empty = consistent). no_cr: the NO_CHALLENGE spec
    of a block printed without a Challenge line (its xp 0 is not checked; its printed PB is used)."""
    errs = [("missing " + k) for k in ("ac", "hp", "cr", "xp", "passivePerception") if e.get(k) is None]
    if errs:
        return errs
    if not no_cr and e["xp"] not in (CR_XP.get(e["cr"]), MM_XP.get(e["cr"])):
        errs.append("CR %s vs XP %s" % (e["cr"], e["xp"]))
    hm = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", e["hp"]["dice"])
    if not hm:
        errs.append("bad hp dice %r" % e["hp"]["dice"])
    else:
        n, d, bonus = int(hm.group(1)), int(hm.group(2)), int(hm.group(3) or 0)
        if n * (d + 1) // 2 + bonus != e["hp"]["average"]:
            errs.append("hp avg %d vs %s" % (e["hp"]["average"], e["hp"]["dice"]))
        if len(e["abilities"]) == 6 and bonus != n * mod(e["abilities"]["con"]):
            errs.append("hp bonus %d vs %d x con mod" % (bonus, n))
        hd = {"tiny": 4, "small": 6, "medium": 8, "large": 10, "huge": 12, "gargantuan": 20}[e["size"]]
        if d != hd:
            errs.append("hit die d%d vs size %s" % (d, e["size"]))
    if len(e["abilities"]) == 6:
        pb = no_cr["pb"] if no_cr else prof_for_cr(e["cr"])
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


# ---------------------------------------------------------------- ability mechanics
def dice_avg(d):
    m = re.match(r"^(\d+)d(\d+)([+-]\d+)?$", d)
    if not m:
        return int(d)
    return int(m.group(1)) * (int(m.group(2)) + 1) // 2 + int(m.group(3) or 0)


def parse_attack(raw):
    m = re.search(r"(Melee\s+or\s+Ranged|Melee|Ranged)\s+(Weapon|Spell)\s+Attack\s*:\s*([+-])\s*(\d+)\s*to\s*hit,?\s*"
                  r"(.*?)Hit\s*:\s*(.*)", raw, re.S)
    if not m:
        return None
    kind = {"Melee": "melee", "Ranged": "ranged", "Melee or Ranged": "melee-or-ranged"}[" ".join(m.group(1).split())]
    spell = m.group(2) == "Spell"
    hdr, hit = " ".join(m.group(5).split()), " ".join(m.group(6).split())
    atk = {"kind": kind, "toHit": int(m.group(4)) * (-1 if m.group(3) == "-" else 1)}
    rm = re.search(r"reach (\d+) ft", hdr)
    if rm:
        atk["reach"] = "%s ft." % rm.group(1)
    gm = re.search(r"range (\d+)(?: ft\.)?(?:/(\d+))? (?:ft|feet)", hdr)  # star spawn seer p237 prints "range 120 feet"  # Zaratan p202 / Sacred statue p195 print "120 ft./240 ft."
    if gm:
        atk["range"] = "%s/%s ft." % (gm.group(1), gm.group(2)) if gm.group(2) else "%s ft." % gm.group(1)
    first = re.split(r"\.\s+(?=[A-Z])", hit, maxsplit=1)[0]
    first = re.split(r",\s*or\s", first, maxsplit=1)[0]  # "..., or 8 (1d10 + 3) slashing damage if used with two hands" is an alternative
    dmg = []
    for dm in re.finditer(r"(\d+)\s*\(\s*(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*\)\s*([a-z]+)\s+damage", first):
        dmg.append({"dice": re.sub(r"\s+", "", dm.group(2)), "type": dm.group(3), "avg": int(dm.group(1))})
    atk["damage"] = dmg
    atk["_hit"] = hit
    atk["_spell"] = spell
    return atk


def parse_save(raw):
    m = re.search(r"DC\s*(\d+)\s+(Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)\s+saving\s+throw", raw)
    if not m:
        return None
    return {"ability": ABIL_FULL[m.group(2).lower()], "dc": int(m.group(1))}


def parse_name_paren(paren):
    m = re.search(r"(Recharge[s]? [^)]*|\d\s?/\s?[Dd]ay[^)]*)", paren)  # giff p205 prints "(1/day)" in lower case
    if not m:
        return None
    r = m.group(1)
    dm = re.match(r"(\d)\s?/\s?[Dd]ay", r)
    if dm:
        return "%s/day" % dm.group(1)
    rm = re.match(r"Recharge (\d(?:\s*-\s*\d)?)$", r.strip())
    if rm:  # engine convention: a recharge roll is stored as "5-6" / "6"
        return re.sub(r"\s+", "", rm.group(1))
    return r.replace("Recharges after a", "Recharge after a").strip()


# ---------------------------------------------------------------- spellcasting
SPELL_HEAD = re.compile(r"(At will|\d/day(?: each)?|Cantrips? \(at will\)|\d+(?:st|nd|rd|th) level \(\d+ slots?\)"
                        r"|\d+(?:st|nd|rd|th)\s*-\s*\d+(?:st|nd|rd|th) level \(\d+ \d+(?:st|nd|rd|th)-level slots?\))\s*:", re.I)


def parse_spellcasting(raw):
    flat = " ".join(raw.split()).replace("ap- ' pearance). animate", "appearance), animate")  # Moloch p178: speck block between the lines
    flat = re.sub(r"(?<=[a-z])-\s+(?=[a-z])", "", flat)  # "counter- spell" split across blocks
    am = re.search(r"spe[il]{2}-?\s*casting ability is (Strength|Dexterity|Constitution|Intelligence|Wisdom|Charisma)", flat)
    if not am:
        return None
    out = {"ability": ABIL_FULL[am.group(1).lower()]}
    dm = re.search(r"(?:spell )?save (?:DC ?)?(\d+)", flat)  # Amnizu p165 prints "spell save 19"; skull lord p231 "DC18"
    if dm:
        out["dc"] = int(dm.group(1))
    tm = re.search(r"([+-]\d+) to hit wit[hn] spell attacks", flat)
    if tm:
        out["attackBonus"] = int(tm.group(1))
    lm = re.search(r"(\d+)(?:st|nd|rd|th)-?level spell\s*caster", flat)
    if lm:
        out["casterLevel"] = int(lm.group(1))
    out.update({"atWill": [], "perDay": {}, "bySlotLevel": {}})
    heads = list(SPELL_HEAD.finditer(flat))
    for i, h in enumerate(heads):
        body = flat[h.end(): heads[i + 1].start() if i + 1 < len(heads) else len(flat)]
        parts = re.split(r",(?![^(]*\))", body)  # commas inside a qualifier stay: Retriever plane shift (p223)
        names = [s.strip(" .*") for s in parts if re.search(r"[a-z]{2}", s)]  # drops specks (Bael p171)
        names = [re.sub(r"(\s+[^\sa-z()]{1,3})+$", "", n).strip(" .*") for n in names]  # trailing specks: "gate 'I" (p187)
        lab = h.group(1).lower()
        if lab in ("at will", "cantrips (at will)", "cantrip (at will)"):
            out["atWill"] += names
        elif "/day" in lab:
            out["perDay"].setdefault(lab.split(" ")[0], []).extend(names)
        else:
            sm = re.match(r"(\d+)\w\w level \((\d+) slots?\)", lab)
            if sm:
                out["bySlotLevel"][sm.group(1)] = {"slots": int(sm.group(2)), "spells": names}
            else:  # warlock form "1st-5th level (2 5th-level slots)": all slots are of the top level
                wm = re.match(r"\d+\w\w\s*-\s*(\d+)\w\w level \((\d+) \d+\w\w-level slots?\)", lab)
                out["bySlotLevel"][wm.group(1)] = {"slots": int(wm.group(2)), "spells": names}
    return out


def compare_spells(parsed, spec):
    out = []
    norm = lambda l: [re.sub(r"[^a-z ]", "", s.lower()).strip() for s in l]
    for k in ("ability", "dc", "attackBonus", "casterLevel"):
        if parsed.get(k) != spec.get(k):
            out.append("%s %r vs %r" % (k, parsed.get(k), spec.get(k)))
    if norm(parsed.get("atWill", [])) != norm(spec.get("atWill", [])):
        out.append("atWill %r vs %r" % (parsed.get("atWill"), spec.get("atWill")))
    for k in sorted(set(parsed.get("perDay", {})) | set(spec.get("perDay", {}))):
        if norm(parsed.get("perDay", {}).get(k, [])) != norm(spec.get("perDay", {}).get(k, [])):
            out.append("perDay %s %r vs %r" % (k, parsed.get("perDay", {}).get(k), spec.get("perDay", {}).get(k)))
    for k in sorted(set(parsed.get("bySlotLevel", {})) | set(spec.get("bySlotLevel", {}))):
        a, b = parsed.get("bySlotLevel", {}).get(k), spec.get("bySlotLevel", {}).get(k)
        if not a or not b or a["slots"] != b["slots"] or norm(a["spells"]) != norm(b["spells"]):
            out.append("slot %s %r vs %r" % (k, a, b))
    return out


# ---------------------------------------------------------------- dragon lairs
def lair_sections(full_text):
    """Raw LAIR ACTIONS / REGIONAL EFFECTS text per dragon colour (colour from the nearest preceding lair heading)."""
    out = {}
    heads = [(m.start(), m.group(1).upper()) for m in
             re.finditer(r"(LAIR\s*A[Cc]TION[Ss]|REGIONAL\s*EFFECTS?)", full_text)]
    colour = None
    for i, (pos, kind) in enumerate(heads):
        back = full_text[max(0, pos - 3000):pos]
        for m in re.finditer(r"legendary (\w+) dragon's lair|A\s*(\w[\w ]*?)\s*D[A-Za-z]{2}GON'?S\s+LAI\s?R", back, re.I):
            w = (m.group(1) or m.group(2) or "").replace(" ", "").lower()
            w = "gold" if w == "old" else w
            if w.capitalize() in DRAGON_COLORS:
                colour = w
        end = heads[i + 1][0] if i + 1 < len(heads) else len(full_text)
        key = "actions" if kind.startswith("LAIR") else "regionalEffects"
        out.setdefault(colour, {}).setdefault(key, full_text[pos:end])
    return out


# Lairs of non-dragon monsters: name -> (start words, end words) of the lore text that holds the monster's lair
# section (its challenge rating in the lair, lair actions, regional effects or lair traits), located in the full stream.
# The authored lair (summaries "lairs"[name]) is number-checked against that slice.
GENERIC_LAIRS = {
    "Balhannoth": ("When fighting inside its lair, a balhannoth", "If the balhannoth dies, these effects end immediately."),  # pp119-120
    "Baphomet": ("Baphomet's lair is his palace", "If Baphomet dies, these effects fade over the course of 1d10 days."),  # pp143-144
    "Demogorgon": ("Demogorgon makes his lair", "If Demogorgon dies, these effects fade over the course of 1d10 days."),  # pp145-146
    "Fraz-Urb'luu": ("Fraz-Urb'luu's lair lies", "If Fraz-Urb'luu dies, these effects fade over the course of 1d10 days."),  # pp147-148
    "Graz'zt": ("Graz'zt's principal lair", "If Graz'zt dies, these effects fade over the course of 1d10 days."),  # pp149-150
    "Juiblex": ("Juiblex's principal lair", "affected by this regional effect again for 24 hours."),  # pp151-152
    "Orcus": ("Orcus makes his lair", "If Orcus dies, these effects fade over the course of 1d10 days."),  # pp153-154
    "Yeenoghu": ("Yeenoghu's lair in the Abyss", "these effects fade over the course of 1d10 days."),  # pp155-156
    "Zuggtmoy": ("Zuggtmoy's principal lair", "If Zuggtmoy dies, these effects fade over the course of 1d10 days."),  # pp157-158
    "Geryon": ("GERYON'S LAIR", "If Geryon dies, these effects fade over the course of 1d10 days."),  # pp173-174
    "Zariel": ("ZARIEL'S LAIR", "If Zariel dies, these effects fade over the course of 1d10 days."),  # p182
    "Githzerai anarch": ("AN ANARCH's LAIR", "dissipates 1d6 rounds later."),  # p208
    "Merrenoloth": ("Any ship a merrenoloth", "course of 1d6 hours"),  # p251
}


def words_slice(full_text, a, z):
    """Text from the first occurrence of the words a through the next occurrence of the words z ('' if not found)."""
    words = lambda t: r"\s+".join(re.escape(w) for w in t.split())
    ma = re.search(words(a), full_text)
    if not ma:
        return ""
    mz = re.search(words(z), full_text[ma.start():])
    return full_text[ma.start():ma.start() + mz.end()] if mz else ""


def generic_lair_raw(full_text, name):
    return words_slice(full_text, *GENERIC_LAIRS[name])


# ---------------------------------------------------------------- expected names (book index)
def norm_name_key(s):
    return re.sub(r"[^A-Z0-9]+", "", s.upper().replace("0", "O"))


# OCR-garbled index / appendix names -> printed names (index p4, appendix pp254-255, stat block headings)
INDEX_FIX = {"Femalesteeder": "Female steeder", "Oucrgar warlord": "Duergar warlord", "Ducrgar xarrorn": "Duergar xarrorn"}
EXPECTED_CANON = {"mcazel": "Meazel", "constructs bronze scout": "Bronze scout", "winter cladrin": "Winter eladrin",
                  "howlcr": "Howler", "oucrgar warlord": "Duergar warlord"}
CANON_BY_KEY = {norm_name_key(k): v for k, v in EXPECTED_CANON.items()}


def canon_name(name):
    return CANON_BY_KEY.get(norm_name_key(name), name)


def expected_names():
    """Union of the book's index of stat blocks (PDF p4) and the appendix monster lists (PDF pp254-255)."""
    by_no = all_pages()
    idx = " ".join(b["text"] for b in by_no[4]["blocks"]).split("INDEX OF", 1)[1]
    names = []
    for n, _pg in re.findall(r"([A-Za-z][A-Za-z '\-\.]+?)\s*\.{2,}\s*(\d+)", idx):
        n = INDEX_FIX.get(n.strip(" ."), n.strip(" ."))
        if n and n not in names:
            names.append(n)
    app_names = []
    for pn in (254, 255):
        t = " ".join(b["text"] for b in by_no[pn]["blocks"])
        for m in re.finditer(r"([A-Za-z][A-Za-z '\-,\(\)]+?)\s*\.{2,}\s*\d+", t):
            for part in m.group(1).split(","):
                cand = part.strip(" .,")
                if len(cand) >= 3 and re.fullmatch(r"[A-Za-z '\-]+", cand) and cand[0].isupper() and cand not in app_names:
                    app_names.append(cand)
    union = []
    for c in [canon_name(n) for n in names] + [canon_name(a) for a in app_names]:
        if norm_name_key(c) not in {norm_name_key(x) for x in union}:
            union.append(c)
    return union


# ---------------------------------------------------------------- main
def num_tokens(s):
    return set(re.findall(r"\d+", s))


def attack_text(atk, spell=False):
    kind = {"melee": "Melee", "ranged": "Ranged", "melee-or-ranged": "Melee or ranged"}[atk["kind"]]
    where = [x for x in (("reach " + atk["reach"]) if atk.get("reach") else None,
                         ("range " + atk["range"]) if atk.get("range") else None) if x]
    dmg = " plus ".join("%s %s" % (d["dice"], d["type"]) for d in atk["damage"])
    t = "%s %s attack, %+d to hit, %s. Hit: %s damage." % (kind, "spell" if spell else "weapon", atk["toHit"], " or ".join(w.rstrip(".") for w in where), dmg)
    if atk.get("extra"):
        t += " " + atk["extra"][0].upper() + atk["extra"][1:].rstrip(".") + "."
    return t


def main():
    check = os.environ.get("CHECK") == "1"
    stat_text, stat_index = build_stream("SH")
    full_text, _ = build_stream("SHB")
    body_text, _ = build_stream("B")
    for kw in ("Armor Class", "Hit Points", "Weapon Attack", "Challenge"):
        if kw in body_text:
            raise SystemExit("body text holds stat keyword %r" % kw)
    acs = [m.start() for m in AC_RE.finditer(stat_text)]
    ac_count = len(acs)
    if ac_count != len(NAMES):
        for i, o in enumerate(acs):
            b = block_at(stat_index, o)
            print("AC %3d p%d%s %s" % (i, b["page"], b["col"], stat_text[o:o + 60].replace("\n", " | ")))
        raise SystemExit("AC lines %d, names %d" % (ac_count, len(NAMES)))
    # each stat block starts at its "<Size> <type>, <alignment>" line just before its Armor Class line; where the text
    # layer lacks that line, the block starts at the Armor Class line and the type line comes from TYPE_LINES
    # (read from the page image).
    starts, missing_tl = [], []
    for i, o in enumerate(acs):
        lo = max(acs[i - 1] if i else 0, o - 400)
        tl = list(TYPE_LINE_RE.finditer(stat_text, lo, o))
        if NAMES[i] in TYPE_LINES:
            if tl:
                raise SystemExit("%s: TYPE_LINES entry but text layer has %r" % (NAMES[i], tl[-1].group(0)))
            starts.append((o, TYPE_LINES[NAMES[i]]))
        elif tl:
            starts.append((tl[-1].start(), tl[-1].group(0)))
        else:
            b = block_at(stat_index, o)
            missing_tl.append("%s (p%d%s)" % (NAMES[i], b["page"], b["col"]))
            starts.append((o, ""))
    if missing_tl:
        raise SystemExit("no type line in text layer and none in TYPE_LINES: " + "; ".join(missing_tl))
    if False:
        pass
    if os.environ.get("STARTS") == "1":
        for i, (o, t) in enumerate(starts):
            b = block_at(stat_index, o)
            hpm = re.search(r"Hit Points\s*(\d+)", stat_text[acs[i]:acs[i] + 200])
            print("START %3d %-28s p%d%s hp=%s %s" % (i, NAMES[i], b["page"], b["col"], hpm and hpm.group(1), t[:60]))

    S = common.load_summaries(UNIT)
    monsters, fixes, anchors = S.get("monsters", {}), S.get("fixes", {}), S.get("anchors", {})
    lairs_raw = lair_sections(full_text)
    entries, problems = [], []
    only = os.environ.get("ONLY")
    for i, name in enumerate(NAMES):
        if (only and name not in only.split(",")) or name in WITHHELD:
            continue
        so = starts[i][0]
        eo = starts[i + 1][0] if i + 1 < len(starts) else len(stat_text)
        seg = stat_text[so:eo]
        page = block_at(stat_index, so)["page"]
        cm = re.search(r"Challenge\s*[\d/]+\s*\([\d,]+\s*XP\)", seg)
        if os.environ.get("HDR") and name in os.environ["HDR"].split(","):
            print("HDR", name, repr(seg[:(cm.end() if cm else 900)]))
        hdr_end = cm.end() if cm else None
        hdr = seg[:hdr_end] if cm else None
        if not cm and name in NO_CHALLENGE:
            lm = re.search(r"Languages[^\n]*\n", seg)
            if lm:
                hdr_end = lm.end()
                hdr = seg[:hdr_end] + "Challenge 0 (0 XP)\n"
        if hdr is None:
            problems.append("%s: no Challenge line" % name)
            continue
        if cm and name in NO_CHALLENGE:
            problems.append("%s: listed in NO_CHALLENGE but prints a Challenge line" % name)
        h, errs = parse_header(name, hdr, starts[i][1])
        if name in NO_CHALLENGE:
            h["xp"] = 0
        fx = fixes_for(name, fixes)
        for k, val in fx.items():
            if k.startswith("_"):
                continue
            if k == "speed_replace":
                h["speed"] = val
            else:
                h[k] = dict(h[k], **val) if k in ("abilities", "saves", "skills", "speed") else val
        errs = [x for x in errs if not (x.startswith("ability ") and x.split()[1] in fx.get("abilities", {}))]
        errs += check_header(h, NO_CHALLENGE.get(name))
        problems += ["%s: %s" % (name, x) for x in errs if x not in fx.get("_accept", [])]
        body = seg[hdr_end:]
        e = {"name": name, "aliases": ALIASES.get(name, [])}
        e.update(h)
        e["source"] = {"book": BOOK, "page": page}
        sm = monsters.get(name)
        if sm is None:
            problems.append("%s: no summaries entry" % name)
            if check:
                e["_body"] = body
                entries.append(e)
            continue
        pos, located = 0, []
        for sec in ("traits", "actions", "bonusActions", "reactions", "legendary"):
            for spec in sm.get(sec, []):
                anc = anchors.get("%s|%s" % (name, spec[0]), spec[0])
                if len(spec) > 2 and spec[2].get("absent"):
                    # printed on the page but missing from the text layer (checked on the page image): no raw slice
                    located.append((sec, spec, pos, pos, ""))
                    continue
                mm = re.search(re.escape(anc).replace(r"\ ", r"\s+") + r"\s*(\([^)]*\))?\s*[.!]", body[pos:])  # '!' ends Graz'zt's "Dance, My Puppet!" (p150)
                if not mm:
                    problems.append("%s: %s %r not found" % (name, sec, anc))
                    continue
                located.append((sec, spec, pos + mm.start(), pos + mm.end(), mm.group(1) or ""))
                pos += mm.end()
        secs = {k: [] for k in ("traits", "actions", "bonusActions", "reactions", "legendary")}
        sc_parsed = {}
        for j, (sec, spec, st, ne, paren) in enumerate(located):
            nxt = [x for x in located[j + 1:] if not (x[1][2:] and x[1][2].get("absent"))]
            end = nxt[0][2] if nxt else len(body)
            raw = "" if spec[2:] and spec[2].get("absent") else body[ne:end]
            raw = re.sub(r"\n[^\n]*C\s?H\s?A\s?PT\s?\S{0,2}\s?R\s*6\s*(?:[I|J1l]\s*)?[BR]\s?\S{0,3}\s?ST[Il1]\s?ARY[^\n]*(?:\n[^A-Za-z\n]{0,8}(?=\n))*", "\n", raw)  # page footer (Bael p171, Drow arachnomancer p183)
            raw = re.split(r"\n\s*(?:LEGENDARY\s*)?(?:RE)?A\s?CT\s?I\s?O\s?N\s?S\s*\n", raw, flags=re.I)[0]  # "A CTIONS" (p225), "ACTION S" (p243)
            raw = re.split(r"\n[A-Z][A-Za-z'.:]*[A-Z](?: [A-Z][A-Za-z'.:]*[A-Z]){0,6}\s*\n", "\n" + raw)[0]
            raw = re.split(r"VARIANT\s*:", raw)[0]  # sidebars (variant rules) that the column order put inside a block
            nm, txt = spec[0], spec[1]
            opts = spec[2] if len(spec) > 2 else {}
            disp = opts.get("display", nm)
            a = {"name": disp}
            rec = opts.get("recharge") or parse_name_paren(paren)
            if rec:
                a["recharge"] = rec
                if sec == "traits" and txt and not re.search(r"(?i)per day|a day|once|twice|three times|short or long rest|recharge", txt):
                    problems.append("%s trait %s: printed usage %r not stated in the text (traits have no recharge field)" % (name, nm, paren))
            cost = re.search(r"\((?:Costs? )?(\d) Actions\)", paren)  # Bael p171 prints "Cost 2 Actions", githyanki supreme commander p207 "(2 Actions)"
            if cost:
                a["cost"] = int(cost.group(1))
            atk = parse_attack(raw) if sec != "traits" and not opts.get("noAttack") else None
            if atk:
                hit = atk.pop("_hit")
                spell_atk = atk.pop("_spell")
                for d in atk["damage"]:
                    av = d.pop("avg")
                    if dice_avg(d["dice"]) != av and "_avg %s %d" % (nm, av) not in fx.get("_accept", []):
                        problems.append("%s %s: damage avg %d vs %s" % (name, nm, av, d["dice"]))
                atk.update(opts.get("attack", {}))
                if not atk["damage"]:
                    problems.append("%s %s: attack without damage: %r" % (name, nm, hit[:120]))
                if opts.get("extra"):
                    atk["extra"] = opts["extra"]
                a["attack"] = atk
                pb = NO_CHALLENGE[name]["pb"] if name in NO_CHALLENGE else prof_for_cr(e["cr"])
                ok_hit = {pb + mod(v) for k, v in e["abilities"].items() if spell_atk or k in ("str", "dex")}
                if atk["toHit"] not in ok_hit and "_hit %s %+d" % (nm, atk["toHit"]) not in fx.get("_accept", []):
                    problems.append("%s %s: to-hit %+d not PB+STR/DEX (%s); accept as '_hit %s %+d'" % (name, nm, atk["toHit"], sorted(ok_hit), nm, atk["toHit"]))
                if (atk["kind"] != "ranged" and not atk.get("reach") or atk["kind"] != "melee" and not atk.get("range")) \
                        and "_reachrange %s" % nm not in fx.get("_accept", []):
                    problems.append("%s %s: %s attack lacks reach/range" % (name, nm, atk["kind"]))
            sv = parse_save(raw)
            if sv and sec != "traits" and not opts.get("noSave"):
                if opts.get("saveEffect"):
                    sv["effect"] = opts["saveEffect"]
                a["save"] = sv
            if txt is None:
                if not atk:
                    problems.append("%s %s: no text" % (name, nm))
                    continue
                txt = attack_text(atk, spell_atk)
            a["text"] = txt
            bad = sorted(num_tokens(txt) - num_tokens(raw) - num_tokens(paren) - set(opts.get("nums", [])) - {"1"})
            if bad:
                problems.append("%s %s: text numbers %s not in raw slice" % (name, nm, bad))
            if sv and "save" in a:
                pb = prof_for_cr(e["cr"])
                if sv["dc"] - 8 - pb not in {mod(v) for v in e["abilities"].values()} and "_dc %s %d" % (nm, sv["dc"]) not in fx.get("_accept", []):
                    problems.append("%s %s: DC %d not 8+PB+any mod; accept as '_dc %s %d'" % (name, nm, sv["dc"], nm, sv["dc"]))
            if sv and "save" in a and str(sv["dc"]) not in num_tokens(txt):
                problems.append("%s %s: parsed DC %d not in text" % (name, nm, sv["dc"]))
            if nm in ("Spellcasting", "Innate Spellcasting", "Innate Spellcasting (Psionics)"):
                for k2, v2 in (parse_spellcasting(raw) or {}).items():
                    if isinstance(v2, list):
                        sc_parsed.setdefault(k2, []).extend(v2)
                    elif isinstance(v2, dict) and k2 == "perDay":  # innate 1/day + warlock 1/day (arachnomancer p183) share a key
                        for k3, v3 in v2.items():
                            sc_parsed.setdefault(k2, {}).setdefault(k3, []).extend(v3)
                    elif isinstance(v2, dict):
                        sc_parsed.setdefault(k2, {}).update(v2)
                    elif nm == "Spellcasting":  # the regular trait's ability / DC / bonus win over the innate one's
                        sc_parsed[k2] = v2
                    else:
                        sc_parsed.setdefault(k2, v2)
            if check:
                a["_raw"] = " ".join(raw.split())[:700]
            secs[sec].append(a)
        e["traits"] = [{"name": a["name"], "text": a["text"]} for a in secs["traits"]]
        e["actions"] = secs["actions"]
        e["bonusActions"] = secs["bonusActions"]
        e["reactions"] = secs["reactions"]
        if secs["legendary"]:
            lm = re.search(r"can take (\d) legendary actions", " ".join(body.split()))
            if not lm:
                problems.append("%s: legendary count not found" % name)
            e["legendary"] = {"perRound": int(lm.group(1)) if lm else 0, "actions": secs["legendary"]}
            if sm.get("legendaryIntro"):
                e["legendary"]["intro"] = sm["legendaryIntro"]
        if sm.get("spellcasting") or sc_parsed:
            if not sm.get("spellcasting"):
                problems.append("%s: spellcasting not authored; text layer gives %s" % (name, json.dumps(sc_parsed)))
            else:
                for d in compare_spells(sc_parsed, sm["spellcasting"]):
                    if d not in sm.get("_spellAccept", []):
                        problems.append("%s: spells differ from text layer: %s" % (name, d))
                e["spellcasting"] = sm["spellcasting"]
                # spell save DC = 8 + PB + the stated ability's modifier; spell attack = PB + that modifier
                sc, pb = sm["spellcasting"], prof_for_cr(e["cr"])
                am = mod(e["abilities"][sc["ability"]])
                if "dc" in sc and sc["dc"] != 8 + pb + am and "_sdc %d" % sc["dc"] not in fx.get("_accept", []):
                    problems.append("%s: spell save DC %d not 8+PB+%s (%d); accept as '_sdc %d'" % (name, sc["dc"], sc["ability"], 8 + pb + am, sc["dc"]))
                if "attackBonus" in sc and sc["attackBonus"] != pb + am and "_sab %+d" % sc["attackBonus"] not in fx.get("_accept", []):
                    problems.append("%s: spell attack %+d not PB+%s (%+d); accept as '_sab %+d'" % (name, sc["attackBonus"], sc["ability"], pb + am, sc["attackBonus"]))
        if sm.get("summary"):
            e["summary"] = sm["summary"]
        else:
            problems.append("%s: no summary" % name)
        if sm.get("environments"):
            e["environments"] = sm["environments"]
        if name in GENERIC_LAIRS:
            raw_l = generic_lair_raw(full_text, name)
            la = S.get("lairs", {}).get(name)
            if not raw_l or not la:
                problems.append("%s: lair raw=%s authored=%s" % (name, bool(raw_l), bool(la)))
            else:
                rn = num_tokens(raw_l)
                lair = {"actions": [], "regionalEffects": []}
                for key in ("actions", "regionalEffects"):
                    for item in la.get(key, []):
                        bad = sorted(num_tokens(item[1]) - rn - {"1"})
                        if bad:
                            problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
                        lair[key].append({"name": item[0], "text": item[1]})
                e["lair"] = lair
                if check:
                    e["_lairraw"] = " ".join(raw_l.split())
        elif name.split()[0] in ("Ancient", "Adult") and name.split()[1] in DRAGON_COLORS:
            # the book's lair section is for "a legendary <colour> dragon", i.e. the adult and the ancient
            lr = lairs_raw.get(name.split()[1].lower(), {})
            la = S.get("lairs", {}).get(name.split()[1].lower())
            if not lr or not la:
                problems.append("%s: lair raw=%s authored=%s" % (name, bool(lr), bool(la)))
            else:
                lair = {"actions": [], "regionalEffects": []}
                for key in ("actions", "regionalEffects"):
                    rn = num_tokens(lr.get(key, ""))
                    for item in la.get(key, []):
                        bad = sorted(num_tokens(item[1]) - rn - {"1"})
                        if bad:
                            problems.append("%s lair %s %s: numbers %s not in raw" % (name, key, item[0], bad))
                        lair[key].append({"name": item[0], "text": item[1]})
                e["lair"] = lair
                if check:
                    e["_lairraw"] = {k: " ".join(v.split()) for k, v in lr.items()}
        if check:
            e["_body"] = body
        entries.append(e)

    # variant entries the book prints inside another stat block (e.g. a second challenge rating for older colours)
    for vname, v in S.get("variants", {}).items():
        base = next((x for x in entries if x["name"] == v["of"]), None)
        if base is None:
            if not only:
                problems.append("variant %s: base %s missing" % (vname, v["of"]))
            continue
        ve = json.loads(json.dumps(base))
        ve["name"], ve["aliases"] = vname, v.get("aliases", [])
        for k, val in v.get("set", {}).items():
            ve[k] = val
        for tn, tt in v.get("traitText", {}).items():
            hit = [t for t in ve["traits"] if t["name"] == tn]
            if not hit:
                problems.append("variant %s: no trait %s" % (vname, tn))
            for t in hit:
                t["text"] = tt
        if v.get("addActions"):
            # extra actions printed in a lore sidebar (located by its first and last words); number-checked there
            raw_v = words_slice(full_text, *v["rawSpan"])
            if not raw_v:
                problems.append("variant %s: sidebar text not found" % vname)
            for spec in v["addActions"]:
                bad = sorted(num_tokens(spec[1]) - num_tokens(raw_v) - {"1"})
                if bad:
                    problems.append("variant %s %s: numbers %s not in sidebar" % (vname, spec[0], bad))
                act = {"name": spec[0]}
                act.update(spec[2] if len(spec) > 2 else {})
                act["text"] = spec[1]
                ve["actions"].append(act)
        if v.get("lairIntro"):
            # the variant's own challenge in its lair, from the same sidebar
            raw_v = words_slice(full_text, *v["rawSpan"])
            bad = sorted(num_tokens(v["lairIntro"]) - num_tokens(raw_v) - num_tokens(ve["lair"]["actions"][0]["text"]) - {"1"})
            if bad:
                problems.append("variant %s lair intro: numbers %s not in sidebar" % (vname, bad))
            ve["lair"]["actions"][0]["text"] = v["lairIntro"]
        acc = PRINTED_ODDITIES.get(vname, [])
        problems += ["variant %s: %s" % (vname, x) for x in check_header(ve) if x not in acc]
        entries.append(ve)

    exp = expected_names()
    have = NAMES + list(S.get("variants", {}))
    missing = [n for n in exp if n not in have]
    if missing or len(set(exp)) != len(have):
        problems.append("index names not matched: %s (index %d, names %d)" % (missing, len(set(exp)), len(have)))
    for p in problems:
        print("PROBLEM", p)
    if check:
        json.dump(entries, open(os.environ.get("CHECK_OUT", "/tmp/mtof_check.json"), "w"), indent=1)
        print("check: %d entries, %d problems, AC lines %d, index names %d" % (len(entries), len(problems), ac_count, len(set(exp))))
        return
    if problems:
        raise SystemExit("%d problems; not writing" % len(problems))
    common.write_unit(CATEGORY, UNIT, [BOOK], exp, entries)


if __name__ == "__main__":
    main()
