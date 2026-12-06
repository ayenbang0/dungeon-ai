
def overlap(a,b):
    m=min(len(a),len(b))
    for k in range(m,0,-1):
        if a.endswith(b[:k]): return k
    return 0
def clean_block(block_text):
    t = block_text.replace('\xa0',' ')
    t = ''.join(c for c in t if not (0xE000<=ord(c)<=0xF8FF))
    lines = [l.strip() for l in t.split('\n')]
    lines = [l for l in lines if l]
    out=[]
    for l in lines:
        if out and out[-1]==l: continue
        if out:
            a=out[-1]
            if a=='•':
                out[-1]='• '+l; continue
            if l.startswith(a):
                out[-1]=l; continue
            if a.endswith(l):
                continue
            k=overlap(a,l)
            if k>=3 or (k>=2 and (len(a)<30 or len(l)<30)):
                out[-1]=a+l[k:]; continue
            if k==0 and len(a)<=12 and len(l)<=12 and a[-1].isalnum() and l[0].islower():
                out[-1]=a+l; continue
            out.append(l)
        else:
            out.append(l)
    return out
