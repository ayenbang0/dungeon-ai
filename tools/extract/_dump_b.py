import sys,re
sys.path.insert(0,'.')
from common import pages, page_blocks_reading_order
lo,hi=int(sys.argv[1]),int(sys.argv[2])
KEY=re.compile(r"advantage|damage|DC \d|Recharge|regain|immun|resist|spell|Hit:|DC \d|Armor Class|Hit Points|Challenge|ACTIONS|REACTIONS|LEGENDARY|Multiattack|Saving|Speed|STR|Senses|Languages|Skills|Immun|Resist|Condition|Attack")
for p in pages('volo-s-guide-to-monsters'):
    if not (lo<=p['page']<=hi): continue
    print(f"##### P{p['page']}")
    for b in page_blocks_reading_order(p,2):
        if b['size']<6: continue
        t=b['text'].replace('\xad','').replace('\n',' / ')
        n=t if (KEY.search(t) or b['size']>=10.5) else t[:150]+('…' if len(t)>150 else '')
        print(f"[{b['size']:.1f}{'B' if b['bold'] else ''}] {n}")
