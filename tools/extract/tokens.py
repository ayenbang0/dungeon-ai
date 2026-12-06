"""Collect PUA tokens per font with context. Usage: tokens.py <book> <first> <last>"""
import sys, os, re
from collections import defaultdict
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C
from solve import overlap, show

book, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
toks = defaultdict(list)  # (font,size) -> list of (page, token_codes, context)
for p in C.pages(book):
    if not (first <= p['page'] <= last):
        continue
    for bl in C.page_blocks_reading_order(p):
        t = show(bl['text'])
        ls = t.split('\n')
        out = ls[:1]
        for ln in ls[1:]:
            k = overlap(out[-1], ln)
            out[-1] = out[-1] + ln[k:] if k >= 1 else out[-1] + '\n' + ln
        m = '\n'.join(out)
        plain = re.sub(r'\{[0-9A-F]{4}\}', '#', m)
        for mt in re.finditer(r'(?:\{[0-9A-F]{4}\})+', m):
            codes = tuple(re.findall(r'\{([0-9A-F]{4})\}', mt.group(0)))
            s, e = mt.span()
            ctx = (plain[max(0, s - 50):s] + '###' + plain[e:e + 30]).replace('\n', ' ')
            toks[(bl['font'], round(bl.get('size', 0), 1))].append((p['page'], codes, ctx))
for f in sorted(toks):
    print('==== %s|%s n=%d' % (f[0], f[1], len(toks[f])))
for f in sorted(toks):
    print('==== %s|%s' % (f[0], f[1]))
    seen = set()
    for pg, codes, ctx in toks[f]:
        key = ' '.join(codes)
        if key in seen:
            continue
        seen.add(key)
        print('p%d [%s] %s' % (pg, ' '.join(codes), ctx[-110:]))
