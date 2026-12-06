"""Decode PUA tokens with a growing mapping. Usage: decode.py (prints all decoded spans with ? for unknowns)."""
import sys, os, re
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C
from solve import overlap, show

# code -> letter(s); None unknown. Shared initially across WGtE italic-ish fonts; refined per font below.
BASE = {
    # map B (body/roman)
    'E02D': 'Y', 'E02F': 'a', 'E031': 'c', 'E033': 'e',
    'E034': 'f', 'E035': 'g', 'E036': 'h', 'E037': 'i', 'E039': 'k',
    'E03A': 'l', 'E03B': 'm', 'E03C': 'n', 'E03D': 'o', 'E03E': 'p', 'E03F': 'q',
    'E040': 'r', 'E041': 's', 'E042': 't', 'E043': 'u', 'E044': 'v', 'E045': 'w',
    'E046': 'x', 'E047': 'y', 'E04E': 'fi', 'E050': 'ff', 'E051': 'ff', 'E04F': 'fl',
    'E015': 'A', 'E01C': 'H', 'E017': 'C', 'E027': 'S', 'E028': 'T',
    'E030': 'b', 'E032': 'd', 'E049': ',', 'E013': ':',
    'E002': '(', 'E003': ')', 'E007': '.', 'E00A': '1', 'E00D': '4', 'E004': ' + ',
    'E005': "'", 'E012': '-', 'E00C': '0', 'E008': 'D', 'E00E': 'K', 'E00F': 'W',
    'E025': '6', 'E024': '0', 'E026': '8', 'E029': '-', 'E02A': ' ',
    'E01F': 'e', 'E020': 'a', 'E01B': 'r', 'E01A': 't', 'E022': 'd', 'E023': 'i',
    'E018': 's', 'E01E': 'l', 'E01D': 'n', 'E016': 'c', 'E019': '5',
    'E021': '3', 'E02B': '9', 'E00B': '2',
}
# per-font overrides: font -> {code: letters}
OVERRIDES = {
    'font4': {}, 'font16': {}, 'font23': {}, 'font12': {}, 'font8': {}, 'font13': {},
}

BOOK = 'wayfinders-guide-to-eberron'
RANGES = [(60, 71), (90, 109)]

def decode(codes, font):
    m = dict(BASE); m.update(OVERRIDES.get(font, {}))
    return ''.join('[%s]' % c if c not in m else m[c] for c in codes)

if __name__ == '__main__':
    which = sys.argv[1] if len(sys.argv) > 1 else 'all'
    for p in C.pages(BOOK):
        for first, last in RANGES:
            if not (first <= p['page'] <= last):
                continue
        for bl in C.page_blocks_reading_order(p):
            if which != 'all' and bl['font'] != which:
                continue
            t = show(bl['text'])
            ls = t.split('\n')
            out = ls[:1]
            for ln in ls[1:]:
                k = overlap(out[-1], ln)
                out[-1] = out[-1] + ln[k:] if k >= 1 else out[-1] + '\n' + ln
            m = '\n'.join(out)
            if not re.search(r'\{[0-9A-F]{4}\}', m):
                continue
            # decode each PUA token inline
            def rep(mo):
                codes = re.findall(r'\{([0-9A-F]{4})\}', mo.group(0))
                return '{' + decode(codes, bl['font']) + '}'
            d = re.sub(r'(?:\{[0-9A-F]{4}\}\s*)+', rep, m)
            print('#### p%d %s|%s' % (p['page'], bl['font'], round(bl.get('size', 0), 1)))
            print(d[:1500])
