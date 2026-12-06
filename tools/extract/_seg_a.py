import sys,re
sys.path.insert(0,'.')
from common import pages, page_blocks_reading_order
SIZE=re.compile(r"^(Tiny|Small|Medium|Large|Huge|Gargantuan|Lorge|Medlum|Mediurn|Hugo|Tlny|Smal|Lar ge|Gargant\w*)\b[\w\s()'~-]*?,\s*[a-z ]{4,}$", re.I)
CH=re.compile(r"Challenge\s*\S+\s*\(")
ACR=re.compile(r"Armor\s*Class")
lines=[]
ch=0; ac=0
for p in pages('volo-s-guide-to-monsters'):
    if not (122<=p['page']<=160): continue
    for b in page_blocks_reading_order(p,2):
        for ln in b['text'].split('\n'):
            ln=ln.replace('\xad','').strip()
            if CH.search(ln): ch+=1
            if ACR.search(ln): ac+=1
            lines.append((p['page'],round(b['size'],1),b['bold'],ln))
print('challenge lines',ch,'AC lines',ac)
for i,(pg,s,bo,ln) in enumerate(lines):
    if SIZE.match(ln):
        prev=[x for x in lines[max(0,i-3):i] if x[3]]
        print(pg,s,repr(prev[-1][3][:40]) if prev else '-', '|', ln[:70])
