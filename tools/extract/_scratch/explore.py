import sys,re
sys.path.insert(0,'tools/extract')
from common import pages, page_blocks_reading_order
out=[]
for p in pages('lost-mine-of-phandelver'):
    if not (56<=p['page']<=63): continue
    for b in page_blocks_reading_order(p,2):
        s=round(b['size'],1)
        t=b['text']
        if re.search(r'APP.?ENDIX',t): continue
        if re.fullmatch(r'[\d\s]+',t.strip()): continue
        if s>=10.5 and re.match(r"[A-Z][A-Z' ,\-]+", t.split('\n')[0]):
            out.append(f"##### p{p['page']} HEAD {t!r}")
        elif 6.0<=s<8.0:
            out.append(f"p{p['page']} [{s}] {t!r}")
open('tools/extract/_scratch/stream.txt','w').write('\n'.join(out))
print(len(out))
