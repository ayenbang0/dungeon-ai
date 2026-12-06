import importlib.util, re, sys
sys.stdout.reconfigure(encoding='utf-8')
spec=importlib.util.spec_from_file_location('m','tools/extract/rules-xgte-tasha.py')
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
from tools.extract.common import pages, page_blocks_reading_order
def sq(s): return re.sub(r'[^A-Z0-9]','',m.clean(s).upper().replace('\u2019',"'"))
def stream(book):
    out=[]
    for p in pages(book):
        for b in page_blocks_reading_order(p):
            for ln in b['text'].split('\n'):
                t=m.clean(ln)
                if t: out.append((p['page'], b['size'], t))
    return out
S={m.X:stream(m.X), m.T:stream(m.T)}
def find_start(book, e):
    key=sq(e['title'])
    for i,(pg,sz,t) in enumerate(S[book]):
        if pg < e['p0']-1 or pg > e['p1']: continue
        if sq(t)==key or (len(key)>=6 and sq(t).startswith(key) and len(sq(t))<=len(key)+12):
            return i
    return None
if __name__=='__main__':
    miss=[]; res={}
    for e in m.REG:
        i=find_start(e['book'],e)
        if i is None: miss.append(e['id'])
        res[e['id']]=i
    print('found', sum(1 for v in res.values() if v is not None), 'missing', len(miss))
    print(miss)
