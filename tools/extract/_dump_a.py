import sys
sys.path.insert(0,'.')
from common import pages, page_blocks_reading_order
import re
lo,hi=int(sys.argv[1]),int(sys.argv[2])
for p in pages('volo-s-guide-to-monsters'):
    if not (lo<=p['page']<=hi): continue
    print(f"##### P{p['page']}")
    for b in page_blocks_reading_order(p,2):
        t=b['text'].replace('\xad','').replace('\n',' / ')
        if b['size']<6: continue
        print(f"[{b['size']:.1f}{'B' if b['bold'] else ''}] {t}")
