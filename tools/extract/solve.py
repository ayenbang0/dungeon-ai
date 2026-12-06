"""Merge double-strike lines and solve PUA cipher per font. Usage: solve.py (runs built-ins, prints mapping + decoded spans)."""
import sys, os, re, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

def overlap(a, b):
    m = min(len(a), len(b))
    for k in range(m, 0, -1):
        if a.endswith(b[:k]):
            return k
    return 0

def show(t):
    return ''.join(c if not (0xE000 <= ord(c) <= 0xF8FF) else '{%04X}' % ord(c) for c in t).replace('\xa0', ' ')

def merged_block_text(bl):
    lines = [show(bl['text']).split('\n')]
    # lines already shown; merge consecutive
    ls = show(bl['text']).split('\n')
    out = ls[:1]
    for ln in ls[1:]:
        k = overlap(out[-1], ln)
        if k >= 1:
            out[-1] = out[-1] + ln[k:]
        else:
            out.append(ln)
    return '\n'.join(out)

BOOKS = ['wayfinders-guide-to-eberron']
RANGES = {'wayfinders-guide-to-eberron': [(60, 71), (90, 109)]}

if __name__ == '__main__':
    for b in BOOKS:
        for first, last in RANGES[b]:
            for p in C.pages(b):
                if not (first <= p['page'] <= last):
                    continue
                for bi, bl in enumerate(C.page_blocks_reading_order(p)):
                    t = merged_block_text(bl)
                    if re.search(r'\{[0-9A-F]{4}\}', t):
                        print('#### p%d block%d %s|%s' % (p['page'], bi, bl['font'], round(bl.get('size', 0), 1)))
                        print(t[:1200])
