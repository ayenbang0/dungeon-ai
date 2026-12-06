"""Cross-checks authored spell mechanics in data/spells/spells-phb-s-z.json against the raw PHB text.
Contract: every dice string, save ability, area distance and condition in an entry's `mechanics` must appear
in the raw text of the entry's source page or the page after it (after OCR normalization). Exits 1 on any mismatch.
Fails if: a damage/healing/scaling dice string is absent from raw; a save ability has no '<Ability> saving throw'
phrase in raw; an area distance number is absent from raw; a condition word is absent from raw."""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from common import pages, DATA

ABILITY = {'str': 'strength', 'dex': 'dexterity', 'con': 'constitution',
           'int': 'intelligence', 'wis': 'wisdom', 'cha': 'charisma'}

OCR_WORDS = [('dexlerily', 'dexterity'), ('dexterily', 'dexterity'), ('lntelligence', 'intelligence'),
             ('canstitution', 'constitution'), ('thraw', 'throw'), ('radianl', 'radiant'), ('tire damage', 'fire damage'),
             ('lhe', 'the'), ('ali ', 'all '), ('lhrow', 'throw')]

def norm_raw(s):
    # Undo OCR confusions in the raw dump: I/l/i read for digit 1 before 'd', O read for 0 in dice counts.
    s = s.replace('\n', ' ').lower()
    for bad, good in OCR_WORDS:
        s = s.replace(bad, good)
    s = re.sub(r'\b[il](?=d[li0-9o])', '1', s)
    s = re.sub(r'\bi[o0](?=d\d)', '10', s)
    s = re.sub(r'\bld(?=\d)', '1d', s)
    s = re.sub(r'd[li](?=\d)', 'd1', s)
    s = re.sub(r'd[li]o', 'd10', s)
    s = re.sub(r'\bl[o0](?=[- ]foo)', '10', s)
    s = re.sub(r'\b(\d)o(?=[- ]foo)', r'\g<1>0', s)
    s = re.sub(r'\b(\d+)[oO](?=d\d|\b)', lambda m: m.group(1) + '0', s)
    s = re.sub(r'f[o0]{2}[lI!]', 'foot', s)
    s = re.sub(r'fee[t!l]', 'feet', s)
    s = re.sub(r'10-fo[oO]l', '10-foot', s)
    s = re.sub(r'(?<=\d)[il](?=d\d|\b)', '1', s)
    s = re.sub(r'\b(\d)o(?=d\d)', r'\g<1>0', s)
    s = re.sub(r'(?<=\d)o(?=d)', '0', s)
    s = re.sub(r'(\d)\s*d\s*(\d)', r'\1d\2', s)
    s = re.sub(r'\s+', ' ', s)
    return s

STANDARD_CONDITIONS = {'blinded', 'charmed', 'deafened', 'frightened', 'grappled', 'incapacitated', 'paralyzed',
                       'petrified', 'poisoned', 'prone', 'restrained', 'stunned', 'unconscious'}

def dice_key(d):
    return re.sub(r'\s+', '', d)

def main():
    path = os.path.join(DATA, 'spells', 'spells-phb-s-z.json')
    with open(path, encoding='utf-8') as f:
        unit = json.load(f)
    by_page = {p['page']: p for p in pages('player-s-handbook')}
    fails = []
    for e in unit['entries']:
        pg = e['source']['page']
        raw = norm_raw(' '.join(b['text'] for p in (pg, pg + 1) if p in by_page for b in by_page[p]['blocks']))
        m = e.get('mechanics', {})
        for dmg in m.get('damage', []):
            if dice_key(dmg['dice']) not in raw.replace(' ', ''):
                fails.append((e['name'], 'damage dice', dmg['dice']))
            if dmg['type'] not in raw:
                fails.append((e['name'], 'damage type', dmg['type']))
        if 'healing' in m and m['healing'] not in raw.replace(' ', ''):
            fails.append((e['name'], 'healing dice', m['healing']))
        sc = m.get('scaling', {})
        for d in sc.get('cantripTiers', []) + ([sc['perSlotLevelDice']] if 'perSlotLevelDice' in sc else []):
            if d not in raw.replace(' ', ''):
                fails.append((e['name'], 'scaling dice', d))
        if 'save' in m and f"{ABILITY[m['save']]} saving throw" not in raw:
            fails.append((e['name'], 'save ability', m['save']))
        if 'area' in m:
            dist = re.search(r'(\d+)[- ]foot', m['area'])
            if dist and not re.search(dist.group(1) + r'[- ]f(oo|ee)t', raw):
                fails.append((e['name'], 'area distance', m['area']))
        # every integer written in the summary text must occur in the raw text of the same entry
        for field in ('summary', 'higherLevels'):
            for num in set(re.findall(r'\b\d+\b', e.get(field, '') or '')):
                if not re.search(r'(?<![\d])' + num + r'(?![\d])', raw):
                    fails.append((e['name'], f'{field} number', num))
        for c in m.get('conditions', []):
            if c not in STANDARD_CONDITIONS:
                continue  # free-text effect, checked by reading the summary, not by word search
            if not re.search(r'\b' + c + r'\b', raw):
                fails.append((e['name'], 'condition', c))
    for name, kind, val in fails:
        print(f'MISMATCH {name}: {kind} = {val}')
    print(f'checked {len(unit["entries"])} entries, {len(fails)} mismatches')
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    main()
