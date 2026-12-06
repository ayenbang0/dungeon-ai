import re, sys
sys.path.insert(0, 'C:/Users/welov/Desktop/Projects/games/dungeon-gm/tools/extract')
from common import pages
BOOK = 'guildmasters-guide-to-ravnica'
MID = 303.5
def stream(first=167, last=257):
    out = []
    for p in pages(BOOK):
        if not (first <= p['page'] <= last):
            continue
        bl = p['blocks']
        full = [b for b in bl if b['bbox'][0] < 150 and b['bbox'][2] > 420]
        rest = [b for b in bl if b not in full]
        left = sorted([b for b in rest if (b['bbox'][0] + b['bbox'][2]) / 2 < MID], key=lambda b: b['bbox'][1])
        right = sorted([b for b in rest if (b['bbox'][0] + b['bbox'][2]) / 2 >= MID], key=lambda b: b['bbox'][1])
        for col, group in ((0, sorted(full, key=lambda b: b['bbox'][1])), (1, left), (2, right)):
            for b in group:
                out.append(dict(page=p['page'], col=col, x=round(b['bbox'][0]), y=round(b['bbox'][1]), size=round(b['size'], 1), font=b['font'], text=b['text']))
    return out
