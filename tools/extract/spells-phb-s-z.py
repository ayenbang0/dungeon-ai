"""Extractor for unit spells-phb-s-z: every PHB spell S-Z (chapter 11 descriptions, pp.273-290).

Method:
- EXPECTED: union of S-Z names matched in the class spell lists (pp.208-211 all blocks,
  p212 blocks with x0<300 i.e. the two Wizard-list columns). Matching is spaceless
  (handles 'ofTruth', 'ofVengeance', dropped apostrophes) with OCR fixes. This is
  independent of the description parser below (list rows vs description blocks).
- ENTRIES: description blocks pp.273-290 segmented at heading blocks
  (size 8.0-8.8, uppercase, matching a known S-Z name at block start).
- Cross-checks: every heading must be followed by exactly one stat block
  ('Casting Time:'); entry count must equal the independent 'Casting Time' count
  for the S-Z range; every expected name must have an entry (checked by validator).
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import pages, page_blocks_reading_order, write_unit, load_summaries
import phb_class_lists as PL

BOOK = "player-s-handbook"
UNIT = "spells-phb-s-z"

# ---------------- canonical S-Z data (transcription key) ----------------
# name -> (level, school, classes). Level/school checked against each spell's heading
# (notes/spells-phb-s-z.md). The classes column is NOT used for output any more: the
# entry's classes come from phb_class_lists.classes_of(), the PHB pp.208-212 class
# lists verified against the page images, and main() asserts the level agrees with
# the level run each name sits in.
SPELLS = {
'Sacred Flame': (0, 'evocation', ['Cleric']),
'Sanctuary': (1, 'abjuration', ['Cleric']),
'Scorching Ray': (2, 'evocation', ['Sorcerer', 'Wizard']),
'Scrying': (5, 'divination', ['Bard', 'Cleric', 'Druid', 'Warlock', 'Wizard']),
'Searing Smite': (1, 'evocation', ['Paladin']),
'See Invisibility': (2, 'divination', ['Bard', 'Sorcerer', 'Warlock', 'Wizard']),
'Seeming': (5, 'illusion', ['Bard', 'Wizard']),
'Sending': (3, 'evocation', ['Bard', 'Cleric', 'Wizard']),
'Sequester': (7, 'transmutation', ['Wizard']),
'Shapechange': (9, 'transmutation', ['Druid', 'Wizard']),
'Shatter': (2, 'evocation', ['Bard', 'Sorcerer', 'Wizard']),
'Shield': (1, 'abjuration', ['Sorcerer', 'Wizard']),
'Shield of Faith': (1, 'abjuration', ['Cleric', 'Paladin']),
'Shillelagh': (0, 'transmutation', ['Druid']),
'Shocking Grasp': (0, 'evocation', ['Sorcerer', 'Wizard']),
'Silence': (2, 'illusion', ['Bard', 'Cleric', 'Ranger']),
'Silent Image': (1, 'illusion', ['Bard', 'Sorcerer', 'Wizard']),
'Simulacrum': (7, 'illusion', ['Wizard']),
'Sleep': (1, 'enchantment', ['Bard', 'Sorcerer', 'Wizard']),
'Sleet Storm': (3, 'conjuration', ['Druid', 'Sorcerer', 'Wizard']),
'Slow': (3, 'transmutation', ['Sorcerer', 'Wizard']),
'Spare the Dying': (0, 'necromancy', ['Cleric']),
'Speak with Animals': (1, 'divination', ['Bard', 'Druid', 'Ranger']),
'Speak with Dead': (3, 'necromancy', ['Bard', 'Cleric']),
'Speak with Plants': (3, 'transmutation', ['Bard', 'Druid', 'Ranger']),
'Spider Climb': (2, 'transmutation', ['Sorcerer', 'Warlock', 'Wizard']),
'Spike Growth': (2, 'transmutation', ['Druid', 'Ranger']),
'Spirit Guardians': (3, 'conjuration', ['Cleric']),
'Spiritual Weapon': (2, 'evocation', ['Cleric']),
'Staggering Smite': (4, 'evocation', ['Paladin']),
'Stinking Cloud': (3, 'conjuration', ['Bard', 'Sorcerer', 'Wizard']),
'Stone Shape': (4, 'transmutation', ['Cleric', 'Druid', 'Wizard']),
'Stoneskin': (4, 'abjuration', ['Druid', 'Paladin', 'Ranger', 'Sorcerer', 'Wizard']),
'Storm of Vengeance': (9, 'conjuration', ['Druid']),
'Suggestion': (2, 'enchantment', ['Bard', 'Sorcerer', 'Warlock', 'Wizard']),
'Sunbeam': (6, 'evocation', ['Druid', 'Sorcerer', 'Wizard']),
'Sunburst': (8, 'evocation', ['Druid', 'Sorcerer', 'Wizard']),
'Swift Quiver': (5, 'transmutation', ['Ranger']),
'Symbol': (7, 'abjuration', ['Bard', 'Cleric', 'Wizard']),
"Tasha's Hideous Laughter": (1, 'enchantment', ['Bard', 'Wizard']),
'Telekinesis': (5, 'transmutation', ['Sorcerer', 'Wizard']),
'Telepathy': (8, 'evocation', ['Wizard']),
'Teleport': (7, 'conjuration', ['Bard', 'Sorcerer', 'Wizard']),
'Teleportation Circle': (5, 'conjuration', ['Bard', 'Sorcerer', 'Wizard']),
"Tenser's Floating Disk": (1, 'conjuration', ['Wizard']),
'Thaumaturgy': (0, 'transmutation', ['Cleric']),
'Thorn Whip': (0, 'transmutation', ['Druid']),
'Thunderous Smite': (1, 'evocation', ['Paladin']),
'Thunderwave': (1, 'evocation', ['Bard', 'Druid', 'Sorcerer', 'Wizard']),
'Time Stop': (9, 'transmutation', ['Sorcerer', 'Wizard']),
'Tongues': (3, 'divination', ['Bard', 'Cleric', 'Sorcerer', 'Wizard']),
'Transport via Plants': (6, 'conjuration', ['Druid']),
'Tree Stride': (5, 'conjuration', ['Druid', 'Ranger']),
'True Polymorph': (9, 'transmutation', ['Bard', 'Sorcerer', 'Wizard']),
'True Resurrection': (9, 'necromancy', ['Cleric', 'Druid']),
'True Seeing': (6, 'divination', ['Bard', 'Cleric', 'Sorcerer', 'Warlock', 'Wizard']),
'True Strike': (0, 'divination', ['Bard', 'Sorcerer', 'Warlock', 'Wizard']),
'Tsunami': (8, 'conjuration', ['Druid']),
'Unseen Servant': (1, 'conjuration', ['Bard', 'Warlock', 'Wizard']),
'Vampiric Touch': (3, 'necromancy', ['Sorcerer', 'Wizard']),
'Vicious Mockery': (0, 'enchantment', ['Bard']),
'Wall of Fire': (4, 'evocation', ['Druid', 'Sorcerer', 'Wizard']),
'Wall of Force': (5, 'evocation', ['Wizard']),
'Wall of Ice': (6, 'evocation', ['Wizard']),
'Wall of Stone': (5, 'evocation', ['Druid', 'Sorcerer', 'Wizard']),
'Wall of Thorns': (6, 'conjuration', ['Druid']),
'Warding Bond': (2, 'abjuration', ['Cleric']),
'Water Breathing': (3, 'transmutation', ['Druid', 'Sorcerer', 'Wizard']),
'Water Walk': (3, 'transmutation', ['Cleric', 'Druid', 'Ranger', 'Sorcerer']),
'Web': (2, 'conjuration', ['Sorcerer', 'Wizard']),
'Weird': (9, 'illusion', ['Wizard']),
'Wind Walk': (6, 'transmutation', ['Druid']),
'Wind Wall': (3, 'evocation', ['Druid', 'Ranger']),
'Wish': (9, 'conjuration', ['Sorcerer', 'Wizard']),
'Witch Bolt': (1, 'evocation', ['Sorcerer', 'Warlock', 'Wizard']),
'Word of Recall': (6, 'conjuration', ['Cleric']),
'Wrathful Smite': (1, 'evocation', ['Paladin']),
'Zone of Truth': (2, 'enchantment', ['Bard', 'Cleric', 'Paladin']),
}

def flat(s):
    s = s.lower().replace('\u2019', "'").replace("'s", "s").replace("'", "")
    s = s.replace('animais', 'animals').replace('shulter', 'shatter')
    s = s.replace('teieport', 'teleport').replace('teIeport', 'teleport')
    s = s.replace('slone', 'stone').replace('oflee', 'of ice').replace('oflce', 'of ice')
    s = s.replace('sequesler', 'sequester').replace('simulaerum', 'simulacrum')
    s = s.replace('telepalhy', 'telepathy').replace('cirele', 'circle')
    s = s.replace('cumb', 'climb').replace('qurver', 'quiver').replace('suggestlon', 'suggestion')
    return re.sub(r'[^a-z0-9/]', '', s)

FLAT2CANON = {flat(k): k for k in SPELLS}

def norm(s):
    s = s.lower().replace('\u2019', "'")
    return re.sub(r"[^a-z0-9/ ]", ' ', s)

# ---------------- expected from class lists ----------------
def build_expected(ps):
    found = set()
    flats = sorted(FLAT2CANON.keys(), key=len, reverse=True)
    by_pg = {p['page']: p for p in ps}
    for pg in range(208, 213):
        for b in by_pg[pg]['blocks']:
            x0 = b['bbox'][0]
            if pg == 212 and x0 >= 300:
                continue  # spell descriptions occupy the right column on p212
            f = flat(b['text'])
            if len(f) < 4:
                continue
            for fl in flats:
                if fl in f:
                    found.add(FLAT2CANON[fl])
    return sorted(found)

# ---------------- description parsing ----------------
SCHOOLS = ['abjuration', 'conjuration', 'divination', 'enchantment',
           'evocation', 'illusion', 'necromancy', 'transmutation']

def is_footer(text):
    t = text.strip()
    if re.fullmatch(r'PART\s*3\s*[Il\|]?\s*SPELLS?', t, re.I):
        return True
    if re.fullmatch(r'\d{1,4}', t):
        return True
    return False

MECH_FIXES = [
    ('aclion', 'action'), ('aetion', 'action'), ('aelion', 'action'), ('actian', 'action'),
    ('banus', 'bonus'), ('minule', 'minute'), ('minules', 'minutes'),
    ('toueh', 'touch'), ('teuch', 'touch'), ('sei f', 'self'), ('seif', 'self'),
    ('feel', 'feet'), ('iso feet', '150 feet'),
    ('instantaneo', 'instantaneous'), ('inslantaneous', 'instantaneous'),
    ('lnslantaneous', 'instantaneous'), ('1nstantaneous', 'instantaneous'),
    ('concenlration', 'concentration'), ('concentralion', 'concentration'),
    ('coneentration', 'concentration'), ('collcentration', 'concentration'),
    ('canccntration', 'concentration'), ('concenlralion', 'concentration'),
    ('concentration.', 'concentration,'),
    # material-word fixes (mechanical text kept exact otherwise)
    ('tale and a small sprinkling', 'talc and a small sprinkling'),
    ('tine copper', 'fine copper'), ('ajade', 'a jade'), ('writlen', 'written'),
    ('c1ub', 'club'), ('fingeroail', 'fingernail'), ('to made a life-size', 'to make a life-size'),
    ('thorns ar seven', 'thorns or seven'), ('50ft c1ay', 'soft clay'),
    ('tire and a piece', 'fire and a piece'), ('diamond and opa i', 'diamond and opal'),
    ('iinked', 'linked'), ('mereury', 'mercury'), ('doliop', 'dollop'),
    ('day model of a ziggurat', 'clay model of a ziggurat'), ('granile', 'granite'),
    ('lhorns', 'thorns'), ('plalinum', 'platinum'), ('shorl reed', 'short reed'),
    ('slraw', 'straw'), ('bil of spiderweb', 'bit of spiderweb'),
    ('lodeslone', 'lodestone'), ('exlracl', 'extract'), ('parchmenl', 'parchment'),
    ('minialure doak', 'miniature cloak'), ('worlh aleasl', 'worth at least'),
    ('alleasl', 'at least'), ('worlh', 'worth'), ('doak', 'cloak'),
    # OCR fixes in the stat block (checked on the page images, see notes)
    ('worth at least 1.000 gp. such as', 'worth at least 1,000 gp, such as'),  # Scrying p273
    ('soft clay,which', 'soft clay, which'),           # Stone Shape p278
    ('spellconsumes', 'spell consumes'),               # True Resurrection p284
    ('aI leasl', 'at least'),                          # Warding Bond p287
    ('/ire and holy water', 'fire and holy water'),    # Wind Walk p288
    ('1 hou r', '1 hour'),                             # True Seeing p284
]
def clean_mech(s):
    s = re.sub(r'\s+', ' ', s).strip()
    for a, b in MECH_FIXES:
        s = re.sub(re.escape(a), b, s, flags=re.I)
    s = re.sub(r'\blO\b', '10', s)
    s = re.sub(r'\bup 10\b', 'up to', s, flags=re.I)
    s = re.sub(r'\bup to la\b', 'up to 10', s, flags=re.I)
    s = re.sub(r'\bspe11', 'spell', s, flags=re.I)
    s = re.sub(r'\blhe largel musl wear for lhe duralion\b',
                'the target must wear for the duration', s, flags=re.I)
    s = re.sub(r'ins[a-z]*?[tl]an[a-z]*?eous[a-z]*', 'Instantaneous', s, flags=re.I)
    return s
def clean_num_start(s):
    # a lone I token where a number belongs is always 1 in these short fields
    s = re.sub(r'^I(?= )', '1', s)
    s = re.sub(r'\bup to one minute\b', 'up to 1 minute', s, flags=re.I)
    s = re.sub(r'\bI(?= (?:action|hour|minute|round|bonus|reaction))', '1', s)
    s = re.sub(r'\bup to I\b', 'up to 1', s)
    return s

def clean_text(s):
    s = re.sub(r'\s+', ' ', s).strip()
    return s

def parse_stat(stat):
    """Split stat block into castingTime/range/components/duration strings."""
    t = clean_mech(stat.replace('\n', ' '))
    parts = re.split(r'(Casting Time:|Range:|Components:|Duration:)', t)
    d = {}
    for i in range(1, len(parts) - 1, 2):
        d[parts[i].rstrip(':')] = parts[i + 1].strip()
    cap = lambda s: s[:1].upper() + s[1:] if s else s
    ct = cap(clean_num_start(d.get('Casting Time', '').rstrip(',').strip()))
    rg = cap(clean_num_start(d.get('Range', '').rstrip(',').strip()))
    co = d.get('Components', '').strip()
    du = cap(clean_num_start(d.get('Duration', '').strip()))
    v = bool(re.search(r'\bV\b', co))
    s_ = bool(re.search(r'\bS\b', co))
    m = None
    mm = re.search(r'M\s*\((.*)\)', co, re.S)
    if mm:
        # bare material text, same format as the other spell units (no 'M (...)' wrapper)
        m = mm.group(1).strip().rstrip(',').strip()
    return ct, rg, v, s_, m, du

DTYPES = ['acid', 'bludgeoning', 'cold', 'fire', 'force', 'lightning',
          'necrotic', 'piercing', 'poison', 'psychic', 'radiant', 'slashing', 'thunder']
OCR_DTYPE = {'tire': 'fire'}

def norm_dice(s):
    s = re.sub(r'\s+', '', s).replace('I', '1').replace('l', '1').replace('i', '1')
    return s

DICE_RX = r'([0-9iIl]+\s*d\s*\d+(?:\s*[+-]\s*\d+)?)'

def parse_mechanics(full, higher, overrides, is_cantrip):
    mech = {}
    t = full + ' ' + (higher or '')
    tl = t.lower().replace('tire damage', 'fire damage')
    tl = tl.replace('lhrow', 'throw').replace('radianl', 'radiant')
    for a, b in [('dexterily', 'dexterity'), ('dexlerily', 'dexterity'),
                  ('lntelligence', 'intelligence'), ('canstitution', 'constitution')]:
        tl = tl.replace(a, b)
    if 'ranged spell attack' in tl:
        mech['attack'] = 'ranged'
    elif 'melee spell attack' in tl:
        mech['attack'] = 'melee'
    sm = re.search(r'(\w+) saving throw', tl)
    if sm:
        w = sm.group(1).lower()
        mp = {'strength': 'str', 'dexterity': 'dex', 'constitution': 'con',
              'intelligence': 'int', 'wisdom': 'wis', 'charisma': 'cha'}
        if w in mp:
            mech['save'] = mp[w]
            if re.search(r'half as much damage|takes half damage|half damage on a success', tl):
                mech['saveEffect'] = 'half damage'
            elif re.search(r"isn't affected|no effect|negates|nothing happens|unaffected", tl):
                mech['saveEffect'] = 'negates'
    dmg = []
    seen = set()
    for m in re.finditer(DICE_RX + r'\s+([a-z]+)\s+damage', tl):
        dice = norm_dice(m.group(1))
        typ = OCR_DTYPE.get(m.group(2), m.group(2))
        if not re.fullmatch(r'\d+(d\d+)?([+-]\d+)?', dice):
            continue
        if typ not in DTYPES:
            continue
        if (dice, typ) not in seen:
            seen.add((dice, typ))
            dmg.append({'dice': dice, 'type': typ})
    if dmg:
        mech['damage'] = dmg
    hm = re.search(DICE_RX + r'[^,.]{0,40}?hit points', tl)
    if hm and 'regain' in tl[max(0, hm.start() - 20):hm.start()]:
        mech['healing'] = norm_dice(hm.group(1))
    am = re.search(r'(\d+-foot(?:-radius)?\s+(?:sphere|cube|cylinder|cone|line|square))', tl)
    if am:
        mech['area'] = am.group(1)
    else:
        am = re.search(r'((?:cube|cone|cylinder|line|sphere)[^.]{0,12}up to \d+ feet|\d+\s*feet[^.]{0,20}(?:cube|cone|cylinder|line|sphere))', tl)
        if am:
            mech['area'] = re.sub(r'\s+', ' ', am.group(1)).strip()
    if higher:
        hl = higher.lower().replace('id', '1d')
        if is_cantrip:
            tiers = []
            for raw in re.findall(DICE_RX, tl):
                dd = norm_dice(raw)
                if not re.fullmatch(r'\d+d\d+', dd):
                    continue
                if dd not in tiers:
                    tiers.append(dd)
            if tiers:
                mech['scaling'] = {'cantripTiers': tiers[:4]}
        else:
            pm = re.search(r'increases? by (\d+d\d+)', hl)
            if pm:
                mech['scaling'] = {'perSlotLevelDice': pm.group(1)}
    conds = []
    for c in ['blinded', 'charmed', 'deafened', 'frightened', 'grappled',
              'incapacitated', 'paralyzed', 'petrified', 'poisoned', 'prone',
              'restrained', 'stunned', 'unconscious']:
        if re.search(r'\b' + c + r'\b', tl) or (re.search(r'knocked prone', tl) and c == 'prone'):
            conds.append(c)
    if conds:
        mech['conditions'] = sorted(set(conds))
    # Authored mechanics (checked against raw text by check_mechanics.py) fully replace the heuristic result,
    # so stale heuristic keys never survive. Heuristic output is only a fallback for spells with no authored entry.
    if 'mechanics' in overrides:
        mech = dict(overrides['mechanics'])
    if 'conditions' in mech and not mech['conditions']:
        del mech['conditions']
    return mech

def main():
    ps = pages(BOOK)
    by_pg = {p['page']: p for p in ps}
    summaries = load_summaries(UNIT)

    expected = build_expected(ps)
    print(f'expected from lists: {len(expected)}')

    # independent count heuristic: 'Casting Time:' blocks on pp.273-290,
    # minus the 5 R-spell entries on p273 (Resistance..Rope Trick).
    nct = 0
    for pg in range(273, 291):
        for b in by_pg[pg]['blocks']:
            nct += len(re.findall(r'Casting Time', b['text']))
    print(f'Casting Time blocks pp.273-290: {nct} (minus 5 R spells = {nct - 5} S-Z)')

    # ---- segment descriptions ----
    order = []
    for pg in range(273, 291):
        for b in page_blocks_reading_order(by_pg[pg]):
            order.append((pg, b))
    # find heading indices
    flats = sorted(FLAT2CANON.keys(), key=len, reverse=True)
    entries_raw = []  # (name, page, chunks[(kind,text)])
    cur = None
    for pg, b in order:
        text = b['text'].replace('\n', ' ')
        if is_footer(text):
            continue
        size = b['size']
        matched = None
        # Headings are short uppercase lines (sizes observed 7.4-9.8); body blocks
        # never begin with a spell name, so a flat-prefix match on a short line is
        # a reliable heading signal across the size variation.
        if size >= 7.0 and len(text) < 70 and 'Casting Time' not in text:
            f = flat(text)
            for fl in flats:
                if f.startswith(fl):
                    matched = FLAT2CANON[fl]
                    break
        if matched:
            if cur:
                entries_raw.append(cur)
            rest = text.strip()
            cur = {'name': matched, 'page': pg, 'head': rest, 'chunks': []}
        elif cur is not None:
            if size >= 8.9 or re.search(r'level|countrip|cantrip|transmutation|conjuration|abjuration|evocation|divination|enchantment|illusion|necromancy', text[:60], re.I):
                cur['chunks'].append(text)
    if cur:
        entries_raw.append(cur)

    print(f'headings found: {len(entries_raw)}')
    names_found = [e['name'] for e in entries_raw]
    dupes = sorted(set(n for n in names_found if names_found.count(n) > 1))
    if dupes:
        print(f'DUPLICATE HEADINGS: {dupes}')
    missing_heads = sorted(set(SPELLS) - set(names_found))
    if missing_heads:
        print(f'MISSING HEADINGS: {missing_heads}')

    entries = []
    for e in entries_raw:
        name = e['name']
        level, school, _old_classes = SPELLS[name]
        classes = PL.classes_of(name)
        assert classes, f'{name}: not on any PHB class list'
        for cl in classes:
            assert name in PL.PHB_LISTS[cl][level], f'{name}: level {level} disagrees with the {cl} list'
        chunks = e['chunks']
        # heading continuation: first chunk may be 'Nth-level school [(ritual)]'
        ritual = False
        head_rest = e['head']
        # strip name from head to get level/school remainder
        fhead = flat(head_rest)
        for fl in [flat(name)]:
            if fhead.startswith(fl):
                head_rest = head_rest[len(name):].strip(' |')
                break
        lvl_school = head_rest
        if not lvl_school or 'level' not in lvl_school.lower() and 'cantrip' not in lvl_school.lower():
            if chunks and re.search(r'(cantrip|\d.*level|level)', chunks[0][:60], re.I):
                lvl_school = chunks.pop(0)
        if '(ritual)' in lvl_school.lower():
            ritual = True
        # stat block: first chunk containing 'Casting Time'
        stat = ''
        body_parts = []
        higher = None
        for i, ch in enumerate(chunks):
            if 'Casting Time' in ch and not stat:
                stat = ch
                # stat may continue into next chunk if Duration missing
                if 'Duration' not in stat and i + 1 < len(chunks) and 'Casting Time' not in chunks[i + 1]:
                    stat += ' ' + chunks[i + 1]
                    body_parts = chunks[i + 2:]
                else:
                    body_parts = chunks[i + 1:]
                break
        if not stat:
            print(f'WARNING: no stat block for {name} (p{e["page"]})')
            continue
        full_body = ' '.join(body_parts)
        # split At Higher Levels
        m = re.search(r'At Higher Levels?\.\s*', full_body, re.I)
        if m:
            body_text, higher_text = full_body[:m.start()], full_body[m.end():]
        else:
            body_text, higher_text = full_body, None
        ct, rg, v, s_, mtxt, du = parse_stat(stat)
        summ = summaries.get(name, {})
        if isinstance(summ, str):
            summ = {'summary': summ}
        ov = summ.get('override', {})
        mech = parse_mechanics(clean_text(body_text), clean_text(higher_text) if higher_text else None, summ, level == 0)
        conc = bool(re.search(r'concentration', du, re.I))
        entry = {
            'name': name,
            'level': level,
            'school': school,
            'castingTime': clean_mech(ct),
            'ritual': ritual,
            'range': clean_mech(rg),
            'components': {'v': v, 's': s_, **({'m': clean_mech(mtxt)} if mtxt else {})},
            'duration': clean_mech(du),
            'concentration': conc,
            'classes': classes,
            'summary': summ.get('summary', ''),
            'mechanics': mech,
            'source': {'book': BOOK, 'page': e['page']},
        }
        if higher_text:
            entry['higherLevels'] = summ.get('higherLevels', '')
        entries.append(entry)

    missing_summ = [en['name'] for en in entries if not en['summary']]
    if missing_summ:
        print(f'MISSING SUMMARIES ({len(missing_summ)}): {missing_summ[:10]}...')
    write_unit('spells', UNIT, [BOOK], expected, entries)

if __name__ == '__main__':
    main()
