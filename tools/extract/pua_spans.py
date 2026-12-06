"""Compact PUA-span dump: one line per PUA span with page/font/context. Usage: pua_spans.py <book> <first> <last>"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

def show(t):
    return ''.join(c if not (0xE000 <= ord(c) <= 0xF8FF) else '{%04X}' % ord(c) for c in t).replace('\xa0', ' ')

book, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
for p in C.pages(book):
    if not (first <= p['page'] <= last):
        continue
    for bl in C.page_blocks_reading_order(p):
        t = show(bl['text'])
        # find PUA spans (runs with {XXXX}), print with 60 chars of ASCII context
        for m in re.finditer(r'((?:\{[0-9A-F]{4}\}\s*)+)', t):
            s, e = m.span()
            pre = re.sub(r'\{[0-9A-F]{4}\}', '#', t[max(0, s - 60):s]).replace('\n', ' ')
            post = re.sub(r'\{[0-9A-F]{4}\}', '#', t[e:e + 40]).replace('\n', ' ')
            codes = re.findall(r'\{([0-9A-F]{4})\}', m.group(0))
            print('p%d %s|%s| %s <<< %s >>> %s' % (p['page'], bl['font'], round(bl.get('size', 0), 1), ' '.join(codes), pre[-60:], post[:40]))
