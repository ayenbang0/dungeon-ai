from tools.extract.common import pages
import re
alltext=[]
for p in pages('monster-manual'):
    if p['page'] in (352,353):
        for b in p['blocks']:
            t=' '.join(b['text'].split())
            alltext.append(t)
full=' // '.join(alltext)
pat=re.compile('([A-Z][A-Za-z\'\\-., ]+?)[,.]\\s*(\\d{1,3})(?=\\s|$|//)')
pairs=pat.findall(full)
print('pairs:',len(pairs))
inslice=[(n.strip(' .'),int(pg)) for n,pg in pairs if int(pg)<=89]
print('inslice:',len(inslice))
for n,pg in inslice: print(pg,repr(n))
