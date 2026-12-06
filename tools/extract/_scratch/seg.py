import re
from rstream import stream
S = stream()
AC = re.compile(r'^\s*Armor\s*Class\s*\d', re.I)
SIZE = re.compile(r'\b(Tiny|Small|Medium|Large|Huge|Gargantuan)\b[^\n]{0,60}?,\s*(unaligned|any alignment|[a-z ]*(good|evil|neutral|law\w*|chaos\w*))', re.I)
SECTION = {'ACTIONS','BONUSACTIONS','REACTIONS','LEGENDARYACTIONS','LAIRACTIONS','REGIONALEFFECTS'}
def first_line(t): return t.strip().split('\n')[0].strip()
def is_caps_heading(t):
    f = first_line(t)
    letters = re.sub(r'[^A-Za-z]', '', f)
    return len(letters) >= 4 and f == f.upper() and not re.search(r'\d', f)
def card_anchors():
    return [i for i, b in enumerate(S) if AC.search(b['text'])]
def auto_end(i):
    k = i + 1
    while k < len(S):
        b = S[k]; t = b['text']
        if AC.search(t): break
        if k + 1 < len(S) and SIZE.search(S[k+1]['text']) and is_caps_heading(t): break
        if SIZE.search(t) and is_caps_heading(t): break
        if is_caps_heading(t) and re.sub(r'\s', '', first_line(t)).upper() not in SECTION: break
        if b['font'].startswith('Times-Bold'): break
        k += 1
    return k
if __name__ == '__main__':
    for i in card_anchors():
        e = auto_end(i)
        print(f"#{i} p{S[i]['page']} c{S[i]['col']} y{S[i]['y']} n={e-i}")
        print('   LAST :', S[e-1]['page'], repr(S[e-1]['text'][:70]))
        if e < len(S): print('   NEXT :', S[e]['page'], repr(S[e]['text'][:70]))
