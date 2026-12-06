import json,sys
ps={}
for l in open('raw/xanathar-s-guide-to-everything/pages.jsonl',encoding='utf-8'):
    p=json.loads(l); ps[p['page']]=p
def order(p):
    mid=p['width']/2
    def col(b):
        x0,y0,x1,y1=b['bbox']
        if x0<mid-40 and x1>mid+40: return 0
        return 1 if (x0+x1)/2>=mid else -1
    bl=p['blocks']
    full=[b for b in bl if col(b)==0]
    left=[b for b in bl if col(b)==-1]
    right=[b for b in bl if col(b)==1]
    out=[]
    # full-width blocks: y ordered, interleaved simply by y before columns
    out=sorted(full,key=lambda b:b['bbox'][1])
    return out+sorted(left,key=lambda b:b['bbox'][1])+sorted(right,key=lambda b:b['bbox'][1]) if full==[] else None
for a in sys.argv[1:]:
    lo,hi=map(int,a.split('-')) if '-' in a else (int(a),int(a))
    for n in range(lo,hi+1):
        p=ps[n]; mid=p['width']/2
        print(f'=== PDF {n} ===')
        for b in sorted(p['blocks'],key=lambda b:(0 if b['bbox'][0]<mid-40 and b['bbox'][2]>mid+40 else (1 if (b['bbox'][0]+b['bbox'][2])/2<mid else 2), b['bbox'][1])):
            t=b['text'].strip()
            if not t: continue
            tag='H' if (b['bold'] and b['size']>=7.9) or b['size']>=10.5 else ''
            print(f"[{'L' if (b['bbox'][0]+b['bbox'][2])/2<mid and b['bbox'][0]<mid-40 else ('R' if b['bbox'][0]>=mid-40 else 'W')}{tag}{round(b['size'],1)}] {t}")
