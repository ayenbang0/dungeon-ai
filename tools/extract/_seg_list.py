import sys,re
sys.path.insert(0,'.')
from common import pages, page_blocks_reading_order
SIZE=re.compile(r"^\s*(Tiny|Small|Medium|Large|Huge|Gargantuan|Lorge|Medlum|M\s?edium|Large|Huge)\b", re.I)
for p in pages('volo-s-guide-to-monsters'):
    pg=p['page']
    if not (122<=pg<=160): continue
    bl=page_blocks_reading_order(p)
    for i,b in enumerate(bl):
        t=b['text'].replace('\xad','').replace('\n',' / ').strip()
        if SIZE.match(t) and b['size']>=7:
            # name: nearest previous bold block with size>=7 that is uppercase-ish
            name='-'
            for pb in reversed(bl[max(0,i-4):i]):
                tt=pb['text'].replace('\n',' ').strip()
                if pb['bold'] and tt.upper()==tt and len(tt)>2 and re.search('[A-Z]',tt):
                    name=tt;break
            print(pg, round(b['size'],1), repr(name[:40]), '|', t[:90])
