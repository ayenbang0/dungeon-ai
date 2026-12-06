"""Dump blocks with PUA shown as {EXXX} escapes. Usage: python pua_scan.py <book> <first> <last>"""
import sys, os, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import common as C

def show(t):
    return ''.join(c if not (0xE000 <= ord(c) <= 0xF8FF) else '{%04X}' % ord(c) for c in t).replace('\xa0', '<NBSP>')

book, first, last = sys.argv[1], int(sys.argv[2]), int(sys.argv[3])
for p in C.pages(book):
    if not (first <= p['page'] <= last):
        continue
    print('######## PAGE %d (%d blocks)' % (p['page'], len(p['blocks'])))
    for i, bl in enumerate(C.page_blocks_reading_order(p)):
        t = show(bl['text'])
        print('---- block %d font=%s size=%s bbox=%s' % (i, bl['font'], round(bl.get('size', 0), 1), [round(v) for v in bl['bbox']]))
        print(t)
