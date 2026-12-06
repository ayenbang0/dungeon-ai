import importlib.util,re,sys
spec=importlib.util.spec_from_file_location('m','tools/extract/monsters-mm-2.py')
m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
text,offs,acs=m.build_stream()
starts=m.detect_starts()
start_offs=[offs[(s["page"],s["k"])] for s in starts]
ac_of=[min(a for a in acs if a>so) for so in start_offs]
out=[]
for i,name in enumerate(m.NAMES):
    end=ac_of[i+1] if i+1<len(m.NAMES) else len(text)
    span=text[start_offs[i]:end]
    crm=re.search(r"Challenge ([\d/]+)\s*\(([\d,]+) XP\)",span)
    body=span[crm.end():] if crm else span
    body=re.sub(r"\s+"," ",body)
    out.append("#%d %s | %s" % (i,name,body))
open('tools/extract/_mm2_spans.txt','w',encoding='utf-8').write("\n".join(out))
print(len(out))
