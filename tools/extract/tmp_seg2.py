import json, sys
sys.stdout.reconfigure(encoding='utf-8')
exec(open('tools/extract/tmp_seg.py',encoding='utf-8').read().split("if __name__")[0])
starts={}
for e in m.REG:
    i=find_start(e['book'],e)
    if i is not None: starts[e['id']]=(e['book'],i)
seg={}
for e in m.REG:
    b=e['book']
    if e['id'] not in starts:
        txt=' '.join(t for p,sz,t in S[b] if e['p0']<=p<=e['p1'])
    else:
        _,i=starts[e['id']]
        nxt=[j for (bb,j) in starts.values() if bb==b and j>i]
        end=min(nxt) if nxt else len(S[b])
        txt=' '.join(t for p,sz,t in S[b][i:end])
    seg[e['id']]={'title':e['title'],'book':b,'p0':e['p0'],'p1':e['p1'],'raw':txt}
json.dump(seg,open('tools/extract/tmp_segments.json','w',encoding='utf-8'),ensure_ascii=False,indent=0)
print(len(seg), sum(len(v['raw']) for v in seg.values()), 'unmatched', sum(1 for e in m.REG if e['id'] not in starts))
