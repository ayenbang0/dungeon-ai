import sys,re
sys.path.insert(0,'.')
from common import pages, page_blocks_reading_order
ACR=re.compile(r"Armor\s*Class")
lines=[]
for p in pages('volo-s-guide-to-monsters'):
    if not (122<=p['page']<=160): continue
    for b in page_blocks_reading_order(p,2):
        for ln in b['text'].split('\n'):
            ln=ln.replace('\xad','').strip()
            if ln: lines.append((p['page'],ln))
for i,(pg,ln) in enumerate(lines):
    if ACR.search(ln):
        prev=[x[1][:34] for x in lines[max(0,i-4):i]]
        print(pg, ' || '.join(prev), '##', ln[:60])
